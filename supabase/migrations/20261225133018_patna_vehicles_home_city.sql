-- patna-vehicles-home-city-schema.sql — „Пътна книжка“: начален град на колата (25.12.2026, сесия patna-vid).
-- Една нова колона, NULL, без default; заварените коли остават без град — страницата подканва.
-- Rollback: patna-vehicles-home-city-schema-down.sql. Данните — отделно: patna-vehicles-home-city-data.sql.
-- Миграция patna_vehicles_home_city, версия 20261225133018, приложена 25.12.2026 (apply_migration).
-- Проверено след нея: text, NULL, без default; mirror_reader я чете, anon през REST → 42501; 8 коли, всички без град.
-- Прилага се ПРЕДИ деплоя на patna-api (repo.ts чете колоната).
-- Права: anon / authenticated нямат никакви върху таблицата; mirror_reader е със SELECT върху
-- цялата (patna-schema.sql), затова новата колона не иска нов grant.
alter table public.patna_vehicles add column home_city text null;
