-- store-today-left-vsichki-data.sql
-- Описанието на „Какво остава за днес" (store_today_left) след v35 на
-- bulletin-notify: писмото тръгва до ВСИЧКИ обекти. Сменя САМО едно изречение
-- в notification_topics.description. САМО ДАННИ, без схема. Прилага се с
-- apply_migration СЛЕД деплоя на v35, след отделно „давай".
-- Изречението го няма (или темата) → грешка, нищо не се записва.

do $$
declare n int;
begin
  update public.notification_topics
     set description = replace(description,
       'Обект без нищо останало не получава писмо.',
       'Обект без незавършени задачи също получава писмо — с ред „✅ Няма незавършени задачи за днес — всичко е отметнато.“')
   where key = 'store_today_left'
     and position('Обект без нищо останало не получава писмо.' in description) > 0;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'store_today_left: очакван 1 ред, засегнати %', n;
  end if;
end $$;

-- ROLLBACK
-- update public.notification_topics
--    set description = replace(description,
--      'Обект без незавършени задачи също получава писмо — с ред „✅ Няма незавършени задачи за днес — всичко е отметнато.“',
--      'Обект без нищо останало не получава писмо.')
--  where key = 'store_today_left';
