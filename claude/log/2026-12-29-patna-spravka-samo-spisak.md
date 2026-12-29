# 29.12 — 29-12-patna-spravka-samo-spisak

- „Пътна книжка“: чуждите книжки („Справка“, `list` на чужда кола, `report`) вижда само списъкът `patna_viewers` (Лидия Василева, Тенчо). Ролята admin вече не дава достъп: `canViewAll` в `patna-api/handler.ts` = само `repo.isViewer`. `reopen_month` остава за admin.
- Текстът при отказ е един — „Нямате достъп до справката за пътните книжки.“ — в `patna-api` (`report`; беше „…до отчета за пътните книжки.“) и във вградената справка (`patna/patna.js`; беше „Нямате право да виждате справката.“).
- `history.js` — само коментар: бутонът „🚗 Пътни книжки“ и досега зависеше единствено от `can_view_all`.
- Преди промяната: живата `patna-api` v7 (`ezbr_sha256` `814d265f…97b5`) = репото 6/6. Rollback — повторен деплой на `patna-api` от `6dc28412`.
- Пакет: 711 теста — 701 минаха в пълния; `patna-schema` падна заради името на таблицата в коментар в `history.js`, поправен; той и 9-те непуснати минаха отделно.
- Тест `patna-spravka-spisak.test.js`; мутации 4 от 4 падат (върнат admin, махнат `isViewer`, `report` и `list` без проверка). Обновени: `patna-embed`, `patna-page`, deno `patna-api/handler.test.ts`.
- Излязло извън задачата: `patna-monthly` с `test:true` праща на всеки admin отчета за всички коли — `claude/open/29-12-patna-monthly-test-admin.md`.
- Без схема и миграция, без ред за Живко. Масово триене: няма.
- Push 29.12, 10:34 UTC: `560b76a2`. Живите `history.js` и `patna/patna.js` = комита (с и без `?cb=`), Actions `test` — success, `portal_version` = 2026-12-29T10:55:32Z.
- Деплой 29.12, 11:26 UTC: `patna-api` от `560b76a2`, брояч 7 → 8 (в README — версия 7), `ezbr_sha256` `be58be09…fb84`; обратно четене 6/6; без пропуск → 401. Остава проверка с истински акаунти: `claude/open/29-12-patna-spravka-spisak-puskane.md`.
