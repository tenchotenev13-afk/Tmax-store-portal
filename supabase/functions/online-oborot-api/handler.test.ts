// supabase/functions/online-oborot-api/handler.test.ts
// deno test supabase/functions/online-oborot-api/handler.test.ts --allow-env
//
// Права (admin да, група да, accounting без група не, обект не, неактивен не,
// тялото не дава права), уикенд / бъдеще → 400, заета дата → 409, бял списък
// на полетата, празен оборот с бройки — да, updated_by от сесията.
//
// МУТАЦИИ (ръчно, 03.12.2026 — всяка проверена, че чупи поне един тест, после върната):
//   М1 canAccess: `u.active !== true` → `false` (неактивният минава)
//        → пада „неактивен admin → 403“.
//   М2 canAccess: махната проверката за група (само admin)
//        → пада „accounting с група online_oborot → 200“ и „група като низ“.
//   М3 dispatch save: махнат `if (isWeekend(date))` → пада „събота → 400 weekend“.
//   М4 needFields: махнат филтърът `extra` (бял списък) → пада „currency / date /
//        created_by в fields → 400“.
//   М5 writeFail: "conflict" → 400 вместо 409 → пада „заета дата → 409“.
//   М6 dispatch edit: `updated_by: name` → `updated_by: String(b.updated_by)`
//        → пада „updated_by е от сесията“.
import { handleOnlineOborot, canAccess, sofiaToday, isWeekend, ROW_CAP, type Repo, type Row, type User } from "./handler.ts";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "o".repeat(48));

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const NOW = Date.parse("2026-12-03T10:00:00Z");   // четвъртък
const ID = "b781c52b-bbeb-476a-bc9a-ac9d37e3f899";
const U = (over: Partial<User>): User => Object.assign(
  { id: "u1", email: "x@temax.bg", display_name: "Тест Тестов", role: "admin", active: true, notify_groups: [] }, over);
const FIELDS = { turnover: 1234.5, invoices: 10, ki_returns_cod: 1, refused_cod: 0, unconfirmed: 2, complaints: 0, note: "  ок  " };

type Calls = { insert: Row[]; update: { id: string; patch: Row }[]; list: unknown[][] };
function fakeRepo(user: User | null, opts: { insert?: unknown; existing?: Row | null; rows?: Row[] } = {}) {
  const calls: Calls = { insert: [], update: [], list: [] };
  const repo: Repo = {
    getUser: () => Promise.resolve(user),
    list: (from, to, cap) => { calls.list.push([from, to, cap]); return Promise.resolve(opts.rows || []); },
    getById: () => Promise.resolve(opts.existing === undefined ? { id: ID, date: "2026-12-01" } : opts.existing),
    insert: (row) => { calls.insert.push(row); return Promise.resolve((opts.insert ?? Object.assign({ id: ID }, row)) as Row); },
    update: (id, patch) => { calls.update.push({ id, patch }); return Promise.resolve(Object.assign({ id, date: "2026-12-01" }, patch)); },
  };
  return { repo, calls };
}
async function call(user: User | null, body: Row, opts = {}, now = NOW) {
  const f = fakeRepo(user, opts);
  const session = body.session === undefined ? await signSession({ uid: user ? user.id : "u0", role: user ? user.role : "x", email: "x@temax.bg" }, Math.floor(now / 1000)) : body.session;
  const req = new Request("http://x/online-oborot-api", { method: "POST", body: JSON.stringify(Object.assign({}, body, { session })) });
  const res = await handleOnlineOborot(req, () => f.repo, now);
  return { status: res.status, data: await res.json(), calls: f.calls };
}

// ── Пропуск ────────────────────────────────────────────────────────────────
Deno.test("без пропуск / с боклук → 401 session_expired, базата не се отваря", async () => {
  let opened = 0;
  for (const session of [null, "abc.def", ""]) {
    const req = new Request("http://x", { method: "POST", body: JSON.stringify({ action: "me", session }) });
    const res = await handleOnlineOborot(req, () => { opened++; return fakeRepo(U({})).repo; }, NOW);
    assert(res.status === 401, "статус " + res.status);
    assert((await res.json()).reason === "session_expired", "reason");
  }
  assert(opened === 0, "базата е отворена без пропуск");
});

// ── Права ──────────────────────────────────────────────────────────────────
Deno.test("права: admin да, група да, accounting без група не, обект не, неактивен не", async () => {
  assert((await call(U({ role: "admin" }), { action: "me" })).status === 200, "admin");
  const g = await call(U({ role: "accounting", notify_groups: ["co", "online_oborot"] }), { action: "me" });
  assert(g.status === 200 && g.data.group === true && g.data.admin === false, "accounting с група online_oborot → 200");
  assert((await call(U({ role: "logistics", notify_groups: "{co,online_oborot}" }), { action: "me" })).status === 200, "група като низ");
  assert((await call(U({ role: "accounting", notify_groups: ["co"] }), { action: "me" })).status === 403, "accounting без група");
  assert((await call(U({ role: "manager", notify_groups: [] }), { action: "list", from: "2026-12-01", to: "2026-12-03" })).status === 403, "обект (manager)");
  assert((await call(U({ role: "kasa", notify_groups: null }), { action: "save", date: "2026-12-03", fields: FIELDS })).status === 403, "обект (kasa) save");
  assert((await call(U({ role: "admin", active: false }), { action: "me" })).status === 403, "неактивен admin → 403");
  assert((await call(U({ role: "admin", active: null }), { action: "me" })).status === 403, "active null → 403");
  assert((await call(null, { action: "me" })).status === 403, "няма такъв потребител");
});

Deno.test("тялото не дава права: role / notify_groups / admin в заявката не важат", async () => {
  const r = await call(U({ role: "manager" }), { action: "me", role: "admin", notify_groups: ["online_oborot"], admin: true, group: true });
  assert(r.status === 403, "статус " + r.status);
  // Пропуск с роля admin, но в users е manager → 403 (ролята е от базата в момента).
  const f = fakeRepo(U({ role: "manager" }));
  const session = await signSession({ uid: "u1", role: "admin", email: "x" }, Math.floor(NOW / 1000));
  const res = await handleOnlineOborot(new Request("http://x", { method: "POST", body: JSON.stringify({ action: "me", session }) }), () => f.repo, NOW);
  assert(res.status === 403, "пропуск admin, база manager → " + res.status);
});

Deno.test("canAccess — чиста функция", () => {
  assert(canAccess(U({ role: "admin" }))?.admin === true, "admin");
  assert(canAccess(U({ role: "accounting", notify_groups: ["online_oborot"] }))?.group === true, "група");
  assert(canAccess(U({ role: "accounting", notify_groups: ["online_oborot_x", "xonline_oborot"] })) === null, "само точно име");
  assert(canAccess(null) === null, "null");
});

// ── me ─────────────────────────────────────────────────────────────────────
Deno.test("me: име, днес по София, валута EUR", async () => {
  const r = await call(U({}), { action: "me" });
  assert(r.data.name === "Тест Тестов" && r.data.today === "2026-12-03" && r.data.currency === "EUR", JSON.stringify(r.data));
  assert(sofiaToday(Date.parse("2026-12-03T22:30:00Z")) === "2026-12-04", "23:30 зимно = вече утре в София");
  assert(isWeekend("2026-11-28") && isWeekend("2026-11-29") && !isWeekend("2026-11-30"), "isWeekend");
});

// ── save ───────────────────────────────────────────────────────────────────
Deno.test("save: днес — да; currency, date, created_by — от сървъра", async () => {
  const r = await call(U({ display_name: "Милена" }), { action: "save", date: "2026-12-03", fields: FIELDS });
  assert(r.status === 200, "статус " + r.status + " " + JSON.stringify(r.data));
  const row = r.calls.insert[0];
  assert(row.date === "2026-12-03" && row.currency === "EUR" && row.created_by === "Милена", JSON.stringify(row));
  assert(row.turnover === 1234.5 && row.invoices === 10 && row.note === "ок", "нормализирани полета " + JSON.stringify(row));
  assert(!("updated_by" in row) && !("id" in row), "без updated_by/id при нов ред");
});

Deno.test("save: събота → 400 weekend, неделя → 400, бъдещ ден → 400 future", async () => {
  const s = await call(U({}), { action: "save", date: "2026-11-28", fields: FIELDS });
  assert(s.status === 400 && s.data.reason === "weekend", "събота → 400 weekend: " + s.status);
  assert((await call(U({}), { action: "save", date: "2026-11-29", fields: FIELDS })).data.reason === "weekend", "неделя");
  const f = await call(U({}), { action: "save", date: "2026-12-04", fields: FIELDS });
  assert(f.status === 400 && f.data.reason === "future", "утре → 400 future: " + f.status);
  assert(s.calls.insert.length === 0 && f.calls.insert.length === 0, "не стига до базата");
  // След полунощ в София (22:30 UTC) „утре“ вече е днес.
  const late = await call(U({}), { action: "save", date: "2026-12-04", fields: FIELDS }, {}, Date.parse("2026-12-03T22:30:00Z"));
  assert(late.status === 200, "петък 00:30 София → 200: " + late.status);
});

Deno.test("save: невалидна дата → 400", async () => {
  for (const date of ["2026-02-30", "03.12.2026", "", null, 20261203]) {
    const r = await call(U({}), { action: "save", date, fields: FIELDS });
    assert(r.status === 400, "дата " + date + " → " + r.status);
  }
});

Deno.test("save: заета дата → 409 conflict", async () => {
  const r = await call(U({}), { action: "save", date: "2026-12-02", fields: FIELDS }, { insert: "conflict" });
  assert(r.status === 409 && r.data.reason === "conflict", "заета дата → 409: " + r.status);
});

Deno.test("бял списък: currency / date / created_by / id / store_name в fields → 400", async () => {
  for (const k of ["currency", "date", "created_by", "updated_by", "id", "store_name"]) {
    const r = await call(U({}), { action: "save", date: "2026-12-03", fields: Object.assign({}, FIELDS, { [k]: "x" }) });
    assert(r.status === 400 && r.calls.insert.length === 0, "currency / date / created_by в fields → 400 (" + k + "): " + r.status);
  }
  const e = await call(U({}), { action: "edit", id: ID, fields: Object.assign({}, FIELDS, { date: "2026-12-05" }) });
  assert(e.status === 400 && e.calls.update.length === 0, "edit с date в fields → 400");
});

Deno.test("числа: празен оборот с бройки — да; празни бройки, дробни, отрицателни, низ — не", async () => {
  const empty = await call(U({}), { action: "save", date: "2026-12-03", fields: Object.assign({}, FIELDS, { turnover: null }) });
  assert(empty.status === 200 && empty.calls.insert[0].turnover === null, "празен оборот (null) с бройки → 200");
  const missing = await call(U({}), { action: "save", date: "2026-12-03", fields: { invoices: 1, ki_returns_cod: 0, refused_cod: 0, unconfirmed: 0, complaints: 0 } });
  assert(missing.status === 200 && missing.calls.insert[0].turnover === null, "без ключ turnover → null");
  const bad: Row[] = [
    { invoices: null }, { complaints: undefined }, { refused_cod: -1 }, { unconfirmed: 1.5 }, { invoices: "3" },
    { turnover: -0.01 }, { turnover: "100" }, { turnover: 1e9 }, { note: "x".repeat(1001) }, { note: 5 },
  ];
  for (const b of bad) {
    const f = Object.assign({}, FIELDS, b);
    if ("complaints" in b && b.complaints === undefined) delete (f as Row).complaints;
    const r = await call(U({}), { action: "save", date: "2026-12-03", fields: f });
    assert(r.status === 400 && r.data.reason === "invalid_numbers", JSON.stringify(b) + " → " + r.status);
  }
  const edge = await call(U({}), { action: "save", date: "2026-12-03", fields: Object.assign({}, FIELDS, { turnover: 0, invoices: 0, note: "x".repeat(1000) }) });
  assert(edge.status === 200, "0 и бележка точно 1000 знака → 200");
  const round = await call(U({}), { action: "save", date: "2026-12-03", fields: Object.assign({}, FIELDS, { turnover: 10.005 }) });
  assert(round.calls.insert[0].turnover === 10.01 || round.calls.insert[0].turnover === 10, "закръгля до стотинки");
});

// ── edit ───────────────────────────────────────────────────────────────────
Deno.test("edit: минал ден — да; updated_by/at от сесията, date и created_by не се пипат", async () => {
  const r = await call(U({ display_name: "Теодор" }), { action: "edit", id: ID, fields: FIELDS, updated_by: "Някой друг" });
  assert(r.status === 200, "статус " + r.status);
  const p = r.calls.update[0].patch;
  assert(p.updated_by === "Теодор", "updated_by е от сесията: " + p.updated_by);
  assert(p.updated_at === new Date(NOW).toISOString(), "updated_at от сървъра");
  assert(!("date" in p) && !("created_by" in p) && !("currency" in p), "date / created_by / currency не се пипат");
});

Deno.test("edit: невалиден id → 400, липсващ ред → 404, бъдещ ред → 400", async () => {
  assert((await call(U({}), { action: "edit", id: "1", fields: FIELDS })).status === 400, "id");
  assert((await call(U({}), { action: "edit", id: ID, fields: FIELDS }, { existing: null })).status === 404, "липсва");
  assert((await call(U({}), { action: "edit", id: ID, fields: FIELDS }, { existing: { id: ID, date: "2026-12-10" } })).status === 400, "бъдещ");
  const we = await call(U({}), { action: "edit", id: ID, fields: FIELDS }, { existing: { id: ID, date: "2025-03-08" } });
  assert(we.status === 200, "стар ред от събота (историята) се редактира");
});

// ── list ───────────────────────────────────────────────────────────────────
Deno.test("list: проверка на периода и таван", async () => {
  const r = await call(U({}), { action: "list", from: "2026-01-01", to: "2026-12-31" });
  assert(r.status === 200 && Array.isArray(r.data.rows), "година → 200");
  assert(JSON.stringify(r.calls.list[0]) === JSON.stringify(["2026-01-01", "2026-12-31", ROW_CAP]), "repo.list с тавана");
  assert((await call(U({}), { action: "list", from: "2026-12-31", to: "2026-01-01" })).status === 400, "from > to");
  assert((await call(U({}), { action: "list", from: "2024-01-01", to: "2026-12-31" })).status === 400, "над 800 дни");
  const many = Array.from({ length: ROW_CAP + 1 }, (_, i) => ({ id: String(i) }));
  assert((await call(U({}), { action: "list", from: "2025-01-01", to: "2026-12-31" }, { rows: many })).status === 413, "над тавана → 413");
});

Deno.test("непознато действие → 400; GET → 405; OPTIONS → CORS", async () => {
  assert((await call(U({}), { action: "delete", id: ID })).status === 400, "delete");
  const g = await handleOnlineOborot(new Request("http://x", { method: "GET" }), () => fakeRepo(U({})).repo, NOW);
  assert(g.status === 405, "GET");
  const o = await handleOnlineOborot(new Request("http://x", { method: "OPTIONS" }), () => fakeRepo(U({})).repo, NOW);
  assert(o.headers.get("Access-Control-Allow-Origin") === "*", "CORS");
});
