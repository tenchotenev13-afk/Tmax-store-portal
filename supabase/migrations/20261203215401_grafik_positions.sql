-- 20261203215401_grafik_positions — приложена 03.12.2026. Изходен файл: grafik-positions-schema.sql;
-- SQL-ът (от begin; до commit;) е сверен машинно с приложения (md5: bff995eb…1e06).

-- grafik-positions-schema.sql — Работен график: общ списък с длъжности (Станислава, имейл „График платформа!“,
-- Огледало: supabase/migrations/20261203215401_grafik_positions.sql (+ _down.sql), приложена 03.12.2026.
-- 03.12.2026, т.1). Rollback: grafik-positions-schema-down.sql. Сух тест: grafik-positions-dryrun.sql
-- (същото тяло между маркерите ТЯЛО, после проверки и raise exception — нищо не остава).
--
-- ЗАЩО. „Позиция в графика“ (grafik_staff.position) беше твърд списък в grafik.js (GR_POSITIONS: Каса,
-- Продавач, ОТЗ, Склад, Шофьор, Снабдител, Ръководител). Станислава иска още: Управител, Зам. управител,
-- Началник склад, Хигиенист, Гл. касиер, Мотокарист, Специалист техническа поддръжка.
--
-- МОДЕЛ (по общите сектори, т.7)
-- 1) grafik_positions — общ списък за веригата; поддържа го admin през grafik-api.
-- 2) grafik_position_store — изключение по магазин: hidden (длъжността не се предлага в магазина).
-- 3) grafik_staff.position ОСТАВА ТЕКСТ (името). Заварените 7 стават 7 общи реда със същите имена —
--    данните на хората не се пипат; снимките на подадените месеци и Excel за ТРЗ не се променят.
--    Име на длъжност, която някой ползва, не се преименува (grafik-api) — само се изключва.
-- 4) daily_group_id — в дневните сборове („по позиция“) длъжността се брои в реда на друга
--    (решение на Тенчо 03.12.2026): Управител, Зам. управител → Ръководител; Началник склад,
--    Мотокарист → Склад; Гл. касиер → Каса; Хигиенист, Специалист техническа поддръжка — свой ред.
--    Едно ниво: групата е длъжност без своя група (проверява grafik-api).
-- „Специалист техническа поддръжка“ — обща (решение на Тенчо 03.12.2026, не само за Троян).
--
-- ПРАВА: както останалите grafik_* — RLS без политики, без права за anon / authenticated (default
-- privileges дават SELECT/INSERT/UPDATE на нова таблица — затова изричното revoke). Четене и запис
-- само през grafik-api. Огледалото не тегли grafik_* (mirror-tables.txt) — редът в опашката на Живко
-- е само за записа.
--
-- CHECK (кросфайловият преглед, 03.12.2026): grafik_staff_position_check пускаше само 7-те имена —
-- миграцията го маха (стъпка 4), иначе „Управител“ и останалите падат при запис с db_constraint.
-- Rollback-ът го връща NOT VALID (заварените с новите длъжности не го спират).
--
-- ЗАВАРЕНИ ДАННИ (правило 9, 03.12.2026): grafik_staff — 285 реда; position: Продавач 144, Каса 40,
-- Склад 25, Снабдител 20, Ръководител 15, Шофьор 10, ОТЗ 9, без позиция 22. Друга стойност — няма.
--
-- РЕД НА ПУСКАНЕ: grafik-api, който понася липсата на таблиците (PGRST205 → твърдият списък), се
-- деплойва ПРЕДИ миграцията.

begin;

do $$
declare n int;
begin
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
end $$;

commit;
