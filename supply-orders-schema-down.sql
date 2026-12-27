-- Rollback на supply-orders-schema.sql. ТРИЕ въведените поръчки: има ли редове — първо износ.
-- Преди него supply.js трябва да е върнат, иначе табът показва червен ред „поръчаното не се зареди“.
-- След него: supply_orders се маха от tools/mirror-key/mirror-tables.txt и се казва на Живко.
drop table public.supply_orders;
