# 22.12 — storno-prichina-kolonite

- История → Сторно бележки (`history.js`): колоните „Вид“, „Кл. заявка“ и
  „№ рекламация“ са махнати; видът и номерата са в клетката „Причина“
  (`stornoReasonCellHtml` от kasa.js), празно → „—“. Колони: 11 (admin /
  accounting) и 10 (останалите), colspan по тях, ширините — сбор 100%.
  Бутонът „↩ Върни за коментар“ се пренася на редове.
- Мерено в браузър с истински имена на артикули (admin): преди — таблицата
  излиза от картата с 440px при 1280 и 520px при 1200; сега — 0 при 1200,
  1265, 1280, 1366 и 1920. Правило за `#h-storno-card` в index.html не
  потрябва; `.tbl-compact` не е пипан. Excel — без промяна. Печатът
  (`printHistoryReport`) има собствен HTML и не включва сторната.
- „Причина (коментар на обекта) *“ е задължителна при нова бележка и ✏️:
  `submitStornoForm` (червен toast) и kasa-api `storno_save` (`needStornoFields`
  → 400 „Липсва причина.“). Друг път за запис няма: `kasa_storno` се пише само
  от service_role, през RPC `kasa_storno_save`; `storno_return` /
  `storno_resubmit` не пипат `reason`.
- Заварените без причина (499, от тях 219 с дата от декември) остават — по
  решение; причина се иска чак при ✏️.
- Тестове: `kasa-etap3b1b-storno-reason.test.js` (92), `history-subtabs`,
  `kasa-etap3b1-storno-writes`, `storno-no-age-limit` — по новото правило; deno `handler.test.ts`
  (119). Мутации 7/7 убити (списъкът — в хедъра на теста).
- Без промяна на схемата: няма `*-schema.sql`, няма rollback SQL, няма ред за
  Живко.
- Код `d783886a` (преди rebase `310acb1c`). Деплой на kasa-api през CLI от
  `310acb1c` — същите файлове (22.12, 18:03 UTC) →
  брояч 13, `ezbr_sha256` 9fe5a525…dcb9. Преди деплоя живата (брояч 12) = репото
  байт в байт; обратно четене 6/6; проба без пропуск → 401 `session_expired`.
- Push `89417c65` (22.12, 18:10 UTC). Pages сверен байт в байт за `kasa.js` и
  `history.js` (с `?cb=` и без, 18:11 и 18:31 UTC). `portal_version` =
  `2026-12-22T18:31:44Z` (updated_by `push 89417c65`).
