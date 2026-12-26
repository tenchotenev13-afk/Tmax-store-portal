-- Rollback на 20261225215513_grafik_dokumenti_2.sql — ПЪРВО връщане на grafik.js и grafik-api. Губят се статусите и причините;
-- документите, файловете и поправките в официалния остават.
alter table public.grafik_documents
  drop constraint if exists grafik_documents_reject_reason,
  drop column if exists apply_state, drop column if exists applied_days, drop column if exists reviewed_by,
  drop column if exists reviewed_at, drop column if exists reject_reason, drop column if exists mismatch_note;
