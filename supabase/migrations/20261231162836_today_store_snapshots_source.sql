-- today-store-snapshots-source-schema.sql — „Днес“: кой е записал процента в снимката по обект (31.12.2026, сесия dnes-vecherna-snimka).
-- Rollback: today-store-snapshots-source-schema-down.sql.
-- Миграция today_store_snapshots_source, версия 20261231162836, приложена 31.12.2026 (apply_migration) — ПРЕДИ деплоя на send-scheduled-report и push на today.js.
-- Проверено след нея: pct_source text, NULL, без default; anon — select / insert / update, без delete; mirror_reader — само select;
-- authenticated — без права; 21 реда, всички с null; старите 11 колони са без промяна (md5 преди = след).
--
-- pct_source — кой е писал pct / done / total / missed:
--   'dnes'   — таб „Днес“ (последното отваряне за деня);
--   'report' — вечерният дневен отчет (send-scheduled-report, цялата верига). Окончателно: „Днес“ вече не пипа четирите колони за деня;
--   null     — редовете отпреди колоната и тези само с чакащи (складове, Сервиз Троян).
-- Без CHECK: стойностите ги пишат само today.js и едж функцията.
-- Правата са на ниво таблица (anon select / insert / update, mirror_reader select) и важат и за новата колона.
-- ЗАВАРЕНИ ДАННИ: колоната е NULL без default — нито един ред не става невалиден. Масово триене: няма.

alter table public.today_store_snapshots add column pct_source text;

comment on column public.today_store_snapshots.pct_source is
  'Кой е писал pct/done/total/missed: dnes (таб „Днес“) или report (вечерният отчет — окончателно). null = преди колоната или ред само с чакащи.';
