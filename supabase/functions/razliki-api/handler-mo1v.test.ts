// supabase/functions/razliki-api/handler-mo1v.test.ts
// deno test supabase/functions/razliki-api/handler-mo1v.test.ts --allow-env
// МО1в (сесия razliki-mo1v-prehvarlen, 17.12.2026): разлика „Между обекти“ по
// ПРЕХВЪРЛЕН товар (transfer_cargo.prev_cargo_id). Решение на Тенчо 17.12: за
// разликата отговаря обектът, откъдето е ТРЪГНАЛ товарът — изпращачът на
// първото звено (loaded_at_store || from_store на неговия превоз), не обектът,
// където е прехвърлен. Получателят — по последния товар; в бланката —
// transfer_id / transfer_cargo_id на последния. Кръг, повече от 10
// прехвърляния, липсващо звено / превоз → 409 и нищо не се записва.
// Обикновеният товар — без промяна (и handler-mo1a.test.ts).
//
// Мутационна проверка — в хедъра на tests/razliki-mo1v-reship.test.js (общ
// списък за сървъра и браузъра).
import { handleRazliki, type AuditEntry, type Repo, type Row, type User, type WriteFail } from "./handler.ts";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "z".repeat(48));

function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const NOW = Date.parse("2026-12-17T10:00:00Z");
const id = (p: string, n: number) => p + "-0000-4000-8000-" + String(n).padStart(12, "0");
const T = (n: number) => id("40000000", n);
const C = (n: number) => id("50000000", n);
const STORES = ["Враца", "Кърджали", "Логистичен склад Добрич", "Раднево", "Сливен", "Търговище", "Централен офис"];
const tgMgr: User = { id: "u-tg", email: "tg@x", display_name: "Управител Търговище", role: "manager", store_name: "Търговище",
  assigned_stores: null, active: true, is_regional: false, notify_groups: [] };

const cg = (n: number, tid: string, rec: string, prev: string | null, loaded: string | null = null): Row =>
  ({ id: C(n), transfer_id: tid, recipient_store: rec, loaded_at_store: loaded, prev_cargo_id: prev });

class ChainRepo implements Repo {
  submitted: { report: Row; lines: Row[] }[] = [];
  cargoReads: string[] = [];
  transfers: Row[] = [
    { id: T(1), from_store: "Сливен" }, { id: T(2), from_store: "Раднево" }, { id: T(3), from_store: "Кърджали" },
    { id: T(4), from_store: "Раднево" }, { id: T(5), from_store: "Сливен" }, { id: T(6), from_store: "Логистичен склад Добрич" },
  ];
  cargo: Row[] = [
    // обикновен товар: Сливен → Търговище
    cg(1, T(1), "Търговище", null),
    // 1 прехвърляне: Сливен → (Раднево) → Търговище
    cg(10, T(1), "Раднево", null), cg(11, T(2), "Търговище", C(10)),
    // 2 прехвърляния: дотоварен във Враца (превоз от Кърджали) → (Раднево) → (Сливен) → Търговище
    cg(20, T(3), "Раднево", null, "Враца"), cg(21, T(4), "Сливен", C(20)), cg(22, T(5), "Търговище", C(21)),
    // кръг: 30 ↔ 31
    cg(30, T(2), "Търговище", C(31)), cg(31, T(2), "Раднево", C(30)),
    // липсващо звено / липсващ превоз на първото звено
    cg(40, T(2), "Търговище", C(4040)),
    cg(41, id("40000000", 4141), "Раднево", null), cg(42, T(2), "Търговище", C(41)),
    // първото звено е от склад
    cg(50, T(6), "Раднево", null), cg(51, T(2), "Търговище", C(50)),
  ];
  constructor() {
    // верига D: 100 (Сливен → Раднево), 101…111 — всяко прехвърлено от предишното
    this.cargo.push(cg(100, T(1), "Раднево", null));
    for (let k = 1; k <= 11; k++) this.cargo.push(cg(100 + k, T(2), "Търговище", C(100 + k - 1)));
  }
  clone<X>(x: X): X { return JSON.parse(JSON.stringify(x)); }
  async getUser(uid: string) { return uid === tgMgr.id ? tgMgr : null; }
  async storeUsers(): Promise<Row[]> { return []; }
  async getReport(): Promise<Row | null> { return null; }
  async getLine(): Promise<Row | null> { return null; }
  async linesOfReport(): Promise<Row[]> { return []; }
  async swapsForLines(): Promise<Row[]> { return []; }
  async notesForReport(): Promise<Row[]> { return []; }
  async returnLinked() { return false; }
  async submitReport(report: Row, lines: Row[]) { this.submitted.push(this.clone({ report, lines })); return { report: Object.assign({ id: id("30000000", 99) }, report), lines: lines.length }; }
  async insertLine(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async updateLine(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async updateReport(): Promise<WriteFail> { throw new Error("не се ползва"); }
  async audit(_e: AuditEntry) {}
  async receiveLine(): Promise<null> { throw new Error("не се ползва"); }
  async deleteLineOwn(): Promise<null> { throw new Error("D23: виж handler-r2.test.ts / handler-r3b.test.ts"); }
  async deleteReport(): Promise<null> { throw new Error("не се ползва"); }
  async setting(key: string) { return key === "between_stores_stores" ? "Търговище,Сливен" : null; }
  async storeNameList() { return STORES.slice(); }
  async getCargo(cid: string) { this.cargoReads.push(cid); const c = this.cargo.find((x) => x.id === cid); return c ? this.clone(c) : null; }
  async getTransfer(tid: string) { const t = this.transfers.find((x) => x.id === tid); return t ? this.clone(t) : null; }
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

async function call(repo: ChainRepo, body: Row) {
  const session = await signSession({ uid: tgMgr.id, role: tgMgr.role, email: tgMgr.email }, Math.floor(NOW / 1000) - 60);
  const req = new Request("http://x/razliki-api", { method: "POST", body: JSON.stringify(Object.assign({ session }, body)) });
  const res = await handleRazliki(req, () => repo, NOW);
  return { status: res.status, body: await res.json() as Row };
}
const submit = (counterpart: string, cargoId: string, o: Row = {}) => ({ action: "report_submit",
  report: Object.assign({ direction: "between_stores", store_name: "Търговище", counterpart, document_number: "1", doc_date: "2026-12-16", general_comment: "", photos: [], transfer_cargo_id: cargoId }, o),
  lines: [{ material_code: "1", material_name: "Душ", quantity: 2, quantity_received: 1, difference_category: "undelivered" }] });
const msg = async (repo: ChainRepo, b: Row) => { const r = await call(repo, b); return [r.status, r.body.message]; };
const linkOf = (repo: ChainRepo, i: number) => [repo.submitted[i].report.counterpart, repo.submitted[i].report.transfer_id, repo.submitted[i].report.transfer_cargo_id];

Deno.test("1 прехвърляне: изпращачът е първото звено (Сливен), не прехвърлящият (Раднево); бланката — по последния товар", async () => {
  const repo = new ChainRepo();
  eq(await msg(repo, submit("Раднево", C(11))), [400, "Прехвърленият товар е тръгнал от Сливен — изпращачът е Сливен, не Раднево"], "прехвърлящият обект — отказ");
  eq(repo.submitted.length, 0, "нищо не е записано след отказа");
  eq((await call(repo, submit("Сливен", C(11)))).status, 200, "първото звено — прието");
  eq(linkOf(repo, 0), ["Сливен", T(2), C(11)], "transfer_id / transfer_cargo_id — на последния товар");
});

Deno.test("2 прехвърляния: loaded_at_store на първото звено (Враца) пред from_store (Кърджали); и двата прехвърлящи — отказ", async () => {
  const repo = new ChainRepo();
  for (const cp of ["Сливен", "Раднево", "Кърджали"]) {
    eq((await call(repo, submit(cp, C(22)))).status, 400, "отказ за " + cp);
  }
  eq(await msg(repo, submit("Кърджали", C(22))), [400, "Прехвърленият товар е тръгнал от Враца — изпращачът е Враца, не Кърджали"], "текстът");
  eq((await call(repo, submit("Враца", C(22)))).status, 200, "Враца — прието");
  eq(linkOf(repo, 0), ["Враца", T(5), C(22)], "последният товар");
  eq(repo.submitted.length, 1, "само едно записано");
});

Deno.test("получателят — по последния товар (звено за друг обект → 400 преди веригата)", async () => {
  const repo = new ChainRepo();
  eq(await msg(repo, submit("Кърджали", C(21))), [400, "Товарът не е за Търговище"], "C21 е за Сливен");
  eq(await msg(repo, submit("Сливен", C(31))), [400, "Товарът не е за Търговище"], "кръгът за друг обект — пак 400 по получателя");
  eq(repo.submitted.length, 0, "нищо");
});

Deno.test("кръг, липсващо звено, липсващ превоз на първото звено → 409, без запис", async () => {
  const repo = new ChainRepo();
  eq(await msg(repo, submit("Сливен", C(30))), [409, "Веригата на прехвърления товар се затваря в кръг — разликата не може да се върже към товара"], "кръг");
  eq(await msg(repo, submit("Сливен", C(40))), [409, "Звено от веригата на прехвърления товар липсва в Трансфери — разликата не може да се върже към товара"], "липсващо звено");
  eq((await call(repo, submit("Сливен", C(42)))).status, 409, "липсващ превоз на първото звено");
  eq(repo.submitted.length, 0, "нищо не е записано");
  eq(repo.cargoReads.length < 40, true, "кръгът не върти безкрайно (" + repo.cargoReads.length + " четения)");
});

Deno.test("таван: 10 прехвърляния — прието; 11 — 409", async () => {
  const repo = new ChainRepo();
  eq((await call(repo, submit("Сливен", C(110)))).status, 200, "10 прехвърляния");
  eq(linkOf(repo, 0), ["Сливен", T(2), C(110)], "последният товар");
  eq(await msg(repo, submit("Сливен", C(111))), [409, "Веригата на прехвърления товар е по-дълга от 10 прехвърляния — разликата не може да се върже към товара"], "11 прехвърляния");
  eq(repo.submitted.length, 1, "само първото");
});

Deno.test("първото звено от склад → 400 (не е „Между обекти“), без запис", async () => {
  const repo = new ChainRepo();
  eq(await msg(repo, submit("Раднево", C(51))), [400, "Прехвърленият товар е тръгнал от Логистичен склад Добрич — не е обект (склад / ЦО)"], "склад");
  eq(repo.submitted.length, 0, "нищо");
});

Deno.test("обикновен товар — без промяна: прекият изпращач, без дочитане на верига", async () => {
  const repo = new ChainRepo();
  eq(await msg(repo, submit("Раднево", C(1))), [400, "Изпращачът на товара е Сливен, не Раднево"], "друг изпращач — старият текст");
  eq((await call(repo, submit("Сливен", C(1)))).status, 200, "прекият изпращач");
  eq(linkOf(repo, 0), ["Сливен", T(1), C(1)], "бланката");
  eq(repo.cargoReads, [C(1), C(1)], "само самият товар — без верига");
});
