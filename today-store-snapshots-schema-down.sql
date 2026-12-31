-- Rollback на today-store-snapshots-schema.sql. ТРИЕ събраните снимки: има ли редове — първо износ.
-- Преди него today.js трябва да е върнат; иначе „Днес“ работи, но всеки запис на снимка пада тихо (console.error).
-- Над праговете на огледалото (50+ реда) — ред в „Предупреждение за масово триене“ и изчакване на „изпратих“ от Тенчо.
-- След него: today_store_snapshots се маха от tools/mirror-key/mirror-tables.txt и от LATER в tests/mirror-reader-all.test.js.
drop table public.today_store_snapshots;
