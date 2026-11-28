// supabase/functions/revaluation-action/handler.ts
// Преоценка — одобрение / връщане на бланка от писмото, без вход в портала
// (28.11.2026, етап 2; решение на Тенчо „Без вход“). Supabase не сервира HTML
// от едж функция, затова страницата е odobri.html в портала, а тук е само JSON.
//
// Операции (POST, тяло JSON, поле op):
//   send_submit {submission_id, html, subject?, store_no?}
//       — само за 'submitted' бланка, подадена до 15 мин назад. Получателите
//         се смятат ТУК по правилото на портала (rvRegionalsOf). Без тях → 400
//         (порталът праща старото писмо до групата). На всеки получател —
//         отделно писмо с подписани бутони на мястото на {{RV_ACTIONS}}.
//         Повторен send_submit за същото submitted_at не праща нищо: маркер в
//         audit_log (event RV_SENT_EVENT), печели най-ранният id — без нова таблица.
//   view    {t}        — бланката за страницата; само четене.
//   approve {t}        — като rvRegApprove; условие status + submitted_at в UPDATE.
//   return  {t, note}  — като rvRegReturn (+ ограниченията на rvRegCanReturn).
// Токенът (token.ts) е валиден само докато бланката е 'submitted' със същото
// submitted_at — одобрение, връщане или ново подаване го обезсилват сами.
import { signToken, verifyToken, normTs, type TokenClaims } from "./token.ts";

export type Sub = {
  id: string; campaign_id: string; store_name: string; status: string; no_items: boolean | null;
  default_pct: number | null; store_note: string | null; submitted_at: string | null; submitted_by: string | null;
  approved_at: string | null; approved_by: string | null; returned_at: string | null; returned_by: string | null;
  reopened_at: string | null; processed_at: string | null; processed_by: string | null;
};
export type Item = {
  sap_code: string; product_name: string | null; unit: string | null; qty: number | null; std_price: number | null;
  discount_pct: number | null; proposed_price: number | null; store_comment: string | null; photos: string[] | null; sort_order: number | null;
};
export type Campaign = { id: string; title: string; status: string; starts_on: string | null; ends_on: string | null; default_pct: number | null };
export type User = {
  email: string | null; display_name: string | null; role: string | null; store_name: string | null;
  is_regional: boolean | null; assigned_stores: string[] | string | null; notify_groups: string[] | string | null; active: boolean | null;
};
export type AuditEntry = { event: string; user_email: string | null; user_role: string | null; store_name: string | null; success: boolean; details: Record<string, unknown> };
export interface Repo {
  getSub(id: string): Promise<Sub | null>;
  getItems(subId: string): Promise<Item[]>;
  getCampaign(id: string): Promise<Campaign | null>;
  activeUsers(): Promise<User[]>;
  setting(key: string): Promise<unknown>;
  // UPDATE … WHERE id AND status='submitted' AND submitted_at=sat → брой редове.
  updateSubmitted(id: string, sat: string, patch: Record<string, unknown>): Promise<number>;
  audit(e: AuditEntry): Promise<number>;           // → id на реда
  firstSentMarker(sid: string, sat: string): Promise<number | null>;
  sentMarker(sid: string, sat: string): Promise<Record<string, unknown> | null>;
  sendEmail(to: string[], subject: string, html: string): Promise<boolean>;
  sendPush(names: string[], title: string, message: string): Promise<boolean>;
}
export type Opts = { secret: string; nowMs: number };

export const RV_SENT_EVENT = "revaluation_email_sent";
export const RV_ACTION_EVENT = "revaluation_email_action";
export const ACTIONS_MARKER = "{{RV_ACTIONS}}";
export const SEND_WINDOW_MS = 15 * 60 * 1000;
export const PORTAL_URL = "https://tenchotenev13-afk.github.io/Tmax-store-portal/";
export const PAGE_URL = PORTAL_URL + "odobri.html";
export const RV_RETURN_NO = "Връщане — само в дните на кампанията (и при включен обект)";
const NOTE_MAX = 2000, HTML_MAX = 600_000, SUBJECT_MAX = 300;

// Копие от revaluation.js (RV_SAP_UNITS / RV_SAP_VALUES / rvSapUnit) — тестът
// tests/odobri-page.test.js сверява двата литерала.
export const RV_SAP_UNITS: Record<string, string> = { 'бр.': 'БР', 'бр': 'БР', 'кв.м': 'M2', 'кв.м.': 'M2', 'м2': 'M2',
  'л.м': 'ЛМ', 'л.м.': 'ЛМ', 'лм': 'ЛМ', 'м': 'ЛМ', 'пакет': 'ПАК', 'пак': 'ПАК',
  'чифт': 'ЧФТ', 'чфт': 'ЧФТ', 'ккт': 'ККТ', 'к-кт': 'ККТ', 'бли': 'БЛИ', 'блистер': 'БЛИ',
  'кг': 'КГ', 'кут': 'КУТ', 'кутия': 'КУТ', 'кашон': 'КАШ', 'каш': 'КАШ', 'топ': 'ТОП',
  'рол': 'РОЛ', 'ролка': 'РОЛ', 'тон': 'ТОН', 'm3': 'M3', 'м3': 'M3' };
export const RV_SAP_VALUES = ['БР', 'M2', 'ЛМ', 'ПАК', 'ЧФТ', 'ККТ', 'БЛИ', 'КГ', 'КУТ', 'КАШ', 'ТОП', 'РОЛ', 'ТОН', 'M3'];
export function sapUnit(u: unknown): string {
  const t = String(u == null ? "" : u).trim();
  const k = t.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(RV_SAP_UNITS, k)) return RV_SAP_UNITS[k];
  return t;
}

export class HttpError extends Error {
  constructor(public status: number, public reason: string, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
}

// ── Правилата на портала (копия от revaluation.js) ──────────────────────────
export function parseList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string" && v.length > 2) {
    return v.replace(/^\{|\}$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean);
  }
  return [];
}
export function parseApprovers(v: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (v == null || v === "") return out;
  let o: unknown = v;
  if (typeof v === "string") { try { o = JSON.parse(v); } catch (_) { return {}; } }
  if (!o || typeof o !== "object" || Array.isArray(o)) return {};
  for (const store of Object.keys(o as Record<string, unknown>)) {
    const arr = (o as Record<string, unknown>)[store];
    if (!Array.isArray(arr)) continue;
    const list = arr.filter((x) => typeof x === "string" && x.trim()).map((x) => (x as string).trim().toLowerCase());
    if (list.length) out[store] = list;
  }
  return out;
}
export type Recipient = { email: string; display_name: string | null };
// rvRegionalsOf: регионалните (is_regional + обектът в assigned_stores) + имейлите
// от app_settings 'revaluation_approvers' за обекта; без дубли по имейл.
export function regionalsOf(users: User[], store: string, approvers: Record<string, string[]>): Recipient[] {
  const out: Recipient[] = [], seen: Record<string, 1> = {};
  const add = (email: string | null, name: string | null) => {
    const e = String(email || "").trim().toLowerCase();
    if (!e || seen[e]) return;
    seen[e] = 1; out.push({ email: e, display_name: name });
  };
  for (const u of users) {
    if (u && u.active !== false && u.is_regional === true && !!store && parseList(u.assigned_stores).indexOf(store) >= 0) add(u.email, u.display_name);
  }
  for (const em of approvers[store] || []) {
    const u = users.find((x) => x && x.active !== false && String(x.email || "").trim().toLowerCase() === em);
    add(em, u ? u.display_name : null);
  }
  return out;
}
export function groupUsers(users: User[]): User[] {
  return users.filter((u) => u && u.active !== false && parseList(u.notify_groups).indexOf("revaluation") >= 0);
}
export function storeStaff(users: User[], store: string): User[] {
  return users.filter((u) => u && u.active !== false && u.store_name === store && (u.role === "manager" || u.role === "sklad"));
}
export function storeOn(flag: unknown, store: string): boolean {
  const s = flag == null ? "" : String(flag).trim();
  if (s.toLowerCase() === "on") return true;
  if (!s || s.toLowerCase() === "off") return false;
  return s.split(",").map((x) => x.trim()).filter(Boolean).indexOf(store) >= 0;
}
export function sofiaDate(nowMs: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowMs));
}
export function campaignOpenNow(c: Campaign | null, nowMs: number): boolean {
  if (!c || c.status !== "open") return false;
  const t = sofiaDate(nowMs);
  return (!c.starts_on || t >= c.starts_on) && (!c.ends_on || t <= c.ends_on);
}
export function isRepeat(code: unknown): boolean { return /^8\d{6}$/.test(String(code || "").trim()); }
function esc(s: unknown): string {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function fmtSofia(ts: string | null): string {
  if (!ts) return "";
  const ms = Date.parse(ts);
  if (!isFinite(ms)) return "";
  return new Intl.DateTimeFormat("bg-BG", { timeZone: "Europe/Sofia", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ms));
}

// ── Бутоните в писмото ──────────────────────────────────────────────────────
export function actionsHtml(token: string): string {
  const base = PAGE_URL + "#t=" + encodeURIComponent(token);
  const b = (href: string, bg: string, label: string) =>
    '<td style="padding:0 8px 8px 0;"><a href="' + esc(href) + '" target="_blank" style="display:inline-block;background:' + bg +
    ';color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:17px;font-weight:700;text-decoration:none;padding:14px 26px;border-radius:8px;">' + label + "</a></td>";
  return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:14px 0 4px;"><tr>' +
    b(base, "#16a34a", "✅ Одобри") + b(base + "&a=return", "#b45309", "↩ Върни с коментар") + "</tr></table>";
}

// ── Състояние на бланката спрямо токена ─────────────────────────────────────
function staleError(sub: Sub, claims: TokenClaims): HttpError {
  if (sub.status === "approved" || sub.status === "processed") {
    return new HttpError(409, "approved", "Бланката вече е одобрена", { by: sub.approved_by, at: sub.approved_at, at_text: fmtSofia(sub.approved_at) });
  }
  if (sub.status === "submitted") {
    return new HttpError(409, "resubmitted", "Бланката е подадена отново — ползвай връзката от новото писмо", { at: sub.submitted_at, at_text: fmtSofia(sub.submitted_at) });
  }
  if (sub.status === "draft" && sub.returned_at && normTs(sub.returned_at)! >= claims.sat) {
    return new HttpError(409, "returned", "Бланката вече е върната на обекта", { by: sub.returned_by, at: sub.returned_at, at_text: fmtSofia(sub.returned_at) });
  }
  return new HttpError(409, "changed", "Бланката е отключена или променена след писмото — отвори портала", {});
}

async function loadByToken(repo: Repo, opts: Opts, t: unknown): Promise<{ claims: TokenClaims; sub: Sub }> {
  const v = await verifyToken(opts.secret, t, Math.floor(opts.nowMs / 1000));
  if (!v.ok) {
    throw v.reason === "expired"
      ? new HttpError(403, "expired", "Връзката е изтекла — отвори портала")
      : new HttpError(403, "bad_token", "Невалидна връзка — отвори портала");
  }
  const sub = await repo.getSub(v.claims.sid);
  if (!sub) throw new HttpError(404, "not_found", "Бланката не е намерена");
  if (sub.status !== "submitted" || normTs(sub.submitted_at) !== v.claims.sat) throw staleError(sub, v.claims);
  return { claims: v.claims, sub };
}

// Получателят още ли е одобряващ за обекта (като rvRegCanAct при отворен портал).
async function approverOf(repo: Repo, claims: TokenClaims, store: string): Promise<{ users: User[]; name: string; role: string | null }> {
  const [users, appr] = await Promise.all([repo.activeUsers(), repo.setting("revaluation_approvers")]);
  const regs = regionalsOf(users, store, parseApprovers(appr));
  const me = regs.find((r) => r.email === claims.email);
  if (!me) throw new HttpError(403, "not_approver", "Вече не си одобряващ за този обект — отвори портала");
  const u = users.find((x) => String(x.email || "").trim().toLowerCase() === claims.email);
  return { users, name: (u && u.display_name) || me.display_name || claims.email, role: u ? u.role : null };
}

async function canReturnNow(repo: Repo, opts: Opts, sub: Sub): Promise<{ ok: boolean; campaign: Campaign | null }> {
  const [c, flag] = await Promise.all([repo.getCampaign(sub.campaign_id), repo.setting("revaluation_stores")]);
  return { ok: campaignOpenNow(c, opts.nowMs) && storeOn(flag, sub.store_name), campaign: c };
}

// ── Операции ────────────────────────────────────────────────────────────────
async function opSendSubmit(repo: Repo, opts: Opts, b: Record<string, unknown>) {
  const sid = String(b.submission_id || "");
  const html = typeof b.html === "string" ? b.html : "";
  if (!sid) throw new HttpError(400, "bad_request", "Липсва submission_id");
  if (!html || html.length > HTML_MAX || html.indexOf(ACTIONS_MARKER) < 0) throw new HttpError(400, "bad_html", "Писмото е без маркера за бутоните");
  const sub = await repo.getSub(sid);
  if (!sub) throw new HttpError(404, "not_found", "Бланката не е намерена");
  const sat = normTs(sub.submitted_at);
  if (sub.status !== "submitted" || !sat) throw new HttpError(409, "not_submitted", "Бланката не чака одобрение");
  const age = opts.nowMs - Date.parse(sat);
  if (age > SEND_WINDOW_MS || age < -60_000) throw new HttpError(409, "too_late", "Бланката е подадена преди повече от 15 минути");
  const [users, appr] = await Promise.all([repo.activeUsers(), repo.setting("revaluation_approvers")]);
  const regs = regionalsOf(users, sub.store_name, parseApprovers(appr));
  if (!regs.length) throw new HttpError(400, "no_regional", "Обектът няма регионален / одобряващ");

  // Идемпотентност: маркерът се записва ПРЕДИ пращането; праща само този, чийто
  // маркер е най-ранният за (бланка, submitted_at). Втори опит → нищо.
  const storeNo = typeof b.store_no === "string" ? b.store_no.slice(0, 10) : "";
  const myId = await repo.audit({ event: RV_SENT_EVENT, user_email: null, user_role: "system", store_name: sub.store_name, success: true,
    details: { submission_id: sid, submitted_at: sat, recipients: regs.map((r) => r.email), store_no: storeNo } });
  const first = await repo.firstSentMarker(sid, sat);
  if (first !== myId) return { ok: true, already: true, sent: [], failed: [] };

  const subject = typeof b.subject === "string" && b.subject.trim() ? b.subject.trim().slice(0, SUBJECT_MAX) : "Преоценка · " + sub.store_name + " — чака одобрение";
  const sent: string[] = [], failed: string[] = [];
  for (const r of regs) {
    let ok = false;
    try {
      const tok = await signToken(opts.secret, { sid, email: r.email, sat }, Math.floor(opts.nowMs / 1000));
      ok = await repo.sendEmail([r.email], subject, html.split(ACTIONS_MARKER).join(actionsHtml(tok)));
    } catch (_) { ok = false; }
    (ok ? sent : failed).push(r.email);
  }
  if (!sent.length) throw new HttpError(502, "send_failed", "Писмата не тръгнаха", { failed });
  return { ok: true, already: false, sent, failed };
}

async function opView(repo: Repo, opts: Opts, b: Record<string, unknown>) {
  const { claims, sub } = await loadByToken(repo, opts, b.t);
  const ap = await approverOf(repo, claims, sub.store_name);
  const [items, ret, marker] = await Promise.all([repo.getItems(sub.id), canReturnNow(repo, opts, sub), repo.sentMarker(sub.id, claims.sat)]);
  let sumStd = 0, sumNew = 0, noPrice = 0;
  const rows = items.map((it) => {
    const std = it.std_price == null ? null : Number(it.std_price);
    const nw = it.proposed_price == null ? null : Number(it.proposed_price);
    if (std == null || nw == null || !isFinite(std) || !isFinite(nw)) noPrice++;
    else { const q = Number(it.qty) || 0; sumStd += q * std; sumNew += q * nw; }
    return {
      sap_code: it.sap_code, product_name: it.product_name, qty: it.qty, unit: sapUnit(it.unit), std_price: it.std_price,
      discount_pct: it.discount_pct, proposed_price: it.proposed_price, store_comment: it.store_comment,
      photos: (Array.isArray(it.photos) ? it.photos : []).filter((u) => /^https?:\/\//i.test(String(u))), repeat: isRepeat(it.sap_code),
    };
  });
  const r2 = (x: number) => Math.round(x * 100 + (x >= 0 ? 1e-7 : -1e-7)) / 100;
  const c = ret.campaign;
  return {
    ok: true, status: sub.status, approver: ap.name, can_return: ret.ok, return_no: ret.ok ? null : RV_RETURN_NO,
    sub: {
      store: sub.store_name, store_no: (marker && typeof marker.store_no === "string") ? marker.store_no : "",
      campaign: c ? { title: c.title, starts_on: c.starts_on, ends_on: c.ends_on } : null,
      submitted_by: sub.submitted_by, submitted_at: sub.submitted_at, submitted_text: fmtSofia(sub.submitted_at),
      default_pct: sub.default_pct != null ? sub.default_pct : (c ? c.default_pct : null), store_note: sub.store_note, no_items: !!sub.no_items,
    },
    items: rows, sums: { rows: rows.length, std: r2(sumStd), proposed: r2(sumNew), diff: r2(sumStd - sumNew), no_price: noPrice },
  };
}

async function writeAudit(repo: Repo, claims: TokenClaims, role: string | null, sub: Sub, action: string, extra: Record<string, unknown>) {
  try {
    await repo.audit({ event: RV_ACTION_EVENT, user_email: claims.email, user_role: role, store_name: sub.store_name, success: true,
      details: Object.assign({ submission_id: sub.id, action, source: "от имейл", submitted_at: claims.sat }, extra) });
  } catch (e) { console.error("audit_log: " + ((e as Error).message || e)); }
}

async function afterRace(repo: Repo, claims: TokenClaims, sid: string): Promise<never> {
  const now = await repo.getSub(sid);
  if (now) throw staleError(now, claims);
  throw new HttpError(404, "not_found", "Бланката не е намерена");
}

async function opApprove(repo: Repo, opts: Opts, b: Record<string, unknown>) {
  const { claims, sub } = await loadByToken(repo, opts, b.t);
  const ap = await approverOf(repo, claims, sub.store_name);
  const patch = { status: "approved", approved_at: new Date(opts.nowMs).toISOString(), approved_by: ap.name };
  const n = await repo.updateSubmitted(sub.id, sub.submitted_at as string, patch);
  if (n !== 1) return afterRace(repo, claims, sub.id);
  await writeAudit(repo, claims, ap.role, sub, "approve", {});
  // Известието — като rvNotifyApproved: групата 'revaluation', имейл + push.
  const c = await repo.getCampaign(sub.campaign_id).catch(() => null);
  const text = "Преоценка · " + sub.store_name + " · " + (c ? c.title : "") + ": одобрена от регионалния";
  const rec = groupUsers(ap.users);
  const notify = await notifyAll(repo, rec, text, text, "<p>" + esc(text) + "</p><p>Одобри: " + esc(ap.name) + " (от имейл)</p>");
  return { ok: true, result: "approved", by: ap.name, at: patch.approved_at, notify };
}

async function opReturn(repo: Repo, opts: Opts, b: Record<string, unknown>) {
  const note = typeof b.note === "string" ? b.note.trim() : "";
  if (!note) throw new HttpError(400, "note_required", "Напиши защо връщаш бланката — коментарът е задължителен");
  if (note.length > NOTE_MAX) throw new HttpError(400, "note_too_long", "Коментарът е твърде дълъг");
  const { claims, sub } = await loadByToken(repo, opts, b.t);
  const ap = await approverOf(repo, claims, sub.store_name);
  const ret = await canReturnNow(repo, opts, sub);
  if (!ret.ok) throw new HttpError(422, "return_not_allowed", RV_RETURN_NO);
  const at = new Date(opts.nowMs).toISOString();
  const patch = { status: "draft", no_items: false, return_note: note, returned_at: at, returned_by: ap.name, approved_at: null, approved_by: null };
  const n = await repo.updateSubmitted(sub.id, sub.submitted_at as string, patch);
  if (n !== 1) return afterRace(repo, claims, sub.id);
  await writeAudit(repo, claims, ap.role, sub, "return", { note });
  // Известието — като rvNotifyReturned: управителят и складът на обекта.
  const c = ret.campaign;
  const text = "Преоценка · " + sub.store_name + " · " + (c ? c.title : "") + ": върната за поправка";
  const html = "<p>" + esc(text) + "</p><p>Коментар: <b>" + esc(note) + "</b></p><p>Върна: " + esc(ap.name) +
    " (от имейл)</p><p>Поправи и подай пак в портала: Ревизии и преоценка → Преоценка.</p>";
  const notify = await notifyAll(repo, storeStaff(ap.users, sub.store_name), text, text + " — " + note, html);
  return { ok: true, result: "returned", by: ap.name, at, notify };
}

async function notifyAll(repo: Repo, rec: User[], subject: string, pushText: string, html: string) {
  const names = rec.map((u) => u.display_name).filter((x): x is string => !!x);
  const emails = rec.map((u) => u.email).filter((x): x is string => !!x);
  const [push, email] = await Promise.all([
    names.length ? repo.sendPush(names, "Преоценка", pushText).catch(() => false) : Promise.resolve(false),
    emails.length ? repo.sendEmail(emails, subject, html).catch(() => false) : Promise.resolve(false),
  ]);
  return { recipients: rec.length, push, email };
}

export async function handleRevaluation(req: Request, makeRepo: () => Repo, opts: () => Opts): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { ok: false, reason: "method", message: "Само POST" });
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch (_) { return json(400, { ok: false, reason: "bad_json", message: "Невалидно тяло" }); }
  if (!b || typeof b !== "object") return json(400, { ok: false, reason: "bad_json", message: "Невалидно тяло" });
  try {
    const o = opts();
    if (!o.secret || o.secret.length < 32) return json(503, { ok: false, reason: "not_configured", message: "Функцията не е настроена (REVAL_ACTION_SECRET)" });
    const repo = makeRepo();
    let out: unknown;
    if (b.op === "send_submit") out = await opSendSubmit(repo, o, b);
    else if (b.op === "view") out = await opView(repo, o, b);
    else if (b.op === "approve") out = await opApprove(repo, o, b);
    else if (b.op === "return") out = await opReturn(repo, o, b);
    else throw new HttpError(400, "bad_op", "Непозната операция");
    return json(200, out);
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, Object.assign({ ok: false, reason: e.reason, message: e.message }, e.extra));
    console.error("revaluation-action: " + ((e as Error).stack || e));
    return json(500, { ok: false, reason: "server", message: "Грешка на сървъра — опитай пак или отвори портала" });
  }
}
