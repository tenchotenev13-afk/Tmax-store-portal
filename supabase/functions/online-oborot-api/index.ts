// supabase/functions/online-oborot-api/index.ts
// Оборотът на онлайн магазина — единственият път до online_turnover. Логиката
// е в handler.ts, достъпът до базата — в repo.ts (supabase-js със service ключа).
import { handleOnlineOborot } from "./handler.ts";
import { makeRepo } from "./repo.ts";

Deno.serve((req) => handleOnlineOborot(req, makeRepo));
