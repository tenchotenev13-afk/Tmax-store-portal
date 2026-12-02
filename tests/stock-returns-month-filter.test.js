/* „За връщане": филтър по месец (Теодор, писмо 23.11 „добавяне на филтър";
   решение на Тенчо 02.12.2026).

   Правилото: месецът е по doc_date (датата на документа); запис без doc_date
   влиза по МЕСТНАТА дата на created_at (Europe/Sofia), не по slice на UTC
   низа. Само на екрана и в Excel износа (през srFilteredList).

   Мутации (02.12.2026, всяка ръчно върху stock-returns.js, после върната):
     1. srRowMonth без fallback към created_at          -> 2 ❌, exit 1
     2. UTC вместо местна дата (created_at.slice(0,7))  -> 3 ❌, exit 1
     3. setSRTab без srMonthFilter=''                    -> 2 ❌, exit 1
     4. srFilteredList без проверката за месеца          -> 8 ❌, exit 1
   Чистият код: 38 ✅, exit 0.

   Пускане:  node tests/stock-returns-month-filter.test.js .
*/
/* Часовата зона ВЪТРЕ в процеса - Git Bash не подава TZ на Node, а
   граничният случай (22:30Z на 31.10 = 01.11 в София) зависи от нея. */
process.env.TZ = 'Europe/Sofia';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, guard, fire, realClick } = H;

const ADMIN = {
  email: 'adm@temax.bg', display_name: 'Админ', role: 'admin',
  store_name: 'Централен офис', assigned_stores: []
};

function row(o) {
  return Object.assign({
    id: 'r-1', source: 'complaint', store_name: 'Раднево', supplier: 'КАМ-04',
    product_name: 'АРТИКУЛ', sap_code: '111', quantity: 3,
    order_number: null, purchase_order: null, id_euro: null, plant: null,
    doc_date: '2026-11-05', withdrawal_date: null, confirmed_date: null,
    expiry_date: null, status: 'pending', reason: '', courier_info: null,
    control_comment: null, controller_comment: null, store_comment: null,
    diff_line_id: null, photos: [], created_by: 'Админ',
    created_at: '2026-11-05T08:00:00Z'
  }, o);
}

function env(rows, tab) {
  const h = boot({
    modules: ['stock-returns.js', 'stock-differences.js'],
    user: ADMIN, confirm: true,
    data: { stock_returns: rows, stock_differences: [], differences_reports: [] }
  });
  h.w.srData = JSON.parse(JSON.stringify(rows));
  h.w.srTab = tab || 'complaint';
  h.w.srFilter = 'all';
  h.w.srStoreFilter = '';
  h.w.srSupplierFilter = '';
  h.w.srMonthFilter = '';
  h.w.srSearch = '';
  return h;
}

function stubXLSX(w) {
  const cap = { aoas: [], files: [] };
  w.XLSX = {
    utils: {
      book_new: () => ({ SheetNames: [], Sheets: {} }),
      aoa_to_sheet: (aoa) => { cap.aoas.push(aoa); return { __aoa: aoa }; },
      book_append_sheet: (wb, ws, name) => { wb.SheetNames.push(name); wb.Sheets[name] = ws; }
    },
    writeFile: (wb, fname) => { cap.files.push(fname); }
  };
  return cap;
}

const msel = doc => doc.getElementById('sr-month-select');
const mopts = doc => {
  const s = msel(doc);
  return s ? Array.prototype.map.call(s.querySelectorAll('option'),
    o => ({ value: o.value, text: o.textContent.trim(), selected: o.hasAttribute('selected') })) : null;
};
/* В „По рекламации“ таблицата не показва артикула - видимите редове се четат
   по data-id на бутоните в tbody. */
const visIds = doc => {
  const ids = {};
  Array.prototype.forEach.call(doc.querySelectorAll('#mod-stock-returns tbody [data-id]'),
    b => { ids[b.getAttribute('data-id')] = true; });
  return Object.keys(ids).sort();
};
const shown = (doc, id) => visIds(doc).indexOf(id) >= 0;
function pickMonth(w, doc, val) {
  const s = msel(doc);
  if (!s) return false;
  s.value = val;
  fire(w, s, 'change');
  return true;
}

(async function run() {

  section('а) doc_date 2026-11-05 → видим при „2026-11“, скрит при „2026-10“');
  {
    const { w, doc } = env([
      row({ id: 'r-1', product_name: 'НОЕМВРИЙСКИ', doc_date: '2026-11-05' }),
      row({ id: 'r-2', product_name: 'ОКТОМВРИЙСКИ', doc_date: '2026-10-12' })
    ]);
    if (guard('рендер', () => w.renderStockReturns())) {
      ok('менюто „Месец“ съществува', !!msel(doc));
      ok('без месец се виждат и двата', visIds(doc).join(',') === 'r-1,r-2', visIds(doc).join(','));
      if (guard('избор 2026-11 през change', () => pickMonth(w, doc, '2026-11'))) {
        ok('при 2026-11 записът е видим', shown(doc, 'r-1'));
        ok('при 2026-11 октомврийският е скрит', !shown(doc, 'r-2'));
        ok('опцията 2026-11 е selected след пре-рендера',
          (mopts(doc).find(o => o.value === '2026-11') || {}).selected === true);
      }
      if (guard('избор 2026-10 през change', () => pickMonth(w, doc, '2026-10'))) {
        ok('при 2026-10 ноемврийският е скрит', !shown(doc, 'r-1'));
        ok('при 2026-10 октомврийският е видим', shown(doc, 'r-2'));
      }
    }
  }

  section('б) без doc_date, created_at 2026-10-31T22:30:00Z → НОЕМВРИ (01.11 в София)');
  {
    const { w, doc } = env([
      row({ id: 'r-1', product_name: 'ГРАНИЧЕН', doc_date: null, created_at: '2026-10-31T22:30:00Z' }),
      row({ id: 'r-2', product_name: 'ОКТОМВРИЙСКИ', doc_date: '2026-10-12' })
    ]);
    ok('srRowMonth дава 2026-11', w.srRowMonth(w.srData[0]) === '2026-11', w.srRowMonth(w.srData[0]));
    if (guard('рендер', () => w.renderStockReturns())) {
      const o = mopts(doc);
      ok('има опция „Ноември 2026 (1)“', o.some(x => x.value === '2026-11' && x.text === 'Ноември 2026 (1)'),
        JSON.stringify(o));
      pickMonth(w, doc, '2026-11');
      ok('при ноември граничният е видим', shown(doc, 'r-1'), visIds(doc).join(','));
      pickMonth(w, doc, '2026-10');
      ok('при октомври граничният е скрит', !shown(doc, 'r-1') && shown(doc, 'r-2'), visIds(doc).join(','));
    }
  }

  section('в) опциите: само активният подтаб, низходящо, с брой; без месец → без опция');
  {
    const { w, doc } = env([
      row({ id: 'r-1', doc_date: '2026-09-01' }),
      row({ id: 'r-2', doc_date: '2026-11-20' }),
      row({ id: 'r-3', doc_date: '2026-11-02' }),
      row({ id: 'r-4', doc_date: '2025-12-31' }),
      row({ id: 'r-5', product_name: 'БЕЗ ДАТА', doc_date: null, created_at: null }),
      /* Друг подтаб - месецът му не бива да се появи */
      row({ id: 'r-6', source: 'diff', doc_date: '2026-07-15' })
    ]);
    if (guard('рендер', () => w.renderStockReturns())) {
      const o = mopts(doc);
      ok('първа опция „-- Всички месеци --“', o[0].value === '' && o[0].text === '-- Всички месеци --', JSON.stringify(o[0]));
      const vals = o.slice(1).map(x => x.value).join('|');
      ok('само месеците от подтаба, от най-новия', vals === '2026-11|2026-09|2025-12', vals);
      ok('юли (друг подтаб) не е опция', vals.indexOf('2026-07') < 0);
      ok('надписи с брой', o.slice(1).map(x => x.text).join('|') === 'Ноември 2026 (2)|Септември 2026 (1)|Декември 2025 (1)',
        o.slice(1).map(x => x.text).join('|'));
      ok('записът без дата се вижда при „Всички месеци“', shown(doc, 'r-5'), visIds(doc).join(','));
      pickMonth(w, doc, '2026-11');
      ok('…и не се вижда при избран месец', !shown(doc, 'r-5') && visIds(doc).join(',') === 'r-2,r-3',
        visIds(doc).join(','));
    }
    /* Един месец → менюто пак е там */
    const e2 = env([row({ id: 'r-1', doc_date: '2026-11-05' })]);
    e2.w.renderStockReturns();
    const o2 = mopts(e2.doc);
    ok('при един месец менюто не се крие (Всички + 1)', !!o2 && o2.length === 2, JSON.stringify(o2));
  }

  section('г) смяна на подтаба нулира месеца');
  {
    const { w, doc } = env([
      row({ id: 'r-1', doc_date: '2026-11-05' }),
      row({ id: 'r-2', source: 'diff', doc_date: '2026-11-05' })
    ]);
    w.renderStockReturns();
    pickMonth(w, doc, '2026-11');
    ok('месецът е избран', w.srMonthFilter === '2026-11', w.srMonthFilter);
    const tabBtn = Array.prototype.find.call(doc.querySelectorAll('#mod-stock-returns button'),
      b => /setSRTab\('diff'\)/.test(b.getAttribute('onclick') || ''));
    if (ok('бутонът за подтаб „По разлики“ съществува', !!tabBtn)) {
      realClick(w, tabBtn);
      ok('след клик по подтаба srMonthFilter е празен', w.srMonthFilter === '', JSON.stringify(w.srMonthFilter));
      const o = mopts(doc);
      ok('менюто показва „Всички месеци“ избрано', o && o[0].selected === true, JSON.stringify(o && o[0]));
    }
  }

  section('д) exportSRExcel вижда само филтрираните');
  {
    const { w, doc } = env([
      row({ id: 'r-1', product_name: 'ВЛИЗА', doc_date: '2026-11-05', purchase_order: '1' }),
      row({ id: 'r-2', product_name: 'НЕ ВЛИЗА', doc_date: '2026-10-05', purchase_order: '2' })
    ]);
    w.renderStockReturns();
    pickMonth(w, doc, '2026-11');
    const cap = stubXLSX(w);
    if (guard('износ (един лист)', () => w.exportSRExcel(true))) {
      const all = JSON.stringify(cap.aoas);
      ok('файлът е записан', cap.files.length === 1, JSON.stringify(cap.files));
      ok('ноемврийският ред е в износа', all.indexOf('ВЛИЗА') >= 0);
      ok('октомврийският ред НЕ е в износа', all.indexOf('НЕ ВЛИЗА') < 0);
    }
    const cap2 = stubXLSX(w);
    if (guard('износ (по магазин)', () => w.exportSRExcel(false))) {
      ok('и многолистовият износ е без октомврийския', JSON.stringify(cap2.aoas).indexOf('НЕ ВЛИЗА') < 0);
    }
  }

  section('е) месец + доставчик + магазин');
  {
    const { w, doc } = env([
      row({ id: 'r-1', product_name: 'ЦЕЛ', store_name: 'Раднево', supplier: 'КАМ-04', doc_date: '2026-11-05' }),
      row({ id: 'r-2', product_name: 'ДРУГ-МАГАЗИН', store_name: 'Троян', supplier: 'КАМ-04', doc_date: '2026-11-06' }),
      row({ id: 'r-3', product_name: 'ДРУГ-ДОСТАВЧИК', store_name: 'Раднево', supplier: 'ТЕСИ ООД', doc_date: '2026-11-07' }),
      row({ id: 'r-4', product_name: 'ДРУГ-МЕСЕЦ', store_name: 'Раднево', supplier: 'КАМ-04', doc_date: '2026-10-07' })
    ]);
    w.renderStockReturns();
    pickMonth(w, doc, '2026-11');
    const s = doc.getElementById('sr-supplier-select');
    s.value = 'КАМ-04'; fire(w, s, 'change');
    const storeBtn = Array.prototype.find.call(doc.querySelectorAll('#mod-stock-returns button'),
      b => /setSRStoreFilter\('Раднево'\)/.test(b.getAttribute('onclick') || ''));
    if (ok('чипът „Раднево“ съществува', !!storeBtn)) {
      realClick(w, storeBtn);
      ok('на екрана остава само целевият ред', visIds(doc).join(',') === 'r-1', visIds(doc).join(','));
      const ids = w.srFilteredList().map(r => r.id).join(',');
      ok('srFilteredList = само r-1', ids === 'r-1', ids);
      ok('месецът е оцелял след другите два филтъра', w.srMonthFilter === '2026-11');
      /* Броячите в статус чиповете - както при доставчика: целия подтаб */
      const allChip = doc.querySelector('#sr-filters [data-sr-f="all"] .chips-n');
      ok('чипът „Всички“ брои целия подтаб (4), както при доставчика',
        allChip && allChip.textContent === '4', allChip && allChip.textContent);
    }
  }

  report();
})();
