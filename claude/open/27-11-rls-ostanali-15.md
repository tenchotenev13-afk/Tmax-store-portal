Отворено: 27.11 · Кой чака: Тенчо · Сесия: notify-tables-lock

**Supabase Advisor `rls_disabled_in_public` (писмо от 22.11.2026) — останалите
15 таблици.** Петте „кой какво получава“ (report_recipients,
notification_topics / matrix / overrides / schedules) се затварят в сесия
notify-tables-lock (`notify-tables-lock-schema.sql`). Тези 15 са извън нея —
към 27.11.2026 са с изключено RLS:

- `users` — затворена с колонни grants, без INSERT/UPDATE/DELETE за anon
  (30.09) — Advisor я показва, но рискът е решен; само решение дали да се
  включи RLS „за чистота“.
- с INSERT + UPDATE + DELETE за anon: `differences_reports`,
  `stock_differences`, `stock_diff_swaps`, `order_restrictions`,
  `product_catalog`, `warranty_brands`, `warranty_entries`,
  `warranty_subcategories`;
- с INSERT + UPDATE (без DELETE): `bulletin_promotions`,
  `client_order_counters`, `notification_log`, `warranty_cards`,
  `warranty_service_locations`, `warranty_templates`.

Пълният списък — заявката `select relname from pg_class … where not
relrowsecurity` в public. Включването на RLS без политики за anon СПИРА
портала (той пише в тях с anon) — за всяка: опис кой пише/чете (като фаза 0
на notify-tables-lock), после или политика `anon_all_*` (както при
останалите 86), или запис през едж функция. И за всяка — политика
`mirror_reader_select`, иначе огледалото вижда 0 реда.
Предложение за ред: първо `notification_log` и `client_order_counters`
(само сървър/тригер?), после гаранционните, накрая Разлики (най-много
пътища от обектите).

**28.11 (сесия rls-server-only): миграция 1 от описа rls-15-opis — готова.**
`notification_log`, `warranty_cards`, `client_order_counters`: RLS on, anon /
authenticated без права, само `mirror_reader_select`; тригерната
`assign_client_order_num()` — SECURITY DEFINER + search_path, без EXECUTE за
PUBLIC/anon/authenticated (миграция `rls_server_only`, 20261128115146,
`rls-server-only-schema.sql`). На живо: клиентски заявки след нея получават
номер (Карлово-0512, Севлиево-0150); bulletin-notify 14:00 → 200.
**Непроверено:** първият запис на bulletin-notify в `notification_log` след
миграцията (последният е от 08:00 София на 28.11) — edge_logs: POST
`/rest/v1/notification_log` от Deno → 201 и нов ред с `sent_at` след
20261128115146. Остават 12 таблици: миграции 2 и 3 от описа
и стъпка (б). Триенето на `warranty_cards` — отделно
(`28-11-warranty-cards-delete.md`); 500-ките на `product_catalog` — преди
нейната миграция (`28-11-product-catalog-500.md`).

**28.11 (сесия rls-spravochnici-razliki): миграции 2 и 3 — приложени.**
`rls_spravochnici` (20261128140321, `rls-spravochnici-schema.sql`, 8
справочника) и `rls_razliki` (20261128141134, `rls-razliki-schema.sql`,
differences_reports / stock_differences / stock_diff_swaps): RLS on,
политики `portal_<команда>` using (true) само за командите с grant,
`mirror_reader_select`, revoke TRUNCATE / REFERENCES / TRIGGER. Поведението
на портала — непроменено (проверки като anon / mirror_reader и edge_logs —
в хедъра на двата файла). Advisor 14:21 UTC: `rls_disabled_in_public` —
празно. Очаквано (не дефект): `rls_policy_always_true` за тези 11 — политиките
са умишлено `true`, докато стъпка (б) не мине; към 14:21 Advisor не го
показва. 500-ките на product_catalog — statement_timeout, не RLS
(`28-11-product-catalog-500.md`). MAINTAIN — отделно
(`28-11-anon-maintain-grant.md`).

**Остава само:**
- **стъпка (б)** — истинското затваряне: записът в справочниците и Разлики
  през функция (по роля), после revoke на INSERT / UPDATE / DELETE от anon;
- **`users`** — решение: включване на RLS „за чистота“ (Advisor:
  `policy_exists_rls_disabled` — политики `anon_select_users` /
  `anon_update_users` при изключено RLS; правата вече са колонни, без запис);
- непровереното от миграция 1 горе (първият запис в `notification_log`);
- непроверено на живо: първият запис от браузъра в осемте справочника след
  миграция 2 (до 16:18 UTC на 28.11 — само GET, всички 200).

Проверено на живо (28.11, edge_logs + базата): първият запис от браузъра в
Разлики след миграция 3 — PATCH stock_differences в 14:45:04 UTC → 204;
първият подаден отчет — POST differences_reports 15:03:51 → 201 + POST
stock_differences → 201. До 16:18 UTC: 9 нови отчета и 15 реда в базата
след 14:11:34; към 11-те таблици 3671 заявки от 14:03:21 — 0 × 401 / 403 / 500.
