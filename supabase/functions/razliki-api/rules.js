// supabase/functions/razliki-api/rules.js
// Правилата на Разлики за сървъра — етап Р1 (сесия razliki-r1, 14.12.2026);
// етап Р2 (сесия razliki-r2, 16.12.2026) — действията на обекта и склада;
// МО1а (сесия razliki-mo1a, 16.12.2026) — Разлики между обекти, най-долу (без
// браузърна страна засега — тестът е handler-mo1a.test.ts, не синхронът).
// МО1в (сесия razliki-mo1v-prehvarlen, 17.12.2026) — изпращачът на прехвърлен
// товар по веригата (rzBsChainNext / rzBsCargoSender = tfDiffOrigin /
// tfCargoSender в transfers.js; синхронът — секция 8 на razliki-rules-sync).
// КОПИЕ 1:1 на предикатите от stock-differences.js / shared.js / stock-returns.js
// (решение 7 от 09.12: без стесняване). Разликата е само във формата: в
// браузъра правилата четат глобалните currentUser / diffReports / sdData, тук
// получават същите неща като аргументи (u = редът от users, rep = бланката на
// реда, names = подателите от обекта). Еквивалентността е заключена с
// tests/razliki-rules-sync.test.js — той пуска БРАУЗЪРНИТЕ функции и тези тук
// върху една и съща матрица от потребители × редове × бланки. Променяш правило
// в stock-differences.js → променяш го и тук, в същия комит.
//
// Там, където браузърът днес не проверява вътре във функцията (удебелените в
// т.1.2 на claude/spravochnici-razliki-dizajn.md), тук стои правилото на
// бутона / модала: rzCanCorrectLine (бутонът ✏️ на D3), заключените полета на
// модала (rzLineSave) и обхватът на обекта (решение 8).
//
// Обикновен JS (ES5), без зависимости: зарежда се от Deno (handler.ts) и от
// Node (harness-а на тестовете — емулацията на razliki-api).

var RZ_LOGISTICS_WAREHOUSES = ['Логистичен склад Добрич', 'Логистичен склад Търговище']; /* = LOGISTICS_WAREHOUSES, shared.js */
var RZ_CENTRAL_OFFICE = 'Централен офис';                                                /* = CENTRAL_OFFICE, shared.js */
var RZ_GLOBAL_ROLES = ['admin', 'accounting', 'logistics'];
var RZ_EDIT_ROLES = ['admin', 'accounting', 'logistics', 'manager', 'sklad', 'info'];
/* Категориите със задължителни снимки — DIFF_CATEGORIES[k][3] === true. */
var RZ_PHOTO_CATS = ['pack_mismatch', 'damaged', 'wrong_barcode'];
var RZ_DIRECTIONS = ['supplier', 'interstore', 'wrong_receipt'];
var RZ_TYPES = ['writein', 'return', 'missing', 'not_invoiced', 'storno', 'dispose'];
var RZ_STATUSES = ['new', 'pending', 'taken', 'capitalized', 'received', 'completed'];
var RZ_COMPLETER_EMAIL = 'c.teneva@temax.bg';                                            /* = canCompleteSR, stock-returns.js */
var RZ_STORE_DEL_REPORT_MS = 72 * 3600 * 1000;                                           /* = SD_STORE_DEL_REPORT_MS */
var RZ_NULLABLE = ['confirmed_date', 'withdrawal_date', 'quantity', 'quantity_received', 'quantity_supplier_doc']; /* = SD_NULLABLE */
var RZ_NO_RIGHTS = 'Нямаш права за това действие';

/* ── shared.js ── */
function rzIsGlobal(u) { return !!u && RZ_GLOBAL_ROLES.indexOf(u.role) >= 0; }
function rzIsCentralOffice(name) {
  if (!name) return false;
  return String(name).trim().toLowerCase() === RZ_CENTRAL_OFFICE.toLowerCase();
}
function rzIsCOUser(u) { return !!u && rzIsCentralOffice(u.store_name); }
function rzIsWarehouse(u) { return !!u && RZ_LOGISTICS_WAREHOUSES.indexOf(u.store_name) >= 0; }
/* assignedStores(): null = всички, [свой] за обект, [...] = назначени. */
function rzAssigned(u) {
  if (!u) return null;
  if (!rzIsGlobal(u)) return [u.store_name];
  var arr = u.assigned_stores;
  if (Array.isArray(arr) && arr.length > 0) return arr;
  if (typeof arr === 'string' && arr.length > 2) {
    try { return arr.replace(/^{|}$/g, '').split(',').map(function (s) { return s.trim().replace(/^"|"$/g, ''); }); } catch (e) { /* както браузъра */ }
  }
  return null;
}

/* ── stock-differences.js ── */
function rzIsCOViewer(u) { return !!u && rzIsCOUser(u) && RZ_GLOBAL_ROLES.indexOf(u.role) < 0; }
/* sdLineDirection: посоката идва от бланката; ред без бланка — 'supplier'. */
function rzDirection(rep) { return rep && rep.direction ? rep.direction : 'supplier'; }
function rzCanReviewDiff(u) { return !!u && !rzIsWarehouse(u) && RZ_GLOBAL_ROLES.indexOf(u.role) >= 0; }
function rzIsWrongReceiptReadOnly(u, line, rep) {
  return !!line && rzDirection(rep) === 'wrong_receipt' && !rzCanReviewDiff(u);
}
function rzCanEditSD(u, line, rep) {
  if (!u) return false;
  if (rzIsCOViewer(u)) return false;
  if (rzIsWarehouse(u)) return false;
  if (rzIsWrongReceiptReadOnly(u, line, rep)) return false;
  return RZ_EDIT_ROLES.indexOf(u.role) >= 0;
}
function rzCanAddSD(u) { return !!u && !rzIsWarehouse(u) && RZ_GLOBAL_ROLES.indexOf(u.role) >= 0; }
function rzCanSubmitDiff(u) { return !!u && !rzIsCOViewer(u) && !rzIsWarehouse(u) && RZ_EDIT_ROLES.indexOf(u.role) >= 0; }
function rzCanSubmitWrongReceipt(u) { return !!u && ['admin', 'accounting'].indexOf(u.role) >= 0; }
function rzCanStoreSubmitWrongReceipt(u) { return !!u && rzCanSubmitDiff(u) && !rzIsGlobal(u); }
function rzCanAttachSDLine(u, line) {
  if (!u || !line) return false;
  if (['admin', 'accounting'].indexOf(u.role) >= 0) return true;
  var mine = rzAssigned(u);
  if (!mine) return false;
  return mine.indexOf(line.store_name) >= 0;
}
function rzCanAttachDiffReport(u, rep) {
  if (!u || !rep) return false;
  if (['admin', 'accounting'].indexOf(u.role) >= 0) return true;
  var mine = rzAssigned(u);
  if (!mine) return false;
  return mine.indexOf(rep.store_name) >= 0;
}
function rzIsStoreViewer(u) {
  return !!(u && u.store_name) && !rzIsGlobal(u) && !rzIsWarehouse(u) && !rzIsCOUser(u) && !rzIsCOViewer(u);
}
/* sdIsStoreSubmitter: names = {име или имейл: 1} на потребителите на обекта на u
   (списъкът се чете само за потребител на обект — sdLoadStoreSubmitters). */
function rzIsStoreSubmitter(u, names, name, store) {
  if (!names || !store || !u || u.store_name !== store) return false;
  var n = String(name == null ? '' : name).trim();
  return !!n && names[n] === 1;
}
function rzStoreMayCorrect(u, rep, names) {
  if (!rzIsStoreViewer(u)) return true;
  return !!rep && rzIsStoreSubmitter(u, names, rep.submitted_by, rep.store_name);
}
/* Бутонът ✏️ „Коригирай количество/SAP код“ (stock-differences.js, correctBtn). */
function rzCanCorrectLine(u, line, rep, names) {
  return !!line && !!rep && !!u && rzCanEditSD(u, line, rep) && !line.type && u.store_name === rep.store_name && rzStoreMayCorrect(u, rep, names) &&
    !rzBsStoreLocked(line, rep);
}
function rzLineTouchedByOthers(l) {
  if (!l) return false;
  if (String(l.resolution_comment || '').trim()) return true;
  if (l.resolved_by || l.resolved_at) return true;
  if (l.credit_note_issued) return true;
  if (String(l.return_order_number || '').trim()) return true;
  if (String(l.warehouse_comment || '').trim()) return true;
  if (l.swap_id) return true;
  return false;
}
function rzLineUntouchedForStoreReport(l, swaps) {
  if (!l) return false;
  if (l.status !== 'new' || l.type) return false;
  if (l.warehouse_response || l.store_response) return false;
  if (l.completed_by || l.completed_at) return false;
  if (rzLineTouchedByOthers(l)) return false;
  var id = String(l.id);
  if ((swaps || []).some(function (s) { return String(s.from_line_id) === id || String(s.to_line_id) === id; })) return false;
  return true;
}
/* sdStoreReportDeletable — с forFile (махане на грешно качен файл) без 72 ч и
   без подател. nowMs и names — само за пътя без forFile. */
function rzStoreReportDeletable(u, rep, lines, swaps, notes, forFile, nowMs, names) {
  if (!rep || !u) return false;
  if (u.role === 'admin') return false;
  if (!rzCanEditSD(u) || rzIsCOViewer(u)) return false;
  if (rzIsCOUser(u) || rzIsWarehouse(u)) return false;
  if (u.store_name !== rep.store_name) return false;
  if (!forFile) {
    if (!rzIsStoreSubmitter(u, names, rep.submitted_by, rep.store_name)) return false;
    var subMs = rep.created_at ? Date.parse(rep.created_at) : NaN;
    if (isNaN(subMs) || nowMs - subMs > RZ_STORE_DEL_REPORT_MS) return false;
  }
  if (rep.direction === 'wrong_receipt') return false;
  if (rep.reviewed || rep.email_skipped_at) return false;
  if ((rep.direction || 'supplier') === 'supplier' && rep.email_sent_at) return false;
  if ((notes || []).some(function (n) { return String(n.report_id) === String(rep.id); })) return false;
  if ((lines || []).some(function (l) { return rzBsStoreLocked(l, rep); })) return false;
  return (lines || []).every(function (l) { return rzCanEditSD(u, l, rep) && rzLineUntouchedForStoreReport(l, swaps); });
}
function rzIsStokova(p) { return !!p && p.kind === 'stokova'; }
/* sdReportFileRequired: true = p е последният задължителен файл и не се маха. */
function rzReportFileRequired(rep, lines, p) {
  if (!rep || !p) return false;
  var all = Array.isArray(rep.photos) ? rep.photos : [];
  var dir = rep.direction || 'supplier';
  var noDoc = dir === 'supplier' && !!rep.no_document;
  if (rzIsStokova(p)) {
    var stk = all.filter(rzIsStokova).length;
    return stk <= 1 && ((dir === 'supplier' && !noDoc) || dir === 'wrong_receipt');
  }
  var pics = all.filter(function (x) { return x && !rzIsStokova(x); }).length;
  if (pics > 1) return false;
  var catNeeds = (lines || []).some(function (l) { return !!l.difference_category && RZ_PHOTO_CATS.indexOf(l.difference_category) >= 0; });
  if (catNeeds && !noDoc) return true;
  var barcode = (dir === 'supplier' || dir === 'wrong_receipt') &&
    (lines || []).some(function (l) { return /^\d{8,}$/.test(String(l.material_code || '').trim()); });
  return barcode;
}
function rzStoreHintsOn(u) { return !!u && !rzIsCOViewer(u) && !rzIsGlobal(u) && !rzIsWarehouse(u); }
function rzIsTaken(r) { return r.status === 'taken' || r.status === 'capitalized'; }
function rzIsCompleted(r) { return !!r && r.status === 'completed'; }
function rzTypeHasCompleted(t) { return t === 'return' || t === 'missing'; }
/* ── stock-returns.js ── */
function rzCanCompleteSR(u) {
  if (!u) return false;
  if ((u.email || '').toLowerCase() === RZ_COMPLETER_EMAIL) return true;
  return u.role === 'admin';
}

/* ── Помощни ── */
function rzActor(u) { return u.display_name || u.email; }
function rzBlank(v) { return v === null || v === undefined || String(v).trim() === '' || String(v).trim() === '—'; }
/* sdCleanPayload */
function rzClean(data) {
  RZ_NULLABLE.forEach(function (k) {
    if (!Object.prototype.hasOwnProperty.call(data, k)) return;
    if (rzBlank(data[k])) { data[k] = null; return; }
    if (k.indexOf('quantity') === 0) {
      var n = parseFloat(data[k]);
      data[k] = isNaN(n) ? null : n;
    }
  });
  return data;
}
/* Каквото носи скрито поле на модала: '' за празно, иначе низ. */
function rzHidden(v) { return v === null || v === undefined ? '' : String(v); }
function rzErr(status, msg) { return { error: { status: status, msg: msg } }; }

/* ── D1: подаване на бланка (submitDiffReport) ──
   null = позволено, иначе {status, msg}. Обхват (решение 8): обектът — само
   своя (assignedStores() = [свой]); офисът — обектите от обхвата си, без
   разпределение — всеки. wrong_receipt — правилото от днешния код. */
function rzSubmitCheck(u, store, direction) {
  if (rzIsWarehouse(u) || !rzCanSubmitDiff(u)) return { status: 403, msg: RZ_NO_RIGHTS };
  if (!store) return { status: 400, msg: 'Избери магазин' };
  if (RZ_DIRECTIONS.indexOf(direction) < 0) return { status: 400, msg: 'Невалидна посока.' };
  if (direction === 'wrong_receipt' && !rzCanSubmitWrongReceipt(u)) {
    if (!rzCanStoreSubmitWrongReceipt(u)) return { status: 403, msg: 'Нямаш право да подаваш бланка „Сторна по грешен прием"' };
    var own = rzAssigned(u) || [];
    if (own.indexOf(store) < 0) return { status: 403, msg: '„Сторна по грешен прием" се подава само за твоя обект' };
  }
  var mine = rzAssigned(u);
  if (mine && mine.indexOf(store) < 0) return { status: 403, msg: 'Бланка се подава само за обект от твоя обхват (' + store + ')' };
  return null;
}
/* Редовете за rpc razliki_report_submit: кой — от сървъра; обект и
   доставчик на редовете — от бланката (както submitDiffReport). */
function rzReportRows(u, rep, lines) {
  var who = rzActor(u);
  var report = {
    direction: rep.direction, store_name: rep.store_name, counterpart: rep.counterpart,
    document_number: rep.document_number, outbound_doc: rep.direction === 'interstore' ? rep.outbound_doc : null,
    doc_date: rep.doc_date || null, submitted_by: who, general_comment: rep.general_comment,
    photos: rep.photos || [], no_document: !!rep.no_document, no_inbound: !!rep.no_inbound, reviewed: false
  };
  var rows = lines.map(function (it) {
    return {
      store_name: rep.store_name, supplier: rep.counterpart,
      material_code: it.material_code, material_name: it.material_name,
      quantity: it.quantity, quantity_supplier_doc: it.quantity_supplier_doc, quantity_received: it.quantity_received,
      difference_category: it.difference_category,
      reads_as_code: it.difference_category === 'wrong_barcode' ? (it.reads_as_code || null) : null,
      unit: it.unit, comment: it.comment, order_number: it.order_number || null,
      status: 'new', created_by: who
    };
  });
  return { report: report, lines: rows };
}

/* ── D2: нов ред / редакция (submitSD) ──
   f — полетата от модала; orig / origRep — редът и бланката му от базата (null
   за нов ред); ctx = {nowIso, returnLinked}. Връща {patch} или {error}.
   Заключванията на модала за обекта (storeLocked, скрития тип и коментар на
   Контролинга, заключения статус до решение) се прилагат тук — като скритите
   полета: стойността на реда, не подадената. */
function rzLineSave(u, orig, origRep, f, ctx) {
  if (rzIsWarehouse(u)) return rzErr(403, RZ_NO_RIGHTS);
  if (orig && rzIsWrongReceiptReadOnly(u, orig, origRep)) return rzErr(403, 'Редовете от „Сторна по грешен прием" се променят само от централния офис');
  if (orig ? !rzCanEditSD(u, orig, origRep) : !rzCanAddSD(u)) return rzErr(403, RZ_NO_RIGHTS);
  var canRev = rzCanReviewDiff(u);
  var storeLocked = !!orig && !!orig.type && !canRev;
  var data = {
    store_name: String(f.store_name == null ? '' : f.store_name).trim(),
    supplier: f.supplier, material_code: f.material_code,
    material_name: String(f.material_name == null ? '' : f.material_name).trim(),
    quantity: f.quantity, order_number: f.order_number, confirmed_date: f.confirmed_date,
    /* Празен статус (селект без избрана опция) = не се праща. */
    type: f.type || null, status: f.status === '' || f.status === null ? undefined : f.status,
    comment: f.comment, resolution_comment: f.resolution_comment
  };
  if (!canRev && orig) {
    /* Скрити полета на модала за обекта: тип и коментар на Контролинга. */
    data.type = rzHidden(orig.type) || null;
    data.resolution_comment = rzHidden(orig.resolution_comment);
    if (storeLocked) {
      data.store_name = String(orig.store_name || '').trim();
      data.supplier = rzHidden(orig.supplier); data.material_code = rzHidden(orig.material_code);
      data.material_name = rzHidden(orig.material_name).trim(); data.quantity = rzHidden(orig.quantity);
      data.order_number = rzHidden(orig.order_number); data.confirmed_date = rzHidden(orig.confirmed_date);
    }
    /* Статусът е заключен, докато няма тип на решение (sdNoTypeYet). */
    if (!orig.type) data.status = orig.status === 'capitalized' ? 'taken' : (orig.status || 'pending');
  }
  if (!data.store_name) return rzErr(400, 'Избери магазин');
  if (!data.material_name) return rzErr(400, 'Въведи наименование');
  var mine = rzAssigned(u);
  if (mine && (mine.indexOf(data.store_name) < 0 || (orig && mine.indexOf(orig.store_name) < 0))) {
    return rzErr(403, 'Редът е на обект извън твоя обхват');
  }
  if (data.type !== null && RZ_TYPES.indexOf(data.type) < 0) return rzErr(400, 'Невалиден тип на решение.');
  if (data.status !== undefined && RZ_STATUSES.indexOf(data.status) < 0) return rzErr(400, 'Невалиден статус.');
  if (!orig) data.created_by = rzActor(u);
  if (!storeLocked) {
    if (f.quantity_received !== undefined) data.quantity_received = f.quantity_received;
    if (f.quantity_supplier_doc !== undefined) data.quantity_supplier_doc = f.quantity_supplier_doc;
  }
  if (canRev && f.return_order_number !== undefined) data.return_order_number = String(f.return_order_number == null ? '' : f.return_order_number).trim() || null;
  if (orig && !canRev && !orig.type) data.store_corrected_at = ctx.nowIso;
  if (data.type && (!orig || data.type !== orig.type)) {
    data.resolved_by = rzActor(u);
    data.resolved_at = ctx.nowIso;
  }
  if (orig && orig.type && !canRev) delete data.comment;
  var lockedMissing = !!orig && orig.type === 'missing' && !canRev;
  var returnElsewhere = !!orig && orig.type === 'return' && rzStoreHintsOn(u) && !!ctx.returnLinked;
  if (lockedMissing || returnElsewhere) {
    delete data.status;
  } else if (orig && rzIsCompleted(orig) && !rzCanCompleteSR(u)) {
    delete data.status;
  } else if (data.status === 'completed') {
    if (!rzCanCompleteSR(u)) return rzErr(403, '„Приключена" се задава само от Контролинга/admin');
    if (!rzTypeHasCompleted(data.type)) return rzErr(400, '„Приключена" е само за тип „Връщане" и „Липса"');
  }
  /* „🗑️ Изхвърлете“ (30.12.2026) през модала — същото като бутона
     (rzResolvePatch): само доставчик, винаги приключен; смяна ОТ него отваря реда. */
  var toDispose = data.type === 'dispose' && (!orig || orig.type !== 'dispose');
  if (toDispose && rzDirection(origRep) !== 'supplier') return rzErr(400, '„Изхвърлете“ е само за разлики с доставчик');
  if (data.type === 'dispose') data.status = 'taken';
  else if (orig && orig.type === 'dispose') data.status = 'pending';
  var wasCompleted = !!orig && (rzIsTaken(orig) || rzIsCompleted(orig));
  var isNowCompleted = data.status === 'taken' || data.status === 'capitalized' || data.status === 'completed' ||
    (data.status === undefined && wasCompleted);
  if (isNowCompleted && (!wasCompleted || toDispose)) {
    data.completed_by = rzActor(u);
    data.completed_at = ctx.nowIso;
  } else if (!isNowCompleted && wasCompleted) {
    data.completed_by = null;
    data.completed_at = null;
  }
  return { patch: rzClean(data) };
}

/* ── D3: корекция от обекта (submitSDCorrection + бутона ✏️) ── */
function rzLineCorrect(u, line, rep, names, f, ctx) {
  if (rzIsWrongReceiptReadOnly(u, line, rep)) return rzErr(403, 'Редът е от „Сторна по грешен прием" — количествата се коригират само от централния офис');
  if (line.type) return rzErr(409, '⚠️ Контролингът вече е дал решение по този запис - корекция вече не е възможна.');
  if (!rzCanCorrectLine(u, line, rep, names)) return rzErr(403, rzBsStoreLocked(line, rep) ? RZ_BS_LOCKED_MSG : RZ_NO_RIGHTS);
  var name = String(f.material_name == null ? '' : f.material_name).trim();
  if (!name) return rzErr(400, 'Наименованието не може да е празно');
  var data = {
    material_code: f.material_code, material_name: name, quantity: f.quantity,
    quantity_received: f.quantity_received, comment: f.comment, store_corrected_at: ctx.nowIso
  };
  if (f.quantity_supplier_doc !== undefined) data.quantity_supplier_doc = f.quantity_supplier_doc;
  return { patch: rzClean(data) };
}

/* ══ Етап Р2 (сесия razliki-r2, 16.12.2026) — действията на обекта и склада ══
   D4–D11, D23, D24 (обектът). Копия 1:1 на sdCan* / условията на бутоните в
   stock-differences.js; swaps = размените по реда (stock_diff_swaps, отворени и
   затворени). Където функцията в браузъра не проверява вътре, тук стои
   правилото на БУТОНА (клетката „Отговор на склада“ на бланката:
   sdRoutedCellHtml / diffWarehouseResolveButtons + sdInterstoreConfirmButton +
   sdLateReceiveButton + sdToCOBtnHtml; бутонът „Взета“ в „Решени редове“). */
var RZ_LATE_PREFIX = 'Получено междувременно на ';                                    /* = SD_LATE_PREFIX */
/* Ключовете на SD_WH_BY_CAT — кои отговори на склада са бутони при категория. */
var RZ_WH_BY_CAT = { undelivered: ['sent', 'will_send', 'return'], excess: ['return', 'sent_sap', 'send_back'] };
var RZ_WH_PLAIN = ['sent', 'sent_sap', 'will_send', 'return'];                          /* без/друга категория */
var RZ_WH_VALUES = ['sent', 'sent_sap', 'will_send', 'return', 'send_back'];
var RZ_CLOSED_STATUSES = ['received', 'taken', 'capitalized', 'completed'];              /* = SD_CLOSED_STATUSES */

/* fmtDate (shared.js): 'гггг-мм-дд' → 'дд.мм.гггг'. */
function rzFmtDate(d) { if (!d || d === '—') return '—'; var p = String(d).split('-'); return p.length === 3 ? p[2] + '.' + p[1] + '.' + p[0] : d; }
function rzIsLateReceive(l) {
  return !!l && l.store_response === 'accepted' && String(l.store_response_comment || '').indexOf(RZ_LATE_PREFIX) === 0;
}
function rzLineToCO(l) { return !!l && !!l.to_co_at && l.status !== 'received' && !rzIsLateReceive(l); }
function rzSwapsForLine(l, swaps) {
  if (!l) return [];
  var id = String(l.id);
  return (swaps || []).filter(function (s) { return String(s.from_line_id) === id || String(s.to_line_id) === id; });
}
function rzLineHasOpenSwap(l, swaps) { return rzSwapsForLine(l, swaps).some(function (s) { return s.status !== 'closed'; }); }
/* sdLineRoute / sdLineRoutedHere — rep е бланката на реда. */
function rzLineRoute(l, rep) {
  if (!l) return 'warehouse';
  if (rzDirection(rep) !== 'interstore') return 'warehouse';
  var c = String(l.difference_category || '');
  if (c === 'wrong_barcode') return 'co_barcode';
  if (c === 'pack_mismatch' || c === 'similar_item') return 'co';
  if (c === 'damaged') return 'regional';
  return 'warehouse';
}
function rzLineRoutedHere(l, rep) { return rzLineRoute(l, rep) !== 'warehouse' && !l.warehouse_response && !l.store_response; }
function rzRespCat(l, rep) {
  if (!l || rzDirection(rep) !== 'interstore') return '';
  var c = String(l.difference_category || '');
  return RZ_WH_BY_CAT[c] ? c : '';
}
/* sdInterstoreTurn(l, rep).who — само „чий е ходът“ (текстът е за екрана). */
function rzTurnWho(l, rep, swaps) {
  if (!l || !rep || rep.direction !== 'interstore' || l.status === 'received' || rzIsLateReceive(l)) return null;
  if (rzLineRoutedHere(l, rep)) return rzLineRoute(l, rep) === 'regional' ? 'regional' : 'co';
  if (l.to_co_at) return 'co';
  if (rzLineHasOpenSwap(l, swaps)) return 'swap';
  var w = String(l.warehouse_response || ''), s = String(l.store_response || '');
  if (!w) return 'warehouse';
  if (w === 'will_send' && !s) return 'warehouse';
  if (w === 'sent' && !s) return 'store';
  if (w === 'sent_sap' && !s) return 'store';
  if (w === 'return') {
    if (!s) return 'store';
    if (s === 'sap_done') return 'warehouse';
    if (s === 'no_stock') return 'co';
  }
  if (w === 'send_back') {
    if (!s) return 'store';
    if (s === 'sent_back') return 'warehouse';
  }
  return null;
}
/* sdIsInterstoreStoreSide — обектът на бланката (свой или зачислен). */
function rzIsInterstoreStoreSide(u, l, rep) {
  if (!u || !rep) return false;
  var mine = rzAssigned(u) || [];
  return rzCanEditSD(u, l, rep) && !rzIsWarehouse(u) && (u.store_name === rep.store_name || mine.indexOf(rep.store_name) >= 0);
}
/* „Моят склад“: isLogisticsWarehouseUser() && rep.counterpart === store_name. */
function rzIsMyWarehouse(u, rep) { return rzIsWarehouse(u) && !!rep && rep.counterpart === u.store_name; }
/* Клетката на склада се рисува без бутони за насочен ред (sdRoutedCellHtml). */
function rzWhCellOpen(l, rep) { return !!l && !!rep && !rzLineRoutedHere(l, rep); }

/* ── D4: „ПУСНАТО В SAP“ / „НЯМА НАЛИЧНОСТ“ на обекта (sdSetStoreResponse) —
   бутоните в sdInterstoreConfirmButton, клон warehouse_response 'return'. */
function rzCanStoreResponse(u, l, rep, swaps) {
  if (!u || !l || !rep || rep.direction !== 'interstore' || !rzWhCellOpen(l, rep)) return false;
  if (l.status === 'received' || rzLineHasOpenSwap(l, swaps) || rzLineToCO(l)) return false;
  if (l.warehouse_response !== 'return') return false;
  return rzIsInterstoreStoreSide(u, l, rep);
}
/* sdNeedsZstr */
function rzNeedsZstr(l, rep) { return rzRespCat(l, rep) === 'excess'; }
function rzStoreResponsePatch(u, l, rep, val, comment, zstr, ctx) {
  var zNum = null;
  if (val === 'sap_done' && rzNeedsZstr(l, rep)) {
    zNum = String(zstr == null ? '' : zstr).trim();
    if (!zNum) return rzErr(400, 'Впиши номера на заявката');
  }
  var data = { store_response: val, store_response_by: rzActor(u), store_response_at: ctx.nowIso, zstr_number: zNum || null };
  if (val === 'no_stock') data.store_response_comment = String(comment || '').trim() || null;
  return { patch: data };
}

/* ── D5: „📄 ИЗПИСАНО КЪМ СКЛАДА“ (sdCanSentBack / submitStoreSentBack) ── */
function rzCanSentBack(u, l, rep, swaps) {
  if (!u || !l || !rep || rep.direction !== 'interstore' || l.status === 'received' || rzIsLateReceive(l)) return false;
  if (l.warehouse_response !== 'send_back' || rzLineToCO(l) || rzLineHasOpenSwap(l, swaps)) return false;
  return rzIsInterstoreStoreSide(u, l, rep);
}
function rzSentBackPatch(u, number, comment, ctx) {
  var num = String(number == null ? '' : number).trim();
  if (!num) return rzErr(400, 'Впиши номера на документа');
  var c = String(comment == null ? '' : comment).trim();
  return { patch: { store_response: 'sent_back', store_response_by: rzActor(u), store_response_at: ctx.nowIso,
    store_response_comment: c || null, return_order_number: num, zstr_number: null } };
}

/* ── D6: „📦 Получено междувременно“ (sdLateReceiveAllowed / submitStoreLateReceive) ── */
function rzLateReceiveAllowed(u, l, rep, swaps) {
  if (!l || !rep || rep.direction !== 'interstore') return false;
  if (l.difference_category !== 'undelivered' || l.status === 'received' || l.to_co_at) return false;
  if (rzLineHasOpenSwap(l, swaps)) return false;
  return rzIsInterstoreStoreSide(u, l, rep);
}
function rzLateReceiveMinDate(rep) {
  var s = String((rep && rep.doc_date) || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
/* f = {date, doc, note}; ctx = {nowIso, today (гггг-мм-дд по София), doneIso(d) → обяд на деня}. */
function rzLateReceivePatch(u, rep, f, ctx) {
  var d = String(f.date == null ? '' : f.date).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return rzErr(400, 'Изберете дата на получаване');
  if (d > ctx.today) return rzErr(400, 'Датата на получаване не може да е в бъдещето');
  var minD = rzLateReceiveMinDate(rep);
  if (minD && d < minD) return rzErr(400, 'Датата не може да е преди документа (' + rzFmtDate(minD) + ')');
  var doneAt = ctx.doneIso(d);
  if (!doneAt) return rzErr(400, 'Невалидна дата на получаване');
  var doc = String(f.doc == null ? '' : f.doc).trim(), note = String(f.note == null ? '' : f.note).trim();
  var by = rzActor(u);
  return { patch: { status: 'received', store_response: 'accepted', store_response_by: by, store_response_at: ctx.nowIso,
    store_response_comment: RZ_LATE_PREFIX + rzFmtDate(d) + (doc ? ' · док. ' + doc : '') + (note ? ' · ' + note : ''),
    completed_by: by, completed_at: doneAt } };
}

/* ── D7: потвърждение „✅ ПРИЕТО“ / „📄 ПРИЕТО В SAP“ (обектът) и „📬 Прието
   обратно“ (складът) — бутоните на sdInterstoreConfirmButton. Връща
   позволените стойности на `as`. ── */
function rzConfirmAs(u, l, rep, swaps) {
  if (!u || !l || !rep || rep.direction !== 'interstore' || !rzWhCellOpen(l, rep)) return [];
  if (l.status === 'received' || rzLineHasOpenSwap(l, swaps) || rzLineToCO(l)) return [];
  var w = l.warehouse_response, s = l.store_response;
  if (w === 'will_send') return [];
  var side = rzIsInterstoreStoreSide(u, l, rep), myWh = rzIsMyWarehouse(u, rep);
  if (w === 'sent') return side ? ['store'] : [];
  if (w === 'sent_sap') return side ? ['store_sap'] : [];
  if (w === 'return') return !side && myWh && s === 'sap_done' ? ['warehouse'] : [];
  if (w === 'send_back') return !side && myWh && s === 'sent_back' ? ['warehouse'] : [];
  return [];
}
function rzConfirmPatch(u, as, ctx) {
  var by = rzActor(u), at = ctx.nowIso;
  var data = { status: 'received', completed_by: by, completed_at: at };
  if (as === 'store' || as === 'store_sap') {
    data.store_response = as === 'store_sap' ? 'sap_accepted' : 'accepted';
    data.store_response_by = by; data.store_response_at = at;
  }
  return { patch: data };
}

/* ── D8: „✅ Взета / Върната / 📥 Заприходена …“ (sdMarkTaken) — бутонът в
   „Решени редове“: canEditSD(r) && sdRowAwaitsMark(r) && !sdStoreLockedMissing(r)
   && !sdReturnMarkElsewhere(r) (sdCanMarkTaken в браузъра), на ред от
   таблицата (с тип) и от заредените — обхватът assignedStores(). ── */
function rzCanMarkTaken(u, l, rep, returnLinked) {
  if (!u || !l || !l.type) return false;
  if (!rzCanEditSD(u, l, rep)) return false;
  if (RZ_CLOSED_STATUSES.indexOf(l.status) >= 0 || l.type === 'not_invoiced' || l.type === 'dispose') return false;
  if (l.type === 'missing' && !rzCanReviewDiff(u)) return false;
  if (l.type === 'return' && rzStoreHintsOn(u) && !!returnLinked) return false;
  var mine = rzAssigned(u);
  return !mine || mine.indexOf(l.store_name) >= 0;
}

/* ── D9: отговорът на склада (submitWarehouseResponse) — бутоните на
   diffWarehouseResolveButtons + „↩️ Върнете към склада“ от „Няма наличност“
   (sdSendBackBtnHtml). Връща позволените стойности. ── */
function rzCanStockFixed(u, l, rep, swaps) {
  if (!u || !l || !rep || rep.direction !== 'interstore' || l.status === 'received' || rzIsLateReceive(l)) return false;
  if (rzLineRoutedHere(l, rep) || rzLineHasOpenSwap(l, swaps)) return false;
  if (l.warehouse_response !== 'return' || l.store_response !== 'no_stock') return false;
  return rzIsMyWarehouse(u, rep);
}
/* Бутонът стои в sdInterstoreConfirmButton СЛЕД изхода за „предаден на ЦО“ —
   затова на сървъра и !rzLineToCO (sdCanStockFixed сам не го проверява). */
function rzStockFixedAllowed(u, l, rep, swaps) { return rzCanStockFixed(u, l, rep, swaps) && !rzLineToCO(l); }
function rzCanSendBackFromNoStock(u, l, rep, swaps) { return rzCanStockFixed(u, l, rep, swaps) && rzRespCat(l, rep) === 'excess'; }
function rzWhResponseValues(u, l, rep, swaps) {
  /* Само междускладов ред („Решение на ЛОГИСТИЧНИЯ СКЛАД … само за
     междускладови разлики“, коментарът над diffWarehouseResolveButtons). */
  if (!u || !l || !rep || rep.direction !== 'interstore' || !rzWhCellOpen(l, rep) || rzIsLateReceive(l)) return [];
  var out = [];
  var who = rzTurnWho(l, rep, swaps);
  if (rzIsMyWarehouse(u, rep) && l.status !== 'received' && who !== 'co') {
    var cat = rzRespCat(l, rep);
    out = (cat ? RZ_WH_BY_CAT[cat] : RZ_WH_PLAIN).slice();
  }
  if (out.indexOf('send_back') < 0 && rzCanSendBackFromNoStock(u, l, rep, swaps) && !rzLineToCO(l)) out.push('send_back');
  return out;
}
/* sdStoreResponseCompatible */
function rzSrCompatible(wr, sr) {
  if (wr === 'sent') return sr === 'accepted';
  if (wr === 'return') return sr === 'sap_done' || sr === 'no_stock';
  if (wr === 'sent_sap') return sr === 'sap_accepted';
  if (wr === 'send_back') return sr === 'sent_back';
  return false;
}
/* sdSendBackComment / sdStockFixedComment — fmtDM = sdFmtDayMonth (дд.мм по
   часа на обекта; сървърът го подава за Europe/Sofia). */
function rzSendBackComment(l, by, at, comment, fmtDM) {
  var line = '↩️ Върнете към склада по документ ' + fmtDM(at) + ' (' + by + ') — обектът беше отговорил „Няма наличност“' +
    (l.store_response_at ? ' ' + fmtDM(l.store_response_at) : '') +
    (String(l.store_response_comment || '').trim() ? ': ' + String(l.store_response_comment).trim() : '') +
    (comment ? ' · ' + comment : '');
  var prev = String(l.warehouse_comment || '').trim();
  return prev ? prev + '\n' + line : line;
}
function rzStockFixedComment(l, by, at, comment, fmtDM) {
  var line = '✅ Наличността е оправена ' + fmtDM(at) + ' (' + by + ') — обектът беше отговорил „Няма наличност“' +
    (l.store_response_at ? ' ' + fmtDM(l.store_response_at) : '') +
    (String(l.store_response_comment || '').trim() ? ': ' + String(l.store_response_comment).trim() : '') +
    (comment ? ' · ' + comment : '');
  var prev = String(l.warehouse_comment || '').trim();
  return prev ? prev + '\n' + line : line;
}
/* comment — суровата стойност на полето (браузърът не я реже, освен при „от
   Няма наличност“); ctx = {nowIso, fmtDM}. */
function rzWhResponsePatch(u, l, rep, swaps, val, comment, ctx) {
  var fromNs = val === 'send_back' && rzCanSendBackFromNoStock(u, l, rep, swaps);
  var data = { warehouse_response: val, warehouse_comment: comment == null ? '' : String(comment) };
  if (fromNs) data.warehouse_comment = rzSendBackComment(l, rzActor(u), ctx.nowIso, String(data.warehouse_comment || '').trim(), ctx.fmtDM);
  var resetSr = l.status !== 'received' && !rzIsLateReceive(l) && !!l.store_response && !rzSrCompatible(val, l.store_response);
  if (resetSr) { data.store_response = null; data.store_response_by = null; data.store_response_at = null; data.store_response_comment = null; data.zstr_number = null; }
  if (resetSr && l.store_response === 'sent_back') data.return_order_number = null;
  return { patch: data };
}

/* ── D10: „✅ Наличността е оправена“ (submitSDStockFixed) ── */
function rzStockFixedPatch(u, l, comment, ctx) {
  var c = String(comment == null ? '' : comment).trim();
  return { patch: { store_response: null, store_response_by: null, store_response_at: null, store_response_comment: null,
    zstr_number: null, warehouse_comment: rzStockFixedComment(l, rzActor(u), ctx.nowIso, c, ctx.fmtDM) } };
}

/* ── D11: „➡️ Към Контролинг“ (sdCanToCO / submitSDToCO) ── */
function rzCanToCO(u, l, rep, swaps) {
  if (!u || !l || !rep || rep.direction !== 'interstore' || l.to_co_at) return false;
  if (!rzIsMyWarehouse(u, rep)) return false;
  return rzTurnWho(l, rep, swaps) === 'warehouse';
}
function rzToCOPatch(u, comment, ctx) {
  var c = String(comment == null ? '' : comment).trim();
  if (!c) return rzErr(400, 'Впиши коментар — защо го предавате');
  return { patch: { to_co_at: ctx.nowIso, to_co_by: rzActor(u), to_co_comment: c } };
}

/* ── D23: обектът трие свой ред от прясна бланка (sdCanStoreDeleteLine) ──
   siblings — колко реда има бланката (вкл. този). */
function rzStoreDeleteLineOwner(u, l, rep, names) {
  if (!l || !rep || !u) return false;
  return rzCanEditSD(u, l, rep) && u.store_name === rep.store_name && rzIsStoreSubmitter(u, names, l.created_by, rep.store_name);
}
function rzCanStoreDeleteLine(u, l, rep, names, swaps, siblings) {
  if (!l || !rep || !u) return false;
  if (!(rzCanEditSD(u, l, rep) && !l.type && u.store_name === rep.store_name)) return false;
  if (!rzIsStoreSubmitter(u, names, l.created_by, rep.store_name)) return false;
  if (l.warehouse_response || l.store_response || l.status !== 'new') return false;
  if (rzLineTouchedByOthers(l)) return false;
  if (rzSwapsForLine(l, swaps).length) return false;
  if ((rep.direction || 'supplier') === 'supplier' && rep.email_sent_at) return false;
  if (rzBsStoreLocked(l, rep)) return false;
  if (siblings <= 1) return false;
  return true;
}

/* ── D24 (обектът): кой изобщо може да трие бланката — без състоянието ──
   (за 403 вместо 409; самото правило е rzStoreReportDeletable). */
function rzStoreReportOwner(u, rep, names) {
  if (!rep || !u || u.role === 'admin') return false;
  if (!rzCanEditSD(u) || rzIsCOViewer(u) || rzIsCOUser(u) || rzIsWarehouse(u)) return false;
  return u.store_name === rep.store_name && rzIsStoreSubmitter(u, names, rep.submitted_by, rep.store_name);
}
/* sdReportFileUrls: снимките на бланката + файловете на редовете, без повторения. */
function rzReportFileUrls(rep, lines) {
  var urls = [], seen = {};
  function add(u) { if (u && !seen[u]) { seen[u] = true; urls.push(u); } }
  function arrOf(v) {
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = []; } }
    return Array.isArray(v) ? v : [];
  }
  arrOf(rep && rep.photos).forEach(function (p) { if (p) add(p.url); });
  (lines || []).forEach(function (l) { arrOf(l.attachments).forEach(function (a) { if (a) add(a.url); }); });
  return urls;
}

/* ══ МО1а (сесия razliki-mo1a, 16.12.2026) — Разлики между обекти ══
   claude/razliki-mezhdu-obekti-dizajn.md т.8 + решенията на Тенчо 16.12.
   Браузърната страна — блокът sdBs* в stock-differences.js (МО1б); синхронът —
   tests/razliki-rules-sync.test.js, секция 7; сървърът — handler-mo1a.test.ts.
   Посоката 'between_stores': store_name = получателят (подава бланката),
   counterpart = изпращачът. Отговаря изпращачът (manager / sklad на
   counterpart — НЕ регионалният му, решение 4), потвърждава получателят
   (manager / sklad на store_name), ескалираното приключва регионален на един от
   двата обекта или група `controlling` (решение 2). */
var RZ_BS = 'between_stores';
/* „Друг артикул“ = два реда: липса + излишък (решение 1) — wrong_item не влиза. */
var RZ_BS_CATS = ['undelivered', 'excess', 'damaged'];
var RZ_BS_SENDER_BY_CAT = {
  undelivered: ['send_next', 'accept_by_doc', 'disagree'],   /* Изпращам със следващия превоз / Приемете по документ / Не съм съгласен */
  excess: ['return_next', 'keep', 'disagree'],                /* Върнете със следващия превоз / Задръжте го / Не съм съгласен */
  damaged: ['send_next', 'accept_by_doc', 'disagree']         /* Изпращам замяна … / Приемете, правя корекция в SAP / Не съм съгласен */
};
var RZ_BS_SENDER_VALUES = ['send_next', 'accept_by_doc', 'return_next', 'keep', 'disagree'];   /* = CHECK в razliki-mo1a-schema.sql */
var RZ_BS_CONFIRM_FOR = { accepted: ['send_next', 'return_next'], written_off: ['accept_by_doc', 'keep'] };
var RZ_BS_CONFIRM_VALUES = ['accepted', 'written_off'];                                       /* = CHECK */
var RZ_BS_STORE_ROLES = ['manager', 'sklad'];
var RZ_BS_CONTROLLING = 'controlling';                                                         /* users.notify_groups */
var RZ_BS_KEY = 'between_stores_stores';                                                       /* app_settings */

/* „Име1,Име2“ (като minus_stores) или масив → списък без празни. */
function rzListOf(v) {
  if (Array.isArray(v)) return v.map(function (s) { return String(s).trim(); }).filter(Boolean);
  if (typeof v !== 'string') return [];
  return v.replace(/^{|}$/g, '').split(',').map(function (s) { return s.trim().replace(/^"|"$/g, ''); }).filter(Boolean);
}
/* Обект, а не склад / ЦО; allStores — имената от stores. */
function rzBsIsStore(name, allStores) {
  return !!name && (allStores || []).indexOf(name) >= 0 && RZ_LOGISTICS_WAREHOUSES.indexOf(name) < 0 && !rzIsCentralOffice(name);
}
/* Подаване (получателят; офисът — за обект от обхвата си). null = позволено. */
function rzBsSubmitCheck(u, store, counterpart, keyStores, allStores) {
  if (rzIsWarehouse(u) || !rzCanSubmitDiff(u)) return { status: 403, msg: RZ_NO_RIGHTS };
  if (!store) return { status: 400, msg: 'Избери магазин' };
  var mine = rzAssigned(u);
  if (mine && mine.indexOf(store) < 0) return { status: 403, msg: 'Бланка се подава само за обект от твоя обхват (' + store + ')' };
  if (!rzBsIsStore(store, allStores)) return { status: 400, msg: 'Получателят трябва да е обект (не склад и не ЦО)' };
  if (rzListOf(keyStores).indexOf(store) < 0) return { status: 403, msg: '„Между обекти“ още не е пуснато за ' + store };
  if (!counterpart) return { status: 400, msg: 'Избери обект изпращач' };
  if (counterpart === store) return { status: 400, msg: 'Изпращачът и получателят са един и същ обект' };
  if (!rzBsIsStore(counterpart, allStores)) return { status: 400, msg: 'Изпращачът трябва да е обект (не склад и не ЦО)' };
  return null;
}
/* Категорията на ред от бланката. null = позволено. */
function rzBsLineCheck(cat) {
  if (cat === 'wrong_item') return { status: 400, msg: '„Друг артикул“ се подава като два реда: липса на поръчания и излишък на дошлия' };
  if (RZ_BS_CATS.indexOf(cat) < 0) return { status: 400, msg: 'Избери вид на разликата: липса, излишък или повредено' };
  return null;
}
/* МО1в (17.12.2026, сесия razliki-mo1v-prehvarlen): прехвърлен товар
   (transfer_cargo.prev_cargo_id) — за разликата отговаря обектът, откъдето е
   ТРЪГНАЛ товарът: изпращачът на първото звено на веригата (решение на Тенчо
   17.12), не обектът на прехвърлянето. = tfDiffOrigin в transfers.js. */
var RZ_BS_CHAIN_MAX = 10;   /* най-много прехвърляния назад (= TF_DIFF_CHAIN_MAX) */
var RZ_BS_CHAIN_MISSING = 'Звено от веригата на прехвърления товар липсва в Трансфери — разликата не може да се върже към товара';
/* Изпращачът на товар: дотоварилият го обект, иначе създателят на превоза (= tfCargoSender). */
function rzBsCargoSender(cargo, transfer) { return (cargo && cargo.loaded_at_store) || (transfer && transfer.from_store) || null; }
/* chain — товарите, прочетени досега, от последния (получения) към първия.
   {next: id} — дочети го; {done: true} — последният в chain е първото звено;
   {error} — кръг или повече от RZ_BS_CHAIN_MAX прехвърляния (409). */
function rzBsChainNext(chain) {
  var last = chain && chain.length ? chain[chain.length - 1] : null;
  var prev = last && last.prev_cargo_id ? String(last.prev_cargo_id) : '';
  if (!prev) return { done: true };
  for (var i = 0; i < chain.length; i++) {
    if (String(chain[i].id) === prev) return rzErr(409, 'Веригата на прехвърления товар се затваря в кръг — разликата не може да се върже към товара');
  }
  if (chain.length > RZ_BS_CHAIN_MAX) return rzErr(409, 'Веригата на прехвърления товар е по-дълга от ' + RZ_BS_CHAIN_MAX + ' прехвърляния — разликата не може да се върже към товара');
  return { next: prev };
}
/* Товарът от Трансфери (по избор). cargo / transfer — прочетени от сървъра
   (null = няма такъв). origin — само при прехвърлен товар: {cargo, transfer}
   на първото звено или {error} от дочитането на веригата. Получателят и
   записаните transfer_id / transfer_cargo_id са по ПОСЛЕДНИЯ товар.
   Връща {transfer_id, transfer_cargo_id} или {error}. */
function rzBsTransferCheck(store, counterpart, transferId, cargoId, cargo, transfer, origin, allStores) {
  if (cargoId) {
    if (!cargo) return rzErr(400, 'Товарът не е намерен в Трансфери');
    if (transferId && String(transferId) !== String(cargo.transfer_id)) return rzErr(400, 'Товарът не е от този превоз');
    if (!transfer) return rzErr(400, 'Превозът не е намерен в Трансфери');
    if (cargo.recipient_store !== store) return rzErr(400, 'Товарът не е за ' + store);
    if (cargo.prev_cargo_id) {
      if (origin && origin.error) return origin;
      if (!origin || !origin.cargo || !origin.transfer) return rzErr(409, RZ_BS_CHAIN_MISSING);
      var first = rzBsCargoSender(origin.cargo, origin.transfer);
      if (!rzBsIsStore(first, allStores)) return rzErr(400, 'Прехвърленият товар е тръгнал от ' + (first || '—') + ' — не е обект (склад / ЦО)');
      if (first !== counterpart) return rzErr(400, 'Прехвърленият товар е тръгнал от ' + first + ' — изпращачът е ' + first + ', не ' + counterpart);
      return { transfer_id: String(cargo.transfer_id), transfer_cargo_id: String(cargoId) };
    }
    var sender = cargo.loaded_at_store || transfer.from_store;
    if (sender !== counterpart) return rzErr(400, 'Изпращачът на товара е ' + (sender || '—') + ', не ' + counterpart);
    return { transfer_id: String(cargo.transfer_id), transfer_cargo_id: String(cargoId) };
  }
  if (transferId) {
    if (!transfer) return rzErr(400, 'Превозът не е намерен в Трансфери');
    return { transfer_id: String(transferId), transfer_cargo_id: null };
  }
  return { transfer_id: null, transfer_cargo_id: null };
}
/* МО1б: след отговора на изпращача (или ескалация / затваряне) обектът-
   получател не коригира (D3) и не трие ред (D23) / бланка (D24) — = sdBsLocked /
   sdBsStoreLocked в stock-differences.js. Офисът не минава оттук. */
var RZ_BS_LOCKED_MSG = 'Изпращачът вече е отговорил — редът не се коригира и не се трие';
function rzBsLocked(l) { return !!l && (!!l.sender_response || !!l.escalated_at || l.status === 'received'); }
function rzBsStoreLocked(l, rep) { return !!rep && rzDirection(rep) === RZ_BS && rzBsLocked(l); }
function rzBsStoreSide(u, store) { return !!u && !!store && RZ_BS_STORE_ROLES.indexOf(u.role) >= 0 && u.store_name === store; }
function rzBsIsSender(u, rep) { return !!rep && rzDirection(rep) === RZ_BS && rzBsStoreSide(u, rep.counterpart); }
function rzBsIsReceiver(u, rep) { return !!rep && rzDirection(rep) === RZ_BS && rzBsStoreSide(u, rep.store_name); }
/* Отговор на изпращача — позволените стойности ([] = няма бутони). */
function rzBsSenderValues(u, l, rep) {
  if (!l || !rzBsIsSender(u, rep)) return [];
  if (l.status === 'received' || l.sender_response || l.escalated_at) return [];
  return (RZ_BS_SENDER_BY_CAT[String(l.difference_category || '')] || []).slice();
}
function rzBsSenderPatch(u, val, comment, ctx) {
  var c = String(comment == null ? '' : comment).trim();
  if (val === 'disagree' && !c) return rzErr(400, 'Впиши защо не си съгласен');
  var data = { sender_response: val, sender_response_by: rzActor(u), sender_response_at: ctx.nowIso, sender_response_comment: c || null };
  /* „Не съм съгласен“ ескалира веднага (т.5) — не чака срока. */
  if (val === 'disagree') { data.escalated_at = ctx.nowIso; data.escalation_reason = 'disagree'; }
  return { patch: data };
}
/* Потвърждение на получателя — позволените стойности. */
function rzBsConfirmValues(u, l, rep) {
  if (!l || !rzBsIsReceiver(u, rep)) return [];
  if (l.status === 'received' || l.escalated_at || l.receiver_confirm) return [];
  var s = String(l.sender_response || '');
  if (!s || s === 'disagree') return [];
  return RZ_BS_CONFIRM_VALUES.filter(function (k) { return RZ_BS_CONFIRM_FOR[k].indexOf(s) >= 0; });
}
function rzBsConfirmPatch(u, val, ctx) {
  var by = rzActor(u);
  return { patch: { status: 'received', receiver_confirm: val, receiver_confirm_by: by, receiver_confirm_at: ctx.nowIso,
    completed_by: by, completed_at: ctx.nowIso } };
}
/* Кой приключва ескалиран ред: група controlling или регионален
   (is_regional) на получателя или на изпращача (решения 2–4). */
function rzBsIsCloser(u, rep) {
  if (!u || !rep || rzDirection(rep) !== RZ_BS) return false;
  if (rzListOf(u.notify_groups).indexOf(RZ_BS_CONTROLLING) >= 0) return true;
  if (u.is_regional !== true) return false;
  var mine = rzListOf(u.assigned_stores);
  return mine.indexOf(rep.store_name) >= 0 || mine.indexOf(rep.counterpart) >= 0;
}
function rzBsClosePatch(u, comment, ctx) {
  var c = String(comment == null ? '' : comment).trim();
  if (!c) return rzErr(400, 'Впиши как е приключено');
  var by = rzActor(u);
  return { patch: { status: 'received', completed_by: by, completed_at: ctx.nowIso, resolution_comment: c, resolved_by: by, resolved_at: ctx.nowIso } };
}

/* ══ Р3а (сесия razliki-r3, 17.12.2026) — действията на офиса ══
   claude/spravochnici-razliki-dizajn.md т.1.2 (D12–D14, D16, D17) и решенията
   на Тенчо 17.12 (D13 — цялостно; „↩️ Добави в За връщане“ — през API).
   Копия 1:1 на браузърните функции (името на копието — в коментара); там,
   където браузърът не проверява вътре, стои правилото на бутона. Синхронът —
   tests/razliki-rules-sync.test.js, секция 9. */
var RZ_EMAIL_SENDER = 'c.teneva@temax.bg';                                    /* = canSendDiffEmail */
var RZ_QTY_MAX = 99999;                                                       /* = DIFF_QTY_MAX */
var RZ_CO_GROUP = 'razliki_co';
var RZ_BARCODE_GROUP = 'razliki_barcode';
var RZ_RETURN_DONE_MSG = 'Връщането вече е изпълнено — решението не може да се смени';   /* = sdSyncReturnOnTypeChange */
var RZ_DOCNUM_MSG = 'Количеството прилича на номер на документ — коригирай го през ✏️ преди решение';  /* = resolveDiffLine */

/* canSendDiffEmail */
function rzCanSendDiffEmail(u) {
  if (!u) return false;
  if (String(u.email || '').toLowerCase() === RZ_EMAIL_SENDER) return true;
  return u.role === 'admin';
}
/* sdStoreLockedMissing */
function rzStoreLockedMissing(u, line) { return !!line && line.type === 'missing' && !rzCanReviewDiff(u); }
/* sdIsCOCloser — групата от users.notify_groups (sdMe.groups). */
function rzIsCOCloser(u) {
  if (!u || rzIsWarehouse(u)) return false;
  return rzListOf(u.notify_groups).indexOf(RZ_CO_GROUP) >= 0;
}
/* sdCanCloseRouted — sdMe.is_regional / sdMe.stores (assigned_stores) / sdMe.groups. */
function rzCanCloseRouted(u, l, rep) {
  if (!u || !l || !rep || l.status === 'received' || !rzLineRoutedHere(l, rep)) return false;
  if (rzIsCOCloser(u)) return true;
  if (rzIsWarehouse(u)) return false;
  var route = rzLineRoute(l, rep);
  if (route === 'regional') return u.is_regional === true && rzListOf(u.assigned_stores).indexOf(rep.store_name) >= 0;
  if (route === 'co_barcode') return rzListOf(u.notify_groups).indexOf(RZ_BARCODE_GROUP) >= 0;
  return false;
}
/* ── D12: sdCanCloseInterstore (бутонът „✅ Приключи (от свое име)“ и
   отметката в „🏷️ Проблемни артикули“ — едно правило). ── */
function rzCanCloseInterstore(u, l, rep, swaps) {
  if (!u || !l || !rep || rep.direction !== 'interstore' || l.status === 'received') return false;
  if (rzLineRoutedHere(l, rep)) return rzCanCloseRouted(u, l, rep);
  if (rzLineHasOpenSwap(l, swaps)) return false;
  return rzIsCOCloser(u);
}
/* submitSDRouteClose (коментарът е задължителен) + sdRouteCloseApply (данните). */
function rzRouteClosePatch(u, comment, ctx) {
  var c = String(comment == null ? '' : comment).trim();
  if (!c) return rzErr(400, 'Впиши коментар — какво е направено');
  return { patch: { status: 'received', completed_by: rzActor(u), completed_at: ctx.nowIso, resolution_comment: c } };
}

/* ── D13: решение по ред (resolveDiffLine) ── */
/* sdBlankQty */
function rzBlankQty(v) { return v === null || v === undefined || String(v).trim() === ''; }
/* diffQtyLooksLikeDocNum */
function rzQtyLooksLikeDocNum(v) {
  if (rzBlankQty(v)) return false;
  var n = parseFloat(v);
  return !isNaN(n) && n > RZ_QTY_MAX;
}
/* diffResolvedQty */
function rzResolvedQty(line, type) {
  if (!line) return null;
  if (type !== 'missing' && type !== 'return') return null;
  var baseRaw = rzBlankQty(line.quantity_supplier_doc) ? line.quantity : line.quantity_supplier_doc;
  if (rzBlankQty(baseRaw) || rzBlankQty(line.quantity_received)) return null;
  var base = parseFloat(baseRaw), rec = parseFloat(line.quantity_received);
  if (isNaN(base) || isNaN(rec)) return null;
  var q = (type === 'missing') ? (base - rec) : (rec - base);
  q = Math.round(q * 1000) / 1000;
  return q > 0 ? q : null;
}
/* Бутоните на diffLineResolveButtons: колоната се показва само извън
   междускладова / „Между обекти“ (repShowResolve); при Сторна — само
   „Сторнирано“; „Не са фактурирани“ и „Изхвърлете“ — само при доставчик. */
function rzResolveTypes(rep) {
  var d = rzDirection(rep);
  if (d === 'supplier') return ['writein', 'return', 'missing', 'not_invoiced', 'dispose'];
  if (d === 'wrong_receipt') return ['storno'];
  return [];
}
function rzCanResolve(u, l, rep) { return !!l && rzCanReviewDiff(u) && rzResolveTypes(rep).length > 0; }
/* Тялото на PATCH-а на resolveDiffLine (без локалните toast-ове). */
function rzResolvePatch(u, line, type, ctx) {
  if (rzQtyLooksLikeDocNum(line.quantity) || rzQtyLooksLikeDocNum(line.quantity_received)) return rzErr(400, RZ_DOCNUM_MSG);
  var by = rzActor(u);
  var payload = { type: type, status: 'pending', resolved_by: by, resolved_at: ctx.nowIso };
  /* 'dispose' („🗑️ Изхвърлете“, 30.12.2026) — като сторното: приключен с
     решението, обектът няма ход. Смяна ОТ него отваря реда наново — следата
     „кой / кога е приключил“ е била на самото решение и се маха. */
  if (type === 'storno' || type === 'dispose') { payload.status = 'taken'; payload.completed_by = by; payload.completed_at = ctx.nowIso; }
  else if (line.type === 'dispose') { payload.completed_by = null; payload.completed_at = null; }
  if (type === 'missing' || type === 'return') {
    var q = rzResolvedQty(line, type);
    if (q !== null) payload.quantity = q;
  }
  return { patch: payload };
}
/* srConfirmedActor (stock-returns.js) */
function rzConfirmedActor(u, storeName) {
  var me = u || {};
  var mine = me.store_name && storeName && String(me.store_name) === String(storeName);
  return mine ? ('store:' + storeName) : ('office:' + (me.display_name || me.email || '?'));
}
/* autoCreateReturnFromDiff — редът в „За връщане“; line е редът СЛЕД решението
   (количеството вече е реалната разлика); ctx = {nowIso, today (гггг-мм-дд по София)}. */
function rzReturnRow(u, line, rep, ctx) {
  var data = {
    store_name: line.store_name,
    supplier: line.supplier,
    product_name: line.material_name,
    sap_code: line.material_code,
    quantity: line.quantity,
    order_number: line.order_number || null,
    purchase_order: (line.report_id && rzDirection(rep) === 'interstore') ? null : (line.return_order_number || null),
    reason: 'Излишък от разлика' + (line.supplier ? ' — ' + line.supplier : ''),
    status: 'pending',
    source: 'diff',
    diff_line_id: line.id,
    created_by: rzActor(u)
  };
  var actor = rzConfirmedActor(u, line.store_name);
  if (actor.indexOf('store:') === 0) {
    data.confirmed_date = ctx.today;
    data.confirmed_by = actor;
    data.confirmed_at = ctx.nowIso;
  }
  return data;
}
/* autoCreateReturnFromDiff се вика от ДВА пътя: „↩️ Добави в За връщане“
   (sdAddMissingReturn — само canReviewDiff) и записа на реда през модала
   (submitSD, D2 — който е могъл да запише ред тип „Връщане“: canEditSD в
   обхвата си, вкл. обектът по свой ред). Правото е обединението им. */
function rzCanAddReturn(u, l, rep) {
  if (!l || l.type !== 'return') return false;
  if (rzCanReviewDiff(u)) return true;
  if (!rzCanEditSD(u, l, rep)) return false;
  var mine = rzAssigned(u);
  return !mine || mine.indexOf(l.store_name) >= 0;
}

/* ── D14: кредитното известие (sdToggleCreditNote) — бутонът е само при тип
   „Липса“: canEditSD(r) && !sdStoreLockedMissing(r). ── */
function rzCanCreditNote(u, l, rep) {
  return !!l && l.type === 'missing' && rzCanEditSD(u, l, rep) && !rzStoreLockedMissing(u, l);
}

/* ── D16: „✓ Без имейл“ — canSendDiffEmail() && rep.reviewed && rep.email_pending ── */
function rzCanSkipDiffEmail(u, rep) { return !!rep && rzCanSendDiffEmail(u) && !!rep.reviewed && !!rep.email_pending; }
/* ── D17: имейлът е пратен — бутонът „✉️“ (не при Сторна и „Между обекти“) ── */
function rzCanMarkDiffEmail(u, rep) {
  if (!rep || !rzCanSendDiffEmail(u)) return false;
  var d = rzDirection(rep);
  return d !== 'wrong_receipt' && d !== RZ_BS;
}

/* ══ Р3б (сесия razliki-r3b, 18.12.2026) — D15, D22, D24-admin ══
   Синхронът — tests/razliki-rules-sync.test.js, секция 10. D22 (✕ на ред) е
   rzCanReviewDiff — бутонът е isAdmin && !isLogisticsWarehouseUser(). */
/* DIFF_CATEGORIES по посока (c[2]), без „Входяща за палет“ — openSDMoveModal / submitSDMove. */
var RZ_MOVE_CATS = {
  supplier: ['undelivered', 'excess', 'wrong_item', 'damaged', 'wrong_barcode'],
  wrong_receipt: ['unbilled_received', 'billed_not_received']
};
var RZ_MOVE_TYPED_MSG = 'Бланката има решен ред — първо върни типа, после смени посоката';        /* = submitSDMove */
var RZ_MOVE_RETURN_MSG = 'Бланката има запис в „За връщане" — посоката не може да се смени';      /* = submitSDMove */
var RZ_MOVE_ORDER_MSG = 'Поръчка №: впиши номер на поръчка 41… или 43…, не входяща доставка';     /* = submitSDMove */
/* sdMoveTarget */
function rzMoveTarget(rep) {
  var d = (rep && rep.direction) || 'supplier';
  return d === 'supplier' ? 'wrong_receipt' : (d === 'wrong_receipt' ? 'supplier' : null);
}
/* sdCanMoveReport — lines = редовете на бланката (в браузъра — sdData). */
function rzCanMoveReport(u, rep, lines) {
  if (!rzCanReviewDiff(u) || !rep || !rzMoveTarget(rep)) return false;
  return !(lines || []).some(function (l) { return l.report_id === rep.id && !!l.type; });
}
/* Изборът в select-а на модала: категория на посоката, не pallet_inbound. */
function rzMoveCatOk(target, v) {
  return typeof v === 'string' && (RZ_MOVE_CATS[target] || []).indexOf(v) >= 0;
}
/* diffOrderNumValid */
function rzOrderNumValid(v) { return /^4[13]\d{8}$/.test(String(v == null ? '' : v).trim()); }
/* sdCanDeleteReport — само роля admin. */
function rzCanDeleteReport(u) { return !!u && u.role === 'admin'; }

/* ══ Р4 (сесия razliki-r4, 18.12.2026) — размените между обекти (D25–D29) ══
   Копие 1:1 на stock-differences.js: sdLineDelta, sdLineSwapQty, sdSwapRemainder,
   sdSwapLinkState, sdSwapLinkInfo, sdIsSwapStoreSide, „mine“ в sdSwapPanel,
   sdCloseSwapLineFate и телата на submitSwapLink / submitSwapSent /
   sdReceiveSwap / sdCloseSwap (markLine, reopenLine). Разликата: размените
   идват като аргумент (swaps — всички размени по двата реда), не от sdSwaps.
   Затягане спрямо браузъра (бутонът го няма, функцията не проверяваше):
   свързването — само „моят склад“ (counterpart на двете бланки), двете
   бланки междускладови, различни обекти, един и същ код, излишък → липса
   (sdSwapCandidates / sdSwapBadge). */
var RZ_SWAP_KINDS = ['doc', 'physical'];                                  /* = SD_SWAP_KIND */
var RZ_SWAP_TRANSPORT = ['van', 'truck'];                                 /* = SD_SWAP_TRANSPORT */
var RZ_SWAP_CODE_MSG = 'Различен код на материала — не е размяна';
var RZ_SWAP_DIR_MSG = 'Размяна — само между междускладови редове';
var RZ_SWAP_SAME_MSG = 'Същият обект — не е размяна';
var RZ_SWAP_PAIR_MSG = 'Размяна — само излишък към липса';
var RZ_SWAP_QTY_MSG = 'Въведете количество, по-голямо от 0';             /* = submitSwapLink */
var RZ_SWAP_MODE_MSG = 'Изберете превоз — бус или камион';               /* = submitSwapSent */
var RZ_SWAP_SAP_MSG = 'Въведете SAP номер на документа';                 /* = submitSwapSent */
/* SD_WH_BY_CAT / WH_RESPONSE_LABELS — само за текста „предишен отговор“ при
   приключване с остатък (reopenLine). */
var RZ_WH_LABELS_BY_CAT = {
  undelivered: { sent: '📤 Изпратено', will_send: '⏳ Ще се изпрати със следващ транспорт', 'return': '📄 Приемете по документи, пускам нова заявка' },
  excess: { 'return': '📝 Пуснете заявка ZSTR тип 4', sent_sap: '📄 Изписано по система', send_back: '↩️ Върнете към склада по документ' }
};
var RZ_WH_LABELS = { sent: '📤 Изпратено', sent_sap: '📄 Изпратено по система', will_send: '⏳ Ще се изпрати', 'return': '↩️ Обратно движение', send_back: '↩️ Върнете към склада по документ' };
/* sdWhResponseLabel(l, rep) — sdRespCat по бланката. */
function rzWhResponseLabel(l, rep) {
  var val = l ? l.warehouse_response : null;
  if (!val) return '';
  var c = '';
  if (l && rep && rep.direction === 'interstore') {
    var k = String(l.difference_category || '');
    c = RZ_WH_LABELS_BY_CAT[k] ? k : '';
  }
  if (c && RZ_WH_LABELS_BY_CAT[c][val]) return RZ_WH_LABELS_BY_CAT[c][val];
  return RZ_WH_LABELS[val] || val;
}
/* sdHtmlText — текстът без тагове, интервалите — един. */
function rzPlainText(html) { return String(html || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); }
/* sdSentBackDocText */
function rzSentBackDocText(l) {
  var n = l ? String(l.return_order_number || '').trim() : '';
  return n ? '· документ № ' + n : '';
}
/* sdLineDelta */
function rzLineDelta(line) {
  var num = function (v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  };
  var doc = num(line && line.quantity), real = num(line && line.quantity_received);
  var suspect = (doc !== null && doc > 100000) || (real !== null && real > 100000);
  if (doc !== null && real !== null) {
    return { excess: Math.max(0, real - doc), shortage: Math.max(0, doc - real), suspect: suspect };
  }
  var one = doc !== null ? doc : real;
  return { excess: one, shortage: one, suspect: suspect };
}
/* sdLineSwapQty */
function rzLineSwapQty(line, swaps) {
  if (!line) return null;
  var d = rzLineDelta(line);
  var isEx = line.difference_category === 'excess';
  if (!isEx && line.difference_category !== 'undelivered') {
    var id = String(line.id);
    isEx = rzSwapsForLine(line, swaps).some(function (s) { return String(s.from_line_id) === id; });
  }
  return isEx ? d.excess : d.shortage;
}
/* sdSwapRemainder — swaps: всички размени (филтрират се по реда). */
function rzSwapRemainder(line, swaps) {
  var list = rzSwapsForLine(line, swaps);
  var r3 = function (n) { return Math.round(n * 1000) / 1000; };
  var swapped = r3(list.reduce(function (sum, s) { return sum + (Number(s.qty) || 0); }, 0));
  var diff = rzLineSwapQty(line, swaps);
  return { diff: diff, swapped: swapped, left: diff === null ? null : Math.max(0, r3(diff - swapped)),
           open: list.some(function (s) { return s.status !== 'closed'; }) };
}
/* sdSwapLinkState: 'new' | 'retry' | null */
function rzSwapLinkState(ex, sh, swaps) {
  if (!ex || !sh || ex.status === 'received' || sh.status === 'received') return null;
  var open = (swaps || []).filter(function (s) { return s.status !== 'closed' && String(s.to_line_id) === String(sh.id); });
  if (!open.length) return 'new';
  var pair = open.filter(function (s) { return String(s.from_line_id) === String(ex.id); })[0];
  if (pair && String(sh.swap_id || '') !== String(pair.id)) return 'retry';
  return null;
}
/* Двойката при 'retry' (openSwapLinkModal). */
function rzSwapLinkPair(ex, sh, swaps) {
  return (swaps || []).filter(function (s) {
    return s.status !== 'closed' && String(s.from_line_id) === String(ex.id) && String(s.to_line_id) === String(sh.id);
  })[0] || null;
}
/* sdSwapLinkInfo */
function rzSwapLinkInfo(ex, sh, swaps) {
  var dEx = rzLineDelta(ex), dSh = rzLineDelta(sh);
  var rEx = rzSwapRemainder(ex, swaps), rSh = rzSwapRemainder(sh, swaps);
  var available = rEx.left === null ? 0 : rEx.left;
  return { excess: dEx.excess, shortage: rSh.left, shortageFull: dSh.shortage,
           swapped: rEx.swapped, shSwapped: rSh.swapped, available: available,
           suspect: dEx.suspect || dSh.suspect };
}
/* norm в sdSwapCandidates */
function rzSwapCode(code) { return String(code == null ? '' : code).trim().replace(/^0+/, ''); }
/* Може ли u да свърже ex → sh: null или {status, msg}. Правото — „моят
   склад“ на двете бланки (бутонът стои само в склада, а складът вижда само
   своите бланки); после — какво е двойката (sdSwapCandidates); после —
   състоянието (sdSwapLinkState). */
function rzSwapLinkCheck(u, ex, sh, repEx, repSh, swaps) {
  if (!rzIsMyWarehouse(u, repEx) || !rzIsMyWarehouse(u, repSh)) return { status: 403, msg: RZ_NO_RIGHTS };
  if (repEx.direction !== 'interstore' || repSh.direction !== 'interstore') return { status: 400, msg: RZ_SWAP_DIR_MSG };
  if (String(ex.id) === String(sh.id) || ex.store_name === sh.store_name) return { status: 400, msg: RZ_SWAP_SAME_MSG };
  var code = rzSwapCode(ex.material_code);
  if (!code || code !== rzSwapCode(sh.material_code)) return { status: 400, msg: RZ_SWAP_CODE_MSG };
  /* c.opposite в sdSwapCandidates + ex = редът с „excess“ в sdSwapBadge. */
  if (ex.difference_category !== 'excess' || sh.difference_category !== 'undelivered') return { status: 400, msg: RZ_SWAP_PAIR_MSG };
  if (!rzSwapLinkState(ex, sh, swaps)) return { status: 409, msg: 'Редът вече е променен — списъкът е опреснен' };
  return null;
}
/* Редът на новата размяна (submitSwapLink): {row} или {error}. f = {qty, kind, note}. */
function rzSwapLinkRow(u, ex, sh, swaps, f) {
  var info = rzSwapLinkInfo(ex, sh, swaps);
  var qty = Number(f.qty);
  if (!(qty > 0)) return rzErr(400, RZ_SWAP_QTY_MSG);
  if (qty > info.available) return rzErr(400, 'Количеството е над наличното за размяна (' + info.available + ')');
  if (info.shortage !== null && qty > info.shortage) return rzErr(400, 'Количеството е над липсата (' + info.shortage + ')');
  var kind = f.kind === 'physical' ? 'physical' : 'doc';
  var note = String(f.note == null ? '' : f.note).trim();
  return { row: {
    from_line_id: ex.id, to_line_id: sh.id,
    from_store: ex.store_name, to_store: sh.store_name,
    warehouse: u.store_name,
    material_code: ex.material_code || sh.material_code || null,
    material_name: ex.material_name || sh.material_name || null,
    qty: qty, kind: kind, note: note || null,
    created_by: rzActor(u), status: 'linked'
  } };
}
/* sdIsSwapStoreSide */
function rzIsSwapStoreSide(u, s, side) {
  if (!s || !u) return false;
  if (rzIsWarehouse(u) || !rzCanSubmitDiff(u)) return false;
  var store = side === 'from' ? s.from_store : s.to_store;
  if (!store) return false;
  var mine = rzAssigned(u) || [];
  return u.store_name === store || mine.indexOf(store) >= 0;
}
/* „mine“ в sdSwapPanel — складът на размяната („✖ Развържи“, „🏁 Приключи“). */
function rzIsSwapWarehouse(u, s) { return rzIsWarehouse(u) && !!s && s.warehouse === u.store_name; }
/* submitSwapSent: {patch} или {error}. f = {sap, mode, date, note};
   ctx = {nowIso, today, noonIso(d) → '' при невалиден ден}. */
function rzSwapSentPatch(u, s, f, ctx) {
  var isPhys = s.kind === 'physical';
  var sap = String(f.sap == null ? '' : f.sap).trim();
  var mode = null;
  if (isPhys) {
    mode = f.mode || null;
    if (!mode) return rzErr(400, RZ_SWAP_MODE_MSG);
    if (RZ_SWAP_TRANSPORT.indexOf(mode) < 0) return rzErr(400, 'Невалиден превоз');
  }
  if (!sap) return rzErr(400, RZ_SWAP_SAP_MSG);
  var sentAt;
  if (isPhys) {
    var d = String(f.date == null ? '' : f.date).trim() || ctx.today;
    sentAt = ctx.noonIso(d) || ctx.nowIso;
  } else {
    sentAt = ctx.nowIso;
  }
  var body = { status: 'sent', sap_doc_num: sap, sent_by: rzActor(u), sent_at: sentAt };
  if (isPhys) body.transport_mode = mode;
  var txt = String(f.note == null ? '' : f.note).trim();
  if (txt) body.note = s.note ? (s.note + ' · ' + txt) : txt;
  return { patch: body };
}
/* sdReceiveSwap */
function rzSwapReceivePatch(u, ctx) { return { status: 'received', received_by: rzActor(u), received_at: ctx.nowIso }; }
/* sdCloseSwapLineFate — swaps: всички размени (вкл. s). */
function rzCloseSwapLineFate(s, l, id, swaps) {
  var mine = function (x) { return String(x.id) !== String(s.id) && x.status !== 'closed'; };
  if (!l) {
    var gid = String(id), gOpen = (swaps || []).some(function (x) { return mine(x) && (String(x.from_line_id) === gid || String(x.to_line_id) === gid); });
    return { fate: gOpen ? 'wait' : 'gone', left: null };
  }
  var list = rzSwapsForLine(l, swaps);
  var otherOpen = list.some(mine);
  var r = rzSwapRemainder(l, swaps);
  if (r.left !== null && r.left > 0) return { fate: 'open', left: r.left, swapped: r.swapped, diff: r.diff };
  return { fate: otherOpen ? 'wait' : 'close', left: 0 };
}
/* Какво пише sdCloseSwap по ЕДИН ред: patch или null ('wait').
   markLine — 'close' / 'gone'; reopenLine — 'open' (решение 02.12.2026). */
function rzCloseSwapLinePatch(u, l, rep, f, at, fmtDM) {
  if (f.fate === 'wait') return null;
  if (f.fate !== 'open') return { status: 'received', completed_by: rzActor(u), completed_at: at };
  var prev = l && l.warehouse_response ? rzWhResponseLabel(l, rep) : '';
  var sentBack = !!l && l.store_response === 'sent_back';
  var note = '🔁 ' + fmtDM(at) + ': размяната покрива ' + f.swapped + ' от ' + f.diff + ', остават ' + f.left +
    (prev ? ' · предишен отговор: ' + rzPlainText(prev) : '') +
    (sentBack ? ' · обектът беше изписал към склада' + (rzSentBackDocText(l) ? ' ' + rzSentBackDocText(l) : '') : '');
  var old = l && l.warehouse_comment ? String(l.warehouse_comment).trim() : '';
  var body = { warehouse_response: null, warehouse_comment: old ? old + '\n' + note : note };
  if (sentBack) { body.store_response = null; body.store_response_by = null; body.store_response_at = null; body.store_response_comment = null; body.return_order_number = null; }
  return body;
}

export {
  RZ_SWAP_KINDS, RZ_SWAP_TRANSPORT, RZ_SWAP_CODE_MSG, RZ_SWAP_DIR_MSG, RZ_SWAP_SAME_MSG, RZ_SWAP_PAIR_MSG, RZ_SWAP_QTY_MSG, RZ_SWAP_MODE_MSG, RZ_SWAP_SAP_MSG,
  RZ_WH_LABELS_BY_CAT, RZ_WH_LABELS, rzWhResponseLabel, rzPlainText, rzSentBackDocText,
  rzLineDelta, rzLineSwapQty, rzSwapRemainder, rzSwapLinkState, rzSwapLinkPair, rzSwapLinkInfo, rzSwapCode, rzSwapLinkCheck,
  rzSwapLinkRow, rzIsSwapStoreSide, rzIsSwapWarehouse, rzSwapSentPatch, rzSwapReceivePatch, rzCloseSwapLineFate, rzCloseSwapLinePatch,
  RZ_MOVE_CATS, RZ_MOVE_TYPED_MSG, RZ_MOVE_RETURN_MSG, RZ_MOVE_ORDER_MSG,
  rzMoveTarget, rzCanMoveReport, rzMoveCatOk, rzOrderNumValid, rzCanDeleteReport,
  RZ_EMAIL_SENDER, RZ_QTY_MAX, RZ_CO_GROUP, RZ_BARCODE_GROUP, RZ_RETURN_DONE_MSG, RZ_DOCNUM_MSG,
  rzCanSendDiffEmail, rzStoreLockedMissing, rzIsCOCloser, rzCanCloseRouted, rzCanCloseInterstore, rzRouteClosePatch,
  rzBlankQty, rzQtyLooksLikeDocNum, rzResolvedQty, rzResolveTypes, rzCanResolve, rzResolvePatch, rzConfirmedActor,
  rzReturnRow, rzCanAddReturn, rzCanCreditNote, rzCanSkipDiffEmail, rzCanMarkDiffEmail,
  RZ_BS_LOCKED_MSG, rzBsLocked, rzBsStoreLocked,
  RZ_BS, RZ_BS_CATS, RZ_BS_SENDER_BY_CAT, RZ_BS_SENDER_VALUES, RZ_BS_CONFIRM_FOR, RZ_BS_CONFIRM_VALUES, RZ_BS_KEY,
  RZ_BS_CHAIN_MAX, RZ_BS_CHAIN_MISSING, rzBsCargoSender, rzBsChainNext,
  rzListOf, rzBsIsStore, rzBsSubmitCheck, rzBsLineCheck, rzBsTransferCheck, rzBsStoreSide, rzBsIsSender, rzBsIsReceiver,
  rzBsSenderValues, rzBsSenderPatch, rzBsConfirmValues, rzBsConfirmPatch, rzBsIsCloser, rzBsClosePatch,
  RZ_LATE_PREFIX, RZ_WH_BY_CAT, RZ_WH_PLAIN, RZ_WH_VALUES, RZ_CLOSED_STATUSES,
  rzFmtDate, rzIsLateReceive, rzLineToCO, rzSwapsForLine, rzLineHasOpenSwap, rzLineRoute, rzLineRoutedHere, rzRespCat,
  rzTurnWho, rzIsInterstoreStoreSide, rzIsMyWarehouse, rzWhCellOpen, rzCanStoreResponse, rzNeedsZstr, rzStoreResponsePatch,
  rzCanSentBack, rzSentBackPatch, rzLateReceiveAllowed, rzLateReceiveMinDate, rzLateReceivePatch, rzConfirmAs, rzConfirmPatch,
  rzCanMarkTaken, rzCanStockFixed, rzStockFixedAllowed, rzCanSendBackFromNoStock, rzWhResponseValues, rzSrCompatible,
  rzSendBackComment, rzStockFixedComment, rzWhResponsePatch, rzStockFixedPatch, rzCanToCO, rzToCOPatch,
  rzStoreDeleteLineOwner, rzCanStoreDeleteLine, rzStoreReportOwner, rzReportFileUrls,
  RZ_LOGISTICS_WAREHOUSES, RZ_PHOTO_CATS, RZ_DIRECTIONS, RZ_TYPES, RZ_STATUSES, RZ_NO_RIGHTS,
  rzIsGlobal, rzIsCOUser, rzIsWarehouse, rzAssigned, rzIsCOViewer, rzDirection, rzCanReviewDiff,
  rzIsWrongReceiptReadOnly, rzCanEditSD, rzCanAddSD, rzCanSubmitDiff, rzCanSubmitWrongReceipt,
  rzCanStoreSubmitWrongReceipt, rzCanAttachSDLine, rzCanAttachDiffReport, rzIsStoreViewer,
  rzIsStoreSubmitter, rzStoreMayCorrect, rzCanCorrectLine, rzLineTouchedByOthers,
  rzLineUntouchedForStoreReport, rzStoreReportDeletable, rzIsStokova, rzReportFileRequired,
  rzStoreHintsOn, rzIsTaken, rzIsCompleted, rzTypeHasCompleted, rzCanCompleteSR, rzActor, rzClean,
  rzSubmitCheck, rzReportRows, rzLineSave, rzLineCorrect
};
