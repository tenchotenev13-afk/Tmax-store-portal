/* ПАЛЕТИ — „Теглене на палети", етап 2 (09.12.2026, сесия pallets-pickup-2):
   писмото „Палети за прибиране" (collectPalletsReportData + reportPalletsHtml,
   дословно същите в send-scheduled-report — tests/report-edge-sync.test.js).

   Заковано:
     1) предадено в периода (между предходното и последното подаване) по вид
        намалява спада под прага → обектът НЕ е в „⚠️ Спад за проверка";
        в таблицата „изтеглени: N (към <накъде>, дд.мм)"
     2) предадено извън периода — преди предходния ден, в деня на предходното
        ПРЕДИ неговото updated_at, в деня на последното СЛЕД неговото
        updated_at — не влиза (спадът остава)
     3) границите: в деня на предходното СЛЕД updated_at и в деня на
        последното ДО updated_at — влизат
     4) предаден ред от ОТМЕНЕНО теглене — влиза („отменено теглене" в бележката)
     5) резервирани → секцията „🚚 Резервирани тегления (непредадени)" с дата,
        накъде, транспорт, обект, бройки, „предадени X от Y"; приключено
        теглене не влиза; при обхват — само обектите в него
     6) 0 резервирани → сивият ред „Няма резервирани тегления"
     7) паднала заявка за предадените → червен ред, спадът без приспадане

   Мутации (пуснати на ръка срещу report.js, всяка → тестът ПАДА, после върнато):
     М1 махнат `if (!inPeriod(l, row.prev, row)) return;` → 2) пада (Враца изчезва от спадовете)
     М2 добавен филтър `if (pk.status === 'cancelled') return;` в цикъла на предадените → 4) пада
     М3 махната проверката за деня на последното (`t > cu`) → 2) пада
     М4 `if (pu == null || t == null || t <= pu)` → `if (pu == null)` (денят на предходното — без часа) → 2) пада
     М5 махнато `if (!p || p.status !== 'reserved') return;` → 5) пада (приключеното излиза)
     М6 сивият ред „Няма резервирани тегления" → празен низ → 6) пада

   Пускане:  node tests/pallets-pickup-report.test.js .
*/
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report } = H;

const ADMIN = { email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const USERS = ['Враца', 'Габрово', 'Добрич', 'Севлиево', 'Шумен', 'Централен офис']
  .map(function (s) { return { store_name: s }; });

const DAY = '2026-09-18';    /* петък — отчетният ден */
const PREV = '2026-09-11';   /* миналият петък */
const OLD = '2026-08-01';    /* по-старо подаване (Севлиево) */

/* updated_at 15:00Z = 18:00 София (лятно време) */
function pal(store, date, v, note) {
  return { store_name: store, report_date: date,
           euro_pallets: v[0], small_pallets: v[1], nonstandard_pallets: v[2],
           grate_pallets: v[3], bilka_pallets: v[4], sent_note: note || null,
           updated_at: date + 'T15:00:00Z' };
}
const PALLETS = [
  pal('Габрово', DAY, [5, 5, 0, 0, 0]),       /* евро −25 сурово */
  pal('Габрово', PREV, [30, 5, 0, 0, 0]),
  pal('Враца', DAY, [10, 0, 0, 0, 0]),        /* евро −10 = прагът; предадените са извън периода */
  pal('Враца', PREV, [20, 0, 0, 0, 0]),
  pal('Добрич', DAY, [9, 0, 0, 0, 0]),        /* ръст; границите влизат */
  pal('Добрич', PREV, [5, 2, 0, 0, 0]),
  pal('Севлиево', DAY, [0, 0, 0, 0, 2]),      /* билка −18 сурово; отменено теглене 10 */
  pal('Севлиево', OLD, [0, 0, 0, 0, 20]),
  pal('Шумен', DAY, [0, 0, 0, 0, 0])          /* без prev */
];

const PK_SUP = { kind: 'supplier', destination: 'Доставчик Х', pickup_date: '2026-09-15', status: 'done' };
const PK_WH = { kind: 'warehouse', destination: 'Склад Русе', pickup_date: '2026-09-08', status: 'done' };
const PK_CAN = { kind: 'supplier', destination: 'Доставчик Y', pickup_date: '2026-08-10', status: 'cancelled' };
function line(store, v, at, pk) {
  return { store_name: store, euro_pallets: v[0], small_pallets: v[1], nonstandard_pallets: v[2],
           grate_pallets: v[3], bilka_pallets: v[4], handed_over: true, handed_at: at,
           pickup_id: 'p', pallet_pickups: pk };
}
const HANDED = [
  line('Габрово', [20, 0, 0, 0, 0], '2026-09-15T08:00:00Z', PK_SUP),   /* в периода → −25 + 20 = −5 */
  line('Враца', [5, 0, 0, 0, 0], '2026-09-08T08:00:00Z', PK_WH),       /* преди предходния ден */
  line('Враца', [5, 0, 0, 0, 0], '2026-09-11T10:00:00Z', PK_WH),       /* денят на prev, ПРЕДИ upd 15:00Z */
  line('Враца', [5, 0, 0, 0, 0], '2026-09-18T16:00:00Z', PK_WH),       /* денят на cur, СЛЕД upd 15:00Z */
  line('Добрич', [3, 0, 0, 0, 0], '2026-09-11T16:00:00Z', PK_WH),      /* денят на prev, СЛЕД upd → влиза */
  line('Добрич', [0, 2, 0, 0, 0], '2026-09-18T09:00:00Z', PK_SUP),     /* денят на cur, ПРЕДИ upd → влиза */
  line('Севлиево', [0, 0, 0, 0, 10], '2026-08-20T08:00:00Z', PK_CAN),  /* отменено теглене → влиза */
  line('Шумен', [0, 0, 0, 0, 7], '2026-09-15T08:00:00Z', PK_SUP)       /* без prev → нищо */
];

const RESERVED = [
  { id: 'r1', kind: 'warehouse', destination: 'Склад Русе', pickup_date: '2026-09-22', transport_note: 'Камион ТИР 12',
    status: 'reserved', created_at: '2026-09-17T08:00:00Z', pallet_pickup_lines: [
      { store_name: 'Габрово', euro_pallets: 4, small_pallets: 0, nonstandard_pallets: 0, grate_pallets: 0, bilka_pallets: 0, handed_over: false, handed_at: null },
      { store_name: 'Враца', euro_pallets: 0, small_pallets: 3, nonstandard_pallets: 0, grate_pallets: 0, bilka_pallets: 0, handed_over: true, handed_at: '2026-09-17T08:00:00Z' }
    ] },
  /* приключено — НЕ влиза, макар че stub-ът го връща */
  { id: 'r2', kind: 'supplier', destination: 'ПРИКЛЮЧЕН-ДОСТАВЧИК', pickup_date: '2026-09-15', transport_note: '',
    status: 'done', created_at: '2026-09-10T08:00:00Z', pallet_pickup_lines: [] }
];

function freezeAt(w, ms) {
  const Real = w.Date;
  w.Date = class extends Real {
    constructor(...a) { if (a.length === 0) super(ms); else super(...a); }
    static now() { return ms; }
  };
}
function env(over, fail) {
  const data = Object.assign({ users: USERS, transport_pallets: PALLETS, report_snapshots: [],
    app_settings: [{ key: 'pallets_drop_threshold', value: '10' }],
    pallet_pickup_lines: HANDED, pallet_pickups: RESERVED }, over || {});
  const h = boot({ modules: ['bulletin.js', 'report.js'], user: ADMIN, data: data, fail: fail });
  freezeAt(h.w, new Date(2026, 8, 18, 18, 0).getTime());
  return h;
}
const collect = (h, scope) => new Promise(res => { h.w.collectPalletsReportData(scope || null, res); });
const byStore = (d, s) => (d.filled || []).find(x => x.store === s) || {};
const text = html => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
const dropStores = d => (d.drops || []).map(x => x.store + ':' + x.type);

(async function () {

  section('1) предадено в периода намалява спада под прага');
  {
    const h = env();
    const d = await collect(h);
    if (ok('колекторът връща данни', !!d, String(d))) {
      const g = byStore(d, 'Габрово');
      ok('Габрово: суровата делта евро е −25', g.delta && g.delta.euro_pallets === -25, JSON.stringify(g.delta));
      ok('Габрово: изтеглени евро 20, общо 20', g.handed && g.handed.euro_pallets === 20 && g.handed.total === 20, JSON.stringify(g.handed));
      ok('Габрово: спадът след приспадане е −5', g.adjDelta && g.adjDelta.euro_pallets === -5, JSON.stringify(g.adjDelta));
      ok('Габрово НЕ е в „Спад за проверка"', dropStores(d).indexOf('Габрово:euro_pallets') < 0, JSON.stringify(dropStores(d)));
      const html = h.w.reportPalletsHtml(d);
      const t = text(html);
      ok('бележка „изтеглени: 20 (към Доставчик Х, 15.09)"', t.indexOf('изтеглени: 20 (към Доставчик Х, 15.09)') >= 0);
      const box = html.slice(html.indexOf('⚠️ Спад за проверка'), html.indexOf('<table'));
      ok('Габрово го няма в блока за спада', box.indexOf('Габрово') < 0);
      /* Делтата под числото остава сурова (−25), но вече сива — не червена. */
      ok('под евро на Габрово: −25 в сиво', /<a [^>]*>Габрово<\/a>[\s\S]*?color:#94a3b8;font-weight:400;">−25</.test(html));
    }
    h.close();
  }

  section('2) предадено извън периода не влиза');
  {
    const h = env();
    const d = await collect(h);
    const v = byStore(d, 'Враца');
    ok('Враца: нищо изтеглено в периода', v.handed === null && v.pickups.length === 0, JSON.stringify(v.handed));
    ok('Враца: спадът остава −10', v.adjDelta && v.adjDelta.euro_pallets === -10, JSON.stringify(v.adjDelta));
    ok('Враца Е в „Спад за проверка"', dropStores(d).indexOf('Враца:euro_pallets') >= 0, JSON.stringify(dropStores(d)));
    const t = text(h.w.reportPalletsHtml(d));
    ok('редът на спада — без „изтеглени" (както преди етап 2)', t.indexOf('Враца · Евро · 20 → 10 (−10) · спрямо 11.09') >= 0);
    const sh = byStore(d, 'Шумен');
    ok('Шумен без prev: без делти и без приспадане', sh.delta === null && sh.handed === null, JSON.stringify(sh));
    h.close();
  }

  section('3) границите в деня на подаване');
  {
    const h = env();
    const d = await collect(h);
    const b = byStore(d, 'Добрич');
    ok('Добрич: денят на prev след подаването + денят на cur преди подаването → 5',
      b.handed && b.handed.total === 5 && b.handed.euro_pallets === 3 && b.handed.small_pallets === 2, JSON.stringify(b.handed));
    ok('Добрич: две предавания в бележката', b.pickups.length === 2, JSON.stringify(b.pickups));
    h.close();
  }

  section('4) предаден ред от отменено теглене — влиза');
  {
    const h = env();
    const d = await collect(h);
    const s = byStore(d, 'Севлиево');
    ok('Севлиево: изтеглени билка 10', s.handed && s.handed.bilka_pallets === 10, JSON.stringify(s.handed));
    ok('Севлиево: −18 + 10 = −8', s.adjDelta && s.adjDelta.bilka_pallets === -8, JSON.stringify(s.adjDelta));
    ok('Севлиево НЕ е в „Спад за проверка"', dropStores(d).indexOf('Севлиево:bilka_pallets') < 0, JSON.stringify(dropStores(d)));
    ok('бележката казва „отменено теглене"', text(h.w.reportPalletsHtml(d)).indexOf('изтеглени: 10 (към Доставчик Y, 20.08) · отменено теглене') >= 0);
    h.close();
  }

  section('5) резервирани → секцията');
  {
    const h = env();
    const d = await collect(h);
    ok('едно резервирано (приключеното е вън)', Array.isArray(d.reserved) && d.reserved.length === 1, JSON.stringify(d.reserved));
    const html = h.w.reportPalletsHtml(d);
    const t = text(html);
    ok('заглавие „🚚 Резервирани тегления (непредадени) (1)"', t.indexOf('🚚 Резервирани тегления (непредадени) (1)') >= 0);
    ok('ред: дата, накъде, вид, транспорт, предадени 1 от 2',
      t.indexOf('22.09 · към Склад Русе (склад) · транспорт: Камион ТИР 12 · предадени 1 от 2') >= 0, t.slice(t.indexOf('Резервирани')));
    ok('Габрово — Евро 4 · общо 4 · ⏳ чака', t.indexOf('Габрово — Евро 4 · общо 4 · ⏳ чака') >= 0);
    ok('Враца — Малки 3 · общо 3 · ✅ предадени 17.09', t.indexOf('Враца — Малки 3 · общо 3 · ✅ предадени 17.09') >= 0);
    ok('приключеното НЕ е в писмото', t.indexOf('ПРИКЛЮЧЕН-ДОСТАВЧИК') < 0);
    ok('секцията е след таблицата', html.indexOf('Резервирани тегления') > html.indexOf('</table>'));
    ok('без сивия ред „Няма резервирани"', t.indexOf('Няма резервирани тегления') < 0);
    ok('без червен ред за непълни данни', t.indexOf('Непълни данни') < 0);
    h.close();

    const h2 = env();
    const d2 = await collect(h2, ['Враца']);
    const t2 = text(h2.w.reportPalletsHtml(d2));
    ok('обхват Враца: само редът на Враца, „предадени 1 от 1"',
      t2.indexOf('предадени 1 от 1') >= 0 && t2.indexOf('Габрово — Евро 4') < 0, t2.slice(t2.indexOf('Резервирани')));
    h2.close();

    const h3 = env();
    const d3 = await collect(h3, ['Шумен']);
    ok('обхват без редове в тегленето → нула резервирани', Array.isArray(d3.reserved) && d3.reserved.length === 0, JSON.stringify(d3.reserved));
    h3.close();
  }

  section('6) 0 резервирани → сивият ред');
  {
    const h = env({ pallet_pickups: [] });
    const d = await collect(h);
    const html = h.w.reportPalletsHtml(d);
    ok('reserved е празен масив', Array.isArray(d.reserved) && d.reserved.length === 0);
    ok('заглавие без брой', text(html).indexOf('🚚 Резервирани тегления (непредадени)Няма резервирани тегления') >= 0, text(html).slice(-400));
    ok('сивият ред е сив', /<div style="font-size:12px;color:#94a3b8;">Няма резервирани тегления<\/div>/.test(html));
    h.close();
  }

  section('7) паднала заявка за предадените → без приспадане, червен ред');
  {
    const h = env(null, { GET: u => u.indexOf('/pallet_pickup_lines?') >= 0 });
    const d = await collect(h);
    ok('handedOk е false', d && d.handedOk === false, d && d.handedOk);
    ok('Габрово пак е в спада (−25, без приспадане)', dropStores(d).indexOf('Габрово:euro_pallets') >= 0, JSON.stringify(dropStores(d)));
    const t = text(h.w.reportPalletsHtml(d));
    ok('червен ред „Непълни данни (тегления на палети)"', t.indexOf('Непълни данни (тегления на палети): предадени:') >= 0);
    ok('…и казва, че спадът е без приспадане', t.indexOf('спадът е без приспадане на изтеглените') >= 0);
    ok('резервираните пак са в писмото', t.indexOf('Склад Русе (склад)') >= 0);
    h.close();

    const h2 = env(null, { GET: u => u.indexOf('/pallet_pickups?') >= 0 });
    const d2 = await collect(h2);
    ok('паднали резервирани → reserved null, приспадането остава', d2.reserved === null && byStore(d2, 'Габрово').handed.total === 20);
    const t2 = text(h2.w.reportPalletsHtml(d2));
    ok('…без секцията и без „без приспадане"', t2.indexOf('Резервирани тегления') < 0 && t2.indexOf('без приспадане') < 0 && t2.indexOf('Непълни данни') >= 0);
    h2.close();
  }

  report();
})();
