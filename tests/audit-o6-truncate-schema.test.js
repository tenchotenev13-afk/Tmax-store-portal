/* Одит О6 — TRUNCATE / REFERENCES / TRIGGER отнети от anon и authenticated.

   Чете audit-o6-truncate-schema.sql и -down.sql и проверява:
     1. активният SQL на миграцията е ТОЧНО двете команди: revoke на трите
        права „on all tables in schema public“ от anon, authenticated и
        alter default privileges for role postgres … revoke същите три;
        нищо друго (без select/insert/update/delete/maintain, без grant,
        без политики/таблици);
     2. rollback-ът връща truncate+references+trigger ТОЧНО на 62-те таблици
        от хедъра и само references+trigger ТОЧНО на четирите, на двете роли;
        без „all tables“; default privileges — обратно трите;
     3. двата списъка в rollback-а не се застъпват.

   ГРАНИЦИ: не вижда базата — правата след миграцията се сверяват с
   has_table_privilege / information_schema (описано в лога).

   Пускане:  node tests/audit-o6-truncate-schema.test.js .
*/
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { section, report } = H;
const ok = (cond, name) => H.ok(name, cond);

const ROOT = path.resolve(process.argv[2] || '.');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const UP = read('audit-o6-truncate-schema.sql');
const DOWN = read('audit-o6-truncate-schema-down.sql');

const active = sql => sql.split('\n').filter(l => !/^\s*--/.test(l)).map(l => l.replace(/--.*$/, '')).join('\n');
const stmts = sql => active(sql).split(';').map(s => s.replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Списъкът от хедъра (сверка 16.12.2026)
const hdr = UP.split('\n').filter(l => /^\s*--/.test(l)).map(l => l.replace(/^\s*--\s?/, '')).join('\n');
const m62 = hdr.match(/TRUNCATE: 62 таблици[^\n]*\n([\s\S]*?)\n- REFERENCES/);
const T62 = m62 ? m62[1].split(/[,\s]+/).map(s => s.trim()).filter(Boolean).sort() : [];
const R4 = ['problem_article_done', 'problem_articles', 'weekly_checklist_freezes', 'weekly_checklist_snapshots'];

section('1. миграцията');
const up = stmts(UP);
ok(up.length === 2, 'точно две команди (' + up.length + ')');
ok(up[0] === 'revoke truncate, references, trigger on all tables in schema public from anon, authenticated',
  'revoke на трите права от anon, authenticated: ' + up[0]);
ok(up[1] === 'alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from anon, authenticated',
  'default privileges за postgres: ' + up[1]);
ok(!up.some(s => /\b(select|insert|update|delete|maintain|grant|policy|drop|create)\b/.test(s)),
  'нищо друго (select/insert/update/delete/maintain/grant/policy/drop/create)');

section('2. rollback-ът');
ok(T62.length === 62, 'хедърът изброява 62 таблици (' + T62.length + ')');
const down = stmts(DOWN);
ok(down.length === 3, 'три команди (' + down.length + ')');
ok(!/all tables/.test(active(DOWN).toLowerCase()), 'без „all tables“');
function grantList(s, privs) {
  const re = new RegExp('^grant ' + privs + ' on (.+) to anon, authenticated$');
  const m = (s || '').match(re);
  return m ? m[1].split(',').map(x => x.trim().replace(/^public\./, '')).sort() : null;
}
const g62 = grantList(down[0], 'truncate, references, trigger');
const g4 = grantList(down[1], 'references, trigger');
ok(g62 && same(g62, T62), 'truncate+references+trigger — точно 62-те от хедъра');
ok(g4 && same(g4, R4.slice().sort()), 'references+trigger — точно четирите');
ok(down[2] === 'alter default privileges for role postgres in schema public grant truncate, references, trigger on tables to anon, authenticated',
  'default privileges — обратно: ' + down[2]);

section('3. без застъпване');
ok(!R4.some(t => T62.indexOf(t) >= 0), 'четирите не са сред 62-те');

report();
