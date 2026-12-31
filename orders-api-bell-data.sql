-- orders-api-bell-data.sql — ключ за id-тата на звънеца (checkNewOrders) през
-- orders-api, действие bell (Д1, етап 1а, стъпка 3, 31.12.2026, сесия
-- d1-1a-step3). Отделен от orders_api_transport и orders_api_transport_views.
-- Стойности: 'off' — старите две заявки; 'on' — всички; имена на обекти, разделени
-- със запетая — само неглобалните потребители на тези обекти (ordersApiOn в shared.js).
-- ПРИЛОЖЕНА 31.12.2026 (apply_migration orders_api_bell_data, версия 20261231095155). Огледало — supabase/migrations/.
-- Само данни, 1 нов ред. Съществуващ ред не се пипа.
insert into public.app_settings (key, value, updated_at, updated_by)
values ('orders_api_bell', 'off', now(), 'orders-api-bell-data.sql')
on conflict (key) do nothing;

-- Проверка: select key, value, updated_at, updated_by from public.app_settings where key = 'orders_api_bell';

-- ROLLBACK (без ключа порталът е на стария път):
-- delete from public.app_settings where key = 'orders_api_bell';
