-- Rollback на grafik-skladove-prava-schema.sql. ПЪРВО връщане на grafik-api (версията след v69 чете колоните и без тях
-- гърми за всички), после това. Акаунтите на складовете остават само с четене, регионалният — пак с двата склада.
begin;
insert into public.grafik_audit (event, user_email, user_role, grafik_kind, success, details)
select 'grafik_access_set', 'grafik-skladove-prava 2026-12', 'admin', 'admin', true, jsonb_build_object('email', email, 'rollback', true)
  from public.grafik_access where as_manager or skip_stores <> '{}';
alter table public.grafik_access drop column if exists as_manager, drop column if exists skip_stores;
commit;
