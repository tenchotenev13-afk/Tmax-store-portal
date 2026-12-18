-- loading_shared_truck — копие на приложената миграция (20261218084604, 18.12.2026, сесия ll-obsht-kamion).
-- Огледало: loading-shared-truck-schema.sql в корена. Rollback: 20261218084604_loading_shared_truck_down.sql.
alter table public.loading_lists
  add column shared_truck_list_id uuid null
  references public.loading_lists(id) on delete set null;
