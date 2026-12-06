Отворено: 28.11 · Кой чака: Code · Сесия: rls-server-only

**`product_catalog` — 9 × 500 при GET за 48 ч** (от описа rls-15-opis, 28.11).
Причината не е търсена. Преди миграция 2/3 на rls-ostanali-15 (product_catalog
е с RLS off и пълни права за anon) — `edge_logs` + `postgres_logs` за
500-ките: коя заявка (`request.search`), statement timeout ли е (голям `ilike`
без индекс / без `limit`), от кой модул (referer). Да не се смесва с ефекта от
включване на RLS.

**28.11 (сесия rls-spravochnici-razliki) — причината, преди миграция 2.**
edge_logs за 24 ч: 5 × 500, всички GET от браузъра (Pages), `origin_time`
3125–3166 мс — тоест `statement_timeout=3s` на ролята anon (57014), не RLS
(тогава RLS е изключено). Заявките: 4 × `select=sale_price_uploaded_at &
sale_price_uploaded_at=not.is.null & order=…desc & limit=1` (най-новата дата
на качени продажни цени) и 1 × търсене `or=(sap_code.ilike.12549*,
product_name.ilike.*12549*) & limit=8`. Таблицата: 107 812 реда, 53 MB;
индекси само pkey(sap_code), GIN to_tsvector(product_name), ean_code — нищо
по `sale_price_uploaded_at`, нищо за `ilike '*…*'` (trigram). Тоест seq scan
+ сортировка, понякога (студен кеш) над 3 с. Предложение (отделна задача,
не е направено): `create index … on product_catalog (sale_price_uploaded_at
desc) where sale_price_uploaded_at is not null` (или един ред в
app_settings за датата) и trigram индекс за търсенето. След RLS (политика
using (true)) да се сравни броят 500 — очаква се същият.

**02.12 (сесия catalog-index) — индексите са приложени.** Миграция
`20261202051107` `catalog_index` (комит `9e0ae9a`, `catalog-index-schema.sql`):
pg_trgm в extensions, частичен btree по `sale_price_uploaded_at desc`, GIN
trigram за `sap_code` и `product_name`. EXPLAIN като anon: последна дата
3913 → 4,9 мс, автодопълване 841 → 18,8 мс, търсене в Админ 477 → 0,35 мс.
Изходна точка в edge_logs: 24 ч преди миграцията — 2 × 500 от 4060 заявки.
Остава: сравнение за 24 ч след (02.12 05:11 → 03.12 05:11 UTC); 0 × 500 →
затваряне.

**04.12 — страничен ефект на индексите от 02.12 върху качването на цените**
(сесия vkp2-porcii-timeout). „💶 Цени (VKP2)“ пада цял ден с „Незаписани …“:
postgres_logs 09:30–15:25 UTC — 151 × statement timeout (anon 3 s);
edge_logs `rpc/catalog_set_sale_prices` — минали порции 1,3–2,8 s средно (до
6,6), паднали — 500 при 3,4–15 s, всеки опит различни порции. В базата след 4
опита: 2000 / 8000 / 14 000 / 81 806 реда по различни `sale_price_uploaded_at`,
1961 от 09.11, 141 без цена. Предположение (не е мерено): качването сменя
точно `sale_price_uploaded_at`, т.е. обновяването вече не е HOT и всеки ред
пише в шестте индекса (три GIN). Мерено: EXPLAIN като anon с rollback — 500
реда 172–206 мс, 2000 — 500 мс; скоковете на живо са с друг произход (GIN
pending list / autovacuum — предположение). Направено: admin.js — порции по
500 и до 3 опита на порция с пауза 1,5 s (claude/log/2026-12-04-vkp2-porcii-timeout.md).
Без миграция. Ако след това пак пада — датата на последното качване в
app_settings и индексът по `sale_price_uploaded_at` да падне (отделна задача).

**Проверка на живо 06.12.2026 — затворено** (сесия vkp2-zatvaryane): Тенчо качи VKP2 от админ в 21:50:05 (София); в базата 107 806 реда с един `sale_price_uploaded_at` (19:50:05 UTC), 102 артикула без цена след качването — не са във VKP2 или нямат валидна VKP0 цена за деня; файлът не е сверяван по код. edge_logs, POST `rpc/catalog_set_sale_prices`, 19:50:01–19:51:14 UTC: 214 × 200 (средно 267 мс, най-много 1645 мс) и 1 × 500 (3192 мс). Падналата порция е пратена пак автоматично — извод по времената (следващата заявка е ~1,6 s след края на падналата, паузата е 1,5 s); логът не свързва двете заявки. Логовете са непълни: 214 минали порции по 500 покриват най-много 107 000 реда при 107 806 обновени (нужни ≥ 216).
