-- grafik-maternity-schema.sql — Работен график: майчинство от – до в „👥 Персонал“ (т.3, 02.12.2026).
-- Rollback: grafik-maternity-schema-down.sql.
--
-- ЗАЩО (Тенчо, 02.12.2026, избор 1 — А): един период на човек в grafik_staff (историята — в одита
-- на grafik-api). Краят може да е празен (без известна дата). Дните в периода: заключен код „Майч“,
-- извън нормата, „Подай“, покритието и „Активни“; в присъствената и Excel за ТРЗ — „М“; в графика
-- за явяване — с „Майч“ (избор 2 — А, до отговор от ТРЗ).
--
-- ПРАВА: без промяна — grafik_staff е с RLS без политики и без права за anon/authenticated
-- (само postgres / service_role; пише и чете само grafik-api).
--
-- ЗАВАРЕНИ ДАННИ (правило 9, 02.12.2026): grafik_staff — 193 реда; двете колони са NULL за всички,
-- нищо не става невалидно. Огледало: ред в zhivko-opashka.md („Работен график“ не е в огледалото).

begin;

alter table public.grafik_staff
  add column maternity_from date null,
  add column maternity_to date null;

alter table public.grafik_staff
  add constraint grafik_staff_maternity_check
  check (maternity_to is null or (maternity_from is not null and maternity_to >= maternity_from));

comment on column public.grafik_staff.maternity_from is 'Майчинство от (вкл.); NULL — няма (02.12.2026).';
comment on column public.grafik_staff.maternity_to is 'Майчинство до (вкл.); NULL при попълнено „от“ — без известен край (02.12.2026).';

commit;
