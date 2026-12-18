-- razliki-r3b-schema.sql — три rpc за етап Р3б на Разлики (18.12.2026, сесия
-- razliki-r3b; claude/spravochnici-razliki-dizajn.md т.1.2: D15, D22, D24;
-- решения на Тенчо 17.12: всичко-или-нищо при многостъпков запис; файловете се
-- трият от браузъра САМО след успешен запис и само тези, които не се ползват
-- другаде — адресите ги връща сървърът).
-- Вика ги само едж функцията razliki-api със service ключа (repo.ts); правото и
-- стойностите са проверени там (rules.js). Тук — записите в ЕДНА транзакция,
-- бланката заключена (FOR UPDATE) преди редовете.
--
--   razliki_report_move(p_report_id, p_from, p_to, p_picks, p_order)
--     D15 „🧾 Премести в Сторна“ / „📦 Върни в Доставчици“: категорията на
--     всеки ред (p_picks = {line_id: категория}) + № на поръчка на всички редове
--     + посоката на бланката. Досега — N PATCH-а на редовете и отделен PATCH на
--     бланката (падне ли вторият — редове с новите категории под старата
--     посока). Отказ без запис ({"blocked": …}):
--       'state'  — посоката вече не е p_from (друг я е сменил);
--       'lines'  — редовете на бланката не са точно ключовете на p_picks;
--       'typed'  — ред с тип (решен);
--       'return' — запис в stock_returns за ред на бланката.
--
--   razliki_line_delete(p_line_id)
--     D22 ✕ на офиса: редът се трие; адресите от attachments, които не се
--     ползват другаде, се връщат за триене от браузъра.
--
--   razliki_report_delete_admin(p_report_id)
--     D24 🗑 на admin: съобщенията от счетоводството, вързани за бланката →
--     'open' (без report_id) — досега отделен PATCH от браузъра; после
--     редовете и бланката; файловете — адресите, които не се ползват другаде
--     (досега браузърът ги триеше ПРЕДИ редовете).
--
--   И при двете триения (предложение към Тенчо, claude/open/
--   17-12-razliki-r3b-sirotsi-vrashtane.md — вариант Б, като D13
--   sdSyncReturnOnTypeChange):
--     * размяна (stock_diff_swaps от / към реда, или swap_id) → {"blocked":"swap"}
--       — досега FK грешка 23503 от базата;
--     * запис в „За връщане“, който вече е взет / приключен, или не е от
--       Разлики (source <> 'diff') → {"blocked":"return"} — нищо не се трие;
--     * чакащ запис в „За връщане“ (source 'diff', статус не taken / completed)
--       се трие в СЪЩАТА транзакция — не остава сирак. Празният статус
--       (stock_returns.status е nullable, default 'pending') е чакащ —
--       coalesce(sr.status, 'pending') и в проверката, и в delete-а; без него
--       NULL not in (…) дава NULL и записът нито спира, нито се трие.
--
--   razliki_line_resolve (Р3а, D13) — поправка: празният статус в „За връщане“
--   = чакащ и в delete-а при смяна ОТ „Връщане“ (виж блока долу).
--
--   razliki_files_unused(p_urls) — помощна: кои от адресите НЕ стоят в
--   differences_reports.photos, stock_differences.attachments,
--   stock_returns.photos и storno_notes.files (вика се след триенето — тоест
--   спрямо онова, което остава). Без EXECUTE за никого освен собственика.
--
-- Сверено преди файла (18.12.2026, MCP — само четене):
--   * функции с тези имена няма (razliki_*: bs_line_close, line_receive,
--     line_resolve, line_route_close, report_delete, report_submit,
--     return_sync_trg);
--   * FK към stock_differences: stock_diff_swaps.from_line_id / to_line_id (без
--     ON DELETE → 23503), loading_list_items.diff_line_id (SET NULL); към
--     differences_reports: stock_differences.report_id (без ON DELETE),
--     storno_notes.report_id (SET NULL — затова статусът се връща изрично);
--   * stock_returns.diff_line_id — без FK; 251 реда с diff_line_id, всички
--     source 'diff'; 3 сочат изтрити редове (всичките 'taken');
--   * photos / attachments / files — jsonb, при всички редове масив
--     (1793 / 3451 / 1014 / 25), елементите с ключ url;
--   * differences_reports.direction — text NOT NULL;
--   * тригерите stock_diff_sync_* / stock_returns_sync_* — FOR EACH STATEMENT.
--
-- Rollback: razliki-r3b-schema-down.sql (вкл. точното тяло на razliki_line_resolve от Р3а).
-- Огледало (Живко): нищо — нови функции, без таблица / колона / статус.

create or replace function public.razliki_files_unused(p_urls text[])
returns text[]
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(u order by ord), '{}'::text[])
    from unnest(coalesce(p_urls, '{}'::text[])) with ordinality as x(u, ord)
   where u is not null and u <> ''
     and not exists (select 1 from public.differences_reports d
                      where d.photos @> jsonb_build_array(jsonb_build_object('url', u)))
     and not exists (select 1 from public.stock_differences s
                      where s.attachments @> jsonb_build_array(jsonb_build_object('url', u)))
     and not exists (select 1 from public.stock_returns r
                      where r.photos @> jsonb_build_array(jsonb_build_object('url', u)))
     and not exists (select 1 from public.storno_notes n
                      where n.files @> jsonb_build_array(jsonb_build_object('url', u)));
$$;

create or replace function public.razliki_report_move(p_report_id uuid, p_from text, p_to text, p_picks jsonb, p_order text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r public.differences_reports;
  v_before jsonb;
  v_lines jsonb;
begin
  if p_report_id is null then
    raise exception 'razliki_report_move: p_report_id е задължителен' using errcode = '22023';
  end if;
  if not ((p_from = 'supplier' and p_to = 'wrong_receipt') or (p_from = 'wrong_receipt' and p_to = 'supplier')) then
    raise exception 'razliki_report_move: посоката е само Доставчик ↔ Сторна' using errcode = '22023';
  end if;
  if p_picks is null or jsonb_typeof(p_picks) <> 'object' then
    raise exception 'razliki_report_move: p_picks трябва да е обект' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(p_picks) e
              where jsonb_typeof(e.value) <> 'string' or btrim(e.value #>> '{}') = '' or (e.value #>> '{}') = 'pallet_inbound') then
    raise exception 'razliki_report_move: невалидна категория' using errcode = '22023';
  end if;
  if p_order is null or p_order !~ '^4[13][0-9]{8}$' then
    raise exception 'razliki_report_move: невалиден № на поръчка' using errcode = '22023';
  end if;

  select * into r from public.differences_reports where id = p_report_id for update;
  if not found then
    return null;
  end if;
  if r.direction is distinct from p_from then
    return jsonb_build_object('blocked', 'state');
  end if;
  perform 1 from public.stock_differences where report_id = p_report_id for update;

  if exists (select 1 from public.stock_differences s
              where s.report_id = p_report_id and not (p_picks ? s.id::text))
     or exists (select 1 from jsonb_object_keys(p_picks) k
                 where not exists (select 1 from public.stock_differences s
                                    where s.report_id = p_report_id and s.id::text = k)) then
    return jsonb_build_object('blocked', 'lines');
  end if;
  if exists (select 1 from public.stock_differences s where s.report_id = p_report_id and s.type is not null) then
    return jsonb_build_object('blocked', 'typed');
  end if;
  if exists (select 1 from public.stock_returns sr
              where sr.diff_line_id in (select s.id from public.stock_differences s where s.report_id = p_report_id)) then
    return jsonb_build_object('blocked', 'return');
  end if;

  select coalesce(jsonb_object_agg(s.id::text, s.difference_category), '{}'::jsonb) into v_before
    from public.stock_differences s where s.report_id = p_report_id;

  update public.stock_differences s set
    difference_category = p_picks->>(s.id::text),
    order_number        = p_order
  where s.report_id = p_report_id;

  update public.differences_reports d set direction = p_to
   where d.id = p_report_id
  returning d.* into r;

  select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) into v_lines
    from public.stock_differences s where s.report_id = p_report_id;

  return jsonb_build_object('report', to_jsonb(r), 'lines', v_lines, 'before', v_before);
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

create or replace function public.razliki_report_delete_admin(p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r public.differences_reports;
  v_lines jsonb;
  v_ids uuid[];
  v_dropped integer := 0;
  v_notes integer := 0;
  v_urls text[];
begin
  if p_report_id is null then
    raise exception 'razliki_report_delete_admin: p_report_id е задължителен' using errcode = '22023';
  end if;
  select * into r from public.differences_reports where id = p_report_id for update;
  if not found then
    return null;
  end if;
  perform 1 from public.stock_differences where report_id = p_report_id for update;
  select coalesce(array_agg(s.id), '{}'::uuid[]), coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb)
    into v_ids, v_lines
    from public.stock_differences s where s.report_id = p_report_id;

  if exists (select 1 from public.stock_differences s where s.report_id = p_report_id and s.swap_id is not null)
     or exists (select 1 from public.stock_diff_swaps w where w.from_line_id = any(v_ids) or w.to_line_id = any(v_ids)) then
    return jsonb_build_object('blocked', 'swap');
  end if;
  if exists (select 1 from public.stock_returns sr
              where sr.diff_line_id = any(v_ids)
                and (coalesce(sr.status, 'pending') in ('taken', 'completed') or sr.source is distinct from 'diff')) then
    return jsonb_build_object('blocked', 'return');
  end if;

  delete from public.stock_returns sr
   where sr.diff_line_id = any(v_ids) and sr.source = 'diff' and coalesce(sr.status, 'pending') not in ('taken', 'completed');
  get diagnostics v_dropped = row_count;

  update public.storno_notes n set status = 'open', report_id = null where n.report_id = p_report_id;
  get diagnostics v_notes = row_count;

  delete from public.stock_differences where report_id = p_report_id;
  delete from public.differences_reports where id = p_report_id;

  -- Снимките на бланката + файловете на редовете (= rzReportFileUrls), без повторения.
  select array_agg(distinct y.u) into v_urls from (
    select p->>'url' as u
      from jsonb_array_elements(case when jsonb_typeof(r.photos) = 'array' then r.photos else '[]'::jsonb end) p
     where jsonb_typeof(p) = 'object'
    union all
    select a->>'url'
      from jsonb_array_elements(v_lines) ln,
           jsonb_array_elements(case when jsonb_typeof(ln->'attachments') = 'array' then ln->'attachments' else '[]'::jsonb end) a
     where jsonb_typeof(a) = 'object'
  ) y where coalesce(y.u, '') <> '';

  return jsonb_build_object('report', to_jsonb(r), 'lines', v_lines, 'returns_dropped', v_dropped,
                            'notes_reopened', v_notes, 'files', to_jsonb(public.razliki_files_unused(v_urls)));
end;
$$;

-- ── Р3а, поправка (решение на Тенчо 18.12; claude/open/18-12-razliki-r3a-resolve-null-status.md) ──
-- razliki_line_resolve: тялото е БАЙТ ПО БАЙТ живото от миграция 20261217220342
-- (razliki-r3a-schema.sql; md5 на prosrc 3ef5b1f1…ec92, сверено 18.12 в базата),
-- с ЕДНА промяна — delete-ът на чакащите връщания при смяна ОТ „Връщане“:
--   s.status not in ('taken', 'completed')
--   → coalesce(s.status, 'pending') not in ('taken', 'completed')
-- (stock_returns.status е nullable; NULL not in (…) дава NULL — записът с празен
-- статус оставаше вързан за ред, който вече не е „Връщане“). Проверката за
-- blocked не се пипа: NULL in (…) и днес не спира, т.е. празният вече е „чакащ“.
-- create or replace пази ACL-а; revoke / grant долу — за всеки случай.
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
$$;

revoke execute on function public.razliki_files_unused(text[]) from public, anon, authenticated;
-- default privileges дават EXECUTE и на service_role — помощната е само за собственика.
revoke execute on function public.razliki_files_unused(text[]) from service_role;
revoke execute on function public.razliki_report_move(uuid, text, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.razliki_line_delete(uuid) from public, anon, authenticated;
revoke execute on function public.razliki_report_delete_admin(uuid) from public, anon, authenticated;
grant execute on function public.razliki_report_move(uuid, text, text, jsonb, text) to service_role;
grant execute on function public.razliki_line_delete(uuid) to service_role;
grant execute on function public.razliki_report_delete_admin(uuid) to service_role;
revoke execute on function public.razliki_line_resolve(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.razliki_line_resolve(uuid, jsonb, jsonb) to service_role;

-- Проверка след прилагане (очаквано за трите rpc: {postgres=X/postgres,service_role=X/postgres},
-- prosecdef = t, proconfig = {"search_path=public, pg_temp"}; razliki_files_unused —
-- {postgres=X/postgres}, prosecdef = f; razliki_line_resolve — както преди, md5 на prosrc ≠ 3ef5b1f1…ec92):
--   select proname, proacl::text, prosecdef, proconfig from pg_proc
--    where proname in ('razliki_report_move', 'razliki_line_delete', 'razliki_report_delete_admin', 'razliki_files_unused');
