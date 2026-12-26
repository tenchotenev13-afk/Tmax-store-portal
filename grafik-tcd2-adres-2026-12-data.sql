-- grafik-tcd2-adres-2026-12-data.sql — адресът на дружеството на логистичните складове (ТЦД 2, ЕИК 206360338), сега NULL.
-- __ADDR__ се подава при apply_migration: другите дружества са с РАЗЛИЧНИ адреси, затова кой — решава Тенчо.
-- Rollback: update public.companies set addr = null where eik = '206360338' and addr = '<подаденият>';
do $$
declare a constant text := btrim('__ADDR__'); n int;
begin
  if a = '' or a like '\_\_%' then raise exception 'Няма подаден адрес.'; end if;
  update public.companies set addr = a where eik = '206360338' and addr is null;
  get diagnostics n = row_count; if n <> 1 then raise exception 'адрес: % реда вместо 1', n; end if;
  insert into public.grafik_audit (event, user_email, user_role, grafik_kind, success, details)
  values ('grafik_admin_update', 'grafik-tcd2-adres 2026-12', 'admin', 'admin', true, jsonb_build_object('table', 'companies', 'eik', '206360338', 'addr', a));
end $$;
