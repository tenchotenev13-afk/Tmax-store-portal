// bulletin-notify — единственият източник за известията от Бюлетина.
//
// Два входа, един код: кронът (без topic_key) и порталът (с topic_key).
// dry_run: true връща кой какво би получил, БЕЗ да праща нищо.
//
// Теми (пълният списък с реализираните е IMPLEMENTED_TOPICS долу):
//   overdue_tasks    — имейл/push до контролинг, регионални, ЦО, автора
//   today_deadlines  — push до обекта, два часа преди часа на задачата
//   promo_expiring   — имейл/push за промоции, изтичащи днес (и до 3 дни в пон.)
//   deadline_passed  — имейл до report_groups на задачата, 15 мин. след часа ѝ
//   loading_lists_pending — товарен лист, изпратен преди 2+ работни дни и още
//                    неотметнат (до v33 — 48 часа)
//   minus_unfilled   — Минуси: незакрити и непопълнени, push до обекта (v13)
//   store_open_items — Незавършено за обекта: по едно писмо на обект (v19)
//   store_open_items_regional — Незавършено за вашите обекти: по едно писмо
//                    на регионален, част на обект (v26)
//   store_today_left — Какво остава за днес: по едно писмо на обект (v34)
//
// v35 (26.12.2026, след v34; сесия vecherno-obekt-2) — ЕДНО нещо:
//   store_today_left тръгва до ВСИЧКИ обекти (искане на Теодор 26.12): обект
//   без незавършени задачи за деня получава същото писмо с един ред вместо
//   списъка (STL_ALL_DONE). Не се ли прочете нещо от базата — „всичко е
//   отметнато" НЕ се праща (stlWatchReads), а грешката е в last_status;
//   обектите с незавършени получават писмото си както досега. dry_run:
//   bez_zadachi вместо bez_pismo_nishto_za_dnes. Получатели, часове, кронове,
//   правилото за оборота и другите теми — непипнати.
//
// v34 (18.12.2026, след v33; сесия vecherno-obekt-1) — ЕДНО нещо: нова тема
//   store_today_left „Какво остава за днес" (искане на Теодор, решения на
//   Тенчо 18.12): всеки ден по писмо на обект до manager / sklad (STL_ROLES)
//   с неотметнатите задачи със срок ДНЕС — buildTodayDeadlines получава
//   allDay (без прозореца на часа) и byStore[s].items; today_deadlines —
//   непроменен. soiRecipients получава roles (сутрешното — SOI_ROLES, както
//   досега). Собствен крон (делник 16:50, сб–нд 16:00) с
//   {"topic_key":"store_today_left","scheduled":true}: изключена тема →
//   skipped; кронът на 15 мин не я пуска (STL_OWN_CRON в isDue). as_of —
//   и за тази тема (само dry_run). Обект без неотметнато — без писмо.
//   Не влиза САМО задачата на автоматичния модул „Вечерен оборот" — по
//   връзката (linked_module 'oborot', STL_SKIP_LINKS), не по име; той си има
//   свое писмо вечер. Всички други задачи за деня влизат, каквото и да е
//   часът им (решение на Тенчо 18.12 — управителят ги възлага, преди да си
//   тръгне).
//
// v33 (17.12.2026, след v32; сесия ll-pending-workdays) — ЕДНО нещо:
//   loading_lists_pending брои РАБОТНИ дни вместо 48 календарни часа
//   (решение на Тенчо 17.12): лист влиза, когато работните дни СЛЕД
//   българската дата на sent_at до bg.dateStr са >= 2
//   (LOADING_PENDING_WORKDAYS, loadingWorkdaysSince — isBgWorkday с
//   празниците). Петък → вторник, не понеделник. „изпратен преди N работни
//   дни" в писмото — същото броене; dry_run — rabotni_dni вместо cutoff.
//   Получатели, ref_key, notification_log и условията по реда — непипнати.
//
// v32 (02.12.2026, след v31; сесия razliki-vrashtane-kam-sklad) — ЕДНО нещо:
//   копието на diffLineWaitsStore (shared.js) брои и warehouse_response
//   'send_back' („↩️ Върнете към склада по документ“) без отговор на обекта
//   като ход на обекта — огледало на SQL stock_diff_store_done (миграция
//   20261202140149). Засяга „Разлики — чакат вас“ и Минуси „отворена
//   разлика, ход на обекта“. Темите и схемата — непипнати.
//
// v31 (25.11.2026, след v30; сесия minusi-late-upload) — ЕДНО нещо:
//   автоматичната отметка на „СПРАВКА МИНУСИ" брои за днешно и качване в
//   minus_uploads ПРЕДИШНИЯ ден по София от 18:00 до 23:59
//   (MNU_LATE_UPLOAD_FROM, mnuUploadCountsFor). Повод: файлът за утре, качен
//   24.11 23:25 — всички обекти чакаха до 20:00 на 25.11. mnuTickDecide,
//   темите, порталът и схемата — непипнати.
//
// v30 (20.11.2026, след v29; сесия soi-transport) — ЕДНО нещо: нова секция
//   „🚚 Транспорт — закъснели" в двете сутрешни писма (store_open_items и
//   store_open_items_regional; решение на Тенчо 20.11 — САМО закъснелите,
//   предстоящите не). Правилото — копие на isLate() от shared.js
//   (soiTrIsLate): transport_orders извън done / refused / postponed /
//   arrived, delivery попълнена и преди днес (bg.dateStr), awaiting_stock не
//   е true; отложен с минала дата не е закъснял. Обектът — store_name. Ред:
//   клиент · бон · № КЗ; продукт · „доставка дд.мм" · „+N работни дни"
//   (червено, поне 1). Най-старата доставка първа, до 10 + „и още N".
//   Секцията е след „Клиентски заявки", преди „Разлики"; „Транспорт" в
//   обобщението и в таблицата на регионалния. Обект само с транспорт получава
//   писмо. Грешка при четене → червен ред „⚠️ Транспортът не се зареди",
//   писмото тръгва. dry_run: transport.zakasneli по обект. Седмичният
//   „закъснял транспорт" в send-scheduled-report — непипнат.
//
// v29 (20.11.2026, след v28; сесия soi-prazen-obekt) — две неща:
//   (1) store_open_items_regional: обект на регионалния БЕЗ незавършено вече не
//   изпада — остава в подзаглавието и в таблицата (soirSummaryTable: нулите в
//   сиво, „— няма незавършено" след името), без лента и тяло. Писмо пак няма,
//   ако всички обекти са празни (bez_nishto). detail „N реда · M обекта" — M
//   е броят обекти С редове (непроменено). dry_run: obekti_prazni по
//   регионален. Повод: в писмото на Тенчо за 20.11 Кърджали липсваше изцяло.
//   (2) soiDiffsFor (общ за двете писма): „от 31.08 · чака 57 работни дни" /
//   „чака 1 работен ден"; при 0 дни — само „от 31.08". Писмото на обекта —
//   иначе непроменено.
//
// v28 (19.11.2026, след v27 от minusi-open-diff-notify) — store_open_items и
//   store_open_items_regional изглеждат
//   като останалите отчети (решение на Тенчо 19.11): обвивка soiEmailShell —
//   дословно копие на reportEmailShell (send-scheduled-report, сверка в
//   теста); глава „📋 Незавършено за <обект> | вашите обекти" / „<дата> · …";
//   обобщение (чипове за обекта, таблица по обект за регионалния); секциите
//   — кутии като reportPostponedSectionHtml (закъснели червено, до 2 работни
//   дни оранжево); при регионалния тъмна лента с името на обекта; тестовата
//   лента — над картата. Правила, бройки, получатели, текстът на редовете и
//   темата на писмото — непроменени. И: при регионалния заявка между два
//   негови обекта излиза ВЕДНЪЖ — при заявителя, не и при изпълнителя
//   (решение 19.11; soiClassify с reqScope). Писмото на обекта — непроменено.
//
// v27 (19.11.2026, след v26) — САМО minus_unfilled (сесия minusi-open-diff-notify;
//   Теодор 18–19.11, стъпка 2 от 3; решения на Тенчо 19.11): към текста за
//   обекта „· N минус(а) с отворена разлика", N > 0. N = брой УНИКАЛНИ кодове
//   с поне един ред 955 в minus_movements на обекта — ЗАКРИТ ИЛИ НЕ (както
//   знакът в таб Минуси, стъпка 1; решение на Тенчо 19.11: случаят Пирдоп е
//   закрит минус — 956 — с отворена разлика), за който обектът има
//   НЕприключен ред в Разлики (sdIsClosed) с ХОД НА ОБЕКТА =
//   sdStoreMustAct (v24, копие) ИЛИ diffLineWaitsStore + размените
//   (bulDiffStoreWaiting — копие от shared.js / bulletin.js); стоката на път
//   не се брои. Обект без непопълнени, но с N > 0 → известието пак тръгва,
//   само с N. notification_log.detail — същият текст. Разликите не се
//   заредиха → известието тръгва както досега, без N (od_error в отговора и в
//   last_status). Броят непопълнени (n) и автоматичната отметка — непроменени.
//   Заковано в tests/minusi-open-diff-notify.test.js.
//
// v26 (19.11.2026, след v25 от bulletin-notify-ll; деплойнато като версия 40
//   ПРЕДИ v25) — нова тема store_open_items_regional „Незавършено за
//   вашите обекти" (решения на Тенчо 19.11): ЕДНО писмо на регионален, с
//   част за всеки негов обект (азбучен ред) — същото съдържание като писмото
//   на обекта (soiPartsFor → soiStoreBody, без копие на логиката); обект без
//   редове се пропуска, нищо → без писмо. Получатели — users.is_regional +
//   assigned_stores (без notify_groups 'regional') + app_settings.
//   soi_regional_extra (JSON [{email, stores}]; същият имейл → обектите се
//   сливат). Лог „<дата>|regional|<имейл>", dry_run (с as_of),
//   recipients_only, test_email. Пращането на двете теми е изнесено в
//   soiSendAll (правилата на v22/v23 — непроменени). Без матрица:
//   превключвателят е active. store_open_items — непроменено.
//
// v25 (19.11.2026, след v24 от sutreshno-obekt-2-razliki) — САМО темата
//   loading_lists_pending (сесия bulletin-notify-ll; v24 е store_open_items),
//   за да смята и назовава като портала:
//   (1) ред с wrong_store („🔀 За друг обект", 17.11.2026) НЕ е чакащ —
//   заявката е с wrong_store is null, както notifLoadingListsPending()
//   (notifications.js) и llHandled() (loading.js); двойка лист+обект само с
//   такива редове не влиза изобщо. (2) loadingUnitLabel като llKindLabel():
//   „палет / руло / извънгабаритен N от M", без номер — само думата, „насип";
//   досега рулото беше „рула" без номер, а извънгабаритният — суровото
//   „oversize". (3) Писмото казва и „за друг обект" — в бележката горе и в
//   реда „Отметни ги …". Получателите, часовете, кронът и другите теми —
//   непроменени.
//
// v24 (17.11.2026; деплой 19.11, след v23) — store_open_items, етап 2,
//   първа секция: „Разлики — чакат вас" (SOI_SECTIONS → 'razliki'). Правилото е това на „Решени
//   редове" за обекта (sdStoreMustAct → sdRowAwaitsMark, копие от
//   stock-differences.js): „Заприхождаване" / „Връщане", неотбелязан,
//   неприключен, не 'received'. Две подгрупи, най-старите първи (от
//   resolved_at), до 10 на подгрупа + „и още N". Обект само с разлики вече
//   получава писмо. Задачите, заявките, получателите, логът — непроменени.
//   Пращането — през пътя на v23 (едно писмо на обект, postSendFn).
// v23 (18.11.2026) — ТАВАН на изходящите обаждания: Supabase спира
//   обажданията към resend-email след ~30 в едно пускане (17.11 и 18.11 —
//   30 POST-а, после всяко fetch хвърля RateLimitError „Retry after ~39 000
//   ms"); 18.11 без писмо останаха Троян, Търговище, Шумен и инфо Сливен, а
//   overdue_tasks в същото пускане падна с 500 (push fetch хвърли).
//   (1) store_open_items — ЕДНО писмо на обект, to = масив с всички адреси
//   на обекта (manager / sklad / info); тестовият режим — непроменен.
//   (2) postSendFn (общо за sendEmail и sendPushFilters): RateLimitError или
//   429 → изчакване по „Retry after" (най-много 45 с) и ОЩЕ ЕДИН опит, без
//   цикъл; изчакване, което минава 100 с от началото на пускането, не се
//   прави (wall clock 150 с на Free / 400 с платен, idle timeout 150 с).
//   (3) sendPushFilters / sendPushToPeople не хвърлят — грешка → false +
//   console.error. (4) store_open_items: има ли обект без писмо (извън
//   тестовия режим), last_run_at НЕ се записва → кронът опитва пак в
//   прозореца 07:45–08:00; notification_log пази пратените от дублиране.
//   Секциите, текстът, получателите и часовете — непроменени.
//
// v22 (17.11.2026) — устойчивост след 500 при първото пускане на
//   store_open_items (17.11, 05:45 UTC): второто писмо на Търговище не стигна
//   до resend-email (fetch хвърли), изключението спря темата → Шумен не
//   тръгна, last_run_at не се записа, текстът на грешката не остана никъде.
//   (1) sendEmail: хвърлящ fetch → false + console.error (важи за всички
//   теми с имейл); (2) store_open_items: try/catch на обект — грешката влиза
//   в last_status („ГРЕШКА: … · <обект>: <текст>“), цикълът продължава,
//   last_run_at се записва; (3) console.error в catch-а на Deno.serve и при
//   грешките в recipients_only. Текстът на писмото — непроменен.
//
// v21 (16.11.2026) — store_open_items, ред на клиентска заявка, само текст:
//   co_eta = delivery → една дата („срок …"), не „срок към клиента … ·
//   очаква се от ЦО …" с еднакви дати; „+1 работен ден" в единствено число
//   (N > 1 — „работни дни"). Бройките и правилата — непроменени.
//
// v20 (16.11.2026) — ЕДНО нещо: store_open_items, секция „Клиентски заявки“ —
//   ЕФЕКТИВЕН СРОК (решение на Тенчо 16.11 след тестовото писмо): co_eta, ако
//   заявката е processed и co_eta е попълнено, иначе delivery (soiDueISO).
//   По него — закъсняла, „до 2 работни дни“, просрочие (= co_overdue за
//   processed с минала co_eta), „остават N“ и подредбата. На ред с co_eta —
//   двете дати („срок към клиента … · очаква се от ЦО …“); срок днес → „днес“
//   вместо датата, без крайната бележка „срок днес“. Заявката към
//   client_orders вече не филтрира по delivery. Останалото — непроменено.
//
// v19 (15.11.2026) — ЕДНО нещо: нова тема store_open_items (Тенчо 15.11,
//   етап 1 от 2). Делник сутрин по ЕДНО писмо на обект до ролите manager /
//   sklad / info (soiRecipients — не resolveRecipients, там 'store' включва и
//   kasa): (А) просрочените задачи на обекта от buildOverdueTasks, (Б)
//   клиентски заявки — закъснели и със срок до 2 работни дни, като заявител и
//   като изпълнител. Матрицата (store_open_items, 'store') решава само дали
//   праща имейл; override 'exclude' се зачита, 'include' — не. Неработен ден
//   → skipped. notification_log „<дата>|<обект>". Без push. Копие на
//   bgHolidaysForYear / isBgWorkday / reportWorkdaysBetween от
//   send-scheduled-report. За сверка в почивен ден: {"as_of":"гггг-мм-дд"} —
//   само с dry_run и само за тази тема. Останалите теми — непроменени.
//
// v18 (12.11.2026) — ЕДНО нещо: {"recipients_only":true[,"topic_key":…]}
//   (Теодор 11.11, етап 2б, таблицата „📋 Кой какво получава“). За всяка тема
//   от RO_TOPIC_KEYS — КОЙ получава като правило, по същите resolveRecipients /
//   resolveTaskRecipients / reportableStores като пращането, БЕЗ днешните
//   данни (dry_run казва кой би получил сега; този режим — правилото). Не
//   праща, не пише notification_log / notification_topics, не пуска
//   автоматичната отметка на Минуси. Отговаря и за изключена тема (active).
//   Темите и пращането — непроменени.
//
// v17 (11.11.2026) — ЕДНО нещо: „Клиентска поръчка“ (причина с requires_note)
//   НЕ иска действие / становище и НЕ се брои в многократния минус
//   (mnuCountByStore; Теодор 09–11.11, Тенчо 11.11). Засяга броя непопълнени в
//   minus_unfilled и автоматичната отметка. Копие на mnIsCoReason / _multi от
//   minusi.js — заковано в tests/minusi-notify-sync.test.js.
//
// v16 (29.10.2026) — ЕДНО нещо: АВТОМАТИЧНА ОТМЕТКА на „СПРАВКА МИНУСИ"
//   (runMinusAutoTick; Миглена 29.10, решения на Тенчо 29.10). Не е тема —
//   тече при ВСЯКО пускане на крона, след темите; ръчно с
//   {"minus_auto_tick":true[,"dry_run":true]}. За всеки обект от minus_stores
//   и всяка постоянна задача с linked_module 'minusi' за седмицата (след
//   версията), дължима днес: 0 непопълнени (buildMinusUnfilled) след
//   днешното първо качване в minus_uploads, или — без качване — от
//   due_time до края на деня (23:59 София) → task_completions
//   completed_by 'auto:minusi', completion_date днешният.
//   Съществуващ ред за деня не се пипа; отметка не се маха. Грешка при
//   четене → нищо, ред в лога. Тече ПРЕДИ темите — deadline_passed и
//   today_deadlines виждат отметката от същото пускане. Темите НЕ са пипани. Заковано в
//   tests/minusi-auto-tick.test.js.
//
// v15 (28.10.2026) — ЕДНО нещо: minus_unfilled брои и МНОГОКРАТНИЯ минус
//   без становище (Теодор 27.10, решения на Тенчо 27.10): за обект + материал
//   редът 955 е 3-ти или следващ с дата в последните 30 дни (до него
//   включително, по реда на mnuCmp) и action е празно. Прагът и дните —
//   app_settings minus_multi_count / minus_multi_days (липсва / невалидно →
//   3 и 30), mnuParsePosInt. Копие на _multi / mnUnfilled от minusi.js;
//   dry_run носи multi. Заковано в tests/minusi-notify-sync.test.js и
//   tests/minusi-multi.test.js.
//
// v14 (26.10.2026) — deadline_passed: ред „⏱ Отложили (N)" в писмото
//   (повод: Миглена, РЕВИЗИЯ ГРУПИ 21.10.2026 — Севлиево отложи с коментар, а
//   в писмото го нямаше никъде). САМО показване: отложилият и досега е извън
//   обхвата (taskIsMovedAway) и не влиза нито в „X от Y", нито в „Не са
//   подали" — броенето НЕ е пипано. Ред: обект → дд.мм — коментар (или „без
//   коментар"); обект, подал за деня, не е отложил; пренесеното няма такъв
//   ред. dry_run носи otlozhili. deadlinePassedHtmlFor има 7-и параметър
//   postponed. Заковано в tests/deadline-postponed.test.js.
//
// v13 (23.10.2026) — НОВА ТЕМА minus_unfilled (Минуси, решение на Тенчо
//   23.10.2026). Push до обекта (tag store_name), делник 10:00 — Миглена качва
//   MB51 около 08:40. Брои НЕЗАКРИТИТЕ минуси (FIFO 955 ← 956 по обект +
//   материал, над прага за мерната единица), които са НЕПОПЪЛНЕНИ: без причина,
//   повторение до minus_repeat_days дни без действие, или причина с
//   requires_note без бележка. Закритите НЕ се броят. Само обектите от
//   app_settings.minus_stores; N = 0 → нищо. Веднъж на ден на обект:
//   ref_key 'minus:<обект>:<гггг-мм-дд>' в notification_log. Без имейл; НЕ
//   влиза в седмичния имейл / send-scheduled-report / report.js.
//   Изчислението е КОПИЕ на mnCompute + mnUnfilled от minusi.js (функциите
//   mnu*) — tests/minusi-notify-sync.test.js ги пуска и двете върху едни и
//   същи фикстури и пада, ако се разминат.
//   sendPushFilters приема и url (по избор) — клик по известието отваря
//   портала на #mn, тоест под-таба „➖ Минуси" (mnDeepLinkBoot в minusi.js).
//
// v12 (01.10.2026) — „🚫 НЕ СЕ ОТНАСЯ ЗА НАС"
//   (task_completions.status='not_applicable'). Обектът, който физически няма
//   стелажа/дисплея/стоката, го заявява с причина и ИЗЛИЗА от обхвата на
//   задачата — не е нито „пропуснал", нито част от total. И в трите теми:
//     · overdue_tasks — влиза в skipStores на addTask (еднократни, постоянни и
//       пренесени);
//     · today_deadlines — не получава push за тази задача;
//     · deadline_passed — излиза от scope, а писмото носи отделен ред
//       „🚫 Не се отнася (N)" с обекта и ПРИЧИНАТА.
//   Заявките се теглят отделно (naStoresFor / naRowsFor) и за СЕДМИЦАТА:
//   редът носи деня на ЗАЯВЯВАНЕТО, който почти никога не е отчетният ден,
//   тоест тесните заявки по дата изобщо не го виждат. Статусът влиза и в
//   select, и в JS проверката — без него проверката е сляпа.
//   Заковано в tests/notify-today-window.test.js (темите се пускат срещу
//   реалния .ts) и tests/na-report-count.test.js.
//
// v11 (01.10.2026) — ПРОЗОРЕЦ ПРИ ЕДНОКРАТНА ЗАДАЧА (bulletin_tasks.due_window)
//   и три неща в един деплой:
//   1) тема today_deadlines: прозоречната еднократна задача се напомня САМО в
//      деня на СРОКА (dueTodayOneTime), а отмятане на кой да е ден от прозореца
//      спира напомнянето. Дотук темата пращаше push на всеки ден от прозореца,
//      включително на обект, свършил работата в първия.
//   2) СЪЩАТА тема, ПОСТОЯННАТА с прозорец — втори, скрит дефект от същия клас:
//      наборът беше наред (recurringDueOnWeekday), но отметката се търсеше с
//      completion_date = ДНЕС, тоест РЕВИЗИЯ 953, свършена в понеделник, пак
//      получаваше напомняне в сряда. Заявката вече тегли от началото на
//      прозореца, а условието за НЕпрозоречната задача е изписано изрично —
//      по-широката заявка иначе би минала вчерашно отмятане за днешно.
//   3) promoLabel() разгъва кратката форма [текст](адрес) до „текст (адрес)"
//      (висящо от 28.09.2026) и коментарът над IMPLEMENTED_TOPICS вече казва,
//      че източниците са ТРИ, не два.
//   Заковано в tests/notify-today-window.test.js (49 проверки, 12 мутанта).
//
// v10 (27.09.2026) — „В СИЛА ОТ" (bulletin_tasks.starts_on): БЕЗ промяна в
//   логиката. Записано е ЗАЩО гейт тук не е нужен — двете теми подбират по
//   due_date, а CHECK-ът в базата изисква starts_on <= due_date, тоест щом
//   задачата попадне в подбора, тя вече е в сила. Деплойва се само за да не
//   се разминат репото и живата версия (правилото от CLAUDE.md важи в двете
//   посоки). Виж коментара над loadSpanningTasksPublished().
//
// v9 (25.09.2026) — обикновена задача със СРОК В ПО-КЪСНА седмица
//   (нова колона bulletin_tasks.spans_from). Задачата е ЕДНА: вижда се от
//   седмицата, в която е поставена, до седмицата на срока, но СЕ БРОИ само в
//   седмицата на срока (taskCountsInWeek). Отмятанията ѝ носят completion_date =
//   СРОКА.
//   Две теми я виждат вече през loadSpanningTasksPublished():
//     · today_deadlines — в ДЕНЯ на срока. Бюлетинът на задачата е друг,
//       тоест заявката по бюлетина на текущата седмица не я връщаше;
//     · overdue_tasks — след срока, докато седмицата на срока не свърши
//       (същият прозорец като за останалите). Дотук такава задача не се
//       докладваше НИКОГА.
//   deadline_passed НЕ се пипа: тя чете само постоянни задачи (по due_time).
//   Гейтът за публикуване е върху бюлетина НА ЗАДАЧАТА, не на текущата
//   седмица — чернова за тази седмица не бива да спира напомняне за задача,
//   която обектите отдавна виждат. Филтърът е и в заявката, и в кода.
//
// v8 (20.09.2026) — НОВА ТЕМА loading_lists_pending: товарен лист със
//   status='sent', изпратен преди повече от 48 часа, по който обектът има
//   поне един ред с received=false И missing=false. Групира се по (лист,
//   обект); ref_key в notification_log е list_id|store_name, тоест едно
//   напомняне на лист на обект, а не всеки ден.
//   Колоната missing е от 20.09.2026 (миграция 20260920142158_loading_missing):
//   ред, по който обектът ВЕЧЕ е заявил липса, е решен въпрос и НЕ се напомня.
//   Изпращането и приключването на лист се известяват от браузъра (loading.js)
//   — зад тях стои човешко действие. Тук няма, затова е в крона.
//   Останалите четири теми не са пипани.
//
// v7 (18.09.2026) — задачи от НЕПУБЛИКУВАН бюлетин не влизат. overdue_tasks и
//   today_deadlines намираха бюлетина на седмицата само по week_number/year,
//   тоест чернова (status=draft) пращаше известия за задачи, които магазините
//   още не виждат.
//     · overdue_tasks   — чете status; при чернова НЕ тегли bulletin_tasks,
//                          но постоянните минават. Без бюлетин изобщо — skip,
//                          както досега.
//     · today_deadlines — търси само status=published; няма такъв → минава
//                          само с постоянните.
//   Пренесените по id (postponed_to) не са филтрирани: обект може да отложи
//   само задача, която е видял. deadline_passed чете само постоянните — не е
//   пипана; promo_expiring също.
//
// v6 (12.09.2026) — ОТЛАГАНЕ С ТОЧНА ДАТА (нова колона
//   task_completions.postponed_to, миграция 20260912152519). Денят на задачата
//   е postponed_to, ако редът е пренесен; completion_date остава
//   първоначалният срок. taskDueDateFor()/taskIsMovedAway() са копия от
//   shared.js. Пипнати са трите теми със задачи:
//     · today_deadlines — днешното явяване, пренесено ДРУГАДЕ, не се напомня;
//       пренесеното ЗА ДНЕС се напомня само на отложилия обект, дори задачата
//       да е от друг бюлетин (дотегля се по id). Слято явяване — един ред.
//     · deadline_passed — пренеслият обект излиза от обхвата на днешния ден;
//       пренесеното за днес влиза с отметката от самия пренесен ред.
//     · overdue_tasks   — обикновена задача е просрочена СЛЕД postponed_to,
//       не след срока; пренесените от друг бюлетин се теглят по дата.
//       Постоянна: вчерашното явяване, пренесено другаде, не е просрочено;
//       пренесеното ЗА ВЧЕРА и неотметнато е.
//   Стар отложен ред без дата се държи както досега във всяка тема.
//   promo_expiring не е пипана.
//
// v5 (12.09.2026) — постоянните задачи важат ПО СЕДМИЦИ (нова таблица
//   recurring_task_periods, миграция 20260911204550). Пипната е САМО темата
//   overdue_tasks: тя докладва ВЧЕРАШНИЯ ден, а recurring_tasks.active е кеш
//   „важи ТАЗИ седмица". В понеделник вчера е неделя от миналата седмица —
//   задача, спряна тази седмица, още е била дължима вчера, а активирана тази
//   седмица не е била. Затова наборът е recurringTasksForWeek() (копие от
//   shared.js) за понеделника на седмицата на вчера, а заявката е без
//   active=eq.true. Задача без нито един период се решава пак по active —
//   резервата е в самата функция. today_deadlines, deadline_passed и
//   promo_expiring са за ДНЕС и НЕ са пипани.
//
// v4 (11.09.2026) — постоянна задача, изключена за седмица (нова таблица
//   recurring_task_skips, миграция 20260911080537). Ред там значи „тази
//   седмица задачата не се изисква" — за всички (store_name NULL) или за
//   един обект. И трите теми с постоянни задачи го уважават:
//     · overdue_tasks   — ключът е седмицата на ВЧЕРА (isoWeekOf(yISO)):
//                          в понеделник вчера е неделя от миналата седмица;
//     · today_deadlines — седмицата на днес;
//     · deadline_passed — седмицата на днес.
//   Изключена за всички → задачата не влиза в темата. Изключена за обект →
//   обектът излиза от обхвата ѝ (не получава push, не е „не са подали",
//   не влиза в total). recurringIsSkipped()/recurringSkipStores() са копия
//   от shared.js; tests/recurring-task-skips-notify.test.js ги сверява.
//   promo_expiring не е пипана.
//
// v3 (10.09.2026) — постоянните задачи влизат в „Незавършени задачи".
//   Дотук buildOverdueTasks четеше ЕДИНСТВЕНО bulletin_tasks. Постоянните
//   задачи не се проверяваха никога: в лога от 10.09 08:15 заявката е
//   task_id=in.(2 id-та) и нищо друго. На 09.09 „Ревизии 953" беше
//   пропусната от 12 обекта, „Ревизия групи" от Троян, и не тръгна писмо.
//   Прозорецът за постоянните е ЕДИН ДЕН назад (вчера по българско време),
//   не целият бюлетин: те се явяват всяка седмица и „назад докъдето стигне"
//   би повтаряло едно и също всеки ден. Прозоречната задача влиза само в
//   деня на срока си, но отмятането ѝ се търси в целия прозорец.
//   Съботата не се докладва — в неделя няма крон. Прието, не компенсирано.
//   buildTodayDeadlines и buildDeadlinePassed НЕ са пипани.
//
// v2 (10.09.2026) — нов вид задача „Само за информация" (task_type='notice').
//   Показва се като текст в Седмичния календар и няма чекбокс, значи няма и
//   task_completions. Без филтър и ТРИТЕ теми по-горе биха я обявявали за
//   просрочена или неподадена всеки ден, до всички получатели — задача, която
//   няма как да бъде изпълнена, изглежда точно като пропусната.
//   Затова buildOverdueTasks, buildTodayDeadlines и buildDeadlinePassed
//   отсяват notice на входа, през taskIsNotice() — копие от shared.js.
//   (Файлът няма vN конвенция като send-scheduled-report; това е първата.)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SEND_FN_URL = SB_URL + "/functions/v1/resend-email";
const PORTAL_URL = "https://tenchotenev13-afk.github.io/Tmax-store-portal/";

/* resend-email е с verify_jwt: true. Без този заглавен ред връща 401. */
const SEND_HEADERS = {
  'Content-Type': 'application/json',
  'Authorization': 'Bearer ' + SB_SERVICE_KEY,
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-client-info, apikey',
};

/* Копие на REPORT_EXCLUDED_STORES от shared.js ред 199. */
const EXCLUDED_STORES = [
  'Централен офис',
  'Логистичен склад Добрич',
  'Логистичен склад Търговище',
  'Пазарджик',
  'Сервиз Троян',
];

/* Напомнянето е ДВА ЧАСА преди часа на задачата, но не преди 08:00.
   Фиксиран час не върши работа: активните постоянни задачи са с часове
   08:30, 10:00, 11:00, 16:00 и пет в 20:00. Задача без час влиза в 08:00. */
const LEAD_MINUTES = 120;
const EARLIEST_MINUTE = 8 * 60;

/* Обратната сметка: НАПРЕД от часа на задачата. today_deadlines пита „кой
   трябва да подаде", тази тема пита „кой подаде". Четвърт час е колкото да
   се качи файл след звънеца, без писмото да закъснее толкова, че да няма
   смисъл. */
const GRACE_MINUTES = 15;

const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function bgNow(d: Date) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short',
  });
  const p = fmt.formatToParts(d);
  const g = (t: string) => p.find(x => x.type === t)?.value || '';
  const map: Record<string, string> = { Sun: 'sun', Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat' };
  const dowKey = map[g('weekday')] || 'sun';
  const isoWd = dowKey === 'sun' ? 7 : DOW.indexOf(dowKey);
  return {
    dateStr: g('year') + '-' + g('month') + '-' + g('day'),
    hours: parseInt(g('hour'), 10),
    minutes: parseInt(g('minute'), 10),
    dow: dowKey,
    isoWeekday: isoWd,
    weekdayIdx: isoWd - 1,
  };
}

function isoWeekOf(dateStr: string) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { week: week, year: dt.getUTCFullYear() };
}

function lastDueDate(t: Record<string, unknown>): string | null {
  const dates = Array.isArray(t.due_dates) && (t.due_dates as unknown[]).length
    ? (t.due_dates as unknown[]).map(x => String(x).slice(0, 10))
    : (t.due_date ? [String(t.due_date).slice(0, 10)] : []);
  return dates.length ? dates[dates.length - 1] : null;
}

function dueDatesOf(t: Record<string, unknown>): string[] {
  return Array.isArray(t.due_dates) && (t.due_dates as unknown[]).length
    ? (t.due_dates as unknown[]).map(x => String(x).slice(0, 10))
    : (t.due_date ? [String(t.due_date).slice(0, 10)] : []);
}

/* ═══ МНОГОСЕДМИЧНА ЗАДАЧА (bulletin_tasks.spans_from, 25.09.2026) ═══════
   Обикновена задача, поставена в седмица W със срок в по-късна седмица. И
   двете теми по-долу четат бюлетина на ТЕКУЩАТА седмица, тоест такава задача
   им е невидима: в седмицата на срока си бюлетинът ѝ е друг. Без този
   зареждач „днешните срокове" я пропускат в деня на срока, а „просрочени"
   не я докладва НИКОГА.
   Гейтът за публикуване е върху бюлетина НА ЗАДАЧАТА (W), не върху този на
   текущата седмица: чернова W значи скрита задача и в по-късните седмици, а
   чернова за текущата седмица не бива да спира напомняне за задача, която
   обектите отдавна виждат. Затова .eq('bulletins.status') върху вградения
   ресурс — и второ, кодово прецеждане, защото филтър върху embed, който
   мълчаливо не е приложен, тук значи изтекла чернова. */
/* „В сила от" (bulletin_tasks.starts_on, 27.09.2026) НЕ се проверява тук и това
   не е пропуск: и двете теми, които ползват тази функция, подбират по due_date
   (днешния ден за today_deadlines, минал ден за overdue_tasks), а CHECK-ът
   bulletin_tasks_starts_on_range_chk изисква starts_on <= due_date. Тоест щом
   задачата попадне в подбора, тя отдавна е в сила.
   ВНИМАНИЕ: коректността виси на онова ограничение в базата. Отпадне ли то
   (или влезе ред през огледало/ръчен SQL без него), today_deadlines ще прати
   push до обект за задача, която той не вижда — тогава тук трябва
   taskInForce(). */
async function loadSpanningTasksPublished(supabase: any, monISO: string, sunISO: string) {
  const { data, error } = await supabase
    .from('bulletin_tasks')
    .select('*,bulletins!inner(id,status,week_number,year)')
    /* Без .not('spans_from','is',null): в PostgREST сравнение с NULL е невярно,
       тоест lte вече изхвърля задачите без spans_from. Едно условие по-малко
       и една зависимост по-малко от това какво поддържа клиентът. */
    .lte('spans_from', sunISO)
    .gte('due_date', monISO)
    .eq('bulletins.status', 'published');
  if (error) return [];
  return (data || []).filter((t: any) => t.bulletins && t.bulletins.status === 'published');
}

/* Копие от shared.js — Deno не може да import-не браузърен файл.
   Задача „Само за информация" (task_type='notice') се показва само в
   Седмичния календар на Бюлетина. Тя няма отмятания, значи никога не е
   „подадена" и всяка от трите теми отдолу би я обявявала за просрочена
   всеки ден, до всички. Затова филтърът е на входа и на трите. */
function taskIsNotice(t: any): boolean { return !!t && t.task_type === 'notice'; }
/* Копие от shared.js — постоянна задача, изключена за седмица
   (recurring_task_skips). store=null пита само за изключване ЗА ВСИЧКИ.
   tests/recurring-task-skips-notify.test.js сверява копието с оригинала. */
function recurringIsSkipped(taskId, store, skips){
  if(!Array.isArray(skips)||!skips.length) return false;
  var id=String(taskId);
  return skips.some(function(s){
    if(!s||String(s.recurring_task_id)!==id) return false;
    return s.store_name===null||s.store_name===undefined||(!!store&&s.store_name===store);
  });
}
function recurringSkipStores(taskId, skips){
  if(!Array.isArray(skips)) return [];
  var id=String(taskId);
  return skips.filter(function(s){
    return !!s&&String(s.recurring_task_id)===id&&s.store_name!==null&&s.store_name!==undefined;
  }).map(function(s){ return s.store_name; });
}
/* Копия от shared.js — постоянна задача по седмици (recurring_task_periods).
   Ползват се САМО от overdue_tasks: тя докладва ВЧЕРА, а active е кеш
   „важи тази седмица". tests/recurring-periods-notify.test.js ги сверява. */
function recurringValidForWeek(taskId, mondayISO, periods){
  if(!Array.isArray(periods)||!mondayISO) return false;
  var id=String(taskId);
  return periods.some(function(p){
    return !!p&&String(p.recurring_task_id)===id&&p.from_monday<=mondayISO&&
      (p.to_monday===null||p.to_monday===undefined||p.to_monday>=mondayISO);
  });
}
function recurringTasksForWeek(tasks, periods, mondayISO, versions){
  if(!mondayISO) return (Array.isArray(tasks)?tasks:[]).filter(function(t){ return !!t&&!!t.active; });
  var has={};
  (Array.isArray(periods)?periods:[]).forEach(function(p){ if(p) has[String(p.recurring_task_id)]=1; });
  var out=(Array.isArray(tasks)?tasks:[]).filter(function(t){
    if(!t) return false;
    return has[String(t.id)] ? recurringValidForWeek(t.id, mondayISO, periods) : !!t.active;
  });
  /* Съдържанието за СЪЩАТА седмица (recurring_task_versions, 24.09.2026).
     Без версии или без седмица — наборът минава непроменен, тоест старият
     извикващ с три аргумента работи както преди. */
  return recurringApplyVersions(out, versions, mondayISO);
}
/* Изключванията за ЕДНА ISO седмица ({week, year} от isoWeekOf). Провал на
   заявката → [] → темата се държи както преди изключванията: известие в
   повече е по-малкото зло от пропуснато. */
async function loadSkipsForWeek(supabase: any, wk: { week: number; year: number }): Promise<any[]> {
  const { data } = await supabase.from('recurring_task_skips')
    .select('recurring_task_id,store_name').eq('year', wk.year).eq('week_number', wk.week);
  return Array.isArray(data) ? data : [];
}
/* Периодите на постоянните задачи. Провал → [] → recurringTasksForWeek()
   решава по кеша active, тоест поведението отпреди периодите. */
async function loadRecurringPeriods(supabase: any): Promise<any[]> {
  const { data } = await supabase.from('recurring_task_periods')
    .select('recurring_task_id,from_monday,to_monday');
  return Array.isArray(data) ? data : [];
}
/* Копия от shared.js — съдържанието на постоянната задача ПО СЕДМИЦИ
   (recurring_task_versions, 24.09.2026). Разминае ли се копието, писмото
   носи заглавието/дните на ДРУГА седмица. */
var RECURRING_CONTENT_FIELDS = ['title','description','due_weekday','due_weekdays','due_window','due_time','task_type','department','target_stores','report_groups','linked_module'];
function recurringVersionForWeek(taskId, mondayISO, versions){
  if(!Array.isArray(versions)||!mondayISO) return null;
  var id=String(taskId), best=null;
  versions.forEach(function(v){
    if(!v||String(v.recurring_task_id)!==id) return;
    if(v.from_monday>mondayISO) return;
    if(v.to_monday!==null&&v.to_monday!==undefined&&v.to_monday<mondayISO) return;
    if(!best||v.from_monday>best.from_monday) best=v;
  });
  return best;
}
function recurringApplyVersion(task, versions, mondayISO){
  var v=task?recurringVersionForWeek(task.id, mondayISO, versions):null;
  if(!v) return task;
  var out={};
  for(var k in task){ if(Object.prototype.hasOwnProperty.call(task,k)) out[k]=task[k]; }
  RECURRING_CONTENT_FIELDS.forEach(function(f){ if(f in v) out[f]=v[f]; });
  return out;
}
function recurringApplyVersions(tasks, versions, mondayISO){
  if(!Array.isArray(tasks)) return [];
  if(!Array.isArray(versions)||!versions.length||!mondayISO) return tasks;
  return tasks.map(function(t){ return recurringApplyVersion(t, versions, mondayISO); });
}
/* Версиите на съдържанието. Провал → [] → чете се редът, както преди. */
async function loadRecurringVersions(supabase: any): Promise<any[]> {
  const { data } = await supabase.from('recurring_task_versions')
    .select('id,recurring_task_id,from_monday,to_monday,title,description,due_weekday,due_weekdays,due_window,due_time,task_type,department,target_stores,report_groups,linked_module');
  return Array.isArray(data) ? data : [];
}
/* Копия от shared.js — отлагане с точна дата (task_completions.postponed_to).
   Денят на задачата е postponed_to, ако редът е пренесен; completion_date
   остава първоначалният срок. tests/postpone-date-notify.test.js сверява
   копията байт по байт. */
function taskDueDateFor(dueISO, comp){
  var orig = dueISO ? String(dueISO).slice(0,10) : null;
  if (!comp || !comp.postponed_to) return orig;
  return String(comp.postponed_to).slice(0,10);
}
function taskIsMovedAway(comp){
  return !!(comp && comp.postponed_to);
}
/* Редовете, ПРЕНЕСЕНИ към даден ден. Без филтър по задача: пренесеното може
   да е от бюлетин, който темата не зарежда (отложено от миналата седмица).
   comment/photos/files — за deadline_passed, чието писмо ги показва. */
async function loadCarriedTo(supabase: any, dateISO: string): Promise<any[]> {
  const { data } = await supabase.from('task_completions')
    .select('task_id,recurring_task_id,store_name,status,completion_date,postponed_to,comment,photos,files')
    .eq('postponed_to', dateISO);
  return Array.isArray(data) ? data : [];
}
/* Задачите зад пренесените редове, по id. БЕЗ active=eq.true: задача, спряна
   след отлагането, пак е уговорена за този ден. Празен списък = нула заявки. */
async function loadTasksByIds(supabase: any, table: string, ids: string[]): Promise<any[]> {
  if (!ids.length) return [];
  const { data } = await supabase.from(table).select('*').in('id', ids);
  return Array.isArray(data) ? data : [];
}
/* Копие на recurringIsDueOnWeekday / recurringIsWindow /
   recurringReportDueOnWeekday от bulletin.js (редове 3528-3598).
   Прозоречна задача се напомня в ДЕНЯ НА СРОКА. */
function recurringIsWindow(t: any): boolean {
  if (!t || !t.due_window) return false;
  const d = (Array.isArray(t.due_weekdays) && t.due_weekdays.length) ? t.due_weekdays : [];
  return d.length > 1 && d.length < 7;
}
/* ═══ ПРОЗОРЕЦ И ПРИ ЕДНОКРАТНА ЗАДАЧА (bulletin_tasks.due_window) ═══════
   01.10.2026. Копие на решението от bulletin.js: прозорец има смисъл само при
   2..6 дни, notice няма отмятане, а многоседмичната има свой механизъм (ЕДИН
   ден срок + spans_from) и CHECK-ът в базата не допуска двете заедно.
   Стойност извън диапазона се ИГНОРИРА, вместо поведението да се смени
   мълчаливо — ред, дошъл от ръчен SQL или от огледалото, не мени нищо.

   ⚠ Тази функция НЕ е под гейта на report-edge-sync.test.js (той сверява
   send-scheduled-report и send-routed-report). Разминаването с bulletin.js
   тук се хваща само от tests/notify-today-window.test.js. */
function taskSpansWeeks(t: any): boolean { return !!t && !!t.spans_from; }
function taskIsWindow(t: any): boolean {
  if (!t || taskIsNotice(t) || taskSpansWeeks(t)) return false;
  if (!t.due_window) return false;
  const n = dueDatesOf(t).length;
  return n > 1 && n < 7;
}
function taskWindowDates(t: any): string[] {
  return taskIsWindow(t) ? dueDatesOf(t).slice().sort() : [];
}
function recurringDueOnWeekday(t: any, idx: number): boolean {
  if (recurringIsWindow(t)) {
    const d = (t.due_weekdays || []).slice().sort((a: number, b: number) => a - b);
    return d.length ? idx === d[d.length - 1] : false;
  }
  if (Array.isArray(t.due_weekdays) && t.due_weekdays.length) return t.due_weekdays.indexOf(idx) >= 0;
  if (t.due_weekday === null || t.due_weekday === undefined) return !!t.due_time;
  return t.due_weekday === idx;
}

/* Датите на прозореца за седмицата, в която пада подадената дата.
   ISO-низовата форма на recurringWindowDatesForDate() от bulletin.js
   (ред ~3526): там сметката минава през new Date(y,m,d) и локалния часовой
   пояс, тук — само през plusDaysISO(). Причината не е стил: Deno върви на
   UTC, България е UTC+2/+3, и всяка сметка през Date рискува да върне
   съседния ден. wdIdx е индексът (0=Пон..6=Нед) на самата дата и се подава,
   вместо да се извежда наново — извикващият вече го има. */
function recurringWindowDatesForISO(t: any, iso: string, wdIdx: number): string[] {
  if (!recurringIsWindow(t)) return [];
  const monday = plusDaysISO(iso, -wdIdx);
  return ((t.due_weekdays || []) as number[]).slice()
    .sort((a: number, b: number) => a - b)
    .map((i: number) => plusDaysISO(monday, i));
}

function minutesOf(hhmmStr: unknown): number | null {
  if (!hhmmStr) return null;
  const parts = String(hhmmStr).split(':');
  if (parts.length < 2) return null;
  const h = parseInt(parts[0], 10), m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
}
function slotFor(dueMinutes: number | null): number {
  if (dueMinutes === null) return EARLIEST_MINUTE;
  return Math.max(EARLIEST_MINUTE, dueMinutes - LEAD_MINUTES);
}
function hhmm(min: number): string {
  const h = Math.floor(min / 60), m = min % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

/* Заглавието носи БРОЯ — пренесено от старото клиентско известие
   (bulletin.js, sendDailyDeadlinesNotification). „3 срока днес" казва повече
   от „Срокове днес" на заключен екран, където тялото може да е отрязано. */
function deadlinesTitle(n: number): string {
  return '📅 ' + n + ' срок' + (n === 1 ? '' : 'а') + ' днес';
}

function esc(s: unknown): string {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* Копие от shared.js — нужно е дословно, защото attachmentsHtml по-долу е
   пренесена буква по буква от send-scheduled-report и вика точно него.
   Тукашният esc() и без това вече екранира кавичката, тоест второто минаване
   не мени нищо; функцията стои, за да е копието наистина копие. */
function escAttr(s: unknown): string { return esc(s).replace(/"/g, '&quot;'); }

function bgDate(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return d + '.' + m + '.' + y;
}

type Recipient = {
  email: string; name: string; channel: string; scope: string;
  groups: string[]; stores: string[];
};

const SCOPE_RANK: Record<string, number> = { own_tasks: 1, own_stores: 2, all: 3 };

function mergeChannel(a: string, b: string): string {
  if (a === b) return a;
  if (a === 'none') return b;
  if (b === 'none') return a;
  return 'both';
}

async function resolveRecipients(supabase: any, topicKey: string) {
  const { data: matrix } = await supabase
    .from('notification_matrix').select('*').eq('topic_key', topicKey);

  const { data: users } = await supabase
    .from('users').select('email,display_name,store_name,notify_groups,assigned_stores')
    .eq('active', true);

  const byEmail: Record<string, Recipient> = {};
  const add = (u: any, channel: string, scope: string, group: string) => {
    if (!u || !u.email || channel === 'none') return;
    const key = String(u.email).toLowerCase();
    const stores = group === 'store'
      ? (u.store_name ? [u.store_name] : [])
      : (Array.isArray(u.assigned_stores) ? u.assigned_stores : []);
    if (!byEmail[key]) {
      byEmail[key] = {
        email: u.email, name: u.display_name || u.email,
        channel: channel, scope: scope, groups: [group], stores: stores,
      };
      return;
    }
    const r = byEmail[key];
    if (SCOPE_RANK[scope] > SCOPE_RANK[r.scope]) r.scope = scope;
    r.channel = mergeChannel(r.channel, channel);
    if (r.groups.indexOf(group) < 0) r.groups.push(group);
    if (!r.stores.length && stores.length) r.stores = stores;
  };

  for (const m of (matrix || [])) {
    if (m.channel === 'none') continue;
    if (m.group_key === 'store') {
      for (const u of (users || [])) {
        if (u.store_name && EXCLUDED_STORES.indexOf(u.store_name) < 0) add(u, m.channel, m.scope, 'store');
      }
    } else {
      for (const u of (users || [])) {
        const g = Array.isArray(u.notify_groups) ? u.notify_groups : [];
        if (g.indexOf(m.group_key) >= 0) add(u, m.channel, m.scope, m.group_key);
      }
    }
  }

  const { data: overrides } = await supabase
    .from('notification_overrides').select('*').eq('topic_key', topicKey);

  for (const o of (overrides || [])) {
    const key = String(o.user_email || '').toLowerCase();
    if (!key) continue;
    if (o.mode === 'exclude') { delete byEmail[key]; continue; }
    const u = (users || []).find((x: any) => String(x.email || '').toLowerCase() === key);
    if (!u) continue;
    const ch = o.channel || 'email';
    const sc = o.scope || 'all';
    if (byEmail[key]) {
      byEmail[key].channel = mergeChannel(byEmail[key].channel, ch);
      if (SCOPE_RANK[sc] > SCOPE_RANK[byEmail[key].scope]) byEmail[key].scope = sc;
      if (byEmail[key].groups.indexOf('override') < 0) byEmail[key].groups.push('override');
    } else {
      byEmail[key] = {
        email: u.email, name: u.display_name || u.email,
        channel: ch, scope: sc, groups: ['override'],
        stores: Array.isArray(u.assigned_stores) ? u.assigned_stores : [],
      };
    }
  }

  return Object.keys(byEmail).map(k => byEmail[k]);
}

async function reportableStores(supabase: any): Promise<string[]> {
  const { data: userRows } = await supabase
    .from('users').select('store_name').eq('active', true);
  const seen: Record<string, boolean> = {};
  const stores: string[] = [];
  for (const u of (userRows || [])) {
    const n = u.store_name;
    if (!n || EXCLUDED_STORES.indexOf(n) >= 0 || seen[n]) continue;
    seen[n] = true; stores.push(n);
  }
  stores.sort();
  return stores;
}

/* ──────────── v18: САМО ПОЛУЧАТЕЛИТЕ (recipients_only) ──────────── */
/* Списъкът е същият като IMPLEMENTED_TOPICS (заковано в
   tests/admin-who-gets.test.js); строителят за всяка тема е в RO_BUILDERS. */
const RO_TOPIC_KEYS = ['overdue_tasks', 'deadline_passed', 'promo_expiring', 'loading_lists_pending', 'today_deadlines', 'minus_unfilled', 'store_open_items', 'store_open_items_regional', 'store_today_left'];

const roAsP = (r: Recipient) => ({ email: r.email, name: r.name, channel: r.channel, scope: r.scope, stores: r.stores, groups: r.groups });
const roIsMail = (r: Recipient) => r.channel === 'email' || r.channel === 'both';

/* Имейл по матрицата + push до обектите (promo_expiring, today_deadlines). */
async function roMatrixWithPush(supabase: any, topic: any, forcePush: boolean) {
  const all = await resolveRecipients(supabase, topic.key);
  const stores = await reportableStores(supabase);
  return { personal: all.filter(roIsMail).map(roAsP),
    push: forcePush || all.filter((r: Recipient) => !roIsMail(r)).length > 0, push_stores: stores };
}

const RO_BUILDERS: Record<string, (supabase: any, topic: any, bg: ReturnType<typeof bgNow>) => Promise<any>> = {
  overdue_tasks: async (supabase, topic) => {
    const all = await resolveRecipients(supabase, topic.key);
    /* + авторът на всяка задача с неотметнат ред (runOverdueTasks) — по данни. */
    return { personal: all.map(roAsP), conditional: 'creators' };
  },
  promo_expiring: (supabase, topic) => roMatrixWithPush(supabase, topic, false),
  today_deadlines: (supabase, topic) => roMatrixWithPush(supabase, topic, true),
  loading_lists_pending: async (supabase, topic) => {
    const watchers = await resolveRecipients(supabase, topic.key);
    const { data: su } = await supabase.from('users').select('email,display_name,store_name').eq('active', true);
    /* emailsOf в runLoadingListsPending: всички активни акаунти на обекта, до
       който е листът. Тук — всички акаунти с обект (листът може да е до всеки). */
    const accounts = (su || []).filter((u: any) => u.email && u.store_name && EXCLUDED_STORES.indexOf(u.store_name) < 0)
      .map((u: any) => ({ email: u.email, name: u.display_name || u.email, store: u.store_name }));
    return { personal: watchers.filter(roIsMail).map(roAsP), store_accounts: accounts, push: true };
  },
  /* v19 — правилото на soiRecipients(): по обект, само ролите от SOI_ROLES;
     празно, ако матрицата не дава имейл на групата store. */
  store_open_items: async (supabase, topic) => {
    const rec = await soiRecipients(supabase, topic.key);
    const personal: any[] = [];
    if (rec.on) {
      for (const st of Object.keys(rec.byStore).sort()) {
        for (const r of rec.byStore[st]) {
          personal.push({ email: r.email, name: r.name, role: r.role, channel: 'email', scope: 'own_stores', stores: [st], groups: ['store'] });
        }
      }
    }
    return { personal: personal, by_store: rec.on ? rec.byStore : {}, matrix_channel: rec.channel };
  },
  /* v34 — правилото на soiRecipients() с STL_ROLES (manager, sklad). */
  store_today_left: async (supabase, topic) => {
    const rec = await soiRecipients(supabase, topic.key, STL_ROLES);
    const personal: any[] = [];
    if (rec.on) {
      for (const st of Object.keys(rec.byStore).sort()) {
        for (const r of rec.byStore[st]) {
          personal.push({ email: r.email, name: r.name, role: r.role, channel: 'email', scope: 'own_stores', stores: [st], groups: ['store'] });
        }
      }
    }
    return { personal: personal, by_store: rec.on ? rec.byStore : {}, matrix_channel: rec.channel };
  },
  /* v26 — правилото на soirRecipients(): регионалните (is_regional +
     assigned_stores) + app_settings.soi_regional_extra; по един ред на човек. */
  store_open_items_regional: async (supabase, topic) => {
    const rec = await soirRecipients(supabase, topic.key);
    return { personal: rec.list.map((r: any) => ({ email: r.email, name: r.name, channel: 'email', scope: 'own_stores',
      stores: r.stores, groups: r.sources })), warnings: rec.warnings };
  },
  minus_unfilled: async (supabase) => {
    const { data: ms } = await supabase.from('app_settings').select('key,value').eq('key', 'minus_stores');
    return { personal: [], push: true, push_stores: mnuParseStores(((ms || [])[0] || {}).value) };
  },
  deadline_passed: async (supabase, _topic, bg) => {
    /* Същият вход като buildDeadlinePassed, без прозореца и отметките:
       активните постоянни задачи (версията за седмицата на днес), не notice,
       с час; получателите — resolveTaskRecipients. */
    const { data: users } = await supabase.from('users').select('email,display_name,notify_groups').eq('active', true);
    const { data: recsRaw } = await supabase.from('recurring_tasks').select('*').eq('active', true);
    const monday = plusDaysISO(bg.dateStr, -bg.weekdayIdx);
    const recs = recurringApplyVersions(recsRaw || [], await loadRecurringVersions(supabase), monday);
    const tasks: any[] = [];
    const byEmail: Record<string, any> = {};
    for (const t of (recs || [])) {
      if (taskIsNotice(t) || minutesOf(t.due_time) === null) continue;
      const to = resolveTaskRecipients(t, users || []);
      if (!to.length) continue;
      const days = [0, 1, 2, 3, 4, 5, 6].filter((i) => recurringDueOnWeekday(t, i));
      const slot = hhmm((minutesOf(t.due_time) as number) + GRACE_MINUTES);
      tasks.push({ id: t.id, title: t.title || '', slot: slot, days: days, to: to.map((r) => r.email) });
      for (const r of to) {
        const k = String(r.email).toLowerCase();
        if (!byEmail[k]) byEmail[k] = { email: r.email, name: r.name, tasks: [] };
        byEmail[k].tasks.push({ title: t.title || '', slot: slot, days: days });
      }
    }
    return { tasks: tasks, personal: Object.keys(byEmail).map((k) => byEmail[k]) };
  },
};

async function topicRecipientsOnly(supabase: any, topic: any, bg: ReturnType<typeof bgNow>) {
  const base: any = {
    topic: topic.key, label: topic.label || topic.key, active: !!topic.active,
    schedule_type: topic.schedule_type || null, scheduled_time: topic.scheduled_time || null,
    weekdays: topic.weekdays || null, day_of_week: topic.day_of_week || null,
    test_email: topic.test_email || null,
  };
  const build = RO_BUILDERS[topic.key];
  if (!build) return Object.assign(base, { error: 'unknown_topic' });
  return Object.assign(base, await build(supabase, topic, bg));
}

/* ──────────────────── ТЕМА: ПРОСРОЧЕНИ ЗАДАЧИ ────────────────── */

async function buildOverdueTasks(supabase: any, bg: ReturnType<typeof bgNow>) {
  const iso = isoWeekOf(bg.dateStr);

  const { data: bulletins } = await supabase
    .from('bulletins').select('id,week_number,year,status')
    .eq('week_number', iso.week).eq('year', iso.year).limit(1);

  if (!bulletins || !bulletins.length) {
    return { skip: 'Няма бюлетин за седмица ' + iso.week + '/' + iso.year };
  }
  const bulletinId = bulletins[0].id;

  /* Чернова (v7): задачите ѝ магазините още не виждат — не се теглят.
     Постоянните по-долу не зависят от публикуването и минават. */
  const { data: tasks } = bulletins[0].status === 'published'
    ? await supabase.from('bulletin_tasks').select('*').eq('bulletin_id', bulletinId)
    : { data: [] };

  /* Многоседмичните (spans_from) със срок В ТАЗИ седмица — идват от друг
     бюлетин и заявката горе не ги вижда. Прозорецът е същият като за
     останалите: докладва се, докато седмицата на срока не е свършила. */
  const spanMonday = plusDaysISO(bg.dateStr, -bg.weekdayIdx);
  const spanPool = (await loadSpanningTasksPublished(supabase, spanMonday, plusDaysISO(spanMonday, 6)))
    .filter((t: any) => !(tasks || []).some((x: any) => x.id === t.id));
  const overdueTasks = (tasks || []).concat(spanPool).filter((t: any) => {
    if (taskIsNotice(t)) return false;
    const last = lastDueDate(t);
    return !!last && last < bg.dateStr;
  });

  /* ═══ ПОСТОЯННИТЕ ЗАДАЧИ — САМО ВЧЕРА ═══════════════════════════════
     Дотук темата четеше ЕДИНСТВЕНО bulletin_tasks и постоянните задачи не
     се проверяваха никога. На 09.09.2026 „Ревизии 953" беше пропусната от
     12 обекта, „Ревизия групи" от Троян — и не тръгна нито едно писмо.

     Прозорецът е ЕДИН ДЕН назад, не целият бюлетин както при обикновените.
     Постоянната задача се явява всяка седмица; „назад докъдето стигне" би
     значело едно и също нещо да се докладва всеки ден до безкрай. Кронът
     бие всеки делник, значи вчерашният ден се докладва точно веднъж.

     Следствие, което е ПРИЕТО, не пропуснато: в неделя няма крон, затова
     съботата не се докладва никога. Понеделник докладва неделята.

     Прозоречната задача (due_window) влиза САМО в деня на срока си — това
     вече го прави recurringDueOnWeekday(), която за такава задача връща
     true единствено за последния ден от прозореца. Отмятането обаче се
     търси в ЦЕЛИЯ прозорец: свършена в понеделник е свършена.

     Задача без ден и без час отпада сама — recurringDueOnWeekday() връща
     !!t.due_time за due_weekday=null, тоест false. */
  const yISO = plusDaysISO(bg.dateStr, -1);
  const yIdx = (bg.weekdayIdx + 6) % 7;   /* вчерашният ден: 0=Пон..6=Нед */

  /* Изключванията за СЕДМИЦАТА НА ВЧЕРА, не на днес: в понеделник вчера е
     неделя от миналата седмица и нейните изключвания решават. Изключена за
     всички → не влиза; за обект → обектът излиза от обхвата в addTask(). */
  const ySkips = await loadSkipsForWeek(supabase, isoWeekOf(yISO));

  /* ВСИЧКИ задачи + периодите (recurring_task_periods), не active=true:
     темата докладва ВЧЕРА, а active е кеш „важи ТАЗИ седмица". В понеделник
     вчера е неделя от МИНАЛАТА седмица — спряна днес задача още е била
     дължима вчера, а активирана днес не е била. Ключът е понеделникът на
     седмицата на вчера: yIdx е 0=Пон..6=Нед, тоест yISO − yIdx.
     Другите три теми са за ДНЕС и си остават на active=true. */
  const yMonday = plusDaysISO(yISO, -yIdx);
  const { data: recsRaw } = await supabase.from('recurring_tasks').select('*');
  const recPeriods = await loadRecurringPeriods(supabase);
  const recVersions = await loadRecurringVersions(supabase);
  const recDue = recurringTasksForWeek(recsRaw, recPeriods, yMonday, recVersions).filter((t: any) =>
    !taskIsNotice(t) && recurringDueOnWeekday(t, yIdx) && !recurringIsSkipped(t.id, null, ySkips));

  /* ═══ ОТЛАГАНЕ С ТОЧНА ДАТА (task_completions.postponed_to) ═══════════
     Пренесеното е просрочено СЛЕД новата си дата, не след срока. Две групи
     тук не стигат по заявките по-долу:
       · обикновена задача, пренесена в тази седмица и неотметната, чиято
         нова дата вече е минала — ако не е в overdueTasks (от друг бюлетин,
         или срокът ѝ още не е минал), иначе никой не я вижда;
       · постоянна задача, пренесена ЗА ВЧЕРА и неотметната — ако вчера не е
         неин ден, recDue не я съдържа.
     Обхватът за обикновените е седмицата на днес — същата, чийто бюлетин
     темата чете; за постоянните — точно вчера, както recDue. */
  const wkMonday = plusDaysISO(bg.dateStr, -bg.weekdayIdx);
  const { data: lateRegRaw } = await supabase.from('task_completions')
    .select('task_id,recurring_task_id,store_name,status,completion_date,postponed_to')
    .eq('status', 'postponed').gte('postponed_to', wkMonday).lte('postponed_to', yISO);
  const overdueIds = overdueTasks.map((t: any) => t.id);
  const lateReg = (lateRegRaw || []).filter((c: any) => !!c.task_id && overdueIds.indexOf(c.task_id) < 0);
  const lateRegTasks = await loadTasksByIds(supabase, 'bulletin_tasks',
    lateReg.map((c: any) => c.task_id).filter((id: string, i: number, a: string[]) => a.indexOf(id) === i));
  const recDueIds = recDue.map((t: any) => t.id);
  const lateRec = (await loadCarriedTo(supabase, yISO)).filter((c: any) =>
    !!c.recurring_task_id && c.status !== 'done' && recDueIds.indexOf(c.recurring_task_id) < 0);

  if (!overdueTasks.length && !recDue.length && !lateReg.length && !lateRec.length) {
    return { skip: 'Няма просрочени задачи (нито от бюлетина, нито постоянни за ' + yISO + ')' };
  }

  let comps: any[] = [];
  if (overdueTasks.length) {
    const ids = overdueTasks.map((t: any) => t.id);
    const { data } = await supabase
      .from('task_completions').select('task_id,store_name,status,completion_date,postponed_to').in('task_id', ids);
    comps = data || [];
  }

  /* Прозорците се смятат ВЕДНЪЖ — ползват се и за долната граница на
     заявката, и за съпоставянето по-надолу. */
  const recWin: Record<string, string[]> = {};
  let recLo = yISO;
  for (const t of recDue) {
    if (!recurringIsWindow(t)) continue;
    const w = recurringWindowDatesForISO(t, yISO, yIdx);
    recWin[t.id] = w;
    for (const d of w) if (d < recLo) recLo = d;
  }

  /* Дата и в самата ЗАЯВКА. Без нея тук се теглеше всяко отмятане на
     постоянна задача, правено някога — 1595 реда към 10.09.2026, при таван
     1000 на PostgREST и без order, тоест отрязват се точно най-новите.
     Виж бележката v24 в send-scheduled-report за същия дефект в отчета. */
  let recComps: any[] = [];
  if (recDue.length) {
    const rids = recDue.map((t: any) => t.id);
    const { data } = await supabase
      .from('task_completions')
      .select('recurring_task_id,store_name,status,completion_date,postponed_to')
      .in('recurring_task_id', rids)
      .gte('completion_date', recLo)
      .lte('completion_date', yISO);
    recComps = data || [];
  }

  const stores = await reportableStores(supabase);

  /* „Не се отнася за нас" — обектът ИЗЛИЗА от обхвата на задачата: не е нито
     „пропуснал", нито част от total. Същото място като изключването за
     седмицата (skipStores в addTask), затова и пътят е същият. */
  const naReg = await naStoresFor(supabase, 'task_id',
    overdueTasks.map((t: any) => t.id).concat(lateRegTasks.map((t: any) => t.id)), yISO, yIdx);
  const naRec = await naStoresFor(supabase, 'recurring_task_id',
    recDue.map((t: any) => t.id).concat(lateRec.map((c: any) => c.recurring_task_id)), yISO, yIdx);

  const items: { taskId: string; kind: string; store: string; title: string; due: string; groups: string[] }[] = [];
  const taskStats: Record<string, any> = {};

  /* Един път за двата вида. Разликите са точно три и се подават отвън: кой
     е „изпълнил", коя дата е срокът, и има ли автор (recurring_tasks нямат
     created_by). Две отделни копия на този цикъл значеха две места, които
     се разминават при следващата промяна.
     Ключът на taskStats е KIND+ID, не голото id: двете таблици имат
     собствени uuid пространства и байтово съвпадение е малко вероятно, но
     ключ, който зависи от това, е ключ, който чака да сгреши. */
  const addTask = (t: any, kind: string, dueISO: string, isDone: (s: string) => boolean, skipStores?: string[],
                   dueOf?: (s: string) => string | null, onlyStores?: string[]) => {
    /* skipStores — обектите, изключени за седмицата (само постоянни): не са
       дължими, тоест не са нито „пропуснали", нито част от total.
       onlyStores — пренесено явяване: дължимо е САМО за обектите, които са го
       отложили. dueOf — срокът на обекта, когато е различен от този на
       задачата (пренесеното е просрочено от postponed_to). */
    const scope = ((Array.isArray(t.target_stores) && t.target_stores.length)
      ? stores.filter(s => t.target_stores.indexOf(s) >= 0)
      : stores).filter(s => (!skipStores || skipStores.indexOf(s) < 0) &&
                            (!onlyStores || onlyStores.indexOf(s) >= 0));
    const groups = ((Array.isArray(t.report_groups) && t.report_groups.length)
      ? t.report_groups : ['controlling']).slice();
    if (kind === 'regular' && t.created_by) groups.push('creator:' + t.created_by);
    const missing: string[] = [];
    for (const s of scope) {
      if (isDone(s)) continue;
      missing.push(s);
      items.push({ taskId: t.id, kind: kind, store: s, title: t.title, due: (dueOf && dueOf(s)) || dueISO, groups: groups });
    }
    if (missing.length) {
      taskStats[kind + ':' + t.id] = {
        title: t.title, kind: kind, due: dueISO, groups: groups,
        createdBy: (kind === 'regular' ? (t.created_by || null) : null),
        total: scope.length, missing: missing.length,
      };
    }
  };

  /* Обикновените остават както бяха: целият бюлетин назад, всяко отмятане
     брои за изпълнение (без проверка на status). Нарочно не се променя в
     същата стъпка. */
  for (const t of overdueTasks) {
    /* Пренесен ред брои за „не е просрочено" само ако е отметнат или новата
       му дата още не е минала. Всеки друг ред брои както досега — включително
       старият отложен ред без дата. Просроченото пренесено се докладва със
       срок postponed_to. */
    addTask(t, 'regular', lastDueDate(t) || '',
      (s) => comps.some((c: any) => c.task_id === t.id && c.store_name === s &&
        (!taskIsMovedAway(c) || c.status === 'done' || String(c.postponed_to).slice(0, 10) >= bg.dateStr)),
      naReg[t.id] || undefined,
      (s) => {
        const m = comps.find((c: any) => c.task_id === t.id && c.store_name === s &&
          taskIsMovedAway(c) && c.status !== 'done' && String(c.postponed_to).slice(0, 10) < bg.dateStr);
        return m ? String(m.postponed_to).slice(0, 10) : null;
      });
  }
  /* Пренесените, които не са в overdueTasks: само за отложилия обект, със
     срок новата дата. */
  for (const t of lateRegTasks) {
    if (taskIsNotice(t)) continue;
    const rows = lateReg.filter((c: any) => c.task_id === t.id);
    if (!rows.length) continue;
    addTask(t, 'regular', String(rows[0].postponed_to).slice(0, 10), () => false, naReg[t.id] || undefined,
      (s) => { const m = rows.find((c: any) => c.store_name === s); return m ? String(m.postponed_to).slice(0, 10) : null; },
      rows.map((c: any) => c.store_name));
  }

  /* Постоянните: само status='done' брои. Отложената задача НЕ е подадена —
     същата уговорка като в buildDeadlinePassed(). */
  for (const t of recDue) {
    const win = recWin[t.id] || null;
    const onThis = (c: any) => win ? win.indexOf(c.completion_date || '') >= 0
                                   : (c.completion_date || null) === yISO;
    /* Вчерашното явяване, ПРЕНЕСЕНО другаде: вчера не е било дължимо за този
       обект — излиза от обхвата, както при изключване, вместо да се изброи
       като пропуснал. Броенето му е в деня на postponed_to. */
    const movedAway = recComps.filter((c: any) => c.recurring_task_id === t.id && taskIsMovedAway(c) && onThis(c) &&
      (win ? win.indexOf(taskDueDateFor(c.completion_date, c) || '') < 0
           : taskDueDateFor(c.completion_date, c) !== yISO)).map((c: any) => c.store_name);
    addTask(t, 'recurring', yISO, (s) => recComps.some((c: any) => {
      if (c.recurring_task_id !== t.id || c.store_name !== s || c.status !== 'done') return false;
      return onThis(c);
    }), recurringSkipStores(t.id, ySkips).concat(movedAway).concat(naRec[t.id] || []));
  }
  /* Пренесените ЗА ВЧЕРА, които вчера не са били в собствения си ден —
     просрочени само за отложилия обект. Задачата идва от recsRaw: там са
     ВСИЧКИ, без active, тоест и спряна междувременно. */
  const lateRecByTask: Record<string, string[]> = {};
  for (const c of lateRec) {
    (lateRecByTask[c.recurring_task_id] = lateRecByTask[c.recurring_task_id] || []).push(c.store_name);
  }
  for (const id of Object.keys(lateRecByTask)) {
    const t = (recsRaw || []).find((x: any) => x.id === id);
    if (!t || taskIsNotice(t)) continue;
    addTask(t, 'recurring', yISO, () => false, recurringSkipStores(t.id, ySkips).concat(naRec[id] || []), undefined, lateRecByTask[id]);
  }

  if (!items.length) return { skip: 'Всички просрочени задачи са отметнати' };

  return { items: items, bulletin: bulletins[0], taskStats: taskStats };
}

function overdueHtmlFor(items: any[], bulletin: any, taskStats: any, narrowed: boolean) {
  const byTask: Record<string, any[]> = {};
  const order: string[] = [];
  for (const it of items) {
    /* Ключът е KIND+ID, същият като в taskStats. Обикновените и постоянните
       задачи живеят в различни таблици със собствени uuid пространства —
       голото id ги смесва само при съвпадение, но точно затова дефектът би
       се появил веднъж на сто години и никой не би го намерил. */
    const key = (it.kind || 'regular') + ':' + it.taskId;
    if (!byTask[key]) { byTask[key] = []; order.push(key); }
    byTask[key].push(it);
  }
  order.sort((a, b) => String(taskStats[a].due).localeCompare(String(taskStats[b].due)));

  let html = '<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:640px;">'
    + '<h2 style="margin:0 0 4px;font-size:19px;color:#b91c1c;">Незавършени задачи</h2>'
    + '<div style="font-size:13px;color:#6b7280;margin-bottom:14px;">Бюлетин С'
    + esc(bulletin.week_number) + ' · ' + esc(bulletin.year)
    + ' — задачи, чийто срок е изтекъл без отмятане.</div>';

  for (const tid of order) {
    const st = taskStats[tid];
    const mine = byTask[tid].map((x: any) => x.store).sort();
    html += '<div style="margin-bottom:14px;border:1px solid #e5e7eb;border-radius:8px;padding:11px 13px;">'
      + '<div style="display:block;font-weight:700;font-size:14.5px;margin-bottom:2px;">'
      + (st.kind === 'recurring' ? '🔁 ' : '') + esc(st.title) + '</div>'
      + '<div style="font-size:12px;color:#9ca3af;margin-bottom:8px;">срок ' + esc(bgDate(st.due))
      + (st.createdBy ? ' · зададена от ' + esc(st.createdBy) : '') + '</div>'
      + '<div style="font-size:13px;color:#b91c1c;font-weight:600;margin-bottom:4px;">Не са изпълнили: '
      + esc(st.missing) + ' от ' + esc(st.total) + '</div>'
      + (narrowed && mine.length < st.missing
          ? '<div style="font-size:11.5px;color:#6b7280;margin-bottom:3px;">От твоите обекти:</div>'
          : '')
      + '<div style="font-size:13px;line-height:1.7;">' + mine.map(esc).join(' · ') + '</div>'
      + '</div>';
  }

  html += '<div style="font-size:12px;color:#6b7280;margin-top:14px;">'
    + 'Подробностите, снимките и документите се проверяват в портала, таб Днес.</div>'
    + '<div style="margin-top:12px;"><a href="' + PORTAL_URL + '" '
    + 'style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;'
    + 'font-size:13px;font-weight:600;padding:10px 18px;border-radius:6px;">Отвори портала</a></div>'
    + '<div style="font-size:11px;color:#9ca3af;margin-top:18px;">ТеМАХ Портал</div></div>';
  return html;
}

function filterItemsFor(r: Recipient, items: any[]) {
  const creatorTag = 'creator:' + r.name;
  if (r.scope === 'all') return items;
  if (r.scope === 'own_stores') {
    return items.filter(it => it.groups.indexOf(creatorTag) >= 0
      || (r.stores.length && r.stores.indexOf(it.store) >= 0));
  }
  if (r.scope === 'own_tasks') {
    const mine = r.groups.filter(g => g !== 'override');
    return items.filter(it => it.groups.some((g: string) => mine.indexOf(g) >= 0));
  }
  return items;
}

/* Заявките „🚫 не се отнася за нас" (not_applicable) за набор задачи — за
   СЕДМИЦАТА, в която пада подадената дата. ОТДЕЛНА заявка, защото редът носи
   деня на ЗАЯВЯВАНЕТО, а не ден на задачата: тесните заявки по дата
   (eq.ДНЕС / прозореца на постоянната) изобщо не го виждат и обектът пак щеше
   да излиза „пропуснал". Прозорецът е седмицата — същият, в който се брои и
   самата задача.
   Връща карта id → обекти; причината НЕ се връща, защото тук се ползва само
   за изваждане от обхвата. Темата „изтекъл срок" я чете отделно. */
async function naStoresFor(supabase: any, field: string, ids: string[], anchorISO: string, wdIdx: number) {
  const out: Record<string, string[]> = {};
  if (!ids.length) return out;
  const monday = plusDaysISO(anchorISO, -wdIdx);
  const { data } = await supabase.from('task_completions')
    .select(field + ',store_name,status,comment,completion_date')
    .in(field, ids)
    .eq('status', 'not_applicable')
    .gte('completion_date', monday)
    .lte('completion_date', plusDaysISO(monday, 6));
  (data || []).forEach((c: any) => {
    const id = c[field];
    /* Статусът се сверява и ТУК, не само в заявката: предикатът „този обект
       излиза от обхвата" не бива да зависи от филтър другаде. */
    if (!id || c.status !== 'not_applicable') return;
    (out[id] = out[id] || []).push(c.store_name);
  });
  return out;
}
/* Същото, но с ПРИЧИНАТА — за писмото „изтекъл срок", където тя е смисълът. */
async function naRowsFor(supabase: any, field: string, ids: string[], anchorISO: string, wdIdx: number) {
  const out: Record<string, any[]> = {};
  if (!ids.length) return out;
  const monday = plusDaysISO(anchorISO, -wdIdx);
  const { data } = await supabase.from('task_completions')
    .select(field + ',store_name,status,comment,completion_date')
    .in(field, ids)
    .eq('status', 'not_applicable')
    .gte('completion_date', monday)
    .lte('completion_date', plusDaysISO(monday, 6));
  (data || []).forEach((c: any) => {
    const id = c[field];
    if (!id) return;
    if (c.status !== 'not_applicable') return;
    (out[id] = out[id] || []).push({ store: c.store_name, comment: c.comment || '' });
  });
  return out;
}

/* Дължима ли е ДНЕС еднократна задача — за темата „срокове днес".
   Прозоречната влиза САМО в деня на СРОКА (последния ден), точно както
   recurringDueOnWeekday() прави за постоянната с прозорец. Без това задача
   „изложи палето зоната до четвъртък" праща push на всеки от четирите дни:
   четири напомняния за една единица работа, и то до обект, който може да я е
   свършил още в понеделник. */
function dueTodayOneTime(t: any, todayISO: string): boolean {
  const win = taskWindowDates(t);
  if (win.length) return win[win.length - 1] === todayISO;
  return dueDatesOf(t).indexOf(todayISO) >= 0;
}

/* ──────────────── ТЕМА: НАПОМНЯНЕ ДО ОБЕКТА ────────────── */
/* Три разлики спрямо старото клиентско известие:
   1) праща на всеки обект САМО неговите задачи (target_stores);
   2) пропуска вече отметнатото;
   3) тръгва от крон, а не когато админ отвори портала.
   Повторенията се пазят чрез notification_log. */
async function buildTodayDeadlines(supabase: any, bg: ReturnType<typeof bgNow>, allDay?: boolean) {
  /* v34: allDay — store_today_left („Какво остава за днес"): ВСИЧКИ задачи
     със срок днес, без прозореца на часа. Наборът, изключванията, „не се
     отнася", пренесените и отметката (doneFor) — същите; затова е параметър,
     не копие. byStore[s].items носи реда структурирано (lines — непроменени). */
  const nowMin = bg.hours * 60 + bg.minutes;
  const winStart = nowMin - 15;
  const stores = await reportableStores(supabase);
  const iso = isoWeekOf(bg.dateStr);

  const { data: bulletins } = await supabase
    .from('bulletins').select('id').eq('week_number', iso.week).eq('year', iso.year)
    .eq('status', 'published').limit(1);

  let oneTime: any[] = [];
  let bulAll: any[] = [];
  if (bulletins && bulletins.length) {
    const { data: tasks } = await supabase
      .from('bulletin_tasks').select('*').eq('bulletin_id', bulletins[0].id);
    bulAll = tasks || [];
    oneTime = bulAll.filter((t: any) => !taskIsNotice(t) && dueTodayOneTime(t, bg.dateStr));
  }

  /* Многоседмичните със срок ДНЕС. Добавят се и в bulAll, за да ги намира
     търсенето на задачи зад пренесените редове по-долу. Тук няма гейт по
     бюлетина на ТАЗИ седмица — виж loadSpanningTasksPublished(). */
  const tdMonday = plusDaysISO(bg.dateStr, -bg.weekdayIdx);
  const tdSpan = (await loadSpanningTasksPublished(supabase, tdMonday, plusDaysISO(tdMonday, 6)))
    .filter((t: any) => !taskIsNotice(t) && dueDatesOf(t).indexOf(bg.dateStr) >= 0
      && !bulAll.some((x: any) => x.id === t.id));
  if (tdSpan.length) {
    bulAll = bulAll.concat(tdSpan);
    oneTime = oneTime.concat(tdSpan);
  }

  /* Изключванията за СЕДМИЦАТА НА ДНЕС. Изключена за всички → няма push;
     за обект → този обект не получава напомняне (виж цикъла по byStore). */
  const skips = await loadSkipsForWeek(supabase, iso);

  const { data: recsRaw2 } = await supabase
    .from('recurring_tasks').select('*').eq('active', true);
  /* Съдържанието за ДНЕШНАТА седмица (recurring_task_versions). */
  const recMonday = plusDaysISO(bg.dateStr, -bg.weekdayIdx);
  const recs = recurringApplyVersions(recsRaw2 || [], await loadRecurringVersions(supabase), recMonday);
  const recToday = (recs || []).filter((t: any) =>
    !taskIsNotice(t) && recurringDueOnWeekday(t, bg.weekdayIdx) && !recurringIsSkipped(t.id, null, skips));

  const inWindow = (t: any, isRec: boolean) => {
    const slot = slotFor(isRec ? minutesOf(t.due_time) : null);
    if (allDay) return slot;
    return slot > winStart && slot <= nowMin ? slot : null;
  };

  const due: { t: any; isRec: boolean; slot: number; carried?: any[] }[] = [];
  for (const t of oneTime) { const s = inWindow(t, false); if (s !== null) due.push({ t, isRec: false, slot: s }); }
  for (const t of recToday) { const s = inWindow(t, true); if (s !== null) due.push({ t, isRec: true, slot: s }); }

  /* ═══ ПРЕНЕСЕНИТЕ ЗА ДНЕС (task_completions.postponed_to = днес) ═══════
     Дължими са днес САМО за обекта, който ги е отложил — дори задачата да е
     от друг бюлетин или днес да не е неин ден от седмицата. Отметнатите
     отпадат още тук: отметката им е в самия пренесен ред.
     Слято явяване (решение 5): задачата и без това е дължима днес — има свой
     ред, втори ред в същото напомняне е шум. */
  const carriedOpen = (await loadCarriedTo(supabase, bg.dateStr)).filter((c: any) => c.status !== 'done');
  const uniq = (a: string[]) => a.filter((x, i) => !!x && a.indexOf(x) === i);
  const needReg = uniq(carriedOpen.map((c: any) => c.task_id)).filter(id => !bulAll.some((t: any) => t.id === id));
  const needRec = uniq(carriedOpen.map((c: any) => c.recurring_task_id)).filter(id => !(recs || []).some((t: any) => t.id === id));
  const poolReg = bulAll.concat(await loadTasksByIds(supabase, 'bulletin_tasks', needReg));
  const poolRec = (recs || []).concat(recurringApplyVersions(await loadTasksByIds(supabase, 'recurring_tasks', needRec), await loadRecurringVersions(supabase), recMonday));
  const carriedByTask: Record<string, { t: any; isRec: boolean; rows: any[] }> = {};
  for (const c of carriedOpen) {
    const isRec = !!c.recurring_task_id;
    const id = isRec ? c.recurring_task_id : c.task_id;
    if (!id) continue;
    if ((isRec ? recToday : oneTime).some((x: any) => x.id === id)) continue;
    const t = (isRec ? poolRec : poolReg).find((x: any) => x.id === id);
    if (!t || taskIsNotice(t)) continue;
    if (isRec && recurringIsSkipped(t.id, null, skips)) continue;
    const k = (isRec ? 'r:' : 't:') + id;
    if (!carriedByTask[k]) carriedByTask[k] = { t: t, isRec: isRec, rows: [] };
    carriedByTask[k].rows.push(c);
  }
  for (const k of Object.keys(carriedByTask)) {
    const e = carriedByTask[k];
    const slot = inWindow(e.t, e.isRec);
    if (slot !== null) due.push({ t: e.t, isRec: e.isRec, slot: slot, carried: e.rows });
  }

  if (!due.length) {
    if (allDay) return { skip: 'Няма задачи със срок днес (' + bg.dateStr + ')' };
    return { skip: 'Няма задачи в този прозорец (' + hhmm(Math.max(0, winStart)) + '–' + hhmm(nowMin) + ')' };
  }

  const oneIds = due.filter(d => !d.isRec && !d.carried).map(d => d.t.id);
  const recIds = due.filter(d => d.isRec && !d.carried).map(d => d.t.id);

  /* Прозорците се смятат ВЕДНЪЖ и за двата вида — ползват се и за долната
     граница на заявката за постоянните, и за съпоставянето в doneFor().
     Разминат ли се двете, редът просто не се вижда и никой не разбира защо
     (същият шаблон като в buildOverdue). */
  const oneWin: Record<string, string[]> = {};
  for (const d of due) {
    if (d.isRec || d.carried) continue;
    const w = taskWindowDates(d.t);
    if (w.length) oneWin[d.t.id] = w;
  }
  const recWin: Record<string, string[]> = {};
  let recLo = bg.dateStr;
  for (const d of due) {
    if (!d.isRec || d.carried) continue;
    const w = recurringWindowDatesForISO(d.t, bg.dateStr, bg.weekdayIdx);
    if (!w.length) continue;
    recWin[d.t.id] = w;
    for (const x of w) if (x < recLo) recLo = x;
  }

  let comps: any[] = [];
  if (oneIds.length) {
    const { data } = await supabase.from('task_completions')
      .select('task_id,store_name,completion_date,status,postponed_to').in('task_id', oneIds);
    comps = comps.concat(data || []);
  }
  if (recIds.length) {
    /* Долната граница е НАЧАЛОТО на най-ранния прозорец, не днес: прозоречната
       постоянна задача може да е отметната в по-ранен свой ден. Без прозорци
       recLo === днес, тоест заявката е същата като досега.
       Това беше вторият, скрит дефект от същия клас: наборът вече влизаше само
       в деня на срока (recurringDueOnWeekday), но отметката се търсеше с
       eq.ДНЕС — тоест РЕВИЗИЯ 953, свършена в понеделник, пак получаваше
       напомняне в сряда. */
    const { data } = await supabase.from('task_completions')
      .select('recurring_task_id,store_name,completion_date,status,postponed_to')
      .in('recurring_task_id', recIds).gte('completion_date', recLo).lte('completion_date', bg.dateStr);
    comps = comps.concat(data || []);
  }

  /* „Свършено" тук е ВСЕКИ ред с днешна дата, без значение от статуса — така
     е било и преди отлагането с дата. Затова днешното явяване, пренесено
     ДРУГАДЕ, не се напомня без отделна проверка: пренесеният ред пази
     completion_date = днес и doneFor го брои. Отделна проверка по
     postponed_to би била мъртъв код (мутацията, която я изключва, не
     променя нищо — 12.09.2026). */
  /* Прозорец: отмятане на КОЙ ДА Е негов ден брои за „свършено" и спира
     напомнянето — свършена в понеделник е свършена, макар срокът да е в сряда.
     Без прозорец условието е дословно каквото беше. */
  const doneFor = (d: any, store: string) => {
    const win = d.carried ? null : (d.isRec ? recWin[d.t.id] : oneWin[d.t.id]);
    if (d.isRec) {
      return comps.some((c: any) => {
        if (c.recurring_task_id !== d.t.id || c.store_name !== store) return false;
        const cd = c.completion_date ? String(c.completion_date).slice(0, 10) : null;
        if (win) return !!cd && win.indexOf(cd) >= 0;
        /* БЕЗ прозорец условието е „днешна дата" и се пише ИЗРИЧНО. Дотук то
           идваше от самата заявка (eq.ДНЕС) и в JS нямаше проверка. Сега
           заявката тегли и по-ранни дни заради прозорците — без този ред
           непрозоречна задача, отметната вчера, би минала за свършена днес. */
        return cd === bg.dateStr;
      });
    }
    return comps.some((c: any) => {
      if (c.task_id !== d.t.id || c.store_name !== store) return false;
      const cd = c.completion_date ? String(c.completion_date).slice(0, 10) : null;
      if (win) return !!cd && win.indexOf(cd) >= 0;
      return !cd || cd === bg.dateStr;
    });
  };

  /* „Не се отнася за нас" — обектът не дължи задачата, значи не получава и
     напомняне за нея. Тегли се отделно: редът носи деня на ЗАЯВЯВАНЕТО, а
     заявките по-горе са по днешната дата/прозореца. */
  const naOne = await naStoresFor(supabase, 'task_id', oneIds, bg.dateStr, bg.weekdayIdx);
  const naRecD = await naStoresFor(supabase, 'recurring_task_id', recIds, bg.dateStr, bg.weekdayIdx);

  const byStore: Record<string, { slot: number; lines: string[]; items: any[] }> = {};
  for (const d of due) {
    const naHere = d.carried ? [] : ((d.isRec ? naRecD[d.t.id] : naOne[d.t.id]) || []);
    /* Пренесеното е дължимо САМО за обектите, които са го отложили. */
    const scope = (d.carried
      ? stores.filter(s => d.carried!.some((c: any) => c.store_name === s))
      : (Array.isArray(d.t.target_stores) && d.t.target_stores.length)
        ? stores.filter(s => d.t.target_stores.indexOf(s) >= 0)
        : stores).filter(s => naHere.indexOf(s) < 0);
    for (const s of scope) {
      if (d.isRec && recurringIsSkipped(d.t.id, s, skips)) continue;
      if (!d.carried && doneFor(d, s)) continue;
      if (!byStore[s]) byStore[s] = { slot: d.slot, lines: [], items: [] };
      byStore[s].lines.push(d.t.title + (d.isRec && d.t.due_time ? ' (до ' + String(d.t.due_time).slice(0, 5) + ')' : '') +
        (d.carried ? ' ⏱ пренесена' : ''));
      byStore[s].items.push({ title: d.t.title || '', isRec: d.isRec, carried: !!d.carried,
        dueTime: d.isRec && d.t.due_time ? String(d.t.due_time).slice(0, 5) : null, link: d.t.linked_module || null });
    }
  }

  const targets = Object.keys(byStore);
  if (!targets.length) return { skip: 'Всички обекти са отметнали задачите за този прозорец' };

  return { byStore: byStore, targets: targets, window: hhmm(nowMin) };
}

/* ──────────────── ТЕМА: ИЗТЕКЪЛ СРОК ─────────────── */
/* Огледало на today_deadlines, но сметката е НАПРЕД: там slotFor() вади
   LEAD_MINUTES преди часа на задачата, тук се прибавя GRACE_MINUTES след него.
   Прозорецът е същият (последните 15 минути), защото кронът бие на 15 минути
   и задача, чийто слот е паднал между две събуждания, иначе се пропуска.

   Разликата с today_deadlines не е само в знака:
   · там получателят е ОБЕКТЪТ (push по таг store_name) — „ти трябва да
     подадеш"; тук получателят е човекът, отметнат в report_groups на самата
     задача — „ето кой подаде и кой не";
   · там писмото е предупреждение, тук е отчет: носи коментарите и
     прикачените файлове, за да не се отваря порталът за всяко подаване.

   Само ПОСТОЯННИ задачи и само с due_time. Задача без час няма от какво да
   се отмери четвърт час, а еднократните от бюлетина нямат собствен час
   изобщо — за тях срокът е ден, не момент. */
async function buildDeadlinePassed(supabase: any, bg: ReturnType<typeof bgNow>) {
  const nowMin = bg.hours * 60 + bg.minutes;
  const winStart = nowMin - 15;
  const stores = await reportableStores(supabase);

  /* Изключванията за СЕДМИЦАТА НА ДНЕС. Изключена за всички → няма писмо;
     за обект → обектът не е нито „подал", нито „не е подал" (виж scope). */
  const skips = await loadSkipsForWeek(supabase, isoWeekOf(bg.dateStr));

  const { data: recsRaw3 } = await supabase
    .from('recurring_tasks').select('*').eq('active', true);
  /* Съдържанието за ДНЕШНАТА седмица (recurring_task_versions). */
  const dpMonday = plusDaysISO(bg.dateStr, -bg.weekdayIdx);
  const dpVersions = await loadRecurringVersions(supabase);
  const recs = recurringApplyVersions(recsRaw3 || [], dpVersions, dpMonday);

  const todayTasks = (recs || []).filter((t: any) =>
    !taskIsNotice(t) && recurringDueOnWeekday(t, bg.weekdayIdx) && minutesOf(t.due_time) !== null
    && !recurringIsSkipped(t.id, null, skips));

  const due: { t: any; slot: number; carried?: any[] }[] = [];
  for (const t of todayTasks) {
    const slot = (minutesOf(t.due_time) as number) + GRACE_MINUTES;
    if (slot > winStart && slot <= nowMin) due.push({ t: t, slot: slot });
  }

  /* ═══ ПРЕНЕСЕНИТЕ ЗА ДНЕС (task_completions.postponed_to = днес) ═══════
     Постоянна задача, пренесена за днес, но днес не е неин ден: влиза с
     обхват САМО отложилите обекти. Отметката ѝ е в самия пренесен ред.
     Днес ли е и неин ден — собственото ѝ явяване вече я покрива (решение 5). */
  const carried = (await loadCarriedTo(supabase, bg.dateStr)).filter((c: any) => !!c.recurring_task_id);
  const carriedIds = carried.map((c: any) => c.recurring_task_id)
    .filter((id: string, i: number, a: string[]) => a.indexOf(id) === i)
    .filter((id: string) => !todayTasks.some((t: any) => t.id === id));
  const poolRec = (recs || []).concat(recurringApplyVersions(await loadTasksByIds(supabase, 'recurring_tasks',
    carriedIds.filter((id: string) => !(recs || []).some((t: any) => t.id === id))), dpVersions, dpMonday));
  for (const id of carriedIds) {
    const t = poolRec.find((x: any) => x.id === id);
    if (!t || taskIsNotice(t) || minutesOf(t.due_time) === null || recurringIsSkipped(t.id, null, skips)) continue;
    const slot = (minutesOf(t.due_time) as number) + GRACE_MINUTES;
    if (slot > winStart && slot <= nowMin) {
      due.push({ t: t, slot: slot, carried: carried.filter((c: any) => c.recurring_task_id === id) });
    }
  }
  if (!due.length) {
    return { skip: 'Няма задачи с изтекъл срок в този прозорец (' + hhmm(Math.max(0, winStart)) + '–' + hhmm(nowMin) + ')' };
  }

  const ids = due.filter(d => !d.carried).map(d => d.t.id);
  let comps: any[] = [];
  if (ids.length) {
    const { data } = await supabase.from('task_completions')
      .select('recurring_task_id,store_name,status,comment,photos,files,postponed_to')
      .in('recurring_task_id', ids).eq('completion_date', bg.dateStr);
    comps = data || [];
  }

  /* Подало = status 'done'. Отложената задача НЕ е подадена — тя е точно
     обратното и мястото ѝ е в списъка „не са подали". */
  /* „🚫 Не се отнася за нас" — с ПРИЧИНАТА, защото тя влиза в самото писмо.
     Обектът излиза от scope: не е нито „подал", нито „не е подал". */
  const naRows = await naRowsFor(supabase, 'recurring_task_id',
    due.filter(d => !d.carried).map(d => d.t.id), bg.dateStr, bg.weekdayIdx);

  const entries: any[] = [];
  for (const d of due) {
    /* Изключените за седмицата обекти излизат от обхвата. Изключени ли са
       ВСИЧКИ в обхвата — scope е празен и писмо за задачата няма. */
    /* Пренесеното — само отложилите обекти. Днешното явяване, пренесено
       ДРУГАДЕ — обектът излиза от обхвата: не е „не са подали", денят му е
       друг. */
    const scope = (d.carried
      ? stores.filter(s => d.carried!.some((c: any) => c.store_name === s))
      : ((Array.isArray(d.t.target_stores) && d.t.target_stores.length)
          ? stores.filter(s => d.t.target_stores.indexOf(s) >= 0)
          : stores).filter(s => !(comps || []).some((x: any) =>
              x.recurring_task_id === d.t.id && x.store_name === s && taskIsMovedAway(x))))
      .filter(s => !recurringIsSkipped(d.t.id, s, skips));
    /* „Не се отнася за нас" — обектът излиза от обхвата: не е нито „подал",
       нито „не е подал". Причината пътува в entries и влиза в писмото. */
    const naHere = d.carried ? [] : (naRows[d.t.id] || []);
    const scopeNa = scope.filter(s => !naHere.some((n: any) => n.store === s));
    if (!scopeNa.length) continue;
    const submitted: any[] = [];
    const missing: string[] = [];
    for (const s of scopeNa) {
      /* Отметката на пренесеното е в самия пренесен ред, не в ред с днешна дата. */
      const c = (d.carried || comps || []).find((x: any) =>
        x.recurring_task_id === d.t.id && x.store_name === s && x.status === 'done');
      if (c) {
        submitted.push({
          store: s, comment: c.comment || '',
          photos: Array.isArray(c.photos) ? c.photos : [],
          files: Array.isArray(c.files) ? c.files : [],
        });
      } else {
        missing.push(s);
      }
    }
    /* „⏱ Отложили" — САМО за показване (v14). Отложилият вече е извън scope
       (taskIsMovedAway), тоест не е нито в „X от Y", нито в „Не са подали";
       тук само се изброява с датата и коментара. Същият обхват като горе —
       целеви обекти, без изключените и без „Не се отнася"; подал ли е обектът
       за деня, не е отложил. Пренесеното няма такъв ред. */
    const postponed = d.carried ? [] : (Array.isArray(d.t.target_stores) && d.t.target_stores.length
        ? stores.filter(s => d.t.target_stores.indexOf(s) >= 0) : stores)
      .filter(s => !recurringIsSkipped(d.t.id, s, skips) && !naHere.some((n: any) => n.store === s)
        && !submitted.some((x: any) => x.store === s)
        && !(comps || []).some((x: any) => x.recurring_task_id === d.t.id && x.store_name === s && x.status === 'done'))
      .map(s => (comps || []).find((x: any) =>
        x.recurring_task_id === d.t.id && x.store_name === s && x.status === 'postponed'))
      .filter((x: any) => !!x)
      .map((x: any) => ({ store: x.store_name, comment: x.comment || '', postponed_to: x.postponed_to || null }));
    entries.push({ task: d.t, slot: d.slot, submitted: submitted, missing: missing,
                   total: scopeNa.length, notApplicable: naHere, postponed: postponed });
  }

  if (!entries.length) return { skip: 'Никоя от задачите в прозореца няма обекти в обхвата си' };
  return { entries: entries, window: hhmm(nowMin) };
}

/* Получателите на ТАЗИ тема идват от report_groups НА ЗАДАЧАТА, не от
   notification_matrix. Матрицата описва кой получава тема, която важи за
   цялата верига; тук адресатът е поименен и се сменя от човека, който
   редактира задачата, без да пипа админския екран.

   Огледално на resolveRecipientsForTask() в report.js: 'user:<имейл>' е
   отделен човек, отметнат поименно във формата; всеки друг ключ е група и се
   разгъва през users.notify_groups.

   recurring_tasks НЯМАТ created_by (само bulletin_tasks имат), затова автор
   не се добавя — за разлика от overdue_tasks. */
function resolveTaskRecipients(task: any, users: any[]) {
  const byEmail: Record<string, boolean> = {};
  const out: { email: string; name: string }[] = [];
  /* Дедупликация по имейл, малки букви, ПЪРВОТО име печели — за да не зависи
     резултатът от реда на групите, когато човек е и в група, и поименно. */
  const add = (name: string, email: string) => {
    if (!email) return;
    const key = String(email).toLowerCase();
    if (byEmail[key]) return;
    byEmail[key] = true;
    out.push({ email: email, name: name || email });
  };

  for (const g of (Array.isArray(task.report_groups) ? task.report_groups : [])) {
    if (typeof g === 'string' && g.indexOf('user:') === 0) {
      const em = g.slice(5);
      const u = users.find((x: any) => String(x.email || '').toLowerCase() === em.toLowerCase());
      add(u ? (u.display_name || em) : em, em);
      continue;
    }
    for (const u of users) {
      const groups = Array.isArray(u.notify_groups) ? u.notify_groups : [];
      if (groups.indexOf(g) >= 0) add(u.display_name || u.email, u.email);
    }
  }
  return out;
}

/* ТРЕТО копие на същата преценка по разширение — след report.js и
   send-scheduled-report. Пренесена ДОСЛОВНО (само името е сменено), а
   идентичността на трите се заковава от tests/attachments-html-sync.test.js.
   Не я поправяй тук — поправя се в report.js и се пренася. */
function attachmentsHtml(photos, files){
  var att = (photos||[]).concat(files||[]);
  if (!att.length) return '';
  var h = '<div style="margin-top:5px;">';
  att.forEach(function(ph){
    var nm = ph.filename || ph.name || '';
    var ext = nm.indexOf('.')>=0 ? nm.split('.').pop().toLowerCase() : '';
    /* Без име не съдим — виж tcAttachHtml() в bulletin.js.
       Миниатюрата е ВРЪЗКА към същия URL: 44x44 в пощата е квадратче, по
       което се вижда, че има снимка, но не се вижда самата снимка. Размерът
       остава — по-голяма миниатюра разваля подредбата на писмото. */
    if (!nm || ['jpg','jpeg','png','gif','webp','heic','heif'].indexOf(ext) >= 0) {
      h += '<a href="'+escAttr(ph.url)+'" target="_blank"><img src="'+escAttr(ph.url)+'" style="width:44px;height:44px;object-fit:cover;border-radius:5px;border:1px solid #D8DEE9;margin-right:5px;"></a>';
    } else {
      h += '<a href="'+escAttr(ph.url)+'" style="display:inline-block;font-size:12px;color:#1E2761;text-decoration:none;border:1px solid #D8DEE9;border-radius:5px;padding:3px 8px;margin:0 5px 5px 0;">📄 '+esc(nm||'документ')+'</a>';
    }
  });
  return h + '</div>';
}

/* Едно писмо = една задача. Имената на обектите са ОБИКНОВЕН ТЕКСТ, без
   линк към ?store= : порталът разбира този параметър само за глобални роли и
   препраща към таб „Днес", тоест за регионален получател линкът мълчаливо не
   прави нищо. По-добре без линк, отколкото линк, който не води доникъде.

   dateStr е ПЕТИ параметър, а не поле на задачата: постоянната задача няма
   собствена дата — тя се явява всяка седмица и датата идва от деня, в който
   се смята (bg.dateStr). Четенето ѝ от глобална променлива би направило
   функцията нетестваема. */
function deadlinePassedHtmlFor(task: any, slot: number, submitted: any[], missing: string[], dateStr: string, notApplicable?: any[], postponed?: any[]) {
  const total = submitted.length + missing.length;
  let h = '<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:640px;">'
    + '<h2 style="margin:0 0 4px;font-size:18px;">' + esc(task.title) + '</h2>'
    + '<div style="font-size:12px;color:#6b7280;margin-bottom:12px;">Срок ' + esc(String(task.due_time).slice(0, 5))
    + ' · ' + esc(bgDate(dateStr)) + ' · проверено в ' + esc(hhmm(slot)) + '</div>'
    + '<div style="font-size:14px;font-weight:700;margin-bottom:10px;">Подадени: ' + submitted.length + ' от ' + total + ' обекта</div>';

  if (submitted.length) {
    h += '<div style="border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;margin-bottom:12px;">';
    for (const s of submitted) {
      h += '<div style="padding:9px 12px;border-bottom:1px solid #f1f5f9;">'
        + '<div style="font-size:13px;font-weight:700;color:#1E2761;">' + esc(s.store) + '</div>';
      if (s.comment) h += '<div style="font-size:12px;color:#4B5563;margin-top:2px;">💬 ' + esc(s.comment) + '</div>';
      h += attachmentsHtml(s.photos, s.files);
      h += '</div>';
    }
    h += '</div>';
  }

  if (missing.length) {
    h += '<div style="padding:10px 12px;background:#FDEEEA;border:1px solid #F3C6BA;border-radius:8px;">'
      + '<div style="font-size:13px;font-weight:700;color:#B4442E;margin-bottom:4px;">Не са подали:</div>'
      + '<div style="font-size:13px;color:#7f1d1d;line-height:1.6;">' + missing.map(esc).join('<br>') + '</div>'
      + '</div>';
  }

  /* „Не се отнася" — тези обекти ги НЯМА в „X от Y" горе. Без реда числото
     просто е по-малко и необяснимо, а точно причината е интересната част. */
  if (notApplicable && notApplicable.length) {
    h += '<div style="padding:10px 12px;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:8px;margin-top:10px;">'
      + '<div style="font-size:13px;font-weight:700;color:#4B5563;margin-bottom:4px;">🚫 Не се отнася (' + notApplicable.length + '):</div>'
      + '<div style="font-size:13px;color:#4B5563;line-height:1.6;">'
      + notApplicable.map((n: any) => esc(n.store) + ' — ' + esc(n.comment || 'без причина')).join('<br>')
      + '</div>'
      + '<div style="font-size:11px;color:#9CA3AF;margin-top:4px;font-style:italic;">Тези обекти не влизат в бройката по-горе.</div>'
      + '</div>';
  }

  /* „⏱ Отложили" (v14) — и те ги НЯМА в „X от Y"; коментарът е причината,
     заради която Миглена питаше (21.10.2026). Датата е дд.мм. */
  if (postponed && postponed.length) {
    h += '<div style="padding:10px 12px;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:8px;margin-top:10px;">'
      + '<div style="font-size:13px;font-weight:700;color:#4B5563;margin-bottom:4px;">⏱ Отложили (' + postponed.length + '):</div>'
      + '<div style="font-size:13px;color:#4B5563;line-height:1.6;">'
      + postponed.map((p: any) => esc(p.store) + ' → ' + esc(p.postponed_to ? bgDate(String(p.postponed_to)).slice(0, 5) : '?')
          + ' — ' + esc(p.comment || 'без коментар')).join('<br>')
      + '</div>'
      + '<div style="font-size:11px;color:#9CA3AF;margin-top:4px;font-style:italic;">Тези обекти не влизат в бройката по-горе.</div>'
      + '</div>';
  }

  h += '<div style="margin-top:14px;font-size:11px;color:#9aa4b2;">Автоматично известие · ТеМАХ Портал</div>';
  return h + '</div>';
}

/* ──────────────── ТЕМА: ИЗТИЧАЩИ ПРОМОЦИИ ─────────────── */
/* bulletin_promotions НЯМА target_stores — промоцията важи за цялата верига.
   Затова стесняване по обект НЕ се прави: push-ът тръгва към всички отчетни
   обекти наведнъж, с една OR-верига по таг store_name. pushToAll не върши
   работа — той хваща и Централния офис, и складовете.

   Два прозореца, нарочно с различна честота:
   · изтичащи ДНЕС — всеки ден;
   · изтичащи до 3 дни — САМО в понеделник. Промоция, която свършва в неделя,
     иначе би звъняла в четвъртък, петък и събота за едно и също нещо. */

/* n дни напред от гола дата 'YYYY-MM-DD', пак като низ. През UTC нарочно:
   датата няма час, тоест часова зона не участва и няма как да се измести
   с ден. Сравненията надолу са НИЗ с НИЗ — 'YYYY-MM-DD' се подрежда
   лексикографски. */
function plusDaysISO(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/* Заглавието на промоция за списъка. title е NOT NULL в схемата, но празен
   низ минава — затова има подредба от три стъпки. Ред НЕ се пропуска мълчаливо:
   по-добре „Промоция без заглавие" в известието, отколкото изчезнал ред, за
   който никой не разбира. */
/* Кратката форма [текст](адрес) се РАЗГЪВА до „текст (адрес)" — push-ът е чист
   текст и скобите излизаха сурови, докато на екрана същото описание минава
   през linkify() и е линк. Същото, което прави linkifyPlain() в shared.js.
   Адресът не се губи: в известие без линк човекът няма откъде да го вземе.
   Разгъването е ПРЕДИ отрязването на 60 знака, иначе срязан адрес излиза
   като текст. Отваря се само за http/https/mailto — иначе остава както е
   написано (същата преценка като linkSafeHref в shared.js). */
const BN_MD_LINK_RE = /\[([^\]\n]{1,120})\]\(([^)\s]{1,500})\)/g;
function bnPlainLinks(s: string): string {
  return s.replace(BN_MD_LINK_RE, (whole: string, label: string, url: string) =>
    /^(https?:\/\/|mailto:)/i.test(url) ? label + ' (' + url + ')' : whole);
}
function promoLabel(p: any): string {
  const t = String(p.title || '').trim();
  if (t) return t;
  const d = bnPlainLinks(String(p.description || '').trim());
  if (d) return d.length > 60 ? d.slice(0, 60) + '…' : d;
  return 'Промоция без заглавие';
}

function promoSort(a: any, b: any): number {
  const ea = String(a.end_date || ''), eb = String(b.end_date || '');
  if (ea !== eb) return ea.localeCompare(eb);
  return promoLabel(a).localeCompare(promoLabel(b));
}

async function buildPromoExpiring(supabase: any, bg: ReturnType<typeof bgNow>) {
  const { data: promos } = await supabase
    .from('bulletin_promotions')
    .select('id,title,description,department,start_date,end_date,active,created_by')
    .eq('active', true);

  const horizon = plusDaysISO(bg.dateStr, 3);
  const today: any[] = [];
  const soon: any[] = [];

  for (const p of (promos || [])) {
    const end = p.end_date ? String(p.end_date).slice(0, 10) : '';
    if (!end) continue;
    if (end === bg.dateStr) { today.push(p); continue; }
    if (end > bg.dateStr && end <= horizon) soon.push(p);
  }
  today.sort(promoSort);
  soon.sort(promoSort);

  /* Списъкът „до 3 дни" влиза само в понеделник — виж бележката горе. */
  const isMonday = bg.dow === 'mon';
  const ahead = isMonday ? soon : [];

  if (!today.length && !ahead.length) {
    return {
      skip: 'Няма промоции, изтичащи днес' +
        (isMonday ? ' или до 3 дни' : ' (списъкът до 3 дни върви само в понеделник)'),
    };
  }

  return { today: today, ahead: ahead, isMonday: isMonday, horizon: horizon };
}

/* Текстът за push — нов ред на промоция, без HTML. */
function promoPushText(today: any[], ahead: any[]): string {
  const lines: string[] = [];
  if (today.length) {
    lines.push('Изтичат ДНЕС:');
    today.forEach((p) => lines.push('· ' + promoLabel(p)));
  }
  if (ahead.length) {
    if (lines.length) lines.push('');
    lines.push('До 3 дни:');
    ahead.forEach((p) => lines.push('· ' + promoLabel(p) + ' (до ' + bgDate(String(p.end_date)) + ')'));
  }
  return lines.join('\n');
}

function promoHtmlFor(today: any[], ahead: any[], bg: any) {
  const block = (heading: string, list: any[], color: string, withDate: boolean) => {
    if (!list.length) return '';
    return '<div style="margin-bottom:14px;border:1px solid #e5e7eb;border-radius:8px;padding:11px 13px;">'
      + '<div style="font-weight:700;font-size:14.5px;color:' + color + ';margin-bottom:6px;">' + esc(heading) + '</div>'
      /* Отделът НЕ се показва на реда, и това е нарочно. В цялата база
         bulletin_promotions.department има ЕДНА-ЕДИНСТВЕНА стойност — 'all'
         за всичките 46 записа, нула NULL (проверено със SQL на 28.08.2026).
         Тоест на всеки ред в писмото излизаше „· all": суров ключ, който не
         различава нищо и само шуми.
         Ако четеш това като „липсва информация за отдела" — липсва я в
         ДАННИТЕ, не в кода, и връщането на реда не я добавя. Върни го чак
         когато колоната наистина носи повече от една стойност.
         Колоната не се пипа: ползва се другаде и махането ѝ е отделно
         решение. Затова остава и в select= на buildPromoExpiring. */
      + list.map((p) =>
          '<div style="font-size:13px;line-height:1.8;">· ' + esc(promoLabel(p))
          + (withDate ? ' <span style="color:#9ca3af;">до ' + esc(bgDate(String(p.end_date))) + '</span>' : '')
          + '</div>').join('')
      + '</div>';
  };

  return '<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:640px;">'
    + '<h2 style="margin:0 0 4px;font-size:19px;color:#b45309;">Изтичащи промоции</h2>'
    + '<div style="font-size:13px;color:#6b7280;margin-bottom:14px;">' + esc(bgDate(bg.dateStr))
    + ' — промоции, чийто срок изтича.</div>'
    + block('Изтичат днес', today, '#b91c1c', false)
    + block('До 3 дни', ahead, '#b45309', true)
    + '<div style="font-size:12px;color:#6b7280;margin-top:14px;">'
    + 'Промоцията важи за цялата верига — списъкът не е стеснен по обект.</div>'
    + '<div style="margin-top:12px;"><a href="' + PORTAL_URL + '" '
    + 'style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;'
    + 'font-size:13px;font-weight:600;padding:10px 18px;border-radius:6px;">Отвори портала</a></div>'
    + '<div style="font-size:11px;color:#9ca3af;margin-top:18px;">ТеМАХ Портал</div></div>';
}

/* v23: ТАВАН на изходящите обаждания към resend-email. Supabase брои
   обажданията функция → функция в една верига (trace); 17.11 и 18.11 след ~30
   POST-а за минута всяко следващо fetch ХВЪРЛЯ RateLimitError („Rate limit
   exceeded for trace … Retry after 39698ms"). postSendFn: при RateLimitError
   (или отговор 429) изчаква колкото казва грешката (retryAfterMs / „Retry
   after N ms" / Retry-After, най-много SEND_RETRY_MAX_MS) и опитва ОЩЕ ВЕДНЪЖ
   — без цикъл. Изчакване, което би минало SEND_RETRY_BUDGET_MS от началото на
   пускането, не се прави: wall clock на функцията е 150 с (Free; 400 с на
   платен план), а request idle timeout — 150 с; 100 с бюджет + едно изчакване
   до 45 с остават под тях. Друга грешка или неуспешен втори опит → null
   (неуспех), никога изключение навън.
   v22: fetch, който ХВЪРЛЯ (мрежова грешка), е неуспешно писмо (false), не
   изключение — 17.11 изключението спря цялото пускане. */
const SEND_RETRY_MAX_MS = 45000;
const SEND_RETRY_BUDGET_MS = 100000;
let RUN_T0 = Date.now();

function rateLimitWaitMs(e: any): number | null {
  if (!e) return null;
  const msg = String((e && e.message) || e);
  if (e.name !== 'RateLimitError' && !/rate limit exceeded/i.test(msg)) return null;
  let ms = Number(e.retryAfterMs);
  if (!(ms > 0)) { const m = /retry after\s*(\d+)\s*ms/i.exec(msg); ms = m ? Number(m[1]) : SEND_RETRY_MAX_MS; }
  return Math.min(ms, SEND_RETRY_MAX_MS);
}

function retryAfterHeaderMs(res: any): number {
  const h = res && res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : null;
  const sec = Number(h);
  return Math.min(sec > 0 ? sec * 1000 : SEND_RETRY_MAX_MS, SEND_RETRY_MAX_MS);
}

async function postSendFn(payload: unknown, label: string): Promise<Response | null> {
  const once = () => fetch(SEND_FN_URL, { method: 'POST', headers: SEND_HEADERS, body: JSON.stringify(payload) });
  let wait: number;
  try {
    const res = await once();
    if (res.status !== 429) return res;
    wait = retryAfterHeaderMs(res);
  } catch (e) {
    const w = rateLimitWaitMs(e);
    if (w === null) { console.error(label + ': ' + ((e as Error).message || String(e))); return null; }
    wait = w;
  }
  if (Date.now() - RUN_T0 + wait > SEND_RETRY_BUDGET_MS) {
    console.error(label + ': таван, без повторен опит (' + wait + ' ms над бюджета на пускането)');
    return null;
  }
  console.error(label + ': таван — повторен опит след ' + wait + ' ms');
  await new Promise((r) => setTimeout(r, wait));
  try { return await once(); }
  catch (e) { console.error(label + ' (повторен опит): ' + ((e as Error).message || String(e))); return null; }
}

async function sendEmail(to: string | string[], subject: string, html: string) {
  const res = await postSendFn({ type: 'email', to: to, subject: subject, html: html },
    'resend-email fetch (' + (Array.isArray(to) ? to.join(', ') : to) + ')');
  if (!res) return false;
  if (!res.ok) { console.error('resend-email HTTP ' + res.status + ': ' + (await res.text().catch(() => ''))); }
  return res.ok;
}

async function sendPushFilters(filters: unknown[], title: string, message: string, url?: string) {
  const payload: Record<string, unknown> = { type: 'push', title: title, message: message, filters: filters };
  if (url) payload.url = url;
  const res = await postSendFn(payload, 'push fetch');
  if (!res) return false;
  if (!res.ok) { console.error('push HTTP ' + res.status + ': ' + (await res.text().catch(() => ''))); }
  return res.ok;
}

async function sendPushToPeople(names: string[], title: string, message: string) {
  if (!names.length) return false;
  const filters: unknown[] = [];
  names.forEach((n, i) => {
    if (i > 0) filters.push({ operator: 'OR' });
    filters.push({ field: 'tag', key: 'display_name', relation: '=', value: n });
  });
  return await sendPushFilters(filters, title, message);
}

async function runOverdueTasks(supabase: any, topic: any, bg: any, dryRun: boolean) {
  const built = await buildOverdueTasks(supabase, bg);
  if ((built as any).skip) {
    return { topic: topic.key, skipped: (built as any).skip, recipients: 0 };
  }
  const items = (built as any).items;
  const bulletin = (built as any).bulletin;
  const taskStats = (built as any).taskStats;

  const all = await resolveRecipients(supabase, topic.key);

  const creatorNames: string[] = [];
  for (const tid of Object.keys(taskStats)) {
    const c = taskStats[tid].createdBy;
    if (c && creatorNames.indexOf(c) < 0) creatorNames.push(c);
  }
  if (creatorNames.length) {
    const { data: cu } = await supabase
      .from('users').select('email,display_name,assigned_stores')
      .eq('active', true).in('display_name', creatorNames);
    for (const u of (cu || [])) {
      if (!u.email) continue;
      const tag = 'creator:' + u.display_name;
      const ex = all.find((r: Recipient) => String(r.email).toLowerCase() === String(u.email).toLowerCase());
      if (ex) { if (ex.groups.indexOf(tag) < 0) ex.groups.push(tag); }
      else {
        all.push({
          email: u.email, name: u.display_name, channel: 'email', scope: 'own_tasks',
          groups: [tag], stores: Array.isArray(u.assigned_stores) ? u.assigned_stores : [],
        });
      }
    }
  }

  const planned: any[] = [];
  const pushNames: string[] = [];
  for (const r of all) {
    const mine = filterItemsFor(r, items);
    if (!mine.length) continue;
    planned.push({ email: r.email, name: r.name, channel: r.channel, scope: r.scope, groups: r.groups, redove: mine.length });
    if (r.channel === 'push' || r.channel === 'both') pushNames.push(r.name);
  }

  const subject = 'ТеМАХ — Незавършени задачи (' + bgDate(bg.dateStr) + ')';
  if (dryRun) {
    return { topic: topic.key, dry_run: true, subject: subject, items: items.length, recipients: planned.length, planned: planned };
  }

  let sent = 0, failed = 0;
  for (const r of all) {
    const mine = filterItemsFor(r, items);
    if (!mine.length) continue;
    if (r.channel === 'email' || r.channel === 'both') {
      const to = topic.test_email ? topic.test_email : r.email;
      const html = (topic.test_email
        ? '<div style="font-family:Arial;background:#fef3c7;padding:8px 10px;border-radius:6px;margin-bottom:10px;font-size:12px;">ТЕСТОВ РЕЖИМ — предназначено за ' + esc(r.name) + ' &lt;' + esc(r.email) + '&gt;</div>'
        : '') + overdueHtmlFor(mine, bulletin, taskStats, r.scope !== 'all');
      const ok = await sendEmail(to, subject, html);
      if (ok) { sent++; } else { failed++; }
    }
  }
  if (pushNames.length && !topic.test_email) {
    await sendPushToPeople(pushNames, 'Незавършени задачи', 'Има задачи с изтекъл срок — виж таб Днес.');
  }

  await supabase.from('notification_topics').update({
    last_run_at: new Date().toISOString(),
    last_recipients: planned.length,
    last_status: (failed ? 'ГРЕШКА: ' : 'ok: ') + sent + ' писма, ' + failed + ' неуспешни, ' + items.length + ' реда',
  }).eq('key', topic.key);

  return { topic: topic.key, sent_emails: sent, failed_emails: failed, recipients: planned.length, items: items.length, test_email: topic.test_email || null };
}

async function runTodayDeadlines(supabase: any, topic: any, bg: any, dryRun: boolean) {
  const built = await buildTodayDeadlines(supabase, bg);
  if ((built as any).skip) {
    return { topic: topic.key, skipped: (built as any).skip, recipients: 0 };
  }
  const byStore = (built as any).byStore;
  const targets: string[] = (built as any).targets;

  const planned = targets.map(s => ({ store: s, slot: hhmm(byStore[s].slot), zadachi: byStore[s].lines.length, lines: byStore[s].lines }));

  if (dryRun) {
    return { topic: topic.key, dry_run: true, window: (built as any).window, recipients: planned.length, planned: planned };
  }

  /* Тестовият режим при push тема не праща push — праща ЕДИН имейл със
     списък кой какво би получил. */
  if (topic.test_email) {
    let html = '<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:640px;">'
      + '<div style="background:#fef3c7;padding:8px 10px;border-radius:6px;margin-bottom:10px;font-size:12px;">ТЕСТОВ РЕЖИМ — това щеше да тръгне като push до обектите</div>'
      + '<h2 style="margin:0 0 10px;font-size:18px;">Напомняне до обекта · ' + esc((built as any).window) + '</h2>';
    for (const p of planned) {
      html += '<div style="margin-bottom:10px;border:1px solid #e5e7eb;border-radius:8px;padding:9px 12px;">'
        + '<div style="font-weight:700;font-size:14px;">' + esc(p.store) + ' — ' + esc(deadlinesTitle(p.lines.length)) + '</div>'
        + '<div style="font-size:13px;line-height:1.6;">' + p.lines.map(esc).join('<br>') + '</div></div>';
    }
    html += '</div>';
    const ok = await sendEmail(topic.test_email, 'ТеМАХ — напомняне до обекта (тест)', html);
    /* И в тестов режим се записва кога е тръгнало — иначе темата
       изглежда като никога неработила. */
    await supabase.from('notification_topics').update({
      last_run_at: new Date().toISOString(),
      last_recipients: planned.length,
      last_status: (ok ? 'ok (тест): ' : 'ГРЕШКА (тест): ') + planned.length + ' обекта',
    }).eq('key', topic.key);
    return { topic: topic.key, test_email: topic.test_email, recipients: planned.length, sent: ok ? 1 : 0 };
  }

  let sent = 0, failed = 0, skipped = 0;
  for (const store of targets) {
    const slot = byStore[store].slot;
    const refKey = bg.dateStr + ':' + store + ':' + hhmm(slot);
    const ins = await supabase.from('notification_log')
      .insert({ topic_key: topic.key, ref_key: refKey, detail: byStore[store].lines.length + ' задачи' });
    if (ins.error) { skipped++; continue; }

    const ok = await sendPushFilters(
      [{ field: 'tag', key: 'store_name', relation: '=', value: store }],
      deadlinesTitle(byStore[store].lines.length),
      byStore[store].lines.join('\n'));
    if (ok) { sent++; } else {
      failed++;
      await supabase.from('notification_log').delete()
        .eq('topic_key', topic.key).eq('ref_key', refKey);
    }
  }

  await supabase.from('notification_topics').update({
    last_run_at: new Date().toISOString(),
    last_recipients: sent,
    last_status: (failed ? 'ГРЕШКА: ' : 'ok: ') + sent + ' обекта, ' + failed + ' неуспешни, ' + skipped + ' вече пратени',
  }).eq('key', topic.key);

  return { topic: topic.key, sent: sent, failed: failed, already_sent: skipped, window: (built as any).window };
}

async function runDeadlinePassed(supabase: any, topic: any, bg: any, dryRun: boolean) {
  const built = await buildDeadlinePassed(supabase, bg);
  if ((built as any).skip) {
    return { topic: topic.key, skipped: (built as any).skip, recipients: 0 };
  }
  const entries: any[] = (built as any).entries;

  /* Един прочит на users за всички задачи в прозореца — resolveTaskRecipients
     разгъва групите срещу този списък, а не срещу нова заявка на задача. */
  const { data: users } = await supabase
    .from('users').select('email,display_name,notify_groups').eq('active', true);

  const planned: any[] = [];
  for (const e of entries) {
    const to = resolveTaskRecipients(e.task, users || []);
    e.to = to;
    if (!to.length) continue;
    planned.push({
      task: e.task.title, slot: hhmm(e.slot),
      podadeni: e.submitted.length, ot: e.total,
      ne_sa_podali: e.missing, otlozhili: (e.postponed || []).map((p: any) => p.store),
      poluchateli: to.map((r: any) => r.email),
    });
  }

  if (dryRun) {
    return {
      topic: topic.key, dry_run: true, window: (built as any).window,
      zadachi: entries.length, recipients: planned.length, planned: planned,
    };
  }

  let sent = 0, failed = 0, skipped = 0;
  for (const e of entries) {
    if (!e.to.length) continue;
    const subject = 'ТеМАХ — ' + e.task.title + ' (' + bgDate(bg.dateStr) + ')';
    const refKey = bg.dateStr + ':' + e.task.id + ':' + hhmm(e.slot);
    const ins = await supabase.from('notification_log')
      .insert({ topic_key: topic.key, ref_key: refKey, detail: e.submitted.length + ' от ' + e.total + ' обекта' });
    if (ins.error) { skipped++; continue; }

    const body = deadlinePassedHtmlFor(e.task, e.slot, e.submitted, e.missing, bg.dateStr, e.notApplicable, e.postponed);
    let okAny = false;
    for (const r of e.to) {
      const dest = topic.test_email ? topic.test_email : r.email;
      const html = (topic.test_email
        ? '<div style="font-family:Arial;background:#fef3c7;padding:8px 10px;border-radius:6px;margin-bottom:10px;font-size:12px;">ТЕСТОВ РЕЖИМ — предназначено за ' + esc(r.name) + ' &lt;' + esc(r.email) + '&gt;</div>'
        : '') + body;
      const ok = await sendEmail(dest, subject, html);
      if (ok) { sent++; okAny = true; } else { failed++; }
    }

    /* Нищо не е излязло за тази задача — редът се маха, за да се опита пак
       при следващото събуждане на крона. Същото като в runTodayDeadlines. */
    if (!okAny) {
      await supabase.from('notification_log').delete()
        .eq('topic_key', topic.key).eq('ref_key', refKey);
    }
  }

  await supabase.from('notification_topics').update({
    last_run_at: new Date().toISOString(),
    last_recipients: sent,
    last_status: (failed ? 'ГРЕШКА: ' : 'ok: ') + sent + ' писма, ' + failed + ' неуспешни, ' + skipped + ' вече пратени',
  }).eq('key', topic.key);

  return {
    topic: topic.key, sent_emails: sent, failed_emails: failed, already_sent: skipped,
    zadachi: entries.length, window: (built as any).window, test_email: topic.test_email || null,
  };
}

async function runPromoExpiring(supabase: any, topic: any, bg: any, dryRun: boolean) {
  const built = await buildPromoExpiring(supabase, bg);
  if ((built as any).skip) {
    return { topic: topic.key, skipped: (built as any).skip, recipients: 0 };
  }
  const todayList: any[] = (built as any).today;
  const aheadList: any[] = (built as any).ahead;

  const title = '⚠️ Изтичащи промоции';
  const subject = 'ТеМАХ — Изтичащи промоции (' + bgDate(bg.dateStr) + ')';
  const pushText = promoPushText(todayList, aheadList);
  const html = promoHtmlFor(todayList, aheadList, bg);

  const stores = await reportableStores(supabase);
  /* Само каналите с имейл — матрицата дава на store: push, на controlling:
     email. Получател с 'both' влиза и в двете, затова е тук И в push-а. */
  const all = await resolveRecipients(supabase, topic.key);
  const mailTo = all.filter((r: Recipient) => r.channel === 'email' || r.channel === 'both');

  if (dryRun) {
    return {
      topic: topic.key, dry_run: true, date: bg.dateStr,
      dnes: todayList.length, do_3_dni: aheadList.length,
      push_stores: stores.length, emails: mailTo.map((r: Recipient) => r.email),
      recipients: stores.length + mailTo.length,
    };
  }

  /* Тестов режим: всичко отива на един адрес и push НЕ тръгва — същото
     правило като при today_deadlines. */
  if (topic.test_email) {
    const testHtml = '<div style="font-family:Arial;background:#fef3c7;padding:8px 10px;border-radius:6px;margin-bottom:10px;font-size:12px;">'
      + 'ТЕСТОВ РЕЖИМ — push щеше да тръгне до ' + stores.length + ' обекта, имейл до '
      + esc(mailTo.map((r: Recipient) => r.email).join(', ') || '—') + '</div>' + html;
    const ok = await sendEmail(topic.test_email, subject + ' (тест)', testHtml);
    await supabase.from('notification_topics').update({
      last_run_at: new Date().toISOString(),
      last_recipients: stores.length + mailTo.length,
      last_status: (ok ? 'ok (тест): ' : 'ГРЕШКА (тест): ') + todayList.length + ' днес, ' + aheadList.length + ' до 3 дни',
    }).eq('key', topic.key);
    return { topic: topic.key, test_email: topic.test_email, recipients: stores.length + mailTo.length, sent: ok ? 1 : 0 };
  }

  /* Дедупликация за целия ден — един ref_key, защото известието е ЕДНО за
     цялата верига, не по обект както при today_deadlines. */
  const refKey = bg.dateStr;
  const ins = await supabase.from('notification_log')
    .insert({ topic_key: topic.key, ref_key: refKey, detail: todayList.length + ' днес, ' + aheadList.length + ' до 3 дни' });
  if (ins.error) {
    return { topic: topic.key, skipped: 'Вече изпратено за ' + refKey, recipients: 0 };
  }

  let pushOk = false, sentMail = 0, failed = 0;

  if (stores.length) {
    /* Една OR-верига, едно известие — не по едно на обект. */
    const filters: unknown[] = [];
    stores.forEach((s: string, i: number) => {
      if (i > 0) filters.push({ operator: 'OR' });
      filters.push({ field: 'tag', key: 'store_name', relation: '=', value: s });
    });
    pushOk = await sendPushFilters(filters, title, pushText);
    if (!pushOk) failed++;
  }

  for (const r of mailTo) {
    const ok = await sendEmail(r.email, subject, html);
    if (ok) { sentMail++; } else { failed++; }
  }

  /* Нищо не е излязло — редът в notification_log се маха, за да се опита пак.
     И last_run_at НЕ се пише: за разлика от today_deadlines тази тема не е в
     WINDOWED_TOPICS, тоест isDue() я спира за целия ден, щом веднъж има
     днешна дата в last_run_at. Записан last_run_at при пълен провал би
     обезсмислил изтриването на реда — следващото събуждане на крона в
     прозореца 08:30-08:45 нямаше да опита изобщо. */
  const anythingOut = pushOk || sentMail > 0;
  if (!anythingOut) {
    await supabase.from('notification_log').delete()
      .eq('topic_key', topic.key).eq('ref_key', refKey);
    await supabase.from('notification_topics').update({
      last_status: 'ГРЕШКА: нищо не тръгна (' + failed + ' неуспешни) — ще се опита пак',
    }).eq('key', topic.key);
    return { topic: topic.key, sent_push: false, sent_emails: 0, failed: failed, retry: true };
  }

  await supabase.from('notification_topics').update({
    last_run_at: new Date().toISOString(),
    last_recipients: (pushOk ? stores.length : 0) + sentMail,
    last_status: (failed ? 'ГРЕШКА: ' : 'ok: ') + (pushOk ? stores.length : 0) + ' обекта, '
      + sentMail + ' писма, ' + failed + ' неуспешни',
  }).eq('key', topic.key);

  return {
    topic: topic.key, sent_push: pushOk, push_stores: pushOk ? stores.length : 0,
    sent_emails: sentMail, failed: failed,
    dnes: todayList.length, do_3_dni: aheadList.length,
  };
}

/* ─────── ТЕМА: ТОВАРНИ ЛИСТИ, НЕПРИЕТИ 2 РАБОТНИ ДНИ ────────────
   Пакет Б по товарните листи. Изпращането и приключването се известяват от
   БРАУЗЪРА (loading.js) — зад тях стои човешко действие. Това тук е другият
   случай: лист, който стои изпратен и НИКОЙ не го е пипнал. Няма събитие, на
   което да се закачи, значи мястото му е в крона.

   КРИТЕРИЙ: status='sent' И поне LOADING_PENDING_WORKDAYS (2) работни дни
   СЛЕД датата на изпращане И поне един ред за обекта, който е
   received=false И missing=false И wrong_store is null.

   РАБОТНИ ДНИ (v33, решение на Тенчо 17.12.2026; до тогава 48 календарни
   часа — лист от петък излизаше в понеделник): броят се дните СЛЕД
   българската дата на sent_at до днешната българска дата (bg.dateStr),
   без събота, неделя и официалните празници (isBgWorkday — с пренасянето от
   уикенд). Петък → вторник; сряда 23.12.2026 → сряда 30.12.2026 (24, 25,
   26 и пренесеният 28.12 са празници — вторник 29.12 е едва 1). Двете
   дати са по Europe/Sofia (bgNow), не UTC — функцията върви в UTC и лист,
   изпратен в 00:30 българско, е от българската дата. Заявката е широка
   (status='sent', ~20 листа), филтърът е в кода (loadingWorkdaysSince).

   Защо трите условия по реда: „неполучен" НЕ е същото като „чакащ".
   Обектът, който е заявил липса, вече се е произнесъл — камионът няма да я
   донесе и напомнянето не иска нищо от него. Същото е „🔀 За друг обект"
   (wrong_store, от 17.11.2026): стоката е пристигнала, но е за друг обект —
   редът е обработен и чака склада, не обекта. Само `received=false` би
   напомняло вечно за редове, по които въпросът е решен. Същото правило като
   llHandled() (loading.js) и notifLoadingListsPending() (notifications.js);
   синхронът е заковано в tests/bulletin-notify-loading-pending.test.js
   (v25, 19.11.2026 — дотогава wrong_store не се гледаше тук).

   ЕДНО НАПОМНЯНЕ НА ЛИСТ НА ОБЕКТ, не всеки ден: ref_key е
   list_id + '|' + store_name. Без това кронът би удрял всеки ден, докато
   листът не бъде приет — а лист, забравен за две седмици, е един проблем,
   не четиринайсет. Дублирането се пази от unique (topic_key, ref_key) в
   notification_log; insert-ът се прави ПРЕДИ изпращането и се ТРИЕ, ако
   нищо не е излязло — същият ред като в runTodayDeadlines. */

const LOADING_PENDING_WORKDAYS = 2;

/* Работни дни СЛЕД българската дата на sent_at до todayISO (bg.dateStr).
   Същият ден → 0; петък → понеделник 1; петък → вторник 2. */
function loadingWorkdaysSince(sentAt: string, todayISO: string): number {
  if (!sentAt || !todayISO) return 0;
  const t = new Date(sentAt);
  if (isNaN(t.getTime())) return 0;
  const sentDay = bgNow(t).dateStr;
  if (sentDay >= todayISO) return 0;
  return reportWorkdaysBetween(soiDay(sentDay), soiDay(todayISO));
}

async function buildLoadingListsPending(supabase: any, bg: ReturnType<typeof bgNow>) {
  const { data: allSent } = await supabase
    .from('loading_lists')
    .select('id,warehouse,list_date,sent_at,executed_by')
    .eq('status', 'sent');

  const lists = (allSent || []).filter((l: any) =>
    loadingWorkdaysSince(l.sent_at, bg.dateStr) >= LOADING_PENDING_WORKDAYS);

  if (!lists.length) {
    return { skip: 'Няма изпратени товарни листи отпреди ' + LOADING_PENDING_WORKDAYS + ' и повече работни дни' };
  }

  const ids = lists.map((l: any) => l.id);
  const { data: rows } = await supabase
    .from('loading_list_items')
    .select('id,list_id,store_name,kind,pallet_no,pallet_total,purchase_doc,position')
    .in('list_id', ids)
    .eq('received', false)
    .eq('missing', false)
    .is('wrong_store', null);

  if (!rows || !rows.length) {
    return { skip: 'Няма неприети редове по тези листи' };
  }

  const byList: Record<string, any> = {};
  for (const l of lists) byList[l.id] = l;

  /* Един запис на ДВОЙКАТА лист+обект: напомнянето е за „твоята част от този
     лист", а не за листа като цяло — обектите по него са различни хора. */
  const byKey: Record<string, any> = {};
  for (const r of rows) {
    const store = r.store_name || '';
    if (!store) continue;
    const l = byList[r.list_id];
    if (!l) continue;
    const key = r.list_id + '|' + store;
    if (!byKey[key]) {
      byKey[key] = {
        ref_key: key, list_id: r.list_id, store: store,
        warehouse: l.warehouse || '', list_date: l.list_date,
        sent_at: l.sent_at, executed_by: l.executed_by || '', rows: [],
        groups: [] as string[],
      };
    }
    byKey[key].rows.push(r);
  }

  const entries = Object.keys(byKey).map(k => byKey[k]);
  if (!entries.length) return { skip: 'Няма неприети редове по тези листи' };

  /* Най-старите отгоре — това е редът, по който човек ги подкарва. */
  entries.sort((a, b) => String(a.sent_at || '').localeCompare(String(b.sent_at || '')));
  for (const e of entries) e.rows.sort((a: any, b: any) => (a.position || 0) - (b.position || 0));

  return { entries: entries, workdays: LOADING_PENDING_WORKDAYS, lists: lists.length };
}

/* Като llKindLabel() + LL_KIND_WORD в loading.js (v25): номерираните видове
   с „N от M", без номер — само думата. Непознат вид — суровият ключ, както
   досега. Синхронът с портала е заковано в теста. */
const LOADING_KIND_WORD: Record<string, string> = { pallet: 'палет', oversize: 'извънгабаритен', roll: 'руло' };
function loadingUnitLabel(r: any): string {
  const w = LOADING_KIND_WORD[r.kind];
  if (w) {
    return (r.pallet_no && r.pallet_total)
      ? w + ' ' + r.pallet_no + ' от ' + r.pallet_total
      : w;
  }
  if (r.kind === 'bulk') return 'насип';
  return String(r.kind || '—');
}

function loadingPendingHtmlFor(entries: any[], bg: ReturnType<typeof bgNow>) {
  let h = '<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:640px;">'
    + '<h2 style="margin:0 0 4px;font-size:19px;color:#b45309;">Неприети товарни листи</h2>'
    + '<div style="font-size:13px;color:#6b7280;margin-bottom:14px;">'
    + esc(bgDate(bg.dateStr)) + ' — изпратени преди повече от ' + LOADING_PENDING_WORKDAYS
    + ' работни дни и още неотметнати. Ред, отбелязан като „неполучен" или „за друг обект", НЕ влиза тук.</div>';

  for (const e of entries) {
    const d = loadingWorkdaysSince(e.sent_at, bg.dateStr);
    h += '<div style="margin-bottom:12px;border:1px solid #e5e7eb;border-left:3px solid #d97706;'
      + 'border-radius:8px;padding:9px 12px;">'
      + '<div style="font-weight:700;font-size:14px;">' + esc(e.store)
      + ' — ' + esc(e.warehouse) + ' · ' + esc(bgDate(String(e.list_date || '')))
      + '</div>'
      + '<div style="font-size:11.5px;color:#6b7280;margin-bottom:5px;">изпратен преди '
      + d + (d === 1 ? ' работен ден' : ' работни дни') + ' · ' + e.rows.length
      + (e.rows.length === 1 ? ' неотметнат ред' : ' неотметнати реда') + '</div>'
      + '<div style="font-size:12.5px;line-height:1.55;">';
    for (const r of e.rows) {
      h += '• ' + esc(loadingUnitLabel(r))
        + (r.purchase_doc ? ' · стокова ' + esc(r.purchase_doc) : '') + '<br>';
    }
    h += '</div></div>';
  }

  h += '<div style="font-size:12px;color:#6b7280;margin-top:14px;">'
    + 'Отметни ги в Транспорт → Товарни листи: „✅ Получено", „⛔ Неполучено" или „🔀 За друг обект".</div>'
    + '<div style="margin-top:12px;"><a href="' + PORTAL_URL + '" '
    + 'style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;'
    + 'font-size:13px;font-weight:600;padding:10px 18px;border-radius:6px;">Отвори портала</a></div>'
    + '<div style="font-size:11px;color:#9ca3af;margin-top:18px;">ТеМАХ Портал</div></div>';
  return h;
}

/* Получателите са ДВА слоя:
   1) самият обект — активните му потребители, изведени от реда. Те получават
      винаги; напомнянето е адресирано до тях и матрица за това не се чака.
   2) матрицата през resolveRecipients() — контролинг, регионални, ЦО. Така
      наблюдаващите се включват от Администрация → Известия, без код.
   Слой 2 се стеснява по scope: „own_stores" вижда само своите обекти. */
function loadingScopeFilter(r: Recipient, entries: any[]) {
  if (r.scope === 'all') return entries;
  /* own_tasks няма смисъл за товарен лист — той няма автор-задача. Държи се
     като own_stores, вместо да отреже човека до нула редове мълчаливо. */
  return entries.filter(e => r.stores.length && r.stores.indexOf(e.store) >= 0);
}

async function runLoadingListsPending(supabase: any, topic: any, bg: any, dryRun: boolean) {
  const built = await buildLoadingListsPending(supabase, bg);
  if ((built as any).skip) {
    return { topic: topic.key, skipped: (built as any).skip, recipients: 0 };
  }
  const entries: any[] = (built as any).entries;

  const stores = entries.map(e => e.store).filter((s, i, a) => a.indexOf(s) === i);
  const { data: storeUsers } = await supabase
    .from('users').select('email,display_name,store_name')
    .eq('active', true).in('store_name', stores);

  const emailsOf = (store: string) => (storeUsers || [])
    .filter((u: any) => u.store_name === store && u.email)
    .map((u: any) => u.email);

  const watchers = await resolveRecipients(supabase, topic.key);

  const planned = entries.map(e => ({
    obekt: e.store, sklad: e.warehouse, list_id: e.list_id,
    izpraten: String(e.sent_at || '').slice(0, 10),
    redove: e.rows.length, ref_key: e.ref_key,
    do: emailsOf(e.store),
  }));
  const plannedWatchers = watchers
    .map((r: Recipient) => ({ email: r.email, name: r.name, channel: r.channel, scope: r.scope,
                              redove: loadingScopeFilter(r, entries).length }))
    .filter((x: any) => x.redove > 0);

  if (dryRun) {
    return {
      topic: topic.key, dry_run: true, rabotni_dni: (built as any).workdays,
      listi: (built as any).lists, recipients: planned.length,
      planned: planned, nabljudavashti: plannedWatchers,
    };
  }

  let sent = 0, failed = 0, skipped = 0;
  const done: any[] = [];
  for (const e of entries) {
    /* Редът в notification_log е ЗАЯВКАТА за право да се прати. Insert-ът
       пада при дубликат — значи вече е пратено и се минава нататък. */
    const ins = await supabase.from('notification_log')
      .insert({ topic_key: topic.key, ref_key: e.ref_key, detail: e.rows.length + ' реда · ' + e.store });
    if (ins.error) { skipped++; continue; }

    const subject = 'ТеМАХ — неприет товарен лист · ' + e.store;
    const html = loadingPendingHtmlFor([e], bg);
    let okAny = false;

    for (const addr of emailsOf(e.store)) {
      const dest = topic.test_email ? topic.test_email : addr;
      const body = (topic.test_email
        ? '<div style="font-family:Arial;background:#fef3c7;padding:8px 10px;border-radius:6px;margin-bottom:10px;font-size:12px;">ТЕСТОВ РЕЖИМ — предназначено за ' + esc(addr) + '</div>'
        : '') + html;
      const ok = await sendEmail(dest, subject, body);
      if (ok) { sent++; okAny = true; } else { failed++; }
    }

    if (!topic.test_email) {
      const pushOk = await sendPushFilters(
        [{ field: 'tag', key: 'store_name', relation: '=', value: e.store }],
        '🚛 Неприет товарен лист',
        e.rows.length + (e.rows.length === 1 ? ' ред чака' : ' реда чакат') +
        ' отмятане · ' + e.warehouse + ' · ' + bgDate(String(e.list_date || '')));
      if (pushOk) okAny = true;
    }

    /* Нищо не е излязло за тази двойка — редът се маха, за да се опита пак
       при следващото събуждане. Същото като в runTodayDeadlines. */
    if (!okAny) {
      await supabase.from('notification_log').delete()
        .eq('topic_key', topic.key).eq('ref_key', e.ref_key);
    } else {
      done.push(e);
    }
  }

  /* Наблюдаващите получават ЕДНО обобщено писмо, не по едно на обект: те
     гледат картината, не отделния палет. Прати се само за двойките, които
     наистина са напомнени сега — иначе писмото изброява неща, за които
     обектът вече е бил подсетен преди дни. */
  if (done.length && !topic.test_email) {
    for (const r of watchers) {
      if (r.channel !== 'email' && r.channel !== 'both') continue;
      const mine = loadingScopeFilter(r, done);
      if (!mine.length) continue;
      const ok = await sendEmail(r.email, 'ТеМАХ — неприети товарни листи (' + bgDate(bg.dateStr) + ')',
        loadingPendingHtmlFor(mine, bg));
      if (ok) { sent++; } else { failed++; }
    }
  }

  await supabase.from('notification_topics').update({
    last_run_at: new Date().toISOString(),
    last_recipients: done.length,
    last_status: (failed ? 'ГРЕШКА: ' : 'ok: ') + done.length + ' обекта, '
      + sent + ' писма, ' + failed + ' неуспешни, ' + skipped + ' вече пратени',
  }).eq('key', topic.key);

  return {
    topic: topic.key, obekti: done.length, sent_emails: sent, failed_emails: failed,
    already_sent: skipped, listi: (built as any).lists, test_email: topic.test_email || null,
  };
}

/* ─────── ТЕМА: МИНУСИ — НЕЗАКРИТИ И НЕПОПЪЛНЕНИ ─────────────
   Решение на Тенчо (23.10.2026). „Непопълнен" = незакрит минус (над прага за
   мерната единица след FIFO закриване 955 ← 956 по обект + материал) и
   (няма причина ИЛИ повторение до N дни без действие ИЛИ причина с
   requires_note без бележка). Закритите НЕ се броят — те са история.

   Функциите mnu* са КОПИЕ на mnCompute / mnPassThreshold / mnUnfilled от
   minusi.js. Порталът няма как да ги изнесе в общ файл (ES5 в браузъра срещу
   Deno тук), затова копие + тест, който пуска двете върху едни и същи
   фикстури (tests/minusi-notify-sync.test.js). Сменя ли се правилото в
   minusi.js, сменя се и тук — иначе тестът пада. */

const MNU_EPS = 1e-9;
const MNU_REPEAT_DEFAULT = 10;
const MNU_MULTI_COUNT_DEFAULT = 3;
const MNU_MULTI_DAYS_DEFAULT = 30;
const MNU_LOOKALIKE: Record<string, string> = { 'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X' };

function mnuRound(x: number): number { return Math.round(Number(x) * 1e6) / 1e6; }
function mnuNormUom(u: unknown): string {
  return String(u == null ? '' : u).trim().toUpperCase().replace(/\.+$/, '').replace(/[АВЕКМНОРСТХ]/g, (c) => MNU_LOOKALIKE[c]);
}
function mnuParseRepeatDays(v: unknown): number {
  const s = String(v == null ? '' : v).trim();
  if (!/^\d+$/.test(s)) return MNU_REPEAT_DEFAULT;
  const n = parseInt(s, 10);
  return n >= 1 ? n : MNU_REPEAT_DEFAULT;
}
/* Копие на mnParsePosInt — minus_multi_count / minus_multi_days. */
function mnuParsePosInt(v: unknown, def: number): number {
  const s = String(v == null ? '' : v).trim();
  if (!/^\d+$/.test(s)) return def;
  const n = parseInt(s, 10);
  return n >= 1 ? n : def;
}
function mnuParseStores(v: unknown): string[] {
  return String(v == null ? '' : v).split(',').map((x) => x.trim()).filter(Boolean);
}
function mnuDays(a: string, b: string): number {
  const pa = String(a).split('-'), pb = String(b).split('-');
  return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
}
function mnuCmp(a: any, b: any): number {
  let x = String(a.posting_date).localeCompare(String(b.posting_date));
  if (x) return x;
  x = String(a.mat_doc).localeCompare(String(b.mat_doc), undefined, { numeric: true });
  if (x) return x;
  return String(a.doc_item).localeCompare(String(b.doc_item), undefined, { numeric: true });
}
function mnuPassThreshold(rest: number, uom: unknown, thr: Record<string, number>): boolean {
  rest = mnuRound(rest);
  if (!(rest > MNU_EPS)) return false;
  const k = mnuNormUom(uom);
  if (thr && Object.prototype.hasOwnProperty.call(thr, k)) return rest >= mnuRound(thr[k]) - MNU_EPS;
  return true;
}
/* По обект → { open, unfilled, over }. needsNote — id-та на причините с
   requires_note. Същото като calc.open.filter(mnUnfilled) в minusi.js.
   multi — { count, days } на многократния минус (липсва → 3 и 30). */
function mnuCountByStore(movs: any[], thr: Record<string, number>, repeatDays: number, needsNote: string[], multi?: { count: number; days: number }) {
  const MC = multi && multi.count != null ? multi.count : MNU_MULTI_COUNT_DEFAULT;
  const MD = multi && multi.days != null ? multi.days : MNU_MULTI_DAYS_DEFAULT;
  const groups: Record<string, any> = {}, order: string[] = [];
  for (const m of movs || []) {
    const k = m.store_name + '\u0001' + m.material;
    if (!groups[k]) { groups[k] = { store_name: m.store_name, r955: [], r956: [], s955: 0, s956: 0, uom: '' }; order.push(k); }
    const g = groups[k], q = Number(m.qty) || 0;
    if (String(m.mvt_type) === '955') { g.r955.push(m); g.s955 += q; if (m.uom) g.uom = m.uom; }
    else if (String(m.mvt_type) === '956') { g.r956.push(m); g.s956 += q; if (!g.uom && m.uom) g.uom = m.uom; }
  }
  const out: Record<string, { open: number; unfilled: number; over: number }> = {};
  for (const k of order) {
    const g = groups[k];
    const st = out[g.store_name] || (out[g.store_name] = { open: 0, unfilled: 0, over: 0 });
    if (mnuRound(g.s955 + g.s956) < -MNU_EPS) st.over++;
    const q956 = g.r956.slice().sort(mnuCmp);
    const avail = q956.map((m: any) => mnuRound(-(Number(m.qty) || 0)));
    let qi = 0;
    const s955 = g.r955.slice().sort(mnuCmp);
    s955.forEach((r: any, i: number) => {
      let need = Number(r.qty) || 0;
      while (need > MNU_EPS && qi < q956.length) {
        if (!(avail[qi] > MNU_EPS)) { qi++; continue; }
        const take = Math.min(need, avail[qi]);
        need = mnuRound(need - take);
        avail[qi] = mnuRound(avail[qi] - take);
        if (!(avail[qi] > MNU_EPS)) qi++;
      }
      const rest = mnuRound(need);
      if (!(rest > MNU_EPS) || !mnuPassThreshold(rest, r.uom, thr)) return; /* закрит или под прага */
      st.open++;
      const prev = i > 0 ? s955[i - 1] : null;
      const repeat = !!prev && mnuDays(prev.posting_date, r.posting_date) <= repeatDays;
      const noReason = r.reason_id == null;
      /* „Клиентска поръчка" (причина с requires_note) — не иска действие /
         становище и не се брои в многократния (11.11.2026; копие на mnIsCoReason
         и _multi от minusi.js). Без причина — НЕ е клиентска поръчка. */
      const isCo = (x: any) => x.reason_id != null && needsNote.indexOf(String(x.reason_id)) >= 0;
      /* Многократен: N-тият 955 в [дата − (MD − 1); дата] до този ред включително,
         само минусите, които не са клиентска поръчка. */
      const multiN = isCo(r) ? 0 : s955.slice(0, i + 1).filter((x: any) => { const d = mnuDays(x.posting_date, r.posting_date); return d >= 0 && d <= MD - 1 && !isCo(x); }).length;
      const noAction = !isCo(r) && (repeat || multiN >= MC) && !String(r.action || '').trim();
      const noNote = !noReason && needsNote.indexOf(String(r.reason_id)) >= 0 && !String(r.note || '').trim();
      if (noReason || noAction || noNote) st.unfilled++;
    });
  }
  return out;
}

/* Всички редове на страници по 1000 — PostgREST реже без грешка. Грешка на
   коя да е страница → { error }, не частичен брой: по-добре нищо, отколкото
   push с грешно число. */
async function mnuFetchAll(supabase: any, stores: string[]) {
  const cols = 'id,store_name,material,mvt_type,qty,uom,mat_doc,doc_item,posting_date,reason_id,note,action';
  let all: any[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await supabase.from('minus_movements').select(cols)
      .in('store_name', stores).order('id', { ascending: true }).range(off, off + 999);
    if (error) return { error: 'minus_movements: ' + (error.message || String(error)) };
    all = all.concat(data || []);
    if (!data || data.length < 1000) break;
  }
  return { rows: all };
}

/* Обект → { код: 1 } за всеки код с поне един ред 955 — закрит или не (v27,
   решение на Тенчо 19.11 — както знакът в таб Минуси). */
function mnuMinusCodes(movs: any[]): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const m of movs || []) {
    if (!m || String(m.mvt_type) !== '955') continue;
    const code = String(m.material == null ? '' : m.material).trim();
    if (code) (out[m.store_name] || (out[m.store_name] = {}))[code] = 1;
  }
  return out;
}

async function buildMinusUnfilled(supabase: any, bg: ReturnType<typeof bgNow>) {
  const set = await supabase.from('app_settings').select('key,value').in('key', ['minus_stores', 'minus_repeat_days', 'minus_multi_count', 'minus_multi_days']);
  if (set.error) return { error: 'app_settings: ' + set.error.message };
  const val = (k: string) => ((set.data || []).find((r: any) => r.key === k) || {}).value;
  const stores = mnuParseStores(val('minus_stores'));
  if (!stores.length) return { skip: 'Няма включени обекти (app_settings.minus_stores)' };
  const repeatDays = mnuParseRepeatDays(val('minus_repeat_days'));
  const multi = { count: mnuParsePosInt(val('minus_multi_count'), MNU_MULTI_COUNT_DEFAULT), days: mnuParsePosInt(val('minus_multi_days'), MNU_MULTI_DAYS_DEFAULT) };

  const rs = await supabase.from('minus_reasons').select('id,requires_note');
  if (rs.error) return { error: 'minus_reasons: ' + rs.error.message };
  const needsNote = (rs.data || []).filter((r: any) => r.requires_note === true).map((r: any) => String(r.id));

  const th = await supabase.from('minus_uom_thresholds').select('uom,min_qty');
  if (th.error) return { error: 'minus_uom_thresholds: ' + th.error.message };
  const thr: Record<string, number> = {};
  for (const t of th.data || []) thr[mnuNormUom(t.uom)] = Number(t.min_qty);

  const mv = await mnuFetchAll(supabase, stores);
  if ((mv as any).error) return { error: (mv as any).error };
  const counts = mnuCountByStore((mv as any).rows, thr, repeatDays, needsNote, multi);
  const minusCodes = mnuMinusCodes((mv as any).rows);

  const entries = stores.map((store) => {
    const c = counts[store] || { open: 0, unfilled: 0, over: 0 };
    return { store: store, n: c.unfilled, open: c.open, over: c.over, ref_key: 'minus:' + store + ':' + bg.dateStr };
  });
  return { entries: entries, stores: stores, repeat_days: repeatDays, multi: multi, rows_read: (mv as any).rows.length, minus_codes: minusCodes };
}

function minusPushText(n: number, store: string, od?: number): string {
  return '➖ Минуси: ' + minusDetail(n, store, od);
}
/* Текстът без „➖ Минуси: " — и за notification_log.detail. od (v27) — минуси с
   отворена разлика с ход на обекта; 0 / липсва → както преди v27. */
function minusDetail(n: number, store: string, od?: number): string {
  const p: string[] = [];
  if (n > 0 || !(od && od > 0)) p.push(n + ' непопълнени');
  if (od && od > 0) p.push(od + (od === 1 ? ' минус' : ' минуса') + ' с отворена разлика');
  return p.join(' · ') + ' · ' + store;
}

/* ── v27: минуси с отворена разлика, ход на обекта ───────────────────
   Копия под същите имена (сверени в tests/minusi-open-diff-notify.test.js):
   SD_CLOSED_STATUSES / sdIsClosed — stock-differences.js; diffLineWaitsStore —
   shared.js; bulDiffStoreWaiting — bulletin.js. sdStoreMustAct е копието от
   v24 (секцията „Разлики — чакат вас" по-долу). Ходът е на обекта = А ∪ Б
   (решение на Тенчо 19.11): sdStoreMustAct ИЛИ bulDiffStoreWaiting. */
const SD_CLOSED_STATUSES = ['received','taken','capitalized','completed'];
function sdIsClosed(r){ return !!r && SD_CLOSED_STATUSES.indexOf(r.status) >= 0; }
function diffLineWaitsStore(l){
  if(!l) return false;
  if(String(l.status||'')==='received') return false;
  if(l.store_response) return false;
  /* 'send_back' (02.12.2026) — обектът изписва към склада по документ. */
  var w=String(l.warehouse_response||'');
  if(w!=='return' && w!=='send_back') return false;
  var c=String(l.difference_category||'');
  return c!=='wrong_barcode' && c!=='similar_item';
}
function bulDiffStoreWaiting(lines, swaps, store){
  var myMove={};
  (swaps||[]).forEach(function(x){
    if(!x) return;
    if(x.status==='linked' && x.from_store===store) myMove[String(x.from_line_id)]=1;
    if(x.status==='sent'   && x.to_store===store)   myMove[String(x.to_line_id)]=1;
  });
  return (lines||[]).filter(function(l){
    var r=l && l.differences_reports;
    if(!r || r.store_name!==store || r.reviewed || r.direction!=='interstore') return false;
    if(myMove[String(l.id)]) return true;
    return diffLineWaitsStore(l);
  });
}
/* Неприключен ред, по който ходът е на обекта store. */
function mnuDiffStoreTurn(l: any, swaps: any[], store: string): boolean {
  if (!l || sdIsClosed(l) || l.store_name !== store) return false;
  return sdStoreMustAct(l) || bulDiffStoreWaiting([l], swaps, store).length > 0;
}
/* Чисто: редове + размени → обект → { код: 1 } с ход на обекта. */
function mnuOdCodes(lines: any[], swaps: any[], stores: string[]): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const l of lines || []) {
    if (!l || stores.indexOf(l.store_name) < 0) continue;
    const code = String(l.material_code == null ? '' : l.material_code).trim();
    if (!code || !mnuDiffStoreTurn(l, swaps, l.store_name)) continue;
    (out[l.store_name] || (out[l.store_name] = {}))[code] = 1;
  }
  return out;
}
/* N на обект: брой УНИКАЛНИ кодове с минус и с разлика с ход на обекта. */
function mnuOdCount(minusCodes: Record<string, Record<string, number>>, codes: Record<string, Record<string, number>>, store: string): number {
  const mc = (minusCodes || {})[store] || {}, cs = (codes || {})[store] || {};
  let n = 0;
  for (const c of Object.keys(cs)) if (mc[c]) n++;
  return n;
}
/* Неприключените редове на обектите (страници по 1000) + размените. Грешка →
   { error } — известието тръгва без N, не с грешно число. */
async function mnuLoadOd(supabase: any, stores: string[]) {
  let lines: any[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await supabase.from('stock_differences')
      .select('id,store_name,material_code,type,status,warehouse_response,store_response,difference_category,differences_reports(store_name,reviewed,direction)')
      .in('store_name', stores).not('status', 'in', '(' + SD_CLOSED_STATUSES.join(',') + ')')
      .order('id', { ascending: true }).range(off, off + 999);
    if (error) return { error: 'stock_differences: ' + (error.message || String(error)) };
    lines = lines.concat(data || []);
    if (!data || data.length < 1000) break;
  }
  const sw = await supabase.from('stock_diff_swaps').select('from_line_id,to_line_id,from_store,to_store,status');
  if (sw.error) return { error: 'stock_diff_swaps: ' + (sw.error.message || String(sw.error)) };
  return { codes: mnuOdCodes(lines, sw.data || [], stores), lines_read: lines.length };
}

async function runMinusUnfilled(supabase: any, topic: any, bg: any, dryRun: boolean) {
  const built = await buildMinusUnfilled(supabase, bg);
  if ((built as any).error) {
    if (!dryRun) {
      await supabase.from('notification_topics').update({
        last_run_at: new Date().toISOString(), last_recipients: 0,
        last_status: 'ГРЕШКА: ' + (built as any).error,
      }).eq('key', topic.key);
    }
    return { topic: topic.key, error: (built as any).error, recipients: 0 };
  }
  if ((built as any).skip) return { topic: topic.key, skipped: (built as any).skip, recipients: 0 };

  /* v27: минуси с отворена разлика (ход на обекта). Грешка → без N. */
  const od: any = await mnuLoadOd(supabase, (built as any).stores);
  const odErr: string | null = od.error || null;
  const all: any[] = (built as any).entries.map((e: any) => Object.assign({}, e, {
    od: odErr ? 0 : mnuOdCount((built as any).minus_codes, od.codes, e.store) }));
  const todo = all.filter((e) => e.n > 0 || e.od > 0);
  const planned = all.map((e) => ({
    obekt: e.store, nepopalneni: e.n, nezakriti: e.open, svrahstorno: e.over, otvoreni_razliki: e.od,
    ref_key: e.ref_key, text: e.n > 0 || e.od > 0 ? minusPushText(e.n, e.store, e.od) : null,
  }));

  if (dryRun) {
    return {
      topic: topic.key, dry_run: true, stores: (built as any).stores,
      repeat_days: (built as any).repeat_days, multi: (built as any).multi, rows_read: (built as any).rows_read,
      recipients: todo.length, planned: planned, od_error: odErr,
    };
  }

  let pushed = 0, failed = 0, skipped = 0;
  for (const e of todo) {
    /* Веднъж на ден на обект: редът е заявката за право да се прати. */
    const ins = await supabase.from('notification_log')
      .insert({ topic_key: topic.key, ref_key: e.ref_key, detail: minusDetail(e.n, e.store, e.od) });
    if (ins.error) { skipped++; continue; }
    let ok = false;
    if (!topic.test_email) {
      ok = await sendPushFilters(
        [{ field: 'tag', key: 'store_name', relation: '=', value: e.store }],
        '➖ Минуси', minusPushText(e.n, e.store, e.od), PORTAL_URL + '#mn');
    }
    if (ok) { pushed++; }
    else {
      failed++;
      await supabase.from('notification_log').delete()
        .eq('topic_key', topic.key).eq('ref_key', e.ref_key);
    }
  }

  await supabase.from('notification_topics').update({
    last_run_at: new Date().toISOString(),
    last_recipients: pushed,
    last_status: (failed ? 'ГРЕШКА: ' : 'ok: ') + pushed + ' обекта, ' + failed + ' неуспешни, '
      + skipped + ' вече пратени днес' + (topic.test_email ? ' (тестов режим — без push)' : '')
      + (odErr ? ' · разликите не се заредиха: ' + odErr : ''),
  }).eq('key', topic.key);

  return { topic: topic.key, obekti: pushed, failed: failed, already_sent: skipped, planned: planned, od_error: odErr };
}

/* ═══ АВТОМАТИЧНА ОТМЕТКА НА „СПРАВКА МИНУСИ" (v16, 29.10.2026) ═══════════
   Повод: Миглена 29.10 — обектът попълва всички редове в таб „Дневен" и пак
   трябва да влезе в Бюлетина да отметне. Решения на Тенчо 29.10:
   · Денят D (делник от due_weekdays на задачата) е изпълнен, когато обектът
     няма нито един НЕЗАКРИТ НЕПОПЪЛНЕН минус — същият брой като известието
     minus_unfilled (buildMinusUnfilled, НЕ трето FIFO копие) — в момент СЛЕД
     първото качване в minus_uploads за D (по българско време).
   · Без качване на D — при всяко пускане на крона от due_time на задачата до
     края на деня (23:59 по София); с качване — от качването до края на деня.
     (Решение на Тенчо 29.10 — до него беше „само веднъж, в [due_time; +15)“,
     а обект, попълнил в 20:05, оставаше без отметка и без ръчен изход.)
     Предишен ден НЕ се отмята: completion_date е винаги днешният.
   · Отметка, веднъж поставена, НЕ се маха. Каквото и да има вече за деня
     (ръчна отметка, отлагане, „не се отнася") — не се пипа.
   · Само обектите от app_settings.minus_stores; задачите — с linked_module
     'minusi' СЛЕД сливането на версията за седмицата (в recurring_tasks
     linked_module е NULL, стойността е в recurring_task_versions).
   Тече при ВСЯКО пускане на крона, извън темите за известия (няма ред в
   notification_topics). Грешка при четене → нищо не се отмята, ред в лога.
   Полетата на реда — по образеца на stock_diff_sync_completions. */
const MNU_TICK_BY = 'auto:minusi';

/* Чисто решение за един обект + задача. unfilled — брой от buildMinusUnfilled. */
function mnuTickDecide(o: { unfilled: number; uploadedToday: boolean; dueMin: number | null; nowMin: number }): string {
  if (o.unfilled > 0) return 'nepopalneni';
  if (o.uploadedToday) return 'tick';
  if (o.dueMin === null) return 'chaka_kachvane';
  if (o.nowMin < o.dueMin) return 'chaka_kachvane';
  return 'tick';
}

/* Късно качване (25.11.2026). Миглена понякога качва файла за утре късно
   вечерта — 12.11 23:22 („общ 13.11“), 24.11 23:25 („общ 25.11“). Със само
   „днешно качване“ обектите, попълнили всичко сутринта, чакаха до due_time
   (25.11: Петрич попълни в 13:25, отметнат в 20:00:09). Затова качване
   ПРЕДИШНИЯ календарен ден по София от 18:00 до 23:59 се брои като днешно.
   Качване в 17:04 същия ден (06.11, 13.11) е за деня си — прагът е над него. */
const MNU_LATE_UPLOAD_FROM = '18:00';

/* Брои ли се качването ts (UTC низ от minus_uploads) за деня today (София). */
function mnuUploadCountsFor(ts: string, today: string): boolean {
  const b = bgNow(new Date(ts));
  if (b.dateStr === today) return true;
  if (b.dateStr !== plusDaysISO(today, -1)) return false;
  return (b.hours % 24) * 60 + b.minutes >= (minutesOf(MNU_LATE_UPLOAD_FROM) as number);
}

/* target_stores празно/NULL = „всички" — същото правило като на екрана. */
function mnuTaskHasStore(t: any, store: string): boolean {
  const ts = Array.isArray(t.target_stores) ? t.target_stores : [];
  return !ts.length || ts.indexOf(store) >= 0;
}

async function runMinusAutoTick(supabase: any, bg: ReturnType<typeof bgNow>, dryRun: boolean) {
  const fail = (msg: string) => {
    console.error('minus_auto_tick: ' + msg + ' — нищо не е отметнато');
    return { step: 'minus_auto_tick', error: msg, ticked: 0 };
  };
  const today = bg.dateStr, idx = bg.weekdayIdx;
  const monday = plusDaysISO(today, -idx);

  const set = await supabase.from('app_settings').select('key,value').eq('key', 'minus_stores');
  if (set.error) return fail('app_settings: ' + set.error.message);
  const stores = mnuParseStores(((set.data || [])[0] || {}).value);
  if (!stores.length) return { step: 'minus_auto_tick', skipped: 'Няма включени обекти', ticked: 0 };

  /* Задачите за седмицата — с изрична проверка за грешка (loadRecurring* горе
     връщат [] при провал, а без версиите linked_module е NULL). */
  const rt = await supabase.from('recurring_tasks').select('*');
  if (rt.error) return fail('recurring_tasks: ' + rt.error.message);
  const rp = await supabase.from('recurring_task_periods').select('recurring_task_id,from_monday,to_monday');
  if (rp.error) return fail('recurring_task_periods: ' + rp.error.message);
  const rv = await supabase.from('recurring_task_versions')
    .select('id,recurring_task_id,from_monday,to_monday,title,description,due_weekday,due_weekdays,due_window,due_time,task_type,department,target_stores,report_groups,linked_module');
  if (rv.error) return fail('recurring_task_versions: ' + rv.error.message);
  const wk = isoWeekOf(today);
  const sk = await supabase.from('recurring_task_skips').select('recurring_task_id,store_name')
    .eq('year', wk.year).eq('week_number', wk.week);
  if (sk.error) return fail('recurring_task_skips: ' + sk.error.message);
  const skips = sk.data || [];

  const tasks = recurringTasksForWeek(rt.data || [], rp.data || [], monday, rv.data || [])
    .filter((t: any) => t && t.linked_module === 'minusi' && !taskIsNotice(t) && recurringDueOnWeekday(t, idx)
      && !recurringIsSkipped(t.id, null, skips));
  if (!tasks.length) return { step: 'minus_auto_tick', skipped: 'Няма задача Минуси за днес', ticked: 0 };

  const pairs: any[] = [];
  for (const t of tasks) for (const s of stores) {
    if (mnuTaskHasStore(t, s) && !recurringIsSkipped(t.id, s, skips)) pairs.push({ task: t, store: s });
  }
  if (!pairs.length) return { step: 'minus_auto_tick', skipped: 'Задачите не са за включените обекти', ticked: 0 };

  const ids = tasks.map((t: any) => String(t.id));
  const ex = await supabase.from('task_completions').select('recurring_task_id,store_name,status')
    .in('recurring_task_id', ids).eq('completion_date', today);
  if (ex.error) return fail('task_completions: ' + ex.error.message);
  const has: Record<string, string> = {};
  for (const r of ex.data || []) has[String(r.recurring_task_id) + '\u0001' + r.store_name] = r.status || 'done';

  /* Качване ДНЕС по българско време — или вчера от MNU_LATE_UPLOAD_FROM
     нататък (mnuUploadCountsFor). Тегли се от вчера 00:00 UTC нататък: това е
     02:00/03:00 София вчера, тоест преди 18:00 вчера и зимно, и лятно. */
  const up = await supabase.from('minus_uploads').select('uploaded_at')
    .gte('uploaded_at', plusDaysISO(today, -1) + 'T00:00:00Z').order('uploaded_at', { ascending: true });
  if (up.error) return fail('minus_uploads: ' + up.error.message);
  const firstUp = (up.data || []).map((r: any) => r.uploaded_at)
    .filter((ts: string) => mnuUploadCountsFor(ts, today))[0] || null;

  const nowMin = bg.hours * 60 + bg.minutes;
  const decide = (p: any, n: number) => mnuTickDecide({ unfilled: n, uploadedToday: !!firstUp, dueMin: minutesOf(p.task.due_time), nowMin: nowMin });
  /* Евтините проверки първо: без кандидат движенията не се теглят. */
  const cand = pairs.filter((p) => !has[String(p.task.id) + '\u0001' + p.store] && decide(p, 0) === 'tick');

  const counts: Record<string, number> = {};
  if (cand.length) {
    const built = await buildMinusUnfilled(supabase, bg);
    if ((built as any).error) return fail((built as any).error);
    for (const e of ((built as any).entries || [])) counts[e.store] = e.n;
  }

  const planned: any[] = [];
  let ticked = 0, failed = 0;
  for (const p of pairs) {
    const key = String(p.task.id) + '\u0001' + p.store;
    const row: any = { zadacha: p.task.title, task_id: p.task.id, obekt: p.store, due_time: p.task.due_time || null };
    planned.push(row);
    if (has[key]) { row.reshenie = 'veche_ima_red:' + has[key]; continue; }
    if (cand.indexOf(p) < 0) { row.reshenie = decide(p, 0); continue; }
    /* Обект без нито един ред в minus_movements няма запис в counts → 0. */
    row.nepopalneni = Object.prototype.hasOwnProperty.call(counts, p.store) ? counts[p.store] : 0;
    row.reshenie = decide(p, row.nepopalneni);
    if (row.reshenie !== 'tick' || dryRun) continue;
    const ins = await supabase.from('task_completions').insert({
      recurring_task_id: p.task.id, store_name: p.store, completed_by: MNU_TICK_BY,
      completed_at: new Date().toISOString(), status: 'done', completion_date: today,
    });
    /* Дубликат (уникалният индекс по задача + обект + ден) = някой е отметнал
       между четенето и записа — не е грешка. */
    if (ins.error) {
      if (!/duplicate|23505/i.test(String(ins.error.message || '') + ' ' + String(ins.error.code || ''))) {
        failed++;
        console.error('minus_auto_tick: insert ' + p.store + ' / ' + p.task.id + ': ' + ins.error.message);
      }
      continue;
    }
    ticked++;
  }

  return {
    step: 'minus_auto_tick', dry_run: dryRun, date: today, first_upload: firstUp,
    would_tick: planned.filter((r) => r.reshenie === 'tick').length,
    ticked: ticked, failed: failed, planned: planned,
  };
}

/* ─────── ТЕМА: НЕЗАВЪРШЕНО ЗА ОБЕКТА (store_open_items, v19) ─────────
   Решение на Тенчо (15.11.2026), етап 1 от 2. ПО ЕДНО писмо на обект, делник
   сутрин, до управителя / склада / инфо акаунта на обекта. Без общо писмо.

   Получатели — soiRecipients(), НЕ resolveRecipients(): групата 'store' там е
   ВСЕКИ активен акаунт с обект, тоест и петте с роля kasa. Тук — само ролите в
   SOI_ROLES. Матрицата решава САМО дали темата праща имейл (ред store_open_items
   / 'store' с канал email или both — превключвателят в Администрация →
   Известия). notification_overrides: 'exclude' се зачита; 'include' за тази
   тема НЕ се поддържа (писмото е за обекта — човек без обект няма какво да
   получи).

   Секциите са в SOI_SECTIONS — двойки load (веднъж за пускането) → forStore
   (за обекта). Етап 2 (транспорти, стока на път, връщания, разлики) е по един
   ред там.
     · zadachi — просрочените от buildOverdueTasks(), само редовете на обекта.
       {skip} → празна секция, писмото продължава.
     · zayavki — client_orders: закъснели (правилото на reportIsLate от
       send-scheduled-report без клона awaiting_stock — колоната я няма в
       client_orders) и със срок до SOI_SOON_WORKDAYS работни дни; като
       заявител (store_name) и като изпълнител (fulfiller). Сравнението на
       имената е trim + lower (като coNormName) и за двете. Заявка, в която
       обектът е и двете, е при заявителя. „Пристигнала в магазина" с минала
       дата не е закъсняла (същото като чипа „Просрочени").

   Неработен ден (isBgWorkday) → skipped. На живо notification_log с ref_key
   „<дата>|<обект>" — втори път за деня обектът се прескача; паднало пращане
   маха реда. test_email → по едно писмо на обект до тестовия адрес, без лог.
   Без push. */
const SOI_ROLES = ['manager', 'sklad', 'info'];
const SOI_SOON_WORKDAYS = 2;
const SOI_CO_COLS = 'id,in_num,store_name,fulfiller,customer_name,delivery,status,co_eta,product,items,date';
const SOI_STATUS: Record<string, string> = {
  pending: 'Изчаква', approved: 'Одобрена', processed: 'Обработена от ЦО', sent: 'Изпратена',
  arrived: 'Пристигнала в магазина', postponed: 'Отложена', done: 'Изпълнена', refused: 'Отказана',
};

/* ── Копие от send-scheduled-report (под същите имена) — празници и работни
   дни. Сверката с shared.js е в tests/co-overdue-report.test.js, т.7. ── */
function localDateISO(d?: Date){
  d = d || new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
var _bgHolidayCache: any = {};
function bgOrthodoxEaster(year){
  var a=year%4,b=year%7,c=year%19,d=(19*c+15)%30,e=(2*a+4*b-d+34)%7;
  var m=Math.floor((d+e+114)/31),day=((d+e+114)%31)+1;
  return new Date(year,m-1,day+13);
}
function bgHolidaysForYear(year){
  if(_bgHolidayCache[year])return _bgHolidayCache[year];
  var set: any = {};
  var isWeekend=function(dt){var w=dt.getDay();return w===0||w===6;};
  var fixed=[[0,1],[2,3],[4,1],[4,6],[4,24],[8,6],[8,22],[11,24],[11,25],[11,26]];
  var e=bgOrthodoxEaster(year);
  [-2,-1,0,1].forEach(function(off){set[localDateISO(new Date(year,e.getMonth(),e.getDate()+off))]=true;});
  fixed.forEach(function(f){set[localDateISO(new Date(year,f[0],f[1]))]=true;});
  fixed.forEach(function(f){
    if(!isWeekend(new Date(year,f[0],f[1])))return;
    var n=new Date(year,f[0],f[1]+1);
    while(isWeekend(n)||set[localDateISO(n)])n=new Date(n.getFullYear(),n.getMonth(),n.getDate()+1);
    set[localDateISO(n)]=true;
  });
  _bgHolidayCache[year]=set;
  return set;
}
function isBgWorkday(iso){
  var dt=new Date(iso+'T00:00:00');
  var w=dt.getDay();
  if(w===0||w===6)return false;
  return !bgHolidaysForYear(dt.getFullYear())[iso];
}
function reportWorkdaysBetween(fromD, refD){
  var n = 0;
  var d = new Date(fromD.getFullYear(), fromD.getMonth(), fromD.getDate());
  while (true) {
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    if (d > refD) break;
    if (isBgWorkday(localDateISO(d))) n++;
  }
  return n;
}

/* Местна полунощ от 'гггг-мм-дд' (не new Date(iso) — той е UTC). */
function soiDay(iso: string): Date {
  const p = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}
function soiNorm(n: unknown): string { return String(n || '').trim().toLowerCase(); }
/* N-тият работен ден СЛЕД iso. */
function soiAddWorkdays(iso: string, n: number): string {
  let d = soiDay(iso);
  while (n > 0) {
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    if (isBgWorkday(localDateISO(d))) n--;
  }
  return localDateISO(d);
}
/* v20 — ЕФЕКТИВНИЯТ СРОК (решение на Тенчо 16.11.2026): co_eta, ако заявката
   е processed и co_eta е попълнено (ЦО е обещал стоката за тази дата); иначе
   delivery. Ползват го ВСИЧКИ места в секцията — закъсняла, „до 2 дни",
   просрочие, „остават", подредба. Processed без co_eta → по delivery.
   Просрочието на processed с минала co_eta е същото като в co_overdue
   (reportCoOverdueSections: reportLateDays({ delivery: co_eta })). */
function soiDueISO(o: any): string {
  if (!o) return '';
  if (o.status === 'processed' && o.co_eta) return String(o.co_eta).slice(0, 10);
  return o.delivery ? String(o.delivery).slice(0, 10) : '';
}
function soiDueIsEta(o: any): boolean { return !!o && o.status === 'processed' && !!o.co_eta; }
/* reportIsLate (send-scheduled-report) върху низове и ефективния срок, без
   клона awaiting_stock. „Processed с co_eta >= днес" следва от правилото. */
function soiIsLate(o: any, todayISO: string): boolean {
  const d = soiDueISO(o);
  if (!d) return false;
  if (['done', 'refused', 'postponed', 'arrived'].indexOf(o.status) >= 0) return false;
  return d < todayISO;
}
function soiIsSoon(o: any, todayISO: string, limitISO: string): boolean {
  const d = soiDueISO(o);
  if (!d || soiIsLate(o, todayISO)) return false;
  if (['pending', 'processed', 'sent'].indexOf(o.status) < 0) return false;
  return d >= todayISO && d <= limitISO;
}
/* Просрочие в РАБОТНИ дни от ефективния срок, поне 1 (reportLateDays). */
function soiLateDays(o: any, todayISO: string): number {
  return Math.max(1, reportWorkdaysBetween(soiDay(soiDueISO(o)), soiDay(todayISO)));
}
function soiItemText(o: any): string {
  const items = Array.isArray(o && o.items) ? o.items.filter(Boolean) : [];
  const first = String((items[0] && items[0].product) || (o && o.product) || '').trim() || '—';
  return items.length > 1 ? first + ' и още ' + (items.length - 1) : first;
}
/* Четирите подгрупи за обекта, в реда на писмото. */
/* reqScope (v28, само писмото на регионалния): обектите на получателя. Заявка,
   чийто заявител е сред тях, НЕ се показва при изпълнителя — тя е вече в
   частта на заявителя (решение на Тенчо 19.11: заявка между два обекта на
   един регионален излиза веднъж, при заявителя). Без reqScope (писмото на
   обекта) — както досега. */
function soiClassify(rows: any[], store: string, todayISO: string, limitISO: string, reqScope?: string[]) {
  const out = { late_req: [] as any[], late_ful: [] as any[], soon_req: [] as any[], soon_ful: [] as any[] };
  const me = soiNorm(store);
  const scope = (reqScope || []).map(soiNorm);
  for (const o of (rows || [])) {
    const req = soiNorm(o.store_name) === me;
    const ful = !req && soiNorm(o.fulfiller) === me && scope.indexOf(soiNorm(o.store_name)) < 0;
    if (!req && !ful) continue;
    if (soiIsLate(o, todayISO)) (req ? out.late_req : out.late_ful).push(o);
    else if (soiIsSoon(o, todayISO, limitISO)) (req ? out.soon_req : out.soon_ful).push(o);
  }
  const byDel = (a: any, b: any) => soiDueISO(a).localeCompare(soiDueISO(b)) || String(a.in_num || '').localeCompare(String(b.in_num || ''));
  out.late_req.sort(byDel); out.late_ful.sort(byDel); out.soon_req.sort(byDel); out.soon_ful.sort(byDel);
  return out;
}

/* Получателите по обект + включена ли е темата за имейл в матрицата. */
async function soiRecipients(supabase: any, topicKey: string, roles?: string[]) {
  /* v34: roles — store_today_left праща само до manager / sklad (STL_ROLES);
     без параметър — SOI_ROLES, както досега. */
  const R = roles || SOI_ROLES;
  const { data: mx } = await supabase.from('notification_matrix').select('channel')
    .eq('topic_key', topicKey).eq('group_key', 'store');
  const ch = ((mx || [])[0] || {}).channel;
  const on = ch === 'email' || ch === 'both';
  const { data: users } = await supabase.from('users').select('email,display_name,role,store_name')
    .eq('active', true).in('role', R);
  const { data: ov } = await supabase.from('notification_overrides').select('user_email,mode').eq('topic_key', topicKey);
  const excluded = (ov || []).filter((o: any) => o.mode === 'exclude').map((o: any) => soiNorm(o.user_email));
  const byStore: Record<string, { email: string; name: string; role: string }[]> = {};
  for (const u of (users || [])) {
    if (!u || !u.email || !u.store_name || R.indexOf(u.role) < 0) continue;
    if (EXCLUDED_STORES.indexOf(u.store_name) >= 0) continue;
    const k = soiNorm(u.email);
    if (excluded.indexOf(k) >= 0) continue;
    const list = byStore[u.store_name] || (byStore[u.store_name] = []);
    if (list.some((x) => soiNorm(x.email) === k)) continue;
    list.push({ email: u.email, name: u.display_name || u.email, role: u.role });
  }
  return { on: on, channel: ch || null, byStore: byStore };
}

/* ── Секция А: просрочени задачи ── */
async function soiLoadTasks(supabase: any, bg: ReturnType<typeof bgNow>) {
  const built: any = await buildOverdueTasks(supabase, bg);
  return built.skip ? { items: [], skip: built.skip } : { items: built.items || [] };
}
function soiTasksFor(data: any, store: string) {
  const mine = (data.items || []).filter((it: any) => it.store === store)
    .sort((a: any, b: any) => String(a.due).localeCompare(String(b.due)) || String(a.title).localeCompare(String(b.title)));
  if (!mine.length) return { n: 0, counts: { zadachi: 0 }, html: '' };
  let html = '';
  for (const it of mine) {
    html += soiRow((it.kind === 'recurring' ? '🔁 ' : '') + esc(it.title),
      'срок ' + esc(bgDate(it.due)));
  }
  return { n: mine.length, counts: { zadachi: mine.length },
    html: soiBox('⏰ Просрочени задачи от Бюлетина (' + mine.length + ')', html, 'red') };
}

/* ── Секция Б: клиентски заявки ── */
async function soiLoadOrders(supabase: any, bg: ReturnType<typeof bgNow>) {
  const today = bg.dateStr;
  const limit = soiAddWorkdays(today, SOI_SOON_WORKDAYS);
  let rows: any[] = [];
  /* Страници по 1000 — таванът на PostgREST. Без филтър по delivery (v20):
     ефективният срок може да е co_eta — processed с далечен delivery и близка
     или минала co_eta трябва да влезе. Сроковете се отсяват в soiClassify. */
  for (let off = 0; ; off += 1000) {
    const { data, error } = await supabase.from('client_orders').select(SOI_CO_COLS)
      .not('status', 'in', '(done,refused)')
      .order('id', { ascending: true }).range(off, off + 999);
    if (error) throw new Error('client_orders: ' + (error.message || String(error)));
    rows = rows.concat(data || []);
    if (!data || data.length < 1000) break;
  }
  return { rows: rows, today: today, limit: limit };
}
function soiOrdersFor(data: any, store: string, scope?: string[]) {
  const c = soiClassify(data.rows, store, data.today, data.limit, scope);
  const counts = { late_req: c.late_req.length, late_ful: c.late_ful.length, soon_req: c.soon_req.length, soon_ful: c.soon_ful.length };
  const n = counts.late_req + counts.late_ful + counts.soon_req + counts.soon_ful;
  if (!n) return { n: 0, counts: counts, html: '' };
  /* „Остават N" — от ефективния срок. Срок днес → без бележка (датата вече
     казва „днес"); 0 работни дни до срок в почивен ден → също без бележка. */
  const soonTxt = (o: any) => {
    const k = reportWorkdaysBetween(soiDay(data.today), soiDay(soiDueISO(o)));
    return k === 0 ? '' : 'остава' + (k === 1 ? ' 1 работен ден' : 'т ' + k + ' работни дни');
  };
  /* Дата или „днес". */
  const dayTxt = (iso: unknown) => {
    const s = iso ? String(iso).slice(0, 10) : '';
    return !s ? '—' : (s === data.today ? 'днес' : bgDate(s));
  };
  const line = (o: any, asReq: boolean, late: boolean) => {
    const main = '№ ' + esc(o.in_num || '—') + ' · ' + esc(soiItemText(o));
    /* v21: co_eta = delivery → една дата („срок …"), не две еднакви. */
    const dates = soiDueIsEta(o) && String(o.co_eta).slice(0, 10) !== String(o.delivery || '').slice(0, 10)
      ? 'срок към клиента ' + esc(dayTxt(o.delivery)) + ' · очаква се от ЦО ' + esc(dayTxt(o.co_eta))
      : 'срок ' + esc(dayTxt(soiDueISO(o)));
    const ld = late ? soiLateDays(o, data.today) : 0;
    const tail = late ? '<b style="color:#b91c1c;">+' + ld + (ld === 1 ? ' работен ден' : ' работни дни') + '</b>' : esc(soonTxt(o));
    const meta = dates + ' · ' + esc(SOI_STATUS[o.status] || o.status || '') + (tail ? ' · ' + tail : '');
    const who = asReq
      ? 'Клиент: ' + esc(o.customer_name || '—') + ' · Изпълнява: '
        + esc(o.fulfiller && soiNorm(o.fulfiller) !== soiNorm(store) ? o.fulfiller : 'вашият обект')
      : 'Заявил: ' + esc(o.store_name || '—');
    return soiRow(main, meta + '<br>' + who);
  };
  const groups: [string, any[], boolean, boolean][] = [
    ['Закъснели — като заявител', c.late_req, true, true],
    ['Закъснели — като изпълнител', c.late_ful, false, true],
    ['Срок до ' + SOI_SOON_WORKDAYS + ' работни дни — като заявител', c.soon_req, true, false],
    ['Срок до ' + SOI_SOON_WORKDAYS + ' работни дни — като изпълнител', c.soon_ful, false, false],
  ];
  let html = '';
  for (const g of groups) {
    if (!g[1].length) continue;
    html += soiSub(esc(g[0]) + ' (' + g[1].length + ')', g[3] ? 'red' : 'orange');
    for (const o of g[1]) html += line(o, g[2], g[3]);
  }
  return { n: n, counts: counts, html: soiBox('🛒 Клиентски заявки (' + n + ')', html, 'neutral') };
}

/* ── v24: секция „Разлики — чакат вас" (етап 2, първа секция) ──────────
   Правилото е ТОЧНО това на „Решени редове" за обекта (етап 2 на Разлики,
   16.11.2026): sdStoreMustAct → sdRowAwaitsMark. Копие от
   stock-differences.js под същите имена — сверено в
   tests/store-open-items.test.js („синхрон на копието"). Сменя ли се там,
   сменя се и тук. Редовете на обекта — store_name = обекта (storeQ), във
   всички посоки (подтабовете само ги разделят). „Чака от" — resolved_at
   (решението на ЦО, което дава типа), резерва created_at. */
function sdIsTaken(r){ return r.status==='taken' || r.status==='capitalized'; }
function sdIsCompleted(r){ return !!r && r.status==='completed'; }
function sdRowAwaitsMark(r){
  return !!r && !sdIsTaken(r) && !sdIsCompleted(r) && r.status !== 'received' && r.type !== 'not_invoiced' && r.type !== 'dispose';
}
function sdStoreMustAct(r){
  return !!r && (r.type === 'writein' || r.type === 'return') && sdRowAwaitsMark(r);
}
const SOI_SD_COLS = 'id,store_name,supplier,material_code,material_name,quantity,unit,order_number,type,status,resolved_at,created_at';
const SOI_SD_MAX = 10;
async function soiLoadDiffs(supabase: any, bg: ReturnType<typeof bgNow>) {
  let rows: any[] = [];
  /* Страници по 1000 — таванът на PostgREST. Типът се отсява в базата,
     останалото — от sdStoreMustAct. */
  for (let off = 0; ; off += 1000) {
    const { data, error } = await supabase.from('stock_differences').select(SOI_SD_COLS)
      .in('type', ['writein', 'return'])
      .order('id', { ascending: true }).range(off, off + 999);
    if (error) throw new Error('stock_differences: ' + (error.message || String(error)));
    rows = rows.concat(data || []);
    if (!data || data.length < 1000) break;
  }
  return { rows: rows.filter(sdStoreMustAct), today: bg.dateStr };
}
/* Датата, от която редът чака обекта — по София. */
function soiSdSince(r: any): string {
  const t = r && (r.resolved_at || r.created_at);
  return t ? bgNow(new Date(t)).dateStr : '';
}
function soiDiffsFor(data: any, store: string) {
  const mine = (data.rows || []).filter((r: any) => r.store_name === store);
  const byAge = (a: any, b: any) => soiSdSince(a).localeCompare(soiSdSince(b)) || String(a.material_name || '').localeCompare(String(b.material_name || ''));
  const wi = mine.filter((r: any) => r.type === 'writein').sort(byAge);
  const rt = mine.filter((r: any) => r.type === 'return').sort(byAge);
  const counts = { zaprihozhdavane: wi.length, vrashtane: rt.length };
  const n = wi.length + rt.length;
  if (!n) return { n: 0, counts: counts, html: '' };
  const line = (r: any) => {
    const since = soiSdSince(r);
    const k = since ? reportWorkdaysBetween(soiDay(since), soiDay(data.today)) : 0;
    const qty = (r.quantity !== null && r.quantity !== undefined && r.quantity !== '') ? String(r.quantity) + (r.unit ? ' ' + r.unit : '') : '';
    const main = esc(r.material_name || '—') + (r.material_code ? ' · SAP ' + esc(r.material_code) : '');
    const meta = [r.supplier ? 'Доставчик: ' + esc(r.supplier) : '', r.order_number ? 'Поръчка: ' + esc(r.order_number) : '',
      qty ? 'К-во: ' + esc(qty) : '',
      since ? 'от ' + esc(bgDate(since).slice(0, 5)) + (k > 0 ? ' · чака ' + k + (k === 1 ? ' работен ден' : ' работни дни') : '') : ''].filter(Boolean).join(' · ');
    return soiRow(main, meta);
  };
  let html = '';
  for (const g of [['За заприхождаване', wi], ['За връщане', rt]] as [string, any[]][]) {
    if (!g[1].length) continue;
    html += soiSub(esc(g[0]) + ' (' + g[1].length + ')', 'amber');
    for (const r of g[1].slice(0, SOI_SD_MAX)) html += line(r);
    if (g[1].length > SOI_SD_MAX) {
      html += '<div style="padding:7px 10px;font-size:12px;color:#6b7280;border-bottom:1px solid #E5E7EB;">и още ' + (g[1].length - SOI_SD_MAX) + ' — вижте таб Разлики</div>';
    }
  }
  return { n: n, counts: counts, html: soiBox('⚖️ Разлики (' + n + ')', html, 'amber') };
}

/* ── v30: секция „Транспорт — закъснели" (решение на Тенчо 20.11.2026) ──
   САМО закъснелите; предстоящите доставки не влизат. Правилото е isLate() от
   shared.js (модул, „Днес", отчети) — копие под името soiTrIsLate, сверено с
   оригинала в tests/store-open-items.test.js („синхрон с isLate"):
     · няма delivery → не;
     · done / refused / postponed / arrived → не (отложен с минала дата НЕ е
       закъснял — по решение);
     · awaiting_stock → не (срокът се води по клиентската заявка);
     · иначе — delivery ПРЕДИ днешната дата (bg.dateStr).
   Клонът coWaitingSupplier() на isLate (processed + co_eta) е за клиентски
   заявки — transport_orders няма co_eta, затова тук не е пренесен.
   Обектът е store_name (from_store е празна навсякъде). Всеки транспорт е на
   един обект — при регионалния дедупликация не трябва (scope не се ползва).
   Грешка при четене → червен ред в секцията и писмото тръгва (n = 0). */
const SOI_TR_COLS = 'id,store_name,customer_name,bon,client_order_num,product,delivery,status,awaiting_stock';
const SOI_TR_MAX = 10;
function soiTrIsLate(o: any, todayISO: string): boolean {
  if (!o || !o.delivery) return false;
  if (['done', 'refused', 'postponed', 'arrived'].indexOf(o.status) >= 0) return false;
  if (o.awaiting_stock) return false;
  return String(o.delivery).slice(0, 10) < todayISO;
}
async function soiLoadTransport(supabase: any, bg: ReturnType<typeof bgNow>) {
  const today = bg.dateStr;
  let rows: any[] = [];
  try {
    /* Страници по 1000 — таванът на PostgREST. Статусът се отсява в базата,
       останалото — от soiTrIsLate. */
    for (let off = 0; ; off += 1000) {
      const { data, error } = await supabase.from('transport_orders').select(SOI_TR_COLS)
        .not('status', 'in', '(done,refused,postponed,arrived)')
        .order('id', { ascending: true }).range(off, off + 999);
      if (error) throw new Error('transport_orders: ' + (error.message || String(error)));
      rows = rows.concat(data || []);
      if (!data || data.length < 1000) break;
    }
  } catch (e) {
    const msg = (e as Error).message || String(e);
    console.error('store_open_items transport: ' + msg);
    return { rows: [], today: today, error: msg };
  }
  return { rows: rows.filter((o: any) => soiTrIsLate(o, today)), today: today };
}
function soiTransportFor(data: any, store: string) {
  if (data.error) {
    return { n: 0, counts: { zakasneli: 0, greshka: data.error },
      html: soiBox('🚚 Транспорт — закъснели', '<div style="padding:8px 10px;font-size:13px;font-weight:700;color:#b91c1c;background:#ffffff;">⚠️ Транспортът не се зареди</div>', 'red') };
  }
  const mine = (data.rows || []).filter((o: any) => o.store_name === store)
    .sort((a: any, b: any) => String(a.delivery).localeCompare(String(b.delivery)) || String(a.customer_name || '').localeCompare(String(b.customer_name || '')));
  const n = mine.length;
  if (!n) return { n: 0, counts: { zakasneli: 0 }, html: '' };
  const line = (o: any) => {
    const d = String(o.delivery).slice(0, 10);
    const k = Math.max(1, reportWorkdaysBetween(soiDay(d), soiDay(data.today)));
    const main = esc(o.customer_name || '—') + (o.bon ? ' · бон ' + esc(o.bon) : '') + (o.client_order_num ? ' · № ' + esc(o.client_order_num) : '');
    const meta = [o.product ? esc(o.product) : '', 'доставка ' + esc(bgDate(d).slice(0, 5)),
      '<b style="color:#b91c1c;">+' + k + (k === 1 ? ' работен ден' : ' работни дни') + '</b>'].filter(Boolean).join(' · ');
    return soiRow(main, meta);
  };
  let html = '';
  for (const o of mine.slice(0, SOI_TR_MAX)) html += line(o);
  if (n > SOI_TR_MAX) {
    html += '<div style="padding:7px 10px;font-size:12px;color:#6b7280;border-bottom:1px solid #E5E7EB;">и още ' + (n - SOI_TR_MAX) + ' — вижте таб Транспорт</div>';
  }
  return { n: n, counts: { zakasneli: n }, html: soiBox('🚚 Транспорт — закъснели (' + n + ')', html, 'red') };
}

/* ЕДИНСТВЕНИЯТ списък със секциите на писмото — нова секция е нов ред. */
const SOI_SECTIONS = [
  { key: 'zadachi', load: soiLoadTasks, forStore: soiTasksFor },
  { key: 'zayavki', load: soiLoadOrders, forStore: soiOrdersFor },
  { key: 'transport', load: soiLoadTransport, forStore: soiTransportFor },
  { key: 'razliki', load: soiLoadDiffs, forStore: soiDiffsFor },
];

/* v28 (19.11.2026, решение на Тенчо): писмата изглеждат като останалите
   отчети. soiEmailShell — ДОСЛОВНО копие на reportEmailShell от
   send-scheduled-report (само името е друго; сверката е в
   tests/store-open-items.test.js). Секциите — кутии в стила на
   reportPostponedSectionHtml: малко главно заглавие с брой, рамкирана кутия,
   редове с разделител; закъснелите — червено, „до 2 работни дни" — оранжево.
   Текстът на редовете, бройките и правилата — непроменени. */
function soiEmailShell(headerTitle, headerSub, bodyHtml, footerText){
  return '<!DOCTYPE html><html lang="bg"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:20px;background:#e8ecf3;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;font-family:-apple-system,\'Segoe UI\',Arial,sans-serif;">' +
    '<div style="max-width:600px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 2px 18px rgba(30,39,97,.12);">' +
      '<div style="background:#1E2761;padding:26px 24px;">' +
        '<p style="color:#CADCFC;font-size:12px;letter-spacing:1px;text-transform:uppercase;margin:0 0 6px;">ТеМАХ Портал</p>' +
        '<h1 style="color:#fff;font-size:22px;margin:0 0 4px;font-weight:700;">'+headerTitle+'</h1>' +
        '<p style="color:#9DB3E8;font-size:13px;margin:0;">'+headerSub+'</p>' +
      '</div>' +
      '<div style="padding:20px;">' + bodyHtml + '</div>' +
      '<div style="padding:20px 24px 26px;text-align:center;">' +
        '<a href="'+PORTAL_URL+'" style="display:inline-block;background:#1E2761;color:#fff;text-decoration:none;font-size:13px;font-weight:700;padding:11px 26px;border-radius:7px;">Отвори в портала →</a>' +
        '<div style="font-size:11px;color:#9aa4b2;margin-top:14px;">'+footerText+'</div>' +
      '</div>' +
    '</div></body></html>';
}
const SOI_TONE: Record<string, { t: string; bg: string; bd: string; sub: string }> = {
  red:     { t: '#b91c1c', bg: '#FEF2F2', bd: '#FECACA', sub: '#FEE2E2' },
  orange:  { t: '#c2410c', bg: '#FFF7ED', bd: '#FED7AA', sub: '#FFEDD5' },
  amber:   { t: '#b45309', bg: '#FFFBEB', bd: '#FDE68A', sub: '#FEF3C7' },
  neutral: { t: '#1E2761', bg: '#F9FAFB', bd: '#E5E7EB', sub: '#F3F4F6' },
};
function soiBox(title: string, inner: string, tone: string): string {
  const c = SOI_TONE[tone] || SOI_TONE.neutral;
  return '<div style="margin-top:14px;">' +
    '<div style="font-size:11px;font-weight:700;color:' + c.t + ';text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px;">' + esc(title) + '</div>' +
    '<div style="background:' + c.bg + ';border:1px solid ' + c.bd + ';border-radius:8px;overflow:hidden;">' + inner + '</div>' +
    '</div>';
}
/* Подгрупа вътре в кутията — лента с цвета ѝ (labelHtml е вече екраниран). */
function soiSub(labelHtml: string, tone: string): string {
  const c = SOI_TONE[tone] || SOI_TONE.neutral;
  return '<div style="padding:6px 10px;font-size:12px;font-weight:700;color:' + c.t + ';background:' + c.sub + ';border-bottom:1px solid ' + c.bd + ';border-left:3px solid ' + c.t + ';">' + labelHtml + '</div>';
}
function soiRow(mainHtml: string, metaHtml: string): string {
  return '<div style="padding:8px 10px;border-bottom:1px solid #E5E7EB;background:#ffffff;"><div style="font-size:13px;font-weight:700;color:#1f2937;">' + mainHtml
    + '</div><div style="font-size:12px;color:#6b7280;line-height:1.5;margin-top:2px;">' + metaHtml + '</div></div>';
}
/* Обобщението: етикет на секция по ключ (нова секция без етикет → ключът). */
const SOI_SUM_LABEL: Record<string, string> = { zadachi: 'Задачи', zayavki: 'Заявки', transport: 'Транспорт', razliki: 'Разлики' };
function soiSumLabel(key: string): string { return SOI_SUM_LABEL[key] || key; }
function soiChip(text: string, on: boolean): string {
  return '<span style="display:inline-block;margin:0 6px 6px 0;padding:5px 11px;border-radius:14px;font-size:12px;font-weight:700;background:'
    + (on ? '#EEF2FF' : '#F3F4F6') + ';color:' + (on ? '#1E2761' : '#9CA3AF') + ';">' + text + '</span>';
}
/* Обект: „Задачи N · Заявки N · Разлики N" като чипове. */
function soiSummaryChips(parts: any[]): string {
  return '<div style="margin-bottom:4px;">' + parts.map((p) => soiChip(esc(soiSumLabel(p.key)) + ' ' + p.n, p.n > 0)).join('') + '</div>';
}
/* Регионален: малка таблица — по ред на обект. v29: ВСИЧКИ обекти на
   регионалния (blocks идва с празните); празният — нулите в сиво и
   „— няма незавършено" след името (сиво, нормален шрифт). */
const SOIR_EMPTY_NOTE = '<span style="font-weight:400;color:#9CA3AF;"> — няма незавършено</span>';
function soirSummaryTable(blocks: { store: string; parts: any[]; total?: number }[]): string {
  if (!blocks.length) return '';
  const keys = blocks[0].parts.map((p: any) => p.key);
  const th = 'padding:6px 8px;font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.3px;border-bottom:1px solid #E5E7EB;';
  const td = 'padding:6px 8px;font-size:13px;border-bottom:1px solid #F3F4F6;';
  return '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin-bottom:6px;">'
    + '<tr><th style="' + th + 'text-align:left;">Обект</th>' + keys.map((k: string) => '<th style="' + th + 'text-align:center;">' + esc(soiSumLabel(k)) + '</th>').join('') + '</tr>'
    + blocks.map((b) => '<tr><td style="' + td + 'font-weight:700;color:#1E2761;">' + esc(b.store) + (b.total ? '' : SOIR_EMPTY_NOTE) + '</td>'
      + b.parts.map((p: any) => '<td style="' + td + 'text-align:center;color:' + (p.n ? '#1f2937' : '#9CA3AF') + ';">' + p.n + '</td>').join('') + '</tr>').join('')
    + '</table>';
}
/* Лентата на обекта в писмото на регионалния. */
function soirStoreBand(store: string): string {
  return '<div style="margin:22px 0 2px;background:#1E2761;color:#ffffff;font-size:15px;font-weight:700;padding:9px 12px;border-radius:7px;">' + esc(store) + '</div>';
}
const SOI_FOOTER = 'Автоматичен репорт · ТеМАХ Портал';
function soiHtmlFor(store: string, parts: any[], bg: ReturnType<typeof bgNow>): string {
  return soiEmailShell('📋 Незавършено за ' + esc(store), esc(bgDate(bg.dateStr)) + ' · какво чака обекта',
    soiSummaryChips(parts) + soiStoreBody(parts), SOI_FOOTER);
}

/* v26: секциите — веднъж за пускането (общо за двете теми). */
async function soiLoadAll(supabase: any, bg: any): Promise<Record<string, any>> {
  const loaded: Record<string, any> = {};
  for (const s of SOI_SECTIONS) loaded[s.key] = await s.load(supabase, bg);
  return loaded;
}
/* v26: частите на един обект — ЕДИНСТВЕНОТО място, което пита SOI_SECTIONS за
   обект. Писмото на обекта и частта на обекта в писмото на регионалния идват
   оттук; нова секция влиза и в двете сама. */
function soiPartsFor(loaded: Record<string, any>, store: string, scope?: string[]) {
  /* scope — само при регионалния: обектите на получателя (секция, която не го
     ползва, го пренебрегва; „Заявки“ маха заявка между два негови обекта от
     частта на изпълнителя). */
  const parts = SOI_SECTIONS.map((s: any) => Object.assign({ key: s.key }, s.forStore(loaded[s.key], store, scope)));
  return { parts: parts, total: parts.reduce((a, p) => a + p.n, 0) };
}
/* Съдържанието на обекта (секциите) — без рамката на писмото. */
function soiStoreBody(parts: any[]): string {
  return '<!--soi-body-->' + parts.map((p) => p.html).join('') + '<!--/soi-body-->';
}
function soiTestBanner(text: string): string {
  return '<div style="max-width:600px;margin:0 auto 10px;font-family:Arial;background:#fef3c7;padding:8px 10px;border-radius:6px;font-size:12px;">ТЕСТОВ РЕЖИМ — предназначено за '
    + text + '</div>';
}
function soiWithBanner(html: string, banner: string): string {
  const m = /<body[^>]*>/.exec(html);
  return m ? html.slice(0, m.index + m[0].length) + banner + html.slice(m.index + m[0].length) : banner + html;
}

/* v26: ОБЩОТО пращане на двете теми (store_open_items и
   store_open_items_regional) — изнесено от runStoreOpenItems без промяна на
   правилата. item: { key (име в „без писмо:"), ref (ref_key в лога), to
   (масив адреси), banner (текст за тестовия режим, вече екраниран), subject,
   html, detail (за лога) }.
   v23: ЕДНО писмо на получателя — to = всичките адреси — вместо по писмо на
   адрес (таванът е ~30 обаждания на пускане). Изпратено = resend-email върна
   ok. Неуспех → редът в лога се маха и ключът влиза в „без писмо:".
   last_run_at НЕ се записва, ако има получател без писмо (извън тестовия
   режим): isDue пуска темата пак в същия прозорец (+15 мин), а
   notification_log пази вече пратените от второ писмо. Тестов режим
   (test_email) — по едно писмо на ключ до тестовия адрес, без лог,
   last_run_at се записва винаги (иначе второто събуждане би повторило
   всички тестови писма).
   v22: грешка при един ключ НЕ спира цикъла — влиза в errs (и в
   last_status), минава се на следващия. */
async function soiSendAll(supabase: any, topic: any, items: any[], unit: string) {
  let sent = 0, failed = 0, already = 0, done = 0;
  const errs: string[] = [];
  const noMail: string[] = [];
  for (const it of items) {
    let logged = false, okOne = false;
    try {
      if (topic.test_email) {
        if (await sendEmail(topic.test_email, it.subject, soiWithBanner(it.html, soiTestBanner(it.banner)))) { sent++; done++; } else { failed++; noMail.push(it.key); }
        continue;
      }
      const ins = await supabase.from('notification_log')
        .insert({ topic_key: topic.key, ref_key: it.ref, detail: it.detail });
      if (ins.error) { already++; continue; }
      logged = true;
      okOne = await sendEmail(it.to, it.subject, it.html);
      if (okOne) { sent++; } else { failed++; }
    } catch (e) {
      const msg = (e as Error).message || String(e);
      console.error(topic.key + ' ' + it.key + ': ' + msg);
      errs.push(it.key + ': ' + msg);
      failed++;
    }
    if (okOne) { done++; continue; }
    if (noMail.indexOf(it.key) < 0) noMail.push(it.key);
    if (logged) {
      await supabase.from('notification_log').delete().eq('topic_key', topic.key).eq('ref_key', it.ref);
    }
  }

  const upd: Record<string, unknown> = {
    last_recipients: items.reduce((a, it) => a + it.to.length, 0),
    last_status: (failed ? 'ГРЕШКА: ' : 'ok: ') + done + ' ' + unit + ', ' + sent + ' писма, ' + failed + ' неуспешни, '
      + already + ' вече пратени' + (topic.test_email ? ' (тест до ' + topic.test_email + ')' : '')
      + (noMail.length ? ' · без писмо: ' + noMail.join(', ') : '')
      + (errs.length ? ' · ' + errs.join('; ').slice(0, 300) : ''),
  };
  if (!noMail.length || topic.test_email) upd.last_run_at = new Date().toISOString();
  await supabase.from('notification_topics').update(upd).eq('key', topic.key);
  return { done: done, sent: sent, failed: failed, already: already, errs: errs, noMail: noMail };
}

async function runStoreOpenItems(supabase: any, topic: any, bg: any, dryRun: boolean) {
  if (!isBgWorkday(bg.dateStr)) {
    return { topic: topic.key, skipped: 'Неработен ден (' + bg.dateStr + ')', recipients: 0 };
  }
  const rec = await soiRecipients(supabase, topic.key);
  if (!rec.on) {
    return { topic: topic.key, skipped: 'Матрицата: групата store няма имейл за темата (' + (rec.channel || 'няма ред') + ')', recipients: 0 };
  }
  const loaded = await soiLoadAll(supabase, bg);

  const subject = (store: string) => 'ТеМАХ — Незавършено за ' + store + ' (' + bgDate(bg.dateStr).slice(0, 5) + ')';
  const plan: any[] = [];
  const empty: string[] = [];
  for (const store of Object.keys(rec.byStore).sort()) {
    const pf = soiPartsFor(loaded, store);
    if (!pf.total) { empty.push(store); continue; }
    plan.push({ store: store, to: rec.byStore[store], parts: pf.parts, total: pf.total });
  }

  const planned = plan.map((p) => {
    const row: any = { obekt: p.store, redove: p.total,
      poluchateli: p.to.map((r: any) => ({ name: r.name, email: r.email, role: r.role })) };
    for (const part of p.parts) row[part.key] = part.counts;
    return row;
  });
  if (dryRun) {
    return { topic: topic.key, dry_run: true, obekti: plan.length, bez_redove: empty,
      zadachi_skip: (loaded.zadachi && loaded.zadachi.skip) || null,
      recipients: plan.reduce((a, p) => a + p.to.length, 0), planned: planned };
  }

  const items = plan.map((p) => ({
    key: p.store, ref: bg.dateStr + '|' + p.store, to: p.to.map((r: any) => r.email),
    banner: esc(p.store) + ': ' + p.to.map((r: any) => esc(r.name) + ' &lt;' + esc(r.email) + '&gt;').join(', '),
    subject: subject(p.store), html: soiHtmlFor(p.store, p.parts, bg),
    detail: p.total + ' реда · ' + p.to.length + ' адреса',
  }));
  const r = await soiSendAll(supabase, topic, items, 'обекта');
  return { topic: topic.key, obekti: r.done, sent_emails: r.sent, failed_emails: r.failed, already_sent: r.already,
    bez_redove: empty.length, test_email: topic.test_email || null, errors: r.errs, bez_pismo: r.noMail };
}

/* ─────── ТЕМА: НЕЗАВЪРШЕНО ЗА ВАШИТЕ ОБЕКТИ (store_open_items_regional, v26) ───
   Решения на Тенчо (19.11.2026): ПО ЕДНО писмо на регионален, с отделна част
   за всеки негов обект — същото съдържание като писмото на обекта
   (soiPartsFor → soiStoreBody, без копие на логиката: всяка бъдеща секция
   влиза и тук). Отделна тема, делник 08:00 — отделно пускане от 07:45, за да
   не се съберат двете под тавана на обажданията (~30 на пускане).
   Регионалните излизат от overdue_tasks (задачите са тук) — с данни, не тук.

   Получатели — soirRecipients():
     · users: active, is_regional = true, имейл, непразни assigned_stores (без
       EXCLUDED_STORES). БЕЗ notify_groups 'regional' — групата не решава нищо
       тук (решение 19.11).
     · app_settings.soi_regional_extra — JSON масив [{email, stores}]:
       допълнителни получатели без да се пипа акаунтът (Тенчо за Кърджали и
       Раднево, решение 19.11 — assigned_stores на admin стеснява списъците му
       в портала). Същият имейл като регионален → обектите се сливат.
       Невалиден JSON → без допълнителни, предупреждение в резултата.
     · notification_overrides 'exclude' за темата се зачита.
   Матрица не трябва: превключвателят е notification_topics.active.

   Обектите на получателя — по азбучен ред; обект без редове (v29) остава в
   подзаглавието и в таблицата („— няма незавършено"), но без лента и тяло;
   нищо за всички обекти → без писмо. Лог „<дата>|regional|<имейл>".
   Пращането — soiSendAll (едно писмо на регионален, повторен опит при
   таван, last_run_at не се записва при неуспешни, test_email). */
const SOIR_EXTRA_KEY = 'soi_regional_extra';
function soirStoreList(v: unknown): string[] {
  const out: string[] = [];
  for (const s of (Array.isArray(v) ? v : [])) {
    const n = String(s == null ? '' : s).trim();
    if (n && EXCLUDED_STORES.indexOf(n) < 0 && out.indexOf(n) < 0) out.push(n);
  }
  return out;
}
async function soirRecipients(supabase: any, topicKey: string) {
  const { data: users } = await supabase.from('users').select('email,display_name,is_regional,assigned_stores')
    .eq('active', true);
  const { data: st } = await supabase.from('app_settings').select('key,value').eq('key', SOIR_EXTRA_KEY);
  const { data: ov } = await supabase.from('notification_overrides').select('user_email,mode').eq('topic_key', topicKey);
  const excluded = (ov || []).filter((o: any) => o.mode === 'exclude').map((o: any) => soiNorm(o.user_email));
  const byEmail: Record<string, any> = {};
  const order: string[] = [];
  const warnings: string[] = [];
  const add = (email: string, name: string, stores: string[], source: string) => {
    const k = soiNorm(email);
    if (!k || !stores.length || excluded.indexOf(k) >= 0) return;
    const cur = byEmail[k];
    if (!cur) { byEmail[k] = { email: String(email).trim(), name: name || String(email).trim(), stores: stores.slice(), sources: [source] }; order.push(k); return; }
    for (const s of stores) if (cur.stores.indexOf(s) < 0) cur.stores.push(s);
    if (cur.sources.indexOf(source) < 0) cur.sources.push(source);
  };
  for (const u of (users || [])) {
    if (!u || u.is_regional !== true || !u.email) continue;
    add(u.email, u.display_name, soirStoreList(u.assigned_stores), 'regional');
  }
  const raw = ((st || [])[0] || {}).value;
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    let extra: any = null;
    try { extra = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (_e) { extra = null; }
    if (!Array.isArray(extra)) warnings.push(SOIR_EXTRA_KEY + ': не е JSON масив — пренебрегнато');
    else for (const x of extra) {
      if (!x || !x.email) { warnings.push(SOIR_EXTRA_KEY + ': ред без имейл — пренебрегнат'); continue; }
      const u = (users || []).find((y: any) => soiNorm(y.email) === soiNorm(x.email));
      add(x.email, (u && u.display_name) || '', soirStoreList(x.stores), 'extra');
    }
  }
  const list = order.map((k) => byEmail[k]);
  for (const r of list) r.stores.sort((a: string, b: string) => a.localeCompare(b, 'bg'));
  list.sort((a, b) => String(a.name).localeCompare(String(b.name), 'bg'));
  return { list: list, warnings: warnings };
}
/* v29: blocks — ВСИЧКИ обекти на регионалния (и празните, total 0):
   подзаглавието и таблицата ги изброяват всички; лента и тяло — само
   обектите с редове. */
function soirHtml(name: string, blocks: { store: string; parts: any[]; total: number }[], bg: ReturnType<typeof bgNow>): string {
  return soiEmailShell('📋 Незавършено за вашите обекти', esc(bgDate(bg.dateStr)) + ' · ' + blocks.map((b) => esc(b.store)).join(', '),
    soirSummaryTable(blocks) + blocks.filter((b) => b.total > 0).map((b) => soirStoreBand(b.store) + soiStoreBody(b.parts)).join(''), SOI_FOOTER);
}
async function runStoreOpenItemsRegional(supabase: any, topic: any, bg: any, dryRun: boolean) {
  if (!isBgWorkday(bg.dateStr)) {
    return { topic: topic.key, skipped: 'Неработен ден (' + bg.dateStr + ')', recipients: 0 };
  }
  const rec = await soirRecipients(supabase, topic.key);
  if (!rec.list.length) {
    return { topic: topic.key, skipped: 'Няма регионални с обекти', recipients: 0, warnings: rec.warnings };
  }
  const loaded = await soiLoadAll(supabase, bg);

  const plan: any[] = [];
  const empty: string[] = [];
  for (const r of rec.list) {
    /* v29: all — всички обекти (за таблицата и подзаглавието); blocks — само
       с редове (ленти, тела, бройки, detail). */
    const all: any[] = [];
    for (const store of r.stores) {
      const pf = soiPartsFor(loaded, store, r.stores);
      all.push({ store: store, parts: pf.parts, total: pf.total });
    }
    const blocks = all.filter((b) => b.total > 0);
    if (!blocks.length) { empty.push(r.email); continue; }
    plan.push({ email: r.email, name: r.name, sources: r.sources, stores: r.stores, blocks: blocks, all: all,
      prazni: all.filter((b) => !b.total).map((b) => b.store),
      total: blocks.reduce((a, b) => a + b.total, 0) });
  }

  if (dryRun) {
    return { topic: topic.key, dry_run: true, regionalni: plan.length, bez_nishto: empty,
      zadachi_skip: (loaded.zadachi && loaded.zadachi.skip) || null, warnings: rec.warnings,
      planned: plan.map((p) => ({ email: p.email, name: p.name, source: p.sources.join('+'), obekti_vsichki: p.stores,
        obekti_prazni: p.prazni, redove: p.total, obekti: p.blocks.map((b: any) => {
          const row: any = { obekt: b.store, redove: b.total };
          for (const part of b.parts) row[part.key] = part.counts;
          return row;
        }) })) };
  }

  const items = plan.map((p) => ({
    key: p.name, ref: bg.dateStr + '|regional|' + soiNorm(p.email), to: [p.email],
    banner: esc(p.name) + ' &lt;' + esc(p.email) + '&gt; — обекти: ' + p.blocks.map((b: any) => esc(b.store)).join(', '),
    subject: 'ТеМАХ — Незавършено за вашите обекти (' + bgDate(bg.dateStr).slice(0, 5) + ')',
    html: soirHtml(p.name, p.all, bg),
    detail: p.total + ' реда · ' + p.blocks.length + ' обекта',
  }));
  const r = await soiSendAll(supabase, topic, items, 'регионални');
  return { topic: topic.key, regionalni: r.done, sent_emails: r.sent, failed_emails: r.failed, already_sent: r.already,
    bez_nishto: empty.length, test_email: topic.test_email || null, errors: r.errs, bez_pismo: r.noMail, warnings: rec.warnings };
}

/* ─────── ТЕМА: КАКВО ОСТАВА ЗА ДНЕС (store_today_left, v34) ─────────
   Искане на Теодор, решения на Тенчо (18.12.2026). ПО ЕДНО писмо на обект,
   всеки ден, до управителя и склада на обекта (STL_ROLES — БЕЗ info, kasa и
   регионалните): задачите от Бюлетина със срок ДНЕС (по София), които към
   момента на пращането НЕ са отметнати за обекта.

   Наборът и отметката — buildTodayDeadlines(…, allDay=true), същото като
   напомнянето today_deadlines, без прозореца на часа: еднократни със срок днес
   (прозоречната — само в деня на срока), многоседмичните със срок днес,
   постоянните за днешния ден (без изключените за седмицата — глобално и за
   обекта, bulSkipHidden), пренесените ЗА ДНЕС (postponed_to; само за
   отложилия обект), без „не се отнася за нас". Отметнато = ред в
   task_completions, както в Бюлетина — и за автоматичните (оборот, Стока на
   път, За връщане, Разлики, Палети, Минуси, Зареждане): всички пишат там
   (тригери / кронове / запис на оборота / runMinusAutoTick), Бюлетинът чете
   само оттам. Старите просрочени и клиентските заявки — НЕ (те са в
   сутрешното store_open_items).

   Ред на задача: име (+ „до чч:мм" при час, „⏱ пренесена") и за автоматичната
   — „отмята се от <таб>" (STL_AUTO_TAB — копие на BUL_AUTO_MODULES[…].tab от
   bulletin.js, сверка в tests/store-today-left.test.js; Минуси — само за
   обект от app_settings.minus_stores, иначе отметката е ръчна).
   НЕ влиза само задачата с linked_module 'oborot' („Вечерен оборот" —
   ключът в BUL_AUTO_MODULES; STL_SKIP_LINKS) — по връзката, не по име.
   Всички останали задачи за деня влизат независимо от часа си (решение на
   Тенчо 18.12: управителят трябва да ги възложи, преди да си тръгне).
   Обект без нищо останало (всичко отметнато или няма задачи) → същото писмо
   с един ред вместо списъка — STL_ALL_DONE (v35, искане на Теодор 26.12).

   Час: делник 16:50, събота и неделя 16:00 — ДВА отделни крона
   (store-today-left-weekday / -weekend, двата UTC кандидата + проверка за
   часа в София) с тяло {"topic_key":"store_today_left","scheduled":true}.
   Кронът на 15 мин не я пуска (STL_OWN_CRON в isDue) — 16:50 не е на мрежата
   му. scheduled=true + active=false → skipped; ръчното пускане от портала
   (без scheduled) минава, както при другите теми. Лог „<дата>|<обект>",
   test_email и повторен опит — soiSendAll. Без push. */
const STL_ROLES = ['manager', 'sklad'];
/* Часът на пращането — същият като в кроновете (store-today-left-data.sql):
   делник 16:50, събота и неделя 16:00. САМО за показване (dry_run
   chas_na_prashtane); сверката с кроновете е в теста. Не филтрира нищо. */
const STL_SEND_TIME_WEEKDAY = '16:50';
const STL_SEND_TIME_WEEKEND = '16:00';
function stlSendTime(bg: any): string {
  return bg.isoWeekday === 6 || bg.isoWeekday === 7 ? STL_SEND_TIME_WEEKEND : STL_SEND_TIME_WEEKDAY;
}
/* Автоматичните модули, чиито задачи НЕ влизат — по връзката на задачата.
   'oborot' = ключът на „Вечерен оборот" в BUL_AUTO_MODULES (bulletin.js). */
const STL_SKIP_LINKS = ['oborot'];
function stlIncluded(it: any): boolean {
  return STL_SKIP_LINKS.indexOf(it.link || '') < 0;
}
const STL_AUTO_TAB: Record<string, string> = {
  'oborot': 'Вечерен оборот',
  'transit': 'Стока на път',
  'stock-returns-complaint': '„За връщане"',
  'stock-returns-diff': '„За връщане"',
  'stock-diff': 'Разлики',
  'supply': 'Зареждане',
  'minusi': 'Минуси',
  'pallets': 'Палети',
};
function stlItemText(it: any, minusStores: string[], store: string): string {
  const tab = it.link ? STL_AUTO_TAB[it.link] : null;
  const auto = !!tab && (it.link !== 'minusi' || minusStores.indexOf(store) >= 0);
  const meta: string[] = [];
  if (it.dueTime) meta.push('до ' + it.dueTime);
  if (it.carried) meta.push('⏱ пренесена');
  if (auto) meta.push('отмята се от ' + tab);
  return (it.isRec ? '🔁 ' : '') + it.title + (meta.length ? ' — ' + meta.join(' · ') : '');
}
function stlSortItems(a: any[]): any[] {
  return a.slice().sort((x, y) => String(x.dueTime || '99:99').localeCompare(String(y.dueTime || '99:99'))
    || String(x.title).localeCompare(String(y.title), 'bg'));
}
const STL_ALL_DONE = '✅ Няма незавършени задачи за днес — всичко е отметнато.';
/* Клиент, който записва грешките при четене в errs. Помощните четения на
   buildTodayDeadlines приемат грешката за празен списък — без това провалена
   заявка би излязла като „всичко е отметнато". */
function stlWatchReads(supabase: any, errs: string[]): any {
  const wrap = (q: any, table: string): any => new Proxy(q, {
    get(t: any, k: any) {
      if (k === 'then') {
        return (res: any, rej: any) => t.then((r: any) => {
          if (r && r.error) errs.push(table + ': ' + (r.error.message || String(r.error)));
          return r;
        }).then(res, rej);
      }
      const v = t[k];
      return typeof v === 'function' ? (...a: any[]) => wrap(v.apply(t, a), table) : v;
    },
  });
  return { from: (table: string) => wrap(supabase.from(table), table) };
}
function stlHtmlFor(store: string, lines: string[], bg: ReturnType<typeof bgNow>): string {
  if (!lines.length) {
    return soiEmailShell('🕓 Какво остава за днес', esc(store) + ' · ' + esc(bgDate(bg.dateStr)),
      '<div style="margin-top:14px;padding:14px 12px;background:#F0FDF4;border:1px solid #BBF7D0;border-radius:8px;font-size:14px;font-weight:700;color:#15803d;line-height:1.45;">' + esc(STL_ALL_DONE) + '</div>', SOI_FOOTER);
  }
  const rows = lines.map((l) => '<div style="padding:9px 10px;border-bottom:1px solid #E5E7EB;background:#ffffff;font-size:14px;color:#1f2937;line-height:1.45;">☐ ' + esc(l) + '</div>').join('');
  return soiEmailShell('🕓 Какво остава за днес', esc(store) + ' · ' + esc(bgDate(bg.dateStr)),
    soiBox('Неотметнати задачи със срок днес (' + lines.length + ')', rows, 'amber'), SOI_FOOTER);
}
async function runStoreTodayLeft(supabase: any, topic: any, bg: any, dryRun: boolean) {
  const rec = await soiRecipients(supabase, topic.key, STL_ROLES);
  if (!rec.on) {
    return { topic: topic.key, skipped: 'Матрицата: групата store няма имейл за темата (' + (rec.channel || 'няма ред') + ')', recipients: 0 };
  }
  const readErrs: string[] = [];
  const built: any = await buildTodayDeadlines(stlWatchReads(supabase, readErrs), bg, true);
  const { data: ms } = await supabase.from('app_settings').select('key,value').eq('key', 'minus_stores');
  const minusStores = mnuParseStores(((ms || [])[0] || {}).value);

  const sendTime = stlSendTime(bg);
  const plan: any[] = [];
  const empty: string[] = [];
  for (const store of Object.keys(rec.byStore).sort()) {
    const mine = ((built.byStore && built.byStore[store]) ? built.byStore[store].items : [])
      .filter((it: any) => stlIncluded(it));
    if (!mine.length) {
      empty.push(store);
      if (readErrs.length) continue;   /* не знаем дали е отметнато — без писмо */
    }
    plan.push({ store: store, to: rec.byStore[store], lines: stlSortItems(mine).map((it) => stlItemText(it, minusStores, store)) });
  }
  if (dryRun) {
    return { topic: topic.key, dry_run: true, date: bg.dateStr, chas_na_prashtane: sendTime, obekti: plan.length, bez_zadachi: empty,
      read_errors: readErrs, skip: built.skip || null, recipients: plan.reduce((a, p) => a + p.to.length, 0),
      planned: plan.map((p) => ({ obekt: p.store, zadachi: p.lines,
        poluchateli: p.to.map((r: any) => ({ name: r.name, email: r.email, role: r.role })) })) };
  }
  const items = plan.map((p) => ({
    key: p.store, ref: bg.dateStr + '|' + p.store, to: p.to.map((r: any) => r.email),
    banner: esc(p.store) + ': ' + p.to.map((r: any) => esc(r.name) + ' &lt;' + esc(r.email) + '&gt;').join(', '),
    subject: 'ТеМАХ — Какво остава за днес · ' + p.store + ' (' + bgDate(bg.dateStr).slice(0, 5) + ')',
    html: stlHtmlFor(p.store, p.lines, bg),
    detail: p.lines.length + ' задачи · ' + p.to.length + ' адреса',
  }));
  const r = await soiSendAll(supabase, topic, items, 'обекта');
  if (readErrs.length) {
    const msg = 'ГРЕШКА при четене: ' + readErrs.join('; ').slice(0, 300) + ' · без писмо: ' + (empty.concat(r.noMail).join(', ') || 'няма') + ' · пратени ' + r.sent;
    console.error(topic.key + ': ' + msg);
    await supabase.from('notification_topics').update({ last_status: msg }).eq('key', topic.key);
  }
  return { topic: topic.key, obekti: r.done, sent_emails: r.sent, failed_emails: r.failed, already_sent: r.already,
    read_errors: readErrs, bez_zadachi: empty.length, test_email: topic.test_email || null, errors: r.errs, bez_pismo: r.noMail };
}

/* ЕДИНСТВЕНИЯТ списък с темите, които имат строител. notification_topics
   държи единайсет реда; строители тук има за петте отдолу. Останалите са редове
   в базата и нищо повече — събудят ли се, връщат skipped.

   Списъкът е МАСИВ ОТ ДВОЙКИ ключ→строител нарочно: гол масив с ключове и
   отделна верига от if-ове са два списъка, които се разминават мълчаливо.
   Тук ключът и функцията стоят на един ред и не могат да се разделят.

   Отсреща в admin.js стои NOTIF_IMPLEMENTED_TOPICS — но той е двойки
   ключ→ИМЕ НА ФУНКЦИЯ, не копие на ключовете: екранът приглушава темите без
   строител, заключва превключвателя им и КАЗВА коя едж функция обслужва всяка.
   Порталът няма как да прочете тези файлове по време на изпълнение, затова е
   копие; трите се менят ЗАЕДНО.

   Източниците са ТРИ, не два (28.09.2026): този списък, TOPIC_KEY в
   send-routed-report (темата weekly_routed се обслужва ОТТАМ, не оттук) и
   admin.js. tests/admin-notifications.test.js чете и трите от файловете и
   пада, ако се разминат. */
const IMPLEMENTED_TOPICS = [
  { key: 'overdue_tasks',   run: runOverdueTasks },
  { key: 'today_deadlines', run: runTodayDeadlines },
  { key: 'promo_expiring',  run: runPromoExpiring },
  { key: 'deadline_passed', run: runDeadlinePassed },
  { key: 'loading_lists_pending', run: runLoadingListsPending },
  { key: 'minus_unfilled', run: runMinusUnfilled },
  { key: 'store_open_items', run: runStoreOpenItems },
  { key: 'store_open_items_regional', run: runStoreOpenItemsRegional },
  { key: 'store_today_left', run: runStoreTodayLeft },
];

async function runTopic(supabase: any, topic: any, bg: any, dryRun: boolean) {
  const impl = IMPLEMENTED_TOPICS.find((x) => x.key === topic.key);
  if (!impl) return { topic: topic.key, skipped: 'Темата още не е реализирана в кода' };
  return await impl.run(supabase, topic, bg, dryRun);
}

/* deadline_passed е тук, защото часът е на ЗАДАЧАТА, не на темата:
   scheduled_time на реда би бил един за всички задачи, а те са с часове
   08:30, 10:00, 11:00, 16:00 и пет в 20:00. Еднократността за деня също не
   върши работа — на ден има по няколко слота. Пази я notification_log, с
   ref_key по дата+задача+слот.

   promo_expiring НЕ е тук нарочно — виж бележката в runPromoExpiring.
   Темата е с фиксиран час 08:30 и стандартната логика на isDue я покрива;
   вписването ѝ тук би махнало И проверката за час, И еднократността за деня,
   тоест кронът щеше да я опитва на всеки 15 минути с единствена защита
   notification_log. */
const WINDOWED_TOPICS = ['today_deadlines', 'deadline_passed'];
/* v34: теми със СОБСТВЕН крон (час извън мрежата на 15 мин) — кронът на 15
   мин не ги пуска никога, каквото и да пише в scheduled_time. */
const STL_OWN_CRON = ['store_today_left'];

function isDue(topic: any, bg: any): boolean {
  if (!topic.active) return false;
  if (STL_OWN_CRON.indexOf(topic.key) >= 0) return false;
  const weekdayOk = topic.schedule_type === 'weekly'
    ? topic.day_of_week === bg.dow
    : (Array.isArray(topic.weekdays) && topic.weekdays.length
        ? topic.weekdays.indexOf(bg.isoWeekday) >= 0 : true);
  if (!weekdayOk) return false;

  if (WINDOWED_TOPICS.indexOf(topic.key) >= 0) return true;

  if (!topic.scheduled_time) return false;
  const [h, m] = String(topic.scheduled_time).split(':').map(Number);
  const schedMin = h * 60 + m;
  const nowMin = bg.hours * 60 + bg.minutes;
  if (nowMin < schedMin || nowMin - schedMin > 15) return false;
  if (topic.last_run_at && String(topic.last_run_at).slice(0, 10) === bg.dateStr) return false;
  return topic.schedule_type === 'weekly' || topic.schedule_type === 'daily';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: CORS });
  RUN_T0 = Date.now();   /* v23: бюджетът за повторен опит при таван е от началото на пускането */
  try {
    const supabase = createClient(SB_URL, SB_SERVICE_KEY);
    let body: any = {};
    try { body = await req.json(); } catch (_e) { body = {}; }
    const bg = bgNow(new Date());
    const dryRun = body.dry_run === true;

    /* Само автоматичната отметка на Минуси — за ръчен dry_run / проверка. */
    if (body.minus_auto_tick === true) {
      const tick = await runMinusAutoTick(supabase, bg, dryRun);
      return Response.json({ ok: true, mode: 'minus_auto_tick', bg_date: bg.dateStr, result: tick }, { headers: CORS });
    }

    /* v18 — само получателите (правилото), нищо не се праща и не се пише. */
    if (body.recipients_only === true) {
      let q = supabase.from('notification_topics').select('*');
      if (body.topic_key) q = q.eq('key', body.topic_key);
      const { data: roTopics, error: roErr } = await q;
      if (roErr) {
        console.error('bulletin-notify recipients_only: notification_topics: ' + roErr.message);
        return Response.json({ ok: false, error: 'notification_topics: ' + roErr.message }, { headers: CORS, status: 500 });
      }
      const list = (roTopics || []).filter((t: any) => RO_TOPIC_KEYS.indexOf(t.key) >= 0);
      if (body.topic_key && !list.length) {
        return Response.json({ ok: false, error: 'Няма такава тема: ' + body.topic_key }, { headers: CORS, status: 404 });
      }
      const out: Record<string, any> = {};
      for (const t of list) {
        try { out[t.key] = await topicRecipientsOnly(supabase, t, bg); }
        catch (e) { console.error('bulletin-notify recipients_only ' + t.key + ': ' + (e as Error).message); out[t.key] = { topic: t.key, error: (e as Error).message }; }
      }
      return Response.json({ ok: true, recipients_only: true, bg_date: bg.dateStr, topics: out }, { headers: CORS });
    }

    if (body.topic_key) {
      const { data: topics } = await supabase
        .from('notification_topics').select('*').eq('key', body.topic_key).limit(1);
      if (!topics || !topics.length) {
        return Response.json({ ok: false, error: 'Няма такава тема: ' + body.topic_key }, { headers: CORS, status: 404 });
      }
      /* v19: {"as_of":"гггг-мм-дд"} — САМО с dry_run и САМО за
         store_open_items: какво би излязло в 08:00 на тази дата (сверка в
         почивен ден). Без dry_run се пренебрегва. */
      /* v34: собственият крон на store_today_left праща scheduled=true —
         изключената тема не тръгва (ръчното пускане без scheduled — да). */
      if (body.scheduled === true && !topics[0].active) {
        return Response.json({ ok: true, mode: 'scheduled_topic', bg_date: bg.dateStr,
          result: { topic: topics[0].key, skipped: 'Темата е изключена (active = false)' } }, { headers: CORS });
      }
      const runBg = dryRun && (topics[0].key === 'store_open_items' || topics[0].key === 'store_open_items_regional' || topics[0].key === 'store_today_left') && /^\d{4}-\d{2}-\d{2}$/.test(String(body.as_of || ''))
        ? bgNow(new Date(body.as_of + 'T06:00:00Z')) : bg;
      const result = await runTopic(supabase, topics[0], runBg, dryRun);
      return Response.json({ ok: true, mode: 'manual', bg_date: runBg.dateStr, result: result }, { headers: CORS });
    }

    const { data: topics } = await supabase
      .from('notification_topics').select('*').eq('active', true);

    const due = (topics || []).filter((t: any) => isDue(t, bg));
    const results = [];
    /* При ВСЯКО пускане, извън темите и ПРЕДИ тях: deadline_passed (писмото
       „не са подали“) и today_deadlines четат task_completions — обект,
       попълнил минусите преди това пускане, трябва вече да е отметнат.
       Хвърли ли — темите пак минават; грешката е в лога. */
    let minusTick: any = null;
    try { minusTick = await runMinusAutoTick(supabase, bg, dryRun); }
    catch (e) { console.error('minus_auto_tick: ' + (e as Error).message); minusTick = { step: 'minus_auto_tick', error: (e as Error).message }; }

    for (const t of due) { results.push(await runTopic(supabase, t, bg, dryRun)); }

    return Response.json({
      ok: true, mode: 'scheduled', bg_date: bg.dateStr,
      bg_time: bg.hours + ':' + String(bg.minutes).padStart(2, '0'),
      checked: (topics || []).length, ran: results.length, results: results,
      minus_auto_tick: minusTick,
    }, { headers: CORS });

  } catch (e) {
    const err = e as Error;
    /* v22: следа в function_logs — до 17.11 този catch не логваше нищо и
       текстът на грешката се губеше (pg_net прекъсва чакането на 5 сек). */
    console.error('bulletin-notify 500: ' + (err && err.message) + (err && err.stack ? '\n' + err.stack : ''));
    return Response.json({ ok: false, error: err.message }, { headers: CORS, status: 500 });
  }
});
