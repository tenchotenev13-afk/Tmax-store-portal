-- razliki-vrashtane-kam-sklad-schema.sql — Разлики: „↩️ Върнете към склада по
-- документ“ (02.12.2026, сесия razliki-vrashtane-kam-sklad; решение на Тенчо
-- 02.12.2026 — складът без наличност иска излишъкът да му се върне ПО
-- ДОКУМЕНТ, без физическо връщане).
--
-- Миграция 20261202140149 razliki_vrashtane_kam_sklad (приложена 02.12.2026).
-- Проверено след нея: CHECK-ът съдържа accepted / sap_done / no_stock /
-- sap_accepted / sent_back, convalidated = true, редове с невалидна стойност — 0;
-- stock_diff_store_done — с in ('return', 'send_back'), md5 на дефиницията
-- 83f0ef28… → e5455489…, SECURITY DEFINER и ACL (postgres, service_role) — без промяна.
--
-- Нови стойности (колоните са text):
--   stock_differences.warehouse_response — 'send_back' (без CHECK — нищо за
--     пипане в схемата);
--   stock_differences.store_response     — 'sent_back'. Тук ИМА CHECK
--     stock_differences_store_response_check (accepted / sap_done / no_stock /
--     sap_accepted) → сменя се със същото име + 'sent_back'.
--   Номерът на документа — в съществуващата return_order_number (при
--   междускладов ред не се ползва: 0 от 1974 реда, 0 в stock_returns, sync-ът
--   към „За връщане“ е само при type='return', а там type е null).
--
-- stock_diff_store_done (отмятането на задачата „Разлики“ в Бюлетина) —
--   клон 1 „складът отговори, обектът още не“ става in ('return','send_back'):
--   при „↩️ Върнете към склада“ ходът е на обекта. Огледало на
--   diffLineWaitsStore() в shared.js и копията в send-scheduled-report и
--   bulletin-notify — сменени в същия комит.
--
-- Правило 9 (02.12.2026): CHECK-ът само се РАЗШИРЯВА — нито един заварен ред
-- не става невалиден. Отворени междускладови return + no_stock: 36 (всички
-- излишък към Логистичен склад Търговище). 'send_back' / 'sent_back' в базата: 0.
--
-- Огледало (Живко): нови стойности на статус, без нова колона —
--   stock_differences.warehouse_response 'send_back',
--   stock_differences.store_response 'sent_back' (ред в zhivko-opashka.md).
--
-- ROLLBACK (минава само ако няма ред със store_response 'sent_back' —
-- иначе първо решение какво става с тях):
--   select count(*) from public.stock_differences where store_response = 'sent_back';  -- трябва 0
--   alter table public.stock_differences drop constraint stock_differences_store_response_check;
--   alter table public.stock_differences add constraint stock_differences_store_response_check
--     check (store_response = any (array['accepted'::text, 'sap_done'::text, 'no_stock'::text, 'sap_accepted'::text]));
--   + create or replace на stock_diff_store_done с d.warehouse_response in ('return')
--     (тялото по-долу с единствената разлика в този ред).

alter table public.stock_differences drop constraint stock_differences_store_response_check;
alter table public.stock_differences add constraint stock_differences_store_response_check
  check (store_response = any (array['accepted'::text, 'sap_done'::text, 'no_stock'::text, 'sap_accepted'::text, 'sent_back'::text]));

CREATE OR REPLACE FUNCTION public.stock_diff_store_done(p_store text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select not exists (
    /* 1. Складът е отговорил „връщане" (или „↩️ Върнете към склада по
          документ" — 'send_back', 02.12.2026), обектът още не. 'will_send' не
          влиза — стоката още не е тръгнала; NULL не влиза — чака СКЛАДА;
          store_response 'no_stock' вече е отговор, тоест ходът е на склада.
          'sent' / 'sent_sap' НЕ влизат (от 14.10.2026): стоката е на път,
          обектът може да отговори само „прието", когато тя пристигне.
          Категориите 'wrong_barcode' / 'similar_item' НЕ влизат (от
          14.10.2026): чакат ЦО (ZPACK/баркод). Стъпка 2 ще ги върне като
          „срещу обекта след отговор на ЦО". */
    select 1
      from stock_differences d
      join differences_reports r on r.id = d.report_id
     where r.store_name = p_store
       and not coalesce(r.reviewed, false)
       and r.direction = 'interstore'
       and d.warehouse_response in ('return', 'send_back')
       and d.store_response is null
       and coalesce(d.status, '') <> 'received'
       and coalesce(d.difference_category, '') not in ('wrong_barcode','similar_item')
    union all
    /* 2. Размяна, по която ходът е на обекта. И двете условия се искат —
          редът да е в НЕГОВА бланка И той да е съответната страна — точно
          както порталът пресича myMove с редовете на бланката.
          НЕПРОВЕРЕНО НА РЕАЛНИ ДАННИ: stock_diff_swaps е празна таблица
          (0 реда на 04.10.2026). Клонът е тестван само с fixture в
          транзакция. */
    select 1
      from stock_diff_swaps sw
      join stock_differences d
        on d.id = case when sw.status = 'linked' then sw.from_line_id else sw.to_line_id end
      join differences_reports r on r.id = d.report_id
     where r.store_name = p_store
       and not coalesce(r.reviewed, false)
       and r.direction = 'interstore'
       and ((sw.status = 'linked' and sw.from_store = p_store)
         or (sw.status = 'sent'   and sw.to_store   = p_store)));
$function$;
