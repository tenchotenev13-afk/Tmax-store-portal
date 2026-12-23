-- grafik-notify-extra-schema.sql — Работен график: допълнителни получатели на писмата по обект
-- (решение на Тенчо 23.12.2026; сесия grafik-izvestia-odobren).
-- Rollback: grafik-notify-extra-schema-down.sql.
-- Приложена на 23.12.2026: миграция 20261223195600 (grafik_notify_extra).
--
-- ЗАЩО: Раднево и Кърджали нямат регионален в users — при подаване писмото отиде до 0 души. Отметката
-- „регионален“ би сменила правата и другите отчети, затова получателите на писмата са отделен списък.
-- Един ред = имейл + обект. Важи за писмата при подаване и при одобрение от ТРЗ; НЕ за одобрението от
-- регионалния (то е за ТРЗ) и НЕ за връщането. Редът не дава право в графика.
-- Пише САМО admin през grafik-api (notify_extra_add / notify_extra_remove), одит в grafik_audit.
--
-- ПРАВА: RLS без политики и без права за anon / authenticated — достъп САМО през grafik-api, както другите grafik_*.
-- Не е в огледалото — ред за Живко „само за сведение“.
-- ЗАВАРЕНИ ДАННИ (правило 9): нова празна таблица, нищо не се засяга.

begin;

create table public.grafik_notify_extra (
  id         uuid primary key default gen_random_uuid(),
  email      text not null check (email = lower(btrim(email)) and email like '%_@_%'),
  store_name text not null check (btrim(store_name) <> ''),
  created_at timestamptz not null default now(),
  created_by text
);
create unique index grafik_notify_extra_email_store on public.grafik_notify_extra (email, store_name);

alter table public.grafik_notify_extra enable row level security;
revoke all on public.grafik_notify_extra from anon, authenticated;

comment on table public.grafik_notify_extra is
  'Допълнителни получатели на писмата от графика по обект (подаване, одобрение от ТРЗ; 23.12.2026). Само през grafik-api.';

commit;
