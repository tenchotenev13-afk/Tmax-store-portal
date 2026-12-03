-- online-oborot-schema.sql
-- Оборотът на онлайн магазина (сесия online-oborot-1, етап 1 от 2; Теодор —
-- писмо 26.11, отговори 03.12 от Теодор и Милена Желязкова). Един ред на
-- работен ден: оборот (едно число) + пет бройки + бележка.
--
-- Решения на Тенчо 03.12.2026:
-- - Таблицата се чете и пише САМО през едж функцията online-oborot-api
--   (пропуск + users: активен admin или група 'online_oborot' в
--   users.notify_groups). Публичният ключ (anon, authenticated) — НИКАКВИ
--   права от първия ден; RLS включен без политики за тях.
-- - Онлайн магазинът НЕ е обект: няма store_name.
-- - Събота / неделя и бъдещ ден се отказват от функцията (400), не от
--   базата (в историята за вноса няма уикенд — сверено от чата 03.12).
-- - currency: 2025 е в лева (BGN), от 2026 — евро (EUR). Новите записи от
--   портала са EUR (функцията); BGN остава само за историята.
-- - turnover може да е NULL (ден без фактуриране); бройките — NULL = не е
--   въведено (не 0).
--
-- Огледалото (mirror_reader) — в СЪЩАТА миграция: grant select + политика
-- mirror_reader_select (както в mirror-reader-all-schema.sql), ред в
-- tools/mirror-key/mirror-tables.txt и в zhivko-opashka.md.
--
-- Миграция online_turnover, версия 20261203213710, приложена 03.12.2026.
-- Резултат: role_table_grants за anon/authenticated — 0 реда; ACL
-- {postgres=arwdDxtm, service_role=arwdDxtm, mirror_reader=r}; RLS on;
-- политики — само mirror_reader_select (SELECT, true); set local role anon →
-- 42501; set local role mirror_reader → count 0 без грешка.
--
-- Сверка преди (03.12.2026): таблицата я няма; default privileges за
-- postgres в public дават на anon/authenticated arwDxtm — затова изричното
-- revoke all по-долу.
--
-- Проверка след прилагане:
-- - information_schema.role_table_grants за online_turnover и
--   anon/authenticated → 0 реда;
-- - relrowsecurity = true; политики — само mirror_reader_select;
-- - set local role anon: select → 42501; set local role mirror_reader:
--   select count(*) → 0 (празна) без грешка.

create table public.online_turnover (
  id             uuid primary key default gen_random_uuid(),
  date           date not null,
  currency       text not null default 'EUR' check (currency in ('EUR', 'BGN')),
  turnover       numeric(14,2) null check (turnover is null or turnover >= 0),
  invoices       integer null check (invoices is null or invoices >= 0),
  ki_returns_cod integer null check (ki_returns_cod is null or ki_returns_cod >= 0),
  refused_cod    integer null check (refused_cod is null or refused_cod >= 0),
  unconfirmed    integer null check (unconfirmed is null or unconfirmed >= 0),
  complaints     integer null check (complaints is null or complaints >= 0),
  note           text null check (note is null or char_length(note) <= 1000),
  created_by     text not null,
  created_at     timestamptz not null default now(),
  updated_by     text null,
  updated_at     timestamptz null
);
create unique index online_turnover_date_key on public.online_turnover (date);

comment on table public.online_turnover is
  'Оборот на онлайн магазина по дни. Само през едж функцията online-oborot-api; anon/authenticated — без права.';

revoke all on public.online_turnover from anon, authenticated;
alter table public.online_turnover enable row level security;

grant select on public.online_turnover to mirror_reader;
create policy mirror_reader_select on public.online_turnover for select to mirror_reader using (true);

-- ROLLBACK (таблицата е нова — махането ѝ връща всичко; внесената история
-- се губи, затова след вноса rollback-ът иска отделно решение):
-- drop policy if exists mirror_reader_select on public.online_turnover;
-- revoke select on public.online_turnover from mirror_reader;
-- drop table if exists public.online_turnover;
