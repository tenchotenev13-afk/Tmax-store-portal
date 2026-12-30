/* „Днес“ → раздел „Изисква намеса“, източник ТРАНСФЕРИ (решения 30.12.2026).
   Праг в РАБОТНИ дни: „в път“ / „чака прехвърляне“ — СТРОГО над 2; проблем —
   винаги; неизпратен бус / камион — от 1 раб. ден след depart_date, при
   изпращача. Кое е отворен товар решава report.js (reportTransferOpenStates);
   тук се заковава надстройката на today.js и екранът. Товарните листи,
   заявките и отделните провали — today-pending-all.test.js. */
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick } = H;

const ADMIN = { id: 'u-a', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const REG = { id: 'u-r', email: 'r@temax.bg', display_name: 'Регионален', role: 'accounting', store_name: 'Централен офис',
  is_regional: true, assigned_stores: ['Шумен', 'Добрич'] };
const WH = 'Логистичен склад Търговище';

/* „Сега“ = сряда, 14.10.2026, 12:00. */
const day = n => { const d = new Date(Date.UTC(2026, 9, 14 - n)); return d.toISOString().slice(0, 10); };
const ts = n => day(n) + 'T09:00:00Z';
const tr = (id, from, n, x) => Object.assign({ id, transfer_num: 'Т-' + id, from_store: from, mode: 'bus', depart_date: day(n), departed_at: ts(n), created_at: ts(n) }, x || {});
const cg = (id, tid, rec, x) => Object.assign({ id, transfer_id: tid, position: 1, kind: 'pallet', qty: 1, recipient_store: rec, transfer_points: [], prev_cargo_id: null }, x || {});
const ev = (id, tid, cid, store, event, n, x) => Object.assign({ id, cargo_id: cid, transfer_id: tid, store_name: store, event, unit: null, resolves_id: null, created_at: ts(n) }, x || {});

const T = [
  tr('t3', 'Троян', 3), tr('t2', 'Троян', 2), tr('t0', 'Троян', 0), tr('t9', 'Троян', 9),
  tr('n1', 'Кърджали', 1, { departed_at: null }), tr('n0', 'Кърджали', 0, { departed_at: null }),
  tr('n5', 'Кърджали', 5, { departed_at: null })
];
const C = [
  cg('way3', 't3', 'Шумен'),                                   /* от неделя: 3 раб. дни → чака */
  cg('way2', 't2', 'Шумен'),                                   /* 2 дни → не */
  cg('prob', 't0', 'Добрич'),                                  /* проблем от днес → чака */
  cg('direct', 't9', 'Шумен', { transfer_points: [WH] }),      /* получен направо при крайния → не */
  cg('old', 't9', 'Добрич', { transfer_points: [WH] }),        /* разтоварен преди 8 дни, с наследник → не */
  cg('next', 't2', 'Добрич', { prev_cargo_id: 'old' }),        /* наследникът е на 2 дни → не */
  cg('wh', 't9', 'Добрич', { transfer_points: [WH], kind: 'bulk', qty: 2 }), /* чака прехвърляне в склада, 8 дни = 6 раб. */
  cg('nd1', 'n1', 'Шумен'), cg('nd0', 'n0', 'Шумен'),          /* неизпратен: вчера → чака; днес → не */
  cg('nd5', 'n5', 'Шумен')                                     /* неизпратен от петък, 3 раб. дни: и над прага за „в път“ */
];
const E = [
  ev('e1', 't0', 'prob', 'Добрич', 'problem', 0),
  ev('e2', 't9', 'direct', 'Шумен', 'received', 7),
  ev('e3', 't9', 'old', WH, 'unloaded', 8),
  ev('e4', 't9', 'wh', WH, 'unloaded', 8)
];

const src = (t, c, e) => ({ transfers: { transfers: t, cargo: c, evs: e }, loading: [], orders: [] });
const why = (g, r) => g.items.filter(i => i.reason === r).length;

function env(user, data) {
  const h = boot({ modules: ['client-orders.js', 'bulletin.js', 'today.js', 'report.js', 'loading.js'], user, data: {} });
  const w = h.w, Real = w.Date, fixed = new Real('2026-10-14T12:00:00').getTime();
  w.Date = class extends Real {
    constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
    static now() { return fixed; }
  };
  ['bulletins', 'bulletin_tasks', 'task_completions', 'report_snapshots', 'differences_reports', 'stock_returns', 'kasa_storno',
    'kasa_zoborot', 'goods_transit', 'transport_pallets', 'stock_differences', 'client_orders', 'transport_orders',
    'daily_turnover', 'report_recipients', 'recurring_task_skips', 'recurring_task_versions', 'loading_lists'].forEach(t => h.setData(t, []));
  h.setData('recurring_tasks', [{ id: 'r-1', title: 'ВЕЧЕРЕН ОБОРОТ', department: 'trade', task_type: 'info', active: true, sort_order: 1,
    due_weekdays: [0, 1, 2, 3, 4, 5, 6], due_weekday: 2, due_time: null, due_window: false, target_stores: null }]);
  h.setData('users', ['Добрич', 'Кърджали', 'Шумен', 'Троян'].map(s => ({ store_name: s })));
  const d = data || { t: T, c: C, e: E };
  h.setData('transfers', d.t); h.setData('transfer_cargo', d.c); h.setData('transfer_cargo_events', d.e);
  return h;
}
async function dash(h) { h.w.loadTodayDashboard(); for (let i = 0; i < 10; i++) await ticks(); }
const sec = h => h.doc.getElementById('td-pending');
const cards = h => Array.from(h.doc.querySelectorAll('.td-pend-card'));
const card = (h, s) => cards(h).find(c => c.dataset.store === s);
const badges = h => Array.from(h.doc.querySelectorAll('.td-pend-badge')).map(b => b.textContent);
const rowOf = (h, s) => Array.from(h.doc.querySelectorAll('#mod-today [onclick="todayToggleStore(this)"]')).find(r => r.dataset.store === s);
const docs = h => Array.from(h.doc.querySelectorAll('.td-pend-doc'));
const openDocs = h => { for (let i = 0; i < docs(h).length; i++) realClick(h.w, docs(h)[i]); };
const items = h => Array.from(h.doc.querySelectorAll('.td-pend-item')).map(r => r.textContent);

(async function run() {

  section('1. Чистата функция — кой товар чака');
  {
    const h = env(ADMIN), w = h.w, ref = new Date(2026, 9, 14);
    const g = w.todayPendingByStore(src(T, C, E), ref, null);
    const by = {}; g.forEach(x => { by[x.store] = x; });
    const nums = s => by[s] ? by[s].items.map(i => i.label.replace(' #1', '') + ':' + i.reason + ':' + i.age).join(',') : '';
    ok('3 дни в път → чака; 2 дни → не; направо получен → не', nums('Шумен') === 'Т-t3:transit:3', nums('Шумен'));
    ok('проблем от днес → чака; товар с наследник → не', nums('Добрич') === 'Т-t0:problem:0', nums('Добрич'));
    ok('неизпратен → not_departed при изпращача; с дата днес → не', nums('Кърджали') === 'Т-n5:not_departed:3,Т-n1:not_departed:1', nums('Кърджали'));
    ok('старият товар с наследник не е в склада, чакащият прехвърляне е', nums(WH) === 'Т-t9:reship:6' && by[WH].count === 1, nums(WH));
    ok('неизпратен 5 дни не се брои втори път като „в път“', g.reduce((s, x) => s + x.count, 0) === 5 && why(by['Кърджали'], 'transit') === 0,
      JSON.stringify(g.map(x => [x.store, x.count])));
    ok('най-старото отгоре', g.map(x => x.oldestAge).join(',') === '6,3,3,0', g.map(x => x.oldestAge).join(','));
    const pr = w.todayPendingByStore(src([tr('p', 'Троян', 9)], [cg('p1', 'p', 'Шумен')], [ev('x', 'p', 'p1', 'Шумен', 'problem', 4)]), ref, null);
    ok('проблем + „в път“ на един товар = един брой', pr.length === 1 && pr[0].count === 1 && why(pr[0], 'problem') === 1 && why(pr[0], 'transit') === 0);
    const cour = w.todayPendingByStore(src([tr('k', 'Троян', 5, { mode: 'courier', depart_date: null, departed_at: null })], [cg('k1', 'k', 'Шумен')], []), ref, null);
    ok('куриер не става „не е тръгнал“', cour.length === 1 && why(cour[0], 'transit') === 1 && cour[0].store === 'Шумен');
    ok('scope скрива чужд обект', w.todayPendingByStore(src(T, C, E), ref, ['Шумен']).map(x => x.store).join() === 'Шумен');
    ok('празни данни → []', w.todayPendingByStore(src([], [], []), ref, null).length === 0);
  }

  section('2. admin — карти, брой на реда, разгъване');
  {
    const h = env(ADMIN); guard('loadTodayDashboard()', () => {}); await dash(h);
    ok('4 карти, най-старото отгоре', cards(h).map(c => c.dataset.store).join() === [WH, 'Кърджали', 'Шумен', 'Добрич'].join(), cards(h).map(c => c.dataset.store).join());
    ok('разделът е НАД списъка с обектите', !!(sec(h).compareDocumentPosition(rowOf(h, 'Шумен')) & 4));
    const k = card(h, 'Кърджали').textContent;
    ok('карта: „най-старото от 3 раб. дни“, брой 2, „Трансфери 2“', /най-старото от 3 раб\. дни/.test(k) && card(h, 'Кърджали').querySelector('.td-pend-count').textContent === '2' && /Трансфери 2/.test(k), k);
    ok('карта с проблем: „(проблем 1)“, „0 раб. дни“, не „днес“', /Трансфери 1 \(проблем 1\)/.test(card(h, 'Добрич').textContent) && /най-старото от 0 раб\. дни/.test(card(h, 'Добрич').textContent), card(h, 'Добрич').textContent);
    ok('редът на Кърджали — „чакат 2“', /чакат 2/.test(rowOf(h, 'Кърджали').textContent));
    ok('ред без чакащи (Троян) — нищо', !/чакат/.test(rowOf(h, 'Троян').textContent) && badges(h).length === 3, badges(h).join());
    realClick(h.w, card(h, 'Кърджали')); await ticks();
    ok('клик по карта разгъва реда: два транспорта, най-старият отгоре, товарите са скрити', docs(h).length === 2 && /Т-n5.*1 товар не е тръгнал.*3 раб\. дни/.test(docs(h)[0].textContent) && items(h).length === 0, docs(h).map(d => d.textContent).join('|'));
    openDocs(h);
    ok('клик по транспортите показва товарите им в реда на обекта', h.w.todayExpandedStore === 'Кърджали' && items(h).length === 2 && rowOf(h, 'Кърджали').parentNode.querySelectorAll('.td-pend-item').length === 2, items(h).join('|'));
    ok('товарът показва № , вид, причина, дни', /Т-n5 #1.*Палет.*не е тръгнал.*3 раб\. дни/.test(items(h)[0]) && /1 раб\. ден$/.test(items(h)[1]), items(h).join('|'));
    realClick(h.w, card(h, WH)); await ticks(); openDocs(h);
    ok('обект без ред в списъка (склад) се разгъва в самия раздел', items(h).length === 1 && !!sec(h).querySelector('.td-pend-item') && /Насип ×2.*чака прехвърляне.*6 раб\. дни/.test(items(h)[0]), items(h).join('|'));
    const s = h.doc.querySelector('#mod-today select');
    s.value = 'Шумен'; h.w.todayFilterChange(s); await ticks();
    ok('филтърът по обект важи и за раздела', cards(h).map(c => c.dataset.store).join() === 'Шумен', cards(h).map(c => c.dataset.store).join());
    h.w.todayFilterChange({ value: 'Троян' }); await ticks();
    ok('филтър към обект без чакащи → „Няма чакащи отметки“', !!h.doc.getElementById('td-pend-none') && cards(h).length === 0);
  }

  section('3. Регионален — само своите');
  {
    const h = env(REG); await dash(h);
    const names = () => cards(h).map(c => c.dataset.store).join();
    ok('избран е първият (Добрич), разделът показва и двата му обекта', h.w.todayFilterStore === 'Добрич' && names() === 'Шумен,Добрич', h.w.todayFilterStore + ' / ' + names());
    ok('чужд обект не се показва (Кърджали, складът)', !/Кърджали|Логистичен склад/.test(sec(h).textContent));
    ok('списъкът отдолу — само избраният', !!rowOf(h, 'Добрич') && !rowOf(h, 'Шумен'));
    realClick(h.w, card(h, 'Шумен')); await ticks();
    ok('клик по карта на друг свой обект → филтърът минава към него и редът е разгънат', h.w.todayFilterStore === 'Шумен' &&
      h.doc.querySelector('#mod-today select').value === 'Шумен' && !!rowOf(h, 'Шумен') && !rowOf(h, 'Добрич') &&
      rowOf(h, 'Шумен').parentNode.querySelectorAll('.td-pend-doc').length === 1, h.w.todayFilterStore);
    ok('картите пак са две', names() === 'Шумен,Добрич', names());
    realClick(h.w, card(h, 'Шумен')); await ticks();
    ok('втори клик по избрания → само свива', h.w.todayFilterStore === 'Шумен' && h.w.todayExpandedStore === null && docs(h).length === 0);
    guard('клик с чужд обект', () => h.w.todayPendCardClick({ dataset: { store: 'Кърджали' } })); await ticks();
    ok('чужд обект не става филтър', h.w.todayFilterStore === 'Шумен' && !rowOf(h, 'Кърджали') && docs(h).length === 0);
    ok('групите са вече отрязани до обхвата', h.w.todayPendGroups().map(g => g.store).join() === 'Шумен,Добрич', h.w.todayPendGroups().map(g => g.store).join());
  }

  section('4. Празно → редът остава');
  {
    const h = env(ADMIN, { t: [], c: [], e: [] }); await dash(h);
    ok('„Няма чакащи отметки“', /Няма чакащи отметки/.test(sec(h).textContent));
    ok('без „чакат“ по редовете', badges(h).length === 0);
  }

  section('5. Непълно четене — не е „0“');
  for (const bad of ['transfers', 'transfer_cargo', 'transfer_cargo_events']) {
    const h = env(ADMIN), real = h.w.reportGetAll;
    let calls = 0;
    h.w.reportGetAll = (t, q) => { calls++; return real(t, q).then(r => { if (t === bad) r.partial = true; return r; }); };
    await dash(h);
    ok(bad + ' partial → „Трансферите не се заредиха“ + „Опитай пак“', !!h.doc.querySelector('.td-pend-err[data-src="transfers"]') && !!h.doc.querySelector('.td-pend-retry'));
    ok(bad + ': без карти, без „Няма чакащи“, без „чакат“', !cards(h).length && !h.doc.getElementById('td-pend-none') && !badges(h).length);
    ok(bad + ': червен toast', h.calls.toast.some(t => /не се заредиха/.test(JSON.stringify(t))), JSON.stringify(h.calls.toast));
    ok(bad + ': останалото в „Днес“ работи', !!rowOf(h, 'Шумен') && h.doc.querySelectorAll('#mod-today select option').length === 5);
    h.w.reportGetAll = real;
    realClick(h.w, h.doc.querySelector('.td-pend-retry'));
    ok(bad + ': при повторния опит — „Зареждане“', /Зареждане: Трансфери\.\.\./.test(sec(h).textContent));
    for (let i = 0; i < 6; i++) await ticks();
    ok(bad + ': „Опитай пак“ показва картите', cards(h).length === 4 && !h.doc.querySelector('.td-pend-err[data-src="transfers"]'), cards(h).length);
  }
  {
    const h = env(ADMIN);
    h.w.reportGetAll = () => Promise.reject(new Error('мрежа'));
    await dash(h);
    ok('хвърлено четене → същият ред, не „0“', !!h.doc.querySelector('.td-pend-err[data-src="transfers"]'));
  }

  section('6. Закъснял отговор от предишно зареждане');
  {
    const h = env(ADMIN), real = h.w.reportGetAll;
    let late;
    h.w.reportGetAll = t => t === 'transfers' ? new Promise(r => { late = r; }) : real(t, 'select=id&order=id.asc');
    await dash(h);
    h.w.reportGetAll = real;
    await dash(h);
    late([]); for (let i = 0; i < 6; i++) await ticks();
    ok('старият отговор не презаписва новия', cards(h).length === 4, cards(h).length);
  }

  report();
})();
