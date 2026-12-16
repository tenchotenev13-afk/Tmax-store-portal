-- razliki-mo1a-data.sql — ключът за пилота „Между обекти“ (16.12.2026, сесия
-- razliki-mo1a; решение 7 на Тенчо 16.12). ДАННИ, не схема — прилага се с
-- execute_sql СЛЕД razliki-mo1a-schema.sql и проверката ѝ.
-- Форматът е като minus_stores: имена на обекти, разделени със запетая.
-- razliki-api (repo.ts, BS_KEY) го чете при всяко подаване: обектът-получател
-- трябва да е в списъка. Липсващ ключ / празен → никой не може да подаде.
-- Публичен е за четене (app_settings — using (true) за anon) — имената на
-- обекти не са тайна.
-- Rollback: delete from public.app_settings where key = 'between_stores_stores';

insert into public.app_settings (key, value, updated_at, updated_by)
values ('between_stores_stores', 'Търговище,Сливен,Кърджали', now(), 'razliki-mo1a')
on conflict (key) do nothing
returning key, value;
