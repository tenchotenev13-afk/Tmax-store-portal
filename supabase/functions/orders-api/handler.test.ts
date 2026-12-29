// supabase/functions/orders-api/handler.test.ts
// deno test supabase/functions/orders-api/handler.test.ts --allow-env
// База в паметта (Mem) — изпълнява Query БУКВАЛНО. Самите URL-и към PostgREST
// (repo.ts) се проверяват накрая с подменен fetch.
//
// Мутации (27.12.2026), всяка сваля теста: admin без оглед на списъка → всички;
// пренебрегнат assigned_stores; ролята от тялото.
// Мутации (29.12.2026): store извън обхвата се приема; transport_link с всички
// колони; transport_week без status≠refused.
import { assignedList, handleOrders, LINK_COLS, PAGE, type Query, type Repo, resolveScope, type Row, type User } from "./handler.ts";
import { guardQuery, makeRepo } from "./repo.ts";
import { signSession } from "../_shared/session.ts";

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "x".repeat(48));

function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}
const K = "Кърджали", R = "Раднево", G = "Гоце Делчев", CO = "Централен офис";
const u = (email: string, role: string, store_name: string | null, assigned_stores: User["assigned_stores"] = null, active = true): User =>
  ({ email, role, store_name, assigned_stores, active });
const USERS = [
  u("mgr@x", "manager", K), u("mgrList@x", "manager", K, [R, G]), u("nostore@x", "manager", null), u("ctrl@x", "controlling", CO),
  u("admin@x", "admin", CO), u("adminList@x", "admin", CO, [R]), u("adminEmpty@x", "admin", CO, []),
  u("logi@x", "logistics", "Склад"), u("accList@x", "accounting", CO, [R, G]), u("accText@x", "accounting", CO, '{Раднево,"Гоце Делчев"}'),
  u("acc@x", "accounting", CO, "{}"), u("off@x", "admin", CO, null, false),
];
const row = (id: string, store_name: string, date: string, delivery: string | null): Row => ({ id, store_name, date, delivery });
const ROWS = [
  row("k1", K, "2026-12-20", "2026-12-28"), row("k2", K, "2026-12-28", null), row("k3", K, "2026-12-28", "2026-12-30"),
  row("r1", R, "2026-12-20", "2026-12-28"), row("g1", G, "2026-12-20", "2026-12-28"), row("c1", CO, "2026-12-20", "2026-12-28"),
];
const within = (v: unknown, p: { from: string; to: string }) => typeof v === "string" && v >= p.from && v <= p.to;
class Mem implements Repo {
  offsets: number[] = []; asked: string[] = []; queries: Query[] = []; failAt = -1;
  constructor(public rows: Row[] = ROWS) {}
  getUserByEmail(e: string) { this.asked.push(e); return Promise.resolve(USERS.find((x) => x.email === e) || null); }
  page(q: Query, off: number) {
    guardQuery(q); this.offsets.push(off); this.queries.push(q);
    if (off === this.failAt) return Promise.reject(new Error("страницата падна"));
    const l = this.rows.filter((r) => (q.stores === "all" || q.stores.indexOf(String(r.store_name)) >= 0) &&
      (!q.day || (q.day.by === "date" ? r.date === q.day.day : r.delivery === q.day.day || (r.delivery === null && r.date === q.day.day))) &&
      (!q.week || within(r.delivery === null ? r.date : r.delivery, q.week)) && (!q.dates || within(r.date, q.dates)) &&
      (!q.skipRefused || (r.status !== undefined && r.status !== null && r.status !== "refused")));
    const pick = (r: Row) => q.cols ? Object.fromEntries(q.cols.split(",").map((c) => [c, r[c]])) : r;
    return Promise.resolve(l.slice(off, off + Math.min(q.limit || PAGE, PAGE)).map(pick));
  }
}
async function call(email: string | null, body: Row, repo = new Mem()) {
  const session = email ? await signSession({ uid: "1", role: "manager", email }) : undefined;
  const res = await handleOrders(new Request("http://x", { method: "POST", body: JSON.stringify({ ...body, session }) }), () => repo);
  const d = await res.json();
  return { st: res.status, d, repo, ids: (d.rows || []).map((r: Row) => r.id) };
}
const list = (e: string, extra: Row = {}) => call(e, { action: "transport_list", ...extra });
const day = (e: string, store: unknown, extra: Row = {}) => call(e, { action: "transport_day", store, day: "2026-12-28", by: "delivery", ...extra });
const ALL = ROWS.map((r) => r.id);

Deno.test("обхват: неглобален — само своя обект", async () => {
  eq((await list("mgr@x")).ids, ["k1", "k2", "k3"], "manager");
  eq((await list("mgrList@x")).ids, ["k1", "k2", "k3"], "списъкът не важи за неглобален");
  eq((await list("ctrl@x")).ids, ["c1"], "controlling — ЦО");
  const n = await list("nostore@x");
  eq([n.st, n.ids, n.repo.offsets.length], [200, [], 0], "без обект — нищо, без заявка");
});
Deno.test("обхват: глобален — списъкът или всичко", async () => {
  eq((await list("adminList@x")).ids, ["r1"], "admin със списък");
  eq((await list("accList@x")).ids, ["r1", "g1"], "accounting със списък");
  eq((await list("accText@x")).ids, ["r1", "g1"], "списък като текст");
  for (const e of ["admin@x", "adminEmpty@x", "logi@x", "acc@x"]) eq((await list(e)).ids, ALL, e);
  eq(assignedList([""]), [""], "празно име не става „всички“");
  eq(resolveScope(u("z", "admin", CO, [""])).stores, [""], "и в обхвата");
});
Deno.test("тялото не променя ролята и обекта", async () => {
  const r = await list("mgr@x", { role: "admin", store_name: R, assigned_stores: [R], email: "admin@x", stores: "all" });
  eq(r.ids, ["k1", "k2", "k3"], "само своите");
  eq(r.repo.asked, ["mgr@x"], "потребителят е от пропуска");
});
Deno.test("пропуск и потребител", async () => {
  const no = await call(null, { action: "transport_list" });
  eq([no.st, no.d.reason, no.repo.asked.length], [401, "session_expired", 0], "без пропуск");
  const old = await signSession({ uid: "1", role: "admin", email: "admin@x" }, 1000);
  const res = await handleOrders(new Request("http://x", { method: "POST", body: JSON.stringify({ action: "transport_list", session: old }) }), () => new Mem());
  eq(res.status, 401, "изтекъл"); await res.body?.cancel();
  eq((await list("off@x")).st, 403, "неактивен");
  eq((await list("missing@x")).st, 403, "липсващ");
});
Deno.test("transport_day", async () => {
  eq((await day("mgr@x", K)).ids, ["k1", "k2"], "delivery, или date при празна delivery");
  eq((await day("mgr@x", K, { by: "date" })).ids, ["k2", "k3"], "само date");
  const f = await day("mgr@x", R);
  eq([f.st, f.repo.offsets.length, f.d.rows], [403, 0, undefined], "чужд обект");
  eq((await day("nostore@x", K)).st, 403, "без обект");
  eq((await day("adminList@x", K)).ids, ["k1", "k2"], "глобален — и извън списъка");
  for (const bad of [{ day: "2026-02-30" }, { day: "2026-12-28,id.not.is.null" }, { day: null }, { by: "id" }, { by: undefined }]) {
    eq((await day("admin@x", K, bad)).st, 400, JSON.stringify(bad));
  }
  for (const s of ["", null, [K]]) eq((await day("admin@x", s)).st, 400, "обект " + JSON.stringify(s));
});
// ── Стъпка 2: Календар, История, формата за трансфер ──
const st = (id: string, store_name: string, date: string, delivery: string | null, status = "pending"): Row =>
  ({ id, store_name, date, delivery, status, phone: "0888", customer_name: "К " + id, address: "А " + id, notes: "тайно" });
const ROWS2 = [
  st("k1", K, "2026-12-20", "2026-12-28"), st("k2", K, "2026-12-29", null), st("kX", K, "2026-12-29", "2027-01-20"),
  st("kRef", K, "2026-12-29", "2026-12-30", "refused"), st("kOld", K, "2026-11-01", null),
  st("r1", R, "2026-12-29", "2027-01-03"), st("g1", G, "2026-12-29", "2026-12-28"), st("c1", CO, "2026-12-29", null),
];
const W = { from: "2026-12-28", to: "2027-01-03" };
const act = (action: string, base: Row) => (e: string, extra: Row = {}, rows = ROWS2) => call(e, { action, ...base, ...extra }, new Mem(rows));
const week = act("transport_week", W), hist = act("transport_history", W), link = act("transport_link", { store: K });

Deno.test("transport_week", async () => {
  eq((await week("mgr@x")).ids, ["k1", "k2"], "обект — само своя; delivery или date; без отказаната");
  eq((await week("mgrList@x")).ids, ["k1", "k2"], "списъкът не важи за неглобален");
  eq((await week("adminList@x")).ids, ["r1"], "admin със списък — само списъка");
  eq((await week("accList@x")).ids, ["r1", "g1"], "accounting със списък");
  eq((await week("admin@x")).ids, ["k1", "k2", "r1", "g1", "c1"], "admin без списък — всички");
  eq((await week("mgr@x", { role: "admin", store: R, store_name: R, assigned_stores: [R], stores: "all" })).ids, ["k1", "k2"], "тялото не разширява");
  const q = (await week("mgr@x")).repo.queries[0];
  eq([q.skipRefused, q.order, q.week], [true, "date", W], "заявката");
  eq((await week("nostore@x")).ids, [], "без обект — нищо");
});
Deno.test("transport_history", async () => {
  eq((await hist("mgr@x")).ids, ["k2", "kX", "kRef"], "по date, с отказаните");
  eq((await hist("adminList@x")).ids, ["r1"], "admin със списък — само списъка");
  eq((await hist("admin@x")).ids, ["k2", "kX", "kRef", "r1", "g1", "c1"], "admin без списък — всички");
  eq((await hist("admin@x", { store: G })).ids, ["g1"], "admin без списък — избран обект");
  eq((await hist("accList@x", { store: G })).ids, ["g1"], "избран обект от списъка");
  eq((await hist("admin@x", { store: null })).ids.length, 6, "store null = без избор");
  for (const [e, s] of [["mgr@x", R], ["adminList@x", K], ["accList@x", K], ["mgrList@x", R], ["nostore@x", K]]) {
    const f = await hist(e, { store: s, role: "admin", assigned_stores: [s] });
    eq([f.st, f.d.reason, f.repo.offsets.length], [403, "forbidden_store", 0], "чужд обект " + e);
  }
  for (const s of ["", [K], 5]) eq((await hist("admin@x", { store: s })).st, 400, "обект " + JSON.stringify(s));
  const many = Array.from({ length: 2037 }, (_, i) => st("m" + i, K, "2026-12-29", null));
  const a = await hist("admin@x", {}, many);
  eq([a.st, a.ids.length, a.ids[2036], a.repo.offsets], [200, 2037, "m2036", [0, 1000, 2000]], "2037 → 3 страници");
});
Deno.test("transport_link", async () => {
  const r = await link("mgr@x");
  eq(r.ids, ["k1", "k2", "kX", "kRef", "kOld"], "своят обект");
  for (const row of r.d.rows) eq(Object.keys(row), LINK_COLS.split(","), "само четирите колони");
  eq(LINK_COLS, "id,date,customer_name,address", "списъкът колони");
  for (const [e, s] of [["mgr@x", R], ["adminList@x", K], ["accList@x", K], ["nostore@x", K]]) {
    const f = await link(e, { store: s, role: "admin" });
    eq([f.st, f.d.reason, f.repo.offsets.length], [403, "forbidden_store", 0], "чужд обект " + e);
  }
  eq((await link("adminList@x", { store: R })).ids, ["r1"], "admin със списък — от списъка");
  eq((await link("admin@x", { store: G })).ids, ["g1"], "admin без списък — всеки");
  for (const s of ["", null, undefined, [K]]) eq((await link("admin@x", { store: s })).st, 400, "обект " + JSON.stringify(s));
  const m = await link("mgr@x", { limit: 5000 }, Array.from({ length: 1200 }, (_, i) => st("m" + i, K, "2026-12-29", null)));
  eq([m.st, m.ids.length, m.repo.offsets], [200, 300, [0]], "най-много 300, една страница");
});
Deno.test("период: невалидни дати → 400", async () => {
  for (const f of [week, hist]) {
    for (const bad of [{ from: "28.12.2026" }, { to: "2026-02-30" }, { from: null }, { to: undefined }, { from: "2026-12-28,id.not.is.null" },
      { from: "2027-01-04" }, { from: "2025-11-28" }]) {
      const r = await f("admin@x", bad);
      eq([r.st, r.repo.offsets.length], [400, 0], JSON.stringify(bad));
    }
    eq((await f("admin@x", { from: "2025-11-29" })).st, 200, "точно 400 дни");
    eq((await f("admin@x", { from: W.to })).st, 200, "един ден");
  }
});
Deno.test("непознато действие, метод, тяло", async () => {
  for (const a of ["client_list", "", undefined, "constructor"]) {
    const r = await call("admin@x", { action: a, table: "users" });
    eq([r.st, r.repo.offsets.length], [400, 0], String(a));
  }
  eq((await handleOrders(new Request("http://x"), () => new Mem())).status, 405, "GET");
  eq((await handleOrders(new Request("http://x", { method: "OPTIONS" }), () => new Mem())).status, 200, "OPTIONS");
  for (const b of ["{", "null", "[]"]) eq((await handleOrders(new Request("http://x", { method: "POST", body: b }), () => new Mem())).status, 400, b);
});
Deno.test("странициране и непълно четене", async () => {
  const many = (n: number) => new Mem(Array.from({ length: n }, (_, i) => row("m" + i, K, "2026-12-01", null)));
  const a = await call("admin@x", { action: "transport_list" }, many(2037));
  eq([a.st, a.d.ok, a.ids.length, a.ids[2036], a.repo.offsets], [200, true, 2037, "m2036", [0, 1000, 2000]], "2037 → 3 страници");
  const b = await call("admin@x", { action: "transport_list" }, many(1000));
  eq([b.ids.length, b.repo.offsets], [1000, [0, 1000]], "точно 1000");
  const m = many(2037); m.failAt = 1000;
  const c = await call("admin@x", { action: "transport_list" }, m);
  eq([c.st, c.d.ok, c.d.partial, c.ids.length], [500, false, true, 1000], "2-ра страница пада");
  const z = many(5); z.failAt = 0;
  const d = await call("admin@x", { action: "transport_list" }, z);
  eq([d.d.ok, d.d.partial, d.d.rows], [false, true, []], "1-ва страница пада");
});
Deno.test("repo: заявките към PostgREST", async () => {
  Deno.env.set("SUPABASE_URL", "http://db.test"); Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "svc");
  const real = globalThis.fetch; const urls: string[] = []; let status = 200;
  globalThis.fetch = ((i: string | URL | Request) => {
    urls.push(decodeURIComponent(String(i instanceof Request ? i.url : i)).replace(/\+/g, " "));
    return Promise.resolve(new Response(status === 200 ? "[]" : '{"message":"boom"}', { status, headers: { "Content-Type": "application/json" } }));
  }) as typeof fetch;
  try {
    const repo = makeRepo();
    await repo.page({ stores: "all" }, 1000);
    await repo.page({ stores: [R, G] }, 0);
    await repo.page({ stores: [K], day: { by: "delivery", day: "2026-12-28" } }, 0);
    await repo.page({ stores: [K], day: { by: "date", day: "2026-12-28" } }, 0);
    await repo.getUserByEmail("mgr@x");
    await repo.page({ stores: [K], week: W, skipRefused: true, order: "date" }, 0);
    await repo.page({ stores: "all", dates: W }, 1000);
    await repo.page({ stores: [K], cols: LINK_COLS, limit: 300 }, 0);
    const has = (n: number, ...s: string[]) => s.forEach((x) => { if (urls[n].indexOf(x) < 0) throw new Error("липсва " + x + " в " + urls[n]); });
    has(0, "/rest/v1/transport_orders?", "select=*", "order=created_at.desc,id.desc", "offset=1000", "limit=1000");
    if (urls[0].indexOf("store_name") >= 0) throw new Error("„всички“ не филтрира: " + urls[0]);
    has(1, "store_name=in.(Раднево,Гоце Делчев)");
    has(2, "store_name=in.(Кърджали)", "or=(delivery.eq.2026-12-28,and(delivery.is.null,date.eq.2026-12-28))");
    has(3, "&date=eq.2026-12-28");
    has(4, "/users?", "email=eq.mgr@x", "select=email,role,store_name,assigned_stores,active");
    has(5, "or=(and(delivery.gte.2026-12-28,delivery.lte.2027-01-03),and(delivery.is.null,date.gte.2026-12-28,date.lte.2027-01-03))",
      "status=neq.refused", "order=date.asc,id.asc", "store_name=in.(Кърджали)", "select=*");
    has(6, "date=gte.2026-12-28", "date=lte.2027-01-03", "order=created_at.desc,id.desc", "offset=1000", "limit=1000");
    if (urls[6].indexOf("status") >= 0) throw new Error("историята не крие отказаните: " + urls[6]);
    has(7, "select=id,date,customer_name,address&", "store_name=in.(Кърджали)", "order=created_at.desc,id.desc", "limit=300");
    status = 500;
    let threw = false; try { await repo.page({ stores: "all" }, 0); } catch { threw = true; }
    eq(threw, true, "грешка от базата хвърля");
    threw = false; try { await repo.page({ stores: [] }, 0); } catch { threw = true; }
    eq(threw, true, "без обхват не тръгва");
  } finally { globalThis.fetch = real; }
});
