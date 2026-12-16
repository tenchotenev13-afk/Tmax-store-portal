-- grafik-under-norm-schema-down.sql — rollback на grafik-under-norm-schema.sql.
-- ПРЕДИ него: grafik-api върнат на версия, която не чете / пише under_norm_* (иначе staff_save пада с 42703).
-- Губят се: изключенията „разрешено под нормата“ (одитът в grafik_audit остава).

begin;
alter table public.grafik_staff drop constraint grafik_staff_under_norm_reason_check;
alter table public.grafik_staff
  drop column under_norm_set_at,
  drop column under_norm_set_by,
  drop column under_norm_reason,
  drop column under_norm_ok;
commit;
