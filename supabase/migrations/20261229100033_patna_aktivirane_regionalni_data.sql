-- Петте регионални коли в „Пътна книжка“ стават активни след срещата на 29.12.2026
-- (решение на Тенчо, сесия 29-12-patna-aktivirane-regionalni).
-- Обратното на patna-vehicles-regionalni-neaktivni-data.sql от 26.12.2026.
-- ПРИЛОЖЕНА 29.12.2026 (apply_migration, версия 20261229100033).
-- Само данни, 5 реда; няма нова колона или стойност → ред за Живко няма. Масово триене: няма.
-- CB6257CP, CB0773MX и ВРЕМЕННА-2026-08 не се пипат.
update public.patna_vehicles set active = true
 where plate in ('CB1623CH', 'CB8637BT', 'CB6248CP', 'B0112TA', 'B5458HH')
   and active = false;
