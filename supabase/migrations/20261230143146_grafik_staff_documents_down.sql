-- grafik-dokumenti-personal-schema-down.sql — rollback на grafik-dokumenti-personal-schema.sql (30.12.2026).
-- ПЪРВО — връщане на grafik.js и grafik-api. ВНИМАНИЕ: губи се кой файл към кой човек е. Самите файлове остават в bucket-а
-- grafik-docs, папка <stores.id>/staff/ — махат се отделно през хранилището. След въвеждане — само с решение на Тенчо.
drop table if exists public.grafik_staff_documents;
