-- 20261203215401_grafik_positions_down — rollback на 20261203215401_grafik_positions. Изходен файл: grafik-positions-schema-down.sql.

-- grafik-positions-schema-down.sql — rollback на grafik-positions-schema.sql (общ списък с длъжности, 03.12.2026).
-- Огледало: supabase/migrations/20261203215401_grafik_positions_down.sql (не е прилаган).
-- grafik_staff.position не е пипан от миграцията — остава както е (текст). Длъжност, добавена след
-- миграцията и вече дадена на човек, остава в grafik_staff.position като текст; екранът ще я покаже,
-- но твърдият списък в grafik.js (GR_POSITIONS) няма да я предлага.
-- CHECK-ът по position се връща NOT VALID: стари редове с нова длъжност остават, нов запис / смяна —
-- само с 7-те имена (VALIDATE CONSTRAINT — след като на хората се смени длъжността).
-- Ред: първо миграцията назад, после (ако трябва) по-стар grafik-api — новият понася липсата (PGRST205).

begin;
-- >>> ТЯЛО-DOWN
drop table if exists public.grafik_position_store;
drop table if exists public.grafik_positions;
-- CHECK-ът се връща NOT VALID: заварени хора с нова длъжност (Управител …) не го спират, нов запис — да.
alter table public.grafik_staff add constraint grafik_staff_position_check
  check (position in ('Каса','Продавач','ОТЗ','Склад','Шофьор','Снабдител','Ръководител')) not valid;
-- <<< ТЯЛО-DOWN
commit;
