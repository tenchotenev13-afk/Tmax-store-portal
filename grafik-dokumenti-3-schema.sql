-- grafik-dokumenti-3-schema.sql — Работен график: документ „обработен“ от ТРЗ, етап 3
-- (решение на Тенчо 26.12.2026; сесия grafik-dokumenti-3). Rollback — в края на файла и в _down файла.
--
-- ПРИЛОЖЕНА 26.12.2026 (apply_migration grafik_dokumenti_3, версия 20261226212017); огледало — supabase/migrations/.
--
-- ЗАЩО: ТРЗ отбелязва кой документ е обработил; след това обектът не може да го изтрие, а в „🏬 Обекти“ се броят
-- необработените и обработените. processed_at NULL — необработен; двете се пишат и се чистят заедно (grafik-api doc_process).
-- Само nullable колони без default: заварените редове остават валидни (правило 9), а grafik-api v70 изброява колоните си
-- и не ги чете.
--
-- ПРАВА: без промяна — таблицата е с RLS, без политики и без права за anon / authenticated / mirror_reader.
--
-- Изпълнява се ПРЕДИ деплоя на grafik-api (новата версия чете колоните). apply_migration е една транзакция — без begin / commit.

alter table public.grafik_documents
  add column processed_by text,
  add column processed_at timestamptz;

comment on column public.grafik_documents.processed_by is 'Кой от ТРЗ / admin е отбелязал документа „обработен“; NULL — необработен.';
comment on column public.grafik_documents.processed_at is 'Кога е обработен; NULL — необработен. Обработен документ го трие само admin (grafik-api).';

-- ── ROLLBACK (изпълнява се отделно; ПЪРВО — връщане на grafik.js и grafik-api) ──────────────────────────
-- Губи се кой документ е обработен; документите, файловете и статусите от етап 2 остават.
--   alter table public.grafik_documents
--     drop column if exists processed_by, drop column if exists processed_at;
