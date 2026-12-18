-- razliki-zatvori-troyan-data.sql — еднократно затваряне на бланката на Троян
-- e78b28fd-86d3-48b6-b9be-4723cac8d121 (ВД 180532523, междускладова от
-- Логистичен склад Търговище; 18.12.2026, сесия razliki-r3b, решение на Тенчо 18.12).
--
-- Повод (находка от живото, audit_log): 16.12 14:13Z двата реда → 'received'
-- през razliki_line_receive (report_closed = false — третият ред, 93336, беше
-- отворен); 14:15Z Склад Троян изтрива третия ред (line_delete_own) → останаха
-- само 'received', а бланката — reviewed = false, без бутон за склада и обекта.
-- Триенето на ред не проверяваше затварянето; за напред го поправя
-- razliki-r3b2-schema.sql (razliki_line_delete / razliki_line_delete_own).
--
-- Какво прави: reviewed = true САМО за e78b28fd… и САМО ако условието още важи:
-- reviewed = false, има поне един ред и няма ред със status, различен от
-- 'received'. Иначе — 0 реда и без одит. email_pending НЕ се пипа (бланката е
-- interstore — имейл до доставчик няма). По един ред в audit_log: event
-- 'diff_report_close', details.via 'data_fix_18_12' — само ако е затворена
-- (CTE с returning).
-- Странично: тригерът stock_diff_sync_reports_upd пресмята отметките в
-- Бюлетина за Троян (както при rpc-то).
-- Схема няма → огледалото (Живко): нищо.
--
-- ═══ ПРОВЕРКА ПРЕДИ (SELECT, 18.12.2026) ═══
-- Всички бланки с reviewed is not true и само 'received' редове — само тази:
--   e78b28fd-86d3-48b6-b9be-4723cac8d121  Троян  interstore  ВД 180532523  15.12  2/2 received  email_pending false
-- Редовете: 3b3bce43… (93333) received, 320d8dea… (93339) received.
--
-- Rollback: razliki-zatvori-troyan-data-down.sql (reviewed = false — предишната
-- стойност; одитът по via се трие).

with cand as (
  select d.id
    from public.differences_reports d
   where d.id = 'e78b28fd-86d3-48b6-b9be-4723cac8d121'
     and d.reviewed = false
     and exists (select 1 from public.stock_differences s where s.report_id = d.id)
     and not exists (select 1 from public.stock_differences s
                      where s.report_id = d.id and s.status is distinct from 'received')
     for update
),
upd as (
  update public.differences_reports d set reviewed = true
    from cand
   where d.id = cand.id
  returning d.id, d.store_name, d.direction, d.email_pending
)
insert into public.audit_log (event, user_email, user_role, store_name, success, details)
select 'diff_report_close', null, null, upd.store_name, true,
       jsonb_build_object(
         'via', 'data_fix_18_12',
         'report_id', upd.id,
         'direction', upd.direction,
         'email_pending', upd.email_pending,
         'reason', 'всички редове received след триене на последния отворен ред (line_delete_own без затваряне)',
         'decision', 'Тенчо 18.12.2026')
  from upd;
