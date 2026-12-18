-- loading_transfer_cargo — копие на приложената миграция (20261218064910, 18.12.2026, сесия ll-chakashti-transferi).
-- Огледало: loading-transfer-cargo-schema.sql в корена. Rollback: 20261218064910_loading_transfer_cargo_down.sql.
alter table public.loading_list_items
  add column transfer_cargo_id uuid null
    references public.transfer_cargo(id) on delete set null;
create unique index loading_list_items_transfer_cargo_uidx
  on public.loading_list_items (transfer_cargo_id)
  where transfer_cargo_id is not null;
alter table public.transfers
  add column loading_list_id uuid null
    references public.loading_lists(id) on delete set null;
create unique index transfers_loading_list_uidx
  on public.transfers (loading_list_id)
  where loading_list_id is not null;
