/* notif-hidden-tab.test.js — пулсът checkNewOrders() спира в скрит таб.

   Повод: 11.12.2026 Supabase (Nano) спря два пъти (09:22, 09:41). Основният
   товар беше пулсът на 30 сек (~8–10 заявки на цикъл), който течеше и в
   СКРИТИ табове — Козлодуй сам 456 еднакви заявки за 50 мин.

   Проверява:
   (а) document.hidden=true → цикълът не вика sbGet (нито една GET заявка);
   (б) връщане към видим таб → точно един цикъл веднага;
   (в) две бързи превключвания под 30 сек → един цикъл; след 30 сек — пак един;
   (г) запис, дошъл докато табът е скрит, се обявява след връщане —
       пропуснатият цикъл не пипа _seenIds / _llWatermark / _tfWatermark.

   Цикли НЕ се пускат от реални таймери: setInterval от startPolling() се спира
   веднага (стойността на _poll остава истина — както в живия портал), а
   „тикът на интервала" е директно извикване на checkNewOrders(). Часовникът
   е подменен (w.Date.now), за да се мине 30-те сек без чакане.

   Мутационна проверка (11.12.2026, ръчно, всяко събаря теста):
   · махнат ранен return за document.hidden            → (а), (г) падат;
   · махнато 30-сек ограничение при visibilitychange   → (в) пада;
   · пропуснат цикъл нулира _seenIds                    → (а), (г) падат;
   · пропуснат цикъл мести _llWatermark / _tfWatermark   → (а) пада — САМО
     по пряката сверка на стойността: потребителят тук (supply, ЦО) не чака
     товарни листи / трансфери, затова поведенчески (звук) не се вижда.
   НЕ се хваща (еквивалентен мутант): махнато `document.hidden` от слушателя
   на visibilitychange — checkNewOrders() сам връща рано в скрит таб и не
   пипа _pollLastRun, тоест поведението е същото.

   Пускане:
     node tests/notif-hidden-tab.test.js .
*/
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks } = H;

const USER = {
  email: 'sn@temax.bg', display_name: 'Снабдяване ЦО',
  role: 'supply', store_name: 'Централен офис'
};

const h = boot({
  modules: ['transport.js', 'client-orders.js', 'notifications.js'],
  user: USER,
  data: {}
});
const w = h.w;
const calls = h.calls;
w.transportOrders = [];
w.clientOrders = [];

let sounds = 0, loads = 0;
w.playSound = function () { sounds++; };
w.loadAll = function () { loads++; };

/* Видимост на таба — управлявана от теста. */
let hidden = false;
Object.defineProperty(w.document, 'hidden', { configurable: true, get: () => hidden });
function setVisible(vis) {
  hidden = !vis;
  w.document.dispatchEvent(new w.Event('visibilitychange'));
}

/* Часовник. */
let clock = 1765440000000;
const realNow = w.Date.now;
w.Date.now = function () { return clock; };

/* Управляем fetch: transport_orders връща tIds; всичко останало — празно. */
let tIds = [];
let gets = 0;
function res(body) {
  return Promise.resolve({
    ok: true, status: 200,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body))
  });
}
w.fetch = function (url, o) {
  const u = String(url);
  if (!o || !o.method || o.method === 'GET') gets++;
  if (/transport_orders/.test(u)) return res(tIds.map(id => ({ id: id })));
  return res([]);
};
/* Брой реални цикли = брой заявки към transport_orders (една на цикъл). */
let tGets = 0;
const baseFetch = w.fetch;
w.fetch = function (url, o) {
  if (/\/transport_orders\?/.test(String(url))) tGets++;
  return baseFetch(url, o);
};

const newOrderToasts = () => calls.toast.filter(m => /🔔/.test(String(m)) && /заявк/.test(String(m)));

(async function () {

  section('0. Преди startPolling() връщането към таба не пуска цикъл');
  setVisible(false); setVisible(true);
  await ticks(4);
  ok('нула цикли без активен пулс', tGets === 0, 'tGets=' + tGets);

  /* Пулсът стартира както след вход; реалният таймер се спира веднага. */
  w.startPolling();
  w.clearInterval(w._poll);
  ok('_poll е зададен (истина)', !!w._poll);

  section('1. Видим таб — тих базов цикъл');
  tIds = [1, 2];
  w.checkNewOrders();
  await ticks(4);
  ok('един цикъл', tGets === 1, 'tGets=' + tGets);
  ok('базата е записана (2 id)', Object.keys(w._seenIds || {}).length === 2);
  ok('без звук на базата', sounds === 0);

  section('(а) Скрит таб — тикът на интервала не вика sbGet');
  setVisible(false);
  const seenBefore = JSON.stringify(w._seenIds);
  const llBefore = w._llWatermark, tfBefore = w._tfWatermark;
  const getsBefore = gets;
  tIds = [1, 2, 3];           /* нов запис идва, докато табът е скрит */
  clock += 30000; w.checkNewOrders(); await ticks(4);
  clock += 30000; w.checkNewOrders(); await ticks(4);
  ok('нула GET заявки в скрит таб', gets === getsBefore, 'GET=' + (gets - getsBefore));
  ok('нула цикли към transport_orders', tGets === 1, 'tGets=' + tGets);
  ok('без звук / toast в скрит таб', sounds === 0 && newOrderToasts().length === 0);
  ok('_seenIds не е мръднал', JSON.stringify(w._seenIds) === seenBefore,
     JSON.stringify(w._seenIds));
  ok('_llWatermark не е мръднал', w._llWatermark === llBefore, String(w._llWatermark));
  ok('_tfWatermark не е мръднал', w._tfWatermark === tfBefore, String(w._tfWatermark));

  section('(б) Връщане към видим таб — точно един цикъл');
  setVisible(true);
  await ticks(4);
  ok('точно един цикъл веднага', tGets === 2, 'tGets=' + tGets);

  section('(г) Записът, дошъл в скрит таб, се обявява след връщане');
  ok('звук', sounds === 1, 'sounds=' + sounds);
  ok('toast „Нова заявка"', newOrderToasts().length === 1, JSON.stringify(calls.toast));
  ok('loadAll()', loads === 1, 'loads=' + loads);
  ok('id 3 вече е видяно', !!(w._seenIds && w._seenIds.t_3));

  section('(в) Бързи превключвания под 30 сек — без нов цикъл');
  clock += 5000;  setVisible(false); setVisible(true); await ticks(4);
  clock += 10000; setVisible(false); setVisible(true); await ticks(4);
  ok('пак само 2 цикъла общо (без наплив)', tGets === 2, 'tGets=' + tGets);
  /* Скриване само по себе си не пуска цикъл. */
  clock += 60000; setVisible(false); await ticks(4);
  ok('скриване не пуска цикъл', tGets === 2, 'tGets=' + tGets);
  /* След 30+ сек от последния реален цикъл — пак точно един. */
  setVisible(true); await ticks(4);
  ok('след >30 сек — точно един нов цикъл', tGets === 3, 'tGets=' + tGets);
  clock += 29999; setVisible(false); setVisible(true); await ticks(4);
  ok('на 29.999 сек — нищо', tGets === 3, 'tGets=' + tGets);
  clock += 1; setVisible(false); setVisible(true); await ticks(4);
  ok('на точно 30 сек — един цикъл', tGets === 4, 'tGets=' + tGets);

  section('Тикът на интервала във видим таб си върви както преди');
  clock += 1000; w.checkNewOrders(); await ticks(4);
  ok('директен тик → цикъл', tGets === 5, 'tGets=' + tGets);

  w.Date.now = realNow;
  report();
})();
