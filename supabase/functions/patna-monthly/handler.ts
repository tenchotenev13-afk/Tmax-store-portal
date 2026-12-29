// supabase/functions/patna-monthly/handler.ts
// „Пътна книжка“, етап 3 (26.12.2026, сесия patna-etap3) — месечният отчет и
// напомнянията. Вика се от pg_cron (patna-monthly-cron-schema.sql).
//
// {mode:"report"} — 10-о число, 09:00: заключва неподадените коли за МИНАЛИЯ
//   месец — активните и неактивните със записи в него (patna_months, submitted_by
//   = AUTO_BY). Последният ден без краен км първо се затваря с началния км на
//   следващия запис, ако вече има такъв. После праща отчета с
//   Excel до изключенията „включва“ на тема patna_monthly (notification_overrides;
//   Администрация → Известия). Няма получател → грешка и нищо не се заключва.
// {mode:"remind"} — 1-во и 5-о число, 09:00: писмо до собственика на активна
//   кола с неподаден минал месец; и на спряна временна кола със записи в него
//   (29.12.2026). Изключение „изключва“ на тема patna_remind го спира.
// Кола без нито един запис до края на месеца „още не е започнала“ — без напомняне,
//   без заключване и извън отчета (startedOnly).
// {mode, test:true, month?} — само admin с пропуск, който е и в patna_viewers
//   (решение на Тенчо, 29.12.2026: писмото носи чужди книжки): писмата отиват САМО
//   до него, нищо не се заключва и не се отбелязва; в отчета колите, които биха се
//   заключили, се показват като заключени. Същото прави test_email на темата —
//   той се задава в Администрация → Известия и списъкът не важи за него.
//
// Второ пускане: маркерът е notification_log (topic_key, ref_key) — един ред на
//   месец (и на напомняне) и човек. Редът се записва ПРЕДИ пращането и се маха
//   при провал — повторно пускане праща само на останалите. Прати ли се на
//   поне един, второ пускане вече не заключва (admin може да е отворил месец).
//
// Кой вика: service ключ, x-cron-key, admin с пропуск; докато CRON_KEY не е
//   зададен — и кронът с публичния ключ, но само с точното тяло и в своя ден и
//   час по София. Отговорът носи само бройки, без имена и адреси.
import { type Caller, DENIED, identifyCaller } from "../_shared/caller.ts";
import { AUTO_BY, buildReport, type Entry, HttpError, isSwap, type Month, needMonth, type Repo, type Report, type Row, sofiaToday, type User } from "../patna-api/handler.ts";
import { patnaDM, patnaMonthName, patnaPlate, patnaRepSum, patnaXlBook } from "./xlsx-book.js";

export const TOPIC_REPORT = "patna_monthly";
export const TOPIC_REMIND = "patna_remind";
export const BOOK_URL = "https://tenchotenev13-afk.github.io/patna-knizhka/";
const CRON_HOUR = 9;

export type Topic = { key: string; active: boolean; test_email: string | null };
export type Override = { user_email: string; mode: string; channel: string | null };
export type Mail = { to: string; subject: string; html: string; attachments?: { filename: string; content: string }[] };
export interface MonthlyRepo extends Pick<Repo, "getUser" | "vehicles" | "entries" | "months" | "lastBefore" | "names" | "submitMonth" | "firstAfter" | "isViewer"> {
  closeDay(id: number, endKm: number): Promise<boolean>;       // само end_km и само ако още е празен
  topic(key: string): Promise<Topic | null>;
  overrides(key: string): Promise<Override[]>;
  activeEmails(emails: string[]): Promise<string[]>;            // с малки букви
  logged(topic: string, refs: string[]): Promise<string[]>;     // кои маркери вече ги има
  reserve(topic: string, ref: string, detail: string): Promise<boolean>;   // false = вече има такъв
  release(topic: string, ref: string): Promise<void>;
  status(topic: string, text: string, recipients: number, ran: boolean): Promise<void>;
  send(m: Mail): Promise<boolean>;
}
// deno-lint-ignore no-explicit-any
export type Sheet = any;   // SheetJS — подава се отвън, за да се тества без мрежа

type Mode = "report" | "remind";
type Result = { sent: number; failed: number; already: number; locked?: number; closed?: number; skipped?: string };

// ── Дати ──────────────────────────────────────────────────────────────────
export function prevMonth(today: string): string {
  const [y, m] = today.split("-").map(Number);
  return m === 1 ? (y - 1) + "-12" : y + "-" + String(m - 1).padStart(2, "0");
}
function sofiaHour(nowMs: number): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", hour: "2-digit", hourCycle: "h23" }).format(new Date(nowMs)));
}
const dayOf = (today: string) => Number(today.slice(8));

// Публичният ключ сам по себе си не е право: минава само това, което и без това
// праща кронът — точното тяло, в неговия ден и час.
export function cronWindow(body: Row, nowMs: number): boolean {
  if (Object.keys(body).length !== 1 || sofiaHour(nowMs) !== CRON_HOUR) return false;
  const d = dayOf(sofiaToday(nowMs));
  return body.mode === "report" ? d === 10 : body.mode === "remind" ? d === 1 || d === 5 : false;
}

// ── Писмата ───────────────────────────────────────────────────────────────
type Car = Row & { vehicle: { id: number; plate: string; make: string | null; user_email: string | null; active: boolean; temporary: boolean }; driver_name: string | null; submitted: boolean };
type Sum = { rows: Entry[]; warn: { km: number; from_day: string; to_day: string }[]; km: number; gap: number; sent: string; auto: boolean };
const sumOf = (v: Car) => patnaRepSum(v) as Sum;
const openDays = (s: Sum) => s.rows.filter((e) => e.end_km === null && !isSwap(e)).map((e) => patnaDM(e.day));

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const TD = "padding:7px 8px;border-bottom:1px solid #e5e7eb;font-size:13px;vertical-align:top;";
const cell = (html: string, right = false) => '<td style="' + TD + (right ? "text-align:right;white-space:nowrap;" : "") + '">' + html + "</td>";
const head = (t: string, right = false) => '<th style="padding:7px 8px;border-bottom:2px solid #1E2761;font-size:12px;text-align:' + (right ? "right" : "left") + ';">' + t + "</th>";

function shell(title: string, sub: string, body: string, banner: string): string {
  return '<!DOCTYPE html><html lang="bg"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:16px;background:#e8ecf3;font-family:Segoe UI,Arial,sans-serif;color:#111827;">' +
    '<div style="max-width:720px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;">' +
    '<div style="background:#1E2761;padding:20px 24px;"><h1 style="color:#fff;font-size:20px;margin:0 0 4px;">' + esc(title) + "</h1>" +
    '<p style="color:#CADCFC;font-size:13px;margin:0;">' + esc(sub) + "</p></div>" +
    '<div style="padding:20px 24px;font-size:14px;line-height:1.5;">' +
    (banner ? '<p style="background:#fef3c7;padding:8px 10px;border-radius:6px;font-size:12px;margin:0 0 14px;">' + esc(banner) + "</p>" : "") +
    body + "</div></div></body></html>";
}

export function reportMail(rep: Report, to: string, content: string, banner: string): Mail {
  const name = patnaMonthName(rep.month), cars = rep.vehicles as Car[];
  let km = 0, days = 0, gap = 0, rows = "", notes = "";
  for (const v of cars) {
    const s = sumOf(v), open = openDays(s);
    km += s.km; days += s.rows.length; gap += s.gap;
    rows += "<tr>" + cell("<b>" + esc(patnaPlate(v.vehicle)) + "</b>") + cell(esc(v.driver_name || "—")) + cell(String(s.km), true) +
      cell(String(s.rows.length), true) + cell(String(s.gap), true) +
      cell(s.auto ? "Заключен автоматично" : s.sent ? "Подаден " + patnaDM(s.sent) : "Неподаден") + "</tr>";
    if (open.length) notes += "<li>" + esc(patnaPlate(v.vehicle)) + ": без краен км за " + open.join(", ") + " — тези дни не влизат в сбора.</li>";
  }
  const total = (n: number) => '<td style="' + TD + 'text-align:right;font-weight:700;">' + n + "</td>";
  const body = '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;"><thead><tr>' + head("Кола") + head("Шофьор") + head("Км", true) + head("Дни", true) +
    head("Дупки (км)", true) + head("Статус") + "</tr></thead><tbody>" + rows +
    '<tr><td colspan="2" style="' + TD + 'font-weight:700;">ОБЩО</td>' + total(km) + total(days) + total(gap) + '<td style="' + TD + '"></td></tr></tbody></table></div>' +
    (notes ? '<ul style="margin:14px 0 0;padding-left:18px;font-size:13px;">' + notes + "</ul>" : "") +
    '<p style="margin:16px 0 0;">Подробностите по коли и дни са в прикачения Excel.</p>' +
    '<p style="margin:8px 0 0;font-size:12px;color:#6b7280;">Дупки — километри между два записа без вписан курс.</p>';
  return { to, subject: (banner ? "(тест) " : "") + "Пътни книжки — " + name, html: shell("Пътни книжки", name, body, banner),
    attachments: [{ filename: "Пътни книжки " + rep.month.slice(5) + "." + rep.month.slice(0, 4) + ".xlsx", content }] };
}

export function remindMail(month: string, cars: Car[], to: string, banner: string): Mail {
  const name = patnaMonthName(month);
  let body = "<p style=\"margin:0 0 14px;\">Прегледай и подай <b>" + name + "</b> до 9-о число. На 10-о месецът се заключва автоматично и отива в счетоводството.</p>";
  for (const v of cars) {
    const s = sumOf(v), open = openDays(s);
    body += '<div style="border:1px solid #e5e7eb;border-radius:8px;padding:10px 14px;margin:0 0 12px;"><b>' +
      esc([patnaPlate(v.vehicle), v.vehicle.make].filter(Boolean).join(" · ")) + "</b><br>" + s.km + " км · " + s.rows.length + (s.rows.length === 1 ? " ден" : " дни") +
      (s.rows.length ? "" : "<br>Няма записи за месеца.") +
      s.warn.map((w) => "<br>Дупка: " + w.km + " км между " + patnaDM(w.from_day) + " и " + patnaDM(w.to_day)).join("") +
      (open.length ? "<br>Без краен км: " + open.join(", ") + " — попълни го, иначе месецът не се подава." : "") + "</div>";
  }
  body += '<p style="margin:18px 0 0;"><a href="' + BOOK_URL + '" style="display:inline-block;background:#1E2761;color:#fff;text-decoration:none;font-weight:700;padding:11px 24px;border-radius:7px;">Отвори пътната книжка</a></p>';
  return { to, subject: (banner ? "(тест) " : "") + "Пътна книжка — подай " + name, html: shell("Пътна книжка", name, body, banner) };
}

// ── Пращане с маркер ──────────────────────────────────────────────────────
// Никога не хвърля: провалът на едно писмо не спира другите.
async function sendOnce(repo: MonthlyRepo, topic: string, ref: string, mail: Mail, r: Result): Promise<void> {
  let mine = false;
  try {
    mine = await repo.reserve(topic, ref, mail.subject);
    if (!mine) { r.already++; return; }
    if (await repo.send(mail)) { r.sent++; return; }
    console.error("patna-monthly " + topic + ": писмото не е изпратено (" + ref.split(":")[0] + ")");
  } catch (e) { console.error("patna-monthly " + topic + ":", e); }
  r.failed++;
  if (mine) {
    try { await repo.release(topic, ref); }
    catch (e) { console.error("patna-monthly " + topic + ": маркерът остана след провал — махни го на ръка:", e); }
  }
}
async function sendTest(repo: MonthlyRepo, mail: Mail, r: Result): Promise<void> {
  try { if (await repo.send(mail)) { r.sent++; return; } } catch (e) { console.error("patna-monthly тест:", e); }
  r.failed++;
}

// Същата база, но без колите, които до края на месеца нямат НИТО ЕДИН запис.
// Кола със стари записи и празен месец остава — с 0 км.
function startedOnly(repo: MonthlyRepo, month: string): MonthlyRepo {
  const { next } = needMonth(month);
  return { ...repo, vehicles: async (email) => {
    const all = await repo.vehicles(email), last = await Promise.all(all.map((v) => repo.lastBefore(v.id, next)));
    return all.filter((_v, i) => last[i]);
  } };
}

// ── Отчетът на 10-о число ─────────────────────────────────────────────────
// Кои коли се заключват (същите, които влизат в отчета) и кой отворен последен ден
// има краен км в следващия запис. Само чете.
type Lock = { vehicle_id: number; close: { id: number; end_km: number } | null };
async function toLock(repo: MonthlyRepo, month: string): Promise<Lock[]> {
  const m = needMonth(month);
  const [cars, months, entries] = await Promise.all([repo.vehicles(null), repo.months(m.first), repo.entries(null, m.first, m.next)]);
  const out: Lock[] = [];
  for (const v of cars) {
    const last = entries.filter((e) => e.vehicle_id === v.id).pop();   // подредени са по ден
    if (months.some((x) => x.vehicle_id === v.id) || (!v.active && !last)) continue;
    const next = last && last.end_km === null && !isSwap(last) ? await repo.firstAfter(v.id, last.day) : null;
    out.push({ vehicle_id: v.id, close: last && next && next.start_km >= last.start_km ? { id: last.id, end_km: next.start_km } : null });
  }
  return out;
}
async function runReport(repo: MonthlyRepo, X: Sheet, month: string, testTo: string | null, nowMs: number): Promise<Result> {
  const r: Result = { sent: 0, failed: 0, already: 0, locked: 0, closed: 0 };
  const first = needMonth(month).first;
  const xlsx = (rep: Report) => X.write(patnaXlBook(X, rep), { type: "base64", bookType: "xlsx" }) as string;

  if (testTo) {
    // Както ще изглежда след заключването, но само в паметта.
    const plan = await toLock(repo, month);
    const fake = plan.map(({ vehicle_id }): Month => ({ vehicle_id, month: first, submitted_at: new Date(nowMs).toISOString(), submitted_by: AUTO_BY }));
    const rep = await buildReport({ vehicles: repo.vehicles, lastBefore: repo.lastBefore, names: repo.names,
      entries: async (id, from, to) => (await repo.entries(id, from, to)).map((e) => ({ ...e, end_km: plan.find((p) => p.close?.id === e.id)?.close!.end_km ?? e.end_km })),
      months: async (m) => [...await repo.months(m), ...fake] }, month);
    await sendTest(repo, reportMail(rep, testTo, xlsx(rep), "ТЕСТ — нищо не е заключено. Така ще изглежда писмото, ако днес беше 10-о число."), r);
    return r;
  }

  const want = (await repo.overrides(TOPIC_REPORT)).filter((o) => o.mode === "include" && o.channel !== "push").map((o) => o.user_email.toLowerCase());
  const to = want.length ? await repo.activeEmails([...new Set(want)]) : [];
  if (!to.length) throw new Error("няма получател за отчета (изключение „включва“ на тема " + TOPIC_REPORT + ") — нищо не е заключено");
  const ref = (email: string) => month + ":" + email;
  const done = await repo.logged(TOPIC_REPORT, to.map(ref));
  if (done.length === to.length) { r.already = to.length; return r; }

  if (!done.length) {
    // submitMonth връща null, ако човекът го е подал междувременно — остава неговото.
    // Краят на деня — преди заключването: спре ли по средата, повторното пускане довършва.
    for (const { vehicle_id, close } of await toLock(repo, month)) {
      if (close && await repo.closeDay(close.id, close.end_km)) r.closed!++;
      if (await repo.submitMonth(vehicle_id, first, AUTO_BY)) r.locked!++;
    }
  }
  const rep = await buildReport(repo, month), content = xlsx(rep);
  for (const email of to) await sendOnce(repo, TOPIC_REPORT, ref(email), reportMail(rep, email, content, ""), r);
  return r;
}

// ── Напомнянето на 1-во и 5-о число ───────────────────────────────────────
async function runRemind(repo: MonthlyRepo, month: string, day: number, testTo: string | null): Promise<Result> {
  const r: Result = { sent: 0, failed: 0, already: 0 };
  const rep = await buildReport(repo, month), by = new Map<string, Car[]>();
  for (const v of rep.vehicles as Car[]) {
    const owner = (v.vehicle.user_email || "").toLowerCase();
    // Спряна временна кола е тук само ако има записи в месеца (buildReport).
    if ((!v.vehicle.active && !v.vehicle.temporary) || v.submitted || !owner) continue;
    by.set(owner, [...(by.get(owner) || []), v]);
  }
  if (!by.size) return r;
  const off = (await repo.overrides(TOPIC_REMIND)).filter((o) => o.mode === "exclude").map((o) => o.user_email.toLowerCase());
  const active = await repo.activeEmails([...by.keys()]);
  const slot = day < 5 ? "1" : "5";
  for (const [email, cars] of by) {
    if (off.includes(email) || !active.includes(email)) continue;
    if (testTo) await sendTest(repo, remindMail(month, cars, testTo, "ТЕСТ — писмото е за " + (cars[0].driver_name || email) + "."), r);
    else await sendOnce(repo, TOPIC_REMIND, month + ":" + slot + ":" + email, remindMail(month, cars, email, ""), r);
  }
  return r;
}

// ── HTTP ──────────────────────────────────────────────────────────────────
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (status: number, reason: string, error: string) => json({ ok: false, reason, error }, status);

// nowMs — само за тестовете.
export async function handleMonthly(req: Request, getRepo: () => MonthlyRepo, X: Sheet, nowMs?: number): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail(405, "bad_method", "Непозволен метод.");
  let raw: unknown;
  try { raw = await req.json(); } catch { return fail(400, "bad_request", "Невалидна заявка."); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail(400, "bad_request", "Невалидна заявка.");
  const body = raw as Row, now = nowMs ?? Date.now(), today = sofiaToday(now);

  // CALLER_CHECK=observe нарочно не важи тук.
  const caller: Caller = await identifyCaller(req, body, Math.floor(now / 1000));
  if (caller.kind === "none" && (Deno.env.get("CRON_KEY") || !cronWindow(body, now))) return json(DENIED, 401);
  if (body.mode !== "report" && body.mode !== "remind") return fail(400, "bad_mode", "Непознат режим.");
  const mode: Mode = body.mode, key = mode === "report" ? TOPIC_REPORT : TOPIC_REMIND, test = body.test === true;

  let repo: MonthlyRepo | null = null;
  try {
    repo = getRepo();
    let me: User | null = null;
    if (caller.kind === "session") {
      me = await repo.getUser(caller.session.uid);
      if (!me || me.active !== true || me.role !== "admin") return fail(403, "forbidden", "Само администратор може да пуска отчета.");
    }
    if (test && !me) return fail(400, "bad_request", "Тестът иска вход на администратор.");
    if (test && !await repo.isViewer(me!.email)) return fail(403, "forbidden", "Тестовият отчет е само за хората, които виждат всички пътни книжки.");
    if (!test && body.month !== undefined) return fail(400, "bad_request", "Месец се избира само при тест — отчетът е винаги за миналия.");
    if (!test && (mode === "report") !== (dayOf(today) >= 10)) {
      return fail(409, "wrong_day", mode === "report" ? "Отчетът заключва месеца — пуска се от 10-о число нататък." : "Напомнянето е до 9-о число — после месецът е заключен.");
    }
    const month = test && body.month !== undefined ? needMonth(body.month).first.slice(0, 7) : prevMonth(today);

    const topic = await repo.topic(key);
    if (!test && !topic) throw new Error("няма тема " + key + " в notification_topics");
    if (!test && !topic!.active) return json({ ok: true, mode, month, skipped: "темата е изключена" }, 200);
    const testTo = test ? me!.email : topic!.test_email || null;
    const cars = startedOnly(repo, month);
    const r = mode === "report" ? await runReport(cars, X, month, testTo, now) : await runRemind(cars, month, dayOf(today), testTo);

    if (!test) {
      await repo.status(key, (r.failed ? "ГРЕШКА: " : "ok: ") + r.sent + " писма, " + r.failed + " неуспешни, " + r.already + " вече пратени" +
        (r.locked ? ", заключени " + r.locked : "") + (r.closed ? ", затворени дни " + r.closed : "") + " (" + month + ")" + (testTo ? " (тест)" : ""), r.sent, !r.failed);
    }
    return json({ ok: !r.failed, mode, month, test: !!testTo, ...r, ...(r.failed ? { error: "Неизпратени писма: " + r.failed } : {}) }, r.failed ? 502 : 200);
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.reason, e.message);
    console.error("patna-monthly " + mode + ":", e);
    if (!test && repo) {
      try { await repo.status(key, "ГРЕШКА: " + String((e as Error).message || e).slice(0, 200), 0, false); }
      catch (e2) { console.error("patna-monthly: и статусът не се записа:", e2); }
    }
    return fail(500, "internal", "Отчетът не мина — виж логовете.");
  }
}
