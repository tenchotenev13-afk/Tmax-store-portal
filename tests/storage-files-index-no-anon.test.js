/* storage_files_index — anon и authenticated не четат изгледа (Д4а-1, 24.12.2026).

   Чете storage-files-index-no-anon-schema.sql и кода на портала:
     а) активният SQL е точно един оператор: revoke select върху
        public.storage_files_index от anon И authenticated;
     б) mirror_reader и service_role не са в revoke-а (огледалото чете с
        mirror_reader);
     в) без alter view / owner to / security_invoker;
     г) rollback-ът (коментиран) връща select на същите две роли;
     д) в *.js в корена, index.html и supabase/functions/** няма
        „storage_files_index“ — порталът не зависи от изгледа.

   ГРАНИЦИ: не вижда правата в базата (проверките са в SQL файла); име на
   изгледа, сглобено от части в кода, не се хваща.

   Мутационна проверка (24.12.2026), всеки мутант — промяна във файла и пуск
   на този тест; базата преди и след кръга: exit 0.
     - махнат authenticated от revoke-а                 — СЪБОРЕН
     - добавен mirror_reader в revoke-а                 — СЪБОРЕН
     - добавен fetch към storage_files_index в docs.js  — СЪБОРЕН

   Пускане:  node tests/storage-files-index-no-anon.test.js .
*/
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { section, report } = H;
const ok = (cond, name) => H.ok(name, cond);  // harness: ok(name, cond)

const ROOT = path.resolve(process.argv[2] || '.');
const VIEW = 'public.storage_files_index';
const ROLES = 'anon, authenticated';

const raw = fs.readFileSync(path.join(ROOT, 'storage-files-index-no-anon-schema.sql'), 'utf8').replace(/\r\n/g, '\n');
const lines = raw.split('\n');
const active = lines.map(l => l.replace(/--.*$/, '')).join('\n');
const comments = lines.filter(l => /^\s*--/.test(l)).map(l => l.replace(/^\s*--\s?/, '')).join('\n');

const act = active.split(';').map(s => s.replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean);
const list = s => s.split(',').map(x => x.trim()).sort().join(', ');
const m = (act[0] || '').match(/^revoke (.+?) on (?:table )?([\w.]+) from (.+)$/) || [];

section('а) revoke-ът');
ok(act.length === 1, 'точно един активен оператор (' + act.length + ')');
ok(m[1] === 'select', 'правото е само select (' + m[1] + ')');
ok(m[2] === VIEW, 'обектът е ' + VIEW + ' (' + m[2] + ')');
ok(list(m[3] || '') === ROLES, 'ролите са точно anon и authenticated (' + m[3] + ')');

section('б) ролите, които остават');
ok(!!m[3] && !/mirror_reader/.test(active), 'mirror_reader не е в revoke-а');
ok(!!m[3] && !/service_role/.test(active), 'service_role не е в revoke-а');

section('в) изгледът не се променя');
ok(!/alter\s+view/i.test(active), 'без alter view');
ok(!/owner\s+to/i.test(active), 'без owner to');
ok(!/security_invoker/i.test(active), 'без security_invoker');

section('г) rollback');
const rb = Array.from(comments.replace(/\s+/g, ' ').toLowerCase()
  .matchAll(/\bgrant ([a-z, ]+?) on (?:table )?([\w.]+) to ([a-z_, ]+);/g));
ok(rb.length === 1, 'един коментиран grant (' + rb.length + ')');
const g = rb[0] || [];
ok(g[1] === 'select' && g[2] === VIEW, 'връща select върху ' + VIEW);
ok(list(g[3] || '') === ROLES, 'за anon и authenticated (' + g[3] + ')');

section('д) порталът не чете изгледа');
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((out, e) => {
    if (e.name === 'node_modules') return out;
    const p = path.join(dir, e.name);
    return out.concat(e.isDirectory() ? walk(p) : [p]);
  }, []);
}
const rootJs = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)).map(f => path.join(ROOT, f));
const fnFiles = walk(path.join(ROOT, 'supabase', 'functions'));
ok(rootJs.length >= 30, 'намерени са скриптовете в корена (' + rootJs.length + ')');
ok(fnFiles.length > 0, 'намерени са файловете на едж функциите (' + fnFiles.length + ')');
const hits = rootJs.concat(path.join(ROOT, 'index.html'), fnFiles)
  .filter(f => /storage_files_index/i.test(fs.readFileSync(f, 'utf8')))
  .map(f => path.relative(ROOT, f));
ok(hits.length === 0, 'няма storage_files_index в кода' + (hits.length ? ' — ' + hits.join(', ') : ''));

report();
