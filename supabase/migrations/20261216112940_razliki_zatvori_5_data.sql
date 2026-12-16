-- razliki-zatvori-5-data.sql — еднократно затваряне на 5 междускладови бланки
-- (16.12.2026, сесия razliki-zatvori-5-blanki, решение на Тенчо 16.12.2026).
--
-- Повод: писмо на Миглена Павлова 16.12 „не може да се приключи“ (Дупница).
-- Петте бланки са с reviewed = false, а ВСИЧКИТЕ им редове са status =
-- 'received': последните два реда са потвърдени от склада (Логистика 2) през
-- секунди със стария браузърен D7 — PATCH на реда, после отделно решение за
-- бланката, без заключване; двата паралелни клика не виждат взаимно реда си и
-- никой не затваря бланката. Бутон за затваряне няма — висят в „Бланки за
-- преглед“. За напред го поправя Р2 (16.12.2026): rpc razliki_line_receive
-- заключва бланката (FOR UPDATE) преди реда.
--
-- Какво прави: точно това, което razliki_line_receive прави при последния ред
-- (sdReviewedPatch, razliki-r2-schema.sql):
--   reviewed = true;
--   email_pending = true само извън 'interstore' / 'wrong_receipt' и при
--   email_sent_at is null, иначе — без промяна.
-- И петте са 'interstore' → email_pending остава false (имейл не тръгва).
-- САМО по тези 5 id и САМО ако условието още важи: reviewed = false, има поне
-- един ред и няма ред със status, различен от 'received'. Затворена
-- междувременно бланка или нов неполучен ред → не се пипа и няма одит.
-- По един ред в audit_log: event 'diff_report_close', details.via
-- 'data_fix_16_12' — само за реално затворените (CTE с returning).
--
-- Странично (както и при rpc-то): тригерът stock_diff_sync_reports_upd на
-- differences_reports при промяна на reviewed вика
-- stock_diff_sync_completions(<обект>) за Карлово, Дупница, Силистра,
-- Севлиево — отметките в Бюлетина се пресмятат наново.
--
-- Схема няма → огледалото (Живко): нищо.
--
-- ═══ ПРОВЕРКА ПРЕДИ (SELECT, 16.12.2026) ═══
-- Всички бланки с reviewed is not true и само 'received' редове — точно тези 5,
-- други няма:
--   id                                     обект      дата   direction   редове  email_pending  email_sent_at
--   8b7df0c6-3c85-4829-a9eb-d68312225d92   Карлово    10.11  interstore  2/2     false          null
--   6a4d129e-ca34-4d48-b7fb-79670830d810   Дупница    26.11  interstore  2/2     false          null
--   c511e601-106e-4fa7-90b5-88e2781382d4   Карлово    28.11  interstore  2/2     false          null
--   07265615-480c-4d78-af93-a24ca568499f   Силистра   04.12  interstore  3/3     false          null
--   650b4eab-386f-4e2f-964f-204b2957dc69   Севлиево   09.12  interstore  2/2     false          null
--
-- select d.id, d.store_name, d.direction, d.reviewed, d.email_pending, d.email_sent_at,
--        count(s.*) n, count(*) filter (where s.status = 'received') n_rec
--   from differences_reports d left join stock_differences s on s.report_id = d.id
--  where d.reviewed is not true
--  group by d.id
-- having count(s.*) > 0 and count(s.*) = count(*) filter (where s.status = 'received');
--
-- ═══ ROLLBACK (предишните стойности: reviewed = false, email_pending = false и при петте) ═══
-- update differences_reports set reviewed = false, email_pending = false
--  where id in ('8b7df0c6-3c85-4829-a9eb-d68312225d92','6a4d129e-ca34-4d48-b7fb-79670830d810',
--               'c511e601-106e-4fa7-90b5-88e2781382d4','07265615-480c-4d78-af93-a24ca568499f',
--               '650b4eab-386f-4e2f-964f-204b2957dc69');
-- delete from audit_log where event = 'diff_report_close' and details->>'via' = 'data_fix_16_12';
-- (Rollback-ът пак минава през тригера → отметките в Бюлетина се пресмятат.)

with cand as (
  select d.id, d.email_pending as email_pending_before
    from public.differences_reports d
   where d.id in ('8b7df0c6-3c85-4829-a9eb-d68312225d92',
                  '6a4d129e-ca34-4d48-b7fb-79670830d810',
                  'c511e601-106e-4fa7-90b5-88e2781382d4',
                  '07265615-480c-4d78-af93-a24ca568499f',
                  '650b4eab-386f-4e2f-964f-204b2957dc69')
     and d.reviewed = false
     and exists (select 1 from public.stock_differences s where s.report_id = d.id)
     and not exists (select 1 from public.stock_differences s
                      where s.report_id = d.id and s.status is distinct from 'received')
     for update
),
upd as (
  update public.differences_reports d set
    reviewed = true,
    email_pending = case when d.direction is distinct from 'interstore'
                          and d.direction is distinct from 'wrong_receipt'
                          and d.email_sent_at is null
                         then true else d.email_pending end
    from cand
   where d.id = cand.id
  returning d.id, d.store_name, d.direction, d.email_pending, cand.email_pending_before
)
insert into public.audit_log (event, user_email, user_role, store_name, success, details)
select 'diff_report_close', null, null, upd.store_name, true,
       jsonb_build_object(
         'via', 'data_fix_16_12',
         'report_id', upd.id,
         'direction', upd.direction,
         'email_pending_before', upd.email_pending_before,
         'email_pending', upd.email_pending,
         'reason', 'всички редове received, бланката незатворена (стар D7 без заключване)',
         'decision', 'Тенчо 16.12.2026')
  from upd;
