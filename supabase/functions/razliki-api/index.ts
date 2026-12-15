// supabase/functions/razliki-api/index.ts
// Разлики, етап Р1 (сесия razliki-r1, 14.12.2026) — записите по D1, D2, D3,
// D18–D21 (stock-differences.js) минават само оттук. Логиката е в handler.ts
// (правилата — rules.js), достъпът до базата — в repo.ts (service ключа).
import { handleRazliki } from "./handler.ts";
import { makeRepo } from "./repo.ts";

Deno.serve((req) => handleRazliki(req, makeRepo));
