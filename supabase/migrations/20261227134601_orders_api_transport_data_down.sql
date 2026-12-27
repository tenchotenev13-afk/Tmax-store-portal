-- Rollback на 20261227134601_orders_api_transport_data.sql — без ключа порталът е на стария път.
delete from public.app_settings where key = 'orders_api_transport';
