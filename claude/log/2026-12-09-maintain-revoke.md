# 09.12 — maintain-revoke

- Етап „М“ от `claude/spravochnici-razliki-dizajn.md` (решение на Тенчо 09.12, т.11): MAINTAIN (VACUUM / ANALYZE / REINDEX / CLUSTER / LOCK / REFRESH) махнат от anon и authenticated по всички обекти в `public`.
- Миграция `maintain_revoke`, версия 20261209160153 (`maintain-revoke-schema.sql`, rollback `maintain-revoke-schema-down.sql`): 83 изрични `revoke maintain` (82 таблици + изгледа `storage_files_index`, всички owner/grantor postgres) + `alter default privileges for role postgres in schema public revoke maintain on tables from anon, authenticated`.
- Сверка преди: 0 функции / крон / материализирани изгледа / реда в postgres_logs / код с тези команди. Сверка след: 0 обекта с MAINTAIN за anon / authenticated; default за postgres — `arwDxt`; anon GET 200 на app_settings, transfers, stock_differences, storage_files_index; mirror_reader чете (count); edge_logs 16:01:53–16:21 UTC: браузър GET 200 (918+), POST 201 ×10 (transport_orders, transfer_cargo_events, audit_log), PATCH 204 ×4 (client_orders, transport_orders); огледалото GET 200; 0 отговора ≥ 400 по /rest/v1/.
- Граница: default privileges за `supabase_admin` остават с MAINTAIN (postgres не може — 42501, както DELETE на 04.11).
- Решенията на Тенчо по фаза 0 (1–11 — да, както е препоръчано) — в `claude/open/09-12-spravochnici-faza0-reshenia.md` и в раздел „Решения“ на дизайна. Затворена `28-11-anon-maintain-grant.md`.
- Тест `tests/maintain-revoke-schema.test.js` — 19 проверки, 10 мутации. Без код на портала, без деплой, без `portal_version`, без ред за Живко (само права).
