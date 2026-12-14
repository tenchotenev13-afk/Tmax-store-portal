-- Каса, етап 3д за ПОС отчетите, Главна каса, Равнение и Сторно
-- (14.12.2026, сесия zatvaryane-3d-14-12).
-- ПРИЛОЖЕНА 14.12.2026 (apply_migration kasa_3d_reports, версия 20261214064011).
-- Точката: claude/open/26-11-kasa-etap3-zapisi.md т.4 и т.10; образец —
-- kasa-3d-daily-turnover-schema.sql (07.12.2026).
--
-- Публичният ключ (anon / authenticated) губи всички права върху петте
-- таблици — и записа (INSERT / UPDATE), и колонния SELECT от етап 2.
-- Записват и четат само kasa-api (service ключ: report_* / glavna_* /
-- zoborot_* / day_* / storno_*; RPC kasa_storno_save, kasa_day_return) и
-- send-scheduled-report; огледалото — с mirror_reader.
--
-- Сверено преди миграцията (14.12.2026, MCP — само четене):
--   * edge_logs 24 ч към петте: браузър (Mozilla) — 0 заявки изобщо (0 GET,
--     0 POST / PATCH / DELETE); Deno — GET / POST 201 / PATCH 204;
--     TemaxMirrorSync — GET 200. Чатът: 0 записа от браузър 09.12–14.12.
--   * браузърният код: всяко четене е през kasa-api (kasaDayGet →
--     kasaApiDay; report.js — kq → reportKasaReader → report_rows);
--     0 sbGet/sbPost/sbPatch/sbDelete и 0 URL /rest/v1/<таблица> към петте.
--     Затова колонният SELECT (id; date, id, status, store_name) пада.
--   * pg_proc: kasa_storno_save, kasa_day_return — EXECUTE само за
--     postgres / service_role; perform_daily_backup — DEFINER, само
--     service_role. Тригер kasa_reports_strip_dash — без значение за правата.
--   * RLS включен на петте; политиките anon_all_* (и anon_all_storno /
--     anon_all_storno_items — to public) остават: без права по таблицата
--     не дават нищо; махането им е отделно решение (както при daily_turnover).
--
-- Права ПРЕДИ (точно това връща rollback-ът, kasa-3d-reports-schema-down.sql):
--   kasa_reports:      anon / authenticated = aw;  колона id = r
--   kasa_glavna:       anon / authenticated = aw;  колони date, id, status, store_name = r
--   kasa_zoborot:      anon / authenticated = aw;  колони date, id, status, store_name = r
--   kasa_storno:       anon / authenticated = aw;  колона id = r
--   kasa_storno_items: anon / authenticated = нищо (от етап 2) — редът тук е
--                      за пълнота, не променя нищо.
-- MAINTAIN — няма от 09.12 (maintain-revoke-schema.sql); D / x / t — няма.
-- Не се пипат: postgres, service_role, mirror_reader (SELECT + политика
-- mirror_reader_select). Ред за Живко няма — само права.

revoke all on public.kasa_reports from anon, authenticated;
revoke all on public.kasa_glavna from anon, authenticated;
revoke all on public.kasa_zoborot from anon, authenticated;
revoke all on public.kasa_storno from anon, authenticated;
revoke all on public.kasa_storno_items from anon, authenticated;
revoke select (id) on public.kasa_reports from anon, authenticated;
revoke select (date, id, status, store_name) on public.kasa_glavna from anon, authenticated;
revoke select (date, id, status, store_name) on public.kasa_zoborot from anon, authenticated;
revoke select (id) on public.kasa_storno from anon, authenticated;
