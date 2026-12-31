-- Rollback на 20261231095155_orders_api_bell_data.sql — без ключа порталът е на стария път.
delete from public.app_settings where key = 'orders_api_bell';
