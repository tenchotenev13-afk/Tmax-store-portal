# 22.12 — anon-dostap-opis

- `resend-email`, `portal-push` и `send-oborot-report` проверяват кой ги вика (нов `supabase/functions/_shared/caller.ts`): service ключ, пропуск от входа или `x-cron-key`. `sendEmail`, `osSend` и `whoEdgeCall` пращат пропуска; 401 → модалът „Сесията изтече“ и същата заявка още веднъж (`edgeWithReauth`, `shared.js`).
- Часът на крон 14 в `send-oborot-report` се смята по Europe/Sofia (Intl), не по UTC: 20:45 = 18:45 UTC зимно, 17:45 UTC лятно — в теста, с границите 19:59 / 20:00 / 20:59 / 21:00.
- Другите едж функции викат `resend-email` с един и същ service ключ (`function_edge_logs`, 22.12: 111 заявки, 1 ключ) — писмата по разписание не се променят.
- Тест: нов `tests/edge-caller-check.test.js` (реалните функции във vm + порталът в jsdom); 11 мутанта — всички падат. Пълен пакет преди комита: 660 теста, 37398 проверки, exit 0.
- Ред на пускане (Тенчо 22.12): комит → деплой → push → `portal_version`, всяко с отделно „давай“. Деплой към комита — няма.
- Схема, миграция и крон — без промяна; нов ред в опашката на Живко няма.
- Остава: `22-12-povikvasht-stapka-2`, `-stapka-3`, `-ostanali-5`, `22-12-svodka-2045-na-2312`.
