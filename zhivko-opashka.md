# Опашка за Живко (огледалото)

Тук се записва всяка промяна в схемата, която огледалото трябва да повтори:
нова колона, нова таблица или нова стойност на статус. Чете го Тенчо и праща
на Живко ЕДИН имейл на ден със съдържанието на „Чака изпращане", после
премества редовете под „Изпратено <дата>".

Формат на ред: `дата · таблица.колона — тип, NULL/NOT NULL, default` · или
`дата · таблица.колона — нова стойност на статус 'x'` · или
`дата · нова таблица X — колона тип, …`. Без CHECK, индекси, функции,
тригери, кронове и RLS — в огледалото ги няма. Новите стойности на статус
се записват винаги; ако огледалото не проверява стойности, Живко само ги
отбелязва.

**Масово триене** (имейл на Живко, 24.12.2026): изчезнат ли необичайно много
редове в един цикъл, огледалото НЕ ги трие, а праща имейл на Живко и чака;
новите и променените редове продължават. Прагове: общо — 50+ реда, или поне
10, ако са 30%+ от таблицата; `transfer_cargo`, `loading_list_items`,
`goods_transit` — 100 реда; `audit_log` и `supply_orders` (имейл 27.12.2026) — и 1 ред. Нарочно триене над праг →
ред в „Предупреждение за масово триене“, формат
`дата · таблица — ~N реда, причина, кога`, и Тенчо го праща ПРЕДИ триенето.
За таблици без `id` (`product_catalog`, `app_settings`) редът също се пише,
макар още да не са покрити.

## Предупреждение за масово триене

(няма)

## Чака изпращане

(today-store-snapshots-source-schema.sql — „Днес“: кой е записал процента в снимката по обект; миграция today_store_snapshots_source — ОЩЕ НЕ Е ПРИЛОЖЕНА, не се праща преди версията; масово триене: няма; сесия dnes-vecherna-snimka)
- 31.12 · today_store_snapshots.pct_source — text, NULL, без default (стойности 'dnes' и 'report'; null за заварените редове и складовете)

(today-store-snapshots-schema.sql — „Днес“: дневна снимка по обект; миграция today_store_snapshots, версия 20261231062453, приложена 31.12.2026; масово триене: няма; сесия dnes-snimka-obekti. Четене с mirror_reader; PK за UPSERT: (day, store_name))
- 31.12 · нова таблица today_store_snapshots — day date NOT NULL, store_name text NOT NULL, pct numeric NULL, done integer NULL, total integer NULL, pend_transfers integer NULL, pend_loading integer NULL, pend_orders integer NULL, oldest_pending integer NULL, missed jsonb NULL, updated_at timestamptz NOT NULL default now()

(grafik-pravila-trz-schema.sql — Работен график: „само първа смяна“; миграция grafik_pravila_trz, версия 20261230200651, приложена 30.12.2026; сесия grafik-pravila-trz. САМО ЗА СВЕДЕНИЕ — таблицата не е в огледалото)
- 30.12 · grafik_staff.first_shift_only — boolean, NOT NULL, default false

(razliki-izhvarlete-schema.sql — Разлики към доставчици: ново решение „Изхвърлете“; миграция razliki_izhvarlete, версия 20261230131059, приложена 30.12.2026; сесия razliki-izhvarlete. Само функция — без нова колона; масово триене: няма)
- 30.12 · stock_differences.type — нова стойност 'dispose' (колоната остава text, NULL)

(grafik-dokumenti-personal-schema.sql — Работен график: документи на персонала; миграция grafik_staff_documents, версия 20261230143146, приложена 30.12.2026; сесия grafik-dokumenti-personal. САМО ЗА СВЕДЕНИЕ — таблицата не е в огледалото, без anon и без mirror_reader, както grafik_documents)
- 30.12 · нова таблица grafik_staff_documents — id uuid NOT NULL default gen_random_uuid(), store_name text NOT NULL, staff_id uuid NOT NULL, doc_type text NOT NULL ('dogovor' / 'sporazumenie' / 'prekratyavane' / 'drugo'), doc_date date NOT NULL, note text NULL, file_path text NOT NULL, file_name text NOT NULL, file_size int NOT NULL, mime text NOT NULL, uploaded_by text NOT NULL, uploaded_by_email text NOT NULL, uploaded_at timestamptz NOT NULL default now(), processed_by text NULL, processed_at timestamptz NULL

(grafik-korekcia-schema.sql — Работен график: „✏️ Корекция“ на одобрен месец; миграция grafik_korekcia, версия 20261229122937, приложена 29.12.2026; сесия grafik-korekcia. САМО ЗА СВЕДЕНИЕ — таблиците на графика не са в огледалото)
- 29.12 · grafik_months.correction_state — text, NULL, без default; стойности 'draft', 'submitted', 'returned'
- 29.12 · grafik_months.correction — jsonb, NULL, без default

(grafik-bonusi-schema.sql — Работен график: бонуси на служител по месец; миграция grafik_staff_bonus, версия 20261227181813, приложена 27.12.2026; сесия grafik-bonusi-etap-2. САМО ЗА СВЕДЕНИЕ — таблицата не е в огледалото, без anon и без mirror_reader, както grafik_staff_salary)
- 27.12 · нова таблица grafik_staff_bonus — id uuid NOT NULL default gen_random_uuid(), staff_id uuid NOT NULL, month date NOT NULL, amount numeric(10,2) NOT NULL, reason text NOT NULL, status text NOT NULL ('proposed' / 'accepted' / 'rejected' / 'withdrawn' / 'granted'), proposed_by text NULL, proposed_at timestamptz NULL, decided_by text NULL, decided_at timestamptz NULL, decide_note text NULL

(grafik-zaplati-schema.sql — Работен график: заплата на служител; миграция grafik_staff_salary, версия 20261227150058, приложена 27.12.2026; сесия grafik-zaplati-etap-1. САМО ЗА СВЕДЕНИЕ — таблицата не е в огледалото, без anon и без mirror_reader, както grafik_staff_egn)
- 27.12 · нова таблица grafik_staff_salary — id uuid NOT NULL default gen_random_uuid(), staff_id uuid NOT NULL, amount numeric(10,2) NOT NULL, valid_from date NOT NULL, min_wage boolean NOT NULL default false, status text NOT NULL ('proposal' / 'confirmed'), set_by text NOT NULL, set_at timestamptz NOT NULL default now(), note text NULL

(grafik-dokumenti-3-schema.sql — документът е „обработен“ от ТРЗ; миграция grafik_dokumenti_3, версия 20261226212017, приложена 26.12.2026; сесия grafik-dokumenti-3. САМО ЗА СВЕДЕНИЕ — grafik_documents не е в огледалото)
- 26.12 · grafik_documents.processed_by — text, NULL, без default
- 26.12 · grafik_documents.processed_at — timestamptz, NULL, без default

(grafik-skladove-prava-schema.sql — права само в графика, по акаунт; миграция grafik_skladove_prava, версия 20261226192314, приложена 26.12.2026; сесия grafik-skladove-prava. САМО ЗА СВЕДЕНИЕ — grafik_access не е в огледалото, без anon и без mirror_reader)
- 26.12 · grafik_access.as_manager — boolean, NOT NULL, default false
- 26.12 · grafik_access.skip_stores — text[], NOT NULL, default '{}'

(grafik-dokumenti-2-schema.sql — статус на документа към отсъствие в графика; миграция grafik_dokumenti_2, версия 20261225215513, приложена 25.12.2026; сесия grafik-dokumenti-2. САМО ЗА СВЕДЕНИЕ — grafik_documents не е в огледалото)
- 25.12 · grafik_documents.apply_state — text, NULL, без default; стойности 'applied', 'pending_trz', 'accepted', 'rejected'
- 25.12 · grafik_documents.applied_days — jsonb, NULL, без default
- 25.12 · grafik_documents.reviewed_by — text, NULL, без default
- 25.12 · grafik_documents.reviewed_at — timestamptz, NULL, без default
- 25.12 · grafik_documents.reject_reason — text, NULL, без default
- 25.12 · grafik_documents.mismatch_note — text, NULL, без default

## Потвърдено 29.12.2026

Живко, имейл 29.12: patna_vehicles.temporary е в огледалото, 8 коли / 1 временна, колкото в базата; уникалност по plate при Живко няма — ключ само по id; един номер при двама души минава.

(patna-vehicles-temporary-schema.sql — „Пътна книжка“: временна кола; сесия 29-12-patna-druga-kola. миграция patna_vehicles_temporary, версия 20261229130848, приложена 29.12.2026; четене с mirror_reader)
- 29.12 · patna_vehicles.temporary — boolean, NOT NULL, default false
- 29.12 · patna_vehicles — махни уникалността по plate, ако я имаш: един номер вече може да е при двама души. Новата уникалност е (lower(user_email), plate).

## Потвърдено 27.12.2026

Живко, имейл 27.12: supply_orders и трите колони за трансфера са в огледалото. Таблицата е затегната като audit_log: и един изчезнал ред спира синхрона ѝ и праща известие. Пробните редове („проверка 27.12“) остават; всяко триене — само след предупреждение до него.

(supply-orders-transfer-schema.sql — Зареждане: направен трансфер от склада; миграция supply_orders_transfer, версия 20261227144908, приложена 27.12.2026; сесия zarezhdane-sumator-2; чете се с mirror_reader)
- 27.12 · supply_orders.transfer_date — date, NULL, без default
- 27.12 · supply_orders.transferred_at — timestamptz, NULL, без default
- 27.12 · supply_orders.transferred_by — text, NULL, без default

(supply-orders-schema.sql — Зареждане: поръчано от Снабдяването по обект и артикул; миграция supply_orders, версия 20261227100617, приложена 27.12.2026 — таблицата е в базата, празна; сесия zarezhdane-poracheno-1; чете се с mirror_reader; ключ id)
- 27.12 · нова таблица supply_orders — id uuid NOT NULL default gen_random_uuid(), template_id uuid NOT NULL, item_id uuid NOT NULL, store_name text NOT NULL, week_start date NOT NULL, qty integer NOT NULL, source_kind text NOT NULL ('warehouse' / 'supplier'), source_name text NOT NULL, expected_date date, note text, created_by text, created_at timestamptz NOT NULL default now(), updated_by text, updated_at timestamptz NOT NULL default now(), arrived_at timestamptz, arrived_by text, closed_at timestamptz, closed_by text

## Потвърдено 26.12.2026

Живко, имейл 26.12: home_city е в огледалото — 8 коли, една с град; grafik_documents не се тегли. Правило по молба на Живко: хранилището grafik-docs (болнични/отпуски) НИКОГА не влиза в storage_files_index — изгледът е с изричен списък kasa-docs, bulletin-files, docs, contacts (проверено в базата 26.12).

(patna-vehicles-home-city-schema.sql — „Пътна книжка“, начален град; сесия patna-vid. миграция patna_vehicles_home_city, версия 20261225133018, приложена 25.12.2026; четене с mirror_reader)
- 25.12 · patna_vehicles.home_city — text, NULL, без default

(grafik-dokumenti-schema.sql — документи (болничен, отпуск) към отсъствия в графика; миграция grafik_dokumenti, версия 20261225135230, приложена 25.12.2026 — таблицата е в базата, празна; сесия grafik-dokumenti-1. САМО ЗА СВЕДЕНИЕ — grafik_documents не е в огледалото, без anon и без mirror_reader; ключ id)
- 25.12 · нова таблица grafik_documents — id uuid NOT NULL default gen_random_uuid(), store_name text NOT NULL, month date NOT NULL, staff_id uuid NOT NULL, date_from date NOT NULL, date_to date NOT NULL, doc_type text NOT NULL ('bolnichen' / 'otpusk' / 'drugo'), file_path text NOT NULL, file_name text, file_size integer, mime text, uploaded_by text, uploaded_at timestamptz default now()

## Потвърдено 25.12.2026

Имейл от Тенчо до Живко, 24.12.2026, 22:38.

Живко, имейл 25.12: patna_vehicles (8), patna_entries (81), patna_viewers (2), patna_import_raw (110) са в огледалото и се пълнят, patna_months — празна; колоните от 16 и 18.12 са били при него отпреди; between_stores и trz — без промяна; storage_files_index се чете нормално след 24.12; таблиците на графика не се теглят. ВАЖНО: преди триене или повторно внасяне в patna_import_raw — да се каже на Живко предварително (110 реда, праг 50 → блокиране).

(patna-schema.sql — „Пътна книжка“, етап 1; сесия patna-etap1. миграция patna, версия 20261224131431, приложена 24.12.2026 — таблиците са в базата, празни; четене с mirror_reader)
- 24.12 · нова таблица patna_vehicles — id bigint, plate text NOT NULL, make text, user_email text, active boolean NOT NULL default true, created_at timestamptz NOT NULL default now()
- 24.12 · нова таблица patna_entries — id bigint, vehicle_id bigint NOT NULL, user_email text NOT NULL, day date NOT NULL, start_km integer NOT NULL, end_km integer, route text, note text, created_at timestamptz NOT NULL default now(), updated_at timestamptz NOT NULL default now()
- 24.12 · нова таблица patna_months — vehicle_id bigint NOT NULL, month date NOT NULL, submitted_at timestamptz NOT NULL, submitted_by text NOT NULL (ключ vehicle_id + month, без id)
- 24.12 · нова таблица patna_viewers — email text NOT NULL (ключ), created_at timestamptz NOT NULL default now()
- 24.12 · нова таблица patna_import_raw — id bigint, source text NOT NULL, sheet text NOT NULL, row_no integer NOT NULL, cells jsonb NOT NULL, imported_at timestamptz NOT NULL default now()

(САМО ЗА СВЕДЕНИЕ — без промяна в колони и типове; storage-files-index-no-anon-schema.sql, миграция audit_d4a1_storage_index_no_anon, версия 20261224133912, приложена 24.12.2026; сесия d4a1-storage-index)
- 24.12 · storage_files_index — чете се само с ключа mirror_reader (както от 27.11); с публичния ключ отказва. Колони и типове — без промяна

(САМО ЗА СВЕДЕНИЕ — без нова колона, таблица или статус; сесия grafik-smeni-po-rezhim, grafik-smeni-po-rezhim-data.sql. Миграция 20261223100441, приложена на 23.12)
- 23.12 · grafik_letter_map — само данни: „ЗД“ в Зима 1 → код Д5/З, 10,5 ч. (беше Д4/З); „ЗД“ лято — 11 ч.; два нови реда „ЗД/1“ за Зима 2 (Д4/З, 10 ч.) и лято (Д4/Л, 11 ч.); app_settings, ключ grafik_hours_codes — число „10“ → Д4/З само за Зима 2

(grafik-otsastvia-kodove-data.sql — още четири отсъствия в кодовете на ВТР; сесия grafik-legenda-otsastvia. САМО ЗА СВЕДЕНИЕ — grafik_vtr_codes не е в огледалото; без нови колони; миграция grafik_otsastvia_kodove, версия 20261223105133, приложена 23.12.2026)
- 23.12 · grafik_vtr_codes.code — нови стойности 'Майч', 'С', 'Д', 'А' (kind 'absence')

(grafik-notify-extra-schema.sql — допълнителни получатели на писмата от графика по обект; миграция grafik_notify_extra, версия 20261223195600, приложена 23.12.2026; сесия grafik-izvestia-odobren. САМО ЗА СВЕДЕНИЕ — grafik_notify_extra не е в огледалото, без anon и без mirror_reader)
- 23.12 · нова таблица grafik_notify_extra — id uuid, email text NOT NULL, store_name text NOT NULL, created_at timestamptz NOT NULL default now(), created_by text

(без миграция и без нови колони — нова роля в портала; сесия rolya-trz. САМО НОВА СТОЙНОСТ — порталът я пише, когато Тенчо създаде акаунтите, след push-а)
- 23.12 · users.role — нова стойност 'trz' (ТРЗ — вижда само Графика)

(grafik-store-regime-schema.sql — режим на работното време по обект и месец по заповед, ВТР чл. 18; миграция grafik_store_regime, версия 20261222105438, приложена 22.12.2026 — таблицата е в базата; сесия grafik-sezoni-portal. САМО ЗА СВЕДЕНИЕ — grafik_store_regime не е в огледалото, без anon и без mirror_reader)
- 22.12 · нова таблица grafik_store_regime — id uuid, store_name text NOT NULL, month date NOT NULL, regime text NOT NULL, basis text NOT NULL, set_by text, set_by_name text, set_at timestamptz NOT NULL default now()

(grafik-official-fixes-schema.sql — поправки на ТРЗ в официалния график; миграция grafik_official_fixes, версия 20261218111403, приложена 18.12.2026 — таблицата е в базата; сесия grafik-trz-korekcii. САМО ЗА СВЕДЕНИЕ — grafik_official_fixes не е в огледалото, без anon и без mirror_reader)
- 18.12 · нова таблица grafik_official_fixes — id uuid, month_id uuid NOT NULL, staff_id uuid NOT NULL, day int NOT NULL, code text NOT NULL default '', prev_code text, reason text NOT NULL, created_at timestamptz NOT NULL default now(), created_by text, updated_at timestamptz NOT NULL default now(), updated_by text

(loading-shared-truck-schema.sql — Товарни листи, „Общ камион“; миграция loading_shared_truck, версия 20261218084604, приложена 18.12.2026 — колоната е в базата; сесия ll-obsht-kamion)
- 18.12 · loading_lists.shared_truck_list_id — uuid, NULL, без default

(grafik-under-norm-schema.sql — миграция grafik_under_norm, версия 20261216104923, приложена 16.12.2026; изключение „разрешено под нормата“ в графика. САМО ЗА СВЕДЕНИЕ — grafik_staff не е в огледалото, без anon и без mirror_reader)
- 16.12 · grafik_staff.under_norm_ok — boolean, NULL, без default
- 16.12 · grafik_staff.under_norm_reason — text, NULL, без default
- 16.12 · grafik_staff.under_norm_set_by — text, NULL, без default
- 16.12 · grafik_staff.under_norm_set_at — timestamptz, NULL, без default

(razliki-mo1a-schema.sql — Разлики между обекти, МО1а; миграция razliki_mo1a, версия 20261216140236, приложена 16.12.2026 — колоните са в базата; сесия razliki-mo1a)
- 16.12 · differences_reports.direction — нова стойност 'between_stores'
- 16.12 · differences_reports.transfer_id — uuid, NULL, без default
- 16.12 · differences_reports.transfer_cargo_id — uuid, NULL, без default
- 16.12 · stock_differences.sender_response — text, NULL, без default
- 16.12 · stock_differences.sender_response_by — text, NULL, без default
- 16.12 · stock_differences.sender_response_at — timestamptz, NULL, без default
- 16.12 · stock_differences.sender_response_comment — text, NULL, без default
- 16.12 · stock_differences.receiver_confirm — text, NULL, без default
- 16.12 · stock_differences.receiver_confirm_by — text, NULL, без default
- 16.12 · stock_differences.receiver_confirm_at — timestamptz, NULL, без default
- 16.12 · stock_differences.escalated_at — timestamptz, NULL, без default
- 16.12 · stock_differences.escalation_reason — text, NULL, без default

(grafik-period-schema.sql — период на отсъствие в графика; миграция grafik_period, версия 20261217191656, приложена 17.12.2026 — колоната е в базата; сесия grafik-otsastvia-period. САМО ЗА СВЕДЕНИЕ — grafik_changes не е в огледалото, без anon и без mirror_reader)
- 17.12 · grafik_changes.period_id — uuid, NULL, без default

(loading-transfer-cargo-schema.sql — товарни листи ↔ Трансфери; миграция loading_transfer_cargo, версия 20261218064910, приложена 18.12.2026 — колоните са в базата; сесия ll-chakashti-transferi)
- 18.12 · loading_list_items.transfer_cargo_id — uuid, NULL, без default
- 18.12 · transfers.loading_list_id — uuid, NULL, без default

## Потвърдено 24.12.2026

(без миграция и без нови колони — задачата „РЕВИЗИЯ ГРУПИ“ към „График ревизии“; сесия reviziya-grupi-prouchvane. САМО НОВИ СТОЙНОСТИ — порталът започва да ги пише след push-а и свързването на задачата)
- 22.12 · recurring_task_skips.created_by — нова стойност 'auto:revision-schedule' (автоматично изключване от графика; не е име на човек)
- 22.12 · recurring_task_skips.store_name — нова стойност '(върната)' (белег за ръчно върната седмица; НЕ е обект, не се свързва с магазин и не значи изключване)
(потвърдено от Живко с имейл на 24.12: деветте реда с auto:revision-schedule са в огледалото; '(върната)' ще мине при първа поява; старите CHECK-ове в огледалото са махнати)

## Потвърдено 16.12.2026

Живко, потвърждение 16.12: pallet_pickups и pallet_pickup_lines са в огледалото и се теглят (засега без редове); двата изтрити тестови реда (09.12) никога не са стигали до огледалото — няма какво да се маха; таблиците са 96; графикът (grafik_*) и portal_version не изискват промяна при него.

(grafik-dve-odobrenia-schema.sql — миграция grafik_dve_odobrenia, версия 20261216054009, приложена 16.12.2026, две одобрения на месечния график; таблицата е без anon и без mirror_reader — виж бележката при grafik_schema)
- 16.12 · grafik_months.status — нова стойност на статус 'approved_regional' (одобрен от регионалния, чака ТРЗ)
- 16.12 · grafik_months.regional_approved_at — timestamptz, NULL, без default
- 16.12 · grafik_months.regional_approved_by — text, NULL, без default
- 16.12 · grafik_months.regional_approved_by_name — text, NULL, без default

(pallet-pickup-test-cleanup-data.sql — миграция pallet_pickup_test_cleanup, версия 20261209163517, приложена 09.12.2026; данни, без схема)
- 09.12 · pallet_pickups — изтрит ред id 795a9722-af50-4369-93a6-7c449d9647ca (тестово теглене „проверка 09.12“); pallet_pickup_lines — изтрит ред id 4d355215-ae6f-4416-9349-d0730c688d86 (неговият ред, Кърджали). Ако огледалото не маха изтритите редове само — да се махнат на ръка.

(pallet-pickups-schema.sql — миграция pallet_pickups, версия 20261209135154, приложена 09.12.2026, „Теглене на палети“ етап 1; огледалото чете с mirror_reader — grant select + политика в същата миграция, редове в mirror-tables.txt)
- 09.12 · нова таблица pallet_pickups — id uuid NOT NULL default gen_random_uuid(), kind text NOT NULL, destination text NOT NULL, pickup_date date NOT NULL, transport_note text NULL, status text NOT NULL default 'reserved', note text NULL, notify_error text NULL, notified_at timestamptz NULL, created_by text NULL, created_at timestamptz NOT NULL default now(), updated_by text NULL, updated_at timestamptz NOT NULL default now()
- 09.12 · pallet_pickups.kind — стойности 'supplier', 'warehouse'; pallet_pickups.status — стойности 'reserved', 'done', 'cancelled'
- 09.12 · нова таблица pallet_pickup_lines — id uuid NOT NULL default gen_random_uuid(), pickup_id uuid NOT NULL (→ pallet_pickups.id), store_name text NOT NULL, euro_pallets integer NOT NULL default 0, small_pallets integer NOT NULL default 0, nonstandard_pallets integer NOT NULL default 0, grate_pallets integer NOT NULL default 0, bilka_pallets integer NOT NULL default 0, handed_over boolean NOT NULL default false, handed_by text NULL, handed_at timestamptz NULL

(grafik-egn-schema.sql — миграция grafik_staff_egn, версия 20261209065035, приложена 09.12.2026, т.5 ЕГН; таблицата НЕ се огледава — решение на Тенчо 07.12, няма grant за mirror_reader; редът е само за записа)
- 09.12 · нова таблица grafik_staff_egn — staff_id uuid NOT NULL (→ grafik_staff.id), enc text NOT NULL (само шифър), key_ver smallint NOT NULL default 1, updated_at timestamptz NOT NULL default now(), updated_by text NULL

(portal-version-data.sql — данни, миграция portal_version_data, версия 20261208203127, приложена 08.12.2026; стойността се сменя при всеки push на портала)
- 08.12 · app_settings — промяна само в данни (нов ред portal_version), без промяна за огледалото

## Потвърдено 09.12.2026

Живко, имейл 09.12, 09:21: online_turnover е в огледалото (476 реда), таблиците са 94; графикът (grafik_*) не е в огледалото — редовете за него са само за записа.

(online-oborot-schema.sql — миграция online_turnover, версия 20261203213710, приложена 03.12.2026; огледалото чете с mirror_reader — grant select + политика в същата миграция, ред в mirror-tables.txt)
- 03.12 · нова таблица online_turnover — id uuid NOT NULL default gen_random_uuid(), date date NOT NULL, currency text NOT NULL default 'EUR' ('EUR' | 'BGN'), turnover numeric(14,2) NULL, invoices integer NULL, ki_returns_cod integer NULL, refused_cod integer NULL, unconfirmed integer NULL, complaints integer NULL, note text NULL, created_by text NOT NULL, created_at timestamptz NOT NULL default now(), updated_by text NULL, updated_at timestamptz NULL; PK (id), уникално (date)

(grafik-positions-schema.sql — миграция grafik_positions, версия 20261203215401, приложена 03.12.2026, т.1 общ списък с длъжности; „Работен график“ не е в огледалото — редовете са само за записа)
- 03.12 · нова таблица grafik_positions — id uuid NOT NULL default gen_random_uuid(), name text NOT NULL, sort_order integer NOT NULL default 500, daily_group_id uuid NULL (→ grafik_positions.id), active boolean NOT NULL default true, created_at timestamptz NOT NULL default now(), created_by text NULL, updated_at timestamptz NOT NULL default now(), updated_by text NULL
- 03.12 · нова таблица grafik_position_store — position_id uuid NOT NULL (→ grafik_positions.id), store_name text NOT NULL, hidden boolean NOT NULL default false, updated_at timestamptz NOT NULL default now(), updated_by text NULL

(grafik-staff-official-schema.sql — миграция grafik_staff_official, версия 20261204063406, приложена 04.12.2026; т.2 официално на обект; „Работен график“ не е в огледалото — редът е само за записа)
- 04.12 · grafik_staff.official_store — text, NULL, без default (NULL = официално в същия обект)

## Потвърдено 05.12.2026

Живко, имейл 05.12, 19:30: users.co_fulfiller добавена (7 със стойност), kasa_storno 4-те колони се синхронизират (143 с reason_kind), пълен цикъл 89 + 4 празни, 93 таблици; grafik_* не са в огледалото; kasa-docs — скриптът взема пълния път, новият s/<id>/… не му пречи.

(users-co-fulfiller-schema.sql — миграция users_co_fulfiller, версия 20261202125526, приложена 02.12.2026; grant select (co_fulfiller) и за mirror_reader)
- 02.12 · users.co_fulfiller — boolean, NULL, без default (NULL/true = изпълнител на заявките към ЦО, false = не — Отдел внос)

(kasa-storno-reason-kind-schema.sql — миграция kasa_storno_reason_kind, версия 20261203051934, приложена 03.12.2026; колоните са празни до 3б-1б)
- 03.12 · kasa_storno.reason_kind — text, NULL, без default
- 03.12 · kasa_storno.client_order_id — uuid, NULL, без default
- 03.12 · kasa_storno.client_order_num — text, NULL, без default
- 03.12 · kasa_storno.complaint_no — text, NULL, без default

(grafik-sectors-common-schema.sql — миграция grafik_sectors_common, версия 20261203070733, приложена 03.12.2026, т.7 общ списък със сектори; „Работен график“ не е в огледалото — редовете са само за записа)
- 03.12 · grafik_sectors.store_name — става NULL (NULL — общ сектор за веригата)
- 03.12 · grafik_sectors.merged_into — uuid, NULL, без default (→ grafik_sectors.id; слят в общия сектор)
- 03.12 · нова таблица grafik_sector_store — sector_id uuid NOT NULL (→ grafik_sectors.id), store_name text NOT NULL, hidden boolean NOT NULL default false, track_coverage boolean NULL, updated_at timestamptz NOT NULL default now(), updated_by text NULL; PK (sector_id, store_name)
- 03.12 · нова таблица grafik_sector_merge — staff_id uuid NOT NULL (→ grafik_staff.id), old_sector_id uuid NOT NULL (→ grafik_sectors.id), new_sector_id uuid NOT NULL (→ grafik_sectors.id), merged_at timestamptz NOT NULL default now(); PK (staff_id, old_sector_id)

+ отделно: нов път в kasa-docs (s/<id на обекта>/…) и лимит JPG/PNG/PDF 15 MB

## Потвърдено 03.12.2026

Живко, имейл 03.12: приложено и проверено в огледалото — outbound_doc (54/1508 попълнени), stores.unit_prefix (19/23), revaluation_units.unit_no новите стойности (19 реда), app_settings 2 нови реда (25 общо), stock_differences send_back / sent_back / pallet_inbound; пълен цикъл 89 успешни + 4 празни, 93 таблици.

(razliki-vrashtane-kam-sklad-schema.sql — миграция razliki_vrashtane_kam_sklad, версия 20261202140149, приложена 02.12.2026; само CHECK и функция, без нова колона)
- 02.12 · stock_differences.warehouse_response — нова стойност 'send_back'; stock_differences.store_response — нова стойност 'sent_back'

(grafik-staff-pair-schema.sql — миграция grafik_staff_pair, версия 20261202104556, приложена 02.12.2026, т.5 човек с 2 договора; „Работен график“ не е в огледалото — редовете са само за записа)
- 02.12 · grafik_staff.pair_id — uuid, NULL, без default (общ за двата реда на човек с 2 договора)
- 02.12 · grafik_staff.pair_part — smallint, NULL, без default (1 — сутрешният договор, 2 — следобедният)

(grafik-store-hours-schema.sql — миграция grafik_store_hours, версия 20261202095606, приложена 02.12.2026, т.6; „Работен график“ не е в огледалото — редът е само за записа)
- 02.12 · grafik_staff.not_in_store_hours — boolean, NOT NULL, default false (не влиза в човекочасовете на обекта)

(grafik-letters-store-schema.sql — миграция grafik_letters_store, версия 20261202090336, приложена 02.12.2026, т.4 „Смени и букви“; „Работен график“ не е в огледалото — редовете са само за записа)
- 02.12 · grafik_letter_map.store_name — text, NULL, без default (NULL — за всички магазини; име — само за магазина)
- 02.12 · grafik_letter_map.internal_hours — numeric, NULL, без default (вътрешни часове на буквата)
- 02.12 · grafik_letter_map.internal_start — time, NULL, без default
- 02.12 · grafik_letter_map.internal_end — time, NULL, без default
- 02.12 · grafik_letter_map.flex — boolean, NULL, без default (изравняването мести ли кода)
- 02.12 · grafik_letter_map.in_hint — boolean, NULL, без default (влиза ли в подсказката 💡)
- 02.12 · grafik_letter_map.updated_at — timestamptz, NULL, без default
- 02.12 · grafik_letter_map.updated_by — text, NULL, без default

(grafik-maternity-schema.sql — миграция grafik_maternity, версия 20261202080658, приложена 02.12.2026, т.3 майчинство; „Работен график“ не е в огледалото — редовете са само за записа)
- 02.12 · grafik_staff.maternity_from — date, NULL, без default (майчинство от, вкл.)
- 02.12 · grafik_staff.maternity_to — date, NULL, без default (майчинство до, вкл.; NULL при попълнено „от“ — без известен край)

(grafik-daily-schema.sql — миграция grafik_daily, версия 20261128073108, приложена 28.11.2026, пакет 2А „✅ Днес“; „Работен график“ не е в огледалото — редовете са само за записа)
- 28.11 · grafik_changes.source — text, NOT NULL, default 'manual' (стойности 'manual' / 'daily' — „✎ Промени“ / „✅ Днес“)
(razliki-id-nomer-schema.sql — миграция razliki_id_nomer, версия 20261128152633, приложена 28.11.2026)
- 28.11 · differences_reports.outbound_doc — text, NULL
- 28.11 · нова таблица grafik_daily — id uuid NOT NULL (PK), store_name text NOT NULL, month_id uuid NOT NULL (→ grafik_months.id), day date NOT NULL, marked_by text NOT NULL, marked_by_name text NULL, marked_at timestamptz NOT NULL default now(), late boolean NOT NULL default false, updated_by text NULL, updated_by_name text NULL, updated_at timestamptz NULL, corrected_by text NULL, corrected_by_name text NULL, corrected_at timestamptz NULL, correct_reason text NULL
- 28.11 · нова таблица grafik_daily_marks — id uuid NOT NULL (PK), daily_id uuid NOT NULL (→ grafik_daily.id), staff_id uuid NOT NULL (→ grafik_staff.id), planned_letter text NULL, state text NOT NULL (present / absent / unknown / other_shift / trip / extra / off), actual text NULL, trip_store text NULL, note text NULL, change_id uuid NULL (→ grafik_changes.id), marked_by text NULL, marked_at timestamptz NOT NULL default now()

(grafik-changes-trip-schema.sql — миграция grafik_changes_trip, версия 20261127121336, приложена 27.11.2026; „Работен график“ не е в огледалото — редовете са само за записа)
- 27.11 · grafik_changes.trip_store — text, NULL, без default (обектът, където е командирован човекът; задължителен точно при actual = 'К')
- 27.11 · grafik_changes.actual — нова стойност 'К'

(grafik-zashtita-schema.sql — миграция grafik_zashtita, версия 20261127095555; grafik-access-roles-schema.sql — миграция grafik_access_roles, версия 20261127112531; и двете приложени 27.11.2026; „Работен график“ не е в огледалото — редовете са само за записа)
- 27.11 · grafik_access.can_reset_pin — boolean, NOT NULL, default false
- 27.11 · grafik_access.list — нови стойности 'view' и 'edit' (стойността 'beta' изчезва — става 'edit')
- 27.11 · нова таблица grafik_pin — user_id uuid NOT NULL (PK, → users.id), pin_hash text NOT NULL, fails int NOT NULL default 0, locked_until timestamptz NULL, blocked boolean NOT NULL default false, set_at timestamptz NOT NULL default now(), last_ok_at timestamptz NULL, last_try_at timestamptz NULL
- 27.11 · нова таблица grafik_audit — id bigint NOT NULL (identity, PK), at timestamptz NOT NULL default now(), event text NOT NULL, user_email text NULL, user_role text NULL, grafik_kind text NULL, store_name text NULL, month text NULL, success boolean NOT NULL default true, details jsonb NULL, dedup_key text NULL

(в базата от миграцията revaluation_unit_prefix, revaluation-unit-prefix-schema.sql — версия 20261127084126, приложена 27.11.2026)
- 27.11 · stores.unit_prefix — text, NULL, без default (две латински букви, напр. GB; mirror_reader има select на колоната — добави я в COLS за stores)

(от миграцията revaluation_unit_prefix_data — версия 20261127084628, приложена 27.11.2026)
- 27.11 · revaluation_units.unit_no — сменя вида си: 'GB7' вместо 'Габрово-П0007' (заварените 16 реда са преименувани; типът е същият). Новите номера идват в новия вид още от 20261127084126.

(тригер razliki_return_sync, razliki-return-sync-schema.sql — версия 20261126213741, приложена 26.11.2026; данни razliki-return-sync-data.sql — версия 20261126214233, приложена 26.11.2026)
- 26.11 · stock_returns / stock_differences — само тригер и промяна в данни, без промяна за огледалото

(права, без промяна на схемата: kasa-etap2-schema.sql; миграция kasa_etap2_revoke_reads — версия 20261126211702, приложена 26.11.2026)
- 26.11 · касовите таблици и kasa-docs вече не се четат с публичния ключ — само с mirror_reader; моля пусни повторната проба

(в базата от миграцията razliki_pallet_suppliers, razliki-pallet-suppliers-data.sql, версия 20261126103558, приложена 26.11.2026)
- 26.11 · stock_differences.difference_category — нова стойност 'pallet_inbound'; app_settings — нов ред с ключ 'diff_pallet_suppliers'. Промяна само в данни, без промяна за огледалото

(промяна само в данни, checklist-email-extra-schema.sql; миграция checklist_email_extra — версия 20261126094441, приложена 26.11.2026)
- 26.11 · app_settings — промяна само в данни (нов ред checklist_email_extra), без промяна за огледалото

(в базата от миграцията revaluation_valid_from, revaluation-valid-from-schema.sql, версия 20261126062108, приложена 26.11.2026)
- 26.11 · revaluation_submissions.prices_valid_from — date, NULL, без default

## Изпратено 02.12.2026

Редовете за Работния график (grafik_*) не са в писмото — графикът не е в огледалото; остават само за записа. Касата и mirror_reader — потвърдено от Живко на 27.11 (93 таблици, 0 грешки).

(в базата от миграцията mirror_reader, mirror-reader-schema.sql, версия 20261125122939, приложена 25.11.2026)
- 25.11 · роля mirror_reader само за четене (седемте касови таблици, storage_files_index, файловете в kasa-docs) — ключ се дава лично; таблиците остават отворени за anon до твоето потвърждение

(в базата от миграцията razliki_dovarshvane_columns, razliki-dovarshvane-schema.sql, версия 20261125122242, приложена 25.11.2026)
- 25.11 · stock_differences.zstr_number — text, NULL, без default
- 25.11 · stock_differences.to_co_at — timestamptz, NULL, без default
- 25.11 · stock_differences.to_co_by — text, NULL, без default
- 25.11 · stock_differences.to_co_comment — text, NULL, без default

(в базата от миграцията storage_files_index_readonly, storage-files-index-readonly-schema.sql, версия 20261124125709, приложена 24.11.2026)
- 24.11 · storage_files_index — без промяна за огледалото, остава само за четене

(в базата от миграцията revaluation_units, revaluation-units-schema.sql, версия 20261123201403, приложена 23.11.2026)
- 23.11 · нова таблица revaluation_units — id uuid NOT NULL, default gen_random_uuid() (PK) · item_id uuid NOT NULL (→ revaluation_items.id) · submission_id uuid NOT NULL (→ revaluation_submissions.id) · store_name text NOT NULL · unit_no text NOT NULL, уникален · created_at timestamptz NOT NULL, default now()
- 23.11 · нова таблица revaluation_unit_counters — store_name text NOT NULL (PK) · last_num integer NOT NULL, default 0
- 23.11 · revaluation_items.photos — text[], NULL, без default

(промяна само в данни, weekly-checklist-label-razliki-schema.sql; миграция weekly_checklist_label_razliki — версия 20261124100125, приложена 24.11.2026)
- 23.11 · weekly_checklist_metrics — промяна само в данни (label на razliki_dostavka → „Разлики логистични складове"), без промяна за огледалото

(промяна само в данни, weekly-checklist-stoka-vrashtane-task-schema.sql; миграция weekly_checklist_stoka_vrashtane_task — версия 20261124151504, приложена 24.11.2026)
- 24.11 · weekly_checklist_metrics — промяна само в данни (stoka_vrashtane: source → recurring:e9d418af…, portal_mode → 'any'), без промяна за огледалото

(изтриване на данни, без схемна промяна — огледалото прави UPSERT и не трие)
- 23.11 · kasa_reports — РЪЧНО ИЗТРИВАНЕ на ред id e6cc5cfd-f9d0-47bc-a1c5-7d0b3e41bb8a (дублиран отчет Шумен 20.11.2026, каса 2; изтрит в основната база на 23.11.2026, остава eebfd0b1-f6fd-44b1-855a-caea59fb0cdf)

(в базата от миграцията grafik_sector_coverage, grafik-sector-coverage-schema.sql, версия 20261124081201, приложена 24.11.2026; таблицата е без anon — виж бележката при grafik_schema)
- 24.11 · grafik_sectors.track_coverage — boolean, NOT NULL, default true

(в базата от миграцията grafik_approve, grafik-approve-schema.sql, версия 20261124103940, приложена 24.11.2026; таблицата е без anon — виж бележката при grafik_schema)
- 24.11 · grafik_months.status — нова стойност на статус 'approved' (одобрен от ТРЗ)
- 24.11 · grafik_months.approved_at — timestamptz, NULL, без default
- 24.11 · grafik_months.approved_by — text, NULL, без default
- 24.11 · grafik_months.approved_by_name — text, NULL, без default
- 24.11 · grafik_months.return_comment — text, NULL, без default
- 24.11 · grafik_months.returned_at — timestamptz, NULL, без default
- 24.11 · grafik_months.returned_by_name — text, NULL, без default

(в базата от миграцията warranty_templates_sectors, warranty-templates-sectors-schema.sql, версия 20261125182251, приложена 25.11.2026)
- 25.11 · warranty_templates.sectors — text[], NULL, без default

## Потвърдено 27.11.2026

(права, без промяна на схемата: notify-tables-lock-schema.sql; миграция notify_tables_lock — версия 20261128085642, приложена 28.11.2026)
- 27.11 · report_recipients, notification_topics, notification_matrix, notification_overrides, notification_schedules — четат се само с mirror_reader (anon и authenticated нямат права, RLS включен). Живко потвърди 27.11: огледалото тегли 93-те таблици, вкл. тези пет, само с ключа на mirror_reader; в edge_logs — mirror_reader от 27.11 11:06 UTC, нула anon

(права, без промяна на схемата: mirror-reader-all-schema.sql; миграция mirror_reader_all — версия 20261126222936, приложена 27.11.2026)
- 27.11 · mirror_reader чете всичките 93 таблици от tables-93.txt (users и stores — само изброените колони) — смени скрипта да чете всичко с нейния ключ; users и stores с изричен select на колоните (с select=* ключът получава отказ — няма права за password_hash, history_pin_hash, stores.pass; колоните са в COLS на tools/mirror-key/make-mirror-key.js)

## Изпратено 26.11.2026

(в базата от миграцията mirror_reader_audit_log, mirror-reader-audit-log-schema.sql, версия 20261126062013, приложена 26.11.2026)
- 26.11 · mirror_reader чете и audit_log — същият ключ; service_role може да се махне от сървъра на огледалото

## Потвърдено 23.11.2026

(в базата от миграцията checklist_transit_deadline, weekly-checklist-transit-deadline-schema.sql, версия 20261123123732, приложена 23.11.2026; data миграцията checklist_transit_history_data — версия 20261123132452, приложена 23.11.2026: 108 клетки stoka_na_pat в седмици 40, 42–45, 47 → NULL)
- 23.11 · нова таблица weekly_checklist_snapshots — year int NOT NULL · week_number int NOT NULL · metric_key text NOT NULL (PK: year, week_number, metric_key) · taken_at timestamptz NOT NULL, default now() · taken_by text NULL (стойности 'cron' / 'freeze-late')
- 23.11 · weekly_checklist.portal_value за metric_key 'stoka_na_pat' — нови стойности 'da' / 'ne' вместо „N/M"; в седмиците без 10-то число — NULL (колоната не се мени, само съдържанието)

(в базата от миграцията bulletin_problem_articles, bulletin-problem-articles-schema.sql, версия 20261123130220, приложена 23.11.2026)
- 23.11 · problem_articles.bulletin_on — boolean, NOT NULL, default false
- 23.11 · problem_articles.bulletin_stores — jsonb, NULL, без default
- 23.11 · problem_articles.photo_required — boolean, NOT NULL, default false
- 23.11 · нова таблица problem_article_done — id uuid PK, article_id uuid NOT NULL, store_name text NOT NULL, done_by text NULL, done_at timestamptz NOT NULL default now(), photos jsonb NOT NULL default '[]'; уникалност article_id + store_name
(Живко, 23.11: потвърдени — преместени на 25.11 от сесия preocenka-etap3-etiketi)

(в базата от миграцията reads_as_code, reads-as-code-schema.sql, версия 20261123113626, приложена 23.11.2026)
- 23.11 · stock_differences.reads_as_code — text, NULL, без default
(Живко, 23.11: колоната е в огледалото, синхронът мина (2680 реда), пълният синхрон в 14:00 — чист)

## Потвърдено 20.11.2026

(информативно, не схема — миграцията loading_list_delete_draft, loading-list-delete-draft-schema.sql, версия 20261118095818, приложена 18.11.2026)
- 18.11 · loading_lists, loading_list_items — нова колона НЯМА. От тази дата черновите (status 'draft') на товарни листи могат да се трият от портала („🗑 Изтрий черновата"): редове от loading_lists и loading_list_items (+ loading_list_products, loading_list_photos по каскада) изчезват от базата. Огледалото ги пази — ако синхронизацията трие изчезналите редове, черновата изчезва и там; ако не — остава като сирак със status 'draft'.
(Живко, имейл 20.11: синхронът трие изчезналите редове в loading_lists, loading_list_items, loading_list_products и loading_list_photos — изтрита чернова изчезва и от огледалото при следващия часов синхрон; проверени сираци в трите таблици — 0.)

(Живко, имейл 20.11: таблицата е в огледалото с всички колони и default-и, photos jsonb; първият синхрон — 23 реда (active / seed); без NOT NULL и CHECK по политиката на огледалото; индекси по material_code, status, source_line_id; синхрон на всеки час от 23:00.)

(в базата от миграцията problem_articles, problem-articles-schema.sql, версия 20261119102207, приложена 19.11.2026; началните 23 реда — миграцията problem_articles_seed, версия 20261119102729)
- 19.11 · нова таблица problem_articles — id uuid NOT NULL (PK), default gen_random_uuid() · material_code text NOT NULL · material_name text NULL · reads_as_code text NULL · reads_as_name text NULL · store_action text NOT NULL, default 'за преналепяне' · note text NULL · photos jsonb NOT NULL, default '[]' · valid_from date NOT NULL, default current_date · status text NOT NULL, default 'active' (стойности 'active' / 'closed') · source text NOT NULL, default 'office' (стойности 'seed' / 'office' / 'diff') · source_line_id uuid NULL · created_by text NULL · created_at timestamptz NULL, default now() · updated_by text NULL · updated_at timestamptz NULL · closed_by text NULL · closed_at timestamptz NULL

## Потвърдено 19.11.2026

(в базата от миграцията loading_client_order_link, loading-client-order-link-schema.sql, версия 20261117125425, приложена 17.11.2026)
- 17.11 · loading_list_items.client_order_id — uuid, NULL, без default
(Живко, 19.11 17:19: колоната е добавена и проверена, с обикновен индекс; 0 попълнени реда — сверено с базата на 19.11: и там 0)

(данни, не схема — миграцията transferi_zachistvane_20261116, transferi-zachistvane-2026-11-16.sql, версия 20261116105503, приложена 16.11.2026)
- 16.11 · transfers, transfer_cargo, transfer_cargo_events — ВСИЧКИ редове изтрити (старт на чисто от 17.11; 144 / 482 / 794 реда). Огледалото трябва да изтрие своите стари редове в тези три таблици; схемата им не е пипана. Таблиците transfers_archive_20261116, transfer_cargo_archive_20261116, transfer_cargo_events_archive_20261116 НЕ се огледалят (без права за anon). transfer_counters не е пипан — номерата продължават.
(Живко, 19.11: старите редове са изтрити при него на 16.11; към 17:17 — 27 / 82 / 76 реда, сверено с базата: същите)

## Потвърдено 18.11.2026

(в базата от миграцията loading_wrong_store, loading-wrong-store-schema.sql, версия 20261117083038, приложена 17.11.2026)
- 17.11 · loading_list_items.wrong_store — text, NULL, без default
- 17.11 · loading_list_items.wrong_store_by — text, NULL, без default
- 17.11 · loading_list_items.wrong_store_at — timestamptz, NULL, без default
- 17.11 · loading_list_items.wrong_store_note — text, NULL, без default
- 17.11 · loading_list_items.wrong_store_done_by — text, NULL, без default
- 17.11 · loading_list_items.wrong_store_done_at — timestamptz, NULL, без default
- 17.11 · loading_list_items.wrong_store_done_note — text, NULL, без default

(в базата от миграцията differences_reports_no_inbound, differences-no-inbound-schema.sql, версия 20261117095851, приложена 17.11.2026)
- 17.11 · differences_reports.no_inbound — boolean, NOT NULL, default false

(в базата от миграцията revaluation_approve, revaluation-approve-schema.sql, версия 20261114203015, приложена 14.11.2026)
- 13.11 · revaluation_submissions.approved_at — timestamptz, NULL, без default
- 13.11 · revaluation_submissions.approved_by — text, NULL, без default
- 13.11 · revaluation_submissions.return_note — text, NULL, без default
- 13.11 · revaluation_submissions.returned_at — timestamptz, NULL, без default
- 13.11 · revaluation_submissions.returned_by — text, NULL, без default
- 13.11 · revaluation_submissions.status — нова стойност на статус 'approved'

(в базата от миграцията minusi_co_comment, minusi-co-comment-schema.sql, версия 20261109102704, приложена 09.11.2026)
- 09.11 · minus_movements.co_comment — text, NULL, без default (коментар на офиса)
(потвърдено от Живко с писмо на 18.11: синхронът без грешки — loading_list_items 3051 реда, differences_reports 1229 реда (no_inbound false); revaluation_submissions и minus_movements.co_comment — при него от 15.11)

## Потвърдено 09.11.2026

(в базата от миграцията sap_prices_vkp2, sap-prices-vkp2-schema.sql, версия 20261108150623, приложена 08.11.2026; функцията catalog_set_sale_prices — не за огледалото)
- 08.11 · product_catalog.sale_price — numeric, NULL, без default
- 08.11 · product_catalog.sale_price_unit — text, NULL, без default
- 08.11 · product_catalog.sale_price_valid_from — date, NULL, без default
- 08.11 · product_catalog.sale_price_uploaded_at — timestamptz, NULL, без default

(в базата от миграцията grafik_changes, grafik-changes-schema.sql, версия 20261105103650, приложена 05.11.2026; таблицата е без anon — виж бележката при grafik_schema)
- 05.11 · нова таблица grafik_changes — id uuid, month_id uuid NOT NULL, staff_id uuid NOT NULL, day int NOT NULL, planned_letter text, planned_code text, actual text NOT NULL, reason text NOT NULL, created_at timestamptz NOT NULL default now(), created_by text, updated_at timestamptz NOT NULL default now(), updated_by text, trz_done boolean NOT NULL default false, trz_done_at timestamptz, trz_done_by text

(в базата от миграцията transit-status-split-schema.sql, версия 20261104114441, приложена 04.11.2026. Данните — transit-status-split-data.sql — минават сами с UPSERT)
- 04.11 · goods_transit.sender_status — text, NULL, без default ('sent' / NULL — статусът на изпращача)
- 04.11 · goods_transit.sender_status_at — timestamptz, NULL, без default
- 04.11 · goods_transit.sender_status_by — text, NULL, без default
- 04.11 · goods_transit.recon_at — timestamptz, NULL, без default („Чака засечка“)
- 04.11 · goods_transit.recon_by — text, NULL, без default
- 04.11 · goods_transit.recon_side — text, NULL, без default ('sender' / 'receiver')
- 04.11 · goods_transit.status — стойността 'sent' отпада (след data-миграцията); остават 'pending' / 'received' / 'rejected'

(в базата от миграциите grafik_access, grafik-access-schema.sql, версия 20261104210513, и grafik_access_drop_settings, версия 20261104214147, приложени 04.11.2026; таблицата е без anon — виж бележката при grafik_schema)
- 04.11 · нова таблица grafik_access — id uuid, list text NOT NULL ('beta' / 'trz'), email text NOT NULL, note text, created_at timestamptz NOT NULL default now(), created_by text
- 04.11 · app_settings — ключовете grafik_beta_users и grafik_trz_users отпадат (редовете са изтрити; списъците са в grafik_access)

(в базата от миграцията grafik_shift_times, grafik-shift-times-schema.sql, версия 20261104073847, приложена 04.11.2026; таблиците grafik_* са без anon)
- 04.11 · grafik_vtr_codes.start_time — time, NULL, без default
- 04.11 · grafik_vtr_codes.end_time — time, NULL, без default

(в базата от миграцията grafik_sectors, grafik-sectors-schema.sql, версия 20261103135820, приложена 03.11.2026; таблиците grafik_* са без anon — виж бележката при grafik_schema)
- 03.11 · нова таблица grafik_sectors — id uuid, store_name text NOT NULL, name text NOT NULL, sort_order int NOT NULL default 0, active boolean NOT NULL default true, created_at timestamptz NOT NULL default now(), created_by text
- 03.11 · grafik_staff.sector_id — uuid, NULL, без default
- 03.11 · grafik_vtr_seasons.labels — jsonb, NULL, без default

(в базата от миграцията grafik_letters_contract, grafik-letters-contract-schema.sql, версия 20261102095558, приложена 02.11.2026; таблицата е без anon — виж бележката при grafik_schema)
- 02.11 · grafik_letter_map.hours_per_day — numeric(3,1), NULL, без default

(в базата от миграцията transit_vd_import, transit-vd-schema.sql, версия 20261103122006, приложена 03.11.2026)
- 03.11 · goods_transit.inbound_delivery — text, NULL, без default (ВД)
- 03.11 · goods_transit.outbound_delivery — text, NULL, без default (ИД, без водещите нули)
- 03.11 · goods_transit.delivery_position — text, NULL, без default (позиция в доставката)
- 03.11 · goods_transit.delivery_qty — numeric, NULL, без default
- 03.11 · goods_transit.archived_at — timestamptz, NULL, без default
- 03.11 · goods_transit.imported_at — timestamptz, NOT NULL, default now() (кога импортът последно е видял реда)
- 03.11 · goods_transit — уникалност (inbound_delivery, delivery_position); NULL-ите не се сблъскват (ръчните редове са без ВД). Нужна е за UPSERT-а на импорта.
(потвърдено от Живко на 09.11.2026: product_catalog sale_*, goods_transit, grafik_*)

## Изпратено 02.11.2026

Живко моли (02.11) промените, близки по време, да се събират в един имейл; спешните — веднага.

(в базата от миграцията loading_items_nested_codes, loading-stoka-v-stoka-schema.sql, версия 20261101220220, приложена 02.11.2026)
- 01.11 · loading_list_items.nested_codes — text, NULL, без default

(в базата от миграцията users_drop_password, users-drop-password-schema.sql, версия 20261101213607, приложена 01.11.2026)
- 01.11 · users.password — text, колоната е ПРЕМАХНАТА (огледалото никога не е имало стойности: anon няма select върху нея)

(в базата от миграцията grafik_schema, grafik-schema.sql, версия 20261101205213, приложена 01.11.2026)
(ВНИМАНИЕ: таблиците grafik_* са БЕЗ права за anon — огледалото НЕ МОЖЕ да ги тегли с anon ключа. Прието за етап 1 (beta), решение 01.11.2026; преди пускане за всички — решение за бекъп. Редовете са за схемата.)
- 01.11 · нова таблица grafik_vtr — id uuid, name text NOT NULL, note text, created_at timestamptz NOT NULL default now()
- 01.11 · нова таблица grafik_vtr_codes — id uuid, vtr_id uuid NOT NULL, code text NOT NULL, hours numeric(4,1), kind text NOT NULL default 'work', seasons text[], legend text, sort_order int NOT NULL default 0, valid_from date, valid_to date
- 01.11 · нова таблица grafik_vtr_seasons — id uuid, vtr_id uuid NOT NULL, months jsonb NOT NULL, valid_from date, valid_to date
- 01.11 · нова таблица grafik_letter_map — id uuid, vtr_id uuid NOT NULL, letter text NOT NULL, day_kind text NOT NULL, code text NOT NULL, valid_from date, valid_to date
- 01.11 · нова таблица grafik_company_terms — id uuid, company_id uuid NOT NULL, vtr_id uuid NOT NULL, approver text NOT NULL, valid_from date, valid_to date
- 01.11 · нова таблица grafik_store_company — id uuid, store_name text NOT NULL, company_id uuid NOT NULL, blank_name text NOT NULL, address text, valid_from date, valid_to date
- 01.11 · нова таблица grafik_extra_days — id uuid, day date NOT NULL, store_name text, note text, created_by text, created_at timestamptz NOT NULL default now()
- 01.11 · нова таблица grafik_staff — id uuid, store_name text NOT NULL, short_name text NOT NULL, full_name text NOT NULL, contract_title text, position text, sector text, hours_per_day numeric(3,1) NOT NULL default 8, hired_on date, left_on date, sort_order int NOT NULL default 0, note text, prev_staff_id uuid, created_at timestamptz NOT NULL default now(), created_by text, updated_at timestamptz NOT NULL default now(), updated_by text
- 01.11 · нова таблица grafik_months — id uuid, store_name text NOT NULL, month date NOT NULL, status text NOT NULL default 'draft', submitted_at timestamptz, submitted_by text, submitted_by_name text, snapshot jsonb, created_at timestamptz NOT NULL default now(), updated_at timestamptz NOT NULL default now()
- 01.11 · grafik_months.status — нови стойности на статус 'draft', 'submitted'
- 01.11 · нова таблица grafik_rows — id uuid, month_id uuid NOT NULL, staff_id uuid NOT NULL, letters text[] NOT NULL default '{}', locked jsonb NOT NULL default '{}', sort_order int NOT NULL default 0, updated_at timestamptz NOT NULL default now(), updated_by text
- 01.11 · companies — 2 реда (ТЦД 3, Темакс Юг); stores.company_id попълнено за Кърджали, Шумен, Раднево (колоните съществуват отпреди)
- 01.11 · app_settings — нови ключове grafik_beta_users, grafik_trz_users (списъци имейли)

(в базата от миграцията revaluation_codes_store, revaluation-codes-store-schema.sql, версия 20261030123801, приложена 30.10.2026)
- 30.10 · revaluation_codes.store_name — text, NULL, без default (11-те заварени реда → 'Кърджали')

(в базата от миграцията minusi_multi_report, версия 20261028104053, приложена 28.10.2026)
- 28.10 · report_recipients.minus_multi — boolean, NOT NULL, default false
- 28.10 · app_settings — нов ключ minus_multi_count (праг „многократен минус"; начална стойност '3')
- 28.10 · app_settings — нов ключ minus_multi_days (прозорец в дни за „многократен минус"; начална стойност '30')

## Потвърдено 02.11.2026

(миграция bul_allow_postpone, bul-allow-postpone-schema.sql — в базата от миграцията bul_allow_postpone, версия 20261028093135, приложена 28.10.2026)
- 28.10 · recurring_tasks.allow_postpone — boolean, NOT NULL, default true
- 28.10 · recurring_tasks.allow_not_applicable — boolean, NOT NULL, default true

(в базата от миграцията bul_allow_postpone_oneoff, bul-allow-postpone-oneoff-schema.sql, версия 20261028124513, приложена 28.10.2026)
- 28.10 · bulletin_tasks.allow_postpone — boolean, NOT NULL, default true
- 28.10 · bulletin_tasks.allow_not_applicable — boolean, NOT NULL, default true
(потвърдено от Живко с писмо на 02.11: recurring_tasks 26 реда, bulletin_tasks 94 реда; огледалото 89 таблици, 0 грешки)

## Потвърдено 27.10.2026

(в базата от миграцията 20261026210000_weekly_checklist_freezes, версия 20261026210148, приложена 26.10.2026)
- 26.10 · нова таблица weekly_checklist_freezes — year int NOT NULL, week_number int NOT NULL, frozen_at timestamptz NOT NULL default now(), frozen_by text NULL; PK (year, week_number)

(в базата от миграцията 20261026120000_weekly_checklist_portal_mode, версия 20261026125017, приложена 26.10.2026)
- 26.10 · weekly_checklist_metrics.portal_mode — text, NULL, без default (стойности 'any' / 'count' / 'file_none')

(в базата от миграцията 20261024090000_storno_notes_notify, версия 20261024125100, приложена 24.10.2026)
- 24.10 · storno_notes.notify_error — text, NULL, без default
- 24.10 · storno_notes.notified_at — timestamptz, NULL, без default
- 24.10 · storno_note_replies.notify_error — text, NULL, без default
- 24.10 · storno_note_replies.notified_at — timestamptz, NULL, без default
(потвърдено от Живко с писмо на 27.10: огледалото 89 таблици, 0 грешки)

## Потвърдено 24.10.2026

- 21.10 · stock_differences.type — нова стойност 'storno' (text, без промяна в схемата)
- 22.10 · нова таблица picking_pallets (миграция 20261022133218_picking_pallets_schema) — id uuid PK default gen_random_uuid(), warehouse text NOT NULL, store_name text NOT NULL, kind text NOT NULL default 'pallet' (стойности 'pallet' / 'bulk' / 'carton'), no int NOT NULL, created_on date NOT NULL default current_date, status text NOT NULL default 'open' (стойности 'open' / 'closed'), note text NULL, created_by text NULL, created_at timestamptz NOT NULL default now(), closed_by text NULL, closed_at timestamptz NULL, shipment_id uuid NULL (връзка към picking_shipments идва с част Б), loaded_by text NULL, loaded_at timestamptz NULL, received_status text NULL (стойности 'received' / 'missing'), received_by text NULL, received_at timestamptz NULL, receive_note text NULL; уникалност (warehouse, store_name, kind, no, created_on)
- 22.10 · нова таблица picking_pallet_items (същата миграция) — id uuid PK default gen_random_uuid(), pallet_id uuid NOT NULL → picking_pallets (on delete cascade), line_id uuid NOT NULL → picking_lines (on delete cascade), qty numeric NOT NULL, qty_received numeric NULL, receive_comment text NULL, created_at timestamptz NOT NULL default now(); уникалност (pallet_id, line_id)

(в базата от миграцията 20261022133937_minusi_note_required, приложена 22.10.2026)
- 22.10 · minus_reasons.requires_note — boolean, NOT NULL, default false (true за „клиентска поръчка (номер/дата)")

- 23.10 · нова таблица weekly_checklist_responses (миграция 20261023120000_weekly_checklist_responses, в базата версия 20261023093627, приложена 23.10.2026) — id uuid PK default gen_random_uuid(), year int NOT NULL, week_number int NOT NULL, store_name text NOT NULL, metric_key text NOT NULL (→ weekly_checklist_metrics.key), text text NOT NULL, created_by text NULL, created_at timestamptz NULL default now(), updated_at timestamptz NOT NULL default now(); уникалност (year, week_number, store_name, metric_key) — за UPSERT
- 23.10 · нова таблица picking_shipments (миграция 20261023085447_picking_shipments_schema) — id uuid PK default gen_random_uuid(), warehouse text NOT NULL, store_name text NOT NULL, status text NOT NULL default 'loading' (стойности 'loading' / 'departed' / 'received' / 'partial'), vehicle text NULL, driver text NULL, note text NULL, created_by text NULL, created_at timestamptz NOT NULL default now(), departed_by text NULL, departed_at timestamptz NULL, received_by text NULL, received_at timestamptz NULL, notify_error text NULL, notified_at timestamptz NULL
- 23.10 · picking_pallets.shipment_id — колоната е пратена с реда от 22.10 (под „Потвърдено 24.10.2026“, заедно с останалите колони за част Б на picking_pallets и picking_pallet_items); от тази миграция сочи → picking_shipments (on delete set null), нова колона няма

(в базата от миграцията 20261023094357_storno_notes, приложена 23.10.2026)
- 23.10 · нова таблица storno_notes — id uuid PK default gen_random_uuid(), store_name text NOT NULL, supplier text NULL, document_number text NULL, body text NOT NULL, files jsonb NOT NULL default '[]', status text NOT NULL default 'open' (стойности 'open' / 'storno' / 'closed'), report_id uuid NULL → differences_reports(id) (on delete set null), created_by text NULL, created_at timestamptz NOT NULL default now(), closed_by text NULL, closed_at timestamptz NULL
- 23.10 · нова таблица storno_note_replies — id uuid PK default gen_random_uuid(), note_id uuid NOT NULL → storno_notes(id) (on delete cascade), body text NOT NULL, files jsonb NOT NULL default '[]', side text NOT NULL (стойности 'store' / 'accounting' / 'co'), created_by text NULL, created_at timestamptz NOT NULL default now()
(потвърдено от Живко на 24.10: в огледалото, първото пълно изпълнение без грешки; таблиците стават 88; броят на редовете в 8-те засегнати места съвпада с базата — сверено от чата на 24.10; уникалностите не са копирани като ограничения, огледалото синхронизира по id и има обикновени индекси по същите колони)

## Потвърдено 23.10.2026

(в базата от миграцията 20261022130434_minusi_repeat, приложена 22.10.2026)
- 22.10 · minus_movements.action — text, NULL, без default
- 22.10 · app_settings — нов ключ minus_repeat_days (брой дни за повторение на минус; начална стойност '10')
(потвърдено от Живко на 23.10: в огледалото, първото пълно изпълнение без грешки; таблиците остават 82; синхронизирането е сменено от 30 на 60 минути (огледалото е най-много час назад))

## Потвърдено 22.10.2026

- 21.10 · нова таблица picking_batches (миграция 20261021090405_picking_schema) — id uuid PK default gen_random_uuid(), warehouse text NOT NULL, source text NOT NULL (стойности 'planned' / 'unplanned'), file_name text NULL, rows_total int NULL, rows_imported int NULL, rows_skipped int NULL, uploaded_by text NULL, uploaded_at timestamptz NOT NULL default now()
- 21.10 · нова таблица picking_lines (същата миграция) — id uuid PK default gen_random_uuid(), batch_id uuid NOT NULL → picking_batches (on delete cascade), warehouse text NOT NULL, store_name text NOT NULL, sap_code text NOT NULL, product_name text NULL, unit text NULL, qty_requested numeric NOT NULL, supply_group text NULL, sap_order text NULL, sap_item text NULL, line_no int NULL, status text NOT NULL default 'open' (стойности 'open' / 'picked' / 'skipped'), qty_picked numeric NULL, comment text NULL, done_by text NULL, done_at timestamptz NULL, created_at timestamptz NOT NULL default now(); уникалност (warehouse, sap_order, sap_item)
- 21.10 · app_settings — нов ключ picking_users (списък имейли, разделени със запетая)
(потвърдено от Живко с писмо на 22.10: 82 таблици, 0 грешки; уникалността по warehouse, sap_order, sap_item — обикновен индекс в огледалото)

## Потвърдено 21.10.2026

(в базата от миграциите 20261021050541_minusi_schema и 20261021050606_minusi_seed, приложени 21.10.2026)
- 20.10 · нова таблица minus_plants — plant text PK, store_name text NOT NULL, role text NOT NULL (стойности 'доставка' / 'продажби' / 'наличност')
- 20.10 · нова таблица minus_uploads — id uuid PK default gen_random_uuid(), uploaded_at timestamptz NOT NULL default now(), uploaded_by text NULL, file_name text NULL, rows_total int NULL, rows_new int NULL, date_from date NULL, date_to date NULL
- 20.10 · нова таблица minus_reasons — id serial PK, label text NOT NULL, excluded_from_revision boolean NOT NULL default false, active boolean NOT NULL default true, sort int NULL
- 20.10 · нова таблица minus_uom_thresholds — uom text PK, min_qty numeric NOT NULL
- 20.10 · нова таблица minus_movements — id uuid PK default gen_random_uuid(), upload_id uuid NULL → minus_uploads, plant text NOT NULL, store_name text NOT NULL, material text NOT NULL, material_desc text NULL, mvt_type text NOT NULL (стойности '955' / '956'), qty numeric NOT NULL, uom text NULL, mat_doc text NOT NULL, doc_item text NOT NULL, doc_year int NOT NULL, posting_date date NOT NULL, header_text text NULL, real_code text NULL, reason_id int NULL → minus_reasons, employee_name text NULL, note text NULL, filled_by text NULL, filled_at timestamptz NULL, created_at timestamptz NOT NULL default now(); уникалност (mat_doc, doc_item, doc_year) (в огледалото — обикновен индекс вместо UNIQUE; дубликатите се спират само в Supabase, ограничение minus_movements_doc_uq)
- 20.10 · app_settings — нов ключ minus_stores (списък имена на обекти, разделени със запетая; начална стойност 'Гоце Делчев')
(потвърдено от Живко с писмо на 21.10: 80 таблици, 0 грешки; minus_plants, minus_reasons, minus_uom_thresholds се презареждат цялостно на всеки цикъл)

## Потвърдено 19.10.2026

- 18.10 · transfers.departed_at — timestamptz, NULL, без default (кога е тръгнал бусът / камионът)
  (в базата от миграцията 20261018151927)
- 18.10 · transfers.departed_by — text, NULL, без default (кой е отбелязал „Тръгна")
  (в базата от миграцията 20261018151927)
- 18.10 · transfers.status — нова стойност на статус 'sent' („Изпратен"; досега 'planned' / 'partial' / 'done')
- 15.10 · transfer_cargo_events.unit — integer, NULL, без default (номер на единицата 1..qty; null = целият товар) (индекс transfer_cargo_events_unit_once — само в Supabase, не е в огледалото)
  (в базата от миграцията 20261015132314)

## Потвърдено 16.10.2026

- 15.10 · нова таблица revision_schedule — id uuid PK default gen_random_uuid(), starts_on date NOT NULL, ends_on date NOT NULL, kind text NOT NULL default 'groups' (стойности 'groups' / 'none' / 'movements'), note text NULL, groups jsonb NOT NULL default '[]', created_by text NULL, created_at timestamptz NOT NULL default now(), updated_by text NULL, updated_at timestamptz NULL; уникалност (starts_on)
  (в базата от миграцията 20261015075210; файл 20261015090000_revision_schedule)
- 15.10 · revaluation_items.co_qty — numeric(12,3), NULL, без default (прехвърлено количество, ЦО)
- 15.10 · revaluation_submissions.processed_at — timestamptz, NULL, без default
- 15.10 · revaluation_submissions.processed_by — text, NULL, без default
- 15.10 · revaluation_submissions.status — нова стойност на статус 'processed' (обработена от ЦО; досега 'draft' / 'submitted')
  (в базата от миграцията 20261015102839; файл 20261015140000_revaluation_co)
- 15.10 · нова таблица revaluation_codes — new_sap_code text PK, sap_code text NOT NULL, product_name text NULL, unit text NULL, std_price numeric(10,2) NULL, campaign_id uuid NULL → revaluation_campaigns (при изтриване на кампанията → NULL), created_in_sap_at timestamptz NOT NULL default now(), created_by text NULL
  (в базата от миграцията 20261015132455; файл 20261015180000_revaluation_codes)
  (потвърдено от Живко с писмо на 16.10 в 10:33: 75 таблици, 0 грешки)

## Потвърдено 15.10.2026

- 14.10 · transfers.plate_no — text, NULL, без default (регистрационен номер на камиона)
  (в базата от миграцията 20261014113103)
- 14.10 · transfers.mode — нова стойност на статус 'truck' (камион; досега 'bus' / 'courier')
  (потвърдено от Живко на 15.10: в огледалото)
- 11.10 · нова таблица revaluation_campaigns — id uuid PK, title text NOT NULL, kind text NOT NULL default 'mandatory' (стойности 'mandatory' / 'optional'), starts_on date NOT NULL, ends_on date NOT NULL, default_pct numeric(5,2) NULL, note text NULL, status text NOT NULL default 'open' (стойности 'open' / 'closed'), created_by text NULL, created_at timestamptz NOT NULL default now(), closed_at timestamptz NULL, closed_by text NULL
  (в базата от миграцията 20261011204320)
- 11.10 · нова таблица revaluation_submissions — id uuid PK, campaign_id uuid NOT NULL → revaluation_campaigns, store_name text NOT NULL, default_pct numeric(5,2) NULL, no_items boolean NOT NULL default false, store_note text NULL, status text NOT NULL default 'draft' (стойности 'draft' / 'submitted'), submitted_at timestamptz NULL, submitted_by text NULL, reopened_at timestamptz NULL, reopened_by text NULL, created_at timestamptz NOT NULL default now(); уникалност (campaign_id, store_name) (в огледалото — обикновен индекс вместо UNIQUE)
  (в базата от миграцията 20261011204320)
- 11.10 · нова таблица revaluation_items — id uuid PK, submission_id uuid NOT NULL → revaluation_submissions, campaign_id uuid NOT NULL → revaluation_campaigns, store_name text NOT NULL, sort_order integer NOT NULL default 0, sap_code text NOT NULL, product_name text NULL, unit text NULL, qty numeric(12,3) NOT NULL default 0, store_comment text NULL, std_price numeric(10,2) NULL, discount_pct numeric(5,2) NULL, proposed_price numeric(10,2) NULL, new_sap_code text NULL, sale_price numeric(10,2) NULL, co_comment text NULL, co_by text NULL, co_at timestamptz NULL, created_by text NULL, created_at timestamptz NOT NULL default now(), updated_at timestamptz NULL
  (в базата от миграцията 20261011204320)
- 13.10 · нова таблица supply_no_need — id uuid PK, template_id uuid NOT NULL → supply_templates, store_name text NOT NULL, week_start date NOT NULL, created_by text NULL, created_at timestamptz NOT NULL default now(); уникалност (template_id, store_name, week_start) (в огледалото — обикновен индекс вместо UNIQUE)
  (в базата от миграцията 20261013062446)

## Потвърдено 12.10.2026

- 11.10 · supply_entries.note — text, NULL, без default
  (в базата от миграцията 20261011144917)
- 11.10 · recurring_tasks.store_hints — jsonb, NULL, без default
  (жокер по обект под постоянната задача; recurring-task-store-hints-schema.sql)
- 11.10 · нова таблица supply_store_notes — id uuid PK, template_id uuid, store_name text, week_start date, co_note text NULL, co_note_by text NULL, co_note_at timestamptz; уникалност (template_id, store_name, week_start) (в огледалото — обикновен индекс вместо UNIQUE)
  (в базата от миграцията 20261011185952)
  (потвърдено от Живко на 12.10 в 13:48: огледалото е наваксало)

## Потвърдено 11.10.2026

- 06.10 · report_recipients.co_overdue — boolean, NOT NULL, default false
- 06.10 · client_orders.delivery_reason — text, NULL, без default
- 30.09 · stock_differences.warehouse_response — нова стойност на статус 'sent_sap'
- 30.09 · stock_differences.store_response — нова стойност на статус 'sap_accepted'
  (миграцията 20260930120000_stock_differences_sent_sap)
  (потвърдено от Живко: огледалото е наваксало)

## Изпратено 04.10.2026

- 02.10 · stock_returns.confirmed_by — text, NULL
- 02.10 · stock_returns.confirmed_at — timestamptz, NULL
- 01.10 · task_completions.status — нова стойност на статус 'not_applicable'

## Изпратено 01.10.2026

- 01.10 · bulletin_tasks.due_window — boolean, NOT NULL, default false
  (потвърдено от Живко: 68 таблици, 0 грешки)
