-- audit-o4-fk-indexes-schema.sql — етап О4 от вътрешния одит (16.12.2026, сесия audit-o4)
--
-- Индекси на външните ключове без покриващ индекс (Supabase Advisor,
-- unindexed_foreign_keys: 34 находки на 16.12.2026 08:53 UTC).
-- Тук: 20 ключа. Извън обхвата: 14-те ключа на grafik_* — паралелна работа
-- по графика (4cf8896, dbed5b1); записани в claude/open/16-12-grafik-fk-indexes.md.
--
-- Проверено преди файла (само четене, 16.12.2026):
--   * колоната на всеки ключ — от pg_constraint.conkey, не по името; и 20-те
--     са с по ЕДНА колона;
--   * никой от 20-те не е покрит от валиден индекс с водещи колони = ключа
--     (Advisor не е остарял — изключени няма);
--   * няма съществуващ индекс със същите имена idx_<таблица>_<колона>.
--
-- Без CONCURRENTLY: apply_migration върви в транзакция, а таблиците са малки.
-- Най-голямата: kasa_storno — 9 484 реда, 5 208 kB общо (с индексите и TOAST).
-- Следват task_completions 8 942, minus_movements 5 847, supply_entries 5 478,
-- stock_differences 3 361, weekly_checklist 2 269; останалите под 400 реда.
-- Заключването (SHARE) трае части от секундата.
--
-- Наблюдение, НЕ действие — „неизползвани индекси“ от Advisor (не се трият:
-- статистиката е от неотдавна, отсъствие на употреба не е доказателство):
--   loading_list_photos_store_date_idx  (loading_list_photos)
--   loading_list_photos_stage_idx       (loading_list_photos)
--   idx_warranty_cards_store            (warranty_cards)
--   idx_product_catalog_name            (product_catalog)
--
-- Огледалото: индекси не се пращат на Живко (CLAUDE.md, „Схемни промени“) —
-- ред в zhivko-opashka.md няма.

create index if not exists idx_bulletin_tasks_bulletin_id             on public.bulletin_tasks (bulletin_id);
create index if not exists idx_contact_topics_contact_id              on public.contact_topics (contact_id);
create index if not exists idx_contacts_deputy_id                     on public.contacts (deputy_id);
create index if not exists idx_kasa_storno_client_order_id            on public.kasa_storno (client_order_id);
create index if not exists idx_minus_movements_reason_id              on public.minus_movements (reason_id);
create index if not exists idx_minus_movements_upload_id              on public.minus_movements (upload_id);
create index if not exists idx_notification_overrides_topic_key       on public.notification_overrides (topic_key);
create index if not exists idx_revaluation_codes_campaign_id          on public.revaluation_codes (campaign_id);
create index if not exists idx_revaluation_items_submission_id        on public.revaluation_items (submission_id);
create index if not exists idx_stock_diff_swaps_from_line_id          on public.stock_diff_swaps (from_line_id);
create index if not exists idx_stock_differences_report_id            on public.stock_differences (report_id);
create index if not exists idx_stock_differences_swap_id              on public.stock_differences (swap_id);
create index if not exists idx_storno_notes_report_id                 on public.storno_notes (report_id);
create index if not exists idx_supply_entries_template_id             on public.supply_entries (template_id);
create index if not exists idx_supply_template_items_template_id      on public.supply_template_items (template_id);
create index if not exists idx_task_completions_bulletin_id           on public.task_completions (bulletin_id);
create index if not exists idx_warranty_cards_brand_id                on public.warranty_cards (brand_id);
create index if not exists idx_warranty_cards_subcategory_id          on public.warranty_cards (subcategory_id);
create index if not exists idx_weekly_checklist_metric_key            on public.weekly_checklist (metric_key);
create index if not exists idx_weekly_checklist_responses_metric_key  on public.weekly_checklist_responses (metric_key);

-- ROLLBACK:
-- drop index if exists public.idx_bulletin_tasks_bulletin_id;
-- drop index if exists public.idx_contact_topics_contact_id;
-- drop index if exists public.idx_contacts_deputy_id;
-- drop index if exists public.idx_kasa_storno_client_order_id;
-- drop index if exists public.idx_minus_movements_reason_id;
-- drop index if exists public.idx_minus_movements_upload_id;
-- drop index if exists public.idx_notification_overrides_topic_key;
-- drop index if exists public.idx_revaluation_codes_campaign_id;
-- drop index if exists public.idx_revaluation_items_submission_id;
-- drop index if exists public.idx_stock_diff_swaps_from_line_id;
-- drop index if exists public.idx_stock_differences_report_id;
-- drop index if exists public.idx_stock_differences_swap_id;
-- drop index if exists public.idx_storno_notes_report_id;
-- drop index if exists public.idx_supply_entries_template_id;
-- drop index if exists public.idx_supply_template_items_template_id;
-- drop index if exists public.idx_task_completions_bulletin_id;
-- drop index if exists public.idx_warranty_cards_brand_id;
-- drop index if exists public.idx_warranty_cards_subcategory_id;
-- drop index if exists public.idx_weekly_checklist_metric_key;
-- drop index if exists public.idx_weekly_checklist_responses_metric_key;
