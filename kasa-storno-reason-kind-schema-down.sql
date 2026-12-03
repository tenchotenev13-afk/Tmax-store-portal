-- kasa-storno-reason-kind-schema-down.sql — rollback на kasa-storno-reason-kind-schema.sql (етап 3б-1а).
-- ПРЕДИ него: kasa-api върнат на версия без storno_save (иначе вика липсваща функция)
-- и kasa.js — на записа през REST + storno_items_save.
-- Губят се стойностите в четирите колони (до 3б-1б нищо не ги пише — тогава са празни).

begin;
drop function public.kasa_storno_save(jsonb);
alter table public.kasa_storno drop constraint kasa_storno_client_order_id_fkey;
alter table public.kasa_storno drop constraint kasa_storno_reason_kind_check;
alter table public.kasa_storno
  drop column complaint_no,
  drop column client_order_num,
  drop column client_order_id,
  drop column reason_kind;
commit;
