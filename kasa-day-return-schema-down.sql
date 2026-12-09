-- kasa-day-return-schema-down.sql — rollback на kasa-day-return-schema.sql (етап 3а-3).
-- ПРЕДИ него: kasa-api върнат на версия без day_return (иначе вика липсваща
-- функция — „↩ Върни за корекция“ дава 500) и kasa-docs.js — на връщането
-- през REST (sbPatch към трите таблици). Данни не се губят: функцията не
-- пази нищо свое.

begin;
drop function public.kasa_day_return(jsonb);
commit;
