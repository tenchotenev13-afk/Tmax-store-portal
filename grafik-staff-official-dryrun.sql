-- grafik-staff-official-dryrun.sql — СУХ ТЕСТ на grafik-staff-official-schema.sql (+ rollback).
-- Телата между маркерите ТЯЛО / ТЯЛО-DOWN са копирани буквално от двата файла.
-- Целият тест е в ЕДИН DO блок, който завършва с raise exception: изключението отменя всичко.
-- Резултатът е в текста на грешката (ERROR: СУХ ТЕСТ ОК …). Друга грешка = тестът е паднал.

do $$
declare n int; r text := ''; t text; s text;
begin
  create temp table _staff_before on commit drop as select * from public.grafik_staff;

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

  -- ── Проверки след тялото ─────────────────────────────────────────────────
  select id::text, store_name into t, s from public.grafik_staff order by id limit 1;
  update public.grafik_staff set official_store = 'Севлиево' where id = t::uuid and store_name <> 'Севлиево';
  update public.grafik_staff set official_store = 'Враца' where id = t::uuid and store_name = 'Севлиево';
  r := r || ' | официален обект се записва';
  begin
    update public.grafik_staff set official_store = store_name where id = t::uuid;
    raise exception 'официален = работния мина';
  exception when check_violation then r := r || ' | = работния — отказан';
  end;
  begin
    update public.grafik_staff set official_store = '  ' where id = t::uuid;
    raise exception 'празен официален мина';
  exception when check_violation then r := r || ' | празен — отказан';
  end;
  update public.grafik_staff set official_store = null where id = t::uuid;
  select count(*) into n from _staff_before;
  if n <> (select count(*) from public.grafik_staff) then raise exception 'броят на хората се промени'; end if;

-- >>> ТЯЛО-DOWN
alter table public.grafik_staff drop constraint if exists grafik_staff_official_store_check;
alter table public.grafik_staff drop column if exists official_store;
-- <<< ТЯЛО-DOWN

  select count(*) into n from information_schema.columns where table_schema = 'public' and table_name = 'grafik_staff' and column_name = 'official_store';
  if n <> 0 then raise exception 'rollback остави колоната'; end if;
  select count(*) into n from (select * from public.grafik_staff except select * from _staff_before) x;
  if n <> 0 then raise exception 'rollback: % реда се различават', n; end if;
  raise exception 'СУХ ТЕСТ ОК%', r || ' | rollback — 0 разлики';
end $$;
