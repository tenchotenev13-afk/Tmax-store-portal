-- Rollback на grafik-adresi-druzhestva-2026-12-data.sql: старите стойности, само ако адресът още е този от миграцията.
begin;
update public.companies set addr = null  where eik = '206360338' and addr = 'гр. Варна, ул. "Блян" 2';
update public.companies set addr = 'гр.' where eik = '208035189' and addr = 'гр. Варна, ул. "Македония" 29А';
insert into public.grafik_audit (event, user_email, user_role, grafik_kind, success, details)
values ('grafik_admin_update', 'grafik-adresi 2026-12', 'admin', 'admin', true, '{"table":"companies","rollback":true}'::jsonb);
commit;
