-- grafik-store-regime-schema.sql — Работен график: режим на работното време по обект и месец
-- (решение на Тенчо 22.12.2026; нов ВТР „Темакс Юг“ чл. 18, получен от ТРЗ на 22.12; сесия grafik-sezoni-portal).
-- Огледало: supabase/migrations/20261222105438_grafik_store_regime.sql (+ _down.sql), приложена 22.12.2026 (apply_migration, без begin / commit).
-- Rollback: grafik-store-regime-schema-down.sql. Данните за януари 2027 — grafik-store-regime-data.sql (отделно).
--
-- ЗАЩО: ВТР чл. 18 — лято (май–октомври) е едно; през зимата (ноември–април) режимът за всеки обект се
-- определя със заповед всеки месец: Зима I (до 19:30) или Зима II (до 19:00). Дотук сезонът идваше само от
-- grafik_vtr_seasons — един за всички обекти. Един ред тук = заповедта за обекта и месеца.
-- Няма ред → по подразбиране (grafik_vtr_seasons). Подаден / одобрен месец пази сезона от снимката
-- (snapshot.header.season) — редът тук не го мени; важи за черновата и при следващо подаване.
-- Пишат САМО admin и ТРЗ през grafik-api (regime_save / regime_clear); одит в grafik_audit
-- (grafik_regime_set / grafik_regime_clear) — тук стои само текущата заповед.
--
-- ПРАВА: RLS без политики и без права за anon / authenticated — достъп САМО през grafik-api, както другите grafik_*.
-- Не е в огледалото (grafik_* не са в tools/mirror-key/mirror-tables.txt) — ред за Живко „само за сведение“.
-- ЗАВАРЕНИ ДАННИ (правило 9): нова празна таблица, нищо не се засяга.

begin;

create table public.grafik_store_regime (
  id          uuid primary key default gen_random_uuid(),
  store_name  text not null,
  month       date not null check (extract(day from month) = 1),
  regime      text not null check (regime in ('Л', 'З1', 'З2')),
  basis       text not null check (btrim(basis) <> '' and char_length(basis) <= 200),
  set_by      text,
  set_by_name text,
  set_at      timestamptz not null default now()
);
create unique index grafik_store_regime_store_month on public.grafik_store_regime (store_name, month);

alter table public.grafik_store_regime enable row level security;
revoke all on public.grafik_store_regime from anon, authenticated;

comment on table public.grafik_store_regime is
  'Режим на работното време по обект и месец по заповед (ВТР чл. 18, 22.12.2026). Няма ред → grafik_vtr_seasons. Само през grafik-api.';
comment on column public.grafik_store_regime.month is 'Първо число на месеца.';
comment on column public.grafik_store_regime.basis is 'Основание — напр. „Заповед № 32 / 22.12.2026“.';

commit;
