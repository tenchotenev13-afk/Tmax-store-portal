# Справочници и Разлики — затваряне на записите с публичния ключ (фаза 0)

Сесия: spravochnici-razliki-faza0 · 09.12.2026 · база: `origin/main` 02d7b069 ·
САМО опис и проект — нито ред код, база или едж функция не е променен.

Образец: `claude/kasa-api-dizajn.md` (фаза 0 и т.8 на Каса). Точки:
`claude/open/27-11-rls-ostanali-15.md` (стъпка „б“) и
`claude/open/28-11-anon-maintain-grant.md` (MAINTAIN).

Кодът е проверен с grep в worktree на 02d7b069 (без `node_modules`,
`.claude/worktrees/`, `tests/`). Базата — само SELECT през MCP
(`execute_sql`) и `edge_logs` за 07.12 11:00 – 09.12 11:00 UTC. Ролите в
Разлики са описани с подагент и проверени на ръка на три места
(`sdSetStoreResponse`, `submitDiffReport`, `sdDelete`). Предположенията са
отбелязани като такива.

## 0. Изходно състояние (базата, 09.12.2026)

ACL: `arwdm` = SELECT, INSERT, UPDATE, DELETE, MAINTAIN; `arwm` = без DELETE.
`mirror_reader` = `r` навсякъде. RLS е включен на всичките 11 (от 28.11).

| Таблица | Редове | Размер | anon / authenticated | Политики | Тригери |
|---|---:|---:|---|---|---|
| `stock_differences` | 3 190 | 1.7 MB | arwdm | **`anon_all_sd` (ALL, anon)** + `portal_*` (само authenticated) + `mirror_reader_select` | `stock_diff_sync_lines_*` → `stock_diff_sync_completions` (DEFINER) |
| `differences_reports` | 1 633 | 848 kB | arwdm | `portal_select/insert/update/delete` (anon, authenticated) | `stock_diff_sync_reports_*` |
| `stock_diff_swaps` | 17 | 80 kB | arwdm | **`anon_all_sd_swaps` (ALL, anon)** + `portal_*` (authenticated) | `stock_diff_sync_swaps_*` |
| `product_catalog` | 107 908 | 89 MB | arwdm | `portal_*` ×4 | — |
| `order_restrictions` | 1 | 32 kB | arwdm | `portal_*` ×4 | — |
| `warranty_brands` | 128 | 120 kB | arwdm | `portal_*` ×4 | — |
| `warranty_entries` | 128 | 792 kB | arwdm | `portal_*` ×4 | — |
| `warranty_subcategories` | 1 070 | 280 kB | arwdm | `portal_*` ×4 | — |
| `warranty_service_locations` | 23 | 96 kB | arwm | `portal_select/insert/update` | — |
| `warranty_templates` | 12 | 48 kB | arwm | `portal_select/insert/update` | — |
| `bulletin_promotions` | 102 | 80 kB | arwm | `portal_select/insert/update` | — |

Находка: при `stock_differences` и `stock_diff_swaps` политиката за anon е
старата `anon_all_*` (ALL), а не `portal_<команда>` като при останалите 9 —
за поведението днес е все едно, но в 3д на Разлики трябва да се махне
`anon_all_*` изрично (revoke сам по себе си е достатъчен, политиката остава
мъртва и заблуждава).

Функции в базата, които пишат в таблиците:
- `catalog_set_sale_prices(p_rows, p_uploaded_at)` — SECURITY INVOKER,
  **EXECUTE за PUBLIC, anon, authenticated** (`=X/postgres`). Вика я
  admin.js:1146 (VKP2 цени). След revoke на UPDATE от anon тя спира сама
  (INVOKER), но EXECUTE трябва да се махне и от PUBLIC (CLAUDE.md, правилото
  за `=X/`).
- `razliki_return_sync_trg()` (DEFINER, тригер на `stock_returns`) — пише
  `stock_differences.status` при отметка в „За връщане“. Минава като
  собственика — revoke от anon не го засяга.
- `stock_diff_sync_completions()` (DEFINER, без EXECUTE за anon) — тригерите
  на трите таблици на Разлики + pg_cron job 24 (`0 * * * *`). Не пише в
  11-те, само чете; не се засяга.

Други пишещи: няма. Едж функциите (`bulletin-notify`, `send-scheduled-report`,
`dynamic-responder`) само ЧЕТАТ — Разлики, `bulletin_promotions`,
`product_catalog`. `tools/` — само `tools/regression/fetch.js` (GET) и
`mirror-tables.txt`. Импортът на каталога и на цените е от браузъра
(Администрация), не от скрипт.

### Реален трафик (edge_logs, 48 ч, 07.12 11:00 – 09.12 11:00 UTC)

| Таблица | GET браузър / 24 ч | Записи браузър (48 ч) | DELETE |
|---|---:|---|---|
| `stock_differences` | 1 961 | PATCH 309, POST 50 | 10 |
| `differences_reports` | 13 739 | PATCH 93, POST 50 | 8 |
| `stock_diff_swaps` | 11 619 | PATCH 1 | 0 |
| `product_catalog` | 961 (+10 HEAD) | 0 | 0 |
| `order_restrictions` | 1 587 | 0 | 0 |
| `bulletin_promotions` | 222 | 0 | 0 |
| `warranty_*` (5) | 2–29 | 0 | 0 |

Всичко с публичния ключ (authorization role = anon); огледалото —
`mirror_reader`; Deno — само GET. Нито 401/403; един 500 (GET
`stock_differences`).

Честота на запис по данните (няма лог за повече от 24 ч назад, затова — от
колоните с дата): промоции — 9 за 30 дни (последна 03.12); ограничения — 1 ред,
последен 15.07; каталог — пълен импорт 04.12 (107 908 реда с `updated_at` за
30 дни) и цени VKP2 06.12; гаранционни записи — 20 за 30 дни (последен 25.11);
марки 23.09, подкатегории 14.07, сервизни точки 10.07. Разлики — 549 отчета и
936 реда за 30 дни, 18 обекта.

## 1. Опис на записите

### 1.1 Справочници (8 таблици) — само офисът

| # | Файл:ред | Функция | Таблица | Операция | Кой | Обект | Проверка в браузъра |
|---|---|---|---|---|---|---|---|
| S1 | admin.js:703 | `submitRestriction` | order_restrictions | POST | admin (табът Администрация; accounting вижда само „Известия“, admin.js:5) | няма (списък обекти в jsonb) | само таба |
| S2 | admin.js:718 | `toggleRestrictionActive` | order_restrictions | PATCH active | admin | — | само таба |
| S3 | admin.js:725 | `deleteRestriction` | order_restrictions | DELETE | admin | — | `confirm` |
| S4 | admin.js:807 | `submitCatalogItem` | product_catalog | POST upsert (`merge-duplicates`) | admin | — | само таба |
| S5 | admin.js:820 | `deleteCatalogItem` | product_catalog | DELETE по sap_code | admin | — | `confirm` |
| S6 | admin.js:974 | `batchUpsertCatalog` | product_catalog | POST upsert на порции по 500 (~216 заявки за пълен файл), 57014 → на две половини | admin | — | само таба |
| S7 | admin.js:1146 | `vkpPostBatch` | product_catalog | RPC `catalog_set_sale_prices` (само ценовите колони) | admin (`vkpCanUpload`, 1049) | — | роля |
| S8 | bulletin.js:1105/1106 | `submitPromo` | bulletin_promotions | PATCH / POST | admin, accounting (`canEdit`, bulletin.js:934) | няма (важи за веригата) | само бутона |
| S9 | bulletin.js:1116 | `deletePromo` | bulletin_promotions | PATCH active=false (меко триене) | admin, accounting | — | само бутона |
| S10 | bulletin.js:1143 | `submitExtendPromo` | bulletin_promotions | PATCH end_date | admin, accounting | — | само бутона |
| S11 | reference.js:340 | `refTemplateToggleSector` | warranty_templates | PATCH sectors | admin, accounting (`canEditRef`, reference.js:18) | — | само бутона |
| S12 | reference.js:575 | `submitRefTemplateRename` | warranty_templates | PATCH label | admin, accounting | — | само бутона |
| S13 | reference.js:619 | `submitRefRename` | warranty_brands / warranty_subcategories | PATCH name | admin, accounting | — | само бутона |
| S14 | reference.js:646 | `refDeletePrompt` | warranty_brands / warranty_subcategories | DELETE | admin, accounting | — | брои записите и сервизните точки (локално + GET), `confirm` |
| S15 | reference.js:687 | `submitRefQuickAdd` | warranty_brands / warranty_subcategories | POST name | admin, accounting | — | само бутона |
| S16 | reference.js:785 | `refDeleteEntryPrompt` | warranty_entries | DELETE | admin, accounting | — | `confirm` |
| S17 | reference.js:841/845 | `submitRefEntry` | warranty_entries | PATCH / POST (по един ред за всяка избрана подкатегория) | admin, accounting | — | само бутона |
| S18 | reference.js:923/924 | `submitRefLocations` | warranty_service_locations | PATCH / POST по обект | admin, accounting | обектът е поле, не обхват | само бутона |

Нито една от S1–S18 няма проверка на роля вътре във функцията освен S7 —
гейтът е видимостта на таба / бутона.

### 1.2 Разлики (3 таблици) — обектите, складовете и офисът

Помощни правила (stock-differences.js): `canEditSD` (113), `canReviewDiff`
(128: admin / accounting / logistics, без склад), `canSendDiffEmail` (385:
admin или един конкретен имейл в Контролинг), `sdIsInterstoreStoreSide` (2206: свой
или зачислен обект), „моят склад“ = `isLogisticsWarehouseUser()` и
`rep.counterpart === store_name`, `sdIsCOCloser` (1867: група
`razliki_co`), `sdCanCloseRouted` (1847: + регионален / `razliki_barcode`),
`sdIsSwapStoreSide` (4664), `sdStoreReportDeletable` (3165).
„Вътре“ = функцията сама проверява по заредените данни; „препрочита“ = свежо
четене от базата преди записа.

| # | Ред | Функция | Опер. | Таблица | Кой | Обект | Проверка |
|---|---|---|---|---|---|---|---|
| D1 | 7255 / 7282 | `submitDiffReport` | POST отчет + суров fetch POST на редовете | reports, lines | `canSubmitDiff` (не склад, не ЦО-зрител) | от `#diff-store`: обектът — своя; офисът — всеки | вътре само „не склад“ и при wrong_receipt — своя обект; **две заявки, не транзакция** |
| D2 | 3963 / 3964 | `submitSD` | PATCH / POST | lines | редакция `canEditSD`; нов — `canAddSD` (офис) | `#sd-store` | вътре: не склад, read-only, кои полета по роля; **без проверка на обекта** |
| D3 | 5548 | `submitSDCorrection` | PATCH | lines | обектът (`sdStoreMayCorrect`) | своя | **без роля и обект вътре** |
| D4 | 2416 | `sdSetStoreResponse` | PATCH | lines | обектът (страна при interstore) | своя / зачислен | **само `!sdLineToCO`** |
| D5 | 1677 | `submitStoreSentBack` | PATCH | lines | обектът | своя / зачислен | вътре `sdCanSentBack` |
| D6 | 2330 / 2339 | `submitStoreLateReceive` | PATCH ред + отчет | lines, reports | обектът | своя / зачислен | вътре `sdLateReceiveAllowed` + дати |
| D7 | 2872 / 2887 | `sdConfirmInterstore` | PATCH ред + отчет | lines, reports | обектът или складът (`as`) | своя / контрагентът | **само `!sdLineToCO` + confirm** |
| D8 | 2846 | `sdMarkTaken` | PATCH status=taken | lines | обектът и офисът | своя / всеки | **без роля и статус** |
| D9 | 2485 | `submitWarehouseResponse` | PATCH | lines | складът | ред на обекта-контрагент | **само `!sdLineToCO`** |
| D10 | 1743 | `submitSDStockFixed` | PATCH | lines | складът | контрагент | вътре `sdCanStockFixed` |
| D11 | 2110 | `submitSDToCO` | PATCH to_co_* | lines | складът | контрагент | вътре `sdCanToCO` |
| D12 | 2189 / 2198 | `sdRouteCloseApply` | PATCH ред + отчет | lines, reports | `razliki_co`; насочени — + регионален / `razliki_barcode` | всеки | **вътре нищо**; двамата викащи проверяват |
| D13 | 2756 / 2773 | `resolveDiffLine` | PATCH ред + отчет (+ `stock_returns`) | lines, reports | офисът (`canReviewDiff`) | всеки | вътре `canReviewDiff` |
| D14 | 2823 | `sdToggleCreditNote` | PATCH | lines | на практика офисът | всеки | вътре: не склад |
| D15 | 5466 / 5474 | `submitSDMove` | PATCH редове + отчет (+ audit_log) | lines, reports | офисът | всеки | вътре `canReviewDiff`; препрочита `stock_returns` |
| D16 | 1327 | `sdSkipDiffEmail` | PATCH | reports | `canSendDiffEmail` | всеки | вътре |
| D17 | 7693 | `sendDiffEmail` | PATCH email_sent_at | reports | `canSendDiffEmail` | всеки | вътре |
| D18 | 3689 | `sdUploadLineAttachment` | PATCH attachments | lines | `canAttachSDLine` (162) | своя / всеки (admin, accounting) | вътре |
| D19 | 3734 | `sdUploadReportPhoto` | PATCH photos | reports | `canAttachDiffReport` (174) | същото | вътре, без статус |
| D20 | 3768 / 3784 | `sdUploadAttachment` / `sdRemoveAttachment` | PATCH attachments | lines | който отвори модала | своя / всеки | **само `sdEditId`** |
| D21 | 3380 | `submitSDFileRemove` | PATCH attachments / photos | lines или reports | обектът | своя | **препрочита** и проверява пак |
| D22 | 2901 | `sdDelete` | DELETE | lines | бутонът — офисът | всеки | **вътре само „не склад“** |
| D23 | 3007 | `sdStoreDeleteLine` | DELETE | lines | обектът (`sdCanStoreDeleteLine`) | своя | вътре, по локалните данни |
| D24 | 3117 / 3126 | `sdDeleteReportFiles` ← `sdDeleteReport` (admin) / `submitSDStoreDeleteReport` (обектът, ≤ 72 ч) | DELETE редове, после отчет + файлове | lines, reports | admin; обектът — своя пресен отчет | всеки / своя | admin — само роля; обектът — **препрочита**; **две заявки** |
| D25 | 4418 + 4495 | `submitSwapLink` + `sdMarkSwapLine` | POST swap, PATCH swap_id | swaps, lines | складът | редове на два обекта | **без проверка за склад вътре**; две заявки |
| D26 | 4516 / 4519 | `sdUnlinkSwap` | PATCH ред + DELETE swap | lines, swaps | складът | — | вътре статус + „склад“, но **не „моят“ склад** |
| D27 | 4762 | `submitSwapSent` | PATCH | swaps | обектът-изпращач | своя | вътре статус + страна |
| D28 | 4786 | `sdReceiveSwap` | PATCH | swaps | обектът-получател | своя | вътре статус + страна |
| D29 | 4580 / 4603 / 4613 / 4628 | `sdCloseSwap` | PATCH редове, swap, отчети | всички три | складът | двата обекта | вътре статус + „склад“, не „моят“; **4 заявки** |

Свързани записи извън 11-те (за сведение, не в този план): `stock_returns`
(`autoCreateReturnFromDiff` 2559, `sdDropPendingReturns` 2538, `submitSD`
4006), `storno_notes` / `storno_note_replies` (6895), `audit_log` (5474), и
файловете в bucket `bulletin-files` (`DIFF_BKT`, stock-differences.js:393 —
общ с Бюлетина; качване и триене с публичния ключ).

## 2. Четения

| Таблица | Кой чете с anon | Обем | Чувствително |
|---|---|---|---|
| `product_catalog` | 8 модула (shared.js автодопълване, Товарни листи, Каса, Преоценка, Минуси, report.js, Админ) | 89 MB, 108 хил. реда, ~960 GET/ден | продажни цени (VKP2) — вътрешна търговска информация, не лични данни |
| `order_restrictions` | shared.js:1558 при всяка заявка | 1 ред | не |
| `bulletin_promotions` | Бюлетин, Днес | 102 реда | не |
| `warranty_*` | Рекламации (всички роли) | ~1.4 хил. реда | `warranty_entries`: 105 реда с телефон / имейл / лице за контакт на **сервизите** (фирмени контакти, не служители); `warranty_service_locations` — 0 с контакт |
| `differences_reports` / `stock_differences` / `stock_diff_swaps` | Разлики, Бюлетин, Минуси, Чек лист, report.js, За връщане | 13.7 хил. + 2 хил. + 11.6 хил. GET/ден | имена на служители (`submitted_by`, `created_by`, `*_by`), свободни коментари; без телефони и имейли в колоните |

Предложение: **четенето остава с anon** и за 11-те в този план. Справочниците
нямат лични данни, а каталогът се чете от 8 модула. Разлики носят имена и
коментари. Стесняването им е като етап 2 на Каса: друг мащаб и друга сесия.
Въпрос 2 е за решение.

Странично: `differences_reports` 13.7 хил. и `stock_diff_swaps` 11.6 хил. GET
за денонощие при 16 нови отчета — броячите в Бюлетина / „Днес“ четат пълно при
всяко рендиране (предположение по bulletin.js:1550–1555, не е мерено по
функции). Не е част от затварянето; бележка за отделна точка, ако Тенчо иска.

## 3. Предложение по таблица

| Таблица | Посока | Една причина |
|---|---|---|
| `warranty_brands`, `warranty_subcategories`, `warranty_entries`, `warranty_service_locations`, `warranty_templates` | **А** — нова `spravochnici-api` | пише само admin / accounting, ~20 записа на месец; ролята трябва да се провери на сървъра, иначе всеки с ключа пише |
| `bulletin_promotions` | **А** — `spravochnici-api` | същото (admin / accounting), 9 на месец |
| `order_restrictions` | **А** — `spravochnici-api` | admin, 1 ред; три малки действия — по-евтино от отделен скрипт |
| `product_catalog` | **А** — `spravochnici-api` (импорт на порции + RPC за цените) | admin; импортът остава в Админ, но сървърът проверява ролята; **плюс revoke EXECUTE на `catalog_set_sale_prices` от PUBLIC / anon / authenticated** |
| `differences_reports`, `stock_differences`, `stock_diff_swaps` | **А** — нова `razliki-api` | пишат обекти, складове и офис по ~200 пъти на ден; правилата са в браузъра, и на удебелените места в 1.2 записа го пази само видимостта на бутона; многостъпковите записи (D1, D24, D25, D29) да станат една транзакция (RPC, като `kasa_storno_save`) |

Б (стеснена политика в браузъра) не е предложена никъде. Колонни grants не
дават роля: anon е един за всички, така че „само обектът пише store_response“
не може да се изрази без сървър. Б би имало смисъл само при таблица, в която
всеки може да прави едно и също. Такава в 11-те няма.

В (само импорт / скрипт) — възможна за `product_catalog` и
`order_restrictions`, ако Тенчо предпочете импортът да мине през
`tools/` със service ключа. Губи се бутонът в Админ — затова не е препоръката.

### MAINTAIN — отделна миграция за цялата `public`

Инвентар (09.12): от 126 обекта в `public` (r/p/v/m) **83 дават MAINTAIN на
anon и на authenticated**, `mirror_reader` — 0. Без MAINTAIN са вече
затворените: grafik_*, kasa_documents / storno_items, daily_turnover,
online_turnover, users, audit_log, notification_* и т.н. (43).

Default privileges (PG 17.6):
- `postgres` → таблици: anon / authenticated `arwDxtm` — **дават MAINTAIN**
  на всяка нова таблица (без DELETE — от 04.11);
- `supabase_admin` → таблици: `arwdDxtm` — също с MAINTAIN; postgres не може
  да го промени (42501, известно от 04.11).

План: една миграция `anon-maintain-revoke-schema.sql` —
`do`-цикъл по `pg_class` в `public` с `has_table_privilege(role, oid,
'MAINTAIN')` → `revoke maintain on <t> from anon, authenticated`, плюс
`alter default privileges for role postgres in schema public revoke maintain
on tables from anon, authenticated`. Rollback — изричен списък от 83-те
(записан във файла в момента на прилагане) с `grant maintain` + обратното
`alter default privileges`. PostgREST не ползва MAINTAIN — портал и огледало
не се засягат (проверка: GET / POST като anon на 2–3 таблици и
`mirror_reader` count след миграцията). Може първа и независимо от всичко
останало. Ред в опашката на Живко — няма (права, не схема).

## 4. Рамка на двете функции (по образеца на kasa-api / notify-admin)

- `index.ts` + `handler.ts` (логика без база, тества се) + `repo.ts`
  (service ключ). Само POST `{action, session, …}`; `verifySession` преди
  базата; ролята и обектът — от реда в `users`, не от тялото; бели списъци на
  полетата за всяко действие; 401 `session_expired` със същия текст.
- **spravochnici-api** — действия (предложение):
  `restriction_save` / `restriction_toggle` / `restriction_delete` (admin);
  `catalog_item_save` / `catalog_item_delete` / `catalog_upsert_batch` (до 500
  реда, admin) / `catalog_prices_batch` (вика `catalog_set_sale_prices` със
  service ключа, admin); `promo_save` / `promo_deactivate` / `promo_extend`
  (admin, accounting); `ref_name_save` / `ref_name_delete` (марка /
  подкатегория, с проверката „използва се“ на сървъра), `ref_entry_save`
  (няколко подкатегории в една транзакция) / `ref_entry_delete`,
  `ref_locations_save`, `ref_template_save` (admin, accounting).
- **razliki-api** — действия по групи (имената — предложение): подаване
  `report_submit` (отчет + редове в една транзакция — RPC);
  обектът — `line_correct`, `line_store_response`, `line_sent_back`,
  `line_late_receive`, `line_confirm`, `line_mark_taken`, `line_delete_own`,
  `report_delete_own`, `swap_sent`, `swap_receive`; складът —
  `line_wh_response`, `line_stock_fixed`, `line_to_co`, `swap_link` (+
  swap_id, RPC), `swap_unlink`, `swap_close` (RPC); офисът — `line_save`,
  `line_resolve`, `line_credit_note`, `report_move`, `route_close`,
  `report_email_mark` / `report_email_skip`, `line_delete`, `report_delete`;
  файлове — `line_attachments_set`, `report_photos_set` (само JSON на
  колоната; самите файлове остават в Storage — отделно). Правилата
  `sdCan*` / `sdStoreReportDeletable` се копират в `handler.ts` със
  синхронизиращ тест (като `report-edge-sync`), а не се преписват наново.
  `reviewed` (sdReviewedPatch) се смята на сървъра в същото действие.

## 5. Разбивка на етапи

Ред: **М → С1 → С2 → Р1 → Р2 → Р3 → Р4 → 3д по таблица.**

- **М — MAINTAIN** (миграция, без код). Минимум, независим, ~0 риск. Може
  веднага след „давай“.
- **С1 — spravochnici-api: гаранционни + промоции + ограничения** (S1–S3,
  S8–S18; 7 таблици). Малък код в reference.js / bulletin.js / admin.js,
  нова едж функция. Това е минимумът, който затваря 7 от 11.
- **С2 — каталог** (S4–S7): `catalog_*` действия, импортът на порции през
  функцията; revoke EXECUTE на `catalog_set_sale_prices`. Риск: 108 хил. реда
  през едж функция — ~216 извиквания; таймаутът за service_role ≠ 3 s на
  anon (непроверено — мери се в С2 с пълния файл на тестов прозорец).
- **Р1 — подаване и редакция** (D1–D3, D18–D21): `report_submit` като RPC
  (днес две заявки — може да остане отчет без редове), `line_save`,
  файловите колони.
- **Р2 — действията на обекта и склада** (D4–D11, D23, D24-обект): най-много
  трафик (~150 PATCH на ден), правилата в браузъра са най-слаби тук.
- **Р3 — офисът** (D12–D17, D22, D24-admin).
- **Р4 — замени** (D25–D29): RPC за `swap_link` и `swap_close` (днес 2 и 4
  заявки); проверка „моят склад“ на сървъра.
- **3д** — по таблица, след 2 работни дни без anon записи в `edge_logs`
  (критерият на Каса): revoke INSERT / UPDATE / DELETE от anon и
  authenticated, махане на `portal_insert/update/delete` и `anon_all_*`,
  SELECT остава. Справочниците — след С1 / С2; Разлики — след Р4 (трите
  таблици се пипат от почти всички действия, частично затваряне няма смисъл).

Рискове:
- **Стари табове** — покрити от `portal_version` (08.12).
- **Изтекъл пропуск** (12 ч) насред работа в Разлики — 401 трябва да пази
  въведеното (образецът — т.3.4 на Каса). Най-чувствително при D1 (голям
  формуляр със снимки).
- **Поведение, което днес „минава“ само защото бутонът го няма** — сървърът
  ще откаже неща, които браузърът технически позволява (напр. `sdDelete` от
  не-офис, `submitDiffReport` за чужд обект от обект). Това е целта, но
  всяко ново 403 трябва да е видимо в тоста, не тихо.
- **Тригерите на Разлики** (`stock_diff_sync_*`, DEFINER) тръгват и при
  запис от service ключа — същото като днес; да се провери, че RPC-тата не
  ги викат два пъти в една транзакция (statement-level — веднъж на заявка).
- **Огледалото** — не се засяга (чете с `mirror_reader`); нови таблици и
  колони няма → няма ред в опашката на Живко, освен ако RPC-тата не
  добавят колона.
- **Двама пишещи в Разлики** (паралелни сесии) — Р1–Р4 пипат един файл
  (`stock-differences.js`, ~8 хил. реда); последователно, една сесия.

## 6. Въпроси към Тенчо

Номерирани, всеки с препоръка — и в `claude/open/09-12-spravochnici-faza0-reshenia.md`.

1. **Две нови функции** (`spravochnici-api` и `razliki-api`) или
   разширяване на съществуваща (напр. `notify-admin` за справочниците)?
   Препоръка: две нови — различни роли и мащаб; деплоят на Разлики не рискува
   справочниците.
2. **Четенето на 11-те остава с anon** в този план? Препоръка: да. Разлики
   (имена на служители, коментари) — отделно решение и отделен етап, като
   етап 2 на Каса, след Р4.
3. **Ред М → С1 → С2 → Р1–Р4 → 3д?** Препоръка: да; М и С1 са бързи и
   затварят 7 от 11 таблици.
4. **Каталогът — А (импортът остава бутон в Админ, през функцията) или В
   (само скрипт в `tools/` със service ключа)?** Препоръка: А.
5. **`catalog_set_sale_prices`** — revoke EXECUTE от PUBLIC / anon /
   authenticated в С2? Препоръка: да, функцията се вика само от
   `spravochnici-api`.
6. **`audit_log` за справочниците** — само триене и импорт (брой редове), не
   всяко „запази“ (както решение 4 на Каса)? Препоръка: да. За Разлики —
   смяна на статус, триене, преместване, затваряне на замяна.
7. **Правилата в Разлики на сървъра — 1:1 с днешните `sdCan*`, без
   стесняване?** Препоръка: да (както решение 3 на Каса); там, където
   браузърът днес не проверява вътре (удебелените в 1.2), сървърът
   прилага правилото на бутона.
8. **Офисът подава отчет за всеки обект** (`#diff-store`), обектът — само за
   своя. Да остане ли така на сървъра? Препоръка: да, обхватът е
   `assignedStores()` / всички за глобалните.
9. **Файловете на Разлики в `bulletin-files`** (качване и триене с
   публичния ключ, общ bucket с Бюлетина) — в този план или отделна точка?
   Препоръка: отделна точка; тук се затварят само колоните
   `attachments` / `photos`.
10. **3д — 2 работни дни без anon записи в `edge_logs`**, по таблица?
    Препоръка: да; за трите на Разлики — заедно след Р4.
11. **MAINTAIN — една миграция за всички 83 таблици + default privileges за
    postgres**, веднага? Препоръка: да; supabase_admin остава (не може).

## Решения

**09.12.2026, Тенчо: 1–11 от т.6 — да, както е препоръчано.** Тоест: две
нови функции `spravochnici-api` и `razliki-api`; четенето на 11-те остава с
anon (Разлики — отделно, след Р4); ред М → С1 → С2 → Р1–Р4 → 3д; каталогът —
А (импортът през функцията, бутон в Админ); revoke EXECUTE на
`catalog_set_sale_prices` в С2; `audit_log` — справочници: триене и импорт,
Разлики: статус, триене, преместване, замени; правилата в Разлики 1:1 с
`sdCan*`; офисът подава за обхвата си, обектът — за своя; файловете в
`bulletin-files` — отделна точка; 3д по таблица след 2 работни дни без anon
записи, трите на Разлики заедно; MAINTAIN — една миграция + default
privileges за postgres, supabase_admin остава (граница).

Етап М — сесия maintain-revoke, `maintain-revoke-schema.sql`: 83-те обекта
са изброени поименно вместо `do`-цикъл, за да е rollback-ът огледален и
проверим с тест (`tests/maintain-revoke-schema.test.js`).

## Какво не е проверено

- `edge_logs` покрива 48 ч; честотата по-назад е от колоните с дата
  (`created_at` / `updated_at`), не от лог. Промените на ограниченията и
  на темплейтите нямат дата на редакция.
- Ролите в Разлики (1.2) са от подагент по кода; на ръка са сверени три
  функции. Не са пускани тестове и няма проверка на живо.
- Таймаутът на service_role при импорт на 500 реда в `product_catalog` —
  не е мерен.
- Дали `has_table_privilege(…,'MAINTAIN')` при изгледи (v/m) означава нещо
  практически — в броя 83 влизат и изгледи; при миграцията се гледа relkind.
- Причината за 13.7 хил. GET / ден на `differences_reports` — предположение.
