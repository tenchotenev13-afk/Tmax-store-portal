-- patna-monthly-cron-schema.sql — двата крона на patna-monthly (26.12.2026, сесия patna-etap3).
-- СЛЕД деплоя на функцията и patna-monthly-topics-data.sql; отделно „давай“.
-- Rollback: patna-monthly-cron-schema-down.sql. Ред за огледалото НЯМА (само крон).
-- Миграция patna_monthly_cron, версия 20261226204657, приложена 26.12.2026 (apply_migration): крон 38 и 39,
-- сверени в cron.job; командата им = тази на weekly-routed-report с трите замени.
--
-- 09:00 българско време: два UTC часа + проверка в командата (CLAUDE.md, „Схемни промени“);
-- едното събуждане праща, другото дава 0 rows. Зимно 07 UTC, лятно 06 UTC; денят в UTC и в София
-- в тези часове е един и същ.
--   patna-report-10th  '0 6,7 10 * *'   → {"mode":"report"}   всеки месец, и в почивен ден
--   patna-remind-1-5   '0 6,7 1,5 * *'  → {"mode":"remind"}
-- Функцията приема публичния ключ само с точно това тяло, в този ден и час
-- (cronWindow в handler.ts): мести ли се часът тук, мести се и там.
--
-- Командата се прави от тази на weekly-routed-report (крон 16, с timeout 60 с), затова ключът
-- от Authorization не е записан тук. Проверките спират миграцията, ако замяната не е станала.
do $mig$
declare
  src text := (select command from cron.job where jobname = 'weekly-routed-report');
  cmd text;
  j   record;
begin
  if src is null then raise exception 'няма крон weekly-routed-report'; end if;
  for j in select * from (values
      ('patna-report-10th', '0 6,7 10 * *', 'report'),
      ('patna-remind-1-5', '0 6,7 1,5 * *', 'remind')) as x(name, schedule, mode)
  loop
    cmd := replace(src, '/functions/v1/send-routed-report', '/functions/v1/patna-monthly');
    cmd := replace(cmd, $b$body := '{}'::jsonb$b$, format($b$body := '{"mode":"%s"}'::jsonb$b$, j.mode));
    cmd := replace(cmd, $h$'Europe/Sofia') = 8$h$, $h$'Europe/Sofia') = 9$h$);
    if position('/functions/v1/patna-monthly' in cmd) = 0 or position('"mode":"' || j.mode || '"' in cmd) = 0
       or position($h$'Europe/Sofia') = 9$h$ in cmd) = 0 or position('send-routed-report' in cmd) > 0 then
      raise exception 'командата на % не се сглоби', j.name;
    end if;
    perform cron.schedule(j.name, j.schedule, cmd);
  end loop;
end
$mig$;
