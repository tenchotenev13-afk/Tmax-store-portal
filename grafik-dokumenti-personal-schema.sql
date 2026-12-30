-- grafik-dokumenti-personal-schema.sql — Работен график: документи на персонала (трудов договор, допълнително
-- споразумение, прекратяване, друго) — към човека, не към отсъствие
-- (решения на Тенчо 30.12.2026; сесия grafik-dokumenti-personal).
-- Миграция grafik_staff_documents, версия 20261230143146, приложена и проверена 30.12.2026. Rollback — grafik-dokumenti-personal-schema-down.sql.
--
-- ЗАЩО ОТДЕЛНА ТАБЛИЦА: в grafik_documents месецът и периодът са задължителни, а doc_list чете по обект и месец — старият
-- екран би показал договорите сред отсъствията.
--
-- ФАЙЛЪТ е в същия частен bucket grafik-docs (без storage политики), в папка <stores.id>/staff/ — извън папките по месеци,
-- за да не го брои „файлове без запис“ на отсъствията.
--
-- processed_at NULL — нов за ТРЗ; двете колони се пишат и се чистят заедно. Качен от ТРЗ е обработен веднага.
-- ON DELETE RESTRICT: служител с документи не се изтрива заедно с тях. Колко се пазят — не е решено; автоматично триене няма.
--
-- ПРАВА: договорите носят ЕГН и заплата. RLS включен, БЕЗ политики; revoke all от public, anon, authenticated; БЕЗ grant за
-- mirror_reader (както grafik_documents и grafik_staff_salary — „Работен график“ не е в огледалото). Само през grafik-api.
--
-- ЗАВАРЕНИ ДАННИ (правило 9): таблицата е нова — 0 засегнати реда. Масово триене: няма.
-- Изпълнява се ПРЕДИ деплоя на grafik-api и push-а. apply_migration е една транзакция — без begin / commit.

create table public.grafik_staff_documents (
  id                uuid primary key default gen_random_uuid(),
  store_name        text not null,
  staff_id          uuid not null references public.grafik_staff(id) on delete restrict,
  doc_type          text not null,
  doc_date          date not null,
  note              text,
  file_path         text not null,
  file_name         text not null,
  file_size         int not null,
  mime              text not null,
  uploaded_by       text not null,
  uploaded_by_email text not null,
  uploaded_at       timestamptz not null default now(),
  processed_by      text,
  processed_at      timestamptz,
  constraint grafik_staff_documents_file_path_key unique (file_path),
  constraint grafik_staff_documents_type_check check (doc_type in ('dogovor', 'sporazumenie', 'prekratyavane', 'drugo')),
  constraint grafik_staff_documents_processed_check check ((processed_by is null) = (processed_at is null))
);

create index grafik_staff_documents_store_idx on public.grafik_staff_documents (store_name, uploaded_at);
create index grafik_staff_documents_staff_idx on public.grafik_staff_documents (staff_id);
create index grafik_staff_documents_open_idx on public.grafik_staff_documents (uploaded_at) where processed_at is null;

alter table public.grafik_staff_documents enable row level security;
revoke all on table public.grafik_staff_documents from public, anon, authenticated;

comment on table public.grafik_staff_documents is 'Документи на персонала (договор, споразумение, прекратяване). Файлът — в частния bucket grafik-docs. RLS без политики; без anon / authenticated / mirror_reader; само през grafik-api (30.12.2026).';
comment on column public.grafik_staff_documents.doc_date is 'В сила от; при prekratyavane — последният ден на работа (както grafik_staff.left_on).';
comment on column public.grafik_staff_documents.file_path is '<stores.id>/staff/<uuid>.<ext> — от сървъра.';
comment on column public.grafik_staff_documents.processed_at is 'Кога ТРЗ / admin го е отбелязал „обработен“; NULL — нов. Обработен го трият само ТРЗ и admin.';
