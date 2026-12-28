/* „РАБОТНИ ДНИ“ В ТЕКСТА, КЪДЕТО БРОЕНЕТО Е В РАБОТНИ ДНИ (28.12.2026).

   Решение на Тенчо 28.12.2026: числата от calcElapsed / reportLateDays /
   reportWaitDays са в работни дни от 15–18.10.2026, а текстът казваше само
   „дни“. Проверява:
     1) картите при вход (notifications.js);
     2) „Закъснели“, „Закъснял транспорт“, „Необработени от логистичен склад“
        и складовия отчет — в ДВЕТЕ копия (report.js и index.ts на
        send-scheduled-report), с единствено число при 1;
     3) писмото за ЦО (само в index.ts);
     4) календарните броения („Стока на път“, застоялите трансфери) остават „дни“.

   Пускане:  node tests/rabotni-dni-tekst.test.js .
*/
'use strict';
process.env.TZ = 'Europe/Sofia';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeModule = require('node:module');
const { boot, ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
const EDGE = path.join(ROOT, 'supabase/functions/send-scheduled-report/index.ts');
const _w = process.emitWarning; process.emitWarning = function () {};
const JS = nodeModule.stripTypeScriptTypes(fs.readFileSync(EDGE, 'utf8'));
process.emitWarning = _w;

function loadEdge() {
  const ctx = {
    Date, Response, console, Intl, JSON, Math, Object, Array, String, Number, Promise, encodeURIComponent, setTimeout,
    Deno: { env: { get: () => 'X' }, serve: () => {} },
    fetch: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) })
  };
  vm.createContext(ctx);
  vm.runInContext(JS, ctx, { filename: 'send-scheduled-report.js' });
  return ctx;
}
const text = html => String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
/* Число, следвано от голо „ден/дни“ — точно това не бива да остава. */
const BARE = /\d+ (ден|дни)(?![а-я])/;

const USER = { email: 'dobrich@temax.bg', display_name: 'Управител', role: 'manager', store_name: 'Добрич' };

section('1. Картите при вход');
{
  const h = boot({ modules: ['transport.js', 'client-orders.js', 'notifications.js'], user: USER,
    data: { client_orders: [], transport_orders: [], stores: [], kasa_reports: [] } });
  const w = h.w;
  /* Вторник 20.10.2026; ср 07.10 → 9 раб. дни (≥7), вт 13.10 → 5 раб. дни (5–7). */
  const Real = w.Date, ms = new Real(2026, 9, 20, 10).getTime();
  w.Date = class extends Real { constructor(...a) { if (!a.length) super(ms); else super(...a); } static now() { return ms; } };
  w.TODAY = new w.Date(2026, 9, 20);
  const co = (id, date) => ({ id, in_num: id, store_name: 'Варна', fulfiller: 'Добрич', status: 'sent', date,
    created_at: date + 'T08:00:00.000Z', delivery: '2026-10-28', items: [], co_eta: null });
  w.clientOrders = [co('a', '2026-10-07'), co('b', '2026-10-13')];
  w.clientOrders.forEach(o => { o._status = w.calcStatus(o.delivery, o.status); o._isFulfiller = true; });
  w.transportOrders = [];
  w.showLoginBanner();
  const t = text(h.doc.getElementById('notif-banner').innerHTML);
  ok('„1 заявка над 7 работни дни без приключване“', t.indexOf('1 заявка над 7 работни дни без приключване') >= 0, t);
  ok('„Подадени преди повече от 7 работни дни“', t.indexOf('преди повече от 7 работни дни') >= 0, t);
  ok('„за изпълнение над 5 работни дни!“', t.indexOf('за изпълнение над 5 работни дни!') >= 0, t);
  ok('„в рамките на 7-10 работни дни“', t.indexOf('в рамките на 7-10 работни дни') >= 0, t);
  ok('никъде голо „N дни“', !BARE.test(t), t);
  h.close();
}

const h = boot({ modules: ['report.js'], user: Object.assign({}, USER, { role: 'admin' }), data: {} });
const E = loadEdge();

const cross = {
  lateOrders: [
    { store: 'Шумен', in_num: 'Ш-1', customer: 'А', fulfiller: 'Варна', days: 1 },
    { store: 'Шумен', in_num: 'Ш-2', customer: 'Б', fulfiller: 'Варна', days: 3 }],
  lateOrdersByStore: [{ store: 'Шумен', count: 2, maxDays: 3 }, { store: 'Троян', count: 1, maxDays: 1 }],
  lateTransport: [{ store: 'Троян', from: 'Варна', days: 4 }, { store: 'Троян', from: 'Варна', days: 1 }],
  warehousePending: [
    { store: 'Шумен', in_num: 'Ш-1', customer: 'А', warehouse: 'Склад', waitDays: 6, lateDays: 2 },
    { store: 'Шумен', in_num: 'Ш-2', customer: 'Б', warehouse: 'Склад', waitDays: 1, lateDays: 0 }],
  warehousePendingByStore: [{ store: 'Шумен', count: 2, late: 1, oldestWait: 6 }, { store: 'Троян', count: 1, late: 0, oldestWait: 1 }],
  transitByStore: [{ store: 'Шумен', open: 2, stale: 2, noAnswer: 1, undelivered: 1, recon: 0, oldestDays: 9 }],
  transfersStale: { days: 7, total: 0, byStore: [] }
};
const wh = { warehouse: 'Склад', reportDate: '2026-10-18', total: 2, stores: 1, late: 0, oldestWait: 5, groups: [
  { store: 'Шумен', count: 2, late: 0, items: [
    { in_num: 'Ш-1', customer: 'А', date: '2026-10-12', waitDays: 5, lateDays: 0 },
    { in_num: 'Ш-2', customer: 'Б', date: '2026-10-16', waitDays: 1, lateDays: 0 }] }] };

for (const [name, w] of [['report.js', h.w], ['index.ts', E]]) {
  section('2. ' + name + ': отчетите');
  const has = (label, t, s) => ok(label + ' — „' + s + '“', t.indexOf(s) >= 0, t);
  const lateS = text(w.reportLateSectionHtml(cross, true)), lateA = text(w.reportLateSectionHtml(cross, false));
  has('закъснели, по заявка', lateS, '+3 работни дни');
  has('закъснели, по заявка, ед. ч.', lateS, '+1 работен ден');
  has('закъснял транспорт', lateS, '+4 работни дни');
  has('закъснели, по обект', lateA, 'най-старата +3 работни дни');
  has('закъснели, по обект, ед. ч.', lateA, 'най-старата +1 работен ден');
  const whS = text(w.reportWarehousePendingHtml(cross, true)), whA = text(w.reportWarehousePendingHtml(cross, false));
  has('логистичен склад, по заявка', whS, 'чака 6 работни дни');
  has('логистичен склад, по заявка, ед. ч.', whS, 'чака 1 работен ден');
  has('логистичен склад, по обект', whA, 'най-дълго чака 6 работни дни');
  has('логистичен склад, по обект, ед. ч.', whA, 'най-дълго чака 1 работен ден');
  const rep = text(w.reportWarehouseHtml(wh));
  has('складов отчет, шапка', rep, 'най-старата чака 5 работни дни');
  has('складов отчет, ред, ед. ч.', rep, 'чака 1 работен ден');
  ok('никъде голо „N дни“', ![lateS, lateA, whS, whA, rep].some(t => BARE.test(t)));

  section('3. ' + name + ': календарните не се пипат');
  has('Стока на път', text(w.reportTransitListHtml(cross, false)), 'най-старата от 9 дни');
  has('застояли трансфери', text(w.reportTransfersStaleHtml(cross)), 'застояли над 7 дни');
}

section('4. index.ts: писмото за ЦО');
{
  const t = text(E.reportCoOverdueHtml({ reportDate: '2026-10-20', total: 1, processed: [],
    pending: [{ store: 'Шумен', in_num: 'Ш-1', customer: 'А', delivery: '2026-10-19', lateDays: 1, waitDays: 8, itemLines: [] }] }));
  ok('просрочие „1 работен ден“', t.indexOf('1 работен ден') >= 0, t);
  ok('чака „8 работни дни“', t.indexOf('8 работни дни') >= 0, t);
  ok('никъде голо „N дни“', !BARE.test(t), t);
}

h.close();
report();
