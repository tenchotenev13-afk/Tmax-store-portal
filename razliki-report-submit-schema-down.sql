-- razliki-report-submit-schema-down.sql — rollback на razliki-report-submit-schema.sql
-- (14.12.2026, сесия razliki-r1). Само след като razliki-api вече не вика
-- функцията (иначе report_submit връща 500) — т.е. след връщане на
-- stock-differences.js към суровия POST от преди Р1.
drop function if exists public.razliki_report_submit(jsonb, jsonb);
