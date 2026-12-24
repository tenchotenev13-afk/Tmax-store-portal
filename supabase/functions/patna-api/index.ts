// supabase/functions/patna-api/index.ts
// „Пътна книжка“ — единственият път до таблиците patna_*. Логиката е в
// handler.ts, достъпът до базата — в repo.ts (supabase-js със service ключа).
import { handlePatna } from "./handler.ts";
import { makeRepo } from "./repo.ts";

Deno.serve((req) => handlePatna(req, makeRepo));
