// supabase/functions/spravochnici-api/handler.test.ts
// deno test supabase/functions/spravochnici-api/handler.test.ts --allow-env
// База в паметта (MemRepo) — без мрежа. Уникалностите и „всичко или нищо“ на
// insert са като в Postgres (една INSERT заявка = една транзакция).
import { handleSpravochnici, inUseMessage, REF_SECTORS, type AuditEntry, type Repo, type Row, type User, type WriteFail } from "./handler.ts";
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
}

async function tok(u: User) { return await signSession({ uid: u.id, role: u.role, email: u.email }, Math.floor(NOW / 1000)); }
async function call(repo: MemRepo, u: User | null, body: Row): Promise<{ status: number; d: Row }> {
  const b = Object.assign({}, body, { session: u ? await tok(u) : "лош.пропуск" });
  const res = await handleSpravochnici(new Request("http://x/", { method: "POST", body: JSON.stringify(b) }), () => repo, NOW);
  return { status: res.status, d: await res.json() };
}

const ENTRY_FIELDS = { warranty_period: "24 м.", covers: "всичко", question_1: "Кога?" };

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
  const x = await call(new MemRepo(), U.admin, { action: "catalog_item_save" });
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

// ── Repo пазачи ──────────────────────────────────────────────────────────
Deno.test("repo: само 7-те таблици; филтри само по бял списък", () => {
  let threw = 0;
  for (const f of [() => guardTable("users"), () => guardTable("product_catalog"), () => guardFilter("warranty_entries", "id"), () => guardFilter("users", "role")]) {
    try { f(); } catch { threw++; }
  }
  eq(threw, 4, "всички пазачи хвърлят");
  guardFilter("warranty_service_locations", "brand_id");
});
