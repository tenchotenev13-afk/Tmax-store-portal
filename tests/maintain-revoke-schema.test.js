/* maintain-revoke-schema.sql — MAINTAIN за anon / authenticated по всички
   обекти в public + default privileges за postgres (09.12.2026, сесия
   maintain-revoke; етап „М“ от claude/spravochnici-razliki-dizajn.md).

   1. Миграцията: след нея 0 обекта с MAINTAIN за anon / authenticated от
      описа на 09.12 (83 — 82 таблици + изгледът storage_files_index), и
      default privileges за postgres без MAINTAIN. Само revoke maintain —
      никакво друго право, никоя друга роля; без create / drop / политика;
      без supabase_admin (postgres не може — 42501, граница).
   2. Rollback-ът връща MAINTAIN ТОЧНО на същите 83 (поименно, не „всички“) и
      записа за postgres.
   3. Браузърът, едж функциите и tools/ не викат VACUUM / ANALYZE /
      REINDEX / CLUSTER / LOCK TABLE / REFRESH MATERIALIZED VIEW.
   4. Мутации — всяка трябва да падне.

   ГРАНИЦИ: не вижда базата. Описът е сверен през MCP (has_table_privilege
   + relacl + pg_default_acl, 09.12.2026) и е закован тук като fixture.

   Пускане:  node tests/maintain-revoke-schema.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { ok, section, report } = H;

const ROOT = path.resolve(process.argv[2] || '.');
const UP_FILE = path.join(ROOT, 'maintain-revoke-schema.sql');
const DOWN_FILE = path.join(ROOT, 'maintain-revoke-schema-down.sql');
const read = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';

/* Описът на живо (09.12.2026): обектите в public, на които anon И
   authenticated имат MAINTAIN (всички — owner и grantor postgres).
   Останалите 43 от 126 нямат. */
const INVENTORY = [
  'app_settings', 'backup_log', 'backup_snapshots', 'bulletin_promotions',
  'bulletin_tasks', 'bulletins', 'bus_routes', 'client_orders', 'companies',
  'completions', 'contact_topics', 'contacts', 'differences_reports',
  'documents', 'goods_transit', 'kasa_glavna', 'kasa_reports', 'kasa_storno',
  'kasa_zoborot', 'loading_list_items', 'loading_list_photos',
  'loading_list_products', 'loading_lists', 'minus_movements',
  'minus_plants', 'minus_reasons', 'minus_uom_thresholds', 'minus_uploads',
  'order_restrictions', 'pallet_pickup_lines', 'pallet_pickups',
  'picking_batches', 'picking_lines', 'picking_pallet_items',
  'picking_pallets', 'picking_shipments', 'problem_article_done',
  'problem_articles', 'product_catalog', 'recipients',
  'recurring_task_periods', 'recurring_task_skips',
  'recurring_task_versions', 'recurring_tasks', 'report_snapshots',
  'revaluation_campaigns', 'revaluation_codes', 'revaluation_items',
  'revaluation_submissions', 'revaluation_units', 'revision_schedule',
  'route_templates', 'stock_diff_swaps', 'stock_differences',
  'stock_returns', 'storage_files_index', 'stores', 'storno_note_replies',
  'storno_notes', 'subtask_completions', 'supply_entries', 'supply_no_need',
  'supply_store_notes', 'supply_template_items', 'supply_templates',
  'task_completions', 'task_subtasks', 'transfer_cargo',
  'transfer_cargo_events', 'transfers', 'transport_orders',
  'transport_pallets', 'warranty_brands', 'warranty_entries',
  'warranty_service_locations', 'warranty_subcategories',
  'warranty_templates', 'weekly_checklist', 'weekly_checklist_freezes',
  'weekly_checklist_metrics', 'weekly_checklist_responses',
  'weekly_checklist_sends', 'weekly_checklist_snapshots'
];
const ROLES = ['anon', 'authenticated'];
const DEF = '<default postgres>';

function start() {
  const st = {};
  INVENTORY.concat([DEF]).forEach(o => { st[o] = new Set(ROLES); });
  return st;
}
const snap = st => Object.keys(st).sort().map(o => o + ':' + Array.from(st[o]).sort().join(',')).join(' ; ');
function statements(raw) {
  return raw.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/--.*$/, '').trim()).filter(Boolean)
    .join(' ').split(';').map(s => s.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean);
}
function run(st, stmts, verb) {
  const bad = [];
  const dir = verb === 'grant' ? 'to' : 'from';
  stmts.forEach(s => {
    let obj, roles;
    let m = /^(grant|revoke) maintain on (?:table )?public\.([a-z0-9_]+) (to|from) (.+)$/.exec(s);
    if (m && m[1] === verb && m[3] === dir) { obj = m[2]; roles = m[4]; }
    else {
      m = /^alter default privileges for role postgres in schema public (grant|revoke) maintain on tables (to|from) (.+)$/.exec(s);
      if (m && m[1] === verb && m[2] === dir) { obj = DEF; roles = m[3]; }
    }
    if (!obj) { bad.push(s); return; }
    if (!st[obj]) { bad.push('непознат обект: ' + s); return; }
    roles = roles.split(',').map(x => x.trim());
    if (roles.some(r => ROLES.indexOf(r) < 0)) { bad.push('роля извън anon/authenticated: ' + s); return; }
    roles.forEach(r => { if (verb === 'grant') st[obj].add(r); else st[obj].delete(r); });
  });
  return bad;
}

/* Командите за поддръжка като SQL текст в код (не думата в коментар на
   български). ANALYZE — само като начало на низ, иначе хваща „analyze“ в
   имена на функции. */
const CMD = /\b(vacuum\s+(?:full\s+|analyze\s+|verbose\s+)*[a-z_"(]|reindex\s+(?:table|index|schema|database)|cluster\s+(?:verbose\s+)?public\.|lock\s+(?:table\s+)?public\.|lock\s+table\s|refresh\s+materialized\s+view)|['"`]\s*analyze\s/i;
function codeOffenders(files) {
  return Object.keys(files).filter(f => CMD.test(files[f])).map(f => f + ': команда за поддръжка');
}

function check(upRaw, downRaw, files) {
  const fails = [];
  const up = statements(upRaw), down = statements(downRaw);
  if (!up.length) fails.push('миграцията е празна');
  if (!down.length) fails.push('rollback-ът е празен');
  if (up.concat(down).some(s => /mirror_reader|service_role|supabase_admin|policy/.test(s))) fails.push('mirror_reader / service_role / supabase_admin / политика са споменати');
  const st = start();
  const badUp = run(st, up, 'revoke');
  if (badUp.length) fails.push('неразпознати в миграцията: ' + badUp.join(' || '));
  const left = Object.keys(st).filter(o => st[o].size);
  if (left.length) fails.push('след миграцията с MAINTAIN: ' + left.map(o => o + '(' + Array.from(st[o]).join(',') + ')').join(', '));
  const badDown = run(st, down, 'grant');
  if (badDown.length) fails.push('неразпознати в rollback-а: ' + badDown.join(' || '));
  if (snap(st) !== snap(start())) fails.push('rollback ≠ описа отпреди');
  const dupDown = down.filter((s, i) => down.indexOf(s) !== i);
  if (dupDown.length) fails.push('повторени в rollback-а: ' + dupDown.join(' || '));
  codeOffenders(files).forEach(o => fails.push('код — ' + o));
  return fails;
}

const UP = read(UP_FILE), DOWN = read(DOWN_FILE);
const FILES = {};
fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)).forEach(f => { FILES[f] = read(path.join(ROOT, f)); });
const FN_DIR = path.join(ROOT, 'supabase', 'functions');
fs.readdirSync(FN_DIR).forEach(d => {
  const dir = path.join(FN_DIR, d);
  if (!fs.statSync(dir).isDirectory()) return;
  fs.readdirSync(dir).filter(f => /\.ts$/.test(f)).forEach(f => { FILES['fn/' + d + '/' + f] = read(path.join(dir, f)); });
});
(function walk(dir, rel) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).forEach(f => {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) { if (f !== 'node_modules') walk(p, rel + f + '/'); }
    else if (/\.(js|ps1|ts)$/.test(f)) FILES[rel + f] = read(p);
  });
})(path.join(ROOT, 'tools'), 'tools/');

section('1–3. Миграция, rollback, код');
ok('maintain-revoke-schema.sql съществува', !!UP);
ok('maintain-revoke-schema-down.sql съществува', !!DOWN);
ok('описът: 83 различни обекта', INVENTORY.length === 83 && new Set(INVENTORY).size === 83, INVENTORY.length);
const nRoot = Object.keys(FILES).filter(f => !/\//.test(f)).length;
const nFn = new Set(Object.keys(FILES).filter(f => /^fn\//.test(f)).map(f => f.split('/')[1])).size;
ok('прегледани са .js на портала (≥30), едж функциите (≥10) и tools/',
  nRoot >= 30 && nFn >= 10 && Object.keys(FILES).some(f => /^tools\//.test(f)), nRoot + ' / ' + nFn);
const fails = check(UP, DOWN, FILES);
ok('чисто: 0 с MAINTAIN след миграцията, default postgres без него, rollback = описа, кодът не вика поддръжка', fails.length === 0, fails.join(' | '));
ok('миграцията: точно 84 команди (83 revoke + alter default)', statements(UP).length === 84, statements(UP).length);
ok('rollback-ът: точно 84 команди (83 grant + alter default)', statements(DOWN).length === 84, statements(DOWN).length);
ok('миграцията не пипа default privileges за supabase_admin (граница, 42501)', !/for role supabase_admin/.test(statements(UP).join(';')));
ok('границата за supabase_admin е записана в коментара', /supabase_admin[\s\S]*42501/.test(UP));

section('4. Мутации — всяка трябва да падне');
const swap = (s, a, b) => { if (s.indexOf(a) < 0) throw new Error('мутацията не намира: ' + a); return s.replace(a, b); };
const UPN = UP.replace(/\r\n/g, '\n'), DOWNN = DOWN.replace(/\r\n/g, '\n');
const MUT = [
  ['миграцията пропуска един обект (stores)', () => check(swap(UPN, 'revoke maintain on public.stores from anon, authenticated;\n', ''), DOWN, FILES)],
  ['миграцията без alter default privileges', () => check(swap(UPN, 'alter default privileges for role postgres in schema public\n  revoke maintain on tables from anon, authenticated;', ''), DOWN, FILES)],
  ['revoke само от anon (authenticated остава)', () => check(swap(UPN, 'public.transfers from anon, authenticated;', 'public.transfers from anon;'), DOWN, FILES)],
  ['revoke all вместо maintain', () => check(swap(UPN, 'revoke maintain on public.app_settings', 'revoke all on public.app_settings'), DOWN, FILES)],
  ['revoke и от mirror_reader', () => check(swap(UPN, 'public.contacts from anon, authenticated;', 'public.contacts from anon, authenticated, mirror_reader;'), DOWN, FILES)],
  ['rollback пропуска един обект (storage_files_index)', () => check(UP, swap(DOWNN, 'grant maintain on public.storage_files_index to anon, authenticated;\n', ''), FILES)],
  ['rollback дава и на обект извън описа (users)', () => check(UP, DOWN + '\ngrant maintain on public.users to anon, authenticated;', FILES)],
  ['rollback без alter default privileges', () => check(UP, swap(DOWNN, 'alter default privileges for role postgres in schema public\n  grant maintain on tables to anon, authenticated;', ''), FILES)],
  ['браузър: VACUUM в admin.js', () => check(UP, DOWN, Object.assign({}, FILES, { 'admin.js': FILES['admin.js'] + "\nvar q='vacuum stores';" }))],
  ['едж функция: lock table', () => check(UP, DOWN, Object.assign({}, FILES, { 'fn/x/index.ts': 'await sql`lock table public.stores`;' }))],
];
MUT.forEach(([name, fn]) => {
  let r; try { r = fn(); } catch (e) { ok('мутация „' + name + '“ се прилага', false, e.message); return; }
  ok('мутация „' + name + '“ пада', r.length > 0);
});

report();
