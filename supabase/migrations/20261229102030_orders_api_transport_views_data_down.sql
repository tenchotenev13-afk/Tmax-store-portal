-- Rollback на 20261229102030_orders_api_transport_views_data.sql — без ключа порталът е на стария път.
delete from public.app_settings where key = 'orders_api_transport_views';
