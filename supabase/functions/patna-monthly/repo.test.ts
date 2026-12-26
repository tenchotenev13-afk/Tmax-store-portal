// deno test supabase/functions/patna-monthly/repo.test.ts --allow-env
// Маркерът (само 23505 = „вече е пратено“), грешките не се гълтат, писмото минава през
// resend-email със service ключа. Клиентът и fetch са фалшиви.
import { mailRepo } from "./repo.ts";

console.error = () => {};
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + ": " + JSON.stringify(a) + " ≠ " + JSON.stringify(b)); };
// Всяко извикване по веригата се записва; await връща зададения отговор.
function db(res: unknown) {
  const calls: unknown[][] = [];
  // deno-lint-ignore no-explicit-any
  const q: any = new Proxy({}, { get: (_t, k: string) => k === "then" ? (f: (v: unknown) => unknown) => Promise.resolve(res).then(f) : (...a: unknown[]) => { calls.push([k, ...a]); return q; } });
  return { q, calls };
}
const repo = (d: { q: unknown }, f = fetch) => mailRepo(d.q, "https://p", "svc", f);
const throws = async (p: Promise<unknown>, m: string) => { let t = false; try { await p; } catch { t = true; } eq(t, true, m); };

Deno.test("reserve: нов → true, 23505 → false, друга грешка → хвърля", async () => {
  const d = db({ data: null, error: null });
  eq(await repo(d).reserve("t", "r", "д"), true, "нов");
  eq(d.calls, [["from", "notification_log"], ["insert", { topic_key: "t", ref_key: "r", detail: "д" }]], "ред");
  eq(await repo(db({ data: null, error: { code: "23505", message: "dup" } })).reserve("t", "r", ""), false, "вече го има");
  await throws(repo(db({ data: null, error: { code: "42501", message: "no" } })).reserve("t", "r", ""), "друга грешка");
});

Deno.test("release: трие точно този маркер", async () => {
  const d = db({ data: null, error: null }); await repo(d).release("t", "r");
  eq(d.calls, [["from", "notification_log"], ["delete"], ["eq", "topic_key", "t"], ["eq", "ref_key", "r"]], "филтри");
});

Deno.test("closeDay: само end_km и updated_at, само на този ред и само ако е празен", async () => {
  const d = db({ data: [{ id: 5 }], error: null }); eq(await repo(d).closeDay(5, 1180), true, "затворен");
  const upd = d.calls[1][1] as Record<string, unknown>;
  eq([Object.keys(upd), upd.end_km], [["end_km", "updated_at"], 1180], "полета");
  eq([d.calls[0], ...d.calls.slice(2)], [["from", "patna_entries"], ["eq", "id", 5], ["is", "end_km", null], ["select", "id"]], "филтри");
  eq(await repo(db({ data: [], error: null })).closeDay(5, 1180), false, "вече попълнен");
});

Deno.test("send: resend-email със service ключа; HTTP грешка → false", async () => {
  const sent: { url: string; auth: string; body: Record<string, unknown> }[] = [];
  const f = (status: number) => ((url: string, o: RequestInit) => {
    sent.push({ url, auth: (o.headers as Record<string, string>).Authorization, body: JSON.parse(String(o.body)) });
    return Promise.resolve(new Response("{}", { status }));
  }) as unknown as typeof fetch;
  const m = { to: "a@t.bg", subject: "Тема", html: "<p>x</p>", attachments: [{ filename: "ф.xlsx", content: "QUJD" }] };
  eq(await repo(db({}), f(200)).send(m), true, "ok");
  eq(sent[0], { url: "https://p/functions/v1/resend-email", auth: "Bearer svc", body: { type: "email", ...m } }, "заявка");
  eq(await repo(db({}), f(500)).send(m), false, "500");
});
