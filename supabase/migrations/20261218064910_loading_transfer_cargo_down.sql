-- Rollback на loading_transfer_cargo (20261218064910). Махва връзките товарен лист ↔ Трансфери — необратимо за данните в колоните.
drop index if exists public.transfers_loading_list_uidx;
alter table public.transfers drop column if exists loading_list_id;
drop index if exists public.loading_list_items_transfer_cargo_uidx;
alter table public.loading_list_items drop column if exists transfer_cargo_id;
