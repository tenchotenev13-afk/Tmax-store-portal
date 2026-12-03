-- kasa-storno-reason-kind-schema.sql — Каса, етап 3б-1а (03.12.2026, сесия kasa-etap3b1).
-- Проектът: claude/kasa-api-dizajn.md т.8 + решенията на Тенчо Р1–Р5 (03.12.2026).
-- Rollback: kasa-storno-reason-kind-schema-down.sql.
--
-- 1) Четири нови колони в kasa_storno — САМО добавяне, NULL, без default.
--    Старите редове (8 587 към 02.12.2026) не се пипат. В 3б-1а нищо не ги
--    пише (kasa-api не ги приема); екранът и показването им са в 3б-1б.
--      reason_kind      — вид на причината (Р1): грешна покупка / замяна /
--                         клиентска поръчка / рекламация / капаро / друго
--      client_order_id  — връзка към client_orders (Р2: избор от портала);
--                         null, когато заявката не е в портала
--      client_order_num — № за показване: in_num на избраната заявка или
--                         ръчният номер („заявката не е в портала“)
--      complaint_no     — № на рекламацията (протоколът на обекта; свободен
--                         текст — в базата няма таблица с тези номера)
--    Огледалото: mirror_reader има SELECT върху цялата таблица — колоните
--    идват сами; ред в zhivko-opashka.md.
--
-- 2) kasa_storno_save(p jsonb) — бележката + артикулите в ЕДНА транзакция
--    (досега: PATCH/POST от браузъра + storno_items_save в две стъпки).
--    Вика я само kasa-api (service_role) СЛЕД проверката на обхвата.
--    SECURITY INVOKER, EXECUTE само за service_role — по образеца на
--    grafik_daily_save. При редакция store_name, created_by, created_at и
--    status НЕ се пипат: обектът на реда остава този в базата (поправката
--    от claude/open/02-12-storno-store-name.md).
--
-- p = { mode: 'insert' | 'update', id: uuid, store_name, actor,
--       fields: { storno_date, original_receipt_date, articles, article_name,
--                 returned_sum, reason, replacement_articles,
--                 replacement_article_name, new_sum
--                 [, reason_kind, client_order_id, client_order_num, complaint_no] },
--       items: [{ kind, sap_code, article_name, line_no }] }
-- Новите четири полета се пишат САМО ако ключът е подаден (3б-1б) — иначе
-- при редакция остават каквито са. Артикулите се заменят изцяло.
-- Грешки: P0002 „няма бележка“ (редакция на ред, който го няма в този обект),
-- 23505 при повторен insert със същото id — kasa-api ги превежда в 404 / 409.

alter table public.kasa_storno
  add column reason_kind text,
  add column client_order_id uuid,
  add column client_order_num text,
  add column complaint_no text;

alter table public.kasa_storno
  add constraint kasa_storno_reason_kind_check
    check (reason_kind in ('wrong_buy', 'exchange', 'client_order', 'complaint', 'deposit', 'other')),
  add constraint kasa_storno_client_order_id_fkey
    foreign key (client_order_id) references public.client_orders(id) on delete set null;

create function public.kasa_storno_save(p jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_now timestamptz := now();
  f jsonb := coalesce(p->'fields', '{}'::jsonb);
begin
  if p->>'mode' = 'update' then
    update kasa_storno set
      storno_date              = (f->>'storno_date')::date,
      original_receipt_date    = nullif(f->>'original_receipt_date', '')::date,
      articles                 = f->>'articles',
      article_name             = f->>'article_name',
      returned_sum             = coalesce((f->>'returned_sum')::numeric, 0),
      reason                   = f->>'reason',
      replacement_articles     = f->>'replacement_articles',
      replacement_article_name = f->>'replacement_article_name',
      new_sum                  = coalesce((f->>'new_sum')::numeric, 0),
      reason_kind      = case when f ? 'reason_kind'      then f->>'reason_kind'              else kasa_storno.reason_kind end,
      client_order_id  = case when f ? 'client_order_id'  then (f->>'client_order_id')::uuid  else kasa_storno.client_order_id end,
      client_order_num = case when f ? 'client_order_num' then f->>'client_order_num'         else kasa_storno.client_order_num end,
      complaint_no     = case when f ? 'complaint_no'     then f->>'complaint_no'             else kasa_storno.complaint_no end,
      updated_by = p->>'actor',
      updated_at = v_now
    where id = v_id and store_name = p->>'store_name';
    if not found then raise exception 'kasa_storno_save: няма бележка' using errcode = 'P0002'; end if;
  elsif p->>'mode' = 'insert' then
    insert into kasa_storno (id, store_name, storno_date, original_receipt_date, articles, article_name,
                             returned_sum, reason, replacement_articles, replacement_article_name, new_sum,
                             reason_kind, client_order_id, client_order_num, complaint_no,
                             created_by, updated_by, updated_at)
    values (v_id, p->>'store_name', (f->>'storno_date')::date, nullif(f->>'original_receipt_date', '')::date,
            f->>'articles', f->>'article_name', coalesce((f->>'returned_sum')::numeric, 0), f->>'reason',
            f->>'replacement_articles', f->>'replacement_article_name', coalesce((f->>'new_sum')::numeric, 0),
            f->>'reason_kind', (f->>'client_order_id')::uuid, f->>'client_order_num', f->>'complaint_no',
            p->>'actor', p->>'actor', v_now);
  else
    raise exception 'kasa_storno_save: непознат mode' using errcode = 'P0001';
  end if;

  delete from kasa_storno_items where storno_id = v_id;
  insert into kasa_storno_items (storno_id, kind, sap_code, article_name, line_no)
  select v_id, i.kind, i.sap_code, i.article_name, i.line_no
  from jsonb_to_recordset(coalesce(p->'items', '[]'::jsonb))
       as i(kind text, sap_code text, article_name text, line_no int);

  return v_id;
end $$;
revoke all on function public.kasa_storno_save(jsonb) from public, anon, authenticated;
grant execute on function public.kasa_storno_save(jsonb) to service_role;
