Отворено: 04.12 · Кой чака: Code · Сесия: grafik-blanki
Затворено: 08.12 · Как: комитът „График: обобщение — ТРЗ вижда …“ — grafik-api v33 (ezbr c01ec9ab…, обратно четене байт в байт), handler.test.ts 162/162, grafik-ui 798/798, мутанти; Pages — в лога 2026-12-08-grafik-obobshtenie.

„📊 Обобщение (Excel)“ (`grafik.js` `grExportSummary`) няма настройка за печат: при печат от Excel излиза вертикално и се разкъсва на 4 листа (14 колони, „Извън нормата“ е 50 знака широка).

Да се добави `pageSetup` като на другите два файла (`grBuildTrzWorkbook` / `grBuildPresenceWorkbook`): A4 (`paperSize: 9`), `orientation: 'landscape'`, `fitToPage: true, fitToWidth: 1, fitToHeight: 0`, и `printTitlesRow: '3:3'` (заглавният ред на колоните), за да се повтаря на всяка страница.

Проверено 04.12: файлът, свален от портала (локално), отпечатан през Excel без промени → 4 страници; със същите настройки, зададени ръчно → 1 страница по ширина. Тест: в `tests/grafik-ui.test.js` (или отделен) — `ws.pageSetup` на обобщението.
