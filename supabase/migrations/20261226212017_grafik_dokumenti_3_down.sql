-- Rollback на 20261226212017_grafik_dokumenti_3.sql — ПЪРВО връщане на grafik.js и grafik-api. Губи се кой документ е обработен;
-- документите, файловете и статусите от етап 2 остават.
alter table public.grafik_documents
  drop column if exists processed_by, drop column if exists processed_at;
