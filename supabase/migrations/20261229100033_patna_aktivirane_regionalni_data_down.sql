-- Rollback на 20261229100033_patna_aktivirane_regionalni_data.sql — петте коли пак са неактивни.
-- Записите им остават; кола с вече въведени дни става само за четене и я няма в „Днес“.
update public.patna_vehicles set active = false
 where plate in ('CB1623CH', 'CB8637BT', 'CB6248CP', 'B0112TA', 'B5458HH')
   and active = true;
