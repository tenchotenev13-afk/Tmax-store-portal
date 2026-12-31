/* „Днес“ → дневна снимка по обект (today_store_snapshots, етап 2а,
   30.12.2026). Само запис, без екран. Базата се емулира тук: PK (day,
   store_name), merge-duplicates само с on_conflict — иначе 409, като PostgREST.

   Мутационна проверка (30.12.2026) — всеки вариант е пуснат и пада:
     M1 0 при провален източник · M1b null при провален източник · M2 без on_conflict · M3 без scope
     филтъра · M4 запис при всеки рендер · M5 tasksOk винаги true ·
     M6 без изчакване на трите източника · M7 без брояча при провал ·
     M8 missed без todayItemInScope · M9 без merge-duplicates ·
     M10 без обектите извън списъка · M11 складът без нулев ред ·
     M12 pct null вместо изпуснат при незаредени задачи ·
     M13 oldest_pending и при непълни източници · M14 всичко в един POST ·
     M15 (31.12) процент върху pct_source 'report' · M16 процент при провалено
     четене на pct_source · M17 веригата се пише и при провалени отметки ·
     M18 веригата се пише и след вечерния отчет · M19 … и при провалено четене на pct_source.
   Оцелява M3b — махнат филтърът по обхват в loadTodayDashboard: тук го покрива
   вторият филтър, в todayStoreSnapshotRows (M3).

   Границата: не вижда истинската база (колони, RLS) — те се сверяват след
   прилагането на миграцията. */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick } = H;
const ROOT = process.argv[2] || path.join(__dirname, '..');

const ADMIN = { id: 'u-a', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const REG = { id: 'u-r', email: 'r@temax.bg', display_name: 'Регионален', role: 'accounting', store_name: 'Централен офис',
  is_regional: true, assigned_stores: ['Шумен', 'Добрич'] };
const DAY = '2026-10-12', at = d => d + 'T09:00:00Z';   /* понеделник */
const tr = (id, d) => ({ id, transfer_num: 'Т-' + id, from_store: 'Троян', mode: 'bus', depart_date: d, departed_at: at(d), created_at: at(d) });
const cg = (id, rec) => ({ id: 'c' + id, transfer_id: id, position: 1, kind: 'pallet', qty: 1, recipient_store: rec, transfer_points: [], prev_cargo_id: null });
const row = (id, store) => ({ id, store_name: store, kind: 'pallet', pallet_no: 1, pallet_total: 4, purchase_doc: '1', received: false, missing: false, wrong_store: null, approval_status: null });
const rec = (id, title, x) => Object.assign({ id, title, department: 'trade', task_type: 'info', active: true, sort_order: 1, linked_module: null,
  due_weekdays: [0, 1, 2, 3, 4, 5, 6], due_weekday: 2, due_time: null, due_window: false, target_stores: null }, x || {});
const done = (o) => Object.assign({ id: 'k' + JSON.stringify(o).length, status: 'done', completion_date: DAY, comment: null, photos: null, files: null, postponed_to: null }, o);

/* Дължими днес: Р1 и Р2 за всички, Р3 само за Шумен, Б1 от бюлетина за всички.
   Шумен 1/4 · Добрич 3/3 · Кърджали 0/3. */
function env(user, o) {
  o = o || {};
  const h = boot({ repo: ROOT, modules: ['client-orders.js', 'bulletin.js', 'today.js', 'report.js', 'loading.js', 'transfers.js'], user, data: {}, fail: o.fail });
  const w = h.w, Real = w.Date, fixed = new Real(DAY + 'T12:00:00').getTime();
  w.Date = class extends Real {
    constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
    static now() { return fixed; }
  };
  w.refreshToday();
  ['bulletins', 'bulletin_tasks', 'task_completions', 'report_snapshots', 'differences_reports', 'stock_returns', 'kasa_storno',
    'kasa_zoborot', 'goods_transit', 'transport_pallets', 'stock_differences', 'transport_orders', 'transfer_cargo_events',
    'daily_turnover', 'report_recipients', 'recurring_task_skips', 'recurring_task_versions'].forEach(t => h.setData(t, []));
  h.setData('bulletins', [{ id: 'b-1', status: 'published', year: 2026, week_number: 42, created_at: at('2026-10-09') }]);
  h.setData('bulletin_tasks', u => /spans_from/.test(u) ? [] : [{ id: 'b1', bulletin_id: 'b-1', title: 'Промоция', department: 'trade', task_type: 'info', due_date: DAY, linked_module: 'supply', target_stores: null }]);
  h.setData('recurring_tasks', [rec('r1', 'ОБОРОТ', { linked_module: 'kasa' }), rec('r2', 'РЕВИЗИЯ'), rec('r3', 'САМО ШУМЕН', { target_stores: ['Шумен'] })]);
  h.setData('task_completions', u => /postponed_to=eq|not_applicable/.test(u) ? [] : /recurring_task_id=in/.test(u)
    ? [done({ recurring_task_id: 'r1', store_name: 'Шумен' }), done({ recurring_task_id: 'r1', store_name: 'Добрич' }), done({ recurring_task_id: 'r2', store_name: 'Добрич' })]
    : [done({ task_id: 'b1', store_name: 'Добрич' })]);
  h.setData('users', ['Добрич', 'Кърджали', 'Шумен'].map(s => ({ store_name: s })));
  h.setData('transfers', [tr('w', '2026-10-06')]); h.setData('transfer_cargo', [cg('w', 'Шумен')]);
  h.setData('loading_lists', [{ id: 'a', warehouse: 'Склад', list_date: '2026-10-07', status: 'sent', sent_at: at('2026-10-07'),
    loading_list_items: [row('1', 'Шумен'), row('2', 'Шумен'), row('3', 'Кърджали')] }]);
  h.setData('client_orders', [{ id: '1', in_num: 'З-1', store_name: 'Троян', fulfiller: 'Шумен', delivery: '2026-10-09', status: 'pending', co_eta: null, created_at: at('2026-10-08'), date: '2026-10-08' }]);

  /* „Базата“ */
  h.db = {}; h.srcGets = []; h.posts = []; h.errors = []; h.sent = {};
  const real = w.fetch;
  w.fetch = function (url, init) {
    if (!/\/today_store_snapshots/.test(url)) return real(url, init);
    if (!init.method || init.method === 'GET') {
      h.srcGets.push(String(url));
      if (o.srcFail && o.srcFail()) return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ message: 'boom' }) });
      const day = (/day=eq\.([\d-]+)/.exec(url) || [])[1];
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(Object.keys(h.db).filter(k => k.indexOf(day + '|') === 0).map(k => ({ store_name: h.db[k].store_name, pct_source: h.db[k].pct_source }))) });
    }
    h.posts.push({ url: String(url), method: init.method, prefer: init.headers.Prefer, rows: JSON.parse(init.body) });
    if (o.netDown) return Promise.reject(new Error('няма мрежа'));
    const reply = (st, b) => Promise.resolve({ ok: st < 400, status: st, json: () => Promise.resolve(b), text: () => Promise.resolve('') });
    if (o.snap500) return reply(500, { message: 'boom' });
    const rows = JSON.parse(init.body), upsert = /on_conflict=day,store_name(&|$)/.test(url) && /merge-duplicates/.test(init.headers.Prefer);
    const key = r => r.day + '|' + r.store_name;
    if (rows.some(r => Object.keys(r).sort().join() !== Object.keys(rows[0]).sort().join())) return reply(400, { message: 'PGRST102' });
    if (!upsert && rows.some(r => h.db[key(r)])) return reply(409, { message: 'duplicate key' });
    rows.forEach(r => { h.db[key(r)] = Object.assign({}, EMPTY, h.db[key(r)], r); h.sent[r.store_name] = r; });
    return reply(201, null);
  };
  const ce = w.console.error; w.console.error = (...a) => { h.errors.push(a.join(' ')); if (o.loud) ce.apply(w.console, a); };
  return h;
}
const EMPTY = { pct_source: null, pct: null, done: null, total: null, pend_transfers: null, pend_loading: null, pend_orders: null, oldest_pending: null, missed: null };
const WHD = 'Логистичен склад Добрич', WHT = 'Логистичен склад Търговище', SRV = 'Сервиз Троян', OUT = [WHD, WHT, SRV];
const stores = h => Object.keys(h.db).map(k => k.split('|')[1]).sort().join();
const names = (...a) => a.slice().sort().join();
const settle = async () => { for (let i = 0; i < 12; i++) await ticks(); };
async function dash(h) { h.w.loadTodayDashboard(); await settle(); return h; }
const get = (h, s) => h.db[DAY + '|' + s] || {};
const nums = r => [r.pct, r.done, r.total, r.pend_transfers, r.pend_loading, r.pend_orders, r.oldest_pending].join();
const fails = h => h.w.sessionStorage.getItem('today_store_snap_fails');
const snapErr = h => h.errors.filter(e => /todaySaveStoreSnapshots/.test(e)).length;
const partial = (h, table) => { const real = h.w.reportGetAll; h.w.reportGetAll = (t, q) => real(t, q).then(r => { if (t === table) r.partial = true; return r; }); };

(async function run() {

  section('1. Admin — 3 обекта, 3 реда');
  {
    const h = await dash(env(ADMIN));
    ok('два POST-а (списъкът; извън него) с on_conflict и merge-duplicates', h.posts.length === 2 && h.posts.every(p => p.method === 'POST' && /\?on_conflict=day,store_name$/.test(p.url) && /resolution=merge-duplicates/.test(p.prefer)), JSON.stringify(h.posts.map(p => p.url)));
    ok('3 реда от списъка + складовете и Сервиз Троян, за днешния ден', stores(h) === names('Добрич', 'Кърджали', 'Шумен', ...OUT) && Object.keys(h.db).every(k => k.indexOf(DAY) === 0), Object.keys(h.db).join());
    ok('Шумен 25%, 1/4, чака 1 · 2 · 1, най-старо 4', nums(get(h, 'Шумен')) === '25,1,4,1,2,1,4', nums(get(h, 'Шумен')));
    ok('Кърджали 0%, 0/3, само 1 лист', nums(get(h, 'Кърджали')) === '0,0,3,0,1,0,3', nums(get(h, 'Кърджали')));
    ok('Добрич 100%, без чакащи → 0, най-старо null', nums(get(h, 'Добрич')) === '100,3,3,0,0,0,' && get(h, 'Добрич').oldest_pending === null, nums(get(h, 'Добрич')));
    const page = Array.from(h.doc.querySelectorAll('#mod-today [onclick="todayToggleStore(this)"]')).map(e => e.dataset.store + Array.from(e.querySelectorAll('div')).map(d => d.textContent).filter(t => /^\d+%$/.test(t))[0].replace('%', '')).sort().join();
    ok('процентите са тези от екрана', page === ['Добрич100', 'Кърджали0', 'Шумен25'].join(), page);
    ok('missed на Шумен — неизпълнените, с вид и модул', JSON.stringify(get(h, 'Шумен').missed.sort((a, b) => a.id < b.id ? -1 : 1)) === JSON.stringify([
      { id: 'b1', kind: 'bulletin', title: 'Промоция', module: 'supply' }, { id: 'r2', kind: 'recurring', title: 'РЕВИЗИЯ', module: null },
      { id: 'r3', kind: 'recurring', title: 'САМО ШУМЕН', module: null }]), JSON.stringify(get(h, 'Шумен').missed));
    ok('чужда задача не е в missed на Кърджали; изпълненото → []', get(h, 'Кърджали').missed.map(m => m.id).sort().join() === 'b1,r1,r2' && get(h, 'Добрич').missed.length === 0);
    ok('updated_at се подава (иначе остава от първия запис)', /^\d{4}-\d\d-\d\dT/.test(get(h, 'Шумен').updated_at || ''));
    const rowEl = h.doc.querySelector('#mod-today [onclick="todayToggleStore(this)"]');
    realClick(h.w, rowEl); await settle();
    const sel = h.doc.querySelector('#mod-today select'); sel.value = 'Шумен'; h.w.todayFilterChange(sel); await settle();
    ok('разгъване и филтър не пишат пак', h.posts.length === 2, h.posts.length);
    ok('общата снимка report_snapshots си се пише', h.calls.post.some(p => p.table === 'report_snapshots' && p.body.overall_pct === 40));
    ok('без грешки и без брояч', snapErr(h) === 0 && fails(h) === null);
  }

  section('2. Незареден източник → null, не 0');
  for (const [table, col] of [['loading_lists', 'pend_loading'], ['transfer_cargo', 'pend_transfers'], ['client_orders', 'pend_orders']]) {
    const h = env(ADMIN); partial(h, table); await dash(h);
    const s = ['Шумен', 'Добрич', 'Кърджали'].map(x => get(h, x));
    ok(table + ' непълен → ' + col + ' null при всички, и без чакащи', s.length === 3 && s.every(r => r[col] === null), JSON.stringify(s.map(r => r[col])));
    const others = ['pend_transfers', 'pend_loading', 'pend_orders'].filter(c => c !== col);
    ok(table + ': другите са числа, процентът също', s.every(r => others.every(c => typeof r[c] === 'number') && typeof r.pct === 'number'));
  }
  {
    const h = env(ADMIN); h.w.reportGetAll = undefined; await dash(h);
    ok('„Изисква намеса“ го няма → трите null, процентът се пише', nums(get(h, 'Шумен')) === '25,1,4,,,,', nums(get(h, 'Шумен')));
  }

  section('3. Задачите не са се заредили → pct / done / total / missed null');
  for (const [name, re] of [['отметките', /task_completions\?recurring_task_id=in/], ['задачите от бюлетина', /bulletin_tasks\?bulletin_id/], ['изключванията', /recurring_task_skips/]]) {
    const h = await dash(env(ADMIN, { fail: { GET: re } })), r = get(h, 'Шумен');
    ok(name + ' паднали → null, чакащите си остават', r.pct === null && r.done === null && r.total === null && r.missed === null && r.pend_loading === 2, JSON.stringify(r));
  }
  {
    const h = env(ADMIN);
    h.setData('bulletin_tasks', []); h.setData('recurring_tasks', [rec('r3', 'САМО ШУМЕН', { target_stores: ['Шумен'] })]); await dash(h);
    const r = get(h, 'Добрич');
    ok('обект без дължими днес → total 0, pct null (не 0%)', r.pct === null && r.total === 0 && r.done === 0 && r.missed.length === 0, JSON.stringify(r));
  }

  section('4. Регионален — само неговите');
  {
    const h = await dash(env(REG)), a = await dash(env(ADMIN));
    ok('Шумен и Добрич, без Кърджали и без складовете', stores(h) === names('Добрич', 'Шумен'), Object.keys(h.db).join());
    ok('същите числа като при admin', nums(get(h, 'Шумен')) === nums(get(a, 'Шумен')) && nums(get(h, 'Добрич')) === nums(get(a, 'Добрич')));
    const rows = h.w.todayStoreSnapshotRows(a.w.todayCache, [], { transfers: true, loading: true, orders: true }, ['Шумен'], 'x', {});
    ok('самата функция реже по scope', rows.map(r => r.store_name).join() === 'Шумен', rows.map(r => r.store_name).join());
  }

  section('5. Две зареждания в един ден');
  {
    const h = await dash(env(ADMIN));
    h.setData('client_orders', []); await dash(h);
    ok('два записа, пак 6 реда', h.posts.length === 4 && Object.keys(h.db).length === 6 && snapErr(h) === 0, h.posts.length + '/' + Object.keys(h.db).length);
    ok('последното отваряне печели', get(h, 'Шумен').pend_orders === 0, get(h, 'Шумен').pend_orders);
  }

  section('5б. Непълно зареждане не трие по-ранната стойност');
  {
    const five = h => h.setData('loading_lists', [{ id: 'a', warehouse: 'Склад', list_date: '2026-10-07', status: 'sent', sent_at: at('2026-10-07'), loading_list_items: ['1', '2', '3', '4', '5'].map(i => row(i, 'Шумен')) }]);
    const h = env(ADMIN); five(h); await dash(h);
    const was = get(h, 'Шумен').updated_at, old = get(h, 'Шумен').oldest_pending;
    ok('сутрин: pend_loading 5', get(h, 'Шумен').pend_loading === 5 && old === 4);
    const real = h.w.Date; h.w.Date = class extends real { constructor(...a) { if (a.length === 0) super(real.now() + 3600000); else super(...a); } static now() { return real.now() + 3600000; } };
    partial(h, 'loading_lists'); h.setData('client_orders', []); h.setData('transfers', []); h.setData('transfer_cargo', []); await dash(h);
    const r = get(h, 'Шумен');
    ok('вечер с провален източник → pend_loading остава 5', r.pend_loading === 5, r.pend_loading);
    ok('… колоната изобщо не е пратена, другите са обновени', !('pend_loading' in h.sent['Шумен']) && r.pend_orders === 0 && r.pend_transfers === 0);
    ok('… най-старото също остава (смята се от трите)', !('oldest_pending' in h.sent['Шумен']) && r.oldest_pending === old);
    ok('… updated_at е обновен', r.updated_at > was, was + ' / ' + r.updated_at);
    const f = env(ADMIN); five(f); partial(f, 'loading_lists'); await dash(f);
    ok('първи запис с провален източник → null в базата', get(f, 'Шумен').pend_loading === null && !('pend_loading' in f.sent['Шумен']));
  }
  {
    let down = false; const h = await dash(env(ADMIN, { fail: { GET: u => down && /recurring_task_skips/.test(u) } }));
    down = true; h.setData('client_orders', []); await dash(h);
    const r = get(h, 'Шумен');
    ok('незаредени задачи → pct / done / total / missed остават, чакащите се обновяват', r.pct === 25 && r.done === 1 && r.total === 4 && r.missed.length === 3 && r.pend_orders === 0 && snapErr(h) === 0, JSON.stringify(r));
  }

  section('5в. Обекти без ред в списъка');
  {
    const h = env(ADMIN);
    h.setData('transfers', [Object.assign(tr('n', '2026-10-06'), { from_store: WHD }), tr('s', '2026-10-07')]);
    h.setData('transfer_cargo', [cg('n', WHD), cg('s', SRV)]); await dash(h);
    const r = get(h, WHD), s = get(h, SRV);
    ok('склад и Сервиз Троян → ред с чакащите', r.pend_transfers === 1 && r.pend_loading === 0 && r.pend_orders === 0 && r.oldest_pending === 4 && s.pend_transfers === 1 && s.oldest_pending === 3, JSON.stringify([r, s]));
    ok('pct / done / total / missed не са пратени → null', ['pct', 'done', 'total', 'missed'].every(c => !(c in h.sent[WHD]) && !(c in h.sent[SRV]) && r[c] === null));
    h.setData('transfers', []); h.setData('transfer_cargo', []); await dash(h);
    ok('вечерта складът е отметнал всичко → 0, не сутрешното', get(h, WHD).pend_transfers === 0 && get(h, WHD).oldest_pending === null, get(h, WHD).pend_transfers);
    const reg = env(Object.assign({}, REG, { assigned_stores: ['Шумен', WHD] })); await dash(reg);
    ok('регионален със склад в обхвата → и той, без другия', stores(reg) === names('Шумен', WHD), stores(reg));
    const oth = env(ADMIN); oth.setData('transfer_cargo', [cg('w', 'Пазарджик')]); await dash(oth);
    ok('друг обект само с чакащи → също ред', get(oth, 'Пазарджик').pend_transfers === 1 && get(oth, 'Пазарджик').pct === null);
  }

  section('6. Провален запис — тих, но преброен');
  for (const o of [{ snap500: true }, { netDown: true }]) {
    const h = await dash(env(ADMIN, o)), n = Object.keys(o)[0] + ': ';
    ok(n + '„Днес“ е на екрана', h.doc.querySelectorAll('#mod-today [onclick="todayToggleStore(this)"]').length === 3);
    ok(n + 'console.error и брояч 1', snapErr(h) === 2 && fails(h) === '1', snapErr(h) + '/' + fails(h));
    ok(n + 'без никакъв toast', h.calls.toast.length === 0, JSON.stringify(h.calls.toast));
    await dash(h);
    ok(n + 'второто зареждане → брояч 2', fails(h) === '2', fails(h));
  }

  section('7. Схемата');
  {
    const src = fs.readFileSync(path.join(ROOT, 'today-store-snapshots-source-schema.sql'), 'utf8').replace(/--.*$/gm, '');
    ok('pct_source: text, без NOT NULL и default; rollback маха колоната', /add column pct_source text;/.test(src) && /^alter table public\.today_store_snapshots drop column pct_source;/m.test(fs.readFileSync(path.join(ROOT, 'today-store-snapshots-source-schema-down.sql'), 'utf8')));
    const sql = fs.readFileSync(path.join(ROOT, 'today-store-snapshots-schema.sql'), 'utf8').replace(/--.*$/gm, '').replace(/\s+/g, ' ');
    const h = await dash(env(ADMIN));
    const cols = Object.keys(get(h, 'Шумен')).filter(c => c !== 'pct_source');
    ok('всяка пратена колона я има в таблицата', cols.length === 11 && cols.every(c => new RegExp('[(,] ' + c + ' (date|text|numeric|integer|jsonb|timestamptz)').test(sql)), cols.join());
    ok('PK (day, store_name), anon без delete', /primary key \(day, store_name\)/.test(sql) && /grant select, insert, update on public\.today_store_snapshots to anon;/.test(sql) && !/grant[^;]*delete/.test(sql));
    ok('rollback маха таблицата', /^drop table public\.today_store_snapshots;/m.test(fs.readFileSync(path.join(ROOT, 'today-store-snapshots-schema-down.sql'), 'utf8')));
  }

  section('8. След вечерния отчет — процентът е окончателен');
  const PCT = ['pct', 'done', 'total', 'missed', 'pct_source'];
  const final = (h, s) => { h.db[DAY + '|' + s] = Object.assign({}, EMPTY, { day: DAY, store_name: s, pct: 50, done: 2, total: 4, missed: [], pct_source: 'report', pend_orders: 9 }); };
  {
    const h = env(ADMIN); final(h, 'Шумен'); await dash(h);
    const r = get(h, 'Шумен'), s = h.sent['Шумен'];
    ok('report → в payload-а няма pct / done / total / missed / pct_source', PCT.every(c => !(c in s)), Object.keys(s).join());
    ok('… чакащите и updated_at се пращат, процентът в базата остава', s.pend_orders === 1 && s.pend_loading === 2 && s.oldest_pending === 4 && !!s.updated_at && r.pct === 50 && r.done === 2 && r.pct_source === 'report', JSON.stringify(r));
    ok('обектите без ред → пълен payload с dnes', PCT.every(c => c in h.sent['Добрич']) && h.sent['Добрич'].pct_source === 'dnes' && get(h, 'Добрич').pct === 100);
    ok('складът — без pct_source', !('pct_source' in h.sent[WHD]) && get(h, WHD).pct_source === null);
    ok('pct_source се чете преди всеки от двата записа, само за деня', h.srcGets.length === 2 && h.srcGets.every(u => u.indexOf('day=eq.' + DAY) > 0), h.srcGets.join());
    h.setData('client_orders', []); await dash(h);
    ok('ред dnes → пак се обновява с пълен payload', PCT.every(c => c in h.sent['Добрич']) && !('pct' in h.sent['Шумен']) && get(h, 'Шумен').pend_orders === 0 && snapErr(h) === 0);
  }
  {
    let bad = false; const h = env(ADMIN, { srcFail: () => bad }); await dash(h);
    bad = true; h.setData('client_orders', []); h.setData('task_completions', []); await dash(h);
    const all = ['Шумен', 'Добрич', 'Кърджали'];
    ok('провалено четене на pct_source → без процента за никого', all.every(x => PCT.every(c => !(c in h.sent[x]))), JSON.stringify(h.sent['Шумен']));
    ok('… чакащите се обновяват, процентът остава, без toast', get(h, 'Шумен').pend_orders === 0 && get(h, 'Шумен').pct === 25 && h.calls.toast.length === 0 && h.errors.some(e => /todayFinalStores/.test(e)));
  }

  section('9. Веригата (report_snapshots) — само при заредени задачи и отметки, и преди вечерния отчет');
  {
    const chain = h => h.calls.post.concat(h.calls.patch).filter(p => p.table === 'report_snapshots').length;
    ok('всичко заредено → има запис', chain(await dash(env(ADMIN))) === 1);
    const r = env(ADMIN); final(r, 'Шумен'); await dash(r);
    ok('един ред report → без запис във веригата', chain(r) === 0, chain(r));
    const d = env(ADMIN); await dash(d); const was = chain(d); await dash(d);
    ok('само dnes (второ отваряне) → пак има запис', get(d, 'Шумен').pct_source === 'dnes' && was === 1 && chain(d) === 2, chain(d));
    const y = env(ADMIN); y.db['2026-10-11|Шумен'] = Object.assign({}, EMPTY, { day: '2026-10-11', store_name: 'Шумен', pct_source: 'report' }); await dash(y);
    ok('report от вчера не пречи', chain(y) === 1, chain(y));
    const b = await dash(env(ADMIN, { srcFail: () => true }));
    ok('провалено четене на pct_source → без запис, без toast', chain(b) === 0 && b.calls.toast.length === 0, chain(b));
    for (const [name, re] of [['постоянните отметки', /task_completions\?recurring_task_id=in/], ['отметките по бюлетина', /task_completions\?task_id=in/], ['задачите от бюлетина', /bulletin_tasks\?bulletin_id/], ['постоянните задачи', /recurring_tasks\?active/]]) {
      const h = await dash(env(ADMIN, { fail: { GET: re } }));
      ok(name + ' паднали → без запис, „Днес“ е на екрана', chain(h) === 0 && h.doc.querySelectorAll('#mod-today [onclick="todayToggleStore(this)"]').length === 3, chain(h));
    }
  }

  report();
})();
