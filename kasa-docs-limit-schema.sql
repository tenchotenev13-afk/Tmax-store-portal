-- kasa-docs-limit-schema.sql — Каса, етап 3б-2 (03.12.2026): лимит за размер и вид
-- на файловете в bucket-а kasa-docs. Решение на Тенчо (03.12): 15 MB; видове само
-- image/jpeg, image/png, application/pdf.
-- Важи за ВСЯКО качване — и през подписания адрес от kasa-api (doc_upload_url), и
-- за стария kasa-docs.js в кеша (POST с публичния ключ, политиката kasa_docs_upload
-- остава до 3д). Заварените файлове не се пипат: лимитът се проверява при качване.
-- Към 03.12: JPG 4163 (макс 12,0 MB), PDF 739 (макс 3,1 MB), PNG 7; Excel 67
-- (последен 03.08) и BMP 6 (до 26,8 MB, последен 21.09) — вече не се приемат.
-- Без ред за Живко: няма нова таблица / колона / статус.
-- Rollback: kasa-docs-limit-schema-down.sql (връща null / null).
update storage.buckets
   set file_size_limit = 15728640,
       allowed_mime_types = '{image/jpeg,image/png,application/pdf}'
 where id = 'kasa-docs';
