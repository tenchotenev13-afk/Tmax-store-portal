// supabase/functions/_shared/caller.ts
// Кой вика функцията. Публичният ключ сам по себе си не е право — той стои в
// кода на портала. Признават се:
//   service — Authorization носи service ключа (другите едж функции);
//   cron    — заглавка x-cron-key = секрета CRON_KEY (pg_cron);
//   session — валиден пропуск от auth-login в body.session (човек в портала).
// Всичко друго е none. Без четене от базата: писмата по разписание не зависят
// от още една заявка.
import { type SessionPayload, verifySession } from "./session.ts";

export type Caller =
  | { kind: "service" }
  | { kind: "cron" }
  | { kind: "session"; session: SessionPayload }
  | { kind: "none"; why: "без пропуск" | "изтекъл пропуск" | "подправен пропуск" };

// Празен или липсващ секрет никога не съвпада.
function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// `now` (секунди) е само за тестовете.
export async function identifyCaller(req: Request, body: unknown, now?: number): Promise<Caller> {
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (sameSecret(bearer, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "")) return { kind: "service" };
  if (sameSecret(req.headers.get("x-cron-key") || "", Deno.env.get("CRON_KEY") || "")) return { kind: "cron" };
  const token = body && typeof body === "object" ? (body as { session?: unknown }).session : undefined;
  const session = await verifySession(token, now);
  if (session) return { kind: "session", session };
  if (typeof token !== "string" || !token) return { kind: "none", why: "без пропуск" };
  // Часовник 0: подписът е верен → спрял го е само срокът.
  return { kind: "none", why: (await verifySession(token, 0)) ? "изтекъл пропуск" : "подправен пропуск" };
}

// Тялото на отказа (401). reason session_expired → порталът отваря „Сесията
// изтече“ и повтаря заявката. message и в data — email.js / push.js четат и двете.
export const DENIED = {
  ok: false, reason: "session_expired", error: "Сесията е изтекла. Влез отново.",
  message: "Сесията е изтекла. Влез отново.", data: { message: "Сесията е изтекла. Влез отново." },
};

// Режим на наблюдение: секретът CALLER_CHECK = observe → непознат повикващ се
// записва в лога, но минава. Липсва ли секретът — отказва се.
// В лога не влизат адреси, теми и пропуски.
export function callerAllowed(fn: string, caller: Caller): boolean {
  if (caller.kind !== "none") return true;
  const observe = Deno.env.get("CALLER_CHECK") === "observe";
  console.warn("caller-check " + fn + ": " + caller.why + " — " + (observe ? "пуснато (observe)" : "отказано"));
  return observe;
}
