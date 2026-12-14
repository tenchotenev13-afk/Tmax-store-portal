Отворено: 09.12 · Кой чака: Тенчо · Сесия: spravochnici-s2
Затворено: 14.12 · Как: т.1 — catalog_prices_execute (20261214073228), proacl {postgres=X,service_role=X}; т.2 — импортът и цените видени на живо 11.12 от чата (накрая 107 913 / 107 811, но с 500/503/504 → claude/open/14-12-catalog-import-timeouts.md); т.3 — catalog_3d (20261214073222), anon = само SELECT, GET 200; сесия zatvaryane-3d-14-12

С2 (каталогът през `spravochnici-api`) — какво остава след push-а:

Състояние 09.12: `c5825e72` в main (push 20:31:54 UTC, Pages 20:32:32),
spravochnici-api v2 (`ezbr` `4dfbcadf…4a7c`), `portal_version`
`2026-12-09T20:52:18Z`. На живо като admin (чатът): „+ Добави артикул“ и „✕“ —
минати, 0 записа към `/rest/v1/product_catalog`. Остават т.1 (с ново
условие), импортът и цените от т.2, и т.3.

1. **Миграцията `catalog-prices-execute-schema.sql`** (revoke EXECUTE на
   `catalog_set_sale_prices` от public / anon / authenticated) — само след:
   деплой на функцията → push → Pages сверен → `portal_version` (≥ 20 мин) →
   проверка, че отворените портали са на новия код. **Решение на Тенчо 09.12:
   отделна сесия, когато `edge_logs` покажат 0 извиквания на
   `rpc/catalog_set_sale_prices` с публичния ключ поне 1 работен ден.**
   След нея: `proacl` = `{postgres=X/postgres,service_role=X/postgres}`, anon
   rpc → 401/42501.
2. **На живо като admin** (Администрация → SAP каталог):
   - „+ Добави артикул“ / „✕“ — зелен тост; в Network само
     `functions/v1/spravochnici-api`;
   - **първият истински пълен импорт** (~108 хил. реда, ~216 порции) — колко
     време отнема порция (`function_edge_logs` за spravochnici-api,
     `execution_time_ms`), има ли `partial` / `timeout`; в audit_log един ред
     `spr_catalog_import` с import_id;
   - **„💶 Цени (VKP2)“** — „Готово — обновени N цени“, ред
     `spr_catalog_prices_import`.
3. **3д за product_catalog** (revoke INSERT / UPDATE / DELETE от anon и
   authenticated + махане на `portal_insert/update/delete`) — след 2 работни
   дни с 0 anon записа към `product_catalog` в `edge_logs` от push-а на С2.
