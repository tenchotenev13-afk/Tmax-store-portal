-- grafik-dokumenti-schema.sql — Работен график: документ (болничен, отпуск) към отсъствие, етап 1
-- (решение на Тенчо 25.12.2026; сесия grafik-dokumenti-1). Rollback — в края на файла.
--
-- ПРИЛОЖЕНА 25.12.2026 (apply_migration grafik_dokumenti, версия 20261225135230); огледало — supabase/migrations/.
--
-- ЗАЩО: обектът прикачва документа в графика; отварят го обектът, регионалният на обекта, ТРЗ и admin.
-- Пътят е като в Каса: grafik-api doc_upload_url → PUT на подписан адрес → doc_register; четене — doc_url (300 сек.).
--
-- ПРАВА: медицински данни. grafik_documents — RLS включен, БЕЗ anon политики и без права за anon / authenticated;
-- достъп само през grafik-api (service ключ). Bucket-ът grafik-docs е частен, без нито една storage политика.
-- НЕ е в огледалото (grafik_* не са в tools/mirror-key/mirror-tables.txt), без права за mirror_reader.
-- ЗАВАРЕНИ ДАННИ (правило 9): нова празна таблица и нов празен bucket, нищо не се засяга.
--
-- Изпълнява се ПРЕДИ push-а и деплоя на grafik-api. apply_migration е една транзакция — без begin / commit.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('grafik-docs', 'grafik-docs', false, 15728640, '{image/jpeg,image/png,application/pdf}');

create table public.grafik_documents (
  id          uuid primary key default gen_random_uuid(),
  store_name  text not null,
  month       date not null check (extract(day from month) = 1),
  staff_id    uuid not null references public.grafik_staff(id),
  date_from   date not null,
  date_to     date not null,
  doc_type    text not null check (doc_type in ('bolnichen', 'otpusk', 'drugo')),
  file_path   text not null unique,
  file_name   text,
  file_size   int,
  mime        text,
  uploaded_by text,
  uploaded_at timestamptz default now(),
  check (date_from <= date_to and date_from >= month and date_to < (month + interval '1 month'))
);
create index grafik_documents_store_month on public.grafik_documents (store_name, month);

alter table public.grafik_documents enable row level security;
revoke all on public.grafik_documents from anon, authenticated;

comment on table public.grafik_documents is
  'Документи към отсъствия в графика (болничен, отпуск). Файлът — в частния bucket grafik-docs. Само през grafik-api; без anon политики.';
comment on column public.grafik_documents.month is 'Първо число на месеца (както grafik_months.month).';
comment on column public.grafik_documents.file_path is '<stores.id>/<ГГГГ-ММ>/<uuid>.<ext> — от сървъра; хранилището не приема кирилица в пътя.';

-- ── ROLLBACK (изпълнява се отделно; ПЪРВО — връщане на grafik.js и grafik-api) ──────────────────────────
-- Губят се редовете кой файл към кое отсъствие е. Bucket-ът се маха САМО ако е празен — иначе остава.
--   drop table if exists public.grafik_documents;
--   set local storage.allow_delete_query = 'true';
--   delete from storage.buckets b where b.id = 'grafik-docs'
--     and not exists (select 1 from storage.objects o where o.bucket_id = 'grafik-docs');
