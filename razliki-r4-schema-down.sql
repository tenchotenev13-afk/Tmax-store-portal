-- razliki-r4-schema-down.sql — rollback на razliki-r4-schema.sql (18.12.2026,
-- сесия razliki-r4). Пуска се ПОСЛЕДНО: първо git revert на комита на Р4 и
-- деплой на razliki-api от предишната версия (v7), иначе живата функция вика
-- rpc, която вече я няма → 500 при „Свържи“, „Развържи“ и „Приключи“.
-- Данни не се губят: функциите не държат състояние.
drop function if exists public.razliki_swap_link(jsonb, jsonb);
drop function if exists public.razliki_swap_unlink(uuid, text);
drop function if exists public.razliki_swap_close(uuid, text, jsonb);
