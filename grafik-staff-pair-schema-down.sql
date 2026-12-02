-- Rollback на grafik-staff-pair-schema.sql (02.12.2026). Губи връзките между двата договора на човек.
begin;
drop index if exists public.grafik_staff_pair_uniq;
alter table public.grafik_staff drop constraint if exists grafik_staff_pair_check;
alter table public.grafik_staff drop column if exists pair_part;
alter table public.grafik_staff drop column if exists pair_id;
commit;
