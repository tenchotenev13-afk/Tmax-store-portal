// supabase/functions/spravochnici-api/repo.ts
// Repo на spravochnici-api върху supabase-js със service ключа (С1; С2 — каталогът). Отделно от
// index.ts, за да се тества handler.ts без мрежа и без Deno.serve при импорт.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import type { AuditEntry, Repo, Row, User, WriteFail } from "./handler.ts";
import { T } from "./handler.ts";

// Само безопасни колони — никога password_hash / history_pin_hash.
const USER_COLS = "id,email,display_name,role,active";
// Единствените таблици, до които функцията пише (+ audit_log при триене и
// импорт; + product_catalog — само през catalog* методите долу, по sap_code).
export const WRITE_TABLES = [T.restr, T.promo, T.tpl, T.brand, T.subcat, T.entry, T.loc];
export const CATALOG = "product_catalog";
export const PRICES_RPC = "catalog_set_sale_prices";
// Колоните, по които се брои / филтрира — бял списък.
const FILTER_COLS: Record<string, string[]> = {
  [T.entry]: ["brand_id", "subcategory_id"],
  [T.loc]: ["brand_id"],
};

export function guardTable(table: string) {
  if (WRITE_TABLES.indexOf(table) < 0) throw new Error("spravochnici-api: непозволена таблица " + table);
}
export function guardFilter(table: string, col: string) {
  guardTable(table);
  if ((FILTER_COLS[table] || []).indexOf(col) < 0) throw new Error("spravochnici-api: непозволен филтър " + table + "." + col);
}
function guardId(id: unknown) {
  // Запис без конкретен id би бил „поправи всичко“ — не тръгва.
  if (id === null || id === undefined || id === "") throw new Error("spravochnici-api: запис без id");
}

// 57014 = statement timeout (service_role през authenticator — 8 s).
export function catFail(err: { message: string; code?: string }): "timeout" | WriteFail {
  if (err.code === "57014") return "timeout";
  return failOf(err);
}
function failOf(err: { message: string; code?: string }): WriteFail {
  if (err.code === "23505") return "conflict";
  if (err.code === "23503") return "fk";
  if (err.code === "23514" || err.code === "22P02" || err.code === "23502") return "check";
  throw new Error(err.message);
}

export function makeRepo(): Repo {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return {
    async getUser(id) {
      const r = await db.from("users").select(USER_COLS).eq("id", id).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return (r.data as User | null) || null;
    },
    async getById(table, id) {
      guardTable(table); guardId(id);
      const r = await db.from(table).select("*").eq("id", id).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return (r.data as Row | null) || null;
    },
    async listBy(table, col, val) {
      guardFilter(table, col);
      const r = await db.from(table).select("id,store_name").eq(col, val).limit(1000);
      if (r.error) throw new Error(r.error.message);
      return (r.data as Row[]) || [];
    },
    async count(table, col, val) {
      guardFilter(table, col);
      const r = await db.from(table).select("id", { count: "exact", head: true }).eq(col, val);
      if (r.error) throw new Error(r.error.message);
      return r.count || 0;
    },
    async insert(table, rows) {
      guardTable(table);
      // Една заявка → една транзакция в PostgREST: всички редове или нито един.
      const r = await db.from(table).insert(rows).select("*");
      if (r.error) return failOf(r.error);
      return (r.data as Row[]) || [];
    },
    async update(table, id, patch) {
      guardTable(table); guardId(id);
      const r = await db.from(table).update(patch, { count: "exact" }).eq("id", id);
      if (r.error) return failOf(r.error);
      return r.count || 0;
    },
    async remove(table, id) {
      guardTable(table); guardId(id);
      const r = await db.from(table).delete({ count: "exact" }).eq("id", id);
      if (r.error) return failOf(r.error);
      return r.count || 0;
    },
    async catalogGet(sap) {
      if (!sap) throw new Error("spravochnici-api: каталог без sap_code");
      const r = await db.from(CATALOG).select("sap_code,product_name").eq("sap_code", sap).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return (r.data as Row | null) || null;
    },
    async catalogDelete(sap) {
      if (!sap) throw new Error("spravochnici-api: триене без sap_code");
      const r = await db.from(CATALOG).delete({ count: "exact" }).eq("sap_code", sap);
      if (r.error) return failOf(r.error);
      return r.count || 0;
    },
    async catalogUpsert(rows) {
      // = Prefer: resolution=merge-duplicates, return=minimal (както admin.js до С2).
      const r = await db.from(CATALOG).upsert(rows, { onConflict: "sap_code", ignoreDuplicates: false });
      if (r.error) return catFail(r.error);
      return true;
    },
    async catalogPrices(rows, uploadedAt) {
      const r = await db.rpc(PRICES_RPC, { p_rows: rows, p_uploaded_at: uploadedAt });
      if (r.error) return catFail(r.error);
      const d = r.data as { updated?: unknown; unknown?: unknown } | null;
      if (!d || typeof d.updated !== "number") throw new Error(PRICES_RPC + ": неочакван отговор");
      return { updated: d.updated, unknown: Array.isArray(d.unknown) ? d.unknown.map(String) : [] };
    },
    async tplMaxSort() {
      const r = await db.from(T.tpl).select("sort_order").order("sort_order", { ascending: false }).limit(1);
      if (r.error) throw new Error(r.error.message);
      const d = (r.data as Row[]) || [];
      return d.length ? Number(d[0].sort_order) || 0 : 0;
    },
    async audit(e: AuditEntry) {
      const r = await db.from("audit_log").insert({ ...e, success: true });
      if (r.error) throw new Error(r.error.message);
    },
  };
}
