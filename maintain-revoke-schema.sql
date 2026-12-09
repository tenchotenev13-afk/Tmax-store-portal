-- maintain-revoke-schema.sql — MAINTAIN за публичния ключ (09.12.2026, сесия maintain-revoke)
-- Етап „М“ от claude/spravochnici-razliki-dizajn.md; точка
-- claude/open/28-11-anon-maintain-grant.md; решение на Тенчо 09.12 (т.11).
-- Приложена 09.12.2026 през apply_migration: `maintain_revoke`, версия 20261209160153.
--
-- MAINTAIN (PG 17, `m` в ACL) = VACUUM, ANALYZE, REINDEX, CLUSTER,
-- REFRESH MATERIALIZED VIEW, LOCK TABLE. PostgREST не изпълнява нито една от
-- тях — правото е излишно за anon / authenticated. mirror_reader (0 обекта с
-- MAINTAIN), service_role и postgres не се пипат.
--
-- Сверено преди миграцията (09.12.2026, PostgreSQL 17.6, current_user postgres):
--   * public, relkind r/p/v/m/f: 126 обекта (125 r + 1 v); MAINTAIN за anon И
--     за authenticated имат точно 83 (82 таблици + изгледът
--     storage_files_index) — изброени долу поименно; всички с owner и grantor
--     postgres; PUBLIC няма MAINTAIN никъде; partitioned / материализирани
--     изгледи / foreign таблици в public няма;
--   * изгледът: на `v` MAINTAIN не дава практически нищо (VACUUM / LOCK върху
--     изглед няма смисъл), но `m` стои в relacl — маха се, за да е 0;
--   * pg_default_acl, таблици в public:
--       postgres       → anon / authenticated = arwDxtm  (с MAINTAIN, без DELETE от 04.11);
--       supabase_admin → anon / authenticated = arwdDxtm (с MAINTAIN);
--     глобален (за всички схеми) запис няма;
--   * кой ползва VACUUM / ANALYZE / REINDEX / CLUSTER / LOCK / REFRESH:
--     0 функции в public с такъв текст, 0 крон задачи, 0 материализирани
--     изгледа, 0 реда в postgres_logs за 24 ч, 0 попадения в .js / .ts / .ps1
--     на репото (портал, едж функции, tools/ на огледалото).
--
-- ГРАНИЦА (както DELETE на 04.11, default-privileges-delete-schema.sql):
-- записът в pg_default_acl за supabase_admin остава — postgres не може да го
-- промени (42501 „permission denied to change default privileges“). Засяга
-- само таблици, създадени от supabase_admin, не нашите миграции. Таблица,
-- създадена така, пак получава MAINTAIN за anon — виж я при сверката.
--
-- Rollback: maintain-revoke-schema-down.sql (връща MAINTAIN точно на същите 83
-- и записа за postgres). Ред за Живко няма — само права, без схема.

revoke maintain on public.app_settings from anon, authenticated;
revoke maintain on public.backup_log from anon, authenticated;
revoke maintain on public.backup_snapshots from anon, authenticated;
revoke maintain on public.bulletin_promotions from anon, authenticated;
revoke maintain on public.bulletin_tasks from anon, authenticated;
revoke maintain on public.bulletins from anon, authenticated;
revoke maintain on public.bus_routes from anon, authenticated;
revoke maintain on public.client_orders from anon, authenticated;
revoke maintain on public.companies from anon, authenticated;
revoke maintain on public.completions from anon, authenticated;
revoke maintain on public.contact_topics from anon, authenticated;
revoke maintain on public.contacts from anon, authenticated;
revoke maintain on public.differences_reports from anon, authenticated;
revoke maintain on public.documents from anon, authenticated;
revoke maintain on public.goods_transit from anon, authenticated;
revoke maintain on public.kasa_glavna from anon, authenticated;
revoke maintain on public.kasa_reports from anon, authenticated;
revoke maintain on public.kasa_storno from anon, authenticated;
revoke maintain on public.kasa_zoborot from anon, authenticated;
revoke maintain on public.loading_list_items from anon, authenticated;
revoke maintain on public.loading_list_photos from anon, authenticated;
revoke maintain on public.loading_list_products from anon, authenticated;
revoke maintain on public.loading_lists from anon, authenticated;
revoke maintain on public.minus_movements from anon, authenticated;
revoke maintain on public.minus_plants from anon, authenticated;
revoke maintain on public.minus_reasons from anon, authenticated;
revoke maintain on public.minus_uom_thresholds from anon, authenticated;
revoke maintain on public.minus_uploads from anon, authenticated;
revoke maintain on public.order_restrictions from anon, authenticated;
revoke maintain on public.pallet_pickup_lines from anon, authenticated;
revoke maintain on public.pallet_pickups from anon, authenticated;
revoke maintain on public.picking_batches from anon, authenticated;
revoke maintain on public.picking_lines from anon, authenticated;
revoke maintain on public.picking_pallet_items from anon, authenticated;
revoke maintain on public.picking_pallets from anon, authenticated;
revoke maintain on public.picking_shipments from anon, authenticated;
revoke maintain on public.problem_article_done from anon, authenticated;
revoke maintain on public.problem_articles from anon, authenticated;
revoke maintain on public.product_catalog from anon, authenticated;
revoke maintain on public.recipients from anon, authenticated;
revoke maintain on public.recurring_task_periods from anon, authenticated;
revoke maintain on public.recurring_task_skips from anon, authenticated;
revoke maintain on public.recurring_task_versions from anon, authenticated;
revoke maintain on public.recurring_tasks from anon, authenticated;
revoke maintain on public.report_snapshots from anon, authenticated;
revoke maintain on public.revaluation_campaigns from anon, authenticated;
revoke maintain on public.revaluation_codes from anon, authenticated;
revoke maintain on public.revaluation_items from anon, authenticated;
revoke maintain on public.revaluation_submissions from anon, authenticated;
revoke maintain on public.revaluation_units from anon, authenticated;
revoke maintain on public.revision_schedule from anon, authenticated;
revoke maintain on public.route_templates from anon, authenticated;
revoke maintain on public.stock_diff_swaps from anon, authenticated;
revoke maintain on public.stock_differences from anon, authenticated;
revoke maintain on public.stock_returns from anon, authenticated;
revoke maintain on public.storage_files_index from anon, authenticated;
revoke maintain on public.stores from anon, authenticated;
revoke maintain on public.storno_note_replies from anon, authenticated;
revoke maintain on public.storno_notes from anon, authenticated;
revoke maintain on public.subtask_completions from anon, authenticated;
revoke maintain on public.supply_entries from anon, authenticated;
revoke maintain on public.supply_no_need from anon, authenticated;
revoke maintain on public.supply_store_notes from anon, authenticated;
revoke maintain on public.supply_template_items from anon, authenticated;
revoke maintain on public.supply_templates from anon, authenticated;
revoke maintain on public.task_completions from anon, authenticated;
revoke maintain on public.task_subtasks from anon, authenticated;
revoke maintain on public.transfer_cargo from anon, authenticated;
revoke maintain on public.transfer_cargo_events from anon, authenticated;
revoke maintain on public.transfers from anon, authenticated;
revoke maintain on public.transport_orders from anon, authenticated;
revoke maintain on public.transport_pallets from anon, authenticated;
revoke maintain on public.warranty_brands from anon, authenticated;
revoke maintain on public.warranty_entries from anon, authenticated;
revoke maintain on public.warranty_service_locations from anon, authenticated;
revoke maintain on public.warranty_subcategories from anon, authenticated;
revoke maintain on public.warranty_templates from anon, authenticated;
revoke maintain on public.weekly_checklist from anon, authenticated;
revoke maintain on public.weekly_checklist_freezes from anon, authenticated;
revoke maintain on public.weekly_checklist_metrics from anon, authenticated;
revoke maintain on public.weekly_checklist_responses from anon, authenticated;
revoke maintain on public.weekly_checklist_sends from anon, authenticated;
revoke maintain on public.weekly_checklist_snapshots from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke maintain on tables from anon, authenticated;
