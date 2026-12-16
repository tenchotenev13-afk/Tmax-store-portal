# Опис: `client_orders` и `transport_orders` — етап 0 (16.12.2026)

Сесия: klienti-opis · база: `origin/main` 5c39a74 · само опис, нищо не е
променено в кода и в базата. Планът е `claude/klienti-zashtita-plan.md` (в
Проекта на чата; одит област 2, Д1).

## 0. Състоянието в базата (прочетено на 16.12.2026, execute_sql, само SELECT)

| | `client_orders` | `transport_orders` |
|---|---|---|
| редове | 4856 | 3471 |
| RLS | включен | включен |
| политики | `anon_all_orders` (ALL, anon, using true) · `mirror_reader_select` | `anon_all_transport` (ALL, anon, using true) · `mirror_reader_select` |
| права anon / authenticated | SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER | същото |
| mirror_reader | SELECT | SELECT |
| тригери | `trg_assign_client_order_num` (INSERT → `in_num` по обект) | няма |
| външни ключове към нея | `transport_orders.client_order_id` → ON DELETE SET NULL; `kasa_storno.client_order_id` → ON DELETE SET NULL | няма |

Без FK (само uuid в колона): `client_orders.transport_id`,
`loading_list_items.client_order_id`, `transfer_cargo.client_order_ids` (масив).
Изтрита клиентска заявка оставя там висящо id. Кодът го приема като „непроверена
заявка“ (`llCoAutoSent`, `tfCoAutoSent`), не като грешка.

Ролите на активните потребители (броят):

| роля | бр. | обект | `assigned_stores` | `assignedStores()` в портала |
|---|---|---|---|---|
| admin | 9 + 1 регионален | ЦО | 9 без, 1 със | без списък → `null` = **всичко**; със списък → списъкът |
| accounting | 14 + 5 регионални | ЦО | 5 без, 14 със | същото като admin (`isGlobal()`) |
| logistics | 2 | логистичните складове | **без** | `null` = **всичко** |
| supply | 15 | ЦО | — | `[ЦО]` |
| manager / sklad / kasa / info / user / marketing / controlling | 19 / 18 / 5 / 2 / 7 / 9 / 1 | обект или ЦО | — | `[собствения обект]` |

`isGlobal()` = admin, accounting, logistics (`shared.js:193`).
`assignedStores()` (`shared.js:808`) дава `[store_name]` за всеки неглобален
потребител. За глобалния дава `assigned_stores`, а ако списъкът е празен — `null` (без
филтър). „Регионален“ (`is_regional`) не участва в `assignedStores()`. Ползват го
само „Днес“ и Преоценка (`roleRegionalScope`, `shared.js:2160`), и то само за
accounting. Регионалният accounting обаче има `assigned_stores`, затова в
Транспорт и Клиентски вижда тези обекти.

Не открих ограничение по роля за самите табове Транспорт и Клиентски заявки
(няма го в `tests/role-tabs-matrix.test.js`). Всяка роля ги отваря, а данните се
режат само по обекта (т.2).

## 1. Всички обръщения от портала (JS, без тестовете)

Колона „кой“: каква роля стига до реда в днешния код. **S** = всеки неглобален
(обект / ЦО), **G** = глобален (admin / accounting / logistics), **A** = admin +
accounting.

### 1а. Пряко към PostgREST

| # | файл:ред | функция | оп. | колони | филтри | кой | бележка |
|---|---|---|---|---|---|---|---|
| T1 | transport.js:53 | `loadTransport` | чете | `*` | `storeQ()` по store_name; `order=created_at.desc,id.desc`; sbGetAll (страници по 1000) | всички | таб Транспорт; G без списък → цялата верига |
| T2 | transport.js:320 | `checkTransportConflict` | чете | `*` | store_name = избрания обект, денят на доставката (`or=delivery…/date…`) | всички, които подават | обектът е от формата: за S — заключен; за G — падащо меню с всички обекти (`openTransportModal`, transport.js:355) |
| T3 | transport.js:438 | `doSubmitTransport` | вмъква | store_name, date, hour, bon, customer_name, phone, address, product, color, sap, qty, unit, items, agent, notes, delivery, status='pending' | — | всички | store_name от формата (виж T2) |
| T4 | client-orders.js:93 | `createLinkedTransport` | вмъква | като T3 + id (клиентско uuid4), client_order_id, client_order_num, awaiting_stock | — | който вижда клиентската заявка | вика се от `submitPaidTransport` (:195, бутон 🚚 в реда) и от `submitClientOrder` (:1696, при платен транспорт); store_name = на клиентската |
| T5 | client-orders.js:141 | `syncLinkedTransport` | променя | awaiting_stock; при refused и status | `id=eq.transport_id` | виж викащите | викат го `setClientStatus` (:1418), `setStatus`/`revertStatus` (shared.js:1725, :1754), `llCoAutoSent` (loading.js:3524), `tfCoAutoSent` (transfers.js:2922) |
| T6 | client-orders.js:1432 | `deleteClientOrder` | трие | — | `id=eq.transport_id` | A (бутон ✕) | каскада, т.4 |
| T7 | calendar.js:60 | `loadCalendar` | чете | `*` | седмицата по delivery (без delivery — по date), status≠refused, `storeQ()` | всички | |
| T8 | history.js:101 | `runHistorySearch` | чете | `*` | date в периода; обект от падащото меню ИЛИ `storeQ()` | admin, accounting (`roleCanSeeHistory`) | менюто се пълни от stores с `storeQ('name')` |
| T9 | notifications.js:728 | `checkNewOrders` | чете | `id` | `storeQ()` (за 1 обект — `store_name=eq`) | всички | анкета на всеки цикъл; само id за звънеца |
| T10 | report.js:2021 | `collectCrossModuleWeeklySummary` | чете | id, store_name, from_store, customer_name, delivery, status, awaiting_stock | status извън done / refused / postponed; **без филтър по обект в заявката**, после `inScope()` в JS | „Днес“ (admin, controlling, регионален accounting) + бутона „Тест до мен“ (admin, accounting) | браузърът тегли всички отворени по веригата |
| T11 | transfers.js:623 | `tfLoadLinkOptions` | чете | id, date, customer_name, address | store_name = from_store на формата, limit 300 | който създава трансфер | автодовършване |
| C-PATCH (общи) | shared.js:1723, :1753, :1891 | `setStatus` / `revertStatus` / `submitCorrection` | променя | status / status / date, hour, customer_name, phone, product…, items, bon, agent, delivery, address, notes | `id=eq` | виж т.1б | таблицата идва като аргумент — същият код е и за `client_orders` |

| # | файл:ред | функция | оп. | колони | филтри | кой | бележка |
|---|---|---|---|---|---|---|---|
| C1 | client-orders.js:1149 | `loadClientOrders` | чете | `*` | S / G със списък: `or=(store_name.eq.X,fulfiller.eq.X)` за всеки обект; G без списък — без филтър; sbGetAll | всички | таб Клиентски |
| C2 | client-orders.js:1667 | `submitClientOrder` | вмъква (return=representation) | id, store_name (= from_store или своя), date, hour, bon, customer_name, phone, product…, items, from_store, fulfiller, agent, delivery, delivery_reason, status='pending', note, paid_transport, group_id | — | всички | връща `in_num` от тригера; за S from_store е заключен (:1516), за G — меню |
| C3 | client-orders.js:118 | `createLinkedTransport` | променя | paid_transport, transport_id | `id=eq` | като T4 | |
| C4 | client-orders.js:331 | `coLinkCandidates` | променя | group_id | `id=in.(…)` — заявките на същия телефон от заредения списък | който вижда заявката | панел „заявките на клиента“ |
| C5 | client-orders.js:354 | `coAddAnotherForCustomer` | променя | group_id | `id=eq` | който вижда заявката | |
| C6 | client-orders.js:521 | `submitCoProcessed` | променя | status='processed', co_eta, co_note, co_processed_at, co_processed_by | `id=eq` | само ЦО (`isCentralOfficeUser`) и само fulfiller = ЦО (проверка в `openCoProcessedModal`, :442) | |
| C7 | client-orders.js:564 | `submitCoComment` | променя | co_note | `id=eq` | ЦО, fulfiller = ЦО (проверка в `openCoCommentModal`) | проверката е при отваряне, не при запис |
| C8 | client-orders.js:581 | `markClientNotified` | променя | client_notified_at, client_notified_by | `id=eq` | заявителят (бутон при arrived) | |
| C9 | client-orders.js:1416 | `setClientStatus` | променя | status | `id=eq` | бутоните в реда (т.2) | + T5 |
| C10 | client-orders.js:1438 | `deleteClientOrder` | трие | — | `id=eq` | A | т.4 |
| C11 | calendar.js:61 | `loadCalendar` | чете | `*` | delivery в седмицата, status≠refused, `storeQ()` **по store_name** (не fulfiller) | всички | изпълнителят не вижда чуждите заявки, които изпълнява |
| C12 | history.js:108 | `runHistorySearch` | чете | `*` | date в периода; обект или `storeQ()` по store_name | admin, accounting | |
| C13 | kasa.js:2384 | `stornoCoLoad` | чете | id, in_num, customer_name, phone, product, items, status, date, created_at | store_name = обекта на сторното, последните 120 дни | който пише сторно | изборът; при запис kasa-api проверява наново (т.5) |
| C14 | loading.js:3250 | `llLoadClientOrders` | чете | id, in_num, store_name, customer_name, status, created_at, delivery, product, sap, qty, unit, items | fulfiller = склада, status извън sent / arrived / done / refused | `llCanEdit`: logistics / потребител на склад / admin | |
| C15 | loading.js:3498 | `llCoReadLinked` | чете | id, in_num, status, fulfiller, paid_transport, transport_id | `id=in.(…)` от редовете на листа | като C14 | |
| C16 | loading.js:3520 | `llCoAutoSent` | променя | status='sent' | `id=eq`, само ако fulfiller = склада на листа и status ∈ pending / processed / approved | изпращане на товарен лист | + T5; вика се от :3600 и :5276 |
| C17 | minusi.js:665 | `mnLoadCo` | чете | id, in_num, store_name, date, status, sap, items | store_name ∈ обектите от показаните минуси, date ± 7 дни | Минуси (обект в `minus_stores`, контролинг) | |
| C18 | minusi.js:894 | `mnOpenCo` | чете | `*` | `id=eq` | като C17 | без проверка на обекта |
| C19 | notifications.js:726 | `checkNewOrders` | чете | id | fulfiller ∈ моите изпълнителски имена, store_name ∉ тях | който има изпълнителска роля (т.2) | |
| C20 | notifications.js:784 | `coAnnounceNewForMe` | чете | `*` | `id=in.(новите)` | като C19 | |
| C21 | report.js:2020 | `collectCrossModuleWeeklySummary` | чете | id, in_num, store_name, customer_name, fulfiller, delivery, status, co_eta, created_at, date | status извън done / refused / postponed; **без обект**, `inScope()` в JS | като T10 | |
| C22 | report.js:4073 | `collectWarehouseReportData` | чете | id, in_num, store_name, customer_name, fulfiller, delivery, status, co_eta, created_at, date, awaiting_stock | status=pending, fulfiller = склада | „Тест до мен“ за склада (`sendWarehouseReportTest`, :4187) | |
| C23 | transfers.js:621 | `tfLoadLinkOptions` | чете | id, in_num, customer_name, status, product, sap, qty, unit, items | store_name ИЛИ fulfiller = from_store; status извън done / refused; limit 300 | който създава трансфер | |
| C24 | transfers.js:1221 | `tfQueueCoNums` | чете | id, in_num | `id=in.(…)` | който вижда трансфера | |
| C25 | transfers.js:1255 | `printTransfer` | чете | id, in_num | `id=in.(…)` | като C24 | |
| C26 | transfers.js:2081 | `tfSearchCargo` | чете | id, in_num | `in_num ilike *q*`, limit 200, **без обект** | всеки в Трансфери | номера на която и да е заявка |
| C27 | transfers.js:2896 | `tfCoAutoSent` | чете | id, in_num, status, fulfiller, paid_transport, transport_id | `id=in.(…)` | „Тръгна“ (създалият обект или admin, `tfCanDepart`) и „Предаден на куриер“ (`submitEvent`) | |
| C28 | transfers.js:2913 | `tfCoAutoSent` | променя | status='sent' | `id=eq`, ако fulfiller = изпращача на товара и status ∈ pending / processed / approved | като C27 | + T5 |

Извън портала: `tools/regression/fetch.js:10–12` тегли двете таблици за 30 дни
с публичния ключ (инструмент на машината, само GET).

### 1б. Непреките пътища (`shared.js`)

| функция | ред | таблица | какво пише | откъде се вика |
|---|---|---|---|---|
| `actionBtns(id, table, …)` | 1634 | двете | бутоните Статус / ↩ Върни / ✏️ Корекция / 🖨 | transport.js:172 (само за транспорт); клиентският ред си строи бутоните сам (client-orders.js:1295–1308) |
| `openStatus` → `setStatus` | 1700, 1719 | двете | `status` | бутоните „Статус“; модалът `status-modal` (index.html:807–813). За клиентска + done минава през `coConfirmGroupDone`; после `syncLinkedTransport` |
| `revertStatus` | 1738 | двете | клиентска: done→arrived→sent→pending, processed→pending (+ co_eta, co_note = null); транспорт: → pending | ↩ Върни |
| `openCorrection` → `submitCorrection` | 1761, 1825 | двете | клиентска: + delivery_reason, from_store, **store_name = from_store**, fulfiller, note; транспорт: + address, notes (delivery е задължително) | ✏️ Корекция, `status-correct-btn` (index.html:816) |
| `canCorrectRecord(rec, table)` | 1625 | двете | — | клиентска: admin, accounting или store_name = своя; транспорт: `isGlobal()` или store_name = своя |
| `loadAll()` | 1907 | двете | вика `loadTransport` + `loadClientOrders` | след всеки запис от горните |

`loadPrint` (client-orders.js:1704) и `loadTransportPrint` (transport.js:453) не
четат от базата — вземат реда от заредения масив.

## 2. Обхватът днес — кой какво вижда (факти от кода)

**Транспорт** (T1, T7, T9): филтърът е само `store_name ∈ assignedStores()`.
- обект / ЦО (S): само `store_name` = своя;
- admin / accounting със списък: обектите от списъка;
- admin / accounting без списък, logistics (складовете): цялата верига;
- `from_store` не участва (в send-scheduled-report:681 пише, че колоната е празна
  във всички редове).

**Клиентски заявки** (C1): `store_name ∈ обхвата ИЛИ fulfiller ∈ обхвата`, със
същия `assignedStores()`. Последици:
- магазинът вижда своите и тези, които изпълнява за други;
- ЦО (supply, marketing, user, controlling в ЦО) вижда заявките с fulfiller или
  store_name = „Централен офис“;
- складовете (logistics, без списък) виждат всичко. Изпълнителската им роля идва
  от `isLogisticsWarehouseUser()` (името на обекта, stock-differences.js:293);
- регионален accounting / admin: обектите от `assigned_stores`.

**Кой е изпълнител** (`coMyFulfillerNames`, client-orders.js:1020) — звънец,
бадж, банер:
- ЦО: само `role='supply'` и `users.co_fulfiller ≠ false` (Отдел внос е `false`) → `[ЦО]`;
- склад: `[своя склад]`;
- неглобален: `[своя обект]`;
- глобален: `[]`.

`coIsMineToFulfill` (:1044) изключва заявките, които обектът е пуснал сам.

**Бутоните в реда** (`renderClientOrders`, client-orders.js:1193; бутоните :1257–1323):
- `isAdmin` = admin, accounting;
- `isWhFulfiller` = не е admin, fulfiller = своя склад, store_name ≠ своя → Статус;
- `isRequester` = не е isWhFulfiller и (admin/accounting, или без fulfiller, или
  store_name = своя, или `isGlobal()`). Получава 📦 Пристигнала, 📞 Уведомен,
  ✅ Изпълнена, Статус, ↩ Върни;
- `isFulfiller` = fulfiller = своя и не е заявител → 📤 Изпратена / ✕ Откажи;
- `isCoJob` = fulfiller = ЦО и потребителят е от ЦО (всяка роля) → Обработена
  (C6), 💬 Коментар (C7), 📤 / ✕;
- ✏️ Корекция → `canCorrectRecord`;
- ✕ Изтрий → само isAdmin.

Тези проверки са само в интерфейса. С публичния ключ всяка от операциите в т.1
минава за всеки ред.

**Другите модули:**
- Календар (C11, T7) — само store_name, без fulfiller;
- История — store_name;
- Товарни листи (C14–C16) — fulfiller = склада;
- Минуси — store_name на показаните обекти;
- Трансфери (C23) — store_name или fulfiller = from_store; C26 търси номер във
  всички обекти;
- „Днес“ / седмичният (C21, T10) — тегли цялата верига, реже в JS по
  `roleRegionalScope` / `scope`.

## 3. Триене

- **Клиентска** — само `deleteClientOrder` (client-orders.js:1427). Бутон ✕ в
  реда само за admin и accounting (`isAdmin`, :1322). `confirm()`.
- **Каскада:** ако има `transport_id`, първо `sbDelete('transport_orders', id=eq.transport_id)`
  (паднало → само console.error, продължава), после клиентската. Брой 0 →
  „Нямаше какво да се изтрие“.
- В базата FK `transport_orders.client_order_id` е ON DELETE SET NULL. Ако
  транспортът не се изтрие, остава сирак с празна връзка. `kasa_storno.client_order_id`
  също става NULL; `client_order_num` остава.
- **Транспортна заявка** — самостоятелно триене в портала няма (няма бутон и
  няма `sbDelete` освен каскадата).
- Едж функциите не трият (т.5).
- `tests/delete-tables-whitelist.test.js` държи двете таблици в `DELETE_ALLOWED`.

## 4. Едж функциите

Всички четат със **service ключа** (`SUPABASE_SERVICE_ROLE_KEY`) — проверено в
изходния код в репото. Никоя не пише и не трие в двете таблици.

| функция | файл:ред | таблица | колони | филтри |
|---|---|---|---|---|
| bulletin-notify | index.ts:3206 | client_orders | `SOI_CO_COLS` = id, in_num, store_name, fulfiller, customer_name, delivery, status, co_eta, product, items, date | status извън done / refused, страници по 1000 |
| bulletin-notify | index.ts:3357 | transport_orders | `SOI_TR_COLS` = id, store_name, customer_name, bon, client_order_num, product, delivery, status, awaiting_stock | status извън done / refused / postponed / arrived |
| send-scheduled-report | index.ts:3147–3148 | двете | същите като C21 / T10 (огледало на report.js) | като в report.js |
| send-scheduled-report | index.ts:5140 | client_orders | като C22 | pending, fulfiller = склада |
| send-scheduled-report | index.ts:5353 | client_orders | id, in_num, store_name, customer_name, fulfiller, delivery, status, co_eta, co_note, co_processed_by, created_at, date, items, product, sap, qty, unit | pending / processed, fulfiller ilike „Централен офис“ |
| send-oborot-report | index.ts:198 | client_orders | store_name, status, delivery | без филтър (цялата таблица) |
| kasa-api | handler.ts:913 | client_orders | id, store_name, in_num | `id=eq`, `scopedQuery([обекта на сторното])`; отказ, ако store_name ≠ обекта (сесия + service ключ, repo.ts:65) |

`kasa-api` и `grafik-api` са образецът за бъдещата функция: подписан пропуск
`currentSession`, обхватът се смята на сървъра (`resolveScope`).

## 5. Тестовете

- 255 файла в `tests/` споменават двете таблици.
- **186** само ги изреждат като празни fixtures (`client_orders: []`) в данните,
  които получава fake `fetch`-ът на harness-а. При етап 1 те не се пипат,
  докато пътят остава PostgREST за друг модул; ако заявките минат през едж
  функция — трябва да се добави отговор за нея в harness-а (както за
  `kasa-api`, `notify-admin`, `razliki-api`).
- **69** ползват реални редове:
  - 48 от тях проверяват записаните заявки (метод / URL / тяло през
    `calls` или `method === 'PATCH'`);
  - само 4 подменят направо `sbGet` / `sbPatch` / … с функция;
  - 11 зареждат или сверяват едж функцията (`send-scheduled-report` /
    `bulletin-notify`) — те не зависят от това как браузърът чете.
- Механизмът е един: `w.fetch` в `harness.js:887` раздава редове по името на
  таблицата от URL-а (`tableOf`, :100). Mock на `sbGet` поотделно почти няма.
- Най-плътните: `limit1000-co-transport` (30), `paid-transport` (25),
  `loading-client-orders` (25), `delivery-default` (19), `tf-co-auto-sent` (19),
  `co-overdue-report` (18), `client-groups` и `co-processed` (14),
  `co-new-for-fulfiller` (12), `transport-delivery-required` (12),
  `calendar-delivery-day` (11), `order-numbering` (10).
- Едж: `supabase/functions/kasa-api/handler.test.ts` има fixture `client_orders` (:59).

## 6. Обобщение

**Места общо:**
- пряко: 11 за транспорта (T1–T11) и 28 за клиентските (C1–C28);
- общи: 4 общи функции в shared.js за двете таблици (setStatus, revertStatus,
  submitCorrection, плюс canCorrectRecord за правата);
- едж функции: 7 четения в 4 функции;
- файлове: 12 JS (shared, transport, client-orders, calendar, history, kasa,
  loading, minusi, notifications, report, transfers + tools/regression).
- Записи: 3 вмъквания (T3, T4, C2), около 15 вида промени, 2 трития (каскадата).

**Най-сложни:**
1. Обхватът на `loadClientOrders` (store_name ИЛИ fulfiller) заедно с правата по
   бутони (заявител / изпълнител / ЦО / склад / admin). Днес правилата са само в
   интерфейса и функцията ще трябва да ги повтори.
2. Веригите клиентска → транспортна:
   - `createLinkedTransport` (2 записа, не в транзакция);
   - `syncLinkedTransport` от 5 места;
   - каскадното триене.
3. Автоматичното „Изпратена“ от Товарни листи и Трансфери (C15–C16, C27–C28):
   друг модул пише статус по чужди заявки с проверка по fulfiller.
4. Корекцията (`submitCorrection`) мести store_name, тоест сменя обхвата на реда.
5. Цялата верига се тегли в браузъра: „Днес“, „Тест до мен“, C26, складовете и
   admin без списък.

**Предложена разбивка на етап 1 (без код):**
- 1а. Транспорт — четене: T1, T2, T7, T9, T10, T11 през функцията; обхватът =
  `assignedStores()`. Най-малко правила, добра проба за шаблона.
- 1б. Транспорт — записи: T3 (нов), общите status / revert / correction за
  транспорт; T4 / T5 остават за 1г, защото са от клиентската верига.
- 1в. Клиентски — четене: C1 (store_name ИЛИ fulfiller), C11–C13, C17–C27 по
  отделните им филтри; дочитанията по id (C15, C18, C20, C24, C25, C27) — с
  проверка на обхвата.
- 1г. Клиентски — записи и веригите: C2 + T4 + C3 (една операция на сървъра),
  статусите с T5, ЦО (C6, C7), групите (C4, C5), уведомен (C8), корекцията,
  автоматичното „Изпратена“ (C16, C28), триенето с каскадата (C10 + T6).
- 1д. Затваряне: отнемане на anon (политика и права), огледалото остава с
  `mirror_reader`; `DELETE_ALLOWED`; тестовете по т.5.
- Отделно и по-късно: „Днес“ / седмичният и `send-oborot-report` (вече са със
  service ключ на сървъра, но браузърният път в report.js тегли цялата верига).

## Какво не е проверено

- Едж функциите са четени от репото. Не съм ги сверявал с живите версии
  (`get_edge_function`).
- Правата по бутони (т.2) са от четене на кода. Не са минати на живо с
  различни роли.
- Броят тестове е от `grep` (подреждане по низ), не от изпълнение.
- `tools/regression/fetch.js` не е в обхвата на портала, но тегли с публичния
  ключ. Ще спре да вижда двете таблици при етап 1д.
