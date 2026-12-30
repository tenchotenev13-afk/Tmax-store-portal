/* „Днес“ → „Изисква намеса“: трите източника заедно — трансфери, товарни
   листи, клиентски заявки (решения на Тенчо 30.12.2026). Всички дни са
   работни (workdaysBetween). Правилата са на модулите: llLiveRows / llHandled,
   isLate / coWaitingSupplier, calcElapsed — тук се заковава, че се викат.

   Мутационна проверка (30.12.2026) — всеки вариант е пуснат и пада:
     M1 календарни дни вместо workdaysBetween · M2 без изключването на ЦО ·
     M3 без !llHandled · M4 arrived се брои · M5 без coWaitingSupplier ·
     M6 без проверката status 'sent' · M7 без llLiveRows · M8 праг „>=“ за лист ·
     M9 „Няма чакащи“ и при провален източник · M10 „Опитай пак“ тегли и трите ·
     M11 празен изпълнител отпада · M12 scope не се гледа.
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick } = H;

const ADMIN = { id: 'u-a', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const REG = { id: 'u-r', email: 'r@temax.bg', display_name: 'Регионален', role: 'accounting', store_name: 'Централен офис',
  is_regional: true, assigned_stores: ['Шумен', 'Добрич'] };
const WH = 'Логистичен склад Търговище', WHD = 'Логистичен склад Добрич';

/* „Сега“ = понеделник, 12.10.2026, 12:00 (без друг ден, ако не е подаден). */
const MON = '2026-10-12';
const at = d => d + 'T09:00:00Z';
const tr = (id, d) => ({ id, transfer_num: 'Т-' + id, from_store: 'Троян', mode: 'bus', depart_date: d, departed_at: at(d), created_at: at(d) });
const cg = (id, rec) => ({ id: 'c' + id, transfer_id: id, position: 1, kind: 'pallet', qty: 1, recipient_store: rec, transfer_points: [], prev_cargo_id: null });
const row = (id, store, x) => Object.assign({ id, store_name: store, kind: 'pallet', pallet_no: 1, pallet_total: 4, purchase_doc: '8044' + id,
  received: false, missing: false, wrong_store: null, approval_status: null }, x || {});
const list = (id, d, items, x) => Object.assign({ id, warehouse: WH, list_date: d, status: 'sent', sent_at: at(d), loading_list_items: items }, x || {});
const co = (id, ful, x) => Object.assign({ id, in_num: 'З-' + id, store_name: 'Троян', fulfiller: ful, delivery: '2026-11-20', status: 'pending',
  co_eta: null, created_at: at('2026-10-09'), date: '2026-10-09' }, x || {});

function env(user, data, now) {
  const h = boot({ modules: ['client-orders.js', 'bulletin.js', 'today.js', 'report.js', 'loading.js'], user, data: {} });
  const w = h.w, Real = w.Date, fixed = new Real((now || MON) + 'T12:00:00').getTime();
  w.Date = class extends Real {
    constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
    static now() { return fixed; }
  };
  w.refreshToday();
  ['bulletins', 'bulletin_tasks', 'task_completions', 'report_snapshots', 'differences_reports', 'stock_returns', 'kasa_storno',
    'kasa_zoborot', 'goods_transit', 'transport_pallets', 'stock_differences', 'transport_orders', 'transfer_cargo_events',
    'daily_turnover', 'report_recipients', 'recurring_task_skips', 'recurring_task_versions'].forEach(t => h.setData(t, []));
  h.setData('recurring_tasks', [{ id: 'r-1', title: 'ВЕЧЕРЕН ОБОРОТ', department: 'trade', task_type: 'info', active: true, sort_order: 1,
    due_weekdays: [0, 1, 2, 3, 4, 5, 6], due_weekday: 2, due_time: null, due_window: false, target_stores: null }]);
  h.setData('users', ['Добрич', 'Кърджали', 'Шумен', 'Троян'].map(s => ({ store_name: s })));
  const d = data || {};
  h.setData('transfers', d.t || []); h.setData('transfer_cargo', d.c || []);
  h.setData('loading_lists', d.l || []); h.setData('client_orders', d.o || []);
  return h;
}
const settle = async () => { for (let i = 0; i < 10; i++) await ticks(); };
async function dash(h) { h.w.loadTodayDashboard(); await settle(); }
const sec = h => h.doc.getElementById('td-pending');
const cards = h => Array.from(h.doc.querySelectorAll('.td-pend-card'));
const card = (h, s) => cards(h).find(c => c.dataset.store === s);
const rowOf = (h, s) => Array.from(h.doc.querySelectorAll('#mod-today [onclick="todayToggleStore(this)"]')).find(r => r.dataset.store === s);
const items = h => Array.from(h.doc.querySelectorAll('.td-pend-item')).map(r => r.textContent);
const errs = h => Array.from(h.doc.querySelectorAll('.td-pend-err')).map(e => e.textContent).join('|');
/* „обект:номер:причина:дни“ за чистата функция */
const flat = g => g.reduce((a, x) => a.concat(x.items.map(i => [x.store, i.label, i.reason, i.age].join(':'))), []).join(' ; ');
const pure = (h, s, scope) => h.w.todayPendingByStore(s, new Date(h.w.TODAY.getTime()), scope || null);

(async function run() {

  section('1. Трансфери — работни дни');
  {
    const T = (d, now) => { const h = env(ADMIN, null, now); return flat(pure(h, { transfers: { transfers: [tr('x', d)], cargo: [cg('x', 'Шумен')], evs: [] } })); };
    ok('в път от петък, днес понеделник → 1 раб. ден → не чака', T('2026-10-09') === '', T('2026-10-09'));
    ok('в път от сряда, днес понеделник → 3 раб. дни → чака', T('2026-10-07') === 'Шумен:Т-x #1:transit:3', T('2026-10-07'));
    /* 24, 25 (и 28.12 — вместо събота 26-и) са почивни: от 22.12 до 29.12 → 23 и 29. */
    ok('празниците не се броят: 22.12 → 29.12 = 2 → не чака', T('2026-12-22', '2026-12-29') === '', T('2026-12-22', '2026-12-29'));
    ok('… а на 30.12 са 3 → чака', /:3$/.test(T('2026-12-22', '2026-12-30')), T('2026-12-22', '2026-12-30'));
  }

  section('2. Товарни листи');
  {
    const h = env(ADMIN), L = (l, sc) => flat(pure(h, { loading: l }, sc)), W = '2026-10-07';
    ok('изпратен преди 3 раб. дни, без отметка → чака; етикет склад · дата', L([list('a', W, [row('1', 'Шумен')])]) === 'Шумен:' + WH + ' · 07.10.2026:unanswered:3', L([list('a', W, [row('1', 'Шумен')])]));
    ok('изпратен преди 2 раб. дни → не', L([list('a', '2026-10-08', [row('1', 'Шумен')])]) === '');
    ok('получен / „Липсва“ / „За друг обект“ → не', L([list('a', W, [row('1', 'Шумен', { received: true }), row('2', 'Шумен', { missing: true }), row('3', 'Шумен', { wrong_store: 'Добрич' })])]) === '');
    ok('отхвърлен ред (не е жив) → не', L([list('a', W, [row('1', 'Шумен', { approval_status: 'rejected' })])]) === '');
    ok('draft / done / partial → не', ['draft', 'done', 'partial'].every(s => L([list('a', W, [row('1', 'Шумен')], { status: s })]) === ''));
    ok('лист без sent_at или без редове не чупи', L([list('a', W, [row('1', 'Шумен')], { sent_at: null }), list('b', W, null)]) === '');
    const g = pure(h, { loading: [list('a', W, [row('1', 'Шумен'), row('2', 'Добрич'), row('3', 'Шумен', { pallet_no: 2 })])] });
    ok('всеки ред — при своя обект', g.map(x => x.store + x.by.loading).join() === 'Шумен2,Добрич1', g.map(x => x.store + x.by.loading).join());
    ok('детайл: вид и номер на единицата + документ', g[0].items[0].detail === 'палет 1 от 4 · 80441', g[0].items[0].detail);
    /* същото като екрана на обекта */
    h.w.currentUser = { role: 'store', store_name: 'Шумен' };
    const mix = [row('1', 'Шумен'), row('2', 'Шумен', { missing: true }), row('3', 'Добрич'), row('4', 'Шумен', { approval_status: 'rejected' }), row('5', 'Шумен')];
    h.w.llStoreLists = [list('a', W, mix)]; h.w.llStoreItems = mix.map(i => Object.assign({ list_id: 'a' }, i));
    ok('броят съвпада с llStoreWaitRows на обекта', h.w.llStoreWaitRows().length === 2 && pure(h, { loading: [list('a', W, mix)] }, ['Шумен'])[0].count === 2);
  }

  section('3. Клиентски заявки');
  {
    const h = env(ADMIN), O = (...o) => flat(pure(h, { orders: o })), OLD = { created_at: at('2026-10-01'), date: '2026-10-01' };
    ok('изтекла дата (петък) → при изпълнителя, 1 раб. ден', O(co('1', 'Шумен', { delivery: '2026-10-09' })) === 'Шумен:З-1:late:1', O(co('1', 'Шумен', { delivery: '2026-10-09' })));
    ok('срок днес → не', O(co('1', 'Шумен', { delivery: MON })) === '');
    ok('7 раб. дни от подаването → чака; 6 → не', O(co('1', 'Шумен', OLD)) === 'Шумен:З-1:old:7' && O(co('1', 'Шумен', { created_at: at('2026-10-02'), date: '2026-10-02' })) === '', O(co('1', 'Шумен', OLD)));
    ok('въведена със задна дата → от датата на заявката', O(co('1', 'Шумен', { date: '2026-10-01' })) === 'Шумен:З-1:old:7');
    const both = O(co('1', 'Шумен', Object.assign({ delivery: '2026-10-08' }, OLD)));
    ok('изтекла + 7 дни → веднъж, „изтекла дата“', both === 'Шумен:З-1:late:2', both);
    ok('done / refused / postponed / arrived → не', ['done', 'refused', 'postponed', 'arrived'].every(s => O(co('1', 'Шумен', Object.assign({ status: s, delivery: '2026-10-01' }, OLD))) === ''));
    ok('изпълнител ЦО → не (и с друго изписване)', O(co('1', 'Централен офис', OLD), co('2', ' ЦЕНТРАЛЕН ОФИС', OLD)) === '');
    ok('празен изпълнител → при заявителя', O(co('1', null, OLD)) === 'Троян:З-1:old:7' && O(co('1', '', OLD)) === 'Троян:З-1:old:7');
    ok('изпълнител = заявител → там', O(co('1', 'Троян', OLD)) === 'Троян:З-1:old:7');
    ok('логистичен склад се брои', O(co('1', WHD, OLD)) === WHD + ':З-1:old:7');
    ok('ЦО е обработил и доставчикът е в срок → не; изтече ли очакваната дата → да',
      O(co('1', 'Шумен', Object.assign({ status: 'processed', co_eta: '2026-10-15' }, OLD))) === '' && O(co('1', 'Шумен', Object.assign({ status: 'processed', co_eta: '2026-10-09' }, OLD))) === 'Шумен:З-1:old:7');
    const sun = env(ADMIN, null, '2026-10-11');
    ok('срок събота, гледано в неделя → поне 1, като lateBadge', flat(pure(sun, { orders: [co('1', 'Шумен', { delivery: '2026-10-10' })] })) === 'Шумен:З-1:late:1');
  }

  section('4. Незареден източник — null, не 0');
  {
    const h = env(ADMIN);
    const g = pure(h, { orders: [co('1', 'Шумен', { delivery: '2026-10-09' })] })[0];
    ok('by: orders 1, другите null', g.by.orders === 1 && g.by.transfers === null && g.by.loading === null, JSON.stringify(g.by));
    ok('без източници → []', pure(h, {}).length === 0 && pure(h, null).length === 0);
  }

  const DATA = {
    t: [tr('w', '2026-10-06')], c: [cg('w', 'Шумен')],
    l: [list('a', '2026-10-07', [row('1', 'Шумен'), row('2', 'Шумен', { pallet_no: 2 }), row('3', 'Кърджали')])],
    o: [co('1', 'Шумен', { delivery: '2026-10-09' }), co('2', WHD, { delivery: '2026-10-08' }), co('3', 'Централен офис', { delivery: '2026-10-01' })]
  };

  section('5. Екранът — admin');
  {
    const h = env(ADMIN, DATA); guard('loadTodayDashboard()', () => {}); await dash(h);
    ok('3 карти, без ЦО', cards(h).map(c => c.dataset.store).join() === ['Шумен', 'Кърджали', WHD].join(), cards(h).map(c => c.dataset.store).join());
    ok('разбивка „Трансфери 1 · Товарни листи 2 · Заявки 1“', /Трансфери 1 · Товарни листи 2 · Заявки 1$/.test(card(h, 'Шумен').textContent), card(h, 'Шумен').textContent);
    ok('само ненулевите', /3?Товарни листи 1$/.test(card(h, 'Кърджали').textContent) && !/Трансфери|Заявки/.test(card(h, 'Кърджали').textContent));
    ok('„най-старото от 4 раб. дни“', /най-старото от 4 раб\. дни/.test(card(h, 'Шумен').textContent));
    ok('„чакат 4“ = сборът', /чакат 4/.test(rowOf(h, 'Шумен').textContent));
    realClick(h.w, card(h, 'Шумен')); await ticks();
    const gr = Array.from(h.doc.querySelectorAll('.td-pend-group')).map(x => x.textContent).join('|');
    ok('три групи', gr === 'Трансфери (1)|Товарни листи (2)|Клиентски заявки (1)', gr);
    ok('редовете: №, детайл, причина, раб. дни', items(h).length === 4 && /палет 1 от 4.*чака отговор.*3 раб\. дни/.test(items(h)[1]) && /З-1.*за Троян · срок 09\.10\.2026.*изтекла дата.*1 раб\. ден$/.test(items(h)[3]), items(h).join('|'));
    const q = t => h.calls.get.filter(u => u.indexOf('/' + t + '?') >= 0 && /limit=1000&offset=0/.test(u)).join();
    ok('заявката за листове — само sent, с редовете', /status=eq\.sent/.test(q('loading_lists')) && /loading_list_items\([^)]*wrong_store[^)]*approval_status/.test(q('loading_lists')));
    ok('заявките — без приключените', /status=not\.in\.\(done,refused,postponed,arrived\)/.test(q('client_orders')));
  }

  section('6. Регионален — само своите, от трите източника');
  {
    const h = env(REG, DATA); await dash(h);
    ok('само Шумен', cards(h).map(c => c.dataset.store).join() === 'Шумен' && !/Кърджали|склад Добрич/.test(sec(h).textContent), cards(h).map(c => c.dataset.store).join());
  }

  section('7. Провален източник — другите се виждат');
  for (const [table, key, msg, left] of [
    ['transfer_cargo', 'transfers', 'Трансферите не се заредиха', 'Товарни листи 2 · Заявки 1'],
    ['loading_lists', 'loading', 'Товарните листи не се заредиха', 'Трансфери 1 · Заявки 1'],
    ['client_orders', 'orders', 'Клиентските заявки не се заредиха', 'Трансфери 1 · Товарни листи 2']]) {
    for (const how of ['partial', 'reject']) {
      const h = env(ADMIN, DATA), real = h.w.reportGetAll, n = key + ' ' + how + ': ';
      h.w.reportGetAll = (t, q) => t !== table ? real(t, q) : how === 'reject' ? Promise.reject(new Error('мрежа')) : real(t, q).then(r => { r.partial = true; return r; });
      await dash(h);
      ok(n + 'точно неговият ред', errs(h) === msg, errs(h));
      ok(n + 'другите се виждат, без 0', card(h, 'Шумен').textContent.endsWith(left) && !/ 0( ·|$)/.test(card(h, 'Шумен').textContent), card(h, 'Шумен').textContent);
      ok(n + 'червен toast', h.calls.toast.some(t => JSON.stringify(t).indexOf(msg) >= 0));
      const asked = []; h.w.reportGetAll = (t, q) => { asked.push(t); return real(t, q); };
      realClick(h.w, h.doc.querySelector('.td-pend-retry[data-src="' + key + '"]')); await settle();
      ok(n + '„Опитай пак“ тегли само него и го връща', !errs(h) && /Трансфери 1 · Товарни листи 2 · Заявки 1$/.test(card(h, 'Шумен').textContent) &&
        asked.indexOf(table) >= 0 && asked.every(t => key === 'transfers' ? /^transfer/.test(t) : t === table), asked.join());
    }
  }
  {
    const h = env(ADMIN), real = h.w.reportGetAll;
    h.w.reportGetAll = (t, q) => t === 'loading_lists' ? Promise.reject(new Error('x')) : real(t, q);
    await dash(h);
    ok('провал + празни други → без „Няма чакащи отметки“', !!errs(h) && !h.doc.getElementById('td-pend-none'));
    const e = env(ADMIN); await dash(e);
    ok('трите прочетени и празни → „Няма чакащи отметки“, разделът остава', /Няма чакащи отметки/.test(sec(e).textContent));
    const m = env(ADMIN, DATA); m.w.llHandled = undefined; await dash(m);
    ok('модулът го няма → „не се заредиха“, не 0', errs(m) === 'Товарните листи не се заредиха' && /Трансфери 1 · Заявки 1$/.test(card(m, 'Шумен').textContent), errs(m));
  }

  report();
})();
