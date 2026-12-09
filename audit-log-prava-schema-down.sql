-- Rollback на audit-log-prava-schema.sql — връща точно правата отпреди
-- 09.12.2026: anon / authenticated = arwDxtm (INSERT-ът не е отнеман).
grant select, update, truncate, references, trigger, maintain on public.audit_log to anon, authenticated;
