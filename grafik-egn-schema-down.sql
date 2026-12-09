-- grafik-egn-schema-down.sql — rollback на grafik-egn-schema.sql (т.5, 09.12.2026).
-- ВНИМАНИЕ: трие всички въведени ЕГН (шифрите). Преди rollback след въвеждане — решение на Тенчо.
begin;
drop table if exists public.grafik_staff_egn;
commit;
