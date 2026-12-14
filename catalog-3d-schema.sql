-- SAP каталог (product_catalog), етап 3д (14.12.2026, сесия zatvaryane-3d-14-12).
-- Точката: claude/open/09-12-spravochnici-faza0-reshenia.md (С2 → 3д) и
-- ПРИЛОЖЕНА 14.12.2026 (apply_migration catalog_3d, версия 20261214073222).
-- claude/open/09-12-spravochnici-s2-live.md т.3. Заедно с
-- catalog-prices-execute-schema.sql (EXECUTE на catalog_set_sale_prices) —
-- отделна миграция, прилага се веднага след тази.
--
-- anon / authenticated губят записа върху product_catalog; падат
-- portal_insert / portal_update / portal_delete. ЧЕТЕНЕТО ОСТАВА (решение 2):
-- SELECT + portal_select — kasa.js, loading.js, minusi.js, revaluation.js,
-- report.js, shared.js, stock-differences.js и admin.js четат с публичния ключ.
-- Записите (артикул, импорт, цени VKP2) — само през spravochnici-api (С2).
--
-- Сверено преди миграцията (14.12.2026, MCP — само четене):
--   * edge_logs 24 ч: браузър — само GET 200 (+ OPTIONS); TemaxMirrorSync —
--     GET. Чатът: 0 POST / PATCH / DELETE от браузър 09.12–14.12 и 0
--     заявки към /rest/v1/rpc/catalog_set_sale_prices.
--   * браузърният код: 0 sbPost / sbPatch / sbDelete / URL-запис към
--     product_catalog; 0 „rpc/catalog_set_sale_prices“ в кода (само коментар).
--   * pg_proc: само catalog_set_sale_prices (SECURITY INVOKER — вика я
--     spravochnici-api със service ключа); 0 изгледа; 0 тригера.
--
-- Права ПРЕДИ (точно това връща rollback-ът, catalog-3d-schema-down.sql):
--   product_catalog: anon / authenticated = arwd; политики portal_insert /
--   portal_update / portal_delete (дословно в rollback-а).
-- Не се пипат: SELECT, portal_select, mirror_reader, postgres, service_role.
-- Ред за Живко няма.

revoke insert, update, delete, truncate, references, trigger on public.product_catalog from anon, authenticated;
drop policy portal_insert on public.product_catalog;
drop policy portal_update on public.product_catalog;
drop policy portal_delete on public.product_catalog;
