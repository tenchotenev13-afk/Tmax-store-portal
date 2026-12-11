# 11.12 — poll-skrit-tab

- Инцидент 11.12.2026: Supabase (на Nano) спря да отговаря в 09:22 и в 09:41 (PostgREST „Thread killed by timeout manager“); рестарт 09:36; Тенчо качи проекта Nano → Small в 09:53 (+$5,15/мес. за compute, общо ~$30 с Pro плана).
- Причина по логовете: пулсът `checkNewOrders()` (notifications.js, на 30 сек, ~8–10 REST заявки на цикъл — transport_orders, client_orders, loading_lists, loading_list_items, transfers, transfer_cargo, transfer_cargo_events) течеше и в СКРИТИ табове; пример — Козлодуй, 456 еднакви заявки към loading_list_items за 50 мин.
- Поправка (само `notifications.js`): ранен `return` при `document.hidden`; при връщане към видим таб — един цикъл веднага, не по-често от веднъж на 30 сек (`_pollLastRun` — времето на последния реален цикъл). Интервалът (30 сек), `_seenIds` / `_llWatermark` / `_tfWatermark` и известията — без промяна; пропуснатият цикъл не мести водния знак. Образец — `sdRefreshTabBadge()` в stock-differences.js.
- Тест `tests/notif-hidden-tab.test.js` (22 проверки, в `TESTS`); мутации: 5 от 6 го събарят, 1 еквивалентна (описана в хедъра). Три стари теста (notifications-poll, co-fulfiller, co-new-for-fulfiller) — изрично видим таб, защото jsdom без pretendToBeVisual е „скрит“.
- Няма схема, няма миграция, няма едж функция, няма ред за Живко.
- Отворени: `11-12-product-catalog-bavni`, `11-12-supabase-micro-obratno`, `11-12-supabase-pismo-natovarvane`.
