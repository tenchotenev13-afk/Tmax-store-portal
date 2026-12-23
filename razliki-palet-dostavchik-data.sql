-- razliki-palet-dostavchik-data.sql
-- Разлики, бутонът „🟫 Палет“ (razliki-buton-palet, 23.12.2026): поле supplier в
-- четирите записа на app_settings 'diff_pallet_suppliers' — името на доставчика
-- точно както е в contacts (type='supplier'; сверено на 23.12.2026). От бутона
-- изборът „Палет на“ попълва с него „Доставчик“ в заглавката.
-- САМО ДАННИ — без нова таблица, колона или стойност на статус.
-- Сменя се само ако стойността е точно тази от 26.11.2026; друго → грешка.
-- Обратно: razliki-palet-dostavchik-data-down.sql

do $$
declare
  v_ot constant text :=
    '[{"label":"Оргахим","code":"41247","name":"ПАЛЕТ ОРГАХИМ"},'
    '{"label":"Интер Керамик Трейдинг","code":"66740","name":"СКАРА ДЪРВЕНА ИНТЕР КЕРАМИК"},'
    '{"label":"Боро Теракол","code":"92373","name":"ПАЛЕ БОРО 120Х80СМ"},'
    '{"label":"Сен-Гобен (Вебер)","code":"73869","name":"ПАЛЕТ WEBER 120X80СМ"}]';
  v_na constant text :=
    '[{"label":"Оргахим","code":"41247","name":"ПАЛЕТ ОРГАХИМ","supplier":"ОРГАХИМ"},'
    '{"label":"Интер Керамик Трейдинг","code":"66740","name":"СКАРА ДЪРВЕНА ИНТЕР КЕРАМИК","supplier":"ИНТЕР КЕРАМИК ТРЕЙДИНГ ООД"},'
    '{"label":"Боро Теракол","code":"92373","name":"ПАЛЕ БОРО 120Х80СМ","supplier":"БОРО ТЕРАКОЛ"},'
    '{"label":"Сен-Гобен (Вебер)","code":"73869","name":"ПАЛЕТ WEBER 120X80СМ","supplier":"СЕН ГОБЕН БЪЛГАРИЯ ЕООД"}]';
  n int;
begin
  update public.app_settings
     set value = v_na, updated_at = now(), updated_by = 'migration razliki_palet_dostavchik'
   where key = 'diff_pallet_suppliers' and value = v_ot;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'diff_pallet_suppliers: стойността не е очакваната (намерени % реда) — нищо не е сменено', n;
  end if;
end $$;
