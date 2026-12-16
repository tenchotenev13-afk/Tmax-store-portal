Отворено: 09.12 · Кой чака: Code · Сесия: spravochnici-razliki-faza0

- **Справочници и Разлики, стъпка „б“ — решения преди С1.** Опис и план —
  `claude/spravochnici-razliki-dizajn.md` (т.3 — посока по таблица, т.5 —
  етапи М → С1 → С2 → Р1–Р4 → 3д, т.6 — въпросите с препоръка). Въпросите
  накратко (препоръката — в скоби):
  1. Две нови едж функции `spravochnici-api` и `razliki-api` (да).
  2. Четенето на 11-те остава с anon; Разлики — отделно, след Р4 (да).
  3. Ред М → С1 → С2 → Р1–Р4 → 3д (да).
  4. Каталог: импортът остава бутон в Админ през функцията (А), не скрипт (В) (А).
  5. Revoke EXECUTE на `catalog_set_sale_prices` от PUBLIC / anon / authenticated в С2 (да).
  6. `audit_log` — справочници: само триене и импорт; Разлики: статус, триене,
     преместване, замени (да).
  7. Правилата в Разлики на сървъра 1:1 с днешните `sdCan*` (да).
  8. Офисът подава отчет за всеки обект в обхвата си, обектът — само за своя (да).
  9. Файловете на Разлики в `bulletin-files` — отделна точка (да).
  10. 3д по таблица след 2 работни дни без anon записи; трите на Разлики — заедно (да).
  11. MAINTAIN: една миграция за 83-те таблици + default privileges за postgres, веднага (да).
- **Решено 09.12: 1–11 — да, както е препоръчано** (Тенчо, в задачата на
  сесия maintain-revoke). Записано и в `claude/spravochnici-razliki-dizajn.md`,
  раздел „Решения“. Точката остава отворена като план за С1 → С2 → Р1–Р4 →
  3д (чака Code — следващата сесия по етапите); „М“ — сесия maintain-revoke
  (`maintain-revoke-schema.sql`, точка `28-11-anon-maintain-grant.md`).
- **С1 — направено (09.12, сесия spravochnici-s1):** `spravochnici-api` —
  записите в 7-те таблици (order_restrictions, bulletin_promotions, петте
  warranty_*) само през функцията; admin.js / bulletin.js / reference.js без
  `/rest/v1` запис към тях (лог `claude/log/2026-12-09-spravochnici-s1.md`,
  проверка на живо — `claude/open/09-12-spravochnici-s1-live.md`).
  **3д за 7-те** (revoke INSERT / UPDATE / DELETE от anon и authenticated,
  махане на `portal_insert/update/delete`) — след 2 работни дни с 0 anon
  записа към тях в `edge_logs` (Mozilla) от push-а на С1 (`42b81aea`,
  09.12 18:20 UTC). Следва С2 (каталог).
- **С2 — направено (09.12, сесия spravochnici-s2):** `product_catalog`
  (S4–S7) само през `spravochnici-api` (`catalog_item_save` / `_delete`,
  `catalog_upsert_batch`, `catalog_prices_batch`); миграцията за EXECUTE на
  `catalog_set_sale_prices` — `catalog-prices-execute-schema.sql`, прилага се
  след push-а и `portal_version` (лог `claude/log/2026-12-09-spravochnici-s2.md`,
  на живо — `claude/open/09-12-spravochnici-s2-live.md`). **3д за
  product_catalog** — след 2 работни дни с 0 anon записа към него в
  `edge_logs` от push-а на С2. Следва Р1 (Разлики).
- **3д за справочниците и каталога — ГОТОВО (14.12, сесия zatvaryane-3d-14-12):**
  `spravochnici-3d-schema.sql` (`spravochnici_3d`, 20261214071950 — 7-те:
  revoke INSERT / UPDATE / DELETE / TRUNCATE / REFERENCES / TRIGGER от anon и
  authenticated, махнати `portal_insert` / `_update` / `_delete`),
  `catalog-3d-schema.sql` (`catalog_3d`, 20261214073222 — същото за
  product_catalog) и `catalog-prices-execute-schema.sql`
  (`catalog_prices_execute`, 20261214073228 — EXECUTE на
  `catalog_set_sale_prices` само postgres / service_role). SELECT +
  `portal_select` остават (решение 2). Лог
  `claude/log/2026-12-14-zatvaryane-3d-14-12.md`. Точката остава отворена за
  Р1–Р4 (Разлики) и тяхното 3д.
- **Р1 — направено (14.12, сесия razliki-r1):** `razliki-api` — D1
  (бланка + редове в една транзакция, rpc `razliki_report_submit`), D2, D3,
  D18–D21 от `stock-differences.js` само през функцията; правилата 1:1 в
  `supabase/functions/razliki-api/rules.js` (синхрон —
  `tests/razliki-rules-sync.test.js`). Лог
  `claude/log/2026-12-14-razliki-r1.md`, на живо —
  `claude/open/14-12-razliki-r1-live.md`. anon правата върху трите таблици
  остават (3д — след Р4). **Следва Р2.**
- **Р2 — направено (16.12, сесия razliki-r2):** действията на обекта и
  склада (D4–D11, D23, D24 на обекта) само през `razliki-api`; D6 / D7 / D24 —
  ред + бланка в една транзакция (rpc `razliki_line_receive` /
  `razliki_report_delete`, `razliki-r2-schema.sql`). Лог
  `claude/log/2026-12-16-razliki-r2.md`, на живо —
  `claude/open/16-12-razliki-r2-live.md`. anon правата върху трите таблици
  остават (3д — след Р4). **Следват МО1 (между обекти) / Р3 (офисът).**
