-- catalog-prices-execute-schema-down.sql — rollback на catalog-prices-execute-schema.sql
-- (09.12.2026, сесия spravochnici-s2). Връща ACL-а отпреди миграцията:
-- {=X/postgres, postgres=X/postgres, anon=X/postgres, authenticated=X/postgres, service_role=X/postgres}.

grant execute on function public.catalog_set_sale_prices(jsonb, timestamptz) to public, anon, authenticated;
