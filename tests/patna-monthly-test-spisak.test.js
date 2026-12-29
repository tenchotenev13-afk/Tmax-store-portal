/* „ПЪТНА КНИЖКА“: тестовото писмо на patna-monthly е само за admin, който е и
   в patna_viewers (29.12.2026, сесия patna-monthly-test).

   {mode, test:true} пращаше на всеки admin Excel с всички коли — заобикаляше
   правилото „чуждите книжки вижда само списъкът“. Пуска РЕАЛНИЯ
   patna-monthly/handler.ts с истинските patna-api/handler.ts, xlsx-book.js и
   _shared; базата и пощата са в паметта, нищо не излиза навън.

     1. admin извън списъка: report и remind с test:true → 403, без писмо и
        без прочетени записи.
     2. От списъка: admin → писмото само до него; не-admin → 403.
     3. Кронът (публичният ключ, 10-о число 09:00) — до получателя на темата,
        със заключване, без да пита списъка; истинският отчет на ръка от admin —
        също.

   МУТАЦИИ (29.12.2026, чистият код — зелен): вж. claude/log/2026-12-29-patna-monthly-test.md.
   ГРАНИЦА: заявката isViewer в patna-api/repo.ts е подменена; че
   makeMonthlyRepo я носи, се гледа по текста. Подробното — в handler.test.ts (deno).

   Пускане:  node tests/patna-monthly-test-spisak.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeModule = require('node:module');
const XLSX = require('xlsx');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
const raw = f => fs.readFileSync(path.join(ROOT, 'supabase/functions', f), 'utf8');
const read = f => raw(f).replace(/^import\s.*$/mg, '').replace(/^export /mg, '');

const NOW = Date.parse('2027-01-10T07:00:05Z');   // 10-о число, 09:00 по София
const U = (id, role) => ({ id, email: id + '@t.bg', role, active: true });
const USERS = { filev: U('filev', 'admin'), lidia: U('lidia', 'accounting'), boss: U('boss', 'admin') };
const VIEWERS = ['lidia@t.bg', 'boss@t.bg'];

const env = { PORTAL_SESSION_SECRET: 'тест-секрет-' + 'p'.repeat(48), SUPABASE_SERVICE_ROLE_KEY: 'service-' + 'k'.repeat(40) };
const ctx = vm.createContext({ Response, Intl, crypto, TextEncoder, TextDecoder, btoa, atob, console: { log() {}, warn() {}, error: console.error },
  Deno: { env: { get: k => env[k] } } });
/* strip-only не приема полета в скобите на конструктора — само това се разписва. */
const CTOR = 'constructor(public status: number, public reason: string, message: string) { super(message); }';
const api = read('patna-api/handler.ts');
if (api.split(CTOR).length !== 2) throw new Error('HttpError в handler.ts е сменен — обнови CTOR');
/* Двата handler-а имат еднакви имена (json, fail, CORS) — всеки е в свой обхват. */
const src = read('_shared/session.ts') + '\n' + read('_shared/caller.ts') +
  '\nconst { AUTO_BY, buildReport, HttpError, isSwap, needMonth, sofiaToday } = (() => {\n' +
  api.replace(CTOR, 'status; reason; constructor(status, reason, message) { super(message); this.status = status; this.reason = reason; }') +
  '\nreturn { AUTO_BY, buildReport, HttpError, isSwap, needMonth, sofiaToday }; })();\n' +
  'const handleMonthly = (() => {\n' + read('patna-monthly/xlsx-book.js') + '\n' + read('patna-monthly/handler.ts') + '\nreturn handleMonthly; })();\n' +
  'globalThis.handleMonthly = handleMonthly; globalThis.signSession = signSession;';
const emit = process.emitWarning; process.emitWarning = () => {};
const js = nodeModule.stripTypeScriptTypes(src);
process.emitWarning = emit;
vm.runInContext(js, ctx, { filename: 'patna-monthly.js' });

function world() {
  const car = (id, who) => ({ id, plate: 'CB000' + id, make: null, user_email: who + '@t.bg', active: true, home_city: null });
  const e = (id, vehicle_id) => ({ id, vehicle_id, user_email: 'x', day: '2026-12-02', start_km: 100, end_km: 150, route: null, note: null });
  const w = { mails: [], locked: [], reads: 0, asked: [], log: [] };
  w.repo = {
    getUser: async id => USERS[id] || null,
    isViewer: async m => { w.asked.push(m); return VIEWERS.includes(m); },
    vehicles: async () => [car(1, 'own'), car(2, 'other')],
    entries: async () => { w.reads++; return [e(1, 1), e(2, 2)]; },
    months: async () => w.locked.map(id => ({ vehicle_id: id, month: '2026-12-01', submitted_at: '2027-01-10T07:00:05Z', submitted_by: 'x' })),
    lastBefore: async id => e(9, id), firstAfter: async () => null, names: async () => [],
    submitMonth: async id => { w.locked.push(id); return { vehicle_id: id }; },
    closeDay: async () => false,
    topic: async key => ({ key, active: true, test_email: null }),
    overrides: async k => k === 'patna_monthly' ? [{ user_email: 'lidia@t.bg', mode: 'include', channel: 'email' }] : [],
    activeEmails: async l => l, logged: async () => [],
    reserve: async (t, r) => { w.log.push(t + '|' + r); return true; }, release: async () => {}, status: async () => {},
    send: async m => { w.mails.push(m); return true; }
  };
  return w;
}
async function call(w, body, who) {
  const session = who ? { session: await ctx.signSession({ uid: who, role: 'admin', email: 'fake@t.bg' }, NOW / 1000) } : {};
  const r = await ctx.handleMonthly(new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer public-key' }, body: JSON.stringify({ ...body, ...session }) }), () => w.repo, XLSX, NOW);
  return { status: r.status, d: await r.json() };
}
const to = w => [...new Set(w.mails.map(m => m.to))].join();

(async () => {
  for (const mode of ['report', 'remind']) {
    const body = { mode, test: true, month: '2026-12' };
    section(mode + ', test:true');
    let w = world(), r = await call(w, body, 'filev');
    ok('admin извън списъка → 403 с ясен текст', r.status === 403 && r.d.error === 'Тестовият отчет е само за хората, които виждат всички пътни книжки.', JSON.stringify(r));
    ok('… без писмо, без прочетени записи, без маркер', !w.mails.length && !w.reads && !w.log.length && !w.locked.length, JSON.stringify([w.mails.length, w.reads]));
    w = world(); r = await call(w, body, 'lidia');
    ok('от списъка, без admin → 403, без писмо', r.status === 403 && !w.mails.length, JSON.stringify(r));
    w = world(); r = await call(w, body, 'boss');
    ok('admin от списъка → писмото само до него, нищо не е заключено', r.status === 200 && r.d.sent > 0 && to(w) === 'boss@t.bg' && !w.locked.length && !w.log.length, JSON.stringify([r, to(w)]));
  }

  section('Кронът — както досега');
  const w = world(), r = await call(w, { mode: 'report' });
  ok('до получателя на темата, с Excel и заключване', r.status === 200 && to(w) === 'lidia@t.bg' && w.mails[0].attachments.length === 1 && w.locked.join() === '1,2', JSON.stringify([r, to(w), w.locked]));
  ok('списъкът не се пита', !w.asked.length);
  const h = world(), rh = await call(h, { mode: 'report' }, 'filev');
  ok('истинският отчет на ръка от admin извън списъка — пак до получателя, без да пита списъка', rh.status === 200 && to(h) === 'lidia@t.bg' && !h.asked.length, JSON.stringify([rh, to(h)]));

  section('Истинската база носи isViewer');
  ok('makeMonthlyRepo разгъва makeRepo(), а там isViewer чете patna_viewers',
    /return \{ \.\.\.makeRepo\(\)/.test(raw('patna-monthly/repo.ts')) && /async isViewer\(email\) \{\s*return !!ok\(await db\.from\("patna_viewers"\)/.test(raw('patna-api/repo.ts')));

  report();
})().catch(e => { console.error(e); process.exit(1); });
