// supabase/functions/razliki-api/handler.test.ts
// deno test supabase/functions/razliki-api/handler.test.ts --allow-env
// База в паметта (MemRepo) — без мрежа. submitReport е „всичко или нищо“ като
// rpc razliki_report_submit (една транзакция).
//
// Мутационна проверка (14.12.2026; всеки мутант — върху файла, после файлът
// е върнат и сверен с cmp; чистият код: 20 passed, exit 0):
//   С1 rules.js  без обхвата при подаване (решение 8)         → 2 failed
//   С2 rules.js  line_correct без правилото на ✏️              → 1 failed
//   С3 handler   махане на файл от ред без препрочитане        → 1 failed
//   С4 handler   адрес на файл извън bucket-а                  → 2 failed
//   С6 rules.js  „грешен прием“ без „само своя обект“          → 1 failed
//   А1 handler   line_save без audit_log (решение 6)            → 2 failed
//   А2 handler   audit и при непроменен статус                  → 1 failed
//   А3 handler   auditSafe без try/catch (паднал audit спира)    → 1 failed
//   (А1 — с --no-check: `if (false)` чупи типовете и иначе „пада“ на check.)
//   Всички — exit 1. С5 (махнат rzIsWarehouse в rzSubmitCheck) оцеля —
//   еквивалентен: rzCanSubmitDiff вече изключва склада (1:1 с canSubmitDiff).
import { handleRazliki, FILE_KEEP_MSG, SESSION_MSG, type AuditEntry, type Repo, type Row, type User, type WriteFail } from "./handler.ts";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "y".repeat(48));

function assert(c: unknown, msg: string): asserts c { if (!c) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const NOW = Date.parse("2026-12-14T10:00:00Z");
const B = "https://xiwkdiqqplgdcrkewgtv.supabase.co/storage/v1/object/public/bulletin-files/";
const R1 = "11111111-1111-4111-8111-111111111111";   // бланка на Враца, подадена от обекта
const R2 = "22222222-2222-4222-8222-222222222222";   // бланка на Габрово
const RW = "33333333-3333-4333-8333-333333333333";   // сторно на Враца
const L1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";   // ред на R1, нов
const L2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";   // ред на R2
const L3 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";   // ред на R1 с тип „Връщане“
const LW = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";   // ред на сторното
const U: Record<string, User> = {
  admin: { id: "u-admin", email: "a@x", display_name: "Админ", role: "admin", store_name: "Централен офис", assigned_stores: null, active: true },
  acc: { id: "u-acc", email: "b@x", display_name: "Счетоводител", role: "accounting", store_name: "Централен офис", assigned_stores: ["Габрово"], active: true },
  logi: { id: "u-logi", email: "l@x", display_name: "Логистика", role: "logistics", store_name: "Централен офис", assigned_stores: null, active: true },
  mgr: { id: "u-mgr", email: "m@x", display_name: "Управител Враца", role: "manager", store_name: "Враца", assigned_stores: null, active: true },
  mgr2: { id: "u-mgr2", email: "m2@x", display_name: "Склад Враца", role: "sklad", store_name: "Враца", assigned_stores: null, active: true },
  wh: { id: "u-wh", email: "w@x", display_name: "Склад Добрич", role: "logistics", store_name: "Логистичен склад Добрич", assigned_stores: null, active: true },
  cov: { id: "u-cov", email: "s@x", display_name: "Снабдяване", role: "supply", store_name: "Централен офис", assigned_stores: null, active: true },
  cveti: { id: "u-cv", email: "c.teneva@temax.bg", display_name: "Цветелина", role: "accounting", store_name: "Централен офис", assigned_stores: null, active: true },
  off: { id: "u-off", email: "o@x", display_name: "Неактивен", role: "admin", store_name: "Централен офис", assigned_stores: null, active: false },
};

class MemRepo implements Repo {
  users = Object.values(U);
  reports: Row[] = [];
  lines: Row[] = [];
  swaps: Row[] = [];
  notes: Row[] = [];
  returns: Row[] = [];
  audits: AuditEntry[] = [];
  submits = 0;
  failSubmit: WriteFail | null = null;
  seq = 0;
  constructor() {
    this.reports = [
      { id: R1, direction: "supplier", store_name: "Враца", counterpart: "ДОСТ", submitted_by: "Управител Враца", photos: [{ url: B + "differences/1_a.jpg", name: "a.jpg" }, { url: B + "differences/2_b.jpg", name: "b.jpg" }, { url: B + "differences/3_s.pdf", name: "s.pdf", kind: "stokova" }], reviewed: false, no_document: false, created_at: "2026-12-14T08:00:00Z" },
      { id: R2, direction: "supplier", store_name: "Габрово", counterpart: "ДОСТ", submitted_by: "Друг", photos: [], reviewed: false, created_at: "2026-12-14T08:00:00Z" },
      { id: RW, direction: "wrong_receipt", store_name: "Враца", counterpart: "ДОСТ", submitted_by: "Управител Враца", photos: [], reviewed: false, created_at: "2026-12-14T08:00:00Z" },
    ];
    this.lines = [
      { id: L1, report_id: R1, store_name: "Враца", material_name: "Артикул 1", material_code: "1001", quantity: 5, status: "new", type: null, attachments: [{ type: "image", url: B + "stock-differences/sd_1.jpg", filename: "x.jpg" }], resolution_comment: null, created_by: "Управител Враца" },
      { id: L2, report_id: R2, store_name: "Габрово", material_name: "Артикул 2", status: "new", type: null, attachments: [] },
      { id: L3, report_id: R1, store_name: "Враца", material_name: "Артикул 3", status: "pending", type: "return", attachments: [], resolution_comment: "решено", resolved_by: "Цветелина" },
      { id: LW, report_id: RW, store_name: "Враца", material_name: "Сторно", status: "new", type: null, attachments: [] },
    ];
  }
  clone<T>(x: T): T { return JSON.parse(JSON.stringify(x)); }
  async getUser(id: string) { return this.users.find((u) => u.id === id) || null; }
  async storeUsers(store: string) { return this.users.filter((u) => u.store_name === store).map((u) => ({ display_name: u.display_name, email: u.email, store_name: u.store_name })); }
  async getReport(id: string) { const r = this.reports.find((x) => x.id === id); return r ? this.clone(r) : null; }
  async getLine(id: string) { const r = this.lines.find((x) => x.id === id); return r ? this.clone(r) : null; }
  async linesOfReport(rid: string) { return this.clone(this.lines.filter((l) => l.report_id === rid)); }
  async swapsForLines(ids: string[]) { return this.swaps.filter((s) => ids.indexOf(String(s.from_line_id)) >= 0 || ids.indexOf(String(s.to_line_id)) >= 0); }
  async notesForReport(rid: string) { return this.notes.filter((n) => n.report_id === rid); }
  async returnLinked(lineId: string) { return this.returns.some((r) => r.diff_line_id === lineId); }
  async submitReport(report: Row, lines: Row[]) {
    this.submits++;
    if (this.failSubmit) return this.failSubmit;
    const id = "99999999-9999-4999-8999-" + String(++this.seq).padStart(12, "0");
    const rep = Object.assign({ id }, report);
    this.reports.push(rep);
    lines.forEach((l, i) => this.lines.push(Object.assign({ id: id.slice(0, -2) + "1" + i, report_id: id }, l)));
    return { report: this.clone(rep), lines: lines.length };
  }
  async insertLine(row: Row) { const r = Object.assign({ id: "bbbbbbbb-bbbb-4bbb-8bbb-" + String(++this.seq).padStart(12, "0") }, row); this.lines.push(r); return this.clone(r); }
  async updateLine(id: string, patch: Row) { const r = this.lines.find((x) => x.id === id); if (!r) return null; Object.assign(r, this.clone(patch)); return this.clone(r); }
  async updateReport(id: string, patch: Row) { const r = this.reports.find((x) => x.id === id); if (!r) return null; Object.assign(r, this.clone(patch)); return this.clone(r); }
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
  // Р2 — покрити в handler-r2.test.ts.
  async receiveLine(): Promise<null> { throw new Error("Р2: виж handler-r2.test.ts"); }
  async deleteLineOwn(): Promise<null> { throw new Error("D23: виж handler-r2.test.ts / handler-r3b.test.ts"); }
  async deleteReport(): Promise<null> { throw new Error("Р2: виж handler-r2.test.ts"); }
}

async function call(repo: MemRepo, user: User | null, body: Row, sessionOverride?: unknown) {
  const session = sessionOverride !== undefined ? sessionOverride
    : user ? await signSession({ uid: user.id, role: user.role, email: user.email }, Math.floor(NOW / 1000) - 60) : undefined;
  const req = new Request("http://x/razliki-api", { method: "POST", body: JSON.stringify(Object.assign({ session }, body)) });
  const res = await handleRazliki(req, () => repo, NOW);
  return { status: res.status, body: await res.json() as Row };
}
const sub = (store: string, direction = "supplier", extra: Row = {}) => ({
  action: "report_submit",
  report: Object.assign({ direction, store_name: store, counterpart: "ДОСТ", document_number: "180", doc_date: "2026-12-13", general_comment: "к", photos: [{ url: B + "differences/9_x.jpg", name: "x.jpg" }], no_document: false, no_inbound: false }, direction === "interstore" ? { outbound_doc: "8012" } : {}, extra),
  lines: [{ material_code: "1", material_name: "Нещо", quantity: 2, quantity_supplier_doc: null, quantity_received: 1, difference_category: "undelivered", reads_as_code: null, unit: "бр.", comment: "", order_number: "4100001" },
    { material_code: "2", material_name: "Друго", quantity: 1, quantity_supplier_doc: null, quantity_received: 0, difference_category: "wrong_barcode", reads_as_code: "777", unit: "бр.", comment: "", order_number: "4100001" }],
});

Deno.test("сесия: без / грешен пропуск → 401 session_expired със същия текст", async () => {
  const repo = new MemRepo();
  const r1 = await call(repo, null, sub("Враца"));
  eq([r1.status, r1.body.reason, r1.body.message], [401, "session_expired", SESSION_MSG], "без пропуск");
  const r2 = await call(repo, null, sub("Враца"), "abc.def");
  eq(r2.status, 401, "грешен пропуск");
  eq(repo.submits, 0, "нищо не е писано");
});
Deno.test("неактивен потребител → 403", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.off, sub("Враца"))).status, 403, "неактивен");
});
Deno.test("непознато действие / непозволен ключ → 400", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.admin, { action: "line_nuke", id: L1 })).status, 400, "непознато (line_delete е действие от Р3б)");
  eq((await call(repo, U.admin, Object.assign(sub("Враца"), { reviewed: true }))).status, 400, "ключ извън списъка");
  const s = sub("Враца"); (s.report as Row).reviewed = true;
  eq((await call(repo, U.admin, s)).status, 400, "поле извън списъка на бланката");
  const s2 = sub("Враца"); (s2.lines[0] as Row).status = "taken";
  eq((await call(repo, U.admin, s2)).status, 400, "поле извън списъка на реда");
});

Deno.test("D1 обектът: своя — да, с кой/статус от сървъра; чужд — 403", async () => {
  const repo = new MemRepo();
  const ok = await call(repo, U.mgr, sub("Враца"));
  eq(ok.status, 200, "своя");
  eq(ok.body.lines, 2, "два реда");
  const rep = repo.reports[repo.reports.length - 1];
  eq([rep.submitted_by, rep.reviewed, rep.store_name], ["Управител Враца", false, "Враца"], "бланката");
  const ls = repo.lines.filter((l) => l.report_id === rep.id);
  eq(ls.map((l) => [l.store_name, l.supplier, l.status, l.created_by]), [["Враца", "ДОСТ", "new", "Управител Враца"], ["Враца", "ДОСТ", "new", "Управител Враца"]], "редовете");
  eq([ls[0].reads_as_code, ls[1].reads_as_code], [null, "777"], "reads_as_code само при wrong_barcode");
  const no = await call(repo, U.mgr, sub("Габрово"));
  eq([no.status, no.body.reason], [403, "forbidden"], "чужд обект");
  eq(repo.submits, 1, "отказът не стига до базата");
});
Deno.test("D1 офисът: обект от обхвата — да; извън — 403; без разпределение — всеки", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.acc, sub("Габрово"))).status, 200, "accounting, Габрово в обхвата");
  eq((await call(repo, U.acc, sub("Враца"))).status, 403, "accounting, Враца извън обхвата");
  eq((await call(repo, U.admin, sub("Враца", "interstore"))).status, 200, "admin, всеки обект");
  eq((await call(repo, U.logi, sub("Троян"))).status, 200, "logistics без разпределение");
});
Deno.test("D1 складът и ЦО-зрителят — отказ (canSubmitDiff)", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.wh, sub("Враца"))).status, 403, "склад");
  eq((await call(repo, U.cov, sub("Враца"))).status, 403, "ЦО-зрител");
  eq(repo.submits, 0, "нищо");
});
Deno.test("D1 сторно: обектът — само своя; logistics (не admin/accounting) — не", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.mgr, sub("Враца", "wrong_receipt"))).status, 200, "обектът, своя");
  const r = await call(repo, U.mgr, sub("Габрово", "wrong_receipt"));
  eq([r.status, r.body.message], [403, "„Сторна по грешен прием\" се подава само за твоя обект"], "обектът, чужд");
  eq((await call(repo, U.logi, sub("Враца", "wrong_receipt"))).status, 403, "logistics");
  eq((await call(repo, U.acc, sub("Габрово", "wrong_receipt"))).status, 200, "accounting");
});
Deno.test("D1 вход: снимка извън bucket-а, без редове, ИД № с букви → 400; провал на rpc → нищо", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.mgr, sub("Враца", "supplier", { photos: [{ url: "https://evil.example/x.jpg", name: "x" }] }))).status, 400, "чужд адрес");
  const s = sub("Враца"); s.lines = [];
  eq((await call(repo, U.mgr, s)).status, 400, "без редове");
  eq((await call(repo, U.mgr, sub("Враца", "interstore", { outbound_doc: "80A" }))).status, 400, "ИД №");
  repo.failSubmit = "check";
  const before = repo.reports.length;
  eq((await call(repo, U.mgr, sub("Враца"))).status, 400, "базата отказа");
  eq(repo.reports.length, before, "няма бланка без редове");
});

const f = (x: Row): Row => Object.assign({ store_name: "Враца", supplier: "ДОСТ", material_code: "1001", material_name: "Артикул 1", quantity: "5", order_number: "", confirmed_date: "", type: "", status: "new", comment: "", resolution_comment: "" }, x);
Deno.test("D2 нов ред: офисът — да (created_by от сървъра); обектът — 403", async () => {
  const repo = new MemRepo();
  const ok = await call(repo, U.admin, { action: "line_save", fields: f({ type: "writein", status: "pending" }) });
  eq(ok.status, 200, "admin");
  const row = ok.body.row as Row;
  eq([row.created_by, row.resolved_by, row.quantity], ["Админ", "Админ", 5], "кой и количество");
  eq((await call(repo, U.mgr, { action: "line_save", fields: f({}) })).status, 403, "обектът не добавя");
  eq((await call(repo, U.acc, { action: "line_save", fields: f({}) })).status, 403, "accounting — Враца извън обхвата");
});
Deno.test("D2 редакция от обекта: тип и коментар на Контролинга — от реда; store_corrected_at; чужд обект — 403", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.mgr, { action: "line_save", id: L1, fields: f({ type: "writein", status: "taken", resolution_comment: "подменен", comment: "мой" }) });
  eq(r.status, 200, "своя ред");
  const row = r.body.row as Row;
  eq([row.type, row.resolution_comment, row.status, row.comment], [null, "", "new", "мой"], "заключените полета");
  eq(row.store_corrected_at, new Date(NOW).toISOString(), "store_corrected_at");
  eq((await call(repo, U.mgr, { action: "line_save", id: L2, fields: f({ store_name: "Габрово" }) })).status, 403, "чужд ред");
  eq((await call(repo, U.mgr, { action: "line_save", id: L2, fields: f({}) })).status, 403, "чужд ред с подменен обект");
});
Deno.test("D2 решен ред при обекта: ядрото заключено, коментарът не се праща", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.mgr, { action: "line_save", id: L3, fields: f({ material_name: "Подменено", quantity: "99", type: "writein", status: "taken", comment: "ново" }) });
  eq(r.status, 200, "статусът се мени");
  const row = r.body.row as Row;
  eq([row.material_name, row.type, row.status, row.comment], ["Артикул 3", "return", "taken", undefined], "ядро / тип / статус / коментар");
  eq(row.completed_by, "Управител Враца", "completed_by");
  eq(repo.audits.map((a) => [a.event, (a.details as Row).from, (a.details as Row).to]), [["diff_line_status", "pending", "taken"]], "одит за статуса");
});
Deno.test("D2 audit_log: офисът мени статуса → ред; същият статус → няма; паднал audit не спира записа", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.admin, { action: "line_save", id: L1, fields: f({ type: "writein", status: "taken" }) });
  eq(r.status, 200, "записът");
  eq(repo.audits.map((a) => [a.event, a.user_email, (a.details as Row).line_id, (a.details as Row).from, (a.details as Row).to, (a.details as Row).via]),
    [["diff_line_status", "a@x", L1, "new", "taken", "line_save"]], "одит при смяна");
  const r2 = await call(repo, U.admin, { action: "line_save", id: L1, fields: f({ type: "writein", status: "taken", comment: "само бележка" }) });
  eq([r2.status, repo.audits.length], [200, 1], "същият статус — без нов одит");
  const bad = new MemRepo();
  bad.audit = () => Promise.reject(new Error("audit_log down"));
  const r3 = await call(bad, U.admin, { action: "line_save", id: L1, fields: f({ type: "writein", status: "taken" }) });
  eq([r3.status, (r3.body.row as Row).status, bad.lines.find((x) => x.id === L1)!.status], [200, "taken", "taken"], "паднал audit — записът е минал");
});
Deno.test("D2 връщане, отбелязвано в „За връщане“ — статусът не се праща", async () => {
  const repo = new MemRepo();
  repo.returns.push({ diff_line_id: L3 });
  const r = await call(repo, U.mgr, { action: "line_save", id: L3, fields: f({ status: "taken" }) });
  eq([r.status, (r.body.row as Row).status], [200, "pending"], "статусът остава");
  eq(repo.audits.length, 0, "без одит");
});
Deno.test("D2 „Приключена“: само completer; само Връщане/Липса", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.acc, { action: "line_save", id: L2, fields: f({ store_name: "Габрово", type: "return", status: "completed" }) })).status, 403, "accounting не е completer");
  eq((await call(repo, U.cveti, { action: "line_save", id: L2, fields: f({ store_name: "Габрово", type: "writein", status: "completed" }) })).status, 400, "Заприхождаване — не");
  eq((await call(repo, U.cveti, { action: "line_save", id: L2, fields: f({ store_name: "Габрово", type: "return", status: "completed" }) })).status, 200, "Цветелина");
});
Deno.test("D2 сторно — обектът не пипа; складът — 403; return_order_number само от офиса", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.mgr, { action: "line_save", id: LW, fields: f({}) })).status, 403, "сторно");
  eq((await call(repo, U.wh, { action: "line_save", id: L1, fields: f({}) })).status, 403, "склад");
  const r = await call(repo, U.mgr, { action: "line_save", id: L1, fields: f({ return_order_number: "4200001" }) });
  eq((r.body.row as Row).return_order_number, undefined, "обектът не пише 42…");
  const r2 = await call(repo, U.admin, { action: "line_save", id: L1, fields: f({ return_order_number: " 4200001 " }) });
  eq((r2.body.row as Row).return_order_number, "4200001", "офисът пише");
});

const cf = (x: Row = {}): Row => Object.assign({ material_code: "1002", material_name: "Поправено", quantity: "4", quantity_received: "3", comment: "к" }, x);
Deno.test("D3 корекция: обектът по своя бланка — да; чужд подател / офис / решен ред — не", async () => {
  const repo = new MemRepo();
  const ok = await call(repo, U.mgr2, { action: "line_correct", id: L1, fields: cf() });
  eq(ok.status, 200, "подател от обекта");
  eq([(ok.body.row as Row).quantity, (ok.body.row as Row).store_corrected_at], [4, new Date(NOW).toISOString()], "количество и час");
  repo.reports[0].submitted_by = "Централен офис човек";
  eq((await call(repo, U.mgr, { action: "line_correct", id: L1, fields: cf() })).status, 403, "бланка от офиса");
  repo.reports[0].submitted_by = "Управител Враца";
  eq((await call(repo, U.admin, { action: "line_correct", id: L1, fields: cf() })).status, 403, "офисът (не е обектът на бланката)");
  eq((await call(repo, U.mgr, { action: "line_correct", id: L3, fields: cf() })).status, 409, "решен ред");
  eq((await call(repo, U.mgr, { action: "line_correct", id: LW, fields: cf() })).status, 403, "сторно");
  eq((await call(repo, U.mgr, { action: "line_correct", id: L2, fields: cf() })).status, 403, "чужд обект");
  eq((await call(repo, U.mgr, { action: "line_correct", id: L1, fields: cf({ material_name: "  " }) })).status, 400, "празно име");
});

const att = { type: "image", url: B + "stock-differences/sd_new.jpg", filename: "n.jpg" };
Deno.test("D18/D20 файл към ред: обектът — своя; офисът (canReviewDiff) — всеки; чужд — 403; чужд адрес — 400", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.mgr, { action: "line_attachments_set", id: L1, op: "add", file: att });
  eq([r.status, (r.body.attachments as Row[]).length], [200, 2], "обектът добавя");
  eq((await call(repo, U.mgr, { action: "line_attachments_set", id: L2, op: "add", file: att })).status, 403, "чужд ред");
  eq((await call(repo, U.logi, { action: "line_attachments_set", id: L2, op: "add", file: att })).status, 200, "logistics през модала");
  eq((await call(repo, U.wh, { action: "line_attachments_set", id: L1, op: "add", file: att })).status, 403, "склад");
  eq((await call(repo, U.mgr, { action: "line_attachments_set", id: L1, op: "add", file: Object.assign({}, att, { url: "https://x.example/a.jpg" }) })).status, 400, "адрес");
});
Deno.test("D20/D21 махане на файл от ред: офисът — да; обектът — само ако никой не е действал", async () => {
  const repo = new MemRepo();
  const url = B + "stock-differences/sd_1.jpg";
  const r = await call(repo, U.mgr, { action: "line_attachments_set", id: L1, op: "remove", url });
  eq(r.status, 409, "L3 на бланката е решен → действал");
  repo.lines = repo.lines.filter((l) => l.id !== L3);
  eq((await call(repo, U.mgr, { action: "line_attachments_set", id: L1, op: "remove", url })).status, 200, "чиста бланка — обектът маха");
  eq((await call(repo, U.mgr, { action: "line_attachments_set", id: L1, op: "remove", url })).status, 404, "вече го няма");
  const repo2 = new MemRepo();
  eq((await call(repo2, U.admin, { action: "line_attachments_set", id: L1, op: "remove", url })).status, 200, "admin от модала");
});
const ph = { url: B + "differences/7_z.jpg", name: "z.jpg" };
Deno.test("D19/D21 снимка към бланка: добавяне по canAttachDiffReport; махане — задължителната остава", async () => {
  const repo = new MemRepo();
  eq((await call(repo, U.mgr, { action: "report_photos_set", id: R1, op: "add", file: Object.assign({ kind: "stokova" }, ph) })).status, 200, "своя бланка");
  eq((await call(repo, U.mgr, { action: "report_photos_set", id: R2, op: "add", file: ph })).status, 403, "чужда бланка");
  eq((await call(repo, U.acc, { action: "report_photos_set", id: R1, op: "add", file: ph })).status, 200, "accounting — навсякъде");
  eq((await call(repo, U.mgr, { action: "report_photos_set", id: R1, op: "add", file: Object.assign({ kind: "x" }, ph) })).status, 400, "непознат вид");
  repo.lines = repo.lines.filter((l) => l.id !== L3);
  eq((await call(repo, U.mgr, { action: "report_photos_set", id: R1, op: "remove", url: B + "differences/1_a.jpg" })).status, 200, "снимка");
  // Стоковите са две (едната добавена горе) → едната се маха; последната — не.
  eq((await call(repo, U.mgr, { action: "report_photos_set", id: R1, op: "remove", url: B + "differences/3_s.pdf" })).status, 200, "първата стокова");
  const last = await call(repo, U.mgr, { action: "report_photos_set", id: R1, op: "remove", url: ph.url });
  eq([last.status, last.body.message], [409, FILE_KEEP_MSG], "последната стокова остава");
  eq((await call(repo, U.admin, { action: "report_photos_set", id: R1, op: "remove", url: B + "differences/2_b.jpg" })).status, 409, "офисът не маха снимки на бланката");
});
Deno.test("съобщение от счетоводството по бланката → обектът не маха файл", async () => {
  const repo = new MemRepo();
  repo.lines = repo.lines.filter((l) => l.id !== L3);
  repo.notes.push({ id: 1, report_id: R1 });
  eq((await call(repo, U.mgr, { action: "report_photos_set", id: R1, op: "remove", url: B + "differences/1_a.jpg" })).status, 409, "съобщение");
  assert(repo.reports[0].photos && (repo.reports[0].photos as Row[]).length === 3, "непроменено");
});
