-- audit-o7-backup-snapshots-schema.sql
-- Одит 2026-12, етап О7 (сесия audit-o7): backup_snapshots и backup_log
-- се затварят ИЗЦЯЛО за anon и authenticated. Само база, без JS.
--
-- Защо: backup_snapshots държи 93 дневни копия (363 MB) на users (без
-- хешове), stores, kasa_reports, kasa_glavna, kasa_zoborot, transport,
-- client_orders, goods_transit, contacts, bulletins — четими и записваеми
-- с публичния ключ. Копията заобикалят защитата на Каса. backup_log —
-- също четим/записваем от anon.
--
-- Сверка преди (16.12.2026, ~23:10 София, само четене):
-- - RLS: включен на двете (не forced); owner postgres.
-- - ACL backup_snapshots: postgres=arwdDxtm, anon=arw, authenticated=arw,
--   service_role=arwdDxtm (mirror_reader — няма).
-- - ACL backup_log: postgres=arwdDxtm, anon=arw, authenticated=arw,
--   service_role=arwdDxtm, mirror_reader=r.
-- - Политики: backup_snapshots — anon_read_backup_snapshots (SELECT, anon,
--   using true), anon_insert_backup (INSERT, anon, with check true);
--   backup_log — anon_read_backup_log (SELECT, anon, using true),
--   anon_insert_log (INSERT, anon, with check true), mirror_reader_select
--   (SELECT, mirror_reader, using true) — последната ОСТАВА.
-- - Ползване: grep из репото (JS, едж функции, tools/) — няма код, който
--   чете или пише двете таблици; само тестове
--   (admin-no-backup-dead-code — пази, че админът НЕ ги чете;
--   mirror-reader-all — backup_snapshots е извън огледалото;
--   maintain-revoke-schema — исторически опис). tools/mirror-key/
--   mirror-tables.txt съдържа backup_log → правото на mirror_reader остава.
-- - Пишат ги само: perform_daily_backup() — SECURITY DEFINER, owner
--   postgres, EXECUTE само postgres и service_role, вика я pg_cron job 7
--   (temax-daily-backup, 0 0 * * *, като postgres); job 8
--   (temax-cleanup-old-backups, 0 1 * * 0, DELETE като postgres).
--   Нито едното не зависи от правата на anon/authenticated.
-- - Данни: 93 копия, 363 MB; backup_log 170 реда, последен
--   2026-12-16 00:00 UTC.
--
-- mirror_reader и service_role — НЕ се пипат. Нов ред в zhivko-opashka.md
-- няма (нито таблица, нито колона, нито правата на огледалото се променят).
-- Rollback: audit-o7-backup-snapshots-schema-down.sql.

drop policy if exists anon_read_backup_snapshots on public.backup_snapshots;
drop policy if exists anon_insert_backup         on public.backup_snapshots;
drop policy if exists anon_read_backup_log       on public.backup_log;
drop policy if exists anon_insert_log            on public.backup_log;

revoke all on public.backup_snapshots from anon, authenticated;
revoke all on public.backup_log       from anon, authenticated;
