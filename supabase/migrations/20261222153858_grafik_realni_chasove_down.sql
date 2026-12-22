-- grafik_realni_chasove_down — копие на grafik-realni-chasove-schema-down.sql (rollback на версия 20261222153858).
-- grafik-realni-chasove-schema-down.sql — rollback на grafik-realni-chasove-schema.sql.
-- ПРЕДИ него: grafik-api върнат на версия без число / без новите букви в „Реално“ (иначе записът пада с 23514).
-- Редовете с число или с нова буква се трият (старото ограничение не ги допуска) — реалните часове се губят;
-- присъствената отметка в grafik_daily_marks остава (там няма ограничение), но без ред в „Промени“.

begin;
delete from public.grafik_changes
 where not (actual in ('ЛД','ЗД','П','В','М','К','почивка','О','Б','Н','Д','А','С','Майч'));
alter table public.grafik_changes drop constraint grafik_changes_actual_check;
alter table public.grafik_changes add constraint grafik_changes_actual_check
  check (actual in ('ЛД','ЗД','П','В','М','К','почивка','О','Б','Н','Д','А','С','Майч'));
commit;
