-- Rollback на grafik-store-hours-schema.sql (02.12.2026). Губи отметките „Не влиза в човекочасовете на обекта“.
begin;
alter table public.grafik_staff drop column if exists not_in_store_hours;
commit;
