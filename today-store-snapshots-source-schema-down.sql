-- Rollback на today-store-snapshots-source-schema.sql.
-- ПЪРВО се връщат today.js и send-scheduled-report от преди колоната — иначе записът им пада с 400 (непозната колона).
alter table public.today_store_snapshots drop column pct_source;
