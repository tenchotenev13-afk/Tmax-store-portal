-- razliki-izhvarlete-schema.sql — пето решение на Контролинга в Разлики към
-- доставчици: „🗑️ Изхвърлете“ (type 'dispose'). Сесия razliki-izhvarlete,
-- 30.12.2026; решение на Тенчо 30.12 по имейл на Цвети от същия ден.
-- Единствената разлика спрямо живата дефиниция (md5 на pg_get_functiondef
-- f245817d88bb38eef0b095a0a93ce29d): 'dispose' в списъка на v_type. Редът се записва от
-- razliki-api като приключен (status 'taken' + completed_by / completed_at).
-- Правата (EXECUTE само за service_role) се пазят от create or replace.
-- Таблици, колони, CHECK, RLS — без промяна. Данни — без промяна.
-- Rollback: razliki-izhvarlete-schema-down.sql.
CREATE OR REPLACE FUNCTION public.razliki_line_resolve(p_line_id uuid, p_patch jsonb, p_return jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  x public.stock_differences;
  l public.stock_differences;
  r public.differences_reports;
  sr public.stock_returns;
  v_report uuid;
  v_old_type text;
  v_type text;
  v_closed boolean := false;
  v_created boolean := false;
  v_dropped integer := 0;
begin
  if p_line_id is null then
    raise exception 'razliki_line_resolve: p_line_id е задължителен' using errcode = '22023';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'razliki_line_resolve: p_patch трябва да е обект' using errcode = '22023';
  end if;
  v_type := p_patch->>'type';
  if v_type is null or v_type not in ('writein', 'return', 'missing', 'not_invoiced', 'storno', 'dispose') then
    raise exception 'razliki_line_resolve: невалиден тип' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_patch) k
              where k not in ('type', 'status', 'resolved_by', 'resolved_at', 'completed_by', 'completed_at', 'quantity')) then
    raise exception 'razliki_line_resolve: непозволена колона' using errcode = '22023';
  end if;
  if (v_type = 'return') <> (p_return is not null) then
    raise exception 'razliki_line_resolve: p_return — само и задължително при „Връщане“' using errcode = '22023';
  end if;
  if p_return is not null then
    if jsonb_typeof(p_return) <> 'object' then
      raise exception 'razliki_line_resolve: p_return трябва да е обект' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_object_keys(p_return) k
                where k not in ('store_name', 'supplier', 'product_name', 'sap_code', 'quantity', 'order_number',
                                'purchase_order', 'reason', 'status', 'source', 'diff_line_id', 'created_by',
                                'confirmed_date', 'confirmed_by', 'confirmed_at')) then
      raise exception 'razliki_line_resolve: непозволена колона в p_return' using errcode = '22023';
    end if;
    if (p_return->>'diff_line_id') is distinct from p_line_id::text then
      raise exception 'razliki_line_resolve: p_return е за друг ред' using errcode = '22023';
    end if;
  end if;
  x := jsonb_populate_record(null::public.stock_differences, p_patch);

  select report_id, type into v_report, v_old_type from public.stock_differences where id = p_line_id;
  if not found then
    return null;
  end if;
  if v_report is not null then
    perform 1 from public.differences_reports where id = v_report for update;
  end if;
  -- Самият ред — заключен, за да не се смени типът между проверката и записа.
  select type into v_old_type from public.stock_differences where id = p_line_id for update;

  if v_type <> 'return' and v_old_type = 'return' and exists (
       select 1 from public.stock_returns s
        where s.diff_line_id = p_line_id and s.source = 'diff' and s.status in ('taken', 'completed')) then
    return jsonb_build_object('blocked', true);
  end if;

  update public.stock_differences t set
    type         = x.type,
    status       = x.status,
    resolved_by  = x.resolved_by,
    resolved_at  = x.resolved_at,
    completed_by = case when p_patch ? 'completed_by' then x.completed_by else t.completed_by end,
    completed_at = case when p_patch ? 'completed_at' then x.completed_at else t.completed_at end,
    quantity     = case when p_patch ? 'quantity'     then x.quantity     else t.quantity end
  where t.id = p_line_id
  returning t.* into l;

  if v_type = 'return' then
    if not exists (select 1 from public.stock_returns s where s.diff_line_id = p_line_id) then
      sr := jsonb_populate_record(null::public.stock_returns, p_return);
      insert into public.stock_returns (store_name, supplier, product_name, sap_code, quantity, order_number,
                                        purchase_order, reason, status, source, diff_line_id, created_by,
                                        confirmed_date, confirmed_by, confirmed_at)
      values (sr.store_name, sr.supplier, sr.product_name, sr.sap_code, sr.quantity, sr.order_number,
              sr.purchase_order, sr.reason, sr.status, sr.source, sr.diff_line_id, sr.created_by,
              sr.confirmed_date, sr.confirmed_by, sr.confirmed_at);
      v_created := true;
    end if;
  else
    delete from public.stock_returns s
     where s.diff_line_id = p_line_id and s.source = 'diff' and coalesce(s.status, 'pending') not in ('taken', 'completed');
    get diagnostics v_dropped = row_count;
  end if;

  if l.report_id is not null and not exists (
       select 1 from public.stock_differences s
        where s.report_id = l.report_id and s.type is null) then
    update public.differences_reports d set
      reviewed = true,
      email_pending = case when d.direction is distinct from 'interstore'
                            and d.direction is distinct from 'wrong_receipt'
                            and d.direction is distinct from 'between_stores'
                            and d.email_sent_at is null
                           then true else d.email_pending end
    where d.id = l.report_id
    returning d.* into r;
    v_closed := found;
  end if;

  return jsonb_build_object('line', to_jsonb(l), 'report', case when v_closed then to_jsonb(r) else null end,
                            'return_created', v_created, 'returns_dropped', v_dropped);
end;
$function$;
