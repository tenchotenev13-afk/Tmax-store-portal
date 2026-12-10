-- users-rls-schema.sql
-- public.users — RLS включен, политики САМО за четене (10.12.2026, сесия users-rls, етап 1).
--
-- Повод: Supabase advisor „Policy Exists RLS Disabled“ (ERROR) — по таблицата стояха
-- политиките anon_select_users (select, true) и anon_update_users (update, true/true),
-- а RLS беше изключен, тоест не действаха. Планът: claude/open/closed/10-12-users-rls.md.
--
-- Какво НЕ се променя (затова кодът не се пипа):
--   - колонните права: anon / authenticated / mirror_reader — само SELECT на 12-те
--     безопасни колони (без password_hash и history_pin_hash), без INSERT/UPDATE/DELETE
--     (20260824190214_users_column_grants, 20260930075914_users_revoke_anon_writes,
--     mirror-reader-all-schema.sql, users-co-fulfiller-schema.sql);
--   - едж функциите четат и пишат със service_role (bypassrls): auth-login,
--     auth-set-password, set-history-pin, admin-users и всички отчети;
--   - DEFINER функциите (*_sync_completions, transit_mark_empty_stores,
--     perform_daily_backup) са на postgres (bypassrls), кроновете — също.
-- Какво зависи от новите политики:
--   - браузърът (anon) — ~40 sbGet('users', …) в 15 файла → users_select_portal;
--   - checklist_portal_values() — SECURITY INVOKER, вика я anon, чете users.store_name
--     → users_select_portal;
--   - огледалото на Живко (mirror_reader) → mirror_reader_select.
-- Нова колона / таблица / статус няма → ред в zhivko-opashka.md не трябва.
--
-- Етап 1 НЕ скрива имейлите / ролите / обектите от публичния ключ (както и преди) —
-- това е етап 2 (четенето през едж функция), отделно решение.

alter table public.users enable row level security;
drop policy if exists anon_update_users on public.users;     -- писането е само през едж функциите (service_role)
drop policy if exists anon_select_users on public.users;
create policy users_select_portal on public.users for select to anon, authenticated using (true);
create policy mirror_reader_select on public.users for select to mirror_reader using (true);

-- ── ROLLBACK ──────────────────────────────────────────────────────────────
-- drop policy if exists users_select_portal on public.users;
-- drop policy if exists mirror_reader_select on public.users;
-- create policy anon_select_users on public.users for select to anon using (true);
-- create policy anon_update_users on public.users for update to anon using (true) with check (true);
-- alter table public.users disable row level security;
