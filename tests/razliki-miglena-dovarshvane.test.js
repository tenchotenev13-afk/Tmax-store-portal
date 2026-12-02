/* Разлики — довършване след писмата на Миглена Павлова (20.10–27.11),
   решения на Тенчо 01.12.2026 / 02.12.2026.

   1. Бланка към ДОСТАВЧИК с ред „🏷️ Грешен баркод“ → push + имейл до групата
      'razliki_barcode', същият формат като при междускладов (sdRouteItemText,
      „чете се като“). Редът НЕ се насочва: type null, бутоните за решение на
      Контролинга (Заприх. / Връщане / …) са на мястото си. Без грешен баркод
      → нито push, нито имейл. Паднал имейл → жълт toast, бланката стои.
   2. Без имейли в DIFF_CATEGORIES и във видимия текст на формата (всички
      посоки × всички категории). В низовете на файла извън коментарите
      остават САМО двете проверки за самоличност 'c.teneva@temax.bg'
      (sdCanEmail… / sdIsCveti — логика, не показване).
   3. Известията казват къде е редът (sdNotifyWhereText): доставчик →
      „Разлики → 📦 Разлики от доставчици“; междускладов към ЦО и
      „Предай на Контролинг“ → подтабът + „бърз филтър „🏢 Ход: ЦО““;
      грешен баркод (групата не вижда чипа, решение 02.12) и регионален →
      подтабът + надписа на реда. Нито едно „Отворете в портала: Разлики.“.
   4. „🧾 Премести в Сторна“: „подадена дд.мм.гггг“ (местна дата) и push-ът
      „Бланката от дд.мм.гггг …“ — без „T“ от timestamptz.

   Мутационна проверка (02.12.2026; чистият код — exit 0, 35/35 (без т.5 — добавена след мутациите); мутант върху
   stock-differences.js, файлът върнат от копие и сверен с cmp):
     М1   submitDiffReport без известието при доставчик            →  9 ❌
     М2   sdNotifyWhereText('supplier') → междускладовия подтаб     →  3 ❌
     М3а  „подадена“ в модала пак с fmtDate(created_at)             →  3 ❌
     М3б  „Бланката от“ в известието пак с fmtDate(created_at)      →  2 ❌
     М4   имейл обратно в DIFF_CATEGORIES (wrong_barcode)           →  2 ❌
   И петте — exit 1.

   Пускане:  node tests/razliki-miglena-dovarshvane.test.js .
*/
'use strict';
process.env.TZ = 'Europe/Sofia';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn, ticks, fire } = H;

const ROOT = process.argv[2] || path.join(__dirname, '..');
const STORE = { id: 'u-vr', email: 'vraca@temax.bg', display_name: 'Склад Враца', role: 'sklad', store_name: 'Враца', assigned_stores: [] };
const CVETI = { id: 'u-ct', email: 'c.teneva@temax.bg', display_name: 'Цветелина Тенева', role: 'admin', store_name: 'Централен офис', assigned_stores: [] };
const DBU = [
  { id: 'u-vs', email: 'v.shikova@temax.bg', display_name: 'Василка Шикова', store_name: 'Централен офис', notify_groups: ['co', 'razliki_barcode'], is_regional: false, assigned_stores: [], active: true },
  { id: 'u-mp', email: 'm.pavlova@temax.bg', display_name: 'Миглена Павлова', store_name: 'Централен офис', notify_groups: ['controlling', 'razliki_co'], is_regional: false, assigned_stores: [], active: true },
  { id: 'u-jj', email: 'j.jeliazkov@temax.bg', display_name: 'Жеко Желязков', store_name: 'Централен офис', notify_groups: ['razliki_barcode'], is_regional: false, assigned_stores: [], active: true },
  { id: 'u-old', email: 'old@temax.bg', display_name: 'Стар', store_name: 'Централен офис', notify_groups: ['razliki_barcode'], is_regional: false, assigned_stores: [], active: false },
  { id: 'u-vr', email: 'vraca@temax.bg', display_name: 'Склад Враца', store_name: 'Враца', notify_groups: [], is_regional: false, assigned_stores: [], active: true }
];
const settle = async (n) => { for (let i = 0; i < (n || 14); i++) await ticks(); };
const toasts = h => h.calls.toast.join(' | ');
const repPosts = h => h.calls.post.filter(p => p.table === 'differences_reports');
const linePosts = h => h.calls.post.filter(p => p.table === 'stock_differences')
  .map(p => Array.isArray(p.body) ? p.body : [p.body]).reduce((a, b) => a.concat(b), []);

function env(user, opts) {
  opts = opts || {};
  let h;
  const posted = t => (h ? h.calls.post : []).filter(p => p.table === t)
    .map((p, i) => (Array.isArray(p.body) ? p.body : [p.body]).map((b, j) => Object.assign({ id: t + '-' + i + '-' + j }, b)))
    .reduce((a, b) => a.concat(b), []);
  const fake = { push: [], mail: [], ipush: [] };
  h = boot({
    modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'],
    user, confirm: true,
    data: {
      differences_reports: () => (opts.reports || []).concat(posted('differences_reports').map((r, i) =>
        Object.assign({ created_at: '2026-12-01T08:0' + i + ':00Z' }, r))).reverse(),
      stock_differences: () => (opts.lines || []).concat(posted('stock_differences')),
      stock_returns: [], transport_orders: [], users: DBU, contacts: [], stores: [], stock_diff_swaps: [],
      product_catalog: [], storno_notes: [], storno_note_replies: [], audit_log: []
    }
  });
  h.w.pushToPeople = (names, title, msg) => { fake.push.push({ names, title, msg }); return Promise.resolve({ ok: true }); };
  h.w.sendEmail = (to, subject, html) => { fake.mail.push({ to, subject, html }); return Promise.resolve({ ok: !opts.mailFail }); };
  h.w.pushInterstoreDiff = (t, title, msg) => { fake.ipush.push({ t, title, msg }); return Promise.resolve({ ok: true }); };
  h.fake = fake;
  h.w.sdData = JSON.parse(JSON.stringify(opts.lines || []));
  h.w.diffReports = JSON.parse(JSON.stringify(opts.reports || []));
  h.w.transportOrders = []; h.w.sdSwaps = [];
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = '';
  h.w.sdDirTab = 'supplier'; h.w.sdShowDone = {};
  h.w.invalidateSuppliersCache && h.w.invalidateSuppliersCache();
  h.w.loadAllSuppliers = () => Promise.resolve(['ТЕСИ ООД', 'КАМ-04']);
  h.w.renderStockDiff();
  return h;
}

/* Формата с истински клик; категориите — по ред; „чете се като“ — по ред. */
async function openForm(h, direction) {
  realClick(h.w, btn(h.doc.getElementById('mod-stock-diff'), '📝 Подай бланка'));
  await settle();
  const dir = h.doc.getElementById('diff-direction');
  if (dir.value !== direction) { dir.value = direction; fire(h.w, dir, 'change'); }
  await settle();
}
async function submitSupplier(h, cats, reads) {
  await openForm(h, 'supplier');
  const cp = h.doc.getElementById('diff-counterpart');
  if (cp.options && cp.options.length > 1) cp.selectedIndex = 1; else cp.innerHTML = '<option>ТЕСИ ООД</option>';
  h.doc.getElementById('diff-docnum').value = '180486328';
  h.doc.getElementById('diff-order-num').value = '4100135756';
  for (let i = 1; i < cats.length; i++) realClick(h.w, btn(h.doc.getElementById('diff-submit-ov'), '+ Добави артикул'));
  const rows = h.doc.querySelectorAll('#diff-items .diff-item-row');
  cats.forEach((c, i) => {
    const r = rows[i];
    r.querySelector('.di-sap').value = '8779' + i;
    r.querySelector('.di-name').value = 'АРТ ' + c + i;
    r.querySelector('.di-qty').value = '3';
    const sel = r.querySelector('.di-cat'); sel.value = c; fire(h.w, sel, 'change');
    if (reads && reads[i] != null && r.querySelector('.di-reads')) r.querySelector('.di-reads').value = reads[i];
  });
  h.w.diffPendingPhotos.push({ url: 'https://x/stokova.pdf', name: 'stokova.pdf', kind: 'stokova' });
  h.w.diffPendingPhotos.push({ url: 'https://x/snimka.jpg', name: 'snimka.jpg' });
  realClick(h.w, btn(h.doc.getElementById('diff-submit-ov'), 'Подай бланка'));
  await settle(24);
}
const SUP_WHERE = 'Отворете: Разлики → 📦 Разлики от доставчици';
const IS_TAB = 'Отворете: Разлики → 🔄 Разлики от междускладови трансфери';

(async function run() {

  section('1. Доставчик + грешен баркод → известие до „razliki_barcode“');
  {
    const h = env(STORE);
    await submitSupplier(h, ['wrong_barcode', 'undelivered', 'wrong_barcode'], ['87798', null, '']);
    ok('бланката е подадена', repPosts(h).length === 1, toasts(h));
    ok('един имейл и един push (една група)', h.fake.mail.length === 1 && h.fake.push.length === 1, JSON.stringify(h.fake.mail.map(m => m.to)));
    const m = h.fake.mail[0] || { to: [], subject: '', html: '' };
    ok('имейл до активните в групата (Василка, Жеко), без razliki_co и без неактивния',
      JSON.stringify(m.to.slice().sort()) === JSON.stringify(['j.jeliazkov@temax.bg', 'v.shikova@temax.bg']), JSON.stringify(m.to));
    const p = h.fake.push[0] || { names: [], msg: '' };
    ok('push по display_name, заглавие „Разлики“', p.title === 'Разлики' && JSON.stringify(p.names.slice().sort()) === JSON.stringify(['Василка Шикова', 'Жеко Желязков']), JSON.stringify(p));
    ok('тема: „Разлики · Враца · 🏷️ Грешен баркод … (2 арт.)“', /^Разлики · Враца · 🏷️ Грешен баркод \/ етикет \/ описание \(2 арт\.\)$/.test(m.subject), m.subject);
    ok('редовете: код + име + количество; „чете се като 87798“ само при попълненото',
      m.html.indexOf('<li>87790 АРТ wrong_barcode0 — 3 бр. · чете се като 87798</li>') >= 0 && m.html.indexOf('<li>87792 АРТ wrong_barcode2 — 3 бр.</li>') >= 0, m.html);
    ok('недоставеният ред не е в писмото', m.html.indexOf('undelivered') < 0);
    ok('„Доставчик: ТЕСИ ООД“, не „Склад:“', /Доставчик: (ТЕСИ ООД|КАМ-04)/.test(m.html) && m.html.indexOf('Склад:') < 0, m.html);
    ok('имейлът казва посоката (доставчици) и че решението е на Контролинга',
      m.html.indexOf('<p>' + SUP_WHERE + '</p>') >= 0 && m.html.indexOf('Редът остава при Контролинга за решение.') >= 0 && m.html.indexOf('междускладови') < 0, m.html);
    ok('push-ът казва посоката и „чете се като“', p.msg.indexOf(SUP_WHERE) >= 0 && p.msg.indexOf('чете се като 87798') >= 0, p.msg);
    ok('редовете са записани с type null (не се насочват)', linePosts(h).length === 3 && linePosts(h).every(l => l.type == null), JSON.stringify(linePosts(h).map(l => l.type)));
    ok('без жълт toast', !/известието не тръгна/.test(toasts(h)), toasts(h));
    h.close();
  }
  {
    const h = env(STORE);
    await submitSupplier(h, ['undelivered', 'damaged']);
    ok('без грешен баркод → подадена, нула push / имейл', repPosts(h).length === 1 && h.fake.mail.length === 0 && h.fake.push.length === 0, toasts(h));
    h.close();
  }
  {
    const h = env(STORE, { mailFail: true });
    await submitSupplier(h, ['wrong_barcode']);
    ok('паднал имейл → бланката стои + жълт toast за групата',
      repPosts(h).length === 1 && h.calls.toast.some(t => t === 'Подадено, но известието не тръгна: група „Разлики — грешен баркод" — имейл'), toasts(h));
    h.close();
  }

  section('1б. Редът остава при Контролинга — бутоните за решение');
  {
    const R = { id: 'rep-b', direction: 'supplier', store_name: 'Враца', counterpart: 'ТЕСИ ООД', document_number: '180486328', doc_date: '2026-11-30',
      submitted_by: 'Склад Враца', general_comment: '', photos: [], reviewed: false, email_sent_at: null, created_at: '2026-11-30T10:00:00Z' };
    const L = { id: 'l-b', report_id: 'rep-b', store_name: 'Враца', supplier: 'ТЕСИ ООД', material_code: '87790', material_name: 'АРТ БАРКОД',
      quantity: 3, unit: 'бр', difference_category: 'wrong_barcode', reads_as_code: '87798', order_number: '4100135756', type: null, status: 'new',
      warehouse_response: null, store_response: null, attachments: [], created_at: '2026-11-30T10:00:00Z' };
    const h = env(CVETI, { reports: [R], lines: [L] });
    ok('sdLineRoute при доставчик → warehouse (не се насочва)', h.w.sdLineRoute(L, R) === 'warehouse');
    const card = h.doc.getElementById('diff-rep-rep-b');
    const btns = card ? Array.prototype.map.call(card.querySelectorAll('button[onclick^="resolveDiffLine"]'), b => b.getAttribute('onclick')) : [];
    ok('Контролингът има „Заприх.“ и „Връщане“ по реда', btns.some(s => /'writein'/.test(s)) && btns.some(s => /'return'/.test(s)), JSON.stringify(btns));
    ok('без надпис за насочване', !!card && !card.querySelector('.sd-route-label') && card.textContent.indexOf('Към ЦО') < 0, card && card.textContent.slice(0, 300));
    h.close();
  }

  section('2. Без имейли — данни, форма, файл');
  {
    const h = env(STORE);
    ok('DIFF_CATEGORIES: нито едно „@“', h.w.DIFF_CATEGORIES.every(c => c.every(x => String(x == null ? '' : x).indexOf('@') < 0)), JSON.stringify(h.w.DIFF_CATEGORIES.map(c => c[4])));
    await openForm(h, 'supplier');
    const bad = [];
    const seen = [];
    for (const d of ['supplier', 'interstore', 'wrong_receipt']) {
      const dir = h.doc.getElementById('diff-direction');
      dir.value = d; fire(h.w, dir, 'change'); await settle();
      const sel = h.doc.querySelector('#diff-items .diff-item-row .di-cat');
      const opts = Array.prototype.map.call(sel.options, o => o.value).filter(Boolean);
      for (const c of opts) {
        sel.value = c; fire(h.w, sel, 'change'); await settle(2);
        const all = h.doc.getElementById('diff-submit-ov').textContent;
        seen.push(d + ':' + c);
        if (all.indexOf('@temax.bg') >= 0) bad.push(d + ':' + c);
      }
    }
    ok('формата: всички посоки × категории (' + seen.length + ') — без „@temax.bg“', seen.length >= 10 && bad.length === 0, bad.join(', '));
    {
      const dir = h.doc.getElementById('diff-direction');
      dir.value = 'supplier'; fire(h.w, dir, 'change'); await settle();
      const sel = h.doc.querySelector('#diff-items .diff-item-row .di-cat');
      sel.value = 'wrong_barcode'; fire(h.w, sel, 'change');
      const t = h.doc.querySelector('#diff-items .diff-item-row .di-hint').textContent;
      ok('подсказка доставчик × грешен баркод: групата + „решението по реда е на Контролинга“',
        t.indexOf('➡️ Известие отива автоматично до ЦО (група „Разлики — грешен баркод“); решението по реда е на Контролинга') >= 0 && t.indexOf('Нужен доп. имейл') < 0, t);
      sel.value = 'damaged'; fire(h.w, sel, 'change');
      ok('доставчик × увредена: без подсказка за известие', h.doc.querySelector('#diff-items .diff-item-row .di-hint').textContent.indexOf('Известие') < 0);
    }
    h.close();

    const src = fs.readFileSync(path.join(ROOT, 'stock-differences.js'), 'utf8');
    const noComments = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const lits = (noComments.match(/'[^'\n]*@temax\.bg[^'\n]*'|"[^"\n]*@temax\.bg[^"\n]*"/g) || []);
    ok('низовете на файла: само двете проверки за самоличност c.teneva', lits.length === 2 && lits.every(s => s === "'c.teneva@temax.bg'"), JSON.stringify(lits));
    ok('нито едно „Отворете в портала: Разлики.“ без посока', src.indexOf('Отворете в портала: Разлики.') < 0);
  }

  section('3. Посоката в известията');
  {
    const h = env(STORE);
    const w = h.w;
    ok('доставчик', w.sdNotifyWhereText('supplier') === SUP_WHERE, w.sdNotifyWhereText('supplier'));
    ok('към ЦО → чипът „🏢 Ход: ЦО“', w.sdNotifyWhereText('co') === IS_TAB + ' → бърз филтър „🏢 Ход: ЦО“', w.sdNotifyWhereText('co'));
    ok('грешен баркод (междускладов) → подтаб + надписа, без чипа',
      w.sdNotifyWhereText('co_barcode') === IS_TAB + ' (редът е с надпис „➡️ Към ЦО — не касае склада“)', w.sdNotifyWhereText('co_barcode'));
    ok('регионален → подтаб + надписа', w.sdNotifyWhereText('regional') === IS_TAB + ' (редът е с надпис „➡️ При регионалния — увредена стока“)', w.sdNotifyWhereText('regional'));
    /* „Предай на Контролинг“ (sdToCONotify) — до 'razliki_co'. */
    const rep = { id: 'r-i', direction: 'interstore', store_name: 'Враца', counterpart: 'Логистичен склад Търговище' };
    const ln = { id: 'l-i', material_code: '111', material_name: 'ЩУЦЕР', quantity: 2, unit: 'бр', to_co_by: 'Склад Търговище', difference_category: 'undelivered' };
    await w.sdToCONotify(ln, rep, 'няма наличност'); await settle();
    const m = h.fake.mail[0] || { html: '' }, p = h.fake.push[0] || { msg: '' };
    ok('„Предай на Контролинг“: имейл с подтаба и чипа', m.html.indexOf('<p>' + IS_TAB + ' → бърз филтър „🏢 Ход: ЦО“</p>') >= 0 && m.html.indexOf('Отворете в портала') < 0, m.html);
    ok('„Предай на Контролинг“: push с посоката', p.msg.indexOf(IS_TAB + ' → бърз филтър „🏢 Ход: ЦО“') >= 0, p.msg);
    h.close();
  }

  section('4. „🧾 Премести в Сторна“ — датата');
  {
    const R = { id: 'rep-m', direction: 'supplier', store_name: 'Враца', counterpart: 'ТЕСИ ООД', document_number: '180486328', doc_date: '2026-11-25',
      submitted_by: 'Склад Враца', general_comment: '', photos: [], reviewed: false, email_sent_at: null, created_at: '2026-11-26T13:40:00+00:00' };
    /* 23:30 UTC на 30.11 = 01:30 на 01.12 по София — местната дата, не UTC. */
    const R2 = Object.assign({}, R, { id: 'rep-n', created_at: '2026-11-30T23:30:00+00:00' });
    const L = id => ({ id: 'l-' + id, report_id: id, store_name: 'Враца', supplier: 'ТЕСИ ООД', material_code: '111', material_name: 'ЛАЙСНА',
      quantity: 3, quantity_received: 5, quantity_supplier_doc: 3, difference_category: 'excess', order_number: null, type: null, status: 'new',
      attachments: [], warehouse_response: null, store_response: null, created_at: R.created_at });
    const h = env(CVETI, { reports: [R, R2], lines: [L('rep-m'), L('rep-n')] });
    h.w.openSDMoveModal('rep-m'); await settle();
    const ov = h.doc.getElementById('sdm-ov');
    const head = ov ? ov.textContent : '';
    ok('модалът: „подадена 26.11.2026“', head.indexOf('подадена 26.11.2026') >= 0, head.slice(0, 200));
    ok('модалът: без „T“ / „+00:00“ в датата', !/подадена [^·]*T/.test(head) && head.indexOf('+00:00') < 0, head.slice(0, 200));
    h.doc.querySelectorAll('#sdm-ov .sdm-cat').forEach(s => { s.value = 'billed_not_received'; });
    h.doc.getElementById('sdm-order').value = '4100135756';
    realClick(h.w, btn(ov, '🧾 Премести')); await settle(20);
    const ip = h.fake.ipush[0] || { msg: '' };
    ok('известието за преместване: „Бланката от 26.11.2026 (ТЕСИ ООД)“', ip.msg.indexOf('Бланката от 26.11.2026 (ТЕСИ ООД)') === 0, ip.msg || toasts(h));
    ok('известието: без „T“ в датата', !/от \d+T/.test(ip.msg) && ip.msg.indexOf('+00:00') < 0, ip.msg);
    h.w.openSDMoveModal('rep-n'); await settle();
    const t2 = (h.doc.getElementById('sdm-ov') || { textContent: '' }).textContent;
    ok('след полунощ по София → местната дата 01.12.2026', t2.indexOf('подадена 01.12.2026') >= 0, t2.slice(0, 200));
    ok('sdFmtDateLocal: празно → „—“', h.w.sdFmtDateLocal(null) === '—' && h.w.sdFmtDateLocal('') === '—');
    h.close();
  }

  section('5. „Кой какво получава“ (admin.js) знае и за доставчика');
  {
    const h = boot({ modules: ['admin.js'], user: CVETI, data: { users: [] } });
    const row = h.w.WHO_BROWSER_MAILS.find(m => m.sites.indexOf('stock-differences.js:sdRouteNotify') >= 0) || { mail: '', on: '' };
    ok('редът за sdRouteNotify споменава бланката към доставчик с грешен баркод',
      /доставчик с грешен баркод/.test(row.on) && /грешен баркод от доставчик/.test(row.mail), JSON.stringify(row));
    h.close();
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
