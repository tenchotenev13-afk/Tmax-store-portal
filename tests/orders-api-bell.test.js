/* Звънецът (checkNewOrders, T9) през orders-api, действие bell
   (Д1, етап 1а, стъпка 3, 31.12.2026, сесия d1-1a-step3).

   Ключът app_settings.orders_api_bell: 'off' / липсва → двете стари заявки;
   'on' → едно извикване за всички; списък обекти → само неглобалните.
   Сменя се само откъде идват id-тата — базовата снимка, защитата при срив и
   обявяването са същите. 401 → без прозореца за повторен вход и без звук, но с
   една постоянна лента „Сесията е изтекла…“ до успешен вход.

   Мутации (31.12.2026), всяка сваля теста:
     - notifications.js: 401 отваря входа (ordersApiCall без quiet);
     - notifications.js: null → [] и празното се приема за истина (базата се трие);
     - shared.js: глобален потребител минава по новия път при списък;
     - notifications.js: 401 без лентата;
     - shared.js: лентата се дублира при всеки цикъл;
     - shared.js: входът не маха лентата;
     - notifications.js: закъснял 401 от стария пропуск връща лентата.

   Пускане: node tests/orders-api-bell.test.js . */
'use strict';
const fs = require('fs'), path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, section, report, ticks } = H;

const STORE = 'Кърджали', KEY = 'orders_api_bell', CO = 'Централен офис';
const MGR = { id: 'k', email: 'k@temax.bg', display_name: 'Управител', role: 'manager', store_name: STORE };
const ADMIN = { id: 'a', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: CO };
const SUP = { id: 's', email: 's@temax.bg', display_name: 'Снабдяване', role: 'supply', store_name: CO };
const expired = { status: 401, body: { ok: false, reason: 'session_expired', message: 'Сесията е изтекла — влез отново.' } };
const reply = (t, c) => ({ body: { ok: true, t, c } });

/* state.r — отговорът на orders-api; state.t / state.c — старите таблици. */
function env(user, key, r) {
  const state = { r: r || reply(['t1', 't2'], ['c1']), t: ['t1', 't2'], c: ['c1'] };
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'notifications.js'], user,
    data: { app_settings: [{ key: 'orders_api_transport', value: key === 'on' ? 'off' : 'on' }].concat(key === null ? [] : [{ key: KEY, value: key }]),
      transport_orders: () => state.t.map(id => ({ id })),
      client_orders: url => /select=\*/.test(url) ? [{ id: 'c2', in_num: 'Троян-0009', customer_name: 'НОВ КЛИЕНТ', store_name: 'Троян', fulfiller: STORE }] : state.c.map(id => ({ id })) },
    ordersApi: () => state.r
  });
  const w = h.w; h.state = state; h.hidden = false; h.sounds = 0; h.loads = 0;
  Object.defineProperty(w.document, 'hidden', { configurable: true, get: () => h.hidden });
  w.eval("currentSession='sess-1'");
  w.playSound = () => { h.sounds++; }; w.loadAll = () => { h.loads++; };
  h.old = t => h.calls.get.filter(u => u.indexOf('/rest/v1/' + t + '?') >= 0).map(u => decodeURIComponent(u));
  h.api = () => h.calls.ordersApi;
  h.seen = () => w._seenIds === null ? null : Object.keys(w._seenIds).sort().join();
  h.bell = () => h.calls.toast.filter(m => /🔔/.test(String(m)));
  h.coToast = () => { const e = h.doc.getElementById('co-toast'); return e && e.style.display === 'block' ? e.textContent : ''; };
  h.reauth = () => !!h.doc.getElementById('kasa-reauth');
  h.cycle = async () => { w.checkNewOrders(); await ticks(10); };
  h.bars = () => h.doc.querySelectorAll('#bell-expired').length;
  h.quiet = () => h.sounds === 0 && h.loads === 0 && h.calls.toast.length === 0 && !h.coToast() && !h.reauth();
  return h;
}

(async function () {
  section('Старият път: off, липсва, друг обект, глобален при списък');
  for (const [why, user, key] of [['off', MGR, 'off'], ['ключът липсва', MGR, null], ['друг обект', MGR, 'Троян'], ['off, supply в ЦО', SUP, 'off'],
    ['off, admin', ADMIN, 'off'], ['admin при списък', ADMIN, STORE + ',' + CO]]) {
    const h = env(user, key); await h.cycle();
    const t = h.old('transport_orders'), c = h.old('client_orders'), name = user === SUP ? CO : STORE;
    ok(why + ': 0 към orders-api', h.api().length === 0, JSON.stringify(h.api()));
    ok(why + ': заявката за транспорта е както преди', t.length === 1 &&
      t[0].split('?')[1] === 'order=created_at.desc' + (user === ADMIN ? '' : '&store_name=eq.' + user.store_name) + '&select=id', t.join(' | '));
    ok(why + ': клиентските — както преди', user === ADMIN ? c.length === 0 : c.length === 1 &&
      c[0].split('?')[1] === 'order=created_at.desc&fulfiller=in.("' + name + '")&store_name=not.in.("' + name + '")&select=id', c.join(' | '));
    ok(why + ': базова снимка без звук', h.seen() === (user === ADMIN ? 't_t1,t_t2' : 'c_c1,t_t1,t_t2') && h.quiet(), h.seen());
    h.state.t = ['t3', 't1', 't2']; await h.cycle();
    ok(why + ': новата заявка звъни', h.sounds === 1 && h.bell().length === 1 && h.api().length === 0);
    ok(why + ': ключът е прочетен веднъж', h.calls.get.filter(u => u.indexOf(KEY) >= 0).length === 1); h.close();
  }

  section('Новият път: on и обект в списъка');
  for (const [why, user, key] of [['on', MGR, 'on'], ['on, admin', ADMIN, 'on'], ['on, supply в ЦО', SUP, 'on'], ['обектът е в списъка', MGR, 'Троян , ' + STORE]]) {
    const h = env(user, key); await h.cycle();
    const b = h.api()[0] || {};
    ok(why + ': една POST — action bell и session, нищо друго', h.api().length === 1 && b.action === 'bell' && b.session === 'sess-1' && Object.keys(b).length === 2, JSON.stringify(h.api()));
    ok(why + ': 0 GET към двете таблици', h.old('transport_orders').length === 0 && h.old('client_orders').length === 0);
    ok(why + ': първи цикъл — базова снимка без звук', h.seen() === 'c_c1,t_t1,t_t2' && h.quiet(), h.seen()); h.close();
  }

  section('Нова заявка');
  {
    const h = env(MGR, 'on'); await h.cycle();
    h.state.r = reply(['t3', 't1', 't2'], ['c1']); await h.cycle();
    ok('нова id в t → звук, тоаст, презареждане', h.sounds === 1 && h.loads === 1 && h.bell().length === 1 && /Нова заявка е постъпила/.test(h.bell()[0]), h.calls.toast.join('|'));
    ok('без известие за клиентска', !h.coToast());
    h.state.r = reply(['t3', 't1', 't2'], ['c2', 'c1']); await h.cycle();
    const c = h.old('client_orders');
    ok('нова id в c → звук и кликаемото известие с подробности', h.sounds === 2 && /НОВ КЛИЕНТ/.test(h.coToast()), h.coToast());
    ok('дочитането е само за новата', c.length === 1 && c[0].indexOf('id=in.(c2)&select=*') >= 0, c.join(' | '));
    ok('без втори общ тоаст', h.bell().length === 1);
    await h.cycle(); ok('същите id → тишина', h.sounds === 2 && h.loads === 2); h.close();
  }
  {
    const h = env(ADMIN, 'on', reply(['t1'], null)); await h.cycle();
    h.state.r = reply(['t2', 't1'], null); await h.cycle();
    ok('c: null (не се пита) — транспортът звъни', h.sounds === 1 && h.seen() === 't_t1,t_t2', h.seen()); h.close();
  }

  section('Провал — базата се пази, без звук');
  const all = 'c_c1,t_t1,t_t2';
  for (const [why, r, after] of [
    ['t: null', { body: { ok: true, t: null, c: ['c1'], partial_t: true } }], ['c: null', { body: { ok: true, t: ['t1', 't2'], c: null, partial_c: true } }],
    ['t и c празни', reply([], [])], ['500', { status: 500, body: { ok: false, partial: true, t: null, c: null } }],
    ['500 с редове', { status: 500, body: { ok: false, t: ['t1', 't9'], c: ['c9'] } }],
    ['403', { status: 403, body: { ok: false, reason: 'forbidden' } }], ['200 без t и c', { body: { ok: true } }], ['200 с ok:false', { body: { ok: false } }], ['401', expired]]) {
    const h = env(MGR, 'on'); await h.cycle();
    h.state.r = r; await h.cycle(); await h.cycle();
    ok(why + ': _seenIds непроменен, тишина, без прозорец за вход', h.seen() === all && h.quiet(), h.seen() + ' ' + h.calls.toast.join('|'));
    ok(why + ': една заявка на цикъл, без стария път', h.api().length === 3 && h.old('transport_orders').length === 0 && h.old('client_orders').length === 0, String(h.api().length));
    ok(why + ': лента — само при 401, и то една', h.bars() === (why === '401' ? 1 : 0), String(h.bars()));
    h.state.r = reply(['t1', 't2'], ['c1']); await h.cycle();
    ok(why + ': следващият успешен цикъл не обявява старите', h.quiet() && h.seen() === all);
    h.state.r = reply(['t3', 't1', 't2'], ['c1']); await h.cycle();
    ok(why + ': истински новата звъни', h.sounds === 1); h.close();
  }
  {
    const h = env(MGR, 'on', expired); await h.cycle();
    ok('401 на първия цикъл: няма база, без прозорец', h.seen() === null && h.quiet());
    h.state.r = reply(['t1'], ['c1']); await h.cycle();
    ok('после първата снимка е тиха', h.seen() === 'c_c1,t_t1' && h.quiet()); h.close();
  }
  {
    const h = env(MGR, 'on'); await h.cycle(); const real = h.w.fetch;
    h.w.fetch = () => Promise.reject(new TypeError('Failed to fetch')); await h.cycle();
    ok('мрежов срив: базата се пази, тишина', h.seen() === all && h.quiet(), h.calls.toast.join('|'));
    h.w.fetch = real; await h.cycle(); ok('след срива — тишина', h.quiet()); h.close();
  }
  {
    const h = env(MGR, 'on', expired); h.w.ordersApiCall('transport_list'); await ticks(10);
    ok('401 от действие на потребителя пак отваря входа', h.reauth()); h.close();
  }

  section('Лентата при изтекла сесия');
  const withLogin = (h, who) => { const real = h.w.fetch;
    h.w.fetch = (u, i) => String(u).indexOf('/functions/v1/auth-login') >= 0
      ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(who ? { ok: true, session: 'sess-2', user: who } : { ok: false, message: 'Грешна парола.' }) }) : real(u, i); };
  const submit = async h => { h.doc.getElementById('kasa-reauth-pass').value = 'x'; realClick(h.w, h.doc.getElementById('kasa-reauth-ok'), 'Влез'); await ticks(14); };
  {
    const h = env(MGR, 'on'); await h.cycle(); ok('валидна сесия — без лента', h.bars() === 0);
    h.state.r = expired; await h.cycle();
    const bar = h.doc.getElementById('bell-expired');
    ok('401 → видима лента с точния текст', !!bar && bar.style.display !== 'none' && bar.textContent.indexOf('Сесията е изтекла — влез отново, за да получаваш известия за нови заявки') >= 0, bar && bar.textContent);
    await h.cycle(); await h.cycle(); ok('още два цикъла → пак една, същата', h.bars() === 1 && h.doc.getElementById('bell-expired') === bar);
    await new Promise(r => setTimeout(r, 2800)); ok('не изчезва сама', h.bars() === 1);
    realClick(h.w, h.doc.getElementById('bell-expired-login'), 'Влез →'); await ticks(4);
    ok('бутонът отваря входа', h.reauth());
    realClick(h.w, h.doc.getElementById('kasa-reauth-cancel'), 'Отказ'); await ticks(6);
    ok('„Отказ“ → лентата остава', !h.reauth() && h.bars() === 1);
    withLogin(h, null); realClick(h.w, h.doc.getElementById('bell-expired-login'), 'Влез →'); await ticks(4); await submit(h);
    ok('грешна парола → лентата остава', h.reauth() && h.bars() === 1);
    withLogin(h, MGR); await submit(h);
    ok('успешен вход → лентата я няма', !h.reauth() && h.bars() === 0 && h.w.eval('currentSession') === 'sess-2');
    h.state.r = reply(['t3', 't1', 't2'], ['c1']); await h.cycle();
    ok('следващият цикъл е с новия пропуск и обявява пропуснатата', h.api()[h.api().length - 1].session === 'sess-2' && h.sounds === 1 && h.bars() === 0); h.close();
  }
  {
    const h = env(MGR, 'on', expired); await h.cycle(); withLogin(h, MGR);
    h.w.ordersApiCall('transport_list'); await ticks(10); await submit(h);
    ok('вход от друго място също я маха', h.bars() === 0); h.close();
  }
  {
    const h = env(MGR, 'on', expired); const real = h.w.fetch; let go;
    h.w.fetch = (u, i) => String(u).indexOf('orders-api') >= 0 ? new Promise(r => { go = () => r(real(u, i)); }) : real(u, i);
    await h.cycle(); h.w.eval("currentSession='sess-2'"); go(); await ticks(10);
    ok('закъснял 401 от стария пропуск не я показва', h.api().length === 1 && h.bars() === 0); h.close();
  }
  {
    const h = env(MGR, 'on', expired); await h.cycle(); h.w.doLogout(); await ticks(6);
    ok('изход → без лента', h.bars() === 0); h.close();
  }

  section('Скрит таб');
  {
    const h = env(MGR, 'on'); h.hidden = true; const n = h.calls.get.length; await h.cycle();
    ok('0 заявки', h.api().length === 0 && h.calls.get.length === n && h.seen() === null);
    h.hidden = false; await h.cycle(); ok('видим — една', h.api().length === 1); h.close();
  }

  section('Копията във функцията са като в shared.js');
  {
    const h = env(MGR, 'off');
    const src = fs.readFileSync(path.join(process.argv[2] || '.', 'supabase/functions/orders-api/handler.ts'), 'utf8');
    const wh = /export const LOGISTICS_WAREHOUSES = (\[[^\]]*\]);/.exec(src), co = /export const CENTRAL_OFFICE = "([^"]*)";/.exec(src);
    ok('LOGISTICS_WAREHOUSES', !!wh && wh[1].replace(/\s/g, '') === JSON.stringify(h.w.LOGISTICS_WAREHOUSES).replace(/\s/g, ''));
    ok('CENTRAL_OFFICE', !!co && co[1] === h.w.CENTRAL_OFFICE); h.close();
  }
  report();
})().catch(e => { console.error(e); process.exit(1); });
