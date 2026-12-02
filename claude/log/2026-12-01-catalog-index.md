# 01.12 — catalog-index

- 500-ките при GET на `product_catalog` (statement_timeout 3 s за anon, точка `claude/open/28-11-product-catalog-500.md`): `catalog-index-schema.sql` — `pg_trgm` в схема `extensions` + три индекса: `(sale_price_uploaded_at desc) where not null`, GIN trigram за `sap_code` и за `product_name`. Без промяна в кода, правата и RLS.
- EXPLAIN като anon преди (01.12): последната дата (vkpLoadStat / report.js) — Seq Scan 107 496 реда + sort, 3913 и 2222 мс; автодопълване `or=(sap_code.ilike.X*, product_name.ilike.*X*)&order=sap_code&limit=8` — 841 мс; търсене в Администрация `*X*` двете колони, limit 30 — 477 мс. Останалите заявки (9 модула) са eq / in по sap_code или ean_code — покрити.
- Тест: `tests/catalog-index-schema.test.js` (само 4-те команди, нищо друго, rollback пълен; 9 мутанта падат).
- Комит `9e0ae9a` (push 02.12). Миграция `20261202051107` `catalog_index`, приложена 02.12 в 07:11 София. Размери: дата 744 kB, sap_code trgm 2032 kB, product_name trgm 12 MB. Индекси и разширения не отиват при Живко — ред в опашката няма.
- EXPLAIN като anon след: последна дата — Index Only Scan, 4,9 мс (беше 3913 / 2222); автодопълване „12549“ — BitmapOr по двата trigram индекса, 18,8 мс (беше 841); търсене в Админ — 0,35 мс (беше 477). Тежък случай „боя“ (1361 попадения в името, order sap_code) — 574 мс, пак по индексите. И двата trigram индекса се ползват — rollback не трябва.
- Advisor (security) след: няма ново, без `extension_in_public`. Performance: новите индекси не са в списъка.
- edge_logs за `/rest/v1/product_catalog` 24 ч преди (01.12 05:11 → 02.12 05:11 UTC): 4060 заявки, 2 × 500. Сравнението след — 03.12 около 07:10 София.
