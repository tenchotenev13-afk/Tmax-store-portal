-- audit-o6-truncate-schema-down.sql
-- Rollback на audit-o6-truncate-schema.sql: връща ТОЧНО правата отпреди
-- (сверка 16.12.2026) — по имена, не „all tables“, за да не даде нищо на
-- таблица, която ги нямаше (grafik_*, kasa_*, справочниците, Разлики …).

-- TRUNCATE + REFERENCES + TRIGGER — 62 таблици
grant truncate, references, trigger on
  public.app_settings, public.backup_log, public.backup_snapshots,
  public.bulletin_tasks, public.bulletins, public.bus_routes,
  public.client_orders, public.completions, public.contact_topics,
  public.contacts, public.documents, public.goods_transit,
  public.loading_list_items, public.loading_list_photos,
  public.loading_list_products, public.loading_lists,
  public.minus_movements, public.minus_plants, public.minus_reasons,
  public.minus_uom_thresholds, public.minus_uploads,
  public.pallet_pickup_lines, public.pallet_pickups,
  public.picking_batches, public.picking_lines, public.picking_pallet_items,
  public.picking_pallets, public.picking_shipments, public.recipients,
  public.recurring_task_periods, public.recurring_task_skips,
  public.recurring_task_versions, public.recurring_tasks,
  public.report_snapshots, public.revaluation_campaigns,
  public.revaluation_codes, public.revaluation_items,
  public.revaluation_submissions, public.revaluation_units,
  public.revision_schedule, public.route_templates, public.stock_returns,
  public.stores, public.storno_note_replies, public.storno_notes,
  public.subtask_completions, public.supply_entries, public.supply_no_need,
  public.supply_store_notes, public.supply_template_items,
  public.supply_templates, public.task_completions, public.task_subtasks,
  public.transfer_cargo, public.transfer_cargo_events, public.transfers,
  public.transport_orders, public.transport_pallets, public.weekly_checklist,
  public.weekly_checklist_metrics, public.weekly_checklist_responses,
  public.weekly_checklist_sends
  to anon, authenticated;

-- САМО REFERENCES + TRIGGER (TRUNCATE им е отнет по-рано) — 4 таблици
grant references, trigger on
  public.problem_article_done, public.problem_articles,
  public.weekly_checklist_freezes, public.weekly_checklist_snapshots
  to anon, authenticated;

-- Default privileges — както бяха (anon=arwDxt, authenticated=arwDxt)
alter default privileges for role postgres in schema public
  grant truncate, references, trigger on tables to anon, authenticated;
