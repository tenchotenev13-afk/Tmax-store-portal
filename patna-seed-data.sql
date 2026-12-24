-- patna-seed-data.sql — начални данни на „Пътна книжка“ (24.12.2026, сесия patna-etap1).
-- СЛЕД patna-schema.sql и проверката ѝ; отделно „давай“ от Тенчо.
-- Пуснат на 24.12.2026 (execute_sql, една транзакция): 8 коли, 2 имейла. Не се пуска втори път.
-- Rollback: patna-seed-data-down.sql.
-- Седемте имейла ги има в users (сверено 24.12.2026); ten.tenev@temax.bg е Тенчо.
-- Номерата — на латиница, както в Автопарк. Заместителят е на кирилица нарочно.
-- 'ВРЕМЕННА-2026-08' — кола с неизвестен номер, карана 14.08–08.09.2026.
-- B0112TA — временна кола, марката не е дадена.
insert into public.patna_vehicles (plate, make, user_email, active) values
  ('CB6257CP',         'Дачия Дъстър',  'ten.tenev@temax.bg',    true),
  ('CB0773MX',         'Дачия Доккер',  'ten.tenev@temax.bg',    false),
  ('ВРЕМЕННА-2026-08', null,            'ten.tenev@temax.bg',    false),
  ('CB1623CH',         'Дачия Сандеро', 'v.filev@temax.bg',      true),
  ('CB8637BT',         'Дачия Логан',   'n.koleva@temax.bg',     true),
  ('CB6248CP',         'Дачия Дъстър',  's.stefanova@temax.bg',  true),
  ('B0112TA',          null,            't.ivanova@temax.bg',    true),
  ('B5458HH',          'Дачия Дъстър',  't.taleva@temax.bg',     true);

insert into public.patna_viewers (email) values
  ('l.vasileva@temax.bg'),
  ('ten.tenev@temax.bg');
