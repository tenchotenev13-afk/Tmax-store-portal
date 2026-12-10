-- График — число в клетката → официален код (решение на Тенчо 10.12.2026, след потвърждение от ТРЗ).
-- САМО ДАННИ (DML), без DDL: нова колона / таблица няма → без ред за Живко (огледалото тегли app_settings).
-- В работния график числото е толкова часа; в официалния — кодът от първия подходящ ред: hours = часовете,
-- days = видовете ден (Л / З1 / З2 / Н; null — всеки). Кодът трябва да е от ВТР-то към месеца, работен, със
-- същите часове и за сезона на месеца (иначе редът се прескача — grafik-engine.js prepare / grafik-api
-- resolveSetup). Преди таблицата: празничната смяна на датата (grafik_day_codes), ако часовете съвпадат.
-- Ключът липсва → нито едно число няма код („Подай“ спира, както до 10.12.2026).

begin;
insert into app_settings (key, value, updated_by) values ('grafik_hours_codes',
  '[{"hours":4,"code":"Д5/1","days":null},{"hours":6,"code":"Д8","days":null},{"hours":8,"code":"Д6/2","days":["Н"]},{"hours":8,"code":"Д1/Л","days":["Л"]},{"hours":8,"code":"Д1/З","days":["З1","З2"]},{"hours":9,"code":"Д6/1","days":["Н"]},{"hours":10,"code":"Д4/З","days":["З1","З2"]},{"hours":10.5,"code":"Д5/З","days":["З1"]},{"hours":11,"code":"Д4/Л","days":["Л"]}]',
  'grafik-chisla');
commit;

-- ROLLBACK:
-- delete from app_settings where key = 'grafik_hours_codes';
