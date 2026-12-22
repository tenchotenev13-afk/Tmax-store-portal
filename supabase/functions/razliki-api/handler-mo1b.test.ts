// supabase/functions/razliki-api/handler-mo1b.test.ts
// deno test supabase/functions/razliki-api/handler-mo1b.test.ts --allow-env
// МО1б (сесия razliki-mo1b, 16.12.2026): ключалката след отговора на
// изпращача. За ред „Между обекти“ обектът-получател НЕ може ✏️ корекция
// (line_correct, D3), 🗑 ред (line_delete_own, D23) и 🗑 бланка
// (report_delete_own, D24), щом изпращачът е отговорил (sender_response не е
// NULL; също ескалиран / затворен) — 403 с RZ_BS_LOCKED_MSG, нищо не стига до
// базата. ПРЕДИ отговора — минава. Махането на файл (forFile) след отговора —
// 409 „acted“ (както при всяко друго действие по бланката). Офисът — без
// промяна (тези три действия не са за него и преди). Другите посоки — без
// промяна. Браузърът — sdBsStoreLocked (синхрон: razliki-rules-sync, секция 7).
//
// Мутационна проверка (16.12.2026; всеки мутант — върху файла в worktree-а,
// после върнат и сверен с cmp; чистият код — exit 0 на трите):
//   S1 rules  rzBsStoreLocked винаги false          → Deno 5 failed, синхрон 1
//   S2 rules  rzBsLocked без sender_response         → Deno 4 failed, синхрон 1
//   S3 rules  ✏️ (rzCanCorrectLine) без ключалката    → Deno 2 failed, синхрон 1
//   S4 rules  🗑 ред (rzCanStoreDeleteLine) без нея    → синхрон 1 (Deno — не: 403
//             проверката в handler-а стои преди правилото и отказва сама)
//   S5 rules  🗑 бланка (rzStoreReportDeletable) без нея → Deno 1 failed, синхрон 1
//   S6 handler line_delete_own без 403               → Deno 1 failed
//   S7 handler report_delete_own без 403             → Deno 1 failed
//   S8 браузър sdBsStoreLocked винаги false           → синхрон 1, razliki-mo1b 1
// Оцелели: няма. Първият кръг: S8 оцеля в razliki-mo1b (там нямаше подател на
// бланката) — тестът е затегнат.
import { ACTED_MSG, handleRazliki, NO_RIGHTS, type AuditEntry, type Repo, type Row, type User, type WriteFail } from "./handler.ts";
import { RZ_BS_LOCKED_MSG } from "./rules.js";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "q".repeat(48));

function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const NOW = Date.parse("2026-12-16T10:00:00Z");
const H1 = new Date(NOW - 3600e3).toISOString();
const id = (p: string, n: number) => p + "-0000-4000-8000-" + String(n).padStart(12, "0");
const RB = id("60000000", 1);   // между обекти Търговище ← Враца, без отговор
const RR = id("60000000", 2);   // между обекти Търговище ← Враца, ред 1 с отговор
const RS = id("60000000", 3);   // доставчик Търговище — контрола (ключалката не важи)
const L = (n: number) => id("cccccccc", n);
const BKT = "https://xiwkdiqqplgdcrkewgtv.supabase.co/storage/v1/object/public/bulletin-files/";

const u = (k: string, role: string, store: string, o: Partial<User> = {}): User =>
  Object.assign({ id: "u-" + k, email: k + "@x", display_name: k, role, store_name: store, assigned_stores: null, active: true, is_regional: false, notify_groups: [] }, o);
const U: Record<string, User> = {
  tg: u("Управител Търговище", "manager", "Търговище"),
  tgSkl: u("Склад Търговище", "sklad", "Търговище"),
  vr: u("Управител Враца", "manager", "Враца"),
  admin: u("Админ", "admin", "Централен офис", { notify_groups: ["controlling"] }),
};

class MemRepo implements Repo {
  users = Object.values(U);
  reports: Row[];
  lines: Row[];
  audits: AuditEntry[] = [];
  calls: string[] = [];
  constructor() {
    const rep = (rid: string, dir: string, cp: string) => ({ id: rid, direction: dir, store_name: "Търговище", counterpart: cp, submitted_by: "Управител Търговище",
      created_at: H1, reviewed: false, photos: [{ url: BKT + "a.jpg", name: "a" }, { url: BKT + "b.jpg", name: "b" }], email_sent_at: null });
    this.reports = [rep(RB, "between_stores", "Враца"), rep(RR, "between_stores", "Враца"), rep(RS, "supplier", "ДОСТ")];
    const ln = (n: number, rid: string, o: Row = {}) => Object.assign({ id: L(n), report_id: rid, store_name: "Търговище", material_code: "10" + n, material_name: "А " + n,
      quantity: 3, quantity_received: 1, status: "new", type: null, created_by: "Управител Търговище", difference_category: "undelivered",
      sender_response: null, escalated_at: null, receiver_confirm: null, attachments: [] }, o);
    this.lines = [
      ln(1, RB), ln(2, RB),
      ln(3, RR, { sender_response: "send_next", sender_response_by: "Управител Враца", sender_response_at: H1 }), ln(4, RR),
      ln(5, RS, { sender_response: "send_next" }), ln(6, RS),   // доставчик: колоната няма смисъл там — правилото я пренебрегва
    ];
  }
  clone<T>(x: T): T { return JSON.parse(JSON.stringify(x)); }
  line(n: number) { return this.lines.find((l) => l.id === L(n)); }
  async getUser(uid: string) { return this.users.find((x) => x.id === uid) || null; }
  async storeUsers(store: string) { return this.users.filter((x) => x.store_name === store).map((x) => ({ display_name: x.display_name, email: x.email, store_name: x.store_name })); }
  async getReport(rid: string) { const r = this.reports.find((x) => x.id === rid); return r ? this.clone(r) : null; }
  async getLine(lid: string) { const r = this.lines.find((x) => x.id === lid); return r ? this.clone(r) : null; }
  async linesOfReport(rid: string) { return this.clone(this.lines.filter((l) => l.report_id === rid)); }
  async swapsForLines(): Promise<Row[]> { return []; }
  async notesForReport(): Promise<Row[]> { return []; }
  async returnLinked() { return false; }
  async submitReport(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async insertLine(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async updateLine(lid: string, patch: Row) {
    this.calls.push("updateLine");
    const r = this.lines.find((x) => x.id === lid);
    if (!r) return null;
    Object.assign(r, this.clone(patch));
    return this.clone(r);
  }
  async updateReport(rid: string, patch: Row) {
    this.calls.push("updateReport");
    const r = this.reports.find((x) => x.id === rid);
    if (!r) return null;
    Object.assign(r, this.clone(patch));
    return this.clone(r);
  }
  async audit(e: AuditEntry) { this.audits.push(e); }
  async receiveLine(): Promise<null> { throw new Error("не се ползва"); }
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
  async deleteReport(rid: string) {
    this.calls.push("deleteReport");
    const r = this.reports.find((x) => x.id === rid);
    if (!r) return null;
    const ls = this.lines.filter((x) => x.report_id === rid);
    this.lines = this.lines.filter((x) => x.report_id !== rid);
    this.reports = this.reports.filter((x) => x.id !== rid);
    return { report: this.clone(r), lines: this.clone(ls) };
  }
  async setting(): Promise<string | null> { return null; }
  async storeNameList(): Promise<string[]> { return []; }
  async getCargo(): Promise<Row | null> { return null; }
  async getTransfer(): Promise<Row | null> { return null; }
  async updateLineIfNull(): Promise<null> { throw new Error("не се ползва"); }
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
  async closeBsLine(): Promise<null> { throw new Error("не се ползва"); }
}

async function call(repo: MemRepo, user: User, body: Row) {
  const session = await signSession({ uid: user.id, role: user.role, email: user.email }, Math.floor(NOW / 1000) - 60);
  const req = new Request("http://x/razliki-api", { method: "POST", body: JSON.stringify(Object.assign({ session }, body)) });
  const res = await handleRazliki(req, () => repo, NOW);
  return { status: res.status, body: await res.json() as Row };
}
const FIX = { material_code: "777", material_name: "Поправено", quantity: 2, quantity_received: 2, comment: "к" };

Deno.test("МО1б D3 ✏️: след отговора на изпращача — 403 (обектът-получател, и двете роли); нищо не е записано", async () => {
  const repo = new MemRepo();
  for (const who of [U.tg, U.tgSkl]) {
    const r = await call(repo, who, { action: "line_correct", id: L(3), fields: FIX });
    eq([r.status, r.body.message], [403, RZ_BS_LOCKED_MSG], "отказ за " + who.display_name);
  }
  eq(repo.calls, [], "нито един запис");
  eq(repo.line(3)?.material_name, "А 3", "редът е непроменен");
});

Deno.test("МО1б D3 ✏️: преди отговора — минава (на същата бланка: редът без отговор)", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.tg, { action: "line_correct", id: L(1), fields: FIX });
  eq(r.status, 200, "ред без отговор");
  eq(repo.line(1)?.material_name, "Поправено", "записано");
  const r2 = await call(repo, U.tg, { action: "line_correct", id: L(4), fields: FIX });
  eq(r2.status, 200, "съседен ред без отговор на бланка, където друг ред е отговорен");
});

Deno.test("МО1б D3 ✏️: ескалиран и затворен ред — също 403", async () => {
  const repo = new MemRepo();
  Object.assign(repo.line(1) as Row, { escalated_at: H1, escalation_reason: "deadline" });
  eq((await call(repo, U.tg, { action: "line_correct", id: L(1), fields: FIX })).status, 403, "ескалиран");
  Object.assign(repo.line(2) as Row, { status: "received" });
  eq((await call(repo, U.tg, { action: "line_correct", id: L(2), fields: FIX })).status, 403, "затворен");
});

Deno.test("МО1б D23 🗑 ред: след отговора — 403 с причината; преди отговора — минава", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.tg, { action: "line_delete_own", id: L(3) });
  eq([r.status, r.body.message], [403, RZ_BS_LOCKED_MSG], "след отговора");
  eq(repo.calls.indexOf("deleteLineOwn"), -1, "нищо не е изтрито");
  const ok = await call(repo, U.tg, { action: "line_delete_own", id: L(1) });
  eq(ok.status, 200, "преди отговора");
  eq(repo.line(1), undefined, "изтрит");
});

Deno.test("МО1б D24 🗑 бланка: ред с отговор → 403; без отговор → минава", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.tg, { action: "report_delete_own", id: RR });
  eq([r.status, r.body.message], [403, RZ_BS_LOCKED_MSG], "бланка с отговорен ред");
  eq(repo.calls.indexOf("deleteReport"), -1, "нищо не е изтрито");
  const ok = await call(repo, U.tg, { action: "report_delete_own", id: RB });
  eq(ok.status, 200, "бланка без отговор");
  eq(repo.reports.some((x) => x.id === RB), false, "изтрита");
});

Deno.test("МО1б D24 махане на файл: след отговора — 409 acted; преди — минава", async () => {
  const repo = new MemRepo();
  const r = await call(repo, U.tg, { action: "report_photos_set", id: RR, op: "remove", url: BKT + "a.jpg" });
  eq([r.status, r.body.message], [409, ACTED_MSG], "след отговора");
  const ok = await call(repo, U.tg, { action: "report_photos_set", id: RB, op: "remove", url: BKT + "a.jpg" });
  eq(ok.status, 200, "преди отговора");
});

Deno.test("МО1б: изпращачът и офисът — без промяна (403 NO_RIGHTS, както и преди); доставчикова бланка — ключалката не важи", async () => {
  const repo = new MemRepo();
  for (const who of [U.vr, U.admin]) {
    eq([(await call(repo, who, { action: "line_correct", id: L(1), fields: FIX })).body.message], [NO_RIGHTS], "D3 " + who.display_name);
    eq((await call(repo, who, { action: "line_delete_own", id: L(1) })).status, 403, "D23 " + who.display_name);
    eq((await call(repo, who, { action: "report_delete_own", id: RB })).status, 403, "D24 " + who.display_name);
  }
  eq(repo.calls, [], "нищо не е записано");
  eq((await call(repo, U.tg, { action: "line_correct", id: L(5), fields: FIX })).status, 200, "доставчик: sender_response не заключва");
  eq((await call(repo, U.tg, { action: "line_delete_own", id: L(5) })).status, 200, "доставчик: 🗑 ред");
});
