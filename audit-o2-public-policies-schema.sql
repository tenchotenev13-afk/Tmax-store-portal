-- audit-o2-public-policies-schema.sql
-- Одит 12.2026, етап О2: махат се трите публични политики („public read“,
-- „public write“, „allow all“) на public.completions и public.recipients.
-- mirror_reader_select, таблиците, данните и GRANT-овете НЕ се пипат.
-- Миграция: 20261216054130_audit_o2_public_policies (приложена през MCP
-- apply_migration, 16.12.2026 05:41 UTC = 07:41 София).
--
-- ЗАЩО
-- И двете таблици са стари, никой в портала не ги ползва, а политиките за
-- роля public (= всички роли, вкл. anon) дават четене и запис с публичния
-- ключ: recipients има 1 ред (име + имейл), четим от всеки. Advisor
-- (performance) ги брои в multiple_permissive_policies — 56 от 63-те
-- находки (по 28 на таблица: 7 роли × 4 действия) на 16.12.2026.
--
-- КАКВО Е ПРОВЕРЕНО ПРЕДИ (16.12.2026, origin/main 4eccd7e, базата — само четене)
--   · Репото (git grep в целия чекаут, вкл. supabase/functions/, tools/,
--     tests/): нито едно sbGet/sbPost/sbPatch/sbDelete, .from(), /rest/v1/
--     или '…' низ с името на коя да е от двете таблици в JS / HTML / TS.
--     Попадения само в SQL файловете за права (anon-revoke-delete,
--     maintain-revoke, mirror-reader-all), в tools/mirror-key/mirror-tables.txt
--     и в tests/maintain-revoke-schema.test.js (списък с имена за MAINTAIN).
--     „recipients“ в JS/TS е поле в отговор / тяло (push.js, report.js,
--     checklist.js, bulletin-notify, send-routed-report), не таблицата.
--     *.ps1, sync-mirror.ps1 и mirror-schema.sql в репото НЯМА (при Живко са).
--   · Функции / изгледи в базата, които ги ползват — няма. ПРОВЕРЕНО ОТ ЧАТА
--     (16.12.2026, pg_depend + prosrc на всички функции в public).
--   · Огледалото чете с ключа на mirror_reader от 26.11.2026
--     (mirror-reader-all-schema.sql); списъкът на Живко (93 таблици) включва
--     completions и recipients; mirror_reader_select остава. ПРОВЕРЕНО ОТ ЧАТА
--     (16.12.2026). sync-mirror.ps1 / mirror-schema.sql ги няма в репото.
--   · RLS: включен и на двете (relrowsecurity = true, без FORCE).
--   · Редове: completions 0, recipients 1.
--   · Права (relacl, и двете еднакво):
--       postgres=arwdDxtm, anon=arwDxt, authenticated=arwDxt,
--       service_role=arwdDxtm, mirror_reader=r
--     anon: SELECT/INSERT/UPDATE = true, DELETE = false
--     (anon-revoke-delete-schema.sql). Не се променят — без политика RLS
--     отрязва anon и authenticated сам.
--   · pg_policies ПРЕДИ (копирано от базата 1:1):
--       completions  allow all             PERMISSIVE {public}        ALL    using true  with check true
--       completions  mirror_reader_select  PERMISSIVE {mirror_reader} SELECT using true
--       completions  public read           PERMISSIVE {public}        SELECT using true
--       completions  public write          PERMISSIVE {public}        ALL    using true  (без with check)
--       recipients   allow all             PERMISSIVE {public}        ALL    using true  with check true
--       recipients   mirror_reader_select  PERMISSIVE {mirror_reader} SELECT using true
--       recipients   public read           PERMISSIVE {public}        SELECT using true
--       recipients   public write          PERMISSIVE {public}        ALL    using true  (без with check)
--
-- СЛЕД (проверено 16.12.2026 след прилагането):
--   · pg_policies: и на двете таблици само mirror_reader_select
--     ({mirror_reader}, SELECT, using true).
--   · set local role в транзакция с rollback, count(*) completions / recipients:
--       anon 0 / 0, authenticated 0 / 0, mirror_reader 0 / 1 (както преди).
--   · Advisor (performance) multiple_permissive_policies: 63 → 7; няма нито
--     една за completions / recipients, останалите 7 (daily_turnover,
--     kasa_storno, kasa_storno_items, transport_pallets, weekly_checklist*)
--     непроменени. Advisor (security): същите 28 + 1 + 1 + 1 находки,
--     нищо ново за двете таблици.
--   · GRANT-овете INSERT/UPDATE за anon / authenticated остават, но без
--     политика RLS не пуска ред (не е пробвано с истински запис).
--     service_role и postgres заобикалят RLS — не се засягат.
--
-- ОГЛЕДАЛО (Живко): правата на mirror_reader, таблиците и колоните не се
-- променят — ред в zhivko-opashka.md не се добавя.

drop policy "public read"  on public.completions;
drop policy "public write" on public.completions;
drop policy "allow all"    on public.completions;

drop policy "public read"  on public.recipients;
drop policy "public write" on public.recipients;
drop policy "allow all"    on public.recipients;

-- ROLLBACK (1:1 по pg_policies от 16.12.2026; „to public“ = {public})
-- create policy "public read"  on public.completions as permissive for select to public using (true);
-- create policy "public write" on public.completions as permissive for all    to public using (true);
-- create policy "allow all"    on public.completions as permissive for all    to public using (true) with check (true);
-- create policy "public read"  on public.recipients  as permissive for select to public using (true);
-- create policy "public write" on public.recipients  as permissive for all    to public using (true);
-- create policy "allow all"    on public.recipients  as permissive for all    to public using (true) with check (true);
