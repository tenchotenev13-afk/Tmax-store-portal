-- grafik-letters-store-schema.sql — Работен график: буквите на мрежата се настройват от екрана (т.4, 02.12.2026).
-- Rollback: grafik-letters-store-schema-down.sql.
--
-- ЗАЩО (Тенчо, 02.12.2026, модел А): буквите (ЛД, ЗД, П, В, М…) и вътрешните им часове бяха в кода
-- (E.internalHours, E.WORK_LETTERS, E.HINT_LETTERS) и общи за всички магазини. Сега — в grafik_letter_map:
--   store_name      — NULL = за всички магазини с това ВТР; име = само за този магазин (бие общия ред
--                     за същата буква, вид ден и договор);
--   internal_hours  — вътрешните часове на буквата (колона „Часове“); NULL = както досега в кода;
--   internal_start / internal_end — вътрешното от–до (само за екрана и легендата); и двете или нито едно;
--   flex            — изравняването мести ли кода на буквата; NULL = както досега;
--   in_hint         — влиза ли в подсказката 💡; NULL = както досега.
-- NULL навсякъде = поведението отпреди (стъпка 2: двигателят без промяна, сверен с еталона v70).
-- Пишат admin и ТРЗ (решение 02.12.2026) — само през grafik-api; регионалният само гледа.
--
-- ПРАВА: без промяна — RLS без политики, без права за anon / authenticated (пише и чете само grafik-api).
-- ЗАВАРЕНИ ДАННИ (правило 9, 02.12.2026): 61 реда, 0 дубликата по новия уникален ключ, всички valid_from NULL;
-- новите колони са NULL за всички — нищо не става невалидно. Огледало: ред в zhivko-opashka.md
-- („Работен график“ не е в огледалото).

begin;

alter table public.grafik_letter_map
  add column store_name text null,
  add column internal_hours numeric null,
  add column internal_start time null,
  add column internal_end time null,
  add column flex boolean null,
  add column in_hint boolean null,
  add column updated_at timestamptz null,
  add column updated_by text null;

alter table public.grafik_letter_map
  add constraint grafik_letter_map_internal_hours_check
    check (internal_hours is null or (internal_hours > 0 and internal_hours <= 12 and internal_hours * 2 = trunc(internal_hours * 2))),
  add constraint grafik_letter_map_internal_time_check
    check ((internal_start is null) = (internal_end is null));

-- Един ред за ВТР × магазин (или общо) × буква × вид ден × договор × начало на валидността.
-- Заменя grafik_letter_map_uniq (същият ключ без магазина — отказваше всеки магазинен ред; хванато
-- от сухия тест 02.12.2026). Rollback-ът го връща.
drop index public.grafik_letter_map_uniq;
create unique index grafik_letter_map_key
  on public.grafik_letter_map (vtr_id, coalesce(store_name, ''), letter, day_kind, coalesce(hours_per_day, 0), coalesce(valid_from, date '1900-01-01'));

comment on column public.grafik_letter_map.store_name is 'NULL — за всички магазини с ВТР-то; име — само за магазина, бие общия ред (02.12.2026).';
comment on column public.grafik_letter_map.internal_hours is 'Вътрешни часове на буквата (0,5 стъпка, до 12); NULL — подразбирането в grafik-engine.js (02.12.2026).';
comment on column public.grafik_letter_map.flex is 'Изравняването мести ли кода; NULL — подразбирането (02.12.2026).';
comment on column public.grafik_letter_map.in_hint is 'Влиза ли в подсказката 💡; NULL — подразбирането (02.12.2026).';

commit;
