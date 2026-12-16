/* Разлики Р2 — двете rpc на razliki-api (сесия razliki-r2, 16.12.2026):
   razliki_line_receive (D6, D7: ред + бланка) и razliki_report_delete (D24:
   редове + бланка). Статична проверка на razliki-r2-schema.sql и rollback-а.
   Самото поведение (атомарност в паметта) — в handler-r2.test.ts; в базата —
   проверката след прилагане (отчетът на сесията).

   Какво заковава:
     1. двата записа на всяко действие са в ЕДНА plpgsql функция, без
        EXCEPTION блок (той би глътнал падналия втори запис и оставил първия —
        мутантът „rpc без транзакция“); без COMMIT;
     2. SECURITY DEFINER + set search_path = public, pg_temp;
     3. EXECUTE — revoke от public, anon, authenticated; grant само service_role;
     4. line_receive: бял списък на колоните; status винаги 'received'; ред, вече
        'received' → null; бланката се заключва (FOR UPDATE) преди реда;
        затварянето на бланката = sdReviewedPatch (reviewed + email_pending само
        извън interstore / wrong_receipt и без пратен имейл);
     5. report_delete: заключване на бланката, редовете ПРЕДИ бланката, връща
        бланката и редовете (адресите на файловете);
     6. rollback — drop на двете; repo.ts вика точно тези имена и параметри.

   Пускане:  node tests/razliki-r2-schema.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = process.argv[2] || path.join(__dirname, '..');
const SQL = fs.readFileSync(path.join(ROOT, 'razliki-r2-schema.sql'), 'utf8');
const DOWN = fs.readFileSync(path.join(ROOT, 'razliki-r2-schema-down.sql'), 'utf8');
const REPO = fs.readFileSync(path.join(ROOT, 'supabase/functions/razliki-api/repo.ts'), 'utf8');
const code = s => s.split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
const C = code(SQL);
function fn(name) {
  const i = C.indexOf('create or replace function public.' + name + '(');
  if (i < 0) return '';
  const j = C.indexOf('$$;', i);
  return C.slice(i, j + 3);
}
const RCV = fn('razliki_line_receive');
const DEL = fn('razliki_report_delete');

section('1. Една транзакция — без EXCEPTION, без COMMIT');
ok('двете функции са намерени', !!RCV && !!DEL);
[['razliki_line_receive', RCV], ['razliki_report_delete', DEL]].forEach(([n, b]) => {
  ok(n + ': language plpgsql', /language plpgsql/.test(b));
  ok(n + ': без EXCEPTION блок', !/\bexception\s+when\b/i.test(b));
  ok(n + ': без commit / rollback вътре', !/\b(commit|rollback)\s*;/i.test(b));
  ok(n + ': без dblink / отделна връзка', !/dblink|pg_background/i.test(b));
});
ok('line_receive: update на реда И update на бланката в същото тяло',
  /update public\.stock_differences t set[\s\S]*update public\.differences_reports d set/.test(RCV));
ok('report_delete: delete на редовете И на бланката в същото тяло',
  /delete from public\.stock_differences where report_id = p_report_id;[\s\S]*delete from public\.differences_reports where id = p_report_id;/.test(DEL));

section('2–3. DEFINER, search_path, EXECUTE');
[['razliki_line_receive(uuid, jsonb)', RCV], ['razliki_report_delete(uuid)', DEL]].forEach(([sig, b]) => {
  ok(sig + ': security definer', /security definer/.test(b));
  ok(sig + ': search_path = public, pg_temp', /set search_path = public, pg_temp/.test(b));
  ok(sig + ': revoke от public, anon, authenticated', new RegExp('revoke execute on function public\\.' + sig.replace(/[()]/g, '\\$&') + ' from public, anon, authenticated;').test(C));
  ok(sig + ': grant само на service_role', new RegExp('grant execute on function public\\.' + sig.replace(/[()]/g, '\\$&') + ' to service_role;').test(C));
});
ok('няма grant към anon / authenticated', !/grant[^;]*to[^;]*\b(anon|authenticated|public)\b/i.test(C));

section('4. razliki_line_receive');
const ALLOWED = (RCV.match(/k not in \(([\s\S]*?)\)\)/) || [])[1] || '';
const cols = ALLOWED.split(',').map(s => s.trim().replace(/'/g, '')).filter(Boolean).sort();
ok('бял списък на колоните = това, което пишат D6 / D7 (rules.js)', JSON.stringify(cols) === JSON.stringify(
  ['completed_at', 'completed_by', 'status', 'store_response', 'store_response_at', 'store_response_by', 'store_response_comment']), cols.join(','));
ok('status трябва да е received, иначе грешка 22023', /\(p_patch->>'status'\) is distinct from 'received' then\s*raise exception[^;]*errcode = '22023'/.test(RCV));
ok('пише винаги status = received', /status\s*= 'received',/.test(RCV));
ok('ред, който вече е received, не се пипа → null', /where t\.id = p_line_id and t\.status is distinct from 'received'/.test(RCV) && /if not found then\s*return null;/.test(RCV));
ok('бланката е заключена ПРЕДИ реда', RCV.indexOf('for update') > 0 && RCV.indexOf('for update') < RCV.indexOf('update public.stock_differences'));
ok('затваря само ако НЯМА неприключен ред', /not exists \(\s*select 1 from public\.stock_differences s\s*where s\.report_id = l\.report_id and s\.status is distinct from 'received'\)/.test(RCV));
ok('sdReviewedPatch: reviewed = true; email_pending само извън interstore / wrong_receipt и без email_sent_at',
  /reviewed = true,\s*email_pending = case when d\.direction is distinct from 'interstore'\s*and d\.direction is distinct from 'wrong_receipt'\s*and d\.email_sent_at is null\s*then true else d\.email_pending end/.test(RCV));
ok('store_* само ако ключът е подаден (D7 склад не пипа store_response)', (RCV.match(/case when p_patch \? 'store_response[a-z_]*'/g) || []).length === 4);

section('5. razliki_report_delete');
ok('бланката е заключена (for update) и липсваща → null', /select \* into r from public\.differences_reports where id = p_report_id for update;\s*if not found then\s*return null;/.test(DEL));
ok('редовете се четат за отговора ПРЕДИ триенето', DEL.indexOf('jsonb_agg') < DEL.indexOf('delete from public.stock_differences'));
ok('връща report и lines', /jsonb_build_object\('report', to_jsonb\(r\), 'lines', v_lines/.test(DEL));

section('6. Rollback и repo.ts');
ok('down: drop на двете функции', /drop function if exists public\.razliki_line_receive\(uuid, jsonb\);/.test(DOWN) && /drop function if exists public\.razliki_report_delete\(uuid\);/.test(DOWN));
ok('repo.ts вика razliki_line_receive с p_line_id, p_patch', /RECEIVE_RPC = "razliki_line_receive"/.test(REPO) && /db\.rpc\(RECEIVE_RPC, \{ p_line_id: id, p_patch: patch \}\)/.test(REPO));
ok('repo.ts вика razliki_report_delete с p_report_id', /DELETE_REPORT_RPC = "razliki_report_delete"/.test(REPO) && /db\.rpc\(DELETE_REPORT_RPC, \{ p_report_id: id \}\)/.test(REPO));
ok('огледалото: нито таблица, нито колона', !/create table|alter table|add column/i.test(C));

report();
