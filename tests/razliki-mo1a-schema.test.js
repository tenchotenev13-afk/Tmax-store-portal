/* Разлики между обекти, МО1а — схемата (сесия razliki-mo1a, 16.12.2026;
   claude/razliki-mezhdu-obekti-dizajn.md т.8). Статична проверка на
   razliki-mo1a-schema.sql, rollback-а и data файла (ключът за пилота).
   Поведението на четирите действия — handler-mo1a.test.ts (Deno); в базата —
   проверката след прилагане (отчетът на сесията).

   Какво заковава:
     1. 2 + 9 нови колони с типа от т.8, всички NULL, без FK (Трансфери се
        чистят); частичен индекс по transfer_id; CHECK по direction НЯМА;
     2. CHECK-овете = стойностите в rules.js (RZ_BS_SENDER_VALUES,
        RZ_BS_CONFIRM_VALUES) + escalation_reason (deadline, disagree) —
        разминаване значи бутон, който базата отказва, или стойност без бутон;
     3. razliki_report_submit = тялото на Р1 (razliki-report-submit-schema.sql)
        + само двете нови колони в insert-а на бланката;
     4. razliki_bs_line_close: една plpgsql функция без EXCEPTION / COMMIT,
        DEFINER + search_path, EXECUTE само service_role, бял списък на
        колоните, само 'between_stores', status винаги 'received', ред вече
        'received' → null, бланката FOR UPDATE, БЕЗ email_pending;
     5. rollback: drop на функцията, тялото на Р1 буква по буква, ПРЕДИ
        drop на колоните; drop на 3-те CHECK, индекса и 11-те колони; без
        delete на редове;
     6. repo.ts вика точно тези имена и параметри; data — ключът и трите
        обекта (решение 7), без презапис; zhivko-opashka — 11-те колони и
        новата стойност на direction.

   Мутационна проверка (16.12.2026, сесия razliki-mo1a; всеки мутант — върху
   файла в worktree-а, после върнат и сверен с cmp; чистият код — exit 0 и в
   двата; всеки мутант — exit 1 на поне единия; Deno = цялата папка
   razliki-api, 51 теста):
     М1  rules   отговор на изпращача и при ескалиран ред     → Deno 1 failed
     М2  rules   регионален без обхвата                        → Deno 2 failed
     М3  handler bs_close без „само ескалиран“                 → Deno 1 failed
     М4  rules   „Не съм съгласен“ без коментар                → Deno 1 failed
     М5  rules   без ключа за пилота                           → Deno 1 failed
     М6  rules   изпращач = получател                          → Deno 1 failed
     М7  handler отговор с безусловен запис (без „is null“)    → Deno 5 failed
     М8  rules   регионалният на изпращача отговаря (реш. 4)   → Deno 1 failed
     М9  rules   товар без сверка на изпращача                 → Deno 1 failed
     М10 SQL     razliki_bs_line_close вдига email_pending     → този тест 1 ❌
     М11 SQL     CHECK без 'keep'                              → този тест 1 ❌
     М12 SQL     rollback без тялото на Р1                     → този тест 1 ❌
   Оцелели: няма. В първия кръг М1 оцеля — условният запис („… is null“)
   хващаше ескалирания ред и без правилото; добавен е брояч на опитите за
   запис (отказът трябва да е от правилото), кръгът е пуснат наново.

   Пускане:  node tests/razliki-mo1a-schema.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = process.argv[2] || path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r/g, '');
const SQL = rd('razliki-mo1a-schema.sql');
const DOWN = rd('razliki-mo1a-schema-down.sql');
const DATA = rd('razliki-mo1a-data.sql');
const R1 = rd('razliki-report-submit-schema.sql');
const REPO = rd('supabase/functions/razliki-api/repo.ts');
const RULES = rd('supabase/functions/razliki-api/rules.js');
const ZH = rd('zhivko-opashka.md');
const code = s => s.split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
const C = code(SQL), CD = code(DOWN);
function fnOf(src, name) {
  const i = src.indexOf('create or replace function public.' + name + '(');
  if (i < 0) return '';
  const j = src.indexOf('$$;', i);
  return src.slice(i, j + 3);
}
function arrOf(name) {
  const m = RULES.match(new RegExp('var ' + name + ' = (\\[[^\\]]*\\])'));
  return m ? JSON.parse(m[1].replace(/'/g, '"')) : null;
}
function checkVals(col) {
  const m = C.match(new RegExp('check \\(' + col + ' in \\(([^)]*)\\)\\)'));
  return m ? m[1].split(',').map(s => s.trim().replace(/^'|'$/g, '')) : null;
}

section('1. Колони, индекс, без FK, без CHECK по direction');
const REP_COLS = [['transfer_id', 'uuid'], ['transfer_cargo_id', 'uuid']];
const LINE_COLS = [['sender_response', 'text'], ['sender_response_by', 'text'], ['sender_response_at', 'timestamptz'],
  ['sender_response_comment', 'text'], ['receiver_confirm', 'text'], ['receiver_confirm_by', 'text'],
  ['receiver_confirm_at', 'timestamptz'], ['escalated_at', 'timestamptz'], ['escalation_reason', 'text']];
const repAlter = (C.match(/alter table public\.differences_reports\s+([\s\S]*?);/) || [])[1] || '';
const lineAlter = (C.match(/alter table public\.stock_differences\s+(add column[\s\S]*?);/) || [])[1] || '';
REP_COLS.forEach(([c, t]) => ok('differences_reports.' + c + ' ' + t + ' null', new RegExp('add column ' + c + ' ' + t + ' null\\b').test(repAlter)));
LINE_COLS.forEach(([c, t]) => ok('stock_differences.' + c + ' ' + t + ' null', new RegExp('add column ' + c + ' ' + t + ' null\\b').test(lineAlter)));
ok('точно 2 + 9 нови колони', (repAlter.match(/add column/g) || []).length === 2 && (lineAlter.match(/add column/g) || []).length === 9);
ok('без not null / default в новите колони', !/not null|default/i.test(repAlter + lineAlter));
ok('без FK (references)', !/references/i.test(C));
ok('индекс по transfer_id', /create index differences_reports_transfer_id_idx\s+on public\.differences_reports \(transfer_id\) where transfer_id is not null;/.test(C));
ok('CHECK по direction няма', !/check\s*\(\s*direction/i.test(C));

section('2. CHECK-овете = rules.js');
const sv = arrOf('RZ_BS_SENDER_VALUES'), cv = arrOf('RZ_BS_CONFIRM_VALUES');
ok('RZ_BS_SENDER_VALUES е прочетен', Array.isArray(sv) && sv.length === 5);
ok('sender_response CHECK = RZ_BS_SENDER_VALUES', JSON.stringify(checkVals('sender_response')) === JSON.stringify(sv));
ok('receiver_confirm CHECK = RZ_BS_CONFIRM_VALUES', JSON.stringify(checkVals('receiver_confirm')) === JSON.stringify(cv));
ok('escalation_reason CHECK = deadline, disagree', JSON.stringify(checkVals('escalation_reason')) === '["deadline","disagree"]');
const byCat = RULES.match(/var RZ_BS_SENDER_BY_CAT = \{([\s\S]*?)\n\};/);
const catVals = byCat ? (byCat[1].match(/'([a-z_]+)'/g) || []).map(s => s.replace(/'/g, '')) : [];
ok('всеки бутон по категория е в CHECK', catVals.length === 9 && catVals.every(v => sv.indexOf(v) >= 0));
ok('всяка стойност в CHECK има бутон', sv.every(v => catVals.indexOf(v) >= 0));
ok('имена на ограниченията', ['sender_response', 'receiver_confirm', 'escalation_reason'].every(c => C.indexOf('add constraint stock_differences_' + c + '_check') >= 0));

section('3. razliki_report_submit = Р1 + двете колони');
const SUB = fnOf(C, 'razliki_report_submit'), SUB_R1 = fnOf(code(R1), 'razliki_report_submit');
ok('двете тела са намерени', !!SUB && !!SUB_R1);
const strip = s => s
  .replace(',\n     transfer_id, transfer_cargo_id)', ')')
  .replace(', false,\n         x.transfer_id, x.transfer_cargo_id\n', ', false\n');
ok('без двете добавки — буква по буква Р1', strip(SUB) === SUB_R1);
ok('insert на бланката с transfer_id, transfer_cargo_id', /reviewed,\s+transfer_id, transfer_cargo_id\)/.test(SUB) && /x\.transfer_id, x\.transfer_cargo_id/.test(SUB));
ok('EXECUTE: revoke + grant service_role', /revoke execute on function public\.razliki_report_submit\(jsonb, jsonb\) from public, anon, authenticated;/.test(C) &&
  /grant execute on function public\.razliki_report_submit\(jsonb, jsonb\) to service_role;/.test(C));

section('4. razliki_bs_line_close');
const CL = fnOf(C, 'razliki_bs_line_close');
ok('намерена', !!CL);
ok('language plpgsql, security definer, search_path', /language plpgsql/.test(CL) && /security definer/.test(CL) && /set search_path = public, pg_temp/.test(CL));
ok('без EXCEPTION, без commit / rollback', !/\bexception\s+when\b/i.test(CL) && !/\b(commit|rollback)\s*;/i.test(CL));
ok('status трябва да е received', /\(p_patch->>'status'\) is distinct from 'received'/.test(CL) && /status\s+= 'received',/.test(CL));
const wl = (CL.match(/where k not in \(([\s\S]*?)\)\) then/) || [])[1] || '';
const wlCols = (wl.match(/'([a-z_]+)'/g) || []).map(s => s.replace(/'/g, ''));
ok('бял списък — точно 9 колони', JSON.stringify(wlCols) === JSON.stringify(['status', 'completed_by', 'completed_at', 'receiver_confirm', 'receiver_confirm_by', 'receiver_confirm_at', 'resolution_comment', 'resolved_by', 'resolved_at']));
ok('само between_stores', /v_dir is distinct from 'between_stores'/.test(CL));
ok('ред вече received → null', /where t\.id = p_line_id and t\.status is distinct from 'received'/.test(CL) && /if not found then\s+return null;/.test(CL));
ok('бланката FOR UPDATE преди реда', CL.indexOf('for update') > 0 && CL.indexOf('for update') < CL.indexOf('update public.stock_differences t set'));
ok('ред + бланка в същото тяло', /update public\.stock_differences t set[\s\S]*update public\.differences_reports d set reviewed = true/.test(CL));
ok('БЕЗ email_pending', !/email_pending/.test(CL));
ok('EXECUTE: revoke + grant service_role', /revoke execute on function public\.razliki_bs_line_close\(uuid, jsonb\) from public, anon, authenticated;/.test(C) &&
  /grant execute on function public\.razliki_bs_line_close\(uuid, jsonb\) to service_role;/.test(C));

section('5. Rollback');
ok('drop на razliki_bs_line_close', /drop function if exists public\.razliki_bs_line_close\(uuid, jsonb\);/.test(CD));
ok('razliki_report_submit — тялото на Р1 буква по буква', fnOf(CD, 'razliki_report_submit') === SUB_R1);
ok('Р1 тялото е ПРЕДИ drop на колоните', CD.indexOf('create or replace function public.razliki_report_submit') < CD.indexOf('drop column if exists transfer_id'));
REP_COLS.concat(LINE_COLS).forEach(([c]) => ok('drop column ' + c, new RegExp('drop column if exists ' + c + '[,;]').test(CD)));
['sender_response', 'receiver_confirm', 'escalation_reason'].forEach(c => ok('drop constraint ' + c, CD.indexOf('drop constraint if exists stock_differences_' + c + '_check') >= 0));
ok('drop index', /drop index if exists public\.differences_reports_transfer_id_idx;/.test(CD));
ok('без delete на редове', !/\bdelete\s+from\b/i.test(CD));

section('6. repo.ts, data, огледалото');
ok('repo: BS_CLOSE_RPC = razliki_bs_line_close', /export const BS_CLOSE_RPC = "razliki_bs_line_close";/.test(REPO));
ok('repo: параметри p_line_id, p_patch', /db\.rpc\(BS_CLOSE_RPC, \{ p_line_id: id, p_patch: patch \}\)/.test(REPO));
ok('repo: USER_COLS без хешове, с is_regional / notify_groups',
  /USER_COLS = "id,email,display_name,role,store_name,assigned_stores,active,is_regional,notify_groups";/.test(REPO) &&
  !/password|pin_hash/.test((REPO.match(/USER_COLS = "([^"]*)"/) || [])[1] || 'password'));
const key = (RULES.match(/var RZ_BS_KEY = '([^']+)'/) || [])[1];
ok('ключът в rules.js = between_stores_stores', key === 'between_stores_stores');
const CDATA = code(DATA);
ok('data: insert на ключа с трите обекта', /values \('between_stores_stores', 'Търговище,Сливен,Кърджали'/.test(CDATA));
ok('data: on conflict do nothing (без презапис)', /on conflict \(key\) do nothing/.test(CDATA));
ok('data: само app_settings', !/stock_differences|differences_reports|alter |create /i.test(CDATA));
const zq = ZH.slice(ZH.indexOf('Чака изпращане'));
REP_COLS.concat(LINE_COLS).forEach(([c]) => ok('zhivko-opashka: ' + c, zq.indexOf(c) >= 0));
ok('zhivko-opashka: нова стойност на direction between_stores', /direction[^\n]*between_stores|between_stores[^\n]*direction/.test(zq));

report();
