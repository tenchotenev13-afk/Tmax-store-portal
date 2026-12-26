-- Rollback на grafik-montana-adres-2026-12-data.sql: пак „гр.“ в двете снимки, само ако адресът още е този от миграцията.
-- Върнат и подаден наново месец има нова снимка с верния адрес от companies — не го пускай след такова подаване.
begin;
update public.grafik_months set snapshot = jsonb_set(snapshot, '{header,company_addr}', '"гр."'::jsonb, false)
 where store_name = 'Монтана' and month in ('2026-12-01', '2027-01-01')
   and snapshot->'header'->>'company_addr' = 'гр. Варна, ул. "Македония" 29А';
insert into public.grafik_audit (event, user_email, user_role, grafik_kind, store_name, success, details)
values ('grafik_admin_update', 'grafik-adresi montana 2026-12', 'admin', 'admin', 'Монтана', true, '{"field":"snapshot.header.company_addr","rollback":true}'::jsonb);
commit;
