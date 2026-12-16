-- razliki-mo1a-schema-down.sql — rollback на razliki-mo1a-schema.sql (16.12.2026,
-- сесия razliki-mo1a). ПРЕДИ това: деплой на razliki-api версия 2 (842c81a1 /
-- 90af8717) — иначе подаването и действията bs_* връщат 500.
-- ВНИМАНИЕ: drop column губи стойностите в новите колони. Бланките с
-- direction = 'between_stores' и редовете им ОСТАВАТ (триенето им е отделно
-- решение, не rollback).

drop function if exists public.razliki_bs_line_close(uuid, jsonb);

-- razliki_report_submit — обратно към тялото на Р1 (razliki-report-submit-schema.sql,
-- копирано буква по буква), ПРЕДИ да се махнат колоните, които новото тяло чете.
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

alter table public.stock_differences
  drop constraint if exists stock_differences_sender_response_check,
  drop constraint if exists stock_differences_receiver_confirm_check,
  drop constraint if exists stock_differences_escalation_reason_check;

alter table public.stock_differences
  drop column if exists sender_response,
  drop column if exists sender_response_by,
  drop column if exists sender_response_at,
  drop column if exists sender_response_comment,
  drop column if exists receiver_confirm,
  drop column if exists receiver_confirm_by,
  drop column if exists receiver_confirm_at,
  drop column if exists escalated_at,
  drop column if exists escalation_reason;

drop index if exists public.differences_reports_transfer_id_idx;

alter table public.differences_reports
  drop column if exists transfer_id,
  drop column if exists transfer_cargo_id;
