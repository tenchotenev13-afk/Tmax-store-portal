-- kasa-day-return-schema.sql — Каса, етап 3а-3 (09.12.2026, сесия kasa-etap3a3).
-- Проектът: claude/kasa-api-dizajn.md т.8 (W20 → day_return, т.8.2, решение 4).
-- Rollback: kasa-day-return-schema-down.sql.
--
-- kasa_day_return(p jsonb) — „↩ Върни за корекция“ на един ден на един обект
-- (returnKasaForRevision в kasa-docs.js) в ЕДНА транзакция: всички ПОС
-- отчети, Главна каса и Равнение — или всичко, или нищо. Досега браузърът
-- пращаше отделни PATCH-ове с публичния ключ и при провал на един документите
-- оставаха в разнобой.
-- Вика я само kasa-api (service_role) СЛЕД проверката на ролята (admin /
-- accounting), обхвата и причината. SECURITY INVOKER, EXECUTE само за
-- service_role — по образеца на kasa_storno_save (3б-1а).
-- САМО функция: без нова колона / таблица / статус → без ред за Живко.
--
-- p = { store_name, date: 'ГГГГ-ММ-ДД', reason, actor, at: timestamptz }
-- Правилата — 1:1 от returnKasaForRevision:
--   kasa_reports — ВСИЧКИ отчети за обекта и датата (без значение статуса):
--     status=returned, return_reason, returned_by, returned_at,
--     ready_at = ready_by = null;
--   kasa_glavna  — status=returned, return_reason, returned_by, returned_at,
--     confirmed_at = confirmed_by = null;
--   kasa_zoborot — status=returned, return_reason, returned_by, returned_at,
--     confirmed_by = null (колона confirmed_at НЯМА).
-- Липсваща Главна каса / Равнение не е грешка (0 реда — както PATCH днес).
-- Грешки: P0002 „няма отчети“ (0 ПОС отчета за обекта и датата),
-- 22023 при непълни данни — kasa-api ги проверява преди това.
-- Връща {reports, glavna, zoborot} — броя върнати редове.

create function public.kasa_day_return(p jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_store  text        := p->>'store_name';
  v_date   date        := (p->>'date')::date;
  v_reason text        := p->>'reason';
  v_actor  text        := p->>'actor';
  v_at     timestamptz := (p->>'at')::timestamptz;
  n_rep int; n_gl int; n_zo int;
begin
  if v_store is null or v_date is null or coalesce(btrim(v_reason), '') = ''
     or coalesce(btrim(v_actor), '') = '' or v_at is null then
    raise exception 'kasa_day_return: непълни данни' using errcode = '22023';
  end if;

  update kasa_reports set
    status = 'returned', return_reason = v_reason, returned_by = v_actor, returned_at = v_at,
    ready_at = null, ready_by = null
  where store_name = v_store and date = v_date;
  get diagnostics n_rep = row_count;
  if n_rep = 0 then
    raise exception 'kasa_day_return: няма отчети' using errcode = 'P0002';
  end if;

  update kasa_glavna set
    status = 'returned', return_reason = v_reason, returned_by = v_actor, returned_at = v_at,
    confirmed_at = null, confirmed_by = null
  where store_name = v_store and date = v_date;
  get diagnostics n_gl = row_count;

  update kasa_zoborot set
    status = 'returned', return_reason = v_reason, returned_by = v_actor, returned_at = v_at,
    confirmed_by = null
  where store_name = v_store and date = v_date;
  get diagnostics n_zo = row_count;

  return jsonb_build_object('reports', n_rep, 'glavna', n_gl, 'zoborot', n_zo);
end $$;
revoke all on function public.kasa_day_return(jsonb) from public, anon, authenticated;
grant execute on function public.kasa_day_return(jsonb) to service_role;
