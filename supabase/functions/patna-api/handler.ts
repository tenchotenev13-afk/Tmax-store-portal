// supabase/functions/patna-api/handler.ts
// „Пътна книжка“, етапи 1 и 2а (24.12.2026, patna-etap1 / patna-etap2a) — единственият път до
// patna_vehicles / patna_entries / patna_months / patna_viewers. anon и
// authenticated нямат права върху тях (patna-schema.sql).
//
// Ред на всяка заявка: пропуск (identifyCaller, body.session) → човекът от
// users по uid (имейл, роля, активност — в момента, не от 12-часовия пропуск)
// → право → действие. Service ключът и CALLER_CHECK=observe не минават: без
// пропуск няма чия книжка да се отвори.
//
// Права: пише само собственикът на колата (patna_vehicles.user_email); чете
// собственикът или имейл от patna_viewers. Никоя роля НЕ дава достъп до чужда
// книжка — нито admin (29.12.2026), нито accounting: регионалните са с тях.
// Отваря подаден месец само admin.
//
// Действия: my (всички мои коли; неактивните — с active:false; home_city и top_destinations —
// до 4 най-чести „Б“ от „А - Б - А“ за 90 дни; can_view_all — има ли екран „Справка“) · set_home_city {vehicle_id, city} (1–80 знака) · list {vehicle_id, month} · save_day {vehicle_id, day,
// start_km, route} (застъпване със следващия запис → отказ) · edit_day {id, start_km, end_km, route, note} (само
// подадените полета; застъпване със съседен ден → отказ, дупка — не) ·
// fill_gap {vehicle_id, day, start_km, end_km, route} · delete_day {id} · submit_month / reopen_month
// {vehicle_id, month} (list / report: auto_closed — месецът е заключен от patna-monthly на
// 10-о число, не е подаден; reopen_month отваря и него) · report {month} (всички коли, с driver_name;
// неактивна без записи в месеца се пропуска, активна без записи — не) · ocr_km {vehicle_id, image} (само активна моя кола; чете
// километража от снимка през Gemini — ocr.ts, с повтор и резервен модел; нищо не записва, без дневен лимит). month — "ГГГГ-ММ".
// add_vehicle {plate, make?} — временна кола (29.12.2026): само за човек, който вече има кола; най-много
// MAX_TEMP активни временни; номерът се нормализира (normPlate) и може да е и при друг човек; моя
// неактивна кола със същия номер се активира като временна, нов ред не се прави ·
// stop_vehicle {vehicle_id, end_km?} — само своя временна; отворен последен ден иска краен км
// (попълва се само той, и в заключен месец, както при save_day). Спряна временна кола се редактира и
// подава до заключването.
// Грешките — { ok:false, reason, error }. patna_import_raw не се чете оттук.
import { callerAllowed, DENIED, identifyCaller } from "../_shared/caller.ts";
import { readOdometer } from "./ocr.ts";

// ── Типове ────────────────────────────────────────────────────────────────
export type Row = Record<string, unknown>;
export type User = { id: string; email: string; role: string; active: boolean | null };
export type Vehicle = { id: number; plate: string; make: string | null; user_email: string | null; active: boolean; home_city: string | null; temporary: boolean };
export type Entry = {
  id: number; vehicle_id: number; user_email: string; day: string;
  start_km: number; end_km: number | null; route: string | null; note: string | null;
};
export type Month = { vehicle_id: number; month: string; submitted_at: string; submitted_by: string };
export type EntryPatch = Partial<Pick<Entry, "start_km" | "end_km" | "route" | "note">>;
export type SaveDay = { vehicle_id: number; day: string; start_km: number; route: string | null; user_email: string };
export type FillGap = SaveDay & { end_km: number };
export type FillResult = { blocked: string; start_km?: number; end_km?: number } | { entry: Entry };
export type SaveResult =
  | { blocked: string; last_km?: number; last_day?: string }
  | { entry: Entry; closed_day: string | null };
export interface Repo {
  getUser(id: string): Promise<User | null>;
  isViewer(email: string): Promise<boolean>;
  names(emails: string[]): Promise<{ email: string; display_name: string | null }[]>;
  vehicles(email: string | null): Promise<Vehicle[]>;           // null = всички
  vehicle(id: number): Promise<Vehicle | null>;
  entries(vehicleId: number | null, from: string, to: string): Promise<Entry[]>;   // [from, to), по ден
  lastBefore(vehicleId: number, day: string | null): Promise<Entry | null>;        // null = последният изобщо
  firstAfter(vehicleId: number, day: string): Promise<Entry | null>;
  entry(id: number): Promise<Entry | null>;
  months(month: string): Promise<Month[]>;
  isSubmitted(vehicleId: number, month: string): Promise<boolean>;
  saveDay(d: SaveDay): Promise<SaveResult>;                     // rpc patna_save_day — една транзакция
  fillGap(d: FillGap): Promise<FillResult>;                     // rpc patna_fill_gap — една транзакция
  setHomeCity(vehicleId: number, city: string): Promise<boolean>;
  addVehicle(email: string, plate: string, make: string | null): Promise<Vehicle | null>;   // null = човекът вече има този номер
  setVehicle(id: number, patch: Partial<Pick<Vehicle, "active" | "temporary" | "make">>): Promise<Vehicle | null>;
  updateEntry(id: number, patch: EntryPatch): Promise<Entry | null>;
  deleteEntry(id: number): Promise<boolean>;
  submitMonth(vehicleId: number, month: string, by: string): Promise<Month | null>;  // null = вече е подаден
  reopenMonth(vehicleId: number, month: string): Promise<boolean>;
}

export class HttpError extends Error {
  constructor(public status: number, public reason: string, message: string) { super(message); }
}

// ── Константи и проверки на входа ─────────────────────────────────────────
export const SWAP_NOTE = "смяна на кола";      // същият низ е и в rpc patna_save_day
export const AUTO_BY = "автоматично (10-то)";    // submitted_by на месец, заключен от patna-monthly
export const MAX_KM = 9_999_999;
export const MAX_TEXT = 500;
export const MAX_IMAGE = 1.5 * 1024 * 1024;      // знака base64
export const KM_JUMP = 2000;
export const MAX_CITY = 80;
export const MAX_MAKE = 60;
export const MAX_TEMP = 2;                       // активни временни коли на човек
export const TOP_DAYS = 90;
export const TOP_LIMIT = 4;

const bad = (m: string) => new HttpError(400, "bad_request", m);
const forbidden = (m: string) => new HttpError(403, "forbidden", m);

function needId(v: unknown, what: string): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v <= 0) throw bad("Невалиден номер на " + what + ".");
  return v;
}
export function needDay(v: unknown): string {
  const d = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + "T00:00:00Z") : null;
  if (!d || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw bad("Невалидна дата.");
  return v as string;
}
// "ГГГГ-ММ" → първо число на месеца и на следващия.
export function needMonth(v: unknown): { first: string; next: string } {
  if (typeof v !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw bad("Невалиден месец (ГГГГ-ММ).");
  const [y, m] = v.split("-").map(Number);
  const next = m === 12 ? (y + 1) + "-01" : y + "-" + String(m + 1).padStart(2, "0");
  return { first: v + "-01", next: next + "-01" };
}
function needKm(v: unknown, what: string): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0 || v > MAX_KM) {
    throw bad(what + " трябва да е цяло положително число.");
  }
  return v;
}
function optText(v: unknown, what: string): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw bad("Невалиден текст: " + what + ".");
  const s = v.trim();
  if (s.length > MAX_TEXT) throw bad(what + " — най-много " + MAX_TEXT + " знака.");
  return s || null;
}
// Главни букви, без интервали и тирета, кирилските двойници → латиница (номерата в базата са на латиница).
const CYR = "АВЕКМНОРСТУХ", LAT = "ABEKMHOPCTYX";
export const normPlate = (s: string) => s.toUpperCase().replace(/[\s\-–—]/g, "").replace(/[АВЕКМНОРСТУХ]/g, (c) => LAT[CYR.indexOf(c)]);
function needPlate(v: unknown): string {
  const p = typeof v === "string" ? normPlate(v) : "";
  if (!p) throw bad("Напиши номера на колата.");
  if (!/^(?=.*\d)[A-Z0-9]{4,10}$/.test(p)) throw bad("Невалиден номер — от 4 до 10 букви и цифри, напр. CB1234AB.");
  return p;
}
// JPEG в base64, без „data:“ префикс.
function needImage(v: unknown): string {
  if (typeof v !== "string" || !v) throw bad("Няма снимка.");
  if (v.length > MAX_IMAGE) throw new HttpError(413, "image_too_large", "Снимката е твърде голяма");
  if (!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v)) throw bad("Невалидна снимка.");
  return v;
}
const ddmm = (iso: string) => iso.slice(8, 10) + "." + iso.slice(5, 7);
const mmyyyy = (first: string) => first.slice(5, 7) + "." + first.slice(0, 4);
const monthOf = (day: string) => day.slice(0, 7) + "-01";
const same = (a: string | null, b: string) => !!a && a.toLowerCase() === b.toLowerCase();
export function sofiaToday(nowMs: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowMs));
}

// ── Сметки ────────────────────────────────────────────────────────────────
export const isSwap = (e: Entry) => e.end_km === null && (e.note || "").trim() === SWAP_NOTE;
export const kmDriven = (e: Entry): number | null => e.end_km === null ? null : e.end_km - e.start_km;
const lastKm = (e: Entry) => e.end_km ?? e.start_km;

// prev — последният запис преди месеца: дупката през границата се показва в
// месеца на по-късния запис (само там). Ред без end_km не дава дупка — няма от
// кой км да се смята; подаването го спира отделно (освен „смяна на кола“).
export function gaps(entries: Entry[], prev: Entry | null): Row[] {
  const out: Row[] = [];
  let p = prev;
  for (const e of entries) {
    if (p && p.end_km !== null && p.end_km < e.start_km) {
      const km = e.start_km - p.end_km;
      out.push({ km, from_day: p.day, to_day: e.day, start_km: p.end_km, end_km: e.start_km,
        text: km + " км без записан курс между " + ddmm(p.day) + " и " + ddmm(e.day) });
    }
    p = e;
  }
  return out;
}
function monthView(v: Vehicle, entries: Entry[], prev: Entry | null, m: Month | null): Row {
  const rows = entries.map((e) => ({ ...e, km_driven: kmDriven(e) }));
  return {
    vehicle: v, rows, total_km: rows.reduce((s, r) => s + (r.km_driven ?? 0), 0),
    warnings: gaps(entries, prev),
    submitted: !!m, submitted_at: m ? m.submitted_at : null, submitted_by: m ? m.submitted_by : null,
    auto_closed: !!m && m.submitted_by === AUTO_BY,
  };
}

// „А - Б - А“ → „Б“; всеки друг вид → null. Тирето е разделител само с интервал
// поне от едната страна (в старите записи има „Трявна -Димитровград“).
export function destination(route: string | null): string | null {
  const p = (route || "").trim().split(/\s+[-–—]\s*|\s*[-–—]\s+/).map((x) => x.trim());
  return p.length === 3 && p[1] && p[0] && p[0].toLowerCase() === p[2].toLowerCase() ? p[1] : null;
}
// По брой; при равен брой — по-скоро карането е първо. Главни / малки букви не
// правят отделен град; изписването е от последния запис.
export function topDestinations(entries: Entry[]): string[] {
  const by = new Map<string, { name: string; n: number; day: string }>();
  for (const e of entries) {
    const name = destination(e.route);
    if (!name) continue;
    const k = name.toLowerCase(), x = by.get(k);
    if (!x) by.set(k, { name, n: 1, day: e.day });
    else { x.n++; if (e.day >= x.day) { x.day = e.day; x.name = name; } }
  }
  return [...by.values()].sort((a, b) => b.n - a.n || (a.day < b.day ? 1 : -1)).slice(0, TOP_LIMIT).map((x) => x.name);
}
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

// ── Права ─────────────────────────────────────────────────────────────────
const NO_VIEW = "Нямате достъп до тази пътна книжка.";
const NOT_OWNER = "Само човекът, на когото е колата, може да променя книжката ѝ.";
async function canViewAll(repo: Repo, u: User): Promise<boolean> {
  return await repo.isViewer(u.email);
}
async function needVehicle(repo: Repo, id: unknown): Promise<Vehicle> {
  const v = await repo.vehicle(needId(id, "кола"));
  if (!v) throw new HttpError(404, "not_found", "Няма такава кола.");
  return v;
}
async function needOwn(repo: Repo, u: User, id: unknown): Promise<Vehicle> {
  const v = await needVehicle(repo, id);
  if (!same(v.user_email, u.email)) throw forbidden(NOT_OWNER);
  return v;
}
const submittedError = (first: string) =>
  new HttpError(409, "month_submitted", "Месец " + mmyyyy(first) + " вече е подаден или заключен — промени не се приемат.");
async function needOpenMonth(repo: Repo, vehicleId: number, day: string): Promise<void> {
  if (await repo.isSubmitted(vehicleId, monthOf(day))) throw submittedError(monthOf(day));
}
async function needOwnEntry(repo: Repo, u: User, id: unknown): Promise<Entry> {
  const e = await repo.entry(needId(id, "запис"));
  if (!e) throw new HttpError(404, "not_found", "Няма такъв запис.");
  await needOwn(repo, u, e.vehicle_id);
  await needOpenMonth(repo, e.vehicle_id, e.day);
  return e;
}
// Отказите на rpc patna_save_day — същите правила, проверени под заключване.
function saveBlocked(r: { blocked: string; last_km?: number; last_day?: string }, d: SaveDay): HttpError {
  switch (r.blocked) {
    case "vehicle": return new HttpError(404, "not_found", "Няма такава кола.");
    case "owner": return forbidden(NOT_OWNER);
    case "submitted": return submittedError(monthOf(d.day));
    case "exists": return new HttpError(409, "exists", "За " + ddmm(d.day) + " вече има запис за тази кола — редактирай него.");
    case "km": return new HttpError(400, "km_too_low",
      "Началният км (" + d.start_km + ") е по-малък от последния записан — " + r.last_km + " км на " + ddmm(String(r.last_day)) + ".");
    // Само от rpc-то преди миграцията patna_save_day_locked.
    case "prev_submitted": return new HttpError(409, "prev_month_submitted",
      "Записът за " + ddmm(String(r.last_day)) + " е без краен км, а месецът му вече е подаден или заключен. Помоли администратор да отвори месец " +
      mmyyyy(monthOf(String(r.last_day))) + ".");
  }
  return new HttpError(500, "internal", "Записът е отказан от базата (" + r.blocked + ").");
}

// Отказите на rpc patna_fill_gap.
function fillBlocked(r: { blocked: string; start_km?: number; end_km?: number }, d: FillGap): HttpError {
  switch (r.blocked) {
    case "no_gap": return new HttpError(409, "no_gap", "Денят " + ddmm(d.day) + " не е между два записа с попълнени километри.");
    case "gap_km": return new HttpError(400, "gap_km",
      "Километрите не съвпадат със съседните записи — трябва да са от " + r.start_km + " до " + r.end_km + ".");
  }
  return saveBlocked(r, d);
}
const overlap = (day: string) => new HttpError(409, "overlap", "Застъпва " + ddmm(day));
// Застъпване със съседните записи при редакция. Гледа се само променената
// страна: ред, заварен със застъпване, пак приема бележка и маршрут.
async function needNoOverlap(repo: Repo, e: Entry, n: Entry): Promise<void> {
  if (n.start_km !== e.start_km) {
    const prev = await repo.lastBefore(e.vehicle_id, e.day);
    if (prev && n.start_km < lastKm(prev)) throw overlap(prev.day);
  }
  if (lastKm(n) !== lastKm(e)) {
    const next = await repo.firstAfter(e.vehicle_id, e.day);
    if (next && lastKm(n) > next.start_km) throw overlap(next.day);
  }
}

// ── Отчетът за месеца — за „Справка“ и за писмото на patna-monthly ────────
export type Report = { month: string; vehicles: Row[] };
export async function buildReport(repo: Pick<Repo, "vehicles" | "entries" | "months" | "lastBefore" | "names">, month: string): Promise<Report> {
  const m = needMonth(month);
  const [all, entries, months] = await Promise.all([
    repo.vehicles(null), repo.entries(null, m.first, m.next), repo.months(m.first)]);
  // Колите на един човек са една след друга; редът на хората — по първата им кола.
  const owner = (v: Vehicle) => v.user_email ? v.user_email.toLowerCase() : "#" + v.id;
  const rank = (v: Vehicle) => all.findIndex((x) => owner(x) === owner(v));
  const cars = all.filter((v) => v.active || entries.some((e) => e.vehicle_id === v.id)).sort((a, b) => rank(a) - rank(b));
  const emails = [...new Set(cars.flatMap((v) => v.user_email ? [v.user_email.toLowerCase()] : []))];
  const [prev, users] = await Promise.all([
    Promise.all(cars.map((v) => repo.lastBefore(v.id, m.first))), repo.names(emails)]);
  const views: Row[] = cars.map((v, i) => ({
    ...monthView(v, entries.filter((e) => e.vehicle_id === v.id), prev[i], months.find((x) => x.vehicle_id === v.id) || null),
    driver_name: users.find((x) => same(v.user_email, x.email))?.display_name || null }));
  // Временна кола без нито един запис до края на месеца „още не е започнала“.
  return { month, vehicles: views.filter((x, i) => !cars[i].temporary || prev[i] || (x.rows as Row[]).length) };
}

// Колата, както я вижда собственикът ѝ. open_day — последният ден, ако е без краен км.
async function myCar(repo: Repo, v: Vehicle, today: string): Promise<Row> {
  const [e, recent] = await Promise.all([repo.lastBefore(v.id, null), repo.entries(v.id, addDays(today, -TOP_DAYS), addDays(today, 1))]);
  return { ...v, last_km: e ? lastKm(e) : null, last_day: e ? e.day : null,
    open_day: e && e.end_km === null && !isSwap(e) ? e.day : null, top_destinations: topDestinations(recent) };
}

// ── Действия ──────────────────────────────────────────────────────────────
export async function dispatch(repo: Repo, u: User, b: Row, nowMs: number): Promise<Row> {
  switch (b.action) {
    case "my": {
      const cars = await repo.vehicles(u.email);
      const today = sofiaToday(nowMs);
      const [vehicles, can_view_all] = await Promise.all([Promise.all(cars.map((v) => myCar(repo, v, today))), canViewAll(repo, u)]);
      return { can_view_all, vehicles };
    }

    case "add_vehicle": {
      const cars = await repo.vehicles(u.email);
      if (!cars.length) throw forbidden("Друга кола добавя само човек, който вече има кола в Пътна книжка.");
      const plate = needPlate(b.plate), make = optText(b.make, "Марка");
      if (make && make.length > MAX_MAKE) throw bad("Марка — най-много " + MAX_MAKE + " знака.");
      const mine = new HttpError(409, "exists", "Колата " + plate + " вече е при теб — избери я от списъка.");
      const old = cars.find((v) => v.plate === plate);
      if (old?.active) throw mine;
      const temp = cars.filter((v) => v.active && v.temporary);
      if (temp.length >= MAX_TEMP) {
        throw new HttpError(409, "temp_limit", "Вече имаш " + temp.length + " временни коли (" + temp.map((v) => v.plate).join(", ") + ") — приключи с едната, за да добавиш друга.");
      }
      const v = old ? await repo.setVehicle(old.id, { active: true, temporary: true, ...(make ? { make } : {}) }) : await repo.addVehicle(u.email, plate, make);
      if (!v) throw mine;
      return { vehicle: await myCar(repo, v, sofiaToday(nowMs)), reactivated: !!old };
    }

    case "stop_vehicle": {
      const v = await needOwn(repo, u, b.vehicle_id);
      if (!v.temporary) throw forbidden("Постоянната кола не се спира оттук — пиши на администратора.");
      if (!v.active) throw new HttpError(409, "stopped", "С тази кола вече е приключено.");
      const last = await repo.lastBefore(v.id, null);
      if (last && last.end_km === null && !isSwap(last)) {
        if (b.end_km === undefined || b.end_km === null) throw new HttpError(409, "open_day", "Попълни крайния км за " + ddmm(last.day));
        const end_km = needKm(b.end_km, "Крайният км");
        if (end_km < last.start_km) throw bad("Крайният км (" + end_km + ") е по-малък от началния (" + last.start_km + ").");
        if (!(await repo.updateEntry(last.id, { end_km }))) throw new HttpError(404, "not_found", "Няма такъв запис.");
      }
      const r = await repo.setVehicle(v.id, { active: false });
      if (!r) throw new HttpError(404, "not_found", "Няма такава кола.");
      return { vehicle: await myCar(repo, r, sofiaToday(nowMs)) };
    }

    case "set_home_city": {
      const v = await needOwn(repo, u, b.vehicle_id);
      const city = typeof b.city === "string" ? b.city.trim().replace(/\s+/g, " ") : "";
      if (!city || city.length > MAX_CITY) throw bad("Начален град — от 1 до " + MAX_CITY + " знака.");
      if (!(await repo.setHomeCity(v.id, city))) throw new HttpError(404, "not_found", "Няма такава кола.");
      return { vehicle_id: v.id, home_city: city };
    }

    case "list": {
      const m = needMonth(b.month);
      const v = await needVehicle(repo, b.vehicle_id);
      if (!same(v.user_email, u.email) && !(await canViewAll(repo, u))) throw forbidden(NO_VIEW);
      const [entries, prev, months] = await Promise.all([
        repo.entries(v.id, m.first, m.next), repo.lastBefore(v.id, m.first), repo.months(m.first)]);
      return { month: b.month, ...monthView(v, entries, prev, months.find((x) => x.vehicle_id === v.id) || null) };
    }

    case "report": {
      if (!(await canViewAll(repo, u))) throw forbidden("Нямате достъп до справката за пътните книжки.");
      return { ...await buildReport(repo, b.month as string) };
    }

    case "save_day": {
      const v = await needOwn(repo, u, b.vehicle_id);
      const day = needDay(b.day);
      if (day > sofiaToday(nowMs)) throw bad("Не може да се въвежда бъдещ ден.");
      const d: SaveDay = { vehicle_id: v.id, day, start_km: needKm(b.start_km, "Началният км"),
        route: optText(b.route, "Маршрут"), user_email: u.email };
      await needOpenMonth(repo, v.id, day);
      const prev = await repo.lastBefore(v.id, day);
      if (prev) {
        if (d.start_km < lastKm(prev)) throw saveBlocked({ blocked: "km", last_km: lastKm(prev), last_day: prev.day }, d);
        // Отворен последен ден в заключен месец: rpc попълва само крайния му км.
      }
      const next = await repo.firstAfter(v.id, day);
      if (next && d.start_km > next.start_km) throw overlap(next.day);
      const r = await repo.saveDay(d);
      if ("blocked" in r) throw saveBlocked(r, d);
      // Изминатите км на затворения ден: краят му е началният км на новия.
      const closed = prev && r.closed_day === prev.day ? d.start_km - prev.start_km : null;
      return { entry: r.entry, closed_day: r.closed_day, closed_km: closed };
    }

    case "ocr_km": {
      const v = await needOwn(repo, u, b.vehicle_id);
      if (!v.active) throw forbidden("Колата е неактивна.");
      const image = needImage(b.image);
      const key = Deno.env.get("GEMINI_API_KEY");
      if (!key) throw new HttpError(503, "ocr_not_configured", "Разпознаването не е настроено");
      const read = await readOdometer(image, key);
      if (read === "busy") throw new HttpError(503, "ocr_unavailable", "Разпознаването е временно недостъпно — опитай пак след минута или въведи на ръка");
      if (read === null || read.km > MAX_KM) throw new HttpError(502, "ocr_failed", "Не успях да разчета — въведи на ръка");
      const { km, model } = read;
      const last = await repo.lastBefore(v.id, null);
      const last_km = last ? lastKm(last) : null;
      const warning = last_km === null ? null
        : km < last_km ? "По-малко от последния записан км"
        : km > last_km + KM_JUMP ? "Много над последния км — провери" : null;
      return { km, last_km, warning, model };
    }

    case "fill_gap": {
      const v = await needOwn(repo, u, b.vehicle_id);
      const day = needDay(b.day);
      if (day > sofiaToday(nowMs)) throw bad("Не може да се въвежда бъдещ ден.");
      const d: FillGap = { vehicle_id: v.id, day, start_km: needKm(b.start_km, "Началният км"),
        end_km: needKm(b.end_km, "Крайният км"), route: optText(b.route, "Маршрут"), user_email: u.email };
      if (d.end_km < d.start_km) throw bad("Крайният км (" + d.end_km + ") е по-малък от началния (" + d.start_km + ").");
      await needOpenMonth(repo, v.id, day);
      const [prev, next] = await Promise.all([repo.lastBefore(v.id, day), repo.firstAfter(v.id, day)]);
      if (!prev || prev.end_km === null || !next) throw fillBlocked({ blocked: "no_gap" }, d);
      if (d.start_km !== prev.end_km || d.end_km !== next.start_km) {
        throw fillBlocked({ blocked: "gap_km", start_km: prev.end_km, end_km: next.start_km }, d);
      }
      const r = await repo.fillGap(d);
      if ("blocked" in r) throw fillBlocked(r, d);
      return { entry: r.entry };
    }

    case "edit_day": {
      const e = await needOwnEntry(repo, u, b.id);
      const patch: EntryPatch = {};
      if (b.start_km !== undefined) patch.start_km = needKm(b.start_km, "Началният км");
      if (b.end_km !== undefined) patch.end_km = b.end_km === null ? null : needKm(b.end_km, "Крайният км");
      if (b.route !== undefined) patch.route = optText(b.route, "Маршрут");
      if (b.note !== undefined) patch.note = optText(b.note, "Бележка");
      if (!Object.keys(patch).length) throw bad("Няма какво да се промени.");
      const n = { ...e, ...patch };
      if (n.end_km !== null && n.end_km < n.start_km) {
        throw bad("Крайният км (" + n.end_km + ") е по-малък от началния (" + n.start_km + ").");
      }
      await needNoOverlap(repo, e, n);
      const r = await repo.updateEntry(e.id, patch);
      if (!r) throw new HttpError(404, "not_found", "Няма такъв запис.");
      return { entry: r };
    }

    case "delete_day": {
      const e = await needOwnEntry(repo, u, b.id);
      if (!(await repo.deleteEntry(e.id))) throw new HttpError(404, "not_found", "Няма такъв запис.");
      return { deleted: e.id };
    }

    case "submit_month": {
      const v = await needOwn(repo, u, b.vehicle_id);
      const m = needMonth(b.month);
      const open = (await repo.entries(v.id, m.first, m.next)).find((e) => e.end_km === null && !isSwap(e));
      if (open) throw new HttpError(409, "open_day", "Попълни крайния км за " + ddmm(open.day));
      const r = await repo.submitMonth(v.id, m.first, u.email);
      if (!r) throw new HttpError(409, "month_submitted", "Месец " + mmyyyy(m.first) + " вече е подаден или заключен.");
      return { submitted: r };
    }

    case "reopen_month": {
      if (u.role !== "admin") throw forbidden("Само администратор може да отвори подаден месец.");
      const v = await needVehicle(repo, b.vehicle_id);
      const m = needMonth(b.month);
      if (!(await repo.reopenMonth(v.id, m.first))) {
        throw new HttpError(409, "not_submitted", "Месец " + mmyyyy(m.first) + " не е подаден.");
      }
      return { reopened: b.month };
    }
  }
  throw new HttpError(400, "bad_action", "Непознато действие.");
}

// ── HTTP ──────────────────────────────────────────────────────────────────
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
const fail = (status: number, reason: string, error: string) => json({ ok: false, reason, error }, status);

// nowMs — само за тестовете.
export async function handlePatna(req: Request, getRepo: () => Repo, nowMs?: number): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail(405, "bad_method", "Непозволен метод.");
  let body: unknown;
  try { body = await req.json(); } catch { return fail(400, "bad_request", "Невалидна заявка."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "bad_request", "Невалидна заявка.");

  const now = nowMs ?? Date.now();
  const caller = await identifyCaller(req, body, Math.floor(now / 1000));
  if (!callerAllowed("patna-api", caller) || caller.kind !== "session") return json(DENIED, 401);

  try {
    const repo = getRepo();
    const u = await repo.getUser(caller.session.uid);
    if (!u || u.active !== true) return fail(403, "forbidden", "Акаунтът не е активен.");
    return json({ ok: true, ...(await dispatch(repo, u, body as Row, now)) }, 200);
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.reason, e.message);
    console.error("patna-api error:", e);
    return fail(500, "internal", "Вътрешна грешка — опитай пак.");
  }
}
