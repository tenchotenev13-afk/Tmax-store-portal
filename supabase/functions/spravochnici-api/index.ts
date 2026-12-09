// supabase/functions/spravochnici-api/index.ts
// Справочниците (етап С1, 09.12.2026) — единственият път за запис в
// order_restrictions, bulletin_promotions и петте warranty_* таблици.
// Логиката е в handler.ts, достъпът до базата — в repo.ts (supabase-js със service ключа).
import { handleSpravochnici } from "./handler.ts";
import { makeRepo } from "./repo.ts";

Deno.serve((req) => handleSpravochnici(req, makeRepo));
