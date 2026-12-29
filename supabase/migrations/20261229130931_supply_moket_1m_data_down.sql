-- Rollback на supply-moket-1m-data.sql: „Мокет 2м.“ пак е активен; „Мокет 1м.“ се трие САМО ако няма
-- нито един запис за него в supply_entries и supply_orders, иначе се изключва и редът остава.
do $$
declare
  tid  uuid;
  iid  uuid;
  pos  integer;
begin
  select id into strict tid from public.supply_templates where slug = 'floor-lm';

  update public.supply_template_items set active = true where template_id = tid and name = 'Мокет 2м.';

  select id, sort_order into iid, pos from public.supply_template_items
   where template_id = tid and name = 'Мокет 1м.';
  if iid is null then return; end if;

  if exists (select 1 from public.supply_entries where item_id = iid)
     or exists (select 1 from public.supply_orders where item_id = iid) then
    update public.supply_template_items set active = false where id = iid;
    raise notice 'supply-moket-1m: за „Мокет 1м.“ има записи — изключен е, не е изтрит';
    return;
  end if;

  delete from public.supply_template_items where id = iid;
  update public.supply_template_items set sort_order = sort_order - 1
   where template_id = tid and sort_order > pos;
end $$;
