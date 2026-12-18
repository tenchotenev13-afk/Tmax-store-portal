-- razliki-r3b-revoke-delete-schema-down.sql — rollback на
-- razliki-r3b-revoke-delete-schema.sql (18.12.2026, сесия razliki-r3b): връща
-- DELETE за anon / authenticated върху двете таблици (каквото беше преди).
grant delete on public.differences_reports to anon, authenticated;
grant delete on public.stock_differences to anon, authenticated;
