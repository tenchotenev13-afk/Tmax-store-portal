// supabase/functions/revaluation-action/index.ts
// Преоценка — одобрение / връщане от писмото без вход (28.11.2026, етап 2).
// Логиката е в handler.ts, токенът — в token.ts, базата и пращането — в repo.ts.
// Тайни: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, REVAL_ACTION_SECRET (≥32 знака).
import { handleRevaluation } from "./handler.ts";
import { makeRepo } from "./repo.ts";

Deno.serve((req) => handleRevaluation(req, makeRepo, () => ({ secret: Deno.env.get("REVAL_ACTION_SECRET") || "", nowMs: Date.now() })));
