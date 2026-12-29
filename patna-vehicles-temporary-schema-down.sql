-- Rollback на patna-vehicles-temporary-schema.sql.
-- ПЪРВО се връщат старите версии на patna-api и patna-monthly — новите четат колоната.
-- Номер при повече от един човек → отказ с номера и id-тата, нищо не се променя и не се трие:
-- записите на двата реда са на различни хора. Отметката „временна“ (и на ВРЕМЕННА-2026-08) се губи.
do $mig$
declare dup text;
begin
  lock table public.patna_vehicles in access exclusive mode;
  select string_agg(x.plate || ' (id ' || x.ids || ')', '; ') into dup from (
    select plate, string_agg(id::text, ', ' order by id) as ids
      from public.patna_vehicles group by plate having count(*) > 1 order by plate) x;
  if dup is not null then
    raise exception 'Rollback отказан: номер при повече от един човек — %. Нищо не е променено.', dup;
  end if;
  drop index public.patna_vehicles_owner_plate_key;
  alter table public.patna_vehicles add constraint patna_vehicles_plate_key unique (plate);
  alter table public.patna_vehicles drop column temporary;
end
$mig$;
