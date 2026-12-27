// supabase/functions/orders-api/index.ts
// Транспорт — четене на transport_orders през подписания пропуск (Д1, етап 1а, 27.12.2026).
// Логиката е в handler.ts, достъпът до базата — в repo.ts (supabase-js със service ключа).
import { handleOrders } from "./handler.ts";
import { makeRepo } from "./repo.ts";

Deno.serve((req) => handleOrders(req, () => makeRepo()));
