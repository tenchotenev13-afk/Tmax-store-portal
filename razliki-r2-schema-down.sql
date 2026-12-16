-- razliki-r2-schema-down.sql — rollback на razliki-r2-schema.sql (16.12.2026,
-- сесия razliki-r2). ПРЕДИ това: деплой на razliki-api версия 1 (Р1) или
-- git revert на браузъра — иначе действията D6 / D7 / D24 връщат 500.
drop function if exists public.razliki_line_receive(uuid, jsonb);
drop function if exists public.razliki_report_delete(uuid);
