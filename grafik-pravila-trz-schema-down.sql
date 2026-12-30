-- grafik-pravila-trz-schema-down.sql — rollback на grafik-pravila-trz-schema.sql.
-- ПЪРВО се връщат старият екран и старият grafik-api: новият екран праща полето при всяко записване на служител.
-- Губят се отметките „само първа смяна“ (одитът и подадените снимки остават).

begin;
alter table public.grafik_staff drop column if exists first_shift_only;
commit;
