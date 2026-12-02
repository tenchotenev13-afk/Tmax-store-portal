-- grafik-staff-pair-schema.sql — Работен график: човек с 2 договора (т.5, 02.12.2026).
-- Миграция grafik_staff_pair, версия 20261202104556, приложена 02.12.2026. Rollback: grafik-staff-pair-schema-down.sql.
--
-- ЗАЩО (отговори на ТРЗ 02.12.2026, план — одобрен от Тенчо 02.12.2026): двата договора са в ЕДНО
-- дружество (един график, едно ВТР), във формата за ТРЗ човекът е на 2 реда (по един за длъжност),
-- нормата е за всеки договор поотделно (договор 4 ч. → 80 ч. при 160 за месеца). Затова човекът остава
-- 2 реда в grafik_staff, а pair_id ги връзва; pair_part = 1 — сутрешният договор (въвежда се буквата за
-- деня), 2 — следобедният (попълва се сам). П 08–17 → Д5/1 (1) + Д5/2 (2); ЛД / ЗД — не, до код от ТРЗ
-- (въпрос 13).
--
-- ПРАВА: без промяна — grafik_staff е с RLS без политики и без права за anon/authenticated
-- (пише и чете само grafik-api).
--
-- ЗАВАРЕНИ ДАННИ (правило 9, 02.12.2026): grafik_staff — 224 реда, няма човек с два реда в един обект;
-- колоните са NULL за всички, нищо не става невалидно. Огледало: ред в zhivko-opashka.md
-- („Работен график“ не е в огледалото).

begin;

alter table public.grafik_staff
  add column pair_id uuid null,
  add column pair_part smallint null;

-- И двете или нито едно; частта е 1 (сутрин) или 2 (следобед).
alter table public.grafik_staff
  add constraint grafik_staff_pair_check
  check ((pair_id is null) = (pair_part is null) and (pair_part is null or pair_part in (1, 2)));

-- Във връзката — най-много по един ред на част (т.е. най-много 2 реда).
create unique index grafik_staff_pair_uniq on public.grafik_staff (pair_id, pair_part) where pair_id is not null;

comment on column public.grafik_staff.pair_id is 'Човек с 2 договора: общ идентификатор на двата реда; NULL — един договор (02.12.2026).';
comment on column public.grafik_staff.pair_part is '1 — сутрешният договор (буквата се въвежда тук), 2 — следобедният (попълва се сам); NULL при pair_id NULL (02.12.2026).';

commit;
