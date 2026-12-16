Отворено: 16.12 · Кой чака: Code · Сесия: audit-o4

- **Индекси на външните ключове на `grafik_*` (одит О4, втора част).** О4 (`audit-o4-fk-indexes-schema.sql`, миграция 20261216091129) покри 20 ключа извън графика; тези 14 нарочно не са пипани, защото на 16.12 текат промени по графика (4cf8896, dbed5b1). За сесията по графика, когато приключи текущата работа. Advisor `unindexed_foreign_keys` след О4 = 14, само тези:
  - grafik_changes.grafik_changes_staff_id_fkey
  - grafik_company_terms.grafik_company_terms_company_id_fkey
  - grafik_company_terms.grafik_company_terms_vtr_id_fkey
  - grafik_daily_marks.grafik_daily_marks_change_id_fkey
  - grafik_daily_marks.grafik_daily_marks_staff_id_fkey
  - grafik_positions.grafik_positions_daily_group_id_fkey
  - grafik_rows.grafik_rows_staff_id_fkey
  - grafik_sector_merge.grafik_sector_merge_new_sector_id_fkey
  - grafik_sector_merge.grafik_sector_merge_old_sector_id_fkey
  - grafik_sectors.grafik_sectors_merged_into_fkey
  - grafik_staff.grafik_staff_prev_staff_id_fkey
  - grafik_staff.grafik_staff_sector_id_fkey
  - grafik_store_company.grafik_store_company_company_id_fkey
  - grafik_vtr_seasons.grafik_vtr_seasons_vtr_id_fkey
- Същият ред като в О4: колоните от `pg_constraint.conkey` (не по името), проверка за вече покриващ индекс, `create index if not exists`, rollback с `drop index if exists`. Индекси не отиват в опашката на Живко.
