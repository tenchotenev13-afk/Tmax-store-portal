-- orders-api-transport-data.sql — ключ за четенето на Транспорт през orders-api
-- (Д1, етап 1а, 27.12.2026, сесия d1-1a-transport).
-- Стойности: 'off' — старият път; 'on' — всички; имена на обекти, разделени със
-- запетая — само неглобалните потребители на тези обекти (ordersApiOn в shared.js).
-- ПРИЛОЖЕНА 27.12.2026 (apply_migration orders_api_transport_data, версия 20261227134601). Огледало — supabase/migrations/.
-- Само данни, 1 нов ред. Съществуващ ред не се пипа.
insert into public.app_settings (key, value, updated_at, updated_by)
values ('orders_api_transport', 'off', now(), 'orders-api-transport-data.sql')
on conflict (key) do nothing;

-- Проверка: select key, value, updated_at, updated_by from public.app_settings where key = 'orders_api_transport';

-- ROLLBACK (без ключа порталът е на стария път):
-- delete from public.app_settings where key = 'orders_api_transport';
