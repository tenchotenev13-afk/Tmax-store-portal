-- audit-o3-archive-schema.sql
-- Одит 12.2026, етап О3: петте архивни копия се МЕСТЯТ от public в отделна
-- схема archive. Нищо не се трие — редовете, колоните, RLS флагът и правата
-- върху таблиците се местят заедно с тях (ALTER TABLE … SET SCHEMA).
-- Решение на Тенчо 16.12.2026.
-- Миграция: 20261216062030_audit_o3_archive_schema (приложена през MCP
-- apply_migration, 16.12.2026 06:20 UTC = 08:20 София).
--
-- ЗАЩО
-- И петте са еднократни резервни копия в public — схемата, изложена през
-- PostgREST. Не се четат от никого, но Advisor ги брои в
-- rls_enabled_no_policy (5 от 28) и no_primary_key (5 от 5) на 16.12.2026.
-- Схема archive не е в списъка на API-то, тоест таблиците вече не се виждат
-- през /rest/v1 изобщо, а копията остават за rollback-ите, за които са
-- направени.
--
-- КАКВО Е ПРОВЕРЕНО ПРЕДИ (16.12.2026, origin/main 5ddaab4, базата — само четене)
--   · Репото (grep в целия чекаут, вкл. supabase/functions/, tools/, tests/,
--     claude/; без node_modules и .claude/worktrees): нито JS / HTML / TS не
--     ги чете. Попадения само в:
--       - SQL-ите, които ги създават и съдържат rollback-ите им
--         (loading-dedupe-shumen-2026-10-30.sql,
--         loading-dedupe-dupnica-2026-11-02.sql,
--         transferi-zachistvane-2026-11-16.sql) — rollback-ите там пишат
--         public.<име>; след О3 те се пускат с archive.<име>;
--       - mirror-reader-all-schema.sql:12 — „извън списъка“ (коментар);
--       - документи: handover (дроп на loading_items_bak_* след ~14.11 /
--         ~16.11), claude/log/2026-10-30-loading-dedupe-shumen.md,
--         2026-11-02-loading-dedupe-dupnica.md, security-etap2-inventar.md,
--         razliki-mezhdu-obekti-dizajn.md (архивът на трансферите — тестов
--         период, „не става за мярка“), zhivko-opashka.md (изтриването на
--         16.11, без името на архива);
--       - отворени: claude/open/30-10-loading-bak-drop.md и
--         04-11-loading-bak-dupnica-drop.md — „дроп след ~14.11 / ~16.11“,
--         чакат Тенчо. Срок за пазене на архивите на трансферите — няма
--         записан.
--   · Базата:
--       - pg_depend (изгледи през pg_rewrite), pg_views, pg_matviews — 0;
--       - prosrc на всички функции извън pg_catalog / information_schema — 0;
--       - cron.job.command — 0;
--       - FK към тях или от тях, тригери, индекси, sequence-и — няма
--         (CREATE TABLE AS, без ограничения);
--       - колонни права (attacl) — няма;
--       - RLS: включен и на петте (без FORCE), политики — 0;
--       - собственик: postgres и на петте;
--       - права (relacl, и петте еднакво):
--           {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
--         anon / authenticated / mirror_reader — НЯМАТ нищо (отнето при
--         създаването им); REST с anon ключа → 401 / 42501;
--       - схема archive — не съществува;
--       - изложени схеми (PostgREST, отговор PGRST106 с Accept-Profile:
--         archive): „public, graphql_public“ — archive не е там;
--       - pg_default_acl за всички схеми (defaclnamespace = 0) — няма, тоест
--         новата схема не наследява права за anon / authenticated.
--   · Редове точно преди:
--       loading_items_bak_20261030_shumen        106
--       loading_items_bak_20261102_dupnica        63
--       transfers_archive_20261116               144
--       transfer_cargo_archive_20261116          482
--       transfer_cargo_events_archive_20261116   794
--   · Огледалото: и петте са извън tools/mirror-key/mirror-tables.txt
--     (mirror-reader-all-schema.sql, „Извън списъка и без права“) → ред в
--     zhivko-opashka.md НЕ се пише.
--   · perform_daily_backup не ги ползва (О1 — 12-те таблици в тялото ѝ).
--
-- СЛЕДСТВИЕ: service_role няма USAGE на archive → едж функция със service
-- ключ НЕ ги вижда. Нарочно — никоя не ги чете. Достъп: SQL като postgres
-- (MCP execute_sql / Dashboard).
--
-- ПРОВЕРЕНО СЛЕД (16.12.2026)
--   · И петте са в archive, в public — 0; редове 106 / 63 / 144 / 482 / 794
--     (същите); RLS и relacl — непроменени.
--   · archive: nspacl {postgres=UC/postgres}; has_schema_privilege USAGE —
--     false за anon, authenticated, mirror_reader, service_role.
--   · REST с anon ключа: /rest/v1/transfers_archive_20261116 → 404 PGRST205;
--     с Accept-Profile: archive → 406 PGRST106 („public, graphql_public“).
--   · Advisor: за public вече няма нито една от петте. НО и двата линта
--     продължават да ги броят в archive — rls_enabled_no_policy 28 → 28
--     (5 са archive.*), no_primary_key 5 → 5 (и петте archive.*). Линтерът
--     гледа всички несистемни схеми, не само изложените. Броят не пада;
--     изложеността падна.

create schema if not exists archive;
revoke all on schema archive from public, anon, authenticated;

alter table public.loading_items_bak_20261030_shumen       set schema archive;
alter table public.loading_items_bak_20261102_dupnica      set schema archive;
alter table public.transfers_archive_20261116              set schema archive;
alter table public.transfer_cargo_archive_20261116         set schema archive;
alter table public.transfer_cargo_events_archive_20261116  set schema archive;

-- И преди нямаха нищо; повтаря се изрично, за да е видно в схемата.
revoke all on archive.loading_items_bak_20261030_shumen       from anon, authenticated;
revoke all on archive.loading_items_bak_20261102_dupnica      from anon, authenticated;
revoke all on archive.transfers_archive_20261116              from anon, authenticated;
revoke all on archive.transfer_cargo_archive_20261116         from anon, authenticated;
revoke all on archive.transfer_cargo_events_archive_20261116  from anon, authenticated;

-- ROLLBACK (миграция, не execute_sql)
-- Правата: relacl се мести с таблицата и преди беше
-- {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres} — без anon /
-- authenticated, тоест revoke-ът горе не е отнел нищо и grant за връщане
-- няма. 1:1 = само обратното преместване.
--
-- alter table archive.loading_items_bak_20261030_shumen       set schema public;
-- alter table archive.loading_items_bak_20261102_dupnica      set schema public;
-- alter table archive.transfers_archive_20261116              set schema public;
-- alter table archive.transfer_cargo_archive_20261116         set schema public;
-- alter table archive.transfer_cargo_events_archive_20261116  set schema public;
-- drop schema archive;   -- без cascade: гърми, ако в нея е останало нещо
--
-- Проверка след rollback-а:
-- select c.relname, c.relacl::text from pg_class c
--   join pg_namespace n on n.oid = c.relnamespace
--  where n.nspname = 'public'
--    and c.relname ~ '(loading_items_bak_2026|_archive_20261116)';
