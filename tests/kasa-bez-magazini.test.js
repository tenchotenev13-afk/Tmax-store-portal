/* Счетоводител БЕЗ обекти (роля accounting, празен assigned_stores) не вижда
   касови данни — решение на Тенчо 26.12.2026. Правилото е roleNoKasaData()
   (shared.js); границата е в kasa-api (handler.test.ts → 403).

   Покрива: правилото; История (без „Дневен преглед“, без касовите типове, карти,
   Excel и касовите полета в печата; транспорт и клиентски остават); нито една
   заявка към kasa-api; банера при вход. Същото с обекти и за admin — всичко си е.

   Пускане:  node tests/kasa-bez-magazini.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, realClick, ticks } = H;

const D = '2026-09-10';
const user = (role, assigned) => ({ email: 'u@temax.bg', display_name: 'Потребител', role, store_name: 'Централен офис', assigned_stores: assigned });
const DATA = {
  transport_orders: [{ id: 't1', date: D, hour: '10:00', store_name: 'Троян', customer_name: 'Т1', product: 'ПАРКЕТ', address: 'гр. Х', status: 'pending' }],
  client_orders: [{ id: 'c1', in_num: 'Троян-1', date: D, store_name: 'Троян', customer_name: 'К1', items: [{ product: 'МИВКА', sap: '2', qty: 1, unit: 'бр.' }], status: 'pending' }],
  kasa_reports: [{ id: 'k1', store_name: 'Троян', date: D, pos_number: 1, cashier_name: 'Каса 1', cash_turnover: 100, counted_cash: 90, razlika: -3.5, status: 'confirmed' }],
  kasa_storno: [{ id: 's1', store_name: 'Троян', storno_date: D, articles: '96776', article_name: 'А', returned_sum: 31.76, new_sum: 0, reason: 'ГРЕШНА', status: 'draft', kasa_storno_items: [] }],
  kasa_zoborot: [], kasa_documents: [], kasa_glavna: [], loading_lists: [],
  stores: [{ name: 'Троян' }, { name: 'Ловеч' }]
};
function env(u) {
  const h = boot({ modules: ['transport.js', 'client-orders.js', 'kasa.js', 'kasa-docs.js', 'history.js', 'notifications.js'], user: u, data: DATA });
  h.w.transportOrders = []; h.w.clientOrders = [];
  return h;
}
const $ = (h, id) => h.doc.getElementById(id);
const settle = async () => { for (let i = 0; i < 8; i++) await ticks(); await new Promise(r => setTimeout(r, 260)); };
const kasaCalls = h => h.calls.kasaApi.length;

async function openAndSearch(h) {
  guard('loadHistory()', () => h.w.loadHistory());
  await settle();                                   /* „Дневен преглед“ тръгва след 200 ms */
  if ($(h, 'h-st-search')) realClick(h.w, $(h, 'h-st-search'));
  $(h, 'h-from').value = '2026-09-01'; $(h, 'h-to').value = '2026-09-30';
  realClick(h.w, h.doc.querySelector('[onclick="runHistorySearch()"]'));
  await settle();
}
function printed(h) {
  let out = '';
  h.w.open = () => ({ document: { write: s => { out += s; }, close() {} }, focus() {} });
  guard('printHistoryReport()', () => h.w.printHistoryReport());
  return out;
}

(async function run() {
  section('1. roleNoKasaData(): само accounting с празен списък');
  {
    const h = env(user('admin', []));
    const is = (role, a) => { h.w.eval('currentUser=' + JSON.stringify(user(role, a))); return h.w.roleNoKasaData(); };
    ok('accounting с [], null, "{}", "", [""] → true', [[], null, '{}', '', ['']].every(a => is('accounting', a) === true));
    ok('accounting с обекти (масив и низ) → false', is('accounting', ['Троян']) === false && is('accounting', '{"Троян",Ловеч}') === false);
    ok('admin, manager, kasa, logistics без обекти → false', ['admin', 'manager', 'kasa', 'logistics'].every(r => is(r, []) === false));
    h.w.eval('currentUser=null');
    ok('без потребител → false', h.w.roleNoKasaData() === false);
    h.close();
  }

  section('2. История, счетоводител без обекти');
  {
    const h = env(user('accounting', []));
    h.w.localStorage.setItem('temax_hist_subtab', 'daily');   /* запомнен от преди */
    guard('loadHistory()', () => h.w.loadHistory());
    ok('отваря се направо на „Търсене“, и при запомнен „Дневен преглед“', $(h, 'h-sub-search').style.display !== 'none' && !!$(h, 'h-from') && !$(h, 'h-sub-daily'));
    await openAndSearch(h);
    const types = Array.from($(h, 'h-type').options).map(o => o.value);
    ok('типове: само Всички, Транспортни, Клиентски', types.join() === 'all,transport,client', types.join());
    ok('няма „Дневен преглед“', !$(h, 'h-st-daily') && !$(h, 'daily-overview'));
    ok('търсенето се вижда веднага', $(h, 'h-sub-search').style.display !== 'none');
    const txt = $(h, 'h-results').textContent;
    ok('транспорт и клиентски са на екрана', /Транспортни заявки \(1\)/.test(txt) && /Клиентски заявки/.test(txt) && /К1/.test(txt), txt.slice(0, 200));
    ok('няма касова или сторно карта', !/Касови|Сторно|ПОС|EUR/.test(txt), txt.slice(0, 300));
    ok('няма бутон Excel (само касови листове), печатът остава', !h.doc.querySelector('[onclick="exportKasaToExcel()"]') && !!h.doc.querySelector('[onclick="printHistoryReport()"]'));
    const p = printed(h);
    ok('печатът: транспорт и клиентски, без касови полета', /Транспортни заявки/.test(p) && /Клиентски заявки/.test(p) && !/ПОС отчети|касова разлика|Касови/.test(p));
    guard('преки извиквания', () => { h.w.exportKasaToExcel(); h.w.loadDailyOverview(); h.w.goToStornoHistory(); });
    await settle();
    ok('резултатите не са презаписани от прекия loadDailyOverview()', /Транспортни заявки \(1\)/.test($(h, 'h-results').textContent));
    ok('нито една заявка към kasa-api', kasaCalls(h) === 0, JSON.stringify(h.calls.kasaApi));
    h.close();
  }

  for (const [name, u] of [['счетоводител с обекти', user('accounting', ['Троян'])], ['admin без обекти', user('admin', [])]]) {
    section('3. История, ' + name + ' — без промяна');
    const h = env(u);
    await openAndSearch(h);
    const types = Array.from($(h, 'h-type').options).map(o => o.value);
    ok('всичките 5 типа', types.join() === 'all,transport,client,kasa,storno', types.join());
    ok('има „Дневен преглед“ с данни', !!$(h, 'h-st-daily') && /Подали отчет/.test($(h, 'daily-overview').textContent));
    const txt = $(h, 'h-results').textContent;
    ok('има касова и сторно карта', /Касови отчети/.test(txt) && /Сторно бележки/.test(txt), txt.slice(0, 200));
    ok('има Excel', !!h.doc.querySelector('[onclick="exportKasaToExcel()"]'));
    ok('печатът носи касовите полета', /ПОС отчети/.test(printed(h)));
    ok('заявките към kasa-api тръгват', kasaCalls(h) > 0);
    h.close();
  }

  section('4. Банерът при вход');
  {
    const h = env(user('accounting', []));
    guard('showLoginBanner()', () => h.w.showLoginBanner());
    await settle();
    const t = $(h, 'notif-banner').textContent;
    ok('без обекти: няма сторно, касова карта или линк към История', !/сторно|Касов/i.test(t) && !h.doc.querySelector('[onclick="goToStornoHistory()"]'), t);
    ok('без обекти: останалият банер си е', /Всичко е наред/.test(t), t);
    ok('без обекти: без заявка към kasa-api', kasaCalls(h) === 0, JSON.stringify(h.calls.kasaApi));
    h.close();
    for (const u of [user('accounting', ['Троян']), user('admin', [])]) {
      const g = env(u);
      guard('showLoginBanner()', () => g.w.showLoginBanner());
      await settle();
      ok(u.role + ': заявката „banner“ тръгва', g.calls.kasaApi.some(b => b.action === 'banner'));
      g.close();
    }
  }
  report();
})();
