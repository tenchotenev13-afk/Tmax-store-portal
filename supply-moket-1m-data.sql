-- supply-moket-1m-data.sql — „Подови настилки (линейни метри)“: „Мокет 2м.“ се изключва, добавя се
-- „Мокет 1м.“ веднага след „Мокет 0.8м.“ (писмо на Полина и решение на Тенчо, 29.12.2026;
-- сесия zarezhdane-moket-1m).
--
-- ПРИЛОЖЕНА 29.12.2026 (apply_migration supply_moket_1m_data, версия 20261229130931). Огледало —
-- supabase/migrations/. Rollback — supply-moket-1m-data-down.sql.
-- Само данни: 1 нов ред, 1 изключен, 6 изместени с едно надолу (sort_order). Нищо не се трие —
-- записите за „Мокет 2м.“ в supply_entries остават. Повторно пускане не прави нищо.
do $$
declare
  tid  uuid;
  pos  integer;
  n    integer;
begin
  select id into strict tid from public.supply_templates where slug = 'floor-lm';

  if exists (select 1 from public.supply_template_items where template_id = tid and name = 'Мокет 1м.') then
    raise notice 'supply-moket-1m: „Мокет 1м.“ вече го има — нищо не се прави';
    return;
  end if;

  select sort_order into strict pos from public.supply_template_items
   where template_id = tid and name = 'Мокет 0.8м.' and active;

  update public.supply_template_items set active = false
   where template_id = tid and name = 'Мокет 2м.' and active;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'supply-moket-1m: очакван 1 активен ред „Мокет 2м.“, намерени %', n; end if;

  update public.supply_template_items set sort_order = sort_order + 1
   where template_id = tid and sort_order > pos;

  insert into public.supply_template_items (template_id, sap_code, name, supplier, active, sort_order)
  values (tid, null, 'Мокет 1м.', null, true, pos + 1);
end $$;

-- Проверка (12 активни: … 4 Мокет 4м., 6 Мокет 0.8м., 7 Мокет 1м., 8 Изкуствена трева 4м. … 13 Постелка за баня):
-- select i.sort_order, i.name, i.active from public.supply_template_items i
--   join public.supply_templates t on t.id = i.template_id where t.slug = 'floor-lm' order by i.sort_order;
