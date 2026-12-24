-- storage-buckets-no-list-schema.sql
-- SELECT политиките на anon върху bulletin-files, contacts и docs важат само
-- за операциите на Storage, които порталът ползва: качване (вкл. x-upsert),
-- триене и info (tools/publish-instrukcii.js).
--
-- Защо: порталът не иска списък с файлове от тези bucket-и; отварянето на
-- файл е по публичния му адрес и не минава през политиките. Опитът със същото
-- условие върху временен bucket е в d4a2-storage-opit-schema.sql (24.12.2026).
--
-- НЕ се пипат: INSERT, UPDATE и DELETE политиките на трите bucket-а;
-- kasa-docs и mirror_reader_kasa_docs_read; Pictures; mirror_reader и
-- storage_files_index; кодът на портала.
--
-- Нова операция върху тези bucket-и в портала (списък, местене, копиране,
-- подписан адрес, масово триене) първо иска промяна тук —
-- пази го tests/storage-buckets-no-list.test.js.
--
-- Проверка след прилагане, с публичния ключ, за всеки от трите bucket-а:
--   а) POST   /storage/v1/object/<bucket>/<път>, x-upsert: true  — 200
--   б) същият път още веднъж                                     — 200
--      (в docs може и 4xx: там няма UPDATE политика, както и досега)
--   в) POST   /storage/v1/object/list/<bucket>                   — []
--   г) DELETE /storage/v1/object/<bucket>/<път>                  — 200
--   д) GET    /storage/v1/object/public/bulletin-files/<файл>    — 200
--   pg_policies: 12 реда в storage.objects; променени са само трите *_read.
-- Не мине ли а), в) или г) — rollback веднага.

alter policy bulletin_read on storage.objects
  using (bucket_id = 'bulletin-files' and storage.allow_any_operation(
    array['storage.object.upload','storage.object.delete',
          'object.get_authenticated_info']));

alter policy contacts_read on storage.objects
  using (bucket_id = 'contacts' and storage.allow_any_operation(
    array['storage.object.upload','storage.object.delete',
          'object.get_authenticated_info']));

alter policy docs_read on storage.objects
  using (bucket_id = 'docs' and storage.allow_any_operation(
    array['storage.object.upload','storage.object.delete',
          'object.get_authenticated_info']));

-- Rollback:
-- alter policy bulletin_read on storage.objects using (bucket_id = 'bulletin-files');
-- alter policy contacts_read on storage.objects using (bucket_id = 'contacts');
-- alter policy docs_read on storage.objects using (bucket_id = 'docs');
