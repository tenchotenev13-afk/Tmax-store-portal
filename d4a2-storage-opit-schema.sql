-- d4a2-storage-opit-schema.sql
-- ВРЕМЕНЕН опит върху отделен bucket „d4a2-test“ (създава го и го трие Тенчо
-- от таблото). Въпросът: пуска ли SELECT политика, стеснена със
-- storage.allow_any_operation(), качване с upsert, повторно качване на същия
-- път и триене.
--
-- НЕ се пипат: живите bucket-и и техните политики, кодът на портала.
-- Преди опита в storage.objects има 12 политики; след миграция Б — същите 12.

-- ── Миграция А: audit_d4a2_test_policies ────────────────────────────────────

create policy d4a2_test_read on storage.objects for select to anon
  using (bucket_id = 'd4a2-test' and storage.allow_any_operation(
    array['storage.object.upload','storage.object.delete',
          'object.get_authenticated_info']));

create policy d4a2_test_upload on storage.objects for insert to anon
  with check (bucket_id = 'd4a2-test');

create policy d4a2_test_update on storage.objects for update to anon
  using (bucket_id = 'd4a2-test');

create policy d4a2_test_delete on storage.objects for delete to anon
  using (bucket_id = 'd4a2-test');

-- ── Миграция Б (rollback): audit_d4a2_test_policies_drop ────────────────────
-- Пуска се отделно, след опита:
--
-- drop policy d4a2_test_read   on storage.objects;
-- drop policy d4a2_test_upload on storage.objects;
-- drop policy d4a2_test_update on storage.objects;
-- drop policy d4a2_test_delete on storage.objects;
