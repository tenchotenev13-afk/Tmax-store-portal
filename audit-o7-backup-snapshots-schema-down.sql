-- audit-o7-backup-snapshots-schema-down.sql
-- Rollback на audit-o7-backup-snapshots-schema.sql — връща 1:1 правата и
-- политиките от сверката на 16.12.2026 (ACL anon=arw, authenticated=arw на
-- двете таблици). ВНИМАНИЕ: връща публичния достъп до копията на Каса /
-- users — само при доказана нужда.

grant select, insert, update on public.backup_snapshots to anon, authenticated;
grant select, insert, update on public.backup_log       to anon, authenticated;

create policy anon_read_backup_snapshots on public.backup_snapshots
  for select to anon using (true);
create policy anon_insert_backup on public.backup_snapshots
  for insert to anon with check (true);
create policy anon_read_backup_log on public.backup_log
  for select to anon using (true);
create policy anon_insert_log on public.backup_log
  for insert to anon with check (true);
