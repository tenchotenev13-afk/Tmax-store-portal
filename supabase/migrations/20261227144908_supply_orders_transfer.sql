-- supply-orders-transfer-schema.sql — Зареждане: „трансферът е направен“ върху supply_orders, етап 2
-- (искане на Полина Великова; решения на Тенчо 27.12.2026; сесия zarezhdane-sumator-2).
-- Rollback: supply-orders-transfer-schema-down.sql. Огледало — supabase/migrations/.
--
-- ПРИЛОЖЕНА 27.12.2026 (apply_migration supply_orders_transfer, версия 20261227144908), ПРЕДИ push на supply.js:
-- новият код чете трите колони. Сверено в живата база: колони, проверка, индекс, права, mirror_reader.
--
-- ЗАЩО. Сборът за склада = редовете „от склад“, които не са пристигнали, отказани или в трансфер.
-- Отметката на Снабдяването ги вади от сбора; обектът ги вижда като „🚚 Пътува“ до „✓ Пристигна“.
--   transfer_date  — денят на трансфера (избира се; 4-те седмици при обекта текат от него).
--   transferred_at — кога е отбелязано; еднакво за целия трансфер, по него се отменя.
--   transferred_by — кой го е отбелязал.
-- Трите са или празни, или попълнени заедно, и само при source_kind = 'warehouse'.
-- Колони, а не отделна таблица: отметката е ЕДИН запис; с втора таблица биха били два, които
-- могат да се разминат (PostgREST няма транзакция между заявки).
--
-- ИНДЕКС. Тръгналият ред остава неприключен до „Пристигна“, затова старият индекс би отказал нова
-- поръчка за същия артикул, обект, седмица и склад. Новият пази само редовете, които не са тръгнали.
--
-- ПРАВА. anon получава UPDATE само върху трите колони. mirror_reader вече има SELECT върху цялата
-- таблица — новите колони са включени. ЗАВАРЕНИ ДАННИ (т.9): 0 невалидни. Масово триене: няма.

alter table public.supply_orders
  add column transfer_date date,
  add column transferred_at timestamptz,
  add column transferred_by text,
  add constraint supply_orders_transfer_ck check (
    num_nulls(transfer_date, transferred_at, transferred_by) in (0, 3)
    and (transferred_at is null or source_kind = 'warehouse'));

drop index public.supply_orders_open_uq;
create unique index supply_orders_open_uq
  on public.supply_orders (item_id, store_name, week_start, source_kind, lower(source_name))
  where arrived_at is null and closed_at is null and transferred_at is null;

grant update (transfer_date, transferred_at, transferred_by) on public.supply_orders to anon;
