-- rollback на 20261210093655_users_rls_read_only
drop policy if exists users_select_portal on public.users;
drop policy if exists mirror_reader_select on public.users;
create policy anon_select_users on public.users for select to anon using (true);
create policy anon_update_users on public.users for update to anon using (true) with check (true);
alter table public.users disable row level security;
