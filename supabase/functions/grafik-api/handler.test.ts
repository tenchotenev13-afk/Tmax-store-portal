// supabase/functions/grafik-api/handler.test.ts
// deno test supabase/functions/grafik-api/handler.test.ts --allow-env --allow-read
// База в паметта (MemRepo) — без мрежа. Проверява правата по вид × действие ×
// свой/чужд обект, пропуска, beta/ТРЗ списъците, клетките, снимката и валидността по дати.
import {
  handleGrafik, HttpError, accessEmails, parseMonth, resolveSetup, badCells, validAt, staffInMonth,
  snapshotOffNorm, sameAsPlanned, staleChanges, roleOf, activeInMonth, returnMail, submitMail, regionalApprovedMail, mailWhen, snapshotPeople, type MailRow, PORTAL_URL, sofiaMonthStart,
  sofiaToday, shiftDate, inStoreWindow, markError, markActual, dailyReason, STORE_BACK_DAYS, inMaternity, maternityError,
  letterRows, letterRowError, offSeason, pairLetters, pairLetter, pairIssues, PAIR_SPLIT, PAIR_MIRROR, pairMirrorOf, pairPeople, pairMark, unknownList, LETTER_RE, extraWork, onShift, letterSeasonMsg,
  seasonPin, regimeCell, REGIME_MAX_MONTHS, plannedHours, sameHoursAsPlanned, isRealHours,
  type Repo, type User, type MonthRow, type RowRec, type Staff, type SetupRaw, type AdminTable, type Sector, type SectorStore, type RowStat, type AccessRow, type NotifyExtra, type ChangeRow,
  type GAuditEntry, type PinState, type RegimeRow, type FixRow, type DailyRow, type MarkRow, type DailySave, type Position, type PositionStore, type PeriodSave, type DocRow, type SDocRow, DOC_MAX_BYTES,
  type SalaryRow, salaryAt, salaryNext, salaryCorrections, salaryAmount, salaryDate, STAFF_FIELDS, SALARY_RETRY_SECONDS, type BonusRow, type BonusStatus, bonusDay, bonusDeadline, bonusOpen, bonusTotals,
  periodPlan, periodMonthMsg, PERIOD_ACTUALS, REST_ABS_TXT, restNoOf,
  storePositions, parseHoursCodes, hoursCode, ordinaryCode, submitIssues, weekIssues, corrIssues, normOkDiff, type HoursCode, underNormAllows, canUnderNorm,
  noVtrText, resolveAccess, type Access, corrMarks, type Correction, type CorrectionFinish,
} from "./handler.ts";
import GrafikEngine from "./grafik-engine.js";
import { signSession } from "../_shared/session.ts";
import { signPinToken } from "./pin-token.ts";
import { egnClean, egnMask, egnValid } from "./egn.ts";
import { inChunks, IN_CHUNK } from "./chunk.ts";
// Т.5: тестов ключ (32 байта, base64) — само за тестовете.
const EGN_TEST_KEY = btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => (i * 7 + 3) % 256)));
Deno.env.set("GRAFIK_EGN_KEY", EGN_TEST_KEY);

Deno.env.set("PORTAL_SESSION_SECRET", "test-secret-" + "x".repeat(48));

function assert(c: unknown, msg: string): asserts c { if (!c) throw new Error(msg); }
function eq(a: unknown, b: unknown, msg: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(msg + " — очаквано " + y + ", получено " + x);
}

const VTR = "6a1d0000-0000-4000-8000-000000000001";
const C3 = "6a1d0000-0000-4000-8000-0000000000c3";
const CY = "6a1d0000-0000-4000-8000-0000000000a1";
let seq = 0;
const nid = () => "00000000-0000-4000-8000-" + String(++seq).padStart(12, "0");

const U: Record<string, User> = {
  admin:   { id: nid(), email: "ten.tenev@temax.bg", display_name: "Тенчо Тенев", store_name: "Централен офис", role: "admin", is_regional: false, assigned_stores: null, active: true },
  trz:     { id: nid(), email: "trz@temax.bg", display_name: "ТРЗ", store_name: "Централен офис", role: "admin", is_regional: false, assigned_stores: null, active: true },
  mgrK:    { id: nid(), email: "tencho.tenev13@gmail.com", display_name: "Управител Кърджали", store_name: "Кърджали", role: "manager", is_regional: false, assigned_stores: null, active: true },
  sklK:    { id: nid(), email: "sklad.k@temax.bg", display_name: "Склад Кърджали", store_name: "Кърджали", role: "sklad", is_regional: false, assigned_stores: null, active: true },
  regSh:   { id: nid(), email: "t.ivanova@temax.bg", display_name: "Регионален", store_name: "Централен офис", role: "accounting", is_regional: true, assigned_stores: ["Шумен", "Добрич"], active: true },
  admReg:  { id: nid(), email: "v.filev@temax.bg", display_name: "Админ регионален", store_name: "Централен офис", role: "admin", is_regional: true, assigned_stores: ["Шумен"], active: true },
  off:     { id: nid(), email: "off@temax.bg", display_name: "Неактивен", store_name: "Кърджали", role: "manager", is_regional: false, assigned_stores: null, active: false },
  outside: { id: nid(), email: "drug@temax.bg", display_name: "Извън списъка", store_name: "Кърджали", role: "manager", is_regional: false, assigned_stores: null, active: true },
};
const BETA = " Ten.Tenev@temax.bg, tencho.tenev13@gmail.com,trz@temax.bg , sklad.k@temax.bg, t.ivanova@temax.bg, v.filev@temax.bg, off@temax.bg ";

class MemRepo implements Repo {
  users = Object.values(U);
  // grafik_access: имейлите от BETA + ТРЗ (в базата CHECK пази малки букви — тук идват както са записани).
  access: AccessRow[] = ([] as AccessRow[]).concat(BETA.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean).map((email) => ({ id: nid(), list: "beta" as const, email, note: null })),
    [{ id: nid(), list: "trz" as const, email: "trz@temax.bg", note: null }]);
  vtrs = [{ id: VTR, name: "ВТР ТЦД 3 / ТЦД 4 / Юг (01.11.2026)" }];
  stores = ["Кърджали", "Шумен", "Раднево", "Добрич"];
  months: MonthRow[] = [];
  rows: RowRec[] = [];
  changes: ChangeRow[] = [];
  staff: Staff[] = [];
  audits: { event: string; store_name: string | null }[] = [];
  storeRef: Record<string, string | null> = {};
  admin: Record<string, Record<string, unknown>[]> = {
    companies: [{ id: C3, name: "\"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 3\" ЕООД", eik: "207322431", mol: null, addr: "гр. Варна, ул. \"Блян\" 2" },
                { id: CY, name: "\"ТЕМАКС ЮГ\" ЕООД", eik: "202885071", mol: null, addr: null }],
    grafik_company_terms: [{ id: nid(), company_id: C3, vtr_id: VTR, approver: "Теодор Тенев", valid_from: null, valid_to: null },
                           { id: nid(), company_id: CY, vtr_id: VTR, approver: "Теодор Тенев", valid_from: null, valid_to: null }],
    grafik_store_company: [{ id: nid(), store_name: "Кърджали", company_id: C3, blank_name: "\"Темакс\" – КЪРДЖАЛИ", address: "гр. Кърджали", valid_from: null, valid_to: null },
                           { id: nid(), store_name: "Шумен", company_id: C3, blank_name: "\"Темакс\" - Шумен", address: null, valid_from: null, valid_to: null },
                           { id: nid(), store_name: "Раднево", company_id: CY, blank_name: "\"Темакс\" – Раднево", address: "гр. Раднево", valid_from: null, valid_to: null }],
    grafik_extra_days: [],
    // Т.4 — кодовете на ТРЗ, както в базата (часове, сезони); setupRaw ползва своя кратък списък отдолу.
    grafik_vtr_codes: [
      { id: nid(), vtr_id: VTR, code: "Д4/З", hours: 10, kind: "work", seasons: ["З"], legend: null, sort_order: 40, valid_from: null, valid_to: null, start_time: "08:00:00", end_time: "19:00:00" },
      { id: nid(), vtr_id: VTR, code: "Д4/Л", hours: 11, kind: "work", seasons: ["Л"], legend: null, sort_order: 41, valid_from: null, valid_to: null, start_time: "08:00:00", end_time: "20:00:00" },
      { id: nid(), vtr_id: VTR, code: "Д5/З", hours: 10.5, kind: "work", seasons: ["З"], legend: null, sort_order: 50, valid_from: "2026-11-01", valid_to: null, start_time: "08:00:00", end_time: "19:30:00" },
      { id: nid(), vtr_id: VTR, code: "Д5/1", hours: 4, kind: "work", seasons: null, legend: null, sort_order: 51, valid_from: null, valid_to: null, start_time: "08:00:00", end_time: "12:00:00" },
      { id: nid(), vtr_id: VTR, code: "Д6/1", hours: 9, kind: "work", seasons: null, legend: null, sort_order: 61, valid_from: null, valid_to: null, start_time: "08:30:00", end_time: "18:30:00" },
      { id: nid(), vtr_id: VTR, code: "Б", hours: null, kind: "absence", seasons: null, legend: null, sort_order: 90, valid_from: null, valid_to: null, start_time: null, end_time: null },
      { id: nid(), vtr_id: VTR, code: "К", hours: null, kind: "trip", seasons: null, legend: null, sort_order: 95, valid_from: null, valid_to: null, start_time: null, end_time: null },
    ],
    // Като базата: при 8 ч. всяка буква има ред и за неделя („Н“).
    grafik_letter_map: ["З1", "Н"].flatMap((k) => ["ЛД", "ЗД", "П", "В", "М", "О4", "К", "О", "Б", "НО"].map((l) => ({ id: nid(), vtr_id: VTR, letter: l, day_kind: k, code: "x", valid_from: null, valid_to: null }))),
  };
  opened = 0;
  sectors: Sector[] = [
    { id: "5ec00000-0000-4000-8000-000000000001", store_name: "Кърджали", name: "Склад", sort_order: 30, active: true },
    { id: "5ec00000-0000-4000-8000-000000000002", store_name: "Кърджали", name: "Каса", sort_order: 10, active: true },
    { id: "5ec00000-0000-4000-8000-000000000003", store_name: "Кърджали", name: "Стар", sort_order: 5, active: false },
    { id: "5ec00000-0000-4000-8000-000000000004", store_name: "Шумен", name: "Каса", sort_order: 10, active: true },
  ];
  sectorStore: SectorStore[] = [];
  hoursCodes: HoursCode[] = [];          // app_settings.grafik_hours_codes (10.12.2026); [] — няма настройка
  noSectorStore = false;                 // true → таблицата я няма (стара схема): изключенията — []
  // Длъжности (03.12.2026): null — таблицата я няма (преди миграцията grafik_positions).
  positions: Position[] | null = null;
  positionStore: PositionStore[] = [];
  constructor() {
    for (const s of ["Кърджали", "Кърджали", "Шумен", "Раднево"]) {
      this.staff.push({ id: nid(), store_name: s, short_name: "ЛИЦЕ " + seq, full_name: "Лице " + seq, sort_order: 0, left_on: null });
    }
  }
  async getUser(id: string) { return this.users.filter((u) => u.id === id)[0] || null; }
  async changeStats(ids: string[]) { const o: Record<string, { n: number; open: number }> = {}; this.changes.forEach((c) => { if (ids.indexOf(c.month_id) < 0) return; const x = o[c.month_id] || (o[c.month_id] = { n: 0, open: 0 }); x.n++; if (!c.trz_done) x.open++; }); return o; }
  async listChanges(monthId: string) { return this.changes.filter((c) => c.month_id === monthId).map((c) => ({ ...c })); }
  async insertChange(f: Record<string, unknown>) { const c = { id: nid(), trz_done: false, ...f } as ChangeRow; this.changes.push(c); return { ...c }; }
  async updateChange(id: string, f: Record<string, unknown>) { const c = this.changes.filter((x) => x.id === id)[0]; if (!c) return null; Object.assign(c, f); return { ...c }; }
  async deleteChange(id: string) { const n = this.changes.length; this.changes = this.changes.filter((c) => c.id !== id); return this.changes.length < n; }
  // Поправки на ТРЗ (18.12.2026).
  fixes: FixRow[] = [];
  async listFixes(ids: string[]) { return this.fixes.filter((f) => ids.indexOf(f.month_id) >= 0).map((f) => ({ ...f })); }
  async insertFix(f: Record<string, unknown>) { const x = { id: nid(), prev_code: null, ...f } as FixRow; this.fixes.push(x); return { ...x }; }
  async updateFix(id: string, f: Record<string, unknown>) { const x = this.fixes.filter((y) => y.id === id)[0]; if (!x) return null; Object.assign(x, f); return { ...x }; }
  async deleteFix(id: string) { const n = this.fixes.length; this.fixes = this.fixes.filter((f) => f.id !== id); return this.fixes.length < n; }
  async upsertFixes(rows: Record<string, unknown>[]) {
    return rows.map((f) => {
      const x = this.fixes.filter((y) => y.month_id === f.month_id && y.staff_id === f.staff_id && y.day === f.day)[0];
      if (x) Object.assign(x, f); else this.fixes.push({ id: nid(), ...f } as FixRow);
      return { ...(x || this.fixes[this.fixes.length - 1]) };
    });
  }
  async deleteFixes(ids: string[]) { const n = this.fixes.length; this.fixes = this.fixes.filter((f) => ids.indexOf(f.id) < 0); return n - this.fixes.length; }
  // ── Пакет 2А: „✅ Днес“ — dailySave повтаря функцията grafik_daily_save (една транзакция).
  dailies: (DailyRow & { marks: MarkRow[] })[] = []; dailyCalls: DailySave[] = [];
  async getDaily(store: string, day: string) { const d = this.dailies.filter((x) => x.store_name === store && x.day === day)[0]; if (!d) return null; const { marks: _m, ...rest } = d; return { ...rest }; }
  async listUnknownMarks(store: string, from: string, to: string) {
    return this.dailies.filter((x) => x.store_name === store && x.day >= from && x.day <= to)
      .flatMap((d) => d.marks.filter((m) => m.state === "unknown").map((m) => ({ day: d.day, staff_id: m.staff_id })));
  }
  async listMarks(id: string) { const d = this.dailies.filter((x) => x.id === id)[0]; return d ? d.marks.map((m) => ({ ...m })) : []; }
  async dailySave(p: DailySave) {
    this.dailyCalls.push(JSON.parse(JSON.stringify(p)));
    const mo = this.months.filter((m) => m.id === p.month_id && m.store_name === p.store_name && (m.status === "submitted" || m.status === "approved_regional" || m.status === "approved") && m.month === p.day.slice(0, 8) + "01")[0];
    if (!mo) throw new HttpError(409, "not_submitted", "Графикът вече не е подаден — презареди.");
    const now = new Date().toISOString(), dn = +p.day.slice(8, 10);
    let d = this.dailies.filter((x) => x.store_name === p.store_name && x.day === p.day)[0];
    if (!d) {
      d = { id: nid(), store_name: p.store_name, month_id: p.month_id, day: p.day, marked_by: p.actor, marked_by_name: p.actor_name, marked_at: now, late: p.late, marks: [],
        ...(p.correction ? { corrected_by: p.actor, corrected_by_name: p.actor_name, corrected_at: now, correct_reason: p.correction.reason } : {}) };
      this.dailies.push(d);
    } else {
      Object.assign(d, { updated_by: p.actor, updated_by_name: p.actor_name, updated_at: now },
        p.correction ? { corrected_by: p.actor, corrected_by_name: p.actor_name, corrected_at: now, correct_reason: p.correction.reason } : {});
    }
    this.changes = this.changes.filter((c) => !(c.month_id === p.month_id && c.day === dn && p.changes_delete.indexOf(c.id) >= 0));
    for (const c of p.changes_upsert) {
      const cur = this.changes.filter((x) => x.month_id === p.month_id && x.staff_id === c.staff_id && x.day === dn)[0];
      if (cur) Object.assign(cur, c, { source: "daily", updated_by: p.actor, updated_at: now }, cur.actual !== c.actual ? { period_id: null } : {});   // като grafik_daily_save (17.12): друго „реално“ — откъсва от периода
      else this.changes.push({ id: nid(), month_id: p.month_id, day: dn, trz_done: false, ...c, source: "daily", created_by: p.actor, updated_by: p.actor, created_at: now, updated_at: now });
    }
    d.marks = p.marks.map((m) => ({ ...m, change_id: (this.changes.filter((c) => c.month_id === p.month_id && c.staff_id === m.staff_id && c.day === dn)[0] || { id: null }).id, marked_by: p.actor, marked_at: now }));
    return d.id;
  }
  // 17.12.2026: grafik_changes_period_save — изтриване + вмъкване в една транзакция; броят не съвпада → нищо.
  periodCalls: PeriodSave[] = [];
  async periodSave(p: PeriodSave) {
    this.periodCalls.push(JSON.parse(JSON.stringify(p)));
    const mo = this.months.filter((m) => m.id === p.month_id && m.store_name === p.store_name && (m.status === "submitted" || m.status === "approved_regional" || m.status === "approved"))[0];
    if (!mo) throw new HttpError(409, "not_submitted", "Графикът вече не е подаден — презареди.");
    const before = JSON.stringify(this.changes), now = new Date().toISOString();
    const del = this.changes.filter((c) => c.month_id === p.month_id && c.period_id === p.period_id && !c.trz_done && p.delete_ids.indexOf(c.id) >= 0);
    if (del.length !== p.delete_ids.length) throw new HttpError(409, "stale", "Промените са сменени междувременно — презареди и опитай пак.");
    this.changes = this.changes.filter((c) => del.indexOf(c) < 0);
    for (const u of p.upsert) {
      const cur = this.changes.filter((x) => x.month_id === p.month_id && x.staff_id === u.staff_id && x.day === u.day)[0];
      if (!cur) { this.changes.push({ id: nid(), month_id: p.month_id, trz_done: false, trip_store: null, source: "manual", ...u, period_id: p.period_id, created_by: p.actor, updated_by: p.actor, created_at: now, updated_at: now }); continue; }
      if (cur.actual !== u.actual || cur.trz_done || (cur.period_id && cur.period_id !== p.period_id)) {
        this.changes = JSON.parse(before); throw new HttpError(409, "stale", "Промените са сменени междувременно — презареди и опитай пак.");
      }
      Object.assign(cur, { planned_letter: u.planned_letter, planned_code: u.planned_code, reason: u.reason, period_id: p.period_id, updated_by: p.actor, updated_at: now });
    }
    return p.upsert.length;
  }
  async listAccess() { return this.access.slice(); }
  async insertAccess(f: Record<string, unknown>) { const r = { id: nid(), note: null, ...f } as AccessRow; this.access.push(r); return r; }
  async updateAccess(id: string, f: Record<string, unknown>) { const x = this.access.filter((a) => a.id === id)[0]; if (!x) return null; Object.assign(x, f); return { ...x }; }
  async deleteAccess(id: string) { const n = this.access.length; this.access = this.access.filter((r) => r.id !== id); return this.access.length < n; }
  async vtrList() { return this.vtrs.slice(); }
  async storeNames() { return this.stores.slice(); }
  async getMonth(store: string, month: string) { return this.months.filter((m) => m.store_name === store && m.month === month)[0] || null; }
  async ensureMonth(store: string, month: string) {
    const cur = await this.getMonth(store, month);
    if (cur) return cur;
    const m: MonthRow = { id: nid(), store_name: store, month, status: "draft", submitted_at: null, submitted_by: null, submitted_by_name: null, snapshot: null };
    this.months.push(m); return m;
  }
  async updateMonth(id: string, f: Partial<MonthRow>, expect: string, corr?: string | null) {
    const m = this.months.filter((x) => x.id === id && x.status === expect && (x.correction_state || null) === (corr || null))[0];
    if (!m) return false; Object.assign(m, JSON.parse(JSON.stringify(f))); return true;
  }
  // Като public.grafik_correction_finish (grafik-korekcia-schema.sql).
  finishCalls: CorrectionFinish[] = [];
  async correctionFinish(p: CorrectionFinish) {
    this.finishCalls.push(JSON.parse(JSON.stringify(p)));
    const m = this.months.filter((x) => x.id === p.month_id && x.status === "approved")[0], c = m && m.correction as Correction | null;
    if (!m || !c || p.expect.indexOf(m.correction_state!) < 0 || c.opened_at !== p.opened_at || (c.submitted_at || null) !== (p.submitted_at || null)) return false;
    this.gaudits.push({ ...(p.audit as unknown as GAuditEntry), at: new Date().toISOString() });
    if (p.op === "cancel") {
      this.rows = this.rows.filter((x) => x.month_id !== m.id || !!c.base[x.staff_id]);
      this.rows.forEach((x) => { if (x.month_id === m.id) Object.assign(x, JSON.parse(JSON.stringify(c.base[x.staff_id])), { updated_at: p.at, updated_by: p.actor }); });
    }
    this.fixes = this.fixes.filter((x) => p.fixes_delete.indexOf(x.id) < 0);
    this.changes = this.changes.filter((x) => p.changes_delete.indexOf(x.id) < 0);
    p.changes_update.forEach((u) => { const x = this.changes.filter((y) => y.id === u.id)[0]; if (x) Object.assign(x, u); });
    Object.assign(m, { snapshot: JSON.parse(JSON.stringify(p.snapshot)), correction: null, correction_state: null, updated_at: p.at });
    return true;
  }
  async listMonths(month: string, stores: string[] | null) { return this.months.filter((m) => m.month === month && (!stores || stores.indexOf(m.store_name) >= 0)); }
  async rowStats(ids: string[]) {
    const o: Record<string, RowStat> = {};
    this.rows.forEach((r) => {
      if (ids.indexOf(r.month_id) < 0) return;
      const s = o[r.month_id] || (o[r.month_id] = { rows: 0, last_at: null, last_by: null });
      s.rows++;
      if (r.updated_at && (!s.last_at || r.updated_at > s.last_at)) { s.last_at = r.updated_at; s.last_by = r.updated_by || null; }
    });
    return o;
  }
  async userNames(emails: string[]) { const o: Record<string, string> = {}; this.users.forEach((u) => { if (emails.indexOf(u.email.toLowerCase()) >= 0 && u.display_name) o[u.email.toLowerCase()] = u.display_name; }); return o; }
  async listRows(monthId: string) { return this.rows.filter((r) => r.month_id === monthId); }
  async rowVersions(monthId: string) { return this.rows.filter((r) => r.month_id === monthId).map((r) => ({ staff_id: r.staff_id, updated_at: r.updated_at || null, updated_by: r.updated_by || null })); }
  async monthStates(month: string, stores: string[]) { return this.months.filter((m) => m.month === month && stores.indexOf(m.store_name) >= 0).map((m) => { const { snapshot: _s, ...rest } = m; return { ...rest }; }); }
  async upsertRows(rows: RowRec[]) {
    for (const r of rows) {
      const cur = this.rows.filter((x) => x.month_id === r.month_id && x.staff_id === r.staff_id)[0];
      if (cur) Object.assign(cur, r); else this.rows.push({ ...r });
    }
  }
  async listStaff(store: string) { return this.staff.filter((s) => s.store_name === store); }
  async staffDates(stores: string[] | null) { return this.staff.filter((s) => !stores || stores.indexOf(s.store_name) >= 0).map((s) => ({ id: s.id, store_name: s.store_name, hired_on: (s.hired_on as string) || null, left_on: (s.left_on as string) || null, maternity_from: (s.maternity_from as string) || null, maternity_to: (s.maternity_to as string) || null, not_in_store_hours: s.not_in_store_hours === true })); }
  async monthLetters(ids: string[]) { return this.rows.filter((x) => ids.indexOf(x.month_id) >= 0).map((x) => ({ month_id: x.month_id, staff_id: x.staff_id, letters: x.letters })); }
  async monthChanges(ids: string[]) { return this.changes.filter((c) => ids.indexOf(c.month_id) >= 0).map((c) => ({ month_id: c.month_id, staff_id: c.staff_id, day: c.day, actual: c.actual })); }
  // Пакет 1, т.7 — писмата (вместо resend-email); mailOk = false — пада.
  mails: { to: string[]; subject: string; html: string }[] = []; mailOk = true;
  async storeUsers(store: string) { return this.users.filter((u) => u.store_name === store).map((u) => ({ email: u.email, display_name: u.display_name, active: u.active, role: u.role })); }
  // 23.12.2026 — grafik_notify_extra.
  extra: NotifyExtra[] = [];
  async listNotifyExtra() { return this.extra.map((x) => ({ ...x })); }
  async insertNotifyExtra(rows: { email: string; store_name: string; created_by: string }[]) {
    const add = rows.filter((x) => !this.extra.some((e) => e.email === x.email && e.store_name === x.store_name)).map((x) => ({ id: nid(), ...x }));
    this.extra.push(...add); return add;
  }
  async deleteNotifyExtra(ids: string[]) { const gone = this.extra.filter((x) => ids.indexOf(x.id) >= 0); this.extra = this.extra.filter((x) => ids.indexOf(x.id) < 0); return gone; }
  async regionalUsers(store: string) { return this.users.filter((u) => u.is_regional === true && Array.isArray(u.assigned_stores) && u.assigned_stores.indexOf(store) >= 0).map((u) => ({ email: u.email, display_name: u.display_name, active: u.active })); }
  async sendMail(to: string[], subject: string, html: string) { if (!this.mailOk) return false; this.mails.push({ to, subject, html }); return true; }
  // 18.12.2026 — известията в портала (вместо resend-email type push); pushOk = false — пада.
  pushes: { names: string[]; title: string; message: string }[] = []; pushOk = true;
  async sendPush(names: string[], title: string, message: string) { if (!this.pushOk) return false; this.pushes.push({ names, title, message }); return true; }
  async usersByEmails(emails: string[]) { return this.users.filter((u) => emails.indexOf(u.email.toLowerCase()) >= 0).map((u) => ({ email: u.email, display_name: u.display_name, active: u.active, assigned_stores: u.assigned_stores })); }
  async getStaff(ids: string[]) { return this.staff.filter((s) => ids.indexOf(s.id) >= 0); }
  async filedMonths(stores: string[], month: string) {
    return this.months.filter((m) => stores.indexOf(m.store_name) >= 0 && m.month === month && (m.status === "submitted" || m.status === "approved_regional" || m.status === "approved"))
      .map((m) => ({ id: m.id, store_name: m.store_name, status: m.status, submitted_by_name: m.submitted_by_name, rows: m.snapshot && typeof m.snapshot === "object" ? (m.snapshot as Record<string, unknown>).rows ?? null : null }));
  }
  async listOfficialGuests(store: string) { return this.staff.some((s) => "official_store" in s) ? this.staff.filter((s) => s.official_store === store) : null; }
  async insertStaff(f: Record<string, unknown>) { const s = { id: nid(), ...f } as Staff; this.staff.push(s); return s; }
  async updateStaff(id: string, f: Record<string, unknown>) { const s = this.staff.filter((x) => x.id === id)[0]; if (!s) return null; Object.assign(s, f); return s; }
  async setupRaw(store: string): Promise<SetupRaw> {
    return {
      storeCompany: this.admin.grafik_store_company.filter((r) => r.store_name === store) as SetupRaw["storeCompany"],
      companies: this.admin.companies as SetupRaw["companies"],
      terms: this.admin.grafik_company_terms as SetupRaw["terms"],
      codes: [
        { vtr_id: VTR, code: "Д5/З", hours: 10.5, kind: "work", seasons: ["З"], legend: null, sort_order: 50, valid_from: "2026-11-01", valid_to: null },
        { vtr_id: VTR, code: "Д7", hours: 8, kind: "work", seasons: null, legend: null, sort_order: 75, valid_from: null, valid_to: "2026-10-31" },
        { vtr_id: VTR, code: "Д1/З", hours: 8, kind: "work", seasons: ["З"], legend: null, sort_order: 11, valid_from: null, valid_to: null },
      ],
      seasons: this.seasons.map((x) => ({ ...x, months: { ...x.months } })),
      regimes: this.regimes.filter((x) => x.store_name === store).map((x) => ({ ...x })),
      letterMap: (this.admin.grafik_letter_map as SetupRaw["letterMap"]).filter((l) => !l.store_name || l.store_name === store),
      extraDays: (this.admin.grafik_extra_days as SetupRaw["extraDays"]).filter((e) => !e.store_name || e.store_name === store),
      sectors: this.sectors.filter((x) => x.store_name === store || x.store_name === null),
      sectorStore: this.noSectorStore ? [] : this.sectorStore.filter((x) => x.store_name === store),
      positions: this.positions ? this.positions.map((p) => ({ ...p })) : null,
      positionStore: this.positionStore.filter((x) => x.store_name === store),
      hoursCodes: this.hoursCodes.map((x) => ({ ...x })),
    };
  }
  async listPositions() { return this.positions ? this.positions.map((p) => ({ ...p })) : null; }
  async insertPosition(f: Record<string, unknown>) {
    if (!this.positions) throw new HttpError(500, "db_error", "no table");
    if (this.positions.some((x) => x.name.trim().toLowerCase() === String(f.name).trim().toLowerCase())) throw new HttpError(400, "db_constraint", "duplicate key");
    const x: Position = { id: nid(), name: f.name as string, sort_order: (f.sort_order as number) ?? 500, daily_group_id: (f.daily_group_id as string | null) ?? null, active: true };
    this.positions.push(x); return { ...x };
  }
  async updatePosition(id: string, f: Record<string, unknown>) {
    const x = (this.positions || []).filter((p) => p.id === id)[0]; if (!x) return null;
    for (const k of ["name", "sort_order", "daily_group_id", "active"] as const) if (f[k] !== undefined) (x as Record<string, unknown>)[k] = f[k];
    return { ...x };
  }
  async listPositionStore(store?: string) { return this.positionStore.filter((x) => store === undefined || x.store_name === store).map((x) => ({ ...x })); }
  async upsertPositionStore(f: Record<string, unknown>) {
    let x = this.positionStore.filter((o) => o.position_id === f.position_id && o.store_name === f.store_name)[0];
    if (!x) { x = { position_id: f.position_id as string, store_name: f.store_name as string, hidden: false }; this.positionStore.push(x); }
    x.hidden = f.hidden as boolean; return { ...x };
  }
  async positionStaffCounts(today: string) {
    const out: Record<string, Record<string, number>> = {};
    this.staff.forEach((x) => {
      if (typeof x.position !== "string" || (typeof x.left_on === "string" && x.left_on < today)) return;
      const m = out[x.position] || (out[x.position] = {}); m[x.store_name] = (m[x.store_name] || 0) + 1;
    });
    return out;
  }
  async getSector(id: string) { return this.sectors.filter((x) => x.id === id)[0] || null; }
  async updateSector(id: string, f: Record<string, unknown>) { const x = this.sectors.filter((s) => s.id === id)[0]; if (!x) return null; Object.assign(x, f); return x; }
  async insertSector(f: Record<string, unknown>) {
    if (this.sectors.some((x) => (x.store_name ?? null) === (f.store_name ?? null) && x.name.toLowerCase() === String(f.name).toLowerCase())) {
      throw new HttpError(400, "db_constraint", "duplicate key value violates unique constraint");
    }
    const x = { id: nid(), active: true, ...f } as Sector; this.sectors.push(x); return x;
  }
  async listCommonSectors() { return this.sectors.filter((x) => x.store_name === null); }
  async listOwnSectors() { return this.sectors.filter((x) => x.store_name !== null && x.active); }
  async listSectorStore(store?: string) { return this.noSectorStore ? [] : this.sectorStore.filter((x) => store === undefined || x.store_name === store); }
  async upsertSectorStore(f: Record<string, unknown>) {
    let x = this.sectorStore.filter((o) => o.sector_id === f.sector_id && o.store_name === f.store_name)[0];
    if (!x) { x = { sector_id: f.sector_id as string, store_name: f.store_name as string, hidden: false, track_coverage: null }; this.sectorStore.push(x); }
    x.hidden = f.hidden as boolean; x.track_coverage = f.track_coverage as boolean | null;
    return { ...x };
  }
  async sectorStaffCounts(today: string) {
    const out: Record<string, Record<string, number>> = {};
    this.staff.forEach((x) => {
      if (typeof x.sector_id !== "string" || (typeof x.left_on === "string" && x.left_on < today)) return;
      const m = out[x.sector_id] || (out[x.sector_id] = {}); m[x.store_name] = (m[x.store_name] || 0) + 1;
    });
    return out;
  }
  // Режим по заповед (22.12.2026). Сезоните — както в базата до data стъпката (януари / февруари = З2).
  seasons: SetupRaw["seasons"] = [
    { vtr_id: VTR, months: { "1": "З2", "2": "З2", "3": "З2", "4": "Л", "5": "Л", "6": "Л", "7": "Л", "8": "Л", "9": "Л", "10": "Л", "11": "З2", "12": "З2" }, valid_from: null, valid_to: "2026-10-31", labels: { "Л": "Лято (до 20:00)", "З2": "Зима (до 19:00)" } },
    { vtr_id: VTR, months: { "1": "З2", "2": "З2", "3": "З1", "4": "З1", "5": "Л", "6": "Л", "7": "Л", "8": "Л", "9": "Л", "10": "Л", "11": "З1", "12": "З1" }, valid_from: "2026-11-01", valid_to: null, labels: { "Л": "Лято (до 20:00)", "З1": "Зима 1 (до 19:30)", "З2": "Зима 2 (до 19:00)" } },
  ];
  regimes: RegimeRow[] = [];
  async listRegimes(from: string, to: string) { return this.regimes.filter((x) => x.month >= from && x.month <= to).map((x) => ({ ...x })); }
  async upsertRegimes(rows: Record<string, unknown>[]) {
    return rows.map((f) => {
      let x = this.regimes.filter((r) => r.store_name === f.store_name && r.month === f.month)[0];
      if (!x) { x = { store_name: f.store_name as string, month: f.month as string, regime: "", basis: "", set_by: null, set_by_name: null, set_at: null }; this.regimes.push(x); }
      Object.assign(x, f); return { ...x };
    });
  }
  async deleteRegimes(stores: string[], month: string) {
    const gone = this.regimes.filter((r) => stores.indexOf(r.store_name) >= 0 && r.month === month);
    this.regimes = this.regimes.filter((r) => gone.indexOf(r) < 0); return gone.map((x) => ({ ...x }));
  }
  async listSeasons() { return this.seasons.map((x) => ({ ...x, months: { ...x.months } })); }
  async letterSet(store: string) { return Array.from(new Set(this.admin.grafik_letter_map.filter((r) => !r.store_name || r.store_name === store).map((r) => r.letter as string))); }
  async adminList(t: AdminTable) { return this.admin[t]; }
  async adminInsert(t: AdminTable, f: Record<string, unknown>) { const r = { id: nid(), ...f }; this.admin[t].push(r); return r; }
  async adminUpdate(t: AdminTable, id: string, f: Record<string, unknown>) { const r = this.admin[t].filter((x) => x.id === id)[0]; if (!r) return null; Object.assign(r, f); return r; }
  async adminDelete(t: AdminTable, id: string) { const n = this.admin[t].length; this.admin[t] = this.admin[t].filter((x) => x.id !== id); return this.admin[t].length < n; }
  async setStoreCompanyRef(store: string, c: string | null) { this.storeRef[store] = c; }
  async audit(e: { event: string; store_name: string | null }) { this.audits.push(e); }
  // ── Етап В: grafik_audit (dedup_key — като unique индекса в базата).
  gaudits: (GAuditEntry & { at: string })[] = [];
  egns: Record<string, { enc: string; by: string }> = {};
  async egnGet(ids: string[]) { return ids.filter((i) => this.egns[i]).map((i) => ({ staff_id: i, enc: this.egns[i].enc })); }
  async egnPut(id: string, enc: string, by: string) { this.egns[id] = { enc, by }; }
  async egnDel(id: string) { delete this.egns[id]; }
  // 27.12.2026: заплатите — само добавяне; salFail — записът пада (както при прекъсната връзка).
  salaries: SalaryRow[] = []; salFail = false;
  async salaryGet(ids: string[]) { return this.salaries.filter((r) => ids.indexOf(r.staff_id) >= 0).map((r) => ({ ...r })); }
  async salaryAdd(rows: Omit<SalaryRow, "id">[]) { if (this.salFail) throw new Error("salary db"); const n = rows.map((r) => ({ id: nid(), ...r })); this.salaries.push(...n); return n.map((r) => ({ ...r })); }
  // 27.12.2026: бонусите; bonusRace — друг е сменил статуса между четенето и записа.
  bonuses: BonusRow[] = []; bonusDayV: string | null = "6"; bonusRace: BonusStatus | null = null;
  async bonusMonth(m: string) { return this.bonuses.filter((x) => x.month === m).map((x) => ({ ...x })); }
  async bonusById(id: string) { const x = this.bonuses.filter((y) => y.id === id)[0]; return x ? { ...x } : null; }
  async bonusAdd(x: Omit<BonusRow, "id">) { const n = { id: nid(), ...x }; this.bonuses.push(n); return { ...n }; }
  async bonusUpdate(id: string, expect: BonusStatus, f: Partial<BonusRow>) {
    const x = this.bonuses.filter((y) => y.id === id)[0]; if (this.bonusRace && x) x.status = this.bonusRace;
    if (!x || x.status !== expect) return null; Object.assign(x, f); return { ...x };
  }
  async bonusDay() { return this.bonusDayV; }
  async gAudit(e: GAuditEntry) { if (e.dedup_key && this.gaudits.some((x) => x.dedup_key === e.dedup_key)) return; this.gaudits.push({ ...e, at: new Date().toISOString() }); }
  async auditList(q: { since: string; email: string | null; store: string | null; limit: number }) {
    return this.gaudits.filter((e) => e.at >= q.since && (!q.email || e.user_email === q.email) && (!q.store || e.store_name === q.store))
      .slice().reverse().slice(0, q.limit).map((e, i) => ({ ...e, id: i + 1 }));
  }
  async workFixLog(store: string, ym: string, since: string) {
    return this.gaudits.filter((e) => e.event === "grafik_work_fix" && e.store_name === store && e.month === ym && e.at >= since).map((e) => ({ at: e.at, user_email: e.user_email, details: e.details }));
  }
  async fixAutoLast(store: string, ym: string) { const l = this.gaudits.filter((e) => e.event === "grafik_official_fixes_auto_removed" && e.store_name === store && e.month === ym); return l.length ? { details: l[l.length - 1].details } : null; }
  // ── Етап Б: grafik_pin. pinReserve повтаря логиката на SQL функцията grafik_pin_reserve.
  pins: Record<string, PinState & { hash: string }> = {};
  async pinGet(u: string) { const p = this.pins[u]; if (!p) return null; const { hash: _h, ...rest } = p; return { ...rest }; }
  async pinStates() { return Object.keys(this.pins).map((u) => { const { hash: _h, ...rest } = this.pins[u]; return { ...rest, user_id: u, email: (this.users.filter((x) => x.id === u)[0] || { email: null }).email }; }); }
  async pinCreate(u: string, hash: string) {
    if (this.pins[u]) throw new HttpError(400, "db_constraint", "duplicate key value violates unique constraint");
    this.pins[u] = { hash, fails: 0, locked_until: null, blocked: false, set_at: new Date().toISOString(), last_ok_at: null };
  }
  async pinReserve(u: string) {
    const p = this.pins[u]; if (!p) return null;
    if (p.blocked || (p.locked_until && Date.parse(p.locked_until) > Date.now())) return { granted: false, pin_hash: null, fails: p.fails, locked_until: p.locked_until, blocked: p.blocked };
    p.fails++; p.blocked = p.fails >= 10;
    if (p.fails === 5) p.locked_until = new Date(Date.now() + 15 * 60000).toISOString();
    return { granted: true, pin_hash: p.hash, fails: p.fails, locked_until: p.locked_until, blocked: p.blocked };
  }
  async pinOk(u: string) { const p = this.pins[u]; if (p) Object.assign(p, { fails: 0, locked_until: null, blocked: false, last_ok_at: new Date().toISOString() }); }
  async pinUpdateHash(u: string, hash: string) { const p = this.pins[u]; if (p) Object.assign(p, { hash, set_at: new Date().toISOString() }); }
  async pinDelete(u: string) { const had = !!this.pins[u]; delete this.pins[u]; return had; }
  async hashPin(pin: string) { return "h:" + pin; }
  async checkPin(pin: string, hash: string) { return hash === "h:" + pin; }
  // ── Документи към отсъствия: files — bucket-ът (път → размер и вид).
  docs: DocRow[] = [];
  files: Record<string, { size: number; mime: string }> = {};
  signed: [string, number][] = [];
  async storeId(name: string) { const i = this.stores.indexOf(name); return i < 0 ? null : "5a000000-0000-4000-8000-00000000000" + i; }
  async listDocs(store: string, month: string) { return this.docs.filter((d) => d.store_name === store && d.month === month); }
  async getDoc(id: string) { return this.docs.filter((d) => d.id === id)[0] || null; }
  async insertDoc(f: Record<string, unknown>) {
    if (this.docs.some((d) => d.file_path === f.file_path)) throw new HttpError(400, "db_constraint", 'duplicate key value violates unique constraint "grafik_documents_file_path_key"');
    const d = { id: nid(), uploaded_at: new Date().toISOString(), ...f } as DocRow; this.docs.push(d); return d;
  }
  async updateDoc(id: string, f: Record<string, unknown>, was: string | null, open?: boolean) { const d = this.docs.filter((x) => x.id === id && (x.apply_state || null) === was && (open === undefined || !x.processed_at === open))[0]; return d ? Object.assign(d, f) as DocRow : null; }
  async deleteDoc(id: string, onlyOpen: boolean) { const n = this.docs.length; this.docs = this.docs.filter((d) => d.id !== id || (onlyOpen && !!d.processed_at)); return this.docs.length < n; }
  // ── Документи на персонала
  sdocs: SDocRow[] = [];
  async sdocList(store: string) { return this.sdocs.filter((d) => d.store_name === store); }
  async sdocInbox(done: boolean, limit: number) { const l = this.sdocs.filter((d) => !!d.processed_at === done); return { rows: l.slice(0, limit), count: l.length }; }
  async sdocCount() { return this.sdocs.filter((d) => !d.processed_at).length; }
  async sdocGet(id: string) { return this.sdocs.filter((d) => d.id === id)[0] || null; }
  async sdocInsert(f: Record<string, unknown>) { const d = { uploaded_at: new Date().toISOString(), processed_by: null, processed_at: null, ...f } as SDocRow; this.sdocs.push(d); return d; }
  async sdocUpdate(id: string, f: Record<string, unknown>, open: boolean) { const d = this.sdocs.filter((x) => x.id === id && !x.processed_at === open)[0]; return d ? Object.assign(d, f) : null; }
  async sdocDelete(id: string, onlyOpen: boolean) { const n = this.sdocs.length; this.sdocs = this.sdocs.filter((d) => d.id !== id || (onlyOpen && !!d.processed_at)); return this.sdocs.length < n; }
  async docSignUpload(path: string) { return "https://x/upload/" + path; }
  async docSignUrl(path: string, s: number) { if (!this.files[path]) return null; this.signed.push([path, s]); return "https://x/sign/" + path; }
  async docInfo(path: string) { return this.files[path] || null; }
  async docRemove(path: string) { delete this.files[path]; }
  fileAt: Record<string, string> = {};
  async docFiles(folder: string) { return Object.keys(this.files).filter((p) => p.indexOf(folder + "/") === 0).map((path) => ({ path, created_at: this.fileAt[path] || new Date().toISOString() })); }
}

// По подразбиране заявката носи и валиден ключ за ПИН-а (етап Б) за същото влизане — за да
// тестват старите проверки правата, не ПИН-а. pin: false — без ключ; pin: "низ" — точно този.
const iatOf = (tok: string) => JSON.parse(atob(tok.split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))).iat as number;
// Пакет 2А: обектът пипа „Промени“ само днес и 7 дни назад (24.12.2026; дотогава 2). Старите тестове на „Промени“ проверяват други
// правила — за тях часовникът е денят на промяната (12:00 в София), освен ако тестът не даде now сам.
export function dayClock(ym: string, day: number): number { return Math.floor(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, day, 10) / 1000); }
function autoNow(repo: MemRepo, body: Record<string, unknown>): number | undefined {
  if (typeof body.month !== "string") return undefined;
  if (body.action === "changes_save" && typeof body.day === "number" && body.day >= 1 && body.day <= 31) {
    const cur = typeof body.id === "string" ? repo.changes.filter((c) => c.id === body.id)[0] : null;
    return dayClock(body.month, Math.max(body.day, cur ? cur.day : 0));
  }
  if (body.action === "changes_delete") { const c = repo.changes.filter((x) => x.id === body.id)[0]; return c ? dayClock(body.month, c.day) : undefined; }
  // 17.12.2026: периодът — „днес“ е първият ден на периода (прозорецът на обекта е от днес − 7).
  if (body.action === "changes_period_save" && typeof body.from === "string" && body.from.slice(0, 7) === body.month) return dayClock(body.month, +body.from.slice(8, 10));
  if (body.action === "changes_period_delete") { const c = repo.changes.filter((x) => x.period_id === body.period_id).sort((a, b) => a.day - b.day)[0]; return c ? dayClock(body.month, c.day) : undefined; }
  return undefined;
}
async function call(repo: MemRepo, who: User | null, body: Record<string, unknown>, opts: { session?: unknown; method?: string; now?: number; pin?: boolean | string } = {}) {
  if (opts.now === undefined) { const a = autoNow(repo, body); if (a !== undefined) opts = { ...opts, now: a }; }
  const session = "session" in opts ? opts.session : who ? await signSession({ uid: who.id, role: who.role || "", email: who.email }, opts.now) : undefined;
  const nowS = opts.now ?? Math.floor(Date.now() / 1000);
  const pin_token = typeof opts.pin === "string" ? opts.pin
    : opts.pin === false || !who || typeof session !== "string" ? undefined
    : (await signPinToken(who.id, iatOf(session), nowS)).token;
  const req = new Request("http://x/grafik-api", {
    method: opts.method || "POST", headers: { "Content-Type": "application/json" },
    body: (opts.method || "POST") === "POST" ? JSON.stringify({ ...body, session, ...(pin_token ? { pin_token } : {}) }) : undefined,
  });
  const res = await handleGrafik(req, () => { repo.opened++; return repo; }, opts.now);
  return { status: res.status, body: res.status === 200 && (opts.method === "OPTIONS") ? null : await res.json().catch(() => null) };
}
const kStaff = (r: MemRepo, store = "Кърджали") => r.staff.filter((s) => s.store_name === store).map((s) => s.id);
const L30 = (fill: string[] = []) => { const a = new Array(30).fill(""); fill.forEach((v, i) => { a[i] = v; }); return a; };

// ── Чисти функции ─────────────────────────────────────────────────────────
Deno.test("accessEmails: по списък, малки букви", () => {
  const rows = [{ id: "1", list: "beta", email: "A@x.bg ", note: null }, { id: "2", list: "trz", email: "t@x.bg", note: null }] as AccessRow[];
  eq([accessEmails(rows, "beta"), accessEmails(rows, "trz"), accessEmails([], "beta")], [["a@x.bg"], ["t@x.bg"], []], "разделяне по list");
});

Deno.test("parseMonth: дни, предходен месец, високосна, невалидни", () => {
  eq(parseMonth("2026-11"), { start: "2026-11-01", end: "2026-11-30", days: 30, prev: "2026-10" }, "ноември");
  eq(parseMonth("2027-01")!.prev, "2026-12", "януари → декември предходната година");
  eq(parseMonth("2028-02")!.days, 29, "2028 е високосна");
  eq(parseMonth("2027-02")!.days, 28, "2027 не е");
  for (const bad of ["2026-13", "2026-1", "26-11", "2026-11-01", 202611, null]) assert(parseMonth(bad) === null, "прие " + bad);
});

Deno.test("validAt / resolveSetup: кодове и сезон към месеца", async () => {
  const r = new MemRepo();
  const raw = await r.setupRaw("Кърджали");
  const nov = resolveSetup(raw, "2026-11-01", "2026-11-30");
  eq(nov.codes.map((c) => c.code), ["Д1/З", "Д5/З"], "ноември: без Д7, с Д5/З, по sort_order");
  eq(nov.season, "З1", "ноември 2026 = З1");
  eq(nov.missing, [], "Кърджали има всичко");
  eq(nov.approver, "Теодор Тенев", "утвърдил");
  const raw2 = { ...raw, letterMap: raw.letterMap.concat([{ vtr_id: VTR, letter: "П", day_kind: "З1", code: "Д5/1", hours_per_day: 4, valid_from: null, valid_to: null }]) };
  const lm4 = resolveSetup(raw2, "2026-11-01", "2026-11-30").letter_map.filter((l) => l.hours_per_day === 4);
  eq(lm4, [{ letter: "П", day_kind: "З1", code: "Д5/1", hours_per_day: 4 }], "буквите по договор стигат до браузъра");
  eq(nov.letter_map.every((l) => l.hours_per_day === null), true, "общите редове — hours_per_day null");
  const oct = resolveSetup(raw, "2026-10-01", "2026-10-31");
  eq(oct.codes.map((c) => c.code), ["Д1/З", "Д7"], "октомври: с Д7, без Д5/З");
  eq(oct.season, "Л", "октомври = Л");
  eq(resolveSetup(raw, "2026-04-01", "2026-04-30").season, "Л", "април 2026 (стар ВТР) = Л");
  eq(resolveSetup(raw, "2027-04-01", "2027-04-30").season, "З1", "април 2027 (нов ВТР) = З1");
  eq(resolveSetup(raw, "2027-01-01", "2027-01-31").season, "З2", "януари 2027 = З2");
  const rad = resolveSetup(await r.setupRaw("Раднево"), "2026-11-01", "2026-11-30");
  eq(rad.missing, ["адрес на дружеството"], "Раднево: липсва адрес на Темакс Юг");
  const none = resolveSetup(await r.setupRaw("Добрич"), "2026-11-01", "2026-11-30");
  eq(none.missing, ["обект → дружество"], "Добрич: без дружество");
  assert(validAt({ valid_from: "2026-11-01", valid_to: null }, "2026-11-01"), "граница от — включена");
  assert(validAt({ valid_from: null, valid_to: "2026-10-31" }, "2026-10-31"), "граница до — включена");
  assert(!validAt({ valid_from: null, valid_to: "2026-10-31" }, "2026-11-01"), "след до");
});

Deno.test("resolveSetup: празнични смени по дата (day_codes, 01.12.2026)", async () => {
  const r = new MemRepo();
  const base = await r.setupRaw("Кърджали");
  const a = (code: string, h: number) => ({ vtr_id: VTR, code, hours: h, kind: "work", seasons: null, legend: null, sort_order: 150, valid_from: "2026-12-01", valid_to: "2026-12-31" });
  const raw = { ...base, codes: base.codes.concat([a("А1", 7), a("А2", 7), a("А3", 6)]),
    dayCodes: [{ day: "2026-12-24", code: "А1" }, { day: "2026-12-25", code: "А2" }, { day: "2026-12-31", code: "А3" }, { day: "2026-12-30", code: "Х9" }, { day: "2027-01-01", code: "А1" }] };
  const dec = resolveSetup(raw, "2026-12-01", "2026-12-31");
  eq(dec.day_codes, [{ day: "2026-12-24", code: "А1" }, { day: "2026-12-25", code: "А2" }, { day: "2026-12-31", code: "А3" }], "декември: трите; непознат код (Х9) и чужд месец — вън");
  eq(dec.codes.filter((c) => c.code.charAt(0) === "А").map((c) => c.code), ["А1", "А2", "А3"], "кодовете А1–А3 са в декември");
  const jan = resolveSetup(raw, "2027-01-01", "2027-01-31");
  eq(jan.day_codes, [], "януари 2027: кодът А1 вече не е валиден (valid_to 31.12) → без празнична смяна");
  eq(resolveSetup(base, "2026-12-01", "2026-12-31").day_codes, [], "без настройката → празно");
  eq(resolveSetup(await r.setupRaw("Добрич"), "2026-12-01", "2026-12-31").day_codes, [], "без ВТР → празно");
});

Deno.test("числа → код (10.12.2026): parseHoursCodes, resolveSetup.hours_codes, hoursCode", async () => {
  eq(parseHoursCodes([{ hours: 8, code: "Д1/З", days: ["З1"] }, { hours: "8", code: "Х" }, { hours: 4 }, null, { hours: 4, code: "Д5/1", days: [] }]),
    [{ hours: 8, code: "Д1/З", days: ["З1"] }, { hours: 4, code: "Д5/1", days: null }], "часовете — число; без код — вън; празни дни → всеки ден");
  eq(parseHoursCodes("x"), [], "не масив → []");
  const r = new MemRepo();
  r.hoursCodes = parseHoursCodes([
    { hours: 4, code: "Д5/1" },                          // кодът го няма в този setupRaw → вън
    { hours: 8, code: "Д1/З", days: ["З1", "З2"] },
    { hours: 9, code: "Д1/З" },                          // часовете не са на кода → вън
    { hours: 8, code: "Д7" },                            // кодът е изтекъл (valid_to 31.10) → вън
    { hours: 10.5, code: "Д5/З", days: ["З1"] },
  ]);
  const nov = resolveSetup(await r.setupRaw("Кърджали"), "2026-11-01", "2026-11-30");
  eq(nov.hours_codes.map((x) => x.code), ["Д1/З", "Д5/З"], "ноември (З1): само валидните");
  eq(resolveSetup(await r.setupRaw("Кърджали"), "2026-07-01", "2026-07-31").hours_codes.map((x) => x.code), ["Д7"], "юли (Л): зимните кодове — вън; Д7 (без сезон) още валиден до 31.10");
  eq(resolveSetup(await r.setupRaw("Добрич"), "2026-11-01", "2026-11-30").hours_codes, [], "без ВТР → празно");
  eq([hoursCode(nov, "8", false), hoursCode(nov, "8", true), hoursCode(nov, "10,5", false), hoursCode(nov, "9", false), hoursCode(nov, "П", false)],
    ["Д1/З", "", "Д5/З", "", ""], "8 в делник → Д1/З; 8 в неделя (дни З1/З2) → няма; 10,5 → Д5/З; 9 → няма; буква → ''");
  // Празничната смяна първа (решение на Тенчо 10.12.2026): числото = часовете на кода на деня → кодът на деня.
  const hol = { season: "З1", hours_codes: [{ hours: 6, code: "Д8", days: null }], codes: [{ code: "А1", hours: 7, kind: "work" }, { code: "А3", hours: "6.0", kind: "work" }],
    day_codes: [{ day: "2026-12-24", code: "А1" }, { day: "2026-12-31", code: "А3" }] };
  eq([hoursCode(hol, "7", false, "2026-12-24"), hoursCode(hol, "6", false, "2026-12-31"), hoursCode(hol, "6", false, "2026-12-30"), hoursCode(hol, "8", false, "2026-12-24"), hoursCode(hol, "7", false, "2026-12-23")],
    ["А1", "А3", "Д8", "", ""], "7 на 24.12 → А1; 6 на 31.12 → А3 (не Д8); 6 на 30.12 → Д8; 8 на 24.12 → таблицата (тук няма 8); 7 в обикновен ден → няма");
  // 17.12.2026 (решение на Тенчо — Враца, Цветислава 4 ч.): при договор под 8 ч. — само код с часове ≤ договора.
  const sun9 = { season: "З1", hours_codes: [{ hours: 9, code: "Д6/1", days: ["Н"] }, { hours: 4, code: "Д5/1", days: null }] };
  eq([hoursCode(sun9, "9", true, "2026-12-06", 4), hoursCode(sun9, "9", true, "2026-12-06", 8), hoursCode(sun9, "9", true, "2026-12-06"), hoursCode(sun9, "4", false, "2026-12-07", 4), hoursCode(hol, "7", false, "2026-12-24", 4)],
    ["", "Д6/1", "Д6/1", "Д5/1", ""], "4 ч.: 9 в неделя → няма (обикновената смяна); 8 ч. / без договор → Д6/1; 4 при 4 ч. → Д5/1; А1 (7 ч.) при 4 ч. → няма");
  // „Подай“: договор без букви (6 ч.) — „9“ в неделя вече няма код (както браузърът) → спира; 8 ч. — Д6/1, минава.
  const st = (hpd: number) => [{ id: "s", store_name: "К", full_name: "Х", hours_per_day: hpd }] as unknown as Staff[];
  const rw = [{ staff_id: "s", letters: ["", "", "", "", "", "9"], locked: {} }] as unknown as RowRec[];
  const iss = (hpd: number) => submitIssues(st(hpd), rw, [{ staff_id: "s", hours_per_day: hpd, diff: 0 }], 31, "2026-12-01", sun9);
  eq([iss(6).length, iss(8).length], [1, 0], "6 ч. без букви: 9 в неделя → спира (17.12); 8 ч. → Д6/1, минава");
});

/* 16.12.2026 (сесия grafik-raboten-svoboden, решение на Тенчо — работният график е свободен): заменя проверката от
   10.12.2026 „число без код → „N ч. на дд.мм — няма смяна с толкова часа“, спира „Подай““. Числото без код влиза в
   официалния с обикновената смяна по договора (ordinaryCode) и НЕ спира; спира само договор без букви. 🔒 — както досега. */
Deno.test("submit: число без код → обикновената смяна по договора, не спира; спира само договор без букви; 🔒 го покрива (16.12.2026)", async () => {
  const r = new MemRepo();
  r.hoursCodes = [{ hours: 8, code: "Д1/З", days: ["З1", "З2"] }];
  const ids = await filled(r);
  // Ноември 2026: 01.11 — неделя, 02.11 — понеделник, 05.11 — четвъртък.
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [
    { staff_id: ids[0], letters: L30(["8", "8", "", "", "9"]) },
    { staff_id: ids[1], letters: L30(["", "0,5", "", "", "24"]) },
  ] });
  const x = await sub(r, snap(ids));
  eq([x.status, x.body.status], [200, "submitted"], "8 в неделя, 9, 0,5, 24 — без код в таблицата, но с обикновената смяна → подаден");
  // Договор без букви (6 ч. — в настройката няма ред за него): числото няма никаква смяна → спира.
  const r2 = new MemRepo();
  const j = await filled(r2);
  r2.staff.filter((q) => q.id === j[0])[0].hours_per_day = 6;
  await call(r2, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: j[0], letters: L30(["", "9", "", "", "10,5"]) }] });
  const bad = await sub(r2, snap(j));
  eq([bad.status, bad.body.reason], [409, "off_norm"], "договор 6 ч. без букви → отказ");
  eq(bad.body.issues, [nm(r2, j[0]) + ": 9 ч. на 02.11 — няма смяна с толкова часа", nm(r2, j[0]) + ": 10,5 ч. на 05.11 — няма смяна с толкова часа"], "кой и кой ден");
  await call(r2, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: j[0], letters: L30(["", "9", "", "", "10,5"]), locked: { "2": "Д1/З", "5": "Д1/З" } }] });
  eq((await sub(r2, snap(j))).status, 200, "🔒 заключеният код покрива числото");
  eq(submitIssues([], [], [], 30, "2026-11-01"), [], "без setup (стар извикващ) — нищо не гърми");
});

Deno.test("ordinaryCode: обикновената смяна по договора и вида ден (16.12.2026)", () => {
  const lm = [
    { letter: "П", day_kind: "З1", code: "Д1/З", hours_per_day: null }, { letter: "П", day_kind: "Н", code: "Д6/2", hours_per_day: null },
    { letter: "П", day_kind: "З1", code: "Д5/1", hours_per_day: 4 }, { letter: "ЛД", day_kind: "З1", code: "Д5/З", hours_per_day: null },
  ];
  const st = { season: "З1", letter_map: lm, day_codes: [{ day: "2026-12-24", code: "А1" }] };
  eq([ordinaryCode(st, 8, false), ordinaryCode(st, 8, true), ordinaryCode(st, 4, false), ordinaryCode(st, 4, true), ordinaryCode(st, 6, false)],
    ["Д1/З", "Д6/2", "Д5/1", "Д5/1", ""], "8 ч.: делник Д1/З, неделя Д6/2; 4 ч.: Д5/1 (и в неделя — няма П|Н); 6 ч. без букви → ''");
  eq([ordinaryCode(st, 8, false, "2026-12-24"), ordinaryCode(st, 4, false, "2026-12-24"), ordinaryCode(st, 8, false, "2026-12-23")],
    ["А1", "Д5/1", "Д1/З"], "празничната смяна — само при 8 ч. на датата ѝ");
  eq(ordinaryCode({ season: "З1" }, 8, false), "", "без букви в setup → ''");
});

// 16.12.2026 (grafik-raboten-svoboden): числата са 0,5 … 24 през 0,5 (дотогава 1–12 и до 11,5).
Deno.test("badCells: букви, свободни часове 0,5–24, извън месеца", () => {
  const ok = ["П", "ЛД"];
  eq(badCells(["П", "", "ЛД", "9", "12", "1", "13", "24", "20"], 30, ok), [], "валидни (вкл. 13, 20, 24)");
  eq(badCells(["П", "0", "25", "1.5", "Х", 5, "024", "100"], 30, ok), ["2: „0“", "3: „25“", "4: „1.5“", "5: „Х“", "6: не е текст", "7: „024“", "8: „100“"], "невалидни поотделно (0 и 25 — не)");
  eq(badCells(["10,5", "1,5", "11,5", "12,5", "0,5", "10,4", "23,5", "24,5", "0,0"], 30, ok), ["6: „10,4“", "8: „24,5“", "9: „0,0“"], "половинки: 0,5 … 23,5 — да; 24,5 / 10,4 — не");
  const a = new Array(31).fill(""); a[30] = "П";
  eq(badCells(a, 30, ok), ["31: денят не е в месеца"], "31-ви при 30 дни");
  a[30] = ""; eq(badCells(a, 30, ok), [], "празен 31-ви е позволен");
  assert(badCells(new Array(32).fill(""), 30, ok) === null, "32 елемента");
  assert(badCells("П", 30, ok) === null, "не масив");
});

// ── Пропуск и списъци ─────────────────────────────────────────────────────
Deno.test("без пропуск / подправен / изтекъл → 401 и базата НЕ се отваря", async () => {
  const r = new MemRepo();
  for (const s of [undefined, "", "abc.def", 42]) {
    const x = await call(r, null, { action: "me" }, { session: s });
    eq([x.status, x.body.reason], [401, "session_expired"], "пропуск " + String(s));
  }
  const tok = await signSession({ uid: U.admin.id, role: "admin", email: U.admin.email });
  const later = Math.floor(Date.now() / 1000) + 13 * 3600;
  const x = await call(r, null, { action: "me" }, { session: tok, now: later });
  eq(x.status, 401, "изтекъл след 12 ч.");
  const forged = tok.split(".")[0] + "." + "A".repeat(43);
  eq((await call(r, null, { action: "me" }, { session: forged })).status, 401, "чужд подпис");
  eq(r.opened, 0, "базата не е отворена нито веднъж");
});

Deno.test("ролята е от базата, не от пропуска", async () => {
  const r = new MemRepo();
  const tok = await signSession({ uid: U.sklK.id, role: "admin", email: U.sklK.email }); // пропуск с „admin“
  const x = await call(r, null, { action: "me" }, { session: tok });
  eq(x.body.kind, "viewer", "склад си остава viewer");
});

Deno.test("неактивен, извън beta, непознат → 403", async () => {
  const r = new MemRepo();
  eq((await call(r, U.off, { action: "me" })).body.reason, "inactive", "неактивен");
  eq((await call(r, U.outside, { action: "me" })).body.reason, "not_beta", "извън beta");
  const ghost = { ...U.admin, id: "99999999-0000-4000-8000-000000000000" };
  eq((await call(r, ghost, { action: "me" })).status, 403, "няма го в users");
  r.access = r.access.filter((x) => !(x.list === "beta" && x.email !== "ten.tenev@temax.bg"));
  eq((await call(r, U.mgrK, { action: "me" })).body.reason, "not_beta", "махнат от beta → веднага без достъп");
  r.access = [];
  eq((await call(r, U.admin, { action: "me" })).body.reason, "not_beta", "празна grafik_access → никой");
});

Deno.test("me: вид и видими обекти за всеки", async () => {
  const r = new MemRepo();
  const me = async (u: User) => (await call(r, u, { action: "me" })).body;
  const a = await me(U.admin); eq([a.kind, a.stores.length, a.can_admin], ["admin", 4, true], "admin");
  const t = await me(U.trz); eq([t.kind, t.stores.length, t.can_admin, t.stores.some((s: { can_edit: boolean }) => s.can_edit)], ["trz", 4, false, false], "ТРЗ (role admin) — само чете");
  const m = await me(U.mgrK); eq([m.kind, m.stores], ["manager", [{ name: "Кърджали", can_edit: true, in_scope: true }]], "manager");
  const v = await me(U.sklK); eq([v.kind, v.stores], ["viewer", [{ name: "Кърджали", can_edit: false, in_scope: true }]], "склад");
  const g = await me(U.regSh); eq([g.kind, g.stores.map((s: { name: string }) => s.name), g.can_reopen], ["regional", ["Шумен", "Добрич"], true], "регионален");
  const ar = await me(U.admReg); eq([ar.kind, ar.can_admin, ar.stores.length], ["regional", false, 4], "admin с is_regional → регионален (пакет 1, т.8): чете всички");
});

// ── Матрица чете / пише ──────────────────────────────────────────────────
Deno.test("load_month: свой/чужд обект по вид", async () => {
  const r = new MemRepo();
  const st = async (u: User, store: string) => (await call(r, u, { action: "load_month", store, month: "2026-11" })).status;
  eq(await st(U.mgrK, "Кърджали"), 200, "manager — своя");
  eq(await st(U.mgrK, "Шумен"), 403, "manager — чужд");
  eq(await st(U.sklK, "Кърджали"), 200, "склад — своя");
  eq(await st(U.sklK, "Раднево"), 403, "склад — чужд");
  eq(await st(U.regSh, "Шумен"), 200, "регионален — свой");
  eq(await st(U.regSh, "Кърджали"), 403, "регионален — чужд");
  eq(await st(U.admin, "Раднево"), 200, "admin — всеки");
  eq(await st(U.admin, "Няма такъв"), 400, "непознат обект");
  eq((await call(r, U.admin, { action: "load_month", store: "Кърджали", month: "2026-13" })).status, 400, "лош месец");
  const x = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([x.days, x.status, x.can_edit, x.staff.length, x.setup.season], [30, "draft", true, 2, "З1"], "съдържание");
  const y = (await call(r, U.sklK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq(y.can_edit, false, "склад не пише");
});

Deno.test("save_rows: кой може да пише", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  const save = async (u: User, store: string, sid = ids[0]) =>
    (await call(r, u, { action: "save_rows", store, month: "2026-11", rows: [{ staff_id: sid, letters: L30(["П"]) }] })).body;
  eq((await save(U.mgrK, "Кърджали")).ok, true, "manager — своя");
  eq((await save(U.sklK, "Кърджали")).reason, "readonly", "склад");
  eq((await save(U.trz, "Кърджали")).reason, "readonly", "ТРЗ (role admin) не пише");
  eq((await save(U.regSh, "Кърджали")).reason, "readonly", "регионален — чужд");
  const sh = kStaff(r, "Шумен")[0];
  eq((await save(U.regSh, "Шумен", sh)).ok, true, "регионален — свой");
  eq((await save(U.admin, "Раднево", kStaff(r, "Раднево")[0])).ok, true, "admin");
  eq((await save(U.mgrK, "Кърджали", sh)).message, "Служител не е от този обект.", "служител от друг обект");
});

Deno.test("save_rows: клетки — изрична грешка, нищо не се записва наполовина", async () => {
  const r = new MemRepo();
  const [a, b] = kStaff(r);
  const x = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [
    { staff_id: a, letters: L30(["П", "9", "ЛД"]) },
    { staff_id: b, letters: L30(["Х", "", "25"]) },
  ] });
  eq([x.status, x.body.reason], [400, "bad_cells"], "отказ");
  eq(x.body.errors, [{ staff_id: b, cells: ["1: „Х“", "3: „25“"] }], "по клетка (16.12.2026: 25 — над 24)");
  eq([r.rows.length, r.months.length], [0, 0], "нищо не е записано, месец не е създаден");
  const y = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: L30(["П", "9", "ЛД"]), locked: { "3": "Д4/З" } }] });
  eq(y.body.saved, 1, "свободни часове „9“ се приемат");
  eq([r.rows[0].letters[1], r.rows[0].locked, r.rows[0].updated_by], ["9", { "3": "Д4/З" }, "tencho.tenev13@gmail.com"], "записът");
  const z = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: L30(), locked: { "31": "Д1" } }] });
  eq(z.status, 400, "заключен 31-ви в 30-дневен месец");
  const d = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: L30() }, { staff_id: a, letters: L30() }] });
  eq(d.status, 400, "един служител два пъти");
});

// ── Подаване, ТРЗ, връщане ───────────────────────────────────────────────
async function filled(r: MemRepo, store = "Кърджали", who = U.mgrK) {
  const ids = kStaff(r, store);
  await call(r, who, { action: "save_rows", store, month: "2026-11", rows: ids.map((id) => ({ staff_id: id, letters: L30(["П"]) })) });
  return ids;
}
const snap = (ids: string[], days = 30) => ({ rows: ids.map((id) => ({ staff_id: id, codes: new Array(days).fill(""), official: 168, target: 168, diff: 0, norm: 168 } as Record<string, unknown>)),
  header: { company_name: "ФАЛШИВО", approver: "Някой друг", compiled_by: "Хакер" } });

Deno.test("submit: снимка, заглавка от сървъра, после заключено", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids.slice(0, 1)) })).body.reason, "bad_snapshot", "липсващ ред");
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids, 31) })).body.reason, "bad_snapshot", "31 кода при 30 дни");
  eq((await call(r, U.sklK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) })).body.reason, "readonly", "склад не подава");
  const x = await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) });
  eq([x.status, x.body.status, x.body.submitted_by_name], [200, "submitted", "Управител Кърджали"], "подаден");
  const h = (r.months[0].snapshot as { header: Record<string, unknown> }).header;
  eq([h.company_name, h.approver, h.compiled_by, h.season], ["\"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 3\" ЕООД", "Теодор Тенев", "Управител Кърджали", "З1"], "заглавката е от базата, не от клиента");
  eq(r.audits.map((a) => a.event), ["grafik_submit"], "audit");
  eq((await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30() }] })).body.reason, "submitted", "подаден → без промени");
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) })).body.reason, "submitted", "втори път");
  eq((await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body.can_edit, false, "екранът знае, че е заключен");
});

Deno.test("submit: ред на служител, изкаран от месеца след въвеждането, не се иска в снимката", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  r.staff.filter((s) => s.id === ids[1])[0].left_on = "2026-10-31";        // напуснал преди ноември
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) })).body.reason, "bad_snapshot", "с него — отказ (не е в графика)");
  const x = await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap([ids[0]]) });
  eq([x.status, x.body.status], [200, "submitted"], "без него — подаден");
  r.staff.push({ id: nid(), store_name: "Кърджали", short_name: "Х", full_name: "Х", hired_on: "2026-12-01", left_on: null });
});

Deno.test("staffInMonth: граници", () => {
  eq([staffInMonth({ left_on: "2026-11-01" }, "2026-11-01", "2026-11-30"), staffInMonth({ left_on: "2026-10-31" }, "2026-11-01", "2026-11-30"),
      staffInMonth({ hired_on: "2026-11-30" }, "2026-11-01", "2026-11-30"), staffInMonth({ hired_on: "2026-12-01" }, "2026-11-01", "2026-11-30"), staffInMonth({}, "2026-11-01", "2026-11-30")],
     [true, false, true, false, true], "напуснал на 1-ви е в месеца; назначен на последния — също");
});

// „Подай" спира (решение 04.11.2026, вариант а) — и на сървъра, не само в браузъра.
const sub = (r: MemRepo, s: unknown) => call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: s });
const nm = (r: MemRepo, id: string) => String(r.staff.filter((s) => s.id === id)[0].full_name);

Deno.test("submit: извън нормата → 409 off_norm със списъка и подсказката; нищо не се записва", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  const s = snap(ids);
  Object.assign(s.rows[0], { official: 40, target: 168, diff: -128 });
  const x = await sub(r, s);
  eq([x.status, x.body.reason], [409, "off_norm"], "отказ");
  eq(x.body.issues, [nm(r, ids[0]) + ": 40 ч. вместо 168 ч."], "кой и с колко");
  eq(x.body.hint, "Сложи кодове за дните или О/Б/Н; ако човекът не работи този месец — сложи му „Назначен на“ / „Напуснал на“ в 👥 Персонал.", "подсказката");
  assert(String(x.body.message).indexOf(nm(r, ids[0]) + ": 40 ч. вместо 168 ч.") >= 0 && String(x.body.message).indexOf("„Назначен на“ / „Напуснал на“ в 👥 Персонал") >= 0, "съобщението носи и двете");
  eq([r.months[0].status, r.months[0].snapshot, r.audits.length], ["draft", null, 0], "месецът остава чернова");
  Object.assign(s.rows[0], { official: 168.5, diff: 0.5 });
  eq((await sub(r, s)).body.issues, [nm(r, ids[0]) + ": 168,5 ч. вместо 168 ч."], "и над нормата, с десетична запетая");
});

// 16.12.2026: „9“ без код вече НЕ спира (обикновената смяна по договора) — остават празният и липсващият ред.
Deno.test("submit: празен ред и липсващ ред → 409, свободни часове без код — не; норма 0 → минава", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  // Празен ред (записан, без букви) у първия; свободни часове „9“ на 05.11 у втория.
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30() }, { staff_id: ids[1], letters: L30(["П", "", "", "", "9"]) }] });
  // Нов служител без ред изобщо.
  const newId = nid();
  r.staff.push({ id: newId, store_name: "Кърджали", short_name: "НОВ", full_name: "Нов Новев", sort_order: 0, left_on: null, hired_on: "2026-11-16" });
  const s = snap([...ids, newId]);
  s.rows[2].norm = 88;
  const x = await sub(r, s);
  eq([x.status, x.body.reason], [409, "off_norm"], "отказ");
  eq(x.body.issues, [
    nm(r, ids[0]) + ": редът в графика е празен (0 ч. вместо 168 ч.)",
    "Нов Новев: няма ред в графика за месеца (0 ч. вместо 88 ч.)",
  ], "двата — с имената; „9“ на втория — не");
  eq((await sub(r, snap(ids))).body.reason, "bad_snapshot", "човек без ред не може просто да изпадне от снимката");
  // Норма 0 (назначен след последния работен ден) — празен ред не спира; поправените — минава.
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["П"]) }, { staff_id: ids[1], letters: L30(["П"]) }] });
  s.rows[2].norm = 0;
  const ok = await sub(r, s);
  eq([ok.status, ok.body.status], [200, "submitted"], "подаден");
});

Deno.test("submit: ЛД в неделя → 409 с деня; ЛД в делник и ЗД в неделя — не (05.11.2026)", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  // Ноември 2026: 1.11 и 8.11 са неделя, 2.11 — понеделник.
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [
    { staff_id: ids[0], letters: L30(["ЛД", "ЛД", "", "", "", "", "", "ЛД"]) },
    { staff_id: ids[1], letters: L30(["ЗД", "ЛД"]) },
  ] });
  const x = await sub(r, snap(ids));
  eq([x.status, x.body.reason], [409, "off_norm"], "отказ");
  eq(x.body.issues, [nm(r, ids[0]) + ": ЛД в неделя на 01.11 — ползвай ЗД", nm(r, ids[0]) + ": ЛД в неделя на 08.11 — ползвай ЗД"], "само неделите с ЛД, с датите");
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["ЗД", "ЛД", "", "", "", "", "", "ЗД"]) }] });
  eq((await sub(r, snap(ids))).status, 200, "сменено на ЗД → подаден");
});

Deno.test("submit: снимка без часовете → bad_snapshot (не се приема мълчаливо като 0)", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  const s = snap(ids);
  delete s.rows[0].diff;
  eq((await sub(r, s)).body.reason, "bad_snapshot", "без diff");
});

Deno.test("submit: без данни за дружеството → 409, но попълването е позволено", async () => {
  const r = new MemRepo();
  const ids = await filled(r, "Раднево", U.admin);
  eq(r.rows.length, 1, "Раднево се попълва");
  const x = await call(r, U.admin, { action: "submit", store: "Раднево", month: "2026-11", snapshot: snap(ids) });
  eq([x.status, x.body.reason], [409, "missing_company"], "отказ");
  assert(String(x.body.message).indexOf("адрес на дружеството") >= 0, "казва какво липсва");
});

Deno.test("ТРЗ: само подадени месеци, без запис", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  await filled(r, "Шумен", U.regSh);
  eq((await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11" })).body.reason, "not_submitted", "чернова — не");
  const o0 = (await call(r, U.trz, { action: "overview", month: "2026-11" })).body.stores.filter((x: { status: string }) => x.status);
  eq(o0.map((x: { store: string; status: string }) => [x.store, x.status]).sort(), [["Кърджали", "draft"], ["Шумен", "draft"]], "overview: черновите — само статусът (08.12)");
  eq(o0.map((x: { rows: number; last_at: unknown; last_by: unknown; submitted_at: unknown; off_norm: unknown; changes: unknown }) => [x.rows, x.last_at, x.last_by, x.submitted_at, x.off_norm, x.changes]), [[0, null, null, null, null, null], [0, null, null, null, null, null]], "чернова за ТРЗ — без редове и последна промяна");
  await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) });
  const l = await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11", prev: true });
  eq([l.status, l.body.status, l.body.can_edit, l.body.prev_rows], [200, "submitted", false, []], "подаден — да; без предходен месец");
  const o = (await call(r, U.trz, { action: "overview", month: "2026-11" })).body.stores;
  eq(o.filter((s: { status: string }) => s.status).map((s: { store: string; status: string }) => [s.store, s.status]), [["Кърджали", "submitted"], ["Шумен", "draft"]], "overview: подаденият и черновата (08.12)");
  // 27.12.2026 (решение на Тенчо): „👥 Персонал“ — и за ТРЗ, само за четене; записът остава отказан.
  eq((await call(r, U.trz, { action: "staff_list", store: "Кърджали" })).status, 200, "staff_list — само четене");
  eq((await call(r, U.trz, { action: "staff_save", store: "Кърджали", fields: { short_name: "Х", full_name: "Х Х" } })).status, 403, "staff_save — не");
  eq((await call(r, U.trz, { action: "reopen", store: "Кърджали", month: "2026-11" })).body.reason, "readonly", "reopen — не");
  eq((await call(r, U.trz, { action: "admin_get" })).status, 403, "админ — не");
});

Deno.test("reopen: admin и регионалният — да, ръководителят — не", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) });
  eq((await call(r, U.mgrK, { action: "reopen", store: "Кърджали", month: "2026-11" })).body.reason, "forbidden", "manager");
  const x = await call(r, U.admin, { action: "reopen", store: "Кърджали", month: "2026-11" });
  eq([x.body.status, r.months[0].status, r.months[0].submitted_by], ["draft", "draft", null], "admin връща");
  // От 20.11.2026 снимката остава (за ТРЗ) — с reopened и буквите към момента на връщането.
  const rs = r.months[0].snapshot as Record<string, Record<string, unknown>>;
  eq([rs.reopened.by, rs.reopened.submitted_by, Object.keys(rs.letters).length], ["ten.tenev@temax.bg", "tencho.tenev13@gmail.com", ids.length], "пазено подаване");
  eq((await call(r, U.admin, { action: "reopen", store: "Кърджали", month: "2026-11" })).body.reason, "not_submitted", "вече е чернова");
  const sh = await filled(r, "Шумен", U.regSh);
  await call(r, U.regSh, { action: "submit", store: "Шумен", month: "2026-11", snapshot: snap(sh) });
  eq((await call(r, U.regSh, { action: "reopen", store: "Шумен", month: "2026-11" })).body.status, "draft", "регионален — свой");
});

Deno.test("overview: регионалният вижда само своите", async () => {
  const r = new MemRepo();
  await filled(r);
  const ro = (await call(r, U.regSh, { action: "overview", month: "2026-11" })).body;
  eq(ro.stores.map((s: { store: string }) => s.store), ["Шумен"], "без Кърджали; Добрич е без дружество → не е в обзора");
  eq(ro.no_company, [], "регионалният не вижда списъка без дружество (той е за admin)");
  const ab = (await call(r, U.admin, { action: "overview", month: "2026-11" })).body;
  eq(ab.stores.filter((s: { store: string }) => s.store === "Кърджали")[0].rows, 2, "admin вижда редовете на Кърджали");
  eq(ab.no_company, ["Добрич"], "admin: обектите без дружество — отделно, за да не се скрие пропуск");
});

// ── Обзор (етап 1е-1, решение 04.11.2026) ─────────────────────────────────
Deno.test("overview: обхват — обектите с дружество; ТЦД 2 (без ВТР) — с no_vtr (26.12.2026)", async () => {
  const r = new MemRepo();
  const C2 = "6a1d0000-0000-4000-8000-0000000000c2";
  r.stores.push("Логистичен склад Добрич");
  r.admin.companies.push({ id: C2, name: "\"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 2\" ЕООД", eik: "206360338", mol: null, addr: null });
  r.admin.grafik_store_company.push({ id: nid(), store_name: "Логистичен склад Добрич", company_id: C2, blank_name: "x", address: null, valid_from: null, valid_to: null });
  // Връзка, изтекла преди месеца → все едно няма дружество.
  r.admin.grafik_store_company.push({ id: nid(), store_name: "Добрич", company_id: C3, blank_name: "x", address: null, valid_from: null, valid_to: "2026-10-31" });
  const ab = (await call(r, U.admin, { action: "overview", month: "2026-11" })).body;
  eq(ab.stores.map((s: { store: string }) => s.store), ["Кърджали", "Шумен", "Раднево", "Логистичен склад Добрич"], "складът на ТЦД 2 — да; Добрич — не");
  eq(ab.stores.map((s: { no_vtr?: string }) => s.no_vtr || ""), ["", "", "", "няма правилник (ВТР) за ТЦД 2"], "само складът е без ВТР");
  eq(ab.no_company, ["Добрич"], "Добрич (изтекла връзка) — в пропуските; складът на ТЦД 2 — не");
  eq(ab.stores[0].company, "\"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 3\" ЕООД", "дружеството");
  // Връзката на Добрич от декември → в обзора за декември.
  r.admin.grafik_store_company.push({ id: nid(), store_name: "Добрич", company_id: C3, blank_name: "x", address: null, valid_from: "2026-12-01", valid_to: null });
  eq((await call(r, U.admin, { action: "overview", month: "2026-12" })).body.stores.map((s: { store: string }) => s.store).indexOf("Добрич") >= 0, true, "декември — да");
});

Deno.test("overview: чернова → последна промяна (кой, кога); подаден → извън нормата от снимката", async () => {
  const r = new MemRepo();
  const ids = await filled(r);                                              // Кърджали — mgrK
  await filled(r, "Шумен", U.regSh);
  const o1 = (await call(r, U.admin, { action: "overview", month: "2026-11" })).body.stores;
  const k1 = o1.filter((s: { store: string }) => s.store === "Кърджали")[0];
  eq([k1.status, k1.last_by, typeof k1.last_at, k1.off_norm], ["draft", "Управител Кърджали", "string", null], "чернова: кой (име от users) и кога; без „извън нормата“");
  eq(o1.filter((s: { store: string }) => s.store === "Раднево")[0].status, null, "не е започнат → status null");
  const s = snap(ids);
  await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: s });
  r.months[0].snapshot = { rows: [
    { full_name: "Красимира Павлова", codes: ["Д1/З"], official: 40, target: 168, diff: -128, norm: 168 },
    { full_name: "Атанас Бакалов", codes: [""], official: 0, target: 0, diff: 0, norm: 168 },
    { full_name: "Наред", codes: ["Д1/З"], official: 168, target: 168, diff: 0, norm: 168 },
  ] };                                                                      // старо подаване (преди правилото)
  const k2 = (await call(r, U.trz, { action: "overview", month: "2026-11" })).body.stores.filter((x: { store: string }) => x.store === "Кърджали")[0];
  eq([k2.store, k2.status, k2.off_norm], ["Кърджали", "submitted", ["Красимира Павлова: 40 ч. вместо 168 ч.", "Атанас Бакалов: няма ред в графика за месеца (0 ч. вместо 168 ч.)"]], "ТРЗ вижда кой е извън нормата");
  const sh2 = (await call(r, U.trz, { action: "overview", month: "2026-11" })).body.stores.filter((x: { store: string }) => x.store === "Шумен")[0];
  eq([sh2.status, sh2.off_norm, sh2.last_at], ["draft", null, null], "ТРЗ: Шумен — чернова, без извън нормата и последна промяна");
});

Deno.test("overview 08.12: ТРЗ — „Служители“ и „Активни“ като admin, вкл. черновите", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  await filled(r, "Шумен", U.regSh);
  await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) });
  const pick = (b: { stores: { store: string; staff: number; active: number | null }[] }) => b.stores.map((x) => [x.store, x.staff, x.active]);
  const t = (await call(r, U.trz, { action: "overview", month: "2026-11" })).body;
  const a = (await call(r, U.admin, { action: "overview", month: "2026-11" })).body;
  eq(pick(t), pick(a), "ТРЗ = admin, ред по ред");
  const k = t.stores.filter((x: { store: string }) => x.store === "Кърджали")[0], sh = t.stores.filter((x: { store: string }) => x.store === "Шумен")[0];
  assert(k.staff > 0 && typeof k.active === "number" && k.active > 0, "подаденият: числата не са 0 / null");
  assert(sh.staff > 0 && typeof sh.active === "number" && sh.active > 0, "черновата: числата не са 0 / null");
});

Deno.test("report_people 09.12: admin и ТРЗ — всички обекти; подаден → снимка + промени, чернова → букви + персонал; одит", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  await chg(r, U.mgrK, { staff_id: ids[0], day: 5, actual: "Б", reason: "болничен" });
  await filled(r, "Шумен", U.regSh);
  r.staff.filter((x) => x.store_name === "Шумен").forEach((x) => { (x as Record<string, unknown>).note = "лична бележка"; });
  const a = await call(r, U.admin, { action: "report_people", month: "2026-11" });
  eq(a.status, 200, "admin: " + JSON.stringify(a.body).slice(0, 200));
  const by = (b: { stores: { store: string }[] }, n: string) => b.stores.filter((x) => x.store === n)[0] as Record<string, unknown>;
  const k = by(a.body, "Кърджали"), sh = by(a.body, "Шумен");
  eq([k.status, k.filed, Array.isArray((k.snapshot as { rows: unknown[] }).rows), (k.changes as unknown[]).length], ["submitted", true, true, 1], "Кърджали: подаден, снимката, 1 промяна");
  eq((k.changes as { actual: string; day: number }[])[0].actual, "Б", "промяната е вътре");
  eq([(k.snapshot as { hours_fill: unknown }).hours_fill, k.pairs], [false, []], "24.12: белегът за плановата „О“ и двойките (тук няма)");
  eq("staff" in k, false, "подаденият — без персонала (от снимката)");
  eq([sh.status, sh.filed, Array.isArray(sh.staff), Array.isArray(sh.rows)], ["draft", false, true, true], "Шумен: чернова — буквите и персоналът");
  assert((sh.rows as { letters: string[] }[]).length > 0, "черновата има редове с букви");
  const st0 = (sh.staff as Record<string, unknown>[])[0];
  eq(["note" in st0, "full_name" in st0, "id" in st0], [false, true, true], "персоналът — само нужните полета");
  assert(a.body.stores.every((x: { setup: unknown; company: string }) => !!x.setup && !!x.company), "настройката и дружеството — за всеки обект");
  eq(a.body.stores.map((x: { store: string }) => x.store).indexOf("Добрич"), -1, "Добрич (без дружество за ноември) — извън отчета");
  const t = await call(r, U.trz, { action: "report_people", month: "2026-11" });
  eq([t.status, by(t.body, "Шумен").filed, by(t.body, "Кърджали").filed], [200, false, true], "ТРЗ — и черновата (отбелязана)");
  for (const u of [U.mgrK, U.regSh, U.sklK]) eq((await call(r, u, { action: "report_people", month: "2026-11" })).status, 403, "само admin и ТРЗ: " + u.email);
  eq((await call(r, U.admin, { action: "report_people", month: "2026-13" })).status, 400, "невалиден месец");
  const au = r.gaudits.filter((e) => e.event === "grafik_report_people");
  eq(au.length, 2, "одит — всяко теглене (admin + ТРЗ), без dedup");
  eq([au[0].month, au[0].store_name, au[0].dedup_key], ["2026-11", null, null], "одит: месецът, без обект");
  // ТРЗ при върнат месец — последното подаване.
  await call(r, U.admin, { action: "approve_regional", store: "Кърджали", month: "2026-11" });   // две одобрения: ТРЗ връща след регионалния
  r.mails.length = 0; r.pushes.length = 0;   // известието до ТРЗ (18.12.2026) — тук се гледа само писмото при връщане
  await call(r, U.trz, { action: "return", store: "Кърджали", month: "2026-11", comment: "моля" });
  const t2 = by((await call(r, U.trz, { action: "report_people", month: "2026-11" })).body, "Кърджали");
  const a2 = by((await call(r, U.admin, { action: "report_people", month: "2026-11" })).body, "Кърджали");
  eq([t2.filed, t2.status, a2.filed, a2.status], [true, "submitted", false, "draft"], "върнат: ТРЗ — последното подаване; admin — черновата");
});

Deno.test("report_people 24.12: двата договора и белегът за плановата „О“ — за „Вътрешни реално“", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const pid = nid();
  Object.assign(r.staff.filter((x) => x.id === ids[0])[0], { pair_id: pid, pair_part: 2, hired_on: "2026-11-02" });
  Object.assign(r.staff.filter((x) => x.id === ids[1])[0], { pair_id: pid, pair_part: 1 });
  (r.months[0].snapshot as Record<string, unknown>).hours_fill = true;
  const b = (await call(r, U.trz, { action: "report_people", month: "2026-11" })).body;
  const k = b.stores.filter((x: { store: string }) => x.store === "Кърджали")[0];
  eq([k.pairs, k.snapshot.hours_fill], [[{ first: ids[1], second: ids[0], from: "2026-11-02", to: "" }], true], "първи / втори, назначението на втория; hours_fill от снимката");
});

// ── Т.5 (09.12.2026): ЕГН. Всички имена и ЕГН — измислени (ЕГН с вярна контролна цифра).
const E1 = "7501020018", E2 = "8805151235", E3 = "0452057773", E4 = "9901010002";
const egnDigits = (x: unknown) => { const t = JSON.stringify(x); return [E1, E2, E3, E4].filter((e) => t.indexOf(e) >= 0); };
const withoutKey = async (fn: () => Promise<void>) => { Deno.env.delete("GRAFIK_EGN_KEY"); try { await fn(); } finally { Deno.env.set("GRAFIK_EGN_KEY", EGN_TEST_KEY); } };

Deno.test("т.5 egnValid / egnClean / egnMask: 10 цифри, дата, контролна; водеща нула от Excel", () => {
  for (const e of [E1, E2, E3, E4, "7552300010"]) eq(egnValid(e), true, "валидно " + e);
  eq(egnValid("7501020019"), false, "грешна контролна");
  eq(egnValid("7513020014"), false, "месец 13 (контролната е вярна)");
  eq(egnValid("7502300013"), false, "30 февруари (контролната е вярна)");
  eq([egnValid("750102001"), egnValid("75010200181"), egnValid("75O1020018"), egnValid(7501020018), egnValid(null)], [false, false, false, false, false], "дължина / буква / не низ");
  eq([egnClean(" 750 102-0018 "), egnClean("452057773"), egnClean(452057773), egnClean(7501020018), egnClean(null)], [E1, E3, E3, E1, ""], "изчистване; 9 цифри → водеща 0");
  eq(egnMask(E1), "••••••0018", "маска");
});

Deno.test("т.5 egn_set / egn_list: само admin и ТРЗ; маска; в базата — шифър, вързан за човека; одит без стойността", async () => {
  const r = new MemRepo();
  const [a, c] = kStaff(r);
  const set = (u: User, id: string, egn: unknown) => call(r, u, { action: "egn_set", store: "Кърджали", staff_id: id, egn });
  const x = await set(U.trz, a, " " + E1 + " ");
  eq([x.status, x.body.egn], [200, "••••••0018"], "ТРЗ записва; връща маска: " + JSON.stringify(x.body));
  eq((await set(U.admin, c, E2)).status, 200, "admin записва");
  for (const u of [U.mgrK, U.regSh, U.sklK, U.admReg]) {
    eq((await set(u, a, E3)).status, 403, "запис — не: " + u.email);
    eq((await call(r, u, { action: "egn_list", store: "Кърджали" })).status, 403, "списък — не: " + u.email);
  }
  eq(egnDigits(r.egns).length, 0, "в базата — без чисто ЕГН");
  assert(r.egns[a].enc !== r.egns[c].enc && r.egns[a].enc.length >= 40, "шифър");
  const ls = await call(r, U.admin, { action: "egn_list", store: "Кърджали" });
  eq(ls.status, 200, "списък");
  const A = ls.body.staff.filter((z: { id: string }) => z.id === a)[0], C = ls.body.staff.filter((z: { id: string }) => z.id === c)[0];
  eq([A.egn, C.egn, A.egn_bad], ["••••••0018", "••••••1235", false], "маските");
  eq(egnDigits(ls.body).length, 0, "списъкът — само маски");
  // Шифърът, преместен към друг човек, не се отваря (AAD = staff_id).
  r.egns[c] = { ...r.egns[a] };
  const C2 = (await call(r, U.trz, { action: "egn_list", store: "Кърджали" })).body.staff.filter((z: { id: string }) => z.id === c)[0];
  eq([C2.egn, C2.egn_bad], [null, true], "преместен шифър → „не се отваря“, не чуждото ЕГН");
  // Невалидно → 400, нищо не се пипа.
  const before = r.egns[a].enc;
  const bad = await set(U.trz, a, "7501020019");
  eq([bad.status, bad.body.reason, r.egns[a].enc === before], [400, "egn_invalid", true], "невалидно — отказ, старото остава");
  // Изтриване.
  eq((await set(U.trz, a, "")).body.egn, null, "празно → изтрито");
  eq(a in r.egns, false, "редът е махнат");
  const au = r.gaudits.filter((e) => e.event === "grafik_egn_set");
  eq(au.length, 3, "одит — всяко въвеждане / смяна / изтриване");
  eq(au.map((e) => (e.details as { what: string }).what), ["ЕГН сменено", "ЕГН сменено", "ЕГН изтрито"], "одит: какво");
  eq(egnDigits(r.gaudits).length + egnDigits(r.audits).length, 0, "одитът — без стойността");
  assert(r.gaudits.some((e) => e.event === "grafik_view_egn" && e.store_name === "Кърджали"), "четенето на списъка — в одита");
  eq((await set(U.trz, "00000000-0000-4000-8000-999999999999", E1)).status, 404, "чужд / несъществуващ служител");
});

Deno.test("т.5 двата договора — едно ЕГН и за двата реда", async () => {
  const r = new MemRepo();
  const { a, b } = await paired(r);
  eq((await call(r, U.admin, { action: "egn_set", store: "Кърджали", staff_id: b, egn: E3 })).body.staff_ids.slice().sort(), [a, b].sort(), "и двата");
  eq([!!r.egns[a], !!r.egns[b]], [true, true], "записано за двата");
});

Deno.test("т.5 без ключ → 503 egn_key_missing, нищо не се пише; отчетът тръгва без ЕГН", async () => {
  const r = new MemRepo();
  const [a] = kStaff(r);
  await withoutKey(async () => {
    const x = await call(r, U.trz, { action: "egn_set", store: "Кърджали", staff_id: a, egn: E1 });
    eq([x.status, x.body.reason], [503, "egn_key_missing"], "запис");
    eq((await call(r, U.trz, { action: "egn_list", store: "Кърджали" })).status, 503, "списък");
    eq((await call(r, U.trz, { action: "egn_import", rows: [{ name: "Х", store: "Кърджали", egn: E1 }] })).status, 503, "импорт");
    const rp = await call(r, U.trz, { action: "report_people", month: "2026-11" });
    eq([rp.status, rp.body.egn], [200, null], "отчетът — без ЕГН");
  });
  eq(Object.keys(r.egns).length, 0, "нищо не е записано");
});

Deno.test("т.5 НИКЪДЕ другаде: снимката при „Подай“, load_month, staff_list, overview, changes_list — без ЕГН", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  await call(r, U.admin, { action: "egn_set", store: "Кърджали", staff_id: ids[0], egn: E1 });
  await call(r, U.admin, { action: "egn_set", store: "Кърджали", staff_id: ids[1], egn: E2 });
  await submittedK(r);
  eq(egnDigits(r.months).length, 0, "снимката");
  for (const [u, body] of [[U.admin, { action: "load_month", store: "Кърджали", month: "2026-11" }], [U.mgrK, { action: "staff_list", store: "Кърджали" }],
    [U.admin, { action: "overview", month: "2026-11" }], [U.trz, { action: "load_month", store: "Кърджали", month: "2026-11" }], [U.admin, { action: "changes_list", store: "Кърджали", month: "2026-11" }]] as [User, Record<string, unknown>][]) {
    const x = await call(r, u, body);
    eq([x.status, egnDigits(x.body).length], [200, 0], body.action + " — без ЕГН");
  }
  // Отчетът по хора (само admin и ТРЗ) — единственото място с чисто ЕГН.
  const rp = await call(r, U.trz, { action: "report_people", month: "2026-11" });
  eq([rp.body.egn[ids[0]], rp.body.egn[ids[1]]], [E1, E2], "отчетът — чистото ЕГН по staff_id");
  eq((rp.body.egn && Object.keys(rp.body.egn).length), 2, "само въведените");
  assert((r.gaudits.filter((e) => e.event === "grafik_report_people").pop()!.details as { egn: number }).egn === 2, "одит на свалянето — броят, без стойности");
  eq(egnDigits(r.gaudits).length, 0, "одитът — без стойности");
});

Deno.test("т.5 egn_import: три имена + обект; преглед не пише; запис — нов / смяна; не съвпадат — по номер; одит", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  const S = (id: string) => r.staff.filter((x) => x.id === id)[0];
  Object.assign(S(ids[0]), { full_name: "Петя Колева Маринова" });
  Object.assign(S(ids[1]), { full_name: "Стоян Илиев Ганев" });
  const sh = kStaff(r, "Шумен");
  Object.assign(r.staff.filter((x) => x.id === sh[0])[0], { full_name: "Мира Дончева Янкова", official_store: "Кърджали" });   // официално в Кърджали
  if (sh[1]) Object.assign(r.staff.filter((x) => x.id === sh[1])[0], { full_name: "Мира Дончева Янкова" });                  // съименник в Шумен
  await call(r, U.admin, { action: "egn_set", store: "Кърджали", staff_id: ids[1], egn: E2 });
  const rows = [
    { name: "  петя  колева маринова ", store: "кърджали", egn: E1 },      // 0 нов (интервали, малки букви)
    { name: "Стоян Илиев Ганев", store: "Кърджали", egn: E2 },             // 1 същото
    { name: "Мира Дончева Янкова", store: "Кърджали", egn: E3 },           // 2 нов — официално в Кърджали
    { name: "Непознат Човек Тестов", store: "Кърджали", egn: E4 },         // 3 няма такъв
    { name: "Петя Колева Маринова", store: "Кърджали", egn: "7501020019" }, // 4 невалидно
    { name: "Петя Колева Маринова", store: "Нямаше-го", egn: E1 },         // 5 няма обект
    { name: "Петя Колева Маринова", store: "Кърджали", egn: E4 },          // 6 повторен човек във файла
  ];
  const pv = await call(r, U.trz, { action: "egn_import", rows });
  eq(pv.status, 200, "преглед: " + JSON.stringify(pv.body).slice(0, 200));
  eq(pv.body.rows.map((x: { status: string }) => x.status), ["new", "same", "new", "no_match", "invalid_egn", "no_store", "duplicate"], "статусите по ред");
  eq([pv.body.applied, pv.body.written, Object.keys(r.egns).length], [false, 0, 1], "прегледът не пише");
  eq(egnDigits(pv.body).length, 0, "в отговора — само маски");
  eq(pv.body.rows[0].egn, "••••••0018", "маската на новото");
  // Смяна на ЕГН през импорта.
  const rows2 = rows.concat([]); rows2[1] = { name: "Стоян Илиев Ганев", store: "Кърджали", egn: E4 };
  const pv2 = await call(r, U.trz, { action: "egn_import", rows: rows2 });
  eq([pv2.body.rows[1].status, pv2.body.rows[1].old], ["change", "••••••1235"], "смяна — със старата маска");
  const ap = await call(r, U.trz, { action: "egn_import", rows: rows2, apply: true });
  eq([ap.status, ap.body.applied, ap.body.written], [200, true, 3], "записани 3 (2 нови + 1 смяна)");
  eq(Object.keys(r.egns).length, 3, "в базата — 3");
  const imp = r.gaudits.filter((e) => e.event === "grafik_egn_import");
  eq(imp.length, 1, "одит на импорта — веднъж (само при запис)");
  eq(r.gaudits.filter((e) => e.event === "grafik_egn_set" && (e.details as { via?: string }).via === "import").length, 3, "одит — всяка смяна");
  eq(egnDigits(r.gaudits).length, 0, "одитът — без стойности");
  for (const u of [U.mgrK, U.regSh]) eq((await call(r, u, { action: "egn_import", rows })).status, 403, "импорт — само admin и ТРЗ: " + u.email);
  eq((await call(r, U.trz, { action: "egn_import", rows: [] })).status, 400, "празен файл");
  // Двама с едни и същи три имена в обекта (не двойка) → „двама“, не се записва.
  Object.assign(S(ids[1]), { full_name: "Петя Колева Маринова" });
  eq((await call(r, U.trz, { action: "egn_import", rows: [rows[0]] })).body.rows[0].status, "ambiguous", "двама със същите имена");
});

// 15.12.2026 (сесия grafik-egn-chunk): на живо 553 души → един GET към grafik_staff_egn с ~20 KB URL → „Вътрешна грешка.“
// Тук egnGet минава през същия inChunks като repo.ts и пада като живия, ако една част е над IN_CHUNK.
// Самото разделяне в repo.ts (мутацията без него пада) — repo.chunk.test.ts.
const egnFor = (n: number) => {   // измислено ЕГН с вярна контролна цифра: 750102 + пореден номер
  const d = "750102" + String(n).padStart(3, "0"), w = [2, 4, 8, 5, 10, 9, 7, 3, 6];
  let c = 0; for (let i = 0; i < 9; i++) c += +d[i] * w[i]; c = c % 11; return d + (c === 10 ? 0 : c);
};
function bigRepo(n: number) {
  const r = new MemRepo(), parts: number[] = [];
  const mem = r.egnGet.bind(r);
  r.egnGet = (ids: string[]) => inChunks(ids, async (p) => {
    parts.push(p.length);
    if (p.length > IN_CHUNK) throw new TypeError("error sending request (" + p.length + " staff_id в един .in())");
    return await mem(p);
  });
  const stores = ["Кърджали", "Шумен", "Раднево"], people: { id: string; name: string; store: string }[] = [];
  for (let i = 0; i < n; i++) {
    const st = stores[i % 3], id = nid(), name = "Лице" + i + " Тестово Импортно";
    r.staff.push({ id, store_name: st, short_name: "Л" + i, full_name: name, sort_order: 0, left_on: null });
    people.push({ id, name, store: st });
  }
  return { r, parts, people };
}

Deno.test("15.12 egn_import с 600 души: преглед и запис — без грешка, egnGet на части по ≤100, всички 600", async () => {
  const { r, parts, people } = bigRepo(600);
  for (const x of people.slice(0, 250)) await call(r, U.admin, { action: "egn_set", store: x.store, staff_id: x.id, egn: egnFor(people.indexOf(x)) });
  const rows = people.map((x, i) => ({ name: x.name, store: x.store, egn: egnFor(i) }));
  parts.length = 0;
  const pv = await call(r, U.trz, { action: "egn_import", rows });
  eq(pv.status, 200, "преглед: " + JSON.stringify(pv.body).slice(0, 200));
  eq([pv.body.counts.same, pv.body.counts.new, pv.body.written], [250, 350, 0], "250 без промяна, 350 нови, нищо не е записано");
  eq(parts, [100, 100, 100, 100, 100, 100], "egnGet — 6 части по 100 (600 съвпаднали)");
  const ap = await call(r, U.trz, { action: "egn_import", rows, apply: true });
  eq([ap.status, ap.body.written, Object.keys(r.egns).length], [200, 350, 600], "записът — 350 нови, в базата 600");
  parts.length = 0;
  const pv2 = await call(r, U.trz, { action: "egn_import", rows });
  eq([pv2.body.counts.same, parts.length], [600, 6], "повторен преглед — всички 600 без промяна (пълни части)");
});

Deno.test("15.12 report_people с 600 души: без грешка, egnGet на части по ≤100, ЕГН за всички", async () => {
  const { r, parts, people } = bigRepo(600);
  for (const x of people) await call(r, U.admin, { action: "egn_set", store: x.store, staff_id: x.id, egn: egnFor(people.indexOf(x)) });
  parts.length = 0;
  for (const u of [U.admin, U.trz]) {
    const rp = await call(r, u, { action: "report_people", month: "2026-11" });
    eq(rp.status, 200, u.email + ": " + JSON.stringify(rp.body).slice(0, 200));
    assert(people.every((x, i) => rp.body.egn[x.id] === egnFor(i)), u.email + ": ЕГН на всички 600, по staff_id");
  }
  assert(parts.length >= 12 && parts.every((n) => n <= IN_CHUNK), "на части по ≤" + IN_CHUNK + " — " + JSON.stringify(parts));
});

Deno.test("snapshotOffNorm: празно, стара снимка без norm, норма 0", () => {
  eq(snapshotOffNorm(null), [], "няма снимка");
  eq(snapshotOffNorm({ rows: [{ full_name: "А", codes: ["", ""], diff: 0 }] }), ["А: няма нито един ден"], "стара снимка без norm");
  eq(snapshotOffNorm({ rows: [{ full_name: "Б", codes: [""], diff: 0, norm: 0 }] }), [], "норма 0 — нищо");
  eq(snapshotOffNorm({ rows: [{ short_name: "В", codes: ["Д1/З"], official: 168.5, target: 168, diff: 0.5 }] }), ["В: 168,5 ч. вместо 168 ч."], "над нормата, кратко име");
});

Deno.test("правило 3 (15.12.2026; прагът от 23.12.2026 — 3 ч.): под нормата до прага минава, над — никога, под прага — спира", () => {
  eq([0, -0.5, -1, -2, -3].map(normOkDiff), [true, true, true, true, true], "точно, −0,5 … −3 — наред");
  eq([-3.5, 0.5, 1, -4, null, undefined, "0"].map(normOkDiff), [false, false, false, false, false, false, false], "−3,5 / над нормата / не число — не");
  const row = (n: string, off: number) => ({ full_name: n, codes: ["Д1/З"], official: off, target: 160, diff: off - 160, norm: 160 });
  eq(snapshotOffNorm({ rows: [row("А", 159.5), row("Б", 157), row("В", 156.5), row("Г", 160.5)] }),
    ["В: 156,5 ч. вместо 160 ч.", "Г: 160,5 ч. вместо 160 ч."], "снимката — само извън толеранса");
});

// ── „Промени“ (П1, 05.11.2026; решения а–з) ─────────────────────────────────
// Ноември 2026: 1.11 и 8.11 — неделя; 30 дни. Подаденият месец: ids[0] П на 2 и 3, ids[1] О на 2, НО на 4.
async function submittedK(r: MemRepo) {
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [
    { staff_id: ids[0], letters: L30(["", "П", "П"]) }, { staff_id: ids[1], letters: L30(["", "О", "", "НО"]) },
  ] });
  eq((await sub(r, snap(ids))).status, 200, "подаден");
  const sn = r.months[0].snapshot as { rows: { codes: string[] }[] };
  sn.rows[0].codes[1] = "Д1/З"; sn.rows[0].codes[2] = "Д1/З"; sn.rows[1].codes[1] = "О"; sn.rows[1].codes[3] = "Н";
  return ids;
}
const chg = (r: MemRepo, who: User, f: Record<string, unknown>) => call(r, who, { action: "changes_save", store: "Кърджали", month: "2026-11", ...f });

Deno.test("changes: само за подаден месец", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["", "П"]) }] });
  eq((await call(r, U.mgrK, { action: "changes_list", store: "Кърджали", month: "2026-11" })).body.reason, "not_submitted", "чернова — списък не");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 2, actual: "Б", reason: "x" })).body.reason, "not_submitted", "чернова — запис не");
  eq((await call(r, U.mgrK, { action: "changes_list", store: "Кърджали", month: "2026-12" })).body.reason, "not_submitted", "месец без график");
});

Deno.test("changes_save: „по график“ от сървъра, въведено от, одит; дубликат → редакция", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const a = await chg(r, U.mgrK, { staff_id: ids[0], day: 3, actual: "Б", reason: "  болничен лист № 123 ", planned_letter: "ЛЪЖА" });
  eq([a.status, a.body.row.planned_letter, a.body.row.planned_code, a.body.row.reason, a.body.row.created_by, a.body.row.trz_done],
    [200, "П", "Д1/З", "болничен лист № 123", "tencho.tenev13@gmail.com", false], "по график П / Д1/З — от базата, не от браузъра");
  eq(r.audits.slice(-1)[0].event, "grafik_change_create", "одит");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 3, actual: "О", reason: "x" })).body.reason, "duplicate", "втори ред за човек и ден — отказ");
  const e = await chg(r, U.mgrK, { id: a.body.row.id, staff_id: ids[0], day: 3, actual: "О", reason: "отпуск по молба № 7" });
  eq([e.status, e.body.row.actual, e.body.row.updated_by, r.changes.length], [200, "О", "tencho.tenev13@gmail.com", 1], "редакцията е на същия ред");
  eq(r.audits.slice(-1)[0].event, "grafik_change_update", "одит на редакцията");
  const l = await call(r, U.mgrK, { action: "changes_list", store: "Кърджали", month: "2026-11" });
  eq(l.body.rows.map((x: ChangeRow) => x.day + ":" + x.actual), ["3:О"], "списъкът");
});

Deno.test("changes_save: проверките — реално, основание, ден, неделя, без отклонение", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const bad = async (f: Record<string, unknown>) => (await chg(r, U.mgrK, f)).body.reason;
  eq(await bad({ staff_id: ids[0], day: 5, actual: "X", reason: "x" }), "bad_request", "„реално“ извън списъка");
  eq(await bad({ staff_id: ids[0], day: 5, actual: "Б", reason: "   " }), "bad_request", "празно основание");
  eq(await bad({ staff_id: ids[0], day: 31, actual: "Б", reason: "x" }), "bad_request", "31-ви в ноември");
  eq(await bad({ staff_id: ids[0], day: 0, actual: "Б", reason: "x" }), "bad_request", "ден 0");
  eq(await bad({ staff_id: ids[0], day: 8, actual: "ЛД", reason: "x" }), "sunday_ld", "решение в: ЛД в неделя");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 8, actual: "ЗД", reason: "дошъл в неделя" })).status, 200, "ЗД в неделя — може");
  eq(await bad({ staff_id: ids[0], day: 2, actual: "П", reason: "x" }), "no_change", "по график П → реално П");
  eq(await bad({ staff_id: ids[0], day: 10, actual: "почивка", reason: "x" }), "no_change", "празен ден → почивка");
  eq(await bad({ staff_id: ids[1], day: 4, actual: "Н", reason: "x" }), "no_change", "НО в графика = Н");
  eq(await bad({ staff_id: ids[1], day: 2, actual: "О", reason: "x" }), "no_change", "О → О");
  const o = await chg(r, U.mgrK, { staff_id: ids[1], day: 2, actual: "П", reason: "извикана от отпуск" });
  eq([o.status, o.body.row.planned_letter, o.body.row.planned_code], [200, "О", "О"], "ден О по график → П (решение: замества деня)");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 20, actual: "Майч", reason: "майчинство" })).status, 200, "Майч — може");
});

Deno.test("changes_save: само хората от подадения график и само в дните им на работа", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const nw = nid();
  r.staff.push({ id: nw, store_name: "Кърджали", short_name: "НОВ", full_name: "Нов След Подаването", sort_order: 0, left_on: null });
  eq((await chg(r, U.mgrK, { staff_id: nw, day: 5, actual: "П", reason: "x" })).body.reason, "not_in_schedule", "решение ж: нов човек — не");
  r.staff.filter((s) => s.id === ids[1])[0].left_on = "2026-11-10";
  eq((await chg(r, U.mgrK, { staff_id: ids[1], day: 12, actual: "П", reason: "x" })).body.reason, "not_employed", "след напускане — не");
  eq((await chg(r, U.mgrK, { staff_id: ids[1], day: 10, actual: "Б", reason: "x" })).status, 200, "денят на напускане — може");
  eq((await chg(r, U.mgrK, { staff_id: "не-uuid", day: 5, actual: "П", reason: "x" })).body.reason, "bad_request", "лош id");
});

Deno.test("changes: права — склад и ТРЗ не пишат; чужд обект не; ТРЗ чете", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  eq((await chg(r, U.sklK, { staff_id: ids[0], day: 5, actual: "Б", reason: "x" })).status, 403, "склад — не");
  eq((await chg(r, U.trz, { staff_id: ids[0], day: 5, actual: "Б", reason: "x" })).status, 403, "ТРЗ — не пише");
  eq((await chg(r, U.regSh, { staff_id: ids[0], day: 5, actual: "Б", reason: "x" })).status, 403, "регионален на друг обект — не");
  eq((await chg(r, U.admin, { staff_id: ids[0], day: 5, actual: "Б", reason: "x" })).status, 200, "admin — да");
  const t = await call(r, U.trz, { action: "changes_list", store: "Кърджали", month: "2026-11" });
  eq([t.status, t.body.rows.length], [200, 1], "ТРЗ чете");
});

Deno.test("changes_trz: само ТРЗ и admin; отразената се пипа само от admin (решение б)", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const a = await chg(r, U.mgrK, { staff_id: ids[0], day: 3, actual: "Б", reason: "болничен" });
  const id = a.body.row.id;
  const trz = (who: User, done: unknown) => call(r, who, { action: "changes_trz", store: "Кърджали", month: "2026-11", id, done });
  eq((await trz(U.mgrK, true)).status, 403, "магазинът не отмята");
  eq((await trz(U.trz, "да")).body.reason, "bad_request", "done е boolean");
  const t = await trz(U.trz, true);
  eq([t.status, t.body.row.trz_done, t.body.row.trz_done_by, typeof t.body.row.trz_done_at], [200, true, "trz@temax.bg", "string"], "ТРЗ отмята (кой, кога)");
  eq(t.body.row.actual, "Б", "…без да пипа другите полета");
  eq((await chg(r, U.mgrK, { id, staff_id: ids[0], day: 3, actual: "О", reason: "x" })).body.reason, "trz_done", "магазинът не редактира отразената");
  eq((await call(r, U.mgrK, { action: "changes_delete", store: "Кърджали", month: "2026-11", id })).body.reason, "trz_done", "…и не я трие");
  eq((await chg(r, U.admin, { id, staff_id: ids[0], day: 3, actual: "О", reason: "поправка" })).status, 200, "admin — може");
  const u = await trz(U.trz, false);
  eq([u.body.row.trz_done, u.body.row.trz_done_by, u.body.row.trz_done_at], [false, null, null], "ТРЗ размаркира");
  eq(r.audits.filter((x) => /grafik_change_trz/.test(x.event)).map((x) => x.event), ["grafik_change_trz", "grafik_change_trz_undo"], "одит");
  const d = await call(r, U.mgrK, { action: "changes_delete", store: "Кърджали", month: "2026-11", id });
  eq([d.status, r.changes.length], [200, 0], "неотразена — магазинът трие");
  eq((await call(r, U.mgrK, { action: "changes_delete", store: "Кърджали", month: "2026-11", id })).status, 404, "втори път — 404");
});

Deno.test("changes и „Върни“ / ново подаване (решение а): остават; махат се само невалидните", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  await chg(r, U.mgrK, { staff_id: ids[0], day: 3, actual: "Б", reason: "болничен" });
  await chg(r, U.mgrK, { staff_id: ids[1], day: 20, actual: "П", reason: "дошла на почивен ден" });
  const ro = await call(r, U.admin, { action: "reopen", store: "Кърджали", month: "2026-11" });
  eq([ro.body.status, ro.body.changes], ["draft", 2], "„Върни“ казва колко промени има");
  eq(r.changes.length, 2, "…и те остават");
  r.staff.filter((s) => s.id === ids[1])[0].left_on = "2026-11-15";     // напуска преди 20-и
  const s2 = await sub(r, snap(ids));
  eq([s2.status, s2.body.changes_removed], [200, 1], "ново подаване — махната е промяната след напускането");
  eq(r.changes.map((c) => c.staff_id + ":" + c.day), [ids[0] + ":3"], "останалата");
  assert(JSON.stringify(r.audits.slice(-1)[0]).indexOf("grafik_submit") >= 0, "одит на подаването");
});

Deno.test("changes_save: работната буква трябва да има код за договора (П3)", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  r.staff.filter((s) => s.id === ids[1])[0].hours_per_day = 4;
  const x = await chg(r, U.mgrK, { staff_id: ids[1], day: 5, actual: "П", reason: "дошла" });
  eq([x.status, x.body.reason], [400, "letter_contract"], "П за 4 ч. — няма ред в буквите → отказ");
  assert(/Буквата „П“ няма код за договор 4 ч\./.test(String(x.body.message)), "съобщението");
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, letter: "П", day_kind: "З1", code: "Д5/1", hours_per_day: 4, valid_from: null, valid_to: null });
  eq((await chg(r, U.mgrK, { staff_id: ids[1], day: 5, actual: "П", reason: "дошла" })).status, 200, "с ред за 4 ч. — може");
  eq((await chg(r, U.mgrK, { staff_id: ids[1], day: 6, actual: "Б", reason: "болничен" })).status, 200, "неявяване — без проверка на буквите");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 5, actual: "ЛД", reason: "x" })).status, 200, "8 ч. — общите букви");
  // Часовете — от СНИМКАТА: договорът е сменен след подаването, присъствената превежда по снимката.
  (r.months[0].snapshot as { rows: Record<string, unknown>[] }).rows[0].hours_per_day = 8;
  r.staff.filter((s) => s.id === ids[0])[0].hours_per_day = 4;
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 9, actual: "ЗД", reason: "x" })).status, 200, "снимката е 8 ч. — общите букви, не днешните 4 ч.");
  /* 16.12.2026 (grafik-raboten-svoboden): работна буква без ред за договора / вида ден → обикновената смяна по
     договора (ordinaryCode) — приема се. Заменя „4 ч., П в неделя без ред П|Н → отказ“. Отказът остава само за
     договор без букви. 8.11.2026 е неделя. */
  (r.months[0].snapshot as { rows: Record<string, unknown>[] }).rows[1].hours_per_day = 4;
  eq((await chg(r, U.mgrK, { staff_id: ids[1], day: 8, actual: "П", reason: "извикана" })).status, 200, "4 ч., П в неделя без ред П|Н → обикновената (Д5/1) — може");
  eq((await chg(r, U.mgrK, { staff_id: ids[1], day: 10, actual: "ЛД", reason: "x" })).status, 200, "4 ч., ЛД (няма ред за 4 ч.) → може");
  (r.months[0].snapshot as { rows: Record<string, unknown>[] }).rows[1].hours_per_day = 6;
  const n = await chg(r, U.mgrK, { staff_id: ids[1], day: 11, actual: "П", reason: "x" });
  eq([n.status, n.body.reason], [400, "letter_contract"], "договор 6 ч. без букви → отказ");
  assert(/Буквата „П“ няма код за договор 6 ч./.test(String(n.body.message)), "съобщението: " + n.body.message);
});

Deno.test("overview: за подадените — брой промени и неотразени (П3)", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const a = await chg(r, U.mgrK, { staff_id: ids[0], day: 5, actual: "Б", reason: "x" });
  await chg(r, U.mgrK, { staff_id: ids[0], day: 6, actual: "Б", reason: "x" });
  await call(r, U.trz, { action: "changes_trz", store: "Кърджали", month: "2026-11", id: a.body.row.id, done: true });
  const o = (await call(r, U.admin, { action: "overview", month: "2026-11" })).body.stores;
  const k = o.filter((s: { store: string }) => s.store === "Кърджали")[0], sh = o.filter((s: { store: string }) => s.store === "Шумен")[0];
  eq([k.changes, k.changes_open], [2, 1], "Кърджали: 2 промени, 1 неотразена");
  eq([sh.changes, sh.changes_open], [null, null], "неподаден — без брой");
  const t = (await call(r, U.trz, { action: "overview", month: "2026-11" })).body.stores[0];
  eq([t.store, t.changes, t.changes_open], ["Кърджали", 2, 1], "ТРЗ вижда същото");
});

Deno.test("sameAsPlanned / staleChanges", () => {
  eq([sameAsPlanned("П", "П"), sameAsPlanned("Н", "НО"), sameAsPlanned("почивка", ""), sameAsPlanned("Б", "П"), sameAsPlanned("П", "")], [true, true, true, false, false], "сравнение");
  const st = [{ id: "a", store_name: "K", hired_on: "2026-11-05", left_on: null }, { id: "b", store_name: "K", left_on: "2026-11-20" }] as Staff[];
  const ch = (staff_id: string, day: number) => ({ id: staff_id + day, month_id: "m", staff_id, day, planned_letter: "", planned_code: "", actual: "П", reason: "x", trz_done: false });
  eq(staleChanges([ch("a", 4), ch("a", 5), ch("b", 20), ch("b", 21), ch("c", 1)], st, "2026-11-01").map((c) => c.id), ["a4", "b21", "c1"], "преди назначаване, след напускане, извън графика");
});

// ── Списъците beta / ТРЗ (grafik_access, етап 1е-3) ──────────────────────────
Deno.test("access_*: само admin; добавяне, дубликат, невалиден имейл, махане, одит", async () => {
  const r = new MemRepo();
  for (const u of [U.mgrK, U.trz, U.regSh]) eq((await call(r, u, { action: "access_list" })).status, 403, "не-admin — " + u.email);
  const l = await call(r, U.admin, { action: "access_list" });
  eq(l.body.rows.map((x: AccessRow) => x.list + ":" + x.email).sort().slice(0, 2), ["beta:off@temax.bg", "beta:sklad.k@temax.bg"], "списъкът");
  const add = await call(r, U.admin, { action: "access_add", role: "edit", email: "  Drug@Temax.bg ", note: " Регионален Юг " });
  eq([add.status, add.body.row.list, add.body.row.email, add.body.row.note, add.body.row.created_by], [200, "edit", "drug@temax.bg", "Регионален Юг", "ten.tenev@temax.bg"], "добавен (малки букви, без интервали)");
  eq((await call(r, U.outside, { action: "me" })).body.kind, "manager", "…и веднага има достъп (edit → по портала)");
  eq((await call(r, U.admin, { action: "access_add", role: "edit", email: "drug@temax.bg" })).body.reason, "duplicate", "втори път — 409");
  eq((await call(r, U.admin, { action: "access_add", role: "trz", email: "drug@temax.bg" })).body.reason, "duplicate", "една роля на имейл — втора не се добавя, а се сменя");
  const dr = r.access.filter((x) => x.email === "drug@temax.bg")[0];
  const set = await call(r, U.admin, { action: "access_set", id: dr.id, role: "trz" });
  eq([set.status, set.body.row.list], [200, "trz"], "смяна на ролята");
  eq((await call(r, U.outside, { action: "me" })).body.kind, "trz", "…и става ТРЗ");
  for (const bad of ["", "без-маймунка", "a@b", "a b@c.bg", "a,b@c.bg"]) eq((await call(r, U.admin, { action: "access_add", role: "view", email: bad })).body.reason, "bad_email", "лош имейл: " + bad);
  eq((await call(r, U.admin, { action: "access_add", role: "admin", email: "x@temax.bg" })).body.reason, "bad_request", "непозната роля");
  eq((await call(r, U.admin, { action: "access_add", list: "beta", email: "old.card@temax.bg" })).body.row.list, "edit", "старата карта (list: beta) → edit");
  eq((await call(r, U.admin, { action: "access_add", role: "trz", email: "Ten.Tenev@temax.bg" })).body.reason, "self", "собственият имейл — не");
  const own = r.access.filter((x) => x.email === "ten.tenev@temax.bg")[0];
  eq((await call(r, U.admin, { action: "access_remove", id: own.id })).body.reason, "self", "собственият — не се маха");
  eq((await call(r, U.admin, { action: "access_set", id: own.id, role: "view" })).body.reason, "self", "собственият — не се сменя");
  eq((await call(r, U.admin, { action: "access_set", id: dr.id, role: "boss" })).body.reason, "bad_request", "access_set: непозната роля");
  eq((await call(r, U.admin, { action: "access_set", id: dr.id })).body.reason, "bad_request", "access_set: нищо за смяна");
  eq((await call(r, U.admin, { action: "access_set", id: dr.id, can_reset_pin: "да" })).body.reason, "bad_request", "can_reset_pin — само boolean");
  eq((await call(r, U.mgrK, { action: "access_set", id: dr.id, role: "view" })).status, 403, "access_set — само admin");
  eq((await call(r, U.admin, { action: "access_remove", id: dr.id })).body.deleted, 1, "махнат");
  eq((await call(r, U.outside, { action: "me" })).body.reason, "not_beta", "…и вече няма достъп");
  eq((await call(r, U.admin, { action: "access_remove", id: dr.id })).status, 404, "втори път — 404");
  eq((await call(r, U.admin, { action: "access_set", id: dr.id, role: "view" })).status, 404, "access_set на махнат — 404");
  eq((await call(r, U.admin, { action: "access_remove", id: "не-uuid" })).body.reason, "bad_request", "лош id");
  eq(r.audits.filter((a) => a.event.indexOf("grafik_access") === 0).map((a) => a.event), ["grafik_access_add", "grafik_access_set", "grafik_access_add", "grafik_access_remove"], "одит — само успешните промени");
});

// ── Роли view / trz / edit (27.11.2026) ─────────────────────────────────────
Deno.test("roleOf: trz > view > edit; beta = edit; главни букви", () => {
  const row = (list: string, email: string) => ({ id: nid(), list, email, note: null }) as AccessRow;
  eq(roleOf([row("beta", "a@x.bg")], "A@x.bg "), "edit", "beta → edit");
  eq(roleOf([row("edit", "a@x.bg"), row("view", "a@x.bg")], "a@x.bg"), "view", "view бие edit");
  eq(roleOf([row("view", "a@x.bg"), row("trz", "a@x.bg")], "a@x.bg"), "trz", "trz бие view");
  eq(roleOf([row("view", "b@x.bg")], "a@x.bg"), null, "друг имейл");
  eq(roleOf([], ""), null, "празно");
});

Deno.test("view: всички обекти и черновите, персонала; нищо не пише; admin с view не администрира", async () => {
  const r = new MemRepo();
  // Теодор: admin в портала, „преглед“ в графика.
  r.access = r.access.filter((x) => x.email !== "ten.tenev@temax.bg").concat([{ id: nid(), list: "view", email: "ten.tenev@temax.bg", note: null }]);
  const own = { ...U.admin };
  const me = (await call(r, own, { action: "me" })).body;
  eq([me.kind, me.stores.length, me.can_admin, me.can_reopen, me.can_approve, me.stores.some((s: { can_edit: boolean }) => s.can_edit)], ["view", 4, false, false, false, false], "me: всички 4 обекта, нищо за писане");
  await filled(r, "Кърджали", U.mgrK);                       // чернова с редове от ръководителя
  const lm = (await call(r, own, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([lm.status, lm.can_edit, lm.can_reopen, lm.can_approve, lm.can_return, lm.rows.length > 0, lm.staff.length], ["draft", false, false, false, false, true, 2], "вижда черновата с редовете");
  eq((await call(r, own, { action: "load_month", store: "Раднево", month: "2026-11" })).status, 200, "чужд обект — чете");
  eq((await call(r, own, { action: "staff_list", store: "Шумен" })).status, 200, "„👥 Персонал“ — чете");
  eq((await call(r, own, { action: "overview", month: "2026-11" })).status, 200, "обзор");
  const sid = kStaff(r)[0], sec = r.sectors[0].id;
  const writes: [string, Record<string, unknown>][] = [
    ["save_rows", { store: "Кърджали", month: "2026-11", rows: [{ staff_id: sid, letters: L30(["П"]) }] }],
    ["submit", { store: "Кърджали", month: "2026-11", snapshot: { rows: [] } }],
    ["reopen", { store: "Кърджали", month: "2026-11" }],
    ["return", { store: "Кърджали", month: "2026-11", comment: "x" }],
    ["approve", { store: "Кърджали", month: "2026-11" }],
    ["staff_save", { store: "Кърджали", fields: { short_name: "НОВ", full_name: "Нов Човек" } }],
    ["staff_save", { store: "Кърджали", id: sid, fields: { short_name: "ПРОМЕНЕН" } }],
    ["staff_move", { id: sid, to_store: "Шумен", date: "2026-12-01" }],
    ["changes_save", { store: "Кърджали", month: "2026-11", staff_id: sid, day: 3, actual: "Б", reason: "x" }],
    ["changes_delete", { store: "Кърджали", month: "2026-11", id: sid }],
    ["changes_trz", { store: "Кърджали", month: "2026-11", id: sid, done: true }],
    ["sector_save", { store: "Кърджали", name: "Нов сектор" }],
    ["sector_update", { store: "Кърджали", id: sec, track_coverage: false }],
    ["common_sector_save", { name: "Нов общ" }],
    ["position_save", { name: "Нова длъжност" }],
    ["admin_get", {}], ["admin_save", { table: "companies", fields: { name: "X" } }], ["admin_delete", { table: "grafik_extra_days", id: sid }],
    ["access_list", {}], ["access_add", { role: "edit", email: "x@temax.bg" }], ["access_set", { id: r.access[0].id, role: "edit" }], ["access_remove", { id: r.access[0].id }],
  ];
  const before = JSON.stringify([r.rows, r.staff, r.months, r.changes, r.sectors, r.admin, r.access]);
  for (const [action, body] of writes) {
    const x = await call(r, own, { action, ...body });
    assert(x.status === 403 || x.status === 409, action + ": view получи " + x.status + " " + JSON.stringify(x.body));
  }
  eq(JSON.stringify([r.rows, r.staff, r.months, r.changes, r.sectors, r.admin, r.access]), before, "базата — непокътната");
  eq(r.audits.filter((a) => a.event.indexOf("grafik_") === 0 && a.event !== "grafik_view").length, 0, "одит на промени — нула");
});

Deno.test("view: подаден месец — вижда, но не одобрява, не връща, не отмята", async () => {
  const r = new MemRepo();
  r.access.push({ id: nid(), list: "view", email: "t.tenev@temax.bg", note: null });
  const teo: User = { id: nid(), email: "t.tenev@temax.bg", display_name: "Теодор Тенев", store_name: "Централен офис", role: "admin", is_regional: false, assigned_stores: null, active: true };
  r.users.push(teo);
  await submittedK(r);
  const lm = (await call(r, teo, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([lm.status, lm.can_approve, lm.can_return, lm.can_reopen], ["submitted", false, false, false], "подаден — само чете");
  eq((await call(r, teo, { action: "changes_list", store: "Кърджали", month: "2026-11" })).status, 200, "промените — чете");
  const ov = (await call(r, teo, { action: "overview", month: "2026-11" })).body;
  eq(ov.stores.filter((s: { can_approve: boolean; can_return: boolean; can_edit: boolean }) => s.can_approve || s.can_return || s.can_edit).length, 0, "обзор — без бутони");
  // На подаден месец отказът е заради правата (403), не заради статуса.
  eq((await call(r, teo, { action: "approve", store: "Кърджали", month: "2026-11" })).status, 403, "approve на подаден — 403");
  eq((await call(r, teo, { action: "return", store: "Кърджали", month: "2026-11", comment: "поправи" })).status, 403, "return на подаден — 403");
  eq((await call(r, teo, { action: "reopen", store: "Кърджали", month: "2026-11" })).status, 403, "reopen на подаден — 403");
  const ch = (await call(r, U.mgrK, { action: "changes_save", store: "Кърджали", month: "2026-11", staff_id: kStaff(r)[0], day: 2, actual: "Б", reason: "болничен" })).body.row;
  eq((await call(r, teo, { action: "changes_trz", store: "Кърджали", month: "2026-11", id: ch.id, done: true })).status, 403, "„Отразено в ТРЗ“ — 403");
  eq((await call(r, teo, { action: "changes_delete", store: "Кърджали", month: "2026-11", id: ch.id })).status, 403, "трие промяна — 403");
  eq([r.months[0].status, r.changes.length, r.changes[0].trz_done], ["submitted", 1, false], "нищо не е сменено");
});

Deno.test("ТРЗ списъкът е достатъчен сам — без beta (04.11.2026)", async () => {
  const r = new MemRepo();
  r.access = r.access.filter((x) => x.email !== "trz@temax.bg" || x.list === "trz");      // trz@temax.bg — само в ТРЗ
  eq(r.access.filter((x) => x.email === "trz@temax.bg").map((x) => x.list), ["trz"], "наистина само в ТРЗ");
  const t = await call(r, U.trz, { action: "me" });
  eq([t.status, t.body.kind, t.body.can_admin], [200, "trz", false], "влиза като ТРЗ");
  r.access = r.access.filter((x) => x.email !== "trz@temax.bg");
  eq((await call(r, U.trz, { action: "me" })).body.reason, "not_beta", "в нито един списък → 403");
});

Deno.test("admin_get: носи и ВТР-ите и обектите (за картата)", async () => {
  const r = new MemRepo();
  const g = (await call(r, U.admin, { action: "admin_get" })).body;
  eq([g.vtrs, g.stores], [[{ id: VTR, name: "ВТР ТЦД 3 / ТЦД 4 / Юг (01.11.2026)" }], ["Кърджали", "Шумен", "Раднево", "Добрич"]], "vtrs и stores");
  eq((await call(r, U.regSh, { action: "admin_get" })).status, 403, "регионален — не");
});

// ── Персонал ─────────────────────────────────────────────────────────────
Deno.test("staff_save: дублирано „Име в графика“ в същия обект → 409 (05.11.2026)", async () => {
  const r = new MemRepo();
  const save = (fields: Record<string, unknown>, id?: string, store = "Кърджали") => call(r, U.admin, { action: "staff_save", store, fields, ...(id ? { id } : {}) });
  const a = await save({ short_name: "МАРИЯ", full_name: "Мария Първа" });
  eq(a.status, 200, "първата МАРИЯ");
  const d = await save({ short_name: "  мария ", full_name: "Мария Втора" });
  eq([d.status, d.body.reason], [409, "duplicate"], "същото име (малки букви, интервали) — отказ");
  assert(/„мария“ вече е в графика на обекта/.test(String(d.body.message)), "съобщението казва кое име");
  eq((await save({ short_name: "МАРИЯ", full_name: "Мария Шумен" }, undefined, "Шумен")).status, 200, "в друг обект — може");
  const b = await save({ short_name: "МАРИЯ 2", full_name: "Мария Втора" });
  eq((await save({ short_name: "Мария" }, b.body.staff.id)).body.reason, "duplicate", "преименуване към заето име — отказ");
  eq((await save({ short_name: "МАРИЯ", note: "бележка" }, a.body.staff.id)).status, 200, "записът на самия човек със същото име — може");
  eq((await save({ note: "без име в полетата" }, b.body.staff.id)).status, 200, "редакция без short_name — без проверка");
  r.staff.filter((x) => x.id === a.body.staff.id)[0].left_on = "2026-09-30";
  const lf = await save({ short_name: "МАРИЯ", full_name: "Мария Нова" });
  eq(lf.body.reason, "duplicate", "напусналият също заема името");
  assert(/напуснал на 2026-09-30/.test(String(lf.body.message)), "…и съобщението казва, че е напуснал");
});

Deno.test("staff_save / staff_move: права и бял списък", async () => {
  const r = new MemRepo();
  const n = await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", fields: { short_name: "НОВ", full_name: "Нов Човек", hours_per_day: 4 } });
  eq([n.status, n.body.staff.store_name, n.body.staff.created_by], [200, "Кърджали", "tencho.tenev13@gmail.com"], "нов");
  eq((await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", fields: { short_name: "Х" } })).status, 400, "без три имена");
  eq((await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", fields: { short_name: "Х", full_name: "Х", store_name: "Шумен" } })).status, 400, "store_name не е в белия списък");
  eq((await call(r, U.sklK, { action: "staff_save", store: "Кърджали", fields: { short_name: "Х", full_name: "Х" } })).body.reason, "readonly", "склад");
  const sh = kStaff(r, "Шумен")[0];
  eq((await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id: sh, fields: { note: "x" } })).status, 404, "чужд служител през своя обект");
  eq((await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id: n.body.staff.id, fields: { left_on: "2026-11-15" } })).body.staff.left_on, "2026-11-15", "напуснал");
  eq((await call(r, U.mgrK, { action: "staff_move", id: n.body.staff.id, to_store: "Шумен", date: "2026-12-01" })).status, 403, "преместване — не за manager");
  const shId = kStaff(r, "Шумен")[0];
  eq((await call(r, U.regSh, { action: "staff_move", id: shId, to_store: "Добрич", date: "2026-12-01" })).body.reason, "forbidden", "регионален с права и в двата обекта — пак не");
  const mv = await call(r, U.admin, { action: "staff_move", id: n.body.staff.id, to_store: "Шумен", date: "2026-12-01" });
  eq([mv.body.staff.store_name, mv.body.staff.hired_on, mv.body.staff.hours_per_day], ["Шумен", "2026-12-01", 4], "нов ред в Шумен");
  eq(r.staff.filter((s) => s.id === n.body.staff.id)[0].left_on, "2026-11-30", "старият — напуснал предния ден");
});

// ── Админ ────────────────────────────────────────────────────────────────
Deno.test("admin_*: само admin, бели списъци, stores.company_id", async () => {
  const r = new MemRepo();
  eq((await call(r, U.mgrK, { action: "admin_get" })).status, 403, "manager");
  eq((await call(r, U.regSh, { action: "admin_save", table: "companies", id: CY, fields: { addr: "x" } })).status, 403, "регионален");
  const up = await call(r, U.admin, { action: "admin_save", table: "companies", id: CY, fields: { addr: "гр. Раднево" } });
  eq(up.body.row.addr, "гр. Раднево", "адрес на Темакс Юг");
  eq((await call(r, U.admin, { action: "admin_save", table: "companies", id: CY, fields: { id: "x" } })).status, 400, "id не е поле");
  eq((await call(r, U.admin, { action: "admin_save", table: "users", fields: { role: "admin" } })).status, 400, "users не е в списъка");
  eq((await call(r, U.admin, { action: "admin_save", table: "grafik_letter_map", fields: { code: "x" } })).status, 400, "нова буква — не оттук");
  const lm = r.admin.grafik_letter_map.filter((x) => x.letter === "М")[0];
  eq((await call(r, U.admin, { action: "admin_save", table: "grafik_letter_map", id: lm.id, fields: { code: "Д1/З" } })).body.row.code, "Д1/З", "смяна на кода на М");
  eq((await call(r, U.admin, { action: "admin_save", table: "grafik_letter_map", id: lm.id, fields: { letter: "Z" } })).status, 400, "буквата не се сменя");
  const sc = await call(r, U.admin, { action: "admin_save", table: "grafik_store_company", fields: { store_name: "Добрич", company_id: C3, blank_name: "\"Темакс\" - Добрич" } });
  eq([sc.status, r.storeRef["Добрич"]], [200, C3], "обект → дружество обновява stores.company_id");
  const ed = await call(r, U.admin, { action: "admin_save", table: "grafik_extra_days", fields: { day: "2026-12-31", note: "x" } });
  eq(ed.body.row.created_by, "ten.tenev@temax.bg", "неработен ден");
  eq((await call(r, U.admin, { action: "admin_delete", table: "companies", id: C3 })).status, 400, "дружество не се трие");
  eq((await call(r, U.admin, { action: "admin_delete", table: "grafik_extra_days", id: ed.body.row.id })).body.deleted, 1, "неработен ден се трие");
});

Deno.test("сезон: пълното име от labels, кодът остава вътрешен", async () => {
  const r = new MemRepo();
  const raw = await r.setupRaw("Кърджали");
  const lab = (a: string, b: string) => resolveSetup(raw, a, b);
  eq([lab("2026-11-01", "2026-11-30").season, lab("2026-11-01", "2026-11-30").season_label], ["З1", "Зима 1 (до 19:30)"], "ноември 2026");
  eq(lab("2027-01-01", "2027-01-31").season_label, "Зима 2 (до 19:00)", "януари 2027");
  eq(lab("2027-06-01", "2027-06-30").season_label, "Лято (до 20:00)", "юни 2027");
  eq(lab("2026-10-01", "2026-10-31").season_label, "Лято (до 20:00)", "октомври 2026 (стар ВТР)");
  eq(lab("2026-02-01", "2026-02-28").season_label, "Зима (до 19:00)", "февруари 2026 (стар ВТР — една зима)");
  const noLab = { ...raw, seasons: raw.seasons.map((x) => ({ ...x, labels: null })) };
  eq(resolveSetup(noLab, "2026-11-01", "2026-11-30").season_label, "З1", "без labels → кодът (не празно)");
});

Deno.test("сектори: setup носи само активните на магазина, подредени", async () => {
  const r = new MemRepo();
  const st = resolveSetup(await r.setupRaw("Кърджали"), "2026-11-01", "2026-11-30");
  eq(st.sectors.map((x) => x.name), ["Каса", "Склад"], "без неактивния и без Шумен");
});

Deno.test("sector_save: admin и регионалният — да; manager, склад, ТРЗ — не; дубликат → 409", async () => {
  const r = new MemRepo();
  const add = async (u: User, store: string, name: unknown) => (await call(r, u, { action: "sector_save", store, name })).body;
  const a = await add(U.admin, "Кърджали", "  Градина   и   двор ");
  eq([a.ok, a.sector.name, a.sector.store_name], [true, "Градина и двор", "Кърджали"], "admin; интервалите се свиват");
  eq((await add(U.regSh, "Шумен", "Бои")).ok, true, "регионален — свой");
  eq((await add(U.regSh, "Кърджали", "Бои")).reason, "readonly", "регионален — чужд");
  eq((await add(U.mgrK, "Кърджали", "Бои")).reason, "forbidden", "manager");
  eq((await add(U.sklK, "Кърджали", "Бои")).reason, "readonly", "склад");
  eq((await add(U.trz, "Кърджали", "Бои")).reason, "readonly", "ТРЗ");
  const d = await call(r, U.admin, { action: "sector_save", store: "Кърджали", name: "каса" });
  eq([d.status, d.body.reason], [409, "duplicate"], "„каса“ при съществуваща „Каса“");
  eq((await add(U.admin, "Кърджали", "   ")).reason, "bad_request", "празно име");
  eq((await add(U.admin, "Кърджали", "x".repeat(61))).reason, "bad_request", "над 60 знака");
  eq(r.audits.filter((x) => x.event === "grafik_sector_create").length, 2, "audit за двата успешни");
});

Deno.test("сектори: setup носи track_coverage (липсва в базата → true)", async () => {
  const r = new MemRepo();
  r.sectors[0].track_coverage = false;                       // Склад — изключен; Каса — без поле (стар ред)
  const st = resolveSetup(await r.setupRaw("Кърджали"), "2026-11-01", "2026-11-30");
  eq(st.sectors.map((x) => x.name + ":" + x.track_coverage), ["Каса:true", "Склад:false"], "Каса → true, Склад → false");
});

Deno.test("sector_update: „следи покритието“ — admin и регионалният (свой); manager, склад, ТРЗ — не; само полето", async () => {
  const r = new MemRepo();
  const SK = "5ec00000-0000-4000-8000-000000000001", SH = "5ec00000-0000-4000-8000-000000000004";
  const upd = async (u: User, store: string, id: unknown, v: unknown) => (await call(r, u, { action: "sector_update", store, id, track_coverage: v, name: "ПРЕИМЕНУВАН" })).body;
  const a = await upd(U.admin, "Кърджали", SK, false);
  eq([a.ok, a.sector.track_coverage, a.sector.name], [true, false, "Склад"], "admin изключва; името не се пипа");
  eq(r.sectors[0].track_coverage, false, "в базата — false");
  eq((await upd(U.admin, "Кърджали", SK, true)).sector.track_coverage, true, "admin включва обратно");
  eq((await upd(U.regSh, "Шумен", SH, false)).ok, true, "регионален — свой обект");
  eq((await upd(U.regSh, "Кърджали", SK, false)).reason, "readonly", "регионален — чужд обект");
  eq((await upd(U.mgrK, "Кърджали", SK, false)).reason, "forbidden", "manager");
  eq((await upd(U.sklK, "Кърджали", SK, false)).reason, "readonly", "склад");
  eq((await upd(U.trz, "Кърджали", SK, false)).reason, "readonly", "ТРЗ");
  eq((await upd(U.admin, "Кърджали", SH, false)).reason, "not_found", "сектор на друг магазин през този магазин");
  eq((await upd(U.admin, "Кърджали", SK, "false")).reason, "bad_request", "низ вместо boolean");
  eq((await upd(U.admin, "Кърджали", SK, undefined)).reason, "bad_request", "без стойност");
  eq((await upd(U.admin, "Кърджали", "не-uuid", false)).reason, "bad_request", "невалиден id");
  eq(r.sectors[0].track_coverage, true, "отказаните не пипат базата");
  const au = r.audits.filter((x) => x.event === "grafik_sector_update");
  eq(au.length, 3, "audit за трите успешни");
  const was = au.map((a) => (a as unknown as { details: Record<string, unknown> }).details.was);
  eq(was, [true, false, true], "audit пази предишната стойност (true → false, false → true, Шумен true → false)");
});

Deno.test("staff_save: sector_id само от същия магазин и активен; staff_move го маха", async () => {
  const r = new MemRepo();
  const sid = kStaff(r)[0];
  const save = async (sector_id: unknown) => (await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id: sid, fields: { sector_id } })).body;
  eq((await save("5ec00000-0000-4000-8000-000000000002")).staff.sector_id, "5ec00000-0000-4000-8000-000000000002", "свой сектор");
  eq((await save("5ec00000-0000-4000-8000-000000000004")).message, "Секторът не е от този магазин.", "сектор на Шумен");
  eq((await save("5ec00000-0000-4000-8000-000000000003")).message, "Секторът не е от този магазин.", "неактивен");
  eq((await save("5ec00000-0000-4000-8000-0000000000ff")).reason, "bad_request", "несъществуващ");
  eq((await save(null)).ok, true, "без сектор (null) — позволено");
  await save("5ec00000-0000-4000-8000-000000000002");
  const mv = await call(r, U.admin, { action: "staff_move", id: sid, to_store: "Шумен", date: "2026-12-01" });
  eq([mv.body.staff.store_name, mv.body.staff.sector_id], ["Шумен", undefined], "новият ред в Шумен е без сектора на Кърджали");
});

// ── Т.7 (03.12.2026): общ списък със сектори (store_name NULL) + изключения по магазин ──────────────
const CK = "5ec00000-0000-4000-8000-0000000000c1", CB = "5ec00000-0000-4000-8000-0000000000c2", CX = "5ec00000-0000-4000-8000-0000000000c3";
function withCommon(r: MemRepo) {
  r.sectors.push(
    { id: CK, store_name: null, name: "Градина", sort_order: 80, active: true, track_coverage: true },
    { id: CB, store_name: null, name: "Управление", sort_order: 1, active: true, track_coverage: false },
    { id: CX, store_name: null, name: "Стар общ", sort_order: 2, active: false, track_coverage: true },
  );
  return r;
}

// ── Г (Станислава т.1, 03.12.2026): длъжности — общ списък ─────────────────────────────
const PID = (n: number) => "9f000000-0000-4000-8000-0000000000" + String(n).padStart(2, "0");
function withPositions(r: MemRepo) {
  r.positions = [
    { id: PID(1), name: "Продавач", sort_order: 10, daily_group_id: null, active: true },
    { id: PID(2), name: "Ръководител", sort_order: 20, daily_group_id: null, active: true },
    { id: PID(3), name: "Склад", sort_order: 30, daily_group_id: null, active: true },
    { id: PID(4), name: "Управител", sort_order: 80, daily_group_id: PID(2), active: true },
    { id: PID(5), name: "Мотокарист", sort_order: 110, daily_group_id: PID(3), active: true },
    { id: PID(6), name: "Хигиенист", sort_order: 130, daily_group_id: null, active: true },
    { id: PID(7), name: "Стара", sort_order: 900, daily_group_id: null, active: false },
  ];
  return r;
}

Deno.test("Г storePositions: ред, група по име, скрита / изключена — hidden", () => {
  const r = withPositions(new MemRepo());
  const out = storePositions(r.positions!, [{ position_id: PID(6), store_name: "Кърджали", hidden: true }]);
  eq(out.map((p) => [p.name, p.daily_group, p.hidden]), [
    ["Продавач", null, false], ["Ръководител", null, false], ["Склад", null, false], ["Управител", "Ръководител", false],
    ["Мотокарист", "Склад", false], ["Хигиенист", null, true], ["Стара", null, true],
  ], "списъкът на магазина");
  eq(out[6].inactive, true, "изключената — с inactive");
});

Deno.test("Г setup: positions — null без таблицата; със списъка — изключенията само на магазина", async () => {
  const r = new MemRepo();
  eq(resolveSetup(await r.setupRaw("Кърджали"), "2026-12-01", "2026-12-31").positions, null, "преди миграцията — null (екранът ползва твърдия списък)");
  withPositions(r);
  r.positionStore.push({ position_id: PID(6), store_name: "Шумен", hidden: true });
  const k = resolveSetup(await r.setupRaw("Кърджали"), "2026-12-01", "2026-12-31").positions!;
  const sh = resolveSetup(await r.setupRaw("Шумен"), "2026-12-01", "2026-12-31").positions!;
  eq([k.filter((p) => p.name === "Хигиенист")[0].hidden, sh.filter((p) => p.name === "Хигиенист")[0].hidden], [false, true], "скрита само в Шумен");
});

Deno.test("Г staff_save: длъжност от списъка — да; непозната / изключена / скрита — не; заварената минава", async () => {
  const r = new MemRepo();
  const sid = kStaff(r)[0];
  const save = async (position: unknown, id: string | null = sid) =>
    (await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", ...(id ? { id } : {}), fields: id ? { position } : { short_name: "НОВ" + Math.random(), full_name: "Нов", position } })).body;
  eq((await save("Каквото и да е")).ok, true, "без таблицата — без проверка (както досега)");
  withPositions(r);
  eq((await save(" Управител ")).staff.position, "Управител", "от списъка, с изчистени интервали");
  eq((await save("Шеф")).message, "Длъжност „Шеф“ няма в списъка (Администрация → „📆 График“ → длъжности).", "непозната");
  eq((await save("Стара")).message, "Длъжност „Стара“ е изключена.", "изключена");
  r.positionStore.push({ position_id: PID(6), store_name: "Кърджали", hidden: true });
  eq((await save("Хигиенист")).message, "Длъжност „Хигиенист“ е скрита за този магазин.", "скрита за магазина");
  eq((await save("Хигиенист", null)).message, "Длъжност „Хигиенист“ е скрита за този магазин.", "нов човек — скрита → отказ");
  r.staff.filter((s) => s.id === sid)[0].position = "Стара";
  eq((await save("Стара")).ok, true, "заварена (изключена) длъжност — непроменен запис минава");
  eq((await save("")).ok, true, "празно — без проверка");
});

Deno.test("Г staff_move: длъжността минава с човека, освен ако е скрита в новия обект или изключена", async () => {
  const move = async (position: string | null, store = "Шумен") => {
    const r = withPositions(new MemRepo());
    r.positionStore.push({ position_id: PID(6), store_name: "Шумен", hidden: true });
    const sid = kStaff(r)[0];
    r.staff.filter((s) => s.id === sid)[0].position = position;
    const x = await call(r, U.admin, { action: "staff_move", id: sid, to_store: store, date: "2026-12-01" });
    return x.body.staff ? (x.body.staff.position ?? null) : "ГРЕШКА " + JSON.stringify(x.body);
  };
  eq(await move("Управител"), "Управител", "видима в новия обект — минава");
  eq(await move("Хигиенист"), null, "скрита в Шумен — без длъжност");
  eq(await move("Хигиенист", "Раднево"), "Хигиенист", "скрита само в Шумен — в Раднево минава");
  eq(await move("Стара"), null, "изключена — без длъжност");
  const r0 = new MemRepo(); const s0 = kStaff(r0)[0];
  r0.staff.filter((s) => s.id === s0)[0].position = "Каквато и да е";
  eq((await call(r0, U.admin, { action: "staff_move", id: s0, to_store: "Шумен", date: "2026-12-01" })).body.staff.position, "Каквато и да е", "без списъка (преди миграцията) — както досега");
});

Deno.test("Г position_list / position_save / position_store: само admin; правилата за име, група, изключване", async () => {
  const r = new MemRepo();
  eq((await call(r, U.admin, { action: "position_list" })).body.missing, true, "без таблицата — missing");
  eq((await call(r, U.admin, { action: "position_save", name: "X" })).status, 409, "запис без таблицата — 409 not_ready");
  withPositions(r);
  for (const who of [U.mgrK, U.trz, U.regSh]) {
    eq((await call(r, who, { action: "position_list" })).status, 403, "списък — само admin (" + who.email + ")");
    eq((await call(r, who, { action: "position_save", name: "Нова" })).status, 403, "запис — само admin");
    eq((await call(r, who, { action: "position_store", position_id: PID(6), store: "Кърджали", hidden: true })).status, 403, "изключение — само admin");
  }
  const sid = kStaff(r)[0];
  r.staff.filter((s) => s.id === sid)[0].position = "Управител";
  const ls = (await call(r, U.admin, { action: "position_list" })).body;
  eq([ls.missing, ls.positions.length, ls.counts["Управител"]], [false, 7, { "Кърджали": 1 }], "списък + хората по магазин");
  const save = async (b: Record<string, unknown>) => (await call(r, U.admin, { action: "position_save", ...b })).body;
  const nw = await save({ name: "Гл. касиер", sort_order: 120, daily_group_id: PID(1) });
  eq([nw.position.name, nw.position.daily_group_id], ["Гл. касиер", PID(1)], "нова с група");
  eq((await save({ name: " гл.  касиер " })).message, "Длъжност „гл. касиер“ вече има.", "дубликат (главни/малки, интервали)");
  eq((await save({ id: PID(4), name: "Директор" })).message, "„Управител“ я имат 1 души — името не се сменя (изключи я и добави нова).", "име в употреба — не се сменя");
  eq((await save({ id: PID(4), active: false })).message, "„Управител“ я имат хора (Кърджали 1) — първо им смени длъжността.", "изключване с хора — не");
  eq((await save({ id: PID(6), daily_group_id: PID(4) })).message, "„Управител“ сама се брои в друг ред — избери длъжност без група.", "едно ниво");
  eq((await save({ id: PID(2), daily_group_id: PID(1) })).message, "В реда на „Ръководител“ се броят други длъжности — тя не може да има своя група.", "групата не получава група");
  eq((await save({ id: PID(6), daily_group_id: PID(6) })).message, "Длъжността не е група на себе си.", "не на себе си");
  eq((await save({ id: PID(6), daily_group_id: PID(7) })).message, "Групата е активна длъжност от списъка.", "изключена група — не");
  eq((await save({ id: PID(6), name: "Чистач", sort_order: 135 })).position.name, "Чистач", "без хора — името се сменя");
  eq((await save({ id: PID(6), active: false })).position.active, false, "без хора — изключва се");
  eq((await save({ id: PID(2), active: false })).message, "В реда на „Ръководител“ се броят други длъжности — първо им смени групата.", "изключване на група — не");
  // изключение по магазин
  const hide = async (pid: string, store: string, hidden: boolean) => (await call(r, U.admin, { action: "position_store", position_id: pid, store, hidden })).body;
  eq((await hide(PID(4), "Кърджали", true)).message, "В Кърджали „Управител“ я имат 1 души — първо им смени длъжността.", "скриване с хора там — не");
  eq((await hide(PID(4), "Шумен", true)).override, { position_id: PID(4), store_name: "Шумен", hidden: true }, "скриване без хора");
  eq((await hide(PID(4), "Шумен", false)).override.hidden, false, "връщане");
  eq((await hide(PID(4), "Няма такъв", true)).message, "Няма такъв обект: „Няма такъв“.", "непознат обект");
  const ev = r.audits.map((a) => a.event).filter((e) => e.indexOf("grafik_position") === 0);
  eq([ev.indexOf("grafik_position_create") >= 0, ev.indexOf("grafik_position_update") >= 0, ev.indexOf("grafik_position_store") >= 0], [true, true, true], "одит");
});

Deno.test("т.7 setup: общите + собствените, без неактивните; изключението на магазина — само при него", async () => {
  const r = withCommon(new MemRepo());
  r.sectorStore.push({ sector_id: CK, store_name: "Шумен", hidden: true, track_coverage: false });
  r.sectorStore.push({ sector_id: CB, store_name: "Кърджали", hidden: false, track_coverage: true });
  const k = resolveSetup(await r.setupRaw("Кърджали"), "2026-11-01", "2026-11-30").sectors;
  eq(k.map((x) => [x.name, x.common, x.hidden, x.track_coverage]),
    [["Управление", true, false, true], ["Стар общ", true, true, true], ["Каса", false, false, true], ["Склад", false, false, true], ["Градина", true, false, true]],
    "Кърджали: Управление — изключение ✓ (общото ✗); Градина — общото; Шумен не влияе; собственият неактивен „Стар“ — не");
  eq(k.filter((x) => x.name === "Стар общ").map((x) => (x as { inactive?: boolean }).inactive), [true], "изключеният общ — в списъка (за името на заварени редове), скрит и inactive");
  eq(k.filter((x) => x.name !== "Стар общ").some((x) => "inactive" in x), false, "активните — без полето inactive");
  const sh = resolveSetup(await r.setupRaw("Шумен"), "2026-11-01", "2026-11-30").sectors;
  eq(sh.map((x) => [x.name, x.hidden, x.track_coverage]), [["Управление", false, false], ["Стар общ", true, true], ["Каса", false, true], ["Градина", true, false]],
    "Шумен: Градина — скрита и без покритие (остава в списъка за името)");
  r.noSectorStore = true;
  eq(resolveSetup(await r.setupRaw("Шумен"), "2026-11-01", "2026-11-30").sectors.map((x) => [x.name, x.hidden]),
    [["Управление", false], ["Стар общ", true], ["Каса", false], ["Градина", false]], "без таблицата (стара схема) — без изключения (изключеният общ — пак скрит)");
});

Deno.test("т.7 стара схема (без общи): setup и запис — както досега", async () => {
  const r = new MemRepo(); r.noSectorStore = true;
  eq(resolveSetup(await r.setupRaw("Кърджали"), "2026-11-01", "2026-11-30").sectors.map((x) => [x.name, x.common, x.hidden]),
    [["Каса", false, false], ["Склад", false, false]], "само собствените");
  eq((await call(r, U.admin, { action: "sector_save", store: "Кърджали", name: "Градина" })).body.ok, true, "нов собствен — да");
  eq((await call(r, U.admin, { action: "sector_update", store: "Кърджали", id: "5ec00000-0000-4000-8000-000000000001", track_coverage: false })).body.sector.track_coverage, false, "покритие на собствен — да");
});

Deno.test("т.7 staff_save: общ — да; скрит общ — само ако човекът вече е в него; неактивен общ — не", async () => {
  const r = withCommon(new MemRepo());
  const sid = kStaff(r)[0];
  const save = async (sector_id: unknown) => (await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id: sid, fields: { sector_id } })).body;
  eq((await save(CK)).staff.sector_id, CK, "общ сектор");
  r.sectorStore.push({ sector_id: CK, store_name: "Кърджали", hidden: true, track_coverage: null });
  eq((await save(CK)).ok, true, "скрит, но човекът вече е в него — непроменен запис минава");
  eq((await save(CB)).ok, true, "друг общ");
  eq((await save(CK)).message, "Секторът „Градина“ е скрит за този магазин.", "скрит — нов избор → отказ");
  eq((await save(CX)).message, "Секторът не е от този магазин.", "неактивен общ");
  const nw = await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", fields: { short_name: "НОВ", full_name: "Нов", sector_id: CK } });
  eq(nw.body.message, "Секторът „Градина“ е скрит за този магазин.", "нов човек в скрит → отказ");
});

Deno.test("т.7 staff_move: общият сектор минава с човека, освен ако е скрит в новия обект", async () => {
  const r = withCommon(new MemRepo());
  const [a, b2] = kStaff(r);
  r.staff.filter((s) => s.id === a)[0].sector_id = CK;
  r.staff.filter((s) => s.id === b2)[0].sector_id = CB;
  r.sectorStore.push({ sector_id: CB, store_name: "Шумен", hidden: true, track_coverage: null });
  const m1 = await call(r, U.admin, { action: "staff_move", id: a, to_store: "Шумен", date: "2026-12-01" });
  eq(m1.body.staff.sector_id, CK, "Градина (общ) — минава");
  const m2 = await call(r, U.admin, { action: "staff_move", id: b2, to_store: "Шумен", date: "2026-12-01" });
  eq(m2.body.staff.sector_id, undefined, "Управление е скрито в Шумен — без сектор");
});

Deno.test("т.7 sector_save: име на общ сектор → 409 (без значение от главни букви и интервали)", async () => {
  const r = withCommon(new MemRepo());
  const d = await call(r, U.admin, { action: "sector_save", store: "Кърджали", name: "  градина " });
  eq([d.status, d.body.reason], [409, "duplicate"], "„градина“ при общ „Градина“");
  const ia = await call(r, U.admin, { action: "sector_save", store: "Кърджали", name: "стар общ" });
  eq([ia.status, ia.body.reason], [409, "duplicate"], "и изключен общ — той стои в списъка на обекта заради името");
  assert(/изключен общ сектор/.test(String(ia.body.message)), "съобщението казва, че е изключен: " + ia.body.message);
});

Deno.test("т.7 sector_update за общ: изключение за магазина; скриване не и с хора; права както досега", async () => {
  const r = withCommon(new MemRepo());
  const upd = async (u: User, store: string, f: Record<string, unknown>) => (await call(r, u, { action: "sector_update", store, id: CK, ...f }));
  const a = (await upd(U.admin, "Кърджали", { track_coverage: false })).body;
  eq([a.ok, a.sector.common, a.sector.track_coverage, a.sector.hidden], [true, true, false, false], "admin — покритие ✗ за Кърджали");
  eq(r.sectors.filter((x) => x.id === CK)[0].track_coverage, true, "общият ред не е пипнат");
  eq(r.sectorStore, [{ sector_id: CK, store_name: "Кърджали", hidden: false, track_coverage: false }], "изключението");
  eq((await upd(U.admin, "Кърджали", { track_coverage: null })).body.sector.track_coverage, true, "null → общото");
  eq((await upd(U.regSh, "Шумен", { hidden: true })).body.sector.hidden, true, "регионален — скрива в своя");
  eq((await upd(U.regSh, "Кърджали", { hidden: true })).body.reason, "readonly", "регионален — чужд");
  eq((await upd(U.mgrK, "Кърджали", { hidden: true })).body.reason, "forbidden", "manager");
  eq((await upd(U.admin, "Кърджали", { hidden: "да" })).body.reason, "bad_request", "hidden не е boolean");
  eq((await upd(U.admin, "Кърджали", { track_coverage: "x" })).body.reason, "bad_request", "track_coverage не е boolean / null");
  eq((await upd(U.admin, "Кърджали", {})).body.reason, "bad_request", "без поле");
  // с човек в сектора — не се скрива; напуснал (left_on < днес) не пречи
  const sid = kStaff(r)[0];
  r.staff.filter((s) => s.id === sid)[0].sector_id = CK;
  const x = await upd(U.admin, "Кърджали", { hidden: true });
  eq([x.status, x.body.reason], [409, "in_use"], "1 човек — отказ");
  r.staff.filter((s) => s.id === sid)[0].left_on = "2020-01-31";
  eq((await upd(U.admin, "Кърджали", { hidden: true })).body.sector.hidden, true, "напуснал — може");
  eq((await upd(U.admin, "Кърджали", { hidden: false })).body.sector.hidden, false, "покажи обратно");
  // собствен: hidden → 400; неактивен общ → 404
  eq((await call(r, U.admin, { action: "sector_update", store: "Кърджали", id: "5ec00000-0000-4000-8000-000000000001", hidden: true })).body.reason, "bad_request", "собствен не се скрива");
  eq((await call(r, U.admin, { action: "sector_update", store: "Кърджали", id: CX, hidden: true })).body.reason, "not_found", "неактивен общ");
  const au = r.audits.filter((x) => x.event === "grafik_sector_store_update");
  eq(au.length, 5, "одит за петте успешни");
});

Deno.test("т.7 common_sector_list / common_sector_save: само admin; дубликат, собствено име, изключване с хора", async () => {
  const r = withCommon(new MemRepo());
  for (const u of [U.regSh, U.mgrK, U.trz]) {
    eq((await call(r, u, { action: "common_sector_list" })).status, 403, "list — само admin");
    eq((await call(r, u, { action: "common_sector_save", name: "Нов" })).status, 403, "save — само admin");
  }
  const sv = async (f: Record<string, unknown>) => (await call(r, U.admin, { action: "common_sector_save", ...f }));
  const a = (await sv({ name: "  Мебели  ", sort_order: 170 })).body;
  eq([a.ok, a.sector.store_name, a.sector.name, a.sector.sort_order, a.sector.track_coverage], [true, null, "Мебели", 170, true], "нов общ");
  eq((await sv({ name: "мебели" })).body.reason, "duplicate", "дубликат на общ");
  eq((await sv({ name: "Каса" })).body.reason, "duplicate", "собствен в Кърджали и Шумен");
  eq((await sv({ name: "" })).body.reason, "bad_request", "празно");
  eq((await sv({ id: "5ec00000-0000-4000-8000-000000000001", name: "Х" })).body.reason, "not_found", "собствен през общото действие");
  eq((await sv({ id: CK })).body.reason, "bad_request", "без поле");
  eq((await sv({ id: CK, track_coverage: false })).body.sector.track_coverage, false, "покритие");
  const sid = kStaff(r)[0]; r.staff.filter((s) => s.id === sid)[0].sector_id = CK;
  const x = await sv({ id: CK, active: false });
  eq([x.status, x.body.reason], [409, "in_use"], "изключване с човек — отказ");
  assert(String(x.body.message).indexOf("Кърджали 1") >= 0, "съобщението казва къде: " + x.body.message);
  r.staff.filter((s) => s.id === sid)[0].sector_id = null;
  eq((await sv({ id: CK, active: false })).body.sector.active, false, "без хора — изключва");
  r.sectors.push({ id: "5ec00000-0000-4000-8000-0000000000d1", store_name: "Шумен", name: "градина", sort_order: 9, active: true });   // собствен, направен докато общият е изключен (заварен)
  const re = await sv({ id: CK, active: true });
  eq([re.status, re.body.reason], [409, "duplicate"], "включване отново при собствен „градина“ в Шумен → 409");
  assert(/Шумен/.test(String(re.body.message)), "съобщението казва къде: " + re.body.message);
  r.sectors.filter((x) => x.id === "5ec00000-0000-4000-8000-0000000000d1")[0].active = false;
  eq((await sv({ id: CK, active: true })).body.sector.active, true, "без собствен със същото име — включва");
  eq((await sv({ id: CK, active: false })).body.sector.active, false, "(обратно изключен за проверката на списъка)");
  const l = (await call(r, U.admin, { action: "common_sector_list" })).body;
  eq(l.sectors.map((x: Sector) => x.name), ["Управление", "Стар общ", "Градина", "Мебели"], "всички общи, подредени, вкл. неактивните");
  eq(r.audits.filter((x) => x.event === "grafik_common_sector_create").length, 1, "одит create");
  eq(r.audits.filter((x) => x.event === "grafik_common_sector_update").length, 4, "одит update (без отказаните)");
});

Deno.test("HTTP: OPTIONS, GET, лош JSON, непознато действие", async () => {
  const r = new MemRepo();
  const o = await handleGrafik(new Request("http://x", { method: "OPTIONS" }), () => r);
  eq([o.status, o.headers.get("Access-Control-Allow-Origin")], [200, "*"], "OPTIONS");
  eq((await handleGrafik(new Request("http://x", { method: "GET" }), () => r)).status, 405, "GET");
  eq((await handleGrafik(new Request("http://x", { method: "POST", body: "{" }), () => r)).status, 400, "лош JSON");
  eq((await call(r, U.admin, { action: "drop_table" })).status, 400, "непознато действие");
});

// ── v11 (11.11.2026): предишният месец в същия отговор, паралелни заявки ─────────────────────
Deno.test("load_month v11: prev_month — има / няма / без prev; prev_rows както досега", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  const oct = await r.ensureMonth("Кърджали", "2026-10-01");
  r.rows.push({ month_id: oct.id, staff_id: ids[0], letters: ["П", "П"], locked: {} });
  const a = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11", prev: true })).body;
  eq([a.prev_month && a.prev_month.month_row.id, a.prev_month && a.prev_month.rows.length, a.prev_rows.length], [oct.id, 1, 1], "октомври — в същия отговор");
  const o = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-10" })).body;
  eq(JSON.stringify(a.prev_month.setup), JSON.stringify(o.setup), "настройката — за октомври (както load_month за октомври), не за ноември");
  assert(JSON.stringify(o.setup) !== JSON.stringify(a.setup), "(предпоставка) октомври и ноември са с различна настройка: " + o.setup.season + " / " + a.setup.season);
  const b = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  assert(!("prev_month" in b), "без prev — без prev_month (старият клиент не го иска)");
  const c = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-10", prev: true })).body;
  eq(c.prev_month, null, "септември го няма → null (браузърът не пита втори път)");
});

Deno.test("load_month v11: ТРЗ — предишният месец само ако е подаден; ритъмът — никога", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  const nov = await r.ensureMonth("Кърджали", "2026-11-01"); nov.status = "submitted";
  const oct = await r.ensureMonth("Кърджали", "2026-10-01");
  r.rows.push({ month_id: oct.id, staff_id: ids[0], letters: ["П"], locked: {} });
  const a = (await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11", prev: true })).body;
  eq([a.prev_month, a.prev_rows], [null, []], "октомври е чернова → ТРЗ не го вижда");
  oct.status = "submitted";
  const b = (await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11", prev: true })).body;
  eq([b.prev_month && b.prev_month.rows.length, b.prev_rows], [1, []], "подаден → вижда го; ритъмът (prev_rows) пак празен");
});

Deno.test("load_month v11: отказът (403 / 400) е пръв, дори ако данните гърмят", async () => {
  const r = new MemRepo();
  kStaff(r);
  r.setupRaw = async () => { throw new Error("данните гърмят"); };
  eq((await call(r, U.mgrK, { action: "load_month", store: "Шумен", month: "2026-11" })).status, 403, "чужд обект → 403, не 500");
  eq((await call(r, U.admin, { action: "load_month", store: "Няма такъв", month: "2026-11" })).status, 400, "непознат обект → 400, не 500");
  eq((await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).status, 500, "своя обект — грешката на данните (500)");
});

Deno.test("load_month v11: заявките към базата — най-много три нива една след друга", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  const oct = await r.ensureMonth("Кърджали", "2026-10-01");
  await r.ensureMonth("Кърджали", "2026-11-01");
  r.rows.push({ month_id: oct.id, staff_id: ids[0], letters: ["П"], locked: {} });
  // Ниво на заявка = 1 + най-високото ниво сред вече ЗАВЪРШИЛИТЕ при старта ѝ (всяка заявка — един такт).
  let done = 0, depth = 0;
  const seen: string[] = [];
  for (const k of ["getUser", "listAccess", "storeNames", "getMonth", "listStaff", "listRows", "setupRaw"] as const) {
    const orig = (r as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[k].bind(r);
    (r as unknown as Record<string, unknown>)[k] = async (...a: unknown[]) => {
      const lvl = done + 1; depth = Math.max(depth, lvl); seen.push(k + "@" + lvl);
      const v = await orig(...a);
      await new Promise((ok) => setTimeout(ok, 5));
      done = Math.max(done, lvl);
      return v;
    };
  }
  const res = await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11", prev: true });
  eq(res.status, 200, "зарежда");
  assert(depth <= 3, "нива: " + depth + " (" + seen.join(", ") + ")");
  assert(seen.indexOf("getUser@1") >= 0 && seen.indexOf("listAccess@1") >= 0, "потребителят и списъците — едновременно: " + seen.join(", "));
});

// ── Поправки 20.11.2026 (решения на Тенчо) ───────────────────────────────
// 5: „↩ Върни в чернова“ — ТРЗ виждат последното подаване и промените му; отметките остават; новото подаване го заменя.
Deno.test("reopen 20.11: ТРЗ виждат последното подаване, обектът — черновата", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const a = await chg(r, U.mgrK, { staff_id: ids[0], day: 3, actual: "Б", reason: "болничен 1" });
  eq((await call(r, U.trz, { action: "changes_trz", store: "Кърджали", month: "2026-11", id: a.body.row.id, done: true })).status, 200, "отметка преди връщане");
  eq((await call(r, U.admin, { action: "reopen", store: "Кърджали", month: "2026-11" })).status, 200, "върнат");
  // Обектът поправя черновата — ТРЗ не бива да го виждат: буквите и персонала.
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["ЗД", "ЗД"]) }] });
  await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id: ids[0], fields: { hours_per_day: 4 } });
  await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", fields: { short_name: "НОВ", full_name: "Нов Човек", hired_on: "2026-12-01" } });   // от декември — не пречи на новото подаване за ноември
  const t = (await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11", prev: true })).body;
  const t0 = t.rows.filter((x: RowRec) => x.staff_id === ids[0])[0];
  eq([t.status, t.month_row.status, t.month_row.submitted_by_name, t.reopened && t.reopened.by_name, t.can_edit], ["submitted", "submitted", "Управител Кърджали", "Тенчо Тенев", false], "ТРЗ: подаден, с етикета");
  eq(t0.letters.slice(0, 3), ["", "П", "П"], "буквите — подадените, не новата чернова");
  assert(!("letters" in t.month_row.snapshot) && !("staff" in t.month_row.snapshot) && Array.isArray(t.month_row.snapshot.rows), "снимката е без letters и staff, с rows");
  const ts0 = t.staff.filter((x: Staff) => x.id === ids[0])[0];
  eq([t.staff.length, ts0.hours_per_day === 4, t.staff.some((x: Staff) => x.short_name === "НОВ")], [ids.length, false, false], "ТРЗ: персоналът към връщането — без новия и без новия договор");
  const m = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  const m0 = m.rows.filter((x: RowRec) => x.staff_id === ids[0])[0];
  eq([m.status, m.month_row.snapshot, m.reopened && m.reopened.by_name, m0.letters.slice(0, 2), m.can_edit], ["draft", null, "Тенчо Тенев", ["ЗД", "ЗД"], true], "обектът: чернова, без пазената снимка");
  eq([m.staff.length, m.staff.some((x: Staff) => x.short_name === "НОВ")], [ids.length + 1, true], "обектът: текущият персонал");
  // Промените на върнатия месец: ТРЗ ги четат и отмятат; обектът не пише.
  const tl = (await call(r, U.trz, { action: "changes_list", store: "Кърджали", month: "2026-11" })).body;
  eq([tl.rows.length, tl.rows[0].trz_done], [1, true], "ТРЗ: промяната и отметката остават");
  eq((await call(r, U.trz, { action: "changes_trz", store: "Кърджали", month: "2026-11", id: a.body.row.id, done: false })).status, 200, "ТРЗ махат отметката и в чернова");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 4, actual: "О", reason: "x" })).body.reason, "not_submitted", "обектът не пише промени в чернова");
  // Обзор: ТРЗ — подаден с етикета; admin — чернова с етикета.
  const ot = (await call(r, U.trz, { action: "overview", month: "2026-11" })).body.stores.filter((x: { store: string }) => x.store === "Кърджали")[0];
  eq([ot.status, ot.submitted_by_name, ot.reopened.by_name, ot.changes], ["submitted", "Управител Кърджали", "Тенчо Тенев", 1], "обзор ТРЗ");
  const oa = (await call(r, U.admin, { action: "overview", month: "2026-11" })).body.stores.filter((x: { store: string }) => x.store === "Кърджали")[0];
  eq([oa.status, oa.reopened.by_name, oa.off_norm, oa.changes], ["draft", "Тенчо Тенев", null, null], "обзор admin");
  // Новото подаване заменя пазената версия.
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["П"]) }] });
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) })).status, 200, "ново подаване");
  const t2 = (await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([t2.status, t2.reopened, (r.months[0].snapshot as Record<string, unknown>).reopened], ["submitted", null, undefined], "след подаване — без reopened");
});

Deno.test("reopen 20.11: черновата без подаване остава скрита за ТРЗ", async () => {
  const r = new MemRepo();
  await filled(r);
  eq((await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11" })).body.reason, "not_submitted", "чернова — не");
  const ok0 = (await call(r, U.trz, { action: "overview", month: "2026-11" })).body.stores.filter((x: { store: string }) => x.store === "Кърджали")[0];
  eq([ok0.status, ok0.rows, ok0.last_at, ok0.reopened], ["draft", 0, null, null], "в обзора — само „чернова“ (08.12)");
  eq((await call(r, U.trz, { action: "changes_list", store: "Кърджали", month: "2026-11" })).body.reason, "not_submitted", "промени — не");
});

// 8: „Въведено от“ — с име.
Deno.test("changes_list 20.11: имената на въвелите и отметналите", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const a = await chg(r, U.mgrK, { staff_id: ids[0], day: 3, actual: "Б", reason: "болничен" });
  await call(r, U.trz, { action: "changes_trz", store: "Кърджали", month: "2026-11", id: a.body.row.id, done: true });
  r.changes.push({ ...r.changes[0], id: nid(), day: 5, created_by: "nqma@temax.bg", updated_by: null, trz_done: false });
  const l = (await call(r, U.mgrK, { action: "changes_list", store: "Кърджали", month: "2026-11" })).body;
  eq([l.names["tencho.tenev13@gmail.com"], l.names["trz@temax.bg"], l.names["nqma@temax.bg"]], ["Управител Кърджали", "ТРЗ", undefined], "имена; непознат имейл — без име");
});

// 9: „Служители“ в Обекти — активните в месеца.
Deno.test("overview 20.11: служителите — назначени и ненапуснали спрямо месеца", async () => {
  const r = new MemRepo();
  await filled(r);
  const k = kStaff(r);
  r.staff.push({ id: nid(), store_name: "Кърджали", short_name: "НАПУСНАЛ ОКТ", full_name: "x", sort_order: 0, left_on: "2026-10-31" });
  r.staff.push({ id: nid(), store_name: "Кърджали", short_name: "НАПУСКА 15.11", full_name: "x", sort_order: 0, left_on: "2026-11-15" });
  r.staff.push({ id: nid(), store_name: "Кърджали", short_name: "ОТ ДЕКЕМВРИ", full_name: "x", sort_order: 0, left_on: null, hired_on: "2026-12-01" });
  r.staff.push({ id: nid(), store_name: "Кърджали", short_name: "ОТ 30.11", full_name: "x", sort_order: 0, left_on: null, hired_on: "2026-11-30" });
  r.staff.push({ id: nid(), store_name: "Кърджали", short_name: "ОТ ЯНУАРИ", full_name: "x", sort_order: 0, left_on: null, hired_on: "2027-01-04" });
  const n = (mo: string) => (async () => (await call(r, U.admin, { action: "overview", month: mo })).body.stores.filter((x: { store: string }) => x.store === "Кърджали")[0].staff)();
  eq(await n("2026-11"), k.length + 2, "ноември: + напуска 15.11 и от 30.11; без напуснал октомври, от декември и от януари");
  eq(await n("2026-12"), k.length + 2, "декември: + от декември и от 30.11; без двамата напуснали и от януари");
  eq(await n("2027-01"), k.length + 3, "януари: + от декември, от 30.11 и от януари");
});

// ── Етап Б (24.11.2026): одобрение от ТРЗ и „↩ Върни с коментар“ ─────────────────
// ── Две одобрения (16.12.2026): регионалният — работния (стъпка 1), ТРЗ — официалния (стъпка 2) ─────
Deno.test("approve_regional: регионален (свой) и admin, един или масово, само подаден; ТРЗ / manager / чужд — не", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const sh = await filled(r, "Шумен", U.regSh);
  eq((await call(r, U.regSh, { action: "submit", store: "Шумен", month: "2026-11", snapshot: snap(sh) })).status, 200, "Шумен подаден");
  await filled(r, "Добрич", U.regSh);                                      // Добрич — чернова
  const ar = (u: User, f: Record<string, unknown>) => call(r, u, { action: "approve_regional", month: "2026-11", ...f });
  eq((await ar(U.mgrK, { store: "Кърджали" })).status, 403, "manager — 403");
  eq((await ar(U.trz, { store: "Кърджали" })).status, 403, "ТРЗ — 403 (стъпка 1 не е негова)");
  eq((await ar(U.regSh, {})).body.reason, "bad_request", "без обект");
  // Регионалният на Шумен / Добрич: Кърджали е чужд → отказ за него, Шумен минава, Добрич — чернова.
  const x = (await ar(U.regSh, { stores: ["Кърджали", "Шумен", "Добрич", "Няма такъв", "Шумен"] })).body;
  eq(x.results.map((q: { store: string; ok: boolean; reason?: string }) => q.store + ":" + (q.ok ? "ok" : q.reason)),
    ["Кърджали:forbidden", "Шумен:ok", "Добрич:not_submitted", "Няма такъв:bad_request"], "масово: всеки поотделно; чужд — forbidden");
  const shm = r.months.filter((m) => m.store_name === "Шумен")[0];
  eq([shm.status, shm.regional_approved_by, shm.regional_approved_by_name, !!shm.regional_approved_at, shm.approved_at ?? null],
    ["approved_regional", "t.ivanova@temax.bg", "Регионален", true, null], "Шумен — одобрен от регионалния, ТРЗ още не");
  eq((await ar(U.regSh, { store: "Шумен" })).body.results[0].reason, "approved", "вече одобрен от регионалния");
  const k0 = r.months.filter((m) => m.store_name === "Кърджали")[0];
  eq(k0.status, "submitted", "Кърджали — непокътнат");
  // Admin — и обект без регионален.
  eq((await ar(U.admin, { store: "Кърджали" })).body.approved, 1, "admin одобрява Кърджали (стъпка 1)");
  const au = r.audits.filter((a) => a.event === "grafik_approve_regional");
  eq(au.length, 2, "одит за двете стъпки 1");
  // След стъпка 1: обектът е заключен, но с „Промени“; правата в load_month.
  const mg = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([mg.status, mg.can_edit, mg.can_approve, mg.can_approve_regional, mg.can_return, mg.month_row.regional_approved_by_name],
    ["approved_regional", false, false, false, false, "Тенчо Тенев"], "обектът: одобрен от регионалния, заключен");
  eq((await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["П"]) }] })).status, 409, "save_rows — отказ");
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) })).status, 409, "submit — отказ");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 3, actual: "Б", reason: "болничен" })).status, 200, "„Промени“ — да (както при подаден)");
  const t = (await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([t.status, t.can_approve, t.can_approve_regional, t.can_return, t.can_edit], ["approved_regional", true, false, true, false], "ТРЗ: може „Одобри“ и „Върни“");
  const rgK = (await call(r, U.regSh, { action: "load_month", store: "Шумен", month: "2026-11" })).body;
  eq([rgK.status, rgK.can_approve, rgK.can_approve_regional, rgK.can_return], ["approved_regional", false, false, false], "регионалният след своето одобрение — без бутони");
  // me
  const me = async (u: User) => { const b = (await call(r, u, { action: "me" })).body; return [b.can_approve, b.can_approve_regional]; };
  eq([await me(U.trz), await me(U.admin), await me(U.regSh), await me(U.mgrK)], [[true, false], [true, true], [false, true], [false, false]], "me: can_approve / can_approve_regional");
});

Deno.test("approve (ТРЗ): само от одобрен от регионалния; от подаден — needs_regional; admin — двете стъпки поотделно", async () => {
  const r = new MemRepo();
  await submittedK(r);
  const sh = await filled(r, "Шумен", U.regSh);
  await call(r, U.regSh, { action: "submit", store: "Шумен", month: "2026-11", snapshot: snap(sh) });
  const ap = (u: User, f: Record<string, unknown>) => call(r, u, { action: "approve", month: "2026-11", ...f });
  eq((await ap(U.mgrK, { store: "Кърджали" })).body.reason, "forbidden", "manager");
  eq((await ap(U.regSh, { store: "Шумен" })).body.reason, "forbidden", "регионален — стъпка 2 не е негова");
  // Подаден, без регионалния → отказ и от ТРЗ, и от admin (admin не прескача стъпка 1).
  const x0 = (await ap(U.trz, { stores: ["Кърджали", "Шумен"] })).body;
  eq([x0.approved, x0.results.map((q: { reason?: string }) => q.reason)], [0, ["needs_regional", "needs_regional"]], "ТРЗ от подаден — needs_regional");
  eq((await ap(U.admin, { store: "Кърджали" })).body.results[0].reason, "needs_regional", "admin от подаден — също не");
  eq(r.months.filter((m) => m.status === "approved").length, 0, "нищо не е одобрено");
  const t0 = (await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([t0.status, t0.can_approve, t0.can_return], ["submitted", false, false], "ТРЗ на подаден — без права (бутонът — неактивен в екрана)");
  // Стъпка 1, после стъпка 2.
  await call(r, U.regSh, { action: "approve_regional", month: "2026-11", store: "Шумен" });
  await call(r, U.admin, { action: "approve_regional", month: "2026-11", store: "Кърджали" });
  const x = (await ap(U.trz, { stores: ["Кърджали", "Шумен", "Добрич", "Кърджали"] })).body;
  eq(x.results.map((q: { store: string; ok: boolean; reason?: string }) => q.store + ":" + (q.ok ? "ok" : q.reason)), ["Кърджали:ok", "Шумен:ok", "Добрич:not_submitted"], "масово: всеки поотделно");
  const k = r.months.filter((m) => m.store_name === "Кърджали")[0];
  eq([k.status, k.approved_by_name, k.regional_approved_by_name, k.submitted_by_name], ["approved", "ТРЗ", "Тенчо Тенев", "Управител Кърджали"], "одобрен; и двете стъпки се пазят");
  eq((await ap(U.admin, { store: "Кърджали" })).body.results[0].reason, "approved", "вече одобрен");
  const a2 = r.audits.filter((a) => a.event === "grafik_approve") as unknown as { details: Record<string, unknown> }[];
  eq([a2.length, a2[0].details.step, a2[0].details.scope, a2[0].details.regional_approved_by], [2, 2, "официален график и присъствена — целия месец", "ten.tenev@temax.bg"], "одит на стъпка 2 — за целия месец");
  // Одобреният: обзор и права.
  const o = (await call(r, U.trz, { action: "overview", month: "2026-11" })).body.stores;
  const ok = o.filter((s: { store: string }) => s.store === "Кърджали")[0];
  eq([ok.status, ok.approved_by_name, ok.regional_approved_by_name, ok.can_approve, ok.can_approve_regional, ok.can_return], ["approved", "ТРЗ", "Тенчо Тенев", false, false, true], "обзор ТРЗ: одобрен, само „Върни“");
  const rg = (await call(r, U.regSh, { action: "overview", month: "2026-11" })).body.stores.filter((s: { store: string }) => s.store === "Шумен")[0];
  eq([rg.status, rg.can_approve, rg.can_approve_regional, rg.can_return], ["approved", false, false, false], "регионален: одобрен — без бутони");
  // reopen: регионалният — не (одобрен); admin — да (досегашните права, по стъпките на canReturn).
  eq((await call(r, U.regSh, { action: "reopen", store: "Шумен", month: "2026-11" })).body.reason, "forbidden", "reopen — регионален на одобрен не");
  eq((await call(r, U.mgrK, { action: "reopen", store: "Кърджали", month: "2026-11" })).body.reason, "forbidden", "reopen — manager не");
  eq((await call(r, U.admin, { action: "reopen", store: "Кърджали", month: "2026-11" })).body.status, "draft", "reopen — admin от одобрен");
  const kd = r.months.filter((m) => m.store_name === "Кърджали")[0];
  eq([kd.status, kd.approved_at, kd.regional_approved_at, kd.regional_approved_by_name], ["draft", null, null, null], "и двете одобрения — нулирани");
});

Deno.test("обзор: статус approved_regional, правата по реда за регионален / ТРЗ / admin", async () => {
  const r = new MemRepo();
  await submittedK(r);
  const sh = await filled(r, "Шумен", U.regSh);
  await call(r, U.regSh, { action: "submit", store: "Шумен", month: "2026-11", snapshot: snap(sh) });
  await call(r, U.regSh, { action: "approve_regional", month: "2026-11", store: "Шумен" });
  const row = async (u: User, n: string) => ((await call(r, u, { action: "overview", month: "2026-11" })).body.stores as Record<string, unknown>[]).filter((s) => s.store === n)[0];
  const pick = (x: Record<string, unknown>) => [x.status, x.can_approve_regional, x.can_approve, x.can_return, x.regional_approved_by_name];
  eq(pick(await row(U.regSh, "Шумен")), ["approved_regional", false, false, false, "Регионален"], "регионален: своя одобрен");
  eq(pick(await row(U.trz, "Шумен")), ["approved_regional", false, true, true, "Регионален"], "ТРЗ: чака мен");
  eq(pick(await row(U.trz, "Кърджали")), ["submitted", false, false, false, null], "ТРЗ: Кърджали чака регионалния");
  eq(pick(await row(U.admin, "Кърджали")), ["submitted", true, false, true, null], "admin: Кърджали — стъпка 1");
  eq(pick(await row(U.admin, "Шумен")), ["approved_regional", false, true, true, "Регионален"], "admin: Шумен — стъпка 2");
  // „Промени“ и присъствената — approved_regional е подаден.
  const ch = await call(r, U.regSh, { action: "changes_list", store: "Шумен", month: "2026-11" });
  eq(ch.status, 200, "changes_list на approved_regional");
});

Deno.test("return: коментар задължителен; подаден — регионален / admin; одобрен от регионалния и одобрен — ТРЗ / admin", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const sh = await filled(r, "Шумен", U.regSh);
  await call(r, U.regSh, { action: "submit", store: "Шумен", month: "2026-11", snapshot: snap(sh) });
  const ret = (u: User, store: string, comment?: unknown) => call(r, u, { action: "return", store, month: "2026-11", ...(comment === undefined ? {} : { comment }) });
  eq((await ret(U.trz, "Кърджали")).body.reason, "bad_request", "без коментар");
  eq((await ret(U.trz, "Кърджали", "   ")).body.reason, "bad_request", "празен коментар");
  eq((await ret(U.trz, "Кърджали", "x".repeat(501))).body.reason, "bad_request", "над 500 знака");
  eq((await ret(U.mgrK, "Кърджали", "моля")).body.reason, "forbidden", "manager — не");
  eq((await ret(U.regSh, "Кърджали", "моля")).body.reason, "forbidden_store", "регионален — чужд обект");
  // ТРЗ — подаден (чака регионалния) — не.
  const tj = await ret(U.trz, "Шумен", "моля");
  eq([tj.status, tj.body.message], [403, "Графикът чака одобрението на регионалния — връща го регионалният."], "ТРЗ от подаден — не");
  // Регионалният: подаден — да.
  eq((await ret(U.regSh, "Шумен", "сам си го връщам")).status, 200, "регионален — свой подаден, с коментар");
  await call(r, U.regSh, { action: "submit", store: "Шумен", month: "2026-11", snapshot: snap(sh) });
  // Одобрен от регионалния: регионалният — не; ТРЗ — да.
  await call(r, U.regSh, { action: "approve_regional", month: "2026-11", store: "Шумен" });
  const rj = await ret(U.regSh, "Шумен", "моля");
  eq([rj.status, rj.body.reason, rj.body.message], [403, "forbidden", "Одобреният от регионалния и одобреният график връщат ТРЗ и admin."], "регионален — след своето одобрение не");
  const x1 = await ret(U.trz, "Шумен", "провери Шумен");
  eq([x1.status, x1.body.status], [200, "draft", ], "ТРЗ връща одобрения от регионалния");
  const shm = r.months.filter((m) => m.store_name === "Шумен")[0];
  eq([shm.status, shm.regional_approved_at, shm.regional_approved_by_name, ((shm.snapshot as Record<string, Record<string, unknown>>).reopened).was], ["draft", null, null, "approved_regional"], "стъпка 1 — нулирана");
  // Одобрен (и двете стъпки) — ТРЗ връща с коментар.
  await call(r, U.admin, { action: "approve_regional", month: "2026-11", store: "Кърджали" });
  await call(r, U.admin, { action: "approve", month: "2026-11", store: "Кърджали" });
  const x = await ret(U.trz, "Кърджали", "  Иван на 5.11   — няма смяна  ");
  eq([x.status, x.body.status, x.body.comment], [200, "draft", "Иван на 5.11 — няма смяна"], "ТРЗ връща одобрен; интервалите се свиват");
  const k = r.months.filter((m) => m.store_name === "Кърджали")[0];
  const reo = (k.snapshot as Record<string, Record<string, unknown>>).reopened;
  eq([k.status, k.approved_at, k.approved_by_name, k.regional_approved_at, k.submitted_by, k.return_comment, k.returned_by_name, reo.comment, reo.was, reo.submitted_by_name],
    ["draft", null, null, null, null, "Иван на 5.11 — няма смяна", "ТРЗ", "Иван на 5.11 — няма смяна", "approved", "Управител Кърджали"], "чернова; двете одобрения — нулирани; коментарът — в колоните и в reopened");
  const ra = r.audits.filter((a) => a.event === "grafik_return") as unknown as { details: Record<string, unknown> }[];
  eq([ra.length, ra.filter((q) => q.details.comment === "Иван на 5.11 — няма смяна")[0].details.was_regional_approved_by], [3, "ten.tenev@temax.bg"], "audit grafik_return — и кой беше одобрил регионално");
  // Обектът вижда коментара и може да редактира; ТРЗ — последното подаване с коментара.
  const mg = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([mg.status, mg.can_edit, mg.reopened.comment, mg.reopened.by_name], ["draft", true, "Иван на 5.11 — няма смяна", "ТРЗ"], "обектът: чернова с коментара");
  const t = (await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([t.status, t.reopened.comment, t.can_approve, t.can_return], ["submitted", "Иван на 5.11 — няма смяна", false, false], "ТРЗ: последното подаване, без бутони");
  const ot = (await call(r, U.trz, { action: "overview", month: "2026-11" })).body.stores.filter((s: { store: string }) => s.store === "Кърджали")[0];
  eq([ot.status, ot.reopened.comment, ot.can_approve, ot.can_return, ot.regional_approved_by_name], ["submitted", "Иван на 5.11 — няма смяна", false, false, null], "обзор ТРЗ: върнат — с коментара, без бутони");
  eq((await ret(U.trz, "Кърджали", "пак")).body.reason, "not_submitted", "чернова — не");
  // Новото подаване: лентата изчезва, коментарът се изчиства от колоните — историята е в одита.
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) })).status, 200, "ново подаване");
  const m2 = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([m2.status, m2.reopened, m2.month_row.return_comment, m2.can_approve], ["submitted", null, null, false], "подаден наново: без лента");
  eq((await call(r, U.trz, { action: "approve", month: "2026-11", store: "Кърджали" })).body.results[0].reason, "needs_regional", "ТРЗ — пак чака регионалния");
  eq((await call(r, U.admin, { action: "approve_regional", month: "2026-11", store: "Кърджали" })).body.approved, 1, "стъпка 1 наново");
  eq((await call(r, U.trz, { action: "approve", month: "2026-11", store: "Кърджали" })).body.approved, 1, "и пак може да се одобри");
});

// ── Етап Б: ПИН за графика (27.11.2026) ────────────────────────────────────
const TEO: User = { id: nid(), email: "t.tenev@temax.bg", display_name: "Теодор Тенев", store_name: "Централен офис", role: "admin", is_regional: false, assigned_stores: null, active: true };
function withTeo(r: MemRepo, canReset: boolean) {
  r.users.push(TEO);
  r.access.push({ id: nid(), list: "view", email: TEO.email, note: null, can_reset_pin: canReset });
}
const pinCall = (r: MemRepo, who: User, action: string, f: Record<string, unknown> = {}, opts: { pin?: boolean | string; now?: number } = {}) =>
  call(r, who, { action, ...f }, { pin: false, ...opts });

Deno.test("ПИН: без ключ — me без обекти, всичко друго 401 pin_required, базата непокътната", async () => {
  const r = new MemRepo();
  await filled(r);                                                  // (с ключ — помощникът)
  const me = await pinCall(r, U.mgrK, "me");
  eq([me.status, me.body.unlocked, me.body.stores, me.body.pin.state, me.body.kind], [200, false, [], "none", "manager"], "me без ключ");
  assert(!("pin_token" in me.body), "me без ключ не издава ключ");
  const before = JSON.stringify([r.rows, r.staff, r.months, r.access]);
  const nAud = r.gaudits.length;
  for (const action of ["load_month", "overview", "staff_list", "changes_list", "save_rows", "submit", "staff_save", "access_list", "access_add", "audit_list", "log", "pin_reset", "pin_change", "pin_touch", "admin_get", "nyama_takova"]) {
    const x = await pinCall(r, U.admin, action, { store: "Кърджали", month: "2026-11" });
    eq([x.status, x.body.reason], [401, "pin_required"], action + " без ключ");
  }
  eq(JSON.stringify([r.rows, r.staff, r.months, r.access]), before, "нищо не е записано");
  eq(r.gaudits.length, nAud, "отказите без ключ не се пишат като четене");
});

Deno.test("ПИН: pin_set — формат, лесни, задаване, втори път 409; ключът отваря данните", async () => {
  const r = new MemRepo();
  for (const bad of ["", "abc", "123", "1234567", "12 34", 1234]) eq((await pinCall(r, U.mgrK, "pin_set", { pin: bad })).body.reason, "pin_format", "формат: " + String(bad));
  for (const weak of ["0000", "1111", "1234", "4321", "123456", "98765", "666666"]) eq((await pinCall(r, U.mgrK, "pin_set", { pin: weak })).body.reason, "pin_weak", "лесен: " + weak);
  eq(r.pins[U.mgrK.id], undefined, "нищо не е записано при отказ");
  const s = await pinCall(r, U.mgrK, "pin_set", { pin: " 2580 " });
  eq([s.status, s.body.pin_state, typeof s.body.pin_token, typeof s.body.pin_exp], [200, "set", "string", "number"], "зададен, с ключ");
  eq(r.pins[U.mgrK.id].hash, "h:2580", "записан е хешът (repo.hashPin), не самият ПИН");
  eq((await pinCall(r, U.mgrK, "pin_set", { pin: "3690" })).body.reason, "pin_exists", "втори път — 409, не се презаписва");
  eq(r.pins[U.mgrK.id].hash, "h:2580", "…и хешът е старият");
  eq(r.gaudits.filter((e) => e.event === "grafik_pin_set").length, 1, "grafik_pin_set — в grafik_audit");
  eq(r.audits.filter((e) => e.event.indexOf("pin") >= 0).length, 0, "ПИН събитията НЕ отиват в audit_log (четим с публичния ключ)");
});

Deno.test("ПИН: ключът — за същия човек, същото влизане, 15 мин, подновява се; не е пропуск", async () => {
  const r = new MemRepo();
  const sess = await signSession({ uid: U.mgrK.id, role: "manager", email: U.mgrK.email });
  const t0 = Math.floor(Date.now() / 1000);
  const tok = (await signPinToken(U.mgrK.id, iatOf(sess), t0)).token;
  const lm = (o: { session?: unknown; pin?: string; now?: number }) => call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" }, { session: sess, ...o });
  const ok1 = await lm({ pin: tok, now: t0 + 14 * 60 });
  eq(ok1.status, 200, "след 14 мин — още важи");
  eq(ok1.body.pin_exp, t0 + 14 * 60 + 900, "…и отговорът носи нов ключ за още 15 мин от сега");
  eq((await lm({ pin: ok1.body.pin_token, now: t0 + 28 * 60 })).status, 200, "новият ключ важи след 28 мин от първия (плъзгащ се срок)");
  eq((await lm({ pin: tok, now: t0 + 15 * 60 })).body.reason, "pin_required", "старият — точно на 15-ата минута изтича");
  const other = (await signPinToken(U.sklK.id, iatOf(sess), t0)).token;
  eq((await lm({ pin: other })).body.reason, "pin_required", "чужд ключ (друг uid)");
  const sess2 = await signSession({ uid: U.mgrK.id, role: "manager", email: U.mgrK.email }, t0 + 5);
  eq((await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" }, { session: sess2, pin: tok })).body.reason, "pin_required", "ново влизане → нов ПИН");
  eq((await lm({ pin: tok.split(".")[0] + "." + "A".repeat(43) })).body.reason, "pin_required", "подправен подпис");
  eq((await lm({ pin: sess })).body.reason, "pin_required", "пропускът на портала не е ключ за графика");
  eq((await call(r, null, { action: "me" }, { session: tok })).status, 401, "ключът за графика не е пропуск за портала");
});

Deno.test("ПИН: грешни опити — 5 → 15 мин, 10 поредни → до нулиране; верен нулира брояча", async () => {
  const r = new MemRepo();
  await pinCall(r, U.mgrK, "pin_set", { pin: "2580" });
  const un = (pin: string) => pinCall(r, U.mgrK, "pin_unlock", { pin });
  eq([(await un("1111")).body.left, (await un("1112")).body.left], [4, 3], "остават 4, 3");
  const good = await un("2580");
  eq([good.status, typeof good.body.pin_token, r.pins[U.mgrK.id].fails], [200, "string", 0], "верен → ключ, броячът — 0");
  eq((await un("12")).body.reason, "pin_format", "лош формат…");
  eq(r.pins[U.mgrK.id].fails, 0, "…не изразходва опит");
  for (let i = 1; i <= 4; i++) eq((await un("1111")).body.reason, "pin_wrong", "грешен " + i);
  const fifth = await un("1111");
  eq([fifth.status, fifth.body.reason, typeof fifth.body.locked_until], [423, "pin_locked", "string"], "5-и грешен → заключен за 15 мин");
  const lockedGood = await un("2580");
  eq([lockedGood.status, lockedGood.body.reason, r.pins[U.mgrK.id].fails], [423, "pin_locked", 5], "заключен: и верният не минава и не се брои");
  eq((await pinCall(r, U.mgrK, "me")).body.pin.state, "locked", "me: locked");
  r.pins[U.mgrK.id].locked_until = new Date(Date.now() - 1000).toISOString();     // минали са 15 мин
  for (let i = 6; i <= 9; i++) { const x = await un("1111"); eq([x.status, x.body.left], [403, 10 - i], "грешен " + i + " — остават " + (10 - i)); }
  const tenth = await un("1111");
  eq([tenth.status, tenth.body.reason], [423, "pin_blocked"], "10-и поред → заключен до нулиране");
  eq((await un("2580")).body.reason, "pin_blocked", "и верният — не");
  eq((await pinCall(r, U.mgrK, "me")).body.pin.state, "blocked", "me: blocked");
  eq(r.gaudits.filter((e) => e.event === "grafik_pin_fail" && e.success === false).length, 12, "всеки изразходван грешен опит — в одита (2 + 4 + 1 + 4 + 1)");
  // Нулиране от admin → задава нов.
  const rs = await call(r, U.admin, { action: "pin_reset", user_id: U.mgrK.id });
  eq([rs.status, rs.body.reset, rs.body.email], [200, true, "tencho.tenev13@gmail.com"], "admin нулира");
  eq((await pinCall(r, U.mgrK, "me")).body.pin.state, "none", "след нулиране — няма ПИН");
  eq((await pinCall(r, U.mgrK, "pin_set", { pin: "3690" })).status, 200, "задава нов");
  eq((await un("3690")).status, 200, "новият работи");
});

Deno.test("ПИН: pin_reset — admin (edit) и упълномощеният view; другите не; себе си — не", async () => {
  const r = new MemRepo();
  withTeo(r, false);
  r.pins[U.mgrK.id] = { hash: "h:2580", fails: 0, locked_until: null, blocked: false };
  const rs = (who: User, uid: unknown) => call(r, who, { action: "pin_reset", user_id: uid });
  eq((await rs(U.mgrK, U.sklK.id)).status, 403, "manager — не");
  eq((await rs(U.trz, U.mgrK.id)).status, 403, "ТРЗ — не");
  eq((await rs(U.regSh, U.mgrK.id)).status, 403, "регионален — не");
  eq((await rs(TEO, U.mgrK.id)).status, 403, "Теодор без can_reset_pin — не");
  r.access.filter((a) => a.email === TEO.email)[0].can_reset_pin = true;
  eq((await rs(TEO, U.mgrK.id)).body.reset, true, "Теодор с can_reset_pin — да (въпреки view)");
  eq((await rs(TEO, U.mgrK.id)).body.reset, false, "втори път — нямаше ПИН (200, reset false)");
  eq((await rs(TEO, TEO.id)).body.reason, "self", "себе си — не");
  eq((await rs(U.admin, U.admin.id)).body.reason, "self", "admin себе си — не");
  eq((await rs(U.admin, "не-uuid")).body.reason, "bad_request", "лош id");
  eq((await rs(U.admin, "99999999-0000-4000-8000-000000000000")).status, 404, "няма такъв");
  // Admin с роля „view“ не нулира (ролята в графика има предимство).
  r.access = r.access.filter((a) => a.email !== U.admin.email).concat([{ id: nid(), list: "view", email: U.admin.email, note: null }]);
  eq((await rs(U.admin, U.mgrK.id)).status, 403, "admin с view — не");
  eq(r.gaudits.filter((e) => e.event === "grafik_pin_reset").map((e) => (e.details as { email: string }).email), ["tencho.tenev13@gmail.com", "tencho.tenev13@gmail.com"], "одит — кого е нулирал");
});

Deno.test("ПИН: pin_change — сегашният се проверява (и се брои), новият — формат и не същият", async () => {
  const r = new MemRepo();
  r.pins[U.mgrK.id] = { hash: "h:2580", fails: 0, locked_until: null, blocked: false };
  const ch = (old: string, pin: string) => call(r, U.mgrK, { action: "pin_change", old, pin });
  eq((await ch("2580", "2580")).body.reason, "pin_same", "същият");
  eq((await ch("2580", "1234")).body.reason, "pin_weak", "лесен");
  eq((await ch("9999", "3690")).body.reason, "pin_wrong", "грешен сегашен");
  eq(r.pins[U.mgrK.id].fails, 1, "…и е изразходван опит");
  eq((await ch("2580", "3690")).status, 200, "сменен");
  eq([r.pins[U.mgrK.id].hash, r.pins[U.mgrK.id].fails], ["h:3690", 0], "новият хеш, броячът — 0");
  eq((await pinCall(r, U.mgrK, "pin_unlock", { pin: "2580" })).body.reason, "pin_wrong", "старият вече не отключва");
});

Deno.test("ПИН: access_list носи състоянието; Теодор (view + can_reset_pin) го вижда, но не пише", async () => {
  const r = new MemRepo();
  withTeo(r, true);
  r.pins[U.mgrK.id] = { hash: "h:2580", fails: 10, locked_until: null, blocked: true };
  r.pins[U.sklK.id] = { hash: "h:2580", fails: 5, locked_until: new Date(Date.now() + 600000).toISOString(), blocked: false };
  r.pins[U.regSh.id] = { hash: "h:2580", fails: 0, locked_until: null, blocked: false };
  const l = await call(r, TEO, { action: "access_list" });
  const st: Record<string, string> = {};
  (l.body.pins as { email: string; state: string }[]).forEach((p) => { st[p.email] = p.state; });
  eq([l.status, st["tencho.tenev13@gmail.com"], st["sklad.k@temax.bg"], st["t.ivanova@temax.bg"]], [200, "blocked", "locked", "set"], "състоянията");
  assert(!JSON.stringify(l.body).includes("h:2580"), "хешът не излиза");
  const me = (await call(r, TEO, { action: "me" })).body;
  eq([me.kind, me.can_admin, me.can_reset_pin], ["view", false, true], "me: view, без admin, може да нулира");
  for (const action of ["access_add", "access_set", "access_remove", "admin_get", "audit_list"]) {
    eq((await call(r, TEO, { action, role: "edit", email: "x@temax.bg", id: r.access[0].id })).status, 403, action + " — не");
  }
});

// ── Етап В: одит и на четенето (27.11.2026) ───────────────────────────────────
Deno.test("одит на четенето: кой, роля, обект, месец; веднъж на 10 мин; отказаното — също", async () => {
  const r = new MemRepo();
  const t0 = Math.floor(Date.now() / 1000 / 600) * 600 + 30;   // началото на 10-минутка — без да падне на границата
  const lm = (who: User, store: string, month = "2026-11", now = t0) => call(r, who, { action: "load_month", store, month }, { now });
  await lm(U.mgrK, "Кърджали");
  await lm(U.mgrK, "Кърджали", "2026-11", t0 + 60);
  const v = r.gaudits.filter((e) => e.event === "grafik_view_month");
  eq(v.length, 1, "същото до 10 мин — един ред");
  eq([v[0].user_email, v[0].user_role, v[0].grafik_kind, v[0].store_name, v[0].month, v[0].success], ["tencho.tenev13@gmail.com", "manager", "manager", "Кърджали", "2026-11", true], "полетата");
  assert(v[0].details === null, "без съдържание (details null)");
  await lm(U.mgrK, "Кърджали", "2026-12", t0 + 60);
  await lm(U.mgrK, "Кърджали", "2026-11", t0 + 700);
  eq(r.gaudits.filter((e) => e.event === "grafik_view_month").length, 3, "друг месец и след 10 мин — нови редове");
  const deny = await lm(U.mgrK, "Шумен");
  eq(deny.status, 403, "чужд обект — отказ");
  const d = r.gaudits.filter((e) => e.event === "grafik_view_month" && !e.success);
  eq([d.length, d[0].store_name, (d[0].details as { reason: string }).reason, d[0].dedup_key], [1, "Шумен", "forbidden_store", null], "отказаното — записано, без съвпадение");
  await call(r, U.admin, { action: "overview", month: "2026-11" });
  await call(r, U.admin, { action: "staff_list", store: "Раднево" });
  const ev = r.gaudits.map((e) => e.event);
  assert(ev.indexOf("grafik_view_overview") >= 0 && ev.indexOf("grafik_view_staff") >= 0, "обзор и персонал — в одита: " + ev.join(","));
  await call(r, U.admin, { action: "me" });
  assert(r.gaudits.every((e) => e.event !== "grafik_me"), "me (при влизане в портала) не се брои за отваряне");
});

Deno.test("одит: печат / файл (log) и промените — и в grafik_audit с месеца", async () => {
  const r = new MemRepo();
  eq((await call(r, U.mgrK, { action: "log", what: "export_trz", store: "Кърджали", month: "2026-11" })).status, 200, "log");
  eq((await call(r, U.mgrK, { action: "log", what: "print_grafik", store: "Кърджали", month: "2026-11" })).status, 200, "log печат");
  eq((await call(r, U.mgrK, { action: "log", what: "rm -rf", store: "Кърджали", month: "2026-11" })).body.reason, "bad_request", "непознато");
  eq((await call(r, U.mgrK, { action: "log", what: "export_trz", store: "Шумен", month: "2026-11" })).status, 403, "чужд обект");
  const x = r.gaudits.filter((e) => e.event === "grafik_export_trz")[0];
  eq([x.store_name, x.month, x.grafik_kind], ["Кърджали", "2026-11", "manager"], "файлът за ТРЗ — кой, обект, месец");
  assert(r.gaudits.some((e) => e.event === "grafik_print"), "печатът");
  await submittedK(r);
  const s = r.gaudits.filter((e) => e.event === "grafik_submit")[0];
  eq([!!s, s && s.month, s && s.store_name, r.audits.some((e) => e.event === "grafik_submit")], [true, "2026-11", "Кърджали", true], "подаването — и в двата одита");
});

Deno.test("audit_list: само admin (edit); филтри; дни 1–90", async () => {
  const r = new MemRepo();
  await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" });
  await call(r, U.regSh, { action: "load_month", store: "Шумен", month: "2026-11" });
  for (const u of [U.mgrK, U.trz, U.regSh]) eq((await call(r, u, { action: "audit_list" })).status, 403, "не-admin — " + u.email);
  const all = (await call(r, U.admin, { action: "audit_list" })).body;
  eq([all.days, all.rows.length >= 2], [30, true], "по подразбиране 30 дни");
  const byE = (await call(r, U.admin, { action: "audit_list", email: " T.Ivanova@temax.bg " })).body.rows;
  eq(byE.map((e: GAuditEntry) => e.store_name), ["Шумен"], "по имейл (малки букви)");
  const byS = (await call(r, U.admin, { action: "audit_list", store: "Кърджали" })).body.rows;
  eq(byS.map((e: GAuditEntry) => e.user_email), ["tencho.tenev13@gmail.com"], "по обект");
  eq((await call(r, U.admin, { action: "audit_list", days: 500 })).body.days, 30, "извън 1–90 → 30");
  eq((await call(r, U.admin, { action: "audit_list", days: 7 })).body.days, 7, "7 дни");
});

// ── Пакет 1 (27.11.2026) ──────────────────────────────────────────────────────
Deno.test("т.6 „К“ в „Промени“: обектът е задължителен, от списъка, не своят; записва се и в одита", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const k = (f: Record<string, unknown>) => chg(r, U.mgrK, { staff_id: ids[0], day: 5, actual: "К", reason: "заповед 12", ...f });
  const k0 = (await k({})).body, k1 = (await k({ trip_store: "  " })).body;
  eq([k0.reason, /избери обекта/.test(k0.message)], ["trip_store", true], "без обект — 400, „избери обекта“");
  eq([k1.reason, /избери обекта/.test(k1.message)], ["trip_store", true], "празен — 400, „избери обекта“");
  eq((await k({ trip_store: "Нямаго" })).body.reason, "trip_store", "непознат обект — 400");
  eq((await k({ trip_store: "Кърджали" })).body.reason, "trip_store", "своят обект — 400");
  eq(r.changes.length, 0, "нищо не е записано");
  const ok = await k({ trip_store: " Шумен " });
  eq([ok.status, ok.body.row.actual, ok.body.row.trip_store], [200, "К", "Шумен"], "К с обект — записан (без интервали)");
  const a = r.gaudits.filter((e) => e.event === "grafik_change_create").slice(-1)[0];
  eq((a.details as { trip_store: string }).trip_store, "Шумен", "обектът — в одита");
  // Смяна от К на Б — обектът пада (иначе ограничението в базата отказва).
  const upd = await chg(r, U.mgrK, { id: ok.body.row.id, staff_id: ids[0], day: 5, actual: "Б", reason: "болничен", trip_store: "Шумен" });
  eq([upd.status, upd.body.row.actual, upd.body.row.trip_store], [200, "Б", null], "Б с подаден обект → обектът е null");
});

// 30.12.2026 (отговор на ТРЗ, решение на Тенчо; отменя 16.12): „К“ в официалния е обикновената смяна по договора — затова
// иска нея, а не ред „К“ в настройката.
Deno.test("т.6 „К“ — изисква обикновената смяна за договора, не ред „К“ (30.12.2026)", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  r.admin.grafik_letter_map = r.admin.grafik_letter_map.filter((l) => l.letter !== "П");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 5, actual: "К", reason: "x", trip_store: "Шумен" })).body.reason, "letter_contract", "без „П“ за договора — 400");
});

// „К“ при договор без ред за „К“ (4 ч.) — приема се; в официалния е смяната за 4 ч. (30.12.2026).
Deno.test("„К“ при 4 ч. без ред за „К“ за договора → приема се (смяната за 4 ч.)", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  (r.months[0].snapshot as { rows: Record<string, unknown>[] }).rows[1].hours_per_day = 4;
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, letter: "П", day_kind: "З1", code: "Д5/1", hours_per_day: 4, valid_from: null, valid_to: null });
  eq(r.admin.grafik_letter_map.some((l) => l.letter === "К" && +(l.hours_per_day as number) === 4), false, "в настройката няма „К“ за 4 ч.");
  const x = await chg(r, U.mgrK, { staff_id: ids[1], day: 5, actual: "К", reason: "x", trip_store: "Шумен" });
  eq(x.status, 200, "4 ч., „К“ → може: " + JSON.stringify(x.body));
});

Deno.test("т.4 activeInMonth: целият месец Б / НО / майчинство → не; частично, отпуск, празен → да", () => {
  const S = "2026-11-01", D = 30, none = {};
  const fill = (v: string, n = 30) => new Array(n).fill(v);
  eq(activeInMonth({}, fill("Б"), none, S, D), false, "целият месец Б");
  eq(activeInMonth({}, fill("НО"), none, S, D), false, "целият месец НО");
  const bWithRest = fill("Б"); bWithRest[6] = ""; bWithRest[13] = "";
  eq(activeInMonth({}, bWithRest, none, S, D), false, "Б с почивки между тях");
  const part = fill("Б"); part[2] = "П"; part[3] = "ЛД";
  eq(activeInMonth({}, part, none, S, D), true, "Б 28 дни + 2 смени → активен");
  eq(activeInMonth({}, fill("О"), none, S, D), true, "целият месец платен отпуск → активен");
  eq(activeInMonth({}, fill("О4"), none, S, D), true, "О4 → активен");
  eq(activeInMonth({}, fill(""), none, S, D), true, "празен ред → активен (той е „извън нормата“)");
  eq(activeInMonth({}, fill("4"), none, S, D), true, "свободни часове → активен");
  eq(activeInMonth({}, fill("К"), none, S, D), true, "командировка → активен");
  const maj: Record<number, string> = {}; for (let d = 1; d <= 30; d++) maj[d] = "Майч";
  eq(activeInMonth({}, fill("П"), maj, S, D), false, "промени „Майч“ за всеки ден бият графика");
  eq(activeInMonth({}, fill("Б"), { 10: "ЛД" }, S, D), true, "промяна ЛД в един ден → активен");
  eq(activeInMonth({}, fill("Б"), { 10: "Н" }, S, D), false, "промяна Н (неплатен) → пак не");
  // Дните извън назначаването не се броят.
  const late = fill("П"); for (let i = 15; i < 30; i++) late[i] = "Б";
  eq(activeInMonth({ hired_on: "2026-11-16" }, late, none, S, D), false, "назначен на 16-и, оттогава само Б");
  eq(activeInMonth({ left_on: "2026-11-15" }, late, none, S, D), true, "напуснал на 15-и, дотогава П");
});

Deno.test("т.4 overview: „Активни“ до „Служители“; ТРЗ — същите числа (08.12); без график — всички", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(new Array(30).fill("Б")) }, { staff_id: ids[1], letters: L30(["П"]) }] });
  const k = ((await call(r, U.admin, { action: "overview", month: "2026-11" })).body.stores as { store: string; staff: number; active: number | null }[]);
  const ks = k.filter((s) => s.store === "Кърджали")[0], sh = k.filter((s) => s.store === "Шумен")[0];
  eq([ks.staff, ks.active], [2, 1], "Кърджали: 2 служители, 1 активен (другият — целия месец Б)");
  eq([sh.staff, sh.active], [1, 1], "Шумен без график — всички активни");
  const t = ((await call(r, U.trz, { action: "overview", month: "2026-11" })).body.stores as { store: string; staff: number; active: number | null }[]);
  eq(t.map((s) => [s.store, s.staff, s.active]), k.map((s) => [s.store, s.staff, s.active]), "ТРЗ — същите „Служители“ / „Активни“ като admin (черновата Кърджали: 2 / 1)");
});

Deno.test("т.7 „↩ Върни с коментар“ → писмо до потребителите на обекта с роля; без текста на коментара", async () => {
  const r = new MemRepo();
  await submittedK(r);
  // Кърджали: mgrK (beta) и sklK (beta) — получават; outside (Кърджали, без роля) и off (неактивен) — не.
  await call(r, U.admin, { action: "approve_regional", store: "Кърджали", month: "2026-11" });   // две одобрения: ТРЗ връща след регионалния
  r.mails.length = 0; r.pushes.length = 0;   // известието до ТРЗ (18.12.2026) — тук се гледа само писмото при връщане
  const ret = await call(r, U.trz, { action: "return", store: "Кърджали", month: "2026-11", comment: "Иван Иванов е с 8 ч. в повече" });
  eq([ret.status, ret.body.mail], [200, { to: 2, ok: true }], "върнат; писмо до двама");
  const m = r.mails[0];
  eq(m.to.slice().sort(), ["sklad.k@temax.bg", "tencho.tenev13@gmail.com"], "само активните на обекта с роля");
  assert(/Кърджали/.test(m.subject) && /ноември 2026/.test(m.subject), "темата — обект и месец: " + m.subject);
  assert(!/Иван|8 ч/.test(m.subject + m.html + plainOf(m.html)), "текстът на коментара (имена) НЕ е в писмото — нито в текстовата версия (27.11, потвърдено 23.12.2026)");
  eq(mailRows(m.html), [["Кърджали", "ноември 2026 г.", U.trz.display_name, mailWhen(r.months[0].returned_at!), "2"]], "редът: обект, месец, кой върна, кога, хора от снимката");
  const a = r.gaudits.filter((e) => e.event === "grafik_return_mail")[0];
  eq([a.success, (a.details as { to: number }).to], [true, 2], "одит — брой получатели, без адресите");
});

Deno.test("т.7 писмото: без получатели — нищо; паднало — връщането остава, одит неуспешен; reopen — без писмо", async () => {
  const r = new MemRepo();
  await submittedK(r);
  r.access = r.access.filter((a) => a.email !== "tencho.tenev13@gmail.com" && a.email !== "sklad.k@temax.bg");
  await call(r, U.admin, { action: "approve_regional", store: "Кърджали", month: "2026-11" });   // две одобрения: ТРЗ връща след регионалния
  r.mails.length = 0; r.pushes.length = 0;   // известието до ТРЗ (18.12.2026) — тук се гледа само писмото при връщане
  const ret = await call(r, U.trz, { action: "return", store: "Кърджали", month: "2026-11", comment: "поправи" });
  eq([ret.status, ret.body.mail, r.mails.length], [200, { to: 0, ok: true }, 0], "никой с роля → без писмо");
  const r2 = new MemRepo();
  await submittedK(r2);
  r2.mailOk = false;
  await call(r2, U.admin, { action: "approve_regional", store: "Кърджали", month: "2026-11" });   // две одобрения: ТРЗ връща след регионалния
  r2.mails.length = 0; r2.pushes.length = 0;   // известието до ТРЗ (18.12.2026) — тук се гледа само писмото при връщане
  const ret2 = await call(r2, U.trz, { action: "return", store: "Кърджали", month: "2026-11", comment: "поправи" });
  eq([ret2.status, ret2.body.status, ret2.body.mail.ok, r2.months[0].status], [200, "draft", false, "draft"], "resend-email пада → графикът пак е върнат");
  eq(r2.gaudits.filter((e) => e.event === "grafik_return_mail")[0].success, false, "одит — неуспешно");
  const r3 = new MemRepo();
  await submittedK(r3);
  await call(r3, U.admin, { action: "reopen", store: "Кърджали", month: "2026-11" });
  eq(r3.mails.length, 0, "„↩ Върни в чернова“ (без коментар) — без писмо");
});

Deno.test("писмото при връщане — и до регионалния на обекта с роля (03.12.2026)", async () => {
  const r = new MemRepo();
  await submittedK(r);
  const reg = (email: string, stores: string[], active = true): User => ({ id: nid(), email, display_name: "Рег " + email, store_name: "Централен офис", role: "accounting", is_regional: true, assigned_stores: stores, active });
  r.users.push(reg("reg.k@temax.bg", ["Кърджали", "Шумен"]), reg("reg.norole@temax.bg", ["Кърджали"]), reg("reg.other@temax.bg", ["Шумен"]), reg("reg.off@temax.bg", ["Кърджали"], false));
  ["reg.k@temax.bg", "reg.other@temax.bg", "reg.off@temax.bg"].forEach((email) => r.access.push({ id: nid(), list: "edit", email, note: null } as AccessRow));
  await call(r, U.admin, { action: "approve_regional", store: "Кърджали", month: "2026-11" });   // две одобрения: ТРЗ връща след регионалния
  r.mails.length = 0; r.pushes.length = 0;   // известието до ТРЗ (18.12.2026) — тук се гледа само писмото при връщане
  const ret = await call(r, U.trz, { action: "return", store: "Кърджали", month: "2026-11", comment: "поправи" });
  eq(ret.body.mail, { to: 3, ok: true }, "двамата на обекта + регионалният на Кърджали");
  eq(r.mails[0].to.slice().sort(), ["reg.k@temax.bg", "sklad.k@temax.bg", "tencho.tenev13@gmail.com"], "без регионален без роля, на друг обект или неактивен");
  // Регионалният, който сам връща, не получава писмо.
  const r2 = new MemRepo();
  await submittedK(r2);
  const me = reg("reg.k@temax.bg", ["Кърджали"]);
  r2.users.push(me); r2.access.push({ id: nid(), list: "edit", email: me.email, note: null } as AccessRow);
  eq((await call(r2, me, { action: "return", store: "Кърджали", month: "2026-11", comment: "поправи" })).status, 200, "регионалният връща подаден");
  assert(r2.mails[0].to.indexOf("reg.k@temax.bg") < 0, "без този, който връща");
});

// Редовете на таблицата в писмото (без заглавния), клетките като текст.
function mailRows(html: string): string[][] {
  const t = html.slice(html.indexOf("<table"), html.indexOf("</table>"));
  return t.split("</tr>").slice(1, -1).map((r) => r.split("</td>").slice(0, -1).map((c) => c.replace(/<[^>]+>/g, "")));
}
// ── Известия при подаване / одобрение от регионалния (решение на Тенчо 18.12.2026) ──
const nRegs = (r: MemRepo) => {
  const reg = (email: string, stores: string[], name: string, active = true, role: string = "accounting"): User => ({ id: nid(), email, display_name: name, store_name: "Централен офис", role, is_regional: true, assigned_stores: stores, active });
  r.users.push(reg("reg.k@temax.bg", ["Кърджали", "Шумен"], "Рег Кърджали"), reg("reg.norole@temax.bg", ["Кърджали"], "Рег без роля"),
    reg("reg.view@temax.bg", ["Кърджали"], "Рег view"), reg("reg.other@temax.bg", ["Шумен"], "Рег Шумен"), reg("reg.off@temax.bg", ["Кърджали"], "Рег неактивен", false));
  ["reg.k@temax.bg", "reg.other@temax.bg", "reg.off@temax.bg"].forEach((email) => r.access.push({ id: nid(), list: "edit", email, note: null } as AccessRow));
  r.access.push({ id: nid(), list: "view", email: "reg.view@temax.bg", note: null } as AccessRow);
};
// Хората на ТРЗ (22.12.2026): роля trz, assigned_stores = обектите, за които отговарят.
const trzPeople = (r: MemRepo) => {
  const p = (email: string, name: string, stores: string[] | null, active = true, access = true) => {
    r.users.push({ id: nid(), email, display_name: name, store_name: "Централен офис", role: "trz", is_regional: false, assigned_stores: stores, active });
    if (access) r.access.push({ id: nid(), list: "trz", email, note: null } as AccessRow);
  };
  p("trz.k@temax.bg", "ТРЗ Кърджали", ["Кърджали"]);
  p("trz.dve@temax.bg", "ТРЗ две", ["Шумен", "Кърджали"]);
  p("trz.drug@temax.bg", "ТРЗ друг обект", ["Раднево"]);
  p("trz.bez@temax.bg", "ТРЗ без обекти", null);
  p("trz.prazno@temax.bg", "ТРЗ празен списък", []);
  p("trz.off@temax.bg", "ТРЗ неактивна", ["Кърджали", "Шумен"], false);
  p("trz.bezpravo@temax.bg", "ТРЗ без право", ["Кърджали", "Шумен"], true, false);
};
// имейл → брой писма
const mailsOf = (r: MemRepo) => { const o: Record<string, number> = {}; r.mails.flatMap((m) => m.to).sort().forEach((e) => { o[e] = (o[e] || 0) + 1; }); return o; };
const nAudit = (r: MemRepo, ev: string) => r.gaudits.filter((e) => e.event === ev);

Deno.test("известие при „📤 Подай“: само регионалният на обекта с роля edit; без admin, без изпращача; имейл + push", async () => {
  const r = new MemRepo();
  nRegs(r);
  await submittedK(r);
  const sub = r.gaudits.filter((e) => e.event === "grafik_submit_notify");
  eq(sub.length, 1, "един одит за подаването");
  eq([sub[0].success, (sub[0].details as { to: number }).to, sub[0].store_name, sub[0].month], [true, 1, "Кърджали", "2026-11"], "одит: 1 получател, успешно; обект и месец в колоните");
  eq(r.mails.length, 1, "едно писмо");
  eq(r.mails[0].to, ["reg.k@temax.bg"], "само регионалният на Кърджали с роля edit (не: без роля, view, друг обект, неактивен, admin, ТРЗ)");
  assert(/Кърджали/.test(r.mails[0].subject) && /ноември 2026/.test(r.mails[0].subject), "темата — обект и месец: " + r.mails[0].subject);
  eq(mailRows(r.mails[0].html), [["Кърджали", "ноември 2026 г.", "Управител Кърджали", mailWhen(r.months[0].submitted_at!), "2"]], "редът: обект, месец, кой подаде, кога, хора от снимката");
  eq(r.pushes.length, 1, "едно известие в портала");
  eq(r.pushes[0].names, ["Рег Кърджали"], "push — по името на регионалния");
  assert(r.mails[0].to.indexOf("ten.tenev@temax.bg") < 0 && r.mails[0].to.indexOf("trz@temax.bg") < 0, "admin и ТРЗ — не");
});

Deno.test("известие при „📤 Подай“: регионалният подава сам — не пише на себе си; 0 получатели → одит to:0 и отговор", async () => {
  const r = new MemRepo();
  await submittedK(r);   // Кърджали без регионален в MemRepo
  const a = nAudit(r, "grafik_submit_notify")[0];
  eq([a.success, (a.details as { to: number }).to, r.mails.length, r.pushes.length], [true, 0, 0, 0], "0 получатели: одит to:0, нищо не тръгва");
  const r2 = new MemRepo();
  const me = regK(r2);
  const ids = kStaff(r2);
  await call(r2, me, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["", "П", "П"]) }, { staff_id: ids[1], letters: L30(["", "О", "", "НО"]) }] });
  const res = await call(r2, me, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) });
  eq([res.status, res.body.notify], [200, { to: 0, mail: false, push: false, ok: true }], "регионалният подава сам → 0 получатели, не на себе си");
});

Deno.test("известие при „📤 Подай“: паднало изпращане — подаден остава, одит success=false, отговорът казва", async () => {
  for (const which of ["mail", "push"]) {
    const r = new MemRepo();
    nRegs(r);
    if (which === "mail") r.mailOk = false; else r.pushOk = false;
    const ids = kStaff(r);
    await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["", "П", "П"]) }, { staff_id: ids[1], letters: L30(["", "О", "", "НО"]) }] });
    const res = await sub(r, snap(ids));
    eq([res.status, res.body.status, r.months[0].status], [200, "submitted", "submitted"], which + " пада → пак подаден");
    eq([res.body.notify.ok, res.body.notify.to, res.body.notify[which]], [false, 1, false], which + " пада → отговорът казва");
    eq(nAudit(r, "grafik_submit_notify")[0].success, false, which + " пада → одит неуспешен");
  }
  // repo гърми (напр. users) — подаването пак минава.
  const r = new MemRepo();
  r.regionalUsers = () => Promise.reject(new Error("users пада"));
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["", "П", "П"]) }, { staff_id: ids[1], letters: L30(["", "О", "", "НО"]) }] });
  const res = await sub(r, snap(ids));
  eq([res.status, res.body.notify.ok, nAudit(r, "grafik_submit_notify")[0].success], [200, false, false], "грешка при получателите → подаден, ok:false, одит неуспешен");
});

Deno.test("известие при „✔ Одобри работния“: trz@ за всички + отговорната за обекта; ЕДНО писмо на получател; нищо одобрено → без известие", async () => {
  const r = new MemRepo();
  nRegs(r);
  trzPeople(r);
  await submittedK(r);
  // Шумен — също подаден (директно в паметта; подаването му не е предмет тук).
  r.months.push({ ...r.months[0], id: nid(), store_name: "Шумен" });
  r.mails.length = 0; r.pushes.length = 0;
  const reg = r.users.filter((u) => u.email === "reg.k@temax.bg")[0];
  const res = await call(r, reg, { action: "approve_regional", stores: ["Кърджали", "Шумен", "Раднево"], month: "2026-11" });
  eq([res.status, res.body.approved], [200, 2], "две одобрени, Раднево — не е негов");
  eq(mailsOf(r), { "trz.dve@temax.bg": 1, "trz.k@temax.bg": 1, "trz@temax.bg": 1 }, "по ЕДНО писмо: общият, отговорната за двата, отговорната за Кърджали; без тази без обекти, на друг обект, неактивната, без право в графика");
  eq(r.mails.length, 2, "еднакъв списък обекти → общо писмо; различен → отделно");
  eq(r.mails[0].to.slice().sort(), ["trz.dve@temax.bg", "trz@temax.bg"], "двата обекта — общият и отговорната за двата");
  eq(r.mails[1].to, ["trz.k@temax.bg"], "само Кърджали — нейната");
  eq(mailRows(r.mails[1].html).map((x) => x[0]), ["Кърджали"], "отговорната за Кърджали — един ред");
  assert(r.mails[1].html.indexOf("Шумен") < 0 && r.mails[1].subject.indexOf("Кърджали") >= 0, "в писмото ѝ — само нейният обект: " + r.mails[1].subject);
  eq(mailRows(r.mails[0].html), ["Кърджали", "Шумен"].map((n) => [n, "ноември 2026 г.", "Рег Кърджали", mailWhen(r.months.filter((x) => x.store_name === n)[0].regional_approved_at!), "2"]), "по един ред на одобрен обект (без Раднево)");
  assert(r.mails[0].html.indexOf("Рег Кърджали") >= 0 && /2 обекта/.test(r.mails[0].subject), "кой одобри, брой в темата: " + r.mails[0].subject);
  eq(r.pushes.map((p) => p.names.slice().sort()), [["ТРЗ", "ТРЗ две"], ["ТРЗ Кърджали"]], "известието в портала — същите хора");
  const a = nAudit(r, "grafik_approve_regional_notify");
  eq([a.length, a[0].success, (a[0].details as { to: number }).to, (a[0].details as { stores: string[] }).stores, a[0].store_name, a[0].month], [1, true, 3, ["Кърджали", "Шумен"], null, "2026-11"], "един одит, трима получатели; много обекти — без обект в колоната");
  eq(res.body.notify, { to: 3, mail: true, push: true, ok: true }, "отговорът");
  // Повторно — нищо не е одобрено → без известие.
  const again = await call(r, reg, { action: "approve_regional", stores: ["Кърджали"], month: "2026-11" });
  eq([again.body.approved, again.body.notify, r.mails.length], [0, undefined, 2], "нищо одобрено → без известие");
});

Deno.test("известие при „✔ Одобри работния“, един обект: trz@ + отговорната; trz@ неактивен / без право → само отговорната", async () => {
  const run = async (prep: (r: MemRepo) => void) => {
    const r = new MemRepo();
    trzPeople(r); prep(r);
    await submittedK(r);
    r.mails.length = 0; r.pushes.length = 0;
    const res = await call(r, U.admin, { action: "approve_regional", store: "Кърджали", month: "2026-11" });
    eq(res.body.approved, 1, "одобрен");
    return { sent: mailsOf(r), n: r.mails.length, to: res.body.notify.to };
  };
  eq(await run(() => {}), { sent: { "trz.dve@temax.bg": 1, "trz.k@temax.bg": 1, "trz@temax.bg": 1 }, n: 1, to: 3 }, "един обект → едно общо писмо");
  eq(await run((r) => { r.users = r.users.map((u) => u.email === "trz@temax.bg" ? { ...u, active: false } : u); }),
    { sent: { "trz.dve@temax.bg": 1, "trz.k@temax.bg": 1 }, n: 1, to: 2 }, "trz@ неактивен → не получава");
  eq(await run((r) => { r.access = r.access.filter((a) => a.email !== "trz@temax.bg"); }),
    { sent: { "trz.dve@temax.bg": 1, "trz.k@temax.bg": 1 }, n: 1, to: 2 }, "trz@ без право trz → не получава");
  eq(await run((r) => { r.users = r.users.filter((u) => ["trz.k@temax.bg", "trz.dve@temax.bg"].indexOf(u.email) < 0); }),
    { sent: { "trz@temax.bg": 1 }, n: 1, to: 1 }, "никой не отговаря за обекта → само trz@");
});

Deno.test("известие при „✔ Одобри работния“: преди него ТРЗ не получава нищо; паднало → одобрен остава, ok:false; 0 ТРЗ → to:0", async () => {
  const r = new MemRepo();
  nRegs(r);
  await submittedK(r);
  assert(r.mails.every((m) => m.to.indexOf("trz@temax.bg") < 0) && r.pushes.every((p) => p.names.indexOf("ТРЗ") < 0), "при подаване ТРЗ — нищо");
  r.mailOk = false;
  const res = await call(r, U.admin, { action: "approve_regional", store: "Кърджали", month: "2026-11" });
  eq([res.status, res.body.approved, r.months[0].status, res.body.notify.ok], [200, 1, "approved_regional", false], "писмото пада → пак одобрен, ok:false");
  eq(nAudit(r, "grafik_approve_regional_notify")[0].success, false, "одит неуспешен");
  const r2 = new MemRepo();
  await submittedK(r2);
  r2.access = r2.access.filter((a) => a.list !== "trz");
  const res2 = await call(r2, U.admin, { action: "approve_regional", store: "Кърджали", month: "2026-11" });
  eq([res2.body.notify, (nAudit(r2, "grafik_approve_regional_notify")[0].details as { to: number }).to], [{ to: 0, mail: false, push: false, ok: true }, 0], "без ТРЗ → to:0");
});

// ── Окончателно одобрение от ТРЗ и допълнителните получатели (решение на Тенчо 23.12.2026) ──
const addExtra = (r: MemRepo, email: string, ...stores: string[]) => stores.forEach((store_name) => r.extra.push({ id: nid(), email, store_name }));
const person = (r: MemRepo, email: string, name: string, o: Partial<User> = {}) => { const u: User = { id: nid(), email, display_name: name, store_name: "Централен офис", role: "accounting", is_regional: false, assigned_stores: null, active: true, ...o }; r.users.push(u); return u; };
const grant = (r: MemRepo, email: string, list: AccessRow["list"]) => { r.access.push({ id: nid(), list, email, note: null }); };
// Кърджали и Шумен — одобрени от регионалния, чакат ТРЗ; писмата дотук — изчистени.
async function waitTrz(r: MemRepo) {
  await submittedK(r);
  Object.assign(r.months[0], { status: "approved_regional" });
  r.months.push({ ...r.months[0], id: nid(), store_name: "Шумен" });
  r.mails.length = 0; r.pushes.length = 0;
}

Deno.test("известие при одобрение от ТРЗ: управителите с роля в графика + регионалният + допълнителният; имейл, push, одит", async () => {
  const r = new MemRepo();
  nRegs(r);
  person(r, "dop@temax.bg", "Допълнителен");
  addExtra(r, "dop@temax.bg", "Кърджали");
  person(r, "mgr.view@temax.bg", "Управител с view", { store_name: "Кърджали", role: "manager" }); grant(r, "mgr.view@temax.bg", "view");
  person(r, "drug.dop@temax.bg", "Друг допълнителен"); addExtra(r, "drug.dop@temax.bg", "Шумен");
  await waitTrz(r);
  const res = await call(r, U.trz, { action: "approve", store: "Кърджали", month: "2026-11" });
  eq([res.status, res.body.approved, res.body.notify], [200, 1, { to: 4, mail: true, push: true, ok: true }], "одобрен, 4 получатели");
  assert(r.users.some((u) => u.email === "drug@temax.bg" && u.role === "manager" && u.store_name === "Кърджали" && u.active !== false) && !r.access.some((a) => a.email === "drug@temax.bg"), "drug@ е активен управител на обекта БЕЗ роля в графика");
  eq(mailsOf(r), { "dop@temax.bg": 1, "mgr.view@temax.bg": 1, "reg.k@temax.bg": 1, "tencho.tenev13@gmail.com": 1 }, "управителите с роля (edit, view), регионалният с edit, допълнителният — без управителя без роля, склада, неактивния управител, регионалните без роля / view / друг обект, допълнителния на Шумен и ТРЗ");
  eq(r.mails.length, 1, "един обект → едно общо писмо");
  const m = r.mails[0];
  eq(m.subject, "График за ноември 2026 г. — Кърджали: одобрен, графикът е окончателен", "темата");
  assert(m.html.indexOf(">Одобрен — графикът е окончателен</span>") > 0, "етикетът");
  assert(["Обект", "Месец", "Одобрил", "Кога", "Хора"].every((h) => m.html.indexOf(";\">" + h + "</td>") > 0) && m.html.indexOf("Действие от") < 0, "колоните");
  eq(mailRows(m.html), [["Кърджали", "ноември 2026 г.", "ТРЗ", mailWhen(r.months[0].approved_at!), "2"]], "редът");
  assert(m.html.indexOf("<b>Следваща стъпка:</b> разпечатай графика от портала и го дай за подпис на служителите.") > 0, "следваща стъпка");
  assert(m.html.indexOf(">Отвори графика</a>") > 0, "бутонът");
  eq(r.pushes.map((p) => p.names.slice().sort()), [["Допълнителен", "Рег Кърджали", "Управител Кърджали", "Управител с view"]], "push — същите хора");
  const a = nAudit(r, "grafik_approve_trz_notify");
  eq([a.length, a[0].success, (a[0].details as { to: number }).to, a[0].store_name, a[0].month], [1, true, 4, "Кърджали", "2026-11"], "одитът");
});

Deno.test("известие при одобрение от ТРЗ, групово: ЕДНО писмо на получател, само със своите обекти", async () => {
  const r = new MemRepo();
  nRegs(r);
  person(r, "dop@temax.bg", "Допълнителен"); addExtra(r, "dop@temax.bg", "Шумен", "Кърджали");
  person(r, "mgr.sh@temax.bg", "Управител Шумен", { store_name: "Шумен", role: "manager" }); grant(r, "mgr.sh@temax.bg", "edit");
  await waitTrz(r);
  const res = await call(r, U.trz, { action: "approve", stores: ["Кърджали", "Шумен", "Раднево"], month: "2026-11" });
  eq(res.body.approved, 2, "Раднево не е подаден");
  const sent = mailsOf(r);
  assert(Object.keys(sent).every((e) => sent[e] === 1), "по едно писмо: " + JSON.stringify(sent));
  const rowsFor = (e: string) => mailRows(r.mails.filter((m) => m.to.indexOf(e) >= 0)[0].html).map((x) => x[0]);
  eq([rowsFor("dop@temax.bg"), rowsFor("reg.k@temax.bg"), rowsFor("tencho.tenev13@gmail.com"), rowsFor("mgr.sh@temax.bg"), rowsFor("reg.other@temax.bg")],
    [["Кърджали", "Шумен"], ["Кърджали", "Шумен"], ["Кърджали"], ["Шумен"], ["Шумен"]], "всеки — своите обекти");
  const a = nAudit(r, "grafik_approve_trz_notify");
  eq([a.length, a[0].store_name, (a[0].details as { to: number }).to, res.body.notify.to], [1, null, Object.keys(sent).length, Object.keys(sent).length], "един одит, броят е хора, не писма");
  const again = await call(r, U.trz, { action: "approve", stores: ["Кърджали"], month: "2026-11" });
  eq([again.body.approved, again.body.notify, nAudit(r, "grafik_approve_trz_notify").length], [0, undefined, 1], "нищо одобрено → без известие и без одит");
});

Deno.test("известие при одобрение от ТРЗ: без получатели → to:0 в одита; паднало → одобрен остава; изпращачът не получава", async () => {
  const r = new MemRepo();
  await waitTrz(r);
  r.users = r.users.filter((u) => u.role !== "manager");
  const res = await call(r, U.trz, { action: "approve", store: "Кърджали", month: "2026-11" });
  eq([res.status, r.months[0].status, res.body.notify, r.mails.length], [200, "approved", { to: 0, mail: false, push: false, ok: true }, 0], "0 получатели");
  const a = nAudit(r, "grafik_approve_trz_notify")[0];
  eq([a.success, (a.details as { to: number }).to], [true, 0], "одит to:0");
  const r2 = new MemRepo();
  await waitTrz(r2); r2.mailOk = false;
  const res2 = await call(r2, U.trz, { action: "approve", store: "Кърджали", month: "2026-11" });
  eq([res2.status, r2.months[0].status, res2.body.notify.ok, nAudit(r2, "grafik_approve_trz_notify")[0].success], [200, "approved", false, false], "писмото пада → пак одобрен, ok:false");
  const r3 = new MemRepo();
  await waitTrz(r3); r3.listNotifyExtra = () => Promise.reject(new Error("пада"));
  const res3 = await call(r3, U.trz, { action: "approve", store: "Кърджали", month: "2026-11" });
  eq([res3.status, r3.months[0].status, res3.body.notify.error], [200, "approved", true], "грешка при получателите → пак одобрен");
  const r4 = new MemRepo();
  await waitTrz(r4); addExtra(r4, U.admin.email, "Кърджали");
  await call(r4, U.admin, { action: "approve", store: "Кърджали", month: "2026-11" });
  assert(!mailsOf(r4)[U.admin.email], "admin, който сам одобрява — не");
});

Deno.test("допълнителен получател: при подаване — да; при одобрение от регионалния и връщане — не; дубликат — веднъж; неактивен — не", async () => {
  const r = new MemRepo();
  nRegs(r);
  addExtra(r, U.admin.email, "Кърджали"); addExtra(r, "reg.k@temax.bg", "Кърджали");   // регионалният е и в списъка
  person(r, "dop.off@temax.bg", "Неактивен доп", { active: false }); addExtra(r, "dop.off@temax.bg", "Кърджали");
  addExtra(r, "iztrit@temax.bg", "Кърджали");
  person(r, "dop.sh@temax.bg", "Доп Шумен"); addExtra(r, "dop.sh@temax.bg", "Шумен");
  await submittedK(r);
  eq([mailsOf(r), r.mails[0].to.length], [{ "reg.k@temax.bg": 1, "ten.tenev@temax.bg": 1 }, 2], "подаване: регионалният веднъж + допълнителният; без неактивния, изтрития и този на Шумен");
  eq((nAudit(r, "grafik_submit_notify")[0].details as { to: number }).to, 2, "одит — 2");
  r.mails.length = 0;
  const reg = r.users.filter((u) => u.email === "reg.k@temax.bg")[0];
  await call(r, reg, { action: "approve_regional", store: "Кърджали", month: "2026-11" });
  eq(mailsOf(r), { "trz@temax.bg": 1 }, "одобрение от регионалния — само ТРЗ");
  r.mails.length = 0;
  await call(r, U.trz, { action: "approve", store: "Кърджали", month: "2026-11" });
  eq([mailsOf(r)["reg.k@temax.bg"], mailsOf(r)["ten.tenev@temax.bg"], mailsOf(r)["dop.off@temax.bg"]], [1, 1, undefined], "ТРЗ: и регионален, и в списъка → веднъж; неактивният — не");
  // Без регионален (като Раднево / Кърджали): само допълнителният.
  const r2 = new MemRepo();
  addExtra(r2, U.admin.email, "Кърджали");
  await submittedK(r2);
  eq(mailsOf(r2), { "ten.tenev@temax.bg": 1 }, "без регионален → допълнителният получава подаването");
  r2.mails.length = 0;
  await call(r2, U.admin, { action: "approve_regional", store: "Кърджали", month: "2026-11" });
  r2.mails.length = 0;
  await call(r2, U.trz, { action: "return", store: "Кърджали", month: "2026-11", comment: "поправи" });
  eq(r2.mails[0].to.indexOf(U.admin.email), -1, "връщане — допълнителният не");
});

Deno.test("notify_extra_*: само admin; добавяне, дубликат, непознат обект, неактивен / непознат имейл, махане, одит", async () => {
  const r = new MemRepo();
  nRegs(r);
  addExtra(r, "reg.k@temax.bg", "Кърджали");
  const admReg = U.admReg;   // admin, но регионален → не администрира
  for (const u of [U.mgrK, U.trz, U.regSh, admReg]) {
    for (const [action, f] of [["notify_extra_list", {}], ["notify_extra_add", { email: "reg.k@temax.bg", stores: ["Шумен"] }], ["notify_extra_remove", { ids: [r.extra[0].id] }]] as [string, Record<string, unknown>][]) {
      eq((await call(r, u, { action, ...f })).status, 403, action + " — " + u.email);
    }
  }
  eq(r.extra.length, 1, "след отказите — нищо не е сменено");
  const add = await call(r, U.admin, { action: "notify_extra_add", email: " Reg.K@temax.bg ", stores: ["Кърджали", "Раднево", "Раднево"] });
  eq([add.status, add.body.added], [200, ["Раднево"]], "само новият обект");
  eq((await call(r, U.admin, { action: "notify_extra_add", email: "reg.k@temax.bg", stores: ["Раднево"] })).body.reason, "duplicate", "втори път — дубликат");
  const bad = async (f: Record<string, unknown>) => (await call(r, U.admin, { action: "notify_extra_add", ...f })).body.reason;
  eq([await bad({ email: "x", stores: ["Шумен"] }), await bad({ email: "nyama@temax.bg", stores: ["Шумен"] }), await bad({ email: "off@temax.bg", stores: ["Шумен"] }), await bad({ email: "reg.k@temax.bg", stores: [] }), await bad({ email: "reg.k@temax.bg", stores: ["Няма такъв"] })],
    ["bad_email", "no_user", "no_user", "bad_request", "bad_request"], "отказите");
  addExtra(r, "off@temax.bg", "Шумен");
  const l = await call(r, U.admin, { action: "notify_extra_list" });
  eq(l.body.rows.map((x: { email: string; store_name: string; name: string; active: boolean }) => [x.email, x.store_name, x.name, x.active]),
    [["reg.k@temax.bg", "Кърджали", "Рег Кърджали", true], ["reg.k@temax.bg", "Раднево", "Рег Кърджали", true], ["off@temax.bg", "Шумен", "Неактивен", false]], "списъкът — с име и дали е активен");
  const ids = r.extra.filter((x) => x.email === "reg.k@temax.bg").map((x) => x.id);
  eq((await call(r, U.admin, { action: "notify_extra_remove", ids })).body.deleted, 2, "махнати");
  eq((await call(r, U.admin, { action: "notify_extra_remove", ids })).status, 404, "втори път — 404");
  eq((await call(r, U.admin, { action: "notify_extra_remove", ids: ["не-uuid"] })).status, 400, "лош id");
  eq(r.audits.filter((a) => a.event.indexOf("grafik_notify_extra") === 0).map((a) => a.event), ["grafik_notify_extra_add", "grafik_notify_extra_remove"], "одит — само успешните");
});

// ── Вид на писмата (решение на Тенчо 23.12.2026) ──
const AT = "2026-12-23T12:05:00.000Z";
const mr = (store: string, people: number | null = 18): MailRow => ({ store, at: AT, people });
// Истинската htmlToPlainText от resend-email — тя прави текстовата версия на писмото.
const plainOf = (() => {
  const src = Deno.readTextFileSync(new URL("../resend-email/send-email.ts", import.meta.url));
  const i = src.indexOf("function htmlToPlainText("), j = src.indexOf("\n}", i);
  assert(i >= 0 && j > i, "htmlToPlainText е в send-email.ts");
  return new Function("return (" + src.slice(i, j + 2).replace("(html: string): string", "(html)") + ")")() as (h: string) => string;
})();
const MAILS = () => [
  { n: "подаден", m: submitMail(mr("Раднево"), "2027-01-01", "Управител Раднево"), by: "Управител Раднево", status: "Подаден — чака регионалния", next: "одобри или го върни",
    subject: "График за януари 2027 г. — Раднево: подаден, чака одобрението ти" },
  { n: "одобрен", m: regionalApprovedMail([mr("Раднево")], "2027-01-01", "Рег Раднево"), by: "Рег Раднево", status: "Одобрен от регионалния — чака ТРЗ", next: "официалния график и присъствената",
    subject: "График за януари 2027 г. — Раднево: одобрен от регионалния, чака ТРЗ" },
  { n: "върнат", m: returnMail(mr("Раднево"), "2027-01-01", "Рег Раднево"), by: "Рег Раднево", status: "Върнат за поправка", next: "причината и какво да се поправи са в портала.",
    subject: "График за януари 2027 г. — Раднево: върнат за корекция" },
];

Deno.test("писмата: лента, етикет, таблица, следваща стъпка, бутон; темата е същата", () => {
  for (const x of MAILS()) {
    const h = x.m.html;
    eq(x.m.subject, x.subject, x.n + ": темата");
    assert(/background:#1E2761;padding:26px 24px;[^]*<h1[^>]*>📆 Работен график<\/h1>/.test(h), x.n + ": заглавна лента");
    assert(h.indexOf(">" + x.status + "</span>") > 0, x.n + ": етикет със статуса");
    eq(mailRows(h), [["Раднево", "януари 2027 г.", x.by, "23.12.2026, 14:05", "18"]], x.n + ": таблицата");
    const next = /<b>Следваща стъпка:<\/b> ([^<]+)<\/p>/.exec(h);
    assert(next && next[1].indexOf(x.next) >= 0, x.n + ": следваща стъпка");
    const btn = /<a href="([^"]+)"[^>]*>Отвори графика<\/a>/.exec(h);
    eq(btn && btn[1].replace(/&amp;/g, "&"), PORTAL_URL + "?gr=" + encodeURIComponent("Раднево") + "&gm=2027-01", x.n + ": бутон към графика на обекта и месеца");
  }
});

Deno.test("писмата: текстовата версия (htmlToPlainText на resend-email) носи същото, вкл. адреса", () => {
  for (const x of MAILS()) {
    const lines = plainOf(x.m.html).split("\n").map((l) => l.trim());
    const has = (l: string) => assert(lines.indexOf(l) >= 0, x.n + ": ред „" + l + "“ в:\n" + lines.join("\n"));
    has(x.status);
    has("Обект  Месец  Действие от  Кога  Хора в графика");
    has("Раднево  януари 2027 г.  " + x.by + "  23.12.2026, 14:05  18");
    has("Портал, таб „📆 График“: " + PORTAL_URL);
    assert(lines.some((l) => l.indexOf("Следваща стъпка: ") === 0 && l.indexOf(x.next) > 0), x.n + ": следваща стъпка на свой ред");
    assert(!/[<>]|style=/.test(lines.join("")), x.n + ": без остатъци от HTML");
  }
});

Deno.test("писмото при групово одобрение: по един ред на обект, със своите хора; темата — броят", () => {
  const m = regionalApprovedMail([mr("Кърджали", 18), mr("Раднево", 7), mr("Шумен", null)], "2027-01-01", "Рег");
  eq(mailRows(m.html).map((x) => [x[0], x[4]]), [["Кърджали", "18"], ["Раднево", "7"], ["Шумен", "—"]], "три реда; без снимка — „—“");
  eq(m.subject, "График за януари 2027 г. — 3 обекта: одобрен от регионалния, чака ТРЗ", "темата");
});

Deno.test("писмата: екранирани обект и име", () => {
  const bad = "<img src=x> & \"1\"", esc = "&lt;img src=x&gt; &amp; &quot;1&quot;";
  const all = [submitMail(mr(bad), "2026-12-01", bad), regionalApprovedMail([mr(bad), mr(bad)], "2026-12-01", bad), returnMail(mr(bad), "2026-12-01", bad)];
  all.forEach((m, i) => {
    assert(m.html.indexOf("<img") < 0, "писмо " + i + ": нищо сурово");
    eq(mailRows(m.html)[0].slice(0, 3), [esc, "декември 2026 г.", esc], "писмо " + i + ": обект и име");
  });
});

Deno.test("mailWhen — по София, лято и зима, полунощ; snapshotPeople — редовете или null", () => {
  eq([mailWhen("2026-12-23T12:05:00Z"), mailWhen("2026-07-01T12:05:00Z"), mailWhen("2026-12-22T22:00:00Z")], ["23.12.2026, 14:05", "01.07.2026, 15:05", "23.12.2026, 00:00"], "час");
  eq([snapshotPeople({ rows: [1, 2] }), snapshotPeople({ rows: [] }), snapshotPeople(null), snapshotPeople({})], [2, 0, null, null], "хора");
});

Deno.test("log: новите видове — ZIP, обобщение, присъствена към днес", async () => {
  const r = new MemRepo();
  for (const w of ["export_zip", "export_summary", "print_presence_today"]) eq((await call(r, U.admin, { action: "log", what: w, store: "Кърджали", month: "2026-11" })).status, 200, w);
  const ev = r.gaudits.map((e) => e.event);
  assert(["grafik_export_zip", "grafik_export_summary", "grafik_print_presence_today"].every((e) => ev.indexOf(e) >= 0), ev.join(","));
});

// ── Пакет 1, т.8 (27.11.2026): регионален с роля edit пише само в своите обекти, дори да е admin в портала ──
Deno.test("т.8 регионален admin (edit): свой обект — пише; чужд — чете, 403 при запис; admin без is_regional — всички", async () => {
  const r = new MemRepo();
  // v.filev: admin в портала, is_regional, assigned = Шумен + логистичен склад (без ВТР); в beta (= edit).
  r.stores.push("Логистичен склад Добрич");
  const reg = { ...U.admReg, assigned_stores: ["Шумен", "Логистичен склад Добрич"] };
  r.users = r.users.map((u) => u.id === reg.id ? reg : u);
  const sh = kStaff(r, "Шумен")[0], kj = kStaff(r)[0], rd = kStaff(r, "Раднево")[0];
  const save = (u: User, store: string, sid: string) => call(r, u, { action: "save_rows", store, month: "2026-11", rows: [{ staff_id: sid, letters: L30(["П"]) }] });
  const table: [string, User, string, string, number][] = [
    ["регионален admin — свой (Шумен)", reg, "Шумен", sh, 200],
    ["регионален admin — чужд (Кърджали)", reg, "Кърджали", kj, 403],
    ["регионален admin — чужд (Раднево)", reg, "Раднево", rd, 403],
    ["admin без is_regional — Кърджали", U.admin, "Кърджали", kj, 200],
    ["admin без is_regional — Раднево", U.admin, "Раднево", rd, 200],
    ["регионален (accounting) — свой (Шумен)", U.regSh, "Шумен", sh, 200],
    ["регионален (accounting) — чужд (Кърджали)", U.regSh, "Кърджали", kj, 403],
  ];
  for (const [name, u, store, sid, want] of table) eq((await save(u, store, sid)).status, want, name);
  eq((await call(r, reg, { action: "load_month", store: "Кърджали", month: "2026-11" })).body.can_edit, false, "чужд — чете, без редакция");
  eq((await call(r, reg, { action: "load_month", store: "Шумен", month: "2026-11" })).body.can_edit, true, "свой — редакция");
  for (const [action, body] of [
    ["staff_save", { store: "Кърджали", fields: { short_name: "Х", full_name: "Х Х" } }],
    ["sector_save", { store: "Кърджали", name: "Нов" }],
    ["admin_get", {}], ["access_list", {}],
    ["staff_move", { id: sh, to_store: "Кърджали", date: "2026-12-01" }],
  ] as [string, Record<string, unknown>][]) eq((await call(r, reg, { action, ...body })).status, 403, "регионален admin — " + action + " — 403");
  const r2 = new MemRepo(); r2.users = r2.users.map((u) => u.id === reg.id ? reg : u);
  await submittedK(r2);
  eq((await call(r2, reg, { action: "approve", store: "Кърджали", month: "2026-11" })).status, 403, "не одобрява (и в чужд)");
  eq((await call(r2, reg, { action: "return", store: "Кърджали", month: "2026-11", comment: "x" })).status, 403, "не връща чужд");
  eq(r2.months[0].status, "submitted", "…и месецът е непокътнат");
  // me: всички обекти за четене; логистичният склад — без дружество → in_scope: false (браузърът не го предлага).
  const me = (await call(r, reg, { action: "me" })).body;
  const st: Record<string, { can_edit: boolean; in_scope: boolean }> = {};
  (me.stores as { name: string; can_edit: boolean; in_scope: boolean }[]).forEach((x) => { st[x.name] = x; });
  eq([me.kind, me.can_admin, st["Шумен"].can_edit, st["Кърджали"].can_edit, st["Логистичен склад Добрич"].in_scope, st["Шумен"].in_scope],
    ["regional", false, true, false, false, true], "me: свой — пише; чужд — чете; складът без дружество — извън обхвата");
  const ov = (await call(r, reg, { action: "overview", month: "2026-11" })).body;
  assert(ov.status !== 500 && !(ov.stores as { store: string }[]).some((x) => x.store === "Логистичен склад Добрич"), "обзорът — без склада, без грешка");
});

// ── Логистичните складове (26.12.2026): дружество (ТЦД 2) без ВТР — обекти в графика, но „Подай“ е спрян ──
Deno.test("склад без ВТР: в избора и „Обекти“ за admin, ТРЗ и ролята logistics; „Подай“ — 409 с текста; отчетът не пада", async () => {
  const r = new MemRepo(), SK = "Логистичен склад Добрич", C2 = "6a1d0000-0000-4000-8000-0000000000c2";
  r.stores.push(SK, "Централен офис");
  r.admin.companies.push({ id: C2, name: "\"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 2\" ЕООД", eik: "206360338", mol: null, addr: null });
  r.admin.grafik_store_company.push({ id: nid(), store_name: SK, company_id: C2, blank_name: "x", address: null, valid_from: "2026-11-01", valid_to: null });
  const own = { ...U.sklK, store_name: SK };
  r.users = r.users.map((u) => u.id === own.id ? own : u);
  const scope = async (u: User) => {
    const o: Record<string, [boolean, boolean]> = {};
    ((await call(r, u, { action: "me" })).body.stores as { name: string; can_edit: boolean; in_scope: boolean }[]).forEach((x) => { o[x.name] = [x.in_scope, x.can_edit]; });
    return o;
  };
  const a = await scope(U.admin);
  eq([a[SK], a["Централен офис"][0], a["Кърджали"][0]], [[true, true], false, true], "admin: складът — да; ЦО (без дружество) — не");
  eq((await scope(U.trz))[SK], [true, false], "ТРЗ — вижда, не пише");
  eq(await scope(own), { [SK]: [true, false] }, "logistics — само своя склад, без редакция");
  eq((await scope(U.mgrK))[SK], undefined, "управител на друг обект — не");

  const add = await call(r, U.admin, { action: "staff_save", store: SK, fields: { short_name: "Иван Тестов", full_name: "Иван Тестов", hours_per_day: 8 } });
  eq(add.status, 200, "човек в склада");
  const id = add.body.staff.id;
  eq((await call(r, U.admin, { action: "save_rows", store: SK, month: "2026-11", rows: [{ staff_id: id, letters: L30(["П"]) }] })).status, 200, "графикът се попълва");
  const lm = (await call(r, U.admin, { action: "load_month", store: SK, month: "2026-11", prev: true })).body;
  eq([lm.staff.length, lm.can_edit, lm.setup.no_vtr, lm.setup.codes, lm.setup.letter_map], [1, true, "няма правилник (ВТР) за ТЦД 2", [], []], "месецът се отваря");
  const s = await call(r, U.admin, { action: "submit", store: SK, month: "2026-11", snapshot: snap([id]) });
  eq([s.status, s.body.reason, s.body.message], [409, "missing_company", "Не може да се подаде: няма правилник (ВТР) за ТЦД 2."], "„Подай“ — отказ");
  eq(r.months.filter((x) => x.store_name === SK)[0].status, "draft", "…и остава чернова");
  for (const u of [U.admin, U.trz]) {
    const ov = (await call(r, u, { action: "overview", month: "2026-11" })).body.stores.filter((x: { store: string }) => x.store === SK)[0];
    eq([ov.no_vtr, ov.staff, ov.status], ["няма правилник (ВТР) за ТЦД 2", 1, "draft"], "„Обекти“");
  }
  const rp = await call(r, U.admin, { action: "report_people", month: "2026-11" });
  eq([rp.status, rp.body.stores.some((x: { store: string }) => x.store === SK)], [200, false], "отчетът по хора — без склада, не пада");
  // ВТР за ТЦД 2 → обикновен обект, без друга промяна.
  r.admin.grafik_company_terms.push({ ...r.admin.grafik_company_terms[0], id: nid(), company_id: C2, valid_from: null, valid_to: null });
  eq((await call(r, U.admin, { action: "load_month", store: SK, month: "2026-11" })).body.setup.no_vtr, null, "с ВТР — без спирането");
  eq((await call(r, U.admin, { action: "overview", month: "2026-11" })).body.stores.filter((x: { store: string }) => x.store === SK)[0].no_vtr, undefined, "с ВТР — обикновен ред");
});
// ── Права само в графика (26.12.2026): общите акаунти на складовете — управители; регионален без един обект ──
const SKD = "Логистичен склад Добрич", SKT = "Логистичен склад Търговище";
function skRepo(): { r: MemRepo; d: User; t: User; f: User } {
  const r = new MemRepo(), C2 = "6a1d0000-0000-4000-8000-0000000000c2";
  r.stores.push(SKD, SKT);
  r.admin.companies.push({ id: C2, name: "\"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 2\" ЕООД", eik: "206360338", mol: null, addr: "гр. Варна" });
  for (const s of [SKD, SKT]) r.admin.grafik_store_company.push({ id: nid(), store_name: s, company_id: C2, blank_name: "x", address: null, valid_from: null, valid_to: null });
  r.admin.grafik_company_terms.push({ ...r.admin.grafik_company_terms[0], id: nid(), company_id: C2, valid_from: null, valid_to: null });   // ВТР — за „Подай“
  const mk = (email: string, f: Partial<User>, a: Record<string, unknown>): User => {
    const u = { id: nid(), email, display_name: email, store_name: null, role: "logistics", is_regional: false, assigned_stores: [], active: true, ...f } as User;
    r.users.push(u); r.access.push({ id: nid(), list: "edit", email, note: null, ...a }); return u;
  };
  return { r, d: mk("skl.d@temax.bg", { store_name: SKD }, { as_manager: true }), t: mk("skl.t@temax.bg", { store_name: SKT }, { as_manager: true }),
    f: mk("reg.f@temax.bg", { store_name: "Централен офис", role: "admin", is_regional: true, assigned_stores: [SKD, SKT, "Шумен"] }, { skip_stores: [SKD] }) };
}
Deno.test("as_manager: logistics пише и подава само в своя склад; без отметката — само чете; view / trz не се разширяват", async () => {
  const { r, d } = skRepo();
  const me = (await call(r, d, { action: "me" })).body;
  eq([me.kind, me.can_admin, me.can_reopen, me.can_approve, me.can_approve_regional, me.stores.map((x: { name: string; can_edit: boolean }) => [x.name, x.can_edit])],
    ["manager", false, false, false, false, [[SKD, true]]], "me — управител само на своя склад");
  const add = await call(r, d, { action: "staff_save", store: SKD, fields: { short_name: "Иван Тестов", full_name: "Иван Тестов", hours_per_day: 8 } });
  eq(add.status, 200, "персонал"); const id = add.body.staff.id;
  eq((await call(r, d, { action: "save_rows", store: SKD, month: "2026-11", rows: [{ staff_id: id, letters: L30(["П"]) }] })).status, 200, "букви");
  eq((await call(r, d, { action: "load_month", store: SKT, month: "2026-11" })).status, 403, "другият склад — не");
  eq((await call(r, d, { action: "load_month", store: "Кърджали", month: "2026-11" })).status, 403, "магазин — не");
  eq((await call(r, d, { action: "submit", store: SKD, month: "2026-11", snapshot: snap([id]) })).status, 200, "подава (има ВТР)");
  eq(r.mails.length, 0, "Добрич е без регионален — писмо при „Подай“ няма до кого");
  for (const a of ["approve_regional", "approve"]) eq((await call(r, d, { action: a, store: SKD, month: "2026-11" })).status, 403, a + " — не");
  eq((await call(r, d, { action: "access_list" })).status, 403, "не администрира");
  eq((resolveAccess(d, "edit") as Access).kind, "viewer", "без отметката — както досега");
  eq([(resolveAccess(d, "view", false, { asManager: true }) as Access).edit, (resolveAccess(d, "trz", false, { asManager: true }) as Access).edit], [[], []], "view / trz");
  eq((resolveAccess(U.admin, "edit", false, { asManager: true }) as Access).kind, "admin", "admin остава admin");
});
Deno.test("skip_stores: регионалният пише и одобрява в Търговище, не в Добрич; без останали обекти не става admin; писмата", async () => {
  const { r, d, t, f } = skRepo();
  const st: Record<string, boolean> = {};
  (await call(r, f, { action: "me" })).body.stores.forEach((x: { name: string; can_edit: boolean }) => { st[x.name] = x.can_edit; });
  eq([st[SKD], st[SKT], st["Шумен"], st["Кърджали"]], [false, true, true, false], "me: Добрич — само чете");
  for (const [u, s] of [[d, SKD], [t, SKT]] as [User, string][]) {
    const id = (await call(r, u, { action: "staff_save", store: s, fields: { short_name: "Иван Тестов", full_name: "Иван Тестов", hours_per_day: 8 } })).body.staff.id;
    await call(r, u, { action: "save_rows", store: s, month: "2026-11", rows: [{ staff_id: id, letters: L30(["П"]) }] });
    eq((await call(r, u, { action: "submit", store: s, month: "2026-11", snapshot: snap([id]) })).status, 200, "подава " + s);
  }
  eq(r.mails.map((m) => m.to), [["reg.f@temax.bg"]], "„Подай“ — писмо до регионалния само за Търговище");
  const ok = async (u: User, s: string) => (await call(r, u, { action: "approve_regional", store: s, month: "2026-11" })).body;
  const st2 = (s: string) => r.months.filter((x) => x.store_name === s)[0].status;
  await ok(f, SKD); eq(st2(SKD), "submitted", "Добрич — не одобрява");
  await ok(f, SKT); eq(st2(SKT), "approved_regional", "Търговище — одобрява");
  await ok(U.admin, SKD); eq(st2(SKD), "approved_regional", "Добрич — одобрява admin");
  r.mails = [];
  for (const s of [SKD, SKT]) await call(r, U.trz, { action: "approve", store: s, month: "2026-11" });
  eq([st2(SKD), st2(SKT)], ["approved", "approved"], "ТРЗ одобрява");
  eq(r.mails.map((m) => m.to.slice().sort()), [["skl.d@temax.bg"], ["reg.f@temax.bg", "skl.t@temax.bg"]], "окончателно: акаунтът на склада; регионалният — само Търговище");
  r.mails = [];
  await call(r, U.trz, { action: "return", store: SKD, month: "2026-11", comment: "x" });
  eq(r.mails.map((m) => m.to), [["skl.d@temax.bg"]], "връщане — без регионалния");
  const none = resolveAccess({ ...f, assigned_stores: [SKD] }, "edit", false, { skipStores: [SKD] }) as Access;
  eq([none.kind, none.canAdmin, none.edit], ["regional", false, []], "без останали обекти — не става admin");
});
Deno.test("egn_import: „ЛС Добрич“ / „ЛС Търговище“ = логистичните складове, не магазините", async () => {
  const { r } = skRepo();
  r.stores.push("Добрич", "Търговище");
  const mk = async (s: string, n: string) => (await call(r, U.admin, { action: "staff_save", store: s, fields: { short_name: n, full_name: n, hours_per_day: 8 } })).body.staff.id;
  const a = await mk(SKD, "Петя Колева Маринова"), b2 = await mk(SKT, "Стоян Илиев Ганев"), m = await mk("Добрич", "Петя Колева Маринова");
  const rows = [{ name: "Петя Колева Маринова", store: "ЛС Добрич", egn: E1 }, { name: "Стоян Илиев Ганев", store: " лс  търговище", egn: E2 },
    { name: "Петя Колева Маринова", store: "Добрич", egn: E3 }, { name: "Стоян Илиев Ганев", store: "ЛС Варна", egn: E4 }];
  const p = (await call(r, U.admin, { action: "egn_import", rows })).body.rows as { status: string; staff_ids?: string[] }[];
  eq(p.map((x) => [x.status, x.staff_ids || null]), [["new", [a]], ["new", [b2]], ["new", [m]], ["no_store", null]], "съответствието");
  eq((await call(r, U.admin, { action: "egn_import", rows: [{ ...rows[0], store: SKD }] })).body.rows[0].status, "new", "пълното име — както досега");
});

Deno.test("noVtrText: ТЦД N; друго дружество — името без кавички и формата", () => {
  eq([noVtrText("\"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 2\" ЕООД"), noVtrText("\"ТЕМАКС ЮГ\" ЕООД"), noVtrText(null)],
    ["няма правилник (ВТР) за ТЦД 2", "няма правилник (ВТР) за ТЕМАКС ЮГ", "няма правилник (ВТР) за дружеството"], "текст");
});

Deno.test("sofiaMonthStart: границата на месеца по българско време", () => {
  eq(sofiaMonthStart(Date.UTC(2026, 10, 30, 22, 30) / 1000), "2026-12-01", "30.11 22:30 UTC = 01.12 00:30 София");
  eq(sofiaMonthStart(Date.UTC(2026, 10, 30, 21, 30) / 1000), "2026-11-01", "30.11 21:30 UTC = 23:30 София");
});

// ── Пакет 2А: „✅ Днес“ — дневна присъствена (план и решения на Тенчо 27.11.2026) ──────────────
// submittedK: ids[0] П на 2 и 3 (Д1/З), ids[1] О на 2, НО на 4; другите дни — почивка. 8.11 — неделя.
const D3 = dayClock("2026-11", 3);          // 03.11.2026 12:00 София
const dget = (r: MemRepo, who: User, f: Record<string, unknown> = {}, now = D3) => call(r, who, { action: "daily_get", store: "Кърджали", month: "2026-11", ...f }, { now });
const dsave = (r: MemRepo, who: User, date: string, marks: Record<string, unknown>[], f: Record<string, unknown> = {}, now = D3) =>
  call(r, who, { action: "daily_save", store: "Кърджали", month: "2026-11", date, marks, ...f }, { now });
const regK = (r: MemRepo): User => {
  const u: User = { id: nid(), email: "reg.k@temax.bg", display_name: "Регионален Кърджали", store_name: "Централен офис", role: "accounting", is_regional: true, assigned_stores: ["Кърджали"], active: true };
  r.users.push(u); r.access.push({ id: nid(), list: "edit", email: u.email, note: null }); return u;
};

Deno.test("2А чисти: днес по София, прозорец 7 дни назад, отметки, основание", () => {
  eq(sofiaToday(Date.UTC(2026, 10, 26, 22, 30) / 1000), "2026-11-27", "26.11 22:30 UTC = 27.11 по София");
  eq(sofiaToday(Date.UTC(2026, 10, 26, 21, 30) / 1000), "2026-11-26", "26.11 21:30 UTC = 23:30 София");
  eq([STORE_BACK_DAYS, shiftDate("2026-12-01", -2), shiftDate("2026-11-30", 1)], [7, "2026-11-29", "2026-12-01"], "отместване през месеца");
  eq(["2026-11-27", "2026-11-20", "2026-11-19", "2026-11-28"].map((d) => inStoreWindow(d, "2026-11-27")), [true, true, false, false], "днес, точно 7 назад — да; 8 назад и утре — не");
  eq(markError({ state: "present" }, "П"), null, "дошъл на смяна");
  eq(markError({ state: "present" }, ""), "не е на смяна по график", "дошъл без смяна — с „Дошъл, без да е на смяна“");
  eq(markError({ state: "off" }, "П"), "на смяна е по график", "„не е на смяна“ за човек на смяна");
  eq(markError({ state: "absent", actual: "X" }, "П") !== null, true, "непозната причина");
  eq(markError({ state: "absent", actual: "Б" }, "П"), null, "Б");
  eq(markError({ state: "other_shift", actual: "П" }, "П") !== null, true, "друга смяна = същата");
  eq(markError({ state: "other_shift", actual: "К" }, "П") !== null, true, "К не е „друга смяна“ — има си бутон");
  eq(markError({ state: "extra", actual: "ЗД" }, "О"), null, "в отпуск, а е дошъл");
  eq(markError({ state: "trip", trip_store: " " }, "П") !== null, true, "К без обект");
  eq(markError({ state: "unknown" }, "П"), null, "неуточнено — за човек на смяна");
  eq(markError({ state: "unknown" }, "") !== null, true, "неуточнено — не и за човек без смяна");
  eq(markError({ state: "present", note: "x".repeat(201) }, "П") !== null, true, "бележка над 200");
  eq([markActual({ state: "absent", actual: "Н" }, "НО"), markActual({ state: "absent", actual: "Б" }, "П"), markActual({ state: "trip" }, "К"), markActual({ state: "unknown" }, "П")],
    [null, "Б", null, null], "НО = Н; К по график = К; неуточнено — без промяна");
  eq(dailyReason("Б", "  лист   № 5 "), "Дневна присъствена — болничен: лист № 5", "основанието");
  eq(dailyReason("ЗД", null), "Дневна присъствена — смяна ЗД", "смяна");
});

Deno.test("2А daily_get: хората от снимката, смяната, назначените към датата; нов човек — в missing", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  r.staff.filter((s) => s.id === ids[0])[0].sector_id = "5ec00000-0000-4000-8000-000000000002";   // Каса
  const nw = nid();
  r.staff.push({ id: nw, store_name: "Кърджали", short_name: "НОВ", full_name: "Нов След Подаването", sort_order: 0, left_on: null });
  const g = await dget(r, U.mgrK, { date: "2026-11-03" });
  eq(g.status, 200, "200");
  const b = g.body;
  eq([b.filed, b.date, b.today, b.can_mark, b.needs_reason, b.late, b.min_date, b.max_date], [true, "2026-11-03", "2026-11-03", true, false, false, "2026-11-01", "2026-11-03"], "днес, обектът");
  eq(b.people.map((p: { staff_id: string; planned_letter: string; planned_code: string; on_shift: boolean; sector: string }) => [p.staff_id === ids[0], p.planned_letter, p.planned_code, p.on_shift, p.sector]),
    [[true, "П", "Д1/З", true, "Каса"], [false, "", "", false, "Без сектор"]], "смяната от графика и снимката; секторът от персонала");
  eq(b.missing, ["Нов След Подаването"], "решение 4: новият човек — с име");
  r.staff.filter((s) => s.id === ids[1])[0].left_on = "2026-11-02";
  eq((await dget(r, U.mgrK, { date: "2026-11-03" })).body.people.length, 1, "напуснал преди датата — не");
  const d0 = await dget(r, U.mgrK);
  eq(d0.body.date, "2026-11-03", "без дата — днес");
  const late = await dget(r, U.mgrK, { date: "2026-11-01" }, dayClock("2026-11", 9));
  eq([late.body.can_mark, late.body.late, late.body.min_date], [false, true, "2026-11-02"], "8 дни назад — обектът не; изборът от 02.11");
  const ad = await dget(r, U.admin, { date: "2026-11-01" }, dayClock("2026-11", 9));
  eq([ad.body.can_mark, ad.body.needs_reason, ad.body.min_date], [true, true, "2026-11-01"], "admin — може, с основание");
  const fut = await dget(r, U.admin, { date: "2026-11-05" });
  eq(fut.body.can_mark, false, "бъдещ ден — никой");
});

Deno.test("2А daily_get: чернова → filed false; права за четене", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["", "П"]) }] });
  const g = await dget(r, U.mgrK, { date: "2026-11-03" });
  eq([g.status, g.body.filed, g.body.people.length, g.body.can_mark], [200, false, 0, false], "чернова — без хора");
  eq((await dsave(r, U.mgrK, "2026-11-03", [])).body.reason, "not_submitted", "чернова — запис не");
  eq((await dget(r, U.regSh, { date: "2026-11-03" })).status, 403, "регионален на друг обект — не чете");
  const t = await dget(r, U.trz, { date: "2026-11-03" });
  eq([t.status, t.body.can_mark], [200, false], "ТРЗ чете, не пише");
});

Deno.test("2А daily_save: всички дошли → ден + отметки, без промени; кой и кога; одит", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const s = await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "present" }, { staff_id: ids[1], state: "off" }]);
  eq(s.status, 200, "записано: " + JSON.stringify(s.body));
  eq([r.dailies.length, r.dailies[0].marked_by, r.dailies[0].marked_by_name, r.dailies[0].late, r.changes.length], [1, "tencho.tenev13@gmail.com", "Управител Кърджали", false, 0], "денят — кой; без промени");
  eq([s.body.daily.marked_by_name, s.body.people[0].mark.state], ["Управител Кърджали", "present"], "отговорът — денят наново");
  eq(r.dailyCalls.length, 1, "един запис (една транзакция)");
  eq(r.audits.slice(-1)[0].event, "grafik_daily_save", "одит");
  const ga = r.gaudits.filter((x) => x.event === "grafik_daily_save")[0];
  eq([ga.store_name, ga.month, (ga.details as Record<string, unknown>).date, (ga.details as Record<string, unknown>).first], ["Кърджали", "2026-11", "2026-11-03", true], "grafik_audit — обект, месец, ден");
});

Deno.test("2А daily_save: отклоненията → „Промени“ (source daily), без двойно въвеждане; обратно — махат се", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const s = await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "absent", actual: "Б", note: "лист 12" }, { staff_id: ids[1], state: "extra", actual: "П" }]);
  eq(s.status, 200, JSON.stringify(s.body));
  const c = r.changes.slice().sort((a) => (a.staff_id === ids[0] ? -1 : 1));
  eq(c.map((x) => [x.day, x.planned_letter, x.planned_code, x.actual, x.reason, x.source, x.created_by]),
    [[3, "П", "Д1/З", "Б", "Дневна присъствена — болничен: лист 12", "daily", "tencho.tenev13@gmail.com"],
     [3, "", "", "П", "Дневна присъствена — смяна П", "daily", "tencho.tenev13@gmail.com"]], "две промени — по график от сървъра, основание, source");
  eq(r.dailies[0].marks.map((m) => [m.state, m.actual, !!m.change_id]), [["absent", "Б", true], ["extra", "П", true]], "отметките сочат промените");
  const l = await call(r, U.trz, { action: "changes_list", store: "Кърджали", month: "2026-11" });
  eq(l.body.rows.map((x: ChangeRow) => x.source), ["daily", "daily"], "ТРЗ ги вижда в „Промени“ с източника");
  // Същото пак — без нов запис на промените.
  const before = JSON.stringify(r.changes);
  await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "absent", actual: "Б", note: "лист 12" }, { staff_id: ids[1], state: "extra", actual: "П" }]);
  eq([JSON.stringify(r.changes) === before, r.dailyCalls.slice(-1)[0].changes_upsert.length, r.dailies[0].updated_by], [true, 0, "tencho.tenev13@gmail.com"], "без промяна — без запис; денят — updated_by");
  // Обратно: дошъл / не е на смяна → промените се махат.
  await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "present" }, { staff_id: ids[1], state: "off" }]);
  eq(r.changes.length, 0, "махнати");
  eq(r.audits.filter((x) => x.event === "grafik_daily_save").length, 3, "всеки запис — в одита");
});

Deno.test("2А daily_save: друга смяна, командировка, неуточнено; проверките на „Промени“ важат", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const s = await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "other_shift", actual: "ЗД" }, { staff_id: ids[1], state: "off" }]);
  eq([s.status, r.changes[0].actual, r.changes[0].planned_letter], [200, "ЗД", "П"], "П → ЗД");
  const t = await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "trip", trip_store: "Шумен" }, { staff_id: ids[1], state: "off" }]);
  eq([t.status, r.changes.length, r.changes[0].actual, r.changes[0].trip_store, r.changes[0].reason], [200, 1, "К", "Шумен", "Дневна присъствена — командировка"], "К → обект (същият ред)");
  eq((await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "trip", trip_store: "Кърджали" }, { staff_id: ids[1], state: "off" }])).body.reason, "trip_store", "К в своя обект — отказ");
  const u = await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "unknown" }, { staff_id: ids[1], state: "off" }]);
  eq([u.status, r.changes.length, r.dailies[0].marks[0].state], [200, 0, "unknown"], "неуточнено — без промяна (присъствената остава по график, докато се уточни)");
  // Неделя 8.11: ЛД — отказ, както в „Промени“.
  const sun = await dsave(r, U.mgrK, "2026-11-08", [{ staff_id: ids[0], state: "extra", actual: "ЛД" }, { staff_id: ids[1], state: "off" }], {}, dayClock("2026-11", 8));
  eq(sun.body.reason, "sunday_ld", "ЛД в неделя");
  eq(r.dailies.length, 1, "…и денят не е записан");
});

Deno.test("2А daily_save: непълно / грешно отбелязване → 400 със списъка, нищо не се записва", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const a = await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "present" }]);
  eq([a.status, a.body.reason, a.body.errors.length, a.body.errors[0].error], [400, "bad_marks", 1, "не е отбелязан"], "липсва човек");
  const b = await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "off" }, { staff_id: ids[1], state: "present" }]);
  eq(b.body.errors.map((e: { error: string }) => e.error), ["на смяна е по график", "не е на смяна по график"], "грешките по човек");
  eq((await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "present" }, { staff_id: ids[0], state: "present" }])).body.reason, "bad_request", "два пъти същият");
  eq((await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "present" }, { staff_id: ids[1], state: "off" }, { staff_id: nid(), state: "present" }])).body.reason, "not_in_schedule", "човек извън графика");
  eq((await dsave(r, U.mgrK, "2026-11-31", [])).body.reason, "bad_request", "31.11");
  eq([r.dailies.length, r.changes.length, r.dailyCalls.length], [0, 0, 0], "нищо не е записано");
});

Deno.test("2А прозорец: обектът — днес и 7 назад („късно“); 8 назад и бъдещ — не; офисът — с основание", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const all = [{ staff_id: ids[0], state: "present" }, { staff_id: ids[1], state: "off" }];
  const late = await dsave(r, U.mgrK, "2026-11-03", all, {}, dayClock("2026-11", 10));
  eq([late.status, r.dailies[0].late], [200, true], "7 дни назад — може, „късно“");
  const old = await dsave(r, U.mgrK, "2026-11-03", all, {}, dayClock("2026-11", 11));
  eq([old.status, old.body.reason], [409, "daily_locked"], "8 дни назад — заключено за обекта");
  assert(/днес и 7 дни назад \(04\.11–11\.11\)/.test(old.body.message), "съобщението с датите: " + old.body.message);
  eq((await dsave(r, U.mgrK, "2026-11-04", all, {}, D3)).body.reason, "future", "бъдещ ден");
  eq((await dsave(r, U.admin, "2026-11-04", all, {}, D3)).body.reason, "future", "бъдещ — и admin не");
  // В 00:30 София на 11.11 „днес“ вече е 11.11 — 03.11 е заключен.
  eq((await dsave(r, U.mgrK, "2026-11-03", all, {}, Math.floor(Date.UTC(2026, 10, 10, 22, 30) / 1000))).body.reason, "daily_locked", "денят е по София, не по UTC");
  const reg = regK(r);
  eq((await dsave(r, reg, "2026-11-03", all, {}, dayClock("2026-11", 20))).body.reason, "correct_reason", "регионален извън прозореца — без основание не");
  const c = await dsave(r, reg, "2026-11-03", [{ staff_id: ids[0], state: "absent", actual: "Б" }, { staff_id: ids[1], state: "off" }], { correct_reason: "болничен донесен на 20.11" }, dayClock("2026-11", 20));
  eq(c.status, 200, JSON.stringify(c.body));
  eq([r.dailies[0].marked_by, r.dailies[0].corrected_by, r.dailies[0].correct_reason, r.changes[0].actual], ["tencho.tenev13@gmail.com", "reg.k@temax.bg", "болничен донесен на 20.11", "Б"], "корекция — кой, основание; първият отбелязал остава");
  eq(r.audits.slice(-1)[0].event, "grafik_daily_correct", "одит — корекция");
  const ad = await dsave(r, U.admin, "2026-11-02", [{ staff_id: ids[0], state: "present" }, { staff_id: ids[1], state: "absent", actual: "Б" }], { correct_reason: "попълване" }, dayClock("2026-11", 20));
  eq(ad.status, 200, "admin — неотбелязан ден извън прозореца, с основание: " + JSON.stringify(ad.body));
});

Deno.test("2А права: склад, ТРЗ, преглед, чужд регионален — не пишат", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const all = [{ staff_id: ids[0], state: "present" }, { staff_id: ids[1], state: "off" }];
  eq((await dsave(r, U.sklK, "2026-11-03", all)).status, 403, "склад");
  eq((await dsave(r, U.trz, "2026-11-03", all)).status, 403, "ТРЗ");
  eq((await dsave(r, U.regSh, "2026-11-03", all)).status, 403, "регионален на друг обект");
  r.access.push({ id: nid(), list: "view", email: "viewer@temax.bg", note: null });
  const vw: User = { id: nid(), email: "viewer@temax.bg", display_name: "Преглед", store_name: "Централен офис", role: "admin", is_regional: false, assigned_stores: null, active: true };
  r.users.push(vw);
  eq((await dsave(r, vw, "2026-11-03", all)).status, 403, "преглед");
  eq((await call(r, vw, { action: "daily_resolve", store: "Кърджали", month: "2026-11", date: "2026-11-03", staff_id: ids[0], actual: "Б" }, { now: D3 })).status, 403, "преглед — и уточняване не");
  eq(r.dailies.length, 0, "нищо");
});

Deno.test("2А отразена в ТРЗ промяна за деня: обектът не я сменя през „Днес“; admin — да", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "absent", actual: "Б" }, { staff_id: ids[1], state: "off" }]);
  r.changes[0].trz_done = true;
  eq((await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "present" }, { staff_id: ids[1], state: "off" }])).body.reason, "trz_done", "махане — не");
  eq((await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "absent", actual: "О" }, { staff_id: ids[1], state: "off" }])).body.reason, "trz_done", "смяна — не");
  eq((await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "absent", actual: "Б" }, { staff_id: ids[1], state: "off" }])).status, 200, "същото — може (нищо не пипа)");
  eq((await dsave(r, U.admin, "2026-11-03", [{ staff_id: ids[0], state: "present" }, { staff_id: ids[1], state: "off" }])).status, 200, "admin — може");
  eq(r.changes.length, 0, "махната от admin");
});

Deno.test("2А daily_resolve: „неуточнено“ се уточнява и след прозореца; само то", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "unknown", note: "не вдига" }, { staff_id: ids[1], state: "off" }]);
  const res = (who: User, f: Record<string, unknown>, now = dayClock("2026-11", 12)) => call(r, who, { action: "daily_resolve", store: "Кърджали", month: "2026-11", date: "2026-11-03", staff_id: ids[0], ...f }, { now });
  eq((await res(U.mgrK, { actual: "П" })).body.reason, "bad_request", "само причина за отсъствие");
  const ok1 = await res(U.mgrK, { actual: "Б", note: "лист 77" });
  eq(ok1.status, 200, JSON.stringify(ok1.body));
  eq([r.changes.length, r.changes[0].actual, r.changes[0].reason, r.changes[0].source], [1, "Б", "Дневна присъствена — болничен: лист 77", "daily"], "промяната — 9 дни по-късно, от обекта");
  eq(r.dailies[0].marks.map((m) => m.state).sort(), ["absent", "off"], "отметката — absent; другите остават");
  eq(r.audits.slice(-1)[0].event, "grafik_daily_resolve", "одит");
  eq((await res(U.mgrK, { actual: "О" })).body.reason, "not_unknown", "вече уточнено — не (смяна — регионалният с корекция)");
  eq((await call(r, U.mgrK, { action: "daily_resolve", store: "Кърджали", month: "2026-11", date: "2026-11-04", staff_id: ids[0], actual: "Б" }, { now: dayClock("2026-11", 12) })).body.reason, "not_unknown", "неотбелязан ден — не");
});

Deno.test("т.5 (03.12) daily_get: списък „неуточнени“ за месеца — до днес, само за който пише; след уточняване изчезва", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "unknown" }, { staff_id: ids[1], state: "off" }]);
  const D12 = dayClock("2026-11", 12);
  const g = (await dget(r, U.mgrK, { date: "2026-11-12" }, D12)).body;
  const un = g.unknown as { date: string; staff_id: string; name: string }[];
  eq(un.map((x) => [x.date, x.staff_id]), [["2026-11-03", ids[0]]], "денят е извън прозореца — пак в списъка");
  eq(typeof un[0].name === "string" && un[0].name.length > 0, true, "с име");
  eq((await dget(r, U.mgrK, { date: "2026-11-03" }, D12)).body.min_date, "2026-11-05", "прозорецът за обекта не се мени");
  const tz = await call(r, U.trz, { action: "daily_get", store: "Кърджали", month: "2026-11", date: "2026-11-12" }, { now: D12 });
  eq([tz.status, (tz.body.unknown as unknown[]).length], [200, 0], "ТРЗ (не пише в обекта) — без списъка");
  eq((await call(r, U.mgrK, { action: "daily_resolve", store: "Кърджали", month: "2026-11", date: "2026-11-03", staff_id: ids[0], actual: "Б" }, { now: D12 })).status, 200, "уточнено");
  eq(((await dget(r, U.mgrK, { date: "2026-11-12" }, D12)).body.unknown as unknown[]).length, 0, "след уточняване — няма го");
});

Deno.test("т.5 unknownList: човек с 2 договора — веднъж; по дата и име", () => {
  const st = [
    { id: "a", full_name: "Бойко", pair_id: "p", pair_part: 1 }, { id: "b", full_name: "Бойко", pair_id: "p", pair_part: 2 },
    { id: "c", full_name: "Ася" },
  ] as unknown as Staff[];
  eq(unknownList([{ day: "2026-11-05", staff_id: "b" }, { day: "2026-11-05", staff_id: "a" }, { day: "2026-11-05", staff_id: "c" }, { day: "2026-11-02", staff_id: "b" }], st)
    .map((x) => x.date + " " + x.staff_id), ["2026-11-02 b", "2026-11-05 c", "2026-11-05 a"], "вторият — само без първия в деня");
});

Deno.test("2А „✎ Промени“ (решение 2 + 18.12 вариант А): обектът — днес и 7 назад, отсъствие — и по-старо; основанието — и по-късно; офисът — без промяна", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const at = (d: number) => ({ now: dayClock("2026-11", d) });
  const save = (who: User, f: Record<string, unknown>, d: number) => call(r, who, { action: "changes_save", store: "Кърджали", month: "2026-11", ...f }, at(d));
  eq((await save(U.mgrK, { staff_id: ids[0], day: 3, actual: "Б", reason: "x" }, 10)).status, 200, "7 дни назад — да");
  const id = r.changes[0].id;
  eq((await save(U.mgrK, { staff_id: ids[0], day: 2, actual: "почивка", reason: "x" }, 10)).body.reason, "window", "8 дни назад — „почивка“ (не е отсъствие): не");
  // Решение на Тенчо 28.11: бъдещ ден — ДА (планиран отпуск); заключени са само дните преди днес − 7.
  const fut = await save(U.mgrK, { staff_id: ids[0], day: 9, actual: "О", reason: "молба за отпуск № 4" }, 5);
  eq([fut.status, fut.body.row && fut.body.row.source], [200, "manual"], "бъдещ ден (планиран отпуск) — да");
  const fid = fut.body.row.id;
  eq((await save(U.mgrK, { id: fid, staff_id: ids[0], day: 10, actual: "О", reason: "молба № 4 — преместена" }, 5)).status, 200, "бъдещ — преместване в друг бъдещ ден: да");
  eq((await call(r, U.mgrK, { action: "changes_delete", store: "Кърджали", month: "2026-11", id: fid }, at(5))).status, 200, "бъдещ — триене: да");
  const msg = (await save(U.mgrK, { staff_id: ids[0], day: 2, actual: "почивка", reason: "x" }, 10)).body.message;
  assert(/от 03\.11 нататък/.test(msg) && /бъдещите дни/.test(msg) && /Отсъствие \(Б, О, Н, Д, А, С, Майч\) — и за по-стари дни/.test(msg), "съобщението казва откъде нататък и за отсъствията: " + msg);
  eq((await dsave(r, U.mgrK, "2026-11-09", [{ staff_id: ids[0], state: "absent", actual: "О" }, { staff_id: ids[1], state: "off" }], {}, dayClock("2026-11", 5))).body.reason, "future", "„✅ Днес“ — бъдещ ден пак не");
  eq((await save(U.mgrK, { id, staff_id: ids[0], day: 3, actual: "Б", reason: "болничен лист № 9" }, 20)).status, 200, "по-късно — само основанието: да");
  eq(r.changes[0].reason, "болничен лист № 9", "основанието е сменено");
  eq((await save(U.mgrK, { id, staff_id: ids[0], day: 3, actual: "почивка", reason: "x" }, 20)).body.reason, "window", "по-късно — отсъствие → „почивка“: не");
  // 18.12.2026 (вариант А): отсъствие → отсъствие и за стар ден — да; и преместване между стари дни.
  eq((await save(U.mgrK, { id, staff_id: ids[0], day: 3, actual: "О", reason: "молба № 12" }, 20)).status, 200, "по-късно — Б → О: да (18.12)");
  eq((await save(U.mgrK, { id, staff_id: ids[0], day: 2, actual: "О", reason: "молба № 12" }, 20)).status, 200, "по-късно — преместване в друг стар ден, пак отсъствие: да");
  const nb = await save(U.admin, { staff_id: ids[0], day: 3, actual: "почивка", reason: "размяна" }, 20);
  eq(nb.status, 200, "admin — стара „почивка“");
  eq((await save(U.mgrK, { id: nb.body.row.id, staff_id: ids[0], day: 3, actual: "Б", reason: "БЛ" }, 20)).body.reason, "window", "стара „почивка“ → Б: не (старото не е отсъствие)");
  eq((await call(r, U.mgrK, { action: "changes_delete", store: "Кърджали", month: "2026-11", id: nb.body.row.id }, at(20))).body.reason, "window", "по-късно — триене на „почивка“: не");
  eq((await save(U.admin, { id, staff_id: ids[0], day: 2, actual: "О", reason: "поправка" }, 20)).status, 200, "admin — да");
  eq((await call(r, U.mgrK, { action: "changes_delete", store: "Кърджали", month: "2026-11", id }, at(20))).status, 200, "по-късно — триене на отсъствие: да (18.12)");
  const reg = regK(r);
  eq((await save(reg, { staff_id: ids[0], day: 25, actual: "О", reason: "предварително" }, 3)).status, 200, "регионален — и бъдещ ден");
  eq((await call(r, reg, { action: "changes_delete", store: "Кърджали", month: "2026-11", id: nb.body.row.id }, at(28))).status, 200, "регионален трие стара „почивка“");
});

Deno.test("2А „Днес“ върху ръчна промяна: старото „реално“ и документът остават в основанието; ръчна редакция → source manual", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const reg = regK(r);
  eq((await call(r, reg, { action: "changes_save", store: "Кърджали", month: "2026-11", staff_id: ids[0], day: 3, actual: "Б", reason: "болничен № 123" }, { now: D3 })).status, 200, "ръчна Б");
  await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "absent", actual: "О" }, { staff_id: ids[1], state: "off" }]);
  eq([r.changes.length, r.changes[0].actual, r.changes[0].source, r.changes[0].reason], [1, "О", "daily", "Дневна присъствена — платен отпуск (беше: Б — болничен № 123)"], "заменена, документът е в основанието");
  await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "absent", actual: "Б" }, { staff_id: ids[1], state: "off" }]);
  eq(r.changes[0].reason, "Дневна присъствена — болничен", "дневна върху дневна — без „беше“");
  eq((await call(r, reg, { action: "changes_save", store: "Кърджали", month: "2026-11", id: r.changes[0].id, staff_id: ids[0], day: 3, actual: "Б", reason: "болничен № 9" }, { now: D3 })).status, 200, "ръчна редакция");
  eq(r.changes[0].source, "manual", "редът губи „дневна“");
});

// ── Пакет 2Б: сигнал за нормата („✅ Днес“ смята с GrafikEngine.presence) и лист за подпис ──────────
Deno.test("2Б daily_get: norm_ctx — кодовете, договорът и нормата от снимката, промените за месеца; само хората на екрана", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const sr = (r.months[0].snapshot as { rows: Record<string, unknown>[] }).rows;
  sr[0].norm = 168; delete sr[1].norm;
  const g = (await dget(r, U.mgrK, { date: "2026-11-03" })).body;
  const nc = g.norm_ctx;
  eq(nc.rows.map((x: { staff_id: string; hours_per_day: number; codes: string[]; norm: number | null }) => [x.staff_id === ids[0], x.hours_per_day, x.codes[1], x.norm]),
    [[true, 8, "Д1/З", 168], [false, 8, "О", null]], "редовете: договор, кодове, норма (липсваща → null)");
  assert(Array.isArray(nc.setup.codes) && Array.isArray(nc.setup.letter_map) && Array.isArray(nc.setup.extra_days) && "season" in nc.setup, "настройката за engine-а");
  assert(Array.isArray(nc.setup.day_codes), "…и празничните смени (day_codes) — „Днес“ превежда буквата по датата като мрежата");
  eq(nc.changes, [], "без промени");
  eq((await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "absent", actual: "Б" }, { staff_id: ids[1], state: "off" }])).body.norm_ctx.changes,
    [{ staff_id: ids[0], day: 3, actual: "Б", planned_letter: "П" }], "daily_save връща norm_ctx с новата промяна");
  r.staff.filter((s) => s.id === ids[1])[0].left_on = "2026-11-02";
  const g2 = (await dget(r, U.mgrK, { date: "2026-11-03" })).body.norm_ctx;
  eq([g2.rows.length, g2.changes.length], [1, 1], "напусналият — нито ред, нито промени");
});

Deno.test("2Б daily_get: чернова → norm_ctx null", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["", "П"]) }] });
  eq((await dget(r, U.mgrK, { date: "2026-11-03" })).body.norm_ctx, null, "чернова");
});

Deno.test("2Б daily_range: седмица през границата на месеца; кой е отбелязал; проверки; права; одит", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "absent", actual: "Б", note: "лист" }, { staff_id: ids[1], state: "off" }]);
  const rng = (who: User, f: Record<string, unknown>) => call(r, who, { action: "daily_range", store: "Кърджали", month: "2026-10", ...f }, { now: D3 });
  const w = await rng(U.mgrK, { from: "2026-10-30", days: 7 });
  eq(w.status, 200, "200");
  eq(w.body.list.map((x: { date: string; filed: boolean }) => [x.date, x.filed]),
    [["2026-10-30", false], ["2026-10-31", false], ["2026-11-01", true], ["2026-11-02", true], ["2026-11-03", true], ["2026-11-04", true], ["2026-11-05", true]], "7 дни, октомври без график");
  const d3 = w.body.list[4];
  eq([d3.daily.marked_by_name, d3.people.length, d3.people[0].planned_letter, d3.people[0].mark.state, d3.people[0].mark.actual, d3.people[0].change.actual],
    ["Управител Кърджали", 2, "П", "absent", "Б", "Б"], "03.11: кой е отбелязал, смяната, реалното");
  eq([w.body.list[5].daily, w.body.list[5].people[0].mark], [null, null], "неотбелязан ден");
  eq(w.body.list[0].people, [], "без график — без хора");
  eq((await rng(U.mgrK, { from: "2026-11-03", days: 1 })).body.list.length, 1, "един ден");
  for (const [f, why] of [[{ from: "2026-11-31", days: 1 }, "няма 31.11"], [{ from: "03.11.2026", days: 1 }, "формат"], [{ from: "2026-11-03", days: 8 }, "над 7"],
    [{ from: "2026-11-03", days: 0 }, "0"], [{ from: "2026-11-03", days: 1.5 }, "не е цяло"], [{ from: "2026-11-03" }, "без дни"]] as [Record<string, unknown>, string][]) {
    eq((await rng(U.mgrK, f)).status, 400, "400 — " + why);
  }
  eq((await rng(U.regSh, { from: "2026-11-03", days: 1 })).status, 403, "чужд обект — 403");
  eq((await rng(U.trz, { from: "2026-11-03", days: 1 })).status, 200, "ТРЗ чете");
  assert(r.gaudits.some((e) => e.event === "grafik_view_daily_range" && e.store_name === "Кърджали" && e.success), "четенето — в одита");
  eq((await call(r, U.mgrK, { action: "log", what: "print_daily", store: "Кърджали", month: "2026-11" }, { now: D3 })).status, 200, "log print_daily");
  assert(r.gaudits.some((e) => e.event === "grafik_print_daily"), "печатът — в одита");
});

// ── Т.3 майчинство (решение на Тенчо 02.12.2026, избор 1 — А, избор 2 — А) ─────────────────
Deno.test("т.3 inMaternity / maternityError: граници, без край, проверки", () => {
  const s = { maternity_from: "2026-11-10", maternity_to: "2026-11-20" };
  eq(["2026-11-09", "2026-11-10", "2026-11-20", "2026-11-21"].map((d) => inMaternity(s, d)), [false, true, true, false], "от и до — включително");
  eq(inMaternity({ maternity_from: "2026-11-10", maternity_to: null }, "2027-05-01"), true, "без „до“ — без край");
  eq(inMaternity({}, "2026-11-15"), false, "без период");
  eq(inMaternity({ maternity_to: "2026-11-20" }, "2026-11-15"), false, "„до“ без „от“ — не важи");
  eq(maternityError(null, null), null, "празно");
  eq(maternityError("2026-11-10", null), null, "само от");
  eq(maternityError("2026-11-10", "2026-11-10"), null, "един ден");
  eq(maternityError(null, "2026-11-10") !== null, true, "до без от");
  eq(maternityError("2026-11-10", "2026-11-09") !== null, true, "до преди от");
  eq(maternityError("2026-02-30", null) !== null, true, "несъществуваща дата");
  eq(maternityError(5, null) !== null, true, "не е текст");
});

Deno.test("т.3 staff_save: майчинство — запис, изчистване, отказ при „до“ преди „от“ / без „от“", async () => {
  const r = new MemRepo();
  const [id] = kStaff(r);
  const save = (fields: Record<string, unknown>) => call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id, fields });
  const a = await save({ maternity_from: "2026-11-10", maternity_to: "" });
  eq([a.status, a.body.staff.maternity_from, a.body.staff.maternity_to], [200, "2026-11-10", null], "от без до; празното → null");
  const b = await save({ maternity_to: "2026-11-05" });
  eq([b.status, b.body.reason], [400, "maternity"], "до преди текущото от");
  eq((await save({ maternity_to: "2027-03-31" })).body.staff.maternity_to, "2027-03-31", "до спрямо текущото от");
  eq((await save({ maternity_from: "" })).body.reason, "maternity", "махнато „от“ при останало „до“");
  const c = await save({ maternity_from: null, maternity_to: null });
  eq([c.status, c.body.staff.maternity_from, c.body.staff.maternity_to], [200, null, null], "изчистено");
  const n = await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", fields: { short_name: "МАЙКА", full_name: "Нова Майка", maternity_to: "2026-12-01" } });
  eq(n.body.reason, "maternity", "нов служител: до без от");
});

Deno.test("т.3 activeInMonth: целият месец в майчинство → не; частично със смени → да; промяната бие", () => {
  const S = "2026-11-01", D = 30, fill = (v: string) => new Array(30).fill(v);
  eq(activeInMonth({ maternity_from: "2026-10-01" }, fill(""), {}, S, D), false, "целият месец (без край)");
  eq(activeInMonth({ maternity_from: "2026-11-01", maternity_to: "2026-11-30" }, fill("П"), {}, S, D), false, "периодът бие буквите");
  eq(activeInMonth({ maternity_from: "2026-11-16" }, fill("П"), {}, S, D), true, "до 15-и на смяна");
  eq(activeInMonth({ maternity_from: "2026-10-01" }, fill(""), { 10: "ЛД" }, S, D), true, "промяна ЛД бие майчинството");
  eq(activeInMonth({ maternity_from: "2026-12-01" }, fill(""), {}, S, D), true, "започва след месеца — празен ред, активен");
});

Deno.test("т.3 submit: целият месец в майчинство — празен ред не спира; смяна в ден на майчинство — спира", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  const st = r.staff.filter((s) => s.id === ids[1])[0];
  st.maternity_from = "2026-10-15";
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[1], letters: L30() }] });
  const s = snap(ids); s.rows[1].norm = 88;   // дори с грешна норма от браузъра — целият месец е майчинство
  const ok = await sub(r, s);
  eq([ok.status, ok.body.status], [200, "submitted"], "подаден");
  const r2 = new MemRepo();
  const ids2 = await filled(r2);
  r2.staff.filter((x) => x.id === ids2[0])[0].maternity_from = "2026-11-01";
  r2.staff.filter((x) => x.id === ids2[0])[0].maternity_to = "2026-11-10";
  const x = await sub(r2, snap(ids2));
  eq([x.status, x.body.reason], [409, "off_norm"], "отказ");
  eq(x.body.issues, [nm(r2, ids2[0]) + ": 01.11 е в майчинство — махни „П“"], "денят и буквата");
});

Deno.test("т.3 daily_get: в майчинство на датата — не се отбелязва и не е в missing", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const st = r.staff.filter((s) => s.id === ids[1])[0];
  st.maternity_from = "2026-11-03"; st.maternity_to = "2026-11-03";
  const g = await dget(r, U.mgrK, { date: "2026-11-03" });
  eq(g.body.people.map((p: { staff_id: string }) => p.staff_id), [ids[0]], "само другият");
  eq(g.body.norm_ctx.rows.length, 1, "и в norm_ctx — само хората на екрана");
  const sv = await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "present" }]);
  eq(sv.status, 200, "записът не иска отметка за човека в майчинство");
  const g2 = await dget(r, U.mgrK, { date: "2026-11-02" });
  eq(g2.body.people.length, 2, "ден преди майчинството — и двамата");
  const nw = nid();
  r.staff.push({ id: nw, store_name: "Кърджали", short_name: "НМ", full_name: "Нова В Майчинство", sort_order: 0, left_on: null, maternity_from: "2026-11-01" });
  eq((await dget(r, U.mgrK, { date: "2026-11-03" })).body.missing, [], "нов човек в майчинство — не е „липсващ“");
});

Deno.test("т.3 overview: „Активни“ — целият месец в майчинство не се брои", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["П"]) }, { staff_id: ids[1], letters: L30() }] });
  r.staff.filter((s) => s.id === ids[1])[0].maternity_from = "2026-09-01";
  const k = ((await call(r, U.admin, { action: "overview", month: "2026-11" })).body.stores as { store: string; staff: number; active: number | null }[]).filter((s) => s.store === "Кърджали")[0];
  eq([k.staff, k.active], [2, 1], "2 служители, 1 активен");
});

// ── Т.6 — „Не влиза в човекочасовете на обекта“ (02.12.2026): слага / маха само admin.
Deno.test("т.6 staff_save: отметката — admin да; управител / регионален — само непроменена; не-булева → 400", async () => {
  const r = new MemRepo();
  const [id] = kStaff(r);
  const save = (who: User, fields: Record<string, unknown>, store = "Кърджали", sid: string | null = id) =>
    call(r, who, { action: "staff_save", store, ...(sid ? { id: sid } : {}), fields });
  const m1 = await save(U.mgrK, { not_in_store_hours: true });
  eq([m1.status, m1.body.reason], [403, "forbidden"], "управителят не слага");
  eq(r.staff.filter((x) => x.id === id)[0].not_in_store_hours === true, false, "и не е записано");
  const a1 = await save(U.admin, { not_in_store_hours: true });
  eq([a1.status, a1.body.staff.not_in_store_hours], [200, true], "admin слага");
  eq(r.audits.filter((e) => e.event === "grafik_staff_update").length >= 1, true, "в одита");
  const m2 = await save(U.mgrK, { note: "бележка", not_in_store_hours: true });
  eq([m2.status, m2.body.staff.not_in_store_hours, m2.body.staff.note], [200, true, "бележка"], "управителят пази формуляра с непроменената отметка");
  eq((await save(U.mgrK, { not_in_store_hours: false })).status, 403, "управителят не маха");
  eq((await save(U.admin, { not_in_store_hours: "да" })).status, 400, "не-булева стойност");
  const n1 = await save(U.mgrK, { short_name: "НОВ6", full_name: "Нов Шести", not_in_store_hours: true }, "Кърджали", null);
  eq(n1.status, 403, "нов служител с отметка от управител — отказ");
  const n2 = await save(U.mgrK, { short_name: "НОВ7", full_name: "Нов Седми", not_in_store_hours: false }, "Кърджали", null);
  eq([n2.status, n2.body.staff.not_in_store_hours === true], [200, false], "нов служител без отметка — минава");
  const sid = nid();
  r.staff.push({ id: sid, store_name: "Шумен", short_name: "Ш1", full_name: "Шумен Едно", sort_order: 0, left_on: null });
  eq((await save(U.admReg, { not_in_store_hours: true }, "Шумен", sid)).status, 403, "admin-регионален (kind regional) — не");
  eq((await save(U.admin, { not_in_store_hours: false })).body.staff.not_in_store_hours, false, "admin маха");
});

Deno.test("т.6 daily_get: с отметката — не се отбелязва и не е в missing; записът не я иска", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  r.staff.filter((s) => s.id === ids[1])[0].not_in_store_hours = true;
  const g = await dget(r, U.mgrK, { date: "2026-11-03" });
  eq(g.body.people.map((p: { staff_id: string }) => p.staff_id), [ids[0]], "само другият");
  eq(g.body.norm_ctx.rows.length, 1, "и в norm_ctx — само хората на екрана");
  eq((await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "present" }])).status, 200, "записът минава без него");
  const nw = nid();
  r.staff.push({ id: nw, store_name: "Кърджали", short_name: "РЕГ", full_name: "Нов Регионален", sort_order: 0, left_on: null, not_in_store_hours: true });
  eq((await dget(r, U.mgrK, { date: "2026-11-03" })).body.missing, [], "нов с отметката — не е „липсващ“");
});

Deno.test("т.6 overview: „Служители“ го брои, „Активни“ — не", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["П"]) }, { staff_id: ids[1], letters: L30(["П"]) }] });
  r.staff.filter((s) => s.id === ids[1])[0].not_in_store_hours = true;
  const k = ((await call(r, U.admin, { action: "overview", month: "2026-11" })).body.stores as { store: string; staff: number; active: number | null }[]).filter((s) => s.store === "Кърджали")[0];
  eq([k.staff, k.active], [2, 1], "2 служители, 1 активен");
});

// ── Т.4 — Смени и букви (02.12.2026, модел А): admin + ТРЗ пишат (общо и по магазин), регионалният само гледа.
const LS = (f: Record<string, unknown>, id?: string) => ({ action: "letter_save", fields: f, ...(id ? { id } : {}) });
const vr = (r: MemRepo) => { r.stores.push("Враца"); return r; };
const ZD = { vtr_id: VTR, store_name: "Враца", letter: "ЗД", day_kind: "З1", code: "Д5/З", internal_hours: 10.5, internal_start: "08:00", internal_end: "19:30", valid_from: "2026-12-01" };

Deno.test("т.4 letterRows: магазинният ред бие общия само за своя ключ и докато е валиден", () => {
  const base = { vtr_id: VTR, valid_from: null, valid_to: null };
  const rows = [
    { ...base, letter: "ЗД", day_kind: "З1", code: "Д4/З" },
    { ...base, letter: "ЗД", day_kind: "З2", code: "Д4/З" },
    { ...base, letter: "П", day_kind: "З1", code: "Д5/1", hours_per_day: 4 },
    { ...base, letter: "ЗД", day_kind: "З1", code: "Д5/З", store_name: "Враца", internal_hours: "10.5", internal_start: "08:00:00", internal_end: "19:30:00", valid_from: "2026-12-01" },
    { ...base, letter: "П", day_kind: "З1", code: "Д1/З", store_name: "Враца", internal_hours: 8, flex: false, in_hint: true },
  ];
  const nov = letterRows(rows, VTR, "2026-11-01");
  eq(nov.filter((l) => l.letter === "ЗД" && l.day_kind === "З1").map((l) => l.code), ["Д4/З"], "ноември — магазинният ред още не важи");
  const dec = letterRows(rows, VTR, "2026-12-01");
  const zd = dec.filter((l) => l.letter === "ЗД" && l.day_kind === "З1");
  eq(zd.map((l) => [l.code, l.internal_hours, l.internal_start, l.internal_end, l.store]), [["Д5/З", 10.5, "08:00", "19:30", true]], "декември — само магазинният");
  eq(dec.filter((l) => l.letter === "ЗД" && l.day_kind === "З2").map((l) => l.code), ["Д4/З"], "З2 — общият остава");
  const p = dec.filter((l) => l.letter === "П");
  eq(p.map((l) => [l.code, l.hours_per_day]).sort(), [["Д1/З", null], ["Д5/1", 4]], "П при 8 ч. от магазина, при 4 ч. — общият (друг ключ)");
  eq(p.filter((l) => l.store)[0].flex, false, "flex минава");
  eq(dec.filter((l) => !l.store).map((l) => Object.keys(l).sort().join(",")).filter((k, i, a) => a.indexOf(k) === i), ["code,day_kind,hours_per_day,letter"], "общите — точно както досега (без новите полета)");
});

Deno.test("т.4 letterRowError: 11 ч. през зимата с летен код — няма; часове над кода — може (09.12.2026)", () => {
  const d4l = { hours: 11, kind: "work", seasons: ["Л"] }, d5z = { hours: "10.5", kind: "work", seasons: ["З"] };
  assert(letterRowError({ day_kind: "З1", hours_per_day: null, internal_hours: 11, code: "Д4/Л" }, d4l, true)!.indexOf("само за сезон Л") >= 0, "Д4/Л не е за зимата");
  eq(letterRowError({ day_kind: "З1", hours_per_day: null, internal_hours: 11, code: "Д5/З" }, d5z, true), null, "11 върху Д5/З 10,5 — може (ЛД = 11 ч.)");
  eq(letterRowError({ day_kind: "З1", hours_per_day: null, internal_hours: 12, code: "Д4/З" }, { hours: 10, kind: "work", seasons: ["З"] }, true), null, "12 върху 10-часов код — може");
  eq(letterRowError({ day_kind: "З1", hours_per_day: null, internal_hours: 10.5, code: "Д5/З" }, d5z, true), null, "точно на кода — може");
  eq(letterRowError({ day_kind: "Л", hours_per_day: null, internal_hours: 11, code: "Д4/Л" }, d4l, true), null, "лятото — може");
  eq(letterRowError({ day_kind: "Н", hours_per_day: null, internal_hours: 9, code: "Д6/1" }, { hours: 9, kind: "work", seasons: null }, true), null, "неделя, код без сезон");
  assert(letterRowError({ day_kind: "З1", hours_per_day: null, internal_hours: null, code: "Д5/З" }, d5z, true)!.indexOf("задължителни") >= 0, "нов работен ред без часове");
  eq(letterRowError({ day_kind: "З1", hours_per_day: null, internal_hours: null, code: "Д5/З" }, d5z, false), null, "заварен ред с NULL — може");
  assert(letterRowError({ day_kind: "З1", hours_per_day: null, internal_hours: 8, code: "Б" }, { hours: null, kind: "absence", seasons: null }, true)!.indexOf("Отсъствие") >= 0, "отсъствие без часове");
  assert(letterRowError({ day_kind: "З1", hours_per_day: 4, internal_hours: 4, code: "Д1/З" }, { hours: 8, kind: "work", seasons: ["З"] }, true)!.indexOf("по-дълъг от договора") >= 0, "8-часов код при 4 ч.");
  assert(letterRowError({ day_kind: "З1", hours_per_day: null, internal_hours: 8, code: "X" }, null, true)!.indexOf("го няма") >= 0, "непознат код");
});

Deno.test("т.4 права: shifts_get — admin / ТРЗ / регионален четат, управител не; запис — само admin и ТРЗ", async () => {
  const r = vr(new MemRepo());
  for (const [u, st] of [[U.admin, 200], [U.trz, 200], [U.regSh, 200], [U.admReg, 200], [U.mgrK, 403]] as [User, number][]) {
    eq((await call(r, u, { action: "shifts_get" })).status, st, "shifts_get " + u.email);
  }
  eq((await call(r, U.admin, { action: "shifts_get" })).body.can_edit, true, "admin пише");
  eq((await call(r, U.trz, { action: "shifts_get" })).body.can_edit, true, "ТРЗ пише");
  eq((await call(r, U.admReg, { action: "shifts_get" })).body.can_edit, false, "регионалният — само гледа");
  const g = (await call(r, U.trz, { action: "shifts_get" })).body;
  eq([g.codes.length, g.letters.length, g.stores.indexOf("Враца") >= 0, g.vtrs.length], [7, 20, true, 1], "кодове, букви, магазини, ВТР");
  for (const u of [U.admReg, U.regSh, U.mgrK]) {
    eq((await call(r, u, LS(ZD))).status, 403, "letter_save " + u.email);
    eq((await call(r, u, { action: "code_save", fields: { vtr_id: VTR, code: "Д9", kind: "work", hours: 8 } })).status, 403, "code_save " + u.email);
  }
  r.access.push({ id: nid(), list: "view", email: "t.ivanova@temax.bg", note: null });
  eq((await call(r, U.regSh, { action: "shifts_get" })).body.can_edit, false, "„гледа“ — чете, не пише");
  r.access = r.access.filter((x) => x.email !== "ten.tenev@temax.bg").concat([{ id: nid(), list: "view", email: "ten.tenev@temax.bg", note: null }]);
  eq((await call(r, U.admin, LS(ZD))).status, 403, "admin с роля „гледа“ в графика — не пише");
});

Deno.test("т.4 letter_save: Враца ЗД → Д5/З 10,5 ч.; отказите с ясен текст", async () => {
  const r = vr(new MemRepo());
  const ok = await call(r, U.trz, LS(ZD));
  eq(ok.status, 200, "ТРЗ записва магазинен ред");
  const row = ok.body.row;
  eq([row.store_name, row.letter, row.code, row.internal_hours, row.updated_by, row.valid_to], ["Враца", "ЗД", "Д5/З", 10.5, "trz@temax.bg", null], "записът");
  assert(r.audits.some((a) => a.event === "grafik_letter_create" && a.store_name === "Враца"), "одит с магазина");
  const bad = async (f: Record<string, unknown>, part: string, what: string) => {
    const x = await call(r, U.admin, LS({ ...ZD, valid_from: "2027-01-01", ...f }));
    eq(x.status, 400, what);
    assert(String(x.body.error || x.body.message || JSON.stringify(x.body)).indexOf(part) >= 0, what + " — текст: " + JSON.stringify(x.body));
  };
  await bad({ letter: "ЛД", code: "Д4/Л", internal_hours: 11, internal_end: "20:00" }, "само за сезон Л", "ЛД 11 ч. през зимата");
  const ld11 = await call(r, U.admin, LS({ ...ZD, letter: "ЛД", valid_from: "2027-02-01", internal_hours: 11, internal_start: "08:00", internal_end: "20:00" }));
  eq([ld11.status, ld11.body.row && ld11.body.row.code, ld11.body.row && ld11.body.row.internal_hours], [200, "Д5/З", 11], "11 ч. върху 10,5-часов код — записва се (09.12.2026)");
  await bad({ internal_hours: 12.5 }, "0,5", "12,5 ч. — над 12");
  await bad({ internal_hours: 10.3 }, "0,5", "10,3 ч.");
  await bad({ internal_hours: null }, "задължителни", "без часове");
  await bad({ store_name: "Несъществуващ" }, "Непознат магазин", "магазин");
  await bad({ letter: "12" }, "Буква", "число вместо буква");
  await bad({ letter: "ЗДДДД" }, "Буква", "5 знака");
  await bad({ day_kind: "З3" }, "Вид ден", "вид ден");
  await bad({ code: "Д9" }, "го няма", "непознат код");
  await bad({ internal_end: null }, "и двата", "само „от“");
  await bad({ internal_start: "8:00" }, "ЧЧ:ММ", "час без водеща нула");
  await bad({ hours_per_day: 8 }, "Договор", "договор 8 → празно");
  await bad({ valid_from: "2026-10-01" }, "го няма", "Д5/З преди 01.11 — кодът не важи");
  await bad({ password_hash: "x" }, "Непозволено поле", "чуждо поле");
  const dup = await call(r, U.admin, LS(ZD));
  eq(dup.status, 200, "MemRepo няма уникален ключ — проверява се отделно в базата (сухия тест)");
  eq((await call(r, U.admin, LS({ ...ZD, letter: "зд", valid_from: "2027-02-01" }))).body.row.letter, "ЗД", "малки букви → главни");
});

Deno.test("т.4 letter_save редакция: само EDIT полетата; заварен ред с NULL часове остава редактируем", async () => {
  const r = new MemRepo();
  const gen = r.admin.grafik_letter_map.filter((x) => x.letter === "ЗД" && x.day_kind === "З1")[0];
  gen.code = "Д4/З";
  const e1 = await call(r, U.admin, LS({ valid_to: "2026-12-31" }, gen.id as string));
  eq(e1.status, 200, "общ ред — „валиден до“ без вътрешни часове");
  eq([gen.valid_to, gen.internal_hours, gen.updated_by], ["2026-12-31", null, "ten.tenev@temax.bg"], "записът");
  eq((await call(r, U.admin, LS({ letter: "ЛД" }, gen.id as string))).status, 400, "буквата не се сменя");
  eq((await call(r, U.admin, LS({ store_name: "Враца" }, gen.id as string))).status, 400, "магазинът не се сменя");
  eq((await call(r, U.admin, LS({ internal_hours: 10.5 }, gen.id as string))).status, 200, "10,5 върху Д4/З (10 ч.) — може (09.12.2026)");
  eq((await call(r, U.admin, LS({ internal_hours: 12.5 }, gen.id as string))).status, 400, "12,5 — над 12");
  eq((await call(r, U.admin, LS({ internal_hours: 10, flex: true, in_hint: false }, gen.id as string))).status, 200, "10 върху Д4/З — да");
  eq([gen.internal_hours, gen.flex, gen.in_hint], [10, true, false], "записано");
  eq((await call(r, U.admin, LS({ internal_start: "08:00" }, gen.id as string))).status, 400, "само „от“ при редакция");
  eq((await call(r, U.admin, LS({ flex: "да" }, gen.id as string))).status, 400, "flex не е boolean");
  eq((await call(r, U.admin, LS({ valid_to: "2026-12-31" }, nid()))).status, 404, "непознат ред");
  const ev = r.gaudits.filter((a) => a.event === "grafik_letter_update");
  eq(ev.length, 3, "одит на всяка редакция");
});

Deno.test("т.4 letter_delete: само магазинен ред; после важи общият (и в клетката)", async () => {
  const r = vr(new MemRepo());
  const mk = await call(r, U.trz, LS({ ...ZD, letter: "ЗД1", valid_from: null }));
  eq(mk.status, 200, "нова буква само за Враца");
  eq((await r.letterSet("Враца")).indexOf("ЗД1") >= 0, true, "Враца я има в клетката");
  eq((await r.letterSet("Кърджали")).indexOf("ЗД1") >= 0, false, "Кърджали — не");
  const gen = r.admin.grafik_letter_map.filter((x) => !x.store_name)[0];
  eq((await call(r, U.admin, { action: "letter_delete", id: gen.id })).status, 400, "общ ред не се трие");
  eq((await call(r, U.admReg, { action: "letter_delete", id: mk.body.row.id })).status, 403, "регионалният не трие");
  eq((await call(r, U.admin, { action: "letter_delete", id: mk.body.row.id })).status, 200, "admin трие магазинния");
  eq((await r.letterSet("Враца")).indexOf("ЗД1") >= 0, false, "изчезна");
  assert(r.audits.some((a) => a.event === "grafik_letter_delete" && a.store_name === "Враца"), "одит");
});

Deno.test("т.4 save_rows: буквата на магазина минава в неговия график, в чуждия — bad_cells", async () => {
  const r = new MemRepo();
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, store_name: "Кърджали", letter: "ЗД1", day_kind: "З1", code: "Д5/З", internal_hours: 10.5, valid_from: null, valid_to: null });
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, store_name: "Шумен", letter: "ШМ", day_kind: "З1", code: "Д5/З", internal_hours: 10.5, valid_from: null, valid_to: null });
  const ids = kStaff(r);
  eq((await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["ЗД1"]) }] })).status, 200, "своята буква");
  const x = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["ШМ"]) }] });
  eq([x.status, x.body.reason], [400, "bad_cells"], "чуждата буква");
  const lm = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body.setup.letter_map as { letter: string }[];
  eq([lm.some((l) => l.letter === "ЗД1"), lm.some((l) => l.letter === "ШМ")], [true, false], "load_month носи само своите");
});

// ── Т.3 (Станислава, 03.12.2026): ЗД/1 — Д5/З само в Зима 1, неделя → Д6/1; новата буква навсякъде.
const ZD1 = (r: MemRepo) => {
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, letter: "ЗД/1", day_kind: "З1", code: "Д5/З", internal_hours: 10.5, internal_start: "08:00", internal_end: "19:30", valid_from: null, valid_to: null });
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, letter: "ЗД/1", day_kind: "Н", code: "Д6/1", internal_hours: 9, internal_start: "08:30", internal_end: "18:30", valid_from: null, valid_to: null });
  return r;
};

Deno.test("т.3 ЗД/1: името — с „/“ + 1–2 знака; letter_save го приема (общо)", async () => {
  for (const ok1 of ["ЗД/1", "ЗД/12", "ЛД", "ЗД1", "Д/А"]) eq(LETTER_RE.test(ok1), true, ok1);
  for (const no of ["ЗД/", "ЗД/123", "/1", "зд/1", "ЗД//1", "ЗД/1/2"]) eq(LETTER_RE.test(no), false, no);
  const r = new MemRepo();
  const a = await call(r, U.admin, LS({ vtr_id: VTR, letter: "ЗД/1", day_kind: "З1", code: "Д5/З", internal_hours: 10.5, internal_start: "08:00", internal_end: "19:30" }));
  eq(a.status, 200, "общ ред З1: " + JSON.stringify(a.body));
  const b = await call(r, U.admin, LS({ vtr_id: VTR, letter: "ЗД/1", day_kind: "Н", code: "Д6/1", internal_hours: 9, internal_start: "08:30", internal_end: "18:30" }));
  eq(b.status, 200, "неделя → Д6/1: " + JSON.stringify(b.body));
  eq((await r.letterSet("Кърджали")).indexOf("ЗД/1") >= 0, true, "в клетката на всички магазини");
  const bad = await call(r, U.admin, LS({ vtr_id: VTR, letter: "ЗД/123", day_kind: "З1", code: "Д5/З", internal_hours: 10.5, internal_start: "08:00", internal_end: "19:30" }));
  eq([bad.status, String(bad.body.message).indexOf("ЗД/1") >= 0], [400, true], "твърде дълго след „/“ — текстът дава пример");
});

/* 16.12.2026 (сесия grafik-raboten-dopalnenia, решение на Тенчо): буква без смяна за сезона се приема като всяка друга —
   заменя „Зима 2 — отказ с ясен текст“ (т.3, 03.12.2026). */
Deno.test("т.3 ЗД/1 save_rows: Зима 1 — да; Зима 2 — от 16.12.2026 също да (и в неделя)", async () => {
  const r = ZD1(new MemRepo());
  const ids = kStaff(r);
  const nov = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["ЗД/1", "ЗД/1"]) }] });
  eq(nov.status, 200, "ноември (З1): " + JSON.stringify(nov.body));
  const jan = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2027-01", rows: [{ staff_id: ids[0], letters: L30(["", "", "ЗД/1", "ЗД/1"]) }] });
  eq(jan.status, 200, "януари (З2) — приема се: " + JSON.stringify(jan.body));
  eq(r.rows.filter((x) => x.staff_id === ids[0]).length, 2, "и двата месеца са записани");
});

Deno.test("т.3 letterSeasonMsg: едно правило за мрежата и „Промени“ / „Днес“", () => {
  const lm = [{ letter: "ЗД/1", day_kind: "З1" }, { letter: "ЗД/1", day_kind: "Н" }, { letter: "ЗД", day_kind: "З2" }];
  // 16.12.2026 (grafik-raboten-dopalnenia): проверката е отменена — винаги null (заменя „Зима 2 / лято — отказ“).
  eq(letterSeasonMsg({ season: "З1", letter_map: lm }, "ЗД/1"), null, "Зима 1 — може");
  eq(letterSeasonMsg({ season: "З2", season_label: "Зима 2 (до 19:00)", letter_map: lm }, "ЗД/1"), null, "Зима 2 — може (16.12.2026)");
  eq(letterSeasonMsg({ season: "Л", letter_map: lm }, "ЗД/1"), null, "лято — може (16.12.2026)");
  eq([letterSeasonMsg({ season: "З2", letter_map: lm }, "ЗД"), letterSeasonMsg({ season: "З2", letter_map: lm }, "Б"), letterSeasonMsg({ season: "З2", letter_map: lm }, "8"), letterSeasonMsg({ season: null, letter_map: lm }, "ЗД/1")],
    [null, null, null, null], "с ред / без редове (почивка, Б) / часове / без сезон — без отказ");
});

Deno.test("т.3 extraWork / onShift / markError / activeInMonth: новата буква е смяна", () => {
  const setup = { codes: [{ code: "Д5/З", kind: "work" }, { code: "Б", kind: "absence" }, { code: "К", kind: "trip" }], letter_map: [
    { letter: "ЗД/1", code: "Д5/З" }, { letter: "ЛД", code: "Д5/З" }, { letter: "ХБ", code: "Б" }, { letter: "КК", code: "К" }] };
  const x = extraWork(setup);
  eq(x, { "ЗД/1": "work", "КК": "trip" }, "само новите, работни / командировка");
  eq([onShift("ЗД/1"), onShift("ЗД/1", x), onShift("КК", x), onShift("ХБ", x), onShift("ЛД")], [false, true, true, false, true], "onShift");
  eq(markError({ state: "present" }, "ЗД/1", x), null, "дошъл на ЗД/1");
  eq(markError({ state: "other_shift", actual: "ЗД/1" }, "П", x), null, "друга смяна → ЗД/1");
  eq(markError({ state: "other_shift", actual: "КК" }, "П", x), "смяната е една от: ЛД, ЗД, П, В, М, ЗД/1 — или часове (0,5–24 през 0,5)", "командировката не е „смяна“");
  eq(activeInMonth({}, ["ЗД/1", "Б"], {}, "2026-11-01", 30), true, "само ЗД/1 и Б — активен");
  eq(activeInMonth({}, ["Б", "Б"], {}, "2026-11-01", 30), false, "само Б — не");
});

Deno.test("т.3 ЗД/1 в „Днес“ и „Промени“: на смяна; друга смяна → ЗД/1; промяна с ЗД/1", async () => {
  const r = ZD1(new MemRepo());
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [
    { staff_id: ids[0], letters: L30(["", "ЗД/1", "П"]) }, { staff_id: ids[1], letters: L30(["", "О", "", "НО"]) },
  ] });
  eq((await sub(r, snap(ids))).status, 200, "подаден");
  const g = (await dget(r, U.mgrK, { date: "2026-11-02" })).body;
  const p0 = (g.people as { staff_id: string; on_shift: boolean }[]).filter((p) => p.staff_id === ids[0])[0];
  eq(p0.on_shift, true, "ЗД/1 по график → на смяна");
  const g3 = await dget(r, U.mgrK, { date: "2026-11-03" });
  const s3 = await dsave(r, U.mgrK, "2026-11-03", pmarks(g3, { [ids[0]]: { state: "other_shift", actual: "ЗД/1" } }));
  eq(s3.status, 200, "друга смяна ЗД/1: " + JSON.stringify(s3.body));
  eq(r.changes.filter((c) => c.staff_id === ids[0] && c.day === 3).map((c) => c.actual), ["ЗД/1"], "ред в „Промени“");
  const c = await chg(r, U.mgrK, { staff_id: ids[0], day: 5, actual: "ЗД/1", reason: "размяна" });
  eq(c.status, 200, "changes_save с ЗД/1: " + JSON.stringify(c.body));
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 3, actual: "ХХ", reason: "x" })).body.reason, "bad_request", "непозната — не");
});

Deno.test("т.4 code_save: нов код, записан не се пипа освен край / легенда / ред", async () => {
  const r = new MemRepo();
  const c = await call(r, U.trz, { action: "code_save", fields: { vtr_id: VTR, code: "Д7/З", kind: "work", hours: 11, seasons: ["З"], start_time: "08:00", end_time: "20:00", valid_from: "2027-01-01", legend: "зимен 11 ч." } });
  eq(c.status, 200, "ТРЗ добавя код");
  eq([c.body.row.hours, c.body.row.seasons, c.body.row.start_time, c.body.row.sort_order], [11, ["З"], "08:00", 500], "полетата");
  assert(r.audits.some((a) => a.event === "grafik_code_create"), "одит");
  const bad = async (f: Record<string, unknown>, what: string) => eq((await call(r, U.admin, { action: "code_save", fields: { vtr_id: VTR, code: "Д8", kind: "work", hours: 8, ...f } })).status, 400, what);
  await bad({ hours: 8.3 }, "8,3 ч.");
  await bad({ hours: 13 }, "13 ч.");
  await bad({ hours: null }, "работен без часове");
  await bad({ kind: "absence" }, "отсъствие с часове");
  await bad({ kind: "x" }, "вид");
  await bad({ code: "Д 8" }, "интервал");
  await bad({ seasons: ["З1"] }, "сезон З1 (кодът е З / Л)");
  await bad({ seasons: [] }, "празен списък сезони");
  await bad({ start_time: "08:00" }, "само „от“");
  await bad({ vtr_id: nid() }, "непознато ВТР");
  eq((await call(r, U.admin, { action: "code_save", fields: { vtr_id: VTR, code: "Майч2", kind: "absence" } })).status, 200, "отсъствие без часове");
  const id = c.body.row.id;
  eq((await call(r, U.admin, { action: "code_save", id, fields: { hours: 10, legend: "x" } })).status, 400, "часовете на записан код — не (и с позволено поле до тях)");
  eq((await call(r, U.admin, { action: "code_save", id, fields: { start_time: "09:00", sort_order: 1 } })).status, 400, "от–до на записан код — не");
  eq([c.body.row.hours, c.body.row.legend], [11, "зимен 11 ч."], "нищо не е записано наполовина");
  eq((await call(r, U.admin, { action: "code_save", id, fields: { valid_to: "2026-12-31" } })).status, 400, "край преди начало");
  const st = await call(r, U.admin, { action: "code_save", id, fields: { valid_to: "2027-03-31", legend: "до края на зимата", sort_order: 45 } });
  eq([st.status, st.body.row.valid_to, st.body.row.legend, st.body.row.sort_order, st.body.row.hours], [200, "2027-03-31", "до края на зимата", 45, 11], "спиране + легенда, часовете същите");
  eq((await call(r, U.admin, { action: "admin_save", table: "grafik_vtr_codes", fields: { hours: 12 } })).status, 400, "admin_save не пише в кодовете");
  eq((await call(r, U.admin, { action: "admin_save", table: "grafik_vtr_codes", id, fields: { hours: 12 } })).status, 400, "и при редакция");
});

// ── Т.4 „извън сезона“ (решение на Тенчо 02.12.2026 — Монтана работи до 20:00 и през зимата):
// само admin, само ред на магазин, с отметка и причина; одит. Общите редове и ТРЗ — досегашната проверка.
const MLD = { ...ZD, letter: "ЛД", code: "Д4/Л", internal_hours: 11, internal_start: "08:00", internal_end: "20:00" };
const OS = (f: Record<string, unknown>, reason?: unknown, id?: string) => ({ ...LS(f, id), off_season: true, off_season_reason: reason });

Deno.test("т.4 offSeason: Д4/Л през зимата — да; лятото, неделята, код без сезон — не", () => {
  const d4l = { seasons: ["Л"] };
  eq([offSeason("З1", d4l), offSeason("З2", d4l), offSeason("Л", d4l), offSeason("Н", d4l)], [true, true, false, false], "Д4/Л");
  eq([offSeason("З1", { seasons: null }), offSeason("З1", { seasons: [] }), offSeason("З1", null)], [false, false, false], "без сезон / без код");
  eq(letterRowError({ day_kind: "З1", hours_per_day: null, internal_hours: 11, code: "Д4/Л" }, { hours: 11, kind: "work", seasons: ["Л"] }, true, true), null, "позволено → без грешка");
  eq(letterRowError({ day_kind: "З1", hours_per_day: null, internal_hours: 11.5, code: "Д4/Л" }, { hours: 11, kind: "work", seasons: ["Л"] }, true, true), null,
    "извън сезона — часове над кода също може (09.12.2026)");
});

Deno.test("т.4 извън сезона: admin записва ЛД · З1 → Д4/Л за магазина, с причина; одит", async () => {
  const r = vr(new MemRepo());
  const x = await call(r, U.admin, OS(MLD, "  Работи до 20:00 и през зимата  "));
  eq(x.status, 200, "записано: " + JSON.stringify(x.body));
  eq([x.body.row.store_name, x.body.row.letter, x.body.row.day_kind, x.body.row.code, x.body.row.internal_hours], ["Враца", "ЛД", "З1", "Д4/Л", 11], "редът");
  eq("off_season" in x.body.row || "off_season_reason" in x.body.row, false, "отметката не е колона — смята се от кода и вида ден");
  const a = r.gaudits.filter((e) => e.event === "grafik_letter_create").pop()!;
  const d = a.details as Record<string, unknown>;
  eq([d.off_season, d.off_season_reason, a.store_name], [true, "Работи до 20:00 и през зимата", "Враца"], "одит: отметка, причина (без интервалите), магазин");
  const y = await call(r, U.admin, OS({ ...MLD, day_kind: "З2" }, "Работи до 20:00"));
  eq(y.status, 200, "З2 — също");
  // редакция на същия ред: пак с отметка и причина
  eq((await call(r, U.admin, LS({ valid_to: "2027-02-28" }, x.body.row.id))).status, 400, "редакция без отметка — отказ (кодът още е извън сезона)");
  const e = await call(r, U.admin, OS({ valid_to: "2027-02-28" }, "Краят на зимата", x.body.row.id));
  eq(e.status, 200, "редакция с отметка и причина");
  const u = r.gaudits.filter((g) => g.event === "grafik_letter_update").pop()!.details as Record<string, unknown>;
  eq([u.off_season, u.off_season_reason], [true, "Краят на зимата"], "одит на редакцията");
});

Deno.test("т.4 извън сезона: отказите — без отметка, без причина, общ ред, ТРЗ, регионален", async () => {
  const r = vr(new MemRepo());
  const st = async (u: User, body: Record<string, unknown>): Promise<[number, string]> => { const x = await call(r, u, body); return [x.status, String(x.body.reason || "") + " " + String(x.body.error || x.body.message || "")]; };
  const [s1, t1] = await st(U.admin, LS(MLD));
  eq(s1, 400, "admin без отметка"); assert(t1.indexOf("извън сезона") >= 0 && t1.indexOf("само за сезон Л") >= 0, "текстът подсказва изключението: " + t1);
  for (const reason of [undefined, "", "    ", "абв", "1234", 12345]) {
    const [s] = await st(U.admin, OS(MLD, reason));
    eq(s, 400, "причина " + JSON.stringify(reason));
  }
  for (const flag of ["true", 1, "да"]) {
    const [sf, tf] = await st(U.admin, { ...LS(MLD), off_season: flag, off_season_reason: "Работи до 20:00" });
    eq(sf, 400, "отметка " + JSON.stringify(flag) + " — само true");
    assert(tf.indexOf("изключение") >= 0, "…и се смята за липсваща отметка: " + tf);
  }
  eq((await st(U.admin, OS(MLD, "12345")))[0], 200, "точно 5 знака — може");
  const r2 = vr(new MemRepo());
  const g = await call(r2, U.admin, OS({ ...MLD, store_name: null }, "Работи до 20:00"));
  eq(g.status, 400, "общ ред — не"); assert(JSON.stringify(g.body).indexOf("само за ред на магазин") >= 0, "текст за общия ред");
  const g2 = await call(r2, U.admin, LS({ ...MLD, store_name: null }));
  assert(JSON.stringify(g2.body).indexOf("само за сезон Л") >= 0 && JSON.stringify(g2.body).indexOf("изключение") < 0, "общ ред без отметка — досегашният текст");
  eq((await call(r2, U.trz, OS(MLD, "Работи до 20:00"))).status, 403, "ТРЗ с отметка — само admin");
  const t = await call(r2, U.trz, LS(MLD));
  eq(t.status, 400, "ТРЗ без отметка — досегашната проверка");
  assert(JSON.stringify(t.body).indexOf("изключение") < 0, "на ТРЗ не се подсказва изключението");
  eq((await call(r2, U.admReg, OS(MLD, "Работи до 20:00"))).status, 403, "регионален admin");
  eq(r2.admin.grafik_letter_map.filter((x) => x.code === "Д4/Л" && x.day_kind === "З1").length, 0, "нищо не е записано");
});

Deno.test("т.4 извън сезона: отметка при код В сезона — нищо не се отбелязва; часовете над кода — може (09.12.2026)", async () => {
  const r = vr(new MemRepo());
  const x = await call(r, U.trz, OS(ZD, "без значение"));
  eq(x.status, 200, "ТРЗ, кодът е в сезона — отметката не пречи");
  const d = r.gaudits.filter((e) => e.event === "grafik_letter_create").pop()!.details as Record<string, unknown>;
  eq("off_season" in d, false, "одитът без отметка");
  eq((await call(r, U.admin, OS({ ...MLD, internal_hours: 11.5, valid_from: "2027-01-01" }, "Работи до 20:00"))).status, 200, "11,5 върху Д4/Л — може");
});

// ── Т.5 — човек с 2 договора (02.12.2026): „➕ Втори договор“, буквата на втория — от първия, отказите.
const SEC = (f: Record<string, unknown> = {}) => ({ contract_title: "Касиер", short_name: "ЛИЦЕ (каса)", hours_per_day: 4, ...f });
const second = (r: MemRepo, u: User, id: string, f: Record<string, unknown> = {}, hf: unknown = 4) =>
  call(r, u, { action: "staff_second", store: "Кърджали", id, fields: SEC(f), ...(hf === undefined ? {} : { hours_first: hf }) });
async function paired(r: MemRepo) {
  const [a] = kStaff(r);
  const st = r.staff.filter((s) => s.id === a)[0];
  Object.assign(st, { full_name: "Иван Петров Иванов", contract_title: "Работник склад", hours_per_day: 8, hired_on: "2026-01-10", sector_id: null, position: "Склад" });
  const x = await second(r, U.mgrK, a);
  eq(x.status, 200, "staff_second: " + JSON.stringify(x.body));
  return { a, b: ((x.body.staff as Staff[])[1].id) as string };
}

// 17.12.2026 (решение на Тенчо, сесия grafik-dva-dogovora): „само П, О, Б, НО“ и pairBadCells отпадат — всяка
// работна буква / число → В на втория; К и нова буква-командировка → същата; отсъствията — както досега.
Deno.test("т.5 pairLetters / pairLetter / PAIR_SPLIT (17.12): П → В, отсъствията — същите, ЛД / ЗД / В / 9 → В, К → К", () => {
  eq(PAIR_SPLIT, { "": "", "П": "В", "О": "О", "Б": "Б", "НО": "НО" }, "разделянето");
  eq(pairLetters(["П", "", "О", "Б", "НО", "ЛД"]), ["В", "", "О", "Б", "НО", "В"], "част 2");
  eq(pairLetters(null), [], "не е масив");
  eq(pairLetters(["ЛД", "ЗД", "В", "М", "К", "9", "10,5", "О4", "ЗД/1"]), ["В", "В", "В", "В", "К", "В", "В", "О", "В"], "новите → В, К → К, О4 → О (17.12, бланката на ТРЗ)");
  eq([pairLetter("ДК", { "ДК": "trip" }), pairLetter("ДК", { "ДК": "work" }), pairLetter("ДК"), pairLetter(null)], ["ДК", "В", "В", ""], "буква-командировка (extraWork) — същата");
});

Deno.test("т.5 staff_second: нов ред със същите три имена, своята длъжност; сдвоени 1 / 2; одит", async () => {
  const r = new MemRepo();
  const { a, b } = await paired(r);
  const A = r.staff.filter((s) => s.id === a)[0], B = r.staff.filter((s) => s.id === b)[0];
  eq([A.pair_part, B.pair_part, A.pair_id === B.pair_id, typeof A.pair_id], [1, 2, true, "string"], "връзката");
  eq([A.hours_per_day, B.hours_per_day], [4, 4], "4 + 4 (първият е сменен от 8 на 4)");
  eq([B.full_name, B.contract_title, B.short_name, B.hired_on, B.position, B.store_name], ["Иван Петров Иванов", "Касиер", "ЛИЦЕ (каса)", "2026-01-10", "Склад", "Кърджали"], "вторият ред");
  eq(A.contract_title, "Работник склад", "длъжността на първия — непипната");
  assert(r.audits.some((e) => e.event === "grafik_staff_pair" && e.store_name === "Кърджали"), "одит");
  eq((await second(r, U.mgrK, a, { short_name: "Х1" })).status, 409, "вече сдвоен");
  eq((await second(r, U.mgrK, b, { short_name: "Х2" })).status, 409, "вторият — също");
});

Deno.test("т.5 07.12: двата договора — със същото „Име в графика“; на друг човек — пак не; разделяне — първо различно име", async () => {
  const r = new MemRepo();
  const [a, c] = kStaff(r);
  const A = r.staff.filter((x) => x.id === a)[0];
  Object.assign(A, { full_name: "Добромира Стоянова Велинова", short_name: "ДОБРОМИРА", contract_title: "Продавач-консултант", hours_per_day: 8 });
  // Реалният случай (Станислава): вторият договор със СЪЩОТО име като първия.
  const x = await second(r, U.mgrK, a, { short_name: " добромира ", contract_title: "Касиер" }, 4);
  eq(x.status, 200, "същото име (без главни / малки, интервали) — може: " + JSON.stringify(x.body));
  const B = r.staff.filter((s0) => s0.pair_id === A.pair_id && s0.id !== a)[0];
  eq([B.short_name, B.pair_part, A.pair_part], ["добромира", 2, 1], "вторият ред — със същото име");
  // Редакция на всеки от двата реда със същото име — да; името на друг човек — не.
  eq((await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id: B.id, fields: { short_name: "ДОБРОМИРА" } })).status, 200, "вторият ред ← името на първия");
  eq((await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id: a, fields: { short_name: "ДОБРОМИРА" } })).status, 200, "първият ред — пак същото");
  const other = String(r.staff.filter((s0) => s0.id === c)[0].short_name);
  eq((await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id: B.id, fields: { short_name: other } })).body.reason, "duplicate", "името на друг човек — не");
  eq((await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id: c, fields: { short_name: "Добромира" } })).body.reason, "duplicate", "друг човек ← името на двойката — не");
  eq((await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", fields: { short_name: "ДОБРОМИРА", full_name: "Нова Новакова" } })).body.reason, "duplicate", "нов служител с името — не");
  // Вторият договор на друг човек с името на двойката — не.
  const r2 = new MemRepo();
  const [a2, c2] = kStaff(r2);
  const nm2 = String(r2.staff.filter((s0) => s0.id === c2)[0].short_name);
  eq((await second(r2, U.mgrK, a2, { short_name: nm2 }, 4)).body.reason, "duplicate", "втори договор с името на ДРУГ човек — не");
  // Разделяне при еднакви имена → отказ (после са отделни служители); след смяна на името — да.
  const u = await call(r, U.mgrK, { action: "staff_unpair", store: "Кърджали", id: a });
  eq([u.status, u.body.reason], [409, "duplicate"], "раздели при същото име — отказ");
  eq(r.staff.filter((s0) => s0.pair_id === A.pair_id).length, 2, "нищо не е разделено");
  eq((await call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id: B.id, fields: { short_name: "ДОБРОМИРА (каса)" } })).status, 200, "смяна на името");
  eq((await call(r, U.mgrK, { action: "staff_unpair", store: "Кърджали", id: a })).status, 200, "после — разделя");
});

Deno.test("т.5 staff_second: отказите — часове, длъжност, име, напуснал, чужд обект, склад", async () => {
  const r = new MemRepo();
  const [a] = kStaff(r);
  const bad = async (f: Record<string, unknown>, hf: unknown, st: number, what: string) => eq((await second(r, U.mgrK, a, f, hf)).status, st, what);
  await bad({ hours_per_day: 5 }, 4, 400, "4 + 5 > 8");
  await bad({ hours_per_day: 4 }, 4.5, 400, "4,5 + 4 > 8");
  await bad({ hours_per_day: 8 }, 0.5, 400, "втори 8 ч.");
  await bad({ hours_per_day: 0 }, 4, 400, "0 ч.");
  await bad({ hours_per_day: 4.3 }, 3, 400, "не през 0,5");
  await bad({ hours_per_day: "4" }, 4, 400, "текст вместо число");
  await bad({ hours_per_day: 4 }, null, 400, "без часове на първия (null) → неговите (8) + 4 > 8");
  await bad({ contract_title: "  " }, 4, 400, "без длъжност");
  await bad({ short_name: "" }, 4, 400, "без име в графика");
  const other = String(r.staff.filter((s) => s.store_name === "Кърджали" && s.id !== a)[0].short_name);
  await bad({ short_name: " " + other.toLowerCase() + " " }, 4, 409, "дублирано име (без главни / малки, интервали)");
  eq(r.staff.filter((s) => s.pair_id).length, 0, "нищо не е записано");
  const r2 = new MemRepo();
  eq((await second(r2, U.mgrK, kStaff(r2)[0], {}, 3.5)).status, 200, "3,5 + 4 = 7,5 — може");
  const r4 = new MemRepo();
  eq((await second(r4, U.mgrK, kStaff(r4)[0], { hours_per_day: 4 }, 4)).status, 200, "точно 8 — може");
  const r3 = new MemRepo();
  const [a3, c3] = kStaff(r3);
  r3.staff.filter((s) => s.id === a3)[0].left_on = "2026-10-31";
  eq((await second(r3, U.mgrK, a3)).status, 400, "напуснал");
  eq((await second(r3, U.sklK, c3)).status, 403, "склад — само чете");
  const sh = r3.staff.filter((s) => s.store_name === "Шумен")[0].id;
  eq((await call(r3, U.mgrK, { action: "staff_second", store: "Кърджали", id: sh, fields: SEC(), hours_first: 4 })).status, 404, "чужд обект");
});

Deno.test("т.5 save_rows: част 1 → част 2 сама (П → В, О / Б / НО — същите); част 2 не се праща; 🔒 — отказ; ЛД / ЗД — от 17.12 да", async () => {
  const r = new MemRepo();
  const { a, b } = await paired(r);
  const x = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: L30(["", "П", "П", "О", "Б", "НО"]) }] });
  eq(x.status, 200, "записано: " + JSON.stringify(x.body));
  const row = (id: string) => r.rows.filter((q) => q.staff_id === id)[0];
  eq(row(a).letters.slice(0, 7), ["", "П", "П", "О", "Б", "НО", ""], "първият — както е въведен");
  eq(row(b).letters.slice(0, 7), ["", "В", "В", "О", "Б", "НО", ""], "вторият — сметнат");
  eq([row(b).locked, row(b).updated_by], [{}, "tencho.tenev13@gmail.com"], "без 🔒, кой");
  eq(x.body.derived, [{ staff_id: b, letters: L30(["", "В", "В", "О", "Б", "НО"]) }], "отговорът казва какво е сметнато");
  const p2 = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: b, letters: L30(["П"]) }] });
  eq([p2.status, p2.body.reason], [400, "pair_part2"], "вторият ред не се пише отвън");
  // 17.12.2026: ЛД / ЗД / число / К на първия — приемат се; вторият — В (К → К).
  const ld = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: L30(["П", "ЛД", "ЗД", "9", "К"]) }] });
  eq(ld.status, 200, "ЛД / ЗД / 9 / К (17.12) — записано: " + JSON.stringify(ld.body));
  eq([row(a).letters.slice(0, 5), row(b).letters.slice(0, 5)], [["П", "ЛД", "ЗД", "9", "К"], ["В", "В", "В", "В", "К"]], "първият — както е въведен; вторият — В, К → К");
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: L30(["", "П", "П", "О", "Б", "НО"]) }] });
  const lk = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: L30(["П"]), locked: { "1": "Д5/1" } }] });
  eq([lk.status, lk.body.reason], [400, "pair_locked"], "🔒 — не");
  const c = kStaff(r).filter((id) => id !== a && id !== b)[0];
  const mix = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: c, letters: L30(["ЛД"]), locked: { "1": "Д4/З" } }, { staff_id: a, letters: L30(["П"]) }] });
  eq([mix.status, row(c).letters[0], row(c).locked, row(b).letters.slice(0, 2)], [200, "ЛД", { "1": "Д4/З" }, ["В", ""]], "обикновеният — с ЛД и 🔒; вторият — пресметнат наново");
  r.staff = r.staff.filter((s) => s.id !== b);
  eq((await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: L30(["П"]) }] })).body.reason, "pair_broken", "вторият липсва");
});

Deno.test("т.5 staff_save: сборът до 8 ч.; три имена и „напуснал на“ — и на двата реда; staff_move / unpair", async () => {
  const r = new MemRepo();
  const { a, b } = await paired(r);
  const save = (id: string, f: Record<string, unknown>) => call(r, U.mgrK, { action: "staff_save", store: "Кърджали", id, fields: f });
  const S = (id: string) => r.staff.filter((s) => s.id === id)[0];
  eq((await save(a, { hours_per_day: 5 })).status, 400, "5 + 4 > 8");
  eq((await save(b, { hours_per_day: 4.5 })).status, 400, "4 + 4,5 > 8");
  eq((await save(a, { hours_per_day: 0 })).status, 400, "0 ч.");
  eq((await save(a, { hours_per_day: 3.5 })).status, 200, "3,5 + 4 — може");
  eq((await save(a, { hours_per_day: 4 })).status, 200, "4 + 4 — точно 8");
  eq((await save(a, { full_name: "Иван Петров Иванов-Георгиев", left_on: "2026-12-31", contract_title: "Склад 2" })).status, 200, "имената / напуснал");
  eq([S(b).full_name, S(b).left_on, S(b).contract_title], ["Иван Петров Иванов-Георгиев", "2026-12-31", "Касиер"], "вторият — имената и датата; длъжността — своя");
  eq((await save(b, { note: "x" })).status, 200, "друго поле — само на реда");
  eq([S(a).note, S(a).full_name], [undefined, "Иван Петров Иванов-Георгиев"], "първият — непипнат");
  eq((await call(r, U.admin, { action: "staff_move", id: a, to_store: "Шумен", date: "2026-12-01" })).status, 409, "преместване — първо раздели");
  eq((await call(r, U.sklK, { action: "staff_unpair", store: "Кърджали", id: a })).status, 403, "склад не разделя");
  const u = await call(r, U.mgrK, { action: "staff_unpair", store: "Кърджали", id: b });
  eq([u.status, (u.body.ids as string[]).slice().sort()], [200, [a, b].sort()], "разделени");
  eq([S(a).pair_id, S(a).pair_part, S(b).pair_id, S(b).pair_part], [null, null, null, null], "без връзка");
  assert(r.audits.some((e) => e.event === "grafik_staff_unpair"), "одит");
  eq((await call(r, U.mgrK, { action: "staff_unpair", store: "Кърджали", id: a })).status, 400, "вече разделен");
  eq((await save(a, { hours_per_day: 8 })).status, 200, "разделен — пак 8 ч.");
  eq((await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: b, letters: L30(["П"]) }] })).status, 200, "вторият — вече обикновен ред");
});

// 17.12.2026 (решение на Тенчо, сесия grafik-dva-dogovora): двойка с ЗД/1 / 9 / В / К на първия — „Подай“ не спира
// заради буквите; вторият — сметнатият (В, К → К); с ръчно разминат втори — пак спира (запис наново).
Deno.test("т.5 submit (17.12): двойка с ЗД / 9 / В / К — подава се; разминат втори — спира", async () => {
  const r = new MemRepo();
  const { a, b } = await paired(r);
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, letter: "П", day_kind: "З1", code: "Д5/1", hours_per_day: 4, valid_from: null, valid_to: null });
  const ids = kStaff(r);
  const LA = L30(["ЗД", "9", "В", "К", "О"]);                         // ЗД/1 го няма в MemRepo — ЗД е същият случай
  const sv = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: ids.filter((id) => id !== b).map((id) => ({ staff_id: id, letters: id === a ? LA : L30(["П"]) })) });
  eq(sv.status, 200, "записано: " + JSON.stringify(sv.body));
  eq(r.rows.filter((q) => q.staff_id === b)[0].letters.slice(0, 5), ["В", "В", "В", "К", "О"], "вторият — В, К → К, О → О");
  r.rows.filter((q) => q.staff_id === b)[0].letters[3] = "В";        // разминат (К → В на ръка)
  const x = await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) });
  eq(x.body.reason, "off_norm", "разминат втори — спира");
  assert(((x.body.issues as string[]) || []).every((t) => t.indexOf("не става за човек с 2 договора") < 0), "без „не става“: " + JSON.stringify(x.body.issues));
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: LA }] });
  const y = await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) });
  eq(y.status, 200, "след запис — подаден: " + JSON.stringify(y.body));
});

Deno.test("т.5 submit: вторият ред трябва да е сметнатият от първия", async () => {
  const r = new MemRepo();
  const { a, b } = await paired(r);
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: ids.filter((id) => id !== b).map((id) => ({ staff_id: id, letters: L30(["П"]) })) });
  r.rows.filter((q) => q.staff_id === b)[0].letters = L30(["П"]);     // разминат (напр. ръчно в базата)
  const x = await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) });
  eq(x.body.reason, "off_norm", "спира");
  assert(((x.body.issues as string[]) || []).some((t) => t.indexOf("Иван Петров Иванов (Касиер): редът не е сметнат от първия договор") === 0), JSON.stringify(x.body.issues));
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: L30(["П"]) }] });
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) })).status, 200, "след запис — подаден");
  const staff = [{ id: a, store_name: "К", pair_id: "p", pair_part: 1 }, { id: b, store_name: "К", pair_id: "p", pair_part: 2, full_name: "Х" }] as Staff[];
  eq(pairIssues(staff, [{ staff_id: a, letters: L30(["О"]) } as RowRec, { staff_id: b, letters: L30(["О"]) } as RowRec], 30), [], "отсъствието — и на двата");
  eq(pairIssues(staff, [{ staff_id: a, letters: L30(["П"]) } as RowRec], 30).length, 1, "вторият без ред");
  eq(pairIssues(staff, [{ staff_id: a, letters: L30() } as RowRec], 30), [], "празен първи, без втори — нищо за сверяване");
  eq(pairIssues(staff, [{ staff_id: a, letters: L30() } as RowRec, { staff_id: b, letters: L30(["", "В"]) } as RowRec], 30).length, 1, "излишна буква във втория");
  eq(pairIssues(staff, [{ staff_id: a, letters: ["П"] } as RowRec, { staff_id: b, letters: ["В", "В"] } as RowRec], 30).length, 1, "излишна буква след сметнатото (първият е по-къс)");
  eq(pairIssues([staff[1]], [], 30)[0].indexOf("без първия") > 0, true, "вторият без първия");
  eq(pairIssues([{ id: "z", store_name: "К", pair_id: "q", pair_part: "2" } as unknown as Staff, { id: "y", store_name: "К", pair_id: "q", pair_part: "1" } as unknown as Staff], [{ staff_id: "y", letters: L30(["П"]) } as RowRec], 30).length, 1, "pair_part като текст (от PostgREST) — пак двойка");
});

Deno.test("т.5 daily_get: при двойка — contract_title на реда (двата реда са с едно име); иначе null", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  Object.assign(r.staff.filter((s) => s.id === ids[0])[0], { pair_id: "pp-1", pair_part: 1, contract_title: "Работник склад" });
  Object.assign(r.staff.filter((s) => s.id === ids[1])[0], { contract_title: "Продавач" });
  const g = await dget(r, U.mgrK, { date: "2026-11-03" });
  eq(g.status, 200, "200");
  const by: Record<string, { contract_title: string | null }> = {};
  (g.body.people as { staff_id: string; contract_title: string | null }[]).forEach((p) => { by[p.staff_id] = p; });
  eq([by[ids[0]].contract_title, by[ids[1]].contract_title], ["Работник склад", null], "сдвоеният — с длъжността; другият — null (екранът не я показва)");
});

// ── Т.5б (02.12.2026): отсъствието — и на двата договора; „✅ Днес“ брои човека веднъж.
// Подаден ноември: a (Работник склад, 4 ч.) П на 2–4 → b (Касиер, 4 ч.) В на 2–4; c — П на 2.
async function pairedSub(r: MemRepo) {
  const { a, b } = await paired(r);
  const ids = kStaff(r), c = ids.filter((id) => id !== a && id !== b)[0];
  const sv = await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: a, letters: L30(["", "П", "П", "П"]) }, { staff_id: c, letters: L30(["", "П"]) }] });
  eq(sv.status, 200, "save_rows: " + JSON.stringify(sv.body));
  eq((await sub(r, snap(ids))).status, 200, "подаден");
  const sn = r.months[0].snapshot as { rows: Record<string, unknown>[] };
  for (const sr of sn.rows) {
    if (sr.staff_id === a || sr.staff_id === b) { sr.hours_per_day = 4; const cd = sr.codes as string[]; cd[1] = cd[2] = cd[3] = cd[4] = sr.staff_id === a ? "Д5/1" : "Д5/2"; }
  }
  return { a, b, c, ids };
}
const pch = (r: MemRepo, sid: string, day?: number) => r.changes.filter((x) => x.staff_id === sid && (day === undefined || x.day === day));
const pdel = (r: MemRepo, who: User, id: string) => call(r, who, { action: "changes_delete", store: "Кърджали", month: "2026-11", id });

Deno.test("т.5б changes_save: отсъствието на единия договор — и на другия; корекция, друг ден, от втория", async () => {
  const r = new MemRepo();
  const { a, b } = await pairedSub(r);
  const x = await chg(r, U.mgrK, { staff_id: a, day: 2, actual: "Б", reason: "болничен 123" });
  eq(x.status, 200, "записано: " + JSON.stringify(x.body));
  eq(pch(r, b).map((c) => [c.day, c.actual, c.planned_letter, c.planned_code, c.reason, c.source, c.trip_store]), [[2, "Б", "В", "Д5/2", "болничен 123", "manual", null]], "вторият — същото отсъствие, своята смяна");
  eq([(x.body.pair as { row: ChangeRow }).row.id, (x.body.pair as { deleted: string | null }).deleted], [pch(r, b)[0].id, null], "отговорът казва какво е огледано");
  assert(r.audits.some((e) => e.event === "grafik_change_create" && ((e as Record<string, unknown>).details as Record<string, unknown>).staff_id === b && ((e as Record<string, unknown>).details as Record<string, unknown>).pair_of === a), "одит на огледалото");
  const bid = pch(r, b)[0].id;
  eq((await chg(r, U.mgrK, { id: pch(r, a)[0].id, staff_id: a, day: 2, actual: "О", reason: "отпуск" })).status, 200, "корекция Б → О");
  eq([pch(r, b).length, pch(r, b)[0].id, pch(r, b)[0].actual, pch(r, b)[0].reason], [1, bid, "О", "отпуск"], "вторият — същият ред, коригиран");
  const mv = await chg(r, U.mgrK, { id: pch(r, a)[0].id, staff_id: a, day: 3, actual: "О", reason: "отпуск" });
  eq(mv.status, 200, "преместен на 3-ти");
  eq([pch(r, a).map((c) => c.day), pch(r, b).map((c) => c.day)], [[3], [3]], "старото на втория (2-ри) е махнато, новото — на 3-ти");
  eq((mv.body.pair as { deleted: string | null }).deleted, bid, "отговорът казва кое е махнато");
  const y = await chg(r, U.mgrK, { staff_id: b, day: 4, actual: "Н", reason: "неплатен" });
  eq(y.status, 200, "от втория договор");
  eq(pch(r, a, 4).map((c) => [c.actual, c.planned_letter, c.reason]), [["Н", "П", "неплатен"]], "и на първия");
  eq(r.changes.length, 4, "общо 4 реда (по 2 на ден)");
});

Deno.test("т.5б changes_save: почивка — огледана; вторият не е на работа / не е в графика / вече е същото; обикновен човек", async () => {
  const r = new MemRepo();
  const { a, b, c } = await pairedSub(r);
  await chg(r, U.mgrK, { staff_id: a, day: 2, actual: "Б", reason: "лист" });
  const z = await chg(r, U.mgrK, { id: pch(r, a)[0].id, staff_id: a, day: 2, actual: "почивка", reason: "размяна" });
  eq(z.status, 200, "почивка");
  eq(pch(r, b).map((q) => q.actual), ["почивка"], "почивка — също огледана (същият ред)");
  r.changes = [];
  await chg(r, U.mgrK, { staff_id: a, day: 2, actual: "Б", reason: "лист" });
  const bRow = pch(r, b)[0];
  r.staff.filter((s) => s.id === b)[0].hired_on = "2026-11-03";
  const k = await chg(r, U.mgrK, { id: pch(r, a)[0].id, staff_id: a, day: 2, actual: "О", reason: "x" });
  eq([k.status, pch(r, b).length], [200, 0], "вторият не е на работа на 2-ри → старото му отсъствие е махнато, ново няма");
  eq((k.body.pair as { deleted: string | null }).deleted, bRow.id, "и отговорът го казва");
  r.staff.filter((s) => s.id === b)[0].hired_on = "2026-01-10";
  r.changes = [];
  r.rows.filter((q) => q.staff_id === b)[0].letters[1] = "Б";
  eq([(await chg(r, U.mgrK, { staff_id: a, day: 2, actual: "Б", reason: "лист" })).status, pch(r, b).length], [200, 0], "вторият вече е Б по график — пропуснат");
  r.rows.filter((q) => q.staff_id === b)[0].letters[1] = "В";
  r.changes = [];
  const sn = r.months[0].snapshot as { rows: Record<string, unknown>[] };
  sn.rows = sn.rows.filter((q) => q.staff_id !== b);
  eq([(await chg(r, U.mgrK, { staff_id: a, day: 2, actual: "Б", reason: "лист" })).status, pch(r, b).length], [200, 0], "вторият не е в подадения график — само първият");
  const n = await chg(r, U.mgrK, { staff_id: c, day: 2, actual: "Б", reason: "лист" });
  eq([n.status, "pair" in n.body], [200, false], "обикновен човек — без pair");
  eq(PAIR_MIRROR, ["Б", "О", "Н", "Д", "А", "С", "Майч", "почивка"], "огледалните — отсъствията и „почивка“");
});

// 17.12.2026 (решение на Тенчо, както pairMark в „Днес“): работна буква / „К“ на първия → на втория pairLetter (В; К → К).
Deno.test("т.5б changes_save (17.12): работна буква на първия → В на втория; от отсъствие към работа — огледалото се сменя", async () => {
  const r = new MemRepo();
  const { a, b } = await pairedSub(r);
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, letter: "П", day_kind: "З1", code: "Д5/1", hours_per_day: 4, valid_from: null, valid_to: null });
  const w = await chg(r, U.mgrK, { staff_id: a, day: 6, actual: "П", reason: "размяна" });
  eq([w.status, pch(r, b).map((c) => [c.day, c.actual, c.trip_store])], [200, [[6, "В", null]]], "П на първия в почивен ден → В на втория (17.12)");
  await chg(r, U.mgrK, { staff_id: a, day: 7, actual: "Б", reason: "болничен" });
  eq(pch(r, b, 7).length, 1, "Б на 7-ми (събота; О там е отказ от 23.12) — огледано");
  const back = await chg(r, U.mgrK, { id: pch(r, a, 7)[0].id, staff_id: a, day: 7, actual: "П", reason: "дойде" });
  eq([back.status, pch(r, b, 7).map((c) => c.actual), pch(r, a, 7)[0].actual], [200, ["В"], "П"], "Б → П (събота, почивка по график): огледалото на втория става В — същият ред");
  const k = await chg(r, U.mgrK, { staff_id: a, day: 9, actual: "К", reason: "командировка", trip_store: "Шумен" });
  eq([k.status, pch(r, b, 9).map((c) => [c.actual, c.trip_store])], [200, [["К", "Шумен"]]], "К на първия → К на втория, същият обект (17.12): " + JSON.stringify(k.body));
  const kz = await chg(r, U.mgrK, { id: pch(r, a, 9)[0].id, staff_id: a, day: 9, actual: "ЛД", reason: "остана" });
  eq([kz.status, pch(r, b, 9).map((c) => [c.actual, c.planned_letter, c.trip_store])], [200, [["В", "", null]]], "К → ЛД на първия (почивен ден по график): на втория К → В, без обекта");
  await chg(r, U.mgrK, { id: pch(r, a, 9)[0].id, staff_id: a, day: 9, actual: "К", reason: "командировка", trip_store: "Шумен" });
  const del = await call(r, U.mgrK, { action: "changes_delete", store: "Кърджали", month: "2026-11", id: pch(r, a, 9)[0].id });
  eq([del.status, del.body.deleted, pch(r, a, 9).length, pch(r, b, 9).length], [200, 2, 0, 0], "изтриване на К на първия — и на втория (17.12)");
  const sb = await chg(r, U.mgrK, { staff_id: b, day: 10, actual: "ЛД", reason: "само втория" });
  eq([sb.status, pch(r, a, 10).length], [200, 0], "работна буква на ВТОРИЯ — само на него (както досега)");
});

Deno.test("т.5б changes_save: ТРЗ на огледалото — нищо не се записва; admin — може", async () => {
  const r = new MemRepo();
  const { a, b } = await pairedSub(r);
  await chg(r, U.mgrK, { staff_id: a, day: 2, actual: "Б", reason: "лист" });
  pch(r, b)[0].trz_done = true;
  const before = JSON.stringify(r.changes);
  const t = await chg(r, U.mgrK, { id: pch(r, a)[0].id, staff_id: a, day: 2, actual: "О", reason: "x" });
  eq([t.status, t.body.reason], [409, "trz_done"], "огледалото е в ТРЗ — отказ");
  assert(String(t.body.message).indexOf("Касиер") >= 0, "казва кой договор");
  eq(JSON.stringify(r.changes), before, "нищо не е записано наполовина");
  const mv = await chg(r, U.mgrK, { id: pch(r, a)[0].id, staff_id: a, day: 3, actual: "Б", reason: "x" });
  eq([mv.status, JSON.stringify(r.changes) === before], [409, true], "и при преместване (старото огледало е в ТРЗ)");
  pch(r, b)[0].trz_done = false;
  await chg(r, U.mgrK, { staff_id: a, day: 3, actual: "Б", reason: "лист" });
  pch(r, b, 3)[0].trz_done = true;
  r.changes = r.changes.filter((q) => !(q.staff_id === a && q.day === 3));
  const nw = await chg(r, U.mgrK, { staff_id: a, day: 3, actual: "О", reason: "x" });
  eq([nw.status, pch(r, a, 3).length], [409, 0], "нов на първия, а на втория в деня има отразено в ТРЗ — нищо");
  eq((await chg(r, U.admin, { id: pch(r, a, 2)[0].id, staff_id: a, day: 2, actual: "О", reason: "x" })).status, 200, "admin — може");
  eq(pch(r, b, 2)[0].actual, "О", "и огледалото");
});

Deno.test("т.5б changes_delete: отсъствието — и от двата; само същото „реално“; ТРЗ на втория — отказ", async () => {
  const r = new MemRepo();
  const { a, b } = await pairedSub(r);
  await chg(r, U.mgrK, { staff_id: a, day: 2, actual: "Б", reason: "лист" });
  const d = await pdel(r, U.mgrK, pch(r, b)[0].id);
  eq([d.status, d.body.deleted, r.changes.length], [200, 2, 0], "изтрито от втория — и първият");
  assert(r.audits.some((e) => e.event === "grafik_change_delete" && ((e as Record<string, unknown>).details as Record<string, unknown>).staff_id === a && ((e as Record<string, unknown>).details as Record<string, unknown>).pair_of === b), "одит");
  await chg(r, U.mgrK, { staff_id: a, day: 2, actual: "Б", reason: "лист" });
  pch(r, b)[0].actual = "О";
  eq([(await pdel(r, U.mgrK, pch(r, a)[0].id)).body.deleted, pch(r, b).length], [1, 1], "друго „реално“ на втория — остава");
  r.changes = [];
  await chg(r, U.mgrK, { staff_id: a, day: 2, actual: "Б", reason: "лист" });
  pch(r, b)[0].trz_done = true;
  const t = await pdel(r, U.mgrK, pch(r, a)[0].id);
  eq([t.status, t.body.reason, r.changes.length], [409, "trz_done", 2], "огледалото в ТРЗ — нищо не е изтрито");
  eq([(await pdel(r, U.admin, pch(r, a)[0].id)).body.deleted, r.changes.length], [2, 0], "admin — и двете");
});

Deno.test("т.5б daily_get / daily_range: човекът с 2 договора — един ред (длъжностите, часовете, смените)", async () => {
  const r = new MemRepo();
  const { a, b, c } = await pairedSub(r);
  const g = await dget(r, U.mgrK, { date: "2026-11-03" });
  eq(g.status, 200, "200");
  const ppl = g.body.people as Record<string, unknown>[];
  eq(ppl.filter((p) => p.staff_id === b).length, 0, "вторият не е отделен ред");
  const p = ppl.filter((q) => q.staff_id === a)[0];
  eq([p.contract_title, p.hpd, p.pair_staff_id, p.pair_planned_letter, p.pair_planned_code, p.planned_letter], ["Работник склад + Касиер", 8, b, "В", "Д5/2", "П"], "един ред");
  eq(ppl.length, kStaff(r).length - 1, "всички без втория");
  assert(ppl.some((q) => q.staff_id === c && !q.pair_staff_id), "обикновеният — без pair_staff_id");
  eq((g.body.norm_ctx as { rows: { staff_id: string }[] }).rows.some((x) => x.staff_id === b), true, "нормата — и по втория договор");
  const w = await call(r, U.mgrK, { action: "daily_range", store: "Кърджали", month: "2026-11", from: "2026-11-02", days: 2 }, { now: D3 });
  eq(w.body.list.map((x: { people: Record<string, unknown>[] }) => [x.people.length, x.people.filter((q) => q.staff_id === b).length]), [[ppl.length, 0], [ppl.length, 0]], "листът за подпис — също веднъж");
});

Deno.test("т.5б pairPeople / pairMark: без двойка в деня — сам; отметките", () => {
  const P = (id: string, f: Record<string, unknown> = {}) => ({ staff_id: id, name: "И", short_name: id, position: null, contract_title: "T" + id, sector: "С", sector_order: 1, hpd: 4, planned_letter: "П", planned_code: "x", planned_legend: "L" + id, on_shift: true, change: null, mark: null, ...f });
  const S = (id: string, part: number) => ({ id, store_name: "К", pair_id: "p", pair_part: part }) as Staff;
  const one = pairPeople([P("1"), P("2", { planned_legend: null, hpd: 3.5 })], [S("1", 1), S("2", 2)]);
  eq(one.map((x) => [x.staff_id, x.contract_title, x.hpd, x.planned_legend, x.pair_staff_id, x.pair_planned_letter, x.pair_planned_code]), [["1", "T1 + T2", 7.5, "L1", "2", "П", "x"]], "сгънат; празната легенда не оставя „ · “");
  eq(pairPeople([P("2"), P("1")], [S("1", 1), S("2", 2)]).map((x) => x.staff_id), ["1"], "редът — на първия, и при обратен ред");
  eq(pairPeople([P("2")], [S("1", 1), S("2", 2)]).map((x) => [x.staff_id, x.pair_staff_id]), [["2", undefined]], "първият не е в деня — вторият сам");
  eq(pairPeople([P("1"), P("3")], [S("1", 1), { id: "3", store_name: "К" } as Staff]).length, 2, "без двойка");
  eq(pairPeople([P("1"), P("2")], [S("1", 1), { id: "2", store_name: "К", pair_id: "q", pair_part: 2 } as Staff]).length, 2, "друга двойка — не се сгъват");
  eq(pairPeople([P("1", { planned_legend: "A" }), P("2", { planned_legend: "B" })], [S("1", 1), S("2", 2)])[0].planned_legend, "A · B", "смените една след друга");
  eq(pairMark({ staff_id: "1", state: "present" }), { staff_id: "1", state: "present" }, "дошъл");
  eq(pairMark({ state: "absent", actual: "Б", note: "n" }), { state: "absent", actual: "Б", note: "n" }, "отсъствие — същото");
  eq(pairMark({ state: "extra", actual: "П" }), { state: "extra", actual: "В" }, "дошъл извън графика с П → В");
  // 17.12.2026: без откази — както графика (pairLetter).
  eq(pairMark({ state: "extra", actual: "ЛД" }), { state: "extra", actual: "В" }, "дошъл извън графика с ЛД → В (17.12)");
  eq(pairMark({ state: "other_shift", actual: "ЛД" }, "В"), { state: "present" }, "друга смяна ЛД, вторият по график В → „дошъл“ (17.12)");
  eq(pairMark({ state: "other_shift", actual: "ЛД", note: "n" }, "К"), { state: "other_shift", actual: "В", note: "n" }, "друга смяна ЛД, вторият по график К → В (17.12)");
  eq(pairMark({ state: "trip", trip_store: "Шумен" }), { state: "trip", trip_store: "Шумен" }, "К — и на втория, същият обект (17.12)");
  const m = { state: "unknown" }; const pm = pairMark(m) as Record<string, unknown>; pm.x = 1;
  eq(m, { state: "unknown" }, "копие, не същият обект");
});

const pmarks = (g: { body: Record<string, unknown> }, over: Record<string, Record<string, unknown>>) =>
  (g.body.people as { staff_id: string; on_shift: boolean }[]).map((p) => over[p.staff_id] ? { staff_id: p.staff_id, ...over[p.staff_id] } : { staff_id: p.staff_id, state: p.on_shift ? "present" : "off" });

Deno.test("т.5б daily_save: отметката на първия — и за втория; вторият не се праща отделно", async () => {
  const r = new MemRepo();
  const { a, b } = await pairedSub(r);
  const g = await dget(r, U.mgrK, { date: "2026-11-03" });
  const ok = await dsave(r, U.mgrK, "2026-11-03", pmarks(g, {}));
  eq(ok.status, 200, "записано: " + JSON.stringify(ok.body));
  const mk = (sid: string) => r.dailies[0].marks.filter((x) => x.staff_id === sid)[0];
  eq([mk(a).state, mk(b).state, mk(b).planned_letter], ["present", "present", "В"], "дошъл — и на двата договора");
  eq((ok.body.people as { staff_id: string }[]).filter((p) => p.staff_id === b).length, 0, "отговорът — пак един ред");
  const ab = await dsave(r, U.mgrK, "2026-11-03", pmarks(g, { [a]: { state: "absent", actual: "Б", note: "лист 5" } }));
  eq(ab.status, 200, "отсъства");
  eq([pch(r, a, 3).map((c) => [c.actual, c.source]), pch(r, b, 3).map((c) => [c.actual, c.source, c.planned_letter])], [[["Б", "daily"]], [["Б", "daily", "В"]]], "Б — и на двата, от „Днес“");
  const back = await dsave(r, U.mgrK, "2026-11-03", pmarks(g, {}));
  eq([back.status, pch(r, a, 3).length, pch(r, b, 3).length], [200, 0, 0], "върнато на „дошъл“ — промените на двата са махнати");
  const two = await dsave(r, U.mgrK, "2026-11-03", pmarks(g, {}).concat([{ staff_id: b, state: "present" }]));
  eq([two.status, two.body.reason], [400, "bad_request"], "вторият отделно — отказ");
  // 17.12.2026 (решение на Тенчо): К и друга смяна — и при двойката.
  // 30.12.2026: „К“ също иска смяната за 4 ч. — без нея letter_contract, както за другите букви.
  eq((await dsave(r, U.mgrK, "2026-11-03", pmarks(g, { [a]: { state: "trip", trip_store: "Шумен" } }))).body.reason, "letter_contract", "К без букви за 4 ч.");
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, letter: "П", day_kind: "З1", code: "Д5/1", hours_per_day: 4, valid_from: null, valid_to: null });
  const tr = await dsave(r, U.mgrK, "2026-11-03", pmarks(g, { [a]: { state: "trip", trip_store: "Шумен" } }));
  eq(tr.status, 200, "К (17.12) — записано: " + JSON.stringify(tr.body));
  eq([mk(a).state, mk(b).state, pch(r, a, 3).map((c) => [c.actual, c.trip_store]), pch(r, b, 3).map((c) => [c.actual, c.trip_store])], ["trip", "trip", [["К", "Шумен"]], [["К", "Шумен"]]], "К — и на двата, същият обект");
  // ЛД при 4 ч. — обикновената смяна по договора (П за 4 ч.).
  const os = await dsave(r, U.mgrK, "2026-11-03", pmarks(g, { [a]: { state: "other_shift", actual: "ЛД" } }));
  eq(os.status, 200, "друга смяна (17.12) — записано: " + JSON.stringify(os.body));
  eq([mk(a).state, mk(b).state, pch(r, a, 3).map((c) => c.actual), pch(r, b, 3).length], ["other_shift", "present", ["ЛД"], 0], "ЛД на първия; вторият си е на В — „дошъл“, промяната му (К) е махната");
});

Deno.test("т.5б daily_save „дошъл извън графика“ и daily_resolve — и на двата договора", async () => {
  const r = new MemRepo();
  const { a, b } = await pairedSub(r);
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, letter: "П", day_kind: "З1", code: "Д5/1", hours_per_day: 4, valid_from: null, valid_to: null });
  r.admin.grafik_letter_map.push({ id: nid(), vtr_id: VTR, letter: "В", day_kind: "З1", code: "Д5/2", hours_per_day: 4, valid_from: null, valid_to: null });
  const D6 = dayClock("2026-11", 6);
  const g = await dget(r, U.mgrK, { date: "2026-11-06" }, D6);
  const x = await dsave(r, U.mgrK, "2026-11-06", pmarks(g, { [a]: { state: "extra", actual: "П" } }), {}, D6);
  eq(x.status, 200, "записано: " + JSON.stringify(x.body));
  eq([pch(r, a, 6).map((c) => c.actual), pch(r, b, 6).map((c) => c.actual)], [["П"], ["В"]], "П на първия → В на втория");
  const g3 = await dget(r, U.mgrK, { date: "2026-11-03" });
  const u = await dsave(r, U.mgrK, "2026-11-03", pmarks(g3, { [a]: { state: "unknown" } }));
  eq(u.status, 200, "неуточнено");
  const m3 = () => r.dailies.filter((d) => d.day === "2026-11-03")[0].marks;
  eq(m3().filter((m) => m.staff_id === b)[0].state, "unknown", "и вторият — неуточнено");
  const res = await call(r, U.mgrK, { action: "daily_resolve", store: "Кърджали", month: "2026-11", date: "2026-11-03", staff_id: a, actual: "Б", note: "лист 9" }, { now: dayClock("2026-11", 12) });
  eq(res.status, 200, "уточнено: " + JSON.stringify(res.body));
  eq([m3().filter((m) => m.staff_id === a)[0].state, m3().filter((m) => m.staff_id === b)[0].state, m3().filter((m) => m.staff_id === b)[0].actual], ["absent", "absent", "Б"], "и двата — Б");
  eq([pch(r, a, 3).map((c) => c.actual), pch(r, b, 3).map((c) => c.actual)], [["Б"], ["Б"]], "промените — и на двата");
  eq((res.body.people as { staff_id: string }[]).filter((p) => p.staff_id === b).length, 0, "отговорът — един ред");
});

Deno.test("т.5б daily_resolve: вторият — само ако и той е „неуточнено“; ТРЗ на втория — отказ", async () => {
  const r = new MemRepo();
  const { a, b } = await pairedSub(r);
  const g3 = await dget(r, U.mgrK, { date: "2026-11-03" });
  eq((await dsave(r, U.mgrK, "2026-11-03", pmarks(g3, { [a]: { state: "unknown" } }))).status, 200, "неуточнено");
  const m3 = () => r.dailies.filter((d) => d.day === "2026-11-03")[0].marks;
  const res = () => call(r, U.mgrK, { action: "daily_resolve", store: "Кърджали", month: "2026-11", date: "2026-11-03", staff_id: a, actual: "Б", note: "лист" }, { now: dayClock("2026-11", 12) });
  r.changes.push({ id: nid(), month_id: r.months[0].id, staff_id: b, day: 3, planned_letter: "В", planned_code: "Д5/2", actual: "О", reason: "стар", trip_store: null, source: "manual", trz_done: true } as ChangeRow);
  const t = await res();
  eq([t.status, t.body.reason], [409, "trz_done"], "промяната на втория е в ТРЗ — отказ");
  eq([m3().filter((m) => m.staff_id === a)[0].state, pch(r, a, 3).length], ["unknown", 0], "нищо не е записано");
  r.changes = [];
  m3().filter((m) => m.staff_id === b)[0].state = "present";        // разминати (напр. отпреди т.5б)
  eq((await res()).status, 200, "уточнено");
  eq([m3().filter((m) => m.staff_id === a)[0].state, m3().filter((m) => m.staff_id === b)[0].state, pch(r, b, 3).length], ["absent", "present", 0], "вторият не е „неуточнено“ — не се пипа");
});

Deno.test("т.5б changes_save: разминато „реално“ на втория (отпреди т.5б) — при преместване не се трие", async () => {
  const r = new MemRepo();
  const { a, b } = await pairedSub(r);
  await chg(r, U.mgrK, { staff_id: a, day: 2, actual: "Б", reason: "лист" });
  pch(r, b, 2)[0].actual = "О";
  const mv = await chg(r, U.mgrK, { id: pch(r, a)[0].id, staff_id: a, day: 3, actual: "Б", reason: "лист" });
  eq(mv.status, 200, "преместено");
  eq([pch(r, b, 2).map((c) => c.actual), pch(r, b, 3).map((c) => c.actual)], [["О"], ["Б"]], "чуждото О на 2-ри остава; новото Б — на 3-ти");
});

// ── Д1 — „Официално на обект“ (Станислава т.2, 03.12.2026): работен график в обекта, официален — в official_store.
const withOfficial = (r: MemRepo) => { r.staff.forEach((s) => { (s as Record<string, unknown>).official_store = null; }); return r; };
const OFF = (id: string, v: unknown, store = "Кърджали") => ({ action: "staff_official", store, id, official_store: v });

Deno.test("Д1 staff_official: admin / регионалният, едно дружество, различен обект; преди миграцията — 409", async () => {
  const r = withOfficial(new MemRepo());
  const [a] = kStaff(r);
  const x = await call(r, U.admin, OFF(a, "Шумен"));
  eq(x.status, 200, "admin, Кърджали → Шумен (едно дружество): " + JSON.stringify(x.body));
  eq((r.staff.filter((s) => s.id === a)[0] as Record<string, unknown>).official_store, "Шумен", "записано");
  eq(r.audits.some((e) => e.event === "grafik_staff_official"), true, "одит");
  const rd = await call(r, U.admin, OFF(a, "Раднево"));
  eq([rd.status, rd.body.reason], [400, "official_company"], "друго дружество — отказ");
  eq((await call(r, U.admin, OFF(a, "Добрич"))).status, 400, "обект без дружество — отказ");
  eq((await call(r, U.admin, OFF(a, "Кърджали"))).status, 400, "= работния — отказ");
  eq((await call(r, U.admin, OFF(a, "Няма такъв"))).status, 400, "непознат обект — отказ");
  eq((await call(r, U.admin, OFF(a, 5))).status, 400, "не е низ — отказ");
  eq((await call(r, U.mgrK, OFF(a, "Шумен"))).status, 403, "ръководителят — не");
  eq((await call(r, U.regSh, OFF(a, "Шумен"))).status, 403, "регионален на други обекти — не");
  eq((await call(r, U.admin, OFF(a, "Шумен", "Шумен"))).status, 404, "човекът не е от подадения обект");
  const y = await call(r, U.admin, OFF(a, ""));
  eq([y.status, (r.staff.filter((s) => s.id === a)[0] as Record<string, unknown>).official_store], [200, null], "празно → null (същият обект)");
  // регионален (admin с is_regional) на Шумен: Шумен → Кърджали
  const [sh] = kStaff(r, "Шумен");
  eq((await call(r, U.admReg, OFF(sh, "Кърджали", "Шумен"))).status, 200, "регионалният на работния обект — да");
  // преди миграцията: колоната я няма в реда
  const r0 = new MemRepo(); const [b] = kStaff(r0);
  const z = await call(r0, U.admin, OFF(b, "Шумен"));
  eq([z.status, z.body.reason], [409, "not_ready"], "без колоната — 409 not_ready");
});

Deno.test("Д1 staff_official: двата договора — заедно; „➕ Втори договор“ копира; преместването — само в същото дружество", async () => {
  const r = withOfficial(new MemRepo());
  const { a, b } = await paired(r);
  const x = await call(r, U.admin, OFF(a, "Шумен"));
  eq([x.status, x.body.pair_mate], [200, b], "двойката: " + JSON.stringify(x.body));
  eq((r.staff.filter((s) => s.id === b)[0] as Record<string, unknown>).official_store, "Шумен", "и вторият договор");
  // втори договор, създаден след това — копира official_store
  const r2 = withOfficial(new MemRepo());
  const [c] = kStaff(r2);
  Object.assign(r2.staff.filter((s) => s.id === c)[0], { full_name: "Петър Петров", contract_title: "Работник склад", hours_per_day: 8, hired_on: "2026-01-10", position: "Склад", official_store: "Шумен" });
  const s2 = await second(r2, U.mgrK, c);
  eq([s2.status, ((s2.body.staff as Staff[])[1] as Record<string, unknown>).official_store], [200, "Шумен"], "„➕ Втори договор“ копира");
  // staff_move
  const move = async (to: string) => {
    const m = withOfficial(new MemRepo());
    m.admin.grafik_store_company.push({ id: nid(), store_name: "Добрич", company_id: C3, blank_name: "\"Темакс\" – Добрич", address: null, valid_from: null, valid_to: null });
    const [p] = kStaff(m);
    (m.staff.filter((s) => s.id === p)[0] as Record<string, unknown>).official_store = "Шумен";
    const q = await call(m, U.admin, { action: "staff_move", id: p, to_store: to, date: "2026-12-01" });
    return q.body.staff ? ((q.body.staff as Record<string, unknown>).official_store ?? null) : "ГРЕШКА " + JSON.stringify(q.body);
  };
  eq(await move("Добрич"), "Шумен", "Кърджали → Добрич (едно дружество с Шумен) — минава");
  eq(await move("Шумен"), null, "новият обект е официалният — отпада");
  eq(await move("Раднево"), null, "друго дружество — отпада");
});

// ── Д2 — load_month: elsewhere / guests / missing / choices.
Deno.test("Д2 load_month: работният обект — elsewhere; официалният — само подаденото, иначе missing; choices — офисът", async () => {
  const r = withOfficial(new MemRepo());
  const [k1, k2] = kStaff(r);                       // двама от Кърджали; k1 — официално в Шумен
  const p = r.staff.filter((s) => s.id === k1)[0] as Record<string, unknown>;
  Object.assign(p, { official_store: "Шумен", full_name: "Иван Гостев" });
  const lm = (u: User, store: string) => call(r, u, { action: "load_month", store, month: "2026-12" });
  // работният обект
  const a = await lm(U.admin, "Кърджали");
  eq(a.body.official.elsewhere, { [k1]: "Шумен" }, "Кърджали: k1 е официално в Шумен");
  eq(a.body.official.choices, ["Шумен"], "choices: само същото дружество (Раднево — друго, Добрич — без)");
  eq((await lm(U.mgrK, "Кърджали")).body.official.choices, null, "ръководителят — без choices");
  // официалният — Кърджали не е подаден
  const s1 = await lm(U.admin, "Шумен");
  eq([s1.body.official.guests, s1.body.official.missing], [[], [{ store: "Кърджали", staff_id: k1, name: "Иван Гостев" }]], "неподаден → missing");
  // Кърджали подаден: снимката + промените на госта
  const mo = await r.ensureMonth("Кърджали", "2026-12-01");
  Object.assign(mo, { status: "submitted", submitted_by_name: "Управител К", snapshot: { rows: [{ staff_id: k1, codes: ["Д5/З"], official: 168, official_store: "Шумен" }, { staff_id: k2, codes: ["Д4/З"], official_store: null }] } });
  r.changes.push({ id: nid(), month_id: mo.id, staff_id: k1, day: 3, planned_letter: "П", planned_code: null, actual: "Б", reason: "болен", trz_done: false },
                 { id: nid(), month_id: mo.id, staff_id: k2, day: 3, planned_letter: "П", planned_code: null, actual: "Б", reason: "болен", trz_done: false });
  const s2 = await lm(U.admin, "Шумен");
  const g = s2.body.official.guests;
  eq([g.length, g[0].store, g[0].status, g[0].rows.map((x: Record<string, unknown>) => x.staff_id), g[0].changes.map((c: ChangeRow) => c.staff_id)], [1, "Кърджали", "submitted", [k1], [k1]], "гостът — само неговият ред и промени");
  eq(s2.body.official.missing, [], "подаден → няма missing");
  // История: смяна ДНЕС не пипа подадения месец — Кърджали по снимката (elsewhere), Шумен — гостът остава
  p.official_store = null;
  eq((await lm(U.admin, "Шумен")).body.official.guests.length, 1, "подаден Кърджали: гостът — по снимката, не по живото");
  eq((await lm(U.admin, "Кърджали")).body.official.elsewhere, { [k1]: "Шумен" }, "подаден Кърджали: elsewhere — по снимката");
  p.official_store = "Шумен";
  // ТРЗ вижда същото (Шумен подаден)
  const sm = await r.ensureMonth("Шумен", "2026-12-01"); Object.assign(sm, { status: "submitted", snapshot: { rows: [] } });
  eq((await lm(U.trz, "Шумен")).body.official.guests.length, 1, "ТРЗ — гостът от подадения Кърджали");
  // върнат в чернова → пак missing
  Object.assign(mo, { status: "draft" });
  eq((await lm(U.admin, "Шумен")).body.official.missing.length, 1, "върнат → missing");
  // снимка отпреди миграцията (без ключа) — няма гост, няма elsewhere
  Object.assign(mo, { status: "submitted", snapshot: { rows: [{ staff_id: k1, codes: [] }, { staff_id: k2, codes: [] }] } });
  eq([(await lm(U.admin, "Шумен")).body.official.guests.length, (await lm(U.admin, "Кърджали")).body.official.elsewhere], [0, {}], "стара снимка — без официален друг обект");
  Object.assign(mo, { status: "draft" });
  // напуснал преди месеца — не е гост
  p.left_on = "2026-11-20";
  eq((await lm(U.admin, "Шумен")).body.official.missing.length, 0, "напуснал преди месеца — не");
  // преди миграцията — няма official
  eq("official" in (await call(new MemRepo(), U.admin, { action: "load_month", store: "Шумен", month: "2026-12" })).body, false, "без колоната — без official");
});

Deno.test("Д submit: official_store се щампова в редовете на снимката от сървъра (не от браузъра); преди миграцията — без ключа", async () => {
  const r = withOfficial(new MemRepo());
  const ids = await filled(r);
  (r.staff.filter((s) => s.id === ids[0])[0] as Record<string, unknown>).official_store = "Шумен";
  const s = snap(ids);
  (s.rows[1] as Record<string, unknown>).official_store = "Раднево";          // браузърът не решава
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: s })).status, 200, "подаден");
  const rows = (r.months[0].snapshot as { rows: Record<string, unknown>[] }).rows;
  eq([rows[0].official_store, rows[1].official_store], ["Шумен", null], "от живия персонал");
  const r0 = new MemRepo(); const i0 = await filled(r0);
  eq((await call(r0, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(i0) })).status, 200, "без колоната — подаден");
  eq("official_store" in (r0.months[0].snapshot as { rows: Record<string, unknown>[] }).rows[0], false, "без колоната — без ключа");
});

// ── „Разрешено под нормата“ (решение на Тенчо 16.12.2026): staff_under_norm — права, причина, одит; „Подай“ и снимката.
const UN = (id: string, ok: boolean, reason: unknown = "по молба на служителя", store = "Кърджали") => ({ action: "staff_under_norm", store, id, ok, reason });
const regU = (email: string, stores: string[]): User => ({ id: nid(), email, display_name: "Рег " + email, store_name: "Централен офис", role: "accounting", is_regional: true, assigned_stores: stores, active: true });

Deno.test("под нормата: underNormAllows — само под нормата и само с изключение; canUnderNorm — admin / ТРЗ / регионален на своя", () => {
  eq([underNormAllows({ under_norm_ok: true }, -26), underNormAllows({ under_norm_ok: true }, 4), underNormAllows({ under_norm_ok: true }, 0),
    underNormAllows({ under_norm_ok: false }, -26), underNormAllows({ under_norm_ok: null }, -26), underNormAllows(null, -26), underNormAllows({ under_norm_ok: true }, null)],
    [true, false, false, false, false, false, false], "граници");
});

Deno.test("под нормата: staff_under_norm — кой може, причина ≥ 5, чужд обект, одит, двойка", async () => {
  const r = new MemRepo();
  const [a] = kStaff(r);
  const regK = regU("reg.k@temax.bg", ["Кърджали"]), regSh = regU("reg.sh@temax.bg", ["Шумен"]);
  r.users.push(regK, regSh);
  [regK, regSh].forEach((u) => r.access.push({ id: nid(), list: "edit", email: u.email, note: null } as AccessRow));
  const st = () => r.staff.filter((s) => s.id === a)[0] as Record<string, unknown>;
  eq((await call(r, U.mgrK, UN(a, true))).status, 403, "управителят — не");
  eq(st().under_norm_ok, undefined, "нищо не е записано");
  eq((await call(r, regSh, UN(a, true))).status, 403, "регионален на чужд обект — не");
  eq((await call(r, regK, UN(a, true, "abc "))).body.reason, "under_norm_reason", "причина под 5 знака — отказ");
  eq((await call(r, regK, UN(a, true, ""))).body.reason, "under_norm_reason", "без причина — отказ");
  eq((await call(r, regK, UN(a, true, null))).body.reason, "under_norm_reason", "причина null — отказ");
  eq((await call(r, regK, { action: "staff_under_norm", store: "Кърджали", id: a, ok: "да", reason: "по молба" })).status, 400, "ok не е boolean");
  eq(st().under_norm_ok, undefined, "след отказите — нищо");
  const x = await call(r, regK, UN(a, true, "  по молба на служителя  "));
  eq(x.status, 200, "регионалният на обекта — да: " + JSON.stringify(x.body));
  eq([st().under_norm_ok, st().under_norm_reason, st().under_norm_set_by], [true, "по молба на служителя", "reg.k@temax.bg"], "записано, причината без интервалите");
  const au = r.gaudits.filter((e) => e.event === "grafik_staff_under_norm").pop()!;
  eq([au.store_name, (au.details as Record<string, unknown>).ok, (au.details as Record<string, unknown>).reason], ["Кърджали", true, "по молба на служителя"], "одит с причината");
  eq((await call(r, U.trz, UN(a, false, "вече работи на пълно"))).status, 200, "ТРЗ маха");
  eq([st().under_norm_ok, st().under_norm_reason, st().under_norm_set_by], [false, null, "trz@temax.bg"], "махнато");
  eq((r.gaudits.filter((e) => e.event === "grafik_staff_under_norm").pop()!.details as Record<string, unknown>).reason, "вече работи на пълно", "причината за махането — в одита");
  eq((await call(r, U.admin, UN(a, true))).status, 200, "admin слага");
  eq((await call(r, U.admReg, UN(a, true))).status, 403, "регионален admin на чужд обект — не");
  eq((await call(r, U.admin, UN(a, true, "по молба", "Шумен"))).status, 404, "служителят не е от обекта");
  // двойка — и двата реда
  const r2 = new MemRepo();
  const p = await paired(r2);
  eq((await call(r2, U.admin, UN(p.a, true))).status, 200, "двойка");
  eq(r2.staff.filter((s) => s.id === p.a || s.id === p.b).map((s) => (s as Record<string, unknown>).under_norm_ok), [true, true], "и двата договора");
});

Deno.test("под нормата: „Подай“ — с изключение под нормата минава, без него спира; над нормата — спира и с изключение; снимката носи причината от сървъра", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  const s = snap(ids);
  s.rows.forEach((x) => { (x.codes as string[])[1] = "Д5/1"; });
  Object.assign(s.rows[0], { official: 54, target: 80, diff: -26, under_norm: "ФАЛШИВО" });
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: s })).body.reason, "off_norm", "без изключение — спира (и с under_norm от браузъра)");
  await call(r, U.admin, UN(ids[0], true, "намалено работно време"));
  Object.assign(s.rows[0], { official: 92, target: 80, diff: 12 });
  eq((await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: s })).body.reason, "off_norm", "над нормата — спира и с изключение");
  Object.assign(s.rows[0], { official: 54, target: 80, diff: -26 });
  (s.rows[1] as Record<string, unknown>).under_norm = "ФАЛШИВО";
  const x = await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: s });
  eq(x.status, 200, "с изключение, 54 / 80 — подаден: " + JSON.stringify(x.body));
  const rows = (r.months[0].snapshot as { rows: Record<string, unknown>[] }).rows;
  eq([rows[0].under_norm, "under_norm" in rows[1]], ["намалено работно време", false], "причината — от живия персонал; чуждото от браузъра — махнато");
  eq(snapshotOffNorm(r.months[0].snapshot), [], "обзорът — не е извън нормата");
  eq(snapshotOffNorm({ rows: [{ full_name: "А", codes: ["Д5/1"], official: 92, target: 80, diff: 12, under_norm: "x" }] }), ["А: 92 ч. вместо 80 ч."], "над нормата — и с изключение");
});

Deno.test("под нормата: „➕ Втори договор“ след изключението — новият ред го наследява (16.12.2026)", async () => {
  const r = new MemRepo();
  const [a] = kStaff(r);
  Object.assign(r.staff.filter((s) => s.id === a)[0], { full_name: "Иван Петров Иванов", contract_title: "Работник склад", hours_per_day: 8, hired_on: "2026-01-10", sector_id: null, position: "Склад" });
  eq((await call(r, U.admin, UN(a, true, "намалено работно време"))).status, 200, "изключението на първия");
  const x = await second(r, U.mgrK, a);
  eq(x.status, 200, "staff_second: " + JSON.stringify(x.body));
  const B = (x.body.staff as Staff[])[1] as Record<string, unknown>;
  eq([B.under_norm_ok, B.under_norm_reason], [true, "намалено работно време"], "вторият — със същото изключение");
});

// ── Период на отсъствие (17.12.2026, решение на Тенчо; сесия grafik-otsastvia-period) ─────────────
// Ноември 2026: ids[0] — П в делник, почивка (празно) в ден d, където d % 7 ∈ {0, 1} (1, 7, 8, 14, 15, 21, 22, 28, 29).
const PL = () => Array.from({ length: 30 }, (_, i) => ((i + 1) % 7 === 0 || (i + 1) % 7 === 1) ? "" : "П");
async function periodSub(r: MemRepo) {
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: PL() }, { staff_id: ids[1], letters: PL() }] });
  eq((await sub(r, snap(ids))).status, 200, "подаден");
  return ids;
}
const per = (r: MemRepo, who: User, f: Record<string, unknown>, now?: number) =>
  call(r, who, { action: "changes_period_save", store: "Кърджали", month: "2026-11", ...f }, now === undefined ? {} : { now });
const perDel = (r: MemRepo, who: User, pid: string, now?: number) =>
  call(r, who, { action: "changes_period_delete", store: "Кърджали", month: "2026-11", period_id: pid }, now === undefined ? {} : { now });
const days = (r: MemRepo, sid: string) => r.changes.filter((c) => c.staff_id === sid).map((c) => c.day).sort((a, b) => a - b);

Deno.test("период: нов — ред за всеки работен ден, почивните прескочени, общ period_id, одит", async () => {
  const r = new MemRepo();
  const ids = await periodSub(r);
  const x = await per(r, U.mgrK, { staff_id: ids[0], actual: "Б", from: "2026-11-01", to: "2026-11-10", reason: "  БЛ №  E123 " });
  eq(x.status, 200, "записан: " + JSON.stringify(x.body));
  eq(days(r, ids[0]), [2, 3, 4, 5, 6, 9, 10], "делниците; 1, 7, 8 — почивка по график");
  eq(new Set(r.changes.map((c) => c.period_id)).size, 1, "един period_id");
  eq(r.changes[0].period_id, x.body.period_id, "върнатият period_id");
  eq([r.changes[0].reason, r.changes[0].actual, r.changes[0].planned_letter, r.changes[0].source], ["БЛ № E123", "Б", "П", "manual"], "основание (изчистено), вид, по график");
  eq([x.body.days, x.body.written, (x.body.skipped as unknown[]).length], [7, 7, 3], "отговорът");
  eq(r.periodCalls.length, 1, "една заявка към базата");
  const a = r.audits.slice(-1)[0] as unknown as { event: string; details: Record<string, unknown> };
  eq([a.event, a.details.from, a.details.to, a.details.days], ["grafik_period_create", "2026-11-01", "2026-11-10", [2, 3, 4, 5, 6, 9, 10]], "одит");
});

Deno.test("период: съкращаване и удължаване — като цяло, редовете на останалите дни се пазят", async () => {
  const r = new MemRepo();
  const ids = await periodSub(r);
  const x = await per(r, U.mgrK, { staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-10", reason: "БЛ 1" });
  const pid = x.body.period_id as string, id2 = r.changes.filter((c) => c.day === 2)[0].id;
  const s = await per(r, U.mgrK, { period_id: pid, staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-04", reason: "БЛ 1" });
  eq([s.status, s.body.deleted], [200, 4], "съкратен: " + JSON.stringify(s.body));
  eq(days(r, ids[0]), [2, 3, 4], "остават 2–4");
  eq(r.changes.filter((c) => c.day === 2)[0].id, id2, "същият ред (не е изтрит и вмъкнат пак)");
  const e = await per(r, U.mgrK, { period_id: pid, staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-13", reason: "БЛ 1 + продължение БЛ 2" });
  eq(e.status, 200, "удължен");
  eq(days(r, ids[0]), [2, 3, 4, 5, 6, 9, 10, 11, 12, 13], "до 13-и");
  eq([...new Set(r.changes.map((c) => c.reason))], ["БЛ 1 + продължение БЛ 2"], "новото основание — на всички дни");
  eq(r.audits.slice(-1)[0].event, "grafik_period_update", "одит на промяната");
  eq((await per(r, U.mgrK, { period_id: pid, staff_id: ids[1], actual: "Б", from: "2026-11-02", to: "2026-11-04", reason: "x" })).body.reason, "bad_request", "служителят не се сменя");
  eq((await per(r, U.mgrK, { period_id: pid, staff_id: ids[0], actual: "О", from: "2026-11-02", to: "2026-11-04", reason: "x" })).body.reason, "bad_request", "видът не се сменя");
  const d = await perDel(r, U.mgrK, pid);
  eq([d.status, d.body.deleted, r.changes.length], [200, 10, 0], "изтрит целият");
  eq(r.audits.slice(-1)[0].event, "grafik_period_delete", "одит на изтриването");
});

Deno.test("период: през два месеца — отказ с текста от решението; нищо не е записано", async () => {
  const r = new MemRepo();
  const ids = await periodSub(r);
  const x = await per(r, U.mgrK, { staff_id: ids[0], actual: "Б", from: "2026-11-27", to: "2026-12-03", reason: "БЛ" }, dayClock("2026-11", 27));
  eq([x.status, x.body.reason, x.body.message], [409, "cross_month", "Периодът е до 30.11. За декември: ако графикът е чернова — пиши О/Б направо в него; ако е подаден — въведи периода в декември."], "до края на месеца");
  const y = await per(r, U.mgrK, { staff_id: ids[0], actual: "О", from: "2026-10-29", to: "2026-11-03", reason: "молба" }, dayClock("2026-11", 1));
  eq([y.status, y.body.message], [409, "Периодът е от 01.11. За октомври: ако графикът е чернова — пиши О/Б направо в него; ако е подаден — въведи периода в октомври."], "от началото");
  eq([r.changes.length, r.periodCalls.length], [0, 0], "нищо");
  eq(periodMonthMsg({ start: "2026-12-01", end: "2026-12-31" }, "2026-12-28", "2027-01-04"),
    "Периодът е до 31.12. За януари: ако графикът е чернова — пиши О/Б направо в него; ако е подаден — въведи периода в януари.", "декември → януари (точният текст на Тенчо)");
  eq(periodMonthMsg({ start: "2026-12-01", end: "2026-12-31" }, "2026-12-01", "2026-12-31"), null, "целият месец — наред");
});

Deno.test("период: ден със същото отсъствие — влиза (и от „Днес“); друго / друг период — отказ на целия с дните", async () => {
  const r = new MemRepo();
  const ids = await periodSub(r);
  const mid = r.months[0].id;
  r.changes.push({ id: "11111111-0000-4000-8000-000000000001", month_id: mid, staff_id: ids[0], day: 3, planned_letter: "П", planned_code: "", actual: "Б", reason: "Дневна присъствена — болничен", trz_done: false, source: "daily" });
  r.changes.push({ id: "11111111-0000-4000-8000-000000000002", month_id: mid, staff_id: ids[0], day: 12, planned_letter: "П", planned_code: "", actual: "О", reason: "молба", trz_done: false, source: "manual" });
  const bad = await per(r, U.mgrK, { staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-13", reason: "БЛ 5" });
  const nm = String(r.staff.filter((s) => s.id === ids[0])[0].full_name);
  eq([bad.status, bad.body.reason, bad.body.days], [409, "period_conflict", [nm + " 12.11: О"]], "друг вид на 12-и: " + JSON.stringify(bad.body));
  assert(String(bad.body.message).indexOf("12.11: О") > 0, "денят е в текста");
  eq([r.changes.length, r.periodCalls.length], [2, 0], "нищо не е записано");
  const ok = await per(r, U.mgrK, { staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-11", reason: "БЛ 5" });
  eq(ok.status, 200, "без 12-и: " + JSON.stringify(ok.body));
  const d3 = r.changes.filter((c) => c.day === 3)[0];
  eq([d3.id, d3.period_id, d3.source, d3.reason], ["11111111-0000-4000-8000-000000000001", ok.body.period_id, "daily", "БЛ 5"], "Б от „Днес“ — присъединен (същият ред)");
  const two = await per(r, U.mgrK, { staff_id: ids[0], actual: "Б", from: "2026-11-10", to: "2026-11-13", reason: "друг БЛ" });
  eq([two.status, (two.body.days as string[]).length], [409, 3], "засичане с друг период (10, 11) + О на 12-и: " + JSON.stringify(two.body.days));
  assert((two.body.days as string[]).some((x) => /10\.11: в друг период/.test(x)), "„в друг период“");
});

Deno.test("период: основанието и видът — задължителни; почивка не е период; служител извън графика; празен период", async () => {
  const r = new MemRepo();
  const ids = await periodSub(r);
  const base = { staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-04" };
  eq((await per(r, U.mgrK, { ...base, reason: "" })).body.reason, "bad_request", "празно основание");
  eq(/Основанието/.test(String((await per(r, U.mgrK, { ...base, reason: "   " })).body.message)), true, "само интервали — пак празно");
  eq((await per(r, U.mgrK, { ...base, reason: "x".repeat(301) })).body.reason, "bad_request", "над 300 знака");
  eq((await per(r, U.mgrK, { ...base, actual: "почивка", reason: "x" })).body.reason, "bad_request", "„почивка“ не е период");
  eq((await per(r, U.mgrK, { ...base, actual: "П", reason: "x" })).body.reason, "bad_request", "работна буква не е период");
  eq((await per(r, U.mgrK, { ...base, from: "2026-11-05", to: "2026-11-04", reason: "x" })).body.reason, "bad_request", "до < от");
  eq((await per(r, U.mgrK, { ...base, from: "2026-11-31", to: "2026-11-31", reason: "x" })).body.reason, "bad_request", "несъществуваща дата");
  const e = await per(r, U.mgrK, { ...base, from: "2026-11-07", to: "2026-11-08", reason: "x" });
  eq([e.status, e.body.reason], [409, "empty_period"], "само почивни дни");
  eq((await per(r, U.mgrK, { ...base, staff_id: kStaff(r, "Шумен")[0], reason: "x" })).body.reason, "not_in_schedule", "чужд служител");
  eq(PERIOD_ACTUALS, ["Б", "О", "Н", "Д", "А", "С", "Майч"], "видовете");
  eq(r.changes.length, 0, "нищо");
});

Deno.test("период: граничните дни — първи и последен ден на месеца", async () => {
  const r = new MemRepo();
  const ids = await periodSub(r);
  r.rows.filter((q) => q.staff_id === ids[0])[0].letters[0] = "П";   // 1-ви — работен
  const a = await per(r, U.mgrK, { staff_id: ids[0], actual: "Б", from: "2026-11-01", to: "2026-11-02", reason: "БЛ 1" });
  eq([a.status, days(r, ids[0])], [200, [1, 2]], "1-ви влиза");
  const z = await per(r, U.mgrK, { staff_id: ids[0], actual: "О", from: "2026-11-30", to: "2026-11-30", reason: "молба 2" });
  eq([z.status, days(r, ids[0])], [200, [1, 2, 30]], "30-и (последният) влиза");
  const zz = await per(r, U.mgrK, { staff_id: ids[0], actual: "О", from: "2026-11-30", to: "2026-12-01", reason: "молба 3" });
  eq(zz.body.reason, "cross_month", "30.11–01.12 — отказ");
});

Deno.test("период: отразените в ТРЗ не се пипат — в обхвата остават, извън него — отказ; изтриване — отказ", async () => {
  const r = new MemRepo();
  const ids = await periodSub(r);
  const x = await per(r, U.mgrK, { staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-06", reason: "БЛ 1" });
  const pid = x.body.period_id as string;
  const t = r.changes.filter((c) => c.day === 3)[0]; t.trz_done = true;
  const ok = await per(r, U.mgrK, { period_id: pid, staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-05", reason: "БЛ 1 поправен" });
  eq(ok.status, 200, "съкратен отзад: " + JSON.stringify(ok.body));
  eq([t.reason, r.changes.filter((c) => c.day === 2)[0].reason], ["БЛ 1", "БЛ 1 поправен"], "отразеният — непипнат, другите — с новото основание");
  const no = await per(r, U.mgrK, { period_id: pid, staff_id: ids[0], actual: "Б", from: "2026-11-04", to: "2026-11-05", reason: "БЛ 1" }, dayClock("2026-11", 2));
  eq([no.status, no.body.reason, /03\.11/.test(String(no.body.message))], [409, "trz_done", true], "3-ти излиза, а е в ТРЗ");
  eq(days(r, ids[0]), [2, 3, 4, 5], "нищо не е пипнато");
  eq((await perDel(r, U.admin, pid)).body.reason, "trz_done", "изтриване — отказ (и за admin: първо ТРЗ махат отметката)");
});

// 18.12.2026 (решение на Тенчо, вариант А): отсъствието (и периодът) — без прозореца на обекта, и за минал месец.
Deno.test("период (18.12, вариант А): задна дата — 3 дни назад, първи ден, минал месец; ТРЗ не се пипа; бъдещите — да", async () => {
  const r = new MemRepo();
  const ids = await periodSub(r);
  const back = await per(r, U.mgrK, { staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-06", reason: "БЛ № 1" }, dayClock("2026-11", 12));
  eq([back.status, days(r, ids[0])], [200, [2, 3, 4, 5, 6]], "днес 12.11: 02–04.11 са преди днес − 7 — пак да: " + JSON.stringify(back.body));
  const pid = back.body.period_id as string;
  const sh = await per(r, U.mgrK, { period_id: pid, staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-04", reason: "БЛ № 1" }, dayClock("2026-11", 20));
  eq([sh.status, days(r, ids[0])], [200, [2, 3, 4]], "днес 20.11: съкращаване на стар период — да");
  const ex = await per(r, U.mgrK, { period_id: pid, staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-10", reason: "БЛ № 1 + № 2" }, dayClock("2026-11", 20));
  eq([ex.status, days(r, ids[0])], [200, [2, 3, 4, 5, 6, 9, 10]], "днес 20.11: удължаване в стари дни — да");
  r.rows.filter((q) => q.staff_id === ids[1])[0].letters[0] = "П";
  const d1 = await per(r, U.mgrK, { staff_id: ids[1], actual: "Б", from: "2026-11-01", to: "2026-11-01", reason: "БЛ № 3" }, dayClock("2026-11", 20));
  eq([d1.status, days(r, ids[1])], [200, [1]], "първият ден на месеца, днес 20.11 — да");
  r.changes.filter((c) => c.staff_id === ids[0] && c.day === 2)[0].trz_done = true;
  eq((await per(r, U.mgrK, { period_id: pid, staff_id: ids[0], actual: "Б", from: "2026-11-03", to: "2026-11-10", reason: "БЛ" }, dayClock("2026-11", 20))).body.reason, "trz_done", "отразеният в ТРЗ 02.11 не излиза от периода");
  eq((await perDel(r, U.mgrK, pid, dayClock("2026-11", 20))).body.reason, "trz_done", "и периодът с него не се маха");
  // Минал месец: днес 05.12, болничен за 23–27.11, донесен сега.
  const dec = dayClock("2026-12", 5);
  const pm = await per(r, U.mgrK, { staff_id: ids[1], actual: "Б", from: "2026-11-23", to: "2026-11-27", reason: "БЛ № 77 (донесен 05.12)" }, dec);
  eq([pm.status, days(r, ids[1])], [200, [1, 23, 24, 25, 26, 27]], "минал месец — да: " + JSON.stringify(pm.body));
  eq((await perDel(r, U.mgrK, pm.body.period_id as string, dec)).status, 200, "минал месец — махане: да");
  const one = await call(r, U.mgrK, { action: "changes_save", store: "Кърджали", month: "2026-11", staff_id: ids[1], day: 30, actual: "Б", reason: "БЛ № 78" }, { now: dec });
  eq(one.status, 200, "единично отсъствие в минал месец — да");
  eq((await call(r, U.mgrK, { action: "changes_save", store: "Кърджали", month: "2026-11", staff_id: ids[1], day: 27, actual: "почивка", reason: "размяна" }, { now: dec })).body.reason, "window", "„почивка“ в минал месец — не (прозорецът остава)");
  eq((await call(r, U.mgrK, { action: "changes_save", store: "Кърджали", month: "2026-11", staff_id: ids[1], day: 4, actual: "ЗД", reason: "смяна" }, { now: dayClock("2026-11", 20) })).body.reason, "window", "смяна 16 дни назад — не");
  eq((await dsave(r, U.mgrK, "2026-11-27", [], {}, dec)).body.reason, "daily_locked", "„✅ Днес“ — прозорецът остава (минал месец — не)");
  const fut = await per(r, U.mgrK, { staff_id: ids[0], actual: "О", from: "2026-11-16", to: "2026-11-20", reason: "отпуск" }, dayClock("2026-11", 6));
  eq(fut.status, 200, "бъдещ отпуск — както досега");
});

Deno.test("период т.5б: човек с 2 договора — огледално на втория ред, същият period_id; изтриването — и двата", async () => {
  const r = new MemRepo();
  const { a, b } = await pairedSub(r);
  const x = await per(r, U.mgrK, { staff_id: a, actual: "Б", from: "2026-11-02", to: "2026-11-04", reason: "БЛ 9" });
  eq(x.status, 200, "записан: " + JSON.stringify(x.body));
  eq([days(r, a), days(r, b)], [[2, 3, 4], [2, 3, 4]], "и двата реда");
  eq(new Set(r.changes.map((c) => c.period_id)).size, 1, "един period_id");
  eq(pch(r, b, 2)[0].planned_letter, "В", "вторият — своята смяна по график");
  const s = await per(r, U.mgrK, { period_id: x.body.period_id, staff_id: b, actual: "Б", from: "2026-11-02", to: "2026-11-03", reason: "БЛ 9" });
  eq([s.status, days(r, a), days(r, b)], [200, [2, 3], [2, 3]], "съкратен от реда на втория — и двата");
  eq([(await perDel(r, U.mgrK, x.body.period_id as string)).body.deleted, r.changes.length], [4, 0], "изтрит — и двата");
});

Deno.test("период: ръчна корекция на ден — откъсва го („✎“ и „✅ Днес“); „Днес“ вижда периода като отсъствие", async () => {
  const r = new MemRepo();
  const ids = await periodSub(r);
  const x = await per(r, U.mgrK, { staff_id: ids[0], actual: "Б", from: "2026-11-02", to: "2026-11-06", reason: "БЛ" });
  const pid = x.body.period_id as string;
  const g = await dget(r, U.mgrK, { date: "2026-11-03" }, dayClock("2026-11", 3));
  const p = (g.body.people as { staff_id: string; change: ChangeRow | null }[]).filter((q) => q.staff_id === ids[0])[0];
  eq([p.change && p.change.actual, p.change && p.change.period_id], ["Б", pid], "„Днес“: денят идва с отсъствието от периода");
  const d4 = r.changes.filter((c) => c.day === 4)[0];
  const e = await chg(r, U.mgrK, { id: d4.id, staff_id: ids[0], day: 4, actual: "О", reason: "грешка — отпуск" });
  eq([e.status, d4.period_id], [200, null], "друг вид през ✎ — откъснат");
  const d5 = r.changes.filter((c) => c.day === 5)[0];
  eq((await chg(r, U.mgrK, { id: d5.id, staff_id: ids[0], day: 5, actual: "Б", reason: "БЛ (поправен №)" })).status, 200, "само основанието");
  eq(d5.period_id, pid, "същият вид — остава в периода");
  await r.dailySave({ store_name: "Кърджали", month_id: r.months[0].id, day: "2026-11-06", actor: "x", actor_name: "x", late: false, correction: null, changes_delete: [],
    changes_upsert: [{ staff_id: ids[0], planned_letter: "П", planned_code: "", actual: "Н", reason: "Дневна присъствена — неплатен", trip_store: null }], marks: [] });
  eq(r.changes.filter((c) => c.day === 6)[0].period_id, null, "„Днес“ с друго — откъснат (емулацията на grafik_daily_save)");
  eq(r.changes.filter((c) => c.period_id === pid).map((c) => c.day).sort(), [2, 3, 5], "периодът — без откъснатите");
  const d2 = r.changes.filter((c) => c.day === 2)[0];
  eq((await chg(r, U.mgrK, { id: d2.id, staff_id: ids[1], day: 2, actual: "Б", reason: "БЛ" })).status, 200, "✏️ — друг служител, същият вид");
  eq([d2.staff_id, d2.period_id], [ids[1], null], "преместен на друг човек — откъснат (не смесва двама в един период)");
  eq(r.changes.filter((c) => c.period_id === pid).map((c) => c.day).sort(), [3, 5], "периодът — само на първия");
});

Deno.test("periodPlan: прескочени дни — не е на работа, по график същото, майчинство", () => {
  const st = [{ id: "s", store_name: "К", hired_on: "2026-11-03", left_on: "2026-11-05" } as Staff];
  const L = ["П", "П", "П", "Б", "П", "П"].concat(new Array(24).fill(""));
  const pl = periodPlan({ m: { start: "2026-11-01", end: "2026-11-30" }, sid: "s", targets: ["s"], actual: "Б", from: "2026-11-01", to: "2026-11-06", reason: "x", pid: null,
    changes: [], snap: [{ staff_id: "s", codes: [] }], rows: [{ staff_id: "s", letters: L } as RowRec], staff: st, restNo: () => false });
  eq(pl.upsert.map((u) => u.day), [3, 5], "3 и 5");
  eq(pl.skipped.map((s) => s.date.slice(8) + ":" + s.why), ["01:не е на работа", "02:не е на работа", "04:по график е Б", "06:не е на работа"], "защо");
});

// ── Поправки на ТРЗ в официалния (решение на Тенчо 18.12.2026, сесия grafik-trz-korekcii) ─────────────
// Ноември 2026 = З1; 1.11 — неделя. Кодовете: Д1/З (П, 8 ч.), Д5/З (ЛД), Д6/2 (П в неделя), К (командировка),
// Д5/1 (П, 4 ч.), О / Б (отсъствия). ids[1] — договор 4 ч. (снимката).
class FixRepo extends MemRepo {
  override async setupRaw(store: string): Promise<SetupRaw> {
    const s = await super.setupRaw(store);
    const c = (code: string, hours: number | null, kind: string) => ({ vtr_id: VTR, code, hours, kind, seasons: null, legend: null, sort_order: 90, valid_from: null, valid_to: null });
    s.codes = s.codes.concat([c("Д6/2", 8, "work"), c("К", null, "trip"), c("Д5/1", 4, "work"), c("О", null, "absence"), c("Б", null, "absence")] as SetupRaw["codes"]);
    const l = (letter: string, day_kind: string, code: string, hours_per_day: number | null = null) => ({ vtr_id: VTR, letter, day_kind, code, hours_per_day, valid_from: null, valid_to: null });
    s.letterMap = [l("П", "З1", "Д1/З"), l("ЛД", "З1", "Д5/З"), l("П", "Н", "Д6/2"), l("К", "З1", "К"), l("К", "Н", "К"), l("П", "З1", "Д5/1", 4)] as SetupRaw["letterMap"];
    return s;
  }
}
async function fixReady(status: MonthRow["status"] = "approved_regional") {
  const r = new FixRepo();
  const ids = await submittedK(r);
  (r.months[0].snapshot as { rows: Record<string, unknown>[] }).rows[1].hours_per_day = 4;
  r.months[0].status = status;
  return { r, ids };
}
const fx = (r: MemRepo, who: User, f: Record<string, unknown>) => call(r, who, { action: "fix_set", store: "Кърджали", month: "2026-11", ...f });

Deno.test("fix_set: кой (ТРЗ и admin) и кога (одобрен от регионалния / одобрен)", async () => {
  for (const st of ["approved_regional", "approved"] as const) {
    const { r, ids } = await fixReady(st);
    const f = { staff_id: ids[0], day: 2, code: "Д5/З", reason: "смяна по молба" };
    eq((await fx(r, U.mgrK, f)).status, 403, st + ": управителят — не");
    eq((await fx(r, U.regSh, f)).status, 403, st + ": регионалният — не");
    eq((await fx(r, U.admReg, f)).status, 403, st + ": регионален с роля admin в портала, но без canAdmin в Кърджали — не");
    const t = await fx(r, U.trz, f);
    eq([t.status, t.body.row.code, t.body.row.prev_code, t.body.row.created_by], [200, "Д5/З", "Д1/З", "trz@temax.bg"], st + ": ТРЗ — да (стар код от снимката)");
    eq((await fx(r, U.admin, { ...f, day: 3, code: "" })).status, 200, st + ": admin — да, и почивка");
    eq(r.rows.length > 0 && JSON.stringify((r.months[0].snapshot as { rows: { codes: string[] }[] }).rows[0].codes.slice(1, 3)), '["Д1/З","Д1/З"]', st + ": снимката не е пипана");
  }
  for (const st of ["submitted", "draft"] as const) {
    const { r, ids } = await fixReady(st);
    const a = await fx(r, U.trz, { staff_id: ids[0], day: 2, code: "Д5/З", reason: "x" });
    eq([a.status, a.body.reason], [409, "fix_status"], st + ": ТРЗ — не");
    eq((await fx(r, U.admin, { staff_id: ids[0], day: 2, code: "Д5/З", reason: "x" })).body.reason, "fix_status", st + ": admin — също не");
  }
});

Deno.test("fix_set: код за договора и деня, причина, същият код, денят, човекът", async () => {
  const { r, ids } = await fixReady();
  const bad = async (f: Record<string, unknown>) => { const x = await fx(r, U.trz, { staff_id: ids[0], day: 2, code: "Д5/З", reason: "x", ...f }); return x.status + ":" + x.body.reason; };
  eq(await bad({ code: "Д99" }), "400:bad_code", "непознат код");
  eq(await bad({ code: "Д6/2" }), "400:bad_code", "неделният код в делник — не");
  eq(await bad({ code: "Д5/1" }), "400:bad_code", "кодът на 4-часовия договор на 8-часов — не");
  eq(await bad({ code: 5 }), "400:bad_request", "код не-текст");
  eq(await bad({ reason: "   " }), "400:reason", "празна причина");
  eq(await bad({ reason: undefined }), "400:reason", "без причина");
  eq(await bad({ reason: "x".repeat(301) }), "400:reason", "301 знака");
  eq(await bad({ reason: "x".repeat(300) }), "200:undefined", "точно 300 знака — да");
  eq(await bad({ code: "Д1/З", day: 3 }), "400:same", "същият като в графика — няма какво");
  eq(await bad({ day: 31 }), "400:bad_request", "31 ноември");
  eq(await bad({ day: 0 }), "400:bad_request", "ден 0");
  eq(await bad({ staff_id: nid() }), "400:not_in_schedule", "човек извън снимката");
  eq((await fx(r, U.trz, { staff_id: ids[0], day: 1, code: "Д6/2", reason: "неделя" })).status, 200, "неделя — неделният код");
  eq(await bad({ day: 4, code: "К" }), "400:bad_code", "командировка — не излиза в официалния (30.12.2026)");
  eq((await fx(r, U.trz, { staff_id: ids[0], day: 5, code: "О", reason: "отпуск" })).status, 200, "отсъствие");
  const e = await fx(r, U.trz, { staff_id: ids[0], day: 6, code: "Д99", reason: "x" });
  assert(/Може: почивка, Д1\/З, Д5\/З, О, Б/.test(e.body.message), "текстът казва какво може — " + e.body.message);
});

Deno.test("fix_set: два договора — по реда на всеки договор поотделно (4 ч.)", async () => {
  const { r, ids } = await fixReady();
  eq((await fx(r, U.trz, { staff_id: ids[1], day: 5, code: "Д1/З", reason: "x" })).body.reason, "bad_code", "4 ч.: кодът на 8 ч. — не");
  const a = await fx(r, U.trz, { staff_id: ids[1], day: 5, code: "Д5/1", reason: "работила" });
  eq([a.status, a.body.row.staff_id], [200, ids[1]], "4 ч.: Д5/1 — да, на неговия ред");
  eq(r.fixes.filter((f) => f.staff_id === ids[0]).length, 0, "другият договор — непипнат");
  eq((await fx(r, U.trz, { staff_id: ids[1], day: 1, code: "Д5/1", reason: "неделя" })).status, 200, "4 ч. без ред за неделя — кодовете за сезона");
});

Deno.test("fix_set / fix_delete: промяна, махане, одит", async () => {
  const { r, ids } = await fixReady("approved");
  const a = await fx(r, U.trz, { staff_id: ids[0], day: 2, code: "Д5/З", reason: "първо" });
  const b = await fx(r, U.admin, { staff_id: ids[0], day: 2, code: "", reason: "второ" });
  eq([b.status, b.body.row.id, b.body.row.code, b.body.row.reason, b.body.row.updated_by, r.fixes.length], [200, a.body.row.id, "", "второ", "ten.tenev@temax.bg", 1], "същата клетка — промяна, не втори ред");
  eq((await fx(r, U.trz, { staff_id: ids[0], day: 2, code: "Д1/З", reason: "обратно" })).status, 200, "при съществуваща — и към стария код (махането е отделно)");
  const del = (who: User, id: string) => call(r, who, { action: "fix_delete", store: "Кърджали", month: "2026-11", id });
  eq((await del(U.mgrK, a.body.row.id)).status, 403, "управителят не маха");
  eq((await del(U.regSh, a.body.row.id)).status, 403, "регионалният не маха");
  eq([(await del(U.trz, a.body.row.id)).status, r.fixes.length], [200, 0], "ТРЗ маха");
  eq((await del(U.trz, a.body.row.id)).status, 404, "втори път — 404");
  eq(r.audits.filter((x) => /official_fix/.test(x.event)).map((x) => x.event),
    ["grafik_official_fix_create", "grafik_official_fix_update", "grafik_official_fix_update", "grafik_official_fix_delete"], "одит: добавяне, промяна, махане");
  const last = r.audits.filter((x) => /official_fix_update/.test(x.event))[0] as unknown as { details: Record<string, unknown> };
  eq([last.details.code, last.details.calc_code, (last.details.was as Record<string, unknown>).code], ["", "Д1/З", "Д5/З"], "одитът — нов, изчислен и предишният код");
});

// ── Масови поправки (решение на Тенчо 24.12.2026, сесия grafik-trz-masovi-popravki) ─────────────
// Мутации, които тези тестове събарят: запис преди проверката на всички клетки; без prev_code от снимката;
// без връщане при паднал запис / одит; одит с непълен списък; лимит 501; проверката на статуса.
type Cell = { staff_id: string; day: number; code: string };
const bulk = (r: MemRepo, who: User, items: unknown, reason: unknown = "обща причина", more: Record<string, unknown> = {}) =>
  call(r, who, { action: "fixes_bulk_set", store: "Кърджали", month: "2026-11", items, reason, ...more });
const bulkDel = (r: MemRepo, who: User, ids: unknown) => call(r, who, { action: "fixes_bulk_delete", store: "Кърджали", month: "2026-11", ids });
const bulkEv = (r: MemRepo) => r.gaudits.filter((e) => e.event === "grafik_official_fixes_bulk");
const codesOf = (r: MemRepo, i: number) => (r.months[0].snapshot as { rows: { codes: string[] }[] }).rows[i].codes;
const rest20 = (ids: string[]): Cell[] => Array.from({ length: 10 }, (_, i) => i + 2).flatMap((day) => [0, 1].map((i) => ({ staff_id: ids[i], day, code: "" })));
const setSnap = (r: MemRepo, i: number, by: Record<number, string>) => Object.keys(by).forEach((d) => { codesOf(r, i)[+d - 1] = by[+d]; });
const workAll = (r: MemRepo) => { for (let d = 2; d <= 11; d++) { setSnap(r, 0, { [d]: "Д1/З" }); setSnap(r, 1, { [d]: "Д5/1" }); } };

Deno.test("fixes_bulk_set: 20 клетки — почивка с една причина; prev_code от снимката; едно събитие с точния списък, само в grafik_audit", async () => {
  const { r, ids } = await fixReady(); workAll(r);
  const old = (await fx(r, U.admin, { staff_id: ids[0], day: 2, code: "Д5/З", reason: "първо" })).body.row;
  r.fixes[0].prev_code = "СТАР";                                    // подадено наново: prev_code трябва да стане от сегашната снимка
  const items = rest20(ids), a = await bulk(r, U.trz, items, "  обща причина ");
  eq([a.status, a.body.saved, a.body.skipped, a.body.rows.length, r.fixes.length], [200, 20, 0, 20, 20], "всички");
  eq(r.fixes.every((f) => f.code === "" && f.reason === "обща причина" && f.updated_by === "trz@temax.bg" && f.month_id === r.months[0].id), true, "код, причина, кой");
  eq(r.fixes.map((f) => f.prev_code).sort().join(), Array(10).fill("Д1/З").concat(Array(10).fill("Д5/1")).join(), "prev_code — от снимката");
  const f0 = r.fixes.filter((f) => f.id === old.id)[0];
  eq([f0.day, f0.code, f0.created_by], [2, "", U.admin.email], "заварената — същият ред, създателят ѝ остава");
  eq([bulkEv(r).length, bulkEv(r)[0].store_name, bulkEv(r)[0].month, bulkEv(r)[0].user_email], [1, "Кърджали", "2026-11", "trz@temax.bg"], "едно събитие");
  eq(bulkEv(r)[0].details, { op: "set", month: "2026-11-01", status: "approved_regional", reason: "обща причина", count: 20, skipped: 0,
    cells: items.map((c, i) => ({ ...c, prev_code: i % 2 ? "Д5/1" : "Д1/З", was: i === 0 ? { code: "Д5/З", reason: "първо" } : null })) }, "точният списък");
  eq(r.audits.filter((x) => /fixes_bulk/.test(x.event)).length, 0, "не и в audit_log");
  eq(codesOf(r, 0)[1], "Д1/З", "снимката не е пипана");
});

Deno.test("fixes_bulk_set: една грешна клетка → 400 със списъка, нищо не е записано", async () => {
  const { r, ids } = await fixReady(); workAll(r);
  const good = rest20(ids), stranger = nid();
  const cases: [string, unknown, string][] = [
    ["кодът на 8 ч. върху 4-часов договор", { staff_id: ids[1], day: 12, code: "Д1/З" }, "bad_code"],
    ["неделен код в делник", { staff_id: ids[0], day: 12, code: "Д6/2" }, "bad_code"],
    ["код не-текст", { staff_id: ids[0], day: 12, code: null }, "bad_code"],
    ["31 ноември", { staff_id: ids[0], day: 31, code: "" }, "bad_day"],
    ["ден като текст", { staff_id: ids[0], day: "3", code: "" }, "bad_day"],
    ["човек извън снимката", { staff_id: stranger, day: 12, code: "" }, "not_in_schedule"],
    ["клетка два пъти", good[0], "duplicate"],
    ["не е обект", null, "not_in_schedule"],
  ];
  for (const [what, c, why] of cases) {
    const a = await bulk(r, U.trz, good.concat([c as Cell]));         // грешната е ПОСЛЕДНА — запис преди проверката би оставил 20
    eq([a.status, a.body.reason, a.body.bad.length, a.body.bad[0].reason], [400, "bad_cells", 1, why], what);
    eq([r.fixes.length, bulkEv(r).length], [0, 0], what + ": нищо");
  }
  const two = await bulk(r, U.trz, [{ staff_id: ids[0], day: 12, code: "Д99" }, good[0], { staff_id: ids[1], day: 13, code: "Д98" }]);
  eq(two.body.bad.map((x: Cell) => [x.staff_id, x.day, x.code]), [[ids[0], 12, "Д99"], [ids[1], 13, "Д98"]], "всички грешни, не само първата");
  assert(/^Нищо не е записано — 2 клетки пречат: .*12\.11.*13\.11/.test(two.body.message), two.body.message);
  for (const x of ["", "   ", undefined, null, "x".repeat(301)]) eq((await call(r, U.trz, { action: "fixes_bulk_set", store: "Кърджали", month: "2026-11", items: good, reason: x })).body.reason, "reason", "причина: " + String(x).slice(0, 5));
  eq((await bulk(r, U.trz, [])).status, 400, "празен списък");
  eq((await bulk(r, U.trz, "x")).status, 400, "не е списък");
  eq(r.fixes.length, 0, "накрая — нищо");
});

Deno.test("fixes_bulk_set: клетка, която вече е така, се прескача и се брои; само такива → без запис и одит", async () => {
  const { r, ids } = await fixReady(); workAll(r); setSnap(r, 0, { 7: "" });
  await fx(r, U.trz, { staff_id: ids[0], day: 3, code: "Д5/З", reason: "смяна" });
  const at = (d: number, code: string) => ({ staff_id: ids[0], day: d, code });
  const a = await bulk(r, U.trz, [at(2, ""), at(7, ""), at(4, "Д1/З"), at(3, "Д1/З")]);
  eq([a.status, a.body.saved, a.body.skipped], [200, 2, 2], "7-и (почивка) и 4-ти (същият код) — прескочени; 3-ти има поправка — пише се");
  eq(r.fixes.map((f) => [f.day, f.code]).sort(), [[2, ""], [3, "Д1/З"]], "записаните");
  eq([(bulkEv(r)[0].details as { skipped: number }).skipped, (bulkEv(r)[0].details as { cells: Cell[] }).cells.map((c) => c.day)], [2, [2, 3]], "одитът");
  const b = await bulk(r, U.trz, [at(7, "")]);
  eq([b.status, b.body.saved, b.body.skipped, bulkEv(r).length], [200, 0, 1, 1], "нищо за запис");
});

Deno.test("fixes_bulk: кой и кога; 500 — да, 501 — не", async () => {
  for (const st of ["submitted", "draft"] as const) {
    const { r, ids } = await fixReady(st);
    eq((await bulk(r, U.trz, rest20(ids))).body.reason, "fix_status", st + ": запис — не");
    eq((await bulkDel(r, U.admin, [nid()])).body.reason, "fix_status", st + ": връщане — не");
  }
  const { r, ids } = await fixReady("approved"); workAll(r);
  for (const u of [U.mgrK, U.regSh]) {
    eq((await bulk(r, u, rest20(ids))).status, 403, u.email + ": запис — не");
    eq((await bulkDel(r, u, [nid()])).status, 403, u.email + ": връщане — не");
  }
  const snapR = (r.months[0].snapshot as { rows: Record<string, unknown>[] }).rows;
  const many = Array.from({ length: 17 }, () => { const id = nid(); snapR.push({ staff_id: id, short_name: "Х", hours_per_day: 8, codes: Array(30).fill("Д1/З") }); return id; });
  const cells = many.flatMap((id) => Array.from({ length: 30 }, (_, i) => ({ staff_id: id, day: i + 1, code: "" })));
  const no = await bulk(r, U.trz, cells.slice(0, 501));
  eq([no.status, no.body.reason, r.fixes.length], [400, "too_many", 0], "501 — отказ");
  eq([(await bulk(r, U.trz, cells.slice(0, 500))).body.saved, r.fixes.length], [500, 500], "500 — да");
  eq((await bulkDel(r, U.trz, Array.from({ length: 501 }, () => nid()))).body.reason, "too_many", "501 за връщане — отказ");
});

Deno.test("fixes_bulk_set: паднал запис по средата / паднал одит → всичко обратно и грешка; колега междувременно — неговото остава", async () => {
  for (const what of ["upsert", "audit"] as const) {
    const { r, ids } = await fixReady(); workAll(r);
    await fx(r, U.admin, { staff_id: ids[0], day: 2, code: "Д5/З", reason: "първо" });
    Object.assign(r.fixes[0], { created_at: "2026-11-20T08:00:00+00:00", updated_at: "2026-11-20T08:00:00+00:00" });   // както ги връща базата
    const before = JSON.stringify(r.fixes), up = r.upsertFixes.bind(r), ga = r.gAudit.bind(r);
    let first = true;
    if (what === "upsert") r.upsertFixes = async (rows) => { if (!first) return await up(rows); first = false; await up(rows.slice(0, 7)); throw new Error("базата"); };
    else r.gAudit = async (e: GAuditEntry) => { if (e.event === "grafik_official_fixes_bulk") throw new Error("базата"); return await ga(e); };
    const a = await bulk(r, U.trz, rest20(ids));
    eq([a.status, a.body.ok, a.body.reason], [500, false, "fixes_bulk_failed"], what + ": грешка");
    eq([JSON.stringify(r.fixes), bulkEv(r).length], [before, 0], what + ": както преди действието");
  }
  const { r, ids } = await fixReady(); workAll(r);
  const up = r.upsertFixes.bind(r); let n = 0;
  r.upsertFixes = async (rows) => { if (n++) return await up(rows); await up(rows); const c = r.fixes.filter((f) => f.day === 5 && f.staff_id === ids[0])[0]; Object.assign(c, { code: "О", updated_at: "2030-01-01T00:00:00Z" }); throw new Error("x"); };
  await bulk(r, U.trz, rest20(ids));
  eq(r.fixes.map((f) => [f.day, f.code]), [[5, "О"]], "поправката на колегата не се пипа");
  const p = await fixReady(); workAll(p.r);
  p.r.upsertFixes = async () => { throw new Error("x"); }; let k = 0; const lf = p.r.listFixes.bind(p.r);
  p.r.listFixes = async (x) => { if (k++) throw new Error("y"); return await lf(x); };
  eq((await bulk(p.r, U.trz, rest20(p.ids))).body.reason, "fixes_bulk_partial", "и връщането падне → казва го");
});

Deno.test("fixes_bulk_delete: маха само посочените, одит; непозната → нищо; паднало триене / одит → върнати същите редове", async () => {
  const { r, ids } = await fixReady(); workAll(r);
  await bulk(r, U.trz, rest20(ids)); r.gaudits = [];
  const pick = r.fixes.slice(0, 5).map((f) => ({ ...f })), list = pick.map((f) => f.id), before = JSON.stringify(r.fixes.map((f) => f.id).sort());
  const bad = await bulkDel(r, U.trz, list.concat([nid()]));
  eq([bad.status, bad.body.reason, bad.body.bad.length, r.fixes.length], [400, "not_found", 1, 20], "непозната — нищо");
  eq((await bulkDel(r, U.trz, [])).status, 400, "празен"); eq((await bulkDel(r, U.trz, ["x"])).status, 400, "лошо id");
  const del = r.deleteFixes.bind(r), ga = r.gAudit.bind(r);
  let first = true;
  r.deleteFixes = async (x) => { if (!first) return await del(x); first = false; await del(x.slice(0, 2)); throw new Error("базата"); };
  eq((await bulkDel(r, U.trz, list)).body.reason, "fixes_bulk_failed", "паднало триене");
  eq([JSON.stringify(r.fixes.map((f) => f.id).sort()), bulkEv(r).length], [before, 0], "върнати със същите id");
  r.deleteFixes = del; r.gAudit = async () => { throw new Error("базата"); };
  eq((await bulkDel(r, U.trz, list)).body.reason, "fixes_bulk_failed", "паднал одит");
  eq(JSON.stringify(r.fixes.map((f) => f.id).sort()), before, "пак върнати");
  r.gAudit = ga;
  const a = await bulkDel(r, U.trz, list.concat([list[0]]));
  eq([a.status, a.body.deleted, r.fixes.length, r.fixes.some((f) => list.indexOf(f.id) >= 0)], [200, 5, 15, false], "петте; повторено id — веднъж");
  const d = bulkEv(r)[0].details as { op: string; count: number; cells: { id: string; staff_id: string; day: number; code: null; prev_code: string; was: unknown }[] };
  eq([bulkEv(r).length, d.op, d.count], [1, "delete", 5], "едно събитие");
  eq(d.cells.slice().sort((x, y) => list.indexOf(x.id) - list.indexOf(y.id)), pick.map((f) => ({ id: f.id, staff_id: f.staff_id, day: f.day, code: null, prev_code: f.prev_code, was: { code: "", reason: "обща причина" } })), "точният списък");
});

Deno.test("load_month: поправките за всички, can_fix само за ТРЗ / admin; върнат — остават, без поправка (решение Д)", async () => {
  const { r, ids } = await fixReady();
  await fx(r, U.trz, { staff_id: ids[0], day: 2, code: "Д5/З", reason: "смяна" });
  const lm = (who: User) => call(r, who, { action: "load_month", store: "Кърджали", month: "2026-11" });
  const t = await lm(U.trz), m = await lm(U.mgrK);
  eq([t.status, t.body.fixes.length, t.body.can_fix, t.body.fix_names["trz@temax.bg"]], [200, 1, true, "ТРЗ"], "ТРЗ: поправката, може, името");
  eq([m.body.fixes.length, m.body.can_fix], [1, false], "управителят вижда, не поправя (т.6)");
  eq((await lm(U.regSh)).status, 403, "регионален на друг обект — не вижда изобщо");
  const ro = await call(r, U.trz, { action: "return", store: "Кърджали", month: "2026-11", comment: "оправи 5-и" });
  eq(ro.status, 200, "ТРЗ връща");
  eq(r.fixes.length, 1, "поправките остават (т.9)");
  const t2 = await lm(U.trz);
  eq([t2.body.fixes.length, t2.body.can_fix], [1, false], "върнат: ТРЗ вижда последното подаване с поправката, без поправка");
  eq((await lm(U.mgrK)).body.fixes.length, 0, "управителят в черновата — без поправки (снимката не се показва)");
  eq((await fx(r, U.trz, { staff_id: ids[0], day: 3, code: "", reason: "x" })).body.reason, "fix_status", "в чернова — не");
});

Deno.test("report_people: поправките идват със снимката", async () => {
  const { r, ids } = await fixReady("approved");
  await fx(r, U.trz, { staff_id: ids[0], day: 2, code: "", reason: "почивка" });
  const rp = await call(r, U.trz, { action: "report_people", month: "2026-11" });
  const k = rp.body.stores.filter((s: { store: string }) => s.store === "Кърджали")[0];
  eq(k.fixes, [{ staff_id: ids[0], day: 2, code: "" }], "staff_id, day, code");
});

// ── Режим по обекти (ВТР чл. 18, решение на Тенчо 22.12.2026; сесия grafik-sezoni-portal) ─────────────
// Заповедта (grafik_store_regime) бие подразбирането (grafik_vtr_seasons) само за същия сезон; подаденият
// месец — сезонът от снимката (header.season). Пишат admin и ТРЗ; регионалният / „гледа“ четат; обектът — не.
const ORD = (store: string, month: string, regime: string, basis = "Заповед № 32 / 22.12.2026"): RegimeRow =>
  ({ store_name: store, month, regime, basis, set_by: "trz@temax.bg", set_by_name: "ТРЗ", set_at: "2026-12-22T10:00:00Z" });

Deno.test("режим: resolveSetup — заповедта бие подразбирането; друг сезон и непознат режим — не; снимката бие всичко", async () => {
  const r = new MemRepo();
  const jan = (raw: SetupRaw, pin?: string | null) => resolveSetup(raw, "2027-01-01", "2027-01-31", pin);
  const d = jan(await r.setupRaw("Кърджали"));
  eq([d.season, d.season_label, d.season_source, d.season_basis], ["З2", "Зима 2 (до 19:00)", "default", null], "без заповед — подразбирането (до data стъпката З2)");
  r.regimes.push(ORD("Кърджали", "2027-01-01", "З1"));
  const o = jan(await r.setupRaw("Кърджали"));
  eq([o.season, o.season_label, o.season_source], ["З1", "Зима 1 (до 19:30)", "order"], "заповед З1");
  eq(o.season_basis, { basis: "Заповед № 32 / 22.12.2026", set_by_name: "ТРЗ", set_at: "2026-12-22T10:00:00Z" }, "основание, кой, кога");
  eq(jan(await r.setupRaw("Шумен")).season, "З2", "чужд обект — заповедта не го пипа");
  eq(resolveSetup(await r.setupRaw("Кърджали"), "2027-02-01", "2027-02-28").season_source, "default", "друг месец — подразбирането");
  r.regimes.push(ORD("Кърджали", "2027-07-01", "З1"), ORD("Шумен", "2027-01-01", "З9"));
  eq(resolveSetup(await r.setupRaw("Кърджали"), "2027-07-01", "2027-07-31").season, "Л", "зима в юли — пренебрегната");
  eq(jan(await r.setupRaw("Шумен")).season, "З2", "непознат режим — пренебрегнат");
  const p = jan(await r.setupRaw("Кърджали"), "З2");
  eq([p.season, p.season_label, p.season_source, p.season_basis], ["З2", "Зима 2 (до 19:00)", "snapshot", null], "снимката бие заповедта");
  eq(resolveSetup(await r.setupRaw("Добрич"), "2027-01-01", "2027-01-31").season_source, null, "без дружество / ВТР — без сезон");
});

Deno.test("режим: hours_codes следват сезона по заповед", async () => {
  const r = new MemRepo();
  r.hoursCodes = [{ hours: 10.5, code: "Д5/З", days: null }];
  eq(resolveSetup(await r.setupRaw("Кърджали"), "2027-01-01", "2027-01-31").hours_codes.length, 1, "зимен код — в зимен месец");
  r.seasons[1].months["1"] = "Л";   // хипотетично: подразбиране лято; заповедта (зима) е пренебрегната → кодът вън
  r.regimes.push(ORD("Кърджали", "2027-01-01", "З1"));
  eq(resolveSetup(await r.setupRaw("Кърджали"), "2027-01-01", "2027-01-31").hours_codes.length, 0, "лято → зимният код вън");
});

Deno.test("режим: seasonPin — само подаден / одобрен месец със сезон в снимката", () => {
  const base = { id: "x", store_name: "К", month: "2026-11-01", submitted_at: null, submitted_by: null, submitted_by_name: null } as MonthRow;
  eq(seasonPin({ ...base, status: "draft", snapshot: { header: { season: "З1" } } }), null, "чернова (и върната) — не");
  eq(seasonPin({ ...base, status: "submitted", snapshot: { header: { season: "З1" } } }), "З1", "подаден");
  eq(seasonPin({ ...base, status: "approved", snapshot: { header: { season: "З2" } } }), "З2", "одобрен");
  eq([seasonPin({ ...base, status: "submitted", snapshot: { header: {} } }), seasonPin({ ...base, status: "submitted", snapshot: null }), seasonPin(null)], [null, null, null], "без сезон в снимката");
});

Deno.test("режим: права — пишат admin и ТРЗ; регионалният чете, не пише; обектът — нищо", async () => {
  const r = new MemRepo();
  const save = (u: User) => call(r, u, { action: "regime_save", stores: ["Кърджали"], month: "2027-01", regime: "З1", basis: "Заповед № 32 / 22.12.2026" });
  eq([(await save(U.mgrK)).status, (await save(U.regSh)).status, (await save(U.sklK)).status], [403, 403, 403], "обект / регионален / склад — 403");
  eq(r.regimes.length, 0, "нищо не е записано");
  eq((await call(r, U.mgrK, { action: "regime_list", from: "2027-01" })).status, 403, "обектът не чете картата");
  eq((await call(r, U.regSh, { action: "regime_list", from: "2027-01" })).status, 200, "регионалният чете");
  eq((await call(r, U.regSh, { action: "regime_clear", stores: ["Кърджали"], month: "2027-01" })).status, 403, "регионалният не маха");
  eq((await save(U.trz)).status, 200, "ТРЗ записва");
  eq((await save(U.admin)).status, 200, "admin записва (същият ред — обновен)");
  eq([r.regimes.length, r.regimes[0].set_by_name], [1, "Тенчо Тенев"], "един ред, последният записал");
});

Deno.test("режим: масов запис, проверки, одит, махане", async () => {
  const r = new MemRepo();
  const save = (f: Record<string, unknown>) => call(r, U.trz, { action: "regime_save", month: "2027-01", regime: "З2", basis: "Заповед № 102 / 22.12.2026", ...f });
  const bad = async (f: Record<string, unknown>, reason: string, what: string) => { const x = await save(f); eq([x.status, x.body.reason], [400, reason], what); };
  await bad({ stores: ["Кърджали"], basis: "   " }, "basis", "празно основание");
  await bad({ stores: ["Кърджали"], basis: "x".repeat(201) }, "basis", "основание над 200");
  await bad({ stores: [] }, "bad_request", "без обекти");
  await bad({ stores: ["Кърджали", "Непознат"] }, "bad_store", "непознат обект");
  await bad({ stores: ["Кърджали"], regime: "Л" }, "regime_season", "лято през януари");
  await bad({ stores: ["Кърджали"], month: "2027-07", regime: "З1" }, "regime_season", "зима през юли");
  await bad({ stores: ["Кърджали", "Добрич"] }, "bad_store", "обект без дружество (не е в картата) — целият запис отказан");
  eq(r.regimes.length, 0, "нито един отказ не записа нищо");
  const ok1 = await save({ stores: ["Кърджали", "Шумен", "Раднево", "Шумен"], basis: "  Заповед № 102 / 22.12.2026 " });
  eq([ok1.status, ok1.body.saved, ok1.body.filed], [200, 3, []], "три обекта (дубликатът — веднъж)");
  eq(r.regimes.map((x) => [x.store_name, x.month, x.regime, x.basis, x.set_by]).sort(),
    [["Кърджали", "2027-01-01", "З2", "Заповед № 102 / 22.12.2026", "trz@temax.bg"], ["Раднево", "2027-01-01", "З2", "Заповед № 102 / 22.12.2026", "trz@temax.bg"], ["Шумен", "2027-01-01", "З2", "Заповед № 102 / 22.12.2026", "trz@temax.bg"]], "редовете");
  const au = r.gaudits.filter((e) => e.event === "grafik_regime_set");
  eq([au.length, au[0].month, (au[0].details as Record<string, unknown>).prev], [1, "2027-01", { "Кърджали": null, "Шумен": null, "Раднево": null }], "одит: месец, предишно");
  const lm = await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2027-01" });
  eq([lm.body.setup.season, lm.body.setup.season_source, lm.body.setup.season_basis.basis], ["З2", "order", "Заповед № 102 / 22.12.2026"], "load_month — по заповед");
  const cl = await call(r, U.admin, { action: "regime_clear", stores: ["Шумен", "Раднево"], month: "2027-01" });
  eq([cl.status, cl.body.deleted, r.regimes.map((x) => x.store_name)], [200, 2, ["Кърджали"]], "махнати 2");
  const ca = r.gaudits.filter((e) => e.event === "grafik_regime_clear")[0];
  eq(((ca.details as Record<string, unknown>).removed as unknown[]).length, 2, "одит на махането — старите стойности");
  eq((await call(r, U.admin, { action: "load_month", store: "Шумен", month: "2027-01" })).body.setup.season_source, "default", "Шумен — пак по подразбиране");
});

Deno.test("режим: regime_list — обекти × месеци, по подразбиране / по заповед, позволените, подадените", async () => {
  const r = new MemRepo();
  r.regimes.push(ORD("Раднево", "2027-01-01", "З2", "Заповед № 102 / 22.12.2026"));
  eq((await call(r, U.trz, { action: "regime_list", from: "2027-01", count: 13 })).status, 400, "над 12 месеца");
  const x = await call(r, U.trz, { action: "regime_list", from: "2026-11", count: 9 });
  eq(x.body.months, ["2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06", "2027-07"], "месеците през новата година");
  eq(x.body.stores.map((s: { store: string }) => s.store), ["Кърджали", "Раднево", "Шумен"], "само обектите с дружество, по азбучен ред");
  const rad = x.body.stores[1];
  eq([rad.company_id, rad.cells["2027-01"].season, rad.cells["2027-01"].source, rad.cells["2027-01"].basis.basis], [CY, "З2", "order", "Заповед № 102 / 22.12.2026"], "Раднево януари — по заповед");
  eq([rad.cells["2027-03"].season, rad.cells["2027-03"].source, rad.cells["2027-03"].allowed], ["З1", "default", ["З1", "З2"]], "март — по подразбиране, зимните режими");
  eq([rad.cells["2027-06"].season, rad.cells["2027-06"].allowed], ["Л", ["Л"]], "юни — само лято");
  eq(rad.cells["2027-01"].labels, [{ code: "З1", label: "Зима 1 (до 19:30)" }, { code: "З2", label: "Зима 2 (до 19:00)" }], "имената");
  eq(x.body.can_edit, true, "ТРЗ пише");
  eq((await call(r, U.regSh, { action: "regime_list", from: "2027-01" })).body.can_edit, false, "регионалният — само чете");
});

Deno.test("режим: подаденият месец пази сезона от снимката — load_month, report_people; върнатият взема заповедта", async () => {
  const r = new MemRepo();
  await submittedK(r);
  eq((r.months[0].snapshot as { header: { season: string } }).header.season, "З1", "(предпоставка) подаден със З1");
  const w = await call(r, U.trz, { action: "regime_save", stores: ["Кърджали"], month: "2026-11", regime: "З2", basis: "Заповед № 31 / 30.10.2026" });
  eq([w.status, w.body.filed], [200, ["Кърджали"]], "записано; отговорът казва, че месецът е подаден");
  const lm = await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" });
  eq([lm.body.setup.season, lm.body.setup.season_source], ["З1", "snapshot"], "load_month — от снимката");
  const rp = await call(r, U.trz, { action: "report_people", month: "2026-11" });
  const k = (rp.body.stores as { store: string; setup: { season: string } }[]).filter((s) => s.store === "Кърджали")[0];
  eq(k.setup.season, "З1", "report_people — от снимката");
  const sh = await call(r, U.admin, { action: "load_month", store: "Шумен", month: "2026-11" });
  eq(sh.body.setup.season_source, "default", "друг обект в същия месец — без промяна");
  // Върнат в чернова → новото подаване взема заповедта.
  eq((await call(r, U.admin, { action: "return", store: "Кърджали", month: "2026-11", comment: "поправка" })).status, 200, "върнат");
  const back = await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" });
  eq([back.body.setup.season, back.body.setup.season_source], ["З2", "order"], "черновата — по заповед");
});

Deno.test("режим: подаване със сменен режим → 409 season_changed; същият / без поле (стар браузър) → подава; картата казва със какъв е подаден", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["", "П"]) }, { staff_id: ids[1], letters: L30(["", "П"]) }] });
  // Браузърът е смятал със З1 (load_month); междувременно ТРЗ записват З2.
  eq((await call(r, U.trz, { action: "regime_save", stores: ["Кърджали"], month: "2026-11", regime: "З2", basis: "Заповед № 31" })).status, 200, "заповедта");
  const x = await sub(r, { ...snap(ids), season: "З1" });
  eq([x.status, x.body.reason], [409, "season_changed"], "сменен режим — отказ");
  assert(String(x.body.message).indexOf("Зима 2 (до 19:00)") >= 0 && String(x.body.message).indexOf("презареди") >= 0, "текстът: сегашният режим и какво да прави — " + x.body.message);
  eq(r.months[0].status, "draft", "остава чернова");
  const y = await sub(r, { ...snap(ids), season: "З2" });
  eq(y.status, 200, "същият режим — подава");
  eq((r.months[0].snapshot as { header: { season: string } }).header.season, "З2", "заглавката — З2");
  // Картата: подаден със З2; ТРЗ връщат заповедта на подразбиране → клетката З1, filed_season З2.
  await call(r, U.trz, { action: "regime_clear", stores: ["Кърджали"], month: "2026-11" });
  const l = await call(r, U.trz, { action: "regime_list", from: "2026-11", count: 1 });
  const c = (l.body.stores as { store: string; cells: Record<string, { season: string; filed: boolean; filed_season: string | null }> }[]).filter((s) => s.store === "Кърджали")[0].cells["2026-11"];
  eq([c.season, c.filed, c.filed_season], ["З1", true, "З2"], "клетката: текущото З1, подаден със З2");
  const sh = (l.body.stores as { store: string; cells: Record<string, { filed: boolean; filed_season: string | null }> }[]).filter((s) => s.store === "Шумен")[0].cells["2026-11"];
  eq([sh.filed, sh.filed_season], [false, null], "неподаден");
});

Deno.test("режим: подаване без поле season (браузър отпреди) — както досега", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: ids[0], letters: L30(["", "П"]) }, { staff_id: ids[1], letters: L30(["", "П"]) }] });
  r.regimes.push(ORD("Кърджали", "2026-11-01", "З2"));
  eq((await sub(r, snap(ids))).status, 200, "без season — подава");
});

// ── Реално изработени часове (решение на Тенчо 22.12.2026, сесия grafik-realni-chasove) ──────────────
// „Реално“ = число по HOURS_RE в „✎ Промени“ и „✅ Днес“ (друга смяна / дошъл без смяна). submittedK: ids[0] П на 2 и 3.
Deno.test("реални часове: чистите — isRealHours, plannedHours, sameHoursAsPlanned, markError, dailyReason", () => {
  eq(["0,5", "10", "10,5", "24", "25", "0", "7,3", "абв", "10.5", "08", ""].map(isRealHours),
    [true, true, true, true, false, false, false, false, false, false, false], "шаблонът HOURS_RE");
  const su = { season: "Л", letter_map: [{ letter: "П", day_kind: "Л", hours_per_day: null, internal_hours: 9 }, { letter: "ЛД", day_kind: "Л", hours_per_day: 4, internal_hours: 6 }] };
  eq([plannedHours(su, "П", 8, false), plannedHours(su, "П", 4, false), plannedHours(su, "ЛД", 8, false), plannedHours(su, "ЛД", 4, false),
    plannedHours(su, "ЗД", 8, true), plannedHours(su, "10,5", 8, false), plannedHours(su, "О", 8, false), plannedHours(su, "", 8, false), plannedHours(su, "К", 8, false)],
    [9, 4, 11, 6, 9, 10.5, null, null, 11], "часовете на буквата: Смени и букви → константите → не е работен ден");
  eq([sameHoursAsPlanned("10", "10", null), sameHoursAsPlanned("9", "П", 9), sameHoursAsPlanned("10", "П", 9), sameHoursAsPlanned("8", "", null), sameHoursAsPlanned("П", "П", 8)],
    [true, true, false, false, false], "като плана: същото число или часовете на буквата");
  eq(markError({ state: "other_shift", actual: "10" }, "П", {}, 8), null, "друга смяна — 10 ч. вместо П");
  eq(markError({ state: "extra", actual: "6,5" }, "", {}, null), null, "дошъл без смяна — 6,5 ч.");
  eq(markError({ state: "other_shift", actual: "8" }, "П", {}, 8), "8 ч. е колкото смяната по график (П) — „Дошъл“", "равно на смяната — „Дошъл“");
  eq(markError({ state: "other_shift", actual: "10" }, "10", {}, 10) !== null, true, "същото число");
  for (const v of ["25", "0", "7,3", "абв", "10.5"]) eq(markError({ state: "other_shift", actual: v }, "П", {}, 8) !== null, true, "отказ: " + v);
  eq(dailyReason("10,5", " късно  затваряне "), "Дневна присъствена — реално 10,5 ч.: късно затваряне", "основанието");
  eq(dailyReason("10", null), "Дневна присъствена — реално 10 ч.", "без бележка");
});

Deno.test("реални часове: changes_save — число се записва; отказ 25 / 0 / 7,3 / абв; без отклонение", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const ok = await chg(r, U.mgrK, { staff_id: ids[0], day: 3, actual: "10,5", reason: "инвентаризация" });
  eq([ok.status, ok.body.row && ok.body.row.actual, ok.body.row && ok.body.row.planned_letter], [200, "10,5", "П"], "П → 10,5 ч.");
  const ex = await chg(r, U.mgrK, { staff_id: ids[1], day: 3, actual: "4", reason: "помогна" });
  eq([ex.status, ex.body.row && ex.body.row.planned_letter], [200, ""], "почивка по график → 4 ч.");
  for (const v of ["25", "0", "7,3", "абв", "10.5", "24,5"]) eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 2, actual: v, reason: "x" })).body.reason, "bad_request", "отказ: " + v);
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 2, actual: "8", reason: "x" })).body.reason, "no_change", "8 ч. = П (8 ч. договор) — без отклонение");
  const e = await chg(r, U.mgrK, { id: ok.body.row.id, staff_id: ids[0], day: 3, actual: "11", reason: "инвентаризация" });
  eq([e.status, e.body.row && e.body.row.actual], [200, "11"], "редакция на числото");
});

Deno.test("реални часове: daily_save — друга смяна и дошъл без смяна с число → „Промени“", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const s = await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "other_shift", actual: "10", note: "до 21" }, { staff_id: ids[1], state: "extra", actual: "4,5" }]);
  eq(s.status, 200, JSON.stringify(s.body));
  const c = r.changes.slice().sort((a) => (a.staff_id === ids[0] ? -1 : 1));
  eq(c.map((x) => [x.planned_letter, x.actual, x.reason, x.source]),
    [["П", "10", "Дневна присъствена — реално 10 ч.: до 21", "daily"], ["", "4,5", "Дневна присъствена — реално 4,5 ч.", "daily"]], "две промени с числа");
  eq(r.dailies[0].marks.map((m) => [m.state, m.actual]), [["other_shift", "10"], ["extra", "4,5"]], "отметките");
  const b = await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "other_shift", actual: "8" }, { staff_id: ids[1], state: "off" }]);
  eq(b.body.reason, "bad_marks", "8 ч. = П — „Дошъл“, не друга смяна");
  for (const v of ["25", "0", "7,3", "абв"]) eq((await dsave(r, U.mgrK, "2026-11-03", [{ staff_id: ids[0], state: "other_shift", actual: v }, { staff_id: ids[1], state: "off" }])).body.reason, "bad_marks", "отказ: " + v);
});

Deno.test("реални часове: 2 договора — числото само на първия; вторият остава по плана (без „В“ в официалния)", async () => {
  eq(pairMirrorOf("10,5", true), null, "огледалото на числото — нищо");
  eq(pairMirrorOf("ЛД", true), "В", "буквата — както досега (В)");
  eq(pairMark({ state: "other_shift", actual: "10" }, "В"), { state: "present" }, "друга смяна 10 ч., вторият по график на смяна → „Дошъл“");
  eq(pairMark({ state: "extra", actual: "4,5", note: "n" }, ""), { state: "off", note: "n" }, "дошъл без смяна 4,5 ч., вторият — почивка → „не е на смяна“ (не „В“)");
  eq(pairMark({ state: "extra", actual: "П" }, ""), { state: "extra", actual: "В" }, "буквата — както досега");
  const r = new MemRepo();
  const ids = await submittedK(r);
  r.staff.forEach((s) => { if (s.id === ids[0]) Object.assign(s, { pair_id: "pp", pair_part: 1 }); if (s.id === ids[1]) Object.assign(s, { pair_id: "pp", pair_part: 2 }); });
  eq((await chg(r, U.mgrK, { staff_id: ids[1], day: 3, actual: "4", reason: "x" })).body.reason, "pair_hours", "число на втория договор — отказ");
  const a = await chg(r, U.mgrK, { staff_id: ids[0], day: 3, actual: "10", reason: "инвентаризация" });
  eq([a.status, r.changes.length, r.changes[0].staff_id], [200, 1, ids[0]], "число на първия — само неговият ред, без огледало на втория");
});

Deno.test("реални часове: бъдещ ден в „Промени“ — отказ future_hours; днес и минал — да; буква за бъдещ ден — както досега", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  const now = dayClock("2026-11", 3);          // днес = 03.11 по София
  const fut = await call(r, U.mgrK, { action: "changes_save", store: "Кърджали", month: "2026-11", staff_id: ids[0], day: 4, actual: "10", reason: "x" }, { now });
  eq([fut.status, fut.body.reason, fut.body.message], [409, "future_hours", "Реално изработени часове се пишат само за днес и минали дни — 04.11 още не е минал."], "утре — отказ с ясен текст");
  eq((await call(r, U.mgrK, { action: "changes_save", store: "Кърджали", month: "2026-11", staff_id: ids[0], day: 3, actual: "10", reason: "днес" }, { now })).status, 200, "днес — да");
  eq((await call(r, U.mgrK, { action: "changes_save", store: "Кърджали", month: "2026-11", staff_id: ids[0], day: 2, actual: "9", reason: "вчера" }, { now })).status, 200, "вчера — да");
  eq((await call(r, U.mgrK, { action: "changes_save", store: "Кърджали", month: "2026-11", staff_id: ids[1], day: 20, actual: "Б", reason: "планиран" }, { now })).status, 200, "буква (отсъствие) за бъдещ ден — както досега");
});

// ── Едновременна работа (23.12.2026, grafik-obnovyavane-kolegi) ─────────────
const saveV = (r: MemRepo, who: User, rows: Record<string, unknown>[], store = "Кърджали") => call(r, who, { action: "save_rows", store, month: "2026-11", rows });
// Ред, записан от колега в 10:20 българско време.
async function colleague(r: MemRepo, id: string, letters: string[]) {
  await saveV(r, U.admin, [{ staff_id: id, letters }]);
  const row = r.rows.filter((x) => x.staff_id === id)[0]; row.updated_at = "2026-11-05T08:20:00.123+00:00"; return row;
}

Deno.test("row_changed: остаряла версия → 409 с име и час, нищо не се записва; текуща → минава; без версия → минава", async () => {
  const r = new MemRepo();
  const [a, b] = await filled(r);
  const lm = await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" });
  const ver = (id: string) => lm.body.rows.filter((x: RowRec) => x.staff_id === id)[0].updated_at;
  await colleague(r, a, L30(["ЛД", "ЛД"]));
  const x = await saveV(r, U.mgrK, [{ staff_id: a, letters: L30(["М"]), version: ver(a) }, { staff_id: b, letters: L30(["М"]), version: ver(b) }]);
  eq([x.status, x.body.reason], [409, "row_changed"], "отказ");
  const adm = U.admin.display_name;
  eq(x.body.message, "Редът на " + r.staff.filter((s) => s.id === a)[0].full_name + " е сменен от " + adm + " в 10:20 — обнови.", "кой и кога");
  eq(x.body.conflicts.map((c: Record<string, unknown>) => [c.staff_id, c.by_name, c.at]), [[a, adm, "2026-11-05T08:20:00.123+00:00"]], "само смененият ред");
  eq(r.rows.map((y) => y.letters[0]), ["ЛД", "П"], "нито смененият, нито другият ред са записани");
  // Текущата версия — и в другия запис на същия момент („Z“ срещу „+00:00“).
  eq((await saveV(r, U.mgrK, [{ staff_id: a, letters: L30(["М"]), version: "2026-11-05T08:20:00.123Z" }])).status, 200, "текуща");
  eq(r.rows[0].letters[0], "М", "записано");
  await colleague(r, a, L30(["ЛД"]));
  eq([(await saveV(r, U.mgrK, [{ staff_id: a, letters: L30(["В"]) }])).status, r.rows[0].letters[0]], [200, "В"], "без версия (стар портал) — както досега");
});

Deno.test("row_changed: null („няма ред при мен“), същото съдържание, версията от отговора на записа", async () => {
  const r = new MemRepo();
  const [a] = kStaff(r);
  const s1 = await saveV(r, U.mgrK, [{ staff_id: a, letters: L30(["П"]), version: null }]);
  eq(s1.status, 200, "нов ред");
  eq((await saveV(r, U.mgrK, [{ staff_id: a, letters: L30(["В"]), version: s1.body.updated_at }])).status, 200, "версията от отговора важи за следващия запис");
  await colleague(r, a, L30(["ЛД"]));
  eq((await saveV(r, U.mgrK, [{ staff_id: a, letters: [], version: null }])).body.reason, "row_changed", "колега е създал реда междувременно — празният не го изтрива");
  eq((await saveV(r, U.mgrK, [{ staff_id: a, letters: ["ЛД"], version: null }])).status, 200, "същото съдържание не е конфликт");
  await colleague(r, a, L30(["ЛД"]));
  eq((await saveV(r, U.mgrK, [{ staff_id: a, letters: ["ЛД"], locked: { "1": "Д1/З" }, version: null }])).body.reason, "row_changed", "същите букви, друг заключен код — конфликт");
});

const stamp = async (r: MemRepo, who: User, store: string | null = "Кърджали") => await call(r, who, { action: "month_stamp", ...(store ? { store } : {}), month: "2026-11" });
Deno.test("month_stamp: сменя се при запис и при смяна на статус; load_month носи същото състояние", async () => {
  const r = new MemRepo();
  const s0 = (await stamp(r, U.mgrK)).body;
  eq([s0.state, s0.rows, r.months.length], ["draft||||", [], 0], "няма месец — празно, без създаване");
  const ids = await filled(r);
  const row = await colleague(r, ids[0], L30(["ЛД"]));
  const s1 = (await stamp(r, U.mgrK)).body;
  eq(s1.state, "draft||||", "първият запис не е смяна на статуса");
  eq(s1.rows.filter((x: { staff_id: string }) => x.staff_id === ids[0]), [{ staff_id: ids[0], updated_at: row.updated_at, by_name: U.admin.display_name }], "ред: кога и кой");
  await saveV(r, U.mgrK, [{ staff_id: ids[0], letters: L30(["М"]) }]);
  assert(JSON.stringify((await stamp(r, U.mgrK)).body.rows) !== JSON.stringify(s1.rows), "запис → друг печат");
  await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) });
  const s2 = (await stamp(r, U.mgrK)).body;
  eq([s2.status, s2.state_by, s2.state !== s1.state], ["submitted", "Управител Кърджали", true], "подаден");
  eq((await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body.state, s2.state, "load_month — същото състояние");
  await call(r, U.admin, { action: "return", store: "Кърджали", month: "2026-11", comment: "поправи" });
  const s3 = (await stamp(r, U.mgrK)).body;
  eq([s3.status, s3.state_by, s3.state !== s2.state && s3.state !== s1.state], ["draft", U.admin.display_name, true], "върнат");
});

Deno.test("month_stamp: права, ТРЗ, обектите и ПИН ключът", async () => {
  const r = new MemRepo();
  const ids = await filled(r);
  eq((await stamp(r, U.regSh)).status, 403, "чужд обект");
  eq((await call(r, U.mgrK, { action: "month_stamp", store: "Кърджали", month: "2026-11" }, { pin: false })).body.reason, "pin_required", "без ПИН — не");
  const t = (await stamp(r, U.trz)).body;
  eq([t.state, t.rows, t.state_by], ["draft||||", [], null], "ТРЗ: черновата — без редове и имена");
  const g = r.gaudits.length, x = (await stamp(r, U.mgrK)).body;
  eq([x.pin_token, r.gaudits.length], [undefined, g], "не подновява ПИН ключа и не пише в одита");
  const au = (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11", auto: true })).body;
  eq([au.ok, au.pin_token, r.gaudits.length], [true, undefined, g + 1], "тихото обновяване: без нов ключ, но в одита");
  assert(!!(await call(r, U.mgrK, { action: "pin_touch" })).body.pin_token, "другите действия — подновяват");
  const ov = async (who: User) => (await call(r, who, { action: "overview", month: "2026-11" })).body.stores.filter((s: { store: string }) => s.store === "Кърджали")[0].state;
  const st = async (who: User) => (await stamp(r, who, null)).body.stores.filter((s: { store: string }) => s.store === "Кърджали")[0];
  eq([(await st(U.admin)).state, (await st(U.trz)).state], [await ov(U.admin), await ov(U.trz)], "обзорът и печатът — едно състояние");
  await call(r, U.mgrK, { action: "submit", store: "Кърджали", month: "2026-11", snapshot: snap(ids) });
  const s = await st(U.admin);
  eq([s.status, s.by_name, s.state === await ov(U.admin), s.state !== "draft||||"], ["submitted", "Управител Кърджали", true, true], "подаден — сменено");
  eq((await stamp(r, U.regSh, null)).body.stores.filter((q: { store: string }) => q.store === "Кърджали"), [], "регионален — само своите обекти");
});

// ── 23.12.2026 (Тенчо): О, НО / Н, С, Д, А не се въвеждат в събота, неделя и официален празник; Б и Майч — може ──
Deno.test("почивен ден: save_rows — ново О / НО отказ с деня; празник (24.12) също; Б, О4 и делник — да; завареното минава", async () => {
  const r = new MemRepo();
  const ids = kStaff(r);
  const save = (L: string[], month = "2026-11") => call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month, rows: [{ staff_id: ids[0], letters: L }] });
  const at = (o: Record<number, string>, n = 30) => { const a = new Array(n).fill(""); Object.keys(o).forEach((d) => { a[+d - 1] = o[+d]; }); return a as string[]; };
  for (const v of ["О", "НО"]) {
    const x = await save(at({ 6: "П", 7: v }));
    eq([x.status, x.body.reason, x.body.message, x.body.errors], [400, "rest_absence", REST_ABS_TXT, [{ staff_id: ids[0], cells: ["7: " + v] }]], v + " в събота 7.11");
  }
  eq(r.rows.length, 0, "нищо не е записано");
  eq((await save(at({ 24: "О" }, 31), "2026-12")).body.reason, "rest_absence", "24.12 — празник");
  eq((await save(at({ 28: "О" }, 31), "2026-12")).body.reason, "rest_absence", "28.12 — ползваният ден за 26.12 (събота)");
  eq((await save(at({ 6: "О", 7: "Б", 8: "О4" }))).status, 200, "О в петък, Б в събота, О4 в неделя — да");
  r.rows.filter((q) => q.staff_id === ids[0])[0].letters[14] = "О";   // заварено: неделя 15.11
  eq((await save(at({ 9: "П", 15: "О" }))).status, 200, "завареното О на 15.11 минава");
  eq((await save(at({ 9: "П", 14: "О", 15: "О" }))).body.errors, [{ staff_id: ids[0], cells: ["14: О"] }], "отказ само за новото");
});
Deno.test("почивен ден: changes_save — О, Н, С, Д, А в неделя 8.11 отказ; Б и Майч — да; завареното — само основанието", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r);
  for (const a of ["О", "Н", "С", "Д", "А"]) eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 8, actual: a, reason: "молба" })).body.reason, "rest_absence", a);
  eq(r.changes.length, 0, "нищо не е записано");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 8, actual: "Б", reason: "БЛ" })).status, 200, "Б — да");
  eq((await chg(r, U.mgrK, { staff_id: ids[1], day: 8, actual: "Майч", reason: "док" })).status, 200, "Майч — да");
  const c = r.changes[0]; c.actual = "О";
  eq((await chg(r, U.mgrK, { id: c.id, staff_id: ids[0], day: 8, actual: "О", reason: "молба № 5" })).status, 200, "заварено О: основанието");
  eq((await chg(r, U.mgrK, { id: c.id, staff_id: ids[0], day: 7, actual: "О", reason: "молба № 5" })).body.reason, "rest_absence", "преместено на друга събота — отказ");
});
Deno.test("почивен ден: период О пет–вт → само пет, пон, вт (съботата и неделята са работни по график); Б — всичките", async () => {
  const r = new MemRepo();
  const ids = await periodSub(r);
  r.rows.forEach((q) => { q.letters[6] = "П"; q.letters[7] = "П"; });
  const x = await per(r, U.mgrK, { staff_id: ids[0], actual: "О", from: "2026-11-06", to: "2026-11-10", reason: "молба" });
  eq([x.status, days(r, ids[0])], [200, [6, 9, 10]], "О: " + JSON.stringify(x.body));
  eq((x.body.skipped as { date: string; rest?: boolean }[]).filter((s) => s.rest).map((s) => s.date), ["2026-11-07", "2026-11-08"], "прескочените — с датите");
  eq((await per(r, U.mgrK, { staff_id: ids[0], actual: "О", from: "2026-11-14", to: "2026-11-15", reason: "молба" })).body.message, REST_ABS_TXT, "само почивни дни → текстът");
  const y = await per(r, U.mgrK, { staff_id: ids[1], actual: "Б", from: "2026-11-06", to: "2026-11-10", reason: "БЛ" });
  eq([y.status, days(r, ids[1])], [200, [6, 7, 8, 9, 10]], "Б — и събота, и неделя");
  // Заварен ред в самия период остава при ново записване.
  const c = r.changes.filter((q) => q.staff_id === ids[0] && q.day === 6)[0];
  r.changes.push({ ...c, id: nid(), day: 7 });
  await per(r, U.mgrK, { period_id: x.body.period_id, staff_id: ids[0], actual: "О", from: "2026-11-06", to: "2026-11-11", reason: "молба" });
  eq(days(r, ids[0]), [6, 7, 9, 10, 11], "завареният 7.11 остава");
});
Deno.test("почивен ден: daily_save и daily_resolve — О / С в неделя отказ; Б — да; вече записаното минава", async () => {
  const r = new MemRepo();
  const ids = await submittedK(r), D8 = dayClock("2026-11", 8);
  r.rows.filter((q) => q.staff_id === ids[0])[0].letters[7] = "П";
  const go = (m: Record<string, unknown>) => dsave(r, U.mgrK, "2026-11-08", [{ staff_id: ids[0], ...m }, { staff_id: ids[1], state: "off" }], {}, D8);
  for (const a of ["О", "С"]) { const x = await go({ state: "absent", actual: a }); eq([x.status, x.body.reason, String(x.body.message).indexOf(REST_ABS_TXT) > 0], [400, "bad_marks", true], a); }
  eq([r.dailies.length, r.changes.length], [0, 0], "нищо не е записано");
  eq((await go({ state: "unknown" })).status, 200, "неуточнено — да");
  const res = (actual: string) => call(r, U.mgrK, { action: "daily_resolve", store: "Кърджали", month: "2026-11", date: "2026-11-08", staff_id: ids[0], actual }, { now: D8 });
  eq((await res("Н")).body.reason, "rest_absence", "Уточни: Н — отказ");
  eq((await res("Б")).status, 200, "Уточни: Б — да");
  r.dailies[0].marks.filter((m) => m.staff_id === ids[0])[0].actual = "О"; r.changes[0].actual = "О";
  eq((await go({ state: "absent", actual: "О" })).status, 200, "вече записаното О минава");
});
Deno.test("почивен ден: смяна в официалния → О, Н, С, Д, А минават (Промени, период, Днес, Уточни); без смяна → отказ", async () => {
  const code = (r: MemRepo, i: number, d: number, c: string) => { (r.months[0].snapshot as { rows: { codes: string[] }[] }).rows[i].codes[d - 1] = c; };
  const r = new MemRepo(), ids = await submittedK(r);
  code(r, 0, 8, "Д1/З"); code(r, 0, 22, "О");
  for (const a of ["О", "Н", "С", "Д", "А"]) {
    const x = await chg(r, U.mgrK, { staff_id: ids[0], day: 8, actual: a, reason: "док" });
    eq(x.status, 200, a + " в неделя със смяна: " + JSON.stringify(x.body)); r.changes.length = 0;
  }
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 15, actual: "С", reason: "док" })).body.reason, "rest_absence", "неделя без смяна");
  eq((await chg(r, U.mgrK, { staff_id: ids[1], day: 8, actual: "С", reason: "док" })).body.reason, "rest_absence", "смяната на друг не важи");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 22, actual: "С", reason: "док" })).body.reason, "rest_absence", "официално О не е смяна");
  const mid = r.months[0].id, fx = (day: number, c: string) => r.insertFix({ month_id: mid, staff_id: ids[0], day, code: c, reason: "п", created_by: "x", updated_by: "x" });
  await fx(8, ""); await fx(15, "Д1/З");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 8, actual: "С", reason: "док" })).body.reason, "rest_absence", "ТРЗ е махнала смяната");
  eq((await chg(r, U.mgrK, { staff_id: ids[0], day: 15, actual: "С", reason: "док" })).status, 200, "ТРЗ е сложила смяна");
  r.fixes.length = 0; r.changes.length = 0;
  Object.assign(r.staff.filter((s) => s.id === ids[0])[0], { pair_id: "pp-1", pair_part: 1 }); Object.assign(r.staff.filter((s) => s.id === ids[1])[0], { pair_id: "pp-1", pair_part: 2 });
  eq((await chg(r, U.mgrK, { staff_id: ids[1], day: 8, actual: "С", reason: "док" })).status, 200, "два договора: смяна на другия — важи");

  const p = new MemRepo(), pi = await periodSub(p);
  p.rows.forEach((q) => { q.letters[6] = "П"; q.letters[7] = "П"; }); code(p, 0, 8, "Д1/З");
  const x = await per(p, U.mgrK, { staff_id: pi[0], actual: "О", from: "2026-11-06", to: "2026-11-10", reason: "молба" });
  eq([x.status, days(p, pi[0]), (x.body.skipped as { date: string; rest?: boolean }[]).filter((s) => s.rest).map((s) => s.date)], [200, [6, 8, 9, 10], ["2026-11-07"]], "период: 8.11 влиза, 7.11 — не");

  const d = new MemRepo(), di = await submittedK(d), D8 = dayClock("2026-11", 8);
  d.rows.forEach((q) => { q.letters[7] = "П"; }); code(d, 0, 8, "Д1/З");
  const go = (a: Record<string, unknown>, b: Record<string, unknown>) => dsave(d, U.mgrK, "2026-11-08", [{ staff_id: di[0], ...a }, { staff_id: di[1], ...b }], {}, D8);
  const dg = async () => ((await call(d, U.mgrK, { action: "daily_get", store: "Кърджали", month: "2026-11", date: "2026-11-08" }, { now: D8 })).body.people as { staff_id: string; rest_ok: boolean }[]).reduce((a, q) => { a[q.staff_id] = q.rest_ok; return a; }, {} as Record<string, boolean>);
  let g = await dg(); eq([g[di[0]], g[di[1]]], [true, false], "daily_get: rest_ok — по смяната в официалния");
  await d.insertFix({ month_id: d.months[0].id, staff_id: di[0], day: 8, code: "", reason: "п", created_by: "x", updated_by: "x" });
  g = await dg(); eq(g[di[0]], false, "…и по поправката на ТРЗ"); d.fixes.length = 0;
  const bad = await go({ state: "absent", actual: "С" }, { state: "absent", actual: "С" });
  eq([bad.body.reason, (bad.body.errors as { staff_id: string }[]).map((e) => e.staff_id)], ["bad_marks", [di[1]]], "Днес: отказ само за този без смяна");
  eq((await go({ state: "absent", actual: "С" }, { state: "present" })).status, 200, "Днес: С със смяна");
  eq((await go({ state: "unknown" }, { state: "unknown" })).status, 200, "неуточнено");
  const res = (id: string) => call(d, U.mgrK, { action: "daily_resolve", store: "Кърджали", month: "2026-11", date: "2026-11-08", staff_id: id, actual: "С" }, { now: D8 });
  eq([(await res(di[0])).status, (await res(di[1])).body.reason], [200, "rest_absence"], "Уточни: по смяната");
  const un = restNoOf([{ staff_id: "a", codes: ["", "", "", "", "", "", "", "О"] }], [], [{ code: "О", kind: "absence" }], "2026-11-01");
  eq(un(["a"], 8, "С"), true, "отсъствие с код във ВТР не е смяна");
});
Deno.test("почивен ден: колега е изтрил завареното О → първо row_changed (обнови), не отказ за почивния ден", async () => {
  const r = new MemRepo();
  const ids = kStaff(r), L = (o: Record<number, string>) => { const a = new Array(30).fill(""); Object.keys(o).forEach((d) => { a[+d - 1] = o[+d]; }); return a as string[]; };
  await saveV(r, U.mgrK, [{ staff_id: ids[0], letters: L({ 9: "П" }) }]);
  const x = await saveV(r, U.mgrK, [{ staff_id: ids[0], letters: L({ 9: "П", 10: "П", 15: "О" }), version: "2026-11-01T08:00:00.000Z" }]);
  eq([x.status, x.body.reason], [409, "row_changed"], JSON.stringify(x.body));
});

// ── Корекция в работния на подаден / одобрен месец, без връщане (23.12.2026, сесия grafik-korekcia-bez-vrashtane) ──
class WfRepo extends FixRepo {
  override async setupRaw(store: string): Promise<SetupRaw> {
    const s = await super.setupRaw(store);
    const c = (code: string, hours: number) => ({ vtr_id: VTR, code, hours, kind: "work", seasons: null, legend: null, sort_order: 90, valid_from: null, valid_to: null });
    s.codes = s.codes.concat([c("Д3/З", 8), c("Д4/З", 10)] as SetupRaw["codes"]);
    const l = (letter: string, day_kind: string, code: string) => ({ vtr_id: VTR, letter, day_kind, code, hours_per_day: null, valid_from: null, valid_to: null });
    s.letterMap = s.letterMap.concat([l("ЗД", "З1", "Д5/З"), l("М", "З1", "Д1/З"), l("В", "З1", "Д3/З"), l("О", "З1", "О"), l("Б", "З1", "Б")] as SetupRaw["letterMap"]);
    return s;
  }
}
type Snap = { hours_fill?: boolean; rows: Record<string, unknown>[] };
type EngineT = { computeMonth: (s: unknown, ym: string, rows: unknown[], prev: null, o: unknown) => { rows: { staff: Staff; codes: string[] }[] } };
const NOV = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, i + 1)).getUTCDay());
const wdays = (L: string, n = 99) => { let k = 0; return NOV.map((w) => (w === 0 || w === 6 || k >= n ? "" : (k++, L))); };
// a — „П“ във всеки делник (21 × 8 = 168); b — „ЛД“ в първите 16 (16 × 10,5 = 168); останалите — „П“. Снимката — от двигателя, както grSnapshot.
async function wfReady(status: MonthRow["status"] = "approved") {
  const r = new WfRepo(), ids = kStaff(r);
  const rows = ids.map((id, i) => ({ staff_id: id, letters: i === 1 ? wdays("ЛД", 16) : wdays("П") }));
  eq((await saveV(r, U.mgrK, rows)).status, 200, "черновата");
  const m = r.months[0], setup = resolveSetup(await r.setupRaw("Кърджали"), "2026-11-01", "2026-11-30");
  const calc = (GrafikEngine as unknown as EngineT).computeMonth(setup, "2026-11", r.staff.filter((s) => s.store_name === "Кърджали").map((s) => ({ staff: s, letters: rows.filter((x) => x.staff_id === s.id)[0].letters, locked: {} })), null, {});
  Object.assign(m, { status, submitted_at: new Date(Date.now() - 60000).toISOString(), submitted_by: U.mgrK.email, submitted_by_name: "Управител Кърджали",
    regional_approved_by_name: "Регионален", regional_approved_at: "2026-11-02T08:00:00Z", approved_by_name: "ТРЗ", approved_at: "2026-11-03T08:00:00Z",
    snapshot: { header: { season: "З1" }, hours_fill: true, rows: calc.rows.map((x) => ({ staff_id: x.staff.id, codes: x.codes, trz_rules: true, trz_days: true, regime_shifts: true })) } });
  r.gaudits = [];
  const letters = (id: string) => r.rows.filter((x) => x.staff_id === id)[0].letters;
  const code = (id: string, d: number) => ((m.snapshot as Snap).rows.filter((x) => x.staff_id === id)[0].codes as string[])[d - 1];
  const fix = (who: User, id: string, d: number, L: string, extra: Record<string, unknown> = {}) => {
    const a = letters(id).slice(); a[d - 1] = L;
    return call(r, who, { action: "save_rows", store: "Кърджали", month: "2026-11", work_fix: true, rows: [{ staff_id: id, letters: a, ...extra }] });
  };
  return { r, m, ids, letters, code, fix };
}
const wfAudit = (r: MemRepo) => r.gaudits.filter((e) => e.event === "grafik_work_fix");
const WF_TXT = "Тази промяна сменя официалния график — запиши я в ✎ Промени или върни графика.";

Deno.test("work_fix: официалният е същият → записано; статус, одобрения и снимка — непипнати; одит беше → става; без писмо и push", async () => {
  for (const st of ["submitted", "approved_regional", "approved"] as const) {
    const { r, m, ids, letters, fix } = await wfReady(st);
    const before = JSON.stringify(m);
    const x = await fix(U.mgrK, ids[1], 3, "ЗД");
    eq([x.status, letters(ids[1])[2]], [200, "ЗД"], st + " " + JSON.stringify(x.body));
    eq(JSON.stringify(r.months[0]), before, st + ": месецът е байт в байт същият");
    const a = wfAudit(r);
    eq([a.length, a[0].user_email, a[0].store_name, a[0].month], [1, U.mgrK.email, "Кърджали", "2026-11"], st + ": одит");
    eq((a[0].details as Record<string, unknown>).cells, [{ staff_id: ids[1], day: 3, was: "ЛД", now: "ЗД" }], st + ": ред, ден, беше → става");
    eq([r.mails.length, r.pushes.length], [0, 0], st + ": без писмо и push");
    eq(x.body.work_fixes.map((c: Record<string, unknown>) => [c.staff_id, c.day, c.was, c.by_name]), [[ids[1], 3, "ЛД", U.mgrK.display_name]], st + ": знакът в отговора");
  }
});

Deno.test("work_fix: официалният се сменя → 409, нищо не се записва, без одит (сървърът сам, без доверие към браузъра)", async () => {
  const { r, ids, letters, code, fix } = await wfReady();
  const second = code(ids[0], 3) === "Д3/З";
  for (const [id, d, L] of [[ids[0], 3, "О"], [ids[0], 3, ""], [ids[0], 3, "ЛД"], [ids[1], 3, "О"], [ids[0], 3, second ? "М" : "В"]] as [string, number, string][]) {
    const was = letters(id).join("|"), x = await fix(U.mgrK, id, d, L);
    eq([x.status, x.body.reason, x.body.message], [409, "official_changed", WF_TXT], d + "→" + L);
    eq(letters(id).join("|"), was, d + "→" + L + ": буквите — същите");
  }
  eq(wfAudit(r).length, 0, "без одит");
  const y = await fix(U.mgrK, ids[0], 3, second ? "В" : "М");
  eq(y.status, 200, "„П“ → буквата на същата смяна (по снимката) — минава " + JSON.stringify(y.body));
  // Официалният се докарва до нормата: ден „П“ вместо „ЛД“ пак излиза Д5/З, работен ден над нормата не влиза в него → минават.
  eq([(await fix(U.mgrK, ids[1], 5, "П")).status, (await fix(U.mgrK, ids[0], 7, "П")).status], [200, 200], "сменен е само работният");
  const two = letters(ids[1]).slice(); two[2] = "ЗД"; two[3] = "О";
  eq((await call(r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", work_fix: true, rows: [{ staff_id: ids[1], letters: two }] })).status, 409, "една лоша клетка спира целия запис");
  eq(letters(ids[1])[2], "ЛД", "…и добрата не е записана");
});

Deno.test("work_fix: поправките на ТРЗ са наслагани — ден с поправка не мести официалния, нормата — да", async () => {
  const { r, m, ids, code, fix } = await wfReady();
  r.fixes.push({ id: nid(), month_id: m.id, staff_id: ids[0], day: 3, code: "Д5/З", prev_code: "Д1/З", reason: "x" });
  const other = code(ids[0], 3) === "Д3/З" ? "М" : "В";
  eq((await fix(U.mgrK, ids[0], 3, other)).status, 200, "под поправката смяната е на ТРЗ");
  eq((await fix(U.mgrK, ids[0], 4, code(ids[0], 4) === "Д3/З" ? "М" : "В")).body.reason, "official_changed", "съседният ден — не");
  eq((await fix(U.mgrK, ids[0], 3, "О")).body.reason, "official_changed", "отпуск под поправка сваля нормата");
});

Deno.test("report_people 25.12: буквите при подаването — за отсъствията от ТРЗ във „Вътрешни реално“; и след „Приложи“, и при върнат месец", async () => {
  const { r, m, ids, letters, fix } = await wfReady();
  const get = async () => { const x = (await call(r, U.trz, { action: "report_people", month: "2026-11" })).body.stores.filter((s: { store: string }) => s.store === "Кърджали")[0]; return x; };
  eq([(await get()).letters, (await get()).work_was], [{}, []], "без поправки — празно");
  r.fixes.push({ id: nid(), month_id: m.id, staff_id: ids[1], day: 5, code: "О", prev_code: "Д1/З", reason: "x" });
  eq((await get()).letters[ids[1]][4], "ЛД", "подадената буква");
  eq((await fix(U.mgrK, ids[1], 5, "О")).status, 200, "„Приложи“");
  let k = await get();
  eq([letters(ids[1])[4], k.letters[ids[1]][4], k.work_was], ["О", "ЛД", [{ staff_id: ids[1], day: 5, was: "ЛД" }]], "работният е О, отчетът — от подадената");
  eq((await call(r, U.trz, { action: "return", store: "Кърджали", month: "2026-11", comment: "за корекция" })).status, 200, "върнат");
  r.rows.filter((x) => x.staff_id === ids[1])[0].letters[4] = "М";
  k = await get();
  eq([k.filed, k.letters[ids[1]][4]], [true, "ЛД"], "върнат: от пазеното подаване, не от черновата");
});
Deno.test("work_fix: отсъствие / почивка точно по поправката на ТРЗ → минава (25.12.2026); друг ден или друга буква — не", async () => {
  const { r, m, ids, letters, fix } = await wfReady();
  const add = (id: string, d: number, code: string) => r.fixes.push({ id: nid(), month_id: m.id, staff_id: id, day: d, code, prev_code: "Д1/З", reason: "x" });
  const snap = JSON.stringify(m.snapshot);
  add(ids[0], 3, "О"); add(ids[0], 4, ""); add(ids[1], 5, "О"); add(ids[1], 6, "О");
  eq((await fix(U.mgrK, ids[0], 3, "Б")).body.reason, "official_changed", "Б под поправка О — не е същото");
  eq((await fix(U.mgrK, ids[0], 5, "О")).body.reason, "official_changed", "О в ден без поправка");
  eq((await fix(U.mgrK, ids[0], 3, "")).body.reason, "official_changed", "почивка под поправка О");
  eq((await fix(U.mgrK, ids[0], 3, "О")).status, 200, "О под поправка О");
  eq((await fix(U.mgrK, ids[0], 4, "")).status, 200, "празно под поправка „почивка“");
  // ЛД: без правилото изравняването мести другите дни в сметката — виж E.fixCover
  eq((await fix(U.mgrK, ids[1], 5, "О")).status, 200, "дълга смяна → О"); eq((await fix(U.mgrK, ids[1], 6, "О")).status, 200, "и вторият ден");
  eq([letters(ids[0])[2], letters(ids[0])[3], letters(ids[1])[4], letters(ids[1])[5]], ["О", "", "О", "О"], "записано");
  eq((await fix(U.mgrK, ids[1], 5, "ЛД")).status, 200, "и обратно — официалният пак е поправката");
  eq((await fix(U.mgrK, ids[0], 6, "О")).body.reason, "official_changed", "след това друг ден — пак отказ");
  // ТРЗ маха поправката → обектът връща подадената буква (was — от одита)
  eq((await fix(U.mgrK, ids[1], 5, "О")).status, 200, "пак О"); r.fixes = r.fixes.filter((f) => f.staff_id !== ids[1] || f.day !== 5);
  eq((await fix(U.mgrK, ids[1], 5, "П")).body.reason, "official_changed", "без поправка: друга смяна — не");
  eq((await fix(U.mgrK, ids[1], 5, "ЛД")).status, 200, "без поправка: подадената — да");
  eq([JSON.stringify(m.snapshot) === snap, m.status, wfAudit(r).length], [true, "approved", 7], "снимка, статус, одит");
});

Deno.test("work_fix: месец, подаден преди новите правила, или с друга карта след подаването — не изглежда променен", async () => {
  const { r, m, ids, fix } = await wfReady();
  const s = m.snapshot as Snap;
  // подаден преди „ЗД по режима“ (без знаците на редовете): цял ден ЗД беше Д4/З
  s.rows.forEach((x) => { delete x.trz_rules; delete x.trz_days; delete x.regime_shifts; }); delete s.hours_fill;
  s.rows.forEach((x) => { x.codes = (x.codes as string[]).map((c) => c === "Д3/З" ? "Д1/З" : c); });   // тогава „П“ не се е делило
  eq((await fix(U.mgrK, ids[0], 3, "М")).status, 200, "старият месец: П → М");
  eq((await fix(U.mgrK, ids[0], 4, "В")).body.reason, "official_changed", "старият месец: П → В — друга смяна");
  // старата карта (E.oldDaySetup): ЗД е Д4/З, ЛД — Д5/З; по новата са едно и също и корекцията би минала
  const E = GrafikEngine as unknown as EngineT & { oldDaySetup: (x: unknown) => unknown };
  const L = wdays("П").map((x, i) => i >= 24 ? "" : i >= 1 && i <= 4 ? "ЗД" : x), row1 = r.rows.filter((x) => x.staff_id === ids[1])[0];
  row1.letters = L;
  const old = E.oldDaySetup(resolveSetup(await r.setupRaw("Кърджали"), "2026-11-01", "2026-11-30"));
  const codes1 = E.computeMonth(old, "2026-11", [{ staff: r.staff.filter((x) => x.id === ids[1])[0], letters: L, locked: {} }], null, { noHoursFill: true, oldTrz: true, oldDays: true }).rows[0].codes;
  s.rows.filter((x) => x.staff_id === ids[1])[0].codes = codes1;
  eq((await fix(U.mgrK, ids[1], 3, "ЛД")).body.reason, "official_changed", "старата карта: ЗД Д4/З → ЛД Д5/З");
  // снимка, която днешният двигател не възпроизвежда (сменена карта): корекция другаде и в същия ред минава
  const row = s.rows.filter((x) => x.staff_id === ids[0])[0].codes as string[];
  row[9] = "Д5/З"; row[10] = "Д5/З";
  eq((await fix(U.mgrK, ids[0], 5, "М")).status, 200, "разминаване, което не е от корекцията, не я спира");
  eq((await fix(U.mgrK, ids[0], 10, "М")).status, 200, "и в самия разминат ден: сметнатото преди и след е еднакво");
});

Deno.test("work_fix: права — като за черновата; без права → 403; ТРЗ — не", async () => {
  const { r, ids, fix } = await wfReady();
  for (const [who, st] of [[U.trz, 403], [U.regSh, 403], [U.outside, 403], [U.admin, 200]] as [User, number][]) eq((await fix(who, ids[1], 3, "ЗД")).status, st, who.email);
  eq(wfAudit(r).length, 1, "одит само за записаното");
  const lm = async (who: User) => (await call(r, who, { action: "load_month", store: "Кърджали", month: "2026-11" })).body;
  eq([(await lm(U.mgrK)).can_edit, (await lm(U.mgrK)).can_work_fix, (await lm(U.trz)).can_work_fix], [false, true, false], "load_month");
});

Deno.test("work_fix: без флага — отказ, както досега (стар таб); с флага върху чернова — отказ; 🔒 не се сменя; версията се пази", async () => {
  const { r, m, ids, letters, fix } = await wfReady();
  eq((await fix(U.mgrK, ids[1], 3, "ЗД", {})).status, 200, "с флага");
  const L = letters(ids[1]).slice(); L[3] = "ЗД";
  eq((await saveV(r, U.mgrK, [{ staff_id: ids[1], letters: L }])).body.reason, "submitted", "без флага");
  eq((await fix(U.mgrK, ids[1], 4, "ЗД", { locked: { "4": "Д5/З" } })).body.reason, "work_fix_locked", "🔒");
  eq((await fix(U.mgrK, ids[1], 4, "ЗД", { version: "2026-01-01T00:00:00Z" })).body.reason, "row_changed", "остаряла версия");
  m.status = "draft";
  eq((await fix(U.mgrK, ids[1], 4, "ЗД")).body.reason, "not_filed", "върнат междувременно");
  eq(letters(ids[1])[3], "ЛД", "нищо от отказаните не е записано");
});

Deno.test("work_fix: ден с „Промяна“ → отказ; върнат, докато се смята → отказ; паднал одит → няма запис", async () => {
  const { r, m, ids, letters, fix } = await wfReady();
  r.changes.push({ id: nid(), month_id: m.id, staff_id: ids[1], day: 3, planned_letter: "ЛД", planned_code: "Д5/З", actual: "Б", reason: "x", trz_done: false });
  eq((await fix(U.mgrK, ids[1], 3, "ЗД")).body.reason, "work_fix_change", "промяна в деня");
  r.dailies.push({ id: "d-wf", store_name: "Кърджали", day: "2026-11-05", marks: [{ staff_id: ids[1], planned_letter: "ЛД", state: "present", actual: null }] } as unknown as MemRepo["dailies"][number]);
  eq((await fix(U.mgrK, ids[1], 5, "ЗД")).body.reason, "work_fix_marked", "отбелязан в „Днес“");
  eq(letters(ids[1])[4], "ЛД", "отбелязаният ден е непипнат");
  const g = r.getMonth.bind(r); let n = 0;
  r.getMonth = async (s: string, mo: string) => { const x = await g(s, mo); return x && ++n > 1 ? { ...x, status: "draft" as const } : x; };
  eq((await fix(U.mgrK, ids[1], 4, "ЗД")).body.reason, "not_filed", "върнат, докато се смята");
  r.getMonth = g;
  const ga = r.gAudit.bind(r);
  r.gAudit = async (e: GAuditEntry) => { if (e.event === "grafik_work_fix") throw new Error("одитът падна"); return await ga(e); };
  eq((await fix(U.mgrK, ids[1], 4, "ЗД")).status, 500, "без следа — без запис");
  eq([letters(ids[1])[2], letters(ids[1])[3]], ["ЛД", "ЛД"], "нищо не е записано");
});

Deno.test("work_fix: знакът — последният, който е пипал; върната буква → без знак; корекция отпреди подаването — не", async () => {
  const { r, m, ids, fix } = await wfReady();
  const marks = async () => (await call(r, U.mgrK, { action: "load_month", store: "Кърджали", month: "2026-11" })).body.work_fixes.map((c: Record<string, unknown>) => [c.day, c.was, c.by_name]);
  await fix(U.mgrK, ids[1], 3, "ЗД"); await fix(U.admin, ids[1], 4, "ЗД");
  eq(await marks(), [[3, "ЛД", U.mgrK.display_name], [4, "ЛД", U.admin.display_name]], "двама");
  await fix(U.admin, ids[1], 3, "ЛД");
  eq(await marks(), [[4, "ЛД", U.admin.display_name]], "върнатата клетка е без знак");
  m.submitted_at = new Date(Date.now() + 60000).toISOString();
  eq(await marks(), [], "ново подаване — знаците започват отначало");
});

// ── Остарели поправки на ТРЗ при ново подаване (решение на Тенчо 23.12.2026, вариант А; сесия grafik-trz-fixes-ostareli) ──
// Маха се: денят е друг спрямо prev_code (changed) или подаденото вече е същото като поправката (same — с предимство).
// Провалено триене: снимката ОСТАВА записана и месецът е подаден (одитът и писмата вървят), но „Подай“ връща 500
// fixes_cleanup → червен toast; load_month дава fixes_pending на който подава; второто „Подай“ само довършва триенето
// (resumed) — без нова снимка, второ писмо и втори одит. Триенето е една заявка: или всички, или нито една. Одитът е
// преди него: падне ли той, нищо не е изтрито. Подаден преди правилото и одобрен от ТРЗ месец — 409, както досега.
const fixRow = (r: MemRepo, sid: string, day: number, prev: string | null, code: string, reason = "р" + day): FixRow => {
  const f = { id: nid(), month_id: r.months[0].id, staff_id: sid, day, code, prev_code: prev, reason, created_by: "trz@temax.bg", updated_by: "ten.tenev@temax.bg", created_at: "2026-10-01T10:00:00Z", updated_at: "2026-10-01T10:00:00Z" } as FixRow;
  r.fixes.push(f); return f;
};
const snapC = (ids: string[], by: Record<string, Record<number, string>>) => { const s = snap(ids); s.rows.forEach((x) => { const c = by[String(x.staff_id)] || {}; Object.keys(c).forEach((d) => { (x.codes as string[])[+d - 1] = c[+d]; }); }); return s; };
const autoEv = (r: MemRepo) => r.gaudits.filter((e) => e.event === "grafik_official_fixes_auto_removed");
const back = (r: MemRepo) => call(r, U.admin, { action: "return", store: "Кърджали", month: "2026-11", comment: "поправи" });
const loadK = (r: MemRepo, u: User) => call(r, u, { action: "load_month", store: "Кърджали", month: "2026-11" });

Deno.test("остарели поправки: като Троян — 9 (2 same, 7 changed) → 0; одитът с точния списък; лентата — само ТРЗ / admin", async () => {
  const r = new FixRepo(), ids = await submittedK(r), now: Record<number, string> = {};
  const fs = [2, 3, 4, 5, 6, 9, 10, 11, 12].map((d, i) => { now[d] = i < 2 ? "Д1/З" : "Д5/З"; return fixRow(r, ids[0], d, "Д4/З", "Д1/З"); });
  eq((await back(r)).status, 200, "върнат");
  eq([r.fixes.length, autoEv(r).length], [9, 0], "връщането не маха нищо");
  const s = await sub(r, snapC(ids, { [ids[0]]: now }));
  eq([s.status, s.body.fixes_removed, r.fixes.length], [200, 9, 0], "ново подаване");
  const ev = autoEv(r);
  eq([ev.length, ev[0].store_name, ev[0].month, ev[0].user_email], [1, "Кърджали", "2026-11", U.mgrK.email], "едно събитие");
  eq(ev[0].details, { month: "2026-11-01", submitted_at: s.body.submitted_at, removed: fs.map((f, i) => ({ id: f.id, staff_id: ids[0], day: f.day, code: "Д1/З", prev_code: "Д4/З", new_code: i < 2 ? "Д1/З" : "Д5/З",
    reason: f.reason, created_by: "trz@temax.bg", updated_by: "ten.tenev@temax.bg", why: i < 2 ? "same" : "changed" })) }, "точният списък");
  eq(r.audits.filter((e) => e.event === "grafik_official_fixes_auto_removed").length, 0, "не и в audit_log (четим с публичния ключ)");
  for (const u of [U.trz, U.admin]) {
    const l = (await loadK(r, u)).body;
    eq([l.fixes_removed.submitted_at, l.fixes_removed.rows.length, l.fixes.length, !!l.fix_names["ten.tenev@temax.bg"], "fixes_pending" in l], [s.body.submitted_at, 9, 0, true, false], u.email + ": лентата");
  }
  eq("fixes_removed" in (await loadK(r, U.mgrK)).body, false, "обектът — без списъка");
  await back(r);
  eq([(await loadK(r, U.trz)).body.fixes_removed.rows.length, "fixes_removed" in (await loadK(r, U.admin)).body], [9, false], "върнат: ТРЗ гледа последното подаване — с лентата; admin гледа черновата — без");
  // submitted_at е с точност до мс — следващото подаване да е в друга.
  await new Promise((ok) => setTimeout(ok, 5));
  const s2 = await sub(r, snapC(ids, { [ids[0]]: now }));
  eq([s2.body.fixes_removed, autoEv(r).length, "fixes_removed" in (await loadK(r, U.trz)).body], [0, 1, false], "следващо подаване без махнати — без събитие и без старата лента");
});

Deno.test("остарели поправки: непипнат ден остава; same и без смяна на деня; почивка = '' / null", async () => {
  const r = new FixRepo(), ids = await submittedK(r);
  const keep = fixRow(r, ids[0], 2, "Д1/З", "Д5/З"), keepRest = fixRow(r, ids[0], 7, null, "Д1/З");
  fixRow(r, ids[0], 3, "Д5/З", "Д5/З");                        // денят непипнат, но поправката не променя нищо
  fixRow(r, ids[0], 4, "Д1/З", "");                            // сега почивка = поправката
  fixRow(r, ids[0], 5, "Д1/З", "Д5/З");                        // сега почивка
  fixRow(r, ids[0], 6, null, "Д5/З");                          // беше почивка, сега работен
  const before = JSON.stringify([keep, keepRest]);
  await back(r);
  const s = await sub(r, snapC(ids, { [ids[0]]: { 2: "Д1/З", 3: "Д5/З", 6: "Д1/З" } }));
  eq([s.body.fixes_removed, JSON.stringify(r.fixes)], [4, before], "останалите две — без промяна");
  eq((autoEv(r)[0].details as { removed: { day: number; why: string; new_code: string }[] }).removed.map((x) => [x.day, x.why, x.new_code]), [[3, "same", "Д5/З"], [4, "same", ""], [5, "changed", ""], [6, "changed", "Д1/З"]], "защо");
});

Deno.test("остарели поправки: без поправки — нищо; чужд месец не се пипа", async () => {
  const r = new FixRepo(), ids = await submittedK(r);
  const other = { ...fixRow(r, ids[0], 2, "Д4/З", "Д1/З"), month_id: nid() }; r.fixes = [other];
  await back(r);
  const s = await sub(r, snap(ids));
  eq([s.status, s.body.fixes_removed, autoEv(r).length, r.fixes.length], [200, 0, 0, 1], "0, без събитие");
});

Deno.test("остарели поправки: гост (официално в друг обект) и двата договора — по staff_id на реда", async () => {
  const r = new FixRepo(); withOfficial(r);
  const ids = await submittedK(r);
  (r.staff.filter((x) => x.id === ids[0])[0] as Record<string, unknown>).official_store = "Шумен";
  fixRow(r, ids[0], 2, "Д4/З", "Д1/З"); const k = fixRow(r, ids[0], 3, "Д1/З", "Д5/З");
  await back(r);
  const s = await sub(r, snapC(ids, { [ids[0]]: { 2: "Д5/З", 3: "Д1/З" } }));
  eq([s.body.fixes_removed, r.fixes.map((f) => f.id)], [1, [k.id]], "гостът — в месеца на работния обект");
  const g = await call(r, U.admin, { action: "load_month", store: "Шумен", month: "2026-11" });
  eq(g.body.official.guests[0].fixes.map((f: FixRow) => f.id), [k.id], "официалният обект вижда само останалата");
  const p = new FixRepo(), q = await pairedSub(p);
  fixRow(p, q.a, 2, "Д5/1", "О"); const kb = fixRow(p, q.b, 2, "Д5/2", "О");
  await back(p);
  const s2 = await sub(p, snapC(q.ids, { [q.a]: { 2: "Д1/З" }, [q.b]: { 2: "Д5/2" } }));
  eq([s2.status, s2.body.fixes_removed, p.fixes.map((f) => f.id)], [200, 1, [kb.id]], "първият договор — махната; вторият, същият ден — остава");
});

Deno.test("остарели поправки: провалено триене / одит → 500, снимката е записана; второто „Подай“ довършва", async () => {
  for (const what of ["deleteFixes", "gAudit", "listFixes"] as const) {
    const r = new FixRepo(), ids = await submittedK(r);
    const f = fixRow(r, ids[0], 2, "Д4/З", "Д1/З");
    await back(r);
    const R = r as unknown as Record<string, unknown>;
    const orig = (r as unknown as Record<string, (...a: unknown[]) => unknown>)[what];
    R[what] = async (...a: unknown[]) => { if (what !== "gAudit" || (a[0] as GAuditEntry).event === "grafik_official_fixes_auto_removed") throw new Error("базата"); return await orig.apply(r, a); };
    const nSub = () => r.audits.filter((e) => e.event === "grafik_submit").length, nMail = () => r.gaudits.filter((e) => e.event === "grafik_submit_notify").length;
    const n0 = nSub();
    const s = await sub(r, snapC(ids, { [ids[0]]: { 2: "Д5/З" } }));
    eq([s.status, s.body.ok, s.body.reason], [500, false, "fixes_cleanup"], what + ": не изглежда успешно");
    assert(/Натисни „Подай“ още веднъж/.test(s.body.message), "текстът казва какво да се направи");
    const mo = r.months[0], code = () => (mo.snapshot as { rows: { codes: string[] }[] }).rows[0].codes[1], at = mo.submitted_at;
    eq([mo.status, code(), r.fixes.length, nSub() - n0], ["submitted", "Д5/З", 1, 1], what + ": подаден с новата снимка, поправката стои, подаването е в одита");
    const m1 = nMail();
    R[what] = orig;
    const lm = (await loadK(r, U.mgrK)).body, lt = (await loadK(r, U.trz)).body;
    eq([lm.fixes_pending, "fixes_pending" in lt, "fixes_removed" in lt], [true, false, false], what + ": обектът вижда, че не е довършено; лентата не брои неизтритата");
    mo.submitted_at = at!.replace("Z", "+00:00");                  // както го връща базата
    const s2 = await sub(r, snapC(ids, { [ids[0]]: { 2: "Д1/З" } }));
    eq([s2.status, s2.body.resumed, s2.body.fixes_removed, r.fixes.length, code()], [200, true, 1, 0, "Д5/З"], what + ": довършено, снимката е първата");
    eq([autoEv(r).length, nSub() - n0, nMail() - m1, (autoEv(r)[0].details as { removed: { id: string }[] }).removed[0].id], [1, 1, 0, f.id], what + ": един одит, без второ подаване и писмо");
    eq([(await loadK(r, U.trz)).body.fixes_removed.rows.length, "fixes_pending" in (await loadK(r, U.mgrK)).body], [1, false], what + ": лентата е при ТРЗ");
    eq((await sub(r, snap(ids))).body.reason, "submitted", what + ": трети път — 409, както досега");
  }
});

Deno.test("остарели поправки: ТРЗ не одобрява, докато чистенето не е довършено", async () => {
  const r = new FixRepo(), ids = await submittedK(r);
  fixRow(r, ids[0], 2, "Д4/З", "Д5/З"); r.months[0].status = "approved_regional";
  const ap = async () => (await call(r, U.trz, { action: "approve", store: "Кърджали", month: "2026-11" })).body.results[0];
  const a = await ap();
  eq([a.ok, a.reason, r.months[0].status], [false, "fixes_pending", "approved_regional"], "спряно");
  eq([(await sub(r, snap(ids))).body.resumed, r.months[0].status], [true, "approved_regional"], "довършено и след регионалния, статусът остава");
  eq([(await ap()).ok, r.months[0].status], [true, "approved"], "после — одобрен");
});

Deno.test("остарели поправки: отказано одобрение от ТРЗ не праща писмо, push и одит; в групово — само одобреният обект", async () => {
  const mk = async () => {
    const r = new FixRepo();
    nRegs(r);
    person(r, "dop@temax.bg", "Допълнителен"); addExtra(r, "dop@temax.bg", "Кърджали", "Шумен");
    await waitTrz(r);
    fixRow(r, String((r.months[0].snapshot as { rows: { staff_id: string }[] }).rows[0].staff_id), 2, "Д4/З", "Д5/З");
    return r;
  };
  const sent = (r: MemRepo) => [r.mails.length, r.pushes.length, nAudit(r, "grafik_approve_trz_notify").length, r.audits.filter((e) => e.event === "grafik_approve").length];
  const r = await mk();
  const a = await call(r, U.trz, { action: "approve", store: "Кърджали", month: "2026-11" });
  eq([a.body.results[0].reason, a.body.approved, "notify" in a.body, r.months[0].status], ["fixes_pending", 0, false, "approved_regional"], "отказано");
  eq(sent(r), [0, 0, 0, 0], "нито писмо, нито push, нито одит");
  // Чистенето е довършено → същото одобрение минава и писмото тръгва веднъж (контролата, че получатели има).
  r.fixes.length = 0;
  eq((await call(r, U.trz, { action: "approve", store: "Кърджали", month: "2026-11" })).body.approved, 1, "после — одобрен");
  eq([mailsOf(r)["dop@temax.bg"], nAudit(r, "grafik_approve_trz_notify").length], [1, 1], "писмото — едва сега");
  const g = await mk();
  const b = await call(g, U.trz, { action: "approve", stores: ["Кърджали", "Шумен"], month: "2026-11" });
  eq([b.body.approved, g.months.map((m) => m.status)], [1, ["approved_regional", "approved"]], "групово: само Шумен");
  assert(g.mails.length > 0 && g.mails.every((m) => mailRows(m.html).every((x) => x[0] === "Шумен") && (m.subject + m.html).indexOf("Кърджали") < 0), "писмата не споменават отказания обект");
  assert(g.pushes.length > 0 && JSON.stringify(g.pushes).indexOf("одобрен") > 0 && g.pushes.every((p) => JSON.stringify({ ...p, names: [] }).indexOf("Кърджали") < 0), "push — също");
});

Deno.test("остарели поправки: повторното „Подай“ не пипа месец отпреди правилото, одобрен и поправка след подаването", async () => {
  const mk = async () => { const r = new FixRepo(), ids = await submittedK(r); const f = fixRow(r, ids[0], 2, "Д4/З", "Д5/З"); return { r, ids, f, sn: r.months[0].snapshot as Record<string, unknown> }; };
  const again = async (x: { r: MemRepo; ids: string[] }) => [(await sub(x.r, snap(x.ids))).status, x.r.fixes.length];
  const a = await mk(); eq(await again(a), [200, 0], "контролата: недовършено → довършва се");
  const b = await mk(); delete b.sn.fixes_rule; eq(await again(b), [409, 1], "подаден преди правилото — поправката важи (само подсказката)");
  const c = await mk(); c.r.months[0].status = "approved"; eq(await again(c), [409, 1], "одобрен от ТРЗ");
  const d = await mk(); d.r.fixes[0].updated_at = new Date(Date.now() + 60000).toISOString(); eq(await again(d), [409, 1], "ТРЗ е пипнал поправката след подаването");
});

// ── Документи към отсъствия (25.12.2026, сесия grafik-dokumenti-1) ─────────────────────────────────────
const JPG = { size: 1000, mime: "image/jpeg" };
const docBody = (r: MemRepo, o: Record<string, unknown> = {}) => ({ store: "Кърджали", month: "2026-11", staff_id: kStaff(r)[0], date_from: "2026-11-02", date_to: "2026-11-05",
  doc_type: "bolnichen", file_name: "болничен.jpg", ...JPG, ...o });
async function docPut(r: MemRepo, who: User, o: Record<string, unknown> = {}) {
  const u = await call(r, who, { action: "doc_upload_url", ...docBody(r, o) });
  if (u.status !== 200) return u;
  r.files[u.body.path] = { ...JPG };
  return await call(r, who, { action: "doc_register", ...docBody(r, o), path: u.body.path });
}
const docAudit = (r: MemRepo, ev: string) => r.gaudits.filter((e) => e.event === ev);

Deno.test("документи: качва само обектът (своя) и admin; пътят е от сървъра", async () => {
  const r = new MemRepo();
  const u = await call(r, U.mgrK, { action: "doc_upload_url", ...docBody(r) });
  eq(u.status, 200, "управителят");
  assert(/^5a0{6}-0000-4000-8000-0{12}\/2026-11\/[0-9a-f-]{36}\.jpg$/.test(u.body.path), "пътят: " + u.body.path);
  eq((await docPut(r, U.mgrK)).status, 200, "записан"); eq((await docPut(r, U.admin)).status, 200, "admin");
  r.access.push({ id: nid(), list: "view", email: "drug@temax.bg", note: null });
  for (const [n, w] of [["ТРЗ", U.trz], ["регионален чужд", U.regSh], ["склад в обекта", U.sklK], ["view", U.outside]] as [string, User][]) eq((await docPut(r, w)).status, 403, n);
  const sh = { store: "Шумен", staff_id: kStaff(r, "Шумен")[0] || nid() };
  eq([(await docPut(r, U.regSh, sh)).status, (await docPut(r, U.mgrK, sh)).status], [403, 403], "регионалният в своя обект и управител в чужд");
  eq(r.docs.length, 2, "само двата реда");
  eq([r.docs[0].uploaded_by, r.docs[0].month, r.docs[0].file_size], ["Управител Кърджали", "2026-11-01", 1000], "редът");
  eq([docAudit(r, "grafik_doc_upload").length, r.audits.some((e) => /doc/.test(e.event))], [2, false], "одит — само в grafik_audit");
});

Deno.test("документи: размер, вид, период, човек, файл в хранилището, повторно записване", async () => {
  const r = new MemRepo(), up = async (o: Record<string, unknown>) => { const x = await call(r, U.mgrK, { action: "doc_upload_url", ...docBody(r, o) }); return x.status === 200 ? 200 : x.body.reason; };
  eq([await up({ size: DOC_MAX_BYTES }), await up({ size: DOC_MAX_BYTES + 1 }), await up({ mime: "image/heic" }), await up({ mime: "constructor" })], [200, "too_big", "bad_type", "bad_type"], "15 MB и видът");
  eq([await up({ date_to: "2026-12-01" }), await up({ date_from: "2026-11-06" }), await up({ doc_type: "x" }), await up({ staff_id: nid() })], ["bad_request", "bad_request", "bad_request", "bad_staff"], "период / вид / човек");
  const p = (await call(r, U.mgrK, { action: "doc_upload_url", ...docBody(r) })).body.path;
  const reg = async (o: Record<string, unknown> = {}) => { const x = await call(r, U.mgrK, { action: "doc_register", ...docBody(r), path: p, ...o }); return x.status === 200 ? 200 : x.body.reason; };
  eq(await reg(), "no_file", "няма файл — няма ред");
  r.files[p] = { size: 10, mime: "application/pdf" }; eq(await reg(), "bad_type", "видът е от хранилището");
  r.files[p] = { ...JPG };
  eq([await reg({ path: p.replace("2026-11", "2026-12") }), await reg({ path: p.replace(/^5a/, "5b") }), await reg({ path: "../" + p })], ["bad_path", "bad_path", "bad_path"], "чужд път");
  eq([await reg(), await reg(), r.docs.length], [200, "already_registered", 1], "веднъж");
});

Deno.test("документи: кой вижда, кой отваря, кой трие; всяко отваряне е в одита", async () => {
  const r = new MemRepo();
  const reg = { ...U.regSh, id: nid(), email: "r.k@temax.bg", assigned_stores: ["Кърджали"] }; r.users.push(reg);
  r.access.push({ id: nid(), list: "edit", email: reg.email, note: null }, { id: nid(), list: "view", email: "drug@temax.bg", note: null });
  await docPut(r, U.mgrK);
  const id = r.docs[0].id, file = r.docs[0].file_path;
  const list = (w: User) => call(r, w, { action: "doc_list", store: "Кърджали", month: "2026-11" }), open = (w: User) => call(r, w, { action: "doc_url", document_id: id }), del = (w: User) => call(r, w, { action: "doc_delete", document_id: id });
  for (const [n, w, up] of [["обект", U.mgrK, true], ["регионален", reg, false], ["ТРЗ", U.trz, false], ["admin", U.admin, true]] as [string, User, boolean][]) {
    const l = await list(w), o = await open(w);
    eq([l.status, l.body.documents.length, l.body.can_upload, "file_path" in l.body.documents[0], o.status, o.body.expires_in], [200, 1, up, false, 200, 300], n);
  }
  eq(docAudit(r, "grafik_doc_open").filter((e) => e.success).map((e) => [e.user_email, (e.details as { document_id: string }).document_id]), [U.mgrK, reg, U.trz, U.admin].map((w) => [w.email, id]), "четири отваряния, без съкращаване");
  eq(r.signed.every((x) => x[1] === 300), true, "300 сек.");
  for (const [n, w] of [["регионален чужд", U.regSh], ["склад", U.sklK], ["view", U.outside]] as [string, User][]) {
    const before = r.signed.length;
    eq([(await list(w)).status, (await open(w)).status, r.signed.length - before], [403, 403, 0], n);
  }
  eq(docAudit(r, "grafik_doc_open").filter((e) => !e.success).length, 3, "отказите — също в одита");
  for (const w of [reg, U.trz, U.regSh]) eq((await del(w)).status, 403, "не трие: " + w.email);
  eq([r.docs.length, !!r.files[file]], [1, true], "нищо не е изтрито");
  // Одитът пада → линк няма.
  const ga = r.gAudit.bind(r); r.gAudit = async () => { throw new Error("базата"); };
  const o = await open(U.mgrK); eq([o.status, "url" in o.body], [500, false], "без одит — без линк"); r.gAudit = ga;
  eq([(await del(U.mgrK)).status, r.docs.length, !!r.files[file], (await open(U.mgrK)).status], [200, 0, false, 404], "обектът трие файла и реда");
  eq(docAudit(r, "grafik_doc_delete").filter((e) => e.success).length, 1, "одит на триенето");
});

Deno.test("документи: admin, който е и регионален, е admin навсякъде — в своя и в чужд обект", async () => {
  const r = new MemRepo();                                          // admReg: admin, регионален само на Шумен
  r.staff.push({ id: nid(), store_name: "Шумен", short_name: "Ш", full_name: "Ш" });
  for (const store of ["Шумен", "Кърджали"]) {
    const o = { store, staff_id: kStaff(r, store).slice(-1)[0] };
    eq((await docPut(r, U.admReg, o)).status, 200, store + ": качва");
    const l = await call(r, U.admReg, { action: "doc_list", store, month: "2026-11" }), id = r.docs[0].id;
    eq([l.status, l.body.can_upload, l.body.documents.length], [200, true, 1], store + ": вижда");
    eq((await call(r, U.admReg, { action: "doc_url", document_id: id })).status, 200, store + ": отваря");
    eq([(await call(r, U.admReg, { action: "doc_delete", document_id: id })).status, r.docs.length], [200, 0], store + ": трие");
  }
});

// ── Документи, етап 2: графикът и предложенията до ТРЗ (25.12.2026, сесия grafik-dokumenti-2) ──────────────
const DP = GrafikEngine as unknown as { docPlan: (o: Record<string, unknown>) => { set: unknown[]; drop: unknown[]; other: unknown[] }; docItems: (p: unknown, c: unknown) => unknown[]; docKey: (p: unknown) => string };
const D2 = { date_from: "2026-11-02", date_to: "2026-11-05" };
async function docKeyOf(r: MemRepo, id: string, o = D2) {
  const m = r.months[0], filed = m.status !== "draft", setup = resolveSetup(await r.setupRaw("Кърджали"), "2026-11-01", "2026-11-30");
  const vals = filed ? ((m.snapshot as Snap).rows.filter((x) => x.staff_id === id)[0].codes as string[]).slice() : r.rows.filter((x) => x.staff_id === id)[0].letters;
  if (filed) r.fixes.filter((f) => f.staff_id === id).forEach((f) => { vals[f.day - 1] = f.code; });
  const plan = DP.docPlan({ setup, ym: "2026-11", type: "bolnichen", from: o.date_from, to: o.date_to, filed, rows: [{ staff_id: id, vals }] });
  return { plan: DP.docKey(plan), items: DP.docKey(DP.docItems(plan, [])) };
}
async function doc2(status: MonthRow["status"]) {
  const x = await wfReady(status), id = x.ids[0];
  if (status === "draft") Object.assign(x.m, { snapshot: null, submitted_at: null });
  const reg = { ...U.regSh, id: nid(), email: "r.k@temax.bg", assigned_stores: ["Кърджали"] }; x.r.users.push(reg);
  x.r.access.push({ id: nid(), list: "edit", email: reg.email, note: null }, { id: nid(), list: "view", email: "drug@temax.bg", note: null });
  const put = async (who: User, plan: Record<string, unknown> = {}) => await docPut(x.r, who, { staff_id: id, plan: { apply: true, free: [], key: (await docKeyOf(x.r, id)).plan, ...plan } });
  const review = async (who: User, o: Record<string, unknown> = {}) => await call(x.r, who, { action: "doc_review", document_id: x.r.docs[0].id, decision: "accept", key: (await docKeyOf(x.r, id)).items, ...o });
  return { ...x, id, reg, put, review };
}
const DAYS2 = [2, 3, 4, 5];

Deno.test("документи 2: черновата нанасят обектът и admin; останалите — отказ, нищо не е сменено", async () => {
  for (const [n, w] of [["обект", U.mgrK], ["admin", U.admin], ["admin, регионален другаде", U.admReg]] as [string, User][]) {
    const x = await doc2("draft"), a = await x.put(w);
    eq([a.status, a.body.document.apply_state, DAYS2.map((d) => x.letters(x.id)[d - 1]).join(), x.letters(x.id)[5]], [200, "applied", "Б,Б,Б,Б", "П"], n);
  }
  const x = await doc2("draft"), was = JSON.stringify(x.r.rows);
  for (const [n, w] of [["ТРЗ", U.trz], ["регионален", x.reg], ["чужд регионален", U.regSh], ["склад", U.sklK], ["view", U.outside]] as [string, User][]) eq((await x.put(w)).status, 403, n);
  eq([JSON.stringify(x.r.rows) === was, x.r.docs.length], [true, 0], "нищо");
  eq((await x.put(U.mgrK, { key: "друг" })).body.reason, "plan_changed", "друго сравнение от показаното");
  const free = async (f: unknown[]) => (await x.put(U.mgrK, { free: f })).body.reason;
  eq(await free([{ staff_id: x.id, day: 9, value: "П" }]), "bad_request", "ден, който не е освободен");
});

Deno.test("документи 2: одитът пада → графикът не е сменен, документът казва защо", async () => {
  const x = await doc2("draft"), was = JSON.stringify(x.r.rows), ga = x.r.gAudit.bind(x.r);
  x.r.gAudit = async (e: GAuditEntry) => { if (e.event === "grafik_doc_apply") throw new Error("базата"); return await ga(e); };
  const a = await x.put(U.mgrK);
  eq([a.status, !!a.body.apply_error, JSON.stringify(x.r.rows) === was, x.r.docs[0].apply_state || null, /НЕ е променен/.test(x.r.docs[0].mismatch_note || "")], [200, true, true, null, true], "без одит — без запис");
  x.r.gAudit = ga;
  const b = await call(x.r, U.mgrK, { action: "doc_apply", document_id: x.r.docs[0].id, plan: { key: (await docKeyOf(x.r, x.id)).plan, free: [] } });
  eq([b.status, b.body.document.apply_state, b.body.document.mismatch_note], [200, "applied", null], "повторно — минава");
});

Deno.test("документи 2: приемат ТРЗ и admin, само след регионалния; веднъж; всичко или нищо", async () => {
  for (const [n, w] of [["ТРЗ", U.trz], ["admin", U.admin], ["admin, регионален другаде", U.admReg]] as [string, User][]) {
    const x = await doc2("submitted"), let0 = JSON.stringify(x.r.rows);
    eq([(await x.put(U.mgrK)).body.document.apply_state, x.r.fixes.length], ["pending_trz", 0], n + ": предложение");
    eq([(await x.review(w)).body.reason, x.r.fixes.length], ["fix_status", 0], n + ": преди регионалния — не");
    x.m.status = "approved_regional";
    for (const z of [U.mgrK, x.reg, U.regSh, U.sklK, U.outside]) eq((await x.review(z)).status, 403, n + ": не приема " + z.email);
    eq((await x.review(w, { key: "друг" })).body.reason, "plan_changed", n + ": друг официален от показания");
    const ga = x.r.gAudit.bind(x.r); x.r.gAudit = async (e: GAuditEntry) => { if (e.event === "grafik_official_fixes_bulk") throw new Error("базата"); return await ga(e); };
    eq([(await x.review(w)).status, x.r.fixes.length, x.r.docs[0].apply_state, x.r.docs[0].reviewed_by], [500, 0, "pending_trz", null], n + ": пада по средата — нищо, пак чака");
    x.r.gAudit = ga;
    const a = await x.review(w);
    eq([a.status, a.body.saved, x.r.fixes.map((f) => [f.day, f.code, f.prev_code])], [200, 4, DAYS2.map((d) => [d, "Б", "Д1/З"])], n + ": поправките");
    eq([(await x.review(w)).body.reason, (await x.review(w, { decision: "reject", reason: "x" })).body.reason], ["not_pending", "not_pending"], n + ": втори път");
    eq(JSON.stringify(x.r.rows) === let0, true, n + ": работният — непипнат");
  }
});

Deno.test("документи 2: отказ — с причина; документът и файлът остават; второ предложение по същия документ — не", async () => {
  const x = await doc2("approved"); await x.put(U.mgrK);
  eq([(await x.review(U.trz, { decision: "reject" })).body.reason, (await x.review(U.trz, { decision: "reject", reason: " " })).body.reason, (await x.review(U.trz, { decision: "reject", reason: "x".repeat(301) })).body.reason], ["reason", "reason", "reason"], "без причина / 301 знака");
  eq((await x.review(U.trz, { decision: "може" })).body.reason, "bad_request", "друго решение");
  const a = await x.review(U.trz, { decision: "reject", reason: "Липсва печат" }), l = await call(x.r, U.mgrK, { action: "doc_list", store: "Кърджали", month: "2026-11" });
  eq([a.status, l.body.documents[0].apply_state, l.body.documents[0].reject_reason, x.r.fixes.length, Object.keys(x.r.files).length], [200, "rejected", "Липсва печат", 0, 1], "обектът вижда причината");
  eq((await call(x.r, U.mgrK, { action: "doc_apply", document_id: x.r.docs[0].id, plan: { key: (await docKeyOf(x.r, x.id)).plan, free: [] } })).body.reason, "already_proposed", "решено е");
});

Deno.test("документи 2: doc_list — can_apply и can_review по роля", async () => {
  const x = await doc2("approved"), of = async (w: User) => { const b = (await call(x.r, w, { action: "doc_list", store: "Кърджали", month: "2026-11" })).body; return [b.can_upload, b.can_apply, b.can_review]; };
  eq([await of(U.mgrK), await of(U.admin), await of(x.reg), await of(U.trz), await of(U.admReg)], [[true, true, false], [true, true, true], [false, false, false], [false, false, true], [true, true, true]], "ролите");
});

Deno.test("документи 2: отказан запис маха файла; записан или чужд — не", async () => {
  const r = new MemRepo(), p = (await call(r, U.mgrK, { action: "doc_upload_url", ...docBody(r) })).body.path as string, sh = p.replace(/^[^/]+/, "5a000000-0000-4000-8000-000000000001");
  const reg = async (o: Record<string, unknown>) => (await call(r, U.mgrK, { action: "doc_register", ...docBody(r), path: p, ...o })).body.reason;
  r.files[p] = { size: 10, mime: "application/pdf" };
  eq([await reg({}), !!r.files[p]], ["bad_type", false], "отказ — файлът го няма");
  r.files[sh] = { ...JPG };
  eq([await reg({ path: sh }), !!r.files[sh]], ["bad_path", true], "файл на друг обект — не се пипа");
  r.files[p] = { ...JPG }; await reg({});
  eq([await reg({}), await reg({ doc_type: "x" }), !!r.files[p], r.docs.length], ["already_registered", "bad_request", true, 1], "записан — остава");
});

Deno.test("документи 2: check_only — проверките на save_rows без запис", async () => {
  const x = await doc2("draft"), was = JSON.stringify(x.r.rows), L = x.letters(x.id).slice(); L[1] = "Б";
  const go = (l: string[]) => call(x.r, U.mgrK, { action: "save_rows", store: "Кърджали", month: "2026-11", check_only: true, rows: [{ staff_id: x.id, letters: l }] });
  eq([(await go(L)).body.checked, (await go(L.map(() => "ЙЙ"))).body.reason, JSON.stringify(x.r.rows) === was], [true, "bad_cells", true], "нищо не е записано");
});

Deno.test("документи 2: admin, регионален другаде — предлага и отказва; извън документите правата му са същите", async () => {
  const x = await doc2("approved");
  eq((await x.put(U.admReg)).body.document.apply_state, "pending_trz", "предлага");
  const a = await x.review(U.admReg, { decision: "reject", reason: "Липсва печат" });
  eq([a.status, a.body.document.apply_state], [200, "rejected"], "отказва");
  const day = { store: "Кърджали", month: "2026-11", staff_id: x.id, day: 2, code: "Б", reason: "x" };
  eq((await call(x.r, U.admReg, { action: "fix_set", ...day })).status, 403, "ръчна поправка — както досега");
  const y = await doc2("draft");
  eq((await call(y.r, U.admReg, { action: "save_rows", store: "Кърджали", month: "2026-11", rows: [{ staff_id: y.id, letters: y.letters(y.id) }] })).status, 403, "ръчен запис в чужд обект — както досега");
});

// ── Етап 3 (26.12.2026, сесия grafik-dokumenti-3): „обработен“, броячите, файловете без запис. Екранът — tests/grafik-dokumenti-3.test.js.
Deno.test("документи 3: „обработен“ — само ТРЗ и admin; обектът не трие и не предлага обработен; admin трие", async () => {
  const r = new MemRepo(), ids = await submittedK(r);
  await docPut(r, U.mgrK, { staff_id: ids[0] });
  const id = r.docs[0].id, go = async (w: User, done: unknown) => { const x = await call(r, w, { action: "doc_process", document_id: id, done }); return x.status === 200 ? 200 : x.body.reason; };
  for (const w of [U.mgrK, U.regSh, U.sklK]) eq(await go(w, true), "forbidden_store", w.email);
  eq([await go(U.trz, "true"), !!r.docs[0].processed_at], ["bad_request", false], "done е да / не");
  eq([await go(U.trz, true), await go(U.trz, true), !!r.docs[0].processed_by], [200, "stale", true], "веднъж");
  const del = async (w: User) => { const x = await call(r, w, { action: "doc_delete", document_id: id }); return x.status === 200 ? 200 : x.body.reason; };
  eq([await del(U.mgrK), Object.keys(r.files).length, r.docs.length], ["processed", 1, 1], "обектът не трие");
  eq((await call(r, U.mgrK, { action: "doc_apply", document_id: id, plan: {} })).body.reason, "processed", "и не предлага");
  eq([await go(U.trz, false), r.docs[0].processed_at, r.docs[0].processed_by], [200, null, null], "върнат");
  r.docs[0].apply_state = "pending_trz";
  eq([await go(U.trz, true), await go(U.admin, true), r.docs[0].processed_at], ["pending_trz", "pending_trz", null], "чака ТРЗ — не");
  r.docs[0].apply_state = "rejected";
  eq([await go(U.admin, true), await del(U.admin), r.docs.length], [200, 200, 0], "admin");
  eq([docAudit(r, "grafik_doc_process").filter((e) => e.success).length, docAudit(r, "grafik_doc_unprocess").length, docAudit(r, "grafik_doc_delete").filter((e) => !e.success).length], [2, 1, 1], "одитът");
});

Deno.test("документи 3: „обработен“ в същия миг — триенето и предложението на обекта не минават; паднал файл се казва", async () => {
  const x = await doc2("submitted"), r = x.r; await x.put(U.mgrK, { apply: false });
  const d = r.docs[0], key = (await docKeyOf(r, x.id)).plan, get = r.getDoc.bind(r);
  let n = 0;
  r.getDoc = async (id: string) => { const y = await get(id), c = y ? { ...y } : null; if (!n++) Object.assign(d, { processed_by: "ТРЗ", processed_at: "2026-11-20T08:00:00Z" }); return c; };   // ТРЗ — веднага след първото четене
  const act = (w: User, action: string) => call(r, w, { action, document_id: d.id, plan: { key, free: [] } });
  const a = await act(U.mgrK, "doc_delete");
  eq([a.status, a.body.reason, r.docs.length, Object.keys(r.files).length], [409, "processed", 1, 1], "триене");
  n = 0; d.processed_at = null;
  const y = await act(U.mgrK, "doc_apply");
  eq([y.status, y.body.reason, !!d.processed_at, d.apply_state ?? null], [409, "plan_changed", true, null], "предложение");
  const z = await act(U.admin, "doc_apply");
  eq([z.status, d.apply_state, d.processed_at, docAudit(r, "grafik_doc_unprocess").length], [200, "pending_trz", null, 1], "admin: сваля „обработен“, с одит");
  r.docRemove = async () => { throw new Error("хранилището"); };
  eq([(await act(U.mgrK, "doc_delete")).body.file_left, r.docs.length], [true, 0], "файлът остана");
});

Deno.test("документи 3: файл без запис — само по-стар от денонощие; чистят ТРЗ и admin; записаният остава", async () => {
  const r = new MemRepo(), ids = await submittedK(r);
  await docPut(r, U.mgrK, { staff_id: ids[0] });
  const used = r.docs[0].file_path, base = used.replace(/[^/]+$/, ""), old = base + crypto.randomUUID() + ".pdf", neu = base + crypto.randomUUID() + ".pdf", other = base.replace("2026-11", "2026-10") + crypto.randomUUID() + ".pdf";
  for (const p of [old, neu, other]) r.files[p] = { ...JPG };
  for (const p of [used, old, other]) r.fileAt[p] = "2026-01-01T00:00:00Z";
  const list = async (w: User) => (await call(r, w, { action: "doc_list", store: "Кърджали", month: "2026-11" })).body.orphans;
  eq([await list(U.trz), await list(U.admin), await list(U.mgrK)], [1, 1, undefined], "броят");
  const clean = (w: User) => call(r, w, { action: "doc_orphans_clean", store: "Кърджали", month: "2026-11" });
  eq([(await clean(U.mgrK)).status, !!r.files[old]], [403, true], "обектът — не");
  eq((await clean(U.trz)).body.deleted, 1, "ТРЗ");
  eq([used, old, neu, other].map((p) => !!r.files[p]), [true, false, true, true], "само старият без запис");
  eq(docAudit(r, "grafik_doc_orphans_clean").length, 1, "одит");
});

Deno.test("документи 3: doc_summary — обектите от „Обекти“; ТРЗ само подадените; управител — отказ", async () => {
  const r = new MemRepo(); await submittedK(r);
  const sum = (w: User) => call(r, w, { action: "doc_summary", month: "2026-11" }), names = async (w: User, a: string) => (await call(r, w, { action: a, month: "2026-11" })).body.stores.map((s: { store: string }) => s.store);
  eq(await names(U.admin, "doc_summary"), await names(U.admin, "overview"), "admin");
  eq(await names(U.trz, "doc_summary"), ["Кърджали"], "ТРЗ");
  eq([(await sum(U.mgrK)).status, JSON.stringify((await sum(U.admin)).body).indexOf("full_name")], [403, -1], "управител; без имена");
});

// ── Заплата (27.12.2026, сесия grafik-zaplati-etap-1; решения на Тенчо 24 и 27.12) ──────────────────────
const SAL_NOW = Date.parse("2026-12-27T10:00:00Z") / 1000;
const sr = (staff_id: string, amount: number, valid_from: string, o: Partial<SalaryRow> = {}): SalaryRow =>
  ({ id: nid(), staff_id, amount, valid_from, min_wage: false, status: "confirmed", set_by: "ten.tenev@temax.bg", set_at: "2026-01-01T00:00:00Z", note: null, ...o });
const sal = (r: MemRepo, u: User, body: Record<string, unknown>, now = SAL_NOW) => call(r, u, body, { now });
const NEWP = { short_name: "НОВ", full_name: "Нов Служител Тестов", hired_on: "2026-12-15" };

Deno.test("заплата: текущата за месеца — последният ред до последния ден ВКЛЮЧИТЕЛНО; следващата; при равна дата — по-късният", () => {
  const rows = [sr("a", 900, "2026-01-01"), sr("a", 1000, "2026-11-30"), sr("a", 1200, "2027-01-01"), sr("a", 1300, "2027-01-01", { set_at: "2026-02-01T00:00:00Z" }), sr("a", 1500, "2027-06-01")];
  eq(["2025-12-31", "2026-10-31", "2026-11-30", "2026-12-31", "2027-01-31"].map((e) => salaryAt(rows, e)?.amount ?? null), [null, 900, 1000, 1000, 1300], "по месеци");
  eq([salaryNext(rows, "2026-12-31")?.amount, salaryNext(rows, "2027-01-31")?.amount, salaryNext(rows, "2027-06-30")], [1300, 1500, null], "следващата");
  eq(salaryAt(rows.slice().reverse(), "2027-01-31")?.amount, 1300, "редът на входа не е от значение");
});
Deno.test("заплата: предложението важи, докато няма потвърден ред от същата или по-ранна дата", () => {
  const p = sr("a", 800, "2026-12-15", { status: "proposal" });
  eq(salaryAt([p], "2026-12-31")?.status, "proposal", "само предложение");
  eq(salaryAt([p, sr("a", 850, "2026-12-15")], "2026-12-31")?.amount, 850, "потвърдено на същата дата");
  eq(salaryAt([p, sr("a", 860, "2026-12-01")], "2026-12-31")?.amount, 860, "потвърдено от по-ранна дата");
  eq([salaryAt([p, sr("a", 900, "2027-01-01")], "2026-12-31")?.status, salaryAt([p, sr("a", 900, "2027-01-01")], "2027-01-31")?.amount], ["proposal", 900], "нова сума от следващия месец");
});
Deno.test("заплата: корекции — различните дати на потвърдените в годината, без първата", () => {
  const rows = [sr("a", 900, "2027-01-01"), sr("a", 950, "2027-03-01"), sr("a", 960, "2027-03-01"), sr("a", 990, "2027-05-01", { status: "proposal" }), sr("a", 1000, "2027-12-31"), sr("a", 1100, "2028-01-01")];
  eq([salaryCorrections(rows, "2027"), salaryCorrections(rows, "2028"), salaryCorrections(rows, "2026"), salaryCorrections(rows.slice(0, 1), "2027"), salaryCorrections([], "2027")], [2, 1, 0, 0, 0], "броят");
});
Deno.test("заплата: сума > 0, до 2 знака; „от дата“ — валидна", () => {
  eq([salaryAmount(1234.56), salaryAmount(0.1), salaryAmount(1019.99)], [1234.56, 0.1, 1019.99], "валидни");
  for (const v of [0, -5, 10.123, NaN, Infinity, 1e8, "900", null, undefined]) { let e = ""; try { salaryAmount(v); } catch (x) { e = (x as HttpError).reason; } eq(e, "salary_amount", "отказ: " + v); }
  eq(salaryDate("2028-02-29"), "2028-02-29", "високосна");
  for (const v of ["2027-02-29", "2027-13-01", "01.01.2027", "0227-01-01", "", null, 5]) { let e = ""; try { salaryDate(v); } catch (x) { e = (x as HttpError).reason; } eq(e, "salary_date", "отказ: " + v); }
});
Deno.test("заплата: salary_list — кой вижда", async () => {
  const r = new MemRepo(), a = kStaff(r)[0], sh = kStaff(r, "Шумен")[0];
  r.salaries.push(sr(a, 4321.09, "2026-05-01", { note: "тайна" }), sr(sh, 7654.09, "2026-05-01"));
  const st = async (u: User, store: string) => { const x = await sal(r, u, { action: "salary_list", store }); if (x.status !== 200) assert(!/4321|7654/.test(JSON.stringify(x.body)), "отказът — без сума"); return x.status; };
  eq([await st(U.admin, "Кърджали"), await st(U.trz, "Кърджали"), await st(U.mgrK, "Кърджали"), await st(U.regSh, "Шумен"), await st(U.admReg, "Шумен")], [200, 200, 200, 200, 200], "виждат");
  eq([await st(U.mgrK, "Шумен"), await st(U.sklK, "Кърджали"), await st(U.regSh, "Кърджали"), await st(U.admReg, "Кърджали")], [403, 403, 403, 403], "не виждат: чужд обект, обект без can_edit, регионален извън своите (и admin)");
  r.access = r.access.map((x) => x.email === U.sklK.email ? { ...x, list: "view" as const } : x);
  eq(await st(U.sklK, "Кърджали"), 403, "„преглед“ — не");
  const l = (await sal(r, U.mgrK, { action: "salary_list", store: "Кърджали" })).body, me = l.staff.filter((x: { id: string }) => x.id === a)[0];
  eq([me.current.amount, me.current.status, me.next, me.corrections, me.history.length, me.history[0].set_by, me.can_propose, l.can_set, l.year], [4321.09, "confirmed", null, 0, 1, "Тенчо Тенев", false, false, "2026"], "съдържанието");
  assert(r.gaudits.some((e) => e.event === "grafik_view_salary" && e.user_email === U.mgrK.email), "четенето — в одита");
});
Deno.test("заплата: salary_set — само admin; нов ред, старият остава; одитът само в grafik_audit", async () => {
  const r = new MemRepo(), a = kStaff(r)[0];
  r.salaries.push(sr(a, 900, "2026-05-01"));
  const body = { action: "salary_set", store: "Кърджали", staff_id: a, amount: 4321.09, valid_from: "2027-01-01", min_wage: true, note: " по заповед " };
  for (const u of [U.mgrK, U.trz, U.sklK, U.regSh, U.admReg]) eq((await sal(r, u, body)).status, 403, "не сменя: " + u.email);
  eq(r.salaries.length, 1, "нищо не е записано");
  eq((await sal(r, U.admin, body)).status, 200, "admin");
  eq([r.salaries.length, r.salaries[0].amount], [2, 900], "нов ред, старият непокътнат");
  const n = r.salaries[1];
  eq([n.amount, n.valid_from, n.min_wage, n.status, n.set_by, n.note], [4321.09, "2027-01-01", true, "confirmed", U.admin.email, "по заповед"], "редът");
  const x = (await sal(r, U.admin, { action: "salary_list", store: "Кърджали" })).body.staff.filter((z: { id: string }) => z.id === a)[0];
  eq([x.current.amount, x.next.amount], [900, 4321.09], "до 1-ви — старата, следващата се вижда");
  assert(!/4321|salary/.test(JSON.stringify(r.audits)), "audit_log — нищо за заплатата");
  eq((r.gaudits.filter((e) => e.event === "grafik_salary_set")[0].details as { was: { amount: number } }).was.amount, 900, "grafik_audit — с предишната");
  for (const [k, v, why] of [["amount", 0, "salary_amount"], ["amount", 1.234, "salary_amount"], ["valid_from", "2027-02-30", "salary_date"]]) eq((await sal(r, U.admin, { ...body, [k as string]: v })).body.reason, why, "отказ " + k);
  eq((await sal(r, U.admin, { ...body, staff_id: "00000000-0000-4000-8000-999999999999" })).status, 404, "няма такъв");
  eq(r.salaries.length, 2, "отказаните не пишат");
});
Deno.test("заплата: „➕ Нов служител“ — управителят и регионалният предлагат, admin записва потвърдена; после отказ", async () => {
  const r = new MemRepo();
  const mk = (u: User, store: string, short: string, extra: Record<string, unknown> = {}) => sal(r, u, { action: "staff_save", store, fields: { ...NEWP, short_name: short }, salary: { amount: 933.5, min_wage: true }, ...extra });
  const m = await mk(U.mgrK, "Кърджали", "М1"), g = await mk(U.regSh, "Шумен", "Р1"), ad = await mk(U.admin, "Кърджали", "А1");
  eq([m.status, m.body.salary_error, g.status, ad.status], [200, false, 200, 200], "записани");
  eq(r.salaries.map((x) => [x.status, x.amount, x.min_wage, x.valid_from]), [["proposal", 933.5, true, "2026-12-15"], ["proposal", 933.5, true, "2026-12-15"], ["confirmed", 933.5, true, "2026-12-15"]], "статус и „Назначен на“");
  assert(!/933/.test(JSON.stringify(r.audits)) && !/933/.test(JSON.stringify(m.body)), "сумата не е в audit_log и в отговора");
  const id = m.body.staff.id;
  eq((await sal(r, U.mgrK, { action: "salary_set", staff_id: id, amount: 1, valid_from: "2027-01-01" })).status, 403, "управителят — после не сменя");
  eq((await sal(r, U.mgrK, { action: "salary_propose", staff_id: id, amount: 1 })).status, 403, "…нито с второ предложение");
  eq((await sal(r, U.mgrK, { action: "staff_save", store: "Кърджали", id, fields: { note: "х" }, salary: { amount: 1 } })).status, 403, "…нито през редакцията");
  eq((await sal(r, U.mgrK, { action: "staff_save", store: "Кърджали", id, fields: { salary: 5 } })).status, 400, "…нито като поле на служителя");
  eq(r.salaries.length, 3, "нищо ново");
  await sal(r, U.admin, { action: "salary_set", staff_id: id, amount: 933.5, valid_from: "2026-12-15", min_wage: true });
  const x = (await sal(r, U.mgrK, { action: "salary_list", store: "Кърджали" })).body.staff.filter((z: { id: string }) => z.id === id)[0];
  eq([x.current.status, x.corrections, x.history.map((h: { status: string }) => h.status)], ["confirmed", 0, ["confirmed", "proposal"]], "потвърдено; предложението остава в историята");
  const n0 = r.staff.length;
  eq((await mk(U.mgrK, "Кърджали", "М2", { salary: { amount: 0 } })).body.reason, "salary_amount", "невалидна сума");
  eq(r.staff.length, n0, "…и човекът не е записан");
  const no = await sal(r, U.mgrK, { action: "staff_save", store: "Кърджали", fields: { short_name: "БЕЗ", full_name: "Без Дата Тестов" }, salary: { amount: 900 } });
  eq([no.status, r.salaries[r.salaries.length - 1].valid_from], [200, "2026-12-01"], "без „Назначен на“ → 1-во число на текущия месец");
});
Deno.test("заплата: записът на предложението пада → salary_error; повторен опит — само създателят, до 24 ч., докато няма ред", async () => {
  const r = new MemRepo(); r.salFail = true;
  const m = await sal(r, U.mgrK, { action: "staff_save", store: "Кърджали", fields: NEWP, salary: { amount: 900 } });
  eq([m.status, m.body.salary_error, r.salaries.length], [200, true, 0], "казва, че заплатата не е записана");
  r.salFail = false;
  const p = r.staff.filter((s) => s.id === m.body.staff.id)[0]; p.created_at = new Date(SAL_NOW * 1000).toISOString();
  const tr = (u: User, at = SAL_NOW) => sal(r, u, { action: "salary_propose", staff_id: p.id, amount: 900 }, at);
  const flag = async (at: number) => (await sal(r, U.mgrK, { action: "salary_list", store: "Кърджали" }, at)).body.staff.filter((z: { id: string }) => z.id === p.id)[0].can_propose;
  eq([await flag(SAL_NOW), await flag(SAL_NOW + SALARY_RETRY_SECONDS + 1)], [true, false], "флагът за бутона");
  eq((await tr(U.mgrK, SAL_NOW + SALARY_RETRY_SECONDS + 1)).status, 403, "след 24 ч. — не");
  eq((await tr(U.trz)).status, 404, "ТРЗ — не");
  p.created_by = "drug@temax.bg"; eq((await tr(U.mgrK)).status, 403, "чужд запис — не"); p.created_by = U.mgrK.email;
  eq((await tr(U.mgrK, SAL_NOW + SALARY_RETRY_SECONDS)).status, 200, "създателят, на границата");
  eq([r.salaries.length, r.salaries[0].status, r.salaries[0].valid_from], [1, "proposal", "2026-12-15"], "предложение");
  eq((await tr(U.mgrK)).status, 403, "втори път — не");
});
Deno.test("заплата: ТРЗ — персоналът само за четене; преместването носи историята; отчетът — за месеца; никъде другаде", async () => {
  const r = new MemRepo(), [a, c] = kStaff(r);
  r.staff.filter((s) => s.id === a)[0].note = "лична бележка";
  const t = (await sal(r, U.trz, { action: "staff_list", store: "Кърджали" })).body;
  eq([t.staff.length, Array.isArray(t.sectors), /лична бележка/.test(JSON.stringify(t))], [2, true, false], "ТРЗ: хора и сектори, без бележката");
  r.salaries.push(sr(a, 4321.09, "2026-01-01"), sr(a, 4999.09, "2026-12-31", { min_wage: true }), sr(c, 4555.09, "2026-12-01", { status: "proposal" }));
  const rep = async (month: string) => (await sal(r, U.trz, { action: "report_people", month })).body.salary;
  eq(await rep("2026-11"), { [a]: { amount: 4321.09, min_wage: false, status: "confirmed" } }, "ноември");
  eq(await rep("2026-12"), { [a]: { amount: 4999.09, min_wage: true, status: "confirmed" }, [c]: { amount: 4555.09, min_wage: false, status: "proposal" } }, "декември: и от 31-ви");
  eq([(await sal(r, U.mgrK, { action: "report_people", month: "2026-12" })).status, (await sal(r, U.regSh, { action: "report_people", month: "2026-12" })).status], [403, 403], "отчетът — само admin и ТРЗ");
  for (const b of [{ action: "staff_list", store: "Кърджали" }, { action: "load_month", store: "Кърджали", month: "2026-12", prev: true }, { action: "overview", month: "2026-12" }, { action: "egn_list", store: "Кърджали" }]) {
    const x = await sal(r, U.admin, b); eq([x.status, /4321|4999|4555|salary/.test(JSON.stringify(x.body))], [200, false], b.action + " — без заплата");
  }
  const mv = await sal(r, U.admin, { action: "staff_move", id: a, to_store: "Шумен", date: "2027-01-10" });
  eq([mv.status, mv.body.salary_error, r.salaries.filter((x) => x.staff_id === mv.body.staff.id).map((x) => [x.amount, x.valid_from, x.set_at])], [200, false, [[4321.09, "2026-01-01", "2026-01-01T00:00:00Z"], [4999.09, "2026-12-31", "2026-01-01T00:00:00Z"]]], "историята е и на новия запис");
  eq(r.salaries.filter((x) => x.staff_id === a).length, 2, "старата остава");
  assert(!/4321|4999/.test(JSON.stringify(r.audits)), "audit_log — без суми");
  assert((STAFF_FIELDS as readonly string[]).every((f) => !/salary|amount/.test(f)), "не е поле на служителя");
});
Deno.test("заплата: salary_list — валидната за ИЗБРАНИЯ месец, бъдещата под нея; без month — текущият", async () => {
  const r = new MemRepo(), a = kStaff(r)[0];
  r.salaries.push(sr(a, 900, "2026-10-01"), sr(a, 950, "2026-11-30"), sr(a, 1100, "2027-01-01"));
  const at = async (month?: string) => { const b = (await sal(r, U.admin, { action: "salary_list", store: "Кърджали", ...(month ? { month } : {}) })).body, x = b.staff.filter((z: { id: string }) => z.id === a)[0]; return [b.month, x.current?.amount ?? null, x.next?.amount ?? null, b.year, x.corrections]; };
  eq(await at("2026-09"), ["2026-09-01", null, 900, "2026", 1], "преди първата");
  eq(await at("2026-10"), ["2026-10-01", 900, 950, "2026", 1], "октомври");
  eq(await at("2026-11"), ["2026-11-01", 950, 1100, "2026", 1], "ноември — и от последния ден");
  eq(await at("2027-01"), ["2027-01-01", 1100, null, "2027", 1], "януари");
  eq(await at(), ["2026-12-01", 950, 1100, "2026", 1], "без month — декември");
  eq((await sal(r, U.admin, { action: "salary_list", store: "Кърджали", month: "2026-13" })).status, 400, "невалиден месец");
});

// ── Бонуси по месец (27.12.2026, сесия grafik-bonusi-etap-2; решения на Тенчо 24 и 27.12) ────────────────────
const BMON = "2026-11-01", DEC5 = Date.parse("2026-12-05T10:00:00Z") / 1000;
const LAST = Date.parse("2026-12-06T21:59:59Z") / 1000, LATE = LAST + 1;   // 06.12 23:59:59 / 07.12 00:00 по София (зимно, UTC+2)
const br = (staff_id: string, amount: number, status: BonusStatus, o: Partial<BonusRow> = {}): BonusRow => ({ id: nid(), staff_id, month: BMON, amount, reason: "причина " + amount, status,
  proposed_by: status === "granted" ? null : U.mgrK.email, proposed_at: status === "granted" ? null : "2026-12-01T08:00:00Z", decided_by: status === "proposed" ? null : U.admin.email,
  decided_at: status === "proposed" ? null : "2026-12-02T08:00:00Z", decide_note: status === "rejected" ? "не" : null, ...o });
const bprop = (staff_id: string, o: Record<string, unknown> = {}) => ({ action: "bonus_propose", staff_id, month: "2026-11", amount: 150.5, reason: " за инвентаризацията ", ...o });

Deno.test("бонус: срокът — настройката, следващият месец (и през годината), границата 6-то 23:59 / 7-мо 00:00 по София, зима и лято", () => {
  eq(["6", " 10 ", null, "", "0", "29", "6.5", "шест", "-1"].map(bonusDay), [6, 10, 6, 6, 6, 6, 6, 6, 6], "повредена настройка → 6");
  eq([bonusDeadline("2026-11-01", 6), bonusDeadline("2026-12-01", 6), bonusDeadline("2026-08-01", 12)], ["2026-12-06", "2027-01-06", "2026-09-12"], "до кога");
  const at = (iso: string) => Date.parse(iso) / 1000;
  eq([bonusOpen(BMON, 6, LAST), bonusOpen(BMON, 6, LATE)], [true, false], "зима");
  eq([bonusOpen("2026-06-01", 6, at("2026-07-06T20:59:59Z")), bonusOpen("2026-06-01", 6, at("2026-07-06T21:00:00Z"))], [true, false], "лято (UTC+3)");
  eq([bonusOpen("2026-12-01", 6, at("2027-01-06T21:59:59Z")), bonusOpen("2026-12-01", 6, at("2027-01-06T22:00:00Z"))], [true, false], "декември → януари");
});
Deno.test("бонус: сборът — приети + начислени; чакащите отделно; отказани и оттеглени — никъде; без грешка от закръгляне", () => {
  eq(bonusTotals([br("a", 0.1, "accepted"), br("a", 0.2, "granted"), br("a", 40, "proposed"), br("a", 500, "rejected"), br("a", 700, "withdrawn")]),
    { sum: 0.3, pending: 40, reason: "причина 0.1; причина 0.2; чака: причина 40" }, "сборът");
  eq(bonusTotals([]), { sum: 0, pending: 0, reason: "" }, "празно");
});
Deno.test("бонус: предлагат управителят и регионалният за своите обекти, до срока; ТРЗ, admin, склад и чужд обект — не", async () => {
  const r = new MemRepo(), a = kStaff(r)[0], sh = kStaff(r, "Шумен")[0];
  const go = async (u: User, id: string, now = DEC5, o = {}) => { const x = await sal(r, u, bprop(id, o), now); return x.status === 200 ? 200 : x.status + " " + x.body.reason; };
  eq([await go(U.mgrK, a), await go(U.regSh, sh), await go(U.admReg, sh)], [200, 200, 200], "предлагат");
  const n = r.bonuses[0];
  eq([n.month, n.amount, n.reason, n.status, n.proposed_by, n.decided_by, n.decided_at], [BMON, 150.5, "за инвентаризацията", "proposed", U.mgrK.email, null, null], "редът");
  eq([await go(U.mgrK, sh), await go(U.regSh, a), await go(U.admReg, a)], ["404 not_found", "404 not_found", "404 not_found"], "чужд обект — нищо");
  eq([await go(U.trz, a), await go(U.sklK, a), await go(U.admin, a)], ["403 forbidden", "403 forbidden", "403 forbidden"], "ТРЗ, склад, admin (той начислява)");
  eq(r.bonuses.length, 3, "отказаните не пишат");
  eq([await go(U.mgrK, a, LAST), await go(U.mgrK, a, LATE)], [200, "403 bonus_late"], "6-то 23:59:59 — да; 7-мо 00:00 — не");
  r.bonusDayV = "10"; eq(await go(U.mgrK, a, LATE), 200, "денят е настройка"); r.bonusDayV = "6";
  eq([await go(U.mgrK, a, DEC5, { month: "2026-12" }), await go(U.mgrK, a, DEC5, { month: "2027-01" }), await go(U.mgrK, a, DEC5, { month: "2026-10" })], [200, "400 bonus_future", "403 bonus_late"], "текущ — да; бъдещ и стар — не");
  for (const [o, why] of [[{ amount: 0 }, "bonus_amount"], [{ amount: 1.234 }, "bonus_amount"], [{ amount: "5" }, "bonus_amount"], [{ reason: "  " }, "bonus_reason"], [{ reason: undefined }, "bonus_reason"], [{ reason: "х".repeat(501) }, "bonus_reason"], [{ month: "2026-11-01" }, "bad_request"]] as [Record<string, unknown>, string][]) eq(await go(U.mgrK, a, DEC5, o), "400 " + why, JSON.stringify(o).slice(0, 40));
  r.staff.filter((s) => s.id === a)[0].left_on = "2026-10-31"; eq(await go(U.mgrK, a), "400 bonus_not_in_month", "напуснал преди месеца");
  r.staff.filter((s) => s.id === a)[0].left_on = "2026-11-01"; eq(await go(U.mgrK, a), 200, "напуснал в месеца");
});
Deno.test("бонус: admin решава и начислява, без срок; отказът — с причина; приет / начислен се отказва и се начислява верният", async () => {
  const r = new MemRepo(), a = kStaff(r)[0], FAR = Date.parse("2027-03-01T10:00:00Z") / 1000;
  r.bonuses.push(br(a, 100, "proposed"), br(a, 200, "proposed"));
  const [p, q] = r.bonuses, dec = async (u: User, id: string, decision: string, note?: string) => { const x = await sal(r, u, { action: "bonus_decide", id, decision, note }, FAR); return x.status === 200 ? x.body.bonus.status : x.status + " " + x.body.reason; };
  for (const u of [U.mgrK, U.regSh, U.admReg, U.trz, U.sklK]) {
    eq([await dec(u, p.id, "accept"), await dec(u, p.id, "reject", "х")], ["403 forbidden", "403 forbidden"], "не решава: " + u.email);
    eq((await sal(r, u, { ...bprop(a), action: "bonus_grant" })).status, 403, "не начислява: " + u.email);
  }
  eq([r.bonuses.length, p.status, q.status], [2, "proposed", "proposed"], "нищо не е сменено");
  eq([await dec(U.admin, q.id, "reject"), await dec(U.admin, q.id, "reject", "  "), await dec(U.admin, q.id, "друго")], ["400 bonus_note", "400 bonus_note", "400 bad_request"], "без причина");
  eq([await dec(U.admin, p.id, "accept"), await dec(U.admin, q.id, "reject", " извън бюджета ")], ["accepted", "rejected"], "решени");
  eq([p.decided_by, p.decide_note, q.decide_note, q.proposed_by], [U.admin.email, null, "извън бюджета", U.mgrK.email], "кой и защо");
  eq([await dec(U.admin, p.id, "accept"), await dec(U.admin, q.id, "accept"), await dec(U.admin, q.id, "reject", "пак")], ["409 bonus_changed", "409 bonus_changed", "409 bonus_changed"], "вече решени");
  eq((await sal(r, U.admin, { ...bprop(a, { amount: 999 }), action: "bonus_grant" }, FAR)).body.bonus.status, "granted", "начислен, след срока");
  const g = r.bonuses[2]; eq([g.proposed_by, g.proposed_at, g.decided_by], [null, null, U.admin.email], "без предложил");
  eq([await dec(U.admin, g.id, "reject", "грешна сума"), await dec(U.admin, p.id, "reject", "грешна сума")], ["rejected", "rejected"], "корекция: и начислен, и приет");
  await sal(r, U.admin, { ...bprop(a, { amount: 99 }), action: "bonus_grant" }, FAR);
  eq([bonusTotals(r.bonuses).sum, r.bonuses.length], [99, 4], "остава верният; нищо не е изтрито");
  eq(r.gaudits.filter((e) => /^grafik_bonus_/.test(e.event)).map((e) => [e.event, e.month, (e.details as { was?: string }).was ?? null]), [["grafik_bonus_accept", "2026-11", "proposed"], ["grafik_bonus_reject", "2026-11", "proposed"], ["grafik_bonus_grant", "2026-11", null],
    ["grafik_bonus_reject", "2026-11", "granted"], ["grafik_bonus_reject", "2026-11", "accepted"], ["grafik_bonus_grant", "2026-11", null]], "grafik_audit");
  assert(!/bonus|инвентаризацията/.test(JSON.stringify(r.audits)), "audit_log — нищо");
  eq(await dec(U.admin, "00000000-0000-4000-8000-999999999999", "accept"), "404 not_found", "няма такъв");
});
Deno.test("бонус: оттегля само предложилият, докато чака и до срока; едновременно решение → 409", async () => {
  const r = new MemRepo(), a = kStaff(r)[0], sh = kStaff(r, "Шумен")[0];
  r.bonuses.push(br(a, 10, "proposed"), br(a, 20, "proposed", { proposed_by: "drug@temax.bg" }), br(a, 30, "accepted"), br(sh, 40, "proposed"), br(a, 50, "proposed"));
  const go = async (u: User, i: number, now = DEC5) => { const x = await sal(r, u, { action: "bonus_withdraw", id: r.bonuses[i].id }, now); return x.status === 200 ? x.body.bonus.status : x.status + " " + x.body.reason; };
  eq([await go(U.mgrK, 1), await go(U.mgrK, 2), await go(U.mgrK, 3), await go(U.admin, 0), await go(U.trz, 0), await go(U.mgrK, 0, LATE)], ["403 forbidden", "409 bonus_changed", "404 not_found", "403 forbidden", "404 not_found", "403 bonus_late"], "отказите");
  eq([await go(U.mgrK, 0, LAST), r.bonuses[0].decided_by, r.bonuses.length], ["withdrawn", U.mgrK.email, 5], "оттеглено, без триене");
  r.bonusRace = "accepted"; eq(await go(U.mgrK, 4), "409 bonus_changed", "admin е приел междувременно"); r.bonusRace = null;
  eq(r.bonuses[4].status, "accepted", "приетият остава приет");
});
Deno.test("бонус: bonus_list — кой вижда; само своят обект и месец; флаговете; преместеният — на стария запис", async () => {
  const r = new MemRepo(), [a, c] = kStaff(r), sh = kStaff(r, "Шумен")[0];
  r.bonuses.push(br(a, 11.11, "proposed"), br(a, 22.22, "accepted"), br(a, 33.33, "rejected", { decide_note: "без основание" }), br(a, 44.44, "granted", { month: "2026-10-01" }), br(sh, 7654.09, "granted"));
  const li = (u: User, store = "Кърджали", now = DEC5, month = "2026-11") => sal(r, u, { action: "bonus_list", store, month }, now);
  const st = async (u: User, store: string) => { const x = await li(u, store); if (x.status !== 200) assert(!/22|7654/.test(JSON.stringify(x.body)), "отказът — без сума"); return x.status; };
  eq([await st(U.admin, "Кърджали"), await st(U.trz, "Кърджали"), await st(U.mgrK, "Кърджали"), await st(U.regSh, "Шумен"), await st(U.admReg, "Шумен")], [200, 200, 200, 200, 200], "виждат");
  eq([await st(U.mgrK, "Шумен"), await st(U.sklK, "Кърджали"), await st(U.regSh, "Кърджали"), await st(U.admReg, "Кърджали")], [403, 403, 403, 403], "не виждат");
  const b = (await li(U.mgrK)).body, me = b.staff.filter((x: { id: string }) => x.id === a)[0];
  eq([b.day, b.open, b.future, b.can_decide, b.can_propose, me.sum, me.pending, me.items.length], [6, true, false, false, true, 22.22, 11.11, 3], "за месеца");
  eq(me.items.map((x: { status: string; can_withdraw: boolean; decide_note: string | null }) => [x.status, x.can_withdraw, x.decide_note]), [["proposed", true, null], ["accepted", false, null], ["rejected", false, "без основание"]], "статусите, с причината");
  eq(b.staff.filter((x: { id: string }) => x.id === c)[0].items, [], "без бонуси");
  assert(!/7654/.test(JSON.stringify(b)), "чуждият обект — не");
  const late = (await li(U.mgrK, "Кърджали", LATE)).body; eq([late.open, late.staff.filter((x: { id: string }) => x.id === a)[0].items[0].can_withdraw], [false, false], "след срока");
  const t = (await li(U.trz)).body, ad = (await li(U.admin)).body; eq([t.can_decide, t.can_propose, ad.can_decide, ad.can_propose], [false, false, true, false], "ТРЗ само вижда");
  eq((await li(U.mgrK, "Кърджали", DEC5, "2027-01")).body.future, true, "бъдещ месец");
  assert(r.gaudits.some((e) => e.event === "grafik_view_bonus" && e.user_email === U.mgrK.email), "четенето — в одита");
  const mv = await sal(r, U.admin, { action: "staff_move", id: a, to_store: "Шумен", date: "2026-11-20" });
  eq([mv.status, r.bonuses.filter((x) => x.staff_id === a).length, r.bonuses.filter((x) => x.staff_id === mv.body.staff.id).length], [200, 4, 0], "преместването не пипа бонусите");
});
Deno.test("бонус: отчетът по хора — приети + начислени, чакащи, основание; човек извън снимката — в bonus_extra; никъде другаде", async () => {
  const r = new MemRepo(); await submittedK(r); const [a, c] = kStaff(r), cur = r.staff.filter((s) => s.id === a)[0];
  const neu = { ...cur, id: nid(), short_name: "СЛЕД", full_name: "Добавен След Подаването", hired_on: "2026-11-10" }; r.staff.push(neu);
  r.bonuses.push(br(a, 1111.11, "accepted"), br(a, 2222.22, "proposed"), br(c, 3333.33, "rejected"), br(c, 3334.33, "withdrawn"), br(neu.id, 4444.44, "granted"), br(a, 5555.55, "granted", { month: "2026-10-01" }));
  r.salaries.push(sr(neu.id, 6666.66, "2026-11-10"));
  const rep = (await sal(r, U.trz, { action: "report_people", month: "2026-11" }, DEC5)).body;
  eq(rep.bonus, { [a]: { sum: 1111.11, pending: 2222.22, reason: "причина 1111.11; чака: причина 2222.22" }, [neu.id]: { sum: 4444.44, pending: 0, reason: "причина 4444.44" } }, "по хора");
  eq([rep.bonus_extra.map((x: { staff_id: string; store: string; full_name: string }) => [x.staff_id, x.store, x.full_name]), rep.salary[neu.id].amount], [[[neu.id, "Кърджали", "Добавен След Подаването"]], 6666.66], "извън снимката — и със заплатата");
  eq((await sal(r, U.mgrK, { action: "report_people", month: "2026-11" }, DEC5)).status, 403, "управителят — не");
  for (const b of [{ action: "staff_list", store: "Кърджали" }, { action: "load_month", store: "Кърджали", month: "2026-11", prev: true }, { action: "overview", month: "2026-11" }, { action: "egn_list", store: "Кърджали" }, { action: "salary_list", store: "Кърджали", month: "2026-11" }, { action: "changes_list", store: "Кърджали", month: "2026-11" }]) {
    const x = await sal(r, U.admin, b, DEC5); assert(!/1111|2222|3333|4444|bonus/.test(JSON.stringify(x.body)), b.action + " — без бонуси");
  }
});

// ── Напуснал / назначен в подаден месец (решение на Тенчо 29.12.2026, сесия grafik-napuskane-popravka) ──
Deno.test("напускане: ТРЗ слага / маха само left_on; всичко друго — 403; одит; двата договора", async () => {
  const r = new MemRepo();
  const [a, b] = await submittedK(r), S = (id: string) => r.staff.filter((s) => s.id === id)[0];
  const save = (u: unknown, fields: Record<string, unknown>, x: Record<string, unknown> = {}) => call(r, u as typeof U.trz, { action: "staff_save", store: "Кърджали", id: a, fields, ...x });
  const snap = JSON.stringify(r.months[0].snapshot), st = r.months[0].status;
  const ok1 = await save(U.trz, { left_on: "2026-11-15" });
  eq([ok1.status, S(a).left_on, S(a).updated_by], [200, "2026-11-15", U.trz.email.toLowerCase()], "ТРЗ — датата, и в подаден месец");
  eq([JSON.stringify(r.months[0].snapshot) === snap, r.months[0].status], [true, st], "снимката и статусът не са пипнати");
  eq(r.gaudits.filter((e) => e.event === "grafik_staff_update").length, 1, "одит");
  const was = JSON.stringify(S(a));
  for (const f of [{ hired_on: "2026-11-02" }, { full_name: "Друг" }, { left_on: "2026-11-16", note: "x" }, { hours_per_day: 4 }, { left_on: "2026-11-16", hired_on: null }, { not_in_store_hours: false }]) {
    const x = await save(U.trz, f); eq([x.status, x.body.reason], [403, "readonly"], "ТРЗ — не: " + JSON.stringify(f));
  }
  eq((await save(U.trz, { left_on: "2026-11-16" }, { id: undefined })).status, 403, "ТРЗ — не нов служител");
  eq((await save(U.trz, { left_on: "2026-11-16" }, { salary: { amount: 1000 } })).status, 403, "ТРЗ — не заплата");
  for (const d of ["2026-13-01", "2026-02-30", "15.11.2026", 5]) eq((await save(U.trz, { left_on: d })).status, 400, "невалидна дата: " + d);
  eq(JSON.stringify(S(a)), was, "нито един отказ не е записал нищо");
  S(a).hired_on = "2026-11-10"; eq((await save(U.trz, { left_on: "2026-11-05" })).status, 400, "преди назначаването"); S(a).hired_on = null;
  eq((await call(r, U.trz, { action: "staff_save", store: "Шумен", id: a, fields: { left_on: "2026-11-05" } })).status, 404, "през друг обект");
  eq([(await save(U.trz, { left_on: "" })).status, S(a).left_on], [200, null], "празно — маха датата");
  const pid = nid(); Object.assign(S(a), { pair_id: pid, pair_part: 1 }); Object.assign(S(b), { pair_id: pid, pair_part: 2 });
  await save(U.trz, { left_on: "2026-11-15" }); eq([S(a).left_on, S(b).left_on], ["2026-11-15", "2026-11-15"], "и за втория договор");
  eq((await save(U.mgrK, { left_on: null, note: "x" })).status, 200, "управителят — както досега");
  eq((await save(U.sklK, { left_on: "2026-11-15" })).body.reason, "readonly", "роля view — не");
});

Deno.test("напускане: report_people носи датите и буквите; върнат месец и „Днес“ — с днешната дата", async () => {
  const r = new MemRepo();
  const [a] = await submittedK(r), S = r.staff.filter((s) => s.id === a)[0];
  const rep = async (u = U.admin) => (await call(r, u, { action: "report_people", month: "2026-11" })).body.stores.filter((x: { store: string }) => x.store === "Кърджали")[0];
  let k = await rep(); eq([k.emp, k.letters], [{}, {}], "без дати — празно, както досега");
  S.left_on = "2026-11-30"; eq((await rep()).emp, {}, "последният ден на месеца — не");
  S.left_on = "2026-11-15"; k = await rep();
  eq([Object.keys(k.emp), k.emp[a].left_on, (k.letters[a] || []).length > 0], [[a], "2026-11-15", true], "датата и буквите");
  const day = await call(r, U.mgrK, { action: "daily_get", store: "Кърджали", month: "2026-11", date: "2026-11-04" });
  eq(day.status, 200, "„Днес“ се отваря");
  {
    const row = day.body.norm_ctx.rows.filter((x: { staff_id: string }) => x.staff_id === a)[0];
    eq([(row.codes as string[]).slice(15).every((c) => !c), (row.codes as string[]).slice(0, 15).some((c) => !!c)], [true, true], "„Днес“: след датата — без кодове, преди нея — както е");
  }
  S.left_on = null;
  await call(r, U.admin, { action: "approve_regional", store: "Кърджали", month: "2026-11" });
  eq((await call(r, U.trz, { action: "return", store: "Кърджали", month: "2026-11", comment: "моля" })).status, 200, "върнат");
  S.left_on = "2026-11-15"; S.full_name = "Сменен След Връщането";
  const lm = (await call(r, U.trz, { action: "load_month", store: "Кърджали", month: "2026-11" })).body.staff.filter((x: { id: string }) => x.id === a)[0];
  eq([lm.left_on, lm.full_name !== "Сменен След Връщането"], ["2026-11-15", true], "ТРЗ: датата — днешната, другото — както е подадено");
});

// ── „✏️ Корекция“ на одобрен месец (решения на Тенчо 29 и 30.12.2026: без одобрение от ТРЗ) ──────────────
// Днес = 10.11.2026 → отключени са дните от 11-и. a — „П“ в делниците; 12-и (чт) → почивка, 14-и (сб) → работен: нормата остава.
type CE = { computeMonth: (s: unknown, ym: string, rows: unknown[], prev: null, o: unknown) => { rows: ({ staff: Staff; codes: string[] } & Record<string, unknown>)[] }; frozenFor: (o: unknown) => Record<string, Record<number, string>> };
async function corrReady() {
  const w = await wfReady(), { r, m, ids } = w;
  nRegs(r);
  const K = { store: "Кърджали", month: "2026-11" }, now = dayClock("2026-11", 10);
  const act = (who: User, action: string, f: Record<string, unknown> = {}, day = 0) => call(r, who, { action, ...K, ...f }, { now: day ? dayClock("2026-11", day) : now });
  const put = (who: User, id: string, cells: Record<number, string>, day = 0, f: Record<string, unknown> = {}) => {
    const a = w.letters(id).slice(); Object.keys(cells).forEach((d) => { a[+d - 1] = cells[+d]; });
    return act(who, "save_rows", { correction: true, rows: [{ staff_id: id, letters: a }], ...f }, day);
  };
  // Снимката, както я смята браузърът: новите дни от буквите, преди from — замразени.
  const shot = async () => {
    const E = GrafikEngine as unknown as CE, c = m.correction as Correction, setup = resolveSetup(await r.setupRaw("Кърджали"), "2026-11-01", "2026-11-30");
    const staff = r.staff.filter((s) => s.store_name === "Кърджали"), after: Record<string, unknown> = {};
    r.rows.forEach((x) => { after[x.staff_id] = { letters: x.letters, locked: x.locked || {} }; });
    const frozen = E.frozenFor({ setup, ym: "2026-11", from: c.from, staff, before: c.base, after, snapshot: m.snapshot });
    const calc = E.computeMonth(setup, "2026-11", staff.map((s) => ({ staff: s, ...(after[s.id] as object || { letters: [], locked: {} }) })), null, { frozen });
    return { season: "З1", hours_fill: true, rows: calc.rows.map((x) => ({ staff_id: x.staff.id, codes: x.codes.slice(0, 30), official: x.official, target: x.target, diff: x.diff, norm: x.norm, hours_per_day: 8, trz_rules: true, trz_days: true, regime_shifts: true })) };
  };
  const vers = () => Object.fromEntries(r.rows.map((x) => [x.staff_id, x.updated_at]));
  const submit = async (who: User = U.mgrK, day = 0) => act(who, "correction_submit", { snapshot: await shot(), versions: vers() }, day);
  const swap = async () => { eq((await act(U.mgrK, "correction_open")).status, 200, "започната"); eq((await put(U.mgrK, ids[0], { 12: "", 14: "П" })).status, 200, "смяната"); };
  return { ...w, vers, act, put, shot, submit, swap };
}

Deno.test("корекция: започва се само на одобрен месец, с право да пише и докато има ден след днешния", async () => {
  const { r, m, ids, act } = await corrReady();
  eq((await act(U.trz, "correction_open")).status, 403, "ТРЗ не започва корекция");
  eq((await act(U.sklK, "correction_open")).status, 403, "склад — не");
  eq((await act(U.mgrK, "correction_open", {}, 30)).body.reason, "correction_past", "последният ден — няма какво да се отключи");
  for (const st of ["draft", "submitted", "approved_regional"] as const) { m.status = st; eq((await act(U.mgrK, "correction_open")).body.reason, "not_approved", st); }
  m.status = "approved";
  eq((await act(U.mgrK, "load_month")).body.can_correct, true, "бутонът се дава от сървъра");
  eq((await act(U.trz, "load_month")).body.can_correct, false, "…не и на ТРЗ");
  const x = await act(U.mgrK, "correction_open");
  eq([x.status, x.body.from, m.status, m.correction_state], [200, 11, "approved", "draft"], "от утре; месецът остава одобрен");
  eq((m.correction as Correction).base[ids[0]].letters[11], "П", "старите букви са запазени");
  eq((await act(U.mgrK, "correction_open")).body.reason, "correction_active", "втора — не");
  eq((await act(U.trz, "return", { comment: "моля" })).body.reason, "correction_active", "месецът не се връща при започната корекция");
  eq(r.gaudits.filter((e) => e.event === "grafik_correction_open").length, 1, "одит");
});

Deno.test("корекция: минал и днешен ден — отказ на сървъра; след полунощ — и вчерашният „утре“; ден с „Промяна“ — отказ", async () => {
  const { r, m, ids, act, put, letters } = await corrReady();
  eq((await put(U.mgrK, ids[0], { 12: "" })).body.reason, "correction_gone", "без започната корекция не се пише");
  await act(U.mgrK, "correction_open");
  for (const d of [3, 10]) { const x = await put(U.mgrK, ids[0], { [d]: "О" }); eq([x.status, x.body.reason], [409, "correction_past"], d + "-и"); }
  eq((await put(U.mgrK, ids[0], { 10: "О", 12: "" })).body.reason, "correction_past", "смесен запис — целият");
  eq([letters(ids[0])[9], letters(ids[0])[11]], ["П", "П"], "нищо не е записано");
  eq((await put(U.mgrK, ids[0], { 11: "О" })).status, 200, "11-и — може днес (10-и)");
  eq((await put(U.mgrK, ids[0], { 11: "П" }, 11)).body.reason, "correction_past", "на 11-и — вече не");
  const locked = await act(U.mgrK, "save_rows", { correction: true, rows: [{ staff_id: ids[1], letters: letters(ids[1]), locked: { 5: "О" } }] });
  eq(locked.body.reason, "correction_past", "и 🔒 на минал ден");
  r.changes.push({ id: nid(), month_id: m.id, staff_id: ids[0], day: 20, planned_letter: "П", planned_code: "Д1/З", actual: "О", reason: "x", trz_done: false } as ChangeRow);
  eq((await put(U.mgrK, ids[0], { 20: "О" })).body.reason, "work_fix_change", "ден с „Промяна“");
  eq((await act(U.mgrK, "save_rows", { work_fix: true, rows: [{ staff_id: ids[0], letters: letters(ids[0]) }] })).body.reason, "not_filed", "поправката в работния е спряна, докато тече корекция");
});

Deno.test("корекция: записът сменя официалния веднага, без ТРЗ; миналите дни са същите; остарялата поправка пада; „по график“ — по новия план", async () => {
  const { r, m, ids, code, act, submit, swap } = await corrReady();
  const old = (m.snapshot as Snap).rows.map((x) => (x.codes as string[]).slice());
  const fx = (day: number, c: string) => { const f = { id: nid(), month_id: m.id, staff_id: ids[0], day, code: c, prev_code: code(ids[0], day), reason: "x" } as FixRow; r.fixes.push(f); return f.id; };
  const past = fx(4, "О"); fx(12, "О"); const same = fx(18, "О");
  const chg1 = { id: nid(), month_id: m.id, staff_id: ids[0], day: 3, planned_letter: "П", planned_code: "Д1/З", actual: "Б", reason: "болен", trz_done: false } as ChangeRow;
  r.changes.push(chg1);
  eq((await act(U.mgrK, "correction_open")).status, 200, "започната");
  eq((await submit()).body.reason, "correction_empty", "без сменен ден не се записва");
  await act(U.mgrK, "correction_cancel");
  await swap();
  r.changes.push({ ...chg1, id: nid(), day: 14, planned_letter: "", planned_code: "", actual: "Б" });
  const x = await submit();
  eq([x.status, x.body.state, x.body.days, x.body.fixes_removed, m.status, m.correction_state, m.correction], [200, "saved", 2, 1, "approved", null, null], JSON.stringify(x.body));
  const neu = (m.snapshot as Snap).rows.map((y) => y.codes as string[]);
  eq(neu.map((c) => c.slice(0, 10)), old.map((c) => c.slice(0, 10)), "отработените дни — същите кодове");
  eq([neu[0][11], !!neu[0][13]], ["", true], "12-и е почивка, 14-и — работен");
  eq(neu[1], old[1], "непипнатият човек — целият ред същият");
  eq(r.fixes.map((f) => f.id), [past, same], "пада само поправката за сменен ден");
  eq(r.changes.map((c) => [c.day, c.actual, c.planned_letter]), [[3, "Б", "П"], [14, "Б", "П"]], "„Промени“ за минал ден е непокътната, бъдещата е с новия план");
  const c0 = corrMarks(m);
  eq([c0.length, c0[0].from, c0[0].approved_by_name, c0[0].n, c0[0].days!.map((p) => p.letters.map((d) => [d.day, d.was, d.now]))], [1, 11, U.mgrK.display_name, 2, [[[12, "П", ""], [14, "", "П"]]]], "следата: кой, от кога, кои дни");
  const rep = (await act(U.trz, "report_people")).body.stores.filter((s: { store: string }) => s.store === "Кърджали")[0];
  eq(rep.snapshot.rows[0].codes, neu[0], "отчетът по хора — с новите дни");
  const t = (await act(U.trz, "load_month")).body;
  eq([t.correction, t.rows.filter((y: RowRec) => y.staff_id === ids[0])[0].letters[11], t.month_row.snapshot.corrections.length], [null, "", 1], "ТРЗ: новият график, без нищо за одобрение");
  const au = r.gaudits.filter((e) => e.event === "grafik_correction_save");
  eq([au.length, JSON.stringify(au[0].details).indexOf("Служител") < 0], [1, true], "одит");
  eq((await act(U.mgrK, "correction_submit", { snapshot: { season: "З1", rows: [] }, versions: {} })).body.reason, "correction_gone", "втори запис — няма какво");
  for (const a of ["correction_approve", "correction_return"]) eq([(await act(U.trz, a, { comment: "x" })).status, m.correction_state], [409, null], "стар екран: " + a);
  await act(U.mgrK, "correction_open"); await act(U.mgrK, "save_rows", { correction: true, rows: [{ staff_id: ids[0], letters: r.rows.filter((y) => y.staff_id === ids[0])[0].letters!.map((v, i) => (i === 17 ? "" : i === 20 ? "П" : v)) }] });
  eq([(await submit()).status, corrMarks(m).length], [200, 2], "втора корекция — историята пази и двете");
});

Deno.test("корекция: дните от започването до записа влизат в официалния; преди него — не", async () => {
  const { m, ids, submit, swap, put } = await corrReady();
  const old = ((m.snapshot as Snap).rows[0].codes as string[]).slice();
  await swap();                                                    // на 10-и: 12-и → почивка, 14-и → работен
  eq((await put(U.mgrK, ids[0], { 12: "П" }, 13)).body.reason, "correction_past", "на 13-и 12-и вече не се пипа");
  eq((await submit(U.mgrK, 13)).status, 200, "записана на 13-и");
  const neu = (m.snapshot as Snap).rows[0].codes as string[];
  eq([neu[11], !!old[11], neu.slice(0, 10)], ["", true, old.slice(0, 10)], "12-и е по новия план; 1–10 — старите");
});

Deno.test("корекция: писмото — ТРЗ, регионалният, допълнителните; управителят — само ако я е записал друг; дните и линкът са вътре", async () => {
  const go = async (who: (r: MemRepo) => User) => {
    const w = await corrReady(), { r } = w;
    r.access.filter((a) => a.email === U.mgrK.email).length || r.access.push({ id: nid(), list: "edit", email: U.mgrK.email, note: null } as AccessRow);
    await w.swap(); r.mails = [];
    const x = await w.submit(who(r));
    eq([x.status, x.body.notify.ok], [200, true], JSON.stringify(x.body));
    return { to: r.mails.flatMap((y) => y.to), mail: r.mails[0], n: r.mails.length, push: r.pushes, audit: r.gaudits.filter((e) => e.event === "grafik_correction_notify") };
  };
  const a = await go(() => U.mgrK), b = await go((r) => r.users.filter((u) => u.email === "reg.k@temax.bg")[0]), c = await go(() => U.admin);
  eq([a.n, a.audit.length], [1, 1], "едно писмо");
  for (const e of ["trz@temax.bg", "reg.k@temax.bg"]) assert(a.to.indexOf(e) >= 0, "от обекта → " + e + ": " + a.to);
  for (const e of [U.mgrK.email!, "reg.view@temax.bg", "reg.other@temax.bg", "reg.off@temax.bg"]) assert(a.to.indexOf(e) < 0, "не до " + e);
  assert(b.to.indexOf(U.mgrK.email!) >= 0 && b.to.indexOf("reg.k@temax.bg") < 0, "от регионалния → управителят, не и самият той: " + b.to);
  assert(c.to.indexOf(U.mgrK.email!) >= 0 && c.to.indexOf("reg.k@temax.bg") >= 0, "от admin → и двамата: " + c.to);
  eq(a.mail.subject, "Корекция на графика — Кърджали, ноември 2026, от 11.11", "темата");
  assert(/12\.11 П → почивка; 14\.11 почивка → П/.test(a.mail.html) && /Сменени дни: 2/.test(a.mail.html), "кой какви дни");
  assert(/изтеглете наново Excel-а и присъствената/.test(a.mail.html) && a.mail.html.indexOf("gm=2026-11") > 0 && a.mail.html.indexOf("gr=" + encodeURIComponent("Кърджали")) > 0, "молбата и линкът");
  assert(!/одобри/.test(a.mail.html), "без искане за одобрение");
});

Deno.test("корекция: допълнителният получател вижда само обект, месец и брой дни; ТРЗ, регионалният и управителят — пълния списък", async () => {
  const w = await corrReady(), { r, ids } = w, name = r.staff.filter((x) => x.id === ids[0])[0].full_name!;
  if (!r.access.some((x) => x.email === U.mgrK.email)) r.access.push({ id: nid(), list: "edit", email: U.mgrK.email, note: null } as AccessRow);
  r.users.push({ id: nid(), email: "dop@temax.bg", display_name: "Допълнителен", store_name: "Централен офис", role: "accounting", is_regional: false, assigned_stores: null, active: true } as User);
  addExtra(r, "dop@temax.bg", "Кърджали"); addExtra(r, "reg.k@temax.bg", "Кърджали");            // регионалният е и допълнителен → само пълното
  await w.swap(); eq((await w.put(U.mgrK, ids[0], { 13: "Б" })).status, 200, "болничен"); r.mails = []; r.pushes = [];
  const x = await w.submit(U.admin);
  eq([x.status, x.body.notify.ok, r.mails.length], [200, true, 2], JSON.stringify(x.body));
  const brief = r.mails.filter((m) => m.to.indexOf("dop@temax.bg") >= 0)[0], full = r.mails.filter((m) => m !== brief)[0];
  eq(brief.to, ["dop@temax.bg"], "краткото е само до допълнителния");
  for (const e of ["trz@temax.bg", "reg.k@temax.bg", U.mgrK.email!]) assert(full.to.indexOf(e) >= 0, "пълното → " + e + ": " + full.to);
  eq(x.body.notify.to, full.to.length + 1, "броят е без повторение");
  assert(full.html.indexOf(name) > 0 && /13\.11 П → Б/.test(full.html), "пълното — име и ден");
  const all = brief.subject + brief.html + r.pushes.filter((q) => q.names.indexOf("Допълнителен") >= 0).map((q) => q.title + q.message).join();
  assert(brief.html.indexOf("Кърджали") > 0 && /ноември 2026/.test(brief.html) && /Сменени дни: 3/.test(brief.html), "обект, месец, брой");
  r.staff.map((q) => q.full_name).concat(U.admin.display_name!).forEach((q) => assert(!q || all.indexOf(q) < 0, "без име: " + q));
  assert(!/→|1[1-4]\.11|почивка|болн|Бележки|поправки/i.test(all), "без дни и отсъствия");
});

Deno.test("корекция: преди записа отчетът по хора и ТРЗ виждат стария график", async () => {
  const { m, ids, act, swap } = await corrReady();
  const old = JSON.stringify((m.snapshot as Snap).rows[0].codes);
  await swap();
  const row = (b: { rows: RowRec[] }) => b.rows.filter((x) => x.staff_id === ids[0])[0].letters![11];
  const t = (await act(U.trz, "load_month")).body, k = (await act(U.mgrK, "load_month")).body;
  eq([row(t), row(k)], ["П", ""], "ТРЗ — старите букви, обектът — новите");
  eq([t.correction.state, "base" in t.correction, t.correction.can_edit, "correction" in t.month_row], ["draft", false, false, false], "на ТРЗ — само че се подготвя");
  const rep = (await act(U.admin, "report_people")).body.stores.filter((s: { store: string }) => s.store === "Кърджали")[0];
  eq(JSON.stringify(rep.snapshot.rows[0].codes), old, "отчетът — старата снимка");
});

Deno.test("корекция: отказ → старият план; миналите по новия план дни излизат за „Промени“; отметките за минали дни остават", async () => {
  const { r, m, ids, act, letters, swap } = await corrReady();
  const was = letters(ids[0]).join("|"), codes = JSON.stringify((m.snapshot as Snap).rows);
  const past = { id: nid(), month_id: m.id, staff_id: ids[0], day: 3, planned_letter: "П", planned_code: "Д1/З", actual: "Б", reason: "x", trz_done: false } as ChangeRow;
  r.changes.push(past);
  await swap();
  const x = await act(U.mgrK, "correction_cancel", {}, 13);
  eq(x.status, 200, JSON.stringify(x.body));
  eq(x.body.days, [{ staff_id: ids[0], day: 12, plan: "П", worked: "" }], "12-и е минал по новия план; 14-и още не е");
  eq([letters(ids[0]).join("|") === was, JSON.stringify((m.snapshot as Snap).rows) === codes, m.status, m.correction_state], [true, true, "approved", null], "старият план и старият официален");
  eq(r.changes.map((c) => c.id), [past.id], "промяната за отработен ден е жива");
  eq((m.snapshot as unknown as { correction_undone: { days: unknown[] } }).correction_undone.days.length, 1, "списъкът се пази за екрана");
  eq((await act(U.mgrK, "correction_open", {}, 13)).body.from, 14, "може нова");
});

Deno.test("корекция: нормата, 🔒 смяна след напускане и подменен код на отработен ден спират подаването", async () => {
  const { r, m, ids, act, put, shot, submit, vers } = await corrReady();
  await act(U.mgrK, "correction_open");
  const off = { 11: "", 12: "", 13: "", 16: "", 17: "", 18: "", 19: "", 20: "" }, on = Object.fromEntries(Object.keys(off).map((d) => [d, "П"]));
  await put(U.mgrK, ids[0], off);
  const x = await submit();
  eq([x.status, x.body.reason], [409, "off_norm"], "под нормата: " + JSON.stringify(x.body));
  await put(U.mgrK, ids[0], { ...on, 12: "", 14: "П" });
  const s = await shot(); (s.rows[0].codes as string[])[2] = "О";
  eq((await act(U.mgrK, "correction_submit", { snapshot: s, versions: vers() })).body.reason, "correction_codes", "код на 3-ти не може да се смени");
  r.staff.filter((y) => y.id === ids[0])[0].left_on = "2026-11-20";
  const y = await submit();
  assert(y.status === 409 && /след напускането/.test(y.body.message), "напуснал с останали смени: " + JSON.stringify(y.body));
  eq(m.correction_state, "draft", "остава чернова");
});

Deno.test("корекция: поправка на ТРЗ — за ден от корекцията не, за отработен — да; „Днес“ и „Промени“ за минали дни работят", async () => {
  const { m, ids, act, swap } = await corrReady();
  await swap();
  const fix = (day: number) => act(U.trz, "fix_set", { staff_id: ids[1], day, code: "О", reason: "болничен" });
  eq((await fix(17)).body.reason, "correction_active", "17-и е в корекцията");
  eq((await act(U.trz, "fixes_bulk_set", { items: [{ staff_id: ids[1], day: 17, code: "О" }], reason: "x" })).status, 400, "и масово");
  eq((await fix(4)).status, 200, "4-ти — може");
  eq((await act(U.mgrK, "changes_save", { staff_id: ids[0], day: 9, actual: "Б", reason: "болен" })).status, 200, "„Промени“ за вчера");
  eq((await act(U.mgrK, "daily_get", { date: "2026-11-09" })).status, 200, "„Днес“ за вчера се отваря");
  eq(m.correction_state, "draft", "корекцията тече");
});

Deno.test("корекция: човек с два договора — вторият следва от утре нататък, миналите му дни не мърдат", async () => {
  const { r, ids, act, put, letters } = await corrReady();
  const [a, b] = ids.map((id) => r.staff.filter((s) => s.id === id)[0]);
  Object.assign(a, { pair_id: "p1", pair_part: 1 }); Object.assign(b, { pair_id: "p1", pair_part: 2, hours_per_day: 4 });
  const row = r.rows.filter((x) => x.staff_id === ids[1])[0];
  row.letters = letters(ids[0]).map((v) => (v ? "В" : ""));
  await act(U.mgrK, "correction_open");
  const x = await put(U.mgrK, ids[0], { 12: "О" });
  eq([x.status, letters(ids[1])[11], letters(ids[1])[4]], [200, "О", "В"], "вторият договор: " + JSON.stringify(x.body));
  eq((await put(U.mgrK, ids[0], { 5: "О" })).body.reason, "correction_past", "минал ден — и за двамата");
  eq(letters(ids[1])[4], "В", "непипнат");
});

Deno.test("корекция: паднал запис и двама едновременно — нищо наполовина", async () => {
  const { r, m, ids, act, put, submit, swap, letters } = await corrReady();
  await swap(); r.mails = [];
  const st = () => JSON.stringify([{ ...m, updated_at: null }, r.rows, r.fixes, r.changes]), before = st(), fin = r.correctionFinish.bind(r);
  r.correctionFinish = async () => { throw new Error("базата"); };
  eq((await submit()).status, 500, "паднала база");
  r.correctionFinish = async () => false;
  eq((await submit()).body.reason, "correction_gone", "друг я е приключил");
  eq([st() === before, r.mails.length], [true, 0], "нищо не е сменено, без писма");
  // Докато колега записва, буква не се приема (няма да стигне в официалния); прекъснат запис не заключва завинаги.
  const c = m.correction as Correction;
  c.sealed_at = new Date().toISOString();
  eq([(await put(U.mgrK, ids[0], { 20: "О" })).body.reason, letters(ids[0])[19], (await submit()).body.reason], ["correction_gone", "П", "correction_gone"], "тече запис");
  c.sealed_at = new Date(Date.now() - 600_000).toISOString();
  r.correctionFinish = fin;
  eq([(await submit()).status, m.correction_state], [200, null], "прекъснат отдавна запис не пречи");
  await act(U.mgrK, "correction_open");
  eq((await act(U.mgrK, "correction_cancel")).status, 200, "отказ преди запис");
});

Deno.test("корекция: втори договор без ред (направен след одобрението) не блокира; миналите му дни остават празни", async () => {
  const { r, ids, act, put, letters } = await corrReady();
  const [a, b] = ids.map((id) => r.staff.filter((s) => s.id === id)[0]);
  Object.assign(a, { pair_id: "p1", pair_part: 1 }); Object.assign(b, { pair_id: "p1", pair_part: 2, hours_per_day: 4 });
  r.rows = r.rows.filter((x) => x.staff_id !== ids[1]);
  await act(U.mgrK, "correction_open");
  const x = await put(U.mgrK, ids[0], { 12: "О" });
  eq([x.status, letters(ids[1])[4], letters(ids[1])[11], letters(ids[1])[12]], [200, "", "О", "В"], JSON.stringify(x.body));
});

Deno.test("корекция: подаване от остарял екран → 409, нищо не се подава; и когато записът е точно по време на подаването", async () => {
  const { r, m, ids, act, put, shot, swap, vers } = await corrReady();
  await swap();
  const s = await shot(), v = { ...vers(), [ids[0]]: "2026-11-01T00:00:00Z" };
  eq((await act(U.mgrK, "correction_submit", { snapshot: s, versions: v })).body.reason, "row_changed", "стара версия");
  eq((await act(U.mgrK, "correction_submit", { snapshot: s })).body.reason, "row_changed", "без версии");
  const upd = r.updateMonth.bind(r), now = vers();
  r.updateMonth = async (...a: Parameters<typeof upd>) => { if ((a[1].correction as Correction).sealed_at) r.rows[0].updated_at = "2026-11-10T11:00:00Z"; return await upd(...a); };
  eq((await act(U.mgrK, "correction_submit", { snapshot: s, versions: now })).body.reason, "row_changed", "запис по средата");
  eq([m.correction_state, r.mails.length], ["draft", 0], "остава чернова, без писма");
  eq((m.correction as Correction).sealed_at ?? null, null, "печатът е свален");
  r.updateMonth = upd;
  // Буква, стигнала до базата точно по време на записа на колега, се връща. Всяко четене е отделно копие, както от базата.
  const get = r.getMonth.bind(r); r.getMonth = async (a, b) => structuredClone(await get(a, b));
  const up = r.upsertRows.bind(r);
  let once = true;
  r.upsertRows = async (x: RowRec[]) => { await up(x); if (once) { once = false; m.correction = { ...(m.correction as Correction), sealed_at: new Date().toISOString() }; } };
  const L = () => r.rows.filter((x) => x.staff_id === ids[0])[0].letters![19];
  eq([(await put(U.mgrK, ids[0], { 20: "О" })).body.reason, L()], ["correction_gone", "П"], "записвана междувременно");
});

Deno.test("корекция: „официално на обект“ не се мести със записа; ТРЗ не вижда буквите на незаписана корекция в „Промени“ и „Днес“", async () => {
  const { r, m, ids, act, submit, swap } = await corrReady();
  r.changes.push({ id: nid(), month_id: m.id, staff_id: ids[0], day: 12, planned_letter: "", planned_code: "Д1/З", actual: "Б", reason: "x", trz_done: false } as ChangeRow);
  await act(U.mgrK, "correction_open");
  const row = r.rows.filter((x) => x.staff_id === ids[0])[0]; row.letters = row.letters!.map((v, i) => (i === 11 ? "" : v));
  eq((await act(U.trz, "changes_list")).body.rows[0].planned_letter, "П", "ТРЗ: буквата на одобрения");
  eq((await act(U.mgrK, "changes_list")).body.rows[0].planned_letter, "", "обектът: новата");
  const day = async (who: User) => (await act(who, "daily_get", { date: "2026-11-12" })).body.people.filter((x: { staff_id: string }) => x.staff_id === ids[0])[0].planned_letter;
  eq([await day(U.trz), await day(U.mgrK)], ["П", ""], "„Днес“");
  await act(U.mgrK, "correction_cancel");
  r.changes = []; await swap();
  r.staff.forEach((s) => { if (s.id === ids[1]) s.official_store = "Шумен"; });
  eq((await submit()).status, 200, "подадена");
  assert(!(m.snapshot as Snap).rows.some((x) => x.official_store === "Шумен"), "отработените дни остават при стария обект");
});

Deno.test("корекция: отказ при период на отсъствие през почивка по новия план → денят излиза за описване, и бъдещ", async () => {
  const { r, m, ids, act, swap } = await corrReady();
  await swap();
  for (const d of [11, 13]) r.changes.push({ id: nid(), month_id: m.id, staff_id: ids[0], day: d, planned_letter: "П", planned_code: "Д1/З", actual: "Б", reason: "x", trz_done: false, period_id: "11111111-0000-4000-8000-000000000001" } as ChangeRow);
  eq((await act(U.mgrK, "correction_cancel")).body.days, [{ staff_id: ids[0], day: 12, plan: "П", worked: "Б" }], "12-и е в болничния");
});

// ── Документ през два месеца (решение на Тенчо 30.12.2026): два документа, по един за месец ──────────────────────────
Deno.test("документ през Нова година: 31.12 – 10.01 → по един ред в двата месеца, със същите права и проверки; целият период се вижда", async () => {
  const r = new MemRepo(), sid = kStaff(r)[0], base = { doc_type: "otpusk", file_name: "отпуск.jpg", staff_id: sid };
  const dec = { ...base, month: "2026-12", date_from: "2026-12-31", date_to: "2026-12-31" }, jan = { ...base, month: "2027-01", date_from: "2027-01-01", date_to: "2027-01-10" };
  const plan = (who: User, o: Record<string, unknown>) => call(r, who, { action: "doc_plan", store: "Кърджали", ...o });
  const p = await plan(U.mgrK, { ...jan, file_name: undefined });
  eq([p.status, p.body.month, p.body.filed, p.body.can_apply, p.body.plan.none], [200, "2027-01-01", false, true, true], JSON.stringify(p.body));
  for (const [n, w] of [["ТРЗ", U.trz], ["чужд регионален", U.regSh]] as [string, User][]) eq((await plan(w, jan)).status, 403, n);
  eq((await plan(U.mgrK, { ...jan, date_from: "2026-12-31" })).status, 400, "една част е само в своя месец");
  eq([(await docPut(r, U.mgrK, dec)).status, (await docPut(r, U.mgrK, jan)).status, r.docs.length], [200, 200, 2], "двата реда");
  const list = async (month: string) => (await call(r, U.mgrK, { action: "doc_list", store: "Кърджали", month })).body.documents;
  const whole = { from: "2026-12-31", to: "2027-01-10" };
  eq([(await list("2026-12")).map((d: { span: unknown }) => d.span), (await list("2027-01")).map((d: { span: unknown }) => d.span)], [[whole], [whole]], "целият период и на двата");
  r.docs = r.docs.filter((d) => d.month !== "2027-01-01");
  eq((await list("2026-12"))[0].span ?? null, null, "изтрита половина → само своят период");
});

// ── Документи на персонала (30.12.2026, сесия grafik-dokumenti-personal) ─────────────────────────────────
const sdBody = (r: MemRepo, o: Record<string, unknown> = {}) => ({ store: "Кърджали", staff_id: kStaff(r)[0], doc_type: "dogovor", doc_date: "2026-11-02", note: "ЕГН 123", file_name: "Иван Иванов.jpg", ...JPG, ...o });
async function sdPut(r: MemRepo, who: User, o: Record<string, unknown> = {}) {
  const u = await call(r, who, { action: "sdoc_upload_url", ...sdBody(r, o) });
  if (u.status !== 200) return u;
  r.files[u.body.path] = { ...JPG };
  return await call(r, who, { action: "sdoc_register", ...sdBody(r, o), path: u.body.path });
}
function sdRepo() {
  const r = new MemRepo(), reg = { ...U.regSh, id: nid(), email: "r.k@temax.bg", assigned_stores: ["Кърджали"] };
  r.users.push(reg); r.access.push({ id: nid(), list: "edit", email: reg.email, note: null }, { id: nid(), list: "view", email: "drug@temax.bg", note: null });
  return { r, reg };
}

Deno.test("документи на персонала: качват обектът, регионалният (своите), ТРЗ и admin; чужд обект, склад и view — 403", async () => {
  const { r, reg } = sdRepo();
  for (const [n, w] of [["обект", U.mgrK], ["регионален", reg], ["ТРЗ", U.trz], ["admin", U.admin], ["admin-регионален", U.admReg]] as [string, User][]) eq((await sdPut(r, w)).status, 200, n);
  eq(r.sdocs.length, 5, "редовете");
  assert(/^5a0{6}-0000-4000-8000-0{12}\/staff\/[0-9a-f-]{36}\.jpg$/.test(r.sdocs[0].file_path), r.sdocs[0].file_path);
  eq(r.sdocs.map((d) => !!d.processed_at), [false, false, true, false, false], "каченото от ТРЗ е обработено");
  for (const [n, w] of [["регионален чужд", U.regSh], ["склад", U.sklK], ["view", U.outside]] as [string, User][]) {
    eq([(await sdPut(r, w)).status, (await call(r, w, { action: "sdoc_list", store: "Кърджали" })).status, (await call(r, w, { action: "sdoc_url", document_id: r.sdocs[0].id })).status, r.signed.length], [403, 403, 403, 0], n);
  }
  for (const [n, w] of [["обект", U.mgrK], ["регионален", reg], ["ТРЗ", U.trz], ["admin", U.admin]] as [string, User][]) {
    const l = await call(r, w, { action: "sdoc_list", store: "Кърджали" });
    eq([l.status, l.body.documents.length, "file_path" in l.body.documents[0], "uploaded_by_email" in l.body.documents[0]], [200, 5, false, false], n + ": списъкът");
  }
  eq((await sdPut(r, U.mgrK, { store: "Шумен" })).status, 403, "управител в чужд обект");
});

Deno.test("документи на персонала: отваря се само с одит; одитът — без име на файл и бележка, само в grafik_audit", async () => {
  const { r } = sdRepo(); await sdPut(r, U.mgrK);
  const id = r.sdocs[0].id, o = await call(r, U.trz, { action: "sdoc_url", document_id: id });
  eq([o.status, o.body.expires_in, docAudit(r, "grafik_sdoc_open").length, docAudit(r, "grafik_sdoc_upload").length], [200, 300, 1, 1], "отворен");
  assert(!/Иван|ЕГН/.test(JSON.stringify(r.gaudits)), "без лични данни"); assert(!r.audits.some((e) => /sdoc/.test(e.event)), "audit_log — нищо");
  await call(r, U.regSh, { action: "sdoc_url", document_id: id });
  eq(docAudit(r, "grafik_sdoc_open").filter((e) => !e.success).length, 1, "отказът — също");
  const g = r.gAudit.bind(r); r.gAudit = async (e) => { if (/sdoc/.test(e.event)) throw new Error("одит"); return await g(e); };
  eq([(await call(r, U.trz, { action: "sdoc_url", document_id: id })).status, (await sdPut(r, U.mgrK)).status, (await call(r, U.admin, { action: "sdoc_delete", document_id: id })).status, r.sdocs.length], [500, 500, 500, 1], "без одит — нищо");
});

Deno.test("документи на персонала: трие качилият до обработване; ТРЗ и admin — винаги", async () => {
  const { r, reg } = sdRepo();
  const del = async (w: User, id: string) => { const x = await call(r, w, { action: "sdoc_delete", document_id: id }); return x.status === 200 ? 200 : x.body.reason; };
  const pr = async (w: User, id: string, done = true) => { const x = await call(r, w, { action: "sdoc_process", document_id: id, done }); return x.status === 200 ? 200 : x.body.reason; };
  for (const w of [U.mgrK, reg, U.mgrK, reg]) await sdPut(r, w);
  const [a, b, c, d] = r.sdocs.map((x) => x.id);
  eq([await del(reg, a), await del(U.mgrK, b), await del(U.regSh, a)], ["not_allowed", "not_allowed", "forbidden_store"], "чужд документ");
  eq([await del(U.mgrK, a), await del(reg, b), r.sdocs.length, Object.keys(r.files).length], [200, 200, 2, 2], "своите — редът и файлът");
  eq([await pr(U.mgrK, c), await pr(reg, c), await pr(U.trz, c), await pr(U.trz, c), await pr(U.admin, d)], ["not_allowed", "not_allowed", 200, "stale", 200], "обработва ТРЗ / admin");
  eq([await del(U.mgrK, c), await del(reg, d)], ["not_allowed", "not_allowed"], "обработен — не");
  eq([await pr(U.trz, c, false), await del(U.mgrK, c), await del(U.trz, d), r.sdocs.length], [200, 200, 200, 0], "върнат → качилият; обработен → ТРЗ");
  await sdPut(r, U.mgrK); const e = r.sdocs[0], get = r.sdocGet.bind(r);
  r.sdocGet = async (id) => { const x = await get(id); const copy = x && { ...x }; if (x) x.processed_at = "2026-11-05T00:00:00Z"; return copy; };
  eq([await del(U.mgrK, e.id), r.sdocs.length, Object.keys(r.files).length], ["stale", 1, 1], "обработен в същия миг — остава");
});

Deno.test("документи на персонала: списъкът и броячът за ТРЗ; полетата; файл без ред", async () => {
  const { r, reg } = sdRepo(); await sdPut(r, U.mgrK); await sdPut(r, U.trz);
  const box = (w: User, done = false) => call(r, w, { action: "sdoc_inbox", done });
  for (const w of [U.trz, U.admin, U.admReg]) eq([(await call(r, w, { action: "sdoc_count" })).body.open, (await box(w)).body.documents.length, (await box(w, true)).body.documents.length, !!(await box(w)).body.documents[0].staff_name], [1, 1, 1, true], w.email || "");
  for (const w of [U.mgrK, reg, U.outside]) eq([(await call(r, w, { action: "sdoc_count" })).status, (await box(w)).status, (await call(r, w, { action: "sdoc_orphans_clean" })).status], [403, 403, 403], w.email || "");
  const up = async (o: Record<string, unknown>) => { const x = await call(r, U.mgrK, { action: "sdoc_upload_url", ...sdBody(r, o) }); return x.status === 200 ? 200 : x.body.reason; };
  eq([await up({ size: DOC_MAX_BYTES + 1 }), await up({ mime: "image/heic" }), await up({ doc_type: "bolnichen" }), await up({ doc_date: "" }), await up({ doc_date: "2026-02-30" }), await up({ note: "x".repeat(501) }), await up({ staff_id: nid() }), await up({ note: "" })],
    ["too_big", "bad_type", "bad_request", "bad_request", "bad_request", "bad_request", "bad_staff", 200], "проверките");
  const p = (await call(r, U.mgrK, { action: "sdoc_upload_url", ...sdBody(r) })).body.path;
  const reg_ = async (o: Record<string, unknown> = {}) => { const x = await call(r, U.mgrK, { action: "sdoc_register", ...sdBody(r), path: p, ...o }); return x.status === 200 ? 200 : x.body.reason; };
  eq([await reg_(), await reg_({ path: p.replace(/^5a/, "5b") }), await reg_({ path: p.replace("staff", "2026-11") })], ["no_file", "bad_path", "bad_path"], "пътят");
  r.files[p] = { size: 10, mime: "application/pdf" }; eq([await reg_(), !!r.files[p]], ["bad_type", false], "отказан — файлът го няма");
  r.files[p] = { ...JPG }; eq([await reg_(), await reg_(), !!r.files[p]], [200, "already_registered", true], "веднъж; файлът остава");
  const lost = p.replace(/[^/]+$/, crypto.randomUUID() + ".pdf"), fresh = p.replace(/[^/]+$/, crypto.randomUUID() + ".pdf");
  for (const x of [lost, fresh]) r.files[x] = { ...JPG };
  r.fileAt[lost] = r.fileAt[p] = "2026-11-01T00:00:00Z";
  eq([(await call(r, U.trz, { action: "sdoc_orphans" })).body.orphans, (await call(r, U.trz, { action: "sdoc_orphans_clean" })).body.deleted, !!r.files[lost], !!r.files[fresh], !!r.files[p]], [1, 1, false, true, true], "само старият без ред");
  eq((await call(r, U.trz, { action: "doc_list", store: "Кърджали", month: "2026-11" })).body.orphans || 0, 0, "отсъствията не го броят");
});

// ── Правилата по поправките на ТРЗ (30.12.2026, сесия grafik-pravila-trz) ─────────────────────────────────────────────
Deno.test("правила ТРЗ: first_shift_only — управител, регионален, admin; ТРЗ — не; само да / не; минава при преместване", async () => {
  const r = new MemRepo();
  const [id] = kStaff(r);
  const save = (u: User, v: unknown) => call(r, u, { action: "staff_save", store: "Кърджали", id, fields: { first_shift_only: v } });
  const row = () => r.staff.filter((x) => x.id === id)[0].first_shift_only;
  eq([(await save(U.mgrK, true)).status, row()], [200, true], "управителят слага");
  eq([(await save(U.admin, false)).status, row()], [200, false], "admin маха");
  eq((await save(U.mgrK, "да")).status, 400, "не-булева");
  eq([(await save(U.trz, true)).status, row()], [403, false], "ТРЗ — не");
  await save(U.mgrK, true);
  const mv = await call(r, U.admin, { action: "staff_move", id, to_store: "Шумен", date: "2026-12-01" });
  eq([mv.status, mv.body.staff.first_shift_only], [200, true], "отметката върви с човека");
});

Deno.test("правила ТРЗ: до 56 ч. на седмица — спира по кодовете; стар екран (без trz_week) — не; корекция — само отключени седмици и променен официален", () => {
  const setup = { season: "З1", codes: [{ code: "Д5/З", kind: "work", hours: 10.5 }, { code: "Д1/З", kind: "work", hours: 8 }] } as unknown as HoursSetup0;
  // Януари 2027: 1-ви е петък; седмицата 4–10.
  const codes = (long: number) => { const c = new Array(31).fill(""); for (let d = 4; d <= 9; d++) c[d - 1] = d - 4 < long ? "Д5/З" : "Д1/З"; return c; };
  const w = (long: number, x: Record<string, unknown> = {}, from = 1) => weekIssues({ trz_week: true, codes: codes(long), ...x }, 31, "2027-01-01", setup, from);
  eq(w(3), [], "3 × 10,5 + 3 × 8 = 55,5 — може");
  eq(w(4).length, 1, "58 — спира");
  assert(w(4)[0].indexOf("58 официални ч. в седмицата 04.01–10.01") === 0, w(4)[0]);
  eq(w(4, { trz_week: undefined }), [], "стар екран");
  eq([w(4, {}, 4).length, w(4, {}, 5).length], [1, 0], "корекция: от 4-ти — спира, от 5-ти — има отработен ден");
  const s = { id: "s", store_name: "К", full_name: "Тест", hours_per_day: 8 } as unknown as Staff0, row = (c: string[]) => ({ staff_id: "s", codes: c, diff: 0, norm: 160, trz_week: true });
  const ci = (o: string[], n: string[]) => corrIssues({ staff: [s], rows: [{ month_id: "m", staff_id: "s", letters: new Array(31).fill("П"), locked: {} } as never], old: [row(o)], neu: [row(n)],
    m: { start: "2027-01-01", end: "2027-01-31", days: 31 }, from: 1, today: "2026-12-30", setup }).issues.filter((t) => t.indexOf("в седмицата") >= 0).length;
  eq([ci(codes(4), codes(4)), ci(codes(3), codes(4))], [0, 1], "непроменен официален над 56 не спира чужда корекция; нов — спира");
});
type HoursSetup0 = Parameters<typeof weekIssues>[3];
type Staff0 = Parameters<typeof submitIssues>[0][number];
