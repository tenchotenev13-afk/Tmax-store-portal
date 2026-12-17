# 17.12 — grafik-smeni-crash

- Бъг на живо: „📆 График → 🕐 Смени и букви“ стоеше на „⏳ Зареждане...“ (`TypeError … reading '4'` в `E.lettersFor`).
- Причина: `1d4adc1a` (16.12, „работният свободен“) добави в `E.internalHours` четене на `E.lettersFor(P, hpd)`; `grShDefHours` (grafik.js) подава фалшив P само със `season` → ред от letter_map с `hours_per_day` ≠ 8 (4, 6, 7,5) гърми и чупи целия таб.
- Поправка (само grafik.js, `grShDefHours`): P с празни `map: {}` / `byHpd: {}`. Сивото (подразбирането) е същото като преди `1d4adc1a` — сверено 260 / 260 комбинации (13 букви × 4 вида ден × 5 договора) срещу `grafik-engine.js` от `1d4adc1a^`. grafik-engine.js — без промяна.
- Другите извикващи `internalHours` / `lettersFor` / `internalSet` — само вътре в grafik-engine.js с P от `E.prepare` (пълен); grafik-api не ги вика. Непълен P — само `grShDefHours`.
- Тест: `tests/grafik-shifts-hpd.test.js` (80 проверки, grafik-engine.js + grafik.js в реда от index.html, редове при `hours_per_day` 4 / '4' / 6 / '7.5' / null за Л, З1, З2, Н). Мутанти: оригиналът (същата TypeError), без byHpd, без map, договор винаги 8, неделя ≠ 7 — и петте хванати.
- Схема, едж функция, `zhivko-opashka.md` — без промяна. SHA — в комита.
