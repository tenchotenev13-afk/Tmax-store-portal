-- Rollback на kasa-3d-docs-schema.sql — връща INSERT в kasa_documents за
-- anon / authenticated и политиката kasa_docs_upload дословно.
grant insert on public.kasa_documents to anon, authenticated;
create policy kasa_docs_upload on storage.objects as permissive for insert to anon with check (bucket_id = 'kasa-docs'::text);
