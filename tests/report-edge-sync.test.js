/* Синхронът между report.js и ДВЕТЕ едж функции, които носят копие от нея:
   send-scheduled-report (общият дневен/седмичен отчет) и send-routed-report
   (личният седмичен отчет по задачи).

   Едж функцията носи ДУБЛИКАТ на репорт логиката от report.js — това е
   съзнателен избор (Deno не може да import-не браузърен файл), но е и
   най-тихият дефект в проекта: репото няма CI стъпка за едж функциите,
   деплойът е ръчен, и разминаване се вижда чак когато писмото излезе
   различно от това, което показва порталът.

   Реални разминавания, хващани досега само на ръка:
     · v5 нямаше buildWrongReceiptRowHtml — редът за сторната по грешен
       прием го имаше в таб „Днес" и в ръчното изпращане, но НЕ и в
       автоматичния седмичен имейл;
     · затварящата кавичка в „задача „всеки ден…" — ASCII в клиента,
       U+201C в едж копието. Виж ACCEPTED_DRIFT по-долу.

   Какво заковава тестът:
     1. трийсетте споделени функции ги има и в двата файла;
     2. КОДЪТ им е идентичен (коментарите нарочно може да се различават —
        едж файлът ги съкращава), с изключение на изрично приетите
        разминавания, които пък трябва РЕАЛНО да съществуват;
     3. нито една функция, извикана в едж файла, не липсва в него —
        точно това чупи деплоя, ако помощник бъде копиран само в report.js;
     4. функциите, които СЪЗНАТЕЛНО живеят само на едното място, са
        изброени поименно, за да не се чуди никой дали е пропуск;
     5. същите четири неща и за send-routed-report — секции 7–9.

   Двете едж функции носят различни СРЕЗОВЕ от report.js и това е нарочно:
   общият отчет не знае нищо за маршрутизацията по report_groups, а личният
   не строи решетката и класациите. Затова списъците са два, а не един общ —
   общ списък би значел, че всяка функция трябва да е и в двата файла.

   Какво тестът НЕ прави: не кара репото да съвпадне с живото. Живата
   версия изостава между деплоите — това е нормално. Поправя се копието,
   в посока към оригинала, при следващия деплой по същина.

   Пускане:  node tests/report-edge-sync.test.js .
*/
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { ok, section, report } = H;

const ROOT = process.argv[2] || path.join(__dirname, '..');
const CLIENT = path.join(ROOT, 'report.js');
const EDGE = path.join(ROOT, 'supabase/functions/send-scheduled-report/index.ts');
const ROUTED = path.join(ROOT, 'supabase/functions/send-routed-report/index.ts');
const SHARED = path.join(ROOT, 'shared.js');
const BULLETIN = path.join(ROOT, 'bulletin.js');
const KASA = path.join(ROOT, 'kasa.js');
const STOCKDIFF = path.join(ROOT, 'stock-differences.js');
const MINUSI = path.join(ROOT, 'minusi.js');

/* ── Списъкът е ИЗРИЧЕН, не сканиран ──
   Ако беше сканиран, изтриването на функция от двата файла щеше да мине
   мълчаливо. Така добавянето на нова споделена функция изисква съзнателен
   ред тук — същият принцип като TESTS в run-all.js. */
const SHARED_FNS = [
  /* събиране на данни */
  'collectDailyReportData', 'collectWeeklyReportData',
  'collectCrossModuleWeeklySummary', 'reportGetAll', 'reportPartialHtml',
  'collectDailyKasaSection', 'reportKasaThreshold',
  /* „Палети за прибиране" (v33) — колектор, рендер, тема и получатели */
  'collectPalletsReportData', 'reportPalletsHtml', 'reportPalletsSubject',
  'reportPalletsRecipients',
  /* „Логистичен склад — необработени заявки" (v36) + общото „чака N дни" */
  'collectWarehouseReportData', 'reportWarehouseHtml', 'reportWarehouseSubject',
  'reportWarehouseRecipients', 'reportWaitDays',
  /* Разлики, етап 6в-3 (v71, 19.11.2026): чий е ходът (огледало на
     stock-differences.js) — колоната „чака ЦО / регионалния“ и секцията
     „Разлики — чакат склада“ в неделния складов отчет. */
  'reportDiffIsRouted', 'reportDiffCOTurn', 'reportWhDiffKind', 'reportWhDiffSummary',
  'reportWarehouseDiffHtml', 'collectWarehouseDiffs',
  /* прозорци и избор на седмица */
  'reportMondayOfWeek', 'reportTargetWeekMonday', 'reportWeekOfMonday',
  'reportPickWeeklyBulletin',
  'reportItemMatchesComp', 'reportRecurringWeekDates', 'reportCrossWindow',
  /* Отлагане с точна дата (postponed_to): денят на явяването, пренесено ли е
     другаде и явяванията, пренесени В прозореца. Разминае ли се копието,
     писмото брои деня, на който задачата вече не се очаква. */
  'reportDM', 'reportCompMovedOff', 'reportCarriedItems',
  'reportIsLate', 'reportLateDays',
  'reportDailyTargetDate', 'reportWeekdayIdx',
  /* обобщение */
  'reportBuildSummary', 'reportSaveSnapshot', 'reportFetchSnapshot',
  'reportRankingIsMeaningful',
  /* HTML */
  'reportEmailShell', 'reportTrendHtml', 'reportDotColor', 'reportPctColor',
  'reportStatCell', 'reportStoreRow', 'reportTopBottomTable',
  'reportNoDueNoticeHtml', 'reportPostponedSectionHtml', 'reportWeekRangeLabel',
  /* списъкът „в срок" — многоседмичните преди срока си (25.09.2026) */
  'reportSpanDueWeekLabel', 'reportSpanPendingHtml',
  'reportScopeNoticeHtml', 'reportKasaSectionHtml',
  'reportDayMonth', 'reportDailySubject', 'reportWeeklySubject',
  /* решетка „обект × задача" и двата ѝ среза */
  'reportGridLegendHtml', 'reportGridCellHtml', 'reportStoreLinkHtml',
  'reportGridHtml', 'reportByTaskHtml', 'reportAttachmentsHtml',
  'reportCommentsByStoreHtml',
  'reportCommentsCountHtml',
  'crossMetricCard', 'crossModuleRow', 'reportReturnsListHtml',
  'reportLateSectionHtml', 'reportStornoShortHtml',
  /* „Сторна по клиентска поръчка и рекламация" (v79, 03.12.2026, Р3). */
  'reportStornoTaggedHtml',
  /* „Необработени разлики над N дни" (v41) — моментната снимка в седмичния
     отчет. Разминае ли се копието, писмото от крона брои друго от портала. */
  'reportDiffStaleHtml',
  /* 🕒 „Трансфери — застояли над N дни" (v46) — правилото е едно и за
     портала (transfers.js го вика от report.js). Разминае ли се копието,
     писмото брои застояли по друго правило от екрана. */
  'reportTransferAge', 'reportTransferUnits', 'reportTransferOpenStates', 'reportTransferStale',
  'reportTransferStaleDays', 'reportTransfersStaleHtml',
  /* 📦 „Товарни листи — стока без документ" (v80, 03.12.2026) — правило,
     групиране, брой по вид и секцията. Разминае ли се копието, писмото от
     крона брои друго от „Тест до мен". REPORT_LL_KINDS (етикетите) се
     сверява отделно в weekly-ll-no-doc.test.js. */
  'reportLlRowNoDoc', 'reportLlNoDoc', 'reportLlKindsText', 'reportLlNoDocHtml',
  'reportChecklistCellValue', 'reportChecklistSectionHtml',
  /* Чек лист, етап 3Б (v57): поредни седмици с „не" и становищата за
     предходната седмица. Разминае ли се копието, писмото брои поредиците по
     друго правило от портала (checklistNoStreak в checklist.js). */
  'reportChecklistIsoWeekMonday', 'reportChecklistIsoWeekOf', 'reportChecklistPrevIsoWeek',
  'reportChecklistNoStreak', 'reportChecklistStreakLabel', 'reportChecklistResponsesHtml',
  'reportNotApplicableSectionHtml',
  /* „Минуси — повтарящи се артикули" (v61, 28.10.2026): правилото, колекторът,
     писмото и получателите. Разминае ли се копието, „Тест до мен" показва
     друго от това, което кронът праща. */
  'reportMinusMultiPosInt', 'reportMinusMultiAddDays', 'reportMinusMultiRefSunday',
  'reportMinusMultiDM', 'reportMinusMultiGroup', 'collectMinusMultiReportData',
  'reportMinusMultiSubject', 'reportMinusMultiHtml', 'reportMinusMultiRecipients',
  /* Обхват по получател (v62, 29.10.2026). */
  'reportMinusMultiScopeOf', 'reportMinusMultiPlan', 'reportMinusMultiForStores', 'reportMinusMultiShouldSend',
  /* „Минуси за седмицата" по обект (v63, 30.10.2026). */
  'reportMinusMultiPct', 'reportMinusMultiWeekTotal', 'reportMinusMultiWeek', 'reportMinusMultiWeekHtml',
  /* „Общи проблеми в няколко обекта" (v64, 30.10.2026) — само без обхват. */
  'reportMinusMultiCommon', 'reportMinusMultiCommonHtml',
  /* клиентските поръчки — отделна секция (11.11.2026) */
  'reportMinusMultiCoIds', 'reportMinusMultiIsCo', 'reportMinusMultiCoGroup', 'reportMinusMultiCoHtml',
  /* „Минуси с отворена разлика" (v72, 19.11.2026, minusi-open-diff-weekly). */
  'reportMinusOdTurn', 'reportMinusOdStatus', 'reportMinusOdComments', 'reportMinusOdGroup', 'reportMinusOdHtml', 'collectMinusOdData',
  /* „Ценови разлики" и писмата до обектите (v74, 23.11.2026, minusi-weekly-prices-stores). */
  'reportMinusPriceSum', 'reportMinusPriceAdd', 'reportMinusPriceGroup', 'reportMinusPriceForStores', 'reportMinusPriceHtml', 'collectMinusPriceData',
  'reportMinusStorePlan', 'reportMinusStoreJobs', 'reportMinusStoreSubject', 'reportMinusStoreHtml',
  /* Кой получава дневния / седмичния (v68, 12.11.2026) — ЕДИН избор за крона,
     recipients_only и „Изпрати сега“. Разминае ли се копието, порталът ще
     показва едни получатели, а кронът ще праща на други. */
  'reportDailyWeeklyRecipients',
  'reportTransitListHtml', 'reportWarehousePendingHtml',
  'buildWrongReceiptRowHtml', 'reportCrossWindowLabel',
  'buildCrossModuleSectionHtml', 'buildDailyReportHtml', 'buildWeeklyReportHtml'
];

/* Помощници, копирани в едж файла от shared.js / bulletin.js, защото Deno
   няма достъп до тях. Носят TS анотации, затова се сравняват след махането
   им, не байт по байт. */
const COPIED_HELPERS = [
  /* Съдържание на постоянна задача по седмици (recurring_task_versions,
     24.09.2026). Разминае ли се копието, писмото носи заглавието или дните
     на ДРУГА седмица. */
  { fn: 'recurringVersionForWeek', from: SHARED },
  { fn: 'recurringApplyVersion', from: SHARED },
  { fn: 'recurringApplyVersions', from: SHARED },
  { fn: 'esc', from: SHARED },
  /* Работни дни (18.10.2026): реализацията е workdaysBetween() в shared.js —
     ЕДНО копие за клиента (lateBadge, calcElapsed, отчетите). report.js
     пази само обвивка reportWorkdaysBetween → workdaysBetween, а едж
     функцията носи цялото тяло под старото име. Сравнява се тялото от
     shared.js с копието; `orig` е името в оригинала. Разминае ли се —
     модулът и писмото пак броят различни дни. */
  { fn: 'reportWorkdaysBetween', from: SHARED, orig: 'workdaysBetween' },
  /* Колоната „чака обекта" в „Необработени разлики над N дни" (14.10.2026) —
     огледало на SQL stock_diff_store_done. Разминае ли се копието, писмото
     оценява обектите по друго правило от портала и от отметката. */
  { fn: 'diffLineWaitsStore', from: SHARED },
  /* „Минуси с отворена разлика" (v72, 19.11.2026): неприключен ред, ходът на
     обекта (А ∪ Б) и надписът на статуса — правилата на Разлики и на
     известието bulletin-notify v27. В report.js ги няма: там се викат
     оригиналите от stock-differences.js / bulletin.js. */
  { fn: 'sdIsClosed', from: STOCKDIFF },
  { fn: 'sdIsTaken', from: STOCKDIFF },
  { fn: 'sdIsCompleted', from: STOCKDIFF },
  { fn: 'sdRowAwaitsMark', from: STOCKDIFF },
  { fn: 'sdStoreMustAct', from: STOCKDIFF },
  { fn: 'sdStatusWords', from: STOCKDIFF },
  { fn: 'bulDiffLineWaitsStore', from: BULLETIN },
  { fn: 'bulDiffStoreWaiting', from: BULLETIN },
  /* „Ценови разлики" (v74, 23.11.2026): стойностите на офиса от таб Минуси
     (по количеството на 955). В report.js ги няма — там се викат оригиналите от minusi.js.
     Разминае ли се копието, писмото смята сумите по друго правило от таба. */
  { fn: 'mnRound', from: MINUSI }, { fn: 'mnFmtQty', from: MINUSI }, { fn: 'mnNormUom', from: MINUSI },
  { fn: 'mnCoKey', from: MINUSI }, { fn: 'mnRealOne', from: MINUSI }, { fn: 'mnValRow', from: MINUSI },
  { fn: 'mnValUomWarn', from: MINUSI }, { fn: 'mnFmtEur', from: MINUSI },
  { fn: 'mnRevIsCode', from: MINUSI }, { fn: 'mnRevRealCodes', from: MINUSI }, { fn: 'mnRevIsPreoc', from: MINUSI },
  /* fmtDate2 — вика го reportSpanPendingHtml; липсата му събори седмичния
     отчет на 04.10.2026 (ReferenceError). */
  { fn: 'fmtDate2', from: BULLETIN },
  { fn: 'toLocalISO', from: BULLETIN },
  { fn: 'taskDueDates', from: BULLETIN },
  { fn: 'taskIsDueOnDate', from: BULLETIN },
  { fn: 'recurringIsDueOnWeekday', from: BULLETIN },
  /* winActive() е ОБЩОТО решение „прозорец ли е" за постоянна и за еднократна
     задача (01.10.2026). Разминае ли се копието, писмото брои многодневна
     задача като N задължения, а екранът като едно — и обратно. */
  { fn: 'winActive', from: BULLETIN },
  /* Прозорец при ЕДНОКРАТНА задача (01.10.2026) — дневният и седмичният
     отчет я броят като ЕДНА единица през тези два предиката. Разминае ли се
     копието, писмото пак ще иска по една отметка на ден. */
  { fn: 'taskIsWindow', from: BULLETIN },
  { fn: 'taskWindowDates', from: BULLETIN },
  { fn: 'recurringIsWindow', from: BULLETIN },
  { fn: 'recurringWindowIdxs', from: BULLETIN },
  { fn: 'recurringWindowDeadlineIdx', from: BULLETIN },
  { fn: 'recurringWindowDatesForDate', from: BULLETIN },
  { fn: 'recurringReportDueOnWeekday', from: BULLETIN },
  { fn: 'recurringIsDueToday', from: BULLETIN },
  { fn: 'weekDays', from: BULLETIN },
  { fn: 'escAttr', from: SHARED },
  { fn: 'isReportableStore', from: SHARED },
  /* Предикатът за задача „Само за информация". Разминае ли се копието,
     notice влиза в знаменателя на автоматичния имейл, но не и в портала —
     тоест писмото казва едно, екранът друго, и никой не гледа кода. */
  { fn: 'taskIsNotice', from: SHARED },
  /* Изключване на постоянна задача за седмица (recurring_task_skips).
     Разминае ли се копието, изключеният обект остава в знаменателя на
     автоматичния имейл, докато порталът вече не го брои. */
  { fn: 'recurringIsSkipped', from: SHARED },
  { fn: 'recurringSkipStores', from: SHARED },
  /* Постоянна задача по седмици (recurring_task_periods). Разминае ли се
     копието, автоматичният имейл брои задача за седмица, в която тя не е
     важала — или пропуска такава, която е важала. */
  { fn: 'recurringValidForWeek', from: SHARED },
  { fn: 'recurringTasksForWeek', from: SHARED },
  /* Отлагане с точна дата (task_completions.postponed_to). Разминае ли се
     копието, отчетът мери задачата срещу първоначалния ѝ срок, докато
     порталът вече я очаква на новата дата. */
  { fn: 'taskDueDateFor', from: SHARED },
  { fn: 'taskIsMovedAway', from: SHARED },
  /* Многоседмична задача — срок в ПО-КЪСНА седмица (bulletin_tasks.spans_from,
     25.09.2026). Разминае ли се копието, писмото от крона брои задачата в
     седмица, в която порталът я показва само като „в срок" — или я пропуска
     в деня на срока ѝ. */
  { fn: 'taskSpansWeeks', from: SHARED },
  /* „В сила от" (starts_on, 27.09.2026) — многоседмичната може да влиза в сила
     по-късно от понеделника на седмицата си. */
  { fn: 'taskSpanStart', from: SHARED },
  { fn: 'taskInForce', from: SHARED },
  { fn: 'taskSpanDue', from: SHARED },
  { fn: 'taskCountsInWeek', from: SHARED },
  { fn: 'spanWeekSunday', from: SHARED },
  { fn: 'loadSpanningTasks', from: SHARED },
  { fn: 'mergeSpanningTasks', from: SHARED },
  /* „Сторна с по-малка нова сума" в седмичния отчет — СЪЩОТО правило като
     портала (12.11.2026). Разминае ли се копието, писмото брои капаро/ваучер,
     които История, банерът и Каса не броят (52 срещу 47 на 12.11). Списъкът
     с кодовете е отделна проверка (секция 4б) — той е променлива, не функция. */
  { fn: 'stornoIsExempt', from: KASA },
  { fn: 'stornoIndicator', from: KASA },
];

/* Съзнателни разминавания — изброени, за да не изглеждат като пропуск.
   ВНИМАНИЕ: списъкът значи „няма я в send-SCHEDULED-report", не „няма я
   никъде". От 01.09.2026 маршрутизацията живее и в send-routed-report —
   виж ROUTED_FNS. Двете, които са наистина само в браузъра, са отделно в
   BROWSER_ONLY отдолу. */
const CLIENT_ONLY = [
  'collectWeeklyRoutingData',    /* личните имейли се пращат само ръчно от портала */
  'reportRoutedTaskWindow',
  'resolveRecipientsForTask', 'buildRecipientMap', 'taskStoreBreakdown',
  'personalizedTaskCardHtml', 'personalizedSectionHtml',
  'sendWeeklyReportRouted', 'sendWeeklyReportTest',
  'sendMinusMultiReportTest', 'sendMinusMultiReportNow',  /* минуси: „Тест до мен" и „Изпрати сега" — само в портала */
  /* дневен / седмичен „Изпрати сега" през едж функцията (12.11.2026) */
  'reportEdgeCall', 'reportFetchRecipientsOnly', 'reportRecipientsLetters', 'reportSendNowResultToast',
  'reportSendNow', 'sendDailyReportNow', 'sendWeeklyReportNow'
];
const EDGE_ONLY = ['sbGet', 'sbGetOk', 'sbPost', 'sbPatch', 'loadRecurringVersions',
  /* входните четения и recipients_only (v68) — service ключ */
  'loadDailyWeeklyRecipients', 'loadPalletsPlan', 'loadWarehousePlan', 'loadCoOverdueTo', 'reportRecipientsOnly',
  /* снимката по обект от вечерния отчет (v88, 31.12.2026) — „Тест до мен“ в браузъра не бива да я пише */
  'reportTaskReadFails', 'reportStoreSnapshotRows', 'reportSaveStoreSnapshots'];  /* loadRecurringVersions: service ключ, не sbGet от shared.js */  /* SERVICE ROLE, не shared.js */

/* ── send-routed-report ─────────────────────────────────────────────────
   Личният седмичен отчет по задачи. Носи СРЕЗА на report.js около
   маршрутизацията: кой получава писмо, за кои задачи, и как изглежда
   картичката. Списъкът пак е ИЗРИЧЕН по същата причина. */
const ROUTED_FNS = [
  /* прозорец и избор на седмица — СЪЩИТЕ, които ползва общият отчет */
  'reportWeekdayIdx', 'reportMondayOfWeek', 'reportPrevWeekMonday',
  'reportWeekOfMonday', 'reportPickWeeklyBulletin', 'reportRecurringWeekDates',
  'reportItemMatchesComp',
  /* отлагане с точна дата — само двете, които маршрутизацията ползва:
     картичката е по ЗАДАЧА, не по явяване, тоест reportCarriedItems няма
     какво да строи тук. */
  'reportDM', 'reportCompMovedOff',
  /* обвивка и общи парчета HTML */
  'reportDayMonth', 'reportEmailShell', 'reportAttachmentsHtml',
  /* кой е в групата — users.notify_groups / is_regional (18.09.2026) */
  'reportNotifyGroupsOf', 'reportGroupMembers',
  /* самата маршрутизация */
  'reportRoutedTaskWindow', 'collectWeeklyRoutingData',
  'resolveRecipientsForTask', 'buildRecipientMap', 'taskStoreBreakdown',
  'personalizedTaskCardHtml', 'personalizedSectionHtml'
];

/* Помощници, копирани в send-routed-report от shared.js / bulletin.js. */
const ROUTED_COPIED = [
  /* Съдържание на постоянна задача по седмици (recurring_task_versions,
     24.09.2026). Разминае ли се копието, писмото носи заглавието или дните
     на ДРУГА седмица. */
  { fn: 'recurringVersionForWeek', from: SHARED },
  { fn: 'recurringApplyVersion', from: SHARED },
  { fn: 'recurringApplyVersions', from: SHARED },
  { fn: 'esc', from: SHARED },
  { fn: 'escAttr', from: SHARED },
  { fn: 'isReportableStore', from: SHARED },
  { fn: 'toLocalISO', from: BULLETIN },
  { fn: 'weekDays', from: BULLETIN },
  { fn: 'taskDueDates', from: BULLETIN },
  /* Прозорец при ЕДНОКРАТНА задача (01.10.2026). reportRoutedTaskWindow()
     дава на прозоречната задача СВОЯ диапазон вместо цялата седмица —
     разминае ли се копието, личното писмо брои по друг прозорец от общия
     отчет и от екрана. */
  { fn: 'winActive', from: BULLETIN },
  { fn: 'taskIsWindow', from: BULLETIN },
  { fn: 'taskWindowDates', from: BULLETIN },
  { fn: 'recurringIsDueOnWeekday', from: BULLETIN },
  { fn: 'taskIsNotice', from: SHARED },
  /* Изключване за седмица — вижда се в taskStoreBreakdown като skip_stores. */
  { fn: 'recurringIsSkipped', from: SHARED },
  { fn: 'recurringSkipStores', from: SHARED },
  /* Постоянна задача по седмици (recurring_task_periods). Разминае ли се
     копието, автоматичният имейл брои задача за седмица, в която тя не е
     важала — или пропуска такава, която е важала. */
  { fn: 'recurringValidForWeek', from: SHARED },
  { fn: 'recurringTasksForWeek', from: SHARED },
  /* Кешът с хората от ЦО е браузърен, но самото четене от него не е —
     обработчикът долу го пълни, преди да повика колектора. Копието
     позволява resolveRecipientsForTask да остане дословно същата. */
  { fn: 'coPersonName', from: BULLETIN },
  /* Отлагане с точна дата — виж COPIED_HELPERS по-горе. */
  { fn: 'taskDueDateFor', from: SHARED },
  { fn: 'taskIsMovedAway', from: SHARED },
  /* Многоседмична задача — срок в ПО-КЪСНА седмица (bulletin_tasks.spans_from,
     25.09.2026). Разминае ли се копието, писмото от крона брои задачата в
     седмица, в която порталът я показва само като „в срок" — или я пропуска
     в деня на срока ѝ. */
  { fn: 'taskSpansWeeks', from: SHARED },
  /* „В сила от" (starts_on, 27.09.2026) — многоседмичната може да влиза в сила
     по-късно от понеделника на седмицата си. */
  { fn: 'taskSpanStart', from: SHARED },
  { fn: 'taskInForce', from: SHARED },
  { fn: 'taskSpanDue', from: SHARED },
  { fn: 'taskCountsInWeek', from: SHARED },
  { fn: 'spanWeekSunday', from: SHARED },
  { fn: 'loadSpanningTasks', from: SHARED },
  { fn: 'mergeSpanningTasks', from: SHARED },
];

/* Само в send-routed-report: PostgREST със service ключ и всичко около
   самото изпращане — тема, тестова лента, кой получава. */
const ROUTED_ONLY = ['sbGet', 'sbPatch', 'loadRecurringVersions', 'routedMailPlan', 'routedEmptyGroups',
  /* режим „отчет по задача" (19.09.2026) — само в едж функцията */
  'routedTaskReportSubject', 'routedTaskReportRecipients', 'collectTaskReportData', 'routedTaskReportResponse',
  /* отчет по ПОСТОЯННА задача (v11, 19.09.2026) — само в едж функцията */
  'taskReportCompsAndPeople', 'taskReportWeekOf', 'collectRecurringTaskReportData',
  /* секция „Зареждане" в отчета по задача (v10, 19.09.2026) — само тук;
     браузърът показва същите данни през supply.js, не през report.js */
  'supplyRest', 'supplyRestAll', 'supplyHasVal', 'supplyNum', 'collectSupplyReport', 'supplyReportSectionHtml', 'supplyReportSummary',
  'routedTestBannerHtml', 'routedWeeklySubject', 'routedSendEmail',
  /* {"recipients_only":true} — таблицата „📋 Кой какво получава" (v17, 12.11.2026) */
  'routedRecipientsOnly'];

/* Наистина само в браузъра — ръчните бутони от портала. Няма ги в НИТО
   ЕДНА от двете едж функции и това е смисълът на реда: изнасянето на
   седмичния отчет в крон не бива да довлече и ръчното тестово изпращане. */
const BROWSER_ONLY = ['sendWeeklyReportRouted', 'sendWeeklyReportTest'];

/* ── ПРИЕТИ разминавания ────────────────────────────────────────────────
   Разлика, която ЗНАЕМ, че съществува, и която чака следващия деплой по
   същина. Не се крие — заковава се, за да не порасне тихо и за да не се
   изкуши някой да „оправи" репото, така че да съвпадне с живото.

   Правилото: репото е записът. Ако оригиналът е в клиента, а копието се е
   разминало при пренасянето, поправя се КОПИЕТО — при следващия деплой,
   заедно с промяна по същина. Не се прави деплой заради един знак.

   Записът НЕ освобождава цялата функция — това би било дупка колкото
   самата функция. `patch` описва ТОЧНО очакваната разлика: прилага се
   върху едж версията и след това двете трябва да съвпадат байт по байт.
   Промъкне ли се втора разлика в същата функция, тестът пада.

   Всеки запис трябва и РЕАЛНО да се различава: изчезне ли разликата,
   тестът иска записът да падне оттук, за да не остане да лъже.

   Записът за buildWeeklyReportHtml (U+201C вместо ASCII " в „задача „всеки
   ден…") падна оттук на 24.08.2026: точно както предвиждаше самият запис,
   едж файлът се изравни при първия деплой по същина — преработката на
   отчета, която и без това пренаписва тази функция. */
const ACCEPTED_DRIFT = [
  /* Снимката по обект (v88, 31.12.2026): само вечерният отчет пише окончателния
     процент в today_store_snapshots. Същият колектор тече и в браузъра („Тест до
     мен“) — оттам записът би заключил процента посред деня. Разликата е САМО два реда. */
  { fn: 'collectDailyReportData',
    note: 'today_store_snapshots (v88): окончателната снимка по обект се пише само от едж функцията, не от „Тест до мен“ в браузъра',
    patch: function (s) {
      return s.replace('  var readFailsBefore = reportTaskReadFails();\n', '')
        .replace('        reportSaveStoreSnapshots(summary, readFailsBefore);\n', '');
    } },
  /* Каса през kasa-api (етап 1б-3, 23.11.2026, решение 4). В браузъра
     касовите четения на двата колектора минават през kq() → report_rows
     (reportKasaReader в report.js; от 3г, 02.12.2026, kq НЕ вика старата
     заявка — sbGet / reportGetAll в kq(…) е само етикет). Сървърът чете със service ключа и kq не му трябва — едж
     функцията НЕ се деплойва заради това. Разликата е САМО: един ред
     `var kq = reportKasaReader(…)` и sbGet('kasa_… / reportGetAll('kasa_…
     → kq(sbGet, 'kasa_… / kq(reportGetAll, 'kasa_…. Аргументите (таблица и
     заявка) са буквално същите. Записът пада, когато колекторите в
     браузъра и в едж функцията се разделят изрично. */
  { fn: 'collectDailyKasaSection',
    note: 'kasa-api (1б-3): касовите четения в браузъра минават през kq() — стара заявка или report_rows по ключа; сървърът чете със service ключа.',
    patch: function (s) {
      return s.replace('  var go = function(thr){\n',
        "  var go = function(thr){\n    var kq = reportKasaReader('daily_kasa', { day: dayISO }, scope);\n")
        .replace(/sbGet\('kasa_/g, "kq(sbGet, 'kasa_");
    } },
  { fn: 'collectCrossModuleWeeklySummary',
    note: 'kasa-api (1б-3): сторно и равнение в браузъра минават през kq() — стара заявка или report_rows по ключа; сървърът чете със service ключа.',
    patch: function (s) {
      return s.replace("  var upDate = W.toISO ? '&date=lte.' + W.toISO : '';\n",
        "  var upDate = W.toISO ? '&date=lte.' + W.toISO : '';\n" +
        "  var kq = reportKasaReader('cross_kasa', { from_stamp: W.fromStamp, to_stamp: W.toStamp, from_iso: W.fromISO, to_iso: W.toISO }, scope);\n")
        .replace(/sbGet\('kasa_/g, "kq(sbGet, 'kasa_")
        .replace(/reportGetAll\('kasa_/g, "kq(reportGetAll, 'kasa_");
    } }
];

/* ── Разбор ─────────────────────────────────────────────────────────────
   Функциите се търсят на най-горно ниво (колона 0) и се затварят по БРОЯЧ
   на скоби, не по „ред, който е точно }".

   Първата версия на този тест разчиташе на второто и мълчаливо гълташе
   половин shared.js: там функциите са едноредови
   (`function escAttr(s){return esc(s).replace(/"/g,'&quot;');}`), затова
   „ред, който е точно }" се намираше чак десетки редове по-надолу. */
function topLevelFns(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const out = {};
  for (let i = 0; i < lines.length; i++) {
    /* `async function` също — иначе е невидима за „непризната функция"
       (collectTaskReportData, 19.09.2026). */
    const m = lines[i].match(/^(?:async )?function ([A-Za-z0-9_$]+)\s*\(/);
    if (!m) continue;
    const body = [];
    let depth = 0, started = false;
    for (let j = i; j < lines.length; j++) {
      body.push(lines[j]);
      const bare = stripLiterals(lines[j]);
      for (let k = 0; k < bare.length; k++) {
        if (bare[k] === '{') { depth++; started = true; }
        else if (bare[k] === '}') depth--;
      }
      if (started && depth <= 0) break;
    }
    out[m[1]] = body.join('\n');
  }
  return out;
}

/* Стрингове и коментари стават празни — за да не се броят скоби вътре в
   тях. Регексите в тези файлове не съдържат скоби, затова не се пипат. */
function stripLiterals(s) {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""');
}

/* Само кодът: коментарите се различават нарочно (едж файлът ги съкращава,
   а и носи собствени бележки за деплоя). */
function codeOnly(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/[ \t]+$/gm, '')
    .split('\n').filter(l => l.trim()).join('\n');
}

/* За копираните помощници сравнението е по СМИСЪЛ, не по форматиране:
   те са пренасяни на ръка, затова `indexOf(name)<0` срещу
   `indexOf(name) < 0` е шум, а не разминаване. Стринговете се пазят
   непокътнати — интервал вътре в ' от ' Е значещ. */
function normalize(s) {
  const lits = [];
  let t = codeOnly(s)
    .replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, function (m) {
      lits.push(m); return ' ' + (lits.length - 1) + ' ';
    });
  t = t
    /* TS анотации: `s: any`, `q?: string` */
    .replace(/([A-Za-z0-9_$]+)\s*\?\s*:\s*[A-Za-z0-9_$<>\[\]|]+/g, '$1')
    .replace(/([A-Za-z0-9_$]+)\s*:\s*(string|number|boolean|any|Date|Request|Response)\b/g, '$1')
    .replace(/\s+/g, ' ')
    /* интервали около пунктуация и оператори */
    .replace(/\s*([(){}\[\],;:?<>=!+\-*/%&|]+)\s*/g, '$1')
    .trim();
  return t.replace(/ (\d+) /g, (_, i) => lits[+i]);
}

/* Имена, които СЕ ВИКАТ във файла, но не се дефинират никъде в него — точно
   дефектът, който чупи деплой: копирано е извикването, но не и функцията.
   Функция, а не преписан блок в секцията: двата едж файла минават през
   ЕДИН детектор, иначе се разминават както всичко останало преписано. */
function scanCalls(file) {
  const src = fs.readFileSync(file, 'utf8');
  /* Коментарите и стринговете отпадат ПЪРВИ — иначе текст като
     „застояли pending (>7 дни)" минава за извикване на pending(). */
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""');

  const defined = new Set();
  (src.match(/function\s+([A-Za-z0-9_$]+)/g) || [])
    .forEach(m => defined.add(m.replace(/function\s+/, '')));
  (src.match(/(?:var|let|const)\s+([A-Za-z0-9_$]+)/g) || [])
    .forEach(m => defined.add(m.split(/\s+/)[1]));
  /* Параметрите също са имена в обхват (cb, win, data …). */
  (src.match(/function[^(]*\(([^)]*)\)/g) || []).forEach(function (m) {
    m.match(/\(([^)]*)\)/)[1].split(',')
      .map(x => x.trim().split(/[:\s=]/)[0]).filter(Boolean)
      .forEach(x => defined.add(x));
  });

  const KEYWORDS = ['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof',
    'function', 'async', 'await', 'new', 'delete', 'void', 'in', 'of', 'do',
    'else', 'try', 'throw'];
  const GLOBALS = ['fetch', 'JSON', 'Promise', 'Array', 'Object', 'String',
    'Number', 'Math', 'Date', 'Boolean', 'Response', 'Request', 'Error',
    'Deno', 'decodeURIComponent', 'encodeURIComponent', 'parseInt',
    'parseFloat', 'isNaN', 'isFinite', 'Set', 'Map', 'RegExp', 'console'];

  const called = new Set();
  const re = /(^|[^.\w$])([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g;
  let m;
  while ((m = re.exec(code))) called.add(m[2]);

  return {
    called: called,
    unknown: [...called].filter(n =>
      !defined.has(n) && KEYWORDS.indexOf(n) < 0 && GLOBALS.indexOf(n) < 0).sort()
  };
}
function undefinedCalls(file) { return scanCalls(file).unknown; }
function callCount(file) { return scanCalls(file).called.size; }

const client = topLevelFns(CLIENT);
const edge = topLevelFns(EDGE);
const routed = fs.existsSync(ROUTED) ? topLevelFns(ROUTED) : {};

(function () {

  section('1. Двата файла изобщо се разбират');
  {
    ok('report.js дава функции', Object.keys(client).length > 30,
      String(Object.keys(client).length));
    ok('едж файлът дава функции', Object.keys(edge).length > 30,
      String(Object.keys(edge).length));
    ok('списъкът SHARED_FNS няма повторения',
      SHARED_FNS.length === new Set(SHARED_FNS).size);
  }

  section('2. Трийсетте споделени функции ги има и в двата файла');
  {
    const missingClient = SHARED_FNS.filter(n => !client[n]);
    const missingEdge = SHARED_FNS.filter(n => !edge[n]);
    ok('нито една не липсва в report.js', missingClient.length === 0,
      missingClient.join(', '));
    /* Точно това беше v5: buildWrongReceiptRowHtml я нямаше тук и редът
       не излизаше в автоматичния имейл. */
    ok('нито една не липсва в едж функцията', missingEdge.length === 0,
      missingEdge.join(', '));
  }

  section('3. ЯДРОТО: кодът им е идентичен');
  {
    /* Приетата разлика се ЗАКЪРПВА, не се прескача — така всяко ДРУГО
       разминаване в същата функция пак се вижда. */
    const patchOf = {};
    ACCEPTED_DRIFT.forEach(d => { patchOf[d.fn] = d.patch; });
    const drift = SHARED_FNS.filter(function (n) {
      if (!client[n] || !edge[n]) return false;
      const e = patchOf[n] ? patchOf[n](edge[n]) : edge[n];
      return codeOnly(client[n]) !== codeOnly(e);
    });
    ok('нула НЕочаквани разминавания в кода', drift.length === 0,
      drift.join(', ') + '  ← синхронизирай ги, преди да деплойваш');

    /* Показваме и колко са буквално идентични (с коментарите) — не е
       изискване, но пада ли рязко, значи двата файла се раздалечават. */
    const identical = SHARED_FNS.filter(n => client[n] === edge[n]).length;
    ok('поне две трети са идентични и с коментарите',
      identical >= Math.floor(SHARED_FNS.length * 2 / 3),
      identical + ' от ' + SHARED_FNS.length);
  }

  section('3b. Приетите разминавания са точно тези и още ги има');
  {
    if (!ACCEPTED_DRIFT.length) {
      ok('няма приети разминавания — двата файла съвпадат напълно', true);
    }
    ACCEPTED_DRIFT.forEach(function (d) {
      if (!ok(d.fn + ' е в списъка SHARED_FNS', SHARED_FNS.indexOf(d.fn) >= 0)) return;
      if (!ok(d.fn + ' я има и в двата файла', !!(client[d.fn] && edge[d.fn]))) return;
      /* Записът трябва да е ЖИВ. Изчезне ли разликата (напр. защото едж
         файлът е изравнен при деплой), редът тук става лъжа и трябва да
         падне — иначе списъкът бавно се превръща в гробище. */
      ok(d.fn + ' ВСЕ ОЩЕ се различава — записът е актуален',
        codeOnly(client[d.fn]) !== codeOnly(edge[d.fn]),
        'разликата я няма вече → махни записа от ACCEPTED_DRIFT');
      /* И е ТОЧНО описаната: закърпено, двете съвпадат напълно. */
      ok(d.fn + ' се различава ТОЧНО с описаното, нищо повече',
        codeOnly(client[d.fn]) === codeOnly(d.patch(edge[d.fn])),
        'има и друга разлика в тази функция — не е покрита от записа');
      ok(d.fn + ' носи обяснение защо е приета', !!d.note && d.note.length > 40);
    });
  }

  section('4. Копираните помощници съвпадат с оригиналите си');
  {
    COPIED_HELPERS.forEach(function (h) {
      const origSrc = topLevelFns(h.from)[h.orig || h.fn];
      /* Различно име в оригинала (h.orig) — сравнява се тялото, затова
         името в заглавния ред се изравнява преди normalize(). */
      const orig = origSrc && h.orig ? origSrc.replace('function ' + h.orig + '(', 'function ' + h.fn + '(') : origSrc;
      const copy = edge[h.fn];
      if (!ok(h.fn + ' я има в едж функцията', !!copy)) return;
      if (!ok(h.fn + ' я има в ' + path.basename(h.from), !!orig)) return;
      ok(h.fn + ' съвпада с оригинала', normalize(orig) === normalize(copy),
        '\n      оригинал: ' + normalize(orig) + '\n      копие:    ' + normalize(copy));
    });
  }

  section('4б. STORNO_EXEMPT_CODES — кодовете за капаро/ваучер са същите като в kasa.js');
  {
    const decl = f => (fs.readFileSync(f, 'utf8').match(/^var STORNO_EXEMPT_CODES = \[[^\]]*\];/m) || [])[0];
    const k = decl(KASA), e = decl(EDGE);
    ok('декларацията я има в kasa.js', !!k);
    ok('декларацията я има в едж функцията', !!e);
    ok('списъкът с кодове е дословно същият', !!k && k === e, '\n      kasa.js: ' + k + '\n      едж:     ' + e);
  }

  section('5. ЯДРОТО: едж функцията не вика нищо, което няма');
  {
    const unknown = undefinedCalls(EDGE);
    ok('всяко извикано име съществува в едж файла', unknown.length === 0,
      unknown.join(', ') + '  ← копирано е извикването, но не и функцията');
    ok('детекторът вижда достатъчно имена, за да значи нещо',
      callCount(EDGE) > 30, String(callCount(EDGE)));
  }

  section('6. Съзнателните разминавания са точно тези');
  {
    const notInEdge = CLIENT_ONLY.filter(n => !edge[n]);
    ok('маршрутизацията и ръчните изпращания остават само в report.js',
      notInEdge.length === CLIENT_ONLY.length,
      'неочаквано в едж файла: ' +
      CLIENT_ONLY.filter(n => edge[n]).join(', '));
    ok('и наистина ги има в report.js',
      CLIENT_ONLY.every(n => client[n]),
      'липсват: ' + CLIENT_ONLY.filter(n => !client[n]).join(', '));

    ok('sbGet/sbPost/sbPatch са само в едж файла (SERVICE ROLE)',
      EDGE_ONLY.every(n => edge[n] && !client[n]),
      EDGE_ONLY.filter(n => client[n]).join(', '));

    /* Ако някой добави споделена функция и забрави да я впише в SHARED_FNS,
       тя ще стои в двата файла необхваната. Изкарваме такива наяве. */
    const unlisted = Object.keys(client).filter(n =>
      edge[n] && SHARED_FNS.indexOf(n) < 0 && EDGE_ONLY.indexOf(n) < 0 &&
      COPIED_HELPERS.every(h => h.fn !== n));
    ok('няма функция в двата файла извън списъка', unlisted.length === 0,
      unlisted.join(', ') + '  ← добави я в SHARED_FNS');
  }

  section('7. send-routed-report: пренесените функции ги има и са същите');
  {
    if (!ok('файлът съществува', fs.existsSync(ROUTED), ROUTED)) { report(); return; }
    ok('дава функции', Object.keys(routed).length > 20,
      String(Object.keys(routed).length));
    ok('списъкът ROUTED_FNS няма повторения',
      ROUTED_FNS.length === new Set(ROUTED_FNS).size);

    const missingClient = ROUTED_FNS.filter(n => !client[n]);
    ok('нито една не липсва в report.js', missingClient.length === 0,
      missingClient.join(', '));
    const missingRouted = ROUTED_FNS.filter(n => !routed[n]);
    ok('нито една не липсва в send-routed-report', missingRouted.length === 0,
      missingRouted.join(', '));

    /* ЯДРОТО: копието е дословно. Прието разминаване тук няма и не бива да
       се завежда мълчаливо — файлът е нов, няма какво да е изостанало. */
    const drift = ROUTED_FNS.filter(n =>
      client[n] && routed[n] && codeOnly(client[n]) !== codeOnly(routed[n]));
    ok('нула разминавания в кода', drift.length === 0,
      drift.join(', ') + '  ← синхронизирай ги с report.js');

    ROUTED_COPIED.forEach(function (h) {
      const orig = topLevelFns(h.from)[h.fn];
      const copy = routed[h.fn];
      if (!ok(h.fn + ' я има в send-routed-report', !!copy)) return;
      if (!ok(h.fn + ' я има в ' + path.basename(h.from), !!orig)) return;
      ok(h.fn + ' съвпада с оригинала', normalize(orig) === normalize(copy),
        '\n      оригинал: ' + normalize(orig) + '\n      копие:    ' + normalize(copy));
    });
  }

  section('8. ЯДРОТО: send-routed-report не вика нищо, което няма');
  {
    /* Точно този дефект чупи деплоя: копирано е ИЗВИКВАНЕТО, но не и
       функцията. Локално не личи — файлът никога не се изпълнява тук. */
    const unknown = undefinedCalls(ROUTED);
    ok('всяко извикано име съществува във файла', unknown.length === 0,
      unknown.join(', ') + '  ← копирано е извикването, но не и функцията');
  }

  section('9. send-routed-report: съзнателните разминавания');
  {
    ok('sbGet/sbPatch и изпращането са само тук',
      ROUTED_ONLY.every(n => routed[n] && !client[n]),
      ROUTED_ONLY.filter(n => client[n]).join(', ') + ' ← има ги и в report.js');
    ok('и наистина ги има във файла',
      ROUTED_ONLY.every(n => routed[n]),
      ROUTED_ONLY.filter(n => !routed[n]).join(', '));

    /* Ръчните бутони на портала не бива да се пренасят в крон — човек,
       който натиска бутон, е друго нещо от таб, който се отваря. */
    ok('ръчните изпращания остават само в браузъра',
      BROWSER_ONLY.every(n => client[n] && !edge[n] && !routed[n]),
      BROWSER_ONLY.filter(n => edge[n] || routed[n]).join(', '));

    /* Забравена функция в ДВАТА файла, необхваната от списъка. */
    const unlisted = Object.keys(client).filter(n =>
      routed[n] && ROUTED_FNS.indexOf(n) < 0 && ROUTED_ONLY.indexOf(n) < 0 &&
      ROUTED_COPIED.every(h => h.fn !== n));
    ok('няма функция в двата файла извън списъка', unlisted.length === 0,
      unlisted.join(', ') + '  ← добави я в ROUTED_FNS');

    /* Обратната посока: функция в routed файла, която не е нито пренесена,
       нито копиран помощник, нито обявена за негова собствена. */
    const stray = Object.keys(routed).filter(n =>
      ROUTED_FNS.indexOf(n) < 0 && ROUTED_ONLY.indexOf(n) < 0 &&
      ROUTED_COPIED.every(h => h.fn !== n));
    ok('няма непризната функция в send-routed-report', stray.length === 0,
      stray.join(', ') + '  ← обяви я в ROUTED_FNS или ROUTED_ONLY');
  }

  report();
})();
