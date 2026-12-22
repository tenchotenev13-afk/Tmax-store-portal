// supabase/functions/razliki-api/handler-r3b.test.ts
// deno test supabase/functions/razliki-api/handler-r3b.test.ts --allow-env
// Етап Р3б (сесия razliki-r3b, 18.12.2026): D15 report_move, D22 line_delete,
// D24 report_delete (admin) през razliki-api. База в паметта (MemRepo) — без
// мрежа. moveReport / deleteLineOffice / deleteReportAdmin са „всичко или
// нищо“ като rpc razliki_report_move / razliki_line_delete /
// razliki_report_delete_admin (razliki-r3b-schema.sql); failInside симулира
// паднал запис ВЪТРЕ в rpc-то (след като част от записите вече са направени) —
// базата трябва да е точно каквато беше.
//
// Мутационна проверка — в хедъра на tests/razliki-r3b.test.js (общ списък).
import {
  handleRazliki, LINE_RETURN_MSG, LINE_SWAP_MSG, MOVE_RIGHTS_MSG, MOVE_STATE_MSG, NO_RIGHTS, REPORT_RETURN_MSG, REPORT_SWAP_MSG,
  DELETE_REPORT_RIGHTS_MSG,
  type AuditEntry, type Repo, type Row, type User, type WriteFail,
} from "./handler.ts";
import { RZ_MOVE_ORDER_MSG, RZ_MOVE_RETURN_MSG, RZ_MOVE_TYPED_MSG } from "./rules.js";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "z".repeat(48));

function assert(c: unknown, msg: string): asserts c { if (!c) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const NOW = Date.parse("2026-12-18T10:00:00Z");
const WH = "Логистичен склад Добрич";
const FU = "https://xiwkdiqqplgdcrkewgtv.supabase.co/storage/v1/object/public/bulletin-files/differences/";
const id = (p: string, n: number) => p + "-0000-4000-8000-" + String(n).padStart(12, "0");
const RS = id("50000000", 1);   // доставчик, недокосната (2 реда)
const RW = id("50000000", 2);   // Сторна, недокосната (1 ред)
const RT = id("50000000", 3);   // доставчик, ред с тип
const RR = id("50000000", 4);   // доставчик, ред с чакащо връщане
const RI = id("50000000", 5);   // междускладова
const RX = id("50000000", 6);   // доставчик, ред в размяна
const RD = id("50000000", 7);   // доставчик, взето връщане
const RN = id("50000000", 8);   // сторна със съобщение от счетоводството
const L = (n: number) => id("cccccccc", n);

const U: Record<string, User> = {
  admin: { id: "u-admin", email: "a@x", display_name: "Админ", role: "admin", store_name: "Централен офис", assigned_stores: null, active: true },
  acc: { id: "u-acc", email: "b@x", display_name: "Счетоводител", role: "accounting", store_name: "Централен офис", assigned_stores: null, active: true },
  log: { id: "u-log", email: "l@x", display_name: "Логистика", role: "logistics", store_name: "Централен офис", assigned_stores: null, active: true },
  wh: { id: "u-wh", email: "w@x", display_name: "Склад Добрич", role: "logistics", store_name: WH, assigned_stores: null, active: true },
  whAdmin: { id: "u-wha", email: "wa@x", display_name: "Склад admin", role: "admin", store_name: WH, assigned_stores: null, active: true },
  mgr: { id: "u-mgr", email: "m@x", display_name: "Управител Враца", role: "manager", store_name: "Враца", assigned_stores: null, active: true },
};
const H1 = "2026-12-17T09:00:00Z";

class MemRepo implements Repo {
  users = Object.values(U);
  reports: Row[] = [];
  lines: Row[] = [];
  swaps: Row[] = [];
  returns: Row[] = [];
  notes: Row[] = [];
  audits: AuditEntry[] = [];
  calls: string[] = [];
  failInside: WriteFail | null = null;
  closeOnDelete = true;   // false = мутантът „без затварянето“ на ниво rpc
  constructor() {
    const rp = (rid: string, direction: string, o: Row = {}) => Object.assign({ id: rid, direction, store_name: "Враца", counterpart: direction === "interstore" ? WH : "ДОСТ",
      document_number: "180000001", submitted_by: "Управител Враца", photos: [], reviewed: false, email_sent_at: null, created_at: H1 }, o);
    this.reports = [
      rp(RS, "supplier", { photos: [{ url: FU + "rep-s.jpg", name: "a" }, { url: FU + "shared.jpg", name: "b" }] }),
      rp(RW, "wrong_receipt"), rp(RT, "supplier"), rp(RR, "supplier"), rp(RI, "interstore"), rp(RX, "supplier"), rp(RD, "supplier"),
      rp(RN, "wrong_receipt", { photos: [{ url: FU + "rep-n.pdf", name: "s", kind: "stokova" }] }),
      rp(id("50000000", 99), "supplier", { photos: [{ url: FU + "shared.jpg", name: "същият файл на друга бланка" }] }),
    ];
    const ln = (n: number, rid: string, o: Row) => Object.assign({ id: L(n), report_id: rid, store_name: "Враца", supplier: "ДОСТ", material_code: "20" + n,
      material_name: "Артикул " + n, status: "new", type: null, quantity: 5, quantity_received: 3, difference_category: "undelivered",
      order_number: null, swap_id: null, attachments: [] }, o);
    this.lines = [
      ln(1, RS, { difference_category: "excess", attachments: [{ type: "image", url: FU + "l1.jpg", filename: "l1" }, { type: "file", url: FU + "rep-s.jpg", filename: "и на бланката" }] }),
      ln(2, RS, { difference_category: "damaged", attachments: [{ type: "image", url: FU + "l2.jpg", filename: "l2" }] }),
      ln(3, RW, { difference_category: "billed_not_received", order_number: "4100135756" }),
      ln(4, RT, { type: "missing", status: "pending" }),
      ln(5, RR, { type: "return", status: "pending" }),
      ln(6, RI, {}),
      ln(7, RX, { swap_id: "sw7" }),
      ln(8, RD, { type: "return", status: "taken" }),
      ln(9, RN, { difference_category: "unbilled_received", attachments: [{ type: "file", url: FU + "l9.pdf", filename: "l9" }] }),
      ln(10, RS, {}),   // трети ред на RS — само за D22 (без файлове)
    ];
    this.swaps = [{ id: "sw-x", from_line_id: L(7), to_line_id: L(77), status: "closed" }];
    this.returns = [
      { id: "sr5", diff_line_id: L(5), source: "diff", status: "pending", photos: [] },
      { id: "sr8", diff_line_id: L(8), source: "diff", status: "taken", photos: [] },
      { id: "sr-other", diff_line_id: null, source: "complaint", status: "pending", photos: [{ url: FU + "l2.jpg", name: "копие в За връщане" }] },
    ];
    this.notes = [{ id: "n1", report_id: RN, status: "storno", files: [] }];
  }
  clone<T>(x: T): T { return JSON.parse(JSON.stringify(x)); }
  snap() { return this.clone({ r: this.reports, l: this.lines, s: this.returns, n: this.notes }); }
  restore(x: { r: Row[]; l: Row[]; s: Row[]; n: Row[] }) { this.reports = x.r; this.lines = x.l; this.returns = x.s; this.notes = x.n; }
  line(n: number) { return this.lines.find((l) => l.id === L(n)) || null; }
  report(rid: string) { return this.reports.find((r) => r.id === rid) || null; }
  async getUser(uid: string) { return this.users.find((u) => u.id === uid) || null; }
  async storeUsers(): Promise<Row[]> { return []; }
  async getReport(rid: string) { const r = this.report(rid); return r ? this.clone(r) : null; }
  async getLine(lid: string) { const r = this.lines.find((x) => x.id === lid); return r ? this.clone(r) : null; }
  async linesOfReport(rid: string) { return this.clone(this.lines.filter((l) => l.report_id === rid)); }
  async swapsForLines(ids: string[]) { return this.clone(this.swaps.filter((s) => ids.indexOf(String(s.from_line_id)) >= 0 || ids.indexOf(String(s.to_line_id)) >= 0)); }
  async notesForReport(): Promise<Row[]> { return []; }
  async returnLinked(lid: string) { return this.returns.some((r) => r.diff_line_id === lid); }
  async submitReport(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async insertLine(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async updateLine(): Promise<null> { throw new Error("Р3б не пише с updateLine"); }
  async updateReport(): Promise<null> { throw new Error("Р3б не пише с updateReport"); }
  async audit(e: AuditEntry) { this.audits.push(e); }
  async receiveLine(): Promise<null> { throw new Error("не се ползва"); }
  async deleteLineOwn(): Promise<null> { throw new Error("D23: виж handler-r2.test.ts / handler-r3b.test.ts"); }
  async deleteReport(): Promise<null> { throw new Error("Р3б не трие с deleteReport (D24 на обекта)"); }
  async setting(): Promise<null> { throw new Error("не се ползва"); }
  async storeNameList(): Promise<string[]> { throw new Error("не се ползва"); }
  async getCargo(): Promise<null> { throw new Error("не се ползва"); }
  async getTransfer(): Promise<null> { throw new Error("не се ползва"); }
  async updateLineIfNull(): Promise<null> { throw new Error("не се ползва"); }
  async closeBsLine(): Promise<null> { throw new Error("не се ползва"); }
  async routeCloseLine(): Promise<null> { throw new Error("не се ползва"); }
  async resolveLine(): Promise<null> { throw new Error("не се ползва"); }
  async insertReturn(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async updateReportIf(): Promise<null> { throw new Error("не се ползва"); }
  async getSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async updateSwapIf(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async linkSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async unlinkSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async closeSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  // razliki_files_unused — спрямо онова, което остава.
  private unused(urls: string[]): string[] {
    const has = (arr: unknown, u: string) => Array.isArray(arr) && arr.some((x) => x && (x as Row).url === u);
    return urls.filter((u, i) => urls.indexOf(u) === i && !this.reports.some((r) => has(r.photos, u)) && !this.lines.some((l) => has(l.attachments, u)) &&
      !this.returns.some((s) => has(s.photos, u)) && !this.notes.some((n) => has(n.files, u)));
  }
  private inSwap(l: Row) { return !!l.swap_id || this.swaps.some((s) => s.from_line_id === l.id || s.to_line_id === l.id); }
  private srDone(s: Row) { return s.status === "taken" || s.status === "completed" || s.source !== "diff"; }
  // rpc razliki_report_move
  async moveReport(rid: string, from: string, to: string, picks: Record<string, string>, order: string) {
    this.calls.push("moveReport");
    assert(/^4[13]\d{8}$/.test(order), "rpc: невалиден № — handler.ts трябва да го спре");
    assert((from === "supplier" && to === "wrong_receipt") || (from === "wrong_receipt" && to === "supplier"), "rpc: посоката");
    const s0 = this.snap();
    const r = this.report(rid);
    if (!r) return null;
    if (r.direction !== from) return { blocked: "state" };
    const ls = this.lines.filter((l) => l.report_id === rid);
    if (ls.some((l) => !(String(l.id) in picks)) || Object.keys(picks).some((k) => !ls.some((l) => l.id === k))) return { blocked: "lines" };
    if (ls.some((l) => !!l.type)) return { blocked: "typed" };
    if (this.returns.some((s) => ls.some((l) => l.id === s.diff_line_id))) return { blocked: "return" };
    const before: Row = {};
    ls.forEach((l) => { before[String(l.id)] = l.difference_category ?? null; l.difference_category = picks[String(l.id)]; l.order_number = order; });
    if (this.failInside) { this.restore(s0); return this.failInside; }
    r.direction = to;
    return { report: this.clone(r), lines: this.clone(ls), before };
  }
  // rpc razliki_line_delete
  async deleteLineOffice(lid: string) {
    this.calls.push("deleteLineOffice");
    const s0 = this.snap();
    const l = this.lines.find((x) => x.id === lid);
    if (!l) return null;
    if (this.inSwap(l)) return { blocked: "swap" };
    const sr = this.returns.filter((s) => s.diff_line_id === lid);
    if (sr.some((s) => this.srDone(s))) return { blocked: "return" };
    this.returns = this.returns.filter((s) => s.diff_line_id !== lid);
    this.lines = this.lines.filter((x) => x.id !== lid);
    if (this.failInside) { this.restore(s0); return this.failInside; }
    // Р3б2: затварянето — останалите редове са всички 'received' и бланката още не е прегледана.
    let rep: Row | null = null;
    const rest = this.lines.filter((x) => x.report_id === l.report_id);
    const r = this.reports.find((x) => x.id === l.report_id);
    if (this.closeOnDelete && r && rest.length && ((r.direction === "interstore" || r.direction === "between_stores") ? rest.every((x) => x.status === "received") : rest.every((x) => !!x.type)) && r.reviewed !== true) {
      r.reviewed = true;
      if (r.direction !== "interstore" && r.direction !== "wrong_receipt" && r.direction !== "between_stores" && !r.email_sent_at) r.email_pending = true;
      rep = this.clone(r);
    }
    const urls = (Array.isArray(l.attachments) ? l.attachments as Row[] : []).map((a) => String(a.url || "")).filter(Boolean);
    return { line: this.clone(l), report: rep, returnsDropped: sr.length, files: this.unused(urls) };
  }
  // rpc razliki_report_delete_admin
  async deleteReportAdmin(rid: string) {
    this.calls.push("deleteReportAdmin");
    const s0 = this.snap();
    const r = this.report(rid);
    if (!r) return null;
    const ls = this.lines.filter((l) => l.report_id === rid);
    const ids = ls.map((l) => l.id);
    if (ls.some((l) => this.inSwap(l))) return { blocked: "swap" };
    const sr = this.returns.filter((s) => ids.indexOf(s.diff_line_id) >= 0);
    if (sr.some((s) => this.srDone(s))) return { blocked: "return" };
    this.returns = this.returns.filter((s) => ids.indexOf(s.diff_line_id) < 0);
    let reopened = 0;
    this.notes.forEach((n) => { if (n.report_id === rid) { n.status = "open"; n.report_id = null; reopened++; } });
    this.lines = this.lines.filter((l) => l.report_id !== rid);
    if (this.failInside) { this.restore(s0); return this.failInside; }
    this.reports = this.reports.filter((x) => x.id !== rid);
    const urls: string[] = [];
    (Array.isArray(r.photos) ? r.photos as Row[] : []).forEach((p) => urls.push(String(p.url || "")));
    ls.forEach((l) => (Array.isArray(l.attachments) ? l.attachments as Row[] : []).forEach((a) => urls.push(String(a.url || ""))));
    return { report: this.clone(r), lines: this.clone(ls), returnsDropped: sr.length, notesReopened: reopened, files: this.unused(urls.filter(Boolean)) };
  }
}

async function call(repo: MemRepo, user: User | null, body: Row) {
  const session = user ? await signSession({ uid: user.id, role: user.role, email: user.email }, Math.floor(NOW / 1000) - 60) : "x.y";
  const req = new Request("http://x/razliki-api", { method: "POST", body: JSON.stringify(Object.assign({ session }, body)) });
  const res = await handleRazliki(req, () => repo, NOW);
  return { status: res.status, body: await res.json() as Row };
}
const ORD = "4100135756";
const movePicks = (repo: MemRepo, rid: string, cats: string[]) => {
  const p: Row = {};
  repo.lines.filter((l) => l.report_id === rid).forEach((l, i) => { p[String(l.id)] = cats[i]; });
  return p;
};
const state = (repo: MemRepo) => JSON.stringify(repo.snap());

// ── D15 ──
Deno.test("D15 право: admin / accounting / logistics (ЦО) — да; склад, обект — 403; без пропуск — 401", async () => {
  for (const k of ["admin", "acc", "log"]) {
    const repo = new MemRepo();
    const r = await call(repo, U[k], { action: "report_move", id: RW, picks: movePicks(repo, RW, ["undelivered"]), order: ORD });
    eq(r.status, 200, "D15 " + k);
  }
  for (const k of ["wh", "whAdmin", "mgr"]) {
    const repo = new MemRepo();
    const before = state(repo);
    const r = await call(repo, U[k], { action: "report_move", id: RW, picks: movePicks(repo, RW, ["undelivered"]), order: ORD });
    eq(r.status, 403, "D15 " + k);
    eq(r.body.message, MOVE_RIGHTS_MSG, "текстът за правото");
    eq(state(repo), before, "без запис — " + k);
    eq(repo.calls, [], "rpc не е викана — " + k);
  }
  const repo = new MemRepo();
  const r = await call(repo, null, { action: "report_move", id: RW, picks: {}, order: ORD });
  eq(r.status, 401, "без пропуск");
});

Deno.test("D15 успех Доставчик → Сторна: категориите + № на всички редове + посоката + audit", async () => {
  const repo = new MemRepo();
  repo.lines = repo.lines.filter((l) => l.id !== L(10));   // RS — 2 реда
  const r = await call(repo, U.acc, { action: "report_move", id: RS, picks: { [L(1)]: "unbilled_received", [L(2)]: "billed_not_received" }, order: " " + ORD + " " });
  eq(r.status, 200, "статус");
  eq(repo.report(RS)!.direction, "wrong_receipt", "посоката");
  eq([repo.line(1)!.difference_category, repo.line(2)!.difference_category], ["unbilled_received", "billed_not_received"], "категориите");
  eq([repo.line(1)!.order_number, repo.line(2)!.order_number], [ORD, ORD], "№ поръчка (подрязан)");
  eq(repo.calls, ["moveReport"], "една rpc");
  eq(repo.audits.length, 1, "един audit");
  const a = repo.audits[0];
  eq([a.event, a.details.from, a.details.to, a.details.report_id, a.store_name], ["diff_report_moved", "supplier", "wrong_receipt", RS, "Враца"], "audit");
  eq((a.details.categories_before as Row)[L(2)], "damaged", "audit: категорията преди");
  eq((a.details.categories_after as Row)[L(1)], "unbilled_received", "audit: категорията след");
  eq((r.body.lines as Row[]).length, 2, "отговорът носи редовете");
});

Deno.test("D15 обратно Сторна → Доставчик", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.admin, { action: "report_move", id: RW, picks: { [L(3)]: "wrong_item" }, order: "4300000001" });
  eq(r.status, 200, "статус");
  eq([repo.report(RW)!.direction, repo.line(3)!.difference_category, repo.line(3)!.order_number], ["supplier", "wrong_item", "4300000001"], "записът");
});

Deno.test("D15 откази: посока / тип / връщане / редове / категория / поръчка — без запис", async () => {
  const cases: [string, Row, number, string | null][] = [
    ["междускладова", { id: RI, picks: { [L(6)]: "excess" }, order: ORD }, 403, null],
    ["ред с тип", { id: RT, picks: { [L(4)]: "unbilled_received" }, order: ORD }, 409, RZ_MOVE_TYPED_MSG],
    ["липсващ ред в picks", { id: RS, picks: { [L(1)]: "unbilled_received", [L(2)]: "billed_not_received" }, order: ORD }, 409, MOVE_STATE_MSG],
    ["чужд ред в picks", { id: RW, picks: { [L(3)]: "excess", [L(1)]: "excess" }, order: ORD }, 409, MOVE_STATE_MSG],
    ["pallet_inbound", { id: RW, picks: { [L(3)]: "pallet_inbound" }, order: ORD }, 400, "Ред 1: избери категория"],
    ["категория на старата посока", { id: RW, picks: { [L(3)]: "billed_not_received" }, order: ORD }, 400, "Ред 1: избери категория"],
    ["празна категория", { id: RW, picks: { [L(3)]: "" }, order: ORD }, 400, "Ред 1: избери категория"],
    ["180… вместо поръчка", { id: RW, picks: { [L(3)]: "excess" }, order: "180486328" }, 400, RZ_MOVE_ORDER_MSG],
    ["празна поръчка", { id: RW, picks: { [L(3)]: "excess" }, order: "" }, 400, RZ_MOVE_ORDER_MSG],
    ["ключ, който не е uuid", { id: RW, picks: { "l-3": "excess" }, order: ORD }, 400, null],
    ["picks не е обект", { id: RW, picks: ["excess"], order: ORD }, 400, null],
  ];
  for (const [name, b, st, msg] of cases) {
    const repo = new MemRepo();
    const before = state(repo);
    const r = await call(repo, U.admin, Object.assign({ action: "report_move" }, b));
    eq(r.status, st, name);
    if (msg) eq(r.body.message, msg, name + " — текстът");
    eq(state(repo), before, name + " — без запис");
    eq(repo.audits.length, 0, name + " — без audit");
  }
  const repo = new MemRepo();
  eq((await call(repo, U.admin, { action: "report_move", id: id("50000000", 55), picks: {}, order: ORD })).status, 404, "няма бланка");
});

Deno.test("D15 ред без тип, но със запис в „За връщане“ (проверката е в rpc) → 409 без запис", async () => {
  const repo = new MemRepo();
  repo.returns.push({ id: "sr3", diff_line_id: L(3), source: "diff", status: "pending", photos: [] });
  const before = state(repo);
  const r = await call(repo, U.admin, { action: "report_move", id: RW, picks: { [L(3)]: "excess" }, order: ORD });
  eq([r.status, r.body.message], [409, RZ_MOVE_RETURN_MSG], "отказ");
  eq(repo.calls, ["moveReport"], "стигна до rpc-то");
  eq(state(repo), before, "без запис");
  eq(repo.audits.length, 0, "без audit");
});

Deno.test("D15 падане вътре в rpc → нищо не е записано", async () => {
  const repo = new MemRepo();
  repo.failInside = "check";
  const before = state(repo);
  const r = await call(repo, U.admin, { action: "report_move", id: RW, picks: { [L(3)]: "excess" }, order: ORD });
  eq(r.status, 400, "статус");
  eq(state(repo), before, "редът не е с новата категория, посоката — старата");
  eq(repo.audits.length, 0, "без audit");
});

Deno.test("D15 посоката сменена междувременно (rpc: state) → 409", async () => {
  const repo = new MemRepo();
  const orig = repo.getReport.bind(repo);
  repo.getReport = async (rid: string) => { const r = await orig(rid); repo.report(rid)!.direction = "supplier"; return r; };
  const r = await call(repo, U.admin, { action: "report_move", id: RW, picks: { [L(3)]: "excess" }, order: ORD });
  eq(r.status, 409, "статус");
  eq(r.body.message, MOVE_STATE_MSG, "текстът");
});

// ── D22 ──
Deno.test("D22 право: офисът — да; склад, обект — 403, без запис", async () => {
  for (const k of ["admin", "acc", "log"]) {
    const repo = new MemRepo();
    eq((await call(repo, U[k], { action: "line_delete", id: L(10) })).status, 200, "D22 " + k);
    eq(repo.line(10), null, "редът е изтрит — " + k);
  }
  for (const k of ["wh", "whAdmin", "mgr"]) {
    const repo = new MemRepo();
    const before = state(repo);
    const r = await call(repo, U[k], { action: "line_delete", id: L(10) });
    eq(r.status, 403, "D22 " + k);
    eq(r.body.message, NO_RIGHTS, "текстът");
    eq(state(repo), before, "без запис — " + k);
  }
});

Deno.test("D22 файлове: само неползваните другаде; audit", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.admin, { action: "line_delete", id: L(1) });
  eq(r.status, 200, "статус");
  // l1.jpg — само на реда → трие се; rep-s.jpg — стои и в снимките на бланката → не.
  eq(r.body.files, [FU + "l1.jpg"], "файловете");
  const r2 = await call(repo, U.admin, { action: "line_delete", id: L(2) });
  // l2.jpg — копие в stock_returns.photos → не.
  eq(r2.body.files, [], "файл, ползван в „За връщане“, не се трие");
  eq(repo.audits.map((a) => [a.event, a.details.line_id, a.details.via, a.details.files]), [["diff_line_delete", L(1), "line_delete", 1], ["diff_line_delete", L(2), "line_delete", 0]], "audit");
});

Deno.test("D22 чакащо връщане — трие се заедно с реда; взето — 409 без запис; размяна — 409", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.acc, { action: "line_delete", id: L(5) });
  eq([r.status, r.body.returns_dropped], [200, 1], "чакащото връщане");
  assert(!repo.returns.some((s) => s.diff_line_id === L(5)), "сирак в stock_returns не остава");
  for (const [n, msg] of [[8, LINE_RETURN_MSG], [7, LINE_SWAP_MSG]] as [number, string][]) {
    const before = state(repo);
    const x = await call(repo, U.admin, { action: "line_delete", id: L(n) });
    eq([x.status, x.body.message], [409, msg], "ред " + n);
    eq(state(repo), before, "без запис — ред " + n);
  }
  const before = state(repo);
  eq((await call(repo, U.admin, { action: "line_delete", id: L(55) })).status, 404, "няма ред");
  eq(state(repo), before, "404 — без запис");
});

Deno.test("Вариант Б (решение на Тенчо 18.12): запис не от Разлики, дори чакащ → 409 без запис (D22 и D24)", async () => {
  for (const [act, target, msg] of [["line_delete", L(10), LINE_RETURN_MSG], ["report_delete", RS, REPORT_RETURN_MSG]] as [string, string, string][]) {
    const repo = new MemRepo();
    repo.returns.push({ id: "sr-cmp", diff_line_id: L(10), source: "complaint", status: "pending", photos: [] });
    const before = state(repo);
    const r = await call(repo, U.admin, { action: act, id: target });
    eq([r.status, r.body.message], [409, msg], act);
    eq(state(repo), before, act + " — нищо не е изтрито, и записът на рекламацията остава");
  }
  const repo = new MemRepo();
  repo.returns.push({ id: "sr-done", diff_line_id: L(10), source: "diff", status: "completed", photos: [] });
  const before = state(repo);
  eq((await call(repo, U.admin, { action: "line_delete", id: L(10) })).status, 409, "приключено връщане → 409");
  eq(state(repo), before, "приключено — без запис");
});

Deno.test("Вариант Б: празен статус в „За връщане“ = чакащ → трие се заедно с реда / бланката (D22 и D24)", async () => {
  // stock_returns.status е nullable (default 'pending'); в SQL — coalesce(sr.status, 'pending').
  const repo = new MemRepo();
  repo.returns.push({ id: "sr-null", diff_line_id: L(10), source: "diff", status: null, photos: [] });
  const r = await call(repo, U.admin, { action: "line_delete", id: L(10) });
  eq([r.status, r.body.returns_dropped], [200, 1], "D22 — 200, едно изтрито връщане");
  assert(!repo.returns.some((s) => s.id === "sr-null"), "D22 — записът с празен статус не остава сирак");
  eq(repo.line(10), null, "D22 — редът е изтрит");
  const repo2 = new MemRepo();
  repo2.returns.push({ id: "sr-null2", diff_line_id: L(10), source: "diff", status: null, photos: [] });
  const r2 = await call(repo2, U.admin, { action: "report_delete", id: RS });
  eq([r2.status, r2.body.returns_dropped], [200, 1], "D24 — 200, едно изтрито връщане");
  assert(!repo2.returns.some((s) => s.id === "sr-null2"), "D24 — записът с празен статус не остава сирак");
  eq(repo2.audits[0].details.returns_dropped, 1, "D24 — броят е в audit_log");
});

Deno.test("D22 падане вътре в rpc → редът и връщането остават", async () => {
  const repo = new MemRepo();
  repo.failInside = "fk";
  const before = state(repo);
  const r = await call(repo, U.admin, { action: "line_delete", id: L(5) });
  eq(r.status, 409, "fk → 409");
  eq(state(repo), before, "нищо не е изтрито");
  eq(repo.audits.length, 0, "без audit");
});

// ── D24 (admin) ──
Deno.test("D24 право: само роля admin (вкл. admin на склад, = sdCanDeleteReport); другите — 403", async () => {
  for (const k of ["acc", "log", "wh", "mgr"]) {
    const repo = new MemRepo();
    const before = state(repo);
    const r = await call(repo, U[k], { action: "report_delete", id: RS });
    eq([r.status, r.body.message], [403, DELETE_REPORT_RIGHTS_MSG], "D24 " + k);
    eq(state(repo), before, "без запис — " + k);
    eq(repo.calls, [], "rpc не е викана — " + k);
  }
  const repo = new MemRepo();
  eq((await call(repo, U.whAdmin, { action: "report_delete", id: RW })).status, 200, "admin на склад");
});

Deno.test("D24 успех: съобщението → „Отворено“, редовете и бланката; файлове — само неползваните", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.admin, { action: "report_delete", id: RN });
  eq(r.status, 200, "статус");
  eq([r.body.lines, r.body.notes_reopened], [1, 1], "броевете");
  eq([repo.notes[0].status, repo.notes[0].report_id], ["open", null], "съобщението");
  eq([repo.report(RN), repo.line(9)], [null, null], "бланката и редът ги няма");
  eq((r.body.files as string[]).slice().sort(), [FU + "l9.pdf", FU + "rep-n.pdf"], "файловете");
  const r2 = await call(repo, U.admin, { action: "report_delete", id: RS });
  // shared.jpg стои и на друга бланка; l2.jpg — в „За връщане“; rep-s.jpg (бланка + ред) — веднъж.
  eq((r2.body.files as string[]).slice().sort(), [FU + "l1.jpg", FU + "rep-s.jpg"], "файловете на RS");
  eq(repo.audits.map((a) => [a.event, a.details.report_id, a.details.notes_reopened, a.details.via]),
    [["diff_report_delete", RN, 1, "report_delete"], ["diff_report_delete", RS, 0, "report_delete"]], "audit");
  const r3 = await call(repo, U.admin, { action: "report_delete", id: RR });
  eq([r3.status, r3.body.returns_dropped], [200, 1], "чакащо връщане — изтрито заедно");
  assert(!repo.returns.some((s) => s.diff_line_id === L(5)), "сирак не остава");
});

Deno.test("D24 откази: размяна / взето връщане → 409; няма бланка → 404 — без запис", async () => {
  for (const [rid, st, msg] of [[RX, 409, REPORT_SWAP_MSG], [RD, 409, REPORT_RETURN_MSG], [id("50000000", 55), 404, null]] as [string, number, string | null][]) {
    const repo = new MemRepo();
    const before = state(repo);
    const r = await call(repo, U.admin, { action: "report_delete", id: rid });
    eq(r.status, st, rid);
    if (msg) eq(r.body.message, msg, rid + " — текстът");
    eq(state(repo), before, rid + " — без запис");
    eq(repo.audits.length, 0, rid + " — без audit");
  }
});

Deno.test("D24 падане вътре в rpc → съобщението, връщането, редовете и бланката остават", async () => {
  for (const rid of [RN, RR]) {
    const repo = new MemRepo();
    repo.failInside = "check";
    const before = state(repo);
    const r = await call(repo, U.admin, { action: "report_delete", id: rid });
    eq(r.status, 400, "статус");
    eq(state(repo), before, "нищо не е пипнато — " + rid);
  }
});

Deno.test("Р3б: непозволен ключ → 400 без запис", async () => {
  const repo = new MemRepo();
  const before = state(repo);
  eq((await call(repo, U.admin, { action: "line_delete", id: L(10), files: [] })).status, 400, "line_delete + files");
  eq((await call(repo, U.admin, { action: "report_delete", id: RS, force: true })).status, 400, "report_delete + force");
  eq((await call(repo, U.admin, { action: "report_move", id: RW, picks: {}, order: ORD, direction: "supplier" })).status, 400, "report_move + direction");
  eq(state(repo), before, "без запис");
});

// ── Р3б2 (18.12.2026; находка Троян e78b28fd…) — D22 затваря бланката ──
Deno.test("Р3б2 D22: изтрит последният отворен ред, останалите 'received' → бланката е затворена; остава отворен → не", async () => {
  const repo = new MemRepo();
  repo.lines.push({ id: L(60), report_id: RI, store_name: "Враца", status: "received", type: null, attachments: [], material_name: "x" },
    { id: L(61), report_id: RI, store_name: "Враца", status: "new", type: null, attachments: [], material_name: "y" });
  const r1 = await call(repo, U.admin, { action: "line_delete", id: L(61) });
  eq([r1.status, r1.body.report_closed], [200, false], "остава отворен L(6) → не");
  eq(repo.report(RI)!.reviewed, false, "бланката — отворена");
  const r2 = await call(repo, U.admin, { action: "line_delete", id: L(6) });
  eq([r2.status, r2.body.report_closed], [200, true], "последният отворен → затворена");
  eq([repo.report(RI)!.reviewed, repo.report(RI)!.email_pending === true], [true, false], "interstore — без имейл (email_pending не става true)");
  eq(repo.audits[repo.audits.length - 1].details.report_closed, true, "одитът");
});

Deno.test("Р3б2 D22: вече прегледана бланка не се пипа (email_pending не се връща)", async () => {
  const repo = new MemRepo();
  Object.assign(repo.report(RS)!, { reviewed: true, email_pending: false, email_skipped_at: "2026-12-17T10:00:00Z" });
  repo.line(1)!.type = "writein"; repo.line(2)!.type = "missing";   // иначе (доставчик) би се затворила по правилото
  const r = await call(repo, U.admin, { action: "line_delete", id: L(10) });
  eq([r.status, r.body.report_closed], [200, false], "не е затваряна наново");
  eq(repo.report(RS)!.email_pending, false, "„Без имейл“ остава");
});

Deno.test("Р3б2 D22: доставчик — последният нерешен ред, останалите с тип → затворена + email_pending; остава нерешен → не", async () => {
  const repo = new MemRepo();
  repo.line(1)!.type = "writein"; repo.line(1)!.status = "pending";
  const r1 = await call(repo, U.admin, { action: "line_delete", id: L(10) });
  eq([r1.status, r1.body.report_closed], [200, false], "L(2) е без тип → не");
  eq(repo.report(RS)!.reviewed, false, "отворена");
  repo.line(2)!.type = "missing"; repo.line(2)!.status = "pending";
  repo.lines.push({ id: L(63), report_id: RS, store_name: "Враца", status: "new", type: null, attachments: [], material_name: "z" });
  const r2 = await call(repo, U.admin, { action: "line_delete", id: L(63) });
  eq([r2.status, r2.body.report_closed], [200, true], "последният нерешен → затворена");
  eq([repo.report(RS)!.reviewed, repo.report(RS)!.email_pending], [true, true], "доставчик — чака имейл");
});

Deno.test("Р3б2 D22: Сторна — затваря по типа, без имейл", async () => {
  const repo = new MemRepo();
  repo.lines.push({ id: L(64), report_id: RW, store_name: "Враца", status: "taken", type: "storno", attachments: [], material_name: "s" });
  const r = await call(repo, U.admin, { action: "line_delete", id: L(3) });
  eq([r.status, r.body.report_closed], [200, true], "отговорът");
  eq([repo.report(RW)!.reviewed, repo.report(RW)!.email_pending === true], [true, false], "Сторна — без имейл");
});
