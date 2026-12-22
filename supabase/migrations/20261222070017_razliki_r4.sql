-- razliki-r4-schema.sql — три rpc за етап Р4 на Разлики: размените между обекти
-- (18.12.2026, сесия razliki-r4; claude/spravochnici-razliki-dizajn.md т.1.2
-- D25–D29 и т.5 „Р4 — замени“; план, одобрен от Тенчо 18.12).
-- Вика ги само едж функцията razliki-api със service ключа (repo.ts); правото и
-- самите стойности са сметнати там (rules.js — копие 1:1 на браузъра). Тук —
-- записите в ЕДНА транзакция (досега — 2 и 4 отделни заявки от браузъра) и
-- повторна проверка на правото и състоянието под заключване:
--
--   razliki_swap_link(p_swap jsonb, p_expect jsonb)
--     D25 „🔗 Свържи“ (submitSwapLink + sdMarkSwapLine): INSERT на размяната и
--     swap_id на реда с липсата. Двата реда — FOR UPDATE (по id, без deadlock).
--     p_expect = {from_swapped, to_swapped, retry_id}: сборът на размените по
--     всеки ред, по който razliki-api е сметнала остатъка — различен → някой е
--     свързал междувременно → {"blocked":"changed"}, без запис. retry_id ≠ null
--     → повторният опит (двойката е записана, липсата не е маркирана): само
--     swap_id. Проверки под заключване: двата реда не са 'received'; двете
--     бланки междускладови с counterpart = warehouse на размяната; липсата
--     няма друга отворена размяна. Няма ред → null.
--
--   razliki_swap_unlink(p_swap_id uuid, p_warehouse text)
--     D26 „✖ Развържи“: swap_id = null на реда (FK stock_differences.swap_id →
--     stock_diff_swaps) и DELETE на размяната. Само 'linked' и само складът на
--     размяната („моят“, не кой да е склад) → иначе {"blocked":"state" |
--     "rights"}. Няма размяна → null.
--
--   razliki_swap_close(p_swap_id uuid, p_warehouse text, p_plan jsonb)
--     D29 „🏁 Приключи размяната“ (sdCloseSwap): размяната → 'closed', двата реда
--     по сметнатото в razliki-api (rzCloseSwapLineFate: покритият → 'received',
--     с остатък → отговорът на склада пада, 'wait' → нищо), после бланките —
--     по общото правило razliki_report_close_if_done (Р3б2). Досега — 4 заявки
--     и можеше да остане размяна 'closed' с неприключен ред.
--     p_plan = {swap: {closed_by, closed_at},
--               lines: {<line_id>: {expect: {...полетата...}, swaps: [{id,status,qty}...], patch: {...} | null}}}
--     expect / swaps — какво е видяла razliki-api, когато е сметнала patch-а;
--     разлика под заключване → {"blocked":"changed"} (без запис). Само
--     'received' и само складът на размяната.
--
-- Заключване: бланките → редовете → размяната (същият ред като Р2 / Р3 — първо
-- бланката). Тригерите stock_diff_sync_* са FOR EACH STATEMENT — по веднъж на
-- заявка, както и досега.
--
-- Сверено преди файла (18.12.2026, MCP — само четене):
--   * stock_diff_swaps: status check linked / sent / received / closed; kind
--     doc / physical; transport_mode van / truck; qty > 0; from ≠ to; уникален
--     частичен индекс stock_diff_swaps_to_open (to_line_id) where status <> 'closed';
--   * stock_differences.swap_id — uuid, FK към stock_diff_swaps(id);
--   * 37 размени (35 closed, 1 received, 1 linked), всички с warehouse =
--     counterpart на двете бланки, междускладови, един и същ код; 0 висящи.
--
-- Rollback: razliki-r4-schema-down.sql.
-- Огледало (Живко): нищо — нови функции, без таблица / колона / статус.

create or replace function public.razliki_swap_link(p_swap jsonb, p_expect jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  x public.stock_diff_swaps;
  s public.stock_diff_swaps;
  lf public.stock_differences;
  lt public.stock_differences;
  v_retry uuid;
begin
  if p_swap is null or coalesce(jsonb_typeof(p_swap), '') <> 'object' then
    raise exception 'razliki_swap_link: p_swap трябва да е обект' using errcode = '22023';
  end if;
  if p_expect is null or coalesce(jsonb_typeof(p_expect), '') <> 'object' then
    raise exception 'razliki_swap_link: p_expect трябва да е обект' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_swap) k
              where k not in ('from_line_id', 'to_line_id', 'from_store', 'to_store', 'warehouse', 'material_code',
                              'material_name', 'qty', 'kind', 'note', 'created_by', 'status')) then
    raise exception 'razliki_swap_link: непозволена колона' using errcode = '22023';
  end if;
  x := jsonb_populate_record(null::public.stock_diff_swaps, p_swap);
  if x.from_line_id is null or x.to_line_id is null or coalesce(x.warehouse, '') = '' then
    raise exception 'razliki_swap_link: from_line_id, to_line_id и warehouse са задължителни' using errcode = '22023';
  end if;
  v_retry := nullif(p_expect->>'retry_id', '')::uuid;

  -- Бланките, после двата реда — по id (две свързвания едновременно не се заклещват).
  perform 1 from public.differences_reports
   where id in (select report_id from public.stock_differences where id in (x.from_line_id, x.to_line_id))
   order by id for update;
  perform 1 from public.stock_differences where id in (x.from_line_id, x.to_line_id) order by id for update;
  select * into lf from public.stock_differences where id = x.from_line_id;
  if not found then return null; end if;
  select * into lt from public.stock_differences where id = x.to_line_id;
  if not found then return null; end if;

  if lf.status is not distinct from 'received' or lt.status is not distinct from 'received' then
    return jsonb_build_object('blocked', 'state');
  end if;
  if exists (select 1 from public.differences_reports d
              where d.id in (lf.report_id, lt.report_id)
                and (d.direction is distinct from 'interstore' or d.counterpart is distinct from x.warehouse))
     or lf.report_id is null or lt.report_id is null then
    return jsonb_build_object('blocked', 'rights');
  end if;
  -- Сборът на размените по всеки ред = онова, по което е сметнат остатъкът.
  if round(coalesce((select sum(w.qty) from public.stock_diff_swaps w
                      where w.from_line_id = lf.id or w.to_line_id = lf.id), 0), 3)
       <> round(coalesce((p_expect->>'from_swapped')::numeric, 0), 3)
     or round(coalesce((select sum(w.qty) from public.stock_diff_swaps w
                         where w.from_line_id = lt.id or w.to_line_id = lt.id), 0), 3)
       <> round(coalesce((p_expect->>'to_swapped')::numeric, 0), 3) then
    return jsonb_build_object('blocked', 'changed');
  end if;

  if v_retry is not null then
    -- Повторният опит: двойката съществува и е отворена, липсата не я носи.
    select * into s from public.stock_diff_swaps
     where id = v_retry and from_line_id = lf.id and to_line_id = lt.id and status <> 'closed';
    if not found or lt.swap_id is not distinct from v_retry then
      return jsonb_build_object('blocked', 'changed');
    end if;
    update public.stock_differences set swap_id = s.id where id = lt.id returning * into lt;
    return jsonb_build_object('swap', to_jsonb(s), 'line', to_jsonb(lt), 'retry', true);
  end if;

  if exists (select 1 from public.stock_diff_swaps w where w.to_line_id = lt.id and w.status <> 'closed') then
    return jsonb_build_object('blocked', 'open');
  end if;
  insert into public.stock_diff_swaps (from_line_id, to_line_id, from_store, to_store, warehouse, material_code,
                                       material_name, qty, kind, note, created_by, status)
  values (x.from_line_id, x.to_line_id, x.from_store, x.to_store, x.warehouse, x.material_code,
          x.material_name, x.qty, coalesce(x.kind, 'doc'), x.note, x.created_by, 'linked')
  returning * into s;
  update public.stock_differences set swap_id = s.id where id = lt.id returning * into lt;
  return jsonb_build_object('swap', to_jsonb(s), 'line', to_jsonb(lt), 'retry', false);
end;
$$;

create or replace function public.razliki_swap_unlink(p_swap_id uuid, p_warehouse text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s public.stock_diff_swaps;
  v_unmarked integer := 0;
begin
  if p_swap_id is null or coalesce(p_warehouse, '') = '' then
    raise exception 'razliki_swap_unlink: p_swap_id и p_warehouse са задължителни' using errcode = '22023';
  end if;
  select * into s from public.stock_diff_swaps where id = p_swap_id for update;
  if not found then
    return null;
  end if;
  if s.warehouse is distinct from p_warehouse then
    return jsonb_build_object('blocked', 'rights');
  end if;
  if s.status is distinct from 'linked' then
    return jsonb_build_object('blocked', 'state');
  end if;
  -- Първо swap_id = null (FK), после размяната.
  update public.stock_differences set swap_id = null where swap_id = p_swap_id;
  get diagnostics v_unmarked = row_count;
  delete from public.stock_diff_swaps where id = p_swap_id;
  return jsonb_build_object('swap', to_jsonb(s), 'unmarked', v_unmarked);
end;
$$;

create or replace function public.razliki_swap_close(p_swap_id uuid, p_warehouse text, p_plan jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s public.stock_diff_swaps;
  l public.stock_differences;
  x public.stock_differences;
  v_lid uuid;
  v_item jsonb;
  v_patch jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_reports jsonb := '[]'::jsonb;
  v_rep uuid;
  v_closed jsonb;
begin
  if p_swap_id is null or coalesce(p_warehouse, '') = '' then
    raise exception 'razliki_swap_close: p_swap_id и p_warehouse са задължителни' using errcode = '22023';
  end if;
  -- coalesce: липсващ ключ дава jsonb_typeof(null) = null и „<> 'object'“ би минало тихо.
  if p_plan is null or coalesce(jsonb_typeof(p_plan), '') <> 'object' or coalesce(jsonb_typeof(p_plan->'swap'), '') <> 'object'
     or coalesce(jsonb_typeof(p_plan->'lines'), '') <> 'object' then
    raise exception 'razliki_swap_close: p_plan трябва да е {swap, lines}' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_plan->'swap') k where k not in ('closed_by', 'closed_at')) then
    raise exception 'razliki_swap_close: непозволена колона в swap' using errcode = '22023';
  end if;

  select * into s from public.stock_diff_swaps where id = p_swap_id;
  if not found then
    return null;
  end if;
  -- Планът е точно за двата реда на размяната.
  if (select count(*) from jsonb_object_keys(p_plan->'lines')) <> 2
     or not ((p_plan->'lines') ? s.from_line_id::text) or not ((p_plan->'lines') ? s.to_line_id::text) then
    return jsonb_build_object('blocked', 'changed');
  end if;
  for v_lid in select s.from_line_id union select s.to_line_id loop
    v_patch := p_plan->'lines'->v_lid::text->'patch';
    if v_patch is not null and jsonb_typeof(v_patch) = 'object' and exists (
         select 1 from jsonb_object_keys(v_patch) k
          where k not in ('status', 'completed_by', 'completed_at', 'warehouse_response', 'warehouse_comment',
                          'store_response', 'store_response_by', 'store_response_at', 'store_response_comment',
                          'return_order_number')) then
      raise exception 'razliki_swap_close: непозволена колона в реда' using errcode = '22023';
    end if;
    if v_patch is not null and jsonb_typeof(v_patch) = 'object' and v_patch ? 'status'
       and (v_patch->>'status') is distinct from 'received' then
      raise exception 'razliki_swap_close: status на реда — само received' using errcode = '22023';
    end if;
  end loop;

  -- Бланките → редовете → размяната.
  perform 1 from public.differences_reports
   where id in (select report_id from public.stock_differences where id in (s.from_line_id, s.to_line_id))
   order by id for update;
  perform 1 from public.stock_differences where id in (s.from_line_id, s.to_line_id) order by id for update;
  select * into s from public.stock_diff_swaps where id = p_swap_id for update;
  if not found then
    return null;
  end if;
  if s.warehouse is distinct from p_warehouse then
    return jsonb_build_object('blocked', 'rights');
  end if;
  if s.status is distinct from 'received' then
    return jsonb_build_object('blocked', 'state');
  end if;

  -- Редът и размените му = онова, по което razliki-api е сметнала съдбата.
  for v_lid in select s.from_line_id union select s.to_line_id loop
    v_item := p_plan->'lines'->v_lid::text;
    select * into l from public.stock_differences where id = v_lid;
    if not found then
      return jsonb_build_object('blocked', 'changed');
    end if;
    if jsonb_build_object(
         'status', l.status, 'quantity', l.quantity, 'quantity_received', l.quantity_received,
         'difference_category', l.difference_category, 'warehouse_response', l.warehouse_response,
         'warehouse_comment', l.warehouse_comment, 'store_response', l.store_response,
         'return_order_number', l.return_order_number)
       is distinct from (v_item->'expect') then
      return jsonb_build_object('blocked', 'changed');
    end if;
    if coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'status', w.status, 'qty', w.qty) order by w.id)
                   from public.stock_diff_swaps w where w.from_line_id = v_lid or w.to_line_id = v_lid), '[]'::jsonb)
       is distinct from coalesce(v_item->'swaps', '[]'::jsonb) then
      return jsonb_build_object('blocked', 'changed');
    end if;
  end loop;

  update public.stock_diff_swaps set
    status = 'closed',
    closed_by = p_plan->'swap'->>'closed_by',
    closed_at = (p_plan->'swap'->>'closed_at')::timestamptz
  where id = p_swap_id
  returning * into s;

  for v_lid in select s.from_line_id union select s.to_line_id loop
    v_patch := p_plan->'lines'->v_lid::text->'patch';
    if v_patch is null or jsonb_typeof(v_patch) <> 'object' then
      continue;   -- 'wait': редът чака другата си размяна
    end if;
    x := jsonb_populate_record(null::public.stock_differences, v_patch);
    update public.stock_differences t set
      status                 = case when v_patch ? 'status' then x.status else t.status end,
      completed_by           = case when v_patch ? 'completed_by' then x.completed_by else t.completed_by end,
      completed_at           = case when v_patch ? 'completed_at' then x.completed_at else t.completed_at end,
      warehouse_response     = case when v_patch ? 'warehouse_response' then x.warehouse_response else t.warehouse_response end,
      warehouse_comment      = case when v_patch ? 'warehouse_comment' then x.warehouse_comment else t.warehouse_comment end,
      store_response         = case when v_patch ? 'store_response' then x.store_response else t.store_response end,
      store_response_by      = case when v_patch ? 'store_response_by' then x.store_response_by else t.store_response_by end,
      store_response_at      = case when v_patch ? 'store_response_at' then x.store_response_at else t.store_response_at end,
      store_response_comment = case when v_patch ? 'store_response_comment' then x.store_response_comment else t.store_response_comment end,
      return_order_number    = case when v_patch ? 'return_order_number' then x.return_order_number else t.return_order_number end
    where t.id = v_lid
    returning t.* into l;
    v_lines := v_lines || jsonb_build_array(to_jsonb(l));
  end loop;

  -- Бланките — общото правило „приключена“ (Р3б2).
  for v_rep in select distinct report_id from public.stock_differences
                where id in (s.from_line_id, s.to_line_id) and report_id is not null loop
    v_closed := public.razliki_report_close_if_done(v_rep);
    if v_closed is not null then
      v_reports := v_reports || jsonb_build_array(v_closed);
    end if;
  end loop;

  return jsonb_build_object('swap', to_jsonb(s), 'lines', v_lines, 'reports', v_reports);
end;
$$;

revoke execute on function public.razliki_swap_link(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.razliki_swap_link(jsonb, jsonb) to service_role;
revoke execute on function public.razliki_swap_unlink(uuid, text) from public, anon, authenticated;
grant execute on function public.razliki_swap_unlink(uuid, text) to service_role;
revoke execute on function public.razliki_swap_close(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.razliki_swap_close(uuid, text, jsonb) to service_role;

-- Проверка след прилагане (очаквано: и трите — {postgres=X/postgres,service_role=X/postgres},
-- prosecdef = t, proconfig = {"search_path=public, pg_temp"}):
--   select proname, proacl::text, prosecdef, proconfig, md5(prosrc) from pg_proc
--    where proname in ('razliki_swap_link', 'razliki_swap_unlink', 'razliki_swap_close');
