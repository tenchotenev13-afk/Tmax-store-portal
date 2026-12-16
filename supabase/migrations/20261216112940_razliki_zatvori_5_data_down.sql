-- Rollback на 20261216112940_razliki_zatvori_5_data (razliki-zatvori-5-data.sql).
-- Предишните стойности и при петте: reviewed = false, email_pending = false.
-- Тригерът stock_diff_sync_reports_upd пак пресмята отметките в Бюлетина.
update public.differences_reports set reviewed = false, email_pending = false
 where id in ('8b7df0c6-3c85-4829-a9eb-d68312225d92','6a4d129e-ca34-4d48-b7fb-79670830d810',
              'c511e601-106e-4fa7-90b5-88e2781382d4','07265615-480c-4d78-af93-a24ca568499f',
              '650b4eab-386f-4e2f-964f-204b2957dc69');
delete from public.audit_log where event = 'diff_report_close' and details->>'via' = 'data_fix_16_12';
