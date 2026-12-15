-- razliki-report-submit-schema.sql — rpc razliki_report_submit (14.12.2026,
-- сесия razliki-r1; етап Р1 от claude/spravochnici-razliki-dizajn.md, т.5).
-- Подаването на бланка за разлики (D1, submitDiffReport) — бланка + редове в
-- ЕДНА транзакция. Дотогава бяха две заявки от браузъра (POST на бланката,
-- после суров POST на редовете) и при паднала втора оставаше бланка без
-- редове. Вика я само едж функцията razliki-api със service ключа
-- (repo.ts, SUBMIT_RPC); кой / кога / статусът са сметнати там (rules.js,
-- rzReportRows). Тук: обектът и доставчикът на редовете — от бланката, не от
-- входа; reviewed = false; status по подразбиране 'new'.
-- Rollback: razliki-report-submit-schema-down.sql.
--
-- Сверено преди миграцията (14.12.2026, MCP — само четене):
--   * функция с това име няма; differences_reports / stock_differences —
--     собственик postgres, RLS включен, без FORCE (DEFINER като собственика
--     минава покрай политиките — както stock_diff_sync_*).
--   * Default privileges на postgres за функции в public дават EXECUTE на
--     anon и authenticated, а вграденото — на PUBLIC (`=X/`). Затова revoke
--     от public, anon, authenticated (CLAUDE.md, „Сигурност“).
--   * Тригерите stock_diff_sync_reports_ins / stock_diff_sync_lines_ins са
--     FOR EACH STATEMENT: функцията прави точно ДВА insert-а (един за
--     бланката, един insert … select за всички редове) → всеки тригер тръгва
--     веднъж, точно както при двете заявки досега.
--
-- Огледало (Живко): нищо — нова функция, без таблица / колона / статус.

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
     submitted_by, general_comment, photos, no_document, no_inbound, reviewed)
  select x.direction, x.store_name, x.counterpart, x.document_number, x.outbound_doc, x.doc_date,
         x.submitted_by, x.general_comment, coalesce(x.photos, '[]'::jsonb),
         coalesce(x.no_document, false), coalesce(x.no_inbound, false), false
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

revoke execute on function public.razliki_report_submit(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.razliki_report_submit(jsonb, jsonb) to service_role;

-- Проверка след прилагане (очаквано: {postgres=X/postgres,service_role=X/postgres}, prosecdef = t,
-- proconfig = {"search_path=public, pg_temp"}):
--   select proacl::text, prosecdef, proconfig from pg_proc where proname = 'razliki_report_submit';
