-- Rollback на catalog-3d-schema.sql — връща правата и политиките отпреди
-- 14.12.2026 (дословно като в rls-spravochnici-schema.sql).
grant insert, update, delete on public.product_catalog to anon, authenticated;
create policy portal_insert on public.product_catalog for insert to anon, authenticated with check (true);
create policy portal_update on public.product_catalog for update to anon, authenticated using (true) with check (true);
create policy portal_delete on public.product_catalog for delete to anon, authenticated using (true);
