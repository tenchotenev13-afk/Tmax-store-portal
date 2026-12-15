/* Синхрон на правилата на Разлики между браузъра и razliki-api (етап Р1,
   сесия razliki-r1, 14.12.2026; образецът е report-edge-sync /
   online-oborot-rule-sync).

   supabase/functions/razliki-api/rules.js е КОПИЕ 1:1 на предикатите от
   stock-differences.js / shared.js / stock-returns.js (решение 7 от 09.12),
   но с аргументи вместо глобални (currentUser, diffReports, sdStoreSubmitters).
   Текст в текст не става — затова тук се пускат ДВЕТЕ версии върху една и
   съща матрица (потребители × редове × бланки) и резултатите трябва да
   съвпадат навсякъде:
     1. роли и обхват: canEditSD, canAddSD, canSubmitDiff, canReviewDiff,
        canSubmitWrongReceipt, canStoreSubmitWrongReceipt, canAttachSDLine,
        canAttachDiffReport, isWrongReceiptReadOnly, sdIsStoreViewer,
        sdStoreHintsOn, canCompleteSR, assignedStores, sdIsCOViewer;
     2. обектът: sdStoreMayCorrect, бутонът ✏️ (изразът correctBtn),
        sdStoreReportDeletable (с и без forFile), sdLineTouchedByOthers,
        sdReportFileRequired;
     3. константи: снимките по категория (DIFF_CATEGORIES[k][3]),
        LOGISTICS_WAREHOUSES, SD_NULLABLE, 72 ч, SD_FILE_KEEP_MSG,
        SD_SAVE_KEYS = LINE_SAVE_FIELDS на handler.ts.
   Пада ли — синхронизирай rules.js ПРЕДИ деплоя на razliki-api.

   Пускане:  node tests/razliki-rules-sync.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report } = H;

const ROOT = process.argv[2] || path.join(__dirname, '..');
const RULES_SRC = fs.readFileSync(path.join(ROOT, 'supabase/functions/razliki-api/rules.js'), 'utf8');
const HANDLER = fs.readFileSync(path.join(ROOT, 'supabase/functions/razliki-api/handler.ts'), 'utf8');
const SD = fs.readFileSync(path.join(ROOT, 'stock-differences.js'), 'utf8');

const sb = {};
vm.runInNewContext(RULES_SRC.replace(/^export\s*\{[\s\S]*?\};?\s*$/m, '') +
  '\nthis.R = { ' + (RULES_SRC.match(/^export\s*\{([\s\S]*?)\}/m)[1]).split(',').map(s => s.trim()).filter(Boolean).map(n => n + ':' + n).join(',') + ' };', sb);
const R = sb.R;

const WH = 'Логистичен склад Добрич';
const USERS = [
  { email: 'a@x', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', assigned_stores: null },
  { email: 'reg@x', display_name: 'Регионален', role: 'admin', store_name: 'Централен офис', assigned_stores: ['Враца'] },
  { email: 'acc@x', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис', assigned_stores: ['Габрово', 'Враца'] },
  { email: 'acc2@x', display_name: 'Счетоводител 2', role: 'accounting', store_name: 'Централен офис', assigned_stores: '{"Габрово","Троян"}' },
  { email: 'c.teneva@temax.bg', display_name: 'Цветелина', role: 'accounting', store_name: 'Централен офис', assigned_stores: [] },
  { email: 'l@x', display_name: 'Логистика', role: 'logistics', store_name: 'Централен офис', assigned_stores: null },
  { email: 'w@x', display_name: 'Склад', role: 'logistics', store_name: WH, assigned_stores: null },
  { email: 'w2@x', display_name: 'Склад 2', role: 'sklad', store_name: WH, assigned_stores: null },
  { email: 'm@x', display_name: 'Управител Враца', role: 'manager', store_name: 'Враца', assigned_stores: null },
  { email: 's@x', display_name: 'Склад Враца', role: 'sklad', store_name: 'Враца', assigned_stores: null },
  { email: 'i@x', display_name: 'Инфо Габрово', role: 'info', store_name: 'Габрово', assigned_stores: null },
  { email: 'sup@x', display_name: 'Снабдяване', role: 'supply', store_name: 'Централен офис', assigned_stores: null },
  { email: 'mk@x', display_name: 'Маркетинг', role: 'marketing', store_name: ' централен офис ', assigned_stores: null },
  { email: 'u@x', display_name: 'Потребител', role: 'user', store_name: 'Троян', assigned_stores: null },
];
const REPORTS = [
  { id: 'r1', direction: 'supplier', store_name: 'Враца', counterpart: 'ДОСТ', submitted_by: 'Управител Враца', photos: [{ url: 'u1', name: 'a' }, { url: 'u2', name: 's', kind: 'stokova' }], reviewed: false, created_at: new Date(Date.now() - 3600e3).toISOString() },
  { id: 'r2', direction: 'interstore', store_name: 'Габрово', counterpart: WH, submitted_by: 'Инфо Габрово', photos: [], reviewed: false, created_at: new Date(Date.now() - 100 * 3600e3).toISOString() },
  { id: 'r3', direction: 'wrong_receipt', store_name: 'Враца', counterpart: 'ДОСТ', submitted_by: 'Счетоводител', photos: [{ url: 'u3', name: 's', kind: 'stokova' }], reviewed: false, created_at: new Date(Date.now() - 3600e3).toISOString() },
  { id: 'r4', direction: 'supplier', store_name: 'Враца', counterpart: 'ДОСТ', submitted_by: 'Склад Враца', photos: [{ url: 'u4', name: 'p' }], no_document: true, reviewed: true, created_at: new Date(Date.now() - 3600e3).toISOString() },
  { id: 'r5', direction: null, store_name: 'Троян', counterpart: 'ДОСТ', submitted_by: 'Потребител', photos: [{ url: 'u5', name: 'p' }], email_sent_at: '2026-12-01T00:00:00Z', reviewed: false, created_at: new Date(Date.now() - 3600e3).toISOString() },
];
const LINES = [
  { id: 'l1', report_id: 'r1', store_name: 'Враца', status: 'new', type: null, material_code: '12345678', difference_category: 'damaged' },
  { id: 'l2', report_id: 'r1', store_name: 'Враца', status: 'pending', type: 'return', resolution_comment: 'x' },
  { id: 'l3', report_id: 'r2', store_name: 'Габрово', status: 'new', type: null, warehouse_response: 'sent' },
  { id: 'l4', report_id: 'r3', store_name: 'Враца', status: 'new', type: null },
  { id: 'l5', report_id: null, store_name: 'Троян', status: 'taken', type: 'writein', credit_note_issued: true },
  { id: 'l6', report_id: 'r4', store_name: 'Враца', status: 'new', type: null, difference_category: 'undelivered' },
  { id: 'l7', report_id: 'r5', store_name: 'Троян', status: 'new', type: null, swap_id: 'sw' },
];
const repOf = l => REPORTS.find(r => r.id === l.report_id) || null;
const linesOf = r => LINES.filter(l => l.report_id === r.id);
const SWAPS = [{ id: 's1', from_line_id: 'l3', to_line_id: 'lx' }];
const NOTES = [{ id: 'n1', report_id: 'r4' }];

const h = boot({ modules: ['stock-returns.js', 'stock-differences.js'], user: USERS[0], data: { users: [] } });
const w = h.w;
w.diffReports = REPORTS; w.sdData = LINES;
const namesFor = u => {
  const n = {};
  USERS.filter(x => x.store_name === u.store_name).forEach(x => { n[x.display_name] = 1; n[x.email] = 1; });
  return n;
};
function asUser(u) {
  w.currentUser = JSON.parse(JSON.stringify(u));
  /* sdLoadStoreSubmitters: списъкът е само за потребител на обект. */
  w.sdStoreSubmitters = w.sdIsStoreViewer() ? { store: u.store_name, names: namesFor(u) } : { store: null, names: null };
  return w.sdStoreSubmitters.names;
}
const B = v => !!v;
let checks = 0;
const diffs = [];
function same(label, a, b) { checks++; if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push(label + ': браузър ' + JSON.stringify(a) + ' ≠ сървър ' + JSON.stringify(b)); }

section('1–2. Матрица: браузърът срещу rules.js');
USERS.forEach(u => {
  const names = asUser(u);
  const tag = u.role + '@' + u.store_name.trim();
  same(tag + ' assignedStores', w.assignedStores(), R.rzAssigned(u));
  same(tag + ' canAddSD', B(w.canAddSD()), R.rzCanAddSD(u));
  same(tag + ' canSubmitDiff', B(w.canSubmitDiff()), R.rzCanSubmitDiff(u));
  same(tag + ' canReviewDiff', B(w.canReviewDiff()), R.rzCanReviewDiff(u));
  same(tag + ' canSubmitWrongReceipt', B(w.canSubmitWrongReceipt()), R.rzCanSubmitWrongReceipt(u));
  same(tag + ' canStoreSubmitWrongReceipt', B(w.canStoreSubmitWrongReceipt()), R.rzCanStoreSubmitWrongReceipt(u));
  same(tag + ' sdIsStoreViewer', B(w.sdIsStoreViewer()), R.rzIsStoreViewer(u));
  same(tag + ' sdStoreHintsOn', B(w.sdStoreHintsOn()), R.rzStoreHintsOn(u));
  same(tag + ' canCompleteSR', B(w.canCompleteSR()), R.rzCanCompleteSR(u));
  same(tag + ' sdIsCOViewer', B(w.sdIsCOViewer()), R.rzIsCOViewer(u));
  same(tag + ' canEditSD()', B(w.canEditSD()), R.rzCanEditSD(u));
  LINES.forEach(l => {
    const rep = repOf(l);
    same(tag + ' canEditSD(' + l.id + ')', B(w.canEditSD(l)), R.rzCanEditSD(u, l, rep));
    same(tag + ' isWrongReceiptReadOnly(' + l.id + ')', B(w.isWrongReceiptReadOnly(l)), R.rzIsWrongReceiptReadOnly(u, l, rep));
    same(tag + ' canAttachSDLine(' + l.id + ')', B(w.canAttachSDLine(l)), R.rzCanAttachSDLine(u, l));
    same(tag + ' sdLineTouchedByOthers(' + l.id + ')', B(w.sdLineTouchedByOthers(l)), R.rzLineTouchedByOthers(l));
    if (rep) {
      /* Бутонът ✏️ — изразът correctBtn от рендера на бланката. */
      const btnBrowser = B(w.canEditSD(l) && !l.type && w.currentUser.store_name === rep.store_name && w.sdStoreMayCorrect(rep));
      same(tag + ' ✏️(' + l.id + ')', btnBrowser, R.rzCanCorrectLine(u, l, rep, names));
    }
  });
  REPORTS.forEach(r => {
    same(tag + ' canAttachDiffReport(' + r.id + ')', B(w.canAttachDiffReport(r)), R.rzCanAttachDiffReport(u, r));
    same(tag + ' sdStoreMayCorrect(' + r.id + ')', B(w.sdStoreMayCorrect(r)), R.rzStoreMayCorrect(u, r, names));
    [true, false].forEach(ff => {
      const now = Date.now();
      same(tag + ' sdStoreReportDeletable(' + r.id + ',' + ff + ')', B(w.sdStoreReportDeletable(r, linesOf(r), SWAPS, NOTES, ff)),
        R.rzStoreReportDeletable(u, r, linesOf(r), SWAPS, NOTES, ff, now, names));
      same(tag + ' …без редове(' + r.id + ',' + ff + ')', B(w.sdStoreReportDeletable(r, [], [], [], ff)),
        R.rzStoreReportDeletable(u, r, [], [], [], ff, now, names));
    });
  });
});
REPORTS.forEach(r => (r.photos || []).concat([{ url: 'nope', name: 'x' }]).forEach(p => {
  same('sdReportFileRequired(' + r.id + ',' + p.url + ')', B(w.sdReportFileRequired(r, linesOf(r), p)), R.rzReportFileRequired(r, linesOf(r), p));
}));
/* Баркод + стокова на две бланки, за да се мине и през клона „снимки > 1“. */
const RB = { id: 'rb', direction: 'supplier', store_name: 'Враца', photos: [{ url: 'a', name: 'a' }, { url: 'b', name: 'b' }, { url: 'k', name: 'k', kind: 'stokova' }, { url: 'k2', name: 'k2', kind: 'stokova' }] };
RB.photos.forEach(p => same('rb ' + p.url, B(w.sdReportFileRequired(RB, [LINES[0]], p)), R.rzReportFileRequired(RB, [LINES[0]], p)));
ok('еднакъв резултат на ' + checks + ' проверки', diffs.length === 0, diffs.slice(0, 12).join('\n'));
ok('матрицата е реална (≥ 800 проверки)', checks >= 800, String(checks));
/* Матрицата трябва да съдържа и „да“, и „не“ за всяко от важните правила. */
asUser(USERS[8]);
ok('матрицата има обект, който може ✏️, и такъв, който не може',
  R.rzCanCorrectLine(USERS[8], LINES[0], REPORTS[0], namesFor(USERS[8])) === true &&
  R.rzCanCorrectLine(USERS[10], LINES[0], REPORTS[0], namesFor(USERS[10])) === false);
ok('матрицата има махане на файл „да“ (forFile)', R.rzStoreReportDeletable(USERS[9], REPORTS[0], [LINES[0]], [], [], true, Date.now(), null) === true);

section('3. Константи');
const cats = (() => { const m = SD.match(/var DIFF_CATEGORIES = \[([\s\S]*?)\n\];/); return m ? m[1] : ''; })();
const photoCats = [];
cats.replace(/\['([a-z_]+)','[^']*', \[[^\]]*\], (true|false)/g, (_, k, t) => { if (t === 'true') photoCats.push(k); });
ok('DIFF_CATEGORIES е намерен', photoCats.length > 0, cats.slice(0, 80));
same('снимки по категория', photoCats.sort(), R.RZ_PHOTO_CATS.slice().sort());
ok('RZ_PHOTO_CATS = DIFF_CATEGORIES[k][3]', JSON.stringify(photoCats.sort()) === JSON.stringify(R.RZ_PHOTO_CATS.slice().sort()), photoCats.join(','));
ok('LOGISTICS_WAREHOUSES', JSON.stringify(w.LOGISTICS_WAREHOUSES) === JSON.stringify(R.RZ_LOGISTICS_WAREHOUSES));
ok('SD_NULLABLE = RZ_NULLABLE', /var RZ_NULLABLE = \['confirmed_date', 'withdrawal_date', 'quantity', 'quantity_received', 'quantity_supplier_doc'\]/.test(RULES_SRC) &&
  JSON.stringify(w.SD_NULLABLE) === JSON.stringify(['confirmed_date', 'withdrawal_date', 'quantity', 'quantity_received', 'quantity_supplier_doc']));
ok('72 ч', w.SD_STORE_DEL_REPORT_MS === 72 * 3600 * 1000 && /RZ_STORE_DEL_REPORT_MS = 72 \* 3600 \* 1000/.test(RULES_SRC));
const keep = (HANDLER.match(/export const FILE_KEEP_MSG = "([^"]*)"/) || [])[1];
ok('SD_FILE_KEEP_MSG = FILE_KEEP_MSG', keep === w.SD_FILE_KEEP_MSG, keep);
const lsf = (HANDLER.match(/export const LINE_SAVE_FIELDS = \[([\s\S]*?)\];/) || [])[1] || '';
const lsfArr = lsf.split(',').map(s => s.trim().replace(/"/g, '')).filter(Boolean);
ok('SD_SAVE_KEYS = LINE_SAVE_FIELDS', JSON.stringify(w.SD_SAVE_KEYS.slice().sort()) === JSON.stringify(lsfArr.slice().sort()), lsfArr.join(','));
ok('handler.ts импортира от ./rules.js', /from "\.\/rules\.js";/.test(HANDLER));
ok('correctBtn в stock-differences.js е изразът, който rzCanCorrectLine копира',
  SD.indexOf("var correctBtn = (canEditSD(l)&&!l.type&&currentUser.store_name===rep.store_name&&sdStoreMayCorrect(rep))") >= 0);

h.close();
report();
