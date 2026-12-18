-- loading-shared-truck-schema.sql — Товарни листи: „🚛 Общ камион“ (18.12.2026,
-- сесия ll-obsht-kamion).
-- ПРИЛОЖЕНО В SUPABASE НА 18.12.2026 като миграция loading_shared_truck,
-- версия 20261218084604 (копие и rollback в supabase/migrations/). Проверено в
-- базата: uuid, nullable, без default, FK ON DELETE SET NULL; PostgREST с
-- публичния ключ я връща (200). Този файл е ОГЛЕДАЛО на миграцията, не източник.
--
-- ЗАЩО. Решение на Тенчо 18.12.2026: стоката от двата логистични склада понякога
-- пътува в ЕДИН камион. Досега складовете го пишат в comment („Стоката ще бъде
-- разтоварена в Търговище“). Най-малката промяна: видима връзка между два
-- товарни листа, БЕЗ да се сменя кой е изпращач. Листът остава на един склад и
-- пише само той (llCanEdit в loading.js).
--
-- Колоната се пише САМО от собственика на листа, който я носи (PATCH на
-- собствения ред). Връзката се показва в двете посоки: A е свързан с B, ако
-- A.shared_truck_list_id = B.id ИЛИ B.shared_truck_list_id = A.id.
-- on delete set null: изтрита чернова не оставя висяща връзка.
--
-- Права (проверено в базата на 18.12.2026, не по памет): RLS включен;
-- anon_update_loading_lists е using(true) with check(true), anon има UPDATE на
-- ниво таблица → PATCH на новата колона минава както comment. mirror_reader има
-- SELECT на ниво таблица → вижда колоната без нов grant. Тригери няма.
--
-- Nullable и кодът само я чете → миграцията е безопасна ПРЕДИ push-а на кода.
--
-- Огледало (Живко): loading_lists.shared_truck_list_id — uuid, NULL, без default.
--
-- ROLLBACK (същото — supabase/migrations/20261218084604_loading_shared_truck_down.sql):
--   alter table public.loading_lists drop column shared_truck_list_id;

alter table public.loading_lists
  add column shared_truck_list_id uuid null
  references public.loading_lists(id) on delete set null;
