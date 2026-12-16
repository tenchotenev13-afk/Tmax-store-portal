-- razliki-r2-schema.sql — две rpc за етап Р2 на Разлики (16.12.2026, сесия
-- razliki-r2; claude/spravochnici-razliki-dizajn.md т.1.2 и т.5, решения 6–7).
-- Вика ги само едж функцията razliki-api със service ключа (repo.ts); правото и
-- самите стойности са сметнати там (rules.js). Тук — само ДВАТА записа в ЕДНА
-- транзакция, защото от браузъра бяха две отделни заявки:
--
--   razliki_line_receive(p_line_id, p_patch)
--     D6 „📦 Получено междувременно“ и D7 „✅ ПРИЕТО / 📄 ПРИЕТО В SAP /
--     📬 Прието обратно“: редът става 'received'; ако с това ВСИЧКИ редове на
--     бланката са 'received' — бланката става прегледана (същият израз като
--     sdReviewedPatch: reviewed = true, а email_pending = true само извън
--     междускладова / сторно и без пратен имейл). Досега бяха PATCH на реда и
--     после отделен PATCH на бланката — паднал втори оставяше бланката горе.
--     p_patch — само колоните от белия списък; status е винаги 'received'.
--     Ред, който вече е 'received' (или го няма) → null, нищо не се пише.
--     Бланката се заключва (FOR UPDATE) преди реда — два последни реда,
--     потвърдени едновременно, не оставят бланката незатворена.
--
--   razliki_report_delete(p_report_id)
--     D24 (обектът, „🗑 Изтрий“ на своя прясна бланка ≤ 72 ч): редовете и
--     бланката в една транзакция. Досега — DELETE на редовете, после DELETE на
--     бланката; паднал втори оставяше бланка без редове. Връща изтритите
--     бланка и редове (за адресите на файловете — те се трият от Storage от
--     браузъра с публичния ключ СЛЕД успешния запис, решение 9).
--     Няма бланка → null. Правото (rzStoreReportDeletable, свежо прочетено) —
--     в едж функцията, точно преди това извикване.
--
-- Сверено преди миграцията (16.12.2026, MCP — само четене):
--   * функции с тези имена няма; колоните status / completed_* / store_response*
--     — text / timestamptz; stock_differences.report_id → differences_reports(id)
--     без ON DELETE; stock_diff_swaps → stock_differences без ON DELETE
--     (обектът не трие ред с размяна — правилото го спира преди това);
--     storno_notes / loading_list_items — ON DELETE SET NULL.
--   * Тригерите stock_diff_sync_* са FOR EACH STATEMENT: една заявка на таблица
--     → по веднъж, както при отделните заявки от браузъра.
--   * Default privileges дават EXECUTE на PUBLIC (`=X/`) → revoke от public,
--     anon, authenticated (CLAUDE.md, „Сигурност“).
--
-- Rollback: razliki-r2-schema-down.sql.
-- Огледало (Живко): нищо — нови функции, без таблица / колона / статус.

create or replace function public.razliki_line_receive(p_line_id uuid, p_patch jsonb)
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
    raise exception 'razliki_line_receive: p_line_id е задължителен' using errcode = '22023';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'razliki_line_receive: p_patch трябва да е обект' using errcode = '22023';
  end if;
  if (p_patch->>'status') is distinct from 'received' then
    raise exception 'razliki_line_receive: status трябва да е received' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_patch) k
              where k not in ('status', 'completed_by', 'completed_at', 'store_response',
                              'store_response_by', 'store_response_at', 'store_response_comment')) then
    raise exception 'razliki_line_receive: непозволена колона' using errcode = '22023';
  end if;
  x := jsonb_populate_record(null::public.stock_differences, p_patch);

  select report_id into v_report from public.stock_differences where id = p_line_id;
  if v_report is not null then
    perform 1 from public.differences_reports where id = v_report for update;
  end if;

  update public.stock_differences t set
    status                 = 'received',
    completed_by           = x.completed_by,
    completed_at           = x.completed_at,
    store_response         = case when p_patch ? 'store_response'         then x.store_response         else t.store_response end,
    store_response_by      = case when p_patch ? 'store_response_by'      then x.store_response_by      else t.store_response_by end,
    store_response_at      = case when p_patch ? 'store_response_at'      then x.store_response_at      else t.store_response_at end,
    store_response_comment = case when p_patch ? 'store_response_comment' then x.store_response_comment else t.store_response_comment end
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
                            and d.email_sent_at is null
                           then true else d.email_pending end
    where d.id = l.report_id
    returning d.* into r;
    v_closed := found;
  end if;

  return jsonb_build_object('line', to_jsonb(l), 'report', case when v_closed then to_jsonb(r) else null end);
end;
$$;

create or replace function public.razliki_report_delete(p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r public.differences_reports;
  v_lines jsonb;
  n integer;
begin
  if p_report_id is null then
    raise exception 'razliki_report_delete: p_report_id е задължителен' using errcode = '22023';
  end if;
  select * into r from public.differences_reports where id = p_report_id for update;
  if not found then
    return null;
  end if;
  select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) into v_lines
    from public.stock_differences s where s.report_id = p_report_id;

  delete from public.stock_differences where report_id = p_report_id;
  get diagnostics n = row_count;
  delete from public.differences_reports where id = p_report_id;

  return jsonb_build_object('report', to_jsonb(r), 'lines', v_lines, 'deleted_lines', n);
end;
$$;

revoke execute on function public.razliki_line_receive(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.razliki_report_delete(uuid) from public, anon, authenticated;
grant execute on function public.razliki_line_receive(uuid, jsonb) to service_role;
grant execute on function public.razliki_report_delete(uuid) to service_role;

-- Проверка след прилагане (очаквано за двете: {postgres=X/postgres,service_role=X/postgres},
-- prosecdef = t, proconfig = {"search_path=public, pg_temp"}):
--   select proname, proacl::text, prosecdef, proconfig from pg_proc
--    where proname in ('razliki_line_receive', 'razliki_report_delete');
