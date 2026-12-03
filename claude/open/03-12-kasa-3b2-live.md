Отворено: 03.12 · Кой чака: Тенчо · Сесия: kasa-etap3b2

**Каса 3б-2 — проверка на живо на качването на документи** (след миграцията `kasa-docs-limit-schema.sql`, деплоя на kasa-api и push-а; лог `claude/log/2026-12-03-kasa-etap3b2.md`).

Като обект (manager / kasa) и като admin, в Каса → ПОС отчети → „📎 Прикачени документи“ → „+ Прикачи“:

1. JPG (снимка от телефон) и PDF → зелено, файлът се вижда в списъка, „Виж“ го отваря (doc_url). В DevTools → Network: `kasa-api` (doc_upload_url) → PUT към `/storage/v1/object/upload/sign/kasa-docs/s/<id>/…` → `kasa-api` (doc_register); **нула** заявки към `/storage/v1/object/kasa-docs/…` и `/rest/v1/kasa_documents`.
2. Файл над 15 MB и BMP → червено още в браузъра, без заявка.
3. Няколко файла наведнъж → всеки със свое съобщение.
4. В базата: новият ред в `kasa_documents` с `file_url` `s/<stores.id>/…`, `uploaded_by` = името на потребителя; ред в `audit_log` с `event='kasa_doc_upload'`.
5. Огледалото (Живко) тегли файловете по `kasa_documents.file_url` — новият формат на пътя (`s/<uuid>/…` вместо `____/…`) не е нова колона, но е добре Живко да знае, ако скриптът му разчита на първата папка.

Не е проверено от сесията: реален PUT към подписан адрес на Supabase (jsdom емулира хранилището) и accounting (няма парола).
