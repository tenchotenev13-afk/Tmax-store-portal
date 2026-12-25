-- patna-vehicles-home-city-data.sql — начален град на колата на Тенчо (25.12.2026, сесия patna-vid).
-- СЛЕД patna-vehicles-home-city-schema.sql и проверката ѝ; отделно „давай“. Един ред.
-- Пуснат на 25.12.2026 (execute_sql): 1 ред, id 1; другите 7 коли — NULL. Не се пуска втори път.
-- Rollback: patna-vehicles-home-city-data-down.sql.
update public.patna_vehicles set home_city = 'Димитровград' where plate = 'CB6257CP' and home_city is null returning id, plate, home_city;
