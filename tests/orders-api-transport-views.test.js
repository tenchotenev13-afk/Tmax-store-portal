/* Календар (T7), История (T8) и формата за трансфер (T11) през orders-api
   (Д1, етап 1а, стъпка 2, 29.12.2026, сесия d1-1a-step2).

   Ключът app_settings.orders_api_transport_views е отделен от
   orders_api_transport (таб Транспорт): 'off' / липсва → старите заявки;
   'on' → orders-api за всички; списък обекти → само неглобалните.
   Грешката се вижда — без тихо празно и без минаване към стария път.

   Мутации (29.12.2026), всяка сваля теста:
     - calendar.js: провалът се поглъща (calTrFailed = '');
     - shared.js: глобален потребител минава по новия път при списък;
     - history.js: избраният обект не се праща.

   Пускане: node tests/orders-api-transport-views.test.js . */
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, btn, fire, ok, section, report, ticks } = H;

const STORE = 'Кърджали', KEY = 'orders_api_transport_views';
const MGR = { id: 'k', email: 'k@temax.bg', display_name: 'Управител', role: 'manager', store_name: STORE };
const ADMIN = { id: 'a', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const mon = new Date(); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
const day = i => { const d = new Date(mon); d.setDate(d.getDate() + i); return iso(d); };
const tr = (id, o) => Object.assign({ id, store_name: STORE, status: 'pending', customer_name: 'Клиент-' + id, phone: '0888', address: 'адрес',
  product: 'ДИВАН', date: day(0), delivery: day(2), hour: '14:20', notes: 'TAG-' + id, created_at: '2026-12-01T10:00:00Z' }, o || {});
const expired = { status: 401, body: { ok: false, reason: 'session_expired', message: 'Сесията е изтекла — влез отново.' } };
const good = id => ({ body: { ok: true, rows: [tr(id)] } });

function env(user, key, api) {
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'kasa.js', 'kasa-docs.js', 'history.js', 'notifications.js', 'transfers.js', 'calendar.js'], user,
    data: { app_settings: [{ key: 'orders_api_transport', value: key === 'on' ? 'off' : 'on' }].concat(key === null ? [] : [{ key: KEY, value: key }]),
      transport_orders: [tr('OLD')], client_orders: [], stores: [{ name: STORE }, { name: 'Троян' }], users: [{ store_name: STORE }, { store_name: 'Троян' }],
      bus_routes: [], route_templates: [], transfers: [], transfer_cargo: [], transfer_cargo_events: [], loading_lists: [], loading_list_items: [] },
    ordersApi: api || (() => good('NEW'))
  });
  h.w.eval("currentSession='sess-1'");
  h.old = () => h.calls.get.filter(u => u.indexOf('/rest/v1/transport_orders?') >= 0).map(u => decodeURIComponent(u));
  h.api = () => h.calls.ordersApi;
  h.toasted = re => h.calls.toast.some(t => re.test(t));
  h.text = id => { const e = h.doc.getElementById(id); return e ? e.textContent : ''; };
  return h;
}
/* Задържа заявките към orders-api, за които pick(тяло) е вярно; връща пускането. */
function hold(h, pick) {
  const real = h.w.fetch, q = [];
  h.w.fetch = (u, i) => String(u).indexOf('orders-api') >= 0 && pick(JSON.parse(i.body)) ? new Promise(r => q.push(() => r(real(u, i)))) : real(u, i);
  return () => { q.forEach(f => f()); return q.length; };
}

async function openHist(h) { h.w.renderHistoryShell(); await ticks(6); }
async function search(h, store, from, to) {
  const set = (id, v) => { h.doc.getElementById(id).value = v; };
  set('h-from', from || '2026-11-01'); set('h-to', to || '2026-11-30'); set('h-type', 'transport'); set('h-store', store || '');
  realClick(h.w, btn(h.doc.getElementById('mod-history'), 'Търси →'), 'Търси →'); await ticks(10);
}
const chooseFrom = async (h, s) => { const e = h.doc.getElementById('trf-from'); e.value = s; fire(h.w, e, 'change'); await ticks(10); };
/* Трите места: open — истинският път; body — очакваното тяло; old — старата заявка;
   shown — видим ли е редът; note — маркерът при провал. */
const PLACES = {
  'Календар': {
    open: async h => { h.w.loadCalendar(); await ticks(10); },
    body: () => ({ action: 'transport_week', from: day(0), to: day(6) }),
    old: ['or=(and(delivery.gte.' + day(0) + ',delivery.lte.' + day(6) + '),and(delivery.is.null,date.gte.' + day(0) + ',date.lte.' + day(6) + '))', 'status=neq.refused', 'order=date.asc'],
    shown: (h, id) => h.text('mod-calendar').indexOf('TAG-' + id) >= 0,
    failed: h => /Транспортните заявки не са заредени/.test(h.text('cal-tr-note')) && !/Свободен/.test(h.text('mod-calendar')) && h.toasted(/^Календар: транспортните заявки не са заредени/),
    clean: h => !h.doc.getElementById('cal-tr-note')
  },
  'История': {
    open: async h => { await openHist(h); await search(h); },
    body: () => ({ action: 'transport_history', from: '2026-11-01', to: '2026-11-30' }),
    old: ['order=created_at.desc,id.desc', 'date=gte.2026-11-01', 'date=lte.2026-11-30', 'limit=1000&offset=0'],
    shown: (h, id) => h.text('h-results').indexOf('Клиент-' + id) >= 0,
    failed: h => /Транспортните заявки не са заредени/.test(h.text('h-tr-failed')) && !/Няма записи/.test(h.text('h-results')) && h.toasted(/^История: транспортните заявки не са заредени/),
    clean: h => !h.doc.getElementById('h-tr-failed')
  },
  'Трансфер': {
    open: async h => { h.w.showModule('transfers'); await ticks(8); realClick(h.w, h.doc.getElementById('trf-new'), '+ Нов транспорт'); await ticks(10);
      if (h.doc.getElementById('trf-from')) await chooseFrom(h, STORE); },
    body: () => ({ action: 'transport_link', store: STORE }),
    old: ['select=id,date,customer_name,address', 'store_name=eq.' + STORE, 'order=created_at.desc', 'limit=300'],
    shown: (h, id) => h.w.eval('tfToOpts').some(o => o.id === id) && h.doc.getElementById('mod-transfers').innerHTML.indexOf('Клиент-' + id) >= 0,
    failed: h => h.w.eval('tfToOpts').length === 0 && !!h.doc.getElementById('trf-save') && h.toasted(/^Транспортните заявки за връзка не са заредени/),
    clean: () => true
  }
};
const same = (b, want) => !!b && b.session === 'sess-1' && Object.keys(b).length === Object.keys(want).length + 1 && Object.keys(want).every(k => b[k] === want[k]);

(async function () {
  for (const [name, P] of Object.entries(PLACES)) {
    section(name);
    /* Старият път — и при включен orders_api_transport (env го обръща). */
    for (const [why, user, key] of [['off', MGR, 'off'], ['off, admin', ADMIN, 'off'], ['ключът липсва', MGR, null], ['друг обект', MGR, 'Троян'],
      ['глобален при списък', ADMIN, 'Троян, ' + STORE + ',' + ADMIN.store_name]]) {
      const h = env(user, key); await P.open(h);
      const u = h.old()[0] || '';
      ok(why + ': една стара заявка, 0 към orders-api', h.old().length === 1 && h.api().length === 0, h.old().length + '/' + h.api().length);
      ok(why + ': заявката е както преди', P.old.every(x => u.indexOf(x) >= 0) && (u.indexOf('store_name=eq.' + STORE) >= 0) === (user === MGR || name === 'Трансфер'), u);
      ok(why + ': редът е на екрана', P.shown(h, 'OLD')); h.close();
    }
    for (const [why, user, key] of [['on', MGR, 'on'], ['on, admin', ADMIN, 'on'], ['обектът е в списъка', MGR, 'Троян , ' + STORE]]) {
      const h = env(user, key); await P.open(h);
      ok(why + ': една заявка с пропуска и верните параметри, 0 стари', h.api().length === 1 && same(h.api()[0], P.body()) && h.old().length === 0, JSON.stringify(h.api()));
      ok(why + ': редът е на екрана, без маркер', P.shown(h, 'NEW') && P.clean(h)); h.close();
    }
    for (const [why, r] of [['500', { status: 500, body: { ok: false, message: 'Вътрешна грешка.' } }], ['403', { status: 403, body: { ok: false, message: 'Нямате достъп.' } }],
      ['паднала първа страница', { status: 500, body: { ok: false, partial: true, message: 'Прекъсна.', rows: [] } }], ['200 без rows', { body: { ok: true } }]]) {
      let bad = true; const h = env(MGR, 'on', () => bad ? r : good('NEW')); await P.open(h);
      ok(why + ': тоаст и маркер, не празно като успех', P.failed(h), h.calls.toast.join('|'));
      ok(why + ': без минаване към стария път', h.old().length === 0 && h.api().length === 1);
      if (name !== 'Трансфер') { bad = false; await P.open(h); ok(why + ': следващото зареждане чисти маркера', P.shown(h, 'NEW') && P.clean(h)); }
      h.close();
    }
    {
      const h = env(MGR, 'on', b => b.session === 'sess-2' ? good('NEW') : expired); const real = h.w.fetch;
      h.w.fetch = (u, i) => String(u).indexOf('/functions/v1/auth-login') >= 0
        ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, session: 'sess-2', user: MGR }) }) : real(u, i);
      await P.open(h);
      ok('401: модалът за повторен вход', !!h.doc.getElementById('kasa-reauth') && h.api().length === 1);
      h.doc.getElementById('kasa-reauth-pass').value = 'x';
      realClick(h.w, h.doc.getElementById('kasa-reauth-ok'), 'Влез'); await ticks(14);
      ok('401: втора заявка с новия пропуск, редът е тук', h.api().length === 2 && h.api()[1].session === 'sess-2' && h.old().length === 0 && P.shown(h, 'NEW'), JSON.stringify(h.api())); h.close();
    }
    {
      const h = env(MGR, 'on', () => expired); await P.open(h);
      realClick(h.w, h.doc.getElementById('kasa-reauth-cancel'), 'Отказ'); await ticks(10);
      ok('401, отказан вход: маркер', P.failed(h) && h.old().length === 0); h.close();
    }
  }

  section('Наистина празно — без маркер');
  {
    const h = env(MGR, 'on', () => ({ body: { ok: true, rows: [] } }));
    await PLACES['Календар'].open(h); await PLACES['История'].open(h);
    ok('Календар: „Свободен“', /Свободен/.test(h.text('mod-calendar')) && !h.doc.getElementById('cal-tr-note'));
    ok('История: „Няма записи“', /Няма записи/.test(h.text('h-results')) && !h.doc.getElementById('h-tr-failed'));
    ok('ключът е прочетен веднъж', h.calls.get.filter(u => u.indexOf(KEY) >= 0).length === 1); h.close();
  }

  section('Непълно четене');
  {
    const h = env(MGR, 'on', () => ({ status: 500, body: { ok: false, partial: true, rows: [tr('P1'), tr('P2')] } }));
    await PLACES['Календар'].open(h);
    ok('Календар: редовете, маркер и тоаст', PLACES['Календар'].shown(h, 'P1') && /прочетени 2 реда/.test(h.text('cal-tr-note')) && h.toasted(/^Календар: заредени са само 2/), h.text('cal-tr-note'));
    ok('Календар: празният ден не е „Свободен“', /Непълно/.test(h.text('mod-calendar')) && !/Свободен/.test(h.text('mod-calendar')));
    await PLACES['История'].open(h);
    ok('История: редовете, маркер и тоаст', PLACES['История'].shown(h, 'P2') && /Непълни данни — транспорт: прочетени 2 реда/.test(h.text('h-results')) && h.toasted(/Непълни данни — транспорт/));
    h.close();
  }

  section('История — избран обект и печат');
  {
    const h = env(ADMIN, 'on', b => b.store === 'Троян' ? good('TR') : { status: 500, body: { ok: false, message: 'Срив.' } });
    await openHist(h); await search(h, 'Троян');
    ok('избраният обект се праща', h.api().length === 1 && h.api()[0].store === 'Троян' && PLACES['История'].shown(h, 'TR'), JSON.stringify(h.api()));
    let html = ''; h.w.open = () => ({ document: { write: s => { html += s; }, close() {} }, focus() {} });
    h.w.printHistoryReport();
    ok('печат при успех — без предупреждение', /Клиент-TR/.test(html) && !/не са заредени/.test(html));
    await search(h, ''); html = ''; 
    h.w.printHistoryReport();
    ok('печат при провал — предупреждение, не „0“', /Транспортните заявки не са заредени — справката е без тях/.test(html));
    h.close();
  }

  section('Закъснял отговор');
  for (const who of ['друга седмица', 'друг потребител']) {
    const h = env(ADMIN, 'on', b => good(b.session === 'sess-1' ? 'STALE' : 'FRESH'));
    const go = hold(h, b => b.session === 'sess-1');
    if (who === 'друга седмица') h.w.eval('calWeekOffset=1');
    await PLACES['Календар'].open(h);
    h.w.eval("currentSession='sess-2'" + (who === 'друг потребител' ? ';currentUser=' + JSON.stringify(MGR) : ';calWeekOffset=0'));
    await PLACES['Календар'].open(h); const n = go(); await ticks(10);
    ok('Календар, ' + who + ': старият не презаписва', n === 1 && h.api().length === 2 && (who === 'друг потребител' || h.api().some(b => b.from === day(7))) && PLACES['Календар'].shown(h, 'FRESH') && !PLACES['Календар'].shown(h, 'STALE')); h.close();
  }
  for (const who of ['друг период', 'друг потребител']) {
    const h = env(ADMIN, 'on', b => good(b.from === '2026-10-01' ? 'STALE' : 'FRESH'));
    const go = hold(h, b => b.from === '2026-10-01');
    await openHist(h); await search(h, '', '2026-10-01', '2026-10-31');
    if (who === 'друг потребител') h.w.eval('currentUser=' + JSON.stringify(Object.assign({}, ADMIN, { id: 'b', email: 'b@temax.bg' })));
    await search(h); const n = go(); await ticks(10);
    ok('История, ' + who + ': старият не презаписва', n === 1 && h.api().length === 2 && PLACES['История'].shown(h, 'FRESH') && !PLACES['История'].shown(h, 'STALE') &&
      h.w.eval('histData.transport[0].id') === 'FRESH'); h.close();
  }
  {
    const h = env(ADMIN, 'on', b => b.store === STORE ? { status: 500, body: { ok: false, message: 'Срив.' } } : good('FRESH'));
    const go = hold(h, b => b.store === STORE);
    await PLACES['Трансфер'].open(h); await chooseFrom(h, 'Троян'); const n = go(); await ticks(10);
    ok('Трансфер, сменен обект: старият не чисти списъка и не вдига тоаст', n === 1 && h.api().length === 2 && PLACES['Трансфер'].shown(h, 'FRESH') && !h.toasted(/не са заредени/), h.calls.toast.join('|')); h.close();
  }
  report();
})().catch(e => { console.error(e); process.exit(1); });
