-- patna-fill-gap-schema.sql — „Пътна книжка“, етап 2а (24.12.2026, сесия patna-etap2a).
-- Само НОВА функция patna_fill_gap; таблици, колони и стойности не се променят,
-- затова няма ред за Живко. Rollback: patna-fill-gap-schema-down.sql.
-- Миграция patna_fill_gap, версия 20261224193121, приложена 24.12.2026 (apply_migration).
-- Проверено след нея: тялото в базата = файла (md5); EXECUTE — само service_role; anon през REST → 42501.
--
-- Попълва дупка между два съседни записа на колата с един нов ден — проверка и
-- запис в ЕДНА транзакция, под заключване на колата (като patna_save_day).
-- Съседите не се променят: новият ред започва от крайния км на предишния и
-- свършва на началния км на следващия. Отказ → {"blocked": "..."} без запис.
-- Правата по подразбиране дават EXECUTE на anon върху нова функция — затова revoke.
create function public.patna_fill_gap(p_vehicle_id bigint, p_day date, p_start_km integer, p_end_km integer, p_route text, p_user_email text)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v    public.patna_vehicles;
  prev public.patna_entries;
  nxt  public.patna_entries;
  r    public.patna_entries;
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
  if not found or prev.end_km is null then return jsonb_build_object('blocked', 'no_gap'); end if;
  select * into nxt from public.patna_entries e
   where e.vehicle_id = v.id and e.day > p_day order by e.day limit 1;
  if not found then return jsonb_build_object('blocked', 'no_gap'); end if;
  if p_end_km < p_start_km or p_start_km <> prev.end_km or p_end_km <> nxt.start_km then
    return jsonb_build_object('blocked', 'gap_km', 'start_km', prev.end_km, 'end_km', nxt.start_km);
  end if;

  insert into public.patna_entries (vehicle_id, user_email, day, start_km, end_km, route)
  values (v.id, p_user_email, p_day, p_start_km, p_end_km, p_route)
  returning * into r;
  return jsonb_build_object('entry', to_jsonb(r));
end;
$$;

revoke all on function public.patna_fill_gap(bigint, date, integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.patna_fill_gap(bigint, date, integer, integer, text, text) to service_role;
