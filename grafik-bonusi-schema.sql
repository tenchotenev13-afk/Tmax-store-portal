-- grafik-bonusi-schema.sql — Работен график: бонуси на служител по месец (евро, нето)
-- (решения на Тенчо 24 и 27.12.2026; сесия grafik-bonusi-etap-2).
-- Миграция grafik_staff_bonus, версия 20261227181813, приложена и проверена 27.12.2026. Rollback — grafik-bonusi-schema-down.sql.
--
-- СТАТУС: proposed — предложен (управител / регионален, до срока); accepted / rejected — решен от admin; withdrawn —
-- оттеглен от предложилия; granted — начислен от admin без предложение (proposed_* са празни). Admin може да откаже и
-- приет / начислен бонус, с причина — така се поправя грешна сума. Триене няма.
--
-- СРОКЪТ: app_settings.grafik_bonus_deadline_day — до кое число на следващия месец включително се предлага (6).
-- Ключът се чете публично — в него е само число. Липсва / повреден → 6 (grafik-api).
--
-- ON DELETE RESTRICT (не cascade, както при заплатата): служител с бонуси не се изтрива заедно с тях.
--
-- ПРАВА: RLS включен, БЕЗ политики; revoke all от public, anon, authenticated; БЕЗ grant за mirror_reader (както
-- grafik_staff_salary — „Работен график“ не е в огледалото). Одитът е само в grafik_audit.
--
-- ЗАВАРЕНИ ДАННИ (правило 9): таблицата е нова — 0 засегнати реда. Масово триене: няма.
-- Изпълнява се ПРЕДИ деплоя на grafik-api. apply_migration е една транзакция — без begin / commit.

create table public.grafik_staff_bonus (
  id          uuid primary key default gen_random_uuid(),
  staff_id    uuid not null references public.grafik_staff(id) on delete restrict,
  month       date not null,
  amount      numeric(10,2) not null,
  reason      text not null,
  status      text not null,
  proposed_by text,
  proposed_at timestamptz,
  decided_by  text,
  decided_at  timestamptz,
  decide_note text,
  constraint grafik_staff_bonus_month_check check (extract(day from month) = 1),
  constraint grafik_staff_bonus_amount_check check (amount > 0),
  constraint grafik_staff_bonus_reason_check check (btrim(reason) <> ''),
  constraint grafik_staff_bonus_status_check check (status in ('proposed', 'accepted', 'rejected', 'withdrawn', 'granted')),
  constraint grafik_staff_bonus_proposed_check check ((proposed_by is null) = (proposed_at is null) and (status in ('granted', 'rejected') or proposed_by is not null)),
  constraint grafik_staff_bonus_decided_check check ((decided_by is null) = (decided_at is null) and (status = 'proposed') = (decided_at is null)),
  constraint grafik_staff_bonus_rejected_check check (status <> 'rejected' or coalesce(btrim(decide_note), '') <> '')
);

create index grafik_staff_bonus_staff_idx on public.grafik_staff_bonus (staff_id, month);

alter table public.grafik_staff_bonus enable row level security;
revoke all on table public.grafik_staff_bonus from public, anon, authenticated;

comment on table public.grafik_staff_bonus is 'Бонуси на служител по месец — евро, НЕТО; без триене. RLS без политики; без anon / authenticated / mirror_reader; само през grafik-api (27.12.2026).';
comment on column public.grafik_staff_bonus.status is 'proposed — предложен; accepted / rejected — решен от admin; withdrawn — оттеглен от предложилия; granted — начислен от admin.';

insert into public.app_settings (key, value, updated_by) values ('grafik_bonus_deadline_day', '6', 'миграция grafik_staff_bonus')
on conflict (key) do nothing;
