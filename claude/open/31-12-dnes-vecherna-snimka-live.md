Отворено: 31.12 · Кой чака: Code · Сесия: dnes-vecherna-snimka

- След първия вечерен отчет с v88 (21:00) — SQL върху `today_store_snapshots` за деня: 18 обекта с `pct_source` 'report', `updated_at` след 21:00, чакащите (`pend_*`, `oldest_pending`) същите като преди отчета; складовете и Сервиз Троян — null.
- Отворен „Днес“ след 21:00 → процентът и `pct_source` не се сменят, чакащите се обновяват; редът за деня в `report_snapshots` също остава.
- Липсват ли редове: логът на функцията, `reportSaveStoreSnapshots`.
