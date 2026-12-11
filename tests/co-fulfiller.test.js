/* Изпълнители на заявките към ЦО — без Отдел внос (users.co_fulfiller, 02.12.2026).

   Какво заковава тестът:
     1. предикатът coMyFulfillerNames() за ЦО: supply с co_fulfiller null /
        true → изпълнител, false → не; не-supply в ЦО → не; докато
        rolesLoadRegional() чете колоната (co_fulfiller_pending) → никой;
     2. дочитането в rolesLoadRegional(): колоната е в select-а заедно с
        is_regional; ПРЕДИ отговора звънецът (checkNewOrders) не пита за
        клиентските и не звъни — и за седмината, и за истинския изпълнител;
        СЛЕД отговора Отдел внос не е изпълнител (нито заявка към PostgREST,
        нито звън), а истинският е — и заредените преди това заявки получават
        _isFulfiller наново; паднало четене → null = изпълнител, както преди;
     3. push при заявка към ЦО → pushToPeople() с display_name на активните
        supply в ЦО с co_fulfiller не false — филтърът е в заявката към
        PostgREST; празен списък → нищо (и НЕ pushToAll); паднало четене →
        червен ред в конзолата, без push.

   Пускане:  node tests/co-fulfiller.test.js .
*/
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, dayOffset, tsOffset, ticks } = H;

const CO = 'Централен офис';
const U_VNOS = { id: 'u-vnos', email: 'vnos@temax.bg', display_name: 'Внос Едно', role: 'supply', store_name: CO };
const U_SNAB = { id: 'u-snab', email: 'snab@temax.bg', display_name: 'Снабдяване Едно', role: 'supply', store_name: CO };

/* users в базата — за дочитането (id=eq.) и за списъка на push-а */
const USERS = [
  { id: 'u-vnos',  display_name: 'Внос Едно',        role: 'supply',     store_name: CO, active: true,  co_fulfiller: false, is_regional: false, assigned_stores: [] },
  { id: 'u-snab',  display_name: 'Снабдяване Едно',  role: 'supply',     store_name: CO, active: true,  co_fulfiller: null,  is_regional: false, assigned_stores: [] },
  { id: 'u-snab2', display_name: 'Снабдяване Две',   role: 'supply',     store_name: CO, active: true,  co_fulfiller: true,  is_regional: false, assigned_stores: [] },
  { id: 'u-old',   display_name: 'Напуснал Снаб',    role: 'supply',     store_name: CO, active: false, co_fulfiller: null,  is_regional: false, assigned_stores: [] },
  { id: 'u-acc',   display_name: 'Счетоводител ЦО',  role: 'accounting', store_name: CO, active: true,  co_fulfiller: null,  is_regional: false, assigned_stores: [] }
];

function order(over) {
  return Object.assign({
    status: 'pending', date: dayOffset(0), hour: '10:00', bon: '',
    customer_name: 'Клиент', phone: '0888000000', agent: '',
    product: 'ПРОДУКТ', color: '', sap: '1', qty: 1, unit: 'бр.', items: null,
    delivery: dayOffset(10), note: '', co_eta: null, co_note: null,
    paid_transport: false, transport_id: null, group_id: null,
    created_at: tsOffset(0)
  }, over);
}
const BASE_CO = order({ id: 'b-co', in_num: 'Троян-0001', store_name: 'Троян', fulfiller: CO });
const NEW_CO_1 = order({ id: 'n-co-1', in_num: 'Сливен-0010', store_name: 'Сливен', fulfiller: CO });
const NEW_CO_2 = order({ id: 'n-co-2', in_num: 'Сливен-0011', store_name: 'Сливен', fulfiller: CO });

/* Мини PostgREST за users: eq., not.is.false, select */
function pgUsers(rows, url) {
  const sp = new URL(url).searchParams;
  const out = rows.filter(u => {
    for (const [k, v] of sp) {
      if (k === 'order' || k === 'select') continue;
      if (v === 'not.is.false') { if (u[k] === false) return false; continue; }
      const eq = /^eq\.(.*)$/.exec(v);
      if (eq && String(u[k]) !== eq[1]) return false;
    }
    return true;
  });
  const sel = sp.get('select');
  if (!sel) return out;
  const cols = sel.split(',');
  return out.map(u => { const o = {}; cols.forEach(c => { if (c in u) o[c] = u[c]; }); return o; });
}
/* client_orders за звънеца: fulfiller=in.("…"), store_name=not.in.("…") */
function pgOrders(rows, url) {
  const sp = new URL(url).searchParams;
  const list = v => (/in\.\((.*)\)$/.exec(v) || [, ''])[1].split(',').map(s => s.replace(/"/g, ''));
  return rows.filter(o => {
    const f = sp.get('fulfiller'), s = sp.get('store_name');
    if (f && list(f).indexOf(o.fulfiller) < 0) return false;
    if (s && list(s).indexOf(o.store_name) >= 0) return false;
    return true;
  });
}

function env(user, opts) {
  opts = opts || {};
  const db = { client: [BASE_CO], users: USERS.map(u => Object.assign({}, u, opts.patch && opts.patch[u.id])) };
  const state = { failUsers: false };
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'stock-differences.js', 'push.js', 'notifications.js'],
    user: Object.assign({}, user),
    data: {
      client_orders: url => pgOrders(db.client, url),
      transport_orders: [], users: url => pgUsers(db.users, url),
      stores: [], order_restrictions: [], sap_catalog: [], kasa_reports: [],
      loading_lists: [], loading_list_items: []
    },
    fail: { GET: url => state.failUsers && /\/users\?/.test(url) }
  });
  h.db = db; h.state = state;
  /* jsdom без pretendToBeVisual е „скрит таб“ (document.hidden=true), а от
     11.12.2026 checkNewOrders() не пита нищо в скрит таб — тук табът е видим. */
  Object.defineProperty(h.w.document, 'hidden', { configurable: true, get: () => false });
  h.w.transportOrders = [];
  h.w.clientOrders = [];
  /* Дочитането след вход се задържа, докато тестът не пусне gate.open() */
  let open;
  const gate = new Promise(r => { open = r; });
  h.gate = { open: () => open() };
  const realFetch = h.w.fetch;
  h.w.fetch = function (url, o) {
    if (/\/users\?id=eq\./.test(String(url))) return gate.then(() => realFetch.call(h.w, url, o));
    return realFetch.call(h.w, url, o);
  };
  h.sound = 0;
  h.w.playSound = () => { h.sound++; };
  h.push = { people: [], role: [], all: 0, os: 0 };
  return h;
}
async function cycle(h) { h.w.checkNewOrders(); await ticks(); await ticks(); }
const coQueries = h => h.calls.get.filter(u => /\/client_orders\?/.test(u) && /fulfiller=/.test(u) && /select=id/.test(u));
const newForMe = w => Object.keys(w._coNewForMe || {}).sort();
const names = w => JSON.stringify(w.coMyFulfillerNames());

(async function run() {

  /* ══════════ 1. Предикатът ══════════ */
  section('1. coMyFulfillerNames() за Централен офис');
  {
    const h = env(U_SNAB);
    const { w } = h;
    w.currentUser = Object.assign({}, U_SNAB, { co_fulfiller: null });
    ok('supply, co_fulfiller null → изпълнител', names(w) === '["' + CO + '"]', names(w));
    w.currentUser = Object.assign({}, U_SNAB, { co_fulfiller: true });
    ok('supply, co_fulfiller true → изпълнител', names(w) === '["' + CO + '"]', names(w));
    w.currentUser = Object.assign({}, U_SNAB, { co_fulfiller: false });
    ok('supply, co_fulfiller false → НЕ', names(w) === '[]', names(w));
    w.currentUser = Object.assign({}, U_SNAB);
    ok('supply без прочетена колона (стар вход, без дочитане) → изпълнител, както преди', names(w) === '["' + CO + '"]', names(w));
    w.currentUser = Object.assign({}, U_SNAB, { co_fulfiller: null, co_fulfiller_pending: true });
    ok('supply, докато колоната се чете → никой', names(w) === '[]', names(w));
    w.currentUser = { id: 'u-acc', email: 'acc@temax.bg', role: 'accounting', store_name: CO, co_fulfiller: null };
    ok('не-supply в ЦО (accounting, null) → НЕ', names(w) === '[]', names(w));
    w.currentUser = { id: 'u-adm', email: 'adm@temax.bg', role: 'admin', store_name: CO, co_fulfiller: true };
    ok('не-supply в ЦО (admin, true) → НЕ', names(w) === '[]', names(w));
    w.currentUser = { id: 'u-tro', email: 'tro@temax.bg', role: 'store', store_name: 'Троян', co_fulfiller: false };
    ok('магазин не зависи от колоната', names(w) === '["Троян"]', names(w));
  }

  /* ══════════ 2. Дочитане при вход — Отдел внос ══════════ */
  section('2. Отдел внос: звънецът преди и след отговора на дочитането');
  {
    const h = env(U_VNOS);
    const { w } = h;
    const p = w.rolesLoadRegional();
    await ticks();
    ok('преди отговора: pending и никой не е изпълнител', w.currentUser.co_fulfiller_pending === true && names(w) === '[]', names(w));

    await cycle(h);                         /* първото пускане на звънеца — преди отговора */
    h.db.client.push(NEW_CO_1);
    await cycle(h);                         /* и второ, с нова заявка към ЦО */
    ok('преди отговора: никаква заявка за клиентските към ЦО', coQueries(h).length === 0, JSON.stringify(coQueries(h)));
    ok('преди отговора: без звън', h.sound === 0 && newForMe(w).length === 0, h.sound + ' ' + JSON.stringify(newForMe(w)));

    h.gate.open();
    await p; await ticks();
    ok('след отговора: co_fulfiller=false, pending=false',
      w.currentUser.co_fulfiller === false && w.currentUser.co_fulfiller_pending === false);
    ok('след отговора: is_regional пак се дочита', w.currentUser.is_regional === false);
    const rq = h.calls.get.filter(u => /\/users\?id=eq\.u-vnos/.test(u)).pop() || '';
    ok('дочитането иска co_fulfiller заедно с is_regional',
      /select=is_regional,assigned_stores,co_fulfiller/.test(decodeURIComponent(rq)), rq);
    ok('след отговора: НЕ е изпълнител', names(w) === '[]', names(w));

    await cycle(h);
    h.db.client.push(NEW_CO_2);
    await cycle(h);
    ok('след отговора: никаква заявка за клиентските към ЦО', coQueries(h).length === 0, JSON.stringify(coQueries(h)));
    ok('след отговора: без звън за нова заявка към ЦО', h.sound === 0 && newForMe(w).length === 0, h.sound + ' ' + JSON.stringify(newForMe(w)));
  }

  /* ══════════ 3. Дочитане при вход — истински изпълнител ══════════ */
  section('3. Снабдяване (co_fulfiller null): изпълнител след отговора');
  {
    const h = env(U_SNAB);
    const { w } = h;
    /* заявките са заредени ПРЕДИ отговора → _isFulfiller=false */
    const pre = Object.assign({}, BASE_CO, { _status: 'ok', _days: 0, _isFulfiller: false });
    w.clientOrders = [pre];
    const p = w.rolesLoadRegional();
    await cycle(h);
    ok('преди отговора: без заявка към клиентските и без звън', coQueries(h).length === 0 && h.sound === 0);
    h.gate.open();
    await p; await ticks();
    ok('след отговора: co_fulfiller=null → изпълнител', w.currentUser.co_fulfiller === null && names(w) === '["' + CO + '"]', names(w));
    ok('заредената преди отговора заявка към ЦО е преизчислена (_isFulfiller=true)', w.clientOrders[0]._isFulfiller === true);

    await cycle(h);                         /* базов — тих */
    ok('първият цикъл след отговора пита за fulfiller=ЦО', coQueries(h).length === 1, JSON.stringify(coQueries(h)));
    ok('първият цикъл е тих', h.sound === 0);
    h.db.client.push(NEW_CO_1);
    await cycle(h);
    ok('нова заявка към ЦО → звън', h.sound === 1 && newForMe(w).indexOf('n-co-1') >= 0, h.sound + ' ' + JSON.stringify(newForMe(w)));
  }
  {
    /* Отдел внос: заредената заявка остава НЕ негова след отговора */
    const h = env(U_VNOS);
    const { w } = h;
    w.clientOrders = [Object.assign({}, BASE_CO, { _status: 'ok', _days: 0, _isFulfiller: true })];
    const p = w.rolesLoadRegional();
    h.gate.open(); await p; await ticks();
    ok('Отдел внос: _isFulfiller е преизчислен на false', w.clientOrders[0]._isFulfiller === false);
  }
  {
    /* Паднало дочитане → null, тоест изпълнител, както преди колоната */
    const h = env(U_SNAB);
    const { w } = h;
    h.state.failUsers = true;
    const p = w.rolesLoadRegional();
    h.gate.open(); await p; await ticks();
    ok('паднало четене → co_fulfiller=null, pending=false',
      w.currentUser.co_fulfiller === null && w.currentUser.co_fulfiller_pending === false);
    ok('паднало четене → supply в ЦО пак е изпълнител', names(w) === '["' + CO + '"]', names(w));
  }

  /* ══════════ 3б. Картите при вход (showLoginBanner) ══════════ */
  section('3б. Картите при вход чакат co_fulfiller само при supply');
  {
    const h = env(U_SNAB);
    const { w } = h;
    let shown = 0, sawFulfiller = null;
    w.showLoginBanner = () => { shown++; sawFulfiller = w.clientOrders[0] && w.clientOrders[0]._isFulfiller; };
    w._notifShown = false; w._metricsCount = 0;
    w.clientOrders = [Object.assign({}, BASE_CO, { _status: 'ok', _days: 9, _isFulfiller: false })];
    const p = w.rolesLoadRegional();
    w.renderMetrics(); w.renderMetrics();   /* данните дошли преди отговора */
    ok('преди отговора: картите при вход НЕ са показани', shown === 0, String(shown));
    h.gate.open(); await p; await ticks();
    ok('след отговора: показани веднъж', shown === 1, String(shown));
    ok('и с вече вярното _isFulfiller=true', sawFulfiller === true, String(sawFulfiller));
    w.renderMetrics();
    ok('не се показват втори път', shown === 1, String(shown));
  }
  {
    /* отговорът преди данните → обичайният път: след 2 рендера */
    const h = env(U_SNAB);
    const { w } = h;
    let shown = 0;
    w.showLoginBanner = () => { shown++; };
    w._notifShown = false; w._metricsCount = 0;
    const p = w.rolesLoadRegional();
    h.gate.open(); await p; await ticks();
    ok('отговор преди данните → още нищо', shown === 0, String(shown));
    w.renderMetrics(); w.renderMetrics();
    ok('след 2 рендера → показани', shown === 1, String(shown));
  }
  {
    /* не-supply не чака отговора */
    const h = env({ id: 'u-acc', email: 'acc@temax.bg', display_name: 'Счетоводител ЦО', role: 'accounting', store_name: CO });
    const { w } = h;
    let shown = 0;
    w.showLoginBanner = () => { shown++; };
    w._notifShown = false; w._metricsCount = 0;
    w.rolesLoadRegional();                   /* отговорът виси */
    ok('accounting: без pending', w.currentUser.co_fulfiller_pending !== true);
    w.renderMetrics(); w.renderMetrics();
    ok('accounting: картите при вход — без чакане', shown === 1, String(shown));
  }

  /* ══════════ 4. Push ══════════ */
  section('4. pushNewClientOrder към ЦО');
  const spy = h => {
    const w = h.w;
    w.pushToPeople = (n, t, m) => { h.push.people.push({ n, t, m }); return Promise.resolve({ ok: true }); };
    w.pushToRole = r => { h.push.role.push(r); return Promise.resolve({ ok: true }); };
    w.pushToAll = () => { h.push.all++; return Promise.resolve({ ok: true }); };
    w.osSend = () => { h.push.os++; return Promise.resolve({ ok: true }); };
  };
  const CO_ORDER = { in_num: 'Сливен-0010', store_name: 'Сливен', fulfiller: CO, customer_name: 'Клиент Х' };
  {
    const h = env(U_SNAB);
    spy(h);
    await h.w.pushNewClientOrder(CO_ORDER);
    ok('ЦО → pushToPeople веднъж', h.push.people.length === 1, JSON.stringify(h.push.people));
    const got = h.push.people[0] ? h.push.people[0].n.slice().sort() : [];
    ok('само активните supply в ЦО с co_fulfiller не false (null и true)',
      JSON.stringify(got) === JSON.stringify(['Снабдяване Две', 'Снабдяване Едно']), JSON.stringify(got));
    ok('без Отдел внос, неактивния и accounting', got.indexOf('Внос Едно') < 0 && got.indexOf('Напуснал Снаб') < 0 && got.indexOf('Счетоводител ЦО') < 0);
    ok('заглавие и текст — както преди', h.push.people[0] && /Сливен-0010/.test(h.push.people[0].t) && /Клиент Х · от Сливен/.test(h.push.people[0].m));
    ok('не pushToRole, не pushToAll', h.push.role.length === 0 && h.push.all === 0);
    const u = h.calls.get.filter(x => /\/users\?/.test(x) && /role=eq\.supply/.test(x)).pop() || '';
    const sp = new URL(u).searchParams;
    ok('филтърът е в заявката: co_fulfiller=not.is.false', sp.get('co_fulfiller') === 'not.is.false', u);
    ok('и active=eq.true, store_name=eq.ЦО', sp.get('active') === 'eq.true' && sp.get('store_name') === 'eq.' + CO, u);
  }
  {
    /* Празен списък → истинският pushToPeople не праща нищо, нито до всички */
    const h = env(U_SNAB, { patch: { 'u-snab': { co_fulfiller: false }, 'u-snab2': { co_fulfiller: false } } });
    h.w.pushToAll = () => { h.push.all++; return Promise.resolve({ ok: true }); };
    h.w.osSend = () => { h.push.os++; return Promise.resolve({ ok: true }); };
    const r = await h.w.pushNewClientOrder(CO_ORDER);
    ok('празен списък → без osSend', h.push.os === 0, String(h.push.os));
    ok('празен списък → НЕ pushToAll', h.push.all === 0);
    ok('празен списък → ok:false', r && r.ok === false, JSON.stringify(r));
  }
  {
    /* Паднало четене → червен ред, без push, без хвърляне */
    const h = env(U_SNAB);
    spy(h);
    const errs = [];
    const orig = h.w.console.error;
    h.w.console.error = function () { errs.push([].join.call(arguments, ' ')); };
    h.state.failUsers = true;
    let threw = false, r;
    try { r = await h.w.pushNewClientOrder(CO_ORDER); } catch (e) { threw = true; }
    h.w.console.error = orig;
    ok('паднало четене → не хвърля', !threw);
    ok('паднало четене → без push', h.push.people.length === 0 && h.push.all === 0 && h.push.os === 0 && h.push.role.length === 0);
    ok('паднало четене → ясен ред в конзолата', errs.some(e => /pushNewClientOrder: изпълнителите на ЦО не се прочетоха/.test(e)), JSON.stringify(errs));
    ok('паднало четене → ok:false', r && r.ok === false);
  }
  {
    /* Магазин — непроменено: pushToStores, без четене на users */
    const h = env(U_SNAB);
    const rec = [];
    h.w.pushToStores = s => { rec.push(s); return Promise.resolve({ ok: true }); };
    await h.w.pushNewClientOrder({ in_num: 'М-1', store_name: 'Монтана', fulfiller: 'Троян' });
    ok('магазин → pushToStores(["Троян"])', rec.length === 1 && rec[0][0] === 'Троян');
    ok('магазин → без четене на users', !h.calls.get.some(x => /\/users\?/.test(x) && /role=eq\.supply/.test(x)));
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
