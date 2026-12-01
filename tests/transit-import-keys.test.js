/* „Стока на път", импорт — еднакви ключове във всички тела на една партида
   (01.12.2026, сесия transit-import-keys).

   Повод: на 01.12.2026 импортът (Цвети, ~6 опита) не мина — 78 × POST
   /goods_transit → 400 с ignore-duplicates (нови редове). transitImportBody()
   слагаше sender_status* САМО на нов ред от склад; партида с нови редове от
   склад И от не-склад има обекти с различни ключове, а PostgREST отказва
   такъв bulk insert (PGRST102 „All object keys must match"). Минаваха само
   чисто складовите партиди.

   Тук fetch-ът се държи като PostgREST: POST към goods_transit с различни
   набори ключове в масива → 400 PGRST102. Проверки:
     1) нови редове, смесени склад + трансфер + външен доставчик в ЕДНА
        партида: всяко тяло — еднакъв набор ключове; склад → 'sent' /
        „импорт" / imported_at; не-склад → и трите null; нито една партида не
        е отказана, архивът е минал, няма червен toast;
     2) обновени редове (склад + не-склад) в една партида: еднакви ключове и
        БЕЗ sender_status* (каквото е отбелязал складът, остава).

   Мутанти (01.12.2026, всеки върху чист transit.js; чистият — exit 0):
     (а) върнато условното добавяне (isNew&&склад)             → ❌ 1)
     (б) махнат един от трите ключа от null-клона (_at)         → ❌ 1)
     (в) sender_status и за обновен ред (без if(isNew))         → ❌ 2)

   Пускане:  node tests/transit-import-keys.test.js .
*/
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn, ticks } = H;

const ADMIN = {
  email: 'c.teneva@temax.bg', display_name: 'Цветелина Тенева',
  role: 'admin', store_name: 'Централен офис'
};

const HEAD1 = ['Завод', 'Склад', 'Доставчик/доставящ завод', 'Документ за покупка', 'Позиция',
  'Вид документ закуп.', 'Търг. организация', 'Снабдителска група', 'Инд. за изтриване',
  'История ПД/документация деблокиране', 'Дата на документ', 'Материал', 'Кратък текст',
  'Група материали', 'Категория контировка', 'Количество поръчка', 'МЕ поръчка',
  'Все още недоставено (колич.)'];
const HEAD2 = ['Доставка', 'Позиция', 'Материал', 'Описание на позиция', 'К-во по доставка',
  'Ед. за измерв. прод.', 'СтатусДвижениеСтоки', 'Пункт експ./пункт получав.', 'Доставчик',
  'Име на доставчик', 'Документ за покупка', 'Външен идентиф. на доставка', 'Дата на дос. (от/к.)'];

function r1(plant, supplier, doc, pos, mat, qty) {
  return [plant, '1000', supplier, doc, String(pos), 'ZUB', '5500', '112', '', '',
    '14.10.2026', mat, 'Материал ' + mat, '10171110', '', qty, 'БР', qty];
}
function r2(vd, dpos, mat, qty, doc, id) {
  return [vd, dpos, mat, 'Материал ' + mat, qty, 'БР', 'A', '5512', '5518',
    '5518 Логистичен склад Добрич', doc, id, '15.10.2026'];
}

/* M1, M2 — от склад Добрич; M4 — трансфер от магазин Добрич; M5 — външен
   доставчик (не склад, не магазин). Всички за Търговище (5512). */
const F1 = [HEAD1,
  r1('5512', '5518 5518 Логистичен склад Добрич', 'D1', 10, 'M1', 10),
  r1('5512', '5518 5518 Логистичен склад Добрич', 'D1', 20, 'M2', 8),
  r1('6512', '6516 Добрич', 'D3', 10, 'M4', 3),
  r1('5512', '100234 Външен доставчик ООД', 'D5', 10, 'M5', 6)
];
const F2 = [HEAD2,
  r2('180000001', '900001', 'M1', 7, 'D1', '0080472987'),
  r2('180000001', '900002', 'M2', 5, 'D1', '0080472987'),
  r2('180000003', '10', 'M4', 2, 'D3', '0080000123'),
  r2('180000005', '10', 'M5', 6, 'D5', '0080000555')
];

const SENDER = ['sender_status', 'sender_status_by', 'sender_status_at'];

function env(existing) {
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'transit.js'],
    user: ADMIN,
    data: { goods_transit: existing || [], stores: [], users: [] }
  });
  h.toasts = [];
  const t0 = h.w.toast;
  h.w.toast = (m, c) => { h.toasts.push({ m: String(m), c: c }); t0(m, c); };
  /* PostgREST: bulk POST с различни ключове → 400 PGRST102. */
  h.batches = []; h.rejected = [];
  const f0 = h.w.fetch;
  h.w.fetch = function (url, init) {
    const m = ((init && init.method) || 'GET').toUpperCase();
    if (m === 'POST' && /\/goods_transit\?on_conflict=/.test(String(url))) {
      const arr = JSON.parse(init.body);
      const prefer = (init.headers && init.headers.Prefer) || '';
      h.batches.push({ prefer: prefer, rows: arr });
      const k0 = Object.keys(arr[0] || {}).sort().join(',');
      if (arr.some(o => Object.keys(o).sort().join(',') !== k0)) {
        h.rejected.push(prefer);
        return Promise.resolve({ ok: false, status: 400,
          text: () => Promise.resolve('{"code":"PGRST102","message":"All object keys must match"}'),
          json: () => Promise.resolve({ code: 'PGRST102' }) });
      }
    }
    return f0(url, init);
  };
  h.w.loadTransit = () => {};
  h.w.console.error = () => {};
  return h;
}

async function runImport(h) {
  h.w.openTransitImportModal();
  h.w.transitImportSetFile('Стока на път- 01.12.XLSX', F1);
  h.w.transitImportSetFile('ВД и ИД.XLSX', F2);
  await h.w.transitImportPrepare();
  await ticks(3);
  const ov = h.doc.getElementById('transit-import-ov');
  const b = ov && btn(ov, 'Импортирай');
  if (!ok('бутонът „Импортирай" съществува', !!b)) return;
  realClick(h.w, b, 'Импортирай');
  for (let i = 0; i < 40; i++) await ticks(3);
}
const keysOf = o => Object.keys(o).sort().join(',');
const sameKeys = rows => rows.length > 0 && rows.every(o => keysOf(o) === keysOf(rows[0]));
const byMat = (rows, m) => rows.filter(b => b.material_code === m)[0] || {};

(async function run() {

  section('1) Нови редове: склад + трансфер + външен доставчик в една партида');
  {
    /* Стар ред, който липсва във файла — за да се види, че архивът минава. */
    const h = env([{ id: 'old1', inbound_delivery: '170000000', delivery_position: '10', archived_at: null,
      status: 'pending', store_name: 'Търговище', direction: 'incoming', supplier: 'Логистичен склад Добрич' }]);
    await runImport(h);
    const nb = h.batches.filter(b => /ignore-duplicates/.test(b.prefer));
    ok('една партида с нови редове, 4 реда', nb.length === 1 && nb[0].rows.length === 4, JSON.stringify(nb.map(b => b.rows.length)));
    const rows = nb.length ? nb[0].rows : [];
    ok('всяко тяло в партидата — еднакъв набор ключове', sameKeys(rows), JSON.stringify(rows.map(keysOf)));
    ok('… и включва трите sender_status*', rows.length === 4 && rows.every(o => SENDER.every(k => k in o)), JSON.stringify(rows.map(keysOf)));
    const wh = [byMat(rows, 'M1'), byMat(rows, 'M2')];
    ok('склад (M1, M2) → sender_status = sent', wh.every(b => b.sender_status === 'sent'), JSON.stringify(wh.map(b => b.sender_status)));
    ok('… sender_status_by = „импорт"', wh.every(b => b.sender_status_by === 'импорт'), JSON.stringify(wh.map(b => b.sender_status_by)));
    ok('… sender_status_at = imported_at', wh.every(b => !!b.imported_at && b.sender_status_at === b.imported_at));
    const nonWh = [byMat(rows, 'M4'), byMat(rows, 'M5')];
    ok('трансфер (M4) е transfer, външен (M5) е incoming',
      nonWh[0].direction === 'transfer' && nonWh[1].direction === 'incoming', JSON.stringify(nonWh.map(b => b.direction)));
    ok('не-склад (M4, M5) → трите sender_status* са null',
      nonWh.every(b => SENDER.every(k => k in b && b[k] === null)), JSON.stringify(nonWh.map(b => SENDER.map(k => b[k]))));
    ok('PostgREST не е отказал нито една партида (PGRST102)', h.rejected.length === 0, h.rejected.join(' | '));
    ok('без червен toast', !h.toasts.some(x => x.c === '#dc2626'), h.toasts.map(x => x.m).join(' | '));
    ok('архивът е минал (липсващият стар ред → archived_at)',
      h.calls.patch.some(p => p.table === 'goods_transit' && p.body && p.body.archived_at), JSON.stringify(h.calls.patch.map(p => p.table)));
  }

  section('2) Обновени редове (склад + не-склад): еднакви ключове, без sender_status*');
  {
    const ex = (id, vd, pos, supplier, dir, ss) => ({ id: id, inbound_delivery: vd, delivery_position: pos, archived_at: null,
      status: 'pending', store_name: 'Търговище', direction: dir, supplier: supplier,
      sender_status: ss, sender_status_by: ss ? 'Склад Добрич' : null, sender_status_at: ss ? '2026-11-20T08:00:00Z' : null });
    const h = env([
      ex('e1', '180000001', '900001', 'Логистичен склад Добрич', 'incoming', 'sent'),
      ex('e2', '180000001', '900002', 'Логистичен склад Добрич', 'incoming', null),
      ex('e4', '180000003', '10', 'Добрич', 'transfer', null),
      ex('e5', '180000005', '10', 'Външен доставчик ООД', 'incoming', null)
    ]);
    await runImport(h);
    const ub = h.batches.filter(b => /merge-duplicates/.test(b.prefer));
    ok('една партида с обновени редове, 4 реда', ub.length === 1 && ub[0].rows.length === 4, JSON.stringify(ub.map(b => b.rows.length)));
    ok('няма партида с нови редове', !h.batches.some(b => /ignore-duplicates/.test(b.prefer)));
    const rows = ub.length ? ub[0].rows : [];
    ok('всяко тяло в партидата — еднакъв набор ключове', sameKeys(rows), JSON.stringify(rows.map(keysOf)));
    ok('нито едно тяло не носи sender_status* (отбелязаното от склада остава)',
      rows.length === 4 && rows.every(o => SENDER.every(k => !(k in o))), JSON.stringify(rows.map(keysOf)));
    ok('PostgREST не е отказал нито една партида', h.rejected.length === 0, h.rejected.join(' | '));
  }

  report();
})();
