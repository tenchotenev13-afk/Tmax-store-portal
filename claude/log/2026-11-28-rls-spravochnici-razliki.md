# 28.11 — rls-spravochnici-razliki

- Миграции 2 и 3 от описа rls-15-opis: `rls-spravochnici-schema.sql` (8 справочника) и `rls-razliki-schema.sql` (differences_reports, stock_differences, stock_diff_swaps). RLS on, политики `portal_<команда>` using (true) само за командите с grant днес, `mirror_reader_select`, revoke TRUNCATE / REFERENCES / TRIGGER; MAINTAIN — непипнат (решение на Тенчо, `claude/open/28-11-anon-maintain-grant.md`). Код и тест — `9a4cb55`.
- Сверка преди: ACL anon/authenticated = arwdDxtm на 8 таблици, arwDxtm (без DELETE) на warranty_service_locations / warranty_templates / bulletin_promotions; DELETE_ALLOWED съвпада. stock_differences / stock_diff_swaps имат `anon_all_*` само за anon → там portal_* е само за authenticated (без дубликат).
- Миграция `rls_spravochnici` — версия **20261128140321**; `rls_razliki` — версия **20261128141134** (28.11.2026, ≈16:03 и 16:11 София). След всяка, като anon (отменено): SELECT = postgres, I/U/D с row_count 1, upsert и rpc catalog_set_sale_prices, тригерите stock_diff_sync_*, checklist_portal_values — като postgres; TRUNCATE → 42501; mirror_reader = postgres.
- edge_logs: справочниците 14:03–14:21 UTC и Разлики 10 мин на ~2 мин (348 заявки) — само 200, без 401/403/500; TemaxMirrorSync — 200. Advisor 14:21: `rls_disabled_in_public` — празно.
- product_catalog 500-ките: statement_timeout 3 с на anon (seq scan по sale_price_uploaded_at / ilike), не RLS — `claude/open/28-11-product-catalog-500.md`.
- Без нов ред за Живко (без нови колони / таблици / статуси).
- Тест: `tests/rls-spravochnici-razliki-schema.test.js` 44/0, 15 мутанта падат.
