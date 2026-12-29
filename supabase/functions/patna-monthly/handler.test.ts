// deno test supabase/functions/patna-monthly/ --allow-env
//
// Заключване само на неподадените (активни и неактивни със записи); затваряне на последния ден; отчетът = сумите по колите; Excel (през истински
// .xlsx и обратно) — листове, колони, ОБЩО с формула; напомняне само до неподалите; второ
// пускане; провал при пращане → без маркер; тест → нищо не се пише; кой вика и кога.
// Базата и пощата са в паметта; repo.ts — в repo.test.ts. Кронът и SMTP не се проверяват тук.
//
// МУТАЦИИ (26.12.2026; чистият код — зелен): 38, всички падат, оцелели няма — тук, в repo.test.ts, в
// patna-api/handler.test.ts, tests/patna-monthly-sync.test.js и tests/patna-schema.test.js (SQL). От заданието:
// заключва и подадените; remind и до подалите; второ писмо при повторно пускане; Excel без ОБЩО; save_day пипа и друго
// в заключен месец; кола без записи се заключва / получава напомняне. „Заключва и подадените“ първо оцеля — базата отказва второ подаване; тестът вече гледа опитите.
import * as X from "npm:xlsx@0.18.5";
import { cronWindow, handleMonthly, type Mail, type MonthlyRepo, type Override, prevMonth, type Topic } from "./handler.ts";
import { AUTO_BY, type Entry, type Month, type User, type Vehicle } from "../patna-api/handler.ts";
import { signSession } from "../_shared/session.ts";

const SERVICE = "service-" + "k".repeat(40);
Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "p".repeat(48));
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", SERVICE);
Deno.env.delete("CRON_KEY"); Deno.env.delete("CALLER_CHECK");
console.error = () => {}; console.warn = () => {};

function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + ": " + x + " ≠ " + y);
}
const has = (s: string, part: string, msg: string) => { if (!s.includes(part)) throw new Error(msg + ": няма „" + part + "“ в " + s); };
const T10 = Date.parse("2027-01-10T07:00:05Z"), T1 = Date.parse("2027-01-01T07:00:05Z"), T5 = Date.parse("2027-01-05T07:00:05Z");
const LID = "lidia@t.bg";

function world() {
  const car = (id: number, plate: string, user_email: string | null, active = true, temporary = false): Vehicle => ({ id, plate, make: "Марка", user_email, active, home_city: null, temporary });
  const e = (id: number, vehicle_id: number, day: string, start_km: number, end_km: number | null, route: string | null = "А - Б - А"): Entry =>
    ({ id, vehicle_id, user_email: "x", day, start_km, end_km, route, note: null });
  const st = {
    // 1 — подадена; 2 — неподадена, с дупка и отворен ден; 3 — активна без записи в месеца; 4 — неактивна със записи; 5 — неактивна, само със стари записи; 6 — без собственик; 7 — активна, още незапочнала: първият ѝ запис е след месеца
    cars: [car(1, "CB0001AA", "Ani@t.bg"), car(2, "CB0002AA", "boris@t.bg"), car(3, "CB0003AA", "vera@t.bg"), car(4, "CB0004AA", "boris@t.bg", false),
      car(5, "CB0005AA", "vera@t.bg", false), car(6, "CB0006AA", null), car(7, "CB0007AA", "galya@t.bg")],
    entries: [e(1, 1, "2026-12-01", 100, 150), e(2, 1, "2026-12-02", 150, 250), e(3, 2, "2026-11-28", 900, 1000), e(4, 2, "2026-12-03", 1040, 1100),
      e(5, 2, "2026-12-30", 1100, null), e(6, 4, "2026-12-05", 10, 17), e(7, 1, "2027-01-02", 250, 999),
      e(20, 3, "2026-11-02", 5, 9), e(21, 6, "2026-10-02", 5, 9), e(22, 7, "2027-01-01", 70, 90), e(23, 5, "2026-08-02", 5, 9)],
    months: [{ vehicle_id: 1, month: "2026-12-01", submitted_at: "2027-01-03T08:00:00Z", submitted_by: "ani@t.bg" }] as Month[],
    topics: { patna_monthly: { key: "patna_monthly", active: true, test_email: null }, patna_remind: { key: "patna_remind", active: true, test_email: null } } as Record<string, Topic>,
    over: { patna_monthly: [{ user_email: LID, mode: "include", channel: "email" }], patna_remind: [] } as Record<string, Override[]>,
    active: ["ani@t.bg", "boris@t.bg", "vera@t.bg", "galya@t.bg", LID, "two@t.bg"],
    closes: [] as number[][], log: [] as string[], mails: [] as Mail[], status: [] as [string, string, number, boolean][], locks: 0, tries: [] as number[], asked: [] as string[],
    fails: (_m: Mail): boolean | "throw" => false,
  };
  const P = <T>(v: T) => Promise.resolve(structuredClone(v));
  const users: Record<string, User> = { admin: { id: "admin", email: "admin@t.bg", role: "admin", active: true }, filev: { id: "filev", email: "filev@t.bg", role: "admin", active: true }, off: { id: "off", email: "off@t.bg", role: "admin", active: false }, acc: { id: "acc", email: LID, role: "accounting", active: true } };
  const byDay = (a: Entry, b: Entry) => a.day < b.day ? -1 : 1;
  const repo: MonthlyRepo = {
    getUser: (id) => P(users[id] || null),
    isViewer: (email) => { st.asked.push(email); return P(["admin@t.bg", "off@t.bg", LID].includes(email)); },
    vehicles: () => P(st.cars),
    entries: (id, from, to) => P(st.entries.filter((x) => (id === null || x.vehicle_id === id) && x.day >= from && x.day < to).sort(byDay)),
    months: (m) => P(st.months.filter((x) => x.month === m)),
    lastBefore: (id, day) => P(st.entries.filter((x) => x.vehicle_id === id && (day === null || x.day < day)).sort(byDay).pop() || null),
    firstAfter: (id, day) => P(st.entries.filter((x) => x.vehicle_id === id && x.day > day).sort(byDay)[0] || null),
    closeDay: (id, km) => { st.closes.push([id, km, st.locks]); const x = st.entries.find((e) => e.id === id && e.end_km === null); if (x) x.end_km = km; return P(!!x); },
    names: (emails) => P([{ email: "ani@t.bg", display_name: "Ани <А>" }, { email: "boris@t.bg", display_name: "Борис" }].filter((x) => emails.includes(x.email))),
    submitMonth: (vehicle_id, month, submitted_by) => {
      st.tries.push(vehicle_id);
      if (st.months.some((x) => x.vehicle_id === vehicle_id && x.month === month)) return P(null);
      const m = { vehicle_id, month, submitted_by, submitted_at: "2027-01-10T07:00:05Z" };
      st.locks++; st.months.push(m); return P(m);
    },
    topic: (k) => P(st.topics[k] || null),
    overrides: (k) => P(st.over[k] || []),
    activeEmails: (l) => P(st.active.filter((x) => l.includes(x))),
    logged: (t, refs) => P(refs.filter((r) => st.log.includes(t + "|" + r))),
    reserve: (t, r) => { const k = t + "|" + r; if (st.log.includes(k)) return P(false); st.log.push(k); return P(true); },
    release: (t, r) => { st.log = st.log.filter((x) => x !== t + "|" + r); return P(undefined); },
    status: (t, text, n, ran) => { st.status.push([t, text, n, ran]); return P(undefined); },
    send: (m) => { const f = st.fails(m); if (f === "throw") return Promise.reject(new Error("мрежа")); if (f) return P(false); st.mails.push(m); return P(true); },
  };
  return { st, repo };
}
type W = ReturnType<typeof world>;
const CRON: Record<string, string> = { Authorization: "Bearer public-key" }, SVC = { Authorization: "Bearer " + SERVICE };
// deno-lint-ignore no-explicit-any
async function call(w: W, body: Record<string, unknown>, now: number, opt: { headers?: Record<string, string>; who?: string } = {}): Promise<{ status: number; d: any }> {
  const session = opt.who ? { session: await signSession({ uid: opt.who, role: "admin", email: "fake@t.bg" }, now / 1000) } : {};
  const r = await handleMonthly(new Request("http://x", { method: "POST", headers: opt.headers || CRON, body: JSON.stringify({ ...body, ...session }) }), () => w.repo, X, now);
  return { status: r.status, d: await r.json() };
}
const REPORT = { mode: "report" }, REMIND = { mode: "remind" };
const book = (m: Mail) => X.read(m.attachments![0].content, { type: "base64", cellNF: true, cellFormula: true });
// deno-lint-ignore no-explicit-any
const aoa = (wb: any, name: string) => X.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "" }) as unknown[][];

Deno.test("report: заключва неподадените — активните и неактивната със записи — после праща само до Лидия", async () => {
  const w = world(), r = await call(w, REPORT, T10);
  eq([r.status, r.d.ok, r.d.month, r.d.sent, r.d.locked], [200, true, "2026-12", 1, 4], "отговор");
  eq(w.st.months.map((m) => [m.vehicle_id, m.month, m.submitted_by]), [[1, "2026-12-01", "ani@t.bg"], [2, "2026-12-01", AUTO_BY], [3, "2026-12-01", AUTO_BY], [4, "2026-12-01", AUTO_BY], [6, "2026-12-01", AUTO_BY]], "заключени");
  eq(w.st.months[0].submitted_at, "2027-01-03T08:00:00Z", "подаденият не е пипнат");
  eq(w.st.tries, [2, 3, 4, 6], "подадената дори не се опитва");
  eq(w.st.mails.map((m) => m.to), [LID], "получател");
  eq(w.st.log, ["patna_monthly|2026-12:" + LID], "маркер");
  eq(w.st.status, [["patna_monthly", "ok: 1 писма, 0 неуспешни, 0 вече пратени, заключени 4 (2026-12)", 1, true]], "статус на темата");
  if (JSON.stringify(r.d).includes("@")) throw new Error("адрес в отговора");
});

Deno.test("report: последният ден без краен км се затваря с първия запис след месеца, преди заключването; друго не се пипа", async () => {
  const add = (w: W) => { w.st.entries.push({ ...w.st.entries[4], id: 8, day: "2027-01-08", start_km: 1300 }, { ...w.st.entries[4], id: 9, day: "2027-01-04", start_km: 1180, end_km: 1300 }); return w; };
  const w = add(world()), before = structuredClone(w.st.entries), r = await call(w, REPORT, T10);
  eq([r.d.closed, r.d.locked, w.st.closes], [1, 4, [[5, 1180, 0]]], "един ред, преди първото заключване");
  before[4].end_km = 1180; eq(w.st.entries, before, "само end_km на този ред");
  has(w.st.mails[0].html, "140", "км с последния ден"); has(w.st.status[0][1], "затворени дни 1", "статус");
  if (w.st.mails[0].html.includes("без краен км")) throw new Error("писмото още го показва отворен");
  eq(aoa(book(w.st.mails[0]), "CB0002AA")[4].slice(1, 4), [1100, 1180, 80], "редът в Excel");

  const t = add(world()); await call(t, { mode: "report", test: true, month: "2026-12" }, T10, { who: "admin" });
  eq([t.st.closes.length, t.st.entries[4].end_km, aoa(book(t.st.mails[0]), "CB0002AA")[4].slice(1, 4)], [0, null, [1100, 1180, 80]], "тест: само в писмото");

  // Без следващ запис, „смяна на кола“, отворен ден по средата, следващ с по-малък км, подадена кола → не се пипа.
  const cases: [string, (w: W) => void][] = [["без следващ", () => {}], ["смяна на кола", (x) => { add(x); x.st.entries[4].note = "смяна на кола"; }],
    ["по средата", (x) => { add(x); x.st.entries[3].end_km = null; x.st.entries[4].end_km = 1150; }],
    ["по-малък км", (x) => { add(x); x.st.entries.find((e) => e.id === 9)!.start_km = 1099; }],
    ["подадена", (x) => { add(x); x.st.months.push({ vehicle_id: 2, month: "2026-12-01", submitted_at: "2027-01-02T08:00:00Z", submitted_by: "b" }); }]];
  for (const [name, f] of cases) { const x = world(); f(x); eq([(await call(x, REPORT, T10)).d.closed, x.st.closes.length], [0, 0], name); }
});

Deno.test("report: темата и таблицата в писмото = сумите по колите", async () => {
  const w = world(); await call(w, REPORT, T10);
  const m = w.st.mails[0], rows = [...m.html.matchAll(/<tr>(.*?)<\/tr>/g)].map((x) => [...x[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((c) => c[1].replace(/<\/?b>/g, "")).join("|")).filter(Boolean);
  eq(m.subject, "Пътни книжки — декември 2026", "тема");
  eq(rows, ["CB0001AA|Ани &lt;А&gt;|150|2|0|Подаден 03.01", "CB0002AA|Борис|60|2|40|Заключен автоматично", "CB0004AA|Борис|7|1|0|Заключен автоматично",
    "CB0003AA|—|0|0|0|Заключен автоматично", "CB0006AA|—|0|0|0|Заключен автоматично", "ОБЩО|217|5|40|"], "редове");
  has(m.html, "CB0002AA: без краен км за 30.12", "отворен ден");
});

Deno.test("report: Excel — листовете, колоните и ОБЩО с формула, като в „Справка“", async () => {
  const w = world(); await call(w, REPORT, T10);
  const m = w.st.mails[0], wb = book(m);
  eq(m.attachments!.map((a) => a.filename), ["Пътни книжки 12.2026.xlsx"], "файл");
  eq(wb.SheetNames, ["Обобщение", "CB0001AA", "CB0002AA", "CB0004AA", "CB0003AA", "CB0006AA"], "листове");
  const s = aoa(wb, "Обобщение");
  eq(s[0], ["Кола", "Марка", "Шофьор", "Км", "Дни", "Дупки (км)", "Подаден"], "колони на обобщението");
  eq(s[2], ["CB0002AA", "Марка", "Борис", 60, 2, 40, "Заключен автоматично на 10.01.2027"], "заключена кола");
  eq(s[3][6], "Заключен автоматично на 10.01.2027", "неактивна със записи");
  eq(s[6].slice(0, 6), ["ОБЩО", "", "", 217, 5, 40], "ОБЩО");
  eq(["D7", "E7", "F7"].map((c) => wb.Sheets["Обобщение"][c].f), ["SUM(D2:D6)", "SUM(E2:E6)", "SUM(F2:F6)"], "формулите на ОБЩО");
  const c = aoa(wb, "CB0001AA");
  eq(c[2], ["Дата", "Начален км", "Краен км", "Изминати км", "Маршрут", "Бележка"], "колони на колата");
  eq([c[5][0], c[5][3], wb.Sheets["CB0001AA"].D6.f, wb.Sheets["CB0001AA"].A4.w], ["ОБЩО", 150, "SUM(D4:D5)", "01.12.2026"], "ОБЩО на колата и датата");
  eq(aoa(wb, "CB0002AA")[1][0], "Заключен автоматично на 10.01.2027", "надписът в листа");
});

Deno.test("report: второ пускане — нито писмо, нито заключване, дори admin да е отворил месец", async () => {
  const w = world(); await call(w, REPORT, T10);
  w.st.months = w.st.months.filter((m) => m.vehicle_id !== 2);
  const r = await call(w, REPORT, T10 + 60000);
  eq([r.d.ok, r.d.sent, r.d.already, r.d.locked], [true, 0, 1, 0], "отговор");
  eq([w.st.mails.length, w.st.locks, w.st.months.some((m) => m.vehicle_id === 2)], [1, 4, false], "нищо ново");
});

Deno.test("report: провал при пращане (отказ и хвърлена грешка) → без маркер, статус ГРЕШКА; после тръгва", async () => {
  for (const how of [true, "throw"] as const) {
    const w = world(); w.st.fails = () => how;
    const r = await call(w, REPORT, T10);
    eq([r.status, r.d.ok, r.d.failed, w.st.log.length, w.st.mails.length], [502, false, 1, 0, 0], "провал " + how);
    has(w.st.status[0][1], "ГРЕШКА: 0 писма, 1 неуспешни", "статус"); eq(w.st.status[0][3], false, "last_run_at не се мени");
    w.st.fails = () => false;
    const r2 = await call(w, REPORT, T10 + 60000);
    eq([r2.d.sent, r2.d.locked, w.st.log.length, w.st.locks], [1, 0, 1, 4], "повторно пускане");
  }
});

Deno.test("report: двама получатели, единият не минава → повторно пускане праща само на него и не заключва", async () => {
  const w = world(); w.st.over.patna_monthly.push({ user_email: "Two@t.bg", mode: "include", channel: "both" });
  w.st.fails = (m) => m.to === "two@t.bg";
  eq((await call(w, REPORT, T10)).d.failed, 1, "единият");
  w.st.months = w.st.months.filter((m) => m.vehicle_id !== 3); w.st.fails = () => false;
  const r = await call(w, REPORT, T10);
  eq([r.d.sent, r.d.already, r.d.locked, w.st.mails.map((m) => m.to)], [1, 1, 0, [LID, "two@t.bg"]], "само липсващият");
});

Deno.test("report: без (активен) получател или без тема → грешка и нищо не е заключено; изключена тема → нищо", async () => {
  for (const f of [(w: W) => { w.st.over.patna_monthly = []; }, (w: W) => { w.st.active = []; }, (w: W) => { w.st.over.patna_monthly[0].mode = "exclude"; }, (w: W) => { delete w.st.topics.patna_monthly; }]) {
    const w = world(); f(w);
    const r = await call(w, REPORT, T10);
    eq([r.status, w.st.locks, w.st.mails.length], [500, 0, 0], "спряно"); has(w.st.status[0][1], "ГРЕШКА", "видимо");
  }
  const w = world(); w.st.topics.patna_monthly.active = false;
  eq([(await call(w, REPORT, T10)).d.skipped, w.st.locks, w.st.mails.length], ["темата е изключена", 0, 0], "изключена");
});

Deno.test("кола без нито един запис до края на месеца: без напомняне, без заключване, извън писмото и Excel-а; с първи запис в месеца — влиза", async () => {
  const seen = (w: W) => JSON.stringify([w.st.tries.includes(7), w.st.mails.some((m) => m.to === "galya@t.bg"), w.st.mails.some((m) => m.html.includes("CB0007AA")), w.st.mails.some((m) => m.attachments && book(m).SheetNames.includes("CB0007AA"))]);
  for (const first of [null, "2027-01-01", "2026-12-31"]) {
    const w = world(), yes = first === "2026-12-31";
    w.st.entries = w.st.entries.filter((e) => e.vehicle_id !== 7 || first);
    if (first) w.st.entries.find((e) => e.vehicle_id === 7)!.day = first;
    await call(w, REMIND, T1); await call(w, REPORT, T10);
    eq(seen(w), JSON.stringify([yes, yes, yes, yes]), "първи запис: " + first);
  }
  const t = world(); await call(t, { mode: "report", test: true, month: "2026-12" }, T10, { who: "admin" });
  eq(seen(t), "[false,false,false,false]", "тестовото писмо");
});

Deno.test("remind: само до собствениците на активни неподадени; км, дни, дупки, отворен ден, линк", async () => {
  const w = world(), r = await call(w, REMIND, T1);
  eq([r.status, r.d.sent, w.st.mails.map((m) => m.to), w.st.locks], [200, 2, ["boris@t.bg", "vera@t.bg"], 0], "получатели");
  const b = w.st.mails[0].html;
  eq(w.st.mails[0].subject, "Пътна книжка — подай декември 2026", "тема");
  for (const x of ["Прегледай и подай <b>декември 2026</b> до 9-о число", "60 км · 2 дни", "40 км между 28.11 и 03.12", "Без краен км: 30.12", "https://tenchotenev13-afk.github.io/patna-knizhka/"]) has(b, x, "писмо");
  if (b.includes("CB0004AA")) throw new Error("неактивна кола в напомнянето");
  has(w.st.mails[1].html, "Няма записи за месеца", "кола без записи");
});

Deno.test("remind: второ пускане в същия ден — нищо; на 5-о — пак до неподалите; подал междувременно — не", async () => {
  const w = world(); await call(w, REMIND, T1);
  eq([(await call(w, REMIND, T1 + 60000)).d.already, w.st.mails.length], [2, 2], "същият ден");
  w.st.months.push({ vehicle_id: 2, month: "2026-12-01", submitted_at: "x", submitted_by: "boris@t.bg" });
  await call(w, REMIND, T5);
  eq(w.st.mails.slice(2).map((m) => m.to), ["vera@t.bg"], "на 5-о");
});

Deno.test("remind: провал → без маркер, другият получава; неактивен и изключен човек → без писмо", async () => {
  const w = world(); w.st.fails = (m) => m.to === "boris@t.bg";
  const r = await call(w, REMIND, T1);
  eq([r.status, r.d.sent, r.d.failed, w.st.log], [502, 1, 1, ["patna_remind|2026-12:1:vera@t.bg"]], "провал");
  const x = world(); x.st.active = ["vera@t.bg"]; x.st.over.patna_remind = [{ user_email: "Vera@t.bg", mode: "exclude", channel: null }];
  eq([(await call(x, REMIND, T1)).d.sent, x.st.mails.length], [0, 0], "никой");
});

Deno.test("test: само admin, само до него, нищо не се пише; колите изглеждат заключени", async () => {
  const w = world(), now = Date.parse("2026-12-26T12:00:00Z"), before = JSON.stringify(w.st.months);
  const r = await call(w, { mode: "report", test: true, month: "2026-12" }, now, { who: "admin" });
  eq([r.status, r.d.test, r.d.month, w.st.mails.map((m) => m.to)], [200, true, "2026-12", ["admin@t.bg"]], "писмо");
  eq([JSON.stringify(w.st.months) === before, w.st.locks, w.st.log.length, w.st.status.length], [true, 0, 0, 0], "нищо не е записано");
  has(w.st.mails[0].subject, "(тест) Пътни книжки", "тема"); has(w.st.mails[0].html, "Заключен автоматично", "както ще изглежда"); has(w.st.mails[0].html, "нищо не е заключено", "надпис");
  await call(w, { mode: "remind", test: true, month: "2026-12" }, now, { who: "admin" });
  eq([w.st.mails.slice(1).map((m) => m.to), w.st.log.length], [["admin@t.bg", "admin@t.bg"], 0], "напомнянията");
  eq((await call(w, { mode: "report", test: true }, now, { who: "acc" })).status, 403, "accounting");
  eq((await call(w, { mode: "report", test: true }, T10, { headers: SVC })).status, 400, "service без човек");
});

Deno.test("test: admin извън patna_viewers → 403 и нищо не тръгва; кронът и истинският отчет не питат списъка", async () => {
  for (const mode of ["report", "remind"]) {
    for (const who of ["filev", "off", "acc"]) {   // извън списъка; неактивен от списъка; от списъка, но не admin
      const w = world(), before = structuredClone([w.st.months, w.st.entries]), r = await call(w, { mode, test: true, month: "2026-12" }, T10, { who });
      eq([r.status, r.d.reason, w.st.mails, w.st.log, w.st.status], [403, "forbidden", [], [], []], mode + " " + who);
      if (who === "filev") has(r.d.error, "виждат всички пътни книжки", "текст");
      eq([w.st.months, w.st.entries], before, "базата не е пипната");
    }
    const w = world(), r = await call(w, { mode, test: true, month: "2026-12" }, T10, { who: "admin" });
    eq([r.status, [...new Set(w.st.mails.map((m) => m.to))]], [200, ["admin@t.bg"]], mode + ": от списъка — само до него");
  }
  for (const opt of [{}, { headers: SVC }, { who: "filev" }]) {
    const w = world(), r = await call(w, REPORT, T10, opt);
    eq([r.status, r.d.locked, w.st.mails.map((m) => m.to), w.st.asked], [200, 4, [LID], []], "истинският отчет");
  }
  const w = world(); w.st.topics.patna_monthly.test_email = "filev@t.bg"; await call(w, REPORT, T10);
  eq([w.st.mails.map((m) => m.to), w.st.asked], [["filev@t.bg"], []], "test_email — както досега");
});

Deno.test("test_email на темата → писмото е само там, без заключване и без маркер", async () => {
  const w = world(); w.st.topics.patna_monthly.test_email = "proba@t.bg";
  await call(w, REPORT, T10);
  eq([w.st.mails.map((m) => m.to), w.st.locks, w.st.log.length], [["proba@t.bg"], 0, 0], "тестов режим");
  has(w.st.status[0][1], "(тест)", "статус");
});

Deno.test("кой вика: публичният ключ — само точното тяло, в деня и часа на крона; после базата не се отваря", async () => {
  const no = async (body: Record<string, unknown>, at: string, headers = CRON) => {
    let opened = 0;
    const r = await handleMonthly(new Request("http://x", { method: "POST", headers, body: JSON.stringify(body) }), () => { opened++; return world().repo; }, X, Date.parse(at));
    eq([r.status, opened], [401, 0], JSON.stringify(body) + " " + at);
  };
  await no(REPORT, "2027-01-10T06:00:00Z"); await no(REPORT, "2027-01-10T08:00:00Z"); await no(REPORT, "2027-01-11T07:00:00Z"); await no(REMIND, "2027-01-10T07:00:00Z");
  await no(REPORT, "2027-07-10T07:00:00Z"); await no({ mode: "report", test: true }, "2027-01-10T07:00:00Z"); await no({ mode: "report", month: "2026-01" }, "2027-01-10T07:00:00Z"); await no({}, "2027-01-10T07:00:00Z");
  await no({ mode: "report", session: "abc.def" }, "2027-01-10T07:00:00Z");
  Deno.env.set("CALLER_CHECK", "observe");
  try { await no(REPORT, "2027-01-12T07:00:00Z"); } finally { Deno.env.delete("CALLER_CHECK"); }
  Deno.env.set("CRON_KEY", "cron-tayna");
  try {
    await no(REPORT, "2027-01-10T07:00:00Z");
    eq((await call(world(), REPORT, T10, { headers: { "x-cron-key": "cron-tayna" } })).d.sent, 1, "със заглавката");
  } finally { Deno.env.delete("CRON_KEY"); }
  eq([cronWindow(REPORT, Date.parse("2027-07-10T06:00:00Z")), cronWindow(REMIND, T1), cronWindow(REMIND, T5)], [true, true, true], "лятно време, 1-во и 5-о");
});

Deno.test("извън дните: отчет преди 10-о и напомняне след 9-о → отказ без заключване; месец — само при тест", async () => {
  const w = world();
  eq([(await call(w, REPORT, T5, { who: "admin" })).status, (await call(w, REPORT, T5, { headers: SVC })).status, (await call(w, REMIND, T10, { who: "admin" })).status], [409, 409, 409], "дни");
  eq((await call(w, { mode: "report", month: "2026-01" }, T10, { who: "admin" })).status, 400, "месец");
  eq([w.st.locks, w.st.mails.length], [0, 0], "нищо");
  eq((await call(w, REPORT, T10 + 2 * 864e5, { who: "admin" })).d.sent, 1, "admin на 12-о след провал");
  eq([prevMonth("2027-01-10"), prevMonth("2027-10-01")], ["2026-12", "2027-09"], "минал месец");
});

Deno.test("временна кола: „(временна)“ в писмото, бележката, Excel и напомнянето; спряна със записи се напомня, без записи — не", async () => {
  const go = async (day: string | null, active: boolean, body: Record<string, unknown>, at: number) => {
    const w = world(); w.st.cars.push({ ...w.st.cars[0], id: 8, plate: "CB0002AA", user_email: "ani@t.bg", active, temporary: true });
    if (day) w.st.entries.push({ ...w.st.entries[4], id: 40, vehicle_id: 8, day, start_km: 500, end_km: null });
    await call(w, body, at); return w;
  };
  const w = await go("2026-12-10", false, REPORT, T10), m = w.st.mails[0], wb = book(m);
  has(m.html, "<b>CB0002AA (временна)</b>", "таблицата"); has(m.html, "<li>CB0002AA (временна): без краен км", "бележката"); has(m.html, "<b>CB0002AA</b>", "постоянната със същия номер");
  eq(wb.SheetNames.slice(1, 4), ["CB0001AA", "CB0002AA", "CB0002AA 2"], "листове: временната е до колата на човека");
  eq([aoa(wb, "Обобщение")[2][0], String(aoa(wb, "CB0002AA")[0][0]).split(" · ")[0]], ["CB0002AA (временна)", "CB0002AA (временна)"], "Excel");
  if (!w.st.tries.includes(8)) throw new Error("не е заключена");
  const got = async (day: string | null, active: boolean) => (await go(day, active, REMIND, T1)).st.mails.filter((x) => x.to === "ani@t.bg" && x.html.includes("CB0002AA (временна)")).length;
  eq([await got("2026-12-10", false), await got("2026-12-10", true), await got("2026-11-10", false), await got(null, true)], [1, 1, 0, 0], "напомняне");
  eq((await go(null, true, REPORT, T10)).st.tries.includes(8), false, "незапочнала не се заключва");
});
