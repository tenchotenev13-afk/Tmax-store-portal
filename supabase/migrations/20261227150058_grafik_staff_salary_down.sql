-- grafik-zaplati-schema-down.sql — rollback на grafik-zaplati-schema.sql (27.12.2026).
-- ВНИМАНИЕ: трие всички въведени заплати и историята им. След въвеждане — само с решение на Тенчо.
drop table if exists public.grafik_staff_salary;
