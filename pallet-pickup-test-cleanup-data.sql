-- pallet-pickup-test-cleanup-data.sql — „Теглене на палети“: изтриване на
-- тестовото теглене „проверка 09.12“. Сесия pallets-pickup-fix, 09.12.2026.
--
-- Повод: проверката на живо на етап 1 (02d7b069) от чата 09.12 — admin
-- (Тен Тенев) създаде теглене „проверка 09.12“ за Кърджали, 1 европалет;
-- „✅ Предадени“ натисна Тенчо като Склад Кърджали (15:58 UTC). Тегленето е
-- истински ред в базата (status done) и иначе стои завинаги в списъка
-- „Приключени“.
--
-- ФАКТИ (база, 09.12.2026, преди триенето): pallet_pickups — 1 ред общо,
-- pallet_pickup_lines — 1 ред общо (и двата — тестовите). FK
-- pallet_pickup_lines.pickup_id → pallet_pickups.id е ON DELETE CASCADE;
-- тригери върху двете таблици — 0. Редовете се трият изрично и двата, с броене.
--
-- DML, не DDL — през apply_migration, за да има номер. Без промяна в схемата;
-- ред за Живко — изтрити два реда (огледалото ги държи, докато не ги махне).
-- Секция 1 е приложена: миграция pallet_pickup_test_cleanup, версия
-- 20261209163517, 09.12.2026. След нея: 0 реда за тестовото id; pallet_pickups 0,
-- pallet_pickup_lines 0 (други тегления в базата нямаше и преди).

-- ── 1. ИЗТРИВАНЕ (с предпазител: точно 1 + 1 реда, иначе нищо) ─────────────
do $$
declare
  n_lines int;
  n_pick  int;
begin
  delete from public.pallet_pickup_lines l
   using public.pallet_pickups p
   where l.pickup_id = p.id
     and p.id = '795a9722-af50-4369-93a6-7c449d9647ca'
     and p.destination = 'проверка 09.12'
     and l.id = '4d355215-ae6f-4416-9349-d0730c688d86';
  get diagnostics n_lines = row_count;

  delete from public.pallet_pickups
   where id = '795a9722-af50-4369-93a6-7c449d9647ca'
     and destination = 'проверка 09.12';
  get diagnostics n_pick = row_count;

  if n_lines <> 1 or n_pick <> 1 then
    raise exception 'pallet-pickup-test-cleanup: очаквани 1 ред + 1 ред, изтрити бяха % + % — нищо не е изтрито', n_lines, n_pick;
  end if;

  -- Остатък по тестовото id — не бива да има.
  if exists (select 1 from public.pallet_pickup_lines where pickup_id = '795a9722-af50-4369-93a6-7c449d9647ca') then
    raise exception 'pallet-pickup-test-cleanup: останаха редове на тегленето';
  end if;
end $$;

-- ── 2. ПРОВЕРКА СЛЕД ────────────────────────────────────────────────────────
-- select (select count(*) from pallet_pickups where id = '795a9722-af50-4369-93a6-7c449d9647ca') p,
--        (select count(*) from pallet_pickup_lines where pickup_id = '795a9722-af50-4369-93a6-7c449d9647ca') l;
-- -- очаквано 0, 0

-- ── 3. ROLLBACK — същите два реда с текущите им стойности (база, 09.12.2026) ─
-- insert into public.pallet_pickups
--   (id, kind, destination, pickup_date, transport_note, status, note,
--    notify_error, notified_at, created_by, created_at, updated_by, updated_at)
-- values
--   ('795a9722-af50-4369-93a6-7c449d9647ca', 'supplier', 'проверка 09.12', '2026-12-09',
--    'проверка 09.12', 'done', 'проверка 09.12 — тест, не е истинско теглене',
--    null, '2026-12-09T15:55:55.766+00:00', 'Тен Тенев', '2026-12-09T15:55:51.727449+00:00',
--    'Склад Кърджали', '2026-12-09T15:58:32.809+00:00');
-- insert into public.pallet_pickup_lines
--   (id, pickup_id, store_name, euro_pallets, small_pallets, nonstandard_pallets,
--    grate_pallets, bilka_pallets, handed_over, handed_by, handed_at)
-- values
--   ('4d355215-ae6f-4416-9349-d0730c688d86', '795a9722-af50-4369-93a6-7c449d9647ca', 'Кърджали',
--    1, 0, 0, 0, 0, true, 'Склад Кърджали', '2026-12-09T15:58:32.547+00:00');
