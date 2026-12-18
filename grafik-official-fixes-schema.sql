-- grafik-official-fixes-schema.sql — Работен график: поправки на ТРЗ в официалния график
-- (решение на Тенчо 18.12.2026, вариант 1 + 3; сесия grafik-trz-korekcii).
-- Огледало: supabase/migrations/20261218111403_grafik_official_fixes.sql (+ _down.sql), приложена 18.12.2026 (apply_migration, без begin / commit).
-- Rollback: grafik-official-fixes-schema-down.sql.
--
-- Един ред = поправен код в клетка на ОФИЦИАЛНИЯ график (служител — по договор, ден). code '' = почивка.
-- prev_code — официалният код от снимката в момента на поправката (за подсказката „стар → нов“ и за
-- „графикът е подаден наново“). Работният график (grafik_rows) и снимката (grafik_months.snapshot) НЕ се пипат.
-- Пазят се в месеца на работния обект (решение В). Пишат САМО ТРЗ и admin през grafik-api (fix_set / fix_delete),
-- само при статус approved_regional / approved; одит в grafik_audit. Махането е истинско изтриване (одитът пази
-- старите стойности).
--
-- ПРАВА: RLS без политики и без права за anon / authenticated — достъп САМО през grafik-api, както другите grafik_*.
-- Не е в огледалото (grafik_* не са в tools/mirror-key/mirror-tables.txt).
-- ЗАВАРЕНИ ДАННИ (правило 9): нова празна таблица, нищо не се засяга.

begin;

create table public.grafik_official_fixes (
  id         uuid primary key default gen_random_uuid(),
  month_id   uuid not null references public.grafik_months(id) on delete cascade,
  staff_id   uuid not null references public.grafik_staff(id),
  day        int  not null check (day between 1 and 31),
  code       text not null default '',
  prev_code  text,
  reason     text not null check (btrim(reason) <> ''),
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text
);
create unique index grafik_official_fixes_month_staff_day on public.grafik_official_fixes (month_id, staff_id, day);

alter table public.grafik_official_fixes enable row level security;
revoke all on public.grafik_official_fixes from anon, authenticated;

comment on table public.grafik_official_fixes is
  'Поправки на ТРЗ в официалния график (18.12.2026): код в клетка за служител и ден, '''' = почивка. Само през grafik-api.';
comment on column public.grafik_official_fixes.prev_code is 'Официалният код от снимката в момента на поправката.';

commit;
