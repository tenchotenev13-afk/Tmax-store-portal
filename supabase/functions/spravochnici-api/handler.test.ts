// supabase/functions/spravochnici-api/handler.test.ts
// deno test supabase/functions/spravochnici-api/handler.test.ts --allow-env
// База в паметта (MemRepo) — без мрежа. Уникалностите и „всичко или нищо“ на
// insert са като в Postgres (една INSERT заявка = една транзакция).
import { CAT_BATCH, handleSpravochnici, inUseMessage, REF_SECTORS, type AuditEntry, type Repo, type Row, type User, type WriteFail } from "./handler.ts";
import { guardFilter, guardTable } from "./repo.ts";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "x".repeat(48));

function assert(c: unknown, msg: string): asserts c { if (!c) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const NOW = Date.parse("2026-12-09T10:00:00Z");
const RID = "11111111-1111-4111-8111-111111111111";
const TID = "22222222-2222-4222-8222-222222222222";
const U: Record<string, User> = {
  admin: { id: "u-admin", email: "a@x", display_name: "Админ", role: "admin", active: true },
  acc: { id: "u-acc", email: "b@x", display_name: "Счетоводство", role: "accounting", active: true },
  mgr: { id: "u-mgr", email: "c@x", display_name: "Управител", role: "manager", active: true },
  logi: { id: "u-logi", email: "d@x", display_name: "Логистика", role: "logistics", active: true },
  off: { id: "u-off", email: "e@x", display_name: "Неактивен", role: "admin", active: false },
};

function seed(): Record<string, Row[]> {
  return {
    order_restrictions: [{ id: RID, restricted_stores: ["Централен офис"], start_date: "2026-12-01", end_date: "2026-12-31", active: true }],
    bulletin_promotions: [{ id: 5, title: "Есен", start_date: "2026-12-01", end_date: "2026-12-10", active: true, department: "all" }],
    warranty_templates: [{ id: TID, filename: "hobby.pdf", label: "Hobby", sectors: ["Машини"] }],
    warranty_brands: [{ id: 1, name: "Bosch" }, { id: 2, name: "Празна марка" }, { id: 3, name: "Само точки" }],
    warranty_subcategories: [{ id: 10, name: "Бормашини" }, { id: 11, name: "Свободна" }, { id: 12, name: "Втора свободна" }],
    warranty_entries: [{ id: 100, brand_id: 1, subcategory_id: 10 }, { id: 101, brand_id: 1, subcategory_id: 12 }],
    warranty_service_locations: [{ id: 200, brand_id: 1, store_name: "Троян", service_name: "Стар" }, { id: 201, brand_id: 3, store_name: "Шумен", service_name: "Т" }],
    product_catalog: [{ sap_code: "1001", product_name: "Бормашина", default_unit: "бр.", category: "Машини", ean_code: "380" }],
  };
}
const UNIQUE: Record<string, string[][]> = {
  warranty_brands: [["name"]], warranty_subcategories: [["name"]], warranty_entries: [["brand_id", "subcategory_id"]],
};

class MemRepo implements Repo {
  t = seed();
  audits: AuditEntry[] = [];
  writes = 0;
  seq = 1000;
  async getUser(id: string) { return Object.values(U).find((u) => u.id === id) || null; }
  async getById(table: string, id: string | number) { guardTable(table); return this.t[table].find((r) => r.id === id) || null; }
  async listBy(table: string, col: string, val: string | number) { guardFilter(table, col); return this.t[table].filter((r) => r[col] === val); }
  async count(table: string, col: string, val: string | number) { guardFilter(table, col); return this.t[table].filter((r) => r[col] === val).length; }
  dup(table: string, rows: Row[], skipId?: unknown): boolean {
    for (const keys of UNIQUE[table] || []) {
      const k = (r: Row) => keys.map((c) => String(r[c])).join("|");
      const seen = new Set(this.t[table].filter((r) => r.id !== skipId).map(k));
      for (const r of rows) { if (seen.has(k(r))) return true; seen.add(k(r)); }
    }
    return false;
  }
  async insert(table: string, rows: Row[]): Promise<Row[] | WriteFail> {
    guardTable(table);
    if (this.dup(table, rows)) return "conflict";          // нищо не е записано
    const made = rows.map((r) => Object.assign({ id: ++this.seq }, r));
    this.t[table].push(...made); this.writes++;
    return made;
  }
  async update(table: string, id: string | number, patch: Row): Promise<number | WriteFail> {
    guardTable(table);
    const r = this.t[table].find((x) => x.id === id);
    if (!r) return 0;
    if (this.dup(table, [Object.assign({}, r, patch)], id)) return "conflict";
    Object.assign(r, patch); this.writes++;
    return 1;
  }
  async remove(table: string, id: string | number): Promise<number | WriteFail> {
    guardTable(table);
    const n = this.t[table].length;
    this.t[table] = this.t[table].filter((x) => x.id !== id);
    if (n !== this.t[table].length) this.writes++;
    return n - this.t[table].length;
  }
  async audit(e: AuditEntry) { this.audits.push(e); }
  async tplMaxSort() { return this.t.warranty_templates.reduce((m, r) => Math.max(m, Number(r.sort_order) || 0), 0); }
  // ── product_catalog ──
  timeoutOver = Infinity;            // порция с повече редове → 57014
  catFail: WriteFail | null = null;  // друга грешка от базата
  upserts: number[] = [];            // размерите на изпратените порции
  prices: { rows: Row[]; at: string }[] = [];
  async catalogGet(sap: string) { return this.t.product_catalog.find((r) => r.sap_code === sap) || null; }
  async catalogDelete(sap: string): Promise<number | WriteFail> {
    const n = this.t.product_catalog.length;
    this.t.product_catalog = this.t.product_catalog.filter((r) => r.sap_code !== sap);
    if (n !== this.t.product_catalog.length) this.writes++;
    return n - this.t.product_catalog.length;
  }
  async catalogUpsert(rows: Row[]): Promise<true | "timeout" | WriteFail> {
    this.upserts.push(rows.length);
    if (this.catFail) return this.catFail;
    if (rows.length > this.timeoutOver) return "timeout";      // нищо не е записано (rollback)
    for (const r of rows) {
      const cur = this.t.product_catalog.find((x) => x.sap_code === r.sap_code);
      if (cur) Object.assign(cur, r); else this.t.product_catalog.push(Object.assign({}, r));
    }
    this.writes++;
    return true;
  }
  async catalogPrices(rows: Row[], at: string) {
    if (this.catFail) return this.catFail;
    if (rows.length > this.timeoutOver) return "timeout" as const;
    this.prices.push({ rows, at }); this.writes++;
    const unknown: string[] = [];
    let updated = 0;
    for (const r of rows) {
      const cur = this.t.product_catalog.find((x) => x.sap_code === r.sap_code);
      if (!cur) { unknown.push(String(r.sap_code)); continue; }
      Object.assign(cur, { sale_price: r.price, sale_price_unit: r.unit, sale_price_valid_from: r.valid_from, sale_price_uploaded_at: at });
      updated++;
    }
    return { updated, unknown };
  }
}

async function tok(u: User) { return await signSession({ uid: u.id, role: u.role, email: u.email }, Math.floor(NOW / 1000)); }
async function call(repo: MemRepo, u: User | null, body: Row): Promise<{ status: number; d: Row }> {
  const b = Object.assign({}, body, { session: u ? await tok(u) : "лош.пропуск" });
  const res = await handleSpravochnici(new Request("http://x/", { method: "POST", body: JSON.stringify(b) }), () => repo, NOW);
  return { status: res.status, d: await res.json() };
}

const ENTRY_FIELDS = { warranty_period: "24 м.", covers: "всичко", question_1: "Кога?" };
// Нова бланка (ref-karti-kachvane, 13.12.2026) — адрес, какъвто строи reference.js.
const TPL_URL = "https://xiwkdiqqplgdcrkewgtv.supabase.co/storage/v1/object/public/bulletin-files/warranty-templates/1765620000000_garancia_karta.pdf";
const TPL_NEW = { label: "Нова карта", sectors: ["Машини", "Баня"], filename: TPL_URL };

// ── Пропуск и роля ────────────────────────────────────────────────────────
Deno.test("без валиден пропуск → 401 session_expired, нищо не е записано", async () => {
  const r = new MemRepo();
  const x = await call(r, null, { action: "restriction_delete", id: RID });
  eq(x.status, 401, "статус"); eq(x.d.reason, "session_expired", "reason");
  eq(r.writes, 0, "записи");
});
Deno.test("неактивен потребител → 403", async () => {
  const r = new MemRepo();
  const x = await call(r, U.off, { action: "restriction_delete", id: RID });
  eq(x.status, 403, "статус"); eq(r.writes, 0, "записи");
});
Deno.test("непознато действие → 400", async () => {
  const x = await call(new MemRepo(), U.admin, { action: "catalog_list" });
  eq(x.status, 400, "статус"); eq(x.d.reason, "bad_action", "reason");
});

const ALL_ACTIONS: [string, Row, string[]][] = [
  ["restriction_save", { fields: { restricted_stores: ["Централен офис"], start_date: "2026-12-01", end_date: "2026-12-02", note: "" } }, ["admin"]],
  ["restriction_toggle", { id: RID, active: false }, ["admin"]],
  ["restriction_delete", { id: RID }, ["admin"]],
  ["promo_save", { fields: { title: "Т", description: "", department: "all", start_date: "2026-12-01", end_date: "2026-12-02" } }, ["admin", "accounting"]],
  ["promo_deactivate", { id: 5 }, ["admin", "accounting"]],
  ["promo_extend", { id: 5, end_date: "2026-12-20" }, ["admin", "accounting"]],
  ["ref_name_save", { kind: "brand", name: "Нова" }, ["admin", "accounting"]],
  ["ref_name_delete", { kind: "brand", id: 2 }, ["admin", "accounting"]],
  ["ref_entry_save", { brand_id: 2, subcategory_ids: [11], fields: ENTRY_FIELDS }, ["admin", "accounting"]],
  ["ref_entry_delete", { id: 100 }, ["admin", "accounting"]],
  ["ref_locations_save", { brand_id: 1, rows: [{ store_name: "Шумен", service_name: "С", phone: "", email: "", contact_person: "" }] }, ["admin", "accounting"]],
  ["ref_template_save", { id: TID, fields: { label: "Ново" } }, ["admin", "accounting"]],
  ["ref_template_create", { fields: TPL_NEW }, ["admin", "accounting"]],
  ["catalog_item_save", { fields: { sap_code: "2002", product_name: "Ново", default_unit: "бр." } }, ["admin"]],
  ["catalog_item_delete", { sap_code: "1001" }, ["admin"]],
  ["catalog_upsert_batch", { rows: [{ sap_code: "2002", product_name: "Ново", default_unit: "бр.", category: null, ean_code: null }], import_id: RID, part: 1, parts: 1, total: 1 }, ["admin"]],
  ["catalog_prices_batch", { rows: [{ sap_code: "1001", price: 12.5, unit: "БР", valid_from: "2026-12-01" }], uploaded_at: "2026-12-09T10:00:00.000Z", import_id: RID, part: 1, parts: 1, total: 1 }, ["admin"]],
];
for (const [action, body, roles] of ALL_ACTIONS) {
  Deno.test(action + ": роля без право → 403 и нищо не е записано; с право → 200", async () => {
    for (const who of ["admin", "acc", "mgr", "logi"]) {
      const r = new MemRepo();
      const x = await call(r, U[who], Object.assign({ action }, body));
      if (roles.indexOf(U[who].role) >= 0) {
        eq(x.status, 200, action + " " + who + " " + JSON.stringify(x.d));
        assert(r.writes > 0, action + " " + who + ": записът не стигна до базата");
      } else {
        eq(x.status, 403, action + " " + who); eq(x.d.reason, "forbidden", "reason");
        eq(r.writes, 0, action + " " + who + ": записи при 403"); eq(r.audits.length, 0, "одит при 403");
      }
    }
  });
  Deno.test(action + ": непозволено поле в тялото → 400", async () => {
    const r = new MemRepo();
    const x = await call(r, U.admin, Object.assign({ action, created_by: "Някой друг" }, body));
    eq(x.status, 400, action); assert(String(x.d.message).indexOf("Непозволено поле") === 0, String(x.d.message));
    eq(r.writes, 0, "записи");
  });
}

// ── Бели списъци вътре в fields ──────────────────────────────────────────
Deno.test("непозволено поле в fields / в ред → 400, нищо не е записано", async () => {
  const cases: Row[] = [
    { action: "restriction_save", fields: { restricted_stores: ["ЦО"], start_date: "2026-12-01", end_date: "2026-12-02", active: false } },
    { action: "promo_save", fields: { title: "Т", department: "all", start_date: "2026-12-01", end_date: "2026-12-02", created_by: "x" } },
    { action: "ref_entry_save", brand_id: 1, subcategory_ids: [11], fields: { covers: "x", updated_at: "2020-01-01" } },
    { action: "ref_locations_save", brand_id: 1, rows: [{ store_name: "Шумен", service_name: "x", id: 200 }] },
    { action: "ref_template_save", id: TID, fields: { filename: "evil.pdf" } },
  ];
  for (const c of cases) {
    const r = new MemRepo();
    const x = await call(r, U.admin, c);
    eq(x.status, 400, String(c.action)); assert(String(x.d.message).indexOf("Непозволено поле") === 0, String(x.d.message));
    eq(r.writes, 0, String(c.action) + " записи");
  }
});

// ── Забрана ──────────────────────────────────────────────────────────────
Deno.test("restriction_save: правилата от браузъра; created_by — от сървъра", async () => {
  const bads: [Row, string][] = [
    [{ restricted_stores: [], start_date: "2026-12-01", end_date: "2026-12-02" }, "Избери поне един склад/ЦО"],
    [{ restricted_stores: ["ЦО"], start_date: "2026-12-01", end_date: "" }, "Задай начална и крайна дата"],
    [{ restricted_stores: ["ЦО"], start_date: "2026-12-05", end_date: "2026-12-02" }, "Крайната дата трябва да е след началната"],
  ];
  for (const [f, m] of bads) {
    const r = new MemRepo();
    const x = await call(r, U.admin, { action: "restriction_save", fields: f });
    eq(x.status, 400, m); eq(x.d.message, m, "текст"); eq(r.writes, 0, "записи");
  }
  const r = new MemRepo();
  const x = await call(r, U.admin, { action: "restriction_save", fields: { restricted_stores: ["ЦО"], start_date: "2026-12-02", end_date: "2026-12-02", note: "  инв.  " } });
  eq(x.status, 200, "край = начало минава");
  const row = r.t.order_restrictions[1];
  eq([row.created_by, row.active, row.note], ["Админ", true, "инв."], "сървърът слага кой / active / trim");
});
Deno.test("restriction_delete: одит; несъществуващ → 404 без одит", async () => {
  const r = new MemRepo();
  eq((await call(r, U.admin, { action: "restriction_delete", id: RID })).status, 200, "статус");
  eq(r.t.order_restrictions.length, 0, "изтрит");
  eq(r.audits.map((a) => a.event), ["spr_restriction_delete"], "одит");
  eq(r.audits[0].user_email, "a@x", "кой");
  const y = await call(r, U.admin, { action: "restriction_delete", id: RID });
  eq(y.status, 404, "втори път"); eq(r.audits.length, 1, "без втори одит");
  eq((await call(r, U.admin, { action: "restriction_delete", id: "1 or 1=1" })).status, 400, "лош id");
});
Deno.test("restriction_toggle: active трябва да е boolean", async () => {
  const r = new MemRepo();
  eq((await call(r, U.admin, { action: "restriction_toggle", id: RID, active: "false" })).status, 400, "низ");
  eq((await call(r, U.admin, { action: "restriction_toggle", id: RID, active: false })).status, 200, "bool");
  eq(r.t.order_restrictions[0].active, false, "записано"); eq(r.audits.length, 0, "без одит");
});

// ── Промоции ─────────────────────────────────────────────────────────────
Deno.test("promo_save: нов (active, created_by) и редакция (без created_by)", async () => {
  const r = new MemRepo();
  const f = { title: " Зима ", description: "d", department: "trade", start_date: "2026-12-01", end_date: "2026-12-31" };
  eq((await call(r, U.acc, { action: "promo_save", fields: f })).status, 200, "нов");
  const n = r.t.bulletin_promotions[1];
  eq([n.title, n.active, n.created_by], ["Зима", true, "Счетоводство"], "нов ред");
  eq((await call(r, U.acc, { action: "promo_save", id: 5, fields: f })).status, 200, "редакция");
  eq(r.t.bulletin_promotions[0].created_by, undefined, "редакцията не пипа created_by");
  eq((await call(r, U.acc, { action: "promo_save", id: 999, fields: f })).status, 404, "няма такъв");
  const x = await call(r, U.acc, { action: "promo_save", fields: Object.assign({}, f, { title: "  " }) });
  eq([x.status, x.d.message], [400, "Въведи заглавие"], "без заглавие");
  const y = await call(r, U.acc, { action: "promo_save", fields: Object.assign({}, f, { end_date: "2026-11-01" }) });
  eq(y.d.message, "Крайната дата трябва да е след началната", "край < начало");
});
Deno.test("promo_extend: новият край ≥ началото от БАЗАТА; promo_deactivate — одит", async () => {
  const r = new MemRepo();
  const x = await call(r, U.admin, { action: "promo_extend", id: 5, end_date: "2026-11-30" });
  eq([x.status, x.d.message], [400, "Датата трябва да е след началото на промоцията"], "преди началото");
  eq((await call(r, U.admin, { action: "promo_extend", id: 5, end_date: "2026-12-01" })).status, 200, "= началото");
  eq(r.t.bulletin_promotions[0].end_date, "2026-12-01", "записано");
  eq((await call(r, U.admin, { action: "promo_deactivate", id: "5" })).status, 200, "изтрий");
  eq(r.t.bulletin_promotions[0].active, false, "active=false (меко)");
  eq(r.t.bulletin_promotions.length, 1, "редът остава");
  eq(r.audits.map((a) => a.event), ["spr_promo_delete"], "одит само за триенето");
});

// ── Марка / подкатегория ─────────────────────────────────────────────────
Deno.test("ref_name_delete: използва се → 409 със същия текст и НИЩО не е изтрито", async () => {
  const r = new MemRepo();
  const x = await call(r, U.acc, { action: "ref_name_delete", kind: "brand", id: 1 });
  eq(x.status, 409, "статус"); eq(x.d.reason, "in_use", "reason");
  eq(x.d.message, "⚠️ Не може да се изтрие — използва се в 2 гаранционен запис(а) и 1 сервизна точка/и. Изтрий ги първо.", "текст");
  const y = await call(r, U.acc, { action: "ref_name_delete", kind: "brand", id: 3 });
  eq([y.status, y.d.message], [409, inUseMessage(0, 1)], "само сервизна точка");
  const z = await call(r, U.acc, { action: "ref_name_delete", kind: "subcategory", id: 10 });
  eq([z.status, z.d.message], [409, "⚠️ Не може да се изтрие — използва се в 1 гаранционен запис(). Изтрий ги първо."], "подкатегория");
  eq(r.t.warranty_brands.length, 3, "марките непокътнати"); eq(r.t.warranty_subcategories.length, 3, "подкатегориите");
  eq(r.t.warranty_entries.length, 2, "записите"); eq(r.t.warranty_service_locations.length, 2, "точките");
  eq(r.writes, 0, "записи"); eq(r.audits.length, 0, "одит");
  eq((await call(r, U.acc, { action: "ref_name_delete", kind: "subcategory", id: 11 })).status, 200, "свободна");
  eq(r.audits.map((a) => [a.event, a.details.name]), [["spr_ref_name_delete", "Свободна"]], "одит с името");
  eq((await call(r, U.acc, { action: "ref_name_delete", kind: "warranty_cards", id: 2 })).status, 400, "непознат вид");
});
Deno.test("ref_name_save: ново / преименуване; заето име → 409", async () => {
  const r = new MemRepo();
  eq((await call(r, U.acc, { action: "ref_name_save", kind: "subcategory", name: " Адаптери " })).status, 200, "ново");
  eq(r.t.warranty_subcategories[3].name, "Адаптери", "trim");
  const x = await call(r, U.acc, { action: "ref_name_save", kind: "brand", name: "Bosch" });
  eq([x.status, x.d.message], [409, "Грешка (възможно е да съществува вече)"], "дубликат при ново");
  const y = await call(r, U.acc, { action: "ref_name_save", kind: "brand", id: 2, name: "Bosch" });
  eq([y.status, y.d.message], [409, "Грешка при запис (възможно е името вече да съществува)"], "дубликат при преименуване");
  eq((await call(r, U.acc, { action: "ref_name_save", kind: "brand", id: 2, name: "Makita" })).status, 200, "преименуване");
  eq(r.t.warranty_brands[1].name, "Makita", "записано");
  eq((await call(r, U.acc, { action: "ref_name_save", kind: "brand", name: "" })).d.message, "Въведи име", "празно");
});

// ── Гаранционен запис ────────────────────────────────────────────────────
Deno.test("ref_entry_save: няколко подкатегории с една лоша → НИЩО не е записано", async () => {
  const r = new MemRepo();
  const x = await call(r, U.acc, { action: "ref_entry_save", brand_id: 1, subcategory_ids: [11, 10], fields: ENTRY_FIELDS });
  eq(x.status, 409, "статус");
  eq(x.d.message, "Грешка при запис (възможно е комбинациите вече да съществуват)", "текст");
  eq(r.t.warranty_entries.length, 2, "нито един нов ред (11 също не е записан)");
  const y = await call(r, U.acc, { action: "ref_entry_save", brand_id: 1, subcategory_ids: [11, "abc"], fields: ENTRY_FIELDS });
  eq(y.status, 400, "невалидна подкатегория"); eq(r.t.warranty_entries.length, 2, "пак нищо");
  const z = await call(r, U.acc, { action: "ref_entry_save", brand_id: 2, subcategory_ids: [10, 11, 12], fields: ENTRY_FIELDS });
  eq([z.status, z.d.count], [200, 3], "три наведнъж");
  const made = r.t.warranty_entries.slice(2);
  assert(made.every((e) => e.brand_id === 2 && e.covers === "всичко" && e.updated_at === new Date(NOW).toISOString()), "полета + updated_at от сървъра");
});
Deno.test("ref_entry_save: редакция — точно една подкатегория; ref_entry_delete — одит", async () => {
  const r = new MemRepo();
  eq((await call(r, U.acc, { action: "ref_entry_save", id: 100, brand_id: 1, subcategory_ids: [10, 11], fields: ENTRY_FIELDS })).status, 400, "две при редакция");
  eq((await call(r, U.acc, { action: "ref_entry_save", id: 100, brand_id: 1, subcategory_ids: [12], fields: ENTRY_FIELDS })).status, 409, "върху заета комбинация");
  eq((await call(r, U.acc, { action: "ref_entry_save", id: 100, brand_id: 1, subcategory_ids: [11], fields: ENTRY_FIELDS })).status, 200, "редакция");
  eq(r.t.warranty_entries[0].subcategory_id, 11, "сменена подкатегория");
  eq((await call(r, U.acc, { action: "ref_entry_save", brand_id: 1, subcategory_ids: [], fields: ENTRY_FIELDS })).d.message, "Избери марка и поне 1 под-категория", "празно");
  eq((await call(r, U.acc, { action: "ref_entry_delete", id: 100 })).status, 200, "изтрий");
  eq(r.audits.map((a) => a.event), ["spr_ref_entry_delete"], "одит");
});

// ── Сервизни точки ───────────────────────────────────────────────────────
Deno.test("ref_locations_save: съществуващ по обект → update, нов → insert, празен — пропуска", async () => {
  const r = new MemRepo();
  const x = await call(r, U.acc, { action: "ref_locations_save", brand_id: 1, rows: [
    { store_name: "Троян", service_name: "Нов", phone: "1", email: "", contact_person: "" },
    { store_name: "Шумен", service_name: "Ш", phone: "", email: "", contact_person: "" },
    { store_name: "Враца", service_name: " ", phone: "", email: "", contact_person: "" },
  ] });
  eq([x.status, x.d.updated, x.d.inserted], [200, 1, 1], JSON.stringify(x.d));
  eq(r.t.warranty_service_locations.find((l) => l.id === 200)?.service_name, "Нов", "update по марка + обект");
  eq(r.t.warranty_service_locations.length, 3, "един нов");
  eq((await call(r, U.acc, { action: "ref_locations_save", brand_id: 1, rows: [{ store_name: "Луна", service_name: "x" }] })).status, 400, "непознат обект");
});

// ── Бланки ───────────────────────────────────────────────────────────────
Deno.test("ref_template_save: label и sectors (null / непразен, в реда на REF_SECTORS)", async () => {
  const r = new MemRepo();
  eq((await call(r, U.acc, { action: "ref_template_save", id: TID, fields: { sectors: ["Машини", "Баня"] } })).status, 200, "два");
  eq(r.t.warranty_templates[0].sectors, ["Машини", "Баня"], "записано");
  eq((await call(r, U.acc, { action: "ref_template_save", id: TID, fields: { sectors: null } })).status, 200, "null");
  eq(r.t.warranty_templates[0].sectors, null, "null записан");
  for (const s of [[], ["Баня", "Машини"], ["Космос"], "Машини"]) {
    eq((await call(r, U.acc, { action: "ref_template_save", id: TID, fields: { sectors: s } })).status, 400, JSON.stringify(s));
  }
  eq((await call(r, U.acc, { action: "ref_template_save", id: TID, fields: { label: "  " } })).d.message, "Въведи име", "празно име");
  eq((await call(r, U.acc, { action: "ref_template_save", id: TID, fields: { label: "Хоби" } })).status, 200, "име");
  eq(r.t.warranty_templates[0].label, "Хоби", "записано");
  eq(REF_SECTORS.length, 8, "8 сектора");
});

Deno.test("ref_template_create: ред с пълния адрес, sort_order = последният + 1", async () => {
  const r = new MemRepo();
  r.t.warranty_templates[0].sort_order = 12;
  const x = await call(r, U.acc, { action: "ref_template_create", fields: { label: "  Нова карта  ", sectors: ["Машини", "Баня"], filename: TPL_URL } });
  eq(x.status, 200, JSON.stringify(x.d));
  const row = r.t.warranty_templates[1];
  eq([row.filename, row.label, row.sectors, row.sort_order], [TPL_URL, "Нова карта", ["Машини", "Баня"], 13], "редът");
  eq((x.d.row as Row).filename, TPL_URL, "отговорът носи реда");
  const r0 = new MemRepo(); r0.t.warranty_templates = [];
  eq((await call(r0, U.admin, { action: "ref_template_create", fields: TPL_NEW })).status, 200, "празна таблица");
  eq(r0.t.warranty_templates[0].sort_order, 1, "първа → 1");
});
Deno.test("ref_template_create: без права / неактивен / без пропуск → нищо не е записано", async () => {
  for (const who of [U.mgr, U.logi, U.off, null]) {
    const r = new MemRepo();
    const x = await call(r, who, { action: "ref_template_create", fields: TPL_NEW });
    assert(x.status === 403 || x.status === 401, "статус " + x.status);
    eq(r.t.warranty_templates.length, 1, "редове"); eq(r.writes, 0, "записи");
  }
});
Deno.test("ref_template_create: чужд адрес / празно име / непознат сектор → 400, нищо не е записано", async () => {
  const P = "https://xiwkdiqqplgdcrkewgtv.supabase.co/storage/v1/object/public/";
  const badUrls = [
    "hobby.pdf",                                                          // само име (старият вид)
    "warranty-templates/1765620000000_a.pdf",
    "https://evil.example.com/storage/v1/object/public/bulletin-files/warranty-templates/1765620000000_a.pdf",
    "https://xiwkdiqqplgdcrkewgtw.supabase.co/storage/v1/object/public/bulletin-files/warranty-templates/1765620000000_a.pdf", // друг проект
    P + "docs/warranty-templates/1765620000000_a.pdf",                   // друг bucket
    P + "bulletin-files/stock-returns/1765620000000_a.pdf",              // друга папка
    P + "bulletin-files/warranty-templates/../stock-returns/1765620000000_a.pdf",
    P + "bulletin-files/warranty-templates/1765620000000_a.html",
    P + "bulletin-files/warranty-templates/a.pdf",                       // без timestamp
    P + "bulletin-files/warranty-templates/1765620000000_a.pdf?x=1",
    "http://xiwkdiqqplgdcrkewgtv.supabase.co/storage/v1/object/public/bulletin-files/warranty-templates/1765620000000_a.pdf",
    "javascript:alert(1)//1765620000000_a.pdf",
    null, 5,
  ];
  const cases: [Row, string][] = badUrls.map((u) => [Object.assign({}, TPL_NEW, { filename: u }), "адрес " + u]);
  cases.push([Object.assign({}, TPL_NEW, { label: "   " }), "празно име"]);
  cases.push([Object.assign({}, TPL_NEW, { label: undefined }), "без име"]);
  cases.push([Object.assign({}, TPL_NEW, { sectors: ["Космос"] }), "непознат сектор"]);
  cases.push([Object.assign({}, TPL_NEW, { sectors: [] }), "без сектор"]);
  cases.push([Object.assign({}, TPL_NEW, { sectors: null }), "sectors null"]);
  cases.push([Object.assign({}, TPL_NEW, { sectors: ["Баня", "Машини"] }), "обратен ред"]);
  cases.push([Object.assign({}, TPL_NEW, { sectors: ["Баня", "Баня"] }), "два пъти"]);
  cases.push([Object.assign({}, TPL_NEW, { sort_order: 1 }), "sort_order от браузъра"]);
  cases.push([Object.assign({}, TPL_NEW, { id: TID }), "id от браузъра"]);
  for (const [fields, what] of cases) {
    const r = new MemRepo();
    const x = await call(r, U.admin, { action: "ref_template_create", fields });
    eq(x.status, 400, what + " " + JSON.stringify(x.d));
    eq(r.t.warranty_templates.length, 1, what + ": редове"); eq(r.writes, 0, what + ": записи");
  }
  const r = new MemRepo();
  eq((await call(r, U.admin, { action: "ref_template_create", fields: Object.assign({}, TPL_NEW, { label: "" }) })).d.message, "Въведи име", "текстът");
});

// ── Repo пазачи ──────────────────────────────────────────────────────────
Deno.test("repo: само 7-те таблици; филтри само по бял списък", () => {
  let threw = 0;
  for (const f of [() => guardTable("users"), () => guardTable("product_catalog"), () => guardFilter("warranty_entries", "id"), () => guardFilter("users", "role")]) {
    try { f(); } catch { threw++; }
  }
  eq(threw, 4, "всички пазачи хвърлят");
  guardFilter("warranty_service_locations", "brand_id");
});

// ── Каталог (С2) ─────────────────────────────────────────────────────────
function catRows(n: number, from = 5000): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < n; i++) out.push({ sap_code: String(from + i), product_name: "Артикул " + i, default_unit: "бр.", category: i % 2 ? "Бои" : "", ean_code: "" });
  return out;
}
const IMP = (rows: Row[], part = 1, parts = 1) => ({ action: "catalog_upsert_batch", rows, import_id: RID, part, parts, total: rows.length * parts });

Deno.test("catalog_item_save: upsert по sap_code, updated_at от сървъра; липсващо име → 400", async () => {
  const r = new MemRepo();
  eq((await call(r, U.admin, { action: "catalog_item_save", fields: { sap_code: "1001", product_name: " Нова бормашина ", default_unit: "кашон" } })).status, 200, "редакция");
  const row = r.t.product_catalog[0];
  eq([row.product_name, row.default_unit, row.updated_at, row.category], ["Нова бормашина", "кашон", "2026-12-09T10:00:00.000Z", "Машини"], "merge — category остава");
  eq(r.t.product_catalog.length, 1, "без нов ред");
  const x = await call(r, U.admin, { action: "catalog_item_save", fields: { sap_code: "  ", product_name: "x" } });
  eq([x.status, x.d.message], [400, "Попълни SAP код и наименование"], "празен код");
  const y = await call(r, U.admin, { action: "catalog_item_save", fields: { sap_code: "9", product_name: "x", sale_price: 1 } });
  eq(y.status, 400, "sale_price не е в белия списък"); assert(String(y.d.message).indexOf("Непозволено поле") === 0, String(y.d.message));
});
Deno.test("catalog_item_delete: одит; несъществуващ → 404 без одит", async () => {
  const r = new MemRepo();
  eq((await call(r, U.admin, { action: "catalog_item_delete", sap_code: "1001" })).status, 200, "триене");
  eq(r.t.product_catalog.length, 0, "изтрит");
  eq(r.audits.map((a) => [a.event, a.details.sap_code, a.details.product_name]), [["spr_catalog_delete", "1001", "Бормашина"]], "одит");
  const x = await call(r, U.admin, { action: "catalog_item_delete", sap_code: "1001" });
  eq(x.status, 404, "втори път"); eq(r.audits.length, 1, "без нов одит");
});
Deno.test("catalog_upsert_batch: порция > 500 → 400, нищо не е пратено към базата", async () => {
  const r = new MemRepo();
  const x = await call(r, U.admin, IMP(catRows(CAT_BATCH + 1)));
  eq(x.status, 400, "501 реда"); eq(r.upserts.length, 0, "без заявка"); eq(r.audits.length, 0, "без одит");
  eq((await call(r, U.admin, IMP(catRows(CAT_BATCH)))).status, 200, "точно 500 — минава");
  eq(r.upserts, [500], "една заявка с 500");
});
Deno.test("catalog_upsert_batch: непозволена колона в ред → 400; повторен код → 400", async () => {
  for (const bad of [{ sap_code: "1", product_name: "x", sale_price: 9 }, { sap_code: "1", product_name: "x", updated_at: "2000-01-01" }]) {
    const r = new MemRepo();
    const x = await call(r, U.admin, IMP([bad]));
    eq(x.status, 400, JSON.stringify(bad)); assert(String(x.d.message).indexOf("Непозволено поле") === 0, String(x.d.message));
    eq(r.upserts.length, 0, "без заявка");
  }
  const r = new MemRepo();
  const x = await call(r, U.admin, IMP([{ sap_code: "7", product_name: "a" }, { sap_code: "7", product_name: "b" }]));
  eq([x.status, x.d.message], [400, "SAP код се повтаря в порцията."], "дубликат");
});
Deno.test("catalog_upsert_batch: 57014 → две половини; минали — written, отговор 200 split", async () => {
  const r = new MemRepo();
  r.timeoutOver = 300;
  const x = await call(r, U.admin, IMP(catRows(500)));
  eq(x.status, 200, JSON.stringify(x.d));
  eq([x.d.written, x.d.failed, x.d.split], [500, 0, true], "отговор");
  eq(r.upserts, [500, 250, 250], "500 → 250 + 250");
  eq(r.t.product_catalog.length, 501, "записани");
  eq(r.t.product_catalog[1].category, null, "празна категория → null");
});
Deno.test("catalog_upsert_batch: падне и половинка → 500 partial с броя, не мълчалив успех", async () => {
  const r = new MemRepo();
  r.timeoutOver = 199;
  const x = await call(r, U.admin, IMP(catRows(401)));
  eq(x.status, 500, "статус"); eq(x.d.reason, "partial", "reason");
  eq([x.d.written, x.d.failed], [0, 401], "нищо не е минало");
  r.timeoutOver = 200;  // 201 пада, 200 минава
  const y = await call(r, U.admin, IMP(catRows(401, 9000)));
  eq([y.status, y.d.written, y.d.failed], [500, 200, 201], "втората половина минава");
  eq(r.upserts.slice(-3), [401, 201, 200], "размерите");
});
Deno.test("catalog_upsert_batch: друга грешка от базата (не 57014) → 400 без деление", async () => {
  const r = new MemRepo();
  r.catFail = "check";
  const x = await call(r, U.admin, IMP(catRows(10)));
  eq(x.status, 400, "check"); eq(r.upserts, [10], "без деление");
});
Deno.test("catalog_upsert_batch: одит — ЕДИН ред на импорт, при порция 1", async () => {
  const r = new MemRepo();
  for (let p = 1; p <= 3; p++) eq((await call(r, U.admin, IMP(catRows(5, p * 100), p, 3))).status, 200, "порция " + p);
  eq(r.audits.map((a) => [a.event, a.details.import_id, a.details.parts, a.details.total]), [["spr_catalog_import", RID, 3, 15]], "одит");
  for (const bad of [{ import_id: "x" }, { part: 4 }, { part: 0 }, { parts: 2000, part: 1 }, { total: -1 }]) {
    const x = await call(new MemRepo(), U.admin, Object.assign(IMP(catRows(1), 1, 3), bad));
    eq(x.status, 400, JSON.stringify(bad));
  }
});
Deno.test("catalog_prices_batch: от не-admin → 403 и нищо не е викано; admin → updated / unknown", async () => {
  const body = { action: "catalog_prices_batch", rows: [{ sap_code: "1001", price: 12.5, unit: "БР", valid_from: "2026-12-01" }, { sap_code: "777", price: 1, unit: null, valid_from: "2026-12-01" }],
    uploaded_at: "2026-12-09T10:00:00.000Z", import_id: RID, part: 1, parts: 1, total: 2 };
  for (const who of ["acc", "mgr", "logi"]) {
    const r = new MemRepo();
    eq((await call(r, U[who], body)).status, 403, who); eq(r.prices.length, 0, who + " без rpc");
  }
  const r = new MemRepo();
  const x = await call(r, U.admin, body);
  eq([x.status, x.d.updated, x.d.unknown], [200, 1, ["777"]], "отговор");
  eq(r.t.product_catalog[0].sale_price, 12.5, "цена");
  eq(r.audits.map((a) => a.event), ["spr_catalog_prices_import"], "одит веднъж");
});
Deno.test("catalog_prices_batch: невалидни цена / дата / uploaded_at / колона / > 500 → 400; 57014 → 503", async () => {
  const base = (rows: Row[], at = "2026-12-09T10:00:00.000Z") => ({ action: "catalog_prices_batch", rows, uploaded_at: at, import_id: RID, part: 1, parts: 1, total: 1 });
  const cases: Row[] = [
    base([{ sap_code: "1001", price: "12", unit: "", valid_from: "2026-12-01" }]),
    base([{ sap_code: "1001", price: 1, unit: "", valid_from: "01.12.2026" }]),
    base([{ sap_code: "1001", price: 1, unit: "", valid_from: "2026-12-01" }], "вчера"),
    base([{ sap_code: "1001", price: 1, sale_price_uploaded_at: "x" }]),
    base(Array.from({ length: CAT_BATCH + 1 }, (_, i) => ({ sap_code: String(i), price: 1, unit: "", valid_from: null }))),
  ];
  for (const c of cases) { const r = new MemRepo(); eq((await call(r, U.admin, c)).status, 400, JSON.stringify(c).slice(0, 90)); eq(r.prices.length, 0, "без rpc"); }
  const r = new MemRepo(); r.timeoutOver = 0;
  const x = await call(r, U.admin, base([{ sap_code: "1001", price: 1, unit: "", valid_from: null }]));
  eq([x.status, x.d.reason], [503, "timeout"], "57014");
});
Deno.test("ref_entry_save: null въпрос остава null (изчистване при редакция)", async () => {
  const r = new MemRepo();
  r.t.warranty_entries[0].question_4 = "Стар 4";
  const f: Row = { covers: "x" };
  for (let i = 1; i <= 10; i++) f["question_" + i] = i <= 3 ? "В" + i : null;
  eq((await call(r, U.acc, { action: "ref_entry_save", id: 100, brand_id: 1, subcategory_ids: [10], fields: f })).status, 200, "редакция");
  eq([r.t.warranty_entries[0].question_3, r.t.warranty_entries[0].question_4], ["В3", null], "4 е изчистен");
});

// ── Измерване (С2, т.4): само логиката на порция от 500 срещу MemRepo ────────
Deno.test("измерване: порция от 500 реда през handler (без мрежа и база)", async () => {
  const r = new MemRepo();
  const rows = catRows(500);
  const N = 20, t0 = performance.now();
  for (let i = 0; i < N; i++) eq((await call(r, U.admin, IMP(rows))).status, 200, "порция");
  const ms = (performance.now() - t0) / N;
  console.log("    средно " + ms.toFixed(1) + " ms на порция от 500 реда (подпис + проверка на пропуска + бели списъци + MemRepo)");
  assert(ms < 500, "логиката е под 0.5 s на порция");
});
