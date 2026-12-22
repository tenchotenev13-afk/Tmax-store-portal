# Предавка — Темакс Портал (кратка, от 22.12.2026)

Тук са само действащите решения и отворените задачи по модул. Пълният текст до
22.12.2026 е дословно в `claude/arhiv/handover-do-2026-12-22.md` („арх.“ =
редове в него): търси с grep по модул, не чети целия файл. След 22.12
подробностите са в `claude/log/`. Когато нещо тук противоречи на кода или базата —
кодът и базата са прави.

## 0. Какво се промени

Архив до 20.10.2026 — арх. 15–640; от 20.10 — `claude/log/`.

## 1. Хора (арх. 642–661)

Тенчо Тенев — регионален (Кърджали, Раднево) и единствен разработчик, решава и
пуска. Теодор Тенев — собственик, получава отчетите. Цветелина Тенева (Цвети) —
Контролинг: Разлики, За връщане, Стока на път. Миглена Павлова (Меги) — Чек лист,
Минуси, Бюлетин (с Юлиана — бюлетинът в петък). Живко Янев — IT, огледалото. Елица
Гюрова — Преоценка, SAP кодове. Стефан Георгиев и колегите му — Снабдяване. ТРЗ —
trz@temax.bg. Складове Добрич / Търговище — роля `logistics`.

- До Живко — само колони и типове (+ PK/уникалност за UPSERT), веднъж на ден в
  един имейл (04.10). Подозираш пропуск → поискай `$TableColumns.Keys`.

## 2. Инфраструктура (арх. 663–693)

- GitHub остава в личния акаунт на Тенчо — местенето сменя Pages адреса и чупи
  PWA-тата в обектите. Няма gh CLI; клиентът на Тенчо е GitHub Desktop.
- Supabase — организация Temax Ug EOOD, Pro, compute Small от 11.12. MCP от чата е
  само за четене; данни — SQL Editor или Code, миграции — Code.
- Claude — фирмен Team (ten.tenev@temax.bg); всичко за ТеМАХ е там. Фирмената поща
  се чете през препращане към Gmail.
- Огледалото: ключ `mirror_reader` (26.11), без service_role.

## 3. Как работим (арх. 695–712)

- Чатът не пише код — дава самодостатъчен TASK блок за една сесия, без „ако…“.
- Многостъпкова задача: в началото брой стъпки и кои са минимумът, после ред статус.
- Инструкция за колеги — винаги през skill `temax-instrukcia` (PDF + Word), не
  имейл (06.10). Обратна връзка към обектите — срещата във вторник (06.10).

## 4. Технически поуки (арх. 714–736)

- `kasa_storno` — седмични прозорци по `storno_date`, не по `created_at`.
- Имейл с кирилица: base64 тяло + `encodeSubject()`. A4 при 10 мм поле = 190 мм.
- Миграциите в `supabase/migrations/` са архив, не огледало — остава така.
- Масов POST: еднакви ключове във всички обекти, иначе PGRST102.
- Supabase спира едж → едж обажданията след ~30 в едно пускане (18.11).

## 5. Състояние по направления (22.12.2026)

Отворените са снимка към 22.12; живият списък е `npm run open`. Път:
`claude/open/<име>.md`. Без означение чакат Тенчо; иначе е записано кой.

### Отчети и писма (арх. 740–936)
- Дневен 21:00, седмичен нд 21:00, палети пт 18:00, склад нд, личен пн 08:10.
- „Товарни листи — стока без документ“ — само в седмичния (03.12).
- „Незавършено за обекта“, делник 07:45: едно писмо на обект до manager / sklad /
  info; секции Задачи · Клиентски заявки · Транспорт · Разлики. Стока на път и За
  връщане не влизат — те са задачи в Бюлетина (22.11).
- Срок на заявката = `co_eta`, ако е processed, иначе `delivery` (16.11).
- Регионалните — едно писмо 08:00, извън `overdue_tasks`; Тенчо е през
  `soi_regional_extra`, профилът му не се пипа (19.11). Акаунт „Тест“ остава (16.11).
- „Какво остава за днес“: 16:50, сб–нд 16:00, до manager и sklad; без „Вечерен
  оборот“ и без стари просрочени (18.12).
- Подател portal@temax.bg; пропуснати писма не се пращат повторно (19.10).
- **Отворени:** 09-12-pallets-pickup-first-mail, 12-11-cors-preflight-pisma, 12-11-otcheti-gmail-dvoini-zadachi, 14-10-warehouse-report-arrives, 17-11-bulletin-notify-topic-isolation, 17-11-regional-without-scope, 18-12-vecherno-obekt-vklyuchvane, 19-11-sutreshno-regionalni-live, 27-10-pallets-stefan-live; Code: 09-11-oborot-cron-comment, 13-10-is-regional-empty, 27-10-oborot-cron-comment; чат: 24-11-late-transport-always-live.

### Зареждане (арх. 938–956, 2007–2024)
- В „Ревизии и преоценка“ от 15.11; supply вижда в таба само него (16.11).
- „Нямам нужда“ = сив ред, брои се за попълнил. Колона 1 на „Подови“ се подсказва;
  „Запази“ иска поне една стойност в колона 2 (16.11).
- **Отворени:** 11-10-loading-ordered-by-supply, 11-10-loading-ordered-structured, 16-11-supply-col1-prefill-live, 28-10-bul-supply-banner, 28-10-bul-supply-view-all-live; Code: 11-10-loading-supply-comment-email, 14-10-loading-weekly-task-report.

### Товарни листи (арх. 958–1171)
- Листът е мястото на склада: чакащите от Трансфери се добавят в чернова; при
  „Изпрати“ — един транспорт на лист, камион без рег. номер (18.12).
- Кашон / насип от Трансфери може върху номерирана единица; насипът не е цел (18.12).
- „Общ камион“ — само връзка: пише складът-собственик, draft / sent; без имейли и
  отчет (18.12).
- Напомняне за неприет лист — след 2 работни дни (17.12).
- Блокът с клиентски заявки е само в редактора; номерът стига до обекта само през
  коментара; „Изпрати“ прави заявките „Изпратена“ (17.11).
- Снимка от натоварване трие качилият в чернова, после admin; чернова трие складът
  (18.11). Ред „Проверено“ в печата и PDF-а, без етикетите (12.11).
- **Отворени:** 04-11-loading-bak-dupnica-drop, 13-11-ll-pending-approvals, 17-11-ll-client-orders, 17-11-ll-wrong-store-live, 17-12-ll-pending-workdays-live, 18-12-ll-chakashti-transferi-live, 18-12-ll-obsht-kamion-live, 18-12-ll-trf-varhu-palet-live, 22-12-ll-trf-keys-zhivo, 27-10-loading-list-1610-unmarked, 30-10-loading-bak-drop; чат: 18-11-ll-nahodki-live; Code: 22-12-bulk-post-keys.

### Трансфери (арх. 1173–1281)
- Крайният получател потвърждава „Получен“ направо, без междинната точка — и
  складът, освен в товарен лист (22.12).
- Складовете действат като свой обект; admin / accounting — без отметки (19.10).
- ЦО не създава транспорт (14.10). Рег. номер — задължителен при „Тръгна“, не при
  създаване (10.11).
- „В път“ и „застоял“ — от `departed_at`, старите — по `depart_date` (18.10).
- Без push и имейл; етикети с QR, без скенер в портала (15–18.10).
- Свързаните заявки стават „Изпратена“ сами, само на изпращача (05.11).
- Банерът брои само тръгнали товари — нарочно по-тясно от картата при вход (08.11).
- **Отворени:** 02-12-transfers-recipient-close-idea, 05-11-tf-co-auto-sent-live, 05-11-tf-co-stage2-live, 14-10-transfers-stale-days, 19-10-transfers-login-card-bell, 22-12-transfers-1000-live; чат: 16-11-transferi-zachistvane.

### Пикинг (арх. 1283–1297)
- Пилот; push + имейл само до акаунтите на обекта в `picking_users` (23.10).
- **Отворени:** 21-10-picking-etap2, 23-10-picking-pack-qty.

### Чек лист (арх. 1299–1466)
- Незатворената седмица се смята живо, приключилата се замразява пн 00:10 (26.10).
- Становище пише само manager, за „не“, до петък 18:00 след отчетната; числовите
  колони не искат (23.10). Регионалният accounting — само своите, за четене (27.10).
- Неделният отчет показва предходната седмица (26.10).
- „Зануляване л.м.“ е ръчна (28.10). „Разлики логистични складове“ — име (23.11).
- „Стока на път“ — само в седмицата с 10-о число, снимка 23:59 (23.11).
- „Пропуски“ — само в писмото; детайлът за сторна — само в портала (19–23.11).
- Писмото отива и до регионалните и общата група (26.11).
- **Отворени:** 22-10-checklist-columns-live, 23-11-checklist-store-gaps-live, 23-11-checklist-transit-deadline-live, 24-11-checklist-stoka-vrashtane-live, 26-11-checklist-email-first-send, 27-10-checklist-resp-visible-live, 27-11-checklist-streaks-first-send; чат: 19-11-checklist-storno-detail-live, 28-10-checklist-email-design-test; Code: 26-10-checklist-live-calc-etap3.

### Разлики (арх. 1468–1519)
- Обектът вижда в „Решени редове“ само редове за действие (16.11); стоката на път не
  се брои в баджа (04.11).
- Насочване: баркод → `razliki_barcode`; опаковка / сходен → `razliki_co`; увредена →
  регионалният; друго → складът (17.11). Складът не вижда насочените (22.11).
- „Приключи (от свое име)“ — само `razliki_co`; admin сам — не (17.11).
- Склад при излишък: без „Изпратено“ (18.11); „Към Контролинг“ — без връщане от ЦО,
  № ZSTR задължителен (25.11). „⚡ Отговор за всички“ — отказано (03.12).
- „Без документ“ / „Няма входяща“ → известие до Снабдяване, група `razliki` (25.11).
- Стокова разписка — задължителна при доставчик и сторна (16.11). Междускладов —
  задължителен ИД № 80… (28.11).
- Обектът трие своя бланка до 72 ч, ако никой не е действал (19.11).
- Връщане към доставчик се отбелязва само в „За връщане → По разлики“ (26.11).
- Частична размяна не затваря остатъка; старият отговор на склада се нулира (02.12).
- „Върнете към склада по документ“ с № (02.12). Палет — `pallet_inbound`,
  кодовете в `diff_pallet_suppliers` (26.11).
- Проблемни артикули: пишат `controlling`, `razliki_co`, `razliki_barcode` (03.12);
  в Бюлетина — само новите, не в „Днес“ / отчети (23.11).
- „Без имейл“ не е окончателно (20.10). Без истински имена в надписите (28.11).
- Между обекти: за всички 19 обекта от 22.12; прехвърлен товар → отговаря обектът на
  първото тръгване; офисът и регионалният — без бутон (17.12).
- Записите — само през `razliki-api` (14–22.12); остатъкът при размяна се смята на
  сървъра (18.12); триене на ред / бланка трие и чакащото връщане (18.12).
- **Отворени:** 02-12-razliki-miglena-dovarshvane-live, 02-12-razliki-razmyana-ostatak-live, 02-12-razliki-vrashtane-kam-sklad-live, 06-12-razliki-pa-mnogo-kodove-live, 14-10-diff-store-step2, 14-10-diff-trigger-category, 14-12-razliki-r1-live, 16-12-razliki-mo1b-report-edge, 17-11-razliki-etap5-parvo-polzvane, 18-10-diff-store-label, 18-10-returns-po-razliki-live, 18-11-razliki-etap6a-parvo-polzvane, 18-12-razliki-r4-live, 19-11-razliki-etap6v3-live, 22-12-bs-servis-troyan-sender, 22-12-instrukcii-razliki-mezhdu-obekti, 25-11-razliki-notify-supply-live, 28-11-razliki-id-nomer-live, 28-11-razliki-sklad-prava-live; Цвети: 03-12-razliki-registar-kontroling-live, 22-10-razliki-lipsa-live, 26-11-razliki-palet-kodove-cveti; Code: 14-10-diff-store-step3, 16-12-razliki-mezhdu-obekti-reshenia, 18-12-razliki-r3b-revoke-delete; чат: 19-11-razliki-nalichnost-opravena-live, 19-11-razliki-store-delete-report-live, 22-11-razliki-co-findings-live, 25-11-razliki-dovarshvane-live, 26-11-razliki-vhodyashta-palet-live, 26-11-razliki-vrashtane-edno-myasto-live, 27-11-razliki-registar-edno-mqsto-live.

### За връщане (арх. 1521–1531)
- Имейл до доставчик, напомняния 7 / 14 / 21 дни — не е започнато, чака Цвети.
- „Заприход…“ / „ревизи…“ в коментара → само дата, без снимка (05.11). Импортът
  само добавя (18.10). Месец — по `doc_date`, иначе местна `created_at` (02.12).
- **Отворени:** 02-12-vrashtane-mesec-filter-live, 05-11-sr-revision-live.

### Каса (арх. 1533–1635, 2025–2041)
- Всичко — само през `kasa-api`; anon няма права върху касовите таблици (07–14.12).
- Повторен ПОС: върнат → забрана; същият касиер → въпрос (09.12).
- Документи: до 15 MB, JPG / PNG / PDF (03.12). Вид на причината за сторно се
  изисква във формата, още не на сървъра (03.12).
- Сторно: „Причина (коментар на обекта)“ е задължителна при нова и ✏️, във формата
  и в `kasa-api`; 219-те декемврийски реда без причина остават. История: видът и
  номерата са в „Причина“, Excel — отделни колони. Без промяна на схемата: няма
  `*-schema.sql`, rollback SQL и ред за Живко (22.12).
- Подсказката в Равнение е само на екрана (14.10).
- **Отворени:** 04-11-kasa-roles-accounting, 08-12-oborot-tablica-telefon, 09-11-kasa-fixes-3, 22-12-storno-prichina-live, 26-11-kasa-docs-dup-file-url; Code: 09-11-kasa-glavna-8-rows, 09-12-kasa-close-day-comments, 13-10-limit1000-loadstorno, 26-11-kasa-etap3-zapisi; чат: 19-11-kasa-api-pilot.

### Онлайн магазин (`online-oborot.js`; архив на CLAUDE.md, „Модули“)
- В таба е само формата за деня, без списък и Excel (04.12).
- **Отворени:** 03-12-online-oborot-akaunti; чат: 03-12-online-oborot-zhivo; Code: 08-12-online-oborot-api-403.

### Минуси и график ревизии (арх. 1652–1690)
- 3+ реда 955 за 30 дни → задължително становище; писмо пн 08:00, само артикули с
  955 в седмицата (28.10, 09.12), по обхвата на получателя (29.10).
- Попълнен ред обектът поправя само в същия ден; после — само admin, при избран
  обект; празен незакрит — само обектът (08–09.12).
- „Сторно преди минуса“ за обекта — последните 7 дни; свръхсторното е над таблицата
  (07–09.12). Име на кода и коментар на офиса — само на екрана, без цени (09.12).
- График ревизии: пише само admin / accounting; импорт от Excel (22.12).
- **Отворени:** 07-12-minusi-svrahstorno-gore-live, 09-12-minusi-multi-samo-sedmicata-14-12, 15-10-revision-schedule-2027, 21-10-minusi-miglena-questions, 22-12-revision-schedule-anon-writes, 23-11-minusi-prices-at-sale, 23-11-minusi-tab-preoc-prices, 30-10-minusi-revision-template-live; чат: 06-11-minusi-reasons-instruction, 09-11-minusi-co-values-live, 17-11-minusi-rev-preoc-real-live, 19-11-minusi-open-diff-weekly-live, 19-11-minusi-stores-6-live, 20-11-minusi-help-color-live, 22-10-minusi-all-stores-volume, 23-11-minusi-weekly-prices-stores-live, 26-11-minusi-stores-7-live, 27-10-minusi-transit-link-live, 27-11-minusi-preoc-filter-live, 28-10-minusi-multi-first-mail, 29-10-minusi-multi-scope-monday; Code: 22-12-revision-import-klik-zapishi.

### Преоценка (арх. 1691–1950)
- Включване: `revaluation_stores` ('on' / 'off' / списък имена) (25.10).
- Цена = стандартна × (1 − %), закръглена до 2 знака (12.10). Износ — 13 колони.
- Същият код втори път е нов ред (23.11), с различен % (25.11); при Контролинга —
  един преоценен код = една цена (25.11).
- Без „Прехвърлено“ няма „Готово“; „Отключи“ — само при отворен прозорец; MM41 / VK11
  — admin / accounting / controlling (19.10). Supply — без достъп (16.11).
- Снимката е задължителна при „Подай“ (27.11). Номер = 2 латински букви + число, GB7
  (27.11). Номера и снимки не влизат в износа, писмото и История (23.11).
- Етикети следват „Прехвърлено“; дата „Цените важат от“ е задължителна (25.11).
- Известия „подадена / нямат“ — група `revaluation` + регионалния (18.10).
- **Отворени:** 05-11-preocenka-gabrovo-live, 14-11-preocenka-odobrenie-live, 15-10-revaluation-stage4, 16-10-revaluation-history-live, 25-11-preocenka-etiketi-proba, 25-11-preocenka-etiketi-proces-live, 26-11-instrukcii-preocenka-live, 27-11-instrukcii-preocenka-buton-gore, 27-11-preocenka-teodor-1-live; Елица: 18-10-revaluation-xlsx-import-live, 23-11-preocenka-same-code-8code; чат: 28-11-preocenka-pismo-zhivo.

### Сигурност и справочници (арх. 1952–2001)
- Справочници и каталог — записи само през `spravochnici-api`, anon само чете (14.12).
- `audit_log` — anon само пише (09.12). Списъкът файлове остава четим с anon (24.11).
- MAINTAIN — махнат от anon (09.12). Етап 2 (кой чете с публичния ключ) — нерешен;
  при преминаване към `authenticated` `app_settings` иска нова политика.
- **Отворени:** 06-11-catalog-unit-garbage, 09-12-spravochnici-s1-live, 11-11-history-pin-decision, 15-11-onesignal-rest-key-rotate, 16-12-d2-backup-next, 27-11-regression-anon-reads, 27-11-rls-ostanali-15, 27-11-stores-pass-drop, 28-11-notify-admin-accounting-live, 28-11-warranty-cards-delete; Code: 09-12-spravochnici-faza0-reshenia, 11-12-product-catalog-bavni, 14-12-catalog-import-timeouts, 16-12-audit-o7-nightly-backup, 28-11-product-catalog-500; чат: 24-11-reklamacii-sektori.

### Работен график (арх. 2043–2241)
- Две одобрения: регионален (работен) → ТРЗ (официален); admin — поотделно (16.12).
- Работен: всяко число 0,5–24 и всяка буква, не спира „Подай“ (16.12). Норма като
  Excel-а: всички делници × договора, Б и НО не я свалят (22.12); ръчният почивен
  ден я намалява (22.12). Над 12 / 56 ч. — само предупреждение (16.12).
- Официален: празничните А1–А3 не се съкращават; над нормата се махат дни (правило
  1–2, 11.12); до 1 ч. под нормата — приема се (правило 3, 15.12); важи и под 8 ч.
- Ден без законов код → обикновената смяна по договора (16.12); число → код само до
  часовете на договора (17.12).
- „Разрешено под нормата“ — по човек, с причина (16.12). Лимит в празник — няма (16.12).
- Два договора: всяка буква; първият → „П“, вторият → „В“; „К“ — на двата, с часовете
  по договора (17.12).
- Два договора, работният изглед: редът е човек — „Часове“, цел и „До нормата“ са сборът (22.12).
- Под 8 ч. официалният — по часовете: min(дните по нормата, вътрешните на договора /
  договора) дни, липсващите — в свободни делници (без празник, почивен, отсъствие,
  майчинство, извън назначението), до 5 в седмица и до 6 поредни; работният — свободен.
  Подаден месец — само ако снимката е с правилото. Известно ограничение: седмица /
  поредица от предходния месец — само по дните от месеца (22.12).
- Отсъствие — като период; обектът — и със задна дата; ТРЗ редовете не се пипат; през
  два месеца — отказ (17–18.12). Без официален код — само в работния (18.12).
- Официалните изходи — азбучно, с майчинството вътре (18.12).
- ТРЗ поправя кодове в официалния, с причина (18.12). Режим Л / З1 / З2 — по обект и
  месец, от портала (22.12). Давронжон — два записа, не се маха (15.12).
- Реални часове като число в „Промени“ / „Днес“ — само в работния (клетка, „Часове“, „До
  нормата“, сигналът, „Вътрешни“ в отчета по хора); официалният, Excel за ТРЗ, присъствената и
  „Промени за подпис“ — по плана; за бъдещ ден — отказ (22.12). Миграция 20261222153858,
  grafik-api v53, push `5b06cff1`; проверката на живо — отворена (22-12-grafik-realni-chasove-live).
- **Отворени:** 01-11-grafik-backup-before-release, 01-11-grafik-trz-k-m, 01-12-grafik-vaprosi-trz, 02-11-grafik-vtr-different-hours, 02-12-grafik-dva-dogovora-ostava, 03-12-grafik-sektori-live, 04-12-grafik-oficialen-reshenia, 05-11-grafik-promeni-prisastvena-live, 09-12-grafik-egn-zhivo, 09-12-grafik-ld11-smeni, 09-12-grafik-vatreshna-norma-variant-v, 10-12-grafik-chisla-tablica-ekran, 11-12-grafik-160-proverka-na-zhivo, 11-12-grafik-hristiyana-b-maychinstvo, 13-12-grafik-silistra-ivelina, 13-12-grafik-trz-logika-posledici, 15-12-grafik-davronzhon-dva-zapisa, 15-12-grafik-kozloduy-260-snimka, 16-12-grafik-dokumenti-bolnichni, 16-12-grafik-vratsa-podai, 17-12-grafik-period-deploy, 18-12-grafik-izvestia, 18-12-grafik-trz-fixes, 22-12-grafik-broshuri-2028, 22-12-grafik-dva-dogovora-chast-mesec, 22-12-grafik-dva-dogovora-sbor-live, 22-12-grafik-dva-dogovora-signal, 22-12-grafik-oficialen-po-chasove-promeni-dnes, 22-12-grafik-realni-chasove-live, 22-12-grafik-regime-montana-skladove, 23-11-grafik-bulletin-task, 23-11-grafik-return-notify, 27-11-grafik-paket1-live, 27-11-grafik-zashtita-live, 28-11-grafik-2b-live, 28-11-grafik-d-a-norma, 28-11-grafik-paket2a-live; Code: 02-11-grafik-engine-es-module, 02-12-grafik-smeni-gaps, 15-12-grafik-max-rows-1000, 22-12-grafik-filed-grid-not-snapshot, 16-12-grafik-fk-indexes, 18-12-grafik-period-rab-dni, 20-11-grafik-code-review-leftovers, 20-11-grafik-overview-manager, 20-11-grafik-staff-after-submit, 27-11-trz-portal-admin.

### Стока на път (арх. 2305–2549)
- Импорт с два файла; ред без ВД спира целия импорт (04.11); сверка по ВД + позиция,
  липсващото — в архив, не се трие (03.11).
- Изпращач и получател отбелязват независимо; ред от склад влиза „Изпратена“ (04.11).
- „Недоставена“ и „засечка“ са отговор (18.11); „Получавам (N недоставени)“ (19.11).
- Задачата в Бюлетина е винаги автоматична (08.11). В отчетите — три групи, сборът е
  същият (20.11). Импорт, добавяне, триене — само офисът (05.11).
- **Отворени:** 03-11-transit-stages-2-4, 04-11-transit-cleanup-live, 04-11-transit-status-split, 05-11-transit-fixes-live, 19-11-transit-nahodki-live, 20-11-report-transit-split-live.

### Клиентски заявки и Транспорт (арх. 2551–2613; 48–53)
- Дата = +10 работни дни; по-късна — с коментар, по-ранна — не (06.10). „Пристигнала“
  не е закъсняла. Просрочието — в работни дни (15–18.10).
- „💬 Коментар“ от ЦО — без известие и без отчети (12.11). Два подписа един до друг в
  бланката; 4+ артикула на 2 листа — прието (11.11).
- Банерът брои като баджа; admin, accounting и складовете — без него (09.11).
- **Отворени:** 02-12-co-fulfiller-ostatak, 12-10-history-summary-sheet, 12-11-co-komentar-izchakva-live, 19-11-co-sap-955-ostatatsi; Code: 03-12-co-addbgworkdays-invalid-loop, 11-10-dead-css-co-sticky.

### Бюлетин (арх. 2268–2272, 2492–2501; 68–71)
- „СРОК НА ГОДНОСТ/РЕКЛАМАЦИИ“ е ръчна (07.10).
- Задача с прозорец: обектът сам маха своята отметка, докато е в прозореца (10.11).
- Офисът вижда изключената Инфо задача в „План за деня“ (15.10).
- **Отворени:** 09-10-task-bulletin-auto-report, 11-11-bul-window-untick-live, 19-11-deadline-window-unfinished, 26-10-bul-deadline-postponed-live; Code: 11-11-kozloduy-stale-tab, 14-10-bulletin-weekly-task-report-form, 26-10-recurring-periods-test-date.

### Вход, банери, UI (арх. 1637–1650, 2243–2266)
- Пулсът спира в скрит таб (11.12). Лентата се превърта, без застъпване (09.12).
- Бутоните за действие остават видими в реда; ✕ — само в страничния панел (01.10).
- Видимост по роли: История без logistics; Днес — admin / controlling / регионални
  accounting; Чек лист без controlling (18.10).
- **Отворени:** 03-11-nav-labels-overflow, 18-10-dash-empty-fields-live, 19-10-login-banner-dni-text, 19-10-role-visibility-live, 21-10-pazardzhik-active, 22-12-sbget-autopage-live, 27-10-store-cache-version; Code: 13-10-sbgetall-partial-error.

### Инструкции (арх. 2615–2653)
- Две нива папки; „Само за офиса“ крие само картата — прието, без лични данни (19.11).
- **Отворени:** 19-11-instrukcii-publish-parvo-kachvane.

### Друго
- **Отворени:** 08-10-git-branches-cleanup, 08-10-open-tasks-priority, 11-10-next-in-line; Code: 08-10-edge-readme-counters, 08-10-missing-schema-files, 08-10-todo-diffcompressimage, 14-10-admin-topics-comment, 23-10-handover-structure-tmp-collision; Живко: 18-10-zhivko-schema-queue.

## 6. Отворени точки → виж claude/open/ (npm run open). Затворени — claude/open/closed/.

## 7. Бизнес факти, които лесно се губят (арх. 2656–2676)

- 7 регионални (`is_regional`); двата склада са в `assigned_stores` на В. Филев.
- Бюлетинът се публикува в петък и важи от понеделник; заявките към доставчици са до
  12:00 в понеделник.
- Стока на път — месечен снимък на Цвети (1-во число), обработка до 8-о.
- Складовете работят на телефон / таблет; SAP не експортира стоковата разписка.
- Междускладова: повредена стока се приема и после бракува; излишък — със знанието на
  склада и Контролинга.
- Прагове: `kasa_diff_threshold` 10 €, `storno_small_threshold` 5 €,
  `pallets_drop_threshold` 10, `diff_stale_days` 3.

## 8. Особености на данните (не „поправяй“)

Проверени в кода и базата на 22.12.2026; датата е на въвеждането.

- `today()` в `shared.js` връща МЕСТНА дата, не UTC (13.09, `bd898ea`; `tests/local-date.test.js`).
- Разлики: снимките от магазина са на ниво бланка (`differences_reports.photos`, 15.07), не на
  реда; `stock_differences.attachments` са отделните файлове към реда (напр. сторно).
- Бюлетин, постоянни задачи: съдържанието е по седмици в `recurring_task_versions` (24.09);
  `attachments`, `sort_order`, `active`, `store_hints` са общи — PATCH върху `recurring_tasks`.
- Жокерът (`store_hints`, 11.10): обектът вижда само своя ключ, в Бюлетина и „План за деня“;
  в календара, „Днес“ и печата го няма.
- Клиентски заявки: `processed` с `co_eta` днес или в бъдещето не ескалира (18.08); транспорт с
  `awaiting_stock=true` не е просрочен (25.08).
- Клиентски заявки: `group_id` е изрична връзка, не по телефон (18.08).
- Клиентски заявки: `in_num` идва от тригера `assign_client_order_num()`, клиентът го чете от
  `sbPostReturn` (18.08). Старите заявки с дублирани номера (883 тогава, 881 на 22.12) остават така.
- Зареждане: коментарът на обекта е по ред (`supply_entries.note`, 11.10); на Снабдяването — по
  обект за седмица и бланка (`supply_store_notes`, 11.10).
- Разлики → „За връщане“: ред се създава и от модала (`submitSD()` с „Връщане“ →
  `autoCreateReturnFromDiff`, 19.08), и от бутона „↩️ Връщане“ на реда (в една транзакция,
  `line_resolve`). Не се дублира. „↩️ Добави в За връщане“ е за ред, останал без запис.
