-- grafik-under-norm-schema.sql — Работен график: изключение „разрешено под нормата“ за отделни хора
-- (решение на Тенчо 16.12.2026). Огледало: supabase/migrations/20261216104923_grafik_under_norm.sql (+ _down.sql), приложена 16.12.2026 (apply_migration, без begin / commit).
-- Rollback: grafik-under-norm-schema-down.sql.
--
-- under_norm_ok — NULL / false = няма изключение; true = човекът може да е под законовата норма (с колкото и да е
-- часове): „📤 Подай“ не спира, официалният = реално вписаното (без изравняване нагоре). Над нормата — както за всички.
-- Слагат / махат: регионалният (само за своите обекти), ТРЗ и admin — през grafik-api (staff_save), с причина
-- (≥ 5 знака) и одит в grafik_audit. Управителят само вижда.
--
-- ПРАВА: без промяна — grafik_staff е с RLS без политики, права само за postgres / service_role; не е в огледалото.
-- ЗАВАРЕНИ ДАННИ (правило 9): нови NULL колони, нищо не се засяга.

begin;

alter table public.grafik_staff
  add column under_norm_ok     boolean,
  add column under_norm_reason text,
  add column under_norm_set_by text,
  add column under_norm_set_at timestamptz;

alter table public.grafik_staff add constraint grafik_staff_under_norm_reason_check
  check (under_norm_ok is not true or char_length(btrim(coalesce(under_norm_reason, ''))) >= 5);

comment on column public.grafik_staff.under_norm_ok is
  'Разрешено под нормата (16.12.2026): true — „Подай“ не спира под законовата норма; NULL / false — няма.';
comment on column public.grafik_staff.under_norm_reason is 'Причината за изключението (≥ 5 знака, задължителна при under_norm_ok).';
comment on column public.grafik_staff.under_norm_set_by is 'Имейл на последния, сложил / махнал изключението.';
comment on column public.grafik_staff.under_norm_set_at is 'Кога е сложено / махнато изключението.';

commit;
