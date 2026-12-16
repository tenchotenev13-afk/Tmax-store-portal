Отворено: 16.12 · Кой чака: Code · Сесия: audit-o7

- Проверка след първото нощно архивиране след миграция `audit_o7_backup_snapshots` (версия `20261216205411`): на 17.12 в 00:00 UTC крон задача 7 (`temax-daily-backup`, `perform_daily_backup('daily','system')`, като postgres) трябва да мине и без правата на anon / authenticated.
- Какво се гледа (само четене, MCP `execute_sql`):
  - `select backup_date, table_name, status, notes, created_at from backup_log where created_at >= '2026-12-17' order by created_at;` → нови редове, всички `status` = success.
  - `select count(*), max(created_at) from backup_snapshots;` → нов ред с дата 17.12 (преди: 93, последен 16.12).
  - `select status, return_message, start_time from cron.job_run_details where jobid = 7 order by start_time desc limit 2;` → `succeeded`.
- Ако не е минало: функцията НЕ се пуска на ръка, без да е ясна причината. Rollback — `audit-o7-backup-snapshots-schema-down.sql` (връща публичния достъп; само при доказано, че бекъпът зависи от него).
- Затваря се с `git mv` в `claude/open/closed/` + ред „Затворено: 17.12 · Как: …“.
