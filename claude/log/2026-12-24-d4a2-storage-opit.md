# 24.12 — d4a2-storage-opit

- Д4а-2, опит върху отделен временен bucket `d4a2-test`: SELECT политика за anon, стеснена със `storage.allow_any_operation()` до `storage.object.upload`, `storage.object.delete` и `object.get_authenticated_info`, пуска качване с upsert, повторно качване на същия път и триене; списъкът връща `[]`.
- С публичния ключ (curl, 15:21 UTC): POST с upsert → 200; POST на същия път → 200, GET public връща новото съдържание; GET info → 200; POST list → 200 `[]` при съществуващ файл; DELETE → 200, после GET public → 400 (`NoSuchKey`). Операциите в логовете на Storage съвпадат с очакваните.
- Схема: `d4a2-storage-opit-schema.sql`; миграции `audit_d4a2_test_policies` (**20261224151143**) и `audit_d4a2_test_policies_drop` (**20261224152436**).
- Почистено: bucket-ът е изтрит, опитните политики ги няма; живите 12 политики в `storage.objects` са същите (md5 на съдържанието преди = след).
- Непроверено: през екраните на портала; повторно качване в `docs` (там няма UPDATE политика, опитният bucket имаше).
- Без тест в `run-all.js` (в базата не остава нищо), без ред за Живко, без деплой и без `portal_version`.
