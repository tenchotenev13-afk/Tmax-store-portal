-- razliki-palet-dostavchik-data-down.sql — връща diff_pallet_suppliers към
-- стойността от 26.11.2026 (без supplier). Кодът работи и без полето: тогава
-- „🟫 Палет“ не попълва доставчика.

do $$
declare
  v_ot constant text :=
    '[{"label":"Оргахим","code":"41247","name":"ПАЛЕТ ОРГАХИМ","supplier":"ОРГАХИМ"},'
    '{"label":"Интер Керамик Трейдинг","code":"66740","name":"СКАРА ДЪРВЕНА ИНТЕР КЕРАМИК","supplier":"ИНТЕР КЕРАМИК ТРЕЙДИНГ ООД"},'
    '{"label":"Боро Теракол","code":"92373","name":"ПАЛЕ БОРО 120Х80СМ","supplier":"БОРО ТЕРАКОЛ"},'
    '{"label":"Сен-Гобен (Вебер)","code":"73869","name":"ПАЛЕТ WEBER 120X80СМ","supplier":"СЕН ГОБЕН БЪЛГАРИЯ ЕООД"}]';
  v_na constant text :=
    '[{"label":"Оргахим","code":"41247","name":"ПАЛЕТ ОРГАХИМ"},'
    '{"label":"Интер Керамик Трейдинг","code":"66740","name":"СКАРА ДЪРВЕНА ИНТЕР КЕРАМИК"},'
    '{"label":"Боро Теракол","code":"92373","name":"ПАЛЕ БОРО 120Х80СМ"},'
    '{"label":"Сен-Гобен (Вебер)","code":"73869","name":"ПАЛЕТ WEBER 120X80СМ"}]';
  n int;
begin
  update public.app_settings
     set value = v_na, updated_at = '2026-11-26 10:35:58.43329+00', updated_by = 'migration razliki_pallet_suppliers'
   where key = 'diff_pallet_suppliers' and value = v_ot;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'diff_pallet_suppliers: стойността не е очакваната (намерени % реда) — нищо не е сменено', n;
  end if;
end $$;
