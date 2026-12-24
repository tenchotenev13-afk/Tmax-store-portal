-- patna-seed-data-down.sql — rollback на patna-seed-data.sql.
-- Кола с вече въведен ден или подаден месец не може да се изтрие (FK) —
-- заявката пада цяла и това е нарочно: записите не се губят тихо.
delete from public.patna_viewers where email in ('l.vasileva@temax.bg', 'ten.tenev@temax.bg');
delete from public.patna_vehicles where plate in
  ('CB6257CP', 'CB0773MX', 'ВРЕМЕННА-2026-08', 'CB1623CH', 'CB8637BT', 'CB6248CP', 'B0112TA', 'B5458HH');
