// supabase/functions/kasa-api/handler.test.ts
// deno test supabase/functions/kasa-api/handler.test.ts --allow-env
// База в паметта (MemRepo) — без мрежа. MemRepo изпълнява Query БУКВАЛНО
// (вкл. липсващ филтър по обект), затова „обект А не получава ред на Б“ се
// проверява от самата функция, не от фикстурата.
import { handleKasa, resolveScope, needStore, daysBetween, HttpError, ROW_CAP, DOC_URL_SECONDS, KASA_READS, STORNO_ITEMS_MAX, DOC_MAX_BYTES, DOC_PATH,
  type AuditEntry, type Query, type Repo, type Row, type User, type WriteResult } from "./handler.ts";
import { guardQuery, guardWrite } from "./repo.ts";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "x".repeat(48));

function assert(c: unknown, msg: string): asserts c { if (!c) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

let seq = 0;
const nid = () => "00000000-0000-4000-8000-" + String(++seq).padStart(12, "0");
const NOW = Math.floor(Date.parse("2026-11-19T10:00:00Z") / 1000);

const K = "Кърджали", R = "Раднево", SH = "Шумен", CO = "Централен офис";
const CO_K = "00000000-0000-4000-8000-c00000000001", CO_R = "00000000-0000-4000-8000-c00000000002";
const STORE_ID: Record<string, string> = { [K]: "00000000-0000-4000-8000-570000000001", [R]: "00000000-0000-4000-8000-570000000002",
  [SH]: "00000000-0000-4000-8000-570000000003", [CO]: "00000000-0000-4000-8000-570000000004" };
const U: Record<string, User> = {
  admin:   { id: nid(), email: "a@x", display_name: "Админ", store_name: CO, role: "admin", is_regional: false, assigned_stores: null, active: true },
  admAsg:  { id: nid(), email: "a2@x", display_name: "Админ с обекти", store_name: CO, role: "admin", is_regional: true, assigned_stores: [SH], active: true },
  accAll:  { id: nid(), email: "b@x", display_name: "Счетоводство", store_name: CO, role: "accounting", is_regional: false, assigned_stores: null, active: true },
  accAsg:  { id: nid(), email: "c@x", display_name: "Счетоводство Шумен", store_name: CO, role: "accounting", is_regional: false, assigned_stores: [SH], active: true },
  accStr:  { id: nid(), email: "c2@x", display_name: "Регионален (низ)", store_name: CO, role: "accounting", is_regional: true, assigned_stores: "{\"Шумен\",Раднево}", active: true },
  mgrK:    { id: nid(), email: "d@x", display_name: "Управител К", store_name: K, role: "manager", is_regional: false, assigned_stores: null, active: true },
  kasaR:   { id: nid(), email: "e@x", display_name: "Каса Р", store_name: R, role: "kasa", is_regional: false, assigned_stores: null, active: true },
  sklK:    { id: nid(), email: "f@x", display_name: "Склад К", store_name: K, role: "sklad", is_regional: false, assigned_stores: null, active: true },
  ctrl:    { id: nid(), email: "g@x", display_name: "Контролинг", store_name: CO, role: "controlling", is_regional: false, assigned_stores: null, active: true },
  logi:    { id: nid(), email: "h@x", display_name: "Логистика", store_name: K, role: "logistics", is_regional: false, assigned_stores: [R, SH], active: true },
  off:     { id: nid(), email: "i@x", display_name: "Неактивен", store_name: K, role: "manager", is_regional: false, assigned_stores: null, active: false },
};

// ── Данни: три обекта, всеки с върнат/потвърден ред, документ и сторно ────
function seed() {
  const t: Record<string, Row[]> = { kasa_reports: [], kasa_glavna: [], kasa_zoborot: [], kasa_documents: [], kasa_storno: [], kasa_storno_items: [], daily_turnover: [] };
  for (const s of [K, R, SH, CO]) {
    t.kasa_reports.push({ id: nid(), store_name: s, date: "2026-11-18", pos_number: 1, status: "confirmed", razlika: 0, return_reason: null, returned_by: null, returned_at: null, created_at: "2026-11-18T18:00:00Z", bills_500: 1 });
    t.kasa_reports.push({ id: nid(), store_name: s, date: "2026-05-02", pos_number: 2, status: "returned", razlika: -5, return_reason: "грешка " + s, returned_by: "ЦО", returned_at: "2026-05-03T08:00:00Z", created_at: "2026-05-02T18:00:00Z", bills_500: 0 });
    t.kasa_reports.push({ id: nid(), store_name: s, date: "2026-05-01", pos_number: 1, status: "confirmed", razlika: 0, return_reason: null, returned_by: null, returned_at: null, created_at: "2026-05-01T18:00:00Z", bills_500: 0 });
    t.kasa_glavna.push({ id: nid(), store_name: s, date: "2026-11-18", status: "draft" });
    t.kasa_zoborot.push({ id: nid(), store_name: s, date: "2026-11-18", status: "returned", razlika: 3, created_at: "2026-11-18T19:00:00Z", return_reason: "р", returned_at: "2026-11-19T07:00:00Z" });
    t.kasa_documents.push({ id: nid(), store_name: s, date: "2026-11-18", file_url: "_____/2026-11-18/pos_z_" + s + ".pdf", file_name: "z-" + s + ".pdf", created_at: "2026-11-18T19:00:00Z" });
    const sid = nid();
    t.kasa_storno.push({ id: sid, store_name: s, storno_date: "2026-11-10", returned_sum: 100, new_sum: 50, articles: "123456", status: "new", created_at: "2026-11-10T10:00:00Z" });
    t.kasa_storno_items.push({ id: nid(), storno_id: sid, kind: "returned", sap_code: "123456", article_name: "Артикул " + s, line_no: 1 });
    // Капаро — не се брои в банера, макар новата сума да е по-малка.
    t.kasa_storno.push({ id: nid(), store_name: s, storno_date: "2026-11-11", returned_sum: 100, new_sum: 0, articles: "900001", status: "new", created_at: "2026-11-11T10:00:00Z" });
    t.daily_turnover.push({ id: nid(), store_name: s, date: "2026-11-18", total_turnover: 1000 });
  }
  // 3б-1б: клиентски заявки — по една на Кърджали и Раднево.
  t.client_orders = [
    { id: CO_K, store_name: K, in_num: "Кърджали-0042" },
    { id: CO_R, store_name: R, in_num: "Раднево-0007" },
  ];
  // 3б-2: stores (id в пътя на документа). Без store_name — четат се със stores "all".
  t.stores = [K, R, SH, CO].map((s) => ({ id: STORE_ID[s], name: s }));
  return t;
}

class MemRepo implements Repo {
  t = seed();
  users = Object.values(U);
  calls = 0;
  queries: Query[] = [];
  signed: string[] = [];
  async getUser(id: string) { this.calls++; return this.users.find((u) => u.id === id) || null; }
  async rows(q: Query) {
    this.calls++;
    guardQuery(q);
    this.queries.push(q);
    const src = this.t[q.table];
    if (!src) throw new Error("няма таблица " + q.table);
    let out = src.filter((r) => {
      if (q.stores !== "all" && q.stores.indexOf(String(r.store_name)) < 0) return false;
      if (q.eq) for (const k of Object.keys(q.eq)) if (String(r[k]) !== q.eq[k]) return false;
      if (q.gte && !(String(r[q.gte[0]]) >= q.gte[1])) return false;
      if (q.lte && !(String(r[q.lte[0]]) <= q.lte[1])) return false;
      if (q.lt && !(String(r[q.lt[0]]) < q.lt[1])) return false;
      if (q.orReturned && !(String(r[q.orReturned.col]) >= q.orReturned.from || r.status === "returned")) return false;
      return true;
    });
    if (q.table === "kasa_storno" && q.select.indexOf("kasa_storno_items(") >= 0) {
      out = out.map((r) => ({ ...r, kasa_storno_items: this.t.kasa_storno_items.filter((i) => i.storno_id === r.id) }));
    }
    return out.slice(0, q.cap + 1);
  }
  async signUrl(path: string, seconds: number) { this.calls++; this.signed.push(path); return "https://signed.example/" + path + "?e=" + seconds; }
  // Запис — същият бял списък като repo.ts; каскадата kasa_storno → items като в базата.
  writes: string[] = [];
  audits: AuditEntry[] = [];
  failInsert = false;
  async deleteEq(table: string, col: string, val: string) {
    this.calls++; guardWrite(table, col); this.writes.push("DELETE " + table + "." + col + "=" + val);
    const before = this.t[table].length;
    this.t[table] = this.t[table].filter((r) => String(r[col]) !== val);
    if (table === "kasa_storno") this.t.kasa_storno_items = this.t.kasa_storno_items.filter((i) => String(i.storno_id) !== val);
    return before - this.t[table].length;
  }
  async insertRows(table: string, rows: Row[]) {
    this.calls++; guardWrite(table); this.writes.push("INSERT " + table + " x" + rows.length);
    if (this.failInsert) throw new Error("вмъкването падна");
    for (const r of rows) this.t[table].push({ id: nid(), ...r });
    return rows.length;
  }
  // RPC kasa_storno_save — като функцията в базата: update по id + store_name
  // (store_name/created_by/status не се пипат), insert с id; артикулите — изцяло.
  // failInsert = функцията пада → транзакцията се връща, нищо не е записано.
  rpcs: Row[] = [];
  async stornoSave(p: Row): Promise<string | "missing" | "conflict"> {
    this.calls++; this.rpcs.push(p); this.writes.push("RPC kasa_storno_save " + p.mode + " " + p.id);
    if (this.failInsert) throw new Error("функцията падна");
    const f = p.fields as Row;
    const cur = this.t.kasa_storno.find((x) => x.id === p.id);
    if (p.mode === "update") {
      if (!cur || cur.store_name !== p.store_name) return "missing";
      Object.assign(cur, f, { updated_by: p.actor });
    } else {
      if (cur) return "conflict";
      this.t.kasa_storno.push({ id: p.id, store_name: p.store_name, status: "draft", ...f, created_by: p.actor, updated_by: p.actor });
    }
    this.t.kasa_storno_items = this.t.kasa_storno_items.filter((i) => i.storno_id !== p.id)
      .concat((p.items as Row[]).map((i) => ({ id: nid(), storno_id: p.id, ...i })));
    return String(p.id);
  }
  // RPC kasa_day_return (3а-3) — като функцията в базата: ВСИЧКИ ПОС отчети за
  // обект + дата, после Главна каса и Равнение; една транзакция. failDayReturn —
  // таблицата, на която функцията пада: всичко вече пипнато се връща (rollback).
  failDayReturn: string | null = null;
  async dayReturn(p: Row): Promise<{ reports: number; glavna: number; zoborot: number } | "missing"> {
    this.calls++; this.rpcs.push(p); this.writes.push("RPC kasa_day_return " + p.store_name + " " + p.date);
    const snap = JSON.stringify({ r: this.t.kasa_reports, g: this.t.kasa_glavna, z: this.t.kasa_zoborot });
    const rollback = () => {
      const o = JSON.parse(snap);
      // На място — тестовете държат препратки към редовете.
      for (const [t, rows] of [["kasa_reports", o.r], ["kasa_glavna", o.g], ["kasa_zoborot", o.z]] as [string, Row[]][]) {
        this.t[t].forEach((x, i) => { for (const k of Object.keys(x)) delete x[k]; Object.assign(x, rows[i]); });
      }
    };
    const hit = (t: string) => this.t[t].filter((x) => x.store_name === p.store_name && x.date === p.date);
    const base = { status: "returned", return_reason: p.reason, returned_by: p.actor, returned_at: p.at };
    const out = { reports: 0, glavna: 0, zoborot: 0 };
    const jobs: [string, "reports" | "glavna" | "zoborot", Row][] = [
      ["kasa_reports", "reports", { ...base, ready_at: null, ready_by: null }],
      ["kasa_glavna", "glavna", { ...base, confirmed_at: null, confirmed_by: null }],
      ["kasa_zoborot", "zoborot", { ...base, confirmed_by: null }],
    ];
    for (const [t, k, patch] of jobs) {
      if (this.failDayReturn === t) { rollback(); throw new Error("column does not exist (" + t + ")"); }
      const rows = hit(t);
      rows.forEach((x) => Object.assign(x, patch));
      out[k] = rows.length;
      if (t === "kasa_reports" && !rows.length) { rollback(); return "missing"; }
    }
    return out;
  }
  async audit(e: AuditEntry) { this.calls++; this.audits.push(e); }
  // 3б-2: kasa-docs в паметта — път → метаданни; signUpload връща адрес по пътя.
  objects: Record<string, { size: number; mime: string }> = {};
  uploads: string[] = [];
  failSign = false;
  async signUpload(path: string) { this.calls++; this.uploads.push(path); return this.failSign ? null : "https://up.example/object/upload/sign/kasa-docs/" + path + "?token=t"; }
  async objectInfo(path: string) { this.calls++; return this.objects[path] || null; }
  // UNIQUE (store_name, date) на daily_turnover — като в базата; 3а-2: и на
  // kasa_glavna / kasa_zoborot.
  private taken(table: string, r: Row, exceptId?: unknown) {
    return ["daily_turnover", "kasa_glavna", "kasa_zoborot"].indexOf(table) >= 0 &&
      this.t[table].some((x) => x.store_name === r.store_name && x.date === r.date && x.id !== exceptId);
  }
  // 3а-2 (W3): UPDATE по тази таблица пада (като 400 от PostgREST).
  failUpdate: string | null = null;
  async insertRow(table: string, row: Row): Promise<WriteResult> {
    this.calls++; guardWrite(table); this.writes.push("INSERT " + table);
    if (this.taken(table, row)) return "conflict";
    this.t[table].push({ id: nid(), ...row });
    return 1;
  }
  async updateById(table: string, id: string, patch: Row, onlyStatus?: string[]): Promise<WriteResult> {
    this.calls++; guardWrite(table); this.writes.push("UPDATE " + table + " " + id);
    if (this.failUpdate === table) throw new Error("column does not exist");
    const r = this.t[table].find((x) => x.id === id);
    if (!r) return 0;
    if (onlyStatus && onlyStatus.indexOf(String(r.status)) < 0) return 0;  // .in("status", …) в repo.ts
    if (this.taken(table, { ...r, ...patch }, id)) return "conflict";
    Object.assign(r, patch);
    return 1;
  }
}

async function call(repo: MemRepo, who: User | null, body: Record<string, unknown>, opts: { token?: string; now?: number } = {}) {
  const session = opts.token !== undefined ? opts.token
    : who ? await signSession({ uid: who.id, role: who.role, email: who.email }, NOW - 60) : null;
  const req = new Request("http://x/kasa-api", { method: "POST", body: JSON.stringify({ session, ...body }) });
  const res = await handleKasa(req, () => repo, opts.now ?? NOW);
  return { status: res.status, data: await res.json() };
}
const stores = (rows: Row[]) => Array.from(new Set(rows.map((r) => String(r.store_name)))).sort();
const kindRows = (d: Record<string, unknown>, k: string) => ((d.kinds as Record<string, { rows: Row[] }>)[k]).rows;

// ── Пропуск и потребител ──────────────────────────────────────────────────
Deno.test("пропуск: липсващ, подправен и изтекъл → 401 session_expired, без нито едно извикване към базата", async () => {
  for (const [name, token, now] of [["липсва", "", NOW], ["подправен", "abc.def", NOW]] as const) {
    const repo = new MemRepo();
    const r = await call(repo, null, { action: "day", date: "2026-11-18" }, { token, now });
    eq(r.status, 401, name); eq(r.data.reason, "session_expired", name);
    eq(repo.calls, 0, name + ": repo не се пипа");
  }
  const repo = new MemRepo();
  const old = await signSession({ uid: U.mgrK.id, role: "manager", email: U.mgrK.email }, NOW - 13 * 3600);
  const r = await call(repo, null, { action: "day", date: "2026-11-18" }, { token: old });
  eq(r.status, 401, "изтекъл (13 ч.)"); eq(repo.calls, 0, "изтекъл: repo не се пипа");
});

Deno.test("потребител: неактивен и непознат → 403; ролята е от users, не от пропуска", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.off, { action: "banner" })).status, 403, "неактивен");
  const ghost = await signSession({ uid: nid(), role: "admin", email: "ghost@x" }, NOW - 60);
  eq((await call(repo, null, { action: "banner" }, { token: ghost })).status, 403, "непознат uid");
  // Пропускът казва admin, users казва manager → обхватът е на управителя.
  const lie = await signSession({ uid: U.mgrK.id, role: "admin", email: U.mgrK.email }, NOW - 60);
  const r = await call(repo, null, { action: "range", kinds: ["reports"], from: "2026-01-01", to: "2026-12-31" }, { token: lie });
  eq(r.status, 200, "лъжлива роля — заявката минава"); eq(stores(kindRows(r.data, "reports")), [K], "но само своя обект");
});

// ── Обект А не получава ред на обект Б ────────────────────────────────────
Deno.test("обект: day без store → своя; day за чужд обект → 403 forbidden_store", async () => {
  const repo = new MemRepo();
  const own = await call(repo, U.mgrK, { action: "day", date: "2026-11-18" });
  eq(own.status, 200, "свой ден");
  for (const k of ["reports", "glavna", "zoborot", "documents"]) eq(stores(own.data[k]), [K], "day." + k + " — само Кърджали");
  const other = await call(repo, U.mgrK, { action: "day", store: R, date: "2026-11-18" });
  eq(other.status, 403, "чужд обект"); eq(other.data.reason, "forbidden_store", "причина");
});

Deno.test("обект: range без store по всички видове → нито един ред на друг обект", async () => {
  for (const who of [U.mgrK, U.kasaR]) {
    const repo = new MemRepo();
    const r = await call(repo, who, { action: "range", kinds: ["reports", "glavna", "zoborot", "documents", "storno", "oborot"], from: "2026-01-01", to: "2026-12-31" });
    eq(r.status, 200, who.email);
    for (const k of ["reports", "glavna", "zoborot", "documents", "storno", "oborot"]) eq(stores(kindRows(r.data, k)), [who.store_name], who.email + " " + k);
    assert(repo.queries.every((q) => q.stores !== "all"), "нито една заявка на обекта не е без филтър");
  }
});

Deno.test("обект: storno_items и doc_url за чужд ред → 404, без подписан линк", async () => {
  const repo = new MemRepo();
  const sR = repo.t.kasa_storno.find((x) => x.store_name === R)!;
  const sK = repo.t.kasa_storno.find((x) => x.store_name === K)!;
  eq((await call(repo, U.mgrK, { action: "storno_items", storno_id: sR.id })).status, 404, "чуждо сторно");
  const mine = await call(repo, U.mgrK, { action: "storno_items", storno_id: sK.id });
  eq(mine.status, 200, "свое сторно"); eq(mine.data.items.length, 1, "редовете на своето");
  const dR = repo.t.kasa_documents.find((x) => x.store_name === R)!;
  const dK = repo.t.kasa_documents.find((x) => x.store_name === K)!;
  eq((await call(repo, U.mgrK, { action: "doc_url", document_id: dR.id })).status, 404, "чужд документ");
  eq(repo.signed.length, 0, "за чуждия не е подписан линк");
  const ok = await call(repo, U.mgrK, { action: "doc_url", document_id: dK.id });
  eq(ok.status, 200, "свой документ"); eq(ok.data.expires_in, DOC_URL_SECONDS, "300 сек"); eq(DOC_URL_SECONDS, 300, "решение 8");
  eq(repo.signed, [dK.file_url], "подписан е пътят от базата");
  eq((await call(repo, U.mgrK, { action: "doc_url", document_id: "../../etc" })).status, 400, "невалидно id");
});

// ── Счетоводство и admin (решения 2, 3) ───────────────────────────────────
Deno.test("accounting с assigned: само своите обекти; чужд → 403; assigned като низ също работи", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.accAsg, { action: "range", kinds: ["reports", "storno"], from: "2026-01-01", to: "2026-12-31" });
  eq(stores(kindRows(r.data, "reports")), [SH], "reports"); eq(stores(kindRows(r.data, "storno")), [SH], "storno");
  eq((await call(repo, U.accAsg, { action: "day", store: K, date: "2026-11-18" })).status, 403, "неназначен обект");
  eq((await call(repo, U.accAsg, { action: "day", store: SH, date: "2026-11-18" })).status, 200, "назначен обект");
  const s = await call(repo, U.accStr, { action: "range", kinds: ["oborot"], from: "2026-11-01", to: "2026-11-30" });
  eq(stores(kindRows(s.data, "oborot")), [R, SH], "низ {\"Шумен\",Раднево}");
});

// ── Счетоводител без обекти (решение 26.12.2026) ─────────────────────────
// Таблицата покрива всяко четене; ново четене в KASA_READS без ред тук пада.
const READS = (repo: MemRepo): Row[] => [
  { action: "day", store: K, date: "2026-11-18" },
  { action: "day", date: "2026-11-18" },
  ...["reports", "glavna", "zoborot", "documents", "storno"].map((k) => ({ action: "range", kinds: [k], from: "2026-11-01", to: "2026-11-30" })),
  { action: "range", kinds: ["reports"], store: K, from: "2026-11-01", to: "2026-11-30" },
  { action: "range", kinds: ["oborot", "reports"], from: "2026-11-01", to: "2026-11-30" },
  { action: "storno_items", storno_id: repo.t.kasa_storno[0].id },
  { action: "banner" },
  { action: "report_rows", kind: "daily_kasa", day: "2026-11-18" },
  { action: "report_rows", kind: "cross_kasa", from_stamp: "2026-11-01T00:00:00Z", from_iso: "2026-11-01", to_iso: "2026-11-30" },
  { action: "doc_url", document_id: repo.t.kasa_documents[0].id },
];
Deno.test("accounting без обекти: всяко касово четене → 403, нито една заявка към таблица, нито линк", async () => {
  eq(Array.from(new Set(READS(new MemRepo()).map((a) => a.action))).sort(), KASA_READS.slice().sort(), "таблицата покрива всички четения");
  for (const empty of [null, [], "{}", "", [" "]]) {
    const who: User = { ...U.accAll, assigned_stores: empty };
    const repo = new MemRepo();
    repo.users = [who];
    for (const a of READS(repo)) {
      const r = await call(repo, who, a);
      eq([r.status, r.data.reason, r.data.message], [403, "forbidden", "Нямате достъп до касовите данни."], JSON.stringify([empty, a]));
    }
    eq([repo.queries.length, repo.signed.length], [0, 0], "без заявки и без подписан линк");
  }
});
Deno.test("същите четения: admin → 200 за всички; accounting с обекти → само своите", async () => {
  for (const who of [U.admin, U.admAsg]) {
    const repo = new MemRepo();
    for (const a of READS(repo)) if (a.action !== "day" || a.store) eq((await call(repo, who, a)).status, 200, who.email + " " + JSON.stringify(a));
  }
  const repo = new MemRepo();
  for (const k of ["reports", "glavna", "zoborot", "documents", "storno"]) {
    const r = await call(repo, U.accAsg, { action: "range", kinds: [k], from: "2026-11-01", to: "2026-11-30" });
    eq([r.status, stores(kindRows(r.data, k))], [200, [SH]], k);
  }
  eq((await call(repo, U.accAsg, { action: "banner" })).status, 200, "banner");
  eq((await call(repo, U.accAsg, { action: "report_rows", kind: "daily_kasa", day: "2026-11-18" })).status, 200, "report_rows");
  const own = (t: string, s: string) => String(repo.t[t].find((x) => x.store_name === s)!.id);
  eq((await call(repo, U.accAsg, { action: "storno_items", storno_id: own("kasa_storno", SH) })).status, 200, "свое сторно");
  eq((await call(repo, U.accAsg, { action: "storno_items", storno_id: own("kasa_storno", K) })).status, 404, "чуждо сторно");
  eq((await call(repo, U.accAsg, { action: "doc_url", document_id: own("kasa_documents", SH) })).status, 200, "свой документ");
  eq((await call(repo, U.accAsg, { action: "doc_url", document_id: own("kasa_documents", K) })).status, 404, "чужд документ");
});
Deno.test("accounting без обекти: Вечерният оборот (range само oborot) е без промяна — всички обекти", async () => {
  const r = await call(new MemRepo(), U.accAll, { action: "range", kinds: ["oborot"], from: "2026-11-01", to: "2026-11-30" });
  eq([r.status, stores(kindRows(r.data, "oborot"))], [200, [R, SH, K, CO].sort()], "oborot");
});

Deno.test("admin (със и без assigned) → всички обекти", async () => {
  for (const who of [U.admin, U.admAsg]) {
    const repo = new MemRepo();
    const r = await call(repo, who, { action: "range", kinds: ["reports"], from: "2026-01-01", to: "2026-12-31" });
    eq(stores(kindRows(r.data, "reports")), [R, SH, K, CO].sort(), who.email);
    eq((await call(repo, who, { action: "day", store: K, date: "2026-11-18" })).status, 200, who.email + " day К");
  }
});

// ── controlling и logistics (решение 4) ───────────────────────────────────
Deno.test("controlling: report_rows за всички; day / range / storno_items / doc_url → 403", async () => {
  const repo = new MemRepo();
  for (const a of [{ action: "day", date: "2026-11-18" }, { action: "range", kinds: ["reports"], from: "2026-11-01", to: "2026-11-30" },
    { action: "storno_items", storno_id: repo.t.kasa_storno[0].id }, { action: "doc_url", document_id: repo.t.kasa_documents[0].id }]) {
    eq((await call(repo, U.ctrl, a)).status, 403, "controlling " + a.action);
  }
  const r = await call(repo, U.ctrl, { action: "report_rows", kind: "daily_kasa", day: "2026-11-18" });
  eq(r.status, 200, "report_rows");
  eq(stores(r.data.day_reports), [R, SH, K, CO].sort(), "всички обекти");
  eq((await call(repo, U.ctrl, { action: "banner" })).status, 200, "банерът за своя");
});

Deno.test("logistics и останалите: само banner за своя обект, assigned не разширява нищо", async () => {
  for (const who of [U.logi, U.sklK]) {
    const repo = new MemRepo();
    for (const a of ["day", "range", "storno_items", "report_rows", "doc_url"]) {
      eq((await call(repo, who, { action: a, date: "2026-11-18" })).status, 403, who.role + " " + a);
    }
    const b = await call(repo, who, { action: "banner" });
    eq(b.status, 200, who.role + " banner");
    eq(stores(b.data.returned_reports), [K], who.role + " — върнатите на своя обект");
    assert(!("storno_flagged" in b.data), who.role + " — без брояча за сторно");
  }
});

// ── Банер (R28, R29 + решение 13) ─────────────────────────────────────────
Deno.test("banner: върнатите — само своя обект; сторно с по-малка сума — в обхвата, без капаро", async () => {
  const repo = new MemRepo();
  const m = await call(repo, U.mgrK, { action: "banner" });
  eq(m.data.returned_reports.length, 1, "1 върнат на Кърджали"); eq(m.data.returned_reports[0].return_reason, "грешка " + K, "причината");
  assert(!("storno_flagged" in m.data), "обектът не получава брояча");
  const a = await call(repo, U.admin, { action: "banner" });
  eq(a.data.storno_flagged.count, 4, "по едно на обект, капарото (900001) отпада");
  eq(a.data.storno_flagged.read, 8, "прочетени 8 (вкл. капарото)");
  const s = await call(repo, U.accAsg, { action: "banner" });
  eq(s.data.storno_flagged.by_store, { [SH]: 1 }, "accounting с assigned — само Шумен");
});

// ── Граници ───────────────────────────────────────────────────────────────
Deno.test("range: над 400 дни за много обекти → 400; за един обект — минава", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.admin, { action: "range", kinds: ["reports"], from: "2025-01-01", to: "2026-11-19" })).data.reason, "range_too_long", "admin, всички");
  eq((await call(repo, U.admin, { action: "range", kinds: ["reports"], store: K, from: "2025-01-01", to: "2026-11-19" })).status, 200, "admin, един обект");
  eq((await call(repo, U.mgrK, { action: "range", kinds: ["reports"], from: "2020-01-01", to: "2026-11-19" })).status, 200, "обект — целият му период");
  eq(daysBetween("2026-01-01", "2027-02-05"), 400, "точно 400");
  eq((await call(repo, U.admin, { action: "range", kinds: ["reports"], from: "2026-01-01", to: "2027-02-05" })).status, 200, "точно на лимита — минава");
  eq((await call(repo, U.admin, { action: "range", kinds: ["reports"], from: "2026-01-01", to: "2027-02-06" })).status, 400, "лимит + 1 — отказ");
  eq((await call(repo, U.admin, { action: "range", kinds: ["nope"], from: "2026-01-01", to: "2026-01-02" })).status, 400, "непознат вид");
  eq((await call(repo, U.admin, { action: "range", kinds: ["reports"], from: "2026-02-01", to: "2026-01-01" })).status, 400, "обърнат период");
  eq((await call(repo, U.admin, { action: "range", kinds: ["reports"], cols: "password_hash", from: "2026-01-01", to: "2026-01-02" })).status, 400, "колони извън белия списък");
});

Deno.test("range include_returned (решение 6): 60 дни + всички върнати, старите потвърдени — не", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.admin, { action: "range", kinds: ["reports"], from: "2026-09-20", to: "2026-11-19", include_returned: true });
  const rows = kindRows(r.data, "reports");
  eq(rows.filter((x) => x.date === "2026-05-02").length, 4, "върнатите от май — всички обекти");
  eq(rows.filter((x) => x.date === "2026-05-01").length, 0, "потвърдените от май — не");
  eq(rows.filter((x) => x.date === "2026-11-18").length, 4, "в прозореца");
});

Deno.test("range cols=denoms: само id, store_name, date и купюрите", async () => {
  const repo = new MemRepo();
  await call(repo, U.admin, { action: "range", kinds: ["reports"], cols: "denoms", from: "2026-11-01", to: "2026-11-30" });
  const sel = repo.queries.find((q) => q.table === "kasa_reports")!.select.split(",");
  eq(sel.slice(0, 3), ["id", "store_name", "date"], "началото"); eq(sel.length, 18, "3 + 15 купюри");
});

Deno.test("таван: над ROW_CAP реда → 413 too_many (не тихо отрязано)", async () => {
  const repo = new MemRepo();
  for (let i = 0; i <= ROW_CAP; i++) repo.t.daily_turnover.push({ id: "z" + i, store_name: K, date: "2026-11-01" });
  const r = await call(repo, U.admin, { action: "range", kinds: ["oborot"], from: "2026-11-01", to: "2026-11-30" });
  eq(r.status, 413, "413"); eq(r.data.reason, "too_many", "причина");
});

Deno.test("report_rows daily_kasa: fix_reports само по датите на върнатите равнения, в обхвата", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.accAsg, { action: "report_rows", kind: "daily_kasa", day: "2026-11-18" });
  eq(stores(r.data.returned_zoborot), [SH], "върнатите равнения — само Шумен");
  eq(r.data.fix_reports.map((x: Row) => x.date), ["2026-11-18"], "отчетите по датата на върнатото");
  eq(stores(r.data.fix_reports), [SH], "и те — само Шумен");
  const c = await call(repo, U.admin, { action: "report_rows", kind: "cross_kasa", from_stamp: "2026-11-01T00:00:00Z", from_iso: "2026-11-01", to_iso: "2026-11-30" });
  eq(c.data.storno_week.length, 8, "сторна за прозореца"); eq(c.data.storno.length, 8, "по created_at");
  eq((await call(repo, U.admin, { action: "report_rows", kind: "x" })).status, 400, "непознат вид");
});

Deno.test("непознато действие и не-POST", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.admin, { action: "delete_all" })).status, 400, "непознато");
  const res = await handleKasa(new Request("http://x", { method: "GET" }), () => repo, NOW);
  eq(res.status, 405, "GET");
  eq((await handleKasa(new Request("http://x", { method: "OPTIONS" }), () => repo, NOW)).status, 200, "OPTIONS (CORS)");
});

// ── Чисти функции ─────────────────────────────────────────────────────────
Deno.test("resolveScope — таблица роля → обхват (решения 2, 3, 4)", () => {
  eq(resolveScope(U.admin).stores, "all", "admin");
  eq(resolveScope(U.admAsg).stores, "all", "admin с assigned");
  eq([resolveScope(U.accAll).stores, resolveScope(U.accAll).noKasa], ["all", true], "accounting без assigned — без касовите четения");
  eq(resolveScope(U.accAsg).noKasa, false, "accounting с assigned — с касовите четения");
  eq(resolveScope(U.accAsg).stores, [SH], "accounting с assigned");
  eq(resolveScope(U.mgrK).stores, [K], "manager");
  eq(resolveScope(U.kasaR).stores, [R], "kasa");
  eq(resolveScope(U.ctrl).actions, ["report_rows", "banner"], "controlling");
  eq(resolveScope(U.ctrl).reportStores, "all", "controlling — report_rows за всички");
  eq(resolveScope(U.logi).actions, ["banner"], "logistics");
  eq(resolveScope(U.logi).stores, [K], "logistics — своя, не assigned");
  eq(resolveScope({ ...U.mgrK, store_name: null }).stores, [], "без обект → празен обхват");
});

Deno.test("needStore: тялото само избира вътре в обхвата", () => {
  eq(needStore([K], undefined), [K], "без обект → обхвата");
  eq(needStore("all", R), [R], "admin избира");
  let threw = false;
  try { needStore([K], R); } catch (e) { threw = e instanceof HttpError && e.status === 403; }
  assert(threw, "чужд → 403");
});

// ── Сторно: storno_save (етап 3б-1а), storno_return / _resubmit, storno_delete ─
const stornoOf = (repo: MemRepo, s: string) => repo.t.kasa_storno.find((r) => r.store_name === s && r.articles === "123456")!;
const itemsOf = (repo: MemRepo, id: unknown) => repo.t.kasa_storno_items.filter((i) => i.storno_id === id);
const ITEMS = [
  { kind: "returned", sap_code: " 111 ", article_name: " Стол ", line_no: 1 },
  { kind: "returned", sap_code: "222", article_name: "", line_no: 2 },
  { kind: "replacement", sap_code: "333", article_name: null, line_no: 1 },
];
const FIELDS = { storno_date: "2026-11-18", original_receipt_date: "2026-11-15", returned_sum: 120, new_sum: 90,
  articles: "111/222", article_name: "Стол", reason: "грешен размер", replacement_articles: "333", replacement_article_name: "" };
const NEW_ID = "00000000-0000-4000-8000-aaaaaaaaaaaa";
const save = (repo: MemRepo, who: User, extra: Record<string, unknown>) =>
  call(repo, who, { action: "storno_save", fields: FIELDS, items: ITEMS, ...extra });

Deno.test("storno_save insert: своя обект, id от браузъра, бележка + артикули в ЕДНО извикване на функцията", async () => {
  const repo = new MemRepo();
  const r = await save(repo, U.mgrK, { mode: "insert", id: NEW_ID });
  eq([r.status, r.data.id, r.data.store, r.data.items], [200, NEW_ID, K, 3], "отговор");
  eq(repo.writes, ["RPC kasa_storno_save insert " + NEW_ID], "само RPC — без отделен REST запис");
  const p = repo.rpcs[0];
  eq([p.store_name, p.actor, p.mode], [K, U.mgrK.display_name, "insert"], "обектът и авторът — от users, не от тялото");
  eq((p.items as Row[]).map((i) => [i.kind, i.sap_code, i.article_name, i.line_no]),
    [["returned", "111", "Стол", 1], ["returned", "222", null, 2], ["replacement", "333", null, 1]], "артикулите (trim, празно → null)");
  eq((p.items as Row[]).some((i) => "storno_id" in i), false, "storno_id не се праща — функцията го слага");
  eq(itemsOf(repo, NEW_ID).length, 3, "записани");
  eq(repo.audits.length, 0, "без одит при „запази“ (решение 4)");
  const again = await save(repo, U.mgrK, { mode: "insert", id: NEW_ID });
  eq([again.status, again.data.reason], [409, "conflict"], "повторен insert със същото id → 409");
});

Deno.test("storno_save update от admin на чужда бележка: store_name остава на обекта на реда", async () => {
  const repo = new MemRepo();
  const sR = stornoOf(repo, R);
  const r = await save(repo, U.admin, { mode: "update", id: sR.id, fields: { ...FIELDS, reason: "поправено от ЦО" } });
  eq([r.status, r.data.store], [200, R], "отговор — обектът на реда");
  eq(repo.rpcs[0].store_name, R, "към функцията отива обектът на ЗАПИСАНИЯ ред, не Централен офис");
  const row = repo.t.kasa_storno.find((x) => x.id === sR.id)!;
  eq([row.store_name, row.reason, row.status], [R, "поправено от ЦО", "new"], "редът е на Раднево, статусът не е пипнат");
  eq(itemsOf(repo, sR.id).map((i) => i.sap_code), ["111", "222", "333"], "артикулите — заменени изцяло");
});

Deno.test("storno_save: store_name / status / created_by в тялото → 400, без запис", async () => {
  for (const extra of [{ store_name: CO }, { status: "confirmed" }, { created_by: "x" }]) {
    const repo = new MemRepo();
    const sK = stornoOf(repo, K);
    const r = await save(repo, U.mgrK, { mode: "update", id: sK.id, fields: { ...FIELDS, ...extra } });
    eq(r.status, 400, "поле " + Object.keys(extra)[0]); eq(repo.writes, [], "без запис " + Object.keys(extra)[0]);
  }
});

Deno.test("storno_save: чужда бележка за обекта → 404 и нищо; изтрита междувременно → 404", async () => {
  const repo = new MemRepo();
  const sR = stornoOf(repo, R);
  const r = await save(repo, U.mgrK, { mode: "update", id: sR.id });
  eq(r.status, 404, "чуждо"); eq(repo.writes, [], "без запис");
  eq(itemsOf(repo, sR.id).length, 1, "артикулът на Р е непокътнат");
  const n = await save(repo, U.mgrK, { mode: "update", id: "00000000-0000-4000-8000-777777777777" });
  eq(n.status, 404, "несъществуващо");
  // Функцията връща „няма бележка“ (P0002), напр. сменен обект между четенето и записа.
  const repo2 = new MemRepo();
  const sK = stornoOf(repo2, K);
  repo2.stornoSave = async () => "missing";
  eq((await save(repo2, U.mgrK, { mode: "update", id: sK.id })).status, 404, "P0002 → 404");
});

Deno.test("storno_save: роли без запис → 403; kasa — своя; admin без обект при insert → 400", async () => {
  for (const who of [U.accAll, U.accAsg, U.ctrl, U.logi, U.sklK]) {
    const repo = new MemRepo();
    const sid = stornoOf(repo, who.store_name === K ? K : SH).id;
    for (const body of [{ action: "storno_save", mode: "update", id: sid, fields: FIELDS, items: ITEMS }, { action: "storno_delete", id: sid },
      { action: "storno_resubmit", id: sid, comment: "x" }]) {
      const r = await call(repo, who, body);
      eq(r.status, 403, who.role + " " + body.action); eq(r.data.reason, "forbidden", who.role + " причина");
    }
    eq(repo.writes, [], who.role + ": без запис");
  }
  const repo = new MemRepo();
  eq((await save(repo, U.kasaR, { mode: "update", id: stornoOf(repo, R).id })).status, 200, "kasa — своя обект");
  const noStore: User = { ...U.admin, id: "00000000-0000-4000-8000-bbbbbbbbbbbb", store_name: null };
  repo.users.push(noStore);
  const r = await save(repo, noStore, { mode: "insert", id: NEW_ID });
  eq(r.status, 400, "insert без обект → 400"); eq(repo.t.kasa_storno.some((x) => x.id === NEW_ID), false, "нищо не е записано");
});

Deno.test("storno_save: невалидни полета / артикули / mode → 400 преди функцията", async () => {
  const badFields: unknown[] = [null, "x", [], { ...FIELDS, storno_date: "18.11.2026" }, { ...FIELDS, original_receipt_date: "" },
    { ...FIELDS, returned_sum: "120" }, { ...FIELDS, returned_sum: 0 }, { ...FIELDS, new_sum: null }, { ...FIELDS, reason: 5 },
    { ...FIELDS, reason: "x".repeat(2001) }];
  for (const fields of badFields) {
    const repo = new MemRepo();
    const r = await save(repo, U.mgrK, { mode: "insert", id: NEW_ID, fields });
    eq(r.status, 400, "полета: " + JSON.stringify(fields).slice(0, 60)); eq(repo.writes, [], "без запис");
  }
  const badItems: unknown[] = [
    null, "x", [], [ITEMS[2]], [null], [{ ...ITEMS[0], kind: "other" }], [{ ...ITEMS[0], sap_code: "  " }], [{ ...ITEMS[0], sap_code: 5 }],
    [{ ...ITEMS[0], sap_code: "x".repeat(201) }], [{ ...ITEMS[0], article_name: 7 }], [{ ...ITEMS[0], article_name: "x".repeat(501) }],
    [{ ...ITEMS[0], line_no: 0 }], [{ ...ITEMS[0], line_no: 1.5 }], [{ ...ITEMS[0], line_no: "1" }],
    Array.from({ length: STORNO_ITEMS_MAX + 1 }, (_, i) => ({ ...ITEMS[0], line_no: i + 1 })),
  ];
  for (const items of badItems) {
    const repo = new MemRepo();
    const r = await save(repo, U.mgrK, { mode: "insert", id: NEW_ID, items });
    eq(r.status, 400, "артикули: " + JSON.stringify(items).slice(0, 60)); eq(repo.writes, [], "без запис");
  }
  for (const extra of [{ mode: "upsert", id: NEW_ID }, { id: NEW_ID }, { mode: "insert", id: "1; delete" }]) {
    const repo = new MemRepo();
    eq((await save(repo, U.mgrK, extra)).status, 400, "mode/id: " + JSON.stringify(extra));
  }
  // Точно на лимитите — минава: 200 реда, 200 знака код, 500 знака име, 2000 знака причина.
  const repo = new MemRepo();
  const ok = await save(repo, U.mgrK, { mode: "insert", id: NEW_ID, fields: { ...FIELDS, reason: "x".repeat(2000), new_sum: 0 },
    items: Array.from({ length: STORNO_ITEMS_MAX }, (_, i) => ({ ...ITEMS[0], sap_code: "x".repeat(200), article_name: "y".repeat(500), line_no: i + 1 })) });
  eq([ok.status, ok.data.items], [200, STORNO_ITEMS_MAX], "точно на лимитите");
});

Deno.test("storno_save: функцията пада → 500, нищо не е записано (транзакция)", async () => {
  const repo = new MemRepo();
  repo.failInsert = true;
  const sK = stornoOf(repo, K);
  const r = await save(repo, U.mgrK, { mode: "update", id: sK.id });
  eq([r.status, r.data.reason], [500, "internal"], "статус");
  eq(itemsOf(repo, sK.id).map((i) => i.sap_code), ["123456"], "старите артикули са си там");
});

// 22.12.2026: свободната причина е задължителна — нова и редакция.
Deno.test("storno_save: без причина → 400 „Липсва причина.“, без запис; с причина → 200", async () => {
  const { reason: _r, ...noReason } = FIELDS;
  for (const mode of ["insert", "update"]) {
    for (const fields of [noReason, { ...FIELDS, reason: "" }, { ...FIELDS, reason: "   " }, { ...FIELDS, reason: null }]) {
      const repo = new MemRepo();
      const id = mode === "insert" ? NEW_ID : stornoOf(repo, K).id;
      const r = await save(repo, U.mgrK, { mode, id, fields });
      eq([r.status, r.data.reason, r.data.message], [400, "bad_request", "Липсва причина."], mode + " " + JSON.stringify((fields as Row).reason));
      eq(repo.writes, [], mode + ": без запис");
    }
    const repo = new MemRepo();
    const id = mode === "insert" ? NEW_ID : stornoOf(repo, K).id;
    const ok = await save(repo, U.mgrK, { mode, id, fields: { ...FIELDS, reason: "  счупен " } });
    eq([ok.status, (repo.rpcs[0].fields as Row).reason], [200, "счупен"], mode + " с причина (trim)");
  }
});

// ── 3б-1б: вид на причината, клиентска заявка, № рекламация ─────────────────
const rowOf = (repo: MemRepo, id: unknown) => repo.t.kasa_storno.find((x) => x.id === id)!;

Deno.test("3б-1б: заявка БЕЗ новите ключове минава както досега; при редакция пази записаното", async () => {
  const repo = new MemRepo();
  const r = await save(repo, U.mgrK, { mode: "insert", id: NEW_ID });
  eq(r.status, 200, "insert без вида — минава (старият kasa.js в кеша)");
  const f = repo.rpcs[0].fields as Row;
  eq(["reason_kind", "client_order_id", "client_order_num", "complaint_no"].filter((k) => k in f), [], "към функцията не отиват ключове, които ги няма");
  // Записан вид → редакция от стария клиент (без ключовете) не го трие.
  const sK = stornoOf(repo, K);
  Object.assign(sK, { reason_kind: "complaint", complaint_no: "6314" });
  const u = await save(repo, U.mgrK, { mode: "update", id: sK.id });
  eq(u.status, 200, "update без ключовете");
  eq([sK.reason_kind, sK.complaint_no], ["complaint", "6314"], "видът и номерът остават");
});

Deno.test("3б-1б: всеки от 6-те вида минава; друг вид → 400 без запис", async () => {
  for (const kind of ["wrong_buy", "exchange", "deposit", "other"]) {
    const repo = new MemRepo();
    const r = await save(repo, U.mgrK, { mode: "insert", id: NEW_ID, fields: { ...FIELDS, reason_kind: kind } });
    eq(r.status, 200, kind);
    const row = rowOf(repo, NEW_ID);
    eq([row.reason_kind, row.client_order_id, row.client_order_num, row.complaint_no], [kind, null, null, null], kind + ": другите полета — null");
  }
  for (const kind of ["complaint_x", "", 5, "CLIENT_ORDER", ["other"]]) {
    const repo = new MemRepo();
    const r = await save(repo, U.mgrK, { mode: "insert", id: NEW_ID, fields: { ...FIELDS, reason_kind: kind } });
    eq([r.status, repo.writes.length], [400, 0], "вид " + JSON.stringify(kind));
  }
});

Deno.test("3б-1б: клиентска поръчка с избор — сървърът записва in_num; чужд обект → 400", async () => {
  const repo = new MemRepo();
  const r = await save(repo, U.mgrK, { mode: "insert", id: NEW_ID,
    fields: { ...FIELDS, reason_kind: "client_order", client_order_id: CO_K, client_order_num: "подменен текст 1", complaint_no: "99" } });
  eq(r.status, 200, "своя заявка");
  const row = rowOf(repo, NEW_ID);
  eq([row.reason_kind, row.client_order_id, row.client_order_num, row.complaint_no], ["client_order", CO_K, "Кърджали-0042", null],
    "номерът — in_num от базата, не от тялото; № рекламация — null при друг вид");
  // Заявка на Раднево към сторно на Кърджали — 400, нищо.
  const repo2 = new MemRepo();
  const bad = await save(repo2, U.mgrK, { mode: "insert", id: NEW_ID, fields: { ...FIELDS, reason_kind: "client_order", client_order_id: CO_R } });
  eq([bad.status, bad.data.reason, repo2.writes.length], [400, "client_order_store", 0], "client_order_id от друг обект → 400");
  // Несъществуваща заявка — 400.
  const repo3 = new MemRepo();
  const miss = await save(repo3, U.mgrK, { mode: "insert", id: NEW_ID, fields: { ...FIELDS, reason_kind: "client_order", client_order_id: NEW_ID } });
  eq([miss.status, repo3.writes.length], [400, 0], "несъществуваща заявка");
  // Невалиден id — 400.
  const repo4 = new MemRepo();
  eq((await save(repo4, U.mgrK, { mode: "insert", id: NEW_ID, fields: { ...FIELDS, reason_kind: "client_order", client_order_id: "abc" } })).status, 400, "невалиден uuid");
});

Deno.test("3б-1б: admin редактира сторно на Раднево — заявката се сверява с обекта на РЕДА", async () => {
  const repo = new MemRepo();
  const sR = stornoOf(repo, R);
  const ok = await save(repo, U.admin, { mode: "update", id: sR.id, fields: { ...FIELDS, reason_kind: "client_order", client_order_id: CO_R } });
  eq(ok.status, 200, "заявка на Раднево към сторно на Раднево");
  eq(rowOf(repo, sR.id).client_order_num, "Раднево-0007", "in_num");
  const bad = await save(repo, U.admin, { mode: "update", id: sR.id, fields: { ...FIELDS, reason_kind: "client_order", client_order_id: CO_K } });
  eq(bad.status, 400, "заявка на Кърджали към сторно на Раднево — 400, макар admin да вижда и двата");
  eq(rowOf(repo, sR.id).client_order_id, CO_R, "редът не е пипнат");
});

Deno.test("3б-1б: ръчен номер на заявка — поне една цифра; № рекламация — поне една цифра", async () => {
  const run = async (extra: Row) => {
    const repo = new MemRepo();
    const r = await save(repo, U.mgrK, { mode: "insert", id: NEW_ID, fields: { ...FIELDS, ...extra } });
    return { r, repo };
  };
  let x = await run({ reason_kind: "client_order", client_order_id: null, client_order_num: " Р-12 " });
  eq(x.r.status, 200, "ръчен с цифра");
  eq([rowOf(x.repo, NEW_ID).client_order_id, rowOf(x.repo, NEW_ID).client_order_num], [null, "Р-12"], "ръчен — trim, без id");
  x = await run({ reason_kind: "client_order", client_order_id: null, client_order_num: "няма номер" });
  eq([x.r.status, x.repo.writes.length], [400, 0], "ръчен без цифра → 400");
  x = await run({ reason_kind: "complaint", complaint_no: "№ 6314" });
  eq([x.r.status, rowOf(x.repo, NEW_ID).complaint_no], [200, "№ 6314"], "рекламация с цифра");
  x = await run({ reason_kind: "complaint", complaint_no: "протокол" });
  eq([x.r.status, x.repo.writes.length], [400, 0], "рекламация без цифра → 400");
  x = await run({ reason_kind: "complaint", complaint_no: 6314 });
  eq(x.r.status, 400, "число вместо текст → 400");
  x = await run({ reason_kind: "complaint", complaint_no: "1".repeat(101) });
  eq(x.r.status, 400, "над 100 знака → 400");
  x = await run({ reason_kind: "complaint", complaint_no: "1".repeat(100) });
  eq(x.r.status, 200, "точно 100 знака");
});

Deno.test("3б-1б: смяна на вида от клиентска поръчка на друг чисти номера на заявката", async () => {
  const repo = new MemRepo();
  const sK = stornoOf(repo, K);
  Object.assign(sK, { reason_kind: "client_order", client_order_id: CO_K, client_order_num: "Кърджали-0042" });
  const r = await save(repo, U.mgrK, { mode: "update", id: sK.id, fields: { ...FIELDS, reason_kind: "exchange" } });
  eq(r.status, 200, "update");
  eq([sK.reason_kind, sK.client_order_id, sK.client_order_num, sK.complaint_no], ["exchange", null, null, null], "чисто");
});

Deno.test("3б-1б: report_rows cross_kasa — storno_week носи вида и номерата", async () => {
  const repo = new MemRepo();
  await call(repo, U.admin, { action: "report_rows", kind: "cross_kasa", from_stamp: "2026-11-01T00:00:00Z", from_iso: "2026-11-01", to_iso: "2026-11-30" });
  const q = repo.queries.find((x) => x.table === "kasa_storno" && x.gte && x.gte[0] === "storno_date")!;
  for (const c of ["reason_kind", "client_order_num", "complaint_no"]) assert(q.select.split(",").indexOf(c) >= 0, "колона " + c);
});

Deno.test("storno_return: admin и accounting в обхвата; статус + одит; вече върнато → 409; обектът не може", async () => {
  const repo = new MemRepo();
  const sSH = stornoOf(repo, SH), sK = stornoOf(repo, K);
  const r = await call(repo, U.accAsg, { action: "storno_return", id: sSH.id, reason: "  защо по-малко?  " });
  eq([r.status, r.data.status, r.data.store], [200, "returned", SH], "accounting с assigned — своя обект");
  const row = repo.t.kasa_storno.find((x) => x.id === sSH.id)!;
  eq([row.status, row.return_reason, row.returned_by, row.store_comment, row.returned_at],
    ["returned", "защо по-малко?", U.accAsg.display_name, null, "2026-11-19T10:00:00.000Z"], "полетата (време — от сървъра)");
  eq([repo.audits[0].event, repo.audits[0].store_name], ["kasa_storno_return", SH], "одит");
  eq((await call(repo, U.accAsg, { action: "storno_return", id: sSH.id, reason: "пак" })).status, 409, "вече върнато");
  eq((await call(repo, U.accAsg, { action: "storno_return", id: sK.id, reason: "x" })).status, 404, "извън assigned");
  eq((await call(repo, U.admin, { action: "storno_return", id: sK.id, reason: "   " })).status, 400, "празна причина");
  eq((await call(repo, U.admin, { action: "storno_return", id: sK.id, reason: "ok" })).status, 200, "admin — всички");
  for (const who of [U.mgrK, U.kasaR, U.ctrl, U.sklK]) {
    eq((await call(repo, who, { action: "storno_return", id: sK.id, reason: "x" })).status, 403, who.role + " не връща");
  }
});

Deno.test("storno_resubmit: само върната бележка на своя обект; статус + одит", async () => {
  const repo = new MemRepo();
  const sK = stornoOf(repo, K), sR = stornoOf(repo, R);
  eq((await call(repo, U.mgrK, { action: "storno_resubmit", id: sK.id, comment: "обяснение" })).status, 409, "не е върната → 409");
  await call(repo, U.admin, { action: "storno_return", id: sK.id, reason: "защо?" });
  eq((await call(repo, U.mgrK, { action: "storno_resubmit", id: sK.id, comment: "  " })).status, 400, "празно пояснение");
  eq((await call(repo, U.mgrK, { action: "storno_resubmit", id: sR.id, comment: "x" })).status, 404, "чужд обект");
  const r = await call(repo, U.mgrK, { action: "storno_resubmit", id: sK.id, comment: " клиентът сам поиска " });
  eq([r.status, r.data.status], [200, "resubmitted"], "минава");
  const row = repo.t.kasa_storno.find((x) => x.id === sK.id)!;
  eq([row.status, row.store_comment, row.resubmitted_by, row.store_name], ["resubmitted", "клиентът сам поиска", U.mgrK.display_name, K], "полетата");
  eq(repo.audits.map((a) => a.event), ["kasa_storno_return", "kasa_storno_resubmit"], "одит");
});

// ── Остаряла storno_items_save (стария kasa.js; маха се при 3д) — тестовете от етап 2, непроменени ──
Deno.test("storno_items_save: свой обект — старите се трият, новите се записват, storno_id от сървъра", async () => {
  const repo = new MemRepo();
  const sK = stornoOf(repo, K);
  const r = await call(repo, U.mgrK, { action: "storno_items_save", storno_id: sK.id,
    items: ITEMS.map((x) => ({ ...x, storno_id: "00000000-0000-4000-8000-999999999999" })) });
  eq(r.status, 200, "статус"); eq([r.data.removed, r.data.added], [1, 3], "1 изтрит, 3 записани");
  const got = itemsOf(repo, sK.id).map((i) => [i.kind, i.sap_code, i.article_name, i.line_no]);
  eq(got, [["returned", "111", "Стол", 1], ["returned", "222", null, 2], ["replacement", "333", null, 1]], "редовете (trim, празно име → null)");
  eq(repo.t.kasa_storno_items.filter((i) => i.storno_id === "00000000-0000-4000-8000-999999999999").length, 0, "storno_id от тялото на реда се игнорира");
  eq(repo.writes.slice(0, 2), ["DELETE kasa_storno_items.storno_id=" + sK.id, "INSERT kasa_storno_items x3"], "ред: изтриване, после запис");
  eq(repo.audits.length, 1, "одит"); eq(repo.audits[0].event, "kasa_storno_items_save", "одит: събитие");
  eq([repo.audits[0].store_name, repo.audits[0].user_email], [K, U.mgrK.email], "одит: обект и имейл от users");
});

Deno.test("storno_items_save: празен списък → само изтриване; kasa на своя обект; admin на чужд", async () => {
  const repo = new MemRepo();
  const sR = stornoOf(repo, R);
  const r = await call(repo, U.kasaR, { action: "storno_items_save", storno_id: sR.id, items: [] });
  eq([r.status, r.data.removed, r.data.added], [200, 1, 0], "kasa, празно");
  eq(repo.writes.filter((w) => w.startsWith("INSERT")).length, 0, "без INSERT при празен списък");
  const sSH = stornoOf(repo, SH);
  const a = await call(repo, U.admin, { action: "storno_items_save", storno_id: sSH.id, items: ITEMS });
  eq([a.status, a.data.added], [200, 3], "admin — всички обекти");
});

Deno.test("storno_items_save: чуждо сторно → 404 и НИЩО не се трие", async () => {
  const repo = new MemRepo();
  const sR = stornoOf(repo, R);
  const r = await call(repo, U.mgrK, { action: "storno_items_save", storno_id: sR.id, items: ITEMS });
  eq(r.status, 404, "чуждо"); eq(repo.writes, [], "без запис");
  eq(itemsOf(repo, sR.id).length, 1, "артикулът на Р е непокътнат");
  const n = await call(repo, U.mgrK, { action: "storno_items_save", storno_id: "00000000-0000-4000-8000-777777777777", items: ITEMS });
  eq(n.status, 404, "несъществуващо");
});

Deno.test("storno_items_save / storno_delete: роли без запис → 403, без нито един запис", async () => {
  for (const who of [U.accAll, U.accAsg, U.ctrl, U.logi, U.sklK]) {
    const repo = new MemRepo();
    const sid = stornoOf(repo, who.store_name === K ? K : SH).id;
    for (const body of [{ action: "storno_items_save", storno_id: sid, items: ITEMS }, { action: "storno_delete", id: sid }]) {
      const r = await call(repo, who, body);
      eq(r.status, 403, who.role + " " + body.action); eq(r.data.reason, "forbidden", who.role + " причина");
    }
    eq(repo.writes, [], who.role + ": без запис");
  }
});

Deno.test("storno_items_save: невалидни артикули → 400 преди изтриването", async () => {
  const bads: unknown[] = [
    null, "x", [null], [{ ...ITEMS[0], kind: "other" }], [{ ...ITEMS[0], sap_code: "  " }], [{ ...ITEMS[0], sap_code: 5 }],
    [{ ...ITEMS[0], sap_code: "x".repeat(201) }], [{ ...ITEMS[0], article_name: 7 }], [{ ...ITEMS[0], article_name: "x".repeat(501) }],
    [{ ...ITEMS[0], line_no: 0 }], [{ ...ITEMS[0], line_no: 1.5 }], [{ ...ITEMS[0], line_no: "1" }],
    Array.from({ length: STORNO_ITEMS_MAX + 1 }, (_, i) => ({ ...ITEMS[0], line_no: i + 1 })),
  ];
  for (const items of bads) {
    const repo = new MemRepo();
    const sK = stornoOf(repo, K);
    const r = await call(repo, U.mgrK, { action: "storno_items_save", storno_id: sK.id, items });
    eq(r.status, 400, "лоши: " + JSON.stringify(items).slice(0, 60)); eq(repo.writes, [], "без запис: " + JSON.stringify(items).slice(0, 40));
  }
  // Точно на лимита — минава.
  const repo = new MemRepo();
  const sK = stornoOf(repo, K);
  const ok = await call(repo, U.mgrK, { action: "storno_items_save", storno_id: sK.id,
    items: Array.from({ length: STORNO_ITEMS_MAX }, (_, i) => ({ ...ITEMS[0], sap_code: "x".repeat(200), article_name: "y".repeat(500), line_no: i + 1 })) });
  eq([ok.status, ok.data.added], [200, STORNO_ITEMS_MAX], "точно 200 реда, 200 знака код, 500 знака име");
  const badId = await call(repo, U.mgrK, { action: "storno_items_save", storno_id: "1; delete", items: [] });
  eq(badId.status, 400, "невалиден storno_id");
});

Deno.test("storno_items_save: паднал запис след изтриването → 500 items_not_saved (ясно съобщение)", async () => {
  const repo = new MemRepo();
  repo.failInsert = true;
  const sK = stornoOf(repo, K);
  const r = await call(repo, U.mgrK, { action: "storno_items_save", storno_id: sK.id, items: ITEMS });
  eq([r.status, r.data.reason], [500, "items_not_saved"], "статус и причина");
  assert(/запази бележката отново/.test(String(r.data.message)), "съобщението казва какво да се направи");
});

Deno.test("storno_delete: свой → изтрит + каскада на артикулите + одит със снимка; чужд → 404", async () => {
  const repo = new MemRepo();
  const sK = stornoOf(repo, K), sR = stornoOf(repo, R);
  const foreign = await call(repo, U.mgrK, { action: "storno_delete", id: sR.id });
  eq(foreign.status, 404, "чуждо"); eq(repo.writes, [], "чуждо: без запис");
  const r = await call(repo, U.mgrK, { action: "storno_delete", id: sK.id });
  eq([r.status, r.data.deleted], [200, 1], "свое");
  eq(repo.t.kasa_storno.some((x) => x.id === sK.id), false, "бележката я няма");
  eq(itemsOf(repo, sK.id).length, 0, "артикулите — каскадно");
  eq(repo.t.kasa_storno.some((x) => x.id === sR.id), true, "чуждата е непокътната");
  eq(repo.audits[0].event, "kasa_storno_delete", "одит");
  eq([repo.audits[0].details.returned_sum, repo.audits[0].details.storno_date], [100, "2026-11-10"], "одит: снимка на изтритото");
  const again = await call(repo, U.mgrK, { action: "storno_delete", id: sK.id });
  eq(again.status, 404, "второ изтриване → 404");
  const admin = await call(repo, U.admin, { action: "storno_delete", id: sR.id });
  eq(admin.status, 200, "admin — чужд обект");
  eq((await call(repo, U.mgrK, { action: "storno_delete", id: "abc" })).status, 400, "невалиден id");
});

Deno.test("storno_*: изтекъл пропуск → 401 без нито едно обръщение към базата", async () => {
  const repo = new MemRepo();
  const sid = stornoOf(repo, K).id;
  for (const body of [{ action: "storno_items_save", storno_id: sid, items: ITEMS }, { action: "storno_save", mode: "update", id: sid, fields: FIELDS, items: ITEMS }, { action: "storno_delete", id: sid },
    { action: "storno_return", id: sid, reason: "x" }, { action: "storno_resubmit", id: sid, comment: "x" }]) {
    const r = await call(repo, U.mgrK, body, { now: NOW + 13 * 3600 });
    eq(r.status, 401, body.action);
  }
  eq(repo.calls, 0, "repo не се пипа");
});

Deno.test("guardWrite: запис само в kasa_storno(id) и kasa_storno_items(storno_id)", () => {
  guardWrite("kasa_storno", "id"); guardWrite("kasa_storno_items", "storno_id"); guardWrite("kasa_storno_items");
  for (const [t, c] of [["kasa_reports", "id"], ["kasa_storno", "store_name"], ["kasa_storno_items", "id"], ["users", undefined]] as const) {
    let threw = false;
    try { guardWrite(t, c); } catch { threw = true; }
    assert(threw, t + "." + c);
  }
});

Deno.test("guardQuery: заявка без обхват, без таван или без подредба не тръгва", () => {
  const base: Query = { table: "kasa_reports", select: "*", stores: [K], order: ["id.asc"], cap: 10 };
  guardQuery(base);
  for (const [name, q] of [["празен обхват", { ...base, stores: [] }], ["без таван", { ...base, cap: 0 }], ["без подредба", { ...base, order: [] }]] as const) {
    let threw = false;
    try { guardQuery(q as Query); } catch { threw = true; }
    assert(threw, name);
  }
});

// ── Вечерен оборот (етап 3в, 02.12.2026) ──────────────────────────────────
// NOW = 19.11.2026 12:00 по София. В seed всеки обект има ред за 18.11.
const F = { total_turnover: 1000, cash_turnover: 600, card_turnover: 400, bank_turnover: 0, customers: 50, note: "н" };
const accK: User = { ...U.accAll, id: nid(), email: "acck@x", store_name: K };
const kasaCO: User = { ...U.kasaR, id: nid(), email: "kco@x", store_name: CO };
const oborotOf = (repo: MemRepo, s: string, d: string) => repo.t.daily_turnover.filter((r) => r.store_name === s && r.date === d);

Deno.test("oborot_save обект: своя обект, днес по София; подадена стара дата се игнорира; created_by от users", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.mgrK, { action: "oborot_save", date: "2026-11-10", fields: F });
  eq(r.status, 200, "записано");
  eq([r.data.store, r.data.date], [K, "2026-11-19"], "обект и дата от сървъра");
  eq(oborotOf(repo, K, "2026-11-10").length, 0, "старата дата не е записана");
  const row = oborotOf(repo, K, "2026-11-19")[0];
  eq([row.total_turnover, row.customers, row.note, row.created_by], [1000, 50, "н", "Управител К"], "полетата");
  eq(repo.audits.length, 0, "без audit_log (решение 4)");
  // kasa на своя обект — също; след полунощ по София (22:30 UTC) денят е следващият.
  const t2 = Math.floor(Date.parse("2026-11-19T22:30:00Z") / 1000);
  const tok = await signSession({ uid: U.kasaR.id, role: U.kasaR.role, email: U.kasaR.email }, t2 - 60);
  const r2 = await call(repo, U.kasaR, { action: "oborot_save", fields: F }, { now: t2, token: tok });
  eq([r2.status, r2.data.date], [200, "2026-11-20"], "kasa, денят по София");
});

Deno.test("oborot_save обект: чужд обект → 403, нищо не се записва", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.mgrK, { action: "oborot_save", store: R, fields: F });
  eq([r.status, r.data.reason], [403, "forbidden_store"], "чужд обект");
  eq(repo.writes.length, 0, "без запис");
});

Deno.test("oborot_save: заета дата → 409 (обект втори път; ЦО за ден със запис)", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.mgrK, { action: "oborot_save", fields: F })).status, 200, "първият");
  const r = await call(repo, U.mgrK, { action: "oborot_save", fields: F });
  eq([r.status, r.data.reason], [409, "conflict"], "вторият — 409");
  const c = await call(repo, U.accAll, { action: "oborot_save", store: R, date: "2026-11-18", fields: F });
  eq(c.status, 409, "ЦО за 18.11 на Раднево — 409");
  eq(oborotOf(repo, R, "2026-11-18").length, 1, "редът е един");
});

Deno.test("oborot_save ЦО: избран обект и минал ден; бъдеща дата / без обект / ЦО / извън обхвата → отказ", async () => {
  const repo = new MemRepo();
  const ok = await call(repo, U.accAll, { action: "oborot_save", store: R, date: "2026-11-17", fields: F });
  eq([ok.status, ok.data.store, ok.data.date], [200, R, "2026-11-17"], "минал ден за Раднево");
  eq(oborotOf(repo, R, "2026-11-17")[0].created_by, "Счетоводство", "created_by");
  const fut = await call(repo, U.admin, { action: "oborot_save", store: R, date: "2026-11-20", fields: F });
  eq([fut.status, fut.data.reason], [400, "future_date"], "бъдеща дата");
  eq((await call(repo, U.admin, { action: "oborot_save", fields: F })).status, 400, "без обект");
  eq((await call(repo, U.admin, { action: "oborot_save", store: CO, fields: F })).status, 400, "Централен офис не подава");
  eq((await call(repo, U.accAsg, { action: "oborot_save", store: K, date: "2026-11-17", fields: F })).status, 403, "accounting с assigned — чужд");
  eq(repo.writes.length, 1, "само един запис");
});

Deno.test("oborot_*: accounting извън ЦО, kasa в ЦО, controlling, logistics, склад → 403", async () => {
  const repo = new MemRepo();
  repo.users.push(accK, kasaCO);
  for (const who of [accK, kasaCO, U.ctrl, U.logi, U.sklK]) {
    const r = await call(repo, who, { action: "oborot_save", store: K, fields: F });
    eq(r.status, 403, who.email + " oborot_save");
  }
  const id = oborotOf(repo, K, "2026-11-18")[0].id;
  for (const who of [accK, U.mgrK, U.kasaR]) {
    const r = await call(repo, who, { action: "oborot_edit", id, fields: F });
    eq(r.status, 403, who.email + " oborot_edit");
  }
  eq(repo.writes.length, 0, "без запис");
});

Deno.test("oborot_save: числата — dtValidate (10%), крайно число, бял списък на полетата", async () => {
  const repo = new MemRepo();
  const bad = async (fields: Record<string, unknown>) => (await call(repo, U.mgrK, { action: "oborot_save", fields })).status;
  eq(await bad({ ...F, cash_turnover: 400 }), 400, "разминаване 200 при праг 100");
  eq(await bad({ ...F, total_turnover: "1000" }), 400, "низ вместо число");
  eq(await bad({ ...F, customers: 1.5 }), 400, "дробни клиенти");
  eq(await bad({ ...F, store_name: R }), 400, "store_name в полетата");
  eq(await bad({ ...F, created_by: "x" }), 400, "created_by в полетата");
  eq(await bad({ ...F, note: 5 }), 400, "забележка число");
  eq(repo.writes.length, 0, "без запис");
  const r = await call(repo, U.mgrK, { action: "oborot_save", fields: { ...F, cash_turnover: 550, bank_turnover: undefined } });
  eq(r.status, 200, "разминаване 50 (< 100) минава; банката по подразбиране 0");
  eq(oborotOf(repo, K, "2026-11-19")[0].bank_turnover, 0, "bank_turnover 0");
  const msg = (await call(repo, U.kasaR, { action: "oborot_save", fields: { ...F, cash_turnover: 400 } })).data.message;
  assert(String(msg).indexOf("допустимо е до 100.00 EUR") >= 0, "съобщението е от dtValidate: " + msg);
});

Deno.test("oborot_edit ЦО: числа + забележка, дата към свободна → минава; към заета → 409; бъдеща → 400", async () => {
  const repo = new MemRepo();
  const row = oborotOf(repo, K, "2026-11-18")[0];
  const note = "x\nКоригирано 19.11.2026 от С: общ";
  const r = await call(repo, U.accAll, { action: "oborot_edit", id: row.id, fields: { ...F, total_turnover: 1200, cash_turnover: 800, note } });
  eq(r.status, 200, "корекция");
  eq([row.total_turnover, row.note, row.date, row.store_name], [1200, note, "2026-11-18", K], "полетата");
  const mv = await call(repo, U.admin, { action: "oborot_edit", id: row.id, date: "2026-11-15", fields: F });
  eq([mv.status, row.date], [200, "2026-11-15"], "дата към свободна");
  repo.t.daily_turnover.push({ id: nid(), store_name: K, date: "2026-11-16", total_turnover: 1 });
  const w0 = repo.writes.length;
  const tk = await call(repo, U.admin, { action: "oborot_edit", id: row.id, date: "2026-11-16", fields: F });
  eq([tk.status, tk.data.reason, row.date], [409, "conflict", "2026-11-15"], "заета дата — 409, без промяна");
  eq(repo.writes.length, w0, "заета дата — проверката е ПРЕДИ записа (UPDATE не тръгва)");
  const fu = await call(repo, U.admin, { action: "oborot_edit", id: row.id, date: "2026-11-20", fields: F });
  eq([fu.status, row.date], [400, "2026-11-15"], "бъдеща дата");
  const same = await call(repo, U.admin, { action: "oborot_edit", id: row.id, date: "2026-11-15", fields: F });
  eq(same.status, 200, "същата дата не е заета от самия ред");
});

Deno.test("oborot_edit: ред извън обхвата → 404; невалиден id → 400; бял списък", async () => {
  const repo = new MemRepo();
  const rowK = oborotOf(repo, K, "2026-11-18")[0];
  const r = await call(repo, U.accAsg, { action: "oborot_edit", id: rowK.id, fields: F });
  eq(r.status, 404, "accounting с assigned [Шумен] — ред на Кърджали");
  eq((await call(repo, U.admin, { action: "oborot_edit", id: "abc", fields: F })).status, 400, "невалиден id");
  eq((await call(repo, U.admin, { action: "oborot_edit", id: rowK.id, fields: { ...F, store_name: R } })).status, 400, "store_name в полетата");
  eq(repo.writes.length, 0, "без запис");
  eq(rowK.store_name, K, "обектът непокътнат");
});

Deno.test("oborot_*: изтекъл пропуск → 401 при 0 обръщения към repo", async () => {
  const repo = new MemRepo();
  const id = oborotOf(repo, K, "2026-11-18")[0].id;
  const cases: [User, Record<string, unknown>][] = [[U.mgrK, { action: "oborot_save", fields: F }], [U.admin, { action: "oborot_edit", id, fields: F }]];
  for (const [who, body] of cases) {
    const r = await call(repo, who, body, { now: NOW + 13 * 3600 });
    eq(r.status, 401, String(body.action));
  }
  eq(repo.calls, 0, "repo не се пипа");
});

Deno.test("guardWrite: daily_turnover — запис да, изтриване не", () => {
  guardWrite("daily_turnover");
  let threw = false;
  try { guardWrite("daily_turnover", "id"); } catch { threw = true; }
  assert(threw, "изтриване по id");
});

// ── Документи (етап 3б-2, 03.12.2026): doc_upload_url + doc_register ─────
const DOC = { action: "doc_upload_url", date: "2026-11-19", report_type: "pos", doc_type: "z_report", file_name: "z.jpg", size: 5000, mime: "image/jpeg" };
async function upload(repo: MemRepo, who: User, extra: Record<string, unknown> = {}) {
  return await call(repo, who, { ...DOC, ...extra });
}
// Качване „на ръка“ в паметта на storage — както би направил PUT към адреса.
function put(repo: MemRepo, path: string, size = 5000, mime = "image/jpeg") { repo.objects[path] = { size, mime }; }
const docsOf = (repo: MemRepo, path: string) => repo.t.kasa_documents.filter((r) => r.file_url === path);

Deno.test("doc_upload_url обект: пътят е от сървъра — stores.id на своя обект, ден, видове, разширение от вида", async () => {
  const repo = new MemRepo();
  const r = await upload(repo, U.mgrK, { file_name: "../../R/evil.pdf", mime: "image/png", date: "2026-11-10" });
  eq(r.status, 200, "минава");
  const p = String(r.data.path);
  assert(DOC_PATH.test(p), "форматът на пътя: " + p);
  assert(p.startsWith("s/" + STORE_ID[K] + "/2026-11-10/pos_z_report_"), "обектът и денят: " + p);
  assert(p.endsWith(".png"), "разширението е от вида, не от името: " + p);
  assert(p.indexOf("evil") < 0 && p.indexOf("..") < 0, "нищо от името не влиза в пътя");
  eq(r.data.upload_url, "https://up.example/object/upload/sign/kasa-docs/" + p + "?token=t", "подписаният адрес е за същия път");
  eq(repo.writes.length, 0, "стъпка 1 не пише в базата");
  const r2 = await upload(repo, U.mgrK);
  assert(r2.data.path !== p, "два пъти — два различни пътя");
});

Deno.test("doc_upload_url: чужд обект → 403; бъдещ ден, невалидни видове, без име → 400; без подпис", async () => {
  const repo = new MemRepo();
  const f = await upload(repo, U.mgrK, { store: R });
  eq([f.status, f.data.reason], [403, "forbidden_store"], "manager на Кърджали иска Раднево");
  eq((await upload(repo, U.mgrK, { date: "2026-11-20" })).status, 400, "бъдещ ден (днес по София 19.11)");
  eq((await upload(repo, U.mgrK, { report_type: "glavna" })).status, 400, "непознат report_type");
  eq((await upload(repo, U.mgrK, { doc_type: "x/../y" })).status, 400, "непознат doc_type");
  eq((await upload(repo, U.mgrK, { file_name: " \u0000 " })).status, 400, "празно име");
  eq(repo.uploads.length, 0, "нито един подписан адрес");
});

Deno.test("doc_upload_url: размер — над 15 MB → 400 too_big; точно 15 MB минава; 0 / дробно → 400", async () => {
  const repo = new MemRepo();
  const big = await upload(repo, U.kasaR, { size: DOC_MAX_BYTES + 1 });
  eq([big.status, big.data.reason], [400, "too_big"], "15 MB + 1 байт");
  assert(String(big.data.message).indexOf("15 MB") >= 0, "съобщението казва лимита: " + big.data.message);
  eq((await upload(repo, U.kasaR, { size: 0 })).status, 400, "0 байта");
  eq((await upload(repo, U.kasaR, { size: 10.5 })).status, 400, "дробно");
  eq((await upload(repo, U.kasaR, { size: "5000" })).status, 400, "низ");
  eq(repo.uploads.length, 0, "без подпис при отказ");
  eq((await upload(repo, U.kasaR, { size: DOC_MAX_BYTES })).status, 200, "точно на лимита");
  eq(DOC_MAX_BYTES, 15728640, "15 MB = 15728640 (като в bucket-а)");
});

Deno.test("doc_upload_url: вид — BMP, Excel, празно → 400 bad_type; JPG / PNG / PDF минават", async () => {
  const repo = new MemRepo();
  for (const m of ["image/bmp", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "", "image/jpg", "IMAGE/JPEG"]) {
    const r = await upload(repo, U.mgrK, { mime: m });
    eq([r.status, r.data.reason], [400, "bad_type"], "вид " + m);
  }
  const bmp = await upload(repo, U.mgrK, { mime: "image/bmp" });
  assert(String(bmp.data.message).indexOf("BMP запази като JPG") >= 0, "съобщението: " + bmp.data.message);
  eq(repo.uploads.length, 0, "без подпис при отказ");
  for (const [m, ext] of [["image/jpeg", ".jpg"], ["image/png", ".png"], ["application/pdf", ".pdf"]]) {
    const r = await upload(repo, U.mgrK, { mime: m });
    eq(r.status, 200, m);
    assert(String(r.data.path).endsWith(ext), m + " → " + ext);
  }
});

Deno.test("doc_register: файлът е в storage → ред в kasa_documents (размер/вид от storage) + audit_log", async () => {
  const repo = new MemRepo();
  const u = await upload(repo, U.mgrK, { size: 10 });
  const path = String(u.data.path);
  put(repo, path, 4321, "image/jpeg");
  const r = await call(repo, U.mgrK, { action: "doc_register", path, file_name: "z-отчет.jpg", file_size: 1, store_name: R, uploaded_by: "хакер" });
  eq(r.status, 200, "вписване");
  const rows = docsOf(repo, path);
  eq(rows.length, 1, "един ред");
  eq([rows[0].store_name, rows[0].date, rows[0].report_type, rows[0].doc_type, rows[0].file_name, rows[0].file_size, rows[0].uploaded_by],
    [K, "2026-11-19", "pos", "z_report", "z-отчет.jpg", 4321, "Управител К"], "полетата — от пътя, от storage и от users");
  eq(repo.audits.length, 1, "одит");
  eq([repo.audits[0].event, repo.audits[0].store_name, repo.audits[0].user_email, (repo.audits[0].details as Row).size],
    ["kasa_doc_upload", K, U.mgrK.email, 4321], "одитът");
});

Deno.test("doc_register: повторно вписване на същия път → 409, втори ред няма", async () => {
  const repo = new MemRepo();
  const path = String((await upload(repo, U.kasaR)).data.path);
  put(repo, path);
  eq((await call(repo, U.kasaR, { action: "doc_register", path, file_name: "a.jpg" })).status, 200, "първо");
  const w0 = repo.writes.length;
  const r = await call(repo, U.kasaR, { action: "doc_register", path, file_name: "a.jpg" });
  eq([r.status, r.data.reason], [409, "already_registered"], "второ");
  eq(repo.writes.length, w0, "без запис");
  eq(docsOf(repo, path).length, 1, "един ред");
});

Deno.test("doc_register: несъществуващ файл → 404 no_file, без ред", async () => {
  const repo = new MemRepo();
  const path = String((await upload(repo, U.mgrK)).data.path);
  const r = await call(repo, U.mgrK, { action: "doc_register", path, file_name: "z.jpg" });
  eq([r.status, r.data.reason], [404, "no_file"], "няма го в storage");
  eq(repo.writes.length, 0, "без запис"); eq(repo.audits.length, 0, "без одит");
});

Deno.test("doc_register: твърде голям или грешен вид в storage → 400, без ред", async () => {
  const repo = new MemRepo();
  const p1 = String((await upload(repo, U.mgrK)).data.path);
  put(repo, p1, DOC_MAX_BYTES + 1);
  eq((await call(repo, U.mgrK, { action: "doc_register", path: p1, file_name: "z.jpg" })).data.reason, "too_big", "голям в storage");
  const p2 = String((await upload(repo, U.mgrK)).data.path);
  put(repo, p2, 100, "image/bmp");
  eq((await call(repo, U.mgrK, { action: "doc_register", path: p2, file_name: "z.jpg" })).data.reason, "bad_type", "BMP под име .jpg");
  const p3 = String((await upload(repo, U.mgrK, { mime: "application/pdf" })).data.path);
  put(repo, p3, 100, "image/jpeg");
  eq((await call(repo, U.mgrK, { action: "doc_register", path: p3, file_name: "z.pdf" })).data.reason, "bad_type", "вид ≠ разширението на пътя");
  eq(repo.writes.length, 0, "без запис");
});

Deno.test("doc_register: чужд обект → 403; чужд/стар/измислен път → 400", async () => {
  const repo = new MemRepo();
  const path = String((await upload(repo, U.mgrK)).data.path);
  put(repo, path);
  const r = await call(repo, U.kasaR, { action: "doc_register", path, file_name: "z.jpg" });
  eq([r.status, r.data.reason], [403, "forbidden_store"], "каса Раднево вписва файл на Кърджали");
  const unknown = path.replace(STORE_ID[K], "00000000-0000-4000-8000-999999999999");
  eq((await call(repo, U.admin, { action: "doc_register", path: unknown, file_name: "z.jpg" })).status, 403, "непознат обект — и за admin");
  for (const bad of ["_____/2026-11-18/pos_z_report_1763500000000.jpg", "s/" + STORE_ID[K] + "/../x.jpg", path + "/x", path.replace(".jpg", ".bmp"),
    "S" + path.slice(1), " " + path, 42]) {
    eq((await call(repo, U.mgrK, { action: "doc_register", path: bad, file_name: "z.jpg" })).data.reason, "bad_path", "път " + bad);
  }
  eq(repo.writes.length, 0, "без запис");
});

Deno.test("doc_*: ЦО — admin за всеки обект, accounting само в обхвата; другите роли → 403", async () => {
  const repo = new MemRepo();
  const a = await upload(repo, U.admin, { store: K });
  assert(String(a.data.path).startsWith("s/" + STORE_ID[K] + "/"), "admin → Кърджали");
  put(repo, String(a.data.path));
  eq((await call(repo, U.admin, { action: "doc_register", path: a.data.path, file_name: "z.jpg" })).status, 200, "admin вписва");
  eq(docsOf(repo, String(a.data.path))[0].uploaded_by, "Админ", "uploaded_by — admin");
  const own = await upload(repo, U.admin);
  assert(String(own.data.path).startsWith("s/" + STORE_ID[CO] + "/"), "admin без обект → своя (ЦО), както kasa-docs.js днес");
  eq((await upload(repo, U.accAsg, { store: K })).status, 403, "accounting [Шумен] → Кърджали");
  const sh = await upload(repo, U.accAsg, { store: SH });
  eq(sh.status, 200, "accounting [Шумен] → Шумен");
  eq((await call(repo, U.accAsg, { action: "doc_register", path: a.data.path, file_name: "z.jpg" })).status, 403, "accounting вписва файл извън обхвата");
  for (const who of [U.sklK, U.ctrl, U.logi]) {
    eq((await upload(repo, who)).status, 403, who.role + " doc_upload_url");
    eq((await call(repo, who, { action: "doc_register", path: a.data.path, file_name: "z.jpg" })).status, 403, who.role + " doc_register");
  }
});

Deno.test("doc_*: изтекъл пропуск → 401 при 0 обръщения към repo; storage отказа подпис → 500", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.mgrK, DOC, { now: NOW + 13 * 3600 })).status, 401, "doc_upload_url");
  eq((await call(repo, U.mgrK, { action: "doc_register", path: "x", file_name: "z" }, { now: NOW + 13 * 3600 })).status, 401, "doc_register");
  eq(repo.calls, 0, "repo не се пипа");
  repo.failSign = true;
  eq((await upload(repo, U.mgrK)).data.reason, "upload_url", "без адрес → ясна грешка");
});

Deno.test("guardWrite: kasa_documents — вмъкване да, изтриване не", () => {
  guardWrite("kasa_documents");
  let threw = false;
  try { guardWrite("kasa_documents", "id"); } catch { threw = true; }
  assert(threw, "изтриване по id");
});

// ── ПОС отчети (етап 3а-1, 09.12.2026): report_save / _confirm / _unlock ──
// NOW = 19.11.2026 10:00 UTC → днес по София е 2026-11-19.
const RF: Record<string, unknown> = {
  date: "2026-11-19", pos_number: 3, cashier_name: "Мария Иванова", kasa_number: 1,
  total_turnover: 120, cash_turnover: 100, card_turnover: 20, storna_total: 0, counted_cash: 100, razlika: 0,
  bills_500: 0, bills_200: 0, bills_100: 1, bills_50: 0, bills_20: 0, bills_10: 0, bills_5: 0, bills_2: 0, bills_1: 0,
  coins_50: 0, coins_20: 0, coins_10: 0, coins_5: 0, coins_2: 0, coins_1: 0,
  inkaso_500: 0, inkaso_200: 0, inkaso_100: 0, inkaso_50: 0, inkaso_20: 0, inkaso_10: 0, inkaso_5: 0,
};
const repsOf = (repo: MemRepo, store: string, date: string, pos?: number) =>
  repo.t.kasa_reports.filter((r) => r.store_name === store && r.date === date && (pos === undefined || r.pos_number === pos));
function addRep(repo: MemRepo, over: Row): Row {
  const r: Row = { id: nid(), store_name: K, date: "2026-11-19", pos_number: 3, cashier_name: "Мария Иванова", status: "draft",
    total_turnover: 120, cash_turnover: 100, counted_cash: 100, confirmed_at: null, confirmed_by: null, ...over };
  repo.t.kasa_reports.push(r);
  return r;
}

Deno.test("report_save insert: обектът — своя от users (не от тялото), статус draft; всичките полета", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.mgrK, { action: "report_save", mode: "insert", fields: RF });
  eq([r.status, r.data.store, r.data.status], [200, K, "draft"], "нов отчет на Кърджали");
  const row = repsOf(repo, K, "2026-11-19", 3)[0];
  eq([row.store_name, row.status, row.cashier_name, row.razlika, row.bills_100], [K, "draft", "Мария Иванова", 0, 1], "записаният ред");
  eq(repo.audits.length, 0, "обикновеното „запази“ — без audit_log (решение 4)");
  // Обектът не идва от тялото — store_name в полетата е непозволено поле.
  const bad = await call(repo, U.kasaR, { action: "report_save", mode: "insert", fields: { ...RF, store_name: K } });
  eq(bad.status, 400, "store_name в полетата");
  eq(repsOf(repo, K, "2026-11-19").length, 1, "Раднево не пише в Кърджали");
});

Deno.test("report_save: непозволено поле (status, created_by, confirmed_by, inkaso_2, store_name) → 400 без запис", async () => {
  const repo = new MemRepo();
  for (const extra of [{ status: "confirmed" }, { created_by: "x" }, { confirmed_by: "x" }, { inkaso_2: 1 }, { store_name: K }, { ready_at: "2026-11-19T10:00:00Z" }]) {
    const r = await call(repo, U.mgrK, { action: "report_save", mode: "insert", fields: { ...RF, ...extra } });
    eq([r.status, r.data.reason], [400, "bad_request"], "поле " + Object.keys(extra)[0]);
  }
  eq(repo.writes.length, 0, "без запис");
});

Deno.test("report_save: невалидни числа, липсващо поле, празен касиер, бъдеща дата → 400 без запис", async () => {
  const repo = new MemRepo();
  const st = async (fields: Record<string, unknown>) => (await call(repo, U.mgrK, { action: "report_save", mode: "insert", fields })).status;
  eq(await st({ ...RF, razlika: "0" }), 400, "низ вместо число");
  eq(await st({ ...RF, total_turnover: null }), 400, "null");
  eq(await st({ ...RF, counted_cash: 1e400 }), 400, "Infinity (1e400 в JSON → null)");
  eq(await st({ ...RF, bills_100: 1.5 }), 400, "дробни купюри (integer колона)");
  eq(await st({ ...RF, pos_number: "1" }), 400, "ПОС низ");
  const { razlika: _r, ...noRaz } = RF;
  eq(await st(noRaz), 400, "липсва razlika");
  eq(await st({ ...RF, cashier_name: "   " }), 400, "празен касиер");
  eq(await st({ ...RF, date: "2026-11-20" }), 400, "бъдеща дата");
  eq(await st({ ...RF, date: "20.11.2026" }), 400, "невалидна дата");
  eq(repo.writes.length, 0, "без запис");
  // Граници, които МИНАВАТ: отрицателна разлика, дробна сума, днес.
  const ok = await call(repo, U.mgrK, { action: "report_save", mode: "insert", fields: { ...RF, razlika: -12.35, cash_turnover: 99.99, date: "2026-11-19" } });
  eq(ok.status, 200, "отрицателна разлика, дробна сума, днешна дата");
});

Deno.test("report_save insert: повторен ПОС — същият касиер → 409 same_cashier; с force → записва", async () => {
  const repo = new MemRepo();
  addRep(repo, { cashier_name: "  мария ИВАНОВА " });
  const r = await call(repo, U.mgrK, { action: "report_save", mode: "insert", fields: RF });
  eq([r.status, r.data.reason], [409, "same_cashier"], "същият касиер (нормализирано име)");
  assert(String(r.data.message).indexOf("ПОС 3") >= 0, "съобщението носи ПОС: " + r.data.message);
  eq(repsOf(repo, K, "2026-11-19", 3).length, 1, "без втори ред");
  const f = await call(repo, U.mgrK, { action: "report_save", mode: "insert", force: true, fields: RF });
  eq(f.status, 200, "force: true → втора смяна");
  eq(repsOf(repo, K, "2026-11-19", 3).length, 2, "вторият ред е записан");
  // force трябва да е точно true — низ не заобикаля въпроса.
  const s = await call(repo, U.mgrK, { action: "report_save", mode: "insert", force: "true", fields: RF });
  eq(s.status, 409, "force: \"true\" не е true");
});

Deno.test("report_save insert: различен касиер / друг ПОС / друг обект → без въпрос", async () => {
  const repo = new MemRepo();
  addRep(repo, { cashier_name: "Мария Иванова" });
  addRep(repo, { store_name: R, cashier_name: "Петър Петров", status: "returned" });
  eq((await call(repo, U.mgrK, { action: "report_save", mode: "insert", fields: { ...RF, cashier_name: "Петър Петров" } })).status, 200, "различен касиер");
  eq((await call(repo, U.mgrK, { action: "report_save", mode: "insert", fields: { ...RF, pos_number: 4 } })).status, 200, "друг ПОС");
  eq((await call(repo, U.mgrK, { action: "report_save", mode: "insert", fields: { ...RF, date: "2026-11-18" } })).status, 200, "друг ден");
});

Deno.test("report_save insert: има върнат отчет за ПОС-а → 409 returned_exists; force НЕ го заобикаля", async () => {
  const repo = new MemRepo();
  addRep(repo, { cashier_name: "Друг Касиер", status: "returned" });
  for (const force of [false, true]) {
    const r = await call(repo, U.mgrK, { action: "report_save", mode: "insert", force, fields: RF });
    eq([r.status, r.data.reason], [409, "returned_exists"], "force=" + force);
    assert(/Има върнат отчет за ПОС 3/.test(String(r.data.message)) && /Редактирай/.test(String(r.data.message)), "съобщението: " + r.data.message);
  }
  eq(repsOf(repo, K, "2026-11-19", 3).length, 1, "без нов ред");
});

Deno.test("report_save update: обектът — на реда; чернова и върнат → draft; потвърден → 409 locked", async () => {
  const repo = new MemRepo();
  const ret = addRep(repo, { store_name: R, status: "returned", return_reason: "грешка" });
  // admin в ЦО редактира върнат отчет на Раднево — обектът остава Раднево.
  const r = await call(repo, U.admin, { action: "report_save", mode: "update", id: ret.id, fields: { ...RF, cashier_name: "Поправено" } });
  eq([r.status, r.data.store], [200, R], "admin редактира върнат");
  eq([ret.store_name, ret.status, ret.cashier_name], [R, "draft", "Поправено"], "Раднево, draft, полетата");
  const dr = addRep(repo, { status: "draft" });
  eq((await call(repo, U.mgrK, { action: "report_save", mode: "update", id: dr.id, fields: { ...RF, razlika: 5 } })).status, 200, "чернова");
  eq(dr.razlika, 5, "чернова — записана");
  const cf = addRep(repo, { status: "confirmed", confirmed_by: "X" });
  const lk = await call(repo, U.mgrK, { action: "report_save", mode: "update", id: cf.id, fields: { ...RF, razlika: 9 } });
  eq([lk.status, lk.data.reason, cf.status, cf.razlika], [409, "locked", "confirmed", undefined], "потвърден не се пипа");
  // Редакцията не минава през проверката за повторен ПОС (върнатият е самият ред).
  eq(repo.audits.length, 0, "без audit_log");
});

Deno.test("report_save update: чужд обект → 404; accounting с assigned — само в обхвата; невалиден id / mode → 400", async () => {
  const repo = new MemRepo();
  const rk = addRep(repo, { store_name: K });
  eq((await call(repo, U.kasaR, { action: "report_save", mode: "update", id: rk.id, fields: RF })).status, 404, "Раднево → ред на Кърджали");
  eq((await call(repo, U.accAsg, { action: "report_save", mode: "update", id: rk.id, fields: RF })).status, 404, "accounting [Шумен] → Кърджали");
  const rs = addRep(repo, { store_name: SH, status: "returned" });
  eq((await call(repo, U.accAsg, { action: "report_save", mode: "update", id: rs.id, fields: RF })).status, 200, "accounting [Шумен] → Шумен");
  eq(rs.store_name, SH, "обектът е на реда");
  eq((await call(repo, U.admin, { action: "report_save", mode: "update", id: "abc", fields: RF })).status, 400, "невалиден id");
  eq((await call(repo, U.admin, { action: "report_save", mode: "upsert", fields: RF })).status, 400, "невалиден mode");
  eq(rk.cashier_name, "Мария Иванова", "Кърджали непокътнат");
});

Deno.test("report_save insert: accounting със собствен обект извън обхвата → 403; контролинг / логистика / склад → 403", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.accAsg, { action: "report_save", mode: "insert", fields: RF })).status, 403, "ЦО извън [Шумен]");
  for (const who of [U.ctrl, U.logi, U.sklK]) {
    eq((await call(repo, who, { action: "report_save", mode: "insert", fields: RF })).status, 403, who.email);
  }
  eq(repo.writes.length, 0, "без запис");
});

Deno.test("report_confirm: чернова → confirmed, кой и кога от сървъра; audit_log; повторно → 409", async () => {
  const repo = new MemRepo();
  const d = addRep(repo, { status: "draft" });
  const r = await call(repo, U.mgrK, { action: "report_confirm", id: d.id, confirmed_by: "Лъжа", confirmed_at: "2020-01-01T00:00:00Z" });
  eq([r.status, d.status, d.confirmed_by, d.confirmed_at], [200, "confirmed", "Управител К", "2026-11-19T10:00:00.000Z"], "статус, кой, кога");
  eq([r.data.store, r.data.date, r.data.confirmed_by], [K, "2026-11-19", "Управител К"], "отговорът (за затварянето на деня в браузъра)");
  eq(repo.audits.map((a) => [a.event, a.store_name, (a.details as Row).report_id]), [["kasa_report_confirm", K, d.id]], "audit_log");
  const again = await call(repo, U.mgrK, { action: "report_confirm", id: d.id });
  eq([again.status, again.data.reason], [409, "not_draft"], "вече потвърден");
  const ret = addRep(repo, { status: "returned" });
  eq((await call(repo, U.mgrK, { action: "report_confirm", id: ret.id })).status, 409, "върнат не се потвърждава без редакция");
});

Deno.test("report_confirm: празен отчет (и трите нули) → 400; само оборот 0 при преброени пари → минава", async () => {
  const repo = new MemRepo();
  const e = addRep(repo, { total_turnover: 0, cash_turnover: "0", counted_cash: null });
  const r = await call(repo, U.mgrK, { action: "report_confirm", id: e.id });
  eq([r.status, r.data.reason, e.status], [400, "empty_report", "draft"], "празен");
  const c = addRep(repo, { total_turnover: 0, cash_turnover: 0, counted_cash: 45.5 });
  eq((await call(repo, U.mgrK, { action: "report_confirm", id: c.id })).status, 200, "преброени пари");
});

Deno.test("report_confirm: роли — kasa / manager / admin; accounting, контролинг → 403; чужд обект → 404", async () => {
  const repo = new MemRepo();
  const d = addRep(repo, { store_name: R });
  eq((await call(repo, U.accAll, { action: "report_confirm", id: d.id })).status, 403, "accounting не потвърждава (canConfirm)");
  eq((await call(repo, U.ctrl, { action: "report_confirm", id: d.id })).status, 403, "контролинг");
  eq((await call(repo, U.mgrK, { action: "report_confirm", id: d.id })).status, 404, "Кърджали → Раднево");
  eq(d.status, "draft", "непокътнат");
  eq((await call(repo, U.kasaR, { action: "report_confirm", id: d.id })).status, 200, "kasa Раднево");
});

Deno.test("report_unlock: admin / accounting → draft, confirmed_* = null; audit_log; kasa / manager → 403", async () => {
  const repo = new MemRepo();
  const c = addRep(repo, { store_name: R, status: "confirmed", confirmed_by: "Каса Р", confirmed_at: "2026-11-19T08:00:00Z" });
  for (const who of [U.kasaR, U.mgrK, U.ctrl]) {
    const r = await call(repo, who, { action: "report_unlock", id: c.id });
    eq([r.status, r.data.reason], [403, "forbidden"], who.email);
  }
  eq(c.status, "confirmed", "непокътнат след отказите");
  const r = await call(repo, U.accAll, { action: "report_unlock", id: c.id });
  eq([r.status, c.status, c.confirmed_by, c.confirmed_at], [200, "draft", null, null], "accounting разключва");
  eq(repo.audits.map((a) => [a.event, a.user_role, (a.details as Row).was_confirmed_by]), [["kasa_report_unlock", "accounting", "Каса Р"]], "audit_log");
  eq((await call(repo, U.admin, { action: "report_unlock", id: c.id })).data.reason, "not_confirmed", "чернова не се разключва");
  const ck = addRep(repo, { store_name: K, status: "confirmed" });
  eq((await call(repo, U.accAsg, { action: "report_unlock", id: ck.id })).status, 404, "accounting [Шумен] → Кърджали");
  eq((await call(repo, U.admin, { action: "report_unlock", id: ck.id })).status, 200, "admin — всеки обект");
});

Deno.test("report_*: статусът се сменя между четенето и записа → 409 changed, без промяна", async () => {
  const repo = new MemRepo();
  const d = addRep(repo, { status: "draft" });
  // Записът проверява статуса сам (onlyStatus) — подменяме реда точно след четенето.
  const orig = repo.rows.bind(repo);
  repo.rows = async (q: Query) => {
    const out = (await orig(q)).map((x) => ({ ...x }));   // копие, като от базата
    if (q.table === "kasa_reports" && q.eq && q.eq.id === d.id) d.status = "confirmed";
    return out;
  };
  const r = await call(repo, U.mgrK, { action: "report_save", mode: "update", id: d.id, fields: { ...RF, razlika: 7 } });
  eq([r.status, r.data.reason, d.razlika], [409, "changed", undefined], "потвърден междувременно — редакцията не минава");
});

Deno.test("report_*: изтекъл пропуск → 401 при 0 обръщения към repo", async () => {
  const repo = new MemRepo();
  const id = nid();
  for (const body of [{ action: "report_save", mode: "insert", fields: RF }, { action: "report_confirm", id }, { action: "report_unlock", id }]) {
    eq((await call(repo, U.admin, body, { now: NOW + 13 * 3600 })).status, 401, String(body.action));
  }
  eq(repo.calls, 0, "repo не се пипа");
});

Deno.test("guardWrite: kasa_reports — запис да, изтриване не", () => {
  guardWrite("kasa_reports");
  let threw = false;
  try { guardWrite("kasa_reports", "id"); } catch { threw = true; }
  assert(threw, "изтриване по id");
});

// ── 3а-2: Главна каса (W4–W6), Равнение (W8–W10), W3 ──────────────────────
const GF: Record<string, unknown> = { date: "2026-11-19",
  bills_500: 0, bills_200: 0, bills_100: 2, bills_50: 0, bills_20: 0, bills_10: 0, bills_5: 0, bills_2: 0, bills_1: 0,
  coins_50: 0, coins_20: 0, coins_10: 0, coins_5: 0, coins_2: 0, coins_1: 0,
  counted_cash: 200, slujebno: 0, sap_balance: 150.5, razlika: 49.5 };
const ZF: Record<string, unknown> = { date: "2026-11-19", cash_bgn: 0, cash_eur: 100, card_eur: 50, bank_eur: 10, pos_total_eur: 160,
  fu1_gross: 150, fu1_discount: 0, fu1_net: 150, fu2_gross: 0, fu2_discount: 0, fu2_net: 0, fu3_gross: 0, fu3_discount: 0, fu3_net: 0,
  pos_no_bank: 150, fu_total_net: 150, razlika: 0, voucheri: 0 };
const dayDocsOf = (repo: MemRepo, t: string, store: string, date: string) => repo.t[t].filter((r) => r.store_name === store && r.date === date);
function addDoc(repo: MemRepo, t: string, over: Row): Row {
  const r: Row = { id: nid(), store_name: K, date: "2026-11-19", status: "draft", confirmed_by: null, ...over };
  repo.t[t].push(r);
  return r;
}

for (const [kind, t, F] of [["glavna", "kasa_glavna", GF], ["zoborot", "kasa_zoborot", ZF]] as const) {
  const save = kind + "_save", confirm = kind + "_confirm", unlock = kind + "_unlock";

  Deno.test(save + ": нов — обектът на потребителя, draft, всички полета; без audit_log", async () => {
    const repo = new MemRepo();
    const r = await call(repo, U.mgrK, { action: save, fields: F });
    eq([r.status, r.data.store, r.data.mode, r.data.status], [200, K, "insert", "draft"], "нов запис");
    const rows = dayDocsOf(repo, t, K, "2026-11-19");
    eq(rows.length, 1, "един ред");
    eq([rows[0].status, rows[0].razlika], ["draft", F.razlika], "записаният ред");
    eq(repo.audits.length, 0, "обикновеното „запази“ — без audit_log (решение 4)");
  });

  Deno.test(save + ": без id, редът за обект + дата го има → редакция (upsert, не 409); върнат → draft", async () => {
    const repo = new MemRepo();
    const ex = addDoc(repo, t, { status: "returned", return_reason: "р" });
    const r = await call(repo, U.mgrK, { action: save, fields: { ...F, razlika: 7 } });
    eq([r.status, r.data.mode, r.data.id], [200, "update", ex.id], "дописване в съществуващия");
    eq(dayDocsOf(repo, t, K, "2026-11-19").length, 1, "без втори ред");
    eq([ex.status, ex.razlika, ex.return_reason], ["draft", 7, "р"], "статусът става draft, причината остава (както днес)");
  });

  Deno.test(save + ": надпревара — INSERT удря уникалния индекс → редакция на появилия се ред", async () => {
    const repo = new MemRepo();
    // Четенето по обект+дата е празно, но точно след него друг таб записва.
    const orig = repo.rows.bind(repo);
    let once = true;
    const holder: { row: Row | null } = { row: null };
    repo.rows = async (q: Query) => {
      const out = await orig(q);
      if (q.table === t && once) { once = false; holder.row = addDoc(repo, t, { razlika: 1 }); }
      return out;
    };
    const r = await call(repo, U.mgrK, { action: save, fields: { ...F, razlika: 3 } });
    eq([r.status, r.data.mode], [200, "update"], "409 не стига до човека");
    eq(dayDocsOf(repo, t, K, "2026-11-19").length, 1, "един ред");
    eq(holder.row && holder.row.razlika, 3, "стойностите са записани в него");
  });

  Deno.test(save + ": потвърден → 409 locked, без запис (с id и без id)", async () => {
    const repo = new MemRepo();
    const c = addDoc(repo, t, { status: "confirmed", razlika: 1 });
    const a = await call(repo, U.mgrK, { action: save, fields: { ...F, razlika: 9 } });
    const b = await call(repo, U.mgrK, { action: save, id: c.id, fields: { ...F, razlika: 9 } });
    eq([a.status, a.data.reason, b.status, b.data.reason], [409, "locked", 409, "locked"], "заключено");
    eq(c.razlika, 1, "нищо не е презаписано");
  });

  Deno.test(save + ": с id — обектът е на реда; чужд обект → 404; датата на реда не се мести", async () => {
    const repo = new MemRepo();
    const rk = addDoc(repo, t, {});
    eq((await call(repo, U.kasaR, { action: save, id: rk.id, fields: F })).status, 404, "Раднево → ред на Кърджали");
    const mv = await call(repo, U.admin, { action: save, id: rk.id, fields: { ...F, date: "2026-11-17" } });
    eq([mv.status, mv.data.reason], [409, "changed"], "друга дата с id");
    const ok = await call(repo, U.admin, { action: save, id: rk.id, fields: { ...F, razlika: 4 } });
    eq([ok.status, ok.data.store], [200, K], "admin редактира реда на Кърджали");
    eq([rk.store_name, rk.razlika], [K, 4], "обектът не е станал ЦО");
  });

  Deno.test(save + ": непозволено поле / невалидно число / бъдеща дата → 400 без запис", async () => {
    const repo = new MemRepo();
    const st = async (fields: Record<string, unknown>) => (await call(repo, U.mgrK, { action: save, fields })).status;
    for (const extra of [{ store_name: R }, { status: "confirmed" }, { confirmed_by: "x" }, { return_reason: "" }]) eq(await st({ ...F, ...extra }), 400, "поле " + Object.keys(extra)[0]);
    eq(await st({ ...F, razlika: "0" }), 400, "низ");
    eq(await st({ ...F, razlika: null }), 400, "null");
    eq(await st({ ...F, razlika: 1e400 }), 400, "Infinity");
    const { razlika: _r, ...noRaz } = F;
    eq(await st(noRaz), 400, "липсва razlika");
    eq(await st({ ...F, date: "2026-11-20" }), 400, "бъдеща дата (по София)");
    eq(await st({ ...F, date: "19.11.2026" }), 400, "невалидна дата");
    if (kind === "glavna") eq(await st({ ...F, bills_100: 1.5 }), 400, "дробни купюри (integer колона)");
    eq(repo.writes.length, 0, "без запис");
    // Граници, които минават: днес, отрицателна разлика.
    eq(await st({ ...F, razlika: -12.35, date: "2026-11-19" }), 200, "днес + отрицателна разлика");
  });

  Deno.test(confirm + ": чернова и върнат → confirmed; кой/кога от сървъра; audit_log; повторно → 409", async () => {
    for (const status of ["draft", "returned"]) {
      const repo = new MemRepo();
      const d = addDoc(repo, t, { status });
      const r = await call(repo, U.mgrK, { action: confirm, id: d.id, confirmed_by: "Лъжа" });
      eq([r.status, d.status, d.confirmed_by], [200, "confirmed", "Управител К"], status);
      if (kind === "glavna") eq(d.confirmed_at, new Date(NOW * 1000).toISOString(), "confirmed_at — от сървъра");
      else assert(!("confirmed_at" in d), "kasa_zoborot НЯМА confirmed_at — не се подава");
      eq(repo.audits.map((a) => [a.event, a.store_name]), [["kasa_" + kind + "_confirm", K]], "audit_log");
      const again = await call(repo, U.mgrK, { action: confirm, id: d.id });
      eq([again.status, again.data.reason], [409, "already_confirmed"], "повторно");
    }
  });

  Deno.test(confirm + ": междувременно потвърден → 409 changed, нищо не се презаписва", async () => {
    const repo = new MemRepo();
    const d = addDoc(repo, t, { status: "draft" });
    const orig = repo.rows.bind(repo);
    repo.rows = async (q: Query) => {
      const out = (await orig(q)).map((x) => ({ ...x }));
      if (q.table === t && q.eq && q.eq.id === d.id) { d.status = "confirmed"; d.confirmed_by = "Друг"; }
      return out;
    };
    const r = await call(repo, U.mgrK, { action: confirm, id: d.id });
    eq([r.status, r.data.reason, d.confirmed_by], [409, "changed", "Друг"], "чуждото потвърждение остава");
    eq(repo.audits.length, 0, "без audit_log");
  });

  Deno.test(unlock + ": admin / accounting → draft, confirmed_* = null, audit_log; kasa / manager → 403; чернова → 409", async () => {
    const repo = new MemRepo();
    const c = addDoc(repo, t, { status: "confirmed", confirmed_by: "Каса К", ...(kind === "glavna" ? { confirmed_at: "2026-11-19T08:00:00Z" } : {}) });
    for (const who of [U.mgrK, U.kasaR]) eq((await call(repo, who, { action: unlock, id: c.id })).status, 403, who.email);
    eq(c.status, "confirmed", "обектът не разключва");
    const r = await call(repo, U.accAll, { action: unlock, id: c.id });
    eq([r.status, c.status, c.confirmed_by], [200, "draft", null], "accounting разключва");
    if (kind === "glavna") eq(c.confirmed_at, null, "confirmed_at = null");
    else assert(!("confirmed_at" in c), "kasa_zoborot — без confirmed_at");
    eq(repo.audits.map((a) => [a.event, (a.details as Row).was_confirmed_by]), [["kasa_" + kind + "_unlock", "Каса К"]], "audit_log");
    eq((await call(repo, U.admin, { action: unlock, id: c.id })).data.reason, "not_confirmed", "чернова не се разключва");
    const ck = addDoc(repo, t, { status: "confirmed", date: "2026-11-17" });
    eq((await call(repo, U.accAsg, { action: unlock, id: ck.id })).status, 404, "accounting [Шумен] → Кърджали");
    eq((await call(repo, U.admin, { action: unlock, id: ck.id })).status, 200, "admin — всеки обект");
  });

  Deno.test(kind + "_*: изтекъл пропуск → 401 при 0 обръщения към repo", async () => {
    const repo = new MemRepo();
    const id = nid();
    for (const body of [{ action: save, fields: F }, { action: confirm, id }, { action: unlock, id }]) {
      eq((await call(repo, U.admin, body, { now: NOW + 13 * 3600 })).status, 401, String(body.action));
    }
    eq(repo.calls, 0, "repo не се пипа");
  });
}

Deno.test("роли 3а-2: Главна каса — accounting не пише / не потвърждава; Равнение — accounting пише и потвърждава; контролинг / склад / логистика → 403", async () => {
  const repo = new MemRepo();
  const g = addDoc(repo, "kasa_glavna", { store_name: SH });
  eq((await call(repo, U.accAsg, { action: "glavna_save", id: g.id, fields: GF })).status, 403, "accounting — glavna_save");
  eq((await call(repo, U.accAsg, { action: "glavna_confirm", id: g.id })).status, 403, "accounting — glavna_confirm");
  const z = addDoc(repo, "kasa_zoborot", { store_name: SH });
  eq((await call(repo, U.accAsg, { action: "zoborot_save", id: z.id, fields: ZF })).status, 200, "accounting [Шумен] — zoborot_save");
  eq((await call(repo, U.accAsg, { action: "zoborot_confirm", id: z.id })).status, 200, "accounting [Шумен] — zoborot_confirm");
  // Без id: обектът на accounting е ЦО — извън [Шумен] → 403.
  eq((await call(repo, U.accAsg, { action: "zoborot_save", fields: ZF })).status, 403, "accounting — свой ЦО извън обхвата");
  for (const who of [U.ctrl, U.sklK, U.logi]) {
    for (const a of ["glavna_save", "glavna_confirm", "glavna_unlock", "zoborot_save", "zoborot_confirm", "zoborot_unlock"]) {
      eq((await call(repo, who, { action: a, id: g.id, fields: GF })).status, 403, who.email + " " + a);
    }
  }
});

Deno.test("guardWrite 3а-2: kasa_glavna / kasa_zoborot — запис да, изтриване не", () => {
  for (const t of ["kasa_glavna", "kasa_zoborot"]) {
    guardWrite(t);
    let threw = false;
    try { guardWrite(t, "id"); } catch { threw = true; }
    assert(threw, t + ": изтриване по id");
  }
});

// W3 — затваряне на върнатия ден при потвърден ПОС отчет (report_confirm).
function returnedDay(repo: MemRepo, store = K) {
  const RET = "2026-11-19T07:00:00Z";
  const r1 = addRep(repo, { store_name: store, pos_number: 1, status: "confirmed", returned_at: RET, confirmed_at: "2026-11-19T08:00:00Z" });
  const r2 = addRep(repo, { store_name: store, pos_number: 2, status: "draft", returned_at: RET });
  const g = addDoc(repo, "kasa_glavna", { store_name: store, status: "returned", returned_at: RET });
  const z = addDoc(repo, "kasa_zoborot", { store_name: store, status: "returned", returned_at: RET });
  return { r1, r2, g, z };
}

Deno.test("W3: последният ПОС отчет на върнат ден → Главна каса и Равнение стават confirmed; audit kasa_day_close", async () => {
  const repo = new MemRepo();
  const { r2, g, z } = returnedDay(repo);
  const r = await call(repo, U.mgrK, { action: "report_confirm", id: r2.id });
  eq(r.status, 200, "отчетът е потвърден");
  eq(r.data.day_close, { closed: { glavna: 1, zoborot: 1 }, failed: [] }, "day_close в отговора");
  eq([g.status, g.confirmed_by, g.confirmed_at], ["confirmed", "Управител К", new Date(NOW * 1000).toISOString()], "Главна каса");
  eq([z.status, z.confirmed_by], ["confirmed", "Управител К"], "Равнение");
  assert(!("confirmed_at" in z), "kasa_zoborot — без confirmed_at");
  eq(repo.audits.map((a) => a.event), ["kasa_report_confirm", "kasa_day_close"], "audit_log");
});

Deno.test("W3: остава непотвърден отчет / потвърден ПРЕДИ връщането / ден без връщане → нищо не се пипа", async () => {
  {
    const repo = new MemRepo();
    const { r2, g, z } = returnedDay(repo);
    addRep(repo, { pos_number: 3, status: "draft", returned_at: "2026-11-19T07:00:00Z" });
    const r = await call(repo, U.mgrK, { action: "report_confirm", id: r2.id });
    eq([r.status, r.data.day_close, g.status, z.status], [200, null, "returned", "returned"], "един ПОС още чернова");
  }
  {
    const repo = new MemRepo();
    const { r1, r2, g, z } = returnedDay(repo);
    r1.confirmed_at = "2026-11-18T20:00:00Z";
    const r = await call(repo, U.mgrK, { action: "report_confirm", id: r2.id });
    eq([r.data.day_close, g.status, z.status], [null, "returned", "returned"], "confirmed_at < returned_at");
  }
  {
    const repo = new MemRepo();
    const d = addRep(repo, { pos_number: 1, status: "draft" });
    const g = addDoc(repo, "kasa_glavna", { status: "returned" });
    const r = await call(repo, U.mgrK, { action: "report_confirm", id: d.id });
    eq([r.data.day_close, g.status], [null, "returned"], "без returned_at — нищо");
    assert(!repo.writes.some((w) => w.indexOf("kasa_glavna") >= 0), "нито един UPDATE по kasa_glavna");
  }
});

Deno.test("W3: само върнатите се затварят — чернова Главна каса остава; чужд обект не се пипа", async () => {
  const repo = new MemRepo();
  const { r2, g } = returnedDay(repo);
  g.status = "draft";
  const other = returnedDay(repo, R);
  const r = await call(repo, U.mgrK, { action: "report_confirm", id: r2.id });
  eq(r.data.day_close, { closed: { glavna: 0, zoborot: 1 }, failed: [] }, "само Равнението");
  eq(g.status, "draft", "черновата остава чернова");
  eq([other.g.status, other.z.status], ["returned", "returned"], "Раднево не е пипнат");
});

Deno.test("W3: провален UPDATE → отчетът си остава потвърден, failed носи кой документ и причината", async () => {
  const repo = new MemRepo();
  const { r2, g, z } = returnedDay(repo);
  repo.failUpdate = "kasa_zoborot";
  const r = await call(repo, U.mgrK, { action: "report_confirm", id: r2.id });
  eq([r.status, r2.status], [200, "confirmed"], "потвърждаването не се отменя");
  const dc = r.data.day_close;
  eq(dc.closed, { glavna: 1, zoborot: 0 }, "Главна каса е затворена");
  eq(dc.failed.length, 1, "един провал");
  assert(/Равнение/.test(dc.failed[0]) && /column does not exist/.test(dc.failed[0]), "кой и защо: " + dc.failed[0]);
  eq([g.status, z.status], ["confirmed", "returned"], "състоянието");
});

// ── Денят (етап 3а-3, 09.12.2026): day_mark_ready / day_return ────────────
// NOW = 19.11.2026 10:00 UTC. Ден 2026-11-19 на Кърджали: два потвърдени, една
// чернова, един върнат; Главна каса (потвърдена) и Равнение (потвърдено).
function readyDay(repo: MemRepo, store = K) {
  const c1 = addRep(repo, { store_name: store, pos_number: 1, cashier_name: "Мария", status: "confirmed", ready_at: null, ready_by: null });
  const c2 = addRep(repo, { store_name: store, pos_number: 2, cashier_name: "Петя", status: "confirmed", ready_at: "2026-11-18T09:00:00Z", ready_by: "Старо" });
  const d3 = addRep(repo, { store_name: store, pos_number: 3, cashier_name: "Иван", status: "draft" });
  const r4 = addRep(repo, { store_name: store, pos_number: 4, cashier_name: "Иванка", status: "returned", returned_at: "2026-11-19T07:00:00Z" });
  const g = addDoc(repo, "kasa_glavna", { store_name: store, status: "confirmed", confirmed_by: "Каса", confirmed_at: "2026-11-19T08:00:00Z" });
  const z = addDoc(repo, "kasa_zoborot", { store_name: store, status: "confirmed", confirmed_by: "Каса" });
  return { c1, c2, d3, r4, g, z };
}
const AT = new Date(NOW * 1000).toISOString();

Deno.test("day_mark_ready: само потвърдените получават ready_at / ready_by от сървъра; черновата и върнатият — в pending", async () => {
  const repo = new MemRepo();
  const { c1, c2, d3, r4 } = readyDay(repo);
  const other = readyDay(repo, R);
  const r = await call(repo, U.mgrK, { action: "day_mark_ready", date: "2026-11-19", store: R, ready_by: "Лъжа", ready_at: "2020-01-01T00:00:00Z" });
  eq(r.status, 200, "минава");
  eq([c1.ready_at, c1.ready_by, c2.ready_at, c2.ready_by], [AT, "Управител К", AT, "Управител К"], "двата потвърдени — кой / кога от сървъра");
  eq([d3.ready_at, r4.ready_at], [undefined, undefined], "черновата и върнатият не са пипнати");
  eq([r.data.store, r.data.date, r.data.sent], [K, "2026-11-19", [c1.id, c2.id]], "обектът — своя (store от тялото не се чете)");
  eq(r.data.failed, [], "без провали");
  eq((r.data.pending as Row[]).map((x) => [x.pos_number, x.cashier_name, x.status]), [[3, "Иван", "draft"], [4, "Иванка", "returned"]], "pending — поименно");
  eq([other.c1.ready_at, other.c2.ready_by], [null, "Старо"], "Раднево не е пипнат");
  eq(repo.audits, [], "без audit_log (не е смяна на статус)");
  eq([c1.status, c2.status], ["confirmed", "confirmed"], "статусът не се мени");
});

Deno.test("day_mark_ready: няма потвърден → 409 none_confirmed; няма отчети → 404 с датата (дд.мм); нищо не се пише", async () => {
  const repo = new MemRepo();
  addRep(repo, { pos_number: 1, status: "draft" });
  addRep(repo, { pos_number: 2, status: "returned" });
  const r = await call(repo, U.mgrK, { action: "day_mark_ready", date: "2026-11-19" });
  eq([r.status, r.data.reason], [409, "none_confirmed"], "само чернова и върнат");
  const e = await call(repo, U.mgrK, { action: "day_mark_ready", date: "2026-11-17" });
  eq([e.status, e.data.reason, e.data.message], [404, "no_reports", "Няма касови отчети за 17.11"], "празен ден");
  eq((await call(repo, U.mgrK, { action: "day_mark_ready", date: "19.11.2026" })).status, 400, "невалидна дата");
  eq(repo.writes, [], "нито един запис");
});

Deno.test("day_mark_ready: роли — kasa / manager / admin; accounting, контролинг, склад, логистика → 403", async () => {
  const repo = new MemRepo();
  readyDay(repo, R);
  for (const who of [U.accAll, U.ctrl, U.sklK, U.logi]) {
    eq((await call(repo, who, { action: "day_mark_ready", date: "2026-11-19" })).status, 403, who.email);
  }
  eq(repo.writes, [], "отказите не пишат");
  const k = await call(repo, U.kasaR, { action: "day_mark_ready", date: "2026-11-19", store: K });
  eq([k.status, k.data.store, k.data.sent.length], [200, R, 2], "kasa Раднево — своя обект, store от тялото не се чете");
  // admin в ЦО: своя обект е ЦО — отчетите на Раднево не се изпращат от негово име.
  const a = await call(repo, U.admin, { action: "day_mark_ready", date: "2026-11-19" });
  eq([a.status, a.data.reason], [404, "no_reports"], "admin — обектът му (ЦО) няма отчети");
});

Deno.test("day_mark_ready: един ПОС пада / е разключен междувременно → failed с кой и защо, другите минават", async () => {
  const repo = new MemRepo();
  const { c1, c2 } = readyDay(repo);
  const orig = repo.updateById.bind(repo);
  repo.updateById = async (t: string, id: string, patch: Row, only?: string[]) => {
    if (id === c2.id) throw new Error("boom");
    return orig(t, id, patch, only);
  };
  const r = await call(repo, U.mgrK, { action: "day_mark_ready", date: "2026-11-19" });
  eq([r.status, r.data.sent], [200, [c1.id]], "ПОС 1 мина");
  eq((r.data.failed as Row[]).map((x) => [x.pos_number, x.cashier_name, x.message]), [[2, "Петя", "boom"]], "ПОС 2 — кой и защо");
  eq(c2.ready_by, "Старо", "паднал — непокътнат");

  const repo2 = new MemRepo();
  const day2 = readyDay(repo2);
  const orig2 = repo2.rows.bind(repo2);
  repo2.rows = async (q: Query) => {
    const out = (await orig2(q)).map((x) => ({ ...x }));
    if (q.table === "kasa_reports" && q.eq && q.eq.date === "2026-11-19") day2.c1.status = "draft";   // разключен след четенето
    return out;
  };
  const r2 = await call(repo2, U.mgrK, { action: "day_mark_ready", date: "2026-11-19" });
  eq([r2.status, r2.data.sent], [200, [day2.c2.id]], "само още потвърденият");
  eq((r2.data.failed as Row[]).map((x) => x.pos_number), [1], "разключеният — в failed");
  eq(day2.c1.ready_at, null, "разключеният не получава ready_at (статусът е в самия UPDATE)");
});

Deno.test("day_return: ВСИЧКИ ПОС отчети + Главна каса + Равнение → returned; кой / кога от сървъра; audit_log", async () => {
  const repo = new MemRepo();
  const { c1, c2, d3, r4, g, z } = readyDay(repo);
  const other = readyDay(repo, R);
  const r = await call(repo, U.accAll, { action: "day_return", store: K, date: "2026-11-19", reason: "  Липсва бележка  ", returned_by: "Лъжа" });
  eq(r.status, 200, "минава");
  for (const x of [c1, c2, d3, r4]) {
    eq([x.status, x.return_reason, x.returned_by, x.returned_at, x.ready_at, x.ready_by],
      ["returned", "Липсва бележка", "Счетоводство", AT, null, null], "ПОС " + x.pos_number);
  }
  eq([g.status, g.return_reason, g.returned_by, g.returned_at, g.confirmed_at, g.confirmed_by],
    ["returned", "Липсва бележка", "Счетоводство", AT, null, null], "Главна каса");
  eq([z.status, z.return_reason, z.returned_by, z.returned_at, z.confirmed_by], ["returned", "Липсва бележка", "Счетоводство", AT, null], "Равнение");
  assert(!("confirmed_at" in z), "kasa_zoborot — без confirmed_at");
  eq(r.data.returned, { reports: 4, glavna: 1, zoborot: 1 }, "броевете в отговора");
  eq([other.c1.status, other.g.status, other.z.status], ["confirmed", "confirmed", "confirmed"], "Раднево не е пипнат");
  eq(repo.audits.map((a) => [a.event, a.store_name, (a.details as Row).reason]), [["kasa_day_return", K, "Липсва бележка"]], "audit_log");
  eq(repo.rpcs.length, 1, "една RPC — една транзакция");
});

Deno.test("day_return: роли — admin / accounting; обектът, kasa, контролинг, склад → 403; accounting извън обхвата → 403", async () => {
  const repo = new MemRepo();
  const day = readyDay(repo);
  for (const who of [U.mgrK, U.kasaR, U.ctrl, U.sklK, U.logi]) {
    const r = await call(repo, who, { action: "day_return", store: K, date: "2026-11-19", reason: "р" });
    eq([r.status, r.data.reason], [403, "forbidden"], who.email);
  }
  const asg = await call(repo, U.accAsg, { action: "day_return", store: K, date: "2026-11-19", reason: "р" });
  eq([asg.status, asg.data.reason], [403, "forbidden_store"], "accounting [Шумен] → Кърджали");
  eq(repo.rpcs.length, 0, "отказите не стигат до RPC");
  eq(day.c1.status, "confirmed", "непокътнат");
  eq((await call(repo, U.admin, { action: "day_return", store: K, date: "2026-11-19", reason: "р" })).status, 200, "admin — всеки обект");
});

Deno.test("day_return: празна / само интервали / твърде дълга причина, липсващ обект, невалидна дата → 400 без запис", async () => {
  const repo = new MemRepo();
  const day = readyDay(repo);
  const cases: [string, Record<string, unknown>][] = [
    ["без причина", { store: K, date: "2026-11-19" }],
    ["празна", { store: K, date: "2026-11-19", reason: "" }],
    ["интервали", { store: K, date: "2026-11-19", reason: "   " }],
    ["не е текст", { store: K, date: "2026-11-19", reason: 5 }],
    ["2001 знака", { store: K, date: "2026-11-19", reason: "x".repeat(2001) }],
    ["без обект", { date: "2026-11-19", reason: "р" }],
    ["невалидна дата", { store: K, date: "2026-13-40", reason: "р" }],
  ];
  for (const [name, body] of cases) {
    const r = await call(repo, U.accAll, { action: "day_return", ...body });
    eq(r.status, 400, name);
  }
  eq([repo.rpcs.length, day.c1.status], [0, "confirmed"], "нищо не е пипнато");
  const edge = await call(repo, U.accAll, { action: "day_return", store: K, date: "2026-11-19", reason: "x".repeat(2000) });
  eq(edge.status, 200, "точно 2000 знака минава");
});

Deno.test("day_return: няма ПОС отчети за деня → 404 no_reports, без RPC и без audit", async () => {
  const repo = new MemRepo();
  const g = addDoc(repo, "kasa_glavna", { status: "confirmed" });
  const r = await call(repo, U.accAll, { action: "day_return", store: K, date: "2026-11-19", reason: "р" });
  eq([r.status, r.data.reason, r.data.message], [404, "no_reports", "Няма отчети за тази дата"], "празен ден");
  eq([repo.rpcs.length, repo.audits.length, g.status], [0, 0, "confirmed"], "нищо");
});

Deno.test("day_return: функцията пада по средата → 500 return_failed, НИЩО не е променено, без audit", async () => {
  for (const t of ["kasa_glavna", "kasa_zoborot"]) {
    const repo = new MemRepo();
    const day = readyDay(repo);
    const before = JSON.stringify([repo.t.kasa_reports, repo.t.kasa_glavna, repo.t.kasa_zoborot]);
    repo.failDayReturn = t;
    const r = await call(repo, U.accAll, { action: "day_return", store: K, date: "2026-11-19", reason: "р" });
    eq([r.status, r.data.reason], [500, "return_failed"], t);
    assert(/Нищо не е променено/.test(String(r.data.message)), "съобщението: " + r.data.message);
    eq(JSON.stringify([repo.t.kasa_reports, repo.t.kasa_glavna, repo.t.kasa_zoborot]), before, t + ": трите таблици — както преди");
    eq([day.c1.status, day.c1.ready_by, day.g.status], ["confirmed", null, "confirmed"], t + ": препратките");
    eq(repo.audits, [], t + ": без audit_log");
  }
});

Deno.test("day_*: изтекъл пропуск → 401 при 0 обръщения към repo", async () => {
  const repo = new MemRepo();
  for (const body of [{ action: "day_mark_ready", date: "2026-11-19" }, { action: "day_return", store: K, date: "2026-11-19", reason: "р" }]) {
    eq((await call(repo, U.admin, body, { now: NOW + 13 * 3600 })).status, 401, String(body.action));
  }
  eq(repo.calls, 0, "repo не се пипа");
});
