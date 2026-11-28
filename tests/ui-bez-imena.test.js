/* Разлики и За връщане — без истински имена в надписите (решение на Тенчо 28.11.2026).

   Надписите, които потребителят вижда, казваха „Цвети" / „Цветелина" (Контролинга).
   Снимките за инструкциите отиват в публичен bucket, а надписът остарява със
   смяната на човека — затова на екрана стои „Контролинга" (след предлог), „Контролингът"
   (подлог, поправка на Тенчо 28.11) или „(Контролинг)" в заглавие на колона.
   Смисълът и правата не са пипани; коментарите в кода — също.

   1. Статично: низовете в stock-differences.js и stock-returns.js (без
      коментарите) не съдържат „Цвети" / „Цветелина".
   2. Живо: рисуват се основните изгледи за admin, обект и склад — редове,
      бланки (доставчик и междускладова), ✏️ модалът, формата за подаване,
      „За връщане" (по разлики и по рекламации, и модалът) — и се събират
      видимият текст, title, placeholder и toast-овете. Нито едно „Цвет[еи]".
   3. Обратната страна — иначе „нула попадения" не доказва нищо: новите
      надписи („…от Контролинга", „(Контролинг)", „Попълва се от
      Контролинга" и т.н.) реално излизат на екрана в същите изгледи.

   Потребителите във fixtures са с неутрални имена — иначе името в шапката
   би дало фалшиво попадение (не е надпис на портала).

   Мутационна проверка (28.11.2026; мутант върху копие, файлът върнат и сверен
   с cmp; чистият код: exit 0, 28/28):
     М1  stock-differences.js: „Липсите се изписват от Контролинга"
         → „… от Цветелина" (3 места)                               → 5 ❌
     М2  stock-returns.js: title „Попълва се от Контролинга"
         → „Попълва се от Цвети"                                    → 4 ❌
     М3  stock-differences.js: th „Коментар (Контролинг)"
         → „Коментар (Цвети)"                                       → 4 ❌
     М4  името само в блоков коментар („Цветелина") — не бива да пада → 0 ❌
   М1–М3 — exit 1, всеки хванат и от статичната, и от живата проверка;
   М4 — exit 0 (коментарите не се броят).

   Пускане:  node tests/ui-bez-imena.test.js .
*/
'use strict';

const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks } = H;

const ROOT = process.argv[2] || '.';
const NAME_RE = /Цвет[еи]/;
const clone = x => JSON.parse(JSON.stringify(x));
const settle = async () => { for (let i = 0; i < 8; i++) await ticks(); };

/* ── Низовете на JS файл без коментарите (ES5: ', ", `, регекс литерали) ── */
function jsStrings(src) {
  const out = []; let i = 0, line = 1, prev = '';
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '\n') { line++; i++; continue; }
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') {
      const e = src.indexOf('*/', i + 2);
      for (let k = i; k < e; k++) if (src[k] === '\n') line++;
      i = e + 2; continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c, start = line; let s = ''; i++;
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') { s += src[i] + src[i + 1]; i += 2; continue; }
        if (src[i] === '\n') line++;
        s += src[i]; i++;
      }
      i++; out.push({ line: start, s: s }); prev = 'x'; continue;
    }
    if (c === '/' && /^$|[(,=:\[!&|?{};+\-*%<>~^]/.test(prev)) { /* регекс литерал */
      i++; let cls = false;
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '[') cls = true;
        else if (src[i] === ']') cls = false;
        else if ((src[i] === '/' && !cls) || src[i] === '\n') break;
        i++;
      }
      i++; prev = 'x'; continue;
    }
    if (!/\s/.test(c)) prev = /[A-Za-z0-9_$)\]]/.test(c) ? 'x' : c;
    i++;
  }
  return out;
}

/* ── Fixtures ─────────────────────────────────────────────────────────────── */
const WH = 'Логистичен склад Търговище';
const ADMIN = { email: 'kontroling@example.test', display_name: 'Контрольор ЦО', role: 'admin', store_name: 'Централен офис', assigned_stores: [] };
const STORE = { email: 'petrich@temax.bg', display_name: 'Управител Петрич', role: 'manager', store_name: 'Петрич', assigned_stores: [] };
const WAREHOUSE = { email: 'sklad.tg@temax.bg', display_name: 'Склад Търговище', role: 'sklad', store_name: WH, assigned_stores: [] };

function rep(o) {
  return Object.assign({
    id: 'rep-s', direction: 'supplier', store_name: 'Петрич', counterpart: 'ТЕСИ ООД',
    document_number: '4600', doc_date: '2026-09-10', submitted_by: 'Управител',
    general_comment: '', photos: [], reviewed: false, created_at: '2026-09-10T09:00:00.000Z'
  }, o);
}
function line(o) {
  return Object.assign({
    id: 'l', report_id: null, store_name: 'Петрич', supplier: 'ТЕСИ ООД',
    material_code: '000123', material_name: 'ЩУЦЕР', quantity: 2, quantity_received: 0,
    quantity_supplier_doc: 2, order_number: null, return_order_number: null, confirmed_date: null,
    comment: null, resolution_comment: null, attachments: [], credit_note_issued: false,
    difference_category: 'undelivered', unit: 'бр.', status: 'pending', type: null,
    resolved_by: null, resolved_at: null, completed_by: null, completed_at: null,
    store_corrected_at: null, warehouse_response: null, warehouse_comment: null,
    store_response: null, store_response_by: null, store_response_at: null,
    store_response_comment: null, swap_id: null, created_at: '2026-09-10T09:00:00.000Z'
  }, o);
}
const REPORTS = [rep(), rep({ id: 'rep-i', direction: 'interstore', counterpart: WH })];
const LINES = [
  line({ id: 'm-p', type: 'missing' }),
  line({ id: 'w-p', type: 'writein' }),
  line({ id: 'r-p', type: 'return' }),
  line({ id: 'n-t' }),
  line({ id: 'c-d', type: 'writein', status: 'completed', completed_by: 'Контрольор ЦО', completed_at: '2026-09-25T10:00:00.000Z' }),
  line({ id: 's-1', report_id: 'rep-s' }),
  line({ id: 'i-1', report_id: 'rep-i', supplier: null })
];
function sr(o) {
  return Object.assign({
    id: 'sr', source: 'diff', store_name: 'Петрич', supplier: 'ТЕСИ ООД', material_code: '000123',
    material_name: 'ЩУЦЕР', quantity: 1, status: 'pending', comment: null, controller_comment: null,
    store_comment: null, attachments: [], created_by: 'Управител', created_at: '2026-09-10T09:00:00.000Z'
  }, o);
}
const SRS = [sr({ id: 'sr-d' }), sr({ id: 'sr-c', source: 'complaint', status: 'completed' })];

function env(user) {
  const h = boot({
    modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'],
    user: user, confirm: true,
    data: {
      stock_differences: LINES, differences_reports: REPORTS, stock_diff_swaps: [],
      stock_returns: SRS, transport_orders: [], users: [{ store_name: 'Петрич' }],
      stores: [{ name: 'Петрич' }], contacts: [{ name: 'ТЕСИ ООД' }]
    }
  });
  h.w.sdData = clone(LINES);
  h.w.diffReports = clone(REPORTS);
  h.w.sdSwaps = []; h.w.transportOrders = [];
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all';
  h.w.sdStoreFilter = ''; h.w.sdSearch = ''; h.w.sdShowDone = {};
  h.w.sdStoreSubmitters = { store: 'Петрич', names: { 'Управител': 1 } };
  h.w.loadAllSuppliers = () => Promise.resolve(['ТЕСИ ООД']);
  h.w.invalidateStoreCaches(); h.w.invalidateSuppliersCache();
  return h;
}

/* Видимото: текст + title + placeholder на целия документ. */
function visible(h) {
  const doc = h.doc, parts = [doc.body.textContent];
  Array.prototype.forEach.call(doc.querySelectorAll('[title],[placeholder]'), el => {
    if (el.getAttribute('title')) parts.push(el.getAttribute('title'));
    if (el.getAttribute('placeholder')) parts.push(el.getAttribute('placeholder'));
  });
  return parts.join('\n');
}
function nameHits(text) {
  return text.split('\n').filter(s => NAME_RE.test(s)).map(s => s.trim().slice(0, 160));
}
const tryRun = fn => { try { return fn(); } catch (e) { return 'ГРЕШКА: ' + e.message; } };

/* Обхожда изгледите за един потребител; връща всичко видяно + toast-овете. */
async function sweep(user) {
  const h = env(user);
  const seen = [];
  const snap = () => seen.push(visible(h));
  const w = h.w;

  ['rows', 'reports'].forEach(view => ['supplier', 'interstore'].forEach(dir => {
    w.sdView = view; w.sdDirTab = dir; tryRun(() => w.renderStockDiff()); snap();
  }));
  w.sdView = 'rows'; w.sdDirTab = 'supplier';
  for (const id of ['m-p', 'w-p', 'n-t', 'c-d']) {
    tryRun(() => w.openSDModal(id)); await settle(); snap();
    tryRun(() => w.closeSDModal()); await settle();
  }
  tryRun(() => w.openDiffSubmitModal()); await settle(); snap();
  tryRun(() => w.closeModal && w.closeModal());

  /* Защитени действия — само toast за непозволените. */
  tryRun(() => w.sdAddMissingReturn('m-p')); await settle();
  tryRun(() => w.sdToggleCreditNote('m-p')); await settle();
  tryRun(() => w.openSDMoveModal('rep-s')); await settle(); snap();
  tryRun(() => w.openDiffEmailModal('rep-s')); await settle(); snap();

  for (const t of ['diff', 'complaint']) {
    w.srTab = t; w.srEditId = null;
    tryRun(() => w.renderStockReturns()); await settle(); snap();
  }
  w.srTab = 'complaint'; w.srData = clone(SRS);
  tryRun(() => w.openSRModal('sr-c')); await settle(); snap();

  const toasts = h.calls.toast.map(String);
  h.close();
  return { text: seen.join('\n'), toasts: toasts };
}

(async function run() {

  section('1. Низовете в двата файла (без коментарите) — без „Цвети"/„Цветелина"');
  for (const f of ['stock-differences.js', 'stock-returns.js']) {
    const strs = jsStrings(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    ok(f + ': низовете са извлечени (>500)', strs.length > 500, String(strs.length));
    const bad = strs.filter(t => NAME_RE.test(t.s)).map(t => f + ':' + t.line + ' ' + t.s.slice(0, 100));
    ok(f + ': нула низа с име', bad.length === 0, bad.join(' | '));
  }
  {
    /* Скенерът пропуска коментарите, но вижда низ — иначе „нула" е тавтология. */
    const t = jsStrings("/* Цветелина */ // Цвети\nvar a = 'Цвети/admin', b = /x\\/y/g, c = \"Цветелина\";");
    ok('скенер: коментарите не се броят, низовете — да',
      t.filter(x => NAME_RE.test(x.s)).length === 2, JSON.stringify(t));
  }

  const runs = {};
  for (const [label, user] of [['admin', ADMIN], ['обект', STORE], ['склад', WAREHOUSE]]) {
    runs[label] = await sweep(user);
  }

  section('2. Видимото на екрана и toast-овете — без име');
  for (const label of Object.keys(runs)) {
    const r = runs[label];
    ok(label + ': изгледите са нарисувани (текст > 2000 знака)', r.text.length > 2000, String(r.text.length));
    ok(label + ': нищо „Цвет[еи]" в текст / title / placeholder', nameHits(r.text).length === 0, nameHits(r.text).join(' | '));
    const bt = r.toasts.filter(t => NAME_RE.test(t));
    ok(label + ': нищо „Цвет[еи]" в toast-овете', bt.length === 0, bt.join(' | '));
  }

  section('3. Новите надписи реално излизат');
  const S = runs['обект'], A = runs['admin'];
  const has = (r, s) => r.text.indexOf(s) >= 0;
  const toastHas = (r, s) => r.toasts.some(t => t.indexOf(s) >= 0);
  ok('обект ✏️ „Липса": „Липсите се изписват от Контролинга."', has(S, 'Липсите се изписват от Контролинга.'));
  ok('обект ✏️ решен ред: „Контролингът вече е взел решение"', has(S, 'Контролингът вече е взел решение'));
  ok('обект ✏️ без тип: „⏳ Още не е решено от Контролинга"', has(S, '⏳ Още не е решено от Контролинга'));
  ok('обект ✏️ приключен: „…само от Контролинга/admin."', has(S, 'статусът се сменя само от Контролинга/admin.'));
  ok('✏️: етикет „Коментар на Контролинга"', has(S, 'Коментар на Контролинга') || has(A, 'Коментар на Контролинга'));
  ok('admin бланка към доставчик: „Коментар (Контролинг)" и „Решение (Контролинг)"',
    has(A, 'Коментар (Контролинг)') && has(A, 'Решение (Контролинг)'));
  ok('обект toast: „Само Контролингът/admin добавят в „За връщане""', toastHas(S, 'Само Контролингът/admin добавят'), S.toasts.join(' | '));
  ok('обект toast: „Липсите се изписват от Контролинга"', toastHas(S, 'Липсите се изписват от Контролинга'), S.toasts.join(' | '));
  ok('обект toast: „Посоката на бланка се сменя само от Контролинга/admin"', toastHas(S, 'Посоката на бланка се сменя само от Контролинга/admin'), S.toasts.join(' | '));
  ok('обект toast: „Само Контролингът/admin може да изпраща имейли"', toastHas(S, 'Само Контролингът/admin може да изпраща'), S.toasts.join(' | '));
  {
    const h = env(STORE);
    ok('sdSubmitToastText (доставчик): „Контролингът ще я прегледа."',
      h.w.sdSubmitToastText('supplier', 'ТЕСИ ООД', []) === '✅ Бланката е подадена! Контролингът ще я прегледа.');
    h.close();
  }
  ok('За връщане по разлики: „когато Контролингът маркира"', has(S, 'когато Контролингът маркира'));
  ok('За връщане ✏️ (обект, рекламация): title „Попълва се от Контролинга"', has(S, 'Попълва се от Контролинга'));
  ok('За връщане ✏️ (обект, приключен): „приключен от Контролинга"', has(S, '🏁 Записът е приключен от Контролинга'));

  report();
})().catch(e => { console.error(e); process.exit(1); });
