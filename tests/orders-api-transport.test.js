/* Транспорт през orders-api (Д1, етап 1а, 27.12.2026, сесия d1-1a-transport).

   loadTransport (T1) и checkTransportConflict (T2) зад ключа
   app_settings.orders_api_transport: 'off' / липсва / грешка → старият път;
   'on' → orders-api за всички; списък обекти → само неглобалните им потребители.
   Провал по новия път се вижда — без тихо минаване към стария.

   Мутации (27.12.2026), всяка сваля теста:
     - при грешка тихо се вика sbGetAll по стария път;
     - глобален потребител минава по новия път при списък;
     - тялото е без session.

   Пускане: node tests/orders-api-transport.test.js . */
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, btnExact, ok, section, report, ticks, dayOffset } = H;

const STORE = 'Кърджали', DAY = dayOffset(5);
const MGR = { email: 'k@temax.bg', display_name: 'Управител', role: 'manager', store_name: STORE };
const ADMIN = { email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
/* Глобален, чийто собствен обект е в списъка — пак по стария път. */
const LOGI = { email: 'l@temax.bg', display_name: 'Склад', role: 'logistics', store_name: 'Логистичен склад Добрич' };
const tr = (id, o) => Object.assign({ id, store_name: STORE, status: 'pending', customer_name: 'Клиент ' + id, phone: '0888',
  address: 'адрес', product: 'ДИВАН', sap: '1', qty: 1, unit: 'бр.', date: dayOffset(-1), delivery: DAY, hour: '14:20',
  created_at: '2026-12-01T10:00:00Z' }, o || {});
const expired = { status: 401, body: { ok: false, reason: 'session_expired', message: 'Сесията е изтекла — влез отново.' } };

function env(user, key, api, extra) {
  extra = extra || {};
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'notifications.js'], user,
    data: { app_settings: key === null ? [] : [{ key: 'друг_ключ', value: 'on' }, { key: 'orders_api_transport', value: key }],
      transport_orders: [tr('OLD')], client_orders: [], stores: [{ name: STORE }] },
    ordersApi: api || (() => ({ body: { ok: true, rows: [tr('NEW')] } })), fail: extra.fail
  });
  h.w.eval("currentSession='sess-1'");
  h.old = () => h.calls.get.filter(u => u.indexOf('/rest/v1/transport_orders?') >= 0);
  h.api = () => h.calls.ordersApi;
  h.body = () => h.doc.getElementById('tr-body').textContent;
  h.mark = () => { const e = h.doc.getElementById('tr-partial'); return e && e.style.display !== 'none' ? e.textContent : ''; };
  h.settings = () => h.calls.get.filter(u => u.indexOf('orders_api_transport') >= 0).length;
  return h;
}
async function load(h) { h.w.loadTransport(); await ticks(10); return h; }
async function submit(h) {
  h.w.openTransportModal(); await ticks(4);
  const set = (id, v) => { h.doc.getElementById(id).value = v; };
  set('o-store', STORE); set('o-name', 'Нов'); set('o-phone', '0888'); set('o-addr', 'ул. 1');
  set('o-date', dayOffset(0)); set('o-hour', '14:00'); set('o-delivery', DAY);
  h.doc.querySelector('#o-items .item-product').value = 'ПЛОЧКИ';
  realClick(h.w, btnExact(h.doc.getElementById('transport-modal'), '✓ Подай заявката'), '✓ Подай заявката');
  await ticks(10); return h;
}
const conflict = h => !!h.doc.getElementById('transport-conflict-ov');
const saved = h => h.calls.post.filter(p => p.table === 'transport_orders').length;
const warned = h => h.calls.toast.some(t => /Проверката за конфликт/.test(t));

(async function () {
  section('1. Изключен ключ → старият път, 0 заявки към orders-api');
  for (const [name, user, key, extra] of [['off', MGR, 'off'], ['off, admin', ADMIN, 'off'], ['липсва', MGR, null], ['празен', MGR, ''],
    ['друг обект в списъка', MGR, 'Раднево, Кърджали 2'],
    ['четенето на ключа пада', MGR, 'on', { fail: { GET: u => u.indexOf('app_settings') >= 0 ? { status: 500, body: { message: 'boom' } } : null } }]]) {
    const h = await load(env(user, key, null, extra));
    ok(name + ': T1 — една заявка към transport_orders, 0 към orders-api', h.old().length === 1 && h.api().length === 0, h.old().length + '/' + h.api().length);
    const u = decodeURIComponent(h.old()[0] || '');
    ok(name + ': T1 — подредба, страница и обхват както преди', u.indexOf('order=created_at.desc,id.desc') >= 0 && u.indexOf('limit=1000&offset=0') >= 0 &&
      (u.indexOf('store_name=eq.' + STORE) >= 0) === (user === MGR), u);
    ok(name + ': редът е в таблицата', /Клиент OLD/.test(h.body()));
    await submit(h);
    ok(name + ': T2 — старата заявка, 0 към orders-api, конфликтът е хванат',
      decodeURIComponent(h.old()[1] || '').indexOf('store_name=eq.' + STORE + '&or=(delivery.eq.' + DAY + ',and(delivery.is.null,date.eq.' + DAY + '))') >= 0 &&
      h.api().length === 0 && conflict(h), h.old()[1]);
    h.close();
  }

  section("2. 'on' → orders-api, 0 GET към transport_orders");
  for (const user of [MGR, ADMIN]) {
    const h = await load(env(user, 'on'));
    ok(user.role + ': T1 — точно една заявка, с пропуска', h.old().length === 0 && JSON.stringify(h.api()) === '[{"action":"transport_list","session":"sess-1"}]', JSON.stringify(h.api()));
    ok(user.role + ': редът е в таблицата, без червен ред', /Клиент NEW/.test(h.body()) && !h.mark());
    await submit(h);
    const b = h.api()[1] || {};
    ok(user.role + ': T2 — една заявка за обекта и деня на доставка', h.api().length === 2 && h.old().length === 0 && b.action === 'transport_day' &&
      b.store === STORE && b.day === DAY && b.by === 'delivery' && b.session === 'sess-1', JSON.stringify(b));
    ok(user.role + ': T2 — конфликтът е показан, нищо не е записано', conflict(h) && saved(h) === 0);
    await load(h);
    ok(user.role + ': ключът е прочетен веднъж', h.settings() === 1, h.settings());
    h.close();
  }
  {
    const h = env(MGR, 'on'); let got = null;
    h.w.checkTransportConflict(STORE, DAY, '14:00', c => { got = c; }, ''); await ticks(8);
    ok("T2 без delivery → by:'date'", h.api().length === 1 && h.api()[0].by === 'date' && h.api()[0].day === DAY && got && got.length === 1, JSON.stringify(h.api()));
    h.close();
  }
  {
    const h = await submit(env(MGR, 'on', () => ({ body: { ok: true, rows: [tr('FAR', { hour: '15:00' }), tr('DONE', { status: 'done' })] } })));
    ok('T2 без конфликт → записва, без предупреждение', !conflict(h) && saved(h) === 1 && !warned(h));
    h.close();
  }
  {
    const h = await load(env(MGR, 'on', () => ({ body: { ok: true, rows: [] } })));
    ok('наистина празно → „Няма транспортни заявки“, без червен ред', /Няма транспортни заявки/.test(h.body()) && !h.mark());
    h.close();
  }

  section('3. Списък обекти');
  {
    const list = 'Раднево , ' + STORE + ',' + ADMIN.store_name + ',' + LOGI.store_name;
    let h = await load(env(MGR, list));
    ok('обектът е в списъка → новият път', h.api().length === 1 && h.old().length === 0); h.close();
    for (const g of [ADMIN, LOGI]) {
      h = await load(env(g, list)); await submit(h);
      ok(g.role + ' (глобален) при списък → старият път', h.api().length === 0 && h.old().length === 2, h.api().length + '/' + h.old().length); h.close();
    }
    h = await load(env(ADMIN, STORE));
    h.w.eval('currentUser=' + JSON.stringify(MGR)); await load(h);
    ok('смяна на потребителя без презареждане → решава се наново', h.old().length === 1 && h.api().length === 1); h.close();
  }

  section('4. Непълно четене');
  {
    let bad = true;
    const h = await load(env(MGR, 'on', () => bad ? { status: 500, body: { ok: false, partial: true, rows: [tr('P1'), tr('P2')] } } : { body: { ok: true, rows: [tr('P1')] } }));
    ok('прочетеното е в таблицата', /Клиент P1/.test(h.body()) && /Клиент P2/.test(h.body()));
    ok('червен ред „прочетени 2 реда“', /Непълни данни — транспорт: прочетени 2 реда/.test(h.mark()), h.mark());
    ok('тоаст', h.calls.toast.some(t => /заредени са само 2 — непълни данни/.test(t)), h.calls.toast.join('|'));
    ok('без минаване към стария път', h.old().length === 0);
    bad = false; await load(h);
    ok('след цяло зареждане червеният ред изчезва', !h.mark()); h.close();
  }

  section('5. Грешка → тоаст и маркер, не празна таблица и не старият път');
  for (const [name, r] of [['500', { status: 500, body: { ok: false, message: 'Вътрешна грешка.' } }], ['403', { status: 403, body: { ok: false, reason: 'forbidden', message: 'Неактивен.' } }],
    ['паднала първа страница', { status: 500, body: { ok: false, partial: true, message: 'Четенето прекъсна.', rows: [] } }],
    ['200 без rows', { body: { ok: true } }], ['200, не JSON', { body: null }]]) {
    let bad = true;
    const h = await load(env(MGR, 'on', () => bad ? r : { body: { ok: true, rows: [tr('NEW')] } }));
    ok(name + ': маркер над таблицата', /не са заредени/.test(h.mark()), h.mark());
    ok(name + ': тоаст', h.calls.toast.some(t => /заявките не са заредени/.test(t)), h.calls.toast.join('|'));
    ok(name + ': таблицата казва, че не е заредена', /Заявките не са заредени/.test(h.body()) && !/Няма транспортни заявки/.test(h.body()), h.body());
    h.w.filterTransport('all'); 
    ok(name + ': и след смяна на филтъра', /Заявките не са заредени/.test(h.body()));
    ok(name + ': 0 заявки по стария път', h.old().length === 0 && h.api().length === 1);
    h.w.checkTransportConflict(STORE, DAY, '14:00', () => {}, DAY); await ticks(8);
    ok(name + ': T2 — предупреждението, без старата заявка', warned(h) && h.old().length === 0);
    bad = false; await load(h);
    ok(name + ': следващо зареждане — редът е тук, маркерът го няма', /Клиент NEW/.test(h.body()) && !h.mark());
    h.close();
  }
  {
    const h = env(MGR, 'on'); const real = h.w.fetch;
    h.w.fetch = (u, i) => String(u).indexOf('orders-api') >= 0 ? Promise.reject(new Error('offline')) : real(u, i);
    await load(h);
    ok('мрежов срив: маркер с причината', /Няма връзка със сървъра/.test(h.mark()) && h.old().length === 0, h.mark()); h.close();
  }

  section('6. Изтекла сесия → повторен вход и втора заявка');
  for (const what of ['T1', 'T2']) {
    const h = env(MGR, 'on', b => b.session === 'sess-2' ? { body: { ok: true, rows: [tr('NEW')] } } : expired);
    const real = h.w.fetch;
    h.w.fetch = (u, i) => String(u).indexOf('/functions/v1/auth-login') >= 0
      ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, session: 'sess-2', user: MGR }) }) : real(u, i);
    if (what === 'T1') await load(h); else await submit(h);
    ok(what + ': модалът за повторен вход е отворен', !!h.doc.getElementById('kasa-reauth') && h.api().length === 1);
    h.doc.getElementById('kasa-reauth-pass').value = 'x';
    realClick(h.w, h.doc.getElementById('kasa-reauth-ok'), 'Влез'); await ticks(12);
    ok(what + ': втора заявка с новия пропуск', h.api().length === 2 && h.api()[1].session === 'sess-2' && h.old().length === 0, JSON.stringify(h.api()));
    ok(what + ': резултатът е показан', what === 'T1' ? /Клиент NEW/.test(h.body()) && !h.mark() : conflict(h)); h.close();
  }
  {
    const h = await load(env(MGR, 'on', () => expired));
    realClick(h.w, h.doc.getElementById('kasa-reauth-cancel'), 'Отказ'); await ticks(8);
    ok('отказан вход: маркер, без старата заявка', /Сесията е изтекла/.test(h.mark()) && h.old().length === 0 && /Заявките не са заредени/.test(h.body()), h.mark()); h.close();
  }
  section('7. Закъснял отговор и банерът при вход');
  for (const how of ['друг потребител', 'по-ново зареждане']) {
    const h = env(ADMIN, 'on', b => ({ body: { ok: true, rows: [tr(b.session === 'sess-1' ? 'STALE' : 'FRESH')] } }));
    const real = h.w.fetch; let release;
    h.w.fetch = (u, i) => String(u).indexOf('orders-api') >= 0 && String(i.body).indexOf('sess-1') >= 0
      ? new Promise(r => { release = () => r(real(u, i)); }) : real(u, i);
    await load(h);
    h.w.eval("currentSession='sess-2'" + (how === 'друг потребител' ? ';currentUser=' + JSON.stringify(MGR) : ''));
    await load(h); release(); await ticks(10);
    ok(how + ': старият отговор не презаписва списъка', h.api().length === 2 && /Клиент FRESH/.test(h.body()) && !/STALE/.test(h.body()), h.body()); h.close();
  }
  {
    const h = env(MGR, 'on', () => ({ body: { ok: true, rows: [] } }));
    const real = h.w.fetch; let release;
    h.w.fetch = (u, i) => String(u).indexOf('orders-api') >= 0 ? new Promise(r => { release = () => r(real(u, i)); }) : real(u, i);
    h.w.eval('_notifShown=false;_metricsCount=0;var __b=0;showLoginBanner=function(){__b++;};');
    h.w.loadTransport(); h.w.loadClientOrders(); h.w.loadClientOrders(); await ticks(10);
    ok('две клиентски зареждания, транспортът още тече → банерът чака', h.w.eval('__b') === 0 && h.w.eval('_metricsCount') >= 2);
    release(); await ticks(10);
    ok('транспортът дойде → банерът излиза веднъж', h.w.eval('__b') === 1, h.w.eval('__b')); h.close();
  }
  report();
})().catch(e => { console.error(e); process.exit(1); });
