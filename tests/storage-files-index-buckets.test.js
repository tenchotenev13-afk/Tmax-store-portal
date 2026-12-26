/* storage_files_index — изричен списък хранилища; grafik-docs (болнични,
   отпуски) не влиза в него никога (молба на Живко, 26.12.2026).

   Чете SQL файловете в корена и в supabase/migrations, без базата:
     1. има поне една дефиниция на изгледа;
     2. ВСЯКА дефиниция филтрира с bucket_id in (...) — точно четирите
        хранилища, без or / union;
     3. grafik-docs го няма в никоя дефиниция.
   Ново хранилище в огледалото = съзнателна промяна и на BUCKETS тук.

   ГРАНИЦИ: не вижда живата база — изглед, сменен направо там, не се хваща.
   Мутациите са в самия тест, секция 2.

   Пускане:  node tests/storage-files-index-buckets.test.js .
*/
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { section, report } = H;
const ok = (cond, name) => H.ok(name, cond);  // harness: ok(name, cond)

const ROOT = path.resolve(process.argv[2] || '.');
const BUCKETS = ['bulletin-files', 'contacts', 'docs', 'kasa-docs'];

function definitions(sql) {
  return sql.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '')
    .split(';').map(s => s.replace(/\s+/g, ' ').trim())
    .filter(s => /\bview (if not exists )?("?public"?\.)?"?storage_files_index"? .*\bas\b/i.test(s) && /\bcreate\b/i.test(s));
}
function problems(def) {
  const errs = [];
  if (/grafik-docs/i.test(def)) errs.push('grafik-docs е в изгледа');
  const where = def.match(/ where bucket_id in \(([^)]*)\)$/i);
  if (!where) errs.push('няма само bucket_id in (...) накрая');
  else {
    const got = where[1].split(',').map(x => x.trim().replace(/^'|'$/g, '')).sort();
    if (JSON.stringify(got) !== JSON.stringify(BUCKETS)) errs.push('хранилищата са ' + got.join(', '));
  }
  if (/\bunion\b/i.test(def)) errs.push('union');
  return errs;
}

section('1. дефинициите в репото');
const MIG = path.join(ROOT, 'supabase', 'migrations');
const files = [ROOT, MIG].reduce((a, d) =>
  a.concat(fs.readdirSync(d).filter(f => /\.sql$/.test(f)).map(f => path.join(d, f))), []);
const found = [];
files.forEach(f => definitions(fs.readFileSync(f, 'utf8')).forEach(def => found.push({ f: path.relative(ROOT, f), def })));
ok(found.length >= 1, 'има дефиниция на изгледа (' + found.length + ')');
found.forEach(x => {
  const errs = problems(x.def);
  ok(errs.length === 0, x.f + ' — точно ' + BUCKETS.join(', ') + (errs.length ? ' — ' + errs.join('; ') : ''));
});

section('2. мутации');
const good = 'create or replace view public.storage_files_index as\nselect bucket_id, name from storage.objects\n' +
  "where bucket_id in ('kasa-docs','bulletin-files','docs','contacts');";
const bad = sql => { const d = definitions(sql); return d.length === 1 && problems(d[0]).length > 0; };
ok(definitions(good).length === 1 && !bad(good), 'чистата дефиниция минава');
ok(bad(good.replace("'contacts'", "'contacts','grafik-docs'")), 'добавен grafik-docs — хваща се');
ok(bad(good.replace("'contacts'", "'contacts','nov-bucket'")), 'друго ново хранилище — хваща се');
ok(bad(good.replace(/\nwhere[^;]*/, '')), 'без филтър (всички хранилища) — хваща се');
ok(bad(good.replace(');', ") or bucket_id = 'grafik-docs';")), 'or bucket_id = grafik-docs — хваща се');
ok(bad(good.replace(');', ") or bucket_id like 'grafik%';")), 'or с like — хваща се');

report();
