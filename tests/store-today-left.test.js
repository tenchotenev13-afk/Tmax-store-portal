/* „Какво остава за днес" — тема store_today_left в bulletin-notify (v34,
   18.12.2026, сесия vecherno-obekt-1; искане на Теодор, решения на Тенчо).

   Зарежда РЕАЛНИЯ supabase/functions/bulletin-notify/index.ts (типовете махнати
   с node:module.stripTypeScriptTypes) във vm с фалшив supabase клиент, фалшив
   часовник и стъб на fetch към resend-email — същата обвивка като
   tests/store-open-items.test.js (копие на fakeSb / load).

   Покрива:
     1. dry_run петък 16:50 — кой влиза: еднократна днес неотметната (да),
        вчерашна / утрешна / notice (не), прозорец отметнат в по-ранен свой ден
        (не) и неотметнат (да), ежедневен оборот, отметнат ВЧЕРА (да), Палети /
        Минуси / Стока на път с „отмята се от …" (Минуси — само за обект от
        minus_stores), изключена за всички / за обекта (не / само там),
        друг ден, спряна, „не се отнася" (не), пренесена за днес (да,
        „⏱ пренесена"); обект с всичко отметнато — в bez_zadachi; получатели —
        manager и sklad да; kasa, info, регионален, неактивен — не;
     2. на живо — едно писмо на обект, to = масив, тема, екраниране, без
        <table>, лог „<дата>|<обект>", второ пускане — нищо;
     3. собственият крон: scheduled=true + active=false → skipped;
        active=true → праща; крон 15 (без topic_key) не я пуска никога;
     4. test_email, матрица без имейл, събота (темата върви и в почивен ден);
     5. часът — двата крона от store-today-left-data.sql, симулирани минута по
        минута в зимен / летен делник, събота и неделя: точно едно пускане,
        16:50 / 16:00 по София;
     6. STL_AUTO_TAB ↔ BUL_AUTO_MODULES[…].tab в bulletin.js (зареден през
        harness-а), регистрацията, admin.js.
     7. (поправено решение на Тенчо 18.12) НЕ влиза само задачата с модул
        'oborot' — по linked_module, не по име: „Вечерен оборот" (oborot) и
        „Дневна справка" (oborot) — не; „Оборот — ръчна сверка" (без модул) —
        да; Палети 17:00, Минуси 20:00, Консумативи 20:00 (без модул) — да,
        независимо от часа. Часовете в кода = часовете на кроновете (само за
        показване, не филтрират).
     8. (v35, 26.12.2026, vecherno-obekt-2; искане на Теодор) обект с всичко
        отметнато и обект без задачи получават същото писмо с реда „✅ Няма
        незавършени…", без списък; повторно пускане — 0 дубликати; грешка при
        четене → „✅" НЕ се праща, обектът с незавършени — да, грешката е в
        last_status.
   Мутации v35 (26.12.2026) — всяка събаря теста: М13 обектът без задачи не
   получава писмо, М14 празен списък вместо реда, М15 без лог за тези писма,
   М16 грешката при четене пренебрегната, М17 друг текст на реда. (М3 от
   18.12 — „празен обект с писмо" — вече е искано поведение.)
   Мутации (18.12.2026) — всяка СЪБАРЯ теста (exit 1): М1 ролите
   пренебрегнати, М2 allDay пренебрегнат, М3 празен обект с писмо, М4 Минуси
   винаги автоматични, М5 без STL_OWN_CRON, М6 scheduled без active, М7 без
   отметката, М8 оборотът влиза (празен STL_SKIP_LINKS), М9 по име /оборот/
   вместо по модул, М10 по точното име „Вечерен оборот", М11 върнато правило
   по часа (до 16:50), М12 час в кода ≠ часа на крона.

   Пускане:  node tests/store-today-left.test.js .
   Мутации:  STL_SRC=<мутирало копие> node tests/store-today-left.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeModule = require('node:module');
const { ok, section, report, boot } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
const SRC_PATH = process.env.STL_SRC || path.join(ROOT, 'supabase/functions/bulletin-notify/index.ts');
const _w = process.emitWarning; process.emitWarning = function () {};
const JS = nodeModule.stripTypeScriptTypes(fs.readFileSync(SRC_PATH, 'utf8').replace(/^import\s.*$/mg, ''));
process.emitWarning = _w;
const clone = x => JSON.parse(JSON.stringify(x));

/* ── Фалшив supabase клиент ─────────────────────────────────────────── */
function fakeSb(db, log) {
  const has = v => v !== null && v !== undefined;
  const pass = (row, f) => {
    const v = row[f[1]];
    switch (f[0]) {
      case 'eq': return v === f[2];
      case 'in': return f[2].indexOf(v) >= 0;
      case 'gte': return has(v) && String(v) >= String(f[2]);
      case 'lte': return has(v) && String(v) <= String(f[2]);
      case 'not':
        if (f[2] === 'is') return has(v);
        if (f[2] === 'in') return String(f[3]).replace(/[()]/g, '').split(',').indexOf(v) < 0;
        return true;
      default: return true;
    }
  };
  return {
    from(table) {
      const q = { table, filters: [], op: 'select', range: null, lim: null };
      const self = new Proxy({}, {
        get(_t, k) {
          if (k === 'then') {
            return (res, rej) => {
              log.push(q);
              /* v22: db.__throw(table, q) → true = клиентът хвърля (не връща error). */
              if (db.__throw && db.__throw(table, q)) return Promise.reject(new Error('boom ' + table)).then(res, rej);
              /* db.__error(table, q) → true = PostgREST връща error (без хвърляне). */
              if (db.__error && db.__error(table, q)) return Promise.resolve({ data: null, error: { message: 'timeout ' + table } }).then(res, rej);
              const arr = db[table] || (db[table] = []);
              let out;
              if (q.op === 'insert') {
                if (table === 'notification_log' && arr.some(r => r.topic_key === q.row.topic_key && r.ref_key === q.row.ref_key)) {
                  out = { data: null, error: { code: '23505', message: 'duplicate key' } };
                } else { arr.push(Object.assign({}, q.row)); out = { data: null, error: null }; }
              } else if (q.op === 'delete') {
                db[table] = arr.filter(r => !q.filters.every(f => pass(r, f))); out = { error: null };
              } else if (q.op === 'update') {
                arr.filter(r => q.filters.every(f => pass(r, f))).forEach(r => Object.assign(r, q.row)); out = { error: null };
              } else {
                let rows = arr.filter(r => q.filters.every(f => pass(r, f)));
                if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
                if (q.lim) rows = rows.slice(0, q.lim);
                out = { data: clone(rows), error: null };
              }
              return Promise.resolve(out).then(res, rej);
            };
          }
          return (...a) => {
            if (k === 'select') q.select = a[0];
            else if (['eq', 'in', 'gte', 'lte'].indexOf(k) >= 0) q.filters.push([k, a[0], a[1]]);
            else if (k === 'not') q.filters.push(['not', a[0], a[1], a[2]]);
            else if (k === 'range') q.range = [a[0], a[1]];
            else if (k === 'limit') q.lim = a[0];
            else if (k === 'insert') { q.op = 'insert'; q.row = a[0]; }
            else if (k === 'delete') q.op = 'delete';
            else if (k === 'update') { q.op = 'update'; q.row = a[0]; }
            return self;
          };
        },
      });
      return self;
    },
  };
}

/* ── vm с часовник; sendFail(to) → true = resend-email връща 500;
   sendThrow(to) → true = fetch ХВЪРЛЯ (мрежова грешка, 17.11) ──────────── */
function load(db, clock, sendFail, sendThrow) {
  const posts = [], log = [], errors = [], waits = [];
  let handler = null;
  const Real = Date, fixed = new Real(clock).getTime();
  class FakeDate extends Real {
    constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
    static now() { return fixed; }
  }
  const ctx = {
    Date: FakeDate, Response, Intl, JSON, Math, Object, Array, String, Number, Promise, Error, RegExp, Set, Map, encodeURIComponent,
    /* v23: изчакването при таван — записва ms и продължава веднага. */
    setTimeout: (fn, ms) => { waits.push(ms); fn(); return 0; },
    console: { log() {}, warn() {}, error: (...a) => { errors.push(a.join(' ')); } },
    Deno: { env: { get: k => (k === 'SUPABASE_URL' ? 'https://x.supabase.co' : 'KEY') }, serve: fn => { handler = fn; } },
    createClient: () => fakeSb(db, log),
    fetch: (url, init) => {
      const body = JSON.parse((init && init.body) || '{}');
      /* v23: to е масив (едно писмо на обект) — sendFail / sendThrow получават адресите, слепени със запетая.
         sendThrow може да върне Error → хвърля се ТОЙ (RateLimitError); true → мрежова грешка. */
      const toS = [].concat(body.to).join(',');
      const th = sendThrow && (body.type === 'email' || body.type === 'push') && sendThrow(body.type === 'email' ? toS : 'push', body);
      if (th) return Promise.reject(th instanceof Error ? th : new TypeError('error sending request: connection closed before message completed'));
      posts.push({ url, body });
      const bad = sendFail && body.type === 'email' && sendFail(toS);
      return Promise.resolve({ ok: !bad, status: bad ? 500 : 200, json: () => Promise.resolve({}), text: () => Promise.resolve('x') });
    },
  };
  vm.createContext(ctx);
  vm.runInContext(JS, ctx, { filename: 'bulletin-notify.js' });
  const call = async body => (await handler({ method: 'POST', json: () => Promise.resolve(body) })).json();
  const callRaw = async body => handler({ method: 'POST', json: () => Promise.resolve(body) });
  return { ctx, call, callRaw, posts, log, db, errors, waits, mails: () => posts.filter(p => p.body.type === 'email') };
}

/* v23: адресите на всяко писмо, слепени със запетая; писмата — по азбука, с „ | ". */
const TOS = L => L.mails().map(m => [].concat(m.body.to).join(',')).sort().join(' | ');


/* ── Данни ──────────────────────────────────────────────────────────── */
const TR = 'Троян', LV = 'Ловеч', KJ = 'Кърджали', SL = 'Сливен';
const U = (email, display_name, role, store_name, over) => Object.assign({ email, display_name, role, store_name, active: true, is_regional: false, notify_groups: [], assigned_stores: [] }, over || {});
const USERS = [
  U('troyan@temax.bg', 'Управител Троян', 'manager', TR),
  U('sklad.troyan@temax.bg', 'Склад Троян', 'sklad', TR),
  U('kasa.troyan@temax.bg', 'Каса Троян', 'kasa', TR),
  U('info.troyan@temax.bg', 'Инфо Троян', 'info', TR),
  U('reg@temax.bg', 'Регионален', 'accounting', TR, { is_regional: true, assigned_stores: [TR, LV] }),
  U('lovech@temax.bg', 'Управител Ловеч', 'manager', LV),
  U('old.lovech@temax.bg', 'Неактивен Ловеч', 'manager', LV, { active: false }),
  U('kardzhali@temax.bg', 'Управител Кърджали', 'manager', KJ),
  U('sliven@temax.bg', 'Склад Сливен', 'sklad', SL),
];
const TOPIC = { key: 'store_today_left', label: 'Какво остава за днес', schedule_type: 'daily', weekdays: [1, 2, 3, 4, 5, 6, 7],
  scheduled_time: '16:50:00', active: false, test_email: null, sort_order: 14 };
const MATRIX = [{ topic_key: 'store_today_left', group_key: 'store', channel: 'email', scope: 'own_stores' }];

/* Петък 18.12.2026, 16:50 София (зимно, UTC+2 → 14:50 UTC). ISO седмица 51,
   weekdayIdx 4 (0 = пон). */
const FRI = '2026-12-18T14:50:00Z';
const TODAY = '2026-12-18';
const BULLETIN = { id: 'b51', week_number: 51, year: 2026, status: 'published' };
const T = (id, over) => Object.assign({ id, bulletin_id: 'b51', title: 'Задача ' + id, due_date: TODAY, due_dates: null, due_window: false,
  target_stores: null, task_type: 'task', linked_module: null, spans_from: null, created_by: 'Миглена' }, over || {});
const TASKS = [
  T('t1', { title: 'Снимки <витрина>' }),                                  // днес, всички → Троян не е отметнал
  T('t2', { title: 'Вчерашна', due_date: '2026-12-17', target_stores: [TR, LV] }), // вчера → НЕ (просрочена), Ловеч я пренася за днес
  T('t3', { title: 'Утрешна', due_date: '2026-12-19' }),                   // утре → НЕ
  T('t4', { title: 'Известие', task_type: 'notice' }),                     // notice → НЕ
  T('t5', { title: 'Прозорец', due_date: null, due_dates: ['2026-12-16', '2026-12-17', '2026-12-18'], due_window: true }), // срокът е днес
];
const R = (id, over) => Object.assign({ id, title: 'Постоянна ' + id, active: true, task_type: 'task', due_weekday: 4, due_weekdays: null,
  due_window: false, due_time: '16:00', target_stores: null, linked_module: null }, over || {});
const RECS = [
  R('r1', { title: 'Вечерен оборот', due_weekday: null, due_time: '20:00', linked_module: 'oborot' }), // всеки ден
  R('r2', { title: 'СПРАВКА ПРАЗНИ ПАЛЕТИ', due_time: '17:00', linked_module: 'pallets' }),
  R('r3', { title: 'СПРАВКА МИНУСИ', due_time: '20:00', linked_module: 'minusi' }),        // след пращането → пак влиза
  R('r4', { title: 'Изключена за всички' }),
  R('r5', { title: 'Изключена за Троян' }),
  R('r6', { title: 'Четвъртъчна', due_weekday: 3 }),
  R('r7', { title: 'Спряна', active: false }),
  R('r8', { title: 'Не се отнася за Троян' }),
  R('r9', { title: 'Стока на път', due_time: null, linked_module: 'transit' }),
  /* Часът не решава нищо; изключен е само модулът 'oborot' (поправка 18.12): */
  R('r10', { title: 'Точно в 16:50', due_time: '16:50', target_stores: [TR] }),
  R('r11', { title: 'Следобедна', due_weekday: null, due_time: '16:30', target_stores: [TR] }),   // всеки ден, и в събота
  R('r12', { title: 'КОНСУМАТИВИ', due_time: '20:00', target_stores: [TR] }),                     // 20:00 без модул → влиза
  R('r13', { title: 'Оборот — ръчна сверка', due_time: null, target_stores: [TR] }),              // „оборот" в името, без модул → влиза
  R('r14', { title: 'Дневна справка', due_time: null, target_stores: [TR], linked_module: 'oborot' }), // модул oborot, друго име → НЕ
];
const SKIPS = [
  { recurring_task_id: 'r4', store_name: null, year: 2026, week_number: 51 },
  { recurring_task_id: 'r5', store_name: TR, year: 2026, week_number: 51 },
];
const C = (over) => Object.assign({ task_id: null, recurring_task_id: null, store_name: TR, status: 'done', completion_date: TODAY, postponed_to: null }, over);
function compsAllDone(id, isRec, stores) {
  return stores.map(s => C(isRec ? { recurring_task_id: id, store_name: s } : { task_id: id, store_name: s }));
}
const COMPS = [].concat(
  compsAllDone('t1', false, [LV, KJ, SL]),
  [C({ task_id: 't5', store_name: TR, completion_date: '2026-12-16' })],           // прозорец: отметнат в сряда → свършен
  compsAllDone('t5', false, [KJ, SL]),
  compsAllDone('r1', true, [LV, KJ, SL]),
  [C({ recurring_task_id: 'r1', store_name: TR, completion_date: '2026-12-17' })],  // вчерашната отметка НЕ брои за днес
  compsAllDone('r2', true, [LV, KJ, SL]),
  compsAllDone('r3', true, [KJ, SL]),
  compsAllDone('r5', true, [KJ, SL]),
  compsAllDone('r8', true, [LV, KJ, SL]),
  [C({ recurring_task_id: 'r8', store_name: TR, status: 'not_applicable', completion_date: '2026-12-15' })],
  compsAllDone('r9', true, [TR, KJ, SL]),
  [C({ task_id: 't2', store_name: LV, status: 'postponed', completion_date: '2026-12-17', postponed_to: TODAY })],
);
function db(over) {
  return Object.assign({
    users: clone(USERS), notification_topics: [clone(TOPIC)], notification_matrix: clone(MATRIX), notification_overrides: [],
    notification_log: [], bulletins: [clone(BULLETIN)], bulletin_tasks: clone(TASKS), task_completions: clone(COMPS),
    recurring_tasks: clone(RECS), recurring_task_periods: [], recurring_task_versions: [], recurring_task_skips: clone(SKIPS),
    app_settings: [{ key: 'minus_stores', value: TR + ', ' + KJ }],
  }, over || {});
}
const plannedOf = (r, store) => ((r.result.planned || []).filter(p => p.obekt === store)[0] || null);

(async () => {
  section('1. dry_run — кой обект какво получава (петък 18.12, 16:50)');
  {
    const L = load(db(), FRI);
    const r = await L.call({ topic_key: 'store_today_left', dry_run: true });
    const tr = plannedOf(r, TR), lv = plannedOf(r, LV);
    ok('ok, нищо не е пратено', r.ok === true && L.mails().length === 0, JSON.stringify(r).slice(0, 300));
    ok('и 4-те обекта с писмо', r.result.obekti === 4 && !!tr && !!lv, JSON.stringify(r.result.planned && r.result.planned.map(p => p.obekt)));
    ok('Кърджали и Сливен — всичко отметнато → bez_zadachi, в плана с 0 задачи', JSON.stringify(r.result.bez_zadachi) === JSON.stringify([KJ, SL])
      && [KJ, SL].every(s => plannedOf(r, s) && plannedOf(r, s).zadachi.length === 0), JSON.stringify(r.result.bez_zadachi));
    const trT = (tr && tr.zadachi) || [], lvT = (lv && lv.zadachi) || [];
    const has = (arr, re) => arr.some(x => re.test(x));
    /* Троян */
    ok('Троян: еднократна днес, неотметната — вътре', has(trT, /^Снимки <витрина>$/), JSON.stringify(trT));
    ok('Троян: вчерашна (просрочена) — НЕ', !has(trT, /Вчерашна/), JSON.stringify(trT));
    ok('Троян: утрешна — НЕ', !has(trT, /Утрешна/));
    ok('Троян: notice — НЕ', !has(trT, /Известие/));
    ok('Троян: прозорец, отметнат в сряда — НЕ', !has(trT, /Прозорец/));
    ok('Троян: „Вечерен оборот" (модул oborot), неотметнат — НЕ', !has(trT, /Вечерен оборот/), JSON.stringify(trT));
    ok('Троян: „Дневна справка" (модул oborot, друго име) — НЕ', !has(trT, /Дневна справка/), JSON.stringify(trT));
    ok('Троян: „Оборот — ръчна сверка" (без модул) — вътре', has(trT, /^🔁 Оборот — ръчна сверка$/), JSON.stringify(trT));
    ok('Троян: Палети 17:00 (след пращането) — вътре, „отмята се от Палети"', has(trT, /^🔁 СПРАВКА ПРАЗНИ ПАЛЕТИ — до 17:00 · отмята се от Палети$/), JSON.stringify(trT));
    ok('Троян (в minus_stores): Минуси 20:00 — вътре, „отмята се от Минуси"', has(trT, /^🔁 СПРАВКА МИНУСИ — до 20:00 · отмята се от Минуси$/), JSON.stringify(trT));
    ok('Троян: КОНСУМАТИВИ 20:00 без модул — вътре', has(trT, /^🔁 КОНСУМАТИВИ — до 20:00$/), JSON.stringify(trT));
    ok('Троян: 16:30 и 16:50 — вътре', has(trT, /^🔁 Следобедна — до 16:30$/) && has(trT, /^🔁 Точно в 16:50 — до 16:50$/), JSON.stringify(trT));
    ok('Троян: изключена за всички — НЕ', !has(trT, /Изключена за всички/));
    ok('Троян: изключена за Троян — НЕ', !has(trT, /Изключена за Троян/));
    ok('Троян: четвъртъчна — НЕ', !has(trT, /Четвъртъчна/));
    ok('Троян: спряна — НЕ', !has(trT, /Спряна/));
    ok('Троян: „не се отнася" — НЕ', !has(trT, /Не се отнася/));
    ok('Троян: Стока на път, отметната днес (автоматично) — НЕ', !has(trT, /Стока на път/));
    ok('Троян: точно 7 реда, по час (16:30, 16:50, 17:00, 20:00 ×2, без час последни)', trT.length === 7
      && /Следобедна/.test(trT[0]) && /16:50/.test(trT[1]) && /ПАЛЕТИ/.test(trT[2]) && /КОНСУМАТИВИ/.test(trT[3]) && /МИНУСИ/.test(trT[4])
      && /Оборот — ръчна/.test(trT[5]) && /^Снимки/.test(trT[6]), JSON.stringify(trT));
    ok('dry_run казва часа на пращането (16:50)', r.result.chas_na_prashtane === '16:50', r.result.chas_na_prashtane);
    /* Ловеч */
    ok('Ловеч: пренесена за днес — вътре с „⏱ пренесена"', has(lvT, /^Вчерашна — ⏱ пренесена$/), JSON.stringify(lvT));
    ok('Ловеч: прозорец, неотметнат — вътре', has(lvT, /^Прозорец$/));
    ok('Ловеч (не е в minus_stores): Минуси — БЕЗ „отмята се"', has(lvT, /^🔁 СПРАВКА МИНУСИ — до 20:00$/), JSON.stringify(lvT));
    ok('Ловеч: изключена само за Троян — при Ловеч вътре', has(lvT, /^🔁 Изключена за Троян — до 16:00$/));
    ok('Ловеч: Стока на път, неотметната — „отмята се от Стока на път"', has(lvT, /^🔁 Стока на път — отмята се от Стока на път$/));
    ok('Ловеч: отметнатите (оборот, палети, снимки) — НЕ', !has(lvT, /оборот|ПАЛЕТИ|Снимки/));
    ok('Ловеч: точно 5 реда', lvT.length === 5, JSON.stringify(lvT));
    /* Получатели */
    const em = p => (p ? p.poluchateli.map(x => x.email).sort().join(',') : '');
    ok('Троян: управител и склад — да; каса, инфо, регионален — НЕ', em(tr) === 'sklad.troyan@temax.bg,troyan@temax.bg', em(tr));
    ok('Ловеч: неактивният — НЕ', em(lv) === 'lovech@temax.bg', em(lv));
    ok('recipients = 5 (Троян 2, Ловеч, Кърджали, Сливен по 1)', r.result.recipients === 5, r.result.recipients);
  }

  section('2. На живо — по ЕДНО писмо на обект, лог, второ пускане');
  {
    const L = load(db(), FRI);
    const r = await L.call({ topic_key: 'store_today_left' });
    const m = L.mails();
    ok('4 писма — по едно на обект', m.length === 4 && r.result.sent_emails === 4 && r.result.bez_zadachi === 2, JSON.stringify(r.result));
    const trM = m.filter(x => /Троян/.test(x.body.subject))[0];
    ok('Троян: to = [управител, склад]', trM && [].concat(trM.body.to).sort().join(',') === 'sklad.troyan@temax.bg,troyan@temax.bg', trM && JSON.stringify(trM.body.to));
    ok('тема „ТеМАХ — Какво остава за днес · Троян (18.12)"', trM && trM.body.subject === 'ТеМАХ — Какво остава за днес · Троян (18.12)', trM && trM.body.subject);
    const html = trM ? String(trM.body.html) : '';
    ok('писмото: заглавие и екраниран ред', /Какво остава за днес/.test(html) && /Снимки &lt;витрина&gt;/.test(html) && !/Снимки <витрина>/.test(html));
    ok('писмото: без <table> (не се реже на телефон)', (html.match(/<table/g) || []).length === 0, (html.match(/<table/g) || []).length);
    ok('писмото: „отмята се от Палети" и Минуси, без „Вечерен оборот"', /отмята се от Палети/.test(html) && /отмята се от Минуси/.test(html) && !/Вечерен оборот/.test(html));
    ok('Троян (с незавършени): списъкът, без „✅ Няма незавършени"', (html.match(/☐ /g) || []).length === 7 && !/Няма незавършени/.test(html), (html.match(/☐ /g) || []).length);
    ok('лог за всеки обект, и за тези без задачи', L.db.notification_log.map(x => x.ref_key).sort().join(' / ') === [KJ, LV, SL, TR].map(s => '2026-12-18|' + s).join(' / '),
      JSON.stringify(L.db.notification_log.map(x => x.ref_key)));
    const r2 = await L.call({ topic_key: 'store_today_left' });
    ok('второ пускане — нула нови писма, 4 вече пратени', L.mails().length === 4 && r2.result.already_sent === 4, JSON.stringify(r2.result));
  }

  section('3. Собствен крон: scheduled=true и крон 15');
  {
    const L = load(db(), FRI);
    const r = await L.call({ topic_key: 'store_today_left', scheduled: true });
    ok('active=false + scheduled → skipped, нищо не е пратено', /изключена/.test(r.result.skipped || '') && L.mails().length === 0, JSON.stringify(r.result));
    const L2 = load(db({ notification_topics: [Object.assign(clone(TOPIC), { active: true })] }), FRI);
    const r2 = await L2.call({ topic_key: 'store_today_left', scheduled: true });
    ok('active=true + scheduled → праща (4)', L2.mails().length === 4, JSON.stringify(r2.result));
    /* Крон 15 (без topic_key) в 17:00 — дори с час в полето, темата не тръгва оттам. */
    const L3 = load(db({ notification_topics: [Object.assign(clone(TOPIC), { active: true, scheduled_time: '16:45:00' })] }), '2026-12-18T15:00:00Z');
    const r3 = await L3.call({});
    ok('крон 15 не я пуска (STL_OWN_CRON)', L3.mails().length === 0 && r3.ran === 0, JSON.stringify(r3).slice(0, 200));
  }

  section('4. test_email, матрица, събота');
  {
    const L = load(db({ notification_topics: [Object.assign(clone(TOPIC), { test_email: 't@temax.bg' })] }), FRI);
    await L.call({ topic_key: 'store_today_left' });
    ok('test_email → по писмо на обект до тестовия адрес, без лог', L.mails().length === 4 && L.mails().every(x => x.body.to === 't@temax.bg') && L.db.notification_log.length === 0);
    const L2 = load(db({ notification_matrix: [] }), FRI);
    const r2 = await L2.call({ topic_key: 'store_today_left' });
    ok('матрица без имейл → skipped', /Матрицата/.test(r2.result.skipped || '') && L2.mails().length === 0, JSON.stringify(r2.result));
    /* Събота 19.12, 16:00 София (14:00 UTC): постоянните за петък не са дължими,
       ежедневният оборот — да; неработният ден НЕ спира темата. */
    const L3 = load(db(), '2026-12-19T14:00:00Z');
    const r3 = await L3.call({ topic_key: 'store_today_left', dry_run: true });
    const tr = plannedOf(r3, TR);
    ok('събота: темата върви, часът е 16:00', r3.result.chas_na_prashtane === '16:00', r3.result.chas_na_prashtane);
    ok('събота: Троян — „Следобедна" 16:30 (след 16:00 — пак влиза) и „Утрешна"; оборотът — НЕ', !!tr && tr.zadachi.length === 2
      && /Следобедна/.test(tr.zadachi[0]) && /^Утрешна$/.test(tr.zadachi[1]), JSON.stringify(r3.result).slice(0, 400));
    ok('събота: всички 4 обекта с писмо заради „Утрешна" (срок 19.12, неотметната)', r3.result.obekti === 4, r3.result.obekti);
  }

  section('5. Часът — двата крона от store-today-left-data.sql (зимно и лятно)');
  {
    const sql = fs.readFileSync(path.join(ROOT, 'store-today-left-data.sql'), 'utf8');
    const jobs = [];
    const re = /select cron\.schedule\('([^']+)', '([^']+)',[\s\S]*?= (\d+);'\)\);/g;
    let mm; while ((mm = re.exec(sql))) jobs.push({ name: mm[1], expr: mm[2], hour: +mm[3] });
    ok('два крона в файла', jobs.length === 2, JSON.stringify(jobs));
    const field = (f, v) => f === '*' || f.split(',').some(p => { const r = p.split('-'); return r.length === 2 ? v >= +r[0] && v <= +r[1] : +p === v; });
    const sofiaHM = d => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
    const firesOn = dayISO => {
      const out = [];
      for (let min = 0; min < 24 * 60; min++) {
        const d = new Date(dayISO + 'T00:00:00Z'); d.setUTCMinutes(min);
        for (const j of jobs) {
          const [mi, ho, , , dw] = j.expr.split(' ');
          if (!field(mi, d.getUTCMinutes()) || !field(ho, d.getUTCHours()) || !field(dw, d.getUTCDay())) continue;
          if (+sofiaHM(d).slice(0, 2) !== j.hour) continue;
          out.push(j.name + '@' + sofiaHM(d));
        }
      }
      return out.join(' ');
    };
    ok('делник, зимно (пт 18.12.2026) → само 16:50', firesOn('2026-12-18') === 'store-today-left-weekday@16:50', firesOn('2026-12-18'));
    ok('делник, лятно (ср 15.07.2026) → само 16:50', firesOn('2026-07-15') === 'store-today-left-weekday@16:50', firesOn('2026-07-15'));
    ok('събота, зимно (19.12.2026) → само 16:00', firesOn('2026-12-19') === 'store-today-left-weekend@16:00', firesOn('2026-12-19'));
    ok('неделя, лятно (19.07.2026) → само 16:00', firesOn('2026-07-19') === 'store-today-left-weekend@16:00', firesOn('2026-07-19'));
    {
      const C2 = load(db(), FRI).ctx;
      const wd = vm.runInContext('STL_SEND_TIME_WEEKDAY', C2), we = vm.runInContext('STL_SEND_TIME_WEEKEND', C2);
      ok('часът на пращането в кода = часът на крона (делник ' + wd + ', сб–нд ' + we + ')',
        firesOn('2026-12-18') === 'store-today-left-weekday@' + wd && firesOn('2026-12-19') === 'store-today-left-weekend@' + we, wd + ' / ' + we);
    }
    ok('кроновете пращат scheduled=true', (sql.match(/"topic_key":"store_today_left","scheduled":true/g) || []).length >= 2);
    ok('темата е active=false с test_email; часът 16:50 — само за показване', /'daily', '\{1,2,3,4,5,6,7\}', '16:50', false, 'ten\.tenev@temax\.bg', 14\)/.test(sql));
  }

  section('6. Сверка: STL_AUTO_TAB ↔ BUL_AUTO_MODULES (bulletin.js), регистрация');
  {
    const h = boot({ modules: ['bulletin.js'], user: { email: 'a@temax.bg', display_name: 'А', role: 'admin', store_name: 'Централен офис' }, data: {} });
    const L = load(db(), FRI);
    const stl = vm.runInContext('STL_AUTO_TAB', L.ctx);
    const bam = h.w.BUL_AUTO_MODULES;
    const linkOf = k => (k === 'transit-auto' ? 'transit' : k);   /* bulTaskLinkKey наобратно */
    const bulKeys = Object.keys(bam).map(linkOf).sort();
    ok('същите модули', JSON.stringify(Object.keys(stl).sort()) === JSON.stringify(bulKeys), Object.keys(stl).sort() + ' ≠ ' + bulKeys);
    const diffs = Object.keys(bam).filter(k => stl[linkOf(k)] !== bam[k].tab);
    ok('същият таб за всеки', !diffs.length, diffs.map(k => k + ': ' + stl[linkOf(k)] + ' ≠ ' + bam[k].tab).join(' | '));
    ok('bulTaskLinkKey(transit) = transit-auto (основанието за картата)', h.w.bulTaskLinkKey({ linked_module: 'transit' }) === 'transit-auto');
    h.close();
    const src = fs.readFileSync(SRC_PATH, 'utf8');
    ok('IMPLEMENTED_TOPICS → runStoreTodayLeft', /\{ key: 'store_today_left', run: runStoreTodayLeft \}/.test(src));
    ok('STL_ROLES = manager, sklad', /const STL_ROLES = \['manager', 'sklad'\];/.test(src));
    ok('сутрешното непроменено: SOI_ROLES = manager, sklad, info', /const SOI_ROLES = \['manager', 'sklad', 'info'\];/.test(src));
    const admin = fs.readFileSync(path.join(ROOT, 'admin.js'), 'utf8');
    ok('admin.js: NOTIF_IMPLEMENTED_TOPICS и колона в „Кой какво получава"', /key: 'store_today_left',\s+fn: 'bulletin-notify'/.test(admin) && /key: 'store_today_left', src: 'bulletin', label: 'Какво остава за днес'/.test(admin));
  }

  section('8. Обект без незавършени задачи също получава писмо (v35)');
  {
    const LINE = '✅ Няма незавършени задачи за днес — всичко е отметнато.';
    const mailOf = (L, s) => L.mails().filter(x => x.body.subject === 'ТеМАХ — Какво остава за днес · ' + s + ' (18.12)');
    const clean = (name, m, to) => {
      const h = m.length === 1 ? String(m[0].body.html) : '';
      ok(name + ': едно писмо, същата тема, до ' + to, m.length === 1 && [].concat(m[0].body.to).join(',') === to, JSON.stringify(m.map(x => x.body.to)));
      ok(name + ': точно един ред „✅ Няма незавършени…"', h.split(LINE).length === 2);
      ok(name + ': без списък, със същото заглавие', !!h && !/☐/.test(h) && !/Неотметнати задачи/.test(h) && /🕓 Какво остава за днес/.test(h) && !/<table/.test(h));
    };
    const L = load(db(), FRI);
    await L.call({ topic_key: 'store_today_left' });
    clean('Кърджали (всичко отметнато)', mailOf(L, KJ), 'kardzhali@temax.bg');
    /* Никъде няма нито една задача → строителят връща skip, без byStore. */
    const L2 = load(db({ bulletin_tasks: [], recurring_tasks: [], task_completions: [] }), FRI);
    const r2 = await L2.call({ topic_key: 'store_today_left' });
    ok('без задачи изобщо: 4 обекта, 4 писма', r2.result.obekti === 4 && L2.mails().length === 4 && r2.result.bez_zadachi === 4, JSON.stringify(r2.result));
    clean('Сливен (няма задачи)', mailOf(L2, SL), 'sliven@temax.bg');
    const again = await L2.call({ topic_key: 'store_today_left' });
    ok('повторно пускане: 0 дубликати', L2.mails().length === 4 && again.result.already_sent === 4 && L2.db.notification_log.length === 4, JSON.stringify(again.result));
    /* Останал е само „Вечерен оборот" (модул oborot) → за писмото няма незавършени. */
    const L3 = load(db({ bulletin_tasks: [], task_completions: [], recurring_tasks: clone(RECS).filter(x => x.id === 'r1') }), FRI);
    await L3.call({ topic_key: 'store_today_left' });
    clean('Троян (остава само оборотът)', mailOf(L3, TR), 'troyan@temax.bg,sklad.troyan@temax.bg');
    /* Грешка при четене: „всичко е отметнато" не се твърди. */
    const L4 = load(db({ __error: (t, q) => t === 'bulletin_tasks' && q.op === 'select' }), FRI);
    const r4 = await L4.call({ topic_key: 'store_today_left' });
    ok('грешка при bulletin_tasks: нито едно „✅"', !L4.mails().some(x => String(x.body.html).indexOf(LINE) >= 0), JSON.stringify(r4.result));
    ok('…Троян и Ловеч (с прочетени незавършени) — получават списъка', mailOf(L4, TR).length === 1 && mailOf(L4, LV).length === 1 && L4.mails().length === 2);
    ok('…грешката и обектите без писмо са в last_status, без лог за тях', /ГРЕШКА при четене: bulletin_tasks: timeout/.test(L4.db.notification_topics[0].last_status)
      && /Кърджали, Сливен/.test(L4.db.notification_topics[0].last_status) && L4.db.notification_log.length === 2, L4.db.notification_topics[0].last_status);
    ok('без грешка last_status е „ok"', /^ok: 4 обекта, 4 писма/.test(L.db.notification_topics[0].last_status), L.db.notification_topics[0].last_status);
  }

  section('9. Описанието на темата — store-today-left-vsichki-data.sql');
  {
    const OLD = 'Обект без нищо останало не получава писмо.';
    const sql = fs.readFileSync(path.join(ROOT, 'store-today-left-vsichki-data.sql'), 'utf8');
    const [fwd, back] = sql.split('-- ROLLBACK');
    const was = fs.readFileSync(path.join(ROOT, 'store-today-left-data.sql'), 'utf8');
    ok('старото изречение е точно веднъж в store-today-left-data.sql', was.split(OLD).length === 2, was.split(OLD).length - 1);
    const line = vm.runInContext('STL_ALL_DONE', load(db(), FRI).ctx);
    ok('новото изречение носи реда от писмото (STL_ALL_DONE); rollback връща старото', fwd.indexOf(line) >= 0 && !!back && back.indexOf(line) >= 0 && back.indexOf(OLD) >= 0);
  }

  report();
})();
