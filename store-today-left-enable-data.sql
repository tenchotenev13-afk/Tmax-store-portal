-- store-today-left-enable-data.sql
-- Включване на „Какво остава за днес" (store_today_left) за обектите — СЛЕД
-- тестовото писмо до Тенчо (claude/open/18-12-vecherno-obekt-vklyuchvane.md).
-- САМО ДАННИ. Отделно „давай". Кроновете вече са създадени от
-- store-today-left-data.sql; при active = false те връщат skipped.

update public.notification_topics
   set active = true, test_email = null
 where key = 'store_today_left';

-- ROLLBACK
-- update public.notification_topics
--    set active = false, test_email = 'ten.tenev@temax.bg'
--  where key = 'store_today_left';
