// supabase/functions/razliki-api/handler-r4.test.ts
// deno test supabase/functions/razliki-api/handler-r4.test.ts --allow-env
// Етап Р4 (сесия razliki-r4, 18.12.2026): размените D25–D29 през razliki-api —
// swap_link / swap_unlink / swap_sent / swap_receive / swap_close. База в
// паметта (MemRepo) — без мрежа. linkSwap / unlinkSwap / closeSwap са „всичко
// или нищо“ като rpc razliki_swap_link / _unlink / _close (razliki-r4-schema.sql):
// проверяват под „заключване“ същото (склад, статус, сбора на размените,
// полетата на редовете) и failInside симулира паднал запис ВЪТРЕ в rpc-то (след
// като част от записите вече са направени) — базата трябва да е точно каквато
// беше. beforeRpc симулира чужд запис между четенето в handler.ts и rpc-то.
//
// Мутационна проверка — в хедъра на tests/razliki-r4.test.js (общ списък).
import {
  handleRazliki, NO_RIGHTS, LINE_STATE_MSG, SWAP_STATE_MSG, SWAP_GONE_MSG, SWAP_CLOSE_EXPECT,
  type AuditEntry, type Repo, type Row, type User, type WriteFail,
} from "./handler.ts";
import { RZ_SWAP_CODE_MSG, RZ_SWAP_DIR_MSG, RZ_SWAP_SAME_MSG, RZ_SWAP_PAIR_MSG, RZ_SWAP_QTY_MSG, RZ_SWAP_MODE_MSG, RZ_SWAP_SAP_MSG } from "./rules.js";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "z".repeat(48));

function assert(c: unknown, msg: string): asserts c { if (!c) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const NOW = Date.parse("2026-12-18T10:00:00Z");
const NOW_ISO = new Date(NOW).toISOString();
const WH = "Логистичен склад Търговище";
const WD = "Логистичен склад Добрич";
const id = (p: string, n: number) => p + "-0000-4000-8000-" + String(n).padStart(12, "0");
const R = (n: number) => id("60000000", n);
const L = (n: number) => id("dddddddd", n);
const S = (n: number) => id("eeeeeeee", n);

const U: Record<string, User> = {
  wh: { id: "u-wh", email: "w@x", display_name: "Склад Търговище", role: "sklad", store_name: WH, assigned_stores: null, active: true },
  whLog: { id: "u-whl", email: "wl@x", display_name: "Логистика 2", role: "logistics", store_name: WH, assigned_stores: null, active: true },
  wd: { id: "u-wd", email: "d@x", display_name: "Склад Добрич", role: "sklad", store_name: WD, assigned_stores: null, active: true },
  admin: { id: "u-a", email: "a@x", display_name: "Админ", role: "admin", store_name: "Централен офис", assigned_stores: null, active: true },
  reg: { id: "u-reg", email: "r@x", display_name: "Регионален", role: "admin", store_name: "Централен офис", assigned_stores: ["Сливен"], active: true },
  sliven: { id: "u-sl", email: "sl@x", display_name: "Управител Сливен", role: "manager", store_name: "Сливен", assigned_stores: null, active: true },
  shumen: { id: "u-sh", email: "sh@x", display_name: "Управител Шумен", role: "manager", store_name: "Шумен", assigned_stores: null, active: true },
  info: { id: "u-i", email: "i@x", display_name: "Инфо Шумен", role: "info", store_name: "Шумен", assigned_stores: null, active: true },
};

class MemRepo implements Repo {
  users = Object.values(U);
  reports: Row[] = [];
  lines: Row[] = [];
  swaps: Row[] = [];
  audits: AuditEntry[] = [];
  calls: string[] = [];
  failInside: WriteFail | null = null;
  beforeRpc: ((r: MemRepo) => void) | null = null;
  seq = 0;
  constructor() {
    const rp = (rid: string, store: string, o: Row = {}) => Object.assign({ id: rid, direction: "interstore", store_name: store, counterpart: WH,
      document_number: "4600", reviewed: false, email_sent_at: null, email_pending: false }, o);
    this.reports = [
      rp(R(1), "Сливен"), rp(R(2), "Шумен"), rp(R(3), "Враца", { counterpart: WD }), rp(R(4), "Шумен", { direction: "supplier" }),
      rp(R(5), "Сливен"),   // само един ред (L(5)) — затваря се с размяната
      rp(R(6), "Шумен"),    // само един ред (L(6))
    ];
    const ln = (n: number, rid: string, store: string, o: Row) => Object.assign({ id: L(n), report_id: rid, store_name: store, material_code: "000123",
      material_name: "ЩУЦЕР", status: "new", type: null, quantity: 20, quantity_received: 0, difference_category: "undelivered",
      warehouse_response: null, warehouse_comment: null, store_response: null, store_response_by: null, store_response_at: null,
      store_response_comment: null, return_order_number: null, swap_id: null, completed_by: null, completed_at: null }, o);
    this.lines = [
      ln(1, R(1), "Сливен", { difference_category: "excess", quantity: 10, quantity_received: 50, material_code: "123" }),   // излишък 40
      ln(2, R(2), "Шумен", {}),                                                                                          // липса 20
      ln(3, R(3), "Враца", {}),                                                                                          // липса към Добрич
      ln(4, R(4), "Шумен", {}),                                                                                          // доставчикова
      ln(7, R(2), "Шумен", { material_code: "999" }),                                                                    // друг код
      ln(8, R(1), "Сливен", {}),                                                                                         // същият обект
      ln(5, R(5), "Сливен", { difference_category: "excess", quantity: 10, quantity_received: 30, warehouse_response: "return" }),  // излишък 20
      ln(6, R(6), "Шумен", { quantity: 20, quantity_received: 0, swap_id: S(6), warehouse_response: "sent" }),           // липса 20
    ];
    this.swaps = [];
  }
  clone<T>(x: T): T { return JSON.parse(JSON.stringify(x)); }
  snap() { return this.clone({ r: this.reports, l: this.lines, s: this.swaps }); }
  restore(x: { r: Row[]; l: Row[]; s: Row[] }) { this.reports = x.r; this.lines = x.l; this.swaps = x.s; }
  line(lid: string) { return this.lines.find((l) => l.id === lid) || null; }
  report(rid: unknown) { return this.reports.find((r) => r.id === rid) || null; }
  swap(sid: string) { return this.swaps.find((s) => s.id === sid) || null; }
  addSwap(o: Row) {
    const s = Object.assign({ id: S(++this.seq + 100), from_line_id: L(1), to_line_id: L(2), from_store: "Сливен", to_store: "Шумен", warehouse: WH,
      material_code: "123", material_name: "ЩУЦЕР", qty: 20, status: "linked", kind: "doc", transport_mode: null, sap_doc_num: null, note: null,
      created_by: "Склад Търговище", created_at: "2026-12-14T10:00:00Z", sent_by: null, sent_at: null, received_by: null, received_at: null,
      closed_by: null, closed_at: null }, o);
    this.swaps.push(s);
    return s;
  }
  async getUser(uid: string) { return this.users.find((u) => u.id === uid) || null; }
  async storeUsers(): Promise<Row[]> { return []; }
  async getReport(rid: string) { const r = this.report(rid); return r ? this.clone(r) : null; }
  async getLine(lid: string) { const r = this.line(lid); return r ? this.clone(r) : null; }
  async linesOfReport(rid: string) { return this.clone(this.lines.filter((l) => l.report_id === rid)); }
  async swapsForLines(ids: string[]) { return this.clone(this.swaps.filter((s) => ids.indexOf(String(s.from_line_id)) >= 0 || ids.indexOf(String(s.to_line_id)) >= 0)); }
  async notesForReport(): Promise<Row[]> { return []; }
  async returnLinked(): Promise<boolean> { return false; }
  async submitReport(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async insertLine(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async updateLine(): Promise<null> { throw new Error("Р4 не пише с updateLine"); }
  async updateReport(): Promise<null> { throw new Error("Р4 не пише с updateReport"); }
  async audit(e: AuditEntry) { this.audits.push(e); }
  async receiveLine(): Promise<null> { throw new Error("не се ползва"); }
  async deleteLineOwn(): Promise<null> { throw new Error("не се ползва"); }
  async deleteReport(): Promise<null> { throw new Error("не се ползва"); }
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
  async moveReport(): Promise<null> { throw new Error("не се ползва"); }
  async deleteLineOffice(): Promise<null> { throw new Error("не се ползва"); }
  async deleteReportAdmin(): Promise<null> { throw new Error("не се ползва"); }
  // ── Р4 ──
  async getSwap(sid: string) { const s = this.swap(sid); return s ? this.clone(s) : null; }
  async updateSwapIf(sid: string, patch: Row, cond: Row) {
    this.calls.push("updateSwapIf");
    const s = this.swap(sid);
    if (!s || Object.keys(cond).some((k) => s[k] !== cond[k])) return null;
    Object.assign(s, patch);
    return this.clone(s);
  }
  private sumOf(lid: unknown) {
    return Math.round(this.swaps.filter((w) => w.from_line_id === lid || w.to_line_id === lid).reduce((a, w) => a + Number(w.qty || 0), 0) * 1000) / 1000;
  }
  // rpc razliki_swap_link
  async linkSwap(row: Row, expect: Row) {
    this.calls.push("linkSwap");
    if (this.beforeRpc) this.beforeRpc(this);
    const s0 = this.snap();
    const lf = this.line(String(row.from_line_id)), lt = this.line(String(row.to_line_id));
    if (!lf || !lt) return null;
    if (lf.status === "received" || lt.status === "received") return { blocked: "state" };
    const rf = this.report(lf.report_id), rt = this.report(lt.report_id);
    if (!rf || !rt || [rf, rt].some((r) => r.direction !== "interstore" || r.counterpart !== row.warehouse)) return { blocked: "rights" };
    const r3 = (n: unknown) => Math.round(Number(n || 0) * 1000) / 1000;
    if (this.sumOf(lf.id) !== r3(expect.from_swapped) || this.sumOf(lt.id) !== r3(expect.to_swapped)) return { blocked: "changed" };
    if (expect.retry_id) {
      const s = this.swaps.find((w) => w.id === expect.retry_id && w.from_line_id === lf.id && w.to_line_id === lt.id && w.status !== "closed");
      if (!s || lt.swap_id === s.id) return { blocked: "changed" };
      lt.swap_id = s.id;
      return { swap: this.clone(s), line: this.clone(lt), retry: true };
    }
    if (this.swaps.some((w) => w.to_line_id === lt.id && w.status !== "closed")) return { blocked: "open" };
    const s = this.addSwap(Object.assign({}, row, { status: "linked", created_at: NOW_ISO }));
    if (this.failInside) { this.restore(s0); return this.failInside; }
    lt.swap_id = s.id;
    return { swap: this.clone(s), line: this.clone(lt), retry: false };
  }
  // rpc razliki_swap_unlink
  async unlinkSwap(sid: string, wh: string) {
    this.calls.push("unlinkSwap");
    if (this.beforeRpc) this.beforeRpc(this);
    const s0 = this.snap();
    const s = this.swap(sid);
    if (!s) return null;
    if (s.warehouse !== wh) return { blocked: "rights" };
    if (s.status !== "linked") return { blocked: "state" };
    let n = 0;
    this.lines.forEach((l) => { if (l.swap_id === sid) { l.swap_id = null; n++; } });
    if (this.failInside) { this.restore(s0); return this.failInside; }
    this.swaps = this.swaps.filter((w) => w.id !== sid);
    return { swap: this.clone(s), unmarked: n };
  }
  // rpc razliki_swap_close
  async closeSwap(sid: string, wh: string, plan: Row) {
    this.calls.push("closeSwap");
    if (this.beforeRpc) this.beforeRpc(this);
    const s0 = this.snap();
    const s = this.swap(sid);
    if (!s) return null;
    const pl = plan.lines as Record<string, Row>;
    if (Object.keys(pl).length !== 2 || !pl[String(s.from_line_id)] || !pl[String(s.to_line_id)]) return { blocked: "changed" };
    if (s.warehouse !== wh) return { blocked: "rights" };
    if (s.status !== "received") return { blocked: "state" };
    for (const lid of [s.from_line_id, s.to_line_id]) {
      const l = this.line(String(lid));
      if (!l) return { blocked: "changed" };
      const ex: Row = {};
      for (const k of SWAP_CLOSE_EXPECT) ex[k] = l[k] ?? null;
      if (JSON.stringify(ex) !== JSON.stringify(pl[String(lid)].expect)) return { blocked: "changed" };
      const sig = this.swaps.filter((w) => w.from_line_id === lid || w.to_line_id === lid)
        .map((w) => ({ id: String(w.id), status: w.status ?? null, qty: w.qty ?? null })).sort((a, c) => (a.id < c.id ? -1 : 1));
      if (JSON.stringify(sig) !== JSON.stringify(pl[String(lid)].swaps)) return { blocked: "changed" };
    }
    const sp = plan.swap as Row;
    Object.assign(s, { status: "closed", closed_by: sp.closed_by, closed_at: sp.closed_at });
    const out: Row[] = [];
    let first = true;
    for (const lid of [s.from_line_id, s.to_line_id]) {
      const p = pl[String(lid)].patch as Row | null;
      if (!p) continue;
      const l = this.line(String(lid)) as Row;
      Object.assign(l, p);
      out.push(this.clone(l));
      if (first && this.failInside) { this.restore(s0); return this.failInside; }
      first = false;
    }
    const reps: Row[] = [];
    for (const rid of [...new Set([this.line(String(s.from_line_id))!.report_id, this.line(String(s.to_line_id))!.report_id])]) {
      const rp = this.report(rid);
      const rest = this.lines.filter((l) => l.report_id === rid);
      if (rp && rp.reviewed !== true && rest.length && rest.every((l) => l.status === "received")) { rp.reviewed = true; reps.push(this.clone(rp)); }
    }
    return { swap: this.clone(s), lines: out, reports: reps };
  }
}

async function call(repo: MemRepo, user: User | null, body: Row) {
  const session = user ? await signSession({ uid: user.id, role: user.role, email: user.email }, Math.floor(NOW / 1000) - 60) : "x.y";
  const req = new Request("http://x/razliki-api", { method: "POST", body: JSON.stringify(Object.assign({ session }, body)) });
  const res = await handleRazliki(req, () => repo, NOW);
  return { status: res.status, body: await res.json() as Row };
}
const state = (repo: MemRepo) => JSON.stringify(repo.snap());
const link = (o: Row = {}) => Object.assign({ action: "swap_link", id: L(2), from: L(1), qty: 20, kind: "doc", note: "с буса" }, o);

// ── D25 swap_link ──
Deno.test("D25 успех: складът на двете бланки — размяната + swap_id в една rpc; кой / складът — от сървъра; audit", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.wh, link());
  eq(r.status, 200, "статус"); eq(r.body.retry, false, "retry");
  eq(repo.swaps.length, 1, "една размяна");
  const s = repo.swaps[0];
  eq([s.from_line_id, s.to_line_id, s.from_store, s.to_store, s.warehouse, s.qty, s.kind, s.note, s.created_by, s.status],
    [L(1), L(2), "Сливен", "Шумен", WH, 20, "doc", "с буса", "Склад Търговище", "linked"], "редът на размяната");
  eq(repo.line(L(2))!.swap_id, s.id, "swap_id на липсата");
  eq(repo.line(L(1))!.swap_id, null, "излишъкът не носи swap_id");
  eq(repo.calls, ["linkSwap"], "само rpc-то");
  eq(repo.audits.map((a) => a.event), ["diff_swap_link"], "audit");
  eq(repo.audits[0].details.qty, 20, "audit qty");
  // logistics роля в склада — също (правото е по склада, не по ролята).
  const repo2 = new MemRepo();
  eq((await call(repo2, U.whLog, link({ kind: "physical" }))).status, 200, "logistics в склада");
  eq(repo2.swaps[0].kind, "physical", "kind physical");
});

Deno.test("D25 право: друг склад / обект / офис — 403 без запис; без пропуск — 401", async () => {
  for (const u of [U.wd, U.sliven, U.shumen, U.admin, U.reg]) {
    const repo = new MemRepo();
    const before = state(repo);
    const r = await call(repo, u, link());
    eq(r.status, 403, "403 за " + u.email); eq(r.body.message, NO_RIGHTS, "текст");
    eq(state(repo), before, "нищо не е записано (" + u.email + ")");
    eq(repo.calls, [], "rpc не е викано (" + u.email + ")");
  }
  // Добрич върху своята бланка (Враца) + чужда (Сливен) — пак 403.
  const repo = new MemRepo();
  eq((await call(repo, U.wd, link({ id: L(3) }))).status, 403, "Добрич: двете бланки трябва да са негови");
  eq((await call(new MemRepo(), null, link())).status, 401, "без пропуск");
});

Deno.test("D25 двойката: друг код / същият обект / не излишък → липса / не междускладова — 400; количество — 400; без запис", async () => {
  const cases: [Row, number, string][] = [
    [{ id: L(7) }, 400, RZ_SWAP_CODE_MSG],
    [{ id: L(8) }, 400, RZ_SWAP_SAME_MSG],
    [{ id: L(1), from: L(2) }, 400, RZ_SWAP_PAIR_MSG],   // обратната посока: липсата като „from“
    [{ qty: 0 }, 400, RZ_SWAP_QTY_MSG],
    [{ qty: undefined }, 400, RZ_SWAP_QTY_MSG],
    [{ qty: 21 }, 400, "Количеството е над липсата (20)"],
    [{ kind: "truck" }, 400, "Невалиден вид размяна (kind)."],
    [{ qty: "20" }, 400, "Невалидно количество (qty)."],
    [{ extra: 1 }, 400, "Непозволено поле: extra."],
  ];
  for (const [o, st, msg] of cases) {
    const repo = new MemRepo();
    const before = state(repo);
    const r = await call(repo, U.wh, link(o));
    eq(r.status, st, "статус " + JSON.stringify(o)); eq(r.body.message, msg, "текст " + JSON.stringify(o));
    eq(state(repo), before, "без запис " + JSON.stringify(o));
  }
  // доставчикова бланка с counterpart = складът → 400 (посоката)
  const repo = new MemRepo();
  repo.report(R(4))!.counterpart = WH;
  const r = await call(repo, U.wh, link({ id: L(4) }));
  eq([r.status, r.body.message], [400, RZ_SWAP_DIR_MSG], "доставчикова");
  // излишъкът вече е разменен частично: 40 − 30 = 10 налично
  const repo2 = new MemRepo();
  repo2.addSwap({ to_line_id: L(99), qty: 30, status: "closed" });
  const r2 = await call(repo2, U.wh, link({ qty: 11 }));
  eq([r2.status, r2.body.message], [400, "Количеството е над наличното за размяна (10)"], "наличното");
});

Deno.test("D25 състояние: ред received / отворена размяна по липсата — 409; чужд запис между четенето и rpc-то — 409 без запис", async () => {
  const repo = new MemRepo();
  repo.line(L(2))!.status = "received";
  eq((await call(repo, U.wh, link())).status, 409, "received");
  const repo2 = new MemRepo();
  repo2.addSwap({ from_line_id: L(99), to_line_id: L(2) });
  repo2.line(L(2))!.swap_id = repo2.swaps[0].id;
  const r2 = await call(repo2, U.wh, link());
  eq([r2.status, r2.body.message], [409, LINE_STATE_MSG], "отворена размяна по липсата");
  // Състезание: друг склад-потребител свързва излишъка между четенето и rpc-то.
  const repo3 = new MemRepo();
  repo3.beforeRpc = (r) => { r.addSwap({ to_line_id: L(99), qty: 5 }); r.beforeRpc = null; };
  const r3 = await call(repo3, U.wh, link());
  eq([r3.status, r3.body.message], [409, LINE_STATE_MSG], "сборът се е сменил → 409");
  eq(repo3.swaps.length, 1, "само чуждата размяна — нашата не е записана");
});

Deno.test("D25 без половин запис: rpc пада след INSERT-а → нищо (нито размяната, нито swap_id)", async () => {
  const repo = new MemRepo();
  repo.failInside = "check";
  const before = state(repo);
  const r = await call(repo, U.wh, link());
  eq(r.status, 400, "провал");
  eq(state(repo), before, "базата е същата");
  eq(repo.audits.length, 0, "без audit");
});

Deno.test("D25 повторен опит (стара размяна без swap_id): само swap_id, без нов INSERT", async () => {
  const repo = new MemRepo();
  const s = repo.addSwap({});
  const r = await call(repo, U.wh, { action: "swap_link", id: L(2), from: L(1) });
  eq(r.status, 200, "статус"); eq(r.body.retry, true, "retry");
  eq(repo.swaps.length, 1, "без нова размяна");
  eq(repo.line(L(2))!.swap_id, s.id, "swap_id");
  // вече маркирана → няма какво да се прави → 409
  eq((await call(repo, U.wh, { action: "swap_link", id: L(2), from: L(1) })).status, 409, "вече маркирана");
});

// ── D26 swap_unlink ──
Deno.test("D26 успех: складът на размяната — swap_id = null и DELETE в една rpc; audit", async () => {
  const repo = new MemRepo();
  const s = repo.addSwap({});
  repo.line(L(2))!.swap_id = s.id;
  const r = await call(repo, U.wh, { action: "swap_unlink", id: s.id });
  eq(r.status, 200, "статус");
  eq(repo.swaps.length, 0, "размяната я няма");
  eq(repo.line(L(2))!.swap_id, null, "swap_id = null");
  eq(repo.audits.map((a) => a.event), ["diff_swap_unlink"], "audit");
  eq(repo.audits[0].details.unmarked, 1, "audit unmarked");
});

Deno.test("D26 право: друг склад (днес браузърът го пускаше) / обект — 403; не 'linked' — 409; няма — 404; провал вътре — нищо", async () => {
  for (const u of [U.wd, U.sliven, U.admin]) {
    const repo = new MemRepo();
    const s = repo.addSwap({});
    repo.line(L(2))!.swap_id = s.id;
    const before = state(repo);
    const r = await call(repo, u, { action: "swap_unlink", id: s.id });
    eq(r.status, 403, "403 за " + u.email);
    eq(state(repo), before, "без запис " + u.email);
    eq(repo.calls, [], "отказ в handler.ts, rpc не е викано (" + u.email + ")");
  }
  const repo = new MemRepo();
  const s = repo.addSwap({ status: "sent" });
  const r = await call(repo, U.wh, { action: "swap_unlink", id: s.id });
  eq([r.status, r.body.message], [409, SWAP_STATE_MSG], "sent → 409");
  eq(repo.calls, [], "sent → отказ в handler.ts, rpc не е викано");
  const r404 = await call(new MemRepo(), U.wh, { action: "swap_unlink", id: S(77) });
  eq([r404.status, r404.body.message], [404, SWAP_GONE_MSG], "404");
  const repo2 = new MemRepo();
  const s2 = repo2.addSwap({});
  repo2.line(L(2))!.swap_id = s2.id;
  repo2.failInside = "fk";
  const before2 = state(repo2);
  eq((await call(repo2, U.wh, { action: "swap_unlink", id: s2.id })).status, 409, "провал вътре → 409 (fk)");
  eq(state(repo2), before2, "swap_id не е нулиран, размяната е там");
  // Състезание: обектът изпраща между четенето и rpc-то → 409 без запис.
  const repo3 = new MemRepo();
  const s3 = repo3.addSwap({});
  repo3.beforeRpc = (rr) => { rr.swap(String(s3.id))!.status = "sent"; };
  eq((await call(repo3, U.wh, { action: "swap_unlink", id: s3.id })).status, 409, "rpc вижда sent → 409");
  eq(repo3.swaps.length, 1, "размяната остава");
});

// ── D27 swap_sent ──
Deno.test("D27 документална: обектът-изпращач; sap задължителен; sent_at = сега, без transport_mode; audit", async () => {
  const repo = new MemRepo();
  const s = repo.addSwap({ note: "от склада" });
  const r0 = await call(repo, U.sliven, { action: "swap_sent", id: s.id, sap: "  " });
  eq([r0.status, r0.body.message], [400, RZ_SWAP_SAP_MSG], "без SAP");
  const r = await call(repo, U.sliven, { action: "swap_sent", id: s.id, sap: " 4900333 ", note: "пуснато" });
  eq(r.status, 200, "статус");
  const x = repo.swap(String(s.id))!;
  eq([x.status, x.sap_doc_num, x.sent_by, x.sent_at, x.transport_mode, x.note], ["sent", "4900333", "Управител Сливен", NOW_ISO, null, "от склада · пуснато"], "тялото");
  eq(repo.audits.map((a) => a.event), ["diff_swap_sent"], "audit");
  eq(repo.audits[0].store_name, "Сливен", "audit — обектът-изпращач");
});

Deno.test("D27 физическа: превоз задължителен; sent_at = обяд по София на избраната дата; невалиден превоз — 400", async () => {
  const repo = new MemRepo();
  const s = repo.addSwap({ kind: "physical" });
  eq((await call(repo, U.sliven, { action: "swap_sent", id: s.id, sap: "1" })).body.message, RZ_SWAP_MODE_MSG, "без превоз");
  eq((await call(repo, U.sliven, { action: "swap_sent", id: s.id, sap: "1", mode: "plane" })).status, 400, "невалиден превоз");
  const r = await call(repo, U.sliven, { action: "swap_sent", id: s.id, sap: "4900", mode: "van", date: "2026-12-17" });
  eq(r.status, 200, "статус");
  const x = repo.swap(String(s.id))!;
  eq([x.transport_mode, x.sent_at], ["van", "2026-12-17T10:00:00.000Z"], "превоз и обяд по София (UTC+2)");
  // без дата → днес по София; невалидна дата → сега
  const repo2 = new MemRepo();
  const s2 = repo2.addSwap({ kind: "physical" });
  await call(repo2, U.sliven, { action: "swap_sent", id: s2.id, sap: "1", mode: "truck" });
  eq(repo2.swap(String(s2.id))!.sent_at, "2026-12-18T10:00:00.000Z", "без дата → днес обяд");
  const repo3 = new MemRepo();
  const s3 = repo3.addSwap({ kind: "physical" });
  await call(repo3, U.sliven, { action: "swap_sent", id: s3.id, sap: "1", mode: "truck", date: "2026-02-31" });
  eq(repo3.swap(String(s3.id))!.sent_at, NOW_ISO, "невалиден ден → сега");
});

Deno.test("D27 право и състояние: получателят / складът / офис без обхват — 403; регионален със Сливен — да; вече sent — 409", async () => {
  for (const u of [U.shumen, U.wh, U.admin, U.info]) {
    const repo = new MemRepo();
    const s = repo.addSwap({});
    const before = state(repo);
    eq((await call(repo, u, { action: "swap_sent", id: s.id, sap: "1" })).status, 403, "403 за " + u.email);
    eq(state(repo), before, "без запис " + u.email);
  }
  const repo = new MemRepo();
  const s = repo.addSwap({});
  eq((await call(repo, U.reg, { action: "swap_sent", id: s.id, sap: "1" })).status, 200, "регионален със Сливен");
  const r = await call(repo, U.sliven, { action: "swap_sent", id: s.id, sap: "2" });
  eq([r.status, r.body.message], [409, SWAP_STATE_MSG], "вече sent → 409");
  eq(repo.swap(String(s.id))!.sap_doc_num, "1", "първият запис не е презаписан");
  // Състезание: складът развързва между четенето и условния запис.
  const repo2 = new MemRepo();
  const s2 = repo2.addSwap({});
  const orig = repo2.updateSwapIf.bind(repo2);
  repo2.updateSwapIf = async (sid, p, c) => { repo2.swap(sid)!.status = "closed"; return await orig(sid, p, c); };
  eq((await call(repo2, U.sliven, { action: "swap_sent", id: s2.id, sap: "1" })).status, 409, "условният запис не мина → 409");
});

// ── D28 swap_receive ──
Deno.test("D28 обектът-получател: received_by / at от сървъра; изпращачът / складът — 403; linked — 409; audit", async () => {
  const repo = new MemRepo();
  const s = repo.addSwap({ status: "sent", sent_at: "2026-12-17T10:00:00Z", sap_doc_num: "4900" });
  for (const u of [U.sliven, U.wh, U.admin]) {
    const before = state(repo);
    eq((await call(repo, u, { action: "swap_receive", id: s.id })).status, 403, "403 за " + u.email);
    eq(state(repo), before, "без запис " + u.email);
  }
  const r = await call(repo, U.info, { action: "swap_receive", id: s.id });
  eq(r.status, 200, "инфо на Шумен");
  const x = repo.swap(String(s.id))!;
  eq([x.status, x.received_by, x.received_at], ["received", "Инфо Шумен", NOW_ISO], "тялото");
  eq(repo.audits.map((a) => a.event), ["diff_swap_received"], "audit");
  eq((await call(repo, U.shumen, { action: "swap_receive", id: s.id })).status, 409, "вече received → 409");
  const repo2 = new MemRepo();
  const s2 = repo2.addSwap({});
  eq((await call(repo2, U.shumen, { action: "swap_receive", id: s2.id })).status, 409, "linked → 409");
});

// ── D29 swap_close ──
const closeEnv = (o: Row = {}, fromO: Row = {}, toO: Row = {}) => {
  const repo = new MemRepo();
  Object.assign(repo.line(L(5))!, fromO);
  Object.assign(repo.line(L(6))!, toO);
  const s = repo.addSwap(Object.assign({ id: S(6), from_line_id: L(5), to_line_id: L(6), status: "received", received_at: "2026-12-17T12:00:00Z" }, o));
  return { repo, s };
};

Deno.test("D29 пълно покритие: размяната, двата реда и двете бланки — в една rpc; audit; fates", async () => {
  const { repo, s } = closeEnv();
  const r = await call(repo, U.wh, { action: "swap_close", id: s.id });
  eq(r.status, 200, "статус");
  const x = repo.swap(String(s.id))!;
  eq([x.status, x.closed_by, x.closed_at], ["closed", "Склад Търговище", NOW_ISO], "размяната");
  for (const n of [5, 6]) eq([repo.line(L(n))!.status, repo.line(L(n))!.completed_by, repo.line(L(n))!.completed_at], ["received", "Склад Търговище", NOW_ISO], "ред " + n);
  eq(repo.line(L(5))!.warehouse_response, "return", "покритият ред: отговорът не се пипа");
  eq([repo.report(R(5))!.reviewed, repo.report(R(6))!.reviewed], [true, true], "двете бланки — затворени");
  eq(r.body.reports_closed, 2, "reports_closed");
  eq(r.body.fates, { from: { fate: "close", left: 0 }, to: { fate: "close", left: 0 } }, "fates");
  eq(repo.audits.map((a) => a.event), ["diff_swap_close"], "audit");
  eq(repo.calls, ["closeSwap"], "само rpc-то");
});

Deno.test("D29 частично: излишък 40, размяна 20 → излишъкът остава, отговорът пада, бележката — с етикета; липсата received", async () => {
  const { repo, s } = closeEnv({}, { quantity: 10, quantity_received: 50, warehouse_comment: "стар" });
  const r = await call(repo, U.wh, { action: "swap_close", id: s.id });
  eq(r.status, 200, "статус");
  const ex = repo.line(L(5))!;
  eq([ex.status, ex.warehouse_response], ["new", null], "излишъкът остава 'new' без отговор");
  eq(ex.warehouse_comment, "стар\n🔁 18.12: размяната покрива 20 от 40, остават 20 · предишен отговор: 📝 Пуснете заявка ZSTR тип 4", "бележката");
  eq(repo.line(L(6))!.status, "received", "липсата");
  eq(repo.report(R(5))!.reviewed, false, "бланката на излишъка — отворена");
  eq(r.body.fates, { from: { fate: "open", left: 20 }, to: { fate: "close", left: 0 } }, "fates");
});

Deno.test("D29 частично върху „Изписано към склада“: store_response* и № на документа падат, документът — в бележката", async () => {
  const { repo, s } = closeEnv({}, { quantity: 10, quantity_received: 50, store_response: "sent_back", store_response_by: "X",
    store_response_at: "2026-12-16T08:00:00Z", store_response_comment: "к", return_order_number: "4500012345" });
  eq((await call(repo, U.wh, { action: "swap_close", id: s.id })).status, 200, "статус");
  const ex = repo.line(L(5))!;
  eq([ex.store_response, ex.store_response_by, ex.store_response_at, ex.store_response_comment, ex.return_order_number], [null, null, null, null, null], "падат");
  assert(/обектът беше изписал към склада · документ № 4500012345$/.test(String(ex.warehouse_comment)), "бележката пази документа: " + ex.warehouse_comment);
});

Deno.test("D29 'wait': покритият ред с друга отворена размяна не се пипа", async () => {
  const { repo, s } = closeEnv({}, { quantity: 10, quantity_received: 50 });
  repo.addSwap({ from_line_id: L(5), to_line_id: L(99), qty: 20, status: "linked" });
  const r = await call(repo, U.wh, { action: "swap_close", id: s.id });
  eq(r.status, 200, "статус");
  eq([repo.line(L(5))!.status, repo.line(L(5))!.warehouse_response], ["new", "return"], "излишъкът — непипнат");
  eq((r.body.fates as Row).from, { fate: "wait", left: 0 }, "fate wait");
});

Deno.test("D29 право / състояние / състезание / провал вътре — без запис", async () => {
  for (const u of [U.wd, U.sliven, U.shumen, U.admin]) {
    const { repo, s } = closeEnv();
    const before = state(repo);
    eq((await call(repo, u, { action: "swap_close", id: s.id })).status, 403, "403 за " + u.email);
    eq(state(repo), before, "без запис " + u.email);
    eq(repo.calls, [], "отказ в handler.ts, rpc не е викано (" + u.email + ")");
  }
  for (const st of ["linked", "sent", "closed"]) {
    const { repo, s } = closeEnv({ status: st });
    const r = await call(repo, U.wh, { action: "swap_close", id: s.id });
    eq([r.status, r.body.message], [409, SWAP_STATE_MSG], st + " → 409");
    eq(repo.calls, [], st + " → отказ в handler.ts, rpc не е викано");
  }
  // Състезание: складът отговаря на реда между четенето и rpc-то → 409, нищо.
  const a = closeEnv();
  a.repo.beforeRpc = (rr) => { rr.line(L(5))!.warehouse_response = "sent_sap"; };
  const before = JSON.stringify(a.repo.snap().s);
  eq((await call(a.repo, U.wh, { action: "swap_close", id: a.s.id })).status, 409, "редът е сменен → 409");
  eq(JSON.stringify(a.repo.snap().s), before, "размяната — непипната");
  // Състезание: нова размяна по реда → 409.
  const b = closeEnv();
  b.repo.beforeRpc = (rr) => { rr.addSwap({ from_line_id: L(5), to_line_id: L(98), qty: 1, status: "linked" }); rr.beforeRpc = null; };
  eq((await call(b.repo, U.wh, { action: "swap_close", id: b.s.id })).status, 409, "размените по реда са сменени → 409");
  // Провал вътре след първия ред → базата е същата.
  const c = closeEnv();
  c.repo.failInside = "check";
  const beforeC = state(c.repo);
  eq((await call(c.repo, U.wh, { action: "swap_close", id: c.s.id })).status, 400, "провал вътре");
  eq(state(c.repo), beforeC, "нито размяната, нито редовете, нито бланките");
  eq(c.repo.audits.length, 0, "без audit");
});

Deno.test("D29 бланка с друг отворен ред не се затваря; вече прегледана — не се „затваря“ пак", async () => {
  const { repo, s } = closeEnv();
  repo.lines.push(Object.assign({}, repo.line(L(6)), { id: L(60), swap_id: null }));   // втори отворен ред на R(6)
  repo.report(R(5))!.reviewed = true;
  const r = await call(repo, U.wh, { action: "swap_close", id: s.id });
  eq(r.status, 200, "статус");
  eq(r.body.reports_closed, 0, "нито една бланка не е затворена от това действие");
  eq(repo.report(R(6))!.reviewed, false, "R6 — има отворен ред");
});
