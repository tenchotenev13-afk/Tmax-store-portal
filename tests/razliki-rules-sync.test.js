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
     4–6. Р2 (razliki-r2, 16.12.2026): D4–D11, D23, D24 — sdCan* И самите
        бутони от рендера на клетката „Отговор на склада“ / „Решени редове“
        (каквото потребителят реално може да натисне), коментарите на склада,
        константите. Изрично затягане: D9 само по междускладова бланка.
     7. МО1б (razliki-mo1b, 16.12.2026): rzBs* — sdBs* И самите бутони от
        клетката sdBsCellHtml (изпращач / получател / „Приключи“), подаването
        (sdBsSubmitCheck, sdBsLineCheck), задължителните коментари,
        константите; изпращачът Враца е ИЗВЪН ключа. Плюс: bs_* в handler.ts
        не четат ключа (решение на Тенчо 16.12).
     8. МО1в (razliki-mo1v-prehvarlen, 17.12.2026): изпращачът на прехвърлен
        товар по веригата prev_cargo_id — tfDiffOrigin / tfCargoSender
        (transfers.js) срещу цикъла на bsCargoOrigin в handler.ts
        (rzBsChainNext → rzBsCargoSender): същата верига → същият изпращач;
        отказ на сървъра (кръг / над 10 / липсващо звено или превоз) ↔ null
        в браузъра (без бутон).
     9. Р3а (razliki-r3, 17.12.2026): офисът — D12 sdCanCloseInterstore И
        бутонът sdCloseBtnHtml (групи / регионален от sdMe), D13 бутоните на
        diffLineResolveButtons (типовете по посоката) + diffResolvedQty /
        diffQtyLooksLikeDocNum, D14 (бутонът при „Липса“), D16 / D17 (бутоните
        в картата), „↩️ Добави в За връщане“, srConfirmedActor.
    10. Р3б (razliki-r3b, 18.12.2026): D15 sdMoveTarget / sdCanMoveReport,
        категориите на модала (DIFF_CATEGORIES без pallet_inbound), diffOrderNumValid,
        D22 ✕ (isAdmin && !склад) и пазачът на sdDelete, D24 🗑 sdCanDeleteReport.
    11. Р4 (razliki-r4, 18.12.2026): размените D25–D29 — sdLineDelta /
        sdLineSwapQty / sdSwapRemainder / sdSwapLinkState / sdSwapLinkInfo /
        sdCloseSwapLineFate (вкл. незареден ред), етикетите за „предишен отговор“
        (sdWhResponseLabel, sdHtmlText, sdSentBackDocText), sdIsSwapStoreSide,
        „mine“ и САМИТЕ бутони на sdSwapPanel, бутоните „🔗 Свържи“ на sdSwapBadge
        (складът вижда само своите бланки) срещу rzSwapLinkCheck. Свой прозорец
        (първият е затворен след секция 7).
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
      const btnBrowser = B(w.canEditSD(l) && !l.type && w.currentUser.store_name === rep.store_name && w.sdStoreMayCorrect(rep) && !w.sdBsStoreLocked(l, rep));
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
  SD.indexOf("var correctBtn = (canEditSD(l)&&!l.type&&currentUser.store_name===rep.store_name&&sdStoreMayCorrect(rep)&&!sdBsStoreLocked(l,rep))") >= 0);

/* ══ Етап Р2 (сесия razliki-r2, 16.12.2026): D4–D11, D23 ══
   Освен sdCan* тук се сверява и САМИЯТ БУТОН: клетката „Отговор на склада“ се
   рисува с браузърните функции (както в рендера на бланката —
   sdRoutedCellHtml / diffWarehouseResolveButtons + sdInterstoreConfirmButton +
   sdLateReceiveButton + sdToCOBtnHtml, само при sdWhColumnInCard) и от HTML-а
   се вадят действията, които потребителят реално може да натисне. Сървърът
   трябва да позволи ТОЧНО тях. */
section('4. Р2 — междускладовите действия: браузър (sdCan* и бутоните) срещу rules.js');
const WH2 = 'Логистичен склад Търговище';
const R2REPS = [
  { id: 'i1', direction: 'interstore', store_name: 'Враца', counterpart: WH, doc_date: '2026-12-10', submitted_by: 'Управител Враца' },
  { id: 'i2', direction: 'interstore', store_name: 'Габрово', counterpart: WH2, doc_date: null, submitted_by: 'Инфо Габрово' },
  { id: 'i3', direction: 'supplier', store_name: 'Враца', counterpart: WH, submitted_by: 'Управител Враца' }
];
const R2LINES = [];
let r2n = 0;
['undelivered', 'excess', 'damaged', 'wrong_barcode', ''].forEach(cat => {
  [null, 'sent', 'sent_sap', 'will_send', 'return', 'send_back'].forEach(wr => {
    [null, 'accepted', 'sap_done', 'no_stock', 'sent_back', 'sap_accepted'].forEach(sr => R2REPS.forEach(rr => {
      /* Всяка комбинация на ВСЯКА бланка — с цикъл през бланките (r2n % 3)
         return + sap_done падаше винаги на доставчиковата и мутантът М2
         („Прието обратно“ без „моят склад“) оцеляваше. */
      const rid = rr.id; r2n++;
      R2LINES.push({ id: 'x' + r2n, report_id: rid, store_name: R2REPS.find(r => r.id === rid).store_name, difference_category: cat || null,
        warehouse_response: wr, store_response: sr, status: 'new', type: null, store_response_at: sr ? '2026-12-14T08:00:00Z' : null,
        store_response_comment: sr === 'no_stock' ? 'нула' : null, warehouse_comment: r2n % 4 ? null : 'стар' });
    }));
  });
});
/* Особените състояния — по един на всяка бланка. */
['i1', 'i2', 'i3'].forEach(rid => {
  const st = R2REPS.find(r => r.id === rid).store_name;
  const base = { report_id: rid, store_name: st, type: null, status: 'new' };
  R2LINES.push(Object.assign({ id: 'rc-' + rid, difference_category: 'undelivered', warehouse_response: 'sent', status: 'received' }, base, { status: 'received' }));
  R2LINES.push(Object.assign({ id: 'co-' + rid, difference_category: 'undelivered', warehouse_response: 'return', to_co_at: '2026-12-15T08:00:00Z' }, base));
  R2LINES.push(Object.assign({ id: 'co2-' + rid, difference_category: 'excess', warehouse_response: 'return', store_response: 'no_stock', to_co_at: '2026-12-15T08:00:00Z' }, base));
  R2LINES.push(Object.assign({ id: 'lt-' + rid, difference_category: 'undelivered', store_response: 'accepted', store_response_comment: 'Получено междувременно на 12.12.2026' }, base, { status: 'received' }));
  R2LINES.push(Object.assign({ id: 'sw-' + rid, difference_category: 'undelivered', warehouse_response: 'return' }, base));
  R2LINES.push(Object.assign({ id: 'swc-' + rid, difference_category: 'excess', warehouse_response: 'return', store_response: 'no_stock' }, base));
});
const R2SWAPS = [
  { id: 'o1', from_line_id: 'sw-i1', to_line_id: 'zz', status: 'linked' }, { id: 'o2', from_line_id: 'sw-i2', to_line_id: 'zz', status: 'sent' },
  { id: 'o3', from_line_id: 'zz', to_line_id: 'sw-i3', status: 'linked' },
  { id: 'c1', from_line_id: 'swc-i1', to_line_id: 'zz', status: 'closed', qty: 1 }, { id: 'c2', from_line_id: 'swc-i2', to_line_id: 'zz', status: 'closed', qty: 1 }
];
w.diffReports = R2REPS; w.sdData = R2LINES; w.sdSwaps = R2SWAPS;
const r2rep = l => R2REPS.find(r => r.id === l.report_id) || null;
const r2swaps = l => R2SWAPS.filter(s => s.from_line_id === l.id || s.to_line_id === l.id);
const linesOfR2 = r => R2LINES.filter(l => l.report_id === r.id);
const cellHtml = (l, rep) => {
  if (!w.sdWhColumnInCard(rep, linesOfR2(rep))) return '';
  return w.sdLineRoutedHere(l, rep) ? w.sdRoutedCellHtml(l, rep)
    : w.diffWarehouseResolveButtons(l, rep) + w.sdInterstoreConfirmButton(l, rep) + w.sdLateReceiveButton(l, rep) + w.sdToCOBtnHtml(l, rep);
};
const attrs = (html, fn, attr) => {
  const out = [];
  const re = new RegExp('<button[^>]*onclick="' + fn + '\\(this\\.dataset\\.lid,this\\.dataset\\.' + attr + '\\)"[^>]*>', 'g');
  (html.match(re) || []).forEach(tag => { const m = new RegExp('data-' + attr + '="([^"]*)"').exec(tag); if (m && out.indexOf(m[1]) < 0) out.push(m[1]); });
  return out.sort();
};
const fmtDM = v => w.sdFmtDayMonth(v);
let r2checks = 0;
const r2before = diffs.length;
const r2same = (label, a, b) => { r2checks++; same(label, a, b); };
const seen = { d4: 0, d5: 0, d6: 0, d7: 0, d9: 0, d10: 0, d11: 0 };
USERS.forEach(u => {
  asUser(u);
  const tag = u.role + '@' + u.store_name.trim();
  R2LINES.forEach(l => {
    const rep = r2rep(l), sw = r2swaps(l), t = tag + ' ' + l.id;
    r2same(t + ' sdIsLateReceive', B(w.sdIsLateReceive(l)), R.rzIsLateReceive(l));
    r2same(t + ' sdLineToCO', B(w.sdLineToCO(l)), R.rzLineToCO(l));
    r2same(t + ' sdRespCat', w.sdRespCat(l, rep), R.rzRespCat(l, rep));
    r2same(t + ' sdLineRoutedHere', B(w.sdLineRoutedHere(l, rep)), R.rzLineRoutedHere(l, rep));
    r2same(t + ' sdLineHasOpenSwap', B(w.sdLineHasOpenSwap(l)), R.rzLineHasOpenSwap(l, sw));
    const turn = w.sdInterstoreTurn(l, rep);
    r2same(t + ' sdInterstoreTurn.who', turn ? turn.who : null, R.rzTurnWho(l, rep, sw));
    r2same(t + ' sdIsInterstoreStoreSide', B(w.sdIsInterstoreStoreSide(l, rep)), R.rzIsInterstoreStoreSide(u, l, rep));
    r2same(t + ' sdCanSentBack', B(w.sdCanSentBack(l, rep)), R.rzCanSentBack(u, l, rep, sw));
    r2same(t + ' sdLateReceiveAllowed', B(w.sdLateReceiveAllowed(l, rep)), R.rzLateReceiveAllowed(u, l, rep, sw));
    r2same(t + ' sdCanStockFixed', B(w.sdCanStockFixed(l, rep)), R.rzCanStockFixed(u, l, rep, sw));
    r2same(t + ' sdCanSendBackFromNoStock', B(w.sdCanSendBackFromNoStock(l, rep)), R.rzCanSendBackFromNoStock(u, l, rep, sw));
    r2same(t + ' sdCanToCO', B(w.sdCanToCO(l, rep)), R.rzCanToCO(u, l, rep, sw));
    /* Бутоните — от HTML-а на клетката. */
    const html = cellHtml(l, rep);
    const d4 = /onclick="(sdSetStoreResponse\(this\.dataset\.lid,'sap_done'\)|openStoreZstrModal\(this\.dataset\.lid\))"/.test(html) && /onclick="openStoreNoStockModal\(/.test(html);
    r2same(t + ' D4 бутони', d4, R.rzCanStoreResponse(u, l, rep, sw));
    r2same(t + ' D5 бутон', /onclick="openStoreSentBackModal\(/.test(html), R.rzCanSentBack(u, l, rep, sw));
    r2same(t + ' D6 бутон', /onclick="openStoreLateReceiveModal\(/.test(html), R.rzLateReceiveAllowed(u, l, rep, sw));
    r2same(t + ' D7 бутони (as)', attrs(html, 'sdConfirmInterstore', 'as'), R.rzConfirmAs(u, l, rep, sw).slice().sort());
    /* Изрично затягане (D9): отговорът на склада е само по междускладова бланка.
       Браузърът рисува бутоните и на доставчикова бланка с насрещна страна =
       склад, ако колоната се вижда — в базата такава няма (16.12.2026: 883
       бланки със склад за насрещна страна, всичките interstore). */
    const d9browser = rep.direction === 'interstore' ? attrs(html, 'openWarehouseResponseModal', 'val') : [];
    r2same(t + ' D9 бутони (val)', d9browser, R.rzWhResponseValues(u, l, rep, sw).slice().sort());
    if (rep.direction !== 'interstore' && attrs(html, 'openWarehouseResponseModal', 'val').length) seen.d9tight = (seen.d9tight || 0) + 1;
    r2same(t + ' D10 бутон', /onclick="openSDStockFixedModal\(/.test(html), R.rzStockFixedAllowed(u, l, rep, sw));
    r2same(t + ' D11 бутон', /onclick="openSDToCOModal\(/.test(html), R.rzCanToCO(u, l, rep, sw));
    if (d4) seen.d4++; if (R.rzCanSentBack(u, l, rep, sw)) seen.d5++; if (R.rzLateReceiveAllowed(u, l, rep, sw)) seen.d6++;
    if (R.rzConfirmAs(u, l, rep, sw).length) seen.d7++; if (R.rzWhResponseValues(u, l, rep, sw).length) seen.d9++;
    if (R.rzStockFixedAllowed(u, l, rep, sw)) seen.d10++; if (R.rzCanToCO(u, l, rep, sw)) seen.d11++;
    /* Записите, които сървърът смята вместо браузъра. */
    if (l.store_response && R.rzSrCompatible) r2same(t + ' sdStoreResponseCompatible', B(w.sdStoreResponseCompatible(l.warehouse_response, l.store_response)), R.rzSrCompatible(l.warehouse_response, l.store_response));
  });
  r2same(tag + ' sdSendBackComment', w.sdSendBackComment(R2LINES[3], 'Аз', '2026-12-16T10:00:00Z', 'к'), R.rzSendBackComment(R2LINES[3], 'Аз', '2026-12-16T10:00:00Z', 'к', fmtDM));
});
ok('Р2: еднакъв резултат на ' + r2checks + ' проверки (sdCan* + бутоните)', diffs.length === r2before, diffs.slice(r2before, r2before + 12).join('\n'));
ok('Р2: матрицата е реална (≥ 20 000 проверки)', r2checks >= 20000, String(r2checks));
ok('Р2: всяко действие има „да“ в матрицата (D4 D5 D6 D7 D9 D10 D11)', Object.keys(seen).every(k => seen[k] > 0), JSON.stringify(seen));
R2LINES.slice(0, 40).forEach(l => {
  same('sdStockFixedComment ' + l.id, w.sdStockFixedComment(l, 'Склад', '2026-12-16T10:00:00Z', 'к'), R.rzStockFixedComment(l, 'Склад', '2026-12-16T10:00:00Z', 'к', fmtDM));
  same('sdSendBackComment ' + l.id, w.sdSendBackComment(l, 'Склад', '2026-12-16T10:00:00Z', ''), R.rzSendBackComment(l, 'Склад', '2026-12-16T10:00:00Z', '', fmtDM));
});
R2REPS.concat([{ doc_date: '2026-12-10T00:00:00+00:00' }, { doc_date: 'x' }, null]).forEach((r, i) =>
  same('sdLateReceiveMinDate ' + i, w.sdLateReceiveMinDate(r), R.rzLateReceiveMinDate(r)));
['2026-12-15', '', null, '—', 'x'].forEach(d => same('fmtDate ' + d, w.fmtDate(d), R.rzFmtDate(d)));
ok('Р2: коментарите на склада, минималната дата, fmtDate', diffs.length === r2before, diffs.slice(r2before, r2before + 6).join('\n'));

section('5. Р2 — D8 „Взета“ и D23 🗑 на ред');
/* D8: бутонът sdCanMarkTaken(r) на ред от „Решени редове“ (с тип), от
   заредените — обхватът assignedStores() (затягане на сървъра — същото, което
   браузърът зарежда). */
const R8REPS = [
  { id: 's1', direction: 'supplier', store_name: 'Враца', counterpart: 'ДОСТ', submitted_by: 'Управител Враца', created_at: new Date(Date.now() - 3600e3).toISOString() },
  { id: 's2', direction: 'wrong_receipt', store_name: 'Враца', counterpart: 'ДОСТ', submitted_by: 'Счетоводител' },
  { id: 's3', direction: 'supplier', store_name: 'Габрово', counterpart: 'ДОСТ', submitted_by: 'Инфо Габрово', email_sent_at: '2026-12-01T00:00:00Z' },
  { id: 's4', direction: 'interstore', store_name: 'Троян', counterpart: WH, submitted_by: 'Потребител' }
];
const R8LINES = [];
let r8n = 0;
R8REPS.forEach(r => [null, 'writein', 'return', 'missing', 'not_invoiced', 'storno', 'dispose'].forEach(type =>
  ['new', 'pending', 'taken', 'capitalized', 'completed', 'received'].forEach(status => {
    r8n++;
    R8LINES.push({ id: 'y' + r8n, report_id: r.id, store_name: r.store_name, type, status,
      created_by: r8n % 3 ? r.submitted_by : 'Друг', warehouse_response: r8n % 7 ? null : 'sent', resolution_comment: r8n % 5 ? null : 'к' });
  })));
/* Бланка с ЕДИН ред (нов, от обекта) — „последният ред“ не се трие (D23). */
R8REPS.push({ id: 's5', direction: 'supplier', store_name: 'Враца', counterpart: 'ДОСТ', submitted_by: 'Управител Враца' });
R8LINES.push({ id: 'y-one', report_id: 's5', store_name: 'Враца', type: null, status: 'new', created_by: 'Управител Враца' });
w.diffReports = R8REPS; w.sdData = R8LINES; w.sdSwaps = [{ id: 'q', from_line_id: 'y3', to_line_id: 'zz', status: 'closed' }];
const LINKED = {}; R8LINES.filter((l, i) => l.type === 'return' && i % 2).forEach(l => { LINKED[l.id] = true; });
w.sdReturnLinked = LINKED;
const r8before = diffs.length;
let r8checks = 0, r8yes = 0, r23yes = 0;
USERS.forEach(u => {
  const names = asUser(u);
  const tag = u.role + '@' + u.store_name.trim();
  const mine = w.assignedStores();
  R8LINES.forEach(l => {
    const rep = R8REPS.find(r => r.id === l.report_id);
    const inScope = !mine || mine.indexOf(l.store_name) >= 0;
    const btn = B(w.sdCanMarkTaken(l) && !!l.type && inScope);
    const srv = R.rzCanMarkTaken(u, l, rep, !!LINKED[l.id]);
    r8checks++; same(tag + ' D8 ' + l.id, btn, srv); if (srv) r8yes++;
    const sw = w.sdSwaps.filter(s => s.from_line_id === l.id || s.to_line_id === l.id);
    const sib = R8LINES.filter(x => x.report_id === l.report_id).length;
    const d23 = R.rzCanStoreDeleteLine(u, l, rep, names, sw, sib);
    r8checks++; same(tag + ' D23 ' + l.id, B(w.sdCanStoreDeleteLine(l, rep)), d23); if (d23) r23yes++;
  });
});
ok('Р2: D8 / D23 — еднакъв резултат на ' + r8checks + ' проверки', diffs.length === r8before, diffs.slice(r8before, r8before + 12).join('\n'));
ok('Р2: D8 и D23 имат „да“ в матрицата', r8yes > 0 && r23yes > 0, r8yes + ' / ' + r23yes);
/* Последният ред: обектът, който иначе би могъл да го трие, не може. */
asUser(USERS[8]);
ok('Р2: D23 последният ред — нито бутон, нито сървър', !w.sdCanStoreDeleteLine(R8LINES[R8LINES.length - 1], R8REPS[4]) &&
  R.rzCanStoreDeleteLine(USERS[8], R8LINES[R8LINES.length - 1], R8REPS[4], namesFor(USERS[8]), [], 1) === false &&
  R.rzCanStoreDeleteLine(USERS[8], R8LINES[R8LINES.length - 1], R8REPS[4], namesFor(USERS[8]), [], 2) === true);
ok('Р2: рендерът на „Взета“ ползва sdCanMarkTaken', SD.indexOf('} else if (sdCanMarkTaken(r)) {') >= 0);

section('6. Р2 — константи и D24 (файловете)');
ok('RZ_LATE_PREFIX = SD_LATE_PREFIX', R.RZ_LATE_PREFIX === w.SD_LATE_PREFIX);
ok('RZ_WH_BY_CAT = ключовете на SD_WH_BY_CAT', JSON.stringify(Object.keys(w.SD_WH_BY_CAT).reduce((o, k) => { o[k] = Object.keys(w.SD_WH_BY_CAT[k]); return o; }, {})) === JSON.stringify(R.RZ_WH_BY_CAT));
ok('RZ_CLOSED_STATUSES = SD_CLOSED_STATUSES', JSON.stringify(w.SD_CLOSED_STATUSES) === JSON.stringify(R.RZ_CLOSED_STATUSES));
const FR = { photos: [{ url: 'a' }, { url: 'b' }, null] };
const FL = [{ attachments: [{ url: 'b' }, { url: 'c' }] }, { attachments: JSON.stringify([{ url: 'd' }]) }, { attachments: null }];
ok('rzReportFileUrls = sdReportFileUrls (вкл. attachments като JSON низ)', JSON.stringify(w.sdReportFileUrls(FR, FL)) === JSON.stringify(R.rzReportFileUrls(FR, FL)), JSON.stringify(R.rzReportFileUrls(FR, FL)));

/* ══ МО1б (сесия razliki-mo1b, 16.12.2026): sdBs* срещу rzBs* ══
   Правилата на „Между обекти“ и САМИТЕ БУТОНИ от клетката sdBsCellHtml
   (каквото потребителят реално може да натисне) срещу rules.js. Изпращачът
   (Враца) е ИЗВЪН ключа — решение на Тенчо 16.12: отговаря. */
section('7. МО1б — между обекти: браузър (sdBs* и бутоните) срещу rules.js');
const BS_KEY = 'Търговище,Сливен,Кърджали';
const BS_ALL = ['Враца', 'Търговище', 'Сливен', 'Кърджали', 'Габрово', WH, 'Централен офис'];
const BSU = [
  { email: 'mt@x', display_name: 'Упр Търговище', role: 'manager', store_name: 'Търговище', assigned_stores: null },
  { email: 'st@x', display_name: 'Склад Търговище', role: 'sklad', store_name: 'Търговище', assigned_stores: null },
  { email: 'it@x', display_name: 'Инфо Търговище', role: 'info', store_name: 'Търговище', assigned_stores: null },
  { email: 'ms@x', display_name: 'Упр Сливен', role: 'manager', store_name: 'Сливен', assigned_stores: null },
  { email: 'mv@x', display_name: 'Упр Враца', role: 'manager', store_name: 'Враца', assigned_stores: null },
  { email: 'sv@x', display_name: 'Склад Враца', role: 'sklad', store_name: 'Враца', assigned_stores: null },
  { email: 'uv@x', display_name: 'Каса Враца', role: 'user', store_name: 'Враца', assigned_stores: null },
  { email: 'rg@x', display_name: 'Рег Сливен', role: 'accounting', store_name: 'Централен офис', assigned_stores: ['Сливен', 'Шумен'], is_regional: true },
  { email: 'rgv@x', display_name: 'Рег Враца', role: 'accounting', store_name: 'Централен офис', assigned_stores: '{"Враца","Монтана"}', is_regional: true },
  { email: 'rgx@x', display_name: 'Не-рег с обекти', role: 'accounting', store_name: 'Централен офис', assigned_stores: ['Враца'], is_regional: false },
  { email: 'ct@x', display_name: 'Контролинг', role: 'admin', store_name: 'Централен офис', assigned_stores: [], notify_groups: ['controlling'] },
  { email: 'ct2@x', display_name: 'Контролинг 2', role: 'admin', store_name: 'Централен офис', assigned_stores: null, notify_groups: '{razliki_co,controlling}' },
  { email: 'ad@x', display_name: 'Админ без група', role: 'admin', store_name: 'Централен офис', assigned_stores: null, notify_groups: ['razliki_co'] },
  { email: 'wh@x', display_name: 'Склад лог', role: 'sklad', store_name: WH, assigned_stores: null }
];
const BSREPS = [
  { id: 'b1', direction: 'between_stores', store_name: 'Търговище', counterpart: 'Враца', created_at: '2026-12-14T08:00:00Z' },
  { id: 'b2', direction: 'between_stores', store_name: 'Сливен', counterpart: 'Търговище', created_at: '2026-12-15T08:00:00Z' },
  { id: 'b3', direction: 'interstore', store_name: 'Търговище', counterpart: 'Враца' },
  { id: 'b4', direction: 'supplier', store_name: 'Търговище', counterpart: 'Враца' }
];
const BSLINES = [];
let bsn = 0;
['undelivered', 'excess', 'damaged', 'wrong_item', ''].forEach(cat =>
  [null, 'send_next', 'accept_by_doc', 'return_next', 'keep', 'disagree'].forEach(sr =>
    [null, 'accepted', 'written_off'].forEach(rc =>
      [false, true].forEach(esc8 => ['new', 'received'].forEach(st => BSREPS.forEach(rp => {
        bsn++;
        BSLINES.push({ id: 'bs' + bsn, report_id: rp.id, store_name: rp.store_name, difference_category: cat || null, status: st, type: null,
          sender_response: sr, receiver_confirm: rc, escalated_at: esc8 ? '2026-12-16T08:00:00Z' : null, escalation_reason: esc8 ? (sr === 'disagree' ? 'disagree' : 'deadline') : null });
      }))))));
w.diffReports = BSREPS; w.sdData = BSLINES; w.sdSwaps = [];
const bsRep = l => BSREPS.find(r => r.id === l.report_id);
const bsBtns = (html, cls) => {
  const out = [];
  (html.match(new RegExp('<button class="' + cls + '"[^>]*>', 'g')) || []).forEach(tag => { const m = /data-val="([^"]*)"/.exec(tag); out.push(m ? m[1] : 'x'); });
  return out.sort();
};
const bsBefore = diffs.length;
let bsChecks = 0;
const bsSeen = { send: 0, confirm: 0, close: 0, outsideKeySend: 0, submitOk: 0 };
const bsSame = (label, a, b) => { bsChecks++; same(label, a, b); };
const uWith = u => Object.assign({ is_regional: false, notify_groups: [] }, u);
[...USERS, ...BSU].forEach(u0 => {
  const u = uWith(u0);
  asUser(u);
  w.sdMe = { groups: w.sdParseArr(u.notify_groups), is_regional: u.is_regional === true, stores: w.sdParseArr(u.assigned_stores) };
  const tag = u.role + '@' + u.store_name.trim() + '/' + u.email;
  BSREPS.forEach(rp => {
    bsSame(tag + ' isSender ' + rp.id, B(w.sdBsIsSender(rp)), R.rzBsIsSender(u, rp));
    bsSame(tag + ' isReceiver ' + rp.id, B(w.sdBsIsReceiver(rp)), R.rzBsIsReceiver(u, rp));
    bsSame(tag + ' isCloser ' + rp.id, B(w.sdBsIsCloser(rp)), R.rzBsIsCloser(u, rp));
  });
  BSLINES.forEach(l => {
    const rp = bsRep(l), t = tag + ' ' + l.id;
    bsSame(t + ' senderValues', w.sdBsSenderValues(l, rp).slice().sort(), R.rzBsSenderValues(u, l, rp).slice().sort());
    bsSame(t + ' confirmValues', w.sdBsConfirmValues(l, rp).slice().sort(), R.rzBsConfirmValues(u, l, rp).slice().sort());
    const closeSrv = R.rzBsIsCloser(u, rp) && !!l.escalated_at && l.status !== 'received';
    bsSame(t + ' canClose', B(w.sdBsCanClose(l, rp)), closeSrv);
    if (rp.direction !== 'between_stores') return;
    /* Бутоните — от HTML-а на клетката (както в рендера на картата). */
    const html = w.sdBsCellHtml(l, rp);
    bsSame(t + ' бутони изпращач', bsBtns(html, 'sd-bs-send'), R.rzBsSenderValues(u, l, rp).slice().sort());
    bsSame(t + ' бутони получател', bsBtns(html, 'sd-bs-confirm'), R.rzBsConfirmValues(u, l, rp).slice().sort());
    bsSame(t + ' бутон Приключи', bsBtns(html, 'sd-bs-close').length === 1, closeSrv);
    if (R.rzBsSenderValues(u, l, rp).length) { bsSeen.send++; if (rp.counterpart === 'Враца') bsSeen.outsideKeySend++; }
    if (R.rzBsConfirmValues(u, l, rp).length) bsSeen.confirm++;
    if (closeSrv) bsSeen.close++;
  });
  /* Подаването: получател × изпращач × ключ. */
  [BS_KEY, '', 'Търговище'].forEach(key => ['Търговище', 'Сливен', 'Враца', WH, 'Централен офис', ''].forEach(st =>
    ['Враца', 'Търговище', WH, 'Централен офис', '', 'Непознат'].forEach(cp => {
      const a = w.sdBsSubmitCheck(st, cp, key, BS_ALL), b = R.rzBsSubmitCheck(u, st, cp, key, BS_ALL);
      bsSame(tag + ' submit ' + st + '←' + cp + ' [' + key + ']', a, b);
      if (!b) bsSeen.submitOk++;
    })));
});
['undelivered', 'excess', 'damaged', 'wrong_item', 'pack_mismatch', '', null, undefined].forEach(c =>
  bsSame('lineCheck ' + c, w.sdBsLineCheck(c), R.rzBsLineCheck(c)));
SD_BS_VALS: {
  const ctx = { nowIso: '2026-12-16T10:00:00Z' };
  ['send_next', 'keep', 'disagree'].forEach(v => ['', '  ', 'защото', null].forEach(c => {
    const srv = R.rzBsSenderPatch(USERS[8], v, c, ctx);
    bsSame('sender comment ' + v + '/' + JSON.stringify(c), w.sdBsSenderCommentError(v, c), srv.error ? srv.error.msg : null);
  }));
  ['', '  ', 'уредено', null].forEach(c => {
    const srv = R.rzBsClosePatch(USERS[0], c, ctx);
    bsSame('close comment ' + JSON.stringify(c), w.sdBsCloseCommentError(c), srv.error ? srv.error.msg : null);
  });
}
['Враца', 'Търговище', WH, 'Централен офис', ' централен офис ', '', 'Габрово'].forEach(n => bsSame('isStore ' + n, B(w.sdBsIsStore(n, BS_ALL)), R.rzBsIsStore(n, BS_ALL)));
[BS_KEY, '{"Търговище","Сливен"}', ['Сливен', ' Кърджали '], '', null, 5].forEach(v => bsSame('listOf ' + JSON.stringify(v), w.sdBsListOf(v), R.rzListOf(v)));
ok('МО1б: еднакъв резултат на ' + bsChecks + ' проверки (sdBs* + бутоните)', diffs.length === bsBefore, diffs.slice(bsBefore, bsBefore + 12).join('\n'));
ok('МО1б: матрицата е реална (≥ 50 000 проверки)', bsChecks >= 50000, String(bsChecks));
ok('МО1б: всяко действие има „да“ в матрицата (вкл. изпращач ИЗВЪН ключа)', Object.keys(bsSeen).every(k => bsSeen[k] > 0), JSON.stringify(bsSeen));
ok('МО1б: константите = rules.js', JSON.stringify(w.SD_BS_SENDER_BY_CAT) === JSON.stringify(R.RZ_BS_SENDER_BY_CAT) &&
  JSON.stringify(w.SD_BS_CATS) === JSON.stringify(R.RZ_BS_CATS) && JSON.stringify(w.SD_BS_SENDER_VALUES) === JSON.stringify(R.RZ_BS_SENDER_VALUES) &&
  JSON.stringify(w.SD_BS_CONFIRM_FOR) === JSON.stringify(R.RZ_BS_CONFIRM_FOR) && JSON.stringify(w.SD_BS_CONFIRM_VALUES) === JSON.stringify(R.RZ_BS_CONFIRM_VALUES) &&
  w.SD_BS_KEY === R.RZ_BS_KEY && w.SD_BS === R.RZ_BS);
ok('МО1б: всеки бутон на изпращача има надпис за вида си', Object.keys(w.SD_BS_SENDER_BY_CAT).every(c => w.SD_BS_SENDER_BY_CAT[c].every(v => !!(w.SD_BS_SENDER_LABELS[c] || {})[v])));
/* МО1б — ключалката след отговора на изпращача: ✏️ (D3), 🗑 ред (D23), 🗑 бланка и
   махане на файл (D24, с и без forFile) — браузърът срещу rules.js, на редове
   с и без отговор, при подателя на бланката (там „да“ е възможно). */
const LK = { d3: [0, 0], d23: [0, 0], d24: [0, 0] };
const lkBefore = diffs.length;
const nowLk = Date.now();
const LKREPS = [
  { id: 'k1', direction: 'between_stores', store_name: 'Търговище', counterpart: 'Враца', submitted_by: 'Упр Търговище', created_at: new Date(nowLk - 3600e3).toISOString(), reviewed: false, photos: [] },
  { id: 'k2', direction: 'supplier', store_name: 'Търговище', counterpart: 'ДОСТ', submitted_by: 'Упр Търговище', created_at: new Date(nowLk - 3600e3).toISOString(), reviewed: false, photos: [] },
  { id: 'k3', direction: 'between_stores', store_name: 'Търговище', counterpart: 'Враца', submitted_by: 'Упр Търговище', created_at: new Date(nowLk - 3600e3).toISOString(), reviewed: false, photos: [] }
];
const LKLINES = [];
[['k1', [null, null]], ['k2', [null, 'send_next']], ['k3', ['send_next', null]]].forEach(([rid, srs]) => srs.forEach((sr, i) =>
  [null, '2026-12-16T08:00:00Z'].forEach(esc8 => ['new', 'received'].forEach(st => LKLINES.push({ id: rid + '-' + i + '-' + (esc8 ? 'e' : 'n') + '-' + st, report_id: rid, store_name: 'Търговище',
    status: st, type: null, created_by: 'Упр Търговище', sender_response: sr, escalated_at: esc8, difference_category: 'undelivered' })))));
w.diffReports = LKREPS; w.sdData = LKLINES; w.sdSwaps = []; w.sdNotes = [];
[...BSU, USERS[0], USERS[8]].forEach(u0 => {
  const u = uWith(u0);
  w.currentUser = JSON.parse(JSON.stringify(u));
  const names = w.sdIsStoreViewer() ? (() => { const n = {}; BSU.filter(x => x.store_name === u.store_name).forEach(x => { n[x.display_name] = 1; n[x.email] = 1; }); return n; })() : null;
  w.sdStoreSubmitters = names ? { store: u.store_name, names } : { store: null, names: null };
  const tag = u.role + '@' + u.store_name + '/' + u.email;
  LKLINES.forEach(l => {
    const rp = LKREPS.find(r => r.id === l.report_id);
    const sib = LKLINES.filter(x => x.report_id === l.report_id).length;
    const d3b = B(w.canEditSD(l) && !l.type && w.currentUser.store_name === rp.store_name && w.sdStoreMayCorrect(rp) && !w.sdBsStoreLocked(l, rp));
    const d3s = R.rzCanCorrectLine(u, l, rp, names);
    bsSame(tag + ' D3 ' + l.id, d3b, d3s); LK.d3[d3s ? 0 : 1]++;
    const d23s = R.rzCanStoreDeleteLine(u, l, rp, names, [], sib);
    bsSame(tag + ' D23 ' + l.id, B(w.sdCanStoreDeleteLine(l, rp)), d23s); LK.d23[d23s ? 0 : 1]++;
    bsSame(tag + ' locked ' + l.id, B(w.sdBsStoreLocked(l, rp)), R.rzBsStoreLocked(l, rp));
    bsSame('bsLocked ' + l.id, B(w.sdBsLocked(l)), R.rzBsLocked(l));
  });
  LKREPS.forEach(rp => [true, false].forEach(ff => {
    const ls = LKLINES.filter(x => x.report_id === rp.id && x.status === 'new' && !x.escalated_at);
    [ls, ls.filter(x => !x.sender_response)].forEach((set, j) => {
      const d24s = R.rzStoreReportDeletable(u, rp, set, [], [], ff, nowLk, names);
      bsSame(tag + ' D24 ' + rp.id + '/' + ff + '/' + j, B(w.sdStoreReportDeletable(rp, set, [], [], ff)), d24s); LK.d24[d24s ? 0 : 1]++;
    });
  }));
});
ok('МО1б ключалка: D3 / D23 / D24 браузър = rules.js', diffs.length === lkBefore, diffs.slice(lkBefore, lkBefore + 10).join('\n'));
ok('МО1б ключалка: матрицата има и „да“, и „не“ за D3, D23, D24', ['d3', 'd23', 'd24'].every(k => LK[k][0] > 0 && LK[k][1] > 0), JSON.stringify(LK));
ok('МО1б ключалка: ред с отговор на изпращача — нито ✏️, нито 🗑 (сървърът)', (() => {
  const u = uWith(BSU[0]); const l = LKLINES.find(x => x.id === 'k3-0-n-new'); const rp = LKREPS[2];
  const names = { 'Упр Търговище': 1 };
  return R.rzCanCorrectLine(u, l, rp, names) === false && R.rzCanStoreDeleteLine(u, l, rp, names, [], 4) === false &&
    R.rzStoreReportDeletable(u, rp, [l], [], [], false, nowLk, names) === false &&
    R.rzCanCorrectLine(u, Object.assign({}, l, { sender_response: null }), rp, names) === true;
})());
ok('МО1б ключалка: съобщението = rules.js', w.SD_BS_LOCKED_MSG === R.RZ_BS_LOCKED_MSG);
ok('МО1б: bs_* в handler.ts не четат ключа (изпращач извън ключа отговаря)',
  (() => { const m = HANDLER.match(/case "bs_sender_respond":[\s\S]*?case "bs_close":[\s\S]*?\n    \}/); return !!m && m[0].indexOf('RZ_BS_KEY') < 0 && m[0].indexOf('setting(') < 0; })());

h.close();

section('8. МО1в — изпращачът на прехвърлен товар по веригата: tfDiffOrigin срещу rules.js');
{
  const ht = boot({ modules: ['transport.js', 'bulletin.js', 'stock-returns.js', 'stock-differences.js', 'transfers.js'], user: USERS[0], data: { users: [] } });
  const tw = ht.w;
  /* = bsCargoOrigin в handler.ts; връща изпращача или 'ERR:<status>'. */
  const serverOrigin = (cargo, transfers, start) => {
    const chain = [cargo[start]];
    for (;;) {
      const st = R.rzBsChainNext(chain);
      if (st.error) return 'ERR:' + st.error.status;
      if (!st.next) break;
      const c = cargo[st.next];
      if (!c) return 'ERR:409';
      chain.push(c);
    }
    const f = chain[chain.length - 1], t = transfers[f.transfer_id];
    return t ? R.rzBsCargoSender(f, t) : 'ERR:409';
  };
  const browserOrigin = (cargo, transfers, start) => {
    tw.tfCargoById = JSON.parse(JSON.stringify(cargo)); tw.tfTransferById = JSON.parse(JSON.stringify(transfers)); tw.tfTransfers = [];
    return tw.tfDiffOrigin(tw.tfCargoById[start]);
  };
  const TRS = { ta: { id: 'ta', from_store: 'Враца' }, tb: { id: 'tb', from_store: 'Раднево' }, tc: { id: 'tc', from_store: 'Габрово' } };
  const c = (id, tid, prev, loaded) => ({ id, transfer_id: tid, prev_cargo_id: prev || null, loaded_at_store: loaded || null, recipient_store: 'Кърджали' });
  const CASES = [
    ['1 прехвърляне', { a: c('a', 'ta'), b: c('b', 'tb', 'a') }, TRS, 'b', 'Враца'],
    ['2 прехвърляния', { a: c('a', 'ta'), b: c('b', 'tb', 'a'), x: c('x', 'tc', 'b') }, TRS, 'x', 'Враца'],
    ['първото звено дотоварено (loaded_at_store пред from_store)', { a: c('a', 'ta', null, 'Сливен'), b: c('b', 'tb', 'a') }, TRS, 'b', 'Сливен'],
    ['дотоварено средно / последно звено — не мени изпращача', { a: c('a', 'ta'), b: c('b', 'tb', 'a', 'Търговище'), x: c('x', 'tc', 'b', 'Габрово') }, TRS, 'x', 'Враца'],
    ['липсващо звено', { b: c('b', 'tb', 'a') }, TRS, 'b', null],
    ['липсващ превоз на първото звено (дори с loaded_at_store)', { a: c('a', 'tz', null, 'Сливен'), b: c('b', 'tb', 'a') }, TRS, 'b', null],
    ['кръг от 2', { a: c('a', 'ta', 'b'), b: c('b', 'tb', 'a') }, TRS, 'b', null],
    ['товарът сочи себе си', { a: c('a', 'ta', 'a') }, TRS, 'a', null],
  ];
  const deep = n => { const m = { d0: c('d0', 'ta') }; for (let k = 1; k <= n; k++) m['d' + k] = c('d' + k, 'tb', 'd' + (k - 1)); return m; };
  CASES.push(['10 прехвърляния (таванът)', deep(10), TRS, 'd10', 'Враца']);
  CASES.push(['11 прехвърляния (над тавана)', deep(11), TRS, 'd11', null]);
  const bad = [];
  CASES.forEach(([name, cargo, trs, start, want]) => {
    const sv = serverOrigin(cargo, trs, start), bw = browserOrigin(cargo, trs, start);
    const svN = /^ERR/.test(sv) ? null : sv;
    if (svN !== bw || bw !== want) bad.push(name + ': сървър ' + sv + ', браузър ' + bw + ', очаквано ' + want);
    if (want === null && sv !== 'ERR:409') bad.push(name + ': сървърът трябва да дава 409, дава ' + sv);
  });
  ok('МО1в: изпращачът по веригата — браузър = rules.js на ' + CASES.length + ' вериги (вкл. отказите ↔ null)', bad.length === 0, bad.join('\n'));
  const senders = [];
  [null, 'Сливен'].forEach(ld => [null, { from_store: 'Враца' }].forEach(t => senders.push([R.rzBsCargoSender({ loaded_at_store: ld }, t), tw.tfCargoSender(t, { loaded_at_store: ld })])));
  ok('МО1в: rzBsCargoSender = tfCargoSender (loaded_at_store / from_store / нищо)', senders.every(x => x[0] === x[1]), JSON.stringify(senders));
  ok('МО1в: таванът е един и същ (TF_DIFF_CHAIN_MAX = RZ_BS_CHAIN_MAX = 10)', tw.TF_DIFF_CHAIN_MAX === R.RZ_BS_CHAIN_MAX && R.RZ_BS_CHAIN_MAX === 10);
  ok('МО1в: handler.ts дочита веригата (bsCargoOrigin → rzBsChainNext) и подава origin + allStores на rzBsTransferCheck',
    /async function bsCargoOrigin[\s\S]*?rzBsChainNext\(chain\)/.test(HANDLER) && /rzBsTransferCheck\(store, counterpart, transferIn, cargoIn, cargo, transfer, origin, allStores\)/.test(HANDLER));
  ht.close();
}
section('9. Р3а — офисът: браузър (правилата и бутоните) срещу rules.js');
{
  const U9 = [...USERS, ...BSU,
    { email: 'mig@x', display_name: 'Миглена', role: 'admin', store_name: 'Централен офис', assigned_stores: null, notify_groups: '{controlling,razliki_co,razliki_barcode}' },
    { email: 'bar@x', display_name: 'Баркод', role: 'accounting', store_name: 'Централен офис', assigned_stores: null, notify_groups: ['razliki_barcode'] },
    { email: 'whco@x', display_name: 'Склад с група', role: 'logistics', store_name: WH, assigned_stores: null, notify_groups: ['razliki_co'] },
    { email: 'C.Teneva@Temax.bg', display_name: 'Цвети главни', role: 'accounting', store_name: 'Централен офис', assigned_stores: null },
    { email: 'accv@x', display_name: 'Счетоводител на обекта', role: 'accounting', store_name: 'Враца', assigned_stores: null }
  ].map(uWith);
  const REPS9 = [];
  ['supplier', 'interstore', 'wrong_receipt', 'between_stores', null].forEach(d => [false, true].forEach(rv => [false, true].forEach(ep => [null, '2026-12-01T00:00:00Z'].forEach(es =>
    REPS9.push({ id: 'q' + REPS9.length, direction: d, store_name: REPS9.length % 3 ? 'Враца' : 'Габрово', counterpart: d === 'interstore' ? WH : 'ДОСТ',
      reviewed: rv, email_pending: ep, email_sent_at: es, created_at: '2026-12-14T08:00:00Z' })))));
  const LINES9 = [];
  REPS9.forEach(rp => {
    ['undelivered', 'damaged', 'wrong_barcode', 'pack_mismatch', 'similar_item', 'excess'].forEach(cat => [null, 'sent'].forEach(wr => ['new', 'received'].forEach(st =>
      [null, 'missing', 'return'].forEach(tp => LINES9.push({ id: 'q9_' + LINES9.length, report_id: rp.id, store_name: rp.store_name, difference_category: cat,
        warehouse_response: wr, store_response: null, status: st, type: tp, quantity: 10, quantity_received: 8 })))));
  });
  const SW9 = LINES9.filter((l, i) => i % 7 === 0).map((l, i) => ({ id: 'sw9_' + i, from_line_id: l.id, to_line_id: 'zz', status: i % 2 ? 'closed' : 'open' }));
  w.diffReports = REPS9; w.sdData = LINES9; w.sdSwaps = SW9;
  const rep9 = l => REPS9.find(r => r.id === l.report_id) || null;
  const sw9 = l => SW9.filter(x => x.from_line_id === l.id || x.to_line_id === l.id);
  const before9 = diffs.length;
  let n9 = 0;
  const same9 = (label, a, b) => { n9++; same(label, a, b); };
  const seen9 = { close: 0, closeRouted: 0, resolve: 0, credit: 0, skip: 0, mark: 0 };
  const resolveTypes = l => {
    const html = w.diffLineResolveButtons(l);
    return (html.match(/resolveDiffLine\(this\.dataset\.id,'([a-z_]+)'\)/g) || []).map(x => /'([a-z_]+)'/.exec(x)[1]).sort();
  };
  U9.forEach(u => {
    asUser(u);
    w.sdMe = { groups: w.sdParseArr(u.notify_groups), is_regional: u.is_regional === true, stores: w.sdParseArr(u.assigned_stores) };
    same9('canSendDiffEmail ' + u.email, B(w.canSendDiffEmail()), R.rzCanSendDiffEmail(u));
    REPS9.forEach(rp => {
      const skipBtn = B(w.canSendDiffEmail() && rp.reviewed && rp.email_pending);
      same9('D16 „Без имейл“ ' + u.email + ' ' + rp.id, skipBtn, R.rzCanSkipDiffEmail(u, rp));
      const markBtn = B(w.canSendDiffEmail() && rp.direction !== 'wrong_receipt' && rp.direction !== 'between_stores');
      same9('D17 ✉️ ' + u.email + ' ' + rp.id, markBtn, R.rzCanMarkDiffEmail(u, rp));
      if (skipBtn) seen9.skip++;
      if (markBtn) seen9.mark++;
    });
    LINES9.forEach(l => {
      const rp = rep9(l);
      const html = w.sdCloseBtnHtml(l, rp);
      const btnHas = html.indexOf('sd-route-close') >= 0;
      same9('D12 бутон ' + u.email + ' ' + l.id, btnHas, R.rzCanCloseInterstore(u, l, rp, sw9(l)));
      same9('D12 правило ' + u.email + ' ' + l.id, B(w.sdCanCloseInterstore(l, rp)), R.rzCanCloseInterstore(u, l, rp, sw9(l)));
      if (btnHas) { seen9.close++; if (R.rzLineRoutedHere(l, rp)) seen9.closeRouted++; }
      w.sdExpandedResolve = {}; w.sdExpandedResolve[l.id] = true;
      /* Колоната с решенията е само извън междускладова / „Между обекти“ (repShowResolve). */
      const showCol = rp.direction !== 'interstore' && rp.direction !== 'between_stores';
      const bt = showCol ? resolveTypes(l) : [];
      const sv = R.rzCanResolve(u, l, rp) ? R.rzResolveTypes(rp).slice().sort() : [];
      same9('D13 бутони ' + u.email + ' ' + l.id, bt, sv);
      if (bt.length) seen9.resolve++;
      const cr = l.type === 'missing' && B(w.canEditSD(l)) && !w.sdStoreLockedMissing(l);
      same9('D14 бутон ' + u.email + ' ' + l.id, cr, R.rzCanCreditNote(u, l, rp));
      if (cr) seen9.credit++;
      if (l.type === 'return' && B(w.canReviewDiff())) same9('„Добави в За връщане“ ' + u.email + ' ' + l.id, true, R.rzCanAddReturn(u, l, rp));
      same9('srConfirmedActor ' + u.email + ' ' + l.id, w.srConfirmedActor(l.store_name), R.rzConfirmedActor(u, l.store_name));
    });
  });
  const QV = [null, undefined, '', '  ', '0', 0, 5, '5.5', 99999, '99999', 100000, '180486328', 'abc', -3];
  const qbad = [];
  QV.forEach(v => { if (B(w.diffQtyLooksLikeDocNum(v)) !== R.rzQtyLooksLikeDocNum(v)) qbad.push(JSON.stringify(v)); });
  const QL = [];
  [null, '', 10, '10', '4'].forEach(q => [null, '', 8, '7.3', 12].forEach(r => [null, '', 9, '0.3'].forEach(d => QL.push({ quantity: q, quantity_received: r, quantity_supplier_doc: d }))));
  ['missing', 'return', 'writein', 'storno'].forEach(t => QL.forEach(l => { if (w.diffResolvedQty(l, t) !== R.rzResolvedQty(l, t)) qbad.push(t + ' ' + JSON.stringify(l)); }));
  ok('Р3а: diffQtyLooksLikeDocNum / diffResolvedQty = rzQtyLooksLikeDocNum / rzResolvedQty (' + (QV.length + 4 * QL.length) + ' случая)', qbad.length === 0, qbad.slice(0, 10).join('\n'));
  ok('Р3а: ' + n9 + ' проверки (D12 бутон и правило, D13 бутоните, D14, D16, D17, „Добави“, следата) — съвпадат', diffs.length === before9, diffs.slice(before9, before9 + 15).join('\n'));
  ok('Р3а: матрицата покрива и „да“, и „не“ (D12 ' + seen9.close + ' / насочени ' + seen9.closeRouted + ', D13 ' + seen9.resolve + ', D14 ' + seen9.credit + ', D16 ' + seen9.skip + ', D17 ' + seen9.mark + ')',
    seen9.close > 0 && seen9.closeRouted > 0 && seen9.resolve > 0 && seen9.credit > 0 && seen9.skip > 0 && seen9.mark > 0);
  const docMsg = (SD.match(/toast\('(Количеството прилича на номер на документ[^']*)'/) || [])[1];
  ok('Р3а: текстът за номер на документ = RZ_DOCNUM_MSG', docMsg === R.RZ_DOCNUM_MSG, docMsg);
  const doneMsg = (SD.match(/toast\('(Връщането вече е изпълнено[^']*)'/) || [])[1];
  ok('Р3а: текстът за изпълнено връщане = RZ_RETURN_DONE_MSG', doneMsg === R.RZ_RETURN_DONE_MSG, doneMsg);
  ok('Р3а: DIFF_QTY_MAX = RZ_QTY_MAX', w.DIFF_QTY_MAX === R.RZ_QTY_MAX);
  ok('Р3а: handler.ts — line_resolve смята „За връщане“ от реда СЛЕД решението', /rzReturnRow\(u, \{ \.\.\.line, \.\.\.patch \}, rep/.test(HANDLER));
}

section('10. Р3б — D15, D22, D24-admin: браузър (правилата и бутоните) срещу rules.js');
{
  const U10 = [...USERS, ...BSU,
    { email: 'wa@x', display_name: 'Склад admin', role: 'admin', store_name: WH, assigned_stores: null }].map(uWith);
  const REPS10 = [];
  ['supplier', 'wrong_receipt', 'interstore', 'between_stores', null].forEach(d => [0, 1, 2].forEach(k =>
    REPS10.push({ id: 'p' + REPS10.length, direction: d, store_name: 'Враца', counterpart: d === 'interstore' ? WH : 'ДОСТ', reviewed: false,
      created_at: '2026-12-14T08:00:00Z', photos: [] })));
  /* k: 0 — без тип; 1 — ред с тип; 2 — бланка без редове. */
  const LINES10 = [];
  REPS10.forEach((rp, i) => {
    const k = i % 3;
    if (k === 2) return;
    LINES10.push({ id: rp.id + '_a', report_id: rp.id, store_name: 'Враца', status: 'pending', type: null, difference_category: 'excess' });
    LINES10.push({ id: rp.id + '_b', report_id: rp.id, store_name: 'Враца', status: 'pending', type: k === 1 ? 'missing' : null, difference_category: 'damaged' });
  });
  w.diffReports = REPS10; w.sdData = LINES10; w.sdSwaps = [];
  const before10 = diffs.length;
  let n10 = 0;
  const same10 = (label, a, b) => { n10++; same(label, a, b); };
  const seen10 = { move: 0, noMove: 0, del: 0, noDel: 0, bin: 0, noBin: 0 };
  REPS10.forEach(rp => same10('sdMoveTarget ' + rp.id, w.sdMoveTarget(rp), R.rzMoveTarget(rp)));
  U10.forEach(u => {
    asUser(u);
    REPS10.forEach(rp => {
      const br = B(w.sdCanMoveReport(rp));
      same10('D15 sdCanMoveReport ' + u.email + ' ' + rp.id, br, R.rzCanMoveReport(u, rp, LINES10.filter(l => l.report_id === rp.id)));
      if (br) seen10.move++; else seen10.noMove++;
    });
    /* D22 ✕ — изразът на бутона в главната таблица (isAdmin && !склад) и пазачът на sdDelete. */
    const isAdminExpr = ['admin', 'accounting', 'logistics'].indexOf(u.role) >= 0;
    const xBtn = B(isAdminExpr && !w.isLogisticsWarehouseUser());
    same10('D22 ✕ ' + u.email, xBtn, R.rzCanReviewDiff(u));
    same10('D22 пазач sdDelete ' + u.email, B(w.canReviewDiff()), R.rzCanReviewDiff(u));
    if (xBtn) seen10.del++; else seen10.noDel++;
    const bin = B(w.sdCanDeleteReport());
    same10('D24 🗑 ' + u.email, bin, R.rzCanDeleteReport(u));
    if (bin) seen10.bin++; else seen10.noBin++;
  });
  ok('Р3б: ' + n10 + ' проверки (D15 sdMoveTarget / sdCanMoveReport, D22 ✕ и пазачът, D24 🗑) — съвпадат', diffs.length === before10, diffs.slice(before10, before10 + 15).join('\n'));
  ok('Р3б: матрицата покрива „да“ и „не“ (D15 ' + seen10.move + '/' + seen10.noMove + ', D22 ' + seen10.del + '/' + seen10.noDel + ', D24 ' + seen10.bin + '/' + seen10.noBin + ')',
    seen10.move > 0 && seen10.noMove > 0 && seen10.del > 0 && seen10.noDel > 0 && seen10.bin > 0 && seen10.noBin > 0);
  ['supplier', 'wrong_receipt'].forEach(t => {
    const br = w.DIFF_CATEGORIES.filter(c => c[2].indexOf(t) >= 0 && c[0] !== 'pallet_inbound').map(c => c[0]);
    ok('Р3б: категориите на модала за „' + t + '“ = RZ_MOVE_CATS', JSON.stringify(br) === JSON.stringify(R.RZ_MOVE_CATS[t]), br.join(',') + ' ≠ ' + R.RZ_MOVE_CATS[t].join(','));
    const all = w.DIFF_CATEGORIES.map(c => c[0]).concat(['', null, undefined, 'xx']);
    const bad = all.filter(v => (v !== 'pallet_inbound' && w.DIFF_CATEGORIES.some(c => c[0] === v && c[2].indexOf(t) >= 0)) !== R.rzMoveCatOk(t, v));
    ok('Р3б: проверката на категорията в submitSDMove = rzMoveCatOk („' + t + '“)', bad.length === 0, bad.join(','));
  });
  const OV = [null, undefined, '', '4100135756', ' 4100135756 ', '4300000001', '4200000001', '410013575', '41001357561', '180486328', 4100135756, 'abc'];
  const obad = OV.filter(v => B(w.diffOrderNumValid(v)) !== R.rzOrderNumValid(v));
  ok('Р3б: diffOrderNumValid = rzOrderNumValid (' + OV.length + ' случая)', obad.length === 0, obad.map(x => JSON.stringify(x)).join(','));
  const msgOf = re => (SD.match(re) || [])[1];
  ok('Р3б: текстът за решен ред = RZ_MOVE_TYPED_MSG', msgOf(/toast\('(Бланката има решен ред[^']*)'/) === R.RZ_MOVE_TYPED_MSG);
  ok('Р3б: текстът за поръчката = RZ_MOVE_ORDER_MSG', msgOf(/toast\('(Поръчка №: впиши[^']*)'/) === R.RZ_MOVE_ORDER_MSG);
  ok('Р3б: текстът за „За връщане“ — в rules.js (браузърът вече не проверява сам)', /За връщане" — посоката не може да се смени$/.test(R.RZ_MOVE_RETURN_MSG));
  ok('Р3б: handler.ts — D22 и D15 пазят rzCanReviewDiff, D24 — rzCanDeleteReport',
    /case "line_delete": \{[\s\S]*?if \(!rzCanReviewDiff\(u\)\) throw forbidden/.test(HANDLER) &&
    /case "report_move": \{[\s\S]*?if \(!rzCanReviewDiff\(u\)\) throw forbidden/.test(HANDLER) &&
    /case "report_delete": \{[\s\S]*?if \(!rzCanDeleteReport\(u\)\) throw forbidden/.test(HANDLER));
}

section('11. Р4 — размените D25–D29: браузър (правилата и бутоните) срещу rules.js');
{
  /* Свой прозорец: първият е затворен след секция 7 (h.close()), а sdHtmlText и
     рендерът на панела / значката искат document. */
  const h11 = boot({ modules: ['stock-returns.js', 'stock-differences.js'], user: USERS[0], data: { users: [] } });
  const W = h11.w;
  const asUser11 = u => { W.currentUser = JSON.parse(JSON.stringify(u)); W.sdStoreSubmitters = { store: null, names: null }; };
  const WT = 'Логистичен склад Търговище';
  const U11 = [...USERS, ...BSU,
    { email: 'wt@x', display_name: 'Склад Тг', role: 'sklad', store_name: WT, assigned_stores: null },
    { email: 'wtl@x', display_name: 'Логистика 2', role: 'logistics', store_name: WT, assigned_stores: null },
    { email: 'rsh@x', display_name: 'Рег Шумен', role: 'admin', store_name: 'Централен офис', assigned_stores: ['Шумен'] },
    { email: 'msh@x', display_name: 'Упр Шумен', role: 'manager', store_name: 'Шумен', assigned_stores: null }].map(uWith);
  const before11 = diffs.length;
  let n11 = 0;
  const same11 = (label, a, b) => { n11++; same(label, a, b); };
  const seen11 = {};
  const saw = (k, v) => { seen11[k] = seen11[k] || [0, 0]; seen11[k][v ? 0 : 1]++; };

  /* ── А. Числата: sdLineDelta / sdLineSwapQty / sdSwapRemainder / LinkState / LinkInfo / CloseSwapLineFate ── */
  const QV = [null, '', 0, 5, '7', 20, 50, 80464309, 'x'];
  QV.forEach(q => QV.forEach(r => {
    const l = { quantity: q, quantity_received: r };
    same11('sdLineDelta ' + JSON.stringify([q, r]), W.sdLineDelta(l), R.rzLineDelta(l));
  }));
  const REPS11 = [
    { id: 'q1', direction: 'interstore', store_name: 'Сливен', counterpart: WT },
    { id: 'q2', direction: 'interstore', store_name: 'Шумен', counterpart: WT },
    { id: 'q3', direction: 'interstore', store_name: 'Враца', counterpart: WH },
    { id: 'q4', direction: 'supplier', store_name: 'Шумен', counterpart: WT },
    { id: 'q5', direction: 'interstore', store_name: 'Шумен', counterpart: WT }
  ];
  const LN11 = [];
  const mk = (id, rid, o) => { const rp = REPS11.find(r => r.id === rid);
    LN11.push(Object.assign({ id, report_id: rid, store_name: rp.store_name, status: 'new', type: null, material_code: '123', quantity: 20,
      quantity_received: 0, difference_category: 'undelivered', warehouse_response: null, store_response: null, swap_id: null }, o)); };
  mk('e1', 'q1', { difference_category: 'excess', quantity: 10, quantity_received: 50 });             // излишък 40
  mk('e2', 'q1', { difference_category: 'excess', quantity: 0, quantity_received: 12.5, material_code: '000123' });
  mk('e3', 'q3', { difference_category: 'excess', quantity: 10, quantity_received: 30 });             // към Добрич
  mk('e4', 'q1', { difference_category: 'excess', quantity: null, quantity_received: 75, status: 'received' });
  mk('s1', 'q2', {});                                                                                  // липса 20
  mk('s2', 'q2', { quantity: 130, quantity_received: null, material_code: '000123' });
  mk('s3', 'q5', { material_code: '999' });                                                            // друг код
  mk('s4', 'q4', {});                                                                                  // доставчикова
  mk('s5', 'q1', {});                                                                                  // същият обект като e1
  mk('d1', 'q2', { difference_category: 'damaged', quantity: 4, quantity_received: 1 });
  mk('s6', 'q5', { quantity: 8, quantity_received: 2, swap_id: 'w-open' });                            // с отворена размяна
  mk('s7', 'q5', { quantity: 30, quantity_received: 0 });                                              // стара: двойката без swap_id
  const SW11 = [
    { id: 'w-c1', from_line_id: 'e1', to_line_id: 'zz', from_store: 'Сливен', to_store: 'Х', warehouse: WT, qty: 8, status: 'closed' },
    { id: 'w-c2', from_line_id: 'zz', to_line_id: 's2', from_store: 'Х', to_store: 'Шумен', warehouse: WT, qty: 120, status: 'closed' },
    { id: 'w-open', from_line_id: 'e2', to_line_id: 's6', from_store: 'Сливен', to_store: 'Шумен', warehouse: WT, qty: 6, status: 'received' },
    { id: 'w-old', from_line_id: 'e1', to_line_id: 's7', from_store: 'Сливен', to_store: 'Шумен', warehouse: WT, qty: 5, status: 'linked' },
    { id: 'w-l', from_line_id: 'e1', to_line_id: 's1', from_store: 'Сливен', to_store: 'Шумен', warehouse: WT, qty: 20, status: 'linked' },
    { id: 'w-s', from_line_id: 'e2', to_line_id: 's2', from_store: 'Сливен', to_store: 'Шумен', warehouse: WT, qty: 10, status: 'sent' },
    { id: 'w-r', from_line_id: 'e3', to_line_id: 'zz', from_store: 'Враца', to_store: 'Шумен', warehouse: WH, qty: 3.3, status: 'received' },
    { id: 'w-d', from_line_id: 'd1', to_line_id: 's1', from_store: 'Шумен', to_store: 'Шумен', warehouse: WT, qty: 1, status: 'closed' }
  ];
  W.diffReports = REPS11; W.sdData = LN11; W.sdSwaps = SW11;
  LN11.forEach(l => {
    same11('sdLineSwapQty ' + l.id, W.sdLineSwapQty(l), R.rzLineSwapQty(l, SW11));
    same11('sdSwapRemainder ' + l.id, W.sdSwapRemainder(l), R.rzSwapRemainder(l, SW11));
  });
  LN11.forEach(ex => LN11.forEach(sh => {
    const st = W.sdSwapLinkState(ex, sh);
    same11('sdSwapLinkState ' + ex.id + '→' + sh.id, st, R.rzSwapLinkState(ex, sh, SW11));
    saw('linkState', !!st);
    same11('sdSwapLinkInfo ' + ex.id + '→' + sh.id, W.sdSwapLinkInfo(ex, sh), R.rzSwapLinkInfo(ex, sh, SW11));
  }));
  SW11.forEach(s => {
    LN11.forEach(l => {
      const f = W.sdCloseSwapLineFate(s, l, l.id);
      same11('sdCloseSwapLineFate ' + s.id + ' ' + l.id, f, R.rzCloseSwapLineFate(s, l, l.id, SW11));
      saw('fate:' + f.fate, true);
    });
    ['e1', 'zz', 's6'].forEach(gid => same11('sdCloseSwapLineFate (незареден) ' + s.id + ' ' + gid, W.sdCloseSwapLineFate(s, null, gid), R.rzCloseSwapLineFate(s, null, gid, SW11)));
  });
  /* Текстът на „🏁 Приключи“ с остатък: етикетът на предишния отговор, HTML → текст, № на документа. */
  ['undelivered', 'excess', 'damaged', ''].forEach(cat => [null, 'sent', 'will_send', 'return', 'sent_sap', 'send_back', 'xx'].forEach(val =>
    REPS11.slice(0, 4).forEach(rp => {
      const l = { report_id: rp.id, difference_category: cat || null, warehouse_response: val };
      same11('sdWhResponseLabel ' + cat + '/' + val + '/' + rp.direction, W.sdWhResponseLabel(l, rp), R.rzWhResponseLabel(l, rp));
    })));
  ['', null, '📝 Пуснете', ' a  b ', '<b>x</b> y', 'a\n\tb'].forEach(v => same11('sdHtmlText ' + JSON.stringify(v), W.sdHtmlText(v), R.rzPlainText(v)));
  [null, {}, { return_order_number: ' 4500 ' }, { return_order_number: '' }].forEach(l => same11('sdSentBackDocText ' + JSON.stringify(l), W.sdSentBackDocText(l), R.rzSentBackDocText(l)));

  /* ── Б. Правата и бутоните на панела: sdIsSwapStoreSide, „mine“ в sdSwapPanel ── */
  const PANEL_SW = ['linked', 'sent', 'received', 'closed'].map(st => [WT, WH].map(wh => ({ id: 'p-' + st + '-' + wh.length, from_line_id: 'e1', to_line_id: 's1',
    from_store: 'Сливен', to_store: 'Шумен', warehouse: wh, qty: 1, status: st, kind: 'doc' }))).reduce((a, b) => a.concat(b), []);
  U11.forEach(u => {
    asUser11(u);
    PANEL_SW.forEach(s => {
      ['from', 'to'].forEach(side => {
        const br = B(W.sdIsSwapStoreSide(s, side));
        same11('sdIsSwapStoreSide ' + u.email + ' ' + s.id + ' ' + side, br, R.rzIsSwapStoreSide(u, s, side));
        saw('storeSide', br);
      });
      const mine = B(W.isLogisticsWarehouseUser() && s.warehouse === W.currentUser.store_name);
      same11('„mine“ (sdSwapPanel) ' + u.email + ' ' + s.id, mine, R.rzIsSwapWarehouse(u, s));
      saw('mine', mine);
      /* Самите бутони, по ЕДНА размяна на реда. */
      W.sdSwaps = [s];
      const html = W.sdSwapPanel(LN11.find(l => l.id === 's1'));
      same11('бутон ✖ Развържи ' + u.email + ' ' + s.id, /sdUnlinkSwap\(/.test(html), R.rzIsSwapWarehouse(u, s) && s.status === 'linked');
      same11('бутон 🏁 Приключи ' + u.email + ' ' + s.id, /sdCloseSwap\(/.test(html), R.rzIsSwapWarehouse(u, s) && s.status === 'received');
      same11('бутон Изпратено / Пуснато ' + u.email + ' ' + s.id, /openSwapSentModal\(/.test(html), R.rzIsSwapStoreSide(u, s, 'from') && s.status === 'linked');
      same11('бутон Прието ' + u.email + ' ' + s.id, /sdReceiveSwap\(/.test(html), R.rzIsSwapStoreSide(u, s, 'to') && s.status === 'sent');
      /* Пазачите вътре във функциите (директно извикване) — същото правило. */
      W.sdSwaps = [Object.assign({}, s)];
      saw('panelBtn', /sdUnlinkSwap\(|sdCloseSwap\(|openSwapSentModal\(|sdReceiveSwap\(/.test(html));
    });
  });
  W.sdSwaps = SW11;

  /* ── В. „🔗 Свържи“: бутоните на значката (sdSwapBadge) срещу rzSwapLinkCheck ──
     Складът вижда САМО бланките, чийто counterpart е той (зареждането,
     counterpart=eq.<склада>) — затова за всеки потребител браузърът получава
     само тях. Двойка (ex, sh) е „позволена“ на сървъра, ако rzSwapLinkCheck
     върне null; в браузъра — ако значката на някой от двата реда носи бутон
     data-ex=ex data-sh=sh. */
  U11.forEach(u => {
    asUser11(u);
    const vis = W.isLogisticsWarehouseUser() ? REPS11.filter(r => r.counterpart === u.store_name) : REPS11;
    W.diffReports = vis;
    W.sdData = LN11.filter(l => vis.some(r => r.id === l.report_id));
    const br = {};
    W.sdData.forEach(l => {
      const html = W.sdSwapBadge(l);
      const re = /data-ex="([^"]+)" data-sh="([^"]+)" onclick="openSwapLinkModal/g;
      let m; while ((m = re.exec(html))) br[m[1] + '→' + m[2]] = true;
    });
    LN11.forEach(ex => LN11.forEach(sh => {
      if (ex.id === sh.id) return;
      const repOf11 = l => REPS11.find(r => r.id === l.report_id) || null;
      const sv = R.rzSwapLinkCheck(u, ex, sh, repOf11(ex), repOf11(sh), SW11) === null;
      same11('🔗 Свържи ' + u.email + ' ' + ex.id + '→' + sh.id, !!br[ex.id + '→' + sh.id], sv);
      saw('link', sv);
    }));
  });
  W.diffReports = REPS11; W.sdData = LN11;

  ok('Р4: ' + n11 + ' проверки (числата, съдбата при приключване, текстът, правата и бутоните на панела, „🔗 Свържи“) — съвпадат',
    diffs.length === before11, diffs.slice(before11, before11 + 15).join('\n'));
  const need = ['linkState', 'storeSide', 'mine', 'panelBtn', 'link', 'fate:open', 'fate:close', 'fate:wait'];
  ok('Р4: матрицата покрива „да“ и „не“ (' + need.map(k => k + ' ' + (seen11[k] || [0, 0]).join('/')).join(', ') + ')',
    need.every(k => k.indexOf('fate:') === 0 ? !!seen11[k] : (seen11[k] && seen11[k][0] > 0 && seen11[k][1] > 0)), JSON.stringify(seen11));
  ok('Р4: и двата вида „🔗 Свържи“ са в матрицата — нов и повторен опит (стара размяна без swap_id)',
    R.rzSwapLinkState(LN11.find(l => l.id === 'e1'), LN11.find(l => l.id === 's7'), SW11) === 'retry' && R.rzSwapLinkState(LN11.find(l => l.id === 'e2'), LN11.find(l => l.id === 's1'), SW11) === null);
  ok('Р4: текстовете на браузъра = rules.js (количество / превоз / SAP)',
    /toast\('Въведете количество, по-голямо от 0'/.test(SD) && R.RZ_SWAP_QTY_MSG === 'Въведете количество, по-голямо от 0' &&
    /toast\('Изберете превоз — бус или камион'/.test(SD) && R.RZ_SWAP_MODE_MSG === 'Изберете превоз — бус или камион' &&
    /toast\('Въведете SAP номер на документа'/.test(SD) && R.RZ_SWAP_SAP_MSG === 'Въведете SAP номер на документа');
  ok('Р4: етикетите на отговора на склада в rules.js = SD_WH_BY_CAT / WH_RESPONSE_LABELS',
    JSON.stringify(R.RZ_WH_LABELS_BY_CAT) === JSON.stringify(W.SD_WH_BY_CAT) && JSON.stringify(R.RZ_WH_LABELS) === JSON.stringify(W.WH_RESPONSE_LABELS));
  ok('Р4: handler.ts — D25 rzSwapLinkCheck, D26 / D29 rzIsSwapWarehouse, D27 / D28 rzIsSwapStoreSide (от / към)',
    /case "swap_link": \{[\s\S]*?rzSwapLinkCheck\(u, ex, sh, repEx, repSh, swaps\)/.test(HANDLER) &&
    /case "swap_unlink": \{[\s\S]*?if \(!rzIsSwapWarehouse\(u, s\)\) throw forbidden/.test(HANDLER) &&
    /case "swap_close": \{[\s\S]*?if \(!rzIsSwapWarehouse\(u, s\)\) throw forbidden/.test(HANDLER) &&
    /case "swap_sent": \{[\s\S]*?if \(!rzIsSwapStoreSide\(u, s, "from"\)\) throw forbidden/.test(HANDLER) &&
    /case "swap_receive": \{[\s\S]*?if \(!rzIsSwapStoreSide\(u, s, "to"\)\) throw forbidden/.test(HANDLER));
}

report();
