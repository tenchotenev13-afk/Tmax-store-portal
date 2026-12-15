# 15.12 — grafik-egn-chunk

- „📥 Импорт от Excel (ТРЗ)“ в „🔐 ЕГН“ даваше „Вътрешна грешка.“: `egnGet` пращаше всички 553 staff_id в един GET (~20 KB URL → „error sending request“).
- `ca34bde0`: нов `grafik-api/chunk.ts` (`inChunks`, по 100); на части — `egnGet`, `getStaff`, `monthLetters`, `monthChanges`, `rowStats`, `changeStats`, `userNames`, `pinStates`.
- Деплой `grafik-api` v40 през CLI от `ca34bde0`; обратно четене 7/7 байт в байт, `ezbr_sha256` `7847963b…ce22`.
- Тестове: `repo.chunk.test.ts` (фалшив клиент, 0/100/101/600; мутацията без разделяне пада), `handler.test.ts` — `egn_import` и `report_people` с 600 души. `npm test` exit 0 (611).
- Без схема, без ред за Живко. Отворено: `15-12-grafik-max-rows-1000` (таванът от 1000 реда).
- Импортът на живо (преглед с „EGN import TRZ 2026-11.xlsx“) — чака Тенчо.
