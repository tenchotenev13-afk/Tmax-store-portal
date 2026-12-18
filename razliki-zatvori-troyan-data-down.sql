-- razliki-zatvori-troyan-data-down.sql — rollback на razliki-zatvori-troyan-data.sql
-- (18.12.2026, сесия razliki-r3b): reviewed = false (предишната стойност) за
-- e78b28fd… и триене на одита по via. email_pending не е пипан — не се връща.
-- (Rollback-ът пак минава през тригера → отметките в Бюлетина се пресмятат.)
update public.differences_reports set reviewed = false
 where id = 'e78b28fd-86d3-48b6-b9be-4723cac8d121';
delete from public.audit_log where event = 'diff_report_close' and details->>'via' = 'data_fix_18_12';
