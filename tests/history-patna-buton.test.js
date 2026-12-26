/* История: бутон „🚗 Пътни книжки“ (26.12.2026, patna-istoriya-buton).

   Вижда се само при can_view_all=true от patna-api — ролята не стига; грешка →
   скрит, причината е в конзолата. Отваря patna/?embed=spravka на мястото на
   История; „✕ Затвори“ я връща както е била. Вграденият екран: patna-embed.test.js.

   Пускане: node tests/history-patna-buton.test.js . */
'use strict';
const { boot, ok, section, report, realClick, ticks } = require('../.claude/skills/tmax-jsdom-test/harness');
const settle = async () => { for (let i = 0; i < 8; i++) await ticks(); };

async function env(answer, role = 'accounting', assigned = ['Троян']) {
  const h = boot({ modules: ['transport.js', 'client-orders.js', 'kasa.js', 'kasa-docs.js', 'history.js', 'notifications.js'],
    user: { email: 'l@t.bg', display_name: 'Л', role, store_name: 'Централен офис', assigned_stores: assigned }, data: { stores: [{ name: 'Троян' }] } });
  h.w.transportOrders = []; h.w.clientOrders = [];
  h.w.eval("currentSession='tok-1'");
  h.my = []; h.warns = []; h.toasts = []; h.answer = answer;
  const base = h.w.fetch;
  h.w.fetch = (url, o) => {
    if (!String(url).includes('/functions/v1/patna-api')) return base.call(h.w, url, o);
    h.my.push(JSON.parse(o.body));
    return Promise.resolve(h.answer()).then(a => ({ ok: a[0] === 200, status: a[0], json: () => a[1] === 'html' ? Promise.reject(new Error('json')) : Promise.resolve(a[1]) }));
  };
  h.w.console.warn = (...a) => h.warns.push(a.join(' '));
  h.w.toast = (...a) => h.toasts.push(a);
  h.$ = id => h.doc.getElementById(id);
  h.shown = id => { for (let e = h.$(id); e; e = e.parentElement) if (e.style.display === 'none' && e.id !== 'mod-history' && h.$('mod-history').contains(e)) return false; return !!h.$(id); };
  h.w.loadHistory(); await settle();
  return h;
}
const yes = () => [200, { ok: true, vehicles: [], can_view_all: true }];

(async () => {
  section('1. Кой вижда бутона');
  let h = await env(yes);
  ok('can_view_all=true → вижда се', h.shown('h-patna-btn') && h.$('h-patna-btn').textContent === '🚗 Пътни книжки' && h.warns.length === 0);
  ok('една заявка „my“ с пропуска на портала', h.my.length === 1 && h.my[0].action === 'my' && h.my[0].session === 'tok-1');
  for (const [n, a] of [['false', { ok: true, vehicles: [], can_view_all: false }], ['липсва', { ok: true, vehicles: [] }], ['"true" като текст', { ok: true, can_view_all: 'true' }]]) {
    h = await env(() => [200, a]);
    ok('accounting, can_view_all ' + n + ' → няма бутон', !h.shown('h-patna-btn') && h.my.length === 1);
  }
  h = await env(yes, 'accounting', []);
  ok('счетоводител без обекти (без касови данни, 26.12.2026) → бутонът си е', h.shown('h-patna-btn') && !h.$('h-st-daily'));
  h = await env(() => [200, { ok: true, vehicles: [] }], 'admin');
  ok('решава сървърът, не ролята: admin без can_view_all → няма бутон', !h.shown('h-patna-btn'));

  section('2. Грешка → скрит, причината в конзолата, без toast');
  for (const [n, a] of [['401', () => [401, { ok: false, error: 'Влез отново.' }]], ['500 с can_view_all', () => [500, { ok: true, can_view_all: true }]],
    ['ok:false', () => [200, { ok: false, can_view_all: true }]], ['не е JSON', () => [200, 'html']], ['без мрежа', () => Promise.reject(new TypeError('Failed to fetch'))]]) {
    h = await env(a);
    ok(n, !h.shown('h-patna-btn') && h.warns.filter(x => /Пътни книжки/.test(x)).length === 1 && h.toasts.length === 0 && h.shown('h-sub-daily'), h.warns.join('|'));
  }
  let go; h = await env(() => new Promise(r => { go = r; }));
  h.w.eval("currentSession='tok-2'"); go(yes()); await settle();
  ok('отговор за предишния вход → няма бутон', !h.shown('h-patna-btn'));

  section('3. Отваряне и „✕ Затвори“');
  h = await env(yes);
  realClick(h.w, h.$('h-st-search')); h.$('h-from').value = '2026-11-03';
  h.$('h-results').innerHTML = '<b id="res">резултат</b>';
  realClick(h.w, h.$('h-patna-btn'));
  const f = () => h.$('mod-history').querySelectorAll('iframe');
  ok('рамка към вградената справка, цяла ширина, 80vh', f().length === 1 && f()[0].getAttribute('src') === 'patna/?embed=spravka' && f()[0].style.width === '100%' && f()[0].style.height === '80vh');
  ok('История е скрита, пропускът не е в адреса', !h.shown('h-main') && h.shown('h-patna') && !/tok-/.test(h.$('mod-history').innerHTML));
  realClick(h.w, h.$('h-patna-close'));
  ok('✕ → рамката я няма, История е както беше', f().length === 0 && !h.shown('h-patna') && h.shown('h-sub-search') && !h.shown('h-sub-daily') && h.$('h-from').value === '2026-11-03' && !!h.$('res') && h.shown('h-patna-btn'));
  realClick(h.w, h.$('h-patna-btn'));
  ok('отваря се пак, без нова проверка', f().length === 1 && h.my.length === 1);
  h.answer = () => [200, { ok: true, can_view_all: false }]; h.w.loadHistory(); await settle();
  ok('ново отваряне на История → нова проверка; отнето право → без бутон и рамка', h.my.length === 2 && !h.shown('h-patna-btn') && f().length === 0 && h.shown('h-main'));

  report();
})().catch(e => { console.error(e); process.exit(1); });
