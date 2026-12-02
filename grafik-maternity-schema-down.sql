-- Rollback на grafik-maternity-schema.sql (02.12.2026). Губи въведените периоди на майчинство.
begin;
alter table public.grafik_staff drop constraint if exists grafik_staff_maternity_check;
alter table public.grafik_staff drop column if exists maternity_to;
alter table public.grafik_staff drop column if exists maternity_from;
commit;
