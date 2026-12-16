Отворено: 16.12 · Кой чака: Тенчо · Сесия: razliki-mo1b

- **Разлики между обекти — пълен кръг на живо (МО1а + МО1б)**, след push-а на МО1б и `portal_version`:
  1. Търговище (manager или sklad) подава „↔️ Между обекти“ с изпращач извън ключа (напр. Враца) и с изпращач в ключа (Сливен) — `report_submit` за `between_stores`; push + имейл до manager + sklad на изпращача.
  2. Изпращачът (Враца — извън ключа) вижда бланката в подтаба и отговаря — `bs_sender_respond`; push до получателя (без имейл).
  3. Получателят — „✅ Прието“ / „📄 Изписано“ — `bs_receiver_confirm` → `razliki_bs_line_close` (редът `received`, бланката `reviewed` при последния ред); push до изпращача.
  4. Втори ред: изпращачът — „Не съм съгласен“ с коментар → ескалиран веднага; имейл + push до регионалните на двата обекта + `controlling`. Офисът — „✅ Приключи“ с коментар → `bs_close` → `razliki_bs_line_close`; push до двата обекта.
  5. В базата: `sender_response*`, `receiver_confirm*`, `escalated_at`, `completed_*`, `resolution_comment`, audit `diff_line_response` / `diff_line_status`; `email_pending` на бланката — не вдигнат.
  6. Excel от „Решени редове“ на офиса — четирите нови колони.
  Проверката с `confirm()` не важи тук (бутоните са без confirm); имейлите — в пощата на получателите.
