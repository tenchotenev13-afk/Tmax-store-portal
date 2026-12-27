-- grafik-bonusi-schema-down.sql — rollback на grafik-bonusi-schema.sql (27.12.2026).
-- ВНИМАНИЕ: трие всички бонуси. След въвеждане — само с решение на Тенчо.
delete from public.app_settings where key = 'grafik_bonus_deadline_day';
drop table if exists public.grafik_staff_bonus;
