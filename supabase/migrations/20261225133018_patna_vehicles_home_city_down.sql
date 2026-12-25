-- patna-vehicles-home-city-schema-down.sql — rollback на patna-vehicles-home-city-schema.sql.
-- Първо се връща patna-api v3, иначе живата функция чете колона, която я няма.
-- Изборът на град се губи; записите за дните не се засягат.
alter table public.patna_vehicles drop column if exists home_city;
