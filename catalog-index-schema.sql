-- catalog-index-schema.sql
-- Сесия catalog-index, 01.12.2026. Точка claude/open/28-11-product-catalog-500.md.
-- Цел: махане на 500-ките (statement_timeout=3s за anon, 57014) при четене на
-- product_catalog. САМО индекси + pg_trgm — без промяна в кода, правата и RLS.
--
-- Преди (01.12.2026, EXPLAIN (ANALYZE, BUFFERS) като anon, set local role anon):
--   - последната дата на качени продажни цени (admin.js vkpLoadStat,
--     report.js): select=sale_price_uploaded_at & not.is.null &
--     order=…desc & limit=1 → Seq Scan 107 496 реда + top-N sort,
--     3913 мс и 2222 мс (shared hit=3969 — всичко в кеша; бавно е от CPU);
--   - автодопълване (loading.js llAcFetch, revaluation.js — 3+ знака):
--     or=(sap_code.ilike.X*, product_name.ilike.*X*) & order=sap_code & limit=8
--     → Index Scan по pkey с филтър, 107 811 реда отхвърлени, 841 мс;
--   - търсене в Администрация (admin.js searchCatalog):
--     or=(sap_code.ilike.*X*, product_name.ilike.*X*) & limit=30 → Seq Scan, 477 мс.
--   Останалите заявки към таблицата са eq / in по sap_code (pkey) или
--   ean_code (btree) — покрити отпреди.
--
-- Индексите:
--   1) btree (sale_price_uploaded_at desc) where not null — за order desc
--      limit 1 и за HEAD count по eq на същата дата (vkpLoadStat);
--   2) GIN trigram за sap_code и product_name — „ilike '%X%'“ и „ilike 'X%'“
--      (btree по text с не-C колация не обслужва ilike). И двете колони, за да
--      може OR-ът да стане BitmapOr; с една от двете остава seq scan.
--      Под 3 знака trigram не помага (планерът сам минава на seq scan) — в
--      автодопълването минимумът е 3.
-- pg_trgm е в схема extensions (Advisor: extension_in_public), операторният
-- клас се пише с пълно име.
--
-- Без CONCURRENTLY: apply_migration е транзакция. Прилага се извън работно
-- време (след 20:00 / преди 7:30) — записът в каталога е блокиран за секундите
-- на индексирането (share lock), четенето не е.
-- Огледалото (Живко): индекси и разширения не се пращат — ред в опашката няма.

create extension if not exists pg_trgm with schema extensions;

create index if not exists product_catalog_sale_price_uploaded_at_idx
  on public.product_catalog (sale_price_uploaded_at desc)
  where sale_price_uploaded_at is not null;

create index if not exists product_catalog_sap_code_trgm_idx
  on public.product_catalog using gin (sap_code extensions.gin_trgm_ops);

create index if not exists product_catalog_product_name_trgm_idx
  on public.product_catalog using gin (product_name extensions.gin_trgm_ops);

-- ROLLBACK
-- drop index if exists public.product_catalog_product_name_trgm_idx;
-- drop index if exists public.product_catalog_sap_code_trgm_idx;
-- drop index if exists public.product_catalog_sale_price_uploaded_at_idx;
-- drop extension if exists pg_trgm;
--   ↑ последният ред САМО ако нищо друго не ползва pg_trgm (преди тази
--   миграция не е бил инсталиран). Проверка преди него:
--   select classid::regclass, objid from pg_depend where refobjid =
--   (select oid from pg_extension where extname = 'pg_trgm') and deptype = 'n';
--   — празно значи свободно. Без cascade.
