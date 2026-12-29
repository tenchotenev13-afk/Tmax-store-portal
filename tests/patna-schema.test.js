/* „ПЪТНА КНИЖКА“, ЕТАПИ 1 и 2а — схема, права, огледало, данни (24.12.2026,
   patna-etap1, patna-etap2a).

   1. patna-schema.sql: петте таблици — RLS, revoke all за anon/authenticated,
      без grant и без политика за тях; mirror_reader — само SELECT.
   2. patna_save_day: заключва колата, всички откази са преди първия запис,
      EXECUTE — само за service_role.
   3. rollback-ът маха всичко създадено; данните и техният rollback — едни и
      същи номера; номерата са на латиница (без заместителя).
   4. patna_import_raw и другите patna_* не се викат от портала; patna-api не
      чете patna_import_raw; „смяна на кола“ е еднаква в SQL и handler.ts.
   6. patna_fill_gap (етап 2а): заключва колата, отказите са преди записа, сверява
      и двата съседни км, съседите не се променят; EXECUTE — само service_role.
   7. patna_vehicles.home_city (patna-vid, 25.12.2026): само тази колона, NULL, без default;
      данните и rollback-ът им — една и съща кола; ред в опашката.
   8. patna_save_day след patna-save-day-locked (26.12.2026, patna-etap3): в заключен месец
      се пише само end_km на последния отворен запис; rollback-ът е старото тяло.
   5. Огледалото: петте таблици в mirror-tables.txt и в zhivko-opashka.md.

   9. Временна кола (29.12.2026): колоната, уникалността, данните, отказът на rollback-а.

   ГРАНИЦИ: чете файловете, не базата. Правилата на patna-api са в
   supabase/functions/patna-api/handler.test.ts (deno test, извън npm test).

   МУТАЦИИ (24.12.2026, чистият код — зелен): виж claude/log/2026-12-24-patna-etap1.md.

   Пускане:  node tests/patna-schema.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const active = f => read(f).split('\n').filter(l => !/^\s*--/.test(l)).join('\n');
const T = ['patna_vehicles', 'patna_entries', 'patna_months', 'patna_viewers', 'patna_import_raw'];
const SQL = active('patna-schema.sql');
const DDL = SQL.replace(/create function[\s\S]*?\$\$;/, '');
const DOWN = active('patna-schema-down.sql');

section('1. Таблици и права');
const created = (SQL.match(/create table public\.(\w+)/g) || []).map(s => s.split('.')[1]);
ok('точно петте таблици', JSON.stringify(created) === JSON.stringify(T), created.join(', '));
const list = '(' + T.map(t => 'public\\.' + t).join(', ') + ')';
ok('revoke all на петте от anon, authenticated', new RegExp('revoke all on ' + list + ' from anon, authenticated;').test(DDL));
T.forEach(t => {
  ok(t + ': RLS включен', DDL.includes('alter table public.' + t + ' enable row level security;'));
  ok(t + ': политика само за mirror_reader', DDL.includes('create policy mirror_reader_select on public.' + t + ' for select to mirror_reader using (true);'));
});
ok('точно пет политики', (SQL.match(/create policy/g) || []).length === 5);
const grants = SQL.match(/^grant .*$/gm) || [];
ok('само два grant-а: select → mirror_reader, execute → service_role', grants.length === 2 &&
  /^grant select on .* to mirror_reader;$/.test(grants[0]) && /^grant execute on function .* to service_role;$/.test(grants[1]), grants.join(' | '));
ok('RLS не се изключва никъде', !/disable row level security/.test(SQL));
ok('км: start_km > 0; end_km празен или ≥ start_km; една кола — един запис на ден',
  /check \(start_km > 0\)/.test(DDL) && /check \(end_km is null or end_km >= start_km\)/.test(DDL) && /unique \(vehicle_id, day\)/.test(DDL));

section('2. patna_save_day');
const FN = (/create function public\.patna_save_day[\s\S]*?\$\$;/.exec(SQL) || [''])[0];
const at = s => FN.indexOf(s);
ok('колата — for update, преди всичко', at('for update') > 0 && at('for update') < at('patna_months'));
const firstWrite = Math.min(at('update public.patna_entries'), at('insert into public.patna_entries'));
["'vehicle'", "'owner'", "'submitted'", "'exists'", "'km'", "'prev_submitted'"].forEach(b =>
  ok('отказ ' + b + ' — преди първия запис', at("'blocked', " + b) > 0 && at("'blocked', " + b) < firstWrite));
ok('EXECUTE е отнет от public, anon, authenticated', /revoke all on function public\.patna_save_day\([^)]*\) from public, anon, authenticated;/.test(SQL));
ok('не е security definer', !/security definer/.test(FN));

section('3. Rollback и данни');
T.forEach(t => ok('down маха ' + t, DOWN.includes('drop table if exists public.' + t + ';')));
ok('down маха функцията', /drop function if exists public\.patna_save_day\(bigint, date, integer, text, text\);/.test(DOWN));
const seed = active('patna-seed-data.sql'), seedDown = active('patna-seed-data-down.sql');
const plates = (seed.match(/^ {2}\('[^']+',/gm) || []).map(s => s.split("'")[1]);
ok('осем коли', plates.length === 8, plates.join(', '));
const cyr = plates.filter(p => !/^[A-Z0-9]+$/.test(p));
ok('номерата са на латиница (освен заместителя)', cyr.length === 1 && cyr[0] === 'ВРЕМЕННА-2026-08', cyr.join(', '));
ok('rollback-ът на данните — същите осем', plates.every(p => seedDown.includes("'" + p + "'")) &&
  (seedDown.split('plate in')[1].match(/'[^']+'/g) || []).length === 8);

section('4. Кой стига до данните');
const front = fs.readdirSync(ROOT).concat(fs.readdirSync(path.join(ROOT, 'patna')).map(f => 'patna/' + f)).filter(f => /\.(js|html)$/.test(f))
  .filter(f => /patna_(vehicles|entries|months|viewers|import_raw|save_day|fill_gap)/.test(read(f)));
ok('порталът и страницата patna/ не викат patna_* пряко', front.length === 0, front.join(', '));
const code = f => read('supabase/functions/patna-api/' + f).split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
ok('patna-api не чете patna_import_raw', !/patna_import_raw/.test(code('handler.ts') + code('repo.ts') + code('ocr.ts')));
const note = (/SWAP_NOTE = "([^"]+)"/.exec(code('handler.ts')) || [])[1];
ok('„смяна на кола“ — същият низ в SQL и handler.ts', !!note && FN.includes("<> '" + note + "'"), note);

section('5. Огледало');
const mirror = read('tools/mirror-key/mirror-tables.txt').split('\n');
const queue = read('zhivko-opashka.md');
T.forEach(t => {
  ok(t + ' — в mirror-tables.txt', mirror.includes(t));
  ok(t + ' — в zhivko-opashka.md', queue.includes('нова таблица ' + t + ' —'));
});

section('6. patna_fill_gap');
const GSQL = active('patna-fill-gap-schema.sql');
const gAt = s => GSQL.indexOf(s);
const gIns = gAt('insert into public.patna_entries');
ok('само нова функция — без таблици и колони', !/create table|alter table|drop /.test(GSQL) && (GSQL.match(/create function/g) || []).length === 1);
ok('колата — for update, преди всичко', gAt('for update') > 0 && gAt('for update') < gAt('patna_months'));
["'vehicle'", "'owner'", "'submitted'", "'exists'", "'no_gap'", "'gap_km'"].forEach(b =>
  ok('отказ ' + b + ' — преди записа', gAt("'blocked', " + b) > 0 && GSQL.lastIndexOf("'blocked', " + b) < gIns));
ok('сверява и двата км със съседите', GSQL.includes('p_start_km <> prev.end_km or p_end_km <> nxt.start_km'));
ok('един insert, без update и delete', (GSQL.match(/insert into/g) || []).length === 1 && !/update public|delete from/.test(GSQL));
ok('не е security definer; EXECUTE — само service_role', !/security definer/.test(GSQL) &&
  /revoke all on function public\.patna_fill_gap\([^)]*\) from public, anon, authenticated;/.test(GSQL) &&
  JSON.stringify((GSQL.match(/^grant .* to (\w+);$/gm) || []).map(l => l.split(' to ')[1])) === '["service_role;"]');
ok('down маха функцията', active('patna-fill-gap-schema-down.sql').includes('drop function if exists public.patna_fill_gap(bigint, date, integer, integer, text, text);'));

section('7. patna_vehicles.home_city');
const one = f => active(f).replace(/\s+/g, ' ').trim();
ok('точно една нова колона: text null, без default', one('patna-vehicles-home-city-schema.sql') === 'alter table public.patna_vehicles add column home_city text null;');
ok('down маха само нея', one('patna-vehicles-home-city-schema-down.sql') === 'alter table public.patna_vehicles drop column if exists home_city;');
const hd = one('patna-vehicles-home-city-data.sql'), hu = one('patna-vehicles-home-city-data-down.sql');
ok('данните: CB6257CP → Димитровград, само ако е празно', hd.startsWith("update public.patna_vehicles set home_city = 'Димитровград' where plate = 'CB6257CP' and home_city is null"));
ok('rollback-ът — същата кола, само нашата стойност', hu.startsWith("update public.patna_vehicles set home_city = null where plate = 'CB6257CP' and home_city = 'Димитровград'"));
ok('ред в zhivko-opashka.md', queue.includes('patna_vehicles.home_city — text, NULL, без default'));
ok('огледалото: SELECT е върху цялата таблица, не по колони', /^grant select on [^()]*public\.patna_vehicles[^()]* to mirror_reader;$/m.test(SQL));
ok('patna-api чете колоната', /const VEHICLE = "[^"]*\bhome_city\b/.test(code('repo.ts')));

section('8. patna_save_day — заключен предишен месец');
const LS = active('patna-save-day-locked-schema.sql'), LD = active('patna-save-day-locked-schema-down.sql');
const fnOf = s => (/create (?:or replace )?function public\.patna_save_day[\s\S]*?\$\$;/.exec(s) || [''])[0].replace('create or replace', 'create');
const LF = fnOf(LS), wsp = s => s.replace(/\s+/g, ' ').trim();
ok('rollback-ът е точно тялото от patna-schema.sql', !!LF && fnOf(LD) === FN);
const ups = LF.match(/update [\s\S]*?;/g) || [];
ok('един update: само end_km (и updated_at), само на предишния запис и само ако е празен', JSON.stringify(ups.filter(u => !/^update;/.test(u))) ===
  JSON.stringify(['update public.patna_entries set end_km = p_start_km, updated_at = now() where id = prev.id and end_km is null;']), ups.join(' | '));
ok('един insert, без delete; patna_months само се чете', (LF.match(/insert into/g) || []).length === 1 && !/delete from|(update|into) public\.patna_months/.test(LF));
const rest = FN.replace(/ {6}if exists \(select 1 from public\.patna_months m\n[\s\S]*?v_closed := prev\.day;\n/, '#');
ok('друго в тялото не е сменено', rest.includes('#') &&
  wsp(LF.replace(/ {6}update public[\s\S]*?end if;\n/, '#')) === wsp(rest));
ok('EXECUTE — само service_role', [LS, LD].every(s => /revoke all on function public\.patna_save_day\([^)]*\) from public, anon, authenticated;/.test(s) &&
  JSON.stringify(s.match(/^grant .*$/gm)) === '["grant execute on function public.patna_save_day(bigint, date, integer, text, text) to service_role;"]') && !/security definer/.test(LS));

section('9. Временна кола (patna-vehicles-temporary-schema.sql)');
const TU = one('patna-vehicles-temporary-schema.sql'), TD = one('patna-vehicles-temporary-schema-down.sql');
ok('един do блок: колона, махната уникалност по номер, нова по човек и номер', /^do \$mig\$.*\$mig\$;$/.test(TU) && TU.includes('add column temporary boolean not null default false;') &&
  TU.includes('drop constraint patna_vehicles_plate_key;') && TU.includes('create unique index patna_vehicles_owner_plate_key on public.patna_vehicles (lower(user_email), plate);'));
ok('данните: само ВРЕМЕННА-2026-08, точно един ред', (TU.match(/update public/g) || []).length === 1 && TU.includes("where plate = 'ВРЕМЕННА-2026-08'") && TU.includes('if n <> 1 then raise exception') && !TU.includes('B0112TA'));
ok('down: отказът при повторен номер е преди първата промяна', /^do \$mig\$.*\$mig\$;$/.test(TD) && TD.indexOf('Rollback отказан') > 0 && TD.indexOf('Rollback отказан') < TD.indexOf('drop index') && !/delete from|update public/.test(TD));
ok('down връща unique(plate) и маха колоната', TD.includes('add constraint patna_vehicles_plate_key unique (plate);') && TD.includes('drop column temporary;'));
ok('ред в zhivko-opashka.md', queue.includes('patna_vehicles.temporary — boolean, NOT NULL, default false') && /махни уникалността по plate/.test(queue));
ok('patna-api чете колоната', /const VEHICLE = "[^"]*\btemporary\b/.test(code('repo.ts')));

report();
