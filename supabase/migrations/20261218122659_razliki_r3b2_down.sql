-- razliki-r3b2-schema-down.sql — rollback на razliki-r3b2-schema.sql (18.12.2026,
-- сесия razliki-r3b). razliki_line_delete — точното тяло от razliki-r3b-schema.sql
-- (без затварянето); razliki_line_delete_own и razliki_report_close_if_done — drop. Пуска се ПОСЛЕДНО: първо
-- деплой на razliki-api, която не вика razliki_line_delete_own (иначе D23 → 500).
-- Данни не се губят: функциите не държат състояние.
create or replace function public.razliki_line_delete(p_line_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  l public.stock_differences;
  v_report uuid;
  v_dropped integer := 0;
  v_urls text[];
begin
  if p_line_id is null then
    raise exception 'razliki_line_delete: p_line_id е задължителен' using errcode = '22023';
  end if;
  select report_id into v_report from public.stock_differences where id = p_line_id;
  if not found then
    return null;
  end if;
  if v_report is not null then
    perform 1 from public.differences_reports where id = v_report for update;
  end if;
  select * into l from public.stock_differences where id = p_line_id for update;
  if not found then
    return null;
  end if;

  if l.swap_id is not null or exists (
       select 1 from public.stock_diff_swaps w where w.from_line_id = p_line_id or w.to_line_id = p_line_id) then
    return jsonb_build_object('blocked', 'swap');
  end if;
  if exists (select 1 from public.stock_returns sr
              where sr.diff_line_id = p_line_id
                and (coalesce(sr.status, 'pending') in ('taken', 'completed') or sr.source is distinct from 'diff')) then
    return jsonb_build_object('blocked', 'return');
  end if;

  delete from public.stock_returns sr
   where sr.diff_line_id = p_line_id and sr.source = 'diff' and coalesce(sr.status, 'pending') not in ('taken', 'completed');
  get diagnostics v_dropped = row_count;

  delete from public.stock_differences where id = p_line_id;

  select array_agg(distinct a->>'url') into v_urls
    from jsonb_array_elements(case when jsonb_typeof(l.attachments) = 'array' then l.attachments else '[]'::jsonb end) a
   where jsonb_typeof(a) = 'object' and coalesce(a->>'url', '') <> '';

  return jsonb_build_object('line', to_jsonb(l), 'returns_dropped', v_dropped,
                            'files', to_jsonb(public.razliki_files_unused(v_urls)));
end;
$$;

revoke execute on function public.razliki_line_delete(uuid) from public, anon, authenticated;
grant execute on function public.razliki_line_delete(uuid) to service_role;
drop function if exists public.razliki_line_delete_own(uuid);
drop function if exists public.razliki_report_close_if_done(uuid);
