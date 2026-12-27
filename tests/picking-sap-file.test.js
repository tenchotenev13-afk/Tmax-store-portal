/* „📦 Пикинг" — „📤 Файл за SAP" (Excel за ZSTR + колона ПАЛЕТ) и кодът на
   единица на етикета и описа. Интеграционно, в реда от index.html, с истински
   клик по #pk-sap-file. Листът се прави от истинския пакет xlsx; подменен е
   само writeFile, който хваща книгата вместо да сваля.

   Мутационна проверка (27.12.2026) — всеки вариант е пуснат:
     М1 qty_picked на реда вместо item.qty → пада
     М2 без филтъра за тръгнал транспорт → пада
     М3 P и C разменени → пада
     М4 влизат и отворените единици → пада
     М5 транспортът „Товари се“ не влиза → пада
     М6 без confirm при несъбран обект → пада
     М7 RSHOP и SSHOP разменени → пада
     М8 „СТАТУС“ без интервала → пада
     М9 ред с qty 0 влиза → пада
     М10 паднало четене на транспортите не спира → пада
     М11 единиците от екрана, без ново четене → пада
     М12 без подредба по line_no → пада
*/
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const X = require('xlsx');
const { boot, realClick, btn, ok, section, report, ticks } = H;

const TG = 'Логистичен склад Търговище', DB = 'Логистичен склад Добрич';
const TENCHO = { email: 'ten.tenev@temax.bg', display_name: 'Тенчо', role: 'admin', store_name: 'Централен офис' };
const RED = '#dc2626', YELLOW = '#d97706', GREEN = '#16a34a';
const DAY = '2026-12-09';

const line = (id, store, code, qty, line_no, extra) => Object.assign({ id, batch_id: 'b1', warehouse: TG, store_name: store,
  sap_code: code, product_name: 'ИМЕ ' + code, unit: 'БР', qty_requested: qty, supply_group: null, sap_order: null, sap_item: null,
  line_no, status: 'picked', qty_picked: null, comment: null, done_by: 'Тенчо', done_at: null, created_at: '2026-12-09T08:00:00Z' }, extra || {});
const unit = (id, kind, no, extra) => Object.assign({ id, warehouse: TG, store_name: 'Сливен', kind, no, created_on: DAY, status: 'closed',
  shipment_id: null, created_by: 'Тенчо', closed_at: '2026-12-09T10:00:00Z', created_at: '2026-12-09T09:00:00Z' }, extra || {});
const item = (pallet_id, line_id, qty) => ({ id: pallet_id + '-' + line_id, pallet_id, line_id, qty, qty_received: null, receive_comment: null, created_at: '2026-12-09T09:30:00Z' });

/* Сливен, събрано: L1 (взето 30) е в палет 1 (10) и палет 2 (20). */
function clean() {
  return {
    lines: [line('L1', 'Сливен', '13456', 40, 5, { qty_picked: 30 }), line('L2', 'Сливен', '64694', 7, 2), line('L3', 'Сливен', 'AB-77', 2.5, 9)],
    pallets: [unit('C1', 'carton', 1), unit('P2', 'pallet', 2), unit('B1', 'bulk', 1), unit('P1', 'pallet', 1)],
    items: [item('P1', 'L1', 10), item('P1', 'L2', 7), item('P2', 'L1', 20), item('B1', 'L3', 1.5), item('C1', 'L3', 1)],
    ships: []
  };
}
function env(db, o) {
  o = o || {};
  const h = boot({ modules: ['stock-returns.js', 'loading.js', 'transfers.js', 'picking.js'], user: TENCHO, data: {}, confirm: o.confirm });
  db.log = [];
  const resp = body => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))), text: () => Promise.resolve(JSON.stringify(body)) });
  h.w.fetch = (url, init) => {
    const m = ((init && init.method) || 'GET').toUpperCase(), u = String(url);
    const tbl = (u.match(/\/rest\/v1\/([a-z_]+)/) || [])[1], q = decodeURIComponent(u.split('?')[1] || '');
    db.log.push({ m, tbl, q });
    const inn = c => ((q.match(new RegExp('(?:^|&)' + c + '=in\\.\\(([^)]*)\\)')) || [])[1] || '').split(',').filter(Boolean);
    if (m !== 'GET' || /offset=[1-9]/.test(q)) return resp([]);
    if (tbl === 'app_settings') return resp([{ key: 'picking_users', value: TENCHO.email }]);
    if (tbl === 'picking_batches') return resp([{ id: 'b1', warehouse: TG, source: 'planned', file_name: 'a.xlsx', uploaded_at: new Date().toISOString() }]);
    if (tbl === 'picking_lines') return resp(db.lines.filter(l => inn('batch_id').includes(l.batch_id) || inn('id').includes(l.id)));
    if (tbl === 'picking_pallets') return resp(db.pallets);
    if (tbl === 'picking_pallet_items') return resp(db.items.filter(i => inn('pallet_id').includes(i.pallet_id)));
    if (tbl === 'picking_shipments' && db.failShips) return Promise.resolve({ ok: false, status: 500, headers: { get: () => null }, json: () => Promise.resolve({ message: 'x' }), text: () => Promise.resolve('x') });
    if (tbl === 'picking_shipments') return resp(db.ships.filter(s => inn('id').includes(s.id)));
    return resp([]);
  };
  h.toasts = [];
  h.w.toast = (m, c) => { h.toasts.push({ m: String(m), c: c || '' }); };
  h.files = [];
  h.w.XLSX = { utils: X.utils, writeFile: (wb, name) => h.files.push({ wb, name }) };
  h.w.qrcode = () => ({ addData() {}, make() {}, getModuleCount: () => 21, isDark: () => false });
  return h;
}
const $ = (h, id) => h.doc.getElementById(id);
const last = h => h.toasts[h.toasts.length - 1] || { m: '', c: '' };
const J = JSON.stringify;
async function open(h, store) {
  h.w.pkWarehouse = TG; h.w.pkStore = store || 'Сливен';
  await h.w.loadPicking(); await ticks(10);
}
async function click(h) { realClick(h.w, $(h, 'pk-sap-file')); await ticks(15); }
const sheet = h => h.files[0].wb.Sheets[h.files[0].wb.SheetNames[0]];
const aoa = h => X.utils.sheet_to_json(sheet(h), { header: 1, raw: true });
const body = h => aoa(h).slice(4);

(async function run() {

  section('1. Кодът на единица');
  {
    const h = env(clean()), c = p => h.w.pkUnitCode(Object.assign({ warehouse: TG, store_name: 'Сливен', kind: 'pallet', no: 1, created_on: DAY }, p));
    ok('палет: 5-13-261209-P1', c({}) === '5-13-261209-P1', c({}));
    ok('насип: …-B2', c({ kind: 'bulk', no: 2 }) === '5-13-261209-B2', c({ kind: 'bulk', no: 2 }));
    ok('кашон: …-C12', c({ kind: 'carton', no: 12 }) === '5-13-261209-C12', c({ kind: 'carton', no: 12 }));
    ok('склад Добрич: 18-…', c({ warehouse: DB }) === '18-13-261209-P1', c({ warehouse: DB }));
    ok('непознат обект / склад → \'\'', c({ store_name: 'Тест' }) === '' && c({ warehouse: 'Няма такъв' }) === '');
  }

  section('2. Файлът — заглавни редове, редове, типове');
  {
    const db = clean(), h = env(db);
    await open(h);
    const b = $(h, 'pk-sap-file');
    ok('бутонът е <button class="btn btn-sm"> веднага след „🏷 Етикети"', b && b.tagName === 'BUTTON' && b.className === 'btn btn-sm' && b.previousElementSibling.id === 'pk-labels');
    await click(h);
    ok('един файл, един лист, без confirm (събрано)', h.files.length === 1 && h.files[0].wb.SheetNames.length === 1 && h.calls.confirm.length === 0, J(h.toasts));
    const a = aoa(h);
    ok('ред 1', J(a[0]) === J(['КАЧВА СЕ В ZSTR']), J(a[0]));
    ok('ред 2', J(a[1]) === J(['1 КЛИНТСКА/ 2 ЦЕНТРАЛНО/3 НАЛИЧНОСТ/5 БРОШУРА', 'КОЙ ОБЕКТ ИСКА', 'КОЙ ДАВА', 'МАТЕРИАЛ', 'КОЛИЧЕСТВО', 'ПАЛЕТ']), J(a[1]));
    ok('ред 3 — „СТАТУС " с интервала', J(a[2]) === J(['СТАТУС ']), J(a[2]));
    ok('ред 4', J(a[3]) === J(['RTYPE', 'RSHOP', 'SSHOP', 'MATNR', 'MENGE', 'PALLET']), J(a[3]));
    ok('редовете: по единица (палет, насип, кашон; №), вътре по line_no; MENGE от единицата', J(body(h)) === J([
      [2, 13, 5, 64694, 7, '5-13-261209-P1'],
      [2, 13, 5, 13456, 10, '5-13-261209-P1'],
      [2, 13, 5, 13456, 20, '5-13-261209-P2'],
      [2, 13, 5, 'AB-77', 1.5, '5-13-261209-B1'],
      [2, 13, 5, 'AB-77', 1, '5-13-261209-C1']]), J(body(h)));
    const s = sheet(h);
    ok('клетките: числа A–E, текст F; код с букви — текст', ['A5', 'B5', 'C5', 'D5', 'E5'].every(k => s[k].t === 'n') && s.F5.t === 's' && s.D8.t === 's');
    ok('листът е точно 6 колони × 9 реда', s['!ref'] === 'A1:F9', s['!ref']);
    ok('име ZSTR-13-<днес>.xlsx', h.files[0].name === 'ZSTR-13-' + h.w.today().replace(/-/g, '') + '.xlsx', h.files[0].name);
    ok('зелен toast: 4 единици, 5 реда', last(h).m === 'Файл за SAP: 4 единици, 5 реда' && last(h).c === GREEN, J(last(h)));
    ok('нищо не се записва', db.log.every(x => x.m === 'GET'));
  }

  section('3. Какво не влиза; транспорт; confirm');
  function mixed() {
    const db = clean();
    db.lines.push(line('L4', 'Сливен', '111', 5, 11), line('L5', 'Сливен', '222', 5, 12, { status: 'skipped', comment: 'няма' }),
      line('L6', 'Сливен', '333', 5, 13), line('L7', 'Сливен', '444', 5, 14), line('L8', 'Сливен', '555', 5, 15), line('R1', 'Раднево', '666', 5, 16));
    db.pallets.push(unit('P3', 'pallet', 3, { status: 'open' }), unit('P4', 'pallet', 4, { shipment_id: 'S-dep' }),
      unit('P5', 'pallet', 5, { shipment_id: 'S-load' }), unit('P6', 'pallet', 6, { shipment_id: 'S-rec' }), unit('R', 'pallet', 1, { store_name: 'Раднево' }));
    db.items.push(item('P3', 'L4', 5), item('P4', 'L6', 5), item('P5', 'L7', 5), item('P6', 'L8', 5), item('R', 'R1', 5), item('P5', 'L4', 0));
    db.ships = [{ id: 'S-dep', status: 'departed' }, { id: 'S-load', status: 'loading' }, { id: 'S-rec', status: 'received' }];
    return db;
  }
  {
    const h = env(mixed());
    await open(h); await click(h);
    const codes = h.files.length ? body(h).map(r => String(r[3])) : [];
    ok('confirm с броя (1 отворена единица)', J(h.calls.confirm) === J(['Обектът не е събран докрай (1). Файл само от затворените единици?']), J(h.calls.confirm));
    ok('в транспорт „Товари се" — влиза', codes.includes('444'), codes.join());
    ok('отворена единица и ред с qty 0 — не', !codes.includes('111'), codes.join());
    ok('пропуснат ред — не', !codes.includes('222'));
    ok('тръгнал транспорт — не', !codes.includes('333'), codes.join());
    ok('приет транспорт — не', !codes.includes('555'), codes.join());
    ok('друг обект — не', !codes.includes('666'));
    ok('общо 6 реда, 5 единици', codes.length === 6 && /5 единици, 6 реда/.test(last(h).m), last(h).m);
  }
  {
    const h = env(mixed(), { confirm: false });
    await open(h); await click(h);
    ok('отказ на confirm → без файл', h.calls.confirm.length === 1 && h.files.length === 0);
  }
  {
    const db = clean(), h = env(db);
    await open(h);
    db.pallets.forEach(p => { if (p.id === 'P1') p.shipment_id = 'S1'; }); db.ships = [{ id: 'S1', status: 'departed' }];
    await click(h);
    ok('палет, тръгнал от друго устройство след зареждането — не влиза', h.files.length === 1 && !body(h).some(r => r[5] === '5-13-261209-P1'));
  }
  {
    const db = mixed(), h = env(db);
    await open(h); db.failShips = true; await click(h);
    ok('транспортите не се четат → червен toast, без файл', h.files.length === 0 && last(h).c === RED && /транспортите/.test(last(h).m), J(last(h)));
  }

  section('4. Без затворени единици; непознат обект');
  {
    const db = clean(); db.pallets = []; db.items = [];
    const h = env(db);
    await open(h);
    ok('0 единици: бутонът е <button>, „🏷 Етикети" го няма', $(h, 'pk-sap-file') && $(h, 'pk-sap-file').tagName === 'BUTTON' && !$(h, 'pk-labels'));
    await click(h);
    ok('жълт toast, без файл и без confirm', last(h).m === 'Няма затворени единици за файл' && last(h).c === YELLOW && !h.files.length && !h.calls.confirm.length, J(last(h)));
  }
  {
    const db = clean();
    db.lines.push(line('T1', 'Тест', '1', 1, 20)); db.pallets.push(unit('T', 'pallet', 1, { store_name: 'Тест' })); db.items.push(item('T', 'T1', 1));
    const h = env(db);
    await open(h, 'Тест'); await click(h);
    ok('червен toast с името на обекта, без файл', last(h).m === 'Няма SAP номер за: Тест' && last(h).c === RED && !h.files.length, J(last(h)));
  }

  section('5. Кодът на етикета и описа');
  {
    const h = env(clean());
    await open(h);
    realClick(h.w, $(h, 'pk-labels')); await ticks(8);
    const l = h.doc.querySelector('[data-pk-label="P1"]');
    ok('етикетът: кодът е под „Палет № 1"', l && l.querySelector('.pk-lbl-code').textContent === '5-13-261209-P1' && /Палет № 1/.test(l.querySelector('.pk-lbl-code').previousElementSibling.textContent));
    ok('4 етикета — пак една страница', h.doc.querySelectorAll('.pk-lbl-page').length === 1 && h.doc.querySelectorAll('.pk-lbl').length === 4);
    h.w.pkPrintUnit('B1');
    ok('описът: кодът е в заглавието', /Опис — .*Насип №1 · Сливен · 5-13-261209-B1/.test($(h, 'pk-opis').firstElementChild.textContent), $(h, 'pk-opis').firstElementChild.textContent);
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
