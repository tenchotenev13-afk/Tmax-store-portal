-- patna-vehicles-home-city-data-down.sql — rollback на patna-vehicles-home-city-data.sql.
-- Град, сменен междувременно от човека, не се пипа.
update public.patna_vehicles set home_city = null where plate = 'CB6257CP' and home_city = 'Димитровград' returning id, plate, home_city;
