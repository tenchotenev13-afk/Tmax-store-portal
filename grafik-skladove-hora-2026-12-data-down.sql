-- Rollback на grafik-skladove-hora-2026-12-data.sql (миграция grafik_skladove_hora_2026_12) — без имена, по маркера.
-- Има ли вече график / промени за някого — външният ключ спира изтриването; НЕ се заобикаля, решава се кой ред остава.
-- grafik_staff_egn е ON DELETE CASCADE — затова изрична проверка: има ли ЕГН за импортиран ред, спира.
begin;

do $$ begin
  if exists (select 1 from public.grafik_staff_egn e join public.grafik_staff s on s.id = e.staff_id
              where s.created_by = 'import trz 2026-12 skladove') then
    raise exception 'Импортиран човек вече има ЕГН — rollback спрян (каскадата би го изтрила).';
  end if;
end $$;

delete from public.grafik_staff where created_by = 'import trz 2026-12 skladove';

insert into public.grafik_audit (event, user_email, user_role, grafik_kind, success, details)
values ('grafik_staff_import_rollback', 'import trz 2026-12 skladove', 'admin', 'admin', true, '{"source":"import trz 2026-12 skladove"}'::jsonb);

commit;
