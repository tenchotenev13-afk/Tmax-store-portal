/* Разлики — затваряне преди инструкциите (решения на Тенчо 03.12.2026;
   сесия razliki-zatvaryane).

   1. „📄 Бланката“ в „🏷️ Проблемни артикули“: потребител, който НЕ вижда
      всички обекти (обект; регионален със списък обекти), и ред извън своя
      sdData → сив бутон, title „Бланката е на друг обект“, без onclick.
      Офисът (без списък обекти; ЦО само за преглед) — редът на друг обект е
      активен, изтритият → „Бланката е изтрита“, както досега.
   2. sdMarkTaken: въпросът следва бутона — „📥 Заприходена“ → „… като
      заприходена?“, „✅ Изписана“ → „… като изписана?“, „✅ Върната“ → „…
      като върната?“ (истински клик по бутона в „Решени редове“).
   3. Пълната редакция (sdModalHtml / ✏️): „📬 ПРИЕТА“ — само на междускладов
      ред; на ред, който вече е с нея (и не е междускладов), опцията остава и е
      избрана.
   4. submitDiffReport: от Р1 (14.12.2026) бланката и редовете са ЕДНА
      заявка към razliki-api (report_submit → rpc в една транзакция);
      report_id слага сървърът. Две едновременни подавания → всяко със
      своите редове; GET „последната бланка“ (limit=1) изобщо няма. Отказ /
      грешка на сървъра → нищо записано, червен toast, формата остава
      отворена. (Дотогава: id от отговора на POST-а, 03.12.2026.)
   5. Видимият текст на Наръчника (всички карти отворени) и редовете
      „При действие в портала“ в „Кой какво получава“ (WHO_BROWSER_MAILS — от
      тях се рисува таблицата) — без собствени имена и без @temax.bg.
      Изключения: адресите на счетоводителите за ревизиите (×2, процесът е
      същият) и minus@temax.bg — обща кутия (решение на Тенчо 03.12).

   Мутационна проверка (03.12.2026; всеки мутант — върху файла, после файлът
   е върнат и сверен с cmp; чистият код: exit 0, 46/46; повторен след връщането на адресите за ревизиите — същите числа):
     М1 т.1 sdPaSeesAllStores → винаги true             → 4 ❌
     М2 т.2 въпросът пак е „ВЗЕТА?“                     → 3 ❌
     М3 т.3 „📬 ПРИЕТА“ при всяка посока                 → 1 ❌
     (М4 / М5 от 03.12 бяха за двустъпковия POST — отпаднаха с Р1;
      подаването през razliki-api е под мутации в tests/razliki-r1.test.js.)
     М6 т.5 имейл в стъпката „Грешен баркод“             → 1 ❌
     М7 т.5 „(Ц. Тенева, admin)“                         → 2 ❌
   Всички — exit 1. Неуловени: няма.

   Пускане:  node tests/razliki-zatvaryane.test.js .
*/
process.env.TZ = 'Europe/Sofia';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn, ticks, fire } = H;

const WH = 'Логистичен склад Търговище';
const U = {
  store:    { id: 'u-st', email: 'karlovo@temax.bg', display_name: 'Управител Карлово', role: 'manager', store_name: 'Карлово', assigned_stores: [] },
  regional: { id: 'u-rg', email: 'reg@temax.bg', display_name: 'Регионален', role: 'admin', store_name: 'Централен офис', assigned_stores: ['Карлово'] },
  office:   { id: 'u-of', email: 'ctrl@temax.bg', display_name: 'Контролинг', role: 'accounting', store_name: 'Централен офис', assigned_stores: [] },
  viewer:   { id: 'u-vw', email: 'sn@temax.bg', display_name: 'Снабдяване', role: 'supply', store_name: 'Централен офис', assigned_stores: [] }
};
const REPS = [
  { id: 'r-k', direction: 'supplier', store_name: 'Карлово', counterpart: 'ТЕСИ ООД', document_number: 'D1', doc_date: '2026-11-20', submitted_by: 'Карлово', general_comment: '', photos: [], reviewed: true, created_at: '2026-11-20T08:00:00Z' },
  { id: 'r-v', direction: 'supplier', store_name: 'Враца', counterpart: 'ТЕСИ ООД', document_number: 'D2', doc_date: '2026-11-20', submitted_by: 'Враца', general_comment: '', photos: [], reviewed: true, created_at: '2026-11-20T08:00:00Z' },
  { id: 'r-i', direction: 'interstore', store_name: 'Карлово', counterpart: WH, document_number: 'D3', doc_date: '2026-11-20', submitted_by: 'Карлово', general_comment: '', photos: [], reviewed: true, created_at: '2026-11-20T08:00:00Z' }
];
const ln = (id, rid, store, code, extra) => Object.assign({ id, report_id: rid, store_name: store, supplier: 'ТЕСИ ООД', material_code: code,
  material_name: 'АРТ ' + id, quantity: 2, unit: 'бр', difference_category: 'wrong_barcode', type: null, status: 'new', comment: null,
  warehouse_response: null, store_response: null, attachments: [], created_at: '2026-11-20T08:00:00Z' }, extra || {});
const LINES = [
  ln('own1', 'r-k', 'Карлово', '11111'),
  ln('far1', 'r-v', 'Враца', '22222'),
  ln('wi', 'r-k', 'Карлово', '33333', { type: 'writein', status: 'pending', difference_category: 'surplus' }),
  ln('mi', 'r-k', 'Карлово', '44444', { type: 'missing', status: 'pending', difference_category: 'shortage' }),
  ln('rt', 'r-k', 'Карлово', '55555', { type: 'return', status: 'pending', difference_category: 'surplus' }),
  ln('is1', 'r-i', 'Карлово', '66666', { type: 'writein', status: 'pending', supplier: WH }),
  ln('rcv', 'r-k', 'Карлово', '77777', { type: 'writein', status: 'received', completed_by: 'x', completed_at: '2026-11-21T08:00:00Z' })
];
const pa = (id, code, lid) => ({ id, material_code: code, material_name: 'АРТ ' + code, reads_as_code: null, reads_as_name: null,
  store_action: 'за преналепяне', note: null, photos: [], valid_from: '2026-11-20', status: 'active', source: 'diff', source_line_id: lid, bulletin_on: false });
const PA = [pa('pOwn', '11111', 'own1'), pa('pFar', '22222', 'far1'), pa('pGone', '99999', 'gone1')];

const settle = async () => { for (let i = 0; i < 10; i++) await ticks(); };
const clone = x => JSON.parse(JSON.stringify(x));

/* stock_differences: като PostgREST — store_name=eq / in. (storeQ) филтрира,
   embed-ът differences_reports( закача бланката. */
function sdRoute(lines, reps) {
  return url => {
    const u = decodeURIComponent(url);
    let L = lines;
    const m = /store_name=eq\.([^&]+)/.exec(u);
    if (m) L = L.filter(l => l.store_name === m[1]);
    const mi = /store_name=in\.\(([^)]*)\)/.exec(u);
    if (mi) { const s = mi[1].split(','); L = L.filter(l => s.indexOf(l.store_name) >= 0); }
    if (/differences_reports\(/.test(u)) L = L.map(l => Object.assign({}, l, { differences_reports: reps.filter(r => r.id === l.report_id)[0] || null }));
    return L;
  };
}
function env(user, o) {
  o = o || {};
  const lines = clone(o.lines || LINES), reps = clone(o.reps || REPS);
  const h = boot({
    modules: ['bulletin.js', 'transport.js', 'stock-returns.js', 'stock-differences.js'],
    user, confirm: o.confirm === undefined ? true : o.confirm,
    data: {
      stock_differences: sdRoute(lines, reps),
      differences_reports: url => {
        const u = decodeURIComponent(url), m = /store_name=eq\.([^&]+)/.exec(u);
        return m ? reps.filter(r => r.store_name === m[1]) : reps;
      },
      stock_returns: [], product_catalog: [], suppliers: [], transport_orders: [], stock_diff_swaps: [],
      users: [], storno_notes: [], storno_note_replies: [], contacts: [{ name: WH }, { name: 'ТЕСИ ООД' }],
      problem_articles: () => clone(PA), problem_article_done: []
    }
  });
  return h;
}
async function openPa(h) {
  h.w.loadStockDiff(); await settle();
  realClick(h.w, h.doc.querySelector('button[data-sd-view="problems"]')); await settle();
}
const srcBtn = (h, pid) => h.doc.querySelector('#sd-pa-body tr[data-id="' + pid + '"] button.sd-pa-src');
const isOff = (b, title) => !!b && b.disabled && b.getAttribute('title') === title && !b.getAttribute('onclick');
const isOn = b => !!b && !b.disabled && !!b.getAttribute('onclick');

(async function run() {

  section('1. „📄 Бланката“ — ред на друг обект');
  {
    const h = env(U.store);
    await openPa(h);
    ok('обект: своят ред → активен бутон', isOn(srcBtn(h, 'pOwn')));
    ok('обект: ред на Враца (не е в sdData) → сив, „Бланката е на друг обект“', isOff(srcBtn(h, 'pFar'), 'Бланката е на друг обект'),
      srcBtn(h, 'pFar') && srcBtn(h, 'pFar').outerHTML);
    ok('обект: изтрит ред → също „на друг обект“ (от обекта не се различават)', isOff(srcBtn(h, 'pGone'), 'Бланката е на друг обект'));
    ok('обект: sdData наистина е без реда на Враца', !h.w.sdData.some(l => l.id === 'far1'));
    const r = await h.w.sdPaOpenSource('far1');
    ok('обект: пряко извикване на скока → не скача, toast „на друг обект“', r === false && h.calls.toast.slice(-1)[0] === 'Бланката е на друг обект', h.calls.toast.join(' | '));
    h.close();
  }
  {
    const h = env(U.regional);
    await openPa(h);
    ok('регионален със списък (Карлово): ред на Враца → „на друг обект“', isOff(srcBtn(h, 'pFar'), 'Бланката е на друг обект'));
    ok('регионален: ред на Карлово → активен', isOn(srcBtn(h, 'pOwn')));
    h.close();
  }
  {
    const h = env(U.office);
    await openPa(h);
    ok('офис: ред на Враца → активен (вижда всичко)', isOn(srcBtn(h, 'pFar')));
    ok('офис: изтрит ред → „Бланката е изтрита“, както досега', isOff(srcBtn(h, 'pGone'), 'Бланката е изтрита'));
    realClick(h.w, srcBtn(h, 'pFar')); await settle();
    ok('офис: клик на реда на Враца → скача към Враца', h.w.sdStoreFilter === 'Враца' && h.w.sdSearch === '22222', h.w.sdStoreFilter + ' ' + h.w.sdSearch);
    h.close();
  }
  {
    const h = env(U.viewer);
    await openPa(h);
    ok('ЦО само за преглед: ред на Враца → активен', isOn(srcBtn(h, 'pFar')));
    ok('ЦО само за преглед: изтрит → „Бланката е изтрита“', isOff(srcBtn(h, 'pGone'), 'Бланката е изтрита'));
    h.close();
  }

  section('2. sdMarkTaken — въпросът следва бутона');
  {
    const cases = [['wi', '📥 Заприходена', 'Маркирай стоката като заприходена?'],
                   ['mi', '✅ Изписана', 'Маркирай стоката като изписана?'],
                   ['rt', '✅ Върната', 'Маркирай стоката като върната?']];
    for (const [id, label, q] of cases) {
      const h = env(U.office, { confirm: false });
      h.w.sdView = 'rows';
      h.w.loadStockDiff(); await settle();
      h.w.sdView = 'rows'; h.w.sdTypeFilter = 'all'; h.w.sdFilter = 'all'; h.w.sdDirTab = 'supplier'; h.w.sdStoreFilter = ''; h.w.sdSearch = '';
      h.w.renderStockDiff(); await settle();
      const b = h.doc.querySelector('button[data-id="' + id + '"][onclick^="sdMarkTaken"]');
      if (ok(id + ': бутонът „' + label + '“ е на екрана', !!b && b.textContent.trim() === label, b && b.textContent)) {
        realClick(h.w, b); await settle();
        ok(id + ': въпросът е „' + q + '“', h.calls.confirm.slice(-1)[0] === q, h.calls.confirm.join(' | '));
        ok(id + ': отказ → няма PATCH (логиката е същата)', !h.calls.patch.some(p => /stock_differences/.test(p.url)));
      }
      h.close();
    }
    const h = env(U.office, { confirm: true });
    h.w.sdData = clone(LINES);
    h.w.sdMarkTaken('wi'); await settle();
    const p = h.calls.patch.filter(x => /stock_differences/.test(x.url)).slice(-1)[0];
    ok('съгласие → същият PATCH: status taken + completed_by/at', !!p && p.body.status === 'taken' && !!p.body.completed_by && !!p.body.completed_at, p && JSON.stringify(p.body));
    ok('… и toast „Маркирана като заприходена!“', h.calls.toast.some(t => t === '✅ Маркирана като заприходена!'), h.calls.toast.join(' | '));
    h.close();
  }

  section('3. „📬 ПРИЕТА“ в пълната редакция');
  {
    const optOf = async (id) => {
      const h = env(U.office);
      h.w.loadStockDiff(); await settle();
      h.w.openSDModal(id); await settle();
      const sel = h.doc.getElementById('sd-status');
      const o = sel && sel.querySelector('option[value="received"]');
      const res = { sel: !!sel, has: !!o, selected: !!o && o.selected };
      h.close();
      return res;
    };
    const sup = await optOf('wi');
    ok('доставчик („Заприхождаване“) → няма „📬 ПРИЕТА“', sup.sel && !sup.has, JSON.stringify(sup));
    const ist = await optOf('is1');
    ok('междускладов → „📬 ПРИЕТА“ има, не е избрана', ist.sel && ist.has && !ist.selected, JSON.stringify(ist));
    const rcv = await optOf('rcv');
    ok('ред, който ВЕЧЕ е „Приета“ (доставчик) → опцията остава и е избрана', rcv.sel && rcv.has && rcv.selected, JSON.stringify(rcv));
  }

  section('4. submitDiffReport — една заявка към razliki-api (Р1)');
  {
    const STORE = { email: 'vraca@temax.bg', display_name: 'Склад Враца', role: 'sklad', store_name: 'Враца', assigned_stores: [] };
    /* GET „последната бланка на Враца“ би върнал R-OTHER — чужда бланка. */
    const OTHER = [{ id: 'R-OTHER', direction: 'supplier', store_name: 'Враца', counterpart: 'ТЕСИ ООД', reviewed: false, photos: [], created_at: '2099-01-01T00:00:00Z' }];
    const one = async (fail, label) => {
      const h = boot({
        modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'],
        user: STORE, confirm: true, fail: fail || {},
        data: { differences_reports: OTHER, stock_differences: [], stock_returns: [], transport_orders: [],
          users: [{ store_name: 'Враца' }], contacts: [], stores: [], stock_diff_swaps: [] }
      });
      h.colors = [];
      const t0 = h.w.toast;
      h.w.toast = (msg, c) => { h.colors.push([msg, c]); t0(msg, c); };
      h.w.sdData = []; h.w.diffReports = clone(OTHER); h.w.transportOrders = [];
      h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = ''; h.w.sdDirTab = 'supplier';
      h.w.invalidateSuppliersCache && h.w.invalidateSuppliersCache();
      h.w.loadAllSuppliers = () => Promise.resolve(['ТЕСИ ООД']);
      h.w.renderStockDiff();
      realClick(h.w, btn(h.doc.getElementById('mod-stock-diff'), '📝 Подай бланка')); await settle();
      const dir = h.doc.getElementById('diff-direction');
      if (dir.value !== 'supplier') { dir.value = 'supplier'; fire(h.w, dir, 'change'); }
      await settle();
      const cp = h.doc.getElementById('diff-counterpart');
      if (cp.options.length > 1) cp.selectedIndex = 1; else cp.innerHTML = '<option>ТЕСИ ООД</option>';
      h.doc.getElementById('diff-docnum').value = '180486328';
      const ord = h.doc.getElementById('diff-order-num'); if (ord) ord.value = '4100135756';
      realClick(h.w, btn(h.doc.getElementById('diff-submit-ov'), '+ Добави артикул'));
      if (h.doc.getElementById('diff-stokova-block')) h.w.diffPendingPhotos.push({ url: 'https://x/st.pdf', name: 'st.pdf', kind: 'stokova' });
      const rows = h.doc.querySelectorAll('#diff-items .diff-item-row');
      rows[0].querySelector('.di-name').value = 'ПЛАНКА ' + label; rows[0].querySelector('.di-qty').value = '3';
      rows[1].querySelector('.di-name').value = 'ЩУЦЕР ' + label; rows[1].querySelector('.di-qty').value = '2';
      return h;
    };
    const submit = h => realClick(h.w, btn(h.doc.getElementById('diff-submit-ov'), 'Подай бланка'));
    const linePosts = h => h.calls.post.filter(p => p.table === 'stock_differences')
      .map(p => Array.isArray(p.body) ? p.body : [p.body]).reduce((a, b) => a.concat(b), []);

    /* Двете подавания тръгват едновременно — всяко със своите редове. */
    const hA = await one(null, 'A');
    const hB = await one(null, 'B');
    submit(hA); submit(hB);
    await new Promise(r => setTimeout(r, 60)); await settle(); await settle();
    const callsA = hA.calls.razliki, callsB = hB.calls.razliki;
    ok('по ЕДНА заявка report_submit на подаване', callsA.length === 1 && callsB.length === 1 && callsA[0].action === 'report_submit', JSON.stringify(callsA.map(c => c.action)));
    ok('браузърът не праща report_id / кой / статус', callsA[0] && callsA[0].lines.every(l => !('report_id' in l) && !('created_by' in l) && !('status' in l)) && !('submitted_by' in callsA[0].report) && !('reviewed' in callsA[0].report), JSON.stringify(callsA[0] && callsA[0].lines[0]));
    const LA = linePosts(hA), LB = linePosts(hB);
    const ra = hA.calls.post.filter(p => p.table === 'differences_reports')[0], rb = hB.calls.post.filter(p => p.table === 'differences_reports')[0];
    ok('бланка A: два реда, и двата с нейния report_id', !!ra && LA.length === 2 && LA.every(l => /ПЛАНКА A|ЩУЦЕР A/.test(l.material_name)), JSON.stringify(LA.map(l => l.material_name)));
    ok('бланка B: два реда, само нейните', !!rb && LB.length === 2 && LB.every(l => /ПЛАНКА B|ЩУЦЕР B/.test(l.material_name)), JSON.stringify(LB.map(l => l.material_name)));
    ok('нито един ред към чуждата R-OTHER', !LA.concat(LB).some(l => l.report_id === 'R-OTHER'));
    ok('нито един запис през /rest/v1 (всичко — via razliki-api)', hA.calls.post.concat(hB.calls.post).every(p => p.via === 'razliki-api'), JSON.stringify(hA.calls.post.map(p => p.url)));
    { const bad = hA.calls.get.concat(hB.calls.get).filter(u => /differences_reports/.test(u) && /limit=1(&|$)/.test(u)); ok('няма GET „последната бланка“ (differences_reports … limit=1)', bad.length === 0, bad.join(' ')); }
    hA.close(); hB.close();

    /* Грешка на сървъра (транзакцията пада): нищо записано, червен toast, формата остава. */
    {
      const h = await one({ POST: { url: /differences_reports\?via=razliki-api/, status: 500, body: { ok: false, message: 'boom' } } }, 'E');
      submit(h);
      await new Promise(r => setTimeout(r, 40)); await settle();
      ok('грешка: нито бланка, нито редове', h.calls.post.length === 0, JSON.stringify(h.calls.post));
      const red = h.colors.filter(c => c[1] === '#dc2626');
      ok('грешка: червен toast с причината', red.length === 1 && /Грешка при запис на бланката: boom/.test(red[0][0]), JSON.stringify(h.colors));
      ok('грешка: формата е отворена и попълнена', !!h.doc.getElementById('diff-submit-ov') && h.doc.querySelector('#diff-items .di-name').value === 'ПЛАНКА E');
      h.close();
    }
  }

  section('5. Без имена и @temax.bg — Наръчник и „Кой какво получава“');
  {
    const NAMES = /Павлова|Тенева|Желязков|Шикова|Василева|Туджарова|Симеонова|Филев|Цвети|Цветелина|Миглена|Жеко|Тенчо|Васка|\b[А-Я]\.\s?[А-Я][а-я]{2,}/;
    const MAIL_OK = ['minus@temax.bg']; /* обща кутия, не човек */
    const mails = s => (String(s).match(/[A-Za-z0-9._-]*@temax\.bg/g) || []).filter(m => MAIL_OK.indexOf(m) < 0);
    const h = boot({ modules: ['handbook.js', 'docs.js', 'admin.js'], user: U.office, data: {} });
    h.w.renderHandbook();
    const all = h.w.HB_SAP.concat(h.w.HB_PROC);
    all.forEach(it => { const hd = h.doc.querySelector('#hbc-' + it.id + ' .hb-card-hd'); if (hd) realClick(h.w, hd); });
    const opened = h.doc.querySelectorAll('#mod-handbook .hb-card-body').length;
    ok('Наръчник: всички карти са отворени с клик', opened === all.length, opened + '/' + all.length);
    /* Изрични изключения (решение на Тенчо 03.12.2026), всяко — точният низ:
       · адресите на счетоводителите за ревизиите (ZINVCHECK и РЕВИЗИИ, ×2) —
         обектите реално пращат на тях, процесът не е сменен;
       · minus@temax.bg — обща кутия (MAIL_OK горе).
       Махат се от текста ПРЕДИ проверката, точно 2 пъти — нов адрес някъде
       другаде пак гърми. */
    const REV_MAILS = 'l.vasileva / n.tudjarova / a.simeonova @temax.bg';
    const raw = h.doc.getElementById('mod-handbook').textContent;
    ok('Наръчник: адресите за ревизиите са на мястото си — точно 2 пъти', raw.split(REV_MAILS).length - 1 === 2, raw.split(REV_MAILS).length - 1);
    const txt = raw.split(REV_MAILS).join('');
    ok('Наръчник: без собствени имена', !NAMES.test(txt), (txt.match(NAMES) || [])[0]);
    ok('Наръчник: без @temax.bg (извън адресите за ревизиите и minus@)', mails(txt).length === 0, mails(txt).join(', '));
    ok('Наръчник: грешен баркод — бланка в Разлики с „🏷️ Грешен баркод“ и „Чете се като“', /„Разлики“ с категория „🏷️ Грешен баркод“/.test(txt) && txt.indexOf('Чете се като') >= 0);
    ok('Наръчник: „сигнализирай ЦО (група „Разлики — към ЦО“)“ — два пъти', (txt.match(/сигнализирай ЦО \(група „Разлики — към ЦО“\)/g) || []).length === 2);
    const who = h.w.WHO_BROWSER_MAILS.map(m => [m.mail, m.on, m.who].join(' ')).join('\n');
    ok('Кой какво получава: без собствени имена', !NAMES.test(who), (who.match(NAMES) || [])[0]);
    ok('Кой какво получава: без @temax.bg', mails(who).length === 0 && who.indexOf('@temax') < 0, mails(who).join(', '));
    ok('Кой какво получава: „✉️ Изпрати" (Контролинг, admin)', who.indexOf('„✉️ Изпрати" (Контролинг, admin)') >= 0);
    h.close();
  }

  report();
})();
