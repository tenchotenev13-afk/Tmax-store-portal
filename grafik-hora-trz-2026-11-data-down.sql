-- Rollback на grafik-hora-trz-2026-11-data.sql (миграция grafik_hora_trz_2026_11) — без имена: по маркера и одита.
-- 1. Новите хора: DELETE по created_by. Ако някой вече има график / промени / ЕГН, външният ключ спира
--    изтриването — тогава НЕ се заобикаля, а се решава кой ред остава.
-- 2. Преименуваните: старото full_name и short_name от grafik_audit, само докато името е още това от импорта.
--    grafik_staff_egn е ON DELETE CASCADE — затова изрична проверка: има ли ЕГН за импортиран ред, спира.
begin;

do $$ begin
  if exists (select 1 from public.grafik_staff_egn e join public.grafik_staff s on s.id = e.staff_id
              where s.created_by = 'import trz 2026-11') then
    raise exception 'Импортиран човек вече има ЕГН — rollback спрян (каскадата би го изтрила).';
  end if;
end $$;

delete from public.grafik_staff where created_by = 'import trz 2026-11';

update public.grafik_staff s
   set full_name = a.details->>'old_full', short_name = a.details->>'old_short',
       updated_by = 'rollback import trz 2026-11', updated_at = now()
  from public.grafik_audit a
 where a.event = 'grafik_staff_rename_import' and a.user_email = 'import trz 2026-11'
   and (a.details->>'id')::uuid = s.id and s.full_name = a.details->>'new_full';

insert into public.grafik_audit (event, user_email, user_role, grafik_kind, success, details)
values ('grafik_staff_import_rollback', 'import trz 2026-11', 'admin', 'admin', true, '{"source":"import trz 2026-11"}'::jsonb);

commit;
