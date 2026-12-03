-- co-date-72026-data.sql — Клиентски заявки (03.12.2026, сесия co-date-72026):
-- две приключени заявки на Търговище са с година 72026 в client_orders.date
-- (колоната е text) и дават опция „72026-0 72026“ във филтъра „Месец“.
--
--   5eb6a1f1-… in_num 0039  72026-02-05 → 2026-07-25
--   965d69a6-… in_num 0046  72026-02-08 → 2026-07-28
--
-- Решение на Тенчо 03.12.2026: date = местната дата (Europe/Sofia) на
-- created_at. Истинската дата не се знае; и двете са status 'done'.
-- Проверка преди (03.12.2026): в date / delivery / co_eta / created_at /
-- co_processed_at / client_notified_at няма други стойности извън 2020–2100,
-- а в date — нищо извън формата гггг-мм-дд. Тригерът на таблицата е само
-- BEFORE INSERT — UPDATE не задейства нищо.
-- Схема няма → ред за Живко не трябва (огледалото прави пълен UPSERT и
-- взема двата реда само).
--
-- Предпазител: UPDATE само по двата id И само ако date е още старата
-- стойност; засегнати ≠ 2 → RAISE и нищо не се записва.

do $codate$
declare
  n_upd integer;
begin
  update public.client_orders as c
     set date = v.new_date
    from (values
      ('5eb6a1f1-9dca-47b7-8c31-ba9ce88f4fe9'::uuid, '72026-02-05', '2026-07-25'),
      ('965d69a6-fc38-44ab-a536-314b5f30a260'::uuid, '72026-02-08', '2026-07-28')
    ) as v(id, old_date, new_date)
   where c.id = v.id and c.date = v.old_date;
  get diagnostics n_upd = row_count;
  if n_upd <> 2 then
    raise exception 'co-date-72026: засегнати % реда вместо 2 — връщам назад', n_upd;
  end if;
  raise notice 'co-date-72026-data: 2 реда → date по created_at (София)';
end
$codate$;

-- ── ROLLBACK (отделно, при нужда) ──────────────────────────────────────────
-- Връща старите стойности по id, само ако date е още новата; ≠ 2 → RAISE.
-- do $codaterb$
-- declare n_upd integer;
-- begin
--   update public.client_orders as c
--      set date = v.old_date
--     from (values
--       ('5eb6a1f1-9dca-47b7-8c31-ba9ce88f4fe9'::uuid, '72026-02-05', '2026-07-25'),
--       ('965d69a6-fc38-44ab-a536-314b5f30a260'::uuid, '72026-02-08', '2026-07-28')
--     ) as v(id, old_date, new_date)
--    where c.id = v.id and c.date = v.new_date;
--   get diagnostics n_upd = row_count;
--   if n_upd <> 2 then
--     raise exception 'co-date-72026 rollback: засегнати % реда вместо 2', n_upd;
--   end if;
-- end
-- $codaterb$;
