-- grafik-smeni-po-rezhim-data.sql — Работен график: „цял ден“ по режима (решение на Тенчо 23.12.2026, сесия
-- grafik-smeni-po-rezhim; ВТР чл. 18–19). „ЗД“ и „ЗД/1“ са едно и също: Зима 1 → Д5/З (08:00–19:30, 10,5 ч.),
-- Зима 2 → Д4/З (08:00–19:00, 10 ч.), лято → Д4/Л (08:00–20:00, 11 ч.); неделя (Д6/1, 9 ч.) — без промяна.
-- Числото „10“ → Д4/З само в Зима 2 (app_settings.grafik_hours_codes); в Зима 1 — без код → обикновената смяна по договора.
-- Само данни: grafik_letter_map (общите редове, договор 8 ч.) и един ред в app_settings; без промяна по схемата, без ред за огледалото.
-- Rollback: grafik-smeni-po-rezhim-data-down.sql.
--
-- ПРЕДИ push-а на кода. Подадените месеци не се местят: grafik.js им връща старите редове (GrafikEngine.oldDaySetup),
-- и старото „10“, докато снимката им е без regime_shifts.
-- Страничен ефект, нарочен: ЗД в Зима 1 става със същия код като ЛД → Д4/З отпада и като стъпка в изравняването.
--
-- Блокът спира всичко, ако заварените редове не са каквито са сверени на 23.12.2026.

do $$
declare
  vtr constant uuid := '6a1d0000-0000-4000-8000-000000000001';
  n int;
begin
  update public.grafik_letter_map
     set code = 'Д5/З', internal_hours = 10.5, internal_start = '08:00', internal_end = '19:30',
         updated_at = now(), updated_by = 'grafik-smeni-po-rezhim'
   where vtr_id = vtr and store_name is null and hours_per_day is null
     and letter = 'ЗД' and day_kind = 'З1' and code = 'Д4/З' and internal_hours is null;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ЗД / З1: очакван 1 ред, намерени %', n; end if;

  update public.grafik_letter_map
     set internal_hours = 11, internal_start = '08:00', internal_end = '20:00',
         updated_at = now(), updated_by = 'grafik-smeni-po-rezhim'
   where vtr_id = vtr and store_name is null and hours_per_day is null
     and letter = 'ЗД' and day_kind = 'Л' and code = 'Д4/Л' and internal_hours is null;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ЗД / Л: очакван 1 ред, намерени %', n; end if;

  select count(*) into n from public.grafik_letter_map
   where vtr_id = vtr and store_name is null and hours_per_day is null and letter = 'ЗД/1' and day_kind in ('З2', 'Л');
  if n <> 0 then raise exception 'ЗД/1 за З2 / Л вече има редове: %', n; end if;

  insert into public.grafik_letter_map
    (vtr_id, letter, day_kind, code, internal_hours, internal_start, internal_end, valid_from, updated_at, updated_by)
  values
    (vtr, 'ЗД/1', 'З2', 'Д4/З', 10, '08:00', '19:00', '2026-11-01', now(), 'grafik-smeni-po-rezhim'),
    (vtr, 'ЗД/1', 'Л',  'Д4/Л', 11, '08:00', '20:00', '2026-11-01', now(), 'grafik-smeni-po-rezhim');

  update public.app_settings
     set value = replace(value, '{"hours":10,"code":"Д4/З","days":["З1","З2"]}', '{"hours":10,"code":"Д4/З","days":["З2"]}'),
         updated_at = now(), updated_by = 'grafik-smeni-po-rezhim'
   where key = 'grafik_hours_codes' and position('{"hours":10,"code":"Д4/З","days":["З1","З2"]}' in value) > 0;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'grafik_hours_codes / 10: очакван 1 ред, намерени %', n; end if;
end $$;
