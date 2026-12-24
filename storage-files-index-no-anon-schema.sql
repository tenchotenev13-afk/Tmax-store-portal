-- storage-files-index-no-anon-schema.sql
-- Изгледът public.storage_files_index вече не се чете от anon и
-- authenticated. SELECT остава за mirror_reader (огледалото).
--
-- Защо: огледалото чете с ключа mirror_reader от 27.11.2026 (потвърдено от
-- Живко; в edge_logs за 24 часа към 24.12.2026 всички заявки към изгледа са с
-- роля mirror_reader, нито една с anon). Порталът и едж функциите не четат
-- изгледа; функция, крон или друг изглед, зависещ от него, няма.
--
-- НЕ се пипа: правата на mirror_reader и service_role, собственикът,
-- security_invoker, политиките на bucket-ите, кодът на портала.
--
-- Проверка след прилагане:
--   has_table_privilege('anon','public.storage_files_index','SELECT')          = false
--   has_table_privilege('authenticated','public.storage_files_index','SELECT') = false
--   has_table_privilege('mirror_reader','public.storage_files_index','SELECT') = true
--   begin; set local role mirror_reader;
--     select count(*) from public.storage_files_index;  -- около 13 028 (24.12.2026)
--   rollback;
--   REST с публичния ключ: GET /rest/v1/storage_files_index?limit=1
--     — 401/403 (42501), не 200
-- Не съвпадне ли нещо — rollback веднага.

revoke select on public.storage_files_index from anon, authenticated;

-- Rollback:
-- grant select on public.storage_files_index to anon, authenticated;
