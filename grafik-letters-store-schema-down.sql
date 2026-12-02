-- Rollback на grafik-letters-store-schema.sql (02.12.2026).
-- ГУБИ: редовете по магазин (store_name не е NULL) и вътрешните часове / от–до / flex / in_hint от екрана.
-- Редовете по магазин се трият ПРЕДИ колоната — иначе остават като втори „общ“ ред за същата буква.
begin;
delete from public.grafik_letter_map where store_name is not null;
drop index if exists public.grafik_letter_map_key;
create unique index grafik_letter_map_uniq on public.grafik_letter_map
  (vtr_id, letter, day_kind, coalesce(hours_per_day, (0)::numeric), coalesce(valid_from, '1900-01-01'::date));
alter table public.grafik_letter_map
  drop constraint if exists grafik_letter_map_internal_time_check,
  drop constraint if exists grafik_letter_map_internal_hours_check,
  drop column if exists updated_by,
  drop column if exists updated_at,
  drop column if exists in_hint,
  drop column if exists flex,
  drop column if exists internal_end,
  drop column if exists internal_start,
  drop column if exists internal_hours,
  drop column if exists store_name;
commit;
