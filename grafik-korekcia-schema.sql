-- grafik-korekcia-schema.sql — „✏️ Корекция“ на одобрен месец (решение на Тенчо 29.12.2026, вариант Б; сесия grafik-korekcia).
-- Огледало: supabase/migrations/20261229122937_grafik_korekcia.sql (+ _down.sql), приложена 29.12.2026 (apply_migration, без begin / commit).
-- Месецът остава status = 'approved' и снимката му е официалният график, докато ТРЗ одобри корекцията. Затова всичко, което чете
-- подадения месец (Excel за ТРЗ, присъствената, отчетът по хора, „Днес“, „Промени“), не се променя.
--   correction_state — NULL (няма корекция) / 'draft' (обектът подготвя) / 'submitted' (чака ТРЗ) / 'returned' (върната от ТРЗ);
--   correction       — от кой ден, кой и кога, старите букви (base), новата снимка при подаване, коментарът на ТРЗ.
-- Новите букви са в grafik_rows. grafik_correction_finish приключва корекцията наведнъж — одобрена или отказана.
-- RLS: grafik_months остава с включен RLS без политики (само service_role през grafik-api). Огледалото: таблиците на графика
-- не са в mirror-tables.txt. Rollback: grafik-korekcia-schema-down.sql.

begin;

alter table public.grafik_months
  add column correction_state text,
  add column correction jsonb;

alter table public.grafik_months
  add constraint grafik_months_correction_state_check
    check (correction_state is null or (status = 'approved' and correction_state in ('draft', 'submitted', 'returned'))),
  add constraint grafik_months_correction_check
    check ((correction_state is null) = (correction is null));

-- p: { month_id, op: 'approve' | 'cancel', at, actor, expect: [състояния], opened_at, submitted_at,
--      snapshot, fixes_delete: [id], changes_delete: [id], changes_update: [{id, planned_letter, planned_code}],
--      audit: {event, user_email, user_role, grafik_kind, store_name, month, details} }
-- approve — снимката става новата; cancel — буквите се връщат от correction.base. Връща true, ако е приключила.
create function public.grafik_correction_finish(p jsonb)
 returns boolean
 language plpgsql
 set search_path to 'public'
as $function$
declare
  v_id uuid := (p->>'month_id')::uuid;
  v_op text := p->>'op';
  v_at timestamptz := (p->>'at')::timestamptz;
  v_state text;
  v_corr jsonb;
begin
  if v_op is null or v_op not in ('approve', 'cancel') then
    raise exception 'grafik_correction_finish: непознато действие' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p->'snapshot') is distinct from 'object' or v_at is null then
    raise exception 'grafik_correction_finish: липсва снимка или час' using errcode = 'P0001';
  end if;

  select correction_state, correction into v_state, v_corr
    from grafik_months where id = v_id and status = 'approved' for update;
  -- Друг я е приключил, върнал или подал наново, докато човекът е гледал екрана → нищо не се пише.
  if not found or v_state is null
     or not (coalesce(p->'expect', '[]'::jsonb) ? v_state)
     or (v_corr->>'opened_at') is distinct from (p->>'opened_at')
     or (v_corr->>'submitted_at') is distinct from (p->>'submitted_at') then
    return false;
  end if;

  insert into grafik_audit (event, user_email, user_role, grafik_kind, store_name, month, success, details)
  select a.event, a.user_email, a.user_role, a.grafik_kind, a.store_name, a.month, true, a.details
  from jsonb_to_record(p->'audit')
       as a(event text, user_email text, user_role text, grafik_kind text, store_name text, month text, details jsonb);

  if v_op = 'cancel' then
    -- Ред, който го е нямало при отваряне, е само от корекцията.
    delete from grafik_rows r where r.month_id = v_id and not (v_corr->'base' ? r.staff_id::text);
    update grafik_rows r set
      letters = array(select jsonb_array_elements_text(b.value->'letters')),
      locked = coalesce(b.value->'locked', '{}'::jsonb),
      updated_at = v_at, updated_by = p->>'actor'
    from jsonb_each(v_corr->'base') b
    where r.month_id = v_id and r.staff_id::text = b.key
      and (r.letters is distinct from array(select jsonb_array_elements_text(b.value->'letters'))
        or r.locked is distinct from coalesce(b.value->'locked', '{}'::jsonb));
  end if;

  delete from grafik_official_fixes where month_id = v_id
    and id in (select x::uuid from jsonb_array_elements_text(coalesce(p->'fixes_delete', '[]'::jsonb)) x);
  delete from grafik_changes where month_id = v_id
    and id in (select x::uuid from jsonb_array_elements_text(coalesce(p->'changes_delete', '[]'::jsonb)) x);
  update grafik_changes c set planned_letter = u.planned_letter, planned_code = u.planned_code
    from jsonb_to_recordset(coalesce(p->'changes_update', '[]'::jsonb)) as u(id uuid, planned_letter text, planned_code text)
    where c.id = u.id and c.month_id = v_id;

  update grafik_months set snapshot = p->'snapshot', correction = null, correction_state = null, updated_at = v_at
    where id = v_id;
  return true;
end $function$;

revoke all on function public.grafik_correction_finish(jsonb) from public, anon, authenticated;
grant execute on function public.grafik_correction_finish(jsonb) to service_role;

commit;
