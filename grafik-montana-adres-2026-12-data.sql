-- ПРИЛОЖЕНА 26.12.2026 (apply_migration grafik_montana_adres_snimki_2026_12, версия 20261226203832).
-- Монтана (ТЦД 4), 12.2026 и 01.2027 — одобрени преди поправката на адреса; снимката носеше „гр.“. Сменя се САМО
-- snapshot.header.company_addr (решение на Тенчо 26.12.2026): букви, кодове, часове, статус, одобрения и дати (вкл. updated_at)
-- остават; md5 на целия ред без адреса се сверява вътре и при разлика всичко се връща.
-- Rollback — grafik-montana-adres-2026-12-data-down.sql.
do $$
declare mk constant text := 'grafik-adresi montana 2026-12'; a text; before_ text; after_ text; n int;
begin
  select addr into strict a from public.companies where eik = '208035189';
  if a is distinct from 'гр. Варна, ул. "Македония" 29А' then raise exception 'Адресът на дружеството е друг: %', a; end if;
  select md5(string_agg((to_jsonb(m) #- '{snapshot,header,company_addr}')::text, '|' order by m.month)) into before_
    from public.grafik_months m where m.store_name = 'Монтана' and m.month in ('2026-12-01', '2027-01-01');
  update public.grafik_months m set snapshot = jsonb_set(m.snapshot, '{header,company_addr}', to_jsonb(a), false)
   where m.store_name = 'Монтана' and m.month in ('2026-12-01', '2027-01-01') and m.status = 'approved'
     and m.snapshot->'header'->>'company_addr' = 'гр.' and m.snapshot->'header'->>'company_eik' = '208035189';
  get diagnostics n = row_count; if n <> 2 then raise exception '% реда вместо 2', n; end if;
  select md5(string_agg((to_jsonb(m) #- '{snapshot,header,company_addr}')::text, '|' order by m.month)) into after_
    from public.grafik_months m where m.store_name = 'Монтана' and m.month in ('2026-12-01', '2027-01-01');
  if before_ is distinct from after_ then raise exception 'Променено е и друго освен адреса.'; end if;
  insert into public.grafik_audit (event, user_email, user_role, grafik_kind, store_name, month, success, details)
  select 'grafik_admin_update', mk, 'admin', 'admin', m.store_name, m.month, true,
         jsonb_build_object('table', 'grafik_months', 'field', 'snapshot.header.company_addr', 'was', 'гр.', 'addr', a)
    from public.grafik_months m where m.store_name = 'Монтана' and m.month in ('2026-12-01', '2027-01-01');
end $$;
