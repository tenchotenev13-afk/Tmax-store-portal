-- Rollback на supply-orders-transfer-schema.sql. ГУБИ отметките за трансфер: има ли такива — първо износ.
-- Преди него supply.js трябва да е върнат (новият чете трите колони). След него — ред за Живко.
-- Старият индекс не допуска два неприключени реда за същото; такива може да има след трансфер,
-- затова първо се проверява и при намерени нищо не се променя.
do $chk$
begin
  if exists (
    select 1 from public.supply_orders
     where arrived_at is null and closed_at is null
     group by item_id, store_name, week_start, source_kind, lower(source_name)
    having count(*) > 1
  ) then
    raise exception 'supply_orders: има повторени неприключени редове — първо ги приключете';
  end if;
end
$chk$;

drop index public.supply_orders_open_uq;
alter table public.supply_orders
  drop constraint supply_orders_transfer_ck,
  drop column transfer_date,
  drop column transferred_at,
  drop column transferred_by;
create unique index supply_orders_open_uq
  on public.supply_orders (item_id, store_name, week_start, source_kind, lower(source_name))
  where arrived_at is null and closed_at is null;
