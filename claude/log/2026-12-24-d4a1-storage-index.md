# 24.12 — d4a1-storage-index

- Д4а-1: SELECT върху `public.storage_files_index` е отнет от anon и authenticated; чете го `mirror_reader`. Собственикът, `security_invoker`, политиките на bucket-ите и кодът на портала — непроменени.
- Сверка преди: порталът и `supabase/functions` не четат изгледа (grep); зависещи функции, кронове и изгледи — 0.
- Схема: `storage-files-index-no-anon-schema.sql` (rollback вътре, коментиран); миграция `audit_d4a1_storage_index_no_anon`, версия **20261224133912**.
- В базата след нея: `has_table_privilege` SELECT — anon false, authenticated false, mirror_reader true; ACL без anon и authenticated; `count(*)` като mirror_reader — 13 028. REST с публичния ключ: `storage_files_index` → 401 / 42501, `app_settings` → 200 (контрола).
- Тестове: нов `tests/storage-files-index-no-anon.test.js` (15 проверки, 3 мутанта — и трите падат); в `storage-files-index-readonly.test.js` проверка 2 вече иска SELECT да се отнема само в новия файл (мутант — пада).
- Ред за Живко — в `zhivko-opashka.md`. Без деплой и без `portal_version`.
- Push `301a4efb` (24.12): Actions `test` — success. Огледалото, кръгът 14:00 UTC (проверка от чата): 14 заявки с `mirror_reader`, всички 200 — точката `24-12-d4a1-ogledalo-sverka` е затворена; `claude/security-etap2-inventar.md` е обновен за изгледа.
