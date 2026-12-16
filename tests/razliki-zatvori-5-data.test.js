/* Разлики — еднократно затваряне на 5 междускладови бланки (сесия
   razliki-zatvori-5-blanki, решение на Тенчо 16.12.2026). Статична проверка на
   razliki-zatvori-5-data.sql; резултатът в базата — проверката след прилагане
   (отчетът на сесията).

   Какво заковава:
     1. изпълнимата част пипа ТОЧНО петте id (нито едно повече или по-малко) и
        само differences_reports (update) + audit_log (insert); без delete,
        без друга таблица;
     2. условието още важи: reviewed = false, има ред, няма ред != 'received';
     3. email_pending — същият израз като razliki_line_receive в
        razliki-r2-schema.sql (сравнява се текстът на израза);
     4. одит: 'diff_report_close', via 'data_fix_16_12', само от returning на
        update-а (не за всичките 5 безусловно);
     5. rollback в коментара: същите 5 id → reviewed = false, email_pending =
        false (предишните стойности), и триене на одита по via.

   Пускане:  node tests/razliki-zatvori-5-data.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = process.argv[2] || path.join(__dirname, '..');
const SQL = fs.readFileSync(path.join(ROOT, 'razliki-zatvori-5-data.sql'), 'utf8');
const R2 = fs.readFileSync(path.join(ROOT, 'razliki-r2-schema.sql'), 'utf8');
const lines = SQL.split(/\r?\n/);
const CODE = lines.filter(l => !/^\s*--/.test(l)).map(l => l.replace(/--.*$/, '')).join('\n');
const COMMENT = lines.filter(l => /^\s*--/.test(l)).map(l => l.replace(/^\s*--\s?/, '')).join('\n');

const IDS = [
  '8b7df0c6-3c85-4829-a9eb-d68312225d92',
  '6a4d129e-ca34-4d48-b7fb-79670830d810',
  'c511e601-106e-4fa7-90b5-88e2781382d4',
  '07265615-480c-4d78-af93-a24ca568499f',
  '650b4eab-386f-4e2f-964f-204b2957dc69'
];
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const norm = s => s.replace(/\s+/g, ' ').trim();

section('1. Точно петте id, само двете таблици');
const codeIds = CODE.match(UUID) || [];
ok('изпълнимата част има точно 5 uuid', codeIds.length === 5, String(codeIds.length));
ok('и това са точно петте от решението', IDS.every(id => codeIds.includes(id)) && new Set(codeIds).size === 5);
ok('един update — на differences_reports', (CODE.match(/\bupdate\s+public\.\w+/gi) || []).join() === 'update public.differences_reports');
ok('един insert — в audit_log', (CODE.match(/\binsert\s+into\s+public\.\w+/gi) || []).join() === 'insert into public.audit_log');
ok('без delete / truncate / alter / drop', !/\b(delete|truncate|alter|drop)\b/i.test(CODE));
ok('без begin/commit вътре (транзакцията е на миграцията)', !/\b(begin|commit|rollback)\s*;/i.test(CODE));
ok('update-ът е ограничен до кандидатите (where d.id = cand.id)', /from\s+cand\s+where\s+d\.id\s*=\s*cand\.id/i.test(CODE));

section('2. Условието още важи');
ok('reviewed = false', /d\.reviewed\s*=\s*false/i.test(CODE));
ok('има поне един ред', /\band\s+exists\s*\(\s*select\s+1\s+from\s+public\.stock_differences\s+s\s+where\s+s\.report_id\s*=\s*d\.id\s*\)/i.test(CODE));
ok('няма ред, различен от received',
  /not\s+exists\s*\(\s*select\s+1\s+from\s+public\.stock_differences\s+s\s+where\s+s\.report_id\s*=\s*d\.id\s+and\s+s\.status\s+is\s+distinct\s+from\s+'received'\s*\)/i.test(CODE));
ok('кандидатите се заключват (for update)', /for\s+update/i.test(CODE));

section('3. email_pending — изразът на razliki_line_receive');
const expr = s => { const m = s.match(/email_pending\s*=\s*(case[\s\S]*?end)/i); return m ? norm(m[1]) : null; };
const mine = expr(CODE), theirs = expr(R2.split(/\r?\n/).map(l => l.replace(/--.*$/, '')).join('\n'));
ok('изразът е намерен и в двата файла', !!mine && !!theirs);
ok('текстът съвпада дума по дума', mine === theirs, mine + ' ≠ ' + theirs);
ok('reviewed = true', /reviewed\s*=\s*true/i.test(CODE));

section('4. Одит — само за реално затворените');
ok("event 'diff_report_close'", /'diff_report_close'/.test(CODE));
ok("via 'data_fix_16_12'", /'via',\s*'data_fix_16_12'/.test(CODE));
ok('insert ... select ... from upd (returning)', /returning[\s\S]*insert\s+into\s+public\.audit_log[\s\S]*from\s+upd\s*;/i.test(CODE));
ok('предишната email_pending е в details', /'email_pending_before',\s*upd\.email_pending_before/.test(CODE));

section('5. Rollback в коментара');
const rb = COMMENT.slice(COMMENT.indexOf('ROLLBACK'));
ok('секция ROLLBACK има', COMMENT.indexOf('ROLLBACK') >= 0);
const rbUpd = (rb.match(/update differences_reports[\s\S]*?;/) || [''])[0];
const rbIds = rbUpd.match(UUID) || [];
ok('rollback update — точно същите 5 id', rbIds.length === 5 && IDS.every(id => rbIds.includes(id)));
ok('rollback: reviewed = false, email_pending = false', /set reviewed = false, email_pending = false/.test(rbUpd));
ok('rollback трие одита по via', /delete from audit_log where event = 'diff_report_close' and details->>'via' = 'data_fix_16_12';/.test(rb));
ok('предишните стойности са записани (таблицата преди)', IDS.every(id => new RegExp(id + '.*interstore.*false\\s+null').test(COMMENT)));

report();
