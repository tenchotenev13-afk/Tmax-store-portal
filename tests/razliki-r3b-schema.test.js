/* Разлики Р3б — трите rpc на razliki-api (сесия razliki-r3b, 18.12.2026):
   razliki_report_move (D15), razliki_line_delete (D22),
   razliki_report_delete_admin (D24 на admin) и помощната razliki_files_unused.
   Статична проверка на razliki-r3b-schema.sql и rollback-а. Поведението
   (атомарност в паметта) — в handler-r3b.test.ts; в базата — проверката след
   прилагане (EXECUTE, prosecdef, пробен пуск в отменена транзакция — след
   „давай“ на Тенчо).

   Какво заковава:
     1. всички записи на действието — в ЕДНА plpgsql функция, без EXCEPTION
        блок и без COMMIT;
     2. SECURITY DEFINER + set search_path = public, pg_temp (трите rpc);
        помощната — INVOKER, stable; EXECUTE — revoke от public, anon,
        authenticated; grant само service_role (помощната — на никого);
     3. бланката се заключва (FOR UPDATE) ПРЕДИ първия запис;
     4. report_move: само Доставчик ↔ Сторна; № 41… / 43…; категорията — не
        празна и не pallet_inbound; отказите (state / lines / typed / return)
        — ПРЕДИ първия update; пише категорията + № на редовете и посоката;
     5. триенето: размяна → blocked ПРЕДИ записа; взето / приключено или не от
        Разлики връщане → blocked ПРЕДИ записа; чакащото (source 'diff', не
        taken / completed; празният статус = чакащ, coalesce) — delete; D24 — storno_notes → 'open' и report_id
        null; файловете — през razliki_files_unused СЛЕД триенето;
     6. razliki_files_unused гледа четирите места: photos на бланките,
        attachments на редовете, photos в „За връщане“, files на съобщенията;
     7. rollback — drop на четирите; repo.ts вика точно тези имена и параметри;
     8. razliki_line_resolve (поправка на Р3а, решение на Тенчо 18.12) — тялото
        е байт по байт това от razliki-r3a-schema.sql (= живото, 20261217220342)
        с ЕДНА промяна: coalesce(s.status, 'pending') в delete-а; rollback-ът
        връща точното тяло от Р3а; ACL-ът — пак само service_role.

   Пускане:  node tests/razliki-r3b-schema.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = process.argv[2] || path.join(__dirname, '..');
const SQL = fs.readFileSync(path.join(ROOT, 'razliki-r3b-schema.sql'), 'utf8');
const DOWN = fs.readFileSync(path.join(ROOT, 'razliki-r3b-schema-down.sql'), 'utf8');
const REPO = fs.readFileSync(path.join(ROOT, 'supabase/functions/razliki-api/repo.ts'), 'utf8');
const code = s => s.split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
const C = code(SQL);
function fn(name) {
  const i = C.indexOf('create or replace function public.' + name + '(');
  if (i < 0) return '';
  const j = C.indexOf('$$;', i);
  return C.slice(i, j + 3);
}
const MV = fn('razliki_report_move');
const LD = fn('razliki_line_delete');
const RD = fn('razliki_report_delete_admin');
const FU = fn('razliki_files_unused');
const before = (b, a, z) => b.indexOf(a) >= 0 && b.indexOf(z) >= 0 && b.indexOf(a) < b.indexOf(z);
const firstWrite = b => {
  const m = b.match(/\n\s*(update|delete from|insert into) public\./);
  return m ? b.indexOf(m[0]) : -1;
};

section('1. Една транзакция — без EXCEPTION, без COMMIT');
ok('четирите функции са намерени', !!MV && !!LD && !!RD && !!FU);
[['razliki_report_move', MV], ['razliki_line_delete', LD], ['razliki_report_delete_admin', RD]].forEach(([n, b]) => {
  ok(n + ': language plpgsql', /language plpgsql/.test(b));
  ok(n + ': без EXCEPTION блок', !/\bexception\s+when\b/i.test(b));
  ok(n + ': без commit / rollback вътре', !/\b(commit|rollback)\s*;/i.test(b));
  ok(n + ': без dblink / отделна връзка', !/dblink|pg_background/i.test(b));
});
ok('move: редовете И бланката в същото тяло', /update public\.stock_differences s set[\s\S]*update public\.differences_reports d set direction = p_to/.test(MV));
ok('D24: връщанията, съобщенията, редовете и бланката в същото тяло',
  /delete from public\.stock_returns[\s\S]*update public\.storno_notes[\s\S]*delete from public\.stock_differences[\s\S]*delete from public\.differences_reports/.test(RD));
ok('D22: връщането и редът в същото тяло', /delete from public\.stock_returns[\s\S]*delete from public\.stock_differences where id = p_line_id/.test(LD));

section('2. DEFINER, search_path, EXECUTE');
[['razliki_report_move(uuid, text, text, jsonb, text)', MV], ['razliki_line_delete(uuid)', LD], ['razliki_report_delete_admin(uuid)', RD]].forEach(([sig, b]) => {
  const esc = sig.replace(/[()]/g, '\\$&');
  ok(sig + ': security definer', /security definer/.test(b));
  ok(sig + ': search_path = public, pg_temp', /set search_path = public, pg_temp/.test(b));
  ok(sig + ': revoke от public, anon, authenticated', new RegExp('revoke execute on function public\\.' + esc + ' from public, anon, authenticated;').test(C));
  ok(sig + ': grant само на service_role', new RegExp('grant execute on function public\\.' + esc + ' to service_role;').test(C));
});
ok('files_unused: invoker, stable, search_path', /security invoker/.test(FU) && /\bstable\b/.test(FU) && /set search_path = public, pg_temp/.test(FU));
ok('files_unused: revoke от public, anon, authenticated; grant — на никого',
  /revoke execute on function public\.razliki_files_unused\(text\[\]\) from public, anon, authenticated;/.test(C) && !/grant execute on function public\.razliki_files_unused/.test(C));
ok('files_unused: revoke и от service_role (default privileges го дават)', /^revoke execute on function public\.razliki_files_unused\(text\[\]\) from service_role;$/m.test(C));
ok('няма grant към anon / authenticated / public', !/grant[^;]*to[^;]*\b(anon|authenticated|public)\b/i.test(C));

section('3. Бланката — заключена преди първия запис');
ok('move: for update на бланката преди записа', /from public\.differences_reports where id = p_report_id for update/.test(MV) &&
  MV.indexOf('for update') < firstWrite(MV));
ok('D22: for update на бланката, после на реда, преди записа', before(LD, 'from public.differences_reports where id = v_report for update', 'from public.stock_differences where id = p_line_id for update') &&
  LD.indexOf('from public.stock_differences where id = p_line_id for update') < firstWrite(LD));
ok('D24: for update на бланката и редовете преди записа', /from public\.differences_reports where id = p_report_id for update/.test(RD) &&
  /from public\.stock_differences where report_id = p_report_id for update/.test(RD) && RD.indexOf('for update') < firstWrite(RD));

section('4. razliki_report_move');
ok('само Доставчик ↔ Сторна (22023)', /not \(\(p_from = 'supplier' and p_to = 'wrong_receipt'\) or \(p_from = 'wrong_receipt' and p_to = 'supplier'\)\) then\s*raise exception[^;]*errcode = '22023'/.test(MV));
ok('№ поръчка 41… / 43… (22023)', /p_order !~ '\^4\[13\]\[0-9\]\{8\}\$' then\s*raise exception[^;]*errcode = '22023'/.test(MV));
ok('категорията: низ, не празна, не pallet_inbound (22023)', /jsonb_typeof\(e\.value\) <> 'string' or btrim\(e\.value #>> '\{\}'\) = '' or \(e\.value #>> '\{\}'\) = 'pallet_inbound'/.test(MV));
const w = firstWrite(MV);
['state', 'lines', 'typed', 'return'].forEach(k => {
  const i = MV.indexOf("jsonb_build_object('blocked', '" + k + "')");
  ok('отказ „' + k + '“ — ПРЕДИ първия запис', i > 0 && i < w);
});
ok('state: посоката вече не е p_from', /if r\.direction is distinct from p_from then\s*return jsonb_build_object\('blocked', 'state'\)/.test(MV));
ok('lines: и в двете посоки (липсващ ред / чужд ключ)', /not \(p_picks \? s\.id::text\)/.test(MV) && /from jsonb_object_keys\(p_picks\) k\s*where not exists/.test(MV));
ok('typed: ред с тип', /s\.report_id = p_report_id and s\.type is not null\) then\s*return jsonb_build_object\('blocked', 'typed'\)/.test(MV));
ok('return: ВСЕКИ запис в „За връщане“ по ред на бланката', /from public\.stock_returns sr\s*where sr\.diff_line_id in \(select s\.id from public\.stock_differences s where s\.report_id = p_report_id\)\) then\s*return jsonb_build_object\('blocked', 'return'\)/.test(MV));
ok('пише категорията от p_picks и № на ВСИЧКИ редове на бланката', /difference_category = p_picks->>\(s\.id::text\),\s*order_number\s*= p_order\s*where s\.report_id = p_report_id;/.test(MV));
ok('пише само посоката на бланката', /update public\.differences_reports d set direction = p_to\s*where d\.id = p_report_id/.test(MV));
ok('връща категориите отпреди (за audit)', /jsonb_object_agg\(s\.id::text, s\.difference_category\)/.test(MV) && /'before', v_before/.test(MV));

section('5. Триенето — откази преди записа; чакащото връщане; съобщенията; файловете');
[['D22', LD], ['D24', RD]].forEach(([n, b]) => {
  const fw = firstWrite(b);
  const iSwap = b.indexOf("jsonb_build_object('blocked', 'swap')"), iRet = b.indexOf("jsonb_build_object('blocked', 'return')");
  ok(n + ': размяна → blocked ПРЕДИ записа', iSwap > 0 && iSwap < fw);
  ok(n + ': размяна — по stock_diff_swaps (from / to) И swap_id', /stock_diff_swaps w where w\.from_line_id/.test(b) && /w\.to_line_id/.test(b) && /swap_id is not null/.test(b));
  ok(n + ': взето / приключено или не от Разлики → blocked ПРЕДИ записа', iRet > 0 && iRet < fw &&
    /coalesce\(sr\.status, 'pending'\) in \('taken', 'completed'\) or sr\.source is distinct from 'diff'/.test(b));
  ok(n + ': чакащото — delete само source diff и невзети', /delete from public\.stock_returns sr\s*where sr\.diff_line_id (= p_line_id|= any\(v_ids\)) and sr\.source = 'diff' and coalesce\(sr\.status, 'pending'\) not in \('taken', 'completed'\);/.test(b));
  /* stock_returns.status е nullable (default 'pending'): NULL not in (…) дава NULL —
     запис с празен статус нито би спрял, нито би се изтрил → нов сирак. */
  ok(n + ': празният статус = чакащ — няма голо sr.status в проверка или delete', !/\bsr\.status (not )?in \(/.test(b) && (b.match(/coalesce\(sr\.status, 'pending'\)/g) || []).length === 2,
    (b.match(/.*sr\.status.*/g) || []).join(' | '));
  ok(n + ': файловете — през razliki_files_unused СЛЕД триенето', b.lastIndexOf('delete from public.') < b.indexOf('public.razliki_files_unused('));
});
ok('D22: само attachments на реда', /jsonb_array_elements\(case when jsonb_typeof\(l\.attachments\) = 'array' then l\.attachments else '\[\]'::jsonb end\)/.test(LD));
ok('D22: няма ред → null (без запис)', /from public\.stock_differences where id = p_line_id;\s*if not found then\s*return null;/.test(LD));
ok('D24: storno_notes → open + report_id null по report_id', /update public\.storno_notes n set status = 'open', report_id = null where n\.report_id = p_report_id;/.test(RD));
ok('D24: съобщенията — ПРЕДИ триенето на бланката', before(RD, 'update public.storno_notes', 'delete from public.differences_reports'));
ok('D24: файловете = снимките на бланката + attachments на редовете', /r\.photos/.test(RD) && /ln->'attachments'/.test(RD));
ok('D24: няма бланка → null', /from public\.differences_reports where id = p_report_id for update;\s*if not found then\s*return null;/.test(RD));

section('6. razliki_files_unused — четирите места');
['differences_reports d\\s*where d\\.photos @>', 'stock_differences s\\s*where s\\.attachments @>', 'stock_returns r\\s*where r\\.photos @>', 'storno_notes n\\s*where n\\.files @>'].forEach(x => {
  ok('гледа ' + x.split('\\')[0], new RegExp('not exists \\(select 1 from public\\.' + x + " jsonb_build_array\\(jsonb_build_object\\('url', u\\)\\)\\)").test(FU));
});
ok('празни адреси се пропускат', /u is not null and u <> ''/.test(FU));

section('7. Rollback и repo.ts');
ok('down: drop на четирите с точния подпис',
  /drop function if exists public\.razliki_report_move\(uuid, text, text, jsonb, text\);/.test(DOWN) &&
  /drop function if exists public\.razliki_line_delete\(uuid\);/.test(DOWN) &&
  /drop function if exists public\.razliki_report_delete_admin\(uuid\);/.test(DOWN) &&
  /drop function if exists public\.razliki_files_unused\(text\[\]\);/.test(DOWN));
ok('repo.ts: MOVE_RPC с p_report_id, p_from, p_to, p_picks, p_order',
  /MOVE_RPC = "razliki_report_move"/.test(REPO) && /db\.rpc\(MOVE_RPC, \{ p_report_id: id, p_from: from, p_to: to, p_picks: picks, p_order: order \}\)/.test(REPO));
ok('repo.ts: LINE_DELETE_RPC с p_line_id', /LINE_DELETE_RPC = "razliki_line_delete"/.test(REPO) && /db\.rpc\(LINE_DELETE_RPC, \{ p_line_id: id \}\)/.test(REPO));
ok('repo.ts: ADMIN_DELETE_RPC с p_report_id', /ADMIN_DELETE_RPC = "razliki_report_delete_admin"/.test(REPO) && /db\.rpc\(ADMIN_DELETE_RPC, \{ p_report_id: id \}\)/.test(REPO));
ok('огледалото: без нова таблица / колона', !/create table|alter table|add column/i.test(C));

section('8. razliki_line_resolve — поправка на Р3а (празният статус = чакащ в delete-а)');
{
  const raw = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
  const fnRaw = (src, name) => {
    const i = src.indexOf('create or replace function public.' + name + '(');
    return i < 0 ? '' : src.slice(i, src.indexOf('$$;', i) + 3);
  };
  const R3A = fnRaw(raw('razliki-r3a-schema.sql'), 'razliki_line_resolve');
  const UPF = fnRaw(raw('razliki-r3b-schema.sql'), 'razliki_line_resolve');
  const DNF = fnRaw(raw('razliki-r3b-schema-down.sql'), 'razliki_line_resolve');
  const OLD = "     where s.diff_line_id = p_line_id and s.source = 'diff' and s.status not in ('taken', 'completed');";
  const NEW = "     where s.diff_line_id = p_line_id and s.source = 'diff' and coalesce(s.status, 'pending') not in ('taken', 'completed');";
  ok('трите тела са намерени (Р3а, миграцията, rollback-ът)', !!R3A && !!UPF && !!DNF);
  ok('Р3а съдържа стария ред точно веднъж', R3A.split(OLD).length === 2);
  ok('миграцията = Р3а с ЕДНА промяна (coalesce в delete-а), иначе байт по байт', UPF === R3A.replace(OLD, NEW),
    'разлика с очакваното в знак ' + (() => { const e = R3A.replace(OLD, NEW); let i = 0; while (i < e.length && e[i] === UPF[i]) i++; return i; })());
  ok('миграцията: без голо s.status not in в delete-а', UPF.indexOf(OLD) < 0 && UPF.indexOf(NEW) > 0);
  ok('проверката за blocked — непипната (NULL in (…) и днес не спира)', UPF.indexOf("s.source = 'diff' and s.status in ('taken', 'completed')) then") > 0);
  ok('rollback = точното тяло от Р3а (байт по байт)', DNF === R3A);
  ok('rollback: без coalesce(s.status', DNF.indexOf("coalesce(s.status") < 0);
  const acl = src => /revoke execute on function public\.razliki_line_resolve\(uuid, jsonb, jsonb\) from public, anon, authenticated;/.test(src) &&
    /grant execute on function public\.razliki_line_resolve\(uuid, jsonb, jsonb\) to service_role;/.test(src);
  ok('миграцията: EXECUTE пак само service_role', acl(code(raw('razliki-r3b-schema.sql'))));
  ok('rollback: EXECUTE пак само service_role', acl(code(raw('razliki-r3b-schema-down.sql'))));
  /* $$ се губи, ако тялото е вмъкнато със String.replace (там $$ значи $) — случаят от 18.12. */
  [['razliki-r3b-schema.sql', raw('razliki-r3b-schema.sql')], ['razliki-r3b-schema-down.sql', raw('razliki-r3b-schema-down.sql')]].forEach(([f, t]) => {
    const opens = (t.match(/^as \$\$$/gm) || []).length, closes = (t.match(/^\$\$;$/gm) || []).length;
    ok(f + ': всяко „as $$“ има „$$;“, без единичен $ (' + opens + ')', opens > 0 && opens === closes && !/^as \$$/m.test(t) && !/^\$;$/m.test(t));
  });
  ok('rollback: resolve не се drop-ва (тя е жива от Р3а)', !/drop function[^;]*razliki_line_resolve/.test(raw('razliki-r3b-schema-down.sql')));
}

report();
