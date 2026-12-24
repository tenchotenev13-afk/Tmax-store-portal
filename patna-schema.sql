-- patna-schema.sql — „Пътна книжка“, етап 1 от 4 (24.12.2026, сесия patna-etap1).
-- Пет таблици + една функция за запис. Rollback: patna-schema-down.sql.
-- Миграция patna, версия 20261224131431, приложена 24.12.2026 (apply_migration, без begin/commit).
-- Проверено след нея: anon през REST → 42501 и за петте; mirror_reader чете; тялото на
-- patna_save_day в базата = файла (md5).
--
-- * Данните се четат и пишат САМО през едж функцията patna-api (service ключ).
--   anon / authenticated — никакви права; RLS без политики за тях. Правата по
--   подразбиране в public дават на anon arw върху нова таблица и EXECUTE върху
--   нова функция (сверено в базата на 24.12.2026) — затова изричните revoke.
-- * Изминатите км НЕ се пазят — смятат се от start_km / end_km.
-- * patna_viewers — кой вижда всички книжки. Изрично по имейл, НЕ по роля:
--   регионалните са с роля accounting.
-- * plate допуска номер-заместител за кола с неизвестен номер
--   (напр. 'ВРЕМЕННА-2026-08', active = false).
-- * patna_import_raw — архив на старата Google таблица, ред по ред. patna-api не го чете.
-- * Огледалото (mirror_reader) — в СЪЩАТА миграция: grant select + политика;
--   редове в tools/mirror-key/mirror-tables.txt и zhivko-opashka.md.
-- ЗАВАРЕНИ ДАННИ: нови празни таблици, нищо не се засяга.

create table public.patna_vehicles (
  id         bigint generated always as identity primary key,
  plate      text not null unique,
  make       text null,
  user_email text null,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.patna_entries (
  id         bigint generated always as identity primary key,
  vehicle_id bigint not null references public.patna_vehicles(id),
  user_email text not null,
  day        date not null,
  start_km   integer not null check (start_km > 0),
  end_km     integer null,
  route      text null,
  note       text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patna_entries_vehicle_day_key unique (vehicle_id, day),
  constraint patna_entries_end_km_check check (end_km is null or end_km >= start_km)
);

create table public.patna_months (
  vehicle_id   bigint not null references public.patna_vehicles(id),
  month        date not null check (extract(day from month) = 1),
  submitted_at timestamptz not null,
  submitted_by text not null,
  primary key (vehicle_id, month)
);

create table public.patna_viewers (
  email      text primary key,
  created_at timestamptz not null default now()
);

create table public.patna_import_raw (
  id          bigint generated always as identity primary key,
  source      text not null,
  sheet       text not null,
  row_no      integer not null,
  cells       jsonb not null,
  imported_at timestamptz not null default now(),
  constraint patna_import_raw_source_sheet_row_key unique (source, sheet, row_no)
);

revoke all on public.patna_vehicles, public.patna_entries, public.patna_months, public.patna_viewers, public.patna_import_raw from anon, authenticated;
revoke all on sequence public.patna_vehicles_id_seq, public.patna_entries_id_seq, public.patna_import_raw_id_seq from anon, authenticated;

alter table public.patna_vehicles enable row level security;
alter table public.patna_entries enable row level security;
alter table public.patna_months enable row level security;
alter table public.patna_viewers enable row level security;
alter table public.patna_import_raw enable row level security;

grant select on public.patna_vehicles, public.patna_entries, public.patna_months, public.patna_viewers, public.patna_import_raw to mirror_reader;
create policy mirror_reader_select on public.patna_vehicles for select to mirror_reader using (true);
create policy mirror_reader_select on public.patna_entries for select to mirror_reader using (true);
create policy mirror_reader_select on public.patna_months for select to mirror_reader using (true);
create policy mirror_reader_select on public.patna_viewers for select to mirror_reader using (true);
create policy mirror_reader_select on public.patna_import_raw for select to mirror_reader using (true);

-- Нов ден + затваряне на предишния отворен запис — в ЕДНА транзакция.
-- Проверките са същите като в patna-api (handler.ts), повторени под заключване
-- на колата. Отказ → {"blocked": "..."} без никакъв запис.
-- Предишният = непосредствено предходният запис на колата. „смяна на кола“ не
-- се затваря: колата е била у друг и километрите до връщането ѝ не са на този ред.
create function public.patna_save_day(p_vehicle_id bigint, p_day date, p_start_km integer, p_route text, p_user_email text)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v    public.patna_vehicles;
  prev public.patna_entries;
  r    public.patna_entries;
  v_closed date;
begin
  select * into v from public.patna_vehicles where id = p_vehicle_id for update;
  if not found then return jsonb_build_object('blocked', 'vehicle'); end if;
  if v.user_email is null or lower(v.user_email) is distinct from lower(p_user_email) then
    return jsonb_build_object('blocked', 'owner');
  end if;
  if exists (select 1 from public.patna_months m
              where m.vehicle_id = v.id and m.month = date_trunc('month', p_day)::date) then
    return jsonb_build_object('blocked', 'submitted');
  end if;
  if exists (select 1 from public.patna_entries e where e.vehicle_id = v.id and e.day = p_day) then
    return jsonb_build_object('blocked', 'exists');
  end if;

  select * into prev from public.patna_entries e
   where e.vehicle_id = v.id and e.day < p_day order by e.day desc limit 1;
  if found then
    if p_start_km < coalesce(prev.end_km, prev.start_km) then
      return jsonb_build_object('blocked', 'km', 'last_km', coalesce(prev.end_km, prev.start_km), 'last_day', prev.day);
    end if;
    if prev.end_km is null and btrim(coalesce(prev.note, '')) <> 'смяна на кола' then
      if exists (select 1 from public.patna_months m
                  where m.vehicle_id = v.id and m.month = date_trunc('month', prev.day)::date) then
        return jsonb_build_object('blocked', 'prev_submitted', 'last_day', prev.day);
      end if;
      update public.patna_entries set end_km = p_start_km, updated_at = now() where id = prev.id;
      v_closed := prev.day;
    end if;
  end if;

  insert into public.patna_entries (vehicle_id, user_email, day, start_km, route)
  values (v.id, p_user_email, p_day, p_start_km, p_route)
  returning * into r;
  return jsonb_build_object('entry', to_jsonb(r), 'closed_day', v_closed);
end;
$$;

revoke all on function public.patna_save_day(bigint, date, integer, text, text) from public, anon, authenticated;
grant execute on function public.patna_save_day(bigint, date, integer, text, text) to service_role;
