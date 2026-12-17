/* Разлики Р3а — действията на офиса минават САМО през razliki-api
   (сесия razliki-r3, 17.12.2026; план claude/spravochnici-razliki-dizajn.md
   т.1.2 и т.5; решения на Тенчо 17.12: D13 цялостно, line_return_add през
   API, нова rpc за D12, Р3 на две части):
     D12 sdRouteCloseApply (бутонът „✅ Приключи (от свое име)“ и отметката в
         „🏷️ Проблемни артикули“ — sdPaCloseLines) · D13 resolveDiffLine
     „↩️ Добави в За връщане“ (autoCreateReturnFromDiff → line_return_add)
     D14 sdToggleCreditNote · D16 sdSkipDiffEmail · D17 sendDiffEmail.

   Истински клик по бутоните на рендера; емулацията на сървъра е в harness-а и
   смята със СЪЩИЯ rules.js като едж функцията (синхронът —
   tests/razliki-rules-sync.test.js, секция 9; функцията —
   supabase/functions/razliki-api/handler-r3a.test.ts, Deno). Твърденията:
     1–8. всяко действие: ЕДНА заявка към razliki-api с правилното действие,
          тяло без кой / кога / статус / количество от браузъра; записът —
          via razliki-api; D12 / D13 по последния ред → бланката в СЪЩИЯ
          отговор (report_closed), без втора заявка от браузъра; D13
          „Връщане“ → „За връщане“ в същия отговор, без GET / POST от браузъра;
     9.   D13 провал на сървъра → червен тост с причината, НИЩО не е
          записано (нито ред, нито „За връщане“) — правило 13;
     10.  403 / 409 → червен тост с текста от сървъра (не тихо); модалът на
          D12 остава отворен и попълнен;
     11.  401 session_expired → прозорецът за вход; отказ → модалът на D12 е
          попълнен;
     12.  във всички среди — НУЛА записа през /rest/v1 към differences_reports /
          stock_differences / stock_returns, освен via razliki-api; в кода на
          функциите няма sbPatch / sbPost / sbDelete / sbGetOk.

   Мутационна проверка (17.12.2026, сесия razliki-r3; всеки мутант — върху
   файла в worktree-а, после файлът е върнат и сверен байт в байт; чистата
   база — exit 0 на четирите: Deno handler-r3a, razliki-rules-sync, този тест,
   razliki-r3a-schema; всеки мутант — exit ≠ 0 на поне един):
     М1  rules   D12 rzIsCOCloser без групата              → Deno, синхрон
     М2  rules   D12 регионален без обхвата (насочен ред)   → Deno, синхрон
     М3  rules   D13 „Сторнирано“ и при доставчик          → Deno, синхрон
     М4  rules   D13 без проверката „номер на документ“    → Deno
     М5  handler D13 „За връщане“ от реда ПРЕДИ решението  → Deno, синхрон
     М6  handler D13 изпълнено връщане не спира (200)      → Deno
     М7  SQL     D13 EXCEPTION глъта падналия запис        → razliki-r3a-schema
     М8  SQL     D13 трие и взетите / рекламациите         → razliki-r3a-schema
     М9  rules   line_return_add без обхвата (чужд обект)  → Deno
     М10 rules   D14 кредитно и при не-„Липса“             → Deno, синхрон
     М11 handler D16 без условния запис (email_pending)    → Deno
     М12 rules   D17 и при Сторна                          → Deno, синхрон
     М13 SQL     D12 приключен ред се пипа пак             → razliki-r3a-schema
     М14 браузър D14 пак през sbPatch                      → този тест
     М15 браузър D12 „бланката е затворена“ винаги         → този тест
     М16 браузър D13 провалът — тихо (без тост)            → този тест
     М17 rules   D13 следата на обекта и за офиса          → Deno, този тест
   Оцелели: няма. Първият кръг: М15 оцеля (нямаше случай с ред, който НЕ е
   последен) — добавен в §9, кръгът за М15 — пуснат наново. Правилата (М1–М13,
   М17) не се хващат от този тест сам: емулацията в harness-а смята със същия
   rules.js — за тях са Deno и синхронът.

   Пускане:  node tests/razliki-r3a.test.js .
*/
'use strict';
process.env.TZ = 'Europe/Sofia';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn, ticks } = H;

const ROOT = process.argv[2] || path.join(__dirname, '..');
const STORE = 'Враца';
const WH = 'Логистичен склад Добрич';
const U = {
  cvet: { id: 'u-cv', email: 'c.teneva@temax.bg', display_name: 'Цветелина Тенева', role: 'admin', store_name: 'Централен офис', assigned_stores: [] },
  mig: { id: 'u-mig', email: 'mig@temax.bg', display_name: 'Миглена Павлова', role: 'admin', store_name: 'Централен офис', assigned_stores: [] },
  acc: { id: 'u-acc', email: 'acc@temax.bg', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис', assigned_stores: [] }
};
const H1 = new Date(Date.now() - 3600e3).toISOString();
const IREP = (id, o) => Object.assign({ id, direction: 'interstore', store_name: STORE, counterpart: WH, document_number: '0', outbound_doc: '8012',
  doc_date: '2026-12-01', submitted_by: 'Управител Враца', reviewed: false, created_at: H1, photos: [] }, o || {});
const SREP = (id, o) => Object.assign({ id, direction: 'supplier', store_name: STORE, counterpart: 'ТЕСИ ООД', document_number: '180',
  doc_date: '2026-12-01', submitted_by: 'Управител Враца', reviewed: false, email_pending: false, created_at: H1, photos: [] }, o || {});
const LN = (id, rid, o) => Object.assign({ id, report_id: rid, store_name: STORE, supplier: 'ТЕСИ ООД', material_code: '47' + id.length, material_name: 'Артикул ' + id,
  quantity: 10, quantity_received: 8, quantity_supplier_doc: null, type: null, status: 'new', warehouse_response: null, store_response: null, created_at: H1,
  created_by: 'Управител Враца', attachments: [], credit_note_issued: false, order_number: '4100000001' }, o || {});

const clone = x => JSON.parse(JSON.stringify(x));
const settle = async (n) => { for (let i = 0; i < (n || 14); i++) await ticks(); };
const ALL = [];

function env(user, reps, lines, o) {
  o = o || {};
  const h = boot({
    modules: ['transport.js', 'bulletin.js', 'stock-returns.js', 'stock-differences.js'],
    user, confirm: true, fail: o.fail, razliki: o.razliki,
    data: Object.assign({
      differences_reports: clone(reps), stock_differences: clone(lines), stock_returns: clone(o.returns || []), transport_orders: [],
      users: [], contacts: [], stores: [], stock_diff_swaps: [], storno_notes: [], storno_note_replies: [], product_catalog: [], suppliers: []
    }, o.data || {})
  });
  h.colors = [];
  const t0 = h.w.toast;
  h.w.toast = (msg, c) => { h.colors.push([String(msg), c]); t0(msg, c); };
  h.w.sdData = clone(lines); h.w.diffReports = clone(reps);
  h.w.sdSwaps = []; h.w.sdNotes = []; h.w.transportOrders = [];
  h.w.sdReturnLinked = {};
  (o.returns || []).forEach(r => { h.w.sdReturnLinked[r.diff_line_id] = true; });
  h.w.sdMe = { groups: o.groups || [], is_regional: false, stores: [] };
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = '';
  h.w.sdDirTab = o.tab || 'supplier'; h.w.sdView = o.view || 'reports';
  h.w.sdShowDone = {};
  reps.forEach(r => { h.w.sdShowDone[r.id] = true; });
  h.w.sdStoreSubmitters = { store: null, names: null };
  h.w.pushInterstoreDiff = () => Promise.resolve({ ok: true });
  h.pushes = [];
  h.w.sdNotifyInterstore = (store, title, msg) => { h.pushes.push([store, title, msg]); };
  h.w.loadStockDiff = () => {};               /* без презареждане — проверяваме записа */
  ALL.push(h);
  return h;
}
const red = h => h.colors.filter(c => c[1] === '#dc2626').map(c => c[0]);
const api = (h, a) => h.calls.razliki.filter(b => b.action === a);
const mod = h => h.doc.getElementById('mod-stock-diff');
const q = (h, sel) => mod(h).querySelector(sel);
const RX = /\/rest\/v1\/(differences_reports|stock_differences|stock_returns)\b/;
const restWrites = h => h.calls.post.concat(h.calls.patch).concat((h.calls.del || []).map(u => ({ url: u })))
  .filter(c => RX.test(String(c.url)) && c.via !== 'razliki-api' && String(c.url).indexOf('via=razliki-api') < 0);
const restReads = h => (h.calls.get || []).filter(u => /\/rest\/v1\/stock_returns\b/.test(String(u)) && String(u).indexOf('via=razliki-api') < 0 && /diff_line_id=eq\./.test(String(u)));
const linePatches = (h, id) => h.calls.patch.filter(p => p.table === 'stock_differences' && p.url.indexOf('id=eq.' + id + '&') >= 0);
const repPatches = h => h.calls.patch.filter(p => p.table === 'differences_reports');
const srPosts = h => h.calls.post.filter(p => p.table === 'stock_returns');
const keysOnly = (b, allowed) => Object.keys(b).every(k => ['action', 'session'].concat(allowed).indexOf(k) >= 0);
const resolveBtn = (h, id, type) => Array.from(mod(h).querySelectorAll('button[data-id="' + id + '"]'))
  .filter(b => (b.getAttribute('onclick') || '').indexOf("resolveDiffLine(this.dataset.id,'" + type + "')") === 0)[0];

(async () => {
  section('1. D13 — „📥 Заприх.“ на ред от доставчик: една заявка line_resolve, кой / кога от сървъра');
  {
    const h = env(U.cvet, [SREP('s1')], [LN('a1', 's1'), LN('a2', 's1')]);
    h.w.renderStockDiff();
    const b = resolveBtn(h, 'a1', 'writein');
    if (ok('бутонът „📥 Заприх.“ е на реда', !!b)) {
      realClick(h.w, b); await settle();
      const r = api(h, 'line_resolve');
      ok('една заявка line_resolve {id, type}', r.length === 1 && r[0].id === 'a1' && r[0].type === 'writein' && keysOnly(r[0], ['id', 'type']), JSON.stringify(r));
      const p = linePatches(h, 'a1');
      ok('записът — via razliki-api; resolved_by / resolved_at от сървъра', p.length === 1 && p[0].via === 'razliki-api' &&
        p[0].body.type === 'writein' && p[0].body.status === 'pending' && p[0].body.resolved_by === 'Цветелина Тенева' && !!p[0].body.resolved_at, JSON.stringify(p));
      ok('бланката НЕ е затворена (има нерешен ред)', repPatches(h).length === 0);
      ok('без GET на „За връщане“ от браузъра', restReads(h).length === 0, JSON.stringify(h.calls.get));
      ok('зелен тост „✅ Записано!“', h.colors.some(c => /✅ Записано!/.test(c[0]) && c[1] !== '#dc2626'), JSON.stringify(h.colors));
    }
  }

  section('2. D13 — „↩️ Връщане“ по последния ред: „За връщане“ и бланката в СЪЩИЯ отговор');
  {
    const h = env(U.cvet, [SREP('s2')], [LN('b1', 's2', { quantity: 4, quantity_received: 7 })]);
    h.w.renderStockDiff();
    const b = resolveBtn(h, 'b1', 'return');
    if (ok('бутонът „↩️ Връщане“ е на реда', !!b)) {
      realClick(h.w, b); await settle();
      ok('една заявка към razliki-api', h.calls.razliki.length === 1 && h.calls.razliki[0].action === 'line_resolve', JSON.stringify(h.calls.razliki));
      const p = linePatches(h, 'b1')[0];
      ok('количеството — излишъкът 3, сметнат от сървъра', p && p.body.quantity === 3, JSON.stringify(p && p.body));
      const sr = srPosts(h);
      ok('„За връщане“ — един ред via razliki-api, количество 3, source diff', sr.length === 1 && sr[0].via === 'razliki-api' &&
        sr[0].body.quantity === 3 && sr[0].body.source === 'diff' && sr[0].body.diff_line_id === 'b1' && sr[0].body.created_by === 'Цветелина Тенева', JSON.stringify(sr));
      ok('офисът — без следа на обекта (confirmed_*)', sr[0] && !('confirmed_by' in sr[0].body));
      const rp = repPatches(h);
      ok('бланката — прегледана, чака имейл (via razliki-api)', rp.length === 1 && rp[0].via === 'razliki-api' && rp[0].body.reviewed === true && rp[0].body.email_pending === true, JSON.stringify(rp));
      ok('тост „бланката е напълно прегледана“', h.colors.some(c => /напълно прегледана/.test(c[0])));
      ok('редът е отбелязан като свързан със „За връщане“', h.w.sdReturnLinked.b1 === true);
    }
  }

  section('3. D13 — смяна ОТ „Връщане“ при изпълнено връщане → 409, червен тост, нищо');
  {
    const h = env(U.cvet, [SREP('s3')], [LN('c1', 's3', { type: 'return', status: 'pending' })],
      { returns: [{ id: 'sr1', diff_line_id: 'c1', source: 'diff', status: 'taken' }] });
    h.w.sdExpandedResolve = { c1: true };
    h.w.renderStockDiff();
    const b = resolveBtn(h, 'c1', 'writein');
    if (ok('бутонът „📥 Заприх.“ (разгънат избор)', !!b)) {
      realClick(h.w, b); await settle();
      ok('червен тост с причината от сървъра', red(h).some(m => /Връщането вече е изпълнено/.test(m)), JSON.stringify(h.colors));
      ok('нищо не е записано', linePatches(h, 'c1').length === 0 && (h.calls.del || []).length === 0);
    }
  }

  section('4. D13 — смяна ОТ „Връщане“ при чакащо връщане → трие се в същата транзакция');
  {
    const h = env(U.cvet, [SREP('s4')], [LN('d1', 's4', { type: 'return', status: 'pending' }), LN('d2', 's4')],
      { returns: [{ id: 'sr2', diff_line_id: 'd1', source: 'diff', status: 'pending' }] });
    h.w.sdExpandedResolve = { d1: true };
    h.w.renderStockDiff();
    const b = resolveBtn(h, 'd1', 'missing');
    if (ok('бутонът „❓ Липса“', !!b)) {
      realClick(h.w, b); await settle();
      ok('една заявка line_resolve', h.calls.razliki.length === 1);
      ok('редът — Липса, количество 2', linePatches(h, 'd1')[0] && linePatches(h, 'd1')[0].body.type === 'missing' && linePatches(h, 'd1')[0].body.quantity === 2);
      ok('чакащото връщане — изтрито via razliki-api (не от браузъра)', (h.calls.del || []).length === 1 && /stock_returns\?diff_line_id=eq\.d1&.*via=razliki-api/.test(h.calls.del[0]), JSON.stringify(h.calls.del));
    }
  }

  section('5. D13 — провал на сървъра → червен тост, НИЩО (нито ред, нито „За връщане“, нито бланка)');
  {
    const h = env(U.cvet, [SREP('s5')], [LN('e1', 's5', { quantity: 4, quantity_received: 7 })],
      { fail: { POST: /stock_returns/ } });
    h.w.renderStockDiff();
    const b = resolveBtn(h, 'e1', 'return');
    if (ok('бутонът „↩️ Връщане“', !!b)) {
      realClick(h.w, b); await settle();
      ok('червен тост', red(h).some(m => /Грешка при запис/.test(m)), JSON.stringify(h.colors));
      ok('нито ред, нито „За връщане“, нито бланка', linePatches(h, 'e1').length === 0 && srPosts(h).length === 0 && repPatches(h).length === 0,
        JSON.stringify([h.calls.patch, h.calls.post]));
      ok('без зелен тост „Записано“', !h.colors.some(c => /Записано|Решено/.test(c[0])));
    }
  }

  section('6. D13 — 403 от сървъра (напр. обхват / посока) → червен тост с текста, не тихо');
  {
    const h = env(U.acc, [SREP('s6')], [LN('f1', 's6')], { razliki: b => b.action === 'line_resolve' ? { status: 403, body: { ok: false, reason: 'forbidden', message: 'Това решение не е за тази посока.' } } : null });
    h.w.renderStockDiff();
    const b = resolveBtn(h, 'f1', 'writein');
    if (ok('бутонът', !!b)) {
      realClick(h.w, b); await settle();
      ok('червен тост „Грешка при запис: Това решение не е за тази посока.“', red(h).some(m => m === 'Грешка при запис: Това решение не е за тази посока.'), JSON.stringify(h.colors));
    }
  }

  section('7. „↩️ Добави в За връщане“ → line_return_add, без GET / POST от браузъра');
  {
    const h = env(U.cvet, [SREP('s7')], [LN('g1', 's7', { type: 'return', status: 'pending' })]);
    h.w.sdReturnLinked = {};      /* прочетено: няма запис */
    h.w.renderStockDiff();
    const b = q(h, 'button[data-id="g1"][onclick^="sdAddMissingReturn"]');
    if (ok('бутонът „↩️ Добави в За връщане“ е на реда', !!b)) {
      realClick(h.w, b); await settle();
      const r = api(h, 'line_return_add');
      ok('една заявка line_return_add {id}', r.length === 1 && r[0].id === 'g1' && keysOnly(r[0], ['id']), JSON.stringify(r));
      const sr = srPosts(h);
      ok('редът в „За връщане“ — via razliki-api, от сървъра', sr.length === 1 && sr[0].via === 'razliki-api' && sr[0].body.diff_line_id === 'g1' && sr[0].body.quantity === 10, JSON.stringify(sr));
      ok('без GET на „За връщане“ от браузъра', restReads(h).length === 0);
      ok('тост „Добавено“', h.colors.some(c => /Добавено в „За връщане"/.test(c[0])));
    }
    const h2 = env(U.cvet, [SREP('s7')], [LN('g2', 's7', { type: 'return', status: 'pending' })],
      { razliki: () => ({ status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямаш права за това действие' } }) });
    h2.w.sdReturnLinked = {};
    h2.w.renderStockDiff();
    const b2 = q(h2, 'button[data-id="g2"][onclick^="sdAddMissingReturn"]');
    if (b2) { realClick(h2.w, b2); await settle(); }
    ok('отказ → червен тост с причината', red(h2).some(m => /НЕ е добавен в „За връщане".*Нямаш права/.test(m)), JSON.stringify(h2.colors));
  }

  section('8. D14 — кредитното известие: line_credit_note с точната стойност');
  {
    const h = env(U.acc, [SREP('s8')], [LN('k1', 's8', { type: 'missing', status: 'pending', quantity: 2 })], { view: 'rows' });
    h.w.renderStockDiff();
    const b = q(h, 'button[data-id="k1"][onclick^="sdToggleCreditNote"]');
    if (ok('бутонът „❌ Няма“ е на реда', !!b)) {
      realClick(h.w, b); await settle();
      const r = api(h, 'line_credit_note');
      ok('line_credit_note {id, value:true}', r.length === 1 && r[0].value === true && keysOnly(r[0], ['id', 'value']), JSON.stringify(r));
      ok('записът via razliki-api', linePatches(h, 'k1')[0] && linePatches(h, 'k1')[0].body.credit_note_issued === true);
      ok('тост „Маркирано като издадено“', h.colors.some(c => /Маркирано като издадено/.test(c[0])));
    }
  }

  section('9. D12 — „✅ Приключи (от свое име)“: route_close, последният ред → бланката в същия отговор');
  {
    const h = env(U.mig, [IREP('i1')], [LN('m1', 'i1', { difference_category: 'undelivered' })], { groups: ['razliki_co'], tab: 'interstore' });
    h.w.renderStockDiff();
    const b = q(h, 'button.sd-route-close[data-lid="m1"]');
    if (ok('бутонът е на реда (група razliki_co)', !!b)) {
      realClick(h.w, b); await settle();
      h.doc.getElementById('sdroute-comment').value = '  оправено в SAP  ';
      realClick(h.w, h.doc.getElementById('sdroute-save')); await settle();
      const r = api(h, 'route_close');
      ok('една заявка route_close {id, comment}', r.length === 1 && r[0].id === 'm1' && /оправено в SAP/.test(r[0].comment) && keysOnly(r[0], ['id', 'comment']), JSON.stringify(r));
      const p = linePatches(h, 'm1')[0];
      ok('записът: received, кой / кога от сървъра, коментар — trim', p && p.via === 'razliki-api' && p.body.status === 'received' &&
        p.body.completed_by === 'Миглена Павлова' && !!p.body.completed_at && p.body.resolution_comment === 'оправено в SAP', JSON.stringify(p && p.body));
      const rp = repPatches(h);
      ok('бланката — в същия отговор (една заявка от браузъра), междускладова без имейл', rp.length === 1 && rp[0].body.reviewed === true && !('email_pending' in rp[0].body) && h.calls.razliki.length === 1, JSON.stringify(rp));
      ok('тост „бланката е затворена“, модалът — затворен', h.colors.some(c => /бланката е затворена/.test(c[0])) && !h.doc.getElementById('sdroute-ov'));
      ok('известията до обекта и склада тръгват', h.pushes.length === 2);
    }
    /* Не е последният ред → бланката НЕ е затворена и тостът го казва вярно. */
    const h2 = env(U.mig, [IREP('i1b')], [LN('m2', 'i1b', { difference_category: 'undelivered' }), LN('m3', 'i1b', { difference_category: 'undelivered' })],
      { groups: ['razliki_co'], tab: 'interstore' });
    h2.w.renderStockDiff();
    const b2 = q(h2, 'button.sd-route-close[data-lid="m2"]');
    if (ok('бутонът на първия от два реда', !!b2)) {
      realClick(h2.w, b2); await settle();
      h2.doc.getElementById('sdroute-comment').value = 'к';
      realClick(h2.w, h2.doc.getElementById('sdroute-save')); await settle();
      ok('не последен: бланката не е пипната', repPatches(h2).length === 0, JSON.stringify(repPatches(h2)));
      ok('не последен: тостът е точно „✅ Приключено“ (без „бланката е затворена“)', h2.colors.some(c => c[0] === '✅ Приключено') && !h2.colors.some(c => /бланката е затворена/.test(c[0])), JSON.stringify(h2.colors));
    }
  }

  section('10. D12 — 403 / 401 → червен тост с причината, модалът остава попълнен');
  {
    const h = env(U.mig, [IREP('i2')], [LN('n1', 'i2', { difference_category: 'undelivered' })], { groups: ['razliki_co'], tab: 'interstore',
      razliki: () => ({ status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямаш права за това действие' } }) });
    h.w.renderStockDiff();
    const b = q(h, 'button.sd-route-close[data-lid="n1"]');
    if (ok('бутонът', !!b)) {
      realClick(h.w, b); await settle();
      h.doc.getElementById('sdroute-comment').value = 'к';
      realClick(h.w, h.doc.getElementById('sdroute-save')); await settle();
      ok('червен тост „Грешка при запис: Нямаш права…“', red(h).some(m => m === 'Грешка при запис: Нямаш права за това действие'), JSON.stringify(h.colors));
      ok('модалът е отворен и попълнен', !!h.doc.getElementById('sdroute-ov') && h.doc.getElementById('sdroute-comment').value === 'к');
      ok('без известия', h.pushes.length === 0);
    }
    const h2 = env(U.mig, [IREP('i3')], [LN('o1', 'i3', { difference_category: 'undelivered' })], { groups: ['razliki_co'], tab: 'interstore',
      razliki: () => ({ status: 401, body: { ok: false, reason: 'session_expired', message: 'Сесията е изтекла — влез отново.' } }) });
    let reauth = 0;
    h2.w.kasaReauth = () => { reauth++; return Promise.reject(new Error('Сесията е изтекла.')); };
    h2.w.renderStockDiff();
    const b2 = q(h2, 'button.sd-route-close[data-lid="o1"]');
    if (b2) {
      realClick(h2.w, b2); await settle();
      h2.doc.getElementById('sdroute-comment').value = 'дълъг коментар';
      realClick(h2.w, h2.doc.getElementById('sdroute-save')); await settle();
    }
    ok('401 → прозорецът за вход', reauth === 1);
    ok('отказ от вход → модалът е попълнен, червен тост', !!h2.doc.getElementById('sdroute-ov') && h2.doc.getElementById('sdroute-comment').value === 'дълъг коментар' && red(h2).length > 0, JSON.stringify(h2.colors));
  }

  section('11. D12 от „🏷️ Проблемни артикули“ (sdPaCloseLines) — същият път; отказ → причината в тоста');
  {
    const h = env(U.mig, [IREP('i4')], [LN('p1', 'i4', { difference_category: 'wrong_barcode' })], { groups: ['razliki_co'], tab: 'interstore',
      razliki: () => ({ status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямаш права за това действие' } }) });
    const n = await h.w.sdPaCloseLines(['p1'], 'указание');
    ok('route_close е извикан', api(h, 'route_close').length === 1 && api(h, 'route_close')[0].comment === 'указание');
    ok('0 приключени, червен тост с причината', n === 0 && red(h).some(m => /не е приключен.*Нямаш права/.test(m)), JSON.stringify(h.colors));
  }

  section('12. D16 — „✓ Без имейл“: report_email_skip, часът от сървъра');
  {
    const h = env(U.cvet, [SREP('s9', { reviewed: true, email_pending: true })], [LN('q1', 's9', { type: 'writein', status: 'pending' })]);
    h.w.renderStockDiff();
    const b = q(h, 'button[data-rid="s9"][onclick^="sdSkipDiffEmail"]');
    if (ok('бутонът „✓ Без имейл“', !!b)) {
      realClick(h.w, b); await settle();
      const r = api(h, 'report_email_skip');
      ok('една заявка report_email_skip {id}', r.length === 1 && keysOnly(r[0], ['id']), JSON.stringify(r));
      const rp = repPatches(h)[0];
      ok('записът via razliki-api', rp && rp.via === 'razliki-api' && rp.body.email_pending === false && !!rp.body.email_skipped_at, JSON.stringify(rp));
      ok('тост „решена без имейл“', h.colors.some(c => /решена без имейл/.test(c[0])));
    }
    const h2 = env(U.cvet, [SREP('s10', { reviewed: true, email_pending: true })], [LN('q2', 's10', { type: 'writein', status: 'pending' })],
      { razliki: () => ({ status: 409, body: { ok: false, reason: 'conflict', message: 'Бланката вече не чака имейл — списъкът е опреснен' } }) });
    h2.w.renderStockDiff();
    const b2 = q(h2, 'button[data-rid="s10"][onclick^="sdSkipDiffEmail"]');
    if (b2) { realClick(h2.w, b2); await settle(); }
    ok('409 → червен тост с причината', red(h2).some(m => /вече не чака имейл/.test(m)), JSON.stringify(h2.colors));
  }

  section('13. D17 — „✉️ Изпрати“: писмото, после report_email_mark (без PATCH от браузъра)');
  {
    const h = env(U.cvet, [SREP('s11', { reviewed: true, email_pending: true })], [LN('r1', 's11', { type: 'missing', status: 'pending', quantity: 2 })]);
    let sent = 0;
    h.w.sendEmail = () => { sent++; return Promise.resolve({ ok: true, data: {} }); };
    h.w.openDiffEmailModal('s11'); await settle();
    const to = h.doc.getElementById('de-to');
    if (ok('модалът за имейл е отворен', !!to)) {
      to.value = 'dost@example.com';
      realClick(h.w, h.doc.getElementById('de-send-btn')); await settle(30);
      ok('писмото е пратено веднъж', sent === 1);
      const r = api(h, 'report_email_mark');
      ok('една заявка report_email_mark {id}', r.length === 1 && r[0].id === 's11' && keysOnly(r[0], ['id']), JSON.stringify(r));
      const rp = repPatches(h)[0];
      ok('записът via razliki-api: email_sent_at от сървъра, pending false, skipped null', rp && rp.via === 'razliki-api' &&
        !!rp.body.email_sent_at && rp.body.email_pending === false && rp.body.email_skipped_at === null, JSON.stringify(rp));
    }
    const h2 = env(U.cvet, [SREP('s12', { reviewed: true, email_pending: true })], [LN('r2', 's12', { type: 'missing', status: 'pending' })],
      { razliki: () => ({ status: 401, body: { ok: false, reason: 'session_expired', message: 'Сесията е изтекла — влез отново.' } }) });
    h2.w.kasaReauth = () => Promise.reject(new Error('Сесията е изтекла.'));
    h2.w.sendEmail = () => Promise.resolve({ ok: true, data: {} });
    h2.w.openDiffEmailModal('s12'); await settle();
    if (h2.doc.getElementById('de-to')) {
      h2.doc.getElementById('de-to').value = 'dost@example.com';
      realClick(h2.w, h2.doc.getElementById('de-send-btn')); await settle(30);
    }
    ok('пратено, но неотбелязано → червен тост „НЕ е отбелязана“', red(h2).some(m => /Имейлът е изпратен, но бланката НЕ е отбелязана/.test(m)), JSON.stringify(h2.colors));
  }

  section('14. Никъде запис през /rest/v1 към трите таблици извън razliki-api; в кода — без sbPatch / sbPost / sbDelete');
  {
    const bad = ALL.map(h => restWrites(h)).filter(x => x.length);
    ok('нула директни записа във всички среди (' + ALL.length + ')', bad.length === 0, JSON.stringify(bad));
    const src = fs.readFileSync(path.join(ROOT, 'stock-differences.js'), 'utf8');
    const body = name => {
      const i = src.indexOf('function ' + name + '(');
      if (i < 0) return null;
      const j = src.indexOf('\nfunction ', i + 10);
      return src.slice(i, j < 0 ? undefined : j);
    };
    ['sdRouteCloseApply', 'resolveDiffLine', 'autoCreateReturnFromDiff', 'sdToggleCreditNote', 'sdSkipDiffEmail', 'sendDiffEmail', 'sdPaCloseLines'].forEach(n => {
      const b = body(n);
      ok(n + ': няма sbPatch / sbPost / sbDelete / sbGetOk / sbGet', !!b && !/\bsb(Patch|Post|Delete|GetOk|Get)\(/.test(b), b ? '' : 'функцията липсва');
    });
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
