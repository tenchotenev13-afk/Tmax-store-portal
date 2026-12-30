/* КОЙ ВИКА resend-email, portal-push И send-oborot-report (22.12.2026,
   сесия anon-dostap-opis).

   Публичният ключ стои в кода на портала, затова сам по себе си не е право.
   Тестът пуска РЕАЛНИТЕ функции във vm с истинските _shared/session.ts и
   caller.ts, с подменени fetch, SMTP и часовник. Нищо не излиза навън.

     1. resend-email / portal-push: публичен ключ, изтекъл, подправен пропуск →
        401 и НИЩО изпратено; service ключ (писмата по разписание) и валиден
        пропуск → праща. Липсващ service ключ в средата не отваря функцията.
     2. CALLER_CHECK=observe: непознатият минава, но се записва в лога — без
        адреси и без пропуск. Текстът различава „без“, „изтекъл“ и „подправен“
        пропуск (30.12.2026).
     3. send-oborot-report: кронът (публичен ключ, празно тяло) в 20:45 София
        праща; извън часа — не; to / date / dry_run / recipients_only с
        публичния ключ — 401 и в 20:45; admin — всичко; accounting — само
        recipients_only; управител — 403. Зададен CRON_KEY: само заглавката.
     4. Портал: sendEmail, osSend и whoEdgeCall пращат пропуска; 401 → модалът
        за вход → същата заявка с новия пропуск; отказ → първият отговор.

   МУТАЦИИ (22.12.2026, чистият код — зелен; всяка от 11-те сваля теста): махната
   проверка в resend-email / portal-push; празен секрет съвпада; observe по
   подразбиране; кронът без проверка за празно тяло / за часа / за CRON_KEY; часът по UTC;
   accounting вижда оборота; порталът не праща пропуска; без повторен вход.

   Пускане:  node tests/edge-caller-check.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeModule = require('node:module');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, section, report, ticks } = H;

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, 'supabase/functions', f), 'utf8').replace(/^import\s.*$/mg, '');
const SHARED = ['_shared/session.ts', '_shared/caller.ts'].map(f => read(f).replace(/^export /mg, '')).join('\n');
const FILES = { 'resend-email': 'resend-email/send-email.ts', 'portal-push': 'portal-push/index.ts', 'send-oborot-report': 'send-oborot-report/index.ts' };
const ANON = 'public-key', SERVICE = 'sb_secret_test';
const USERS = [{ store_name: 'Троян', display_name: 'Шеф', email: 'all@x.bg', role: 'accounting', active: true, assigned_stores: null, oborot_report: 'all' }];

/* 20:45 и 15:00 в София, зимно и лятно време */
const WIN = '2026-12-22T18:45:05Z', WIN_DAY = '2026-12-22T13:00:00Z';
const SUM = '2026-07-22T17:45:05Z', SUM_LATE = '2026-07-22T18:45:05Z';

function load(fn, opts) {
  opts = opts || {};
  const env = Object.assign({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: SERVICE,
    PORTAL_SESSION_SECRET: 'тест-секрет', SMTP_USER: 'p@x.bg', SMTP_PASSWORD: 'x', ONESIGNAL_REST_KEY: 'x' }, opts.env || {});
  const sent = [], logs = [];
  let handler = null;
  const at = Date.parse(opts.at || WIN_DAY);
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(at); } static now() { return at; } }
  const log = (...a) => logs.push(a.join(' '));
  const reg = f => { handler = f; };
  const ctx = {
    Response, console: { log, warn: log, error: log }, Intl, JSON, Math, Object, Array, String, Number, Promise, Date: FakeDate,
    encodeURIComponent, setTimeout, RegExp, Set, Map, Error, isFinite, crypto, TextEncoder, TextDecoder, Uint8Array, btoa, atob,
    Deno: { env: { get: k => env[k] }, serve: reg }, serve: reg,
    SMTPClient: class { async send(m) { sent.push({ smtp: true, to: m.to }); } async close() {} },
    fetch: (url, init) => {
      if (((init || {}).method || 'GET') === 'POST') { sent.push({ url, body: JSON.parse(init.body) }); return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) }); }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(/\/users\?/.test(url) ? USERS : []) });
    }
  };
  vm.createContext(ctx);
  const w = process.emitWarning; process.emitWarning = () => {};
  const js = nodeModule.stripTypeScriptTypes(SHARED + '\n' + read(FILES[fn]));
  process.emitWarning = w;
  vm.runInContext(js, ctx, { filename: fn + '.js' });
  const call = async (body, headers) => {
    const r = await handler(new Request('https://x/', { method: 'POST', headers: headers || { Authorization: 'Bearer ' + ANON }, body: JSON.stringify(body) }));
    return { status: r.status, cors: r.headers.get('access-control-allow-origin'), data: await r.json() };
  };
  const pass = (role, agoSec) => ctx.signSession({ uid: 'u-1', role, email: 'ivan@x.bg' }, at / 1000 - (agoSec || 0));
  return { call, pass, sent, logs };
}
const SVC = { Authorization: 'Bearer ' + SERVICE };

(async function () {
  section('1. resend-email и portal-push — кой минава');
  const BODY = {
    'resend-email': { to: ['chuzhd@example.com'], subject: 'Тема', html: '<p>x</p>' },
    'portal-push': { title: 'Т', message: 'М' }
  };
  for (const fn of ['resend-email', 'portal-push']) {
    const b = BODY[fn];
    let L = load(fn);
    let r = await L.call(b);
    ok(fn + ': публичен ключ → 401 session_expired, нищо не е пратено, CORS го има',
      r.status === 401 && r.data.reason === 'session_expired' && L.sent.length === 0 && r.cors === '*', JSON.stringify(r) + JSON.stringify(L.sent));
    const p = await L.pass('manager'), old = await L.pass('manager', 12 * 3600 + 1);
    const forged = Buffer.from(JSON.stringify({ uid: 'x', role: 'admin', email: 'x', iat: 1, exp: 9999999999 })).toString('base64url') + '.' + p.split('.')[1];
    for (const [n, s] of [['изтекъл', old], ['подправен', forged], ['празен', ''], ['null', null]]) {
      r = await L.call(Object.assign({ session: s }, b));
      ok(fn + ': ' + n + ' пропуск → 401, нищо не е пратено', r.status === 401 && L.sent.length === 0, r.status + ' ' + L.sent.length);
    }
    r = await L.call(Object.assign({ session: p }, b));
    ok(fn + ': валиден пропуск → праща веднъж', r.status === 200 && L.sent.length === 1, r.status + ' ' + L.sent.length);
    ok(fn + ': пропускът не излиза навън', JSON.stringify(L.sent).indexOf(p) < 0);
    L = load(fn);
    r = await L.call(b, SVC);
    ok(fn + ': service ключ (писмата по разписание) → праща', r.status === 200 && L.sent.length === 1, r.status + ' ' + L.sent.length);
    r = await L.call(b, { Authorization: 'Bearer ' + SERVICE + 'x' });
    ok(fn + ': почти service ключ → 401', r.status === 401 && L.sent.length === 1);
    L = load(fn, { env: { SUPABASE_SERVICE_ROLE_KEY: undefined } });
    r = await L.call(b, { Authorization: 'Bearer ' });
    ok(fn + ': без service ключ в средата празният Bearer не минава', r.status === 401 && L.sent.length === 0);

    L = load(fn, { env: { CALLER_CHECK: 'observe' } });
    r = await L.call(b);
    const lg = L.logs.join('\n');
    ok(fn + ': observe → минава и се записва', r.status === 200 && L.sent.length === 1 && lg.indexOf('caller-check ' + fn) >= 0 && /observe/.test(lg), lg);
    L.logs.length = 0;
    for (const [n, s] of [['без пропуск', undefined], ['без пропуск', ''], ['без пропуск', null], ['изтекъл пропуск', old], ['подправен пропуск', forged], ['подправен пропуск', 'боклук']]) {
      for (const [mode, tail, st] of [['observe', 'пуснато (observe)', 200], [undefined, 'отказано', 401]]) {
        const O = load(fn, { env: { CALLER_CHECK: mode } });
        r = await O.call(Object.assign({ session: s }, b));
        ok(fn + ': логът казва „' + n + '“, ' + tail, r.status === st && O.logs.filter(x => /caller-check/.test(x)).join('|') === 'caller-check ' + fn + ': ' + n + ' — ' + tail, r.status + ' ' + O.logs.join('|'));
      }
    }
    ok(fn + ': в лога няма адрес', lg.indexOf('chuzhd@') < 0);
    await L.call(b, SVC);
    ok(fn + ': observe → познатият не се записва', L.logs.length === 0, L.logs.join('\n'));
  }
  {
    const L = load('resend-email');
    const r = await L.call({ type: 'push', title: 'Т', message: 'М' });
    ok('resend-email type=push с публичния ключ → 401', r.status === 401 && L.sent.length === 0);
  }

  section('2. send-oborot-report — кронът минава, другото не');
  const FN = 'send-oborot-report';
  for (const [n, at, st] of [['20:45 зимно', WIN, 200], ['20:45 лятно', SUM, 200], ['21:45 лятно', SUM_LATE, 401], ['15:00', WIN_DAY, 401],
    ['19:45 зимно (17:45 UTC)', '2026-12-22T17:45:05Z', 401], ['19:59 зимно', '2026-12-22T17:59:59Z', 401], ['20:00 зимно', '2026-12-22T18:00:00Z', 200],
    ['20:59 зимно', '2026-12-22T18:59:59Z', 200], ['21:00 зимно', '2026-12-22T19:00:00Z', 401], ['20:59 лятно', '2026-07-22T17:59:59Z', 200],
    ['20:59 UTC лятно = 23:59', '2026-07-22T20:59:00Z', 401]]) {
    const L = load(FN, { at });
    const r = await L.call({});
    ok('крон с публичен ключ, празно тяло, ' + n + ' → ' + st, r.status === st && L.sent.length === (st === 200 ? 1 : 0), r.status + ' ' + JSON.stringify(L.sent).slice(0, 200));
    if (st === 200) ok('  писмото е до получателя от базата, със service ключа', L.sent[0].body.to[0] === 'all@x.bg' && /resend-email$/.test(L.sent[0].url));
  }
  for (const b of [{ to: ['chuzhd@example.com'] }, { date: '2026-12-01' }, { dry_run: true }, { recipients_only: true }]) {
    const L = load(FN, { at: WIN });
    const r = await L.call(b);
    ok('публичен ключ в 20:45 с ' + JSON.stringify(b) + ' → 401, без данни', r.status === 401 && L.sent.length === 0 && !r.data.html && !r.data.personal && r.cors === '*', JSON.stringify(r).slice(0, 200));
  }
  {
    const L = load(FN);
    let r = await L.call({ session: await L.pass('admin'), dry_run: true });
    ok('admin: dry_run → 200 с HTML', r.status === 200 && !!r.data.html);
    r = await L.call({ session: await L.pass('accounting'), recipients_only: true, dry_run: true });
    ok('accounting: „Кой какво получава“ → 200', r.status === 200 && r.data.recipients_only === true && r.data.personal.length === 1, JSON.stringify(r).slice(0, 200));
    r = await L.call({ session: await L.pass('accounting'), dry_run: true });
    ok('accounting: оборотът → 403', r.status === 403 && !r.data.html);
    r = await L.call({ session: await L.pass('manager'), recipients_only: true });
    ok('управител → 403', r.status === 403 && !r.data.personal);
    r = await L.call({ dry_run: true }, SVC);
    ok('service ключ → 200', r.status === 200);
  }
  {
    const L = load(FN, { at: WIN, env: { CRON_KEY: 'к'.repeat(40) } });
    let r = await L.call({});
    ok('зададен CRON_KEY: публичен ключ в 20:45 → 401', r.status === 401 && L.sent.length === 0);
    const L2 = load(FN, { at: WIN_DAY, env: { CRON_KEY: 'k'.repeat(40) } });
    r = await L2.call({}, { Authorization: 'Bearer ' + ANON, 'x-cron-key': 'k'.repeat(40) });
    ok('зададен CRON_KEY: вярна заглавка → праща', r.status === 200 && L2.sent.length === 1, JSON.stringify(r));
    r = await L2.call({}, { Authorization: 'Bearer ' + ANON, 'x-cron-key': 'k'.repeat(39) + 'z' });
    ok('зададен CRON_KEY: грешна заглавка → 401', r.status === 401 && L2.sent.length === 1);
  }

  section('3. Порталът праща пропуска и повтаря след нов вход');
  async function portal(run, opts) {
    const h = boot({ modules: ['email.js', 'push.js', 'admin.js'], user: { id: 'u-1', email: 'ivan@x.bg', display_name: 'Иван', role: 'admin', store_name: 'Централен офис' }, data: {} });
    const w = h.w, edge = [];
    w.eval("currentSession='стар';");
    const orig = w.fetch;
    w.fetch = function (url, init) {
      const u = String(url), rep = (st, d) => Promise.resolve({ ok: st < 400, status: st, json: () => Promise.resolve(d), text: () => Promise.resolve(JSON.stringify(d)) });
      if (u.indexOf('/functions/v1/auth-login') >= 0) return rep(200, { ok: true, session: 'нов', user: { id: 'u-1', email: 'ivan@x.bg' } });
      if (/functions\/v1\/(resend-email|portal-push|send-oborot-report)$/.test(u)) {
        const b = JSON.parse(init.body); edge.push(b);
        return b.session === (opts.valid || 'нов') ? rep(200, { ok: true }) : rep(401, { ok: false, reason: 'session_expired', message: 'Сесията е изтекла.' });
      }
      return orig.apply(this, arguments);
    };
    const p = run(w);
    await ticks(6);
    const modal = w.document.getElementById('kasa-reauth');
    if (modal && opts.login) {
      w.document.getElementById('kasa-reauth-pass').value = 'парола';
      realClick(w, w.document.getElementById('kasa-reauth-ok'));
    } else if (modal) realClick(w, w.document.getElementById('kasa-reauth-cancel'));
    return { res: await p, edge, modal: !!modal };
  }
  const RUN = {
    sendEmail: w => w.sendEmail('a@x.bg', 'Т', '<p>x</p>'),
    osSend: w => w.pushToStores(['Троян'], 'Т', 'М'),
    whoEdgeCall: w => w.whoEdgeCall('send-oborot-report', { recipients_only: true })
  };
  for (const k of Object.keys(RUN)) {
    let r = await portal(RUN[k], { valid: 'стар' });
    ok(k + ': пропускът е в тялото, един път, без модал', r.res.ok === true && r.edge.length === 1 && r.edge[0].session === 'стар' && !r.modal, JSON.stringify(r));
    r = await portal(RUN[k], { login: true });
    ok(k + ': 401 → вход → повторено с новия пропуск', r.modal && r.res.ok === true && r.edge.map(e => e.session).join() === 'стар,нов', JSON.stringify(r));
    r = await portal(RUN[k], { login: false });
    ok(k + ': отказан вход → неуспех, без повторение', r.modal && r.res.ok === false && r.edge.length === 1, JSON.stringify(r));
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
