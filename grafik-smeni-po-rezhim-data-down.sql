-- grafik-smeni-po-rezhim-data-down.sql — връща grafik_letter_map както преди grafik-smeni-po-rezhim-data.sql
-- (ЗД в Зима 1 → Д4/З без вътрешни часове; ЗД в лято без вътрешни часове; ЗД/1 само за Зима 1 и неделя) и числото „10“ → Д4/З и в Зима 1 (app_settings.grafik_hours_codes).

do $$
declare
  vtr constant uuid := '6a1d0000-0000-4000-8000-000000000001';
  n int;
begin
  delete from public.grafik_letter_map
   where vtr_id = vtr and store_name is null and hours_per_day is null
     and letter = 'ЗД/1' and ((day_kind = 'З2' and code = 'Д4/З') or (day_kind = 'Л' and code = 'Д4/Л'));
  get diagnostics n = row_count;
  if n <> 2 then raise exception 'ЗД/1 за З2 / Л: очаквани 2 реда, намерени %', n; end if;

  update public.grafik_letter_map
     set code = 'Д4/З', internal_hours = null, internal_start = null, internal_end = null, updated_at = null, updated_by = null
   where vtr_id = vtr and store_name is null and hours_per_day is null
     and letter = 'ЗД' and day_kind = 'З1' and code = 'Д5/З';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ЗД / З1: очакван 1 ред, намерени %', n; end if;

  update public.grafik_letter_map
     set internal_hours = null, internal_start = null, internal_end = null, updated_at = null, updated_by = null
   where vtr_id = vtr and store_name is null and hours_per_day is null
     and letter = 'ЗД' and day_kind = 'Л' and code = 'Д4/Л';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ЗД / Л: очакван 1 ред, намерени %', n; end if;

  update public.app_settings
     set value = replace(value, '{"hours":10,"code":"Д4/З","days":["З2"]}', '{"hours":10,"code":"Д4/З","days":["З1","З2"]}'),
         updated_at = '2026-12-10 22:00:54.407849+00', updated_by = 'grafik-chisla'
   where key = 'grafik_hours_codes' and position('{"hours":10,"code":"Д4/З","days":["З2"]}' in value) > 0;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'grafik_hours_codes / 10: очакван 1 ред, намерени %', n; end if;
end $$;
