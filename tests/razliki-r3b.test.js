/* Разлики Р3б — D15, D22, D24-admin минават САМО през razliki-api
   (сесия razliki-r3b, 18.12.2026; план claude/spravochnici-razliki-dizajn.md
   т.1.2; решения на Тенчо 17.12: всичко-или-нищо при многостъпков запис;
   файловете се трият от браузъра САМО след успешен запис и само тези, които
   сървърът върне):
     D15 submitSDMove (report_move) · D22 sdDelete (line_delete) ·
     D24 sdDeleteReport на admin (report_delete).

   Истински клик по бутоните на рендера; емулацията на сървъра е в harness-а и
   смята със СЪЩИЯ rules.js като едж функцията (синхронът —
   tests/razliki-rules-sync.test.js, секция 10; функцията —
   supabase/functions/razliki-api/handler-r3b.test.ts, Deno; SQL —
   tests/razliki-r3b-schema.test.js). Твърденията:
     1.  офисът (accounting): ✕ → ЕДНА заявка line_delete {id}; файловете —
         ПОСЛЕ, само върнатите от сървъра;
     2.  admin: 🗑 → report_delete {id}; съобщението от счетоводството — в
         същия отговор, без PATCH от браузъра; файловете — СЛЕД записа;
     3.  admin: D15 през модала → report_move {id, picks, order}; без audit_log
         и без GET „За връщане“ от браузъра;
     4.  обектът и складът: нито ✕, нито 🗑, нито „Премести“; директно
         извикване → нула заявки;
     5.  403 / 409 / 401 → червен тост с текста от сървъра, НИТО един файл не е
         трит, локалното състояние (посоката) не е сменено;
     6.  във всички среди — НУЛА записа през /rest/v1 към differences_reports /
         stock_differences / stock_returns / storno_notes / audit_log извън
         razliki-api; в кода на трите функции няма sbPatch / sbPost /
         sbDelete / sbGet.

   Мутационна проверка (18.12.2026, сесия razliki-r3b; всеки мутант — върху
   файла в worktree-а, после файлът е върнат и сверен с git diff; чистата база —
   exit 0 на петте: Deno handler-r3b, razliki-rules-sync, този тест,
   razliki-r3b-schema, sd-move-direction; мутант „убит“ = exit ≠ 0 на поне
   един). Резултатът — в claude/log/2026-12-18-razliki-r3b.md и тук:
     М1  handler D15 без rzCanReviewDiff                       → Deno
     М2  rules   D15 pallet_inbound позволен                   → Deno, синхрон
     М3  handler D15 без сверката picks ↔ редовете             → Deno
     М4  handler D22 без rzCanReviewDiff                       → Deno
     М5  handler D22 „return“ отказ → 200                      → Deno
     М6  handler D24 rzCanDeleteReport = rzCanReviewDiff       → Deno, синхрон
     М7  SQL     D22 трие и взетите връщания                   → razliki-r3b-schema
     М8  SQL     D24 без връщането на съобщението в „Отворено“  → razliki-r3b-schema
     М9  SQL     D15 без проверката за „За връщане“            → razliki-r3b-schema
     М10 SQL     files_unused без stock_returns.photos         → razliki-r3b-schema
     М11 браузър D22 трие файловете ПРЕДИ отговора             → този тест
     М12 браузър D24 трие файловете и при провал               → този тест
     М13 браузър D15 сменя посоката локално и при провал       → този тест
     М14 браузър D22 провалът — тихо (без тост)                → този тест
   Вариант Б за връщанията (решение на Тенчо 18.12, втори кръг — същият ред):
     М15 SQL     D22 не трие чакащото връщане (сирак остава)   → razliki-r3b-schema
     М16 SQL     D24 не трие чакащите връщания                → razliki-r3b-schema
     М17 SQL     D24 запис не от Разлики не спира             → razliki-r3b-schema
     М18 handler D24 взето връщане → 200                      → Deno
     М19 handler D22 чакащото не се отчита (returns_dropped)  → Deno
   Празен статус в „За връщане“ (поправка на Тенчо 18.12, трети кръг):
     М20 SQL     D22 delete без coalesce(sr.status,'pending')  → razliki-r3b-schema
     М21 SQL     D24 delete без coalesce                       → razliki-r3b-schema
     М22 SQL     D22 проверката без coalesce                   → razliki-r3b-schema
     (М22 е еквивалентен по поведение — NULL in (…) пак не спира; хваща го само
     статичният тест. SQL мутантите изобщо — само статично: Deno емулира rpc-то.)
   Поправката на Р3а в същата миграция (razliki_line_resolve, решение 18.12):
     М23 SQL     миграцията — без coalesce в delete-а           → razliki-r3b-schema
     М24 SQL     друга промяна в тялото (без „storno“)          → razliki-r3b-schema
     М25 SQL     rollback-ът — с coalesce (не тялото на Р3а)    → razliki-r3b-schema
     М26 SQL     rollback-ът — без grant на service_role        → razliki-r3b-schema
   Р3б2 — триенето на ред затваря бланката (находка Троян, 18.12; + Deno r2 и
   razliki-r3b2-schema в кръга):
     М27 SQL     D22 без затварянето                           → razliki-r3b2-schema
     М28 SQL     D23 без затварянето                           → razliki-r3b2-schema
     М29 SQL     затваря и вече прегледана бланка              → razliki-r3b2-schema
     М30 handler D23 report_closed винаги false                → Deno (handler-r2)
     М31 handler D22 report_closed винаги false                → Deno (handler-r3b)
     М32 браузър D23 тостът без „приключена“                   → този тест §5б
     М33 SQL     даннова: пипа и email_pending                 → razliki-r3b2-schema
     М34 SQL     даннова: без условието reviewed = false       → razliki-r3b2-schema
   (М27–М29 са върху първия вариант с два преписани блока; след решението на
   Тенчо 18.12 правилото е в ЕДНА помощна razliki_report_close_if_done — по посока:)
     М35 SQL     помощната без клона за доставчик / Сторна     → razliki-r3b2-schema
     М36 SQL     доставчик по „received“ вместо по типа        → razliki-r3b2-schema
     М37 SQL     междускладова без „Между обекти“              → razliki-r3b2-schema
     М38 SQL     D22 без повикването на помощната              → razliki-r3b2-schema
     М39 SQL     D23 без помощната                             → razliki-r3b2-schema
     М40 SQL     помощната затваря и прегледана бланка         → razliki-r3b2-schema
     М41 SQL     помощната затваря бланка без редове           → razliki-r3b2-schema
     М42 SQL     помощната с EXECUTE за service_role           → razliki-r3b2-schema
   (SQL мутантите — само статично; поведението по посока — Deno r2 / r3b и §5б.)
   Кръгът — 18.12.2026: базата exit 0 на петте; всичките 42 — убити (14 + 5 за вариант Б + 3 за празния статус + 4 за поправката на Р3а + 8 + 8 за Р3б2)
   (скриптът сверява, че файловете са върнати). Оцелели: няма. Правилата и SQL
   (М1–М10) не се хващат от този тест сам: емулацията в harness-а смята със
   същия rules.js, а SQL не се пуска — за тях са Deno, синхронът и schema.

   Пускане:  node tests/razliki-r3b.test.js .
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
const SB = 'https://xiwkdiqqplgdcrkewgtv.supabase.co';
const FU = SB + '/storage/v1/object/public/bulletin-files/differences/';
const U = {
  admin: { id: 'u-a', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', assigned_stores: [] },
  acc: { id: 'u-acc', email: 'acc@temax.bg', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис', assigned_stores: [] },
  mgr: { id: 'u-m', email: 'm@temax.bg', display_name: 'Управител Враца', role: 'manager', store_name: STORE, assigned_stores: [] },
  wh: { id: 'u-w', email: 'w@temax.bg', display_name: 'Склад Добрич', role: 'logistics', store_name: WH, assigned_stores: [] }
};
const H1 = new Date(Date.now() - 3600e3).toISOString();
const SREP = (id, o) => Object.assign({ id, direction: 'supplier', store_name: STORE, counterpart: 'ТЕСИ ООД', document_number: '180',
  doc_date: '2026-12-01', submitted_by: 'Управител Враца', reviewed: false, email_pending: false, created_at: H1, photos: [] }, o || {});
const LN = (id, rid, o) => Object.assign({ id, report_id: rid, store_name: STORE, supplier: 'ТЕСИ ООД', material_code: '47' + id.length, material_name: 'Артикул ' + id,
  quantity: 10, quantity_received: 8, quantity_supplier_doc: null, type: null, status: 'pending', warehouse_response: null, store_response: null, created_at: H1,
  created_by: 'Управител Враца', attachments: [], credit_note_issued: false, order_number: null, difference_category: 'excess' }, o || {});

const clone = x => JSON.parse(JSON.stringify(x));
const settle = async (n) => { for (let i = 0; i < (n || 16); i++) await ticks(); };
const ALL = [];

function env(user, reps, lines, o) {
  o = o || {};
  const h = boot({
    modules: ['transport.js', 'bulletin.js', 'stock-returns.js', 'stock-differences.js'],
    user, confirm: true, fail: o.fail, razliki: o.razliki,
    data: {
      differences_reports: clone(reps), stock_differences: clone(lines), stock_returns: clone(o.returns || []), transport_orders: [],
      users: [], contacts: [], stores: [], stock_diff_swaps: clone(o.swaps || []), storno_notes: clone(o.notes || []), storno_note_replies: [],
      product_catalog: [], suppliers: [], audit_log: []
    }
  });
  h.colors = [];
  const t0 = h.w.toast;
  h.w.toast = (msg, c) => { h.colors.push([String(msg), c]); t0(msg, c); };
  h.w.sdData = clone(lines); h.w.diffReports = clone(reps);
  h.w.sdSwaps = clone(o.swaps || []); h.w.sdNotes = clone(o.notes || []); h.w.transportOrders = [];
  h.w.sdReturnLinked = {};
  h.w.sdMe = { groups: [], is_regional: false, stores: [] };
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = '';
  h.w.sdDirTab = o.tab || 'supplier'; h.w.sdView = o.view || 'reports';
  h.w.sdShowDone = {};
  reps.forEach(r => { h.w.sdShowDone[r.id] = true; });
  h.w.sdStoreSubmitters = { store: null, names: null };
  h.pushes = [];
  h.w.pushInterstoreDiff = (t, title, msg) => { h.pushes.push([t, title, msg]); return Promise.resolve({ ok: true }); };
  h.loads = 0;
  h.w.loadStockDiff = () => { h.loads++; };   /* без презареждане — проверяваме записа */
  ALL.push(h);
  return h;
}
const red = h => h.colors.filter(c => c[1] === '#dc2626').map(c => c[0]);
const api = (h, a) => h.calls.razliki.filter(b => b.action === a);
const mod = h => h.doc.getElementById('mod-stock-diff');
const keysOnly = (b, allowed) => Object.keys(b).every(k => ['action', 'session'].concat(allowed).indexOf(k) >= 0);
const storageDels = h => (h.calls.del || []).filter(u => String(u).indexOf('/storage/v1/object/') >= 0);
const RX = /\/rest\/v1\/(differences_reports|stock_differences|stock_returns|storno_notes|audit_log)\b/;
const restWrites = h => h.calls.post.concat(h.calls.patch).concat((h.calls.del || []).map(u => ({ url: u })))
  .filter(c => RX.test(String(c.url)) && c.via !== 'razliki-api' && String(c.url).indexOf('via=razliki-api') < 0);
const restReturnReads = h => (h.calls.get || []).filter(u => /\/rest\/v1\/stock_returns\b/.test(String(u)) && /diff_line_id=in\./.test(String(u)) && String(u).indexOf('via=razliki-api') < 0);
const xBtn = (h, id) => h.doc.querySelector('button[onclick^="sdDelete("][data-id="' + id + '"]');
const binBtn = (h, rid) => h.doc.querySelector('button[onclick^="sdDeleteReport("][data-rid="' + rid + '"]');
const moveBtn = (h, rid) => h.doc.querySelector('button[onclick^="openSDMoveModal("][data-rid="' + rid + '"]');
/* ✕ е в главната таблица — само на ред с тип (нерешените са в картата); 🗑 и
   „Премести“ — в картата на бланката. */
function renderLines(h) { h.w.sdView = 'lines'; h.w.renderStockDiff(); }
function renderReports(h) { h.w.sdView = 'reports'; h.w.renderStockDiff(); }

(async () => {
  section('1. Офисът (accounting): ✕ на ред → line_delete; файловете — след отговора, само върнатите');
  {
    const lines = [LN('a1', 's1', { type: 'missing', attachments: [{ type: 'image', url: FU + 'a1.jpg', filename: 'a1' }, { type: 'file', url: FU + 'rep.pdf', filename: 'и на бланката' }] }), LN('a2', 's1')];
    const h = env(U.acc, [SREP('s1', { photos: [{ url: FU + 'rep.pdf', name: 'стокова', kind: 'stokova' }] })], lines);
    renderLines(h);
    const b = xBtn(h, 'a1');
    if (ok('✕ е на реда за офиса', !!b)) {
      realClick(h.w, b); await settle();
      const r = api(h, 'line_delete');
      ok('една заявка line_delete {id}', r.length === 1 && r[0].id === 'a1' && keysOnly(r[0], ['id']), JSON.stringify(r));
      const dels = h.calls.del.map(String);
      const li = dels.findIndex(u => /stock_differences\?id=eq\.a1&via=razliki-api/.test(u));
      const st = storageDels(h);
      ok('записът via razliki-api', li >= 0, dels.join(' | '));
      ok('трие се само a1.jpg (rep.pdf стои в снимките на бланката)', st.length === 1 && /differences\/a1\.jpg$/.test(st[0]), st.join(' | '));
      ok('файлът — СЛЕД записа', dels.indexOf(st[0]) > li, dels.join(' | '));
      ok('зелен тост „✓ Изтрит“', h.colors.some(c => c[0] === '✓ Изтрит' && c[1] === '#16a34a'), JSON.stringify(h.colors));
    }
  }
  {
    /* Чакащо връщане по реда — сървърът го трие в същата транзакция. */
    const h = env(U.acc, [SREP('s2')], [LN('b1', 's2', { type: 'return' }), LN('b2', 's2')],
      { returns: [{ id: 'sr1', diff_line_id: 'b1', source: 'diff', status: 'pending' }] });
    renderLines(h);
    if (xBtn(h, 'b1')) { realClick(h.w, xBtn(h, 'b1')); await settle(); }
    ok('чакащото връщане — в същия отговор (DELETE via razliki-api), без заявка от браузъра',
      h.calls.del.some(u => /stock_returns\?diff_line_id=eq\.b1&.*via=razliki-api/.test(String(u))) && api(h, 'line_delete').length === 1, h.calls.del.join(' | '));
  }

  section('2. admin: 🗑 цяла бланка → report_delete; съобщението и файловете');
  {
    const reps = [SREP('w1', { direction: 'wrong_receipt', photos: [{ url: FU + 'w1.pdf', name: 's', kind: 'stokova' }] })];
    const lines = [LN('c1', 'w1', { difference_category: 'unbilled_received', attachments: [{ type: 'image', url: FU + 'c1.jpg', filename: 'c1' }] })];
    const h = env(U.admin, reps, lines, { tab: 'wrong_receipt', notes: [{ id: 'n1', report_id: 'w1', status: 'storno', store_name: STORE, body: 'x', files: [] }] });
    renderReports(h);
    const b = binBtn(h, 'w1');
    if (ok('🗑 е на картата за admin', !!b)) {
      realClick(h.w, b); await settle();
      const r = api(h, 'report_delete');
      ok('една заявка report_delete {id}', r.length === 1 && r[0].id === 'w1' && keysOnly(r[0], ['id']), JSON.stringify(r));
      const np = h.calls.patch.filter(p => p.table === 'storno_notes');
      ok('съобщението → „Отворено“ в същата транзакция (via razliki-api)', np.length === 1 && np[0].via === 'razliki-api' && np[0].body.status === 'open', JSON.stringify(np));
      const n = h.w.sdNotes.find(x => x.id === 'n1');
      ok('… и в паметта на браузъра', n.status === 'open' && n.report_id === null);
      const dels = h.calls.del.map(String);
      const ri = dels.findIndex(u => /differences_reports\?id=eq\.w1&via=razliki-api/.test(u));
      const st = storageDels(h);
      ok('двата файла — изтрити', st.length === 2, st.join(' | '));
      ok('файловете — СЛЕД записа', ri >= 0 && st.every(u => dels.indexOf(u) > ri), dels.join(' | '));
      ok('зелен тост „✓ Бланката е изтрита“', h.colors.some(c => c[0] === '✓ Бланката е изтрита' && c[1] === '#16a34a'), JSON.stringify(h.colors));
    }
  }

  section('3. admin: D15 през модала → report_move {id, picks, order}');
  {
    const h = env(U.admin, [SREP('m1')], [LN('d1', 'm1', { type: null, status: 'new', difference_category: 'excess' }), LN('d2', 'm1', { type: null, status: 'new', difference_category: 'damaged' })]);
    renderReports(h);
    const b = moveBtn(h, 'm1');
    if (ok('„🧾 Премести в Сторна“ е на картата', !!b)) {
      realClick(h.w, b); await settle();
      const sel = h.doc.querySelector('#sdm-ov .sdm-cat[data-id="d2"]');
      if (sel) sel.value = 'billed_not_received';
      h.doc.getElementById('sdm-order').value = '4100135756';
      realClick(h.w, btn(h.doc.getElementById('sdm-ov'), '🧾 Премести')); await settle();
      const r = api(h, 'report_move');
      ok('една заявка report_move {id, picks, order}', r.length === 1 && r[0].id === 'm1' && r[0].order === '4100135756' &&
        r[0].picks.d1 === 'unbilled_received' && r[0].picks.d2 === 'billed_not_received' && keysOnly(r[0], ['id', 'picks', 'order']), JSON.stringify(r));
      ok('без GET „За връщане“ от браузъра', restReturnReads(h).length === 0, JSON.stringify(h.calls.get));
      ok('без audit_log от браузъра', !h.calls.post.some(p => p.table === 'audit_log'));
      ok('посоката в паметта — „Сторна“', h.w.diffReports.find(x => x.id === 'm1').direction === 'wrong_receipt');
      ok('push до обекта', h.pushes.length === 1 && h.pushes[0][0] === STORE, JSON.stringify(h.pushes));
    }
  }

  section('4. Обектът и складът: без бутоните; директно → нула заявки');
  for (const [name, u] of [['обектът', U.mgr], ['складът', U.wh]]) {
    const reps = [SREP('o1', { counterpart: name === 'складът' ? WH : 'ТЕСИ ООД' })];
    const h = env(u, reps, [LN('e1', 'o1'), LN('e2', 'o1')]);
    renderLines(h);
    ok(name + ': няма ✕', !xBtn(h, 'e1'));
    renderReports(h);
    ok(name + ': няма 🗑 и „Премести“', !binBtn(h, 'o1') && !moveBtn(h, 'o1'));
    h.w.sdDelete('e1'); h.w.sdDeleteReport('o1'); h.w.submitSDMove('o1'); await settle();
    ok(name + ': директно извикване → нула заявки към razliki-api', h.calls.razliki.length === 0, JSON.stringify(h.calls.razliki));
    ok(name + ': червен тост за правото', red(h).length >= 1, JSON.stringify(h.colors));
  }

  section('5. Откази от сървъра: червен тост с текста; файлове — не; посоката — не');
  {
    /* 409 — размяна (емулацията по w.sdSwaps). */
    const h = env(U.acc, [SREP('x1')], [LN('f1', 'x1', { type: 'missing', attachments: [{ type: 'image', url: FU + 'f1.jpg', filename: 'f1' }] }), LN('f2', 'x1')],
      { swaps: [{ id: 'sw', from_line_id: 'f1', to_line_id: 'zz', status: 'open' }] });
    renderLines(h);
    if (xBtn(h, 'f1')) { realClick(h.w, xBtn(h, 'f1')); await settle(); }
    ok('D22 размяна → 409, червен тост с причината', red(h).some(m => /Записът НЕ беше изтрит: Редът участва в размяна/.test(m)), JSON.stringify(h.colors));
    ok('… файл не е трит', storageDels(h).length === 0);
    ok('… списъкът е опреснен', h.loads >= 1);
  }
  {
    /* 409 — взето връщане. */
    const h = env(U.admin, [SREP('x2', { photos: [{ url: FU + 'x2.jpg', name: 'p' }] })], [LN('g1', 'x2', { type: 'return', status: 'taken' })],
      { returns: [{ id: 'sr2', diff_line_id: 'g1', source: 'diff', status: 'taken' }] });
    renderReports(h);
    if (binBtn(h, 'x2')) { realClick(h.w, binBtn(h, 'x2')); await settle(); }
    ok('D24 взето връщане → 409, червен тост', red(h).some(m => /Бланката НЕ е изтрита: Бланката има взето връщане/.test(m)), JSON.stringify(h.colors));
    ok('… файлове не са трити', storageDels(h).length === 0, storageDels(h).join(' | '));
  }
  {
    /* 403 от сървъра (правото е сменено между зареждането и клика). */
    const h = env(U.acc, [SREP('x3')], [LN('h1', 'x3', { type: 'writein' }), LN('h2', 'x3')],
      { razliki: () => ({ status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямаш права за това действие' } }) });
    renderLines(h);
    if (xBtn(h, 'h1')) { realClick(h.w, xBtn(h, 'h1')); await settle(); }
    ok('D22 403 → червен тост с причината', red(h).some(m => m === '⚠️ Записът НЕ беше изтрит: Нямаш права за това действие'), JSON.stringify(h.colors));
  }
  {
    /* 409 при D15 — ред решен междувременно. */
    const h = env(U.admin, [SREP('x4')], [LN('k1', 'x4', { type: null, status: 'new' })],
      { razliki: () => ({ status: 409, body: { ok: false, reason: 'typed', message: 'Бланката има решен ред — първо върни типа, после смени посоката' } }) });
    renderReports(h);
    if (moveBtn(h, 'x4')) {
      realClick(h.w, moveBtn(h, 'x4')); await settle();
      h.doc.getElementById('sdm-order').value = '4100135756';
      realClick(h.w, btn(h.doc.getElementById('sdm-ov'), '🧾 Премести')); await settle();
    }
    ok('D15 409 → червен тост „Посоката НЕ е сменена: …“', red(h).some(m => /Посоката НЕ е сменена: Бланката има решен ред/.test(m)), JSON.stringify(h.colors));
    ok('… посоката в паметта — непроменена', h.w.diffReports.find(x => x.id === 'x4').direction === 'supplier');
    ok('… категорията в паметта — непроменена', h.w.sdData.find(x => x.id === 'k1').difference_category === 'excess');
    ok('… без push', h.pushes.length === 0);
  }
  {
    /* 401 — изтекла сесия, отказ от повторния вход. */
    const h = env(U.admin, [SREP('x5', { photos: [{ url: FU + 'x5.jpg', name: 'p' }] })], [LN('m1', 'x5')],
      { razliki: () => ({ status: 401, body: { ok: false, reason: 'session_expired', message: 'Сесията е изтекла — влез отново.' } }) });
    let reauth = 0;
    h.w.kasaReauth = () => { reauth++; return Promise.reject(new Error('Сесията е изтекла.')); };
    renderReports(h);
    if (binBtn(h, 'x5')) { realClick(h.w, binBtn(h, 'x5')); await settle(); }
    ok('D24 401 → прозорецът за вход', reauth === 1);
    ok('… червен тост', red(h).some(m => /Бланката НЕ е изтрита: Сесията е изтекла/.test(m)), JSON.stringify(h.colors));
    ok('… файлове не са трити', storageDels(h).length === 0);
  }
  {
    /* Сървърът пада (500) — нищо не е трито, файловете също. */
    const h = env(U.acc, [SREP('x6')], [LN('n1', 'x6', { type: 'missing', attachments: [{ type: 'image', url: FU + 'n1.jpg', filename: 'n1' }] }), LN('n2', 'x6')],
      { fail: { DELETE: { status: 500, body: { message: 'Вътрешна грешка.' }, url: /stock_differences\?id=eq\.n1/ } } });
    renderLines(h);
    if (xBtn(h, 'n1')) { realClick(h.w, xBtn(h, 'n1')); await settle(); }
    ok('D22 500 → червен тост', red(h).some(m => /Записът НЕ беше изтрит/.test(m)), JSON.stringify(h.colors));
    ok('… файлът на реда не е трит', storageDels(h).length === 0, storageDels(h).join(' | '));
  }

  section('5б. Р3б2 — триенето на ред затваря бланката, ако останалите са „Приети“ (Троян, e78b28fd…)');
  {
    /* D23 — обектът: 🗑 на последния отворен ред; другите два — received. */
    const IREP = (id, o) => SREP(id, Object.assign({ direction: 'interstore', counterpart: WH, outbound_doc: '8012' }, o || {}));
    const mk = (open2) => {
      const lines = [LN('t1', 'i1', { status: 'received', difference_category: 'undelivered' }), LN('t2', 'i1', { status: open2 ? 'new' : 'received', difference_category: 'undelivered' }),
        LN('t3', 'i1', { status: 'new', difference_category: 'undelivered' })];
      const h = env(U.mgr, [IREP('i1')], lines, { tab: 'interstore' });
      h.w.sdStoreSubmitters = { store: STORE, names: { 'Управител Враца': 1, 'm@temax.bg': 1 } };
      renderReports(h);
      return h;
    };
    const h = mk(false);
    const b = h.doc.querySelector('button.sd-line-del[data-lid="t3"]');
    if (ok('D23: 🗑 е на отворения ред за обекта', !!b)) {
      realClick(h.w, b); await settle();
      const r = api(h, 'line_delete_own');
      ok('D23: една заявка line_delete_own {id}', r.length === 1 && r[0].id === 't3' && keysOnly(r[0], ['id']), JSON.stringify(r));
      const rp = h.calls.patch.filter(x => x.table === 'differences_reports');
      ok('D23: бланката е затворена в същия отговор (via razliki-api), без имейл (interstore)', rp.length === 1 && rp[0].via === 'razliki-api' &&
        rp[0].body.reviewed === true && !('email_pending' in rp[0].body), JSON.stringify(rp));
      ok('D23: тост „бланката е приключена“', h.colors.some(c => c[0] === '✓ Редът е изтрит — бланката е приключена'), JSON.stringify(h.colors));
    }
    const h2 = mk(true);
    const b2 = h2.doc.querySelector('button.sd-line-del[data-lid="t3"]');
    if (b2) { realClick(h2.w, b2); await settle(); }
    ok('D23: остава отворен ред → бланката НЕ се пипа, обикновен тост', h2.calls.patch.filter(x => x.table === 'differences_reports').length === 0 &&
      h2.colors.some(c => c[0] === '✓ Редът е изтрит'), JSON.stringify(h2.colors));
  }
  {
    /* D23 — доставчик: обектът трие последния нерешен ред, другият е с тип → затворена + чака имейл. */
    const mkS = (typed) => {
      const h = env(U.mgr, [SREP('s9')], [LN('v1', 's9', { type: typed ? 'writein' : null, status: typed ? 'pending' : 'new' }), LN('v2', 's9', { status: 'new' })]);
      h.w.sdStoreSubmitters = { store: STORE, names: { 'Управител Враца': 1, 'm@temax.bg': 1 } };
      renderReports(h);
      const b = h.doc.querySelector('button.sd-line-del[data-lid="v2"]');
      return { h, b };
    };
    const a1 = mkS(true);
    if (ok('D23 доставчик: 🗑 е на нерешения ред', !!a1.b)) {
      realClick(a1.h.w, a1.b); await settle();
      const rp = a1.h.calls.patch.filter(x => x.table === 'differences_reports');
      ok('D23 доставчик: останалите с тип → бланката е затворена и чака имейл', rp.length === 1 && rp[0].body.reviewed === true && rp[0].body.email_pending === true, JSON.stringify(rp));
      ok('D23 доставчик: тост „бланката е приключена“', a1.h.colors.some(c => c[0] === '✓ Редът е изтрит — бланката е приключена'), JSON.stringify(a1.h.colors));
    }
    const a2 = mkS(false);
    if (a2.b) { realClick(a2.h.w, a2.b); await settle(); }
    ok('D23 доставчик: остава нерешен ред → бланката не се пипа', a2.h.calls.patch.filter(x => x.table === 'differences_reports').length === 0 &&
      a2.h.colors.some(c => c[0] === '✓ Редът е изтрит'), JSON.stringify(a2.h.colors));
  }
  {
    /* D22 — офисът: ✕ на ред с тип; другият — received. */
    const h = env(U.acc, [SREP('i2', { direction: 'interstore', counterpart: WH })],
      [LN('u1', 'i2', { status: 'received' }), LN('u2', 'i2', { type: 'missing', status: 'pending' })], { tab: 'interstore' });
    renderLines(h);
    if (xBtn(h, 'u2')) { realClick(h.w, xBtn(h, 'u2')); await settle(); }
    ok('D22: последният незатворен ред → тост „✓ Изтрит — бланката е приключена“', h.colors.some(c => c[0] === '✓ Изтрит — бланката е приключена'), JSON.stringify(h.colors));
  }

  section('6. Никъде запис през /rest/v1 извън razliki-api; в кода — без sb*');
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
    ['sdDelete', 'sdDeleteReport', 'submitSDMove'].forEach(n => {
      const b = body(n);
      ok(n + ': няма sbPatch / sbPost / sbDelete / sbGetOk / sbGet', !!b && !/\bsb(Patch|Post|Delete|GetOk|Get)\(/.test(b), b ? '' : 'функцията липсва');
    });
    ok('sdDeleteReportFiles (файлове ПРЕДИ редовете) го няма', src.indexOf('function sdDeleteReportFiles(') < 0);
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
