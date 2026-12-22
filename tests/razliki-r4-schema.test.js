/* Разлики Р4 — трите rpc на размените (сесия razliki-r4, 18.12.2026).
   Статична проверка на razliki-r4-schema.sql и rollback-а. Поведението —
   handler-r4.test.ts (Deno, MemRepo като rpc-тата) и tests/razliki-r4.test.js
   (истински клик). SQL не се пуска тук — пробният пуск в отменена транзакция е
   при прилагането (след „давай“ на Тенчо).

   Какво заковава:
     1. и трите: SECURITY DEFINER, search_path = public, pg_temp, plpgsql, без
        EXCEPTION / COMMIT (грешката отменя цялата транзакция);
     2. razliki_swap_link (D25): бял списък на колоните; заключва бланките и
        редовете FOR UPDATE ПРЕДИ проверките; отказ при 'received', при бланка
        не-междускладова / чужд склад, при разминат сбор на размените
        (p_expect), при отворена размяна по липсата; повторният опит (retry_id)
        пише САМО swap_id; INSERT-ът винаги със status 'linked'; swap_id — СЛЕД
        INSERT-а и в същата функция;
     3. razliki_swap_unlink (D26): FOR UPDATE; „моят склад“ (warehouse =
        p_warehouse) и 'linked'; swap_id = null ПРЕДИ delete-а (FK);
     4. razliki_swap_close (D29): бял списък на колоните на реда и на размяната;
        status на реда — само 'received'; бланките → редовете → размяната FOR
        UPDATE; „моят склад“ и 'received'; сверка на полетата на реда (=
        SWAP_CLOSE_EXPECT в handler.ts) и на размените по реда ПРЕДИ първия
        запис; бланките — САМО през razliki_report_close_if_done (не пише в
        differences_reports сама);
     5. EXECUTE — само service_role (revoke от public, anon, authenticated);
        rollback-ът drop-ва точно трите; без единичен $ и без нова таблица /
        колона (нищо за Живко).

   Пускане:  node tests/razliki-r4-schema.test.js .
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
const UP = raw('razliki-r4-schema.sql'), DOWN = raw('razliki-r4-schema-down.sql');
const HANDLER = raw('supabase/functions/razliki-api/handler.ts');
const C = code(UP);
const LINK = code(fnRaw(UP, 'razliki_swap_link')), UNLINK = code(fnRaw(UP, 'razliki_swap_unlink')), CLOSE = code(fnRaw(UP, 'razliki_swap_close'));
const at = (s, re) => { const m = re.exec(s); return m ? m.index : -1; };

section('1. Общо за трите');
[['razliki_swap_link', LINK, 'jsonb, jsonb'], ['razliki_swap_unlink', UNLINK, 'uuid, text'], ['razliki_swap_close', CLOSE, 'uuid, text, jsonb']].forEach(([n, F]) => {
  ok(n + ': намерена', !!F);
  ok(n + ': security definer + search_path = public, pg_temp + plpgsql', /security definer/.test(F) && /set search_path = public, pg_temp/.test(F) && /language plpgsql/.test(F));
  ok(n + ': без EXCEPTION / COMMIT / ROLLBACK', !/\bexception\s+when\b/i.test(F) && !/\b(commit|rollback)\s*;/i.test(F));
  ok(n + ': returns jsonb', /returns jsonb/.test(F));
});

section('2. razliki_swap_link (D25)');
ok('бял списък на колоните на размяната (без id / created_at / sent_* / closed_*)',
  /k not in \('from_line_id', 'to_line_id', 'from_store', 'to_store', 'warehouse', 'material_code',\s*'material_name', 'qty', 'kind', 'note', 'created_by', 'status'\)/.test(LINK));
const lockRep = at(LINK, /from public\.differences_reports[\s\S]*?order by id for update/), lockLines = at(LINK, /from public\.stock_differences where id in \(x\.from_line_id, x\.to_line_id\) order by id for update/);
const chkRecv = at(LINK, /lf\.status is not distinct from 'received'/), chkRights = at(LINK, /'blocked', 'rights'/), chkSum = at(LINK, /'blocked', 'changed'/);
const ins = at(LINK, /insert into public\.stock_diff_swaps/), mark = LINK.lastIndexOf('update public.stock_differences set swap_id = s.id');
ok('бланките, после редовете — FOR UPDATE, преди всяка проверка', lockRep > 0 && lockLines > lockRep && chkRecv > lockLines);
ok('отказ: received → state; не-междускладова / чужд склад → rights; сборът (p_expect) → changed — преди INSERT-а',
  chkRecv > 0 && chkRights > chkRecv && chkSum > chkRights && ins > chkSum);
ok('правото: direction = interstore И counterpart = warehouse на ДВЕТЕ бланки',
  /d\.id in \(lf\.report_id, lt\.report_id\)[\s\S]*?d\.direction is distinct from 'interstore' or d\.counterpart is distinct from x\.warehouse/.test(LINK));
ok('сборът — по двата реда, закръглен до 0.001, срещу from_swapped / to_swapped',
  /round\(coalesce\(\(select sum\(w\.qty\)[\s\S]*?lf\.id[\s\S]*?\(p_expect->>'from_swapped'\)::numeric[\s\S]*?lt\.id[\s\S]*?\(p_expect->>'to_swapped'\)::numeric, 0\), 3\) then\s*return jsonb_build_object\('blocked', 'changed'\)/.test(LINK));
ok('повторният опит (retry_id): само swap_id на липсата, без INSERT', (() => {
  const i = LINK.indexOf('if v_retry is not null then'), j = LINK.indexOf('end if;\n\n', i);
  const blk = LINK.slice(i, j > 0 ? j : i + 800);
  return i > 0 && /update public\.stock_differences set swap_id = s\.id where id = lt\.id/.test(blk) && !/insert into/.test(blk) && i < ins;
})());
ok('отворена размяна по липсата → blocked open, ПРЕДИ INSERT-а', at(LINK, /w\.to_line_id = lt\.id and w\.status <> 'closed'\) then\s*return jsonb_build_object\('blocked', 'open'\)/) > 0 &&
  at(LINK, /'blocked', 'open'/) < ins);
ok('INSERT-ът — винаги status linked (не от тялото), kind — default doc', /x\.material_name, x\.qty, coalesce\(x\.kind, 'doc'\), x\.note, x\.created_by, 'linked'\)/.test(LINK));
ok('swap_id на липсата — СЛЕД INSERT-а, в същата функция', mark > ins);
ok('нищо не пише в differences_reports', !/update public\.differences_reports/.test(LINK));

section('3. razliki_swap_unlink (D26)');
const uLock = at(UNLINK, /from public\.stock_diff_swaps where id = p_swap_id for update/), uRights = at(UNLINK, /s\.warehouse is distinct from p_warehouse/),
  uState = at(UNLINK, /s\.status is distinct from 'linked'/), uNull = at(UNLINK, /update public\.stock_differences set swap_id = null where swap_id = p_swap_id/),
  uDel = at(UNLINK, /delete from public\.stock_diff_swaps where id = p_swap_id/);
ok('FOR UPDATE → „моят склад“ → linked → swap_id = null → delete (точно този ред)', uLock > 0 && uRights > uLock && uState > uRights && uNull > uState && uDel > uNull);

section('4. razliki_swap_close (D29)');
ok('бял списък на колоните на размяната: closed_by, closed_at', /jsonb_object_keys\(p_plan->'swap'\) k where k not in \('closed_by', 'closed_at'\)/.test(CLOSE));
ok('бял списък на колоните на реда (= rzCloseSwapLinePatch)', /k not in \('status', 'completed_by', 'completed_at', 'warehouse_response', 'warehouse_comment',\s*'store_response', 'store_response_by', 'store_response_at', 'store_response_comment',\s*'return_order_number'\)/.test(CLOSE));
ok('status на реда — само received', /\(v_patch->>'status'\) is distinct from 'received' then\s*raise exception/.test(CLOSE));
ok('планът — точно двата реда на размяната', /count\(\*\) from jsonb_object_keys\(p_plan->'lines'\)\) <> 2/.test(CLOSE));
const cRep = at(CLOSE, /from public\.differences_reports[\s\S]*?order by id for update/), cLines = at(CLOSE, /from public\.stock_differences where id in \(s\.from_line_id, s\.to_line_id\) order by id for update/),
  cSwap = at(CLOSE, /from public\.stock_diff_swaps where id = p_swap_id for update/), cRights = at(CLOSE, /s\.warehouse is distinct from p_warehouse/),
  cState = at(CLOSE, /s\.status is distinct from 'received'/), cExpect = at(CLOSE, /is distinct from \(v_item->'expect'\)/),
  cSig = at(CLOSE, /is distinct from coalesce\(v_item->'swaps', '\[\]'::jsonb\)/), cUpd = at(CLOSE, /update public\.stock_diff_swaps set/),
  cLineUpd = at(CLOSE, /update public\.stock_differences t set/), cClose = at(CLOSE, /public\.razliki_report_close_if_done\(v_rep\)/);
ok('бланките → редовете → размяната FOR UPDATE, после „моят склад“ и received', cRep > 0 && cLines > cRep && cSwap > cLines && cRights > cSwap && cState > cRights);
ok('сверката на реда и на размените му — ПРЕДИ първия запис', cExpect > cState && cSig > cExpect && cUpd > cSig && cLineUpd > cUpd);
const EXP = (HANDLER.match(/export const SWAP_CLOSE_EXPECT = \[([\s\S]*?)\];/) || [, ''])[1].split(',').map(s => s.trim().replace(/"/g, '')).filter(Boolean);
const SQLEXP = ((CLOSE.match(/if jsonb_build_object\(([\s\S]*?)\)\s*is distinct from \(v_item->'expect'\)/) || [, ''])[1].match(/'([a-z_]+)', l\.\1/g) || []).map(s => s.split("'")[1]);
ok('полетата в сверката = SWAP_CLOSE_EXPECT в handler.ts (' + EXP.length + ')', EXP.length === 8 && JSON.stringify(EXP) === JSON.stringify(SQLEXP), JSON.stringify([EXP, SQLEXP]));
ok('размените по реда — id, status, qty, подредени по id (= handler.ts)', /jsonb_agg\(jsonb_build_object\('id', w\.id, 'status', w\.status, 'qty', w\.qty\) order by w\.id\)/.test(CLOSE) &&
  /qty: w\.qty \?\? null \}\)\)\s*\.sort\(\(a, c\) => \(a\.id < c\.id/.test(HANDLER));
ok("'wait' (patch null) — редът не се пипа", /if v_patch is null or jsonb_typeof\(v_patch\) <> 'object' then\s*continue;/.test(CLOSE));
ok('бланките — САМО през razliki_report_close_if_done, след редовете', cClose > cLineUpd && !/update public\.differences_reports/.test(CLOSE));

section('5. Права, rollback, огледало');
[['razliki_swap_link', 'jsonb, jsonb'], ['razliki_swap_unlink', 'uuid, text'], ['razliki_swap_close', 'uuid, text, jsonb']].forEach(([n, sig]) => {
  const s = sig.replace(/[(),]/g, m => '\\' + m);
  ok(n + ': revoke от public, anon, authenticated', new RegExp('revoke execute on function public\\.' + n + '\\(' + s + '\\) from public, anon, authenticated;').test(C));
  ok(n + ': grant само на service_role', new RegExp('grant execute on function public\\.' + n + '\\(' + s + '\\) to service_role;').test(C));
  ok(n + ': rollback-ът я drop-ва', new RegExp('drop function if exists public\\.' + n + '\\(' + s + '\\);').test(DOWN));
});
ok('няма grant към anon / authenticated / public', !/grant[^;]*to[^;]*\b(anon|authenticated|public)\b/i.test(C));
ok('rollback-ът — само трите drop-а', (code(DOWN).match(/^\s*\S/gm) || []).length === 3, code(DOWN));
ok('без нова таблица / колона / тип (нищо за Живко)', !/create table|alter table|add column|create type/i.test(C));
ok('без единичен $ (само $$)', !/(^|[^$])\$(?!\$)[^$]/.test(UP.replace(/\$\$/g, '')));
ok('repo.ts вика точно трите имена', ['razliki_swap_link', 'razliki_swap_unlink', 'razliki_swap_close'].every(n =>
  raw('supabase/functions/razliki-api/repo.ts').indexOf('"' + n + '"') > 0));

report();
