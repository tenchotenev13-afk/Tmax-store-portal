-- supply-orders-schema.sql — Зареждане: „поръчано“ от Снабдяването по обект и артикул, етап 1
-- (искане на Полина Великова 23.12; решения на Тенчо 27.12.2026; сесия zarezhdane-poracheno-1).
-- Rollback: supply-orders-schema-down.sql.
--
-- ПРИЛОЖЕНА 27.12.2026 (apply_migration supply_orders, версия 20261227100617), ПРЕДИ push на supply.js:
-- таблицата се чете при отваряне на таба. Огледало — supabase/migrations/. Сверено в живата база: колони,
-- ограничения, индексът за дубликат, RLS; anon без DELETE / TRUNCATE, UPDATE само по 9 колони; mirror_reader чете.
--
-- ЗАЩО. Полина пише поръчаното като свободен текст (supply_store_notes) и обектът заявява същото
-- повторно: от 20 артикула, поръчани в седмицата на 30.11, 11 са заявени пак на 07.12.
-- Един ред = артикул × обект × седмица × ИЗТОЧНИК: един артикул идва и от склад, и от доставчик
-- (5 от бележките ѝ), затова източникът е на реда, не на артикула. Свободният коментар остава.
--
--   source_kind / source_name — 'warehouse' + точното stores.name на логистичния склад
--     (LOGISTICS_WAREHOUSES в shared.js) | 'supplier' + име на доставчика (К2, ЕМСА, друг).
--   week_start  — понеделникът на седмицата, избрана в обобщението на ЦО.
--   arrived_*   — обектът е натиснал „✓ Пристигна“.
--   closed_*    — Снабдяването е отказало реда (сгрешен / няма да дойде). Вместо триене.
-- Неприключен = arrived_at и closed_at са null. Обектът спира да го вижда и 28 дни след week_start
-- (SUPPLY_ORD_WEEKS в supply.js) — това е само показване, базата не се променя.
--
-- ДУБЛИКАТ: частичен уникален индекс само върху неприключените — след „Пристигна“ или отказ същата
-- поръчка може да се въведе пак в същата седмица.
--
-- ПРАВА. Като supply_store_notes (anon: select / insert / update, без delete), но UPDATE е само по
-- колони: обект, артикул, седмица, източник и автор не се сменят след записа. КОМПРОМИС: anon ключът
-- е общ, затова „пише само supply / admin“ и „обектът отбелязва само своето“ са проверки в клиента.
--
-- ЗАВАРЕНИ ДАННИ (т.9): таблицата е нова — 0 засегнати реда. Масово триене: няма.

create table public.supply_orders (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.supply_templates(id),
  item_id uuid not null references public.supply_template_items(id),
  store_name text not null check (length(btrim(store_name)) > 0),
  week_start date not null check (extract(isodow from week_start) = 1),
  qty integer not null check (qty > 0),
  source_kind text not null check (source_kind in ('warehouse','supplier')),
  source_name text not null check (length(btrim(source_name)) > 0),
  expected_date date,
  note text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_by text,
  updated_at timestamptz not null default now(),
  arrived_at timestamptz,
  arrived_by text,
  closed_at timestamptz,
  closed_by text,
  constraint supply_orders_one_end check (arrived_at is null or closed_at is null)
);

create unique index supply_orders_open_uq
  on public.supply_orders (item_id, store_name, week_start, source_kind, lower(source_name))
  where arrived_at is null and closed_at is null;
create index supply_orders_store_week_idx on public.supply_orders (store_name, week_start);

comment on table public.supply_orders is
  'Зареждане: поръчано от Снабдяването — артикул × обект × седмица × източник. Неприключен = arrived_at и closed_at са null. Не се трие.';

alter table public.supply_orders enable row level security;
revoke all on public.supply_orders from anon, authenticated;
grant select, insert on public.supply_orders to anon;
grant update (qty, expected_date, note, updated_by, updated_at, arrived_at, arrived_by, closed_at, closed_by)
  on public.supply_orders to anon;
create policy supply_orders_select on public.supply_orders for select to anon using (true);
create policy supply_orders_insert on public.supply_orders for insert to anon with check (true);
create policy supply_orders_update on public.supply_orders for update to anon using (true) with check (true);

grant select on public.supply_orders to mirror_reader;
create policy mirror_reader_select on public.supply_orders for select to mirror_reader using (true);
