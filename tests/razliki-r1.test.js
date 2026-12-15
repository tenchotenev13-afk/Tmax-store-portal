/* Разлики Р1 — записите D1, D2, D3, D18–D21 минават САМО през razliki-api
   (сесия razliki-r1, 14.12.2026; план claude/spravochnici-razliki-dizajn.md
   т.5, решения 7 и 8 от 09.12).

   Истински клик по бутоните; емулацията на сървъра е в harness-а и прилага
   СЪЩИТЕ правила като едж функцията (supabase/functions/razliki-api/rules.js,
   синхронът — tests/razliki-rules-sync.test.js). Твърденията:
     1. подаване от обекта (своя) → ЕДНА заявка report_submit; без кой /
        статус / report_id от браузъра; бланка + редове през razliki-api;
     2. подаване от офиса за обект от обхвата му (accounting с 2 обекта) —
        минава; за обект извън обхвата — 403 и червен toast, формата остава;
     3. склад → 403 (сървърът), бутонът „📝 Подай бланка“ го няма;
     4. нов ред („Добави“, офис) и редакция („Запази“) → line_save без / с id;
     5. корекция от обекта („Запази корекцията“) → line_correct;
     6. файл на реда и снимка на бланката — добавяне (D18 / D19) и махане
        (D21, през „✕“ и потвърждението в страницата); файл в модала (D20);
     7. 401 session_expired → прозорецът за вход; отказ → формата е отворена
        и попълнена, червен toast; вход → същата заявка се праща пак;
     8. 403 → видим червен toast с причината;
     9. във всички сценарии: НУЛА записа през /rest/v1 към differences_reports
        и stock_differences (всичко е via razliki-api).

   Мутационна проверка (14.12.2026; всеки мутант — върху stock-differences.js
   в worktree-а, после файлът е върнат и сверен с cmp; чистият код: exit 0):
     М1 submitDiffReport пак праща submitted_by в бланката          → 1 ❌ (т.1)
     М2 submitSD праща към line_save без id при редакция            → 2 ❌ (т.4)
     М3 razlikiApi без kasaReauth при 401 (връща направо грешката)  → 1 ❌ (т.7)
     М4 razlikiFail без цвят (обикновен toast)                      → 4 ❌ (т.2, 7, 8)
     М5 sdUploadLineAttachment пак през sbPatch към stock_differences → 3 ❌ (т.6, 9)
   Всички — exit 1. Неуловени: няма. Чистият код: 57/57, exit 0.

   Пускане:  node tests/razliki-r1.test.js .
*/
'use strict';
process.env.TZ = 'Europe/Sofia';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn, ticks, fire, guard } = H;

const STORE = 'Враца';
const WH = 'Логистичен склад Добрич';
const BKT = 'https://xiwkdiqqplgdcrkewgtv.supabase.co/storage/v1/object/public/bulletin-files/';
const U = {
  store:  { id: 'u-st', email: 'vraca@temax.bg', display_name: 'Управител Враца', role: 'manager', store_name: STORE, assigned_stores: [] },
  office: { id: 'u-acc', email: 'acc@temax.bg', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис', assigned_stores: [STORE, 'Габрово'] },
  admin:  { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', assigned_stores: [] },
  wh:     { id: 'u-wh', email: 'wh@temax.bg', display_name: 'Склад Добрич', role: 'logistics', store_name: WH, assigned_stores: [] }
};
const REP = { id: 'r1', direction: 'supplier', store_name: STORE, counterpart: 'ТЕСИ ООД', document_number: '180486328', doc_date: '2026-12-10',
  submitted_by: 'Управител Враца', general_comment: '', reviewed: false, created_at: new Date(Date.now() - 3600e3).toISOString(),
  photos: [{ url: BKT + 'differences/st1.pdf', name: 'st1.pdf', kind: 'stokova' }, { url: BKT + 'differences/p1.jpg', name: 'p1.jpg' }, { url: BKT + 'differences/p2.jpg', name: 'p2.jpg' }] };
const LINE = { id: 'l1', report_id: 'r1', store_name: STORE, supplier: 'ТЕСИ ООД', material_code: '47164', material_name: 'ЛАЙСНА', quantity: 2,
  quantity_received: 1, unit: 'бр', difference_category: 'undelivered', type: null, status: 'new', comment: null, resolution_comment: null,
  order_number: null, confirmed_date: null, warehouse_response: null, store_response: null, created_at: REP.created_at,
  attachments: [{ type: 'image', url: BKT + 'stock-differences/sd_l1_1.jpg', filename: 'ред.jpg' }] };

const clone = x => JSON.parse(JSON.stringify(x));
const settle = async (n) => { for (let i = 0; i < (n || 12); i++) await ticks(); };
const ALL = [];   /* всички среди — за общата проверка 9 */

function env(user, o) {
  o = o || {};
  const h = boot({
    modules: ['transport.js', 'bulletin.js', 'stock-returns.js', 'stock-differences.js'],
    user, confirm: true, fail: o.fail, razliki: o.razliki,
    data: {
      differences_reports: clone(o.reps || [REP]), stock_differences: clone(o.lines || [LINE]), stock_returns: [], transport_orders: [],
      users: [{ store_name: STORE, display_name: 'Управител Враца', email: 'vraca@temax.bg', active: true }], contacts: [], stores: [],
      stock_diff_swaps: [], storno_notes: [], storno_note_replies: [], product_catalog: [], suppliers: []
    }
  });
  h.colors = [];
  const t0 = h.w.toast;
  h.w.toast = (msg, c) => { h.colors.push([String(msg), c]); t0(msg, c); };
  h.w.sdData = clone(o.lines || [LINE]); h.w.diffReports = clone(o.reps || [REP]);
  h.w.sdSwaps = []; h.w.sdNotes = []; h.w.transportOrders = [];
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = ''; h.w.sdDirTab = 'supplier'; h.w.sdView = 'reports';
  h.w.sdShowDone = { r1: true };
  h.w.sdStoreSubmitters = user.store_name === STORE ? { store: STORE, names: { 'Управител Враца': 1, 'vraca@temax.bg': 1 } } : { store: null, names: null };
  h.w.loadAllSuppliers = () => Promise.resolve(['ТЕСИ ООД']);
  h.w.invalidateSuppliersCache && h.w.invalidateSuppliersCache();
  h.w.loadStockDiff = () => {};               /* без презареждане от „базата“ — проверяваме записа */
  ALL.push(h);
  return h;
}
const red = h => h.colors.filter(c => c[1] === '#dc2626').map(c => c[0]);
const api = (h, a) => h.calls.razliki.filter(b => b.action === a);
/* Записи към двете таблици, които НЕ са минали през razliki-api. */
const restWrites = h => h.calls.post.concat(h.calls.patch).concat((h.calls.del || []).map(u => ({ url: u })))
  .filter(c => /\/rest\/v1\/(differences_reports|stock_differences)\b/.test(String(c.url)) && c.via !== 'razliki-api');

async function openForm(h, store) {
  h.w.renderStockDiff();
  const b = btn(h.doc.getElementById('mod-stock-diff'), '📝 Подай бланка');
  if (!b) return false;
  realClick(h.w, b); await settle();
  const dir = h.doc.getElementById('diff-direction');
  if (dir.value !== 'supplier') { dir.value = 'supplier'; fire(h.w, dir, 'change'); await settle(); }
  const st = h.doc.getElementById('diff-store');
  if (store && st && st.tagName === 'SELECT') {
    if (!Array.prototype.some.call(st.options, op => op.value === store)) st.insertAdjacentHTML('beforeend', '<option>' + store + '</option>');
    st.value = store; if (st.getAttribute('onchange')) fire(h.w, st, 'change'); await settle();
  }
  const cp = h.doc.getElementById('diff-counterpart');
  if (cp.options.length > 1) cp.selectedIndex = 1; else cp.innerHTML = '<option>ТЕСИ ООД</option>';
  h.doc.getElementById('diff-docnum').value = '180486329';
  const ord = h.doc.getElementById('diff-order-num'); if (ord) ord.value = '4100135756';
  if (h.doc.getElementById('diff-stokova-block')) h.w.diffPendingPhotos.push({ url: BKT + 'differences/st.pdf', name: 'st.pdf', kind: 'stokova' });
  const r = h.doc.querySelector('#diff-items .diff-item-row');
  r.querySelector('.di-name').value = 'ПЛАНКА'; r.querySelector('.di-qty').value = '3';
  return true;
}
/* Изборът на магазин в модала на реда се пълни асинхронно — чакаме и избираме. */
async function pickStore(h, id, store) {
  await settle();
  const el = h.doc.getElementById(id);
  if (el.tagName === 'SELECT' && !Array.prototype.some.call(el.options, op => op.value === store)) el.insertAdjacentHTML('beforeend', '<option>' + store + '</option>');
  el.value = store;
}
const submitForm = async h => { realClick(h.w, btn(h.doc.getElementById('diff-submit-ov'), 'Подай бланка')); await settle(20); };
const formKept = h => !!h.doc.getElementById('diff-submit-ov') && h.doc.querySelector('#diff-items .di-name').value === 'ПЛАНКА' &&
  h.doc.getElementById('diff-docnum').value === '180486329';

(async function run() {

  section('1. Подаване от обекта — своя обект, една заявка');
  {
    const h = env(U.store);
    if (ok('формата се отваря и попълва', await openForm(h))) {
      await submitForm(h);
      const s = api(h, 'report_submit');
      ok('ЕДНА заявка report_submit', s.length === 1, JSON.stringify(h.calls.razliki.map(b => b.action)));
      ok('носи пропуска (session)', !!s[0] && 'session' in s[0]);
      ok('бланката е за Враца, посока supplier', !!s[0] && s[0].report.store_name === STORE && s[0].report.direction === 'supplier', JSON.stringify(s[0] && s[0].report));
      ok('браузърът НЕ праща submitted_by / reviewed', !!s[0] && !('submitted_by' in s[0].report) && !('reviewed' in s[0].report), s[0] && Object.keys(s[0].report).join(','));
      ok('редовете — без report_id / store_name / supplier / status / created_by', !!s[0] && s[0].lines.length === 1 &&
        s[0].lines.every(l => ['report_id', 'store_name', 'supplier', 'status', 'created_by'].every(k => !(k in l))), JSON.stringify(s[0] && s[0].lines[0]));
      const rp = h.calls.post.filter(p => p.table === 'differences_reports'), lp = h.calls.post.filter(p => p.table === 'stock_differences');
      ok('сървърът записа бланка (submitted_by = подателя) и ред към нея', rp.length === 1 && rp[0].body.submitted_by === 'Управител Враца' &&
        lp.length === 1 && lp[0].body[0].report_id === 'differences_reports-new-1' && lp[0].body[0].status === 'new', JSON.stringify(rp.concat(lp).map(p => p.body)));
      ok('формата е затворена, зелен toast', !h.doc.getElementById('diff-submit-ov') && h.colors.some(c => /^✅ Бланката/.test(c[0])), h.colors.map(c => c[0]).join(' | '));
    }
  }

  section('2. Подаване от офиса — обект от обхвата / извън него');
  {
    const h = env(U.office);
    if (ok('офисът отваря формата и избира Враца', await openForm(h, STORE))) {
      await submitForm(h);
      const s = api(h, 'report_submit');
      ok('report_submit за Враца', s.length === 1 && s[0].report.store_name === STORE, JSON.stringify(s.map(b => b.report.store_name)));
      ok('записано от сървъра: submitted_by = Счетоводител', h.calls.post.some(p => p.table === 'differences_reports' && p.body.submitted_by === 'Счетоводител'));
      ok('без червен toast', red(h).length === 0, red(h).join(' | '));
    }
    const h2 = env(U.office);
    if (ok('офисът избира обект ИЗВЪН обхвата (Троян)', await openForm(h2, 'Троян'))) {
      await submitForm(h2);
      ok('сървърът отказва (403) — нищо не е записано', h2.calls.post.length === 0 && h2.calls.notOk.some(x => x.status === 403), JSON.stringify(h2.calls.notOk));
      ok('червен toast с причината', red(h2).some(t => /Грешка при запис на бланката: Бланка се подава само за обект от твоя обхват/.test(t)), red(h2).join(' | '));
      ok('формата е отворена и попълнена', formKept(h2));
    }
  }

  section('3. Склад — отказ');
  {
    const h = env(U.wh);
    h.w.renderStockDiff();
    ok('бутонът „📝 Подай бланка“ го няма', !btn(h.doc.getElementById('mod-stock-diff'), '📝 Подай бланка'));
    const res = await h.w.razlikiApi('report_submit', { report: { direction: 'supplier', store_name: STORE, counterpart: 'ТЕСИ ООД' }, lines: [{ material_name: 'X', quantity: 1 }] });
    ok('и пряката заявка → 403', res.status === 403 && !res.ok, JSON.stringify(res));
    ok('нищо не е записано', h.calls.post.length === 0);
  }

  section('4. Ред — нов („Добави“) и редакция („Запази“)');
  {
    const h = env(U.admin);
    if (guard('нов ред: модалът се отваря', () => h.w.openSDModal(null))) {
      await pickStore(h, 'sd-store', STORE);
      h.doc.getElementById('sd-name').value = 'НОВ АРТИКУЛ';
      realClick(h.w, btn(h.doc.getElementById('sd-ov'), 'Добави')); await settle();
      const s = api(h, 'line_save');
      ok('line_save БЕЗ id', s.length === 1 && !('id' in s[0]), JSON.stringify(s));
      ok('полетата — само от белия списък', !!s[0] && Object.keys(s[0].fields).every(k => h.w.SD_SAVE_KEYS.indexOf(k) >= 0), s[0] && Object.keys(s[0].fields).join(','));
      ok('сървърът записа нов ред с created_by', h.calls.post.some(p => p.table === 'stock_differences' && p.body.created_by === 'Админ' && p.body.material_name === 'НОВ АРТИКУЛ'));
      ok('модалът е затворен (без клас open)', !h.doc.getElementById('sd-ov').classList.contains('open'), h.colors.map(c => c[0]).join(' | '));
    }
    const h2 = env(U.admin);
    if (guard('редакция: модалът се отваря', () => h2.w.openSDModal('l1'))) {
      await pickStore(h2, 'sd-store', STORE);
      h2.doc.getElementById('sd-name').value = 'ЛАЙСНА 2';
      realClick(h2.w, btn(h2.doc.getElementById('sd-ov'), 'Запази')); await settle();
      const s = api(h2, 'line_save');
      ok('line_save С id l1', s.length === 1 && s[0].id === 'l1', JSON.stringify(s.map(b => b.id)));
      const p = h2.calls.patch.filter(x => x.table === 'stock_differences');
      ok('PATCH на l1 с новото име, без created_by', p.length === 1 && /id=eq\.l1/.test(p[0].url) && p[0].body.material_name === 'ЛАЙСНА 2' && !('created_by' in p[0].body), JSON.stringify(p));
    }
  }

  section('5. Корекция от обекта');
  {
    const h = env(U.store);
    if (guard('модалът за корекция се отваря', () => h.w.openSDCorrectModal('l1'))) {
      h.doc.getElementById('sdc-qty-real').value = '2';
      realClick(h.w, btn(h.doc.getElementById('sdc-ov'), 'Запази корекцията')); await settle();
      const s = api(h, 'line_correct');
      ok('line_correct за l1', s.length === 1 && s[0].id === 'l1', JSON.stringify(h.calls.razliki.map(b => b.action)));
      ok('браузърът не праща store_corrected_at', !!s[0] && !('store_corrected_at' in s[0].fields));
      const p = h.calls.patch.filter(x => x.table === 'stock_differences');
      ok('сървърът записа количеството и store_corrected_at', p.length === 1 && String(p[0].body.quantity_received) === '2' && !!p[0].body.store_corrected_at, JSON.stringify(p));
    }
    const h2 = env(U.store, { reps: [Object.assign({}, REP, { submitted_by: 'Счетоводител' })] });
    h2.w.sdCorrectLineId = 'l1';
    h2.doc.body.insertAdjacentHTML('beforeend', '<div id="sdc-ov"><input id="sdc-sap" value="47164"><input id="sdc-name" value="ЛАЙСНА">' +
      '<input id="sdc-qty" value="2"><input id="sdc-qty-real" value="1"><textarea id="sdc-comment"></textarea></div>');
    h2.w.submitSDCorrection(); await settle();
    ok('бланка, подадена от офиса → сървърът отказва корекцията (403), червен toast', h2.calls.patch.length === 0 && red(h2).length === 1, red(h2).join(' | '));
  }

  section('6. Файлове и снимки — добавяне и махане');
  {
    const fake = (h, name, type) => ({ files: [new h.w.File([new h.w.Uint8Array([1, 2, 3])], name, { type: type || 'application/pdf' })], value: 'C:\\fakepath\\' + name });
    /* D18 — файл към реда */
    const h = env(U.store);
    h.w.renderStockDiff();
    h.w.sdUploadLineAttachment(fake(h, 'бележка.pdf'), 'l1'); await settle(20);
    const a = api(h, 'line_attachments_set');
    ok('D18: line_attachments_set op add с адреса в bucket-а', a.length === 1 && a[0].op === 'add' && a[0].file.url.indexOf(BKT + 'stock-differences/sd_l1_') === 0, JSON.stringify(a));
    ok('D18: локалният ред — масивът от сървъра (стар + нов)', h.w.sdData[0].attachments.length === 2, JSON.stringify(h.w.sdData[0].attachments));
    /* D19 — снимка към бланката */
    h.w.sdUploadReportPhoto(fake(h, 'снимка.jpg', 'image/jpeg'), 'r1'); await settle(20);
    const p = api(h, 'report_photos_set');
    ok('D19: report_photos_set op add', p.length === 1 && p[0].op === 'add' && p[0].id === 'r1' && p[0].file.url.indexOf(BKT + 'differences/') === 0, JSON.stringify(p));
    ok('D19: снимките на бланката — 4', h.w.diffReports[0].photos.length === 4, String(h.w.diffReports[0].photos.length));

    /* D21 — махане на снимка от бланката през „✕“ */
    const h2 = env(U.store);
    h2.w.renderStockDiff(); await settle();
    const xs = () => Array.prototype.slice.call(h2.doc.querySelectorAll('#diff-rep-r1 button.sd-file-x'));
    const xp = xs().find(b => /p2\.jpg/.test(b.dataset.url));
    if (ok('D21: „✕“ на снимката p2', !!xp, xs().map(b => b.dataset.url).join(' | '))) {
      realClick(h2.w, xp); await settle();
      realClick(h2.w, h2.doc.getElementById('sdfx-go')); await settle(20);
      const r = api(h2, 'report_photos_set');
      ok('D21: report_photos_set op remove по адреса', r.length === 1 && r[0].op === 'remove' && /p2\.jpg$/.test(r[0].url), JSON.stringify(r));
      const pp = h2.calls.patch.filter(x => x.table === 'differences_reports');
      ok('D21: сървърът остави 2 снимки + стоковата', pp.length === 1 && pp[0].body.photos.length === 2 && !pp[0].body.photos.some(z => /p2/.test(z.url)), JSON.stringify(pp));
    }
    const xl = xs().find(b => b.dataset.kind === 'line');
    if (ok('D21: „✕“ на файла на реда', !!xl)) {
      realClick(h2.w, xl); await settle();
      realClick(h2.w, h2.doc.getElementById('sdfx-go')); await settle(20);
      const r = api(h2, 'line_attachments_set');
      ok('D21: line_attachments_set op remove', r.length === 1 && r[0].op === 'remove' && r[0].id === 'l1', JSON.stringify(r));
    }

    /* D20 — модалът на реда: добавяне и махане */
    const h3 = env(U.admin);
    if (guard('D20: модалът на реда', () => h3.w.openSDModal('l1'))) {
      const inp = fake(h3, 'док.pdf');
      h3.w.sdUploadAttachment(inp); await settle(20);
      const a3 = api(h3, 'line_attachments_set');
      ok('D20: op add', a3.length === 1 && a3[0].op === 'add' && a3[0].id === 'l1', JSON.stringify(a3));
      h3.w.sdRemoveAttachment(0); await settle(20);
      const r3 = api(h3, 'line_attachments_set');
      ok('D20: op remove по адреса на първия файл', r3.length === 2 && r3[1].op === 'remove' && r3[1].url === LINE.attachments[0].url, JSON.stringify(r3));
    }
  }

  section('7. 401 — изтекла сесия');
  {
    const expired = { status: 401, body: { ok: false, reason: 'session_expired', message: 'Сесията е изтекла — влез отново.' } };
    const h = env(U.store, { razliki: () => expired });
    if (ok('формата е попълнена', await openForm(h))) {
      await submitForm(h);
      ok('прозорецът за вход е отворен', !!h.doc.getElementById('kasa-reauth'));
      realClick(h.w, h.doc.getElementById('kasa-reauth-cancel')); await settle(20);
      ok('отказ: формата е отворена и попълнена', formKept(h));
      ok('отказ: червен toast', red(h).length === 1 && /Грешка при запис на бланката/.test(red(h)[0]), red(h).join(' | '));
      ok('отказ: нищо не е записано', h.calls.post.length === 0);
    }
    let n = 0;
    const h2 = env(U.store, { razliki: () => (++n === 1 ? expired : null) });
    h2.w.kasaReauth = () => Promise.resolve();   /* успешен повторен вход */
    if (ok('втори опит: формата е попълнена', await openForm(h2))) {
      await submitForm(h2);
      ok('след входа същата заявка е пратена пак (2 report_submit)', api(h2, 'report_submit').length === 2 &&
        JSON.stringify(api(h2, 'report_submit')[0].report) === JSON.stringify(api(h2, 'report_submit')[1].report));
      ok('и бланката е записана', h2.calls.post.some(p => p.table === 'differences_reports'));
    }
  }

  section('8. 403 — видим червен toast');
  {
    const h = env(U.admin, { razliki: b => b.action === 'line_save' ? { status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямаш права за това действие' } } : null });
    if (guard('модалът се отваря', () => h.w.openSDModal('l1'))) {
      await pickStore(h, 'sd-store', STORE);
      realClick(h.w, btn(h.doc.getElementById('sd-ov'), 'Запази')); await settle();
      ok('червен toast с причината', red(h).some(t => /Нямаш права за това действие/.test(t)), red(h).join(' | '));
      ok('модалът е отворен', h.doc.getElementById('sd-ov').classList.contains('open'));
    }
  }

  section('9. Нула записа през /rest/v1 към двете таблици');
  {
    const bad = [];
    ALL.forEach((h, i) => restWrites(h).forEach(c => bad.push(i + ': ' + c.url)));
    ok('във всички ' + ALL.length + ' среди — 0 записа извън razliki-api', bad.length === 0, bad.join(' | '));
    ok('и през razliki-api има записи (проверката не е празна)', ALL.some(h => h.calls.post.concat(h.calls.patch).some(c => c.via === 'razliki-api')));
  }

  ALL.forEach(h => { try { h.close(); } catch (e) {} });
  report();
})().catch(e => { console.error(e); process.exit(1); });
