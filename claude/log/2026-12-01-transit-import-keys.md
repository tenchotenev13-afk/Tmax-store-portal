# 01.12 — transit-import-keys

- Импортът „Стока на път“ на 01.12 падаше: партида с нови редове от склад и от не-склад → тела с различни ключове → PostgREST 400 PGRST102. `transitImportBody()` (transit.js): нов ред ВИНАГИ с `sender_status` / `_by` / `_at` — склад → 'sent' / „импорт“ / imported_at, иначе null. Обновен ред — без `sender_status*` (без промяна).
- Състояние на 01.12 преди поправката: 50 нови (всичките от склад), 139 обновени, 0 архивирани.
- Тест: `tests/transit-import-keys.test.js` 18/0 (fetch като PostgREST: различни ключове → 400); 3 мутанта падат (условното добавяне; без `_at` в null-клона; sender_status и за обновен ред). `transit-vd-import` з)1 — трансферът вече е с null ключове, не без тях.
- Код: `9fb015d` (push 01.12, Pages сверен — живият transit.js байт в байт с HEAD). Без схема, без ред за Живко. Rollback: `git revert 9fb015d`.
