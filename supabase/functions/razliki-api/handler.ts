// supabase/functions/razliki-api/handler.ts
// Разлики, етап Р1 (сесия razliki-r1, 14.12.2026) — единственият път за ЗАПИС
// по D1, D2, D3, D18–D21 от claude/spravochnici-razliki-dizajn.md (т.1.2):
//   report_submit         D1  — бланка + редове в ЕДНА транзакция
//                               (rpc razliki_report_submit; днес бяха две
//                               заявки и можеше да остане бланка без редове)
//   line_save             D2  — нов ред (canAddSD) / редакция (canEditSD) с
//                               полетата по роля като submitSD
//   line_correct          D3  — корекция от обекта (бутонът ✏️)
//   line_attachments_set  D18, D20, D21 — attachments на реда (add / remove)
//   report_photos_set     D19, D21 — photos на бланката (add / remove)
// Останалите D4–D29 — етапи Р2–Р4. Правата на anon върху трите таблици НЕ се
// отнемат тук (3д — след Р4). Четенето остава с публичния ключ (решение 2).
// Самите файлове в bucket bulletin-files — с публичния ключ (решение 9,
// отделна точка); тук се пише само JSON-ът на колоната.
//
// Ред на всяка заявка: пропуск (verifySession) → потребителят от users по uid
// (роля, обект, обхват — в момента, не от 12-часовия пропуск) → право →
// бял списък на полетата → запис. Кой / кога — от сървъра.
// Правилата са в ./rules.js — копие 1:1 на браузърните (решение 7), синхрон в
// tests/razliki-rules-sync.test.js.
// audit_log (решение 6): смяна на статус през line_save — ред diff_line_status.
import { verifySession } from "../_shared/session.ts";
import {
  rzActor, rzAssigned, rzCanAttachDiffReport, rzCanAttachSDLine, rzCanReviewDiff, rzIsStoreViewer,
  rzLineCorrect, rzLineSave, rzReportFileRequired, rzReportRows, rzStoreReportDeletable, rzSubmitCheck,
} from "./rules.js";

// ── Типове ────────────────────────────────────────────────────────────────
export type User = {
  id: string; email: string; display_name: string | null; role: string; store_name: string | null;
  assigned_stores: string[] | string | null; active: boolean | null;
};
export type Row = Record<string, unknown>;
export type AuditEntry = { event: string; user_email: string; user_role: string; store_name: string | null; details: Record<string, unknown> };
export type WriteFail = "conflict" | "fk" | "check";
export interface Repo {
  getUser(id: string): Promise<User | null>;
  // display_name / email на потребителите на обекта (вкл. неактивните) — sdLoadStoreSubmitters.
  storeUsers(store: string): Promise<Row[]>;
  getReport(id: string): Promise<Row | null>;
  getLine(id: string): Promise<Row | null>;
  linesOfReport(reportId: string): Promise<Row[]>;
  swapsForLines(ids: string[]): Promise<Row[]>;
  notesForReport(reportId: string): Promise<Row[]>;
  // Има ли ред в „За връщане“ с diff_line_id = lineId.
  returnLinked(lineId: string): Promise<boolean>;
  // rpc razliki_report_submit — бланка + редове в една транзакция.
  submitReport(report: Row, lines: Row[]): Promise<{ report: Row; lines: number } | WriteFail>;
  insertLine(row: Row): Promise<Row | WriteFail>;
  // Обновеният ред; null = няма такъв id.
  updateLine(id: string, patch: Row): Promise<Row | null | WriteFail>;
  updateReport(id: string, patch: Row): Promise<Row | null | WriteFail>;
  audit(e: AuditEntry): Promise<void>;
}

export class HttpError extends Error {
  constructor(public status: number, public reason: string, message: string) { super(message); }
}

// ── Константи ─────────────────────────────────────────────────────────────
export const ACTIONS = ["report_submit", "line_save", "line_correct", "line_attachments_set", "report_photos_set"];
export const BODY_KEYS: Record<string, string[]> = {
  report_submit: ["report", "lines"],
  line_save: ["id", "fields"],
  line_correct: ["id", "fields"],
  line_attachments_set: ["id", "op", "file", "url"],
  report_photos_set: ["id", "op", "file", "url"],
};
export const REPORT_FIELDS = ["direction", "store_name", "counterpart", "document_number", "outbound_doc", "doc_date",
  "general_comment", "photos", "no_document", "no_inbound"];
export const LINE_ITEM_FIELDS = ["material_code", "material_name", "quantity", "quantity_supplier_doc", "quantity_received",
  "difference_category", "reads_as_code", "unit", "comment", "order_number"];
export const LINE_SAVE_FIELDS = ["store_name", "supplier", "material_code", "material_name", "quantity", "order_number",
  "confirmed_date", "type", "status", "comment", "resolution_comment", "quantity_received", "quantity_supplier_doc",
  "return_order_number"];
export const LINE_CORRECT_FIELDS = ["material_code", "material_name", "quantity", "quantity_received", "comment", "quantity_supplier_doc"];
export const PHOTO_KEYS = ["url", "name", "kind"];
export const ATT_KEYS = ["type", "url", "filename"];
// Публичен адрес в нашия bucket — нищо друго не влиза в photos / attachments.
export const FILE_URL_RE = /^https:\/\/xiwkdiqqplgdcrkewgtv\.supabase\.co\/storage\/v1\/object\/public\/bulletin-files\/[A-Za-z0-9._%\-]+(\/[A-Za-z0-9._%\-]+)*$/;
export const MAX_LINES = 500;
export const MAX_FILES = 60;
export const MAX_TEXT = 20000;
export const SESSION_MSG = "Сесията е изтекла — влез отново.";
export const FILE_KEEP_MSG = "Първо качете верния файл, после махнете грешния";   // = SD_FILE_KEEP_MSG
export const ACTED_MSG = "Някой вече е действал по бланката — файлът не може да се махне";
export const NO_RIGHTS = "Нямаш права за това действие";

// ── Проверки на входа ─────────────────────────────────────────────────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const bad = (m: string) => new HttpError(400, "bad_request", m);
const forbidden = (m: string) => new HttpError(403, "forbidden", m);
function isObj(v: unknown): v is Row { return !!v && typeof v === "object" && !Array.isArray(v); }
export function needUuid(v: unknown): string {
  if (typeof v !== "string" || !UUID.test(v)) throw bad("Невалиден идентификатор (id).");
  return v;
}
export function pick(v: unknown, allowed: string[]): Row {
  if (!isObj(v)) throw bad("Невалидни полета.");
  const extra = Object.keys(v).filter((k) => allowed.indexOf(k) < 0);
  if (extra.length) throw bad("Непозволено поле: " + extra.join(", ") + ".");
  return v;
}
function checkBodyKeys(action: string, b: Row) {
  const allowed = ["action", "session"].concat(BODY_KEYS[action] || []);
  const extra = Object.keys(b).filter((k) => allowed.indexOf(k) < 0);
  if (extra.length) throw bad("Непозволено поле: " + extra.join(", ") + ".");
}
// Текст или null; число → низ (SAP кодът идва и като число).
function text(v: unknown, name: string): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" && isFinite(v)) return String(v);
  if (typeof v !== "string") throw bad("Невалидно поле: " + name + ".");
  if (v.length > MAX_TEXT) throw bad("Твърде дълго поле: " + name + ".");
  return v;
}
// Количество: null, крайно число или низ (празен / „—“ / число) — rzClean го нормализира.
function qty(v: unknown, name: string): unknown {
  if (v === null || v === undefined || v === "") return v === undefined ? undefined : v;
  if (typeof v === "number") { if (!isFinite(v)) throw bad("Невалидно количество: " + name + "."); return v; }
  if (typeof v === "string" && v.length <= 64) return v;
  throw bad("Невалидно количество: " + name + ".");
}
function dateOrNull(v: unknown, name: string): string | null {
  if (v === null || v === undefined || v === "" || v === "—") return null;
  if (typeof v !== "string" || !ISO.test(v) || isNaN(Date.parse(v + "T00:00:00Z"))) throw bad("Невалидна дата: " + name + ".");
  return v;
}
function bool(v: unknown, name: string): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v !== "boolean") throw bad("Невалидно поле: " + name + ".");
  return v;
}
export function needFileUrl(v: unknown): string {
  if (typeof v !== "string" || v.length > 2000 || !FILE_URL_RE.test(v) || v.indexOf("..") >= 0) throw bad("Невалиден адрес на файла.");
  return v;
}
export function photoItem(v: unknown): Row {
  const p = pick(v, PHOTO_KEYS);
  const out: Row = { url: needFileUrl(p.url), name: text(p.name, "name") || "" };
  if (p.kind !== undefined && p.kind !== null) {
    if (p.kind !== "stokova") throw bad("Невалиден вид файл.");
    out.kind = "stokova";
  }
  return out;
}
export function attItem(v: unknown): Row {
  const a = pick(v, ATT_KEYS);
  if (a.type !== "image" && a.type !== "file") throw bad("Невалиден вид файл.");
  return { type: a.type, url: needFileUrl(a.url), filename: text(a.filename, "filename") || "" };
}
function arr(v: unknown): Row[] {
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { v = []; } }
  return Array.isArray(v) ? (v as Row[]) : [];
}
function failOf(r: WriteFail): never {
  if (r === "conflict") throw new HttpError(409, "conflict", "Записът вече съществува.");
  if (r === "fk") throw new HttpError(409, "in_use", "Записът е свързан с други данни.");
  throw new HttpError(400, "check", "Базата отказа стойностите — провери ги.");
}
function isFail(r: unknown): r is WriteFail { return r === "conflict" || r === "fk" || r === "check"; }
function notFound(m = "Записът вече го няма — списъкът е опреснен"): never { throw new HttpError(404, "not_found", m); }
function ruleErr(e: { status: number; msg: string }): never {
  throw new HttpError(e.status, e.status === 403 ? "forbidden" : e.status === 409 ? "conflict" : "bad_request", e.msg);
}

// Подателите от обекта на u (sdStoreSubmitters.names) — само за потребител на обект.
async function storeNames(repo: Repo, u: User): Promise<Record<string, number> | null> {
  if (!rzIsStoreViewer(u) || !u.store_name) return null;
  const rows = await repo.storeUsers(u.store_name);
  const names: Record<string, number> = {};
  for (const r of rows) {
    if (!r || r.store_name !== u.store_name) continue;
    if (r.display_name) names[String(r.display_name)] = 1;
    if (r.email) names[String(r.email)] = 1;
  }
  return names;
}
// Свежото състояние на бланката за правилото „никой не е действал“ (D21).
async function freshReport(repo: Repo, reportId: string) {
  const rep = await repo.getReport(reportId);
  if (!rep) notFound("Бланката вече я няма — списъкът е опреснен");
  const lines = await repo.linesOfReport(reportId);
  const ids = lines.map((l) => String(l.id));
  const swaps = ids.length ? await repo.swapsForLines(ids) : [];
  const notes = await repo.notesForReport(reportId);
  return { rep, lines, swaps, notes };
}

// ── Действия ──────────────────────────────────────────────────────────────
export async function dispatch(repo: Repo, u: User, b: Row, nowMs: number): Promise<Row> {
  const action = String(b.action || "");
  if (ACTIONS.indexOf(action) < 0) throw new HttpError(400, "bad_action", "Непознато действие.");
  checkBodyKeys(action, b);
  const nowIso = new Date(nowMs).toISOString();

  switch (action) {
    // ── D1 ──
    case "report_submit": {
      const r = pick(b.report, REPORT_FIELDS);
      const store = (text(r.store_name, "store_name") || "").trim();
      const direction = String(r.direction || "");
      const deny = rzSubmitCheck(u, store, direction);
      if (deny) ruleErr(deny);
      const counterpart = (text(r.counterpart, "counterpart") || "").trim();
      if (!counterpart) throw bad(direction === "interstore" ? "Избери склад изпращач" : "Избери доставчик");
      const outbound = text(r.outbound_doc, "outbound_doc");
      if (direction === "interstore" && !/^\d+$/.test(String(outbound || ""))) throw bad("ИД №: само цифри (изходящата доставка на склада, 80…)");
      if (!Array.isArray(b.lines) || !b.lines.length) throw bad("Добави поне един артикул с наименование");
      if (b.lines.length > MAX_LINES) throw bad("Твърде много редове.");
      const photosIn = r.photos === undefined || r.photos === null ? [] : r.photos;
      if (!Array.isArray(photosIn) || photosIn.length > MAX_FILES) throw bad("Невалидни снимки.");
      const rep: Row = {
        direction, store_name: store, counterpart,
        document_number: (text(r.document_number, "document_number") || "").trim(),
        outbound_doc: outbound, doc_date: dateOrNull(r.doc_date, "doc_date"),
        general_comment: (text(r.general_comment, "general_comment") || "").trim(),
        photos: photosIn.map(photoItem),
        no_document: direction === "supplier" && bool(r.no_document, "no_document"),
        no_inbound: direction === "supplier" && bool(r.no_inbound, "no_inbound"),
      };
      if (rep.no_document && rep.no_inbound) throw bad("„Без документ“ и „Няма входяща“ не вървят заедно.");
      const items = b.lines.map((x) => {
        const it = pick(x, LINE_ITEM_FIELDS);
        const name = (text(it.material_name, "material_name") || "").trim();
        if (!name) throw bad("Ред без наименование на артикула.");
        return {
          material_code: text(it.material_code, "material_code"), material_name: name,
          quantity: qty(it.quantity, "quantity") ?? null, quantity_supplier_doc: qty(it.quantity_supplier_doc, "quantity_supplier_doc") ?? null,
          quantity_received: qty(it.quantity_received, "quantity_received") ?? null,
          difference_category: text(it.difference_category, "difference_category"),
          reads_as_code: text(it.reads_as_code, "reads_as_code"), unit: text(it.unit, "unit"),
          comment: text(it.comment, "comment"), order_number: text(it.order_number, "order_number"),
        };
      });
      const rows = rzReportRows(u, rep, items) as { report: Row; lines: Row[] };
      const res = await repo.submitReport(rows.report, rows.lines);
      if (isFail(res)) failOf(res);
      return { report: res.report, lines: res.lines };
    }

    // ── D2 ──
    case "line_save": {
      const f = pick(b.fields, LINE_SAVE_FIELDS);
      for (const k of ["store_name", "supplier", "material_code", "material_name", "order_number", "type", "status", "comment", "resolution_comment", "return_order_number"]) {
        if (k in f) f[k] = text(f[k], k);
      }
      for (const k of ["quantity", "quantity_received", "quantity_supplier_doc"]) if (k in f) f[k] = qty(f[k], k);
      if ("confirmed_date" in f) f.confirmed_date = dateOrNull(f.confirmed_date, "confirmed_date");
      const hasId = b.id !== undefined && b.id !== null && b.id !== "";
      const id = hasId ? needUuid(b.id) : null;
      const orig = id ? await repo.getLine(id) : null;
      if (id && !orig) notFound();
      const origRep = orig && orig.report_id ? await repo.getReport(String(orig.report_id)) : null;
      const linked = orig && orig.type === "return" ? await repo.returnLinked(String(orig.id)) : false;
      const out = rzLineSave(u, orig, origRep, f, { nowIso, returnLinked: linked }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      const patch = out.patch as Row;
      if (!id) {
        const row = await repo.insertLine(patch);
        if (isFail(row)) failOf(row);
        return { row };
      }
      const row = await repo.updateLine(id, patch);
      if (isFail(row)) failOf(row);
      if (!row) notFound();
      if ("status" in patch && orig && patch.status !== orig.status) {
        await auditSafe(repo, { event: "diff_line_status", user_email: u.email, user_role: u.role, store_name: String(orig.store_name || "") || null,
          details: { line_id: id, report_id: orig.report_id || null, from: orig.status || null, to: patch.status, type: patch.type ?? orig.type ?? null, via: "line_save" } });
      }
      return { row };
    }

    // ── D3 ──
    case "line_correct": {
      const id = needUuid(b.id);
      const f = pick(b.fields, LINE_CORRECT_FIELDS);
      for (const k of ["material_code", "material_name", "comment"]) if (k in f) f[k] = text(f[k], k);
      for (const k of ["quantity", "quantity_received", "quantity_supplier_doc"]) if (k in f) f[k] = qty(f[k], k);
      const line = await repo.getLine(id);
      if (!line) notFound();
      const rep = line.report_id ? await repo.getReport(String(line.report_id)) : null;
      const names = await storeNames(repo, u);
      const out = rzLineCorrect(u, line, rep, names, f, { nowIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      const row = await repo.updateLine(id, out.patch as Row);
      if (isFail(row)) failOf(row);
      if (!row) notFound();
      return { row };
    }

    // ── D18, D20, D21 (ред) ──
    case "line_attachments_set": {
      const id = needUuid(b.id);
      const line = await repo.getLine(id);
      if (!line) notFound("Редът не е намерен");
      if (b.op === "add") {
        const file = attItem(b.file);
        // D18 — canAttachSDLine; D20 (модалът на Контролинга) — canReviewDiff.
        if (!rzCanAttachSDLine(u, line) && !rzCanReviewDiff(u)) throw forbidden("Нямаш права да прикачваш към този ред");
        const atts = arr(line.attachments).slice();
        if (atts.length >= MAX_FILES) throw bad("Твърде много файлове.");
        atts.push(file);
        const row = await repo.updateLine(id, { attachments: atts });
        if (isFail(row)) failOf(row);
        if (!row) notFound("Редът не е намерен");
        return { attachments: atts };
      }
      if (b.op === "remove") {
        const url = needFileUrl(b.url);
        let atts = arr(line.attachments);
        if (!rzCanReviewDiff(u)) {
          // D21 — обектът: свежа проверка „никой не е действал по бланката“.
          if (!line.report_id) throw forbidden(NO_RIGHTS);
          const fr = await freshReport(repo, String(line.report_id));
          if (!rzStoreReportDeletable(u, fr.rep, fr.lines, fr.swaps, fr.notes, true, nowMs, null)) throw new HttpError(409, "acted", ACTED_MSG);
          const fl = fr.lines.find((x) => String(x.id) === id);
          atts = fl ? arr(fl.attachments) : [];
        }
        const target = atts.find((x) => x && x.url === url);
        if (!target) notFound("Файлът вече го няма — списъкът е опреснен");
        const next = atts.filter((x) => x !== target);
        const row = await repo.updateLine(id, { attachments: next });
        if (isFail(row)) failOf(row);
        if (!row) notFound("Редът не е намерен");
        return { attachments: next };
      }
      throw bad("Невалидна операция (op: add | remove).");
    }

    // ── D19, D21 (бланка) ──
    case "report_photos_set": {
      const id = needUuid(b.id);
      if (b.op === "add") {
        const file = photoItem(b.file);
        const rep = await repo.getReport(id);
        if (!rep) notFound("Бланката не е намерена");
        if (!rzCanAttachDiffReport(u, rep)) throw forbidden("Нямаш права да прикачваш към тази бланка");
        const ph = arr(rep.photos).slice();
        if (ph.length >= MAX_FILES) throw bad("Твърде много файлове.");
        ph.push(file);
        const row = await repo.updateReport(id, { photos: ph });
        if (isFail(row)) failOf(row);
        if (!row) notFound("Бланката не е намерена");
        return { photos: ph };
      }
      if (b.op === "remove") {
        const url = needFileUrl(b.url);
        const fr = await freshReport(repo, id);
        if (!rzStoreReportDeletable(u, fr.rep, fr.lines, fr.swaps, fr.notes, true, nowMs, null)) throw new HttpError(409, "acted", ACTED_MSG);
        const ph = arr(fr.rep.photos);
        const target = ph.find((x) => x && x.url === url);
        if (!target) notFound("Файлът вече го няма — списъкът е опреснен");
        if (rzReportFileRequired(fr.rep, fr.lines, target)) throw new HttpError(409, "file_required", FILE_KEEP_MSG);
        const next = ph.filter((x) => x !== target);
        const row = await repo.updateReport(id, { photos: next });
        if (isFail(row)) failOf(row);
        if (!row) notFound("Бланката не е намерена");
        return { photos: next };
      }
      throw bad("Невалидна операция (op: add | remove).");
    }
  }
  throw new HttpError(400, "bad_action", "Непознато действие.");
}

// Одитът не връща вече направен запис като грешка — само се логва.
async function auditSafe(repo: Repo, e: AuditEntry) {
  try { await repo.audit(e); } catch (err) { console.error("razliki-api audit_log:", err); }
}

// ── HTTP ──────────────────────────────────────────────────────────────────
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

// nowMs — само за тестовете (по подразбиране Date.now()).
export async function handleRazliki(req: Request, getRepo: () => Repo, nowMs?: number): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ ok: false, message: "Method not allowed" }, 405);
  let body: unknown;
  try { body = await req.json(); } catch { return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400); }
  if (!isObj(body)) return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400);

  const now = nowMs ?? Date.now();
  const sess = await verifySession(body.session, Math.floor(now / 1000));
  if (!sess) return json({ ok: false, reason: "session_expired", message: SESSION_MSG }, 401);

  try {
    const repo = getRepo();
    const u = await repo.getUser(String(sess.uid));
    if (!u || u.active === false) return json({ ok: false, reason: "forbidden", message: "Потребителят не е намерен или е неактивен." }, 403);
    const data = await dispatch(repo, u, body, now);
    console.log(JSON.stringify({ razliki_api: String(body.action), role: u.role }));
    return json(Object.assign({ ok: true }, data), 200);
  } catch (e) {
    if (e instanceof HttpError) return json({ ok: false, reason: e.reason, message: e.message }, e.status);
    console.error("razliki-api error:", e);
    return json({ ok: false, reason: "internal", message: "Вътрешна грешка." }, 500);
  }
}

// За тестовете: кой е „актьорът“ и обхватът — същите функции като в rules.js.
export { rzActor, rzAssigned };
