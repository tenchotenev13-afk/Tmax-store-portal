-- patna-monthly-topics-data.sql — „Пътна книжка“, етап 3 (26.12.2026, сесия patna-etap3).
-- САМО ДАННИ: две теми за „Кой какво получава“ и един получател. Няма нова таблица, колона или
-- стойност на статус → ред за огледалото (zhivko-opashka.md) НЯМА. Масово триене: няма.
-- Пуска се СЛЕД деплоя на patna-monthly и ПРЕДИ patna-monthly-cron-schema.sql; отделно „давай“.
-- Rollback: patna-monthly-topics-data-down.sql.
-- Пуснато на 26.12.2026 (execute_sql, една транзакция); описанията в базата = файла (md5).
--
-- Получателят на отчета се сменя от Администрация → Известия → Изключения („включва“ на
-- patna_monthly), не от кода. Напомнянето отива до собственика на колата; „изключва“ на
-- patna_remind го спира за човек. Разписанието е в собствените кронове: weekdays и
-- scheduled_time са празни, за да не пуска темите bulletin-notify (крон 15).
insert into public.notification_topics (key, label, description, schedule_type, active, sort_order) values
  ('patna_monthly', 'Пътни книжки — месечен отчет',
   'На 10-о число в 09:00: неподадените коли за миналия месец (активните и неактивните със записи) се заключват автоматично и тръгва писмо с Excel до изключенията „включва“ на тази тема. Отключва само администратор. Без получател нищо не се заключва.',
   'manual', true, 70),
  ('patna_remind', 'Пътни книжки — напомняне',
   'На 1-во и 5-о число в 09:00: писмо до човека, на когото е активна кола с неподаден минал месец — км, дни и дупки. Подаден месец — без писмо. „Изключва“ го спира за този човек.',
   'manual', true, 71);

insert into public.notification_overrides (user_email, topic_key, mode, channel, scope, note) values
  ('l.vasileva@temax.bg', 'patna_monthly', 'include', 'email', 'all', 'Месечният отчет за пътните книжки — решение на Тенчо от 26.12.2026.');

select t.key, t.active, o.user_email, o.mode from public.notification_topics t
  left join public.notification_overrides o on o.topic_key = t.key where t.key in ('patna_monthly', 'patna_remind') order by 1;
