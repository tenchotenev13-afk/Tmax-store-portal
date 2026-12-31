-- today-store-snapshots-source-schema.sql — „Днес“: кой е записал процента в снимката по обект (31.12.2026, сесия dnes-vecherna-snimka).
-- Rollback: today-store-snapshots-source-schema-down.sql.
-- Миграция today_store_snapshots_source — ОЩЕ НЕ Е ПРИЛОЖЕНА. Ред: миграция → деплой на send-scheduled-report → push на today.js.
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
