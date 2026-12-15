// supabase/functions/razliki-api/rules.js
// Правилата на Разлики за сървъра — етап Р1 (сесия razliki-r1, 14.12.2026).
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
var RZ_TYPES = ['writein', 'return', 'missing', 'not_invoiced', 'storno'];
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
  return !!line && !!rep && !!u && rzCanEditSD(u, line, rep) && !line.type && u.store_name === rep.store_name && rzStoreMayCorrect(u, rep, names);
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
  var wasCompleted = !!orig && (rzIsTaken(orig) || rzIsCompleted(orig));
  var isNowCompleted = data.status === 'taken' || data.status === 'capitalized' || data.status === 'completed' ||
    (data.status === undefined && wasCompleted);
  if (isNowCompleted && !wasCompleted) {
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
  if (!rzCanCorrectLine(u, line, rep, names)) return rzErr(403, RZ_NO_RIGHTS);
  var name = String(f.material_name == null ? '' : f.material_name).trim();
  if (!name) return rzErr(400, 'Наименованието не може да е празно');
  var data = {
    material_code: f.material_code, material_name: name, quantity: f.quantity,
    quantity_received: f.quantity_received, comment: f.comment, store_corrected_at: ctx.nowIso
  };
  if (f.quantity_supplier_doc !== undefined) data.quantity_supplier_doc = f.quantity_supplier_doc;
  return { patch: rzClean(data) };
}

export {
  RZ_LOGISTICS_WAREHOUSES, RZ_PHOTO_CATS, RZ_DIRECTIONS, RZ_TYPES, RZ_STATUSES, RZ_NO_RIGHTS,
  rzIsGlobal, rzIsCOUser, rzIsWarehouse, rzAssigned, rzIsCOViewer, rzDirection, rzCanReviewDiff,
  rzIsWrongReceiptReadOnly, rzCanEditSD, rzCanAddSD, rzCanSubmitDiff, rzCanSubmitWrongReceipt,
  rzCanStoreSubmitWrongReceipt, rzCanAttachSDLine, rzCanAttachDiffReport, rzIsStoreViewer,
  rzIsStoreSubmitter, rzStoreMayCorrect, rzCanCorrectLine, rzLineTouchedByOthers,
  rzLineUntouchedForStoreReport, rzStoreReportDeletable, rzIsStokova, rzReportFileRequired,
  rzStoreHintsOn, rzIsTaken, rzIsCompleted, rzTypeHasCompleted, rzCanCompleteSR, rzActor, rzClean,
  rzSubmitCheck, rzReportRows, rzLineSave, rzLineCorrect
};
