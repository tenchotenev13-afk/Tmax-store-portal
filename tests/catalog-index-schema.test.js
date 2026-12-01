/* catalog-index-schema.sql — индекси за product_catalog (сесия catalog-index,
   01.12.2026; точка claude/open/28-11-product-catalog-500.md).

   1. Активният SQL е ТОЧНО 4 команди: pg_trgm в схема extensions + трите
      индекса (дата desc частичен; GIN trigram за sap_code и product_name с
      extensions.gin_trgm_ops).
   2. Нищо друго: без grant / revoke / policy / RLS / alter table / drop /
      данни; без разширение в public; без concurrently (apply_migration е
      транзакция — там гърми).
   3. Rollback-ът (коментар) е пълен: drop на трите индекса + drop extension
      pg_trgm, без cascade.
   4. Мутации — всяка трябва да падне.
   5. Тестът е в TESTS на tests/run-all.js.

   ГРАНИЦИ: не вижда базата. Дали индексите се ползват, се вижда само от
   EXPLAIN след прилагане (в доклада на сесията).

   Пускане:  node tests/catalog-index-schema.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { section, report } = H;

const ROOT = path.resolve(process.argv[2] || '.');
const FILE = path.join(ROOT, 'catalog-index-schema.sql');

const WANT = [
  'create extension if not exists pg_trgm with schema extensions',
  'create index if not exists product_catalog_sale_price_uploaded_at_idx on public.product_catalog (sale_price_uploaded_at desc) where sale_price_uploaded_at is not null',
  'create index if not exists product_catalog_sap_code_trgm_idx on public.product_catalog using gin (sap_code extensions.gin_trgm_ops)',
  'create index if not exists product_catalog_product_name_trgm_idx on public.product_catalog using gin (product_name extensions.gin_trgm_ops)',
];
const WANT_RB = [
  'drop index if exists public.product_catalog_product_name_trgm_idx',
  'drop index if exists public.product_catalog_sap_code_trgm_idx',
  'drop index if exists public.product_catalog_sale_price_uploaded_at_idx',
  'drop extension if exists pg_trgm',
];

function parse(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const active = lines.filter(l => !/^\s*--/.test(l)).map(l => l.replace(/--.*$/, '')).join('\n').toLowerCase();
  const stmts = active.split(';').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const rbStart = lines.findIndex(l => /^--\s*ROLLBACK/.test(l));
  const rb = rbStart < 0 ? [] : lines.slice(rbStart + 1)
    .filter(l => /^--\s*(drop|create|alter|grant|revoke|delete|truncate|insert|update)\b/i.test(l))
    .map(l => l.replace(/^--\s*/, '').toLowerCase().replace(/\s+/g, ' ').replace(/;\s*$/, '').trim());
  return { stmts, rb };
}

/* Връща списък с провалени проверки (празен = чисто). */
function check(raw) {
  const f = [];
  const { stmts, rb } = parse(raw);
  WANT.forEach(w => { if (stmts.indexOf(w) < 0) f.push('липсва: ' + w.slice(0, 70)); });
  if (stmts.length !== WANT.length) f.push('команди: ' + stmts.length + ' (очаква ' + WANT.length + ')');
  stmts.forEach(s => {
    if (WANT.indexOf(s) < 0) f.push('чужда команда: ' + s.slice(0, 70));
    if (/\b(grant|revoke|policy|row level security|alter table|drop|concurrently|insert|update|delete|truncate)\b/.test(s))
      f.push('забранено: ' + s.slice(0, 70));
    if (/create extension/.test(s) && !/with schema extensions$/.test(s)) f.push('разширение не е в extensions');
    if (/gin_trgm_ops/.test(s) && !/extensions\.gin_trgm_ops/.test(s)) f.push('операторен клас без схема');
  });
  WANT_RB.forEach(w => { if (rb.indexOf(w) < 0) f.push('rollback липсва: ' + w); });
  if (rb.length !== WANT_RB.length) f.push('rollback редове: ' + rb.length + ' (очаква ' + WANT_RB.length + ')');
  if (rb.some(l => /\bcascade\b/.test(l))) f.push('rollback с cascade');
  // разширението се маха последно — след индексите, които го ползват
  if (rb.indexOf('drop extension if exists pg_trgm') !== rb.length - 1) f.push('drop extension не е последен');
  return f;
}

const raw = fs.readFileSync(FILE, 'utf8');

section('Файлът');
const fails = check(raw);
H.ok('pg_trgm в extensions + трите индекса, нищо друго, rollback пълен', fails.length === 0, fails.join(' | '));
const { stmts } = parse(raw);
H.ok('разширението е преди индексите', stmts[0] === WANT[0]);
H.ok('индексът за датата е частичен (where not null) и desc', /sale_price_uploaded_at desc\) where sale_price_uploaded_at is not null$/.test(stmts[1] || ''));

section('Мутации — всяка трябва да падне');
const MUT = [
  ['разширение в public', r => r.replace(/with schema extensions;/, 'with schema public;')],
  ['без схема на операторния клас', r => r.replace(/\(sap_code extensions\.gin_trgm_ops\)/, '(sap_code gin_trgm_ops)')],
  ['без trigram за product_name', r => r.replace(/^create index if not exists product_catalog_product_name_trgm_idx\n.*\n/m, '')],
  ['индексът за датата без where', r => r.replace(/\n  where sale_price_uploaded_at is not null;/, ';')],
  ['добавен grant', r => r.replace(/^(create extension .*)$/m, '$1\ngrant select on public.product_catalog to anon;')],
  ['concurrently', r => r.replace(/create index if not exists product_catalog_sap_code_trgm_idx/, 'create index concurrently if not exists product_catalog_sap_code_trgm_idx')],
  ['rollback без drop на индекса за датата', r => r.replace(/^-- drop index if exists public\.product_catalog_sale_price_uploaded_at_idx;\n/m, '')],
  ['rollback с cascade', r => r.replace(/^-- drop extension if exists pg_trgm;/m, '-- drop extension if exists pg_trgm cascade;')],
  ['rollback: разширението преди индексите', r => r.replace(/^(-- drop extension if exists pg_trgm;\n)/m, '').replace(/^(-- ROLLBACK\n)/m, '$1-- drop extension if exists pg_trgm;\n')],
];
MUT.forEach(([name, fn]) => {
  const m = fn(raw.replace(/\r\n/g, '\n'));
  H.ok('мутантът е различен от оригинала: ' + name, m !== raw.replace(/\r\n/g, '\n'));
  H.ok('мутантът пада: ' + name, check(m).length > 0);
});

section('Регистрация');
const runAll = fs.readFileSync(path.join(ROOT, 'tests', 'run-all.js'), 'utf8');
H.ok("'catalog-index-schema.test.js' е в TESTS", /'catalog-index-schema\.test\.js'/.test(runAll));

report();
