/* Разлики — бутонът „🟫 Палет“ в заглавката (Петрич, 16.12.2026; сесия
   razliki-buton-palet, решения на Тенчо 23.12.2026).

   1. Бутонът — вляво от „📝 Подай бланка“, при същото условие, във всички
      подтабове; складът и ЦО само за преглед нямат нито единия.
   2. Клик → СЪЩАТА форма: Доставчик, един ред „🟫 Входяща за палет“, фокус
      върху „Палет на“. Списъкът с палети се ИЗЧАКВА (при първо отваряне още го
      няма); паднал → SD_PALLET_FAIL_MSG.
   3. „Палет на“ попълва и доставчика (поле supplier в настройката); ръчно
      избран не се презаписва; без supplier / извън списъка → не попълва.
   4. Подаване → razliki-api с обикновен ред pallet_inbound.
   5. „📝 Подай бланка“ — без промяна, и при ръчно избрана категория за палет.

   Мутационна проверка (23.12.2026; мутант върху stock-differences.js, файлът
   върнат и сверен; чистият код: exit 0, 58/58) — 14/14 убити:
     М1  бутонът без prefill                          → 7 ❌
     М2  грешен вид на реда                           → 8 ❌
     М3  бутонът скрит при „Междускладови“            → 1 ❌
     М4  без изчакване на списъка с палети            → 8 ❌
     М5  доставчикът не следва палета                 → 11 ❌
     М6  доставчик на друг палет                      → 11 ❌
     М7  ръчно избран доставчик се презаписва         → 2 ❌
     М8  попълва и в обикновената бланка              → 1 ❌
     М9  палет без supplier — остава старият          → 3 ❌
     М10 доставчиците дошли след избора               → 1 ❌
     М11 махнат ред / М13 сменен вид не обновява      → по 1 ❌
     М12 без фокус                                    → 1 ❌
     М14 бутонът без canSubmitDiff                    → 2 ❌

   Пускане:  node tests/razliki-buton-palet.test.js .
*/
process.env.TZ = 'Europe/Sofia';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn, ticks, fire } = H;

const STORE = { email: 'petrich@temax.bg', display_name: 'Управител Петрич', role: 'manager', store_name: 'Петрич' };
const ADMIN = { email: 'admin@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const SKLAD = { email: 'sklad@temax.bg', display_name: 'Склад', role: 'logistics', store_name: 'Логистичен склад Търговище' };
const FAIL_MSG = 'Списъкът с палети не се зареди — опитайте пак';
const SUPPLIERS = ['БОРО ТЕРАКОЛ', 'ДРУГ ДОСТАВЧИК ООД', 'ИНТЕР КЕРАМИК ТРЕЙДИНГ ООД', 'ОРГАХИМ', 'СЕН ГОБЕН БЪЛГАРИЯ ЕООД'];
const PALLETS = [
  { label: 'Оргахим', code: '41247', name: 'ПАЛЕТ ОРГАХИМ', supplier: 'ОРГАХИМ' },
  { label: 'Интер Керамик Трейдинг', code: '66740', name: 'СКАРА ДЪРВЕНА ИНТЕР КЕРАМИК', supplier: 'ИНТЕР КЕРАМИК ТРЕЙДИНГ ООД' },
  { label: 'Боро Теракол', code: '92373', name: 'ПАЛЕ БОРО 120Х80СМ', supplier: 'БОРО ТЕРАКОЛ' },
  { label: 'Сен-Гобен (Вебер)', code: '73869', name: 'ПАЛЕТ WEBER 120X80СМ', supplier: 'СЕН ГОБЕН БЪЛГАРИЯ ЕООД' }
];
const NO_SUP = PALLETS.map(p => ({ label: p.label, code: p.code, name: p.name }));

const settle = async () => { for (let i = 0; i < 8; i++) await ticks(); };
function env(o) {
  o = o || {};
  const h = boot({
    modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'],
    user: o.user || STORE, confirm: true, fail: o.fail,
    data: {
      stock_differences: [], stock_returns: [], product_catalog: [], suppliers: [], transport_orders: [],
      stock_diff_swaps: [], users: [], contacts: SUPPLIERS.map(n => ({ name: n })), differences_reports: [],
      storno_notes: [], storno_note_replies: [], problem_articles: [],
      app_settings: url => [{ key: 'diff_pallet_suppliers', value: JSON.stringify(o.pallets || PALLETS) }]
        .filter(r => decodeURIComponent(url).indexOf('key=eq.' + r.key) >= 0)
    }
  });
  h.w.sdData = []; h.w.diffReports = [];
  h.w.renderStockDiff();
  return h;
}
const $ = (h, id) => h.doc.getElementById(id);
const rows = h => h.doc.querySelectorAll('#diff-items .diff-item-row');
const toasts = h => h.calls.toast.join(' | ');
const cp = h => $(h, 'diff-counterpart');
const palBtns = h => Array.prototype.filter.call(h.doc.querySelectorAll('button'), b => b.textContent.trim() === '🟫 Палет');
async function openPallet(h) { realClick(h.w, $(h, 'sd-pallet-btn')); await settle(); }
async function set(h, el, v) { el.value = v; fire(h.w, el, 'change'); await settle(); }
const pick = (h, row, code) => set(h, row.querySelector('.di-pallet'), code);
async function addStokova(h) {
  const i = $(h, 'diff-stokova-file');
  Object.defineProperty(i, 'files', { value: [new h.w.File([new h.w.Uint8Array([1, 2, 3])], 'стокова.pdf', { type: 'application/pdf' })], configurable: true });
  fire(h.w, i, 'change'); await settle();
}
async function submit(h) { realClick(h.w, btn($(h, 'diff-submit-ov'), 'Подай бланка')); await settle(); }
const posts = (h, t) => h.calls.post.filter(p => p.table === t);

(async function run() {

  section('1. Бутонът — място, условие, подтабове');
  {
    const h = env();
    const b = $(h, 'sd-pallet-btn');
    ok('един <button> „🟫 Палет“', palBtns(h).length === 1 && palBtns(h)[0] === b);
    ok('непосредствено вляво от „📝 Подай бланка“', !!b && b.nextElementSibling === $(h, 'sd-submit-btn'));
    const tabs = Array.prototype.map.call(h.doc.querySelectorAll('button[data-dir]'), t => t.getAttribute('data-dir'));
    ok('има подтабове доставчик, междускладов, сторна', ['supplier', 'interstore', 'wrong_receipt'].every(t => tabs.indexOf(t) >= 0), tabs.join(','));
    for (const t of tabs) {
      realClick(h.w, h.doc.querySelector('button[data-dir="' + t + '"]')); await settle();
      ok('подтаб ' + t + ' е избран и бутонът е там', h.w.sdDirTab === t && palBtns(h).length === 1);
    }
    realClick(h.w, h.doc.querySelector('button[data-dir="interstore"]')); await settle();
    await openPallet(h);
    ok('от „Междускладови“ пак отваря Доставчик', $(h, 'diff-direction').value === 'supplier');
    h.close();
    for (const [nm, user, has] of [['админ', ADMIN, true], ['логистичен склад', SKLAD, false]]) {
      const x = env({ user });
      ok(nm + ': „🟫 Палет“ ' + (has ? 'има' : 'няма'), palBtns(x).length === (has ? 1 : 0));
      ok(nm + ': същото като „📝 Подай бланка“', !!$(x, 'sd-submit-btn') === has);
      x.close();
    }
    const v = env();
    v.w.sdIsCOViewer = () => true; v.w.renderStockDiff();
    ok('ЦО само за преглед: няма нито единия', palBtns(v).length === 0 && !$(v, 'sd-submit-btn'));
    v.close();
  }

  section('2. Клик → формата, настроена за палет; списъкът се изчаква');
  {
    const h = env();
    ok('преди клика списъкът с палети не е прочетен', h.w.sdPalletList === null);
    await openPallet(h);
    ok('формата е отворена', !!$(h, 'diff-submit-ov') && $(h, 'diff-submit-ov').classList.contains('open'));
    ok('посока — Доставчик', $(h, 'diff-direction').value === 'supplier');
    ok('един ред', rows(h).length === 1);
    const r = rows(h)[0], ps = r.querySelector('.di-pallet');
    ok('видът е pallet_inbound', r.querySelector('.di-cat').value === 'pallet_inbound', r.querySelector('.di-cat').value);
    ok('„Палет на“ с 4 палета', !!ps && ps.options.length === 5);
    ok('фокусът е върху „Палет на“', !!ps && h.doc.activeElement === ps);
    ok('без грешка', h.calls.toast.length === 0, toasts(h));
    ok('„По входяща доставка“ = 0, заключено', r.querySelector('.di-qty').value === '0' && r.querySelector('.di-qty').readOnly);
    ok('доставчикът още е празен', cp(h).value === '');
    if (ps) await pick(h, r, '41247');
    ok('изборът попълва кода и името', r.querySelector('.di-sap').value === '41247' && r.querySelector('.di-name').value === 'ПАЛЕТ ОРГАХИМ');
    h.w.addDiffItemRow();
    ok('може да се добави обикновен ред', rows(h).length === 2 && rows(h)[1].querySelector('.di-cat').value === '');
    await set(h, r.querySelector('.di-cat'), 'excess');
    ok('видът може да се смени, полетата се отключват', !r.querySelector('.di-pallet') && !r.querySelector('.di-sap').readOnly);
    h.close();

    /* Бавно четене: редът се настройва чак когато списъкът дойде. */
    const s = env();
    let release; const real = s.w.sbGetOk;
    s.w.sbGetOk = function (t, q) {
      if (String(q).indexOf('diff_pallet_suppliers') < 0) return real.apply(this, arguments);
      const self = this, a = arguments;
      return new Promise(res => { release = () => res(real.apply(self, a)); });
    };
    await openPallet(s);
    ok('докато се чете: без „Палет на“ и без грешка', !rows(s)[0].querySelector('.di-pallet') && s.calls.toast.length === 0, toasts(s));
    $(s, 'diff-order-num').focus();
    release(); await settle();
    ok('дойде → „Палет на“ се появява', !!rows(s)[0].querySelector('.di-pallet'));
    ok('фокусът не се краде от започнато поле', s.doc.activeElement === $(s, 'diff-order-num'));
    s.close();

    for (const [nm, o] of [['паднало четене', { fail: { GET: /app_settings/ } }], ['празен списък', { pallets: [] }]]) {
      const f = env(o);
      await openPallet(f);
      ok(nm + ': точно SD_PALLET_FAIL_MSG', f.calls.toast.indexOf(FAIL_MSG) >= 0, toasts(f));
      ok(nm + ': бутонът и формата са там, без празен списък', palBtns(f).length === 1 && !!$(f, 'diff-submit-ov') && !rows(f)[0].querySelector('.di-pallet'));
      f.close();
    }
  }

  section('3. „Палет на“ → доставчикът в заглавката');
  {
    const h = env();
    await openPallet(h);
    const r = rows(h)[0];
    for (const p of PALLETS) {
      await pick(h, r, p.code);
      ok(p.label + ' → ' + p.supplier, cp(h).value === p.supplier && r.querySelector('.di-sap').value === p.code, cp(h).value);
    }
    await pick(h, r, '');
    ok('без палет → автоматично попълненият се изчиства', cp(h).value === '');
    await pick(h, r, '41247');
    await set(h, cp(h), 'ДРУГ ДОСТАВЧИК ООД');
    await pick(h, r, '92373');
    ok('ръчно избран СЛЕД автоматичния не се презаписва', cp(h).value === 'ДРУГ ДОСТАВЧИК ООД', cp(h).value);
    h.close();

    const m = env();
    await openPallet(m);
    await set(m, cp(m), 'ДРУГ ДОСТАВЧИК ООД');
    await pick(m, rows(m)[0], '41247');
    ok('ръчно избран ПРЕДИ палета не се презаписва', cp(m).value === 'ДРУГ ДОСТАВЧИК ООД', cp(m).value);
    ok('… а кодът на палета е попълнен', rows(m)[0].querySelector('.di-sap').value === '41247');
    await set(m, cp(m), '');
    await pick(m, rows(m)[0], '92373');
    ok('ръчно изчистен → палетът пак попълва', cp(m).value === 'БОРО ТЕРАКОЛ', cp(m).value);
    m.close();

    const n = env({ pallets: NO_SUP });
    await openPallet(n);
    await pick(n, rows(n)[0], '41247');
    ok('настройка без supplier: не попълва, кодът и името — да',
      cp(n).value === '' && rows(n)[0].querySelector('.di-sap').value === '41247' && n.calls.toast.length === 0, cp(n).value);
    n.close();

    const mix = env({ pallets: [PALLETS[0], NO_SUP[2], { label: 'X', code: '555', name: 'ПАЛЕТ X', supplier: 'НЯМА ГО ООД' }] });
    await openPallet(mix);
    const mr = rows(mix)[0];
    await pick(mix, mr, '41247'); await pick(mix, mr, '92373');
    ok('от палет с supplier към палет без → не остава старият доставчик', cp(mix).value === '', cp(mix).value);
    await pick(mix, mr, '41247'); await pick(mix, mr, '555');
    ok('supplier извън списъка → празно, без нова опция',
      cp(mix).value === '' && !Array.prototype.some.call(cp(mix).options, o => o.value === 'НЯМА ГО ООД'));
    mix.close();

    const two = env();
    await openPallet(two);
    await pick(two, rows(two)[0], '41247');
    two.w.addDiffItemRow();
    await set(two, rows(two)[1].querySelector('.di-cat'), 'pallet_inbound');
    await pick(two, rows(two)[1], '92373');
    ok('два палета → доставчикът е на първия ред', cp(two).value === 'ОРГАХИМ', cp(two).value);
    realClick(two.w, rows(two)[0].querySelector('button')); await settle();
    ok('първият ред махнат → доставчикът следва останалия', rows(two).length === 1 && cp(two).value === 'БОРО ТЕРАКОЛ', cp(two).value);
    two.close();

    const chg = env();
    await openPallet(chg);
    await pick(chg, rows(chg)[0], '41247');
    chg.w.addDiffItemRow();
    await set(chg, rows(chg)[1].querySelector('.di-cat'), 'pallet_inbound');
    await pick(chg, rows(chg)[1], '92373');
    await set(chg, rows(chg)[0].querySelector('.di-cat'), 'excess');
    ok('първият ред вече не е палет → доставчикът следва втория', cp(chg).value === 'БОРО ТЕРАКОЛ', cp(chg).value);
    chg.close();

    /* Списъкът с доставчици идва СЛЕД избора на палет. */
    const l = env();
    let give; l.w.loadAllSuppliers = () => new Promise(res => { give = () => res(SUPPLIERS); });
    await openPallet(l);
    await pick(l, rows(l)[0], '73869');
    give(); await settle();
    ok('доставчиците дойдоха след избора → попълва се', cp(l).value === 'СЕН ГОБЕН БЪЛГАРИЯ ЕООД', cp(l).value);
    l.close();
  }

  section('4. Подаване → razliki-api');
  {
    const h = env();
    await openPallet(h);
    const r = rows(h)[0];
    await pick(h, r, '92373');
    r.querySelector('.di-qty-real').value = '3';
    $(h, 'diff-order-num').value = '4100135756';
    await submit(h);
    ok('без стокова → отказ, нищо не е пратено', /Прикачете стоковата разписка/.test(toasts(h)) && h.calls.razliki.length === 0, toasts(h));
    await addStokova(h);
    await submit(h);
    ok('едно извикване на razliki-api', h.calls.razliki.length === 1, toasts(h));
    const rep = (posts(h, 'differences_reports')[0] || {}).body || {};
    const ln = ((posts(h, 'stock_differences')[0] || {}).body || [])[0] || {};
    ok('бланка: supplier, обектът, доставчикът от палета', rep.direction === 'supplier' && rep.store_name === 'Петрич' && rep.counterpart === 'БОРО ТЕРАКОЛ', JSON.stringify(rep));
    ok('ред: pallet_inbound, 3 палета, по входяща 0',
      ln.difference_category === 'pallet_inbound' && ln.quantity_received === 3 && ln.quantity === 0, JSON.stringify(ln));
    ok('ред: код, име, поръчка, доставчик', ln.material_code === '92373' && ln.material_name === 'ПАЛЕ БОРО 120Х80СМ' && ln.order_number === '4100135756' && ln.supplier === 'БОРО ТЕРАКОЛ');
    ok('полето supplier от настройката не изтича като нов ключ в телата', !/"supplier":/.test(JSON.stringify(h.calls.razliki[0].lines)));
    ok('формата е затворена', !$(h, 'diff-submit-ov'));
    h.close();
  }

  section('5. „📝 Подай бланка“ — без промяна');
  {
    const h = env();
    await openPallet(h);
    h.w.closeDiffSubmitModal();
    realClick(h.w, $(h, 'sd-submit-btn')); await settle();
    ok('посока по подразбиране — междускладов', $(h, 'diff-direction').value === 'interstore');
    ok('един празен ред без вид', rows(h).length === 1 && rows(h)[0].querySelector('.di-cat').value === '' && !rows(h)[0].querySelector('.di-pallet'));
    await set(h, $(h, 'diff-direction'), 'supplier');
    await set(h, rows(h)[0].querySelector('.di-cat'), 'pallet_inbound');
    await pick(h, rows(h)[0], '41247');
    ok('ръчно избрана категория: кодът — да, доставчикът — не се попълва',
      rows(h)[0].querySelector('.di-sap').value === '41247' && cp(h).value === '', cp(h).value);
    h.close();
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
