-- razliki-r3a-schema.sql — две rpc за етап Р3а на Разлики (17.12.2026, сесия
-- razliki-r3; claude/spravochnici-razliki-dizajn.md т.1.2 и т.5, решения 6–7;
-- решения на Тенчо 17.12: D13 — цялостно, D12 — нова rpc, Р3 на две части).
-- Вика ги само едж функцията razliki-api със service ключа (repo.ts); правото и
-- самите стойности са сметнати там (rules.js). Тук — само записите в ЕДНА
-- транзакция, защото от браузъра бяха отделни заявки:
--
--   razliki_line_route_close(p_line_id, p_patch)
--     D12 „✅ Приключи (от свое име)“ (бутонът и отметката в „🏷️ Проблемни
--     артикули“): редът става 'received' с resolution_comment; ако с това
--     ВСИЧКИ редове на бланката са 'received' — бланката става прегледана
--     (изразът на sdReviewedPatch). Досега — PATCH на реда и отделен PATCH на
--     бланката, чийто провал се поглъщаше. Отделна функция, за да не се пипа
--     живият път на D6 / D7 (razliki_line_receive).
--     Ред, който вече е 'received' (или го няма) → null, нищо не се пише.
--
--   razliki_line_resolve(p_line_id, p_patch, p_return)
--     D13 решение по ред (resolveDiffLine): редът (тип, статус, кой / кога,
--     количеството) + „За връщане“ + бланката — всичко или нищо (решение 1 на
--     Тенчо 17.12, CLAUDE.md правило 13: грешка не се поглъща тихо):
--       * тип „Връщане“ → ред в stock_returns (p_return), ако за реда още няма
--         такъв (по diff_line_id, всеки source — като autoCreateReturnFromDiff);
--       * друг тип → чакащите връщания на реда (source 'diff', статус не
--         taken / completed) се трият (sdDropPendingReturns); при смяна ОТ
--         „Връщане“ и вече взето / приключено връщане → {"blocked": true}, без
--         запис (sdSyncReturnOnTypeChange);
--       * всички редове на бланката с тип → бланката прегледана (sdReviewedPatch;
--         пише се при всяко решение, както в браузъра).
--     Няма ред → null.
--
-- И двете заключват бланката (FOR UPDATE) преди реда — два последни реда,
-- решени едновременно, не оставят бланката незатворена.
--
-- Сверено преди файла (17.12.2026, MCP — само четене):
--   * функции с тези имена няма; stock_differences.quantity — numeric,
--     resolved_* / completed_* — text / timestamptz, resolution_comment — text;
--     stock_returns.diff_line_id — uuid без FK; source default 'diff';
--   * тригерите stock_diff_sync_* са FOR EACH STATEMENT — по веднъж на заявка;
--   * default privileges дават EXECUTE на PUBLIC (`=X/`) → revoke от public,
--     anon, authenticated (CLAUDE.md, „Сигурност“).
--
-- Rollback: razliki-r3a-schema-down.sql.
-- Огледало (Живко): нищо — нови функции, без таблица / колона / статус.

create or replace function public.razliki_line_route_close(p_line_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  x public.stock_differences;
  l public.stock_differences;
  r public.differences_reports;
  v_report uuid;
  v_closed boolean := false;
begin
  if p_line_id is null then
    raise exception 'razliki_line_route_close: p_line_id е задължителен' using errcode = '22023';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'razliki_line_route_close: p_patch трябва да е обект' using errcode = '22023';
  end if;
  if (p_patch->>'status') is distinct from 'received' then
    raise exception 'razliki_line_route_close: status трябва да е received' using errcode = '22023';
  end if;
  if coalesce(btrim(p_patch->>'resolution_comment'), '') = '' then
    raise exception 'razliki_line_route_close: resolution_comment е задължителен' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_patch) k
              where k not in ('status', 'completed_by', 'completed_at', 'resolution_comment')) then
    raise exception 'razliki_line_route_close: непозволена колона' using errcode = '22023';
  end if;
  x := jsonb_populate_record(null::public.stock_differences, p_patch);

  select report_id into v_report from public.stock_differences where id = p_line_id;
  if v_report is not null then
    perform 1 from public.differences_reports where id = v_report for update;
  end if;

  update public.stock_differences t set
    status             = 'received',
    completed_by       = x.completed_by,
    completed_at       = x.completed_at,
    resolution_comment = x.resolution_comment
  where t.id = p_line_id and t.status is distinct from 'received'
  returning t.* into l;
  if not found then
    return null;
  end if;

  if l.report_id is not null and not exists (
       select 1 from public.stock_differences s
        where s.report_id = l.report_id and s.status is distinct from 'received') then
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

  return jsonb_build_object('line', to_jsonb(l), 'report', case when v_closed then to_jsonb(r) else null end);
end;
$$;

create or replace function public.razliki_line_resolve(p_line_id uuid, p_patch jsonb, p_return jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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
  if v_type is null or v_type not in ('writein', 'return', 'missing', 'not_invoiced', 'storno') then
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
     where s.diff_line_id = p_line_id and s.source = 'diff' and s.status not in ('taken', 'completed');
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
$$;

revoke execute on function public.razliki_line_route_close(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.razliki_line_resolve(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.razliki_line_route_close(uuid, jsonb) to service_role;
grant execute on function public.razliki_line_resolve(uuid, jsonb, jsonb) to service_role;

-- Проверка след прилагане (очаквано за двете: {postgres=X/postgres,service_role=X/postgres},
-- prosecdef = t, proconfig = {"search_path=public, pg_temp"}):
--   select proname, proacl::text, prosecdef, proconfig from pg_proc
--    where proname in ('razliki_line_route_close', 'razliki_line_resolve');
