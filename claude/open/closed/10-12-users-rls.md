Отворено: 10.12 · Кой чака: Тенчо · Сесия: grafik-view
Затворено: 10.12 · Как: миграция 20261210093655 users_rls_read_only (users-rls-schema.sql); проверките — claude/log/2026-12-10-users-rls.md

**`public.users` — Supabase advisor „Policy Exists RLS Disabled“ (ERROR).** Само проверка, нищо не е пипано. Чака „давай“ за етап 1.

Какво има (10.12.2026, живата база):
- 107 реда, RLS изключен. Политики `anon_select_users` (select, `true`) и `anon_update_users` (update, `true`/`true`) — стоят, но не действат (RLS е off). От тях идва грешката в advisor-а.
- Хешове: `password_hash` при 107 от 107, `history_pin_hash` при 30. Паролата в чист текст я няма (от 01.11.2026).
- Права: anon / authenticated / mirror_reader — САМО колонен SELECT на 12 безопасни колони (id, email, display_name, store_name, role, active, created_at, assigned_stores, oborot_report, is_regional, notify_groups, co_fulfiller). Без хешовете, без INSERT/UPDATE/DELETE. Таблично право — само postgres и service_role.
- Трафик за 24 ч. (edge_logs): ~5800 GET от едж функциите (service ключ), ~2400 GET от браузъра (anon), 24 от огледалото (`TemaxMirrorSync`, mirror_reader), 2 PATCH — едж функция със service ключа (admin-users / auth-set-password). Браузърът не пише в `users`.
- Кой чете с anon: ~40 места в admin.js, bulletin.js, checklist.js, email.js, loading.js, pallets.js, picking.js, push.js, report.js, revaluation.js, shared.js, stock-differences.js, stock-returns.js, today.js, calendar.js — винаги с явен `select=`. Пише само през `admin-users`.
- SQL: `checklist_portal_values()` (SECURITY INVOKER, вика я anon) чете `users.store_name`. Шестте DEFINER функции (`*_sync_completions`, `transit_mark_empty_stores`, `perform_daily_backup`) са на postgres — RLS не ги спира.
- Роли: postgres и service_role — bypassrls; anon, authenticated, mirror_reader — не.

Етап 1 (предложение, нула промени в кода): включване на RLS с политики за ЧЕТЕНЕ, без писане.

```sql
alter table public.users enable row level security;
drop policy if exists anon_update_users on public.users;     -- писането е само през едж функциите (service_role)
drop policy if exists anon_select_users on public.users;
create policy users_select_portal on public.users for select to anon, authenticated using (true);
create policy mirror_reader_select on public.users for select to mirror_reader using (true);
```

Rollback:

```sql
drop policy if exists users_select_portal on public.users;
drop policy if exists mirror_reader_select on public.users;
create policy anon_select_users on public.users for select to anon using (true);
create policy anon_update_users on public.users for update to anon using (true) with check (true);
alter table public.users disable row level security;
```

Ред на пускане: миграция (apply_migration + `users-rls-schema.sql` с rollback) → веднага проверка: anon `select=id,email` връща 107, anon `select=password_hash` → 401/403, mirror_reader чете 12-те колони, `checklist_portal_values()` като anon дава същото като преди, вход в портала (auth-login) и смяна на парола → advisor. Нови колони няма → ред в опашката на Живко не трябва (само политика).

Какво етап 1 НЕ решава: имейлите, ролите и обектите на 107-те души се четат с публичния ключ (както и днес). Затварянето им е етап 2 — четенето от браузъра през едж функция (образецът: `notify-admin`, `spravochnici-api`), ~40 места в 15 файла, после revoke на anon. Отделно решение и отделна сесия.
