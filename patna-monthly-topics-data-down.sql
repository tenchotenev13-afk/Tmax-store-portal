-- patna-monthly-topics-data-down.sql — rollback на patna-monthly-topics-data.sql.
-- Първо patna-monthly-cron-schema-down.sql. Изключенията падат с каскадата по topic_key.
-- Маркерите в notification_log остават нарочно: върнат ли се темите, писмо не тръгва втори път.
-- Заключените месеци не се пипат — отваря ги admin (reopen_month).
delete from public.notification_topics where key in ('patna_monthly', 'patna_remind') returning key;
