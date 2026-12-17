-- razliki-r3a-schema-down.sql — rollback на razliki-r3a-schema.sql (17.12.2026,
-- сесия razliki-r3). Пуска се ПОСЛЕДНО: първо git revert на комита на Р3а и
-- деплой на razliki-api от предишната версия (иначе живата функция вика rpc,
-- която вече я няма → 500 при „Приключи“ и при решение по ред).
-- Данни не се губят: функциите не държат състояние.
drop function if exists public.razliki_line_route_close(uuid, jsonb);
drop function if exists public.razliki_line_resolve(uuid, jsonb, jsonb);
