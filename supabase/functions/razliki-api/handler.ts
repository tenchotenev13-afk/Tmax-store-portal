// supabase/functions/razliki-api/handler.ts
// Разлики, етап Р1 (сесия razliki-r1, 14.12.2026) — единственият път за ЗАПИС
// по D1, D2, D3, D18–D21 от claude/spravochnici-razliki-dizajn.md (т.1.2):
//   report_submit         D1  — бланка + редове в ЕДНА транзакция
//                               (rpc razliki_report_submit; днес бяха две
//                               заявки и можеше да остане бланка без редове)
//   line_save             D2  — нов ред (canAddSD) / редакция (canEditSD) с
//                               полетата по роля като submitSD
//   line_correct          D3  — корекция от обекта (бутонът ✏️)
//   line_attachments_set  D18, D20, D21 — attachments на реда (add / remove)
//   report_photos_set     D19, D21 — photos на бланката (add / remove)
// Етап Р2 (сесия razliki-r2, 16.12.2026) — действията на обекта и склада:
//   line_store_response   D4  — „ПУСНАТО В SAP“ / „НЯМА НАЛИЧНОСТ“ (+ № ZSTR)
//   line_sent_back        D5  — „📄 ИЗПИСАНО КЪМ СКЛАДА“ с № на документ
//   line_late_receive     D6  — „📦 Получено междувременно“ (ред + бланка, rpc)
//   line_confirm          D7  — ПРИЕТО / ПРИЕТО В SAP / Прието обратно (ред + бланка, rpc)
//   line_mark_taken       D8  — „✅ Взета / Върната / 📥 Заприходена …“
//   line_wh_response      D9  — отговорът на склада
//   line_stock_fixed      D10 — „✅ Наличността е оправена“
//   line_to_co            D11 — „➡️ Към Контролинг“
//   line_delete_own       D23 — обектът трие свой ред от прясна бланка
//   report_delete_own     D24 — обектът трие своя прясна бланка (≤ 72 ч; rpc)
// МО1а (сесия razliki-mo1a, 16.12.2026) — Разлики между обекти (посока
// 'between_stores', claude/razliki-mezhdu-obekti-dizajn.md т.8):
//   report_submit         + between_stores: получателят (офисът — за обект от
//                               обхвата), изпращач ≠ получател, двата в stores, не
//                               склад / ЦО, получателят — в app_settings
//                               between_stores_stores; товар / превоз по избор,
//                               сверени с Трансфери
//   bs_sender_respond     — отговорът на изпращача (manager / sklad на counterpart);
//                               „Не съм съгласен“ — с коментар, ескалира веднага
//   bs_receiver_confirm   — „Прието“ / „Изписано“ на получателя (ред + бланка, rpc)
//   bs_close              — регионален на един от двата / група controlling,
//                               само ескалиран ред (ред + бланка, rpc)
// Без бутони в портала (МО1б) и без известия (МО1б / МО1г).
// МО1в (сесия razliki-mo1v-prehvarlen, 17.12.2026): прехвърлен товар
// (transfer_cargo.prev_cargo_id) — изпращачът е обектът, откъдето е ТРЪГНАЛ
// товарът (първото звено; bsCargoOrigin дочита веригата, rzBsChainNext пази
// от кръг и от повече от 10 прехвърляния → 409, липсващо звено → 409).
// Получателят и transfer_id / transfer_cargo_id — по последния товар.
// Р3а (сесия razliki-r3, 17.12.2026) — действията на офиса, част първа:
//   route_close           D12 — „✅ Приключи (от свое име)“ (ред + бланка, rpc
//                               razliki_line_route_close)
//   line_resolve          D13 — решение по ред: ред + „За връщане“ + бланка в
//                               ЕДНА транзакция (rpc razliki_line_resolve)
//   line_return_add       ред в „За връщане“ (autoCreateReturnFromDiff: „↩️ Добави
//                               в За връщане“ и записът на ред тип „Връщане“ от модала)
//   line_credit_note      D14 — кредитното известие (тип „Липса“)
//   report_email_skip     D16 — „✓ Без имейл“ (условен запис: още чака имейл)
//   report_email_mark     D17 — имейлът до доставчика е пратен
// Р3б (сесия razliki-r3b, 18.12.2026) — действията на офиса, част втора:
//   report_move           D15 — Доставчик ↔ Сторна: категориите + № поръчка на
//                               редовете + посоката (rpc razliki_report_move)
//   line_delete           D22 — ✕ на ред от офиса (rpc razliki_line_delete)
//   report_delete         D24 — 🗑 цяла бланка, само admin; съобщенията от
//                               счетоводството → „Отворено“, редовете и
//                               бланката (rpc razliki_report_delete_admin)
// При триенето: размяна → 409; взето / приключено връщане → 409; чакащото
// връщане на реда се трие в същата транзакция (като D13). Файловете трие
// браузърът СЛЕД успеха — само адресите, които сървърът върне (не се ползват
// другаде). Р3б2 (18.12.2026, находка Троян e78b28fd…): триенето на ред (D22 и
// D23 — line_delete_own вече през rpc razliki_line_delete_own) затваря бланката,
// ако останалите редове са всички 'received' (report_closed в отговора).
// Р4 (сесия razliki-r4, 18.12.2026) — размените между обекти (D25–D29):
//   swap_link             D25 — „🔗 Свържи“: размяната + swap_id на липсата в ЕДНА
//                               транзакция (rpc razliki_swap_link); повторният опит
//                               (двойката е записана, липсата не е маркирана) — само swap_id
//   swap_unlink           D26 — „✖ Развържи“ (rpc razliki_swap_unlink), само складът на размяната
//   swap_sent             D27 — „📄 Пуснато в SAP“ / „🚚 Изпратено“ (обектът-изпращач)
//   swap_receive          D28 — „📄 Прието в SAP“ / „📬 Прието“ (обектът-получател)
//   swap_close            D29 — „🏁 Приключи“: размяната, двата реда и бланките в
//                               ЕДНА транзакция (rpc razliki_swap_close, бланките —
//                               razliki_report_close_if_done), само складът на размяната
// Съдбата на реда при приключване се смята от прочетените наново редове и размени
// (досега — „gone“ за незареден ред в браузъра: received без проверка на остатъка).
// Известията — от браузъра след успеха (fire-and-forget, както досега).
// audit_log: diff_swap_link / diff_swap_unlink / diff_swap_sent / diff_swap_received / diff_swap_close.
// Правата на
// anon върху трите таблици НЕ се отнемат тук (3д — след Р4). Четенето остава с публичния ключ (решение 2).
// Самите файлове в bucket bulletin-files — с публичния ключ (решение 9,
// отделна точка); тук се пише само JSON-ът на колоната.
//
// Ред на всяка заявка: пропуск (verifySession) → потребителят от users по uid
// (роля, обект, обхват — в момента, не от 12-часовия пропуск) → право →
// бял списък на полетата → запис. Кой / кога — от сървъра.
// Правилата са в ./rules.js — копие 1:1 на браузърните (решение 7), синхрон в
// tests/razliki-rules-sync.test.js.
// audit_log (решение 6): смяна на статус (line_save, D6–D8) — diff_line_status;
// отговор на обекта / склада, „към ЦО“ (D4, D5, D9–D11) — diff_line_response;
// триене — diff_line_delete (D23), diff_report_delete (D24). МО1а: отговорът на
// изпращача — diff_line_response (field sender_response); „Прието“ / „Изписано“
// и „Приключи“ — diff_line_status (to 'received').
import { verifySession } from "../_shared/session.ts";
import {
  rzCanMarkTaken, rzCanSentBack, rzCanStoreDeleteLine, rzCanStoreResponse, rzCanToCO, rzConfirmAs, rzConfirmPatch,
  rzLateReceiveAllowed, rzLateReceivePatch, rzReportFileUrls, rzSentBackPatch, rzStockFixedAllowed, rzStockFixedPatch,
  rzStoreDeleteLineOwner, rzStoreReportOwner, rzStoreResponsePatch, rzToCOPatch, rzWhResponsePatch, rzWhResponseValues,
  RZ_BS, RZ_BS_KEY, RZ_BS_SENDER_VALUES, RZ_BS_CONFIRM_VALUES, rzBsSubmitCheck, rzBsLineCheck, rzBsTransferCheck,
  rzBsChainNext, RZ_BS_CHAIN_MISSING,
  rzBsIsSender, rzBsIsReceiver, rzBsStoreLocked, RZ_BS_LOCKED_MSG, rzBsSenderValues, rzBsSenderPatch, rzBsConfirmValues, rzBsConfirmPatch, rzBsIsCloser, rzBsClosePatch,
  RZ_WH_VALUES, rzCanEditSD, rzIsInterstoreStoreSide, rzIsMyWarehouse,
  rzCanCloseInterstore, rzRouteClosePatch, rzCanResolve, rzResolveTypes, rzResolvePatch, rzReturnRow, rzCanAddReturn,
  rzCanCreditNote, rzCanSendDiffEmail, rzCanSkipDiffEmail, rzCanMarkDiffEmail, RZ_RETURN_DONE_MSG,
  RZ_MOVE_TYPED_MSG, RZ_MOVE_RETURN_MSG, RZ_MOVE_ORDER_MSG, rzMoveTarget, rzCanMoveReport, rzMoveCatOk, rzOrderNumValid,
  rzCanDeleteReport,
  RZ_SWAP_KINDS, rzSwapLinkCheck, rzSwapLinkState, rzSwapLinkPair, rzSwapLinkRow, rzSwapsForLine, rzIsSwapStoreSide, rzIsSwapWarehouse,
  rzSwapSentPatch, rzSwapReceivePatch, rzCloseSwapLineFate, rzCloseSwapLinePatch,
  rzActor, rzAssigned, rzCanAttachDiffReport, rzCanAttachSDLine, rzCanReviewDiff, rzIsStoreViewer,
  rzLineCorrect, rzLineSave, rzReportFileRequired, rzReportRows, rzStoreReportDeletable, rzSubmitCheck,
} from "./rules.js";

// ── Типове ────────────────────────────────────────────────────────────────
export type User = {
  id: string; email: string; display_name: string | null; role: string; store_name: string | null;
  assigned_stores: string[] | string | null; active: boolean | null;
  is_regional?: boolean | null; notify_groups?: string[] | string | null;   // МО1а — bs_close
};
export type Row = Record<string, unknown>;
export type AuditEntry = { event: string; user_email: string; user_role: string; store_name: string | null; details: Record<string, unknown> };
export type WriteFail = "conflict" | "fk" | "check";
export interface Repo {
  getUser(id: string): Promise<User | null>;
  // display_name / email на потребителите на обекта (вкл. неактивните) — sdLoadStoreSubmitters.
  storeUsers(store: string): Promise<Row[]>;
  getReport(id: string): Promise<Row | null>;
  getLine(id: string): Promise<Row | null>;
  linesOfReport(reportId: string): Promise<Row[]>;
  swapsForLines(ids: string[]): Promise<Row[]>;
  notesForReport(reportId: string): Promise<Row[]>;
  // Има ли ред в „За връщане“ с diff_line_id = lineId.
  returnLinked(lineId: string): Promise<boolean>;
  // rpc razliki_report_submit — бланка + редове в една транзакция.
  submitReport(report: Row, lines: Row[]): Promise<{ report: Row; lines: number } | WriteFail>;
  insertLine(row: Row): Promise<Row | WriteFail>;
  // Обновеният ред; null = няма такъв id.
  updateLine(id: string, patch: Row): Promise<Row | null | WriteFail>;
  updateReport(id: string, patch: Row): Promise<Row | null | WriteFail>;
  audit(e: AuditEntry): Promise<void>;
  // ── Р2 ──
  // rpc razliki_line_receive — ред 'received' + бланката, ако е последният (една
  // транзакция). null = редът вече е 'received' или го няма.
  receiveLine(id: string, patch: Row): Promise<{ line: Row; report: Row | null } | null | WriteFail>;
  // rpc razliki_line_delete_own (Р3б2) — редът + затварянето на бланката, ако
  // останалите редове са всички 'received' (една транзакция); null = няма ред.
  deleteLineOwn(id: string): Promise<{ line: Row; report: Row | null } | null | WriteFail>;
  // rpc razliki_report_delete — редовете + бланката в една транзакция; null = няма бланка.
  deleteReport(id: string): Promise<{ report: Row; lines: Row[] } | null | WriteFail>;
  // ── МО1а ──
  // app_settings[key].value (null = няма ключ).
  setting(key: string): Promise<string | null>;
  // Имената от stores.
  storeNameList(): Promise<string[]>;
  getCargo(id: string): Promise<Row | null>;      // transfer_cargo (вкл. prev_cargo_id — МО1в)
  getTransfer(id: string): Promise<Row | null>;   // transfers
  // update … where id = $1 and <всяка от cols> is null; null = нищо не е обновено.
  updateLineIfNull(id: string, patch: Row, cols: string[]): Promise<Row | null | WriteFail>;
  // rpc razliki_bs_line_close — ред 'received' + бланката (reviewed), една
  // транзакция; null = редът вече е 'received', го няма или не е between_stores.
  closeBsLine(id: string, patch: Row): Promise<{ line: Row; report: Row | null } | null | WriteFail>;
  // ── Р3а ──
  // rpc razliki_line_route_close — ред 'received' + бланката, ако е последният;
  // null = редът вече е 'received' или го няма.
  routeCloseLine(id: string, patch: Row): Promise<{ line: Row; report: Row | null } | null | WriteFail>;
  // rpc razliki_line_resolve — ред + „За връщане“ + бланката (всичко или нищо);
  // null = няма ред; "blocked" = смяна от „Връщане“ при изпълнено връщане.
  resolveLine(id: string, patch: Row, ret: Row | null): Promise<{ line: Row; report: Row | null; returnCreated: boolean; returnsDropped: number } | null | "blocked" | WriteFail>;
  // insert в stock_returns.
  insertReturn(row: Row): Promise<Row | WriteFail>;
  // update на бланката where id = $1 and <всяко от eq>; null = нищо не е обновено.
  updateReportIf(id: string, patch: Row, eq: Row): Promise<Row | null | WriteFail>;
  // ── Р3б ── (null = няма бланка / ред; {blocked} = отказ без запис)
  // rpc razliki_report_move — категориите + № поръчка + посоката (всичко или нищо).
  moveReport(id: string, from: string, to: string, picks: Record<string, string>, order: string):
    Promise<{ report: Row; lines: Row[]; before: Row } | { blocked: string } | null | WriteFail>;
  // rpc razliki_line_delete — редът (+ чакащото му връщане); files = адресите, които не се ползват другаде.
  // report — бланката, ако с триенето е затворена (Р3б2), иначе null.
  deleteLineOffice(id: string): Promise<{ line: Row; report: Row | null; returnsDropped: number; files: string[] } | { blocked: string } | null | WriteFail>;
  // rpc razliki_report_delete_admin — съобщенията → 'open', връщанията, редовете, бланката.
  deleteReportAdmin(id: string): Promise<{ report: Row; lines: Row[]; returnsDropped: number; notesReopened: number; files: string[] } | { blocked: string } | null | WriteFail>;
  // ── Р4 ── (null = няма размяна / ред; {blocked} = отказ без запис)
  getSwap(id: string): Promise<Row | null>;
  // update на размяната where id = $1 and <всяко от eq>; null = нищо не е обновено.
  updateSwapIf(id: string, patch: Row, eq: Row): Promise<Row | null | WriteFail>;
  // rpc razliki_swap_link — размяната + swap_id на липсата (retry_id → само swap_id).
  linkSwap(row: Row, expect: Row): Promise<{ swap: Row; line: Row; retry: boolean } | { blocked: string } | null | WriteFail>;
  // rpc razliki_swap_unlink — swap_id = null и DELETE на размяната.
  unlinkSwap(id: string, warehouse: string): Promise<{ swap: Row; unmarked: number } | { blocked: string } | null | WriteFail>;
  // rpc razliki_swap_close — размяната, редовете по плана, бланките (razliki_report_close_if_done).
  closeSwap(id: string, warehouse: string, plan: Row): Promise<{ swap: Row; lines: Row[]; reports: Row[] } | { blocked: string } | null | WriteFail>;
}

export class HttpError extends Error {
  constructor(public status: number, public reason: string, message: string) { super(message); }
}

// ── Константи ─────────────────────────────────────────────────────────────
export const ACTIONS = ["report_submit", "line_save", "line_correct", "line_attachments_set", "report_photos_set",
  "line_store_response", "line_sent_back", "line_late_receive", "line_confirm", "line_mark_taken", "line_wh_response",
  "line_stock_fixed", "line_to_co", "line_delete_own", "report_delete_own",
  "bs_sender_respond", "bs_receiver_confirm", "bs_close",
  "route_close", "line_resolve", "line_return_add", "line_credit_note", "report_email_skip", "report_email_mark",
  "report_move", "line_delete", "report_delete",
  "swap_link", "swap_unlink", "swap_sent", "swap_receive", "swap_close"];
export const BODY_KEYS: Record<string, string[]> = {
  report_submit: ["report", "lines"],
  line_save: ["id", "fields"],
  line_correct: ["id", "fields"],
  line_attachments_set: ["id", "op", "file", "url"],
  report_photos_set: ["id", "op", "file", "url"],
  line_store_response: ["id", "value", "comment", "zstr"],
  line_sent_back: ["id", "number", "comment"],
  line_late_receive: ["id", "date", "doc", "note"],
  line_confirm: ["id", "as"],
  line_mark_taken: ["id"],
  line_wh_response: ["id", "value", "comment"],
  line_stock_fixed: ["id", "comment"],
  line_to_co: ["id", "comment"],
  line_delete_own: ["id"],
  report_delete_own: ["id"],
  bs_sender_respond: ["id", "value", "comment"],
  bs_receiver_confirm: ["id", "value"],
  bs_close: ["id", "comment"],
  route_close: ["id", "comment"],
  line_resolve: ["id", "type"],
  line_return_add: ["id"],
  line_credit_note: ["id", "value"],
  report_email_skip: ["id"],
  report_email_mark: ["id"],
  report_move: ["id", "picks", "order"],
  line_delete: ["id"],
  report_delete: ["id"],
  swap_link: ["id", "from", "qty", "kind", "note"],   // id = редът с липсата, from = редът с излишъка
  swap_unlink: ["id"],
  swap_sent: ["id", "sap", "mode", "date", "note"],
  swap_receive: ["id"],
  swap_close: ["id"],
};
export const REPORT_FIELDS = ["direction", "store_name", "counterpart", "document_number", "outbound_doc", "doc_date",
  "general_comment", "photos", "no_document", "no_inbound", "transfer_id", "transfer_cargo_id"];
export const LINE_ITEM_FIELDS = ["material_code", "material_name", "quantity", "quantity_supplier_doc", "quantity_received",
  "difference_category", "reads_as_code", "unit", "comment", "order_number"];
export const LINE_SAVE_FIELDS = ["store_name", "supplier", "material_code", "material_name", "quantity", "order_number",
  "confirmed_date", "type", "status", "comment", "resolution_comment", "quantity_received", "quantity_supplier_doc",
  "return_order_number"];
export const LINE_CORRECT_FIELDS = ["material_code", "material_name", "quantity", "quantity_received", "comment", "quantity_supplier_doc"];
export const PHOTO_KEYS = ["url", "name", "kind"];
export const ATT_KEYS = ["type", "url", "filename"];
// Публичен адрес в нашия bucket — нищо друго не влиза в photos / attachments.
export const FILE_URL_RE = /^https:\/\/xiwkdiqqplgdcrkewgtv\.supabase\.co\/storage\/v1\/object\/public\/bulletin-files\/[A-Za-z0-9._%\-]+(\/[A-Za-z0-9._%\-]+)*$/;
export const MAX_LINES = 500;
export const MAX_FILES = 60;
export const MAX_TEXT = 20000;
export const SESSION_MSG = "Сесията е изтекла — влез отново.";
export const FILE_KEEP_MSG = "Първо качете верния файл, после махнете грешния";   // = SD_FILE_KEEP_MSG
export const ACTED_MSG = "Някой вече е действал по бланката — файлът не може да се махне";
export const NO_RIGHTS = "Нямаш права за това действие";
export const LINE_STATE_MSG = "Редът вече е променен — списъкът е опреснен";
export const LAST_LINE_MSG = "Това е последният ред на бланката — за да махнете бланката, обадете се на офиса";
export const LINE_DEL_MSG = "Този ред вече не може да се изтрие — списъкът е опреснен";
export const REPORT_DEL_MSG = "Някой вече е действал по бланката — не може да се изтрие";
export const BS_STATE_MSG = "Някой вече е отговорил по реда — списъкът е опреснен";
export const EMAIL_STATE_MSG = "Бланката вече не чака имейл — списъкът е опреснен";
// Р3б
export const MOVE_RIGHTS_MSG = "Посоката на бланка се сменя само от Контролинга/admin";   // = openSDMoveModal
export const MOVE_DIR_MSG = "Посоката на тази бланка не се сменя";
export const MOVE_STATE_MSG = "Посоката или редовете на бланката вече са сменени — списъкът е опреснен";
export const DELETE_REPORT_RIGHTS_MSG = "⛔ Само администратор може да трие цяла бланка";   // = sdDeleteReport
export const LINE_SWAP_MSG = "Редът участва в размяна — първо махни размяната";
export const REPORT_SWAP_MSG = "Бланката има ред в размяна — първо махни размяната";
export const LINE_RETURN_MSG = "Връщането по реда вече е взето — редът не може да се изтрие";
export const REPORT_RETURN_MSG = "Бланката има взето връщане — не може да се изтрие";
// Р4
export const SWAP_STATE_MSG = "Размяната вече е променена — списъкът е опреснен";
export const SWAP_GONE_MSG = "Размяната вече я няма — списъкът е опреснен";
// Полетата на реда, по които се смята съдбата при „🏁 Приключи“ — сверяват се в rpc-то.
export const SWAP_CLOSE_EXPECT = ["status", "quantity", "quantity_received", "difference_category", "warehouse_response",
  "warehouse_comment", "store_response", "return_order_number"];

// ── Часът на обекта (Europe/Sofia): днешната дата, обядът на ден, дд.мм ──
const SOFIA = "Europe/Sofia";
function sofiaParts(ms: number): Record<string, string> {
  const o: Record<string, string> = {};
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: SOFIA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return o;
}
export function sofiaToday(nowMs: number): string {
  const p = sofiaParts(nowMs);
  return p.year + "-" + p.month + "-" + p.day;
}
// Обяд по София на деня d — като new Date(d+'T12:00:00') в браузъра на обекта.
// "" — невалиден ден (напр. 2026-02-31).
export function sofiaNoonIso(d: string): string {
  const base = Date.parse(d + "T00:00:00Z");
  if (isNaN(base) || new Date(base).toISOString().slice(0, 10) !== d) return "";
  for (const h of [10, 9]) {
    const t = base + h * 3600e3;
    const p = sofiaParts(t);
    if (p.hour === "12" && p.year + "-" + p.month + "-" + p.day === d) return new Date(t).toISOString();
  }
  return "";
}
// sdFmtDayMonth по София.
export function sofiaDayMonth(v: unknown): string {
  const ms = v ? Date.parse(String(v)) : NaN;
  if (isNaN(ms)) return "";
  const p = sofiaParts(ms);
  return p.day + "." + p.month;
}

// ── Проверки на входа ─────────────────────────────────────────────────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const bad = (m: string) => new HttpError(400, "bad_request", m);
const forbidden = (m: string) => new HttpError(403, "forbidden", m);
function isObj(v: unknown): v is Row { return !!v && typeof v === "object" && !Array.isArray(v); }
export function needUuid(v: unknown): string {
  if (typeof v !== "string" || !UUID.test(v)) throw bad("Невалиден идентификатор (id).");
  return v;
}
export function pick(v: unknown, allowed: string[]): Row {
  if (!isObj(v)) throw bad("Невалидни полета.");
  const extra = Object.keys(v).filter((k) => allowed.indexOf(k) < 0);
  if (extra.length) throw bad("Непозволено поле: " + extra.join(", ") + ".");
  return v;
}
function checkBodyKeys(action: string, b: Row) {
  const allowed = ["action", "session"].concat(BODY_KEYS[action] || []);
  const extra = Object.keys(b).filter((k) => allowed.indexOf(k) < 0);
  if (extra.length) throw bad("Непозволено поле: " + extra.join(", ") + ".");
}
// Текст или null; число → низ (SAP кодът идва и като число).
function text(v: unknown, name: string): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" && isFinite(v)) return String(v);
  if (typeof v !== "string") throw bad("Невалидно поле: " + name + ".");
  if (v.length > MAX_TEXT) throw bad("Твърде дълго поле: " + name + ".");
  return v;
}
// Количество: null, крайно число или низ (празен / „—“ / число) — rzClean го нормализира.
function qty(v: unknown, name: string): unknown {
  if (v === null || v === undefined || v === "") return v === undefined ? undefined : v;
  if (typeof v === "number") { if (!isFinite(v)) throw bad("Невалидно количество: " + name + "."); return v; }
  if (typeof v === "string" && v.length <= 64) return v;
  throw bad("Невалидно количество: " + name + ".");
}
function dateOrNull(v: unknown, name: string): string | null {
  if (v === null || v === undefined || v === "" || v === "—") return null;
  if (typeof v !== "string" || !ISO.test(v) || isNaN(Date.parse(v + "T00:00:00Z"))) throw bad("Невалидна дата: " + name + ".");
  return v;
}
function bool(v: unknown, name: string): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v !== "boolean") throw bad("Невалидно поле: " + name + ".");
  return v;
}
export function needFileUrl(v: unknown): string {
  if (typeof v !== "string" || v.length > 2000 || !FILE_URL_RE.test(v) || v.indexOf("..") >= 0) throw bad("Невалиден адрес на файла.");
  return v;
}
export function photoItem(v: unknown): Row {
  const p = pick(v, PHOTO_KEYS);
  const out: Row = { url: needFileUrl(p.url), name: text(p.name, "name") || "" };
  if (p.kind !== undefined && p.kind !== null) {
    if (p.kind !== "stokova") throw bad("Невалиден вид файл.");
    out.kind = "stokova";
  }
  return out;
}
export function attItem(v: unknown): Row {
  const a = pick(v, ATT_KEYS);
  if (a.type !== "image" && a.type !== "file") throw bad("Невалиден вид файл.");
  return { type: a.type, url: needFileUrl(a.url), filename: text(a.filename, "filename") || "" };
}
function arr(v: unknown): Row[] {
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { v = []; } }
  return Array.isArray(v) ? (v as Row[]) : [];
}
function failOf(r: WriteFail): never {
  if (r === "conflict") throw new HttpError(409, "conflict", "Записът вече съществува.");
  if (r === "fk") throw new HttpError(409, "in_use", "Записът е свързан с други данни.");
  throw new HttpError(400, "check", "Базата отказа стойностите — провери ги.");
}
function isFail(r: unknown): r is WriteFail { return r === "conflict" || r === "fk" || r === "check"; }
function blockedOf(r: unknown): string | null {
  return r && typeof r === "object" && typeof (r as Row).blocked === "string" ? String((r as Row).blocked) : null;
}
function notFound(m = "Записът вече го няма — списъкът е опреснен"): never { throw new HttpError(404, "not_found", m); }
function ruleErr(e: { status: number; msg: string }): never {
  throw new HttpError(e.status, e.status === 403 ? "forbidden" : e.status === 409 ? "conflict" : "bad_request", e.msg);
}

// Подателите от обекта на u (sdStoreSubmitters.names) — само за потребител на обект.
async function storeNames(repo: Repo, u: User): Promise<Record<string, number> | null> {
  if (!rzIsStoreViewer(u) || !u.store_name) return null;
  const rows = await repo.storeUsers(u.store_name);
  const names: Record<string, number> = {};
  for (const r of rows) {
    if (!r || r.store_name !== u.store_name) continue;
    if (r.display_name) names[String(r.display_name)] = 1;
    if (r.email) names[String(r.email)] = 1;
  }
  return names;
}
// Свежото състояние на бланката за правилото „никой не е действал“ (D21).
async function freshReport(repo: Repo, reportId: string) {
  const rep = await repo.getReport(reportId);
  if (!rep) notFound("Бланката вече я няма — списъкът е опреснен");
  const lines = await repo.linesOfReport(reportId);
  const ids = lines.map((l) => String(l.id));
  const swaps = ids.length ? await repo.swapsForLines(ids) : [];
  const notes = await repo.notesForReport(reportId);
  return { rep, lines, swaps, notes };
}

// ── Р2: общи стъпки ────────────────────────────────────────────────────────
// Редът, бланката му и размените по него — винаги прочетени наново от базата.
async function lineCtx(repo: Repo, id: string): Promise<{ line: Row; rep: Row | null; swaps: Row[] }> {
  const line = await repo.getLine(id);
  if (!line) notFound("Редът не е намерен — списъкът е опреснен");
  const rep = line.report_id ? await repo.getReport(String(line.report_id)) : null;
  const swaps = await repo.swapsForLines([id]);
  return { line, rep, swaps };
}
// Отказ: owner = потребителят изобщо е страната по реда → 409 (състоянието се
// е сменило, бутонът вече го няма); иначе 403 (никога не е бил негов).
function refuse(owner: boolean, stateMsg = LINE_STATE_MSG): never {
  if (owner) throw new HttpError(409, "conflict", stateMsg);
  throw forbidden(NO_RIGHTS);
}
async function patchLine(repo: Repo, id: string, patch: Row): Promise<Row> {
  const row = await repo.updateLine(id, patch);
  if (isFail(row)) failOf(row);
  if (!row) notFound();
  return row;
}
function lineDetails(line: Row, via: string): Row {
  return { line_id: line.id, report_id: line.report_id || null, material_code: line.material_code ?? null, via };
}
async function auditResponse(repo: Repo, u: User, line: Row, via: string, field: string, to: unknown) {
  await auditSafe(repo, { event: "diff_line_response", user_email: u.email, user_role: u.role, store_name: String(line.store_name || "") || null,
    details: { ...lineDetails(line, via), field, from: line[field] ?? null, to: to ?? null } });
}
async function auditStatus(repo: Repo, u: User, line: Row, via: string, to: string, extra: Row = {}) {
  await auditSafe(repo, { event: "diff_line_status", user_email: u.email, user_role: u.role, store_name: String(line.store_name || "") || null,
    details: { ...lineDetails(line, via), from: line.status || null, to, type: line.type ?? null, ...extra } });
}
// D6 / D7 — ред 'received' + бланката в една транзакция (rpc).
async function receive(repo: Repo, u: User, line: Row, patch: Row, via: string): Promise<Row> {
  const res = await repo.receiveLine(String(line.id), patch);
  if (isFail(res)) failOf(res);
  if (!res) throw new HttpError(409, "conflict", LINE_STATE_MSG);
  await auditStatus(repo, u, line, via, "received", { report_closed: !!res.report });
  return { row: res.line, report_closed: !!res.report };
}

// МО1а — ред 'received' + бланката (reviewed) в една транзакция (rpc razliki_bs_line_close).
async function bsClose(repo: Repo, u: User, line: Row, patch: Row, via: string, extra: Row): Promise<Row> {
  const res = await repo.closeBsLine(String(line.id), patch);
  if (isFail(res)) failOf(res);
  if (!res) throw new HttpError(409, "conflict", LINE_STATE_MSG);
  await auditStatus(repo, u, line, via, "received", { ...extra, report_closed: !!res.report });
  return { row: res.line, report_closed: !!res.report };
}

// МО1в — първото звено на прехвърлен товар: {cargo, transfer} или {error}
// (кръг / твърде дълга / липсващо звено — 409). Не хвърля: редът на грешките
// остава този на rzBsTransferCheck (получателят се сверява първи).
async function bsCargoOrigin(repo: Repo, cargo: Row): Promise<Row> {
  const chain: Row[] = [cargo];
  for (;;) {
    const step = rzBsChainNext(chain) as Row & { next?: string; error?: unknown };
    if (step.error) return step;
    if (!step.next) break;
    const c = await repo.getCargo(step.next);
    if (!c) return { error: { status: 409, msg: RZ_BS_CHAIN_MISSING } };
    chain.push(c);
  }
  const first = chain[chain.length - 1];
  const t = first.transfer_id ? await repo.getTransfer(String(first.transfer_id)) : null;
  if (!t) return { error: { status: 409, msg: RZ_BS_CHAIN_MISSING } };
  return { cargo: first, transfer: t };
}

// ── Действия ──────────────────────────────────────────────────────────────
export async function dispatch(repo: Repo, u: User, b: Row, nowMs: number): Promise<Row> {
  const action = String(b.action || "");
  if (ACTIONS.indexOf(action) < 0) throw new HttpError(400, "bad_action", "Непознато действие.");
  checkBodyKeys(action, b);
  const nowIso = new Date(nowMs).toISOString();

  switch (action) {
    // ── D1 ──
    case "report_submit": {
      const r = pick(b.report, REPORT_FIELDS);
      const store = (text(r.store_name, "store_name") || "").trim();
      const direction = String(r.direction || "");
      const counterpart = (text(r.counterpart, "counterpart") || "").trim();
      const isBs = direction === RZ_BS;
      const transferIn = r.transfer_id === undefined || r.transfer_id === null || r.transfer_id === "" ? null : needUuid(r.transfer_id);
      const cargoIn = r.transfer_cargo_id === undefined || r.transfer_cargo_id === null || r.transfer_cargo_id === "" ? null : needUuid(r.transfer_cargo_id);
      let bsLink: Row | null = null;
      if (isBs) {
        const allStores = await repo.storeNameList();
        const deny = rzBsSubmitCheck(u, store, counterpart, await repo.setting(RZ_BS_KEY), allStores);
        if (deny) ruleErr(deny);
        const cargo = cargoIn ? await repo.getCargo(cargoIn) : null;
        const tid = cargo ? String(cargo.transfer_id || "") : transferIn;
        const transfer = tid ? await repo.getTransfer(tid) : null;
        const origin = cargo && cargo.prev_cargo_id ? await bsCargoOrigin(repo, cargo) : null;
        const link = rzBsTransferCheck(store, counterpart, transferIn, cargoIn, cargo, transfer, origin, allStores) as Row & { error?: { status: number; msg: string } };
        if (link.error) ruleErr(link.error);
        bsLink = link;
      } else {
        const deny = rzSubmitCheck(u, store, direction);
        if (deny) ruleErr(deny);
        if (transferIn || cargoIn) throw bad("Превоз / товар се посочва само при „Между обекти“.");
      }
      if (!counterpart) throw bad(direction === "interstore" ? "Избери склад изпращач" : "Избери доставчик");
      const outbound = text(r.outbound_doc, "outbound_doc");
      if (direction === "interstore" && !/^\d+$/.test(String(outbound || ""))) throw bad("ИД №: само цифри (изходящата доставка на склада, 80…)");
      if (!Array.isArray(b.lines) || !b.lines.length) throw bad("Добави поне един артикул с наименование");
      if (b.lines.length > MAX_LINES) throw bad("Твърде много редове.");
      const photosIn = r.photos === undefined || r.photos === null ? [] : r.photos;
      if (!Array.isArray(photosIn) || photosIn.length > MAX_FILES) throw bad("Невалидни снимки.");
      const rep: Row = {
        direction, store_name: store, counterpart,
        document_number: (text(r.document_number, "document_number") || "").trim(),
        outbound_doc: outbound, doc_date: dateOrNull(r.doc_date, "doc_date"),
        general_comment: (text(r.general_comment, "general_comment") || "").trim(),
        photos: photosIn.map(photoItem),
        no_document: direction === "supplier" && bool(r.no_document, "no_document"),
        no_inbound: direction === "supplier" && bool(r.no_inbound, "no_inbound"),
      };
      if (rep.no_document && rep.no_inbound) throw bad("„Без документ“ и „Няма входяща“ не вървят заедно.");
      const items = b.lines.map((x) => {
        const it = pick(x, LINE_ITEM_FIELDS);
        const name = (text(it.material_name, "material_name") || "").trim();
        if (!name) throw bad("Ред без наименование на артикула.");
        if (isBs) {
          const catDeny = rzBsLineCheck(it.difference_category);
          if (catDeny) ruleErr(catDeny);
        }
        return {
          material_code: text(it.material_code, "material_code"), material_name: name,
          quantity: qty(it.quantity, "quantity") ?? null, quantity_supplier_doc: qty(it.quantity_supplier_doc, "quantity_supplier_doc") ?? null,
          quantity_received: qty(it.quantity_received, "quantity_received") ?? null,
          difference_category: text(it.difference_category, "difference_category"),
          reads_as_code: text(it.reads_as_code, "reads_as_code"), unit: text(it.unit, "unit"),
          comment: text(it.comment, "comment"), order_number: text(it.order_number, "order_number"),
        };
      });
      const rows = rzReportRows(u, rep, items) as { report: Row; lines: Row[] };
      if (bsLink) { rows.report.transfer_id = bsLink.transfer_id; rows.report.transfer_cargo_id = bsLink.transfer_cargo_id; }
      const res = await repo.submitReport(rows.report, rows.lines);
      if (isFail(res)) failOf(res);
      return { report: res.report, lines: res.lines };
    }

    // ── D2 ──
    case "line_save": {
      const f = pick(b.fields, LINE_SAVE_FIELDS);
      for (const k of ["store_name", "supplier", "material_code", "material_name", "order_number", "type", "status", "comment", "resolution_comment", "return_order_number"]) {
        if (k in f) f[k] = text(f[k], k);
      }
      for (const k of ["quantity", "quantity_received", "quantity_supplier_doc"]) if (k in f) f[k] = qty(f[k], k);
      if ("confirmed_date" in f) f.confirmed_date = dateOrNull(f.confirmed_date, "confirmed_date");
      const hasId = b.id !== undefined && b.id !== null && b.id !== "";
      const id = hasId ? needUuid(b.id) : null;
      const orig = id ? await repo.getLine(id) : null;
      if (id && !orig) notFound();
      const origRep = orig && orig.report_id ? await repo.getReport(String(orig.report_id)) : null;
      const linked = orig && orig.type === "return" ? await repo.returnLinked(String(orig.id)) : false;
      const out = rzLineSave(u, orig, origRep, f, { nowIso, returnLinked: linked }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      const patch = out.patch as Row;
      if (!id) {
        const row = await repo.insertLine(patch);
        if (isFail(row)) failOf(row);
        return { row };
      }
      const row = await repo.updateLine(id, patch);
      if (isFail(row)) failOf(row);
      if (!row) notFound();
      if ("status" in patch && orig && patch.status !== orig.status) {
        await auditSafe(repo, { event: "diff_line_status", user_email: u.email, user_role: u.role, store_name: String(orig.store_name || "") || null,
          details: { line_id: id, report_id: orig.report_id || null, from: orig.status || null, to: patch.status, type: patch.type ?? orig.type ?? null, via: "line_save" } });
      }
      return { row };
    }

    // ── D3 ──
    case "line_correct": {
      const id = needUuid(b.id);
      const f = pick(b.fields, LINE_CORRECT_FIELDS);
      for (const k of ["material_code", "material_name", "comment"]) if (k in f) f[k] = text(f[k], k);
      for (const k of ["quantity", "quantity_received", "quantity_supplier_doc"]) if (k in f) f[k] = qty(f[k], k);
      const line = await repo.getLine(id);
      if (!line) notFound();
      const rep = line.report_id ? await repo.getReport(String(line.report_id)) : null;
      const names = await storeNames(repo, u);
      const out = rzLineCorrect(u, line, rep, names, f, { nowIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      const row = await repo.updateLine(id, out.patch as Row);
      if (isFail(row)) failOf(row);
      if (!row) notFound();
      return { row };
    }

    // ── D18, D20, D21 (ред) ──
    case "line_attachments_set": {
      const id = needUuid(b.id);
      const line = await repo.getLine(id);
      if (!line) notFound("Редът не е намерен");
      if (b.op === "add") {
        const file = attItem(b.file);
        // D18 — canAttachSDLine; D20 (модалът на Контролинга) — canReviewDiff.
        if (!rzCanAttachSDLine(u, line) && !rzCanReviewDiff(u)) throw forbidden("Нямаш права да прикачваш към този ред");
        const atts = arr(line.attachments).slice();
        if (atts.length >= MAX_FILES) throw bad("Твърде много файлове.");
        atts.push(file);
        const row = await repo.updateLine(id, { attachments: atts });
        if (isFail(row)) failOf(row);
        if (!row) notFound("Редът не е намерен");
        return { attachments: atts };
      }
      if (b.op === "remove") {
        const url = needFileUrl(b.url);
        let atts = arr(line.attachments);
        if (!rzCanReviewDiff(u)) {
          // D21 — обектът: свежа проверка „никой не е действал по бланката“.
          if (!line.report_id) throw forbidden(NO_RIGHTS);
          const fr = await freshReport(repo, String(line.report_id));
          if (!rzStoreReportDeletable(u, fr.rep, fr.lines, fr.swaps, fr.notes, true, nowMs, null)) throw new HttpError(409, "acted", ACTED_MSG);
          const fl = fr.lines.find((x) => String(x.id) === id);
          atts = fl ? arr(fl.attachments) : [];
        }
        const target = atts.find((x) => x && x.url === url);
        if (!target) notFound("Файлът вече го няма — списъкът е опреснен");
        const next = atts.filter((x) => x !== target);
        const row = await repo.updateLine(id, { attachments: next });
        if (isFail(row)) failOf(row);
        if (!row) notFound("Редът не е намерен");
        return { attachments: next };
      }
      throw bad("Невалидна операция (op: add | remove).");
    }

    // ── D19, D21 (бланка) ──
    case "report_photos_set": {
      const id = needUuid(b.id);
      if (b.op === "add") {
        const file = photoItem(b.file);
        const rep = await repo.getReport(id);
        if (!rep) notFound("Бланката не е намерена");
        if (!rzCanAttachDiffReport(u, rep)) throw forbidden("Нямаш права да прикачваш към тази бланка");
        const ph = arr(rep.photos).slice();
        if (ph.length >= MAX_FILES) throw bad("Твърде много файлове.");
        ph.push(file);
        const row = await repo.updateReport(id, { photos: ph });
        if (isFail(row)) failOf(row);
        if (!row) notFound("Бланката не е намерена");
        return { photos: ph };
      }
      if (b.op === "remove") {
        const url = needFileUrl(b.url);
        const fr = await freshReport(repo, id);
        if (!rzStoreReportDeletable(u, fr.rep, fr.lines, fr.swaps, fr.notes, true, nowMs, null)) throw new HttpError(409, "acted", ACTED_MSG);
        const ph = arr(fr.rep.photos);
        const target = ph.find((x) => x && x.url === url);
        if (!target) notFound("Файлът вече го няма — списъкът е опреснен");
        if (rzReportFileRequired(fr.rep, fr.lines, target)) throw new HttpError(409, "file_required", FILE_KEEP_MSG);
        const next = ph.filter((x) => x !== target);
        const row = await repo.updateReport(id, { photos: next });
        if (isFail(row)) failOf(row);
        if (!row) notFound("Бланката не е намерена");
        return { photos: next };
      }
      throw bad("Невалидна операция (op: add | remove).");
    }

    // ── D4 ──
    case "line_store_response": {
      const id = needUuid(b.id);
      const val = String(b.value ?? "");
      if (val !== "sap_done" && val !== "no_stock") throw bad("Невалиден отговор.");
      const comment = text(b.comment, "comment"), zstr = text(b.zstr, "zstr");
      const { line, rep, swaps } = await lineCtx(repo, id);
      if (!rzCanStoreResponse(u, line, rep, swaps)) refuse(rzIsInterstoreStoreSide(u, line, rep));
      const out = rzStoreResponsePatch(u, line, rep, val, comment, zstr, { nowIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      const row = await patchLine(repo, id, out.patch as Row);
      await auditResponse(repo, u, line, action, "store_response", val);
      return { row };
    }

    // ── D5 ──
    case "line_sent_back": {
      const id = needUuid(b.id);
      const number = text(b.number, "number"), comment = text(b.comment, "comment");
      const { line, rep, swaps } = await lineCtx(repo, id);
      if (!rzCanSentBack(u, line, rep, swaps)) refuse(rzIsInterstoreStoreSide(u, line, rep));
      const out = rzSentBackPatch(u, number, comment, { nowIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      const row = await patchLine(repo, id, out.patch as Row);
      await auditResponse(repo, u, line, action, "store_response", "sent_back");
      return { row };
    }

    // ── D6 ──
    case "line_late_receive": {
      const id = needUuid(b.id);
      const f = { date: text(b.date, "date"), doc: text(b.doc, "doc"), note: text(b.note, "note") };
      const { line, rep, swaps } = await lineCtx(repo, id);
      if (!rzLateReceiveAllowed(u, line, rep, swaps)) refuse(rzIsInterstoreStoreSide(u, line, rep));
      const out = rzLateReceivePatch(u, rep, f, { nowIso, today: sofiaToday(nowMs), doneIso: sofiaNoonIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      return await receive(repo, u, line, out.patch as Row, action);
    }

    // ── D7 ──
    case "line_confirm": {
      const id = needUuid(b.id);
      const as = String(b.as ?? "");
      if (["store", "store_sap", "warehouse"].indexOf(as) < 0) throw bad("Невалидна страна (as).");
      const { line, rep, swaps } = await lineCtx(repo, id);
      if (rzConfirmAs(u, line, rep, swaps).indexOf(as) < 0) {
        refuse(as === "warehouse" ? rzIsMyWarehouse(u, rep) : rzIsInterstoreStoreSide(u, line, rep));
      }
      const out = rzConfirmPatch(u, as, { nowIso }) as { patch: Row };
      return await receive(repo, u, line, out.patch, action + ":" + as);
    }

    // ── D8 ──
    case "line_mark_taken": {
      const id = needUuid(b.id);
      const { line, rep } = await lineCtx(repo, id);
      const linked = line.type === "return" ? await repo.returnLinked(id) : false;
      if (!rzCanMarkTaken(u, line, rep, linked)) {
        const mine = rzAssigned(u);
        refuse(rzCanEditSD(u, line, rep) && (!mine || mine.indexOf(String(line.store_name)) >= 0));
      }
      const by = rzActor(u);
      const row = await patchLine(repo, id, { status: "taken", completed_by: by, completed_at: nowIso });
      await auditStatus(repo, u, line, action, "taken");
      return { row };
    }

    // ── D9 ──
    case "line_wh_response": {
      const id = needUuid(b.id);
      const val = String(b.value ?? "");
      if (RZ_WH_VALUES.indexOf(val) < 0) throw bad("Невалиден отговор.");
      const comment = text(b.comment, "comment");
      const { line, rep, swaps } = await lineCtx(repo, id);
      if (rzWhResponseValues(u, line, rep, swaps).indexOf(val) < 0) refuse(rzIsMyWarehouse(u, rep));
      const out = rzWhResponsePatch(u, line, rep, swaps, val, comment, { nowIso, fmtDM: sofiaDayMonth }) as { patch: Row };
      const row = await patchLine(repo, id, out.patch);
      await auditResponse(repo, u, line, action, "warehouse_response", val);
      return { row };
    }

    // ── D10 ──
    case "line_stock_fixed": {
      const id = needUuid(b.id);
      const comment = text(b.comment, "comment");
      const { line, rep, swaps } = await lineCtx(repo, id);
      if (!rzStockFixedAllowed(u, line, rep, swaps)) refuse(rzIsMyWarehouse(u, rep));
      const out = rzStockFixedPatch(u, line, comment, { nowIso, fmtDM: sofiaDayMonth }) as { patch: Row };
      const row = await patchLine(repo, id, out.patch);
      await auditResponse(repo, u, line, action, "store_response", null);
      return { row };
    }

    // ── D11 ──
    case "line_to_co": {
      const id = needUuid(b.id);
      const comment = text(b.comment, "comment");
      const { line, rep, swaps } = await lineCtx(repo, id);
      if (!rzCanToCO(u, line, rep, swaps)) refuse(rzIsMyWarehouse(u, rep));
      const out = rzToCOPatch(u, comment, { nowIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      const row = await patchLine(repo, id, out.patch as Row);
      await auditResponse(repo, u, line, action, "to_co_at", nowIso);
      return { row };
    }

    // ── D23 ──
    case "line_delete_own": {
      const id = needUuid(b.id);
      const { line, rep, swaps } = await lineCtx(repo, id);
      const names = await storeNames(repo, u);
      if (!rzStoreDeleteLineOwner(u, line, rep, names)) throw forbidden(NO_RIGHTS);
      // МО1б: изпращачът вече е отговорил → обектът-получател не трие (403).
      if (rzBsStoreLocked(line, rep)) throw forbidden(RZ_BS_LOCKED_MSG);
      const siblings = (await repo.linesOfReport(String(line.report_id))).length;
      if (siblings <= 1) throw new HttpError(409, "last_line", LAST_LINE_MSG);
      if (!rzCanStoreDeleteLine(u, line, rep, names, swaps, siblings)) throw new HttpError(409, "conflict", LINE_DEL_MSG);
      // Р3б2: редът и затварянето на бланката (останалите — всички 'received') — една транзакция.
      const del = await repo.deleteLineOwn(id);
      if (isFail(del)) failOf(del);
      if (!del) notFound("Нямаше какво да се изтрие — списъкът е опреснен");
      await auditSafe(repo, { event: "diff_line_delete", user_email: u.email, user_role: u.role, store_name: String(line.store_name || "") || null,
        details: { ...lineDetails(line, action), material_name: line.material_name ?? null, quantity: line.quantity ?? null, report_closed: !!del.report } });
      return { deleted: 1, report_closed: !!del.report };
    }

    // ── D24 (обектът) ──
    case "report_delete_own": {
      const id = needUuid(b.id);
      const fr = await freshReport(repo, id);
      const names = await storeNames(repo, u);
      if (!rzStoreReportOwner(u, fr.rep, names)) throw forbidden(NO_RIGHTS);
      if (fr.lines.some((l: Row) => rzBsStoreLocked(l, fr.rep))) throw forbidden(RZ_BS_LOCKED_MSG);
      if (!rzStoreReportDeletable(u, fr.rep, fr.lines, fr.swaps, fr.notes, false, nowMs, names)) throw new HttpError(409, "acted", REPORT_DEL_MSG);
      const res = await repo.deleteReport(id);
      if (isFail(res)) failOf(res);
      if (!res) notFound("Бланката вече я няма — списъкът е опреснен");
      const files = rzReportFileUrls(res.report, res.lines) as string[];
      await auditSafe(repo, { event: "diff_report_delete", user_email: u.email, user_role: u.role, store_name: String(res.report.store_name || "") || null,
        details: { report_id: id, direction: res.report.direction ?? null, counterpart: res.report.counterpart ?? null,
          document_number: res.report.document_number ?? null, submitted_by: res.report.submitted_by ?? null,
          created_at: res.report.created_at ?? null, lines: res.lines.length, files: files.length, via: action } });
      return { lines: res.lines.length, files };
    }

    // ── МО1а: отговорът на изпращача ──
    case "bs_sender_respond": {
      const id = needUuid(b.id);
      const val = String(b.value ?? "");
      if (RZ_BS_SENDER_VALUES.indexOf(val) < 0) throw bad("Невалиден отговор.");
      const comment = text(b.comment, "comment");
      const { line, rep } = await lineCtx(repo, id);
      const allowed = rzBsSenderValues(u, line, rep) as string[];
      if (!allowed.length) refuse(rzBsIsSender(u, rep), BS_STATE_MSG);
      if (allowed.indexOf(val) < 0) throw bad("Този отговор не е за този вид разлика.");
      const out = rzBsSenderPatch(u, val, comment, { nowIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      // Условен запис: двама от обекта едновременно — вторият получава 409.
      const row = await repo.updateLineIfNull(id, out.patch as Row, ["sender_response", "escalated_at", "receiver_confirm"]);
      if (isFail(row)) failOf(row);
      if (!row) throw new HttpError(409, "conflict", BS_STATE_MSG);
      await auditResponse(repo, u, line, action, "sender_response", val);
      return { row };
    }

    // ── МО1а: „Прието“ / „Изписано“ на получателя ──
    case "bs_receiver_confirm": {
      const id = needUuid(b.id);
      const val = String(b.value ?? "");
      if (RZ_BS_CONFIRM_VALUES.indexOf(val) < 0) throw bad("Невалидно потвърждение.");
      const { line, rep } = await lineCtx(repo, id);
      const allowed = rzBsConfirmValues(u, line, rep) as string[];
      if (allowed.indexOf(val) < 0) {
        if (allowed.length) throw bad("Потвърждението не отговаря на отговора на изпращача.");
        refuse(rzBsIsReceiver(u, rep), BS_STATE_MSG);
      }
      const out = rzBsConfirmPatch(u, val, { nowIso }) as { patch: Row };
      return await bsClose(repo, u, line, out.patch, action + ":" + val, { receiver_confirm: val });
    }

    // ── МО1а: „Приключи“ на ескалиран ред ──
    case "bs_close": {
      const id = needUuid(b.id);
      const comment = text(b.comment, "comment");
      const { line, rep } = await lineCtx(repo, id);
      // Само ескалиран ред и само регионален / Контролинг — иначе 403 (няма бутон).
      if (!rzBsIsCloser(u, rep) || !line.escalated_at) throw forbidden(NO_RIGHTS);
      if (line.status === "received") throw new HttpError(409, "conflict", LINE_STATE_MSG);
      const out = rzBsClosePatch(u, comment, { nowIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      return await bsClose(repo, u, line, out.patch as Row, action, { escalation_reason: line.escalation_reason ?? null });
    }

    // ── Р3а: D12 „✅ Приключи (от свое име)“ ──
    case "route_close": {
      const id = needUuid(b.id);
      const comment = text(b.comment, "comment");
      const { line, rep, swaps } = await lineCtx(repo, id);
      if (!rzCanCloseInterstore(u, line, rep, swaps)) {
        // Вече приключен междускладов ред — 409 (списъкът е стар); иначе 403.
        if (line.status === "received" && rep && rep.direction === "interstore") throw new HttpError(409, "conflict", LINE_STATE_MSG);
        throw forbidden(NO_RIGHTS);
      }
      const out = rzRouteClosePatch(u, comment, { nowIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      const res = await repo.routeCloseLine(id, out.patch as Row);
      if (isFail(res)) failOf(res);
      if (!res) throw new HttpError(409, "conflict", LINE_STATE_MSG);
      await auditStatus(repo, u, line, action, "received", { report_closed: !!res.report });
      return { row: res.line, report_closed: !!res.report };
    }

    // ── Р3а: D13 решение по ред ──
    case "line_resolve": {
      const id = needUuid(b.id);
      const type = String(b.type ?? "");
      const { line, rep } = await lineCtx(repo, id);
      if (!rzCanResolve(u, line, rep)) throw forbidden(NO_RIGHTS);
      if ((rzResolveTypes(rep) as string[]).indexOf(type) < 0) throw forbidden("Това решение не е за тази посока.");
      const out = rzResolvePatch(u, line, type, { nowIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      const patch = out.patch as Row;
      // „За връщане“ — от реда СЛЕД решението (количеството е реалната разлика).
      const ret = type === "return" ? rzReturnRow(u, { ...line, ...patch }, rep, { nowIso, today: sofiaToday(nowMs) }) as Row : null;
      const res = await repo.resolveLine(id, patch, ret);
      if (res === "blocked") throw new HttpError(409, "return_done", RZ_RETURN_DONE_MSG);
      if (isFail(res)) failOf(res);
      if (!res) notFound("Редът не е намерен — списъкът е опреснен");
      await auditStatus(repo, u, line, action, String(patch.status), { type_to: type, return_created: res.returnCreated, returns_dropped: res.returnsDropped });
      return { row: res.line, report_closed: !!res.report, return_created: res.returnCreated, returns_dropped: res.returnsDropped };
    }

    // ── Р3а: „↩️ Добави в За връщане“ ──
    case "line_return_add": {
      const id = needUuid(b.id);
      const { line, rep } = await lineCtx(repo, id);
      if (!rzCanAddReturn(u, line, rep)) {
        // Ред, който вече не е „Връщане“ — 409 за който би могъл; иначе 403.
        if (line.type !== "return" && rzCanAddReturn(u, { ...line, type: "return" }, rep)) throw new HttpError(409, "conflict", LINE_STATE_MSG);
        throw forbidden(NO_RIGHTS);
      }
      if (await repo.returnLinked(id)) return { created: false };
      const row = await repo.insertReturn(rzReturnRow(u, line, rep, { nowIso, today: sofiaToday(nowMs) }) as Row);
      if (isFail(row)) failOf(row);
      return { created: true };
    }

    // ── Р3а: D14 кредитното известие ──
    case "line_credit_note": {
      const id = needUuid(b.id);
      if (typeof b.value !== "boolean") throw bad("Невалидна стойност (value).");
      const { line, rep } = await lineCtx(repo, id);
      if (!rzCanCreditNote(u, line, rep)) {
        throw forbidden(line.type === "missing" && !rzCanReviewDiff(u) ? "Липсите се изписват от Контролинга" : NO_RIGHTS);
      }
      const row = await patchLine(repo, id, { credit_note_issued: b.value });
      return { row };
    }

    // ── Р3а: D16 „✓ Без имейл“ ──
    case "report_email_skip": {
      const id = needUuid(b.id);
      const rep = await repo.getReport(id);
      if (!rep) notFound("Бланката вече я няма — списъкът е опреснен");
      if (!rzCanSkipDiffEmail(u, rep)) {
        if (rzCanSendDiffEmail(u)) throw new HttpError(409, "conflict", EMAIL_STATE_MSG);
        throw forbidden(NO_RIGHTS);
      }
      // Условен запис: друг е пратил / отказал междувременно → 409.
      const row = await repo.updateReportIf(id, { email_pending: false, email_skipped_at: nowIso }, { email_pending: true });
      if (isFail(row)) failOf(row);
      if (!row) throw new HttpError(409, "conflict", EMAIL_STATE_MSG);
      return { report: row };
    }

    // ── Р3а: D17 имейлът до доставчика е пратен ──
    case "report_email_mark": {
      const id = needUuid(b.id);
      const rep = await repo.getReport(id);
      if (!rep) notFound("Бланката вече я няма — списъкът е опреснен");
      if (!rzCanMarkDiffEmail(u, rep)) throw forbidden(NO_RIGHTS);
      const row = await repo.updateReportIf(id, { email_sent_at: nowIso, email_pending: false, email_skipped_at: null }, {});
      if (isFail(row)) failOf(row);
      if (!row) notFound("Бланката вече я няма — списъкът е опреснен");
      return { report: row };
    }

    // ── Р3б: D15 Доставчик ↔ Сторна ──
    case "report_move": {
      const id = needUuid(b.id);
      if (!isObj(b.picks)) throw bad("Невалидни категории (picks).");
      const order = (text(b.order, "order") || "").trim();
      if (!rzCanReviewDiff(u)) throw forbidden(MOVE_RIGHTS_MSG);
      const rep = await repo.getReport(id);
      if (!rep) notFound("Бланката вече я няма — списъкът е опреснен");
      const target = rzMoveTarget(rep) as string | null;
      if (!target) throw forbidden(MOVE_DIR_MSG);
      const lines = await repo.linesOfReport(id);
      if (!rzCanMoveReport(u, rep, lines)) throw new HttpError(409, "typed", RZ_MOVE_TYPED_MSG);
      const pk = b.picks as Row;
      const keys = Object.keys(pk);
      for (const k of keys) needUuid(k);
      if (keys.length !== lines.length || lines.some((l) => !(String(l.id) in pk))) throw new HttpError(409, "conflict", MOVE_STATE_MSG);
      const picks: Record<string, string> = {};
      const missing: number[] = [];
      lines.forEach((l, i) => {
        const v = pk[String(l.id)];
        if (rzMoveCatOk(target, v)) picks[String(l.id)] = String(v); else missing.push(i + 1);
      });
      if (missing.length) throw bad((missing.length === 1 ? "Ред " : "Редове ") + missing.join(", ") + ": избери категория");
      if (!rzOrderNumValid(order)) throw bad(RZ_MOVE_ORDER_MSG);
      const from = String(rep.direction || "supplier");
      const res = await repo.moveReport(id, from, target, picks, order);
      if (isFail(res)) failOf(res);
      if (!res) notFound("Бланката вече я няма — списъкът е опреснен");
      const blk = blockedOf(res);
      if (blk === "typed") throw new HttpError(409, "typed", RZ_MOVE_TYPED_MSG);
      if (blk === "return") throw new HttpError(409, "return_linked", RZ_MOVE_RETURN_MSG);
      if (blk) throw new HttpError(409, "conflict", MOVE_STATE_MSG);
      const done = res as { report: Row; lines: Row[]; before: Row };
      await auditSafe(repo, { event: "diff_report_moved", user_email: u.email, user_role: u.role, store_name: String(rep.store_name || "") || null,
        details: { report_id: id, from, to: target, store: rep.store_name ?? null, counterpart: rep.counterpart ?? null,
          lines: done.lines.length, order_number: order, categories_before: done.before, categories_after: picks, via: action } });
      return { report: done.report, lines: done.lines };
    }

    // ── Р3б: D22 ✕ на ред (офисът) ──
    case "line_delete": {
      const id = needUuid(b.id);
      if (!rzCanReviewDiff(u)) throw forbidden(NO_RIGHTS);
      const res = await repo.deleteLineOffice(id);
      if (isFail(res)) failOf(res);
      if (!res) notFound("Нямаше какво да се изтрие — списъкът е опреснен");
      const blk = blockedOf(res);
      if (blk === "swap") throw new HttpError(409, "swap", LINE_SWAP_MSG);
      if (blk === "return") throw new HttpError(409, "return_done", LINE_RETURN_MSG);
      if (blk) throw new HttpError(409, "conflict", LINE_DEL_MSG);
      const done = res as { line: Row; report: Row | null; returnsDropped: number; files: string[] };
      await auditSafe(repo, { event: "diff_line_delete", user_email: u.email, user_role: u.role, store_name: String(done.line.store_name || "") || null,
        details: { ...lineDetails(done.line, action), material_name: done.line.material_name ?? null, quantity: done.line.quantity ?? null,
          type: done.line.type ?? null, status: done.line.status ?? null, returns_dropped: done.returnsDropped, files: done.files.length,
          report_closed: !!done.report } });
      return { deleted: 1, files: done.files, returns_dropped: done.returnsDropped, report_closed: !!done.report };
    }

    // ── Р3б: D24 🗑 цяла бланка (admin) ──
    case "report_delete": {
      const id = needUuid(b.id);
      if (!rzCanDeleteReport(u)) throw forbidden(DELETE_REPORT_RIGHTS_MSG);
      const res = await repo.deleteReportAdmin(id);
      if (isFail(res)) failOf(res);
      if (!res) notFound("Бланката вече я няма — списъкът е опреснен");
      const blk = blockedOf(res);
      if (blk === "swap") throw new HttpError(409, "swap", REPORT_SWAP_MSG);
      if (blk === "return") throw new HttpError(409, "return_done", REPORT_RETURN_MSG);
      if (blk) throw new HttpError(409, "conflict", REPORT_DEL_MSG);
      const done = res as { report: Row; lines: Row[]; returnsDropped: number; notesReopened: number; files: string[] };
      await auditSafe(repo, { event: "diff_report_delete", user_email: u.email, user_role: u.role, store_name: String(done.report.store_name || "") || null,
        details: { report_id: id, direction: done.report.direction ?? null, counterpart: done.report.counterpart ?? null,
          document_number: done.report.document_number ?? null, submitted_by: done.report.submitted_by ?? null,
          created_at: done.report.created_at ?? null, lines: done.lines.length, files: done.files.length,
          returns_dropped: done.returnsDropped, notes_reopened: done.notesReopened, via: action } });
      return { lines: done.lines.length, files: done.files, returns_dropped: done.returnsDropped, notes_reopened: done.notesReopened };
    }

    // ── Р4: D25 „🔗 Свържи“ (складът на двете бланки) ──
    case "swap_link": {
      const shId = needUuid(b.id), exId = needUuid(b.from);
      const kind = b.kind === undefined || b.kind === null ? "doc" : String(b.kind);
      if (RZ_SWAP_KINDS.indexOf(kind) < 0) throw bad("Невалиден вид размяна (kind).");
      if (b.qty !== undefined && b.qty !== null && (typeof b.qty !== "number" || !isFinite(b.qty))) throw bad("Невалидно количество (qty).");
      const note = text(b.note, "note");
      const ex = await repo.getLine(exId), sh = await repo.getLine(shId);
      if (!ex || !sh) notFound("Редът не е намерен — списъкът е опреснен");
      const repEx = ex.report_id ? await repo.getReport(String(ex.report_id)) : null;
      const repSh = sh.report_id ? await repo.getReport(String(sh.report_id)) : null;
      const swaps = await repo.swapsForLines([exId, shId]);
      const chk = rzSwapLinkCheck(u, ex, sh, repEx, repSh, swaps) as { status: number; msg: string } | null;
      if (chk) ruleErr(chk);
      // Сборът на размените по всеки ред — rpc-то го сверява под заключване.
      const sum = (l: Row) => (rzSwapsForLine(l, swaps) as Row[]).reduce((a, w) => a + (Number(w.qty) || 0), 0);
      const expect: Row = { from_swapped: sum(ex), to_swapped: sum(sh), retry_id: null };
      let row: Row;
      if (rzSwapLinkState(ex, sh, swaps) === "retry") {
        expect.retry_id = (rzSwapLinkPair(ex, sh, swaps) as Row).id;
        row = { from_line_id: ex.id, to_line_id: sh.id, warehouse: u.store_name };
      } else {
        const out = rzSwapLinkRow(u, ex, sh, swaps, { qty: b.qty, kind, note }) as { row?: Row; error?: { status: number; msg: string } };
        if (out.error) ruleErr(out.error);
        row = out.row as Row;
      }
      const res = await repo.linkSwap(row, expect);
      // Уникалният индекс (друга отворена размяна по липсата) — същото като „changed“.
      if (res === "conflict") throw new HttpError(409, "conflict", LINE_STATE_MSG);
      if (isFail(res)) failOf(res);
      if (!res) notFound("Редът не е намерен — списъкът е опреснен");
      const blk = blockedOf(res);
      if (blk === "rights") throw forbidden(NO_RIGHTS);
      if (blk) throw new HttpError(409, "conflict", LINE_STATE_MSG);
      const done = res as { swap: Row; line: Row; retry: boolean };
      await auditSwap(repo, u, "diff_swap_link", done.swap, action, String(u.store_name || ""), { retry: done.retry });
      return { swap: done.swap, line: done.line, retry: done.retry };
    }

    // ── Р4: D26 „✖ Развържи“ (складът на размяната) ──
    case "swap_unlink": {
      const id = needUuid(b.id);
      const s = await repo.getSwap(id);
      if (!s) notFound(SWAP_GONE_MSG);
      if (!rzIsSwapWarehouse(u, s)) throw forbidden(NO_RIGHTS);
      if (s.status !== "linked") throw new HttpError(409, "conflict", SWAP_STATE_MSG);
      const res = await repo.unlinkSwap(id, String(u.store_name || ""));
      if (isFail(res)) failOf(res);
      if (!res) notFound(SWAP_GONE_MSG);
      const blk = blockedOf(res);
      if (blk === "rights") throw forbidden(NO_RIGHTS);
      if (blk) throw new HttpError(409, "conflict", SWAP_STATE_MSG);
      const done = res as { swap: Row; unmarked: number };
      await auditSwap(repo, u, "diff_swap_unlink", done.swap, action, String(u.store_name || ""), { unmarked: done.unmarked });
      return { swap: done.swap };
    }

    // ── Р4: D27 „📄 Пуснато в SAP“ / „🚚 Изпратено“ (обектът-изпращач) ──
    case "swap_sent": {
      const id = needUuid(b.id);
      const f = { sap: text(b.sap, "sap"), mode: text(b.mode, "mode"), date: text(b.date, "date"), note: text(b.note, "note") };
      const s = await repo.getSwap(id);
      if (!s) notFound(SWAP_GONE_MSG);
      if (!rzIsSwapStoreSide(u, s, "from")) throw forbidden(NO_RIGHTS);
      if (s.status !== "linked") throw new HttpError(409, "conflict", SWAP_STATE_MSG);
      const out = rzSwapSentPatch(u, s, f, { nowIso, today: sofiaToday(nowMs), noonIso: sofiaNoonIso }) as { patch?: Row; error?: { status: number; msg: string } };
      if (out.error) ruleErr(out.error);
      const row = await repo.updateSwapIf(id, out.patch as Row, { status: "linked" });
      if (isFail(row)) failOf(row);
      if (!row) throw new HttpError(409, "conflict", SWAP_STATE_MSG);
      await auditSwap(repo, u, "diff_swap_sent", row, action, String(s.from_store || ""),
        { sap_doc_num: row.sap_doc_num ?? null, transport_mode: row.transport_mode ?? null });
      return { swap: row };
    }

    // ── Р4: D28 „📄 Прието в SAP“ / „📬 Прието“ (обектът-получател) ──
    case "swap_receive": {
      const id = needUuid(b.id);
      const s = await repo.getSwap(id);
      if (!s) notFound(SWAP_GONE_MSG);
      if (!rzIsSwapStoreSide(u, s, "to")) throw forbidden(NO_RIGHTS);
      if (s.status !== "sent") throw new HttpError(409, "conflict", SWAP_STATE_MSG);
      const row = await repo.updateSwapIf(id, rzSwapReceivePatch(u, { nowIso }) as Row, { status: "sent" });
      if (isFail(row)) failOf(row);
      if (!row) throw new HttpError(409, "conflict", SWAP_STATE_MSG);
      await auditSwap(repo, u, "diff_swap_received", row, action, String(s.to_store || ""), {});
      return { swap: row };
    }

    // ── Р4: D29 „🏁 Приключи размяната“ (складът на размяната) ──
    case "swap_close": {
      const id = needUuid(b.id);
      const s = await repo.getSwap(id);
      if (!s) notFound(SWAP_GONE_MSG);
      if (!rzIsSwapWarehouse(u, s)) throw forbidden(NO_RIGHTS);
      if (s.status !== "received") throw new HttpError(409, "conflict", SWAP_STATE_MSG);
      const fromL = await repo.getLine(String(s.from_line_id)), toL = await repo.getLine(String(s.to_line_id));
      if (!fromL || !toL) throw new HttpError(409, "conflict", SWAP_STATE_MSG);
      const repFrom = fromL.report_id ? await repo.getReport(String(fromL.report_id)) : null;
      const repTo = toL.report_id ? await repo.getReport(String(toL.report_id)) : null;
      const swaps = await repo.swapsForLines([String(fromL.id), String(toL.id)]);
      // Съдбата — от прочетените наново редове и размени (никога „gone“).
      const fFrom = rzCloseSwapLineFate(s, fromL, s.from_line_id, swaps) as Row;
      const fTo = rzCloseSwapLineFate(s, toL, s.to_line_id, swaps) as Row;
      const item = (l: Row, rep: Row | null, f: Row) => {
        const expect: Row = {};
        for (const k of SWAP_CLOSE_EXPECT) expect[k] = l[k] ?? null;
        const sig = (rzSwapsForLine(l, swaps) as Row[]).map((w) => ({ id: String(w.id), status: w.status ?? null, qty: w.qty ?? null }))
          .sort((a, c) => (a.id < c.id ? -1 : a.id > c.id ? 1 : 0));
        return { expect, swaps: sig, patch: rzCloseSwapLinePatch(u, l, rep, f, nowIso, sofiaDayMonth) };
      };
      const lines: Row = {};
      lines[String(fromL.id)] = item(fromL, repFrom, fFrom);
      lines[String(toL.id)] = item(toL, repTo, fTo);
      const plan: Row = { swap: { closed_by: rzActor(u), closed_at: nowIso }, lines };
      const res = await repo.closeSwap(id, String(u.store_name || ""), plan);
      if (isFail(res)) failOf(res);
      if (!res) notFound(SWAP_GONE_MSG);
      const blk = blockedOf(res);
      if (blk === "rights") throw forbidden(NO_RIGHTS);
      if (blk) throw new HttpError(409, "conflict", SWAP_STATE_MSG);
      const done = res as { swap: Row; lines: Row[]; reports: Row[] };
      const fates = { from: { fate: fFrom.fate, left: fFrom.left ?? null }, to: { fate: fTo.fate, left: fTo.left ?? null } };
      await auditSwap(repo, u, "diff_swap_close", done.swap, action, String(u.store_name || ""),
        { fates, reports_closed: done.reports.map((r) => r.id) });
      return { swap: done.swap, lines: done.lines, reports_closed: done.reports.length, fates };
    }
  }
  throw new HttpError(400, "bad_action", "Непознато действие.");
}

// Р4 — одитът на размяната (решение 6 от 09.12: „замени“ влизат в audit_log).
async function auditSwap(repo: Repo, u: User, event: string, s: Row, via: string, store: string, extra: Row) {
  await auditSafe(repo, { event, user_email: u.email, user_role: u.role, store_name: store || null,
    details: { swap_id: s.id ?? null, from_line_id: s.from_line_id ?? null, to_line_id: s.to_line_id ?? null,
      from_store: s.from_store ?? null, to_store: s.to_store ?? null, warehouse: s.warehouse ?? null,
      material_code: s.material_code ?? null, qty: s.qty ?? null, kind: s.kind ?? null, status: s.status ?? null, via, ...extra } });
}

// Одитът не връща вече направен запис като грешка — само се логва.
async function auditSafe(repo: Repo, e: AuditEntry) {
  try { await repo.audit(e); } catch (err) { console.error("razliki-api audit_log:", err); }
}

// ── HTTP ──────────────────────────────────────────────────────────────────
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

// nowMs — само за тестовете (по подразбиране Date.now()).
export async function handleRazliki(req: Request, getRepo: () => Repo, nowMs?: number): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ ok: false, message: "Method not allowed" }, 405);
  let body: unknown;
  try { body = await req.json(); } catch { return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400); }
  if (!isObj(body)) return json({ ok: false, reason: "bad_request", message: "Невалидна заявка." }, 400);

  const now = nowMs ?? Date.now();
  const sess = await verifySession(body.session, Math.floor(now / 1000));
  if (!sess) return json({ ok: false, reason: "session_expired", message: SESSION_MSG }, 401);

  try {
    const repo = getRepo();
    const u = await repo.getUser(String(sess.uid));
    if (!u || u.active === false) return json({ ok: false, reason: "forbidden", message: "Потребителят не е намерен или е неактивен." }, 403);
    const data = await dispatch(repo, u, body, now);
    console.log(JSON.stringify({ razliki_api: String(body.action), role: u.role }));
    return json(Object.assign({ ok: true }, data), 200);
  } catch (e) {
    if (e instanceof HttpError) return json({ ok: false, reason: e.reason, message: e.message }, e.status);
    console.error("razliki-api error:", e);
    return json({ ok: false, reason: "internal", message: "Вътрешна грешка." }, 500);
  }
}

// За тестовете: кой е „актьорът“ и обхватът — същите функции като в rules.js.
export { rzActor, rzAssigned };
