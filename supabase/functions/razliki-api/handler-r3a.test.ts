// supabase/functions/razliki-api/handler-r3a.test.ts
// deno test supabase/functions/razliki-api/handler-r3a.test.ts --allow-env
// Етап Р3а (сесия razliki-r3, 17.12.2026): действията на офиса през razliki-api —
// D12 route_close, D13 line_resolve (+ line_return_add), D14 line_credit_note,
// D16 report_email_skip, D17 report_email_mark. База в паметта (MemRepo) — без
// мрежа. routeCloseLine и resolveLine са „всичко или нищо“ като rpc
// razliki_line_route_close / razliki_line_resolve; failResolve / failRouteReport
// симулират паднал запис ВЪТРЕ в rpc-то (след като редът вече е бил обновен).
//
// Мутационна проверка — в хедъра на tests/razliki-r3a.test.js (общ списък за
// Deno, jsdom, синхрона и схемата).
import {
  EMAIL_STATE_MSG, handleRazliki, LINE_STATE_MSG, NO_RIGHTS,
  type AuditEntry, type Repo, type Row, type User, type WriteFail,
} from "./handler.ts";
import { RZ_DOCNUM_MSG, RZ_RETURN_DONE_MSG } from "./rules.js";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "z".repeat(48));

function assert(c: unknown, msg: string): asserts c { if (!c) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const NOW = Date.parse("2026-12-17T22:30:00Z");   // 00:30 на 18.12 в София — датата на обекта е 18-ти
const NOW_ISO = new Date(NOW).toISOString();
const WH = "Логистичен склад Добрич";
const id = (p: string, n: number) => p + "-0000-4000-8000-" + String(n).padStart(12, "0");
const RI = id("30000000", 1);   // междускладова Враца ← Добрич
const RI2 = id("30000000", 2);  // междускладова Враца, един ред (последен → бланката)
const RS = id("40000000", 1);   // доставчик Враца
const RS2 = id("40000000", 2);  // доставчик Враца, един нерешен ред
const RW = id("40000000", 3);   // Сторна по грешен прием
const RB = id("40000000", 4);   // Между обекти
const RE = id("40000000", 5);   // доставчик, решена, чака имейл
const L = (n: number) => id("bbbbbbbb", n);

const U: Record<string, User> = {
  mgr: { id: "u-mgr", email: "m@x", display_name: "Управител Враца", role: "manager", store_name: "Враца", assigned_stores: null, active: true },
  gab: { id: "u-gab", email: "g@x", display_name: "Управител Габрово", role: "manager", store_name: "Габрово", assigned_stores: null, active: true },
  wh: { id: "u-wh", email: "w@x", display_name: "Склад Добрич", role: "logistics", store_name: WH, assigned_stores: null, active: true, notify_groups: ["razliki_co"] },
  admin: { id: "u-admin", email: "a@x", display_name: "Админ", role: "admin", store_name: "Централен офис", assigned_stores: null, active: true, notify_groups: [] },
  co: { id: "u-co", email: "mig@x", display_name: "Миглена", role: "admin", store_name: "Централен офис", assigned_stores: null, active: true, notify_groups: ["controlling", "razliki_co", "razliki_barcode"] },
  bar: { id: "u-bar", email: "bar@x", display_name: "Баркод", role: "accounting", store_name: "Централен офис", assigned_stores: null, active: true, notify_groups: "{razliki_barcode}" },
  reg: { id: "u-reg", email: "r@x", display_name: "Регионален Враца", role: "accounting", store_name: "Централен офис", assigned_stores: ["Враца"], active: true, is_regional: true },
  reg2: { id: "u-reg2", email: "r2@x", display_name: "Регионален Габрово", role: "accounting", store_name: "Централен офис", assigned_stores: ["Габрово"], active: true, is_regional: true },
  cvet: { id: "u-cvet", email: "C.Teneva@temax.bg", display_name: "Цветелина", role: "accounting", store_name: "Централен офис", assigned_stores: null, active: true },
  acc: { id: "u-acc", email: "b@x", display_name: "Счетоводител", role: "accounting", store_name: "Централен офис", assigned_stores: null, active: true },
  accStore: { id: "u-accs", email: "as@x", display_name: "Счетоводител Враца", role: "accounting", store_name: "Враца", assigned_stores: null, active: true },
};
const H1 = "2026-12-17T09:00:00Z";

class MemRepo implements Repo {
  users = Object.values(U);
  reports: Row[] = [];
  lines: Row[] = [];
  swaps: Row[] = [];
  returns: Row[] = [];
  audits: AuditEntry[] = [];
  calls: string[] = [];
  failResolve: WriteFail | null = null;       // падане ВЪТРЕ в rpc-то, след реда
  failRouteReport: WriteFail | null = null;   // падане на бланката в route_close
  constructor() {
    const rp = (rid: string, direction: string, o: Row = {}) => Object.assign({ id: rid, direction, store_name: "Враца", counterpart: direction === "interstore" ? WH : "ДОСТ",
      submitted_by: "Управител Враца", photos: [], reviewed: false, email_pending: false, email_sent_at: null, email_skipped_at: null, created_at: H1 }, o);
    this.reports = [rp(RI, "interstore"), rp(RI2, "interstore"), rp(RS, "supplier"), rp(RS2, "supplier"), rp(RW, "wrong_receipt"),
      rp(RB, "between_stores", { counterpart: "Габрово" }), rp(RE, "supplier", { reviewed: true, email_pending: true })];
    const ln = (n: number, rid: string, o: Row) => Object.assign({ id: L(n), report_id: rid, store_name: "Враца", supplier: "ДОСТ", material_code: "10" + n,
      material_name: "Артикул " + n, status: "new", type: null, quantity: 10, quantity_received: 8, quantity_supplier_doc: null,
      warehouse_response: null, store_response: null, credit_note_issued: false, order_number: "4100000001", return_order_number: "4200000009", attachments: [] }, o);
    this.lines = [
      ln(1, RI, { difference_category: "undelivered" }),                    // D12 — ЦО (не насочен)
      ln(2, RI, { difference_category: "damaged" }),                        // D12 — насочен към регионалния
      ln(3, RI, { difference_category: "wrong_barcode" }),                  // D12 — насочен, грешен баркод
      ln(4, RI, { difference_category: "undelivered" }),                    // D12 — с отворена размяна
      ln(5, RI, { difference_category: "undelivered", status: "received" }), // вече приключен
      ln(6, RI2, { difference_category: "undelivered" }),                   // единственият ред на RI2
      ln(10, RS, {}),                                                       // D13 нерешен
      ln(11, RS, { quantity: 180486328 }),                                  // номер на документ в количеството
      ln(12, RS, { type: "return", status: "pending", quantity: 2 }),       // връщане, ВЗЕТО в „За връщане“
      ln(13, RS, { type: "return", status: "pending", quantity: 2 }),       // връщане, чакащо в „За връщане“
      ln(14, RS, { type: "missing", status: "pending" }),                   // D14
      ln(15, RS, { type: "writein", status: "pending" }),                   // D14 — не е липса
      ln(16, RS, { type: "return", status: "pending" }),                    // line_return_add — без запис
      ln(20, RS2, { quantity: 4, quantity_received: 7 }),                   // D13 — единственият, връщане (+3)
      ln(30, RW, {}),                                                       // Сторна
      ln(40, RB, { difference_category: "undelivered" }),                   // Между обекти
      ln(50, RE, { type: "writein", status: "pending" }),
    ];
    this.swaps = [{ id: "sw1", from_line_id: L(4), to_line_id: L(99), status: "open" }];
    this.returns = [
      { id: "sr12", diff_line_id: L(12), source: "diff", status: "taken" },
      { id: "sr13", diff_line_id: L(13), source: "diff", status: "pending" },
      { id: "sr13b", diff_line_id: L(13), source: "complaint", status: "pending" },
    ];
  }
  clone<T>(x: T): T { return JSON.parse(JSON.stringify(x)); }
  line(n: number) { return this.lines.find((l) => l.id === L(n)) as Row; }
  report(rid: string) { return this.reports.find((r) => r.id === rid) as Row; }
  async getUser(uid: string) { return this.users.find((u) => u.id === uid) || null; }
  async storeUsers(): Promise<Row[]> { return []; }
  async getReport(rid: string) { const r = this.reports.find((x) => x.id === rid); return r ? this.clone(r) : null; }
  async getLine(lid: string) { const r = this.lines.find((x) => x.id === lid); return r ? this.clone(r) : null; }
  async linesOfReport(rid: string) { return this.clone(this.lines.filter((l) => l.report_id === rid)); }
  async swapsForLines(ids: string[]) { return this.clone(this.swaps.filter((s) => ids.indexOf(String(s.from_line_id)) >= 0 || ids.indexOf(String(s.to_line_id)) >= 0)); }
  async notesForReport(): Promise<Row[]> { return []; }
  async returnLinked(lid: string) { return this.returns.some((r) => r.diff_line_id === lid); }
  async submitReport(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async insertLine(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async updateLine(lid: string, patch: Row) { this.calls.push("updateLine"); const r = this.lines.find((x) => x.id === lid); if (!r) return null; Object.assign(r, this.clone(patch)); return this.clone(r); }
  async updateReport(): Promise<null> { throw new Error("Р3а не пише бланката с updateReport"); }
  async audit(e: AuditEntry) { this.audits.push(e); }
  async receiveLine(): Promise<null> { throw new Error("не се ползва"); }
  async deleteLineOwn(): Promise<null> { throw new Error("D23: виж handler-r2.test.ts / handler-r3b.test.ts"); }
  async deleteReport(): Promise<null> { throw new Error("не се ползва"); }
  async setting(): Promise<null> { throw new Error("не се ползва"); }
  async storeNameList(): Promise<string[]> { throw new Error("не се ползва"); }
  async getCargo(): Promise<null> { throw new Error("не се ползва"); }
  async getTransfer(): Promise<null> { throw new Error("не се ползва"); }
  async updateLineIfNull(): Promise<null> { throw new Error("не се ползва"); }
  async closeBsLine(): Promise<null> { throw new Error("не се ползва"); }
  private reviewed(rid: string) {
    const r = this.reports.find((x) => x.id === rid) as Row;
    r.reviewed = true;
    if (r.direction !== "interstore" && r.direction !== "wrong_receipt" && r.direction !== "between_stores" && !r.email_sent_at) r.email_pending = true;
    return this.clone(r);
  }
  // rpc razliki_line_route_close
  async routeCloseLine(lid: string, patch: Row) {
    this.calls.push("routeCloseLine");
    const snapL = this.clone(this.lines);
    const l = this.lines.find((x) => x.id === lid);
    if (!l || l.status === "received") return null;
    Object.assign(l, this.clone(patch), { status: "received" });
    let rep: Row | null = null;
    if (l.report_id && this.lines.filter((x) => x.report_id === l.report_id).every((x) => x.status === "received")) {
      if (this.failRouteReport) { this.lines = snapL; return this.failRouteReport; }
      rep = this.reviewed(String(l.report_id));
    }
    return { line: this.clone(l), report: rep };
  }
  // rpc razliki_line_resolve — снимка и връщане при провал вътре.
  async resolveLine(lid: string, patch: Row, ret: Row | null) {
    this.calls.push("resolveLine");
    const snapL = this.clone(this.lines), snapR = this.clone(this.reports), snapS = this.clone(this.returns);
    const l = this.lines.find((x) => x.id === lid);
    if (!l) return null;
    const type = String(patch.type);
    assert((type === "return") === (ret !== null), "p_return — само и задължително при „Връщане“");
    if (type !== "return" && l.type === "return" && this.returns.some((s) => s.diff_line_id === lid && s.source === "diff" && (s.status === "taken" || s.status === "completed"))) {
      return "blocked" as const;
    }
    Object.assign(l, this.clone(patch));
    let created = false, dropped = 0;
    if (type === "return") {
      if (!this.returns.some((s) => s.diff_line_id === lid)) { this.returns.push(Object.assign({ id: "sr-new-" + this.returns.length }, this.clone(ret))); created = true; }
    } else {
      const before = this.returns.length;
      this.returns = this.returns.filter((s) => !(s.diff_line_id === lid && s.source === "diff" && s.status !== "taken" && s.status !== "completed"));
      dropped = before - this.returns.length;
    }
    if (this.failResolve) { this.lines = snapL; this.reports = snapR; this.returns = snapS; return this.failResolve; }
    let rep: Row | null = null;
    if (l.report_id && this.lines.filter((x) => x.report_id === l.report_id).every((x) => !!x.type)) rep = this.reviewed(String(l.report_id));
    return { line: this.clone(l), report: rep, returnCreated: created, returnsDropped: dropped };
  }
  async insertReturn(row: Row) { this.calls.push("insertReturn"); this.returns.push(Object.assign({ id: "sr-add-" + this.returns.length }, this.clone(row))); return { id: "x" }; }
  async updateReportIf(rid: string, patch: Row, cond: Row) {
    this.calls.push("updateReportIf");
    const r = this.reports.find((x) => x.id === rid);
    if (!r || Object.keys(cond).some((k) => r[k] !== cond[k])) return null;
    Object.assign(r, this.clone(patch));
    return this.clone(r);
  }
  async moveReport(): Promise<null> { throw new Error("Р3б: виж handler-r3b.test.ts"); }
  async deleteLineOffice(): Promise<null> { throw new Error("Р3б: виж handler-r3b.test.ts"); }
  async deleteReportAdmin(): Promise<null> { throw new Error("Р3б: виж handler-r3b.test.ts"); }
  async getSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async updateSwapIf(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async linkSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async unlinkSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async closeSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
}

async function call(repo: MemRepo, user: User, body: Row) {
  const session = await signSession({ uid: user.id, role: user.role, email: user.email }, Math.floor(NOW / 1000) - 60);
  const req = new Request("http://x/razliki-api", { method: "POST", body: JSON.stringify(Object.assign({ session }, body)) });
  const res = await handleRazliki(req, () => repo, NOW);
  return { status: res.status, body: await res.json() as Row };
}
const st = async (repo: MemRepo, u: User, b: Row) => (await call(repo, u, b)).status;

// ── D12 ───────────────────────────────────────────────────────────────────
Deno.test("D12 route_close: група razliki_co — да (кой / кога / коментар от сървъра); admin без групата, склад с групата, обект — 403", async () => {
  const repo = new MemRepo();
  for (const u of [U.admin, U.wh, U.mgr, U.acc, U.bar, U.reg]) {
    const r = await call(repo, u, { action: "route_close", id: L(1), comment: "готово" });
    eq([r.status, r.body.message], [403, NO_RIGHTS], "отказ за " + u.display_name);
  }
  eq(repo.line(1).status, "new", "нищо не е записано");
  const ok = await call(repo, U.co, { action: "route_close", id: L(1), comment: "  оправено в SAP  " });
  eq(ok.status, 200, "razliki_co");
  const l = repo.line(1);
  eq([l.status, l.completed_by, l.completed_at, l.resolution_comment], ["received", "Миглена", NOW_ISO, "оправено в SAP"], "записът");
  eq(ok.body.report_closed, false, "има още отворени редове");
  eq(repo.audits.map((a) => [a.event, a.details.via, a.details.to]), [["diff_line_status", "route_close", "received"]], "одит");
});
Deno.test("D12: насочен ред — регионалният на обекта (повредена) и razliki_barcode (грешен баркод); чужд регионален — 403", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.reg2, { action: "route_close", id: L(2), comment: "x" }), 403, "регионален на друг обект");
  eq(await st(repo, U.bar, { action: "route_close", id: L(2), comment: "x" }), 403, "баркод — не за повредена");
  eq(await st(repo, U.reg, { action: "route_close", id: L(2), comment: "x" }), 200, "регионалният на Враца");
  eq(await st(repo, U.reg, { action: "route_close", id: L(3), comment: "x" }), 403, "регионален — не за баркод");
  eq(await st(repo, U.bar, { action: "route_close", id: L(3), comment: "x" }), 200, "група razliki_barcode (низ „{…}“ от базата)");
});
Deno.test("D12: отворена размяна → 403; празен коментар → 400; вече приключен → 409; последният ред → бланката в същия отговор", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.co, { action: "route_close", id: L(4), comment: "x" }), 403, "отворена размяна — води се в sdSwapPanel");
  const e = await call(repo, U.co, { action: "route_close", id: L(6), comment: "   " });
  eq([e.status, e.body.message], [400, "Впиши коментар — какво е направено"], "без коментар");
  eq(repo.line(6).status, "new", "без запис");
  const r = await call(repo, U.co, { action: "route_close", id: L(5), comment: "x" });
  eq([r.status, r.body.message], [409, LINE_STATE_MSG], "приключен");
  const last = await call(repo, U.co, { action: "route_close", id: L(6), comment: "x" });
  eq([last.status, last.body.report_closed], [200, true], "последният");
  eq([repo.report(RI2).reviewed, repo.report(RI2).email_pending], [true, false], "междускладова — прегледана, без имейл");
  eq(repo.calls.filter((c) => c === "routeCloseLine").length, 1, "една rpc, без втора заявка за бланката");
});
Deno.test("D12: паднала бланка вътре в rpc → нищо (и редът остава отворен), 400", async () => {
  const repo = new MemRepo();
  repo.failRouteReport = "check";
  const r = await call(repo, U.co, { action: "route_close", id: L(6), comment: "x" });
  eq(r.status, 400, "провал");
  eq([repo.line(6).status, repo.line(6).completed_by ?? null, repo.report(RI2).reviewed], ["new", null, false], "нито ред, нито бланка");
  eq(repo.audits.length, 0, "без одит");
});

// ── D13 ───────────────────────────────────────────────────────────────────
Deno.test("D13 line_resolve: само офисът (canReviewDiff); обект, склад — 403; кой / кога от сървъра", async () => {
  const repo = new MemRepo();
  for (const u of [U.mgr, U.wh]) eq(await st(repo, u, { action: "line_resolve", id: L(10), type: "writein" }), 403, "отказ за " + u.display_name);
  eq(repo.line(10).type, null, "нищо");
  const r = await call(repo, U.acc, { action: "line_resolve", id: L(10), type: "writein" });
  eq(r.status, 200, "accounting");
  const l = repo.line(10);
  eq([l.type, l.status, l.resolved_by, l.resolved_at, l.quantity], ["writein", "pending", "Счетоводител", NOW_ISO, 10], "заприхождаване — количеството не се пипа");
  eq(repo.audits.map((a) => [a.event, a.details.to, a.details.type_to]), [["diff_line_status", "pending", "writein"]], "одит");
});
Deno.test("D13: типът по посоката — Между обекти / междускладова → 403; Сторна — само storno (taken + completed_*); not_invoiced — само доставчик", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(40), type: "writein" }), 403, "Между обекти");
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(1), type: "missing" }), 403, "междускладова");
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(30), type: "writein" }), 403, "Сторна — не заприхождаване");
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(10), type: "storno" }), 403, "доставчик — не сторно");
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(10), type: "bogus" }), 403, "непознат тип");
  const r = await call(repo, U.admin, { action: "line_resolve", id: L(30), type: "storno" });
  eq([r.status, r.body.report_closed], [200, true], "сторно — бланката от един ред");
  const l = repo.line(30);
  eq([l.status, l.completed_by, l.completed_at], ["taken", "Админ", NOW_ISO], "сторно е крайно");
  eq(repo.report(RW).email_pending, false, "Сторна — без имейл");
});
Deno.test("D13: „Изхвърлете“ — само доставчик; приключен с решението; смяна ОТ него отваря реда и маха следата", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(30), type: "dispose" }), 403, "Сторна");
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(40), type: "dispose" }), 403, "Между обекти");
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(1), type: "dispose" }), 403, "междускладова");
  const q = repo.line(10).quantity;
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(10), type: "dispose" }), 200, "доставчик");
  const l = repo.line(10);
  eq([l.type, l.status, l.resolved_by, l.completed_by, l.completed_at, l.quantity], ["dispose", "taken", "Админ", "Админ", NOW_ISO, q], "приключен");
  eq(repo.returns.filter((s) => s.diff_line_id === L(10)).length, 0, "без „За връщане“");
  eq(await st(repo, U.admin, { action: "line_mark_taken", id: L(10) }) === 200, false, "няма втора стъпка");
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(10), type: "writein" }), 200, "смяна");
  eq([repo.line(10).status, repo.line(10).completed_by, repo.line(10).completed_at], ["pending", null, null], "отворен наново");
});
Deno.test("D13: количество като номер на документ → 400, нищо; Липса — реалната разлика", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.admin, { action: "line_resolve", id: L(11), type: "missing" });
  eq([r.status, r.body.message], [400, RZ_DOCNUM_MSG], "номер на документ");
  eq(repo.line(11).type, null, "без запис");
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(10), type: "missing" }), 200, "липса");
  eq(repo.line(10).quantity, 2, "10 − 8");
});
Deno.test("D13: Връщане → ред в „За връщане“ (количеството — излишъкът; датата на обекта по София); бланката — в същия отговор", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.accStore, { action: "line_resolve", id: L(20), type: "return" });
  eq([r.status, r.body.return_created, r.body.report_closed], [200, true, true], "връщане");
  eq(repo.line(20).quantity, 3, "7 − 4");
  const sr = repo.returns.find((s) => s.diff_line_id === L(20)) as Row;
  eq([sr.store_name, sr.supplier, sr.product_name, sr.sap_code, sr.quantity, sr.order_number, sr.purchase_order, sr.reason, sr.status, sr.source, sr.created_by],
    ["Враца", "ДОСТ", "Артикул 20", "1020", 3, "4100000001", "4200000009", "Излишък от разлика — ДОСТ", "pending", "diff", "Счетоводител Враца"], "редът в „За връщане“");
  eq([sr.confirmed_date, sr.confirmed_by, sr.confirmed_at], ["2026-12-18", "store:Враца", NOW_ISO], "обектът сам → следа с днешната дата по София");
  eq([repo.report(RS2).reviewed, repo.report(RS2).email_pending], [true, true], "доставчик — чака имейл");
  const again = await call(repo, U.admin, { action: "line_resolve", id: L(20), type: "return" });
  eq([again.status, again.body.return_created], [200, false], "повторно — без втори запис");
  eq(repo.returns.filter((s) => s.diff_line_id === L(20)).length, 1, "един ред");
});
Deno.test("D13: офисът → „За връщане“ без следа на обекта", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(20), type: "return" }), 200, "admin");
  const sr = repo.returns.find((s) => s.diff_line_id === L(20)) as Row;
  eq([sr.confirmed_date ?? null, sr.confirmed_by ?? null, sr.created_by], [null, null, "Админ"], "без следа");
});
Deno.test("D13: смяна ОТ Връщане — взето връщане → 409 без запис; чакащо → трие се (само source diff)", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.admin, { action: "line_resolve", id: L(12), type: "writein" });
  eq([r.status, r.body.message], [409, RZ_RETURN_DONE_MSG], "изпълнено връщане");
  eq([repo.line(12).type, repo.returns.length], ["return", 3], "нищо не е пипнато");
  const ok = await call(repo, U.admin, { action: "line_resolve", id: L(13), type: "missing" });
  eq([ok.status, ok.body.returns_dropped], [200, 1], "чакащото — изтрито");
  eq(repo.returns.map((s) => s.id), ["sr12", "sr13b"], "рекламацията остава");
});
Deno.test("D13: паднал запис вътре в rpc → нищо: нито тип, нито „За връщане“, нито бланка (правило 13)", async () => {
  const repo = new MemRepo();
  repo.failResolve = "check";
  const r = await call(repo, U.admin, { action: "line_resolve", id: L(20), type: "return" });
  eq(r.status, 400, "провал");
  eq([repo.line(20).type, repo.line(20).quantity, repo.returns.length, repo.report(RS2).reviewed], [null, 4, 3, false], "всичко както преди");
  eq(repo.audits.length, 0, "без одит");
  repo.failResolve = "fk";
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(13), type: "missing" }), 409, "fk → 409");
  eq([repo.line(13).type, repo.returns.length], ["return", 3], "чакащото не е изтрито");
});

// ── line_return_add ──────────────────────────────────────────────────────
Deno.test("line_return_add: офисът, ред тип Връщане без запис → създава; със запис → не; друг тип → 409; чужд обект, склад → 403", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.gab, { action: "line_return_add", id: L(16) }), 403, "чужд обект");
  eq(await st(repo, U.wh, { action: "line_return_add", id: L(16) }), 403, "склад");
  eq(await st(repo, U.mgr, { action: "line_return_add", id: L(15) }), 409, "обектът, ред не-връщане");
  eq(await st(repo, U.admin, { action: "line_return_add", id: L(14) }), 409, "не е връщане");
  const r = await call(repo, U.admin, { action: "line_return_add", id: L(16) });
  eq([r.status, r.body.created], [200, true], "създаден");
  const sr = repo.returns.find((s) => s.diff_line_id === L(16)) as Row;
  eq([sr.quantity, sr.source, sr.status, sr.created_by], [10, "diff", "pending", "Админ"], "редът");
  const again = await call(repo, U.admin, { action: "line_return_add", id: L(16) });
  eq([again.status, again.body.created], [200, false], "двоен клик — без втори");
  eq(repo.returns.filter((s) => s.diff_line_id === L(16)).length, 1, "един");
});

// ── D14 ───────────────────────────────────────────────────────────────────
Deno.test("D14 line_credit_note: офисът по Липса — да (точна стойност); обект → 403 с текста; не-липса, склад → 403; не-bool → 400", async () => {
  const repo = new MemRepo();
  const s = await call(repo, U.mgr, { action: "line_credit_note", id: L(14), value: true });
  eq([s.status, s.body.message], [403, "Липсите се изписват от Контролинга"], "обектът");
  eq(await st(repo, U.wh, { action: "line_credit_note", id: L(14), value: true }), 403, "склад");
  eq(await st(repo, U.admin, { action: "line_credit_note", id: L(15), value: true }), 403, "заприхождаване — бутон няма");
  eq(await st(repo, U.admin, { action: "line_credit_note", id: L(14), value: "true" }), 400, "низ");
  eq(repo.line(14).credit_note_issued, false, "нищо");
  eq(await st(repo, U.acc, { action: "line_credit_note", id: L(14), value: true }), 200, "accounting");
  eq(await st(repo, U.acc, { action: "line_credit_note", id: L(14), value: true }), 200, "двоен клик — пак true, не превключва");
  eq(repo.line(14).credit_note_issued, true, "издадено");
  eq(await st(repo, U.admin, { action: "line_credit_note", id: L(14), value: false }), 200, "обратно");
  eq(repo.line(14).credit_note_issued, false, "неиздадено");
});

// ── D16 / D17 ─────────────────────────────────────────────────────────────
Deno.test("D16 report_email_skip: admin / c.teneva при чакащ имейл — да; не чака → 409; друг → 403; втори път → 409", async () => {
  const repo = new MemRepo();
  for (const u of [U.acc, U.mgr, U.wh]) eq(await st(repo, u, { action: "report_email_skip", id: RE }), 403, "отказ за " + u.display_name);
  const no = await call(repo, U.admin, { action: "report_email_skip", id: RS });
  eq([no.status, no.body.message], [409, EMAIL_STATE_MSG], "не чака имейл");
  eq(await st(repo, U.cvet, { action: "report_email_skip", id: RE }), 200, "имейлът — без значение от регистъра");
  eq([repo.report(RE).email_pending, repo.report(RE).email_skipped_at], [false, NOW_ISO], "записът");
  eq(await st(repo, U.admin, { action: "report_email_skip", id: RE }), 409, "вече отказан");
});
Deno.test("D16: условният запис — друг е пратил между четенето и записа → 409", async () => {
  const repo = new MemRepo();
  const orig = repo.getReport.bind(repo);
  repo.getReport = async (rid: string) => { const r = await orig(rid); repo.report(RE).email_pending = false; return r; };
  eq(await st(repo, U.admin, { action: "report_email_skip", id: RE }), 409, "условен");
  eq(repo.report(RE).email_skipped_at, null, "без запис");
});
Deno.test("D17 report_email_mark: admin / c.teneva — да (час от сървъра, отказът се отменя); Сторна / Между обекти, друг → 403", async () => {
  const repo = new MemRepo();
  repo.report(RE).email_skipped_at = "2026-12-01T00:00:00Z";
  eq(await st(repo, U.acc, { action: "report_email_mark", id: RE }), 403, "accounting");
  eq(await st(repo, U.admin, { action: "report_email_mark", id: RW }), 403, "Сторна");
  eq(await st(repo, U.admin, { action: "report_email_mark", id: RB }), 403, "Между обекти");
  eq(await st(repo, U.cvet, { action: "report_email_mark", id: RE }), 200, "Цветелина");
  const r = repo.report(RE);
  eq([r.email_sent_at, r.email_pending, r.email_skipped_at], [NOW_ISO, false, null], "записът");
  eq(await st(repo, U.admin, { action: "report_email_mark", id: RI }), 200, "междускладова — бутонът го има в таблицата");
});

// ── Общи ─────────────────────────────────────────────────────────────────
Deno.test("Р3а: без пропуск → 401 за всяко ново действие; непознато поле → 400; липсващ ред → 404", async () => {
  const repo = new MemRepo();
  for (const a of ["route_close", "line_resolve", "line_return_add", "line_credit_note", "report_email_skip", "report_email_mark"]) {
    const req = new Request("http://x/razliki-api", { method: "POST", body: JSON.stringify({ action: a, id: L(10) }) });
    const res = await handleRazliki(req, () => repo, NOW);
    eq([res.status, (await res.json() as Row).reason], [401, "session_expired"], "401 " + a);
  }
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(10), type: "writein", resolved_by: "Хакер" }), 400, "resolved_by от браузъра");
  eq(await st(repo, U.admin, { action: "report_email_mark", id: RE, email_sent_at: "2020-01-01" }), 400, "часът от браузъра");
  eq(await st(repo, U.admin, { action: "line_resolve", id: L(98), type: "writein" }), 404, "няма ред");
  eq(repo.calls.length, 0, "нито един запис");
});

Deno.test("line_return_add: обектът по СВОЙ ред (записът на модала, D2) — да, със следата на обекта", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.mgr, { action: "line_return_add", id: L(16) });
  eq([r.status, r.body.created], [200, true], "обектът");
  const sr = repo.returns.find((s) => s.diff_line_id === L(16)) as Row;
  eq([sr.created_by, sr.confirmed_date, sr.confirmed_by], ["Управител Враца", "2026-12-18", "store:Враца"], "следата");
});
