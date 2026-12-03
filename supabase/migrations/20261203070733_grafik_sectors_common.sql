-- 20261203070733_grafik_sectors_common — приложена 03.12.2026. Изходен файл: grafik-sectors-common-schema.sql;
-- SQL-ът (от begin; до commit;) е сверен машинно с приложения (md5: 04b6b5cb…f5e4).

-- grafik-sectors-common-schema.sql — Работен график: общ списък със сектори за веригата (т.7, 03.12.2026).
-- Огледало: supabase/migrations/20261203070733_grafik_sectors_common.sql (+ _down.sql), приложена 03.12.2026.
-- Rollback: grafik-sectors-common-schema-down.sql. Сух тест: grafik-sectors-common-dryrun.sql
-- (същото тяло между маркерите ТЯЛО, после проверки и raise exception — нищо не остава).
--
-- ЗАЩО (Тенчо, 03.12.2026). grafik_sectors беше само по магазин: Враца, Козлодуй, Монтана и Троян
-- нямаха нито един сектор (падащото меню в „👥 Персонал“ — празно), а Кърджали, Раднево, Силистра,
-- Търговище и Шумен имаха различни имена за едно и също.
--
-- МОДЕЛ
-- 1) Общ сектор = ред в grafik_sectors със store_name NULL (както общите букви в grafik_letter_map,
--    т.4). Поддържа го admin. Всеки магазин го вижда автоматично.
-- 2) Собствен сектор на магазина = ред със store_name (както досега).
-- 3) Изключение за общ сектор в магазин — grafik_sector_store: hidden (скрит за магазина) и
--    track_coverage (NULL → важи общото). Пише го admin / регионалният през grafik-api.
-- 4) Сливане: хората от стария сектор минават в общия; старият НЕ се трие — active = false и
--    merged_into = общият. Кой човек откъде е минал — grafik_sector_merge (точен rollback).
--
-- РЕШЕНИЯ НА ТЕНЧО (03.12.2026)
-- Р1 „Главен счетоводител“ (Силистра) → Управление. „Началник склад“ → Снабдител.
-- Р2 Сборните сектори (обхващат 2+ общи) остават собствени за магазина: Силистра —
--    „Баня/Ламинат/Строителство“, „Градина/Бои“, „Машинки/ВиК“; Търговище — „Плочки/Ламинат“;
--    Шумен — „Дом.потреби+Бои“, „Плочки/Ламинат“. „Мебели /Градина инт.“ → Мебели.
-- Р3 Общият списък — предложението без корекции (19 сектора, редът по-долу).
-- Р4 „Следи покритието“ общо: ✗ Управление, Хигиена, Шофьор; ✓ останалите. Изключение:
--    Кърджали — Машинки ✗ (както е сега). Раднево, Силистра, Търговище, Шумен: Управление /
--    Хигиена / Шофьор спират да светят в червено (досега ✓) — прието.
--
-- ПРАВА: както останалите grafik_* — RLS без политики, без права за anon/authenticated
-- (default privileges дават SELECT/INSERT/UPDATE на нова таблица — затова изричното revoke).
-- Четене и запис само през grafik-api. Огледалото не тегли grafik_* (mirror-tables.txt).
--
-- ЗАВАРЕНИ ДАННИ (правило 9, 03.12.2026): grafik_sectors — 63 реда, всички активни, нито един с
-- store_name NULL (Кърджали 14, Раднево 11, Силистра 13, Търговище 12, Шумен 13); grafik_staff —
-- 285 реда, 146 със сектор. Сливат се 57 сектора (129 души); 6 сборни остават собствени (17 души).
-- Хората без сектор (139) остават без сектор.
--
-- РЕД НА ПУСКАНЕ: grafik-api, който чете и двете схеми, се деплойва ПРЕДИ тази миграция —
-- старият филтрира по store_name = магазина и щеше да покаже слетите хора като „Без сектор“.

begin;

do $$
declare n int; m int;
begin
-- >>> ТЯЛО
  -- ── 0) Заварено ─────────────────────────────────────────────────────────
  select count(*) into n from public.grafik_sectors;
  if n <> 63 then raise exception 'очаквани 63 сектора, намерени %', n; end if;
  select count(*) into n from public.grafik_sectors where store_name is null or not active;
  if n <> 0 then raise exception 'очаквани 0 общи / неактивни сектора, намерени %', n; end if;
  select count(*) into n from public.grafik_staff where sector_id is not null;
  if n <> 146 then raise exception 'очаквани 146 души със сектор, намерени %', n; end if;

  -- ── 1) grafik_sectors: store_name NULL = общ; уникалност по обхват ─────
  alter table public.grafik_sectors alter column store_name drop not null;
  alter table public.grafik_sectors add column merged_into uuid references public.grafik_sectors(id);
  drop index public.grafik_sectors_store_name_uniq;
  create unique index grafik_sectors_scope_name_uniq
    on public.grafik_sectors (coalesce(store_name, ''), lower(btrim(name)));
  comment on column public.grafik_sectors.store_name is
    'NULL → общ сектор за веригата (поддържа admin); иначе — собствен сектор на магазина (03.12.2026).';
  comment on column public.grafik_sectors.merged_into is
    'Слят в общия сектор (миграция grafik_sectors_common, 03.12.2026); такъв ред е active = false.';

  -- ── 2) Изключения по магазин ──────────────────────────────────────────
  create table public.grafik_sector_store (
    sector_id      uuid not null references public.grafik_sectors(id) on delete cascade,
    store_name     text not null,
    hidden         boolean not null default false,
    track_coverage boolean,
    updated_at     timestamptz not null default now(),
    updated_by     text,
    primary key (sector_id, store_name)
  );
  comment on table public.grafik_sector_store is
    'Изключение за ОБЩ сектор в магазин: hidden — скрит за магазина; track_coverage NULL → общото (03.12.2026).';
  alter table public.grafik_sector_store enable row level security;
  revoke all on public.grafik_sector_store from anon, authenticated;

  -- ── 3) Дневник на сливането (точен rollback: кой човек от кой сектор) ──
  create table public.grafik_sector_merge (
    staff_id      uuid not null references public.grafik_staff(id) on delete cascade,
    old_sector_id uuid not null references public.grafik_sectors(id),
    new_sector_id uuid not null references public.grafik_sectors(id),
    merged_at     timestamptz not null default now(),
    primary key (staff_id, old_sector_id)
  );
  comment on table public.grafik_sector_merge is
    'Кой човек от кой сектор на магазина е минал в общия (миграция grafik_sectors_common, 03.12.2026).';
  alter table public.grafik_sector_merge enable row level security;
  revoke all on public.grafik_sector_merge from anon, authenticated;

  -- ── 4) Общият списък (Р3, Р4) ─────────────────────────────────────────
  insert into public.grafik_sectors (store_name, name, sort_order, track_coverage, created_by)
  select null, c.name, c.ord, c.tc, 'migration grafik_sectors_common'
  from (values
    ('Управление',10,false), ('ОТЗ',20,true), ('Каса',30,true), ('Склад',40,true), ('Снабдител',50,true),
    ('Баня/ВиК',60,true), ('Бои',70,true), ('Градина',80,true), ('Домашни потреби',90,true),
    ('Електро',100,true), ('Машинки',110,true), ('Осветление',120,true), ('Паркет/Ламинат',130,true),
    ('Плочки',140,true), ('Строителство',150,true), ('Текстил',160,true), ('Мебели',170,true),
    ('Хигиена',180,false), ('Шофьор',190,false)
  ) as c(name, ord, tc);

  -- ── 5) „стар сектор на магазина → общ“ (Р1, Р2; точното име в grafik_sectors) ──
  create temp table _gsm (store text, old text, common text) on commit drop;
  insert into _gsm values
    ('Кърджали','Каса','Каса'), ('Кърджали','ОТЗ','ОТЗ'), ('Кърджали','Склад','Склад'),
    ('Кърджали','Баня','Баня/ВиК'), ('Кърджали','Бои','Бои'), ('Кърджали','Градина','Градина'),
    ('Кърджали','Домашни потреби','Домашни потреби'), ('Кърджали','Машинки','Машинки'),
    ('Кърджали','Осветление','Осветление'), ('Кърджали','Плочки','Плочки'),
    ('Кърджали','Строителство','Строителство'), ('Кърджали','Текстил','Текстил'),
    ('Кърджали','Управление','Управление'), ('Кърджали','Хигиена','Хигиена'),
    ('Раднево','Каса','Каса'), ('Раднево','ОТЗ','ОТЗ'), ('Раднево','Склад','Склад'),
    ('Раднево','Баня','Баня/ВиК'), ('Раднево','Бои','Бои'), ('Раднево','Домашни потреби','Домашни потреби'),
    ('Раднево','Електро','Електро'), ('Раднево','Машинки','Машинки'), ('Раднево','Паркет','Паркет/Ламинат'),
    ('Раднево','Плочки','Плочки'), ('Раднево','Управление','Управление'),
    ('Силистра','Главен счетоводител','Управление'), ('Силистра','Дом.потреби','Домашни потреби'),
    ('Силистра','Каса','Каса'), ('Силистра','Мебели /Градина инт.','Мебели'),
    ('Силистра','Началник склад','Снабдител'), ('Силистра','Осветление','Осветление'),
    ('Силистра','ОТЗ','ОТЗ'), ('Силистра','Склад','Склад'), ('Силистра','Управител','Управление'),
    ('Силистра','Шофьор','Шофьор'),
    ('Търговище','Баня/ВиК','Баня/ВиК'), ('Търговище','Градина','Градина'),
    ('Търговище','Дом.потреби','Домашни потреби'), ('Търговище','Каса','Каса'),
    ('Търговище','Машинки','Машинки'), ('Търговище','Началник склад','Снабдител'),
    ('Търговище','Осветление','Осветление'), ('Търговище','Склад','Склад'),
    ('Търговище','Снабдител','Снабдител'), ('Търговище','Строителство','Строителство'),
    ('Търговище','Управител','Управление'),
    ('Шумен','Баня/ВиК','Баня/ВиК'), ('Шумен','Градина','Градина'), ('Шумен','Каса','Каса'),
    ('Шумен','Машинки','Машинки'), ('Шумен','Началник склад','Снабдител'),
    ('Шумен','Осветление','Осветление'), ('Шумен','ОТЗ','ОТЗ'), ('Шумен','Склад','Склад'),
    ('Шумен','Строителство','Строителство'), ('Шумен','Управител','Управление'),
    ('Шумен','Хигиенист','Хигиена');

  -- всеки ред намира точно един стар и един общ сектор
  select count(*) into n from _gsm m
    join public.grafik_sectors o on o.store_name = m.store and o.name = m.old
    join public.grafik_sectors c on c.store_name is null and c.name = m.common;
  if n <> 57 then raise exception 'очаквани 57 съвпадения „стар → общ“, намерени %', n; end if;

  -- ── 6) Дневник, после преместване на хората ───────────────────────────
  insert into public.grafik_sector_merge (staff_id, old_sector_id, new_sector_id)
  select st.id, o.id, c.id
    from _gsm m
    join public.grafik_sectors o on o.store_name = m.store and o.name = m.old
    join public.grafik_sectors c on c.store_name is null and c.name = m.common
    join public.grafik_staff st on st.sector_id = o.id;
  get diagnostics n = row_count;
  if n <> 129 then raise exception 'очаквани 129 души за преместване, намерени %', n; end if;

  update public.grafik_staff st set sector_id = g.new_sector_id
    from public.grafik_sector_merge g where g.staff_id = st.id and st.sector_id = g.old_sector_id;
  get diagnostics m = row_count;
  if m <> n then raise exception 'преместени % от % души', m, n; end if;

  update public.grafik_sectors o set active = false, merged_into = c.id
    from _gsm m, public.grafik_sectors c
   where o.store_name = m.store and o.name = m.old and c.store_name is null and c.name = m.common;
  get diagnostics n = row_count;
  if n <> 57 then raise exception 'изключени % от 57 стари сектора', n; end if;

  -- ── 7) Изключение по магазин (Р4): Кърджали — Машинки не се следи ─────
  insert into public.grafik_sector_store (sector_id, store_name, track_coverage, updated_by)
  select id, 'Кърджали', false, 'migration grafik_sectors_common'
    from public.grafik_sectors where store_name is null and name = 'Машинки';

  -- ── 8) Проверки след ──────────────────────────────────────────────────
  select count(*) into n from public.grafik_staff where sector_id is not null;
  if n <> 146 then raise exception 'след: очаквани 146 души със сектор, намерени %', n; end if;
  select count(*) into n from public.grafik_staff st join public.grafik_sectors g on g.id = st.sector_id where not g.active;
  if n <> 0 then raise exception 'след: % души в изключен сектор', n; end if;
  select count(*) into n from public.grafik_staff st join public.grafik_sectors g on g.id = st.sector_id
   where g.store_name is not null and g.store_name <> st.store_name;
  if n <> 0 then raise exception 'след: % души в сектор на чужд магазин', n; end if;
  select count(*) into n from public.grafik_sectors where store_name is not null and active;
  if n <> 6 then raise exception 'след: очаквани 6 собствени активни (сборните), намерени %', n; end if;
  select count(*) into n from public.grafik_sectors where store_name is null;
  if n <> 19 then raise exception 'след: очаквани 19 общи, намерени %', n; end if;
-- <<< ТЯЛО
end $$;

commit;
