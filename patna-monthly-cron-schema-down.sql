-- patna-monthly-cron-schema-down.sql — rollback на patna-monthly-cron-schema.sql.
select cron.unschedule(jobname) from cron.job where jobname in ('patna-report-10th', 'patna-remind-1-5');
