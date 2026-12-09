/* Каса, етап 3а-1 (09.12.2026, сесия kasa-etap3a1): ПОС отчетите (W1, W2, W7)
   пишат САМО през kasa-api — report_save (нов / редакция), report_confirm,
   report_unlock. Браузърът не праща store_name / status / confirmed_*: обектът,
   статусът, кой и кога решава сървърът (заковано и в handler.test.ts).

   Шпион на fetch на ВЪНШНО ниво (вижда и заявките, които harness-ът обслужва):
   нито един POST / PATCH към /rest/v1/kasa_reports при истински клик.

   Покрива:
     1. „+ Нов ПОС отчет“ → попълване → „💾 Запази чернова“ (manager): една
        заявка report_save mode insert; полетата — точно белия списък на
        сървъра; формата е с data-dirty-track, след успеха маркерът пада.
     2. Двоен клик по „Запази“ → една заявка.
     3. 409 same_cashier → въпросът от днес → „Да“ = същата заявка с force;
        „Отказ“ = нищо повече, формата остава.
     4. 409 returned_exists → червен toast, без въпрос, без force.
     5. Грешка (500) → червен toast, формата остава попълнена и маркирана,
        бутонът е пак жив (втори опит тръгва).
     6. ✏️ Редактирай → report_save mode update с id; admin в ЦО редактира
        отчет на друг обект — без store_name в тялото.
     7. ✅ Потвърди → report_confirm {id}; затварянето на върнатия ден (W3) —
        от 3а-2 на сървъра, браузърът не пише; двоен клик → една заявка;
        грешка → червен toast.
     8. 🔓 Разключи (admin) → report_unlock {id}; двоен клик → една заявка;
        грешка → червен toast.

   Пускане:  node tests/kasa-etap3a1-reports.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, dayOffset } = H;

const KR = 'Кърджали', DU = 'Дупница', CO = 'Централен офис';
const MGR = { id: 'u-kr', email: 'kr@temax.bg', display_name: 'Мениджър КР', role: 'manager', store_name: KR };
const ADMIN = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: CO };
const Y = dayOffset(-1);                       /* работният ден на Каса = вчера */
const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
/* Белият списък на сървъра (REPORT_FIELDS в handler.ts), подреден. */
const WHITELIST = ['date', 'cashier_name', 'pos_number', 'kasa_number',
  'bills_500', 'bills_200', 'bills_100', 'bills_50', 'bills_20', 'bills_10', 'bills_5', 'bills_2', 'bills_1',
  'coins_50', 'coins_20', 'coins_10', 'coins_5', 'coins_2', 'coins_1',
  'inkaso_500', 'inkaso_200', 'inkaso_100', 'inkaso_50', 'inkaso_20', 'inkaso_10', 'inkaso_5',
  'total_turnover', 'cash_turnover', 'card_turnover', 'storna_total', 'counted_cash', 'razlika'].sort().join(',');

function rep(over) {
  return Object.assign({ id: ID1, store_name: KR, date: Y, pos_number: 1, kasa_number: 1, cashier_name: 'Мария Иванова',
    status: 'draft', total_turnover: 120, cash_turnover: 100, card_turnover: 20, storna_total: 0, counted_cash: 100, razlika: 0,
    bills_100: 1, confirmed_at: null, confirmed_by: null, returned_at: null, created_at: Y + 'T18:00:00Z' }, over || {});
}

/* reply[action](body) → {status, body} подменя отговора на kasa-api за report_*.
   Без подмяна — успех; базата в паметта (REPORTS) се обновява, за да покаже
   презареждането новия статус. hold — обещание, което задържа отговора. */
function env(opts) {
  opts = opts || {};
  const REPORTS = (opts.reports || []).map(r => Object.assign({}, r));
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'kasa.js', 'kasa-docs.js', 'daily-turnover.js', 'history.js', 'notifications.js'],
    user: Object.assign({}, opts.user || MGR),
    confirm: opts.confirm === undefined ? true : opts.confirm,
    data: {
      app_settings: [],
      kasa_reports: REPORTS, kasa_glavna: opts.glavna || [], kasa_zoborot: opts.zoborot || [], kasa_documents: [],
      kasa_storno: [], kasa_storno_items: [], daily_turnover: [], stores: [{ name: KR }],
      transport_orders: [], client_orders: [], loading_lists: [], loading_list_items: [], transfers: [], transfer_cargo: []
    }
  });
  const w = h.w;
  w.currentSession = 'sess-ok';
  w.transportOrders = []; w.clientOrders = [];
  const spy = { all: [], api: [], reply: opts.reply || {}, hold: null };
  const inner = w.fetch;
  const res = o => ({ ok: o.status < 400, status: o.status, json: () => Promise.resolve(o.body), text: () => Promise.resolve(JSON.stringify(o.body)) });
  w.fetch = function (url, init) {
    const u = String(url);
    const method = ((init && init.method) || 'GET').toUpperCase();
    spy.all.push({ method: method, url: u });
    if (u.indexOf('/functions/v1/kasa-api') >= 0) {
      const body = JSON.parse(init.body);
      if (/^report_/.test(body.action)) {
        spy.api.push(body);
        let out;
        if (spy.reply[body.action]) out = spy.reply[body.action](body, spy.api.filter(c => c.action === body.action).length);
        if (!out) {
          const cur = REPORTS.find(r => r.id === body.id);
          if (body.action === 'report_save') {
            if (body.mode === 'insert') REPORTS.push(Object.assign({ id: 'new-' + REPORTS.length, store_name: w.currentUser.store_name }, body.fields, { status: 'draft' }));
            else if (cur) Object.assign(cur, body.fields, { status: 'draft' });
            out = { status: 200, body: { ok: true, store: cur ? cur.store_name : w.currentUser.store_name, date: body.fields.date, mode: body.mode, status: 'draft' } };
          } else if (body.action === 'report_confirm') {
            const at = new Date().toISOString();
            if (cur) Object.assign(cur, { status: 'confirmed', confirmed_at: at, confirmed_by: 'Подпис от сървъра' });
            out = { status: 200, body: { ok: true, id: body.id, store: cur && cur.store_name, date: cur && cur.date, status: 'confirmed',
              confirmed_at: at, confirmed_by: 'Подпис от сървъра' } };
          } else {
            if (cur) Object.assign(cur, { status: 'draft', confirmed_at: null, confirmed_by: null });
            out = { status: 200, body: { ok: true, id: body.id, store: cur && cur.store_name, date: cur && cur.date, status: 'draft' } };
          }
        }
        const r = res(out);
        return spy.hold ? spy.hold.then(() => r) : Promise.resolve(r);
      }
    }
    return inner.apply(this, arguments);
  };
  /* calls.toast пази само текста — тук и цвета (червено = грешка). */
  const t0 = w.toast;
  h.toastC = [];
  w.toast = function (m, c) { h.toastC.push({ m: String(m), c: String(c || '') }); return t0.apply(this, arguments); };
  h.spy = spy; h.REPORTS = REPORTS;
  return h;
}
async function settle(n) { for (let i = 0; i < (n || 20); i++) await ticks(); }
/* Всеки запис към kasa_reports през REST — забранен. */
const forbidden = h => h.spy.all.filter(c => c.method !== 'GET' && /\/rest\/v1\/kasa_reports/.test(c.url));
const acts = (h, a) => h.spy.api.filter(c => c.action === a);
const findBtn = (root, txt) => Array.from(root.querySelectorAll('button')).find(b => b.textContent.indexOf(txt) >= 0);
const toasts = h => JSON.stringify(h.calls.toast);
const redToast = (h, re) => h.toastC.some(t => re.test(t.m) && /dc2626/i.test(t.c));
const root = h => h.doc.getElementById('mod-kasa');
const dirty = h => !!root(h).querySelector('[data-dirty-track]');
async function openPos(h) {
  h.w.kasaView = 'pos';
  h.w.loadKasa();
  await settle();
  return root(h);
}
async function openNew(h) {
  const r = await openPos(h);
  realClick(h.w, findBtn(r, '+ Нов ПОС отчет'), '+ Нов ПОС отчет');
  await settle(4);
  const set = (id, v) => { const el = h.doc.getElementById(id); if (el) { el.value = String(v); el.dispatchEvent(new h.w.Event('input', { bubbles: true })); } };
  set('kf-date', Y); set('kf-pos', 2); set('kf-cashier', '  Петър Петров '); set('kf-kasa', 3);
  set('kf-total_turnover', '150.5'); set('kf-cash_turnover', '100'); set('kf-card_turnover', '50.5'); set('kf-storna', '0');
  set('kf-bills_50', 2); set('kf-inkaso_5', 1);
  return r;
}

(async function main() {
  /* ─────────────────────────────────────────────── */
  section('1. Нов ПОС отчет → report_save insert; белият списък; маркерът пада след запис');
  {
    const h = env();
    const r = await openNew(h);
    ok('формата е отворена и е с data-dirty-track', !!h.doc.getElementById('kf-cashier') && dirty(h));
    realClick(h.w, findBtn(r, 'Запази чернова'), 'Запази чернова');
    await settle();
    const s = acts(h, 'report_save');
    ok('report_save — веднъж', s.length === 1, JSON.stringify(s.map(x => x.mode)));
    const b = s[0] || {};
    ok('… mode insert, без id, без force, с пропуска', b.mode === 'insert' && !('id' in b) && !('force' in b) && b.session === 'sess-ok', JSON.stringify([b.mode, b.id, b.force]));
    const keys = Object.keys(b.fields || {}).sort().join(',');
    ok('… полетата — точно белия списък на сървъра', keys === WHITELIST, keys);
    ok('… без store_name / status / created_by / confirmed_* никъде в тялото',
      !/store_name|"status"|created_by|confirmed_/.test(JSON.stringify(b)), JSON.stringify(b.fields));
    const f = b.fields || {};
    ok('… стойностите: касиер с trim, числа, разлика по формулата', f.cashier_name === 'Петър Петров' && f.pos_number === 2 && f.kasa_number === 3 &&
      f.total_turnover === 150.5 && f.bills_50 === 2 && f.inkaso_5 === 1 && f.counted_cash === 100 && f.razlika === 5 && f.date === Y, JSON.stringify(f));
    ok('toast „Черновата е запазена“', /Черновата е запазена/.test(toasts(h)), toasts(h));
    ok('формата е затворена, маркерът data-dirty-track падна', !h.doc.getElementById('kf-cashier') && !dirty(h));
    ok('новият отчет е в списъка след презареждането', /Петър Петров/.test(root(h).textContent));
    ok('0 POST/PATCH към /rest/v1/kasa_reports', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('2. Двоен клик по „Запази чернова“ → една заявка');
  {
    const h = env();
    const r = await openNew(h);
    let release; h.spy.hold = new Promise(x => { release = x; });
    const b = findBtn(r, 'Запази чернова');
    realClick(h.w, b, 'Запази 1'); realClick(h.w, b, 'Запази 2');
    await settle(4);
    ok('докато заявката пътува — една', acts(h, 'report_save').length === 1, String(acts(h, 'report_save').length));
    release(); await settle();
    ok('и след отговора — пак една', acts(h, 'report_save').length === 1);
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('3. 409 same_cashier → въпросът от днес → „Да“ = force; „Отказ“ = нищо');
  {
    const sameReply = (b, n) => (n === 1 && !b.force) ? { status: 409, body: { ok: false, reason: 'same_cashier', message: 'Вече има отчет на Петър Петров за ПОС 2 на тази дата.' } } : null;
    const h = env({ confirm: true, reply: { report_save: sameReply } });
    const r = await openNew(h);
    realClick(h.w, findBtn(r, 'Запази чернова'), 'Запази');
    await settle();
    const s = acts(h, 'report_save');
    ok('питано е веднъж', h.calls.confirm.length === 1, JSON.stringify(h.calls.confirm));
    ok('… същият текст като днес (касиер, ПОС, „втора смяна“)', /Вече има отчет на Петър Петров за ПОС 2/.test(JSON.stringify(h.calls.confirm)) &&
      /Нов отчет \(втора смяна\) или грешка\?/.test(JSON.stringify(h.calls.confirm)), JSON.stringify(h.calls.confirm));
    ok('две заявки: втората е същата с force:true', s.length === 2 && !s[0].force && s[1].force === true &&
      JSON.stringify(s[0].fields) === JSON.stringify(s[1].fields), JSON.stringify(s.map(x => x.force)));
    ok('записано — toast и затворена форма', /Черновата е запазена/.test(toasts(h)) && !dirty(h));
    h.close();

    const h2 = env({ confirm: false, reply: { report_save: sameReply } });
    const r2 = await openNew(h2);
    realClick(h2.w, findBtn(r2, 'Запази чернова'), 'Запази');
    await settle();
    ok('„Отказ“ → само първата заявка, без force', acts(h2, 'report_save').length === 1);
    ok('… формата остава попълнена и маркирана', h2.doc.getElementById('kf-cashier') && h2.doc.getElementById('kf-cashier').value.trim() === 'Петър Петров' && dirty(h2));
    ok('… без червен toast (отказът е решение, не грешка)', !h2.toastC.some(t => /dc2626/i.test(t.c)), JSON.stringify(h2.toastC));
    realClick(h2.w, findBtn(r2, 'Запази чернова'), 'Запази пак');
    await settle();
    ok('… ключалката е свалена — втори опит тръгва', acts(h2, 'report_save').length === 2);
    h2.close();
  }

  /* ─────────────────────────────────────────────── */
  section('4. 409 returned_exists → червен toast, без въпрос, без force');
  {
    const h = env({ confirm: true, reply: { report_save: () => ({ status: 409, body: { ok: false, reason: 'returned_exists', message: 'Има върнат отчет за ПОС 2 — поправи него (✏️ Редактирай)' } }) } });
    const r = await openNew(h);
    realClick(h.w, findBtn(r, 'Запази чернова'), 'Запази');
    await settle();
    ok('една заявка, без force', acts(h, 'report_save').length === 1 && !acts(h, 'report_save')[0].force);
    ok('не е питано', h.calls.confirm.length === 0, JSON.stringify(h.calls.confirm));
    ok('червен toast — точно днешният текст (не общата грешка)',
      redToast(h, /^Има върнат отчет за ПОС 2 — поправи него \(✏️ Редактирай\)$/), JSON.stringify(h.toastC));
    ok('формата остава', dirty(h) && !!h.doc.getElementById('kf-cashier'));
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('5. Грешка (500) → червен toast, формата остава попълнена, бутонът жив');
  {
    const h = env({ reply: { report_save: (b, n) => n === 1 ? { status: 500, body: { ok: false, reason: 'internal', message: 'Вътрешна грешка.' } } : null } });
    const r = await openNew(h);
    realClick(h.w, findBtn(r, 'Запази чернова'), 'Запази');
    await settle();
    ok('червен toast „НЕ е запазен“ с причината', redToast(h, /ПОС отчетът НЕ е запазен: Вътрешна грешка/), toasts(h));
    ok('въведеното е там', h.doc.getElementById('kf-cashier').value.trim() === 'Петър Петров' &&
      h.doc.getElementById('kf-total_turnover').value === '150.5' && h.doc.getElementById('kf-bills_50').value === '2');
    ok('маркерът data-dirty-track стои (автоматичното презареждане не я изтрива)', dirty(h));
    ok('без презареждане на списъка', !/Черновата е запазена/.test(toasts(h)));
    const btn = findBtn(r, 'Запази чернова');
    ok('бутонът не е заключен', btn && !btn.disabled);
    realClick(h.w, btn, 'Запази пак');
    await settle();
    ok('вторият опит тръгва и минава', acts(h, 'report_save').length === 2 && /Черновата е запазена/.test(toasts(h)));
    ok('0 POST/PATCH към /rest/v1/kasa_reports (без резервен път)', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('6. ✏️ Редактирай → report_save update с id; чужд обект без store_name');
  {
    const h = env({ reports: [rep({ status: 'returned', returned_at: Y + 'T20:00:00Z', return_reason: 'грешка' })] });
    const r = await openPos(h);
    realClick(h.w, findBtn(r, 'Редактирай'), '✏️ Редактирай');
    await settle(4);
    ok('формата е за редакция', /Редактирай/.test(root(h).textContent) && h.doc.getElementById('kf-cashier').value === 'Мария Иванова');
    h.doc.getElementById('kf-cashier').value = 'Мария Петрова';
    realClick(h.w, findBtn(root(h), 'Запази чернова'), 'Запази');
    await settle();
    const s = acts(h, 'report_save');
    ok('update с id, без force, полетата — белия списък', s.length === 1 && s[0].mode === 'update' && s[0].id === ID1 && !s[0].force &&
      Object.keys(s[0].fields).sort().join(',') === WHITELIST, JSON.stringify(s[0] && [s[0].mode, s[0].id]));
    ok('… cashier_name е новият', s[0] && s[0].fields.cashier_name === 'Мария Петрова');
    ok('не е питано (редакцията минава направо)', h.calls.confirm.length === 0, JSON.stringify(h.calls.confirm));
    ok('0 POST/PATCH към /rest/v1/kasa_reports', forbidden(h).length === 0);
    h.close();

    /* admin в ЦО отваря отчет на Дупница (случаят от коментара в submitKasaForm). */
    const h2 = env({ user: ADMIN, confirm: true, reports: [rep({ id: ID2, store_name: DU, status: 'draft' })] });
    h2.w.kasaReports = h2.REPORTS.slice();
    h2.w.editKasaReport(ID2);
    await settle(4);
    ok('предупреждението за чужд обект', /Дупница/.test(JSON.stringify(h2.calls.confirm)));
    realClick(h2.w, findBtn(root(h2), 'Запази чернова'), 'Запази');
    await settle();
    const s2 = acts(h2, 'report_save');
    ok('admin: update на Дупница — без store_name в тялото', s2.length === 1 && s2[0].id === ID2 && !/store_name/.test(JSON.stringify(s2[0])), JSON.stringify(s2[0]));
    ok('… обектът в базата остава Дупница', h2.REPORTS[0].store_name === DU);
    h2.close();
  }

  /* ─────────────────────────────────────────────── */
  section('7. ✅ Потвърди → report_confirm {id}; W3 — на сървъра (3а-2); двоен клик; грешка');
  {
    /* Върнат по-рано, поправен до чернова. До 3а-2 браузърът затваряше деня сам
       (PATCH към kasa_glavna с подписа от отговора); от 3а-2 (09.12.2026) W3 е
       част от report_confirm на сървъра — браузърът не пише в kasa_glavna,
       само показва day_close.failed (секция 7б и kasa-etap3a2-glavna-zoborot). */
    const h = env({ reports: [rep({ returned_at: Y + 'T09:00:00Z' })],
      glavna: [{ id: 'g1', store_name: KR, date: Y, status: 'returned' }] });
    const r = await openPos(h);
    let release; h.spy.hold = new Promise(x => { release = x; });
    const b = findBtn(r, 'Потвърди');
    realClick(h.w, b, 'Потвърди 1'); realClick(h.w, b, 'Потвърди 2');
    await settle(4);
    ok('двоен клик → една заявка', acts(h, 'report_confirm').length === 1, String(acts(h, 'report_confirm').length));
    h.spy.hold = null; release(); await settle(30);
    const c = acts(h, 'report_confirm')[0] || {};
    ok('report_confirm — само {id} (без кой / кога / статус)', c.id === ID1 && !/confirmed_|status/.test(JSON.stringify(c)), JSON.stringify(c));
    ok('toast „потвърден и заключен“', /потвърден и заключен/.test(toasts(h)), toasts(h));
    const gw = h.spy.all.filter(x => x.method !== 'GET' && /\/rest\/v1\/kasa_(glavna|zoborot)/.test(x.url));
    ok('браузърът НЕ затваря деня сам (W3 е на сървъра): 0 записа към kasa_glavna / kasa_zoborot', gw.length === 0, JSON.stringify(gw));
    ok('0 POST/PATCH към /rest/v1/kasa_reports', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    h.close();

    const h2 = env({ reports: [rep()], reply: { report_confirm: () => ({ status: 409, body: { ok: false, reason: 'not_draft', message: 'Отчетът не е чернова — презареди.' } }) } });
    const r2 = await openPos(h2);
    realClick(h2.w, findBtn(r2, 'Потвърди'), 'Потвърди');
    await settle();
    ok('грешка → червен toast с причината', redToast(h2, /Отчетът НЕ е потвърден: Отчетът не е чернова/), toasts(h2));
    ok('… без затваряне на деня', h2.calls.patch.filter(x => x.table === 'kasa_glavna').length === 0);
    ok('… без резервен PATCH към /rest/v1/kasa_reports', forbidden(h2).length === 0, JSON.stringify(forbidden(h2)));
    realClick(h2.w, findBtn(root(h2), 'Потвърди'), 'Потвърди пак');
    await settle();
    ok('… ключалката е свалена', acts(h2, 'report_confirm').length === 2);
    h2.close();
  }

  /* ─────────────────────────────────────────────── */
  section('8. 🔓 Разключи (admin) → report_unlock {id}; двоен клик; грешка');
  {
    const h = env({ user: ADMIN, reports: [rep({ store_name: CO, status: 'confirmed', confirmed_by: 'Х', confirmed_at: Y + 'T19:00:00Z' })] });
    const r = await openPos(h);
    let release; h.spy.hold = new Promise(x => { release = x; });
    const b = findBtn(r, 'Разключи');
    ok('бутонът „Разключи“ е там', !!b);
    realClick(h.w, b, 'Разключи 1'); realClick(h.w, b, 'Разключи 2');
    await settle(4);
    ok('двоен клик → една заявка', acts(h, 'report_unlock').length === 1, String(acts(h, 'report_unlock').length));
    h.spy.hold = null; release(); await settle();
    const u = acts(h, 'report_unlock')[0] || {};
    ok('report_unlock — само {id}', u.id === ID1 && !/confirmed_|status/.test(JSON.stringify(u)), JSON.stringify(u));
    ok('toast „разключен“ и списъкът показва чернова', /разключен/.test(toasts(h)) && /Чернова/.test(root(h).textContent), toasts(h));
    ok('0 POST/PATCH към /rest/v1/kasa_reports', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    h.close();

    const h2 = env({ user: ADMIN, reports: [rep({ store_name: CO, status: 'confirmed' })],
      reply: { report_unlock: () => ({ status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямате достъп до касовите данни.' } }) } });
    const r2 = await openPos(h2);
    realClick(h2.w, findBtn(r2, 'Разключи'), 'Разключи');
    await settle();
    ok('грешка → червен toast с причината', redToast(h2, /Отчетът НЕ е разключен: Нямате достъп/), toasts(h2));
    ok('… без резервен PATCH', forbidden(h2).length === 0);
    h2.close();
  }

  report();
})();
