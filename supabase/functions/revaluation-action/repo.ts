// supabase/functions/revaluation-action/repo.ts
// Repo върху supabase-js със service ключа + пращането през resend-email
// (същият път като bulletin-notify: сървър → resend-email с service ключа;
// type 'email' — SMTP, type 'push' — OneSignal по таг display_name).
// Отделно от index.ts, за да се тества handler.ts без мрежа (handler.test.ts).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import type { Repo } from "./handler.ts";
import { RV_SENT_EVENT } from "./handler.ts";

// Само безопасни колони — никога password_hash / history_pin_hash.
const USER_COLS = "email,display_name,role,store_name,is_regional,assigned_stores,notify_groups,active";
const SUB_COLS = "id,campaign_id,store_name,status,no_items,default_pct,store_note,submitted_at,submitted_by,approved_at,approved_by,returned_at,returned_by,reopened_at,processed_at,processed_by";
const ITEM_COLS = "sap_code,product_name,unit,qty,std_price,discount_pct,proposed_price,store_comment,photos,sort_order";

// deno-lint-ignore no-explicit-any
type R = { data: any; error: { message: string } | null };
function ok<T = unknown>(r: R): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export function makeRepo(): Repo {
  const url = Deno.env.get("SUPABASE_URL")!, key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return makeRepoWith(createClient(url, key), url, key, fetch);
}
// Клиентът и fetch се подават отвън — repo.test.ts проверява филтрите на заявките.
// deno-lint-ignore no-explicit-any
export function makeRepoWith(db: any, url: string, key: string, doFetch: typeof fetch): Repo {
  const sendFn = url + "/functions/v1/resend-email";
  const post = async (payload: Record<string, unknown>) => {
    try {
      const res = await doFetch(sendFn, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key }, body: JSON.stringify(payload) });
      if (!res.ok) console.error("resend-email HTTP " + res.status + ": " + (await res.text().catch(() => "")));
      return res.ok;
    } catch (e) { console.error("resend-email fetch: " + ((e as Error).message || e)); return false; }
  };
  return {
    async getSub(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
      return ok(await db.from("revaluation_submissions").select(SUB_COLS).eq("id", id).maybeSingle());
    },
    async getItems(subId) {
      return ok(await db.from("revaluation_items").select(ITEM_COLS).eq("submission_id", subId)
        .order("sort_order", { ascending: true }).order("created_at", { ascending: true }).limit(1000));
    },
    async getCampaign(id) {
      return ok(await db.from("revaluation_campaigns").select("id,title,status,starts_on,ends_on,default_pct").eq("id", id).maybeSingle());
    },
    async activeUsers() {
      return ok(await db.from("users").select(USER_COLS).eq("active", true).limit(2000));
    },
    async setting(k) {
      const row = ok<{ value: unknown } | null>(await db.from("app_settings").select("value").eq("key", k).maybeSingle());
      return row ? row.value : null;
    },
    async updateSubmitted(id, sat, patch) {
      const rows = ok<unknown[]>(await db.from("revaluation_submissions").update(patch)
        .eq("id", id).eq("status", "submitted").eq("submitted_at", sat).select("id"));
      return rows.length;
    },
    async audit(e) {
      const row = ok<{ id: number }>(await db.from("audit_log").insert(e).select("id").single());
      return Number(row.id);
    },
    async firstSentMarker(sid, sat) {
      const rows = ok<{ id: number }[]>(await db.from("audit_log").select("id").eq("event", RV_SENT_EVENT)
        .eq("details->>submission_id", sid).eq("details->>submitted_at", sat).order("id", { ascending: true }).limit(1));
      return rows.length ? Number(rows[0].id) : null;
    },
    async sentMarker(sid, sat) {
      const rows = ok<{ details: Record<string, unknown> }[]>(await db.from("audit_log").select("details").eq("event", RV_SENT_EVENT)
        .eq("details->>submission_id", sid).eq("details->>submitted_at", sat).order("id", { ascending: true }).limit(1));
      return rows.length ? rows[0].details : null;
    },
    sendEmail(to, subject, html) { return post({ type: "email", to, subject, html }); },
    sendPush(names, title, message) {
      const filters: unknown[] = [];
      names.forEach((n, i) => {
        if (i > 0) filters.push({ operator: "OR" });
        filters.push({ field: "tag", key: "display_name", relation: "=", value: n });
      });
      return post({ type: "push", title, message, filters });
    },
  };
}
