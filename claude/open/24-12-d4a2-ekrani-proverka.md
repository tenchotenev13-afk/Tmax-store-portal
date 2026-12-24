Отворено: 24.12 · Кой чака: Тенчо · Сесия: d4a2-storage-live

**Д4а-2 — проверка през екраните на портала (качване и триене) и логовете на Storage за 403 след миграцията** `audit_d4a2_buckets_no_list` (20261224185145).

- Тенчо, през портала: качване и триене на снимка в „Разлики“; качване на файл в Бюлетин, Контакти и Инструкции.
- Code, след един работен ден: логовете на Storage (`storage_logs`) за `bulletin-files`, `contacts`, `docs` — отговори 4xx на `storage.object.upload` и `storage.object.delete`; очаква се 0 (без пробата в `docs` от 24.12, 18:51 UTC).
- Има ли отказ от портала — rollback от `storage-buckets-no-list-schema.sql`.
