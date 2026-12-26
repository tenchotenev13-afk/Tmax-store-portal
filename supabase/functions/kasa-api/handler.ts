// supabase/functions/kasa-api/handler.ts
// Каса — четене на касовите таблици през подписания пропуск (етап 1б, 19.11.2026).
// Проектът: claude/kasa-api-dizajn.md (т.3 + „Решено 19.11“ в т.7).
//
// Ред на всяка заявка: пропуск (verifySession) → потребителят от users по uid →
// обхват (resolveScope) → действие. Обектът и ролята НИКОГА не идват от тялото:
// тялото може само да ИЗБЕРЕ обект вътре в обхвата (needStore), не да го разшири.
// Всяка заявка към таблица минава през scopedQuery(), която слага филтъра по
// store_name — без него repo.rows() отказва (виж guardQuery).
//
// ЧЕТЕНЕ + двата записа за сторно от етап 2 (26.11.2026, решение 1 от 19.11):
// storno_items_save (артикулите на сторно — изтриване + запис, като
// stornoSaveItems днес) и storno_delete (бележката; артикулите — ON DELETE
// CASCADE). Останалите записи (W1–W23) — етап 3.
//
// Етап 3в (02.12.2026): Вечерният оборот — oborot_save (W21 обект, W22 ЦО) и
// oborot_edit (W23 ЦО). Числата се приемат от браузъра, проверката е същата
// dtValidate (копие в oborot-rule.js); audit_log — не (решение 4 от 02.12).
//
// Етап 3б-1а (03.12.2026): Сторно — storno_save (W13–W15: бележка + артикули в
// ЕДНА транзакция през RPC kasa_storno_save; storno_items_save остава
// непроменена, остаряла — за стария kasa.js, маха се при 3д),
// storno_return (W11, admin / accounting), storno_resubmit (W12, обектът).
// При редакция обектът е този на ЗАПИСАНИЯ ред — браузърът не го праща
// (claude/open/02-12-storno-store-name.md). audit_log — само връщане и
// пояснение (смяна на статус, решение 4); обикновеното „запази“ — не.
//
// Етап 3б-1б (03.12.2026): storno_save приема и вида на причината
// (reason_kind, 6 вида), клиентската заявка (client_order_id — сверява се, че
// е от обекта на сторното, и client_order_num = in_num от базата; или ръчен
// номер с поне една цифра) и № рекламация (поне една цифра). Ключ, който го
// няма в тялото, при редакция пази записаното (kasa_storno_save). ВИДЪТ НЕ Е
// ЗАДЪЛЖИТЕЛЕН на сървъра в този деплой — старият kasa.js в кеша не го праща;
// налагането — claude/open/26-11-kasa-etap3-zapisi.md т.7.
//
// Етап 3б-2 (03.12.2026): Документи (W17–W18) — doc_upload_url (подписан адрес
// за качване в kasa-docs; пътят го прави сървърът: s/<stores.id>/<дата>/
// <report_type>_<doc_type>_<ms>_<8 hex>.<ext от вида>) и doc_register (файлът
// трябва да го има в bucket-а; размерът и видът — от метаданните на storage;
// ред в kasa_documents + audit_log, решение 4). Лимит 15 MB; JPG / PNG / PDF
// (решение на Тенчо 03.12; същото в bucket-а — kasa-docs-limit-schema.sql).
// stores.id в пътя: старите пътища (кирилицата → „_“) не казват чий е файлът.
//
// Етап 3а-1 (09.12.2026): ПОС отчетите (W1, W2, W7) — report_save (нов отчет /
// редакция), report_confirm, report_unlock. Правилата — 1:1 от kasa.js
// (submitKasaForm, confirmKasaReport, unlockKasaReport, бутоните в renderKasa).
// Нов отчет — обектът на потребителя (users.store_name, като днес); редакция —
// обектът на ЗАПИСАНИЯ ред, само чернова / върнат, статусът става draft.
// Повторен ПОС за обект + дата (решение 1 от 02.12): върнат отчет → 409
// returned_exists (забрана, както днес — force НЕ я заобикаля); същият касиер
// → 409 same_cashier, с force: true се записва. audit_log — само потвърждаване
// и разключване (решение 4).
//
// Етап 3а-2 (09.12.2026): Главна каса (W4–W6) и Равнение (W8–W10) —
// glavna_save / glavna_confirm / glavna_unlock, zoborot_save / zoborot_confirm /
// zoborot_unlock; W3 (затваряне на върнатия ден) — част от report_confirm.
// Правилата — 1:1 от kasa.js (saveGlavna, confirmGlavna, unlockGlavna,
// saveZoborot, confirmZoborot, unlockZoborot, kasaCloseReturnedDay, бутоните в
// renderGlavna / renderZoborot). Записът без id е upsert по обект + дата (като
// kasaUpsert — уникалният индекс (store_name, date) го има и в двете таблици):
// има ред → редакция, няма → нов; 23505 при надпревара → редакция.
//
// Етап 3а-3 (09.12.2026): денят — day_mark_ready (W19, markReady) и day_return
// (W20, returnKasaForRevision). Правилата — 1:1 от kasa-docs.js (бутоните:
// „📤 Изпрати за проверка“ — kasa / manager / admin; „↩ Върни за корекция“ —
// admin / accounting). day_mark_ready — обектът на потребителя (users.store_name),
// ready_at / ready_by от сървъра само на потвърдените ПОС отчети, всеки
// поотделно (кой не е минал — в failed). day_return — ВСИЧКИ ПОС отчети + Главна
// каса + Равнение за обекта и датата в ЕДНА транзакция (RPC kasa_day_return):
// или всичко, или нищо; audit_log — да (решение 4: връщане).
import { verifySession } from "../_shared/session.ts";
// @ts-ignore — обикновен JS модул (копие от kasa.js), без типове.
import { stornoIndicator } from "./storno-rule.js";
// @ts-ignore — обикновен JS модул (копие от daily-turnover.js), без типове.
import { dtValidate } from "./oborot-rule.js";

// ── Типове ────────────────────────────────────────────────────────────────
export type User = {
  id: string; email: string; display_name: string | null; store_name: string | null;
  role: string; is_regional: boolean | null; assigned_stores: string[] | string | null; active: boolean | null;
};
export type Row = Record<string, unknown>;
export type Query = {
  table: string;
  select: string;
  stores: string[] | "all";          // "all" = без филтър по обект; масив = store_name in (...)
  eq?: Record<string, string>;
  gte?: [string, string];
  lte?: [string, string];
  lt?: [string, string];
  orReturned?: { col: string; from: string }; // (col >= from) ИЛИ status = 'returned'
  order: string[];                    // "колона.asc|desc"
  embedOrder?: { table: string; cols: string[] };
  cap: number;                        // repo връща най-много cap+1 реда
};
// Запис — само в бял списък от таблици (STORNO_WRITE_TABLES в repo.ts).
export type AuditEntry = { event: string; user_email: string; user_role: string; store_name: string | null; details: Record<string, unknown> };
export interface Repo {
  getUser(id: string): Promise<User | null>;
  rows(q: Query): Promise<Row[]>;
  signUrl(path: string, seconds: number): Promise<string | null>;
  deleteEq(table: string, col: string, val: string): Promise<number>;
  insertRows(table: string, rows: Row[]): Promise<number>;   // само за остарялата storno_items_save
  // RPC kasa_day_return (3а-3): броя върнати редове; "missing" = няма ПОС
  // отчети за обекта и датата (P0002). Грешка → нищо не е променено (транзакция).
  dayReturn(p: Row): Promise<{ reports: number; glavna: number; zoborot: number } | "missing">;
  // RPC kasa_storno_save: id на бележката; "missing" = редакция на ред, който
  // го няма в този обект (P0002); "conflict" = повторен insert със същото id.
  stornoSave(p: Row): Promise<string | "missing" | "conflict">;
  // 3б-2: подписан адрес за качване в kasa-docs (null = storage отказа) и
  // метаданните на качен файл (null = няма го). Размерът/видът са на storage.
  signUpload(path: string): Promise<string | null>;
  objectInfo(path: string): Promise<{ size: number; mime: string } | null>;
  // Един ред / един ред по id. "conflict" = UNIQUE (23505), "check" = CHECK (23514).
  insertRow(table: string, row: Row): Promise<WriteResult>;
  // onlyStatus — 3а-1: редът се пипа САМО ако статусът му е в списъка (иначе 0) —
  // проверката и записът в една заявка, без прозорец между тях.
  updateById(table: string, id: string, patch: Row, onlyStatus?: string[]): Promise<WriteResult>;
  audit(e: AuditEntry): Promise<void>;
}
export type WriteResult = number | "conflict" | "check";

export class HttpError extends Error {
  constructor(public status: number, public reason: string, message: string) { super(message); }
}

export type Action = "day" | "range" | "storno_items" | "banner" | "report_rows" | "doc_url" | "storno_items_save" | "storno_save" | "storno_delete"
  | "storno_return" | "storno_resubmit" | "oborot_save" | "oborot_edit" | "doc_upload_url" | "doc_register"
  | "report_save" | "report_confirm" | "report_unlock"
  | "glavna_save" | "glavna_confirm" | "glavna_unlock" | "zoborot_save" | "zoborot_confirm" | "zoborot_unlock"
  | "day_mark_ready" | "day_return";
export const ACTIONS: Action[] = ["day", "range", "storno_items", "banner", "report_rows", "doc_url", "storno_items_save", "storno_save", "storno_delete",
  "storno_return", "storno_resubmit", "oborot_save", "oborot_edit", "doc_upload_url", "doc_register",
  "report_save", "report_confirm", "report_unlock",
  "glavna_save", "glavna_confirm", "glavna_unlock", "zoborot_save", "zoborot_confirm", "zoborot_unlock",
  "day_mark_ready", "day_return"];
export type Scope = {
  role: string;
  email: string;                      // за audit_log при запис
  name: string;                       // created_by на оборота (display_name || email)
  oborot: "store" | "co" | null;      // „store“ — своя обект, днес; „co“ — избран обект в обхвата, ден ≤ днес
  own: string | null;                 // users.store_name
  stores: string[] | "all";           // обхват за day / range / storno_items / doc_url
  reportStores: string[] | "all";     // обхват за report_rows
  actions: Action[];
  stornoBanner: boolean;              // брояч „сторна с по-малка сума“ в banner
  noKasa?: boolean;                   // счетоводител без обекти: касовите четения → 403 (needKasaRead)
};

// ── Константи ─────────────────────────────────────────────────────────────
// Решение на Тенчо 26.12.2026: accounting с ПРАЗЕН assigned_stores не вижда касови
// данни (отчети, сторно, документи). Отказ, не празен списък — празният изглежда
// като „няма отчети“. Вечерният оборот (range само с „oborot“) не е сред тях;
// записите не са променени. Порталът само крие (roleNoKasaData в shared.js).
export const KASA_READS: Action[] = ["day", "range", "storno_items", "banner", "report_rows", "doc_url"];
export const DOC_URL_SECONDS = 300;   // решение 8
export const ROW_CAP = 20000;         // таван на таблица в един отговор
export const MAX_RANGE_DAYS = 400;    // за заявка през повече от един обект
export const STORNO_BANNER_DAYS = 30;
export const STORNO_ITEMS_MAX = 200;  // най-много днес: 50 на една бележка (26.11.2026)
const STORNO_KINDS = ["returned", "replacement"];
// Сторно се пише от kasa, manager, admin (canEdit в kasa.js — renderStorno),
// те дават и пояснението на върнато; връщат за коментар admin и accounting
// (canReturn — решение Р4 от 03.12.2026). accounting не пише и не трие.
// storno_items_save — ОСТАРЯЛА (3б-1а): новият kasa.js не я вика; остава за
// клиентите със стария kasa.js (CDN / service worker). Маха се при 3д.
const STORNO_WRITE = ["storno_items_save", "storno_save", "storno_resubmit", "storno_delete"] as Action[];
const STORNO_RETURN = ["storno_return"] as Action[];
// Полетата на сторното от тялото — бял списък. store_name, created_by, status
// не се приемат. Четирите колони от 3б-1б — STORNO_REASON_FIELDS.
export const STORNO_TEXT_FIELDS = ["articles", "article_name", "reason", "replacement_articles", "replacement_article_name"];
export const STORNO_TEXT_MAX = 2000;
// 3б-1б: видът на причината — същите 6 като CHECK-а на kasa_storno.reason_kind.
export const STORNO_REASON_KINDS = ["wrong_buy", "exchange", "client_order", "complaint", "deposit", "other"];
export const STORNO_REASON_FIELDS = ["reason_kind", "client_order_id", "client_order_num", "complaint_no"];
export const STORNO_NUM_MAX = 100;
const HAS_DIGIT = /[0-9]/;
// Вечерен оборот (daily-turnover.js): ПОДАВА обектът — kasa, admin, manager
// извън ЦО (OBOROT_ROLES); въвежда за минал ден и коригира ЦО — admin,
// accounting със store_name = Централен офис (OBOROT_CO_ROLES +
// isCentralOfficeUser в shared.js: trim + без значение главни/малки букви).
export const CENTRAL_OFFICE = "Централен офис";
const OBOROT_ROLES = ["kasa", "admin", "manager"];
const OBOROT_CO_ROLES = ["admin", "accounting"];
export function isCentralOffice(name: string | null | undefined): boolean {
  if (!name) return false;
  return String(name).trim().toLowerCase() === CENTRAL_OFFICE.toLowerCase();
}
export const OBOROT_FIELDS = ["total_turnover", "cash_turnover", "card_turnover", "bank_turnover", "customers", "note"];
export const OBOROT_NOTE_MAX = 2000;

// Документи (3б-2): качват kasa, manager — своя обект; admin, accounting — обект
// в обхвата (canUpload в kasa-docs.js). Лимитът — решение на Тенчо 03.12.2026.
const DOC_WRITE = ["doc_upload_url", "doc_register"] as Action[];
export const DOC_MAX_BYTES = 15 * 1024 * 1024;
export const DOC_MIMES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
export const DOC_REPORT_TYPES = ["pos"];
export const DOC_TYPES = ["z_report", "storno", "discount", "other"];
export const DOC_NAME_MAX = 200;
export const DOC_TOO_BIG = "Файлът е над 15 MB — намали го (по-ниска резолюция) и опитай пак.";
export const DOC_BAD_TYPE = "Качи JPG, PNG или PDF — BMP запази като JPG.";
// Пътят, който прави doc_upload_url — doc_register приема САМО него.
export const DOC_PATH = /^s\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(\d{4}-\d{2}-\d{2})\/(pos)_(z_report|storno|discount|other)_(\d{13})_([0-9a-f]{8})\.(jpg|png|pdf)$/;

const STORE_ROLES = ["kasa", "manager"];
const DENOM_COLS = ["bills_500", "bills_200", "bills_100", "bills_50", "bills_20", "bills_10", "bills_5", "bills_2", "bills_1",
  "coins_50", "coins_20", "coins_10", "coins_5", "coins_2", "coins_1"];

// ПОС отчети (3а-1). Пишат kasa / manager — своя обект; admin / accounting —
// обект в обхвата (при редакция — обектът на реда). Потвърждават kasa, manager,
// admin (canConfirm в renderKasa); разключват admin, accounting (canUnlock,
// решение 3 от 02.12 — без стесняване).
const REPORT_SAVE = ["report_save"] as Action[];
const REPORT_CONFIRM = ["report_confirm"] as Action[];
const REPORT_UNLOCK = ["report_unlock"] as Action[];
// Белият списък — точно полетата, които submitKasaForm праща. status,
// store_name, created_by, confirmed_*, ready_*, return_* — не се приемат.
// Инкасото — седемте от INKASO_DENOM в kasa.js (500…5), не inkaso_2 / inkaso_1.
export const REPORT_INKASO = ["inkaso_500", "inkaso_200", "inkaso_100", "inkaso_50", "inkaso_20", "inkaso_10", "inkaso_5"];
// Целочислените колони (integer в базата) — дробно би дало 500 от PostgREST.
export const REPORT_INT_FIELDS = ["pos_number", "kasa_number"].concat(DENOM_COLS, REPORT_INKASO);
// Сумите — numeric; само „крайно число“ (решение 2 от 02.12: razlika и
// производните — от браузъра, без преизчисляване).
export const REPORT_NUM_FIELDS = ["total_turnover", "cash_turnover", "card_turnover", "storna_total", "counted_cash", "razlika"];
export const REPORT_FIELDS = ["date", "cashier_name"].concat(REPORT_INT_FIELDS, REPORT_NUM_FIELDS);
export const REPORT_EDITABLE = ["draft", "returned"];   // renderKasa / renderHistTable: canEdit
export const CASHIER_MAX = 200;

// Главна каса и Равнение (3а-2). Роли — 1:1 от kasa.js:
//   Главна каса: пише и потвърждава kasa / manager / admin (canInput,
//   canConfirmGlavna — accounting няма полета); разключва admin / accounting.
//   Равнение: пише и потвърждава kasa / manager / admin / accounting
//   (canConfirm в renderZoborot); разключва admin / accounting.
const GLAVNA_SAVE = ["glavna_save", "glavna_confirm"] as Action[];
const GLAVNA_UNLOCK = ["glavna_unlock"] as Action[];
const ZOBOROT_SAVE = ["zoborot_save", "zoborot_confirm"] as Action[];
const ZOBOROT_UNLOCK = ["zoborot_unlock"] as Action[];
// Белият списък — точно полетата, които saveGlavna / zoborotFormValues пращат
// (без store_name и status — те са на сървъра). Всички задължителни.
export const GLAVNA_NUM_FIELDS = ["counted_cash", "slujebno", "sap_balance", "razlika"];
export const ZOBOROT_NUM_FIELDS = ["cash_bgn", "cash_eur", "card_eur", "bank_eur", "pos_total_eur",
  "fu1_gross", "fu1_discount", "fu1_net", "fu2_gross", "fu2_discount", "fu2_net", "fu3_gross", "fu3_discount", "fu3_net",
  "pos_no_bank", "fu_total_net", "razlika", "voucheri"];
// Редактируеми: чернова и върнат (isDraft в renderGlavna / renderZoborot —
// иначе връщането за корекция би заключило документа).
export const DAYDOC_EDITABLE = ["draft", "returned"];
type DayDoc = { kind: "glavna" | "zoborot"; table: string; ints: string[]; nums: string[]; confirmedAt: boolean; event: string;
  locked: string; changed: string; notFound: string };
export const DAYDOCS: Record<"glavna" | "zoborot", DayDoc> = {
  glavna: { kind: "glavna", table: "kasa_glavna", ints: DENOM_COLS, nums: GLAVNA_NUM_FIELDS, confirmedAt: true, event: "kasa_glavna",
    locked: "Потвърдената Главна каса не може да се редактира — първо я разключи",
    changed: "Главна каса е променена междувременно — презареди и опитай пак.",
    notFound: "Няма такава Главна каса във вашия обхват." },
  // kasa_zoborot НЯМА колона confirmed_at (само confirmed_by) — подаването ѝ дава 400.
  zoborot: { kind: "zoborot", table: "kasa_zoborot", ints: [], nums: ZOBOROT_NUM_FIELDS, confirmedAt: false, event: "kasa_zoborot",
    locked: "Потвърденото равнение не може да се редактира — първо го разключи",
    changed: "Равнението е променено междувременно — презареди и опитай пак.",
    notFound: "Няма такова равнение във вашия обхват." },
};

// Денят (3а-3). „📤 Изпрати за проверка“ — kasa / manager / admin (бутонът в
// initKasaDocsView); „↩ Върни за корекция“ — admin / accounting (canReturn в
// openKasaDetail). Причината — задължителна, до RETURN_REASON_MAX знака.
const DAY_READY = ["day_mark_ready"] as Action[];
const DAY_RETURN = ["day_return"] as Action[];
export const RETURN_REASON_MAX = 2000;
export const RETURN_FAILED = "Нищо не е променено — опитай пак.";
// ПОС отчет за списъците в отговора на day_mark_ready („ПОС 2 (Иванка)“ в браузъра).
const posRow = (r: Row) => ({ id: r.id, pos_number: r.pos_number ?? null, cashier_name: r.cashier_name ?? null, status: r.status });

type KindDef = { table: string; dateCol: string; select: string; order: string[]; embedOrder?: Query["embedOrder"] };
export const KINDS: Record<string, KindDef> = {
  reports:   { table: "kasa_reports",   dateCol: "date",        select: "*", order: ["date.desc", "pos_number.asc", "id.desc"] },
  glavna:    { table: "kasa_glavna",    dateCol: "date",        select: "*", order: ["date.desc", "id.desc"] },
  zoborot:   { table: "kasa_zoborot",   dateCol: "date",        select: "*", order: ["date.desc", "created_at.desc", "id.desc"] },
  documents: { table: "kasa_documents", dateCol: "date",        select: "*", order: ["date.desc", "store_name.asc", "created_at.desc", "id.desc"] },
  storno:    { table: "kasa_storno",    dateCol: "storno_date", select: "*,kasa_storno_items(kind,sap_code,article_name,line_no)",
               order: ["storno_date.desc", "created_at.desc", "id.desc"], embedOrder: { table: "kasa_storno_items", cols: ["kind.asc", "line_no.asc"] } },
  oborot:    { table: "daily_turnover", dateCol: "date",        select: "*", order: ["date.desc", "store_name.asc", "id.desc"] },
};
// Тесни колони по избор (бял списък) — само за reports: купюрите за Excel (R21).
const COL_PRESETS: Record<string, Record<string, string>> = {
  reports: { denoms: ["id", "store_name", "date"].concat(DENOM_COLS).join(",") },
};

// ── Обхват (решения 2, 3, 4 от 19.11.2026) ─────────────────────────────────
export function assignedList(v: User["assigned_stores"]): string[] {
  if (Array.isArray(v)) return v.map((s) => String(s).trim()).filter(Boolean);
  if (typeof v === "string" && v.length > 2) {
    return v.replace(/^{|}$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean);
  }
  return [];
}

export function resolveScope(u: User): Scope {
  const sc = resolveScopeBase(u);
  const co = isCentralOffice(u.store_name);
  const oborot: Scope["oborot"] = co
    ? (OBOROT_CO_ROLES.indexOf(u.role) >= 0 ? "co" : null)
    : (OBOROT_ROLES.indexOf(u.role) >= 0 && u.store_name ? "store" : null);
  sc.oborot = oborot;
  sc.name = String(u.display_name || u.email || "");
  if (oborot) sc.actions = sc.actions.concat(oborot === "co" ? ["oborot_save", "oborot_edit"] : ["oborot_save"]);
  return sc;
}
function resolveScopeBase(u: User): Scope {
  const own = u.store_name || null;
  const email = String(u.email || "");
  const ownList = own ? [own] : [];
  const assigned = assignedList(u.assigned_stores);
  // 3) admin — всички обекти, винаги (assigned не го ограничава).
  if (u.role === "admin") {
    return { role: u.role, email, name: "", oborot: null, own, stores: "all", reportStores: "all",
      actions: (["day", "range", "storno_items", "banner", "report_rows", "doc_url"] as Action[]).concat(STORNO_WRITE, STORNO_RETURN, DOC_WRITE,
        REPORT_SAVE, REPORT_CONFIRM, REPORT_UNLOCK, GLAVNA_SAVE, GLAVNA_UNLOCK, ZOBOROT_SAVE, ZOBOROT_UNLOCK, DAY_READY, DAY_RETURN), stornoBanner: true };
  }
  // 2) accounting — assigned ограничава, ако го има (като storeQ); иначе всички,
  //    но без касовите четения (noKasa, 26.12.2026).
  if (u.role === "accounting") {
    const s: string[] | "all" = assigned.length ? assigned : "all";
    return { role: u.role, email, name: "", oborot: null, own, stores: s, reportStores: s,
      actions: (["day", "range", "storno_items", "banner", "report_rows", "doc_url"] as Action[]).concat(STORNO_RETURN, DOC_WRITE,
        REPORT_SAVE, REPORT_UNLOCK, GLAVNA_UNLOCK, ZOBOROT_SAVE, ZOBOROT_UNLOCK, DAY_RETURN), stornoBanner: true, noKasa: !assigned.length };
  }
  // 4) controlling — само report_rows за всички (+ банерът за своя обект).
  if (u.role === "controlling") {
    return { role: u.role, email, name: "", oborot: null, own, stores: ownList, reportStores: "all", actions: ["report_rows", "banner"], stornoBanner: false };
  }
  // Обектът — само своя.
  if (STORE_ROLES.indexOf(u.role) >= 0) {
    return { role: u.role, email, name: "", oborot: null, own, stores: ownList, reportStores: ownList,
      actions: (["day", "range", "storno_items", "banner", "doc_url"] as Action[]).concat(STORNO_WRITE, DOC_WRITE,
        REPORT_SAVE, REPORT_CONFIRM, GLAVNA_SAVE, ZOBOROT_SAVE, DAY_READY), stornoBanner: false };
  }
  // 4) logistics и всички останали — само банерът за своя обект.
  return { role: u.role, email, name: "", oborot: null, own, stores: ownList, reportStores: ownList, actions: ["banner"], stornoBanner: false };
}

export function inScope(stores: string[] | "all", store: string): boolean {
  return stores === "all" || stores.indexOf(store) >= 0;
}

// Обектът от тялото — само ако е в обхвата. Без обект → целият обхват.
export function needStore(stores: string[] | "all", v: unknown): string[] | "all" {
  if (v === undefined || v === null || v === "") return stores;
  if (typeof v !== "string") throw new HttpError(400, "bad_request", "Невалиден обект.");
  if (!inScope(stores, v)) throw new HttpError(403, "forbidden_store", "Нямате достъп до касата на този обект.");
  return [v];
}

// ── Валидиране ────────────────────────────────────────────────────────────
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function needDate(v: unknown, name: string): string {
  if (typeof v !== "string" || !ISO.test(v) || isNaN(Date.parse(v + "T00:00:00Z"))) {
    throw new HttpError(400, "bad_request", "Невалидна дата (" + name + ", ГГГГ-ММ-ДД).");
  }
  return v;
}
const STAMP = /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})?$/;
function needStamp(v: unknown, name: string): string {
  if (typeof v !== "string" || !STAMP.test(v) || isNaN(Date.parse(v))) throw new HttpError(400, "bad_request", "Невалиден момент (" + name + ").");
  return v;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function needId(v: unknown, name: string): string {
  if (typeof v !== "string" || !UUID.test(v)) throw new HttpError(400, "bad_request", "Невалиден идентификатор (" + name + ").");
  return v;
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
}
function isoDaysAgo(n: number, now: number): string {
  return new Date(now - n * 86400000).toISOString().slice(0, 10);
}
// Днешният ден по българско време — решава сървърът, не браузърът.
export function sofiaToday(now: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
}

// Полетата на оборота от тялото — бял списък; store_name, date, created_by
// се слагат от сървъра. Проверката на числата — dtValidate (копие), „крайно
// число“ — тук (JSON не носи NaN, но носи низ и null).
export function needOborotFields(v: unknown): Row {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "bad_request", "Невалидни полета.");
  const f = v as Record<string, unknown>;
  const extra = Object.keys(f).filter((k) => OBOROT_FIELDS.indexOf(k) < 0);
  if (extra.length) throw new HttpError(400, "bad_request", "Непозволено поле: " + extra.join(", ") + ".");
  const num = (k: string, def?: number): number => {
    const x = f[k] === undefined && def !== undefined ? def : f[k];
    if (typeof x !== "number" || !Number.isFinite(x)) throw new HttpError(400, "bad_request", "Невалидно число (" + k + ").");
    return x;
  };
  const total = num("total_turnover"), cash = num("cash_turnover"), card = num("card_turnover");
  const bank = num("bank_turnover", 0), cust = num("customers");
  const chk = dtValidate(total, cash, card, bank, cust) as { ok: boolean; error?: string };
  if (!chk.ok) throw new HttpError(400, "invalid_numbers", String(chk.error || "Невалидни числа."));
  const n = f.note;
  if (n !== undefined && n !== null && typeof n !== "string") throw new HttpError(400, "bad_request", "Невалидна забележка.");
  const note = typeof n === "string" && n.length ? n : null;
  if (note && note.length > OBOROT_NOTE_MAX) throw new HttpError(400, "bad_request", "Забележката е твърде дълга.");
  return { total_turnover: total, cash_turnover: cash, card_turnover: card, bank_turnover: bank, customers: cust, note };
}
const OBOROT_TAKEN = "За тази дата вече има подаден оборот от този обект.";
function oborotWriteFail(r: WriteResult): never {
  if (r === "conflict") throw new HttpError(409, "conflict", OBOROT_TAKEN);
  if (r === "check") throw new HttpError(400, "invalid_numbers", "Базата отказа числата — провери ги.");
  throw new HttpError(500, "internal", "Вътрешна грешка.");
}

// Полетата на ПОС отчета (W1). Всички задължителни (submitKasaForm ги праща
// винаги); непознато поле → 400; дата ≤ днес по София (бъдеща дата — отказ и в
// браузъра); касиерът — непразен (trim, както във формата).
export function needReportFields(v: unknown, today: string): Row {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "bad_request", "Невалидни полета.");
  const f = v as Record<string, unknown>;
  const extra = Object.keys(f).filter((k) => REPORT_FIELDS.indexOf(k) < 0);
  if (extra.length) throw new HttpError(400, "bad_request", "Непозволено поле: " + extra.join(", ") + ".");
  const date = needDate(f.date, "date");
  if (date > today) throw new HttpError(400, "future_date", "Датата е в бъдещето — ПОС отчет може да е най-късно за днес.");
  const c = typeof f.cashier_name === "string" ? f.cashier_name.trim() : "";
  if (!c) throw new HttpError(400, "bad_request", "Въведи името на касиера");
  if (c.length > CASHIER_MAX) throw new HttpError(400, "bad_request", "Името на касиера е твърде дълго.");
  const out: Row = { date, cashier_name: c };
  for (const k of REPORT_INT_FIELDS) {
    const x = f[k];
    if (typeof x !== "number" || !Number.isInteger(x)) throw new HttpError(400, "bad_request", "Невалидно число (" + k + ").");
    out[k] = x;
  }
  for (const k of REPORT_NUM_FIELDS) {
    const x = f[k];
    if (typeof x !== "number" || !Number.isFinite(x)) throw new HttpError(400, "bad_request", "Невалидно число (" + k + ").");
    out[k] = x;
  }
  return out;
}
const normName = (x: unknown) => String(x ?? "").trim().toLowerCase();
// Празен отчет — и трите нули (confirmKasaReport, Севлиево 05.08.2026).
const num0 = (x: unknown) => !parseFloat(String(x ?? ""));
function reportRow(repo: Repo, sc: Scope, id: string, select: string): Promise<Row[]> {
  return fetchRows(repo, scopedQuery(sc.stores, { table: "kasa_reports", select, eq: { id }, order: ["id.asc"], cap: 1 }));
}
const REPORT_CHANGED = "Отчетът е променен междувременно — презареди и опитай пак.";

// ── Главна каса / Равнение (3а-2) ─────────────────────────────────────────
// Полетата от тялото: дата (≤ днес по София) + числата от белия списък. Цели
// числа за integer колоните (купюрите на Главна каса), иначе „крайно число“
// (решение 2 — razlika и производните са от браузъра, без преизчисляване).
export function needDayDocFields(d: DayDoc, v: unknown, today: string): Row {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "bad_request", "Невалидни полета.");
  const f = v as Record<string, unknown>;
  const allowed = ["date"].concat(d.ints, d.nums);
  const extra = Object.keys(f).filter((k) => allowed.indexOf(k) < 0);
  if (extra.length) throw new HttpError(400, "bad_request", "Непозволено поле: " + extra.join(", ") + ".");
  const date = needDate(f.date, "date");
  if (date > today) throw new HttpError(400, "future_date", "Денят още не е настъпил.");
  const out: Row = { date };
  for (const k of d.ints) {
    const x = f[k];
    if (typeof x !== "number" || !Number.isInteger(x)) throw new HttpError(400, "bad_request", "Невалидно число (" + k + ").");
    out[k] = x;
  }
  for (const k of d.nums) {
    const x = f[k];
    if (typeof x !== "number" || !Number.isFinite(x)) throw new HttpError(400, "bad_request", "Невалидно число (" + k + ").");
    out[k] = x;
  }
  return out;
}
const DAYDOC_COLS = "id,store_name,date,status,confirmed_by";
function dayDocById(repo: Repo, sc: Scope, d: DayDoc, id: string): Promise<Row[]> {
  return fetchRows(repo, scopedQuery(sc.stores, { table: d.table, select: d.confirmedAt ? DAYDOC_COLS + ",confirmed_at" : DAYDOC_COLS,
    eq: { id }, order: ["id.asc"], cap: 1 }));
}
function dayDocByDay(repo: Repo, store: string, d: DayDoc, date: string): Promise<Row[]> {
  return fetchRows(repo, scopedQuery([store], { table: d.table, select: DAYDOC_COLS, eq: { date }, order: ["id.asc"], cap: 5 }));
}
// Редакция на намерен ред: само чернова / върнат → чернова; статусът — и в
// самия UPDATE (междувременно потвърден → 409 changed, нищо не се пише).
// Датата на реда не се мести (с id — датата от тялото трябва да е неговата).
async function dayDocUpdate(repo: Repo, d: DayDoc, cur: Row, fields: Row): Promise<Record<string, unknown>> {
  if (DAYDOC_EDITABLE.indexOf(String(cur.status)) < 0) throw new HttpError(409, "locked", d.locked);
  if (String(cur.date) !== String(fields.date)) throw new HttpError(409, "changed", d.changed);
  const id = String(cur.id);
  const r = await repo.updateById(d.table, id, { ...fields, status: "draft" }, DAYDOC_EDITABLE);
  if (typeof r !== "number") throw new HttpError(r === "check" ? 400 : 500, r === "check" ? "invalid_numbers" : "internal",
    r === "check" ? "Базата отказа числата — провери ги." : "Вътрешна грешка.");
  if (!r) throw new HttpError(409, "changed", d.changed);
  return { id, store: cur.store_name, date: cur.date, mode: "update", status: "draft" };
}
// W4 / W8. С id — редакция на реда (обектът е неговият). Без id — обектът на
// потребителя (както днес: currentUser.store_name) и upsert по обект + дата.
async function dayDocSave(repo: Repo, sc: Scope, d: DayDoc, b: Record<string, unknown>, now: number): Promise<Record<string, unknown>> {
  const fields = needDayDocFields(d, b.fields, sofiaToday(now));
  if (b.id !== undefined && b.id !== null && b.id !== "") {
    const cur = await dayDocById(repo, sc, d, needId(b.id, "id"));
    if (!cur.length) throw new HttpError(404, "not_found", d.notFound);
    return dayDocUpdate(repo, d, cur[0], fields);
  }
  if (!sc.own) throw new HttpError(400, "bad_request", "Потребителят няма обект.");
  if (!inScope(sc.stores, sc.own)) throw new HttpError(403, "forbidden_store", "Нямате достъп до касата на този обект.");
  const store = sc.own, date = String(fields.date);
  const have = await dayDocByDay(repo, store, d, date);
  if (have.length) return dayDocUpdate(repo, d, have[0], fields);
  const r = await repo.insertRow(d.table, { ...fields, store_name: store, status: "draft" });
  if (r === "conflict") {
    // Надпревара (втори таб / заявка в полет): редът вече го има → редакция (kasaUpsert).
    const again = await dayDocByDay(repo, store, d, date);
    if (!again.length) throw new HttpError(500, "internal", "Вътрешна грешка.");
    return dayDocUpdate(repo, d, again[0], fields);
  }
  if (r === "check") throw new HttpError(400, "invalid_numbers", "Базата отказа числата — провери ги.");
  if (!r) throw new HttpError(500, "internal", "Записът не мина — опитай пак.");
  return { store, date, mode: "insert", status: "draft" };
}
// W5 / W9. Чернова или върнат → потвърден (бутонът е при isDraft); кой / кога —
// от сървъра. kasa_zoborot — без confirmed_at.
async function dayDocConfirm(repo: Repo, sc: Scope, d: DayDoc, b: Record<string, unknown>, now: number): Promise<Record<string, unknown>> {
  const id = needId(b.id, "id");
  const cur = await dayDocById(repo, sc, d, id);
  if (!cur.length) throw new HttpError(404, "not_found", d.notFound);
  const c = cur[0];
  if (DAYDOC_EDITABLE.indexOf(String(c.status)) < 0) throw new HttpError(409, "already_confirmed", "Вече е потвърдено — презареди.");
  const at = new Date(now).toISOString(), by = sc.name || sc.email;
  const patch: Row = d.confirmedAt ? { status: "confirmed", confirmed_at: at, confirmed_by: by } : { status: "confirmed", confirmed_by: by };
  const r = await repo.updateById(d.table, id, patch, DAYDOC_EDITABLE);
  if (typeof r !== "number") throw new HttpError(500, "internal", "Вътрешна грешка.");
  if (!r) throw new HttpError(409, "changed", d.changed);
  await auditSafe(repo, { event: d.event + "_confirm", user_email: sc.email, user_role: sc.role, store_name: String(c.store_name),
    details: { id, date: c.date, was_status: c.status } });
  return { id, store: c.store_name, date: c.date, status: "confirmed", confirmed_by: by, ...(d.confirmedAt ? { confirmed_at: at } : {}) };
}
// W6 / W10. Само потвърден → чернова (бутонът при Равнение е само при
// потвърдено; при Главна каса — виж бележката в отчета на 3а-2).
async function dayDocUnlock(repo: Repo, sc: Scope, d: DayDoc, b: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = needId(b.id, "id");
  const cur = await dayDocById(repo, sc, d, id);
  if (!cur.length) throw new HttpError(404, "not_found", d.notFound);
  const c = { ...cur[0] };
  if (c.status !== "confirmed") throw new HttpError(409, "not_confirmed", "Не е потвърдено — презареди.");
  const patch: Row = d.confirmedAt ? { status: "draft", confirmed_at: null, confirmed_by: null } : { status: "draft", confirmed_by: null };
  const r = await repo.updateById(d.table, id, patch, ["confirmed"]);
  if (typeof r !== "number") throw new HttpError(500, "internal", "Вътрешна грешка.");
  if (!r) throw new HttpError(409, "changed", d.changed);
  await auditSafe(repo, { event: d.event + "_unlock", user_email: sc.email, user_role: sc.role, store_name: String(c.store_name),
    details: { id, date: c.date, was_confirmed_by: c.confirmed_by ?? null } });
  return { id, store: c.store_name, date: c.date, status: "draft" };
}

// W3 (kasaCloseReturnedDay, 1:1) — след потвърден ПОС отчет. Денят е
// преподаден, когато ВСИЧКИ ПОС отчети за обект + дата са confirmed И
// потвърждението на всеки връщан е СЛЕД връщането (confirmed_at > returned_at).
// Никой ред без returned_at → денят не е връщан, нищо не се пипа. Затварят се
// САМО върнатите Главна каса / Равнение (onlyStatus returned — не презаписва
// чужд статус). Провал тук не отменя потвърдения отчет — връща се в failed и
// браузърът показва червен toast (както днес).
export type DayClose = { closed: { glavna: number; zoborot: number }; failed: string[] } | null;
async function closeReturnedDay(repo: Repo, sc: Scope, store: string, date: string, by: string, at: string): Promise<DayClose> {
  const reps = await fetchRows(repo, scopedQuery([store], { table: "kasa_reports", select: "id,store_name,status,returned_at,confirmed_at",
    eq: { date }, order: ["id.asc"], cap: 500 }));
  if (!reps.length) return null;
  let everReturned = false, allOk = true;
  for (const r of reps) {
    if (r.returned_at) everReturned = true;
    if (r.status !== "confirmed") { allOk = false; continue; }
    if (r.returned_at && !(r.confirmed_at && Date.parse(String(r.confirmed_at)) > Date.parse(String(r.returned_at)))) allOk = false;
  }
  if (!everReturned || !allOk) return null;
  const out = { closed: { glavna: 0, zoborot: 0 }, failed: [] as string[] };
  const jobs: [DayDoc, string, Row][] = [
    [DAYDOCS.glavna, "Главна каса", { status: "confirmed", confirmed_by: by, confirmed_at: at }],
    [DAYDOCS.zoborot, "Равнение", { status: "confirmed", confirmed_by: by }],
  ];
  for (const [d, what, patch] of jobs) {
    try {
      const rows = await fetchRows(repo, scopedQuery([store], { table: d.table, select: "id,status", eq: { date, status: "returned" }, order: ["id.asc"], cap: 5 }));
      for (const row of rows) {
        const r = await repo.updateById(d.table, String(row.id), patch, ["returned"]);
        if (typeof r !== "number") { out.failed.push(what + " (" + r + ")"); continue; }
        out.closed[d.kind] += r;
      }
    } catch (e) {
      console.error("kasa-api W3:", e);
      out.failed.push(what + " (" + (e instanceof Error ? e.message : String(e)) + ")");
    }
  }
  if (out.closed.glavna || out.closed.zoborot) {
    await auditSafe(repo, { event: "kasa_day_close", user_email: sc.email, user_role: sc.role, store_name: store,
      details: { date, closed: out.closed, failed: out.failed } });
  }
  return out;
}

// ── Заявка с обхват ───────────────────────────────────────────────────────
// Единственият начин да се построи Query: обхватът е задължителен аргумент.
// Празен обхват (напр. потребител без store_name) → нито един ред, без база.
function scopedQuery(stores: string[] | "all", q: Omit<Query, "stores" | "cap"> & { cap?: number }): Query | null {
  if (stores !== "all" && !stores.length) return null;
  return { ...q, stores, cap: q.cap ?? ROW_CAP };
}
async function fetchRows(repo: Repo, q: Query | null): Promise<Row[]> {
  if (!q) return [];
  const rows = await repo.rows(q);
  if (rows.length > q.cap) throw new HttpError(413, "too_many", "Твърде много редове — избери по-къс период или един обект.");
  // Втора преграда: ред извън обхвата не излиза, дори repo да сбърка филтъра.
  return q.stores === "all" ? rows : rows.filter((r) => inScope(q.stores, String(r.store_name)));
}
const wrap = (rows: Row[]) => ({ rows, partial: false });

// Артикулите на сторно от тялото → редове за kasa_storno_items. storno_id се
// слага тук (от проверения родител), не от тялото; id и created_at — от базата.
export function needStornoItems(v: unknown, stornoId: string): Row[] {
  if (!Array.isArray(v)) throw new HttpError(400, "bad_request", "Невалиден списък артикули.");
  if (v.length > STORNO_ITEMS_MAX) throw new HttpError(400, "bad_request", "Твърде много артикули (над " + STORNO_ITEMS_MAX + ").");
  return v.map((x, i) => {
    const it = (x && typeof x === "object" && !Array.isArray(x)) ? x as Record<string, unknown> : null;
    const bad = (what: string) => new HttpError(400, "bad_request", "Ред " + (i + 1) + ": " + what + ".");
    if (!it) throw bad("невалиден артикул");
    if (STORNO_KINDS.indexOf(String(it.kind)) < 0) throw bad("невалиден вид");
    const code = typeof it.sap_code === "string" ? it.sap_code.trim() : "";
    if (!code || code.length > 200) throw bad("липсващ или твърде дълъг SAP код");
    const nameRaw = it.article_name;
    if (nameRaw !== null && nameRaw !== undefined && typeof nameRaw !== "string") throw bad("невалидно име");
    const name = typeof nameRaw === "string" ? nameRaw.trim() : "";
    if (name.length > 500) throw bad("твърде дълго име");
    const ln = it.line_no;
    if (typeof ln !== "number" || !Number.isInteger(ln) || ln < 1 || ln > 10000) throw bad("невалиден пореден номер");
    return { storno_id: stornoId, kind: String(it.kind), sap_code: code, article_name: name || null, line_no: ln };
  });
}
// Полетата на сторно бележката (W13). Дата на сторно и на оригиналния бон —
// задължителни (както във формата); сумите — крайни числа, върнатата ≠ 0;
// текстът — низ или null, до STORNO_TEXT_MAX; причината (reason) — задължителна
// от 22.12.2026 (insert и update). Непознато поле → 400 (вкл. store_name).
export function needStornoFields(v: unknown): Row {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "bad_request", "Невалидни полета.");
  const f = v as Record<string, unknown>;
  const allowed = ["storno_date", "original_receipt_date", "returned_sum", "new_sum"].concat(STORNO_TEXT_FIELDS, STORNO_REASON_FIELDS);
  const extra = Object.keys(f).filter((k) => allowed.indexOf(k) < 0);
  if (extra.length) throw new HttpError(400, "bad_request", "Непозволено поле: " + extra.join(", ") + ".");
  const out: Row = { storno_date: needDate(f.storno_date, "storno_date"), original_receipt_date: needDate(f.original_receipt_date, "original_receipt_date") };
  for (const k of ["returned_sum", "new_sum"]) {
    const x = f[k];
    if (typeof x !== "number" || !Number.isFinite(x)) throw new HttpError(400, "bad_request", "Невалидно число (" + k + ").");
    out[k] = x;
  }
  if (!out.returned_sum) throw new HttpError(400, "bad_request", "Въведи сума на върнатия артикул.");
  for (const k of STORNO_TEXT_FIELDS) {
    const x = f[k];
    if (x !== undefined && x !== null && typeof x !== "string") throw new HttpError(400, "bad_request", "Невалиден текст (" + k + ").");
    const t = typeof x === "string" ? x : "";
    if (t.length > STORNO_TEXT_MAX) throw new HttpError(400, "bad_request", "Твърде дълъг текст (" + k + ").");
    out[k] = t;
  }
  out.reason = needText(f.reason, "причина");
  Object.assign(out, needStornoReason(f));
  return out;
}
// 3б-1б: вид / клиентска заявка / № рекламация. Връща САМО ключовете, които
// ги има в тялото (липсващ ключ при редакция = пази записаното — старият
// kasa.js). Подаден ли е видът, полетата на другите видове стават null —
// клиентска заявка без вид „клиентска поръчка“ не остава в реда.
// client_order_num при избрана заявка (client_order_id) се презаписва от
// storno_save с in_num от базата — тук само се приема.
function needStornoReason(f: Record<string, unknown>): Row {
  const out: Row = {};
  const txt = (k: string): string | null => {
    const x = f[k];
    if (x !== undefined && x !== null && typeof x !== "string") throw new HttpError(400, "bad_request", "Невалиден текст (" + k + ").");
    const t = typeof x === "string" ? x.trim() : "";
    if (t.length > STORNO_NUM_MAX) throw new HttpError(400, "bad_request", "Твърде дълъг текст (" + k + ").");
    return t || null;
  };
  if ("reason_kind" in f) {
    const k = f.reason_kind;
    if (k !== null && (typeof k !== "string" || STORNO_REASON_KINDS.indexOf(k) < 0)) {
      throw new HttpError(400, "bad_request", "Невалиден вид на причината.");
    }
    out.reason_kind = k;
  }
  if ("client_order_id" in f) {
    const x = f.client_order_id;
    out.client_order_id = x === null || x === "" ? null : needId(x, "client_order_id");
  }
  if ("client_order_num" in f) out.client_order_num = txt("client_order_num");
  if ("complaint_no" in f) {
    out.complaint_no = txt("complaint_no");
    if (out.complaint_no && !HAS_DIGIT.test(String(out.complaint_no))) {
      throw new HttpError(400, "bad_request", "№ на рекламацията трябва да съдържа поне една цифра.");
    }
  }
  // Ръчен номер (без избрана заявка) — поне една цифра.
  if (!out.client_order_id && out.client_order_num && !HAS_DIGIT.test(String(out.client_order_num))) {
    throw new HttpError(400, "bad_request", "№ на клиентската заявка трябва да съдържа поне една цифра.");
  }
  if ("reason_kind" in out) {
    if (out.reason_kind !== "client_order") { out.client_order_id = null; out.client_order_num = null; }
    if (out.reason_kind !== "complaint") out.complaint_no = null;
  }
  return out;
}
// Задължителен текст (причина за връщане, пояснение) — trim, до max знака
// (по подразбиране STORNO_TEXT_MAX; 3а-3 — RETURN_REASON_MAX).
function needText(v: unknown, what: string, max = STORNO_TEXT_MAX): string {
  const t = typeof v === "string" ? v.trim() : "";
  if (!t) throw new HttpError(400, "bad_request", "Липсва " + what + ".");
  if (t.length > max) throw new HttpError(400, "bad_request", "Твърде дълъг текст (" + what + ").");
  return t;
}
// Името на файла за показване (kasa_documents.file_name) — без управляващи
// знаци, до DOC_NAME_MAX. В пътя НЕ влиза.
export function needFileName(v: unknown): string {
  // deno-lint-ignore no-control-regex
  const t = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  if (!t) throw new HttpError(400, "bad_request", "Липсва име на файла.");
  return t.length > DOC_NAME_MAX ? t.slice(0, DOC_NAME_MAX) : t;
}
function needDocSize(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) throw new HttpError(400, "bad_request", "Невалиден размер на файла.");
  if (v > DOC_MAX_BYTES) throw new HttpError(400, "too_big", DOC_TOO_BIG);
  return v;
}
function needDocMime(v: unknown): string {
  if (typeof v !== "string" || !DOC_MIMES[v]) throw new HttpError(400, "bad_type", DOC_BAD_TYPE);
  return v;
}
function randHex(n: number): string {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
// Обектът по име / по id от stores (обхватът се проверява ОТДЕЛНО).
async function storeRow(repo: Repo, eq: Record<string, string>): Promise<Row | null> {
  const r = await repo.rows({ table: "stores", select: "id,name", stores: "all", eq, order: ["id.asc"], cap: 1 });
  return r.length === 1 ? r[0] : null;
}

// Одитът при запис не бива да провали вече направения запис — грешката отива в лога.
async function auditSafe(repo: Repo, e: AuditEntry): Promise<void> {
  try { await repo.audit(e); } catch (x) { console.error("kasa-api audit:", x); }
}

// Счетоводител без обекти (Scope.noKasa) — преди всяка заявка към касова таблица.
function needKasaRead(sc: Scope, action: Action, b: Record<string, unknown>): void {
  if (!sc.noKasa || KASA_READS.indexOf(action) < 0) return;
  if (action === "range" && Array.isArray(b.kinds) && b.kinds.length && b.kinds.every((k) => String(k) === "oborot")) return;
  throw new HttpError(403, "forbidden", "Нямате достъп до касовите данни.");
}

// ── Действия ──────────────────────────────────────────────────────────────
export async function dispatch(repo: Repo, sc: Scope, b: Record<string, unknown>, now: number): Promise<Record<string, unknown>> {
  const action = String(b.action || "") as Action;
  if (ACTIONS.indexOf(action) < 0) {
    throw new HttpError(400, "bad_action", "Непознато действие.");
  }
  if (sc.actions.indexOf(action) < 0) throw new HttpError(403, "forbidden", "Нямате достъп до касовите данни.");
  needKasaRead(sc, action, b);

  switch (action) {
    // Един ден на един обект: R2–R7, R9, R13, R15, R17.
    case "day": {
      const date = needDate(b.date, "date");
      const st = needStore(sc.stores, b.store === undefined ? sc.own : b.store);
      if (st === "all") throw new HttpError(400, "bad_request", "Липсва обект.");
      const one = (table: string, order: string[]) => fetchRows(repo, scopedQuery(st, { table, select: "*", eq: { date }, order }));
      const [reports, glavna, zoborot, documents] = await Promise.all([
        one("kasa_reports", ["pos_number.asc", "id.asc"]),
        one("kasa_glavna", ["id.asc"]),
        one("kasa_zoborot", ["created_at.desc", "id.desc"]),
        one("kasa_documents", ["created_at.asc", "id.asc"]),
      ]);
      return { store: st[0], date, reports, glavna, zoborot, documents };
    }

    // Период по видове: R1, R10, R14, R18–R21, R23–R25.
    case "range": {
      const kinds = Array.isArray(b.kinds) ? b.kinds.map(String) : [];
      if (!kinds.length || kinds.some((k) => !KINDS[k])) throw new HttpError(400, "bad_request", "Невалидни видове (kinds).");
      const from = needDate(b.from, "from");
      const to = needDate(b.to, "to");
      if (from > to) throw new HttpError(400, "bad_request", "Началото е след края.");
      const st = needStore(sc.stores, b.store);
      if ((st === "all" || st.length > 1) && daysBetween(from, to) > MAX_RANGE_DAYS) {
        throw new HttpError(400, "range_too_long", "Периодът е над " + MAX_RANGE_DAYS + " дни — избери по-къс или един обект.");
      }
      const withReturned = b.include_returned === true;
      const preset = typeof b.cols === "string" ? b.cols : null;
      const out: Record<string, unknown> = {};
      await Promise.all(kinds.map(async (k) => {
        const d = KINDS[k];
        let select = d.select;
        if (preset) {
          const p = COL_PRESETS[k] && COL_PRESETS[k][preset];
          if (!p) throw new HttpError(400, "bad_request", "Невалиден избор на колони.");
          select = p;
        }
        // include_returned: (дата ≥ from) ИЛИ върнат, горната граница — винаги (решение 6).
        const q = withReturned && (k === "reports" || k === "zoborot" || k === "glavna" || k === "storno")
          ? scopedQuery(st, { table: d.table, select, orReturned: { col: d.dateCol, from }, lte: [d.dateCol, to], order: d.order, embedOrder: d.embedOrder })
          : scopedQuery(st, { table: d.table, select, gte: [d.dateCol, from], lte: [d.dateCol, to], order: d.order, embedOrder: d.embedOrder });
        out[k] = wrap(await fetchRows(repo, q));
      }));
      return { from, to, kinds: out };
    }

    // Редовете на едно сторно — само ако сторното е в обхвата (R11).
    case "storno_items": {
      const id = needId(b.storno_id, "storno_id");
      const parent = await fetchRows(repo, scopedQuery(sc.stores, { table: "kasa_storno", select: "id,store_name", eq: { id }, order: ["id.asc"], cap: 1 }));
      if (!parent.length) throw new HttpError(404, "not_found", "Няма такава сторно бележка във вашия обхват.");
      // kasa_storno_items няма store_name — обхватът е проверен на родителя.
      const items = await repo.rows({ table: "kasa_storno_items", select: "*", stores: "all", eq: { storno_id: id }, order: ["kind.asc", "line_no.asc"], cap: ROW_CAP });
      return { storno_id: id, items };
    }

    // Банерът при вход: R28 (своя обект) + R29 (admin / accounting в обхвата).
    case "banner": {
      const own = sc.own ? [sc.own] : [];
      const returned = await fetchRows(repo, scopedQuery(own, { table: "kasa_reports", select: "store_name,date,pos_number,return_reason,returned_by",
        eq: { status: "returned" }, order: ["date.desc", "id.desc"] }));
      const res: Record<string, unknown> = { returned_reports: returned };
      if (sc.stornoBanner) {
        const rows = await fetchRows(repo, scopedQuery(sc.stores, { table: "kasa_storno", select: "store_name,returned_sum,new_sum,articles",
          gte: ["storno_date", isoDaysAgo(STORNO_BANNER_DAYS, now)], order: ["id.asc"] }));
        const by: Record<string, number> = {};
        let count = 0;
        rows.forEach((r) => {
          if (stornoIndicator(r.returned_sum, r.new_sum, r.articles).flagged) { count++; by[String(r.store_name)] = (by[String(r.store_name)] || 0) + 1; }
        });
        res.storno_flagged = { count, by_store: by, read: rows.length, partial: false };
      }
      return res;
    }

    // Колекторите в report.js: R26 (daily_kasa), R27 (cross_kasa).
    case "report_rows": {
      const st = sc.reportStores;
      if (b.kind === "daily_kasa") {
        const day = needDate(b.day, "day");
        const [retReports, retZob, dayReports, dayZob] = await Promise.all([
          fetchRows(repo, scopedQuery(st, { table: "kasa_reports", select: "store_name,date,pos_number,razlika,status,return_reason,returned_at", eq: { status: "returned" }, order: ["date.desc", "id.desc"] })),
          fetchRows(repo, scopedQuery(st, { table: "kasa_zoborot", select: "store_name,date,razlika,status,return_reason,returned_at", eq: { status: "returned" }, order: ["date.desc", "id.desc"] })),
          fetchRows(repo, scopedQuery(st, { table: "kasa_reports", select: "store_name,date,pos_number,razlika,status", eq: { date: day }, order: ["store_name.asc", "id.asc"] })),
          fetchRows(repo, scopedQuery(st, { table: "kasa_zoborot", select: "store_name,date,razlika,status", eq: { date: day }, order: ["store_name.asc", "id.asc"] })),
        ]);
        // Отчетите по датите на върнатите равнения — мрежата от report.js:476.
        const dates = Array.from(new Set(retZob.map((r) => String(r.date)))).filter((d) => ISO.test(d)).sort();
        let fixReports: Row[] = [];
        if (dates.length) {
          const lo = dates[0], hi = dates[dates.length - 1];
          const raw = await fetchRows(repo, scopedQuery(st, { table: "kasa_reports", select: "store_name,date,status", gte: ["date", lo], lte: ["date", hi], order: ["date.asc", "id.asc"] }));
          fixReports = raw.filter((r) => dates.indexOf(String(r.date)) >= 0);
        }
        return { kind: "daily_kasa", day, returned_reports: retReports, returned_zoborot: retZob, fix_reports: fixReports, day_reports: dayReports, day_zoborot: dayZob };
      }
      if (b.kind === "cross_kasa") {
        const fromStamp = needStamp(b.from_stamp, "from_stamp");
        const toStamp = b.to_stamp ? needStamp(b.to_stamp, "to_stamp") : null;
        const fromIso = needDate(b.from_iso, "from_iso");
        const toIso = b.to_iso ? needDate(b.to_iso, "to_iso") : null;
        const [storno, zoborot, stornoWeek] = await Promise.all([
          fetchRows(repo, scopedQuery(st, { table: "kasa_storno", select: "store_name,status", gte: ["created_at", fromStamp], ...(toStamp ? { lt: ["created_at", toStamp] as [string, string] } : {}), order: ["id.asc"] })),
          fetchRows(repo, scopedQuery(st, { table: "kasa_zoborot", select: "store_name,status", gte: ["date", fromIso], ...(toIso ? { lte: ["date", toIso] as [string, string] } : {}), order: ["id.asc"] })),
          toIso
            ? fetchRows(repo, scopedQuery(st, { table: "kasa_storno", select: "store_name,storno_date,returned_sum,new_sum,articles,reason,store_comment,status,reason_kind,client_order_num,complaint_no", gte: ["storno_date", fromIso], lte: ["storno_date", toIso], order: ["id.asc"] }))
            : Promise.resolve([] as Row[]),
        ]);
        return { kind: "cross_kasa", storno, zoborot, storno_week: stornoWeek };
      }
      throw new HttpError(400, "bad_request", "Невалиден вид отчет (kind).");
    }

    // Временен линк към файл — по id на реда, пътят е от базата (решение 8: 300 сек).
    case "doc_url": {
      const id = needId(b.document_id, "document_id");
      const rows = await fetchRows(repo, scopedQuery(sc.stores, { table: "kasa_documents", select: "id,store_name,file_url,file_name", eq: { id }, order: ["id.asc"], cap: 1 }));
      if (!rows.length) throw new HttpError(404, "not_found", "Няма такъв документ във вашия обхват.");
      const path = String(rows[0].file_url || "");
      if (!path) throw new HttpError(404, "not_found", "Документът няма файл.");
      const url = await repo.signUrl(path, DOC_URL_SECONDS);
      if (!url) throw new HttpError(404, "no_file", "Файлът липсва в хранилището.");
      return { url, expires_in: DOC_URL_SECONDS, file_name: rows[0].file_name || null };
    }

    // ОСТАРЯЛА — маха се при 3д на kasa_storno_items, след 2 работни дни с 0
    // извиквания в edge_logs (claude/open/26-11-kasa-etap3-zapisi.md). Новият
    // kasa.js пише през storno_save; тази остава НЕПРОМЕНЕНА за стария клиент.
    // Артикулите на сторно (W14 + W15, stornoSaveItems): старите се трият, новите
    // се записват — две стъпки, като днес (транзакцията — етап 3, storno_save).
    // Провалено изтриване НЕ продължава към записа: иначе сторното се удвоява.
    case "storno_items_save": {
      const id = needId(b.storno_id, "storno_id");
      const parent = await fetchRows(repo, scopedQuery(sc.stores, { table: "kasa_storno", select: "id,store_name", eq: { id }, order: ["id.asc"], cap: 1 }));
      if (!parent.length) throw new HttpError(404, "not_found", "Няма такава сторно бележка във вашия обхват.");
      const rows = needStornoItems(b.items, id);
      const removed = await repo.deleteEq("kasa_storno_items", "storno_id", id);
      let added = 0;
      try {
        added = rows.length ? await repo.insertRows("kasa_storno_items", rows) : 0;
      } catch (e) {
        // Старите вече ги няма — казва се изрично, за да се запази бележката пак.
        console.error("kasa-api storno_items_save insert:", e);
        throw new HttpError(500, "items_not_saved", "Артикулите не се записаха — запази бележката отново.");
      }
      await auditSafe(repo, { event: "kasa_storno_items_save", user_email: sc.email, user_role: sc.role,
        store_name: String(parent[0].store_name), details: { storno_id: id, removed, added } });
      return { storno_id: id, removed, added };
    }

    // Сторно бележка + артикули (W13–W15, submitStornoForm) — ЕДНА транзакция
    // (RPC kasa_storno_save). mode "update": редът трябва да е в обхвата, а
    // обектът е неговият от базата — тялото не носи store_name. mode "insert":
    // своя обект (users.store_name), id — от браузъра (повторен опит → 409).
    case "storno_save": {
      const id = needId(b.id, "id");
      const fields = needStornoFields(b.fields);
      const items = needStornoItems(b.items, id);
      if (!items.some((x) => x.kind === "returned")) throw new HttpError(400, "bad_request", "Добави поне 1 върнат артикул.");
      let store: string;
      if (b.mode === "update") {
        const cur = await fetchRows(repo, scopedQuery(sc.stores, { table: "kasa_storno", select: "id,store_name", eq: { id }, order: ["id.asc"], cap: 1 }));
        if (!cur.length) throw new HttpError(404, "not_found", "Няма такава сторно бележка във вашия обхват.");
        store = String(cur[0].store_name);
      } else if (b.mode === "insert") {
        if (!sc.own) throw new HttpError(400, "bad_request", "Потребителят няма обект.");
        store = sc.own;
      } else throw new HttpError(400, "bad_request", "Невалиден вид запис (mode).");
      // 3б-1б: избраната клиентска заявка — само от обекта на сторното (Р2);
      // номерът за показване е in_num от базата, не текстът от браузъра.
      if (fields.client_order_id) {
        const co = await fetchRows(repo, scopedQuery([store], { table: "client_orders", select: "id,store_name,in_num",
          eq: { id: String(fields.client_order_id) }, order: ["id.asc"], cap: 1 }));
        if (!co.length || String(co[0].store_name) !== store) {
          throw new HttpError(400, "client_order_store", "Клиентската заявка не е от обекта на сторното.");
        }
        fields.client_order_num = co[0].in_num == null ? null : String(co[0].in_num);
      }
      const r = await repo.stornoSave({ mode: b.mode, id, store_name: store, actor: sc.name || sc.email, fields,
        items: items.map((x) => ({ kind: x.kind, sap_code: x.sap_code, article_name: x.article_name, line_no: x.line_no })) });
      if (r === "missing") throw new HttpError(404, "not_found", "Сторно бележката вече я няма.");
      if (r === "conflict") throw new HttpError(409, "conflict", "Тази сторно бележка вече е записана — презареди списъка.");
      return { id: r, store, mode: b.mode, items: items.length };
    }

    // Връщане за коментар (W11) — admin, accounting в обхвата. Вече върнато → 409.
    case "storno_return": {
      const id = needId(b.id, "id");
      const reason = needText(b.reason, "причина за връщане");
      const cur = await fetchRows(repo, scopedQuery(sc.stores, { table: "kasa_storno", select: "id,store_name,status", eq: { id }, order: ["id.asc"], cap: 1 }));
      if (!cur.length) throw new HttpError(404, "not_found", "Няма такава сторно бележка във вашия обхват.");
      if (cur[0].status === "returned") throw new HttpError(409, "already_returned", "Бележката вече е върната за коментар.");
      const r = await repo.updateById("kasa_storno", id, { status: "returned", return_reason: reason, returned_by: sc.name || sc.email,
        returned_at: new Date(now).toISOString(), store_comment: null });
      if (typeof r !== "number") throw new HttpError(500, "internal", "Вътрешна грешка.");
      if (!r) throw new HttpError(404, "not_found", "Сторно бележката вече я няма.");
      await auditSafe(repo, { event: "kasa_storno_return", user_email: sc.email, user_role: sc.role,
        store_name: String(cur[0].store_name), details: { storno_id: id, reason } });
      return { id, store: cur[0].store_name, status: "returned" };
    }

    // Пояснение от обекта (W12) — само върната бележка в обхвата.
    case "storno_resubmit": {
      const id = needId(b.id, "id");
      const comment = needText(b.comment, "пояснение");
      const cur = await fetchRows(repo, scopedQuery(sc.stores, { table: "kasa_storno", select: "id,store_name,status", eq: { id }, order: ["id.asc"], cap: 1 }));
      if (!cur.length) throw new HttpError(404, "not_found", "Няма такава сторно бележка във вашия обхват.");
      if (cur[0].status !== "returned") throw new HttpError(409, "not_returned", "Бележката не е върната за коментар — презареди списъка.");
      const r = await repo.updateById("kasa_storno", id, { status: "resubmitted", store_comment: comment, resubmitted_by: sc.name || sc.email,
        resubmitted_at: new Date(now).toISOString() });
      if (typeof r !== "number") throw new HttpError(500, "internal", "Вътрешна грешка.");
      if (!r) throw new HttpError(404, "not_found", "Сторно бележката вече я няма.");
      await auditSafe(repo, { event: "kasa_storno_resubmit", user_email: sc.email, user_role: sc.role,
        store_name: String(cur[0].store_name), details: { storno_id: id } });
      return { id, store: cur[0].store_name, status: "resubmitted" };
    }

    // Сторно бележка (W16, deleteStornoEntry). Артикулите — ON DELETE CASCADE.
    case "storno_delete": {
      const id = needId(b.id, "id");
      const parent = await fetchRows(repo, scopedQuery(sc.stores, { table: "kasa_storno",
        select: "id,store_name,storno_date,original_receipt_date,articles,returned_sum,new_sum,status,created_by", eq: { id }, order: ["id.asc"], cap: 1 }));
      if (!parent.length) throw new HttpError(404, "not_found", "Няма такава сторно бележка във вашия обхват.");
      const deleted = await repo.deleteEq("kasa_storno", "id", id);
      await auditSafe(repo, { event: "kasa_storno_delete", user_email: sc.email, user_role: sc.role,
        store_name: String(parent[0].store_name), details: { ...parent[0], deleted } });
      return { id, deleted };
    }

    // Вечерен оборот — нов запис (W21 обект, W22 ЦО). Без audit_log (решение 4).
    case "oborot_save": {
      const today = sofiaToday(now);
      const fields = needOborotFields(b.fields);
      let store: string, date: string;
      if (sc.oborot === "co") {
        if (typeof b.store !== "string" || !b.store) throw new HttpError(400, "bad_request", "Избери обект.");
        const st = needStore(sc.stores, b.store);
        if (st === "all" || isCentralOffice(st[0])) throw new HttpError(400, "bad_request", "Този обект не подава оборот.");
        store = st[0];
        date = b.date === undefined || b.date === null || b.date === "" ? today : needDate(b.date, "date");
        if (date > today) throw new HttpError(400, "future_date", "Денят още не е настъпил.");
      } else {
        // Обектът: само своя обект и само днес — подадена дата не се чете.
        const st = needStore([String(sc.own)], b.store);
        store = (st as string[])[0];
        date = today;
      }
      const row: Row = { store_name: store, date, ...fields, created_by: sc.name || null };
      const r = await repo.insertRow("daily_turnover", row);
      if (typeof r !== "number") oborotWriteFail(r);
      return { store, date, saved: r };
    }

    // Вечерен оборот — корекция от ЦО (W23). Обектът на реда е от базата.
    case "oborot_edit": {
      const id = needId(b.id, "id");
      const today = sofiaToday(now);
      const fields = needOborotFields(b.fields);
      const cur = await fetchRows(repo, scopedQuery(sc.stores, { table: "daily_turnover", select: "id,store_name,date", eq: { id }, order: ["id.asc"], cap: 1 }));
      if (!cur.length) throw new HttpError(404, "not_found", "Няма такъв запис във вашия обхват.");
      const store = String(cur[0].store_name);
      const patch: Row = { ...fields };
      if (b.date !== undefined && b.date !== null && b.date !== "" && b.date !== cur[0].date) {
        const date = needDate(b.date, "date");
        if (date > today) throw new HttpError(400, "future_date", "Денят още не е настъпил.");
        const taken = await fetchRows(repo, scopedQuery([store], { table: "daily_turnover", select: "id", eq: { date }, order: ["id.asc"], cap: 5 }));
        if (taken.some((x) => String(x.id) !== id)) throw new HttpError(409, "conflict", OBOROT_TAKEN);
        patch.date = date;
      }
      const r = await repo.updateById("daily_turnover", id, patch);
      if (typeof r !== "number") oborotWriteFail(r);
      if (!r) throw new HttpError(404, "not_found", "Записът вече го няма.");
      return { id, store, date: patch.date || cur[0].date, saved: r };
    }

    // Документ, стъпка 1 (W17): подписан адрес за качване. Обектът — kasa /
    // manager: своя (друг в тялото → 403); admin / accounting: в обхвата.
    // Пътят е от сървъра: нищо от тялото не влиза в него без бял списък.
    case "doc_upload_url": {
      const today = sofiaToday(now);
      const date = needDate(b.date, "date");
      if (date > today) throw new HttpError(400, "future_date", "Денят още не е настъпил.");
      const rt = String(b.report_type || ""), dt = String(b.doc_type || "");
      if (DOC_REPORT_TYPES.indexOf(rt) < 0) throw new HttpError(400, "bad_request", "Невалиден вид отчет.");
      if (DOC_TYPES.indexOf(dt) < 0) throw new HttpError(400, "bad_request", "Невалиден тип документ.");
      needFileName(b.file_name);
      const size = needDocSize(b.size);
      const mime = needDocMime(b.mime);
      const st = needStore(sc.stores, b.store === undefined || b.store === null || b.store === "" ? sc.own : b.store);
      if (st === "all") throw new HttpError(400, "bad_request", "Липсва обект.");
      const s = await storeRow(repo, { name: st[0] });
      if (!s || !UUID.test(String(s.id))) throw new HttpError(400, "bad_store", "Непознат обект.");
      const path = "s/" + String(s.id).toLowerCase() + "/" + date + "/" + rt + "_" + dt + "_" +
        String(now).padStart(13, "0") + "_" + randHex(4) + "." + DOC_MIMES[mime];
      const url = await repo.signUpload(path);
      if (!url) throw new HttpError(500, "upload_url", "Хранилището не даде адрес за качване — опитай пак.");
      return { path, upload_url: url, store: st[0], date, max_bytes: DOC_MAX_BYTES, size };
    }

    // Документ, стъпка 2 (W18): вписване в kasa_documents. Обектът, датата и
    // видовете — от пътя (само форматът на doc_upload_url); размерът и видът —
    // от storage, не от тялото. Повторно вписване на същия път → 409.
    case "doc_register": {
      const m = typeof b.path === "string" ? DOC_PATH.exec(b.path) : null;
      if (!m) throw new HttpError(400, "bad_path", "Невалиден път на файла.");
      const path = String(b.path);
      const fileName = needFileName(b.file_name);
      const s = await storeRow(repo, { id: m[1] });
      if (!s || !inScope(sc.stores, String(s.name))) throw new HttpError(403, "forbidden_store", "Нямате достъп до касата на този обект.");
      const store = String(s.name);
      const dup = await fetchRows(repo, scopedQuery([store], { table: "kasa_documents", select: "id", eq: { file_url: path }, order: ["id.asc"], cap: 1 }));
      if (dup.length) throw new HttpError(409, "already_registered", "Този файл вече е вписан в документите.");
      const info = await repo.objectInfo(path);
      if (!info) throw new HttpError(404, "no_file", "Файлът не е качен в хранилището — качи го пак.");
      if (!(info.size > 0) || info.size > DOC_MAX_BYTES) throw new HttpError(400, "too_big", DOC_TOO_BIG);
      if (DOC_MIMES[info.mime] !== m[7]) throw new HttpError(400, "bad_type", DOC_BAD_TYPE);
      const row: Row = { store_name: store, date: m[2], report_type: m[3], doc_type: m[4], file_name: fileName,
        file_url: path, file_size: info.size, uploaded_by: sc.name || sc.email };
      const r = await repo.insertRow("kasa_documents", row);
      if (typeof r !== "number" || !r) throw new HttpError(500, "internal", "Документът не се записа — опитай пак.");
      await auditSafe(repo, { event: "kasa_doc_upload", user_email: sc.email, user_role: sc.role, store_name: store,
        details: { path, file_name: fileName, size: info.size, mime: info.mime, date: m[2], report_type: m[3], doc_type: m[4] } });
      return { path, store, date: m[2], file_name: fileName, file_size: info.size };
    }

    // ПОС отчет — нов (W1 POST) или редакция (W1 PATCH). Без audit_log (решение 4).
    case "report_save": {
      const fields = needReportFields(b.fields, sofiaToday(now));
      if (b.mode === "update") {
        const id = needId(b.id, "id");
        const cur = await reportRow(repo, sc, id, "id,store_name,status");
        if (!cur.length) throw new HttpError(404, "not_found", "Няма такъв ПОС отчет във вашия обхват.");
        if (REPORT_EDITABLE.indexOf(String(cur[0].status)) < 0) throw new HttpError(409, "locked", "Потвърденият отчет не може да се редактира");
        // Редакцията минава направо — проверката за повторен ПОС е само за нов
        // отчет (иначе поправката на върнат се спъва в самата себе си).
        const r = await repo.updateById("kasa_reports", id, { ...fields, status: "draft" }, REPORT_EDITABLE);
        if (typeof r !== "number") throw new HttpError(500, "internal", "Вътрешна грешка.");
        if (!r) throw new HttpError(409, "changed", REPORT_CHANGED);
        return { id, store: cur[0].store_name, date: fields.date, mode: "update", status: "draft" };
      }
      if (b.mode !== "insert") throw new HttpError(400, "bad_request", "Невалиден вид запис (mode).");
      if (!sc.own) throw new HttpError(400, "bad_request", "Потребителят няма обект.");
      if (!inScope(sc.stores, sc.own)) throw new HttpError(403, "forbidden_store", "Нямате достъп до касата на този обект.");
      const store = sc.own;
      const same = await fetchRows(repo, scopedQuery([store], { table: "kasa_reports", select: "id,store_name,status,cashier_name",
        eq: { date: String(fields.date), pos_number: String(fields.pos_number) }, order: ["id.asc"], cap: 200 }));
      // Върнатият отчет си има свой път — „✏️ Редактирай“ (Добрич 15.09.2026). Забрана.
      if (same.some((x) => x.status === "returned")) {
        throw new HttpError(409, "returned_exists", "Има върнат отчет за ПОС " + fields.pos_number + " — поправи него (✏️ Редактирай)");
      }
      // Същият касиер — ВЪПРОС в браузъра (две смени на един касиер са възможни).
      if (b.force !== true && same.some((x) => normName(x.cashier_name) === normName(fields.cashier_name))) {
        throw new HttpError(409, "same_cashier", "Вече има отчет на " + fields.cashier_name + " за ПОС " + fields.pos_number + " на тази дата.");
      }
      const r = await repo.insertRow("kasa_reports", { ...fields, store_name: store, status: "draft" });
      if (typeof r !== "number" || !r) throw new HttpError(500, "internal", "Отчетът не се записа — опитай пак.");
      return { store, date: fields.date, mode: "insert", status: "draft" };
    }

    // Потвърждаване (W2) — само чернова; празен отчет не (и трите нули).
    case "report_confirm": {
      const id = needId(b.id, "id");
      const cur = await reportRow(repo, sc, id, "id,store_name,date,pos_number,status,total_turnover,cash_turnover,counted_cash");
      if (!cur.length) throw new HttpError(404, "not_found", "Няма такъв ПОС отчет във вашия обхват.");
      const c = cur[0];
      if (c.status !== "draft") throw new HttpError(409, "not_draft", "Отчетът не е чернова — презареди.");
      if (num0(c.total_turnover) && num0(c.counted_cash) && num0(c.cash_turnover)) {
        throw new HttpError(400, "empty_report", "Празен отчет не може да се потвърди");
      }
      const at = new Date(now).toISOString(), by = sc.name || sc.email;
      const r = await repo.updateById("kasa_reports", id, { status: "confirmed", confirmed_at: at, confirmed_by: by }, ["draft"]);
      if (typeof r !== "number") throw new HttpError(500, "internal", "Вътрешна грешка.");
      if (!r) throw new HttpError(409, "changed", REPORT_CHANGED);
      await auditSafe(repo, { event: "kasa_report_confirm", user_email: sc.email, user_role: sc.role, store_name: String(c.store_name),
        details: { report_id: id, date: c.date, pos_number: c.pos_number } });
      // W3 (3а-2): последният потвърден ПОС отчет на върнат ден затваря Главна каса и Равнение.
      const dayClose = await closeReturnedDay(repo, sc, String(c.store_name), String(c.date), by, at);
      return { id, store: c.store_name, date: c.date, status: "confirmed", confirmed_at: at, confirmed_by: by, day_close: dayClose };
    }

    // Главна каса (W4–W6) и Равнение (W8–W10) — 3а-2.
    case "glavna_save": return dayDocSave(repo, sc, DAYDOCS.glavna, b, now);
    case "zoborot_save": return dayDocSave(repo, sc, DAYDOCS.zoborot, b, now);
    case "glavna_confirm": return dayDocConfirm(repo, sc, DAYDOCS.glavna, b, now);
    case "zoborot_confirm": return dayDocConfirm(repo, sc, DAYDOCS.zoborot, b, now);
    case "glavna_unlock": return dayDocUnlock(repo, sc, DAYDOCS.glavna, b);
    case "zoborot_unlock": return dayDocUnlock(repo, sc, DAYDOCS.zoborot, b);

    // „📤 Изпрати за проверка“ (W19, markReady) — обектът на потребителя
    // (users.store_name — бутонът е на собствения обект). Само потвърдените ПОС
    // отчети за датата, всеки поотделно — статусът и в самия UPDATE (разключен
    // междувременно → в failed). Без audit_log (не е смяна на статус — решение 4).
    case "day_mark_ready": {
      const date = needDate(b.date, "date");
      if (!sc.own) throw new HttpError(400, "bad_request", "Потребителят няма обект.");
      if (!inScope(sc.stores, sc.own)) throw new HttpError(403, "forbidden_store", "Нямате достъп до касата на този обект.");
      const store = sc.own;
      const reps = await fetchRows(repo, scopedQuery([store], { table: "kasa_reports", select: "id,store_name,pos_number,cashier_name,status",
        eq: { date }, order: ["pos_number.asc", "id.asc"], cap: 500 }));
      if (!reps.length) throw new HttpError(404, "no_reports", "Няма касови отчети за " + date.slice(8, 10) + "." + date.slice(5, 7));
      const conf = reps.filter((r) => r.status === "confirmed");
      // Върнатият върви с черновите: не се изпраща, но се изброява (markReady).
      const pending = reps.filter((r) => r.status === "draft" || r.status === "returned").map(posRow);
      if (!conf.length) throw new HttpError(409, "none_confirmed", "Няма потвърдени отчети за изпращане. Потвърди ги първо!");
      const at = new Date(now).toISOString(), by = sc.name || sc.email;
      const sent: string[] = [];
      const failed: Record<string, unknown>[] = [];
      for (const r of conf) {
        const id = String(r.id);
        try {
          const n = await repo.updateById("kasa_reports", id, { ready_at: at, ready_by: by }, ["confirmed"]);
          if (n === 1) sent.push(id);
          else failed.push({ ...posRow(r), message: n === 0 ? "отчетът е променен междувременно — презареди" : String(n) });
        } catch (e) {
          console.error("kasa-api day_mark_ready:", e);
          failed.push({ ...posRow(r), message: e instanceof Error ? e.message : String(e) });
        }
      }
      return { store, date, ready_at: at, ready_by: by, sent, failed, pending };
    }

    // „↩ Върни за корекция“ (W20, returnKasaForRevision) — admin, accounting;
    // обектът — в обхвата. ВСИЧКИ ПОС отчети + Главна каса + Равнение за
    // обекта и датата — една транзакция (RPC kasa_day_return). Кой / кога — от
    // сървъра. audit_log — да (решение 4).
    case "day_return": {
      if (typeof b.store !== "string" || !b.store) throw new HttpError(400, "bad_request", "Липсва обект.");
      const store = (needStore(sc.stores, b.store) as string[])[0];
      const date = needDate(b.date, "date");
      const reason = needText(b.reason, "причина за връщане", RETURN_REASON_MAX);
      const reps = await fetchRows(repo, scopedQuery([store], { table: "kasa_reports", select: "id,store_name,status",
        eq: { date }, order: ["id.asc"], cap: 500 }));
      if (!reps.length) throw new HttpError(404, "no_reports", "Няма отчети за тази дата");
      const at = new Date(now).toISOString(), by = sc.name || sc.email;
      let r: { reports: number; glavna: number; zoborot: number } | "missing";
      try {
        r = await repo.dayReturn({ store_name: store, date, reason, actor: by, at });
      } catch (e) {
        console.error("kasa-api day_return:", e);
        throw new HttpError(500, "return_failed", RETURN_FAILED);
      }
      if (r === "missing") throw new HttpError(404, "no_reports", "Няма отчети за тази дата");
      await auditSafe(repo, { event: "kasa_day_return", user_email: sc.email, user_role: sc.role, store_name: store,
        details: { date, reason, returned: r, was_status: reps.map((x) => x.status) } });
      return { store, date, status: "returned", returned_at: at, returned_by: by, returned: r };
    }

    // Разключване (W7) — admin, accounting; само потвърден → чернова.
    case "report_unlock": {
      const id = needId(b.id, "id");
      const cur = await reportRow(repo, sc, id, "id,store_name,date,pos_number,status,confirmed_by");
      if (!cur.length) throw new HttpError(404, "not_found", "Няма такъв ПОС отчет във вашия обхват.");
      const c = { ...cur[0] };   // копие — одитът пише предишния confirmed_by
      if (c.status !== "confirmed") throw new HttpError(409, "not_confirmed", "Отчетът не е потвърден — презареди.");
      const r = await repo.updateById("kasa_reports", id, { status: "draft", confirmed_at: null, confirmed_by: null }, ["confirmed"]);
      if (typeof r !== "number") throw new HttpError(500, "internal", "Вътрешна грешка.");
      if (!r) throw new HttpError(409, "changed", REPORT_CHANGED);
      await auditSafe(repo, { event: "kasa_report_unlock", user_email: sc.email, user_role: sc.role, store_name: String(c.store_name),
        details: { report_id: id, date: c.date, pos_number: c.pos_number, was_confirmed_by: c.confirmed_by ?? null } });
      return { id, store: c.store_name, date: c.date, status: "draft" };
    }
  }
  throw new HttpError(400, "bad_action", "Непознато действие.");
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
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

// now — в СЕКУНДИ (като grafik-api и verifySession); само за тестовете.
export async function handleKasa(req: Request, getRepo: () => Repo, now?: number): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ ok: false, message: "Method not allowed" }, 405);
  let body: unknown;
  try { body = await req.json(); } catch { return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400); }
  if (!isObj(body)) return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400);

  // 1) Пропускът — преди базата.
  const sess = await verifySession(body.session, now);
  if (!sess) return json({ ok: false, reason: "session_expired", message: "Сесията е изтекла — влез отново." }, 401);

  try {
    const repo = getRepo();
    // 2) Актуалният потребител — ролята и обектът са оттук, не от пропуска.
    const user = await repo.getUser(String(sess.uid));
    if (!user || user.active === false) return json({ ok: false, reason: "forbidden", message: "Потребителят не е намерен или е неактивен." }, 403);
    // 3) Обхват. 4) Действие.
    const sc = resolveScope(user);
    const t0 = Date.now();
    const result = await dispatch(repo, sc, body, now === undefined ? Date.now() : now * 1000);
    // За мерене на пилота (function_logs, решение 12): действие, роля, време — без лични данни.
    console.log(JSON.stringify({ kasa_api: String(body.action || ""), role: sc.role, dispatch_ms: Date.now() - t0 }));
    return json({ ok: true, ...result }, 200);
  } catch (e) {
    if (e instanceof HttpError) return json({ ok: false, reason: e.reason, message: e.message }, e.status);
    console.error("kasa-api error:", e);
    return json({ ok: false, reason: "internal", message: "Вътрешна грешка." }, 500);
  }
}
