/* Разлики Р3а — двете rpc на razliki-api (сесия razliki-r3, 17.12.2026):
   razliki_line_route_close (D12: ред + бланка) и razliki_line_resolve (D13:
   ред + „За връщане“ + бланка). Статична проверка на razliki-r3a-schema.sql и
   rollback-а. Поведението (атомарност в паметта) — в handler-r3a.test.ts; в
   базата — проверката след прилагане (EXECUTE, prosecdef — отчетът).

   Какво заковава:
     1. всички записи на действието са в ЕДНА plpgsql функция, без EXCEPTION
        блок (би глътнал паднал запис и оставил първия), без COMMIT;
     2. SECURITY DEFINER + set search_path = public, pg_temp;
     3. EXECUTE — revoke от public, anon, authenticated; grant само service_role;
     4. route_close: бял списък, status винаги 'received', коментарът
        задължителен, вече приключен → null, бланката заключена преди реда,
        затварянето = sdReviewedPatch;
     5. resolve: бял списък на реда и на „За връщане“; p_return само при
        „Връщане“ и за същия ред; изпълнено връщане при смяна от „Връщане“ →
        {"blocked"} ПРЕДИ записа; „Връщане“ → insert, ако няма ред по
        diff_line_id; друг тип → delete само source 'diff' и невзети; бланката
        — когато всички редове имат тип;
     6. rollback — drop на двете; repo.ts вика точно тези имена и параметри.

   Пускане:  node tests/razliki-r3a-schema.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = process.argv[2] || path.join(__dirname, '..');
const SQL = fs.readFileSync(path.join(ROOT, 'razliki-r3a-schema.sql'), 'utf8');
const DOWN = fs.readFileSync(path.join(ROOT, 'razliki-r3a-schema-down.sql'), 'utf8');
const REPO = fs.readFileSync(path.join(ROOT, 'supabase/functions/razliki-api/repo.ts'), 'utf8');
const code = s => s.split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
const C = code(SQL);
function fn(name) {
  const i = C.indexOf('create or replace function public.' + name + '(');
  if (i < 0) return '';
  const j = C.indexOf('$$;', i);
  return C.slice(i, j + 3);
}
const RC = fn('razliki_line_route_close');
const RS = fn('razliki_line_resolve');
const listOf = (b, re) => ((b.match(re) || [])[1] || '').split(',').map(s => s.trim().replace(/'/g, '')).filter(Boolean).sort();
const REVIEWED = /reviewed = true,\s*email_pending = case when d\.direction is distinct from 'interstore'\s*and d\.direction is distinct from 'wrong_receipt'\s*and d\.direction is distinct from 'between_stores'\s*and d\.email_sent_at is null\s*then true else d\.email_pending end/;

section('1. Една транзакция — без EXCEPTION, без COMMIT');
ok('двете функции са намерени', !!RC && !!RS);
[['razliki_line_route_close', RC], ['razliki_line_resolve', RS]].forEach(([n, b]) => {
  ok(n + ': language plpgsql', /language plpgsql/.test(b));
  ok(n + ': без EXCEPTION блок', !/\bexception\s+when\b/i.test(b));
  ok(n + ': без commit / rollback вътре', !/\b(commit|rollback)\s*;/i.test(b));
  ok(n + ': без dblink / отделна връзка', !/dblink|pg_background/i.test(b));
});
ok('route_close: update на реда И на бланката в същото тяло',
  /update public\.stock_differences t set[\s\S]*update public\.differences_reports d set/.test(RC));
ok('resolve: редът, „За връщане“ (insert / delete) и бланката в същото тяло',
  /update public\.stock_differences t set[\s\S]*insert into public\.stock_returns[\s\S]*delete from public\.stock_returns[\s\S]*update public\.differences_reports d set/.test(RS));

section('2–3. DEFINER, search_path, EXECUTE');
[['razliki_line_route_close(uuid, jsonb)', RC], ['razliki_line_resolve(uuid, jsonb, jsonb)', RS]].forEach(([sig, b]) => {
  const esc = sig.replace(/[()]/g, '\\$&');
  ok(sig + ': security definer', /security definer/.test(b));
  ok(sig + ': search_path = public, pg_temp', /set search_path = public, pg_temp/.test(b));
  ok(sig + ': revoke от public, anon, authenticated', new RegExp('revoke execute on function public\\.' + esc + ' from public, anon, authenticated;').test(C));
  ok(sig + ': grant само на service_role', new RegExp('grant execute on function public\\.' + esc + ' to service_role;').test(C));
});
ok('няма grant към anon / authenticated / public', !/grant[^;]*to[^;]*\b(anon|authenticated|public)\b/i.test(C));

section('4. razliki_line_route_close');
ok('бял списък = rzRouteClosePatch', JSON.stringify(listOf(RC, /k not in \(([\s\S]*?)\)\)/)) === JSON.stringify(['completed_at', 'completed_by', 'resolution_comment', 'status']),
  listOf(RC, /k not in \(([\s\S]*?)\)\)/).join(','));
ok('status трябва да е received (22023)', /\(p_patch->>'status'\) is distinct from 'received' then\s*raise exception[^;]*errcode = '22023'/.test(RC));
ok('коментарът е задължителен (22023)', /coalesce\(btrim\(p_patch->>'resolution_comment'\), ''\) = '' then\s*raise exception[^;]*errcode = '22023'/.test(RC));
ok('пише винаги status = received', /status\s*= 'received',/.test(RC));
ok('вече приключен → null', /where t\.id = p_line_id and t\.status is distinct from 'received'/.test(RC) && /if not found then\s*return null;/.test(RC));
ok('бланката е заключена ПРЕДИ реда', RC.indexOf('for update') > 0 && RC.indexOf('for update') < RC.indexOf('update public.stock_differences'));
ok('затваря само ако НЯМА неприключен ред', /not exists \(\s*select 1 from public\.stock_differences s\s*where s\.report_id = l\.report_id and s\.status is distinct from 'received'\)/.test(RC));
ok('бланката = sdReviewedPatch (вкл. „Между обекти“ без имейл)', REVIEWED.test(RC));

section('5. razliki_line_resolve');
ok('бял списък на реда = rzResolvePatch', JSON.stringify(listOf(RS, /from jsonb_object_keys\(p_patch\) k\s*where k not in \(([\s\S]*?)\)\)/)) ===
  JSON.stringify(['completed_at', 'completed_by', 'quantity', 'resolved_at', 'resolved_by', 'status', 'type']), listOf(RS, /from jsonb_object_keys\(p_patch\) k\s*where k not in \(([\s\S]*?)\)\)/).join(','));
ok('бял списък на „За връщане“ = rzReturnRow', JSON.stringify(listOf(RS, /from jsonb_object_keys\(p_return\) k\s*where k not in \(([\s\S]*?)\)\)/)) ===
  JSON.stringify(['confirmed_at', 'confirmed_by', 'confirmed_date', 'created_by', 'diff_line_id', 'order_number', 'product_name', 'purchase_order',
    'quantity', 'reason', 'sap_code', 'source', 'status', 'store_name', 'supplier']));
ok('типът — само петте (22023)', /v_type not in \('writein', 'return', 'missing', 'not_invoiced', 'storno'\) then\s*raise exception[^;]*errcode = '22023'/.test(RS));
ok('p_return — само и задължително при „Връщане“', /if \(v_type = 'return'\) <> \(p_return is not null\) then\s*raise exception/.test(RS));
ok('p_return — за същия ред', /\(p_return->>'diff_line_id'\) is distinct from p_line_id::text then\s*raise exception/.test(RS));
ok('няма ред → null', /from public\.stock_differences where id = p_line_id;\s*if not found then\s*return null;/.test(RS));
ok('бланката е заключена ПРЕДИ реда; редът — също (for update)', RS.indexOf('from public.differences_reports where id = v_report for update') > 0 &&
  RS.indexOf('from public.differences_reports where id = v_report for update') < RS.indexOf('update public.stock_differences'));
const iBlock = RS.indexOf("return jsonb_build_object('blocked', true)"), iUpd = RS.indexOf('update public.stock_differences t set');
ok('изпълнено връщане при смяна ОТ „Връщане“ → blocked ПРЕДИ всеки запис', iBlock > 0 && iBlock < iUpd &&
  /v_type <> 'return' and v_old_type = 'return' and exists \(\s*select 1 from public\.stock_returns s\s*where s\.diff_line_id = p_line_id and s\.source = 'diff' and s\.status in \('taken', 'completed'\)\)/.test(RS));
ok('„Връщане“ → insert само ако няма ред по diff_line_id (всеки source)', /if not exists \(select 1 from public\.stock_returns s where s\.diff_line_id = p_line_id\) then[\s\S]*insert into public\.stock_returns/.test(RS));
ok('друг тип → delete само source diff и невзети', /delete from public\.stock_returns s\s*where s\.diff_line_id = p_line_id and s\.source = 'diff' and s\.status not in \('taken', 'completed'\);/.test(RS));
ok('completed_* / quantity — само ако са подадени', (RS.match(/case when p_patch \? '(completed_by|completed_at|quantity)'/g) || []).length === 3);
ok('бланката — когато ВСИЧКИ редове имат тип', /not exists \(\s*select 1 from public\.stock_differences s\s*where s\.report_id = l\.report_id and s\.type is null\)/.test(RS));
ok('бланката = sdReviewedPatch', REVIEWED.test(RS));

section('6. Rollback и repo.ts');
ok('down: drop на двете с точния подпис', /drop function if exists public\.razliki_line_route_close\(uuid, jsonb\);/.test(DOWN) &&
  /drop function if exists public\.razliki_line_resolve\(uuid, jsonb, jsonb\);/.test(DOWN));
ok('repo.ts: ROUTE_CLOSE_RPC = razliki_line_route_close с p_line_id, p_patch',
  /ROUTE_CLOSE_RPC = "razliki_line_route_close"/.test(REPO) && /db\.rpc\(ROUTE_CLOSE_RPC, \{ p_line_id: id, p_patch: patch \}\)/.test(REPO));
ok('repo.ts: RESOLVE_RPC = razliki_line_resolve с p_line_id, p_patch, p_return',
  /RESOLVE_RPC = "razliki_line_resolve"/.test(REPO) && /db\.rpc\(RESOLVE_RPC, \{ p_line_id: id, p_patch: patch, p_return: ret \}\)/.test(REPO));
ok('repo.ts: {"blocked": true} → "blocked"', /if \(d\.blocked === true\) return "blocked";/.test(REPO));
ok('огледалото: без нова таблица / колона', !/create table|alter table|add column/i.test(C));

report();
