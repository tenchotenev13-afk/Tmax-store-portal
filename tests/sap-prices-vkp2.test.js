/* Администрация → „SAP каталог“ → „💶 Цени (VKP2)“ (06.11.2026, сесия
   sap-prices-vkp2). Истински .xlsx през SheetJS (node_modules/xlsx, същият dist
   като в портала), истински клик по бутона и change на файловото поле.

   Заковано:
     1. колоните — по име (разбъркан ред); VKP0 срещу VKA0;
     2. няколко периода → валидният днес с най-късно „Валиден от“; точно днес
        (от / до) — да; бъдещ / изтекъл → не (брои се „без валидна цена днес“);
     3. цена = Сума / Ценова единица (≠ 1); дати като Excel дати, вкл. 31.12.9999,
        и като текст;
     4. запис само през spravochnici-api (catalog_prices_batch; от С2,
        09.12.2026 — функцията вика rpc/catalog_set_sale_prices със service
        ключа), по порции; пряко rpc от браузъра → 0; непознат
        материал → пропуснат и броен (НЕ се създава); нито един POST/PATCH към
        product_catalog;
     5. липсваща колона → грешка, нула заявки;
     6. паднала порция → червено и брой незаписани, НЕ „Готово“;
     7. бутонът — само за admin; редът „Цени: обновени …“.

   Мутационна проверка (06.11.2026) — всеки вариант пуснат и паднал:
     P1 без филтъра VKP0 (и VKA0 влиза)                 → пада
     P2 при няколко периода — първият, не най-късният    → пада
     P3 без проверката „до ≥ днес“ (изтеклият влиза)     → пада
     P4 цена = Сума (без делене на Ценова единица)       → пада
     P5 паднала порция се брои като успех                → пада
     P6 липсваща колона не спира импорта                  → пада

   04.12.2026, сесия vkp2-porcii-timeout — порциите са по 500 (бяха 2000) и
   паднала порция се праща пак: до VKP_TRIES = 3 опита общо, пауза
   VKP_RETRY_MS = 1500 мс (в теста паузата е 0 — VKP_RETRY_MS се подменя, за да
   не се чака). Съзнателно сменено очакване в т.3: при една ВИНАГИ падаща
   порция заявките вече не са 3, а 5 (1 + 3 опита на втората + 1) — старото
   „трите порции са опитани“ (db.rpc === 3) значеше „без повторен опит“.
   Ново: т.3б (пада веднъж → минава на втория опит, „Готово“, цените записани
   веднъж), прогресът „повторен опит 2/3“ и „3/3“, т.5 (1200 реда при
   подразбиране → 3 заявки 500/500/200), стойностите по подразбиране.

   Мутационна проверка (04.12.2026) — всеки вариант пуснат и паднал:
     M1 без повторен опит (VKP_TRIES не се гледа, 1 опит)  → пада
     M2 опитите не спират на третия (4 опита)              → пада
     M3 паднала порция (след 3 опита) се брои за записана  → пада
     M4 VKP_BATCH остава 2000                               → пада
     M5 без „повторен опит N/3“ в прогреса                  → пада

   09.12.2026, сесия spravochnici-s2 — записът е през spravochnici-api
   (catalog_prices_batch: rows, uploaded_at, import_id, part/parts/total);
   пряко rpc/catalog_set_sale_prices от браузъра се брои (db.direct) и трябва
   да е 0. Съзнателно сменено очакване в т.3: текстът на грешката в отчета
   вече започва с „порция N — <статус>: “.
   Не се хваща: самата пауза от 1500 мс (в теста е 0; проверява се само
   стойността на VKP_RETRY_MS) — дали setTimeout наистина чака, не е заковано.
   Пускане:  node tests/sap-prices-vkp2.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, fire, ok, section, report, ticks } = H;

const ROOT = process.argv[2] || path.join(__dirname, '..');
const XLSX_SRC = fs.readFileSync(path.join(ROOT, 'node_modules', 'xlsx', 'dist', 'xlsx.full.min.js'), 'utf8');
const NX = require(path.resolve(ROOT, 'node_modules', 'xlsx'));
const TODAY = '2026-11-06';
const ADMIN = { id: 'u-a', email: 'ten.tenev@temax.bg', display_name: 'Тенчо Тенев', role: 'admin', store_name: 'Централен офис' };
const ACC = { id: 'u-c', email: 'acc@temax.bg', display_name: 'Счетоводство', role: 'accounting', store_name: 'Централен офис' };
const CATALOG = ['10001', '10002', '10003', '10004', '10005', '10006', '10007', '10008', '10009'];

/* Заглавията — в разбъркан ред спрямо истинския VKP2 (колоните са по име). */
const HEAD = ['Описание на материал', 'Вид условие', 'Ед. за измерв. прод.', 'Сума', 'Търг. организация', 'Канал за дистрибуция',
  'Завод', 'Вид ценоразпис', 'Валута на документ', 'Валидна до', 'Валиден от', 'Валута', 'Единица на условие', 'Ценова единица',
  'Материал', 'Таблица', 'Ниво на калкулация', 'Източн', 'Промоция', 'Индекс'];
const D = (y, m, d) => new Date(y, m - 1, d);
const END = D(9999, 12, 31);
function row(mat, kind, sum, per, unit, from, to) {
  const o = { 'Материал': mat, 'Описание на материал': 'АРТ ' + mat, 'Ед. за измерв. прод.': unit, 'Сума': sum, 'Търг. организация': 5500,
    'Канал за дистрибуция': 10, 'Завод': 5502, 'Вид ценоразпис': '', 'Валута на документ': 'EUR', 'Валиден от': from, 'Валидна до': to,
    'Валута': 'EUR', 'Ценова единица': per, 'Единица на условие': unit, 'Вид условие': kind, 'Таблица': 'A073',
    'Ниво на калкулация': '', 'Източн': '', 'Промоция': '', 'Индекс': '' };
  return HEAD.map(h => o[h]);
}
const ROWS = [
  row(10001, 'VKP0', 12.5, 1, 'ST', D(2026, 1, 1), END),          /* → 12.5 */
  row(10001, 'VKA0', 99, 1, 'ST', D(2026, 1, 1), END),            /* VKA0 — не */
  row(10002, 'VKP0', 9, 1, 'ST', D(2025, 1, 1), D(2025, 12, 31)), /* изтекъл */
  row(10002, 'VKP0', 10, 1, 'ST', D(2026, 1, 1), END),            /* по-ранен валиден — не (стои ПРЕДИ) */
  row(10002, 'VKP0', 11, 1, 'ST', D(2026, 10, 1), END),           /* най-късен валиден → 11 */
  row(10002, 'VKP0', 10.5, 1, 'ST', D(2026, 3, 1), END),          /* по-ранен, но по-долу — не */
  row(10003, 'VKP0', 5, 1, 'ST', D(2026, 12, 1), END),            /* само бъдещ → без цена */
  row(10004, 'VKP0', 5, 1, 'ST', D(2024, 1, 1), D(2026, 11, 5)),  /* изтекъл вчера → без цена */
  row(10005, 'VKP0', 250, 100, 'M', D(2026, 1, 1), END),          /* 250 / 100 → 2.5 */
  row(10006, 'VKA0', 7, 1, 'ST', D(2026, 1, 1), END),             /* само VKA0 → нищо */
  row(99999, 'VKP0', 3, 1, 'ST', D(2026, 1, 1), END),             /* непознат */
  row('10007', 'VKP0', '4,75', 1, 'ST', '01.03.2026', '31.12.9999'), /* текстови дати и запетая */
  row(10008, 'VKP0', 8, 1, 'ST', D(2026, 11, 6), END),            /* от = днес → да */
  row(10009, 'VKP0', 9, 1, 'ST', D(2026, 1, 1), D(2026, 11, 6))   /* до = днес → да */
];
function xlsxBuf(head, rows) {
  const ws = NX.utils.aoa_to_sheet([head].concat(rows), { cellDates: true });
  const wb = NX.utils.book_new(); NX.utils.book_append_sheet(wb, ws, 'Sheet1');
  return NX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

function install(h, db) {
  h.w.fetch = function (url, init) {
    const m = ((init && init.method) || 'GET').toUpperCase();
    const u = String(url);
    const q = decodeURIComponent(u.split('?')[1] || '');
    const body = init && init.body ? JSON.parse(init.body) : null;
    db.log.push({ m, u, q, body });
    const resp = (status, b, hdr) => {
      const t = b == null ? '' : JSON.stringify(b);
      return Promise.resolve({ ok: status < 300, status, headers: { get: k => (hdr || {})[String(k).toLowerCase()] || null },
        json: () => t ? Promise.resolve(JSON.parse(t)) : Promise.reject(new SyntaxError('empty')), text: () => Promise.resolve(t) });
    };
    if (/\/rpc\/catalog_set_sale_prices/.test(u)) { db.direct++; return resp(401, { message: 'permission denied for function catalog_set_sale_prices' }); }
    if (/\/functions\/v1\/spravochnici-api/.test(u) && body && body.action === 'catalog_prices_batch') {
      db.rpc++;
      const pe = h.doc.getElementById('vkp-progress');
      db.progAt.push(pe ? pe.textContent : '');
      const rows = body.rows || [];
      db.sizes.push(rows.length);
      if (db.failCalls.indexOf(db.rpc) >= 0) return resp(500, { message: 'порция падна (заявка ' + db.rpc + ')' });
      const known = rows.filter(r => CATALOG.indexOf(r.sap_code) >= 0);
      known.forEach(r => { db.prices[r.sap_code] = r; db.writes[r.sap_code] = (db.writes[r.sap_code] || 0) + 1; });
      return resp(200, { ok: true, updated: known.length, unknown: rows.filter(r => CATALOG.indexOf(r.sap_code) < 0).map(r => r.sap_code) });
    }
    if (/\/product_catalog/.test(u)) {
      if (m === 'HEAD') return resp(200, null, { 'content-range': /sale_price_uploaded_at=eq/.test(q) ? '0-0/' + Object.keys(db.prices).length : '0-0/107213' });
      if (m === 'GET' && /sale_price_uploaded_at=not\.is\.null/.test(q)) return resp(200, db.statAt ? [{ sale_price_uploaded_at: db.statAt }] : []);
      if (m === 'GET') return resp(200, [{ sap_code: '10001' }]);
      return resp(405, { message: 'product_catalog се пише само през rpc' });
    }
    return resp(200, []);
  };
}
function env(user, o) {
  o = o || {};
  const h = boot({ modules: ['admin.js'], user, data: {} });
  h.w.eval(XLSX_SRC);
  h.w.today = () => TODAY;
  const db = { log: [], rpc: 0, direct: 0, prices: {}, writes: {}, sizes: [], progAt: [], failCalls: o.failCalls || [], statAt: o.statAt || null };
  install(h, db);
  if (o.batch) h.w.VKP_BATCH = o.batch;
  h.w.VKP_RETRY_MS = 0;   /* паузата между опитите — без чакане в теста */
  return { h, db };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function settle(h) { for (let i = 0; i < 6; i++) { await wait(20); await ticks(); } }
async function upload(h, buf, name) {
  const btn = h.doc.getElementById('vkp-btn');
  realClick(h.w, btn, '💶 Цени (VKP2)');
  const inp = h.doc.getElementById('vkp-file');
  const file = new h.w.File([new Uint8Array(buf)], name || 'VKP2.XLSX');
  Object.defineProperty(inp, 'files', { value: [file], configurable: true });
  fire(h.w, inp, 'change');
  for (let i = 0; i < 200; i++) { await wait(15); if (h.w.vkpLastReport && !h.w.vkpBusy) break; if (h.doc.getElementById('vkp-error')) break; }
  await settle(h);
}
const txt = (h, id) => { const e = h.doc.getElementById(id); return e ? e.textContent : null; };
const isPrice = x => /\/functions\/v1\/spravochnici-api/.test(x.u) && x.body && x.body.action === 'catalog_prices_batch';
const catWrites = db => db.log.filter(x => /\/product_catalog/.test(x.u) && x.m !== 'GET' && x.m !== 'HEAD');

(async function run() {
  section('1. Пълен импорт — admin, истински файл и клик');
  {
    const { h, db } = env(ADMIN, { batch: 3 });
    h.w.loadCatalogAdmin(); await settle(h);
    ok('бутонът „💶 Цени (VKP2)“ е в картата', !!h.doc.getElementById('vkp-btn') && txt(h, 'vkp-btn') === '💶 Цени (VKP2)');
    await upload(h, xlsxBuf(HEAD, ROWS));
    const p = db.prices;
    ok('VKP0, не VKA0: 10001 → 12.5', p['10001'] && p['10001'].price === 12.5, JSON.stringify(p['10001']));
    ok('10006 (само VKA0) — не е пипнат', !p['10006']);
    ok('няколко периода → валидният днес с най-късно „Валиден от“: 10002 → 11 от 2026-10-01', p['10002'] && p['10002'].price === 11 && p['10002'].valid_from === '2026-10-01', JSON.stringify(p['10002']));
    ok('само бъдещ (10003) → не', !p['10003']);
    ok('изтекъл вчера (10004) → не', !p['10004']);
    ok('Ценова единица 100: 250 / 100 → 2.5, единица M', p['10005'] && p['10005'].price === 2.5 && p['10005'].unit === 'M', JSON.stringify(p['10005']));
    ok('текстови дати и „4,75“ → 4.75 от 2026-03-01', p['10007'] && p['10007'].price === 4.75 && p['10007'].valid_from === '2026-03-01', JSON.stringify(p['10007']));
    ok('„Валиден от“ = днес → да', !!p['10008']);
    ok('„Валидна до“ = днес → да', !!p['10009']);
    ok('31.12.9999 като Excel дата се чете (10001 е валиден)', !!p['10001']);
    const sent = db.log.filter(isPrice);
    ok('запис само през spravochnici-api, по порции (7 реда по 3 → 3 заявки); пряко rpc — 0', sent.length === 3 && sent.every(x => x.m === 'POST') && db.direct === 0, sent.length + ' / пряко ' + db.direct);
    ok('всяка порция носи едно и също uploaded_at', new Set(sent.map(x => x.body.uploaded_at)).size === 1);
    ok('редът: sap_code, price, unit, valid_from', sent[0] && Object.keys(sent[0].body.rows[0]).sort().join(',') === 'price,sap_code,unit,valid_from');
    ok('един import_id, part 1..3, parts 3, total 7', new Set(sent.map(x => x.body.import_id)).size === 1 && sent.map(x => x.body.part).join(',') === '1,2,3' && sent.every(x => x.body.parts === 3 && x.body.total === 7),
      JSON.stringify(sent.map(x => [x.body.part, x.body.parts, x.body.total])));
    ok('нито един POST / PATCH към product_catalog', catWrites(db).length === 0, JSON.stringify(catWrites(db).map(x => x.m)));
    ok('прочетени редове 14', txt(h, 'vkp-r-read') === 'Прочетени редове: 14', txt(h, 'vkp-r-read'));
    ok('VKP0 — 12', txt(h, 'vkp-r-vkp0') === 'VKP0: 12', txt(h, 'vkp-r-vkp0'));
    ok('обновени цени — 6 (7 избрани минус непознатия)', txt(h, 'vkp-r-updated') === 'Обновени цени: 6', txt(h, 'vkp-r-updated'));
    ok('без валидна цена днес — 2 (10003, 10004)', txt(h, 'vkp-r-novalid') === 'Без валидна цена днес: 2', txt(h, 'vkp-r-novalid'));
    ok('непознати — 1, с кода 99999', /Непознати материали \(няма ги в каталога\): 1 — 99999/.test(txt(h, 'vkp-r-unknown') || ''), txt(h, 'vkp-r-unknown'));
    ok('грешки — 0', txt(h, 'vkp-r-errors') === 'Грешки: 0', txt(h, 'vkp-r-errors'));
    ok('„✅ Готово“, без червено', !!h.doc.getElementById('vkp-done') && !h.doc.getElementById('vkp-error'));
    h.close();
  }

  section('2. Липсваща колона → грешка, нищо не се пише');
  {
    const { h, db } = env(ADMIN);
    h.w.loadCatalogAdmin(); await settle(h);
    const cut = HEAD.indexOf('Ценова единица');
    await upload(h, xlsxBuf(HEAD.filter((_, i) => i !== cut), ROWS.map(r => r.filter((_, i) => i !== cut))));
    ok('червена грешка „Липсва колона: Ценова единица“', (txt(h, 'vkp-error') || '').indexOf('Липсва колона: Ценова единица') >= 0, txt(h, 'vkp-error'));
    ok('нула заявки към rpc', db.rpc === 0);
    ok('нито „Готово“', !h.doc.getElementById('vkp-done'));
    h.close();
  }

  section('3. Паднала порция → червено и брой незаписани');
  {
    /* втората порция пада и на трите опита: заявки 2, 3, 4 */
    const { h, db } = env(ADMIN, { batch: 3, failCalls: [2, 3, 4] });
    h.w.loadCatalogAdmin(); await settle(h);
    await upload(h, xlsxBuf(HEAD, ROWS));
    ok('заявките са точно 5: 1 + 3 опита на втората + 1 (беше 3 — без повторен опит)', db.rpc === 5, db.rpc);
    ok('размери на заявките 3,3,3,3,1', db.sizes.join(',') === '3,3,3,3,1', db.sizes.join(','));
    ok('прогресът при втория опит: „повторен опит 2/3“', /повторен опит 2\/3/.test(db.progAt[2] || ''), db.progAt[2]);
    ok('прогресът при третия опит: „повторен опит 3/3“', /повторен опит 3\/3/.test(db.progAt[3] || ''), db.progAt[3]);
    ok('първият опит — без „повторен опит“', !/повторен/.test(db.progAt[0] + db.progAt[1]), db.progAt[1]);
    ok('първа и трета порция са записани (10001, 10002, 10005 / 10009)', !!(db.prices['10001'] && db.prices['10002'] && db.prices['10005'] && db.prices['10009']), Object.keys(db.prices).join(','));
    ok('редовете от падналата порция НЕ са записани (10007, 10008)', !db.prices['10007'] && !db.prices['10008'], Object.keys(db.prices).join(','));
    ok('в отчета — грешката от последния опит (заявка 4)', /порция падна \(заявка 4\)/.test(txt(h, 'vkp-r-errors') || ''), txt(h, 'vkp-r-errors'));
    ok('червено „Незаписани 3 цени (1 порции с грешка)“', (txt(h, 'vkp-error') || '').indexOf('Незаписани 3 цени (1 порции с грешка)') >= 0, txt(h, 'vkp-error'));
    ok('НЕ „Готово“', !h.doc.getElementById('vkp-done'));
    ok('в отчета грешките са червени и с текста', /3 незаписани \(порция 2 — 500: порция падна/.test(txt(h, 'vkp-r-errors') || '') && /dc2626/.test(h.doc.getElementById('vkp-r-errors').getAttribute('style') || ''), txt(h, 'vkp-r-errors'));
    ok('обновени — само от минаналите порции (4 от познатите)', txt(h, 'vkp-r-updated') === 'Обновени цени: 4', txt(h, 'vkp-r-updated'));
    ok('червен тоаст', h.calls.toast.some(t => /частично/.test(t)));
    h.close();
  }

  section('3б. Порция пада веднъж → минава на втория опит');
  {
    const { h, db } = env(ADMIN, { batch: 3, failCalls: [2] });
    h.w.loadCatalogAdmin(); await settle(h);
    await upload(h, xlsxBuf(HEAD, ROWS));
    ok('заявките са точно 4: 1 + 2 опита на втората + 1', db.rpc === 4, db.rpc);
    ok('прогресът при втория опит: „повторен опит 2/3“', /повторен опит 2\/3/.test(db.progAt[2] || ''), db.progAt[2]);
    ok('„✅ Готово — обновени 6 цени.“, без червено', txt(h, 'vkp-done') === '✅ Готово — обновени 6 цени.' && !h.doc.getElementById('vkp-error'), txt(h, 'vkp-done'));
    ok('0 незаписани — „Грешки: 0“', txt(h, 'vkp-r-errors') === 'Грешки: 0', txt(h, 'vkp-r-errors'));
    ok('всяка цена е записана точно веднъж', Object.keys(db.writes).length === 6 && Object.values(db.writes).every(n => n === 1), JSON.stringify(db.writes));
    ok('опитите носят едно и също uploaded_at', new Set(db.log.filter(isPrice).map(x => x.body.uploaded_at)).size === 1);
    ok('без червен тоаст', !h.calls.toast.some(t => /частично/.test(t)));
    h.close();
  }

  section('5. По подразбиране: порция 500, 3 опита, пауза 1500 мс; 1200 реда → 500/500/200');
  {
    const h0 = boot({ modules: ['admin.js'], user: ADMIN, data: {} });
    ok('VKP_BATCH = 500, VKP_TRIES = 3, VKP_RETRY_MS = 1500', h0.w.VKP_BATCH === 500 && h0.w.VKP_TRIES === 3 && h0.w.VKP_RETRY_MS === 1500,
      [h0.w.VKP_BATCH, h0.w.VKP_TRIES, h0.w.VKP_RETRY_MS].join(','));
    h0.close();
    const { h, db } = env(ADMIN);
    const many = [];
    for (let k = 0; k < 1200; k++) many.push(row(String(200000 + k), 'VKP0', 1, 1, 'ST', '01.01.2026', '31.12.9999'));   /* текст: Date от Node не е Date на прозореца */
    const r = await h.w.vkpImportAoa([HEAD].concat(many), 'много.xlsx');
    ok('1200 реда → точно 3 заявки', db.rpc === 3, db.rpc);
    ok('размери 500 / 500 / 200', db.sizes.join(',') === '500,500,200', db.sizes.join(','));
    ok('отчетът: 0 незаписани, 1200 непознати', r && r.failedRows === 0 && r.unknown === 1200, r && JSON.stringify({ f: r.failedRows, u: r.unknown }));
    await settle(h);
    h.close();
  }

  section('4. Кой вижда бутона; редът „Цени: обновени …“');
  {
    const at = '2026-11-06T13:05:00.000Z';
    const { h, db } = env(ADMIN, { statAt: at });
    db.prices = { a: 1, b: 1, c: 1 };
    h.w.loadCatalogAdmin(); await settle(h);
    const d = new Date(at), pad = n => String(n).padStart(2, '0');
    const want = 'Цени: обновени ' + pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ', 3 артикула';
    ok('admin: „' + want + '“', txt(h, 'vkp-stat') === want, txt(h, 'vkp-stat'));
    h.close();
    const e2 = env(ACC);
    e2.h.w.loadCatalogAdmin(); await settle(e2.h);
    ok('accounting: без бутон', !e2.h.doc.getElementById('vkp-btn'));
    const r = await e2.h.w.vkpImportAoa([HEAD].concat(ROWS), 'x');
    ok('accounting: пряко извикване → нищо, нула заявки', r === null && e2.db.rpc === 0);
    e2.h.close();
  }

  report();
})();
