-- grafik-otsastvia-kodove-data-down.sql — връща grafik-otsastvia-kodove-data.sql (сесия grafik-legenda-otsastvia).
-- Спира, ако ТРЗ вече е сложила някой от четирите кода с поправка: без реда в таблицата кодът „не е във ВТР“ и
-- Excel / печатът на месеца отказват. Първо се решава какво става с поправките.

do $$
begin
  if exists (select 1 from public.grafik_official_fixes where code in ('Майч', 'С', 'Д', 'А')) then
    raise exception 'Има поправки на ТРЗ с Майч / С / Д / А — кодовете не се махат.';
  end if;
end $$;

delete from public.grafik_vtr_codes
 where kind = 'absence' and hours is null
   and (code, legend) in (('Майч', 'МАЙЧИНСТВО'), ('С', 'САМООТЛЪЧКА'),
                          ('Д', 'ИЗПЪЛНЕНИЕ НА ДЪРЖАВНИ ЗАДЪЛЖЕНИЯ'), ('А', 'С РАЗРЕШЕНИЕ НА АДМИНИСТРАЦИЯТА'));
