/* История — касовите данни над 1000 реда (лимитът на PostgREST).

   Лист „Документи“ в Excel излезе с точно 1000 реда за 01.09–31.10 при 1427 в
   базата (проверено на живо 11.10.2026); kasa_reports за същия период са 1309.
   До 02.12.2026 този тест сверяваше страниците на sbGetAll в браузъра.

   От етап 3г (02.12.2026, сесия kasa-etap3g) касовите данни идват САМО от
   kasa-api: страниците по 1000 са на сървъра (supabase/functions/kasa-api/
   repo.ts, PAGE = 1000 до тавана; над него — 413), а клиентът получава всичко
   с една заявка и подрежда сам (histKasaSorter). Тук: 1001 реда от kasa-api
   стигат ЦЕЛИ до екрана и до Excel; грешка от kasa-api → видимо (червен ред /
   toast), Excel НЕ се създава; нула заявки към /rest/v1/kasa_*.

   Покрива:
     1. Търсене (тип Каса): 1001 kasa_reports → histData.kasa = 1001, „Общо:
        1001“; подредени date.desc,id.desc; грешка → „Грешка при зареждане“ +
        toast.
     1в. „Прикачени документи“: 1001 → всичките; грешка → „Документите не се
        заредиха“ (ПОС отчетите остават).
     2. Excel износ: 1001 документа / равнения / главни каси → листът
        „Документи“ с 1001 реда + заглавие.
     3. Excel износ: грешка за документи / равнение / главна каса → файл НЯМА,
        toast „… Excel не е създаден“.

   Пускане:  node tests/history-kasa-get-all.test.js .
*/
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, btn, ok, section, report, ticks } = H;

const ADMIN = {
  email: 'c.teneva@temax.bg', display_name: 'Цветелина Тенева',
  role: 'admin', store_name: 'Централен офис'
};

function rows(n, mk) { var out = []; for (var i = 0; i < n; i++) out.push(mk(i)); return out; }
const report_ = i => ({
  id: 'kr-' + String(100000 + i), store_name: i % 2 ? 'Карлово' : 'Шумен', date: '2026-10-01',
  pos_number: String(i), kasa_number: '1', cashier_name: 'Касиер ' + i,
  total_turnover: 100, cash_turnover: 60, card_turnover: 40, storna_total: 0,
  counted_cash: 60, razlika: 0, status: 'confirmed', created_at: '2026-10-01T18:00:00Z'
});
const zob = i => ({ id: 'z-' + (100000 + i), store_name: 'Шумен', date: '2026-10-01', status: 'confirmed' });
const gl  = i => ({ id: 'g-' + (100000 + i), store_name: 'Шумен', date: '2026-10-01', status: 'confirmed' });
const doc = i => ({
  id: 'd-' + (100000 + i), store_name: 'Шумен', date: '2026-10-01', report_type: 'pos', doc_type: 'pos',
  file_name: 'f' + i + '.pdf', uploaded_by: 'Управител', created_at: '2026-10-01T18:00:00Z'
});

/* tables: { име: редове } — kasa-api (емулацията в harness-а) връща ВСИЧКИ, както
   сървърът след своите страници; fail: [имена на таблици] → kasa-api дава 500. */
function env(tables, fail) {
  fail = fail || [];
  var data = { transport_orders: [], client_orders: [], stores: [], kasa_storno: [], kasa_storno_items: [],
               kasa_zoborot: [], kasa_glavna: [], kasa_documents: [] };
  Object.keys(tables).forEach(function (t) { data[t] = tables[t]; });
  var h = boot({
    modules: ['kasa.js', 'kasa-docs.js', 'history.js'],
    user: ADMIN, data: data,
    fail: { GET: function (url) {
      var m = /\/rest\/v1\/([a-z_]+)\?/.exec(url);
      return m && fail.indexOf(m[1]) >= 0 ? { status: 500, body: { message: 'boom' } } : null;
    } }
  });
  h.rest = function () { return h.calls.get.filter(function (u) { return /\/rest\/v1\/(kasa_|daily_turnover)/.test(u) && !/via=kasa-api/.test(u); }); };
  h.range = function (kind) { return h.calls.kasaApi.filter(function (b) { return b.action === 'range' && (b.kinds || []).indexOf(kind) >= 0; }); };
  h.cap = { aoas: [], sheets: {}, files: [] };
  h.w.XLSX = {
    utils: {
      book_new: function () { return { SheetNames: [], Sheets: {} }; },
      aoa_to_sheet: function (aoa) { h.cap.aoas.push(aoa); return { __aoa: aoa }; },
      book_append_sheet: function (wb, ws, n) { wb.SheetNames.push(n); wb.Sheets[n] = ws; h.cap.sheets[n] = ws.__aoa; }
    },
    writeFile: function (wb, fname) { h.cap.files.push(fname); }
  };
  return h;
}
async function search(h, type) {
  h.w.renderHistoryShell();
  h.doc.getElementById('h-from').value = '2026-09-01';
  h.doc.getElementById('h-to').value   = '2026-10-31';
  h.doc.getElementById('h-type').value = type;
  realClick(h.w, btn(h.doc.getElementById('mod-history'), 'Търси →'), 'Търси →');
  await ticks(); await ticks();
}
async function exportXl(h) {
  var b = btn(h.doc.getElementById('h-results'), 'Експорт Excel');
  if (!ok('бутонът „Експорт Excel“ е на екрана', !!b)) return;
  realClick(h.w, b, 'Експорт Excel');
  await ticks(); await ticks();
}
const lastToast = h => h.calls.toast[h.calls.toast.length - 1] || '';

(async function () {
  section('1. Търсене (тип Каса) — 1001 ПОС отчета');
  {
    /* fixtures са във възходящ ред по id — клиентът трябва да ги обърне (id.desc) */
    var h = env({ kasa_reports: rows(1001, report_) });
    await search(h, 'kasa');
    ok('а) една заявка kasa-api range за ПОС отчетите', h.range('reports').length === 1, JSON.stringify(h.calls.kasaApi));
    ok('а) нула заявки към /rest/v1/kasa_*', h.rest().length === 0, h.rest().join(' ; '));
    ok('а) histData.kasa = 1001', h.w.histData.kasa.length === 1001, 'реално: ' + h.w.histData.kasa.length);
    ok('а) подредени date.desc,id.desc (първият е kr-101000)', h.w.histData.kasa[0].id === 'kr-101000' && h.w.histData.kasa[1000].id === 'kr-100000',
      h.w.histData.kasa[0].id + ' … ' + h.w.histData.kasa[1000].id);
    var txt = h.doc.getElementById('h-results').textContent;
    ok('а) „Общо: 1001“ на екрана', txt.indexOf('Общо: 1001') >= 0, txt.slice(0, 200));
    ok('а) без „Непълни данни“', txt.indexOf('Непълни данни') < 0);
    h.close();

    h = env({ kasa_reports: rows(1001, report_) }, ['kasa_reports']);
    await search(h, 'kasa');
    txt = h.doc.getElementById('h-results').textContent;
    ok('б) грешка от kasa-api → „Грешка при зареждане“ на екрана, не празен списък', txt.indexOf('Грешка при зареждане') >= 0 && txt.indexOf('Общо:') < 0, txt.slice(0, 200));
    ok('б) и toast „Касовите данни не се заредиха“', h.calls.toast.some(function (t) { return t.indexOf('Касовите данни не се заредиха') >= 0; }), h.calls.toast.join(' | '));
    ok('б) и пак нула заявки към /rest/v1/kasa_* (няма резервен път)', h.rest().length === 0, h.rest().join(' ; '));
    h.close();
  }

  section('1в. Секция „Прикачени документи“ на екрана — 1001 документа');
  {
    var h = env({ kasa_reports: rows(3, report_), kasa_documents: rows(1001, doc) });
    await search(h, 'kasa');
    ok('в) kasa-api range за документите', h.range('documents').length === 1);
    var txt = h.doc.getElementById('h-results').textContent;
    ok('в) „📎 Прикачени документи (1001)“', txt.indexOf('Прикачени документи (1001)') >= 0, txt.slice(0, 300));
    ok('в) последният (f1000.pdf) е на екрана', txt.indexOf('f1000.pdf') >= 0);
    ok('в) без „Непълни данни“', txt.indexOf('Непълни данни') < 0);
    h.close();

    h = env({ kasa_reports: rows(3, report_), kasa_documents: rows(1001, doc) }, ['kasa_documents']);
    await search(h, 'kasa');
    txt = h.doc.getElementById('h-results').textContent;
    ok('г) грешка за документите → „Документите не се заредиха“, ПОС отчетите остават',
       txt.indexOf('Документите не се заредиха') >= 0 && txt.indexOf('Общо: 3') >= 0, txt.slice(-300));
    ok('г) нула заявки към /rest/v1/kasa_*', h.rest().length === 0);
    h.close();
  }

  section('2. Excel износ — 1001 документа, 1001 равнения, 1001 главни каси');
  {
    var h = env({ kasa_reports: rows(3, report_), kasa_documents: rows(1001, doc),
                  kasa_zoborot: rows(1001, zob), kasa_glavna: rows(1001, gl) });
    await search(h, 'kasa');
    await exportXl(h);
    ok('а) файлът е създаден', h.cap.files.length === 1, 'файлове: ' + h.cap.files.length + ' / ' + h.calls.toast.join(' | '));
    ok('а) kasa-api range за равнение, главна каса и документи', h.range('zoborot').length >= 1 && h.range('glavna').length >= 1 && h.range('documents').length >= 2);
    ok('а) нула заявки към /rest/v1/kasa_*', h.rest().length === 0, h.rest().join(' ; '));
    var d = h.cap.sheets['Документи'];
    ok('а) лист „Документи“: 1001 реда + заглавие', d && d.length === 1002, 'реално: ' + (d && d.length));
    ok('а) последният документ (f1000.pdf) е в листа', !!d && d.some(function (r) { return r[4] === 'f1000.pdf'; }));
    h.close();
  }

  section('3. Excel износ — грешка от kasa-api → файл няма, toast има');
  {
    /* Търсенето минава (ПОС + документи), после пада заявката на износа. */
    for (const t of ['kasa_zoborot', 'kasa_glavna']) {
      var h = env({ kasa_reports: rows(3, report_), kasa_documents: rows(5, doc),
                    kasa_zoborot: rows(5, zob), kasa_glavna: rows(1001, gl) }, [t]);
      await search(h, 'kasa');
      await exportXl(h);
      ok(t + ' → файл НЯМА', h.cap.files.length === 0, 'файлове: ' + h.cap.files.length);
      ok(t + ' → toast „… Excel не е създаден“', h.calls.toast.some(function (m) { return m.indexOf('не се заредиха') >= 0 && m.indexOf('Excel не е създаден') >= 0; }), h.calls.toast.join(' | '));
      h.close();
    }
  }

  report();
})();
