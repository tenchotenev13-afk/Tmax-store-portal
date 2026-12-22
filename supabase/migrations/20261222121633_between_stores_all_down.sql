-- between_stores_all_down — rollback на between_stores_all: връща пилота (Търговище, Сливен, Кърджали).

update public.app_settings
   set value = 'Търговище,Сливен,Кърджали'
 where key = 'between_stores_stores';
