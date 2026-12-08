-- Rollback на kasa-3d-daily-turnover-schema.sql — връща точно правата отпреди
-- 07.12.2026: таблица anon/authenticated = awm, колона id = r.
grant insert, update, maintain on public.daily_turnover to anon, authenticated;
grant select (id) on public.daily_turnover to anon, authenticated;
