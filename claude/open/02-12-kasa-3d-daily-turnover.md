Отворено: 02.12 · Кой чака: Code · Сесия: kasa-etap3v

**3д за `daily_turnover`** — revoke на INSERT/UPDATE и на колонния SELECT
(по филтрите на записите, `kasa-etap2-schema.sql`) за anon/authenticated
след 2 работни дни с 0 anon записа към таблицата в `edge_logs` (решение 6 от
02.12.2026, `claude/kasa-api-dizajn.md` т.8.4). Записите на Вечерния оборот
минават през kasa-api от етап 3в (`oborot_save` / `oborot_edit`).

Проверка преди миграцията — `edge_logs`, POST/PATCH към
`/rest/v1/daily_turnover` за последните 2 работни дни → 0 (преди 3в:
~126 POST/седмица). Чете ли огледалото `daily_turnover` — с `mirror_reader`,
не с anon (от 26.11.2026), така че revoke-ът за anon не го засяга; да се
свери в `tools/mirror-key/mirror-tables.txt`. Миграцията — с rollback, през
`apply_migration`, една по една (CLAUDE.md, „Паралелни сесии“ т.3).
