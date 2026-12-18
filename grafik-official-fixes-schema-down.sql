-- grafik-official-fixes-schema-down.sql — rollback на grafik-official-fixes-schema.sql.
-- ПРЕДИ него: grafik-api върнат на версия, която не чете grafik_official_fixes (иначе load_month пада с 42P01).
-- Губят се: поправките на ТРЗ (одитът в grafik_audit остава).

begin;
drop table if exists public.grafik_official_fixes;
commit;
