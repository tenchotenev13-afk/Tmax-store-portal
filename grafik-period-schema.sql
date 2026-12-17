-- grafik-period-schema.sql — Работен график: отсъствие като ПЕРИОД в „✎ Промени“ (решение на Тенчо 17.12.2026,
-- по сигнал от Станислава; сесия grafik-otsastvia-period).
-- Огледало: supabase/migrations/20261217191656_grafik_period.sql (+ _down.sql), приложена 17.12.2026 (apply_migration, без begin / commit).
-- Rollback: grafik-period-schema-down.sql.
--
-- period_id — всички дни на един период (Б, О, Н, Д, А, С, Майч за един служител от–до в месеца) носят
-- еднакъв period_id; единичната промяна е с NULL. При човек с 2 договора огледаните редове на втория
-- договор са със СЪЩИЯ period_id. Периодът се удължава / съкращава / трие като цяло през
-- grafik_changes_period_save — изтриване + вмъкване в ЕДНА транзакция (всичко или нищо).
--
-- grafik_changes_period_save(p jsonb) — вика я само grafik-api (service_role). Всички проверки
-- (права, прозорец на обекта, снимка, буква, засичане с други промени, ТРЗ) са в grafik-api; тук —
-- заключване на месеца и защита от състезание: ако между проверката и записа някой е пипнал дните,
-- броят не съвпада → изключение → нищо не е записано.
--   p = { store_name, month_id, period_id, actor,
--         delete_ids: [uuid] — редове на ТОЗИ период, които излизат (само неотразени в ТРЗ),
--         upsert: [{ staff_id, day, planned_letter, planned_code, actual, reason }] — дните на периода;
--                 съществуващ ред за деня се присъединява само ако е със СЪЩОТО „реално“, без отметка
--                 за ТРЗ и без друг период }
--
-- grafik_daily_save — „✅ Днес“ с ДРУГО „реално“ за ден от период откъсва деня (period_id = NULL);
-- същото „реално“ пази period_id. Иначе без промяна (create or replace пази ACL-а — само service_role).
--
-- ПРАВА: grafik_changes е с RLS без политики и без права за anon / authenticated; не е в огледалото
-- (tools/mirror-key/mirror-tables.txt) — grant за mirror_reader НЕ се дава, както за всички grafik_*.
-- Новата функция — само service_role.
-- ЗАВАРЕНИ ДАННИ (правило 9, 17.12.2026): grafik_changes — 2 реда (Б manual, Б daily); новата колона е NULL
-- за тях (единични промени). Нищо не се мести.

begin;

alter table public.grafik_changes add column period_id uuid;
comment on column public.grafik_changes.period_id is
  'Период на отсъствие (17.12.2026): еднакъв за всички дни на периода (и огледалото на 2-рия договор); NULL — единична промяна.';
create index grafik_changes_period on public.grafik_changes (period_id) where period_id is not null;

create or replace function public.grafik_changes_period_save(p jsonb)
 returns int
 language plpgsql
 set search_path to 'public'
as $function$
declare
  v_now timestamptz := now();
  v_month uuid := (p->>'month_id')::uuid;
  v_pid uuid := (p->>'period_id')::uuid;
  v_del int := jsonb_array_length(coalesce(p->'delete_ids', '[]'::jsonb));
  v_up int := jsonb_array_length(coalesce(p->'upsert', '[]'::jsonb));
  n int;
begin
  if v_pid is null then raise exception 'grafik_changes_period_save: липсва period_id' using errcode = 'P0001'; end if;
  perform 1 from grafik_months where id = v_month and store_name = p->>'store_name'
    and status in ('submitted', 'approved_regional', 'approved') for update;
  if not found then raise exception 'grafik_changes_period_save: месецът не е подаден' using errcode = 'P0001'; end if;

  delete from grafik_changes where month_id = v_month and period_id = v_pid and not trz_done
    and id in (select x::uuid from jsonb_array_elements_text(coalesce(p->'delete_ids', '[]'::jsonb)) x);
  get diagnostics n = row_count;
  if n <> v_del then raise exception 'grafik_changes_period_save: периодът е променен междувременно' using errcode = 'P0001'; end if;

  insert into grafik_changes (month_id, staff_id, day, planned_letter, planned_code, actual, reason, trip_store, source, period_id,
                              created_by, updated_by, created_at, updated_at)
  select v_month, c.staff_id, c.day, c.planned_letter, c.planned_code, c.actual, c.reason, null, 'manual', v_pid,
         p->>'actor', p->>'actor', v_now, v_now
  from jsonb_to_recordset(coalesce(p->'upsert', '[]'::jsonb))
       as c(staff_id uuid, day int, planned_letter text, planned_code text, actual text, reason text)
  on conflict (month_id, staff_id, day) do update set
    planned_letter = excluded.planned_letter, planned_code = excluded.planned_code, reason = excluded.reason,
    period_id = v_pid, updated_by = excluded.updated_by, updated_at = v_now
  where grafik_changes.actual = excluded.actual and not grafik_changes.trz_done
    and (grafik_changes.period_id is null or grafik_changes.period_id = v_pid);
  get diagnostics n = row_count;
  if n <> v_up then raise exception 'grafik_changes_period_save: денят е променен междувременно' using errcode = 'P0001'; end if;

  return v_up;
end $function$;
revoke all on function public.grafik_changes_period_save(jsonb) from public, anon, authenticated;
grant execute on function public.grafik_changes_period_save(jsonb) to service_role;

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
    -- 17.12.2026: друго „реално“ за ден от период → денят се откъсва от периода.
    period_id = case when grafik_changes.actual = excluded.actual then grafik_changes.period_id end,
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
