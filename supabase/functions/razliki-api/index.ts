// supabase/functions/razliki-api/index.ts
// Разлики, етап Р1 (сесия razliki-r1, 14.12.2026) — записите по D1, D2, D3,
// D18–D21 (stock-differences.js) минават само оттук; етап Р2 (razliki-r2,
// 16.12.2026) — и D4–D11, D23, D24 на обекта. Логиката е в handler.ts
// (правилата — rules.js), достъпът до базата — в repo.ts (service ключа).
import { handleRazliki } from "./handler.ts";
import { makeRepo } from "./repo.ts";

Deno.serve((req) => handleRazliki(req, makeRepo));
