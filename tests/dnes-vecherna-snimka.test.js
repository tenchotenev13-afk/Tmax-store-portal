/* Вечерният дневен отчет пише окончателната снимка по обект в
   today_store_snapshots (send-scheduled-report v88, 31.12.2026). Истинската едж
   функция тече във vm с подменени fetch и Deno — без мрежа и без писма.

   Мутационна проверка (31.12.2026) — всеки вариант е пуснат и пада:
     Е1 запис и от срязания отчет · Е2 праща pend_* · Е3 без сверка на
     провалените четения · Е4 без on_conflict · Е5 провалът спира писмото ·
     Е6 missed и за отложените · Е7 „0%“ при нищо дължимо.
   Страната на „Днес“ е в tests/today-store-snapshots.test.js (8 и 9).

   Границата: не вижда истинската база и service ключа — това се сверява със SQL
   след първия вечерен отчет. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeModule = require('node:module');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');
const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
const _w = process.emitWarning; process.emitWarning = function () {};
const JS = nodeModule.stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, 'supabase/functions/send-scheduled-report/index.ts'), 'utf8'));
process.emitWarning = _w;

const DAY = '2026-10-12';   /* понеделник, седмица 42 */
const rec = (id, title, x) => Object.assign({ id, title, active: true, task_type: 'info', due_weekdays: [0, 1, 2, 3, 4, 5, 6], due_weekday: 0, due_time: null, due_window: false, target_stores: null, linked_module: null }, x);
const comp = o => Object.assign({ status: 'done', completion_date: DAY, postponed_to: null, comment: null, photos: null, files: null }, o);

/* Шумен: r1 ✓, r2 „не се отнася“, r3 ✗ (само за Шумен), b1 ✗, пренесена за днес p1, неотметната → 1/4.
   Добрич: r1 ✓, r2 отложена без дата, b1 пренесена другаде → 1/2, нищо в missed. */
function load(o) {
  o = o || {};
  const writes = [], mails = [], errors = [];
  let handler = null;
  const tables = {
    bulletins: [{ id: 'b-1', status: 'published', year: 2026, week_number: 42 }],
    bulletin_tasks: u => /bulletin_id=eq/.test(u) ? [{ id: 'b1', title: 'Промоция', task_type: 'info', due_date: DAY, linked_module: 'supply', target_stores: null }]
      : /id=in/.test(u) ? [{ id: 'p1', title: 'Стара', task_type: 'info', linked_module: null }] : [],
    recurring_tasks: [rec('r1', 'ОБОРОТ', { linked_module: 'kasa' }), rec('r2', 'РЕВИЗИЯ'), rec('r3', 'САМО ШУМЕН', { target_stores: ['Шумен'], linked_module: 'minusi' })],
    task_completions: u => /postponed_to=eq/.test(u) ? [comp({ task_id: 'p1', store_name: 'Шумен', status: 'postponed', completion_date: '2026-10-09', postponed_to: DAY })]
      : /not_applicable/.test(u) ? (/recurring_task_id=in/.test(u) ? [comp({ recurring_task_id: 'r2', store_name: 'Шумен', status: 'not_applicable' })] : [])
      : /recurring_task_id=in/.test(u) ? [comp({ recurring_task_id: 'r1', store_name: 'Шумен' }), comp({ recurring_task_id: 'r1', store_name: 'Добрич' }), comp({ recurring_task_id: 'r2', store_name: 'Добрич', status: 'postponed' })]
      : /task_id=in/.test(u) ? [comp({ task_id: 'b1', store_name: 'Добрич', status: 'postponed', postponed_to: '2026-10-14' })] : [],
    users: u => /is_regional/.test(u) ? [{ email: 'reg@temax.bg', display_name: 'Р', is_regional: true, active: true, assigned_stores: ['Шумен'] }] : /select=store_name/.test(u) ? [{ store_name: 'Шумен' }, { store_name: 'Добрич' }] : [],
    report_recipients: [{ email: 'all@temax.bg', name: 'О', active: true, daily: true, weekly: true, scope_stores: null }]
  };
  if (o.tables) Object.assign(tables, o.tables);
  const fixed = new Date(DAY + 'T21:00:00').getTime();
  class FD extends Date { constructor(...a) { if (a.length === 0) super(fixed); else super(...a); } static now() { return fixed; } }
  const reply = (st, b) => Promise.resolve({ ok: st < 400, status: st, json: () => Promise.resolve(b), text: () => Promise.resolve(JSON.stringify(b)) });
  const ctx = {
    Response, Intl, setTimeout, encodeURIComponent, Date: FD,
    console: { log() {}, warn() {}, error: (...a) => errors.push(a.join(' ')) },
    Deno: { env: { get: k => (k === 'SUPABASE_URL' ? 'https://x.supabase.co' : 'KEY') }, serve: fn => { handler = fn; } },
    fetch: (url, init) => {
      init = init || {};
      const method = (init.method || 'GET').toUpperCase(), t = (/\/rest\/v1\/([a-z_]+)/.exec(url) || [])[1];
      if (method !== 'GET') {
        if (/resend-email/.test(url)) { mails.push(JSON.parse(init.body)); return reply(200, {}); }
        writes.push({ table: t, method, url, prefer: init.headers.Prefer, body: JSON.parse(init.body) });
        if (t === 'today_store_snapshots' && o.snapDown) return Promise.reject(new Error('няма мрежа'));
        if (t === 'today_store_snapshots' && o.snap500) return reply(500, { message: 'boom' });
        return reply(201, {});
      }
      if (o.fail && o.fail.test(url)) return reply(500, { message: 'timeout' });
      const rows = typeof tables[t] === 'function' ? tables[t](url) : tables[t];
      return reply(200, JSON.parse(JSON.stringify(rows || [])));
    }
  };
  vm.createContext(ctx);
  vm.runInContext(JS, ctx, { filename: 'send-scheduled-report.js' });
  return { ctx, writes, mails, errors, snaps: () => writes.filter(w => w.table === 'today_store_snapshots'),
    errs: () => errors.filter(e => /reportSaveStoreSnapshots/.test(e)),
    run: async body => { const r = await (await handler({ method: 'POST', json: () => Promise.resolve(body) })).json(); await new Promise(z => setTimeout(z, 20)); return r; } };
}

(async function () {

  section('1. Цялата верига → по един UPSERT ред на обект');
  {
    const L = load(), r = await L.run({ type: 'daily' }), s = L.snaps();
    ok('писмата тръгнаха: общото + регионалното', r.ok === true && L.mails.length === 2, JSON.stringify(r));
    ok('един POST с on_conflict и merge-duplicates (регионалният отчет не пише)', s.length === 1 && s[0].method === 'POST' && /\?on_conflict=day,store_name$/.test(s[0].url) && /resolution=merge-duplicates/.test(s[0].prefer), JSON.stringify(s.map(x => x.url)));
    const rows = s[0] ? s[0].body : [], by = n => rows.filter(x => x.store_name === n)[0] || {};
    ok('два обекта → два реда, за деня, с pct_source report', rows.length === 2 && rows.every(x => x.day === DAY && x.pct_source === 'report' && !!x.updated_at), JSON.stringify(rows));
    ok('само тези колони — без pend_* и oldest_pending', rows.every(x => Object.keys(x).sort().join() === 'day,done,missed,pct,pct_source,store_name,total,updated_at'), Object.keys(rows[0] || {}).join());
    const S = by('Шумен'), D = by('Добрич');
    ok('Шумен 25%, 1/4 — „не се отнася“ е извън дробта', [S.pct, S.done, S.total].join() === '25,1,4', JSON.stringify(S));
    ok('Добрич 50%, 1/2 — пренесената другаде и чуждата са извън дробта', [D.pct, D.done, D.total].join() === '50,1,2', JSON.stringify(D));
    ok('missed на Шумен — вид, заглавие, модул; пренесената за днес е „отложена“ и не е вътре', JSON.stringify((S.missed || []).slice().sort((a, b) => a.id < b.id ? -1 : 1)) === JSON.stringify([
      { id: 'b1', kind: 'bulletin', title: 'Промоция', module: 'supply' },
      { id: 'r3', kind: 'recurring', title: 'САМО ШУМЕН', module: 'minusi' }]), JSON.stringify(S.missed));
    ok('отложената без дата не е в missed', Array.isArray(D.missed) && D.missed.length === 0, JSON.stringify(D.missed));
    const chain = L.writes.filter(w => w.table === 'report_snapshots');
    ok('сборът по обекти = веригата', chain.length === 1 && chain[0].body.total_done === S.done + D.done && chain[0].body.total_all === S.total + D.total, JSON.stringify(chain));
    ok('без грешка в лога', L.errs().length === 0, L.errs().join());
  }

  {
    const rows = load().ctx.reportStoreSnapshotRows({ reportDate: DAY, items: [{ id: 'p', kind: 'regular', title: 'Стара (⏱ пренесена от 09.10)', baseTitle: 'Стара' }], rows: [{ name: 'Шумен', done: 0, total: 1, pct: 0, cells: ['missing'] }] }, 'x');
    ok('заглавието в missed е без „пренесена от“', rows[0].missed[0].title === 'Стара' && rows[0].pct === 0, JSON.stringify(rows));
  }

  section('2. Срязан отчет → нито един запис');
  {
    const L = load(), d = await new Promise(z => L.ctx.collectDailyReportData(z, ['Шумен']));
    await new Promise(z => setTimeout(z, 20));
    ok('scoped: данните са за 1 обект, без запис', d.scoped === true && d.rows.length === 1 && L.writes.length === 0, JSON.stringify(L.writes));
    const W = load(); await W.run({ type: 'weekly' });
    ok('седмичният не пише снимка по обект', W.snaps().length === 0);
  }

  section('3. Непълно четене → без запис, писмото тръгва');
  for (const [name, re] of [['отметките', /task_completions\?recurring_task_id=in/], ['постоянните задачи', /recurring_tasks\?order/], ['периодите', /recurring_task_periods/], ['задачите от бюлетина', /bulletin_tasks\?bulletin_id/]]) {
    const L = load({ fail: re }); await L.run({ type: 'daily' });
    ok(name + ' паднали → без запис, console.error, писмата са пратени', L.snaps().length === 0 && L.errs().length === 1 && L.mails.length === 2, [L.snaps().length, L.errs().length, L.mails.length].join('/'));
  }
  {
    const many = Array.from({ length: 1000 }, (_, i) => comp({ recurring_task_id: 'r1', store_name: 'Обект ' + i }));
    const base = load(), L = load({ tables: { task_completions: u => /recurring_task_id=in/.test(u) && !/not_applicable/.test(u) ? many : [] } });
    await L.run({ type: 'daily' }); await base.run({ type: 'daily' });
    ok('отрязан отговор (точно 1000 реда) → без запис', L.snaps().length === 0 && L.errs().length === 1 && base.snaps().length === 1);
  }

  section('4. Провален запис → само в лога');
  for (const o of [{ snap500: true }, { snapDown: true }]) {
    const L = load(o), r = await L.run({ type: 'daily' }), n = Object.keys(o)[0];
    ok(n + ': писмата тръгват, една грешка в лога', r.ok === true && L.mails.length === 2 && L.errs().length === 1, L.errs().join());
  }

  section('5. Нищо дължимо → pct null, не 0%');
  {
    const L = load({ tables: { bulletin_tasks: [], recurring_tasks: [rec('r3', 'САМО ШУМЕН', { target_stores: ['Шумен'] })], task_completions: [] } }); await L.run({ type: 'daily' });
    const D = ((L.snaps()[0] || {}).body || []).filter(x => x.store_name === 'Добрич')[0] || {};
    ok('Добрич: null, 0/0', D.pct === null && D.done === 0 && D.total === 0, JSON.stringify(D));
  }

  report();
})();
