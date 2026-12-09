-- pallet-pickups-schema.sql — „Теглене на палети“, етап 1 (сесия pallets-pickup-1, 09.12.2026)
--
-- ЗАЩО. Теодор (24.11, 25.11) и Стефан Георгиев (24.11): снабдяването урежда
-- доставчик или логистичен склад да вземе празни палети от един или няколко
-- обекта. Днес това излиза в писмото от петък („Палети за прибиране“) като
-- необяснен спад. Етап 1 записва тегленето и обектът потвърждава „✅ Предадени“;
-- етап 2 (писмото приспада предадените) — НЕ сега.
--
-- Решения на Тенчо 09.12.2026:
-- - създават supply и admin (проверка в браузъра — palletsCanPickup в pallets.js);
-- - kind 'supplier' (destination = свободен текст) | 'warehouse'
--   (destination = един от LOGISTICS_WAREHOUSES в shared.js);
-- - редове по обекти, бройки по 5-те вида (същите ключове като
--   transport_pallets / PALLET_TYPES);
-- - статус reserved → done (всички редове предадени) | cancelled (отмяна,
--   НЕ триене). Редакция — докато нито един ред не е предаден.
-- НЕ е запис в „Трансфери“.
--
-- notify_error / notified_at — маркерът „известието не е пратено“ и кога е
-- тръгнало (както picking_shipments): паднало известие не изглежда успешно.
--
-- ПРАВА — по образеца на supply_store_notes (проверено в базата 09.12.2026:
-- RLS on, политики select/insert/update за anon, без delete). КОМПРОМИС:
-- anon ключът е общ, тоест „създават само supply/admin“ и „обектът отмята само
-- своя ред“ са проверки в клиента, не в базата. Прието: данните не са
-- чувствителни (бройки празни палети, име на доставчик/склад, превозвач).
-- DELETE за anon/authenticated няма (default privileges от 04.11.2026) — и
-- нарочно не се дава: отмяната е статус.
--
-- ПРИЛОЖЕНА: миграция pallet_pickups, версия 20261209135154 (09.12.2026). Сверено
-- в базата: двете таблици, RLS on, политики select/insert/update за anon, без
-- delete; anon/authenticated без DELETE (TRUNCATE остава от default privileges —
-- както при supply_store_notes); mirror_reader — SELECT + mirror_reader_select.
--
-- ЗАВАРЕНИ ДАННИ (правило 9): таблиците са нови — 0 засегнати реда.
-- ПОРЕДНОСТ: миграцията ПРЕДИ push на pallets.js.
--
-- Огледалото (mirror_reader) — в СЪЩАТА миграция: grant select + политика
-- mirror_reader_select, редове в tools/mirror-key/mirror-tables.txt и в
-- zhivko-opashka.md („Чака изпращане“).

create table public.pallet_pickups (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('supplier','warehouse')),
  destination text not null check (length(btrim(destination)) > 0),
  pickup_date date not null,
  transport_note text,
  status text not null default 'reserved' check (status in ('reserved','done','cancelled')),
  note text,
  notify_error text,
  notified_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  updated_by text,
  updated_at timestamptz not null default now()
);

create table public.pallet_pickup_lines (
  id uuid primary key default gen_random_uuid(),
  pickup_id uuid not null references public.pallet_pickups(id) on delete cascade,
  store_name text not null,
  euro_pallets integer not null default 0 check (euro_pallets >= 0),
  small_pallets integer not null default 0 check (small_pallets >= 0),
  nonstandard_pallets integer not null default 0 check (nonstandard_pallets >= 0),
  grate_pallets integer not null default 0 check (grate_pallets >= 0),
  bilka_pallets integer not null default 0 check (bilka_pallets >= 0),
  handed_over boolean not null default false,
  handed_by text,
  handed_at timestamptz,
  constraint pallet_pickup_lines_uq unique (pickup_id, store_name)
);

create index pallet_pickup_lines_store_idx on public.pallet_pickup_lines (store_name);
create index pallet_pickups_status_idx on public.pallet_pickups (status, pickup_date);

comment on table public.pallet_pickups is
  'Палети: теглене от доставчик / логистичен склад (създава supply/admin). Статус reserved/done/cancelled; не се трие.';
comment on table public.pallet_pickup_lines is
  'Палети: ред на тегленето по обект — бройки по 5-те вида; обектът отмята handed_over.';

alter table public.pallet_pickups enable row level security;
create policy pallet_pickups_select on public.pallet_pickups for select to anon using (true);
create policy pallet_pickups_insert on public.pallet_pickups for insert to anon with check (true);
create policy pallet_pickups_update on public.pallet_pickups for update to anon using (true) with check (true);

alter table public.pallet_pickup_lines enable row level security;
create policy pallet_pickup_lines_select on public.pallet_pickup_lines for select to anon using (true);
create policy pallet_pickup_lines_insert on public.pallet_pickup_lines for insert to anon with check (true);
create policy pallet_pickup_lines_update on public.pallet_pickup_lines for update to anon using (true) with check (true);

grant select on public.pallet_pickups to mirror_reader;
create policy mirror_reader_select on public.pallet_pickups for select to mirror_reader using (true);
grant select on public.pallet_pickup_lines to mirror_reader;
create policy mirror_reader_select on public.pallet_pickup_lines for select to mirror_reader using (true);

-- ROLLBACK (без данни за пазене в етап 1; при данни — първо износ):
-- drop table public.pallet_pickup_lines;
-- drop table public.pallet_pickups;
