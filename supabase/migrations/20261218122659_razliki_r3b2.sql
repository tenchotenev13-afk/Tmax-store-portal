-- razliki-r3b2-schema.sql — затварянето на бланката при триене на ред (18.12.2026,
-- сесия razliki-r3b; находка на Тенчо от живото: Троян, бланка e78b28fd…,
-- ВД 180532523 — два реда 'received' през razliki_line_receive, третият (отворен)
-- изтрит от обекта (line_delete_own) → останаха само 'received', а бланката
-- остана reviewed = false, без бутон за склада и обекта).
-- Триенето на ред не проверяваше затварянето. Тук:
--
--   razliki_report_close_if_done(p_report_id) — НОВА помощна, ЕДНОТО място за
--   правилото „бланката е приключена“ при триене (решение на Тенчо 18.12):
--     * междускладова / „Между обекти“ — всички редове 'received'
--       (= razliki_line_route_close, razliki_bs_line_close);
--     * доставчик / Сторна — всички редове с тип (= razliki_line_resolve);
--     * има поне един ред; бланката още НЕ е прегледана (иначе бихме върнали
--       email_pending на бланка с „Без имейл“);
--     * reviewed = true; email_pending — изразът на Р3а / sdReviewedPatch.
--   Връща затворената бланка (jsonb) или null. INVOKER, без EXECUTE за никого:
--   вика се само от двете DEFINER rpc долу (собственикът), които вече държат
--   бланката заключена (FOR UPDATE).
--
--   razliki_line_delete (D22, офисът; приложена в razliki_r3b, 20261218112211) —
--   create or replace: тялото от razliki-r3b-schema.sql + вика помощната СЛЕД
--   delete-а на реда; отговорът носи 'report' (null = не е затворена).
--
--   razliki_line_delete_own (D23, обектът) — НОВА: досега razliki-api триеше с
--   един DELETE (repo.deleteLine). Тук — бланката FOR UPDATE, редът, помощната —
--   в ЕДНА транзакция. Правото и състоянието на реда се проверяват в razliki-api
--   (rules.js: rzStoreDeleteLineOwner / rzCanStoreDeleteLine) — без промяна.
--
-- Rollback: razliki-r3b2-schema-down.sql (razliki_line_delete — тялото от
-- razliki-r3b-schema.sql; drop на razliki_line_delete_own и на помощната).
-- Пуска се след деплой на razliki-api, която не вика razliki_line_delete_own.
-- Огледало (Живко): нищо — функции.

create or replace function public.razliki_report_close_if_done(p_report_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  r public.differences_reports;
  v_dir text;
begin
  if p_report_id is null then
    return null;
  end if;
  select coalesce(direction, 'supplier') into v_dir from public.differences_reports where id = p_report_id;
  if not found then
    return null;
  end if;
  -- Бланка без редове не се затваря (D24 / празна бланка — както е по плана).
  if not exists (select 1 from public.stock_differences s where s.report_id = p_report_id) then
    return null;
  end if;
  -- „Приключена“ по посоката — същото като razliki_line_route_close / bs_line_close
  -- (междускладова, „Между обекти“: всички редове 'received') и razliki_line_resolve
  -- (доставчик, Сторна: всички редове с тип).
  if v_dir in ('interstore', 'between_stores') then
    if exists (select 1 from public.stock_differences s
                where s.report_id = p_report_id and s.status is distinct from 'received') then
      return null;
    end if;
  else
    if exists (select 1 from public.stock_differences s
                where s.report_id = p_report_id and s.type is null) then
      return null;
    end if;
  end if;
  -- Само ако още НЕ е прегледана (иначе бихме върнали email_pending на бланка с
  -- „Без имейл“). email_pending — изразът на Р3а / sdReviewedPatch.
  update public.differences_reports d set
    reviewed = true,
    email_pending = case when d.direction is distinct from 'interstore'
                          and d.direction is distinct from 'wrong_receipt'
                          and d.direction is distinct from 'between_stores'
                          and d.email_sent_at is null
                         then true else d.email_pending end
  where d.id = p_report_id and d.reviewed is distinct from true
  returning d.* into r;
  if not found then
    return null;
  end if;
  return to_jsonb(r);
end;
$$;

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
  v_closed_report jsonb;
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
  -- Р3б2: затварянето на бланката — общото правило (razliki_report_close_if_done).
  v_closed_report := public.razliki_report_close_if_done(v_report);

  select array_agg(distinct a->>'url') into v_urls
    from jsonb_array_elements(case when jsonb_typeof(l.attachments) = 'array' then l.attachments else '[]'::jsonb end) a
   where jsonb_typeof(a) = 'object' and coalesce(a->>'url', '') <> '';

  return jsonb_build_object('line', to_jsonb(l), 'report', v_closed_report, 'returns_dropped', v_dropped,
                            'files', to_jsonb(public.razliki_files_unused(v_urls)));
end;
$$;

create or replace function public.razliki_line_delete_own(p_line_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  l public.stock_differences;
  v_report uuid;
begin
  if p_line_id is null then
    raise exception 'razliki_line_delete_own: p_line_id е задължителен' using errcode = '22023';
  end if;
  select report_id into v_report from public.stock_differences where id = p_line_id;
  if not found then
    return null;
  end if;
  if v_report is not null then
    perform 1 from public.differences_reports where id = v_report for update;
  end if;
  delete from public.stock_differences where id = p_line_id returning * into l;
  if not found then
    return null;
  end if;
  -- Затварянето на бланката — общото правило (razliki_report_close_if_done).
  return jsonb_build_object('line', to_jsonb(l), 'report', public.razliki_report_close_if_done(v_report));
end;
$$;

revoke execute on function public.razliki_report_close_if_done(uuid) from public, anon, authenticated;
-- default privileges дават EXECUTE и на service_role — помощната е само за собственика.
revoke execute on function public.razliki_report_close_if_done(uuid) from service_role;
revoke execute on function public.razliki_line_delete(uuid) from public, anon, authenticated;
grant execute on function public.razliki_line_delete(uuid) to service_role;
revoke execute on function public.razliki_line_delete_own(uuid) from public, anon, authenticated;
grant execute on function public.razliki_line_delete_own(uuid) to service_role;

-- Проверка след прилагане (очаквано: двете rpc — {postgres=X/postgres,service_role=X/postgres},
-- prosecdef = t; помощната — {postgres=X/postgres}, prosecdef = f; search_path — и трите):
--   select proname, proacl::text, prosecdef, proconfig, md5(prosrc) from pg_proc
--    where proname in ('razliki_line_delete', 'razliki_line_delete_own', 'razliki_report_close_if_done');
