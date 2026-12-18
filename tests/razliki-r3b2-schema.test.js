/* Разлики Р3б2 — триенето на ред затваря бланката (сесия razliki-r3b,
   18.12.2026; находка на Тенчо: Троян e78b28fd…, ВД 180532523 — двата реда
   'received', третият изтрит от обекта → бланката остана reviewed = false).
   Статична проверка на razliki-r3b2-schema.sql, rollback-а и данновата
   razliki-zatvori-troyan-data.sql. Поведението — handler-r2.test.ts /
   handler-r3b.test.ts (Deno) и tests/razliki-r3b.test.js §5б (истински клик).

   Какво заковава:
     1. razliki_line_delete (D22) = тялото от razliki-r3b-schema.sql (приложено
        в 20261218112211) + САМО повикването на помощната след delete-а на реда
        (+ v_closed_report, + 'report' в отговора) — машинно, байт по байт;
     2. razliki_line_delete_own (D23): DEFINER, search_path, бланката FOR UPDATE
        ПРЕДИ delete-а, delete … returning, после помощната, без EXCEPTION /
        COMMIT;
     3. ЕДНО място за правилото (решение на Тенчо 18.12) —
        razliki_report_close_if_done: междускладова / „Между обекти“ — всички
        'received' (= route_close); доставчик / Сторна — всички с тип (=
        resolve); има редове; още НЕ е прегледана; email_pending — изразът на
        Р3а текст в текст; двете rpc не пишат в бланката сами;
     4. EXECUTE — само service_role; rollback връща тялото от r3b байт по байт и
        drop-ва razliki_line_delete_own; без единичен $;
     5. данновата: само e78b28fd…, само при reviewed = false + всички редове
        'received'; пипа само reviewed (не email_pending); одит via
        data_fix_18_12 само от returning; rollback — reviewed = false + одита.

   Пускане:  node tests/razliki-r3b2-schema.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = process.argv[2] || path.join(__dirname, '..');
const raw = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const code = s => s.split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
const fnRaw = (src, name) => {
  const i = src.indexOf('create or replace function public.' + name + '(');
  return i < 0 ? '' : src.slice(i, src.indexOf('$$;', i) + 3);
};
const UP = raw('razliki-r3b2-schema.sql'), DOWN = raw('razliki-r3b2-schema-down.sql'), R3B = raw('razliki-r3b-schema.sql'), R3A = raw('razliki-r3a-schema.sql');
const DEL = fnRaw(UP, 'razliki_line_delete'), OWN = fnRaw(UP, 'razliki_line_delete_own'), DEL_R3B = fnRaw(R3B, 'razliki_line_delete');
const DEL_DOWN = fnRaw(DOWN, 'razliki_line_delete');
const ROUTE = fnRaw(R3A, 'razliki_line_route_close');
const EMAIL = (ROUTE.match(/email_pending = case when[\s\S]*?end/) || [''])[0];

section('1. razliki_line_delete (D22) = тялото от r3b + само повикването на помощната');
ok('двете тела са намерени (r3b2, r3b)', !!DEL && !!DEL_R3B);
const expected = DEL_R3B
  .replace('  v_urls text[];\n', '  v_urls text[];\n  v_closed_report jsonb;\n')
  .replace('  delete from public.stock_differences where id = p_line_id;\n',
    '  delete from public.stock_differences where id = p_line_id;\n  -- Р3б2: затварянето на бланката — общото правило (razliki_report_close_if_done).\n  v_closed_report := public.razliki_report_close_if_done(v_report);\n')
  .replace("  return jsonb_build_object('line', to_jsonb(l), 'returns_dropped', v_dropped,\n",
           "  return jsonb_build_object('line', to_jsonb(l), 'report', v_closed_report, 'returns_dropped', v_dropped,\n");
ok('r3b2 = r3b + v_closed_report + повикването СЛЕД delete-а на реда + report в отговора — байт по байт', DEL === expected,
  'първа разлика в знак ' + (() => { let i = 0; while (i < DEL.length && DEL[i] === expected[i]) i++; return i; })());

section('2. razliki_line_delete_own (D23)');
ok('намерена', !!OWN);
ok('security definer + search_path', /security definer/.test(OWN) && /set search_path = public, pg_temp/.test(OWN));
ok('без EXCEPTION / COMMIT', !/\bexception\s+when\b/i.test(OWN) && !/\b(commit|rollback)\s*;/i.test(OWN));
ok('бланката FOR UPDATE ПРЕДИ delete-а', OWN.indexOf('from public.differences_reports where id = v_report for update') > 0 &&
  OWN.indexOf('for update') < OWN.indexOf('delete from public.stock_differences'));
ok('delete … returning; няма ред → null', /delete from public\.stock_differences where id = p_line_id returning \* into l;\s*if not found then\s*return null;/.test(OWN));
ok('не пипа „За връщане“ и съобщенията (правилата на D23 — без промяна)', !/stock_returns|storno_notes/.test(code(OWN)));
ok('затварянето — през помощната, СЛЕД delete-а', OWN.indexOf('public.razliki_report_close_if_done(v_report)') > OWN.indexOf('delete from public.stock_differences'));

section('3. Едно място за правилото — razliki_report_close_if_done');
const HLP = fnRaw(UP, 'razliki_report_close_if_done');
const RESOLVE = fnRaw(R3A, 'razliki_line_resolve');
ok('помощната е намерена', !!HLP);
ok('двете rpc я викат точно веднъж и сами НЕ пишат в differences_reports',
  [DEL, OWN].every(b => (b.match(/public\.razliki_report_close_if_done\(v_report\)/g) || []).length === 1 && !/update public\.differences_reports/.test(code(b))));
ok('INVOKER, search_path, plpgsql, без EXCEPTION', /security invoker/.test(HLP) && !/security definer/.test(HLP) && /set search_path = public, pg_temp/.test(HLP) &&
  /language plpgsql/.test(HLP) && !/\bexception\s+when\b/i.test(HLP));
ok('без ред / без бланка → null', /if not found then\s*return null;/.test(HLP) && /if not exists \(select 1 from public\.stock_differences s where s\.report_id = p_report_id\) then\s*return null;/.test(HLP));
ok('посоката по подразбиране — доставчик (= rzDirection)', /coalesce\(direction, 'supplier'\)/.test(HLP));
ok('междускладова / „Между обекти“: всички received (= razliki_line_route_close)', /if v_dir in \('interstore', 'between_stores'\) then\s*if exists \(select 1 from public\.stock_differences s\s*where s\.report_id = p_report_id and s\.status is distinct from 'received'\) then\s*return null;/.test(HLP) &&
  /s\.status is distinct from 'received'/.test(ROUTE));
ok('доставчик / Сторна: всички с тип (= razliki_line_resolve)', /else\s*if exists \(select 1 from public\.stock_differences s\s*where s\.report_id = p_report_id and s\.type is null\) then\s*return null;/.test(HLP) &&
  /s\.type is null/.test(RESOLVE));
ok('само ако още НЕ е прегледана', /where d\.id = p_report_id and d\.reviewed is distinct from true/.test(HLP));
ok('reviewed = true; email_pending — изразът на Р3а текст в текст (без разлика в отстъпа)', /reviewed = true,/.test(HLP) && !!EMAIL && HLP.replace(/\s+/g, ' ').indexOf(EMAIL.replace(/\s+/g, ' ')) > 0,
  EMAIL);
ok('пише само differences_reports', (code(HLP).match(/\b(update|insert into|delete from)\s+public\.\w+/g) || []).join(',') === 'update public.differences_reports');

section('4. EXECUTE, rollback, $$');
const C = code(UP);
['razliki_line_delete', 'razliki_line_delete_own'].forEach(n => {
  ok(n + ': revoke от public, anon, authenticated', new RegExp('revoke execute on function public\\.' + n + '\\(uuid\\) from public, anon, authenticated;').test(C));
  ok(n + ': grant само на service_role', new RegExp('grant execute on function public\\.' + n + '\\(uuid\\) to service_role;').test(C));
});
ok('помощната: revoke от public, anon, authenticated И service_role; grant — на никого', /revoke execute on function public\.razliki_report_close_if_done\(uuid\) from public, anon, authenticated;/.test(C) &&
  /^revoke execute on function public\.razliki_report_close_if_done\(uuid\) from service_role;$/m.test(C) && !/grant execute on function public\.razliki_report_close_if_done/.test(C));
ok('няма grant към anon / authenticated / public', !/grant[^;]*to[^;]*\b(anon|authenticated|public)\b/i.test(C));
ok('rollback: razliki_line_delete = тялото от r3b байт по байт', !!DEL_DOWN && DEL_DOWN === DEL_R3B);
ok('rollback: drop на razliki_line_delete_own и на помощната', /drop function if exists public\.razliki_line_delete_own\(uuid\);/.test(DOWN) && /drop function if exists public\.razliki_report_close_if_done\(uuid\);/.test(DOWN));
ok('rollback: EXECUTE на razliki_line_delete — пак само service_role', /revoke execute on function public\.razliki_line_delete\(uuid\) from public, anon, authenticated;/.test(DOWN) &&
  /grant execute on function public\.razliki_line_delete\(uuid\) to service_role;/.test(DOWN));
[['razliki-r3b2-schema.sql', UP], ['razliki-r3b2-schema-down.sql', DOWN]].forEach(([f, t]) => {
  const o = (t.match(/^as \$\$$/gm) || []).length, c = (t.match(/^\$\$;$/gm) || []).length;
  ok(f + ': всяко „as $$“ има „$$;“, без единичен $', o > 0 && o === c && !/^as \$$/m.test(t) && !/^\$;$/m.test(t));
});
const REPO = raw('supabase/functions/razliki-api/repo.ts');
ok('repo.ts: OWN_DELETE_RPC = razliki_line_delete_own с p_line_id', /OWN_DELETE_RPC = "razliki_line_delete_own"/.test(REPO) && /db\.rpc\(OWN_DELETE_RPC, \{ p_line_id: id \}\)/.test(REPO));
ok('repo.ts: D23 вече НЕ трие с from(LINES).delete()', !/from\(LINES\)\.delete\(\)/.test(REPO));
ok('огледалото: без таблица / колона', !/create table|alter table|add column/i.test(C));

section('5. razliki-zatvori-troyan-data.sql');
const DATA = raw('razliki-zatvori-troyan-data.sql'), DDOWN = raw('razliki-zatvori-troyan-data-down.sql');
const DC = code(DATA);
const ids = DC.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) || [];
ok('в изпълнимата част — само e78b28fd…', ids.length === 1 && ids[0] === 'e78b28fd-86d3-48b6-b9be-4723cac8d121', ids.join(','));
ok('условие: reviewed = false', /and d\.reviewed = false/.test(DC));
ok('условие: има ред и няма ред != received', /and exists \(select 1 from public\.stock_differences s where s\.report_id = d\.id\)/.test(DC) &&
  /and not exists \(select 1 from public\.stock_differences s\s*where s\.report_id = d\.id and s\.status is distinct from 'received'\)/.test(DC));
ok('пише САМО reviewed = true (email_pending не се пипа)', /update public\.differences_reports d set reviewed = true\s*from cand/.test(DC) && !/email_pending\s*=/.test(DC));
ok('без delete и без друга таблица за запис', !/\bdelete\b/i.test(DC) && (DC.match(/\b(update|insert into)\s+public\.\w+/g) || []).sort().join(',') === 'insert into public.audit_log,update public.differences_reports');
ok('одит: diff_report_close / via data_fix_18_12, само от returning', /select 'diff_report_close'[\s\S]*'via', 'data_fix_18_12'[\s\S]*from upd;/.test(DC));
ok('rollback: reviewed = false само за e78b28fd… + одитът по via', /update public\.differences_reports set reviewed = false\s*where id = 'e78b28fd-86d3-48b6-b9be-4723cac8d121';/.test(DDOWN) &&
  /delete from public\.audit_log where event = 'diff_report_close' and details->>'via' = 'data_fix_18_12';/.test(DDOWN) && !/email_pending/.test(code(DDOWN)));

report();
