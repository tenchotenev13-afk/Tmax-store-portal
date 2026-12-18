-- razliki-r3b-revoke-delete-schema.sql — DELETE за anon / authenticated върху
-- differences_reports и stock_differences се отнема (18.12.2026, сесия razliki-r3b).
--
-- Защо: след Р3б браузърът не трие от двете таблици НИКЪДЕ — D22 (sdDelete),
-- D23 / D24 на обекта и D24 на admin минават през razliki-api (service ключ,
-- rpc). Правилото от 02.11.2026 (tests/delete-tables-whitelist.test.js): таблица
-- без триене от браузъра — без DELETE за публичния ключ. SELECT / INSERT /
-- UPDATE остават (3д — след Р4).
--
-- КОГА: ОТДЕЛНО и СЛЕД push-а на Р3б + вдигнатия portal_version + ≥ 20 мин
-- (отворен стар портал още вика sbDelete — с отнет DELETE той би получил
-- грешка вместо да трие; това е и целта, но не преди новият код да е при
-- хората). Не в една миграция с razliki-r3b-schema.sql.
--
-- Сверено (18.12.2026, MCP — само четене): anon и authenticated имат DELETE,
-- INSERT, SELECT, UPDATE и на двете; mirror_reader — SELECT; service_role —
-- всичко (не се пипа).
-- Огледало (Живко): нищо.

revoke delete on public.differences_reports from anon, authenticated;
revoke delete on public.stock_differences from anon, authenticated;

-- Проверка след прилагане (очаквано: DELETE го няма при anon / authenticated):
--   select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type)
--     from information_schema.role_table_grants
--    where table_schema = 'public' and table_name in ('differences_reports', 'stock_differences')
--      and grantee in ('anon', 'authenticated') group by 1, 2;

-- ROLLBACK (razliki-r3b-revoke-delete-schema-down.sql):
--   grant delete on public.differences_reports to anon, authenticated;
--   grant delete on public.stock_differences to anon, authenticated;
