-- orders-api-transport-views-data.sql — ключ за четенето на Календар, История и
-- формата за трансфер през orders-api (Д1, етап 1а, стъпка 2, 29.12.2026,
-- сесия d1-1a-step2). Отделен от orders_api_transport (таб Транспорт).
-- Стойности: 'off' — старият път; 'on' — всички; имена на обекти, разделени със
-- запетая — само неглобалните потребители на тези обекти (ordersApiOn в shared.js).
-- ПРИЛОЖЕНА 29.12.2026 (apply_migration orders_api_transport_views_data, версия 20261229102030). Огледало — supabase/migrations/.
-- Само данни, 1 нов ред. Съществуващ ред не се пипа.
insert into public.app_settings (key, value, updated_at, updated_by)
values ('orders_api_transport_views', 'off', now(), 'orders-api-transport-views-data.sql')
on conflict (key) do nothing;

-- Проверка: select key, value, updated_at, updated_by from public.app_settings where key = 'orders_api_transport_views';

-- ROLLBACK (без ключа порталът е на стария път):
-- delete from public.app_settings where key = 'orders_api_transport_views';
