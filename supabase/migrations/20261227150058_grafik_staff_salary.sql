-- grafik-zaplati-schema.sql — Работен график: заплата на служител (евро, нето), етап 1
-- (решения на Тенчо 24 и 27.12.2026; сесия grafik-zaplati-etap-1).
-- Миграция grafik_staff_salary, версия 20261227150058, приложена и проверена 27.12.2026. Rollback — grafik-zaplati-schema-down.sql.
--
-- ЗАЩО отделна таблица, а не колона в grafik_staff: снимката при „Подай“, load_month, staff_list и одитът на
-- служителя (и в audit_log, който се чете с публичния ключ) четат / пишат grafik_staff — сумата не бива да мине
-- оттам. Тук чете и пише само grafik-api, по ролята.
--
-- ИСТОРИЯТА НЕ СЕ ТРИЕ: редовете само се добавят. Нова сума и потвърждаване на предложение = нов ред. Текущата за
-- месец — последният ред с valid_from <= последния ден на месеца (при равна дата — по-късният set_at).
--
-- ПРАВА: RLS включен, БЕЗ политики; revoke all от public, anon, authenticated; БЕЗ grant за mirror_reader (както
-- grafik_staff_egn — „Работен график“ не е в огледалото). Браузърът не трие (не е в DELETE_ALLOWED).
--
-- ЗАВАРЕНИ ДАННИ (правило 9): таблицата е нова — 0 засегнати реда. Масово триене: няма.
-- Изпълнява се ПРЕДИ деплоя на grafik-api. apply_migration е една транзакция — без begin / commit.

create table public.grafik_staff_salary (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references public.grafik_staff(id) on delete cascade,
  amount     numeric(10,2) not null,
  valid_from date not null,
  min_wage   boolean not null default false,
  status     text not null,
  set_by     text not null,
  set_at     timestamptz not null default now(),
  note       text,
  constraint grafik_staff_salary_amount_check check (amount > 0),
  constraint grafik_staff_salary_status_check check (status in ('proposal', 'confirmed'))
);

create index grafik_staff_salary_staff_idx on public.grafik_staff_salary (staff_id, valid_from desc, set_at desc);

alter table public.grafik_staff_salary enable row level security;
revoke all on table public.grafik_staff_salary from public, anon, authenticated;

comment on table public.grafik_staff_salary is 'Заплата на служител — евро, НЕТО; само добавяне (историята не се трие). RLS без политики; без anon / authenticated / mirror_reader; само през grafik-api (27.12.2026).';
comment on column public.grafik_staff_salary.status is 'proposal — предложение при „Нов служител“; confirmed — записана или потвърдена от admin.';
