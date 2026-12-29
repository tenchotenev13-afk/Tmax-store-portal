/* „ПЪТНА КНИЖКА“: чуждите книжки вижда само списъкът patna_viewers
   (29.12.2026, сесия 29-12-patna-spravka-samo-spisak).

   Ролята admin НЕ дава достъп: админ, който е и регионален, виждаше през
   „Справка“ чуждите коли. Пуска РЕАЛНИЯ patna-api/handler.ts с истинските
   _shared/session.ts и caller.ts; базата е в паметта, нищо не излиза навън.

     1. admin извън списъка: my.can_view_all=false; list на чужда кола и
        report → 403 с ясен текст, и нищо не е прочетено от записите.
     2. От списъка, без admin: can_view_all=true, list и report минават.
        admin, който е в списъка — също.
     3. Собственик (и собственик, който е admin извън списъка) → своята кола — да, чуждата — не.
     4. reopen_month остава само за admin.

   МУТАЦИИ (29.12.2026, чистият код — зелен): върнато „u.role === "admin" ||“;
   canViewAll винаги false (махнат isViewer); махната проверка в report; в
   list — всяка сваля теста. Оцелял вариант: няма.
   ГРАНИЦА: заявката isViewer в repo.ts е подменена — самата таблица не се чете.

   Пускане:  node tests/patna-spravka-spisak.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeModule = require('node:module');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, 'supabase/functions', f), 'utf8').replace(/^import\s.*$/mg, '').replace(/^export /mg, '');

const NOW = Date.parse('2026-12-29T10:00:00Z');
const U = (id, role) => ({ id, email: id + '@t.bg', role, active: true });
const USERS = { filev: U('filev', 'admin'), lidia: U('lidia', 'accounting'), boss: U('boss', 'admin'), own: U('own', 'accounting') };
const VIEWERS = ['lidia@t.bg', 'boss@t.bg'];
const CAR = (id, who) => ({ id, plate: 'CB000' + id, make: null, user_email: who + '@t.bg', active: true, home_city: null });
const CARS = [CAR(1, 'boss'), CAR(2, 'filev'), CAR(3, 'own')];
const TEXT = 'Нямате достъп до справката за пътните книжки.';

const env = { PORTAL_SESSION_SECRET: 'тест-секрет-' + 'p'.repeat(48), SUPABASE_SERVICE_ROLE_KEY: 'service-' + 'k'.repeat(40) };
const ctx = vm.createContext({ Response, Intl, crypto, TextEncoder, TextDecoder, btoa, atob, console: { log() {}, warn() {}, error: console.error },
  Deno: { env: { get: k => env[k] } } });
const emit = process.emitWarning; process.emitWarning = () => {};
/* strip-only не приема полета в скобите на конструктора — само това се разписва. */
const CTOR = 'constructor(public status: number, public reason: string, message: string) { super(message); }';
const src = ['_shared/session.ts', '_shared/caller.ts', 'patna-api/handler.ts'].map(read).join('\n');
if (src.split(CTOR).length !== 2) throw new Error('HttpError в handler.ts е сменен — обнови CTOR');
const js = nodeModule.stripTypeScriptTypes(src.replace(CTOR, 'status; reason; constructor(status, reason, message) { super(message); this.status = status; this.reason = reason; }'));
process.emitWarning = emit;
vm.runInContext(js, ctx, { filename: 'patna-api.js' });

let reads = 0;
const repo = {
  getUser: async id => USERS[id] || null,
  isViewer: async e => VIEWERS.includes(e),
  names: async () => [],
  vehicles: async e => CARS.filter(c => e === null || c.user_email === e),
  vehicle: async id => CARS.find(c => c.id === id) || null,
  entries: async id => { reads++; return id === null || id === 1 ? [{ id: 1, vehicle_id: 1, user_email: 'boss@t.bg', day: '2026-12-02', start_km: 100, end_km: 150, route: null, note: null }] : []; },
  lastBefore: async () => null, firstAfter: async () => null, months: async () => [], isSubmitted: async () => true,
  reopenMonth: async () => true
};
async function call(who, body) {
  const session = await ctx.signSession({ uid: who, role: 'admin', email: 'fake@t.bg' }, NOW / 1000);
  reads = 0;
  const r = await ctx.handlePatna(new Request('http://x', { method: 'POST', body: JSON.stringify({ ...body, session }) }), () => repo, NOW);
  return { status: r.status, d: await r.json() };
}
const my = who => call(who, { action: 'my' });
const list = (who, id) => call(who, { action: 'list', vehicle_id: id, month: '2026-12' });
const rep = who => call(who, { action: 'report', month: '2026-12' });

(async () => {
  section('1. admin извън списъка');
  let r = await my('filev');
  ok('my → can_view_all=false и само своята кола', r.status === 200 && r.d.can_view_all === false && r.d.vehicles.map(v => v.id).join() === '2', JSON.stringify(r.d));
  r = await list('filev', 1);
  ok('list на чужда кола → 403, записите не са четени', r.status === 403 && r.d.reason === 'forbidden' && reads === 0, JSON.stringify(r));
  r = await rep('filev');
  ok('report → 403 с ясен текст, записите не са четени', r.status === 403 && r.d.error === TEXT && reads === 0, JSON.stringify(r));

  section('2. От списъка');
  for (const who of ['lidia', 'boss']) {
    r = await my(who);
    ok(who + ': can_view_all=true', r.d.can_view_all === true, JSON.stringify(r.d));
    r = await list(who, who === 'boss' ? 3 : 1);
    ok(who + ': list на чужда кола → 200', r.status === 200 && r.d.ok === true, JSON.stringify(r));
    r = await rep(who);
    ok(who + ': report → всички коли', r.status === 200 && r.d.vehicles.length === 3, JSON.stringify(r));
  }

  section('3. Собственик');
  r = await my('own');
  ok('my → can_view_all=false', r.d.can_view_all === false);
  for (const [who, id] of [['own', 3], ['filev', 2]]) {
    r = await list(who, id);
    ok(who + ': своята кола → 200', r.status === 200 && r.d.ok === true, JSON.stringify(r));
  }
  r = await list('own', 1);
  ok('own: чужда кола → 403', r.status === 403);
  r = await rep('own');
  ok('own: report → 403', r.status === 403);

  section('4. reopen_month — само admin, както досега');
  const open = who => call(who, { action: 'reopen_month', vehicle_id: 1, month: '2026-12' });
  ok('admin извън списъка → 200', (await open('filev')).status === 200);
  ok('от списъка, без admin → 403', (await open('lidia')).status === 403);

  report();
})().catch(e => { console.error(e); process.exit(1); });
