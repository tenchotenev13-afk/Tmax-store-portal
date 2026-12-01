# 01.12 — catalog-index

- 500-ките при GET на `product_catalog` (statement_timeout 3 s за anon, точка `claude/open/28-11-product-catalog-500.md`): `catalog-index-schema.sql` — `pg_trgm` в схема `extensions` + три индекса: `(sale_price_uploaded_at desc) where not null`, GIN trigram за `sap_code` и за `product_name`. Без промяна в кода, правата и RLS.
- EXPLAIN като anon преди (01.12): последната дата (vkpLoadStat / report.js) — Seq Scan 107 496 реда + sort, 3913 и 2222 мс; автодопълване `or=(sap_code.ilike.X*, product_name.ilike.*X*)&order=sap_code&limit=8` — 841 мс; търсене в Администрация `*X*` двете колони, limit 30 — 477 мс. Останалите заявки (9 модула) са eq / in по sap_code или ean_code — покрити.
- Тест: `tests/catalog-index-schema.test.js` (само 4-те команди, нищо друго, rollback пълен; 9 мутанта падат).
- Миграцията — НЕ е приложена (чака „давай“, извън работно време). Индекси и разширения не отиват при Живко — ред в опашката няма.
