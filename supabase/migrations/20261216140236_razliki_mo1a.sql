-- razliki-mo1a-schema.sql — Разлики между обекти, МО1а (16.12.2026, сесия
-- razliki-mo1a; claude/razliki-mezhdu-obekti-dizajn.md т.2, т.8, т.10;
-- решенията на Тенчо 16.12 — т.11 / раздел „Решения“).
-- Нова посока 'between_stores' в СЪЩИТЕ таблици (без CHECK по direction —
-- такъв няма и досега). Записът по новите колони — само през razliki-api
-- (service ключ). Anon UPDATE върху двете таблици остава до 3д (след Р4).
--
--   differences_reports.transfer_id / transfer_cargo_id — превозът и товарът
--     от Трансфери (без FK: Трансфери се чистят / архивират, виж 16.11).
--   stock_differences — разговорът изпращач ↔ получател и ескалацията:
--     sender_response (+ _by / _at / _comment), receiver_confirm (+ _by / _at),
--     escalated_at, escalation_reason. Затварянето — СЪЩЕСТВУВАЩИТЕ колони
--     (status 'received' + completed_*, при ескалация + resolution_comment /
--     resolved_*). Нова стойност на status няма.
--   Бутоните на изпращача по категория (решение 1, rules.js RZ_BS_SENDER_BY_CAT):
--     undelivered (липса)  → send_next „Изпращам със следващия превоз“ /
--                            accept_by_doc „Приемете по документ“ / disagree
--     excess (излишък)     → return_next „Върнете със следващия превоз“ /
--                            keep „Задръжте го“ / disagree
--     damaged (повредено)  → send_next „Изпращам замяна със следващия превоз“ /
--                            accept_by_doc „Приемете, правя корекция в SAP“ / disagree
--     „Друг артикул“ = два реда (undelivered + excess) — wrong_item не влиза.
--   receiver_confirm: accepted ↔ send_next / return_next;
--                     written_off ↔ accept_by_doc / keep.
--
--   razliki_report_submit — същото тяло като razliki-report-submit-schema.sql
--     (Р1; md5 на живото тяло = файла, 16.12) + двете нови колони в insert-а
--     на бланката. Другите посоки ги подават null (rzReportRows не ги носи).
--   razliki_bs_line_close(p_line_id, p_patch) — „Прието“ / „Изписано“ на
--     получателя и „Приключи“ на регионален / Контролинг: редът става
--     'received' и, ако е последният, бланката — reviewed. Само ред на бланка
--     'between_stores'; бял списък на колоните; ред, вече 'received' → null.
--     БЕЗ email_pending (тази посока няма имейл до доставчик) — затова не е
--     razliki_line_receive, която го вдига извън interstore / wrong_receipt.
--
-- Сверено преди миграцията (16.12.2026, MCP — само четене):
--   * новите колони ги няма; единственият CHECK по двете таблици е
--     stock_differences_store_response_check; индекс на differences_reports —
--     само pkey; direction днес: interstore 885, supplier 832, wrong_receipt 36.
--   * Функциите, които четат двете таблици (checklist_portal_values,
--     razliki_line_receive, razliki_report_delete, razliki_report_submit,
--     razliki_return_sync_trg, stock_diff_store_done, stock_diff_sync_lines_trg)
--     не правят insert … select * — нова колона не ги чупи;
--     stock_diff_store_done брои само direction = 'interstore'.
--   * Права: табличен SELECT за anon / authenticated / mirror_reader →
--     новите колони са четими сами (огледалото — ред в zhivko-opashka.md).
--   * Default privileges дават EXECUTE на PUBLIC (`=X/`) → revoke от public,
--     anon, authenticated (CLAUDE.md, „Сигурност“).
--
-- Rollback: razliki-mo1a-schema-down.sql (ПРЕДИ него — деплой на razliki-api
-- версия 2, иначе подаването връща 500).
-- Огледало (Живко): 11 колони + нова стойност на direction — zhivko-opashka.md.

alter table public.differences_reports
  add column transfer_id uuid null,
  add column transfer_cargo_id uuid null;

create index differences_reports_transfer_id_idx
  on public.differences_reports (transfer_id) where transfer_id is not null;

alter table public.stock_differences
  add column sender_response text null,
  add column sender_response_by text null,
  add column sender_response_at timestamptz null,
  add column sender_response_comment text null,
  add column receiver_confirm text null,
  add column receiver_confirm_by text null,
  add column receiver_confirm_at timestamptz null,
  add column escalated_at timestamptz null,
  add column escalation_reason text null;

alter table public.stock_differences
  add constraint stock_differences_sender_response_check
    check (sender_response in ('send_next', 'accept_by_doc', 'return_next', 'keep', 'disagree')),
  add constraint stock_differences_receiver_confirm_check
    check (receiver_confirm in ('accepted', 'written_off')),
  add constraint stock_differences_escalation_reason_check
    check (escalation_reason in ('deadline', 'disagree'));

create or replace function public.razliki_report_submit(p_report jsonb, p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r public.differences_reports;
  n integer;
begin
  if p_report is null or jsonb_typeof(p_report) <> 'object' then
    raise exception 'razliki_report_submit: p_report трябва да е обект' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'razliki_report_submit: p_lines трябва да е непразен масив' using errcode = '22023';
  end if;

  insert into public.differences_reports
    (direction, store_name, counterpart, document_number, outbound_doc, doc_date,
     submitted_by, general_comment, photos, no_document, no_inbound, reviewed,
     transfer_id, transfer_cargo_id)
  select x.direction, x.store_name, x.counterpart, x.document_number, x.outbound_doc, x.doc_date,
         x.submitted_by, x.general_comment, coalesce(x.photos, '[]'::jsonb),
         coalesce(x.no_document, false), coalesce(x.no_inbound, false), false,
         x.transfer_id, x.transfer_cargo_id
    from jsonb_populate_record(null::public.differences_reports, p_report) x
  returning * into r;

  insert into public.stock_differences
    (report_id, store_name, supplier, material_code, material_name, quantity,
     quantity_supplier_doc, quantity_received, difference_category, reads_as_code,
     unit, comment, order_number, status, created_by)
  select r.id, r.store_name, r.counterpart, x.material_code, x.material_name, x.quantity,
         x.quantity_supplier_doc, x.quantity_received, x.difference_category, x.reads_as_code,
         x.unit, x.comment, x.order_number, coalesce(x.status, 'new'), x.created_by
    from jsonb_populate_recordset(null::public.stock_differences, p_lines) x;
  get diagnostics n = row_count;

  return jsonb_build_object('report', to_jsonb(r), 'lines', n);
end;
$$;

create or replace function public.razliki_bs_line_close(p_line_id uuid, p_patch jsonb)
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
  v_dir text;
  v_closed boolean := false;
begin
  if p_line_id is null then
    raise exception 'razliki_bs_line_close: p_line_id е задължителен' using errcode = '22023';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'razliki_bs_line_close: p_patch трябва да е обект' using errcode = '22023';
  end if;
  if (p_patch->>'status') is distinct from 'received' then
    raise exception 'razliki_bs_line_close: status трябва да е received' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_patch) k
              where k not in ('status', 'completed_by', 'completed_at',
                              'receiver_confirm', 'receiver_confirm_by', 'receiver_confirm_at',
                              'resolution_comment', 'resolved_by', 'resolved_at')) then
    raise exception 'razliki_bs_line_close: непозволена колона' using errcode = '22023';
  end if;
  x := jsonb_populate_record(null::public.stock_differences, p_patch);

  select s.report_id, d.direction into v_report, v_dir
    from public.stock_differences s
    left join public.differences_reports d on d.id = s.report_id
   where s.id = p_line_id;
  if v_report is null or v_dir is distinct from 'between_stores' then
    return null;
  end if;
  perform 1 from public.differences_reports where id = v_report for update;

  update public.stock_differences t set
    status              = 'received',
    completed_by        = x.completed_by,
    completed_at        = x.completed_at,
    receiver_confirm    = case when p_patch ? 'receiver_confirm'    then x.receiver_confirm    else t.receiver_confirm end,
    receiver_confirm_by = case when p_patch ? 'receiver_confirm_by' then x.receiver_confirm_by else t.receiver_confirm_by end,
    receiver_confirm_at = case when p_patch ? 'receiver_confirm_at' then x.receiver_confirm_at else t.receiver_confirm_at end,
    resolution_comment  = case when p_patch ? 'resolution_comment'  then x.resolution_comment  else t.resolution_comment end,
    resolved_by         = case when p_patch ? 'resolved_by'         then x.resolved_by         else t.resolved_by end,
    resolved_at         = case when p_patch ? 'resolved_at'         then x.resolved_at         else t.resolved_at end
  where t.id = p_line_id and t.status is distinct from 'received'
  returning t.* into l;
  if not found then
    return null;
  end if;

  if not exists (
       select 1 from public.stock_differences s
        where s.report_id = l.report_id and s.status is distinct from 'received') then
    update public.differences_reports d set reviewed = true
     where d.id = l.report_id
    returning d.* into r;
    v_closed := found;
  end if;

  return jsonb_build_object('line', to_jsonb(l), 'report', case when v_closed then to_jsonb(r) else null end);
end;
$$;

revoke execute on function public.razliki_bs_line_close(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.razliki_bs_line_close(uuid, jsonb) to service_role;
revoke execute on function public.razliki_report_submit(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.razliki_report_submit(jsonb, jsonb) to service_role;

-- Проверка след прилагане:
--   select table_name, column_name, data_type from information_schema.columns
--    where table_schema = 'public' and column_name in ('transfer_id', 'transfer_cargo_id',
--      'sender_response', 'sender_response_by', 'sender_response_at', 'sender_response_comment',
--      'receiver_confirm', 'receiver_confirm_by', 'receiver_confirm_at', 'escalated_at', 'escalation_reason')
--      and table_name in ('differences_reports', 'stock_differences');          -- 11 реда
--   select conname from pg_constraint where conname like 'stock_differences_%_check';  -- 4
--   select proname, proacl::text, prosecdef, proconfig from pg_proc
--    where proname in ('razliki_report_submit', 'razliki_bs_line_close');
--   (очаквано за двете: {postgres=X/postgres,service_role=X/postgres}, t,
--    {"search_path=public, pg_temp"})
