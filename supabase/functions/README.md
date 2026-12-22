# Edge Functions — ТеМАХ Портал

Изходният код на **четиринайсетте** Edge Functions на проекта
`xiwkdiqqplgdcrkewgtv`. Сверен с живите версии на **27.08.2026** през
`get_edge_function`; `send-scheduled-report` и `send-routed-report` —
отново на **11.09.2026**; `bulletin-notify` — на **20.09.2026**, а
`send-scheduled-report` — на **23.09.2026**, през
`supabase functions download --use-api` (обратно четене след деплой,
байт в байт срещу `git cat-file blob HEAD:`); `send-scheduled-report` (v52) и
`send-routed-report` (v16) — на **29.09.2026** през `get_edge_function`, байт в
байт срещу `c772fcd`; `send-scheduled-report` (v53) — на **30.09.2026** през
`get_edge_function`, байт в байт срещу `ee4931f`; `send-scheduled-report` (v55) —
на **01.10.2026** през `get_edge_function`, байт в байт срещу `65f3eb8`. И тринайсетте са деплойнати (`admin-users` — от 29.09.2026). `send-scheduled-report` (v60) — на **06.10.2026** през `supabase functions download --use-api`, байт в байт срещу `24f36cb`; `send-scheduled-report` (v61) — на **08.10.2026** през `supabase functions deploy` (CLI) и обратно четене през `download --use-api`, байт в байт срещу комитнатия `index.ts` (`ezbr_sha256` `c3adb4f7…b94b`); `send-scheduled-report` (v62) — на **09.10.2026** през `supabase functions deploy` (CLI) и обратно четене през `download --use-api`, байт в байт срещу `1174fb7` (341 758 байта, `ezbr_sha256` `0b744451…f56b`); `send-scheduled-report` (v65) — на **15.10.2026** през `supabase functions deploy` (CLI) и обратно четене през `download --use-api`, байт в байт срещу `0143064` (348 615 байта, `ezbr_sha256` `242ff984…fa62`); `send-scheduled-report` (v66) — на **16.10.2026** през `supabase functions deploy` (CLI) и обратно четене през `download --use-api`, байт в байт срещу `a90d2c4` (350 773 байта, `ezbr_sha256` `ccf4b452…8f7a`); `send-scheduled-report` (v67) — на **18.10.2026** през `supabase functions deploy` (CLI) и обратно четене през `download --use-api`, байт в байт срещу `5ea0054` (351 390 байта, `ezbr_sha256` `5a8b792e…f355`). `send-scheduled-report` (v70) — на **23.10.2026** през `supabase functions deploy` (CLI) от `git archive f4f9c62` и обратно четене през `download --use-api`, байт в байт срещу `f4f9c62` (361 279 байта, `ezbr_sha256` `c64d9052…dd05`, `verify_jwt` true); преди деплоя живата беше версия 69 със съдържанието на v67 (байт в байт `624ae24`). `send-scheduled-report` (v71) — на **23.10.2026** по същия начин от `git archive ac47374`; обратно четене през `download --use-api` — байт в байт срещу `ac47374` (363 137 байта, `ezbr_sha256` `00694227…eacab`, `verify_jwt` true); преди деплоя живата (v70) беше байт в байт `02fb8a1`. `send-scheduled-report` (v72) — на **26.10.2026** по същия начин от `git archive d60aa55`; обратно четене през `download --use-api` — байт в байт срещу `d60aa55` (364 395 байта, `ezbr_sha256` `81195a52…7007`, `verify_jwt` true); преди деплоя живата (v71) беше байт в байт `4097af3`. `send-scheduled-report` (v73) — на **26.10.2026** през `supabase functions deploy` (CLI) от worktree-а на `68a58fc` (`git diff --quiet` чист); обратно четене през `download --use-api` — байт в байт срещу `68a58fc` (366 732 байта, `ezbr_sha256` `1ab00707…40d4`, `verify_jwt` true); преди деплоя живата (v72) беше байт в байт `514abb0`. `send-scheduled-report` (версия 81, бележка v68 — `recipients_only` и „Изпрати сега“ през функцията) — на **12.11.2026** през `supabase functions deploy` (CLI) от `git archive 4aa2b2d`; обратно четене през `download --use-api` — байт в байт срещу `4aa2b2d` (415 270 байта, `ezbr_sha256` `79b554c3…b197`, `verify_jwt` true); преди деплоя живата (v80) беше байт в байт `a893b2c`. `send-scheduled-report` (версия 83, бележка v70 — „Сторна с по-малка нова сума“ през `stornoIndicator`) — на **13.11.2026** през `supabase functions deploy` (CLI) от worktree-а на `b9b2931` (`git diff --quiet` чист); обратно четене през `download --use-api` — байт в байт срещу `b9b2931` (418 598 байта, `ezbr_sha256` `2a6e44e3…f8c0`, `verify_jwt` true); преди деплоя живата (v82) беше байт в байт `1250db7`. `send-scheduled-report` (версия 84, бележка v71 — Разлики 6в-3: колона „чака ЦО / регионалния“ и секция „Разлики — чакат склада“) — на **19.11.2026** през `supabase functions deploy` (CLI) от worktree-а на `02475b1` (`git diff --quiet` чист); обратно четене през `download --use-api` — байт в байт срещу `02475b1` (428 927 байта, `ezbr_sha256` `e4d80478…32a9`, `verify_jwt` true); преди деплоя живата (версия 83) беше байт в байт `0c8fc3e` / `eec779a`. `send-scheduled-report` (версия 86, бележка v73 — „Стока на път“ в три групи по отговора) — на **20.11.2026** през `supabase functions deploy` (CLI) от worktree-а на `59b4212` (`git diff --quiet` чист); обратно четене през `download --use-api` — байт в байт срещу `59b4212` (449 666 байта, `ezbr_sha256` `3f2df4f1…9cc34`, `verify_jwt` true); преди деплоя живата (версия 85) беше байт в байт `dee4569`. `resend-email` (v60) — на **19.10.2026** през `supabase functions deploy --use-api` (CLI, временна папка с `config.toml` за входа `send-email.ts` — в репото такъв файл няма) и обратно четене през `download --use-api`, байт в байт срещу `a1202de` (22 782 байта, `ezbr_sha256` `9a4e16c2…1ea6`, `verify_jwt` true). `resend-email` (v61) — на **20.10.2026** по същия начин, от `git archive f48b01b` (17 файла: `send-email.ts` + 16-те от `vendor/denomailer@1.6.0/`; README-то не е в графа на импортите и не се качва); обратно четене през `download --use-api` и `get_edge_function` — 17/17 байт в байт срещу `f48b01b` (`ezbr_sha256` `8efcbaba…1e61`, `verify_jwt` true).

## ⚠️ Репото е ОГЛЕДАЛО, не източник

**Деплоят е РЪЧЕН.** Няма CI стъпка и няма `supabase functions deploy` в
GitHub Action. **От 18.09.2026 `supabase` CLI е инсталиран и логнат** на
машината на Тенчо и е предпочитаният път — той качва файла ОТ ДИСКА, тоест
нищо не минава през изхода на сесията и няма как payload-ът да се скъса:

```bash
supabase functions deploy ИМЕ --project-ref xiwkdiqqplgdcrkewgtv
```

Деплойва РАБОТНОТО ДЪРВО, не комита — затова преди деплоя
`git diff --quiet HEAD -- supabase/functions/` трябва да мине. Обратното
четене е `supabase functions download ИМЕ --use-api --workdir <папка>`.

Че деплоят е ръчен, не се променя. Следствието е в двете посоки и трябва да
се чете буквално:

- **Промяна в тази папка НЕ стига до живо.** Файлът тук може да е поправен,
  докато сървърът продължава да върти старото — редакцията не е деплой.
- **Деплой, направен направо в Dashboard-а, НЕ стига дотук.** Редактираш ли
  после файла в репото, презаписваш чужда промяна, без да я видиш.

Затова: **преди редакция изтегли живата версия и я сравни; след ръчен деплой
обнови файла тук.** Разминаването е тихо — нищо не гърми, докато някой не
прочете грешния файл и не повярва.

Сверката на 27.08.2026 го показа на живо: `dynamic-responder` в репото беше
изостанал с цял блок (поправката от 26.08.2026 за `Authorization` заглавния
ред и `last_sent_at` само при успех) — 4249 байта тук срещу 5579 живи.

## Таблица

`ver.` е броячът на деплоите в Supabase, **не** ръчната бележка `vN:` в
началото на някои файлове — двете не съвпадат и не бива да се съпоставят.

| Слуг | ver. | Файл | За какво служи | Кой го вика | JWT |
|---|---|---|---|---|---|
| `auth-login` | 19 | `index.ts` + `_shared/session.ts` | Логин: само bcrypt срещу `password_hash` (от 30.09.2026 колоната `password` не се чете); от 28.09.2026 връща и подписан пропуск `session` | портал — `shared.js` | ✅ |
| `auth-set-password` | 19 | `index.ts` + `_shared/session.ts` | Смяна/ресет на парола (мин. 4 символа), пише само `password_hash`; от 28.09.2026 ресетът БЕЗ стара парола иска админски пропуск, иначе 403 | портал — `shared.js` (своята, със стара парола), `admin.js` (ресет, с `session`) | ✅ |
| `resend-email` | 61 | **`send-email.ts`** + `vendor/denomailer@1.6.0/` | Праща И имейл (SMTP `mail.temax.bg`, от 19.10.2026 от `portal@temax.bg`), И push — по поле `type`; от 19.10.2026 незадължително `from_name` — показвано име в „От“ (само Разлики до доставчик); от 20.10.2026 прикачените файлове с един запис (локално копие на denomailer) и име по RFC 2231 | портал — `email.js`, `push.js`; и четирите крон функции по-долу | ✅ |
| `portal-push` | 27 | `index.ts` | Push през OneSignal — до всички или по таг `store_name` | портал — `push.js` (`osSend`) | ✅ |
| `bulletin-notify` | 52 | `index.ts` | Известията от Бюлетина: теми `overdue_tasks`, `today_deadlines`, `deadline_passed`, `promo_expiring`; от 20.09.2026 и `loading_lists_pending` — товарен лист, изпратен преди 48 ч и още неотметнат (v8); от 23.10.2026 и `minus_unfilled` — Минуси: незакрити и непопълнени, push до обекта в делник 10:00 (v13); от 26.10.2026 писмото `deadline_passed` носи блок „⏱ Отложили (N)“ — обект → дд.мм — коментар, само показване, броенето непипнато (v14); от 28.10.2026 `minus_unfilled` брои и МНОГОКРАТНИЯ минус без становище — 3+ реда 955 за 30 дни по обект + материал, `app_settings` `minus_multi_count` / `minus_multi_days` (v15); от 29.10.2026 АВТОМАТИЧНА ОТМЕТКА на „СПРАВКА МИНУСИ“ (`runMinusAutoTick`, не е тема — при всяко пускане след темите): обект от `minus_stores` с 0 непопълнени след днешното качване в `minus_uploads` (или, без качване, от due_time на задачата — днес 20:00 — до края на деня), стъпката тече ПРЕДИ темите → `task_completions` `auto:minusi`; ръчно `{"minus_auto_tick":true,"dry_run":true}` (v16); от 12.11.2026 `{"recipients_only":true[,"topic_key":…]}` — КОЙ получава по правилото (`resolveRecipients` / `resolveTaskRecipients`), без днешните данни, без писмо, без запис и без автоматичната отметка (v18); от 16.11.2026 тема `store_open_items` — „Незавършено за обекта“: делник 07:45 по едно писмо на обект до manager / sklad / info (просрочени задачи + клиентски заявки закъснели / до 2 работни дни), `as_of` само с dry_run (v19); от 16.11.2026 в `store_open_items` ефективният срок на клиентска заявка е `co_eta` при processed с `co_eta`, иначе `delivery` — закъсняла, до 2 работни дни, просрочие (= `co_overdue`), двете дати на реда (v20); от 16.11.2026 при `co_eta` = `delivery` една дата и „+1 работен ден“ в единствено число (v21); от 17.11.2026 хвърлящ fetch в `sendEmail` е неуспешно писмо, не изключение, `store_open_items` е с try/catch на обект и `last_run_at` винаги, `console.error` в общия catch (v22); от 18.11.2026 `store_open_items` праща ЕДНО писмо на обект (`to` = масив с адресите), при таван на обажданията (RateLimitError / 429) едно изчакване по „Retry after“ (≤45 с, бюджет 100 с) и още един опит за имейл и push, push не хвърля, обект без писмо → `last_run_at` не се записва и 08:00 опитва пак (v23); от 19.11.2026 в `store_open_items` секция „Разлики — чакат вас“ — правилото на „Решени редове“ за обекта (`sdStoreMustAct`), „За заприхождаване“ / „За връщане“, до 10 + „и още N“, обект само с разлики получава писмо (v24); от 19.11.2026 в `loading_lists_pending` ред „🔀 За друг обект“ не е чакащ (`wrong_store is null`, като `llHandled` / `notifLoadingListsPending`), двойка лист+обект само с такива редове не влиза, единиците — „палет / руло / извънгабаритен N от M“ като `llKindLabel` (досега „рула“ и `oversize`), писмото казва и „за друг обект“ (v25); от 19.11.2026 тема `store_open_items_regional` — „Незавършено за вашите обекти“: делник 08:00 по ЕДНО писмо на регионален с част за всеки негов обект (същите секции като писмото на обекта), получатели `is_regional` + `assigned_stores` + `app_settings.soi_regional_extra`, лог `<дата>|regional|<имейл>`; пращането на двете теми — общото `soiSendAll` (v26; деплойнато като версия 40 преди v25 на loading_lists_pending); v25 + v26 заедно — версия 41 (19.11.2026, от `1f2f88e`, обратно четене = комита); от 19.11.2026 `minus_unfilled` казва и „· N минус(а) с отворена разлика“ — уникални кодове с ред 955 на обекта (закрит или не), с неприключен ред в Разлики (`sdIsClosed`) и ход на обекта (`sdStoreMustAct` или `diffLineWaitsStore` + размените), само N > 0 → известието пак тръгва, разликите не се заредиха → без N (`od_error`), броят непопълнени и авто-отметката — непипнати (v27 — версия 42, от `a9640e4`, `ezbr_sha256` b15fa317…, обратно четене = комита); от 19.11.2026 писмата store_open_items и store_open_items_regional — с обвивката на отчетите (soiEmailShell = reportEmailShell), обобщение и секции-кутии, а при регионалния заявка между два негови обекта — веднъж, при заявителя (v28 — версия 43, от `7ea2258`, `ezbr_sha256` c2b3c7d7…, обратно четене = комита); от 20.11.2026 в писмото на регионалния обект без незавършено остава в подзаглавието и в таблицата („— няма незавършено“, без лента и тяло; всички празни → без писмо), dry_run — `obekti_prazni`, а в Разлики на двете писма „от дд.мм · чака N работни дни“ (v29 — версия 44, от `c2b7cd2`, `ezbr_sha256` 39ec1881…, обратно четене = комита); от 22.11.2026 в двете писма секция „🚚 Транспорт — закъснели“ (само закъснелите; правилото на `isLate()` — `soiTrIsLate`), след „Клиентски заявки“, преди „Разлики“, „Транспорт“ в чиповете и в таблицата на регионалния, грешка при четене → червен ред и писмото тръгва, dry_run — `transport.zakasneli` (v30 — версия 45, от `95a5c3f`, `ezbr_sha256` 7e3c9ab6…, обратно четене = комита); от 25.11.2026 авто-отметката на „СПРАВКА МИНУСИ“ брои за днешно и качване в `minus_uploads` ПРЕДИШНИЯ ден по София от 18:00 до 23:59 (`MNU_LATE_UPLOAD_FROM`, `mnuUploadCountsFor`) — файлът за утре, качен късно вечер (v31 — версия 46, от `c672eca`, `ezbr_sha256` 3385ba20…, обратно четене = комита); от 02.12.2026 `diffLineWaitsStore` брои и `warehouse_response='send_back'` без отговор като ход на обекта — „↩️ Върнете към склада по документ“ (v32 — версия 48, от `cb28777`, `ezbr_sha256` f2821957…, обратно четене = комита; преди деплоя живата версия 47 беше байт в байт `5b0b3b5`); от 18.12.2026 `loading_lists_pending` брои РАБОТНИ дни вместо 48 часа — лист влиза при >= 2 работни дни след българската дата на `sent_at` (`LOADING_PENDING_WORKDAYS`, `loadingWorkdaysSince`, празниците и пренасянето по чл.154 КТ), писмото „изпратен преди N работни дни“, dry_run — `rabotni_dni` вместо `cutoff` (v33 — версия 51, от `6128c97c`, `ezbr_sha256` a169fea3…, обратно четене = комита; преди деплоя живата версия 50 беше байт в байт `cb287774`); от 18.12.2026 тема `store_today_left` — „Какво остава за днес“: всеки ден по ЕДНО писмо на обект до manager / sklad с неотметнатите задачи със срок днес (`buildTodayDeadlines(…, allDay)` — наборът и отметката на `today_deadlines` без прозореца на часа; автоматичните с „отмята се от <таб>“), не влиза само задачата на модула „Вечерен оборот“ (по `linked_module` 'oborot', не по име), всички други за деня — независимо от часа; нищо останало → без писмо; собствен крон с `{"topic_key":"store_today_left","scheduled":true}` — изключена тема → skipped, крон 15 не я пуска (`STL_OWN_CRON`); `as_of` и за нея (v34 — версия 52, от `a4c1e7be`, `ezbr_sha256` d9cedd36…, обратно четене = комита; преди деплоя живата версия 51 беше байт в байт `a4c1e7be^`) | **крон 15** (`*/15 * * * *`) + **кронове `store-today-left-weekday`** (`50 13,14 * * 1-5`) **и `store-today-left-weekend`** (`0 13,14 * * 0,6`), условие час в София = **16** (`store-today-left-data.sql`) + портал — `push.js` (`runNotifyTopic`) | ✅ |
| `send-scheduled-report` | 101 | `index.ts` | Дневен (днешният ден) и седмичен (текущата седмица) репорт по имейл; от 22.12.2026 (бележка v85, версия 101 от `bdd2fe91`, 513 957 байта, `ezbr_sha256` 4d8c7c8d…efbfe, CLI деплой, обратно четене през `download --use-api` = комита; преди деплоя живата версия 100 беше байт в байт `57376339`) товар с точка на прехвърляне, получен направо от крайния получател (всички единици „Получен“ в `recipient_store`), не е „чака прехвърляне“ / „в път“ и не влиза в „🕒 Трансфери — застояли“; от 22.12.2026 (бележка v84, версия 100 от `57376339`, 513 060 байта, `ezbr_sha256` e59be1b0…ab88d, обратно четене през `download --use-api` = комита; преди деплоя живата версия 99 беше байт в байт `9724eff3`) „🕒 Трансфери — застояли“ чете `transfers`, `transfer_cargo`, `transfer_cargo_events` на страници (`reportGetAll`) — отметките минаха 1000 реда и получен товар се броеше за застоял; трите са и в „Непълни данни“; от 18.12.2026 (бележка v83, версия 99 от `8ed3d1ea`) ред от товарен лист с `transfer_cargo_id` не е „стока без документ“; по `type` в тялото и „Палети" (петък) и „Логистичен склад" (неделя); от 20.09.2026 върнато Равнение не влиза в „Непоправени от по-рано", ако всички ПОС отчети за обекта и деня са потвърдени (v40); от 23.09.2026 нова секция „⏳ Необработени разлики над N дни" в СЕДМИЧНИЯ — моментна снимка към изпращането, праг `app_settings.diff_stale_days` (v41); от 29.09.2026 Пазарджик и Сервиз Троян са извън обектите — същият списък като `bulletin-notify` (v44); от 30.09.2026 в СЕДМИЧНИЯ „Сторна с по-малка нова сума" (`new_sum < returned_sum`) вместо „Сторна под N €" (v45); от 01.10.2026 в СЕДМИЧНИЯ „🕒 Трансфери — застояли над N дни" след „Стока на път", праг `app_settings.transfer_stale_days` (v46); от 06.10.2026 нов type `co_overdue` — „Просрочени клиентски заявки — ЦО", едно общо писмо до `report_recipients.co_overdue=true`, понеделник–петък 08:00 София, не се праща на празник (v59–v60); от 08.10.2026 `reportIsLate` не брои за закъсняла клиентска заявка със статус `arrived` (v61); от 09.10.2026 четенията без прозорец по дата (`differences_reports`, `stock_differences`, отворените `goods_transit`) са на страници по 1000 — PostgREST реже на 1000 без грешка, а `stock_differences` е 1015, `goods_transit` 1650; прекъснато четене се показва като червен ред „⚠️ Непълни данни“; `{"type":"weekly","dry_run":true}` връща броевете на двете секции и `rows_read` без писмо и без запис (v62); от 15.10.2026 просрочието и „чака“ при клиентските заявки (и закъснелият транспорт в седмичния) са в РАБОТНИ дни — `reportWorkdaysBetween`, изтекъл срок е поне 1 (v65, бележка v54); от 16.10.2026 „🕒 Трансфери — застояли“ по ЕДИНИЦА — крайната отметка важи при всички единици 1..qty (`reportTransferUnits`, `transfer_cargo_events.unit`), частично получен е „в път“, „чака прехвърляне“ от най-новата единица (v66, бележка v55); от 18.10.2026 „в път“ / „застоял“ при трансферите се мерят от „🚚 Тръгна“ (`transfers.departed_at`), иначе от `depart_date` (v67, бележка v56); от 23.10.2026 в СЕДМИЧНИЯ блок „Чек лист — становища за седмица M“ след таблицата на чек листа — поредни седмици с „не“ (`reportChecklistNoStreak`, общо правило с `checklistNoStreak` в checklist.js) и становищата от `weekly_checklist_responses`, „след срока“ след петък 18:00 София (v70, бележка v57); от 23.10.2026 блокът показва редовете само за ИЗПРАТЕНА седмица (`weekly_checklist_sends`), неизпратена → сив ред „…становища не се искат.“ (v71, бележка v58); от 26.10.2026 и таблицата „Чек лист (контролинг)“ е за предходната седмица M — същата като блока (v72, бележка v59); от 26.10.2026 в „Просрочени клиентски заявки — ЦО“ под всяка заявка сив ред на артикул — „артикул · SAP · к-во мярка [· цвят]“ от `items` (резерва product/sap/qty/unit), dry_run връща и броя артикули (`reportCoOverdueItemLines`, v73, бележка v60); от 28.10.2026 нов type `minus_multi` — „Минуси — повтарящи се артикули“, едно общо писмо до `report_recipients.minus_multi=true`, понеделник 08:00 София: артикули с 3+ реда 955 за последните 30 дни към неделята, по обект, със становището или „няма становище“, праща се и при 0; dry_run без текста на становищата (v74, бележка v61); от 29.10.2026 `minus_multi` е ОТДЕЛНО писмо на получател по `report_recipients.scope_stores` ∩ `minus_stores` (v75, бележка v62); от 06.11.2026 получатели на `minus_multi` са и регионалните — `users.is_regional`, активен, с имейл, по `assigned_stores` ∩ `minus_stores`, същият имейл → един получател с обединен обхват (бележка v66, версия 79); от 30.10.2026 писмото носи и „Минуси за седмицата <пн>–<нд>“ — брой 955 по обект от обхвата за седмицата и предходната, промяна в % (предходна 0 → „—“), „Общо“ и „Данни до“; с обхват тръгва и при 0 повтарящи се, ако има минус за седмицата; dry_run по получател връща `week` (v76, бележка v63); от 19.11.2026 в „⏳ Необработени разлики над N дни“ колона „чака ЦО / регионалния“ (`coSide`, насочените по 5а и return + „няма наличност“, до тогава в „чака склада“) и в неделния `warehouse` секция „Разлики — чакат склада“ (без отговор / „Ще се изпрати“ 7+ дни / за „Прието обратно“, правилото на чиповете от 6в-1); `{"type":"warehouse","dry_run":true}` — числата по склад без писма (версия 84, бележка v71); от 19.11.2026 в `minus_multi` секция „Минуси с отворена разлика“ — по обект, ред на код с минус 955 (закрит или не): минус от, и за всяка неприключена разлика (`sdIsClosed`) дата на бланката, вид, статус (надписът от Разлики), ход (обект = `sdStoreMustAct` или `bulDiffStoreWaiting`; иначе по `sdInterstoreTurn`; доставчик / грешен прием → офис) и коментарите на реда; празна → не се показва, грешка → червен ред и писмото тръгва; регионалният — само своите обекти; dry_run — `od_stores`, по получател `od_total` / `od_error` (версия 85, бележка v72, от `5c0b1f5`, `ezbr_sha256` 2b0df521…, обратно четене = комита); от 20.11.2026 „🚚 Стока на път“ в СЕДМИЧНИЯ (общ и личен) — застоялите над 7 дни по документ разделени на три по отговора на получателя: без отговор от обекта (червено при > 0) / отбелязани недоставени (`reviewed_at` или стар `rejected`) / чака засечка (`recon_at`), двете отметки → недоставена; `transitStale` = сборът; без застояли — старата една карта; редът по обект с трите числа, „без отговор“ > 0 най-отгоре; weekly dry_run — `transit.noAnswer` / `undelivered` / `recon` (версия 86, бележка v73, от `59b4212`, `ezbr_sha256` 3f2df4f1…, обратно четене = комита); от 24.11.2026 в СЕДМИЧНИЯ „Закъснял транспорт“ стои винаги — при 0 сиво „Закъснял транспорт (0)“ с ред „няма“, заявките пак само при > 0 (`reportLateSectionHtml`, и в таб „Днес“); weekly dry_run — `late.orders` / `late.transport` (версия 88, бележка v75, от `51a3f74`, `ezbr_sha256` 7e332ee7…, обратно четене = комита); от 25.11.2026 междускладов ред, предаден от склада на Контролинг (`stock_differences.to_co_at`), е в „чака ЦО / регионалния“ (`reportDiffCOTurn`), не в „чака склада“, извън секцията на склада в `warehouse` (`reportWhDiffKind`) и с ход „офис“ в „Минуси с отворена разлика“ (`reportMinusOdTurn`); сборът — същият (версия 89, бележка v76, от `df0a083`, `ezbr_sha256` a89b4348…, обратно четене = комита); от 02.12.2026 „↩️ Върнете към склада по документ“: `send_back` + `sent_back` е ход на склада и в секцията „за „Прието обратно““ (`reportWhDiffKind` takeback, `reportMinusOdTurn`), `send_back` без отговор — ход на обекта (`diffLineWaitsStore`) (версия 91, бележка v77, от `cb28777`, `ezbr_sha256` 7e33b633…, обратно четене = комита; преди деплоя живата версия 90 беше байт в байт `5b0b3b5`) | **крон 30** `minus-multi-mon-8h` (`0 8,9 * * 1`, понеделник, `minus_multi`, условие час в София = **11** от 30.10.2026 — `minusi-weekly-count-cron-schema.sql`; до тогава `0 5,6 * * 1` и **8**, `report-cron-minus-multi-schema.sql`; името на заданието е останало от 08:00), **крон 26** `co-overdue-weekdays-8h` (`0 5,6 * * 1-5`, `co_overdue`, условие час в София = **8**; създаден неактивен на 06.10.2026 (`report-cron-co-overdue-schema.sql`), **активен** — праща всеки делник, сверено в `cron.job` на 12.11.2026), **крон 19** `daily-report-21h` (`0 18,19 * * *`, `{"type":"daily"}`), **крон 20** `weekly-report-sun-21h` (`0 18,19 * * 0`, неделя, `weekly`), **крон 17** `pallets-report-friday-21` (`0 15,16 * * 5`, петък, `pallets`, условие час в София = **18** — името на заданието е останало от 21:00), **крон 18** (`0 18,19 * * 0`, неделя, `warehouse`) — останалите с условие час в София = 21 | ✅ |
| `send-oborot-report` | 15 | `index.ts` | Вечерният имейл с оборота от `daily_turnover`; от 12.11.2026 `{"recipients_only":true}` — само кой би получил (`oborotRecipientPlan`, същото като пращането), без писмо (v14) | **крон 14** (`45 17,18 * * *`, условие час в София = **20** → 20:45 и лятно, и зимно; от 25.10.2026) | ✅ |
| `send-routed-report` | 25 | `index.ts` | Личният седмичен отчет по задачи (`report_groups` → отделно писмо на човек); от 19.09.2026 и **отчет по задача** — вход `{task_id, recipients}`, една картичка; при `linked_module='supply'` под нея и секция „Зареждане“ (v10); и за постоянна задача — прозорец по седмицата на `run_date` (v11); от 29.09.2026 Пазарджик и Сервиз Троян извън обектите (v14); от 12.11.2026 `{"recipients_only":true}` — планът на седмичния (`buildRecipientMap` → `routedMailPlan`) и получателите на всеки активен `task_report` (`routedTaskReportRecipients`), без писмо и без запис, и при изключена тема (v17); от 15.11.2026 линкът под секция „Зареждане“ — „Портал › Ревизии и преоценка › Зареждане“ (v19); от 16.11.2026 в секция „Зареждане“ обектите с „Нямам нужда“ (`supply_no_need`) са в сив ред „Няма нужда“ и се броят в „Попълнили“, не в „Без данни“ (v20) | **крон 16** (`10 5,6 * * 1`, понеделник, условие час в София = **8** → 08:10; от 25.10.2026); тема `weekly_routed`; `dynamic-responder` (`task_report`) | ✅ |
| `dynamic-responder` | 27 | `index.ts` | Насрочените напомняния от `notification_schedules`; `task_report` → писмо през `send-routed-report`, не push (и за постоянна задача) | **крон 11** (`*/15 * * * *`) | ✅ |
| `kasa-access-check` | — | — | **махната 11.11.2026** (папката от репото; живата — `supabase functions delete`). Приемаше `user_id` + ПИН без ограничение на опитите; никой код не я викаше, 0 извиквания за 7 дни, 0 реда `history_pin_*` в `audit_log` (`claude/log/2026-11-11-kasa-access-check-remove.md`) | — | — |
| `admin-users` | 5 | `index.ts` + `handler.ts` + `_shared/session.ts` | Записите в `users` от Администрация (create / update / delete) — само с админски пропуск, бели списъци на полетата. От 08.12.2026 (portal-version-refresh, версия 5, деплойната 09.12 през CLI; обратно четене байт в байт срещу `f95066c1`, `ezbr_sha256` `d9e93fe9…565c`): `session_check` — всеки валиден пропуск, връща потребителя (вход след презареждане на таба); `portal_version_bump` — само admin, единствен ключ `portal_version` в `app_settings` | портал — `admin.js` (`adminUsers` — шестте записа в users; „🔄 Обнови всички“), `shared.js` (`portalSessionRestore`) | ✅ |
| `notify-admin` | 1 | `index.ts` + `handler.ts` + `_shared/session.ts` | Таблиците „кой какво получава“ — `report_recipients`, `notification_topics` / `matrix` / `overrides` / `schedules` (сесия notify-tables-lock, 27.11.2026). Четене и запис от портала САМО оттук: пропуск (`verifySession`; невалиден/изтекъл → 401 `session_expired`) → роля и `active` от `users` по uid (admin за петте; accounting — само `notification_schedules`) → бял списък на таблица / действие (`list`, `insert`, `update`, `delete`) / полета / филтри; update/delete без задължителния ключ → 400 (никога цялата таблица); schedules — само видовете task / subtask / recurring_task / promotion / task_report, създаване само `once`. В function_logs — {notify_admin, action, role, count} за записите. Тестове: `handler.test.ts` (deno). Версия 1 — 27.11.2026 през CLI от `bb106df`; обратно четене `download --use-api` — 3/3 байт в байт (`ezbr_sha256` `9272f604…c392`, `verify_jwt` true). | — (браузърът: admin.js, report.js, bulletin.js през `naList` / `naInsert` / `naUpdate` / `naDelete` в shared.js) | ✅ |
| `grafik-api` | 52 | `index.ts` + `handler.ts` + `repo.ts` + `chunk.ts` + `egn.ts` + `pin-token.ts` + `fix-rule.js` + `_shared/session.ts` | Работен график — ЕДИНСТВЕНИЯТ път до таблиците `grafik_*` (RLS без политики). Пропуск → `users` по uid → ролята в `grafik_access` (view / trz / edit; до v16 — beta / trz; до v7 — `app_settings.grafik_beta_users`) → вид достъп (ТРЗ / преглед / admin / регионален / manager / чете) → ключ за ПИН-а (без него — само „me“). Версия 52 — 22.12.2026 през CLI от `ba9db061` (сесия grafik-sezoni-portal, решение на Тенчо 22.12, ВТР чл. 18): режим по обект и месец по заповед — `resolveSetup` чете `grafik_store_regime` (заповедта бие `grafik_vtr_seasons` само за същия сезон; `season_source` order / default / snapshot, `season_basis`); подаден / одобрен месец — сезонът от `snapshot.header.season` (`seasonPin`) в `load_month`, `prev_month`, `report_people`, „Днес“, „Промени“, `fix_set`; нови `regime_list` (admin / ТРЗ / регионален / view), `regime_save` / `regime_clear` (admin и ТРЗ, основание до 200 знака, режимът — само за сезона на месеца, одит `grafik_regime_set` / `grafik_regime_clear`); `submit` със сменен междувременно режим (`snapshot.season` ≠ сегашния) → 409 `season_changed`; Repo `listRegimes` / `upsertRegimes` / `deleteRegimes` / `listSeasons`, `setupRaw` — `regimes` (без таблицата — []). Изисква миграцията 20261222105438 (приложена преди деплоя; data 20261222110358). Живата v51 сверена преди това — 8/8 = `origin/main`; обратно четене `download --use-api` — 7/7 + `_shared/session.ts` байт в байт с `ba9db061` (`ezbr_sha256` `6c38c7af…8778`, `verify_jwt` true), без ключ → 401, с публичния ключ без пропуск → 401 `session_expired`. Версия 51 — 18.12.2026 през CLI от `1bcc9f09` (сесия grafik-izvestia-podavane, решение на Тенчо 18.12): известия — `submit` → имейл + push до регионалния на обекта (is_regional + assigned_stores + роля edit; без admin, без изпращача), `approve_regional` → едно писмо + push до всички активни с роля trz за всички одобрени сега; отговорът носи `notify {to, mail, push, ok}`; паднало не отменя действието — одит `grafik_submit_notify` / `grafik_approve_regional_notify` (обект и месец в колоните) със success=false, 0 получатели — to:0; push през `resend-email` type push, таг display_name; Repo `sendPush` / `usersByEmails`. Без миграция. Живата v50 сверена преди това — 8/8 = `origin/main`; обратно четене `download --use-api` — 7/7 + `_shared/session.ts` байт в байт с `1bcc9f09` (`ezbr_sha256` `cae9c537…74a9`, `verify_jwt` true), без ключ → 401, с публичния ключ без пропуск → 401 `session_expired`. Версия 50 — 18.12.2026 през CLI от `2a869128` (сесия grafik-trz-korekcii, решение на Тенчо 18.12, вариант 1 + 3): поправки на ТРЗ в официалния — `fix_set` / `fix_delete` (ТРЗ и admin, само при approved_regional / approved — иначе 409 `fix_status`; кодът — от `grFixCodes` в новия `fix-rule.js`, текст в текст с `grafik.js`, иначе 400 `bad_code`; причина задължителна, до 300 знака; одит `grafik_official_fix_create` / `_update` / `_delete`), `load_month` → `fixes` / `fix_names` / `can_fix`, гостите (`official.guests[].fixes`) и `report_people` — с поправките; изисква миграцията 20261218111403 (приложена преди деплоя). Живата v49 сверена преди това — 7/7 = `origin/main`; обратно четене `download --use-api` — 7/7 + `_shared/session.ts` байт в байт с `2a869128` (`ezbr_sha256` `7780d3f2…f6a0`, `verify_jwt` true), без ключ → 401 `UNAUTHORIZED_NO_AUTH_HEADER`, с публичния ключ без пропуск → 401 `session_expired`. Версия 49 — 18.12.2026 през CLI от `e0d28dfa` (сесия grafik-otsastvia-period, решения на Тенчо 18.12, вариант А): задна дата за отсъствия — `isAbsence` (= `PERIOD_ACTUALS`; „почивка“ не е); `changes_save` — отсъствие → отсъствие (или ново) без прозореца от 2 дни, старо не-отсъствие → отсъствие — не; `changes_delete` на отсъствие — без прозореца; `changes_period_save` / `changes_period_delete` — без прозореца (ТРЗ и бъдещите — както досега); текстът на отказа казва и за отсъствията. Без миграция. Живата v48 сверена преди това — 7/7 = `origin/main`; обратно четене `download --use-api` — 6/6 + `_shared/session.ts` байт в байт с `e0d28dfa` (`ezbr_sha256` `79de8520…0152`, `verify_jwt` true), без ключ → 401 `UNAUTHORIZED_NO_AUTH_HEADER`, с публичния ключ без пропуск → 401 `session_expired`. Версия 48 — 17.12.2026 през CLI от `55fe9f3d` (сесия grafik-otsastvia-period, решение на Тенчо 17.12): период на отсъствие — `changes_period_save` (ред за всеки работен ден по график с общ `period_id`, една транзакция през `grafik_changes_period_save`; почивните прескача; през два месеца → 409 `cross_month`; същото отсъствие се присъединява, друго / друг период → 409 `period_conflict` с дните; ТРЗ не се пипа; 2 договора — огледално), `changes_period_delete`, `periodPlan`; `changes_save` — друг вид / ден / човек откъсва деня (`period_id = null`); изисква миграцията 20261217191656; живата v47 сверена преди това — 7/7 = `origin/main`; обратно четене `download --use-api` — 6/6 + `_shared/session.ts` байт в байт (`ezbr_sha256` `013ad913…3c88`, `verify_jwt` true), без ключ → 401 `UNAUTHORIZED_NO_AUTH_HEADER`, с публичния ключ без пропуск → 401 `session_expired`. Версия 47 — 17.12.2026 през CLI от `5eb60284` (след rebase в main — `616ed280`, същото съдържание на функцията; сесия grafik-dva-dogovora, решения на Тенчо 17.12): човек с 2 договора — без „само П, О, Б, НО“ (`pairBadCells` махнат), `pairLetter` (П → В, К и буква-командировка → същата, О4 → О — `PAIR_HALF`, иначе В), `pairIssues` / `pairMark` с extraWork (`daily_save` — „К“ и друга смяна и при двойката), `changes_save` / `changes_delete` — работна буква / „К“ на първия се огледа на втория (`pairMirrorOf`); `hoursCode(…, hpd)` — при договор под 8 ч. само код с часове ≤ договора (`submitIssues`); живата преди това — v46, 7/7 = `origin/main`; обратно четене `download --use-api` — 6/6 + `_shared/session.ts` байт в байт (`ezbr_sha256` `b2ecbbb4…3989`, `verify_jwt` true), без пропуск → 401 `session_expired`. Версия 46 — 16.12.2026 през CLI от `5b6a52a6` (сесия grafik-raboten-dopalnenia): `letterSeasonMsg` винаги null — буква без смяна за сезона се приема в `save_rows` и `checkChange`; `checkChange` приема „К“ при договор без ред за „К“, щом има общ ред за вида ден; без миграция; живата v45 сверена преди това — 7/7 = `origin/main`; обратно четене `download --use-api` — 7/7 байт в байт (`ezbr_sha256` `99a131dc…f4f6`, `verify_jwt` true), без пропуск → 401. Версия 45 — 16.12.2026 през CLI от `1d4adc1a` (сесия grafik-raboten-svoboden, работният график е свободен): `HOURS_RE` 0,5–24 през 0,5; ново `ordinaryCode` — обикновената смяна по договора („П“ за договора и вида ден, резерва — сезонът; 8 ч. на празнична дата — кодът на деня); `submitIssues` — число без код спира само ако няма и обикновена смяна (договор без букви); `checkChange` — работна буква без ред за договора минава с обикновената смяна, `letter_contract` само за договор без букви и за „К“; без миграция; живата v43 сверена преди това — 7/7 = `origin/main`; обратно четене `download --use-api` — 7/7 байт в байт (`ezbr_sha256` `62cf6243…63fb`, `verify_jwt` true), без пропуск → 401. Версия 44 — без бележка (номерът не е от деплой на тази сесия; преди деплоя живият код беше байт в байт v43). Версия 43 — 16.12.2026 през CLI от `eedf0f05` (сесия grafik-kratki-dogovori): „разрешено под нормата“ — ново `staff_under_norm` (admin / ТРЗ / регионален в свой обект, причина ≥ 5 знака → иначе 400 `under_norm_reason`, двойка — и двата реда, одит `grafik_staff_under_norm`), `submitIssues` и `snapshotOffNorm` приемат човек с изключение под нормата (над нормата — както всички), снимката при „Подай“ носи `under_norm` от живия персонал (стойността от браузъра се маха), отчетът по хора чете `under_norm_ok` / `under_norm_reason`, `staff_second` копира изключението; изисква миграцията 20261216104923; живата v42 сверена преди това — 7/7 = `origin/main`; обратно четене `download --use-api` — 7/7 байт в байт (`ezbr_sha256` `57826530…f141`, `verify_jwt` true). Версия 42 — 16.12.2026 през CLI от `4cf8896a` (сесия grafik-dve-odobrenia): две одобрения — `approve_regional` (регионален в свой обект / admin, един или масово, само от submitted → approved_regional), `approve` само от approved_regional (от submitted → `needs_regional`; admin минава двете стъпки поотделно), `return` — от submitted регионален / admin, от approved_regional и approved ТРЗ / admin, `reopen` — по canReturn, `can_approve_regional` в me / load_month / overview, одит `grafik_approve_regional` / `grafik_approve` (стъпка 2, целия месец), `isFiled` включва approved_regional, repo чете `regional_approved_*`; изисква миграцията 20261216054009; живата v41 сверена преди това — 7/7 = `origin/main`; обратно четене `download --use-api` — 7/7 байт в байт (`ezbr_sha256` `ea8e84d6…3b59`, `verify_jwt` true), без пропуск → 401. Версия 41 — 15.12.2026 през CLI от `6b1f283d` (в main — `2e6b5706`, същото съдържание; сесия grafik-pravilo-3): правило 3 — `normOkDiff` в `submitIssues` и `snapshotOffNorm`, „Подай“ и обзорът приемат diff от −1 до 0 (до 1 ч. под нормата, както ТРЗ); живата v40 сверена преди това — 7/7 = `ca0f3270`; обратно четене `download --use-api` — 7/7 байт в байт (`ezbr_sha256` `c113039c…d69b`, `verify_jwt` true), без пропуск → 401. Версия 40 — 15.12.2026 през CLI от `ca34bde0` (сесия grafik-egn-chunk): `.in()` със списъци, които растат с броя хора / месеци, са на части по 100 (`chunk.ts`, `inChunks`) — `egnGet`, `getStaff`, `monthLetters`, `monthChanges`, `rowStats`, `changeStats`, `userNames`, `pinStates`; импортът на ЕГН от ТРЗ с 553 души даваше „Вътрешна грешка.“ (един GET ~20 KB URL); обратно четене `download --use-api` — 7/7 байт в байт (`ezbr_sha256` `7847963b…ce22`, `verify_jwt` true). Версии 30–39 — без бележка тук. Версия 29 — 03.12.2026 през CLI от `a6f42046` (писмото при „↩ Върни с коментар“ — и до регионалните на обекта с роля в графика: Repo regionalUsers — is_regional + обектът в assigned_stores; пак без коментара; без миграция); живата v28 сверена преди това — 5/5 = `2efa03aa`; обратно четене `download --use-api` — 5/5 байт в байт (`ezbr_sha256` `5feade7d…6d26`, `verify_jwt` true), без пропуск → 401. Версия 28 — 03.12.2026 през CLI от `50268e40` (поправки от кросфайловия преглед на т.7: изключен общ сектор остава в setup.sectors на обекта като hidden + inactive — напусналите и миналите месеци пазят името си; sector_save с името на изключен общ → 409; common_sector_save — включване отново при активен собствен със същото име → 409); живата v27 сверена преди това — 5/5 = `01635137`; обратно четене `download --use-api` — 5/5 байт в байт (`ezbr_sha256` `cbd04b10…7807`, `verify_jwt` true), без пропуск → 401. Версия 27 — 03.12.2026 през CLI от `01635137` (т.7 общ списък със сектори: setup — общите (store_name NULL) + собствените с common / hidden / ефективно track_coverage от grafik_sector_store; sector_update за общ → изключение за магазина (hidden — не и с ненапуснали хора; track_coverage null → общото); sector_save — име на общ → 409; staff_save — скрит общ само непроменен; staff_move — общият сектор минава, ако не е скрит в новия обект; нови common_sector_list / common_sector_save (admin, изключване — не и с хора); чете и старата схема — без grafik_sector_store (PGRST205 / 42P01) → без изключения; деплойната ПРЕДИ миграцията grafik_sectors_common); живата v26 сверена преди това — 5/5 = `366d6a1a`; обратно четене `download --use-api` — 5/5 байт в байт (`ezbr_sha256` `eece3096…b155`, `verify_jwt` true), без пропуск → 401. Версия 26 — 02.12.2026 през CLI от `f02a70f6` (т.5 човек с 2 договора: staff_second / staff_unpair; save_rows смята реда на втория от първия (П → В, О / Б / НО — същото; ЛД / ЗД / В / М / К / часове / 🔒 — отказ), връща derived; submit спира при несметнат втори; staff_save — сборът до 8, имената и „напуснал на“ на двата; staff_move — отказ при двойка. Т.5б: отсъствие в „Промени“ — и на другия договор (корекция, преместване, изтриване — и на двата; ТРЗ на огледалото → 409); „✅ Днес“ / daily_range — човекът е един ред (pairPeople), отметката и daily_resolve — и за втория (pairMark); изисква миграцията 20261202104556); живата v25 сверена преди това — 5/5 = `5b0b3b5c`; обратно четене `download --use-api` — 5/5 байт в байт (`ezbr_sha256` `743b6035…22a9`, `verify_jwt` true), без пропуск → 401. Версия 25 — 02.12.2026 през CLI от `11d4a2c8` (т.4 „⚠ извън сезона“: letter_save приема код от другия сезон само от admin с canAdmin, само за ред на магазин, с off_season: true и причина ≥ 5 знака; одитът носи off_season + off_season_reason; общите редове и ТРЗ — досегашната проверка); живата v24 сверена преди това — 5/5 = `3195d8c8`; обратно четене `download --use-api` — 5/5 байт в байт (`ezbr_sha256` `67b284bf…5c56`, `verify_jwt` true), без пропуск → 401. Версия 24 — 02.12.2026 през CLI от `3195d8c8` (т.6 „Не влиза в човекочасовете на обекта“: STAFF_FIELDS + not_in_store_hours — слага / маха само admin с canAdmin, другите само непроменена (иначе 403); overview „Активни“ — без тях; „✅ Днес“ — не се отбелязват и не са в missing; staffDates носи полето; изисква миграцията 20261202095606); обратно четене 5/5 байт в байт (`ezbr_sha256` `3bbe66c0…a162`, `verify_jwt` true); без пропуск → 401. Версия 23 — 02.12.2026 през CLI от `09a8de1` (т.4 „Смени и букви“, стъпка 1: letterRows — общите + магазинните редове на grafik_letter_map, магазинният бие общия, новите полета (internal_hours / internal_start / internal_end / flex / in_hint / store) само когато са попълнени; letterSet(store); нови shifts_get (admin / ТРЗ / регионален / view), code_save, letter_save (letterRowError — часове ≤ кода, код в сезона си; ЛД 11 ч. през зимата се отказва), letter_delete (само магазинен ред) — пишат admin и ТРЗ, одит; изисква миграцията 20261202090336); обратно четене 5/5 байт в байт (`ezbr_sha256` `750cb8dc…6be7`, `verify_jwt` true); без пропуск → 401. Версия 22 — 02.12.2026 през CLI от `844daa3` (т.3 майчинство: STAFF_FIELDS + maternity_from / maternity_to с проверка — 400 maternity; activeInMonth — ден в майчинство = „Майч“; submit — целият месец в майчинство не иска ред, буква в ден на майчинство спира; „✅ Днес“ — човекът в майчинство на датата не се отбелязва и не е в missing; staffDates носи периода; изисква миграцията 20261202080658); обратно четене 5/5 байт в байт (`ezbr_sha256` `5ec2470f…3a378`, `verify_jwt` true); без пропуск → 401. Версия 21 — 01.12.2026 през CLI от `339fe14` (празнични смени: setup.day_codes от app_settings.grafik_day_codes — само дните на месеца и кодове на ВТР-то, и в norm_ctx на „Днес“; данните — grafik-day-codes-data.sql, А1 / А2 / А3 за декември 2026; без миграция); обратно четене 5/5 байт в байт (`ezbr_sha256` `d1442c9b…6070`, `verify_jwt` true). Версия 20 — 28.11.2026 през CLI от `7fe5730` (пакет 2Б: daily_get / daily_save връщат norm_ctx — настройката, кодовете / договора / нормата от снимката и промените за месеца, само за хората на екрана; ново daily_range — 1–7 дни, всеки ден спрямо подадения график на своя месец, READ_EVENTS grafik_view_daily_range; log print_daily → grafik_print_daily; без миграция); обратно четене 5/5 байт в байт (`ezbr_sha256` `dd9d3046…ae81`, `verify_jwt` true); без пропуск → 401. Версия 19 — само преномериране от Supabase (всички функции +1 без промяна в кода), `ezbr_sha256` `0b1297aa…91c2` = кодът на v18. Версия 18 — 28.11.2026 през CLI от `941a5ca` (в main — `2fff1ff`, същото съдържание на функцията; пакет 2А „✅ Днес“: daily_get / daily_save / daily_resolve, отклонението — ред в grafik_changes с source daily, записът през grafik_daily_save; changes_save пише source manual; обектът в „Промени“ — не за дни по-стари от днес − 2, бъдещите — да; READ_EVENTS grafik_view_daily; изисква миграцията 20261128073108); обратно четене 5/5 байт в байт (`ezbr_sha256` `0b1297aa…91c2`, `verify_jwt` true). Версия 17 — 27.11.2026 през CLI от `08666a7` (пакет 1: overview.active — activeInMonth; К в „Промени“ с trip_store и changes_list.trip_stores; „↩ Върни с коментар“ → писмо през resend-email до активните на обекта с роля, без коментара; регионален admin с роля edit пише само в своите обекти; me.in_scope; log — export_zip / export_summary (без обект) / print_presence_today; изисква миграцията 20261127121336); обратно четене 5/5 байт в байт (`ezbr_sha256` `141f8b10…ea5a`). Версия 16 — 27.11.2026 през CLI от `36030c3` (защита: роли view / trz / edit с предимство пред портала, access_set; личен ПИН — pin_set / pin_unlock / pin_change / pin_reset / pin_touch, ключ 15 мин с отделен HMAC ключ, grafik_pin_reserve; одит и на четенето в grafik_audit, log, audit_list; изисква миграциите 20261127095555 и 20261127112531); обратно четене 5/5 байт в байт (`ezbr_sha256` `9c236468…3f68`). Версия 15 — 24.11.2026 през CLI от `b50cf9c` (submit изчиства return_comment / returned_at / returned_by_name — решение на Тенчо 24.11, историята е в одита); обратно четене 4/4 байт в байт (`ezbr_sha256` `45264f7b…abd9a`). Версия 14 — 24.11.2026 през CLI от `5f21834` (етап Б: approve — един / масово, ТРЗ и admin, само подаден; return — „↩ Върни с коментар“, коментарът задължителен, canReturn; одобрен = подаден за снимката, „Промени“, ТРЗ и обзора; can_approve / can_return в load_month, overview, me; текстът при „Подай“ за свободните часове — простият; изисква миграцията 20261124103940); обратно четене 4/4 байт в байт (`ezbr_sha256` `2753f053…42ed`). Версия 13 — 24.11.2026 през CLI от `b0748ef` (сектор „следи покритието“: setup.sectors носи track_coverage, ново действие sector_update — admin / регионалният за своя обект, само полето, audit с предишната стойност; изисква миграцията 20261124081201); обратно четене 4/4 байт в байт (`ezbr_sha256` `6137759d…18ea`). Версия 12 — 20.11.2026 през CLI от `75c6c35` (решения на Тенчо 20.11: „↩ Върни в чернова“ пази последното подаване в `snapshot` — reopened / letters / staff; ТРЗ го виждат в load_month / overview / changes_list / changes_trz, останалите — черновата с `reopened`; changes_list връща `names` (display_name); overview „Служители“ — активните в месеца, Repo `staffCounts` → `staffDates`; нов SUBMIT_HINT); обратно четене 4/4 байт в байт (`ezbr_sha256` `88ffc05c…fc81`). Версия 11 — 13.11.2026 през CLI от `fb3dabd` (потребителят и списъците едновременно; load_month — обект, месец, персонал, настройка и предишният месец едновременно, после редовете: 3 нива заявки към базата вместо 9; с prev: true връща и prev_month — браузърът не пита втори път; в function_logs — {grafik_api, dispatch_ms}; _shared/session.ts — само поправен коментар от cb6cf7f); обратно четене 4/4 байт в байт (`ezbr_sha256` `5868d2cf…47b8`). Версия 10 — 05.11.2026 през CLI от `e2fe5c0` (П3: changes_save отказва работна буква без код за договора — часовете от снимката, видът ден сезон / неделя → 400 letter_contract; overview връща changes / changes_open — Repo changeStats); обратно четене 4/4 байт в байт (`ezbr_sha256` `36bd3164…7537`). Версия 9 — 05.11.2026 през CLI от `e5b43f5` („Промени“: changes_list / save / delete / trz върху grafik_changes; „Върни“ връща броя промени; ново подаване маха невалидните); обратно четене 4/4 байт в байт (`ezbr_sha256` `ec5afdea…3093`). Версия 8 — 05.11.2026 през CLI от `0fa8448` (submit спира и при ЛД в неделя; staff_save — дублирано „Име в графика“ в обекта → 409); обратно четене 4/4 байт в байт (`ezbr_sha256` `0b56f164…b188`). Версия 7 — 04.11.2026 през CLI от `3c95c27` (етап 1е-3: списъците от `grafik_access` — ТРЗ списъкът е достатъчен сам; access_list / access_add / access_remove; admin_get с vtrs и stores); обратно четене 4/4 байт в байт (`ezbr_sha256` `f0a29a48…3584`). Версия 6 — 04.11.2026 през CLI от `fbdc0b8` (етап 1е-1: overview с дружество, последна промяна, извън нормата от снимката, обхват — обекти с дружество и ВТР; Repo rowStats / userNames); обратно четене 4/4 байт в байт (`ezbr_sha256` `3056683d…5387`). Версия 5 — 04.11.2026 през CLI от `2464e86` („Подай“ спира: 409 off_norm; в месеца — всички служители на обекта по дати); обратно четене 4/4 байт в байт (`ezbr_sha256` `f3e5161c…79c7`). Версия 4 — 03.11.2026 през CLI от `5abb5a5` (season_label, сектори: sectors в setup, sector_id, sector_save); обратно четене 4/4 байт в байт (`ezbr_sha256` `e25217f2…4e28`). Версия 3 — 02.11.2026 през CLI от `8cd5ca5` (submit пропуска редовете на хора извън месеца — `staffInMonth`); обратно четене 4/4 байт в байт (`ezbr_sha256` `937f039f…00f3`). Версия 2 — 02.11.2026 през CLI от `2639033` (resolveSetup подава hours_per_day); обратно четене `download --use-api` — 4/4 байт в байт (`ezbr_sha256` `e06d79f2…f0af`, `verify_jwt` true). Версия 1 — деплой 02.11.2026 през CLI от `a3a0998` (след rebase в main — `bac4a8d`, същото съдържание на функциите); обратно четене `download --use-api` — 4/4 байт в байт (`ezbr_sha256` `2b300310…5b1a`, `verify_jwt` true). Тестове: `handler.test.ts` (deno), ръчен `repo.live-test.ts` срещу живата база | портал — `grafik.js` (етап 1г; до тогава — никой) | ✅ |
| `kasa-api` | 7 | `index.ts` + `handler.ts` + `repo.ts` + `storno-rule.js` + `oborot-rule.js` + `_shared/session.ts` | Каса — ЧЕТЕНЕ на седемте касови таблици и временни линкове към `kasa-docs` (етап 1б, 19.11.2026; проект — `claude/kasa-api-dizajn.md`). Пропуск → `users` по uid → обхват (`resolveScope`: admin — всички; accounting — assigned или всички; kasa/manager — своя; controlling — само report_rows за всички; останалите — само banner за своя) → действие: day, range, storno_items, banner, report_rows, doc_url (300 сек, по id на реда). **Етап 2 (26.11.2026):** + запис на сторно — `storno_items_save {storno_id, items}` (изтриване + запис на артикулите, две стъпки като stornoSaveItems; паднал запис → 500 `items_not_saved`) и `storno_delete {id}` (артикулите — ON DELETE CASCADE); само kasa / manager (своя обект) и admin (всички); родителят в обхвата, иначе 404; запис само в `kasa_storno(id)` / `kasa_storno_items(storno_id)` (`guardWrite` в repo.ts); ред в `audit_log` (`kasa_storno_items_save` / `kasa_storno_delete` със снимка). Версия 2 — 26.11.2026 през CLI от `f1fce20` (= `0eed2a8`); обратно четене 5/5 байт в байт (`ezbr_sha256` `2b5fd546…1b27`). `storno-rule.js` е копие от kasa.js (`tests/kasa-api-storno-sync.test.js`). В function_logs — {kasa_api, role, dispatch_ms}. Версия 1 — 19.11.2026 през CLI от `3b8a8f0`; обратно четене `download --use-api` — 5/5 байт в байт (`ezbr_sha256` `07ed3c1e…f5f4`, `verify_jwt` true). Порталът я вика от 1б-2 (20.11) зад ключа `app_settings.kasa_api_stores` — „all“ от 24.11.2026; от етап 3г (02.12.2026) ключът и резервният път с anon ключа са махнати — касовите четения в браузъра са само през kasa-api. **Етап 3в (02.12.2026):** + `oborot_save {fields, store?, date?}` (обект — kasa / admin / manager извън ЦО: своя обект, днес по Europe/Sofia, подадена дата се игнорира; ЦО — admin / accounting със store_name = Централен офис: обект в обхвата, ден ≤ днес) и `oborot_edit {id, fields, date?}` (само ЦО; заета дата → 409 преди UPDATE); UNIQUE → 409, CHECK → 400; бял списък на полетата, `created_by` от users, без audit_log; `oborot-rule.js` е копие на dtMoney / dtValidate от daily-turnover.js (`tests/kasa-api-oborot-sync.test.js`); запис в `daily_turnover` по id (`guardWrite`, без изтриване). Деплой 02.12.2026 през CLI от `9e4d8fc4` — брояч 4, `ezbr_sha256` `a4d0b565…7cbf`; обратно четене 6/6 байт в байт (лог `claude/log/2026-12-02-kasa-etap3v.md`). **Етап 3б-1а (03.12.2026):** + `storno_save {mode, id, fields, items}` (бележка + артикули в ЕДНА транзакция през RPC `kasa_storno_save` — миграция `kasa-storno-reason-kind-schema.sql`, 20261203051934; при редакция обектът е този на записания ред, тялото не носи store_name; нова — своя обект, повторно id → 409; бял списък на полетата), `storno_return {id, reason}` (admin, accounting; вече върнато → 409) и `storno_resubmit {id, comment}` (kasa / manager / admin, само върната → иначе 409); одит при връщане и пояснение. `storno_items_save` — остаряла, непроменена, за стария kasa.js в кеша; маха се при 3д. Деплой 03.12.2026 (06:28 UTC) през CLI от `74b4fa30` — брояч 5, `ezbr_sha256` `541b7d01…b34d`; обратно четене 6/6 байт в байт; проба без пропуск (`storno_save`, `storno_return`, `storno_items_save`) → 401 `session_expired`. **Етап 3б-2 (03.12.2026):** + `doc_upload_url {store?, date, report_type, doc_type, file_name, size, mime}` (kasa / manager — своя обект, admin / accounting — в обхвата; ден ≤ днес; лимит 15 MB, JPG / PNG / PDF; пътят е от сървъра — `s/<stores.id>/<ден>/<report_type>_<doc_type>_<ms>_<8 hex>.<ext>`; подписан адрес за качване през `createSignedUploadUrl`) и `doc_register {path, file_name}` (обектът — от stores.id в пътя, в обхвата; файлът трябва да е в kasa-docs, размер и вид от storage; ред в `kasa_documents` + `audit_log` `kasa_doc_upload`; повторно → 409). Деплой 03.12.2026 (17:17 UTC) през CLI от `965a0885` — брояч 7, `ezbr_sha256` `9c382fe4…499c`; обратно четене 6/6 байт в байт; проба без пропуск (`doc_upload_url`, `doc_register`) → 401 `session_expired`. **Етап 3а-1 (09.12.2026):** + `report_save {mode: insert|update, id?, fields, force?}` (нов — обектът на потребителя, в обхвата; редакция — обектът на реда, само draft / returned → статус draft; бял списък = полетата на submitKasaForm, суми — крайно число, integer колони — цяло, дата ≤ днес по София; повторен ПОС за обект + дата: върнат → 409 `returned_exists` (force не я заобикаля), същият касиер → 409 `same_cashier`, с `force: true` се записва), `report_confirm {id}` (kasa / manager / admin; само draft; празен → 400; confirmed_at / _by от сървъра) и `report_unlock {id}` (admin / accounting; само confirmed); статусът се проверява и в самия UPDATE (`updateById(…, onlyStatus)` → 0 реда → 409 `changed`); audit_log `kasa_report_confirm` / `kasa_report_unlock`; запис в `kasa_reports` по id (`guardWrite`, без изтриване). Деплой — след „давай“ (лог `claude/log/2026-12-09-kasa-etap3a1.md`). **Етап 3а-3 (09.12.2026):** + `day_mark_ready {date}` (kasa / manager / admin; обектът на потребителя; `ready_at` / `ready_by` само на потвърдените, статусът в самия UPDATE; паднал ПОС → `failed`; няма отчети → 404, няма потвърден → 409; без audit_log) и `day_return {store, date, reason}` (admin / accounting, обект в обхвата, причина до 2000 знака; ПОС отчетите + Главна каса + Равнение в една транзакция през RPC `kasa_day_return` — миграция `kasa-day-return-schema.sql`, 20261209123241; провал → 500 `return_failed`, нищо не е променено; audit_log `kasa_day_return`). Деплой 09.12.2026 (~12:53 UTC) през CLI от `8a1813d9` — брояч 11, `ezbr_sha256` `12c0c2a1…45d5`; обратно четене 6/6 байт в байт; проба без пропуск (`day_mark_ready`, `day_return`) → 401 `session_expired` (лог `claude/log/2026-12-09-kasa-etap3a3.md`). Тестове: `handler.test.ts` (deno) | — (браузърът: kasa.js, kasa-docs.js, history.js, daily-turnover.js, notifications.js, report.js през `kasaApi`) | ✅ |
| `online-oborot-api` | 1 | `index.ts` + `handler.ts` + `repo.ts` + `rule.js` + `_shared/session.ts` | Оборотът на онлайн магазина — ЕДИНСТВЕНИЯТ път до `online_turnover` (anon/authenticated — без права; сесия online-oborot-1, 03.12.2026). Пропуск → `users` по uid → право: активен admin или група `online_oborot` в `notify_groups` (списъкът е в кода, не в app_settings) → `me` / `list` {from,to} (≤ 800 дни, таван 900) / `save` (нов ден; събота/неделя и бъдещ ден → 400; заета дата → 409) / `edit` (по id; date не се сменя). Бял списък на полетата; числата — `oorValidate` (копие от `online-oborot.js` в `rule.js`); updated_by/at от сесията; audit_log — не | портал — `online-oborot.js` | ✅ |
| `spravochnici-api` | 2 | `index.ts` + `handler.ts` + `repo.ts` + `_shared/session.ts` | Справочниците (етап С1, 09.12.2026, сесия spravochnici-s1; проект — `claude/spravochnici-razliki-dizajn.md`) — ЕДИНСТВЕНИЯТ път за ЗАПИС в `order_restrictions`, `bulletin_promotions` и петте `warranty_*`; четенето остава с anon. Пропуск → `users` по uid (неактивен → 403) → право на действието → бял списък на ключовете и полетата: `restriction_save` / `_toggle` / `_delete` (admin); `promo_save` / `promo_deactivate` / `promo_extend`, `ref_name_save` / `ref_name_delete` (brand / subcategory; „използва се“ → 409 `in_use`, нищо не се трие — FK е ON DELETE CASCADE), `ref_entry_save` (няколко подкатегории — една INSERT, всичко или нищо; заета комбинация → 409), `ref_entry_delete`, `ref_locations_save` (по марка + обект от базата), `ref_template_save` (label, sectors ⊆ REF_SECTORS, null или непразен) — admin, accounting. От С2 (09.12.2026, сесия spravochnici-s2) — и `product_catalog`, само admin: `catalog_item_save` (upsert по sap_code), `catalog_item_delete` (audit `spr_catalog_delete`), `catalog_upsert_batch` (≤ 500 реда, бял списък на колоните, 57014 → две половини на сървъра, паднала половинка → 500 `partial` с written / failed; audit — един ред на импорт при порция 1), `catalog_prices_batch` (≤ 500 реда → rpc `catalog_set_sale_prices` със service ключа; 57014 → 503 `timeout`). `created_by` / `active` / `updated_at` — от сървъра; audit_log само при триене (`spr_*`); запис само в 7-те таблици (`guardTable` в repo.ts) + `product_catalog` през `catalog*` в repo.ts. REF_STORES / REF_SECTORS — копие от reference.js (`tests/spravochnici-s1.test.js`). Версия 1 — 09.12.2026 през CLI от `42b81aea`; обратно четене 4/4 байт в байт (`ezbr_sha256` `73c05485…c27d`, `verify_jwt` true); проба без пропуск → 401 `session_expired`. Версия 2 (С2) — 09.12.2026 20:28 UTC през CLI от `c5825e72`; обратно четене 4/4 байт в байт (`ezbr_sha256` `4dfbcadf…4a7c`, `verify_jwt` true); проби за трите `catalog_*` без пропуск → 401 `session_expired` | портал — `admin.js`, `bulletin.js`, `reference.js` през `spravochniciApi` (shared.js) | ✅ |
| `razliki-api` | 8 | `index.ts` + `handler.ts` + `repo.ts` + `rules.js` + `_shared/session.ts` | Разлики, етап Р1 (14.12.2026, сесия razliki-r1; проект — `claude/spravochnici-razliki-dizajn.md` т.4–5) — ЕДИНСТВЕНИЯТ път за записите D1, D2, D3, D18–D21 в `differences_reports` / `stock_differences` (D4–D29 — Р2–Р4; anon правата остават до 3д). Пропуск → `users` по uid (неактивен → 403) → правило 1:1 с браузъра (`rules.js`, синхрон — `tests/razliki-rules-sync.test.js`) → бял списък на полетата: `report_submit` (бланка + редове в ЕДНА транзакция през rpc `razliki_report_submit`, EXECUTE само service_role; обхват — решение 8; складът → 403), `line_save` (нов / редакция, заключванията на модала за обекта, audit `diff_line_status` при смяна на статус), `line_correct` (✏️ на обекта по своя бланка), `line_attachments_set` / `report_photos_set` (op add / remove по адреса в `bulletin-files`; махане от обекта — препрочитане и повторна проверка, 409 `acted` / `file_required`). `submitted_by` / `created_by` / `status` / `reviewed` / `store_corrected_at` — от сървъра. Версия 1 — 15.12.2026 през CLI от `611298c2`; обратно четене 5/5 байт в байт (`ezbr_sha256` `f66ca81c…af4e`, `verify_jwt` true); проба без пропуск → 401 `session_expired`, без запис в базата. **Етап Р2** (16.12.2026, сесия razliki-r2): и действията на обекта и склада — `line_store_response` (D4), `line_sent_back` (D5), `line_late_receive` (D6), `line_confirm` (D7), `line_mark_taken` (D8), `line_wh_response` (D9), `line_stock_fixed` (D10), `line_to_co` (D11), `line_delete_own` (D23), `report_delete_own` (D24 на обекта); D6 / D7 / D24 — в една транзакция през rpc `razliki_line_receive` / `razliki_report_delete` (миграция `20261216091213`, EXECUTE само service_role); audit `diff_line_response` / `diff_line_status` / `diff_line_delete` / `diff_report_delete`. Версия 2 — 16.12.2026 през CLI от `90af8717`; преди деплоя живата = версия 1 (5/5 байт в байт с `611298c2`); обратно четене 5/5 байт в байт (`ezbr_sha256` `2fc12c43…3fa8`, `verify_jwt` true); проба с невалиден / без пропуск → 401 `session_expired` ×3, броевете в базата — непроменени. **МО1а — Разлики между обекти** (16.12.2026, сесия razliki-mo1a; `claude/razliki-mezhdu-obekti-dizajn.md` т.8): `report_submit` и за посока `between_stores` (получателят — обект в `app_settings.between_stores_stores`; изпращач ≠ получател, двата в `stores`, не склад / ЦО; товар / превоз от Трансфери по избор, сверени), `bs_sender_respond` (manager / sklad на изпращача; „Не съм съгласен“ — коментар, ескалира веднага; условен запис → 409), `bs_receiver_confirm` и `bs_close` (група `controlling` / регионален на един от двата обекта, само ескалиран ред) — ред + бланка в една транзакция през rpc `razliki_bs_line_close` (миграция `20261216140236`, EXECUTE само service_role; `razliki_report_submit` + `transfer_id` / `transfer_cargo_id`); audit `diff_line_response` / `diff_line_status`. Порталът ги вика от МО1б (сесия razliki-mo1b, `stock-differences.js`, блок `sdBs*`). Версия 3 — 16.12.2026 през CLI от `31b0e025` (= `370b1ffe` в main след rebase); преди деплоя живата = версия 2 (5/5 байт в байт с `90af8717`); обратно четене 5/5 байт в байт (`ezbr_sha256` `a0f7e163…8998`, `verify_jwt` true); проба без / с невалиден пропуск → 401 `session_expired` ×5 (новите три действия + `line_mark_taken` от Р2 + `line_save` от Р1) и 401 без Authorization; броевете в базата — непроменени, без нов `diff_*` в audit_log. **МО1б — ключалка** (сесия razliki-mo1b): `rzBsStoreLocked` — след отговора на изпращача (или ескалиран / затворен ред) обектът-получател не коригира (D3, `line_correct`) и не трие ред / бланка / файл (D23 / D24 → 403 `RZ_BS_LOCKED_MSG`); тест `handler-mo1b.test.ts`. Версия 4 — 17.12.2026 през CLI от `8e7af38e` (броячът в Supabase — 5; той е с едно напред от номерацията тук, живата „версия 3“ беше брояч 4 със същия `ezbr` `a0f7e163…8998`); преди деплоя живата = версия 3 (5/5 байт в байт с `370b1ffe`); обратно четене 5/5 байт в байт (`ezbr_sha256` `bcccd8cf…179c`, `verify_jwt` true); проба без пропуск → 401 `session_expired` за `line_correct`, `line_delete_own`, `report_delete_own`, с невалиден пропуск за `line_mark_taken` → 401, без Authorization → 401; броевете в базата (3398 реда / 1763 бланки / 64 `diff_*` в audit_log) — непроменени. **МО1в — прехвърлен товар** (17.12.2026, сесия razliki-mo1v-prehvarlen; решение на Тенчо 17.12): при `transfer_cargo.prev_cargo_id` изпращачът е обектът, откъдето е ТРЪГНАЛ товарът — първото звено на веригата (`loaded_at_store || from_store` на неговия превоз, трябва да е обект); `bsCargoOrigin` (handler.ts) дочита веригата през `rzBsChainNext` (rules.js); кръг / над 10 прехвърляния / липсващо звено или превоз → 409 без запис; получателят и `transfer_id` / `transfer_cargo_id` — по последния товар; `getCargo` чете и `prev_cargo_id`; обикновеният товар — без промяна; тест `handler-mo1v.test.ts`, синхрон — секция 8 на `tests/razliki-rules-sync.test.js`. Версия 5 — 17.12.2026 през CLI от `f45708d1` (броячът в Supabase 5 → 6); преди деплоя живата = версия 4 (5/5 байт в байт с `8e7af38e`, `ezbr` `bcccd8cf…179c`); обратно четене 5/5 байт в байт (`ezbr_sha256` `46aa6c52…1563`, `verify_jwt` true); проба `report_submit` с `transfer_cargo_id` без пропуск → 401 `session_expired`, `line_mark_taken` с невалиден пропуск → 401 `session_expired`, без Authorization → 401; броевете в базата (3428 реда / 1776 бланки / 101 `diff_*` в audit_log) — непроменени. **Етап Р3а** (17.12.2026, сесия razliki-r3; `claude/spravochnici-razliki-dizajn.md` т.1.2 / т.5): действията на офиса — `route_close` (D12, rpc `razliki_line_route_close`), `line_resolve` (D13 — ред + „За връщане“ + бланка в ЕДНА транзакция през rpc `razliki_line_resolve`; провал → нищо не е записано, взето / завършено връщане при смяна от „Връщане“ → 409), `line_return_add` („Добави в За връщане“ — офисът или редакторът на реда в обхвата си), `line_credit_note` (D14, само „Липса“), `report_email_skip` (D16), `report_email_mark` (D17, не при Сторна / „Между обекти“); миграция `20261217220342` (`razliki-r3a-schema.sql`, EXECUTE само service_role); audit `diff_line_status`; тест `handler-r3a.test.ts`, синхрон — секция 9 на `tests/razliki-rules-sync.test.js`. Версия 6 — 18.12.2026 през CLI от `319f0646` (броячът в Supabase 6 → 7); преди деплоя живата = версия 5 (5/5 байт в байт с `f45708d1`, `ezbr` `46aa6c52…1563`); обратно четене 5/5 байт в байт (`ezbr_sha256` `b4f9c6d7…867d`, `verify_jwt` true); проба `line_resolve` и `route_close` без пропуск → 401 `session_expired`, `line_save` с невалиден пропуск → 401 `session_expired`, без Authorization → 401; бланки / редове / `stock_returns` (1792 / 3450 / 1014, md5 на съдържанието преди и след — едно и също) и `diff_*` в audit_log (105) — непроменени. **Етап Р3б + Р3б2** (18.12.2026, сесия razliki-r3b): `report_move` (D15 — категориите + № поръчка + посоката + audit `diff_report_moved`, rpc `razliki_report_move`), `line_delete` (D22, офисът — rpc `razliki_line_delete`), `report_delete` (D24, само admin — съобщенията → „Отворено“, редовете, бланката, rpc `razliki_report_delete_admin`); `line_delete_own` (D23) — вече през rpc `razliki_line_delete_own`. Размяна / взето връщане → 409; чакащото връщане — в същата транзакция; файловете — адресите, които не стоят другаде (`razliki_files_unused`), трие ги браузърът след успеха. Триенето на ред затваря бланката по посоката (`razliki_report_close_if_done`; `report_closed` в отговора). Миграции `20261218112211` (`razliki_r3b`, вкл. coalesce в `razliki_line_resolve`), `20261218122659` (`razliki_r3b2`), `20261218122908` (данни — Троян); EXECUTE само service_role, помощните — без EXECUTE; тестове `handler-r3b.test.ts` и Р3б2-случаите в `handler-r2.test.ts`, синхрон — секция 10 на `tests/razliki-rules-sync.test.js`. Версия 7 — 18.12.2026 през CLI от `03a70dae` (= `202afcca` в main след rebase — папката на функцията и `_shared` байт в байт; броячът в Supabase 7 → 8); преди деплоя живата = версия 6 (5/5 байт в байт с `319f0646`, `ezbr` `b4f9c6d7…867d`); обратно четене 5/5 байт в байт с `03a70dae` (`ezbr_sha256` `95580b06…24e7`, `verify_jwt` true); проби с публичния ключ: `report_move`, `line_delete`, `report_delete`, `line_delete_own` без пропуск → 401 `session_expired`, `line_resolve` с невалиден пропуск → 401 `session_expired`, без Authorization → 401; бланки / редове / `stock_returns` / `storno_notes` (1802 / 3461 / 1014 / 25, md5 на съдържанието преди и след — едно и също), audit_log 39 123 и `diff_*` 139 — непроменени. **Етап Р4** (18–22.12.2026, сесия razliki-r4; `claude/spravochnici-razliki-dizajn.md` т.1.2 D25–D29): размените — `swap_link` (D25 — размяната + `swap_id` на липсата в ЕДНА транзакция през rpc `razliki_swap_link`; повторният опит по стара двойка без `swap_id` — само `swap_id`; само излишък → липса, един код, различни обекти, двете бланки междускладови и на склада на потребителя), `swap_unlink` (D26, rpc `razliki_swap_unlink`), `swap_sent` (D27, обектът-изпращач, условен запис при `linked`), `swap_receive` (D28, обектът-получател, при `sent`), `swap_close` (D29 — размяната, двата реда и бланките в ЕДНА транзакция през rpc `razliki_swap_close`, бланките по `razliki_report_close_if_done`; съдбата на реда — от базата, истинският остатък); D26 / D29 — само складът на размяната; сверка под заключване (сборът на размените, полетата на реда) → 409 без запис. Миграция `20261222070017` (`razliki_r4`, EXECUTE само service_role); audit `diff_swap_link` / `diff_swap_unlink` / `diff_swap_sent` / `diff_swap_received` / `diff_swap_close`; тест `handler-r4.test.ts`, синхрон — секция 11 на `tests/razliki-rules-sync.test.js`. Версия 8 — 22.12.2026 през CLI от `32ab77e9` (= `826ea98c` в main след rebase — папката на функцията и `_shared` байт в байт; броячът в Supabase 8 → 9); преди деплоя живата = версия 7 (5/5 байт в байт с `03a70dae`, `ezbr` `95580b06…24e7`); обратно четене 5/5 байт в байт с `32ab77e9` (`ezbr_sha256` `0fb14e2d…ae16`, `verify_jwt` true); проби с публичния ключ: `swap_link`, `swap_unlink`, `swap_sent`, `swap_receive`, `swap_close` без пропуск → 401 `session_expired`, `line_resolve` с невалиден пропуск → 401 `session_expired`, без Authorization → 401; размени / редове / бланки (38 / 3495 / 1834, md5 на съдържанието в прозореца 08:59:01 → 08:59:06 UTC — едно и също), audit_log 40 679 и `diff_*` 256 — непроменени | портал — `stock-differences.js` през `razlikiApi` | ✅ |
| `revaluation-action` | 1 | `index.ts` + `handler.ts` + `repo.ts` + `token.ts` | Преоценка — одобрение / връщане на бланка от писмото, без вход в портала (28.11.2026, етап 2). Само JSON (Supabase не сервира HTML) — страницата е `odobri.html` в портала. `send_submit {submission_id, html, subject, store_no}`: само `submitted` бланка, подадена до 15 мин назад; получателите ги смята функцията (като `rvRegionalsOf`: регионалните + `app_settings.revaluation_approvers`); без тях → 400; на всеки — отделно писмо през `resend-email` с подписани бутони на мястото на `{{RV_ACTIONS}}`; повторен вик за същото `submitted_at` не праща нищо (маркер `revaluation_email_sent` в `audit_log`, печели най-ранният id). `view {t}` — само четене. `approve {t}` / `return {t, note}` — patch като `rvRegApprove` / `rvRegReturn`, с `status=submitted` И `submitted_at` в самия UPDATE; връщането — само в дните на кампанията и при включен обект (422); известие като `rvNotifyApproved` / `rvNotifyReturned` (имейл + push през `resend-email`); ред `revaluation_email_action` в `audit_log` (`source` „от имейл“). Токен: HMAC-SHA256 (`REVAL_ACTION_SECRET`) над бланка, имейл, `submitted_at`, срок 7 дни; 403 bad_token / expired, 409 approved / returned / resubmitted / changed с кой и кога. Версия 1 — 28.11.2026 през CLI от `e6cb2a2`; обратно четене `download --use-api` — 4/4 байт в байт (`ezbr_sha256` `c73ebc41…c5ef`, `verify_jwt` true); на живо: подправен токен → 403 bad_token, send_submit за несъществуваща бланка → 404 без писмо и без ред в audit_log, без ключ → 401. Тестове: `handler.test.ts`, `repo.test.ts` (deno) | портал — `revaluation.js` (`rvActionSend`, при „Подай“ с регионален; паднала → старото писмо от браузъра) и `odobri.html` | ✅ |
| `set-history-pin` | 8 | `index.ts` + `_shared/session.ts` | Админ задава/ресетва PIN (4–6 цифри); от 28.09.2026 винаги иска админски пропуск, иначе 403 | **никой** — няма клиентска част | ✅ |
| `swift-handler` | 41 | **`rm-push-index.ts`** | ⚠️ **НЕ Е ЗА ТОЗИ ПОРТАЛ** — напомняния към **RM-app** | **крон 4, 5, 6** (`0 5,6`, `0 11,12`, `0 14,15`, делник; условие час в София = **8**, **14**, **17**; от 25.10.2026) | ✅ |

Часовете в крон записите са **UTC**. `0 5 * * *` е 08:00 софийско лятно време.

**От 25.10.2026 (миграция `dst_cron_guards`, версия `20261025212904`,
`dst-cron-guards-schema.sql`) всички задачи, които пращат нещо в определен
час, са по модела отдолу** — два UTC часа + условие за софийския час: 4, 5, 6,
14, 16, 17, 18, 19, 20, 26. Дотогава 4, 5, 6, 14 и 16 бяха на един фиксиран UTC
час и след края на лятното време тръгваха с час по-рано.

**Отчетите на `send-scheduled-report` са на ДВА UTC часа (18 и 19) с условие в
самата команда:** `where extract(hour from now() at time zone 'Europe/Sofia') = 21`.
Така тръгват веднъж, в 21:00 българско, и при лятно, и при зимно време. В
`cron.job_run_details` единият час излиза с „1 row", другият с „0 rows" — това
е условието, не провал.

От **v32 (13.09.2026)** дневният описва **днешния** ден, а седмичният —
**текущата** седмица и излиза в неделя вечер. Дотогава беше 08:00 за вчерашния
ден и понеделник за миналата седмица.

На **15.09.2026** кроновете бяха преименувани от `daily-report-8am` (id 12) и
`weekly-report-monday-8am` (id 13) на `daily-report-21h` (**id 19**) и
`weekly-report-sun-21h` (**id 20**) — старите имена бяха останали отпреди
смяната на 21:00. Разписанието и командата са копирани от самия запис и сверени
(md5 на командата еднакъв). `postgres` няма право да пише в `cron.job`, тоест
преименуване минава през `cron.schedule` + `cron.unschedule` и дава НОВ
`jobid`. Номерата тук (19, 20, 17, 18) са към 15.09.2026 — вярвай на
`select … from cron.job`, не на числото.

Редовете `daily_report` и `weekly_report` в `notification_topics` **не се четат
от никого** — `send-scheduled-report` се пуска направо от крона. Показват се
в администрацията с „още не е свързана с код" и не управляват нищо.

### `send-routed-report` е жива

До 11.09.2026 тук пишеше, че функцията не е деплойната и няма крон. Не е
вярно отдавна: сверката на 11.09.2026 намери версия 3 в Supabase, **крон 16**
(`weekly-routed-report`, `10 5 * * 1`) активен и темата `weekly_routed` в
`notification_topics` включена, в реален режим — на 07.09.2026 е пратила 18
писма. Тоест промяна в `collectWeeklyRoutingData` / `taskStoreBreakdown` в
`report.js` стига до хора всеки понеделник САМО след деплой и на тази
функция, не само на `send-scheduled-report`.

Поуката е същата като при `dynamic-responder`: ред „още не е жив" в този файл
е твърдение, което остарява тихо. Преди да му вярваш — `list_edge_functions`
и `select … from cron.job`.

### ⚠️ `swift-handler` е чужд

Праща push към **RM-app** (`tenchotenev13-afk.github.io/RM-app/`), до един
получател по `onesignal_id`, с икона от RM-app. Живее в същия Supabase проект
само защото проектът е един. **Не го „поправяй" по подобие на портала** — нито
един файл на портала не го вика и промяна в него засяга друго приложение.

### Имената на файловете не са еднакви

Entrypoint-ът се взима от `get_edge_function` и при два от тях **не е**
`index.ts`: `resend-email` → `send-email.ts`, `swift-handler` →
`rm-push-index.ts`. Това са реалните имена в Supabase — не ги
„нормализирай", иначе деплоят сочи към несъществуващ файл.

## Какво прави всяка

### Вика се от крон 16 (понеделник, 08:10 София — `10 5,6 * * 1` с условие)

**`send-routed-report`** — личният седмичен отчет по задачи. Всеки, отметнат
в `report_groups` на дадена задача, получава писмо САМО за своите задачи от
приключилата седмица: заглавие, колко обекта са изпълнили, кои не са,
коментарите и прикачените файлове на изпълнилите.

Логиката е **пренесена дословно от `report.js`**, не написана наново —
`collectWeeklyRoutingData`, `resolveRecipientsForTask`, `buildRecipientMap`,
`taskStoreBreakdown`, `personalizedTaskCardHtml`, `reportAttachmentsHtml`.
`tests/report-edge-sync.test.js` (секции 7–9) пада, ако двете се разминат.
Прозорецът на седмицата минава през същите `reportPrevWeekMonday` /
`reportWeekOfMonday` / `reportPickWeeklyBulletin`, които ползва и ръчното
изпращане от портала — отделна сметка тук би значела, че кронът и порталът
показват различни седмици на един и същ човек.

Управлява се от реда `weekly_routed` в `notification_topics`: `active=false`
спира изпращането (връща `skipped`), а попълнен `test_email` праща ВСИЧКИ
писма на този адрес с жълта лента за кого е било предназначено. Човек без
нито една задача за седмицата не получава писмо —
`tests/routed-empty-recipient.test.js`.

Отчетът по задача с `bulletin_tasks.linked_module='supply'` носи под
картичката секция „Зареждане“ (v10, 19.09.2026): бланките от Ревизии и
преоценка › Зареждане (до 15.11.2026 — Транспорт) за седмицата на бюлетина — кой е попълнил, кой не, стойностите по
обекти и общо. Провал на заявка → червен ред в писмото, картичката остава.
`tests/task-report-supply.test.js`.

От v11 отчетът по задача работи и за **постоянна** задача: `entity_id` в
`notification_schedules` сочи `recurring_tasks.id` (без нова колона —
id-то се търси първо в `bulletin_tasks`, после в `recurring_tasks`).
Прозорецът е седмицата на `run_date`, не бюлетин; картичката е с 🔁;
не е дължима тази седмица / не важи / изключена → нищо, с `console.warn`.
`tests/task-report-recurring.test.js`.

### Викат се от портала

**`auth-login`** — чете `users` със service role ключ, сравнява bcrypt хеш
срещу `password_hash`. Без хеш → „Грешна парола.“, както при грешна парола.
Връща потребителя без `password_hash`.

До 30.09.2026 имаше и клон за стара парола в чист вид (колоната `password`):
сравнение и мързеливо хеширане при успешен вход. Махнат е в етап 5а, когато
103 от 103 бяха с `password_hash` и 0 с попълнено `password`; същия ден
`auth-set-password` спря да чете и да нулира колоната. Никоя едж функция вече
не я ползва — тя отпада в 5б.

Етап 5б (01.11.2026, `users-drop-password-schema.sql`): колоната е махната.
Остатъкът беше 1 ред от 03.10.2026 — не запис от функция, а `DEFAULT
'temax2025'` на колоната, който попълваше всеки нов потребител от
`admin-users`. Заковано в `tests/users-no-plain-password.test.js`.

От 28.09.2026 (ver. 18) отговорът е `{ ok, user, session }` — `session` е
подписан пропуск ДО `user`, не вътре в него. Подписва го `signSession()` от
`_shared/session.ts`. Липсва ли секретът или подписването хвърли —
`console.error` и `session: null`; **входът не пада заради пропуска.**
Клиентът го държи в `currentSession` (`shared.js`) — само в паметта, не в
`localStorage`; нулира се при изход. Етап 1 от затварянето на `users` само
го издаде; от етап 2 (28.09.2026) го проверяват `auth-set-password` (ресет
без стара парола) и `set-history-pin` — виж по-долу.
Връщане назад: деплой на `auth-login/index.ts` от `894320d` (беше ver. 16) — клиентът с `currentSession=null` работи
както преди.

### `_shared/session.ts` — пропускът

Не е функция, а общ модул; CLI-то го пакетира в функцията, която го импортира
(`../_shared/session.ts`), тоест **промяна тук стига до живо само с деплой на
всяка функция, която го ползва.** Обратното четене сваля и него — сравнявай
ДВАТА файла, не само `index.ts`.

Затова копията на живо може законно да се различават. Между 29.09 и
30.09.2026 `auth-login` (ver. 18) носеше по-старото `session.ts` от
`371b92f`, без `requireAdmin`. С деплоя от етап 5а (ver. 19) и тя носи
текущото — при сверка сравнявай всяка функция срещу комита на последния ѝ
деплой, не срещу HEAD.

- `signSession({uid, role, email})` → `"payload.подпис"`, двете части base64url.
  payload = JSON `{uid, role, email, iat, exp}`, `exp = iat + 12 ч` (секунди);
  подпис = HMAC-SHA256 върху **низа** на payload-частта, през `crypto.subtle`.
  Хвърля, ако `PORTAL_SESSION_SECRET` липсва.
- `verifySession(token)` → payload или `null` (никога не хвърля): липсващ
  секрет, грешен формат, неверен подпис (сравнение в константно време), изтекъл
  `exp` (`now >= exp`).
- `requireAdmin(body)` → payload или `null`: валиден `body.session` **и**
  `role === 'admin'`. Ролята идва от ПОДПИСАНИЯ payload, не от тялото —
  `{role:'admin'}` в тялото без пропуск не значи нищо.

Тест: `deno test supabase/functions/_shared/session.test.ts --allow-env`.
Не е в `npm test` — той е за браузърния код. Тестът има случай с подправен, но
**валиден** JSON payload (роля `store` → `admin`): смяна на една буква обикновено
чупи JSON-а и дава `null` и без проверка на подписа, тоест сама по себе си е
тавтология — проверено с контрола, при която `verify` не сверява подписа.
Същото за `requireAdmin`: контрола без проверка на ролята → пада тестът за
валиден пропуск с роля, различна от admin.

**`auth-set-password`** — със стара парола (потребителят си я сменя сам) или
без нея (админ ресетва).

От 28.09.2026 (етап 2) пътят **без** `old_password` иска `requireAdmin(body)`,
иначе `403 {ok:false, reason:'forbidden', message:'Нямате права за тази
операция.'}` — ПРЕДИ каквото и да е обръщение към базата. Дотогава всеки с
публичния ключ можеше да смени паролата на произволен `user_id`. Пътят със
стара парола не е променен. Клиент: `setUserPassword` в `admin.js` праща
`session: currentSession` (`tests/admin-set-password-session.test.js`).
Пропускът живее 12 ч — админ с по-стар отворен таб, или влязъл преди етап 1,
вижда „Записано, но паролата НЕ бе сменена: Нямате права…“ и трябва да
влезе наново.

**`admin-users`** (от 29.09.2026, етап 3 от затварянето на `users`) — всички
записи в `users` от Администрация минават оттук вместо директно през
PostgREST с публичния ключ. От 30.09.2026 (етап 4, миграция
`20260930075914_users_revoke_anon_writes`) `anon` и `authenticated` нямат
INSERT/UPDATE/DELETE върху `users` — функцията е единствената врата за запис.

Клиент: `adminUsers(action, id, fields)` в `admin.js` — шестте места
(„Назначени магазини", „Вечерен оборот", изтриване, редакция, създаване,
„Групи за известия"). Връща форма като `sbPatch`/`sbDelete`
(`{ok, status, error:{message}}` + `id`/`count`), за да работи `sbErrMsg`;
404 при delete става `{ok:true, count:0}`, тоест `deleteUser` пази неутралния
изход „Нямаше какво да се изтрие". `logAudit` остава в клиента. Заковано в
`tests/admin-users-writes.test.js`: и шестте пътя с истински клик и
глобална проверка, че няма нито една заявка ≠ GET към `/rest/v1/users`.

Тяло: `{ session, action, id?, fields? }`.
1. `requireAdmin(body)` — иначе `403 forbidden`, **преди** валидацията и базата.
2. `validateAdminUsers(body)` (чиста функция в `handler.ts`) — иначе `400`, нищо не се записва:
   - `create` — `fields` само от `email, display_name, store_name, role, active`; без `id`. Връща `{ ok:true, id }`.
   - `update` — `id` (uuid) + `fields` само от `display_name, store_name, role, active, assigned_stores, oborot_report, is_regional, notify_groups`. Връща `{ ok:true, count }`.
   - `delete` — `id` (uuid), без `fields`. Връща `{ ok:true, count }`.
   - `password`, `password_hash`, `history_pin_hash`, `email` при update — никога.
     Паролите остават в `auth-set-password`.
3. `update`/`delete`, засегнали 0 реда → `404 not_found`.
4. Грешка от базата → `{ ok:false, message, code, details, hint }` със статуса на
   PostgREST — текстът е същият като при директния запис, за да остане
   `sbErrMsg` в клиента смислен.

Стойностите (`role`, `oborot_report`, …) кодът не ги проверява — решава базата
(check ограниченията), както досега.

Разделена е на `index.ts` (само `Deno.serve` с истинския клиент) и
`handler.ts` (цялата логика, базата се подава отвън), за да се тества без
мрежа: `deno test supabase/functions/admin-users/handler.test.ts --allow-env`.
Контроли срещу тавтология: бял списък, който пропуска всичко → падат тестовете
за `password_hash`; без `requireAdmin` → пада тестът за 403.

Две действия извън `users` (08.12.2026, сесия portal-version-refresh):
- `{ session, action:'session_check' }` — ПРЕДИ `requireAdmin`, за всяка
  роля. `verifySession` → `users` по uid с `active=true` (колоните на
  auth-login, без хешове) → ролята трябва да съвпада с тази в пропуска.
  Иначе `401 session_expired`. Връща `{ ok, user, exp }`. Порталът го вика
  при зареждане, ако в `sessionStorage` на таба има пропуск.
- `{ session, action:'portal_version_bump', key:'portal_version' }` — само
  admin (`requireAdmin`); ключът — от бял списък `BUMP_KEYS` (един), иначе
  `400`. Стойността (ISO време) я слага сървърът; `update` на съществуващия
  ред (`portal-version-data.sql`), 0 реда → `404`. anon няма запис в
  `app_settings` и не получава.
Тестове в `handler.test.ts` (не-admin → 403, друг ключ → 400, изтекъл /
подправен пропуск → 401 без база, сменена роля → 401); 4 мутанта убити.

**`resend-email`** — **изпраща И имейли, И push**, според поле `type`
(`'email'` по подразбиране, или `'push'`). Имейлите минават през SMTP
(`mail.temax.bg`), не през Resend, въпреки името. Тялото се кодира на ръка в
base64 и се подава през `mimeContent`, защото quoted-printable енкодерът на
denomailer@1.6.0 реже символи и чупи SMTP dot-stuffing; темата минава през
собствен RFC 2047 енкодер. Подробностите са в самия файл — прочети ги, преди
да пипаш кодирането.

От **19.10.2026** тялото може да носи `from_name` — показвано име в „От“
(`buildFrom()` / `cleanFromName()`): махат се контролните символи, CR/LF,
`<`, `>`, `"` и обратната черта, най-много 64 знака; празно → `SMTP_FROM_NAME`
буквално както преди. Кирилицата се кодира с `encodeSubject()` и се подава
като ОБЕКТ `{mail, name}`, не като низ: вграденото кодиране на denomailer
оставя литерални интервали в encoded word, а низовият път прави `trim()` и
увива готовия encoded word втори път (проверено с истинския denomailer срещу
фалшив SMTP сървър). Адресът е винаги `SMTP_USER` — клиентът не го задава.
Ползва го само `sendDiffEmail` (stock-differences.js): „Цветелина Тенева ·
ТеМАХ <portal@temax.bg>“. Тест `tests/mail-from-name.test.js`.

От **20.10.2026** denomailer е **локално копие**:
`resend-email/vendor/denomailer@1.6.0/`, с README вътре (източник, diff,
числа). Има ЕДНА промяна: прикачен файл с готово поле `mimePart` се пише с
един запис. Оригиналът пращаше всеки 75-знаков ред base64 като отделен
запис през опашка със `splice(0,1)`. Бланка Раднево 180508904 с 4,7 MB
прикачени изгаряше 4 000–5 016 ms CPU при лимит 2 000 и падаше с „CPU Time
exceeded“. Сега същото писмо е 157–359 ms, а 15 MB (лимитът в клиента)
— 249–344 ms. Частта се сглобява в `attachmentMimePart()`: base64 от
клиента на редове по 76, без разкодиране; име по RFC 2231 (`filename*`) +
encoded word (`name=`), дотогава суров UTF-8. Нечист base64 (префикс
`data:`, интервали, нови редове) → 400 с името на файла, преди SMTP. Писмо
без прикачени е байт в байт като от v60. **Деплоят качва и `vendor/`** — без
нея функцията не тръгва. Тест `tests/resend-email-attach.test.js`
(с E2E през deno, `tests/resend-email-attach-e2e.deno.ts`).

**`portal-push`** — push през OneSignal към целия портал или по таг.

**`bulletin-notify`** — единственият източник за известията от Бюлетина.
`POST {"topic_key":"..."}` пуска тема незабавно (така порталът пуска ръчно
просрочените); без `topic_key` кронът минава през активните теми — без
`store_today_left`, която има собствени кронове (`STL_OWN_CRON`; тялото им е
`{"topic_key":"store_today_left","scheduled":true}`, а `scheduled:true` при
изключена тема връща skipped). Полето за час на тази тема е само за показване.
`{"dry_run":true}` връща получателите, без да праща.

Строител има за **десет** теми, и те са в **две** функции: девет тук
(`IMPLEMENTED_TOPICS` — `overdue_tasks`, `today_deadlines`, `promo_expiring`,
`deadline_passed`, `loading_lists_pending`, `minus_unfilled`,
`store_open_items`, `store_open_items_regional`, `store_today_left`) и една в
`send-routed-report` (`weekly_routed`, нейният `TOPIC_KEY`). Останалите редове в
`notification_topics` се събуждат и връщат „Темата още не е реализирана в кода".

`admin.js` държи `NOTIF_IMPLEMENTED_TOPICS` — **двойки ключ→функция**, не само
ключове. Екранът приглушава темите без строител и заключва превключвателя им, а
за останалите изписва под ключа в КОЯ функция е строителят: когато тема мълчи,
първият въпрос е в чии логове да се гледа.

До 28.09.2026 това беше гол масив от ключове и приемаше, че всички теми се
обслужват оттук. Следствието беше живо: работещата `weekly_routed` (active,
пращала на 21.09) излизаше в администрацията с бадж „още не е свързана с код" и
със ЗАКЛЮЧЕН превключвател, тоест можеше да се спре само направо в базата.

`tests/admin-notifications.test.js` (секции 17 и 17б) сверява и **трите**
източника: групата `bulletin-notify` срещу `IMPLEMENTED_TOPICS` в двете посоки;
всеки ключ с `fn='send-routed-report'` срещу `TOPIC_KEY` там; и че всяко име на
функция сочи реална папка в `supabase/functions/`, чийто `index.ts` наистина чете
`notification_topics`. Тоест ново копие на този факт не може да се появи мълчаливо
— нито изтрита папка, нито печатна грешка в името.

`loading_lists_pending` (20.09.2026) е **единствената тема за товарните листи,
която живее тук.** Изпращането и приключването на лист се известяват
от БРАУЗЪРА (`loading.js`, `llNotifySent` / `llNotifyClosed`) — зад тях стои
човешко действие, тоест CLAUDE.md т.14 не ги засяга. Напомнянето няма такова
и затова е в крона. Дедупликацията му е `notification_log` с
`ref_key = list_id|store_name`: едно напомняне на лист на обект, не всеки ден.

`minus_unfilled` (23.10.2026, v13) — **Минуси, незакрити и непопълнени.** Push до
обекта (tag `store_name`), делник 10:00 българско, веднъж на ден на обект
(`ref_key = minus:<обект>:<гггг-мм-дд>`), само ако N > 0 и само за обектите от
`app_settings.minus_stores`. Без имейл; не влиза в седмичния имейл,
`send-scheduled-report` и `report.js`. Изчислението (`mnuCountByStore` и
помощните `mnu*`) е **копие** на `mnCompute` + `mnUnfilled` от `minusi.js`;
`tests/minusi-notify-sync.test.js` пуска двете върху едни и същи фикстури и пада,
ако се разминат. Клик по push-а отваря портала на `#mn` (под-таб „➖ Минуси“).

### Викат се по график (pg_cron)

**`send-scheduled-report`** — дневният и седмичният репорт, а по `type` в
тялото и „Палети" (петък), „Логистичен склад" (неделя), „Просрочени клиентски
заявки — ЦО" (делник) и „Минуси — повтарящи се артикули" (понеделник,
`minus_multi`, от 28.10.2026). Получателите идват
от `report_recipients` (за `minus_multi` от 06.11.2026 — и регионалните от
`users`, по `assigned_stores` ∩ `minus_stores`), редактируема от Администрация → Известия → „📧 Общи
отчети" (`admin.js`, до 15.09.2026 беше в таб „Днес"). Праща през `resend-email`.

> **Писмо с „(тест)" в темата НЕ е от тази функция** — тя не слага „(тест)"
> никъде. Такова писмо е от бутона „Тест до мен" в Администрация → Известия →
> „📧 Общи отчети" (`admin.js` → `sendDailyReportTest` / `sendWeeklyReportTest`
> / … в `report.js`): данните се събират в браузъра към момента на клика и
> отиват направо през `resend-email` до имейла на натисналия. На 15.09.2026 в
> 08:33 две такива писма (тогава от лента в таб „Днес") изглеждаха като счупен
> крон, а `send-scheduled-report` същия ден изобщо не беше извиквана.
>
> **„📤 Изпрати сега"** в същата секция (само admin, с потвърждение) — от
> 12.11.2026 за Дневния и Седмичния (и от 28.10 за Минуси) вика ТАЗИ функция с
> `{"type":"daily"}` / `{"type":"weekly"}`: същите получатели като крона
> (общото писмо + регионалните + обхватите + управителите при 'on'). Преди
> потвърждението порталът пита `{"type":…,"recipients_only":true}` и показва
> броя писма. До 12.11 бутонът пращаше от браузъра само до `report_recipients`.
> Функцията няма проверка за часа (тя е в SQL на кроновете) — бутонът праща
> истинския отчет в момента на клика. За Палети и Склад ръчно изпращане няма.
>
> **`recipients_only`** (v68 в бележката на файла): `{"type":"daily|weekly|pallets|warehouse|co_overdue|minus_multi","recipients_only":true}`
> → `{ type, general:[имейли], personal:[{ email, name, stores, source }] }`;
> без `type` → `{ types:{ …и шестте… } }`. Същите функции като пращането
> (`reportDailyWeeklyRecipients`, `reportPalletsRecipients`,
> `reportWarehouseRecipients`, `reportCoOverdueRecipients`,
> `reportMinusMultiPlan`); не събира данни, не праща, не пише
> `report_snapshots`. При `minus_multi` писмо с обхват е `conditional` —
> тръгва само ако в обектите има минуси за седмицата.

> **Дублирана логика.** Файлът носи копия на репорт функциите от `report.js`.
> При промяна в `report.js` промяната трябва да се пренесе и тук ръчно.
> `tests/report-edge-sync.test.js` заковава, че двата файла не са се
> разминали — падне ли, синхронизирай ги ПРЕДИ деплоя, не след.

**`send-oborot-report`** — вечерната сводка от `daily_turnover` (не от
`kasa_reports` — истинската каса се попълва на следващия ден). Получатели по
`users.oborot_report` (`'all'` / `'assigned'`).

**`dynamic-responder`** — насрочените напомняния от `notification_schedules`,
с прозорец от 15 минути по софийско време. Ред с `entity_type='task_report'`
(отчет по задача, насрочен от формата в Бюлетина) не е push: една заявка към
`send-routed-report` с `{task_id, recipients}` (от `target_recipients`);
`last_sent_at` само ако е тръгнало поне едно писмо. Чернова / изтрита задача →
пропуск + `console.warn`. Постоянна задача (id от `recurring_tasks`, от v23) →
правилото за период като при напомняне по постоянна задача
(`recurringPeriodGate`).

### Готови на сървъра, но без клиентска част

**`set-history-pin`** — недовършен фийчър, не счупен. (`kasa-access-check`, проверката на ПИН-а, е махната на 11.11.2026 — виж таблицата горе.)
Функцията е ACTIVE и `users.history_pin_hash` съществува, но нито един
файл на портала не я вика. Достъпът до таб История в момента е **само по
роля**, не по PIN. Не разчитай на PIN защита, докато клиентската част не бъде
свързана.

От 28.09.2026 `set-history-pin` **винаги** иска `requireAdmin(body)` (иначе
403, преди базата) — клиентът, който тепърва ще я вика, трябва да праща
`session: currentSession`. Довършването на ПИН-а (или махането му) — отделно решение (`claude/open/11-11-history-pin-decision.md`).

## Секрети

Нито един ключ не е в кода — всички се четат от `Deno.env`:

| Променлива | Ползва се от |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | auth-login, auth-set-password, admin-users, set-history-pin, send-scheduled-report, send-oborot-report, send-routed-report, dynamic-responder, bulletin-notify, grafik-api, kasa-api, notify-admin, spravochnici-api, razliki-api |
| `ONESIGNAL_REST_KEY` | portal-push, resend-email, swift-handler |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_NAME` | resend-email. `SMTP_USER` = `portal@temax.bg` от 19.10.2026 (дотогава `c.teneva@temax.bg`); `SMTP_FROM_NAME` = `TeMAX`. |
| `PORTAL_SESSION_SECRET` | auth-login (подписва пропуска), auth-set-password, set-history-pin и admin-users (проверяват го през `requireAdmin`), kasa-api, notify-admin, spravochnici-api и razliki-api (през `verifySession`) — всичките през `_shared/session.ts`. ≥48 случайни байта (`openssl rand -base64 48`), зададен на 28.09.2026 с `supabase secrets set`. Смяната му обезсилва всички издадени пропуски — хората влизат наново. |
| `REVAL_ACTION_SECRET` | revaluation-action — подписва и проверява връзките „✅ Одобри“ / „↩ Върни“ в писмото за преоценка (≥32 знака, случайна; смяна = всички изпратени връзки спират). |

Задават се в Supabase → Project Settings → Edge Functions → Secrets.
**Не ги слагай във файл в тази папка.**

**Смяната на `SMTP_USER` на 19.10.2026.** В 11:10 SuperHosting блокира паролата
на `c.teneva@temax.bg` заради входове от променливите IP адреси на Supabase
(IP-то, от което едж функциите пращат, НЕ е постоянно). От 11:15 до 14:34 —
43 неуспешни изпращания с „535 Incorrect authentication data“ (`function_logs`,
редове „SMTP send error“; в първоначалния доклад — 55 до 14:55, броени иначе).
Тенчо смени `SMTP_USER`/`SMTP_PASSWORD` на отделната кутия `portal@temax.bg`
(~14:50); тестовото писмо в 14:56 пристигна от „TeMAX <portal@temax.bg>“.
Живко е помолил SuperHosting да не блокира кутията. Пропуснатите писма не се
пращат повторно. Блокира ли се пак — същият симптом „535“ в `function_logs`.

OneSignal App ID (`a326639e-…`) стои в кода нарочно — публичен идентификатор е,
не ключ.
