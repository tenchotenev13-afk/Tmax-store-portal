-- 20261204063406_grafik_staff_official_down — rollback на 20261204063406_grafik_staff_official. Изходен файл: grafik-staff-official-schema-down.sql.

-- grafik-staff-official-schema-down.sql — rollback на grafik-staff-official-schema.sql („Официално на обект“, 03.12.2026).
-- Губи се кой е официално в друг обект (колоната пада). Подадените след миграцията месеци го пазят в
-- snapshot.rows[].official_store — ако колоната трябва да се възстанови, оттам (за последния подаден месец).
-- Ред: първо миграцията назад, после (ако трябва) по-стар grafik-api — новият понася липсата на колоната.

begin;
-- >>> ТЯЛО-DOWN
alter table public.grafik_staff drop constraint if exists grafik_staff_official_store_check;
alter table public.grafik_staff drop column if exists official_store;
-- <<< ТЯЛО-DOWN
commit;
