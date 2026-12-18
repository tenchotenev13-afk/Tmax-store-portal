-- store-today-left-data.sql
-- Тема „Какво остава за днес" (store_today_left) в bulletin-notify, v34.
-- Искане на Теодор 18.12.2026, решения на Тенчо 18.12.2026. САМО ДАННИ — без
-- нова таблица, колона или стойност на статус (ред в zhivko-opashka.md НЯМА;
-- кронът и редовете в notification_topics / notification_matrix не са схема).
--
-- Всеки ден по ЕДНО писмо на обект до ролите manager и sklad на обекта (без
-- info, kasa, регионалните — STL_ROLES в едж функцията): задачите от Бюлетина
-- със срок ДНЕС, още неотметнати за обекта, независимо от часа им — без
-- задачата на модула „Вечерен оборот" (linked_module 'oborot'; решение
-- 18.12, той си има вечерно писмо). Обект без нищо останало — без
-- писмо. Редът в матрицата (store / email) решава само дали темата праща имейл
-- — превключвателят в Администрация → Известия, както при store_open_items.
--
-- Темата е ИЗКЛЮЧЕНА (active = false) и с test_email. Включването за обектите
-- (active = true, test_email = null) е отделна стъпка след тестовото писмо
-- (claude/open/18-12-vecherno-obekt-vklyuchvane.md).
--
-- ЧАС: делник 16:50, събота и неделя 16:00. 16:50 не е на мрежата на крон 15
-- (*/15), затова темата е със СОБСТВЕНИ два крона, всеки с двата UTC кандидата
-- и проверка за часа в София (cron.timezone е GMT; София UTC+2 зимно / UTC+3
-- лятно):
--   store-today-left-weekday  '50 13,14 * * 1-5'  → 16:50 София
--   store-today-left-weekend  '0 13,14 * * 0,6'   → 16:00 София
-- Едното събуждане праща, другото дава 0 rows. В 13–14 UTC денят от седмицата
-- в UTC и в София е един и същ. Тялото {"topic_key":"store_today_left",
-- "scheduled":true}: при active = false функцията връща skipped, без да праща.
-- scheduled_time е 16:50 САМО за показване (модалът ✏️ в Известия не записва
-- дневна тема без час); isDue в функцията изрично не пуска темата от крон
-- 15 (STL_OWN_CRON). Официален празник в делник — 16:50 (по деня от
-- седмицата; решение за празниците няма).
--
-- Командата на кроновете се прави от командата на job 15
-- (bulletin-notify-every-15min) със замяна на тялото и добавено условие — така
-- Authorization заглавният ред (ключът) не е записан в този файл. Получената
-- команда (без ключа):
--   select net.http_post(
--     url := 'https://xiwkdiqqplgdcrkewgtv.supabase.co/functions/v1/bulletin-notify',
--     headers := '{"Content-Type":"application/json","Authorization":"Bearer <KEY>"}'::jsonb,
--     body := '{"topic_key":"store_today_left","scheduled":true}'::jsonb
--   )
--   where extract(hour from now() at time zone 'Europe/Sofia') = 16;

insert into public.notification_topics
  (key, label, description, schedule_type, weekdays, scheduled_time, active, test_email, sort_order)
values
  ('store_today_left',
   'Какво остава за днес',
   'Всеки ден следобед (делник 16:50, събота и неделя 16:00) по едно писмо на обект до управителя и склада на обекта (без инфо, каса и регионалните): задачите от Бюлетина със срок днес, които още не са отметнати — еднократни и постоянни, вкл. автоматичните (с таба, от който се отмятат). Влизат независимо от часа си; без задачата на модула „Вечерен оборот“ (той си има вечерно писмо). Без старите просрочени и без клиентските заявки. Обект без нищо останало не получава писмо. Часът е в собствен крон (делник 16:50, събота и неделя 16:00) — полето за час е само за показване и не го мени.',
   'daily', '{1,2,3,4,5,6,7}', '16:50', false, 'ten.tenev@temax.bg', 14);

insert into public.notification_matrix (topic_key, group_key, channel, scope)
values ('store_today_left', 'store', 'email', 'own_stores');

select cron.schedule('store-today-left-weekday', '50 13,14 * * 1-5',
  replace(replace((select command from cron.job where jobname = 'bulletin-notify-every-15min'),
    $b$body := '{}'::jsonb$b$, $b$body := '{"topic_key":"store_today_left","scheduled":true}'::jsonb$b$),
    ');', E')\n  where extract(hour from now() at time zone ''Europe/Sofia'') = 16;'));

select cron.schedule('store-today-left-weekend', '0 13,14 * * 0,6',
  replace(replace((select command from cron.job where jobname = 'bulletin-notify-every-15min'),
    $b$body := '{}'::jsonb$b$, $b$body := '{"topic_key":"store_today_left","scheduled":true}'::jsonb$b$),
    ');', E')\n  where extract(hour from now() at time zone ''Europe/Sofia'') = 16;'));

-- ROLLBACK
-- select cron.unschedule('store-today-left-weekday');
-- select cron.unschedule('store-today-left-weekend');
-- delete from public.notification_log where topic_key = 'store_today_left';
-- delete from public.notification_topics where key = 'store_today_left';
-- (редът в notification_matrix пада с каскадата —
--  notification_matrix_topic_key_fkey ... on delete cascade)
