-- grafik-store-regime-data-down.sql — rollback на grafik-store-regime-data.sql.
-- Маха ВСИЧКИ заповеди за януари 2027 (и записаните после от портала) и връща подразбирането за януари / февруари на З2.
-- Подадени месеци не се пипат (пазят сезона от снимката).

begin;

delete from public.grafik_store_regime where month = date '2027-01-01';

update public.grafik_vtr_seasons
   set months = months || '{"1": "З2", "2": "З2"}'::jsonb
 where id = '05d8be30-d7b7-4c1b-80f2-f71b6689525a';

commit;
