// supabase/functions/razliki-api/handler-mo1a.test.ts
// deno test supabase/functions/razliki-api/handler-mo1a.test.ts --allow-env
// МО1а (сесия razliki-mo1a, 16.12.2026): Разлики между обекти през razliki-api —
// report_submit с посока between_stores, bs_sender_respond, bs_receiver_confirm,
// bs_close. База в паметта (MemRepo) — без мрежа. closeBsLine е „всичко или
// нищо“ като rpc razliki_bs_line_close; updateLineIfNull пази условието
// „… is null“ като истинския PATCH (race → 409).
//
// Мутационна проверка — в хедъра на tests/razliki-mo1a-schema.test.js (общ
// списък за Deno и схемата).
import { BS_STATE_MSG, handleRazliki, LINE_STATE_MSG, NO_RIGHTS, type AuditEntry, type Repo, type Row, type User, type WriteFail } from "./handler.ts";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "z".repeat(48));

function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const NOW = Date.parse("2026-12-16T10:00:00Z");
const NOW_ISO = new Date(NOW).toISOString();
const id = (p: string, n: number) => p + "-0000-4000-8000-" + String(n).padStart(12, "0");
const RB = id("30000000", 1);    // между обекти: Търговище ← Сливен (3 реда)
const RB2 = id("30000000", 2);   // между обекти: Търговище ← Сливен (1 ред, ескалиран)
const RK = id("30000000", 3);    // между обекти: Кърджали ← Търговище (без регионален на Кърджали)
const RI = id("30000000", 9);    // междускладова Търговище ← Лог. склад Добрич
const L = (n: number) => id("bbbbbbbb", n);
const T1 = id("40000000", 1), T2 = id("40000000", 2);
const C1 = id("50000000", 1), C2 = id("50000000", 2), C3 = id("50000000", 3);
const STORES = ["Враца", "Кърджали", "Логистичен склад Добрич", "Логистичен склад Търговище", "Раднево", "Сливен", "Търговище", "Централен офис"];

const u = (k: string, role: string, store: string, o: Partial<User> = {}): User =>
  Object.assign({ id: "u-" + k, email: k + "@x", display_name: k, role, store_name: store, assigned_stores: null, active: true, is_regional: false, notify_groups: [] }, o);
const U: Record<string, User> = {
  tgMgr: u("Управител Търговище", "manager", "Търговище"),
  tgSkl: u("Склад Търговище", "sklad", "Търговище"),
  tgInfo: u("Инфо Търговище", "info", "Търговище"),
  slMgr: u("Управител Сливен", "manager", "Сливен"),
  slSkl: u("Склад Сливен", "sklad", "Сливен"),
  slInfo: u("Инфо Сливен", "info", "Сливен"),
  vrMgr: u("Управител Враца", "manager", "Враца"),
  wh: u("Склад Добрич", "logistics", "Логистичен склад Добрич"),
  regTg: u("Регионален Търговище", "accounting", "Централен офис", { is_regional: true, assigned_stores: ["Търговище", "Шумен"] }),
  regSl: u("Регионален Сливен", "admin", "Централен офис", { is_regional: true, assigned_stores: ["Сливен"] }),
  regVr: u("Регионален Враца", "accounting", "Централен офис", { is_regional: true, assigned_stores: ["Враца"] }),
  ctl: u("Контролинг", "admin", "Централен офис", { notify_groups: ["controlling", "razliki"] }),
  co: u("Разлики ЦО", "admin", "Централен офис", { notify_groups: ["razliki_co"] }),
  acc: u("Счетоводител", "accounting", "Централен офис", { assigned_stores: ["Враца"] }),
};

class MemRepo implements Repo {
  users = Object.values(U);
  reports: Row[] = [];
  lines: Row[] = [];
  audits: AuditEntry[] = [];
  submitted: { report: Row; lines: Row[] }[] = [];
  settings: Record<string, string | null> = { between_stores_stores: "Търговище, Сливен,Кърджали" };
  cargo: Row[] = [
    { id: C1, transfer_id: T1, recipient_store: "Търговище", loaded_at_store: null },
    { id: C2, transfer_id: T1, recipient_store: "Враца", loaded_at_store: null },
    { id: C3, transfer_id: T2, recipient_store: "Търговище", loaded_at_store: "Сливен" },   // дотоварен в Сливен
  ];
  transfers: Row[] = [{ id: T1, from_store: "Сливен" }, { id: T2, from_store: "Кърджали" }];
  beforeWrite: (() => void) | null = null;   // race: някой пише между четенето и записа
  failClose = false;
  writes = 0;                                // опити за условен запис (правилото отказва ПРЕДИ тях)
  constructor() {
    const bs = (rid: string, store: string, from: string) => ({ id: rid, direction: "between_stores", store_name: store, counterpart: from, submitted_by: "x", photos: [], reviewed: false, created_at: NOW_ISO });
    this.reports = [bs(RB, "Търговище", "Сливен"), bs(RB2, "Търговище", "Сливен"), bs(RK, "Кърджали", "Търговище"),
      { id: RI, direction: "interstore", store_name: "Търговище", counterpart: "Логистичен склад Добрич", photos: [], reviewed: false }];
    const ln = (n: number, rid: string, store: string, o: Row) => Object.assign({ id: L(n), report_id: rid, store_name: store, material_code: "10" + n, material_name: "А " + n, status: "new", type: null,
      sender_response: null, receiver_confirm: null, escalated_at: null, escalation_reason: null }, o);
    this.lines = [
      ln(1, RB, "Търговище", { difference_category: "undelivered" }),
      ln(2, RB, "Търговище", { difference_category: "excess" }),
      ln(3, RB, "Търговище", { difference_category: "damaged" }),
      ln(4, RB2, "Търговище", { difference_category: "undelivered", sender_response: "disagree", sender_response_comment: "не", escalated_at: "2026-12-15T08:00:00Z", escalation_reason: "disagree" }),
      ln(5, RK, "Кърджали", { difference_category: "undelivered", escalated_at: "2026-12-15T08:00:00Z", escalation_reason: "deadline" }),
      ln(9, RI, "Търговище", { difference_category: "undelivered", warehouse_response: "sent" }),
    ];
  }
  clone<T>(x: T): T { return JSON.parse(JSON.stringify(x)); }
  line(n: number) { return this.lines.find((l) => l.id === L(n)) as Row; }
  report(rid: string) { return this.reports.find((r) => r.id === rid) as Row; }
  async getUser(uid: string) { return this.users.find((x) => x.id === uid) || null; }
  async storeUsers(): Promise<Row[]> { return []; }
  async getReport(rid: string) { const r = this.reports.find((x) => x.id === rid); return r ? this.clone(r) : null; }
  async getLine(lid: string) { const r = this.lines.find((x) => x.id === lid); return r ? this.clone(r) : null; }
  async linesOfReport(rid: string) { return this.clone(this.lines.filter((l) => l.report_id === rid)); }
  async swapsForLines(): Promise<Row[]> { return []; }
  async notesForReport(): Promise<Row[]> { return []; }
  async returnLinked() { return false; }
  async submitReport(report: Row, lines: Row[]) { this.submitted.push(this.clone({ report, lines })); return { report: Object.assign({ id: id("30000000", 99) }, report), lines: lines.length }; }
  async insertLine(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async updateLine(): Promise<WriteFail> { throw new Error("МО1а не пише безусловно по реда"); }
  async updateReport(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async audit(e: AuditEntry) { this.audits.push(e); }
  async receiveLine(): Promise<null> { throw new Error("МО1а ползва closeBsLine, не razliki_line_receive"); }
  async deleteLineOwn(): Promise<null> { throw new Error("D23: виж handler-r2.test.ts / handler-r3b.test.ts"); }
  async deleteReport(): Promise<null> { throw new Error("не се ползва"); }
  async setting(key: string) { return key in this.settings ? this.settings[key] : null; }
  async storeNameList() { return STORES.slice(); }
  async getCargo(cid: string) { const c = this.cargo.find((x) => x.id === cid); return c ? this.clone(c) : null; }
  async getTransfer(tid: string) { const t = this.transfers.find((x) => x.id === tid); return t ? this.clone(t) : null; }
  async updateLineIfNull(lid: string, patch: Row, cols: string[]) {
    this.writes++;
    if (this.beforeWrite) { this.beforeWrite(); this.beforeWrite = null; }
    const r = this.lines.find((x) => x.id === lid);
    if (!r || cols.some((c) => r[c] !== null && r[c] !== undefined)) return null;
    for (const k of Object.keys(patch)) if (k === "sender_response" && ["send_next", "accept_by_doc", "return_next", "keep", "disagree"].indexOf(String(patch[k])) < 0) return "check" as WriteFail;
    Object.assign(r, this.clone(patch));
    return this.clone(r);
  }
  // rpc razliki_bs_line_close — само between_stores; редът и бланката или нищо.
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
  async closeBsLine(lid: string, patch: Row) {
    const l = this.lines.find((x) => x.id === lid);
    if (!l) return null;
    const rep = this.reports.find((x) => x.id === l.report_id);
    if (!rep || rep.direction !== "between_stores" || l.status === "received") return null;
    const snap = this.clone(this.lines);
    Object.assign(l, this.clone(patch), { status: "received" });
    let closed: Row | null = null;
    if (this.lines.filter((x) => x.report_id === l.report_id).every((x) => x.status === "received")) {
      if (this.failClose) { this.lines = snap; return "check" as WriteFail; }
      rep.reviewed = true;
      closed = this.clone(rep);
    }
    return { line: this.clone(l), report: closed };
  }
}

async function call(repo: MemRepo, user: User, body: Row) {
  const session = await signSession({ uid: user.id, role: user.role, email: user.email }, Math.floor(NOW / 1000) - 60);
  const req = new Request("http://x/razliki-api", { method: "POST", body: JSON.stringify(Object.assign({ session }, body)) });
  const res = await handleRazliki(req, () => repo, NOW);
  return { status: res.status, body: await res.json() as Row };
}
const st = async (repo: MemRepo, usr: User, b: Row) => (await call(repo, usr, b)).status;
const msg = async (repo: MemRepo, usr: User, b: Row) => { const r = await call(repo, usr, b); return [r.status, r.body.message]; };

const bsReport = (o: Row = {}) => Object.assign({ direction: "between_stores", store_name: "Търговище", counterpart: "Сливен", document_number: "80489569", doc_date: "2026-12-15", general_comment: "", photos: [] }, o);
const item = (cat: string | null, o: Row = {}) => Object.assign({ material_code: "123", material_name: "Душ система", quantity: 2, quantity_received: 1, difference_category: cat }, o);
const submit = (rep: Row, lines: Row[] = [item("undelivered")]) => ({ action: "report_submit", report: rep, lines });

// ── report_submit ─────────────────────────────────────────────────────────
Deno.test("подаване: получателят в ключа — бланката и редовете (изпращачът = counterpart = supplier), кой — от сървъра", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.tgMgr, submit(bsReport(), [item("undelivered"), item("excess", { material_name: "Батерия" }), item("damaged")]));
  eq(r.status, 200, "подадено");
  const s = repo.submitted[0];
  eq([s.report.direction, s.report.store_name, s.report.counterpart, s.report.submitted_by, s.report.outbound_doc, s.report.no_document, s.report.transfer_id, s.report.transfer_cargo_id],
    ["between_stores", "Търговище", "Сливен", "Управител Търговище", null, false, null, null], "бланката");
  eq(s.lines.map((l) => [l.store_name, l.supplier, l.difference_category, l.status, l.created_by]),
    [["Търговище", "Сливен", "undelivered", "new", "Управител Търговище"], ["Търговище", "Сливен", "excess", "new", "Управител Търговище"], ["Търговище", "Сливен", "damaged", "new", "Управител Търговище"]], "редовете");
  eq(await st(repo, U.tgSkl, submit(bsReport())), 200, "склад на обекта");
  eq(await st(repo, U.tgInfo, submit(bsReport())), 200, "инфо на обекта");
  eq(await st(repo, U.regTg, submit(bsReport())), 200, "офисът — обектът в обхвата");
  eq(await st(repo, U.ctl, submit(bsReport())), 200, "admin без разпределение — всеки обект");
});
Deno.test("подаване: изпращач = получател, склад / ЦО / непознат, без изпращач — 400", async () => {
  const repo = new MemRepo();
  eq(await msg(repo, U.tgMgr, submit(bsReport({ counterpart: "Търговище" }))), [400, "Изпращачът и получателят са един и същ обект"], "изпращач = получател");
  eq(await msg(repo, U.tgMgr, submit(bsReport({ counterpart: "Логистичен склад Добрич" }))), [400, "Изпращачът трябва да е обект (не склад и не ЦО)"], "склад");
  eq(await st(repo, U.tgMgr, submit(bsReport({ counterpart: "Централен офис" }))), 400, "ЦО");
  eq(await st(repo, U.tgMgr, submit(bsReport({ counterpart: "Сливен 2" }))), 400, "няма такъв обект");
  eq(await msg(repo, U.tgMgr, submit(bsReport({ counterpart: "  " }))), [400, "Избери обект изпращач"], "без изпращач");
  eq(repo.submitted.length, 0, "нищо не е подадено");
});
Deno.test("подаване: обект извън ключа / липсващ ключ — 403; чужд обект, склад, офис без обекта — 403; получател склад — 400", async () => {
  const repo = new MemRepo();
  eq(await msg(repo, U.vrMgr, submit(bsReport({ store_name: "Враца" }))), [403, "„Между обекти“ още не е пуснато за Враца"], "Враца не е в ключа");
  eq(await st(repo, U.acc, submit(bsReport({ store_name: "Враца" }))), 403, "офисът — обект в обхвата, но извън ключа");
  eq(await st(repo, U.slMgr, submit(bsReport())), 403, "управител на друг обект (изпращачът) подава за получателя");
  eq(await st(repo, U.vrMgr, submit(bsReport())), 403, "чужд обект");
  eq(await st(repo, U.wh, submit(bsReport())), 403, "логистичен склад");
  eq(await st(repo, U.acc, submit(bsReport())), 403, "офис — обектът не е в обхвата");
  eq(await st(repo, U.ctl, submit(bsReport({ store_name: "Логистичен склад Търговище" }))), 400, "получател — склад");
  repo.settings = {};
  eq(await st(repo, U.tgMgr, submit(bsReport())), 403, "ключът липсва → никой");
  repo.settings = { between_stores_stores: "" };
  eq(await st(repo, U.tgMgr, submit(bsReport())), 403, "празен ключ → никой");
  eq(repo.submitted.length, 0, "нищо не е подадено");
});
Deno.test("подаване: „друг артикул“ / без вид / непознат вид — 400 (решение 1: два реда)", async () => {
  const repo = new MemRepo();
  eq(await msg(repo, U.tgMgr, submit(bsReport(), [item("undelivered"), item("wrong_item")])), [400, "„Друг артикул“ се подава като два реда: липса на поръчания и излишък на дошлия"], "wrong_item");
  eq(await st(repo, U.tgMgr, submit(bsReport(), [item(null)])), 400, "без вид");
  eq(await st(repo, U.tgMgr, submit(bsReport(), [item("pack_mismatch")])), 400, "вид извън трите");
  eq(repo.submitted.length, 0, "нищо не е подадено");
});
Deno.test("подаване: товар от Трансфери — сверен с получателя и изпращача (loaded_at_store пред from_store)", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.tgMgr, submit(bsReport({ transfer_cargo_id: C1 }))), 200, "товар C1: Сливен → Търговище");
  eq([repo.submitted[0].report.transfer_id, repo.submitted[0].report.transfer_cargo_id], [T1, C1], "превозът идва от товара");
  eq(await st(repo, U.tgMgr, submit(bsReport({ transfer_cargo_id: C3, transfer_id: T2 }))), 200, "C3: дотоварен в Сливен, превозът от Кърджали");
  eq(await msg(repo, U.tgMgr, submit(bsReport({ transfer_cargo_id: C2 }))), [400, "Товарът не е за Търговище"], "товар за друг обект");
  eq(await msg(repo, U.tgMgr, submit(bsReport({ counterpart: "Кърджали", transfer_cargo_id: C1 }))), [400, "Изпращачът на товара е Сливен, не Кърджали"], "друг изпращач");
  eq(await msg(repo, U.tgMgr, submit(bsReport({ transfer_cargo_id: C1, transfer_id: T2 }))), [400, "Товарът не е от този превоз"], "товар от друг превоз");
  eq(await st(repo, U.tgMgr, submit(bsReport({ transfer_cargo_id: id("50000000", 77) }))), 400, "няма такъв товар");
  eq(await st(repo, U.tgMgr, submit(bsReport({ transfer_id: id("40000000", 77) }))), 400, "няма такъв превоз");
  eq(await st(repo, U.tgMgr, submit(bsReport({ transfer_id: "T1" }))), 400, "невалиден uuid");
  eq(await st(repo, U.tgMgr, submit(bsReport({ transfer_id: T1 }))), 200, "само превоз");
  eq([repo.submitted[2].report.transfer_id, repo.submitted[2].report.transfer_cargo_id], [T1, null], "само превоз — без товар");
  eq(await msg(repo, U.tgMgr, submit({ direction: "supplier", store_name: "Търговище", counterpart: "ДОСТ", transfer_id: T1, photos: [] })),
    [400, "Превоз / товар се посочва само при „Между обекти“."], "друга посока с превоз");
  eq(repo.submitted.length, 3, "само трите позволени");
});

// ── bs_sender_respond ─────────────────────────────────────────────────────
Deno.test("отговор на изпращача: manager / sklad на изпращача — да; получателят, регионалният на изпращача, инфо, Контролинг — 403", async () => {
  const repo = new MemRepo();
  for (const usr of [U.tgMgr, U.tgSkl, U.regSl, U.slInfo, U.ctl, U.vrMgr, U.wh]) {
    eq(await msg(repo, usr, { action: "bs_sender_respond", id: L(1), value: "send_next" }), [403, NO_RIGHTS], "отказ за " + usr.display_name);
  }
  eq(repo.line(1).sender_response, null, "нищо не е записано");
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: L(1), value: "send_next", comment: "  в петък " }), 200, "управителят на изпращача");
  const l = repo.line(1);
  eq([l.sender_response, l.sender_response_by, l.sender_response_at, l.sender_response_comment, l.escalated_at, l.status],
    ["send_next", "Управител Сливен", NOW_ISO, "в петък", null, "new"], "записът");
  eq(repo.audits.map((a) => [a.event, a.details.field, a.details.from, a.details.to, a.details.via]), [["diff_line_response", "sender_response", null, "send_next", "bs_sender_respond"]], "одит");
  eq(await st(repo, U.slSkl, { action: "bs_sender_respond", id: L(2), value: "keep" }), 200, "складът на изпращача");
});
Deno.test("отговор на изпращача: стойност извън CHECK / извън категорията — 400; повторен — 409; „Не съм съгласен“ без коментар — 400, с коментар — ескалира", async () => {
  const repo = new MemRepo();
  eq(await msg(repo, U.slMgr, { action: "bs_sender_respond", id: L(1), value: "sent" }), [400, "Невалиден отговор."], "извън CHECK");
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: L(1), value: "keep" }), 400, "липса + „Задръжте го“");
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: L(2), value: "send_next" }), 400, "излишък + „Изпращам“");
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: L(3), value: "return_next" }), 400, "повредено + „Върнете“");
  eq(await msg(repo, U.slMgr, { action: "bs_sender_respond", id: L(3), value: "disagree", comment: "  " }), [400, "Впиши защо не си съгласен"], "без коментар");
  eq(repo.line(3).sender_response, null, "нищо не е записано");
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: L(3), value: "disagree", comment: "Изпратено цяло" }), 200, "с коментар");
  const l = repo.line(3);
  eq([l.sender_response, l.sender_response_comment, l.escalated_at, l.escalation_reason], ["disagree", "Изпратено цяло", NOW_ISO, "disagree"], "ескалира веднага");
  eq(await msg(repo, U.slMgr, { action: "bs_sender_respond", id: L(3), value: "accept_by_doc" }), [409, BS_STATE_MSG], "повторен — 409");
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: L(1), value: "accept_by_doc" }), 200, "липса + „Приемете по документ“");
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: L(1), value: "send_next" }), 409, "повторен на отговорен");
  eq(repo.line(1).sender_response, "accept_by_doc", "първият остава");
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: L(2), value: "keep", status: "received" }), 400, "ключ извън списъка");
});
Deno.test("отговор на изпращача: двама едновременно — вторият 409, без презапис", async () => {
  const repo = new MemRepo();
  repo.beforeWrite = () => { repo.line(2).sender_response = "return_next"; };
  eq(await msg(repo, U.slMgr, { action: "bs_sender_respond", id: L(2), value: "keep" }), [409, BS_STATE_MSG], "race");
  eq(repo.line(2).sender_response, "return_next", "първият остава");
  eq(repo.audits.length, 0, "без одит");
});
Deno.test("отговор на изпращача: ескалиран / затворен ред, междускладов ред — отказ", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.tgMgr, { action: "bs_sender_respond", id: L(5), value: "send_next" }), 409, "ескалиран по срок (Търговище е изпращачът на RK)");
  repo.line(2).status = "received";
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: L(2), value: "keep" }), 409, "затворен");
  eq(repo.writes, 0, "отказът е от правилото, не от условния запис");
  eq(await st(repo, U.wh, { action: "bs_sender_respond", id: L(9), value: "send_next" }), 403, "междускладов — складът");
  eq(await st(repo, U.tgMgr, { action: "bs_sender_respond", id: L(9), value: "send_next" }), 403, "междускладов — обектът");
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: id("bbbbbbbb", 77), value: "keep" }), 404, "няма ред");
});

// ── bs_receiver_confirm ───────────────────────────────────────────────────
Deno.test("потвърждение: преди отговор — 409 (получателят) / 403 (другите); съответствието отговор ↔ потвърждение", async () => {
  const repo = new MemRepo();
  eq(await msg(repo, U.tgMgr, { action: "bs_receiver_confirm", id: L(1), value: "accepted" }), [409, BS_STATE_MSG], "без отговор на изпращача");
  eq(await st(repo, U.slMgr, { action: "bs_receiver_confirm", id: L(1), value: "accepted" }), 403, "изпращачът");
  await call(repo, U.slMgr, { action: "bs_sender_respond", id: L(1), value: "send_next" });
  await call(repo, U.slMgr, { action: "bs_sender_respond", id: L(2), value: "keep" });
  for (const usr of [U.slMgr, U.tgInfo, U.regTg, U.ctl, U.vrMgr]) eq(await st(repo, usr, { action: "bs_receiver_confirm", id: L(1), value: "accepted" }), 403, "отказ за " + usr.display_name);
  eq(await msg(repo, U.tgMgr, { action: "bs_receiver_confirm", id: L(1), value: "written_off" }), [400, "Потвърждението не отговаря на отговора на изпращача."], "send_next + Изписано");
  eq(await st(repo, U.tgMgr, { action: "bs_receiver_confirm", id: L(2), value: "accepted" }), 400, "keep + Прието");
  eq(await st(repo, U.tgMgr, { action: "bs_receiver_confirm", id: L(1), value: "received" }), 400, "извън CHECK");
});
Deno.test("потвърждение: „Прието“ / „Изписано“ затваря реда; последният — и бланката (една транзакция); повторно — 409", async () => {
  const repo = new MemRepo();
  await call(repo, U.slMgr, { action: "bs_sender_respond", id: L(1), value: "send_next" });
  await call(repo, U.slMgr, { action: "bs_sender_respond", id: L(2), value: "keep" });
  await call(repo, U.slMgr, { action: "bs_sender_respond", id: L(3), value: "accept_by_doc" });
  const a = await call(repo, U.tgMgr, { action: "bs_receiver_confirm", id: L(1), value: "accepted" });
  eq([a.status, a.body.report_closed], [200, false], "първият ред");
  const l = repo.line(1);
  eq([l.status, l.receiver_confirm, l.receiver_confirm_by, l.receiver_confirm_at, l.completed_by, l.completed_at], ["received", "accepted", "Управител Търговище", NOW_ISO, "Управител Търговище", NOW_ISO], "записът");
  eq(await msg(repo, U.tgMgr, { action: "bs_receiver_confirm", id: L(1), value: "accepted" }), [409, BS_STATE_MSG], "повторно");
  eq(await st(repo, U.tgSkl, { action: "bs_receiver_confirm", id: L(2), value: "written_off" }), 200, "keep + Изписано");
  repo.failClose = true;
  eq(await st(repo, U.tgMgr, { action: "bs_receiver_confirm", id: L(3), value: "written_off" }), 400, "паднал втори запис в rpc");
  eq([repo.line(3).status, repo.report(RB).reviewed], ["new", false], "нищо от двете");
  repo.failClose = false;
  const c = await call(repo, U.tgMgr, { action: "bs_receiver_confirm", id: L(3), value: "written_off" });
  eq([c.status, c.body.report_closed, repo.report(RB).reviewed], [200, true, true], "последният затваря бланката");
  eq(repo.audits.filter((x) => x.event === "diff_line_status").map((x) => [x.details.via, x.details.to, x.details.receiver_confirm, x.details.report_closed]),
    [["bs_receiver_confirm:accepted", "received", "accepted", false], ["bs_receiver_confirm:written_off", "received", "written_off", false], ["bs_receiver_confirm:written_off", "received", "written_off", true]], "одит");
});
Deno.test("потвърждение: „Не съм съгласен“ / ескалиран ред — получателят не затваря (409)", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.tgMgr, { action: "bs_receiver_confirm", id: L(4), value: "accepted" }), 409, "disagree");
  repo.line(5).sender_response = "send_next";
  eq(await st(repo, U.regTg, { action: "bs_receiver_confirm", id: L(5), value: "accepted" }), 403, "регионален не е получател");
  eq(await st(repo, U.tgMgr, { action: "bs_receiver_confirm", id: L(9), value: "accepted" }), 403, "междускладов ред");
});

// ── bs_close ──────────────────────────────────────────────────────────────
Deno.test("приключване: неескалиран ред — 403 за всички, вкл. Контролинга", async () => {
  const repo = new MemRepo();
  for (const usr of [U.ctl, U.regTg, U.regSl, U.tgMgr, U.slMgr]) eq(await msg(repo, usr, { action: "bs_close", id: L(1), comment: "x" }), [403, NO_RIGHTS], "отказ за " + usr.display_name);
  eq(repo.line(1).status, "new", "нищо не е записано");
});
Deno.test("приключване на ескалиран: Контролинг (група controlling), регионален на получателя / изпращача — да; другите — 403; без коментар — 400; затворен — 409", async () => {
  const repo = new MemRepo();
  for (const usr of [U.regVr, U.co, U.acc, U.tgMgr, U.slMgr, U.wh]) eq(await st(repo, usr, { action: "bs_close", id: L(4), comment: "x" }), 403, "отказ за " + usr.display_name);
  eq(await msg(repo, U.regSl, { action: "bs_close", id: L(4), comment: "  " }), [400, "Впиши как е приключено"], "без коментар");
  const r = await call(repo, U.regSl, { action: "bs_close", id: L(4), comment: " Изпращачът праща пак " });
  eq([r.status, r.body.report_closed], [200, true], "регионалният на изпращача");
  const l = repo.line(4);
  eq([l.status, l.resolution_comment, l.resolved_by, l.resolved_at, l.completed_by, l.receiver_confirm], ["received", "Изпращачът праща пак", "Регионален Сливен", NOW_ISO, "Регионален Сливен", null], "записът");
  eq(repo.report(RB2).reviewed, true, "бланката");
  eq(repo.audits.map((a) => [a.event, a.details.via, a.details.escalation_reason]), [["diff_line_status", "bs_close", "disagree"]], "одит");
  eq(await msg(repo, U.ctl, { action: "bs_close", id: L(4), comment: "пак" }), [409, LINE_STATE_MSG], "вече затворен");
  eq(await st(repo, U.regTg, { action: "bs_close", id: L(5), comment: "x" }), 200, "регионален на изпращача (Търговище) за Кърджали без регионален");
});
Deno.test("приключване: Кърджали (без регионален) — Контролингът; междускладов ред — 403", async () => {
  const repo = new MemRepo();
  eq(await st(repo, U.regSl, { action: "bs_close", id: L(5), comment: "x" }), 403, "чужд регионален");
  eq(await st(repo, U.ctl, { action: "bs_close", id: L(5), comment: "x" }), 200, "Контролинг");
  repo.line(9).escalated_at = NOW_ISO;
  eq(await st(repo, U.ctl, { action: "bs_close", id: L(9), comment: "x" }), 403, "междускладов");
});

// ── HTTP ──────────────────────────────────────────────────────────────────
Deno.test("без пропуск — 401; непознат ключ — 400", async () => {
  const repo = new MemRepo();
  const res = await handleRazliki(new Request("http://x", { method: "POST", body: JSON.stringify({ action: "bs_close", id: L(4), comment: "x" }) }), () => repo, NOW);
  eq(res.status, 401, "401");
  eq(await st(repo, U.ctl, { action: "bs_close", id: L(4), comment: "x", status: "received" }), 400, "status от браузъра");
  eq(await st(repo, U.slMgr, { action: "bs_sender_respond", id: L(1), value: "keep", sender_response_by: "друг" }), 400, "кой от браузъра");
});
