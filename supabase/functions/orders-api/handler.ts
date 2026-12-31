// supabase/functions/orders-api/handler.ts
// Транспорт — четене на transport_orders през подписания пропуск (Д1, етап 1а,
// 27.12.2026). Описът: claude/klienti-opis-2026-12.md (T1 и T2).
//
// Ред на всяка заявка: пропуск (verifySession) → потребителят от users по
// имейла от пропуска → обхват (resolveScope) → действие. Ролята и обектът
// НИКОГА не идват от тялото.
//
// Обхватът е огледало на shared.js (isGlobal / assignedStores / storeQ), НЕ на
// kasa-api: тук и admin със списък вижда само списъка си.
//
// Действия (само четене; transport_orders, а bell — и id от client_orders):
//   transport_list                    — всички редове в обхвата (loadTransport)
//   transport_day {store, day, by}    — денят за един обект (checkTransportConflict)
//   transport_week {from, to}         — седмицата в Календара, без отказаните (loadCalendar)
//   transport_history {from, to, store?} — „История“: date в периода (runHistorySearch)
//   transport_link {store}            — последните 300 за автодовършването на трансфера,
//                                       само LINK_COLS (tfLoadLinkOptions)
// Последните три (29.12.2026, T7 / T8 / T11) не излизат от обхвата на
// transport_list: чужд обект → 403.
//   bell                              — само id-тата за звънеца (checkNewOrders, T9;
//                                       31.12.2026): t — transport_orders в обхвата на
//                                       transport_list; c — client_orders, които
//                                       потребителят изпълнява (fulfillerNames), без
//                                       подадените от него; без такава роля → c: null.
//                                       Паднала част → null + partial_t / partial_c,
//                                       НИКОГА [] или половин списък.
import { verifySession } from "../_shared/session.ts";

export type User = {
  email: string; role: string; store_name: string | null;
  assigned_stores: string[] | string | null; active: boolean | null;
  co_fulfiller?: boolean | null;                    // false = Отдел внос, не изпълнява към ЦО
};
export type Row = Record<string, unknown>;
export type Query = {
  stores: string[] | "all";                         // "all" = без филтър по обект
  day?: { by: "delivery" | "date"; day: string };
  week?: { from: string; to: string };              // по delivery, без delivery — по date
  dates?: { from: string; to: string };             // по date
  skipRefused?: boolean;
  cols?: string;                                    // без него — всички колони
  order?: "date";                                   // date asc, id asc; без него — created_at desc, id desc
  limit?: number;                                   // под PAGE → една страница
};
export interface Repo {
  getUserByEmail(email: string): Promise<User | null>;
  // Една страница от най-много PAGE (или q.limit) реда. Грешка → хвърля.
  page(q: Query, offset: number): Promise<Row[]>;
  // client_orders, само id: fulfiller ∈ names И store_name ∉ names. До PAGE реда.
  clientBellPage(names: string[], offset: number): Promise<Row[]>;
}
export type Scope = { global: boolean; stores: string[] | "all" };

export const PAGE = 1000;       // PostgREST реже на 1000 без грешка
export const PAGE_MAX = 200;    // предпазител; отвъд → непълно, не безкраен цикъл
export const MAX_RANGE_DAYS = 400;
export const LINK_COLS = "id,date,customer_name,address";
export const LINK_LIMIT = 300;
export const GLOBAL_ROLES = ["admin", "accounting", "logistics"];
// Копия от shared.js (CENTRAL_OFFICE, LOGISTICS_WAREHOUSES).
export const CENTRAL_OFFICE = "Централен офис";
export const LOGISTICS_WAREHOUSES = ["Логистичен склад Добрич", "Логистичен склад Търговище"];

export class HttpError extends Error {
  constructor(public status: number, public reason: string, message: string) { super(message); }
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

// Като assignedStores(): масив или текст '{a,"b c"}'; без списък → null (= всички).
// Непразен списък с празни имена НЕ става „всички“ — обхватът не се разширява.
export function assignedList(v: User["assigned_stores"]): string[] | null {
  if (Array.isArray(v)) return v.length ? v.map(String) : null;
  if (typeof v === "string" && v.length > 2) {
    return v.replace(/^{|}$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
  }
  return null;
}
export function resolveScope(u: User): Scope {
  if (GLOBAL_ROLES.indexOf(u.role) < 0) return { global: false, stores: u.store_name ? [u.store_name] : [] };
  return { global: true, stores: assignedList(u.assigned_stores) || "all" };
}
// Огледало на coMyFulfillerNames() в client-orders.js — редът на клоновете е същият.
export function fulfillerNames(u: User): string[] {
  const store = u.store_name || "";
  if (store.trim().toLowerCase() === CENTRAL_OFFICE.toLowerCase()) {
    return u.role === "supply" && u.co_fulfiller !== false ? [CENTRAL_OFFICE] : [];
  }
  if (LOGISTICS_WAREHOUSES.indexOf(store) >= 0) return [store];
  return GLOBAL_ROLES.indexOf(u.role) < 0 && store ? [store] : [];
}

function needDay(v: unknown): string {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const d = new Date(v + "T00:00:00Z");
    if (!isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v) return v;
  }
  throw new HttpError(400, "bad_request", "Невалидна дата.");
}

function needRange(body: Row): { from: string; to: string } {
  const from = needDay(body.from), to = needDay(body.to);
  if (from > to) throw new HttpError(400, "bad_request", "Началната дата е след крайната.");
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > MAX_RANGE_DAYS) throw new HttpError(400, "range_too_long", "Периодът е над " + MAX_RANGE_DAYS + " дни.");
  return { from, to };
}
// Обект от тялото — само ако е в обхвата на transport_list.
function needStoreInScope(sc: Scope, v: unknown): string {
  if (typeof v !== "string" || !v) throw new HttpError(400, "bad_request", "Липсва обект.");
  if (sc.stores !== "all" && sc.stores.indexOf(v) < 0) throw new HttpError(403, "forbidden_store", "Нямате достъп до този обект.");
  return v;
}

// Всички страници. Провал по средата → прочетеното + partial, никога тихо рязане.
function readAll(repo: Repo, q: Query): Promise<{ rows: Row[]; partial: boolean }> {
  if (q.stores !== "all" && !q.stores.length) return Promise.resolve({ rows: [], partial: false });
  return readPages((offset) => repo.page(q, offset));
}
async function readPages(get: (offset: number) => Promise<Row[]>): Promise<{ rows: Row[]; partial: boolean }> {
  const rows: Row[] = [];
  for (let n = 0; n < PAGE_MAX; n++) {
    let page: Row[];
    try { page = await get(n * PAGE); }
    catch (e) { console.error("orders-api: страница " + n + " —", e); return { rows, partial: true }; }
    for (const r of page) rows.push(r);
    if (page.length < PAGE) return { rows, partial: false };
  }
  console.error("orders-api: над " + PAGE_MAX * PAGE + " реда");
  return { rows, partial: true };
}

function buildQuery(sc: Scope, body: Row): Query {
  if (body.action === "transport_list") return { stores: sc.stores };
  if (body.action === "transport_day") {
    const store = body.store;
    if (typeof store !== "string" || !store) throw new HttpError(400, "bad_request", "Липсва обект.");
    if (body.by !== "delivery" && body.by !== "date") throw new HttpError(400, "bad_request", "Невалидно поле за деня.");
    const day = needDay(body.day);
    // Глобалният избира от всички обекти във формата (openTransportModal), затова
    // тук списъкът му не го ограничава; останалите — само своя обект.
    if (!sc.global && sc.stores.indexOf(store) < 0) throw new HttpError(403, "forbidden_store", "Нямате достъп до този обект.");
    return { stores: [store], day: { by: body.by, day } };
  }
  if (body.action === "transport_week") return { stores: sc.stores, week: needRange(body), skipRefused: true, order: "date" };
  if (body.action === "transport_history") {
    const dates = needRange(body);
    const one = body.store !== undefined && body.store !== null;
    return { stores: one ? [needStoreInScope(sc, body.store)] : sc.stores, dates };
  }
  if (body.action === "transport_link") return { stores: [needStoreInScope(sc, body.store)], cols: LINK_COLS, limit: LINK_LIMIT };
  throw new HttpError(400, "bad_request", "Непознато действие.");
}

async function bell(repo: Repo, user: User): Promise<Response> {
  const t0 = Date.now(), names = fulfillerNames(user);
  const [t, c] = await Promise.all([
    readAll(repo, { stores: resolveScope(user).stores, cols: "id" }),
    names.length ? readPages((offset) => repo.clientBellPage(names, offset)) : null,
  ]);
  const ids = (r: { rows: Row[]; partial: boolean } | null) => r && !r.partial ? r.rows.map((x) => x.id) : null;
  const out: Row = { ok: true, t: ids(t), c: ids(c) };
  if (t.partial) out.partial_t = true;
  if (c && c.partial) out.partial_c = true;
  const n = (v: unknown) => Array.isArray(v) ? v.length : null;
  console.log(JSON.stringify({ orders_api: "bell", role: user.role, t: n(out.t), c: n(out.c), partial_t: t.partial, partial_c: !!c && c.partial, ms: Date.now() - t0 }));
  // Паднало е всичко питано — провал, както при останалите действия.
  if (t.partial && (!c || c.partial)) return json({ ...out, ok: false, partial: true, reason: "partial", message: "Четенето прекъсна." }, 500);
  return json(out, 200);
}

export async function handleOrders(req: Request, getRepo: () => Repo, now?: number): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ ok: false, message: "Method not allowed" }, 405);
  let body: Row;
  try { body = await req.json(); } catch { body = null as unknown as Row; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400);

  // Пропускът — преди базата.
  const sess = await verifySession(body.session, now);
  if (!sess) return json({ ok: false, reason: "session_expired", message: "Сесията е изтекла — влез отново." }, 401);

  try {
    const repo = getRepo();
    const user = await repo.getUserByEmail(String(sess.email || ""));
    if (!user || user.active === false) return json({ ok: false, reason: "forbidden", message: "Потребителят не е намерен или е неактивен." }, 403);
    if (body.action === "bell") return await bell(repo, user);
    const t0 = Date.now();
    const r = await readAll(repo, buildQuery(resolveScope(user), body));
    // За мерене на пилота (function_logs): без лични данни.
    console.log(JSON.stringify({ orders_api: body.action, role: user.role, rows: r.rows.length, partial: r.partial, ms: Date.now() - t0 }));
    if (r.partial) return json({ ok: false, partial: true, reason: "partial", message: "Четенето прекъсна — данните са непълни.", rows: r.rows }, 500);
    return json({ ok: true, rows: r.rows }, 200);
  } catch (e) {
    if (e instanceof HttpError) return json({ ok: false, reason: e.reason, message: e.message }, e.status);
    console.error("orders-api error:", e);
    return json({ ok: false, reason: "internal", message: "Вътрешна грешка." }, 500);
  }
}
