/* kasa-3d-daily-turnover-schema.sql — Каса, етап 3д за daily_turnover
   (07.12.2026, сесия kasa-3d-daily-turnover).

   1. Миграцията: след нея anon и authenticated нямат НИЩО върху
      daily_turnover — нито на таблицата (insert / update / maintain), нито
      колонния SELECT (id). mirror_reader, service_role и postgres —
      непокътнати. Без create / alter / drop / disable в активния SQL.
   2. Rollback-ът (kasa-3d-daily-turnover-schema-down.sql) връща ТОЧНО
      правата отпреди: таблица anon/authenticated = awm, колона id = r.
   3. Браузърът не ходи към daily_turnover с публичния ключ: нито
      sbGet/sbPost/sbPostReturn/sbPatch/sbDelete/kasaUpsert('daily_turnover'),
      нито URL /rest/v1/daily_turnover или API+'/daily_turnover' в нито един
      .js файл на портала (корена).
   4. Огледалото чете таблицата с mirror_reader — тя е в
      tools/mirror-key/mirror-tables.txt (затова ред за Живко няма).
   5. Мутации: проверката от 1–3 се пуска върху развалени копия — всяко
      трябва да падне.

   Поведенческата половина (0 заявки към /rest/v1/daily_turnover при
   подаване, ЦО въвеждане и корекция; 0 четения) е в
   kasa-etap3v-oborot-writes.test.js и kasa-etap3g-no-anon.test.js.

   ГРАНИЦИ: не вижда базата. Сверката на живо (07.12.2026): column_privileges
   и role_table_grants — 0 реда за anon/authenticated; GET и POST с
   публичния ключ → 42501 / 401; kasa-api oborot_save без пропуск → 401.

   Пускане:  node tests/kasa-3d-daily-turnover-schema.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { ok, section, report } = H;

const ROOT = path.resolve(process.argv[2] || '.');
const UP_FILE = path.join(ROOT, 'kasa-3d-daily-turnover-schema.sql');
const DOWN_FILE = path.join(ROOT, 'kasa-3d-daily-turnover-schema-down.sql');
const T = 'public.daily_turnover';
const ROLES = ['anon', 'authenticated', 'mirror_reader', 'service_role', 'postgres'];
const ALL = ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger', 'maintain'];
const COLS = ['id', 'store_name', 'date', 'total_turnover', 'cash_turnover', 'card_turnover',
  'bank_turnover', 'customers', 'note', 'created_by', 'created_at'];

const read = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';

/* Състоянието на живо преди миграцията (сверено 07.12.2026 в pg_class.relacl
   и pg_attribute.attacl). */
function start() {
  const tbl = {}, col = {};
  ROLES.forEach(r => { tbl[r] = new Set(); col[r] = {}; });
  ['insert', 'update', 'maintain'].forEach(p => { tbl.anon.add(p); tbl.authenticated.add(p); });
  col.anon.select = new Set(['id']); col.authenticated.select = new Set(['id']);
  tbl.mirror_reader.add('select');
  ALL.forEach(p => { tbl.service_role.add(p); tbl.postgres.add(p); });
  return { tbl, col };
}
function snap(st) {
  return ROLES.map(r => r + ':' + Array.from(st.tbl[r]).sort().join(',') + '|' +
    Object.keys(st.col[r]).sort().filter(p => st.col[r][p].size).map(p => p + '(' + Array.from(st.col[r][p]).sort().join(',') + ')').join(',')).join(' ; ');
}
function statements(raw) {
  return raw.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/--.*$/, '').trim()).filter(Boolean)
    .join(' ').split(';').map(s => s.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean);
}
/* Изпълнява grant/revoke върху модела; връща неразпознатите команди.
   Семантика на Postgres: revoke на таблица маха и колонните права от същия вид. */
function run(st, stmts) {
  const bad = [];
  stmts.forEach(s => {
    const m = /^(grant|revoke) (.+?) on (?:table )?([a-z_.]+) (to|from) (.+)$/.exec(s);
    if (!m || m[3] !== T || (m[1] === 'grant') !== (m[4] === 'to')) { bad.push(s); return; }
    const roles = m[5].split(',').map(x => x.trim());
    if (roles.some(r => ROLES.indexOf(r) < 0)) { bad.push(s); return; }
    const cm = /^([a-z]+) \(([a-z_, ]+)\)$/.exec(m[2]);
    if (cm) {
      const cols = cm[2].split(',').map(x => x.trim());
      if (ALL.indexOf(cm[1]) < 0 || cols.some(c => COLS.indexOf(c) < 0)) { bad.push(s); return; }
      roles.forEach(r => {
        const set = st.col[r][cm[1]] = st.col[r][cm[1]] || new Set();
        cols.forEach(c => m[1] === 'grant' ? set.add(c) : set.delete(c));
      });
      return;
    }
    const privs = m[2] === 'all' || m[2] === 'all privileges' ? ALL.slice() : m[2].split(',').map(x => x.trim());
    if (privs.some(p => ALL.indexOf(p) < 0)) { bad.push(s); return; }
    roles.forEach(r => privs.forEach(p => {
      if (m[1] === 'grant') st.tbl[r].add(p);
      else { st.tbl[r].delete(p); if (st.col[r][p]) st.col[r][p].clear(); }
    }));
  });
  return bad;
}

const SB_CALL = /\b(sbGet|sbPost|sbPostReturn|sbPatch|sbDelete|kasaUpsert)\(\s*['"]daily_turnover['"]/;
const URL_RE = /\/rest\/v1\/daily_turnover|API\s*\+\s*['"]\/daily_turnover/;
function browserOffenders(files) {
  const out = [];
  Object.keys(files).forEach(f => {
    const src = files[f];
    if (SB_CALL.test(src)) out.push(f + ': sb* към daily_turnover');
    if (URL_RE.test(src)) out.push(f + ': URL към daily_turnover');
  });
  return out;
}

/* Цялата проверка → списък с провали (празен = чисто). */
function check(upRaw, downRaw, files) {
  const fails = [];
  const up = statements(upRaw), down = statements(downRaw);
  if (!up.length) fails.push('миграцията е празна');
  if (!down.length) fails.push('rollback-ът е празен');
  if (up.some(s => /^(create|alter|drop|disable|delete|truncate|update|insert)\b/.test(s))) fails.push('разрушителна/структурна команда в миграцията');
  if (up.some(s => /^grant\b/.test(s))) fails.push('grant в миграцията');
  if (up.concat(down).some(s => /mirror_reader|service_role/.test(s))) fails.push('mirror_reader/service_role са споменати');
  const st = start();
  const badUp = run(st, up);
  if (badUp.length) fails.push('неразпознати в миграцията: ' + badUp.join(' || '));
  ['anon', 'authenticated'].forEach(r => {
    if (st.tbl[r].size) fails.push(r + ': остават права на таблицата ' + Array.from(st.tbl[r]).join(','));
    const c = Object.keys(st.col[r]).filter(p => st.col[r][p].size);
    if (c.length) fails.push(r + ': остават колонни права ' + c.join(','));
  });
  const s0 = start();
  ['mirror_reader', 'service_role', 'postgres'].forEach(r => {
    if (Array.from(st.tbl[r]).sort().join(',') !== Array.from(s0.tbl[r]).sort().join(',')) fails.push(r + ': правата са пипнати');
  });
  const badDown = run(st, down);
  if (badDown.length) fails.push('неразпознати в rollback-а: ' + badDown.join(' || '));
  if (snap(st) !== snap(start())) fails.push('rollback ≠ правата отпреди: ' + snap(st) + '  ≠  ' + snap(start()));
  browserOffenders(files).forEach(o => fails.push('браузър — ' + o));
  return fails;
}

const UP = read(UP_FILE), DOWN = read(DOWN_FILE);
const FILES = {};
fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)).forEach(f => { FILES[f] = read(path.join(ROOT, f)); });

section('1–3. Миграция, rollback, браузър');
ok('kasa-3d-daily-turnover-schema.sql съществува', !!UP);
ok('kasa-3d-daily-turnover-schema-down.sql съществува', !!DOWN);
ok('прегледани са .js файловете на портала (поне 30)', Object.keys(FILES).length >= 30, Object.keys(FILES).length);
ok('daily-turnover.js е сред тях', !!FILES['daily-turnover.js']);
const fails = check(UP, DOWN, FILES);
ok('чисто: anon/authenticated без права, останалите непокътнати, rollback = отпреди, браузърът — 0 заявки', fails.length === 0, fails.join(' | '));
const after = start(); run(after, statements(UP));
ok('mirror_reader след миграцията: SELECT остава', after.tbl.mirror_reader.has('select'));
['anon', 'authenticated'].forEach(r => ok(r + ': след миграцията — нищо', after.tbl[r].size === 0 && Object.keys(after.col[r]).every(p => !after.col[r][p].size), snap(after)));

section('4. Огледалото чете daily_turnover с mirror_reader');
const mirror = read(path.join(ROOT, 'tools', 'mirror-key', 'mirror-tables.txt')).replace(/\r/g, '').split('\n').map(s => s.trim());
ok('daily_turnover е в tools/mirror-key/mirror-tables.txt', mirror.indexOf('daily_turnover') >= 0);

section('5. Мутации — всяка трябва да падне');
const swap = (s, a, b) => { if (s.indexOf(a) < 0) throw new Error('мутацията не намира: ' + a); return s.replace(a, b); };
const MUT = [
  ['само insert, update (MAINTAIN остава)', () => check(swap(UP, 'revoke all on', 'revoke insert, update on'), DOWN, FILES)],
  ['revoke само от anon (authenticated остава)', () => check(swap(UP, 'revoke all on public.daily_turnover from anon, authenticated', 'revoke all on public.daily_turnover from anon'), DOWN, FILES)],
  ['revoke и от mirror_reader', () => check(swap(UP, 'from anon, authenticated;', 'from anon, authenticated, mirror_reader;'), DOWN, FILES)],
  ['rollback без maintain', () => check(UP, swap(DOWN, 'insert, update, maintain', 'insert, update'), FILES)],
  ['rollback без колонния select (id)', () => check(UP, swap(DOWN, 'grant select (id) on public.daily_turnover to anon, authenticated;', ''), FILES)],
  ['браузър: sbGet(daily_turnover) в daily-turnover.js', () => check(UP, DOWN, Object.assign({}, FILES, { 'daily-turnover.js': FILES['daily-turnover.js'] + "\nsbGet('daily_turnover','select=*');" }))],
  ['браузър: fetch(API+\'/daily_turnover?…\') в today.js', () => check(UP, DOWN, Object.assign({}, FILES, { 'today.js': (FILES['today.js'] || '') + "\nfetch(API+'/daily_turnover?id=eq.1',{method:'PATCH'});" }))],
];
MUT.forEach(([name, fn]) => {
  let r; try { r = fn(); } catch (e) { r = null; ok('мутация „' + name + '“ се прилага', false, e.message); return; }
  ok('мутация „' + name + '“ пада', r.length > 0);
});

report();
