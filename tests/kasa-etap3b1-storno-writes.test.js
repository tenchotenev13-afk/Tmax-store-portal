/* Каса, етап 3б-1а (03.12.2026, сесия kasa-etap3b1): записите на сторно минават
   САМО през kasa-api — storno_save (бележка + артикули в една транзакция),
   storno_return, storno_resubmit. Браузърът не праща store_name / created_by /
   статус: при редакция обектът е този на записания ред (решава сървърът —
   claude/open/02-12-storno-store-name.md; заковано и в handler.test.ts).

   Шпион на fetch на ВЪНШНО ниво (вижда и заявките, които harness-ът обслужва):
   нито един POST / PATCH / DELETE към /rest/v1/kasa_storno* при истински клик.

   Покрива:
     1. ✏️ → „💾 Запази“ (manager): storno_save mode update — id, полетата без
        store_name / created_by / status / updated_*, артикулите (trim, line_no
        по вид, без storno_id); toast; списъкът се чете наново.
     2. admin (Централен офис) редактира сторно на Кърджали: в тялото няма
        store_name; известието „разминаване“ е за Кърджали (обектът от
        отговора), не за Централен офис.
     3. „+ Нова“ → storno_save mode insert с uuid; два бързи клика → една заявка.
     4. storno_save пада (500 / 409) → червен toast, формата остава отворена с
        въведеното, без нов прочит, без резервен REST запис.
     5. ↩ Върни за коментар (admin): storno_return {id, reason}; отказ от
        prompt → нищо; грешка → червен toast.
     6. ✅ Потвърди с коментар (manager, върната бележка): storno_resubmit
        {id, comment}; грешка → червен toast и пояснението остава в полето.

   Пускане:  node tests/kasa-etap3b1-storno-writes.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, dayOffset } = H;

const KR = 'Кърджали', CO = 'Централен офис';
const MGR = { id: 'u-kr', email: 'kr@temax.bg', display_name: 'Мениджър КР', role: 'manager', store_name: KR };
const ADMIN = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: CO };
const Y = dayOffset(-1);
const SID = '11111111-1111-4111-8111-111111111111';
const RID = '22222222-2222-4222-8222-222222222222';
const ITEMS = [
  { id: 'i1', storno_id: SID, kind: 'returned', sap_code: '123456', article_name: 'Лампа', line_no: 1 },
  { id: 'i2', storno_id: SID, kind: 'replacement', sap_code: '654321', article_name: 'Друга лампа', line_no: 1 },
];
function rows(withReturned) {
  const out = [{ id: SID, store_name: KR, storno_date: Y, original_receipt_date: dayOffset(-5), returned_sum: 100, new_sum: 80,
    articles: '123456', article_name: 'Лампа', status: 'draft', reason: 'Замяна', reason_kind: 'exchange' /* 3б-1б */, created_at: Y + 'T12:00:00Z',
    kasa_storno_items: ITEMS.map(i => ({ kind: i.kind, sap_code: i.sap_code, article_name: i.article_name, line_no: i.line_no })) }];
  if (withReturned) out.push({ id: RID, store_name: KR, storno_date: Y, original_receipt_date: dayOffset(-4), returned_sum: 50, new_sum: 50,
    articles: '999', status: 'returned', return_reason: 'Защо?', returned_by: 'ЦО', returned_at: Y + 'T15:00:00Z', created_at: Y + 'T11:00:00Z',
    kasa_storno_items: [{ kind: 'returned', sap_code: '999', article_name: null, line_no: 1 }] });
  return out;
}

function env(opts) {
  opts = opts || {};
  const STORNO = rows(opts.withReturned);
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'kasa.js', 'kasa-docs.js', 'daily-turnover.js', 'history.js', 'notifications.js'],
    user: Object.assign({}, opts.user || MGR),
    confirm: opts.confirm,
    data: {
      app_settings: [],
      kasa_reports: [], kasa_glavna: [], kasa_zoborot: [], kasa_documents: [], kasa_storno: STORNO.slice(),
      kasa_storno_items: ITEMS.slice(), daily_turnover: [], stores: [{ name: KR }],
      transport_orders: [], client_orders: [], loading_lists: [], loading_list_items: [], transfers: [], transfer_cargo: []
    }
  });
  const w = h.w;
  w.currentSession = 'sess-ok';
  w.transportOrders = []; w.clientOrders = [];
  const pushes = [];
  w.pushToRole = function (role, title, msg) { pushes.push({ role: role, title: title, msg: msg }); };
  const spy = { all: [], api: [], reply: opts.reply || {}, hold: null };
  const inner = w.fetch;
  const res = o => ({ ok: o.status < 400, status: o.status, json: () => Promise.resolve(o.body), text: () => Promise.resolve(JSON.stringify(o.body)) });
  const storeOf = id => (STORNO.find(r => r.id === id) || {}).store_name;
  w.fetch = function (url, init) {
    const u = String(url);
    const method = ((init && init.method) || 'GET').toUpperCase();
    spy.all.push({ method: method, url: u, t: spy.all.length });
    if (u.indexOf('/functions/v1/kasa-api') >= 0) {
      const body = JSON.parse(init.body);
      spy.api.push(Object.assign({ t: spy.all.length - 1 }, body));
      if (spy.reply[body.action]) return Promise.resolve(res(spy.reply[body.action](body)));
      if (body.action === 'range') return Promise.resolve(res({ status: 200, body: { ok: true, kinds: { storno: { rows: STORNO, partial: false } } } }));
      if (body.action === 'storno_items') return Promise.resolve(res({ status: 200, body: { ok: true, storno_id: body.storno_id, items: ITEMS } }));
      if (body.action === 'storno_save') {
        const r = res({ status: 200, body: { ok: true, id: body.id, store: body.mode === 'update' ? storeOf(body.id) : w.currentUser.store_name, mode: body.mode, items: body.items.length } });
        return spy.hold ? spy.hold.then(() => r) : Promise.resolve(r);
      }
      if (body.action === 'storno_return') return Promise.resolve(res({ status: 200, body: { ok: true, id: body.id, store: storeOf(body.id), status: 'returned' } }));
      if (body.action === 'storno_resubmit') return Promise.resolve(res({ status: 200, body: { ok: true, id: body.id, store: storeOf(body.id), status: 'resubmitted' } }));
      if (body.action === 'banner') return Promise.resolve(res({ status: 200, body: { ok: true, returned_reports: [] } }));
      return Promise.resolve(res({ status: 400, body: { ok: false, reason: 'bad_action', message: 'Непознато действие.' } }));
    }
    return inner.apply(this, arguments);
  };
  h.spy = spy; h.pushes = pushes;
  return h;
}
async function settle(n) { for (let i = 0; i < (n || 15); i++) await ticks(); }
/* Всеки запис към kasa_storno / kasa_storno_items през REST — забранен. */
const forbidden = h => h.spy.all.filter(c => c.method !== 'GET' && /\/rest\/v1\/kasa_storno/.test(c.url));
const acts = (h, a) => h.spy.api.filter(c => c.action === a);
const findBtn = (root, txt) => Array.from(root.querySelectorAll('button')).find(b => b.textContent.trim() === txt || b.textContent.indexOf(txt) >= 0);
async function openList(h) {
  h.w.kasaView = 'storno';
  h.w.loadStorno();
  await settle();
  return h.doc.getElementById('mod-kasa');
}
async function openEdit(h, root) {
  realClick(h.w, findBtn(root, '✏️'), '✏️');
  await settle();
}

(async function main() {
  /* ─────────────────────────────────────────────── */
  section('1. ✏️ → „💾 Запази“: една заявка storno_save (update)');
  {
    const h = env();
    const root = await openList(h);
    await openEdit(h, root);
    ok('формата е отворена', /Редактирай/.test(root.textContent));
    h.doc.getElementById('sf-ret-code-0').value = '  777888  ';
    h.doc.getElementById('sf-reason').value = '  грешен размер ';
    h.doc.getElementById('sf-reason_kind').value = 'wrong_buy'; /* 3б-1б: видът е задължителен */
    const before = h.spy.all.length;
    realClick(h.w, findBtn(root, '💾 Запази'), '💾 Запази');
    await settle();
    const s = acts(h, 'storno_save');
    ok('storno_save — веднъж', s.length === 1, JSON.stringify(s));
    const b = s[0] || {};
    ok('… mode update, id на бележката, с пропуска', b.mode === 'update' && b.id === SID && b.session === 'sess-ok', JSON.stringify([b.mode, b.id]));
    const keys = Object.keys(b.fields || {}).sort().join(',');
    ok('… полетата — точно белия списък на сървъра', keys === 'article_name,articles,client_order_id,client_order_num,complaint_no,new_sum,original_receipt_date,reason,reason_kind,replacement_article_name,replacement_articles,returned_sum,storno_date', keys);
    ok('… без store_name / created_by / status / updated_* никъде в тялото',
      !/store_name|created_by|"status"|updated_by|updated_at/.test(JSON.stringify(b.fields)) && !('store_name' in b), JSON.stringify(b.fields));
    ok('… articles = 777888, reason с trim, суми — числа', b.fields && b.fields.articles === '777888' && b.fields.reason === 'грешен размер' &&
      b.fields.returned_sum === 100 && b.fields.new_sum === 80, JSON.stringify(b.fields));
    ok('… артикулите: kind / trim / line_no по вид, без storno_id', JSON.stringify(b.items) === JSON.stringify([
      { kind: 'returned', sap_code: '777888', article_name: 'Лампа', line_no: 1 },
      { kind: 'replacement', sap_code: '654321', article_name: 'Друга лампа', line_no: 1 }]), JSON.stringify(b.items));
    ok('storno_items_save НЕ се вика (отпадна)', acts(h, 'storno_items_save').length === 0);
    ok('toast „💾 Сторно бележката е запазена!“', h.calls.toast.some(m => /Сторно бележката е запазена/.test(m)), h.calls.toast.join(' | '));
    ok('списъкът се чете наново', h.spy.api.some(c => c.action === 'range' && c.t > before));
    ok('НУЛА POST / PATCH / DELETE към /rest/v1/kasa_storno*', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    ok('известие за разминаване (80 < 100) — за Кърджали', h.pushes.length === 2 && h.pushes.every(p => /Кърджали/.test(p.title)), JSON.stringify(h.pushes));
  }

  /* ─────────────────────────────────────────────── */
  section('2. admin от Централен офис редактира сторно на Кърджали');
  {
    const h = env({ user: ADMIN });
    const root = await openList(h);
    await openEdit(h, root);
    realClick(h.w, findBtn(root, '💾 Запази'), '💾 Запази');
    await settle();
    const b = acts(h, 'storno_save')[0] || {};
    ok('storno_save update по id на реда', b.mode === 'update' && b.id === SID);
    ok('в тялото НЯМА „Централен офис“ (нито store_name)', JSON.stringify(b).indexOf(CO) < 0 && JSON.stringify(b).indexOf('store_name') < 0, JSON.stringify(b));
    ok('известието е за Кърджали, не за Централен офис', h.pushes.length === 2 && h.pushes.every(p => /Кърджали/.test(p.title) && p.title.indexOf(CO) < 0), JSON.stringify(h.pushes.map(p => p.title)));
    ok('НУЛА запис през REST', forbidden(h).length === 0 && h.calls.patch.filter(c => !c.via).length === 0, JSON.stringify(forbidden(h)));
  }

  /* ─────────────────────────────────────────────── */
  section('3. „+ Нова“ → storno_save insert; два бързи клика → една заявка');
  {
    const h = env();
    const root = await openList(h);
    realClick(h.w, findBtn(root, '+ Нова сторно бележка'), '+ Нова');
    await settle();
    h.doc.getElementById('sf-ret-code-0').value = '555111';
    h.doc.getElementById('sf-reason').value = 'не пасва'; /* 22.12.2026: причината е задължителна */
    h.doc.getElementById('sf-returned_sum').value = '42.50';
    h.doc.getElementById('sf-reason_kind').value = 'wrong_buy'; /* 3б-1б: видът е задължителен */
    h.doc.getElementById('sf-new_sum').value = '50';
    h.doc.getElementById('sf-original_receipt_date').value = dayOffset(-3);
    let release; h.spy.hold = new Promise(r => { release = r; });
    realClick(h.w, findBtn(root, '💾 Запази'), '💾 Запази');
    realClick(h.w, findBtn(root, '💾 Запази'), '💾 Запази (втори път)');
    await settle(3);
    ok('докато първата заявка тече — втори клик не праща', acts(h, 'storno_save').length === 1, String(acts(h, 'storno_save').length));
    release(); await settle();
    const b = acts(h, 'storno_save')[0] || {};
    ok('mode insert, id — uuid от клиента', b.mode === 'insert' && /^[0-9a-f-]{36}$/i.test(String(b.id)), JSON.stringify([b.mode, b.id]));
    ok('… един върнат артикул, line_no 1, без име → null', JSON.stringify(b.items) === JSON.stringify([{ kind: 'returned', sap_code: '555111', article_name: null, line_no: 1 }]), JSON.stringify(b.items));
    ok('… returned_sum 42.5, без store_name', b.fields && b.fields.returned_sum === 42.5 && JSON.stringify(b).indexOf('store_name') < 0);
    ok('без известие (50 > 42.50)', h.pushes.length === 0);
    ok('НУЛА POST към /rest/v1/kasa_storno*', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    h.spy.hold = null;
    /* След успех флагът е свален — следващо запазване минава. */
    realClick(h.w, findBtn(h.doc.getElementById('mod-kasa'), '✏️'), '✏️'); await settle();
    realClick(h.w, findBtn(h.doc.getElementById('mod-kasa'), '💾 Запази'), '💾 Запази'); await settle();
    ok('след успешен запис следващият минава', acts(h, 'storno_save').length === 2);
  }

  /* ─────────────────────────────────────────────── */
  section('4. storno_save пада → червен toast, формата и въведеното остават');
  for (const st of [500, 409]) {
    const h = env({ reply: { storno_save: () => ({ status: st, body: { ok: false, reason: st === 409 ? 'conflict' : 'internal',
      message: st === 409 ? 'Тази сторно бележка вече е записана — презареди списъка.' : 'Вътрешна грешка.' } }) } });
    const root = await openList(h);
    await openEdit(h, root);
    h.doc.getElementById('sf-reason').value = 'моята причина';
    h.doc.getElementById('sf-returned_sum').value = '123.45';
    h.doc.getElementById('sf-reason_kind').value = 'wrong_buy'; /* 3б-1б: видът е задължителен */
    const before = h.spy.all.length;
    realClick(h.w, findBtn(root, '💾 Запази'), '💾 Запази');
    await settle();
    ok(st + ': червен toast с причината', h.calls.toast.some(m => /НЕ е запазена/.test(m)), h.calls.toast.join(' | '));
    ok(st + ': няма „запазена!“', !h.calls.toast.some(m => /запазена!/.test(m)));
    ok(st + ': формата е още отворена', /Редактирай/.test(root.textContent));
    ok(st + ': въведеното е там (причина + сума)', h.doc.getElementById('sf-reason').value === 'моята причина' && h.doc.getElementById('sf-returned_sum').value === '123.45');
    ok(st + ': без нов прочит на списъка', !h.spy.api.some(c => c.action === 'range' && c.t > before));
    ok(st + ': без известие', h.pushes.length === 0);
    ok(st + ': НУЛА резервен запис през REST', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    realClick(h.w, findBtn(root, '💾 Запази'), '💾 Запази (повторен опит)');
    await settle();
    ok(st + ': повторният опит пак праща (флагът е свален)', acts(h, 'storno_save').length === 2);
  }

  /* ─────────────────────────────────────────────── */
  section('5. ↩ Върни за коментар (admin) → storno_return');
  {
    const h = env({ user: ADMIN });
    const root = await openList(h);
    h.w.prompt = () => '  Защо по-малко?  ';
    realClick(h.w, findBtn(root, '↩ Върни за коментар'), '↩ Върни');
    await settle();
    const r = acts(h, 'storno_return');
    ok('storno_return — веднъж, с id и причината', r.length === 1 && r[0].id === SID && /Защо по-малко\?/.test(r[0].reason), JSON.stringify(r));
    ok('… без returned_by / returned_at / status в тялото (решава сървърът)', r[0] && !('returned_by' in r[0]) && !('status' in r[0]) && !('returned_at' in r[0]));
    ok('toast „върната за коментар“', h.calls.toast.some(m => /върната за коментар/.test(m)));
    ok('НУЛА PATCH през REST', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
  }
  {
    const h = env({ user: ADMIN });
    const root = await openList(h);
    h.w.prompt = () => null;
    realClick(h.w, findBtn(root, '↩ Върни за коментар'), '↩ Върни (отказ)');
    await settle();
    ok('отказ от prompt → нищо', acts(h, 'storno_return').length === 0 && forbidden(h).length === 0);
  }
  {
    const h = env({ user: ADMIN, reply: { storno_return: () => ({ status: 409, body: { ok: false, reason: 'already_returned', message: 'Бележката вече е върната за коментар.' } }) } });
    const root = await openList(h);
    h.w.prompt = () => 'x';
    realClick(h.w, findBtn(root, '↩ Върни за коментар'), '↩ Върни (409)');
    await settle();
    ok('грешка → червен toast с причината', h.calls.toast.some(m => /Грешка при връщане: Бележката вече е върната/.test(m)), h.calls.toast.join(' | '));
    ok('… без резервен PATCH', forbidden(h).length === 0);
  }

  /* ─────────────────────────────────────────────── */
  section('6. ✅ Потвърди с коментар (manager) → storno_resubmit');
  {
    const h = env({ withReturned: true });
    const root = await openList(h);
    const ta = h.doc.getElementById('sc-' + RID);
    ok('полето за пояснение е там', !!ta);
    ta.value = '  клиентът сам поиска  ';
    realClick(h.w, findBtn(root, '✅ Потвърди с коментар'), '✅ Потвърди');
    await settle();
    const r = acts(h, 'storno_resubmit');
    ok('storno_resubmit — веднъж, id + пояснение (trim)', r.length === 1 && r[0].id === RID && r[0].comment === 'клиентът сам поиска', JSON.stringify(r));
    ok('… без status / resubmitted_* в тялото', r[0] && !('status' in r[0]) && !('resubmitted_by' in r[0]));
    ok('toast „Изпратено отново“', h.calls.toast.some(m => /Изпратено отново/.test(m)));
    ok('известие до admin и accounting — с обекта', h.pushes.length === 2 && h.pushes.every(p => /Кърджали/.test(p.msg)), JSON.stringify(h.pushes));
    ok('НУЛА PATCH през REST', forbidden(h).length === 0);
  }
  {
    const h = env({ withReturned: true, reply: { storno_resubmit: () => ({ status: 500, body: { ok: false, reason: 'internal', message: 'Вътрешна грешка.' } }) } });
    const root = await openList(h);
    const ta = h.doc.getElementById('sc-' + RID);
    ta.value = 'моето пояснение';
    realClick(h.w, findBtn(root, '✅ Потвърди с коментар'), '✅ Потвърди (500)');
    await settle();
    ok('грешка → червен toast', h.calls.toast.some(m => /Пояснението НЕ е изпратено/.test(m)), h.calls.toast.join(' | '));
    ok('… пояснението остава в полето', h.doc.getElementById('sc-' + RID) && h.doc.getElementById('sc-' + RID).value === 'моето пояснение');
    ok('… без известие и без резервен PATCH', h.pushes.length === 0 && forbidden(h).length === 0);
  }
  {
    const h = env({ withReturned: true });
    const root = await openList(h);
    realClick(h.w, findBtn(root, '✅ Потвърди с коментар'), '✅ Потвърди (празно)');
    await settle();
    ok('празно пояснение → нищо не се праща', acts(h, 'storno_resubmit').length === 0 && h.calls.toast.some(m => /Напиши пояснение/.test(m)));
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
