# 07.12 — kasa-3d-daily-turnover

- Каса 3д за `daily_turnover`: миграция `kasa-3d-daily-turnover-schema.sql` (apply_migration `kasa_3d_daily_turnover`, версия 20261207083237, rollback `kasa-3d-daily-turnover-schema-down.sql`) — `revoke all` + `revoke select (id)` за anon/authenticated (махнати INSERT, UPDATE, MAINTAIN и колонният SELECT (id)). mirror_reader, service_role, postgres — непокътнати; политиката `anon_all_daily_turnover` остава (без права не дава нищо).
- Преди: браузърът — 0 sb*/fetch към daily_turnover (само kasa-api); едж функции — само kasa-api и send-oborot-report, и двете със service ключа; pg_proc — 0 функции с daily_turnover, 0 изгледа; крон 14 → send-oborot-report. edge_logs 06.12: Deno само `sb_secret_`, огледалото — mirror_reader, 0 с публичния ключ.
- След: column_privileges / role_table_grants — 0 реда за anon/authenticated; mirror_reader SELECT остава. Публичният ключ: GET и POST → 42501 / 401; kasa-api oborot_save без пропуск → 401 session_expired.
- На живо 07.12 и 08.12: по 18 оборота през kasa-api (POST 201, `sb_secret_`), send-oborot-report 18:45 UTC → 200 и двата дни; огледалото — GET 200; 0 откази към daily_turnover извън пробите на сесията (08:32–08:33 UTC).
- Тест `tests/kasa-3d-daily-turnover-schema.test.js` (модел на ACL: миграция → нищо за anon/authenticated, rollback → точно отпреди; браузърът — 0 заявки; таблицата в mirror-tables.txt) — 16 проверки, 7 вътрешни мутации + 2 върху файловете (exit 1). Поведенческото е от 3в/3г (`kasa-etap3v-oborot-writes`, `kasa-etap3g-no-anon`) — минават без промяна.
- Ред за Живко няма (нова колона/таблица/статус няма; огледалото чете с mirror_reader).
- В същия комит: zhivko-opashka „Изпратено 03.12“ → „Потвърдено 05.12.2026“; затворени `02-12-kasa-3d-daily-turnover` и `03-12-kasa-3b2-live`.
- SHA е комитът, който добавя този файл.
