-- patna-save-day-locked-schema.sql — „Пътна книжка“, етап 3 (решение на Тенчо, 26.12.2026, сесия patna-etap3).
-- Само тялото на patna_save_day; няма нова таблица, колона или стойност → ред за Живко НЯМА.
-- Rollback: patna-save-day-locked-schema-down.sql (предишното тяло).
-- Миграция patna_save_day_locked, версия 20261226200732, приложена 26.12.2026 (apply_migration).
-- Проверено: преди нея живото тяло = patna-schema.sql, след нея = този файл (md5); EXECUTE — само service_role.
--
-- Преди: последен ден без краен км в подаден / заключен месец спираше всеки следващ нов ден
-- ('prev_submitted'). Сега новият ден попълва САМО end_km на този ред — само ако е празен и
-- само с началния км на новия запис. Друго в заключен месец не се пипа: нов ден в него пак е
-- 'submitted'. updated_at се мени, за да види огледалото промяната.
create or replace function public.patna_save_day(p_vehicle_id bigint, p_day date, p_start_km integer, p_route text, p_user_email text)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v    public.patna_vehicles;
  prev public.patna_entries;
  r    public.patna_entries;
  v_closed date;
begin
  select * into v from public.patna_vehicles where id = p_vehicle_id for update;
  if not found then return jsonb_build_object('blocked', 'vehicle'); end if;
  if v.user_email is null or lower(v.user_email) is distinct from lower(p_user_email) then
    return jsonb_build_object('blocked', 'owner');
  end if;
  if exists (select 1 from public.patna_months m
              where m.vehicle_id = v.id and m.month = date_trunc('month', p_day)::date) then
    return jsonb_build_object('blocked', 'submitted');
  end if;
  if exists (select 1 from public.patna_entries e where e.vehicle_id = v.id and e.day = p_day) then
    return jsonb_build_object('blocked', 'exists');
  end if;

  select * into prev from public.patna_entries e
   where e.vehicle_id = v.id and e.day < p_day order by e.day desc limit 1;
  if found then
    if p_start_km < coalesce(prev.end_km, prev.start_km) then
      return jsonb_build_object('blocked', 'km', 'last_km', coalesce(prev.end_km, prev.start_km), 'last_day', prev.day);
    end if;
    if prev.end_km is null and btrim(coalesce(prev.note, '')) <> 'смяна на кола' then
      update public.patna_entries set end_km = p_start_km, updated_at = now() where id = prev.id and end_km is null;
      if found then v_closed := prev.day; end if;
    end if;
  end if;

  insert into public.patna_entries (vehicle_id, user_email, day, start_km, route)
  values (v.id, p_user_email, p_day, p_start_km, p_route)
  returning * into r;
  return jsonb_build_object('entry', to_jsonb(r), 'closed_day', v_closed);
end;
$$;

-- create or replace пази правата; повторени са, за да не зависят от това.
revoke all on function public.patna_save_day(bigint, date, integer, text, text) from public, anon, authenticated;
grant execute on function public.patna_save_day(bigint, date, integer, text, text) to service_role;
