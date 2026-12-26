-- grafik-skladove-hora-2026-12-data.sql — хората на двата логистични склада (справка на ТРЗ, ОМЕКС, декември 2026)
-- Сесия grafik-skladove-hora, 26.12.2026. По образеца на grafik-hora-trz-2026-11-data.sql:
--   • нови: договор 8 ч., без дата на постъпване, без сектор; име в графика = цялото име;
--   • длъжността от справката → contract_title („длъжност по договор“ — тя излиза в бланката и Excel за ТРЗ), дословно;
--     position (общият списък grafik_positions) — само при същото име (без главни / малки); няма ли я — празна. Нова длъжност
--     НЕ се създава: списъкът е общ за всички обекти и редът влиза в избора и дневните сборове на магазините;
--   • дубликат (същото име в същия обект) или заето име в графика → пропуск с NOTICE, не спира записа;
--   • ЕГН не се внася тук.
-- ИМЕНАТА НЕ СА В РЕПОТО: __DATA__ е JSON [{st,fn,pos}], подаден само при apply_migration
-- (миграция grafik_skladove_hora_2026_12). Тук — шаблонът.
-- Маркер: created_by / updated_by = 'import trz 2026-12 skladove'; одит в grafik_audit (НЕ в audit_log — той е четим с
-- публичния ключ). Rollback: grafik-skladove-hora-2026-12-data-down.sql.
-- Схемата не се променя; grafik_rows, grafik_changes и ЕГН не се пипат. Преди него — grafik-api и порталът със складовете.

do $$
declare
  mk constant text := 'import trz 2026-12 skladove';
  d  jsonb := '__DATA__'::jsonb;
  r jsonb; sid uuid; nm text; pos text; so int; c_new int := 0; c_skip int := 0; c_pos int := 0;
begin
  for r in select * from jsonb_array_elements(d) loop
    if r->>'st' not in ('Логистичен склад Добрич', 'Логистичен склад Търговище')
       or not exists (select 1 from stores s where s.name = r->>'st') then
      raise exception 'Непознат обект: %', r->>'st';
    end if;
    nm := regexp_replace(btrim(r->>'fn'), '\s+', ' ', 'g');
    if coalesce(nm, '') = '' then raise exception 'Ред без име (%).', r->>'st'; end if;
    if exists (select 1 from grafik_staff x where x.store_name = r->>'st'
        and (lower(regexp_replace(btrim(x.full_name), '\s+', ' ', 'g')) = lower(nm) or lower(btrim(x.short_name)) = lower(nm))) then
      raise notice 'НОВ ПРОПУСНАТ (дубликат / заето име): % / %', r->>'st', nm; c_skip := c_skip + 1; continue;
    end if;
    pos := null;
    select p.name into pos from grafik_positions p where p.active and lower(btrim(p.name)) = lower(btrim(r->>'pos')) limit 1;
    if pos is not null then c_pos := c_pos + 1; end if;
    select coalesce(max(sort_order), 0) + 10 into so from grafik_staff where store_name = r->>'st';
    insert into grafik_staff (store_name, short_name, full_name, contract_title, position, hours_per_day, hired_on, sector_id, sort_order, created_by, updated_by)
    values (r->>'st', nm, nm, nullif(btrim(r->>'pos'), ''), pos, 8, null, null, so, mk, mk)
    returning id into sid;
    insert into grafik_audit (event, user_email, user_role, grafik_kind, store_name, success, details)
    values ('grafik_staff_create', mk, 'admin', 'admin', r->>'st', true,
      jsonb_build_object('id', sid, 'source', mk, 'fields', jsonb_build_object('short_name', nm, 'full_name', nm,
        'contract_title', r->>'pos', 'position', pos, 'hours_per_day', 8, 'sort_order', so)));
    c_new := c_new + 1;
  end loop;
  raise notice '%: нови %, пропуснати %, с длъжност от списъка %', mk, c_new, c_skip, c_pos;
end $$;
