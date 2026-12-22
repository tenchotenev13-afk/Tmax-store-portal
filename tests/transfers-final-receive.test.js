/* Трансфери — крайният получател потвърждава товар с точка на прехвърляне
   НАПРАВО (решение на Тенчо 22.12.2026, сесия transfers-final-receive).

   Точките забравяха „Разтоварен“ / новия транспорт и товарът стоеше
   „чака прехвърляне“ завинаги. Сега recipient_store има „✅ Получен“ и на
   оригиналния товар — само на последното звено (без наследник) и не, ако
   товарът е в товарен лист (свежа проверка в базата преди записа).
   Банерът и картата при вход напомнят само на точката (решение 1).

   Данни (като Монтана-0045 #1): Монтана → Враца → Петрич, палет ×2 за
   Петрич с точка Враца, разтоварен във Враца преди 10 дни → „чака
   прехвърляне“, застоял.

   Покрива:
     a) Петрич: бутонът в картата и в „📥 За потвърждение при мен“; НЕ в
        банера и в картата при вход (tfStoreWaitItems / tfDueForStores).
     b) истински клик → „Избери всички свободни“ → „Запиши“: свежите проверки
        (наследник, товарен лист), POST received ×2 в Петрич; после
        „✅ получен в Петрич (направо…)“, без бутон, транспортът done, изчезва
        от „Чакащи прехвърляне“ (и при Враца), от застоялите (report.js) и от
        броячите.
     c) вече има наследник (локално) → без бутон; получава се на наследника;
        само един запис.
     d) наследник / товарен лист, появили се след зареждането → свежата
        проверка отказва, нищо не се записва; паднало четене → също.
     e) по единица: частично „направо“ → „получени 1/2 … (направо…)“, още в
        път в отчета; Враца не може да разтовари получената единица.
     f) „Проблем“ от Петрич — без промяна.
     g) „➕ От чакащите“ / товарен лист: получен направо не се продължава
        (tfFreshReshipCheck, llTrfContinue).
     h) товар без точка — нищо не се променя (получателят и сега получава).

   Мутационна проверка — виж claude/log/2026-12-22-transfers-final-receive.md.

   Пускане:  node tests/transfers-final-receive.test.js .
*/
process.env.TZ = 'Europe/Sofia';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick } = H;

const STORES = ['Монтана', 'Враца', 'Петрич', 'Логистичен склад Търговище', 'Шумен', 'Централен офис'];
const U = function (store) { return { id: 'u-' + store, email: store + '@temax.bg', display_name: 'Управител ' + store, role: 'manager', store_name: store }; };
const daysAgo = function (n) { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(10, 0, 0, 0); return d.toISOString(); };
const ISO = function (n) { return daysAgo(n).slice(0, 10); };

const T1 = { id: 't1', transfer_num: 'Монтана-0045', from_store: 'Монтана', mode: 'bus', depart_date: ISO(10), depart_time: '08:00',
             departed_at: daysAgo(10), stops: ['Враца'], end_store: 'Петрич', status: 'done', created_at: daysAgo(11) };
const P = { id: 'p', transfer_id: 't1', position: 1, kind: 'pallet', qty: 2, recipient_store: 'Петрич', transfer_points: ['Враца'],
            loaded_at_store: null, prev_cargo_id: null, note: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], goods_doc: null };
/* Товар без точка в същия транспорт — контрола (h). */
const Q = { id: 'q', transfer_id: 't1', position: 2, kind: 'carton', qty: 1, recipient_store: 'Враца', transfer_points: [],
            loaded_at_store: null, prev_cargo_id: null, note: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], goods_doc: null };
/* Наследник на P (c): Враца → Петрич. */
const T2 = { id: 't2', transfer_num: 'Враца-0050', from_store: 'Враца', mode: 'bus', depart_date: ISO(2), depart_time: '08:00',
             departed_at: daysAgo(2), stops: [], end_store: 'Петрич', status: 'sent', created_at: daysAgo(2) };
const S = { id: 's', transfer_id: 't2', position: 1, kind: 'pallet', qty: 2, recipient_store: 'Петрич', transfer_points: [],
            loaded_at_store: null, prev_cargo_id: 'p', note: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], goods_doc: null };

const ev = function (id, cargo, event, store, unit, ago) {
  return { id: id, cargo_id: cargo.id, transfer_id: cargo.transfer_id, event: event, store_name: store, unit: unit,
           resolves_id: null, photos: [], comment: null, created_at: daysAgo(ago == null ? 0 : ago) };
};
const UNL = [ev('u1', P, 'unloaded', 'Враца', 1, 10), ev('u2', P, 'unloaded', 'Враца', 2, 10), ev('q1', Q, 'received', 'Враца', 1, 10)];

/* GET с истинско филтриране: col=eq.v, col=in.(…), or=(…eq./cs.…). */
function filt(rows) {
  return function (url) {
    const q = decodeURIComponent(String(url).split('?')[1] || '');
    return rows().filter(function (r) {
      for (const part of q.split('&')) {
        let m = /^([a-z_]+)=in\.\((.*)\)$/.exec(part);
        if (m && m[2].split(',').indexOf(String(r[m[1]])) < 0) return false;
        m = /^([a-z_]+)=eq\.(.*)$/.exec(part);
        if (m && m[1] !== 'limit' && String(r[m[1]]) !== m[2]) return false;
        m = /^or=\((.*)\)$/.exec(part);
        if (m && !m[1].split(',').some(function (cond) {
          const p = /^([a-z_]+)\.(eq|cs)\.(.*)$/.exec(cond);
          if (!p) return false;
          if (p[2] === 'eq') return String(r[p[1]]) === p[3];
          return (r[p[1]] || []).indexOf(p[3].replace(/^\{"|"\}$/g, '')) >= 0;
        })) return false;
      }
      return true;
    });
  };
}

function env(user, opts) {
  opts = opts || {};
  const db = { transfers: (opts.transfers || [T1]).slice(), cargo: (opts.cargo || [P, Q]).slice(),
               events: (opts.events || UNL).slice(), items: (opts.items || []).slice() };
  const box = { h: null };
  const stored = function () {
    const rows = box.h ? [].concat.apply([], box.h.calls.post.filter(function (p) { return p.table === 'transfer_cargo_events'; })
      .map(function (p) { return Array.isArray(p.body) ? p.body : [p.body]; })) : [];
    return db.events.concat(rows.map(function (r, i) { return Object.assign({ id: 'p-' + i, created_at: new Date().toISOString() }, r); }));
  };
  const h = boot({
    modules: ['stock-differences.js', 'report.js', 'loading.js', 'transfers.js', 'notifications.js'],
    user: user,
    data: {
      users: STORES.map(function (s) { return { store_name: s }; }),
      transfers: filt(function () { return db.transfers; }),
      transfer_cargo: filt(function () { return db.cargo; }),
      transfer_cargo_events: filt(stored),
      loading_list_items: filt(function () { return db.items; }),
      client_orders: [], transport_orders: [], loading_lists: [], loading_list_products: [],
      loading_list_photos: [], app_settings: [], goods_transit: [], stores: [], contacts: [],
      stock_differences: [], differences_reports: [], stock_returns: []
    },
    fail: opts.fail
  });
  box.h = h; h.db = db;
  h.toasts = [];
  const orig = h.w.toast;
  h.w.toast = function (m, c) { h.toasts.push({ m: m, red: c === '#dc2626' }); return orig(m, c); };
  return h;
}
const $ = function (h, s) { return h.doc.querySelector(s); };
const evPosts = function (h) { return h.calls.post.filter(function (p) { return p.table === 'transfer_cargo_events'; }); };
const counter = function (h, k) { const b = $(h, '.trf-counter[data-k="' + k + '"]'); return b ? Number(b.querySelector('.trf-counter-n').textContent) : null; };
async function open(h) { h.w.showModule('transfers'); await ticks(); await ticks(); await ticks(); }
async function card(h, id) { realClick(h.w, H.btn($(h, '#trf-table tbody tr[data-id="' + id + '"]'), 'Отвори')); await ticks(); }
const cardCargo = function (h, cid) { return $(h, '.trf-card-cargo[data-c="' + cid + '"]'); };
const stateOf = function (h, cid) { const c = cardCargo(h, cid); return c ? c.querySelector('.trf-state').textContent : ''; };
const recvBtn = function (h, cid) { const c = cardCargo(h, cid); return c ? c.querySelector('.trf-act-received') : null; };
const freshGets = function (h) {
  return h.calls.get.filter(function (u) { return /transfer_cargo\?.*prev_cargo_id=eq\.p|loading_list_items\?.*transfer_cargo_id=eq\.p/.test(decodeURIComponent(u)); });
};
const stale = function (h, c, evs, hasSucc) {
  const w = h.w, t = c.transfer_id === 't1' ? T1 : T2;
  const d = new Date(); const refD = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return w.reportTransferStale(t, c, evs, !!hasSucc, 7, refD);
};
async function receiveAll(h, cid) {
  realClick(h.w, recvBtn(h, cid)); await ticks();
  const all = $(h, '#tfe-all');
  if (all) { realClick(h.w, all); await ticks(); }
  realClick(h.w, $(h, '#tfe-save')); await ticks(); await ticks(); await ticks();
}

(async function () {

  section('0) преди: товарът чака прехвърляне във Враца и е застоял');
  {
    const h = env(U('Враца'));
    await open(h);
    ok('Враца: „Чакащи прехвърляне при мен“ = 1', counter(h, 'reship') === 1, String(counter(h, 'reship')));
    ok('отчетът: застоял „чака прехвърляне“ (10 дни)', (stale(h, P, UNL) || {}).reason === 'reship', JSON.stringify(stale(h, P, UNL)));
  }

  section('a) Петрич: бутон в картата и в „За потвърждение“, не в банера и при вход');
  {
    const h = env(U('Петрич'));
    await open(h);
    ok('„📥 За потвърждение при мен“ съдържа товара', h.w.tfPendingItems('').some(function (x) { return x.c.id === 'p'; }));
    ok('банерът „пътуват към вас“ — без товара (напомня само на точката)', !h.w.tfStoreWaitItems().some(function (x) { return x.c.id === 'p'; }));
    ok('няма банер #trf-wait-note', !$(h, '#trf-wait-note'));
    const due = h.w.tfDueForStores(['Петрич'], [T1], { t1: [P, Q] }, UNL, {});
    ok('картата при вход (tfDueForStores): 0 за потвърждение', due.confirm === 0 && !due.confirmItems.length, JSON.stringify({ c: due.confirm, n: due.confirmItems.length }));
    await card(h, 't1');
    const b = recvBtn(h, 'p');
    ok('в картата: „✅ Получен (2 остават)“', !!b && /Получен \(2 остават\)/.test(b.textContent), b && b.textContent);
    ok('товар без точка (q) — Петрич няма бутон', !recvBtn(h, 'q'));
  }

  section('b) истински клик: Петрич потвърждава направо → получен, без чакане, без застой');
  {
    const h = env(U('Петрич'));
    await open(h); await card(h, 't1');
    await receiveAll(h, 'p');
    ok('свежите проверки: наследник + товарен лист', freshGets(h).length === 2, String(freshGets(h).length));
    const body = (evPosts(h)[0] || {}).body;
    ok('ЕДИН POST с 2 реда received в Петрич, unit 1 и 2', evPosts(h).length === 1 && Array.isArray(body) && body.length === 2 &&
      body.every(function (r) { return r.event === 'received' && r.store_name === 'Петрич' && r.cargo_id === 'p'; }) &&
      body.map(function (r) { return r.unit; }).join(',') === '1,2', JSON.stringify(body));
    ok('без червен toast', !h.toasts.some(function (t) { return t.red; }), JSON.stringify(h.toasts));
    await open(h);
    ok('транспортът остава „Завършен“', $(h, '#trf-table tr[data-id="t1"] .trf-status').getAttribute('data-status') === 'done');
    ok('броячът „Застояли“ = 0', counter(h, 'stale') === 0, String(counter(h, 'stale')));
    ok('броячът „В път“ = 0', counter(h, 'transit') === 0, String(counter(h, 'transit')));
    await card(h, 't1');
    ok('състоянието: „✅ получен в Петрич (направо, без прехвърляне в Враца)“',
      /✅ получен в Петрич \(направо, без прехвърляне в Враца\)/.test(stateOf(h, 'p')), stateOf(h, 'p'));
    ok('без бутон „Получен“', !recvBtn(h, 'p'));
    ok('„За потвърждение“ — празно', !h.w.tfPendingItems('').some(function (x) { return x.c.id === 'p'; }));
    const evs = h.w.tfEventsOf('t1');
    ok('отчетът (report.js): не е застоял', stale(h, P, evs) === null, JSON.stringify(stale(h, P, evs)));
    ok('отчетът: без отворено състояние', h.w.reportTransferOpenStates(T1, P, evs, false, new Date()).length === 0);
    ok('tfCargoReshipFor(Враца) → null', h.w.tfCargoReshipFor(P, evs, ['Враца'], false) === null);
    ok('банерът при вход за Враца: reship 0', h.w.tfDueForStores(['Враца'], [T1], { t1: [P, Q] }, evs, {}).reship === 0);
    /* Враца от своя акаунт — товарът изчезва от „Чакащи прехвърляне“. */
    const hv = env(U('Враца'), { events: evs });
    await open(hv);
    ok('Враца: „Чакащи прехвърляне при мен“ = 0', counter(hv, 'reship') === 0, String(counter(hv, 'reship')));
    ok('Враца: „От чакащите“ няма какво да предложи', hv.w.tfReshipItems(['Враца'], null).length === 0);
  }

  section('c) вече има наследник → получава се на наследника, без двоен запис');
  {
    const evs = UNL.slice();
    const h = env(U('Петрич'), { transfers: [T1, T2], cargo: [P, Q, S], events: evs });
    await open(h); await card(h, 't1');
    ok('старият товар: „↪ прехвърлен в Враца-0050 #1“', /прехвърлен в Враца-0050 #1/.test(stateOf(h, 'p')), stateOf(h, 'p'));
    ok('старият товар — без бутон „Получен“', !recvBtn(h, 'p'));
    ok('правилото казва „получава се там“', /получава се там/.test(h.w.tfEventAllowed('received', T1, P, evs, 'Петрич', false) || ''));
    ok('„За потвърждение“ — само наследникът', h.w.tfPendingItems('').map(function (x) { return x.c.id; }).join(',') === 's');
    await open(h); await card(h, 't2');
    await receiveAll(h, 's');
    const body = (evPosts(h)[0] || {}).body;
    ok('един POST, само за наследника', evPosts(h).length === 1 && [].concat(body).every(function (r) { return r.cargo_id === 's'; }), JSON.stringify(body));
    ok('без свежата проверка за „направо“ (товарът е без точка)', freshGets(h).length === 0);
  }

  section('d) свежата проверка: наследник / товарен лист след зареждането; паднало четене');
  {
    const h = env(U('Петрич'));
    await open(h); await card(h, 't1');
    h.db.cargo.push(S);                                /* друг го прехвърли междувременно */
    await receiveAll(h, 'p');
    ok('наследник → нищо не е записано', evPosts(h).length === 0);
    ok('червено: „прехвърлен с нов транспорт“', h.toasts.some(function (t) { return t.red && /прехвърлен с нов транспорт/.test(t.m); }), JSON.stringify(h.toasts));

    const h2 = env(U('Петрич'));
    await open(h2); await card(h2, 't1');
    h2.db.items.push({ id: 'li-1', list_id: 'll-9', transfer_cargo_id: 'p' });
    await receiveAll(h2, 'p');
    ok('в товарен лист → нищо не е записано', evPosts(h2).length === 0);
    ok('червено: „получава се по товарния лист“', h2.toasts.some(function (t) { return t.red && /товарния лист/.test(t.m); }), JSON.stringify(h2.toasts));

    const h3 = env(U('Петрич'), { fail: { GET: /loading_list_items/ } });
    await open(h3); await card(h3, 't1');
    await receiveAll(h3, 'p');
    ok('паднало четене → нищо не е записано', evPosts(h3).length === 0);
    ok('червено: „Не успях да проверя“', h3.toasts.some(function (t) { return t.red && /Не успях да проверя/.test(t.m); }), JSON.stringify(h3.toasts));
  }

  section('e) по единица: частично направо');
  {
    /* Враца е разтоварила само единица 1. */
    const evs = [UNL[0], UNL[2]];
    const h = env(U('Петрич'), { events: evs });
    await open(h); await card(h, 't1');
    realClick(h.w, recvBtn(h, 'p')); await ticks();
    ok('прозорчето: единица 1 НЕ е заключена (не е получена в Петрич)', !$(h, '#tfe-u-1').disabled && !$(h, '#tfe-u-2').disabled);
    /* само единица 2: махаме 1 (избрана по подразбиране), слагаме 2 */
    const u1 = $(h, '#tfe-u-1'); u1.checked = false; H.fire(h.w, u1, 'change'); await ticks();
    const u2 = $(h, '#tfe-u-2'); u2.checked = true; H.fire(h.w, u2, 'change'); await ticks();
    realClick(h.w, $(h, '#tfe-save')); await ticks(); await ticks(); await ticks();
    const body = (evPosts(h)[0] || {}).body;
    ok('POST: received unit 2 в Петрич', !Array.isArray(body) && body && body.unit === 2 && body.store_name === 'Петрич', JSON.stringify(body));
    await open(h); await card(h, 't1');
    ok('състоянието: „📦 получени 1/2 в Петрич (направо…)“', /получени 1\/2 в Петрич \(направо/.test(stateOf(h, 'p')), stateOf(h, 'p'));
    const all = h.w.tfEventsOf('t1');
    ok('Враца не може да разтовари единица 2 (вече получена)', !!h.w.tfEventAllowed('unloaded', T1, P, all, 'Враца', false, 2));
    ok('отчетът: още отворен (не всички единици получени)', h.w.reportTransferOpenStates(T1, P, all, false, new Date()).length > 0);
    ok('Петрич: бутонът остава за единица 1 („1 остава“)', /1 остава/.test((recvBtn(h, 'p') || {}).textContent || ''), (recvBtn(h, 'p') || {}).textContent);
  }

  section('f) „Проблем“ от Петрич — без промяна');
  {
    const h = env(U('Петрич'));
    await open(h);
    ok('tfActionsFor съдържа problem', h.w.tfActionsFor(T1, P, UNL).some(function (a) { return a.kind === 'problem' && a.store === 'Петрич'; }));
  }

  section('g) получен направо не се продължава: „От чакащите“ и товарен лист');
  {
    const recv = UNL.concat([ev('r1', P, 'received', 'Петрич', 1, 1), ev('r2', P, 'received', 'Петрич', 2, 1)]);
    /* Враца зарежда, докато товарът още чака; после Петрич го получава. */
    const h = env(U('Враца'));
    await open(h);
    ok('преди: в чакащите', h.w.tfReshipItems(['Враца'], null).length === 1);
    h.db.events = recv;
    const why = await h.w.tfFreshReshipCheck([{ prev_cargo_id: 'p' }]);
    ok('tfFreshReshipCheck → отказ „получен направо в Петрич“', /получен направо в Петрич/.test(why || ''), why);
    ok('tfFreshReshipCheck без чакащ товар → null', (await h.w.tfFreshReshipCheck([{ prev_cargo_id: null }])) === null);
    const hf = env(U('Враца'), { fail: { GET: function (u) { return /transfer_cargo_events/.test(u) && /event=eq\.received/.test(decodeURIComponent(u)); } } });
    await open(hf);
    const whyF = await hf.w.tfFreshReshipCheck([{ prev_cargo_id: 'p' }]);
    ok('tfFreshReshipCheck при паднало четене → отказ, не запис', /Не успях да проверя/.test(whyF || ''), whyF);
    /* Товарен лист от склада: получен направо → без наследник. */
    const W = 'Логистичен склад Търговище';
    const PW = Object.assign({}, P, { id: 'pw', transfer_points: [W], recipient_store: 'Шумен' });
    const evW = [ev('w1', PW, 'unloaded', W, 1, 9), ev('w2', PW, 'unloaded', W, 2, 9),
                 ev('w3', PW, 'received', 'Шумен', 1, 1), ev('w4', PW, 'received', 'Шумен', 2, 1)];
    const hl = env(Object.assign(U(W), { role: 'logistics' }), { cargo: [PW], events: evW });
    const res = await hl.w.llTrfContinue({ id: 'll-1', warehouse: W, list_date: ISO(0), sent_at: daysAgo(0) },
      [{ id: 'row-1', position: 1, transfer_cargo_id: 'pw', store_name: 'Шумен' }]);
    ok('llTrfContinue: n = 0', res && res.ok && res.n === 0, JSON.stringify(res));
    ok('нито транспорт, нито наследник', !hl.calls.post.some(function (p) { return p.table === 'transfers' || p.table === 'transfer_cargo'; }));
    ok('червено: „получен … направо“', hl.toasts.some(function (t) { return t.red && /получен.*направо/.test(t.m); }), JSON.stringify(hl.toasts));
  }

  section('h) товар без точка — както досега');
  {
    const h = env(U('Враца'));
    ok('Враца не може да получи q пак („Вече е отбелязано“)', h.w.tfEventAllowed('received', T1, Q, UNL, 'Враца', false) === 'Вече е отбелязано.');
    ok('Петрич не получава чужд товар без точка', !!h.w.tfEventAllowed('received', T1, Q, UNL.slice(0, 2), 'Петрич', false));
    ok('Монтана (не получател) не получава P', !!h.w.tfEventAllowed('received', T1, P, UNL, 'Монтана', false));
  }

  report();
})().catch(function (e) { console.error(e); process.exit(1); });
