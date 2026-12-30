-- grafik-pravila-trz-schema.sql — Работен график: „само първа смяна“ по човек (решение на Тенчо 30.12.2026, сесия grafik-pravila-trz).
-- Миграция grafik_pravila_trz, версия 20261230200651, приложена и проверена 30.12.2026 — преди деплоя на grafik-api, който записва колоната.
-- Rollback: grafik-pravila-trz-schema-down.sql.
--
-- grafik_staff.first_shift_only — true: „П“ в официалния е винаги първа смяна (Д1/З, Д1/Л), без деленето първа / втора. Слага я който
--   редактира персонала (управител, регионален, admin) през grafik-api (staff_save), с одит.
--
-- ПРАВА: без промяна — таблицата е с RLS без политики, достъп само през grafik-api; не е в огледалото.
-- ЗАВАРЕНИ ДАННИ (правило 9): всички редове получават false; нищо не става невалидно.

begin;

alter table public.grafik_staff add column first_shift_only boolean not null default false;
comment on column public.grafik_staff.first_shift_only is 'Само първа смяна (30.12.2026): „П“ в официалния е винаги първа, без деленето.';

commit;
