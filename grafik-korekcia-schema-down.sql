-- grafik-korekcia-schema-down.sql — rollback на grafik-korekcia-schema.sql.
-- ПЪРВО grafik-api се връща на версия, която не чете correction / correction_state (иначе repo.ts пада с 42703).
-- Започнатите корекции се отказват: буквите се връщат от correction.base; официалният (снимката) не е пипан от тях.
-- Одобрените корекции остават — те вече са в снимката.

begin;

delete from public.grafik_rows r using public.grafik_months m
 where r.month_id = m.id and m.correction_state is not null and not (m.correction->'base' ? r.staff_id::text);

update public.grafik_rows r set
  letters = array(select jsonb_array_elements_text(b.value->'letters')),
  locked = coalesce(b.value->'locked', '{}'::jsonb),
  updated_at = now()
from public.grafik_months m, jsonb_each(m.correction->'base') b
where m.correction_state is not null and r.month_id = m.id and r.staff_id::text = b.key;

drop function if exists public.grafik_correction_finish(jsonb);

alter table public.grafik_months
  drop constraint grafik_months_correction_check,
  drop constraint grafik_months_correction_state_check,
  drop column correction,
  drop column correction_state;

commit;
