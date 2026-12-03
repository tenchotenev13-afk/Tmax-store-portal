# 03.12 — razliki-registar-kontroling

- **`sdPaCanWrite()`** (stock-differences.js) приема и групата `controlling` (решение на Тенчо 03.12, писмо на Цветелина Тенева 03.12 „Разлики от доставчик – Проблемни артикули“): „➕ В регистъра“ от ред „грешен баркод“, „➕ Нов запис“, ✏️, „✅ Затвори“. Логистичен склад — пак не. В базата 03.12 в `controlling` са Цветелина Тенева и Миглена Павлова (и двете admin).
- Ред от доставчик след запис в регистъра остава отворен; блокът „✅ Приключи реда с това указание“ не е пипан (`sdPaCloseCandidates` → `sdCanCloseInterstore`, само междускладов). Grep: друго място с пряка проверка на `razliki_co` / `razliki_barcode` за писане в `problem_articles` няма (bulletin.js и minusi.js само четат).
- Тест `tests/razliki-registar-kontroling.test.js` (61 проверки; мутанти 3/3: без controlling → 9 ❌, и складът → 3 ❌, блокът и на доставчик → 7 ❌). Функции в stock-differences.js: 460 → 460.
- Rollback: в `sdPaCanWrite()` да се махне ` || g.indexOf('controlling') >= 0` (един ред) и коментарът над него. Без схема, без ред за Живко, без промяна по известия и групи.
- Комит / push — чакат „давай“ от Тенчо.
