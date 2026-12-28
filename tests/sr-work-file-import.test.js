/* „За връщане" → „По рекламации" → „Импорт от Excel": ТРЕТИЯТ формат —
   седмичният работен файл на Цветелина („СТОКА ЗА ВРЪЩАНЕ - СЕДМИЦА NN",
   писма от 14.11 и 17.12.2026). Един запис на ПВ, не на артикул.

   Файлът тук се строи с истинския xlsx (запис → четене), реалният не се
   комитва. Двата заварени формата се проверяват, че минават по стария път.

   Мутанти — всички убити (28.12.2026):
     а) без попълване надолу (всеки ред без ПВ → нов документ);
     б) Sheet1 не се прескача;
     в) plant без водещата нула ('553' вместо '5503');
     г) ПВ приема всякакво число (секцията „ПРЕОЦЕНКА" става поръчка);
     д) работният файл не се проверява пръв (позиционният парсър го взима);
     е) „ПВ" се търси по съдържане, не точно;
     ж) plant се изпуска за складовете (базата слага default '5521');
     з) при провален запис „Добавени" брои и незаписаните.

   Пускане:  node tests/sr-work-file-import.test.js .
*/
'use strict';

const XLSX = require('xlsx');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn } = H;

const CVETI = { email: 'c.teneva@temax.bg', display_name: 'Цветелина Тенева',
  role: 'admin', store_name: 'Централен офис', assigned_stores: [] };
const HEAD = ['Магазин', 'Материал', 'Описание на Материала', 'Коментар Обект', 'Име на доставчик',
  'Общо преброено', 'Снабдителска група', 'Коментар Снабдител', 'ПВ', 'СТОКОВА'];
const DAY = '2026-12-28';
const line = (no, mat, sup, po, id) => [no, mat, 'АРТИКУЛ ' + mat, '10,2026', sup, 3, '107', '', po || '', id || ''];

const S21 = [
  line('21', 28460, 'СУДАЛ ЕООД', 4200018575, 80496436),
  line('21', 34855, 'ЕЛМАК ЕООД', 4200018576, 80496437),
  line('21', 34857, 'ЕЛМАК ЕООД')
];

/* { лист: редове } → истинска книга, минала през запис и четене. */
function bytes(sheets, head) {
  const wb = XLSX.utils.book_new();
  Object.keys(sheets).forEach(n =>
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head || HEAD].concat(sheets[n])), n));
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}
const book = (sheets, head) => XLSX.read(bytes(sheets, head), { type: 'buffer' });

function env(opts) {
  opts = opts || {};
  const h = boot({
    modules: ['stock-returns.js', 'stock-differences.js'], user: CVETI, confirm: true, fail: opts.fail,
    data: {
      stock_returns: (url) => url.indexOf('purchase_order=in.') < 0 ? []
        : (opts.existing || []).filter(r => url.indexOf(r.purchase_order) >= 0),
      stock_differences: [], differences_reports: []
    }
  });
  h.w.srData = []; h.w.srTab = 'complaint'; h.w.srFilter = 'all';
  h.w.srStoreFilter = ''; h.w.srSupplierFilter = ''; h.w.srSearch = '';
  h.w.XLSX = XLSX;
  h.toasts = [];
  h.w.toast = function (m, c) { h.toasts.push([m, c]); };
  return h;
}
async function runImport(h, buf) {
  h.w.FileReader = function () {
    const self = this;
    this.readAsArrayBuffer = function () { setTimeout(function () { self.onload({ target: { result: buf } }); }, 0); };
  };
  h.w.renderStockReturns();
  realClick(h.w, btn(h.doc.getElementById('mod-stock-returns'), '📤 Импорт от Excel'));
  const inp = h.doc.getElementById('sr-import-file');
  Object.defineProperty(inp, 'files', { value: [{ name: 'sedmica.xlsx' }], configurable: true });
  realClick(h.w, btn(h.doc, 'Започни импорт'));
  await new Promise(res => setTimeout(res, 120));
}
const posted = h => {
  const out = [];
  h.calls.post.filter(p => p.table === 'stock_returns').forEach(p => (Array.isArray(p.body) ? p.body : [p.body]).forEach(b => out.push(b)));
  return out;
};
const text = h => (h.doc.getElementById('sr-import-progress') || {}).textContent || '';
const redToast = h => h.toasts.some(t => t[1] === '#dc2626');

(async function run() {

  section('1. Парсър: лист „21" — 3 реда, 2 с ПВ, третият под втория');
  {
    const h = env();
    const r = h.w.srParseWorkFileWorkbook(book({ '21': S21 }), DAY);
    ok('2 документа', r.rows.length === 2, JSON.stringify(r.rows));
    const a = r.rows[0] || {}, b = r.rows[1] || {};
    ok('ПВ като число → низ „4200018575"', a.purchase_order === '4200018575', JSON.stringify(a.purchase_order));
    ok('СТОКОВА → id_euro „80496436"', a.id_euro === '80496436', JSON.stringify(a.id_euro));
    ok('магазин Раднево, завод 5521', a.store_name === 'Раднево' && a.plant === '5521', a.store_name + ' ' + a.plant);
    ok('doc_date = подадената дата', a.doc_date === DAY && b.doc_date === DAY);
    ok('доставчик от реда с ПВ', a.supplier === 'СУДАЛ ЕООД' && b.supplier === 'ЕЛМАК ЕООД');
    ok('pending / complaint / created_by', a.status === 'pending' && a.source === 'complaint' && a.created_by === 'Цветелина Тенева', JSON.stringify(a));
    ok('редът под втория ПВ не е „без поръчка"', r.noOrder === 0, String(r.noOrder));
    ok('ПВ като текст „4200018575.0" → без „.0"',
      h.w.srParseWorkFileWorkbook(book({ '21': [line('21', 1, 'А', '4200018575.0', '80496436')] }), DAY).rows[0].purchase_order === '4200018575');
    h.close();
  }

  section('2. Попълване надолу и „без поръчка"');
  {
    const h = env();
    const blank = ['', '', '', '', '', '', '', '', '', ''];
    const r = h.w.srParseWorkFileWorkbook(book({ '21': [
      line('21', 1, 'ВИВА ЕООД'),                       /* преди първия ПВ */
      line('21', 2, 'СУДАЛ ЕООД', 4200000001, 80000001),
      line('21', 3, 'СУДАЛ ЕООД'),                      /* към документа */
      blank,
      line('21', 4, 'ТЕКРА ЕООД'),                      /* друг доставчик, без ПВ */
      line('21', 5, 'СУДАЛ ЕООД', 4200000001, 80000001) /* същият ПВ пак */
    ], '3': [line('3', 6, 'СУДАЛ ЕООД')] }), DAY);      /* нов лист — групата не се пренася */
    ok('един документ', r.rows.length === 1, JSON.stringify(r.rows.map(x => x.purchase_order)));
    ok('„без поръчка" 3: Раднево 2, Враца 1',
      r.noOrder === 3 && r.noOrderByStore['Раднево'] === 2 && r.noOrderByStore['Враца'] === 1, JSON.stringify(r.noOrderByStore));
    h.close();
  }

  section('3. Завод: водеща нула; складовете 5 и 18 — празно, но изпратено');
  {
    const h = env();
    const r = h.w.srParseWorkFileWorkbook(book({
      '3': [line('3', 1, 'А', 4200000001, 1)], '5': [line('5', 1, 'А', 4200000002, 2)],
      '18': [line('18', 1, 'А', 4200000003, 3)] }), DAY);
    ok('лист „3" → 5503', r.rows[0].plant === '5503', r.rows[0].plant);
    ok('„5" и „18" → plant е празен низ (иначе базата слага 5521)', r.rows[1].plant === '' && r.rows[2].plant === '',
      JSON.stringify([r.rows[1].plant, r.rows[2].plant]));
    h.close();
  }

  section('4. Sheet1 се прескача мълчаливо; непознат лист се обявява');
  {
    const h = env();
    const r = h.w.srParseWorkFileWorkbook(book({ 'Sheet1': S21, '21': S21, '99': S21 }), DAY);
    ok('само двата документа от „21"', r.rows.length === 2 && r.rows.every(x => x.store_name === 'Раднево'));
    ok('в прескочените е само „99"', JSON.stringify(r.skippedSheets) === '["99"]', JSON.stringify(r.skippedSheets));
    h.close();
  }

  section('5. Секцията „ПРЕОЦЕНКА": преоценен код в колона ПВ не е поръчка');
  {
    const h = env();
    const r = h.w.srParseWorkFileWorkbook(book({ '14': [
      line('14', 1, 'ОРГАХИМ ЕАД', 4200000001, 1),
      ['ПРЕОЦЕНКА', '', '', '', '', '', '', '', 'ПРЕОЦЕНЕН КОД', 'ПРЕОЦЕНЕНА ЦЕНА'],
      line('14', 61672, 'ОРГАХИМ ЕАД', 8061672, 56.99),
      line('14', 61673, 'ОРГАХИМ ЕАД')
    ] }), DAY);
    ok('един документ', r.rows.length === 1, JSON.stringify(r.rows.map(x => x.purchase_order)));
    ok('двата артикула са „без поръчка", надписът не се брои', r.noOrder === 2, String(r.noOrder));
    ok('кодът е показан', r.badPo.length === 1 && /8061672/.test(r.badPo[0]), JSON.stringify(r.badPo));
    h.close();
  }

  section('6. Целият импорт: добавени, пропуснати, без поръчка; ПВ в два листа → веднъж');
  {
    const h = env({ existing: [{ id: 'db-1', purchase_order: '4200018576' }] });
    await runImport(h, bytes({ 'Sheet1': S21, '21': S21,
      '3': [line('3', 9, 'ВИВА ЕООД'), line('3', 1, 'СУДАЛ ЕООД', 4200018575, 80496436)] }));
    const p = posted(h);
    ok('един POST-нат ред — 4200018575', p.length === 1 && p[0].purchase_order === '4200018575', JSON.stringify(p));
    ok('doc_date е днес', p[0] && p[0].doc_date === h.w.today(), p[0] && p[0].doc_date);
    ok('обобщението', text(h).indexOf('Добавени: 1 · Пропуснати (вече в портала): 1 · Редове без поръчка: 1 (Враца 1) · Повторени във файла: 1') >= 0, text(h));
    ok('няма предупреждение за Sheet1', text(h).indexOf('Прескочени') < 0, text(h));
    ok('нито един PATCH', h.calls.patch.length === 0);
    ok('без червен toast', !redToast(h), JSON.stringify(h.toasts));
    h.close();
  }

  section('7. Грешки: видими в модала и с червен toast');
  {
    const g = env({ fail: { GET: /stock_returns/ } });
    await runImport(g, bytes({ '21': S21 }));
    ok('провалена проверка → нищо не се качва', posted(g).length === 0);
    ok('в модала и в toast', /Грешка при проверка/.test(text(g)) && redToast(g), text(g) + JSON.stringify(g.toasts));
    g.close();
    const p = env({ fail: { POST: /stock_returns/ } });
    await runImport(p, bytes({ '21': S21 }));
    ok('провален запис → „Добавени: 0", не 2', /Добавени: 0 /.test(text(p)), text(p));
    ok('„не минаха" в модала и червен toast', /не минаха/.test(text(p)) && redToast(p), text(p) + JSON.stringify(p.toasts));
    p.close();
  }

  section('8. Файл само с редове без поръчка → казва го, не търси друг формат');
  {
    const h = env();
    await runImport(h, bytes({ '21': [line('21', 1, 'СУДАЛ ЕООД')] }));
    ok('нищо не е качено, броят се вижда', posted(h).length === 0 && /Редове без поръчка: 1 \(Раднево 1\)/.test(text(h)), text(h));
    h.close();
  }

  section('9. Двата стари формата минават по стария път');
  {
    const OLD = ['НОВА ПВ-ЕВРО', 'НОВА ИД-ЕВРО', 'Доставчик', 'Дата документ', 'Завод',
      'Статус', 'Дата изтегляне', 'Изтеглена с', 'Потвърдена акт.', 'коментар', 'коментар Контролер'];
    const oldRows = { '21': [['4200000002', 'ID', 'КАМ-04', '01.10.2026', '1200', 'ВЗЕТА', '', 'Еконт', '', '', '']] };
    const h = env();
    ok('старият многолистов не се познава като работен', h.w.srIsWorkFile(book(oldRows, OLD)) === false);
    ok('заглавие, което само съдържа „пв", не стига',
      h.w.srIsWorkFile(book({ '21': [] }, ['НОВА ПВ-ЕВРО', 'СТОКОВА'])) === false);
    ok('малки букви и интервали в заглавието не пречат',
      h.w.srIsWorkFile(book({ '21': [] }, ['Магазин', ' пв ', 'Стокова '])) === true);
    await runImport(h, bytes(oldRows, OLD));
    const p = posted(h);
    ok('редът е от стария парсър (завод 1200, Еконт, Взета)',
      p.length === 1 && p[0].plant === '1200' && p[0].courier_info === 'Еконт' && p[0].status === 'taken' && p[0].doc_date === '2026-10-01', JSON.stringify(p));
    ok('и старото обобщение', /Нови: 1 · Пропуснати/.test(text(h)), text(h));
    h.close();

    const s = env();
    await runImport(s, bytes({ 'Лист1': [['СИРЕНЕ', '222', 3, 'Раднево', 'ДАНОН', '15.10.2026', 'изтича']] },
      ['Продукт', 'SAP', 'Количество', 'Магазин', 'Доставчик', 'Срок на годност', 'Причина']));
    ok('единичният лист също', posted(s).length === 1 && posted(s)[0].sap_code === '222', JSON.stringify(posted(s)));
    s.close();
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
