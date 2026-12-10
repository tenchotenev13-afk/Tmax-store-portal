-- users_rls_read_only (10.12.2026) — виж users-rls-schema.sql в корена.
alter table public.users enable row level security;
drop policy if exists anon_update_users on public.users;
drop policy if exists anon_select_users on public.users;
create policy users_select_portal on public.users for select to anon, authenticated using (true);
create policy mirror_reader_select on public.users for select to mirror_reader using (true);
