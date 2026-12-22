-- grafik-store-regime-schema-down.sql — rollback на grafik-store-regime-schema.sql.
-- Новият grafik-api понася липсата на таблицата (okOrMissing → без заповеди, всичко по подразбиране),
-- така че не е нужно да се връща функцията първо. ПРЕДИ него — grafik-store-regime-data-down.sql, ако е приложен.
-- Губят се: заповедите по обекти (одитът в grafik_audit остава).

begin;
drop table if exists public.grafik_store_regime;
commit;
