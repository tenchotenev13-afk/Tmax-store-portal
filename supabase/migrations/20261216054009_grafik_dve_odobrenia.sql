-- grafik-dve-odobrenia-schema.sql — Работен график: две одобрения (решение на Тенчо 16.12.2026).
-- Огледало: supabase/migrations/20261216054009_grafik_dve_odobrenia.sql (+ _down.sql), приложена 16.12.2026 (apply_migration, без begin / commit).
-- Rollback: grafik-dve-odobrenia-schema-down.sql.
--
-- ПОТОК: draft → submitted (обектът „📤 Подай“) → approved_regional (регионалният одобрява
-- РАБОТНИЯ график) → approved (ТРЗ одобрява ОФИЦИАЛНИЯ и присъствената). Admin може и двете
-- стъпки, поотделно. Връщане с коментар: от submitted — регионален / admin; от approved_regional
-- (и approved) — ТРЗ / admin. Логиката е в grafik-api; базата само пази статуса.
--
-- КОЛОНИ: regional_approved_* — кой и кога е одобрил регионално (нулират се при връщане, както approved_*).
-- grafik_daily_save — приема и approved_regional като подаден (присъствената се води по него).
--
-- ПРАВА: без промяна — grafik_months е с RLS без политики и без права за anon / authenticated;
-- create or replace пази ACL-а на функцията (само service_role).
--
-- ЗАВАРЕНИ ДАННИ (правило 9, 16.12.2026): grafik_months — Раднево 11.2026 submitted (остава =
-- чака регионалния), Козлодуй 12.2026 approved (остава = напълно одобрен), останалите draft.
-- Нищо не се мести: новата стойност само разширява CHECK-а.

begin;

do $$
declare n int;
begin
  select count(*) into n from public.grafik_months where status not in ('draft', 'submitted', 'approved');
  if n <> 0 then raise exception 'очаквани само draft / submitted / approved, намерени други: %', n; end if;
end $$;

alter table public.grafik_months drop constraint grafik_months_status_check;
alter table public.grafik_months add constraint grafik_months_status_check
  check (status in ('draft', 'submitted', 'approved_regional', 'approved'));

alter table public.grafik_months
  add column regional_approved_at      timestamptz,
  add column regional_approved_by      text,
  add column regional_approved_by_name text;

comment on column public.grafik_months.regional_approved_at is
  'Одобрение на работния график от регионалния (или admin) — стъпка 1 от 2 (16.12.2026); нулира се при връщане.';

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
    and status in ('submitted', 'approved_regional', 'approved') and month = date_trunc('month', v_day)::date for update;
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
