// supabase/functions/revaluation-action/handler.test.ts
// deno test supabase/functions/revaluation-action/handler.test.ts
// База в паметта (MemRepo) — без мрежа. updateSubmitted изпълнява условието
// (status='submitted' И submitted_at) БУКВАЛНО, затова „без гонитба“ се
// проверява от самата функция, не от фикстурата.
import { handleRevaluation, actionsHtml, regionalsOf, campaignOpenNow, sofiaDate, RV_SENT_EVENT, RV_ACTION_EVENT, ACTIONS_MARKER,
  type AuditEntry, type Campaign, type Item, type Repo, type Sub, type User } from "./handler.ts";
import { signToken, verifyToken, normTs, TOKEN_TTL_SECONDS } from "./token.ts";

function assert(c: unknown, msg: string): asserts c { if (!c) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const SECRET = "test-secret-" + "x".repeat(40);
const SID = "11111111-2222-4333-8444-555555555555";
const NOW = Date.parse("2026-11-28T09:00:00Z");            // 11:00 в София
const SAT_DB = "2026-11-28T08:55:00.123+00:00";              // както го връща PostgREST
const SAT = normTs(SAT_DB)!;
const K = "Кърджали";

function users(): User[] {
  return [
    { email: "reg.k@x", display_name: "Регионален К", role: "accounting", store_name: "Централен офис", is_regional: true, assigned_stores: [K], notify_groups: null, active: true },
    { email: "eli@x", display_name: "Елица", role: "admin", store_name: "Централен офис", is_regional: false, assigned_stores: null, notify_groups: ["revaluation"], active: true },
    { email: "mgr.k@x", display_name: "Управител К", role: "manager", store_name: K, is_regional: false, assigned_stores: null, notify_groups: null, active: true },
    { email: "sklad.k@x", display_name: "Склад К", role: "sklad", store_name: K, is_regional: false, assigned_stores: null, notify_groups: null, active: true },
    { email: "boss@x", display_name: "Шеф", role: "admin", store_name: "Централен офис", is_regional: false, assigned_stores: null, notify_groups: null, active: true },
  ];
}

class Mem implements Repo {
  sub: Sub;
  items: Item[] = [
    { sap_code: "14557", product_name: "ЛАМПА", unit: "бр.", qty: 2, std_price: 120, discount_pct: 50, proposed_price: 60, store_comment: "стар", photos: ["https://x/p.jpg", "javascript:x"], sort_order: 1 },
    { sap_code: "8014557", product_name: "КОШ", unit: "Бр", qty: 1, std_price: null, discount_pct: null, proposed_price: 7, store_comment: null, photos: null, sort_order: 2 },
  ];
  camp: Campaign = { id: "c1", title: "Кампания 11", status: "open", starts_on: "2026-11-27", ends_on: "2026-11-30", default_pct: 40 };
  us = users();
  settings: Record<string, unknown> = { revaluation_stores: "on", revaluation_approvers: JSON.stringify({ [K]: ["extra@x"] }) };
  log: (AuditEntry & { id: number })[] = [];
  mails: { to: string[]; subject: string; html: string }[] = [];
  pushes: { names: string[]; message: string }[] = [];
  updates = 0;
  failMailTo: string[] = [];
  constructor() {
    this.sub = { id: SID, campaign_id: "c1", store_name: K, status: "submitted", no_items: false, default_pct: 40, store_note: "бел.",
      submitted_at: SAT_DB, submitted_by: "Управител К", approved_at: null, approved_by: null, returned_at: null, returned_by: null,
      reopened_at: null, processed_at: null, processed_by: null };
  }
  async getSub(id: string) { return id === this.sub.id ? { ...this.sub } : null; }
  async getItems() { return this.items.map((x) => ({ ...x })); }
  async getCampaign(id: string) { return id === this.camp.id ? { ...this.camp } : null; }
  async activeUsers() { return this.us.filter((u) => u.active !== false); }
  async setting(k: string) { return this.settings[k] ?? null; }
  async updateSubmitted(id: string, sat: string, patch: Record<string, unknown>) {
    if (id !== this.sub.id || this.sub.status !== "submitted" || this.sub.submitted_at !== sat) return 0;
    Object.assign(this.sub, patch); this.updates++; return 1;
  }
  async audit(e: AuditEntry) { const id = this.log.length + 1; this.log.push({ ...e, id }); return id; }
  async firstSentMarker(sid: string, sat: string) {
    const r = this.log.find((x) => x.event === RV_SENT_EVENT && x.details.submission_id === sid && x.details.submitted_at === sat);
    return r ? r.id : null;
  }
  async sentMarker(sid: string, sat: string) {
    const r = this.log.find((x) => x.event === RV_SENT_EVENT && x.details.submission_id === sid && x.details.submitted_at === sat);
    return r ? r.details : null;
  }
  async sendEmail(to: string[], subject: string, html: string) {
    if (to.some((t) => this.failMailTo.indexOf(t) >= 0)) return false;
    this.mails.push({ to, subject, html }); return true;
  }
  async sendPush(names: string[], _t: string, message: string) { this.pushes.push({ names, message }); return true; }
}

async function call(m: Mem, body: unknown, nowMs = NOW, secret = SECRET) {
  const req = new Request("http://x/", { method: "POST", body: JSON.stringify(body) });
  const res = await handleRevaluation(req, () => m, () => ({ secret, nowMs }));
  return { status: res.status, d: await res.json() };
}
const tok = (email = "reg.k@x", sat = SAT, sid = SID, nowSec = Math.floor(NOW / 1000)) => signToken(SECRET, { sid, email, sat }, nowSec);
const HTML = "<div>писмо " + ACTIONS_MARKER + " край</div>";

// ── Токен ──────────────────────────────────────────────────────────────────
Deno.test("токен: валиден → същите данни; имейлът се нормализира", async () => {
  const t = await signToken(SECRET, { sid: SID, email: " Reg.K@X ", sat: SAT_DB }, 1000);
  const v = await verifyToken(SECRET, t, 1000);
  assert(v.ok, "валиден токен не мина");
  eq([v.claims.sid, v.claims.email, v.claims.sat, v.claims.exp], [SID, "reg.k@x", SAT, 1000 + TOKEN_TTL_SECONDS], "claims");
});
Deno.test("токен: подправен подпис / тяло / друга тайна → bad_token", async () => {
  const t = await tok();
  const [b, s] = t.split(".");
  const flip = (x: string) => x.slice(0, 5) + (x[5] === "A" ? "B" : "A") + x.slice(6);
  for (const bad of [b + "." + flip(s), flip(b) + "." + s, t + "x", "abc", "", b, null, 42]) {
    const v = await verifyToken(SECRET, bad, Math.floor(NOW / 1000));
    assert(!v.ok && v.reason === "bad_token", "мина подправен: " + String(bad).slice(0, 20));
  }
  const other = await verifyToken("друга-тайна-" + "y".repeat(40), t, Math.floor(NOW / 1000));
  assert(!other.ok, "мина с друга тайна");
});
Deno.test("токен: чужд имейл / друго submitted_at в тялото → подписът не съвпада", async () => {
  const t = await tok();
  const body = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/") + "==".slice(0, (4 - t.split(".")[0].length % 4) % 4)), (c) => c.charCodeAt(0))));
  for (const changed of [[body[0], "boss@x", body[2], body[3]], [body[0], body[1], "2026-11-28T08:56:00.000Z", body[3]], [body[0], body[1], body[2], body[3] + 999999]]) {
    const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(changed)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const v = await verifyToken(SECRET, b64 + "." + t.split(".")[1], Math.floor(NOW / 1000));
    assert(!v.ok && v.reason === "bad_token", "мина с подменено тяло " + JSON.stringify(changed));
  }
});
Deno.test("токен: изтекъл точно след 7 дни; на границата още е валиден", async () => {
  const t = await signToken(SECRET, { sid: SID, email: "a@b", sat: SAT }, 1000);
  assert((await verifyToken(SECRET, t, 1000 + TOKEN_TTL_SECONDS)).ok, "на границата трябва да е валиден");
  const v = await verifyToken(SECRET, t, 1000 + TOKEN_TTL_SECONDS + 1);
  assert(!v.ok && v.reason === "expired", "след срока трябва expired");
});
Deno.test("токен: къса тайна → грешка, не тих подпис", async () => {
  let threw = false;
  try { await signToken("short", { sid: SID, email: "a@b", sat: SAT }, 1); } catch (_) { threw = true; }
  assert(threw, "къса тайна трябва да гърми");
  const m = new Mem();
  const r = await call(m, { op: "view", t: await tok() }, NOW, "");
  eq(r.status, 503, "без тайна → 503");
});

// ── send_submit ─────────────────────────────────────────────────────────────
Deno.test("send_submit: отделно писмо на всеки получател с неговия токен; повторен → нищо", async () => {
  const m = new Mem();
  const r = await call(m, { op: "send_submit", submission_id: SID, html: HTML, subject: "Тема", store_no: "8" });
  eq(r.status, 200, "статус"); eq(r.d.sent, ["reg.k@x", "extra@x"], "получатели");
  eq(m.mails.length, 2, "две отделни писма");
  for (const mail of m.mails) {
    assert(mail.to.length === 1, "едно писмо = един получател");
    assert(mail.html.indexOf(ACTIONS_MARKER) < 0, "маркерът е заменен");
    const t = decodeURIComponent(/#t=([^"&]+)/.exec(mail.html)![1].replace(/&amp;/g, "&"));
    const v = await verifyToken(SECRET, t, Math.floor(NOW / 1000));
    assert(v.ok && v.claims.email === mail.to[0], "токенът в писмото е за получателя му");
    assert(mail.html.indexOf("&amp;a=return") > 0 && mail.html.indexOf("✅ Одобри") > 0 && mail.html.indexOf("↩ Върни с коментар") > 0, "двата бутона");
  }
  const again = await call(m, { op: "send_submit", submission_id: SID, html: HTML });
  eq([again.status, again.d.already, m.mails.length], [200, true, 2], "повторен send_submit не праща");
  eq(m.log.filter((x) => x.event === RV_SENT_EVENT)[0].details.store_no, "8", "№ на обекта е в маркера");
});
Deno.test("send_submit: без регионален → 400; без маркер → 400; стара бланка → 409; не 'submitted' → 409", async () => {
  const m = new Mem();
  m.us = m.us.filter((u) => !u.is_regional); m.settings.revaluation_approvers = null;
  eq((await call(m, { op: "send_submit", submission_id: SID, html: HTML })).d.reason, "no_regional", "без регионален");
  eq(m.mails.length, 0, "нищо не тръгва");
  const m2 = new Mem();
  eq((await call(m2, { op: "send_submit", submission_id: SID, html: "<p>без</p>" })).status, 400, "без маркер");
  eq((await call(m2, { op: "send_submit", submission_id: SID, html: HTML }, Date.parse(SAT) + 15 * 60_000 + 1)).d.reason, "too_late", "16-а минута");
  assert((await call(new Mem(), { op: "send_submit", submission_id: SID, html: HTML }, Date.parse(SAT) + 15 * 60_000)).status === 200, "точно 15 мин минава");
  const m3 = new Mem(); m3.sub.status = "approved";
  eq((await call(m3, { op: "send_submit", submission_id: SID, html: HTML })).d.reason, "not_submitted", "одобрена");
});
Deno.test("send_submit: всички писма паднали → 502; едното → ok с failed", async () => {
  const m = new Mem(); m.failMailTo = ["reg.k@x", "extra@x"];
  eq((await call(m, { op: "send_submit", submission_id: SID, html: HTML })).status, 502, "всички паднали");
  const m2 = new Mem(); m2.failMailTo = ["extra@x"];
  const r = await call(m2, { op: "send_submit", submission_id: SID, html: HTML });
  eq([r.status, r.d.sent, r.d.failed], [200, ["reg.k@x"], ["extra@x"]], "частично");
});

// ── view ────────────────────────────────────────────────────────────────────
Deno.test("view: данни, сборове, само четене", async () => {
  const m = new Mem();
  await call(m, { op: "send_submit", submission_id: SID, html: HTML, store_no: "8" });
  const r = await call(m, { op: "view", t: await tok() });
  eq(r.status, 200, "статус");
  eq([r.d.sub.store, r.d.sub.store_no, r.d.sub.campaign.title, r.d.approver, r.d.can_return], [K, "8", "Кампания 11", "Регионален К", true], "заглавни");
  eq(r.d.items.map((i: { unit: string; repeat: boolean; photos: string[] }) => [i.unit, i.repeat, i.photos.length]), [["БР", false, 1], ["БР", true, 0]], "редове");
  eq(r.d.sums, { rows: 2, std: 240, proposed: 120, diff: 120, no_price: 1 }, "сборове");
  eq([m.updates, m.sub.status], [0, "submitted"], "view не пише");
});
Deno.test("view: чужд одобряващ (вече не е регионален) → 403; несъществуваща бланка → 404", async () => {
  const m = new Mem();
  eq((await call(m, { op: "view", t: await tok("boss@x") })).d.reason, "not_approver", "не е одобряващ");
  eq((await call(m, { op: "view", t: await tok("reg.k@x", SAT, "99999999-2222-4333-8444-555555555555") })).status, 404, "няма бланка");
});

// ── approve ─────────────────────────────────────────────────────────────────
Deno.test("approve: patch като rvRegApprove + одит + известие до групата", async () => {
  const m = new Mem();
  const r = await call(m, { op: "approve", t: await tok() });
  eq(r.status, 200, "статус");
  eq([m.sub.status, m.sub.approved_by, m.sub.approved_at], ["approved", "Регионален К", new Date(NOW).toISOString()], "patch");
  const a = m.log.find((x) => x.event === RV_ACTION_EVENT)!;
  eq([a.user_email, a.details.action, a.details.source, a.details.submission_id], ["reg.k@x", "approve", "от имейл", SID], "audit_log");
  eq(m.mails.map((x) => x.to), [["eli@x"]], "имейл до групата 'revaluation'");
  eq(m.pushes.map((x) => x.names), [["Елица"]], "push до групата");
});
Deno.test("approve: повторно / след ново подаване / след връщане → 409 с кой и кога; без запис", async () => {
  const m = new Mem();
  const t = await tok();
  await call(m, { op: "approve", t });
  const again = await call(m, { op: "approve", t });
  eq([again.status, again.d.reason, again.d.by], [409, "approved", "Регионален К"], "вече одобрена");
  eq(m.updates, 1, "само един запис");
  const m2 = new Mem(); m2.sub.submitted_at = "2026-11-28T08:58:00+00:00";
  eq((await call(m2, { op: "approve", t })).d.reason, "resubmitted", "ново подаване");
  const m3 = new Mem(); Object.assign(m3.sub, { status: "draft", returned_at: "2026-11-28T08:57:00+00:00", returned_by: "Друг" });
  const r3 = await call(m3, { op: "approve", t });
  eq([r3.d.reason, r3.d.by], ["returned", "Друг"], "вече върната");
  eq(m2.updates + m3.updates, 0, "нищо не е записано");
});
Deno.test("approve: гонитба — статусът се сменя между проверката и UPDATE → 409, не презапис", async () => {
  const m = new Mem();
  const orig = m.updateSubmitted.bind(m);
  m.updateSubmitted = async (id, sat, p) => { Object.assign(m.sub, { status: "approved", approved_by: "Портал", approved_at: "2026-11-28T08:59:00Z" }); return orig(id, sat, p); };
  const r = await call(m, { op: "approve", t: await tok() });
  eq([r.status, r.d.reason, r.d.by, m.sub.approved_by], [409, "approved", "Портал", "Портал"], "гонитба");
  eq(m.log.filter((x) => x.event === RV_ACTION_EVENT).length, 0, "без одит при неуспех");
});
Deno.test("approve: изтекъл токен → 403 expired; подправен → 403 bad_token", async () => {
  const m = new Mem();
  const t = await tok("reg.k@x", SAT, SID, Math.floor(NOW / 1000) - TOKEN_TTL_SECONDS - 1);
  eq((await call(m, { op: "approve", t })).d.reason, "expired", "изтекъл");
  eq((await call(m, { op: "approve", t: "a.b" })).d.reason, "bad_token", "подправен");
  eq(m.updates, 0, "без запис");
});

// ── return ──────────────────────────────────────────────────────────────────
Deno.test("return: празен коментар → 400 без запис; с коментар → patch като rvRegReturn + известие до обекта", async () => {
  const m = new Mem();
  const t = await tok();
  eq((await call(m, { op: "return", t, note: "   " })).d.reason, "note_required", "празен");
  eq(m.updates, 0, "без запис");
  m.sub.no_items = true;
  const r = await call(m, { op: "return", t, note: "Липсва снимка" });
  eq(r.status, 200, "статус");
  eq([m.sub.status, m.sub.no_items, (m.sub as unknown as Record<string, unknown>).return_note, m.sub.returned_by, m.sub.approved_by, m.sub.approved_at],
    ["draft", false, "Липсва снимка", "Регионален К", null, null], "patch");
  eq(m.mails.map((x) => x.to), [["mgr.k@x", "sklad.k@x"]], "имейл до управител + склад");
  assert(m.pushes[0].message.indexOf("— Липсва снимка") > 0, "push с коментара");
  eq(m.log.find((x) => x.event === RV_ACTION_EVENT)!.details.action, "return", "одит");
});
Deno.test("return: извън дните на кампанията / изключен обект → 422 без запис", async () => {
  const m = new Mem(); m.camp.ends_on = "2026-11-27";
  eq((await call(m, { op: "return", t: await tok(), note: "x" })).status, 422, "кампанията е минала");
  const m2 = new Mem(); m2.settings.revaluation_stores = "Шумен";
  eq((await call(m2, { op: "return", t: await tok(), note: "x" })).status, 422, "обектът не е включен");
  eq(m.updates + m2.updates, 0, "без запис");
});

// ── помощни ─────────────────────────────────────────────────────────────────
Deno.test("правилата: регионален по низ от assigned_stores, неактивен не е; дата по София около полунощ", () => {
  const us = users(); us[0].assigned_stores = "{\"Кърджали\",Шумен}";
  us.push({ ...us[0], email: "old@x", active: false });
  eq(regionalsOf(us, K, {}).map((r) => r.email), ["reg.k@x"], "регионални");
  eq(sofiaDate(Date.parse("2026-11-30T22:30:00Z")), "2026-12-01", "00:30 в София е следващият ден");
  assert(!campaignOpenNow({ id: "c", title: "", status: "open", starts_on: "2026-11-27", ends_on: "2026-11-30", default_pct: null }, Date.parse("2026-11-30T22:30:00Z")), "след полунощ София — затворена");
  assert(actionsHtml("a.b").indexOf("odobri.html#t=a.b&amp;a=return") > 0, "връзката за връщане");
});

// ── audit_log се чете с публичния ключ: без токен, подпис и тайна ───────────
Deno.test("audit_log: в revaluation_email_sent / revaluation_email_action няма токен, подпис и тайна; полетата са по бял списък", async () => {
  const m = new Mem();
  await call(m, { op: "send_submit", submission_id: SID, html: HTML, subject: "Т", store_no: "8" });
  const sentTokens = m.mails.map((x) => decodeURIComponent(/#t=([^"&]+)/.exec(x.html)![1]));
  const t = await tok();
  await call(m, { op: "view", t });
  await call(m, { op: "approve", t });
  const m2 = new Mem();
  const t2 = await tok();
  await call(m2, { op: "return", t: t2, note: "бележка" });
  const all = m.log.concat(m2.log);
  eq(all.map((x) => x.event), [RV_SENT_EVENT, RV_ACTION_EVENT, RV_ACTION_EVENT], "три реда");
  const dump = JSON.stringify(all);
  for (const x of sentTokens.concat([t, t2])) {
    const [body, sig] = x.split(".");
    assert(dump.indexOf(x) < 0 && dump.indexOf(body) < 0 && dump.indexOf(sig) < 0, "токен / част от него в audit_log");
  }
  assert(dump.indexOf(SECRET) < 0, "тайната е в audit_log");
  assert(!/odobri\.html|#t=/.test(dump), "връзка в audit_log");
  const KEYS: Record<string, string[]> = {
    [RV_SENT_EVENT]: ["submission_id", "submitted_at", "recipients", "store_no"],
    [RV_ACTION_EVENT]: ["submission_id", "action", "source", "submitted_at", "note"],
  };
  for (const x of all) {
    eq(Object.keys(x).sort(), ["details", "event", "id", "store_name", "success", "user_email", "user_role"], "колони на реда");
    const extra = Object.keys(x.details).filter((k) => KEYS[x.event].indexOf(k) < 0);
    eq(extra, [], "непознато поле в details на " + x.event);
  }
});
