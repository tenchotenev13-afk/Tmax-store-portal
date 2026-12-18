/* audit-log-prava-schema.sql — излишните права на публичния ключ върху
   public.audit_log (09.12.2026, сесия audit-log-prava).

   1. Миграцията: след нея anon и authenticated имат САМО insert върху
      audit_log. mirror_reader, service_role и postgres — непокътнати.
      Без create / alter / drop / grant / policy в активния SQL; секвенцията
      audit_log_id_seq не се споменава (INSERT-ът ѝ трябва).
   2. Rollback-ът (audit-log-prava-schema-down.sql) връща ТОЧНО правата
      отпреди: anon / authenticated = arwDxtm.
   3. Браузърът не ЧЕТЕ audit_log: нито sbGet / sbPostReturn / sbPatch /
      sbDelete('audit_log'), нито URL /rest/v1/audit_log или
      API+'/audit_log' в нито един .js файл на портала (корена). sbPost
      ('audit_log') е позволен — и sbPost ползва H с Prefer: return=minimal
      (return=representation би искал SELECT).
   4. Едж функциите, които пипат audit_log, са със service ключа.
   5. Мутации — всяка трябва да падне.

   ГРАНИЦИ: не вижда базата. Живото състояние (relacl, политики, логове) е
   сверено през MCP и записано в коментара на миграцията.

   Пускане:  node tests/audit-log-prava-schema.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { ok, section, report } = H;

const ROOT = path.resolve(process.argv[2] || '.');
const UP_FILE = path.join(ROOT, 'audit-log-prava-schema.sql');
const DOWN_FILE = path.join(ROOT, 'audit-log-prava-schema-down.sql');
const T = 'public.audit_log';
const ROLES = ['anon', 'authenticated', 'mirror_reader', 'service_role', 'postgres'];
const ALL = ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger', 'maintain'];

const read = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';

/* Състоянието на живо преди миграцията (pg_class.relacl, 09.12.2026):
   anon=arwDxtm, authenticated=arwDxtm, mirror_reader=r,
   service_role=arwdDxtm, postgres=arwdDxtm. */
function start() {
  const st = {};
  ROLES.forEach(r => { st[r] = new Set(); });
  ['insert', 'select', 'update', 'truncate', 'references', 'trigger', 'maintain']
    .forEach(p => { st.anon.add(p); st.authenticated.add(p); });
  st.mirror_reader.add('select');
  ALL.forEach(p => { st.service_role.add(p); st.postgres.add(p); });
  return st;
}
const snap = st => ROLES.map(r => r + ':' + Array.from(st[r]).sort().join(',')).join(' ; ');
function statements(raw) {
  return raw.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/--.*$/, '').trim()).filter(Boolean)
    .join(' ').split(';').map(s => s.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean);
}
function run(st, stmts) {
  const bad = [];
  stmts.forEach(s => {
    const m = /^(grant|revoke) (.+?) on (?:table )?([a-z_.]+) (to|from) (.+)$/.exec(s);
    if (!m || m[3] !== T || (m[1] === 'grant') !== (m[4] === 'to')) { bad.push(s); return; }
    const roles = m[5].split(',').map(x => x.trim());
    if (roles.some(r => ROLES.indexOf(r) < 0)) { bad.push(s); return; }
    const privs = m[2] === 'all' || m[2] === 'all privileges' ? ALL.slice() : m[2].split(',').map(x => x.trim());
    if (privs.some(p => ALL.indexOf(p) < 0)) { bad.push(s); return; }
    roles.forEach(r => privs.forEach(p => { if (m[1] === 'grant') st[r].add(p); else st[r].delete(p); }));
  });
  return bad;
}

/* Четене (или запис, който иска SELECT) към audit_log от браузъра. */
const READ_CALL = /\b(sbGet|sbPostReturn|sbPatch|sbDelete|kasaUpsert)\(\s*['"]audit_log['"]/;
const URL_RE = /\/rest\/v1\/audit_log|API\s*\+\s*['"]\/audit_log/;
function browserOffenders(files) {
  const out = [];
  Object.keys(files).forEach(f => {
    const src = files[f];
    if (READ_CALL.test(src)) out.push(f + ': четене / sb* (не sbPost) към audit_log');
    if (URL_RE.test(src)) out.push(f + ': URL към audit_log');
  });
  const sh = files['shared.js'] || '';
  const hm = /var H=\{[^}]*\}/.exec(sh);
  if (!hm || !/'Prefer':'return=minimal'/.test(hm[0])) out.push('shared.js: H без Prefer: return=minimal');
  const sp = /function sbPost\(t,b\)\{[\s\S]*?\n\}/.exec(sh);
  if (!sp || !/headers:H\b/.test(sp[0])) out.push('shared.js: sbPost не праща H');
  return out;
}

function check(upRaw, downRaw, files) {
  const fails = [];
  const up = statements(upRaw), down = statements(downRaw);
  if (!up.length) fails.push('миграцията е празна');
  if (!down.length) fails.push('rollback-ът е празен');
  if (up.some(s => /^(create|alter|drop|disable|delete|truncate|update|insert)\b/.test(s))) fails.push('разрушителна/структурна команда в миграцията');
  if (up.some(s => /^grant\b/.test(s))) fails.push('grant в миграцията');
  if (up.concat(down).some(s => /mirror_reader|service_role|policy|audit_log_id_seq/.test(s))) fails.push('mirror_reader/service_role/политика/секвенция са споменати');
  const st = start();
  const badUp = run(st, up);
  if (badUp.length) fails.push('неразпознати в миграцията: ' + badUp.join(' || '));
  ['anon', 'authenticated'].forEach(r => {
    const left = Array.from(st[r]).sort().join(',');
    if (left !== 'insert') fails.push(r + ': след миграцията ' + (left || 'нищо') + ' (очаква се само insert)');
  });
  const s0 = start();
  ['mirror_reader', 'service_role', 'postgres'].forEach(r => {
    if (Array.from(st[r]).sort().join(',') !== Array.from(s0[r]).sort().join(',')) fails.push(r + ': правата са пипнати');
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
ok('audit-log-prava-schema.sql съществува', !!UP);
ok('audit-log-prava-schema-down.sql съществува', !!DOWN);
ok('прегледани са .js файловете на портала (поне 30)', Object.keys(FILES).length >= 30, Object.keys(FILES).length);
ok('shared.js и stock-differences.js са сред тях', !!FILES['shared.js'] && !!FILES['stock-differences.js']);
const fails = check(UP, DOWN, FILES);
ok('чисто: anon/authenticated — само insert, останалите непокътнати, rollback = отпреди, браузърът не чете', fails.length === 0, fails.join(' | '));
const after = start(); run(after, statements(UP));
ok('anon: insert остава', after.anon.has('insert') && after.anon.size === 1, snap(after));
ok('authenticated: insert остава', after.authenticated.has('insert') && after.authenticated.size === 1, snap(after));
ok('mirror_reader след миграцията: SELECT остава', after.mirror_reader.has('select'));
/* Известното място на запис от браузъра — живо, иначе „браузърът пише“ е неверно.
   diff_report_moved (смяна на посоката) от Р3б (18.12.2026) пише razliki-api
   със service ключа, не браузърът. */
ok("shared.js: logAudit пише със sbPost('audit_log')", /sbPost\('audit_log',payload\)/.test(FILES['shared.js']));
ok("stock-differences.js: diff_report_moved вече НЕ се пише от браузъра", !/event:'diff_report_moved'/.test(FILES['stock-differences.js']));
ok("razliki-api: diff_report_moved се пише от handler.ts", /event: "diff_report_moved"/.test(read(path.join(ROOT, 'supabase/functions/razliki-api/handler.ts'))));

section('4. Едж функциите, които пипат audit_log — със service ключа');
const FN_DIR = path.join(ROOT, 'supabase', 'functions');
const fnHits = [];
fs.readdirSync(FN_DIR).forEach(d => {
  const dir = path.join(FN_DIR, d);
  if (!fs.statSync(dir).isDirectory()) return;
  const src = fs.readdirSync(dir).filter(f => /\.ts$/.test(f) && !/test/.test(f)).map(f => read(path.join(dir, f))).join('\n');
  if (/from\(\s*["']audit_log["']\s*\)/.test(src)) fnHits.push([d, src]);
});
ok('намерени са поне 4 функции с audit_log', fnHits.length >= 4, fnHits.map(x => x[0]).join(','));
fnHits.forEach(([d, src]) => {
  ok(d + ': createClient със SUPABASE_SERVICE_ROLE_KEY, без ANON_KEY', /SUPABASE_SERVICE_ROLE_KEY/.test(src) && !/SUPABASE_ANON_KEY/.test(src));
});

section('5. Мутации — всяка трябва да падне');
const swap = (s, a, b) => { if (s.indexOf(a) < 0) throw new Error('мутацията не намира: ' + a); return s.replace(a, b); };
const MUT = [
  ['без maintain (остава m)', () => check(swap(UP, 'trigger, maintain on', 'trigger on'), DOWN, FILES)],
  ['без truncate', () => check(swap(UP, 'delete, truncate,', 'delete,'), DOWN, FILES)],
  ['revoke само от anon (authenticated остава)', () => check(swap(UP, 'from anon, authenticated;', 'from anon;'), DOWN, FILES)],
  ['revoke all (и insert — входът спира)', () => check(swap(UP, 'select, update, delete, truncate, references, trigger, maintain', 'all'), DOWN, FILES)],
  ['revoke и от mirror_reader', () => check(swap(UP, 'from anon, authenticated;', 'from anon, authenticated, mirror_reader;'), DOWN, FILES)],
  ['rollback без maintain', () => check(UP, swap(DOWN, 'trigger, maintain on', 'trigger on'), FILES)],
  ['rollback връща и delete', () => check(UP, swap(DOWN, 'grant select, update,', 'grant select, update, delete,'), FILES)],
  ['браузър: sbGet(audit_log) в admin.js', () => check(UP, DOWN, Object.assign({}, FILES, { 'admin.js': FILES['admin.js'] + "\nsbGet('audit_log','select=*');" }))],
  ['браузър: sbPostReturn(audit_log) в stock-differences.js', () => check(UP, DOWN, Object.assign({}, FILES, { 'stock-differences.js': FILES['stock-differences.js'] + "\nsbPostReturn('audit_log',{});" }))],
  ['браузър: H с return=representation', () => check(UP, DOWN, Object.assign({}, FILES, { 'shared.js': swap(FILES['shared.js'], "'Prefer':'return=minimal'};", "'Prefer':'return=representation'};") }))],
];
MUT.forEach(([name, fn]) => {
  let r; try { r = fn(); } catch (e) { ok('мутация „' + name + '“ се прилага', false, e.message); return; }
  ok('мутация „' + name + '“ пада', r.length > 0);
});

report();
