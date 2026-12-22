// supabase/functions/razliki-api/handler-r2.test.ts
// deno test supabase/functions/razliki-api/handler-r2.test.ts --allow-env
// Етап Р2 (сесия razliki-r2, 16.12.2026): D4–D11, D23, D24 (обектът) през
// razliki-api. База в паметта (MemRepo) — без мрежа. receiveLine и deleteReport
// са „всичко или нищо“ като rpc razliki_line_receive / razliki_report_delete;
// failReceiveReport / failDeleteReport симулират паднал ВТОРИ запис в rpc-то.
//
// Мутационна проверка (16.12.2026) — в хедъра на tests/razliki-r2.test.js (общ
// списък за Deno, jsdom и схемата; М1–М6а падат тук). Чистият код: 15 passed.
import {
  handleRazliki, LAST_LINE_MSG, LINE_DEL_MSG, LINE_STATE_MSG, NO_RIGHTS, REPORT_DEL_MSG, sofiaDayMonth, sofiaNoonIso, sofiaToday,
  type AuditEntry, type Repo, type Row, type User, type WriteFail,
} from "./handler.ts";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "y".repeat(48));

function assert(c: unknown, msg: string): asserts c { if (!c) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const NOW = Date.parse("2026-12-16T10:00:00Z");   // 12:00 в София (зимно, UTC+2)
const B = "https://xiwkdiqqplgdcrkewgtv.supabase.co/storage/v1/object/public/bulletin-files/";
const WH = "Логистичен склад Добрич", WH2 = "Логистичен склад Търговище";
const id = (p: string, n: number) => p + "-0000-4000-8000-" + String(n).padStart(12, "0");
const RI = id("10000000", 1);   // междускладова Враца ← Добрич
const RG = id("10000000", 2);   // междускладова Габрово ← Добрич
const RT = id("10000000", 3);   // междускладова Враца ← Търговище
const RS = id("20000000", 1);   // доставчик Враца, редове с тип (D8)
const RD = id("20000000", 2);   // доставчик Враца, прясна, от обекта (D23, D24)
const RD1 = id("20000000", 3);  // доставчик Враца, прясна, един ред (D23 — последният)
const ROLD = id("20000000", 4); // доставчик Враца, на 100 ч (D24 — извън 72 ч)
const RCO = id("20000000", 5);  // доставчик Враца, подадена от ЦО (D24 — чужд подател)
const L = (n: number) => id("aaaaaaaa", n);

const U: Record<string, User> = {
  mgr: { id: "u-mgr", email: "m@x", display_name: "Управител Враца", role: "manager", store_name: "Враца", assigned_stores: null, active: true },
  skl: { id: "u-skl", email: "s@x", display_name: "Склад Враца", role: "sklad", store_name: "Враца", assigned_stores: null, active: true },
  gab: { id: "u-gab", email: "g@x", display_name: "Инфо Габрово", role: "info", store_name: "Габрово", assigned_stores: null, active: true },
  wh: { id: "u-wh", email: "w@x", display_name: "Склад Добрич", role: "logistics", store_name: WH, assigned_stores: null, active: true },
  wh2: { id: "u-wh2", email: "w2@x", display_name: "Склад Търговище", role: "logistics", store_name: WH2, assigned_stores: null, active: true },
  admin: { id: "u-admin", email: "a@x", display_name: "Админ", role: "admin", store_name: "Централен офис", assigned_stores: null, active: true },
  reg: { id: "u-reg", email: "r@x", display_name: "Регионален Враца", role: "admin", store_name: "Централен офис", assigned_stores: ["Враца"], active: true },
  acc: { id: "u-acc", email: "b@x", display_name: "Счетоводител", role: "accounting", store_name: "Централен офис", assigned_stores: ["Габрово"], active: true },
  cov: { id: "u-cov", email: "c@x", display_name: "Снабдяване", role: "supply", store_name: "Централен офис", assigned_stores: null, active: true },
};
const H1 = "2026-12-16T09:00:00Z";   // преди 1 ч

class MemRepo implements Repo {
  users = Object.values(U);
  reports: Row[] = [];
  lines: Row[] = [];
  swaps: Row[] = [];
  notes: Row[] = [];
  returns: Row[] = [];
  audits: AuditEntry[] = [];
  calls: string[] = [];
  failReceiveReport = false;
  failDeleteReport: WriteFail | null = null;
  constructor() {
    const isr = (rid: string, store: string, wh: string) => ({ id: rid, direction: "interstore", store_name: store, counterpart: wh, submitted_by: "Управител " + store, photos: [], reviewed: false, created_at: H1, doc_date: "2026-12-10" });
    const sup = (rid: string, by: string, at: string, photos: Row[] = []) => ({ id: rid, direction: "supplier", store_name: "Враца", counterpart: "ДОСТ", submitted_by: by, photos, reviewed: false, created_at: at });
    this.reports = [isr(RI, "Враца", WH), isr(RG, "Габрово", WH), isr(RT, "Враца", WH2),
      sup(RS, "Управител Враца", H1), sup(RD, "Управител Враца", H1, [{ url: B + "differences/1_a.jpg", name: "a" }]),
      sup(RD1, "Управител Враца", H1), sup(ROLD, "Управител Враца", "2026-12-12T06:00:00Z"), sup(RCO, "Миглена Павлова", H1)];
    const il = (n: number, rid: string, store: string, o: Row) => Object.assign({ id: L(n), report_id: rid, store_name: store, material_code: "10" + n, material_name: "Артикул " + n, status: "new", type: null, warehouse_response: null, store_response: null, attachments: [] }, o);
    this.lines = [
      il(1, RI, "Враца", { difference_category: "undelivered", warehouse_response: "return" }),                         // D4, D6
      il(2, RI, "Враца", { difference_category: "excess", warehouse_response: "return" }),                              // D4 + ZSTR
      il(3, RI, "Враца", { difference_category: "excess", warehouse_response: "send_back" }),                           // D5
      il(4, RI, "Враца", { difference_category: "undelivered", warehouse_response: "sent" }),                           // D7 обектът
      il(5, RI, "Враца", { difference_category: "excess", warehouse_response: "return", store_response: "sap_done", store_response_at: "2026-12-14T08:00:00Z" }), // D7 складът, D11
      il(6, RI, "Враца", { difference_category: "excess", warehouse_response: "return", store_response: "no_stock", store_response_at: "2026-12-14T08:00:00Z", store_response_comment: "нула", warehouse_comment: "стар" }), // D10, D9 send_back
      il(7, RI, "Враца", { difference_category: "undelivered" }),                                                     // D9, D11
      il(8, RI, "Враца", { difference_category: "damaged" }),                                                         // насочен — без бутони
      il(9, RI, "Враца", { difference_category: "undelivered", warehouse_response: "return", to_co_at: "2026-12-15T08:00:00Z" }), // предаден на ЦО
      il(10, RG, "Габрово", { difference_category: "undelivered", warehouse_response: "sent" }),                       // чужд обект
      il(11, RT, "Враца", { difference_category: "undelivered" }),                                                     // друг склад
      il(12, RT, "Враца", { difference_category: "undelivered", warehouse_response: "sent" }),                         // единственият ред на RT
      il(20, RS, "Враца", { type: "writein", status: "pending" }),
      il(21, RS, "Враца", { type: "missing", status: "pending" }),
      il(22, RS, "Враца", { type: "return", status: "pending" }),
      il(23, RS, "Враца", { type: "not_invoiced", status: "pending" }),
      il(24, RS, "Враца", { type: "writein", status: "taken" }),
      il(25, RS, "Враца", { type: null, status: "new" }),
      il(30, RD, "Враца", { created_by: "Управител Враца", attachments: [{ type: "image", url: B + "stock-differences/x.jpg", filename: "x" }] }),
      il(31, RD, "Враца", { created_by: "Склад Враца" }),
      il(32, RD1, "Враца", { created_by: "Управител Враца" }),
      il(33, ROLD, "Враца", { created_by: "Управител Враца" }),
      il(34, RCO, "Враца", { created_by: "Миглена Павлова" }),
    ];
    this.returns = [{ id: "sr1", diff_line_id: L(22) }];
  }
  clone<T>(x: T): T { return JSON.parse(JSON.stringify(x)); }
  line(n: number) { return this.lines.find((l) => l.id === L(n)) as Row; }
  report(rid: string) { return this.reports.find((r) => r.id === rid) as Row; }
  async getUser(uid: string) { return this.users.find((u) => u.id === uid) || null; }
  async storeUsers(store: string) { return this.users.filter((u) => u.store_name === store).map((u) => ({ display_name: u.display_name, email: u.email, store_name: u.store_name })); }
  async getReport(rid: string) { const r = this.reports.find((x) => x.id === rid); return r ? this.clone(r) : null; }
  async getLine(lid: string) { const r = this.lines.find((x) => x.id === lid); return r ? this.clone(r) : null; }
  async linesOfReport(rid: string) { return this.clone(this.lines.filter((l) => l.report_id === rid)); }
  async swapsForLines(ids: string[]) { return this.clone(this.swaps.filter((s) => ids.indexOf(String(s.from_line_id)) >= 0 || ids.indexOf(String(s.to_line_id)) >= 0)); }
  async notesForReport(rid: string) { return this.notes.filter((n) => n.report_id === rid); }
  async returnLinked(lid: string) { return this.returns.some((r) => r.diff_line_id === lid); }
  async submitReport(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async insertLine(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async updateLine(lid: string, patch: Row) { this.calls.push("updateLine"); const r = this.lines.find((x) => x.id === lid); if (!r) return null; Object.assign(r, this.clone(patch)); return this.clone(r); }
  async updateReport(rid: string, patch: Row) { this.calls.push("updateReport"); const r = this.reports.find((x) => x.id === rid); if (!r) return null; Object.assign(r, this.clone(patch)); return this.clone(r); }
  async audit(e: AuditEntry) { this.audits.push(e); }
  async setting(): Promise<null> { throw new Error("МО1а: виж handler-mo1a.test.ts"); }
  async storeNameList(): Promise<string[]> { throw new Error("МО1а: виж handler-mo1a.test.ts"); }
  async getCargo(): Promise<null> { throw new Error("МО1а: виж handler-mo1a.test.ts"); }
  async getTransfer(): Promise<null> { throw new Error("МО1а: виж handler-mo1a.test.ts"); }
  async updateLineIfNull(): Promise<null> { throw new Error("МО1а: виж handler-mo1a.test.ts"); }
  async routeCloseLine(): Promise<null> { throw new Error("Р3а: виж handler-r3a.test.ts"); }
  async resolveLine(): Promise<null> { throw new Error("Р3а: виж handler-r3a.test.ts"); }
  async insertReturn(): Promise<WriteFail> { throw new Error("Р3а: виж handler-r3a.test.ts"); }
  async updateReportIf(): Promise<null> { throw new Error("Р3а: виж handler-r3a.test.ts"); }
  async moveReport(): Promise<null> { throw new Error("Р3б: виж handler-r3b.test.ts"); }
  async deleteLineOffice(): Promise<null> { throw new Error("Р3б: виж handler-r3b.test.ts"); }
  async deleteReportAdmin(): Promise<null> { throw new Error("Р3б: виж handler-r3b.test.ts"); }
  async getSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async updateSwapIf(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async linkSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async unlinkSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async closeSwap(): Promise<null> { throw new Error("Р4: виж handler-r4.test.ts"); }
  async closeBsLine(): Promise<null> { throw new Error("МО1а: виж handler-mo1a.test.ts"); }
  // rpc razliki_line_receive — снимка преди и връщане при провал на втория запис.
  async receiveLine(lid: string, patch: Row) {
    this.calls.push("receiveLine");
    const snapL = this.clone(this.lines), snapR = this.clone(this.reports);
    const l = this.lines.find((x) => x.id === lid);
    if (!l || l.status === "received") return null;
    Object.assign(l, this.clone(patch), { status: "received" });
    let rep: Row | null = null;
    if (l.report_id && this.lines.filter((x) => x.report_id === l.report_id).every((x) => x.status === "received")) {
      if (this.failReceiveReport) { this.lines = snapL; this.reports = snapR; return "check" as WriteFail; }
      const r = this.reports.find((x) => x.id === l.report_id) as Row;
      r.reviewed = true;
      if (r.direction !== "interstore" && r.direction !== "wrong_receipt" && !r.email_sent_at) r.email_pending = true;
      rep = this.clone(r);
    }
    return { line: this.clone(l), report: rep };
  }
  // rpc razliki_line_delete_own (Р3б2): редът + затварянето по посоката (razliki_report_close_if_done).
  closeOnDelete = true;
  async deleteLineOwn(lid: string) {
    this.calls.push("deleteLineOwn");
    const l = this.lines.find((x) => x.id === lid);
    if (!l) return null;
    this.lines = this.lines.filter((x) => x.id !== lid);
    let rep: Row | null = null;
    const rest = this.lines.filter((x) => x.report_id === l.report_id);
    const r = this.reports.find((x) => x.id === l.report_id);
    if (this.closeOnDelete && r && rest.length && ((r.direction === "interstore" || r.direction === "between_stores") ? rest.every((x) => x.status === "received") : rest.every((x) => !!x.type)) && r.reviewed !== true) {
      r.reviewed = true;
      if (r.direction !== "interstore" && r.direction !== "wrong_receipt" && r.direction !== "between_stores" && !r.email_sent_at) r.email_pending = true;
      rep = JSON.parse(JSON.stringify(r));
    }
    return { line: JSON.parse(JSON.stringify(l)), report: rep };
  }
  // rpc razliki_report_delete — редовете и бланката, или нищо.
  async deleteReport(rid: string) {
    this.calls.push("deleteReport");
    const r = this.reports.find((x) => x.id === rid);
    if (!r) return null;
    if (this.failDeleteReport) return this.failDeleteReport;
    const ls = this.lines.filter((x) => x.report_id === rid);
    this.lines = this.lines.filter((x) => x.report_id !== rid);
    this.reports = this.reports.filter((x) => x.id !== rid);
    return { report: this.clone(r), lines: this.clone(ls) };
  }
}

async function call(repo: MemRepo, user: User, body: Row) {
  const session = await signSession({ uid: user.id, role: user.role, email: user.email }, Math.floor(NOW / 1000) - 60);
  const req = new Request("http://x/razliki-api", { method: "POST", body: JSON.stringify(Object.assign({ session }, body)) });
  const res = await handleRazliki(req, () => repo, NOW);
  return { status: res.status, body: await res.json() as Row };
}
const st = async (repo: MemRepo, u: User, b: Row) => (await call(repo, u, b)).status;

Deno.test("часът на обекта: днес, обяд, дд.мм — по София (зимно и лятно)", () => {
  eq(sofiaToday(NOW), "2026-12-16", "днес");
  eq(sofiaToday(Date.parse("2026-12-16T22:30:00Z")), "2026-12-17", "след полунощ в София");
  eq(sofiaNoonIso("2026-12-15"), "2026-12-15T10:00:00.000Z", "обяд зимно");
  eq(sofiaNoonIso("2026-07-15"), "2026-07-15T09:00:00.000Z", "обяд лятно");
  eq(sofiaNoonIso("2026-02-31"), "", "невалиден ден");
  eq(sofiaDayMonth("2026-12-15T23:30:00Z"), "16.12", "дд.мм по София");
  eq(sofiaDayMonth(null), "", "празно");
});

Deno.test("D4 обектът: своя ред — да (кой/кога от сървъра); склад, чужд обект, офис без обекта — 403", async () => {
  const repo = new MemRepo();
  for (const u of [U.wh, U.gab, U.admin, U.acc, U.cov]) {
    const r = await call(repo, u, { action: "line_store_response", id: L(1), value: "sap_done" });
    eq([r.status, r.body.message], [403, NO_RIGHTS], "отказ за " + u.display_name);
  }
  eq(repo.line(1).store_response, null, "нищо не е записано");
  const ok = await call(repo, U.mgr, { action: "line_store_response", id: L(1), value: "no_stock", comment: "  няма  " });
  eq(ok.status, 200, "своя");
  const l = repo.line(1);
  eq([l.store_response, l.store_response_by, l.store_response_at, l.store_response_comment, l.zstr_number],
    ["no_stock", "Управител Враца", new Date(NOW).toISOString(), "няма", null], "записът");
  eq(repo.audits.map((a) => [a.event, a.details.field, a.details.from, a.details.to]), [["diff_line_response", "store_response", null, "no_stock"]], "одит");
  eq(await st(repo, U.reg, { action: "line_store_response", id: L(1), value: "sap_done" }), 200, "регионален с обекта в обхвата — страната на обекта");
});
Deno.test("D4: излишък без № ZSTR — 400; с № — записан; насочен / предаден на ЦО / непозната стойност — отказ", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.mgr, { action: "line_store_response", id: L(2), value: "sap_done", zstr: "  " });
  eq([r.status, r.body.message], [400, "Впиши номера на заявката"], "без номер");
  eq(await st(repo, U.mgr, { action: "line_store_response", id: L(2), value: "sap_done", zstr: " 4500123 " }), 200, "с номер");
  eq(repo.line(2).zstr_number, "4500123", "номерът — trim");
  eq((await call(repo, U.mgr, { action: "line_store_response", id: L(9), value: "sap_done" })).body.message, LINE_STATE_MSG, "предаден на ЦО → 409");
  eq(await st(repo, U.mgr, { action: "line_store_response", id: L(9), value: "sap_done" }), 409, "предаден на ЦО");
  eq(await st(repo, U.mgr, { action: "line_store_response", id: L(4), value: "sap_done" }), 409, "warehouse_response sent — бутон няма");
  eq(await st(repo, U.mgr, { action: "line_store_response", id: L(1), value: "accepted" }), 400, "стойност извън бутоните");
  eq(await st(repo, U.mgr, { action: "line_store_response", id: L(1), value: "sap_done", status: "received" }), 400, "ключ извън списъка");
});

Deno.test("D5 обектът: № задължителен; без send_back — 409; складът — 403", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.wh, { action: "line_sent_back", id: L(3), number: "1" }), 403, "склад");
  eq(await st(repo, U.mgr, { action: "line_sent_back", id: L(3), number: " " }), 400, "без номер");
  eq(await st(repo, U.mgr, { action: "line_sent_back", id: L(1), number: "1" }), 409, "ред без send_back");
  eq(await st(repo, U.mgr, { action: "line_sent_back", id: L(3), number: " 49001 ", comment: "" }), 200, "своя");
  const l = repo.line(3);
  eq([l.store_response, l.return_order_number, l.store_response_comment, l.zstr_number], ["sent_back", "49001", null, null], "записът");
});

Deno.test("D6 обектът: дата — бъдеща / преди документа / невалидна → 400; запис — коментар и обяд по София", async () => {
  const repo = new MemRepo();
  const bad = async (d: string, msg: string) => {
    const r = await call(repo, U.mgr, { action: "line_late_receive", id: L(1), date: d });
    eq([r.status, r.body.message], [400, msg], d);
  };
  await bad("2026-12-17", "Датата на получаване не може да е в бъдещето");
  await bad("2026-12-09", "Датата не може да е преди документа (10.12.2026)");
  await bad("16.12.2026", "Изберете дата на получаване");
  eq(await st(repo, U.wh, { action: "line_late_receive", id: L(1), date: "2026-12-15" }), 403, "склад");
  eq(await st(repo, U.mgr, { action: "line_late_receive", id: L(2), date: "2026-12-15" }), 409, "излишък — бутон няма");
  eq(repo.line(1).status, "new", "нищо до тук");
  const ok = await call(repo, U.mgr, { action: "line_late_receive", id: L(1), date: "2026-12-15", doc: " 77 ", note: " бел " });
  eq(ok.status, 200, "запис");
  const l = repo.line(1);
  eq([l.status, l.store_response, l.store_response_comment, l.completed_at, l.completed_by],
    ["received", "accepted", "Получено междувременно на 15.12.2026 · док. 77 · бел", "2026-12-15T10:00:00.000Z", "Управител Враца"], "редът");
  eq(ok.body.report_closed, false, "бланката не е затворена — има още редове");
  eq(repo.calls.filter((c) => c === "receiveLine").length, 1, "един rpc");
  eq(repo.calls.indexOf("updateLine") < 0 && repo.calls.indexOf("updateReport") < 0, true, "без отделни записи (транзакцията е в rpc)");
  eq(repo.audits.map((a) => [a.event, a.details.from, a.details.to]), [["diff_line_status", "new", "received"]], "одит");
  eq(await st(repo, U.mgr, { action: "line_late_receive", id: L(1), date: "2026-12-15" }), 409, "вторият път — вече получен");
});

Deno.test("D7: обектът — ПРИЕТО при sent; складът — Прието обратно при sap_done; разменени страни → 403", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.wh, { action: "line_confirm", id: L(4), as: "store" }), 403, "склад като обект");
  eq(await st(repo, U.mgr, { action: "line_confirm", id: L(5), as: "warehouse" }), 403, "обект като склад");
  eq(await st(repo, U.wh2, { action: "line_confirm", id: L(5), as: "warehouse" }), 403, "чужд склад");
  eq(await st(repo, U.mgr, { action: "line_confirm", id: L(4), as: "store_sap" }), 409, "store_sap при sent — бутон няма");
  eq(await st(repo, U.mgr, { action: "line_confirm", id: L(1), as: "warehouse" }), 403, "return без sap_done, обектът");
  eq(await st(repo, U.wh, { action: "line_confirm", id: L(1), as: "warehouse" }), 409, "return без sap_done, складът");
  eq(await st(repo, U.mgr, { action: "line_confirm", id: L(4), as: "bogus" }), 400, "непозната страна");
  const a = await call(repo, U.mgr, { action: "line_confirm", id: L(4), as: "store" });
  eq(a.status, 200, "обектът");
  eq([repo.line(4).status, repo.line(4).store_response, repo.line(4).completed_by], ["received", "accepted", "Управител Враца"], "редът");
  const b = await call(repo, U.wh, { action: "line_confirm", id: L(5), as: "warehouse" });
  eq(b.status, 200, "складът");
  eq([repo.line(5).status, repo.line(5).store_response, repo.line(5).completed_by], ["received", "sap_done", "Склад Добрич"], "store_response не се пипа");
});
Deno.test("D7 последният ред затваря бланката в СЪЩАТА транзакция; паднал втори запис не оставя първия", async () => {
  const repo = new MemRepo();
  const nl = await call(repo, U.mgr, { action: "line_confirm", id: L(12), as: "store" });
  eq([nl.status, nl.body.report_closed, repo.report(RT).reviewed], [200, false, false], "RT има и ред 11 → не е последен, бланката остава");
  repo.line(12).status = "new"; repo.line(12).store_response = null;
  repo.line(11).status = "received";
  repo.audits = [];
  repo.failReceiveReport = true;
  const r = await call(repo, U.mgr, { action: "line_confirm", id: L(12), as: "store" });
  eq(r.status, 400, "базата отказа втория запис");
  eq([repo.line(12).status, repo.line(12).store_response, repo.report(RT).reviewed], ["new", null, false], "нито редът, нито бланката");
  eq(repo.audits.length, 0, "без одит");
  repo.failReceiveReport = false;
  const last = await call(repo, U.mgr, { action: "line_confirm", id: L(12), as: "store" });
  eq([last.status, last.body.report_closed, repo.report(RT).reviewed, repo.report(RT).email_pending], [200, true, true, undefined], "последният: бланката — само reviewed (междускладова)");
});

Deno.test("D8: обектът за своя; офисът; липса / not_invoiced / приключен / без тип / „За връщане“ / чужд — отказ", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.gab, { action: "line_mark_taken", id: L(20) }), 403, "чужд обект");
  eq(await st(repo, U.acc, { action: "line_mark_taken", id: L(20) }), 403, "офис извън обхвата");
  eq(await st(repo, U.wh, { action: "line_mark_taken", id: L(20) }), 403, "склад");
  eq(await st(repo, U.mgr, { action: "line_mark_taken", id: L(21) }), 409, "липса — само Контролинга");
  eq(await st(repo, U.mgr, { action: "line_mark_taken", id: L(22) }), 409, "връщане със запис в „За връщане“ — отмята се там");
  eq(await st(repo, U.mgr, { action: "line_mark_taken", id: L(23) }), 409, "не са фактурирани");
  eq(await st(repo, U.mgr, { action: "line_mark_taken", id: L(24) }), 409, "вече взет");
  eq(await st(repo, U.mgr, { action: "line_mark_taken", id: L(25) }), 409, "без тип — няма го в „Решени редове“");
  eq(await st(repo, U.mgr, { action: "line_mark_taken", id: L(20) }), 200, "обектът, своя");
  eq([repo.line(20).status, repo.line(20).completed_by], ["taken", "Управител Враца"], "записът");
  eq(await st(repo, U.admin, { action: "line_mark_taken", id: L(21) }), 200, "офисът — и липса");
  eq(await st(repo, U.admin, { action: "line_mark_taken", id: L(22) }), 200, "офисът — връщане (бутонът си е негов)");
  eq(repo.audits.map((a) => [a.event, a.details.to]), [["diff_line_status", "taken"], ["diff_line_status", "taken"], ["diff_line_status", "taken"]], "одит");
});

Deno.test("D9 складът: само своите бутони; чужд склад / обект — 403; насочен / Ход: ЦО — 409", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.mgr, { action: "line_wh_response", id: L(7), value: "sent" }), 403, "обект");
  eq(await st(repo, U.wh2, { action: "line_wh_response", id: L(7), value: "sent" }), 403, "чужд склад");
  eq(await st(repo, U.wh, { action: "line_wh_response", id: L(7), value: "sent_sap" }), 409, "липса: sent_sap не е бутон");
  eq(await st(repo, U.wh, { action: "line_wh_response", id: L(8), value: "sent" }), 409, "насочен ред");
  eq(await st(repo, U.wh, { action: "line_wh_response", id: L(9), value: "sent" }), 409, "предаден на ЦО");
  eq(await st(repo, U.wh, { action: "line_wh_response", id: L(6), value: "sent_sap" }), 409, "Ход: ЦО (return + no_stock)");
  eq(await st(repo, U.wh, { action: "line_wh_response", id: L(7), value: "foo" }), 400, "непозната стойност");
  eq(await st(repo, U.wh, { action: "line_wh_response", id: L(7), value: "will_send", comment: " до вторник " }), 200, "своя");
  eq([repo.line(7).warehouse_response, repo.line(7).warehouse_comment], ["will_send", " до вторник "], "коментарът — суров, както досега");
  // Смяна при несъвместим отговор на обекта нулира отговора му (sdStoreResponseCompatible).
  eq(await st(repo, U.wh, { action: "line_wh_response", id: L(5), value: "sent_sap" }), 200, "излишък, sap_done → sent_sap");
  eq([repo.line(5).store_response, repo.line(5).zstr_number], [null, null], "нулиран");
  eq(repo.audits.map((a) => [a.event, a.details.field, a.details.to]), [["diff_line_response", "warehouse_response", "will_send"], ["diff_line_response", "warehouse_response", "sent_sap"]], "одит");
});
Deno.test("D9 „↩️ Върнете към склада“ от „Няма наличност“ — историята в коментара (дд.мм по София)", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.wh, { action: "line_wh_response", id: L(6), value: "send_back", comment: " моля " }), 200, "send_back от no_stock");
  const l = repo.line(6);
  eq(l.warehouse_comment, "стар\n↩️ Върнете към склада по документ 16.12 (Склад Добрич) — обектът беше отговорил „Няма наличност“ 14.12: нула · моля", "историята");
  eq([l.store_response, l.store_response_comment], [null, null], "отговорът на обекта е нулиран");
});

Deno.test("D10 складът: само return + no_stock на своята бланка; запис — историята, отговорът на обекта нулиран", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.mgr, { action: "line_stock_fixed", id: L(6) }), 403, "обект");
  eq(await st(repo, U.wh2, { action: "line_stock_fixed", id: L(6) }), 403, "чужд склад");
  eq(await st(repo, U.wh, { action: "line_stock_fixed", id: L(5) }), 409, "sap_done — бутон няма");
  repo.line(9).store_response = "no_stock";
  eq(await st(repo, U.wh, { action: "line_stock_fixed", id: L(9) }), 409, "предаден на ЦО (затягане: бутонът стои след изхода за ЦО)");
  eq(await st(repo, U.wh, { action: "line_stock_fixed", id: L(6), comment: " ок " }), 200, "своя");
  const l = repo.line(6);
  eq([l.store_response, l.store_response_by, l.store_response_at, l.store_response_comment, l.zstr_number], [null, null, null, null, null], "нулирано");
  eq(l.warehouse_comment, "стар\n✅ Наличността е оправена 16.12 (Склад Добрич) — обектът беше отговорил „Няма наличност“ 14.12: нула · ок", "историята");
});

Deno.test("D11 складът: коментар задължителен; ходът трябва да е негов; вече предаден — 409", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.mgr, { action: "line_to_co", id: L(7), comment: "x" }), 403, "обект");
  eq(await st(repo, U.wh2, { action: "line_to_co", id: L(7), comment: "x" }), 403, "чужд склад");
  eq(await st(repo, U.wh, { action: "line_to_co", id: L(1), comment: "x" }), 409, "ходът е на обекта");
  eq(await st(repo, U.wh, { action: "line_to_co", id: L(9), comment: "x" }), 409, "вече предаден");
  eq(await st(repo, U.wh, { action: "line_to_co", id: L(7), comment: "  " }), 400, "без коментар");
  eq(await st(repo, U.wh, { action: "line_to_co", id: L(7), comment: " защото " }), 200, "своя");
  eq([repo.line(7).to_co_at, repo.line(7).to_co_by, repo.line(7).to_co_comment], [new Date(NOW).toISOString(), "Склад Добрич", "защото"], "записът");
  eq([repo.line(7).warehouse_response, repo.line(7).store_response], [null, null], "отговорите не се пипат");
});

Deno.test("D23: обектът трие свой нов ред; последен — 409; чужд подател / чужд обект — 403; пипнат — 409", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.gab, { action: "line_delete_own", id: L(30) }), 403, "чужд обект");
  eq(await st(repo, U.admin, { action: "line_delete_own", id: L(30) }), 403, "офис");
  eq((await call(repo, U.mgr, { action: "line_delete_own", id: L(34) })).body.message, NO_RIGHTS, "ред от ЦО");
  const last = await call(repo, U.mgr, { action: "line_delete_own", id: L(32) });
  eq([last.status, last.body.message], [409, LAST_LINE_MSG], "последният ред");
  repo.line(30).warehouse_comment = "видях";
  eq((await call(repo, U.mgr, { action: "line_delete_own", id: L(30) })).body.message, LINE_DEL_MSG, "складът е писал");
  repo.line(30).warehouse_comment = null;
  eq(await st(repo, U.skl, { action: "line_delete_own", id: L(30) }), 200, "друг потребител на обекта, ред от обекта");
  eq(repo.lines.some((l) => l.id === L(30)), false, "изтрит");
  eq(repo.audits.map((a) => [a.event, a.details.line_id]), [["diff_line_delete", L(30)]], "одит");
  eq(await st(repo, U.mgr, { action: "line_delete_own", id: L(30) }), 404, "вече го няма");
});

Deno.test("D24 обектът: прясна своя — редове + бланка + адресите на файловете; 72 ч / действал / чужд → отказ", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.gab, { action: "report_delete_own", id: RD }), 403, "чужд обект");
  eq(await st(repo, U.admin, { action: "report_delete_own", id: RD }), 403, "admin — неговият бутон е друг (Р3)");
  eq(await st(repo, U.wh, { action: "report_delete_own", id: RD }), 403, "склад");
  eq(await st(repo, U.mgr, { action: "report_delete_own", id: RCO }), 403, "подадена от ЦО");
  eq((await call(repo, U.mgr, { action: "report_delete_own", id: ROLD })).body.message, REPORT_DEL_MSG, "над 72 ч");
  repo.line(31).warehouse_response = "sent";
  eq(await st(repo, U.mgr, { action: "report_delete_own", id: RD }), 409, "складът е отговорил");
  repo.line(31).warehouse_response = null;
  repo.notes.push({ id: "n1", report_id: RD });
  eq(await st(repo, U.mgr, { action: "report_delete_own", id: RD }), 409, "съобщение от счетоводството");
  repo.notes = [];
  repo.swaps.push({ id: "s1", from_line_id: L(31), to_line_id: L(1), status: "linked" });
  eq(await st(repo, U.mgr, { action: "report_delete_own", id: RD }), 409, "размяна");
  repo.swaps = [];
  eq(repo.calls.indexOf("deleteReport"), -1, "до тук нищо не е стигнало до базата");
  const ok = await call(repo, U.skl, { action: "report_delete_own", id: RD });
  eq(ok.status, 200, "своя, прясна");
  eq([ok.body.lines, ok.body.files], [2, [B + "differences/1_a.jpg", B + "stock-differences/x.jpg"]], "отговорът");
  eq([repo.reports.some((r) => r.id === RD), repo.lines.some((l) => l.report_id === RD)], [false, false], "изтрити");
  eq(repo.audits.map((a) => [a.event, a.details.lines, a.details.files]), [["diff_report_delete", 2, 2]], "одит");
});
Deno.test("D24: паднал запис в rpc → нито ред, нито бланка, без файлове в отговора", async () => {
  const repo = new MemRepo();
  repo.failDeleteReport = "fk";
  const r = await call(repo, U.mgr, { action: "report_delete_own", id: RD });
  eq(r.status, 409, "базата отказа");
  assert(!("files" in r.body), "без адреси на файлове");
  eq([repo.reports.some((x) => x.id === RD), repo.lines.filter((l) => l.report_id === RD).length], [true, 2], "всичко е на място");
  eq(repo.audits.length, 0, "без одит");
});

// ── Р3б2 (сесия razliki-r3b, 18.12.2026; находка Троян e78b28fd…) — D23 затваря бланката ──
Deno.test("Р3б2 D23: изтрит последният отворен ред, останалите 'received' → бланката е затворена (interstore — без имейл)", async () => {
  const repo = new MemRepo();
  const RX = id("10000000", 9);
  repo.reports.push({ id: RX, direction: "interstore", store_name: "Враца", counterpart: WH, submitted_by: "Управител Враца", photos: [], reviewed: false, email_pending: false, created_at: H1, doc_date: "2026-12-15" });
  const base = { report_id: RX, store_name: "Враца", difference_category: "undelivered", type: null, warehouse_response: null, store_response: null, attachments: [] };
  repo.lines.push(Object.assign({ id: L(40), material_name: "A40", status: "received", created_by: "Управител Враца" }, base),
    Object.assign({ id: L(41), material_name: "A41", status: "received", created_by: "Управител Враца" }, base),
    Object.assign({ id: L(42), material_name: "A42", status: "new", created_by: "Управител Враца" }, base));
  const r = await call(repo, U.skl, { action: "line_delete_own", id: L(42) });
  eq([r.status, r.body.report_closed], [200, true], "отговорът");
  const rep = repo.reports.find((x) => x.id === RX) as Row;
  eq([rep.reviewed, rep.email_pending], [true, false], "бланката: прегледана, email_pending — без промяна (interstore)");
  eq(repo.audits[repo.audits.length - 1].details.report_closed, true, "одитът");
  eq(repo.calls.filter((c) => c === "deleteLineOwn").length, 1, "една rpc");
});

Deno.test("Р3б2 D23: остава отворен ред → бланката НЕ се затваря", async () => {
  const repo = new MemRepo();
  const RX = id("10000000", 9);
  repo.reports.push({ id: RX, direction: "interstore", store_name: "Враца", counterpart: WH, submitted_by: "Управител Враца", photos: [], reviewed: false, email_pending: false, created_at: H1, doc_date: "2026-12-15" });
  const base = { report_id: RX, store_name: "Враца", difference_category: "undelivered", type: null, warehouse_response: null, store_response: null, attachments: [], created_by: "Управител Враца" };
  repo.lines.push(Object.assign({ id: L(40), material_name: "A40", status: "received" }, base),
    Object.assign({ id: L(41), material_name: "A41", status: "new" }, base),
    Object.assign({ id: L(42), material_name: "A42", status: "new" }, base));
  const r = await call(repo, U.skl, { action: "line_delete_own", id: L(42) });
  eq([r.status, r.body.report_closed], [200, false], "отговорът");
  eq((repo.reports.find((x) => x.id === RX) as Row).reviewed, false, "бланката остава отворена");
});

Deno.test("Р3б2 D23: доставчик — изтрит последният нерешен ред, останалите с тип → затворена, email_pending по правилото", async () => {
  const repo = new MemRepo();
  repo.line(31).type = "writein"; repo.line(31).status = "pending";
  const r = await call(repo, U.mgr, { action: "line_delete_own", id: L(30) });
  eq([r.status, r.body.report_closed], [200, true], "отговорът");
  const rep = repo.reports.find((x) => x.id === RD) as Row;
  eq([rep.reviewed, rep.email_pending], [true, true], "прегледана, чака имейл (доставчик, без пратен имейл)");
});

Deno.test("Р3б2 D23: доставчик — остава нерешен ред → НЕ се затваря", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.mgr, { action: "line_delete_own", id: L(30) });
  eq([r.status, r.body.report_closed], [200, false], "L(31) е без тип");
  eq((repo.reports.find((x) => x.id === RD) as Row).reviewed, false, "отворена");
});

Deno.test("Р3б2 D23: доставчик — „received“ без тип НЕ затваря (правилото е по посоката)", async () => {
  const repo = new MemRepo();
  repo.line(31).status = "received";
  const r = await call(repo, U.mgr, { action: "line_delete_own", id: L(30) });
  eq([r.status, r.body.report_closed], [200, false], "доставчик се затваря по типа, не по статуса");
});
