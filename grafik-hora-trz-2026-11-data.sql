-- grafik-hora-trz-2026-11-data.sql — хората от справката на ТРЗ (ОМЕКС „Справка сектори“, ноември 2026)
-- Сесия grafik-hora-trz, 13.12.2026. Решения на Тенчо 11.12 и 13.12.2026:
--   • нови: договор 8 ч., без длъжност, без дата на постъпване; регионалните ги допълват в „👥 Персонал“;
--   • име в графика по конвенцията на обекта: Кърджали — цялото име с главни; Раднево — „ИМЕ ФАМИЛИЯ“ с главни;
--     другите — цялото име;
--   • сектор: първият по ТРЗ (избор на чата), САМО към общ сектор по 10 съответствия (вариант А); нов сектор
--     не се създава; друго име / скрит общ сектор → без сектор;
--   • преименуване: full_name по ТРЗ; short_name се сменя само когато е равен на старото full_name
--     (точно → новото име; с главни → новото с главни);
--   • Силистра (Ивелина) — пропусната, чака обекта (claude/open).
-- ИМЕНАТА НЕ СА В РЕПОТО: __DATA__ е JSON {"new":[{st,fn,sec}],"ren":[{st,old,nw}]}, генериран от
-- docs/grafik/grafik-hora-TRZ-2026-11.xlsx (gitignore) и подаден само при apply_migration
-- (миграция grafik_hora_trz_2026_11). Тук — шаблонът, по който е генериран.
-- Пропуск (дубликат / не е намерен точно веднъж / заето име в графика) не спира записа — излиза като
-- NOTICE и се вижда в сверката след записа.
-- Маркер: created_by / updated_by = 'import trz 2026-11'; одит в grafik_audit (НЕ в audit_log — той е
-- четим с публичния ключ). Rollback: grafik-hora-trz-2026-11-data-down.sql (по маркера и одита).
-- Схемата не се променя; grafik_rows, grafik_changes и ЕГН не се пипат.

do $$
declare
  mk  constant text := 'import trz 2026-11';
  d   jsonb := '__DATA__'::jsonb;
  map jsonb := '{"касова зона":"Каса","баня, ВиК, бойлери":"Баня/ВиК","машини и инструменти":"Машинки",
                 "Домашни потреби и битова химия":"Домашни потреби","бои и тапети":"Бои","плочки и ламинат":"Плочки",
                 "градина":"Градина","строителство":"Строителство","осветление":"Осветление","текстил":"Текстил"}'::jsonb;
  r jsonb; n int; sid uuid; osn text; nsn text; sec uuid; secnm text; so int; w text[];
  c_ren int := 0; c_new int := 0; c_skip int := 0;
begin
  -- 1. Преименуване
  for r in select * from jsonb_array_elements(d->'ren') loop
    select count(*) into n from grafik_staff where store_name = r->>'st' and full_name = r->>'old';
    if n <> 1 then raise notice 'ПРЕИМЕНУВАНЕ ПРОПУСНАТО (% реда): % / %', n, r->>'st', r->>'old'; c_skip := c_skip + 1; continue; end if;
    select id, short_name into sid, osn from grafik_staff where store_name = r->>'st' and full_name = r->>'old';
    nsn := case when osn = r->>'old' then r->>'nw' when osn = upper(r->>'old') then upper(r->>'nw') else osn end;
    if nsn <> osn and exists (select 1 from grafik_staff x where x.store_name = r->>'st' and x.id <> sid
        and lower(btrim(x.short_name)) = lower(btrim(nsn))) then
      raise notice 'ПРЕИМЕНУВАНЕ ПРОПУСНАТО (заето име в графика): % / %', r->>'st', r->>'old'; c_skip := c_skip + 1; continue;
    end if;
    update grafik_staff set full_name = r->>'nw', short_name = nsn, updated_by = mk, updated_at = now() where id = sid;
    insert into grafik_audit (event, user_email, user_role, grafik_kind, store_name, success, details)
    values ('grafik_staff_rename_import', mk, 'admin', 'admin', r->>'st', true,
      jsonb_build_object('id', sid, 'old_full', r->>'old', 'new_full', r->>'nw', 'old_short', osn, 'new_short', nsn, 'source', mk));
    c_ren := c_ren + 1;
  end loop;

  -- 2. Нови хора (редът на файла; след последния в обекта, през 10)
  for r in select * from jsonb_array_elements(d->'new') loop
    if exists (select 1 from grafik_staff x where x.store_name = r->>'st'
        and lower(regexp_replace(btrim(x.full_name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(r->>'fn'), '\s+', ' ', 'g'))) then
      raise notice 'НОВ ПРОПУСНАТ (дубликат): % / %', r->>'st', r->>'fn'; c_skip := c_skip + 1; continue;
    end if;
    w := regexp_split_to_array(btrim(r->>'fn'), '\s+');
    nsn := case r->>'st' when 'Кърджали' then upper(btrim(r->>'fn'))
                         when 'Раднево'  then upper(w[1] || ' ' || w[array_length(w, 1)])
                         else btrim(r->>'fn') end;
    if exists (select 1 from grafik_staff x where x.store_name = r->>'st' and lower(btrim(x.short_name)) = lower(nsn)) then
      raise notice 'НОВ ПРОПУСНАТ (заето име в графика): % / %', r->>'st', r->>'fn'; c_skip := c_skip + 1; continue;
    end if;
    sec := null; secnm := map->>(r->>'sec');
    if secnm is not null then
      select s.id into sec from grafik_sectors s
       where s.store_name is null and s.active and lower(btrim(s.name)) = lower(secnm)
         and not exists (select 1 from grafik_sector_store o where o.sector_id = s.id and o.store_name = r->>'st' and o.hidden);
    end if;
    if coalesce(r->>'sec', '') <> '' and sec is null then
      raise notice 'БЕЗ СЕКТОР (няма съответствие): % / % / %', r->>'st', r->>'fn', r->>'sec';
    end if;
    select coalesce(max(sort_order), 0) + 10 into so from grafik_staff where store_name = r->>'st';
    insert into grafik_staff (store_name, short_name, full_name, position, hours_per_day, hired_on, sector_id, sort_order, created_by, updated_by)
    values (r->>'st', nsn, btrim(r->>'fn'), null, 8, null, sec, so, mk, mk)
    returning id into sid;
    insert into grafik_audit (event, user_email, user_role, grafik_kind, store_name, success, details)
    values ('grafik_staff_create', mk, 'admin', 'admin', r->>'st', true,
      jsonb_build_object('id', sid, 'source', mk, 'fields', jsonb_build_object('short_name', nsn, 'full_name', btrim(r->>'fn'),
        'hours_per_day', 8, 'sector_id', sec, 'sort_order', so, 'trz_sector', r->>'sec')));
    c_new := c_new + 1;
  end loop;

  raise notice 'import trz 2026-11: преименувани %, нови %, пропуснати %', c_ren, c_new, c_skip;
end $$;
