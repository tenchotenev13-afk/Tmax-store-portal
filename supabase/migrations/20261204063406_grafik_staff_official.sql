-- 20261204063406_grafik_staff_official — приложена 04.12.2026. Изходен файл: grafik-staff-official-schema.sql;
-- SQL-ът (от begin; до commit;) е сверен машинно с приложения (md5: 73eba34e…9e55).

-- grafik-staff-official-schema.sql — Работен график: „Официално на обект“ (Станислава, имейл „График платформа!“,
-- 03.12.2026, т.2). Rollback: grafik-staff-official-schema-down.sql. Сух тест: grafik-staff-official-dryrun.sql
-- (същото тяло между маркерите ТЯЛО, после проверки и raise exception — нищо не остава).
--
-- ЗАЩО. Служител работи в един обект (напр. Враца), а официално е назначен в друг (Севлиево).
-- Работният график (мрежата, „Днес“, „Промени“, нормата и ВТР чл.19 — на човека) остава в работния обект;
-- официалният график, Excel за ТРЗ и присъствената са в официалния (решения на Тенчо 03.12.2026: одобрението —
-- всеки обект отделно; Севлиево вижда само подаденото от Враца, ръководителят — само за четене; Враца не е
-- подаден → Excel за ТРЗ на Севлиево спира; в експортите на Враца човекът не влиза).
--
-- МОДЕЛ: grafik_staff.official_store — името на официалния обект; NULL — същият като работния. Без история в
-- таблицата: при „Подай“ grafik-api щампова official_store в редовете на снимката (grafik_months.snapshot.rows),
-- и подаденият / одобреният месец се чете оттам — смяна днес не пренарежда минали месеци.
-- Проверки в grafik-api (staff_official): обектът съществува, не е работният, същото дружество; пишат admin и
-- регионалният с право за работния обект; двата договора на един човек — заедно.
--
-- ПРАВА: колоната е в grafik_staff (RLS без политики, без права за anon) — нищо ново. Огледалото не тегли
-- grafik_* — редът в опашката на Живко е само за записа.
--
-- ЗАВАРЕНИ ДАННИ (правило 9, 04.12.2026): колоната е нова, NULL за всички 285 реда — няма засегнати.
--
-- РЕД НА ПУСКАНЕ: grafik-api, който понася липсата на колоната (staff_official → 409 not_ready), се
-- деплойва ПРЕДИ миграцията.

begin;

do $$
declare n int;
begin
-- >>> ТЯЛО
  -- ── 0) Заварено: колоната я няма ─────────────────────────────────────────
  select count(*) into n from information_schema.columns
   where table_schema = 'public' and table_name = 'grafik_staff' and column_name = 'official_store';
  if n <> 0 then raise exception 'grafik_staff.official_store вече я има'; end if;

  -- ── 1) Колоната: NULL — официално в работния обект (както досега) ──────────
  alter table public.grafik_staff add column official_store text;
  alter table public.grafik_staff add constraint grafik_staff_official_store_check
    check (official_store is null or (btrim(official_store) <> '' and official_store <> store_name));
  comment on column public.grafik_staff.official_store is
    'Официално на обект (Станислава т.2, 03.12.2026): работният график е в store_name; официалният график, Excel за ТРЗ и присъствената — в този обект (същото дружество). NULL — в store_name. Пише admin / регионалният на работния обект (grafik-api staff_official).';

  select count(*) into n from public.grafik_staff where official_store is not null;
  if n <> 0 then raise exception 'очаквани 0 реда с official_store, намерени %', n; end if;
-- <<< ТЯЛО
end $$;

commit;
