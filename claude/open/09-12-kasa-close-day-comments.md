Отворено: 09.12 · Кой чака: Code · Сесия: kasa-etap3a2

**Остарели коментари за `kasaCloseReturnedDay`.** От 3а-2 (09.12.2026) затварянето на върнатия ден (W3) е на сървъра — `closeReturnedDay()` в `supabase/functions/kasa-api/handler.ts`, част от `report_confirm`; `kasaCloseReturnedDay()` в kasa.js я няма. Коментарите за „защитната мрежа“ в дневния отчет още казват, че денят го затваря kasa.js:

- `report.js:462`
- `supabase/functions/send-scheduled-report/index.ts:420` и `:1715`

Само текст, без действие. Двата файла се сменят заедно (`tests/report-edge-sync.test.js`), а промяната в `send-scheduled-report` значи деплой — затова не са пипнати в 3а-2. Да влязат при следващия деплой на `send-scheduled-report` (или с 3а-3).
