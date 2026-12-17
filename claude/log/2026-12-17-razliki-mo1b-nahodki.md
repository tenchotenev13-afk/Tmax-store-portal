# 17.12 — razliki-mo1b-nahodki

- Трите находки от проверката на живо на МО1б (17.12), само `stock-differences.js`; без схема, без едж функция, без деплой.
- 1: „Решени редове“ на обекта в подтаба „Между обекти“ показва редовете, по които обектът е на ход — `sdBsMyTurn` = `sdBsTurn` („Ход:“ на картата) + страната (`sdBsIsSender` / `sdBsIsReceiver`); в реда — бутоните от картата (`sdBsCellHtml`). Баджът на таба и „чака вас“ в другите модули — не са пипани, остават за МО1д (решение).
- 2: „📝 Подай бланка“ от подтаба „Между обекти“ отваря формата с `between_stores` (само ако опцията я има — `sdBsCanSubmitAny`); от другите подтабове — без промяна.
- 3: „Дошло 0“ се губеше в браузъра (`parseFloat(...)||null` в `collectDiffItems` и `collectDiffItemsForRedraw`) → `sdQtyOrNull`: 0 → 0, празно → null; важи и за доставчик / междускладов (там 0 вече дава автоматичното количество при „Липса“, вместо предупреждение). razliki-api (`qty`) и живата `razliki_report_submit` (`jsonb_populate_recordset`, без `nullif`) пазят нулата — сверено на 17.12.
- 3б (решение на Тенчо 17.12, А): при „Връщане“ и получено < документа (вкл. 0) `resolveDiffLine` вече казва „⚠️ Получено е по-малко от документа — няма излишък за връщане; количеството остава по документ.“ вместо „По данни няма разлика (получено = по документ)“; при получено = документа и при празно — старите текстове. Количеството не се пипа.
- Тест: `tests/razliki-mo1b-nahodki.test.js` (34 твърдения, 10 мутанта — всички хванати). SHA — в комита.

## quantity_received = 0 — къде се чете

Grep във всички `.js` / `.ts` / `.html` (без `tests/`, `node_modules`, `.claude/worktrees`). Сега 0 идва и от „📝 Подай бланка“; през ✏️ (`coreField`, `sdCleanPayload`, `sdc-qty-real`) 0 и досега се пазеше — в базата на 17.12 има 41 реда с 0 (interstore 25, supplier 16).

- `stock-differences.js` `diffResolvedQty` (решение „Липса“) — null: без количество + „Реално получено не е попълнено“; 0: количество = документ − 0 = документът, без предупреждение. Вярно.
- `stock-differences.js` `diffResolvedQty` (решение „Връщане“) — null: „⚠️ Реално получено не е попълнено“; 0: получено − документ < 0 → без количество + „⚠️ По данни няма разлика (получено = по документ)“. Текстът беше грешен (0 ≠ документът) — и при всяко получено < документа (в базата 4 такива реда „Връщане“ при доставчик). **Поправено (3б):** „⚠️ Получено е по-малко от документа — няма излишък за връщане; количеството остава по документ.“ Количеството не се пипа.
- `stock-differences.js` `diffQtyLooksLikeDocNum` / `sdQtyCell` — 0 не е „номер на документ“; клетката показва „0“ вместо „—“.
- `stock-differences.js` форма ✏️ (`coreField`, ред „Реално“) и модал `sdc-qty-real` — полето показва 0 вместо празно.
- `stock-differences.js` `sdCleanPayload` — 0 остава 0 (само празно / „—“ → null); без промяна.
- `stock-differences.js` `sdLineDelta` (размени, модал, панел) — null: излишък = липса = документът; 0: излишък 0, липса = документът. По-вярно.
- `stock-differences.js` кандидат за размяна (`quantity ?? quantity_received`) — ползва quantity; 0 се показва само при празно quantity.
- `stock-differences.js` сравнение на размяна (`fmtN`) — „Дошло: 0“ вместо „—“.
- `stock-differences.js` карта на бланката (колона „Реално“ / „Дошло“) — „0“ вместо „—“.
- `stock-differences.js` имейл до доставчик / склад (`diffEmailBodyHtml`) — „0“ вместо „—“.
- `stock-differences.js` печат на бланката (`dp-num`) — „0“ вместо „—“.
- `stock-differences.js` Excel (`sdExcelRows`) — колона за получено няма; без промяна.
- `minusi.js` `mnUrShort` (само interstore) — null: липса = документът само при undelivered, иначе нищо; 0: липса = документът при всяка категория (`mnUrNum(0)` = 0). Вярно по формулата „документ − получено“.
- `supabase/functions/razliki-api` (`qty`, `rules.js` 229 / 283 / 325) — 0 минава като 0; без промяна. Живата `razliki_report_submit` — без `nullif`.
- Не четат полето: `report.js`, `send-scheduled-report`, `send-routed-report`, `bulletin.js`, `bulletin-notify`, `checklist.js`, `history.js`, `today.js` (изричен `select=` без него или без `stock_differences`).
