// supabase/functions/spravochnici-api/handler.ts
// Справочниците (етап С1, сесия spravochnici-s1, 09.12.2026) — единственият
// път за ЗАПИС в 7 таблици: order_restrictions, bulletin_promotions и петте
// warranty_* (templates, brands, subcategories, entries, service_locations).
// Проектът: claude/spravochnici-razliki-dizajn.md (т.4, решения 1–11 от 09.12).
// Четенето остава с публичния ключ (решение 2) — тук няма list.
//
// Ред на всяка заявка: пропуск (verifySession) → потребителят от users по uid
// (ролята и активността — в момента, не от 12-часовия пропуск) → право на
// действието → бял списък на полетата → запис. От тялото НЕ се взема нищо,
// което дава права; кой (created_by) и кога (updated_at) — от сървъра.
//
// Права — точно както бутоните днес:
//   restriction_*           — admin (admin.js: картата е само за notifIsAdmin)
//   promo_*                 — admin, accounting (bulletin.js canEdit)
//   ref_*                   — admin, accounting (reference.js canEditRef)
// audit_log — само при триене (решение 6): restriction_delete,
// promo_deactivate („✕ Изтрий“ на промоцията — меко триене), ref_name_delete,
// ref_entry_delete.
//
// Правила, пренесени 1:1 от браузъра (там остават и като първа проверка):
//   • забрана: поне един обект; начало и край задължителни; край ≥ начало;
//   • промоция: заглавие; начало и край; край ≥ начало; удължаване — новият
//     край ≥ началото на промоцията (сървърът чете началото от базата);
//   • марка / подкатегория: името не е празно; триене — отказ, ако се ползва в
//     гаранционен запис или (марка) в сервизна точка — същият текст като
//     refDeletePrompt; FK е ON DELETE CASCADE, затова проверката е тук;
//   • гаранционен запис: марка и поне една подкатегория (при редакция — точно
//     една); до 10 въпроса; няколко подкатегории → ЕДНА заявка (всичко или
//     нищо — уникалността марка × подкатегория пада цялата);
//   • сервизни точки: празен ред (без име, тел., имейл, лице) се пропуска;
//     обектите — списъкът REF_STORES от reference.js;
//   • бланка: label не е празен; sectors — null или непразен масив от
//     REF_SECTORS в техния ред (браузърът никога не праща []).
import { verifySession } from "../_shared/session.ts";

// ── Типове ────────────────────────────────────────────────────────────────
export type User = { id: string; email: string; display_name: string | null; role: string; active: boolean | null };
export type Row = Record<string, unknown>;
export type AuditEntry = { event: string; user_email: string; user_role: string; store_name: string | null; details: Record<string, unknown> };
// "conflict" = уникалност (23505); "fk" = чужд ключ (23503); "check" = 23514 / 22P02.
export type WriteFail = "conflict" | "fk" | "check";
export interface Repo {
  getUser(id: string): Promise<User | null>;
  getById(table: string, id: string | number): Promise<Row | null>;
  listBy(table: string, col: string, val: string | number): Promise<Row[]>;
  count(table: string, col: string, val: string | number): Promise<number>;
  // Една INSERT заявка за всички редове — или всички, или нищо.
  insert(table: string, rows: Row[]): Promise<Row[] | WriteFail>;
  // Брой засегнати редове (0 = няма такъв id).
  update(table: string, id: string | number, patch: Row): Promise<number | WriteFail>;
  remove(table: string, id: string | number): Promise<number | WriteFail>;
  audit(e: AuditEntry): Promise<void>;
}

export class HttpError extends Error {
  constructor(public status: number, public reason: string, message: string) { super(message); }
}

// ── Константи ─────────────────────────────────────────────────────────────
export const T = {
  restr: "order_restrictions", promo: "bulletin_promotions", tpl: "warranty_templates",
  brand: "warranty_brands", subcat: "warranty_subcategories", entry: "warranty_entries", loc: "warranty_service_locations",
};
export const ACTION_ROLES: Record<string, string[]> = {
  restriction_save: ["admin"], restriction_toggle: ["admin"], restriction_delete: ["admin"],
  promo_save: ["admin", "accounting"], promo_deactivate: ["admin", "accounting"], promo_extend: ["admin", "accounting"],
  ref_name_save: ["admin", "accounting"], ref_name_delete: ["admin", "accounting"],
  ref_entry_save: ["admin", "accounting"], ref_entry_delete: ["admin", "accounting"],
  ref_locations_save: ["admin", "accounting"], ref_template_save: ["admin", "accounting"],
};
export const ACTIONS = Object.keys(ACTION_ROLES);
// Ключовете на тялото за всяко действие (освен action и session) — бял списък.
export const BODY_KEYS: Record<string, string[]> = {
  restriction_save: ["fields"], restriction_toggle: ["id", "active"], restriction_delete: ["id"],
  promo_save: ["id", "fields"], promo_deactivate: ["id"], promo_extend: ["id", "end_date"],
  ref_name_save: ["kind", "id", "name"], ref_name_delete: ["kind", "id"],
  ref_entry_save: ["id", "brand_id", "subcategory_ids", "fields"], ref_entry_delete: ["id"],
  ref_locations_save: ["brand_id", "rows"], ref_template_save: ["id", "fields"],
};
export const RESTR_FIELDS = ["restricted_stores", "start_date", "end_date", "note"];
export const PROMO_FIELDS = ["title", "description", "department", "start_date", "end_date"];
export const ENTRY_FIELDS = [
  "warranty_period", "covers", "exclusions", "claim_deadline", "service_type", "service_scope_foreign",
  "service_name", "service_address", "service_phone", "service_email", "service_contact_person",
  "coverage_scope", "coverage_regions", "working_hours", "handover_instructions",
  "replacement_product", "replacement_note", "handover_method", "required_documents",
  "notification_method", "claim_handling", "service_location", "internal_notes",
  "question_1", "question_2", "question_3", "question_4", "question_5",
  "question_6", "question_7", "question_8", "question_9", "question_10",
];
export const LOC_FIELDS = ["store_name", "service_name", "phone", "email", "contact_person"];
export const TPL_FIELDS = ["label", "sectors"];
// Копие от reference.js (REF_STORES, REF_SECTORS) — синхрон в tests/spravochnici-s1.test.js.
export const REF_STORES = ["Враца", "Габрово", "Гоце Делчев", "Добрич", "Дупница", "Карлово", "Козлодуй",
  "Кърджали", "Монтана", "Петрич", "Пирдоп", "Раднево", "Севлиево", "Силистра", "Сливен",
  "Троян", "Търговище", "Шумен", "Резервен 1", "Резервен 2", "Резервен 3", "Резервен 4", "Резервен 5"];
export const REF_SECTORS = ["Машини", "Градина", "Осветление", "Бои", "Строителство", "Баня",
  "Дом. потреби и текстил", "Интериор и декорация"];
export const MAX_TEXT = 20000;
export const MAX_SUBCATS = 2000;          // подкатегориите са ~1 070
export const FORBIDDEN = "Нямате право за това действие.";

// ── Проверки на входа ─────────────────────────────────────────────────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const bad = (m: string) => new HttpError(400, "bad_request", m);

function isObj(v: unknown): v is Row { return !!v && typeof v === "object" && !Array.isArray(v); }
export function needUuid(v: unknown): string {
  if (typeof v !== "string" || !UUID.test(v)) throw bad("Невалиден идентификатор (id).");
  return v;
}
export function needBigId(v: unknown, name = "id"): number {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) throw bad("Невалиден идентификатор (" + name + ").");
  return n;
}
export function needDate(v: unknown, msg: string): string {
  if (typeof v !== "string" || !ISO.test(v)) throw bad(msg);
  const d = new Date(v + "T00:00:00Z");
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw bad(msg);
  return v;
}
function text(v: unknown, name: string): string {
  if (v === null || v === undefined) return "";
  if (typeof v !== "string") throw bad("Невалидно поле: " + name + ".");
  if (v.length > MAX_TEXT) throw bad("Твърде дълго поле: " + name + ".");
  return v;
}
// Обект с полета: ключ извън списъка → 400 „Непозволено поле“.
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
function failOf(r: WriteFail, conflictMsg: string): never {
  if (r === "conflict") throw new HttpError(409, "conflict", conflictMsg);
  if (r === "fk") throw new HttpError(409, "in_use", "Записът е свързан с други данни и не може да бъде променен.");
  throw new HttpError(400, "check", "Базата отказа стойностите — провери ги.");
}
function notFound(): never { throw new HttpError(404, "not_found", "Няма такъв запис — презареди страницата."); }

// Текстът на refDeletePrompt (reference.js), буква по буква.
export function inUseMessage(entryCount: number, locCount: number): string {
  const parts: string[] = [];
  if (entryCount) parts.push(entryCount + " гаранционен запис(" + (entryCount === 1 ? "" : "а") + ")");
  if (locCount) parts.push(locCount + " сервизна точка/и");
  return "⚠️ Не може да се изтрие — използва се в " + parts.join(" и ") + ". Изтрий ги първо.";
}

// ── Действия ──────────────────────────────────────────────────────────────
export async function dispatch(repo: Repo, u: User, b: Row, nowMs: number): Promise<Row> {
  const action = String(b.action || "");
  if (ACTIONS.indexOf(action) < 0) throw new HttpError(400, "bad_action", "Непознато действие.");
  if (ACTION_ROLES[action].indexOf(u.role) < 0) throw new HttpError(403, "forbidden", FORBIDDEN);
  checkBodyKeys(action, b);
  const name = String(u.display_name || u.email || "");
  const audit = (event: string, details: Record<string, unknown>) =>
    auditSafe(repo, { event, user_email: u.email, user_role: u.role, store_name: null, details });

  switch (action) {
    // ── Забрана на клиентски заявки (S1–S3) ──
    case "restriction_save": {
      const f = pick(b.fields, RESTR_FIELDS);
      const st = f.restricted_stores;
      if (!Array.isArray(st) || !st.length) throw bad("Избери поне един склад/ЦО");
      if (st.some((s) => typeof s !== "string" || !s.trim() || s.length > 200)) throw bad("Невалиден склад/ЦО.");
      if (!f.start_date || !f.end_date) throw bad("Задай начална и крайна дата");
      const start = needDate(f.start_date, "Невалидна начална дата.");
      const end = needDate(f.end_date, "Невалидна крайна дата.");
      if (end < start) throw bad("Крайната дата трябва да е след началната");
      const r = await repo.insert(T.restr, [{ restricted_stores: st, start_date: start, end_date: end,
        note: text(f.note, "note").trim(), active: true, created_by: name }]);
      if (!Array.isArray(r)) failOf(r, "Такава забрана вече има.");
      return { row: r[0] || null };
    }
    case "restriction_toggle": {
      const id = needUuid(b.id);
      if (typeof b.active !== "boolean") throw bad("Невалидно поле: active.");
      const r = await repo.update(T.restr, id, { active: b.active });
      if (typeof r !== "number") failOf(r, "");
      if (!r) notFound();
      return { count: r };
    }
    case "restriction_delete": {
      const id = needUuid(b.id);
      const cur = await repo.getById(T.restr, id);
      if (!cur) notFound();
      const r = await repo.remove(T.restr, id);
      if (typeof r !== "number") failOf(r, "");
      if (!r) notFound();
      await audit("spr_restriction_delete", { id, restricted_stores: cur.restricted_stores, start_date: cur.start_date, end_date: cur.end_date });
      return { count: r };
    }

    // ── Промоции (S8–S10) ──
    case "promo_save": {
      const f = pick(b.fields, PROMO_FIELDS);
      const title = text(f.title, "title").trim();
      if (!title) throw bad("Въведи заглавие");
      if (!f.start_date || !f.end_date) throw bad("Въведи начална и крайна дата");
      const start = needDate(f.start_date, "Невалидна начална дата.");
      const end = needDate(f.end_date, "Невалидна крайна дата.");
      if (end < start) throw bad("Крайната дата трябва да е след началната");
      const dept = text(f.department, "department");
      if (!dept || dept.length > 50) throw bad("Невалиден отдел.");
      const data: Row = { title, description: text(f.description, "description"), department: dept, start_date: start, end_date: end };
      if (b.id !== undefined && b.id !== null && b.id !== "") {
        const id = needBigId(b.id);
        const r = await repo.update(T.promo, id, data);
        if (typeof r !== "number") failOf(r, "");
        if (!r) notFound();
        return { count: r };
      }
      const r = await repo.insert(T.promo, [Object.assign({ active: true, created_by: name }, data)]);
      if (!Array.isArray(r)) failOf(r, "Такава промоция вече има.");
      return { row: r[0] || null };
    }
    case "promo_deactivate": {
      const id = needBigId(b.id);
      const cur = await repo.getById(T.promo, id);
      if (!cur) notFound();
      const r = await repo.update(T.promo, id, { active: false });
      if (typeof r !== "number") failOf(r, "");
      if (!r) notFound();
      await audit("spr_promo_delete", { id, title: cur.title, start_date: cur.start_date, end_date: cur.end_date });
      return { count: r };
    }
    case "promo_extend": {
      const id = needBigId(b.id);
      if (!b.end_date) throw bad("Въведи дата");
      const end = needDate(b.end_date, "Невалидна дата.");
      const cur = await repo.getById(T.promo, id);
      if (!cur) notFound();
      if (end < String(cur.start_date).slice(0, 10)) throw bad("Датата трябва да е след началото на промоцията");
      const r = await repo.update(T.promo, id, { end_date: end });
      if (typeof r !== "number") failOf(r, "");
      if (!r) notFound();
      return { count: r };
    }

    // ── Марка / подкатегория (S13–S15) ──
    case "ref_name_save": {
      const table = kindTable(b.kind);
      const nm = text(b.name, "name").trim();
      if (!nm) throw bad("Въведи име");
      if (b.id !== undefined && b.id !== null && b.id !== "") {
        const id = needBigId(b.id);
        const r = await repo.update(table, id, { name: nm });
        if (typeof r !== "number") failOf(r, "Грешка при запис (възможно е името вече да съществува)");
        if (!r) notFound();
        return { count: r };
      }
      const r = await repo.insert(table, [{ name: nm }]);
      if (!Array.isArray(r)) failOf(r, "Грешка (възможно е да съществува вече)");
      return { row: r[0] || null };
    }
    case "ref_name_delete": {
      const table = kindTable(b.kind);
      const id = needBigId(b.id);
      const cur = await repo.getById(table, id);
      if (!cur) notFound();
      const isBrand = table === T.brand;
      const entries = await repo.count(T.entry, isBrand ? "brand_id" : "subcategory_id", id);
      const locs = isBrand ? await repo.count(T.loc, "brand_id", id) : 0;
      if (entries + locs > 0) throw new HttpError(409, "in_use", inUseMessage(entries, locs));
      const r = await repo.remove(table, id);
      if (typeof r !== "number") failOf(r, "");
      if (!r) notFound();
      await audit("spr_ref_name_delete", { kind: b.kind, id, name: cur.name });
      return { count: r };
    }

    // ── Гаранционен запис (S16–S17) ──
    case "ref_entry_save": {
      const brand = needBigId(b.brand_id, "brand_id");
      const f = pick(b.fields, ENTRY_FIELDS);
      const data: Row = {};
      for (const k of Object.keys(f)) data[k] = text(f[k], k);
      const ids = b.subcategory_ids;
      if (!Array.isArray(ids) || !ids.length || ids.length > MAX_SUBCATS) throw bad("Избери марка и поне 1 под-категория");
      const subs = ids.map((x) => needBigId(x, "subcategory_ids"));
      if (new Set(subs).size !== subs.length) throw bad("Подкатегорията е избрана два пъти.");
      data.brand_id = brand;
      data.updated_at = new Date(nowMs).toISOString();
      if (b.id !== undefined && b.id !== null && b.id !== "") {
        const id = needBigId(b.id);
        if (subs.length !== 1) throw bad("Избери марка и под-категория");
        const r = await repo.update(T.entry, id, Object.assign({ subcategory_id: subs[0] }, data));
        if (typeof r !== "number") failOf(r, "Грешка при запис (възможно е комбинациите вече да съществуват)");
        if (!r) notFound();
        return { count: r };
      }
      const r = await repo.insert(T.entry, subs.map((s) => Object.assign({ subcategory_id: s }, data)));
      if (!Array.isArray(r)) failOf(r, "Грешка при запис (възможно е комбинациите вече да съществуват)");
      return { count: r.length };
    }
    case "ref_entry_delete": {
      const id = needBigId(b.id);
      const cur = await repo.getById(T.entry, id);
      if (!cur) notFound();
      const r = await repo.remove(T.entry, id);
      if (typeof r !== "number") failOf(r, "");
      if (!r) notFound();
      await audit("spr_ref_entry_delete", { id, brand_id: cur.brand_id, subcategory_id: cur.subcategory_id });
      return { count: r };
    }

    // ── Сервизни точки по обекти (S18) ──
    case "ref_locations_save": {
      const brand = needBigId(b.brand_id, "brand_id");
      if (!Array.isArray(b.rows) || b.rows.length > REF_STORES.length) throw bad("Невалидни редове.");
      const seen: Record<string, boolean> = {};
      const rows = b.rows.map((x) => {
        const f = pick(x, LOC_FIELDS);
        const store = text(f.store_name, "store_name");
        if (REF_STORES.indexOf(store) < 0) throw bad("Непознат обект: " + store + ".");
        if (seen[store]) throw bad("Обектът е два пъти: " + store + ".");
        seen[store] = true;
        return { brand_id: brand, store_name: store, service_name: text(f.service_name, "service_name").trim(),
          phone: text(f.phone, "phone").trim(), email: text(f.email, "email").trim(),
          contact_person: text(f.contact_person, "contact_person").trim() };
      }).filter((r) => r.service_name || r.phone || r.email || r.contact_person);   // празен ред — пропуска се
      // Съществуващият ред на обекта — по марка + обект от базата, не по id от браузъра.
      const existing = await repo.listBy(T.loc, "brand_id", brand);
      const byStore: Record<string, Row> = {};
      for (const e of existing) if (!byStore[String(e.store_name)]) byStore[String(e.store_name)] = e;
      const fresh: Row[] = [];
      let updated = 0, failed = 0;
      for (const r of rows) {
        const ex = byStore[r.store_name];
        if (!ex) { fresh.push(r); continue; }
        const u2 = await repo.update(T.loc, ex.id as number, r);
        if (typeof u2 === "number" && u2 > 0) updated++; else failed++;
      }
      let inserted = 0;
      if (fresh.length) {
        const ins = await repo.insert(T.loc, fresh);
        if (Array.isArray(ins)) inserted = ins.length; else failed += fresh.length;
      }
      if (failed) throw new HttpError(500, "partial", "Част от записите не бяха запазени");
      return { updated, inserted };
    }

    // ── Бланки (S11–S12) ──
    case "ref_template_save": {
      const id = needUuid(b.id);
      const f = pick(b.fields, TPL_FIELDS);
      const patch: Row = {};
      if ("label" in f) {
        const l = text(f.label, "label").trim();
        if (!l) throw bad("Въведи име");
        patch.label = l;
      }
      if ("sectors" in f) {
        const s = f.sectors;
        if (s !== null) {
          if (!Array.isArray(s) || !s.length) throw bad("Секторите: null или поне един сектор.");
          if (s.some((x) => REF_SECTORS.indexOf(x as string) < 0)) throw bad("Непознат сектор.");
          if (new Set(s).size !== s.length) throw bad("Секторът е два пъти.");
          const ordered = REF_SECTORS.filter((x) => s.indexOf(x) >= 0);
          if (ordered.join("|") !== s.join("|")) throw bad("Секторите не са в реда на справочника.");
        }
        patch.sectors = s;
      }
      if (!Object.keys(patch).length) throw bad("Няма какво да се запише.");
      const r = await repo.update(T.tpl, id, patch);
      if (typeof r !== "number") failOf(r, "");
      if (!r) notFound();
      return { count: r };
    }
  }
  throw new HttpError(400, "bad_action", "Непознато действие.");
}

function kindTable(k: unknown): string {
  if (k === "brand") return T.brand;
  if (k === "subcategory") return T.subcat;
  throw bad("Невалиден вид (kind: brand | subcategory).");
}

// Одитът не бива да връща вече направен запис като грешка — само се логва.
async function auditSafe(repo: Repo, e: AuditEntry) {
  try { await repo.audit(e); } catch (err) { console.error("spravochnici-api audit_log:", err); }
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
export async function handleSpravochnici(req: Request, getRepo: () => Repo, nowMs?: number): Promise<Response> {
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
    const u = await repo.getUser(String(sess.uid));
    if (!u || u.active === false) return json({ ok: false, reason: "forbidden", message: "Потребителят не е намерен или е неактивен." }, 403);
    const data = await dispatch(repo, u, body, now);
    console.log(JSON.stringify({ spravochnici_api: String(body.action), role: u.role }));
    return json(Object.assign({ ok: true }, data), 200);
  } catch (e) {
    if (e instanceof HttpError) return json({ ok: false, reason: e.reason, message: e.message }, e.status);
    console.error("spravochnici-api error:", e);
    return json({ ok: false, reason: "internal", message: "Вътрешна грешка." }, 500);
  }
}
