-- patna-vehicles-regionalni-neaktivni-data-down.sql — rollback на patna-vehicles-regionalni-neaktivni-data.sql.
-- С него се активират петте коли след инструкцията; за част от тях — остави само техните номера.
update public.patna_vehicles set active = true
 where plate in ('CB1623CH', 'CB8637BT', 'CB6248CP', 'B0112TA', 'B5458HH') and not active
returning id, plate, active;
