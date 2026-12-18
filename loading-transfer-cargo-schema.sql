-- loading-transfer-cargo-schema.sql — сесия ll-chakashti-transferi (18.12.2026)
--
-- Товар от Трансфери, който чака прехвърляне в логистичен склад, влиза в
-- товарния лист на склада (решение на Тенчо 18.12.2026: товарният лист е
-- мястото на склада).
--
--   loading_list_items.transfer_cargo_id — чакащият товар (звеното, което е
--     разтоварено в склада), добавен като ред в листа. Уникален: един товар
--     не може да е в два листа. При изпращане на листа клиентът създава
--     наследник в transfer_cargo (prev_cargo_id = това id).
--   transfers.loading_list_id — транспортът, създаден при изпращане на
--     листа: ЕДИН на лист.
--
-- Двете колони са nullable, без default; кодът ги чете само ако ги има,
-- затова миграцията може преди push-а. RLS/политиките на трите таблици не
-- се пипат: loading_list_items и transfers са с anon_all_* (for all, true),
-- тригерът assign_transfer_num раздава номера и при новия транспорт.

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

-- ── ROLLBACK ────────────────────────────────────────────────────────────────
-- drop index if exists public.transfers_loading_list_uidx;
-- alter table public.transfers drop column if exists loading_list_id;
-- drop index if exists public.loading_list_items_transfer_cargo_uidx;
-- alter table public.loading_list_items drop column if exists transfer_cargo_id;
