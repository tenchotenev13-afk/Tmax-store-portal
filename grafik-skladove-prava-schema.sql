-- grafik-skladove-prava-schema.sql — Работен график: права само в графика, по акаунт (решение на Тенчо 26.12.2026;
-- сесия grafik-skladove-prava). Rollback — grafik-skladove-prava-schema-down.sql.
--
-- ПРИЛОЖЕНА 26.12.2026 (apply_migration grafik_skladove_prava, версия 20261226192314).
--
-- ЗАЩО: общите акаунти на двата склада (роля logistics) стават управители на своя склад само в графика, а регионалният
-- с двата склада остава регионален само за Търговище. Ролята и assigned_stores в users важат за целия портал — не се пипат.
--   as_manager  — при list = 'edit': правата на управител за users.store_name;
--   skip_stores — обекти от assigned_stores, за които не е регионален в графика (само чете).
--
-- ПРАВА: без промяна — grafik_access е без права за anon / authenticated / mirror_reader (списъкът не е публичен).
-- Изпълнява се ПРЕДИ деплоя на grafik-api, който чете колоните; v69 изброява своите и не ги вижда — дотогава нищо не се променя.
-- apply_migration е една транзакция — без begin / commit.

alter table public.grafik_access
  add column as_manager  boolean not null default false,
  add column skip_stores text[]  not null default '{}';

do $$
declare mk constant text := 'grafik-skladove-prava 2026-12'; n int;
begin
  if (select count(*) from public.users where active and role = 'logistics'
       and (email, store_name) in (('logistichen@temax.bg', 'Логистичен склад Добрич'), ('logistichen2@temax.bg', 'Логистичен склад Търговище'))) <> 2 then
    raise exception 'Общите акаунти на складовете не са каквито очакваме.';
  end if;
  if not exists (select 1 from public.users where email = 'v.filev@temax.bg' and is_regional
       and assigned_stores @> array['Логистичен склад Добрич', 'Логистичен склад Търговище']) then
    raise exception 'Регионалният не е с двата склада.';
  end if;
  update public.grafik_access set as_manager = true where list = 'edit' and email in ('logistichen@temax.bg', 'logistichen2@temax.bg');
  get diagnostics n = row_count; if n <> 2 then raise exception 'as_manager: % реда вместо 2', n; end if;
  update public.grafik_access set skip_stores = array['Логистичен склад Добрич'] where list = 'edit' and email = 'v.filev@temax.bg';
  get diagnostics n = row_count; if n <> 1 then raise exception 'skip_stores: % реда вместо 1', n; end if;
  insert into public.grafik_audit (event, user_email, user_role, grafik_kind, success, details)
  select 'grafik_access_set', mk, 'admin', 'admin', true,
         jsonb_build_object('email', email, 'set', jsonb_build_object('as_manager', as_manager, 'skip_stores', skip_stores))
    from public.grafik_access where as_manager or skip_stores <> '{}';
end $$;
