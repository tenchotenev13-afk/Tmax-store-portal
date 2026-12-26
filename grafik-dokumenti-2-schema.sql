-- grafik-dokumenti-2-schema.sql — Работен график: документ с дати — нанасяне в графика и предложение до ТРЗ, етап 2
-- (решение на Тенчо 25.12.2026; сесия grafik-dokumenti-2). Rollback — в края на файла.
--
-- ПРИЛОЖЕНА 25.12.2026 (apply_migration grafik_dokumenti_2, версия 20261225215513); огледало — supabase/migrations/.
--
-- ЗАЩО: документът носи какво е станало с графика — нанесен в черновата, чака ТРЗ, приет, отказан (с причина) —
-- и видима бележка, когато графикът не съвпада с него. Само nullable колони: заварените редове остават валидни (правило 9;
-- към 25.12.2026 таблицата е празна), а grafik-api v67 изброява колоните си и не ги чете.
--
-- ПРАВА: без промяна — таблицата е с RLS, без политики и без права за anon / authenticated / mirror_reader.
--
-- Изпълнява се ПРЕДИ деплоя на grafik-api (новата версия чете колоните). apply_migration е една транзакция — без begin / commit.

alter table public.grafik_documents
  add column apply_state   text check (apply_state in ('applied', 'pending_trz', 'accepted', 'rejected')),
  add column applied_days  jsonb,
  add column reviewed_by   text,
  add column reviewed_at   timestamptz,
  add column reject_reason text,
  add column mismatch_note text,
  add constraint grafik_documents_reject_reason check (apply_state is distinct from 'rejected' or btrim(coalesce(reject_reason, '')) <> '');

comment on column public.grafik_documents.apply_state is
  'NULL — само прикачен; applied — нанесен в черновата; pending_trz — предложение до ТРЗ; accepted / rejected — решението на ТРЗ.';
comment on column public.grafik_documents.applied_days is
  '[{staff_id, day, was, now}] — клетките: в черновата — букви, в предложението — официални кодове.';
comment on column public.grafik_documents.mismatch_note is 'Видимата бележка „графикът не съвпада“; NULL — съвпада.';

-- ── ROLLBACK (изпълнява се отделно; ПЪРВО — връщане на grafik.js и grafik-api) ──────────────────────────
-- Губят се статусите и причините; документите, файловете и поправките в официалния остават.
--   alter table public.grafik_documents
--     drop constraint if exists grafik_documents_reject_reason,
--     drop column if exists apply_state, drop column if exists applied_days, drop column if exists reviewed_by,
--     drop column if exists reviewed_at, drop column if exists reject_reason, drop column if exists mismatch_note;
