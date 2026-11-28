// supabase/functions/revaluation-action/token.ts
// Подписана връзка за одобрение / връщане на бланка за преоценка от писмото
// (28.11.2026, етап 2). Токенът = base64url(JSON [sid, имейл, submitted_at, exp])
// + "." + base64url(HMAC-SHA256(тайна, същия JSON)). Тайната е REVAL_ACTION_SECRET.
// submitted_at се нормализира до ISO с милисекунди, за да не зависи от формата,
// в който PostgREST го връща (+00:00 срещу Z). Сравнение на подписа — в
// постоянно време. Срокът (exp) е в секунди от епохата.

export const TOKEN_TTL_SECONDS = 7 * 24 * 3600;

export type TokenClaims = { sid: string; email: string; sat: string; exp: number };
export type VerifyResult = { ok: true; claims: TokenClaims } | { ok: false; reason: "bad_token" | "expired" };

const enc = new TextEncoder();

export function normTs(ts: unknown): string | null {
  if (ts == null || ts === "") return null;
  const ms = Date.parse(String(ts));
  return isFinite(ms) ? new Date(ms).toISOString() : null;
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try {
    const p = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
    const bin = atob(p);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch (_) { return null; }
}

async function hmac(secret: string, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data as BufferSource));
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

function assertSecret(secret: string) {
  if (!secret || secret.length < 32) throw new Error("REVAL_ACTION_SECRET липсва или е под 32 знака");
}

export async function signToken(secret: string, c: { sid: string; email: string; sat: string }, nowSec: number): Promise<string> {
  assertSecret(secret);
  const sat = normTs(c.sat);
  if (!c.sid || !c.email || !sat) throw new Error("signToken: непълни данни");
  const body = enc.encode(JSON.stringify([c.sid, c.email.trim().toLowerCase(), sat, nowSec + TOKEN_TTL_SECONDS]));
  return b64url(body) + "." + b64url(await hmac(secret, body));
}

export async function verifyToken(secret: string, token: unknown, nowSec: number): Promise<VerifyResult> {
  assertSecret(secret);
  if (typeof token !== "string" || token.length > 2000) return { ok: false, reason: "bad_token" };
  const parts = token.split(".");
  if (parts.length !== 2) return { ok: false, reason: "bad_token" };
  const body = unb64url(parts[0]), sig = unb64url(parts[1]);
  if (!body || !sig) return { ok: false, reason: "bad_token" };
  if (!sameBytes(sig, await hmac(secret, body))) return { ok: false, reason: "bad_token" };
  let a: unknown;
  try { a = JSON.parse(new TextDecoder().decode(body)); } catch (_) { return { ok: false, reason: "bad_token" }; }
  if (!Array.isArray(a) || a.length !== 4) return { ok: false, reason: "bad_token" };
  const [sid, email, sat, exp] = a;
  if (typeof sid !== "string" || typeof email !== "string" || typeof sat !== "string" || typeof exp !== "number") return { ok: false, reason: "bad_token" };
  if (nowSec > exp) return { ok: false, reason: "expired" };
  return { ok: true, claims: { sid, email, sat, exp } };
}
