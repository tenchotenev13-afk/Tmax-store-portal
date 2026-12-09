-- portal-version-data.sql — „Нова версия на портала“ (08.12.2026, сесия portal-version-refresh)
-- Нов ред в app_settings: key 'portal_version', стойност — ISO време на последното
-- „🔄 Обнови всички“ (или на ръчното вдигане след push, CLAUDE.md т.5). Порталът я
-- чете с публичния ключ при зареждане и на всеки 5 мин; при разлика презарежда
-- (или показва лента, ако има незаписана работа). Не е тайна — app_settings е
-- публично четим (28.09.2026). Записът е САМО през admin-users
-- (action 'portal_version_bump', админски пропуск) — anon не получава нищо ново.
-- Схема няма → огледалото само взема реда (ред в zhivko-opashka „само данни“).
-- Предпазител: on conflict do nothing — съществуващ ред не се пипа.
-- ПРИЛОЖЕНА 08.12.2026 — миграция portal_version_data, версия 20261208203127;
-- редът: portal_version = 2026-12-08T20:31:27Z, updated_by portal-version-data.sql.

insert into public.app_settings (key, value, updated_at, updated_by)
values ('portal_version', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), now(), 'portal-version-data.sql')
on conflict (key) do nothing;

-- Проверка: select key, value, updated_at, updated_by from public.app_settings where key = 'portal_version';

-- ROLLBACK:
-- delete from public.app_settings where key = 'portal_version';
