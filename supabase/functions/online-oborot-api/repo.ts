// supabase/functions/online-oborot-api/repo.ts
// Repo на online-oborot-api върху supabase-js със service ключа. Отделно от
// index.ts, за да се тества handler.ts без мрежа и без Deno.serve при импорт.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import type { Repo, Row, User, WriteResult } from "./handler.ts";

// Само безопасни колони — никога password_hash / history_pin_hash.
const USER_COLS = "id,email,display_name,role,active,notify_groups";
// Единствената таблица, до която функцията стига (освен users за правото).
export const TABLE = "online_turnover";
const COLS = "id,date,currency,turnover,invoices,ki_returns_cod,refused_cod,unconfirmed,complaints,note,created_by,created_at,updated_by,updated_at";

// deno-lint-ignore no-explicit-any
function ok<T = unknown>(r: { data: any; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}
// deno-lint-ignore no-explicit-any
function writeResult(r: { data: any; error: { message: string; code?: string } | null }): WriteResult {
  if (r.error) {
    if (r.error.code === "23505") return "conflict";
    if (r.error.code === "23514") return "check";
    throw new Error(r.error.message);
  }
  return Array.isArray(r.data) ? (r.data[0] || null) : (r.data || null);
}

export function makeRepo(): Repo {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return {
    async getUser(id) {
      return ok<User | null>(await db.from("users").select(USER_COLS).eq("id", id).maybeSingle());
    },
    async list(from, to, cap) {
      // cap+1 реда (≤ 1000 — PostgREST реже там) — handler-ът решава 413.
      return ok<Row[]>(await db.from(TABLE).select(COLS).gte("date", from).lte("date", to)
        .order("date", { ascending: false }).range(0, cap));
    },
    async getById(id) {
      return ok<Row | null>(await db.from(TABLE).select(COLS).eq("id", id).maybeSingle());
    },
    async insert(row) {
      return writeResult(await db.from(TABLE).insert(row).select(COLS));
    },
    async update(id, patch) {
      return writeResult(await db.from(TABLE).update(patch).eq("id", id).select(COLS));
    },
  };
}
