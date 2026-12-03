-- grafik-positions-dryrun.sql — СУХ ТЕСТ на grafik-positions-schema.sql (+ rollback).
-- Телата между маркерите ТЯЛО / ТЯЛО-DOWN са копирани буквално от двата файла.
-- Целият тест е в ЕДИН DO блок, който завършва с raise exception: изключението отменя всичко
-- (CREATE, INSERT, UPDATE, DROP) — в базата не остава нищо, дори ако някоя стъпка мине.
-- Резултатът е в текста на грешката (ERROR: СУХ ТЕСТ ОК …). Друга грешка = тестът е паднал.

do $$
declare n int; r text := ''; t text;
begin
  create temp table _staff_before on commit drop as select id, position from public.grafik_staff;

-- >>> ТЯЛО
  -- ── 0) Заварено: само 7-те имена или празно ──────────────────────────────
  select count(*) into n from public.grafik_staff
   where position is not null and position not in ('Каса','Продавач','ОТЗ','Склад','Шофьор','Снабдител','Ръководител');
  if n <> 0 then raise exception 'очаквани 0 души с позиция извън 7-те, намерени %', n; end if;

  -- ── 1) Общ списък ────────────────────────────────────────────────────────
  create table public.grafik_positions (
    id             uuid primary key default gen_random_uuid(),
    name           text not null,
    sort_order     integer not null default 500,
    daily_group_id uuid references public.grafik_positions(id),
    active         boolean not null default true,
    created_at     timestamptz not null default now(),
    created_by     text,
    updated_at     timestamptz not null default now(),
    updated_by     text,
    constraint grafik_positions_name_len check (char_length(btrim(name)) between 1 and 60),
    constraint grafik_positions_not_self check (daily_group_id is null or daily_group_id <> id)
  );
  create unique index grafik_positions_name_uniq on public.grafik_positions (lower(btrim(name)));
  comment on table public.grafik_positions is
    'Длъжности в графика — общ списък за веригата (поддържа admin; 03.12.2026). grafik_staff.position = name.';
  comment on column public.grafik_positions.daily_group_id is
    'В дневните сборове („по позиция“) се брои в реда на тази длъжност; NULL — свой ред.';
  alter table public.grafik_positions enable row level security;
  revoke all on public.grafik_positions from anon, authenticated;

  -- ── 2) Изключения по магазин ─────────────────────────────────────────────
  create table public.grafik_position_store (
    position_id uuid not null references public.grafik_positions(id) on delete cascade,
    store_name  text not null,
    hidden      boolean not null default false,
    updated_at  timestamptz not null default now(),
    updated_by  text,
    primary key (position_id, store_name)
  );
  comment on table public.grafik_position_store is
    'Изключение за длъжност в магазин: hidden — не се предлага в „Персонал“ на магазина (03.12.2026).';
  alter table public.grafik_position_store enable row level security;
  revoke all on public.grafik_position_store from anon, authenticated;

  -- ── 3) Данните: заварените 7 (редът — като дневните сборове досега), после новите ─
  insert into public.grafik_positions (name, sort_order, created_by)
  select v.name, v.ord, 'migration grafik_positions'
  from (values
    ('Продавач',10), ('Ръководител',20), ('Склад',30), ('Шофьор',40), ('Каса',50), ('Снабдител',60), ('ОТЗ',70),
    ('Управител',80), ('Зам. управител',90), ('Началник склад',100), ('Мотокарист',110), ('Гл. касиер',120),
    ('Хигиенист',130), ('Специалист техническа поддръжка',140)
  ) as v(name, ord);

  update public.grafik_positions p set daily_group_id = g.id
    from (values ('Управител','Ръководител'), ('Зам. управител','Ръководител'), ('Началник склад','Склад'),
                 ('Мотокарист','Склад'), ('Гл. касиер','Каса')) as m(pos, grp)
    join public.grafik_positions g on g.name = m.grp
   where p.name = m.pos;
  get diagnostics n = row_count;
  if n <> 5 then raise exception 'очаквани 5 длъжности с група, намерени %', n; end if;

  select count(*) into n from public.grafik_positions;
  if n <> 14 then raise exception 'очаквани 14 длъжности, намерени %', n; end if;
  select count(*) into n from public.grafik_staff s
   where s.position is not null and not exists (select 1 from public.grafik_positions p where p.name = s.position);
  if n <> 0 then raise exception 'хора с позиция без ред в списъка: %', n; end if;

  -- ── 4) CHECK-ът с 7-те имена (grafik_schema, 01.11.2026) пада — длъжността вече се проверява от
  --       grafik-api срещу списъка (checkPosition); без това новите длъжности не се записват (db_constraint).
  alter table public.grafik_staff drop constraint grafik_staff_position_check;
  select count(*) into n from pg_constraint where conrelid = 'public.grafik_staff'::regclass and conname = 'grafik_staff_position_check';
  if n <> 0 then raise exception 'CHECK-ът по position остана'; end if;
-- <<< ТЯЛО

  -- ── Проверки след тялото ─────────────────────────────────────────────────
  select string_agg(p.name || coalesce('→' || g.name, ''), ', ' order by p.sort_order) into t
    from public.grafik_positions p left join public.grafik_positions g on g.id = p.daily_group_id;
  r := r || ' | списък: ' || t;
  select count(*) into n from information_schema.role_table_grants
   where table_schema = 'public' and table_name in ('grafik_positions', 'grafik_position_store') and grantee in ('anon', 'authenticated');
  if n <> 0 then raise exception 'anon / authenticated имат % права', n; end if;
  select count(*) into n from pg_class where relname in ('grafik_positions', 'grafik_position_store') and relrowsecurity;
  if n <> 2 then raise exception 'RLS включен на % от 2 таблици', n; end if;
  begin
    insert into public.grafik_positions (name) values (' продавач ');
    raise exception 'дубликат по име мина';
  exception when unique_violation then r := r || ' | дубликат — отказан';
  end;
  select count(*) into n from _staff_before b join public.grafik_staff s on s.id = b.id where s.position is distinct from b.position;
  if n <> 0 then raise exception 'миграцията е пипнала % позиции на хора', n; end if;
  -- Записът на нова длъжност минава (кросфайловият преглед: CHECK-ът я спираше) — на човек, после назад.
  select id into t from public.grafik_staff where position is not null order by id limit 1;
  update public.grafik_staff set position = 'Управител' where id = t::uuid;
  r := r || ' | „Управител“ се записва';
  update public.grafik_staff set position = (select b.position from _staff_before b where b.id = t::uuid) where id = t::uuid;

-- >>> ТЯЛО-DOWN
drop table if exists public.grafik_position_store;
drop table if exists public.grafik_positions;
-- CHECK-ът се връща NOT VALID: заварени хора с нова длъжност (Управител …) не го спират, нов запис — да.
alter table public.grafik_staff add constraint grafik_staff_position_check
  check (position in ('Каса','Продавач','ОТЗ','Склад','Шофьор','Снабдител','Ръководител')) not valid;
-- <<< ТЯЛО-DOWN

  select count(*) into n from pg_class where relname in ('grafik_positions', 'grafik_position_store');
  if n <> 0 then raise exception 'rollback остави % таблици', n; end if;
  begin
    update public.grafik_staff set position = 'Управител' where id = t::uuid;
    raise exception 'след rollback „Управител“ мина';
  exception when check_violation then r := r || ' | след rollback „Управител“ — отказан (CHECK NOT VALID)';
  end;
  select count(*) into n from _staff_before b join public.grafik_staff s on s.id = b.id where s.position is distinct from b.position;
  if n <> 0 then raise exception 'rollback: % разлики в позициите', n; end if;
  raise exception 'СУХ ТЕСТ ОК%', r || ' | rollback — 0 разлики';
end $$;
