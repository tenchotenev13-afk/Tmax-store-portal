-- Rollback на patna-fill-gap-schema.sql. Записаните дни остават — те са обикновени
-- редове в patna_entries. Първо се връща patna-api v1: новата версия вика функцията.
drop function if exists public.patna_fill_gap(bigint, date, integer, integer, text, text);
