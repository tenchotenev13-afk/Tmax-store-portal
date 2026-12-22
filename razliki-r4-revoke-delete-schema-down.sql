-- razliki-r4-revoke-delete-schema-down.sql — rollback на
-- razliki-r4-revoke-delete-schema.sql (18.12.2026, сесия razliki-r4): връща
-- DELETE за anon / authenticated върху stock_diff_swaps (каквото беше преди).
grant delete on public.stock_diff_swaps to anon, authenticated;
