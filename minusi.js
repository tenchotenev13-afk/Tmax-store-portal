/* minusi.js — под-таб „➖ Минуси" в таба „Ревизии и преоценка", етап 1 (20.10.2026).
   Схема: minusi-schema.sql — minus_plants, minus_uploads, minus_movements,
   minus_reasons, minus_uom_thresholds + app_settings.minus_stores.

   Модел (решение 19–20.10.2026). SAP пуска 955 „Недостиг AUTO" при продажба
   без наличност; 956 „Сторно Недостиг AUTO" е обратното (количество със знак
   минус). Автоматично зануляване НЯМА — закрива обектът (ревизия → MIGO 956).
   Контролингът качва експорт MB51, който е НАТРУПАН (всеки файл носи всичко
   от 05.10 насам) — затова качването е insert on conflict do nothing по
   (Документ за материал, Позиция, година) и попълненото от обекта не се
   презаписва никога. Работи и при дневен файл.

   Закриване (FIFO): по обект + материал (независимо от завода — 5519 и 7519 са
   един обект) сумата на 956 закрива 955 редовете от най-стария (дата, после
   документ, после позиция). 956 над сумата на 955 → нищо не е отворено, а
   артикулът е „свръхсторно" — грешка на магазина, вижда го и обектът, и
   контролингът (решение на Миглена, 21.10.2026; до тогава — само контролингът).

   „📋 Дневен" (от 22.10.2026, решение на Миглена от 21.10): ВСИЧКИ редове 955
   — история, от която нищо не изчезва, за да личи кога минусът се повтаря.
   Всеки ред има „Състояние": незакрит / закрит дд.мм (датата на 956, който
   го закрива докрай) / остатък под прага. „📦 Незакрити по артикул" — само
   отворените.

   Праг по мерна единица (minus_uom_thresholds): остатък под min_qty не е
   „незакрит" (в Дневен — „остатък под прага", в „по артикул" не излиза).
   Единица без ред → всеки остатък ≠ 0 е незакрит.

   СУМИ НЯМА. Колоната „Сума в МестВал." от файла не се чете в payload-а и не
   се показва никъде — магазинът не вижда суми.

   Кой какво:
   · обект (manager / sklad) — своя обект; попълва заметнат код, причина (само
     от списъка; неактивната — само на ред, който вече я има), служител
     (незадължително от 06.11.2026), бележка. Обект извън app_settings.minus_stores
     вижда „Модулът още не е включен за вашия обект" (под-бутонът си стои);
   · контролинг (admin / accounting / controlling) — качва файла, вижда отчета
     на качването, двата изгледа с избор на обект, филтър „непопълнени",
     свръхсторно. Не попълва вместо обекта.
   „Качва само контролинг" / „попълва само обектът" е проверка тук, не в
   базата (общ anon ключ — виж хедъра на схемата).

   Търсене, „Всички обекти", Excel и печат (22.10.2026, Миглена — писмо от
   21.10 и телефон): поле „🔍 Код" (Дневен — материал ИЛИ заметнат код; по
   артикул — материал), И с отметките; броячите в бутоните не се филтрират.
   „Всички обекти" — само контролингът (първа опция в „Обект", колона „Обект").
   „📥 Excel" и „🖨️ Печат" — текущият изглед с текущите филтри и търсене, без
   суми. Печатът е в #mod-print (образец pkPrintDeviations в picking.js);
   правилата от CLAUDE.md т.12 са изрично в mnPrintCss().

   Етап 2 — повторения (22.10.2026; Теодор 06.10, Миглена 21–22.10), по
   обект + материал, независимо от завода:
   · „предишен минус" на ред 955 — най-близкият по-ранен 955 (дата, документ,
     позиция); значка „↻ предишен дд.мм" под описанието, цвят по давност
     (≤7 дни червено, 8–30 оранжево, >30 жълто), лилав „×N за 30 дни" при N ≥ 2
     (955 с дата в [датата − 29; датата]);
   · „повторение" — предишен минус до N дни включително, N =
     app_settings.minus_repeat_days (липсва / невалидно → 10). Само там има
     поле „Действие" (minus_movements.action) и при „Запази" е задължително;
   · „сторно преди минуса" — 956, който закрива реда (изцяло или частично), е
     с по-ранна дата от 955. Грешка на магазина: червено в „Състояние" и
     втора таблица в червената карта. Същата дата не е грешка.
   Ширината на „Дневен" не се мени — нищо от това не е нова колона.

   Задължителна бележка (22.10.2026, Тенчо): причина с
   minus_reasons.requires_note (днес само „Клиентска поръчка", id 1)
   не се записва без „Бележка" — номерът и датата на поръчката. Вече записан
   ред с такава причина и празна бележка показва „попълни номер/дата" под
   бележката и влиза в „само непопълнени".

   Брояч и „Днес" (23.10.2026, решение на Тенчо): „непопълнен" = НЕЗАКРИТ
   (calc.open) и mnUnfilled. Закритите не се броят. Обектът (manager / sklad)
   вижда „➖ Минуси (N)" на под-бутона — зарежда се при отваряне на „Ревизии и
   преоценка" (mnLoadBadge, вика го showModule) и се обновява при всяко
   прерисуване на модула; без polling, без push от браузъра (CLAUDE.md т.14 —
   известието е тема minus_unfilled в bulletin-notify, с копие на същото
   изчисление). „Днес" (today.js) чете mnLoadSummary. Клик по push-а отваря
   #mn → mnDeepLinkBoot.

   Етап 4а — връзка с Клиентски заявки (27.10.2026, решение на Тенчо
   „подсказка + избор"; повод — писмо на Миглена от 27.10). Ред 955 съвпада
   със заявка на СЪЩИЯ обект (client_orders.store_name, не fulfiller), с код =
   материала (items[].sap, при стар запис без items — колоната sap; trim,
   сравнение като низ), дата на заявката в [дата на минуса − 7; + 7], статус
   ≠ refused. Заявките се теглят с ЕДНА заявка (mnLoadCo) СЛЕД рисуването —
   грешка → без подсказки + сив ред „Клиентските заявки не се заредиха".
   „📋 Дневен": чип „🧾 КЗ <№> · <статус>" под описанието (клик → детайлът на
   заявката, openClientOrderDetail от client-orders.js), търсене и по № на КЗ,
   Excel колона „КЗ", печат — № под описанието. Обектът при причина с
   requires_note вижда „↳ <№> / <дата>" под бележката — кликът попълва
   бележката, не записва. „📦 По артикул", minus_unfilled, „Днес" и
   bulletin-notify не знаят за КЗ.

   Етап 4б — „вероятно незаприходена стока" (27.10.2026, решение на Тенчо).
   Минус по код, който за СЪЩИЯ обект е (а) в „Стока на път" като неполучен —
   goods_transit.status pending / sent („🚚 На път") или „✕ Недоставена"
   (reviewed_at при pending, от 04.11.2026; стар status rejected — същото):
   обектът казва, че не е дошло, а минусът показва, че е продадено — решение
   на Тенчо 27.10, надписът — решение Б от 04.11; само received не свети) — или (б) с
   отворена липса в Разлики с логистичен
   склад — differences_reports.direction = 'interstore', ред със status ≠
   'received'; липса = quantity − quantity_received > 0, а при празно
   „получено" и категория undelivered — quantity (решения на Тенчо 27.10:
   76 от 109 отворени „недоставени" са без „получено"). supplier и
   wrong_receipt — не. Чипове „🚚 На път" / „⚖️ Разлика ЛС" + червен
   „⚠ вероятно незаприходена стока" под описанието, за обекта и за офиса.
   Зареждане — mnLoadUr, по образеца на mnLoadCo: след рисуването, по една
   заявка на таблица, само за показаните обекти; грешка → сив ред. Excel —
   колона „Незаприходена?"; печат — надписът под описанието. Търсенето,
   „📦 По артикул", minus_unfilled, „Днес" и bulletin-notify не знаят за това.
   stock-differences.js и transit.js само се ЧЕТАТ (таблиците), не се пипат.
   От 19.11.2026 чипът „⚖️ Разлика ЛС" е част от „⚠️ Има отворена разлика"
   (виж mnOdHtml), а заявката към stock_differences е ЕДНА — всички
   неприключени редове от трите вида; mnUrBuild си взима междускладовите.

   Многократен минус (28.10.2026; Теодор 27.10, решения на Тенчо 27.10):
   обект + материал, 3 или повече реда 955 с дата в последните 30 дни, броено
   към деня на минуса — редът е N-тият в [дата − 29; дата] по реда на
   mnCmp955 (по-късните от същия ден не се броят). Прагът и дните —
   app_settings minus_multi_count / minus_multi_days (липсва / невалидно → 3
   и 30). Такъв ред иска „Становище" — СЪЩАТА колона action, задължителна при
   „Запази", и без нея е непопълнен (mnUnfilled → брояч, „само непопълнени",
   „Днес", minus_unfilled в bulletin-notify — копие на правилото). Чип
   „🔁 N за 30 дни" вместо лилавия „×N". Седмичното писмо „Минуси —
   повтарящи се артикули" (send-scheduled-report, type 'minus_multi'; копие за
   „Тест до мен" в report.js) ползва СЪЩОТО правило.

   Етап 3 — темплейт за ревизия (30.10.2026, Тенчо): „📄 Темплейт за ревизия"
   в „📋 Дневен" (обектът; контролингът — само при един избран обект) →
   преглед → Excel „ref | SAP код | (празно)" за ZINVCOUNT. Без запис в базата;
   956 не се генерира. Правилото — при mnRevRows; заметнат код като свободен
   текст се разделя на числата от 4 до 7 цифри (mnRevRealCodes, 02.11). */

var mnMovs = [];
var mnReasons = [];
var mnThresholds = {};   /* нормализирана мерна единица → min_qty */
var mnPlants = {};       /* завод → store_name */
var mnStoresOn = [];     /* app_settings.minus_stores */
var mnStore = '';
var mnView = 'daily';    /* 'daily' | 'bymat' */
var mnOnlyUnfilled = false;
var mnOnlyOpen = false;  /* „само незакрити" в Дневен — за обекта и контролинга */
var mnOnlyPreoc = false; /* „само с преоценени" в Дневен — само офисът (Миглена, 27.11.2026) */
var mnSearch = '';       /* „🔍 Код" — материал или заметнат код */
var MN_ALL = '__all__';  /* mnStore за „Всички обекти" — само контролингът */
var MN_REPEAT_DEFAULT = 10;
var mnRepeatDays = MN_REPEAT_DEFAULT; /* app_settings.minus_repeat_days */
var MN_MULTI_COUNT_DEFAULT = 3;
var MN_MULTI_DAYS_DEFAULT = 30;
var mnMultiCount = MN_MULTI_COUNT_DEFAULT; /* app_settings.minus_multi_count */
var mnMultiDays = MN_MULTI_DAYS_DEFAULT;   /* app_settings.minus_multi_days */
var mnReport = null;     /* отчет на последното качване в тази сесия */
var mnLastUpload = null;
var mnDraft = {};        /* id → {real_code, reason_id, employee_name, note} — незаписаното */
var mnLoadErr = '';
var mnLoadSeq = 0;
var mnBusy = false;
var mnCoIdx = {};        /* store_name + \u0001 + код → [клиентски заявки] */
var mnCoErr = false;     /* клиентските заявки не се заредиха */
var MN_CO_DAYS = 7;
var mnUrTransit = {};    /* store_name + \u0001 + код → [goods_transit, неполучени] */
var mnUrDiff = {};       /* store_name + \u0001 + код → [{line, short}] — отворени липси с ЛС */
var mnUrErr = false;     /* стоката на път / разликите не се заредиха */
var MN_UR_TRANSIT = ['pending', 'sent', 'rejected'];
var mnOd = {};           /* store_name + \u0001 + код → [{line, dir, date, short}] — неприключени разлики */
var mnOdErr = false;     /* разликите не се заредиха */

var MN_STORE_ROLES = ['manager', 'sklad'];
var MN_CO_ROLES = ['admin', 'accounting', 'controlling'];
var MN_EPS = 1e-9;
/* Колоните от файла „от САП" — търсят се по ИМЕ (нормализирано: интервали,
   малки букви). „Сума в МестВал." нарочно НЕ е тук. */
var MN_COLS = {
  plant: 'завод', material: 'материал', desc: 'описание на материал', mvt: 'вид движение',
  qty: 'колич. в ед. въвежд.', uom: 'единица на запис', doc: 'документ за материал',
  item: 'позиция докум.матер.', date: 'дата осчетоводяване', htext: 'текст общи данни док'
};
var MN_REQUIRED = ['plant', 'material', 'mvt', 'qty', 'uom', 'doc', 'item', 'date'];
var MN_COL_LABEL = {
  plant: 'Завод', material: 'Материал', desc: 'Описание на материал', mvt: 'Вид движение',
  qty: 'Колич. в ед. въвежд.', uom: 'Единица на запис', doc: 'Документ за материал',
  item: 'Позиция докум.матер.', date: 'Дата осчетоводяване', htext: 'Текст общи данни док'
};
/* Причините — едно четене за loadMinusi и mnLoadSummary: двете пишат mnReasons
   и по-късното не бива да изтрие excluded_from_revision (темплейтът за ревизия). */
var MN_REASON_Q = 'select=id,label,active,sort,requires_note,excluded_from_revision&order=sort.asc,id.asc';
var MN_MOV_COLS = 'id,plant,store_name,material,material_desc,mvt_type,qty,uom,mat_doc,doc_item,doc_year,posting_date,real_code,reason_id,employee_name,note,action,filled_by,filled_at';

/* ─── Роли ─────────────────────────────────────────────── */
function mnIsStoreUser(){ return !!currentUser && MN_STORE_ROLES.indexOf(currentUser.role) >= 0; }
function mnIsCO(){ return !!currentUser && MN_CO_ROLES.indexOf(currentUser.role) >= 0; }
function mnCanSee(){ return mnIsStoreUser() || mnIsCO(); }
function mnCanFill(){ return mnIsStoreUser() && !!mnStore && mnStore === currentUser.store_name; }
/* Заключване на попълнените и закритите (08.12.2026; писма на Миглена 07.12 —
   Шумен, Силистра; решения на Тенчо 08.12). ЕДНО правило за рисуването и за
   mnSave. r — ред от mnCompute (с _state).
   · закрит ('closed') — само admin при избран конкретен обект (не „Всички
     обекти"), по всяко време, празен или попълнен; обектът — само за четене;
   · незакрит (вкл. „под прага") — само обектът (mnCanFill); празен
     (filled_at null) — винаги; попълнен — до края на деня на filled_at по
     Europe/Sofia, после само за четене за обекта;
   · admin (09.12.2026, решение на Тенчо — случаят Шумен 102558 → 101558):
     всеки ПОПЪЛНЕН незакрит ред (filled_at не е null), по всяко време, при
     избран конкретен обект; празен незакрит — пак само обектът. Записът от
     admin не пипа filled_by / filled_at (why 'admin' / 'closed' в mnSave).
   Връща { ok, why: '' | 'closed' | 'admin' | 'filled' | 'role', on: 'дд.мм' }. */
function mnSofiaDay(d){
  var x = d instanceof Date ? d : new Date(d);
  if(isNaN(x.getTime())) return '';
  try {
    var p = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(x).forEach(function(o){ p[o.type] = o.value; });
    if(p.year && p.month && p.day) return p.year + '-' + p.month + '-' + p.day;
  } catch(e){}
  return x.getFullYear() + '-' + mnPad(x.getMonth() + 1) + '-' + mnPad(x.getDate());
}
function mnIsAdmin(){ return !!currentUser && currentUser.role === 'admin'; }
function mnRowEditable(r){
  if(!r) return { ok: false, why: 'role', on: '' };
  var adminHere = mnIsAdmin() && !!mnStore && mnStore !== MN_ALL;
  if(r._state === 'closed') return { ok: adminHere, why: 'closed', on: '' };
  var own = mnCanFill(), fd = r.filled_at ? mnSofiaDay(r.filled_at) : '';
  if(own && (!r.filled_at || fd === mnSofiaDay(new Date()))) return { ok: true, why: '', on: '' };
  if(r.filled_at && adminHere) return { ok: true, why: 'admin', on: '' };
  if(!own) return { ok: false, why: 'role', on: '' };
  return { ok: false, why: 'filled', on: fd ? fd.slice(8, 10) + '.' + fd.slice(5, 7) : '' };
}
function mnLockHtml(ed){
  if(ed.why === 'filled') return '<span class="mn-lock" style="font-size:11px;color:#64748b;">🔒 попълнено на ' + esc(ed.on) + '</span>';
  if(ed.why === 'closed') return '<span class="mn-lock" style="font-size:11px;color:#64748b;">🔒 закрит — коригира admin</span>';
  return '';
}
/* „Само непопълнени" на офиса — без закритите (08.12.2026, решение А на
   Тенчо): както броячът на обекта и „Днес". „Под прага" остава. */
function mnUnfilledCo(r){ return r._state !== 'closed' && mnUnfilled(r); }
function mnParseStores(v){
  return String(v == null ? '' : v).split(',').map(function(s){ return s.trim(); }).filter(Boolean);
}
function mnStoreOn(store){ return !!store && mnStoresOn.indexOf(store) >= 0; }
/* Под-бутонът „➖ Минуси" (25.10.2026, пилот): контролингът — винаги; обектът
   — само ако е в minus_stores. Пазачът вътре (mnCanSee + „още не е включен")
   остава. До отговора на mnLoadStoresFlag() бутонът на обекта е скрит. */
function mnTabVisible(){ return mnIsCO() || (mnIsStoreUser() && mnStoreOn(currentUser.store_name)); }
var mnStoresSeq = 0;
var mnStoresReady = null; /* обещанието на последното четене — Бюлетинът го чака */
var mnStoresDone = false;
function mnLoadStoresFlag(){
  var seq = ++mnStoresSeq;
  mnStoresDone = false;
  mnStoresReady = sbGetOk('app_settings', 'key=eq.minus_stores&select=key,value').then(function(r){
    var row = r && r.ok ? r.rows.filter(function(x){ return x && x.key === 'minus_stores'; })[0] : null;
    if(seq === mnStoresSeq){ mnStoresOn = mnParseStores(row && row.value); mnStoresDone = true; }
  }).catch(function(){
    if(seq === mnStoresSeq){ mnStoresOn = []; mnStoresDone = true; }
  });
  return mnStoresReady;
}
function mnIsAll(){ return mnIsCO() && mnStore === MN_ALL; }
function mnStoreLabel(){ return mnIsAll() ? 'Всички обекти' : mnStore; }

/* ─── Числа, дати, единици ─────────────────────────────── */
function mnRound(x){ return Math.round(Number(x) * 1e6) / 1e6; }
function mnNum(v){
  if(v == null || v === '') return null;
  if(typeof v === 'number') return isFinite(v) ? v : null;
  var s = String(v).replace(/\s/g, '');
  if(!s) return null;
  if(s.indexOf(',') >= 0 && s.indexOf('.') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  if(!/^-?\d*\.?\d+$/.test(s)) return null;
  return parseFloat(s);
}
function mnFmtQty(n){
  if(n == null || !isFinite(n)) return '';
  return String(mnRound(Math.round(Number(n) * 1000) / 1000)).replace('.', ',');
}
/* „Бр.“ = „БР“; кирилските двойници на латински букви се свеждат до латиница,
   за да не зависи прагът от това с какво е написано „M2“ в SAP. */
var MN_LOOKALIKE = { 'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X' };
function mnNormUom(u){
  return String(u == null ? '' : u).trim().toUpperCase().replace(/\.+$/, '').replace(/[АВЕКМНОРСТХ]/g, function(c){ return MN_LOOKALIKE[c]; });
}
function mnCode(v){ return String(v == null ? '' : v).trim().replace(/\.0+$/, ''); }
function mnItem(v){ var s = mnCode(v); return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s; }
function mnPad(n){ return String(n).padStart(2, '0'); }
/* Дата от клетка: dd.mm.yyyy, yyyy-mm-dd, Date или сериен номер на Excel. → 'yyyy-mm-dd' | null */
function mnDate(v){
  if(v == null || v === '') return null;
  if(v instanceof Date && !isNaN(v.getTime())) return v.getFullYear() + '-' + mnPad(v.getMonth() + 1) + '-' + mnPad(v.getDate());
  if(typeof v === 'number' && isFinite(v) && v > 20000 && v < 80000){
    var d = new Date(Math.round((v - 25569) * 86400000));
    return d.getUTCFullYear() + '-' + mnPad(d.getUTCMonth() + 1) + '-' + mnPad(d.getUTCDate());
  }
  var s = String(v).trim(), m;
  if((m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/))) return m[3] + '-' + mnPad(m[2]) + '-' + mnPad(m[1]);
  if((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
  return null;
}
/* Цяло число ≥ 1, иначе 10 (липсващ ключ, празно, боклук). */
function mnParseRepeatDays(v){
  var s = String(v == null ? '' : v).trim();
  if(!/^\d+$/.test(s)) return MN_REPEAT_DEFAULT;
  var n = parseInt(s, 10);
  return n >= 1 ? n : MN_REPEAT_DEFAULT;
}
/* Цяло число ≥ 1, иначе def — за minus_multi_count / minus_multi_days. */
function mnParsePosInt(v, def){
  var s = String(v == null ? '' : v).trim();
  if(!/^\d+$/.test(s)) return def;
  var n = parseInt(s, 10);
  return n >= 1 ? n : def;
}
/* Дни от a до b ('yyyy-mm-dd'); b по-късна → положително. */
function mnDays(a, b){
  var pa = String(a).split('-'), pb = String(b).split('-');
  return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
}
function mnReasonNeedsNote(id){
  for(var i = 0; i < mnReasons.length; i++) if(String(mnReasons[i].id) === String(id)) return mnReasons[i].requires_note === true;
  return false;
}
/* Записан ред с причина, която иска бележка, а бележката е празна. */
function mnNoteMissing(r){ return r.reason_id != null && mnReasonNeedsNote(r.reason_id) && !String(r.note || '').trim(); }
/* „Клиентска поръчка" = причина с requires_note (флагът, не id/етикет). Непопълнен
   ред (без причина) НЕ е клиентска поръчка. Такъв ред НЕ иска „Становище" /
   „Действие" и не се брои в „🔁 N за 30 дни" (Теодор 09–11.11, Тенчо 11.11.2026);
   копие на правилото — bulletin-notify (mnuCountByStore). */
function mnIsCoReason(r){ return !!r && r.reason_id != null && mnReasonNeedsNote(r.reason_id); }
function mnUnfilled(r){ return r.reason_id == null || (!mnIsCoReason(r) && !!(r._repeat || r._multi) && !String(r.action || '').trim()) || mnNoteMissing(r); }
var MN_NOTE_MISSING = '<div class="mn-note-missing" style="color:#b91c1c;font-size:11px;font-weight:600;margin-top:2px;">попълни номер/дата</div>';
function mnFmtTs(ts){
  if(!ts) return '';
  var d = new Date(ts);
  if(isNaN(d.getTime())) return '';
  return mnPad(d.getDate()) + '.' + mnPad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + mnPad(d.getHours()) + ':' + mnPad(d.getMinutes());
}

/* ─── Закриване (FIFO) и праг ──────────────────────────── */
function mnCmp955(a, b){
  var x = String(a.posting_date).localeCompare(String(b.posting_date));
  if(x) return x;
  x = String(a.mat_doc).localeCompare(String(b.mat_doc), undefined, { numeric: true });
  if(x) return x;
  return String(a.doc_item).localeCompare(String(b.doc_item), undefined, { numeric: true });
}
/* Видим ли е остатък rest в мерна единица uom (праг по единица). */
function mnPassThreshold(rest, uom, thr){
  rest = mnRound(rest);
  if(!(rest > MN_EPS)) return false;
  var k = mnNormUom(uom);
  if(thr && Object.prototype.hasOwnProperty.call(thr, k)) return rest >= mnRound(thr[k]) - MN_EPS;
  return true;
}
/* Чисто изчисление, без DOM. → {all:[…], open:[…], byMat:[…], over:[…]}
   all — всеки ред 955 + _rest, _state, _closedOn; open — само незакритите;
   byMat — един ред на материал с остатък над прага; over — свръхсторно
   (956 над 955). */
function mnCompute(movs, thr, repeatDays, multi){
  var N = repeatDays != null ? repeatDays : mnRepeatDays;
  var MC = multi && multi.count != null ? multi.count : mnMultiCount;
  var MD = multi && multi.days != null ? multi.days : mnMultiDays;
  var groups = {}, order = [];
  (movs || []).forEach(function(m){
    var k = m.store_name + '\u0001' + m.material;
    if(!groups[k]){ groups[k] = { store_name: m.store_name, material: m.material, desc: '', uom: '', r955: [], r956: [], s955: 0, s956: 0 }; order.push(k); }
    var g = groups[k], q = Number(m.qty) || 0;
    if(m.material_desc) g.desc = m.material_desc;
    if(String(m.mvt_type) === '955'){ g.r955.push(m); g.s955 += q; if(m.uom) g.uom = m.uom; }
    else if(String(m.mvt_type) === '956'){ g.r956.push(m); g.s956 += q; if(!g.uom && m.uom) g.uom = m.uom; }
  });
  /* all — ВСИЧКИ редове 955 (история; решение на Миглена 21.10.2026: от
     „Дневен" нищо не изчезва), всеки със _state: 'open' (остатък ≥ прага),
     'under' (0 < остатък < прага) или 'closed' (остатък 0; _closedOn = датата
     на 956, който го е закрил ДОКРАЙ). open — само 'open' (броячът и
     „само незакрити"). FIFO: 956 се подреждат по дата, документ, позиция и
     закриват 955 от най-стария. */
  /* early — двойки (955, 956) „сторно преди минуса" за червената карта. */
  var out = { all: [], open: [], byMat: [], over: [], early: [] };
  order.forEach(function(k){
    var g = groups[k];
    var net = mnRound(g.s955 + g.s956);
    if(net < -MN_EPS) out.over.push({ store_name: g.store_name, material: g.material, desc: g.desc, uom: g.uom, s955: mnRound(g.s955), s956: mnRound(g.s956), rest: net });
    var q956 = g.r956.slice().sort(mnCmp955), qi = 0;
    var avail = q956.map(function(m){ return mnRound(-(Number(m.qty) || 0)); });
    var s955 = g.r955.slice().sort(mnCmp955);
    s955.forEach(function(r, i){
      var need = Number(r.qty) || 0, lastDate = null, early = [];
      while(need > MN_EPS && qi < q956.length){
        if(!(avail[qi] > MN_EPS)){ qi++; continue; }
        var take = Math.min(need, avail[qi]);
        need = mnRound(need - take);
        avail[qi] = mnRound(avail[qi] - take);
        lastDate = q956[qi].posting_date;
        if(take > MN_EPS && String(q956[qi].posting_date) < String(r.posting_date)) early.push(q956[qi]);
        if(!(avail[qi] > MN_EPS)) qi++;
      }
      var rest = mnRound(need);
      var st = !(rest > MN_EPS) ? 'closed' : mnPassThreshold(rest, r.uom, thr) ? 'open' : 'under';
      var prev = i > 0 ? s955[i - 1] : null;
      var prevDays = prev ? mnDays(prev.posting_date, r.posting_date) : null;
      var cnt30 = s955.filter(function(x){ var d = mnDays(x.posting_date, r.posting_date); return d >= 0 && d <= 29; }).length;
      /* Многократен: N-тият 955 в [дата − (MD − 1); дата] до този ред включително.
         Брои САМО минусите, които НЕ са клиентска поръчка (11.11.2026); редът с
         клиентска поръчка не носи баджа — _coMulti само показва полето по желание. */
      var inWin = s955.slice(0, i + 1).filter(function(x){ var d = mnDays(x.posting_date, r.posting_date); return d >= 0 && d <= MD - 1; });
      var isCo = mnIsCoReason(r);
      var multiN = isCo ? 0 : inWin.filter(function(x){ return !mnIsCoReason(x); }).length;
      var row = Object.assign({}, r, {
        _rest: rest, _state: st, _closedOn: st === 'closed' ? lastDate : null,
        _prevDate: prev ? prev.posting_date : null, _prevDays: prevDays, _cnt30: cnt30,
        _repeat: !!prev && prevDays <= N, _early: early.length > 0,
        _multiN: multiN, _multi: !isCo && multiN >= MC,
        _coMulti: isCo && inWin.filter(mnIsCoReason).length >= MC
      });
      out.all.push(row);
      if(st === 'open') out.open.push(row);
      early.forEach(function(m6){ out.early.push({ row: row, m956: m6 }); });
    });
    if(net >= -MN_EPS && mnPassThreshold(net, g.uom, thr)) out.byMat.push({ store_name: g.store_name, material: g.material, desc: g.desc, uom: g.uom, s955: mnRound(g.s955), s956: mnRound(g.s956), rest: net });
  });
  var newest = function(a, b){ return String(b.posting_date).localeCompare(String(a.posting_date)) || String(a.material).localeCompare(String(b.material), undefined, { numeric: true }); };
  out.all.sort(newest);
  out.open.sort(newest);
  var byMatSort = function(a, b){ return String(a.material).localeCompare(String(b.material), undefined, { numeric: true }) || String(a.store_name).localeCompare(String(b.store_name), 'bg'); };
  out.byMat.sort(byMatSort);
  out.over.sort(byMatSort);
  out.early.sort(function(a, b){ return byMatSort(a.row, b.row) || mnCmp955(a.row, b.row); });
  return out;
}

/* ─── Файлът „от САП" ──────────────────────────────────── */
function mnHdr(x){ return String(x == null ? '' : x).replace(/\s+/g, ' ').trim().toLowerCase(); }
/* Чете aoa и връща {error} или {rows, total, unknown:{завод:брой}, other:{вид:брой}, bad, dupes, dateFrom, dateTo}.
   Без запис — отделено за теста. Сумата не се чете. */
function mnParseSap(aoa, plants){
  if(!Array.isArray(aoa) || !aoa.length) return { error: 'Файлът е празен' };
  var hi = -1, hdr = null;
  for(var i = 0; i < Math.min(aoa.length, 10); i++){
    var h = (aoa[i] || []).map(mnHdr);
    if(h.indexOf(MN_COLS.doc) >= 0 || h.indexOf(MN_COLS.plant) >= 0){ hi = i; hdr = h; break; }
  }
  if(hi < 0){ hi = 0; hdr = (aoa[0] || []).map(mnHdr); }
  var idx = {};
  Object.keys(MN_COLS).forEach(function(k){ idx[k] = hdr.indexOf(MN_COLS[k]); });
  var missing = MN_REQUIRED.filter(function(k){ return idx[k] < 0; });
  if(missing.length) return { error: 'Липсва колона: ' + missing.map(function(k){ return '„' + MN_COL_LABEL[k] + '"'; }).join(', ') };
  var out = { rows: [], total: 0, unknown: {}, other: {}, bad: 0, dupes: 0, dateFrom: null, dateTo: null };
  var seen = {};
  for(var r = hi + 1; r < aoa.length; r++){
    var row = aoa[r] || [];
    if(!row.some(function(c){ return c !== '' && c != null; })) continue;
    out.total++;
    var mvt = mnCode(row[idx.mvt]);
    if(mvt !== '955' && mvt !== '956'){ out.other[mvt || '—'] = (out.other[mvt || '—'] || 0) + 1; continue; }
    var plant = mnCode(row[idx.plant]);
    var store = plants && plants[plant];
    if(!store){ out.unknown[plant || '—'] = (out.unknown[plant || '—'] || 0) + 1; continue; }
    var date = mnDate(row[idx.date]);
    var qty = mnNum(row[idx.qty]);
    var material = mnCode(row[idx.material]);
    var doc = mnCode(row[idx.doc]), item = mnItem(row[idx.item]);
    if(!date || qty == null || !material || !doc || !item){ out.bad++; continue; }
    var year = parseInt(date.slice(0, 4), 10);
    var key = doc + '|' + item + '|' + year;
    if(seen[key]){ out.dupes++; continue; }
    seen[key] = 1;
    out.rows.push({
      plant: plant, store_name: store, material: material,
      material_desc: idx.desc >= 0 ? String(row[idx.desc] == null ? '' : row[idx.desc]).trim() : '',
      mvt_type: mvt, qty: qty, uom: String(row[idx.uom] == null ? '' : row[idx.uom]).trim(),
      mat_doc: doc, doc_item: item, doc_year: year, posting_date: date,
      header_text: idx.htext >= 0 ? (String(row[idx.htext] == null ? '' : row[idx.htext]).trim() || null) : null
    });
    if(!out.dateFrom || date < out.dateFrom) out.dateFrom = date;
    if(!out.dateTo || date > out.dateTo) out.dateTo = date;
  }
  return out;
}
function mnWithXlsx(cb){
  if(window.XLSX){ cb(); return; }
  var sc = document.createElement('script');
  sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
  sc.onload = cb;
  sc.onerror = function(){ toast('Грешка при зареждане на SheetJS', '#dc2626'); };
  document.head.appendChild(sc);
}
function mnImportFile(input){
  var f = input && input.files && input.files[0];
  if(!f) return;
  input.value = '';
  mnWithXlsx(function(){
    var rd = new FileReader();
    rd.onload = function(e){
      var aoa;
      try {
        var wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: true });
      } catch(err){ toast('Файлът не може да се прочете: ' + err.message, '#dc2626'); return; }
      mnImportAoa(aoa, f.name);
    };
    rd.readAsArrayBuffer(f);
  });
}
/* POST с on conflict do nothing — връща само реално вмъкнатите редове. */
function mnPostIgnoreDup(rows){
  var url = API + '/minus_movements?on_conflict=mat_doc,doc_item,doc_year&select=id';
  return fetch(url, {
    method: 'POST',
    headers: Object.assign({}, H, { 'Prefer': 'resolution=ignore-duplicates,return=representation' }),
    body: JSON.stringify(rows)
  }).then(function(r){
    return r.json().catch(function(){ return null; }).then(function(d){
      if(!r.ok) return sbWriteFail('mnPostIgnoreDup', url, r.status, d);
      return { ok: true, inserted: Array.isArray(d) ? d.length : 0 };
    });
  }).catch(sbNetFail('mnPostIgnoreDup', url));
}
function mnImportAoa(aoa, fileName){
  if(!mnIsCO()){ toast('Качването е само за контролинга', '#dc2626'); return Promise.resolve(null); }
  if(mnBusy) return Promise.resolve(null);
  var p = mnParseSap(aoa, mnPlants);
  if(p.error){ toast(p.error + ' — нищо не е качено', '#dc2626'); return Promise.resolve({ error: p.error }); }
  var rep = { file: fileName || '', total: p.total, valid: p.rows.length, inserted: 0, already: 0, failed: 0,
    unknown: p.unknown, other: p.other, bad: p.bad, dupes: p.dupes, dateFrom: p.dateFrom, dateTo: p.dateTo };
  mnBusy = true;
  var who = currentUser.display_name || currentUser.email || '';
  return sbPostReturn('minus_uploads', { uploaded_by: who, file_name: fileName || null, rows_total: p.rows.length, rows_new: 0, date_from: p.dateFrom, date_to: p.dateTo }).then(function(res){
    if(!res.ok || !res.row){ mnBusy = false; toast('Качването не е записано: ' + sbErrMsg(res), '#dc2626'); return { error: sbErrMsg(res) }; }
    var upId = res.row.id;
    var chain = Promise.resolve();
    for(var i = 0; i < p.rows.length; i += 500){
      (function(chunk){
        chain = chain.then(function(){
          return mnPostIgnoreDup(chunk.map(function(x){ return Object.assign({ upload_id: upId }, x); })).then(function(r){
            if(r.ok) rep.inserted += r.inserted; else rep.failed += chunk.length;
          });
        });
      })(p.rows.slice(i, i + 500));
    }
    return chain.then(function(){
      rep.already = rep.valid - rep.inserted - rep.failed;
      return sbPatch('minus_uploads', 'id=eq.' + encodeURIComponent(upId), { rows_new: rep.inserted });
    }).then(function(){
      mnBusy = false;
      mnReport = rep;
      var bad = rep.failed || Object.keys(rep.unknown).length;
      toast('Качване: нови ' + rep.inserted + ', вече качени ' + rep.already + (rep.failed ? ', НЕЗАПИСАНИ ' + rep.failed : ''), bad ? '#dc2626' : '#16a34a');
      return loadMinusi().then(function(){ return rep; });
    });
  });
}

/* ─── Зареждане ────────────────────────────────────────── */
function mnTitle(){ return '<div class="pg-title">➖ Минуси</div>'; }
function loadMinusi(){
  var el = document.getElementById('mod-minusi');
  if(!el) return Promise.resolve();
  if(!mnCanSee()){ el.innerHTML = mnTitle() + '<div class="card">Нямаш достъп до този модул.</div>'; return Promise.resolve(); }
  var seq = ++mnLoadSeq;
  if(!mnMovs.length) el.innerHTML = mnTitle() + '<div style="padding:20px;color:#94a3b8;">⏳ Зареждане...</div>';
  return Promise.all([
    sbGetOk('app_settings', 'key=in.(minus_stores,minus_repeat_days,minus_multi_count,minus_multi_days)&select=key,value'),
    sbGetOk('minus_plants', 'select=plant,store_name'),
    sbGetOk('minus_reasons', MN_REASON_Q),
    sbGetOk('minus_uom_thresholds', 'select=uom,min_qty')
  ]).then(function(rs){
    if(seq !== mnLoadSeq) return;
    var bad = rs.filter(function(r){ return !r.ok; })[0];
    if(bad){ mnLoadErr = bad.error; mnRenderErr(); return; }
    mnApplyConfig(rs[0].rows, rs[2].rows, rs[3].rows);
    mnPlants = {};
    rs[1].rows.forEach(function(p){ mnPlants[mnCode(p.plant)] = p.store_name; });
    if(mnIsStoreUser()) mnStore = currentUser.store_name || '';
    else if(mnStore !== MN_ALL && (!mnStore || mnStoreList().indexOf(mnStore) < 0)) mnStore = mnStoresOn.filter(function(s){ return mnStoreList().indexOf(s) >= 0; })[0] || mnStoreList()[0] || '';
    if(mnIsStoreUser() && !mnStoreOn(mnStore)){ mnMovs = []; mnRender(); return; }
    /* „Всички обекти" (само контролингът) — без филтър по обект. */
    /* co_comment — офисът го пише (Минуси, т.3); от 09.12.2026 обектът го
       чете само за показване в „📋 Дневен" (решение 6 на Тенчо). */
    var q = 'select=' + MN_MOV_COLS + ',co_comment' + (mnIsAll() ? '' : '&store_name=eq.' + encodeURIComponent(mnStore)) + '&order=posting_date.asc,mat_doc.asc,doc_item.asc,id.asc';
    var reads = [sbGetAll('minus_movements', q)];
    if(mnIsCO()) reads.push(sbGetOk('minus_uploads', 'select=*&order=uploaded_at.desc&limit=1'));
    return Promise.all(reads).then(function(r2){
      if(seq !== mnLoadSeq) return;
      if(r2[0].partial){ mnLoadErr = 'движенията не се заредиха изцяло'; mnRenderErr(); return; }
      mnLoadErr = '';
      mnMovs = r2[0];
      mnLastUpload = r2[1] && r2[1].ok ? (r2[1].rows[0] || null) : null;
      if(mnIsCO()) mnPriceState = 'loading';
      mnRender();
      return Promise.all([mnLoadCo(seq), mnLoadUr(seq), mnLoadPrices(seq), mnLoadPa(seq), mnLoadPreocCat(seq), mnNamesLoad()]);
    });
  });
}
/* Настройките, причините и праговете — общо за loadMinusi и mnLoadSummary. */
function mnApplyConfig(settingsRows, reasonsRows, thrRows){
  var row = settingsRows.filter(function(r){ return r && r.key === 'minus_stores'; })[0];
  mnStoresOn = mnParseStores(row && row.value);
  var rd = settingsRows.filter(function(r){ return r && r.key === 'minus_repeat_days'; })[0];
  mnRepeatDays = mnParseRepeatDays(rd && rd.value);
  var mc = settingsRows.filter(function(r){ return r && r.key === 'minus_multi_count'; })[0];
  var md = settingsRows.filter(function(r){ return r && r.key === 'minus_multi_days'; })[0];
  mnMultiCount = mnParsePosInt(mc && mc.value, MN_MULTI_COUNT_DEFAULT);
  mnMultiDays = mnParsePosInt(md && md.value, MN_MULTI_DAYS_DEFAULT);
  mnReasons = reasonsRows;
  mnThresholds = {};
  thrRows.forEach(function(t){ mnThresholds[mnNormUom(t.uom)] = Number(t.min_qty); });
}
function mnRenderErr(){
  var el = document.getElementById('mod-minusi');
  if(el) el.innerHTML = mnTitle() + '<div id="mn-load-err" class="card" style="color:#b91c1c;">⚠ Минусите не се заредиха: ' + esc(mnLoadErr) + '</div>';
  toast('Минусите не се заредиха: ' + mnLoadErr, '#dc2626');
}
function mnStoreList(){
  var seen = {}, out = [];
  Object.keys(mnPlants).forEach(function(k){ var s = mnPlants[k]; if(s && !seen[s]){ seen[s] = 1; out.push(s); } });
  return out.sort(function(a, b){ return a.localeCompare(b, 'bg'); });
}

/* ─── Клиентски заявки (етап 4а) ───────────────────────── */
function mnAddDays(d, n){
  var p = String(d).split('-'), x = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
  return x.getUTCFullYear() + '-' + mnPad(x.getUTCMonth() + 1) + '-' + mnPad(x.getUTCDate());
}
function mnCoKey(v){ return String(v == null ? '' : v).trim(); }
/* Кодовете на заявката: items[].sap, а при стар запис без items — колоната sap. */
function mnCoCodes(o){
  var its = Array.isArray(o.items) && o.items.length ? o.items.map(function(it){ return it && it.sap; }) : [o.sap];
  var seen = {}, out = [];
  its.forEach(function(c){ var k = mnCoKey(c); if(k && !seen[k]){ seen[k] = 1; out.push(k); } });
  return out;
}
/* Чисто: заявки → индекс по обект + код. Отказаните и без валидна дата — вън. */
function mnCoBuildIdx(rows){
  var idx = {};
  (rows || []).forEach(function(o){
    if(!o || o.status === 'refused' || !/^\d{4}-\d{2}-\d{2}$/.test(String(o.date || ''))) return;
    mnCoCodes(o).forEach(function(c){
      var k = o.store_name + '\u0001' + c;
      (idx[k] = idx[k] || []).push(o);
    });
  });
  return idx;
}
/* Заявките за ред 955: същият обект, същият код, |дата − дата на минуса| ≤ 7. */
function mnCoMatches(r){
  var list = mnCoIdx[r.store_name + '\u0001' + mnCoKey(r.material)] || [];
  return list.filter(function(o){ return Math.abs(mnDays(r.posting_date, o.date)) <= MN_CO_DAYS; })
    .sort(function(a, b){ return String(a.date).localeCompare(String(b.date)) || String(a.in_num || '').localeCompare(String(b.in_num || ''), 'bg', { numeric: true }); });
}
/* Една заявка за показаните обекти и прозореца от дати. Вика се СЛЕД
   mnRender — таблицата не чака; при отговор се прерисува само #mn-body. */
function mnLoadCo(seq){
  var r955 = mnMovs.filter(function(m){ return String(m.mvt_type) === '955' && m.posting_date; });
  if(!r955.length){ mnCoIdx = {}; mnCoErr = false; return Promise.resolve(); }
  var stores = [], seen = {}, from = null, to = null;
  r955.forEach(function(m){
    if(!seen[m.store_name]){ seen[m.store_name] = 1; stores.push(m.store_name); }
    if(!from || m.posting_date < from) from = m.posting_date;
    if(!to || m.posting_date > to) to = m.posting_date;
  });
  var q = 'select=id,in_num,store_name,date,status,sap,items' +
    '&store_name=in.(' + stores.map(function(s){ return '"' + encodeURIComponent(s) + '"'; }).join(',') + ')' +
    '&date=gte.' + mnAddDays(from, -MN_CO_DAYS) + '&date=lte.' + mnAddDays(to, MN_CO_DAYS) + '&order=date.asc,id.asc';
  return sbGetAll('client_orders', q).then(function(rows){
    if(seq !== mnLoadSeq) return;
    mnCoErr = !!rows.partial;
    mnCoIdx = mnCoErr ? {} : mnCoBuildIdx(rows);
  }).catch(function(){
    if(seq !== mnLoadSeq) return;
    mnCoErr = true; mnCoIdx = {};
  }).then(function(){
    if(seq === mnLoadSeq && document.getElementById('mn-body')) mnRenderBody();
  });
}
/* ─── Вероятно незаприходена стока (етап 4б) ─────────── */
function mnUrNum(v){
  if(v === null || v === undefined || v === '') return null;
  var n = Number(v);
  return isFinite(n) ? n : null;
}
/* Липсата на ред от Разлики с ЛС, или null. И двете количества → документ −
   получено (> 0); само документ и категория undelivered → документът. */
function mnUrShort(d){
  var doc = mnUrNum(d.quantity), real = mnUrNum(d.quantity_received);
  if(doc !== null && real !== null) return doc - real > MN_EPS ? mnRound(doc - real) : null;
  if(doc !== null && real === null && d.difference_category === 'undelivered' && doc > MN_EPS) return mnRound(doc);
  return null;
}
/* Чисто: редове → два индекса по обект + код. */
function mnUrBuild(transit, diffs){
  var t = {}, d = {};
  (transit || []).forEach(function(g){
    if(!g || MN_UR_TRANSIT.indexOf(g.status) < 0) return;
    var c = mnCoKey(g.material_code);
    if(!c) return;
    var k = g.store_name + '\u0001' + c;
    (t[k] = t[k] || []).push(g);
  });
  (diffs || []).forEach(function(x){
    var rep = x && x.differences_reports;
    if(!x || x.status === 'received' || !rep || rep.direction !== 'interstore') return;
    var c = mnCoKey(x.material_code), sh = mnUrShort(x);
    if(!c || sh === null) return;
    var k = x.store_name + '\u0001' + c;
    (d[k] = d[k] || []).push({ line: x, short: sh, date: rep.doc_date || String(x.created_at || '').slice(0, 10) });
  });
  return { transit: t, diff: d };
}
function mnUrMatches(r){
  var k = r.store_name + '\u0001' + mnCoKey(r.material);
  var byDate = function(a, b){ return String(a).localeCompare(String(b)); };
  return {
    transit: (mnUrTransit[k] || []).slice().sort(function(a, b){ return byDate(a.doc_date, b.doc_date) || byDate(a.purchase_doc, b.purchase_doc); }),
    diff: (mnUrDiff[k] || []).slice().sort(function(a, b){ return byDate(a.date, b.date); })
  };
}
function mnUrStores(){
  var seen = {}, out = [];
  mnMovs.forEach(function(m){ if(String(m.mvt_type) === '955' && m.store_name && !seen[m.store_name]){ seen[m.store_name] = 1; out.push(m.store_name); } });
  return out;
}
/* Две заявки (стока на път, отворени разлики) за показаните обекти — СЛЕД
   mnRender. Разликите — ВСИЧКИ неприключени редове от трите вида (правилото е
   в stock-differences.js: SD_CLOSED_STATUSES / sdIsClosed); от тях етап 4б
   взима междускладовите липси (mnUrBuild), а „⚠️ Има отворена разлика" —
   всичко (mnOdBuild). Без stock-differences.js → разликите не се теглят и
   излиза сивият ред (в портала той винаги е зареден преди minusi.js). */
function mnLoadUr(seq){
  var stores = mnUrStores();
  if(!stores.length){ mnUrTransit = {}; mnUrDiff = {}; mnUrErr = false; mnOd = {}; mnOdErr = false; return Promise.resolve(); }
  var inS = 'store_name=in.(' + stores.map(function(s){ return '"' + encodeURIComponent(s) + '"'; }).join(',') + ')';
  var closed = typeof SD_CLOSED_STATUSES !== 'undefined' && typeof sdIsClosed === 'function' ? SD_CLOSED_STATUSES : null;
  return Promise.all([
    sbGetAll('goods_transit', 'select=id,store_name,material_code,purchase_doc,doc_date,remaining_qty,unit,status,reviewed_at&archived_at=is.null&status=in.(' + MN_UR_TRANSIT.join(',') + ')&' + inS + '&order=doc_date.asc,id.asc'),
    closed ? sbGetAll('stock_differences', 'select=id,report_id,store_name,material_code,quantity,quantity_received,difference_category,status,type,created_at,differences_reports(direction,doc_date,reviewed,email_pending)' +
      '&status=not.in.(' + closed.join(',') + ')&' + inS + '&order=created_at.asc,id.asc') : Promise.resolve(mnPartialEmpty())
  ]).then(function(rs){
    if(seq !== mnLoadSeq) return;
    mnUrErr = !!(rs[0].partial || rs[1].partial);
    mnOdErr = !!rs[1].partial;
    var b = mnUrBuild(rs[0].partial ? [] : rs[0], rs[1].partial ? [] : rs[1]);
    mnUrTransit = b.transit; mnUrDiff = b.diff;
    mnOd = mnOdErr ? {} : mnOdBuild(rs[1]);
  }).catch(function(){
    if(seq !== mnLoadSeq) return;
    mnUrErr = true; mnUrTransit = {}; mnUrDiff = {}; mnOdErr = true; mnOd = {};
  }).then(function(){
    if(seq === mnLoadSeq && document.getElementById('mn-body')) mnRenderBody();
  });
}
var MN_UR_WARN = '⚠ вероятно незаприходена стока';
/* „✕ Недоставена" (Стока на път, 04.11.2026): обектът е казал „няма я" —
   reviewed_at при status pending (или стар 'sent'); стар 'rejected' — същото.
   Решение Б на Тенчо (04.11.2026): в Минуси да личи, а не да изглежда „на път". */
function mnUrUndelivered(g){
  if(!g) return false;
  if(g.status === 'rejected') return true;
  return (g.status === 'pending' || g.status === 'sent') && !!g.reviewed_at;
}
function mnUrChipsHtml(r){
  var m = mnUrMatches(r);
  if(!m.transit.length && !m.diff.length) return '';
  var cs = 'display:inline-block;border-radius:4px;padding:0 4px;margin:1px 2px 0 0;';
  var h = '<div class="mn-ur" style="margin-top:3px;font-size:11px;">';
  m.transit.forEach(function(g){
    var und = mnUrUndelivered(g);
    h += '<span class="mn-ur-transit' + (und ? ' mn-ur-undelivered' : '') + '" style="' + cs + 'background:#fef3c7;color:#92400e;">' + (und ? '✕ Недоставена' : '🚚 На път') + ': ' + esc(g.purchase_doc || '—') +
      (g.doc_date ? ' от ' + esc(fmtDate(g.doc_date).slice(0, 5)) : '') + ' · ' + esc(mnFmtQty(Number(g.remaining_qty))) + (g.unit ? ' ' + esc(g.unit) : '') + '</span>';
  });
  /* Чипът „⚖️ Разлика ЛС" е слят с „⚠️ Има отворена разлика" (19.11.2026):
     същият ред от Разлики е там, със статуса и „Отвори в Разлики" — mnOdHtml. */
  return h + '<div class="mn-ur-warn" style="color:#b91c1c;font-weight:600;margin-top:2px;">' + MN_UR_WARN + '</div></div>';
}
/* ─── „⚠️ Има отворена разлика" (19.11.2026, Теодор — случай Пирдоп) ───
   Минус по код, за който СЪЩИЯТ обект има неприключен ред в Разлики — трите
   вида (interstore, supplier, wrong_receipt), по правилото на Разлики
   (sdIsClosed в stock-differences.js, не второ правило тук). Всеки ред:
   вид · дата на бланката · статус с надписа от Разлики · „Отвори в Разлики"
   (sdJumpToLine). Междускладова липса носи стария текст „⚖️ Разлика ЛС от
   <дд.мм> · липса N" (клас mn-ur-diff) — чипът от етап 4б е слят тук, а
   червеното „⚠ вероятно незаприходена стока" остава в mnUrChipsHtml. И в
   „📋 Дневен", и в „📦 По артикул"; за обекта и за офиса. Днес, Чек лист,
   bulletin-notify и send-scheduled-report НЕ го знаят (стъпка 1 от 3). */
function mnPartialEmpty(){ var e = []; e.partial = true; return e; }
/* ─── „🏷️ Проблемен артикул“ (етап 7б на Разлики, 19.11.2026; решение на
   Тенчо 22.10 — Минуси само чете регистъра) ───
   Минус по код, който е material_code ИЛИ reads_as_code на АКТИВЕН запис в
   problem_articles: значка с текста на кутийката от формата за подаване —
   ЕДНА логика, sdPaWarnText в stock-differences.js (зареден преди minusi.js),
   не копие. Регистърът се чете веднъж при първото отваряне на Минуси
   (sdLoadProblemArticles(true) — общият кеш sdPa на Разлики); паднало четене →
   празен регистър, console.error, без значка и без toast. Само на екрана —
   Excel, печатът, отчетът minus_multi и send-scheduled-report НЕ я знаят. */
var mnPaRead = false;
function mnLoadPa(seq){
  if(mnPaRead || typeof sdLoadProblemArticles !== 'function') return Promise.resolve();
  mnPaRead = true;
  return sdLoadProblemArticles(true).then(function(){
    if(seq === mnLoadSeq && document.getElementById('mn-body')) mnRenderBody();
  });
}
function mnPaHtml(material){
  if(typeof sdPaWarnText !== 'function') return '';
  var t = sdPaWarnText(material);
  if(!t) return '';
  return '<div class="mn-pa" style="margin-top:3px;font-size:11px;color:#713f12;white-space:normal;"><span class="mn-pa-badge" style="display:inline-block;background:#fef9c3;border:1px solid #facc15;border-radius:4px;padding:0 4px;font-weight:700;">🏷️ Проблемен артикул</span> ' + t + '</div>';
}
function mnOdBuild(rows){
  var idx = {};
  (rows || []).forEach(function(x){
    if(!x || sdIsClosed(x)) return;
    var c = mnCoKey(x.material_code);
    if(!c || !x.store_name) return;
    var rep = x.differences_reports || {};
    var dir = rep.direction || 'supplier';
    var k = x.store_name + '\u0001' + c;
    (idx[k] = idx[k] || []).push({ line: x, dir: dir, date: rep.doc_date || String(x.created_at || '').slice(0, 10),
      short: dir === 'interstore' ? mnUrShort(x) : null });
  });
  return idx;
}
function mnOdMatches(store, material){
  return (mnOd[store + '\u0001' + mnCoKey(material)] || []).slice().sort(function(a, b){
    return String(a.date).localeCompare(String(b.date)) || String(a.line.id).localeCompare(String(b.line.id), 'bg', { numeric: true });
  });
}
function mnOdStatusHtml(e){
  if(e.line.status === 'new') return '<span class="mn-od-status" style="color:#92400e;font-weight:600;">' + esc(SD_STATUS_NEW_LABEL) + '</span>';
  return '<span class="mn-od-status">' + sdRowStatusBadge(e.line, e.dir) + '</span>';
}
function mnOdHtml(store, material){
  var ms = mnOdMatches(store, material);
  if(!ms.length) return '';
  var cs = 'display:inline-block;border-radius:4px;padding:0 4px;margin:1px 2px 0 0;';
  return '<div class="mn-od" style="margin-top:3px;font-size:11px;"><div class="mn-od-warn" style="color:#b45309;font-weight:700;">⚠️ Има отворена разлика</div>' + ms.map(function(e){
    var d = e.date ? ' от ' + esc(fmtDate(e.date).slice(0, 5)) : '';
    var chip = e.short !== null
      ? '<span class="mn-ur-diff mn-od-chip" style="' + cs + 'background:#fee2e2;color:#991b1b;">⚖️ Разлика ЛС' + d + ' · липса ' + esc(mnFmtQty(e.short)) + '</span>'
      : '<span class="mn-od-chip" style="' + cs + 'background:#ffedd5;color:#9a3412;">' + esc(diffDirShortLabel(e.dir)) + d + '</span>';
    return '<div class="mn-od-item" data-sd-id="' + escAttr(String(e.line.id)) + '" style="margin-top:2px;">' + chip + ' ' + mnOdStatusHtml(e) +
      ' <button class="mn-od-open" data-sd-id="' + escAttr(String(e.line.id)) + '" onclick="mnOpenDiff(this.getAttribute(\'data-sd-id\'))" style="border:1px solid #b45309;background:#fff7ed;color:#b45309;border-radius:5px;padding:1px 8px;font-size:11px;font-weight:600;cursor:pointer;">Отвори в Разлики</button></div>';
  }).join('') + '</div>';
}
function mnOpenDiff(id){
  var hit = null;
  Object.keys(mnOd).forEach(function(k){ mnOd[k].forEach(function(e){ if(String(e.line.id) === String(id)) hit = e.line; }); });
  if(!hit || typeof sdJumpToLine !== 'function'){ toast('Редът от Разлики не е намерен', '#dc2626'); return false; }
  return sdJumpToLine(hit);
}
/* Excel / печат: „отворена разлика: <дата>[, <дата>]" или ''. */
function mnOdText(store, material){
  var ms = mnOdMatches(store, material);
  return ms.length ? 'отворена разлика: ' + ms.map(function(e){ return e.date ? fmtDate(e.date) : '—'; }).join(', ') : '';
}
function mnOdPrint(store, material){
  var t = mnOdText(store, material);
  return t ? '<br><span class="mn-p-od" style="color:#b45309;">' + mnP('⚠️ ' + t) + '</span>' : '';
}

/* Excel: '' / „на път: <док>[, <док>]" / „недоставена: <док>" / „разлика ЛС"
   (няколко — през „; "). */
function mnUrExcel(r){
  var m = mnUrMatches(r), p = [];
  var docs = function(und){ return m.transit.filter(function(g){ return mnUrUndelivered(g) === und; }).map(function(g){ return g.purchase_doc || '—'; }); };
  var onWay = docs(false), undd = docs(true);
  if(onWay.length) p.push('на път: ' + onWay.join(', '));
  if(undd.length) p.push('недоставена: ' + undd.join(', '));
  if(m.diff.length) p.push('разлика ЛС');
  return p.join('; ');
}
function mnUrPrint(r){
  var m = mnUrMatches(r);
  return m.transit.length || m.diff.length ? '<br><span class="mn-p-ur" style="color:#b91c1c;">' + mnP(MN_UR_WARN) + '</span>' : '';
}

/* Чип „🧾 КЗ <№> · <статус>" под описанието — пренася се, не разширява колоната. */
function mnCoChipsHtml(r){
  var ms = mnCoMatches(r);
  if(!ms.length) return '';
  var open = typeof openClientOrderDetail === 'function';
  return '<div class="mn-co" style="margin-top:3px;font-size:11px;">' + ms.map(function(o){
    return '<span class="mn-co-chip" data-co-id="' + escAttr(String(o.id)) + '"' +
      (open ? ' onclick="mnOpenCo(this.getAttribute(\'data-co-id\'))" title="Отвори заявката"' : '') +
      ' style="display:inline-block;background:#e0f2fe;color:#0369a1;border-radius:4px;padding:0 4px;margin:1px 2px 0 0;' + (open ? 'cursor:pointer;' : '') + '">🧾 КЗ ' +
      esc(o.in_num || '—') + ' · ' + esc(typeof statusLabel === 'function' ? statusLabel(o.status || 'pending') : (o.status || '')) + '</span>';
  }).join('') + '</div>';
}
/* Детайлът на заявката е в client-orders.js и търси реда в заредените масиви;
   тук се дочита пълният ред и се слага в _coNotifyRows — същият път, по който
   звънецът отваря заявка без зареден списък (notifications.js). */
function mnOpenCo(id){
  if(typeof openClientOrderDetail !== 'function') return Promise.resolve(false);
  return sbGetOk('client_orders', 'id=eq.' + encodeURIComponent(id) + '&select=*').then(function(res){
    var o = res && res.ok ? res.rows[0] : null;
    if(!o){ toast('Заявката не се зареди', '#dc2626'); return false; }
    if(typeof _coNotifyRows !== 'undefined' && _coNotifyRows) _coNotifyRows[String(o.id)] = o;
    openClientOrderDetail(o.id);
    return true;
  });
}
/* „↳ <№> / <дата>" под бележката — само за обекта, само при причина с requires_note. */
function mnCoPickHtml(id, reasonId){
  if(!reasonId || !mnReasonNeedsNote(reasonId)) return '';
  var r = null;
  mnMovs.forEach(function(m){ if(String(m.id) === String(id)) r = m; });
  if(!r) return '';
  return mnCoMatches(r).map(function(o){
    var lbl = (o.in_num || '—') + ' / ' + fmtDate(o.date);
    return '<button type="button" class="mn-co-use" data-co-txt="' + escAttrVal('КЗ ' + lbl) + '"' +
      ' onclick="mnCoUse(\'' + escAttr(String(id)) + '\',this.getAttribute(\'data-co-txt\'))"' +
      ' style="display:block;max-width:' + MN_W.note + 'px;white-space:normal;text-align:left;margin-top:3px;font-size:11px;padding:1px 5px;border:1px solid #7dd3fc;background:#f0f9ff;color:#0369a1;border-radius:4px;cursor:pointer;">↳ ' + esc(lbl) + '</button>';
  }).join('');
}
function mnCoPickToggle(id, reasonId){
  var el = document.getElementById('mn-co-pick-' + id);
  if(el) el.innerHTML = mnCoPickHtml(id, reasonId);
}
/* Попълва бележката — не записва; „Запази" остава отделно. */
function mnCoUse(id, txt){
  var e = document.getElementById('mn-note-' + id);
  if(e) e.value = txt;
}

/* ─── Рендер ───────────────────────────────────────────── */
function mnReasonLabel(id){
  for(var i = 0; i < mnReasons.length; i++) if(String(mnReasons[i].id) === String(id)) return mnReasons[i].label;
  return '';
}
function mnCaptureDrafts(){
  var root = document.getElementById('mod-minusi');
  if(!root) return;
  root.querySelectorAll('tr[data-mn-id]').forEach(function(tr){
    var id = tr.getAttribute('data-mn-id');
    var g = function(p){ var e = document.getElementById(p + id); return e ? e.value : null; };
    /* Коментарът на офиса — пази се при прерисуване (цените идват след таблицата). */
    var cc = g('mn-cocmt-');
    if(cc != null){
      var row = null;
      mnMovs.forEach(function(m){ if(String(m.id) === String(id)) row = m; });
      if(row && cc !== (row.co_comment || '')) mnCoCmtDraft[id] = cc; else delete mnCoCmtDraft[id];
    }
    if(g('mn-code-') == null) return;
    mnDraft[id] = { real_code: g('mn-code-'), reason_id: g('mn-reason-'), employee_name: g('mn-emp-'), note: g('mn-note-'), action: g('mn-action-') };
  });
}
function mnRender(){
  var el = document.getElementById('mod-minusi');
  if(!el) return;
  mnCaptureDrafts();
  var h = mnTitle();
  if(mnIsStoreUser() && !mnStoreOn(mnStore)){
    el.innerHTML = h + '<div id="mn-off" class="card" style="color:#64748b;">Модулът още не е включен за вашия обект.</div>';
    mnSetBadge(0);
    return;
  }
  if(mnIsCO()) h += mnUploadHtml();
  var calc = mnCompute(mnMovs, mnThresholds);
  if(mnIsStoreUser()) mnSetBadge(calc.open.filter(mnUnfilled).length);
  h += '<div class="card" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">';
  if(mnIsCO()){
    h += '<label style="font-weight:600;">Обект:</label><select id="mn-store" onchange="mnSetStore(this.value)">';
    h += '<option value="' + MN_ALL + '"' + (mnIsAll() ? ' selected' : '') + '>Всички обекти</option>';
    mnStoreList().forEach(function(s){ h += '<option value="' + escAttr(s) + '"' + (s === mnStore ? ' selected' : '') + '>' + esc(s) + (mnStoreOn(s) ? '' : ' (не е включен)') + '</option>'; });
    h += '</select>';
  } else h += '<b>' + esc(mnStore) + '</b>';
  h += '<button id="mn-v-daily" class="filter-btn' + (mnView === 'daily' ? ' active' : '') + '" onclick="mnSetView(\'daily\')">📋 Дневен (общо ' + calc.all.length + ' · незакрити ' + calc.open.length + ')</button>';
  h += '<button id="mn-v-bymat" class="filter-btn' + (mnView === 'bymat' ? ' active' : '') + '" onclick="mnSetView(\'bymat\')">📦 Незакрити по артикул (' + calc.byMat.length + ')</button>';
  if(mnView === 'daily'){
    h += '<label style="margin-left:auto;"><input type="checkbox" id="mn-onlyopen"' + (mnOnlyOpen ? ' checked' : '') + ' onchange="mnSetOnlyOpen(this.checked)"> само незакрити</label>';
    if(mnIsCO()){
      var nUnf = (mnOnlyOpen ? calc.open : calc.all).filter(mnUnfilledCo).length;
      h += '<label><input type="checkbox" id="mn-unfilled"' + (mnOnlyUnfilled ? ' checked' : '') + ' onchange="mnSetUnfilled(this.checked)"> само непопълнени (' + nUnf + ')</label>';
      h += '<label><input type="checkbox" id="mn-preoc"' + (mnOnlyPreoc ? ' checked' : '') + ' onchange="mnSetPreoc(this.checked)"> само с преоценени (<span id="mn-preoc-n">' + mnPreocCount(calc) + '</span>)</label>';
    }
  }
  h += '<input id="mn-search" type="search" placeholder="🔍 Код" value="' + escAttrVal(mnSearch) + '" oninput="mnSetSearch(this.value)" style="width:140px;">';
  h += '<button id="mn-excel" class="filter-btn" onclick="mnExportExcel()">📥 Excel</button>';
  h += '<button id="mn-print" class="filter-btn" onclick="mnPrint()">🖨️ Печат</button>';
  if(mnView === 'daily') h += mnRevBtnHtml(calc);
  h += '</div>';
  /* Таблиците са в #mn-body — търсенето прерисува само тях, за да не губи
     полето фокуса при всяка буква. */
  h += mnHelpHtml();
  h += '<div id="mn-body">' + mnBodyHtml(calc) + '</div>';
  el.innerHTML = h;
  mnTopScroll();
  mnNamesLoad();
}
/* „💡 Какво да проверим" (Миглена, 13.11.2026 — „За тенчо жокер минуси.xlsx"):
   помощ за обекта, докато попълва причината. ЕДИН източник — MN_HELP. Само
   показване: затворен по подразбиране, състоянието е в паметта (не в
   localStorage), за обекта и за офиса, над таблицата и в двата изгледа. Не е в
   печата, нито в Excel. Отделно „💡" до менюто с причината НЯМА: менюто е с
   фиксирана ширина 180px, защото „Запази" излизаше извън картата (21.10.2026). */
var MN_HELP = {
  title: 'Какво да проверим, когато имаме недостиг на артикул — маркиран на каса артикул, който няма наличност по система',
  items: [
    'Има ли още физически налични',
    'Етикет на артикула, етикет в търговска зала',
    'Откъде идва — внос Темакс / логистичен склад или от доставчик',
    'Има ли неприета входяща доставка, подавана разлика',
    'Провери последния прием',
    'Сходен артикул — различен цвят, близък размер, съседният артикул на регала',
    'Ръчна стокова бележка',
    'Провери камери в часа на продажбата',
    'Провери за преоценен артикул',
    'Провери последна ревизия'
  ]
};
var mnHelpOpen = false;
/* Жълтото на SAP банера в Клиентски заявки (renderCoSapBanner) — Миглена,
   20.11.2026: сивият бутон „не се вижда, ще го пропускат“. Inline стилът бие
   .filter-btn и .filter-btn.active, затова и отвореният бутон остава жълт. */
var MN_HELP_YELLOW = 'background:#fffbeb;border:2px solid #fde68a;color:#92400e;';
function mnHelpHtml(){
  var h = '<div id="mn-help" class="card" style="padding:8px 12px;">' +
    '<button id="mn-help-btn" class="filter-btn' + (mnHelpOpen ? ' active' : '') + '" style="' + MN_HELP_YELLOW + 'font-weight:600;font-size:13px;max-width:100%;white-space:normal;text-align:left;" aria-expanded="' + (mnHelpOpen ? 'true' : 'false') + '" onclick="mnHelpToggle()">💡 Какво да проверим ' + (mnHelpOpen ? '▴' : '▾') + '</button>';
  if(mnHelpOpen){
    h += '<div id="mn-help-body" style="' + MN_HELP_YELLOW + 'border-radius:8px;padding:8px 12px;margin-top:8px;font-size:13px;line-height:1.45;overflow-wrap:anywhere;"><div style="font-weight:700;margin-bottom:4px;">' + esc(MN_HELP.title) + '</div><ol style="margin:0;padding-left:22px;">' +
      MN_HELP.items.map(function(t){ return '<li>' + esc(t) + '</li>'; }).join('') + '</ol></div>';
  }
  return h + '</div>';
}
/* Само блокът се прерисува — таблицата и незаписаното в нея остават. */
function mnHelpToggle(){
  mnHelpOpen = !mnHelpOpen;
  var el = document.getElementById('mn-help');
  if(el) el.outerHTML = mnHelpHtml();
}
/* Редовете на текущия изглед — с отметките и търсенето. Общо за екрана,
   Excel и печата, за да не се разминат. */
function mnMatchSearch(r, daily){
  var q = String(mnSearch || '').trim().toLowerCase();
  if(!q) return true;
  if(String(r.material == null ? '' : r.material).toLowerCase().indexOf(q) >= 0) return true;
  if(!daily) return false;
  if(String(r.real_code == null ? '' : r.real_code).toLowerCase().indexOf(q) >= 0) return true;
  return mnCoMatches(r).some(function(o){ return String(o.in_num || '').toLowerCase().indexOf(q) >= 0; });
}
function mnViewRows(calc){
  if(mnView === 'bymat') return calc.byMat.filter(function(r){ return mnMatchSearch(r, false); });
  var rows = calc.all;
  if(mnOnlyOpen) rows = rows.filter(function(r){ return r._state === 'open'; });
  /* „Непопълнен" е и повторение с причина, но без действие. */
  if(mnIsCO() && mnOnlyUnfilled) rows = rows.filter(mnUnfilledCo);
  if(mnIsCO() && mnOnlyPreoc){ var dOf = mnRevDescOf(); rows = rows.filter(function(r){ return mnPreocRow(r, dOf); }); }
  return rows.filter(function(r){ return mnMatchSearch(r, true); });
}
/* „Само с преоценени" (Миглена, 27.11.2026): незакрит минус, при който
   материалът ИЛИ някой от заметнатите кодове (mnRevRealCodes) е преоценен.
   Разпознаването — само mnRevIsPreoc (описание / категория / име в каталога).
   descOf = mnRevDescOf() — строи се веднъж на списък, не на ред. */
function mnPreocRow(r, descOf){
  if(r._state !== 'open') return false;
  var mat = mnCoKey(r.material);
  var is = function(c){ return !!c && mnRevIsPreoc({ code: c, desc: descOf[c] || '' }); };
  if(is(mat)) return true;
  return mnRevRealCodes(mnCoKey(r.real_code)).some(is);
}
/* Броят в етикета — с „само непопълнени", без търсенето (като брояча му). */
function mnPreocCount(calc){
  var rows = calc.all;
  if(mnOnlyUnfilled) rows = rows.filter(mnUnfilled);
  var dOf = mnRevDescOf();
  return rows.filter(function(r){ return mnPreocRow(r, dOf); }).length;
}
/* Каталогът за кодовете на незакритите редове — СЛЕД mnRender, само офисът;
   таблицата не чака. Гърми → само по описание + сивият ред. */
function mnLoadPreocCat(seq){
  if(!mnIsCO()) return Promise.resolve();
  var e = [];
  mnCompute(mnMovs, mnThresholds).open.forEach(function(r){
    var mat = mnCoKey(r.material);
    if(mat) e.push({ code: mat });
    mnRevRealCodes(mnCoKey(r.real_code)).forEach(function(c){ e.push({ code: c }); });
  });
  return mnRevLoadCat(e).then(function(){
    if(seq !== mnLoadSeq || !document.getElementById('mn-body')) return;
    mnRenderBody();
    var n = document.getElementById('mn-preoc-n');
    if(n) n.textContent = String(mnPreocCount(mnCompute(mnMovs, mnThresholds)));
  });
}
function mnBodyHtml(calc){
  var rows = mnViewRows(calc);
  var tbl = mnView === 'bymat' ? mnByMatHtml(rows) : mnDailyHtml(rows);
  var h = '';
  if(mnOdErr) h = '<div id="mn-od-err" style="color:#94a3b8;font-size:12px;margin:0 0 6px 4px;">Разликите не се заредиха</div>' + h;
  if(mnView === 'daily' && mnUrErr) h = '<div id="mn-ur-err" style="color:#94a3b8;font-size:12px;margin:0 0 6px 4px;">Стоката на път / разликите не се заредиха</div>' + h;
  if(mnView === 'daily' && mnIsCO() && mnPriceState === 'err') h = '<div id="mn-price-err" style="color:#94a3b8;font-size:12px;margin:0 0 6px 4px;">Цените не се заредиха</div>' + h;
  if(mnView === 'daily' && mnIsCO() && mnOnlyPreoc && mnRevCatFail) h = '<div id="mn-preoc-catfail" style="color:#94a3b8;font-size:12px;margin:0 0 6px 4px;">Каталогът не се зареди — преоценените се разпознават само по описание</div>' + h;
  if(mnView === 'daily' && mnCoErr) h = '<div id="mn-co-err" style="color:#94a3b8;font-size:12px;margin:0 0 6px 4px;">Клиентските заявки не се заредиха</div>' + h;
  /* Свръхсторното е грешка на магазина — вижда го и обектът (Миглена, 21.10.2026).
     Над таблицата, под сивите редове — отдолу обектите го пропускаха (Тенчо, 07.12.2026). */
  var early = mnIsCO() ? calc.early : mnEarlyRecent(calc.early);
  if(calc.over.length || early.length) h += mnOverHtml(calc.over, early);
  return h + tbl;
}
/* Обектът вижда в карето само сторната преди минуса, чийто 955 е от последните
   7 дни (днес − 6 нататък, местна дата); по-старите остават като червения
   надпис на реда. Офисът — целия списък. calc.early не се реже (Тенчо, 09.12.2026). */
function mnEarlyRecent(early){
  var from = mnAddDays(today(), -6);
  return (early || []).filter(function(e){ return String(e.row.posting_date).slice(0, 10) >= from; });
}
function mnRenderBody(){
  var b = document.getElementById('mn-body');
  if(!b){ mnRender(); return; }
  mnCaptureDrafts();
  b.innerHTML = mnBodyHtml(mnCompute(mnMovs, mnThresholds));
  mnTopScroll();
  mnNamesLoad();
}
function mnUploadHtml(){
  var h = '<div class="card" id="mn-upload">';
  h += '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;"><b>Качване от SAP (MB51, лист „от САП“)</b>';
  h += '<label class="btn btn-green" style="cursor:pointer;">📤 Качи файл<input type="file" id="mn-file" accept=".xlsx,.xls,.csv" style="display:none;" onchange="mnImportFile(this)"></label>';
  if(mnLastUpload) h += '<span style="color:#64748b;font-size:13px;">Последно: ' + esc(mnFmtTs(mnLastUpload.uploaded_at)) + ' · ' + esc(mnLastUpload.uploaded_by || '') + ' · ' + esc(mnLastUpload.file_name || '') + ' · нови ' + esc(String(mnLastUpload.rows_new == null ? '—' : mnLastUpload.rows_new)) + '</span>';
  h += '</div>';
  if(mnReport) h += mnReportHtml(mnReport);
  return h + '</div>';
}
function mnReportHtml(r){
  var h = '<div id="mn-upload-report" style="margin-top:8px;font-size:13px;line-height:1.6;">';
  h += '<div>Файл: <b>' + esc(r.file) + '</b>' + (r.dateFrom ? ' · период ' + esc(fmtDate(r.dateFrom)) + ' – ' + esc(fmtDate(r.dateTo)) : '') + '</div>';
  h += '<div>Общо редове: <b id="mn-rep-total">' + r.total + '</b> · 955/956: <b>' + r.valid + '</b> · нови: <b id="mn-rep-new">' + r.inserted + '</b> · вече качени: <b id="mn-rep-already">' + r.already + '</b></div>';
  var oth = Object.keys(r.other);
  if(oth.length) h += '<div id="mn-rep-other">Други видове движение: ' + oth.map(function(k){ return esc(k) + ' × ' + r.other[k]; }).join(', ') + ' — не се ползват</div>';
  var unk = Object.keys(r.unknown);
  if(unk.length) h += '<div id="mn-rep-unknown" style="color:#b91c1c;font-weight:600;">⚠ Непознат завод — НЕ са записани: ' + unk.map(function(k){ return 'завод ' + esc(k) + ' × ' + r.unknown[k] + ' реда'; }).join(', ') + '</div>';
  if(r.bad) h += '<div style="color:#b91c1c;">⚠ Невалидни редове (без дата / количество / документ): ' + r.bad + '</div>';
  if(r.dupes) h += '<div style="color:#64748b;">Повторени в самия файл: ' + r.dupes + '</div>';
  if(r.failed) h += '<div id="mn-rep-failed" style="color:#b91c1c;font-weight:600;">⚠ Незаписани поради грешка: ' + r.failed + ' — качи файла пак</div>';
  return h + '</div>';
}
/* Ширина на „Дневен“ (Тенчо, 31.12.2026: „Запази“ и колоните на офиса бяха
   отрязани вдясно — 1598 px при място ~1190 px в картата на екран 1280).
   Мерките са px; пълният текст на причината е в title на менюто. */
var MN_W = { desc: 180, code: 85, name: 95, reason: 125, emp: 80, note: 90 };
var MN_DAILY_CSS = '<style>#mn-daily th,#mn-daily td{padding-left:4px;padding-right:4px;}#mn-daily th{white-space:normal;}</style>';
/* Горна лента за превъртане — само при „Всички обекти“ и само ако таблицата не
   се побира: долната е под всички редове и не се вижда. */
function mnTopScrollNeed(contentW, viewW){ return contentW > viewW + 1; }
function mnTopScroll(){
  var bar = document.getElementById('mn-hscroll'), card = document.getElementById('mn-daily-card');
  if(!bar || !card) return;
  var need = mnTopScrollNeed(card.scrollWidth, card.clientWidth);
  bar.style.display = need ? 'block' : 'none';
  if(!need) return;
  bar.firstChild.style.width = card.scrollWidth + 'px';
  bar.scrollLeft = card.scrollLeft;
}
/* Равна стойност не вдига ново събитие — двете ленти не се гонят. */
function mnScrollSync(from, toId){
  var to = document.getElementById(toId);
  if(to && to.scrollLeft !== from.scrollLeft) to.scrollLeft = from.scrollLeft;
}
window.addEventListener('resize', mnTopScroll);
function mnDailyHtml(rows){
  if(!rows.length) return '<div class="card" id="mn-empty" style="color:#64748b;">' + (mnSearch.trim() ? 'Няма редове за „' + esc(mnSearch.trim()) + '“.' : mnOnlyOpen ? 'Няма незакрити минуси.' : 'Няма минуси.') + '</div>';
  var fill = mnCanFill(), all = mnIsAll(), co = mnIsCO();
  var yel = 'background:#fef9c3;';
  var h = (all ? '<div id="mn-hscroll" style="display:none;overflow-x:auto;margin:0 1px 4px;" onscroll="mnScrollSync(this,\'mn-daily-card\')"><div style="height:1px;"></div></div>' : '') +
    '<div class="card" id="mn-daily-card" style="overflow-x:auto;"' + (all ? ' onscroll="mnScrollSync(this,\'mn-hscroll\')"' : '') + '>' + MN_DAILY_CSS + '<table id="mn-daily"><thead><tr>' + (all ? '<th>Обект</th>' : '') + '<th>Материал</th><th>Описание</th><th>Дата</th><th>Количество</th><th style="width:90px;">Състояние</th>';
  h += '<th style="' + yel + '">Заметнат код</th><th style="' + yel + '">Причина</th><th style="' + yel + '">Име на служител</th><th style="' + yel + '">Бележка</th><th></th>' +
    (co ? mnValHeadHtml() : '') + '</tr></thead><tbody>';
  var tot = { minus: 0, real: 0, diff: 0, nMinus: 0, nReal: 0, nDiff: 0 };
  rows.forEach(function(r){
    var id = String(r.id), done = r.reason_id != null;
    var d = mnDraft[id] || {};
    var val = function(k){ return d[k] != null ? d[k] : (r[k] == null ? '' : r[k]); };
    /* Закритите и под прага — сив текст; жълтите колони си остават жълти. */
    var gray = r._state === 'open' ? '' : ' style="color:#94a3b8;"';
    h += '<tr data-mn-id="' + escAttr(id) + '" id="mn-row-' + escAttr(id) + '" class="mn-st-' + escAttr(r._state || 'open') + '"' + gray + '>' + (all ? '<td class="mn-store">' + esc(r.store_name) + '</td>' : '') + '<td>' + esc(r.material) + '</td><td><div class="mn-desc" style="max-width:' + MN_W.desc + 'px;white-space:normal;overflow-wrap:break-word;">' + esc(r.material_desc) + mnBadgeHtml(r) + mnCoChipsHtml(r) + mnUrChipsHtml(r) + mnOdHtml(r.store_name, r.material) + mnPaHtml(r.material) + '</div></td><td>' + esc(fmtDate(r.posting_date)) + '</td>';
    /* Мерната единица е в „Количество", „Състояние" се пренася на два реда,
       служител / бележка — тесни (MN_W): с отделна колона „Мерна ед." таблицата беше
       1342 px срещу карта 1246 и „Запази" излизаше навън (Playwright, 22.10). */
    h += '<td class="mn-qty" style="text-align:right;white-space:nowrap;">' + esc(mnFmtQty(Number(r.qty))) + (r.uom ? ' ' + esc(r.uom) : '') + '</td>';
    h += '<td class="mn-state"' + (r._early ? ' style="color:#b91c1c;font-weight:600;"' : '') + '>' + esc(mnStateText(r)) + '</td>';
    /* Заключване (08.12.2026): обектът вижда заключения ред с disabled полета,
       без „Запази" и със сив надпис; admin пише по закрит и по попълнен
       незакрит ред (mnRowEditable, 09.12.2026). */
    var ed = mnRowEditable(r), dis = ed.ok ? '' : ' disabled';
    if(ed.ok || fill){
      /* Името на заметнатия код (09.12.2026) — под полето, при писане (пауза
         400 ms) и при напускане; само показва, записа не спира. */
      h += '<td style="' + yel + '"><input id="mn-code-' + escAttr(id) + '" value="' + escAttrVal(val('real_code')) + '" style="width:' + MN_W.code + 'px;"' + dis +
        ' oninput="mnNameInput(\'' + escAttr(id) + '\')" onblur="mnNameNow(\'' + escAttr(id) + '\')">' + mnNameBoxHtml(id, val('real_code'), false) + '</td>';
      var cur = String(val('reason_id'));
      /* Фиксирана ширина: най-дългата причина разтягаше менюто до ~378 px и
         „Запази“ излизаше извън картата (21.10.2026). Целият текст — в title. */
      h += '<td style="' + yel + '"><select id="mn-reason-' + escAttr(id) + '" style="width:' + MN_W.reason + 'px;max-width:' + MN_W.reason + 'px;" title="' + escAttrVal(mnReasonLabel(cur)) + '"' + dis +
        ' onchange="this.title=this.value?this.options[this.selectedIndex].text:\'\';mnCoPickToggle(\'' + escAttr(id) + '\',this.value)"><option value="">— избери —</option>';
      mnReasons.forEach(function(x){
        if(x.active === false && String(x.id) !== cur) return;
        h += '<option value="' + escAttr(String(x.id)) + '"' + (String(x.id) === cur ? ' selected' : '') + '>' + esc(x.label) + '</option>';
      });
      h += '</select></td>';
      h += '<td style="' + yel + '"><input id="mn-emp-' + escAttr(id) + '" value="' + escAttrVal(val('employee_name')) + '" style="width:' + MN_W.emp + 'px;"' + dis + '></td>';
      /* „Действие" — само на повторенията, под „Бележка" (без нова колона);
         при многократен минус — „Становище" (същата колона action). */
      h += '<td style="' + yel + '"><input id="mn-note-' + escAttr(id) + '" value="' + escAttrVal(val('note')) + '" style="width:' + MN_W.note + 'px;"' + dis + '>' +
        (mnNoteMissing(r) ? MN_NOTE_MISSING : '') +
        (ed.ok ? '<div id="mn-co-pick-' + escAttr(id) + '">' + mnCoPickHtml(id, cur) + '</div>' : '') +
        (r._multi ? '<div class="mn-action-lbl" style="font-size:11px;font-weight:600;color:#c2410c;margin-top:4px;">Становище</div>' : '') +
        (r._repeat || r._multi || r._coMulti ? '<input id="mn-action-' + escAttr(id) + '" value="' + escAttrVal(val('action')) + '" placeholder="' +
          (mnIsCoReason(r) ? (r._coMulti ? 'Становище (по желание)' : 'Действие (по желание)') : r._multi ? 'Становище' : 'Действие срещу повторение') +
          '" style="width:' + MN_W.note + 'px;display:block;margin-top:' + (r._multi ? '1' : '4') + 'px;"' + dis + '>' : '') + '</td>';
      h += '<td class="mn-act">' + (done ? '<span class="mn-done" title="' + escAttr('Попълнено: ' + (r.filled_by || '') + ' ' + mnFmtTs(r.filled_at)) + '">✅</span> ' : '') +
        (ed.ok ? '<button class="btn btn-green" title="Запиши" style="padding:5px 7px;font-size:12px;" onclick="mnSave(\'' + escAttr(id) + '\')">Запази</button>' : mnLockHtml(ed)) + '</td>';
    } else {
      h += '<td>' + esc(r.real_code || '') + mnNameBoxHtml(id, r.real_code, true) + '</td><td>' + esc(mnReasonLabel(r.reason_id)) + '</td><td>' + esc(r.employee_name || '') + '</td><td>' + esc(r.note || '') +
        (mnNoteMissing(r) ? MN_NOTE_MISSING : '') +
        (r.action ? '<div class="mn-action-txt" style="margin-top:2px;">' + mnActionLabel(r) + ': ' + esc(r.action) + '</div>' : '') + '</td>';
      h += '<td>' + (done ? '<span class="mn-done" title="' + escAttr((r.filled_by || '') + ' ' + mnFmtTs(r.filled_at)) + '">✅</span>' : '') + '</td>';
    }
    if(co) h += mnValCellsHtml(r, tot);
    h += '</tr>';
    /* „Коментар (офис)" — обектът го вижда само за четене, под реда, ако има
       текст (09.12.2026, решение 6). Офисът — полето и 💾 в оранжевите колони. */
    var occ = co ? '' : String(r.co_comment || '').trim();
    if(occ) h += '<tr class="mn-cocmt-ro-row" data-mn-of="' + escAttr(id) + '"><td colspan="' + ((all ? 1 : 0) + 10) + '" style="padding-top:0;">' +
      '<div class="mn-cocmt-ro" style="font-size:12px;color:#1e40af;background:#eff6ff;border-radius:5px;padding:3px 8px;">💬 Офис: ' + esc(occ) + '</div></td></tr>';
  });
  return h + '</tbody>' + (co ? '<tfoot>' + mnValTotalHtml(tot, (all ? 1 : 0) + 10) + '</tfoot>' : '') + '</table></div>';
}

/* ─── Суми по продажни цени — САМО за офиса (Минуси, т.3, 09.11.2026) ─────
   Искане на Миглена 06.11 (оранжевите колони в „за корекции“); решение от
   21.10: обектът НЕ вижда суми — при него нито колони, нито заявка към цените.
   Цените — product_catalog.sale_price / sale_price_unit (VKP2, admin.js).
   · „Стойност минус“ = незакрития остатък (_rest) × цената на материала;
   · „Стойност заметнат“ = същият остатък × цената на real_code, само ако
     заметнатият е ЕДИН код (mnRevRealCodes); няколко или празно → „—“;
   · „Разлика“ = минус − заметнат, само когато има и двете;
   · без цена → „—“ и „няма цена“; мярката на цената ≠ мярката на минуса
     (mnNormUom) → „⚠ мярка“ с двете единици в title;
   · ред „Общо“ за показаните редове; „Коментар (офис)“ — co_comment, отделен
     PATCH (mnSaveCoComment), не през mnSave.
   Печат, „По артикул“, известията, отчетите, „Днес“ — без суми. */
var mnPrices = {};          /* sap_code → { price, unit } (само при офиса) */
var mnPriceState = 'idle';  /* 'idle' | 'loading' | 'ok' | 'err' */
var mnCoCmtDraft = {};      /* id → незаписан коментар на офиса */
var MN_PRICE_BATCH = 150;
/* Заметнатият код, ако е ТОЧНО един (правилото на темплейта за ревизия). */
function mnRealOne(r){
  var c = mnRevRealCodes(mnCoKey(r.real_code));
  return c.length === 1 ? c[0] : null;
}
function mnPriceCodes(rows){
  var seen = {}, out = [];
  var add = function(c){ c = mnCoKey(c); if(c && !seen[c]){ seen[c] = 1; out.push(c); } };
  (rows || []).forEach(function(r){ if(String(r.mvt_type) !== '955') return; add(r.material); var one = mnRealOne(r); if(one) add(one); });
  return out;
}
/* Цените за кодовете в изгледа, на порции — СЛЕД mnRender. Само офисът. */
function mnLoadPrices(seq){
  if(!mnIsCO()){ mnPrices = {}; mnPriceState = 'idle'; return Promise.resolve(); }
  var codes = mnPriceCodes(mnMovs);
  if(!codes.length){ mnPrices = {}; mnPriceState = 'ok'; return Promise.resolve(); }
  mnPriceState = 'loading';
  var parts = [];
  for(var i = 0; i < codes.length; i += MN_PRICE_BATCH) parts.push(codes.slice(i, i + MN_PRICE_BATCH));
  return Promise.all(parts.map(function(p){
    return sbGetOk('product_catalog', 'select=sap_code,sale_price,sale_price_unit&sap_code=in.(' +
      p.map(function(c){ return '"' + encodeURIComponent(c) + '"'; }).join(',') + ')');
  })).then(function(rs){
    if(seq !== mnLoadSeq) return;
    if(rs.some(function(r){ return !r || !r.ok; })){ mnPrices = {}; mnPriceState = 'err'; return; }
    var m = {};
    rs.forEach(function(r){ r.rows.forEach(function(x){
      if(x && x.sale_price != null && isFinite(Number(x.sale_price))) m[mnCoKey(x.sap_code)] = { price: Number(x.sale_price), unit: x.sale_price_unit || '' };
    }); });
    mnPrices = m; mnPriceState = 'ok';
  }).catch(function(){
    if(seq !== mnLoadSeq) return;
    mnPrices = {}; mnPriceState = 'err';
  }).then(function(){
    if(seq === mnLoadSeq && document.getElementById('mn-body')) mnRenderBody();
  });
}
/* Чисто: ред → { minus, real, diff, minusWarn, realWarn, noMinus, noReal, realMulti } (суми в евро, неокръглени). */
function mnValRow(r){
  var rest = Number(r._rest) || 0, out = { minus: null, real: null, diff: null };
  var pm = mnPrices[mnCoKey(r.material)];
  out.noMinus = !pm;
  if(pm){ out.minus = rest * pm.price; out.minusWarn = mnValUomWarn(pm.unit, r.uom); }
  var raw = mnCoKey(r.real_code), one = mnRealOne(r);
  out.realMulti = !!raw && !one;
  if(one){
    var pr = mnPrices[one];
    out.noReal = !pr;
    if(pr){ out.real = rest * pr.price; out.realWarn = mnValUomWarn(pr.unit, r.uom); }
  }
  /* Разликата — от закръглените до 2 знака стойности, каквито се виждат (проверка
     на живо 09.11: 0,85 ЛМ даваше −0,43 при 2,97 − 3,39). */
  if(out.minus != null && out.real != null) out.diff = Math.round(out.minus * 100) / 100 - Math.round(out.real * 100) / 100;
  return out;
}
/* null — мерките съвпадат (или някоя липсва); иначе текстът за title. */
function mnValUomWarn(priceUnit, uom){
  if(!priceUnit || !uom || mnNormUom(priceUnit) === mnNormUom(uom)) return null;
  return 'цена за ' + priceUnit + ' · минус в ' + uom;
}
function mnFmtEur(n){
  if(n == null || !isFinite(n)) return '';
  var v = Math.round(n * 100) / 100;
  return (v < 0 ? '−' : '') + Math.abs(v).toFixed(2).replace('.', ',') + ' €';
}
/* Ширина (мерено в браузър при 1280px, ГД, 195 реда, 09.11.2026): с nowrap на
   заглавията (глобалното th от index.html) и поле 130px таблицата беше 1392px
   при карта 1231px. Заглавията се пренасят, полето е 76px с „💾“ отдолу → 1227px. */
function mnValHeadHtml(){
  var o = 'background:#ffedd5;white-space:normal;';
  return '<th class="mn-val-h" style="' + o + '">Стойност минус</th><th class="mn-val-h" style="' + o + '">Стойност заметнат</th>' +
    '<th class="mn-val-h" style="' + o + '">Разлика</th><th class="mn-val-h" style="' + o + '">Коментар (офис)</th>';
}
var MN_NO_PRICE = '<div class="mn-noprice" style="color:#94a3b8;font-size:11px;">няма цена</div>';
function mnValCell(cls, n, warn, none){
  if(mnPriceState === 'loading' || mnPriceState === 'idle') return '<td class="' + cls + '" style="color:#94a3b8;text-align:right;">…</td>';
  /* Цените не са заредени — не е „няма цена“, а не знаем (сивият ред горе го казва). */
  if(mnPriceState === 'err') return '<td class="' + cls + '" style="text-align:right;color:#94a3b8;">—</td>';
  if(n == null) return '<td class="' + cls + '" style="text-align:right;color:#94a3b8;">—' + (none || '') + '</td>';
  return '<td class="' + cls + '" style="text-align:right;white-space:nowrap;">' + esc(mnFmtEur(n)) +
    (warn ? '<div class="mn-uom-warn" title="' + escAttrVal(warn) + '" style="color:#b45309;font-size:11px;">⚠ мярка</div>' : '') + '</td>';
}
function mnValCellsHtml(r, tot){
  var v = mnValRow(r), id = String(r.id);
  if(mnPriceState === 'ok'){
    if(v.minus != null){ tot.minus += v.minus; tot.nMinus++; }
    if(v.real != null){ tot.real += v.real; tot.nReal++; }
    if(v.diff != null){ tot.diff += v.diff; tot.nDiff++; }
  }
  var cmt = Object.prototype.hasOwnProperty.call(mnCoCmtDraft, id) ? mnCoCmtDraft[id] : (r.co_comment || '');
  return mnValCell('mn-val-minus', v.minus, v.minusWarn, v.noMinus ? MN_NO_PRICE : '') +
    mnValCell('mn-val-real', v.real, v.realWarn, v.realMulti ? '<div class="mn-val-multi" style="color:#94a3b8;font-size:11px;">няколко кода</div>' : (v.noReal ? MN_NO_PRICE : '')) +
    mnValCell('mn-val-diff', v.diff, null, '') +
    '<td class="mn-cocmt"><input id="mn-cocmt-' + escAttr(id) + '" value="' + escAttrVal(cmt) + '" style="width:76px;">' +
    '<button class="mn-cocmt-save" title="Запази коментара" onclick="mnSaveCoComment(\'' + escAttr(id) + '\')" style="display:block;margin-top:2px;border:1px solid #cbd5e1;background:#fff;border-radius:5px;padding:1px 6px;cursor:pointer;">💾</button></td>';
}
function mnValTotalHtml(tot, span){
  var ok = mnPriceState === 'ok';
  var cell = function(cls, n, cnt){ return '<td class="' + cls + '" style="text-align:right;white-space:nowrap;font-weight:700;">' + (ok && cnt ? esc(mnFmtEur(n)) : '—') + '</td>'; };
  return '<tr id="mn-val-total" style="background:#fff7ed;"><td colspan="' + span + '" style="text-align:right;font-weight:700;">Общо (показаните редове)</td>' +
    cell('mn-tot-minus', tot.minus, tot.nMinus) + cell('mn-tot-real', tot.real, tot.nReal) + cell('mn-tot-diff', tot.diff, tot.nDiff) + '<td></td></tr>';
}
/* „💾“ на офиса — PATCH САМО на co_comment. Обектът не стига дотук (няма колона). */
function mnSaveCoComment(id){
  if(!mnIsCO()){ toast('Коментарът е само за офиса', '#dc2626'); return Promise.resolve(false); }
  var row = null;
  mnMovs.forEach(function(m){ if(String(m.id) === String(id)) row = m; });
  var el = document.getElementById('mn-cocmt-' + id);
  if(!row || !el) return Promise.resolve(false);
  var v = String(el.value || '').trim() || null;
  return sbPatch('minus_movements', 'id=eq.' + encodeURIComponent(id), { co_comment: v }).then(function(res){
    if(!res.ok){ toast('Коментарът не е записан: ' + sbErrMsg(res), '#dc2626'); return false; }
    row.co_comment = v;
    delete mnCoCmtDraft[id];
    toast('Коментарът е записан');
    return true;
  });
}
/* ─── Името на заметнатия код (09.12.2026) ─────────────────────────────
   Писма 07–08.12 (Шумен 102558 вместо 101558; Враца, Силистра); Теодор 08.12:
   „като въведат артикулния номер … да им изкарва името". Решение на Тенчо:
   под „Заметнат код" — „код — име" от product_catalog за всеки код от
   mnRevRealCodes(стойността); липсващ → червено „няма такъв код"; име с
   „НЕ ИЗПОЛЗВАЙ" — червено. Само product_name — БЕЗ цени. Само показва:
   записът не се спира. Паднало четене → сиво „имената не се заредиха", без
   toast. Само екранът („📋 Дневен") — не Excel, печат, темплейт, отчети. */
var mnNames = {};        /* код → product_name | null (няма го в каталога) */
var mnNameErr = {};      /* код → 1, четенето му е паднало (опитва се пак) */
var mnNameWait = {};     /* код → Promise, докато се чете */
var mnNameTimer = {};    /* id на ред → таймер за паузата при писане */
var MN_NAME_BATCH = 100;
var MN_NAME_DELAY = 400;
function mnNameCodes(raw){ return mnRevRealCodes(mnCoKey(raw)); }
function mnNameFetch(codes){
  var miss = [], waits = [];
  (codes || []).forEach(function(c){
    if(Object.prototype.hasOwnProperty.call(mnNames, c)) return;
    if(mnNameWait[c]){ if(waits.indexOf(mnNameWait[c]) < 0) waits.push(mnNameWait[c]); return; }
    if(miss.indexOf(c) < 0) miss.push(c);
  });
  for(var i = 0; i < miss.length; i += MN_NAME_BATCH) (function(p){
    var pr = sbGetOk('product_catalog', 'select=sap_code,product_name&sap_code=in.(' +
      p.map(function(c){ return '"' + encodeURIComponent(c) + '"'; }).join(',') + ')').then(function(res){
      if(!res || !res.ok) throw new Error('catalog');
      var got = {};
      (res.rows || []).forEach(function(x){ if(x) got[mnCoKey(x.sap_code)] = String(x.product_name == null ? '' : x.product_name); });
      p.forEach(function(c){ mnNames[c] = Object.prototype.hasOwnProperty.call(got, c) ? got[c] : null; delete mnNameErr[c]; });
    }).catch(function(){
      p.forEach(function(c){ mnNameErr[c] = 1; });
    }).then(function(){
      p.forEach(function(c){ delete mnNameWait[c]; });
    });
    p.forEach(function(c){ mnNameWait[c] = pr; });
    waits.push(pr);
  })(miss.slice(i, i + MN_NAME_BATCH));
  return Promise.all(waits);
}
function mnNameHtml(raw){
  var h = '', fail = false;
  mnNameCodes(raw).forEach(function(c){
    if(Object.prototype.hasOwnProperty.call(mnNames, c)){
      var n = mnNames[c];
      if(n == null){ h += '<div class="mn-name mn-name-none" style="color:#b91c1c;">' + esc(c) + ' — няма такъв код</div>'; return; }
      var bad = /НЕ\s*ИЗПОЛЗВАЙ/i.test(n);
      h += '<div class="mn-name' + (bad ? ' mn-name-bad' : '') + '" style="color:' + (bad ? '#b91c1c;font-weight:600' : '#334155') + ';">' + esc(c) + ' — ' + esc(n || '(без име)') + '</div>';
    } else if(mnNameErr[c]) fail = true;
  });
  if(fail) h += '<div class="mn-name-fail" style="color:#94a3b8;">имената не се заредиха</div>';
  return h;
}
/* ro — ред само за четене: стойността е в data-raw (няма поле). */
function mnNameBoxHtml(id, raw, ro){
  return '<div id="mn-name-' + escAttr(id) + '" class="mn-names"' + (ro ? ' data-raw="' + escAttrVal(raw == null ? '' : raw) + '"' : '') +
    ' style="font-size:11px;line-height:1.3;max-width:' + MN_W.name + 'px;white-space:normal;overflow-wrap:break-word;margin-top:2px;">' + mnNameHtml(raw) + '</div>';
}
function mnNameSrc(box){
  var id = String(box.id || '').replace(/^mn-name-/, '');
  var inp = document.getElementById('mn-code-' + id);
  return inp ? inp.value : (box.getAttribute('data-raw') || '');
}
function mnNamesPaint(){
  document.querySelectorAll('#mod-minusi .mn-names').forEach(function(b){ b.innerHTML = mnNameHtml(mnNameSrc(b)); });
  mnTopScroll();
}
/* При рисуване — имената на видимите заметнати кодове, после пребоядисва. */
function mnNamesLoad(){
  var codes = [];
  document.querySelectorAll('#mod-minusi .mn-names').forEach(function(b){
    mnNameCodes(mnNameSrc(b)).forEach(function(c){ if(codes.indexOf(c) < 0) codes.push(c); });
  });
  if(!codes.length) return Promise.resolve();
  return mnNameFetch(codes).then(mnNamesPaint);
}
function mnNameInput(id){
  if(mnNameTimer[id]) clearTimeout(mnNameTimer[id]);
  mnNameTimer[id] = setTimeout(function(){ mnNameNow(id); }, MN_NAME_DELAY);
}
function mnNameNow(id){
  if(mnNameTimer[id]){ clearTimeout(mnNameTimer[id]); delete mnNameTimer[id]; }
  var box = document.getElementById('mn-name-' + id);
  if(!box) return Promise.resolve();
  box.innerHTML = mnNameHtml(mnNameSrc(box));
  return mnNameFetch(mnNameCodes(mnNameSrc(box))).then(function(){
    var b = document.getElementById('mn-name-' + id);
    if(b) b.innerHTML = mnNameHtml(mnNameSrc(b));
  });
}
/* „↻ предишен дд.мм" (цвят по давност) + „×N за 30 дни" при N ≥ 2. */
function mnAgeClass(days){ return days <= 7 ? 'red' : days <= 30 ? 'orange' : 'yellow'; }
var MN_AGE_STYLE = { red: 'background:#fee2e2;color:#b91c1c;', orange: 'background:#ffedd5;color:#c2410c;', yellow: 'background:#fef9c3;color:#a16207;' };
function mnBadgeHtml(r){
  if(!r._prevDate) return '';
  var c = mnAgeClass(r._prevDays);
  /* Две части, всяка nowrap, с обикновен интервал между тях: при тясна
     колона броячът минава на втори ред, вместо да разширява „Описание". */
  var h = '<div class="mn-badges" style="margin-top:3px;font-size:11px;">' +
    '<span class="mn-prev mn-age-' + c + '" style="' + MN_AGE_STYLE[c] + 'border-radius:4px;padding:0 4px;white-space:nowrap;">↻ предишен ' + esc(fmtDate(r._prevDate).slice(0, 5)) + '</span>';
  if(r._multi) h += ' <span class="mn-multi" style="background:#ffedd5;color:#c2410c;font-weight:600;border-radius:4px;padding:0 4px;white-space:nowrap;">🔁 ' + r._multiN + ' за ' + mnMultiDays + ' дни</span>';
  else if(r._cnt30 >= 2) h += ' <span class="mn-cnt30" style="background:#ede9fe;color:#6d28d9;border-radius:4px;padding:0 4px;white-space:nowrap;">×' + r._cnt30 + ' за 30 дни</span>';
  return h + '</div>';
}
/* „Становище" при многократен минус, иначе „Действие" — за прочит, Excel, печат. */
function mnActionLabel(r){ return r && r._multi ? 'Становище' : 'Действие'; }
/* „незакрит" / „незакрит N от M" (частично закрит) / „закрит дд.мм" /
   „остатък под прага"; + „⚠ сторно преди минуса" (956 преди 955). */
function mnStateText(r){
  var t;
  if(r._state === 'closed') t = 'закрит' + (r._closedOn ? ' ' + fmtDate(r._closedOn).slice(0, 5) : '');
  else if(r._state === 'under') t = 'остатък под прага';
  else {
    var q = mnRound(Number(r.qty) || 0);
    t = mnRound(r._rest) < q - MN_EPS ? 'незакрит ' + mnFmtQty(r._rest) + ' от ' + mnFmtQty(q) : 'незакрит';
  }
  return r._early ? t + ' ⚠ сторно преди минуса' : t;
}
function mnByMatHtml(rows){
  if(!rows.length) return '<div class="card" id="mn-empty" style="color:#64748b;">' + (mnSearch.trim() ? 'Няма артикули за „' + esc(mnSearch.trim()) + '“.' : 'Няма незакрити артикули.') + '</div>';
  var all = mnIsAll();
  var h = '<div class="card" style="overflow-x:auto;"><table id="mn-bymat"><thead><tr>' + (all ? '<th>Обект</th>' : '') + '<th>Материал</th><th>Описание</th><th>955</th><th>956</th><th>Остатък</th><th>Мерна ед.</th></tr></thead><tbody>';
  rows.forEach(function(r){
    h += '<tr id="mn-mat-' + escAttr((all ? r.store_name + '-' : '') + r.material) + '">' + (all ? '<td class="mn-store">' + esc(r.store_name) + '</td>' : '') + '<td>' + esc(r.material) + '</td><td>' + esc(r.desc) + mnOdHtml(r.store_name, r.material) + mnPaHtml(r.material) + '</td>';
    h += '<td class="mn-s955" style="text-align:right;">' + esc(mnFmtQty(r.s955)) + '</td><td class="mn-s956" style="text-align:right;">' + esc(mnFmtQty(r.s956)) + '</td>';
    h += '<td class="mn-rest" style="text-align:right;font-weight:600;">' + esc(mnFmtQty(r.rest)) + '</td><td>' + esc(r.uom) + '</td></tr>';
  });
  return h + '</tbody></table></div>';
}
function mnOverHtml(rows, early){
  rows = rows || []; early = early || [];
  var h = '<div class="card" id="mn-over" style="border-left:4px solid #dc2626;">';
  var all = mnIsAll();
  if(rows.length){
  h += '<b style="color:#b91c1c;">⚠ Свръхсторно — 956 над 955</b>';
  h += '<table><thead><tr>' + (all ? '<th>Обект</th>' : '') + '<th>Материал</th><th>Описание</th><th>955</th><th>956</th><th>Разлика</th><th>Мерна ед.</th></tr></thead><tbody>';
  rows.forEach(function(r){
    h += '<tr>' + (all ? '<td class="mn-store">' + esc(r.store_name) + '</td>' : '') + '<td>' + esc(r.material) + '</td><td>' + esc(r.desc) + '</td><td>' + esc(mnFmtQty(r.s955)) + '</td><td>' + esc(mnFmtQty(r.s956)) + '</td><td>' + esc(mnFmtQty(r.rest)) + '</td><td>' + esc(r.uom) + '</td></tr>';
  });
  h += '</tbody></table>';
  }
  /* 956 с дата ПРЕДИ минуса 955, който закрива — грешка на магазина и след
     като нетът стане 0 (Миглена, 22.10.2026; пример 17279). */
  if(early.length){
    h += '<div id="mn-early"' + (rows.length ? ' style="margin-top:12px;"' : '') + '><b style="color:#b91c1c;">⚠ Сторно преди минуса (956 преди 955)</b>';
    h += '<table><thead><tr>' + (all ? '<th>Обект</th>' : '') + '<th>Материал</th><th>Описание</th><th>Дата 955</th><th>Дата 956</th><th>Документ 956</th></tr></thead><tbody>';
    early.forEach(function(e){
      h += '<tr class="mn-early-row">' + (all ? '<td class="mn-store">' + esc(e.row.store_name) + '</td>' : '') + '<td>' + esc(e.row.material) + '</td><td>' + esc(e.row.material_desc) + '</td>' +
        '<td>' + esc(fmtDate(e.row.posting_date)) + '</td><td>' + esc(fmtDate(e.m956.posting_date)) + '</td><td>' + esc(e.m956.mat_doc) + '</td></tr>';
    });
    h += '</tbody></table></div>';
  }
  return h + '</div>';
}

/* ─── Темплейт за ревизия (етап 3, 30.10.2026) ─────────── */
/* Обектът ревизира в ZINVCOUNT кода с минуса и заметнатия код; 956 се пуска
   ръчно след това. Порталът дава само файла за броенето — нищо не записва.
   Влиза минус, който е незакрит (calc.open), попълнен (не mnUnfilled) и с
   причина, чийто minus_reasons.excluded_from_revision е false (флагът — от
   базата; липсва → не влиза). Кодове: материалът + заметнатият (real_code),
   ако е попълнен и различен; trim; всеки код веднъж. „Преброено количество"
   (Миглена 17.11, решение на Тенчо): на кода с минус — сборът от незакрития
   остатък (_rest) на влезлите му минуси, за ориентация; на заметнатия —
   празно. Обектът го сменя с преброеното преди ZINVCOUNT. */
function mnRevReasonOk(id){
  if(id == null) return false;
  for(var i = 0; i < mnReasons.length; i++) if(String(mnReasons[i].id) === String(id)) return mnReasons[i].excluded_from_revision === false;
  return false;
}
/* Преоценен код (Миглена 17.11, решение на Тенчо) НЕ влиза в темплейта —
   нито като минус, нито като заметнат. Преоценен е, ако описанието от
   движенията започва с „ПРЕОЦ“, или в product_catalog category = 'Преоценка',
   или product_name започва с „ПРЕОЦ“. Каталогът се пита при отваряне на
   прегледа и преди Excel; гърми ли — само по описанието. Обикновен минус,
   заметнат с преоценен код — целият ред вън (mnRevHits, 17.11). */
var MN_REV_PREOC_RE = /^\s*ПРЕОЦ/i;
function mnRevIsPreoc(e){
  if(MN_REV_PREOC_RE.test(e.desc || '')) return true;
  var p = mnRevCat[e.code];
  return !!p && (p.cat === 'Преоценка' || MN_REV_PREOC_RE.test(p.name || ''));
}
/* all — всички кандидати (за каталога и сивия блок); rows — за файла;
   out — преоценените; hits — минусите, заметнати с преоценен код; unk —
   заметнати кодове, които без каталог не могат да се проверят. */
function mnRevRows(calc){ return mnRevSplit(calc).rows; }
function mnRevSplit(calc){
  var all = mnRevAll(calc), ex = all.filter(mnRevIsPreoc), hit = mnRevHits(calc);
  var keep = mnRevAll(calc, hit.skip).filter(function(e){ return !mnRevIsPreoc(e); });
  return { rows: mnRevGroup(keep), out: ex, all: all, hits: hit.hits, unk: hit.unk };
}
function mnRevDescOf(){
  var d = {};
  mnMovs.forEach(function(m){ var c = mnCoKey(m.material); if(c && m.material_desc && !d[c]) d[c] = m.material_desc; });
  return d;
}
/* Обикновен минус, заметнат с ПОНЕ ЕДИН преоценен код (Миглена 17.11, решение
   на Тенчо; пример 55312 / 8055312): редът НЕ влиза — нито материалът, нито
   заметнатите му, нито количеството. Обектът заприхождава плюс на основния
   код; липсата остава на преоценения. Същият код от друг, незасегнат ред
   влиза нормално. Преоценен минус (8090757 / 90757) — старото правило.
   Без каталог заметнат код без описание в движенията не може да се познае →
   редът влиза, а сивият ред за каталога го казва (unk). */
function mnRevHits(calc){
  var descOf = mnRevDescOf(), skip = {}, hits = [], byCode = {}, unk = [];
  mnRevReady(calc).forEach(function(r){
    var mat = mnCoKey(r.material);
    if(!mat || mnRevIsPreoc({ code: mat, desc: descOf[mat] || '' })) return;
    var reals = mnRevRealCodes(mnCoKey(r.real_code)).filter(function(c){ return c !== mat; });
    var pre = reals.filter(function(c){ return mnRevIsPreoc({ code: c, desc: descOf[c] || '' }); });
    if(!pre.length){
      if(mnRevCatFail) reals.forEach(function(c){ if(!descOf[c] && unk.indexOf(c) < 0) unk.push(c); });
      return;
    }
    skip[String(r.id)] = 1;
    var e = byCode[mat];
    if(!e){ e = byCode[mat] = { code: mat, desc: descOf[mat] || '', via: [] }; hits.push(e); }
    pre.forEach(function(c){ if(e.via.indexOf(c) < 0) e.via.push(c); });
  });
  unk.sort(function(a, b){ return a.localeCompare(b, undefined, { numeric: true }); });
  hits.sort(function(a, b){ return a.code.localeCompare(b.code, undefined, { numeric: true }); });
  return { skip: skip, hits: hits, unk: unk };
}
function mnRevAll(calc, skip){
  var map = {}, out = [], descOf = mnRevDescOf();
  /* qty / uom — само от собствените минуси на кода (заметнатият не добавя). */
  var add = function(code, id, of, r){
    var e = map[code];
    if(!e){ e = map[code] = { code: code, desc: descOf[code] || '', minus: false, realOf: [], ids: {}, n: 0, qty: 0, uom: '' }; out.push(e); }
    if(of == null){
      e.minus = true;
      e.qty = mnRound(e.qty + (Number(r._rest) || 0));
      if(!e.uom && r.uom) e.uom = String(r.uom);
    }
    else if(e.realOf.indexOf(of) < 0) e.realOf.push(of);
    if(!e.ids[id]){ e.ids[id] = 1; e.n++; }
  };
  mnRevReady(calc).forEach(function(r){
    var mat = mnCoKey(r.material), real = mnCoKey(r.real_code);
    if(!mat || (skip && skip[String(r.id)])) return;
    add(mat, String(r.id), null, r);
    mnRevRealCodes(real).forEach(function(c){ if(c !== mat) add(c, String(r.id), mat); });
  });
  return out;
}
/* Групи (Теодор 13.11): минусите по код (числово), под всеки — заметнатите
   му кодове (числово). Код, който е и минус, стои като глава на своя група;
   заметнат към няколко минуса — под първия по подредбата. Всеки код веднъж.
   Заметнат, чиито минуси са всички преоценени (изключени), е глава сам
   („заметнат към 8090757“, 17.11). */
function mnRevGroup(out){
  var cmp = function(a, b){ return a.code.localeCompare(b.code, undefined, { numeric: true }); };
  var isHead = {};
  out.forEach(function(e){ if(e.minus) isHead[e.code] = 1; });
  var parentOf = function(e){ return e.realOf.filter(function(c){ return isHead[c]; }); };
  out.forEach(function(e){ e.head = !!e.minus || !parentOf(e).length; });
  var heads = out.filter(function(e){ return e.head; }).sort(cmp), pos = {}, kids = {};
  heads.forEach(function(e, i){ pos[e.code] = i; kids[e.code] = []; e.group = e.code; });
  out.filter(function(e){ return !e.head; }).sort(cmp).forEach(function(e){
    var g = parentOf(e).sort(function(a, b){ return pos[a] - pos[b]; })[0];
    e.group = g;
    kids[g].push(e);
  });
  var res = [];
  heads.forEach(function(e){ res.push(e); res = res.concat(kids[e.code]); });
  return res;
}
/* Каталогът (име + категория) за всички кандидати — при отваряне на прегледа
   и преди Excel. Кодът се пита веднъж; грешка → mnRevCatFail, следващото
   отваряне пита пак. Прегледът не чака и не спира. */
var mnRevCat = {}, mnRevCatAsked = {}, mnRevCatFail = false;
function mnRevDesc(e){ return e.desc || (mnRevCat[e.code] && mnRevCat[e.code].name) || '—'; }
function mnRevLoadCat(entries){
  var miss = entries.map(function(e){ return e.code; }).filter(function(c, i, a){ return !mnRevCatAsked[c] && a.indexOf(c) === i; });
  if(!miss.length) return Promise.resolve(true);
  /* На порции по MN_PRICE_BATCH: при „Всички обекти" незакритите са стотици
     кодове и един in.(…) надхвърля дължината на адреса (27.11.2026). */
  var parts = [];
  for(var i = 0; i < miss.length; i += MN_PRICE_BATCH) parts.push(miss.slice(i, i + MN_PRICE_BATCH));
  var fail = function(){ mnRevCatFail = true; return false; };
  try {
    return Promise.all(parts.map(function(p){
      return sbGetOk('product_catalog', encodeURI('select=sap_code,product_name,category&sap_code=in.(' + p.map(function(c){ return '"' + c + '"'; }).join(',') + ')'));
    })).then(function(rs){
      if(rs.some(function(res){ return !res || !res.ok; })) return fail();
      mnRevCatFail = false;
      miss.forEach(function(c){ mnRevCatAsked[c] = 1; });
      rs.forEach(function(res){ res.rows.forEach(function(p){ if(p && p.sap_code) mnRevCat[String(p.sap_code)] = { name: p.product_name ? String(p.product_name) : '', cat: p.category ? String(p.category) : '' }; }); });
      return true;
    }).catch(fail);
  } catch(err){ return Promise.resolve(fail()); }
}
function mnRevReady(calc){
  return (calc.open || []).filter(function(r){ return !mnUnfilled(r) && mnRevReasonOk(r.reason_id); });
}
/* Заметнатият код е свободен текст („38554 и 38619" — Гоце Делчев, 30.10).
   Един код (само латински букви, цифри, „.", „-", „_") влиза както е. Иначе
   (решение Б на Тенчо, 02.11) всяко число от 4 до 7 цифри в полето е отделен
   код; без нито едно — нищо не влиза, а прегледът предупреждава. */
function mnRevIsCode(c){ return /^[0-9A-Za-z._\-]+$/.test(c); }
function mnRevRealCodes(real){
  if(!real) return [];
  if(mnRevIsCode(real)) return [real];
  var out = [], re = /(^|\D)(\d{4,7})(?!\d)/g, m;
  while((m = re.exec(real))) if(out.indexOf(m[2]) < 0) out.push(m[2]);
  return out;
}
function mnRevBad(calc){
  var out = [];
  mnRevReady(calc).forEach(function(r){
    var mat = mnCoKey(r.material), real = mnCoKey(r.real_code);
    if(mat && real && real !== mat && !mnRevRealCodes(real).length) out.push({ real: real, of: mat });
  });
  return out;
}
function mnRevOrigin(e){
  var p = [];
  if(e.minus) p.push('минус');
  if(e.realOf.length) p.push('заметнат към ' + e.realOf.join(', '));
  return p.join(' · ');
}
/* Неактивен, не скрит: „избери обект" при „Всички обекти", „няма минуси за
   ревизия" при 0 реда. */
function mnRevWhyOff(calc){
  if(mnIsAll() || !mnStore) return 'избери обект';
  return mnRevRows(calc).length ? '' : 'няма минуси за ревизия';
}
function mnRevBtnHtml(calc){
  var why = mnRevWhyOff(calc);
  return '<button id="mn-rev" class="filter-btn" onclick="mnRevOpen()"' + (why ? ' disabled title="' + escAttrVal(why) + '" style="opacity:.55;cursor:not-allowed;"' : ' title="Excel за ZINVCOUNT: ref | SAP код | преброено"') + '>📄 Темплейт за ревизия</button>' +
    (why ? '<span id="mn-rev-hint" style="color:#94a3b8;font-size:12px;">' + esc(why) + '</span>' : '');
}
function mnRevOverlay(){
  var ov = document.getElementById('mn-rev-ov');
  if(!ov){
    ov = document.createElement('div');
    ov.id = 'mn-rev-ov';
    ov.className = 'modal-bg';
    ov.onclick = function(ev){ if(ev.target === ov) closeModal('mn-rev-ov'); };
    document.body.appendChild(ov);
  }
  return ov;
}
function mnRevOpen(){
  var calc = mnCompute(mnMovs, mnThresholds), why = mnRevWhyOff(calc);
  if(why){ toast('Темплейт за ревизия: ' + why, '#d97706'); return false; }
  mnRevRender(calc);
  mnRevOverlay().classList.add('open');
  /* След каталога — наново: описания, преоценени по каталог, бутонът отвън. */
  mnRevLoadCat(mnRevSplit(calc).all).then(function(){
    var ov = document.getElementById('mn-rev-ov');
    if(ov && ov.classList.contains('open')) mnRevRender(calc);
    mnRevRefreshBtn(calc);
  });
  return true;
}
function mnRevRefreshBtn(calc){
  var b = document.getElementById('mn-rev');
  if(!b || !b.parentNode) return;
  var hint = document.getElementById('mn-rev-hint');
  if(hint && hint.parentNode) hint.parentNode.removeChild(hint);
  b.outerHTML = mnRevBtnHtml(calc);
}
function mnRevRender(calc){
  var sp = mnRevSplit(calc), rows = sp.rows, ov = mnRevOverlay();
  var h = '<div class="modal" style="width:780px;"><h3>📄 Темплейт за ревизия — ' + esc(mnStore) + '</h3>' +
    '<div class="modal-sub">Кодове за броене в ZINVCOUNT: незакритите попълнени минуси (без причините извън ревизия) и заметнатите кодове. „Преброено количество“ се попълва след броенето.</div>' +
    '<table id="mn-rev-tbl"><thead><tr><th>Код</th><th>Описание</th><th>Откъде е</th><th>Брой минуси</th><th>Количество минус</th></tr></thead><tbody>';
  /* Заметнатите — синьо; нова група — дебела линия отгоре (само на екрана). */
  rows.forEach(function(e, i){
    var sub = !e.head, gs = e.head && i > 0;
    var st = (sub ? 'color:#1d4ed8;background:#eff6ff;' : '') + (gs ? 'border-top:2px solid #475569;' : '');
    var td = function(cls, x, extra){ return '<td' + (cls ? ' class="' + cls + '"' : '') + ((st || extra) ? ' style="' + st + (extra || '') + '"' : '') + '>' + x + '</td>'; };
    h += '<tr class="mn-rev-row' + (sub ? ' mn-rev-sub' : '') + (gs ? ' mn-rev-gstart' : '') + '" data-code="' + escAttrVal(e.code) + '" data-group="' + escAttrVal(e.group) + '">' +
      td('', esc(e.code)) + td('mn-rev-desc', esc(mnRevDesc(e))) + td('mn-rev-origin', esc(mnRevOrigin(e))) + td('mn-rev-n', e.n, 'text-align:right;') +
      td('mn-rev-qty', e.minus ? esc(mnFmtQty(e.qty)) + (e.uom ? ' ' + esc(e.uom) : '') : '', 'text-align:right;white-space:nowrap;') + '</tr>';
  });
  if(!rows.length) h += '<tr id="mn-rev-empty"><td colspan="5" style="color:#94a3b8;text-align:center;">няма минуси за ревизия</td></tr>';
  if(mnRevCatFail) h += '<tr id="mn-rev-catfail"><td colspan="5" style="color:#94a3b8;font-size:12px;">Каталогът не се зареди — преоценените се разпознават само по описание' +
    (sp.unk.length ? '<span id="mn-rev-unk">. Заметнати кодове без описание в движенията (' + esc(sp.unk.join(', ')) + ') не могат да се проверят — редовете им влизат</span>' : '') + '</td></tr>';
  h += '</tbody></table>';
  if(sp.out.length) h += '<div id="mn-rev-preoc" style="margin-top:10px;color:#64748b;background:#f1f5f9;padding:8px 10px;border-radius:6px;font-size:13px;">Не влизат (преоценени): ' +
    sp.out.map(function(e){ return '<span class="mn-rev-preoc-item" data-code="' + escAttrVal(e.code) + '">' + esc(e.code) + ' — ' + esc(mnRevDesc(e)) + '</span>'; }).join(', ') + '</div>';
  if(sp.hits.length) h += '<div id="mn-rev-hit" style="margin-top:6px;color:#64748b;background:#f1f5f9;padding:8px 10px;border-radius:6px;font-size:13px;">Не влизат (минус, заметнат с преоценен код): ' +
    sp.hits.map(function(e){ return '<span class="mn-rev-hit-item" data-code="' + escAttrVal(e.code) + '">' + esc(e.code) + ' — ' + esc(mnRevDesc(e)) + ' (заметнат с преоценен ' + esc(e.via.join(', ')) + ')</span>'; }).join(', ') + '</div>';
  var bad = mnRevBad(calc);
  if(bad.length) h += '<div id="mn-rev-bad" style="margin-top:10px;color:#b91c1c;font-size:13px;">⚠ Заметнат код без число от 4 до 7 цифри — НЕ е във файла; оправи го в реда или го добави ръчно: ' +
    bad.map(function(x){ return '„' + esc(x.real) + '“ (към ' + esc(x.of) + ')'; }).join(', ') + '</div>';
  if(rows.length) h += '<div id="mn-rev-qtywarn" style="margin-top:10px;color:#b45309;background:#fef3c7;padding:8px 10px;border-radius:6px;font-size:13px;font-weight:600;">⚠ В колона „Преброено количество“ е попълнено количеството на минуса. Сменете го с реално преброеното, преди да качите файла в ZINVCOUNT.</div>';
  h += '<div class="modal-actions">' +
    '<button class="btn" onclick="closeModal(\'mn-rev-ov\')">Затвори</button>' +
    '<button id="mn-rev-xlsx" class="btn btn-green" onclick="mnRevDownload()"' + (rows.length ? '' : ' disabled title="няма минуси за ревизия" style="opacity:.55;cursor:not-allowed;"') + '>📥 Свали Excel (' + rows.length + ')</button></div></div>';
  ov.innerHTML = h;
}
/* Точно 3 колони; „ref" в първата (Тенчо 30.10 — SAP го хваща); третата —
   количеството на минуса като число (17.11), празна за заметнатите.
   Редът е групиран като прегледа (13.11), но без празни редове, цвят и
   описание — файлът отива в ZINVCOUNT. */
function mnRevAoa(rows){
  return [['Референция', 'SAP код', 'Преброено количество']].concat(rows.map(function(e){ return ['ref', String(e.code), e.minus ? mnRound(e.qty) : null]; }));
}
function mnRevName(){ return 'Ревизия минуси ' + mnStore + ' ' + fmtDate(today()) + '.xlsx'; }
function mnRevDownload(){
  var calc = mnCompute(mnMovs, mnThresholds);
  if(mnRevWhyOff(calc)) return;
  /* Каталогът — преди файла (обикновено вече е в паметта от прегледа). */
  return mnRevLoadCat(mnRevSplit(calc).all).then(function(){ mnRevWrite(calc); });
}
function mnRevWrite(calc){
  var rows = mnRevRows(calc);
  if(!rows.length){ toast('Темплейт за ревизия: няма минуси за ревизия', '#d97706'); return; }
  var aoa = mnRevAoa(rows), name = mnRevName();
  mnWithXlsx(function(){
    var ws = XLSX.utils.aoa_to_sheet(aoa);
    /* Кодът — текст: без загуба на водещи нули, без 1,23E+12. */
    for(var i = 1; i < aoa.length; i++){
      var c = ws['B' + (i + 1)];
      if(c){ c.t = 's'; c.v = String(aoa[i][1]); c.z = '@'; }
    }
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ревизия');
    XLSX.writeFile(wb, name);
  });
}

/* ─── Действия ─────────────────────────────────────────── */
function mnSetView(v){ mnView = v === 'bymat' ? 'bymat' : 'daily'; mnRender(); }
function mnSetUnfilled(on){ mnOnlyUnfilled = !!on; mnRender(); }
function mnSetOnlyOpen(on){ mnOnlyOpen = !!on; mnRender(); }
function mnSetPreoc(on){ mnOnlyPreoc = !!on; mnRender(); }
function mnSetSearch(v){ mnSearch = String(v == null ? '' : v); mnRenderBody(); }

/* ─── Excel и печат на текущия изглед ──────────────────── */
function mnViewLabel(){ return mnView === 'bymat' ? 'Незакрити по артикул' : 'Дневен'; }
function mnFilterText(){
  var f = [];
  if(mnView === 'daily' && mnOnlyOpen) f.push('само незакрити');
  if(mnView === 'daily' && mnIsCO() && mnOnlyUnfilled) f.push('само непопълнени');
  if(mnView === 'daily' && mnIsCO() && mnOnlyPreoc) f.push('само с преоценени');
  if(String(mnSearch || '').trim()) f.push('търсене „' + String(mnSearch).trim() + '“');
  return f.length ? 'Филтри: ' + f.join(' · ') : 'Без филтри';
}
/* aoa за Excel: колоните като на екрана, без полета за въвеждане; БЕЗ СУМИ. */
function mnExportAoa(){
  var calc = mnCompute(mnMovs, mnThresholds), rows = mnViewRows(calc), all = mnIsAll();
  var aoa;
  if(mnView === 'bymat'){
    aoa = [(all ? ['Обект'] : []).concat(['Материал', 'Описание', '955', '956', 'Остатък', 'Мерна ед.', 'Отворена разлика'])];
    rows.forEach(function(r){
      aoa.push((all ? [r.store_name] : []).concat([r.material, r.desc || '', r.s955, r.s956, r.rest, r.uom || '', mnOdText(r.store_name, r.material)]));
    });
  } else {
    /* Офисът — и четирите колони на сумите накрая (Минуси, т.3); обектът — непроменено. */
    var co = mnIsCO(), eur = function(n){ return n == null || mnPriceState !== 'ok' ? '' : Math.round(n * 100) / 100; };
    aoa = [(all ? ['Обект'] : []).concat(['Материал', 'Описание', 'Дата', 'Количество', 'Мерна ед.', 'Състояние', 'Заметнат код', 'Причина', 'Име на служител', 'Бележка', 'Предишен минус', 'Брой за 30 дни', 'Действие / становище', 'КЗ', 'Незаприходена?', 'Отворена разлика'])
      .concat(co ? ['Стойност минус (€)', 'Стойност заметнат (€)', 'Разлика (€)', 'Коментар (офис)'] : [])];
    rows.forEach(function(r){
      var v = co ? mnValRow(r) : null;
      aoa.push((all ? [r.store_name] : []).concat([r.material, r.material_desc || '', fmtDate(r.posting_date), mnRound(Number(r.qty) || 0), r.uom || '',
        mnStateText(r), r.real_code || '', mnReasonLabel(r.reason_id), r.employee_name || '', r.note || '',
        r._prevDate ? fmtDate(r._prevDate) : '', r._cnt30 || 0, r.action || '',
        mnCoMatches(r).map(function(o){ return o.in_num || ''; }).join(', '), mnUrExcel(r), mnOdText(r.store_name, r.material)])
        .concat(co ? [eur(v.minus), eur(v.real), eur(v.diff), r.co_comment || ''] : []));
    });
  }
  return aoa;
}
function mnExportName(){
  return 'Минуси_' + (mnIsAll() ? 'Всички' : mnStore) + '_' + (mnView === 'bymat' ? 'Незакрити' : 'Дневен') + '_' + fmtDate(today()) + '.xlsx';
}
function mnExportExcel(){
  var aoa = mnExportAoa();
  if(aoa.length < 2){ toast('Няма редове за износ', '#d97706'); return; }
  var name = mnExportName();
  mnWithXlsx(function(){
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), mnView === 'bymat' ? 'Незакрити' : 'Дневен');
    XLSX.writeFile(wb, name);
  });
}
/* CLAUDE.md т.12: глобалните правила от index.html (th nowrap, без долна
   рамка на последния ред) важат и тук — затова са изрично; border-box, за да
   не излиза таблицата извън 190 mm. */
function mnPrintCss(){
  return '.mn-ptbl{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px;}' +
    '.mn-ptbl th,.mn-ptbl td{box-sizing:border-box;border:1px solid #333;padding:1.2mm 0.8mm;white-space:normal;word-wrap:break-word;vertical-align:top;text-align:left;}' +
    '.mn-ptbl tr:last-child td{border-bottom:1px solid #333;}' +
    '.mn-ptbl th{background:#f1f5f9;}' +
    '.mn-ptbl tr.mn-p-gray td{color:#888;}';
}
function mnCoPrint(r){
  var ms = mnCoMatches(r);
  return ms.length ? '<br><span class="mn-p-co">' + mnP('КЗ ' + ms.map(function(o){ return o.in_num || '—'; }).join(', ')) + '</span>' : '';
}
function mnP(v){ return v == null || v === '' ? '' : esc(String(v)); }
function mnPrint(){
  var wrap = document.getElementById('mod-print');
  if(!wrap) return;
  var calc = mnCompute(mnMovs, mnThresholds), rows = mnViewRows(calc), all = mnIsAll();
  var cols, head, body;
  if(mnView === 'bymat'){
    cols = all ? [24, 18, 78, 16, 16, 20, 18] : [18, 102, 16, 16, 20, 18];
    head = (all ? ['Обект'] : []).concat(['Материал', 'Описание', '955', '956', 'Остатък', 'Мерна ед.']);
    body = rows.map(function(r){
      return '<tr>' + (all ? '<td>' + mnP(r.store_name) + '</td>' : '') + '<td>' + mnP(r.material) + '</td><td>' + mnP(r.desc) + mnOdPrint(r.store_name, r.material) + '</td><td>' + mnP(mnFmtQty(r.s955)) + '</td><td>' + mnP(mnFmtQty(r.s956)) + '</td><td>' + mnP(mnFmtQty(r.rest)) + '</td><td>' + mnP(r.uom) + '</td></tr>';
    }).join('');
  } else {
    cols = all ? [18, 16, 34, 16, 16, 18, 16, 22, 18, 16] : [16, 44, 16, 16, 18, 16, 30, 18, 16];
    /* „Кол-во", не „Количество": в колона от 16 mm думата се пречупваше по
       средата („Количест / во") — Тенчо, Chrome → PDF, 22.10.2026. */
    head = (all ? ['Обект'] : []).concat(['Материал', 'Описание', 'Дата', 'Кол-во', 'Състояние', 'Заметнат код', 'Причина', 'Име на служител', 'Бележка']);
    body = rows.map(function(r){
      return '<tr' + (r._state === 'open' ? '' : ' class="mn-p-gray"') + '>' + (all ? '<td>' + mnP(r.store_name) + '</td>' : '') +
        '<td>' + mnP(r.material) + '</td><td>' + mnP(r.material_desc) +
        (r._prevDate ? '<br><span class="mn-p-prev">' + mnP('↻ ' + fmtDate(r._prevDate).slice(0, 5) + (r._multi ? ' 🔁' + r._multiN : r._cnt30 >= 2 ? ' ×' + r._cnt30 : '')) + '</span>' : '') +
        mnCoPrint(r) + mnUrPrint(r) + mnOdPrint(r.store_name, r.material) + '</td><td>' + mnP(fmtDate(r.posting_date)) + '</td>' +
        '<td>' + mnP(mnFmtQty(Number(r.qty)) + (r.uom ? ' ' + r.uom : '')) + '</td><td>' + mnP(mnStateText(r)) + '</td>' +
        '<td>' + mnP(r.real_code) + '</td><td>' + mnP(mnReasonLabel(r.reason_id)) + '</td><td>' + mnP(r.employee_name) + '</td><td>' + mnP(r.note) +
        (r.action ? (r.note ? '<br>' : '') + '<span class="mn-p-action">' + mnP(mnActionLabel(r) + ': ' + r.action) + '</span>' : '') + '</td></tr>';
    }).join('');
  }
  var title = 'Минуси — ' + mnStoreLabel() + ' — ' + mnViewLabel() + ' — ' + fmtDate(today());
  var tbl = rows.length
    ? '<table class="mn-ptbl"><colgroup>' + cols.map(function(w){ return '<col style="width:' + w + 'mm;">'; }).join('') + '</colgroup>' +
      '<tr>' + head.map(function(x){ return '<th>' + esc(x) + '</th>'; }).join('') + '</tr>' + body + '</table>'
    : '<div style="padding:12px;color:#777;">Няма редове.</div>';
  wrap.innerHTML = '<style>' + mnPrintCss() + '</style>' +
    '<div style="max-width:190mm;margin:0 auto;padding:16px 0 40px;">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;" class="no-print">' +
        '<div style="font-size:18px;font-weight:600;">🖨️ Минуси</div>' +
        '<div style="display:flex;gap:8px;align-items:center;">' +
          '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / Запази PDF</button>' +
          '<button onclick="showModule(\'minusi\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Назад</button>' +
        '</div>' +
      '</div>' +
      '<div id="mn-print-wrap">' +
        '<div id="mn-print-title" style="font-size:15px;font-weight:700;">' + esc(title) + '</div>' +
        '<div id="mn-print-filters" style="font-size:11px;color:#555;margin-bottom:6px;">' + esc(mnFilterText()) + ' · редове: ' + rows.length + '</div>' +
        tbl +
      '</div>' +
    '</div>';
  showModule('print');
}
function mnSetStore(s){
  if(!mnIsCO()) return;
  mnStore = s; mnMovs = []; mnDraft = {};
  loadMinusi();
}
function mnSave(id){
  var row = null;
  mnMovs.forEach(function(m){ if(String(m.id) === String(id)) row = m; });
  /* Същото правило като при рисуването (08.12.2026) — с _state от mnCompute. */
  var srow = null;
  if(row) mnCompute(mnMovs, mnThresholds).all.forEach(function(x){ if(String(x.id) === String(id)) srow = x; });
  var ed = mnRowEditable(srow);
  if(!ed.ok){
    toast(ed.why === 'closed' ? 'Закрит ред — коригира само admin' : ed.why === 'filled' ? 'Попълнено на ' + ed.on + ' — вече само за четене' : 'Попълва само обектът', '#dc2626');
    return Promise.resolve(false);
  }
  /* admin по закрит или попълнен незакрит ред: filled_by / filled_at остават
     на обекта (09.12.2026) — заключването на обекта по дата не се мести. */
  var byAdmin = ed.why === 'closed' || ed.why === 'admin';
  var g = function(p){ var e = document.getElementById(p + id); return e ? String(e.value || '').trim() : ''; };
  var reason = g('mn-reason-'), emp = g('mn-emp-');
  if(!reason){ toast('Избери причина от списъка', '#dc2626'); return Promise.resolve(false); }
  if(!mnReasonLabel(reason)){ toast('Непозната причина', '#dc2626'); return Promise.resolve(false); }
  /* „Име на служител" — незадължително от 06.11.2026 (решение на Тенчо, списъкът
     на Миглена); празното се пише като null. */
  /* Повторение до N дни → „Действие" е задължително (Теодор, 06.10.2026). */
  /* Броенето е с ИЗБРАНАТА причина — смяна към / от „Клиентска поръчка" мени и
     „🔁" на този ред (11.11.2026). Клиентска поръчка не иска действие / становище. */
  var crow = null, rid = parseInt(reason, 10);
  var movs2 = mnMovs.map(function(m){ return String(m.id) === String(id) ? Object.assign({}, m, { reason_id: rid }) : m; });
  mnCompute(movs2, mnThresholds).all.forEach(function(x){ if(String(x.id) === String(id)) crow = x; });
  var coNow = mnReasonNeedsNote(reason);
  var isRep = !coNow && !!(crow && crow._repeat), isMulti = !coNow && !!(crow && crow._multi), action = g('mn-action-');
  /* Многократен (3+ за 30 дни) → „Становище" е задължително (Теодор, 27.10.2026). */
  if(isMulti && !action){ toast('🔁 ' + crow._multiN + ' минуса за ' + mnMultiDays + ' дни — попълни становище', '#dc2626'); return Promise.resolve(false); }
  if(isRep && !action){ toast('Повторен минус до ' + mnRepeatDays + ' дни — попълни действие', '#dc2626'); return Promise.resolve(false); }
  if(mnReasonNeedsNote(reason) && !g('mn-note-')){ toast('За тази причина попълни номер и дата на поръчката в „Бележка"', '#dc2626'); return Promise.resolve(false); }
  var body = {
    real_code: g('mn-code-') || null,
    reason_id: parseInt(reason, 10),
    employee_name: emp || null,
    note: g('mn-note-') || null
  };
  if(!byAdmin){
    body.filled_by = currentUser.display_name || currentUser.email || '';
    body.filled_at = new Date().toISOString();
  }
  /* По желание при клиентска поръчка: полето го има → записва се (празно → null). */
  if(isRep || isMulti) body.action = action;
  else if(document.getElementById('mn-action-' + id)) body.action = action || null;
  return sbPatch('minus_movements', 'id=eq.' + encodeURIComponent(id), body).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + sbErrMsg(res), '#dc2626'); return false; }
    Object.keys(body).forEach(function(k){ row[k] = body[k]; });
    delete mnDraft[id];
    var el = document.getElementById('mod-minusi');
    if(el){ var tr = document.getElementById('mn-row-' + id); if(tr) tr.removeAttribute('data-mn-id'); }
    mnRender();
    toast('Записано');
    return true;
  });
}

/* ─── Брояч на под-бутона, „Днес", дълбока връзка ──────── */
/* По обект: { store, open (незакрити), unfilled (незакрити и непопълнени),
   over (свръхсторно) }. onlyStores — стесняване (обектът: само своя);
   null = всички включени. { ok:false } при грешка в коя да е заявка или
   непълни движения — по-добре „Непълни данни", отколкото грешно число. */
function mnLoadSummary(onlyStores){
  return Promise.all([
    sbGetOk('app_settings', 'key=in.(minus_stores,minus_repeat_days,minus_multi_count,minus_multi_days)&select=key,value'),
    sbGetOk('minus_reasons', MN_REASON_Q),
    sbGetOk('minus_uom_thresholds', 'select=uom,min_qty')
  ]).then(function(rs){
    var bad = rs.filter(function(r){ return !r.ok; })[0];
    if(bad) return { ok: false, error: bad.error };
    mnApplyConfig(rs[0].rows, rs[1].rows, rs[2].rows);
    var stores = mnStoresOn.filter(function(s){ return !onlyStores || onlyStores.indexOf(s) >= 0; });
    if(!stores.length) return { ok: true, rows: [] };
    var q = 'select=' + MN_MOV_COLS + '&store_name=in.(' + stores.map(encodeURIComponent).join(',') + ')&order=posting_date.asc,mat_doc.asc,doc_item.asc,id.asc';
    return sbGetAll('minus_movements', q).then(function(movs){
      if(movs.partial) return { ok: false, error: 'движенията не се заредиха изцяло' };
      return { ok: true, rows: stores.map(function(s){
        var c = mnCompute(movs.filter(function(m){ return m.store_name === s; }), mnThresholds);
        return { store: s, open: c.open.length, unfilled: c.open.filter(mnUnfilled).length, over: c.over.length };
      }) };
    });
  }).catch(function(e){ return { ok: false, error: String((e && e.message) || e) }; });
}
function mnSetBadge(n){
  var b = document.getElementById('rvs-minusi');
  if(!b) return;
  n = n > 0 ? n : 0;
  b.textContent = '➖ Минуси' + (n ? ' (' + n + ')' : '');
  b.setAttribute('data-mn-n', String(n));
}
var mnBadgeSeq = 0;
/* Само за обекта (manager / sklad); невключен обект → без брояч. Тихо: при
   грешка бутонът остава без брояч, без toast. */
function mnLoadBadge(){
  if(!mnIsStoreUser()) return Promise.resolve();
  var seq = ++mnBadgeSeq;
  return mnLoadSummary([currentUser.store_name]).then(function(res){
    if(seq !== mnBadgeSeq) return;
    var r = res && res.ok ? res.rows[0] : null;
    mnSetBadge(r ? r.unfilled : 0);
  });
}
/* Клик по известието minus_unfilled → портала на #mn (след входа). */
function mnDeepLinkBoot(hash){
  var h = hash === undefined ? (window.location.hash || '') : hash;
  if(h !== '#mn') return false;
  if(typeof llClearUrlHash === 'function') llClearUrlHash();
  if(!mnCanSee()) return false;
  showModule('minusi');
  return true;
}
