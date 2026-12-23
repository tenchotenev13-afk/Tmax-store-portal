-- grafik-otsastvia-kodove-data.sql — Работен график: още четири отсъствия в кодовете на ВТР, за легендата под
-- официалния график (ТРЗ, 23.12.2026; сесия grafik-legenda-otsastvia). Rollback: grafik-otsastvia-kodove-data-down.sql.
-- Само данни — схемата не се променя. Прилага се ПРЕДИ push-а на кода.
--
-- Към всяко ВТР, което има „Б“ (отсъствие): Майч, С, Д, А — kind 'absence', без часове, веднага след „Б“ по
-- sort_order. Код, който ВТР-то вече има, не се дублира (UNIQUE не пази при valid_from NULL).
-- Странично действие: ТРЗ може да избира четирите кода в „Поправка на ТРЗ“ (grFixCodes добавя всички отсъствия).

insert into public.grafik_vtr_codes (vtr_id, code, hours, kind, seasons, legend, sort_order)
select b.vtr_id, v.code, null, 'absence', null, v.legend, b.so + v.n
  from (select vtr_id, max(sort_order) as so from public.grafik_vtr_codes
         where code = 'Б' and kind = 'absence' group by vtr_id) b
 cross join (values
    (1, 'Майч', 'МАЙЧИНСТВО'),
    (2, 'С',    'САМООТЛЪЧКА'),
    (3, 'Д',    'ИЗПЪЛНЕНИЕ НА ДЪРЖАВНИ ЗАДЪЛЖЕНИЯ'),
    (4, 'А',    'С РАЗРЕШЕНИЕ НА АДМИНИСТРАЦИЯТА')
  ) as v(n, code, legend)
 where not exists (select 1 from public.grafik_vtr_codes x where x.vtr_id = b.vtr_id and x.code = v.code);

do $$
begin
  if (select count(*) from public.grafik_vtr_codes where kind = 'absence' and hours is null and code in ('Майч', 'С', 'Д', 'А'))
     <> 4 * (select count(distinct vtr_id) from public.grafik_vtr_codes where code = 'Б' and kind = 'absence') then
    raise exception 'grafik_otsastvia_kodove: очакват се по 4 кода на ВТР';
  end if;
end $$;
