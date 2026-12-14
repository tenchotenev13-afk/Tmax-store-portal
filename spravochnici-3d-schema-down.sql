-- Rollback на spravochnici-3d-schema.sql — връща правата и политиките отпреди
-- 14.12.2026 (дословно като в rls-spravochnici-schema.sql).
grant insert, update, delete on public.order_restrictions to anon, authenticated;
grant insert, update on public.bulletin_promotions to anon, authenticated;
grant insert, update, delete on public.warranty_brands to anon, authenticated;
grant insert, update, delete on public.warranty_subcategories to anon, authenticated;
grant insert, update, delete on public.warranty_entries to anon, authenticated;
grant insert, update on public.warranty_service_locations to anon, authenticated;
grant insert, update on public.warranty_templates to anon, authenticated;
create policy portal_insert on public.order_restrictions for insert to anon, authenticated with check (true);
create policy portal_update on public.order_restrictions for update to anon, authenticated using (true) with check (true);
create policy portal_delete on public.order_restrictions for delete to anon, authenticated using (true);
create policy portal_insert on public.bulletin_promotions for insert to anon, authenticated with check (true);
create policy portal_update on public.bulletin_promotions for update to anon, authenticated using (true) with check (true);
create policy portal_insert on public.warranty_brands for insert to anon, authenticated with check (true);
create policy portal_update on public.warranty_brands for update to anon, authenticated using (true) with check (true);
create policy portal_delete on public.warranty_brands for delete to anon, authenticated using (true);
create policy portal_insert on public.warranty_subcategories for insert to anon, authenticated with check (true);
create policy portal_update on public.warranty_subcategories for update to anon, authenticated using (true) with check (true);
create policy portal_delete on public.warranty_subcategories for delete to anon, authenticated using (true);
create policy portal_insert on public.warranty_entries for insert to anon, authenticated with check (true);
create policy portal_update on public.warranty_entries for update to anon, authenticated using (true) with check (true);
create policy portal_delete on public.warranty_entries for delete to anon, authenticated using (true);
create policy portal_insert on public.warranty_service_locations for insert to anon, authenticated with check (true);
create policy portal_update on public.warranty_service_locations for update to anon, authenticated using (true) with check (true);
create policy portal_insert on public.warranty_templates for insert to anon, authenticated with check (true);
create policy portal_update on public.warranty_templates for update to anon, authenticated using (true) with check (true);
