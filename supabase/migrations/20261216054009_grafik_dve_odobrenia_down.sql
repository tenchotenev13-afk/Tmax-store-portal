-- grafik-dve-odobrenia-schema-down.sql — rollback на grafik-dve-odobrenia-schema.sql.
-- Месеците, одобрени само регионално, стават отново „подадени“ (кой и кога — само в одита, grafik_approve_regional).
-- Преди rollback: grafik-api трябва да е върнат на версия, която не пише / чете regional_approved_*
-- (иначе repo.ts пада с 42703) и не пише статус approved_regional (иначе CHECK отказва).

begin;
update public.grafik_months set status = 'submitted' where status = 'approved_regional';
alter table public.grafik_months drop constraint grafik_months_status_check;
alter table public.grafik_months add constraint grafik_months_status_check
  check (status in ('draft', 'submitted', 'approved'));
alter table public.grafik_months
  drop column regional_approved_at,
  drop column regional_approved_by,
  drop column regional_approved_by_name;

CREATE OR REPLACE FUNCTION public.grafik_daily_save(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid; v_now timestamptz := now();
  v_month uuid := (p->>'month_id')::uuid;
  v_day date := (p->>'day')::date;
  v_dn int := extract(day from (p->>'day')::date)::int;
  v_corr boolean := jsonb_typeof(p->'correction') = 'object';
begin
  perform 1 from grafik_months where id = v_month and store_name = p->>'store_name'
    and status in ('submitted', 'approved') and month = date_trunc('month', v_day)::date for update;
  if not found then raise exception 'grafik_daily_save: месецът не е подаден' using errcode = 'P0001'; end if;

  insert into grafik_daily (store_name, month_id, day, marked_by, marked_by_name, late, marked_at,
                            corrected_by, corrected_by_name, corrected_at, correct_reason)
  values (p->>'store_name', v_month, v_day, p->>'actor', p->>'actor_name', coalesce((p->>'late')::boolean, false), v_now,
          case when v_corr then p->>'actor' end, case when v_corr then p->>'actor_name' end,
          case when v_corr then v_now end, case when v_corr then p->'correction'->>'reason' end)
  on conflict (store_name, day) do update set
    updated_by = excluded.marked_by, updated_by_name = excluded.marked_by_name, updated_at = v_now,
    corrected_by = coalesce(excluded.corrected_by, grafik_daily.corrected_by),
    corrected_by_name = coalesce(excluded.corrected_by_name, grafik_daily.corrected_by_name),
    corrected_at = coalesce(excluded.corrected_at, grafik_daily.corrected_at),
    correct_reason = coalesce(excluded.correct_reason, grafik_daily.correct_reason)
  returning id into v_id;

  delete from grafik_changes where month_id = v_month and day = v_dn
    and id in (select x::uuid from jsonb_array_elements_text(coalesce(p->'changes_delete', '[]'::jsonb)) x);

  insert into grafik_changes (month_id, staff_id, day, planned_letter, planned_code, actual, reason, trip_store, source,
                              created_by, updated_by, created_at, updated_at)
  select v_month, c.staff_id, v_dn, c.planned_letter, c.planned_code, c.actual, c.reason, c.trip_store, 'daily',
         p->>'actor', p->>'actor', v_now, v_now
  from jsonb_to_recordset(coalesce(p->'changes_upsert', '[]'::jsonb))
       as c(staff_id uuid, planned_letter text, planned_code text, actual text, reason text, trip_store text)
  on conflict (month_id, staff_id, day) do update set
    planned_letter = excluded.planned_letter, planned_code = excluded.planned_code, actual = excluded.actual,
    reason = excluded.reason, trip_store = excluded.trip_store, source = 'daily',
    updated_by = excluded.updated_by, updated_at = v_now;

  delete from grafik_daily_marks where daily_id = v_id;
  insert into grafik_daily_marks (daily_id, staff_id, planned_letter, state, actual, trip_store, note, change_id, marked_by, marked_at)
  select v_id, m.staff_id, m.planned_letter, m.state, m.actual, m.trip_store, m.note,
         (select gc.id from grafik_changes gc where gc.month_id = v_month and gc.staff_id = m.staff_id and gc.day = v_dn),
         p->>'actor', v_now
  from jsonb_to_recordset(coalesce(p->'marks', '[]'::jsonb))
       as m(staff_id uuid, planned_letter text, state text, actual text, trip_store text, note text);

  return v_id;
end $function$;

commit;
