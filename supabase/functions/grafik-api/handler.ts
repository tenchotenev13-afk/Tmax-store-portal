// supabase/functions/grafik-api/handler.ts
// Работен график (етап 1). ЕДИНСТВЕНИЯТ път до таблиците grafik_* — те са с RLS
// без политики и без права за anon (миграция 20261101205213).
// Тук е цялата логика; index.ts само подава истинския Repo (supabase-js със
// service ключа). Разделено е, за да се тества без мрежа (handler.test.ts).
//
// Проверката на достъпа — при ВСЯКА заявка, преди всичко друго:
//   1) подписан пропуск от auth-login (verifySession) — иначе 401 session_expired;
//   2) редът от users по uid от пропуска — роля, обект, is_regional,
//      assigned_stores и active идват от базата, не от пропуска;
//   3) имейлът има роля в grafik_access (list = view / trz / edit; „beta“ = edit до миграцията
//      grafik_access_roles) — иначе 403 not_beta (така браузърът знае и дали да покаже таба);
//   4) вид достъп — ролята в графика има предимство пред портала (27.11.2026):
//      trz → чете всички, само подадени месеци, одобрява, не пише; view → чете всички
//      (и черновите, и персонала), не пише нищо; edit → по портала: admin → всичко;
//      регионален (is_regional + assigned_stores) → своите обекти; manager → своя обект;
//      останалите → чете своя обект.
import { verifySession } from "../_shared/session.ts";
import { signPinToken, verifyPinToken } from "./pin-token.ts";
import GrafikEngine from "./grafik-engine.js";
import { egnClean, egnDecrypt, egnEncrypt, egnKey, egnMask, egnValid } from "./egn.ts";
// Поправки на ТРЗ (18.12.2026): допустимите кодове — копие текст в текст на grFixCodes от grafik.js.
import { grFixCodes } from "./fix-rule.js";
// Отпуск / отсъствие по молба в почивен / празничен ден (23.12.2026) — копие текст в текст от grafik.js.
import { grRestAbs, grRestNo } from "./rest-rule.js";

// ── Типове ────────────────────────────────────────────────────────────────
export type User = {
  id: string; email: string; display_name: string | null; store_name: string | null;
  role: string | null; is_regional: boolean | null; assigned_stores: string[] | null; active: boolean | null;
};
export type Kind = "trz" | "view" | "admin" | "regional" | "manager" | "viewer";
export type Access = {
  uid?: string; kind: Kind; email: string; name: string; role: string;
  readAll: boolean; read: string[]; edit: string[] | "all"; canAdmin: boolean; canReopen: boolean;
  // Нулира ПИН-а за графика на друг: admin с роля edit (canAdmin) или изричното
  // grafik_access.can_reset_pin (Теодор, решение 27.11.2026 — въпреки че е view).
  canResetPin?: boolean;
};
export type Dated = { valid_from: string | null; valid_to: string | null };
export type MonthRow = {
  id: string; store_name: string; month: string; status: "draft" | "submitted" | "approved_regional" | "approved";
  submitted_at: string | null; submitted_by: string | null; submitted_by_name: string | null;
  // Две одобрения (16.12.2026, миграция grafik_dve_odobrenia): стъпка 1 — регионалният (работния график).
  regional_approved_at?: string | null; regional_approved_by?: string | null; regional_approved_by_name?: string | null;
  // Етап Б (24.11.2026, миграция grafik_approve): одобрение от ТРЗ и последното „↩ Върни с коментар“.
  approved_at?: string | null; approved_by?: string | null; approved_by_name?: string | null;
  return_comment?: string | null; returned_at?: string | null; returned_by_name?: string | null;
  snapshot: unknown; updated_at?: string;
  // „✏️ Корекция“ на одобрен месец (29.12.2026, миграция grafik_korekcia): статусът остава approved, снимката — старият официален.
  correction_state?: CorrState | null; correction?: Correction | null;
};
export type CorrState = "draft";                                    // базата допуска и submitted / returned (до 30.12.2026) — вече не се ползват
export type CorrRows = Record<string, { letters: string[]; locked: Record<string, string> }>;
export type Correction = {
  from: number; opened_at: string; opened_by: string; opened_by_name: string; base: CorrRows;
  sealed_at?: string | null;                                       // тече „💾 Запиши корекцията“ — corrSealed
};
export type CorrectionFinish = {
  month_id: string; op: "approve" | "cancel"; at: string; actor: string; expect: CorrState[]; opened_at: string; submitted_at: string | null; snapshot: Record<string, unknown>;
  fixes_delete: string[]; changes_delete: string[]; changes_update: { id: string; planned_letter: string; planned_code: string }[]; audit: Record<string, unknown>;
};
export type RowRec = { id?: string; month_id: string; staff_id: string; letters: string[]; locked: Record<string, string>; sort_order?: number; updated_at?: string; updated_by?: string | null };
export type Staff = { id: string; store_name: string; [k: string]: unknown };
// „Промени“ (grafik_changes, 05.11.2026): реалните отклонения от ПОДАДЕН график, ред за човек и ден.
export type ChangeRow = {
  id: string; month_id: string; staff_id: string; day: number; planned_letter: string | null; planned_code: string | null;
  actual: string; reason: string; trip_store?: string | null; created_at?: string; created_by?: string | null; updated_at?: string; updated_by?: string | null;
  trz_done: boolean; trz_done_at?: string | null; trz_done_by?: string | null;
  source?: "manual" | "daily";   // пакет 2А (миграция grafik_daily): „✎ Промени“ / „✅ Днес“
  period_id?: string | null;     // 17.12.2026 (миграция grafik_period): дните на един период на отсъствие; NULL — единична промяна
};
// Поправка на ТРЗ в официалния (18.12.2026, grafik_official_fixes): код в клетка за служител (по договор) и ден,
// '' = почивка; prev_code — официалният код от снимката в момента на поправката. Работният и снимката — без промяна.
export type FixRow = {
  id: string; month_id: string; staff_id: string; day: number; code: string; prev_code: string | null; reason: string;
  created_at?: string; created_by?: string | null; updated_at?: string; updated_by?: string | null;
};
// Период на отсъствие (17.12.2026) — записът през функцията grafik_changes_period_save (една транзакция).
export type PeriodSave = {
  store_name: string; month_id: string; period_id: string; actor: string;
  delete_ids: string[];
  upsert: { staff_id: string; day: number; planned_letter: string; planned_code: string; actual: string; reason: string }[];
};
// Пакет 2А — дневна присъствена „✅ Днес“ (grafik_daily / grafik_daily_marks, миграция grafik_daily).
export type DailyRow = {
  id: string; store_name: string; month_id: string; day: string; marked_by: string; marked_by_name: string | null; marked_at: string; late: boolean;
  updated_by?: string | null; updated_by_name?: string | null; updated_at?: string | null;
  corrected_by?: string | null; corrected_by_name?: string | null; corrected_at?: string | null; correct_reason?: string | null;
};
export type MarkRow = {
  staff_id: string; planned_letter: string | null; state: string; actual: string | null; trip_store: string | null; note: string | null;
  change_id?: string | null; marked_by?: string | null; marked_at?: string;
};
export type DailySave = {
  store_name: string; month_id: string; day: string; actor: string; actor_name: string; late: boolean; correction: { reason: string } | null;
  changes_delete: string[];
  changes_upsert: { staff_id: string; planned_letter: string; planned_code: string; actual: string; reason: string; trip_store: string | null }[];
  marks: MarkRow[];
};
// Ролята в модула (grafik_access.list, решение на Тенчо 27.11.2026): view — всички обекти, само четене;
// trz — подадените, одобрява; edit — пише по правата си в портала. „beta“ — старото име на edit
// (до миграцията grafik_access_roles; чете се като edit, за да може деплоят да е преди нея).
export type AccessList = "beta" | "view" | "trz" | "edit";
export type GrafikRole = "view" | "trz" | "edit";
export type AccessRow = { id: string; list: AccessList; email: string; note: string | null; can_reset_pin?: boolean; created_at?: string; created_by?: string | null;
  // 26.12.2026 (решение на Тенчо): права САМО в графика, по акаунт — ролята и assigned_stores в портала не се пипат.
  as_manager?: boolean;            // „edit“ с друга роля в портала → управител на своя обект (общите акаунти на складовете)
  skip_stores?: string[] | null }; // обекти от assigned_stores, за които НЕ е регионален в графика
// Допълнителен получател на писмата за обекта (23.12.2026, grafik_notify_extra) — не дава право в графика.
export type NotifyExtra = { id: string; email: string; store_name: string; created_at?: string; created_by?: string | null };
export type Vtr = { id: string; name: string };
// По месец: колко реда има и последната промяна по тях (кой, кога) — за обзора.
export type RowStat = { rows: number; last_at: string | null; last_by: string | null };
export type SetupRaw = {
  storeCompany: (Dated & { id: string; store_name: string; company_id: string; blank_name: string; address: string | null })[];
  companies: { id: string; name: string | null; eik: string | null; mol: string | null; addr: string | null }[];
  terms: (Dated & { id: string; company_id: string; vtr_id: string; approver: string })[];
  codes: (Dated & { vtr_id: string; code: string; hours: number | null; kind: string; seasons: string[] | null; legend: string | null; sort_order: number })[];
  seasons: (Dated & { vtr_id: string; months: Record<string, string>; labels?: Record<string, string> | null })[];
  // Т.4 (02.12.2026): store_name — ред само за магазина (бие общия); вътрешните часове / от–до, flex и in_hint
  // идват от екрана „Смени и букви“; NULL — подразбирането в grafik-engine.js.
  letterMap: (Dated & { vtr_id: string; letter: string; day_kind: string; code: string; hours_per_day?: number | null;
    store_name?: string | null; internal_hours?: number | string | null; internal_start?: string | null; internal_end?: string | null;
    flex?: boolean | null; in_hint?: boolean | null })[];
  extraDays: { day: string; store_name: string | null; note: string | null }[];
  sectors?: Sector[];
  // Т.7 (03.12.2026): изключенията на магазина за ОБЩИТЕ сектори (grafik_sector_store); без таблицата — [].
  sectorStore?: SectorStore[];
  // Празнични смени по дата (01.12.2026, app_settings.grafik_day_codes): работна буква на този ден → кодът.
  dayCodes?: { day: string; code: string }[];
  // Число в клетката → код (10.12.2026, app_settings.grafik_hours_codes) — parseHoursCodes.
  hoursCodes?: HoursCode[];
  // Длъжности (03.12.2026): null — таблицата я няма (преди миграцията); изключенията на магазина.
  positions?: Position[] | null;
  positionStore?: PositionStore[];
  // Режим по заповед (22.12.2026, grafik_store_regime): редовете на обекта; без таблицата — [].
  regimes?: RegimeRow[];
};
// Режим на работното време по обект и месец (ВТР чл. 18, решение на Тенчо 22.12.2026): month — „ГГГГ-ММ-01“.
export type RegimeRow = { store_name: string; month: string; regime: string; basis: string; set_by: string | null; set_by_name: string | null; set_at: string | null };
// Т.7 (03.12.2026): store_name NULL → общ сектор за веригата (поддържа admin); иначе — собствен на магазина.
export type Sector = { id: string; store_name: string | null; name: string; sort_order: number; active: boolean; track_coverage?: boolean };
// Изключение за общ сектор в магазин: hidden — скрит за магазина; track_coverage NULL → общото.
export type SectorStore = { sector_id: string; store_name: string; hidden: boolean; track_coverage: boolean | null };
// Длъжности (Станислава, 03.12.2026, т.1): общ списък; grafik_staff.position = name (текст).
export type Position = { id: string; name: string; sort_order: number; daily_group_id: string | null; active: boolean };
export type PositionStore = { position_id: string; store_name: string; hidden: boolean };
export type AdminTable = "companies" | "grafik_company_terms" | "grafik_store_company" | "grafik_extra_days" | "grafik_letter_map" | "grafik_vtr_codes";

export interface Repo {
  getUser(id: string): Promise<User | null>;
  listChanges(monthId: string): Promise<ChangeRow[]>;
  insertChange(fields: Record<string, unknown>): Promise<ChangeRow>;
  updateChange(id: string, fields: Record<string, unknown>): Promise<ChangeRow | null>;
  deleteChange(id: string): Promise<boolean>;
  // Поправки на ТРЗ (18.12.2026); без таблицата (преди миграцията) — [].
  listFixes(monthIds: string[]): Promise<FixRow[]>;
  insertFix(fields: Record<string, unknown>): Promise<FixRow>;
  updateFix(id: string, fields: Record<string, unknown>): Promise<FixRow | null>;
  deleteFix(id: string): Promise<boolean>;
  // 23.12.2026: остарелите наведнъж (една заявка — или всички, или нито една); връща колко са изтрити.
  deleteFixes(ids: string[]): Promise<number>;
  // 24.12.2026: много клетки с ЕДНА заявка (upsert по month_id, staff_id, day) — базата записва всички или нито една.
  upsertFixes(rows: Record<string, unknown>[]): Promise<FixRow[]>;
  // Пакет 2А: денят на обекта, отметките му и записът (функцията grafik_daily_save — една транзакция).
  getDaily(store: string, day: string): Promise<DailyRow | null>;
  listMarks(dailyId: string): Promise<MarkRow[]>;
  // Т.5 (Станислава, 03.12.2026): неуточнените отсъствия на обекта в периода — за картата „⚠ Неуточнени“.
  listUnknownMarks(store: string, from: string, to: string): Promise<{ day: string; staff_id: string }[]>;
  dailySave(p: DailySave): Promise<string>;
  periodSave(p: PeriodSave): Promise<number>;
  listAccess(): Promise<AccessRow[]>;
  insertAccess(fields: Record<string, unknown>): Promise<AccessRow>;
  updateAccess(id: string, fields: Record<string, unknown>): Promise<AccessRow | null>;
  deleteAccess(id: string): Promise<boolean>;
  // 23.12.2026: допълнителните получатели; без таблицата (преди миграцията) — [].
  listNotifyExtra(): Promise<NotifyExtra[]>;
  // Вече добавените двойки имейл + обект се прескачат; връща новите.
  insertNotifyExtra(rows: { email: string; store_name: string; created_by: string }[]): Promise<NotifyExtra[]>;
  deleteNotifyExtra(ids: string[]): Promise<NotifyExtra[]>;
  vtrList(): Promise<Vtr[]>;
  storeNames(): Promise<string[]>;
  getMonth(store: string, month: string): Promise<MonthRow | null>;
  ensureMonth(store: string, month: string): Promise<MonthRow>;
  // expectCorr — състоянието на корекцията, което записът очаква; без него — няма започната корекция.
  updateMonth(id: string, fields: Partial<MonthRow>, expectStatus: string, expectCorr?: CorrState | null): Promise<boolean>;
  correctionFinish(p: CorrectionFinish): Promise<boolean>;   // grafik_correction_finish — наведнъж; false → вече не е в това състояние
  listMonths(month: string, stores: string[] | null): Promise<MonthRow[]>;
  rowStats(monthIds: string[]): Promise<Record<string, RowStat>>;
  changeStats(monthIds: string[]): Promise<Record<string, { n: number; open: number }>>;
  userNames(emails: string[]): Promise<Record<string, string>>;
  listRows(monthId: string): Promise<RowRec[]>;
  // 23.12.2026: леките четения за month_stamp — без снимката и без буквите.
  rowVersions(monthId: string): Promise<{ staff_id: string; updated_at: string | null; updated_by: string | null }[]>;
  monthStates(month: string, stores: string[]): Promise<(MonthState & { id: string })[]>;
  upsertRows(rows: RowRec[]): Promise<void>;
  listStaff(store: string): Promise<Staff[]>;
  // Д2 (03.12.2026): хората с official_store = обекта (от всички обекти); null — колоната я няма (преди миграцията).
  listOfficialGuests(store: string): Promise<Staff[] | null>;
  // Д2: подадените / одобрените месеци на обектите — само редовете на снимката (за гостите).
  filedMonths(stores: string[], month: string): Promise<{ id: string; store_name: string; status: string; submitted_by_name: string | null; rows: unknown }[]>;
  // Датите на назначаване / напускане (и майчинство — т.3, 02.12.2026) по обект — броят в месеца се смята тук (staffInMonth).
  staffDates(stores: string[] | null): Promise<{ id?: string; store_name: string; hired_on: string | null; left_on: string | null; maternity_from?: string | null; maternity_to?: string | null; not_in_store_hours?: boolean }[]>;
  // Пакет 1, т.4 — буквите и промените на месеците за „Активни“ (без съдържание към браузъра).
  monthLetters(monthIds: string[]): Promise<{ month_id: string; staff_id: string; letters: string[] }[]>;
  monthChanges(monthIds: string[]): Promise<{ month_id: string; staff_id: string; day: number; actual: string }[]>;
  storeUsers(store: string): Promise<{ email: string | null; display_name?: string | null; active: boolean | null; role?: string | null }[]>;
  // Регионалните на обекта (is_regional + обектът в assigned_stores) — за имейла при връщане (03.12.2026).
  regionalUsers(store: string): Promise<{ email: string | null; display_name?: string | null; active: boolean | null }[]>;
  sendMail(to: string[], subject: string, html: string): Promise<boolean>;
  // 18.12.2026: известие в портала (push през resend-email, таг display_name) и хората по имейл (за ТРЗ).
  sendPush(names: string[], title: string, message: string): Promise<boolean>;
  usersByEmails(emails: string[]): Promise<{ email: string | null; display_name?: string | null; active: boolean | null; assigned_stores?: string[] | null }[]>;
  getStaff(ids: string[]): Promise<Staff[]>;
  insertStaff(fields: Record<string, unknown>): Promise<Staff>;
  updateStaff(id: string, fields: Record<string, unknown>): Promise<Staff | null>;
  setupRaw(store: string): Promise<SetupRaw>;
  // Режим по заповед (22.12.2026): всички обекти в [from, to] (първи числа); без таблицата — [].
  listRegimes(from: string, to: string): Promise<RegimeRow[]>;
  upsertRegimes(rows: Record<string, unknown>[]): Promise<RegimeRow[]>;
  // Маха редовете на обектите за месеца; връща махнатите (за одита).
  deleteRegimes(stores: string[], month: string): Promise<RegimeRow[]>;
  listSeasons(): Promise<SetupRaw["seasons"]>;
  // Буквите, позволени в клетка за магазина: общите + неговите (т.4).
  letterSet(store: string): Promise<string[]>;
  getSector(id: string): Promise<Sector | null>;
  insertSector(fields: Record<string, unknown>): Promise<Sector>;
  updateSector(id: string, fields: Record<string, unknown>): Promise<Sector | null>;
  // Т.7: общите сектори (store_name NULL), вкл. неактивните; без миграцията — [].
  listCommonSectors(): Promise<Sector[]>;
  // Т.7: собствените АКТИВНИ сектори на всички магазини — за проверка на имената при общ сектор.
  listOwnSectors(): Promise<Sector[]>;
  // Т.7: изключенията — на един магазин (store) или всички; без таблицата (стара схема) — [].
  listSectorStore(store?: string): Promise<SectorStore[]>;
  upsertSectorStore(fields: Record<string, unknown>): Promise<SectorStore>;
  // Т.7: кой сектор в кой магазин колко НЕНАПУСНАЛИ души има (left_on NULL или ≥ today).
  sectorStaffCounts(today: string): Promise<Record<string, Record<string, number>>>;
  // Длъжности (03.12.2026): без таблицата (преди миграцията grafik_positions) — null → твърдият списък в екрана.
  listPositions(): Promise<Position[] | null>;
  insertPosition(fields: Record<string, unknown>): Promise<Position>;
  updatePosition(id: string, fields: Record<string, unknown>): Promise<Position | null>;
  listPositionStore(store?: string): Promise<PositionStore[]>;
  upsertPositionStore(fields: Record<string, unknown>): Promise<PositionStore>;
  // Колко души по длъжност (името) × магазин: ненапуснали към today (left_on NULL или ≥ today).
  positionStaffCounts(today: string): Promise<Record<string, Record<string, number>>>;
  adminList(table: AdminTable): Promise<unknown[]>;
  adminInsert(table: AdminTable, fields: Record<string, unknown>): Promise<unknown>;
  adminUpdate(table: AdminTable, id: string, fields: Record<string, unknown>): Promise<unknown | null>;
  adminDelete(table: AdminTable, id: string): Promise<boolean>;
  setStoreCompanyRef(store: string, companyId: string | null): Promise<void>;
  audit(entry: { event: string; user_email: string; user_role: string; store_name: string | null; details: unknown }): Promise<void>;
  // Етап В (27.11.2026): grafik_audit — и четенето; без права за anon (audit_log е четим с публичния ключ).
  gAudit(entry: GAuditEntry): Promise<void>;
  // Т.5 (09.12.2026): ЕГН — само шифърът (grafik_staff_egn, без права за anon / mirror_reader; egn.ts).
  egnGet(staffIds: string[]): Promise<{ staff_id: string; enc: string }[]>;
  egnPut(staffId: string, enc: string, by: string): Promise<void>;
  egnDel(staffId: string): Promise<void>;
  // 27.12.2026: заплатата (grafik_staff_salary, без права за anon / mirror_reader) — само четене и добавяне.
  salaryGet(staffIds: string[]): Promise<SalaryRow[]>;
  salaryAdd(rows: Omit<SalaryRow, "id">[]): Promise<SalaryRow[]>;
  // 27.12.2026: бонусите (grafik_staff_bonus, същите права) — без триене; bonusUpdate сменя САМО ред, който още е в очаквания статус (null — вече не е).
  bonusMonth(month: string): Promise<BonusRow[]>;
  bonusById(id: string): Promise<BonusRow | null>;
  bonusAdd(row: Omit<BonusRow, "id">): Promise<BonusRow>;
  bonusUpdate(id: string, expect: BonusStatus, fields: Partial<BonusRow>): Promise<BonusRow | null>;
  bonusDay(): Promise<string | null>;
  // 23.12.2026: корекциите в работния след подаването (grafik_work_fix) — от since насам, по реда на записа.
  workFixLog(store: string, ym: string, since: string): Promise<{ at: string; user_email: string | null; details: unknown }[]>;
  // 23.12.2026: последното grafik_official_fixes_auto_removed за обекта и месеца (null — няма).
  fixAutoLast(store: string, ym: string): Promise<{ details: unknown } | null>;
  auditList(q: { since: string; email: string | null; store: string | null; limit: number }): Promise<GAuditRow[]>;
  // Етап Б (27.11.2026): ПИН за графика (grafik_pin, без права за anon). Хешът не излиза от repo
  // освен в pinReserve — за сравнението в handler-а.
  pinGet(userId: string): Promise<PinState | null>;
  pinStates(): Promise<(PinState & { user_id: string; email: string | null })[]>;
  pinCreate(userId: string, hash: string): Promise<void>;
  // Атомарно ЗАПАЗВА опит преди сравнението (fails + 1, заключва на 5-ия и 10-ия) — паралелни
  // заявки не могат да пробват повече от позволеното. null — няма ПИН.
  pinReserve(userId: string): Promise<{ granted: boolean; pin_hash: string | null; fails: number; locked_until: string | null; blocked: boolean } | null>;
  pinOk(userId: string): Promise<void>;
  pinUpdateHash(userId: string, hash: string): Promise<void>;
  pinDelete(userId: string): Promise<boolean>;
  hashPin(pin: string): Promise<string>;
  checkPin(pin: string, hash: string): Promise<boolean>;
  // Документи към отсъствия (25.12.2026, grafik_documents + частният bucket grafik-docs).
  storeId(name: string): Promise<string | null>;
  listDocs(store: string, month: string): Promise<DocRow[]>;
  getDoc(id: string): Promise<DocRow | null>;
  insertDoc(fields: Record<string, unknown>): Promise<DocRow>;
  updateDoc(id: string, fields: Record<string, unknown>, was: string | null, open?: boolean): Promise<DocRow | null>;   // was — очакваният apply_state, open — още ли е необработен; друго → null
  deleteDoc(id: string, onlyOpen: boolean): Promise<boolean>;      // onlyOpen — само ако не е обработен
  // null — хранилището отказа (подписите) / файла го няма (docInfo: размерът и видът са от хранилището).
  docSignUpload(path: string): Promise<string | null>;
  docSignUrl(path: string, seconds: number): Promise<string | null>;
  docInfo(path: string): Promise<{ size: number; mime: string } | null>;
  docRemove(path: string): Promise<void>;
  docFiles(folder: string): Promise<{ path: string; created_at: string | null }[]>;
  // Документи на персонала (30.12.2026, grafik_staff_documents; файловете — в същия bucket).
  sdocList(store: string): Promise<SDocRow[]>;                     // всички на обекта, на страници
  sdocInbox(done: boolean, limit: number): Promise<{ rows: SDocRow[]; count: number }>;   // всички обекти, най-новите
  sdocCount(): Promise<number>;                                    // необработените
  sdocGet(id: string): Promise<SDocRow | null>;
  sdocInsert(fields: Record<string, unknown>): Promise<SDocRow>;
  sdocUpdate(id: string, fields: Record<string, unknown>, open: boolean): Promise<SDocRow | null>;   // open — очакваното състояние; друго → null
  sdocDelete(id: string, onlyOpen: boolean): Promise<boolean>;
}
export type SDocRow = {
  id: string; store_name: string; staff_id: string; doc_type: string; doc_date: string; note: string | null;
  file_path: string; file_name: string; file_size: number; mime: string; uploaded_by: string; uploaded_by_email: string; uploaded_at: string;
  processed_by: string | null; processed_at: string | null;
};
export type DocRow = {
  id: string; store_name: string; month: string; staff_id: string; date_from: string; date_to: string; doc_type: string;
  file_path: string; file_name: string | null; file_size: number | null; mime: string | null; uploaded_by: string | null; uploaded_at: string;
  // Етап 2 (миграция grafik_dokumenti_2): какво е станало с графика.
  apply_state?: "applied" | "pending_trz" | "accepted" | "rejected" | null; applied_days?: DocCell[] | null;
  reviewed_by?: string | null; reviewed_at?: string | null; reject_reason?: string | null; mismatch_note?: string | null;
  processed_by?: string | null; processed_at?: string | null;      // етап 3 (миграция grafik_dokumenti_3): NULL — необработен
};
// Заплата на служител — евро, НЕТО (27.12.2026, миграция grafik_staff_salary). Нова сума / потвърждаване = нов ред.
export type SalaryRow = { id: string; staff_id: string; amount: number; valid_from: string; min_wage: boolean; status: "proposal" | "confirmed";
  set_by: string; set_at: string; note: string | null };
// Бонус на служител за месец — евро, НЕТО (27.12.2026, миграция grafik_staff_bonus). granted — начислен от admin (proposed_* са null).
export type BonusStatus = "proposed" | "accepted" | "rejected" | "withdrawn" | "granted";
export type BonusRow = { id: string; staff_id: string; month: string; amount: number; reason: string; status: BonusStatus;
  proposed_by: string | null; proposed_at: string | null; decided_by: string | null; decided_at: string | null; decide_note: string | null };
export type DocCell = { staff_id: string; day: number; was: string; now: string };
export type GAuditEntry = {
  event: string; user_email: string; user_role: string; grafik_kind: string; store_name: string | null;
  month: string | null; success: boolean; details: unknown; dedup_key: string | null;
};
export type GAuditRow = GAuditEntry & { id: number; at: string };
export type PinState = { fails: number; locked_until: string | null; blocked: boolean; set_at?: string | null; last_ok_at?: string | null };

export class HttpError extends Error {
  constructor(public status: number, public reason: string, message: string, public extra?: Record<string, unknown>) { super(message); }
}

// ── Чисти помощни функции ─────────────────────────────────────────────────
export function accessEmails(rows: AccessRow[], list: AccessList): string[] {
  return rows.filter((r) => r.list === list).map((r) => String(r.email).trim().toLowerCase());
}
export const ROLE_LABEL: Record<GrafikRole, string> = { view: "преглед", trz: "ТРЗ", edit: "редакция" };
function needRole(v: unknown): GrafikRole {
  if (v === "view" || v === "trz" || v === "edit") return v;
  throw new HttpError(400, "bad_request", "Ролята е view, trz или edit.");
}
// Имейл за списъците: малки букви, без интервали, точно едно „@“ и точка в домейна.
export const ACCESS_EMAIL_RE = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

// Ролята на имейла по редовете на grafik_access. След миграцията имейлът е в точно един ред;
// дотогава (и ако все пак има два) печели по-тясната: trz > view > edit (beta = edit).
export function roleOf(rows: AccessRow[], email: string): GrafikRole | null {
  const e = String(email || "").trim().toLowerCase();
  const mine = rows.filter((r) => String(r.email || "").trim().toLowerCase() === e).map((r) => r.list);
  if (!e || !mine.length) return null;
  if (mine.indexOf("trz") >= 0) return "trz";
  if (mine.indexOf("view") >= 0) return "view";
  if (mine.indexOf("edit") >= 0 || mine.indexOf("beta") >= 0) return "edit";
  return null;
}
export function canResetPinOf(rows: AccessRow[], email: string): boolean {
  const e = String(email || "").trim().toLowerCase();
  return rows.some((r) => String(r.email || "").trim().toLowerCase() === e && r.can_reset_pin === true);
}

const accessRowOf = (rows: AccessRow[], email: string) => {
  const e = String(email || "").trim().toLowerCase();
  return rows.filter((r) => !!e && String(r.email || "").trim().toLowerCase() === e);
};
export const asManagerOf = (rows: AccessRow[], email: string): boolean => accessRowOf(rows, email).some((r) => r.as_manager === true);
export const skipStoresOf = (rows: AccessRow[], email: string): string[] =>
  ([] as string[]).concat(...accessRowOf(rows, email).map((r) => Array.isArray(r.skip_stores) ? r.skip_stores : []));
// Регионалните на обекта (за писмата) без тези, на които обектът е изключен в графика.
const regionalFor = <T extends { email: string | null }>(rows: AccessRow[], people: T[], store: string): T[] =>
  people.filter((u) => skipStoresOf(rows, String(u.email || "")).indexOf(store) < 0);

// Ролята в графика има предимство пред ролята в портала: admin с „view“ не пише и не администрира.
export function resolveAccess(u: User, grole: GrafikRole | null, canResetPin = false, own_: { asManager?: boolean; skipStores?: string[] } = {}): Access | HttpError {
  const email = String(u.email || "").trim().toLowerCase();
  if (u.active === false) return new HttpError(403, "inactive", "Акаунтът е неактивен.");
  if (!email || !grole) return new HttpError(403, "not_beta", "Модулът „Работен график“ още не е отворен за този акаунт.");
  const base = { uid: u.id, email, name: u.display_name || email, role: u.role || "" };
  if (grole === "trz") return { ...base, kind: "trz", readAll: true, read: [], edit: [], canAdmin: false, canReopen: false, canResetPin };
  if (grole === "view") return { ...base, kind: "view", readAll: true, read: [], edit: [], canAdmin: false, canReopen: false, canResetPin };
  // edit — по правата в портала, както досега.
  const assigned = Array.isArray(u.assigned_stores) ? u.assigned_stores.filter((s) => typeof s === "string" && s) : [];
  // skip_stores стеснява само правото — видът се решава по пълния списък: регионален admin без останали обекти
  // не бива да стане пълен admin.
  const skip = own_.skipStores || [], mine = assigned.filter((s) => skip.indexOf(s) < 0);
  // Пакет 1, т.8 (решение на Тенчо 27.11.2026): регионален (is_regional + assigned_stores) пише само в своите
  // обекти, дори ролята му в портала да е admin; чужди — само четене. Не одобрява и не администрира графика
  // (иначе „✔ Одобри“ / картата биха писали и в чужди обекти). Admin без is_regional — всички, както досега.
  if (u.role === "admin" && u.is_regional && assigned.length) return { ...base, kind: "regional", readAll: true, read: [], edit: mine, canAdmin: false, canReopen: true, canResetPin };
  if (u.role === "admin") return { ...base, kind: "admin", readAll: true, read: [], edit: "all", canAdmin: true, canReopen: true, canResetPin: true };
  if (u.is_regional && assigned.length) return { ...base, kind: "regional", readAll: false, read: mine, edit: mine, canAdmin: false, canReopen: true, canResetPin };
  const own = u.store_name ? [u.store_name] : [];
  if (u.role === "manager" || own_.asManager === true) return { ...base, kind: "manager", readAll: false, read: own, edit: own, canAdmin: false, canReopen: false, canResetPin };
  return { ...base, kind: "viewer", readAll: false, read: own, edit: [], canAdmin: false, canReopen: false, canResetPin };
}

// Първият ден на текущия месец по българско време (ГГГГ-ММ-01).
export function sofiaMonthStart(nowS: number): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia", year: "numeric", month: "2-digit" }).formatToParts(new Date(nowS * 1000));
  const y = p.filter((x) => x.type === "year")[0].value, m = p.filter((x) => x.type === "month")[0].value;
  return y + "-" + m + "-01";
}
export const canRead = (a: Access, store: string) => a.readAll || a.read.indexOf(store) >= 0;
export const canEdit = (a: Access, store: string) => a.edit === "all" || a.edit.indexOf(store) >= 0;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
// "2026-11" → { start: "2026-11-01", end: "2026-11-30", days: 30 }
export function parseMonth(v: unknown): { start: string; end: string; days: number; prev: string } | null {
  if (typeof v !== "string") return null;
  const m = v.match(MONTH_RE);
  if (!m) return null;
  const y = +m[1], mo = +m[2];
  if (y < 2020 || y > 2100) return null;
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const pad = (n: number) => (n < 10 ? "0" : "") + n;
  const py = mo === 1 ? y - 1 : y, pm = mo === 1 ? 12 : mo - 1;
  return { start: y + "-" + pad(mo) + "-01", end: y + "-" + pad(mo) + "-" + pad(days), days, prev: py + "-" + pad(pm) };
}

// Валиден ли е записът към датата d (YYYY-MM-DD). NULL = без граница.
export function validAt(r: Dated, d: string): boolean {
  return (!r.valid_from || r.valid_from <= d) && (!r.valid_to || r.valid_to >= d);
}

// Сезонът на подаден / одобрен месец — от снимката (header.season): заповедта и подразбирането после не го менят
// (22.12.2026). Чернова (вкл. върната) — null. Изгледът на ТРЗ за върнат месец е със статус „submitted“.
export function seasonPin(row: MonthRow | null | undefined): string | null {
  if (!row || row.status === "draft" || !isObj(row.snapshot) || !isObj(row.snapshot.header)) return null;
  const s = (row.snapshot.header as Record<string, unknown>).season;
  return typeof s === "string" && s ? s : null;
}
// Сезонът на месеца за обекта (22.12.2026): заповедта (grafik_store_regime) бие подразбирането (grafik_vtr_seasons),
// само ако е за същия сезон (зима ↔ зима) и ВТР-то я познава; иначе — подразбирането.
export function regimeSeason(raw: SetupRaw, vtr: string | null, start: string) {
  const mo = String(+start.slice(5, 7));
  const row = vtr ? raw.seasons.filter((s) => s.vtr_id === vtr && validAt(s, start))[0] : undefined;
  const def = row ? row.months[mo] || null : null;
  const known = row ? Object.keys(row.labels || {}).concat(Object.keys(row.months).map((k) => row.months[k])) : [];
  const ord = def ? (raw.regimes || []).filter((r) => r.month === start && r.regime.charAt(0) === def.charAt(0) && known.indexOf(r.regime) >= 0)[0] || null : null;
  const label = (c: string | null) => c ? ((row && row.labels && row.labels[c]) || c) : null;
  return { row, def, ord, label, allowed: def ? Array.from(new Set(known)).filter((k) => k.charAt(0) === def.charAt(0)).sort() : [] };
}
// Дружество без правилник към месеца (26.12.2026): „няма правилник (ВТР) за ТЦД 2“ — името съкратено, както го ползват.
export function noVtrText(company: string | null | undefined): string {
  const n = String(company || "").replace(/["„“”]/g, "").replace(/\s+(ЕООД|ООД|ЕАД|АД)$/i, "").trim(), t = /ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА\s+(\d+)$/i.exec(n);
  return "няма правилник (ВТР) за " + (t ? "ТЦД " + t[1] : n || "дружеството");
}
// Дружество, утвърдил, ВТР, кодове, сезон и буква → код, валидни към първия ден на месеца.
// pin — сезонът от снимката на подаден месец (seasonPin): бие заповедта и подразбирането.
export function resolveSetup(raw: SetupRaw, start: string, end: string, pin?: string | null) {
  const sc = raw.storeCompany.filter((r) => validAt(r, start))[0] || null;
  const company = sc ? raw.companies.filter((c) => c.id === sc.company_id)[0] || null : null;
  const term = company ? raw.terms.filter((t) => t.company_id === company.id && validAt(t, start))[0] || null : null;
  const vtr = term ? term.vtr_id : null;
  const so = regimeSeason(raw, vtr, start);
  const season = pin || (so.ord ? so.ord.regime : so.def);
  const missing: string[] = [];
  if (!sc) missing.push("обект → дружество");
  if (sc && !company) missing.push("дружество");
  if (company && !company.name) missing.push("име на дружеството");
  if (company && !company.addr) missing.push("адрес на дружеството");
  if (company && !term) missing.push("утвърдил / ВТР");
  return {
    // 26.12.2026 (логистичните складове): дружество без ВТР — готовият текст за екрана и отказа на „Подай“; иначе null.
    no_vtr: company && !term ? noVtrText(company.name) : null,
    company: company ? { id: company.id, name: company.name, eik: company.eik, mol: company.mol, addr: company.addr } : null,
    store: sc ? { blank_name: sc.blank_name, address: sc.address } : null,
    approver: term ? term.approver : null,
    vtr_id: vtr,
    season,
    // Пълното име за екрана (grafik_vtr_seasons.labels) — „З1“ се чете като „31“. Кодът остава вътрешен.
    season_label: so.label(season),
    // Откъде е сезонът (22.12.2026): „snapshot“ — подаденият месец; „order“ — заповед (основание, кой, кога); „default“.
    season_source: pin ? "snapshot" : so.ord ? "order" : season ? "default" : null,
    season_basis: !pin && so.ord ? { basis: so.ord.basis, set_by_name: so.ord.set_by_name, set_at: so.ord.set_at } : null,
    codes: vtr ? raw.codes.filter((c) => c.vtr_id === vtr && validAt(c, start)).sort((a, b) => a.sort_order - b.sort_order) : [],
    letter_map: vtr ? letterRows(raw.letterMap, vtr, start) : [],
    extra_days: raw.extraDays.filter((e) => e.day >= start && e.day <= end),
    // Празничните смени (А1 / А2 / А3 …): само дните на месеца и само кодове, които ВТР-то има към месеца —
    // иначе буквата се превежда по сезона, както досега (решение 01.12.2026, т.2).
    day_codes: vtr ? (raw.dayCodes || []).filter((d) => d.day >= start && d.day <= end &&
      raw.codes.some((c) => c.vtr_id === vtr && c.code === d.code && validAt(c, start))).map((d) => ({ day: d.day, code: d.code })) : [],
    // Число → код (10.12.2026): само редовете, чийто код ВТР-то има към месеца, е работен, със същите часове
    // и за сезона на месеца — същото филтриране като GrafikEngine.prepare.
    hours_codes: vtr ? (raw.hoursCodes || []).filter((r) => raw.codes.some((c) => c.vtr_id === vtr && c.code === r.code && validAt(c, start) &&
      c.kind === "work" && c.hours !== null && +c.hours === r.hours &&
      (!c.seasons || !c.seasons.length || (!!season && c.seasons.indexOf(season.charAt(0)) >= 0)))) : [],
    sectors: storeSectors(raw.sectors || [], raw.sectorStore || []),
    // Длъжности (03.12.2026): null → екранът ползва твърдия списък (GR_POSITIONS).
    positions: raw.positions ? storePositions(raw.positions, raw.positionStore || []) : null,
    missing,
  };
}

// Т.7 (03.12.2026): секторите на магазина = общите (store_name NULL) + собствените активни.
// Общият носи изключението на магазина: hidden (остава в списъка, за да се чете името на заварен ред —
// екранът не го предлага) и track_coverage (NULL → общото). Изключен ОБЩ сектор също остава — hidden и
// inactive: напуснали и минали месеци пазят sector_id към него и не бива да станат „Без сектор“.
// Собственият изключен (слетите при миграцията) — не: хората им са преместени. repo.setupRaw вече е
// махнал чуждите магазини.
export function storeSectors(secs: Sector[], ov: SectorStore[]) {
  const by: Record<string, SectorStore> = {}; ov.forEach((o) => { by[o.sector_id] = o; });
  return secs.filter((x) => x.active || x.store_name === null).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "bg"))
    .map((x) => {
      const common = x.store_name === null, o = common ? by[x.id] : undefined;
      const tc = o && typeof o.track_coverage === "boolean" ? o.track_coverage : x.track_coverage !== false;
      const r: { id: string; name: string; sort_order: number; track_coverage: boolean; common: boolean; hidden: boolean; inactive?: true } =
        { id: x.id, name: x.name, sort_order: x.sort_order, track_coverage: tc, common, hidden: !!(o && o.hidden) || !x.active };
      if (!x.active) r.inactive = true;
      return r;
    });
}
// Длъжностите на магазина (Станислава, 03.12.2026, т.1): общият списък с изключението на магазина.
// Скрита / изключена остава в списъка (hidden) — за името на заварен човек; екранът не я предлага.
// daily_group — името на длъжността, в чийто ред се брои в дневните сборове (едно ниво).
export function storePositions(list: Position[], ov: PositionStore[]) {
  const by: Record<string, PositionStore> = {}; ov.forEach((o) => { by[o.position_id] = o; });
  const nm: Record<string, string> = {}; list.forEach((p) => { nm[p.id] = p.name; });
  return list.slice().sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "bg")).map((p) => {
    const r: { id: string; name: string; sort_order: number; daily_group: string | null; hidden: boolean; inactive?: true } =
      { id: p.id, name: p.name, sort_order: p.sort_order, daily_group: p.daily_group_id ? nm[p.daily_group_id] || null : null, hidden: !!(by[p.id] && by[p.id].hidden) || !p.active };
    if (!p.active) r.inactive = true;
    return r;
  });
}
// Длъжността на човек: от списъка, видима в магазина. Непроменената (curName) минава винаги —
// заварен човек с изключена / скрита длъжност се записва, без да я сменя. Без таблицата — без проверка.
async function checkPosition(repo: Repo, v: unknown, store: string, curName: string | null): Promise<void> {
  if (v === undefined || v === null || v === "") return;
  if (typeof v !== "string") throw new HttpError(400, "bad_request", "Длъжността е текст.");
  const name = v.trim();
  if (name === (curName || "").trim()) return;
  const list = await repo.listPositions();
  if (list === null) return;
  const p = list.filter((x) => x.name === name)[0];
  if (!p) throw new HttpError(400, "bad_request", "Длъжност „" + name + "“ няма в списъка (Администрация → „📆 График“ → длъжности).");
  if (!p.active) throw new HttpError(400, "bad_request", "Длъжност „" + name + "“ е изключена.");
  if ((await repo.listPositionStore(store)).some((o) => o.position_id === p.id && o.hidden)) throw new HttpError(400, "bad_request", "Длъжност „" + name + "“ е скрита за този магазин.");
}
// Д2 — „Официално на обект“ в load_month (Станислава т.2, решения на Тенчо 03.12.2026):
//   elsewhere — хората на ТОЗИ обект, официално в друг: излизат от официалния график / Excel за ТРЗ /
//               присъствената на този обект (екранът — с бадж). Подаден месец — по СНИМКАТА (official_store
//               се щампова в редовете й при „Подай“), чернова — по живия персонал;
//   guests    — хората на ДРУГ обект от същото дружество, официално тук: САМО подаденото — редовете от
//               снимката на работния обект с official_store = този + промените им; ръководителят тук ги
//               вижда само за четене;
//   missing   — живите с official_store = този, чийто работен обект не е подаден (или е върнат) за месеца →
//               Excel за ТРЗ / присъствената СПИРАТ с текст кой липсва (т.1);
//   choices   — обектите в същото дружество днес (за полето; само admin / регионалният, който пише тук).
// Без история в grafik_staff: подаденият месец пази тогавашната стойност в снимката, затова смяна днес
// не пренарежда минали подадени / одобрени месеци (хванато от кросфайловия преглед 04.12.2026). Снимка
// отпреди миграцията (редовете без ключа) — без официален друг обект.
// null — колоната я няма (преди миграцията grafik_staff_official): всичко — както досега.
export async function officialOf(repo: Repo, acc: Access, store: string, m: { start: string; end: string }, staff: Staff[], shown: MonthRow | null, nowS: number) {
  const live = await repo.listOfficialGuests(store);
  if (live === null) return null;
  const isOff = (v: unknown, not: string) => typeof v === "string" && !!v && v !== not;
  const elsewhere: Record<string, string> = {};
  const own = shown && isFiled(shown) ? snapRows(shown) : null;
  if (own) own.forEach((r) => { if (isOff(r.official_store, store)) elsewhere[String(r.staff_id)] = String(r.official_store); });
  else staff.forEach((s) => { if (isOff(s.official_store, store)) elsewhere[s.id] = String(s.official_store); });
  const links = await storeCompanies(repo);
  const mine = links.filter((l) => l.store_name === store && validAt(l, m.start))[0];
  const peers = mine ? links.filter((l) => l.store_name !== store && l.company_id === mine.company_id && validAt(l, m.start)).map((l) => l.store_name) : [];
  const filed = peers.length ? await repo.filedMonths(peers, m.start) : [];
  const guests: Record<string, unknown>[] = [], missing: { store: string; staff_id: string; name: string }[] = [];
  for (const mo of filed.slice().sort((a, b) => a.store_name < b.store_name ? -1 : 1)) {
    const rows = (Array.isArray(mo.rows) ? mo.rows as Record<string, unknown>[] : []).filter((r) => isObj(r) && r.official_store === store);
    if (!rows.length) continue;
    const ids = rows.map((r) => String(r.staff_id));
    const ch = (await repo.listChanges(mo.id)).filter((c) => ids.indexOf(c.staff_id) >= 0);
    // Поправките на ТРЗ (18.12.2026) — пазят се в месеца на работния обект (решение В), идват с госта.
    const fx = (await repo.listFixes([mo.id])).filter((f) => ids.indexOf(f.staff_id) >= 0);
    const emp = empOf(await repo.getStaff(ids), m);                // 29.12.2026: напуснал / назначен в месеца — без дните извън датите
    guests.push({ store: mo.store_name, status: mo.status, submitted_by_name: mo.submitted_by_name ?? null, rows, changes: ch, fixes: fx, emp });
  }
  const filedStores = filed.map((x) => x.store_name);
  live.filter((g) => g.store_name !== store && staffInMonth(g, m.start, m.end) && filedStores.indexOf(g.store_name) < 0)
    .sort((a, b) => a.store_name < b.store_name ? -1 : a.store_name > b.store_name ? 1 : 0)
    .forEach((g) => missing.push({ store: g.store_name, staff_id: g.id, name: String(g.full_name || g.short_name || "") }));
  let choices: string[] | null = null;
  if ((acc.kind === "admin" || acc.kind === "regional") && canEdit(acc, store)) {
    const day = sofiaToday(nowS), names = await repo.storeNames();
    choices = names.filter((s) => s !== store && !companyMismatch(links, store, s, day));
  }
  return { elsewhere, guests, missing, choices };
}
// 29.12.2026: датите на хората, чийто период на работа не покрива целия месец — за GrafikEngine.empCut (само дати, по staff_id).
export function empOf(staff: Staff[], m: { start: string; end: string }) {
  const o: Record<string, Record<string, unknown>> = {};
  staff.forEach((s) => {
    if ((typeof s.hired_on === "string" && s.hired_on > m.start) || (typeof s.left_on === "string" && s.left_on < m.end)) {
      o[s.id] = { hired_on: s.hired_on ?? null, left_on: s.left_on ?? null, maternity_from: s.maternity_from ?? null, maternity_to: s.maternity_to ?? null };
    }
  });
  return o;
}
function snapRows(mo: MonthRow): Record<string, unknown>[] | null {
  const s = isObj(mo.snapshot) ? mo.snapshot as Record<string, unknown> : null;
  return s && Array.isArray(s.rows) ? (s.rows as unknown[]).filter(isObj) as Record<string, unknown>[] : null;
}
// Официално на обект (03.12.2026): двата обекта — в едно дружество към датата (бланката, ЕИК, утвърдил са
// общи; различно е само името на обекта). null — може; иначе текстът на отказа.
type StoreCompany = { store_name: string; company_id: string } & Dated;
const storeCompanies = async (repo: Repo) => (await repo.adminList("grafik_store_company")) as StoreCompany[];
export async function officialCompanyError(repo: Repo, work: string, official: string, day: string): Promise<string | null> {
  return companyMismatch(await storeCompanies(repo), work, official, day);
}
function companyMismatch(links: StoreCompany[], work: string, official: string, day: string): string | null {
  const at = (s: string) => links.filter((l) => l.store_name === s && validAt(l, day))[0] || null;
  const a = at(work), o = at(official);
  if (!a) return "„" + work + "“ няма дружество към " + day + " (Администрация → „📆 График“).";
  if (!o) return "„" + official + "“ няма дружество към " + day + " (Администрация → „📆 График“).";
  if (a.company_id !== o.company_id) return "„" + work + "“ и „" + official + "“ са в различни дружества — официалният обект е в същото дружество.";
  return null;
}
const sectorKey = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
const sectorName = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

// Буква → код за месеца (т.4, 02.12.2026): общите редове + редовете на магазина (repo.setupRaw вече е махнал
// чуждите магазини). Магазинният ред бие общия за същата буква × вид ден × договор — само докато е валиден.
const timeHm = (t: unknown): string | null => (typeof t === "string" && t ? t.slice(0, 5) : null);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : +(v as number));
export function letterRows(rows: SetupRaw["letterMap"], vtr: string, start: string) {
  const live = rows.filter((l) => l.vtr_id === vtr && validAt(l, start));
  const key = (l: { letter: string; day_kind: string; hours_per_day?: number | null }) => l.letter + "|" + l.day_kind + "|" + (l.hours_per_day ?? "");
  const own = new Set(live.filter((l) => l.store_name).map(key));
  // Новите полета — само когато са зададени: заварен ред излиза точно както досега (двигателят ползва подразбирането).
  return live.filter((l) => l.store_name || !own.has(key(l))).map((l) => {
    const o: { letter: string; day_kind: string; code: string; hours_per_day: number | null; internal_hours?: number; internal_start?: string;
      internal_end?: string; flex?: boolean; in_hint?: boolean; store?: true } = { letter: l.letter, day_kind: l.day_kind, code: l.code, hours_per_day: l.hours_per_day ?? null };
    const ih = numOrNull(l.internal_hours), st = timeHm(l.internal_start), en = timeHm(l.internal_end);
    if (ih !== null) o.internal_hours = ih;
    if (st && en) { o.internal_start = st; o.internal_end = en; }
    if (typeof l.flex === "boolean") o.flex = l.flex;
    if (typeof l.in_hint === "boolean") o.in_hint = l.in_hint;
    if (l.store_name) o.store = true;
    return o;
  });
}

// Клетка в графика: буква от grafik_letter_map, число (от 16.12.2026 — 0,5 … 24 през 0,5, „10,5“; дотогава 1–12;
// колона BD в бланката) или празно. Всичко друго → изрична грешка, не тихо. Същото като GrafikEngine.HOURS_RE.
export const HOURS_RE = /^(?:[1-9]|1\d|2[0-4]|\d,5|1\d,5|2[0-3],5)$/;
// Число → код (решение на Тенчо 10.12.2026 след ТРЗ): в работния график числото е толкова часа, в официалния —
// първият ред от app_settings.grafik_hours_codes с тези часове за вида ден (Л / З1 / З2 / Н; без days — всеки).
// Няма такъв → от 16.12.2026 обикновената смяна по договора (ordinaryCode); „N ч. на дд.мм — няма смяна с толкова
// часа“ спира „Подай“ само ако и нея я няма (договор без букви). Същото като GrafikEngine.hoursCode / officialCode.
export type HoursCode = { hours: number; code: string; days: string[] | null };
export function parseHoursCodes(arr: unknown): HoursCode[] {
  if (!Array.isArray(arr)) return [];
  return arr.filter((x) => x && typeof x.code === "string" && x.code && typeof x.hours === "number" && x.hours > 0)
    .map((x) => ({ hours: +x.hours, code: String(x.code),
      days: Array.isArray(x.days) && x.days.length ? x.days.filter((d: unknown) => typeof d === "string") : null }));
}
// Празничната смяна първа (решение на Тенчо 10.12.2026): на дата от day_codes число със същите часове като
// кода на деня → този код (7 на 24.12 → А1, 6 на 31.12 → А3); иначе — таблицата.
export type HoursSetup = { season: string | null; hours_codes?: HoursCode[]; day_codes?: { day: string; code: string }[];
  codes?: { code: string; hours: number | string | null; kind: string }[];
  letter_map?: { letter: string; day_kind: string; code: string; hours_per_day?: number | null }[] };
// hpd (17.12.2026, решение на Тенчо): при договор под 8 ч. — само код с часове ≤ договора; иначе "" (обикновената смяна).
// Същото като GrafikEngine.hoursCode.
export function hoursCode(setup: HoursSetup, v: string, sunday: boolean, date?: string, hpd?: number): string {
  if (!HOURS_RE.test(v)) return "";
  const h = +v.replace(",", "."), dk = sunday ? "Н" : (setup.season || "");
  if (hpd && hpd < 8 && h > hpd) return "";
  const dc = date ? (setup.day_codes || []).filter((d) => d.day === date)[0] : undefined;
  const dck = dc ? (setup.codes || []).filter((c) => c.code === dc.code)[0] : undefined;
  if (dc && dck && dck.kind === "work" && dck.hours !== null && +dck.hours === h) return dc.code;
  const r = (setup.hours_codes || []).filter((x) => x.hours === h && (!x.days || x.days.indexOf(dk) >= 0))[0];
  return r ? r.code : "";
}
/* Работният график е свободен (решение на Тенчо 16.12.2026; отменя grafik-chisla от 11.12): работен ден без законов
   код за договора и вида ден влиза в официалния с обикновената смяна по договора — буквата „П“ за договора и вида
   ден (8 ч.: делник Д1/З, неделя Д6/2; 4 ч.: Д5/1 — без ред за неделя → този за сезона); при 8 ч. на дата с празнична
   смяна — А1 / А2 / А3. '' — договорът няма букви. Същото като GrafikEngine.ordinaryCode. */
export function ordinaryCode(setup: HoursSetup, hpd: number, sunday: boolean, date?: string): string {
  const h8 = !hpd || +hpd === 8;
  if (h8 && date) {
    const dc = (setup.day_codes || []).filter((d) => d.day === date)[0];
    if (dc) return dc.code;
  }
  const mine = (setup.letter_map || []).filter((l) => l.letter === "П" && (h8 ? (l.hours_per_day === null || l.hours_per_day === undefined) : +(l.hours_per_day as number) === +hpd));
  const at = (k: string | null) => mine.filter((l) => l.day_kind === k)[0];
  const r = (sunday ? at("Н") : undefined) || at(setup.season);
  return r ? r.code : "";
}
export function hoursMsg(v: string, date: string): string {
  return v + " ч. на " + date.slice(8, 10) + "." + date.slice(5, 7) + " — няма смяна с толкова часа";
}
export function badCells(letters: unknown, days: number, allowed: string[]): string[] | null {
  if (!Array.isArray(letters) || letters.length > 31) return null;
  const out: string[] = [];
  letters.forEach((v, i) => {
    if (typeof v !== "string") { out.push((i + 1) + ": не е текст"); return; }
    if (v === "") return;
    if (i >= days) { out.push((i + 1) + ": денят не е в месеца"); return; }
    if (allowed.indexOf(v) < 0 && !HOURS_RE.test(v)) out.push((i + 1) + ": „" + v + "“");
  });
  return out;
}

export function checkLocked(locked: unknown, days: number): boolean {
  if (locked === undefined || locked === null) return true;
  if (!isObj(locked)) return false;
  return Object.keys(locked).every((k) => /^\d{1,2}$/.test(k) && +k >= 1 && +k <= days &&
    typeof (locked as Record<string, unknown>)[k] === "string" && ((locked as Record<string, string>)[k]).length <= 8);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

// Бели списъци.
// sector — старият текст от бланката (история на импорта); екранът пише sector_id (grafik_sectors).
export const STAFF_FIELDS = ["short_name", "full_name", "contract_title", "position", "sector", "sector_id", "hours_per_day", "hired_on", "left_on", "sort_order", "note", "maternity_from", "maternity_to", "not_in_store_hours", "first_shift_only"] as const;

// Секторът трябва да е от същия магазин и активен.
// Секторът е собствен на магазина или общ, който не е скрит при него (т.7). Скрит общ се приема само
// непроменен — човекът вече е в него (curId — сегашният sector_id на реда; нов ред — null).
async function checkSector(repo: Repo, v: unknown, store: string, curId: string | null = null): Promise<void> {
  if (v === undefined || v === null) return;
  const sec = await repo.getSector(uuid(v, "sector_id"));
  if (!sec || !sec.active || (sec.store_name !== null && sec.store_name !== store)) throw new HttpError(400, "bad_request", "Секторът не е от този магазин.");
  if (sec.store_name === null && sec.id !== curId) {
    const o = (await repo.listSectorStore(store)).filter((x) => x.sector_id === sec.id)[0];
    if (o && o.hidden) throw new HttpError(400, "bad_request", "Секторът „" + sec.name + "“ е скрит за този магазин.");
  }
}
export const ADMIN_FIELDS: Record<AdminTable, readonly string[]> = {
  companies: ["name", "eik", "mol", "addr"],
  grafik_company_terms: ["company_id", "vtr_id", "approver", "valid_from", "valid_to"],
  grafik_store_company: ["store_name", "company_id", "blank_name", "address", "valid_from", "valid_to"],
  grafik_extra_days: ["day", "store_name", "note"],
  grafik_letter_map: ["code", "valid_from", "valid_to"], // само смяна на кода (напр. М → …); новите букви — letter_save (т.4)
  grafik_vtr_codes: [],                                  // само през code_save (т.4) — admin_save не пише тук
};
const ADMIN_INSERTABLE: AdminTable[] = ["companies", "grafik_company_terms", "grafik_store_company", "grafik_extra_days"];
const ADMIN_DELETABLE: AdminTable[] = ["grafik_extra_days"];

function pick(fields: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!isObj(fields)) throw new HttpError(400, "bad_request", "fields трябва да е обект.");
  const keys = Object.keys(fields);
  if (!keys.length) throw new HttpError(400, "bad_request", "fields е празен.");
  const bad = keys.filter((k) => allowed.indexOf(k) < 0);
  if (bad.length) throw new HttpError(400, "bad_request", "Непозволено поле: " + bad.join(", ") + ".");
  return { ...fields };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(v: unknown, what: string): string {
  if (typeof v !== "string" || !UUID_RE.test(v)) throw new HttpError(400, "bad_request", "Невалиден " + what + ".");
  return v;
}

// Същото правило като GrafikEngine.inMonth: не е напуснал преди първия ден и не е назначен след последния.
export function staffInMonth(s: Record<string, unknown>, start: string, end: string): boolean {
  const left = typeof s.left_on === "string" ? s.left_on : null, hired = typeof s.hired_on === "string" ? s.hired_on : null;
  return !(left && left < start) && !(hired && hired > end);
}

// ── Майчинство (т.3, решение на Тенчо 02.12.2026, избор 1 — А) ──────────────────────────
// Един период в grafik_staff: от – до вкл.; без „до“ — без известен край. Дните в него: код „Майч“,
// извън нормата, „Подай“ и „Активни“; в „✅ Днес“ човекът не се отбелязва. Същото като
// GrafikEngine.inMaternity в браузъра.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function inMaternity(s: Record<string, unknown>, date: string): boolean {
  const f = typeof s.maternity_from === "string" ? s.maternity_from : null, t = typeof s.maternity_to === "string" ? s.maternity_to : null;
  return !!f && date >= f && !(t && date > t);
}
// Т.6 (02.12.2026): „Не влиза в човекочасовете на обекта“ (регионален, назначен на обекта). Такъв човек
// не е в „Активни“, не се отбелязва в „✅ Днес“ и не е „липсващ“ там; остава в графика, ТРЗ и нормата.
export const outOfStoreHours = (s: Record<string, unknown>) => s.not_in_store_hours === true;
// Проверката на периода (ограничението в базата е grafik_staff_maternity_check — тук с ясен текст).
export function maternityError(f: unknown, t: unknown): string | null {
  for (const v of [f, t]) {
    if (v !== null && v !== undefined && (typeof v !== "string" || !DATE_RE.test(v) || new Date(v + "T00:00:00Z").toISOString().slice(0, 10) !== v)) return "Невалидна дата за майчинство.";
  }
  if (t && !f) return "Майчинство „до“ без „от“ — попълни началото.";
  if (f && t && (t as string) < (f as string)) return "Майчинството свършва преди да започне.";
  return null;
}

export const SNAPSHOT_MAX_BYTES = 512 * 1024;
// Снимката идва от браузъра (изчисленията са там в етап 1). Сървърът проверява
// структурата; заглавката (дружество, адрес, утвърдил, съставил) я пише САМ.
export function checkSnapshot(s: unknown, days: number, staffIds: string[]): string | null {
  if (!isObj(s)) return "snapshot трябва да е обект.";
  if (JSON.stringify(s).length > SNAPSHOT_MAX_BYTES) return "snapshot е твърде голям.";
  const rows = s.rows;
  if (!Array.isArray(rows)) return "snapshot.rows липсва.";
  const seen: Record<string, boolean> = {};
  for (const r of rows) {
    if (!isObj(r)) return "Ред в snapshot.rows не е обект.";
    if (typeof r.staff_id !== "string" || staffIds.indexOf(r.staff_id) < 0) return "Служител в снимката не е от графика на месеца.";
    if (seen[r.staff_id]) return "Служител е два пъти в снимката.";
    seen[r.staff_id] = true;
    if (!Array.isArray(r.codes) || r.codes.length !== days) return "Кодовете на ред не са " + days + " (дните в месеца).";
    if (!r.codes.every((c) => typeof c === "string" && c.length <= 8)) return "Невалиден код в снимката.";
    if (![r.official, r.target, r.diff].every((n) => typeof n === "number" && isFinite(n))) return "Липсват часовете (official / target / diff) в снимката.";
  }
  if (rows.length !== staffIds.length) return "Снимката не съдържа всички редове от графика.";
  return null;
}

// „Подай" спира (решение на Тенчо 04.11.2026, вариант а) — същото като grSubmitIssues в grafik.js:
//   - служител в месеца без ред / с празен ред (без букви и без заключени кодове) — по grafik_rows;
//     норма 0 в снимката (назначен след последния работен ден) → не се иска нищо;
//   - число без код за деня (hoursCode, 10.12.2026) — по grafik_rows; от 16.12.2026 само ако няма и обикновената
//     смяна по договора (ordinaryCode — договор без букви);
//   - извън нормата — по diff от снимката (целта е сметната в браузъра: празниците и нормата
//     още не са на сървъра — общото ядро е отворена точка).
export const SUBMIT_HINT = "Сложи кодове за дните или О/Б/Н; ако човекът не работи този месец — сложи му „Назначен на“ / „Напуснал на“ в 👥 Персонал.";
function hrs(n: number): string { return String(Math.round(n * 10) / 10).replace(".", ","); }
function p2(n: number): string { return (n < 10 ? "0" : "") + n; }
// От 05.11.2026 и ЛД в неделя (бланката: червено + ПРОВЕРКА „ЛД в неделя“) — по grafik_rows и датата.
// ── Т.5 — човек с 2 договора (02.12.2026, план одобрен от Тенчо; отговори на ТРЗ 02.12) ──────────────
// Два реда в grafik_staff в ЕДИН обект (едно дружество → едно ВТР) с общ pair_id: част 1 — сутрешният
// договор (буквата за деня се въвежда тук), част 2 — следобедният (буквата се смята от част 1). Сборът на
// договорите — до 8 ч. Нормата е за всеки ред поотделно (договор × работните дни). П (08–17) → П на
// сутрешния (Д5/1, 08–12) + В на следобедния (Д5/2, 13–17); отсъствието (О / Б / НО) — на двата реда.
// Решение на Тенчо 17.12.2026 (вместо отговор от ТРЗ; отменя „само П, О, Б, НО“): в работния график — всяка буква
// и всяко число; в официалния всеки работен ден е при ВСЕКИ от двата договора с обикновената смяна по договора —
// както П: първият — „П“ за договора му, вторият — „В“; „К“ / буква-командировка — „К“ на двата в работния, в официалния — същите кодове (30.12.2026; разпределението е
// избор на чата — „както ние решим“). 🔒 при двойка — още не. Същото като GrafikEngine.PAIR_SPLIT / pairLetter.
export const PAIR_SPLIT: Record<string, string> = { "": "", "П": "В", "О": "О", "Б": "Б", "НО": "НО" };
// Буквата на втория за деня: П, О, Б, НО — по PAIR_SPLIT; командировка (К или нова буква-командировка по
// extraWork) — същата; О4 — „О“ (PAIR_HALF); всяка друга непразна стойност — работен ден → „В“.
// О4 = „4 ч. работа + 4 ч. отпуск“ (бланката на ТРЗ): при 2 договора вторият — „О“ (решение на Тенчо 17.12.2026).
export const PAIR_HALF: Record<string, string> = { "О4": "О" };
export function pairLetter(v: unknown, extra?: Record<string, string>): string {
  if (typeof v !== "string") return "";
  if (Object.prototype.hasOwnProperty.call(PAIR_SPLIT, v)) return PAIR_SPLIT[v];
  if (Object.prototype.hasOwnProperty.call(PAIR_HALF, v)) return PAIR_HALF[v];
  return v === "К" || (!!extra && extra[v] === "trip") ? v : "В";
}
export const PAIR_MAX_HOURS = 8;
export const isPaired = (s: Record<string, unknown>) => typeof s.pair_id === "string" && !!s.pair_id && (+(s.pair_part as number) === 1 || +(s.pair_part as number) === 2);
export const pairPart = (s: Record<string, unknown>) => isPaired(s) ? +(s.pair_part as number) : 0;
// Буквите на част 2 от тези на част 1 (17.12.2026: без откази — pairBadCells отпадна).
export function pairLetters(letters: unknown, extra?: Record<string, string>): string[] {
  if (!Array.isArray(letters)) return [];
  return letters.map((v) => pairLetter(v, extra));
}
// Подаване: вторият ред трябва да е точно сметнатият от първия (иначе — запис наново).
export function pairIssues(staff: Staff[], rows: RowRec[], days: number, extra?: Record<string, string>): string[] {
  const byRow: Record<string, RowRec> = {};
  rows.forEach((r) => { byRow[r.staff_id] = r; });
  const out: string[] = [];
  for (const b of staff.filter((x) => pairPart(x) === 2)) {
    const a = staff.filter((x) => pairPart(x) === 1 && x.pair_id === b.pair_id)[0];
    const name = String(b.full_name || b.short_name || "");
    if (!a) { out.push(name + ": вторият договор е без първия в графика — поправи връзката в 👥 Персонал"); continue; }
    const want = pairLetters(((byRow[a.id] && byRow[a.id].letters) || []).slice(0, days), extra);
    const got = ((byRow[b.id] && byRow[b.id].letters) || []).slice(0, days);
    const same = want.every((v, i) => (got[i] || "") === v) && got.every((v, i) => !v || v === want[i]);
    if (!same) out.push(name + " (" + String(b.contract_title || "втори договор") + "): редът не е сметнат от първия договор — запиши графика пак");
  }
  return out;
}

// Правило 3 (решение на Тенчо 15.12.2026; същото като GrafikEngine.normOk в grafik-engine.js): законовата норма е
// „на нормата“ точно или до 3 ч. ПОД нея (diff от −3 до 0; от 23.12.2026 по ТРЗ, дотогава 1 ч.). Над нормата — никога.
// Браузърът приема толеранса само когато точната сума е недостижима; сървърът вярва на diff от снимката, както досега.
export const NORM_TOL_UNDER = 3;   // = GrafikEngine.TOL_UNDER
export function normOkDiff(d: unknown): boolean {
  return d === 0 || (typeof d === "number" && d < 0 && d >= -NORM_TOL_UNDER);
}
// Изключение „разрешено под нормата“ (решение на Тенчо 16.12.2026, grafik_staff.under_norm_ok): ПОД нормата (с колкото
// и да е часове) не спира „Подай“; над нормата — както за всички. Решава ЖИВИЯТ персонал (не снимката от браузъра).
export const UNDER_NORM_MIN = 5;
export function underNormOk(s: Record<string, unknown> | null | undefined): boolean { return !!s && s.under_norm_ok === true; }
export function underNormAllows(s: Record<string, unknown> | null | undefined, d: unknown): boolean {
  return underNormOk(s) && typeof d === "number" && d < 0;
}
// Кой слага / маха изключението: admin, ТРЗ и регионалният — само за своите обекти (canEdit). Управителят — не.
export function canUnderNorm(a: Access, store: string): boolean {
  return a.kind === "admin" || a.kind === "trz" || (a.kind === "regional" && canEdit(a, store));
}

/* Най-много 56 официални часа на календарна седмица (решение на Тенчо 30.12.2026; GrafikEngine.weekLimit). Сървърът смята по кодовете от
   снимката и само дните от месеца; само редове по новите правила (trz_week) — стар екран подава както досега. from — „Корекция“:
   седмица с отработен ден не спира. */
export const WEEK_MAX = 56;
export function weekIssues(sr: Record<string, unknown>, days: number, start: string, setup: HoursSetup, from = 1): string[] {
  if (sr.trz_week !== true || !Array.isArray(sr.codes)) return [];
  const H: Record<string, number> = {}, out: string[] = [], lead = (new Date(start + "T00:00:00Z").getUTCDay() + 6) % 7;
  (setup.codes || []).forEach((c) => { if (c.kind === "work" && c.hours !== null) H[c.code] = +c.hours; });
  for (let a = 1 - lead; a <= days; a += 7) {
    const d1 = Math.max(1, a), d2 = Math.min(days, a + 6);
    let sum = 0;
    for (let d = d1; d <= d2; d++) sum += H[String(sr.codes[d - 1] || "")] || 0;
    if (d1 >= from && sum > WEEK_MAX) out.push(hrs(sum) + " официални ч. в седмицата " + p2(d1) + "." + start.slice(5, 7) + "–" + p2(d2) + "." + start.slice(5, 7) + " — най-много " + WEEK_MAX + ". Махни или премести смяна от нея.");
  }
  return out;
}
export function submitIssues(staff: Staff[], rows: RowRec[], snapRows: Record<string, unknown>[], days: number, start: string,
  setup: HoursSetup = { season: null }, from = 1): string[] {
  const month = +start.slice(5, 7), dow0 = new Date(start + "T00:00:00Z").getUTCDay();   // 0 = неделя
  const byRow: Record<string, RowRec> = {}, bySnap: Record<string, Record<string, unknown>> = {};
  rows.forEach((r) => { byRow[r.staff_id] = r; });
  snapRows.forEach((r) => { bySnap[r.staff_id as string] = r; });
  const out: string[] = [];
  for (const s of staff) {
    const name = String(s.full_name || s.short_name || ""), r = byRow[s.id], sr = bySnap[s.id] || {};
    const letters = (r && Array.isArray(r.letters) ? r.letters : []).slice(0, days);
    const any = letters.some((v) => !!v) || (!!r && Object.keys(r.locked || {}).length > 0);
    const norm = typeof sr.norm === "number" ? sr.norm : null;
    // Т.3 (02.12.2026): целият месец (дните на работа) в майчинство → нищо не се иска; смяна в ден на майчинство → спира.
    let workDays = 0, matDays = 0;
    for (let d = 1; d <= days; d++) {
      const date = addDay(start, d);
      if ((typeof s.hired_on === "string" && date < s.hired_on) || (typeof s.left_on === "string" && date > s.left_on)) continue;
      workDays++;
      if (inMaternity(s, date)) {
        matDays++;
        if (letters[d - 1]) out.push(name + ": " + p2(d) + "." + p2(month) + " е в майчинство — махни „" + letters[d - 1] + "“");
      }
    }
    if (!any) {
      if (norm !== 0 && !(workDays > 0 && matDays === workDays)) out.push(name + ": " + (r ? "редът в графика е празен" : "няма ред в графика за месеца") + (norm ? " (0 ч. вместо " + hrs(norm) + " ч.)" : ""));
    } else if (!normOkDiff(sr.diff) && !underNormAllows(s, sr.diff)) out.push(name + ": " + hrs(Number(sr.official)) + " ч. вместо " + hrs(Number(sr.target)) + " ч.");
    weekIssues(sr, days, start, setup, from).forEach((t) => out.push(name + ": " + t));
    letters.forEach((v, i) => {
      // 10.12.2026: число без код за деня (🔒 заключеният код и майчинството го покриват) — като grSubmitIssues в grafik.js;
      // 16.12.2026: без код → обикновената смяна по договора, спира само договор без букви.
      if (typeof v === "string" && HOURS_RE.test(v)) {
        const date = addDay(start, i + 1), sun = (dow0 + i) % 7 === 0;
        const hpd = typeof sr.hours_per_day === "number" && sr.hours_per_day > 0 ? sr.hours_per_day : (s.hours_per_day ? +(s.hours_per_day as number) : 8);
        if (!(r && r.locked && r.locked[String(i + 1)]) && !inMaternity(s, date) && !hoursCode(setup, v, sun, date, hpd) && !ordinaryCode(setup, hpd, sun, date)) out.push(name + ": " + hoursMsg(v, date));
      }
      else if (v === "ЛД" && (dow0 + i) % 7 === 0) out.push(name + ": ЛД в неделя на " + p2(i + 1) + "." + p2(month) + " — ползвай ЗД");
    });
  }
  return out;
}

// ── „Промени“ (П1, план одобрен 05.11.2026; решения а–з) ─────────────────────
// „Реално“ — списъкът на бланката (лист „Промени“, D2:D500): работните букви + неявяванията от
// Настройки Q:R. „По график“ се взема тук (grafik_rows + снимката), не от браузъра.
// „К“ (пакет 1, т.6, 27.11.2026) — командировка: задължителен обект получател (trip_store; миграция
// grafik_changes_trip). Часовете — пълната смяна по договора, както в графика; при обекта получател —
// пакет 4 (същото поле).
export const CHANGE_ACTUALS = ["ЛД", "ЗД", "П", "В", "М", "К", "почивка", "О", "Б", "Н", "Д", "А", "С", "Майч"];

// ── Активен персонал за месеца (пакет 1, т.4, решение на Тенчо 27.11.2026) ─────
// Човекът (в месеца по датите си) НЕ е активен, ако в нито един свой ден няма работна смяна
// (ЛД, ЗД, П, В, М, К, свободни часове) или платен отпуск (О, О4), а има поне един ден Б / НО
// (или от „Промени“: Б, Н, Майч). Почивките не решават. Празен ред → активен (той е „извън нормата“).
// Промяната за деня (подаден / одобрен месец) има предимство пред буквата в графика.
const ACTIVE_WORK = ["ЛД", "ЗД", "П", "В", "М", "К", "О", "О4"];
const ACTIVE_OFF = ["Б", "НО", "Н", "Майч"];
// Т.3 (02.12.2026): ден в периода на майчинство е „Майч“ (промяната за деня пак има предимство).
export function activeInMonth(s: { hired_on?: unknown; left_on?: unknown; maternity_from?: unknown; maternity_to?: unknown }, letters: unknown, changes: Record<number, string>, start: string, days: number): boolean {
  const L = Array.isArray(letters) ? letters : [];
  let off = false;
  for (let d = 1; d <= days; d++) {
    const date = addDay(start, d);
    if (typeof s.hired_on === "string" && date < s.hired_on) continue;
    if (typeof s.left_on === "string" && date > s.left_on) continue;
    const v = changes[d] !== undefined ? changes[d] : inMaternity(s as Record<string, unknown>, date) ? "Майч" : (typeof L[d - 1] === "string" ? L[d - 1] as string : "");
    if (ACTIVE_WORK.indexOf(v) >= 0 || HOURS_RE.test(v)) return true;
    if (ACTIVE_OFF.indexOf(v) >= 0) off = true;
    // Т.3 (03.12.2026): буква извън известните (нова от „Смени и букви“, напр. ЗД/1) — смяна. Тук няма
    // настройката на обекта (обзор на всички); нова буква за отсъствие би се броила за активен — няма такава.
    else if (v && KNOWN_LETTERS.indexOf(v) < 0 && CHANGE_ACTUALS.indexOf(v) < 0) return true;
  }
  return !off;
}
// „Реално“ = „по график“ → няма отклонение. В графика неплатеният е „НО“, а празният ден е почивка.
export function sameAsPlanned(actual: string, plannedLetter: string): boolean {
  const p = plannedLetter === "НО" ? "Н" : plannedLetter === "" ? "почивка" : plannedLetter;
  return actual === p;
}
// Реално изработени часове (решение на Тенчо 22.12.2026, сесия grafik-realni-chasove): „Реално“ може да е и число по
// HOURS_RE — влияе САМО на работния график (вътрешните часове); официалният, Excel за ТРЗ, присъствената и „Промени за
// подпис“ остават по плана (браузърът: GrafikEngine.presence / realHoursLetters). „Без отклонение“ — числото е като плана
// (число) или колкото са вътрешните часове на планираната буква (plannedHours). Двойка договори: числото е на реда, където
// е записано (на първия — вторият по pairLetter → „В“, както числото в графика).
export const isRealHours = (a: unknown): boolean => typeof a === "string" && HOURS_RE.test(a);
// Вътрешните часове на буквата по график (null — не е работен ден). Опростено GrafikEngine.internalHours: internal_hours от
// „Смени и букви“ за договора, после за 8 ч. (без П / В / М), после константите (ЛД 11, ЗД 10 / в неделя 9, П / В / М —
// договорът, К 11, О4 4). Буква без ред за сезона (anySeason в двигателя) — константите; разминаване там значи само,
// че равното число се записва като отклонение, не че нещо се губи.
export function plannedHours(setup: { season: string | null; letter_map: { letter: string; day_kind: string; hours_per_day?: number | null; internal_hours?: number }[] },
  letter: string, hpd: number, sunday: boolean): number | null {
  if (!letter) return null;
  if (HOURS_RE.test(letter)) return +letter.replace(",", ".");
  if (letter === "О4") return 4;
  const kind = sunday ? "Н" : setup.season;
  const ih = (h: number): number | null => {
    const r = (setup.letter_map || []).filter((l) => l.letter === letter && l.day_kind === kind && typeof l.internal_hours === "number" &&
      (h === 8 ? (l.hours_per_day === null || l.hours_per_day === undefined) : +(l.hours_per_day as number) === h))[0];
    return r ? r.internal_hours as number : null;
  };
  const own = ih(hpd);
  if (own !== null) return own;
  if (hpd !== 8 && letter !== "П" && letter !== "В" && letter !== "М") { const v8 = ih(8); if (v8 !== null) return v8; }
  switch (letter) {
    case "ЛД": case "К": return 11;
    case "ЗД": case "ЗД/1": return sunday ? 9 : 10;
    case "П": case "В": case "М": return hpd;
    default: return null;
  }
}
// Числото е като плана: същото число или часовете на планираната буква.
export function sameHoursAsPlanned(actual: string, plannedLetter: string, ph: number | null): boolean {
  return isRealHours(actual) && (actual === plannedLetter || (ph !== null && +actual.replace(",", ".") === ph));
}
function addDay(start: string, day: number): string {
  const d = new Date(start + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + day - 1); return d.toISOString().slice(0, 10);
}
// ── Корекция в работния след подаването, без връщане (решение на Тенчо 23.12.2026, сесия grafik-korekcia-bez-vrashtane) ──
// Правилото е на двигателя (E.workFixDiff — копие, виж там): минава само ако официалният (снимката + поправките на ТРЗ) остава
// същият. Снимката и статусът не се пипат; без писмо и push; следата е в одита — оттам е и знакът в мрежата.
export type WorkRows = Record<string, { letters: string[]; locked: Record<string, string> }>;
export type WorkCell = { staff_id: string; day: number; was: string; now: string };
type WorkDiff = { staff_id: string; day: number; from: string | number; to: string | number }[];
export const workFixDiff = (GrafikEngine as unknown as { workFixDiff: (o: { setup: unknown; ym: string; staff: Staff[]; before: WorkRows; after: WorkRows; snapshot: unknown; fixes: FixRow[]; was?: { staff_id: string; day: number; was: string }[] }) => WorkDiff }).workFixDiff;
export const WORK_FIX_TXT = "Тази промяна сменя официалния график — запиши я в ✎ Промени или върни графика.";
export const WORK_FIX_CHANGE_TXT = "За този ден вече има промяна — смени я в ✎ Промени.";
export const WORK_FIX_MARK_TXT = "За този ден човекът вече е отбелязан в ✅ Днес — запиши разликата в ✎ Промени.";
const WORK_FIX_GONE = "Графикът вече не е подаден — обнови страницата.";
export function workCells(before: WorkRows, after: WorkRows): WorkCell[] {
  const out: WorkCell[] = [];
  Object.keys(after).forEach((id) => {
    const a = (before[id] || { letters: [] }).letters, b = after[id].letters;
    for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || "") !== (b[i] || "")) out.push({ staff_id: id, day: i + 1, was: a[i] || "", now: b[i] || "" });
  });
  return out;
}
const workRows = (rows: { staff_id: string; letters?: string[]; locked?: Record<string, string> }[]): WorkRows => {
  const o: WorkRows = {};
  rows.forEach((r) => { o[r.staff_id] = { letters: (r.letters || []).slice(), locked: r.locked || {} }; });
  return o;
};
// Знакът в мрежата: последната корекция на клетката след подаването; was — буквата при подаването. Върната на нея → без знак.
async function workFixList(repo: Repo, month: MonthRow, rows: RowRec[]) {
  if (!isFiled(month) || !month.submitted_at) return [];
  const log = await repo.workFixLog(month.store_name, String(month.month).slice(0, 7), month.submitted_at);
  if (!log.length) return [];
  const by: Record<string, { staff_id: string; day: number; was: string; at: string; email: string }> = {}, cur = workRows(rows);
  // Ден, влязъл в официалния със записана корекция: буквата му вече е „подадената“ — по-старите знаци за него отпадат.
  const done = corrMarks(month), covered = (day: number, at: string) => done.some((x) => day >= x.from && Date.parse(x.approved_at) >= Date.parse(at));
  log.forEach((e) => {
    const cells = isObj(e.details) && Array.isArray(e.details.cells) ? e.details.cells as WorkCell[] : [];
    cells.forEach((c) => {
      const k = c.staff_id + "|" + c.day;
      if (covered(c.day, e.at)) return;
      by[k] = { staff_id: c.staff_id, day: c.day, was: by[k] ? by[k].was : c.was, at: e.at, email: String(e.user_email || "").toLowerCase() };
    });
  });
  const list = Object.values(by).filter((c) => ((cur[c.staff_id] || { letters: [] }).letters[c.day - 1] || "") !== c.was);
  const who = list.length ? await repo.userNames(Array.from(new Set(list.map((c) => c.email).filter(Boolean)))) : {};
  return list.map(({ email, ...c }) => ({ ...c, by_name: who[email] || email || null }));
}
// „↩ Върни в чернова“ (решение на Тенчо 20.11.2026): последното подаване не се губи — снимката
// остава в чернова с reopened (кой и кога е върнал, кой и кога беше подал) и letters (буквите
// и заключените кодове към момента на връщането — подадените плюс корекциите в работния след подаването
// (grafik_work_fix, 23.12.2026), които не местят официалния) и staff (персоналът на обекта към този момент — договор,
// дати, сектор; иначе мрежата на ТРЗ би се смятала по персонала, сменен в черновата). ТРЗ продължават да виждат тази версия и промените ѝ
// („върнат за корекция от … на …“), отметките „Отразено в ТРЗ“ остават. Новото подаване я заменя.
export type Reopened = { at: string; by: string; by_name: string; submitted_at: string | null; submitted_by: string | null; submitted_by_name: string | null; comment?: string; was?: string };
// Етап Б: „подаден“ и „одобрен“ са едно и също за всичко, освен за самото одобряване —
// заключен за редакция, видим за ТРЗ, с „Промени“, присъствена и Excel.
// Две одобрения (16.12.2026): „одобрен от регионалния“ (approved_regional) също е подаден.
export function isFiled(month: MonthRow | null | undefined): boolean {
  return !!month && (month.status === "submitted" || month.status === "approved_regional" || month.status === "approved");
}
// Записаните корекции на месеца (в снимката) и започнатата.
// approved_at / approved_by_name — кога и от кого е записана (30.12.2026: без одобрение от ТРЗ); days — за историята и писмото.
export type CorrDay = { day: number; was: string; now: string };
export type CorrPerson = { staff_id: string; name: string; letters: CorrDay[]; codes: CorrDay[]; pair2?: boolean };
export type CorrMark = { from: number; approved_at: string; approved_by_name?: string; opened_at?: string; opened_by_name?: string; fixes_removed?: FixRemoved[]; days?: CorrPerson[]; n?: number; notes?: string[] };
export function corrMarks(month: MonthRow | null | undefined): CorrMark[] {
  const s = month && isObj(month.snapshot) ? month.snapshot : null;
  return s && Array.isArray(s.corrections) ? (s.corrections as unknown[]).filter(isObj) as unknown as CorrMark[] : [];
}
export function corrOf(month: MonthRow | null | undefined): Correction | null {
  return month && month.status === "approved" && month.correction_state && isObj(month.correction) ? month.correction as Correction : null;
}
// Кой връща (решение на Тенчо 16.12.2026, две одобрения): регионалният (и admin) — подаден в свой обект
// (чака регионалния); ТРЗ (и admin) — одобрен от регионалния и одобрен. Admin — всичко подадено.
export function canReturn(acc: Access, store: string, month: MonthRow | null | undefined): boolean {
  if (!isFiled(month) || corrOf(month)) return false;               // започната корекция — първо тя
  if (acc.canAdmin) return true;
  if (acc.kind === "trz") return month!.status === "approved_regional" || month!.status === "approved";
  return month!.status === "submitted" && acc.canReopen && canEdit(acc, store);
}
// Ролята: ТРЗ одобрява официалния (стъпка 2), регионалният — работния (стъпка 1); admin — и двете, поотделно.
export function canApprove(acc: Access): boolean { return acc.kind === "trz" || acc.canAdmin; }
export function canApproveRegional(acc: Access, store?: string): boolean {
  if (acc.canAdmin) return true;
  return acc.kind === "regional" && (store === undefined || canEdit(acc, store));
}
// За конкретния месец: стъпка 1 — само от submitted; стъпка 2 — само от approved_regional.
export function canApproveRegionalMonth(acc: Access, store: string, month: MonthRow | null | undefined): boolean {
  return !!month && month.status === "submitted" && canApproveRegional(acc, store);
}
export function canApproveMonth(acc: Access, month: MonthRow | null | undefined): boolean {
  return !!month && month.status === "approved_regional" && canApprove(acc);
}
// ── Документи към отсъствия (25.12.2026, сесия grafik-dokumenti-1) — медицински данни ──────────────────
// Четат: обектът (manager, своя), регионалният на обекта (същата проверка като одобрението), ТРЗ, admin.
// Качват и трият: само обектът (своя) и admin. „view“ и другите роли в обекта (viewer) — нищо.
// Admin, който е и регионален (kind „regional“, canAdmin false — т.8 от 27.11), за документите остава admin навсякъде: регионалността
// само добавя достъп — качва, нанася, приема, отказва и трие (решение на Тенчо 25.12.2026). Затова действията doc_* вървят с
// docAccess; останалите му права в графика — без промяна.
export const canDocAdmin = (acc: Access) => acc.canAdmin || (acc.kind === "regional" && acc.role === "admin");
export const docAccess = (acc: Access): Access => canDocAdmin(acc) && !acc.canAdmin ? { ...acc, kind: "admin", readAll: true, edit: "all", canAdmin: true } : acc;
export function canDocWrite(acc: Access, store: string): boolean {
  return canDocAdmin(acc) || (acc.kind === "manager" && canEdit(acc, store));
}
export function canDocRead(acc: Access, store: string): boolean {
  return acc.kind === "trz" || canApproveRegional(acc, store) || canDocWrite(acc, store);
}
export const DOC_URL_SECONDS = 300;
export const DOC_MAX_BYTES = 15 * 1024 * 1024;
export const DOC_MIMES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
export const DOC_TYPES = ["bolnichen", "otpusk", "drugo"];
const DOC_TOO_BIG = "Файлът е над 15 MB — намали го (по-ниска резолюция) и опитай пак.";
const DOC_BAD_TYPE = "Качи JPG, PNG или PDF.";
// Пътят, който прави doc_upload_url — doc_register приема САМО него. Обектът е със stores.id: хранилището не приема кирилица.
const DOC_PATH = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(\d{4}-\d{2})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|pdf)$/;
function docFileName(v: unknown): string {
  // deno-lint-ignore no-control-regex
  const t = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  if (!t) throw new HttpError(400, "bad_request", "Липсва име на файла.");
  return t.slice(0, 200);
}
// Общото за doc_plan, doc_upload_url и doc_register: обектът, правото, месецът, човекът и периодът. Документ през два месеца
// (30.12.2026) са два документа — по един за месец, с копие на файла; браузърът вика всяко действие по веднъж за месец.
async function docTarget(repo: Repo, acc: Access, b: Record<string, unknown>, named = true) {
  const store = await needStore(repo, acc, b.store, "read");
  if (!canDocWrite(acc, store)) throw new HttpError(403, "forbidden_store", "Документи качват само обектът и admin.");
  const m = needMonth(b.month);
  const from = needDate(b.date_from, m), to = needDate(b.date_to, m);
  if (from > to) throw new HttpError(400, "bad_request", "Периодът е обърнат — „от“ е след „до“.");
  const type = String(b.doc_type || "");
  if (DOC_TYPES.indexOf(type) < 0) throw new HttpError(400, "bad_request", "Невалиден вид документ.");
  const sid = uuid(b.staff_id, "staff_id");
  const st = (await repo.getStaff([sid]))[0];
  if (!st || st.store_name !== store) throw new HttpError(400, "bad_staff", "Човекът не е в персонала на този обект.");
  const fileName = named ? docFileName(b.file_name) : "";
  const storeId = await repo.storeId(store);
  if (!storeId) throw new HttpError(400, "bad_request", "Няма такъв обект.");
  return { store, storeId: storeId.toLowerCase(), m, ym: m.start.slice(0, 7), from, to, type, sid, fileName };
}
// Документът по id и правото върху НЕГОВИЯ обект (не върху обект от тялото). Отказът се пише в одита.
async function docById(repo: Repo, acc: Access, b: Record<string, unknown>, can: (a: Access, s: string) => boolean, event: string): Promise<DocRow> {
  const d = await repo.getDoc(uuid(b.document_id, "document_id"));
  if (!d) throw new HttpError(404, "not_found", "Документът не е намерен — обнови списъка.");
  if (!can(acc, d.store_name)) {
    await repo.gAudit(gEntry(acc, event, d.store_name, d.month.slice(0, 7), false, { document_id: d.id, reason: "forbidden_store" }, null)).catch(() => {});
    throw new HttpError(403, "forbidden_store", "Нямате достъп до този документ.");
  }
  return d;
}
// Одитът — САМО в grafik_audit (audit_log се чете с публичния ключ). Без името на файла.
const docEntry = (acc: Access, event: string, d: DocRow) => gEntry(acc, event, d.store_name, d.month.slice(0, 7), true,
  { document_id: d.id, staff_id: d.staff_id, doc_type: d.doc_type, date_from: d.date_from, date_to: d.date_to }, null);
const docView = ({ file_path: _p, ...d }: DocRow) => d;             // пътят в хранилището не излиза към браузъра

// ── Етап 2 (решение на Тенчо 25.12.2026, сесия grafik-dokumenti-2): документът и графикът ─────────────────
// Правилото за дните е на двигателя (docPlan). Чернова → save_rows, същите проверки като ръчната редакция; подаден / одобрен →
// нищо не се пипа, чака ТРЗ; „Приеми“ → fixesBulkSet, същият механизъм като поправката на ТРЗ. Нанася в черновата —
// който и пише в нея (canEdit); приема и отказва — ТРЗ и admin (както поправките).
type DocCellD = { staff_id: string; day: number; was: string; now?: string };
type DocPlan = { letter: string; set: DocCell[]; drop: DocCellD[]; other: DocCellD[]; none: boolean };
type DocLike = { id?: string; staff_id: string; date_from: string; date_to: string; doc_type: string };
const DE = GrafikEngine as unknown as {
  prepare: (s: unknown) => unknown; docWork: (P: unknown, v: string, filed: boolean) => boolean; docPlan: (o: Record<string, unknown>) => DocPlan;
  docItems: (p: DocPlan, chosen: DocCell[]) => DocCell[]; docKey: (p: DocPlan | DocCell[]) => string; docNote: (l: string, a: DocCellD[], b: DocCellD[], c: DocCellD[], ym: string, none: boolean) => string;
  inMaternity: (s: Staff, date: string) => boolean;
  empCut: (setup: unknown, ym: string, o: Record<string, unknown>) => { rows: Record<string, unknown>[]; changes: ChangeRow[] };
  peoplePresence: (st: Record<string, unknown>, ym: string) => unknown; docsAbs: (q: unknown, staff: Staff[], ym: string) => unknown[];
  docSummary: (abs: unknown[], docs: DocRow[]) => { abs: number; no: number; open: number; done: number };
};
export const DOC_FAIL_TXT = "Документът е качен, графикът НЕ е променен — опитай пак.";
const DOC_STALE_TXT = "Графикът е сменен междувременно — виж сравнението отново.";
const DOC_WAIT_TXT = "Приеми — след одобрението на регионалния.";
// Причината на поправката се вижда в Excel-а за ТРЗ, подсказките и от „view“ — затова без вид и дати на документа.
export const DOC_FIX_REASON = "предложение на обекта, прието от ТРЗ";
type MonthSpan = { start: string; end: string; days: number };
async function docCtx(repo: Repo, store: string, m: MonthSpan, d: DocLike) {
  const [month, raw, all, docs] = await Promise.all([repo.getMonth(store, m.start), repo.setupRaw(store), repo.listStaff(store), repo.listDocs(store, m.start)]);
  const setup = resolveSetup(raw, m.start, m.end, seasonPin(month)), filed = isFiled(month);
  const me = all.filter((s) => s.id === d.staff_id)[0], mate = me && isPaired(me) ? all.filter((s) => s.id !== me.id && s.pair_id === me.pair_id && isPaired(s))[0] : undefined;
  const two = me && mate ? (pairPart(me) === 1 ? [me, mate] : [mate, me]) : me ? [me] : [], ids = two.map((s) => s.id);
  let rows: { staff_id: string; vals: string[] }[] = [], changes: ChangeRow[] = [], cur: RowRec[] = [];
  if (filed) {
    const [fixes, ch] = await Promise.all([repo.listFixes([month!.id]), repo.listChanges(month!.id)]);
    changes = ch;
    rows = (snapRows(month!) || []).filter((r) => ids.indexOf(String(r.staff_id)) >= 0).map((r) => {
      const vals = (Array.isArray(r.codes) ? r.codes as unknown[] : []).map((c) => String(c || ""));
      fixes.filter((f) => f.staff_id === r.staff_id).forEach((f) => { while (vals.length < f.day) vals.push(""); vals[f.day - 1] = f.code || ""; });
      return { staff_id: String(r.staff_id), vals };
    });
  } else if (ids.length) {
    cur = month ? await repo.listRows(month.id) : [];
    rows = [{ staff_id: ids[0], vals: (cur.filter((r) => r.staff_id === ids[0])[0] || { letters: [] }).letters || [] }];   // вторият договор следва първия
  }
  const others = docs.filter((x) => x.id !== d.id && ids.indexOf(x.staff_id) >= 0 && x.doc_type === d.doc_type);
  const plan = DE.docPlan({ setup, ym: m.start.slice(0, 7), type: d.doc_type, from: d.date_from, to: d.date_to, filed, rows, changes, others });
  return { store, m, month, setup, filed, staff: two, cur, plan };
}
type DocCtx = Awaited<ReturnType<typeof docCtx>>;
// Документ през два месеца са два реда: другата част (същият човек, вид, файл; периодите се допират) → span — целият период.
async function docSpans(repo: Repo, store: string, m: MonthSpan, docs: DocRow[]): Promise<(DocRow & { span?: { from: string; to: string } })[]> {
  const next = addDay(m.end, 2), prev = addDay(m.start, 0), get = (start: string, on: boolean) => on ? repo.listDocs(store, start) : Promise.resolve([] as DocRow[]);
  const [a, z] = await Promise.all([get(prev.slice(0, 7) + "-01", docs.some((d) => d.date_from === m.start)), get(next, docs.some((d) => d.date_to === m.end))]);
  const same = (x: DocRow, d: DocRow) => x.staff_id === d.staff_id && x.doc_type === d.doc_type && x.file_name === d.file_name && x.file_size === d.file_size;
  return docs.map((d) => {
    const p = d.date_from === m.start ? a.filter((x) => x.date_to === prev && same(x, d))[0] : undefined, n = d.date_to === m.end ? z.filter((x) => x.date_from === next && same(x, d))[0] : undefined;
    return p || n ? { ...d, span: { from: p ? p.date_from : d.date_from, to: n ? n.date_to : d.date_to } } : d;
  });
}
type DocWant = { items: DocCell[]; note: string | null };
// Изборът на обекта: { apply, key, free: [{ staff_id, day, value }] }. key — подписът на сравнението, което е видял.
function docWant(c: DocCtx, v: unknown): DocWant {
  const w = isObj(v) ? v : {}, p = c.plan, ym = c.m.start.slice(0, 7);
  if (w.key !== DE.docKey(p)) throw new HttpError(409, "plan_changed", DOC_STALE_TXT);
  const free: DocCell[] = [];
  if (w.apply === true) {
    const P = DE.prepare(c.setup);
    for (const f of (Array.isArray(w.free) ? w.free : []) as unknown[]) {
      const x = isObj(f) ? f : {}, cell = p.drop.filter((k) => k.staff_id === x.staff_id && k.day === x.day)[0];
      if (!cell || typeof x.value !== "string" || free.some((k) => k.staff_id === cell.staff_id && k.day === cell.day)) throw new HttpError(400, "bad_request", "Невалиден избор за освободен ден.");
      if (x.value !== "" && !DE.docWork(P, x.value, c.filed)) throw new HttpError(400, "bad_cells", "За освободения ден избери смяна или почивка.");
      free.push({ staff_id: cell.staff_id, day: cell.day, was: cell.was, now: x.value });
    }
  }
  const items = w.apply === true ? p.set.concat(free) : [];
  const left = p.drop.filter((k) => !free.some((f) => f.staff_id === k.staff_id && f.day === k.day));
  return { items, note: DE.docNote(p.letter, w.apply === true ? [] : p.set, left, p.other, ym, p.none) || null };
}
const ddOf = (m: MonthSpan, day: number) => String(day).padStart(2, "0") + "." + m.start.slice(5, 7);
// Отказът за О / НО в почивен или празничен ден е на save_rows и спира целия период (решение на Тенчо 25.12.2026: прескочен ден би
// оставил смяна на човек в отпуск). Тук само текстът казва кои дни и какво да се направи.
function docRestTxt(c: DocCtx, items: DocCell[]): string {
  const l = items.filter((k) => grRestAbs(addDay(c.m.start, k.day), k.now)).map((k) => {
    const w = new Date(addDay(c.m.start, k.day) + "T00:00:00Z").getUTCDay();
    return ddOf(c.m, k.day) + " (" + (w === 6 ? "събота" : w === 0 ? "неделя" : "празник") + ")";
  });
  if (!l.length) return REST_ABS_TXT;
  return l.join(", ") + (l.length > 1 ? " са със смяна — махни смените" : " е със смяна — махни смяната") + " в графика и нанеси пак.";
}
// Черновата: по пътя на ръчната редакция. check — само проверките, без запис.
async function docDraft(repo: Repo, acc: Access, c: DocCtx, items: DocCell[], check: boolean): Promise<void> {
  if (!canEdit(acc, c.store)) throw new HttpError(403, "readonly", "Нямате права да променяте графика на този обект — документът може да се качи без промяна в графика.");
  const s = c.staff[0], row = c.cur.filter((r) => r.staff_id === s.id)[0], letters = ((row && row.letters) || []).slice(), locked = (row && row.locked) || {};
  const lk = items.filter((k) => Object.prototype.hasOwnProperty.call(locked, String(k.day)));
  if (lk.length) throw new HttpError(409, "doc_locked", "Заключен код 🔒 на " + lk.map((k) => ddOf(c.m, k.day)).join(", ") + " — отключи клетката в графика и опитай пак.");
  const mat = items.filter((k) => k.now && DE.inMaternity(s, addDay(c.m.start, k.day)));
  if (mat.length) throw new HttpError(400, "maternity", "В майчинство на " + mat.map((k) => ddOf(c.m, k.day)).join(", ") + " (👥 Персонал).");
  items.forEach((k) => { while (letters.length < k.day) letters.push(""); letters[k.day - 1] = k.now; });
  while (letters.length && !letters[letters.length - 1]) letters.pop();
  await dispatch(repo, acc, { action: "save_rows", store: c.store, month: c.m.start.slice(0, 7), check_only: check, rows: [{ staff_id: s.id, letters, locked, version: (row && row.updated_at) || null }] })
    .catch((e) => { throw e instanceof HttpError && e.reason === "rest_absence" ? new HttpError(400, "rest_absence", docRestTxt(c, items)) : e; });
}
// Предложението: само кодове, които ТРЗ могат да приемат (grFixCodes) — иначе „Приеми“ би отказало по-късно.
function docCodes(c: DocCtx, items: DocCell[]): void {
  const snap = snapRows(c.month!) || [];
  const bad = items.filter((k) => {
    const r = snap.filter((x) => x.staff_id === k.staff_id)[0], date = addDay(c.m.start, k.day);
    return (grFixCodes(c.setup, (r && +(r.hours_per_day as number)) || 8, new Date(date + "T00:00:00Z").getUTCDay() === 0, date) as string[]).indexOf(k.now) < 0;
  });
  if (bad.length) throw new HttpError(400, "bad_cells", "Няма такъв код за договора и деня: " + bad.map((k) => ddOf(c.m, k.day) + " — „" + k.now + "“").join(", ") + ".");
}
async function docCheck(repo: Repo, acc: Access, c: DocCtx, w: DocWant): Promise<void> {
  if (!w.items.length) return;
  if (c.filed) docCodes(c, w.items); else await docDraft(repo, acc, c, w.items, true);
}
const docEvt = (repo: Repo, acc: Access, event: string, d: DocRow, extra: Record<string, unknown>, success = true) => {
  const e = docEntry(acc, event, d);
  return repo.gAudit({ ...e, success, details: { ...(e.details as Record<string, unknown>), ...extra } });
};
const docPending = (w: DocWant) => ({ apply_state: "pending_trz", applied_days: w.items, mismatch_note: w.note, reviewed_by: null, reviewed_at: null, reject_reason: null,
  processed_by: null, processed_at: null });                       // чака ТРЗ ⇒ не е обработен
// Записът в черновата за вече записан документ. Одитът е ПРЕДИ него и не се преглъща; пада ли нещо — редът пази DOC_FAIL_TXT.
async function docApplyDraft(repo: Repo, acc: Access, c: DocCtx, d: DocRow, w: DocWant): Promise<DocRow> {
  await docEvt(repo, acc, "grafik_doc_apply", d, { cells: w.items });
  try { await docDraft(repo, acc, c, w.items, false); }
  catch (e) {
    await docEvt(repo, acc, "grafik_doc_apply", d, { reason: e instanceof HttpError ? e.reason : "internal" }, false).catch(() => {});
    throw e;
  }
  // Графикът вече е сменен: паднал статус не е „опитай пак“ — сравнението в панела показва, че съвпада.
  const f = { apply_state: "applied", applied_days: w.items, mismatch_note: w.note };
  const r = await repo.updateDoc(d.id, f, d.apply_state || null).catch((e) => { console.error("grafik_doc_apply state:", e); return null; });
  return r || { ...d, ...f } as DocRow;
}
// Отказан запис: файлът няма ред и никой не би го видял — маха се (медицински данни). Само в своя обект и само без ред.
async function docOrphan(repo: Repo, acc: Access, b: Record<string, unknown>, p: RegExpExecArray): Promise<void> {
  try {
    const store = typeof b.store === "string" ? b.store : "";
    if (!store || !canDocWrite(acc, store) || String(await repo.storeId(store)).toLowerCase() !== p[1]) return;
    if ((await repo.listDocs(store, p[2] + "-01")).some((d) => d.file_path === p[0])) return;
    await repo.docRemove(p[0]);
  } catch (e) { console.error("grafik_doc orphan:", e); }
}
async function docReview(repo: Repo, acc: Access, b: Record<string, unknown>) {
  if (b.decision !== "accept" && b.decision !== "reject") throw new HttpError(400, "bad_request", "Решението е „Приеми“ или „Откажи“.");
  const yes = b.decision === "accept", event = yes ? "grafik_doc_accept" : "grafik_doc_reject";
  const d = await docById(repo, acc, b, (a, s) => (a.kind === "trz" || a.canAdmin) && canDocRead(a, s), event);
  const gone = () => new HttpError(409, "not_pending", "Предложението вече е обработено — обнови списъка.");
  if (d.apply_state !== "pending_trz") throw gone();
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (!yes && !reason) throw new HttpError(400, "reason", "Причината е задължителна.");
  if (reason.length > 300) throw new HttpError(400, "reason", "Причината е до 300 знака.");
  const m = needMonth(d.month.slice(0, 7)), month = await repo.getMonth(d.store_name, m.start);
  if (!isFiled(month)) throw new HttpError(409, "not_filed", "Графикът е върнат в чернова — промяната я нанася обектът.");
  const by = { reviewed_by: acc.name || acc.email, reviewed_at: new Date().toISOString() };
  if (!yes) {
    await docEvt(repo, acc, event, d, { reason });
    const r = await repo.updateDoc(d.id, { ...by, apply_state: "rejected", reject_reason: reason }, "pending_trz");
    if (!r) { await docEvt(repo, acc, event, d, { reason: "not_pending" }, false).catch(() => {}); throw gone(); }
    return { document: docView(r), saved: 0 };
  }
  if (!canFixMonth(acc, month)) throw new HttpError(409, "fix_status", DOC_WAIT_TXT);
  const c = await docCtx(repo, d.store_name, m, d), items = DE.docItems(c.plan, d.applied_days || []);
  if (b.key !== DE.docKey(items)) throw new HttpError(409, "plan_changed", DOC_STALE_TXT);
  // Първо статусът (двама не могат да решат едновременно), после поправките; паднат ли — предложението пак чака.
  const r = await repo.updateDoc(d.id, { ...by, apply_state: "accepted" }, "pending_trz");
  if (!r) throw gone();
  try {
    await docEvt(repo, acc, event, d, { cells: items });
    if (items.length) {
      await fixesBulkSet(repo, acc, { store: d.store_name, month: m.start.slice(0, 7), items: items.map((k) => ({ staff_id: k.staff_id, day: k.day, code: k.now })),
        reason: DOC_FIX_REASON });
    }
  } catch (e) {
    await docEvt(repo, acc, event, d, { reason: e instanceof HttpError ? e.reason : "internal" }, false).catch(() => {});
    const back = await repo.updateDoc(d.id, { apply_state: "pending_trz", reviewed_by: null, reviewed_at: null }, "accepted").catch(() => null);
    if (!back) throw new HttpError(500, "doc_partial", "Поправките НЕ са записани, а документът остана „приет“ — провери официалния и ги нанеси там.");
    throw e;
  }
  return { document: docView(r), saved: items.length };
}

// ── „Обработен“, броячите в „🏬 Обекти“ и файловете без запис (решения на Тенчо 25–26.12.2026, сесия grafik-dokumenti-3) ──
const canDocProcess = (a: Access, s: string) => (a.kind === "trz" || a.canAdmin) && canDocRead(a, s);
export const DOC_DONE_TXT = "Документът е обработен от ТРЗ — първо ТРЗ да натисне „↩ Не е обработен“.";
// Обработен документ обектът не трие и не предлага наново (предложението сваля „обработен“ и би отворило триенето). Admin може.
async function docDoneStop(repo: Repo, acc: Access, d: DocRow, event: string): Promise<void> {
  if (!d.processed_at || acc.canAdmin) return;
  await docEvt(repo, acc, event, d, { reason: "processed" }, false).catch(() => {});
  throw new HttpError(409, "processed", DOC_DONE_TXT);
}
async function docProcess(repo: Repo, acc: Access, b: Record<string, unknown>) {
  if (typeof b.done !== "boolean") throw new HttpError(400, "bad_request", "done трябва да е да / не.");
  const event = b.done ? "grafik_doc_process" : "grafik_doc_unprocess", d = await docById(repo, acc, b, canDocProcess, event);
  if (acc.kind === "trz" && !hasSubmission(await repo.getMonth(d.store_name, d.month))) throw new HttpError(404, "not_submitted", "Графикът за този месец още не е подаден.");
  if (b.done && d.apply_state === "pending_trz") throw new HttpError(409, "pending_trz", "Документът чака ТРЗ — първо „Приеми“ или „Откажи“.");
  if (!!d.processed_at === b.done) throw new HttpError(409, "stale", b.done ? "Документът вече е обработен — обнови списъка." : "Документът вече не е обработен — обнови списъка.");
  // Одитът е преди записа и не се преглъща. was — статусът, който е видян: станал ли е междувременно „чака ТРЗ“, нищо не се пише.
  await docEvt(repo, acc, event, d, {});
  const r = await repo.updateDoc(d.id, b.done ? { processed_by: acc.name || acc.email, processed_at: new Date().toISOString() } : { processed_by: null, processed_at: null }, d.apply_state || null, !d.processed_at);
  if (!r) { await docEvt(repo, acc, event, d, { reason: "stale" }, false).catch(() => {}); throw new HttpError(409, "stale", "Документът е сменен междувременно — обнови списъка."); }
  return { document: docView(r) };
}
// Броячите: обектите са тези от „overview“ за СЪЩИЯ човек (acc — без docAccess: admin-регионален вижда там само своите); числата — от
// правилото на панела (GrafikEngine.docsAbs / docSummary) върху същите данни, които load_month дава на този човек. Без имена.
async function docSummaryAll(repo: Repo, acc: Access, b: Record<string, unknown>) {
  if (["admin", "regional", "trz", "view"].indexOf(acc.kind) < 0) throw new HttpError(403, "forbidden", "Нямате достъп до „🏬 Обекти“.");
  const m = needMonth(b.month), ym = m.start.slice(0, 7), names = await repo.storeNames(), sc = await scopeStores(repo, names, m.start);
  const visible = (acc.readAll ? names : names.filter((n) => acc.read.indexOf(n) >= 0)).filter((n) => !!(sc.company[n] || sc.noVtr[n]));
  const byStore: Record<string, MonthRow> = {};
  (await repo.listMonths(m.start, visible)).forEach((r) => { byStore[r.store_name] = r; });
  const list = await Promise.all(visible.map(async (n) => {
    const mo = byStore[n] || null;
    if (acc.kind === "trz" && !hasSubmission(mo)) return null;      // неподаден месец — ТРЗ няма брояч
    const can_open = canDocRead(docAccess(acc), n);
    try {
      const view = acc.kind === "trz" ? lastSubmittedView(mo!) : null, seen = view ? view.month_row : mo, filed = isFiled(seen);
      const [raw, staff, docs, rows, changes, fixes] = await Promise.all([repo.setupRaw(n), repo.listStaff(n), repo.listDocs(n, m.start),
        !filed && mo ? repo.listRows(mo.id) : Promise.resolve([] as RowRec[]), filed ? repo.listChanges(mo!.id) : Promise.resolve([] as ChangeRow[]), filed ? repo.listFixes([mo!.id]) : Promise.resolve([] as FixRow[])]);
      const who = view && view.staff ? liveDates(view.staff, staff) : staff;
      const q = DE.peoplePresence({ setup: resolveSetup(raw, m.start, m.end, seasonPin(seen)), filed, snapshot: filed ? seen!.snapshot : null, changes, fixes, staff: who, rows }, ym);
      const s = DE.docSummary(DE.docsAbs(q, who, ym), docs);
      return sc.noVtr[n] && !s.abs && !docs.length ? null : { store: n, no: s.no, open: s.open, done: s.done, can_open };
    } catch (e) { console.error("doc_summary " + n + ":", e); return { store: n, error: true, can_open }; }   // един обект не спира другите
  }));
  return { month: m.start, stores: list.filter((x) => !!x) };
}
// Файл без ред: затворен раздел преди „Запиши пак“, отнето право, паднало чистене. Само по-стари от денонощие — по-новият може още да чака
// „Запиши пак“ в нечий раздел. Затова се чисти с бутон от ТРЗ / admin, а не само при запис.
export const DOC_ORPHAN_HOURS = 24;
async function docOrphans(repo: Repo, store: string, m: MonthSpan): Promise<string[]> {
  const id = await repo.storeId(store);
  if (!id) return [];
  const files = await repo.docFiles(id.toLowerCase() + "/" + m.start.slice(0, 7)), old = Date.now() - DOC_ORPHAN_HOURS * 3600000;
  const cand = files.filter((f) => DOC_PATH.test(f.path) && !!f.created_at && Date.parse(f.created_at) < old).map((f) => f.path);
  if (!cand.length) return [];
  const used = (await repo.listDocs(store, m.start)).map((d) => d.file_path);      // след файловете: записаният междувременно не е без ред
  return cand.filter((p) => used.indexOf(p) < 0);
}

// ── Документи на персонала (решения на Тенчо 30.12.2026, сесия grafik-dokumenti-personal) — ЕГН и заплата ──────
// Виждат и качват: управителят (своя обект), регионалният (своите), ТРЗ и admin (всички) — кръгът на canDocRead. Обработват ТРЗ и
// admin. Трият: качилият — до обработване; ТРЗ и admin — винаги. Действията sdoc_* вървят с docAccess, както doc_*.
// Одитът (само grafik_audit, без името на файла и бележката) е ПРЕДИ действието и не се преглъща: не се ли запише — нищо не става.
export const SDOC_TYPES = ["dogovor", "sporazumenie", "prekratyavane", "drugo"];
export const SDOC_INBOX_MAX = 500;
const SDOC_PATH = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/staff\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|pdf)$/;
const canSdoc = canDocRead;
const canSdocAll = (a: Access) => a.kind === "trz" || a.canAdmin;
const canSdocDelete = (a: Access, d: SDocRow) => canSdocAll(a) || (canSdoc(a, d.store_name) && !d.processed_at && d.uploaded_by_email.toLowerCase() === a.email);
const sdocView = (acc: Access, { file_path: _p, uploaded_by_email: _e, ...d }: SDocRow) => ({ ...d, can_delete: canSdocDelete(acc, { ...d, file_path: _p, uploaded_by_email: _e }) });
const sdocEvt = (repo: Repo, acc: Access, event: string, d: Pick<SDocRow, "id" | "store_name" | "staff_id" | "doc_type" | "doc_date">, success = true, reason?: string) =>
  repo.gAudit(gEntry(acc, event, d.store_name, null, success, { document_id: d.id, staff_id: d.staff_id, doc_type: d.doc_type, doc_date: d.doc_date, ...(reason ? { reason } : {}) }, null));
async function sdocTarget(repo: Repo, acc: Access, b: Record<string, unknown>) {
  const store = await needStore(repo, acc, b.store, "read");
  if (!canSdoc(acc, store)) throw new HttpError(403, "forbidden_store", "Нямате достъп до документите на персонала на този обект.");
  const type = String(b.doc_type || "");
  if (SDOC_TYPES.indexOf(type) < 0) throw new HttpError(400, "bad_request", "Невалиден вид документ.");
  const date = optDate(b.doc_date, "датата на документа");
  if (!date) throw new HttpError(400, "bad_request", "Липсва датата на документа.");
  if (b.note !== undefined && b.note !== null && typeof b.note !== "string") throw new HttpError(400, "bad_request", "Невалидна бележка.");
  const note = String(b.note || "").trim();
  if (note.length > 500) throw new HttpError(400, "bad_request", "Бележката е до 500 знака.");
  const sid = uuid(b.staff_id, "staff_id"), st = (await repo.getStaff([sid]))[0];
  if (!st || st.store_name !== store) throw new HttpError(400, "bad_staff", "Човекът не е в персонала на този обект.");
  const fileName = docFileName(b.file_name), storeId = await repo.storeId(store);
  if (!storeId) throw new HttpError(400, "bad_request", "Няма такъв обект.");
  return { store, storeId: storeId.toLowerCase(), type, date, note: note || null, sid, fileName };
}
async function sdocById(repo: Repo, acc: Access, b: Record<string, unknown>, can: (a: Access, d: SDocRow) => boolean, event: string): Promise<SDocRow> {
  const d = await repo.sdocGet(uuid(b.document_id, "document_id"));
  if (!d) throw new HttpError(404, "not_found", "Документът не е намерен — обнови списъка.");
  if (!canSdoc(acc, d.store_name) || !can(acc, d)) {
    const own = canSdoc(acc, d.store_name), done = own && !!d.processed_at;
    await sdocEvt(repo, acc, event, d, false, own ? "not_allowed" : "forbidden_store").catch(() => {});
    if (!own) throw new HttpError(403, "forbidden_store", "Нямате достъп до този документ.");
    throw new HttpError(403, "not_allowed", event !== "grafik_sdoc_delete" ? "Документите обработват ТРЗ и admin."
      : done ? "Документът е обработен — трият го само ТРЗ и admin." : "Документа трие само който го е качил, ТРЗ и admin.");
  }
  return d;
}
// Отказан запис: файлът няма ред и никой не би го видял — маха се. Само в папката на своя обект и само без ред.
async function sdocOrphan(repo: Repo, acc: Access, b: Record<string, unknown>, p: RegExpExecArray): Promise<void> {
  try {
    const store = typeof b.store === "string" ? b.store : "";
    if (!store || !canSdoc(acc, store) || String(await repo.storeId(store)).toLowerCase() !== p[1]) return;
    if ((await repo.sdocList(store)).some((d) => d.file_path === p[0])) return;
    await repo.docRemove(p[0]);
  } catch (e) { console.error("grafik_sdoc orphan:", e); }
}
// Файлове без ред, по-стари от денонощие (както docOrphans) — във всички обекти.
async function sdocOrphans(repo: Repo): Promise<{ store: string; path: string }[]> {
  const old = Date.now() - DOC_ORPHAN_HOURS * 3600000;
  const per = await Promise.all((await repo.storeNames()).map(async (store) => {
    const id = await repo.storeId(store);
    if (!id) return [];
    const cand = (await repo.docFiles(id.toLowerCase() + "/staff")).filter((f) => SDOC_PATH.test(f.path) && !!f.created_at && Date.parse(f.created_at) < old);
    if (!cand.length) return [];
    const used = (await repo.sdocList(store)).map((d) => d.file_path);   // след файловете: записаният междувременно не е без ред
    return cand.filter((f) => used.indexOf(f.path) < 0).map((f) => ({ store, path: f.path }));
  }));
  return ([] as { store: string; path: string }[]).concat(...per);
}
async function sdocDispatch(repo: Repo, acc: Access, b: Record<string, unknown>): Promise<Record<string, unknown>> {
  const needAll = () => { if (!canSdocAll(acc)) throw new HttpError(403, "forbidden", "Само ТРЗ и admin."); };
  switch (b.action) {
    case "sdoc_list": {
      const store = await needStore(repo, acc, b.store, "read");
      if (!canSdoc(acc, store)) throw new HttpError(403, "forbidden_store", "Нямате достъп до документите на персонала на този обект.");
      return { store, can_process: canSdocAll(acc), documents: (await repo.sdocList(store)).map((d) => sdocView(acc, d)) };
    }
    // Броячът в „🏬 Обекти“ — само числото, без одит на списък.
    case "sdoc_count": { needAll(); return { open: await repo.sdocCount() }; }
    case "sdoc_inbox": {
      needAll();
      const { rows, count } = await repo.sdocInbox(b.done === true, SDOC_INBOX_MAX), who: Record<string, string> = {};
      if (rows.length) (await repo.getStaff(Array.from(new Set(rows.map((d) => d.staff_id))))).forEach((s) => { who[s.id] = String(s.full_name || s.short_name || ""); });
      return { done: b.done === true, count, documents: rows.map((d) => ({ ...sdocView(acc, d), staff_name: who[d.staff_id] || "" })) };
    }
    case "sdoc_upload_url": {
      const t = await sdocTarget(repo, acc, b);
      if (typeof b.size !== "number" || !Number.isInteger(b.size) || b.size < 1) throw new HttpError(400, "bad_request", "Невалиден размер на файла.");
      if (b.size > DOC_MAX_BYTES) throw new HttpError(400, "too_big", DOC_TOO_BIG);
      const ext = typeof b.mime === "string" && Object.prototype.hasOwnProperty.call(DOC_MIMES, b.mime) ? DOC_MIMES[b.mime] : "";
      if (!ext) throw new HttpError(400, "bad_type", DOC_BAD_TYPE);
      const path = t.storeId + "/staff/" + crypto.randomUUID() + "." + ext, url = await repo.docSignUpload(path);
      if (!url) throw new HttpError(500, "upload_url", "Хранилището не даде адрес за качване — опитай пак.");
      return { path, upload_url: url };
    }
    case "sdoc_register": {
      const p = typeof b.path === "string" ? SDOC_PATH.exec(b.path) : null;
      if (!p) throw new HttpError(400, "bad_path", "Невалиден път на файла.");
      try {
        const t = await sdocTarget(repo, acc, b);
        if (p[1] !== t.storeId) throw new HttpError(400, "bad_path", "Файлът е качен за друг обект.");
        const info = await repo.docInfo(p[0]);
        if (!info) throw new HttpError(404, "no_file", "Файлът не е качен в хранилището — качи го пак.");
        if (!(info.size > 0) || info.size > DOC_MAX_BYTES) throw new HttpError(400, "too_big", DOC_TOO_BIG);
        if (DOC_MIMES[info.mime] !== p[2]) throw new HttpError(400, "bad_type", DOC_BAD_TYPE);
        if ((await repo.sdocList(t.store)).some((x) => x.file_path === p[0])) throw new HttpError(409, "already_registered", "Този файл вече е записан.");
        const name = acc.name || acc.email, row = { id: crypto.randomUUID() as string, store_name: t.store, staff_id: t.sid, doc_type: t.type, doc_date: t.date };
        await sdocEvt(repo, acc, "grafik_sdoc_upload", row);
        try {
          const d = await repo.sdocInsert({ ...row, note: t.note, file_path: p[0], file_name: t.fileName, file_size: info.size, mime: info.mime, uploaded_by: name, uploaded_by_email: acc.email,
            // Каченото от ТРЗ не е „ново“ за ТРЗ.
            ...(acc.kind === "trz" ? { processed_by: name, processed_at: new Date().toISOString() } : {}) });
          return { document: sdocView(acc, d) };
        } catch (e) {
          await sdocEvt(repo, acc, "grafik_sdoc_upload", row, false, e instanceof HttpError ? e.reason : "internal").catch(() => {});
          throw e;
        }
      } catch (e) {
        if (e instanceof HttpError && e.reason === "db_constraint" && /file_path/.test(e.message)) throw new HttpError(409, "already_registered", "Този файл вече е записан.");
        if (e instanceof HttpError && e.status < 500 && e.reason !== "already_registered") await sdocOrphan(repo, acc, b, p);
        throw e;
      }
    }
    case "sdoc_url": {
      const d = await sdocById(repo, acc, b, () => true, "grafik_sdoc_open");
      const url = await repo.docSignUrl(d.file_path, DOC_URL_SECONDS);
      if (!url) throw new HttpError(404, "no_file", "Файлът не е намерен в хранилището.");
      await sdocEvt(repo, acc, "grafik_sdoc_open", d);
      return { url, expires_in: DOC_URL_SECONDS };
    }
    case "sdoc_process": {
      if (typeof b.done !== "boolean") throw new HttpError(400, "bad_request", "done трябва да е да / не.");
      const event = b.done ? "grafik_sdoc_process" : "grafik_sdoc_unprocess", d = await sdocById(repo, acc, b, canSdocAll, event);
      const stale = () => new HttpError(409, "stale", b.done ? "Документът вече е обработен — обнови списъка." : "Документът вече не е обработен — обнови списъка.");
      if (!!d.processed_at === b.done) throw stale();
      await sdocEvt(repo, acc, event, d);
      const r = await repo.sdocUpdate(d.id, b.done ? { processed_by: acc.name || acc.email, processed_at: new Date().toISOString() } : { processed_by: null, processed_at: null }, !d.processed_at);
      if (!r) { await sdocEvt(repo, acc, event, d, false, "stale").catch(() => {}); throw stale(); }
      return { document: sdocView(acc, r) };
    }
    // Първо редът (за качилия — с условие „още не е обработен“), после файлът; останал файл излиза във „файлове без запис“.
    case "sdoc_delete": {
      const d = await sdocById(repo, acc, b, canSdocDelete, "grafik_sdoc_delete");
      await sdocEvt(repo, acc, "grafik_sdoc_delete", d);
      if (!(await repo.sdocDelete(d.id, !canSdocAll(acc)))) {
        await sdocEvt(repo, acc, "grafik_sdoc_delete", d, false, "stale").catch(() => {});
        throw new HttpError(409, "stale", "Документът вече е обработен или изтрит — обнови списъка.");
      }
      const left = await repo.docRemove(d.file_path).then(() => false, (e) => { console.error("grafik_sdoc_delete file:", e); return true; });
      return { deleted: 1, ...(left ? { file_left: true } : {}) };
    }
    case "sdoc_orphans": { needAll(); return { orphans: (await sdocOrphans(repo)).length }; }
    case "sdoc_orphans_clean": {
      needAll();
      const list = await sdocOrphans(repo);
      if (list.length) await repo.gAudit(gEntry(acc, "grafik_sdoc_orphans_clean", null, null, true, { files: list.map((x) => x.path) }, null));
      for (const x of list) await repo.docRemove(x.path);
      return { deleted: list.length };
    }
  }
  throw new HttpError(400, "bad_request", "Непознато действие.");
}

// Поправка на ТРЗ в официалния (решение на Тенчо 18.12.2026): ТРЗ и admin; при „одобрен от регионалния“ и „одобрен“.
// Чернова (вкл. върнат) и „подаден“ — не (решение Д). Регионалният и обектът — не.
export function canFixMonth(acc: Access, month: MonthRow | null | undefined): boolean {
  return !!month && (month.status === "approved_regional" || month.status === "approved") && (acc.kind === "trz" || acc.canAdmin);
}
// ── Едновременна работа (23.12.2026, сесия grafik-obnovyavane-kolegi) ──────────────────────────
// Състоянието на месеца като низ: сменя се при подаване, двете одобрения и връщане — не при запис на ред (за него са
// версиите на редовете). Черновата, която ТРЗ не вижда, е само със статуса си (както в обзора).
export type MonthState = { store_name: string; status: string; submitted_at?: string | null; submitted_by_name?: string | null; approved_at?: string | null; approved_by_name?: string | null;
  regional_approved_at?: string | null; regional_approved_by_name?: string | null; returned_at?: string | null; returned_by_name?: string | null;
  updated_at?: string; correction_state?: string | null; corr_opened_by?: string | null };
export function monthState(acc: Access, m: MonthState | null | undefined): string {
  if (!m) return "draft||||";                                       // няма ред = празна чернова: първият запис не е „смяна на статуса“
  if (acc.kind === "trz" && !filedStatus(m.status) && !m.returned_at) return "draft||||";
  // Корекцията (29.12.2026) — започване, запис и отказ сменят updated_at на одобрен месец.
  const corr = m.status !== "approved" ? "" : m.correction_state ? "|" + m.correction_state + "|" + (m.updated_at || "")
    : m.updated_at && m.approved_at && Date.parse(m.updated_at) > Date.parse(m.approved_at) ? "|" + m.updated_at : "";
  return [m.status, m.submitted_at, m.regional_approved_at, m.approved_at, m.returned_at].map((x) => x || "").join("|") + corr;
}
const filedStatus = (s: string) => s === "submitted" || s === "approved_regional" || s === "approved";
function stateBy(m: MonthState | null | undefined): string | null {
  if (!m) return null;
  if (m.correction_state) return m.corr_opened_by || null;
  // Одобрен и после сменен = записана / отказана корекция: името на ТРЗ би било грешният човек (кой — в лентата на официалния).
  if (m.status === "approved" && m.updated_at && m.approved_at && Date.parse(m.updated_at) > Date.parse(m.approved_at)) return null;
  return (m.status === "approved" ? m.approved_by_name : m.status === "approved_regional" ? m.regional_approved_by_name : m.status === "submitted" ? m.submitted_by_name : m.returned_by_name) || null;
}
// Съдържанието на ред — без празните накрая и без значение от реда на ключовете.
function rowKey(letters: unknown, locked: unknown): string {
  const L = (Array.isArray(letters) ? letters : []).map((x) => x || "");
  while (L.length && L[L.length - 1] === "") L.pop();
  const K = isObj(locked) ? locked : {};
  return JSON.stringify([L, Object.keys(K).sort().map((k) => [k, K[k]])]);
}
// Кои от пратените редове са сменени, след като браузърът ги е заредил. version: липсва → стар портал, минава; null →
// „при мен няма ред“; низ → updated_at на заредения ред. Същото съдържание не е конфликт (изгубен отговор, повторен запис).
export function rowConflicts(sent: Record<string, unknown>[], cur: RowRec[]): RowRec[] {
  const by: Record<string, RowRec> = {};
  cur.forEach((r) => { by[r.staff_id] = r; });
  return sent.filter((r) => r.version !== undefined && !!by[r.staff_id as string]).filter((r) => {
    const c = by[r.staff_id as string];
    if (typeof r.version === "string" && Date.parse(r.version) === Date.parse(c.updated_at || "")) return false;
    return rowKey(r.letters, r.locked) !== rowKey(c.letters, c.locked);
  }).map((r) => by[r.staff_id as string]);
}
export function reopenedOf(month: MonthRow | null | undefined): Reopened | null {
  if (!month || month.status !== "draft" || !isObj(month.snapshot) || !isObj(month.snapshot.reopened)) return null;
  return month.snapshot.reopened as Reopened;
}
// Подаден или върнат с пазено подаване — това виждат ТРЗ.
export function hasSubmission(month: MonthRow | null | undefined): boolean { return isFiled(month) || !!reopenedOf(month); }
// Върнатият месец, както изглеждаше подаден: статус, кой и кога, снимката (без letters / staff),
// редовете от letters и персоналът към връщането (null — няма го в снимката).
// 29.12.2026: датите „Назначен на“ / „Напуснал на“ важат веднага — и върху пазения персонал на върнат месец (ТРЗ).
export function liveDates(kept: Staff[], live: Staff[]): Staff[] {
  const by: Record<string, Staff> = {}; live.forEach((s) => { by[s.id] = s; });
  return kept.map((s) => by[s.id] ? { ...s, hired_on: by[s.id].hired_on ?? null, left_on: by[s.id].left_on ?? null } : s);
}
export function lastSubmittedView(month: MonthRow): { month_row: MonthRow; rows: RowRec[]; staff: Staff[] | null } | null {
  const r = reopenedOf(month);
  if (!r) return null;
  const snap = { ...(month.snapshot as Record<string, unknown>) };
  const letters = isObj(snap.letters) ? snap.letters as Record<string, { letters?: unknown; locked?: unknown }> : {};
  const staff = Array.isArray(snap.staff) ? (snap.staff as Staff[]).map((x) => ({ ...x })) : null;
  delete snap.letters; delete snap.staff;
  const rows: RowRec[] = Object.keys(letters).map((sid) => ({
    month_id: month.id, staff_id: sid,
    letters: Array.isArray(letters[sid].letters) ? (letters[sid].letters as string[]).slice() : [],
    locked: isObj(letters[sid].locked) ? { ...(letters[sid].locked as Record<string, string>) } : {},
  }));
  return { month_row: { ...month, status: "submitted", submitted_at: r.submitted_at, submitted_by: r.submitted_by, submitted_by_name: r.submitted_by_name, snapshot: snap }, rows, staff };
}
// Връщане в чернова — „↩ Върни в чернова“ (reopen) и „↩ Върни с коментар“ (return, етап Б).
// Последното подаване се пази в снимката (reopenedOf / lastSubmittedView) — за ТРЗ; одобрението
// се нулира; коментарът — в колоните (последното връщане) и в reopened.
async function returnToDraft(repo: Repo, acc: Access, store: string, m: { start: string }, month: MonthRow, comment: string | null, at = new Date().toISOString()) {
  const letters: Record<string, { letters: string[]; locked: Record<string, string> }> = {};
  (await repo.listRows(month.id)).forEach((r) => { letters[r.staff_id] = { letters: r.letters || [], locked: r.locked || {} }; });
  const keptStaff = JSON.parse(JSON.stringify(await repo.listStaff(store))) as Staff[];   // копие — както в jsonb
  const reopened: Reopened = { at, by: acc.email, by_name: acc.name, submitted_at: month.submitted_at, submitted_by: month.submitted_by, submitted_by_name: month.submitted_by_name, was: month.status };
  if (comment) reopened.comment = comment;
  // Кой беше подал / одобрил — преди записа (updateMonth ги нулира; репото може да върне същия обект).
  const was = { status: month.status, submitted_by: month.submitted_by, submitted_at: month.submitted_at, approved_by: month.approved_by || null, regional_approved_by: month.regional_approved_by || null };
  const ok = await repo.updateMonth(month.id, {
    status: "draft", submitted_at: null, submitted_by: null, submitted_by_name: null,
    approved_at: null, approved_by: null, approved_by_name: null,
    regional_approved_at: null, regional_approved_by: null, regional_approved_by_name: null,
    return_comment: comment, returned_at: at, returned_by_name: acc.name,
    snapshot: { ...(isObj(month.snapshot) ? month.snapshot : {}), letters, staff: keptStaff, reopened }, updated_at: at,
  }, month.status);
  if (!ok) throw new HttpError(409, "not_submitted", "Графикът не е подаден.");
  // Решение а: промените остават за новото подаване; броят им — за предупреждението в екрана.
  const kept = (await repo.listChanges(month.id)).length;
  await audit(repo, acc, comment ? "grafik_return" : "grafik_reopen", store, { month: m.start, was: was.status, was_submitted_by: was.submitted_by, was_submitted_at: was.submitted_at, was_approved_by: was.approved_by, was_regional_approved_by: was.regional_approved_by, comment, changes_kept: kept });
  return { status: "draft", changes: kept, comment };
}
// Щампите на сървъра върху снимката — общо за „Подай“ и „Запиши корекцията“.
// Д (04.12.2026): official_store — от живия персонал (не от браузъра): подаденият месец пази тогавашния официален обект
// (officialOf). Преди миграцията (без колоната) — без ключа. 16.12.2026: under_norm — причината също от живия персонал.
function stampSnapshot(rows: Record<string, unknown>[], staff: Staff[], setup: ReturnType<typeof resolveSetup>, store: string, acc: Access, m: { start: string; days: number }) {
  const offOf: Record<string, unknown> = {}, unOf: Record<string, string> = {};
  staff.forEach((s) => { if (underNormOk(s)) unOf[s.id] = String(s.under_norm_reason || "").trim() || "—"; });
  staff.forEach((s) => { if ("official_store" in s) offOf[s.id] = typeof s.official_store === "string" && s.official_store && s.official_store !== store ? s.official_store : null; });
  return {
    rows: rows.map((r) => {
      const x: Record<string, unknown> = { ...r };
      delete x.official_store;
      if (String(r.staff_id) in offOf) x.official_store = offOf[String(r.staff_id)];
      delete x.under_norm;
      if (unOf[String(r.staff_id)]) x.under_norm = unOf[String(r.staff_id)];
      return x;
    }),
    header: {
      company_name: setup.company!.name, company_addr: setup.company!.addr, company_eik: setup.company!.eik,
      store_blank_name: setup.store!.blank_name, store_address: setup.store!.address,
      approver: setup.approver, compiled_by: acc.name, vtr_id: setup.vtr_id, season: setup.season,
      month: m.start, days: m.days,
    },
    fixes_rule: true,                                                  // 23.12.2026: pendingFixes
  };
}
// ── „✏️ Корекция“ на одобрен месец (решения на Тенчо 29 и 30.12.2026; сесии grafik-korekcia, grafik-korekcia-bez-odobrenie) ──
// Обектът сменя буквите от утре нататък и записва; ТРЗ не одобрява — получава писмо. Месецът остава approved: докато корекцията се
// подготвя, снимката е старият официален; „💾 Запиши корекцията“ я сменя веднага. Новите букви са в grafik_rows — колегите ги виждат и
// печатат; старите — в correction.base. from — първият отключен ден при започването: от него нататък официалният взема новите дни (и
// минатите, докато се е подготвяла), а преди него кодовете са тези от старата снимка (GrafikEngine.frozenFor). Пише се само ден след днешния.
export const CORR_BUSY = "По графика има започната корекция — първо тя се приключва: обектът я записва или я отказва.";
export const CORR_GONE = "Корекцията вече не е в това състояние — обнови страницата.";
export const CORR_PAST = "Корекцията е само от утре нататък — отработените дни се описват в ✎ Промени.";
const CORR_WAIT = "Корекцията се записва в момента от колега — изчакай малко и обнови страницата.";
// Печатът стои само докато трае записът: буква, записана след прочитането на редовете, не би стигнала в официалния. Прекъснат запис
// го оставя — затова изтича.
const CORR_SEAL_MS = 180_000;
const corrSealed = (c: Correction | null): boolean => !!c && !!c.sealed_at && Date.now() - Date.parse(c.sealed_at) < CORR_SEAL_MS;
const sameCorr = (a: Correction, b: Correction | null): boolean => !!b && a.opened_at === b.opened_at && (a.sealed_at || null) === (b.sealed_at || null);
export function corrMinDay(m: { start: string; end: string; days: number }, today: string): number {
  return today < m.start ? 1 : today >= m.end ? m.days + 1 : +today.slice(8, 10) + 1;
}
export function canCorrect(acc: Access, store: string, m: { start: string; end: string; days: number }, month: MonthRow | null | undefined, today: string): boolean {
  return !!month && month.status === "approved" && !month.correction_state && canEdit(acc, store) && corrMinDay(m, today) <= m.days;
}
const noCorr = (mo: MonthRow | null): MonthRow | null => {
  if (!mo) return mo;
  const { correction: _c, correction_state: _s, ...rest } = mo;
  return rest;
};
// Буквите на одобрения график, докато тече корекция; без корекция — редовете, както са.
function baseRows(month: MonthRow, rows: RowRec[]): RowRec[] {
  const c = corrOf(month);
  if (!c) return rows;
  return Object.keys(c.base).map((id) => ({ month_id: month.id, staff_id: id, letters: (c.base[id].letters || []).slice(), locked: { ...(c.base[id].locked || {}) } }));
}
function corrFixStop(month: MonthRow, day: number): void {
  const c = corrOf(month);
  if (c && day >= c.from) throw new HttpError(409, "correction_active", "Този ден е в започната корекция — поправя се, след като обектът я запише или откаже.");
}
const codeAt = (rows: Record<string, unknown>[], id: string, day: number): string => {
  const r = rows.filter((x) => x.staff_id === id)[0];
  return r && Array.isArray(r.codes) ? String((r.codes as unknown[])[day - 1] || "") : "";
};
// Поправките на ТРЗ, които записът маха: в ден от корекцията, чийто код е сменен, и вече не отговарят (както при ново подаване).
export function corrStaleFixes(old: Record<string, unknown>[], neu: Record<string, unknown>[], from: number, fixes: FixRow[]): FixRemoved[] {
  return staleFixes(fixes.filter((f) => f.day >= from && codeAt(old, f.staff_id, f.day) !== codeAt(neu, f.staff_id, f.day)), neu);
}
// Сменените дни по хора — буквите и официалните кодове; вторият договор повтаря първия и не се брои в n.
function corrDays(c: Correction, rows: RowRec[], old: Record<string, unknown>[], neu: Record<string, unknown>[], staff: Staff[], days: number): { days: CorrPerson[]; n: number } {
  const cur = workRows(rows), out: CorrPerson[] = [];
  for (const id of Array.from(new Set(Object.keys(cur).concat(neu.map((r) => String(r.staff_id)))))) {
    const s = staff.filter((x) => x.id === id)[0], a = c.base[id] || { letters: [], locked: {} }, b = cur[id] || { letters: [], locked: {} }, letters: CorrDay[] = [], codes: CorrDay[] = [];
    const txt = (r: { letters: string[]; locked: Record<string, string> }, d: number) => (r.letters[d - 1] || "") + ((r.locked || {})[d] ? " 🔒" + r.locked[d] : "");
    for (let d = 1; d <= days; d++) {
      if (txt(a, d) !== txt(b, d)) letters.push({ day: d, was: txt(a, d), now: txt(b, d) });
      if (codeAt(old, id, d) !== codeAt(neu, id, d)) codes.push({ day: d, was: codeAt(old, id, d), now: codeAt(neu, id, d) });
    }
    if (letters.length || codes.length) out.push({ staff_id: id, name: String((s && (s.full_name || s.short_name)) || "служител"), letters, codes, ...(s && pairPart(s) === 2 ? { pair2: true } : {}) });
  }
  out.sort((x, y) => x.name.localeCompare(y.name, "bg"));
  return { days: out, n: out.filter((x) => !x.pair2).reduce((k, x) => k + x.letters.length, 0) };
}
function corrView(acc: Access, store: string, m: { start: string; end: string; days: number }, month: MonthRow, today: string) {
  const c = corrOf(month)!, edit = canEdit(acc, store);
  return {
    state: "draft", from: c.from, min_day: Math.max(c.from, corrMinDay(m, today)), opened_at: c.opened_at, opened_by_name: c.opened_by_name,
    can_edit: edit, can_cancel: edit, ...(acc.kind !== "trz" ? { base: c.base } : {}),
  };
}
function corrEditable(acc: Access, store: string, month: MonthRow | null): Correction {
  const c = corrOf(month);
  if (!c) throw new HttpError(409, "correction_gone", CORR_GONE);
  if (!canEdit(acc, store)) throw new HttpError(403, "forbidden_store", "Нямате права да променяте графика на този обект.");
  return c;
}
// Клетките на записа: само дни след днешния (и от from нататък); ден с „Промяна“ — през „✎ Промени“ (пази буквата по план).
async function corrCells(repo: Repo, acc: Access, store: string, m: { start: string; end: string; days: number }, month: MonthRow, rows: Record<string, unknown>[], today: string): Promise<void> {
  const before = workRows(await repo.listRows(month.id)), after = workRows(rows as { staff_id: string; letters?: string[]; locked?: Record<string, string> }[]);
  const cells = workCells(before, after).map((c) => ({ staff_id: c.staff_id, day: c.day }));
  Object.keys(after).forEach((id) => {
    const a = (before[id] || { locked: {} }).locked, b = after[id].locked;
    Array.from(new Set(Object.keys(a).concat(Object.keys(b)))).forEach((d) => { if ((a[d] || "") !== (b[d] || "")) cells.push({ staff_id: id, day: +d }); });
  });
  if (!cells.length) return;
  const min = Math.max(corrOf(month)!.from, corrMinDay(m, today));
  if (cells.some((c) => c.day < min)) throw new HttpError(409, "correction_past", CORR_PAST);
  const chg = await repo.listChanges(month.id);
  if (cells.some((c) => chg.some((x) => x.staff_id === c.staff_id && x.day === c.day))) throw new HttpError(409, "work_fix_change", WORK_FIX_CHANGE_TXT);
  // Непосредствено преди записа: записва се от колега / записана / отказана / започната наново, докато се проверява → отказ.
  const c0 = corrOf(month)!, c1 = corrOf(await repo.getMonth(store, m.start));
  if (corrSealed(c1)) throw new HttpError(409, "correction_gone", CORR_WAIT);
  if (!sameCorr(c0, c1)) throw new HttpError(409, "correction_gone", CORR_GONE);
}
// След записа: корекцията приключена (или записвана от колега) точно междувременно → буквите се връщат (отказана — към одобрения график).
async function corrSaveCheck(repo: Repo, store: string, start: string, month: MonthRow, was: RowRec[], ids: string[], at: string): Promise<void> {
  const c0 = corrOf(month)!, now = await repo.getMonth(store, start), c1 = corrOf(now);
  if (sameCorr(c0, c1)) return;
  const cancelled = !(c1 && c1.opened_at === c0.opened_at) && corrMarks(now).length === corrMarks(month).length;
  const mine = (await repo.listRows(month.id)).filter((r) => ids.indexOf(r.staff_id) >= 0 && Date.parse(String(r.updated_at)) === Date.parse(at));
  await repo.upsertRows(mine.map((r) => {
    const p = cancelled ? c0.base[r.staff_id] : was.filter((x) => x.staff_id === r.staff_id)[0];
    return { month_id: month.id, staff_id: r.staff_id, letters: (p && p.letters) || [], locked: (p && p.locked) || {}, updated_at: new Date().toISOString(), updated_by: r.updated_by };
  }));
  throw new HttpError(409, "correction_gone", CORR_GONE);
}
// Версиите на редовете, от които браузърът е сметнал снимката: сменен междувременно ред → официалният не би отговарял на буквите.
const corrVersions = (rows: RowRec[], v: Record<string, unknown>) => rows.filter((r) => { const a = r.updated_at ? Date.parse(r.updated_at) : 0, b = v[r.staff_id] ? Date.parse(String(v[r.staff_id])) : 0; return a !== b; });
const sameRow = (a: { letters?: string[]; locked?: Record<string, string> } | undefined, b: { letters?: string[]; locked?: Record<string, string> } | undefined) =>
  rowKey((a || {}).letters, (a || {}).locked) === rowKey((b || {}).letters, (b || {}).locked);
// Проверките при „💾 Запиши корекцията“ — като „Подай“, върху целия месец. issues спират; notes — само бележка към ТРЗ: човек, при
// когото никой отключен ден не може да оправи нормата (вече напуснал; добавен след подаването, под нормата).
export function corrIssues(o: { staff: Staff[]; rows: RowRec[]; old: Record<string, unknown>[]; neu: Record<string, unknown>[]; m: { start: string; end: string; days: number }; from: number; today: string; setup: HoursSetup }) {
  const issues: string[] = [], notes: string[] = [], min = Math.max(o.from, corrMinDay(o.m, o.today)), mm = o.m.start.slice(5, 7);
  const works = (s: Staff, d: string) => !(typeof s.hired_on === "string" && d < s.hired_on) && !(typeof s.left_on === "string" && d > s.left_on);
  for (const s of o.staff) {
    const name = String(s.full_name || s.short_name || ""), r = o.rows.filter((x) => x.staff_id === s.id)[0], L = r && Array.isArray(r.letters) ? r.letters : [];
    const neu = o.neu.filter((x) => x.staff_id === s.id)[0] || {}, old = o.old.filter((x) => x.staff_id === s.id)[0];
    const mate = isPaired(s) ? o.staff.filter((x) => x.id !== s.id && x.pair_id === s.pair_id)[0] : null;
    let open = 0;
    for (let d = 1; d <= o.m.days; d++) {
      const date = addDay(o.m.start, d), at = p2(d) + "." + mm;
      if (d < o.from) {
        const want = works(s, date) ? codeAt(o.old, s.id, d) : "";
        if (codeAt(o.neu, s.id, d) !== want) throw new HttpError(409, "correction_codes", name + ", " + at + ": отработен ден е с друг официален код — презареди графика и запиши пак.");
      }
      if (works(s, date)) { if (d >= min) open++; continue; }
      if (d >= min && L[d - 1] && !(mate && works(mate, date))) issues.push(name + ": " + at + " е " + (typeof s.left_on === "string" && date > s.left_on ? "след напускането" : "преди назначаването") + " — махни „" + L[d - 1] + "“");
    }
    // Седмичният таван — само за човек с променен официален и от първата изцяло отключена седмица.
    const same = !!old && JSON.stringify(old.codes) === JSON.stringify(neu.codes);
    const list = submitIssues([s], r ? [r] : [], [neu], o.m.days, o.m.start, o.setup, same ? 99 : o.from), any = L.some((v) => !!v);
    if (list.length && (!open || (!old && any && typeof neu.diff === "number" && neu.diff < 0))) notes.push(...list); else issues.push(...list);
  }
  // Двойките — само отключените дни: миналите на втория договор не се пишат.
  const mates = o.rows.map((r) => {
    const s = o.staff.filter((x) => x.id === r.staff_id)[0], a = s && pairPart(s) === 2 ? o.staff.filter((x) => pairPart(x) === 1 && x.pair_id === s.pair_id)[0] : null;
    if (!a) return r;
    const want = pairLetters((o.rows.filter((x) => x.staff_id === a.id)[0] || { letters: [] }).letters || [], extraWork(o.setup as Parameters<typeof extraWork>[0]));
    return { ...r, letters: Array.from({ length: o.m.days }, (_, i) => (i + 1 < min ? want[i] : (r.letters || [])[i]) || "") };
  });
  return { issues: issues.concat(pairIssues(o.staff, mates, o.m.days, extraWork(o.setup as Parameters<typeof extraWork>[0]))), notes };
}
// Редовете на новата снимка: непипнат човек — старият му ред; пипнат — скритите отсъствия преди from остават от стария.
function corrSnapRows(c: Correction, old: Record<string, unknown>[], neu: Record<string, unknown>[], rows: RowRec[]): Record<string, unknown>[] {
  return neu.map((n) => {
    const id = String(n.staff_id), o = old.filter((x) => x.staff_id === id)[0], r = rows.filter((x) => x.staff_id === id)[0];
    if (!o) return n;
    const codes = (x: Record<string, unknown>) => JSON.stringify((Array.isArray(x.codes) ? x.codes : []).map((v) => v || ""));
    if (sameRow(c.base[id], r) && codes(o) === codes(n) && o.norm === n.norm && o.target === n.target) return o;
    const abs: Record<string, unknown> = {}, put = (x: unknown, keep: (d: number) => boolean) => { if (isObj(x)) Object.keys(x).forEach((d) => { if (keep(+d)) abs[d] = x[d]; }); };
    put(o.abs_off, (d) => d < c.from); put(n.abs_off, (d) => d >= c.from);
    return { ...n, abs_off: abs };
  });
}
// Подаденият месец на обекта — иначе 409 (промените се въвеждат само след подаване).
// allowReopened — четене и „Отразено в ТРЗ“ върху пазеното подаване на върнат месец.
async function submittedMonth(repo: Repo, store: string, ym: unknown, allowReopened = false) {
  const m = needMonth(ym);
  const month = await repo.getMonth(store, m.start);
  if (!month || !(isFiled(month) || (allowReopened && reopenedOf(month)))) throw new HttpError(409, "not_submitted", "Промените се въвеждат след подаване на графика.");
  return { m, month };
}
// Поправка на ТРЗ (18.12.2026): ролята — първо (без да издава месеца), после обектът и статусът му.
async function fixMonth(repo: Repo, acc: Access, b: Record<string, unknown>) {
  if (acc.kind !== "trz" && !acc.canAdmin) throw new HttpError(403, "forbidden", "Официалния график поправят ТРЗ и admin.");
  const store = await needStore(repo, acc, b.store, "read");
  const m = needMonth(b.month);
  const month = await repo.getMonth(store, m.start);
  if (!canFixMonth(acc, month)) throw new HttpError(409, "fix_status", "Поправка — само след одобрението на регионалния (и след това на ТРЗ). Черновата и подаденият не се поправят.");
  return { store, m, month: month! };
}
// ── Масови поправки на ТРЗ (решение на Тенчо 24.12.2026) — всичко или нищо ─────────────────────
export const FIX_BULK_MAX = 500;
export const FIX_BULK_EVENT = "grafik_official_fixes_bulk";
type BulkBad = { staff_id: unknown; day: unknown; code: unknown; reason: string; message: string };
const fixKey = (f: { staff_id: string; day: number }) => f.staff_id + "|" + f.day;
// Записът е паднал по средата (или одитът след него): клетките — както са били преди действието. Връща се само нашето
// (записаното в at): поправка, която колега е направил междувременно, остава негова (при триене, at = null — връща се всичко липсващо). false → връщането също е паднало.
async function undoFixes(repo: Repo, monthId: string, keys: string[], before: FixRow[], at: string | null): Promise<boolean> {
  try {
    const now: Record<string, FixRow> = {}, was: Record<string, FixRow> = {};
    (await repo.listFixes([monthId])).forEach((f) => { now[fixKey(f)] = f; });
    before.forEach((f) => { was[fixKey(f)] = f; });
    const ours = (f: FixRow | undefined) => !!f && at !== null && Date.parse(String(f.updated_at || "")) === Date.parse(at);
    const back = keys.filter((k) => was[k] && (at === null ? !now[k] : ours(now[k]))).map((k) => was[k]);
    const gone = keys.filter((k) => !was[k] && ours(now[k])).map((k) => now[k].id);
    if (back.length) await repo.upsertFixes(back as unknown as Record<string, unknown>[]);
    if (gone.length) await repo.deleteFixes(gone);
    return true;
  } catch (e) { console.error("grafik-api fixes_bulk undo:", e); return false; }
}
async function bulkFail(repo: Repo, e: unknown, monthId: string, keys: string[], before: FixRow[], at: string | null): Promise<never> {
  console.error("grafik-api fixes_bulk:", e);
  if (await undoFixes(repo, monthId, keys, before, at)) throw new HttpError(500, "fixes_bulk_failed", "Действието не мина — нито една клетка не е променена. Опитай пак.");
  throw new HttpError(500, "fixes_bulk_partial", "Действието не мина и връщането също — част от клетките може да са променени. Презареди месеца и ги провери.");
}
async function fixesBulkSet(repo: Repo, acc: Access, b: Record<string, unknown>) {
  const { store, m, month } = await fixMonth(repo, acc, b);
  if (!Array.isArray(b.items) || !b.items.length) throw new HttpError(400, "bad_request", "Избери поне една клетка.");
  if (b.items.length > FIX_BULK_MAX) throw new HttpError(400, "too_many", "Най-много " + FIX_BULK_MAX + " клетки наведнъж — избрани са " + b.items.length + ".");
  if (typeof b.reason !== "string" || !b.reason.trim()) throw new HttpError(400, "reason", "Причината е задължителна.");
  const reason = b.reason.trim();
  if (reason.length > 300) throw new HttpError(400, "reason", "Причината е до 300 знака.");
  const setup = resolveSetup(await repo.setupRaw(store), m.start, m.end, seasonPin(month));
  const snap: Record<string, Record<string, unknown>> = {}, cur: Record<string, FixRow> = {}, allowedOf: Record<string, string[]> = {}, seen: Record<string, 1> = {};
  (snapRows(month) || []).forEach((r) => { const id = String(r.staff_id); if (!snap[id]) snap[id] = r; });
  (await repo.listFixes([month.id])).forEach((f) => { cur[fixKey(f)] = f; });
  // 1) ВСИЧКИ клетки — със същите проверки като fix_set; нищо не се пише, докато не минат всичките.
  const bad: BulkBad[] = [], todo: { staff_id: string; day: number; code: string; prev_code: string; was: { code: string; reason: string } | null }[] = [];
  let skipped = 0;
  for (const raw of b.items as unknown[]) {
    const it = (isObj(raw) ? raw : {}) as Record<string, unknown>, day = it.day as number;
    const no = (why: string, message: string) => { bad.push({ staff_id: it.staff_id ?? null, day: it.day ?? null, code: it.code ?? null, reason: why, message }); };
    const sr = typeof it.staff_id === "string" && Object.prototype.hasOwnProperty.call(snap, it.staff_id) ? snap[it.staff_id] : null;
    if (!sr) { no("not_in_schedule", "Служителят не е в подадения график."); continue; }
    const sid = it.staff_id as string, name = String(sr.short_name || sr.full_name || "служител");
    if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > m.days) { no("bad_day", name + ": денят не е в месеца."); continue; }
    if (corrOf(month) && day >= corrOf(month)!.from) { no("correction_active", name + ", " + String(day).padStart(2, "0") + "." + m.start.slice(5, 7) + ": в започната корекция е — поправя се, след като обектът я запише или откаже."); continue; }
    const cellName = name + ", " + String(day).padStart(2, "0") + "." + m.start.slice(5, 7), k = sid + "|" + day;
    if (seen[k]) { no("duplicate", cellName + ": клетката е два пъти в списъка."); continue; }
    seen[k] = 1;
    if (typeof it.code !== "string" || it.code.length > 12) { no("bad_code", cellName + ": кодът е текст (празно — почивка)."); continue; }
    const date = addDay(m.start, day), hpd = +(sr.hours_per_day as number) || 8, ak = hpd + "|" + day;
    const allowed = allowedOf[ak] || (allowedOf[ak] = grFixCodes(setup, hpd, new Date(date + "T00:00:00Z").getUTCDay() === 0, date) as string[]);
    if (allowed.indexOf(it.code) < 0) { no("bad_code", cellName + ": „" + it.code + "“ не е код за договора (" + hpd + " ч.) и деня."); continue; }
    const prev = Array.isArray(sr.codes) ? String((sr.codes as unknown[])[day - 1] || "") : "", c = cur[k];
    if (!c && it.code === prev) { skipped++; continue; }              // вече е така — брои се, не е грешка
    todo.push({ staff_id: sid, day, code: it.code, prev_code: prev, was: c ? { code: c.code, reason: c.reason } : null });
  }
  if (bad.length) {
    throw new HttpError(400, "bad_cells", "Нищо не е записано — " + (bad.length === 1 ? "1 клетка пречи" : bad.length + " клетки пречат") + ": " +
      bad.slice(0, 5).map((x) => x.message.replace(/\.$/, "")).join("; ") + (bad.length > 5 ? " и още " + (bad.length - 5) : "") + ".", { bad });
  }
  if (!todo.length) return { rows: [], saved: 0, skipped };
  // 2) Записът — една заявка; после одитът. Падне ли нещо — всичко обратно.
  const at = new Date().toISOString(), keys = todo.map(fixKey), before = keys.filter((k) => cur[k]).map((k) => cur[k]);
  try {
    const rows = await repo.upsertFixes(todo.map((t) => {
      const c = cur[fixKey(t)];
      return { month_id: month.id, staff_id: t.staff_id, day: t.day, code: t.code, prev_code: t.prev_code, reason,
        created_at: c && c.created_at ? c.created_at : at, created_by: c ? c.created_by ?? null : acc.email, updated_at: at, updated_by: acc.email };
    }));
    if (rows.length !== todo.length) throw new Error("записани " + rows.length + " от " + todo.length);
    await repo.gAudit(gEntry(acc, FIX_BULK_EVENT, store, m.start.slice(0, 7), true, { op: "set", month: m.start, status: month.status, reason, count: todo.length, skipped, cells: todo }, null));
    return { rows, saved: rows.length, skipped };
  } catch (e) { return await bulkFail(repo, e, month.id, keys, before, at); }
}
async function fixesBulkDelete(repo: Repo, acc: Access, b: Record<string, unknown>) {
  const { store, m, month } = await fixMonth(repo, acc, b);
  if (!Array.isArray(b.ids) || !b.ids.length) throw new HttpError(400, "bad_request", "Избери поне една поправена клетка.");
  if (b.ids.length > FIX_BULK_MAX) throw new HttpError(400, "too_many", "Най-много " + FIX_BULK_MAX + " клетки наведнъж — избрани са " + b.ids.length + ".");
  const ids = Array.from(new Set((b.ids as unknown[]).map((x) => uuid(x, "id"))));
  const all = await repo.listFixes([month.id]), list = all.filter((f) => ids.indexOf(f.id) >= 0);
  if (list.length !== ids.length) {
    const bad = ids.filter((id) => !list.some((f) => f.id === id));
    throw new HttpError(400, "not_found", "Нищо не е върнато — " + bad.length + (bad.length === 1 ? " поправка вече я няма" : " поправки вече ги няма") + " в този месец. Презареди.", { bad });
  }
  try {
    const n = await repo.deleteFixes(ids);                          // по-малко от поисканото — колега я е махнал току-що; няма я, както е искано
    await repo.gAudit(gEntry(acc, FIX_BULK_EVENT, store, m.start.slice(0, 7), true, { op: "delete", month: m.start, status: month.status, reason: null, count: list.length,
      cells: list.map((f) => ({ id: f.id, staff_id: f.staff_id, day: f.day, code: null, prev_code: f.prev_code ?? null, was: { code: f.code, reason: f.reason } })) }, null));
    return { deleted: n };
  } catch (e) { return await bulkFail(repo, e, month.id, list.map(fixKey), list, null); }
}
// Всички проверки на един ред „Промени“ → „по график“ (буква и официален код).
async function checkChange(repo: Repo, store: string, m: { start: string; end: string; days: number }, month: MonthRow, staffId: unknown, day: unknown, actual: unknown, reason: unknown, tripStore?: unknown) {
  const sid = uuid(staffId, "служител");
  if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > m.days) throw new HttpError(400, "bad_request", "Денят не е в месеца.");
  if (typeof actual !== "string") throw new HttpError(400, "bad_request", "„Реално“ е една от: " + CHANGE_ACTUALS.join(", ") + " — или часове (0,5–24 през 0,5).");
  // Т.3 (03.12.2026): и новите работни букви от „Смени и букви“ (по настройката на месеца).
  const setup = resolveSetup(await repo.setupRaw(store), m.start, m.end, seasonPin(month));
  const extra = extraWork(setup);
  if (CHANGE_ACTUALS.indexOf(actual) < 0 && extra[actual] !== "work" && !isRealHours(actual)) {
    throw new HttpError(400, "bad_request", "„Реално“ е една от: " + CHANGE_ACTUALS.concat(Object.keys(extra).filter((k) => extra[k] === "work").sort()).join(", ") + " — или часове (0,5–24 през 0,5).");
  }
  if (typeof reason !== "string" || !reason.trim()) throw new HttpError(400, "bad_request", "Основанието / документът е задължително.");
  if (reason.trim().length > 300) throw new HttpError(400, "bad_request", "Основанието е до 300 знака.");
  // Решение ж: само хората от ПОДАДЕНИЯ график (нов човек — връщане, добавяне, ново подаване).
  const snap = (isObj(month.snapshot) && Array.isArray(month.snapshot.rows) ? month.snapshot.rows : []) as Record<string, unknown>[];
  const sr = snap.filter((r) => r.staff_id === sid)[0];
  if (!sr) throw new HttpError(400, "not_in_schedule", "Служителят не е в подадения график — графикът се връща с „↩ Върни с коментар“ (регионалният, докато е подаден; ТРЗ или admin), добавяш го и го подаваш пак.");
  const st = (await repo.getStaff([sid]))[0];
  const date = addDay(m.start, day);
  if (st && ((typeof st.hired_on === "string" && date < st.hired_on) || (typeof st.left_on === "string" && date > st.left_on))) {
    throw new HttpError(400, "not_employed", "На " + date + " служителят не е на работа (назначен / напуснал).");
  }
  // „К“ — обектът получател е задължителен, от списъка с обекти и не е своят (пакет 1, т.6).
  let trip: string | null = null;
  if (actual === "К") {
    trip = typeof tripStore === "string" ? tripStore.trim() : "";
    if (!trip) throw new HttpError(400, "trip_store", "При „К“ избери обекта, където е командирован човекът.");
    if ((await repo.storeNames()).indexOf(trip) < 0) throw new HttpError(400, "trip_store", "Няма такъв обект: „" + trip + "“.");
    if (trip === store) throw new HttpError(400, "trip_store", "Командировка в собствения обект — избери друг обект.");
  }
  // Решение в: ЛД в неделя — както в графика.
  if (actual === "ЛД" && new Date(date + "T00:00:00Z").getUTCDay() === 0) throw new HttpError(400, "sunday_ld", "ЛД в неделя — ползвай ЗД.");
  // Работната буква трябва да има код за договора на човека (П3: присъствената я превежда по договора;
  // напр. ЛД при 4 ч. няма код). Буквите — от grafik_letter_map за ВТР на месеца. От 16.12.2026 (работният —
  // свободен): без такъв ред — обикновената смяна по договора (ordinaryCode); отказ само при договор без букви.
  // „К“ (командировка) — от 30.12.2026 (отговор на ТРЗ, решение на Тенчо) в официалния и присъствената е обикновената смяна по
  // договора (GrafikEngine.tripCode), затова и за нея се иска тя.
  const sm = letterSeasonMsg(setup, actual);
  if (sm) throw new HttpError(400, "letter_season", sm + ".");
  if (["ЛД", "ЗД", "П", "В", "М", "К"].indexOf(actual) >= 0 || extra[actual] === "work") {
    // Часовете — от снимката (присъствената превежда по нея), не от днешния договор.
    const hpd = typeof sr.hours_per_day === "number" && sr.hours_per_day > 0 ? sr.hours_per_day : (st && st.hours_per_day ? +st.hours_per_day : 8);
    const kind = new Date(date + "T00:00:00Z").getUTCDay() === 0 ? "Н" : setup.season;
    const okL = setup.letter_map.some((l) => l.letter === actual && l.day_kind === kind && (hpd === 8 ? (l.hours_per_day === null || l.hours_per_day === undefined) : +(l.hours_per_day as number) === hpd));
    if ((!okL || actual === "К") && !ordinaryCode(setup, hpd, kind === "Н", date)) throw new HttpError(400, "letter_contract", "Буквата „" + actual + "“ няма код за договор " + hpd + " ч." + (kind === "Н" ? " в неделя" : "") + ".");
  }
  const row = (await repo.listRows(month.id)).filter((r) => r.staff_id === sid)[0];
  const plannedLetter = row && Array.isArray(row.letters) && typeof row.letters[day - 1] === "string" ? row.letters[day - 1] : "";
  const plannedCode = Array.isArray(sr.codes) && typeof sr.codes[day - 1] === "string" ? sr.codes[day - 1] as string : "";
  if (sameAsPlanned(actual, plannedLetter)) throw new HttpError(409, "no_change", "Няма отклонение — по график е същото (" + (plannedLetter || "почивка") + ").");
  if (isRealHours(actual) && st && pairPart(st as Record<string, unknown>) === 2) throw new HttpError(400, "pair_hours", "Човек с 2 договора — реалните часове се пишат на първия договор (вторият го следва).");
  if (isRealHours(actual)) {
    const hpd = typeof sr.hours_per_day === "number" && sr.hours_per_day > 0 ? sr.hours_per_day : (st && st.hours_per_day ? +st.hours_per_day : 8);
    const ph = plannedHours(setup, plannedLetter, hpd, new Date(date + "T00:00:00Z").getUTCDay() === 0);
    if (sameHoursAsPlanned(actual, plannedLetter, ph)) throw new HttpError(409, "no_change", "Няма отклонение — по график е " + plannedLetter + " (" + String(ph).replace(".", ",") + " ч.).");
  }
  return { sid, plannedLetter, plannedCode, reason: reason.trim(), trip };
}
// Т.5б (решение на Тенчо 02.12.2026): човек с 2 договора е един човек — отсъствието (и „почивка“ вместо
// смяна) в „✎ Промени“ / „✅ Днес“ е и на двата реда, при корекция и изтриване — също. Работна буква
// (ЛД / ЗД / П / В / М / К) — само на реда, където е записана. От 17.12.2026 (решение на Тенчо, както pairMark в „Днес“):
// работна буква / „К“ на ПЪРВИЯ договор → на втория pairLetter (В; К → К със същия обект); на втория — само на него.
export const PAIR_MIRROR = ["Б", "О", "Н", "Д", "А", "С", "Майч", "почивка"];
// Какво отива на другия ред за „реално“ actual (null — нищо): отсъствие / почивка — същото; от първия — pairLetter.
export function pairMirrorOf(actual: string, fromFirst: boolean, extra?: Record<string, string>): string | null {
  if (PAIR_MIRROR.indexOf(actual) >= 0) return actual;
  if (isRealHours(actual)) return null;            // 22.12.2026: реалните часове — само на първия; вторият остава по плана (иначе „В“ влиза в официалния)
  return fromFirst && actual ? pairLetter(actual, extra) : null;
}
// Другият договор на човека в обекта (null — няма двойка).
async function pairMateOf(repo: Repo, store: string, sid: string): Promise<Staff | null> {
  const all = await repo.listStaff(store);
  const st = all.filter((x) => x.id === sid)[0];
  if (!st || !isPaired(st)) return null;
  return all.filter((x) => x.id !== sid && x.pair_id === st.pair_id && isPaired(x))[0] || null;
}
// Проверката на огледалния ред: другият договор вече е със същото по график / не е в подадения
// график / не е на работа на датата → няма какво да се огледа (null); другите грешки — нагоре.
async function mirrorCheck(repo: Repo, store: string, m: { start: string; end: string; days: number }, month: MonthRow, sid: string, day: number, actual: string, reason: string, trip: string | null = null) {
  try { return await checkChange(repo, store, m, month, sid, day, actual, reason, trip); }
  catch (e) {
    if (e instanceof HttpError && (e.reason === "no_change" || e.reason === "not_in_schedule" || e.reason === "not_employed")) return null;
    throw e;
  }
}
async function restNoFor(repo: Repo, store: string, m: { start: string; end: string }, month: MonthRow, codes?: unknown): Promise<RestNo> {
  const snap = (isObj(month.snapshot) && Array.isArray(month.snapshot.rows) ? month.snapshot.rows : []) as Record<string, unknown>[];
  const [fixes, list] = await Promise.all([repo.listFixes([month.id]), codes ? Promise.resolve(codes) : repo.setupRaw(store).then((raw) => resolveSetup(raw, m.start, m.end, seasonPin(month)).codes)]);
  return restNoOf(snap, fixes, list, m.start);
}
const trzLocked = (c: ChangeRow | null, acc: Access) => !!c && !!c.trz_done && !acc.canAdmin;

// Решение а: след ново подаване остават само промените, които още важат — човекът е в графика
// и денят е в периода му на работа. Останалите се махат (с одит).
export function staleChanges(changes: ChangeRow[], staff: Staff[], start: string): ChangeRow[] {
  const byId: Record<string, Staff> = {}; staff.forEach((s) => { byId[s.id] = s; });
  return changes.filter((c) => {
    const s = byId[c.staff_id]; if (!s) return true;
    const date = addDay(start, c.day);
    return (typeof s.hired_on === "string" && date < s.hired_on) || (typeof s.left_on === "string" && date > s.left_on);
  });
}

// ── Остарели поправки на ТРЗ (решение на Тенчо 23.12.2026, вариант А — замества решение Г за ново подаване) ──
// При ново подаване поправка се маха, ако денят е друг спрямо кода, върху който е правена (changed), или
// подаденото вече е същото като нея (same — с предимство). Останалите важат. По staff_id на реда: двата договора
// са отделни редове, гостът е в снимката на работния си обект. „Върни“ и корекцията без връщане не махат нищо
// (не сменят снимката).
export const FIX_AUTO_EVENT = "grafik_official_fixes_auto_removed";
export const FIX_CLEAN_MSG = "Графикът е подаден, но старите поправки на ТРЗ не са махнати. Натисни „Подай“ още веднъж.";
export type FixRemoved = { id: string; staff_id: string; day: number; code: string; prev_code: string; new_code: string; reason: string; created_by: string | null; updated_by: string | null; why: "changed" | "same" };
export function staleFixes(fixes: FixRow[], snap: Record<string, unknown>[]): FixRemoved[] {
  const by: Record<string, unknown[]> = {};
  snap.forEach((r) => { by[String(r.staff_id)] = Array.isArray(r.codes) ? r.codes as unknown[] : []; });
  const out: FixRemoved[] = [];
  fixes.forEach((f) => {
    const now = String((by[f.staff_id] || [])[f.day - 1] || ""), code = f.code || "", prev = f.prev_code || "";
    const why = now === code ? "same" : prev !== now ? "changed" : null;
    if (why) out.push({ id: f.id, staff_id: f.staff_id, day: f.day, code, prev_code: prev, new_code: now, reason: f.reason, created_by: f.created_by ?? null, updated_by: f.updated_by ?? null, why });
  });
  return out;
}
// Недовършено чистене (триенето се е провалило): снимката е подадена с правилото (fixes_rule) и носи остаряла
// поправка, пипана ПРЕДИ подаването. Подадените преди правилото и одобреният от ТРЗ месец не се пипат.
export function pendingFixes(month: MonthRow | null, fixes: FixRow[]): FixRemoved[] {
  if (!month || !month.submitted_at || (month.status !== "submitted" && month.status !== "approved_regional")) return [];
  if (!isObj(month.snapshot) || month.snapshot.fixes_rule !== true) return [];
  const at = Date.parse(month.submitted_at);
  return staleFixes(fixes.filter((f) => !(Date.parse(String(f.updated_at || f.created_at || "")) >= at)), snapRows(month) || []);
}
// Одитът — ПРЕДИ триенето (падне ли, нищо не се трие) и само в grafik_audit: лентата при ТРЗ се чете от него. Един на
// подаване (dedup_key) — повторното „Подай“ не го дублира.
async function removeFixes(repo: Repo, acc: Access, store: string, m: { start: string }, monthId: string, submittedAt: string, list: FixRemoved[]): Promise<number> {
  if (!list.length) return 0;
  const at = new Date(submittedAt).toISOString();
  await repo.gAudit(gEntry(acc, FIX_AUTO_EVENT, store, m.start.slice(0, 7), true, { month: m.start, submitted_at: at, removed: list }, "fixes_auto|" + monthId + "|" + at));
  return await repo.deleteFixes(list.map((f) => f.id));
}
// За лентата (само ТРЗ и admin): махнатите при текущото подаване. Още неизтрита (провалено триене) — не се брои за махната.
async function fixesRemovedOf(repo: Repo, acc: Access, store: string, m: { start: string }, shown: MonthRow | null, fixes: FixRow[]) {
  if ((acc.kind !== "trz" && !acc.canAdmin) || !isFiled(shown) || !shown!.submitted_at) return null;
  const last = corrMarks(shown).slice(-1)[0];
  if (last) {                                                        // махнатите при последната записана корекция
    const rows = (last.fixes_removed || []).filter((r) => !fixes.some((f) => f.id === r.id));
    return rows.length ? { submitted_at: last.approved_at, rows, correction: true } : null;
  }
  const e = await repo.fixAutoLast(store, m.start.slice(0, 7));
  const d = e && isObj(e.details) ? e.details : null;
  if (!d || !Array.isArray(d.removed) || Date.parse(String(d.submitted_at)) !== Date.parse(shown!.submitted_at)) return null;
  const rows = (d.removed as FixRemoved[]).filter((r) => !fixes.some((f) => f.id === r.id));
  return rows.length ? { submitted_at: shown!.submitted_at, rows } : null;
}

// ── Период на отсъствие в „✎ Промени“ (решение на Тенчо 17.12.2026, по сигнал от Станислава) ──────
// Болничен / отпуск и др. се въвеждат ВЕДНЪЖ като период (служител, вид, от–до, основание); сървърът пише
// ред за всеки работен ден по график (почивните и деня със същото по график — прескача), с общ period_id,
// и огледално на 2-рия договор (т.5б). Само в месеца: период през два месеца — отказ (решение 2).
// Ден със СЪЩОТО отсъствие (напр. „Б“ от „Днес“) влиза в периода; друго / друг период — отказ на целия
// период с дните. Отразените в ТРЗ не се пипат: в периода остават както са, извън него — отказ.
export const PERIOD_ACTUALS = ["Б", "О", "Н", "Д", "А", "С", "Майч"];
export function periodMonthMsg(m: { start: string; end: string }, from: string, to: string): string | null {
  const mi = +m.start.slice(5, 7) - 1;
  const tail = (nm: string) => ". За " + nm + ": ако графикът е чернова — пиши О/Б направо в него; ако е подаден — въведи периода в " + nm + ".";
  if (to > m.end) return "Периодът е до " + ddmm(m.end) + tail(BG_MONTHS[(mi + 1) % 12]);
  if (from < m.start) return "Периодът е от " + ddmm(m.start) + tail(BG_MONTHS[(mi + 11) % 12]);
  return null;
}
// 23.12.2026 (Тенчо): О, НО / Н, С, Д, А в събота, неделя или официален празник — отказ при ново въвеждане (= GR_REST_ABS_TXT в
// grafik.js); завареното минава, периодът прескача деня; смяна в
// официалния за деня (снимката с поправката на ТРЗ; и на другия договор) — разрешено (restNoOf). Б и Майч (по документ) — може.
export const REST_ABS_TXT = "Отпуска / отсъствие по молба не се пише в почивен или празничен ден — денят остава почивка.";
export function restNoOf(snap: Record<string, unknown>[], fixes: FixRow[], codes: unknown, start: string) {
  const code = (sid: string, day: number) => {
    const f = fixes.filter((x) => x.staff_id === sid && x.day === day)[0];
    if (f) return f.code || "";
    const r = snap.filter((x) => x.staff_id === sid)[0];
    return r && Array.isArray(r.codes) ? String(r.codes[day - 1] || "") : "";
  };
  return (sids: string[], day: number, actual: string): boolean => grRestNo(addDay(start, day), actual, sids.map((s) => code(s, day)), codes);
}
export type RestNo = ReturnType<typeof restNoOf>;
export type PeriodPlan = {
  upsert: PeriodSave["upsert"]; deleteIds: string[];
  conflicts: string[];                                   // „Име дд.мм: X“ — отказ на целия период
  trzLocked: string[];                                   // дни на периода извън новия обхват, отразени в ТРЗ — отказ
  skipped: { staff_id: string; date: string; why: string; rest?: boolean }[];
  added: string[]; removed: string[];                    // дати (за прозореца на обекта)
  mainDays: number;                                      // дни на служителя (без огледалото) в периода след записа
};
// Чисто изчисление — без база. targets: служителят и (при 2 договора) другият му договор.
export function periodPlan(o: {
  m: { start: string; end: string }; sid: string; targets: string[]; actual: string; from: string; to: string; reason: string; pid: string | null;
  changes: ChangeRow[]; snap: Record<string, unknown>[]; rows: RowRec[]; staff: Staff[]; extra?: Record<string, string>; restNo: RestNo;
}): PeriodPlan {
  const out: PeriodPlan = { upsert: [], deleteIds: [], conflicts: [], trzLocked: [], skipped: [], added: [], removed: [], mainDays: 0 };
  const keep: Record<string, boolean> = {};
  for (const t of o.targets) {
    const sr = o.snap.filter((r) => r.staff_id === t)[0];
    if (!sr) continue;
    const st = o.staff.filter((s) => s.id === t)[0] || ({} as Staff);
    const row = o.rows.filter((r) => r.staff_id === t)[0];
    const L = row && Array.isArray(row.letters) ? row.letters : [];
    const name = String(sr.full_name || st.full_name || sr.short_name || "");
    for (let date = o.from; date <= o.to; date = shiftDate(date, 1)) {
      const day = +date.slice(8, 10);
      const ex = o.changes.filter((c) => c.staff_id === t && c.day === day)[0] || null;
      const own = !!ex && !!o.pid && ex.period_id === o.pid;
      const pl = typeof L[day - 1] === "string" ? L[day - 1] : "";
      const code = Array.isArray(sr.codes) && typeof sr.codes[day - 1] === "string" ? sr.codes[day - 1] as string : "";
      const why = (typeof st.hired_on === "string" && date < st.hired_on) || (typeof st.left_on === "string" && date > st.left_on) ? "не е на работа"
        : inMaternity(st as Record<string, unknown>, date) ? "майчинство"
        : sameAsPlanned(o.actual, pl) ? "по график е " + pl
        : !onShift(pl, o.extra) ? (pl ? "по график е " + pl : "почивка по график") : "";
      // Почивен / празничен ден при отпуск по молба — прескача се; ред, който вече е в периода, остава.
      if (!own && o.restNo(o.targets, day, o.actual)) { out.skipped.push({ staff_id: t, date, why: "почивен / празничен ден", rest: true }); continue; }
      if (why) { out.skipped.push({ staff_id: t, date, why }); if (own && ex!.trz_done) keep[t + "|" + day] = true; continue; }
      if (ex && !own) {
        if (ex.actual === o.actual && !ex.period_id) {
          if (ex.trz_done) { out.skipped.push({ staff_id: t, date, why: "отразен в ТРЗ" }); continue; }
        } else { out.conflicts.push(name + " " + ddmm(date) + ": " + (ex.actual === o.actual ? "в друг период" : ex.actual)); continue; }
      }
      keep[t + "|" + day] = true;
      if (t === o.sid) out.mainDays++;
      if (own && ex!.trz_done) continue;                       // в периода, отразен в ТРЗ — не се пипа
      out.upsert.push({ staff_id: t, day, planned_letter: pl, planned_code: code, actual: o.actual, reason: o.reason });
      if (!own) out.added.push(date);
    }
  }
  if (o.pid) {
    for (const c of o.changes) {
      if (c.period_id !== o.pid || keep[c.staff_id + "|" + c.day]) continue;
      if (c.trz_done) out.trzLocked.push(ddmm(addDay(o.m.start, c.day)));
      else { out.deleteIds.push(c.id); out.removed.push(addDay(o.m.start, c.day)); }
    }
  }
  return out;
}

// ── Дневна присъствена „✅ Днес“ (пакет 2А, план и решения на Тенчо 27.11.2026) ──────────────
// Обектът отбелязва днес и STORE_BACK_DAYS дни назад (минал ден → „късно“); регионален / admin —
// всеки ден на месеца до днес, извън прозореца на обекта — с основание (корекция). Бъдещ ден — никой.
// Същият прозорец важи за обекта и в „✎ Промени“ (решение 2) — иначе заключването е само на вид.
// Отклонението от графика е ред в grafik_changes (source 'daily'); „неуточнено“ — само отметка.
// 24.12.2026 (решение на Тенчо): 7 дни, дотогава 2 — същото число е GR_STORE_BACK_DAYS в grafik.js.
export const STORE_BACK_DAYS = 7;
export function sofiaToday(nowS: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowS * 1000));
}
export function shiftDate(d: string, n: number): string {
  const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10);
}
// „Офисът“ — регионалният (своите обекти) и admin; другите с право на запис са обектът (manager).
export const isOffice = (a: Access) => a.kind === "admin" || a.kind === "regional";
export function inStoreWindow(date: string, today: string): boolean {
  return date <= today && date >= shiftDate(today, -STORE_BACK_DAYS);
}
function ddmm(date: string): string { return date.slice(8, 10) + "." + date.slice(5, 7); }
export function windowMessage(today: string): string {
  return "Обектът отбелязва и променя само днес и " + STORE_BACK_DAYS + " дни назад (" + ddmm(shiftDate(today, -STORE_BACK_DAYS)) + "–" + ddmm(today) + "). По-старите дни — регионалният или admin.";
}
// „✎ Промени“ (решение на Тенчо 28.11.2026): обектът въвежда и бъдещ ден (напр. планиран отпуск) —
// заключени са само дните преди прозореца (по-стари от днес − STORE_BACK_DAYS). „✅ Днес“ остава до днес.
export function changesOpen(date: string, today: string): boolean { return date >= shiftDate(today, -STORE_BACK_DAYS); }
// Решение на Тенчо 18.12.2026 (вариант А): ОТСЪСТВИЕ (Б, О, Н, Д, А, С, Майч — PERIOD_ACTUALS) обектът въвежда, удължава,
// съкращава и маха за всеки ден от месеца до днес и назад — и от минал месец (болничен за 28–31.12, донесен на 5.01) —
// с основание (№ на документа, задължително навсякъде). Прозорецът от STORE_BACK_DAYS остава за всичко друго (смени, „К“,
// „почивка“) и за „✅ Днес“. Бъдещите дни — както досега; отразените в ТРЗ — само admin, както досега.
export const isAbsence = (a: unknown): boolean => typeof a === "string" && PERIOD_ACTUALS.indexOf(a) >= 0;
export function changesMessage(today: string): string {
  return "Обектът променя „Промени“ от " + ddmm(shiftDate(today, -STORE_BACK_DAYS)) + " нататък (днес и " + STORE_BACK_DAYS + " дни назад, и бъдещите дни). Отсъствие (Б, О, Н, Д, А, С, Майч) — и за по-стари дни, с № на документа. Останалото за по-старите дни — регионалният или admin.";
}
// Смяна по график: работна буква (вкл. К — командировка) или число (0,5–24 през 0,5; от 16.12.2026).
export const DAILY_ON_SHIFT = ["ЛД", "ЗД", "П", "В", "М", "К"];
export const DAILY_WORK = ["ЛД", "ЗД", "П", "В", "М"];
export const DAILY_ABSENT = ["Б", "О", "Н", "Д", "А", "С", "Майч", "почивка"];
export const DAILY_STATES = ["present", "absent", "unknown", "other_shift", "trip", "extra", "off"];
export const DAILY_LABEL: Record<string, string> = {
  Б: "болничен", О: "платен отпуск", Н: "неплатен отпуск", Д: "държавни задължения", А: "с разрешение на администрацията",
  С: "самоотлъчка", Майч: "майчинство", почивка: "почивка", К: "командировка",
};
// Т.3 (Станислава, 03.12.2026): новите букви от „Смени и букви“ (извън KNOWN_LETTERS) с работен код
// ('work') или командировка ('trip') — като GrafikEngine.prepare → extraWork. Без тях нова буква не
// беше смяна в „Днес“ и „Промени“ (claude/open/02-12-grafik-smeni-gaps.md).
export const KNOWN_LETTERS = ["ЛД", "ЗД", "П", "В", "М", "К", "О", "О4", "Б", "НО"];
export function extraWork(setup: { codes: { code: string; kind?: string | null }[]; letter_map: { letter: string; code: string }[] }): Record<string, string> {
  const kind: Record<string, string> = {}; (setup.codes || []).forEach((c) => { kind[c.code] = c.kind || "work"; });
  const out: Record<string, string> = {};
  (setup.letter_map || []).forEach((r) => {
    const k = kind[r.code];
    if (KNOWN_LETTERS.indexOf(r.letter) < 0 && (k === "work" || k === "trip")) out[r.letter] = out[r.letter] === "work" ? "work" : k;
  });
  return out;
}
export function onShift(planned: string, extra?: Record<string, string>): boolean {
  return DAILY_ON_SHIFT.indexOf(planned) >= 0 || HOURS_RE.test(planned) || !!(planned && extra && extra[planned]);
}
// Какво „реално“ дава отметката (null — без отклонение от графика или неуточнено).
export function markActual(m: { state: string; actual?: string | null }, planned: string): string | null {
  const a = m.state === "trip" ? "К" : (m.state === "absent" || m.state === "other_shift" || m.state === "extra") ? (m.actual || null) : null;
  return a && !sameAsPlanned(a, planned) ? a : null;
}
// Проверка на една отметка спрямо смяната по график. Връща текст на грешката или null.
// ph — вътрешните часове на смяната по график (plannedHours; за реалните часове, 22.12.2026); без него — само еднаквото число.
export function markError(m: Record<string, unknown>, planned: string, extra?: Record<string, string>, ph: number | null = null): string | null {
  const st = m.state, a = typeof m.actual === "string" ? m.actual : "";
  if (typeof st !== "string" || DAILY_STATES.indexOf(st) < 0) return "непознато отбелязване";
  if (m.note !== undefined && m.note !== null && (typeof m.note !== "string" || m.note.length > 200)) return "бележката е до 200 знака";
  const on = onShift(planned, extra);
  if ((st === "present" || st === "unknown" || st === "other_shift") && !on) return "не е на смяна по график";
  if ((st === "off" || st === "extra") && on) return "на смяна е по график";
  if (st === "absent" && DAILY_ABSENT.indexOf(a) < 0) return "причината е една от: " + DAILY_ABSENT.join(", ");
  if ((st === "other_shift" || st === "extra") && DAILY_WORK.indexOf(a) < 0 && !(extra && extra[a] === "work") && !isRealHours(a)) {
    return "смяната е една от: " + DAILY_WORK.concat(Object.keys(extra || {}).filter((k) => extra![k] === "work").sort()).join(", ") + " — или часове (0,5–24 през 0,5)";
  }
  if (st === "other_shift" && a === planned) return "това е смяната по график — „Дошъл“";
  if (st === "other_shift" && sameHoursAsPlanned(a, planned, ph)) return a + " ч. е колкото смяната по график (" + planned + ") — „Дошъл“";
  if (st === "trip" && !(typeof m.trip_store === "string" && m.trip_store.trim())) return "избери обекта на командировката";
  return null;
}
// 23.12.2026: отпуск / отсъствие по молба в почивен или празничен ден — отказ; същото по график или вече записаното минава.
export function restMarkError(mk: Record<string, unknown>, p: { planned_letter: string; mark?: MarkRow | null; change?: ChangeRow | null }, restNo: (a: string) => boolean): string | null {
  const a = typeof mk.actual === "string" ? mk.actual : "";
  if (mk.state !== "absent" || !restNo(a) || sameAsPlanned(a, p.planned_letter)) return null;
  if ((p.mark && p.mark.state === "absent" && p.mark.actual === a) || (p.change && p.change.actual === a)) return null;
  return REST_ABS_TXT;
}
// Основанието на реда в „Промени“: „Дневна присъствена — болничен: бележка“.
export function dailyReason(actual: string, note: unknown): string {
  const lbl = DAILY_LABEL[actual] || (isRealHours(actual) ? "реално " + actual + " ч." : "смяна " + actual);
  const n = typeof note === "string" ? note.trim().replace(/\s+/g, " ") : "";
  return ("Дневна присъствена — " + lbl + (n ? ": " + n : "")).slice(0, 300);
}
function needDate(v: unknown, m: { start: string; end: string }): string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v < m.start || v > m.end || shiftDate(v, 0) !== v) throw new HttpError(400, "bad_request", "Денят не е в месеца.");
  return v;
}
// Хората за деня — от СНИМКАТА на подадения месец (персоналът може да е сменен след подаването),
// само назначените и ненапусналите към датата; секторът и името — от персонала.
type DailyPerson = {
  staff_id: string; name: string; short_name: string; position: string | null; sector: string; sector_order: number; hpd: number;
  contract_title: string | null;   // т.5: само при човек с 2 договора — двата реда са с едно име
  pair_staff_id?: string; pair_planned_letter?: string; pair_planned_code?: string;   // т.5б: вторият договор в реда на първия
  planned_letter: string; planned_code: string; planned_legend: string | null; on_shift: boolean;
  change: ChangeRow | null; mark: MarkRow | null;
};
// Пакет 2Б: месецът се чете веднъж (листът за седмица е до 7 дни от един-два месеца).
type DailyBase = { staff: Staff[]; rows: RowRec[]; setup: ReturnType<typeof resolveSetup>; changes: ChangeRow[]; snap: Record<string, unknown>[] };
async function dailyBase(repo: Repo, store: string, m: { start: string; end: string }, month: MonthRow, acc?: Access): Promise<DailyBase> {
  const [staff, live, raw, changes] = await Promise.all([repo.listStaff(store), repo.listRows(month.id), repo.setupRaw(store), repo.listChanges(month.id)]);
  const snap = (isObj(month.snapshot) && Array.isArray(month.snapshot.rows) ? month.snapshot.rows : []) as Record<string, unknown>[];
  // Незаписана корекция: ТРЗ гледа буквите на одобрения график (както в load_month).
  const hid = acc && acc.kind === "trz" ? corrOf(month) : null;
  const rows = hid ? live.map((r) => ({ ...r, letters: (hid.base[r.staff_id] || { letters: [] as string[] }).letters || [] })) : live;
  return { staff, rows, setup: resolveSetup(raw, m.start, m.end, seasonPin(month)), changes, snap };
}
async function dailyContext(repo: Repo, store: string, m: { start: string; end: string; days: number }, month: MonthRow, date: string, pre?: DailyBase) {
  const [base, daily] = await Promise.all([pre ? Promise.resolve(pre) : dailyBase(repo, store, m, month), repo.getDaily(store, date)]);
  const marks = daily ? await repo.listMarks(daily.id) : [];
  return dayPeople(base, date, daily, marks);
}
function dayPeople(base: DailyBase, date: string, daily: DailyRow | null, marks: MarkRow[]) {
  const day = +date.slice(8, 10);
  const { staff, rows, setup, changes, snap } = base;
  const byStaff: Record<string, Staff> = {}; staff.forEach((s) => { byStaff[s.id] = s; });
  const letters: Record<string, string[]> = {}; rows.forEach((r) => { letters[r.staff_id] = r.letters || []; });
  const secs: Record<string, { name: string; sort_order: number }> = {}; setup.sectors.forEach((x) => { secs[x.id] = x; });
  const employed = (s: Record<string, unknown>) => !(typeof s.hired_on === "string" && date < s.hired_on) && !(typeof s.left_on === "string" && date > s.left_on);
  const people: DailyPerson[] = [];
  const inSnap: Record<string, boolean> = {};
  const extra = extraWork(setup);   // т.3: новите работни букви
  for (const sr of snap) {
    const sid = String(sr.staff_id), st = byStaff[sid] || {} as Staff;
    inSnap[sid] = true;
    if (!employed(st) || inMaternity(st, date)) continue;   // т.3: в майчинство не се отбелязва
    if (outOfStoreHours(st)) continue;                        // т.6: не е в човекочасовете на обекта
    const L = letters[sid] || [], pl = typeof L[day - 1] === "string" ? L[day - 1] : "";
    const code = Array.isArray(sr.codes) && typeof sr.codes[day - 1] === "string" ? sr.codes[day - 1] as string : "";
    const cd = setup.codes.filter((c) => c.code === code)[0];
    const sec = typeof st.sector_id === "string" ? secs[st.sector_id] : undefined;
    people.push({
      staff_id: sid, name: String(sr.full_name || st.full_name || sr.short_name || ""), short_name: String(st.short_name || sr.short_name || ""),
      position: typeof st.position === "string" ? st.position : null,
      contract_title: isPaired(st) ? String(sr.contract_title || st.contract_title || "") || null : null,
      sector: sec ? sec.name : "Без сектор", sector_order: sec ? sec.sort_order : 100000,
      hpd: typeof sr.hours_per_day === "number" && sr.hours_per_day > 0 ? sr.hours_per_day : 8,
      planned_letter: pl, planned_code: code, planned_legend: cd && cd.legend ? cd.legend : null, on_shift: onShift(pl, extra),
      change: changes.filter((c) => c.staff_id === sid && c.day === day)[0] || null,
      mark: marks.filter((x) => x.staff_id === sid)[0] || null,
    });
  }
  people.sort((a, b) => a.sector_order - b.sector_order || a.sector.localeCompare(b.sector, "bg") || a.name.localeCompare(b.name, "bg"));
  // Решение 4: нов човек, който не е в подадения график, не се отбелязва — „върни графика“ (името на екрана).
  const missing = staff.filter((s) => !inSnap[s.id] && employed(s) && !inMaternity(s, date) && !outOfStoreHours(s)).map((s) => String(s.full_name || s.short_name || ""));
  // Пакет 2Б, т.1 — сигнал за нормата и ВТР чл. 19 в „✅ Днес“: браузърът смята с GrafikEngine.presence
  // (същото като „Проверка — реално“) — кодовете за месеца от снимката, нормата, промените за месеца.
  // Само за хората на екрана; без имена (те са в people).
  const shown: Record<string, boolean> = {}; people.forEach((p) => { shown[p.staff_id] = true; });
  const cut = DE.empCut(setup, date.slice(0, 7), { rows: snap, changes, dates: byStaff });   // 29.12.2026: напускащ в месеца — сигналът до датата
  const norm_ctx = {
    setup: { season: setup.season, codes: setup.codes, letter_map: setup.letter_map, extra_days: setup.extra_days, day_codes: setup.day_codes, hours_codes: setup.hours_codes },
    rows: cut.rows.filter((sr) => shown[String(sr.staff_id)]).map((sr) => ({
      staff_id: String(sr.staff_id), hours_per_day: typeof sr.hours_per_day === "number" && sr.hours_per_day > 0 ? sr.hours_per_day : 8,
      codes: Array.isArray(sr.codes) ? sr.codes : [], norm: typeof sr.norm === "number" ? sr.norm : null,
    })),
    changes: cut.changes.filter((c) => shown[c.staff_id]).map((c) => ({ staff_id: c.staff_id, day: c.day, actual: c.actual, planned_letter: c.planned_letter })),   // 22.12.2026: planned_letter — за реалните часове (GrafikEngine.realHoursDelta)
  };
  return { day, daily, people, missing, norm_ctx, shown: pairPeople(people, staff), extra, setup };
}
// Т.5б: на екрана „✅ Днес“ и в листа за подпис човекът с 2 договора е ЕДИН ред (на първия договор):
// длъжностите „Склад + Касиер“, смените една след друга, договорът — сборът. Отметката му важи и за
// втория (pairMark в daily_save). Ред без двойка в деня (другият не е в снимката / не е на работа) — сам.
export function pairPeople(people: DailyPerson[], staff: Staff[]): DailyPerson[] {
  const st: Record<string, Staff> = {}; staff.forEach((x) => { st[x.id] = x; });
  const by: Record<string, DailyPerson> = {}; people.forEach((p) => { by[p.staff_id] = p; });
  const mateOf = (p: DailyPerson) => {
    const s = st[p.staff_id];
    if (!s || !isPaired(s)) return null;
    const o = staff.filter((x) => x.id !== s.id && x.pair_id === s.pair_id && isPaired(x))[0];
    return o && by[o.id] ? by[o.id] : null;
  };
  const out: DailyPerson[] = [];
  for (const p of people) {
    const q = mateOf(p);
    if (!q) { out.push(p); continue; }
    if (pairPart(st[p.staff_id]) === 2) continue;                    // в реда на първия
    const join = (a: string | null, b: string | null, sep: string) => [a, b].filter((x) => !!x).join(sep) || null;
    out.push({ ...p, contract_title: join(p.contract_title, q.contract_title, " + "), hpd: p.hpd + q.hpd,
      planned_legend: join(p.planned_legend, q.planned_legend, " · "), pair_staff_id: q.staff_id, pair_planned_letter: q.planned_letter, pair_planned_code: q.planned_code });
  }
  return out;
}
// Отметката на първия договор → отметката на втория. Дошъл / неуточнено / не е на смяна — същото;
// отсъствие — същата причина. От 17.12.2026 (решение на Тенчо — както графика, pairLetter): командировка — и на
// втория (същият обект); друга смяна / дошъл извън графика с буква X — на втория pairLetter(X) („В“); друга смяна,
// която за втория е смяната му по график (planned2) → „Дошъл“. Откази няма — проверката е markError, както за всички.
export function pairMark(mk: Record<string, unknown>, planned2 = "", extra?: Record<string, string>): Record<string, unknown> | string {
  const st = String(mk.state), a = typeof mk.actual === "string" ? mk.actual : "";
  // 22.12.2026: реалните часове — само на първия договор; вторият — по плана (на смяна → „Дошъл“, иначе „не е на смяна“),
  // иначе pairLetter → „В“ би влязло в официалния. В работния изглед вторият пак следва първия (pairLetters).
  if ((st === "other_shift" || st === "extra") && isRealHours(a)) {
    const out: Record<string, unknown> = { ...mk, state: onShift(planned2, extra) ? "present" : "off" };
    delete out.actual;
    return out;
  }
  if ((st === "other_shift" || st === "extra") && a) {
    const b = pairLetter(a, extra);
    if (st === "other_shift" && b === planned2) {
      const out: Record<string, unknown> = { ...mk, state: "present" };
      delete out.actual;
      return out;
    }
    return { ...mk, actual: b };
  }
  return { ...mk };
}
// Т.5: неуточнените — по дата и име; човек с 2 договора — веднъж (вторият не, ако и първият е в списъка за деня).
export function unknownList(marks: { day: string; staff_id: string }[], staff: Staff[]): { date: string; staff_id: string; name: string }[] {
  const st: Record<string, Staff> = {}; staff.forEach((x) => { st[x.id] = x; });
  const has: Record<string, boolean> = {}; marks.forEach((x) => { has[x.day + "|" + x.staff_id] = true; });
  const out: { date: string; staff_id: string; name: string }[] = [];
  for (const x of marks) {
    const s = st[x.staff_id];
    if (s && pairPart(s) === 2) {
      const first = staff.filter((y) => y.id !== s.id && y.pair_id === s.pair_id && pairPart(y) === 1)[0];
      if (first && has[x.day + "|" + first.id]) continue;
    }
    out.push({ date: x.day, staff_id: x.staff_id, name: s ? String(s.full_name || s.short_name || "") : "" });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, "bg"));
}
// Какво вижда браузърът за деня; can_mark / needs_reason — по прозореца и правата.
async function dailyView(repo: Repo, acc: Access, store: string, m: { start: string; end: string; days: number }, month: MonthRow | null, date: string, today: string) {
  const filed = isFiled(month);
  const office = isOffice(acc), edit = canEdit(acc, store);
  const maxDate = today < m.end ? today : m.end;
  const winFrom = shiftDate(today, -STORE_BACK_DAYS);
  const base = {
    store, month: m.start, date, today, status: month ? month.status : null, filed,
    min_date: edit && !office ? (winFrom > m.start ? winFrom : m.start) : m.start, max_date: maxDate,
    window_from: winFrom, back_days: STORE_BACK_DAYS,
  };
  if (!filed) return { ...base, people: [], missing: [], daily: null, can_mark: false, needs_reason: false, trip_stores: [], norm_ctx: null };
  const base0 = await dailyBase(repo, store, m, month!, acc);
  const ctx = await dailyContext(repo, store, m, month!, date, base0);
  const inWin = inStoreWindow(date, today);
  // Т.5 (03.12.2026): „Уточни“ не се стигаше — обектът не избира ден извън прозореца. Списъкът с
  // неуточнените за месеца (до днес) води до деня; само за който пише в обекта.
  const unknown = edit ? unknownList(await repo.listUnknownMarks(store, m.start, maxDate), base0.staff) : [];
  const can = edit && date <= today && (inWin || office);
  const names = await repo.storeNames();
  // 23.12.2026: има ли човекът смяна в официалния за деня (снимката + поправките на ТРЗ, и на втория договор) — „Днес“ няма графика.
  const restNo = await restNoFor(repo, store, m, month!, ctx.setup.codes);
  const people = ctx.shown.map((p) => ({ ...p, rest_ok: !restNo([p.staff_id].concat(p.pair_staff_id || []), ctx.day, "О") }));
  return {
    ...base, daily: ctx.daily, people, missing: ctx.missing, norm_ctx: ctx.norm_ctx,
    can_mark: can, needs_reason: can && !inWin, late: date < today,
    // „Неуточнено“ се уточнява и след прозореца (решение 3) — от който пише в обекта.
    can_resolve: edit && date <= today, unknown,
    trip_stores: names.filter((n) => n !== store),
  };
}

// Обектите в обзора: с дружество (grafik_store_company) И ВТР на дружеството (grafik_company_terms),
// валидни към първия ден на месеца. Без дружество → noCompany (admin го вижда като пропуск);
// с дружество без ВТР (ТЦД 2 — логистичните складове) → noVtr: от 26.12.2026 са обекти в графика („me“, „Обекти“),
// само „Подай“ е спрян; отчетът по хора остава по company — без ВТР няма кодове и официални часове.
export async function scopeStores(repo: Repo, names: string[], start: string): Promise<{ company: Record<string, string>; noVtr: Record<string, string>; noCompany: string[] }> {
  const [sc, te, co] = await Promise.all([repo.adminList("grafik_store_company"), repo.adminList("grafik_company_terms"), repo.adminList("companies")]) as
    [SetupRaw["storeCompany"], SetupRaw["terms"], SetupRaw["companies"]];
  const company: Record<string, string> = {}, noVtr: Record<string, string> = {}, noCompany: string[] = [];
  for (const n of names) {
    const link = sc.filter((r) => r.store_name === n && validAt(r, start))[0];
    if (!link) { noCompany.push(n); continue; }
    const c = co.filter((x) => x.id === link.company_id)[0];
    (te.some((t) => t.company_id === link.company_id && validAt(t, start)) ? company : noVtr)[n] = (c && c.name) || "—";
  }
  return { company, noVtr, noCompany };
}

// „Извън нормата" в подадена снимка — същите думи като при „Подай" (submitIssues / grSubmitIssues).
// Старите снимки (до 04.11.2026) нямат norm → „няма нито един ден".
export function snapshotOffNorm(snap: unknown): string[] {
  const rows = isObj(snap) && Array.isArray(snap.rows) ? snap.rows as Record<string, unknown>[] : [];
  const out: string[] = [];
  for (const r of rows) {
    const name = String(r.full_name || r.short_name || "");
    const empty = !(Array.isArray(r.codes) && r.codes.some((c) => !!c));
    const norm = typeof r.norm === "number" ? r.norm : null;
    if (empty && norm !== 0) out.push(name + ": " + (norm ? "няма ред в графика за месеца (0 ч. вместо " + hrs(norm) + " ч.)" : "няма нито един ден"));
    // under_norm — причината, записана от сървъра при „Подай“ от живия персонал (16.12.2026).
    else if (!empty && typeof r.diff === "number" && !normOkDiff(r.diff) && !(typeof r.under_norm === "string" && r.diff < 0)) out.push(name + ": " + hrs(Number(r.official)) + " ч. вместо " + hrs(Number(r.target)) + " ч.");
  }
  return out;
}

// ── HTTP ─────────────────────────────────────────────────────────────────
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

export async function handleGrafik(req: Request, getRepo: () => Repo, now?: number): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ ok: false, message: "Method not allowed" }, 405);
  let body: unknown;
  try { body = await req.json(); } catch { return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400); }
  if (!isObj(body)) return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400);

  // 1) Пропускът — преди базата.
  const sess = await verifySession(body.session, now);
  if (!sess) return json({ ok: false, reason: "session_expired", message: "Сесията е изтекла — влез отново." }, 401);

  const action = String(body.action || "");
  const nowS = Math.floor(now ?? Date.now() / 1000);
  let repo: Repo | null = null, acc: Access | null = null;
  try {
    repo = getRepo();
    // 2) + 3) Актуалният потребител и списъците (grafik_access) — едновременно (v11, 11.11.2026:
    // двете заявки са независими, а всяка последователна стъпка към базата е ~80–90 ms).
    const [user, lists] = await Promise.all([repo.getUser(String(sess.uid)), repo.listAccess()]);
    if (!user) return json({ ok: false, reason: "forbidden", message: "Потребителят не е намерен." }, 403);
    // 4) Видът достъп.
    const a = resolveAccess(user, roleOf(lists, user.email), canResetPinOf(lists, user.email), { asManager: asManagerOf(lists, user.email), skipStores: skipStoresOf(lists, user.email) });
    if (a instanceof HttpError) return json({ ok: false, reason: a.reason, message: a.message }, a.status);
    acc = a;
    // 5) ПИН за графика (етап Б): без отключен ПИН — само me (без данни) и pin_set / pin_unlock.
    const unlocked = await verifyPinToken(body.pin_token, String(sess.uid), sess.iat, nowS);
    if (!unlocked && PIN_FREE.indexOf(action) < 0) throw new HttpError(401, "pin_required", "Въведи ПИН-а за графика.");
    const t0 = Date.now();
    const result = PIN_ACTIONS.indexOf(action) >= 0 ? await pinDispatch(repo, acc, body, nowS, sess.iat) : await dispatch(repo, acc, body, unlocked, nowS);
    // За измерване по логовете (function_logs): действие и време в dispatch — без лични данни.
    console.log(JSON.stringify({ grafik_api: action, dispatch_ms: Date.now() - t0 }));
    // Етап В: кой какво е отворил (без съдържанието) — след успешно четене.
    if (READ_EVENTS[action]) await later(readLog(repo, acc, READ_EVENTS[action], body, true, nowS));
    // Плъзгащият се срок: всяка заявка с валиден ключ връща нов за още 15 мин.
    // Без month_stamp и тихото обновяване след него (auto; 23.12.2026): браузърът ги вика сам — иначе ключът не изтича. Одитът ги пише.
    if (unlocked && !result.pin_token && action !== "month_stamp" && body.auto !== true) {
      const t = await signPinToken(String(sess.uid), sess.iat, nowS);
      result.pin_token = t.token; result.pin_exp = t.exp;
    }
    return json({ ok: true, ...result }, 200);
  } catch (e) {
    if (e instanceof HttpError) {
      // Отказаното четене (чужд обект) — също в одита, без съвпадение по 10 мин.
      if (repo && acc && e.status === 403 && READ_EVENTS[action]) await later(readLog(repo, acc, READ_EVENTS[action], body, false, nowS, e.reason));
      return json({ ok: false, reason: e.reason, message: e.message, ...(e.extra || {}) }, e.status);
    }
    console.error("grafik-api error:", e);
    return json({ ok: false, reason: "internal", message: "Вътрешна грешка." }, 500);
  }
}

// ── Имейл до обекта при „↩ Върни с коментар“ (пакет 1, т.7, решение на Тенчо 27.11.2026) ──────
// До активните потребители на обекта и регионалните на обекта (от 03.12.2026) — всички с роля в
// grafik_access (без този, който връща). Без текста на
// коментара (може да съдържа имена; потвърдено от Тенчо 23.12.2026) — коментарът е на екрана на обекта.
// Паднало изпращане не спира връщането — пише се в одита.
export const PORTAL_URL = "https://tenchotenev13-afk.github.io/Tmax-store-portal/";
const BG_MONTHS = ["януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември"];
export function monthText(start: string): string { return BG_MONTHS[+start.slice(5, 7) - 1] + " " + start.slice(0, 4) + " г."; }
const htmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// ── Вид на писмата (решение на Тенчо 23.12.2026) ─────────────────────────────
// Стилът е на reportEmailShell (send-scheduled-report): тъмносиня лента, бяла кутия, същите цветове и шрифт.
// Текстовата версия я прави resend-email (htmlToPlainText) от същия HTML: нов ред дават само </p>, </tr> и
// <br>, а адресът на <a> се губи — затова редовете са в <p> / <tr>, а адресът на портала е и като текст.
export type MailRow = { store: string; at: string; people: number | null };
export type MailTone = "wait" | "ok" | "back";
const MAIL_TONE: Record<MailTone, { t: string; bg: string; bd: string }> = {
  wait: { t: "#b45309", bg: "#FFFBEB", bd: "#FDE68A" },
  ok: { t: "#2F7D5C", bg: "#E9F5EF", bd: "#B7DEC9" },
  back: { t: "#b91c1c", bg: "#FEF2F2", bd: "#FECACA" },
};
// Брой редове от снимката на подадения месец; без снимка — null („—“ в писмото).
export function snapshotPeople(snap: unknown): number | null {
  return isObj(snap) && Array.isArray(snap.rows) ? snap.rows.length : null;
}
// „23.12.2026, 14:05“ — час по София.
export function mailWhen(iso: string): string {
  const o: Record<string, string> = {};
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(iso)).forEach((p) => { o[p.type] = p.value; });
  return o.day + "." + o.month + "." + o.year + ", " + o.hour + ":" + o.minute;
}
// Бутонът „Отвори графика“ (решение на Тенчо 30.12.2026): направо графика на обекта и месеца — ?gr=<обект>&gm=ГГГГ-ММ; писмо за
// няколко обекта — само месецът („🏬 Обекти“). Чете ги grDeepGet (grafik.js); не е ?store= — той отваря „Днес“.
export function grafikLink(stores: string[], start: string): string {
  return PORTAL_URL + "?" + (stores.length === 1 ? "gr=" + encodeURIComponent(stores[0]) + "&" : "") + "gm=" + start.slice(0, 7);
}
const MAIL_HEAD = ["Обект", "Месец", "Действие от", "Кога", "Хора в графика"];
function grafikMail(x: { status: string; tone: MailTone; start: string; by: string; rows: MailRow[]; next: string; head?: string[]; extra?: string; brief?: boolean }): string {
  const c = MAIL_TONE[x.tone], mt = monthText(x.start);
  // Тесни полета: петте колони се събират и на телефон (375 px); дълго име се пренася.
  const td = (v: string, extra = "") => "<td style=\"padding:9px 4px;font-size:12px;color:#1f2937;border-bottom:1px solid #E5E7EB;vertical-align:top;" + extra + "\">" + v + "</td>";
  const th = (v: string) => "<td style=\"padding:7px 4px;font-size:11px;font-weight:700;color:#6B7280;background:#F9FAFC;border-bottom:1px solid #e2e8f0;vertical-align:bottom;\">" + v + "</td>";
  const sub = mt + " · " + (x.rows.length === 1 ? x.rows[0].store : x.rows.length + " обекта");
  return "<!DOCTYPE html><html lang=\"bg\"><head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"></head>" +
    "<body style=\"margin:0;padding:20px 10px;background:#e8ecf3;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;font-family:-apple-system,'Segoe UI',Arial,sans-serif;\">" +
    "<div style=\"max-width:600px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 2px 18px rgba(30,39,97,.12);\">" +
    "<div style=\"background:#1E2761;padding:26px 24px;\">" +
    "<p style=\"color:#CADCFC;font-size:12px;letter-spacing:1px;text-transform:uppercase;margin:0 0 6px;\">ТеМАХ Портал</p>" +
    "<h1 style=\"color:#fff;font-size:22px;margin:0 0 4px;font-weight:700;\">📆 Работен график</h1>" +
    "<p style=\"color:#9DB3E8;font-size:13px;margin:0;\">" + htmlEsc(sub) + "</p></div>" +
    "<div style=\"padding:20px 12px;\">" +
    "<p style=\"margin:0 0 16px;\"><span style=\"display:inline-block;padding:6px 14px;border-radius:14px;font-size:13px;font-weight:700;color:" + c.t + ";background:" + c.bg + ";border:1px solid " + c.bd + ";\">" + htmlEsc(x.status) + "</span></p>" +
    (x.brief ? "" : "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"width:100%;border-collapse:collapse;border:1px solid #e2e8f0;\">" +
    "<tr>" + (x.head || MAIL_HEAD).map(th).join("") + "</tr>" +
    x.rows.map((r) => "<tr>" + td("<b>" + htmlEsc(r.store) + "</b>") + td(htmlEsc(mt)) + td(htmlEsc(x.by), "overflow-wrap:anywhere;") + td(mailWhen(r.at)) + td(r.people === null ? "—" : String(r.people), "text-align:center;") + "</tr>").join("") +
    "</table>") + (x.extra || "") +
    "<p style=\"margin:16px 0 0;padding:12px 14px;background:#F4F6FB;border-radius:8px;font-size:14px;line-height:1.5;color:#1f2937;\"><b>Следваща стъпка:</b> " + htmlEsc(x.next) + "</p></div>" +
    "<div style=\"padding:4px 24px 26px;text-align:center;\">" +
    "<p style=\"margin:0;\"><a href=\"" + htmlEsc(grafikLink(x.rows.map((r) => r.store), x.start)) + "\" style=\"display:inline-block;background:#1E2761;color:#fff;text-decoration:none;font-size:16px;font-weight:700;padding:14px 36px;border-radius:8px;\">Отвори графика</a></p>" +
    "<p style=\"font-size:11px;color:#9aa4b2;margin:14px 0 0;\">Портал, таб „📆 График“: " + PORTAL_URL + "</p>" +
    "<p style=\"font-size:11px;color:#9aa4b2;margin:6px 0 0;\">Писмото е автоматично от „Работен график“.</p>" +
    "</div></div></body></html>";
}
export function returnMail(row: MailRow, start: string, by: string): { subject: string; html: string } {
  return {
    subject: "График за " + monthText(start) + " — " + row.store + ": върнат за корекция",
    html: grafikMail({ status: "Върнат за поправка", tone: "back", start, by, rows: [row],
      next: "причината и какво да се поправи са в портала." }),
  };
}
async function notifyReturned(repo: Repo, acc: Access, row: MailRow, start: string): Promise<{ to: number; ok: boolean }> {
  const store = row.store;
  try {
    const [rows, own, regional] = await Promise.all([repo.listAccess(), repo.storeUsers(store), repo.regionalUsers(store)]);
    const to = Array.from(new Set(own.concat(regionalFor(rows, regional, store)).filter((u) => u.active !== false && typeof u.email === "string" && u.email)
      .map((u) => String(u.email).trim().toLowerCase())
      .filter((e) => e !== acc.email && !!roleOf(rows, e))));
    if (!to.length) { await gaudit(repo, acc, "grafik_return_mail", { store, month: start.slice(0, 7), to: 0 }, true); return { to: 0, ok: true }; }
    const mail = returnMail(row, start, acc.name);
    const ok = await repo.sendMail(to, mail.subject, mail.html);
    await gaudit(repo, acc, "grafik_return_mail", { store, month: start.slice(0, 7), to: to.length }, ok);
    return { to: to.length, ok };
  } catch (e) {
    console.error("grafik_return_mail: " + ((e as Error).message || String(e)));
    await gaudit(repo, acc, "grafik_return_mail", { store, month: start.slice(0, 7), error: true }, false);
    return { to: 0, ok: false };
  }
}

// ── Известия при „📤 Подай“ и „✔ Одобри работния“ (решение на Тенчо 18.12.2026) ──────────────
// Подаване → регионалният на обекта (is_regional + обектът в assigned_stores, роля в графика edit —
// тоест този, който реално одобрява стъпка 1) + допълнителните за обекта (grafik_notify_extra, 23.12.2026).
// Admin без is_regional — само ако е в допълнителните.
// Одобрение от регионалния (решение на Тенчо 22.12.2026) → общият trz@temax.bg за всички обекти + всеки с роля
// trz в grafik_access — само за обектите в неговите assigned_stores (без обекти — нищо). Няколко обекта
// наведнъж — ЕДНО писмо на получател, със списъка на неговите.
// Окончателно одобрение от ТРЗ (23.12.2026) → управителите на обекта (role manager) С РОЛЯ В ГРАФИКА + регионалният
// (роля edit) + допълнителните: писмото е „разпечатай графика“ — без роля човек не може да го отвори (решение на Тенчо,
// вариант А). Няколко обекта наведнъж — едно писмо на получател, със своите обекти.
// Имейл И push (resend-email type push, таг display_name — както revaluation-action). Без изпращача.
// Паднало не отменя подаването / одобрението, но не се поглъща: одит success=false и отговор към браузъра.
export type NotifyResult = { to: number; mail: boolean; push: boolean; ok: boolean; error?: boolean };
type Person = { email: string | null; display_name?: string | null; active: boolean | null };
export function notifyTargets(people: Person[], senderEmail: string, keep: (email: string) => boolean): { email: string; name: string }[] {
  const seen: Record<string, 1> = {};
  const out: { email: string; name: string }[] = [];
  people.forEach((u) => {
    if (u.active === false || typeof u.email !== "string" || !u.email) return;
    const e = u.email.trim().toLowerCase();
    if (!e || seen[e] || e === senderEmail || !keep(e)) return;
    seen[e] = 1; out.push({ email: e, name: String(u.display_name || "").trim() });
  });
  return out;
}
export function submitMail(row: MailRow, start: string, by: string): { subject: string; html: string; push: string } {
  const mt = monthText(start), store = row.store;
  return {
    subject: "График за " + mt + " — " + store + ": подаден, чака одобрението ти",
    html: grafikMail({ status: "Подаден — чака регионалния", tone: "wait", start, by, rows: [row],
      next: "прегледай работния график и го одобри или го върни с коментар (стъпка 1 — регионалният)." }),
    push: store + " подаде графика за " + mt + " — чака одобрението ти",
  };
}
export function regionalApprovedMail(rows: MailRow[], start: string, by: string): { subject: string; html: string; push: string } {
  const mt = monthText(start);
  const one = rows.length === 1;
  return {
    subject: "График за " + mt + " — " + (one ? rows[0].store : rows.length + " обекта") + ": одобрен от регионалния, чака ТРЗ",
    html: grafikMail({ status: "Одобрен от регионалния — чака ТРЗ", tone: "ok", start, by, rows,
      next: "прегледай официалния график и присъствената и ги одобри или върни графика с коментар (стъпка 2 — ТРЗ)." }),
    push: (one ? rows[0].store : rows.length + " обекта") + " — одобрен от регионалния за " + mt + ", чака ТРЗ",
  };
}
export function finalApprovedMail(rows: MailRow[], start: string, by: string): { subject: string; html: string; push: string } {
  const mt = monthText(start);
  const what = rows.length === 1 ? rows[0].store : rows.length + " обекта";
  return {
    subject: "График за " + mt + " — " + what + ": одобрен, графикът е окончателен",
    html: grafikMail({ status: "Одобрен — графикът е окончателен", tone: "ok", start, by, rows, head: ["Обект", "Месец", "Одобрил", "Кога", "Хора"],
      next: "разпечатай графика от портала и го дай за подпис на служителите." }),
    push: what + " — графикът за " + mt + " е одобрен и окончателен",
  };
}
// Допълнителните получатели (grafik_notify_extra) по обект — само за исканите обекти.
async function extraPeople(repo: Repo, stores: string[]): Promise<Record<string, Person[]>> {
  const out: Record<string, Person[]> = {};
  stores.forEach((s) => { out[s] = []; });
  const mine = (await repo.listNotifyExtra()).filter((x) => stores.indexOf(x.store_name) >= 0);
  if (!mine.length) return out;
  const people = await repo.usersByEmails(Array.from(new Set(mine.map((x) => x.email))));
  mine.forEach((x) => { out[x.store_name].push(...people.filter((u) => String(u.email || "").trim().toLowerCase() === x.email)); });
  return out;
}
// Одитът на известията — с обекта и месеца в колоните (не само в details), за да излиза до grafik_submit /
// grafik_approve_regional при филтър по обект / месец. Много обекти наведнъж — без обект (списъкът е в details).
const naudit = (repo: Repo, acc: Access, event: string, store: string | null, start: string, details: unknown, success: boolean) =>
  repo.gAudit(gEntry(acc, event, store, start.slice(0, 7), success, details, null)).catch(() => {});
async function sendBoth(repo: Repo, to: { email: string; name: string }[], m: { subject: string; html: string; push: string }): Promise<{ mail: boolean; push: boolean }> {
  const names = Array.from(new Set(to.map((t) => t.name).filter(Boolean)));
  const [mail, push] = await Promise.all([
    repo.sendMail(to.map((t) => t.email), m.subject, m.html).catch(() => false),
    names.length ? repo.sendPush(names, "📆 График", m.push).catch(() => false) : Promise.resolve(false),
  ]);
  return { mail, push };
}
async function notifySubmitted(repo: Repo, acc: Access, row: MailRow, start: string): Promise<NotifyResult> {
  const mail = submitMail, event = "grafik_submit_notify";
  const store = row.store;
  const det = { store, month: start.slice(0, 7) };
  try {
    const [rows, regional, extra] = await Promise.all([repo.listAccess(), repo.regionalUsers(store), extraPeople(repo, [store])]);
    const to = notifyTargets(regionalFor(rows, regional, store).filter((u) => roleOf(rows, String(u.email || "")) === "edit").concat(extra[store]), acc.email, () => true);
    if (!to.length) { await naudit(repo, acc, event, store, start, { ...det, to: 0 }, true); return { to: 0, mail: false, push: false, ok: true }; }
    const r = await sendBoth(repo, to, mail(row, start, acc.name));
    const ok = r.mail && r.push;
    await naudit(repo, acc, event, store, start, { ...det, to: to.length, mail: r.mail, push: r.push }, ok);
    return { to: to.length, ...r, ok };
  } catch (e) {
    console.error("grafik_submit_notify: " + ((e as Error).message || String(e)));
    await naudit(repo, acc, event, store, start, { ...det, error: true }, false);
    return { to: 0, mail: false, push: false, ok: false, error: true };
  }
}
export const TRZ_SHARED_EMAIL = "trz@temax.bg";
// ✏️ Записана корекция на одобрен месец (решение на Тенчо 30.12.2026): ТРЗ, регионалният, допълнителните; управителят — само ако я е
// записал регионалният или admin. Без одобрение: официалният вече е с новите дни.
export type CorrMailInfo = { from: number; days: CorrPerson[]; n: number; removed: number; notes: string[] };
export function corrSavedMail(row: MailRow, start: string, by: string, x: CorrMailInfo) {
  const mt = monthText(start), at = (d: number) => p2(d) + "." + start.slice(5, 7), v = (t: string) => t || "почивка";
  const people = x.days.filter((p) => !p.pair2).map((p) => ({ name: p.name, txt: p.letters.length ? p.letters.map((d) => at(d.day) + " " + v(d.was) + " → " + v(d.now)).join("; ")
    : "само официалният: " + p.codes.map((d) => at(d.day) + " " + v(d.was) + " → " + v(d.now)).join("; ") }));
  const p = (t: string) => "<p style=\"margin:12px 0 0;font-size:13px;line-height:1.5;color:#1f2937;\">" + t + "</p>";
  const extra = p("<b>Сменени дни: " + x.n + "</b>") +
    "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"width:100%;border-collapse:collapse;border:1px solid #e2e8f0;margin-top:6px;\">" +
    people.map((q) => "<tr><td style=\"padding:7px 6px;font-size:12px;font-weight:700;border-bottom:1px solid #E5E7EB;vertical-align:top;width:38%;\">" + htmlEsc(q.name) + "</td><td style=\"padding:7px 6px;font-size:12px;border-bottom:1px solid #E5E7EB;vertical-align:top;\">" + htmlEsc(q.txt) + "</td></tr>").join("") + "</table>" +
    (x.removed ? p("Отпаднали поправки на ТРЗ: <b>" + x.removed + "</b> — вече не отговарят на новия план.") : "") +
    (x.notes.length ? p("Бележки: " + htmlEsc(x.notes.join("; "))) : "");
  return { subject: "Корекция на графика — " + row.store + ", " + mt.replace(/ г\.$/, "") + ", от " + at(x.from),
    html: grafikMail({ status: "Коригиран от " + at(x.from), tone: "ok", start, by, rows: [row], extra,
      next: "официалният график вече е с новите дни. ТРЗ: изтеглете наново Excel-а и присъствената. Обектът: разпечатайте графика наново за подпис." }),
    push: row.store + " — коригиран график за " + mt + " от " + at(x.from) };
}
// За допълнителните получатели (решение на Тенчо 30.12.2026): само обект, месец и брой сменени дни — може да нямат достъп до графика,
// затова без имена (и на записалия), без дни и отсъствия, без бележките (и в тях има имена).
export function corrBriefMail(row: MailRow, start: string, n: number) {
  const mt = monthText(start);
  return { subject: "Корекция на графика — " + row.store + ", " + mt.replace(/ г\.$/, ""),
    html: grafikMail({ status: "Коригиран", tone: "ok", start, by: "", rows: [row], brief: true, next: "няма — само за сведение.",
      extra: "<p style=\"margin:12px 0 0;font-size:13px;line-height:1.5;color:#1f2937;\"><b>Сменени дни: " + n + "</b></p>" }),
    push: row.store + " — коригиран график за " + mt };
}
export type MailGroup = { stores: string[]; to: { email: string; name: string }[] };
// Получателите, групирани по еднакъв списък обекти: всяка група е едно писмо, всеки човек е в една група.
export function trzTargets(people: (Person & { assigned_stores?: string[] | null })[], stores: string[], senderEmail: string, keep: (email: string) => boolean): { stores: string[]; to: { email: string; name: string }[] }[] {
  const own: Record<string, string[]> = {};
  people.forEach((u) => {
    const e = String(u.email || "").trim().toLowerCase();
    const mine = Array.isArray(u.assigned_stores) ? u.assigned_stores : [];
    own[e] = e === TRZ_SHARED_EMAIL ? stores : stores.filter((s) => mine.indexOf(s) >= 0);
  });
  const groups: { stores: string[]; to: { email: string; name: string }[] }[] = [];
  notifyTargets(people, senderEmail, keep).forEach((t) => {
    const mine = own[t.email];
    if (!mine.length) return;
    const g = groups.filter((x) => x.stores.join("\n") === mine.join("\n"))[0];
    if (g) g.to.push(t); else groups.push({ stores: mine, to: [t] });
  });
  return groups;
}
async function notifyRegionalApproved(repo: Repo, acc: Access, done: MailRow[], start: string): Promise<NotifyResult> {
  const mail = regionalApprovedMail, event = "grafik_approve_regional_notify";
  const stores = done.map((r) => r.store);
  const det = { stores, month: start.slice(0, 7) };
  try {
    const rows = await repo.listAccess();
    const trzEmails = Array.from(new Set(rows.filter((r) => r.list === "trz").map((r) => String(r.email || "").trim().toLowerCase()).filter(Boolean)));
    const people = trzEmails.length ? await repo.usersByEmails(trzEmails) : [];
    const groups = trzTargets(people, stores, acc.email, (e) => roleOf(rows, e) === "trz");
    const to = groups.reduce((n, g) => n + g.to.length, 0);
    if (!to) { await naudit(repo, acc, event, stores.length === 1 ? stores[0] : null, start, { ...det, to: 0 }, true); return { to: 0, mail: false, push: false, ok: true }; }
    const sent = await Promise.all(groups.map((g) => sendBoth(repo, g.to, mail(done.filter((r) => g.stores.indexOf(r.store) >= 0), start, acc.name))));
    const r = { mail: sent.every((x) => x.mail), push: sent.every((x) => x.push) };
    const ok = r.mail && r.push;
    await naudit(repo, acc, event, stores.length === 1 ? stores[0] : null, start, { ...det, to, mail: r.mail, push: r.push }, ok);
    return { to, ...r, ok };
  } catch (e) {
    console.error("grafik_approve_regional_notify: " + ((e as Error).message || String(e)));
    await naudit(repo, acc, event, stores.length === 1 ? stores[0] : null, start, { ...det, error: true }, false);
    return { to: 0, mail: false, push: false, ok: false, error: true };
  }
}

async function notifyCorrection(repo: Repo, acc: Access, row: MailRow, start: string, info: CorrMailInfo): Promise<NotifyResult> {
  const store = row.store, event = "grafik_correction_notify", det = { store, month: start.slice(0, 7) };
  try {
    const [rows, regional, own, extra] = await Promise.all([repo.listAccess(), repo.regionalUsers(store), repo.storeUsers(store), extraPeople(repo, [store])]);
    const role = (u: Person) => roleOf(rows, String(u.email || ""));
    const trzEmails = Array.from(new Set(rows.filter((r) => r.list === "trz").map((r) => String(r.email || "").trim().toLowerCase()).filter(Boolean)));
    const trz = trzTargets(trzEmails.length ? await repo.usersByEmails(trzEmails) : [], [store], acc.email, (e) => roleOf(rows, e) === "trz").flatMap((g) => g.to);
    const managers = acc.kind === "regional" || acc.canAdmin ? own.filter((u) => (u.role === "manager" || asManagerOf(rows, String(u.email || ""))) && !!role(u)) : [];
    const rest = notifyTargets(regionalFor(rows, regional, store).filter((u) => role(u) === "edit").concat(managers), acc.email, () => true);
    const full = trz.concat(rest.filter((x) => !trz.some((t) => t.email === x.email)));
    const brief = notifyTargets(extra[store], acc.email, (e) => !full.some((t) => t.email === e)), to = full.concat(brief);
    if (!to.length) { await naudit(repo, acc, event, store, start, { ...det, to: 0 }, true); return { to: 0, mail: false, push: false, ok: true }; }
    const sent = await Promise.all([full.length ? sendBoth(repo, full, corrSavedMail(row, start, acc.name, info)) : null, brief.length ? sendBoth(repo, brief, corrBriefMail(row, start, info.n)) : null]);
    const r = { mail: sent.every((x) => !x || x.mail), push: sent.every((x) => !x || x.push) }, ok = r.mail && r.push;
    await naudit(repo, acc, event, store, start, { ...det, to: to.length, mail: r.mail, push: r.push }, ok);
    return { to: to.length, ...r, ok };
  } catch (e) {
    console.error(event + ": " + ((e as Error).message || String(e)));
    await naudit(repo, acc, event, store, start, { ...det, error: true }, false);
    return { to: 0, mail: false, push: false, ok: false, error: true };
  }
}

// Получателите при окончателно одобрение: хората на всеки обект → всеки човек веднъж, със своите обекти.
export function finalTargets(perStore: { store: string; people: Person[] }[], senderEmail: string): MailGroup[] {
  const own: Record<string, string[]> = {};
  const all: Person[] = [];
  perStore.forEach((s) => notifyTargets(s.people, senderEmail, () => true).forEach((t) => {
    (own[t.email] || (own[t.email] = [])).push(s.store);
    all.push({ email: t.email, display_name: t.name, active: true });
  }));
  const groups: MailGroup[] = [];
  notifyTargets(all, senderEmail, () => true).forEach((t) => {
    const key = own[t.email].join("\n");
    const g = groups.filter((x) => x.stores.join("\n") === key)[0];
    if (g) g.to.push(t); else groups.push({ stores: own[t.email], to: [t] });
  });
  return groups;
}
async function notifyFinalApproved(repo: Repo, acc: Access, done: MailRow[], start: string): Promise<NotifyResult> {
  const mail = finalApprovedMail, event = "grafik_approve_trz_notify";
  const stores = done.map((r) => r.store), one = stores.length === 1 ? stores[0] : null;
  const det = { stores, month: start.slice(0, 7) };
  try {
    const [rows, extra, people] = await Promise.all([repo.listAccess(), extraPeople(repo, stores),
      Promise.all(stores.map((s) => Promise.all([repo.storeUsers(s), repo.regionalUsers(s)])))]);
    const groups = finalTargets(stores.map((store, i) => ({ store, people: ([] as Person[]).concat(
      people[i][0].filter((u) => (u.role === "manager" || asManagerOf(rows, String(u.email || ""))) && !!roleOf(rows, String(u.email || ""))),
      regionalFor(rows, people[i][1], store).filter((u) => roleOf(rows, String(u.email || "")) === "edit"),
      extra[store]) })), acc.email);
    const to = groups.reduce((n, g) => n + g.to.length, 0);
    if (!to) { await naudit(repo, acc, event, one, start, { ...det, to: 0 }, true); return { to: 0, mail: false, push: false, ok: true }; }
    const sent = await Promise.all(groups.map((g) => sendBoth(repo, g.to, mail(done.filter((r) => g.stores.indexOf(r.store) >= 0), start, acc.name))));
    const r = { mail: sent.every((x) => x.mail), push: sent.every((x) => x.push) };
    const ok = r.mail && r.push;
    await naudit(repo, acc, event, one, start, { ...det, to, mail: r.mail, push: r.push }, ok);
    return { to, ...r, ok };
  } catch (e) {
    console.error("grafik_approve_trz_notify: " + ((e as Error).message || String(e)));
    await naudit(repo, acc, event, one, start, { ...det, error: true }, false);
    return { to: 0, mail: false, push: false, ok: false, error: true };
  }
}

// ── Одит на четенето (етап В, решение на Тенчо 27.11.2026) ───────────────────
// Кой, роля, обект, месец, действие и кога — без съдържанието. Едно и също четене от един човек
// се пише веднъж на 10 мин (dedup_key, unique в базата; повторът е „on conflict do nothing“).
export const READ_EVENTS: Record<string, string> = {
  load_month: "grafik_view_month", overview: "grafik_view_overview", staff_list: "grafik_view_staff", changes_list: "grafik_view_changes",
  daily_get: "grafik_view_daily", daily_range: "grafik_view_daily_range",
  egn_list: "grafik_view_egn",
  salary_list: "grafik_view_salary",
  bonus_list: "grafik_view_bonus",
  doc_list: "grafik_view_docs",
  sdoc_list: "grafik_view_sdocs", sdoc_inbox: "grafik_view_sdocs",
};
// Печат и файлове — браузърът казва какво е направил (log), сървърът пише кой и за кой обект.
export const LOG_WHAT: Record<string, string> = {
  print_grafik: "grafik_print", print_presence: "grafik_print_presence", print_changes: "grafik_print_changes",
  export_trz: "grafik_export_trz", export_presence: "grafik_export_presence",
  // Пакет 1: ZIP с одобрените (по един ред на обект), обобщението и присъствената „към днес“.
  export_zip: "grafik_export_zip", export_summary: "grafik_export_summary", print_presence_today: "grafik_print_presence_today",
  // Пакет 2Б, т.2: лист за подпис на дневната присъствена (ден / седмица).
  print_daily: "grafik_print_daily",
};
export const DEDUP_SECONDS = 600;
function monthKey(v: unknown): string | null { return parseMonth(v) ? String(v) : null; }
function gEntry(acc: Access, event: string, store: string | null, month: string | null, success: boolean, details: unknown, dedup_key: string | null): GAuditEntry {
  return { event, user_email: acc.email, user_role: acc.role, grafik_kind: acc.kind, store_name: store, month, success, details, dedup_key };
}
function readLog(repo: Repo, acc: Access, event: string, b: Record<string, unknown>, success: boolean, nowS: number, reason?: string): Promise<void> {
  const store = typeof b.store === "string" && b.store ? b.store.slice(0, 100) : null;
  const month = monthKey(b.month);
  const key = success ? [acc.email, event, store || "", month || "", Math.floor(nowS / DEDUP_SECONDS)].join("|") : null;
  return repo.gAudit(gEntry(acc, event, store, month, success, reason ? { reason } : null, key)).catch(() => {});
}
// Записът в одита не бива да бави отговора: в Supabase — EdgeRuntime.waitUntil; в тестовете — изчаква се.
function later(p: Promise<unknown>): Promise<unknown> {
  const er = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (er && typeof er.waitUntil === "function") { er.waitUntil(p); return Promise.resolve(); }
  return p;
}

// ── ПИН за графика (етап Б, решение на Тенчо 27.11.2026) ────────────────────
// Личен, 4–6 цифри; първия път го задава човекът сам; 5 грешни → 15 мин; 10 поредни → до
// нулиране (admin с роля edit или grafik_access.can_reset_pin). Хеш bcrypt в grafik_pin.
export const PIN_FREE = ["me", "pin_set", "pin_unlock"];
const PIN_ACTIONS = ["pin_set", "pin_unlock", "pin_change", "pin_reset", "pin_touch"];
export const PIN_LOCK_AT = 5, PIN_BLOCK_AT = 10;
export function weakPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;                         // 0000, 111111
  const d = pin.split("").map(Number);
  const step = d[1] - d[0];
  return (step === 1 || step === -1) && d.every((x, i) => i === 0 || x - d[i - 1] === step);   // 1234, 98765
}
function needPin(v: unknown, label = "ПИН-ът"): string {
  const pin = typeof v === "string" ? v.trim() : "";
  if (!/^[0-9]{4,6}$/.test(pin)) throw new HttpError(400, "pin_format", label + " е от 4 до 6 цифри.");
  return pin;
}
export function pinStateOf(p: PinState | null, nowS: number): "none" | "set" | "locked" | "blocked" {
  if (!p) return "none";
  if (p.blocked) return "blocked";
  if (p.locked_until && Date.parse(p.locked_until) / 1000 > nowS) return "locked";
  return "set";
}
function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Sofia" });
}
const gaudit = (repo: Repo, acc: Access, event: string, details: unknown, success = true) =>
  repo.gAudit(gEntry(acc, event, null, null, success, details, null)).catch(() => {});

// Проверка на ПИН с изразходване на опит; връща нищо при успех, хвърля при грешен / заключен.
async function spendPin(repo: Repo, acc: Access, pin: string, nowS: number, event: string): Promise<void> {
  const r = await repo.pinReserve(acc.uid!);
  if (!r) throw new HttpError(409, "pin_not_set", "Още нямаш ПИН за графика — задай го.");
  if (!r.granted) {
    if (r.blocked) throw new HttpError(423, "pin_blocked", "ПИН-ът е заключен след " + PIN_BLOCK_AT + " грешни опита — помоли администратор да го нулира.");
    throw new HttpError(423, "pin_locked", "Твърде много грешни опити — опитай пак след " + (r.locked_until ? hhmm(r.locked_until) : "15 мин") + ".", { locked_until: r.locked_until });
  }
  if (await repo.checkPin(pin, r.pin_hash || "")) { await repo.pinOk(acc.uid!); return; }
  await gaudit(repo, acc, event + "_fail", { fails: r.fails }, false);
  if (r.blocked) throw new HttpError(423, "pin_blocked", "Грешен ПИН — " + PIN_BLOCK_AT + " грешни опита подред, ПИН-ът е заключен. Помоли администратор да го нулира.");
  if (r.locked_until && Date.parse(r.locked_until) / 1000 > nowS) {
    throw new HttpError(423, "pin_locked", "Грешен ПИН — " + PIN_LOCK_AT + " грешни опита, опитай пак след " + hhmm(r.locked_until) + ".", { locked_until: r.locked_until });
  }
  const left = r.fails < PIN_LOCK_AT ? PIN_LOCK_AT - r.fails : PIN_BLOCK_AT - r.fails;
  throw new HttpError(403, "pin_wrong", "Грешен ПИН. Остават " + left + " опита" + (r.fails < PIN_LOCK_AT ? " до 15 мин заключване." : " до пълно заключване."), { left });
}

async function pinDispatch(repo: Repo, acc: Access, b: Record<string, unknown>, nowS: number, si: number): Promise<Record<string, unknown>> {
  const issue = async () => { const t = await signPinToken(acc.uid!, si, nowS); return { pin_token: t.token, pin_exp: t.exp }; };
  switch (b.action) {
    case "pin_set": {
      const pin = needPin(b.pin);
      if (weakPin(pin)) throw new HttpError(400, "pin_weak", "Твърде лесен ПИН (еднакви или поредни цифри) — избери друг.");
      if (await repo.pinGet(acc.uid!)) throw new HttpError(409, "pin_exists", "ПИН-ът вече е зададен — въведи го. Забравен ПИН нулира администратор.");
      try { await repo.pinCreate(acc.uid!, await repo.hashPin(pin)); }
      catch (e) { if (e instanceof HttpError && e.reason === "db_constraint") throw new HttpError(409, "pin_exists", "ПИН-ът вече е зададен — въведи го."); throw e; }
      await gaudit(repo, acc, "grafik_pin_set", null);
      return { pin_state: "set", ...(await issue()) };
    }
    case "pin_unlock": {
      const pin = needPin(b.pin);                                    // лош формат — без изразходван опит
      await spendPin(repo, acc, pin, nowS, "grafik_pin");
      await gaudit(repo, acc, "grafik_unlock", null);
      return { pin_state: "set", ...(await issue()) };
    }
    case "pin_change": {
      const old = needPin(b.old, "Сегашният ПИН"), pin = needPin(b.pin, "Новият ПИН");
      if (weakPin(pin)) throw new HttpError(400, "pin_weak", "Твърде лесен ПИН (еднакви или поредни цифри) — избери друг.");
      if (pin === old) throw new HttpError(400, "pin_same", "Новият ПИН е същият като сегашния.");
      await spendPin(repo, acc, old, nowS, "grafik_pin_change");
      await repo.pinUpdateHash(acc.uid!, await repo.hashPin(pin));
      await gaudit(repo, acc, "grafik_pin_change", null);
      return { pin_state: "set" };
    }
    case "pin_reset": {
      if (!acc.canResetPin) throw new HttpError(403, "forbidden", "ПИН нулират администратор (роля „редакция“) и упълномощените.");
      const uid = uuid(b.user_id, "user_id");
      if (uid === acc.uid) throw new HttpError(409, "self", "Собствения си ПИН сменяш с „Смени ПИН“, не с нулиране.");
      const target = await repo.getUser(uid);
      if (!target) throw new HttpError(404, "not_found", "Потребителят не е намерен.");
      const had = await repo.pinDelete(uid);
      await gaudit(repo, acc, "grafik_pin_reset", { email: String(target.email || "").toLowerCase(), had });
      return { reset: had, email: String(target.email || "").toLowerCase() };
    }
    case "pin_touch":
      return {};
  }
  throw new HttpError(400, "bad_request", "Непознато действие.");
}

// Т.5: ЕГН — само admin (роля „редакция“ в графика) и ТРЗ.
function needEgnAccess(acc: Access) {
  if (acc.kind !== "admin" && acc.kind !== "trz") throw new HttpError(403, "forbidden", "ЕГН въвеждат и виждат само admin и ТРЗ.");
}
// Напусналите преди повече от 62 дни — извън списъка и импорта (иначе стар съименник прави „двама“).
function egnSince(nowS: number): string { return new Date((nowS - 62 * 86400) * 1000).toISOString().slice(0, 10); }
// Двата договора на един човек (pair_id) — едно ЕГН и за двата реда.
function egnMates(me: Staff, all: Staff[]): string[] {
  return isPaired(me) ? all.filter((x) => isPaired(x) && x.pair_id === me.pair_id).map((x) => x.id) : [me.id];
}

// ── Заплата (решения на Тенчо 24 и 27.12.2026, сесия grafik-zaplati-etap-1) ──────────────────
// Сменя и потвърждава САМО admin. Управителят и регионалният (обект с право на запис) дават предложение при „➕ Нов
// служител“; след това — отказ. Виждат: те за своите обекти, ТРЗ и admin. Сумата не минава през staff_list, load_month,
// снимката и audit_log — само salary_list, report_people и grafik_audit.
export function canSalaryRead(acc: Access, store: string): boolean {
  return acc.canAdmin || acc.kind === "trz" || ((acc.kind === "manager" || acc.kind === "regional") && canEdit(acc, store));
}
export const SALARY_RETRY_SECONDS = 24 * 3600;
export function salaryAmount(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v >= 1e8 || Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) {
    throw new HttpError(400, "salary_amount", "Заплатата е число над 0, с до 2 знака след запетаята.");
  }
  return Math.round(v * 100) / 100;
}
export function salaryDate(v: unknown): string {
  const d = typeof v === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(v) ? new Date(v + "T00:00:00Z") : null;
  if (!d || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new HttpError(400, "salary_date", "„От дата“ не е валидна дата.");
  return v as string;
}
function salaryMin(v: unknown): boolean {
  if (v !== undefined && typeof v !== "boolean") throw new HttpError(400, "bad_request", "„Мин. заплата“ е да / не.");
  return v === true;
}
// Действащите редове: предложение, за което вече има потвърден ред от същата или по-ранна дата, отпада.
function salaryLive(rows: SalaryRow[]): SalaryRow[] {
  const conf = rows.filter((r) => r.status === "confirmed");
  return rows.filter((r) => r.status === "confirmed" || !conf.some((c) => c.valid_from <= r.valid_from))
    .sort((a, b) => a.valid_from === b.valid_from ? Date.parse(a.set_at) - Date.parse(b.set_at) : a.valid_from < b.valid_from ? -1 : 1);
}
// Текущата за месеца — последният ред с „от дата“ до последния ден на месеца (end) включително.
export function salaryAt(rows: SalaryRow[], end: string): SalaryRow | null { return salaryLive(rows).filter((r) => r.valid_from <= end).pop() || null; }
// Следващата — най-близката „от дата“ след месеца.
export function salaryNext(rows: SalaryRow[], end: string): SalaryRow | null {
  const l = salaryLive(rows).filter((r) => r.valid_from > end);
  return l.length ? l.filter((r) => r.valid_from === l[0].valid_from).pop()! : null;
}
// „Корекции през годината“: РАЗЛИЧНИТЕ дати на потвърдените, без първата при назначаването (поправка със същата дата не се брои).
export function salaryCorrections(rows: SalaryRow[], year: string): number {
  const ds = Array.from(new Set(rows.filter((r) => r.status === "confirmed").map((r) => r.valid_from))).sort().slice(1);
  return ds.filter((d) => d.slice(0, 4) === year).length;
}
// Повторен опит за предложението (решение 27.12): само който е създал човека, до 24 ч. и докато няма ред за заплата.
export function canSalaryPropose(acc: Access, s: Staff, rows: SalaryRow[], nowS: number): boolean {
  const at = Date.parse(String(s.created_at || "")) / 1000;
  return (acc.kind === "manager" || acc.kind === "regional") && canEdit(acc, s.store_name) && !rows.length &&
    String(s.created_by || "").toLowerCase() === acc.email && nowS - at <= SALARY_RETRY_SECONDS;
}
const saudit = (repo: Repo, acc: Access, event: string, store: string, details: unknown) =>
  repo.gAudit(gEntry(acc, event, store, null, true, details, null)).catch(() => {});   // САМО grafik_audit — audit_log се чете с публичния ключ
async function salaryWrite(repo: Repo, acc: Access, s: Staff, v: { amount: number; min_wage: boolean; valid_from: string; note: string | null }, nowS: number, was: SalaryRow | null): Promise<SalaryRow> {
  const status = acc.canAdmin ? "confirmed" as const : "proposal" as const;
  const row = (await repo.salaryAdd([{ staff_id: s.id, ...v, status, set_by: acc.email, set_at: new Date(nowS * 1000).toISOString() }]))[0];
  await saudit(repo, acc, acc.canAdmin ? "grafik_salary_set" : "grafik_salary_propose", s.store_name,
    { staff_id: s.id, ...v, status, was: was ? { amount: was.amount, valid_from: was.valid_from, status: was.status } : null });
  return row;
}
// ── Бонуси по месец (решения на Тенчо 24 и 27.12.2026, сесия grafik-bonusi-etap-2) ──────────────────────
// Предлагат управителят и регионалният (обект с право на запис) — до срока; решава и начислява САМО admin, без срок. Виждат —
// както заплатата (canSalaryRead). Сумите излизат само от bonus_list и report_people; одитът — само в grafik_audit.
export const BONUS_DAY = 6;
// app_settings.grafik_bonus_deadline_day: цяло число 1–28; липсва / повреден → 6.
export function bonusDay(v: string | null): number {
  const t = String(v ?? "").trim(), n = /^\d{1,2}$/.test(t) ? +t : 0;
  return n >= 1 && n <= 28 ? n : BONUS_DAY;
}
// Последният ден за предложения за месеца (ГГГГ-ММ-01): числото от настройката на СЛЕДВАЩИЯ месец, включително.
export function bonusDeadline(start: string, day: number): string {
  const y = +start.slice(0, 4), m = +start.slice(5, 7), p = (n: number) => (n < 10 ? "0" : "") + n;
  return (m === 12 ? y + 1 : y) + "-" + p(m === 12 ? 1 : m + 1) + "-" + p(day);
}
export function bonusOpen(start: string, day: number, nowS: number): boolean { return sofiaToday(nowS) <= bonusDeadline(start, day); }
export function canBonusPropose(acc: Access, store: string): boolean {
  return (acc.kind === "manager" || acc.kind === "regional") && canEdit(acc, store);
}
// Сборът — в центове, за да не се трупа грешка от закръгляне. Отказаните и оттеглените не влизат никъде.
export function bonusTotals(rows: BonusRow[]): { sum: number; pending: number; reason: string } {
  const add = (l: BonusRow[]) => l.reduce((t, r) => t + Math.round(+r.amount * 100), 0) / 100;
  const paid = rows.filter((r) => r.status === "accepted" || r.status === "granted"), wait = rows.filter((r) => r.status === "proposed");
  return { sum: add(paid), pending: add(wait), reason: paid.map((r) => r.reason).concat(wait.map((r) => "чака: " + r.reason)).join("; ") };
}
function bonusText(v: unknown, reason: string, msg: string): string {
  const t = typeof v === "string" ? v.trim() : "";
  if (!t || t.length > 500) throw new HttpError(400, reason, msg);
  return t;
}
const lateMsg = (day: number) => "Срокът за предложения е до " + day + "-то число на следващия месец — вече е минал.";
const bonusAudit = (repo: Repo, acc: Access, event: string, store: string, r: BonusRow, was?: BonusStatus) =>
  repo.gAudit(gEntry(acc, event, store, r.month.slice(0, 7), true, { bonus_id: r.id, staff_id: r.staff_id, amount: +r.amount, reason: r.reason, status: r.status,
    ...(was ? { was } : {}), ...(r.decide_note ? { note: r.decide_note } : {}) }, null)).catch(() => {});   // САМО grafik_audit
async function needStore(repo: Repo, acc: Access, v: unknown, mode: "read" | "edit"): Promise<string> {
  if (typeof v !== "string" || !v) throw new HttpError(400, "bad_request", "Липсва обект.");
  const names = await repo.storeNames();
  if (names.indexOf(v) < 0) throw new HttpError(400, "bad_request", "Няма такъв обект.");
  if (mode === "read" ? !canRead(acc, v) : !canEdit(acc, v)) {
    throw new HttpError(403, mode === "read" ? "forbidden_store" : "readonly",
      mode === "read" ? "Нямате достъп до графика на този обект." : "Нямате права да променяте графика на този обект.");
  }
  return v;
}
function needMonth(v: unknown) {
  const m = parseMonth(v);
  if (!m) throw new HttpError(400, "bad_request", "Невалиден месец (очаква се ГГГГ-ММ).");
  return m;
}
// Промените — в audit_log (както досега) И в grafik_audit (етап В: целият одит на графика на едно
// място, без права за anon). Месецът — от details.month („ГГГГ-ММ-01“ → „ГГГГ-ММ“).
const audit = (repo: Repo, acc: Access, event: string, store: string | null, details: unknown) => {
  const m = isObj(details) && typeof details.month === "string" ? details.month.slice(0, 7) : null;
  return Promise.all([
    repo.audit({ event, user_email: acc.email, user_role: acc.role, store_name: store, details }).catch(() => {}),
    repo.gAudit(gEntry(acc, event, store, m, true, details, null)).catch(() => {}),
  ]);
};

// ── Смени и букви (т.4, решение на Тенчо 02.12.2026, модел А) ──────────────────────────────
// Пишат admin и ТРЗ (общо и по магазин); регионалният и „гледа“ само четат. Кодът на ТРЗ (Д4/З, 10 ч.,
// 08:00–19:00) не се променя след като е записан — нова стойност = нов ред с „валиден от“; на стария се
// слага „валиден до“. Иначе минали месеци сменят смисъла си.
export const SHIFT_KINDS = ["work", "absence", "trip"] as const;
export const DAY_KINDS = ["Л", "З1", "З2", "Н"] as const;
// Т.3 (Станислава, 03.12.2026): и вариант с наклонена черта — „ЗД/1“ (до 2 знака след нея).
export const LETTER_RE = /^[А-ЯA-Z][А-ЯA-Z0-9]{0,3}(?:\/[А-ЯA-Z0-9]{1,2})?$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const canShiftsWrite = (acc: Access) => acc.canAdmin || acc.kind === "trz";
export const canShiftsRead = (acc: Access) => canShiftsWrite(acc) || acc.kind === "regional" || acc.kind === "view";

// ── Режим по обекти (ВТР чл. 18, решение на Тенчо 22.12.2026) ─────────────────────────────────
// Картата „📅 Режим по обекти“ в „🕐 Смени и букви“: четат тези, които виждат „Смени и букви“; пишат admin и ТРЗ.
// Дружество, ВТР и подразбирането — както в resolveSetup (същата функция, без кодовете и буквите).
export const REGIME_MAX_MONTHS = 12;
type RegimeCtx = { sc: SetupRaw["storeCompany"]; companies: SetupRaw["companies"]; terms: SetupRaw["terms"]; seasons: SetupRaw["seasons"]; regimes: RegimeRow[] };
async function regimeCtx(repo: Repo, from: string, to: string): Promise<RegimeCtx> {
  const [sc, companies, terms, seasons, regimes] = await Promise.all([repo.adminList("grafik_store_company"), repo.adminList("companies"),
    repo.adminList("grafik_company_terms"), repo.listSeasons(), repo.listRegimes(from, to)]);
  return { sc: sc as SetupRaw["storeCompany"], companies: companies as SetupRaw["companies"], terms: terms as SetupRaw["terms"], seasons, regimes };
}
export function regimeCell(ctx: RegimeCtx, store: string, m: { start: string; end: string }) {
  const raw: SetupRaw = { storeCompany: ctx.sc.filter((r) => r.store_name === store), companies: ctx.companies, terms: ctx.terms, codes: [], seasons: ctx.seasons,
    letterMap: [], extraDays: [], regimes: ctx.regimes.filter((r) => r.store_name === store) };
  const st = resolveSetup(raw, m.start, m.end), rs = regimeSeason(raw, st.vtr_id, m.start);
  return { season: st.season, label: st.season_label, source: st.season_source, basis: st.season_basis, default: rs.def,
    company_id: st.company ? st.company.id : null, company: st.company ? st.company.name : null,
    // Режимите за сезона на месеца с имената им (списъкът в екрана; само те се записват).
    allowed: rs.allowed, labels: rs.allowed.map((k) => ({ code: k, label: rs.label(k) })) };
}
function regimeStores(v: unknown, known: string[]): string[] {
  if (!Array.isArray(v) || !v.length || v.length > 60 || v.some((x) => typeof x !== "string" || !x)) throw new HttpError(400, "bad_request", "Избери поне един обект.");
  const out = Array.from(new Set(v as string[]));
  const bad = out.filter((x) => known.indexOf(x) < 0);
  if (bad.length) throw new HttpError(400, "bad_store", "Непознат обект: " + bad.join(", ") + ".");
  return out;
}
const regimeFiledRows = async (repo: Repo, start: string, stores: string[]) => (await repo.listMonths(start, stores)).filter((r) => isFiled(r));
const regimeFiled = async (repo: Repo, start: string, stores: string[]) => (await regimeFiledRows(repo, start, stores)).map((r) => r.store_name).sort();
const halfStep = (v: unknown, max: number) => typeof v === "number" && isFinite(v) && v > 0 && v <= max && v * 2 === Math.trunc(v * 2);
function optDate(v: unknown, what: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !DATE_RE.test(v) || new Date(v + "T00:00:00Z").toISOString().slice(0, 10) !== v) throw new HttpError(400, "bad_request", "Невалидна дата: " + what + ".");
  return v;
}
function optTimes(a: unknown, b: unknown): [string | null, string | null] {
  const none = (v: unknown) => v === null || v === undefined || v === "";
  if (none(a) && none(b)) return [null, null];
  if (none(a) || none(b)) throw new HttpError(400, "bad_request", "Часът „от“ и „до“ — и двата или нито един.");
  if (!TIME_RE.test(String(a)) || !TIME_RE.test(String(b))) throw new HttpError(400, "bad_request", "Часът е във вида ЧЧ:ММ.");
  return [String(a), String(b)];
}
const seasonOf = (dk: string) => dk.charAt(0); // З1 / З2 → З (сезонът на кода), Л → Л, Н → Н

// Проверката на ред буква → код спрямо кода на ТРЗ. Връща текста на грешката или null.
// Тук е „ЛД 11 ч. през зимата не се позволява“ (решение 02.12.2026): вътрешните часове не надхвърлят
// часовете на кода, а 11-часовият код (Д4/Л) е само за лятото — докато ТРЗ не даде зимен код.
// Кодът е за друг сезон от вида ден (неделя — без сезон). Т.4 (02.12.2026): такъв ред на магазин се записва
// само като изключение „извън сезона“ (admin, с причина) — виж letter_save; екранът го смята по същото правило.
export const SEASON_NAMES: Record<string, string> = { "З1": "Зима 1", "З2": "Зима 2", "Л": "Лято" };
// Т.3 (решение на Тенчо 03.12.2026): буква без ред за сезона на месеца (ЗД/1 — само Зима 1) — отказ. ОТМЕНЕНО 16.12.2026
// (решение на Тенчо, сесия grafik-raboten-dopalnenia): такава буква се приема в мрежата (save_rows) и в „Промени“ / „Днес“
// (checkChange) като всяка друга; в официалния — обикновената смяна по договора (браузърът). Функцията остава (извикванията),
// но винаги връща null — както grLetterSeasonMsg в grafik.js.
export function letterSeasonMsg(_setup: { season: string | null; season_label?: string | null; letter_map: { letter: string; day_kind: string }[] }, _v: string): string | null {
  return null;
}
export function offSeason(dayKind: string, code: { seasons: string[] | null } | null): boolean {
  return !!code && !!code.seasons && code.seasons.length > 0 && dayKind !== "Н" && code.seasons.indexOf(seasonOf(dayKind)) < 0;
}
export const OFF_SEASON_REASON_MIN = 5;
export function letterRowError(r: { day_kind: string; hours_per_day: number | null; internal_hours: number | null; code: string },
  code: { hours: number | string | null; kind: string; seasons: string[] | null } | null, requireHours: boolean, allowOffSeason = false): string | null {
  if (!code) return "Кодът „" + r.code + "“ го няма за това ВТР към датата.";
  if (!allowOffSeason && offSeason(r.day_kind, code)) {
    return "Кодът „" + r.code + "“ е само за сезон " + code.seasons!.join(", ") + " — не и за „" + r.day_kind + "“.";
  }
  const ch = code.hours === null || code.hours === undefined ? null : +code.hours;
  if (requireHours && code.kind === "work" && r.internal_hours === null) return "Вътрешните часове са задължителни за работна буква.";
  if (code.kind === "absence" && r.internal_hours !== null) return "Отсъствие няма вътрешни часове (смята се по договора).";
  // Вътрешните часове МОГАТ да са повече от часовете на кода (решение на Тенчо 09.12.2026: ЛД = 11 ч. в графика,
  // официално Д5/З 10,5 ч.) — графикът брои вътрешните, ТРЗ — кода. Границата 0,5–12 е в letter_save.
  if (r.hours_per_day !== null && code.kind === "work" && ch !== null && ch > r.hours_per_day) {
    return "Кодът „" + r.code + "“ (" + ch + " ч.) е по-дълъг от договора (" + r.hours_per_day + " ч.).";
  }
  return null;
}

async function dispatch(repo: Repo, acc: Access, b: Record<string, unknown>, unlocked = true, nowS = Math.floor(Date.now() / 1000)): Promise<Record<string, unknown>> {
  if (b.action === "doc_summary") return await docSummaryAll(repo, acc, b);   // преди docAccess: обхватът е на „Обекти“
  if (typeof b.action === "string" && b.action.indexOf("doc_") === 0) acc = docAccess(acc);
  if (typeof b.action === "string" && b.action.indexOf("sdoc_") === 0) return await sdocDispatch(repo, docAccess(acc), b);
  switch (b.action) {
    case "me": {
      // Без отключен ПИН: видът и състоянието на ПИН-а (за таба и екрана), но не и обектите.
      const pin = await repo.pinGet(acc.uid!);
      const base = {
        kind: acc.kind, email: acc.email, name: acc.name, can_admin: acc.canAdmin, can_reopen: acc.canReopen, can_approve: canApprove(acc),
        can_approve_regional: canApproveRegional(acc),
        can_reset_pin: !!acc.canResetPin, unlocked,
        pin: { state: pinStateOf(pin, nowS), locked_until: pin && pin.locked_until && Date.parse(pin.locked_until) / 1000 > nowS ? pin.locked_until : null },
      };
      if (!unlocked) return { ...base, stores: [] };
      const names = await repo.storeNames();
      const visible = acc.readAll ? names : names.filter((n) => acc.read.indexOf(n) >= 0);
      // Пакет 1, т.8: in_scope — обектът има дружество за текущия месец (scopeStores, както „Обекти“). „Централен
      // офис“ (без дружество) остава видим, но браузърът не го предлага за избор и не го отваря по подразбиране.
      // 26.12.2026: логистичните складове (ТЦД 2, дружество без ВТР) са в избора; „Подай“ при тях е спрян (submit).
      const sc = await scopeStores(repo, visible, sofiaMonthStart(nowS));
      return { ...base, stores: visible.map((n) => ({ name: n, can_edit: canEdit(acc, n), in_scope: !!(sc.company[n] || sc.noVtr[n]) })) };
    }

    // ── Етап В: печат / файл (браузърът казва какво), одит — кой и за кой обект.
    case "log": {
      const ev = typeof b.what === "string" ? LOG_WHAT[b.what] : undefined;
      if (!ev) throw new HttpError(400, "bad_request", "Непознато действие за одита.");
      // Обобщението (пакет 1, т.2) е за всички видими обекти — без обект; всичко друго — за един обект.
      const store = ev === "grafik_export_summary" && (b.store === undefined || b.store === null) ? null : await needStore(repo, acc, b.store, "read");
      const month = monthKey(b.month);
      await repo.gAudit(gEntry(acc, ev, store, month, true, null, [acc.email, ev, store || "", month || "", Math.floor(nowS / DEDUP_SECONDS)].join("|"))).catch(() => {});
      return {};
    }

    case "audit_list": {
      // „📜 Кой отваря“ — само admin (роля „редакция“). Последните N дни (по подразбиране 30, до 90).
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const days = typeof b.days === "number" && Number.isInteger(b.days) && b.days >= 1 && b.days <= 90 ? b.days : 30;
      const email = typeof b.email === "string" && b.email.trim() ? b.email.trim().toLowerCase().slice(0, 200) : null;
      const store = typeof b.store === "string" && b.store.trim() ? b.store.trim().slice(0, 100) : null;
      const since = new Date((nowS - days * 86400) * 1000).toISOString();
      return { days, rows: await repo.auditList({ since, email, store, limit: 1000 }) };
    }

    case "load_month": {
      // v11 (11.11.2026): заявките към базата — на три нива вместо осем (обект + месец + персонал +
      // настройка + предишният месец едновременно, после двата списъка с редове едновременно).
      // needStore се чака първи (отказът е 403 / 400, не грешка на данните); данните текат успоредно.
      const m = needMonth(b.month);
      if (typeof b.store !== "string" || !b.store) throw new HttpError(400, "bad_request", "Липсва обект.");
      const wantPrev = b.prev === true;
      const pmP = parseMonth(m.prev)!;
      const storeP = needStore(repo, acc, b.store, "read");
      const dataP = Promise.all([
        repo.getMonth(b.store, m.start), repo.listStaff(b.store), repo.setupRaw(b.store),
        wantPrev ? repo.getMonth(b.store, pmP.start) : Promise.resolve(null),
      ]);
      dataP.catch(() => {});                       // откаже ли needStore — неговата грешка, не тази
      const store = await storeP;                   // правата / обектът — първи, данните вече текат
      const [month, staff, raw, pm] = await dataP;
      // ТРЗ виждат само подадени месеци — черновата за тях не съществува (и за предишния).
      // Върнат в чернова → последното подаване (lastSubmittedView), не текущата чернова.
      if (acc.kind === "trz" && !hasSubmission(month)) {
        throw new HttpError(404, "not_submitted", "Графикът за този месец още не е подаден.");
      }
      const pmSeen = !!pm && (acc.kind !== "trz" || hasSubmission(pm));
      const view = acc.kind === "trz" && month ? lastSubmittedView(month) : null;
      const pView = acc.kind === "trz" && pmSeen ? lastSubmittedView(pm!) : null;
      const reo = reopenedOf(month);
      // Незаписана корекция: ТРЗ виждат одобрения график с буквите му.
      const corr = corrOf(month), corrHid = !!corr && acc.kind === "trz";
      const [rows0, pRows0] = await Promise.all([
        view ? Promise.resolve(view.rows) : month ? repo.listRows(month.id) : Promise.resolve([] as RowRec[]),
        pView ? Promise.resolve(pView.rows) : pmSeen ? repo.listRows(pm!.id) : Promise.resolve([] as RowRec[]),
      ]);
      const rows = corrHid ? baseRows(month!, rows0) : rows0, pRows = acc.kind === "trz" && corrOf(pm) ? baseRows(pm!, pRows0) : pRows0;
      // Пазената снимка на върнатия месец е само за ТРЗ — останалите виждат черновата както досега.
      const monthRow = view ? view.month_row : (reo ? { ...month!, snapshot: null } : month);
      const pmRow = pView ? pView.month_row : (pm && reopenedOf(pm) ? { ...pm, snapshot: null } : pm);
      const setup = resolveSetup(raw, m.start, m.end, seasonPin(view ? view.month_row : month));
      const official = await officialOf(repo, acc, store, m, staff, view ? view.month_row : month, nowS);
      // Поправките на ТРЗ (18.12.2026) — на всички, които виждат подадения месец (управителят и регионалният — само
      // маркировката, т.6); черновата — без (там снимката не се показва). Имената — за подсказката „кой“.
      const [fixes, workFixes] = await Promise.all([
        month && (view || isFiled(month)) ? repo.listFixes([month.id]) : Promise.resolve([] as FixRow[]),
        month && isFiled(month) ? workFixList(repo, month, corr ? baseRows(month, rows0) : rows) : Promise.resolve([]),
      ]);
      const removed = await fixesRemovedOf(repo, acc, store, m, view ? view.month_row : month, fixes);
      const gFix = official ? (official.guests as { fixes?: FixRow[] }[]).flatMap((g) => g.fixes || []) : [];
      const fixEmails = Array.from(new Set([...fixes, ...gFix, ...(removed ? removed.rows : [])].flatMap((f) => [f.created_by, f.updated_by]).filter((e): e is string => typeof e === "string" && !!e).map((e) => e.toLowerCase())));
      const fixNames = fixEmails.length ? await repo.userNames(fixEmails) : {};
      return {
        ...(official ? { official } : {}),
        fixes, fix_names: fixNames,
        can_fix: canFixMonth(acc, month),
        ...(removed ? { fixes_removed: removed } : {}),              // 23.12.2026: лентата — само ТРЗ и admin
        ...(canEdit(acc, store) && pendingFixes(month, fixes).length ? { fixes_pending: true } : {}),
        // 23.12.2026: корекция в работния след подаването — същите права като за черновата (save_rows с work_fix).
        can_work_fix: canEdit(acc, store) && isFiled(month) && !corr, work_fixes: workFixes,
        can_correct: canCorrect(acc, store, m, month, sofiaToday(nowS)),
        correction: corr ? corrView(acc, store, m, month!, sofiaToday(nowS)) : null,
        store, month: m.start, days: m.days, can_edit: canEdit(acc, store) && (!month || month.status === "draft"),
        state: monthState(acc, month),                               // 23.12.2026 — срещу month_stamp
        can_reopen: acc.canReopen && canEdit(acc, store) && canReturn(acc, store, month),
        // Две одобрения (16.12.2026): „✔ Одобри работния“ — регионален / admin на подаден (стъпка 1);
        // „✔ Одобри официалния“ — ТРЗ / admin на одобрен от регионалния (стъпка 2); „↩ Върни с коментар“ — canReturn.
        can_approve_regional: canApproveRegionalMonth(acc, store, month),
        can_approve: canApproveMonth(acc, month),
        can_return: canReturn(acc, store, month),
        status: view ? "submitted" : month ? month.status : "draft", month_row: noCorr(monthRow), staff: view && view.staff ? liveDates(view.staff, staff) : staff, rows, setup,
        reopened: reo ? { at: reo.at, by_name: reo.by_name, comment: reo.comment || null } : null,
        // Ритъмът от предходния месец — както досега: само за тези, които редактират (не ТРЗ).
        prev_rows: wantPrev && acc.kind !== "trz" ? pRows : [],
        // Предишният месец за ВТР чл. 19 през границата (първата седмица) — вместо втора заявка
        // load_month от браузъра. null — няма го или (ТРЗ) не е подаден.
        ...(wantPrev ? { prev_month: pmSeen ? { month_row: noCorr(pmRow), rows: pRows, setup: resolveSetup(raw, pmP.start, pmP.end, seasonPin(pmRow)) } : null } : {}),
      };
    }

    // 23.12.2026: „има ли промяна“ — браузърът пита на всеки 60 сек. Със store: версиите на редовете и състоянието на
    // месеца; без store („🏬 Обекти“): само състоянията на видимите обекти. Само четене, без одит и без буквите.
    case "month_stamp": {
      const m = needMonth(b.month);
      if (b.store === undefined || b.store === null) {
        const names = await repo.storeNames();
        const visible = acc.readAll ? names : names.filter((n) => acc.read.indexOf(n) >= 0);
        const list = await repo.monthStates(m.start, visible);
        return { month: m.start, stores: list.map((r) => ({ store: r.store_name, state: monthState(acc, r), status: r.status, correction_state: r.correction_state || null, by_name: acc.kind === "trz" && monthState(acc, r) === "draft||||" ? null : stateBy(r) })) };
      }
      const store = await needStore(repo, acc, b.store, "read");
      const mo = (await repo.monthStates(m.start, [store]))[0] || null;
      // ТРЗ не вижда черновата — нито кога и от кого се пише (load_month: 404 / последното подаване).
      const vers = mo && acc.kind !== "trz" ? await repo.rowVersions(mo.id) : [];
      const who = await repo.userNames(Array.from(new Set(vers.map((r) => (r.updated_by || "").toLowerCase()).filter(Boolean))));
      const state = monthState(acc, mo);
      return {
        store, month: m.start, state, status: mo ? mo.status : "draft", correction_state: mo ? mo.correction_state || null : null, state_by: acc.kind === "trz" && state === "draft||||" ? null : stateBy(mo),
        rows: vers.map((r) => { const e = (r.updated_by || "").toLowerCase(); return { staff_id: r.staff_id, updated_at: r.updated_at, by_name: who[e] || e || null }; }),
      };
    }

    case "staff_list": {
      const store = await needStore(repo, acc, b.store, "read");
      const staff = await repo.listStaff(store);
      // 27.12.2026 (решение на Тенчо): ТРЗ — „👥 Персонал“ само за четене, за всеки обект (и без подаден график); без бележката.
      if (acc.kind === "trz") {
        const raw = await repo.setupRaw(store);
        return { store, staff: staff.map(({ note: _n, ...x }) => x), sectors: storeSectors(raw.sectors || [], raw.sectorStore || []) };
      }
      return { store, staff };
    }

    // ── Заплата (27.12.2026): права — canSalaryRead; сменя и потвърждава само admin.
    case "salary_list": {
      const store = await needStore(repo, acc, b.store, "read");
      if (!canSalaryRead(acc, store)) throw new HttpError(403, "forbidden", "Заплатите виждат управителят и регионалният на обекта, ТРЗ и admin.");
      // 27.12.2026 (решение на Тенчо): заплатата е валидната за ИЗБРАНИЯ месец; без month (отворен стар екран) — текущият.
      const m = needMonth(b.month === undefined ? sofiaToday(nowS).slice(0, 7) : b.month), year = m.start.slice(0, 4);
      const staff = await repo.listStaff(store);
      const all = await repo.salaryGet(staff.map((x) => x.id));
      const who = all.length ? await repo.userNames(Array.from(new Set(all.map((r) => r.set_by.toLowerCase())))) : {};
      const slim = (r: SalaryRow | null) => r ? { amount: +r.amount, valid_from: r.valid_from, min_wage: r.min_wage, status: r.status, note: r.note,
        set_by: who[r.set_by.toLowerCase()] || r.set_by, set_at: r.set_at } : null;
      return { store, month: m.start, year, can_set: acc.canAdmin, staff: staff.map((x) => {
        const rows = all.filter((r) => r.staff_id === x.id);
        return { id: x.id, current: slim(salaryAt(rows, m.end)), next: slim(salaryNext(rows, m.end)), corrections: salaryCorrections(rows, year),
          can_propose: canSalaryPropose(acc, x, rows, nowS), history: rows.map(slim).reverse() };
      }) };
    }

    // salary_set — admin (нова сума или „✔ Потвърди“); salary_propose — повторен опит за предложението.
    case "salary_set":
    case "salary_propose": {
      const set = b.action === "salary_set";
      if (set && !acc.canAdmin) throw new HttpError(403, "forbidden", "Заплатата сменя и потвърждава само admin.");
      const cur = (await repo.getStaff([uuid(b.staff_id, "staff_id")]))[0];
      if (!cur || !canEdit(acc, cur.store_name)) throw new HttpError(404, "not_found", "Няма такъв служител.");
      const rows = await repo.salaryGet([cur.id]);
      if (!set && !canSalaryPropose(acc, cur, rows, nowS)) {
        throw new HttpError(403, "forbidden", "Предложение за заплата се дава само при „➕ Нов служител“ — после я сменя само admin.");
      }
      const note = b.note === undefined || b.note === null ? null : typeof b.note === "string" ? b.note.trim().slice(0, 500) || null : "";
      if (note === "") throw new HttpError(400, "bad_request", "Невалидна бележка.");
      const amount = salaryAmount(b.amount), min_wage = salaryMin(b.min_wage);
      const valid_from = set ? salaryDate(b.valid_from) : cur.hired_on ? salaryDate(cur.hired_on) : sofiaMonthStart(nowS);
      const row = await salaryWrite(repo, acc, cur, { amount, min_wage, valid_from, note }, nowS, salaryLive(rows).pop() || null);
      return { salary: { amount: +row.amount, valid_from: row.valid_from, status: row.status } };
    }

    // ── Бонуси (27.12.2026): права — canSalaryRead / canBonusPropose / canAdmin; срокът — bonusOpen.
    case "bonus_list": {
      const store = await needStore(repo, acc, b.store, "read");
      if (!canSalaryRead(acc, store)) throw new HttpError(403, "forbidden", "Бонусите виждат управителят и регионалният на обекта, ТРЗ и admin.");
      const m = needMonth(b.month), staff = await repo.listStaff(store), here = new Set(staff.map((x) => x.id));
      const [rows0, dv] = await Promise.all([repo.bonusMonth(m.start), repo.bonusDay()]);
      const rows = rows0.filter((r) => here.has(r.staff_id)), day = bonusDay(dv), open = bonusOpen(m.start, day, nowS), future = m.start > sofiaMonthStart(nowS);
      const mails = Array.from(new Set(rows.flatMap((r) => [r.proposed_by, r.decided_by]).filter(Boolean).map((e) => e!.toLowerCase())));
      const who = mails.length ? await repo.userNames(mails) : {}, nm = (e: string | null) => e ? who[e.toLowerCase()] || e : null;
      const mine = canBonusPropose(acc, store);
      return { store, month: m.start, day, open, future, can_decide: acc.canAdmin, can_propose: mine, staff: staff.map((x) => {
        const l = rows.filter((r) => r.staff_id === x.id), t = bonusTotals(l);
        return { id: x.id, sum: t.sum, pending: t.pending, in_month: staffInMonth(x, m.start, m.end), items: l.map((r) => ({ id: r.id, amount: +r.amount, reason: r.reason, status: r.status,
          proposed_by: nm(r.proposed_by), proposed_at: r.proposed_at, decided_by: nm(r.decided_by), decided_at: r.decided_at, decide_note: r.decide_note,
          can_withdraw: mine && open && r.status === "proposed" && String(r.proposed_by || "").toLowerCase() === acc.email })) };
      }) };
    }

    // bonus_propose — управител / регионален, до срока; bonus_grant — admin, направо начислен, без срок.
    case "bonus_propose":
    case "bonus_grant": {
      const grant = b.action === "bonus_grant";
      if (grant ? !acc.canAdmin : acc.kind !== "manager" && acc.kind !== "regional") {
        throw new HttpError(403, "forbidden", grant ? "Бонус начислява само admin." : "Бонус предлагат управителят и регионалният на обекта.");
      }
      const cur = (await repo.getStaff([uuid(b.staff_id, "staff_id")]))[0];
      if (!cur || !canEdit(acc, cur.store_name)) throw new HttpError(404, "not_found", "Няма такъв служител.");
      const m = needMonth(b.month);
      if (m.start > sofiaMonthStart(nowS)) throw new HttpError(400, "bonus_future", "Месецът още не е започнал.");
      if (!grant) {
        const day = bonusDay(await repo.bonusDay());
        if (!bonusOpen(m.start, day, nowS)) throw new HttpError(403, "bonus_late", lateMsg(day));
      }
      if (!staffInMonth(cur, m.start, m.end)) throw new HttpError(400, "bonus_not_in_month", "Служителят не е в обекта през този месец.");
      let amount: number;
      try { amount = salaryAmount(b.amount); } catch (_) { throw new HttpError(400, "bonus_amount", "Бонусът е число над 0, с до 2 знака след запетаята."); }
      const reason = bonusText(b.reason, "bonus_reason", "Основанието е задължително (до 500 знака).");
      const at = new Date(nowS * 1000).toISOString(), none = { proposed_by: null, proposed_at: null, decided_by: null, decided_at: null, decide_note: null };
      const row = await repo.bonusAdd({ staff_id: cur.id, month: m.start, amount, reason, ...none,
        ...(grant ? { status: "granted" as const, decided_by: acc.email, decided_at: at } : { status: "proposed" as const, proposed_by: acc.email, proposed_at: at }) });
      await bonusAudit(repo, acc, grant ? "grafik_bonus_grant" : "grafik_bonus_propose", cur.store_name, row);
      return { bonus: { id: row.id, status: row.status } };
    }

    // bonus_withdraw — предложилият, докато чака и до срока; bonus_decide — admin: accept (чакащо) / reject (чакащо, прието или
    // начислено — така се поправя грешна сума), с причина. Статусът се сменя само ако още е същият — иначе 409.
    case "bonus_withdraw":
    case "bonus_decide": {
      const dec = b.action === "bonus_decide";
      if (dec && !acc.canAdmin) throw new HttpError(403, "forbidden", "Бонусите приема и отказва само admin.");
      const cur = await repo.bonusById(uuid(b.id, "id")), s = cur ? (await repo.getStaff([cur.staff_id]))[0] : null;
      if (!cur || !s || !canEdit(acc, s.store_name)) throw new HttpError(404, "not_found", "Няма такъв бонус.");
      const gone = () => new HttpError(409, "bonus_changed", "Бонусът вече е с друг статус — отвори списъка наново.");
      let status: BonusStatus = "withdrawn", note: string | null = null;
      if (dec) {
        if (b.decision !== "accept" && b.decision !== "reject") throw new HttpError(400, "bad_request", "Решението е „приеми“ или „откажи“.");
        status = b.decision === "accept" ? "accepted" : "rejected";
        if (status === "rejected") note = bonusText(b.note, "bonus_note", "Причината за отказа е задължителна (до 500 знака).");
        if (!(cur.status === "proposed" || (status === "rejected" && (cur.status === "accepted" || cur.status === "granted")))) throw gone();
      } else {
        if (String(cur.proposed_by || "").toLowerCase() !== acc.email) throw new HttpError(403, "forbidden", "Предложение оттегля само този, който го е дал.");
        if (cur.status !== "proposed") throw gone();
        const day = bonusDay(await repo.bonusDay());
        if (!bonusOpen(cur.month, day, nowS)) throw new HttpError(403, "bonus_late", lateMsg(day));
      }
      const row = await repo.bonusUpdate(cur.id, cur.status, { status, decided_by: acc.email, decided_at: new Date(nowS * 1000).toISOString(), decide_note: note });
      if (!row) throw gone();
      await bonusAudit(repo, acc, !dec ? "grafik_bonus_withdraw" : status === "accepted" ? "grafik_bonus_accept" : "grafik_bonus_reject", s.store_name, row, cur.status);
      return { bonus: { id: row.id, status: row.status } };
    }

    case "staff_save": {
      // 29.12.2026 (решение на Тенчо): ТРЗ слага / маха САМО „Напуснал на“ на съществуващ служител; всичко друго — 403.
      const trzLeft = acc.kind === "trz";
      const store = await needStore(repo, acc, b.store, trzLeft ? "read" : "edit");
      const fields = pick(b.fields, STAFF_FIELDS);
      if (trzLeft) {
        if (b.id === undefined || b.id === null || (b.salary !== undefined && b.salary !== null) || Object.keys(fields).join() !== "left_on") {
          throw new HttpError(403, "readonly", "ТРЗ сменя само „Напуснал на“ — другите полета са за обекта, регионалния и admin.");
        }
        if (fields.left_on === "") fields.left_on = null;
        if (fields.left_on !== null && !(typeof fields.left_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fields.left_on) && !Number.isNaN(Date.parse(fields.left_on)) && shiftDate(fields.left_on, 0) === fields.left_on)) {
          throw new HttpError(400, "bad_request", "Невалидна дата „Напуснал на“.");
        }
      }
      // 27.12.2026: заплатата — само при „➕ Нов служител“; проверява се ПРЕДИ човекът да е записан.
      let sal: { amount: number; min_wage: boolean; valid_from: string; note: null } | null = null;
      if (b.salary !== undefined && b.salary !== null) {
        if (b.id !== undefined && b.id !== null) throw new HttpError(403, "forbidden", "Заплатата не се сменя оттук — сменя я само admin (✏️ до сумата).");
        if (!isObj(b.salary)) throw new HttpError(400, "bad_request", "Невалидна заплата.");
        sal = { amount: salaryAmount(b.salary.amount), min_wage: salaryMin(b.salary.min_wage),
          valid_from: fields.hired_on ? salaryDate(fields.hired_on) : sofiaMonthStart(nowS), note: null };
      }
      if (fields.position !== undefined && fields.position !== null && fields.position !== "") {
        const cp = b.id === undefined || b.id === null ? null : (await repo.getStaff([uuid(b.id, "id")]))[0] || null;
        await checkPosition(repo, fields.position, store, cp && typeof cp.position === "string" ? cp.position : null);
        if (typeof fields.position === "string") fields.position = fields.position.trim();
      }
      if (fields.sector_id !== undefined && fields.sector_id !== null) {
        const cs = b.id === undefined || b.id === null ? null : (await repo.getStaff([uuid(b.id, "id")]))[0] || null;
        await checkSector(repo, fields.sector_id, store, cs && typeof cs.sector_id === "string" ? cs.sector_id : null);
      }
      // „Само първа смяна“ (30.12.2026): който редактира персонала — управител, регионален, admin.
      if ("first_shift_only" in fields && typeof fields.first_shift_only !== "boolean") throw new HttpError(400, "bad_request", "first_shift_only трябва да е да / не.");
      // Т.6: отметката слага / маха САМО admin (canAdmin). Другите може да я пратят само непроменена
      // (формулярът я носи) — тогава отпада от записа; промяна → 403.
      if ("not_in_store_hours" in fields) {
        if (typeof fields.not_in_store_hours !== "boolean") throw new HttpError(400, "bad_request", "not_in_store_hours трябва да е да / не.");
        if (!acc.canAdmin) {
          const cur1 = b.id === undefined || b.id === null ? null : (await repo.getStaff([uuid(b.id, "id")]))[0] || null;
          if (fields.not_in_store_hours !== (cur1 ? cur1.not_in_store_hours === true : false)) {
            throw new HttpError(403, "forbidden", "„Не влиза в човекочасовете на обекта“ слага и маха само admin.");
          }
          delete fields.not_in_store_hours;
        }
      }
      // Т.3: майчинство — „до“ иска „от“, не преди него. При редакция липсващото поле е текущото.
      if ("maternity_from" in fields || "maternity_to" in fields) {
        const cur0 = b.id === undefined || b.id === null ? null : (await repo.getStaff([uuid(b.id, "id")]))[0] || null;
        const mf = "maternity_from" in fields ? (fields.maternity_from === "" ? null : fields.maternity_from) : cur0 ? cur0.maternity_from : null;
        const mt = "maternity_to" in fields ? (fields.maternity_to === "" ? null : fields.maternity_to) : cur0 ? cur0.maternity_to : null;
        const me = maternityError(mf, mt);
        if (me) throw new HttpError(400, "maternity", me);
        if ("maternity_from" in fields) fields.maternity_from = mf;
        if ("maternity_to" in fields) fields.maternity_to = mt;
      }
      // „Име в графика“ е уникално в обекта (бланката: Персонал!B — оцветява дубликата; 05.11.2026 — отказ).
      // Сравнява се без главни/малки букви и интервали в краищата; напусналите също се броят.
      // Двата реда на един човек с 2 договора (същият pair_id) може да са със същото име (Станислава, 07.12.2026).
      if (typeof fields.short_name === "string" && fields.short_name.trim()) {
        const nm = fields.short_name.trim().toLowerCase();
        const self = b.id === undefined || b.id === null ? null : String(b.id);
        const lst = await repo.listStaff(store), me0 = self ? lst.filter((x) => x.id === self)[0] : null;
        const pid0 = me0 && isPaired(me0) ? me0.pair_id : null;
        const dup = lst.filter((x) => x.id !== self && !(pid0 && x.pair_id === pid0) && String(x.short_name || "").trim().toLowerCase() === nm)[0];
        if (dup) throw new HttpError(409, "duplicate", "„" + fields.short_name.trim() + "“ вече е в графика на обекта" + (dup.left_on ? " (напуснал на " + dup.left_on + ")" : "") + " — сложи различно име в графика.");
      }
      if (b.id === undefined || b.id === null) {
        if (typeof fields.short_name !== "string" || !fields.short_name.trim() || typeof fields.full_name !== "string" || !fields.full_name.trim()) {
          throw new HttpError(400, "bad_request", "Име за графика и три имена са задължителни.");
        }
        const s = await repo.insertStaff({ ...fields, store_name: store, created_by: acc.email, updated_by: acc.email });
        await audit(repo, acc, "grafik_staff_create", store, { id: s.id, fields });
        if (!sal) return { staff: s };
        // Човекът вече е записан: падне ли заплатата, екранът го казва и дава „опитай пак“ (salary_propose / salary_set).
        try { await salaryWrite(repo, acc, s, sal, nowS, null); } catch (e) {
          console.log(JSON.stringify({ grafik_api: "salary_on_create_failed", reason: e instanceof HttpError ? e.reason : "error" }));
          return { staff: s, salary_error: true };
        }
        return { staff: s, salary_error: false };
      }
      const id = uuid(b.id, "id");
      const cur = (await repo.getStaff([id]))[0];
      if (!cur || cur.store_name !== store) throw new HttpError(404, "not_found", "Служителят не е от този обект.");
      if (trzLeft && fields.left_on && typeof cur.hired_on === "string" && (fields.left_on as string) < cur.hired_on) throw new HttpError(400, "bad_request", "Напуснал е преди назначаването.");
      // Т.5: при човек с 2 договора — сборът до 8 ч.; трите имена и „напуснал на“ важат и за другия ред.
      const mate = isPaired(cur) ? (await repo.listStaff(store)).filter((x) => x.id !== id && x.pair_id === cur.pair_id)[0] || null : null;
      if (mate && "hours_per_day" in fields) {
        const h = +(fields.hours_per_day as number), hm = +(mate.hours_per_day as number) || 0;
        if (!halfStep(h, PAIR_MAX_HOURS) || h + hm > PAIR_MAX_HOURS) {
          throw new HttpError(400, "pair_hours", "Човек с 2 договора: сборът на договорите е до " + PAIR_MAX_HOURS + " ч. (другият е " + hm + " ч.).");
        }
      }
      const s = await repo.updateStaff(id, { ...fields, updated_by: acc.email, updated_at: new Date().toISOString() });
      const share: Record<string, unknown> = {};
      for (const k of ["full_name", "left_on"]) if (k in fields) share[k] = fields[k];
      if (mate && Object.keys(share).length) await repo.updateStaff(mate.id, { ...share, updated_by: acc.email, updated_at: new Date().toISOString() });
      await audit(repo, acc, "grafik_staff_update", store, mate && Object.keys(share).length ? { id, fields, pair_mate: mate.id, shared: share } : { id, fields });
      return { staff: s };
    }

    // „Разрешено под нормата“ (решение на Тенчо 16.12.2026): слага / маха admin, ТРЗ и регионалният (своите обекти);
    // причината — задължителна, ≥ 5 знака (и при махане — тя остава в одита). При човек с 2 договора — и за двата реда.
    case "staff_under_norm": {
      const store = await needStore(repo, acc, b.store, "read");
      if (!canUnderNorm(acc, store)) throw new HttpError(403, "forbidden", "„Разрешено под нормата“ слагат и махат регионалният (за своите обекти), ТРЗ и admin.");
      if (typeof b.ok !== "boolean") throw new HttpError(400, "bad_request", "ok трябва да е да / не.");
      const reason = typeof b.reason === "string" ? b.reason.trim() : "";
      if (reason.length < UNDER_NORM_MIN) throw new HttpError(400, "under_norm_reason", "Напиши причина (поне " + UNDER_NORM_MIN + " знака).");
      const id = uuid(b.id, "id");
      const cur = (await repo.getStaff([id]))[0];
      if (!cur || cur.store_name !== store) throw new HttpError(404, "not_found", "Служителят не е от този обект.");
      const at = new Date().toISOString();
      const fields = { under_norm_ok: b.ok, under_norm_reason: b.ok ? reason : null, under_norm_set_by: acc.email, under_norm_set_at: at };
      const s = await repo.updateStaff(id, { ...fields, updated_by: acc.email, updated_at: at });
      const mate = isPaired(cur) ? (await repo.listStaff(store)).filter((x) => x.id !== id && x.pair_id === cur.pair_id)[0] || null : null;
      if (mate) await repo.updateStaff(mate.id, { ...fields, updated_by: acc.email, updated_at: at });
      await audit(repo, acc, "grafik_staff_under_norm", store, { id, ok: b.ok, reason, prev_ok: cur.under_norm_ok === true, prev_reason: cur.under_norm_reason ?? null, ...(mate ? { pair_mate: mate.id } : {}) });
      return { staff: s, mate: mate ? mate.id : null };
    }

    // Т.5: „➕ Втори договор“ — нов ред за същия човек (три имена, дата на назначаване, сектор — от първия),
    // своя длъжност по договор и часове; първият става сутрешният (част 1), новият — следобедният (част 2).
    case "staff_second": {
      const store = await needStore(repo, acc, b.store, "edit");
      const id = uuid(b.id, "id");
      const A = (await repo.getStaff([id]))[0];
      if (!A || A.store_name !== store) throw new HttpError(404, "not_found", "Служителят не е от този обект.");
      if (isPaired(A)) throw new HttpError(409, "paired", "Човекът вече е с 2 договора.");
      if (A.left_on) throw new HttpError(400, "pair_left", "Напуснал — без втори договор.");
      const f = isObj(b.fields) ? b.fields : {};
      const ha = b.hours_first === undefined || b.hours_first === null ? +(A.hours_per_day as number) || 8 : b.hours_first;
      const hb = f.hours_per_day;
      if (!halfStep(ha, PAIR_MAX_HOURS - 0.5) || !halfStep(hb, PAIR_MAX_HOURS - 0.5) || (ha as number) + (hb as number) > PAIR_MAX_HOURS) {
        throw new HttpError(400, "pair_hours", "Двата договора — всеки от 0,5 ч., сборът до " + PAIR_MAX_HOURS + " ч. (напр. 4 + 4).");
      }
      const title = typeof f.contract_title === "string" ? f.contract_title.trim() : "";
      if (!title) throw new HttpError(400, "bad_request", "Длъжността по втория договор е задължителна (във формата за ТРЗ човекът е на 2 реда — по длъжност).");
      const short = typeof f.short_name === "string" ? f.short_name.trim() : "";
      if (!short) throw new HttpError(400, "bad_request", "„Име в графика“ за втория ред е задължително (напр. „ИВАН (шофьор)“).");
      const all = await repo.listStaff(store);
      // Същото име като на първия договор — да (същият човек, 07.12.2026); на друг човек — не.
      const dup = all.filter((x) => x.id !== A.id && String(x.short_name || "").trim().toLowerCase() === short.toLowerCase())[0];
      if (dup) throw new HttpError(409, "duplicate", "„" + short + "“ вече е в графика на обекта — сложи различно име в графика.");
      const pid = crypto.randomUUID(), at = new Date().toISOString();
      const copy: Record<string, unknown> = {};
      for (const k of ["full_name", "hired_on", "sector", "sector_id", "position", "maternity_from", "maternity_to", "not_in_store_hours", "first_shift_only", "official_store", "under_norm_ok", "under_norm_reason", "under_norm_set_by", "under_norm_set_at"]) if (A[k] !== undefined && A[k] !== null) copy[k] = A[k];
      if (typeof f.position === "string" && f.position.trim()) {
        await checkPosition(repo, f.position, store, typeof A.position === "string" ? A.position : null);
        copy.position = f.position.trim();
      }
      const B = await repo.insertStaff({ ...copy, short_name: short, contract_title: title, hours_per_day: hb, sort_order: (+(A.sort_order as number) || 0),
        store_name: store, pair_id: pid, pair_part: 2, created_by: acc.email, updated_by: acc.email });
      const A2 = await repo.updateStaff(id, { pair_id: pid, pair_part: 1, hours_per_day: ha, updated_by: acc.email, updated_at: at });
      await audit(repo, acc, "grafik_staff_pair", store, { pair_id: pid, first: id, second: B.id, hours: [ha, hb], title });
      return { pair_id: pid, staff: [A2, B] };
    }
    // „Официално на обект“ (Станислава т.2, 03.12.2026): работният график е в обекта на човека, официалният
    // график / Excel за ТРЗ / присъствената — в official_store. Пишат admin и регионалният с право за работния
    // обект (решение на Тенчо 03.12.2026), не ръководителят. official_store: име на обект или null (същият).
    case "staff_official": {
      const store = await needStore(repo, acc, b.store, "edit");
      if (acc.kind !== "admin" && acc.kind !== "regional") throw new HttpError(403, "forbidden", "„Официално на обект“ задават admin и регионалният.");
      const id = uuid(b.id, "id");
      const cur = (await repo.getStaff([id]))[0];
      if (!cur || cur.store_name !== store) throw new HttpError(404, "not_found", "Служителят не е от този обект.");
      if (!("official_store" in cur)) throw new HttpError(409, "not_ready", "„Официално на обект“ още не е в базата (миграцията grafik_staff_official).");
      const v = b.official_store === undefined || b.official_store === null || b.official_store === "" ? null : b.official_store;
      if (v !== null) {
        if (typeof v !== "string") throw new HttpError(400, "bad_request", "official_store е име на обект или null.");
        if (v === store) throw new HttpError(400, "bad_request", "Официалният обект е различен от работния (празно — същият).");
        if ((await repo.storeNames()).indexOf(v) < 0) throw new HttpError(400, "bad_request", "Няма такъв обект: „" + v + "“.");
        const why = await officialCompanyError(repo, store, v, sofiaToday(nowS));
        if (why) throw new HttpError(400, "official_company", why);
      }
      const mate = isPaired(cur) ? (await repo.listStaff(store)).filter((x) => x.id !== id && x.pair_id === cur.pair_id)[0] || null : null;
      const at = new Date().toISOString();
      const s = await repo.updateStaff(id, { official_store: v, updated_by: acc.email, updated_at: at });
      if (mate) await repo.updateStaff(mate.id, { official_store: v, updated_by: acc.email, updated_at: at });   // т.5: двата договора — заедно
      await audit(repo, acc, "grafik_staff_official", store, { id, official_store: v, was: cur.official_store ?? null, ...(mate ? { pair_mate: mate.id } : {}) });
      return { staff: s, pair_mate: mate ? mate.id : null };
    }

    // ✂ Раздели: двата реда остават, без връзка (вторият става обикновен ред — буквите му се пишат на ръка).
    case "staff_unpair": {
      const store = await needStore(repo, acc, b.store, "edit");
      const id = uuid(b.id, "id");
      const cur = (await repo.getStaff([id]))[0];
      if (!cur || cur.store_name !== store) throw new HttpError(404, "not_found", "Служителят не е от този обект.");
      if (!isPaired(cur)) throw new HttpError(400, "bad_request", "Редът не е с 2 договора.");
      const both = (await repo.listStaff(store)).filter((x) => x.pair_id === cur.pair_id);
      // След разделянето двата реда са отделни служители — името трябва да е различно (уникално в обекта).
      const nms = both.map((x) => String(x.short_name || "").trim().toLowerCase());
      if (nms.length === 2 && nms[0] === nms[1]) throw new HttpError(409, "duplicate", "Двата договора са със същото „Име в графика“ („" + String(both[0].short_name || "").trim() + "“) — смени името на единия, после раздели.");
      const at = new Date().toISOString();
      for (const x of both) await repo.updateStaff(x.id, { pair_id: null, pair_part: null, updated_by: acc.email, updated_at: at });
      await audit(repo, acc, "grafik_staff_unpair", store, { pair_id: cur.pair_id, ids: both.map((x) => x.id) });
      return { ids: both.map((x) => x.id) };
    }

    case "staff_move": {
      if (acc.kind !== "admin") throw new HttpError(403, "forbidden", "Преместване между обекти — само admin.");
      const id = uuid(b.id, "id");
      const to = await needStore(repo, acc, b.to_store, "edit");
      if (typeof b.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) throw new HttpError(400, "bad_request", "Невалидна дата.");
      const cur = (await repo.getStaff([id]))[0];
      if (!cur) throw new HttpError(404, "not_found", "Служителят не е намерен.");
      if (isPaired(cur)) throw new HttpError(409, "paired", "Човек с 2 договора — първо раздели договорите (👥 Персонал → ✂), после премести.");
      if (cur.store_name === to) throw new HttpError(400, "bad_request", "Служителят вече е в този обект.");
      const salRows = await repo.salaryGet([id]);   // преди промените — падне ли четенето, никой не е преместен
      const d = new Date(b.date + "T00:00:00Z");
      const leftOn = new Date(d.getTime() - 86400000).toISOString().slice(0, 10);
      await repo.updateStaff(id, { left_on: leftOn, updated_by: acc.email, updated_at: new Date().toISOString() });
      const copy: Record<string, unknown> = {};
      for (const k of STAFF_FIELDS) if (k !== "left_on" && k !== "hired_on" && k !== "sector_id" && cur[k] !== undefined) copy[k] = cur[k];   // собственият сектор е на стария магазин
      // Т.7: общ сектор минава с човека, ако не е скрит в новия обект.
      if (typeof cur.sector_id === "string") {
        const sec = await repo.getSector(cur.sector_id);
        if (sec && sec.active && sec.store_name === null &&
            !(await repo.listSectorStore(to)).some((o) => o.sector_id === sec.id && o.hidden)) copy.sector_id = sec.id;
      }
      // Длъжности (03.12.2026): като общия сектор — минава с човека, освен ако в новия обект е скрита или е
      // изключена (тогава без длъжност — новият обект я избира). Без списъка (преди миграцията) — както досега.
      if (typeof copy.position === "string" && copy.position) {
        const pl = await repo.listPositions();
        if (pl !== null) {
          const p = pl.filter((x) => x.name === copy.position)[0];
          if (!p || !p.active || (await repo.listPositionStore(to)).some((o) => o.position_id === p.id && o.hidden)) delete copy.position;
        }
      }
      // Официално на обект (03.12.2026): минава с човека, ако не е новият обект и е в същото дружество с него.
      if (typeof cur.official_store === "string" && cur.official_store && cur.official_store !== to &&
          !(await officialCompanyError(repo, to, cur.official_store, b.date))) copy.official_store = cur.official_store;
      const s = await repo.insertStaff({ ...copy, store_name: to, hired_on: b.date, prev_staff_id: id, created_by: acc.email, updated_by: acc.email });
      await audit(repo, acc, "grafik_staff_move", to, { from_id: id, from_store: cur.store_name, to_id: s.id, date: b.date });
      // Заплатата минава с човека — цялата история, както е записана (кой, кога, от дата); старите редове остават.
      if (!salRows.length) return { staff: s };
      try {
        await repo.salaryAdd(salRows.map(({ id: _i, ...r }) => ({ ...r, staff_id: s.id })));
        await saudit(repo, acc, "grafik_salary_move", to, { from_id: id, to_id: s.id, rows: salRows.length });
      } catch (_) { return { staff: s, salary_error: true }; }
      return { staff: s, salary_error: false };
    }

    case "save_rows": {
      const store = await needStore(repo, acc, b.store, "edit");
      const m = needMonth(b.month);
      if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 120) throw new HttpError(400, "bad_request", "rows: от 1 до 120 реда.");
      let month = await repo.getMonth(store, m.start);
      // 23.12.2026: work_fix — изрично, от мрежата на подаден месец. Без него — отказ, както досега: стар таб, отворен като
      // чернова, не бива да пише в подадения; и обратно — върнат междувременно месец не приема корекция.
      const wf = b.work_fix === true, cf = b.correction === true;
      if (cf) corrEditable(acc, store, month);
      if (wf && corrOf(month)) throw new HttpError(409, "not_filed", CORR_BUSY);
      if (wf && !isFiled(month)) throw new HttpError(409, "not_filed", WORK_FIX_GONE);
      if (!wf && !cf && month && month.status !== "draft") throw new HttpError(409, "submitted", "Графикът е подаден — промени само след връщане в чернова.");
      const ids = b.rows.map((r) => (isObj(r) ? r.staff_id : null));
      ids.forEach((id) => uuid(id, "staff_id"));
      if (new Set(ids).size !== ids.length) throw new HttpError(400, "bad_request", "Служител е повече от веднъж в заявката.");
      const staff = await repo.getStaff(ids as string[]);
      if (staff.length !== ids.length || staff.some((s) => s.store_name !== store)) {
        throw new HttpError(400, "bad_request", "Служител не е от този обект.");
      }
      const allowed = await repo.letterSet(store);
      // Т.3 (решение на Тенчо 03.12.2026): буква без смяна за сезона на месеца — отказ. ОТМЕНЕНО 16.12.2026
      // (grafik-raboten-dopalnenia): letterSeasonMsg връща null — проверката остава само като извикване.
      const sSetup = resolveSetup(await repo.setupRaw(store), m.start, m.end);
      const seasonMsg = (v: string) => letterSeasonMsg(sSetup, v);
      const errors: { staff_id: string; cells: string[] }[] = [];
      const byId: Record<string, Staff> = {};
      staff.forEach((x) => { byId[x.id] = x; });
      const derived: Record<string, unknown>[] = [];   // т.5: редовете на втория договор — смятат се тук
      let storeStaff: Staff[] | null = null;
      for (const r of b.rows as Record<string, unknown>[]) {
        const bad = badCells(r.letters, m.days, allowed);
        if (bad === null) throw new HttpError(400, "bad_request", "letters трябва да е масив до 31 елемента.");
        const offS = (r.letters as unknown[]).map((v, i) => { const t = typeof v === "string" ? seasonMsg(v) : null; return t ? (i + 1) + ": " + t : null; }).filter((x): x is string => !!x);
        if (bad.length || offS.length) errors.push({ staff_id: r.staff_id as string, cells: bad.concat(offS) });
        if (!checkLocked(r.locked, m.days)) throw new HttpError(400, "bad_request", "Невалидни заключени кодове.");
        const st = byId[r.staff_id as string];
        if (st && pairPart(st) === 2) {
          throw new HttpError(400, "pair_part2", "Редът на втория договор се попълва сам от първия — пиши в реда на " + String(st.full_name || st.short_name || "") + " (първия договор).");
        }
        if (st && pairPart(st) === 1) {
          if (isObj(r.locked) && Object.keys(r.locked).length) throw new HttpError(400, "pair_locked", "Заключен код (🔒) при човек с 2 договора — още не (до отговор от ТРЗ).");
          // 17.12.2026: без „само П, О, Б, НО“ (pairBadCells) — всяка буква / число, както при всички (badCells горе).
          if (!storeStaff) storeStaff = await repo.listStaff(store);
          const other = storeStaff.filter((x) => x.pair_id === st.pair_id && pairPart(x) === 2)[0];
          if (!other) throw new HttpError(409, "pair_broken", "Вторият договор на " + String(st.full_name || "") + " липсва — поправи връзката в 👥 Персонал.");
          derived.push({ staff_id: other.id, letters: pairLetters(r.letters, extraWork(sSetup)), locked: {} });
        }
      }
      if (errors.length) {
        // Изрично, по клетка — нищо не се записва наполовина и нищо не се губи тихо.
        throw new HttpError(400, "bad_cells", "Непознати стойности в графика.", { errors });
      }
      if (!month) month = await repo.ensureMonth(store, m.start);
      if (!wf && !cf && month.status !== "draft") throw new HttpError(409, "submitted", "Графикът е подаден — промени само след връщане в чернова.");
      // 23.12.2026: ред, сменен от друг след зареждането → 409, нищо не се записва. Непосредствено преди записа;
      // между сверката и записа остават няколко десетки ms (без заключване в базата).
      const sent = b.rows as Record<string, unknown>[];
      if (sent.some((r) => r.version !== undefined)) {
        const bad = rowConflicts(sent, await repo.listRows(month.id));
        if (bad.length) {
          const who = await repo.userNames(Array.from(new Set(bad.map((r) => (r.updated_by || "").toLowerCase()).filter(Boolean))));
          const conflicts = bad.map((r) => {
            const e = (r.updated_by || "").toLowerCase(), s = byId[r.staff_id];
            return { staff_id: r.staff_id, name: String(s.full_name || s.short_name || ""), by_name: who[e] || e || "колега", at: r.updated_at || null, letters: r.letters || [], locked: r.locked || {} };
          });
          throw new HttpError(409, "row_changed", conflicts.map((c) => "Редът на " + c.name + " е сменен от " + c.by_name + (c.at ? " в " + hhmm(c.at) : "")).join("; ") + " — обнови.", { conflicts });
        }
      }
      // 23.12.2026: ново О / НО / С / Д / А в почивен или празничен ден — отказ; клетка, която вече е записана така, минава.
      // След row_changed: сменен от колега ред първо се обновява — иначе изтритото от него заварено О спира всеки запис.
      const xw = extraWork(sSetup), restCells = (b.rows as Record<string, unknown>[]).map((r) => ({ staff_id: r.staff_id as string,
        days: (r.letters as unknown[]).map((v, i) => typeof v === "string" && grRestAbs(addDay(m.start, i + 1), v) && !xw[v] ? i + 1 : 0).filter((d) => d > 0), letters: r.letters as string[] }))
        .filter((r) => r.days.length);
      if (restCells.length) {
        const was: Record<string, string[]> = {};
        (await repo.listRows(month.id)).forEach((r) => { was[r.staff_id] = r.letters || []; });
        const rest = restCells.map((r) => ({ staff_id: r.staff_id, cells: r.days.filter((d) => (was[r.staff_id] || [])[d - 1] !== r.letters[d - 1]).map((d) => d + ": " + r.letters[d - 1]) })).filter((r) => r.cells.length);
        if (rest.length) throw new HttpError(400, "rest_absence", REST_ABS_TXT, { errors: rest });
      }
      if (wf) {
        const cur = await repo.listRows(month.id), before = workRows(cur), after = { ...before };
        const put = (b.rows as Record<string, unknown>[]).concat(derived).map((r) => ({ staff_id: r.staff_id as string, letters: r.letters as string[], locked: (r.locked as Record<string, string>) || {} }));
        if (put.some((r) => rowKey([], r.locked) !== rowKey([], (before[r.staff_id] || { locked: {} }).locked))) {
          throw new HttpError(409, "work_fix_locked", "След подаването 🔒 не се сменя — само буквите.");
        }
        Object.assign(after, workRows(put));
        const cells = workCells(before, after);
        if (cells.length) {
          // Денят с „Промяна“ пази буквата по план (planned_letter) — в „Промени за подпис“ тя би останала старата.
          const chg = await repo.listChanges(month.id);
          if (cells.some((c) => chg.some((x) => x.staff_id === c.staff_id && x.day === c.day))) throw new HttpError(409, "work_fix_change", WORK_FIX_CHANGE_TXT);
          // Отбелязаният в „✅ Днес“ ден (и листът за подпис) е по буквата, която е била тогава — не се сменя под него.
          const days = Array.from(new Set(cells.map((c) => c.day)));
          const marked = await Promise.all(days.map(async (d) => {
            const dl = await repo.getDaily(store, m.start.slice(0, 8) + String(d).padStart(2, "0"));
            const mk = dl ? await repo.listMarks(dl.id) : [];
            return cells.some((c) => c.day === d && mk.some((x) => x.staff_id === c.staff_id));
          }));
          if (marked.some(Boolean)) throw new HttpError(409, "work_fix_marked", WORK_FIX_MARK_TXT);
          const [raw, all, fixes, was] = await Promise.all([repo.setupRaw(store), repo.listStaff(store), repo.listFixes([month.id]), workFixList(repo, month, cur)]);   // 25.12.2026: was — буквите при подаването
          const diff = workFixDiff({ setup: resolveSetup(raw, m.start, m.end, seasonPin(month)), ym: m.start.slice(0, 7), staff: all, before, after, snapshot: month.snapshot, fixes, was });
          if (diff.length) throw new HttpError(409, "official_changed", WORK_FIX_TXT, { cells: diff });
          // Непосредствено преди записа: върнат / подаден наново, докато се смята → отказ.
          const again = await repo.getMonth(store, m.start);
          if (!again || !isFiled(again) || corrOf(again) || again.submitted_at !== month.submitted_at) throw new HttpError(409, "not_filed", WORK_FIX_GONE);
          // Одитът е преди записа и НЕ се преглъща: корекция без следа „кой, беше → става“ няма.
          const det = { month: m.start, status: month.status, cells };
          await repo.gAudit(gEntry(acc, "grafik_work_fix", store, m.start.slice(0, 7), true, det, null));
          await repo.audit({ event: "grafik_work_fix", user_email: acc.email, user_role: acc.role, store_name: store, details: det }).catch(() => {});
        }
      }
      // Вторият договор: само дните след днешния — миналите му остават, каквито са (и когато още няма ред).
      if (cf && derived.length) {
        const cur = await repo.listRows(month.id), min = Math.max(corrOf(month)!.from, corrMinDay(m, sofiaToday(nowS)));
        derived.forEach((r) => {
          const was = (cur.filter((x) => x.staff_id === r.staff_id)[0] || { letters: [] as string[] }).letters || [];
          r.letters = Array.from({ length: m.days }, (_, i) => (i + 1 < min ? was[i] : (r.letters as string[])[i]) || "");
        });
      }
      const cfWas = cf ? (await repo.listRows(month.id)).map((r) => ({ ...r })) : [];
      if (cf) await corrCells(repo, acc, store, m, month, (b.rows as Record<string, unknown>[]).concat(derived), sofiaToday(nowS));
      // 25.12.2026: само проверките — „📎 Документи“ пита преди качването; нищо не се пише.
      if (!wf && b.check_only === true) return { checked: true };
      const nowIso = new Date().toISOString();
      await repo.upsertRows((b.rows as Record<string, unknown>[]).concat(derived).map((r) => ({
        month_id: month!.id, staff_id: r.staff_id as string, letters: r.letters as string[],
        locked: (r.locked as Record<string, string>) || {},
        updated_at: nowIso, updated_by: acc.email,
      })));
      if (cf) await corrSaveCheck(repo, store, m.start, month, cfWas, (b.rows as Record<string, unknown>[]).concat(derived).map((r) => String(r.staff_id)), nowIso);
      return { month_id: month.id, saved: b.rows.length, derived: derived.map((r) => ({ staff_id: r.staff_id, letters: r.letters })), updated_at: nowIso,
        ...(wf ? { work_fixes: await workFixList(repo, month, await repo.listRows(month.id)).catch(() => []) } : {}) };
    }

    case "submit": {
      const store = await needStore(repo, acc, b.store, "edit");
      const m = needMonth(b.month);
      const month = await repo.getMonth(store, m.start);
      if (!month) throw new HttpError(404, "not_found", "Няма въведен график за този месец.");
      if (month.status !== "draft") {
        // 23.12.2026: повторно „Подай“ след провалено чистене — само го довършва; снимката и писмата не се повтарят.
        const left = pendingFixes(month, await repo.listFixes([month.id]));
        if (!left.length) throw new HttpError(409, "submitted", "Графикът вече е подаден.");
        const n = await removeFixes(repo, acc, store, m, month.id, month.submitted_at!, left);
        return { status: month.status, submitted_at: month.submitted_at, submitted_by_name: month.submitted_by_name, fixes_removed: n, resumed: true };
      }
      const setup = resolveSetup(await repo.setupRaw(store), m.start, m.end);
      if (setup.no_vtr) throw new HttpError(409, "missing_company", "Не може да се подаде: " + setup.no_vtr + ".");
      if (setup.missing.length) throw new HttpError(409, "missing_company", "Липсват данни за дружеството — админ (" + setup.missing.join(", ") + ").");
      // Редове на хора извън месеца (датата им на назначаване/напускане е сменена след
      // въвеждането) остават в grafik_rows, но не са в графика → не се искат в снимката.
      // В месеца са ВСИЧКИ служители на обекта по дати (както екранът), не само тези с ред —
      // човек без ред трябва да спре подаването, а не да изпадне от снимката.
      const rows = await repo.listRows(month.id);
      const monthStaff = (await repo.listStaff(store)).filter((s) => staffInMonth(s, m.start, m.end));
      const inMonthIds = monthStaff.map((s) => s.id);
      const err = checkSnapshot(b.snapshot, m.days, inMonthIds);
      if (err) throw new HttpError(400, "bad_snapshot", err);
      // 22.12.2026: кодовете в снимката са сметнати в браузъра с режима от load_month. Сменена ли е заповедта
      // междувременно — отказ, иначе header.season и кодовете в редовете биха били за различни режими.
      const usedSeason = (b.snapshot as Record<string, unknown>).season;
      if (usedSeason !== undefined && usedSeason !== setup.season) {
        throw new HttpError(409, "season_changed", "Режимът за месеца е сменен (сега: " + (setup.season_label || setup.season || "—") + ") — презареди графика и подай пак.");
      }
      const issues = submitIssues(monthStaff, rows, (b.snapshot as { rows: Record<string, unknown>[] }).rows, m.days, m.start, setup).concat(pairIssues(monthStaff, rows, m.days, extraWork(setup)));
      if (issues.length) {
        throw new HttpError(409, "off_norm", "Графикът не може да се подаде:\n" + issues.map((t) => "· " + t).join("\n") + "\n" + SUBMIT_HINT, { issues, hint: SUBMIT_HINT });
      }
      const snapIn = b.snapshot as { rows: Record<string, unknown>[] };
      const snapshot = { ...(b.snapshot as Record<string, unknown>), ...stampSnapshot(snapIn.rows, monthStaff, setup, store, acc, m) };
      const at = new Date().toISOString();
      const ok = await repo.updateMonth(month.id, {
        status: "submitted", submitted_at: at, submitted_by: acc.email, submitted_by_name: acc.name, snapshot, updated_at: at,
        // Решение на Тенчо 24.11.2026: новото подаване изчиства коментара от последното връщане (историята е в одита, grafik_return).
        return_comment: null, returned_at: null, returned_by_name: null,
      }, "draft");
      if (!ok) throw new HttpError(409, "submitted", "Графикът вече е подаден.");
      // Остарелите поправки на ТРЗ (23.12.2026). Провал не разваля подаването (одитът и писмата вървят), но излиза като грешка накрая.
      let fixesRemoved = 0, fixesFailed = false;
      try {
        fixesRemoved = await removeFixes(repo, acc, store, m, month.id, at, staleFixes(await repo.listFixes([month.id]), snapshot.rows));
      } catch (e) { fixesFailed = true; console.error("grafik-api fixes_cleanup:", e); }
      // Решение а: промените от предишното подаване остават; махат се само невалидните.
      const stale = staleChanges(await repo.listChanges(month.id), monthStaff, m.start);
      for (const c of stale) await repo.deleteChange(c.id);
      await audit(repo, acc, "grafik_submit", store, { month: m.start, rows: inMonthIds.length, skipped_out_of_month: rows.filter((r) => inMonthIds.indexOf(r.staff_id) < 0).length,
        changes_removed: stale.map((c) => ({ staff_id: c.staff_id, day: c.day, actual: c.actual })) });
      const notify = await notifySubmitted(repo, acc, { store, at, people: snapshotPeople(snapshot) }, m.start);
      if (fixesFailed) throw new HttpError(500, "fixes_cleanup", FIX_CLEAN_MSG);
      return { status: "submitted", submitted_at: at, submitted_by_name: acc.name, changes_removed: stale.length, fixes_removed: fixesRemoved, notify };
    }

    case "reopen": {
      // Старият бутон „↩ Върни в чернова“ (без коментар) — за браузъри отпреди етап Б; само подаден.
      const store = await needStore(repo, acc, b.store, "edit");
      if (!acc.canReopen) throw new HttpError(403, "forbidden", "Връщане в чернова — само admin и регионалният.");
      const m = needMonth(b.month);
      const month = await repo.getMonth(store, m.start);
      if (!isFiled(month)) throw new HttpError(409, "not_submitted", "Графикът не е подаден.");
      if (corrOf(month)) throw new HttpError(409, "correction_active", CORR_BUSY);
      // Две одобрения (16.12.2026): досегашните права (admin / регионален в своя обект), по стъпките на canReturn —
      // регионалният — само подаден (чака него); admin — и одобрен от регионалния, и одобрен.
      if (!canReturn(acc, store, month)) throw new HttpError(403, "forbidden", "Одобреният от регионалния и одобреният график връщат ТРЗ и admin.");
      return await returnToDraft(repo, acc, store, m, month!, null);
    }

    case "return": {
      // Етап Б (24.11.2026): „↩ Върни с коментар“ — коментарът е задължителен и стига до обекта
      // (лентата над графика, докато е чернова). Кой — canReturn (решение на Тенчо 23.11, т.3).
      if (typeof b.store !== "string" || !b.store) throw new HttpError(400, "bad_request", "Липсва обект.");
      const store = await needStore(repo, acc, b.store, "read");
      const m = needMonth(b.month);
      const comment = typeof b.comment === "string" ? b.comment.trim().replace(/[ \t]+/g, " ") : "";
      if (!comment) throw new HttpError(400, "bad_request", "Напиши коментар — какво да поправи обектът.");
      if (comment.length > 500) throw new HttpError(400, "bad_request", "Коментарът е до 500 знака.");
      const month = await repo.getMonth(store, m.start);
      if (!isFiled(month)) throw new HttpError(409, "not_submitted", "Графикът не е подаден.");
      if (corrOf(month)) throw new HttpError(409, "correction_active", CORR_BUSY);
      if (!canReturn(acc, store, month)) {
        throw new HttpError(403, "forbidden", month!.status === "submitted" && acc.kind === "trz" ? "Графикът чака одобрението на регионалния — връща го регионалният."
          : month!.status !== "submitted" ? "Одобреният от регионалния и одобреният график връщат ТРЗ и admin." : "Нямате права да връщате графика на този обект.");
      }
      const row: MailRow = { store, at: new Date().toISOString(), people: snapshotPeople(month!.snapshot) };
      const out = await returnToDraft(repo, acc, store, m, month!, comment, row.at);
      return { ...out, mail: await notifyReturned(repo, acc, row, m.start) };
    }

    case "approve_regional": {
      // Две одобрения (16.12.2026), стъпка 1: регионалният (свой обект) и admin одобряват РАБОТНИЯ график.
      // Само подаден; един обект (store) или много (stores) — всеки поотделно, отказът на един не спира другите.
      if (!canApproveRegional(acc)) throw new HttpError(403, "forbidden", "Работния график одобряват регионалният и admin.");
      const m = needMonth(b.month);
      const list = Array.isArray(b.stores) ? b.stores : typeof b.store === "string" ? [b.store] : null;
      if (!list || !list.length) throw new HttpError(400, "bad_request", "Липсва обект.");
      if (list.length > 100) throw new HttpError(400, "bad_request", "Най-много 100 обекта наведнъж.");
      const names = await repo.storeNames();
      const results: { store: string; ok: boolean; reason?: string; message?: string }[] = [];
      const done: MailRow[] = [];
      for (const s of Array.from(new Set(list.map((x) => String(x))))) {
        if (names.indexOf(s) < 0) { results.push({ store: s, ok: false, reason: "bad_request", message: "Няма такъв обект." }); continue; }
        if (!canApproveRegional(acc, s)) { results.push({ store: s, ok: false, reason: "forbidden", message: "Не е ваш обект." }); continue; }
        const month = await repo.getMonth(s, m.start);
        if (!month || month.status !== "submitted") {
          const already = !!month && (month.status === "approved_regional" || month.status === "approved");
          results.push({ store: s, ok: false, reason: already ? "approved" : "not_submitted", message: already ? "Вече е одобрен от регионалния." : "Графикът не е подаден." });
          continue;
        }
        const at = new Date().toISOString();
        const ok = await repo.updateMonth(month.id, { status: "approved_regional", regional_approved_at: at, regional_approved_by: acc.email, regional_approved_by_name: acc.name, updated_at: at }, "submitted");
        if (!ok) { results.push({ store: s, ok: false, reason: "not_submitted", message: "Графикът не е подаден." }); continue; }
        await audit(repo, acc, "grafik_approve_regional", s, { month: m.start, step: 1, scope: "работен график", submitted_by: month.submitted_by, submitted_at: month.submitted_at });
        results.push({ store: s, ok: true });
        done.push({ store: s, at, people: snapshotPeople(month.snapshot) });
      }
      // 18.12.2026: ЕДНО известие до ТРЗ за всички одобрени сега (нито едно одобрено — без известие).
      return { month: m.start, results, approved: done.length, ...(done.length ? { notify: await notifyRegionalApproved(repo, acc, done, m.start) } : {}) };
    }

    case "approve": {
      // Две одобрения (16.12.2026), стъпка 2: ТРЗ (и admin) одобряват ОФИЦИАЛНИЯ график и присъствената за целия
      // месец — САМО от „одобрен от регионалния“. Един обект (store) или много (stores), всеки поотделно.
      if (!canApprove(acc)) throw new HttpError(403, "forbidden", "Одобряват ТРЗ и admin.");
      const m = needMonth(b.month);
      const list = Array.isArray(b.stores) ? b.stores : typeof b.store === "string" ? [b.store] : null;
      if (!list || !list.length) throw new HttpError(400, "bad_request", "Липсва обект.");
      if (list.length > 100) throw new HttpError(400, "bad_request", "Най-много 100 обекта наведнъж.");
      const names = await repo.storeNames();
      const results: { store: string; ok: boolean; reason?: string; message?: string }[] = [];
      const done: MailRow[] = [];
      for (const s of Array.from(new Set(list.map((x) => String(x))))) {
        if (names.indexOf(s) < 0) { results.push({ store: s, ok: false, reason: "bad_request", message: "Няма такъв обект." }); continue; }
        const month = await repo.getMonth(s, m.start);
        if (!month || month.status !== "approved_regional") {
          const st = month ? month.status : null;
          results.push(st === "approved" ? { store: s, ok: false, reason: "approved", message: "Вече е одобрен." }
            : st === "submitted" ? { store: s, ok: false, reason: "needs_regional", message: "Чака одобрението на регионалния." }
            : { store: s, ok: false, reason: "not_submitted", message: "Графикът не е подаден." });
          continue;
        }
        // 23.12.2026: недовършено чистене — официалният още носи стари поправки; след одобрението вече не се довършва.
        if (pendingFixes(month, await repo.listFixes([month.id])).length) {
          results.push({ store: s, ok: false, reason: "fixes_pending", message: "Старите поправки на ТРЗ още не са махнати — обектът (или admin) да натисне „📤 Подай още веднъж“." });
          continue;
        }
        const at = new Date().toISOString();
        const ok = await repo.updateMonth(month.id, { status: "approved", approved_at: at, approved_by: acc.email, approved_by_name: acc.name, updated_at: at }, "approved_regional");
        if (!ok) { results.push({ store: s, ok: false, reason: "not_submitted", message: "Графикът вече не е одобрен от регионалния — презареди." }); continue; }
        await audit(repo, acc, "grafik_approve", s, { month: m.start, step: 2, scope: "официален график и присъствена — целия месец",
          submitted_by: month.submitted_by, submitted_at: month.submitted_at,
          regional_approved_by: month.regional_approved_by || null, regional_approved_at: month.regional_approved_at || null });
        results.push({ store: s, ok: true });
        done.push({ store: s, at, people: snapshotPeople(month.snapshot) });
      }
      return { month: m.start, results, approved: done.length, ...(done.length ? { notify: await notifyFinalApproved(repo, acc, done, m.start) } : {}) };
    }

    // ── „✏️ Корекция“ на одобрен месец (29.12.2026) ───────────────────────────
    case "correction_open": {
      const store = await needStore(repo, acc, b.store, "edit"), m = needMonth(b.month), today = sofiaToday(nowS);
      const month = await repo.getMonth(store, m.start);
      if (!month || month.status !== "approved") throw new HttpError(409, "not_approved", "Корекция се прави на график, одобрен от ТРЗ.");
      if (month.correction_state) throw new HttpError(409, "correction_active", CORR_BUSY);
      const from = corrMinDay(m, today);
      if (from > m.days) throw new HttpError(409, "correction_past", "Месецът е отработен — разликите се описват в ✎ Промени.");
      const at = new Date().toISOString(), base: CorrRows = {};
      (await repo.listRows(month.id)).forEach((r) => { base[r.staff_id] = { letters: (r.letters || []).slice(), locked: { ...(r.locked || {}) } }; });
      const correction: Correction = { from, opened_at: at, opened_by: acc.email, opened_by_name: acc.name, base };
      if (!(await repo.updateMonth(month.id, { correction_state: "draft", correction, updated_at: at }, "approved"))) throw new HttpError(409, "correction_active", CORR_BUSY);
      // Поправка в работния, записана точно докато се чете base, е от одобрения график — не от корекцията.
      const again = await repo.listRows(month.id);
      if (again.some((r) => !sameRow(base[r.staff_id], r))) {
        again.forEach((r) => { base[r.staff_id] = { letters: (r.letters || []).slice(), locked: { ...(r.locked || {}) } }; });
        await repo.updateMonth(month.id, { correction, updated_at: at }, "approved", "draft");
      }
      await audit(repo, acc, "grafik_correction_open", store, { month: m.start, from });
      return { state: "draft", from };
    }

    // „💾 Запиши корекцията“ (30.12.2026): официалният се сменя веднага, без ТРЗ. Името на действието е отпреди — старият екран го вика.
    case "correction_submit": {
      const store = await needStore(repo, acc, b.store, "edit"), m = needMonth(b.month), today = sofiaToday(nowS);
      const month = await repo.getMonth(store, m.start), c = corrEditable(acc, store, month);
      if (corrSealed(c)) throw new HttpError(409, "correction_gone", CORR_WAIT);
      // Режимът е на одобрената снимка: отработените дни са по него.
      const setup = resolveSetup(await repo.setupRaw(store), m.start, m.end, seasonPin(month));
      if (setup.no_vtr) throw new HttpError(409, "missing_company", "Не може да се запише: " + setup.no_vtr + ".");
      if (setup.missing.length) throw new HttpError(409, "missing_company", "Липсват данни за дружеството — админ (" + setup.missing.join(", ") + ").");
      const [rows, all] = await Promise.all([repo.listRows(month!.id), repo.listStaff(store)]);
      const staff = all.filter((s) => staffInMonth(s, m.start, m.end)), err = checkSnapshot(b.snapshot, m.days, staff.map((s) => s.id));
      if (err) throw new HttpError(400, "bad_snapshot", err);
      if (!rows.some((r) => !sameRow(c.base[r.staff_id], r))) throw new HttpError(409, "correction_empty", "В корекцията няма сменен ден — откажи я или смени поне една буква.");
      const changed = corrVersions(rows, isObj(b.versions) ? b.versions : {});
      if (changed.length) throw new HttpError(409, "row_changed", "Колега е сменил графика, след като си го отворил — прегледай го и запиши пак.");
      const old = snapRows(month!) || [], neu = corrSnapRows(c, old, (b.snapshot as { rows: Record<string, unknown>[] }).rows, rows);
      const { issues, notes } = corrIssues({ staff, rows, old, neu, m, from: c.from, today, setup });
      if (issues.length) throw new HttpError(409, "off_norm", "Корекцията не може да се запише:\n" + issues.map((t) => "· " + t).join("\n") + "\n" + SUBMIT_HINT, { issues, hint: SUBMIT_HINT });
      const at = new Date().toISOString(), stamped = stampSnapshot(neu, staff, setup, store, acc, m);
      // „Официално на обект“ е за целия месец, вкл. отработените дни → остава одобреното.
      stamped.rows.forEach((x) => { const o = old.filter((y) => y.staff_id === x.staff_id)[0]; if (o) { if ("official_store" in o) x.official_store = o.official_store; else delete x.official_store; } });
      const { sealed_at: _x, ...open } = c, sealed: Correction = { ...open, sealed_at: at };
      if (!(await repo.updateMonth(month!.id, { correction: sealed, updated_at: at }, "approved", "draft"))) throw new HttpError(409, "correction_gone", CORR_GONE);
      const unseal = () => repo.updateMonth(month!.id, { correction: open, updated_at: new Date().toISOString() }, "approved", "draft").catch(() => false);
      try {
        const [now, live, fixes, changes] = await Promise.all([repo.getMonth(store, m.start), repo.listRows(month!.id), repo.listFixes([month!.id]), repo.listChanges(month!.id)]);
        if (!sameCorr(sealed, corrOf(now))) throw new HttpError(409, "correction_gone", CORR_GONE);
        if (corrVersions(live, b.versions as Record<string, unknown>).length) throw new HttpError(409, "row_changed", "Колега е сменил графика, докато се записва — прегледай го и запиши пак.");
        const newRows = stamped.rows as Record<string, unknown>[], removed = corrStaleFixes(old, newRows, c.from, fixes), cur = workRows(live), snap0 = isObj(month!.snapshot) ? month!.snapshot : {};
        const diff = corrDays(c, live, old, newRows, staff, m.days);
        const mark: CorrMark = { from: c.from, opened_at: c.opened_at, opened_by_name: c.opened_by_name, approved_at: at, approved_by_name: acc.name, fixes_removed: removed, days: diff.days, n: diff.n, notes };
        const snapshot = { ...(b.snapshot as Record<string, unknown>), ...stamped, corrections: corrMarks(month).concat([mark]), ...(snap0.correction_undone ? { correction_undone: snap0.correction_undone } : {}) };
        // „По график“ в промените от from нататък — по новия план и новия официален код.
        const upd = changes.filter((x) => x.day >= c.from).map((x) => ({ id: x.id, planned_letter: (cur[x.staff_id] || { letters: [] }).letters[x.day - 1] || "", planned_code: codeAt(newRows, x.staff_id, x.day), was: x }))
          .filter((x) => x.planned_letter !== (x.was.planned_letter || "") || x.planned_code !== (x.was.planned_code || "")).map(({ was: _w, ...x }) => x);
        const details = { month: m.start, from: c.from, opened_by: c.opened_by, days: diff.days.map(({ name: _n, ...x }) => x), fixes_removed: removed, changes_replanned: upd.length, notes };
        const ok = await repo.correctionFinish({ month_id: month!.id, op: "approve", at, actor: acc.email, expect: ["draft"], opened_at: c.opened_at, submitted_at: null, snapshot,
          fixes_delete: removed.map((f) => f.id), changes_delete: [], changes_update: upd, audit: { ...gEntry(acc, "grafik_correction_save", store, m.start.slice(0, 7), true, details, null) } });
        if (!ok) throw new HttpError(409, "correction_gone", CORR_GONE);
        await repo.audit({ event: "grafik_correction_save", user_email: acc.email, user_role: acc.role, store_name: store, details: { month: m.start, from: c.from } }).catch(() => {});
        const notify = await notifyCorrection(repo, acc, { store, at, people: snapshotPeople(snapshot) }, m.start, { from: c.from, days: diff.days, n: diff.n, removed: removed.length, notes });
        return { state: "saved", status: "approved", at, days: diff.n, fixes_removed: removed.length, notes, notify };
      } catch (e) { await unseal(); throw e; }
    }

    // Отпаднали на 30.12.2026 (корекцията не се одобрява) — само за екран, отворен отпреди.
    case "correction_approve":
    case "correction_return": throw new HttpError(409, "correction_gone", "Корекцията вече не се одобрява от ТРЗ — обнови страницата.");

    case "correction_cancel": {
      const store = await needStore(repo, acc, b.store, "edit"), m = needMonth(b.month), today = sofiaToday(nowS);
      const month = await repo.getMonth(store, m.start), c = corrEditable(acc, store, month);
      const at = new Date().toISOString(), [changes, rows, staff] = await Promise.all([repo.listChanges(month!.id), repo.listRows(month!.id), repo.listStaff(store)]);
      const cells = workCells(c.base, workRows(rows)), snap0 = isObj(month!.snapshot) ? month!.snapshot : {};
      // „По график“ пак е старият план; промяна, която вече е същата като него, не е отклонение — маха се (освен отразената в ТРЗ).
      const plan = changes.filter((x) => x.day >= c.from).map((x) => ({ x, L: ((c.base[x.staff_id] || { letters: [] }).letters || [])[x.day - 1] || "" })).filter((y) => y.L !== (y.x.planned_letter || ""));
      const del = plan.filter((y) => !y.x.trz_done && sameAsPlanned(y.x.actual, y.L)).map((y) => y.x);
      const upd = plan.filter((y) => del.indexOf(y.x) < 0).map((y) => ({ id: y.x.id, planned_letter: y.L, planned_code: codeAt(snapRows(month!) || [], y.x.staff_id, y.x.day) }));
      // Дните, минали по новия план (вкл. днес): работено е по него, а официалният е старият — описват се в „✎ Промени“.
      const past = corrMinDay(m, today), second: Record<string, boolean> = {};
      staff.forEach((s) => { if (pairPart(s) === 2) second[s.id] = true; });
      const days = cells.filter((x) => x.day < past && !second[x.staff_id] && !changes.some((y) => y.staff_id === x.staff_id && y.day === x.day)).map((x) => ({ staff_id: x.staff_id, day: x.day, plan: x.was, worked: x.now }));
      // Период на отсъствие прескача почивките по план: по стария план такъв ден е работен → описва се и той (и бъдещ).
      const per: Record<string, ChangeRow[]> = {};
      changes.forEach((x) => { if (x.period_id && !second[x.staff_id]) (per[x.period_id] = per[x.period_id] || []).push(x); });
      Object.values(per).forEach((l) => {
        const lo = Math.min(...l.map((x) => x.day)), hi = Math.max(...l.map((x) => x.day)), sid = l[0].staff_id;
        cells.filter((x) => x.staff_id === sid && x.day > lo && x.day < hi && x.was && !x.now && !changes.some((y) => y.staff_id === sid && y.day === x.day)).forEach((x) => {
          const had = days.filter((y) => y.staff_id === sid && y.day === x.day)[0];
          if (had) had.worked = l[0].actual; else days.push({ staff_id: sid, day: x.day, plan: x.was, worked: l[0].actual });
        });
      });
      const prev = isObj(snap0.correction_undone) && Array.isArray(snap0.correction_undone.days) ? (snap0.correction_undone.days as { staff_id: string; day: number }[]).filter((x) => !days.some((y) => y.staff_id === x.staff_id && y.day === x.day)) : [];
      const snapshot = days.length ? { ...snap0, correction_undone: { at, by_name: acc.name, days: [...prev, ...days] } } : { ...snap0 };
      const details = { month: m.start, from: c.from, state: month!.correction_state, cells, describe: days, changes_removed: del.map((x) => ({ staff_id: x.staff_id, day: x.day, actual: x.actual, reason: x.reason })) };
      const ok = await repo.correctionFinish({ month_id: month!.id, op: "cancel", at, actor: acc.email, expect: ["draft"], opened_at: c.opened_at, submitted_at: null, snapshot,
        fixes_delete: [], changes_delete: del.map((x) => x.id), changes_update: upd, audit: { ...gEntry(acc, "grafik_correction_cancel", store, m.start.slice(0, 7), true, details, null) } });
      if (!ok) throw new HttpError(409, "correction_gone", CORR_GONE);
      await repo.audit({ event: "grafik_correction_cancel", user_email: acc.email, user_role: acc.role, store_name: store, details: { month: m.start, from: c.from } }).catch(() => {});
      return { status: "approved", days, changes_removed: del.length };
    }

    // ── „Промени“ ──────────────────────────────────────────────────────────
    case "changes_list": {
      const store = await needStore(repo, acc, b.store, "read");
      const { month } = await submittedMonth(repo, store, b.month, true);
      const hid = acc.kind === "trz" ? corrOf(month) : null;   // незаписана корекция: ТРЗ — буквите на одобрения
      const rows = (await repo.listChanges(month.id)).sort((a, c) => a.day - c.day)
        .map((x) => hid && x.day >= hid.from ? { ...x, planned_letter: ((hid.base[x.staff_id] || { letters: [] }).letters || [])[x.day - 1] || "" } : x);
      // „Въведено от“ / „отметнато от“ — с име (users.display_name); имейл само ако няма име.
      const emails = Array.from(new Set(rows.flatMap((c) => [c.created_by, c.updated_by, c.trz_done_by]).filter((e): e is string => typeof e === "string" && !!e).map((e) => e.toLowerCase())));
      // Пакет 1, т.6: обектите за „К“ (обект получател) — всички без своя; същият списък, по който се проверява.
      const [names, all] = await Promise.all([repo.userNames(emails), repo.storeNames()]);
      return { rows, names, trip_stores: all.filter((n) => n !== store) };
    }

    case "changes_save": {
      const store = await needStore(repo, acc, b.store, "edit");
      const { m, month } = await submittedMonth(repo, store, b.month);
      // Решение на Тенчо 22.12.2026: реално изработени часове — само за днес и минали дни (по София), не за бъдещ ден.
      if (isRealHours(b.actual) && typeof b.day === "number" && Number.isInteger(b.day) && b.day >= 1 && b.day <= m.days && addDay(m.start, b.day) > sofiaToday(nowS)) {
        throw new HttpError(409, "future_hours", "Реално изработени часове се пишат само за днес и минали дни — " + ddmm(addDay(m.start, b.day)) + " още не е минал.");
      }
      const ch = await checkChange(repo, store, m, month, b.staff_id, b.day, b.actual, b.reason, b.trip_store);
      const all = await repo.listChanges(month.id);
      const self = b.id === undefined || b.id === null ? null : uuid(b.id, "id");
      const cur = self ? all.filter((c) => c.id === self)[0] : null;
      if (self && !cur) throw new HttpError(404, "not_found", "Промяната не е намерена в този месец.");
      if (grRestAbs(addDay(m.start, b.day as number), b.actual as string) && !(cur && cur.staff_id === ch.sid && cur.day === b.day && cur.actual === b.actual)) {
        const pm = await pairMateOf(repo, store, ch.sid), no = await restNoFor(repo, store, m, month);
        if (no(pm ? [ch.sid, pm.id] : [ch.sid], b.day as number, b.actual as string)) throw new HttpError(400, "rest_absence", REST_ABS_TXT);
      }
      // Пакет 2А, решение 2 (+ 28.11: бъдещите дни — да): обектът не пипа дни преди днес − STORE_BACK_DAYS;
      // там — само основанието на съществуваща промяна („уточнява причина по-късно“). Офисът — без промяна.
      if (!isOffice(acc)) {
        const today = sofiaToday(nowS);
        const open = changesOpen(addDay(m.start, b.day as number), today) && (!cur || changesOpen(addDay(m.start, cur.day), today));
        const reasonOnly = !!cur && cur.staff_id === ch.sid && cur.day === b.day && cur.actual === b.actual && (cur.trip_store || null) === (ch.trip || null);
        // 18.12.2026: отсъствие → отсъствие (или ново отсъствие) — и извън прозореца.
        const absBack = isAbsence(b.actual) && (!cur || isAbsence(cur.actual));
        if (!open && !reasonOnly && !absBack) throw new HttpError(409, "window", changesMessage(today));
      }
      // Решение б: отразената в ТРЗ се пипа само от admin.
      if (cur && cur.trz_done && !acc.canAdmin) throw new HttpError(409, "trz_done", "Промяната е отразена в ТРЗ — само admin може да я променя.");
      if (all.some((c) => c.id !== self && c.staff_id === ch.sid && c.day === b.day)) {
        throw new HttpError(409, "duplicate", "За този служител и ден вече има промяна — редактирай нея.");
      }
      const now = new Date().toISOString();
      // Т.5б: човек с 2 договора — отсъствието и на другия ред (същият ден и основание); смяна от
      // отсъствие на работа / друг ден → огледалният ред от старото отсъствие се маха. Проверките
      // (ТРЗ, буквата за договора) — преди първия запис, за да не остане наполовина.
      const mate = await pairMateOf(repo, store, ch.sid);
      let mateUp: { cur: ChangeRow | null; fields: Record<string, unknown> } | null = null, mateDel: ChangeRow | null = null;
      if (mate) {
        // 17.12.2026: и работната буква / „К“ от първия → pairLetter на втория (pairMirrorOf).
        const first = pairPart(mate) === 2, ex = first ? extraWork(resolveSetup(await repo.setupRaw(store), m.start, m.end)) : undefined;
        const mAct = pairMirrorOf(b.actual as string, first, ex), oAct = cur ? pairMirrorOf(cur.actual, first, ex) : null;
        const old = cur && oAct ? all.filter((c) => c.staff_id === mate.id && c.day === cur.day && c.actual === oAct)[0] || null : null;
        const mTrip = mAct === "К" ? ch.trip : null;
        const mc = mAct ? await mirrorCheck(repo, store, m, month, mate.id, b.day as number, mAct, ch.reason, mTrip) : null;
        const there = mc ? all.filter((c) => c.staff_id === mate.id && c.day === b.day)[0] || null : null;
        if (mc) mateUp = { cur: there, fields: { staff_id: mate.id, day: b.day, planned_letter: mc.plannedLetter, planned_code: mc.plannedCode, actual: mAct, reason: ch.reason, trip_store: mTrip, source: "manual", updated_at: now, updated_by: acc.email, ...(there && there.period_id && there.actual !== mAct ? { period_id: null } : {}) } };
        if (old && (!mateUp || !there || there.id !== old.id)) mateDel = old;
        if (trzLocked(mateUp ? mateUp.cur : null, acc) || trzLocked(mateDel, acc)) {
          throw new HttpError(409, "trz_done", "Промяната на другия договор (" + String(mate.contract_title || mate.short_name || "") + ") е отразена в ТРЗ — само admin може да я променя.");
        }
      }
      // source: записът през „✎ Промени“ е ръчен — и редът от „✅ Днес“, редактиран тук, губи „📱 дневна“ (пакет 2А).
      const fields = { staff_id: ch.sid, day: b.day, planned_letter: ch.plannedLetter, planned_code: ch.plannedCode, actual: b.actual, reason: ch.reason, trip_store: ch.trip, source: "manual", updated_at: now, updated_by: acc.email,
        // 17.12.2026: ден от период с друго „реално“ / преместен на друг ден или човек — откъсва се от периода.
        ...(cur && cur.period_id && (cur.actual !== b.actual || cur.day !== b.day || cur.staff_id !== ch.sid) ? { period_id: null } : {}) };
      const row = cur ? await repo.updateChange(cur.id, fields) : await repo.insertChange({ ...fields, month_id: month.id, created_by: acc.email });
      await audit(repo, acc, cur ? "grafik_change_update" : "grafik_change_create", store, { month: m.start, id: row ? row.id : null, staff_id: ch.sid, day: b.day, actual: b.actual, planned: ch.plannedLetter + "/" + ch.plannedCode, ...(ch.trip ? { trip_store: ch.trip } : {}) });
      let mateRow: ChangeRow | null = null;
      if (mateUp) {
        mateRow = mateUp.cur ? await repo.updateChange(mateUp.cur.id, mateUp.fields) : await repo.insertChange({ ...mateUp.fields, month_id: month.id, created_by: acc.email });
        await audit(repo, acc, mateUp.cur ? "grafik_change_update" : "grafik_change_create", store, { month: m.start, id: mateRow ? mateRow.id : null, staff_id: mate!.id, day: b.day, actual: b.actual, planned: String(mateUp.fields.planned_letter) + "/" + String(mateUp.fields.planned_code), pair_of: ch.sid });
      }
      if (mateDel) {
        await repo.deleteChange(mateDel.id);
        await audit(repo, acc, "grafik_change_delete", store, { month: m.start, id: mateDel.id, staff_id: mateDel.staff_id, day: mateDel.day, actual: mateDel.actual, reason: mateDel.reason, pair_of: ch.sid });
      }
      return { row, ...(mate ? { pair: { row: mateRow, deleted: mateDel ? mateDel.id : null } } : {}) };
    }

    case "changes_delete": {
      const store = await needStore(repo, acc, b.store, "edit");
      const { m, month } = await submittedMonth(repo, store, b.month);
      const id = uuid(b.id, "id");
      const cur = (await repo.listChanges(month.id)).filter((c) => c.id === id)[0];
      if (!cur) throw new HttpError(404, "not_found", "Промяната не е намерена в този месец.");
      // 18.12.2026: отсъствие се маха и извън прозореца на обекта (решение на Тенчо, вариант А).
      if (!isOffice(acc) && !isAbsence(cur.actual) && !changesOpen(addDay(m.start, cur.day), sofiaToday(nowS))) throw new HttpError(409, "window", changesMessage(sofiaToday(nowS)));
      if (cur.trz_done && !acc.canAdmin) throw new HttpError(409, "trz_done", "Промяната е отразена в ТРЗ — само admin може да я трие.");
      // Т.5б: отсъствие на човек с 2 договора — изтрива се и същото на другия ред (същият ден и „реално“).
      // 17.12.2026: и огледаното от работна буква / „К“ на първия (pairMirrorOf).
      const mate0 = await pairMateOf(repo, store, cur.staff_id);
      const tAct = mate0 ? pairMirrorOf(cur.actual, pairPart(mate0) === 2, pairPart(mate0) === 2 ? extraWork(resolveSetup(await repo.setupRaw(store), m.start, m.end)) : undefined) : null;
      const mate = tAct ? mate0 : null;
      const twin = mate ? (await repo.listChanges(month.id)).filter((c) => c.staff_id === mate.id && c.day === cur.day && c.actual === tAct)[0] || null : null;
      if (trzLocked(twin, acc)) throw new HttpError(409, "trz_done", "Промяната на другия договор (" + String(mate!.contract_title || mate!.short_name || "") + ") е отразена в ТРЗ — само admin може да я трие.");
      await repo.deleteChange(id);
      await audit(repo, acc, "grafik_change_delete", store, { month: m.start, id, staff_id: cur.staff_id, day: cur.day, actual: cur.actual, reason: cur.reason });
      if (twin) {
        await repo.deleteChange(twin.id);
        await audit(repo, acc, "grafik_change_delete", store, { month: m.start, id: twin.id, staff_id: twin.staff_id, day: twin.day, actual: twin.actual, reason: twin.reason, pair_of: cur.staff_id });
      }
      return { deleted: twin ? 2 : 1 };
    }

    // ── Период на отсъствие (17.12.2026): нов / удължен / съкратен — като цяло, в една транзакция.
    case "changes_period_save": {
      const store = await needStore(repo, acc, b.store, "edit");
      const { m, month } = await submittedMonth(repo, store, b.month);
      const sid = uuid(b.staff_id, "служител");
      const actual = typeof b.actual === "string" ? b.actual : "";
      if (PERIOD_ACTUALS.indexOf(actual) < 0) throw new HttpError(400, "bad_request", "Видът на отсъствието е един от: " + PERIOD_ACTUALS.join(", ") + ".");
      const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && shiftDate(v, 0) === v;
      if (!isDate(b.from) || !isDate(b.to)) throw new HttpError(400, "bad_request", "Избери „от“ и „до“.");
      const from = b.from as string, to = b.to as string;
      if (to < from) throw new HttpError(400, "bad_request", "„До“ е преди „от“.");
      if (to < m.start || from > m.end) throw new HttpError(400, "bad_request", "Периодът не е в месеца.");
      const cross = periodMonthMsg(m, from, to);
      if (cross) throw new HttpError(409, "cross_month", cross);
      const reason = typeof b.reason === "string" ? b.reason.trim().replace(/\s+/g, " ") : "";
      if (!reason) throw new HttpError(400, "bad_request", "Основанието / документът е задължително (напр. № на болничния лист).");
      if (reason.length > 300) throw new HttpError(400, "bad_request", "Основанието е до 300 знака.");
      const pid = b.period_id === undefined || b.period_id === null || b.period_id === "" ? null : uuid(b.period_id, "period_id");
      const [all, staff, rows, raw] = await Promise.all([repo.listChanges(month.id), repo.listStaff(store), repo.listRows(month.id), repo.setupRaw(store)]);
      const old = pid ? all.filter((c) => c.period_id === pid) : [];
      if (pid && !old.length) throw new HttpError(404, "not_found", "Периодът не е намерен в този месец — презареди.");
      if (pid && !old.some((c) => c.staff_id === sid)) throw new HttpError(400, "bad_request", "Служителят на периода не се сменя — изтрий периода и въведи нов.");
      if (pid && old[0].actual !== actual) throw new HttpError(400, "bad_request", "Видът на периода не се сменя — изтрий периода и въведи нов.");
      const snap = (isObj(month.snapshot) && Array.isArray(month.snapshot.rows) ? month.snapshot.rows : []) as Record<string, unknown>[];
      if (!snap.some((r) => r.staff_id === sid)) throw new HttpError(400, "not_in_schedule", "Служителят не е в подадения график — графикът се връща с „↩ Върни с коментар“ (регионалният, докато е подаден; ТРЗ или admin), добавяш го и го подаваш пак.");
      const me = staff.filter((s) => s.id === sid)[0];
      const mate = me && isPaired(me) ? staff.filter((x) => x.id !== sid && x.pair_id === me.pair_id && isPaired(x))[0] || null : null;
      const plan = periodPlan({ m, sid, targets: mate ? [sid, mate.id] : [sid], actual, from, to, reason, pid, changes: all, snap, rows, staff,
        extra: extraWork(resolveSetup(raw, m.start, m.end)), restNo: await restNoFor(repo, store, m, month, resolveSetup(raw, m.start, m.end, seasonPin(month)).codes) });
      if (plan.conflicts.length) throw new HttpError(409, "period_conflict", "Периодът не е записан — в тези дни вече има друга промяна (редактирай / махни я първо):\n· " + plan.conflicts.join("\n· "), { days: plan.conflicts });
      if (plan.trzLocked.length) throw new HttpError(409, "trz_done", "Периодът не е записан — тези дни излизат от периода, а са отразени в ТРЗ (първо ТРЗ махат отметката): " + plan.trzLocked.join(", ") + ".");
      if (!plan.mainDays && plan.skipped.length && plan.skipped.every((x) => x.rest)) throw new HttpError(409, "rest_absence", REST_ABS_TXT);
      if (!plan.mainDays) throw new HttpError(409, "empty_period", "В периода няма работен ден по график — няма какво да се запише.");
      // 18.12.2026 (решение на Тенчо, вариант А): периодът е само отсъствие — без прозореца на обекта (и задна дата).
      const id = pid || crypto.randomUUID();
      await repo.periodSave({ store_name: store, month_id: month.id, period_id: id, actor: acc.email, delete_ids: plan.deleteIds, upsert: plan.upsert });
      const mainUp = plan.upsert.filter((u) => u.staff_id === sid).map((u) => u.day);
      await audit(repo, acc, pid ? "grafik_period_update" : "grafik_period_create", store, {
        month: m.start, period_id: id, staff_id: sid, actual, from, to, reason, days: mainUp, deleted: plan.deleteIds.length,
        ...(mate ? { pair: mate.id } : {}), skipped: plan.skipped.length,
        ...(pid ? { was: { from: addDay(m.start, Math.min(...old.map((c) => c.day))), to: addDay(m.start, Math.max(...old.map((c) => c.day))) } } : {}),
      });
      return { period_id: id, written: plan.upsert.length, deleted: plan.deleteIds.length, days: plan.mainDays, skipped: plan.skipped };
    }

    case "changes_period_delete": {
      const store = await needStore(repo, acc, b.store, "edit");
      const { m, month } = await submittedMonth(repo, store, b.month);
      const pid = uuid(b.period_id, "period_id");
      const rows = (await repo.listChanges(month.id)).filter((c) => c.period_id === pid);
      if (!rows.length) throw new HttpError(404, "not_found", "Периодът не е намерен в този месец — презареди.");
      const trz = rows.filter((c) => c.trz_done);
      if (trz.length) throw new HttpError(409, "trz_done", "Периодът не е махнат — дни от него са отразени в ТРЗ (първо ТРЗ махат отметката): " + trz.map((c) => ddmm(addDay(m.start, c.day))).join(", ") + ".");
      // 18.12.2026: махането на период (отсъствие) — също без прозореца на обекта.
      await repo.periodSave({ store_name: store, month_id: month.id, period_id: pid, actor: acc.email, delete_ids: rows.map((c) => c.id), upsert: [] });
      await audit(repo, acc, "grafik_period_delete", store, { month: m.start, period_id: pid, actual: rows[0].actual, reason: rows[0].reason,
        rows: rows.map((c) => ({ staff_id: c.staff_id, day: c.day })) });
      return { deleted: rows.length };
    }

    case "changes_trz": {
      // „Отразено в ТРЗ“ — само ТРЗ и admin; останалите полета не се пипат.
      if (acc.kind !== "trz" && !acc.canAdmin) throw new HttpError(403, "forbidden", "„Отразено в ТРЗ“ отмятат ТРЗ.");
      const store = await needStore(repo, acc, b.store, "read");
      const { m, month } = await submittedMonth(repo, store, b.month, true);
      const id = uuid(b.id, "id");
      if (typeof b.done !== "boolean") throw new HttpError(400, "bad_request", "done е true или false.");
      const cur = (await repo.listChanges(month.id)).filter((c) => c.id === id)[0];
      if (!cur) throw new HttpError(404, "not_found", "Промяната не е намерена в този месец.");
      const row = await repo.updateChange(id, b.done ? { trz_done: true, trz_done_at: new Date().toISOString(), trz_done_by: acc.email } : { trz_done: false, trz_done_at: null, trz_done_by: null });
      await audit(repo, acc, b.done ? "grafik_change_trz" : "grafik_change_trz_undo", store, { month: m.start, id, staff_id: cur.staff_id, day: cur.day });
      return { row };
    }

    // ── Поправки на ТРЗ в официалния (решение на Тенчо 18.12.2026) ─────────────────────────
    // Код в клетка на официалния (служител — по договор, ден) или '' (почивка). Работният график и снимката не се
    // пипат; поправката е в grafik_official_fixes на месеца на работния обект (решение В). Норма извън — само
    // предупреждение в екрана (т.8), не отказ.
    case "fix_set": {
      const { store, m, month } = await fixMonth(repo, acc, b);
      const sid = uuid(b.staff_id, "служител");
      if (typeof b.day !== "number" || !Number.isInteger(b.day) || b.day < 1 || b.day > m.days) throw new HttpError(400, "bad_request", "Денят не е в месеца.");
      const day = b.day as number;
      corrFixStop(month, day);
      if (typeof b.code !== "string" || b.code.length > 12) throw new HttpError(400, "bad_request", "Кодът е текст (празно — почивка).");
      if (typeof b.reason !== "string" || !b.reason.trim()) throw new HttpError(400, "reason", "Причината е задължителна.");
      if (b.reason.trim().length > 300) throw new HttpError(400, "reason", "Причината е до 300 знака.");
      const sr = (snapRows(month) || []).filter((r) => r.staff_id === sid)[0];
      if (!sr) throw new HttpError(400, "not_in_schedule", "Служителят не е в подадения график.");
      const date = addDay(m.start, day), hpd = +(sr.hours_per_day as number) || 8;
      const setup = resolveSetup(await repo.setupRaw(store), m.start, m.end, seasonPin(month));
      const allowed = grFixCodes(setup, hpd, new Date(date + "T00:00:00Z").getUTCDay() === 0, date) as string[];
      const code = b.code;
      if (allowed.indexOf(code) < 0) {
        throw new HttpError(400, "bad_code", "„" + code + "“ не е код за договора (" + hpd + " ч.) и деня по „Смени и букви“. Може: " + allowed.map((c) => c || "почивка").join(", ") + ".");
      }
      const snapCode = Array.isArray(sr.codes) ? String((sr.codes as unknown[])[day - 1] || "") : "";
      const all = await repo.listFixes([month.id]);
      const cur = all.filter((f) => f.staff_id === sid && f.day === day)[0] || null;
      if (!cur && code === snapCode) throw new HttpError(400, "same", "Кодът е същият като в графика — няма какво да се поправя.");
      const at = new Date().toISOString(), reason = b.reason.trim();
      const row = cur
        ? await repo.updateFix(cur.id, { code, reason, prev_code: snapCode, updated_at: at, updated_by: acc.email })
        : await repo.insertFix({ month_id: month.id, staff_id: sid, day, code, prev_code: snapCode, reason, created_by: acc.email, updated_by: acc.email });
      await audit(repo, acc, cur ? "grafik_official_fix_update" : "grafik_official_fix_create", store, {
        month: m.start, id: row ? row.id : null, staff_id: sid, day, code, calc_code: snapCode, reason, status: month.status,
        ...(cur ? { was: { code: cur.code, reason: cur.reason } } : {}) });
      return { row };
    }

    case "fix_delete": {
      const { store, m, month } = await fixMonth(repo, acc, b);
      const id = uuid(b.id, "id");
      const cur = (await repo.listFixes([month.id])).filter((f) => f.id === id)[0];
      if (!cur) throw new HttpError(404, "not_found", "Поправката не е намерена в този месец.");
      await repo.deleteFix(id);
      await audit(repo, acc, "grafik_official_fix_delete", store, { month: m.start, id, staff_id: cur.staff_id, day: cur.day, code: cur.code, calc_code: cur.prev_code ?? null, reason: cur.reason, status: month.status });
      return { deleted: true };
    }

    // Масово (решение на Тенчо 24.12.2026) — до 500 клетки, всичко или нищо; едно събитие в grafik_audit.
    case "fixes_bulk_set": return await fixesBulkSet(repo, acc, b);
    case "fixes_bulk_delete": return await fixesBulkDelete(repo, acc, b);

    // ── „✅ Днес“ — дневна присъствена (пакет 2А) ─────────────────────────────
    case "daily_get": {
      const store = await needStore(repo, acc, b.store, "read");
      const m = needMonth(b.month);
      const today = sofiaToday(nowS);
      const date = b.date === undefined || b.date === null || b.date === ""
        ? (today < m.start ? m.start : today > m.end ? m.end : today) : needDate(b.date, m);
      return await dailyView(repo, acc, store, m, await repo.getMonth(store, m.start), date, today);
    }

    case "daily_save": {
      const store = await needStore(repo, acc, b.store, "edit");
      const { m, month } = await submittedMonth(repo, store, b.month);
      const date = needDate(b.date, m), today = sofiaToday(nowS);
      if (date > today) throw new HttpError(409, "future", "Бъдещ ден не се отбелязва.");
      const inWin = inStoreWindow(date, today);
      let correction: { reason: string } | null = null;
      if (!inWin) {
        if (!isOffice(acc)) throw new HttpError(409, "daily_locked", windowMessage(today));
        const cr = typeof b.correct_reason === "string" ? b.correct_reason.trim().replace(/\s+/g, " ") : "";
        if (cr.length < 3 || cr.length > 300) throw new HttpError(400, "correct_reason", "Корекция извън прозореца на обекта — напиши основание (от 3 до 300 знака).");
        correction = { reason: cr };
      }
      if (!Array.isArray(b.marks) || b.marks.length > 200) throw new HttpError(400, "bad_request", "marks трябва да е списък.");
      const ctx = await dailyContext(repo, store, m, month, date);
      const sent: Record<string, Record<string, unknown>> = {};
      for (const x of b.marks) {
        if (!isObj(x) || typeof x.staff_id !== "string") throw new HttpError(400, "bad_request", "Невалидно отбелязване.");
        if (sent[x.staff_id]) throw new HttpError(400, "bad_request", "Служител е два пъти в отбелязването.");
        sent[x.staff_id] = x;
      }
      const known: Record<string, boolean> = {}; ctx.people.forEach((p) => { known[p.staff_id] = true; });
      if (Object.keys(sent).some((id) => !known[id])) throw new HttpError(400, "not_in_schedule", "Служител не е в подадения график за този ден — графикът се връща с „↩ Върни с коментар“ (регионалният, докато е подаден; ТРЗ или admin), добавяш го и го подаваш пак.");
      const errors: { staff_id: string; name: string; error: string }[] = [];
      // Т.5б: човек с 2 договора се отбелязва веднъж (в реда на първия) — вторият следва.
      for (const sp of ctx.shown) {
        if (!sp.pair_staff_id) continue;
        if (sent[sp.pair_staff_id]) throw new HttpError(400, "bad_request", sp.name + ": човек с 2 договора се отбелязва веднъж (в реда на първия договор).");
        const mk = sent[sp.staff_id];
        if (!mk) continue;                                            // „не е отбелязан“ — от проверката долу
        const pm = pairMark(mk, sp.pair_planned_letter || "", ctx.extra);
        if (typeof pm === "string") errors.push({ staff_id: sp.staff_id, name: sp.name, error: pm });
        else sent[sp.pair_staff_id] = pm;
      }
      if (errors.length) throw new HttpError(400, "bad_marks", "Отбелязването не е записано:\n" + errors.map((e) => "· " + e.name + ": " + e.error).join("\n"), { errors });
      const pair2: Record<string, boolean> = {}; ctx.shown.forEach((x) => { if (x.pair_staff_id) pair2[x.pair_staff_id] = true; });
      const restNo = await restNoFor(repo, store, m, month, ctx.setup.codes);
      const pairIds: Record<string, string> = {}; ctx.shown.forEach((x) => { if (x.pair_staff_id) pairIds[x.staff_id] = x.pair_staff_id; });
      for (const p of ctx.people) {
        const mk = sent[p.staff_id];
        const e = mk ? markError(mk, p.planned_letter, ctx.extra, plannedHours(ctx.setup, p.planned_letter, p.hpd, new Date(date + "T00:00:00Z").getUTCDay() === 0)) : "не е отбелязан";
        const re = !e && !pair2[p.staff_id] ? restMarkError(mk, p, (a) => restNo([p.staff_id].concat(pairIds[p.staff_id] || []), ctx.day, a)) : null;
        if (re) errors.push({ staff_id: p.staff_id, name: p.name, error: re });
        if (e) errors.push({ staff_id: p.staff_id, name: p.name, error: e });
      }
      if (errors.length) throw new HttpError(400, "bad_marks", "Отбелязването не е записано:\n" + errors.map((e) => "· " + e.name + ": " + e.error).join("\n"), { errors });
      const del: string[] = [], up: DailySave["changes_upsert"] = [], marks: MarkRow[] = [], diff: { staff_id: string; from: string; to: string }[] = [];
      const eff = (mk: { state: string; actual?: string | null } | null, c: ChangeRow | null) => mk ? mk.state + (mk.actual ? ":" + mk.actual : "") : c ? "change:" + c.actual : "—";
      for (const p of ctx.people) {
        const mk = sent[p.staff_id], st = String(mk.state);
        const trip = st === "trip" ? String(mk.trip_store).trim() : null;
        const desired = markActual({ state: st, actual: st === "trip" ? "К" : (mk.actual as string) }, p.planned_letter);
        const ec = p.change;
        if (desired && ec && ec.actual === desired && (ec.trip_store || null) === trip) { /* същото — без запис */ }
        else if (desired || ec) {
          if (ec && ec.trz_done && !acc.canAdmin) throw new HttpError(409, "trz_done", p.name + ": промяната за деня е отразена в ТРЗ — само admin може да я променя.");
          if (desired) {
            // Ръчна промяна за деня се заменя — старото „реално“ и основанието (напр. № на документ) остават в новото.
            const was = ec && ec.source !== "daily" ? " (беше: " + ec.actual + " — " + ec.reason + ")" : "";
            const ch = await checkChange(repo, store, m, month, p.staff_id, ctx.day, desired, (dailyReason(desired, mk.note) + was).slice(0, 300), trip);
            up.push({ staff_id: p.staff_id, planned_letter: ch.plannedLetter, planned_code: ch.plannedCode, actual: desired, reason: ch.reason, trip_store: ch.trip });
          } else del.push(ec!.id);
        }
        const actual = st === "trip" ? "К" : (st === "absent" || st === "other_shift" || st === "extra") ? String(mk.actual) : null;
        const note = typeof mk.note === "string" && mk.note.trim() ? mk.note.trim().slice(0, 200) : null;
        marks.push({ staff_id: p.staff_id, planned_letter: p.planned_letter, state: st, actual, trip_store: trip, note });
        const was = eff(p.mark, p.change), now = st + (actual ? ":" + actual : "");
        if (was !== now) diff.push({ staff_id: p.staff_id, from: was, to: now });
      }
      const late = date < today;
      await repo.dailySave({ store_name: store, month_id: month.id, day: date, actor: acc.email, actor_name: acc.name, late, correction, changes_delete: del, changes_upsert: up, marks });
      await audit(repo, acc, correction ? "grafik_daily_correct" : "grafik_daily_save", store, {
        month: m.start, date, late, first: !ctx.daily, ...(correction ? { correct_reason: correction.reason } : {}),
        people: marks.length, deviations: marks.filter((x) => x.state !== "present" && x.state !== "off").length, changes: { upsert: up.length, delete: del.length }, diff,
      });
      return await dailyView(repo, acc, store, m, month, date, today);
    }

    case "daily_resolve": {
      // Решение 3: „неуточнено“ отсъствие се уточнява и след прозореца — само причината, само за неуточнения.
      const store = await needStore(repo, acc, b.store, "edit");
      const { m, month } = await submittedMonth(repo, store, b.month);
      const date = needDate(b.date, m), today = sofiaToday(nowS);
      if (date > today) throw new HttpError(409, "future", "Бъдещ ден не се отбелязва.");
      const sid = uuid(b.staff_id, "служител");
      const actual = typeof b.actual === "string" ? b.actual : "";
      if (DAILY_ABSENT.indexOf(actual) < 0) throw new HttpError(400, "bad_request", "Причината е една от: " + DAILY_ABSENT.join(", ") + ".");
      if (b.note !== undefined && b.note !== null && (typeof b.note !== "string" || b.note.length > 200)) throw new HttpError(400, "bad_request", "Бележката е до 200 знака.");
      const ctx = await dailyContext(repo, store, m, month, date);
      const p = ctx.people.filter((x) => x.staff_id === sid)[0];
      if (!ctx.daily || !p || !p.mark || p.mark.state !== "unknown") throw new HttpError(409, "not_unknown", "Тук се уточнява само „неуточнено“ отсъствие.");
      // Т.5б: човек с 2 договора — уточнява се и вторият (ако и той е „неуточнено“).
      const sp = ctx.shown.filter((x) => x.staff_id === sid)[0];
      const q = sp && sp.pair_staff_id ? ctx.people.filter((x) => x.staff_id === sp.pair_staff_id)[0] : null;
      const who = [p].concat(q && q.mark && q.mark.state === "unknown" ? [q] : []);
      if (who.some((x) => x.change && x.change.trz_done && !acc.canAdmin)) throw new HttpError(409, "trz_done", "Промяната за деня е отразена в ТРЗ — само admin може да я променя.");
      const restNo = await restNoFor(repo, store, m, month, ctx.setup.codes);
      const re = restMarkError({ state: "absent", actual }, p, (a) => restNo([sid].concat((sp && sp.pair_staff_id) || []), ctx.day, a));
      if (re) throw new HttpError(400, "rest_absence", re);
      const note = typeof b.note === "string" && b.note.trim() ? b.note.trim().slice(0, 200) : p.mark.note;
      const up: DailySave["changes_upsert"] = [], del: string[] = [], ids: Record<string, boolean> = {};
      for (const x of who) {
        ids[x.staff_id] = true;
        const desired = markActual({ state: "absent", actual }, x.planned_letter);
        if (desired) {
          const ch = await checkChange(repo, store, m, month, x.staff_id, ctx.day, desired, dailyReason(desired, note), null);
          up.push({ staff_id: x.staff_id, planned_letter: ch.plannedLetter, planned_code: ch.plannedCode, actual: desired, reason: ch.reason, trip_store: null });
        } else if (x.change) del.push(x.change.id);
      }
      const marks = ctx.people.filter((x) => !!x.mark).map((x) => ids[x.staff_id]
        ? { staff_id: x.staff_id, planned_letter: x.planned_letter, state: "absent", actual, trip_store: null, note }
        : { staff_id: x.staff_id, planned_letter: x.mark!.planned_letter, state: x.mark!.state, actual: x.mark!.actual, trip_store: x.mark!.trip_store, note: x.mark!.note });
      await repo.dailySave({ store_name: store, month_id: month.id, day: date, actor: acc.email, actor_name: acc.name, late: ctx.daily.late, correction: null,
        changes_delete: del, changes_upsert: up, marks });
      await audit(repo, acc, "grafik_daily_resolve", store, { month: m.start, date, staff_id: sid, actual, late: date < today });
      return await dailyView(repo, acc, store, m, month, date, today);
    }

    case "daily_range": {
      // Пакет 2Б, т.2 — лист за подпис на дневната присъствена: ден или седмица (до 7 поредни дни,
      // и през границата на месеца — всеки ден спрямо подадения график на своя месец). Само четене.
      const store = await needStore(repo, acc, b.store, "read");
      const from = typeof b.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.from) && parseMonth(b.from.slice(0, 7)) && shiftDate(b.from, 0) === b.from ? b.from : null;
      if (!from) throw new HttpError(400, "bad_request", "Невалидна начална дата.");
      const n = b.days;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 7) throw new HttpError(400, "bad_request", "Дните са от 1 до 7.");
      const dates: string[] = [];
      for (let i = 0; i < n; i++) dates.push(shiftDate(from, i));
      const months: Record<string, Promise<{ month: MonthRow | null; base: DailyBase | null }>> = {};
      const loadMonth = (ym: string) => months[ym] ||= (async () => {
        const m = needMonth(ym), month = await repo.getMonth(store, m.start);
        return { month, base: isFiled(month) ? await dailyBase(repo, store, m, month!, acc) : null };
      })();
      const list = await Promise.all(dates.map(async (d) => {
        const x = await loadMonth(d.slice(0, 7));
        if (!x.base) return { date: d, filed: false, status: x.month ? x.month.status : null, daily: null, people: [], missing: [] };
        const daily = await repo.getDaily(store, d);
        const ctx = dayPeople(x.base, d, daily, daily ? await repo.listMarks(daily.id) : []);
        return { date: d, filed: true, status: x.month!.status, daily, people: ctx.shown, missing: ctx.missing };
      }));
      return { store, from, days: n, today: sofiaToday(nowS), list };
    }

    case "sector_save": {
      // Нов СОБСТВЕН сектор на магазина — admin или регионалният за своя обект. Т.7: име на общ сектор → 409
      // (общият вече се вижда в магазина; скрит ли е — „Покажи“ в „👥 Персонал“).
      const store = await needStore(repo, acc, b.store, "edit");
      if (acc.kind !== "admin" && acc.kind !== "regional") throw new HttpError(403, "forbidden", "Сектор добавят регионалният и admin.");
      const name = sectorName(b.name);
      if (!name || name.length > 60) throw new HttpError(400, "bad_request", "Име на сектора: от 1 до 60 знака.");
      // И изключеният общ: той остава в списъка на обекта заради името на заварените редове.
      const com = (await repo.listCommonSectors()).filter((x) => sectorKey(x.name) === sectorKey(name))[0];
      if (com) throw new HttpError(409, "duplicate", com.active ? "„" + com.name + "“ е в общия списък със сектори — ползвай него."
        : "„" + com.name + "“ е изключен общ сектор — admin може да го включи отново (Администрация → „📆 График“).");
      const sort = typeof b.sort_order === "number" && isFinite(b.sort_order) ? Math.round(b.sort_order) : 500;
      let sec: Sector;
      try { sec = await repo.insertSector({ store_name: store, name, sort_order: sort, created_by: acc.email }); }
      catch (e) {
        if (e instanceof HttpError && e.reason === "db_constraint") throw new HttpError(409, "duplicate", "Секторът „" + name + "“ вече го има в този магазин.");
        throw e;
      }
      await audit(repo, acc, "grafik_sector_create", store, { id: sec.id, name });
      return { sector: sec };
    }

    case "sector_update": {
      // „Следи покритието“ (24.11.2026): сектор без отметка не се брои в „Сектори без човек“ и в
      // червените колони на графика. Сменя го admin или регионалният за своя обект.
      // Т.7 (03.12.2026): за ОБЩ сектор записът е изключение за магазина (grafik_sector_store):
      // track_coverage true / false / null (null → общото) и hidden (скрит за магазина — не и докато в
      // него има ненапуснали хора). Собственият сектор — само track_coverage, в самия ред.
      const store = await needStore(repo, acc, b.store, "edit");
      if (acc.kind !== "admin" && acc.kind !== "regional") throw new HttpError(403, "forbidden", "Сектора сменят регионалният и admin.");
      const id = uuid(b.id, "id");
      const hasTc = b.track_coverage !== undefined, hasHid = b.hidden !== undefined;
      if (!hasTc && !hasHid) throw new HttpError(400, "bad_request", "track_coverage е true или false.");
      if (hasHid && typeof b.hidden !== "boolean") throw new HttpError(400, "bad_request", "hidden е true или false.");
      const cur = await repo.getSector(id);
      if (!cur || (cur.store_name !== store && !(cur.store_name === null && cur.active))) throw new HttpError(404, "not_found", "Секторът не е намерен в този магазин.");
      if (cur.store_name === store) {
        if (typeof b.track_coverage !== "boolean") throw new HttpError(400, "bad_request", "track_coverage е true или false.");
        if (hasHid) throw new HttpError(400, "bad_request", "Собствен сектор не се скрива.");
        const was = cur.track_coverage !== false;   // преди записа — getSector може да върне същия обект
        const sec = await repo.updateSector(id, { track_coverage: b.track_coverage });
        if (!sec) throw new HttpError(404, "not_found", "Секторът не е намерен в този магазин.");
        await audit(repo, acc, "grafik_sector_update", store, { id, name: cur.name, track_coverage: b.track_coverage, was });
        return { sector: sec };
      }
      if (hasTc && b.track_coverage !== null && typeof b.track_coverage !== "boolean") throw new HttpError(400, "bad_request", "track_coverage е true, false или null (общото).");
      const prev = (await repo.listSectorStore(store)).filter((o) => o.sector_id === id)[0] || null;
      const was = { hidden: !!(prev && prev.hidden), track_coverage: prev ? prev.track_coverage : null };
      const next = { hidden: hasHid ? b.hidden as boolean : was.hidden, track_coverage: hasTc ? b.track_coverage as boolean | null : was.track_coverage };
      if (next.hidden && !was.hidden) {
        const n = ((await repo.sectorStaffCounts(sofiaToday(nowS)))[id] || {})[store] || 0;
        if (n > 0) throw new HttpError(409, "in_use", "В „" + cur.name + "“ има " + n + (n === 1 ? " човек" : " души") + " — първо ги премести в друг сектор.");
      }
      const o = await repo.upsertSectorStore({ sector_id: id, store_name: store, hidden: next.hidden, track_coverage: next.track_coverage,
        updated_by: acc.email, updated_at: new Date().toISOString() });
      await audit(repo, acc, "grafik_sector_store_update", store, { id, name: cur.name, ...next, was });
      return { sector: storeSectors([cur], [o])[0] };
    }

    case "common_sector_list": {
      // Т.7: общият списък за веригата — admin. Носи и колко ненапуснали има всеки сектор по магазин,
      // и изключенията (скрит / покритие) на всички магазини.
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const secs = (await repo.listCommonSectors()).sort((x, y) => x.sort_order - y.sort_order || x.name.localeCompare(y.name, "bg"));
      return { sectors: secs, counts: await repo.sectorStaffCounts(sofiaToday(nowS)), overrides: await repo.listSectorStore() };
    }

    case "common_sector_save": {
      // Т.7: нов общ сектор (без id) или промяна (id): name, sort_order, track_coverage, active — само admin.
      // Изключване (active false) — не и докато някъде в него има ненапуснали хора.
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const f: Record<string, unknown> = {};
      if (b.name !== undefined) {
        const name = sectorName(b.name);
        if (!name || name.length > 60) throw new HttpError(400, "bad_request", "Име на сектора: от 1 до 60 знака.");
        f.name = name;
      }
      if (b.sort_order !== undefined) {
        if (typeof b.sort_order !== "number" || !isFinite(b.sort_order)) throw new HttpError(400, "bad_request", "Редът е число.");
        f.sort_order = Math.round(b.sort_order);
      }
      for (const k of ["track_coverage", "active"]) if (b[k] !== undefined) {
        if (typeof b[k] !== "boolean") throw new HttpError(400, "bad_request", k + " е true или false.");
        f[k] = b[k];
      }
      const isNew = b.id === undefined || b.id === null;
      const cur = isNew ? null : await repo.getSector(uuid(b.id, "id"));
      if (!isNew && (!cur || cur.store_name !== null)) throw new HttpError(404, "not_found", "Общият сектор не е намерен.");
      if (isNew && !f.name) throw new HttpError(400, "bad_request", "Име на сектора: от 1 до 60 знака.");
      if (!isNew && !Object.keys(f).length) throw new HttpError(400, "bad_request", "Няма какво да се промени.");
      // Името не бива да съвпада с активен собствен сектор — при ново име И при включване отново
      // (докато общият е изключен, обект може да си е направил собствен със същото име).
      const nm = typeof f.name === "string" ? f.name : (cur && f.active === true && !cur.active ? cur.name : null);
      if (nm !== null) {
        const own = (await repo.listOwnSectors()).filter((x) => x.active && sectorKey(x.name) === sectorKey(nm)).map((x) => x.store_name);
        if (own.length) throw new HttpError(409, "duplicate", "„" + nm + "“ е собствен сектор в " + own.join(", ") + " — двата щяха да се видят един до друг.");
      }
      if (cur && f.active === false && cur.active) {
        const by = (await repo.sectorStaffCounts(sofiaToday(nowS)))[cur.id] || {};
        const used = Object.keys(by).filter((k) => by[k] > 0).sort((x, y) => x.localeCompare(y, "bg"));
        if (used.length) throw new HttpError(409, "in_use", "В „" + cur.name + "“ има хора (" + used.map((k) => k + " " + by[k]).join(", ") + ") — първо ги премести.");
      }
      let sec: Sector | null;
      try {
        sec = isNew ? await repo.insertSector({ store_name: null, name: f.name, sort_order: f.sort_order ?? 500, track_coverage: f.track_coverage ?? true, created_by: acc.email })
          : await repo.updateSector(cur!.id, f);
      } catch (e) {
        if (e instanceof HttpError && e.reason === "db_constraint") throw new HttpError(409, "duplicate", "Общ сектор „" + f.name + "“ вече има.");
        throw e;
      }
      if (!sec) throw new HttpError(404, "not_found", "Общият сектор не е намерен.");
      await audit(repo, acc, isNew ? "grafik_common_sector_create" : "grafik_common_sector_update", null,
        { id: sec.id, name: sec.name, fields: f, was: cur ? { name: cur.name, sort_order: cur.sort_order, track_coverage: cur.track_coverage !== false, active: cur.active } : null });
      return { sector: sec };
    }

    case "position_list": {
      // Длъжности (Станислава, 03.12.2026, т.1): общият списък — admin; хората по магазин (ненапуснали) и
      // изключенията на всички магазини. missing — таблицата още я няма (преди миграцията).
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const list = await repo.listPositions();
      if (list === null) return { positions: [], counts: {}, overrides: [], stores: [], missing: true };
      return { positions: list.slice().sort((x, y) => x.sort_order - y.sort_order || x.name.localeCompare(y.name, "bg")),
        counts: await repo.positionStaffCounts(sofiaToday(nowS)), overrides: await repo.listPositionStore(), stores: await repo.storeNames(), missing: false };
    }

    case "position_save": {
      // Нова длъжност (без id) или промяна (id): name, sort_order, daily_group_id, active — само admin.
      // Име на длъжност, която някой има (и напуснал — името стои в редовете му), не се сменя; изключване —
      // не и докато има ненапуснали с нея. Групата — длъжност без своя група, не самата тя, и не на длъжност,
      // която е група на друга (едно ниво).
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const list = await repo.listPositions();
      if (list === null) throw new HttpError(409, "not_ready", "Списъкът с длъжности още не е в базата (миграцията grafik_positions).");
      const f: Record<string, unknown> = {};
      if (b.name !== undefined) {
        const name = sectorName(b.name);
        if (!name || name.length > 60) throw new HttpError(400, "bad_request", "Име на длъжността: от 1 до 60 знака.");
        f.name = name;
      }
      if (b.sort_order !== undefined) {
        if (typeof b.sort_order !== "number" || !isFinite(b.sort_order)) throw new HttpError(400, "bad_request", "Редът е число.");
        f.sort_order = Math.round(b.sort_order);
      }
      if (b.active !== undefined) {
        if (typeof b.active !== "boolean") throw new HttpError(400, "bad_request", "active е true или false.");
        f.active = b.active;
      }
      if (b.daily_group_id !== undefined) f.daily_group_id = b.daily_group_id === null || b.daily_group_id === "" ? null : uuid(b.daily_group_id, "daily_group_id");
      const isNew = b.id === undefined || b.id === null;
      const cur = isNew ? null : list.filter((x) => x.id === uuid(b.id, "id"))[0] || null;
      if (!isNew && !cur) throw new HttpError(404, "not_found", "Длъжността не е намерена.");
      if (isNew && !f.name) throw new HttpError(400, "bad_request", "Име на длъжността: от 1 до 60 знака.");
      if (!isNew && !Object.keys(f).length) throw new HttpError(400, "bad_request", "Няма какво да се промени.");
      if (typeof f.name === "string" && list.some((x) => x.id !== (cur && cur.id) && sectorKey(x.name) === sectorKey(f.name as string))) {
        throw new HttpError(409, "duplicate", "Длъжност „" + f.name + "“ вече има.");
      }
      if (cur && typeof f.name === "string" && f.name !== cur.name) {
        const all = (await repo.positionStaffCounts("0000-00-00"))[cur.name] || {};   // и напусналите
        const n = Object.keys(all).reduce((s, k) => s + all[k], 0);
        if (n) throw new HttpError(409, "in_use", "„" + cur.name + "“ я имат " + n + " души — името не се сменя (изключи я и добави нова).");
      }
      if (f.daily_group_id) {
        const g = list.filter((x) => x.id === f.daily_group_id)[0];
        if (!g || !g.active) throw new HttpError(400, "bad_request", "Групата е активна длъжност от списъка.");
        if (cur && g.id === cur.id) throw new HttpError(400, "bad_request", "Длъжността не е група на себе си.");
        if (g.daily_group_id) throw new HttpError(400, "bad_request", "„" + g.name + "“ сама се брои в друг ред — избери длъжност без група.");
        if (cur && list.some((x) => x.daily_group_id === cur.id && x.active)) throw new HttpError(409, "is_group", "В реда на „" + cur.name + "“ се броят други длъжности — тя не може да има своя група.");
      }
      if (cur && f.active === false && cur.active) {
        const by = (await repo.positionStaffCounts(sofiaToday(nowS)))[cur.name] || {};
        const used = Object.keys(by).filter((k) => by[k] > 0).sort((x, y) => x.localeCompare(y, "bg"));
        if (used.length) throw new HttpError(409, "in_use", "„" + cur.name + "“ я имат хора (" + used.map((k) => k + " " + by[k]).join(", ") + ") — първо им смени длъжността.");
        if (list.some((x) => x.daily_group_id === cur.id && x.active)) throw new HttpError(409, "is_group", "В реда на „" + cur.name + "“ се броят други длъжности — първо им смени групата.");
      }
      let pos: Position | null;
      try {
        pos = isNew ? await repo.insertPosition({ name: f.name, sort_order: f.sort_order ?? 500, daily_group_id: f.daily_group_id ?? null, created_by: acc.email, updated_by: acc.email })
          : await repo.updatePosition(cur!.id, { ...f, updated_by: acc.email, updated_at: new Date().toISOString() });
      } catch (e) {
        if (e instanceof HttpError && e.reason === "db_constraint") throw new HttpError(409, "duplicate", "Длъжност „" + f.name + "“ вече има.");
        throw e;
      }
      if (!pos) throw new HttpError(404, "not_found", "Длъжността не е намерена.");
      await audit(repo, acc, isNew ? "grafik_position_create" : "grafik_position_update", null,
        { id: pos.id, name: pos.name, fields: f, was: cur ? { name: cur.name, sort_order: cur.sort_order, daily_group_id: cur.daily_group_id, active: cur.active } : null });
      return { position: pos };
    }

    case "position_store": {
      // Изключение по магазин: hidden — длъжността не се предлага в „Персонал“ на магазина. Скриване — не и
      // докато в магазина има ненапуснали с нея. Само admin.
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const list = await repo.listPositions();
      if (list === null) throw new HttpError(409, "not_ready", "Списъкът с длъжности още не е в базата (миграцията grafik_positions).");
      const p = list.filter((x) => x.id === uuid(b.position_id, "position_id"))[0];
      if (!p) throw new HttpError(404, "not_found", "Длъжността не е намерена.");
      const store = typeof b.store === "string" ? b.store : "";
      if ((await repo.storeNames()).indexOf(store) < 0) throw new HttpError(400, "bad_request", "Няма такъв обект: „" + store + "“.");
      if (typeof b.hidden !== "boolean") throw new HttpError(400, "bad_request", "hidden е true или false.");
      if (b.hidden) {
        const n = ((await repo.positionStaffCounts(sofiaToday(nowS)))[p.name] || {})[store] || 0;
        if (n) throw new HttpError(409, "in_use", "В " + store + " „" + p.name + "“ я имат " + n + " души — първо им смени длъжността.");
      }
      const o = await repo.upsertPositionStore({ position_id: p.id, store_name: store, hidden: b.hidden, updated_by: acc.email, updated_at: new Date().toISOString() });
      await audit(repo, acc, "grafik_position_store", store, { id: p.id, name: p.name, hidden: b.hidden });
      return { override: o };
    }

    case "overview": {
      // Етап 1е-1 (решение на Тенчо 04.11.2026): обектите с дружество за месеца; от 26.12.2026 — и тези без
      // ВТР (логистичните складове, ТЦД 2), с no_vtr — не се броят за неподадени. „Извън нормата" —
      // само за подадените (от снимката); за черновите — последната промяна (кой, кога).
      const m = needMonth(b.month);
      const names = await repo.storeNames();
      const sc = await scopeStores(repo, names, m.start);
      const visible = (acc.readAll ? names : names.filter((n) => acc.read.indexOf(n) >= 0)).filter((n) => !!(sc.company[n] || sc.noVtr[n]));
      // ТРЗ (решение на Тенчо 08.12.2026): „Служители“ / „Активни“ — същите числа като за admin, за
      // всички обекти (вкл. черновите; броят се от allMonths). Статусът / подаването / промените — само
      // за подадените (months); за черновата — само статусът, без редове и последна промяна.
      const allMonths = await repo.listMonths(m.start, visible);
      const months = allMonths.filter((r) => acc.kind !== "trz" || hasSubmission(r));
      // ТРЗ: върнатият месец е „подаден“ с последното подаване; за останалите е чернова (с бележка „върнат“).
      const asSub = (r: MonthRow) => isFiled(r) || (acc.kind === "trz" && !!reopenedOf(r));
      const stats = await repo.rowStats(months.map((r) => r.id));
      const chs = await repo.changeStats(months.filter(asSub).map((r) => r.id));   // П3: „промени / неотразени“
      // „Служители“ — активните в месеца (назначен до края му, не напуснал преди началото му; 20.11.2026).
      const staffN: Record<string, number> = {}, activeN: Record<string, number> = {};
      const byStore: Record<string, MonthRow> = {}, byAll: Record<string, MonthRow> = {};
      months.forEach((r) => { byStore[r.store_name] = r; });
      allMonths.forEach((r) => { byAll[r.store_name] = r; });
      {
        // Пакет 1, т.4: „Активни“ — без целия месец Б / НО / майчинство (activeInMonth). Буквите — от графика;
        // за подаден / одобрен — и промените (имат предимство). Месец без график → всички активни.
        const inMonth = (await repo.staffDates(visible)).filter((s) => staffInMonth(s, m.start, m.end));
        const [lets, chg] = await Promise.all([repo.monthLetters(allMonths.map((r) => r.id)), repo.monthChanges(allMonths.filter(isFiled).map((r) => r.id))]);
        const L: Record<string, string[]> = {}, C: Record<string, Record<number, string>> = {};
        lets.forEach((x) => { L[x.month_id + "|" + x.staff_id] = x.letters; });
        chg.forEach((x) => { const k = x.month_id + "|" + x.staff_id; (C[k] = C[k] || {})[x.day] = x.actual; });
        inMonth.forEach((s) => {
          staffN[s.store_name] = (staffN[s.store_name] || 0) + 1;
          const mo = byAll[s.store_name], k = mo ? mo.id + "|" + s.id : "";
          if (outOfStoreHours(s)) return;   // т.6: в „Служители“ — да, в „Активни“ — не
          if (activeInMonth(s, mo ? L[k] : [], mo ? C[k] || {} : {}, m.start, m.days)) activeN[s.store_name] = (activeN[s.store_name] || 0) + 1;
        });
      }
      const who = await repo.userNames(Array.from(new Set(Object.values(stats).map((s) => (s.last_by || "").toLowerCase()).filter(Boolean))));
      const list = visible.map((n) => {
        const r = byStore[n], st = r ? stats[r.id] : null, sub = !!r && asSub(r), reo = reopenedOf(r), trzReo = sub && !!reo;
        const lastBy = st && st.last_by ? st.last_by.toLowerCase() : null;
        return {
          store: n, state: monthState(acc, byAll[n]), company: sc.company[n] || sc.noVtr[n], ...(sc.noVtr[n] ? { no_vtr: noVtrText(sc.noVtr[n]) } : {}), status: r ? (trzReo ? "submitted" : r.status) : byAll[n] ? byAll[n].status : null,
          submitted_at: r ? (trzReo ? reo!.submitted_at : r.submitted_at) : null,
          submitted_by_name: r ? (trzReo ? reo!.submitted_by_name : r.submitted_by_name) : null, rows: st ? st.rows : 0,
          reopened: reo ? { at: reo.at, by_name: reo.by_name, comment: reo.comment || null } : null,
          // Етап Б: одобрението и правата за масовото одобряване / връщане в „🏬 Обекти“.
          approved_at: r && r.status === "approved" ? r.approved_at || null : null,
          approved_by_name: r && r.status === "approved" ? r.approved_by_name || null : null,
          // Две одобрения (16.12.2026): стъпка 1 — кой и кога (и при „одобрен“); правата за двете стъпки.
          regional_approved_at: r && !trzReo && (r.status === "approved_regional" || r.status === "approved") ? r.regional_approved_at || null : null,
          regional_approved_by_name: r && !trzReo && (r.status === "approved_regional" || r.status === "approved") ? r.regional_approved_by_name || null : null,
          can_approve_regional: canApproveRegionalMonth(acc, n, r), can_approve: canApproveMonth(acc, r), can_return: canReturn(acc, n, r),
          correction: r && corrOf(r) ? { state: "draft", from: corrOf(r)!.from, by_name: corrOf(r)!.opened_by_name || null } : null,
          staff: (staffN as Record<string, number>)[n] || 0, active: activeN[n] || 0, can_edit: canEdit(acc, n),
          last_at: st ? st.last_at : null, last_by: lastBy ? (who[lastBy] || lastBy) : null,
          off_norm: sub ? snapshotOffNorm(r!.snapshot) : null,
          changes: sub ? (chs[r!.id] || { n: 0, open: 0 }).n : null, changes_open: sub ? (chs[r!.id] || { n: 0, open: 0 }).open : null,
        };
      });
      return { month: m.start, stores: list, no_company: acc.kind === "admin" ? sc.noCompany : [] };
    }

    // „📤 Месечен отчет по хора“ (Теодор, 07.12.2026; план одобрен 09.12): admin и ТРЗ, всички обекти с дружество
    // и ВТР за месеца (като обзора). Подаден / одобрен → снимката + „Промени“; чернова → буквите + персоналът
    // (браузърът смята с grafik-engine.js и бележи реда „чернова“). ТРЗ при върнат месец — последното подаване
    // (както load_month). Всяко теглене — ред в одита (без dedup), без съдържанието.
    case "report_people": {
      if (acc.kind !== "admin" && acc.kind !== "trz") throw new HttpError(403, "forbidden", "Отчетът по хора е за admin и ТРЗ.");
      const m = needMonth(b.month);
      const names = await repo.storeNames();
      const sc = await scopeStores(repo, names, m.start);
      const visible = (acc.readAll ? names : names.filter((n) => acc.read.indexOf(n) >= 0)).filter((n) => !!sc.company[n]);
      const months = await repo.listMonths(m.start, visible);
      const byStore: Record<string, MonthRow> = {};
      months.forEach((r) => { byStore[r.store_name] = r; });
      const SF = ["id", "short_name", "full_name", "contract_title", "hours_per_day", "hired_on", "left_on", "maternity_from", "maternity_to",
        "pair_id", "pair_part", "official_store", "sort_order", "not_in_store_hours", "under_norm_ok", "under_norm_reason", "first_shift_only"];
      const slim = (x: Staff) => { const o: Record<string, unknown> = {}; SF.forEach((k) => { if (k in x) o[k] = (x as Record<string, unknown>)[k]; }); return o; };
      const stores = await Promise.all(visible.map(async (n) => {
        const mo = byStore[n] || null;
        const view = acc.kind === "trz" && mo ? lastSubmittedView(mo) : null;
        const filed = isFiled(mo) || !!view;
        const snapRow = view ? view.month_row : mo;
        const raw = await repo.setupRaw(n);
        const setup = resolveSetup(raw, m.start, m.end, filed ? seasonPin(snapRow) : null);
        if (filed) {
          const snap = snapRow && isObj(snapRow.snapshot) ? snapRow.snapshot as Record<string, unknown> : {};
          const changes = (await repo.listChanges(mo!.id)).map((c) => ({ staff_id: c.staff_id, day: c.day, actual: c.actual, trip_store: c.trip_store || null, planned_letter: c.planned_letter }));   // 22.12.2026: + planned_letter („Вътрешни реално“)
          // Поправките на ТРЗ (18.12.2026) — отчетът по хора брои като Excel за ТРЗ.
          const fixes = (await repo.listFixes([mo!.id])).map((f) => ({ staff_id: f.staff_id, day: f.day, code: f.code }));
          // 25.12.2026: „Вътрешни реално“ брои и отсъствията от поправките на ТРЗ — планът за деня е буквата при ПОДАВАНЕТО
          // (work_was — сменените след него, вкл. от „Приложи в работния“; върнат месец — от пазеното подаване).
          const cur = view ? view.rows : baseRows(mo!, await repo.listRows(mo!.id));   // започната корекция — буквите на одобрения
          const work_was = (await workFixList(repo, snapRow!, cur)).map((c) => ({ staff_id: c.staff_id, day: c.day, was: c.was }));
          const letters: Record<string, string[]> = {};
          const all = await repo.listStaff(n), emp = empOf(all, m), locked: Record<string, unknown> = {};
          const need = snapRow ? (snapRows(snapRow) || []).some((x) => !!emp[String(x.staff_id)]) : false;   // 29.12.2026: буквите — и за вътрешните часове до датата
          if (need) cur.forEach((x) => { if (emp[x.staff_id] && x.locked) locked[x.staff_id] = x.locked; });
          if (fixes.length || need) {
            cur.forEach((x) => { letters[x.staff_id] = (x.letters || []).slice(); });
            work_was.forEach((c) => { if (letters[c.staff_id]) letters[c.staff_id][c.day - 1] = c.was; });
          }
          // 30.12.2026: дните „К“ по работния график — в снимката са с обикновената смяна; отчетът по хора ги брои оттук.
          const xw = extraWork(setup), trips: Record<string, number[]> = {};
          cur.forEach((x) => { const t = (x.letters || []).flatMap((l, i) => l === "К" || xw[l] === "trip" ? [i + 1] : []); if (t.length) trips[x.staff_id] = t; });
          // 24.12.2026: двойките (човек с 2 договора) — „Вътрешни реално“ дели деня между двата реда (GrafikEngine.realWorkDeltas).
          const pairs = all.filter((x) => isPaired(x) && pairPart(x) === 1).flatMap((a) => all.filter((x) => x.id !== a.id && x.pair_id === a.pair_id && isPaired(x))
            .map((s) => ({ first: a.id, second: s.id, from: s.hired_on || "", to: s.left_on || "" })));
          return { store: n, company: sc.company[n], status: view ? "submitted" : mo!.status, filed: true, setup,
            snapshot: { rows: Array.isArray(snap.rows) ? snap.rows : [], work_days: snap.work_days ?? null, norm: snap.norm ?? null, hours_fill: snap.hours_fill === true }, changes, fixes, pairs, letters, work_was, emp, locked, trips };
        }
        const [staff, rows] = await Promise.all([repo.listStaff(n), mo ? repo.listRows(mo.id) : Promise.resolve([] as RowRec[])]);
        return { store: n, company: sc.company[n], status: mo ? mo.status : null, filed: false, setup,
          staff: staff.filter((x) => staffInMonth(x, m.start, m.end)).map(slim), rows: rows.map((r) => ({ staff_id: r.staff_id, letters: r.letters, locked: r.locked })) };
      }));
      // Т.5: ЕГН — по staff_id, чисто; само в този отговор. Без ключ → egn: null (отчетът тръгва, колоната — празна с бележка).
      const ids: string[] = [];
      stores.forEach((x) => {
        const list = x.filed ? ((x as { snapshot: { rows: { staff_id?: unknown }[] } }).snapshot.rows) : ((x as { staff: { id?: unknown }[] }).staff);
        list.forEach((r) => { const id = (r as { staff_id?: unknown }).staff_id ?? (r as { id?: unknown }).id; if (typeof id === "string" && ids.indexOf(id) < 0) ids.push(id); });
      });
      // 27.12.2026: бонусите за месеца — по staff_id. Човек с бонус, когото го няма в редовете (добавен след „Подай“), идва в
      // bonus_extra — иначе бонусът му тихо липсва в отчета; ЕГН и заплатата му — както на останалите.
      const bonus: Record<string, { sum: number; pending: number; reason: string }> = {}, byB: Record<string, BonusRow[]> = {};
      (await repo.bonusMonth(m.start)).forEach((r) => { (byB[r.staff_id] = byB[r.staff_id] || []).push(r); });
      Object.keys(byB).forEach((sid) => { const t = bonusTotals(byB[sid]); if (t.sum || t.pending) bonus[sid] = t; });
      const missing = Object.keys(bonus).filter((sid) => ids.indexOf(sid) < 0);
      const bonus_extra = (missing.length ? await repo.getStaff(missing) : []).map((x) => ({ staff_id: x.id, store: x.store_name, company: sc.company[x.store_name] || sc.noVtr[x.store_name] || "",
        official_store: x.official_store || null, full_name: x.full_name, contract_title: x.contract_title || "", hours_per_day: x.hours_per_day }));
      bonus_extra.forEach((x) => ids.push(x.staff_id));
      let egn: Record<string, string> | null = {};
      try {
        await egnKey();
        for (const e of await repo.egnGet(ids)) { const v = await egnDecrypt(e.enc, e.staff_id); if (v) egn[e.staff_id] = v; }
      } catch (e) { if (e instanceof HttpError && e.reason === "egn_key_missing") egn = null; else throw e; }
      // 27.12.2026: заплатата, действаща за месеца — по staff_id (на договор); само тук и в salary_list.
      const salary: Record<string, { amount: number; min_wage: boolean; status: string }> = {};
      const byStaff: Record<string, SalaryRow[]> = {};
      (await repo.salaryGet(ids)).forEach((r) => { (byStaff[r.staff_id] = byStaff[r.staff_id] || []).push(r); });
      Object.keys(byStaff).forEach((sid) => { const r = salaryAt(byStaff[sid], m.end); if (r) salary[sid] = { amount: +r.amount, min_wage: r.min_wage, status: r.status }; });
      await repo.gAudit(gEntry(acc, "grafik_report_people", null, m.start.slice(0, 7), true, { stores: stores.length, filed: stores.filter((x) => x.filed).length, egn: egn ? Object.keys(egn).length : null }, null)).catch(() => {});
      return { month: m.start, stores, egn, salary, bonus, bonus_extra };
    }

    // ── Т.5 (09.12.2026): ЕГН — въвеждат и виждат САМО admin и ТРЗ; на екрана — маска; одит без стойността.
    case "egn_list": {
      needEgnAccess(acc);
      const store = await needStore(repo, acc, b.store, "read");
      await egnKey();
      const since = egnSince(nowS);
      const staff = (await repo.listStaff(store)).filter((x) => !x.left_on || String(x.left_on) >= since);
      const got = await repo.egnGet(staff.map((x) => x.id));
      const by: Record<string, string> = {};
      got.forEach((e) => { by[e.staff_id] = e.enc; });
      const out = [];
      for (const x of staff) {
        const v = by[x.id] ? await egnDecrypt(by[x.id], x.id) : null;
        out.push({ id: x.id, full_name: x.full_name, short_name: x.short_name, contract_title: x.contract_title || "", left_on: x.left_on || null,
          pair_id: isPaired(x) ? x.pair_id : null, official_store: x.official_store || null,
          egn: v ? egnMask(v) : null, egn_bad: !!by[x.id] && !v });
      }
      return { store, staff: out };
    }

    case "egn_set": {
      needEgnAccess(acc);
      const store = await needStore(repo, acc, b.store, "read");
      const id = uuid(b.staff_id, "staff_id");
      const all = await repo.listStaff(store);
      const me = all.filter((x) => x.id === id)[0];
      if (!me) throw new HttpError(404, "not_found", "Няма такъв служител в този обект.");
      const ids = egnMates(me, all);
      const v = egnClean(b.egn);
      if (v === "") {
        for (const sid of ids) await repo.egnDel(sid);
        for (const sid of ids) await gaudit(repo, acc, "grafik_egn_set", { store, staff_id: sid, what: "ЕГН изтрито" });
        return { egn: null, staff_ids: ids };
      }
      if (!egnValid(v)) throw new HttpError(400, "egn_invalid", "ЕГН не е валидно — 10 цифри с вярна дата и контролна цифра.");
      for (const sid of ids) await repo.egnPut(sid, await egnEncrypt(v, sid), acc.email);
      for (const sid of ids) await gaudit(repo, acc, "grafik_egn_set", { store, staff_id: sid, what: "ЕГН сменено" });
      return { egn: egnMask(v), staff_ids: ids };
    }

    // Импорт от Excel на ТРЗ (три имена + обект + ЕГН): съвпадение по три имена и обект (обектът в графика
    // ИЛИ „официално на обект“). apply: false → преглед (нищо не се пише); true → записва „нов“ и „смяна“.
    // В отговора — само маски; редът от файла се връща по номер (i), не по стойност.
    case "egn_import": {
      needEgnAccess(acc);
      if (!Array.isArray(b.rows) || !b.rows.length) throw new HttpError(400, "bad_request", "Файлът е празен.");
      if (b.rows.length > 3000) throw new HttpError(400, "bad_request", "Повече от 3000 реда — раздели файла.");
      const apply = b.apply === true;
      await egnKey();
      const names = await repo.storeNames();
      const lc = (t: unknown) => String(t ?? "").trim().replace(/\s+/g, " ").toLowerCase();
      const storeOf: Record<string, string> = {};
      // Справката на ТРЗ (ОМЕКС) пише складовете съкратено: „ЛС Добрич“ = „Логистичен склад Добрич“ (26.12.2026).
      names.forEach((n) => { storeOf[lc(n).replace(/^логистичен склад /, "лс ")] = n; });
      names.forEach((n) => { storeOf[lc(n)] = n; });
      const since = egnSince(nowS);
      const pool: Record<string, Staff[]> = {};
      const poolFor = async (st: string) => {
        if (!pool[st]) {
          const own = await repo.listStaff(st), guests = (await repo.listOfficialGuests(st)) || [];
          const seen: Record<string, 1> = {};
          pool[st] = own.concat(guests).filter((x) => { if (seen[x.id]) return false; seen[x.id] = 1; return !x.left_on || String(x.left_on) >= since; });
        }
        return pool[st];
      };
      type Res = { i: number; status: string; staff_ids?: string[]; egn?: string; old?: string | null };
      const res: Res[] = [];
      const taken: Record<string, number> = {};
      for (let i = 0; i < b.rows.length; i++) {
        const r = (b.rows[i] && typeof b.rows[i] === "object" ? b.rows[i] : {}) as Record<string, unknown>;
        const v = egnClean(r.egn);
        if (!egnValid(v)) { res.push({ i, status: "invalid_egn" }); continue; }
        const st = storeOf[lc(r.store)];
        if (!st) { res.push({ i, status: "no_store", egn: egnMask(v) }); continue; }
        const nm = lc(r.name).replace(/\./g, "");
        const hit = (await poolFor(st)).filter((x) => lc(x.full_name).replace(/\./g, "") === nm);
        if (!hit.length) { res.push({ i, status: "no_match", egn: egnMask(v) }); continue; }
        const pid = isPaired(hit[0]) ? hit[0].pair_id : null;
        if (hit.length > 1 && !(pid && hit.every((x) => x.pair_id === pid))) { res.push({ i, status: "ambiguous", egn: egnMask(v) }); continue; }
        const sids = hit.map((x) => x.id);
        if (sids.some((x) => taken[x] !== undefined)) { res.push({ i, status: "duplicate", egn: egnMask(v), staff_ids: sids }); continue; }
        sids.forEach((x) => { taken[x] = i; });
        res.push({ i, status: "match", staff_ids: sids, egn: v });
      }
      const ids = ([] as string[]).concat(...res.filter((x) => x.status === "match").map((x) => x.staff_ids!));
      const old: Record<string, string | null> = {};
      for (const e of ids.length ? await repo.egnGet(ids) : []) old[e.staff_id] = await egnDecrypt(e.enc, e.staff_id);
      let written = 0;
      for (const x of res) {
        if (x.status !== "match") continue;
        const v = x.egn!, prev = old[x.staff_ids![0]] ?? null;
        x.status = prev === v ? "same" : prev ? "change" : "new";
        x.old = prev ? egnMask(prev) : null;
        if (apply && x.status !== "same") {
          for (const sid of x.staff_ids!) { await repo.egnPut(sid, await egnEncrypt(v, sid), acc.email); await gaudit(repo, acc, "grafik_egn_set", { staff_id: sid, what: "ЕГН сменено", via: "import" }); }
          written++;
        }
        x.egn = egnMask(v);
      }
      const counts: Record<string, number> = {};
      res.forEach((x) => { counts[x.status] = (counts[x.status] || 0) + 1; });
      if (apply) await gaudit(repo, acc, "grafik_egn_import", { rows: res.length, written, counts });
      return { applied: apply, written, counts, rows: res };
    }

    case "admin_get": {
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const t: AdminTable[] = ["companies", "grafik_company_terms", "grafik_store_company", "grafik_extra_days", "grafik_letter_map"];
      const out: Record<string, unknown> = {};
      for (const k of t) out[k] = await repo.adminList(k);
      out.vtrs = await repo.vtrList();             // за избора на ВТР при дружеството (картата в „Администрация“)
      out.stores = await repo.storeNames();
      return out;
    }

    case "admin_save": {
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const table = b.table as AdminTable;
      if (!(typeof table === "string" && ADMIN_FIELDS[table])) throw new HttpError(400, "bad_request", "Непозната таблица.");
      const fields = pick(b.fields, ADMIN_FIELDS[table]);
      let row: unknown;
      if (b.id === undefined || b.id === null) {
        if (ADMIN_INSERTABLE.indexOf(table) < 0) throw new HttpError(400, "bad_request", "В тази таблица не се добавят редове оттук.");
        if (table === "grafik_extra_days") fields.created_by = acc.email;
        row = await repo.adminInsert(table, fields);
      } else {
        row = await repo.adminUpdate(table, uuid(b.id, "id"), fields);
        if (!row) throw new HttpError(404, "not_found", "Записът не е намерен.");
      }
      if (table === "grafik_store_company") {
        const r = row as { store_name: string };
        const raw = await repo.setupRaw(r.store_name);
        const today = new Date().toISOString().slice(0, 10);
        const cur = raw.storeCompany.filter((x) => validAt(x, today))[0];
        await repo.setStoreCompanyRef(r.store_name, cur ? cur.company_id : null);
      }
      await audit(repo, acc, "grafik_admin_save", null, { table, id: b.id || (row as { id?: string })?.id, fields });
      return { row };
    }

    case "admin_delete": {
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const table = b.table as AdminTable;
      if (ADMIN_DELETABLE.indexOf(table) < 0) throw new HttpError(400, "bad_request", "От тази таблица не се трие оттук.");
      const ok = await repo.adminDelete(table, uuid(b.id, "id"));
      if (!ok) throw new HttpError(404, "not_found", "Записът не е намерен.");
      await audit(repo, acc, "grafik_admin_delete", null, { table, id: b.id });
      return { deleted: 1 };
    }

    // ── Смени и букви (т.4): четене — admin / ТРЗ / регионален / „гледа“; запис — admin и ТРЗ.
    case "shifts_get": {
      if (!canShiftsRead(acc)) throw new HttpError(403, "forbidden", "Нямаш достъп до „Смени и букви“.");
      const [vtrs, codes, letters, stores] = await Promise.all([repo.vtrList(), repo.adminList("grafik_vtr_codes"), repo.adminList("grafik_letter_map"), repo.storeNames()]);
      return { vtrs, codes, letters, stores, can_edit: canShiftsWrite(acc) };
    }

    case "regime_list": {
      if (!canShiftsRead(acc)) throw new HttpError(403, "forbidden", "Нямаш достъп до „Смени и букви“.");
      const first = needMonth(b.from);
      const count = b.count === undefined ? 6 : b.count;
      if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > REGIME_MAX_MONTHS) throw new HttpError(400, "bad_request", "Месеците са от 1 до " + REGIME_MAX_MONTHS + ".");
      const months: { key: string; start: string; end: string }[] = [];
      for (let i = 0, y = +first.start.slice(0, 4), mo = +first.start.slice(5, 7); i < count; i++) {
        const key = y + "-" + (mo < 10 ? "0" : "") + mo, pm = parseMonth(key)!;
        months.push({ key, start: pm.start, end: pm.end });
        if (++mo > 12) { mo = 1; y++; }
      }
      const ctx = await regimeCtx(repo, months[0].start, months[months.length - 1].start);
      const names = Array.from(new Set(ctx.sc.map((r) => r.store_name))).sort((a, b2) => a.localeCompare(b2, "bg"));
      // Подаден / одобрен — и сезонът от снимката (filed_season): той важи за месеца, докато не бъде върнат.
      const filed: Record<string, Record<string, string | null>> = {};
      for (const x of months) { filed[x.key] = {}; (await regimeFiledRows(repo, x.start, names)).forEach((r) => { filed[x.key][r.store_name] = seasonPin(r); }); }
      const stores = names.map((n) => {
        const cells: Record<string, unknown> = {};
        months.forEach((x) => { const f = n in filed[x.key]; cells[x.key] = { ...regimeCell(ctx, n, x), filed: f, filed_season: f ? filed[x.key][n] : null }; });
        const last = cells[months[months.length - 1].key] as { company_id: string | null; company: string | null };
        return { store: n, company_id: last.company_id, company: last.company, cells };
      });
      return { months: months.map((x) => x.key), stores, can_edit: canShiftsWrite(acc) };
    }

    case "regime_save":
    case "regime_clear": {
      if (!canShiftsWrite(acc)) throw new HttpError(403, "forbidden", "Режима по обекти записват admin и ТРЗ.");
      const m = needMonth(b.month);
      const ctx = await regimeCtx(repo, m.start, m.start);
      const stores = regimeStores(b.stores, Array.from(new Set(ctx.sc.map((r) => r.store_name))));
      const prev: Record<string, string | null> = {};
      stores.forEach((n) => { const r = ctx.regimes.filter((x) => x.store_name === n && x.month === m.start)[0]; prev[n] = r ? r.regime : null; });
      if (b.action === "regime_clear") {
        const gone = await repo.deleteRegimes(stores, m.start);
        await audit(repo, acc, "grafik_regime_clear", null, { month: m.start, stores, removed: gone.map((r) => ({ store: r.store_name, regime: r.regime, basis: r.basis })) });
        return { deleted: gone.length, filed: await regimeFiled(repo, m.start, stores) };
      }
      if (typeof b.regime !== "string" || !b.regime) throw new HttpError(400, "bad_request", "Избери режим.");
      const regime = b.regime;
      const basis = typeof b.basis === "string" ? b.basis.trim() : "";
      if (!basis) throw new HttpError(400, "basis", "Основанието е задължително (напр. „Заповед № 32 / 22.12.2026“).");
      if (basis.length > 200) throw new HttpError(400, "basis", "Основанието е до 200 знака.");
      const errs: string[] = [];
      stores.forEach((n) => {
        const c = regimeCell(ctx, n, m);
        if (!c.season) errs.push(n + ": няма дружество / ВТР за месеца");
        else if (c.allowed.indexOf(regime) < 0) errs.push(n + ": за " + m.start.slice(0, 7) + " режимът е един от " + c.labels.map((l) => l.label).join(", "));
      });
      if (errs.length) throw new HttpError(400, "regime_season", "Режимът не е записан:\n· " + errs.join("\n· "), { stores: errs });
      const at = new Date().toISOString();
      await repo.upsertRegimes(stores.map((n) => ({ store_name: n, month: m.start, regime, basis, set_by: acc.email, set_by_name: acc.name, set_at: at })));
      await audit(repo, acc, "grafik_regime_set", null, { month: m.start, regime, basis, stores, prev });
      return { saved: stores.length, filed: await regimeFiled(repo, m.start, stores) };
    }

    case "code_save": {
      if (!canShiftsWrite(acc)) throw new HttpError(403, "forbidden", "Кодовете сменят admin и ТРЗ.");
      if (!isObj(b.fields)) throw new HttpError(400, "bad_request", "fields трябва да е обект.");
      const f = b.fields;
      let row: unknown;
      if (b.id === undefined || b.id === null) {
        const vtr = uuid(f.vtr_id, "vtr_id");
        if (!(await repo.vtrList()).some((x) => x.id === vtr)) throw new HttpError(400, "bad_request", "Непознато ВТР.");
        const code = typeof f.code === "string" ? f.code.trim() : "";
        if (!code || code.length > 12 || /\s/.test(code)) throw new HttpError(400, "bad_request", "Код: от 1 до 12 знака, без интервал.");
        const kind = String(f.kind || "work");
        if ((SHIFT_KINDS as readonly string[]).indexOf(kind) < 0) throw new HttpError(400, "bad_request", "Вид: work / absence / trip.");
        const hours = f.hours === null || f.hours === undefined || f.hours === "" ? null : f.hours;
        if (kind === "work" && !halfStep(hours, 12)) throw new HttpError(400, "bad_request", "Часове: от 0,5 до 12, през 0,5.");
        if (kind !== "work" && hours !== null) throw new HttpError(400, "bad_request", "Отсъствие / командировка — без часове.");
        const seasons = f.seasons === null || f.seasons === undefined ? null : f.seasons;
        if (seasons !== null && !(Array.isArray(seasons) && seasons.length && seasons.every((x) => x === "Л" || x === "З") && new Set(seasons).size === seasons.length)) {
          throw new HttpError(400, "bad_request", "Сезони: Л и/или З, или празно (всички).");
        }
        const [st, en] = optTimes(f.start_time, f.end_time);
        if (kind !== "work" && st) throw new HttpError(400, "bad_request", "Часът от–до е само за работен код.");
        const legend = f.legend === null || f.legend === undefined ? null : String(f.legend).trim().slice(0, 200) || null;
        const vf = optDate(f.valid_from, "валиден от");
        const sort = typeof f.sort_order === "number" && isFinite(f.sort_order) ? Math.round(f.sort_order) : 500;
        const fields = { vtr_id: vtr, code, kind, hours, seasons, start_time: st, end_time: en, legend, sort_order: sort, valid_from: vf };
        try { row = await repo.adminInsert("grafik_vtr_codes", fields); }
        catch (e) {
          if (e instanceof HttpError && e.reason === "db_constraint") throw new HttpError(409, "duplicate", "Код „" + code + "“ със същата „валиден от“ вече го има — сложи друга дата.");
          throw e;
        }
        await audit(repo, acc, "grafik_code_create", null, fields);
      } else {
        // Записан код: само край на валидността, легенда и ред. Часовете / от–до — с нов ред.
        const id = uuid(b.id, "id");
        const allowed = ["valid_to", "legend", "sort_order"];
        const bad = Object.keys(f).filter((k) => allowed.indexOf(k) < 0);
        if (bad.length) throw new HttpError(400, "bad_request", "Записан код не се променя (" + bad.join(", ") + ") — добави нов ред с „валиден от“.");
        const cur = ((await repo.adminList("grafik_vtr_codes")) as Record<string, unknown>[]).filter((x) => x.id === id)[0];
        if (!cur) throw new HttpError(404, "not_found", "Кодът не е намерен.");
        const upd: Record<string, unknown> = {};
        if ("valid_to" in f) {
          upd.valid_to = optDate(f.valid_to, "валиден до");
          if (upd.valid_to && cur.valid_from && (upd.valid_to as string) < (cur.valid_from as string)) throw new HttpError(400, "bad_request", "„Валиден до“ е преди „валиден от“.");
        }
        if ("legend" in f) upd.legend = f.legend === null ? null : String(f.legend).trim().slice(0, 200) || null;
        if ("sort_order" in f) {
          if (typeof f.sort_order !== "number" || !isFinite(f.sort_order)) throw new HttpError(400, "bad_request", "Редът е число.");
          upd.sort_order = Math.round(f.sort_order);
        }
        if (!Object.keys(upd).length) throw new HttpError(400, "bad_request", "fields е празен.");
        row = await repo.adminUpdate("grafik_vtr_codes", id, upd);
        if (!row) throw new HttpError(404, "not_found", "Кодът не е намерен.");
        await audit(repo, acc, "grafik_code_update", null, { id, code: cur.code, was: { valid_to: cur.valid_to ?? null, legend: cur.legend ?? null, sort_order: cur.sort_order ?? null }, fields: upd });
      }
      return { row };
    }

    case "letter_save": {
      if (!canShiftsWrite(acc)) throw new HttpError(403, "forbidden", "Буквите сменят admin и ТРЗ.");
      if (!isObj(b.fields)) throw new HttpError(400, "bad_request", "fields трябва да е обект.");
      const f = b.fields;
      const all = (await repo.adminList("grafik_letter_map")) as Record<string, unknown>[];
      const isNew = b.id === undefined || b.id === null;
      const id = isNew ? null : uuid(b.id, "id");
      const cur = id ? all.filter((x) => x.id === id)[0] : null;
      if (id && !cur) throw new HttpError(404, "not_found", "Редът не е намерен.");
      // Ключът (ВТР, магазин, буква, вид ден, договор, валиден от) се задава при създаване; после — не.
      const KEY = ["vtr_id", "store_name", "letter", "day_kind", "hours_per_day", "valid_from"];
      const EDIT = ["code", "valid_to", "internal_hours", "internal_start", "internal_end", "flex", "in_hint"];
      const bad = Object.keys(f).filter((k) => (isNew ? KEY.concat(EDIT) : EDIT).indexOf(k) < 0);
      if (bad.length) throw new HttpError(400, "bad_request", (isNew ? "Непозволено поле: " : "Не се сменя на записан ред (добави нов): ") + bad.join(", ") + ".");
      const r: Record<string, unknown> = isNew ? {} : { ...cur };
      if (isNew) {
        r.vtr_id = uuid(f.vtr_id, "vtr_id");
        if (!(await repo.vtrList()).some((x) => x.id === r.vtr_id)) throw new HttpError(400, "bad_request", "Непознато ВТР.");
        const st = f.store_name === undefined || f.store_name === null || f.store_name === "" ? null : f.store_name;
        if (st !== null && (typeof st !== "string" || (await repo.storeNames()).indexOf(st) < 0)) throw new HttpError(400, "bad_request", "Непознат магазин.");
        r.store_name = st;
        const letter = typeof f.letter === "string" ? f.letter.trim().toUpperCase() : "";
        if (!LETTER_RE.test(letter) || HOURS_RE.test(letter)) throw new HttpError(400, "bad_request", "Буква: 1–4 главни букви / цифри, започва с буква; може и „/“ + 1–2 знака (напр. ЗД/1).");
        r.letter = letter;
        if ((DAY_KINDS as readonly string[]).indexOf(String(f.day_kind)) < 0) throw new HttpError(400, "bad_request", "Вид ден: Л, З1, З2 или Н.");
        r.day_kind = f.day_kind;
        const hpd = f.hours_per_day === undefined || f.hours_per_day === null || f.hours_per_day === "" ? null : f.hours_per_day;
        if (hpd !== null && !(halfStep(hpd, 7.5))) throw new HttpError(400, "bad_request", "Договор: празно (8 ч.) или от 0,5 до 7,5 ч.");
        r.hours_per_day = hpd;
        r.valid_from = optDate(f.valid_from, "валиден от");
        r.valid_to = null;
      }
      if ("code" in f) {
        if (typeof f.code !== "string" || !f.code.trim()) throw new HttpError(400, "bad_request", "Кодът е задължителен.");
        r.code = f.code.trim();
      }
      if ("valid_to" in f) r.valid_to = optDate(f.valid_to, "валиден до");
      if (r.valid_to && r.valid_from && (r.valid_to as string) < (r.valid_from as string)) throw new HttpError(400, "bad_request", "„Валиден до“ е преди „валиден от“.");
      if ("internal_hours" in f) {
        const ih = f.internal_hours === null || f.internal_hours === "" ? null : f.internal_hours;
        if (ih !== null && !halfStep(ih, 12)) throw new HttpError(400, "bad_request", "Вътрешни часове: от 0,5 до 12, през 0,5.");
        r.internal_hours = ih;
      }
      if ("internal_start" in f || "internal_end" in f) {
        const [a, z] = optTimes("internal_start" in f ? f.internal_start : r.internal_start, "internal_end" in f ? f.internal_end : r.internal_end);
        r.internal_start = a; r.internal_end = z;
      }
      for (const k of ["flex", "in_hint"]) {
        if (k in f) {
          if (f[k] !== null && typeof f[k] !== "boolean") throw new HttpError(400, "bad_request", k + " е да / не / празно.");
          r[k] = f[k];
        }
      }
      if (!r.code) throw new HttpError(400, "bad_request", "Кодът е задължителен.");
      // Кодът — за същото ВТР и валиден в първия ден на реда (или днес, ако редът е без начало).
      const at = (r.valid_from as string | null) || new Date().toISOString().slice(0, 10);
      const codes = (await repo.adminList("grafik_vtr_codes")) as (Dated & { vtr_id: string; code: string; hours: number | null; kind: string; seasons: string[] | null })[];
      const code = codes.filter((c) => c.vtr_id === r.vtr_id && c.code === r.code && validAt(c, at))[0] || null;
      // Изключение „извън сезона“: само admin, само ред на магазин, с отметка и причина (≥ 5 знака).
      const os = offSeason(String(r.day_kind), code);
      const osReason = typeof b.off_season_reason === "string" ? b.off_season_reason.trim() : "";
      if (os && b.off_season === true) {
        if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Код извън сезона — само admin.");
        if (!r.store_name) throw new HttpError(400, "off_season_general", "Код извън сезона — само за ред на магазин, не за общия.");
        if (osReason.length < OFF_SEASON_REASON_MIN) throw new HttpError(400, "off_season_reason", "Код извън сезона — напиши причина (поне " + OFF_SEASON_REASON_MIN + " знака).");
      } else if (os && acc.canAdmin && r.store_name) {
        throw new HttpError(400, "off_season", "Кодът „" + r.code + "“ е само за сезон " + code!.seasons!.join(", ") + " — не и за „" + r.day_kind + "“. За магазина може като изключение: отметка „извън сезона“ и причина.");
      }
      const osOk = os && b.off_season === true;
      const err = letterRowError({ day_kind: String(r.day_kind), hours_per_day: r.hours_per_day === null || r.hours_per_day === undefined ? null : +(r.hours_per_day as number),
        internal_hours: r.internal_hours === null || r.internal_hours === undefined ? null : +(r.internal_hours as number), code: String(r.code) }, code, isNew, osOk);
      // Нов работен ред — с вътрешни часове; заварен ред с NULL (подразбирането в кода) може да се редактира и без тях.
      if (err) throw new HttpError(400, "bad_request", err);
      const nowIso = new Date().toISOString();
      let row: unknown;
      if (isNew) {
        const fields: Record<string, unknown> = { vtr_id: r.vtr_id, store_name: r.store_name, letter: r.letter, day_kind: r.day_kind, hours_per_day: r.hours_per_day,
          code: r.code, valid_from: r.valid_from, valid_to: r.valid_to, internal_hours: r.internal_hours ?? null, internal_start: r.internal_start ?? null,
          internal_end: r.internal_end ?? null, flex: r.flex ?? null, in_hint: r.in_hint ?? null, updated_at: nowIso, updated_by: acc.email };
        try { row = await repo.adminInsert("grafik_letter_map", fields); }
        catch (e) {
          if (e instanceof HttpError && e.reason === "db_constraint") throw new HttpError(409, "duplicate", "Ред за „" + r.letter + "“ / " + r.day_kind + (r.store_name ? " / " + r.store_name : " (общ)") + " със същия договор и „валиден от“ вече го има — редактирай него.");
          throw e;
        }
        await audit(repo, acc, "grafik_letter_create", (r.store_name as string) || null, osOk ? { ...fields, off_season: true, off_season_reason: osReason } : fields);
      } else {
        const upd: Record<string, unknown> = { updated_at: nowIso, updated_by: acc.email };
        for (const k of EDIT) upd[k] = r[k] ?? null;
        row = await repo.adminUpdate("grafik_letter_map", id!, upd);
        if (!row) throw new HttpError(404, "not_found", "Редът не е намерен.");
        const was: Record<string, unknown> = {};
        for (const k of EDIT) was[k] = cur![k] ?? null;
        await audit(repo, acc, "grafik_letter_update", (cur!.store_name as string) || null, { id, letter: cur!.letter, day_kind: cur!.day_kind, was, fields: upd,
          ...(osOk ? { off_season: true, off_season_reason: osReason } : {}) });
      }
      return { row };
    }

    case "letter_delete": {
      // Трие се само ред на магазин (тогава важи общият). Общият ред се спира с „валиден до“.
      if (!canShiftsWrite(acc)) throw new HttpError(403, "forbidden", "Буквите сменят admin и ТРЗ.");
      const id = uuid(b.id, "id");
      const cur = ((await repo.adminList("grafik_letter_map")) as Record<string, unknown>[]).filter((x) => x.id === id)[0];
      if (!cur) throw new HttpError(404, "not_found", "Редът не е намерен.");
      if (!cur.store_name) throw new HttpError(400, "bad_request", "Общ ред не се трие — сложи „валиден до“.");
      const ok = await repo.adminDelete("grafik_letter_map", id);
      if (!ok) throw new HttpError(404, "not_found", "Редът не е намерен.");
      await audit(repo, acc, "grafik_letter_delete", cur.store_name as string, { id, row: cur });
      return { deleted: 1 };
    }

    // ── Ролите (grafik_access: view / trz / edit, 27.11.2026) — само admin, всяка промяна в одита.
    // Собственият имейл не се пипа: махнат — admin губи модула; сменен на view / trz — губи
    // администрацията (ролята в графика има предимство) и не може да го върне сам.
    case "access_list": {
      // Списъкът и състоянието на ПИН-овете — admin и който може да нулира ПИН (Теодор, view).
      if (!acc.canAdmin && !acc.canResetPin) throw new HttpError(403, "forbidden", "Само admin.");
      const [rows, pins] = await Promise.all([repo.listAccess(), repo.pinStates()]);
      return {
        rows,
        pins: pins.map((p) => ({ user_id: p.user_id, email: p.email ? p.email.toLowerCase() : null, state: pinStateOf(p, nowS), fails: p.fails,
          locked_until: p.locked_until, set_at: p.set_at || null, last_ok_at: p.last_ok_at || null })),
      };
    }

    case "access_add": {
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      // role — от 27.11.2026; list: beta / trz — старата карта (браузър отпреди пуша), beta = edit.
      const role = needRole(b.role !== undefined ? b.role : b.list === "beta" ? "edit" : b.list);
      const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
      if (!ACCESS_EMAIL_RE.test(email)) throw new HttpError(400, "bad_email", "Невалиден имейл.");
      if (email === acc.email) throw new HttpError(409, "self", "Собствения си имейл не променяш оттук — би загубил достъпа до администрацията.");
      const rows = await repo.listAccess();
      const had = roleOf(rows, email);
      if (had) throw new HttpError(409, "duplicate", "Имейлът вече има роля (" + ROLE_LABEL[had] + ") — смени я в реда му.");
      const note = typeof b.note === "string" && b.note.trim() ? b.note.trim().slice(0, 200) : null;
      const row = await repo.insertAccess({ list: role, email, note, created_by: acc.email });
      await audit(repo, acc, "grafik_access_add", null, { list: role, email, note });
      return { row };
    }

    case "access_set": {
      // Смяна на ролята на един ред (и „може да нулира ПИН“) — само admin; своя ред — не.
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const id = uuid(b.id, "id");
      const cur = (await repo.listAccess()).filter((r) => r.id === id)[0];
      if (!cur) throw new HttpError(404, "not_found", "Записът не е намерен.");
      if (cur.email === acc.email) throw new HttpError(409, "self", "Собствения си имейл не променяш оттук — би загубил достъпа до администрацията.");
      const fields: Record<string, unknown> = {};
      if (b.role !== undefined) fields.list = needRole(b.role);
      if (b.can_reset_pin !== undefined) {
        if (typeof b.can_reset_pin !== "boolean") throw new HttpError(400, "bad_request", "can_reset_pin е true или false.");
        fields.can_reset_pin = b.can_reset_pin;
      }
      if (!Object.keys(fields).length) throw new HttpError(400, "bad_request", "Няма какво да се смени.");
      const row = await repo.updateAccess(id, fields);
      if (!row) throw new HttpError(404, "not_found", "Записът не е намерен.");
      await audit(repo, acc, "grafik_access_set", null, { email: cur.email, was: { list: cur.list, can_reset_pin: cur.can_reset_pin === true }, set: fields });
      return { row };
    }

    case "access_remove": {
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const id = uuid(b.id, "id");
      const cur = (await repo.listAccess()).filter((r) => r.id === id)[0];
      if (!cur) throw new HttpError(404, "not_found", "Записът не е намерен.");
      if (cur.email === acc.email) throw new HttpError(409, "self", "Собствения си имейл не променяш оттук — би загубил достъпа до администрацията.");
      if (!(await repo.deleteAccess(id))) throw new HttpError(404, "not_found", "Записът не е намерен.");
      await audit(repo, acc, "grafik_access_remove", null, { list: cur.list, email: cur.email });
      return { deleted: 1 };
    }

    // ── „📨 Кой получава писмата за обекта“ (grafik_notify_extra, 23.12.2026) — само admin.
    case "notify_extra_list": {
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const rows = await repo.listNotifyExtra();
      const people = await repo.usersByEmails(Array.from(new Set(rows.map((r) => r.email))));
      const by: Record<string, { name: string; active: boolean }> = {};
      people.forEach((u) => { by[String(u.email || "").trim().toLowerCase()] = { name: String(u.display_name || ""), active: u.active !== false }; });
      // active: false — неактивен или изтрит акаунт: редът стои, но писма не получава.
      return { rows: rows.map((r) => ({ ...r, name: by[r.email] ? by[r.email].name : "", active: !!by[r.email] && by[r.email].active })) };
    }

    case "notify_extra_add": {
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
      if (!ACCESS_EMAIL_RE.test(email)) throw new HttpError(400, "bad_email", "Невалиден имейл.");
      const stores = Array.isArray(b.stores) ? Array.from(new Set(b.stores.map((s) => String(s)))) : [];
      if (!stores.length) throw new HttpError(400, "bad_request", "Избери поне един обект.");
      const names = await repo.storeNames();
      const bad = stores.filter((s) => names.indexOf(s) < 0);
      if (bad.length) throw new HttpError(400, "bad_request", "Няма такъв обект: " + bad.join(", ") + ".");
      if (!(await repo.usersByEmails([email])).some((u) => u.active !== false)) throw new HttpError(400, "no_user", "Няма активен потребител с този имейл.");
      const added = (await repo.insertNotifyExtra(stores.map((store_name) => ({ email, store_name, created_by: acc.email })))).map((r) => r.store_name);
      if (!added.length) throw new HttpError(409, "duplicate", "Вече получава писмата за " + stores.join(", ") + ".");
      await audit(repo, acc, "grafik_notify_extra_add", added.length === 1 ? added[0] : null, { email, stores: added });
      return { added };
    }

    case "notify_extra_remove": {
      if (!acc.canAdmin) throw new HttpError(403, "forbidden", "Само admin.");
      const ids = Array.isArray(b.ids) ? Array.from(new Set(b.ids.map((x) => uuid(x, "id")))) : [];
      if (!ids.length || ids.length > 100) throw new HttpError(400, "bad_request", "Липсва запис.");
      const gone = await repo.deleteNotifyExtra(ids);
      if (!gone.length) throw new HttpError(404, "not_found", "Записът не е намерен.");
      for (const email of Array.from(new Set(gone.map((r) => r.email)))) {
        const st = gone.filter((r) => r.email === email).map((r) => r.store_name);
        await audit(repo, acc, "grafik_notify_extra_remove", st.length === 1 ? st[0] : null, { email, stores: st });
      }
      return { deleted: gone.length };
    }

    // ── Документи към отсъствия (25.12.2026): качване по подписан адрес, както в kasa-api.
    case "doc_upload_url": {
      const t = await docTarget(repo, acc, b);
      if (typeof b.size !== "number" || !Number.isInteger(b.size) || b.size < 1) throw new HttpError(400, "bad_request", "Невалиден размер на файла.");
      if (b.size > DOC_MAX_BYTES) throw new HttpError(400, "too_big", DOC_TOO_BIG);
      const ext = typeof b.mime === "string" && Object.prototype.hasOwnProperty.call(DOC_MIMES, b.mime) ? DOC_MIMES[b.mime] : "";
      if (!ext) throw new HttpError(400, "bad_type", DOC_BAD_TYPE);
      if (b.plan !== undefined) {                                  // етап 2: отказът е преди качването
        const c = await docCtx(repo, t.store, t.m, { staff_id: t.sid, date_from: t.from, date_to: t.to, doc_type: t.type });
        await docCheck(repo, acc, c, docWant(c, b.plan));
      }
      const path = t.storeId + "/" + t.ym + "/" + crypto.randomUUID() + "." + ext;
      const url = await repo.docSignUpload(path);
      if (!url) throw new HttpError(500, "upload_url", "Хранилището не даде адрес за качване — опитай пак.");
      return { path, upload_url: url };
    }

    // Другият месец на документ през два месеца: сравнението му (docPlan) — без да се зарежда целият. Само чете.
    case "doc_plan": {
      const t = await docTarget(repo, acc, b, false);
      const c = await docCtx(repo, t.store, t.m, { staff_id: t.sid, date_from: t.from, date_to: t.to, doc_type: t.type });
      return { month: t.m.start, filed: c.filed, status: c.month ? c.month.status : "draft", can_apply: canEdit(acc, t.store), plan: c.plan };
    }

    // Обектът и месецът на пътя трябва да са тези от тялото; размерът и видът — от хранилището. Повторно → 409.
    case "doc_register": {
      const p = typeof b.path === "string" ? DOC_PATH.exec(b.path) : null;
      if (!p) throw new HttpError(400, "bad_path", "Невалиден път на файла.");
      let d: DocRow, c: DocCtx | null = null, w: DocWant = { items: [], note: null };
      try {
        const t = await docTarget(repo, acc, b);
        if (p[1] !== t.storeId || p[2] !== t.ym) throw new HttpError(400, "bad_path", "Файлът е качен за друг обект или месец.");
        const info = await repo.docInfo(p[0]);
        if (!info) throw new HttpError(404, "no_file", "Файлът не е качен в хранилището — качи го пак.");
        if (!(info.size > 0) || info.size > DOC_MAX_BYTES) throw new HttpError(400, "too_big", DOC_TOO_BIG);
        if (DOC_MIMES[info.mime] !== p[3]) throw new HttpError(400, "bad_type", DOC_BAD_TYPE);
        if (b.plan !== undefined) {
          if ((await repo.listDocs(t.store, t.m.start)).some((x) => x.file_path === p[0])) throw new HttpError(409, "already_registered", "Този файл вече е записан.");
          c = await docCtx(repo, t.store, t.m, { staff_id: t.sid, date_from: t.from, date_to: t.to, doc_type: t.type });
          w = docWant(c, b.plan);
          await docCheck(repo, acc, c, w);
        }
        d = await repo.insertDoc({ store_name: t.store, month: t.m.start, staff_id: t.sid, date_from: t.from, date_to: t.to, doc_type: t.type,
          file_path: p[0], file_name: t.fileName, file_size: info.size, mime: info.mime, uploaded_by: acc.name || acc.email,
          // Черновата още не е сменена: бележката стои, докато нанасянето не мине.
          ...(c ? (w.items.length ? (c.filed ? docPending(w) : { mismatch_note: DOC_FAIL_TXT }) : { mismatch_note: w.note }) : {}) });
      } catch (e) {
        const dup = e instanceof HttpError && (e.reason === "already_registered" || (e.reason === "db_constraint" && /file_path/.test(e.message)));
        if (dup) throw new HttpError(409, "already_registered", "Този файл вече е записан.");
        if (e instanceof HttpError && e.status < 500) await docOrphan(repo, acc, b, p);
        throw e;
      }
      await repo.gAudit(docEntry(acc, "grafik_doc_upload", d)).catch((e) => console.error("grafik_doc_upload audit:", e));
      if (!c || !w.items.length) return { document: docView(d) };
      try {
        if (c.filed) await docEvt(repo, acc, "grafik_doc_propose", d, { cells: w.items });
        else d = await docApplyDraft(repo, acc, c, d, w);
      } catch (e) {
        console.error("grafik_doc_register apply:", e);
        if (c.filed) return { document: docView(d) };              // предложението е записано с реда; паднал е само одитът
        return { document: docView(d), apply_error: e instanceof HttpError ? e.message : "Вътрешна грешка." };
      }
      return { document: docView(d) };
    }

    // „Нанеси“ за вече качен документ: черновата → в графика; подаден / одобрен → предложение до ТРЗ.
    case "doc_apply": {
      const d = await docById(repo, acc, b, canDocWrite, "grafik_doc_apply");
      await docDoneStop(repo, acc, d, "grafik_doc_apply");
      const m = needMonth(d.month.slice(0, 7)), c = await docCtx(repo, d.store_name, m, d);
      if (c.filed && d.apply_state === "pending_trz") throw new HttpError(409, "already_proposed", "Предложението вече чака ТРЗ.");
      // Отказът важи за това подаване; след ново подаване (и при махната поправка на приет документ) се предлага пак.
      if (c.filed && d.apply_state === "rejected" && !(Date.parse(String(c.month!.submitted_at || "")) > Date.parse(String(d.reviewed_at || "")))) throw new HttpError(409, "already_proposed", "ТРЗ вече са отказали този документ.");
      const w = docWant(c, isObj(b.plan) ? { ...b.plan, apply: true } : null);
      if (!w.items.length) throw new HttpError(400, "nothing", "Няма какво да се нанесе — избери смяна за освободения ден.");
      await docCheck(repo, acc, c, w);
      if (!c.filed) return { document: docView(await docApplyDraft(repo, acc, c, d, w)) };
      await docEvt(repo, acc, "grafik_doc_propose", d, { cells: w.items });
      const r = await repo.updateDoc(d.id, docPending(w), d.apply_state || null, !d.processed_at);   // обработен междувременно → отказ
      if (!r) { await docEvt(repo, acc, "grafik_doc_propose", d, { reason: "plan_changed" }, false).catch(() => {}); throw new HttpError(409, "plan_changed", DOC_STALE_TXT); }
      if (d.processed_at) await docEvt(repo, acc, "grafik_doc_unprocess", d, { reason: "proposed" }).catch((e) => console.error("grafik_doc_unprocess audit:", e));   // admin: предложението сваля „обработен“
      return { document: docView(r) };
    }

    // Предложенията: „Приеми“ (всичко или нищо) / „Откажи“ с причина — ТРЗ и admin.
    case "doc_review": return await docReview(repo, acc, b);

    case "doc_process": return await docProcess(repo, acc, b);

    case "doc_list": {
      const store = await needStore(repo, acc, b.store, "read");
      if (!canDocRead(acc, store)) throw new HttpError(403, "forbidden_store", "Нямате достъп до документите на този обект.");
      const m = needMonth(b.month), can = canDocProcess(acc, store);
      const orphans = can ? await docOrphans(repo, store, m).then((l) => l.length, (e) => { console.error("doc_list orphans:", e); return null; }) : undefined;
      return { store, month: m.start, ...(can ? { orphans } : {}), can_process: can, can_delete_done: acc.canAdmin, can_upload: canDocWrite(acc, store), can_apply: canDocWrite(acc, store) && canEdit(acc, store), can_review: acc.kind === "trz" || acc.canAdmin, documents: (await docSpans(repo, store, m, await repo.listDocs(store, m.start))).map(docView) };
    }

    case "doc_orphans_clean": {
      const store = await needStore(repo, acc, b.store, "read"), m = needMonth(b.month);
      if (!canDocProcess(acc, store)) throw new HttpError(403, "forbidden_store", "Файловете без запис чистят ТРЗ и admin.");
      const list = await docOrphans(repo, store, m);
      if (list.length) await repo.gAudit(gEntry(acc, "grafik_doc_orphans_clean", store, m.start.slice(0, 7), true, { files: list.map((p) => p.split("/")[2]) }, null));
      for (const p of list) await repo.docRemove(p);
      return { deleted: list.length };
    }

    // Одитът е условие за линка: не се ли запише кой отваря — линк няма.
    case "doc_url": {
      const d = await docById(repo, acc, b, canDocRead, "grafik_doc_open");
      const url = await repo.docSignUrl(d.file_path, DOC_URL_SECONDS);
      if (!url) throw new HttpError(404, "no_file", "Файлът не е намерен в хранилището.");
      await repo.gAudit(docEntry(acc, "grafik_doc_open", d));
      return { url, expires_in: DOC_URL_SECONDS };
    }

    // Първо редът, с условие „още не е обработен“ (26.12.2026): отбележи ли го ТРЗ в същия миг, нищо не се трие. Паднал след това файл
    // не е невидим — излиза във „файлове без запис“.
    case "doc_delete": {
      const d = await docById(repo, acc, b, canDocWrite, "grafik_doc_delete");
      await docDoneStop(repo, acc, d, "grafik_doc_delete");
      if (!(await repo.deleteDoc(d.id, !acc.canAdmin))) {
        if (await repo.getDoc(d.id)) throw new HttpError(409, "processed", DOC_DONE_TXT);
        throw new HttpError(404, "not_found", "Документът вече е изтрит — обнови списъка.");
      }
      const left = await repo.docRemove(d.file_path).then(() => false, (e) => { console.error("grafik_doc_delete file:", e); return true; });
      await repo.gAudit(docEntry(acc, "grafik_doc_delete", d)).catch((e) => console.error("grafik_doc_delete audit:", e));
      return { deleted: 1, ...(left ? { file_left: true } : {}) };
    }
  }
  throw new HttpError(400, "bad_request", "Непознато действие.");
}
