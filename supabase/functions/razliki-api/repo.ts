// supabase/functions/razliki-api/repo.ts
// Repo на razliki-api върху supabase-js със service ключа (етап Р1; Р2 — receiveLine,
// deleteLine, deleteReport, 16.12.2026; МО1а — setting, storeNameList, getCargo,
// getTransfer, updateLineIfNull, closeBsLine, 16.12.2026; МО1в — getCargo чете и
// prev_cargo_id за веригата на прехвърления товар, 17.12.2026; Р3а —
// routeCloseLine, resolveLine, insertReturn, updateReportIf, 17.12.2026; Р3б — moveReport,
// deleteLineOffice, deleteReportAdmin, 18.12.2026; Р3б2 — deleteLineOwn през rpc вместо
// deleteLine, 18.12.2026; Р4 — getSwap, updateSwapIf, linkSwap, unlinkSwap, closeSwap,
// 18.12.2026). Отделно от
// index.ts, за да се тества handler.ts без мрежа и без Deno.serve при импорт.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import type { AuditEntry, Repo, Row, User, WriteFail } from "./handler.ts";

// Само безопасни колони — никога password_hash / history_pin_hash.
export const USER_COLS = "id,email,display_name,role,store_name,assigned_stores,active,is_regional,notify_groups";
export const REPORTS = "differences_reports";
export const LINES = "stock_differences";
export const SUBMIT_RPC = "razliki_report_submit";
export const RECEIVE_RPC = "razliki_line_receive";   // Р2: D6, D7
export const DELETE_REPORT_RPC = "razliki_report_delete";   // Р2: D24 (обектът)
export const BS_CLOSE_RPC = "razliki_bs_line_close";         // МО1а: bs_receiver_confirm, bs_close
export const ROUTE_CLOSE_RPC = "razliki_line_route_close";   // Р3а: D12
export const RESOLVE_RPC = "razliki_line_resolve";           // Р3а: D13
export const MOVE_RPC = "razliki_report_move";               // Р3б: D15
export const LINE_DELETE_RPC = "razliki_line_delete";        // Р3б: D22
export const ADMIN_DELETE_RPC = "razliki_report_delete_admin"; // Р3б: D24 (admin)
export const OWN_DELETE_RPC = "razliki_line_delete_own";     // Р3б2: D23 (обектът) + затварянето
export const SWAPS = "stock_diff_swaps";
export const SWAP_LINK_RPC = "razliki_swap_link";            // Р4: D25
export const SWAP_UNLINK_RPC = "razliki_swap_unlink";        // Р4: D26
export const SWAP_CLOSE_RPC = "razliki_swap_close";          // Р4: D29

function guardId(id: unknown) {
  // Запис без конкретен id би бил „поправи всичко“ — не тръгва.
  if (id === null || id === undefined || id === "") throw new Error("razliki-api: запис без id");
}
export function failOf(err: { message: string; code?: string }): WriteFail {
  if (err.code === "23505") return "conflict";
  if (err.code === "23503") return "fk";
  if (err.code === "23514" || err.code === "22P02" || err.code === "23502" || err.code === "22007" || err.code === "22008" || err.code === "22023") return "check";
  throw new Error(err.message);
}
function strs(v: unknown): string[] {
  return Array.isArray(v) ? (v.filter((x) => typeof x === "string" && x !== "") as string[]) : [];
}
function blocked(d: unknown): { blocked: string } | null {
  const b = d && typeof d === "object" ? (d as { blocked?: unknown }).blocked : undefined;
  return typeof b === "string" ? { blocked: b } : null;
}
function rows(r: { data: unknown; error: { message: string } | null }): Row[] {
  if (r.error) throw new Error(r.error.message);
  return (r.data as Row[]) || [];
}

export function makeRepo(): Repo {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return {
    async getUser(id) {
      const r = await db.from("users").select(USER_COLS).eq("id", id).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return (r.data as User | null) || null;
    },
    async storeUsers(store) {
      return rows(await db.from("users").select("display_name,email,store_name").eq("store_name", store).limit(1000));
    },
    async getReport(id) {
      guardId(id);
      const r = await db.from(REPORTS).select("*").eq("id", id).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return (r.data as Row | null) || null;
    },
    async getLine(id) {
      guardId(id);
      const r = await db.from(LINES).select("*").eq("id", id).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return (r.data as Row | null) || null;
    },
    async linesOfReport(reportId) {
      guardId(reportId);
      return rows(await db.from(LINES).select("*").eq("report_id", reportId).limit(2000));
    },
    async swapsForLines(ids) {
      if (!ids.length) return [];
      const list = ids.join(",");
      return rows(await db.from("stock_diff_swaps").select("*").or("from_line_id.in.(" + list + "),to_line_id.in.(" + list + ")"));
    },
    async notesForReport(reportId) {
      guardId(reportId);
      return rows(await db.from("storno_notes").select("id,report_id").eq("report_id", reportId));
    },
    async returnLinked(lineId) {
      guardId(lineId);
      const r = await db.from("stock_returns").select("id").eq("diff_line_id", lineId).limit(1);
      return rows(r).length > 0;
    },
    async submitReport(report, lines) {
      const r = await db.rpc(SUBMIT_RPC, { p_report: report, p_lines: lines });
      if (r.error) return failOf(r.error);
      const d = r.data as { report?: Row; lines?: unknown } | null;
      if (!d || !d.report || typeof d.lines !== "number") throw new Error(SUBMIT_RPC + ": неочакван отговор");
      return { report: d.report, lines: d.lines };
    },
    async insertLine(row) {
      const r = await db.from(LINES).insert(row).select("*").single();
      if (r.error) return failOf(r.error);
      return r.data as Row;
    },
    async updateLine(id, patch) {
      guardId(id);
      const r = await db.from(LINES).update(patch).eq("id", id).select("*").maybeSingle();
      if (r.error) return failOf(r.error);
      return (r.data as Row | null) || null;
    },
    async updateReport(id, patch) {
      guardId(id);
      const r = await db.from(REPORTS).update(patch).eq("id", id).select("*").maybeSingle();
      if (r.error) return failOf(r.error);
      return (r.data as Row | null) || null;
    },
    async receiveLine(id, patch) {
      guardId(id);
      const r = await db.rpc(RECEIVE_RPC, { p_line_id: id, p_patch: patch });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const d = r.data as { line?: Row; report?: Row | null };
      if (!d.line) throw new Error(RECEIVE_RPC + ": неочакван отговор");
      return { line: d.line, report: d.report || null };
    },
    async deleteLineOwn(id) {
      guardId(id);
      const r = await db.rpc(OWN_DELETE_RPC, { p_line_id: id });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const d = r.data as { line?: Row; report?: Row | null };
      if (!d.line) throw new Error(OWN_DELETE_RPC + ": неочакван отговор");
      return { line: d.line, report: d.report || null };
    },
    async deleteReport(id) {
      guardId(id);
      const r = await db.rpc(DELETE_REPORT_RPC, { p_report_id: id });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const d = r.data as { report?: Row; lines?: Row[] };
      if (!d.report || !Array.isArray(d.lines)) throw new Error(DELETE_REPORT_RPC + ": неочакван отговор");
      return { report: d.report, lines: d.lines };
    },
    async setting(key) {
      const r = await db.from("app_settings").select("value").eq("key", key).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      const d = r.data as { value?: unknown } | null;
      return d && d.value !== null && d.value !== undefined ? String(d.value) : null;
    },
    async storeNameList() {
      return rows(await db.from("stores").select("name").limit(1000)).map((x) => String(x.name || "")).filter(Boolean);
    },
    async getCargo(id) {
      guardId(id);
      const r = await db.from("transfer_cargo").select("id,transfer_id,recipient_store,loaded_at_store,prev_cargo_id").eq("id", id).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return (r.data as Row | null) || null;
    },
    async getTransfer(id) {
      guardId(id);
      const r = await db.from("transfers").select("id,from_store").eq("id", id).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return (r.data as Row | null) || null;
    },
    async updateLineIfNull(id, patch, cols) {
      guardId(id);
      let q = db.from(LINES).update(patch).eq("id", id);
      for (const c of cols) q = q.is(c, null);
      const r = await q.select("*").maybeSingle();
      if (r.error) return failOf(r.error);
      return (r.data as Row | null) || null;
    },
    async closeBsLine(id, patch) {
      guardId(id);
      const r = await db.rpc(BS_CLOSE_RPC, { p_line_id: id, p_patch: patch });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const d = r.data as { line?: Row; report?: Row | null };
      if (!d.line) throw new Error(BS_CLOSE_RPC + ": неочакван отговор");
      return { line: d.line, report: d.report || null };
    },
    async routeCloseLine(id, patch) {
      guardId(id);
      const r = await db.rpc(ROUTE_CLOSE_RPC, { p_line_id: id, p_patch: patch });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const d = r.data as { line?: Row; report?: Row | null };
      if (!d.line) throw new Error(ROUTE_CLOSE_RPC + ": неочакван отговор");
      return { line: d.line, report: d.report || null };
    },
    async resolveLine(id, patch, ret) {
      guardId(id);
      const r = await db.rpc(RESOLVE_RPC, { p_line_id: id, p_patch: patch, p_return: ret });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const d = r.data as { blocked?: boolean; line?: Row; report?: Row | null; return_created?: boolean; returns_dropped?: number };
      if (d.blocked === true) return "blocked";
      if (!d.line) throw new Error(RESOLVE_RPC + ": неочакван отговор");
      return { line: d.line, report: d.report || null, returnCreated: d.return_created === true, returnsDropped: Number(d.returns_dropped || 0) };
    },
    async insertReturn(row) {
      const r = await db.from("stock_returns").insert(row).select("id").single();
      if (r.error) return failOf(r.error);
      return r.data as Row;
    },
    async updateReportIf(id, patch, eq) {
      guardId(id);
      let q = db.from(REPORTS).update(patch).eq("id", id);
      for (const k of Object.keys(eq)) q = q.eq(k, eq[k] as string | boolean);
      const r = await q.select("*").maybeSingle();
      if (r.error) return failOf(r.error);
      return (r.data as Row | null) || null;
    },
    async moveReport(id, from, to, picks, order) {
      guardId(id);
      const r = await db.rpc(MOVE_RPC, { p_report_id: id, p_from: from, p_to: to, p_picks: picks, p_order: order });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const bl = blocked(r.data);
      if (bl) return bl;
      const d = r.data as { report?: Row; lines?: Row[]; before?: Row };
      if (!d.report || !Array.isArray(d.lines)) throw new Error(MOVE_RPC + ": неочакван отговор");
      return { report: d.report, lines: d.lines, before: d.before || {} };
    },
    async deleteLineOffice(id) {
      guardId(id);
      const r = await db.rpc(LINE_DELETE_RPC, { p_line_id: id });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const bl = blocked(r.data);
      if (bl) return bl;
      const d = r.data as { line?: Row; report?: Row | null; returns_dropped?: number; files?: unknown };
      if (!d.line) throw new Error(LINE_DELETE_RPC + ": неочакван отговор");
      return { line: d.line, report: d.report || null, returnsDropped: Number(d.returns_dropped || 0), files: strs(d.files) };
    },
    async deleteReportAdmin(id) {
      guardId(id);
      const r = await db.rpc(ADMIN_DELETE_RPC, { p_report_id: id });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const bl = blocked(r.data);
      if (bl) return bl;
      const d = r.data as { report?: Row; lines?: Row[]; returns_dropped?: number; notes_reopened?: number; files?: unknown };
      if (!d.report || !Array.isArray(d.lines)) throw new Error(ADMIN_DELETE_RPC + ": неочакван отговор");
      return { report: d.report, lines: d.lines, returnsDropped: Number(d.returns_dropped || 0),
        notesReopened: Number(d.notes_reopened || 0), files: strs(d.files) };
    },
    async getSwap(id) {
      guardId(id);
      const r = await db.from(SWAPS).select("*").eq("id", id).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return (r.data as Row | null) || null;
    },
    async updateSwapIf(id, patch, eq) {
      guardId(id);
      let q = db.from(SWAPS).update(patch).eq("id", id);
      for (const k of Object.keys(eq)) q = q.eq(k, eq[k] as string);
      const r = await q.select("*").maybeSingle();
      if (r.error) return failOf(r.error);
      return (r.data as Row | null) || null;
    },
    async linkSwap(row, expect) {
      const r = await db.rpc(SWAP_LINK_RPC, { p_swap: row, p_expect: expect });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const bl = blocked(r.data);
      if (bl) return bl;
      const d = r.data as { swap?: Row; line?: Row; retry?: boolean };
      if (!d.swap || !d.line) throw new Error(SWAP_LINK_RPC + ": неочакван отговор");
      return { swap: d.swap, line: d.line, retry: d.retry === true };
    },
    async unlinkSwap(id, warehouse) {
      guardId(id);
      const r = await db.rpc(SWAP_UNLINK_RPC, { p_swap_id: id, p_warehouse: warehouse });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const bl = blocked(r.data);
      if (bl) return bl;
      const d = r.data as { swap?: Row; unmarked?: number };
      if (!d.swap) throw new Error(SWAP_UNLINK_RPC + ": неочакван отговор");
      return { swap: d.swap, unmarked: Number(d.unmarked || 0) };
    },
    async closeSwap(id, warehouse, plan) {
      guardId(id);
      const r = await db.rpc(SWAP_CLOSE_RPC, { p_swap_id: id, p_warehouse: warehouse, p_plan: plan });
      if (r.error) return failOf(r.error);
      if (r.data === null || r.data === undefined) return null;
      const bl = blocked(r.data);
      if (bl) return bl;
      const d = r.data as { swap?: Row; lines?: Row[]; reports?: Row[] };
      if (!d.swap || !Array.isArray(d.lines) || !Array.isArray(d.reports)) throw new Error(SWAP_CLOSE_RPC + ": неочакван отговор");
      return { swap: d.swap, lines: d.lines, reports: d.reports };
    },
    async audit(e: AuditEntry) {
      const r = await db.from("audit_log").insert({ ...e, success: true });
      if (r.error) throw new Error(r.error.message);
    },
  };
}
