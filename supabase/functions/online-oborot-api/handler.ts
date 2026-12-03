// supabase/functions/online-oborot-api/handler.ts
// Оборотът на онлайн магазина (сесия online-oborot-1, етап 1, 03.12.2026) —
// единственият път до таблицата online_turnover. anon/authenticated нямат
// права върху нея (online-oborot-schema.sql); браузърът не я чете през REST.
//
// Ред на всяка заявка: пропуск (verifySession) → потребителят от users по uid
// (ролята, активността и групите — в момента, не от 12-часовия пропуск) →
// право (canAccess) → действие. От тялото НЕ се взема нищо, което дава права.
//
// Право (решение на Тенчо 03.12.2026): активен admin ИЛИ група 'online_oborot'
// в users.notify_groups. Списъкът е тук в кода, не в app_settings (той се чете
// публично). Онлайн магазинът не е обект — няма store_name.
//
// Действия: me → list {from,to} → save {date, fields} (нов ден; заета дата →
// 409) → edit {id, fields} (вече записан ден ≤ днес). Събота / неделя и бъдещ
// ден → 400 (при save). Проверката на числата — oorValidate (копие в
// rule.js, синхрон с online-oborot.js). Одит — created_by/at, updated_by/at;
// audit_log — не (чете се с публичния ключ).
import { verifySession } from "../_shared/session.ts";
// @ts-ignore — обикновен JS модул (копие от online-oborot.js), без типове.
import { oorValidate } from "./rule.js";

// ── Типове ────────────────────────────────────────────────────────────────
export type User = {
  id: string; email: string; display_name: string | null; role: string;
  active: boolean | null; notify_groups: string[] | string | null;
};
export type Row = Record<string, unknown>;
export type WriteResult = Row | "conflict" | "check" | null;   // null = няма такъв ред (edit)
export interface Repo {
  getUser(id: string): Promise<User | null>;
  // [from, to] включително, подредено по дата; най-много cap+1 реда.
  list(from: string, to: string, cap: number): Promise<Row[]>;
  getById(id: string): Promise<Row | null>;
  insert(row: Row): Promise<WriteResult>;
  update(id: string, patch: Row): Promise<WriteResult>;
}

export class HttpError extends Error {
  constructor(public status: number, public reason: string, message: string) { super(message); }
}

// ── Константи ─────────────────────────────────────────────────────────────
export const ACCESS_GROUP = "online_oborot";
export const ACCESS_ROLES = ["admin"];
export const ACTIONS = ["me", "list", "save", "edit"];
// Полетата от тялото — бял списък. date, currency, created_by/at, updated_by/at,
// id се слагат от сървъра.
export const FIELDS = ["turnover", "invoices", "ki_returns_cod", "refused_cod", "unconfirmed", "complaints", "note"];
export const CURRENCY = "EUR";             // новите записи; BGN — само историята (2025)
export const MAX_RANGE_DAYS = 800;         // две години + — за сравнение по месеци в Excel
export const ROW_CAP = 900;                // 800 дни; repo връща до cap+1 ≤ 1000 (таванът на PostgREST)
export const TAKEN = "За тази дата вече има въведен оборот — редактирай реда в списъка.";
export const FORBIDDEN = "Нямате достъп до оборота на онлайн магазина.";

// ── Право ─────────────────────────────────────────────────────────────────
export function groupsOf(v: User["notify_groups"]): string[] {
  if (Array.isArray(v)) return v.map((s) => String(s).trim()).filter(Boolean);
  if (typeof v === "string" && v.length > 2) {
    return v.replace(/^{|}$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean);
  }
  return [];
}
export function canAccess(u: User | null): { admin: boolean; group: boolean } | null {
  if (!u || u.active !== true) return null;
  const admin = ACCESS_ROLES.indexOf(u.role) >= 0;
  const group = groupsOf(u.notify_groups).indexOf(ACCESS_GROUP) >= 0;
  return admin || group ? { admin, group } : null;
}

// ── Дати ──────────────────────────────────────────────────────────────────
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function needDate(v: unknown, name: string): string {
  if (typeof v !== "string" || !ISO.test(v)) throw new HttpError(400, "bad_request", "Невалидна дата (" + name + ", ГГГГ-ММ-ДД).");
  const d = new Date(v + "T00:00:00Z");
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new HttpError(400, "bad_request", "Невалидна дата (" + name + ").");
  return v;
}
// Днешният ден по българско време — решава сървърът, не браузърът. now — мс.
export function sofiaToday(nowMs: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowMs));
}
export function isWeekend(iso: string): boolean {
  const wd = new Date(iso + "T00:00:00Z").getUTCDay();
  return wd === 0 || wd === 6;
}
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Полетата: бял списък, после правилото (копие). Ключ извън списъка → 400.
export function needFields(v: unknown): Row {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "bad_request", "Невалидни полета.");
  const extra = Object.keys(v as Row).filter((k) => FIELDS.indexOf(k) < 0);
  if (extra.length) throw new HttpError(400, "bad_request", "Непозволено поле: " + extra.join(", ") + ".");
  const r = oorValidate(v) as { ok: boolean; error?: string; row?: Row };
  if (!r.ok || !r.row) throw new HttpError(400, "invalid_numbers", String(r.error || "Невалидни числа."));
  return r.row;
}
function writeFail(r: WriteResult): never {
  if (r === "conflict") throw new HttpError(409, "conflict", TAKEN);
  if (r === "check") throw new HttpError(400, "invalid_numbers", "Базата отказа числата — провери ги.");
  throw new HttpError(404, "not_found", "Няма такъв ред.");
}

// ── Действия ──────────────────────────────────────────────────────────────
export async function dispatch(repo: Repo, u: User, acc: { admin: boolean; group: boolean }, b: Row, nowMs: number): Promise<Row> {
  const action = String(b.action || "");
  if (ACTIONS.indexOf(action) < 0) throw new HttpError(400, "bad_action", "Непознато действие.");
  const today = sofiaToday(nowMs);
  const name = String(u.display_name || u.email || "");

  switch (action) {
    case "me":
      return { admin: acc.admin, group: acc.group, name, today, currency: CURRENCY };

    case "list": {
      const from = needDate(b.from, "from");
      const to = needDate(b.to, "to");
      if (from > to) throw new HttpError(400, "bad_request", "Началото е след края.");
      if (daysBetween(from, to) > MAX_RANGE_DAYS) throw new HttpError(400, "range_too_long", "Периодът е над " + MAX_RANGE_DAYS + " дни.");
      const rows = await repo.list(from, to, ROW_CAP);
      if (rows.length > ROW_CAP) throw new HttpError(413, "too_many", "Твърде много редове — избери по-къс период.");
      return { from, to, today, rows };
    }

    case "save": {
      const date = needDate(b.date, "date");
      if (date > today) throw new HttpError(400, "future", "Не може за бъдещ ден.");
      if (isWeekend(date)) throw new HttpError(400, "weekend", "Събота и неделя не се въвеждат.");
      const f = needFields(b.fields);
      const r = await repo.insert(Object.assign({}, f, { date, currency: CURRENCY, created_by: name }));
      if (!r || typeof r !== "object") writeFail(r);
      return { row: r };
    }

    case "edit": {
      if (typeof b.id !== "string" || !UUID.test(b.id)) throw new HttpError(400, "bad_request", "Невалиден идентификатор (id).");
      const f = needFields(b.fields);
      const cur = await repo.getById(b.id);
      if (!cur) throw new HttpError(404, "not_found", "Няма такъв ред.");
      if (String(cur.date) > today) throw new HttpError(400, "future", "Не може за бъдещ ден.");
      const r = await repo.update(b.id, Object.assign({}, f, { updated_by: name, updated_at: new Date(nowMs).toISOString() }));
      if (!r || typeof r !== "object") writeFail(r);
      return { row: r };
    }
  }
  throw new HttpError(400, "bad_action", "Непознато действие.");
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
function isObj(v: unknown): v is Row {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

// nowMs — само за тестовете (по подразбиране Date.now()).
export async function handleOnlineOborot(req: Request, getRepo: () => Repo, nowMs?: number): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ ok: false, message: "Method not allowed" }, 405);
  let body: unknown;
  try { body = await req.json(); } catch { return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400); }
  if (!isObj(body)) return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400);

  const now = nowMs ?? Date.now();
  const sess = await verifySession(body.session, Math.floor(now / 1000));
  if (!sess) return json({ ok: false, reason: "session_expired", message: "Сесията е изтекла — влез отново." }, 401);

  try {
    const repo = getRepo();
    const u = await repo.getUser(sess.uid);
    const acc = canAccess(u);
    if (!u || !acc) return json({ ok: false, reason: "forbidden", message: FORBIDDEN }, 403);
    const data = await dispatch(repo, u, acc, body, now);
    if (body.action === "save" || body.action === "edit") {
      // В лога — само кой и коя дата, без числата.
      const r = (data.row || {}) as Row;
      console.log(JSON.stringify({ online_oborot: body.action, uid: u.id, date: r.date }));
    }
    return json(Object.assign({ ok: true }, data), 200);
  } catch (e) {
    if (e instanceof HttpError) return json({ ok: false, reason: e.reason, message: e.message }, e.status);
    console.error("online-oborot-api error:", e);
    return json({ ok: false, reason: "internal", message: "Вътрешна грешка." }, 500);
  }
}
