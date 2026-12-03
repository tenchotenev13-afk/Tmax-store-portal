-- grafik-sectors-common-dryrun.sql — СУХ ТЕСТ на grafik-sectors-common-schema.sql (+ rollback).
-- Телата между маркерите ТЯЛО / ТЯЛО-DOWN са копирани буквално от двата файла.
-- Целият тест е в ЕДИН DO блок, който завършва с raise exception: изключението отменя всичко
-- (DDL, UPDATE, INSERT, DROP) — в базата не остава нищо, дори ако някоя стъпка мине.
-- Резултатът е в текста на грешката (ERROR: СУХ ТЕСТ ОК …). Друга грешка = тестът е паднал.
-- Заключването: ALTER TABLE взима ACCESS EXCLUSIVE върху grafik_sectors за милисекунди.

do $$
declare n int; m int; r text := ''; t text;
begin
  create temp table _staff_before on commit drop as select id, sector_id from public.grafik_staff;
  create temp table _sec_before on commit drop as select id, store_name, name, active, track_coverage from public.grafik_sectors;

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

  -- ── СЛЕД МИГРАЦИЯТА ──
  select string_agg(name || case when track_coverage then '' else ' ✗' end, ', ' order by sort_order) into t
    from public.grafik_sectors where store_name is null;
  r := r || E'\n1 общи (19): ' || t;
  select string_agg(store_name || ': ' || name, '; ' order by store_name, name) into t
    from public.grafik_sectors where store_name is not null and active;
  r := r || E'\n2 собствени активни: ' || t;
  select string_agg(x, ' | ' order by x) into t from (
    select c.name || ' ' || count(*) as x from public.grafik_staff st join public.grafik_sectors c on c.id = st.sector_id
     where c.store_name is null group by c.name) q;
  r := r || E'\n3 хора по общ сектор: ' || t;
  select string_agg(st.store_name || ' ' || n2, ', ' order by st.store_name) into t from (
    select store_name, count(*) n2 from public.grafik_sector_merge g join public.grafik_staff s on s.id = g.staff_id group by store_name) st;
  r := r || E'\n4 дневник по магазин: ' || t;
  select count(*) into n from public.grafik_staff s join _staff_before b on b.id = s.id
    join _sec_before ob on ob.id = b.sector_id
    join public.grafik_sector_merge g on g.staff_id = s.id
   where g.old_sector_id = b.sector_id and g.new_sector_id = s.sector_id;
  r := r || E'\n5 преместени, сверени с „преди“ по човек: ' || n;
  select string_agg(g.name || ' → ' || coalesce(e.track_coverage::text, 'общо'), ', ') into t
    from public.grafik_sector_store e join public.grafik_sectors g on g.id = e.sector_id where e.store_name = 'Кърджали';
  r := r || E'\n6 изключения Кърджали: ' || coalesce(t, '—');
  select coalesce(string_agg(table_name || ':' || grantee || ':' || privilege_type, ', '), 'няма') into t
    from information_schema.table_privileges
   where table_schema = 'public' and table_name in ('grafik_sector_store', 'grafik_sector_merge', 'grafik_sectors')
     and grantee in ('anon', 'authenticated');
  r := r || E'\n7 права anon / authenticated: ' || t;
  begin
    insert into public.grafik_sectors (store_name, name) values (null, ' каса ');
    r := r || E'\n8 дубликат на общ („ каса “): ПРИЕТ — ГРЕШКА';
  exception when unique_violation then r := r || E'\n8 дубликат на общ („ каса “): отказан';
  end;

-- >>> ТЯЛО-DOWN
  -- 1) по дневника — само ако човекът още е в същия общ сектор
  update public.grafik_staff st set sector_id = g.old_sector_id
    from public.grafik_sector_merge g
   where g.staff_id = st.id and st.sector_id = g.new_sector_id;

  -- 2) останалите в общ сектор — по стария сектор на магазина, ако е еднозначен
  update public.grafik_staff st set sector_id = o.id
    from public.grafik_sectors c, public.grafik_sectors o
   where st.sector_id = c.id and c.store_name is null
     and o.merged_into = c.id and o.store_name = st.store_name
     and (select count(*) from public.grafik_sectors o2
           where o2.merged_into = c.id and o2.store_name = st.store_name) = 1;
  update public.grafik_staff st set sector_id = null
    from public.grafik_sectors c where st.sector_id = c.id and c.store_name is null;
  get diagnostics n = row_count;
  if n > 0 then raise notice 'rollback: % души остават без сектор (сложени в общ сектор след миграцията)', n; end if;

  -- 3) старите сектори — отново активни
  update public.grafik_sectors set active = true, merged_into = null where merged_into is not null;

  -- 4) таблиците и общите сектори
  drop table public.grafik_sector_merge;
  drop table public.grafik_sector_store;
  delete from public.grafik_sectors where store_name is null;

  -- 5) колоните и индексът — както преди
  drop index public.grafik_sectors_scope_name_uniq;
  create unique index grafik_sectors_store_name_uniq on public.grafik_sectors (store_name, lower(btrim(name)));
  alter table public.grafik_sectors drop column merged_into;
  alter table public.grafik_sectors alter column store_name set not null;
  comment on column public.grafik_sectors.store_name is null;
-- <<< ТЯЛО-DOWN

  -- ── СЛЕД ROLLBACK-А ──
  select count(*) into n from public.grafik_staff s join _staff_before b on b.id = s.id
   where s.sector_id is distinct from b.sector_id;
  r := r || E'\n9 rollback: души с друг сектор от „преди“: ' || n;
  select count(*) into n from public.grafik_sectors s full join _sec_before b on b.id = s.id
   where s.id is null or b.id is null or s.active <> b.active or s.store_name is distinct from b.store_name
      or s.name <> b.name or s.track_coverage <> b.track_coverage;
  r := r || E'\n10 rollback: сектори, различни от „преди“: ' || n;
  select is_nullable into t from information_schema.columns
   where table_schema = 'public' and table_name = 'grafik_sectors' and column_name = 'store_name';
  r := r || E'\n11 rollback: store_name NULL позволен — ' || t;
  select count(*) into n from information_schema.tables
   where table_schema = 'public' and table_name in ('grafik_sector_store', 'grafik_sector_merge');
  r := r || E'\n12 rollback: новите таблици останали — ' || n;
  select count(*) into n from pg_indexes where schemaname = 'public' and indexname = 'grafik_sectors_store_name_uniq';
  r := r || E'\n13 rollback: старият индекс — ' || n;

  raise exception 'СУХ ТЕСТ ОК (всичко е отменено):%', r;
end $$;
