-- patna-schema-down.sql — rollback на patna-schema.sql (24.12.2026, сесия patna-etap1).
-- Първо се спира patna-api, иначе живата функция вика таблици, които ги няма.
-- ВНИМАНИЕ: трие и въведените дни. Влязат ли истински записи или архивът на
-- старата таблица (patna_import_raw), пускането иска отделно решение и копие.
-- Политиките, правата и поредиците падат с таблиците.
drop function if exists public.patna_save_day(bigint, date, integer, text, text);
drop table if exists public.patna_import_raw;
drop table if exists public.patna_viewers;
drop table if exists public.patna_months;
drop table if exists public.patna_entries;
drop table if exists public.patna_vehicles;
