-- grafik-notify-extra-schema-down.sql — rollback на grafik-notify-extra-schema.sql.
-- grafik-api понася липсата на таблицата при четене (okOrMissing → без допълнителни получатели), така че
-- функцията не се връща първо; записът от картата в Администрация дава грешка.
-- Губи се: списъкът на получателите (кой какво е добавил остава в grafik_audit).

begin;
drop table if exists public.grafik_notify_extra;
commit;
