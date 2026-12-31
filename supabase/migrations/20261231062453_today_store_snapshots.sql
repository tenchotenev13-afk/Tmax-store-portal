-- today-store-snapshots-schema.sql — „Днес“: дневна снимка ПО ОБЕКТ, етап 2а (30.12.2026, сесия dnes-snimka-obekti).
-- Rollback: today-store-snapshots-schema-down.sql.
-- Миграция today_store_snapshots, версия 20261231062453, приложена 31.12.2026 (apply_migration) — ПРЕДИ push на today.js.
-- Проверено след нея: 11 колони, PK (day, store_name), двете политики; anon — select / insert / update, без delete и
-- truncate; authenticated — без права; mirror_reader — само select; 0 реда.
--
-- Един ред = ден × обект. Пише го браузърът (todaySaveStoreSnapshots в today.js) с UPSERT по (day, store_name);
-- последното отваряне за деня печели, но колона на незареден
-- източник не се праща (остава по-ранната стойност); ден без отваряне няма ред. Изглед за анализ още няма (етап 2б).
--   pct / done / total — като на реда на обекта в „Днес“; null = задачите не са се заредили нито веднъж за деня, или обектът
--                        няма ред в „Днес“ (складове, Сервиз Троян). pct е null и при total 0.
--   pend_*             — чакащите по източник от „Изисква намеса“; null = източникът не се е заредил нито веднъж за деня, 0 = няма.
--   oldest_pending     — работни дни на най-старото чакащо; пише се само при три заредени източника; null и когато няма чакащи.
--   missed             — [{id, kind: 'bulletin' | 'recurring', title, module}] — дължими днес, неизпълнени при записа.
--
-- ПРАВА. Като report_snapshots: permissive anon_all_* using (true), без DELETE. КОМПРОМИС: anon ключът е публичен,
-- затова който го има, може да чете и да презапише снимка — решение на Тенчо от заданието, данните са справочни.
-- ЗАВАРЕНИ ДАННИ: таблицата е нова — 0 засегнати реда. Масово триене: няма.

create table public.today_store_snapshots (
  day date not null,
  store_name text not null,
  pct numeric,
  done integer,
  total integer,
  pend_transfers integer,
  pend_loading integer,
  pend_orders integer,
  oldest_pending integer,
  missed jsonb,
  updated_at timestamptz not null default now(),
  primary key (day, store_name)
);

comment on table public.today_store_snapshots is
  'Днес: дневна снимка по обект (ден × обект). null в pend_* = източникът не се е заредил, не 0. Последното отваряне печели, незареденото не се презаписва.';

alter table public.today_store_snapshots enable row level security;
revoke all on public.today_store_snapshots from anon, authenticated;
grant select, insert, update on public.today_store_snapshots to anon;
create policy anon_all_today_store_snapshots on public.today_store_snapshots for all to anon using (true) with check (true);

grant select on public.today_store_snapshots to mirror_reader;
create policy mirror_reader_select on public.today_store_snapshots for select to mirror_reader using (true);
