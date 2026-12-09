/* Т.5 (09.12.2026) — ЕГН в графика: миграцията и границите извън едж функцията.
   1. grafik-egn-schema.sql: таблицата grafik_staff_egn — само шифър (enc), RLS включен, revoke от
      public / anon / authenticated; без grant, без политика, без mirror_reader.
   2. Rollback-ът я маха.
   3. Огледалото не я тегли (mirror-tables.txt); браузърът не трие от нея (не е в DELETE_ALLOWED).
   4. Браузърът не стига до таблицата: нито един .js на портала не я споменава (данните — само през
      grafik-api); ключът GRAFIK_EGN_KEY не е в нито един файл извън egn.ts / теста на функцията.
   5. Едж функцията: ЕГН не се пише в лог (console.*) в egn.ts; чистото ЕГН излиза само от report_people.
   Поведението (маска, шифър, одит, импорт, „никъде другаде“) — в handler.test.ts („т.5 …“) и
   tests/grafik-ui.test.js (28в, 28г).
   node tests/grafik-egn-schema.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { section, report } = H;
const ok = (cond, name, extra) => H.ok(name, cond, extra);
const ROOT = path.resolve(process.argv[2] || '.');
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
// без коментарите и без текста в кавички (comment on … описва какво НЯМА — не е grant)
const sqlOnly = (t) => t.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n').replace(/'[^']*'/g, "''");

section('1–2. Миграцията и rollback-ът');
{
  const up = sqlOnly(rd('grafik-egn-schema.sql')), down = sqlOnly(rd('grafik-egn-schema-down.sql'));
  ok(/create table public\.grafik_staff_egn\s*\(/.test(up), 'нова таблица grafik_staff_egn');
  ok(/staff_id\s+uuid primary key references public\.grafik_staff\(id\) on delete cascade/.test(up), 'staff_id → grafik_staff, cascade');
  ok(/enc\s+text not null/.test(up) && !/\begn\s+(text|varchar|char|bigint|numeric)/i.test(up), 'само шифър (enc), без колона с чисто ЕГН');
  ok(/alter table public\.grafik_staff_egn enable row level security;/.test(up), 'RLS включен');
  ok(/revoke all on table public\.grafik_staff_egn from public, anon, authenticated;/.test(up), 'revoke от public, anon, authenticated');
  ok(!/\bgrant\b/i.test(up), 'без нито един grant');
  ok(!/create policy/i.test(up), 'без политика');
  ok(!/mirror_reader/i.test(up), 'без mirror_reader в SQL-а');
  ok(/drop table if exists public\.grafik_staff_egn;/.test(down), 'rollback: drop table');
}

section('3. Огледалото и DELETE');
{
  ok(rd('tools/mirror-key/mirror-tables.txt').split(/\r?\n/).indexOf('grafik_staff_egn') < 0, 'mirror-tables.txt — без grafik_staff_egn');
  ok(!/grafik_staff_egn/.test(rd('tests/delete-tables-whitelist.test.js')), 'не е в DELETE_ALLOWED');
  ok(/grafik_staff_egn/.test(rd('zhivko-opashka.md')) && /НЕ се огледава/.test(rd('zhivko-opashka.md')), 'опашката на Живко — редът със „НЕ се огледава“');
}

section('4. Браузърът не стига до таблицата; ключът — само в функцията');
{
  const js = fs.readdirSync(ROOT).filter((f) => /\.js$/.test(f));
  const hit = js.filter((f) => /grafik_staff_egn/.test(rd(f)));
  ok(hit.length === 0, 'нито един .js на портала не споменава grafik_staff_egn', hit.join(', '));
  const key = js.filter((f) => /GRAFIK_EGN_KEY/.test(rd(f)));
  ok(key.length === 0, 'GRAFIK_EGN_KEY — не в .js на портала', key.join(', '));
  const fn = path.join('supabase', 'functions', 'grafik-api');
  const keyFn = fs.readdirSync(path.join(ROOT, fn)).filter((f) => /GRAFIK_EGN_KEY/.test(rd(path.join(fn, f))));
  ok(keyFn.sort().join(',') === 'egn.ts,handler.test.ts', 'в функцията ключът се чете само в egn.ts (и тестовият — в handler.test.ts)', keyFn.join(','));
}

section('5. Едж функцията: без лог на ЕГН; чистото — само от report_people');
{
  const egn = rd('supabase/functions/grafik-api/egn.ts'), h = rd('supabase/functions/grafik-api/handler.ts');
  ok(!/console\./.test(egn), 'egn.ts — без console.*');
  ok(/import \{ egnClean, egnDecrypt, egnEncrypt, egnKey, egnMask, egnValid \} from "\.\/egn\.ts";/.test(h), 'handler.ts — ползва egn.ts');
  // Всяко дешифриране в handler.ts: маска (egn_list), сравнение (egn_import) или отчетът (report_people).
  const dec = h.split('\n').filter((l) => /egnDecrypt\(/.test(l) && !/^import/.test(l));
  ok(dec.length === 3, 'egnDecrypt — точно на 3 места', String(dec.length));
  const rp = h.slice(h.indexOf('case "report_people"'), h.indexOf('case "egn_list"'));
  ok(/egn\[e\.staff_id\] = v/.test(rp), 'чистото ЕГН — в отговора на report_people');
  const ls = h.slice(h.indexOf('case "egn_list"'), h.indexOf('case "egn_set"'));
  ok(/egn: v \? egnMask\(v\) : null/.test(ls), 'egn_list — само маска');
  ok(!/console\.[a-z]+\([^)]*egn/i.test(h), 'handler.ts — ЕГН не се пише в лог');
}

report();
