-- catalog-prices-execute-schema.sql — EXECUTE на catalog_set_sale_prices само за
-- service_role (09.12.2026, сесия spravochnici-s2; етап С2 от
-- claude/spravochnici-razliki-dizajn.md, решение 5 на Тенчо 09.12).
-- ПРИЛОЖЕНА 14.12.2026 (сесия zatvaryane-3d-14-12, версия 20261214073228,
-- веднага след catalog-3d-schema.sql); след нея proacl =
-- {postgres=X/postgres,service_role=X/postgres}. Условието беше: САМО след:
-- деплой на spravochnici-api с catalog_prices_batch → push на
-- admin.js → сверка на Pages → вдигнат portal_version (≥ 20 мин) → проверка,
-- че отворените портали са на новия код. Преди това старият admin.js вика
-- rpc/catalog_set_sale_prices с публичния ключ и би загубил цените.
-- Rollback: catalog-prices-execute-schema-down.sql.
--
-- Сверено преди миграцията (09.12.2026, PostgreSQL 17.6, MCP — само четене):
--   * catalog_set_sale_prices(jsonb, timestamptz) — SECURITY INVOKER,
--     search_path=public, owner postgres; ACL
--     {=X/postgres, postgres=X/postgres, anon=X/postgres,
--      authenticated=X/postgres, service_role=X/postgres}.
--     Водещото `=X/` е EXECUTE на PUBLIC — revoke само от anon/authenticated
--     не върши нищо (CLAUDE.md, „Сигурност“), затова и `from public`.
--   * Други функции, които я викат: 0; pg_cron задачи: 0. Едж функции: само
--     spravochnici-api (repo.ts, PRICES_RPC — със service ключа).
--   * service_role има изричен `service_role=X/postgres` — остава.
--
-- Огледало (Живко): нищо — само права на функция, без таблица / колона / статус.

revoke execute on function public.catalog_set_sale_prices(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.catalog_set_sale_prices(jsonb, timestamptz) to service_role;

-- Проверка след прилагане (очаквано: {postgres=X/postgres,service_role=X/postgres}):
--   select proacl::text from pg_proc where proname = 'catalog_set_sale_prices';
