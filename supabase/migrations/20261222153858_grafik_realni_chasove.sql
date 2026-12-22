-- grafik_realni_chasove — копие на grafik-realni-chasove-schema.sql (комит 1628f10f).
-- Приложена 22.12.2026 (apply_migration, версия 20261222153858). Rollback: 20261222153858_grafik_realni_chasove_down.sql.
-- grafik-realni-chasove-schema.sql — Работен график, реално изработени часове (решение на Тенчо 22.12.2026,
-- сесия grafik-realni-chasove): „Реално“ в „✎ Промени“ / „✅ Днес“ може да е и ЧИСЛО (0,5 … 24 през 0,5, „10,5“) —
-- влияе само на работния график (вътрешните часове); официалният, Excel за ТРЗ, присъствената, „Промени за подпис“
-- остават по плана. Шаблонът е същият като HOURS_RE в grafik-api и GrafikEngine.HOURS_RE.
--
-- Заедно с това (странична находка, 22.12.2026): grafik-api приема в „Реално“ и новите работни букви от „Смени и букви“
-- (extraWork, напр. „ЗД/1“ — има я в grafik_letter_map), а старият CHECK не ги допуска → запис с такава буква пада с
-- 23514. Третото условие допуска буква по LETTER_RE на grafik-api (1–4 главни букви / цифри + по избор „/“ + 1–2 знака);
-- коя буква е допустима за обекта и месеца решава grafik-api (checkChange / markError), не базата.
--
-- Проверка преди прилагане (22.12.2026): 0 реда в grafik_changes не минават новото условие (15 реда: Б, О, почивка).
-- trip_store check-ът не се пипа. Без нова колона / таблица / статус — огледалото не се засяга (actual остава text).
-- Rollback: grafik-realni-chasove-schema-down.sql.

alter table public.grafik_changes drop constraint grafik_changes_actual_check;
alter table public.grafik_changes add constraint grafik_changes_actual_check
  check (
    actual in ('ЛД','ЗД','П','В','М','К','почивка','О','Б','Н','Д','А','С','Майч')
    or actual ~ '^(?:[1-9]|1\d|2[0-4]|\d,5|1\d,5|2[0-3],5)$'
    or actual ~ '^[А-ЯA-Z][А-ЯA-Z0-9]{0,3}(?:/[А-ЯA-Z0-9]{1,2})?$'
  );
