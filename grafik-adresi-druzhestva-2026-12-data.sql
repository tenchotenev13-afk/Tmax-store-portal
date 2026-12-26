-- ПРИЛОЖЕНА 26.12.2026 (apply_migration grafik_adresi_druzhestva_2026_12, версия 20261226202924).
-- grafik-adresi-druzhestva-2026-12-data.sql — адресите на ТЦД 2 (беше NULL) и ТЦД 4 (беше само „гр.“) в companies.addr:
-- същите като на ТЦД 3 и ТЕМАКС ЮГ (решение на Тенчо 26.12.2026, сверено в търговския регистър по ЕИК). Влизат в бланките на графика.
-- Подадените месеци носят адреса в снимката си (grafik_months.snapshot) — тя НЕ се пипа.
-- Rollback — grafik-adresi-druzhestva-2026-12-data-down.sql.
do $$
declare mk constant text := 'grafik-adresi 2026-12'; r record; n int;
begin
  for r in select * from (values
      ('206360338', null::text, 'гр. Варна, ул. "Блян" 2',         '207322431'),
      ('208035189', 'гр.',      'гр. Варна, ул. "Македония" 29А',  '202885071')) v(eik, old, addr, kato) loop
    if not exists (select 1 from public.companies where eik = r.kato and addr = r.addr) then
      raise exception 'Адресът на % не е като в базата при %.', r.eik, r.kato;
    end if;
    update public.companies set addr = r.addr where eik = r.eik and addr is not distinct from r.old;
    get diagnostics n = row_count; if n <> 1 then raise exception '%: % реда вместо 1', r.eik, n; end if;
    insert into public.grafik_audit (event, user_email, user_role, grafik_kind, success, details)
    values ('grafik_admin_update', mk, 'admin', 'admin', true, jsonb_build_object('table', 'companies', 'eik', r.eik, 'was', r.old, 'addr', r.addr));
  end loop;
end $$;
