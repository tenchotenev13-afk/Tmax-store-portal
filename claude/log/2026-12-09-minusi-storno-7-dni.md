# 09.12 — minusi-storno-7-dni

- Сигнал: писмо на Миглена Павлова 09.12 („Re: колегите не го виждат“) — карето „⚠ Сторно преди минуса (956 преди 955)“ няма срок: днес 14 реда, най-старият 955 от 21.10, и расте. Решение на Тенчо 09.12 (т.1–5).
- `minusi.js`: `mnBodyHtml` подава на `mnOverHtml` за обекта само `mnEarlyRecent(calc.early)` — 955 с `posting_date` ≥ today() − 6 (местна дата, `mnAddDays`); офисът (`mnIsCO`) — целия `calc.early`. Свръхсторното — без промяна. `calc.early` не се реже. Функции 162 → 163.
- grep: `calc.early` / `_early` / `mnOverHtml` се четат само в `minusi.js` (today.js, report.js, bulletin.js, `supabase/functions/` — 0).
- Тест `tests/minusi-storno-7-dni.test.js` — 29 проверки, закован часовник (TZ Europe/Sofia, 00:30 местно = UTC предния ден); мутации 4/4 (без филтъра; филтърът и за офиса; граница −7; дата по UTC). `minusi-svrahstorno-gore.test.js` — двойката 17279 е с дати спрямо днес (вчера / преди 2 дни) — по новото правило октомврийската вече не е в карето на обекта. `minusi.test.js` §12: обектът с 17279 (21.10) — без карта (`#mn-over` го няма), ⚠ на реда остава; admin — както преди. Пълен `npm test` върху 2dbbc894: 594 теста, exit 0.
- Rollback: `git revert` на комита. Без схема, без данни, без ред за Живко.
