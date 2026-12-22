Отворено: 01.11 · Кой чака: Code · Сесия: loading-live-closed
Затворено: 22.12 · Как: двете заявки са sbGet без limit= — от sbget-autopage страницират сами (order=id.asc / position.asc,id.asc), tests/sbget-autopage.test.js

- **Заявки към loading_list_items без граница, под лимита 1000 към 30.10 — не са поправени.** Пренесено от `closed/30-10-loading-limit-1000-live.md`. `transfers.js:618` — редовете на последните 20 листа на склада за „Връзки" (679 в Добрич, теоретично до ~2100); `notifications.js:430` — неполучените редове за банера (330 общо при глобален профил). Ако растат — същата поправка като в b4cdfdb (`sbGetAll` + `id.asc` + toast при `.partial`).
