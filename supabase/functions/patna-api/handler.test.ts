// deno test supabase/functions/patna-api/handler.test.ts --allow-env
//
// Пропуск, права (собственик / patna_viewers; admin и accounting без запис — не),
// save_day (затваря предишния ден, подаден месец, км назад), edit / delete /
// submit / reopen, ocr_km (Gemini е фалшив fetch — истинският не се вика), fill_gap (точните км, ден в дупката), застъпване при edit_day, дупки между записите, сборове, бележката.
// can_view_all в my; report — driver_name, без неактивни без записи, с активни без записи.
// set_home_city (собственик, дължина), top_destinations (ред, лимит, 90 дни, друг формат), повторите на ocr_km.
// add_vehicle / stop_vehicle (29.12.2026): право, чужд номер, повторно добавяне, лимит, нормализация, краен км, постоянна кола.
// Базата е в паметта (fakeRepo); saveDay в нея повтаря само ЗАПИСА на rpc
// patna_save_day; fillGap — записа на patna_fill_gap. Самият SQL не се проверява тук.
import { AUTO_BY, destination, type Entry, handlePatna, type Month, needMonth, normPlate, type Repo, type User, type Vehicle } from "./handler.ts";
import { signSession } from "../_shared/session.ts";
import { OCR_BACKUP, OCR_MODEL, ocrUrl, parseKm, readOdometer } from "./ocr.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "p".repeat(48));
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-" + "k".repeat(40));

function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + ": " + x + " ≠ " + y);
}
const NOW = Date.parse("2026-12-24T10:00:00Z");
const USERS: Record<string, User> = {
  own: { id: "own", email: "own@t.bg", role: "accounting", active: true },
  other: { id: "other", email: "other@t.bg", role: "accounting", active: true },   // регионален, НЕ е в patna_viewers
  viewer: { id: "viewer", email: "viewer@t.bg", role: "accounting", active: true },
  admin: { id: "admin", email: "admin@t.bg", role: "admin", active: true },
  boss: { id: "boss", email: "boss@t.bg", role: "admin", active: true },   // admin И в patna_viewers
  gone: { id: "gone", email: "own@t.bg", role: "admin", active: false },
};
type E = Partial<Entry> & { day: string; start_km: number };
type Seed = { entries?: E[]; months?: [number, string][] };

function world(seed: Seed = {}) {
  let seq = 100;
  const vehicles: Vehicle[] = [
    { id: 1, plate: "CB0001AA", make: "Тест", user_email: "own@t.bg", active: true, home_city: "Хасково", temporary: false },
    { id: 2, plate: "CB0002AA", make: null, user_email: "other@t.bg", active: true, home_city: null, temporary: false },
    { id: 3, plate: "ВРЕМЕННА", make: null, user_email: "own@t.bg", active: false, home_city: null, temporary: false },
  ];
  const st = {
    entries: (seed.entries || []).map((e, i): Entry => ({ id: i + 1, vehicle_id: 1, user_email: "own@t.bg", end_km: null, route: null, note: null, ...e })),
    months: (seed.months || []).map(([vehicle_id, month]): Month => ({ vehicle_id, month, submitted_at: "x", submitted_by: "own@t.bg" })),
    saves: 0, writes: 0, fills: 0,
  };
  const byDay = (a: Entry, b: Entry) => a.day < b.day ? -1 : 1;
  const P = <T>(v: T) => Promise.resolve(structuredClone(v));
  const last = (id: number, day: string | null) =>
    st.entries.filter((e) => e.vehicle_id === id && (day === null || e.day < day)).sort(byDay).pop() || null;
  const repo: Repo = {
    getUser: (id) => P(USERS[id] || null),
    isViewer: (email) => P(["viewer@t.bg", "boss@t.bg"].includes(email)),
    names: (emails) => P([{ email: "own@t.bg", display_name: "Иван Собственик" }, { email: "viewer@t.bg", display_name: "Друг" }].filter((x) => emails.includes(x.email))),
    vehicles: (email) => P(vehicles.filter((v) => email === null || v.user_email === email)),
    vehicle: (id) => P(vehicles.find((v) => v.id === id) || null),
    entries: (id, from, to) => P(st.entries.filter((e) => (id === null || e.vehicle_id === id) && e.day >= from && e.day < to).sort(byDay)),
    lastBefore: (id, day) => P(last(id, day)),
    firstAfter: (id, day) => P(st.entries.filter((e) => e.vehicle_id === id && e.day > day).sort(byDay)[0] || null),
    entry: (id) => P(st.entries.find((e) => e.id === id) || null),
    months: (m) => P(st.months.filter((x) => x.month === m)),
    isSubmitted: (id, m) => P(st.months.some((x) => x.vehicle_id === id && x.month === m)),
    saveDay: (d) => {
      st.saves++;
      if (st.entries.some((e) => e.vehicle_id === d.vehicle_id && e.day === d.day)) return P({ blocked: "exists" });
      const p = last(d.vehicle_id, d.day);
      let closed_day: string | null = null;
      if (p && p.end_km === null && p.note !== "смяна на кола") { p.end_km = d.start_km; closed_day = p.day; }
      const entry: Entry = { id: ++seq, end_km: null, note: null, ...d };
      st.entries.push(entry);
      return P({ entry, closed_day });
    },
    fillGap: (d) => {
      st.fills++;
      if (st.entries.some((e) => e.vehicle_id === d.vehicle_id && e.day === d.day)) return P({ blocked: "exists" });
      const entry: Entry = { id: ++seq, note: null, ...d };
      st.entries.push(entry);
      return P({ entry });
    },
    setHomeCity: (id, city) => { st.writes++; const v = vehicles.find((x) => x.id === id); if (v) v.home_city = city; return P(!!v); },
    addVehicle: (user_email, plate, make) => {
      if (vehicles.some((v) => v.plate === plate && v.user_email === user_email)) return P(null);
      st.writes++; const v: Vehicle = { id: ++seq, plate, make, user_email, active: true, home_city: null, temporary: true };
      vehicles.push(v); return P(v);
    },
    setVehicle: (id, patch) => { st.writes++; const v = vehicles.find((x) => x.id === id); return P(v ? Object.assign(v, patch) : null); },
    updateEntry: (id, patch) => { st.writes++; const e = st.entries.find((x) => x.id === id); return P(e ? Object.assign(e, patch) : null); },
    deleteEntry: (id) => { st.writes++; const n = st.entries.length; st.entries = st.entries.filter((e) => e.id !== id); return P(st.entries.length < n); },
    submitMonth: (vehicle_id, month, submitted_by) => {
      if (st.months.some((x) => x.vehicle_id === vehicle_id && x.month === month)) return P(null);
      const m = { vehicle_id, month, submitted_at: "x", submitted_by }; st.months.push(m); return P(m);
    },
    reopenMonth: (id, m) => { const n = st.months.length; st.months = st.months.filter((x) => !(x.vehicle_id === id && x.month === m)); return P(st.months.length < n); },
  };
  return { st, repo, vehicles };
}
type W = ReturnType<typeof world>;
// deno-lint-ignore no-explicit-any
async function call(w: W, who: string, body: Record<string, unknown>): Promise<{ status: number; d: any }> {
  const session = await signSession({ uid: who, role: "admin", email: "fake@t.bg" }, NOW / 1000);
  const r = await handlePatna(new Request("http://x", { method: "POST", body: JSON.stringify({ ...body, session }) }), () => w.repo, NOW);
  return { status: r.status, d: await r.json() };
}
// Отказ: статус + reason + текст на български.
// deno-lint-ignore no-explicit-any
function refused(r: { status: number; d: any }, status: number, reason: string, msg: string) {
  eq([r.status, r.d.ok, r.d.reason], [status, false, reason], msg + " — " + r.d.error);
  if (!/[а-я]/i.test(r.d.error || "")) throw new Error(msg + ": няма текст на български");
}

Deno.test("без пропуск → 401 и базата не се отваря; нито service ключ, нито observe отварят", async () => {
  let opened = 0;
  const go = async (session: unknown, headers: Record<string, string> = {}) => {
    const r = await handlePatna(new Request("http://x", { method: "POST", headers, body: JSON.stringify({ action: "my", session }) }),
      () => { opened++; return world().repo; }, NOW);
    eq([r.status, (await r.json()).reason], [401, "session_expired"], "отказ");
  };
  await go(undefined); await go("abc.def");
  await go(await signSession({ uid: "own", role: "admin", email: "x" }, NOW / 1000 - 13 * 3600));
  await go(undefined, { Authorization: "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") });
  Deno.env.set("CALLER_CHECK", "observe");
  try { await go(undefined); } finally { Deno.env.delete("CALLER_CHECK"); }
  eq(opened, 0, "базата е отворена без пропуск");
});

Deno.test("неактивен акаунт → 403; ролята в пропуска не важи (в базата е accounting)", async () => {
  refused(await call(world(), "gone", { action: "my" }), 403, "forbidden", "неактивен");
  refused(await call(world(), "other", { action: "report", month: "2026-12", role: "admin" }), 403, "forbidden", "роля от тялото/пропуска");
});

Deno.test("my: само моите коли, неактивната — с active:false; последният км", async () => {
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100, end_km: 150 }, { day: "2026-12-02", start_km: 150 }] });
  const r = await call(w, "own", { action: "my" });
  eq(r.d.vehicles.map((v: Vehicle & { last_km: number; last_day: string }) => [v.id, v.active, v.last_km, v.last_day]), [[1, true, 150, "2026-12-02"], [3, false, null, null]], "коли");
  eq((await call(w, "other", { action: "my" })).d.vehicles[0].last_km, null, "кола без записи");
});

Deno.test("auto_closed: само месецът, заключен от patna-monthly; заключен → без промени; reopen_month (admin) го отваря", async () => {
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100, end_km: 150 }], months: [[1, "2026-12-01"], [2, "2026-12-01"]] });
  w.st.months[0].submitted_by = AUTO_BY;
  const flags = async () => (await call(w, "viewer", { action: "report", month: "2026-12" })).d.vehicles.map((v: Record<string, unknown>) => [v.submitted, v.auto_closed]);
  eq(await flags(), [[true, true], [true, false]], "report");
  eq((await call(w, "own", { action: "list", vehicle_id: 1, month: "2026-12" })).d.auto_closed, true, "list");
  refused(await call(w, "own", { action: "edit_day", id: 1, note: "x" }), 409, "month_submitted", "редакция");
  refused(await call(w, "own", { action: "submit_month", vehicle_id: 1, month: "2026-12" }), 409, "month_submitted", "подаване");
  refused(await call(w, "own", { action: "reopen_month", vehicle_id: 1, month: "2026-12" }), 403, "forbidden", "собственик");
  eq((await call(w, "admin", { action: "reopen_month", vehicle_id: 1, month: "2026-12" })).d.reopened, "2026-12", "admin");
  eq(await flags(), [[false, false], [true, false]], "отворен");
});

Deno.test("set_home_city: собственикът записва, my го връща; чужда кола и лоша дължина → отказ без запис", async () => {
  const w = world(), set = (city: unknown, who = "own") => call(w, who, { action: "set_home_city", vehicle_id: 1, city });
  eq((await call(w, "own", { action: "my" })).d.vehicles.map((v: Vehicle) => v.home_city), ["Хасково", null], "преди");
  for (const who of ["other", "viewer", "admin"]) refused(await set("Троян", who), 403, "forbidden", who);
  for (const city of ["", "   ", "x".repeat(81), undefined, null, 5, ["Троян"]]) refused(await set(city), 400, "bad_request", String(city).slice(0, 10));
  refused(await call(w, "own", { action: "set_home_city", vehicle_id: 99, city: "Троян" }), 404, "not_found", "няма кола");
  eq(w.st.writes, 0, "без запис");
  eq((await set("  Стара   Загора ")).d, { ok: true, vehicle_id: 1, home_city: "Стара Загора" }, "отговор");
  eq((await call(w, "own", { action: "my" })).d.vehicles[0].home_city, "Стара Загора", "след");
  eq([(await set("x")).status, (await set("x".repeat(80))).status], [200, 200], "1 и 80 знака");
});

Deno.test("top_destinations: по брой, до 4, само 90 дни и само „А - Б - А“; по кола", async () => {
  const r = (day: string, route: string | null, vehicle_id = 1): E => ({ day, start_km: 1, end_km: 1, route, vehicle_id });
  const w = world({ entries: [
    r("2026-09-25", "А - Старо - А"), r("2026-09-24", "А - Троян - А"),     // 90 дни назад — влиза; 91 — не
    r("2026-12-01", "А - Едно - А"), r("2026-12-02", "А – Кърджали – А"), r("2026-12-03", "А - Кърджали -А"), r("2026-12-04", "А - кърджали - а"),
    r("2026-12-05", "А - Раднево - А"), r("2026-12-06", "А - Раднево - А"), r("2026-12-07", "А - Пето - А"), r("2026-12-24", "А - Днес - А"),
    r("2026-12-08", "А - Троян"), r("2026-12-09", "А - Троян - Б"), r("2026-12-10", "А - Троян - Б - А"), r("2026-12-11", "Троян"), r("2026-12-12", null),
    r("2026-12-01", "А - Чужда - А", 2), r("2026-12-02", "А - Чужда - А", 2)] });
  const top = async () => (await call(w, "own", { action: "my" })).d.vehicles.map((v: { top_destinations: string[] }) => v.top_destinations);
  eq(await top(), [["кърджали", "Раднево", "Днес", "Пето"], []], "ред и лимит");
  w.st.entries = w.st.entries.filter((e) => e.day < "2026-10-01" || e.vehicle_id !== 1);
  eq(await top(), [["Старо"], []], "границата от 90 дни");
  eq(["А - Нови-пазар - А", "А-Б-А", "А -  - А", ""].map(destination), ["Нови-пазар", null, null, null], "разделителят");
});

Deno.test("чужда кола → отказ за всяко действие, без запис", async () => {
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100, end_km: 150 }] });
  const car = { vehicle_id: 1, month: "2026-12" };
  for (const b of [{ action: "list", ...car }, { action: "save_day", vehicle_id: 1, day: "2026-12-02", start_km: 200 },
    { action: "edit_day", id: 1, end_km: 160 }, { action: "delete_day", id: 1 }, { action: "submit_month", ...car }, { action: "reopen_month", ...car }]) {
    refused(await call(w, "other", b), 403, "forbidden", b.action);
  }
  // viewer чете, но не пише в чужда книжка — и когато е admin; admin без запис в списъка и не чете
  refused(await call(w, "admin", { action: "list", ...car }), 403, "forbidden", "admin list");
  for (const who of ["viewer", "boss", "admin"]) {
    if (who !== "admin") eq((await call(w, who, { action: "list", ...car })).status, 200, who + " list");
    refused(await call(w, who, { action: "save_day", vehicle_id: 1, day: "2026-12-02", start_km: 200 }), 403, "forbidden", who + " save_day");
    refused(await call(w, who, { action: "edit_day", id: 1, end_km: 160 }), 403, "forbidden", who + " edit_day");
  }
  eq([w.st.saves, w.st.writes, w.st.months.length], [0, 0, 0], "нещо е записано");
});

Deno.test("report: viewer — да, и admin от списъка; admin и accounting без запис в patna_viewers — не", async () => {
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100, end_km: 150 }, { day: "2026-12-02", start_km: 150, end_km: 180 },
    { vehicle_id: 2, day: "2026-12-01", start_km: 10, end_km: 15 }, { day: "2027-01-01", start_km: 180, end_km: 999 }], months: [[2, "2026-12-01"]] });
  for (const who of ["viewer", "boss"]) {
    const r = await call(w, who, { action: "report", month: "2026-12" });
    eq(r.d.vehicles.map((v: { vehicle: Vehicle; rows: unknown[]; total_km: number; submitted: boolean }) => [v.vehicle.id, v.rows.length, v.total_km, v.submitted]),
      [[1, 2, 80, false], [2, 1, 5, true]], who);
  }
  refused(await call(w, "other", { action: "report", month: "2026-12" }), 403, "forbidden", "accounting без запис");
  refused(await call(w, "admin", { action: "report", month: "2026-12" }), 403, "forbidden", "admin без запис");
  refused(await call(w, "own", { action: "report", month: "2026-12" }), 403, "forbidden", "собственик");
});

Deno.test("my: can_view_all — viewer да, и без кола; admin без запис, собственик и accounting не", async () => {
  const got = [];
  for (const who of ["viewer", "boss", "admin", "own", "other"]) {
    const { d } = await call(world(), who, { action: "my" });
    got.push([who, d.can_view_all, d.vehicles.length]);
  }
  eq(got, [["viewer", true, 0], ["boss", true, 0], ["admin", false, 0], ["own", false, 2], ["other", false, 1]], "право");
});

Deno.test("report: driver_name; активна без записи — с 0 км; неактивна — само в месец със записи", async () => {
  const w = world({ entries: [{ vehicle_id: 3, day: "2026-11-30", start_km: 10, end_km: 30 }, { day: "2026-11-30", start_km: 50, end_km: 90 }] });
  const rep = async (month: string) => (await call(w, "viewer", { action: "report", month })).d.vehicles.map(
    (v: { vehicle: Vehicle; driver_name: string | null; rows: unknown[]; total_km: number; warnings: unknown[] }) =>
      [v.vehicle.id, v.driver_name, v.rows.length, v.total_km, v.warnings.length]);
  eq(await rep("2026-12"), [[1, "Иван Собственик", 0, 0, 0], [2, null, 0, 0, 0]], "без записи");
  eq(await rep("2026-11"), [[1, "Иван Собственик", 1, 40, 0], [3, "Иван Собственик", 1, 20, 0], [2, null, 0, 0, 0]], "неактивна със записи; колите на един човек са една до друга");
});

Deno.test("list: km_driven по ред, общо = сумата, отворен ден = null", async () => {
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100, end_km: 150 }, { day: "2026-12-02", start_km: 150, end_km: 187 },
    { day: "2026-12-03", start_km: 187 }] });
  const { d } = await call(w, "own", { action: "list", vehicle_id: 1, month: "2026-12" });
  eq(d.rows.map((r: { km_driven: number }) => r.km_driven), [50, 37, null], "km_driven");
  eq([d.total_km, d.warnings.length, d.submitted], [87, 0, false], "общо / без дупки / неподаден");
});

Deno.test("дупки: точният брой км и дни; през границата на месеца; „смяна на кола“ не е дупка", async () => {
  const w = world({ entries: [{ day: "2026-11-30", start_km: 50, end_km: 90 }, { day: "2026-12-01", start_km: 100, end_km: 150 },
    { day: "2026-12-04", start_km: 162, end_km: 170 }, { day: "2026-12-05", start_km: 170, note: "смяна на кола" }, { day: "2026-12-09", start_km: 400, end_km: 410 },
    { vehicle_id: 2, day: "2026-12-02", start_km: 9000, end_km: 9001 }] });
  const { d } = await call(w, "own", { action: "list", vehicle_id: 1, month: "2026-12" });
  eq(d.warnings.map((x: { km: number; text: string }) => [x.km, x.text]), [[10, "10 км без записан курс между 30.11 и 01.12"],
    [12, "12 км без записан курс между 01.12 и 04.12"]], "дупки");
});

Deno.test("save_day: затваря предишния ден с новия начален км", async () => {
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100 }] });
  const r = await call(w, "own", { action: "save_day", vehicle_id: 1, day: "2026-12-02", start_km: 140, route: "  София – Враца " });
  eq([r.status, r.d.closed_day, r.d.closed_km, r.d.entry.route, r.d.entry.user_email], [200, "2026-12-01", 40, "София – Враца", "own@t.bg"], "отговор");
  eq(w.st.entries.map((e) => [e.day, e.start_km, e.end_km]), [["2026-12-01", 100, 140], ["2026-12-02", 140, null]], "редове");
  refused(await call(w, "own", { action: "save_day", vehicle_id: 1, day: "2026-12-02", start_km: 150 }), 409, "exists", "същият ден втори път");
});

Deno.test("save_day: по-малък км от последния → отказ, без запис; равен — минава", async () => {
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100, end_km: 150 }] });
  refused(await call(w, "own", { action: "save_day", vehicle_id: 1, day: "2026-12-02", start_km: 149 }), 400, "km_too_low", "149 < 150");
  eq(w.st.saves, 0, "без запис");
  eq((await call(w, "own", { action: "save_day", vehicle_id: 1, day: "2026-12-02", start_km: 150 })).status, 200, "150");
});

Deno.test("save_day: минал ден с км над следващия запис → „Застъпва“, без запис; равен и по-малък — минават", async () => {
  const mk = () => world({ entries: [{ day: "2026-12-20", start_km: 100, end_km: 150 }, { day: "2026-12-22", start_km: 160 }, { vehicle_id: 2, day: "2026-12-23", start_km: 5 }] });
  const day = { action: "save_day", vehicle_id: 1, day: "2026-12-21" };
  const w = mk(), r = await call(w, "own", { ...day, start_km: 161 });
  refused(r, 409, "overlap", "161 > 160");
  eq([r.d.error, w.st.saves, w.st.entries.length], ["Застъпва 22.12", 0, 3], "текст, без запис");
  for (const start_km of [160, 155]) eq((await call(mk(), "own", { ...day, start_km })).status, 200, String(start_km));
  eq((await call(w, "own", { ...day, day: "2026-12-24", start_km: 900 })).status, 200, "без следващ запис; друга кола не се гледа");
});

Deno.test("save_day: подаден месец → отказ; отворен последен ден в заключен предишен месец → попълва се само крайният му км; „смяна на кола“ — не", async () => {
  const day = { action: "save_day", vehicle_id: 1, day: "2026-12-02", start_km: 200 };
  const a = world({ months: [[1, "2026-12-01"]] });
  refused(await call(a, "own", day), 409, "month_submitted", "подаден месец");
  const b = world({ entries: [{ day: "2026-11-30", start_km: 100 }], months: [[1, "2026-11-01"]] });
  const was = structuredClone(b.st.entries[0]), r = await call(b, "own", day);
  eq([r.status, r.d.closed_day, r.d.closed_km, a.st.saves, b.st.writes], [200, "2026-11-30", 100, 0, 0], "минава, без друг запис");
  eq([b.st.entries[0], b.st.months.length], [{ ...was, end_km: 200 }, 1], "само end_km; месецът остава заключен");
  refused(await call(b, "own", { ...day, day: "2026-11-29" }), 409, "month_submitted", "нов ден в заключения месец");
  refused(await call(b, "own", { action: "edit_day", id: 1, end_km: 201 }), 409, "month_submitted", "редакция в заключения месец");
  b.repo.saveDay = () => Promise.resolve({ blocked: "prev_submitted", last_day: "2026-11-30" });
  refused(await call(b, "own", { ...day, day: "2026-12-03" }), 409, "prev_month_submitted", "rpc-то преди миграцията");
  const c = world({ entries: [{ day: "2026-11-30", start_km: 100, note: "смяна на кола" }], months: [[1, "2026-11-01"]] });
  eq([(await call(c, "own", day)).status, c.st.entries[0].end_km], [200, null], "смяна на кола");
});

Deno.test("save_day: невалиден вход и бъдещ ден → 400; отказ от rpc под заключване → същият текст, не 200", async () => {
  const w = world();
  for (const x of [{ start_km: 0 }, { start_km: 1.5 }, { start_km: "200" }, { day: "2026-02-30" }, { day: "2026-12-25" }, { vehicle_id: "1" }, { route: "x".repeat(501) }]) {
    refused(await call(w, "own", { action: "save_day", vehicle_id: 1, day: "2026-12-02", start_km: 200, ...x }), 400, "bad_request", JSON.stringify(x).slice(0, 40));
  }
  eq(w.st.saves, 0, "без запис");
  w.repo.saveDay = () => Promise.resolve({ blocked: "submitted" });
  refused(await call(w, "own", { action: "save_day", vehicle_id: 1, day: "2026-12-02", start_km: 200 }), 409, "month_submitted", "rpc");
});

Deno.test("edit_day: end < start → отказ; бележката се записва и чете; неподадено поле не се пипа", async () => {
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100, route: "Плевен" }] });
  refused(await call(w, "own", { action: "edit_day", id: 1, end_km: 99 }), 400, "bad_request", "99 < 100");
  eq(w.st.writes, 0, "без запис");
  eq((await call(w, "own", { action: "edit_day", id: 1, end_km: 100, note: "възстановен ред" })).status, 200, "равен км");
  refused(await call(w, "own", { action: "edit_day", id: 1, start_km: 101 }), 400, "bad_request", "start над записания end");
  const { d } = await call(w, "own", { action: "list", vehicle_id: 1, month: "2026-12" });
  eq([d.rows[0].note, d.rows[0].route, d.rows[0].end_km], ["възстановен ред", "Плевен", 100], "ред");
});

Deno.test("edit_day / delete_day: подаден месец → отказ; иначе се трие", async () => {
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100, end_km: 120 }], months: [[1, "2026-12-01"]] });
  refused(await call(w, "own", { action: "edit_day", id: 1, end_km: 130 }), 409, "month_submitted", "edit");
  refused(await call(w, "own", { action: "delete_day", id: 1 }), 409, "month_submitted", "delete");
  eq(w.st.writes, 0, "без запис");
  w.st.months = [];
  eq([(await call(w, "own", { action: "delete_day", id: 1 })).status, w.st.entries.length], [200, 0], "изтрит");
  refused(await call(w, "own", { action: "delete_day", id: 1 }), 404, "not_found", "втори път");
});

Deno.test("submit_month: отворен ден → отказ с датата; „смяна на кола“ минава; втори път → отказ", async () => {
  const b = { action: "submit_month", vehicle_id: 1, month: "2026-12" };
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100, end_km: 120 }, { day: "2026-12-03", start_km: 120 }] });
  const r = await call(w, "own", b);
  refused(r, 409, "open_day", "отворен ден");
  eq([r.d.error, w.st.months.length], ["Попълни крайния км за 03.12", 0], "текст");
  w.st.entries[1].note = "смяна на кола";
  eq([(await call(w, "own", b)).status, w.st.months.map((m) => [m.month, m.submitted_by])], [200, [["2026-12-01", "own@t.bg"]]], "подаден");
  refused(await call(w, "own", b), 409, "month_submitted", "втори път");
});

Deno.test("reopen_month: само admin — и собственикът не може", async () => {
  const b = { action: "reopen_month", vehicle_id: 1, month: "2026-12" };
  const w = world({ months: [[1, "2026-12-01"]] });
  refused(await call(w, "own", b), 403, "forbidden", "собственик");
  refused(await call(w, "viewer", b), 403, "forbidden", "viewer");
  eq([(await call(w, "admin", b)).status, w.st.months.length], [200, 0], "admin");
  refused(await call(w, "admin", b), 409, "not_submitted", "не е подаден");
});

const GAP: E[] = [{ day: "2026-11-28", start_km: 50, end_km: 100 }, { day: "2026-12-04", start_km: 162, end_km: 170 }];
const fill = (x: Record<string, unknown> = {}) => ({ action: "fill_gap", vehicle_id: 1, day: "2026-12-02", start_km: 100, end_km: 162, route: " Хасково ", ...x });

Deno.test("fill_gap: точните км → един нов ред, съседите не се пипат, дупката изчезва", async () => {
  const w = world({ entries: GAP });
  const list = { action: "list", vehicle_id: 1, month: "2026-12" };
  const g = (await call(w, "own", list)).d.warnings;
  eq(g.map((x: Record<string, unknown>) => [x.from_day, x.to_day, x.start_km, x.end_km]), [["2026-11-28", "2026-12-04", 100, 162]], "дупката носи км за бутона");
  const r = await call(w, "own", fill());
  eq([r.status, r.d.entry.start_km, r.d.entry.end_km, r.d.entry.route, r.d.entry.user_email], [200, 100, 162, "Хасково", "own@t.bg"], "отговор");
  eq(w.st.entries.map((e) => [e.day, e.start_km, e.end_km]), [["2026-11-28", 50, 100], ["2026-12-04", 162, 170], ["2026-12-02", 100, 162]], "редове");
  eq((await call(w, "own", list)).d.warnings.length, 0, "без дупка");
  refused(await call(w, "own", fill()), 409, "exists", "втори път"); eq(w.st.entries.length, 3, "един запис");
});

Deno.test("fill_gap: грешни км, ден извън дупката, бъдещ ден, чужда кола, подаден месец → отказ без запис", async () => {
  const w = world({ entries: GAP });
  for (const x of [{ start_km: 101 }, { start_km: 99 }, { end_km: 161 }, { end_km: 163 }]) {
    const r = await call(w, "own", fill(x));
    refused(r, 400, "gap_km", JSON.stringify(x));
    if (!r.d.error.includes("от 100 до 162")) throw new Error("не казва верните км: " + r.d.error);
  }
  for (const day of ["2026-11-27", "2026-11-28", "2026-12-04", "2026-12-05"]) {
    refused(await call(w, "own", fill({ day })), 409, "no_gap", day);
  }
  refused(await call(w, "own", fill({ start_km: 162, end_km: 100 })), 400, "bad_request", "край под началото");
  refused(await call(w, "own", fill({ day: "2026-12-25" })), 400, "bad_request", "бъдещ ден");
  refused(await call(w, "own", fill({ end_km: undefined })), 400, "bad_request", "без краен км");
  for (const who of ["other", "viewer", "admin"]) refused(await call(w, who, fill()), 403, "forbidden", who);
  w.st.months = [{ vehicle_id: 1, month: "2026-12-01", submitted_at: "x", submitted_by: "x" }];
  refused(await call(w, "own", fill()), 409, "month_submitted", "подаден месец");
  eq([w.st.fills, w.st.entries.length], [0, 2], "нещо е записано");
  const open = world({ entries: [{ day: "2026-11-28", start_km: 100, note: "смяна на кола" }, GAP[1]] });
  refused(await call(open, "own", fill()), 409, "no_gap", "предишният е без краен км");
  w.st.months = [];
  w.repo.fillGap = () => Promise.resolve({ blocked: "gap_km", start_km: 100, end_km: 162 });
  refused(await call(w, "own", fill()), 400, "gap_km", "отказ под заключване");
  w.repo.fillGap = () => Promise.resolve({ blocked: "submitted" });
  refused(await call(w, "own", fill()), 409, "month_submitted", "отказ под заключване — месец");
});

Deno.test("edit_day: застъпване със съседите → отказ с деня; равно и дупка → минават; друга кола не се гледа", async () => {
  const w = world({ entries: [{ day: "2026-12-01", start_km: 100, end_km: 150 }, { day: "2026-12-03", start_km: 150, end_km: 180 },
    { day: "2026-12-05", start_km: 180 }, { vehicle_id: 2, day: "2026-12-02", start_km: 9000, end_km: 9001 }, { vehicle_id: 2, day: "2026-12-04", start_km: 5, end_km: 6 }] });
  const edit = (x: Record<string, unknown>) => call(w, "own", { action: "edit_day", id: 2, ...x });
  const a = await edit({ start_km: 149 }), b = await edit({ end_km: 181 }), c = await edit({ start_km: 181, end_km: null });
  refused(a, 409, "overlap", "начало"); refused(b, 409, "overlap", "край"); refused(c, 409, "overlap", "отворен ред над следващия");
  eq([a.d.error, b.d.error, c.d.error, w.st.writes], ["Застъпва 01.12", "Застъпва 05.12", "Застъпва 05.12", 0], "текст, без запис");
  eq([(await edit({ start_km: 155, end_km: 170 })).status, (await edit({ start_km: 150, end_km: 180 })).status], [200, 200], "дупка / равно");
  // заварено застъпване не спира бележка и маршрут
  w.st.entries[0].end_km = 160;
  eq((await edit({ start_km: 150, end_km: 180, route: "Троян", note: "б" })).status, 200, "без промяна на км");
});

Deno.test("непознато действие → 400; грешка от базата → 500 с текст, не мълчание; месец през годината", async () => {
  refused(await call(world(), "own", { action: "import_raw" }), 400, "bad_action", "непознато");
  const w = world(); w.repo.vehicles = () => Promise.reject(new Error("boom"));
  const orig = console.error; console.error = () => {};
  try { refused(await call(w, "own", { action: "my" }), 500, "internal", "база"); } finally { console.error = orig; }
  eq([needMonth("2026-12"), needMonth("2026-09").next], [{ first: "2026-12-01", next: "2027-01-01" }, "2026-10-01"], "needMonth");
});

// ── ocr_km ────────────────────────────────────────────────────────────────
const KEY = "AIza-taen-klyuch";
const IMG = "/9j/" + "A".repeat(40);
const OCR = { action: "ocr_km", vehicle_id: 1, image: IMG };
type Reply = string | number | Error | "hang";
// Фалшив Gemini: reply — текст, статус, хвърлена грешка или "hang" (чака, докато го прекъснат);
// масив — по един отговор на заявка, последният се повтаря. Връща и заявките, и записаното в лога.
async function gemini(replies: Reply | Reply[], fn: (sent: { url: string; init: RequestInit }[], log: string[]) => Promise<void>, key: string | null = KEY, finishReason = "STOP") {
  const real = globalThis.fetch, err = console.error, out = console.log, sent: { url: string; init: RequestInit }[] = [], log: string[] = [];
  if (key) Deno.env.set("GEMINI_API_KEY", key); else Deno.env.delete("GEMINI_API_KEY");
  console.error = console.log = (...a: unknown[]) => { log.push(a.map((x) => x instanceof Error ? x.stack || x.message : String(x)).join(" ")); };
  globalThis.fetch = ((url: string, init: RequestInit) => {
    const reply = Array.isArray(replies) ? replies[Math.min(sent.length, replies.length - 1)] : replies;
    sent.push({ url: String(url), init });
    if (reply === "hang") return new Promise((_, rej) => init.signal!.addEventListener("abort", () => rej(init.signal!.reason)));
    if (reply instanceof Error) return Promise.reject(reply);
    if (typeof reply === "number") return Promise.resolve(new Response("bad key " + KEY, { status: reply }));
    return Promise.resolve(Response.json({ candidates: [{ finishReason, content: { parts: [{ text: "мисъл 999999", thought: true }, { text: reply }] } }] }));
  }) as typeof fetch;
  try { await fn(sent, log); } finally { globalThis.fetch = real; console.error = err; console.log = out; Deno.env.delete("GEMINI_API_KEY"); }
}
const kmWorld = () => world({ entries: [{ day: "2026-12-01", start_km: 9000, end_km: 10000 }] });

Deno.test("ocr_km без пропуск → 401; Gemini не се вика", () => gemini("10100", async (sent) => {
  const r = await handlePatna(new Request("http://x", { method: "POST", body: JSON.stringify(OCR) }), () => kmWorld().repo, NOW);
  eq([r.status, (await r.json()).ok, sent.length], [401, false, 0], "без пропуск");
}));

Deno.test("ocr_km: чужда кола (и за viewer / admin) и неактивна → отказ; Gemini не се вика", () => gemini("10100", async (sent) => {
  for (const who of ["other", "viewer", "admin"]) refused(await call(kmWorld(), who, OCR), 403, "forbidden", who);
  refused(await call(kmWorld(), "own", { ...OCR, vehicle_id: 3 }), 403, "forbidden", "неактивна");
  eq(sent.length, 0, "Gemini е извикан");
}));

Deno.test("ocr_km без тайната → „не е настроено“; Gemini не се вика", () => gemini("10100", async (sent) => {
  const r = await call(kmWorld(), "own", OCR);
  refused(r, 503, "ocr_not_configured", "без тайна");
  eq([r.d.error, sent.length], ["Разпознаването не е настроено", 0], "текст");
}, null));

Deno.test("ocr_km: голяма, празна или чужда по вид снимка → отказ; точно на лимита минава", () => gemini("10100", async (sent) => {
  const max = 1.5 * 1024 * 1024, big = (n: number) => "/9j/" + "A".repeat(n - 4);
  const r = await call(kmWorld(), "own", { ...OCR, image: big(max + 1) });
  refused(r, 413, "image_too_large", "голяма"); eq(r.d.error, "Снимката е твърде голяма", "текст");
  for (const image of [undefined, "", 5, "iVBORw0KGgo=", "data:image/jpeg;base64," + IMG, IMG + "<"]) refused(await call(kmWorld(), "own", { ...OCR, image }), 400, "bad_request", String(image));
  eq(sent.length, 0, "Gemini е извикан");
  eq((await call(kmWorld(), "own", { ...OCR, image: big(max) })).status, 200, "на лимита");
}));

Deno.test("ocr_km: заявката към Gemini; успех; нищо не се записва; ключът не е в отговора", () => gemini(" 10 100 km\n", async (sent, log) => {
  const w = kmWorld(), r = await call(w, "own", OCR);
  eq(r.d, { ok: true, km: 10100, last_km: 10000, warning: null, model: OCR_MODEL }, "отговор");
  eq([w.st.saves, w.st.writes, w.st.fills], [0, 0, 0], "записи");
  eq(log, ["patna-api ocr: gemini-3.8-flash, опит 1: разчетено"], "лог");
  const b = JSON.parse(String(sent[0].init.body));
  eq([sent.length, sent[0].url, sent[0].url.includes(KEY), new Headers(sent[0].init.headers).get("x-goog-api-key")], [1, ocrUrl(OCR_MODEL), false, KEY], "адрес и ключ");
  eq(b.contents[0].parts, [{ inlineData: { mimeType: "image/jpeg", data: IMG } }, { text: "This is a car odometer. Reply ONLY with the total km reading as digits." }], "снимка и подсказка");
  eq(b.generationConfig.temperature, 0, "температура");
}));

Deno.test("ocr_km: warning — точно на границите", async () => {
  const LOW = "По-малко от последния записан км", HIGH = "Много над последния км — провери";
  for (const [t, want] of [["9999", LOW], ["10000", null], ["12000", null], ["12001", HIGH]] as [string, string | null][]) {
    await gemini(t, async () => { eq((await call(kmWorld(), "own", OCR)).d.warning, want, t); });
  }
  await gemini("5", async () => { eq((await call(world(), "own", OCR)).d, { ok: true, km: 5, last_km: null, warning: null, model: OCR_MODEL }, "кола без записи"); });
});

Deno.test("ocr_km: без цифри, отказ (400 / 403) или прекъсване → „Не успях…“ веднага, без повтор; ключът не е в отговора и в лога", async () => {
  for (const reply of ["I cannot read this image", "", "0", "99999999", 400, 403, new TypeError("failed " + KEY)]) {
    await gemini(reply, async (sent, log) => {
      const r = await call(kmWorld(), "own", OCR);
      refused(r, 502, "ocr_failed", String(reply)); eq(r.d.error, "Не успях да разчета — въведи на ръка", "текст");
      eq([sent.length, JSON.stringify(r.d).includes(KEY), log.join().includes(KEY)], [1, false, false], "ключът е изтекъл: " + reply);
    });
  }
});

// Моделите по ред на заявките.
const models = (sent: { url: string }[]) => sent.map((s) => [OCR_MODEL, OCR_BACKUP].find((m) => s.url === ocrUrl(m)) || s.url);
const clean = (r: { d: unknown }, log: string[]) => eq([JSON.stringify(r.d).includes(KEY), log.join().includes(KEY), log.join().includes(IMG)], [false, false, false], "ключ или снимка в отговора / лога");

Deno.test("ocr_km: 503 → повтор след ~1 сек със същия модел → успех", async () => {
  for (const code of [503, 429, 500, 504]) {
    await gemini([code, "10100"], async (sent, log) => {
      const t0 = Date.now(), r = await call(kmWorld(), "own", OCR);
      eq(r.d, { ok: true, km: 10100, last_km: 10000, warning: null, model: OCR_MODEL }, "отговор " + code);
      eq([models(sent), Date.now() - t0 >= 900], [[OCR_MODEL, OCR_MODEL], true], "заявки и изчакване " + code);
      eq(log, ["patna-api ocr: gemini-3.8-flash, опит 1: Gemini HTTP " + code, "patna-api ocr: gemini-3.8-flash, опит 2: разчетено"], "лог " + code);
      clean(r, log);
    });
  }
});

Deno.test("ocr_km: 503, 503 → резервният модел → успех; model и логът казват кой", () => gemini([503, 503, "10100"], async (sent, log) => {
  const r = await call(kmWorld(), "own", OCR);
  eq(r.d, { ok: true, km: 10100, last_km: 10000, warning: null, model: OCR_BACKUP }, "отговор");
  eq(models(sent), [OCR_MODEL, OCR_MODEL, OCR_BACKUP], "заявки");
  eq(log[2], "patna-api ocr: gemini-3.5-flash-lite, опит 3: разчетено", "лог");
  clean(r, log);
}));

Deno.test("ocr_km: три пъти 503 → „временно недостъпно“, точно 3 заявки", () => gemini(503, async (sent, log) => {
  const r = await call(kmWorld(), "own", OCR);
  refused(r, 503, "ocr_unavailable", "недостъпно");
  eq(r.d.error, "Разпознаването е временно недостъпно — опитай пак след минута или въведи на ръка", "текст");
  eq([models(sent), log.length], [[OCR_MODEL, OCR_MODEL, OCR_BACKUP], 3], "заявки");
  clean(r, log);
}));

Deno.test("ocr_km: 503, после 403 или отговор без число → спира, без резервния", async () => {
  for (const second of [403, "няма"]) {
    await gemini([503, second], async (sent) => {
      refused(await call(kmWorld(), "own", OCR), 502, "ocr_failed", String(second));
      eq(sent.length, 2, "заявки " + second);
    });
  }
});

Deno.test("readOdometer: основният виси → прекъсва се и остава време за резервния; виси ли и той → busy в общия лимит", async () => {
  const T = { total: 600, backup: 400, wait: 10, retryMin: 60 };
  await gemini(["hang", "10100"], async (sent) => {
    const t0 = Date.now();
    eq([await readOdometer(IMG, KEY, T), models(sent)], [{ km: 10100, model: OCR_BACKUP }, [OCR_MODEL, OCR_BACKUP]], "без повтор — няма време");
    const ms = Date.now() - t0;
    eq(ms < 500, true, "за резервния не е останало време: " + ms);
  });
  await gemini("hang", async (sent) => {
    const t0 = Date.now();
    eq([await readOdometer(IMG, KEY, T), sent.length], ["busy", 2], "висят и двата");
    const ms = Date.now() - t0;
    eq(ms >= 500 && ms < 1500, true, "общо време " + ms);
  });
});

Deno.test("ocr_km: отрязан отговор (MAX_TOKENS) → „Не успях…“, не половин число", () => gemini("1010", async () => {
  refused(await call(world(), "own", OCR), 502, "ocr_failed", "отрязан");
}, KEY, "MAX_TOKENS"));

Deno.test("parseKm: едно число, с разделители; два реда или изречение → null", () => {
  eq(["123456", "123 456 km", "123,456", "123.456 км", "123456.7", "123,456.7"].map(parseKm), [123456, 123456, 123456, 123456, 123456, 123456], "приема");
  eq(["", "km", "12 34", "123456\n789", "The reading is 123456", "-5", "0"].map(parseKm), [null, null, null, null, null, null, null], "отказва");
});

Deno.test("normPlate: кирилица, малки букви, интервали и тирета", () => {
  eq(["св 1234 ах", "CB-1234-AX", "авекмнорстух1", " cb–1234 ax "].map(normPlate), ["CB1234AX", "CB1234AX", "ABEKMHOPCTYX1", "CB1234AX"], "номер");
});

Deno.test("add_vehicle: временна, моя, активна; невалиден номер и човек без кола → отказ без запис", async () => {
  const w = world(), r = await call(w, "own", { action: "add_vehicle", plate: "св 1234-ах", make: " Опел " });
  eq([r.status, r.d.reactivated, r.d.vehicle.plate, r.d.vehicle.make, r.d.vehicle.user_email, r.d.vehicle.active, r.d.vehicle.temporary, r.d.vehicle.last_km, r.d.vehicle.open_day],
    [200, false, "CB1234AX", "Опел", "own@t.bg", true, true, null, null], "нова");
  eq((await call(w, "own", { action: "save_day", vehicle_id: r.d.vehicle.id, day: "2026-12-24", start_km: 500 })).status, 200, "записва се");
  const n = w.st.writes;
  for (const plate of [undefined, "", " - ", "ЖЩ1234", "CB12345678AB", "ABCD", "C1", 5]) refused(await call(w, "own", { action: "add_vehicle", plate }), 400, "bad_request", "номер " + plate);
  refused(await call(w, "own", { action: "add_vehicle", plate: "CB7777AA", make: "м".repeat(61) }), 400, "bad_request", "марка");
  refused(await call(w, "viewer", { action: "add_vehicle", plate: "CB7777AA" }), 403, "forbidden", "без кола");
  eq(w.st.writes, n, "без запис");
});

Deno.test("add_vehicle: чужд номер → отделен ред и отделна верига; моят ред на другия не се пипа", async () => {
  const w = world({ entries: [{ vehicle_id: 2, day: "2026-12-20", start_km: 9000, end_km: 9100 }] }), other = structuredClone(w.vehicles[1]);
  const r = await call(w, "own", { action: "add_vehicle", plate: "CB0002AA" });
  eq([r.status, r.d.vehicle.id !== 2, r.d.vehicle.last_km, w.vehicles[1]], [200, true, null, other], "нов ред");
  eq((await call(w, "own", { action: "save_day", vehicle_id: r.d.vehicle.id, day: "2026-12-21", start_km: 50 })).status, 200, "своя верига");
  refused(await call(w, "other", { action: "stop_vehicle", vehicle_id: r.d.vehicle.id }), 403, "forbidden", "другият не я спира");
});

Deno.test("add_vehicle: същият номер — активна → отказ; спряна → старият ред; стара постоянна → временна", async () => {
  const w = world();
  refused(await call(w, "own", { action: "add_vehicle", plate: "СВ0001АА" }), 409, "exists", "своята постоянна");
  const id = (await call(w, "own", { action: "add_vehicle", plate: "CB1234AX", make: "Опел" })).d.vehicle.id;
  refused(await call(w, "own", { action: "add_vehicle", plate: "CB1234AX" }), 409, "exists", "вече активна");
  eq((await call(w, "own", { action: "stop_vehicle", vehicle_id: id })).d.vehicle.active, false, "спряна");
  const n = w.vehicles.length, r = await call(w, "own", { action: "add_vehicle", plate: "cb 1234 ax" });
  eq([r.d.reactivated, r.d.vehicle.id, r.d.vehicle.active, r.d.vehicle.make, w.vehicles.length], [true, id, true, "Опел", n], "същият ред, марката остава");
  w.vehicles[2].plate = "CB0003AA";
  const o = await call(w, "own", { action: "add_vehicle", plate: "CB0003AA" });
  eq([o.d.vehicle.id, o.d.vehicle.active, o.d.vehicle.temporary, w.vehicles.length], [3, true, true, n], "стара постоянна");
  w.repo.addVehicle = () => Promise.resolve(null);
  await call(w, "own", { action: "stop_vehicle", vehicle_id: 3 });
  refused(await call(w, "own", { action: "add_vehicle", plate: "CB8888AA" }), 409, "exists", "индексът е отказал");
});

Deno.test("add_vehicle: трета активна временна → отказ с двата номера, и при активиране на стара; след спиране — може", async () => {
  const w = world(), add = (plate: string) => call(w, "own", { action: "add_vehicle", plate });
  const a = (await add("CB1111AA")).d.vehicle.id; await add("CB2222AA");
  const r = await add("CB3333AA"); refused(r, 409, "temp_limit", "трета");
  if (!/CB1111AA, CB2222AA/.test(r.d.error)) throw new Error("няма номерата: " + r.d.error);
  w.vehicles[2].plate = "CB0003AA"; refused(await add("CB0003AA"), 409, "temp_limit", "стара");
  eq((await call(w, "other", { action: "add_vehicle", plate: "CB3333AA" })).status, 200, "лимитът е на човек");
  await call(w, "own", { action: "stop_vehicle", vehicle_id: a });
  eq((await add("CB3333AA")).status, 200, "след спиране");
});

Deno.test("stop_vehicle: постоянна, чужда и вече спряна → отказ; отворен последен ден иска краен км", async () => {
  const w = world();
  refused(await call(w, "own", { action: "stop_vehicle", vehicle_id: 1 }), 403, "forbidden", "постоянна");
  refused(await call(w, "admin", { action: "stop_vehicle", vehicle_id: 1 }), 403, "forbidden", "чужда");
  const id = (await call(w, "own", { action: "add_vehicle", plate: "CB1234AX" })).d.vehicle.id, stop = (end_km?: unknown) => call(w, "own", { action: "stop_vehicle", vehicle_id: id, end_km });
  await call(w, "own", { action: "save_day", vehicle_id: id, day: "2026-12-20", start_km: 100 });
  await call(w, "own", { action: "save_day", vehicle_id: id, day: "2026-12-21", start_km: 180 });
  eq((await call(w, "own", { action: "my" })).d.vehicles.find((v: Vehicle) => v.id === id).open_day, "2026-12-21", "open_day");
  refused(await stop(), 409, "open_day", "без краен км"); refused(await stop(170), 400, "bad_request", "назад"); refused(await stop("190"), 400, "bad_request", "текст");
  eq([w.vehicles.find((v) => v.id === id)!.active, w.st.entries[1].end_km], [true, null], "нищо не е записано");
  w.st.months.push({ vehicle_id: id, month: "2026-12-01", submitted_at: "x", submitted_by: AUTO_BY });   // и в заключен месец
  const r = await stop(230);
  eq([r.status, r.d.vehicle.active, r.d.vehicle.last_km, r.d.vehicle.open_day, w.st.entries.map((e) => [e.start_km, e.end_km])], [200, false, 230, null, [[100, 180], [180, 230]]], "спряна");
  refused(await stop(240), 409, "stopped", "втори път");
});

Deno.test("спряна временна: редактира се и се подава; „смяна на кола“ не иска краен км", async () => {
  const w = world(), id = (await call(w, "own", { action: "add_vehicle", plate: "CB1234AX" })).d.vehicle.id;
  w.st.entries.push({ id: 50, vehicle_id: id, user_email: "own@t.bg", day: "2026-12-20", start_km: 100, end_km: null, route: null, note: "смяна на кола" });
  eq((await call(w, "own", { action: "stop_vehicle", vehicle_id: id })).status, 200, "смяна на кола");
  eq((await call(w, "own", { action: "edit_day", id: 50, end_km: 140 })).status, 200, "редакция");
  eq((await call(w, "own", { action: "submit_month", vehicle_id: id, month: "2026-12" })).status, 200, "подаване");
  refused(await call(w, "own", { action: "edit_day", id: 50, end_km: 150 }), 409, "month_submitted", "след подаването");
});

Deno.test("report: временната е до другите коли на човека; без нито един запис до края на месеца я няма", async () => {
  const w = world(), id = (await call(w, "own", { action: "add_vehicle", plate: "CB1234AX" })).d.vehicle.id;
  const ids = async (month = "2026-12") => (await call(w, "viewer", { action: "report", month })).d.vehicles.map((v: { vehicle: Vehicle }) => v.vehicle.id);
  eq(await ids(), [1, 2], "без записи");
  await call(w, "own", { action: "save_day", vehicle_id: id, day: "2026-12-02", start_km: 100 });
  eq([await ids(), await ids("2026-11"), await ids("2027-01")], [[1, id, 2], [1, 2], [1, id, 2]], "ред и месеци");
});
