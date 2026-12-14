-- Rollback на kasa-3d-reports-schema.sql — връща точно правата отпреди
-- 14.12.2026: таблица anon/authenticated = aw на четирите, колонният SELECT
-- от етап 2; kasa_storno_items — без права и преди.
grant insert, update on public.kasa_reports to anon, authenticated;
grant insert, update on public.kasa_glavna to anon, authenticated;
grant insert, update on public.kasa_zoborot to anon, authenticated;
grant insert, update on public.kasa_storno to anon, authenticated;
grant select (id) on public.kasa_reports to anon, authenticated;
grant select (date, id, status, store_name) on public.kasa_glavna to anon, authenticated;
grant select (date, id, status, store_name) on public.kasa_zoborot to anon, authenticated;
grant select (id) on public.kasa_storno to anon, authenticated;
