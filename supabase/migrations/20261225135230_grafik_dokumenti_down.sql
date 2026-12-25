-- Rollback на 20261225135230_grafik_dokumenti.sql — ПЪРВО връщане на grafik.js и grafik-api. Bucket-ът се маха САМО ако е празен.
drop table if exists public.grafik_documents;
set local storage.allow_delete_query = 'true';
delete from storage.buckets b where b.id = 'grafik-docs'
  and not exists (select 1 from storage.objects o where o.bucket_id = 'grafik-docs');
