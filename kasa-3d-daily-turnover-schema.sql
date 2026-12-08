-- Каса, етап 3д за daily_turnover (07.12.2026, сесия kasa-3d-daily-turnover)
-- Точката: claude/open/02-12-kasa-3d-daily-turnover.md (решение 6 от 02.12.2026,
-- claude/kasa-api-dizajn.md т.8.4).
--
-- Публичният ключ (anon / authenticated) губи всички права върху
-- daily_turnover. Вечерният оборот се чете и пише само през kasa-api
-- (service ключ, етап 3в — oborot_save / oborot_edit; 3г — range/day).
-- send-oborot-report чете със service ключа; огледалото — с mirror_reader.
--
-- Сверено преди миграцията (07.12.2026):
--   * edge_logs 04–06.12: всички POST към /rest/v1/daily_turnover са от
--     kasa-api (sb_secret_…), GET — kasa-api, send-oborot-report (sb_secret_…)
--     и TemaxMirrorSync (mirror_reader); 0 заявки с публичния ключ;
--   * браузърът: 0 sbGet/sbPost/sbPatch/fetch към daily_turnover;
--   * pg_proc: 0 функции, чийто текст съдържа daily_turnover; 0 изгледа;
--     крон 14 вика send-oborot-report (service ключ).
--
-- Права ПРЕДИ (точно това връща rollback-ът):
--   таблица:  anon=awm, authenticated=awm   (INSERT, UPDATE, MAINTAIN)
--   колона id: anon=r, authenticated=r      (SELECT (id))
-- Не се пипат: postgres, service_role, mirror_reader (SELECT + политика
-- mirror_reader_select). Политиката anon_all_daily_turnover остава — без
-- права по таблицата тя не дава нищо; махането ѝ е отделно решение.
-- Ред за Живко няма: нова таблица / колона / статус няма, огледалото чете
-- с mirror_reader (tools/mirror-key/mirror-tables.txt).

revoke all on public.daily_turnover from anon, authenticated;
revoke select (id) on public.daily_turnover from anon, authenticated;
