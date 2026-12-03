-- kasa-docs-limit-schema-down.sql — rollback на kasa-docs-limit-schema.sql (етап 3б-2):
-- bucket-ът kasa-docs отново без лимит за размер и вид (както до 03.12.2026).
update storage.buckets
   set file_size_limit = null,
       allowed_mime_types = null
 where id = 'kasa-docs';
