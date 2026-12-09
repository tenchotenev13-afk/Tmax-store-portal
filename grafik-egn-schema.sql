-- grafik-egn-schema.sql — Работен график: ЕГН на служител, КРИПТИРАНО (т.5, 09.12.2026).
-- Rollback: grafik-egn-schema-down.sql. Миграция grafik_staff_egn, версия 20261209065035, приложена 09.12.2026 (сух тест преди това).
--
-- ЗАЩО (Тенчо, 07.12 / 09.12.2026): отчетът по хора за ТРЗ иска ЕГН. В базата стои само шифърът
-- (AES-256-GCM, шифрира и дешифрира САМО едж функцията grafik-api с ключа GRAFIK_EGN_KEY — тайна в
-- Supabase, НЕ в базата и НЕ в репото). Без ключа редовете тук са безполезни. AAD = staff_id —
-- шифърът не може да се премести към друг човек.
--
-- ОТДЕЛНА ТАБЛИЦА (не колона в grafik_staff): снимката при „Подай“, load_month, staff_list,
-- report_people за обектите и одитът четат grafik_staff — ЕГН не бива да минава по нито един от тях
-- „по случайност“. Тук чете и пише само grafik-api, само за admin и ТРЗ.
--
-- ПРАВА: RLS включен, БЕЗ политики; revoke all от anon, authenticated и PUBLIC; БЕЗ grant за
-- mirror_reader (огледалото не я тегли — решение на Тенчо; „Работен график“ и без това не е там).
-- Няма DELETE за браузъра (не е в DELETE_ALLOWED). Изтриване — само при изтриване на човека (cascade).
--
-- ЗАВАРЕНИ ДАННИ (правило 9): таблицата е нова — няма засегнати редове.

begin;

create table public.grafik_staff_egn (
  staff_id   uuid primary key references public.grafik_staff(id) on delete cascade,
  enc        text not null,                       -- base64(iv[12] || шифър || таг[16])
  key_ver    smallint not null default 1,         -- за смяна на ключа (ротация) по-късно
  updated_at timestamptz not null default now(),
  updated_by text null,
  constraint grafik_staff_egn_enc_check check (length(enc) between 40 and 200)
);

alter table public.grafik_staff_egn enable row level security;
revoke all on table public.grafik_staff_egn from public, anon, authenticated;

comment on table public.grafik_staff_egn is 'ЕГН на служител — само шифър (AES-256-GCM, ключ GRAFIK_EGN_KEY в grafik-api). RLS без политики; без anon/authenticated/mirror_reader (09.12.2026).';
comment on column public.grafik_staff_egn.enc is 'base64(iv 12 байта || шифър || GCM таг), AAD = staff_id. Никога чисто ЕГН.';

commit;
