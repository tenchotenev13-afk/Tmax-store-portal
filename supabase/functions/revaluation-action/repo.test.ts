// supabase/functions/revaluation-action/repo.test.ts
// deno test supabase/functions/revaluation-action/repo.test.ts
// Фалшив supabase клиент, който записва веригата от извиквания — проверява,
// че UPDATE-ът носи условието status='submitted' И submitted_at (без гонитба),
// маркерът се търси по бланка + submitted_at, а пращането е през resend-email
// със service ключа.
import { makeRepoWith } from "./repo.ts";
import { RV_SENT_EVENT } from "./handler.ts";

function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

type Call = [string, ...unknown[]];
function fakeDb(result: unknown) {
  const log: Call[] = [];
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "select", "update", "insert", "eq", "order", "limit", "maybeSingle", "single"]) {
    chain[m] = (...a: unknown[]) => { log.push([m, ...a]); return chain; };
  }
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: result, error: null }).then(res);
  return { db: chain, log };
}

Deno.test("updateSubmitted: UPDATE с id + status='submitted' + submitted_at", async () => {
  const f = fakeDb([{ id: "s1" }]);
  const repo = makeRepoWith(f.db, "https://p", "svc", fetch);
  const n = await repo.updateSubmitted("s1", "2026-11-28T08:55:00.123+00:00", { status: "approved" });
  eq(n, 1, "брой");
  eq(f.log.filter((c) => c[0] === "update").length, 1, "един update");
  eq(f.log.filter((c) => c[0] === "eq"), [["eq", "id", "s1"], ["eq", "status", "submitted"], ["eq", "submitted_at", "2026-11-28T08:55:00.123+00:00"]], "условията");
});

Deno.test("firstSentMarker: по event + бланка + submitted_at, най-ранният id", async () => {
  const f = fakeDb([{ id: 7 }]);
  const repo = makeRepoWith(f.db, "https://p", "svc", fetch);
  eq(await repo.firstSentMarker("s1", "2026-11-28T08:55:00.123Z"), 7, "id");
  eq(f.log.filter((c) => c[0] === "eq"), [["eq", "event", RV_SENT_EVENT], ["eq", "details->>submission_id", "s1"], ["eq", "details->>submitted_at", "2026-11-28T08:55:00.123Z"]], "филтри");
  eq(f.log.filter((c) => c[0] === "order"), [["order", "id", { ascending: true }]], "подредба");
});

Deno.test("users: само безопасни колони (без хешове)", async () => {
  const f = fakeDb([]);
  const repo = makeRepoWith(f.db, "https://p", "svc", fetch);
  await repo.activeUsers();
  const sel = String(f.log.find((c) => c[0] === "select")![1]);
  eq(sel, "email,display_name,role,store_name,is_regional,assigned_stores,notify_groups,active", "точно безопасните колони");
});

Deno.test("sendEmail / sendPush: resend-email със service ключа", async () => {
  const sent: { url: string; auth: string; body: Record<string, unknown> }[] = [];
  const fk = ((url: string, init: RequestInit) => {
    sent.push({ url, auth: (init.headers as Record<string, string>).Authorization, body: JSON.parse(String(init.body)) });
    return Promise.resolve(new Response("{}", { status: 200 }));
  }) as unknown as typeof fetch;
  const repo = makeRepoWith(fakeDb(null).db, "https://p", "svc", fk);
  eq(await repo.sendEmail(["a@x"], "Т", "<p>x</p>"), true, "имейл");
  eq(await repo.sendPush(["А", "Б"], "Преоценка", "м"), true, "push");
  eq(sent.map((s) => [s.url, s.auth, s.body.type]), [["https://p/functions/v1/resend-email", "Bearer svc", "email"], ["https://p/functions/v1/resend-email", "Bearer svc", "push"]], "адрес и ключ");
  eq(sent[1].body.filters, [{ field: "tag", key: "display_name", relation: "=", value: "А" }, { operator: "OR" }, { field: "tag", key: "display_name", relation: "=", value: "Б" }], "филтри на push");
});

Deno.test("audit: insert-ът записва реда както е подаден — без добавени полета", async () => {
  const f = fakeDb({ id: 5 });
  const repo = makeRepoWith(f.db, "https://p", "svc", fetch);
  const e = { event: RV_SENT_EVENT, user_email: null, user_role: "system", store_name: "К", success: true, details: { submission_id: "s1", submitted_at: "x", recipients: ["a@x"], store_no: "8" } };
  eq(await repo.audit(e), 5, "id");
  eq(f.log.filter((c) => c[0] === "from" || c[0] === "insert"), [["from", "audit_log"], ["insert", e]], "точно редът");
});
