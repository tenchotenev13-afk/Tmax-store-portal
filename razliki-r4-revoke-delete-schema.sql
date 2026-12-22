-- razliki-r4-revoke-delete-schema.sql — DELETE за anon / authenticated върху
-- stock_diff_swaps се отнема (18.12.2026, сесия razliki-r4).
--
-- Защо: след Р4 браузърът не трие от stock_diff_swaps НИКЪДЕ — D26 „✖ Развържи“
-- (sdUnlinkSwap) минава през razliki-api (rpc razliki_swap_unlink, service ключ).
-- Правилото от 02.11.2026 (tests/delete-tables-whitelist.test.js): таблица без
-- триене от браузъра — без DELETE за публичния ключ. SELECT / INSERT / UPDATE
-- остават (3д за трите таблици на Разлики — след Р4).
--
-- КОГА: ОТДЕЛНО и СЛЕД push-а на Р4 + вдигнатия portal_version + ≥ 20 мин и по
-- правилото на 3д (2 работни дни без DELETE от браузъра към stock_diff_swaps в
-- edge_logs). Не в една миграция с razliki-r4-schema.sql.
--
-- Сверено (18.12.2026, MCP — само четене): anon и authenticated имат DELETE,
-- INSERT, SELECT, UPDATE; mirror_reader — SELECT; service_role — всичко (не се пипа).
-- Огледало (Живко): нищо.

revoke delete on public.stock_diff_swaps from anon, authenticated;

-- Проверка след прилагане (очаквано: DELETE го няма при anon / authenticated):
--   select grantee, string_agg(privilege_type, ',' order by privilege_type)
--     from information_schema.role_table_grants
--    where table_schema = 'public' and table_name = 'stock_diff_swaps'
--      and grantee in ('anon', 'authenticated') group by 1;

-- ROLLBACK (razliki-r4-revoke-delete-schema-down.sql):
--   grant delete on public.stock_diff_swaps to anon, authenticated;
