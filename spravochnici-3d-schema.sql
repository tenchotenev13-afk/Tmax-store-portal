-- Справочници, етап 3д (14.12.2026, сесия zatvaryane-3d-14-12).
-- Точката: claude/open/09-12-spravochnici-faza0-reshenia.md (С1 → 3д; решения
-- ПРИЛОЖЕНА 14.12.2026 (apply_migration spravochnici_3d, версия 20261214071950).
-- 2 и 10 на Тенчо 09.12); образец — kasa-3d-daily-turnover-schema.sql.
--
-- anon / authenticated губят записа върху 7-те справочника; падат
-- permissive политиките portal_insert / portal_update / portal_delete.
-- ЧЕТЕНЕТО ОСТАВА (решение 2): SELECT на таблицата + политика portal_select
-- — admin.js, bulletin.js, shared.js и reference.js четат с публичния ключ.
-- Записите — само през spravochnici-api (service ключ, С1 от 09.12).
--
-- Сверено преди миграцията (14.12.2026, MCP — само четене):
--   * edge_logs 24 ч: браузър — само GET 200 (+ OPTIONS); Deno — GET;
--     TemaxMirrorSync — GET. Чатът: 0 POST / PATCH / DELETE от браузър
--     09.12–14.12.
--   * браузърният код: 0 sbPost / sbPatch / sbDelete / URL-запис към 7-те
--     (reference.js „➕ Нова карта“ — файлът в bulletin-files, редът през
--     spravochnici-api ref_template_create).
--   * pg_proc: 0 функции с тези таблици в текста; 0 изгледа; 0 тригера.
--   * RLS включен на 7-те от 28.11 (rls-spravochnici-schema.sql).
--
-- Права ПРЕДИ (точно това връща rollback-ът, spravochnici-3d-schema-down.sql):
--   anon / authenticated = arwd: order_restrictions, warranty_brands,
--                                warranty_subcategories, warranty_entries
--   anon / authenticated = arw:  bulletin_promotions, warranty_service_locations,
--                                warranty_templates
--   политики portal_insert / portal_update на 7-те, portal_delete — на
--   четирите с DELETE (дословно в rollback-а).
-- D / x / t — няма от 28.11, MAINTAIN — от 09.12; в revoke-а са за пълнота.
-- Не се пипат: SELECT, portal_select, mirror_reader (SELECT + политика
-- mirror_reader_select), postgres, service_role. Ред за Живко няма.

revoke insert, update, delete, truncate, references, trigger on public.order_restrictions from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.bulletin_promotions from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.warranty_brands from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.warranty_subcategories from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.warranty_entries from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.warranty_service_locations from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.warranty_templates from anon, authenticated;
drop policy portal_insert on public.order_restrictions;
drop policy portal_update on public.order_restrictions;
drop policy portal_delete on public.order_restrictions;
drop policy portal_insert on public.bulletin_promotions;
drop policy portal_update on public.bulletin_promotions;
drop policy portal_insert on public.warranty_brands;
drop policy portal_update on public.warranty_brands;
drop policy portal_delete on public.warranty_brands;
drop policy portal_insert on public.warranty_subcategories;
drop policy portal_update on public.warranty_subcategories;
drop policy portal_delete on public.warranty_subcategories;
drop policy portal_insert on public.warranty_entries;
drop policy portal_update on public.warranty_entries;
drop policy portal_delete on public.warranty_entries;
drop policy portal_insert on public.warranty_service_locations;
drop policy portal_update on public.warranty_service_locations;
drop policy portal_insert on public.warranty_templates;
drop policy portal_update on public.warranty_templates;
