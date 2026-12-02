-- razliki-razmyana-ostatak-data.sql — отваряне на редовете с изгубен остатък
-- (02.12.2026, сесия razliki-razmyana-ostatak, решение на Тенчо Б).
--
-- Осем размени, приключени 25.11–01.12 със стария „🏁 Приключи размяната“,
-- който слагаше status='received' и на двата реда, колкото и малко да покрива
-- размяната. По нито един от тези артикули няма по-късна бланка.
-- Отварят се САМО непокритите редове (остатък > 0); покритите остават received.
--
--   ред (id)                               обект     код     разлика  разменени  остават  стар отговор
--   30c159d0-620e-425a-8aa1-537731c46475   Карлово   85641   130      10         120      will_send
--   7641343a-c89d-47f6-aeb2-7371ff8f670b   Карлово   62246   100      10         90       will_send
--   65dfce85-5a29-4302-bea0-ccac76cfb162   Сливен    86169   120      60         60       return (излишък)
--   3a18f6f4-df97-4ccf-8122-2aa459d6fd07   Петрич    94238   60       10         50       return
--   267e0d32-64c3-481d-8066-fce4fe5792bc   Козлодуй  102356  20       5          15       —
--   5c697e66-dd44-466f-a57b-bbbe70e63118   Враца     102315  20       10         10       —
--   974ab96a-119e-4518-9aef-2d60e1d26dc5   Враца     102340  10       6          4        return (излишък)
--   7c1b24db-4589-4260-87ed-aedb37e6a0f7   Кърджали  104969  3        1          2        will_send
--
-- Всеки ред: status 'new', completed_by / completed_at = null,
-- warehouse_response = null (решение на Тенчо 02.12 — „Нулирай отговора“:
-- старият отговор е бил за цялата разлика, за остатъка складът отговаря
-- наново; така ходът и „📝 Без отговор“ го броят като чакащ склада — като
-- новия код в sdCloseSwap), и ред към warehouse_comment:
--   „🔁 Отворен отново 02.12: размяната покрива N от M, остават K“
--   (+ „ · предишен отговор: …“, ако е имало).
-- Бланките им → reviewed=false, където е било true: f8a79fdf (Карлово, двата
-- реда), 325bc3e1 (Петрич), 2e9775a5 (Враца 102315). Останалите четири
-- (a68ec80e, 586a3f19, c224fce4, c6a54514) са вече false — не се пипат.
--
-- Прилага се СЛЕД push-а на кода (иначе старият „Приключи“ пак ги затваря)
-- и след отделно „давай“. Схема няма → огледалото: само промяна в данни.
--
-- ═══ ПРОВЕРКА ПРЕДИ (SELECT, без промяна) ═══
-- Очаквано: 8 реда, всичките status='received', остават > 0, nswaps = 1.
--
-- with sw as (select line_id, sum(qty) s, count(*) n from (
--     select from_line_id line_id, qty from stock_diff_swaps
--     union all select to_line_id, qty from stock_diff_swaps) x group by line_id)
-- select d.id, d.store_name, d.material_code, d.status, d.warehouse_response,
--        d.warehouse_comment, d.completed_by, d.completed_at, sw.s swapped, sw.n nswaps,
--        r.id report_id, r.reviewed
--   from stock_differences d join sw on sw.line_id = d.id
--   join differences_reports r on r.id = d.report_id
--  where d.id in ('30c159d0-620e-425a-8aa1-537731c46475','7641343a-c89d-47f6-aeb2-7371ff8f670b',
--                 '65dfce85-5a29-4302-bea0-ccac76cfb162','3a18f6f4-df97-4ccf-8122-2aa459d6fd07',
--                 '267e0d32-64c3-481d-8066-fce4fe5792bc','5c697e66-dd44-466f-a57b-bbbe70e63118',
--                 '974ab96a-119e-4518-9aef-2d60e1d26dc5','7c1b24db-4589-4260-87ed-aedb37e6a0f7');
--
-- ═══ ROLLBACK (старите стойности, по id; снимка от 02.12.2026) ═══
-- update stock_differences as d set status = 'received', completed_by = v.cb,
--        completed_at = v.ca::timestamptz, warehouse_response = v.wr, warehouse_comment = v.wc
--   from (values
--     ('30c159d0-620e-425a-8aa1-537731c46475'::uuid, 'Логистика 2', '2026-11-27 15:06:25.865+00', 'will_send', 'на следващ камион'),
--     ('7641343a-c89d-47f6-aeb2-7371ff8f670b'::uuid, 'Логистика 2', '2026-11-26 08:03:54.089+00', 'will_send', 'на следващ камион'),
--     ('65dfce85-5a29-4302-bea0-ccac76cfb162'::uuid, 'Логистика 2', '2026-12-01 11:56:52.73+00',  'return',    ''),
--     ('3a18f6f4-df97-4ccf-8122-2aa459d6fd07'::uuid, 'Логистика 2', '2026-11-30 13:48:59.224+00', 'return',    ''),
--     ('267e0d32-64c3-481d-8066-fce4fe5792bc'::uuid, 'Логистика 2', '2026-11-26 08:03:42.744+00', null,        null),
--     ('5c697e66-dd44-466f-a57b-bbbe70e63118'::uuid, 'Логистика 2', '2026-11-26 08:03:21.681+00', null,        null),
--     ('974ab96a-119e-4518-9aef-2d60e1d26dc5'::uuid, 'Логистика 2', '2026-11-27 11:18:29.051+00', 'return',    ''),
--     ('7c1b24db-4589-4260-87ed-aedb37e6a0f7'::uuid, 'Логистика 2', '2026-11-30 07:58:25.248+00', 'will_send', '')
--   ) as v(id, cb, ca, wr, wc)
--  where d.id = v.id;
-- update differences_reports set reviewed = true
--  where id in ('f8a79fdf-ce51-44ba-9a64-864742ef2280','325bc3e1-8194-4504-a348-d2c4ac134967',
--               '2e9775a5-6bb0-416f-80fe-752ef7636f55');
-- (Ако складът междувременно е действал по някой ред — отговор, нова
--  размяна — rollback-ът ще го презапише; преди него се гледа редът.)

do $reopen$
declare
  n_cand integer;
  n_upd  integer;
  n_rep  integer;
begin
  create temp table _ro(id uuid primary key, swapped numeric, diff numeric, left_qty numeric, prev text) on commit drop;
  insert into _ro values
    ('30c159d0-620e-425a-8aa1-537731c46475', 10, 130, 120, '⏳ Ще се изпрати със следващ транспорт'),
    ('7641343a-c89d-47f6-aeb2-7371ff8f670b', 10, 100,  90, '⏳ Ще се изпрати със следващ транспорт'),
    ('65dfce85-5a29-4302-bea0-ccac76cfb162', 60, 120,  60, '📝 Пуснете заявка ZSTR тип 4'),
    ('3a18f6f4-df97-4ccf-8122-2aa459d6fd07', 10,  60,  50, '📄 Приемете по документи, пускам нова заявка'),
    ('267e0d32-64c3-481d-8066-fce4fe5792bc',  5,  20,  15, null),
    ('5c697e66-dd44-466f-a57b-bbbe70e63118', 10,  20,  10, null),
    ('974ab96a-119e-4518-9aef-2d60e1d26dc5',  6,  10,   4, '📝 Пуснете заявка ZSTR тип 4'),
    ('7c1b24db-4589-4260-87ed-aedb37e6a0f7',  1,   3,   2, '⏳ Ще се изпрати със следващ транспорт');

  -- Гард: всеки ред е още received и сумата на размените му е тази от снимката.
  select count(*) into n_cand
    from _ro
    join stock_differences d on d.id = _ro.id and d.status = 'received'
   where (select coalesce(sum(s.qty), 0) from stock_diff_swaps s
           where s.from_line_id = _ro.id or s.to_line_id = _ro.id) = _ro.swapped;
  if n_cand <> 8 then
    raise exception 'Очаквани 8 кандидата (received, със същата сума на размените), намерени %', n_cand;
  end if;

  update stock_differences d
     set status = 'new', completed_by = null, completed_at = null,
         warehouse_response = null,
         warehouse_comment = concat_ws(E'\n', nullif(btrim(d.warehouse_comment), ''),
           '🔁 Отворен отново 02.12: размяната покрива ' || _ro.swapped || ' от ' || _ro.diff ||
           ', остават ' || _ro.left_qty || coalesce(' · предишен отговор: ' || _ro.prev, ''))
    from _ro
   where d.id = _ro.id and d.status = 'received';
  get diagnostics n_upd = row_count;
  if n_upd <> 8 then
    raise exception 'Отворени % реда вместо 8 — отменено', n_upd;
  end if;

  update differences_reports set reviewed = false
   where id in ('f8a79fdf-ce51-44ba-9a64-864742ef2280','325bc3e1-8194-4504-a348-d2c4ac134967',
                '2e9775a5-6bb0-416f-80fe-752ef7636f55')
     and reviewed = true;
  get diagnostics n_rep = row_count;
  raise notice 'Отворени редове: %, бланки → reviewed=false: %', n_upd, n_rep;
end
$reopen$;
