-- patna-vehicles-regionalni-neaktivni-data.sql — петте регионални коли са неактивни, докато хората
-- не бъдат въведени (решение на Тенчо, 26.12.2026, сесия patna-etap3): без напомняне и извън отчета.
-- Само данни; няма нова колона или стойност → ред за Живко няма. Масово триене: няма.
-- Пуснат на 26.12.2026 (execute_sql): 5 реда, id 4–8; активна остава само CB6257CP.
-- Кола със записи не се пипа. Rollback / активиране: patna-vehicles-regionalni-neaktivni-data-down.sql.
update public.patna_vehicles v set active = false
 where v.plate in ('CB1623CH', 'CB8637BT', 'CB6248CP', 'B0112TA', 'B5458HH') and v.active
   and not exists (select 1 from public.patna_entries e where e.vehicle_id = v.id)
returning v.id, v.plate, v.active;
