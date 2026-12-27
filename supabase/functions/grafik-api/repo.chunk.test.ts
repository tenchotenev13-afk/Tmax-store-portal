// supabase/functions/grafik-api/repo.chunk.test.ts
// deno test supabase/functions/grafik-api/repo.chunk.test.ts --allow-env
// .in() на части (15.12.2026, сесия grafik-egn-chunk): истинският repo.ts върху фалшив supabase клиент,
// който — като живия PostgREST при ~20 KB URL — пада с „error sending request“, ако един .in() носи
// повече от IN_CHUNK стойности. Брои заявките и сверява, че резултатът е пълен.
// Без мрежа към базата (импортите на repo.ts — от кеша на Deno).
import { makeRepo } from "./repo.ts";
import { inChunks, IN_CHUNK } from "./chunk.ts";

function assert(c: unknown, msg: string): asserts c { if (!c) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

type Row = Record<string, unknown>;
type Call = { table: string; col: string; n: number };

// Фалшив клиент: from(t).select(..).eq(..).in(..) — thenable с { data, error } като supabase-js.
function fakeDb(tables: Record<string, Row[]>) {
  const calls: Call[] = [];
  const client = {
    calls,
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      const q = {
        select() { return q; },
        order() { return q; },
        eq(col: string, v: unknown) { filters.push((r) => r[col] === v); return q; },
        in(col: string, vals: unknown[]) {
          calls.push({ table, col, n: vals.length });
          if (vals.length > IN_CHUNK) throw new TypeError("error sending request for url (…/rest/v1/" + table + "?" + col + "=in.(" + vals.length + " стойности))");
          const set = new Set(vals);
          filters.push((r) => set.has(r[col]));
          return q;
        },
        then(res: (x: { data: Row[]; error: null }) => unknown, rej?: (e: unknown) => unknown) {
          return Promise.resolve({ data: (tables[table] || []).filter((r) => filters.every((f) => f(r))), error: null }).then(res, rej);
        },
      };
      return q;
    },
  };
  return client;
}

const id = (i: number) => "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
const N = 600;
const ids = Array.from({ length: N }, (_, i) => id(i + 1));
const maxIn = (c: Call[], t: string) => Math.max(0, ...c.filter((x) => x.table === t).map((x) => x.n));
const nCalls = (c: Call[], t: string) => c.filter((x) => x.table === t).length;

Deno.test("inChunks: 0 → без заявка; точно 100 → 1; 101 → 2 (100 + 1); 600 → 6; редът се пази", async () => {
  const seen: number[] = [];
  const f = async (p: string[]) => { seen.push(p.length); return p; };
  eq(await inChunks([], f), [], "празен"); eq(seen, [], "празен — без заявка");
  eq((await inChunks(ids.slice(0, 100), f)).length, 100, "100"); eq(seen, [100], "точно на лимита — една");
  seen.length = 0; eq((await inChunks(ids.slice(0, 101), f)).length, 101, "101"); eq(seen, [100, 1], "над лимита — две");
  seen.length = 0; eq(await inChunks(ids, f), ids, "600 — същите, в същия ред"); eq(seen, [100, 100, 100, 100, 100, 100], "600 — шест по 100");
});

Deno.test("egnGet с 600 души (импортът от ТРЗ, месечният отчет по хора): 6 заявки по ≤100, всички 600 шифъра", async () => {
  // Шифър само за всеки втори — отговорът е точно наличните, без загуба между частите.
  const egn = ids.filter((_, i) => i % 2 === 0).map((s) => ({ staff_id: s, enc: "enc-" + s }));
  const db = fakeDb({ grafik_staff_egn: egn });
  const got = await makeRepo(db).egnGet(ids);
  eq([nCalls(db.calls, "grafik_staff_egn"), maxIn(db.calls, "grafik_staff_egn")], [6, 100], "6 заявки, най-много 100 в една");
  eq(got.length, 300, "всичките 300 налични");
  eq(got.map((x) => x.staff_id).sort(), egn.map((x) => x.staff_id).sort(), "точно наличните");
  assert(got.every((x) => x.enc === "enc-" + x.staff_id), "шифърът — към своя staff_id");
  const db0 = fakeDb({ grafik_staff_egn: egn });
  eq(await makeRepo(db0).egnGet([]), [], "празен списък"); eq(db0.calls.length, 0, "празен — без заявка");
});

// 24.12.2026 (масови поправки): над 1000 поправки в месец — listFixes чете всички страници, без повторение.
Deno.test("listFixes: 1000, 1001 и 2300 реда — всички, на страници по 1000", async () => {
  for (const [n, pages] of [[0, 1], [1000, 2], [1001, 2], [2300, 3]]) {
    const all = Array.from({ length: n }, (_, i) => ({ id: id(i + 1), month_id: "m", day: 1 + i % 30 })); let calls = 0;
    const q: Row = {}; for (const k of ["select", "in", "order"]) q[k] = () => q;
    q.range = (a: number, b: number) => { calls++; return Promise.resolve({ data: all.slice(a, Math.min(b + 1, a + 1000)), error: null }); };
    const got = await makeRepo({ from: () => q }).listFixes(["m"]);
    eq([got.length, new Set(got.map((x) => x.id)).size, calls], [n, n, pages], String(n));
  }
});

// 27.12.2026: историята на заплатите само расте — отрязана на 1000 реда, би показала стара сума без грешка.
Deno.test("salaryGet: 1000 и 2300 реда — всички, по страници, най-новият е последен", async () => {
  for (const [n, pages] of [[1000, 2], [2300, 3]]) {
    const all = Array.from({ length: n }, (_, i) => ({ id: id(i + 1), staff_id: "s", amount: i + 1 })), by: string[] = []; let calls = 0;
    const q: Row = {}; for (const k of ["select", "in"]) q[k] = () => q;
    q.order = (k: string, o: { ascending: boolean }) => { if (!calls) by.push(k + o.ascending); return q; };
    q.range = (a: number, b: number) => { calls++; return Promise.resolve({ data: all.slice(a, Math.min(b + 1, a + 1000)), error: null }); };
    const got = await makeRepo({ from: () => q }).salaryGet(["s"]);
    eq([got.length, got[got.length - 1].amount, calls, by.join()], [n, n, pages, "valid_fromtrue,set_attrue,idtrue"], String(n));
  }
});

// 27.12.2026: бонусите — всички страници; смяната на статуса пита и за стария статус (двойно решение → null).
Deno.test("bonusMonth: 1000 и 2300 реда — всички; bonusUpdate — само от очаквания статус", async () => {
  for (const [n, pages] of [[1000, 2], [2300, 3]]) {
    const all = Array.from({ length: n }, (_, i) => ({ id: id(i + 1), staff_id: "s", amount: 1, proposed_at: new Date(Date.UTC(2026, 0, 1, 0, 0, n - i)).toISOString() })); let calls = 0;
    const q: Row = {}; for (const k of ["select", "eq", "order"]) q[k] = () => q;
    q.range = (a: number, b: number) => { calls++; return Promise.resolve({ data: all.slice(a, Math.min(b + 1, a + 1000)), error: null }); };
    const got = await makeRepo({ from: () => q }).bonusMonth("2026-11-01");
    eq([got.length, got[0].id, calls], [n, id(n), pages], String(n) + " — по време");
  }
  const by: string[] = [], u: Row = {}; for (const k of ["update", "select"]) u[k] = () => u;
  u.eq = (k: string, v: string) => { by.push(k + "=" + v); return u; }; u.maybeSingle = () => Promise.resolve({ data: null, error: null });
  eq([await makeRepo({ from: () => u }).bonusUpdate("x", "proposed", { status: "accepted" }), by.join()], [null, "id=x,status=proposed"], "условието");
});

Deno.test("getStaff / monthLetters / monthChanges / rowStats / changeStats / userNames / pinStates — на части при 600", async () => {
  const staff = ids.map((s) => ({ id: s, store_name: "Кърджали", short_name: "Х" }));
  const rows = ids.map((s, i) => ({ month_id: s, staff_id: id(9000 + i), letters: ["1"], updated_at: "2026-12-0" + (1 + (i % 9)), updated_by: "u" + i + "@temax.bg" }));
  const changes = ids.map((s, i) => ({ month_id: s, staff_id: id(9000 + i), day: 1, actual: "Б", trz_done: i % 3 === 0 }));
  const users = ids.map((s, i) => ({ id: s, email: "u" + i + "@temax.bg", display_name: "Лице " + i }));
  const pins = ids.map((s) => ({ user_id: s, fails: 0, locked_until: null, blocked: false, set_at: null, last_ok_at: null }));
  const db = fakeDb({ grafik_staff: staff, grafik_rows: rows, grafik_changes: changes, users, grafik_pin: pins });
  const repo = makeRepo(db);
  eq((await repo.getStaff(ids)).length, N, "getStaff — всички");
  eq((await repo.monthLetters(ids)).length, N, "monthLetters — всички");
  eq((await repo.monthChanges(ids)).length, N, "monthChanges — всички");
  eq(Object.keys(await repo.rowStats(ids)).length, N, "rowStats — всички месеци");
  const cs = await repo.changeStats(ids);
  eq([Object.keys(cs).length, Object.values(cs).filter((x) => x.open === 0).length], [N, 200], "changeStats — всички, отворените вярно");
  const emails = users.map((u) => u.email);
  eq(Object.keys(await repo.userNames(emails)).length, N, "userNames — всички");
  const ps = await repo.pinStates();
  eq([ps.length, ps.filter((x) => x.email).length], [N, N], "pinStates — имейлът на всички");
  for (const t of ["grafik_staff", "grafik_rows", "grafik_changes", "users"]) assert(maxIn(db.calls, t) <= IN_CHUNK, t + ": най-много " + IN_CHUNK + " в един .in() — " + maxIn(db.calls, t));
  eq(nCalls(db.calls, "grafik_staff"), 6, "getStaff — 6 заявки");
  eq(nCalls(db.calls, "users"), 12, "users — 6 (userNames) + 6 (pinStates)");
});
