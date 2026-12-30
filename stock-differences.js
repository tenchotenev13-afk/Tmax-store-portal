/* stock-differences.js — Стока за изтегляне по разлики */

var sdData   = [];
var sdFilter = 'pending';
var sdTypeFilter = 'all';
var sdDirTab = 'supplier'; /* 'supplier' | 'interstore' - разделя И новите бланки, И главната таблица */
var sdEditId = null;
var sdSearch = '';
var sdStoreFilter = ''; /* точен филтър по магазин (чипове), отделен от свободното търсене */
/* „Само чакащите мен" в „Бланки за преглед" — слага го „Отвори →" от Бюлетина
   (bulOpenPending), маха го чипът над бланките или смяната на подтаб. */
var sdOnlyWaiting = false;
/* Два изгледа вместо две зони една под друга: 'reports' = бланки за преглед (по подразбиране),
   'rows' = решени редове (чипове по тип и статус, Excel, таблицата). Изборът се помни в
   localStorage (temax_sd_view), достъпът е в try/catch — блокиран localStorage не чупи екрана. */
var SD_VIEW_KEY = 'temax_sd_view';
function sdViewGet(){
  try{ var v = localStorage.getItem(SD_VIEW_KEY); if(v==='rows' || v==='reports') return v; }catch(e){}
  return 'reports';
}
function sdViewSave(v){ try{ localStorage.setItem(SD_VIEW_KEY, v); }catch(e){} }
var sdView = sdViewGet();
/* 'problems' (етап 7а) не се помни — следващото отваряне е на бланките/редовете.
   Всяко отваряне на под-таба чете регистъра и отметките наново (сесия
   bulletin-pa-refresh, 23.11.2026): отметка на обекта след първото зареждане
   иначе стоеше „0/1“ до презареждане. Докато чете — досегашните данни. */
function setSDView(v){
  if(v==='problems'){
    sdView = 'problems'; renderStockDiff();
    sdLoadProblemArticles(true).then(function(){ if(sdView==='problems') renderStockDiff(); });
    return;
  }
  sdView = (v==='rows') ? 'rows' : 'reports'; sdViewSave(sdView); renderStockDiff();
}
/* Отваря изгледа с бланките, без да рендира (за скокове отвън, преди showModule). */
function sdOpenReportsView(){ sdView = 'reports'; sdViewSave('reports'); }
/* Скок отвън до един ред (Минуси, „Отвори в Разлики", 19.11.2026). l носи
   report_id, store_name, material_code, type, status и бланката (direction,
   reviewed, email_pending). Ред в бланка горе (непрегледана или чака имейл)
   → „Бланки за преглед" и котвата diff-rep-<id> (sdRestoreScroll); иначе →
   „Решени редове", всички типове и статуси. И в двата изгледа: подтабът по
   посока, чипът по обект и търсене по SAP кода — така редът е видим без нов
   филтър. Обектът в „Решени редове" вижда само редовете за действие
   (sdStoreMustAct) — иначе false и обяснение, без да сменя таба. */
function sdJumpToLine(l){
  if(!l) return false;
  var rep = l.differences_reports || {};
  var top = !rep.reviewed || rep.email_pending === true;
  if(!top && sdStoreRowsView() && !sdStoreSeesRow(l)){
    toast('Този ред е при офиса — в „Разлики" обектът вижда само редовете, по които действа.', '#d97706');
    return false;
  }
  if(sdDirTabsActive()) sdDirTab = rep.direction || 'supplier';
  sdOnlyWaiting = false; sdOnlyCOTurn = false; sdWhChip = '';
  sdStoreFilter = l.store_name || '';
  sdSearch = String(l.material_code == null ? '' : l.material_code).trim();
  sdTypeFilter = 'all'; sdFilter = 'all';
  sdView = top ? 'reports' : 'rows'; sdViewSave(sdView);
  sdScrollY = 0; sdScrollAnchor = top && l.report_id != null ? l.report_id : null;
  sdScrollLine = !top && l.id != null ? l.id : null;
  if(typeof showModule === 'function') showModule('stock-diff');
  return true;
}
/* МО1в (17.12.2026): знакът „📝 Има разлика“ на товар в Трансфери → подтаб
   „Между обекти“, „Бланки за преглед“ и котвата diff-rep-<id>. Затворена
   бланка е в „Решени редове“ — тогава котва няма и остава подтабът. */
function sdJumpToBsReport(repId){
  if(sdDirTabsActive()) sdDirTab = SD_BS;
  sdOnlyWaiting = false; sdOnlyCOTurn = false; sdWhChip = '';
  sdStoreFilter = ''; sdSearch = ''; sdTypeFilter = 'all'; sdFilter = 'all';
  sdView = 'reports'; sdViewSave('reports');
  sdScrollY = 0; sdScrollAnchor = repId != null ? repId : null; sdScrollLine = null;
  if(typeof showModule === 'function') showModule('stock-diff');
  return true;
}
/* Кои вече решени редове са с разгънати бутони за смяна на решението.
   По подразбиране решеният ред показва само спокоен чип с избора. */
var sdExpandedResolve = {};

/* ── Запазване на позицията при пре-рендиране ──
   renderStockDiff() пре-строява целия модул с innerHTML, което връщаше
   потребителя най-отгоре при всяко решение по разлика. Пазим или точна
   котва към бланката, по която се работи, или скрол позицията. */
var sdScrollY = null, sdScrollAnchor = null;
/* Ред в „Решени редове“ (#sd-line-<id>) — скокът от Минуси (sdJumpToLine). */
var sdScrollLine = null;
function sdKeepScroll(anchorReportId){
  if(anchorReportId) sdScrollAnchor = anchorReportId;
  if(sdScrollY == null) sdScrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
}
function sdRestoreScroll(){
  var y = sdScrollY, a = sdScrollAnchor, ln = sdScrollLine;
  sdScrollY = null; sdScrollAnchor = null; sdScrollLine = null;
  if(y == null && !a && ln == null) return;
  var apply = function(){
    var el = ln != null ? document.getElementById('sd-line-'+ln) : (a ? document.getElementById('diff-rep-'+a) : null);
    /* Скокът до ред (Минуси, „📄 Бланката“ от регистъра) — редът се подчертава. */
    if(el && ln != null){ el.classList.add('sd-line-hi'); el.style.background = '#fef9c3'; el.style.outline = '2px solid #facc15'; }
    if(el && el.scrollIntoView){ el.scrollIntoView({block:'center'}); }
    else if(y != null){ window.scrollTo(0, y); }
  };
  if(typeof requestAnimationFrame === 'function') requestAnimationFrame(apply);
  else apply();
}

/* Централен офис БЕЗ право на действие (supply / marketing / user): виждат
   Разлики на всички обекти само за справка — нито един бутон за промяна.
   admin / accounting / logistics си остават с пълните права. Един израз за
   всички места, които рисуват действие или броят „чака мен". */
function sdIsCOViewer(){
  return !!currentUser && isCentralOfficeUser() &&
    ['admin','accounting','logistics'].indexOf(currentUser.role) < 0;
}

/* line (по избор) — ред от посока 'wrong_receipt' е САМО ЗА ЧЕТЕНЕ за магазина.
   От тези редове излизат глоби (удръжки от гъвкавата част на обекта), затова
   обектът ги вижда и ги проследява, но не пипа количествата им. Без аргумент
   функцията се държи както преди — общ въпрос "тази роля пипа ли изобщо". */
/* Логистичните складове (Добрич, Търговище) са с роля logistics, но в Разлики
   НЕ са офисът: не добавят, не подават, не редактират и не решават редове
   (28.11.2026, razliki-sklad-prava). Отговарят само по своите бланки -
   SD_WH_BY_CAT, „📬 Прието обратно", „➡️ Към Контролинг", размените. Затова
   четирите предиката по-долу връщат false за склада; останалите места, които
   ги ползват, или вече изключват склада, или стават само по-строги. */
function canEditSD(line) {
  if (!currentUser) return false;
  if (sdIsCOViewer()) return false;
  if (isLogisticsWarehouseUser()) return false;
  if (isWrongReceiptReadOnly(line)) return false;
  return ['admin','accounting','logistics','manager','sklad','info'].indexOf(currentUser.role) >= 0;
}
function canAddSD() {
  return currentUser && !isLogisticsWarehouseUser() && ['admin','accounting','logistics'].indexOf(currentUser.role) >= 0;
}
/* Подаване на нова бланка за разлики - магазинска страна (същите роли като canEditTransit) */
function canSubmitDiff() {
  return currentUser && !sdIsCOViewer() && !isLogisticsWarehouseUser() && ['admin','accounting','logistics','manager','sklad','info'].indexOf(currentUser.role) >= 0;
}
/* Решение по разликата (Заприхождаване/Връщане/Липса) - само централен офис */
function canReviewDiff() {
  return currentUser && !isLogisticsWarehouseUser() && ['admin','accounting','logistics'].indexOf(currentUser.role) >= 0;
}
/* „Липса" се изписва само от централния офис (Цвети, 30.09.2026): магазинът
   не пипа нито статуса, нито кредитното. За „Заприхождаване" и „Връщане"
   статусът си остава на магазина - там е негово задължение. */
function sdStoreLockedMissing(line){
  return !!line && line.type==='missing' && !canReviewDiff();
}
/* Подаване на бланка в посока "Сторна по грешен прием" от ЦЕНТРАЛНИЯ ОФИС - за
   всеки обект. Оперативните счетоводители по обекти са accounting профили с
   разпределение в users.assigned_stores (store_name им е "Централен офис"),
   затова ролята стига и нова роля не е нужна. */
function canSubmitWrongReceipt(){
  return currentUser && ['admin','accounting'].indexOf(currentUser.role) >= 0;
}
/* ...и от МАГАЗИНА - само за собствения му обект (решение на Цвети, 28.09.2026:
   обектът сам хваща грешен прием). Магазин = подава бланки (canSubmitDiff) и не
   е глобален профил, тоест manager/sklad/info - assignedStores() им връща
   собствения обект. Бланката се третира ЕДНАКВО с тези от ЦО: глобите и
   справката (report.js) гледат само direction, не кой я е подал. След
   подаването редовете пак са само за четене за магазина (isWrongReceiptReadOnly). */
function canStoreSubmitWrongReceipt(){
  return !!currentUser && canSubmitDiff() && !isGlobal();
}
/* Един израз за "този ред е сторна по грешен прием и аз съм магазинът".
   Ползва се от canEditSD, от модала за корекция и от модала за редакция -
   за да не се разминат трите места. */
function isWrongReceiptReadOnly(line){
  return !!line && sdLineDirection(line) === 'wrong_receipt' && !canReviewDiff();
}
/* Прикачване на снимка/документ към КОНКРЕТЕН ред: централният офис навсякъде,
   магазинът - само по своите редове. Обектът трябва да може да докаже какво е
   заприходил, без да може да пипне количествата. */
function canAttachSDLine(line){
  if (!currentUser || !line) return false;
  if (['admin','accounting'].indexOf(currentUser.role) >= 0) return true;
  var mine = assignedStores();
  if (!mine) return false; /* глобален профил без разпределение - не е "магазин" */
  return mine.indexOf(line.store_name) >= 0;
}
/* Прикачване на снимка/документ към ЦЯЛАТА бланка, след като тя вече е подадена.
   Дотук снимките се пълнеха само при подаване (diffPendingPhotos), тоест
   пропусната снимка нямаше как да догони бланката. Правата са същите като по
   ред, но се броят по бланката: централният офис навсякъде, магазинът - само
   по своята. canAttachSDLine НЕ се пипа - той решава друг въпрос. */
function canAttachDiffReport(rep){
  if (!currentUser || !rep) return false;
  if (['admin','accounting'].indexOf(currentUser.role) >= 0) return true;
  var mine = assignedStores();
  if (!mine) return false; /* глобален профил без разпределение - не е "магазин" */
  return mine.indexOf(rep.store_name) >= 0;
}
/* Кой извършва действието - едно място за начина, по който се записва авторът
   в resolved_by/completed_by. Същият израз се ползва и за created_by. */
function sdActor(){ return currentUser.display_name || currentUser.email; }
/* fmtDate() в shared.js разчита, че стойността е чиста дата - прави split('-')
   и слепва частите наобратно. Подаден timestamptz ('2026-08-19T12:13:19+00:00')
   излиза като "19T12:13:19+00:00.08.2026". Затова колоните от тип timestamptz
   (created_at, email_sent_at, resolved_at, completed_at) минават оттук:
   отрязваме часа и чак тогава форматираме. fmtDate не се пипа - него го ползват
   десетки места с реални date колони. */
function sdFmtDateTime(val){
  if(val===null||val===undefined||val==='') return '—';
  var s=String(val);
  var t=s.indexOf('T');
  return fmtDate(t>=0?s.slice(0,t):s);
}
/* „дд.мм.гггг" в местно време за timestamptz (01.12.2026): fmtDate(created_at)
   даваше „26T13:40:00+00:00.11.2026“ в „🧾 Премести в Сторна“ и в известието
   за преместване. Местна дата (не първите 10 знака — те са UTC и след
   полунощ по София дават предния ден), както в Excel износа. */
function sdFmtDateLocal(val){
  var d=new Date(val);
  if(!val||isNaN(d.getTime())) return '—';
  return fmtDate(localDateISO(d));
}
/* „дд.мм чч:мм" в местно време — за title-а на повторното пращане от
   долната таблица, където часът е важен (пратено ли е вече днес). */
function sdFmtDayTime(val){
  var d=new Date(val);
  if(!val||isNaN(d.getTime())) return '—';
  function p(n){ return (n<10?'0':'')+n; }
  return p(d.getDate())+'.'+p(d.getMonth()+1)+' '+p(d.getHours())+':'+p(d.getMinutes());
}
/* „дд.мм.гггг чч:мм" в местно време — „подадена …" в картата на бланката
   (етап 3, 16.11.2026). sdFmtDateTime отрязва часа, sdFmtDayTime - годината. */
function sdFmtDateTimeFull(val){
  var d=new Date(val);
  if(!val||isNaN(d.getTime())) return '—';
  function p(n){ return (n<10?'0':'')+n; }
  return p(d.getDate())+'.'+p(d.getMonth()+1)+'.'+d.getFullYear()+' '+p(d.getHours())+':'+p(d.getMinutes());
}
/* Стоковата разписка на доставчика (етап 3, 16.11.2026) лежи в СЪЩИЯ масив
   differences_reports.photos като {url,name,kind:'stokova'}; снимките са без
   kind. Всяко място, което чете photos, ги разделя оттук. */
function diffIsStokova(p){ return !!p && p.kind==='stokova'; }
/* Баджовете до „Доставчик — X" в картата на бланката (етап 4, 17.11.2026).
   „Без документ": докато в photos няма файл с kind 'stokova' — сивият бадж
   + „— чака документ"; щом Цвети го добави през „📄 Добави стокова" —
   „📄 Документът е добавен". Важи и за заварените бланки. „📭 Няма входяща" —
   само бадж. */
function sdDocFlagBadgesHtml(rep){
  if(!rep) return '';
  var pill='margin-left:6px;border-radius:10px;padding:1px 7px;font-size:10.5px;font-weight:600;';
  var h='';
  if(rep.no_document){
    var hasStk=(Array.isArray(rep.photos)?rep.photos:[]).some(diffIsStokova);
    h+= hasStk
      ? '<span class="sd-nodoc-added" style="'+pill+'background:#f0fdfa;color:#0f766e;border:1px solid #99f6e4;">📄 Документът е добавен</span>'
      : '<span style="'+pill+'background:#f1f5f9;color:#64748b;border:1px solid #e2e8f0;">📄 Без документ</span>'+
        '<span class="sd-nodoc-wait" style="margin-left:4px;color:#b45309;font-size:10.5px;font-weight:600;">— чака документ</span>';
  }
  if(rep.no_inbound){
    h+='<span class="sd-noinb-badge" style="'+pill+'background:#fff7ed;color:#9a3412;border:1px solid #fed7aa;">📭 Няма входяща</span>';
  }
  return h;
}
/* Логистични складове - отделни физически обекти (не роля), чиито служители
   влизат с обичайните си профили, но с store_name = точно името на склада.
   Те виждат само разликите, при които ТЕ са насрещната страна (counterpart)
   на междускладов трансфер - Цвети се грижи за доставчиците, складовете се
   разбират директно с магазините получатели.
   Самият списък LOGISTICS_WAREHOUSES живее в shared.js (зарежда се пръв),
   защото го ползват и отчетите през isReportableStore - две копия щяха да
   се разминат при следващия нов склад. */
/* ═══ ОТМЯТАНЕ НА ЗАДАЧАТА „РАЗЛИКИ" (linked_module='stock-diff') ═══════
   Работата на ОБЕКТА по вече подадена бланка отмята вместо него постоянната
   задача за деня. Процесът е двустранен, затова действието на склада или на
   офиса НЕ отмята нищо на магазина.

   Гейтът е ПО-СТРОГ от sdIsInterstoreStoreSide(): той приема и човек, в
   чиито assigned_stores е обектът — счетоводителят по обекти и регионалният
   мениджър. Те действат ОТ ИМЕТО на магазина, а задачата е работа НА
   магазина, затова тук се сравнява само собственият store_name.
   Складът отпада по isLogisticsWarehouseUser() (неговият store_name е името
   на склада), офисът — по isGlobal().

   Самото отмятане (версии за седмицата, notice, дата, втори ред, 409) е в
   markLinkedRecurringTask() в shared.js — общо с Вечерен оборот. */
function sdActorIsOwnStore(store){
  return !!store && !!currentUser && !isGlobal() && !isLogisticsWarehouseUser() &&
    currentUser.store_name === store;
}
/* Извиква се СЛЕД успешния запис по бланката. Провалът на отмятането не
   връща действието назад — то е важното — но не се и премълчава (правило 13):
   червен toast и ред в конзолата. Чекбоксът в Бюлетина остава активен, тоест
   човекът може да се отметне и сам; затова тук няма постоянна лента като при
   оборота. */
function sdMarkDiffTask(store){
  /* ОТ 12.10.2026 отметката идва от базата (stock_diff_sync_completions) и
     ТУК не се пише нищо: двата пътя заедно биха значели два източника за едно
     число, при това неразличими в task_completions (completed_by е име на
     човек и в двата случая — точно затова правилото се мени).
     Функцията не е изтрита, защото трябва да работи до 11.10 включително;
     пълното ѝ махане е записано в claude/open-tasks.md за след 12.10.
     Датата е една за портала и за базата — AUTO_COMPLETE_FROM в shared.js. */
  if(typeof autoCompleteActive==='function' && autoCompleteActive('stock-diff')) return;
  if(!sdActorIsOwnStore(store)) return;
  markLinkedRecurringTask('stock-diff').then(function(res){
    if(!res || res.status!=='failed') return;
    try{console.error('sdMarkDiffTask task_completions → '+res.message);}catch(e){}
    toast('Действието е записано, но задачата в Бюлетина не се отметна','#dc2626');
  });
}
function isLogisticsWarehouseUser(){
  return currentUser && LOGISTICS_WAREHOUSES.indexOf(currentUser.store_name) >= 0;
}
var WH_RESPONSE_LABELS = {sent:'📤 Изпратено',sent_sap:'📄 Изпратено по система',will_send:'⏳ Ще се изпрати','return':'↩️ Обратно движение',send_back:'↩️ Върнете към склада по документ'};

/* ══ Регистър на посоките ══
   ЕДИН източник за подтабовете, броячите и всеки етикет по посока. Преди трета
   посока беше невъзможна тихо: броячите бяха литерали {supplier:0,interstore:0}
   (с hasOwnProperty guard, тоест нов ключ се брои като 0), а всеки етикет беше
   тернар `direction==='supplier' ? A : 'Междускладов'`, тоест всичко непознато
   се показваше като междускладово.
     [0] ключ = differences_reports.direction
     [1] етикет на подтаба
     [2] кратък етикет до бланката в списъка
     [3] подзаглавие на печатната бланка
     [4] как се казва насрещната страна (етикет на полето и в имейла)
     [5] "Установени са разлики при ___" в имейла */
var DIFF_DIRECTIONS = [
  ['supplier','📦 Разлики от доставчици','📦 Доставчик',
   'Разлика при приемане на доставка от доставчик','Доставчик','приемане на доставка'],
  ['interstore','🔄 Разлики от междускладови трансфери','🔄 Междускладов',
   'Разлика при междускладов трансфер','Обект изпращач','междускладов трансфер'],
  ['wrong_receipt','🧾 Сторна по грешен прием','🧾 Сторна по грешен прием',
   'Сторно по грешен прием — разлика между фактура и заприходена стока','Доставчик','сторно по грешен прием'],
  /* МО1б (16.12.2026): обект → обект. store_name = получателят, counterpart =
     изпращачът (обект, не склад). Правилата — блокът sdBs* по-долу. */
  ['between_stores','↔️ Разлики между обекти','↔️ Между обекти',
   'Разлика при трансфер между обекти','Обект изпращач','трансфер между обекти']
];
function diffDirKeys(){ return DIFF_DIRECTIONS.map(function(d){ return d[0]; }); }
/* Липсваща/непозната посока пада на "Доставчик" - същият fallback, който
   sdLineDirection ползва за ръчно добавените редове без report_id. */
function diffDirMeta(dir){
  var f = DIFF_DIRECTIONS.find(function(d){ return d[0] === dir; });
  return f || DIFF_DIRECTIONS[0];
}
function diffDirShortLabel(dir){ return diffDirMeta(dir)[2]; }
function diffDirPrintSub(dir){ return diffDirMeta(dir)[3]; }
function diffDirCounterpartLabel(dir){ return diffDirMeta(dir)[4]; }
function diffDirEmailPhrase(dir){ return diffDirMeta(dir)[5]; }
/* Падежите на насрещната страна в модала за имейл. Стоят ОТДЕЛНО от [4],
   защото българският иска две различни форми на едно и също нещо:
     заглавие  "Изпрати имейл до изпращач"     - нечленувана
     поле "До" "(имейл на доставчика)"          - членувана, родителен
   Обединяването им в един етикет ги изравни към именителен и даде
   "имейл на доставчик" / "имейл до обект изпращач". */
var DIFF_EMAIL_CASES = {
  supplier:      {to:'доставчик', of:'доставчика'},
  interstore:    {to:'изпращач',  of:'обекта изпращач'},
  wrong_receipt: {to:'доставчик', of:'доставчика'},
  between_stores:{to:'изпращач',  of:'обекта изпращач'}
};
function diffDirEmailTo(dir){ return (DIFF_EMAIL_CASES[dir]||DIFF_EMAIL_CASES.supplier).to; }
function diffDirEmailOf(dir){ return (DIFF_EMAIL_CASES[dir]||DIFF_EMAIL_CASES.supplier).of; }
/* Заглавия на двете количествени колони. Схемата не се пипа - quantity и
   quantity_received носят различен СМИСЪЛ според посоката: при сторната по
   грешен прием сравнението е фактура ↔ заприходено, не доставка ↔ получено.
   Знакът носи вида на разликата: заприходено > фактура = приета нефактурирана;
   заприходено < фактура = фактурирана неприета.
   doc/real     - пълните етикети (форма за подаване, имейл)
   docShort/... - за тесните таблици на екрана
   printDoc/... - за печата, където колоните са 11mm и 13mm; там думите остават
                  възможно най-къси, за да не се пречупват на три реда.
                  „По фактура" в 11mm се пречупваше на три реда - в печата
                  остава само „Фактура".
                  printReal е „Реално", не „Получено": на 30.08.2026 реален
                  print preview показа „Получе|но" - осем знака не се побират
                  в 13mm при 7.5pt, дори след като страничният padding падна
                  на 0.8mm. „Реално" е СЪЩАТА дума, която realShort вече
                  ползва за същото поле, не ново съкращение. Ширините не се
                  пипат: 190mm са заковани в
                  tests/diff-print-supplier-col.test.js.
   „Количество … (бр.)", а не „По вх. доставка": към 13.09.2026 в
   stock_differences стояха 21 реда с quantity = номер на входяща доставка
   (1804…/8046…) - подсказката се четеше като „впиши вх. доставка". „(бр.)"
   казва, че тук се пише БРОЙ. При сторна по грешен прием смисълът остава
   фактура ↔ заприходено, затова там думите са други. Печатът не се пипа. */
/* form* - постоянните надписи НАД полетата във формата за подаване (01.10.2026):
   подсказката в самото поле се режеше („Количество по…") и изчезваше щом се
   впише число. Думите са като на хартиената бланка; „(бр.)" остава в
   надписа по същата причина като горе. formSupDoc има смисъл само при
   доставчик. Печатът, таблиците и имейлът ползват другите полета. */
function diffQtyLabels(dir){
  if (dir === 'wrong_receipt') return {doc:'Количество по фактура (бр.)', docShort:'Кол. по фактура',
                                       real:'Реално заприходено (бр.)',  realShort:'Заприходено',
                                       printDoc:'Фактура',     printReal:'Заприх.',
                                       formDoc:'Количество по фактура (бр.)', formSupDoc:'',
                                       formReal:'Реално заприходено (бр.)', unit:'Мярка'};
  /* МО1б: между обекти — документът на изпращача и реално дошлото. */
  if (dir === 'between_stores') return {doc:'Количество по документ (бр.)', docShort:'Кол. по документ',
                                       real:'Реално дошло (бр.)',  realShort:'Дошло',
                                       printDoc:'Кол.',        printReal:'Реално',
                                       formDoc:'По документ (бр.)', formSupDoc:'',
                                       formReal:'Реално дошло (бр.)', unit:'Мярка'};
  /* „по входяща", не „по док." — Цвети: „Кол. по док." се бърка (29.09.2026).
     Важи за доставчик и междускладов; printDoc и сторната не се пипат. */
  return {doc:'Количество по входяща (бр.)', docShort:'Кол. по входяща',
          real:'Реално получено (бр.)',        realShort:'Реално',
          printDoc:'Кол.',        printReal:'Реално',
          formDoc:'По входяща доставка (бр.)', formSupDoc:'По стокова на доставчика (бр.)',
          formReal:'Реално получено (бр.)', unit:'Мярка'};
}
/* Изпращане на имейл до доставчик - Цветелина Тенева + admin (за тестване/подпомагане) */
function canSendDiffEmail() {
  if (!currentUser) return false;
  if ((currentUser.email||'').toLowerCase() === 'c.teneva@temax.bg') return true;
  return currentUser.role === 'admin';
}

var DIFF_SB  = 'https://xiwkdiqqplgdcrkewgtv.supabase.co';
var DIFF_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhpd2tkaXFxcGxnZGNya2V3Z3R2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1NTA5MjYsImV4cCI6MjA5NTEyNjkyNn0.aOlvvQI6x5wS60iH7rMDD7j_Go9FMP1YkWrLnfeL0CA';
var DIFF_BKT = 'bulletin-files'; /* преизползваме съществуващия bucket, отделен префикс на пътя */

/* ─── razliki-api (етап Р1, 14.12.2026, сесия razliki-r1) ─────────────────
   Записите по D1 (подаване), D2 (нов ред / редакция), D3 (корекция от
   обекта) и D18–D21 (attachments на реда / photos на бланката) минават САМО
   през едж функцията razliki-api с пропуска (currentSession); правата —
   там (supabase/functions/razliki-api/rules.js, копие 1:1 на правилата тук;
   синхрон в tests/razliki-rules-sync.test.js). Проверките тук остават като
   първа (по-ранен тост). Не добавяй sbPost/sbPatch към тези пътища —
   заковано в tests/razliki-r1.test.js. Самите файлове в bulletin-files — с
   публичния ключ (решение 9, отделна точка).
   Етап Р2 (16.12.2026, сесия razliki-r2): и действията на обекта и склада —
   D4 sdSetStoreResponse, D5 submitStoreSentBack, D6 submitStoreLateReceive,
   D7 sdConfirmInterstore, D8 sdMarkTaken, D9 submitWarehouseResponse,
   D10 submitSDStockFixed, D11 submitSDToCO, D23 sdStoreDeleteLine, D24
   submitSDStoreDeleteReport (обектът). Кой / кога и самите стойности смята
   сървърът; затварянето на бланката при последен ред (D6, D7) и триенето на
   бланка с редовете (D24) — в една транзакция там.
   Етап Р3а (17.12.2026, сесия razliki-r3): и действията на офиса —
   D12 sdRouteCloseApply (route_close), D13 resolveDiffLine (line_resolve —
   ред + „За връщане“ + бланка в една транзакция), autoCreateReturnFromDiff
   (line_return_add), D14 sdToggleCreditNote, D16 sdSkipDiffEmail, D17
   sendDiffEmail (отбелязването; самото писмо — sendEmail, както досега).
   Етап Р3б (18.12.2026, сесия razliki-r3b): D15 submitSDMove (report_move),
   D22 sdDelete (line_delete), D24 sdDeleteReport на admin (report_delete) —
   всяко в една транзакция на сървъра; файловете — след успеха, по адресите
   от сървъра.
   Етап Р4 (18.12.2026, сесия razliki-r4): размените — D25 submitSwapLink /
   sdMarkSwapLine (swap_link), D26 sdUnlinkSwap (swap_unlink), D27
   submitSwapSent (swap_sent), D28 sdReceiveSwap (swap_receive), D29
   sdCloseSwap (swap_close); многостъпковите — в една транзакция на сървъра.
   Връща {ok, status, data}. 401 session_expired → модалът за повторен вход
   (kasaReauth) и една повторна заявка; формата остава отворена и попълнена.
   Двоен клик: докато заявка със същото действие + id тече, второто
   извикване връща {busy:true} без заявка. */
var razlikiApiPending = {};
function razlikiApi(action, params){
  params = params || {};
  var key = action+'|'+(params.id!=null?params.id:'');
  if(razlikiApiPending[key]) return Promise.resolve({ok:false,busy:true,status:0,data:{}});
  razlikiApiPending[key] = true;
  var send = function(){
    var b = {action:action, session:currentSession};
    for(var k in params) if(Object.prototype.hasOwnProperty.call(params,k) && params[k]!==undefined) b[k] = params[k];
    return fetch(DIFF_SB+'/functions/v1/razliki-api',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+DIFF_KEY,'apikey':DIFF_KEY},
      body:JSON.stringify(b)
    }).then(function(r){
      return r.json().catch(function(){return null;}).then(function(d){
        return {ok:r.ok&&!!d&&d.ok===true,status:r.status,data:d||{}};
      });
    }).catch(function(){
      return {ok:false,status:0,data:{reason:'network',message:'Няма връзка със сървъра.'}};
    });
  };
  return send().then(function(res){
    if(res.status===401&&res.data&&res.data.reason==='session_expired'&&typeof kasaReauth==='function'){
      return kasaReauth().then(send,function(e){
        return {ok:false,status:401,data:{reason:'reauth_cancelled',message:(e&&e.message)||'Сесията е изтекла.'}};
      });
    }
    return res;
  }).then(function(res){
    delete razlikiApiPending[key];
    if(!res.ok){ try{console.error('razliki-api '+action+' → '+(res.status||'мрежов срив')+': '+((res.data&&res.data.message)||''));}catch(e){} }
    return res;
  });
}
/* Провал на запис през razliki-api: ВИНАГИ червен тост — досегашният текст +
   причината от сървъра (отказ на права 403, изтекла сесия, мрежа). */
function razlikiFail(base, res){
  if(res && res.busy) return;
  var m = res && res.data && res.data.message;
  toast(m && m!==base ? base+': '+m : base, '#dc2626');
}
/* Ключовете, които модалът на реда праща към line_save (бял списък и на
   сървъра — LINE_SAVE_FIELDS). Кой / кога (created_by, resolved_*,
   completed_*, store_corrected_at) смята сървърът. */
var SD_SAVE_KEYS = ['store_name','supplier','material_code','material_name','quantity','order_number','confirmed_date',
  'type','status','comment','resolution_comment','quantity_received','quantity_supplier_doc','return_order_number'];
function sdPickKeys(data, keys){
  var o = {};
  keys.forEach(function(k){ if(Object.prototype.hasOwnProperty.call(data,k)) o[k] = data[k]; });
  return o;
}

/* ══ МО1б (16.12.2026, сесия razliki-mo1b) — Разлики между обекти ══
   claude/razliki-mezhdu-obekti-dizajn.md т.8 и раздел „Решения“.
   Посоката 'between_stores': store_name = получателят (подава бланката),
   counterpart = изпращачът (обект, не склад / ЦО). Всички записи — през
   razliki-api (report_submit, bs_sender_respond, bs_receiver_confirm,
   bs_close). Правилата по-долу са КОПИЕ 1:1 на rzBs* в
   supabase/functions/razliki-api/rules.js (с currentUser / sdMe вместо
   аргумента u); синхронът — tests/razliki-rules-sync.test.js, секция 7.
   Видимост (решение на Тенчо 16.12): ключът app_settings.between_stores_stores
   решава САМО кой ПОДАВА (обектът-получател). Изпращач извън ключа вижда
   реда и отговаря (razliki-api не гледа ключа при bs_*). Обектът вижда
   бланките си като получател и като изпращач (sdLoadBsExtra), регионалният —
   своите, групата controlling — всички. */
var SD_BS = 'between_stores';
var SD_BS_CATS = ['undelivered', 'excess', 'damaged'];
var SD_BS_SENDER_BY_CAT = {
  undelivered: ['send_next', 'accept_by_doc', 'disagree'],
  excess: ['return_next', 'keep', 'disagree'],
  damaged: ['send_next', 'accept_by_doc', 'disagree']
};
var SD_BS_SENDER_VALUES = ['send_next', 'accept_by_doc', 'return_next', 'keep', 'disagree'];
var SD_BS_CONFIRM_FOR = { accepted: ['send_next', 'return_next'], written_off: ['accept_by_doc', 'keep'] };
var SD_BS_CONFIRM_VALUES = ['accepted', 'written_off'];
var SD_BS_STORE_ROLES = ['manager', 'sklad'];
var SD_BS_CONTROLLING = 'controlling';
var SD_BS_KEY = 'between_stores_stores';
var SD_BS_DEADLINE_DAYS = 3; /* работни дни за отговор на изпращача (т.5 на дизайна) */
/* Надписите на бутоните на изпращача — по вида на разликата (решение 1). */
var SD_BS_SENDER_LABELS = {
  undelivered: { send_next: '🚚 Изпращам със следващия превоз', accept_by_doc: '📄 Приемете по документ', disagree: '✋ Не съм съгласен' },
  excess: { return_next: '🚚 Върнете със следващия превоз', keep: '📦 Задръжте го', disagree: '✋ Не съм съгласен' },
  damaged: { send_next: '🚚 Изпращам замяна със следващия превоз', accept_by_doc: '📄 Приемете, правя корекция в SAP', disagree: '✋ Не съм съгласен' }
};
var SD_BS_CONFIRM_LABELS = { accepted: '✅ Прието', written_off: '📄 Изписано' };
var sdBsKeyStores = [];  /* app_settings.between_stores_stores — кой ПОДАВА */
var sdBsAllStores = [];  /* имената от stores (за изпращача във формата) */

/* ── копия на rules.js ── */
function sdBsListOf(v) {
  if (Array.isArray(v)) return v.map(function (s) { return String(s).trim(); }).filter(Boolean);
  if (typeof v !== 'string') return [];
  return v.replace(/^{|}$/g, '').split(',').map(function (s) { return s.trim().replace(/^"|"$/g, ''); }).filter(Boolean);
}
function sdBsIsStore(name, allStores) {
  return !!name && (allStores || []).indexOf(name) >= 0 && LOGISTICS_WAREHOUSES.indexOf(name) < 0 && !isCentralOffice(name);
}
/* = rzBsSubmitCheck. null = позволено, иначе {status, msg}. */
function sdBsSubmitCheck(store, counterpart, keyStores, allStores) {
  if (isLogisticsWarehouseUser() || !canSubmitDiff()) return { status: 403, msg: 'Нямаш права за това действие' };
  if (!store) return { status: 400, msg: 'Избери магазин' };
  var mine = assignedStores();
  if (mine && mine.indexOf(store) < 0) return { status: 403, msg: 'Бланка се подава само за обект от твоя обхват (' + store + ')' };
  if (!sdBsIsStore(store, allStores)) return { status: 400, msg: 'Получателят трябва да е обект (не склад и не ЦО)' };
  if (sdBsListOf(keyStores).indexOf(store) < 0) return { status: 403, msg: '„Между обекти“ още не е пуснато за ' + store };
  if (!counterpart) return { status: 400, msg: 'Избери обект изпращач' };
  if (counterpart === store) return { status: 400, msg: 'Изпращачът и получателят са един и същ обект' };
  if (!sdBsIsStore(counterpart, allStores)) return { status: 400, msg: 'Изпращачът трябва да е обект (не склад и не ЦО)' };
  return null;
}
/* = rzBsLineCheck. */
function sdBsLineCheck(cat) {
  if (cat === 'wrong_item') return { status: 400, msg: '„Друг артикул“ се подава като два реда: липса на поръчания и излишък на дошлия' };
  if (SD_BS_CATS.indexOf(cat) < 0) return { status: 400, msg: 'Избери вид на разликата: липса, излишък или повредено' };
  return null;
}
function sdBsStoreSide(store) { return !!currentUser && !!store && SD_BS_STORE_ROLES.indexOf(currentUser.role) >= 0 && currentUser.store_name === store; }
function sdBsIsSender(rep) { return !!rep && (rep.direction || 'supplier') === SD_BS && sdBsStoreSide(rep.counterpart); }
function sdBsIsReceiver(rep) { return !!rep && (rep.direction || 'supplier') === SD_BS && sdBsStoreSide(rep.store_name); }
/* = rzBsSenderValues — бутоните на изпращача ([] = няма). */
function sdBsSenderValues(l, rep) {
  if (!l || !sdBsIsSender(rep)) return [];
  if (l.status === 'received' || l.sender_response || l.escalated_at) return [];
  return (SD_BS_SENDER_BY_CAT[String(l.difference_category || '')] || []).slice();
}
/* Грешката на rzBsSenderPatch (null = минава). */
function sdBsSenderCommentError(val, comment) {
  var c = String(comment == null ? '' : comment).trim();
  return val === 'disagree' && !c ? 'Впиши защо не си съгласен' : null;
}
/* = rzBsConfirmValues — бутоните на получателя. */
function sdBsConfirmValues(l, rep) {
  if (!l || !sdBsIsReceiver(rep)) return [];
  if (l.status === 'received' || l.escalated_at || l.receiver_confirm) return [];
  var s = String(l.sender_response || '');
  if (!s || s === 'disagree') return [];
  return SD_BS_CONFIRM_VALUES.filter(function (k) { return SD_BS_CONFIRM_FOR[k].indexOf(s) >= 0; });
}
/* = rzBsIsCloser: група controlling или регионален на единия от двата обекта.
   notify_groups / is_regional / assigned_stores — от sdMe (sdLoadMe). */
function sdBsIsCloser(rep) {
  if (!currentUser || !rep || (rep.direction || 'supplier') !== SD_BS) return false;
  if (sdBsListOf(sdMe.groups).indexOf(SD_BS_CONTROLLING) >= 0) return true;
  if (sdMe.is_regional !== true) return false;
  var mine = sdBsListOf(sdMe.stores);
  return mine.indexOf(rep.store_name) >= 0 || mine.indexOf(rep.counterpart) >= 0;
}
/* Бутонът „Приключи“ — условието на bs_close в handler.ts. */
function sdBsCanClose(l, rep) {
  return !!l && sdBsIsCloser(rep) && !!l.escalated_at && l.status !== 'received';
}
function sdBsCloseCommentError(comment) {
  return String(comment == null ? '' : comment).trim() ? null : 'Впиши как е приключено';
}

/* ── видимост и данни ── */
function sdIsBsRep(rep) { return !!rep && rep.direction === SD_BS; }
/* Ред, по който изпращачът вече е действал — обектът-получател не го
   коригира (✏️) и не трие ред / бланка. = rzBsLocked / rzBsStoreLocked
   (razliki-api отказва с 403). */
var SD_BS_LOCKED_MSG = 'Изпращачът вече е отговорил — редът не се коригира и не се трие';
function sdBsLocked(l) { return !!l && (!!l.sender_response || !!l.escalated_at || l.status === 'received'); }
function sdBsStoreLocked(l, rep) { return !!rep && (rep.direction || 'supplier') === SD_BS && sdBsLocked(l); }
/* Може ли текущият потребител да подаде „Между обекти“ за поне един обект. */
function sdBsCanSubmitAny() {
  if (!currentUser || isLogisticsWarehouseUser() || !canSubmitDiff()) return false;
  var key = sdBsListOf(sdBsKeyStores);
  if (!key.length) return false;
  var mine = assignedStores();
  return !mine || mine.some(function (s) { return key.indexOf(s) >= 0; });
}
/* Подтабът „Между обекти“: офисът — винаги; обектът — ако може да подава или
   има такава бланка (като изпращач). Складът няма подтабове. */
function sdDirTabVisible(k) {
  if (k !== SD_BS) return true;
  if (!currentUser) return false;
  if (isGlobal()) return true;
  return sdBsCanSubmitAny() || (diffReports || []).some(sdIsBsRep);
}
function sdLoadBsKey() {
  return sbGetOk('app_settings', 'key=eq.' + SD_BS_KEY + '&select=key,value').then(function (r) {
    var row = r.ok ? r.rows.filter(function (x) { return x && x.key === SD_BS_KEY; })[0] : null;
    sdBsKeyStores = row ? sdBsListOf(row.value) : [];
  }).catch(function () { sdBsKeyStores = []; });
}
/* Бланките „Между обекти“, в които обектът (или обхватът на регионалния) е
   ИЗПРАЩАЧ — основното четене е по store_name (получателя). Групата
   controlling чете всички. Кой вижда всичко (storeQ празно) — нищо повече. */
function sdLoadBsExtra() {
  if (!currentUser || isLogisticsWarehouseUser() || sdIsCOViewer()) return Promise.resolve();
  if (!storeQ()) return Promise.resolve();
  var ctl = sdBsListOf(sdMe.groups).indexOf(SD_BS_CONTROLLING) >= 0;
  return sdGetAllPaged('differences_reports', 'direction=eq.' + SD_BS + (ctl ? '' : storeQ('counterpart')) + '&order=created_at.desc,id.desc').then(function (reps) {
    var have = {};
    diffReports.forEach(function (r) { have[String(r.id)] = 1; });
    /* Същото условие и тук, не само в заявката — бланка извън него не се слива. */
    var mine = assignedStores() || [];
    var add = (reps || []).filter(function (r) {
      return r && r.direction === SD_BS && !have[String(r.id)] && (ctl || mine.indexOf(r.counterpart) >= 0);
    });
    if (!add.length) return;
    diffReports = diffReports.concat(add);
    var ids = add.map(function (r) { return r.id; }), chunks = [];
    for (var i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
    return Promise.all(chunks.map(function (c) {
      return sdGetAllPaged('stock_differences', 'report_id=in.(' + c.map(function (x) { return encodeURIComponent(x); }).join(',') + ')&order=created_at.desc.nullslast,id.desc');
    })).then(function (parts) {
      var seen = {}, want = {};
      ids.forEach(function (x) { want[String(x)] = 1; });
      sdData.forEach(function (l) { seen[String(l.id)] = 1; });
      parts.forEach(function (rows) { (rows || []).forEach(function (l) { if (l && want[String(l.report_id)] && !seen[String(l.id)]) { seen[String(l.id)] = 1; sdData.push(l); } }); });
    });
  }).catch(function (e) {
    try { console.error('sdLoadBsExtra', e); } catch (_) {}
    toast('„Между обекти“: бланките, в които сте изпращач, не се заредиха', '#d97706');
  });
}

/* ── картата на реда ── */
function sdBsSenderLabel(l, val) {
  var m = SD_BS_SENDER_LABELS[String((l && l.difference_category) || '')] || {};
  return m[val] || (val === 'disagree' ? '✋ Не съм съгласен' : val);
}
/* Срокът за отговор на изпращача: подаване в ден D (по часовника на обекта)
   → addBgWorkdays(D, 3). Невалидна дата → null (addBgWorkdays иначе върти). */
function sdBsDeadline(rep) {
  if (!rep || !rep.created_at) return null;
  var d = new Date(rep.created_at);
  if (isNaN(d.getTime())) return null;
  return addBgWorkdays(localDateISO(d), SD_BS_DEADLINE_DAYS);
}
/* Чий е ходът. who: 'sender' | 'receiver' | 'closer'; null = затворен. */
function sdBsTurn(l, rep) {
  if (!l || !rep || l.status === 'received') return null;
  if (l.escalated_at) return { who: 'closer', text: 'Ход: регионален / Контролинг' + (l.escalation_reason === 'disagree' ? ' (изпращачът не е съгласен)' : ' (изтекъл срок)') };
  if (!l.sender_response) return { who: 'sender', text: 'Ход: изпращача — ' + (rep.counterpart || '—') };
  return { who: 'receiver', text: 'Ход: получателя — ' + (rep.store_name || '—') };
}
/* Обектът е на ход по реда (17.12, находка 1): изпращачът при „Ход: изпращача“,
   получателят при „Ход: получателя“ — същото правило като реда „Ход:“ на
   картата (sdBsTurn), не второ. За изгледа „Решени редове“ на обекта. */
function sdBsMyTurn(l, rep) {
  var t = sdBsTurn(l, rep);
  return !!t && ((t.who === 'sender' && sdBsIsSender(rep)) || (t.who === 'receiver' && sdBsIsReceiver(rep)));
}
function sdBsTurnHtml(l, rep) {
  var t = sdBsTurn(l, rep);
  if (!t) return '';
  var h = '<div class="sd-bs-turn" style="margin-top:3px;font-size:11px;font-weight:600;color:#475569;">' + esc(t.text) + '</div>';
  if (t.who === 'sender') {
    var due = sdBsDeadline(rep);
    if (due) {
      var late = today() > due;
      h += '<div class="sd-bs-due" style="font-size:10.5px;color:' + (late ? '#dc2626;font-weight:700' : '#64748b') + ';">' +
        (late ? '⚠️ Срокът за отговор изтече ' : 'Срок за отговор: ') + fmtDate(due) + '</div>';
    }
  }
  return h;
}
/* Надписът на затворен ред — по посока (дизайн т.8). */
function sdBsClosedLabel(l) {
  if (!l || l.status !== 'received') return '';
  var how = l.receiver_confirm === 'accepted' ? 'прието' : (l.receiver_confirm === 'written_off' ? 'изписано' : 'приключено');
  return '✅ Затворено — ' + how + ' от ' + (l.completed_by || '—') + (l.completed_at ? ' · ' + sdFmtDayMonth(l.completed_at) : '');
}
/* Статусът на ОТВОРЕН ред „Между обекти“ в реда / печата (МО1в, 17.12) — текстът
   „Ход: …“ от sdBsTurn, не „⏳ НЕВЗЕТА“ на стария път. Без бланка (Минуси
   без diffReports) — само „⏳ Отворен“. */
function sdBsOpenLabel(l, rep) {
  var t = sdBsTurn(l, rep || diffReports.find(function (x) { return l && x.id === l.report_id; }));
  return t ? t.text : '⏳ Отворен';
}
function sdBsCellHtml(l, rep) {
  var h = '';
  if (l.sender_response) {
    h += '<div class="sd-bs-resp" style="font-size:11px;white-space:normal;"><span style="color:#64748b;">Изпращачът:</span> <b>' + esc(sdBsSenderLabel(l, l.sender_response)) + '</b>' +
      (l.sender_response_by ? ' · ' + esc(l.sender_response_by) : '') + (l.sender_response_at ? ' · ' + sdFmtDayMonth(l.sender_response_at) : '') +
      (l.sender_response_comment ? '<div style="color:#1e293b;">💬 ' + esc(l.sender_response_comment) + '</div>' : '') + '</div>';
  }
  if (l.status === 'received') {
    h += '<div class="sd-bs-closed" style="font-size:11px;color:#047857;font-weight:600;white-space:normal;">' + esc(sdBsClosedLabel(l)) +
      (l.resolution_comment ? ' — <span style="font-weight:400;color:#1e293b;">' + esc(l.resolution_comment) + '</span>' : '') + '</div>';
    return h;
  }
  var btn = function (cls, attrs, label, bg, fg) {
    return '<button class="' + cls + '" ' + attrs + ' style="border:1px solid ' + fg + ';background:' + bg + ';color:' + fg + ';border-radius:5px;padding:2px 8px;font-size:10.5px;font-weight:600;cursor:pointer;margin:2px 2px 0 0;">' + label + '</button>';
  };
  sdBsSenderValues(l, rep).forEach(function (v) {
    h += btn('sd-bs-send', 'data-lid="' + escAttr(String(l.id)) + '" data-val="' + v + '" onclick="sdBsSenderClick(this.dataset.lid,this.dataset.val)"',
      sdBsSenderLabel(l, v), v === 'disagree' ? '#fef2f2' : '#eff6ff', v === 'disagree' ? '#dc2626' : '#2563eb');
  });
  sdBsConfirmValues(l, rep).forEach(function (v) {
    h += btn('sd-bs-confirm', 'data-lid="' + escAttr(String(l.id)) + '" data-val="' + v + '" onclick="sdBsConfirmClick(this.dataset.lid,this.dataset.val)"',
      SD_BS_CONFIRM_LABELS[v], '#f0fdf4', '#16a34a');
  });
  if (sdBsCanClose(l, rep)) {
    h += btn('sd-bs-close', 'data-lid="' + escAttr(String(l.id)) + '" onclick="openSDBsCloseModal(this.dataset.lid)"', '✅ Приключи', '#ecfdf5', '#047857');
  }
  return h + sdBsTurnHtml(l, rep);
}

/* Списъкът „Обект изпращач“ във формата: обектите от stores без склад / ЦО
   и без получателя. Смяна на „Магазин“ го строи наново. */
function sdBsFillSenders(sel) {
  var storeEl = document.getElementById('diff-store');
  if (storeEl && storeEl.tagName === 'SELECT') storeEl.onchange = function () {
    var d = document.getElementById('diff-direction');
    var s2 = document.getElementById('diff-counterpart');
    if (d && d.value === SD_BS && s2) sdBsFillSenders(s2);
  };
  return loadAllStores().then(function (list) {
    sdBsAllStores = Array.isArray(list) ? list.slice() : [];
    var dirEl = document.getElementById('diff-direction');
    if (!dirEl || dirEl.value !== SD_BS) return;
    var store = storeEl ? String(storeEl.value || '').trim() : '';
    var keep = sel.value || sel.getAttribute('data-want') || '';
    var opts = sdBsAllStores.filter(function (n) { return sdBsIsStore(n, sdBsAllStores) && n !== store; });
    sel.innerHTML = '<option value="">-- Избери обект --</option>' + opts.map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('');
    if (keep && opts.indexOf(keep) >= 0) sel.value = keep;
  });
}

/* ── действията (всички през razliki-api) ── */
function sdBsLineCtx(lid) {
  var l = (sdData || []).find(function (x) { return String(x.id) === String(lid); }) || null;
  var rep = l ? (diffReports || []).find(function (x) { return x.id === l.report_id; }) || null : null;
  return { l: l, rep: rep };
}
/* Отговорът е приет от сървъра → редът тук + известието + презареждане. */
function sdBsApplyRow(lid, row) {
  var i = (sdData || []).findIndex(function (x) { return String(x.id) === String(lid); });
  if (i >= 0 && row) sdData[i] = Object.assign({}, sdData[i], row);
}
function sdBsSenderClick(lid, val) {
  var c = sdBsLineCtx(lid);
  if (!c.l || sdBsSenderValues(c.l, c.rep).indexOf(val) < 0) { toast('Някой вече е отговорил по реда — списъкът е опреснен', '#d97706'); loadStockDiff(); return; }
  if (val === 'disagree') { openSDBsDisagreeModal(lid); return; }
  sdBsSendResponse(lid, val, '');
}
function sdBsSendResponse(lid, val, comment) {
  var c = sdBsLineCtx(lid);
  var err = sdBsSenderCommentError(val, comment);
  if (err) { toast(err, '#dc2626'); return Promise.resolve(false); }
  return razlikiApi('bs_sender_respond', { id: lid, value: val, comment: comment || null }).then(function (res) {
    if (res.busy) return false;
    if (!res.ok) { razlikiFail('Отговорът не е записан', res); loadStockDiff(); return false; }
    var el = document.getElementById('sdbs-ov'); if (el) el.remove();
    sdBsApplyRow(lid, res.data.row);
    toast(val === 'disagree' ? 'Записано — редът отива при регионалния / Контролинга' : 'Отговорът е записан — получателят ще потвърди');
    sdBsNotify(val === 'disagree' ? 'disagree' : 'respond', { line: Object.assign({}, c.l, res.data.row || {}), rep: c.rep, value: val, comment: comment });
    loadStockDiff();
    return true;
  });
}
function sdBsConfirmClick(lid, val) {
  var c = sdBsLineCtx(lid);
  if (!c.l || sdBsConfirmValues(c.l, c.rep).indexOf(val) < 0) { toast('Редът вече е променен — списъкът е опреснен', '#d97706'); loadStockDiff(); return Promise.resolve(false); }
  return razlikiApi('bs_receiver_confirm', { id: lid, value: val }).then(function (res) {
    if (res.busy) return false;
    if (!res.ok) { razlikiFail('Потвърждението не е записано', res); loadStockDiff(); return false; }
    sdBsApplyRow(lid, res.data.row);
    toast('✅ Редът е затворен — ' + (val === 'accepted' ? 'прието' : 'изписано'));
    sdBsNotify('confirm', { line: Object.assign({}, c.l, res.data.row || {}), rep: c.rep, value: val });
    loadStockDiff();
    return true;
  });
}
function sdBsModalHtml(title, sub, placeholder, okLabel, okFn, lid) {
  return '<div class="bov open" id="sdbs-ov"><div class="bmod" style="width:440px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">' + title + '</div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">' + sub + '</div>' +
    '<textarea class="fi" id="sdbs-comment" rows="3" placeholder="' + escAttr(placeholder) + '"></textarea>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">' +
    '<button onclick="document.getElementById(\'sdbs-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button id="sdbs-ok" data-lid="' + escAttr(String(lid)) + '" onclick="' + okFn + '(this.dataset.lid)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">' + okLabel + '</button>' +
    '</div></div></div>';
}
function sdBsItemText(l) { return (l.material_code ? l.material_code + ' ' : '') + (l.material_name || ''); }
function openSDBsDisagreeModal(lid) {
  var c = sdBsLineCtx(lid);
  if (!c.l) return;
  var old = document.getElementById('sdbs-ov'); if (old) old.remove();
  document.body.insertAdjacentHTML('beforeend', sdBsModalHtml('✋ Не съм съгласен', esc(sdBsItemText(c.l)) + ' · ' + esc(c.rep ? c.rep.store_name || '' : '') +
    '<br>Редът отива при регионалния / Контролинга.', 'Защо не сте съгласни (задължително)', 'Изпрати', 'submitSDBsDisagree', lid));
}
function submitSDBsDisagree(lid) {
  var el = document.getElementById('sdbs-comment');
  return sdBsSendResponse(lid, 'disagree', el ? el.value : '');
}
function openSDBsCloseModal(lid) {
  var c = sdBsLineCtx(lid);
  if (!c.l || !sdBsCanClose(c.l, c.rep)) { toast('Нямаш права за това действие', '#dc2626'); return; }
  var old = document.getElementById('sdbs-ov'); if (old) old.remove();
  document.body.insertAdjacentHTML('beforeend', sdBsModalHtml('✅ Приключи реда', esc(sdBsItemText(c.l)) + ' · ' + esc(c.rep.counterpart || '') + ' → ' + esc(c.rep.store_name || ''),
    'Как е приключено (задължително)', '✅ Приключи', 'submitSDBsClose', lid));
}
function submitSDBsClose(lid) {
  var c = sdBsLineCtx(lid);
  var el = document.getElementById('sdbs-comment');
  var comment = el ? el.value : '';
  var err = sdBsCloseCommentError(comment);
  if (err) { toast(err, '#dc2626'); return Promise.resolve(false); }
  return razlikiApi('bs_close', { id: lid, comment: String(comment).trim() }).then(function (res) {
    if (res.busy) return false;
    if (!res.ok) { razlikiFail('Редът не е приключен', res); loadStockDiff(); return false; }
    var ov = document.getElementById('sdbs-ov'); if (ov) ov.remove();
    sdBsApplyRow(lid, res.data.row);
    toast('✅ Редът е приключен');
    sdBsNotify('close', { line: Object.assign({}, c.l, res.data.row || {}), rep: c.rep, comment: comment });
    loadStockDiff();
    return true;
  });
}

/* ── известията (дизайн т.6, решение 5) — от браузъра, след успешния запис ──
   submit   → manager + sklad на изпращача: push + имейл;
   respond  → manager + sklad на получателя: само push;
   disagree → получателят (push) + регионалните на ДВАТА обекта и група
              controlling: push + имейл;
   confirm  → manager + sklad на изпращача: push;
   close    → manager + sklad на двата обекта: push.
   Провал → жълт toast, записът остава. sendEmail стои тук заради
   „Кой какво получава“ (admin.js, WHO_BROWSER_MAILS). */
var SD_BS_USERS_Q = 'active=eq.true&select=email,display_name,role,store_name,is_regional,assigned_stores,notify_groups,active';
function sdBsRecipients(users, kind, rep) {
  var push = [], mail = [], seenP = {}, seenM = {};
  var add = function (list, seen, u) { var k = u.email || u.display_name; if (k && !seen[k]) { seen[k] = 1; list.push(u); } };
  var storeOf = function (u, s) { return u.store_name === s && SD_BS_STORE_ROLES.indexOf(u.role) >= 0; };
  (users || []).forEach(function (u) {
    if (!u || u.active === false || !rep) return;
    var sender = storeOf(u, rep.counterpart), receiver = storeOf(u, rep.store_name);
    if (kind === 'submit' && sender) { add(push, seenP, u); add(mail, seenM, u); }
    if ((kind === 'respond' || kind === 'disagree') && receiver) add(push, seenP, u);
    if (kind === 'confirm' && sender) add(push, seenP, u);
    if (kind === 'close' && (sender || receiver)) add(push, seenP, u);
    if (kind === 'disagree') {
      var st = sdBsListOf(u.assigned_stores);
      var esc8 = sdBsListOf(u.notify_groups).indexOf(SD_BS_CONTROLLING) >= 0 ||
        (u.is_regional === true && (st.indexOf(rep.store_name) >= 0 || st.indexOf(rep.counterpart) >= 0));
      if (esc8) { add(push, seenP, u); add(mail, seenM, u); }
    }
  });
  return { push: push, mail: mail };
}
function sdBsNotifyText(kind, info) {
  var rep = info.rep || {}, l = info.line || {};
  var head = 'Разлики между обекти · ' + (rep.counterpart || '—') + ' → ' + (rep.store_name || '—') + ': ';
  if (kind === 'submit') {
    var due = sdBsDeadline(rep);
    return head + 'нова бланка, ' + (info.lines || []).length + ' арт. — отговорете' + (due ? ' до ' + fmtDate(due) : '');
  }
  if (kind === 'respond') return head + sdBsSenderLabel(l, info.value) + ' · ' + sdBsItemText(l) + ' — потвърдете';
  if (kind === 'disagree') return head + 'изпращачът не е съгласен · ' + sdBsItemText(l) + ' — ' + String(info.comment || '').trim();
  if (kind === 'confirm') return head + (SD_BS_CONFIRM_LABELS[info.value] || '') + ' · ' + sdBsItemText(l);
  return head + 'приключено от ' + (currentUser.display_name || currentUser.email) + ' · ' + sdBsItemText(l);
}
function sdBsNotify(kind, info) {
  var rep = info.rep;
  var warn = function (msg) { toast('Записано, но известието ' + msg, '#d97706'); return false; };
  if (!rep) return Promise.resolve(false);
  var text = sdBsNotifyText(kind, info);
  var where = 'Отворете: Разлики → ' + DIFF_DIRECTIONS.filter(function (d) { return d[0] === SD_BS; })[0][1];
  return sbGetOk('users', SD_BS_USERS_Q).then(function (res) {
    if (!res.ok) return warn('не тръгна (получателите не се прочетоха)');
    var rec = sdBsRecipients(res.rows, kind, rep);
    if (!rec.push.length && !rec.mail.length) return warn('няма получатели');
    var names = rec.push.map(function (u) { return u.display_name; }).filter(Boolean);
    var emails = rec.mail.map(function (u) { return u.email; }).filter(Boolean);
    var items = kind === 'submit' ? (info.lines || []).map(sdBsItemText) : [sdBsItemText(info.line || {})];
    var html = '<p>' + esc(text) + '</p><p>Изпращач: ' + esc(rep.counterpart || '—') + '<br>Получател: ' + esc(rep.store_name || '—') +
      '<br>От: ' + esc(currentUser.display_name || currentUser.email) + '</p>' +
      '<ul>' + items.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>' +
      '<p>' + esc(where) + '</p>';
    return Promise.all([
      names.length && typeof pushToPeople === 'function' ? pushToPeople(names, 'Разлики', text + ' · ' + where) : Promise.resolve({ ok: true, skipped: true }),
      emails.length && typeof sendEmail === 'function' ? sendEmail(emails, text, html) : Promise.resolve({ ok: true, skipped: true })
    ]).then(function (r) {
      var bad = [];
      if (!r[0] || !r[0].ok) bad.push('push');
      if (!r[1] || !r[1].ok) bad.push('имейл');
      if (bad.length) return warn('не тръгна (' + bad.join(', ') + ')');
      return true;
    });
  }).catch(function (e) { return warn('не тръгна (' + ((e && e.message) || e) + ')'); });
}

var diffReports = [];       /* differences_reports - заредени бланки */
var sdSwaps = [];           /* stock_diff_swaps - размените, в които участват заредените междускладови редове */
var diffPendingPhotos = []; /* снимки, качени в текущо отворената форма за подаване, преди submit */
/* Разгънати ли са приключените редове на дадена бланка — по report_id, само
   за тази сесия (нарочно не в localStorage: изборът е за текущата работа, не
   е настройка). Празно = свити. */
var sdShowDone = {};
function sdToggleDone(repId){
  if(!repId) return;
  sdShowDone[repId] = !sdShowDone[repId];
  sdKeepScroll(repId);
  renderStockDiff();
}

var SD_PAGE_SIZE = 1000;
/* Всички редове на страници. Минава през sbGet, така че провал на страница
   дава toast; последната непълна страница затваря веригата. */
function sdGetAllPaged(table, query){
  var all = [];
  function page(offset){
    return sbGet(table, query + '&limit=' + SD_PAGE_SIZE + '&offset=' + offset).then(function(d){
      d = Array.isArray(d) ? d : [];
      all = all.concat(d);
      return d.length === SD_PAGE_SIZE ? page(offset + SD_PAGE_SIZE) : all;
    });
  }
  return page(0);
}

function loadStockDiff() {
  var wrap = document.getElementById('mod-stock-diff');
  sdKeepScroll();
  /* Показваме "Зареждане..." САМО при първо отваряне. При опресняване след
     действие (напр. решение по разлика) старото съдържание остава на екрана -
     иначе височината на страницата се срива до 200px и браузърът сам изтрива
     скрол позицията, преди да успеем да я върнем. */
  if (wrap && !wrap.innerHTML.trim()) wrap.innerHTML = '<div style="display:flex;justify-content:center;align-items:center;height:200px;color:#94a3b8;">⏳ Зареждане...</div>';
  /* ЦО само за преглед вижда ВСИЧКИ обекти (без storeQ). За всички четенето е
     на страници: PostgREST реже на 1000 реда, а таблицата растеше с ~39/ден
     (994 реда на 08.10.2026) — тихо падаха най-старите. */
  var sq = sdIsCOViewer() ? '' : storeQ();
  Promise.all([
    sdGetAllPaged('stock_differences', 'order=created_at.desc.nullslast,id.desc' + sq),
    sdGetAllPaged('differences_reports', 'order=created_at.desc,id.desc' + sq)
  ]).then(function(res){
    sdData = Array.isArray(res[0]) ? res[0] : [];
    diffReports = Array.isArray(res[1]) ? res[1] : [];
    /* Размените и връзките към „За връщане" зависят от вече заредените
       редове - затова след Promise.all, не в него. */
    return Promise.all([sdLoadSwaps(), sdLoadReturnLinks(), sdLoadStornoNotes(sq), sdLoadMe(), sdLoadProblemArticles(), sdLoadStoreSubmitters(), sdLoadReadsAsNames(), sdLoadBsKey()]);
  }).then(function(){
    /* МО1б: бланките „Между обекти“, в които обектът е изпращач — след sdLoadMe (групата controlling). */
    return sdLoadBsExtra();
  }).then(function(){
    renderStockDiff();
  }).catch(function(err) {
    var w = document.getElementById('mod-stock-diff');
    if (w) w.innerHTML = '<div style="color:#dc2626;padding:40px;text-align:center;">Грешка при зареждане.</div>';
    console.error(err);
  });
}

function renderStockDiff() {
  var wrap = document.getElementById('mod-stock-diff');
  if (!wrap) return;
  /* Данните може да са се сменили от последния рендер (отговор по ред, нова
     бланка, размяна) — кешът на чакащите се пресмята наново. */
  sdResetWaitingCache();
  var isAdmin = currentUser && ['admin','accounting','logistics'].indexOf(currentUser.role) >= 0;
  var canAdd  = canAddSD();

  /* Обектът няма чипове „Липса“ / „Не са фактурирани“ (среща 12.11.2026).
     Останал филтър по скрит чип пада на „Всички типове“ ПРЕДИ list —
     иначе първото прерисуване показва само скрития тип под „Всички типове“
     (Пирдоп, 16.11.2026). */
  if (sdTypeChipHidden(sdTypeFilter)) sdTypeFilter = 'all';
  /* Етап 2: обектът няма чипове по статус — всичките му редове чакат. Запомнен
     филтър (pending / taken / completed / waiting) пада на „Всички“ ПРЕДИ list,
     иначе първото прерисуване показва празно или грешно подмножество. */
  var storeRows = sdStoreRowsView();
  if (storeRows && sdFilter !== 'all') sdFilter = 'all';
  var list = sdTableRows();
  var showWh = sdWhColumnInTable(); /* „Отговор на склада" - само междускладов */

  var TYPE_LABELS = { writein:'📥 Заприхождаване', 'return':'↩️ Връщане', missing:'❓ Липса', not_invoiced:'🧾 Не са фактурирани', storno:'🧾 Сторнирано', dispose:'🗑️ Изхвърляне' };
  var TYPE_COLORS = { writein:'#2563eb', 'return':'#7c3aed', missing:'#dc2626', not_invoiced:'#64748b', storno:'#0f766e', dispose:'#9a3412' };

  var cw = sdCounterWords(sdTypeFilter);
  /* Дали обектът има „Чакат моя отговор“ (null за офис и склад) — за бележката горе и за чипа долу. */
  var chipWaiting = sdWaitingVisible();

  var h = '<div style="max-width:1400px;margin:0 auto;padding:16px;">';
  if (sdIsCOViewer()) h += '<div id="sd-viewer-bar" style="background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;border-radius:8px;padding:7px 14px;margin-bottom:12px;font-size:12.5px;font-weight:600;">👁 Режим преглед — само за справка</div>';

  /* Заглавие */
  h += '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">';
  h += '<div style="font-size:20px;font-weight:600;">📋 Разлики</div>';
  /* Важната бележка е тънък надпис тук, не цяла лента: същият текст, жълт фон. */
  h += '<div style="flex:1 1 auto;min-width:200px;"><span style="display:inline-block;background:#fff3cd;border:1px solid #ffc107;border-radius:6px;padding:3px 10px;font-size:11.5px;font-weight:600;color:#856404;">⚠️ ЗАПРИХОЖДАВАТЕ САМО АКО СТОКАТА Е ПРИ ВАС И Е В ДОБЪР ТЪРГОВСКИ ВИД!</span></div>';
  h += '<div style="display:flex;gap:8px;flex-wrap:wrap;">';
  /* От подтаба „Между обекти“ — формата с тази посока (17.12, находка 2),
     само ако опцията я има във формата (sdBsCanSubmitAny). */
  var bsSubmitPre = sdDirTabsActive() && sdDirTab === SD_BS && sdBsCanSubmitAny();
  /* „🟫 Палет“ (Петрич, 16.12.2026) — същата форма, настроена за палет. При
     условието на „📝 Подай бланка“, във всички подтабове. */
  if (canSubmitDiff()) h += '<button id="sd-pallet-btn" onclick="openDiffSubmitModal({direction:\'supplier\',pallet:true})" style="border:1px solid #92400e;background:#fffbeb;color:#92400e;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">🟫 Палет</button>';
  if (canSubmitDiff()) h += '<button id="sd-submit-btn" onclick="openDiffSubmitModal('+(bsSubmitPre ? '{direction:\''+SD_BS+'\'}' : '')+')" style="border:none;background:#7c3aed;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">📝 Подай бланка</button>';
  /* Магазинът подава "Сторна по грешен прием" за своя обект - същата форма,
     с посоката избрана предварително. ЦО я избира от селекта, както досега. */
  if (canStoreSubmitWrongReceipt()) h += '<button onclick="openDiffSubmitModal({direction:\'wrong_receipt\'})" style="border:1px solid #7c3aed;background:#f5f3ff;color:#7c3aed;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">🧾 Грешен прием</button>';
  if (canAdd) h += '<button onclick="openSDModal(null)" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">+ Добави ръчно</button>';
  /* Съобщение от оперативния счетоводител към обекта - само в подтаба на сторната. */
  if (sdDirTab === 'wrong_receipt' && sdNoteCanCreate()) h += '<button id="sd-note-new-btn" onclick="openSDNoteModal()" style="border:1px solid #0f766e;background:#f0fdfa;color:#0f766e;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">✍️ Счетоводител</button>';
  h += '</div></div>';

  /* Подтабове по посока - разделят И новоподадените бланки, И главната
     (резолвирана) таблица, за да не се смесват доставчиковите разлики
     (грижа на Цвети) с междускладовите (грижа на логистичните складове).
     Не важи за самите складове - тяхната видимост вече е ограничена
     другояче (само собствените им насрещни). */
  if(sdDirTabsActive() && sdView !== 'problems'){
    /* Броячите се СТРОЯТ от регистъра, а не са литерали - иначе всяка нова
       посока би се броила като 0, без нищо да се счупи видимо. */
    var dirCounts = {}, dirNew = {};
    diffDirKeys().forEach(function(k){ dirCounts[k]=0; dirNew[k]=0; });
    sdData.forEach(function(r){
      if(!r.type) return;
      if(dirCounts.hasOwnProperty(sdLineDirection(r))) dirCounts[sdLineDirection(r)]++;
    });
    /* Брой НОВИ (непрегледани) бланки по посока - за да се вижда още от таба,
       че от другата страна чака нещо, без да се превключва. */
    sdVisibleUnreviewedReports().forEach(function(rep){
      var d = rep.direction || 'supplier';
      if(dirNew.hasOwnProperty(d)) dirNew[d]++;
    });
    /* За ОБЕКТА числото е „колко бланки има в подтаба · колко от тях чакат
       мен" (24.10.2026, Монтана): „(0)🆕 12" се четеше като „нищо няма" —
       нулата е броят РЕШЕНИ редове, а бланките са в „Бланки за преглед".
       Бланките са същите като там (непрегледани + чакащи имейл), без
       филтрите по търсене/магазин. Офисът и складът — както досега. */
    var storeTabs = sdStoreHintsOn(), dirReps = {}, dirWait = {};
    if(storeTabs){
      var wIds = sdBulWaitingReportIds();
      diffDirKeys().forEach(function(k){ dirReps[k]=0; dirWait[k]=0; });
      sdVisibleUnreviewedReports().concat(sdVisibleEmailPendingReports()).forEach(function(rep){
        var d = rep.direction || 'supplier';
        if(!dirReps.hasOwnProperty(d)) return;
        dirReps[d]++;
        if(wIds[String(rep.id)] === 1) dirWait[d]++;
      });
    }
    h += '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">';
    if(!sdDirTabVisible(sdDirTab)) sdDirTab = 'supplier';
    DIFF_DIRECTIONS.forEach(function(t){
      if(!sdDirTabVisible(t[0])) return;
      var a = sdDirTab===t[0];
      var cnt = storeTabs
        ? ' <span class="sd-dir-reps" style="font-weight:500;">· '+dirReps[t[0]]+' '+(dirReps[t[0]]===1?'бланка':'бланки')+'</span>'+
          (dirWait[t[0]]?' <span class="sd-dir-wait" style="margin-left:4px;background:#fef3c7;color:#92400e;border:1px solid #f59e0b;border-radius:20px;padding:1px 7px;font-size:11px;">📝 '+dirWait[t[0]]+' чака вас</span>':'')
        : ' ('+dirCounts[t[0]]+')'+
          (dirNew[t[0]]?'<span style="margin-left:6px;background:#dc2626;color:#fff;border-radius:20px;padding:1px 7px;font-size:11px;">🆕 '+dirNew[t[0]]+'</span>':'');
      h += '<button data-dir="'+t[0]+'" onclick="setSDDirTab(this.dataset.dir)" style="border:1px solid '+(a?'#0f172a':'#e2e8f0')+';padding:6px 16px;border-radius:8px;font-size:13px;font-weight:700;cursor:pointer;background:'+(a?'#0f172a':'#fff')+';color:'+(a?'#fff':'#64748b')+';">'+t[1]+cnt+'</button>';
    });
    h += '</div>';
  }

  /* Търсене + чипове по магазин - филтрират И новите бланки, И таблицата
     (както в таб "За връщане") */
  /* Търсенето, чиповете по магазин и банерът са за бланките и редовете — не за
     „🏷️ Проблемни артикули“ (там има свое търсене). */
  if (sdView !== 'problems') h += '<input id="sd-search-input" value="'+escVal(sdSearch)+'" oninput="setSDSearch(this.value)" placeholder="🔍 Търси по магазин, доставчик/изпращач, артикул, SAP, документ, поръчка..." style="width:100%;max-width:520px;border:1px solid #e2e8f0;border-radius:8px;padding:7px 12px;font-size:12.5px;font-family:inherit;margin-bottom:10px;display:block;">';
  if (sdView !== 'problems') h += sdStoreChipsHtml();

  /* Какво остава на ОБЕКТА и какво следва от това. Броят е ОБЩИЯТ, не този в
     подтаба: задачата гледа всички междускладови редове, а обект, изчистил
     „Доставчици", иначе би решил, че е готов, и би чакал отметка, която няма
     да дойде. */
  if (sdView !== 'problems') h += sdStoreBannerHtml();

  /* Превключвател на изгледите — ВИНАГИ видим (и при 0). Числата са това, което се вижда при
     текущите филтри: бланките — както в заглавието на секцията (sdReportsCount), редовете — sdTableRows(). */
  var swWh = isLogisticsWarehouseUser();
  h += '<div id="sd-view-switch" style="display:flex;gap:0;margin-bottom:14px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;max-width:520px;">';
  [['reports', swWh ? 'Бланки към мен' : 'Бланки за преглед', sdReportsCount()], ['rows', swWh ? 'Приети редове' : 'Решени редове', list.length], ['problems', '🏷️ Проблемни артикули', sdPaActive().length]].forEach(function(v){
    var a = sdView===v[0];
    h += '<button data-sd-view="'+v[0]+'" onclick="setSDView(this.dataset.sdView)" style="flex:1;padding:9px;font-size:13px;font-weight:500;border:none;cursor:pointer;font-family:inherit;background:'+(a?'#2f2f2f':'#fff')+';color:'+(a?'#fff':'#64748b')+';">'+v[1]+' ('+v[2]+')</button>';
  });
  h += '</div>';

  if (sdView === 'reports') {
    /* Изглед „Бланки“: действията на магазините (само склад) + бланките за преглед. При 0 — празно състояние. */
    h += sdActionsCard();
    h += sdNotesSectionHtml();
    h += sdOnlyWaitingBarHtml();
    h += sdCOTurnChipHtml();
    h += sdWhChipsHtml();
    var repHtml = renderDiffReportsSection();
    h += repHtml || '<div id="sd-reports-empty" style="text-align:center;padding:50px 20px;color:#94a3b8;background:#fff;border-radius:10px;border:1px solid #e2e8f0;margin-bottom:14px;"><div style="font-size:36px;">📭</div><div style="margin-top:8px;">Няма бланки за преглед</div></div>';
  } else if (sdView === 'problems') {
    /* Изглед „🏷️ Проблемни артикули“ (етап 7а). */
    h += sdPaHtml();
  } else {
    /* Изглед „Редове“: чипове по тип и статус, Excel и таблицата. */
    /* Филтър по тип. Числото е "колко реда ще видиш при клик" - затова минава
       през sdTableRows със заменен само типа, а активният филтър по статус,
       магазин, търсене и посока остава. */
    var typeCounts = {
      writein:  sdTableRows({type:'writein'}).length,
      'return': sdTableRows({type:'return'}).length,
      missing:  sdTableRows({type:'missing'}).length,
      not_invoiced: sdTableRows({type:'not_invoiced'}).length,
      dispose:  sdTableRows({type:'dispose'}).length
    };
    h += '<div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap;">';
    [['all','Всички типове'],['writein','📥 Заприхождаване ('+typeCounts.writein+')'],['return','↩️ Връщане ('+typeCounts['return']+')'],['missing','❓ Липса ('+typeCounts.missing+')'],['not_invoiced','🧾 Не са фактурирани ('+typeCounts.not_invoiced+')'],['dispose','🗑️ Изхвърляне ('+typeCounts.dispose+')']].filter(function(f){ return !sdTypeChipHidden(f[0]); }).forEach(function(f){
      var a = sdTypeFilter===f[0];
      h += '<button data-f="'+f[0]+'" onclick="setSDTypeFilter(this.dataset.f)" style="border:1px solid '+(a?'#0f172a':'#e2e8f0')+';padding:4px 12px;border-radius:40px;font-size:11.5px;font-weight:600;cursor:pointer;background:'+(a?'#0f172a':'#fff')+';color:'+(a?'#fff':'#64748b')+';">'+f[1]+'</button>';
    });
    h += '</div>';

    /* Филтри по статус. Същият критерий - числото е броят редове след клика,
       не общият брой в модула (за това са картите отгоре). */
    /* Етап 2: обектът вижда само чакащи редове — чиповете по статус (и
       „📝 Чакат моя отговор“ с тях) не се рисуват; остава само Excel. Чипът
       „Чакат…“ тук винаги би бил 0: брои междускладови редове без тип, а
       обектът вижда само „Заприхождаване“ / „Връщане“. Нарочно скрит контрол. */
    h += '<div style="display:flex;gap:8px;margin-bottom:12px;">';
    if (!storeRows) {
    var chipAll     = sdTableRows({status:'all'}).length;
    var chipPending = sdTableRows({status:'pending'}).length;
    var chipTaken   = sdTableRows({status:'taken'}).length;
    var statusChips = [['all','Всички ('+chipAll+')'],['pending',cw.pIcon+' '+cw.pending+' ('+chipPending+')'],['taken',cw.tIcon+' '+cw.taken+' ('+chipTaken+')']];
    /* Четвърти чип САМО за обекта (складът и офисът имат свои изгледи): колко
       реда чакат НЕГОВИЯ отговор. Числото е в РЕДОВЕ, както е и надписът до
       задачата в Бюлетина; баджът на таба брои БЛАНКИ и го казва в подсказката
       си. Чипът стои и при 0 — изчезващ брояч изглежда като счупен екран. */
    if (chipWaiting !== null) statusChips.push(['waiting','📝 Чакат моя отговор ('+chipWaiting+')']);
    /* Трети чип само при тип „Връщане" и „Липса" - както в „За връщане".
       „Всички" ги включва и там. */
    if (sdTypeHasCompleted(sdTypeFilter)) statusChips.push(['completed','🏁 Приключени ('+sdTableRows({status:'completed'}).length+')']);
    statusChips.forEach(function(f){
      var a = sdFilter===f[0];
      h += '<button data-f="'+f[0]+'" onclick="setSDFilter(this.dataset.f)" style="border:none;padding:5px 14px;border-radius:40px;font-size:12px;font-weight:600;cursor:pointer;background:'+(a?'#0f172a':'#f1f5f9')+';color:'+(a?'#fff':'#64748b')+';">'+f[1]+'</button>';
    });
    }
    /* Excel на ТОЧНО видяното - същото място и стил като в „За връщане".
       Бутонът е винаги тук, и при 0 реда (тогава износът казва „Няма редове"). */
    h += '<button onclick="exportSDExcel()" style="margin-left:auto;border:1px solid #16a34a;background:#f0fdf4;color:#16a34a;border-radius:40px;padding:5px 14px;font-size:12px;font-weight:600;cursor:pointer;">📥 Excel</button>';
    h += '</div>';

    /* Таблица */
    if (!list.length) {
      h += '<div style="text-align:center;padding:60px;color:#94a3b8;background:#fff;border-radius:10px;border:1px solid #e2e8f0;"><div style="font-size:40px;">📋</div><div style="margin-top:8px;">'+(storeRows ? 'Нищо не чака вас тук' : 'Няма записи.')+'</div></div>';
    } else {
      /* Компактна таблица като „За връщане“ / Клиентски (общият модел в index.html:
         .tbl-wrap.tbl-compact + клас на таба .tbl-sd-compact). Без вътрешен скрол и без
         влачене: под 1200px хоризонталният скрол е в кутията, от 1200px заглавието е
         закачено под навигацията. Ширините са по КЛАС на клетката (sd-c-*), не по
         :nth-child — „Склад · Магазин“ е само в „Междускладови“ и броят колони се мени. */
      h += '<div id="sd-tbl-wrap" class="tbl-wrap tbl-compact tbl-sd-compact" style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;">';
      h += '<table class="tbl-sd" style="width:100%;border-collapse:collapse;font-size:12px;">';
      h += '<thead><tr style="background:#f8fafc;">';
      [['Тип · Артикул','sd-c-item'],['Магазин · Доставчик','sd-c-who'],['Кол.','sd-c-qty'],['Поръчки','sd-c-ord'],['Статус · Кредитно','sd-c-status'],['Коментари · Файлове','sd-c-cmt']].concat(showWh?[['Склад · Магазин','sd-c-wh']]:[]).concat([['Действия','sd-c-act']]).forEach(function(c){
        h += '<th class="'+c[1]+'" style="text-align:left;padding:8px 10px;font-size:10px;font-weight:700;text-transform:uppercase;color:#64748b;border-bottom:1px solid #e2e8f0;white-space:normal;">'+c[0]+'</th>';
      });
      /* Собствено id: над тази таблица стои секцията с непрегледаните бланки,
         която също се рендира с <table><tbody>. Без id „редът в таблицата" е
         неразличим от „редът в бланката" за всяка проверка отвън. */
      h += '</tr></thead><tbody id="sd-rows">';

      list.forEach(function(r) {
        var isTaken = r.status === 'taken';
        var statusBadge = sdRowStatusBadge(r);
        /* Правата се смятат ПО РЕД, не веднъж за целия рендер - редовете от
           "Сторна по грешен прием" са само за четене за магазина, а в един и същ
           изглед може да има редове от повече от една посока. */
        var canEdit = canEditSD(r);
        /* Кредитно известие - релевантно само за тип "Липса" (доставчикът не ни е
           доставил артикула, трябва финансово да ни компенсира) */
        var creditCell = '';
        if (r.type === 'missing') {
          creditCell = (canEdit && !sdStoreLockedMissing(r))
            ? '<button data-id="'+r.id+'" onclick="sdToggleCreditNote(this.dataset.id)" style="border:none;border-radius:20px;padding:2px 8px;font-size:10.5px;font-weight:600;cursor:pointer;background:'+(r.credit_note_issued?'#f0fdf4':'#fef2f2')+';color:'+(r.credit_note_issued?'#16a34a':'#dc2626')+';">'+(r.credit_note_issued?'✅ Издадено':'❌ Няма')+'</button>'
            : (r.credit_note_issued?'<span style="color:#16a34a;">✅ Издадено</span>':'<span style="color:#dc2626;">❌ Няма</span>');
        }

        var LB = 'font-size:9.5px;font-weight:700;text-transform:uppercase;color:#94a3b8;margin-right:4px;';
        var MONO = 'font-family:DM Mono,monospace;font-size:11px;';
        var DASH = '<span style="color:#cbd5e1;">—</span>';
        var tcol = TYPE_COLORS[r.type]||'#94a3b8';
        h += '<tr id="sd-line-'+escAttr(String(r.id))+'" style="border-bottom:1px solid #f1f5f9;">'+
          '<td class="sd-c-item" style="padding:7px 10px;">'+
            '<div><span style="background:'+tcol+'1a;color:'+(TYPE_COLORS[r.type]||'#64748b')+';padding:2px 8px;border-radius:20px;font-size:10.5px;font-weight:700;">'+(TYPE_LABELS[r.type]||r.type||'—')+'</span></div>'+
            '<div class="sd-name" style="margin-top:3px;word-break:break-word;">'+esc(r.material_name||'')+sdReturnSyncMark(r)+sdReturnMissingMark(r)+'</div>'+sdReadsAsHtml(r)+sdPaLineHtml(r)+
            (r.material_code?'<div style="'+MONO+'color:#64748b;">SAP '+esc(r.material_code)+'</div>':'')+
          '</td>'+
          '<td class="sd-c-who" style="padding:7px 10px;word-break:break-word;"><div style="font-weight:600;">'+esc(r.store_name||'')+'</div><div style="font-size:11px;color:#64748b;">'+esc(r.supplier||'')+'</div></td>'+
          '<td class="sd-c-qty" style="padding:7px 10px;text-align:right;font-weight:600;">'+sdQtyCell(r.quantity,(r.quantity)||'')+'</td>'+
          '<td class="sd-c-ord" style="padding:7px 10px;'+MONO+'">'+
            '<div><span style="'+LB+'">Поръчка</span>'+(r.order_number?esc(r.order_number):DASH)+'</div>'+
            /* Междускладов: return_order_number е документът „изписано към
               склада“ — показва се при отговора на обекта, не тук (02.12.2026). */
            '<div><span style="'+LB+'">За връщ.</span>'+(r.return_order_number&&sdLineDirection(r)!=='interstore'?esc(r.return_order_number):DASH)+'</div>'+
            '<div><span style="'+LB+'">Потвърд.</span>'+(r.confirmed_date?fmtDate(r.confirmed_date):DASH)+'</div>'+
          '</td>'+
          '<td class="sd-c-status" style="padding:7px 10px;"><div class="sd-st">'+statusBadge+'</div>'+sdRowClosedByHtml(r)+sdReturnSyncedHtml(r)+(creditCell?'<div class="sd-credit" style="margin-top:4px;">'+creditCell+'</div>':'')+'</td>'+
          /* Снимките са прикачени на ниво БЛАНКА (differences_reports.photos), не
             на реда - затова не се виждаха тук, след като редът бъде решен и
             излезе от секцията "Нови подадени бланки" (напр. при директно
             решение "Липса" без коментар). Под тях стоят и прикачените към САМИЯ
             РЕД файлове (attachments) - там живеят снимките по сторната. Файловете
             на реда се показват САМО в „Файлове“ (без „📎N“ след коментара). */
          '<td class="sd-c-cmt" style="padding:7px 10px;font-size:11px;word-break:break-word;">'+
            '<div style="color:#d97706;font-weight:500;"><span style="'+LB+'">Обект</span>'+(r.comment?esc(r.comment):DASH)+'</div>'+
            '<div style="color:#7c3aed;font-weight:500;"><span style="'+LB+'">Контролер</span>'+(r.resolution_comment?esc(r.resolution_comment):DASH)+'</div>'+
            '<div style="display:flex;flex-wrap:wrap;align-items:flex-start;gap:4px;"><span style="'+LB+'">Файлове</span><span>'+diffReportPhotoThumbs(r.report_id,24)+sdLineAttachCell(r)+'</span></div>'+
          '</td>'+
          /* Под отговора на склада - отговорът на магазина. Само при зададен
             store_response: без него sdStoreResponseLabel казва "чака магазина",
             а тук стоят доставчикови и вече приключени редове. */
          (showWh ? '<td class="sd-c-wh" style="padding:7px 10px;font-size:11px;">'+(r.warehouse_response?('<span style="color:#16a34a;font-weight:600;">'+sdWhResponseLabel(r)+'</span>'+(r.warehouse_comment?'<div style="font-size:10px;color:#64748b;">💬 '+esc(r.warehouse_comment)+'</div>':'')):'<span style="color:#cbd5e1;">—</span>'+(r.warehouse_comment&&sdSwapsForLine(r).length?'<div style="font-size:10px;color:#64748b;">💬 '+esc(r.warehouse_comment)+'</div>':''))+(r.store_response?sdStoreResponseLabel(r):'')+sdSwapSummary(r)+sdToCOHtml(r)+'</td>' : '')+
          '<td class="sd-c-act" style="padding:7px 10px;">';

        /* status='received' е КРАЯТ на междускладовия поток. Такъв ред няма
           type, тоест етикетът по-долу пада на "✅ Приета" и един клик би
           записал status='taken' върху потвърждението - тоест би изтрил края
           на потока и би върнал реда в "чакащи". Затова бутон няма. */
        /* "Не са фактурирани" чака крайно решение. Вместо бутона за приключване
           (той би го направил 'taken' без решение) редът предлага двете крайни
           решения - същият resolveDiffLine като бутоните в новите бланки, тоест
           сменя типа, при "Връщане" създава запис в "За връщане" и прилага
           автоматичното количество. Само за който има право да решава. */
        if (r.type==='not_invoiced' && !isTaken && canReviewDiff() && !isLogisticsWarehouseUser()) {
          h += '<button data-id="'+r.id+'" onclick="resolveDiffLine(this.dataset.id,\'writein\')" style="border:1px solid #bfdbfe;background:#eff6ff;color:#2563eb;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;margin-right:2px;">📥 Заприх.</button>';
          h += '<button data-id="'+r.id+'" onclick="resolveDiffLine(this.dataset.id,\'return\')" style="border:1px solid #ddd6fe;background:#f5f3ff;color:#7c3aed;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;margin-right:2px;">↩️ Връщане</button>';
          if (sdLineDirection(r) === 'supplier') h += '<button data-id="'+r.id+'" onclick="resolveDiffLine(this.dataset.id,\'dispose\')" style="border:1px solid #fed7aa;background:#fff7ed;color:#9a3412;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;margin-right:2px;">🗑️ Изхвърлете</button>';
        }
        /* Приключен ред няма „✅ Върната" - един клик би го върнал в „Взета". */
        /* Условието е sdRowAwaitsMark — същото, по което обектът вижда реда
           (sdStoreMustAct, етап 2). */
        /* „Връщане" със запис в „За връщане": обектът отбелязва ТАМ, редът
           тук го следва сам (тригер razliki-return-sync, 26.11.2026). */
        if (canEdit && sdRowAwaitsMark(r) && sdReturnMarkElsewhere(r)) {
          h += '<button data-id="'+r.id+'" data-return-link="1" onclick="sdOpenReturnFor(this.dataset.id)" title="Връщането се отбелязва в „За връщане → По разлики“ — редът тук се обновява сам" style="border:1px solid #ddd6fe;background:#f5f3ff;color:#7c3aed;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;margin-right:2px;white-space:nowrap;">↪ Отбележете във „За връщане“</button>';
        } else if (sdCanMarkTaken(r)) {
          var takenLabel = sdMarkTakenLabel(r.type);
          h += '<button data-id="'+r.id+'" onclick="sdMarkTaken(this.dataset.id)" style="border:1px solid #bbf7d0;background:#f0fdf4;color:#16a34a;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;margin-right:2px;">'+takenLabel+'</button>';
        }
        /* МО1б (17.12): отворен ред „Между обекти“ — бутоните и „Ход:“ от картата
           (sdBsCellHtml), за да се отговори и оттук. */
        if (sdLineDirection(r) === SD_BS && r.status !== 'received') {
          h += '<div class="sd-bs-row-act">' + sdBsCellHtml(r, diffReports.find(function(x){ return x.id===r.report_id; })) + '</div>';
        }
        /* МО1б: ред „Между обекти“ се затваря само през razliki-api (bs_*) — без ✏️. */
        /* „🗑️ Изхвърлена“ — обектът вижда само статуса, без ✏️ (30.12.2026). */
        if (canEdit && sdLineDirection(r) !== SD_BS && !(r.type === 'dispose' && !canReviewDiff())) {
          h += '<button data-id="'+r.id+'" onclick="openSDModal(this.dataset.id)" style="border:1px solid #bfdbfe;background:#eff6ff;color:#2563eb;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;margin-right:2px;">✏️</button>';
        }
        /* Печат само за редове, дошли от бланка - ръчно добавените нямат
           report_id, тоест няма какво да се разпечата. */
        if (r.report_id) {
          h += '<button data-rid="'+r.report_id+'" onclick="loadDiffPrint(this.dataset.rid)" title="Печат на бланката" style="border:1px solid #e2e8f0;background:#fff;color:#475569;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;margin-right:2px;">🖨</button>';
        }
        /* Имейл и от долу: „✓ Без имейл" не е окончателно, а горната карта
           изчезва, щом бланката слезе (решение 20.10.2026). Вече пратен →
           бутонът остава, title-ът казва кога. Сторното не се изпраща на
           доставчика (решение 21.10.2026) - там бутон няма. */
        var emRep = (r.report_id && canSendDiffEmail() && sdLineDirection(r) !== 'wrong_receipt' && sdLineDirection(r) !== SD_BS) ? diffReports.find(function(x){ return String(x.id) === String(r.report_id); }) : null;
        if (emRep) {
          var emTitle = emRep.email_sent_at ? 'Вече изпратен на '+sdFmtDayTime(emRep.email_sent_at)+' — изпрати отново' : 'Изпрати имейл до '+diffDirEmailTo(emRep.direction);
          h += '<button data-rid="'+emRep.id+'" onclick="openDiffEmailModal(this.dataset.rid)" title="'+escAttr(emTitle)+'" style="border:1px solid #bae6fd;background:#f0f9ff;color:#0369a1;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;margin-right:2px;">✉️</button>';
        }
        if (isAdmin && !isLogisticsWarehouseUser()) {
          h += '<button data-id="'+r.id+'" onclick="sdDelete(this.dataset.id)" style="border:1px solid #e2e8f0;background:#f8fafc;color:#94a3b8;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;">✕</button>';
        }
        /* Триене на ЦЯЛАТА бланка — второ място нарочно: картата горе изчезва,
           щом бланката бъде маркирана като прегледана (sdVisibleUnreviewedReports
           филтрира !reviewed), тоест стара сгрешена бланка иначе е недостижима. */
        if (r.report_id && sdCanDeleteReport()) {
          h += '<button data-rid="'+r.report_id+'" onclick="sdDeleteReport(this.dataset.rid)" title="Изтрий ЦЯЛАТА бланка — редове и файлове, необратимо" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;margin-left:2px;">🗑</button>';
        }
        h += '</td></tr>';
      });
      h += '</tbody></table></div>';
      h += '<div style="font-size:12px;color:#94a3b8;margin-top:8px;">'+list.length+' от '+sdData.length+' записа.</div>';
    }
  }

  h += '</div>';
  /* Само за преглед: формата за добавяне/редакция изобщо не се рисува (иначе
     скритият модал носи „Добави“/„Откажи“ в DOM-а). openSDModal() без #sd-ov
     излиза тихо. Складът (28.11.2026) — същото: модалът на Контролинга не е за него. */
  if (!sdIsCOViewer() && !isLogisticsWarehouseUser()) h += sdModalHtml();
  /* Всеки рендер пише наново цялата обвивка - без това всяко действие по
     ред (✅, Кредитно) връщаше таблицата в горния ляв ъгъл. */
  var oldTw = document.getElementById('sd-tbl-wrap');
  var twPos = oldTw ? {l:oldTw.scrollLeft, t:oldTw.scrollTop} : null;
  wrap.innerHTML = h;
  var tw = document.getElementById('sd-tbl-wrap');
  if (tw) {
    if (twPos) { tw.scrollLeft = twPos.l; tw.scrollTop = twPos.t; }
  }
  sdRestoreScroll();
  sdUpdateTabBadgeFromData();
}

/* ── ЕКСПОРТ EXCEL на долната таблица (точка 1 от Цвети, част 2) ──
   Цвети сверява КИ и дали стоката е заприходена по подтабове. Изнася ТОЧНО
   видяното: sdTableRows() - същата функция, която пълни таблицата, тоест
   посока, магазин, тип, статус и търсене важат и тук, без втора логика.
   Същият подход и CDN като exportSRExcel() в stock-returns.js. Имената са
   различни нарочно: двата модула живеят в едно глобално пространство. */
var SD_TYPE_PLAIN = { writein:'Заприхождаване', 'return':'Връщане', missing:'Липса', not_invoiced:'Не са фактурирани', storno:'Сторнирано', dispose:'Изхвърляне' };
/* Текстът на HTML фрагмент - статусът и отговорите се изнасят „като на
   екрана", през същите функции, които ги рисуват. */
function sdHtmlText(html){
  var d = document.createElement('div');
  d.innerHTML = html || '';
  return (d.textContent || '').replace(/\s+/g,' ').trim();
}
/* Кирилица → латиница само за името на файла - „КАМ-04" → „kam-04". */
function sdExcelTranslit(str){
  var M={'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ж':'zh','з':'z','и':'i',
         'й':'y','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s',
         'т':'t','у':'u','ф':'f','х':'h','ц':'ts','ч':'ch','ш':'sh','щ':'sht',
         'ъ':'a','ь':'y','ю':'yu','я':'ya'};
  return String(str||'').toLowerCase().split('').map(function(ch){
    return M.hasOwnProperty(ch)?M[ch]:ch;
  }).join('').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
}
/* aoa за износа: ред 1 = заглавия, после видимите редове в реда от екрана.
   Номерата (SAP, поръчки, документ) - ТЕКСТ, иначе Excel яде водещите нули
   и показва 4,1E+09. Празна дата/стойност = празна клетка, не „—". */
function sdExcelRows(list){
  var xShowWh = sdWhColumnInTable(); /* както на екрана */
  var fd = function(v){ return v ? fmtDate(v) : ''; };
  var txt = function(v){ return (v===null||v===undefined) ? '' : String(v); };
  var repOfX = function(r){ return diffReports.find(function(x){ return x.id===r.report_id; }) || {}; };
  /* „ИД №" (razliki-id-nomer) — само когато в износа има междускладова
     бланка; в Доставчик / Сторна колоната я няма. */
  var xShowId = list.some(function(r){ return repOfX(r).direction==='interstore'; });
  /* МО1б: „Между обекти“ — изпращач, получател, отговор, потвърждение; само
     когато в износа има такава бланка. */
  var xShowBs = list.some(function(r){ return repOfX(r).direction===SD_BS; });
  var aoa = [['Тип','Магазин','Доставчик','Материал','Наименование','Кол.','Поръчка','Поръчка за връщане',
              'Дата потвърд.','Статус','Кредитно','Коментар','Коментар контролер']
             .concat(xShowWh?['Отговор на склада','Заявка ZSTR №','Към Контролинг']:[])
             .concat(['Дата на подаване','Документ №']).concat(xShowId?['ИД №']:[])
             .concat(['Дата на документ','Няма входяща','Чете се като'])
             .concat(xShowBs?['Изпращач','Получател','Отговор на изпращача','Потвърждение / затваряне']:[])];
  list.forEach(function(r){
    var rep = diffReports.find(function(x){ return x.id===r.report_id; }) || {};
    var q = parseFloat(r.quantity);
    var wh = [];
    if(r.warehouse_response) wh.push(sdWhResponseLabel(r, rep.id!=null?rep:null)+(r.warehouse_comment?' — '+r.warehouse_comment:''));
    /* Отворен отново след частична размяна — отговорът е нулиран, бележката остава. */
    else if(r.warehouse_comment && sdSwapsForLine(r).length) wh.push(String(r.warehouse_comment).replace(/\s*\n\s*/g,' · '));
    if(r.store_response) wh.push(sdHtmlText(sdStoreResponseLabel(r)));
    var sw = sdHtmlText(sdSwapSummary(r)); if(sw) wh.push(sw);
    aoa.push([
      SD_TYPE_PLAIN[r.type] || txt(r.type),
      txt(r.store_name), txt(r.supplier), txt(r.material_code), txt(r.material_name),
      isNaN(q) ? '' : q,
      /* Междускладов — номерът на документа е в „Отговор на склада“ (през
         sdStoreResponseLabel), не в „Поръчка за връщане“ (02.12.2026). */
      txt(r.order_number), rep.direction==='interstore' ? '' : txt(r.return_order_number),
      fd(r.confirmed_date),
      /* Думата от значката на екрана, без иконата отпред (както при Тип):
         „⏳ НЕВЗЕТА" → „НЕВЗЕТА". Реже всичко до първата буква. */
      sdHtmlText(sdRowStatusBadge(r)).replace(/^[^A-Za-z\u0400-\u04FF]+/,''),
      r.type==='missing' ? (r.credit_note_issued ? 'Издадено' : 'Няма') : '',
      txt(r.comment), txt(r.resolution_comment)
    ].concat(xShowWh?[wh.join(' · '), txt(r.zstr_number).trim(), sdToCOText(r).replace(/^➡️ /,'')]:[]).concat([
      rep.created_at ? fmtDate(localDateISO(new Date(rep.created_at))) : '',
      txt(rep.document_number)
    ]).concat(xShowId?[rep.direction==='interstore'?txt(rep.outbound_doc):'']:[]).concat([
      fd(rep.doc_date),
      /* Етап 4: „да" / празно - вътрешно за SAP, в имейла до доставчика не влиза. */
      rep.no_inbound ? 'да' : '',
      /* „Грешен баркод“: код + име от каталога (23.11.2026); иначе празно. */
      sdReadsAsCode(r) ? (sdReadsAsCode(r) + (sdReadsAsNames[sdReadsAsCode(r)] ? ' ' + sdReadsAsNames[sdReadsAsCode(r)] : '')) : ''
    ]).concat(xShowBs ? (rep.direction===SD_BS ? [
      txt(rep.counterpart), txt(rep.store_name),
      r.sender_response ? sdBsSenderLabel(r, r.sender_response).replace(/^[^A-Za-z\u0400-\u04FF]+/,'') + (r.sender_response_by ? ' · '+r.sender_response_by : '') +
        (r.sender_response_at ? ' · '+sdFmtDayMonth(r.sender_response_at) : '') + (r.sender_response_comment ? ' — '+r.sender_response_comment : '') : '',
      r.status==='received' ? sdBsClosedLabel(r).replace(/^[^A-Za-z\u0400-\u04FF]+/,'') + (r.resolution_comment ? ' — '+r.resolution_comment : '') : (r.escalated_at ? 'Ескалирано' : '')
    ] : ['','','','']) : []));
  });
  return aoa;
}
function exportSDExcel(){
  if(!window.XLSX){
    var sc=document.createElement('script');
    sc.src='https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    sc.onload=function(){ exportSDExcel(); };
    sc.onerror=function(){ toast('Грешка при зареждане на SheetJS','#dc2626'); };
    document.head.appendChild(sc);
    return;
  }
  var list = sdTableRows();
  if(!list.length){ toast('Няма редове за износ','#dc2626'); return; }
  var aoa = sdExcelRows(list);
  var wb = window.XLSX.utils.book_new();
  var ws = window.XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{wch:16},{wch:16},{wch:22},{wch:10},{wch:34},{wch:7},{wch:13},{wch:13},
                 {wch:12},{wch:16},{wch:10},{wch:26},{wch:26},{wch:26},{wch:14},{wch:30},{wch:12},{wch:14},{wch:12},{wch:12},{wch:30}];
  window.XLSX.utils.book_append_sheet(wb, ws, 'Разлики');
  var fname = 'razliki-'+(sdTypeFilter==='all' ? 'vsichki' : sdExcelTranslit(SD_TYPE_PLAIN[sdTypeFilter]||sdTypeFilter))+'-'+
              (sdStoreFilter ? sdExcelTranslit(sdStoreFilter) : 'vsichki')+'-'+today()+'.xlsx';
  window.XLSX.writeFile(wb, fname);
  toast('✅ Excel изтеглен! ('+list.length+' реда)');
}

/* 'capitalized' е историческа стойност за СЪЩОТО състояние като 'taken' (виж
   sdModalHtml). Всяко място, което пита "приключен ли е редът", минава оттук -
   баджът, броячите и филтърът. Докато баджът я четеше, а броячът не, редът се
   показваше като ЗАПРИХОДЕНА, но не влизаше в нито едно число. */
/* „Отговор на склада" има смисъл само при междускладов поток - бутоните в
   нея ги вижда логистичният склад, когато бланката е към него (isMyWarehouse).
   При доставчик и сторна склад няма и там вечно стоеше „чака склада"
   (30.09.2026). Долната таблица и Excel: само в подтаб „Междускладови" -
   логистичният склад, който няма подтабове, я вижда както досега. */
function sdWhColumnInTable(){ return !sdDirTabsActive() || sdDirTab==='interstore'; }
/* Картата на бланката: междускладова - винаги; иначе само ако поне един ред
   НОСИ данни за склада (отговор, отговор на магазина, размяна), за да не
   изчезнат реални данни. Към 30.09.2026 такива редове при доставчик няма. */
function sdWhColumnInCard(rep, lines){
  if(rep && rep.direction==='interstore') return true;
  return (lines||[]).some(function(l){
    return !!l.warehouse_response || !!l.store_response || sdSwapsForLine(l).length>0;
  });
}
function sdIsTaken(r){ return r.status==='taken' || r.status==='capitalized'; }
/* „Приключена" (status='completed', точка 2 от Цвети, 29.09.2026) - трето
   състояние за тип „Връщане" (и „Липса" от 21.10.2026), по модела на
   „За връщане": задава го само canCompleteSR(). НАРОЧНО не влиза в
   sdIsTaken: чиповете „Невзета"/„Взета" при тип „Връщане"/„Липса" не я
   включват, тя си има свой чип. В сборните изгледи
   (всички типове), където думата е неутрална „Приключени", влиза заедно с
   'taken' (виж sdTableRows и картите). 'completed' НЕ се синхронизира със
   „За връщане". От 26.11.2026 'taken' се синхронизира в една посока: „Взета" /
   „Приключена" там → 'taken' тук (тригер razliki_return_sync, само от
   'pending'); връщане на „Невзета" там връща реда, ако completed_by започва
   с „За връщане". Обратната посока (Разлики → За връщане) — няма. */
function sdIsCompleted(r){ return !!r && r.status==='completed'; }
/* Типовете с трето състояние „Приключена": „Връщане" (29.09.2026) и „Липса"
   (Цвети, 21.10.2026 - само редовете, които тя е маркирала като осчетоводени;
   излизат от „Взета"). Един източник за модала, записа, чиповете и филтъра. */
function sdTypeHasCompleted(t){ return t==='return' || t==='missing'; }
/* Приключен ред — ЕДНО правило за трите посоки (Минуси, „⚠️ Има отворена
   разлика", 19.11.2026): 'received' (край на междускладовия поток и
   „📬 ПРИЕТА"), 'taken'/'capitalized' (sdIsTaken) и 'completed'
   (sdIsCompleted) — точно баджовете на sdRowStatusBadge, които не са „чакащ".
   Всичко друго ('new', 'pending', вкл. „Липса" и „Не са фактурирани") е
   НЕприключено. Списъкът е и филтърът на заявката в minusi.js (mnLoadUr). */
var SD_CLOSED_STATUSES = ['received','taken','capitalized','completed'];
function sdIsClosed(r){ return !!r && SD_CLOSED_STATUSES.indexOf(r.status) >= 0; }
/* Надписът на 'new' — опцията в модала и статусът в Минуси. */
var SD_STATUS_NEW_LABEL = '🆕 ПОДАДЕНА, НЕПРЕГЛЕДАНА';

/* ЕДИН критерий за това кои редове влизат в главната таблица. Ползва се и от
   таблицата, и от числата по чиповете - иначе числото обещава едно, а кликът
   показва друго (чипът "Всички" броеше целия sdData, включително редовете без
   тип, които стоят в секцията "За преглед" и никога не влизат тук).

   `over` подменя ЕДИНСТВЕНО измерението, което самият чип управлява. Без това
   чипът "Липса" щеше да се брои през вече включения филтър "Заприхождаване" и
   винаги да показва 0. Останалите филтри (магазин, търсене, посока) остават
   активни нарочно - те стесняват и таблицата, значи стесняват и числото. */
/* id-тата на чакащите редове, за филтъра. Пресмята се веднъж на рендер и се
   помни, защото sdTableRows се вика по веднъж за ВСЕКИ чип (четири пъти) и
   всяко пресмятане обхожда размените. */
var _sdWaitingIdsCache = null;
function sdWaitingIds(){
  if(_sdWaitingIdsCache) return _sdWaitingIdsCache;
  var m = {};
  sdMyWaitingLines().forEach(function(l){ m[String(l.id)] = 1; });
  _sdWaitingIdsCache = m;
  return m;
}
function sdResetWaitingCache(){ _sdWaitingIdsCache = null; _sdStoreHintCache = null; }
/* Бланките на обекта с поне един ред, който Бюлетинът брои в „⏳ N реда чакат
   отговор" — по СЪЩОТО правило: bulDiffStoreWaiting() от bulletin.js (огледало
   на stock_diff_store_done). От 04.11.2026 sdMyWaitingLines брои по същото
   правило за реда (diffLineWaitsStore) — вече НЕ брои 'sent'/'sent_sap'.
   Разликата, която остава: тук обектът е само currentUser.store_name (както
   Бюлетина), там — и назначените обекти (assignedStores). Без bulletin.js
   (тест, който вдига модула сам) — пада към sdMyWaitingLines. */
function sdBulWaitingLines(){
  if(!currentUser || isGlobal() || isLogisticsWarehouseUser()) return [];
  if(typeof bulDiffStoreWaiting === 'function'){
    var lines = (sdData||[]).map(function(l){
      var rp = (diffReports||[]).find(function(x){ return x.id===l.report_id; });
      return rp ? Object.assign({}, l, {differences_reports: rp}) : l;
    });
    return bulDiffStoreWaiting(lines, sdSwaps||[], currentUser.store_name);
  }
  return sdMyWaitingLines();
}
function sdBulWaitingReportIds(){
  var ids = {};
  sdBulWaitingLines().forEach(function(l){ if(l && l.report_id!=null) ids[String(l.report_id)] = 1; });
  return ids;
}
/* Текстът на бутоните, с които обектът отговаря по междускладов ред — ЕДНО
   място за бутоните (sdInterstoreConfirmButton) и за банера, който казва
   „отговорете с …": иначе банерът би посочил бутон, какъвто вече няма. */
var SD_STORE_BTN = { sap_done:'📄 ПУСНАТО В SAP', no_stock:'⛔ НЯМА НАЛИЧНОСТ В ЛОГИСТИКА',
  sent:'✅ ПРИЕТО', sent_sap:'📄 ПРИЕТО В SAP', sent_back:'📄 ИЗПИСАНО КЪМ СКЛАДА' };
/* ══ Надписи по категория (етап 6б, 18.11.2026; среща 12.11 — С5; решение Б
   на Тенчо 18.11: при излишък „📤 Изпратено“ го няма) ══
   Само междускладов ред с категория „липса“ (undelivered) или „излишък“
   (excess). Стойностите в базата са СЪЩИТЕ — сменят се само надписите и кои
   бутони вижда складът. Без/друга категория → WH_RESPONSE_LABELS и
   SD_STORE_BTN, както досега. Ключовете на SD_WH_BY_CAT са и списъкът с
   позволените бутони на склада (в този ред). ЕДНИ функции за бутоните,
   картата, „Решени редове“, Excel, банера, модала и push-овете —
   sdWhResponseLabel / sdStoreBtnLabel / sdStoreResponseLabelFor.
   Извън този файл надписи по отговор няма (report.js, send-scheduled-report,
   shared.js, bulletin.js само броят по стойност) — 6в. */
/* ══ „↩️ Върнете към склада по документ“ (02.12.2026, razliki-vrashtane-kam-sklad;
   решение на Тенчо) ══ Излишък, а складът няма наличност → иска излишъкът да
   му се върне ПО ДОКУМЕНТ (без физическо връщане), за да си създаде наличност.
   warehouse_response 'send_back' → обектът „📄 ИЗПИСАНО КЪМ СКЛАДА“ с номер на
   документа (store_response 'sent_back'; номерът — в return_order_number,
   който при междускладов ред иначе не се ползва и затова там НЕ се показва
   като „Поръчка за връщане“) → складът „📬 Прието обратно“ (sdConfirmInterstore).
   Изборът е и на ред return + „Няма наличност“ (sdCanSendBackFromNoStock). */
var SD_SEND_BACK_LBL = '↩️ Върнете към склада по документ';
var SD_WH_BY_CAT = {
  undelivered: { sent: '📤 Изпратено', will_send: '⏳ Ще се изпрати със следващ транспорт', 'return': '📄 Приемете по документи, пускам нова заявка' },
  excess: { 'return': '📝 Пуснете заявка ZSTR тип 4', sent_sap: '📄 Изписано по система', send_back: SD_SEND_BACK_LBL }
};
var SD_STORE_BTN_BY_CAT = {
  undelivered: { sap_done: '📄 ИЗПИСАНО В SAP', no_stock: '⛔ НЕ МОГА ДА ИЗПИША' },
  excess: { sap_done: '📝 ЗАЯВКАТА Е ПУСНАТА', no_stock: '⛔ НЯМА НАЛИЧНОСТ В ЛОГИСТИКА' }
};
/* Надписът на ОТГОВОРА (не на бутона) — с малки букви, както „📄 Пуснато в SAP“. */
var SD_STORE_RESP_BY_CAT = {
  undelivered: { sap_done: '📄 Изписано в SAP', no_stock: '⛔ Не мога да изпиша' },
  excess: { sap_done: '📝 Заявката е пусната', no_stock: '⛔ Няма наличност в логистика' }
};
var SD_STORE_RESP_OLD = { sap_done: '📄 Пуснато в SAP', no_stock: '⛔ Няма наличност в логистика',
  sap_accepted: '📄 Прието в SAP', accepted: '✅ Прието', sent_back: '📄 Изписано към склада' };
/* 'undelivered' | 'excess' | '' (без/друга категория или не е междускладов). */
function sdRespCat(l, rep){
  if(!l) return '';
  if(!rep) rep = (diffReports||[]).find(function(x){ return x.id === l.report_id; }) || null;
  var dir = rep ? rep.direction : sdLineDirection(l);
  if(dir !== 'interstore') return '';
  var c = String(l.difference_category || '');
  return SD_WH_BY_CAT[c] ? c : '';
}
function sdWhResponseLabel(l, rep, val){
  if(val === undefined) val = l ? l.warehouse_response : null;
  if(!val) return '';
  var c = sdRespCat(l, rep);
  if(c && SD_WH_BY_CAT[c][val]) return SD_WH_BY_CAT[c][val];
  return WH_RESPONSE_LABELS[val] || val;
}
function sdStoreBtnLabel(l, rep, val){
  var c = sdRespCat(l, rep);
  if(c && SD_STORE_BTN_BY_CAT[c][val]) return SD_STORE_BTN_BY_CAT[c][val];
  return SD_STORE_BTN[val] || val;
}
function sdStoreResponseLabelFor(l, rep, val){
  if(val === undefined) val = l ? l.store_response : null;
  if(!val) return '';
  var c = sdRespCat(l, rep);
  if(c && SD_STORE_RESP_BY_CAT[c][val]) return SD_STORE_RESP_BY_CAT[c][val];
  return SD_STORE_RESP_OLD[val] || val;
}
/* Подсказките за ОБЕКТА (банер, числата на подтабовете, маркировките в
   картата) — офисът, складът и прегледът от ЦО не ги виждат (24.10.2026). */
function sdStoreHintsOn(){
  return !!currentUser && !sdIsCOViewer() && !isGlobal() && !isLogisticsWarehouseUser();
}
/* Чиповете „❓ Липса“ и „🧾 Не са фактурирани“ в изглед „Редове“ не са за
   ОБЕКТА (manager / sklad / info, не склад, не офис) — решение от срещата за
   Разлики, 12.11.2026 (Цвети, Миглена, Виктор Филев, Тенчо). Нарочно скрит
   контрол, не пропуск. Скриват се само чиповете: редовете от тези типове
   остават в „Всички типове“. Офисът и логистичните складове — както досега. */
var SD_STORE_HIDDEN_TYPE_CHIPS = ['missing','not_invoiced','dispose'];
/* Обектът в изглед „Решени редове“ — ЕДНА група за етап 1 (скритите чипове)
   и етап 2 (само редовете за действие): sdStoreHintsOn() + роля на обекта
   (manager / sklad / info). kasa / user на обект не са в нея — както в етап 1. */
function sdStoreRowsView(){
  return sdStoreHintsOn() && ['manager','sklad','info'].indexOf(currentUser.role) >= 0;
}
function sdTypeChipHidden(t){
  return SD_STORE_HIDDEN_TYPE_CHIPS.indexOf(t) >= 0 && sdStoreRowsView();
}
/* Редът още може да бъде отметнат („📥 Заприходена“ / „✅ Върната“ / …) —
   условието на бутона в таблицата. 'capitalized' е 'taken' (sdIsTaken). */
function sdRowAwaitsMark(r){
  return !!r && !sdIsClosed(r) && r.type !== 'not_invoiced' && r.type !== 'dispose';
}
/* Етап 2 (уточнение на Тенчо, 16.11.2026; среща 12.11.2026): в „Решени
   редове“ обектът вижда САМО редовете, по които трябва да действа —
   „Заприхождаване“ / „Връщане“, които още чакат бутона. Същата функция решава
   и бутона (sdRowAwaitsMark), за да не се разминат. Нарочно скрито: „Липса“,
   „Не са фактурирани“, „Сторнирано“, отбелязаните, приключените и
   потвърдените междускладови. Офисът и логистичните складове — без промяна. */
function sdStoreMustAct(r){
  return !!r && (r.type === 'writein' || r.type === 'return') && sdRowAwaitsMark(r);
}
/* Какво вижда обектът в „Решени редове“: редовете за действие + „🗑️
   Изхвърлена“ (решение на Тенчо, 30.12.2026) — там ход няма, само статус:
   така обектът научава, че стоката се изхвърля. Не влиза в броячите
   „чака вас“ — те минават през sdStoreMustAct. */
function sdStoreSeesRow(r){
  return sdStoreMustAct(r) || (!!r && r.type === 'dispose');
}
/* Два непресичащи се списъка за обекта, пресметнати веднъж на рендер:
   wait  — редовете, които Бюлетинът брои (bulDiffStoreWaiting, огледало на
           stock_diff_store_done): ходът е на обекта сега;
   onway — стоката е тръгнала ('sent' / 'sent_sap'), обектът отговаря чак
           когато пристигне. Базата НЕ ги брои (14.10.2026), затова не влизат
           в числото, което отмята задачата. Ред с отворена размяна не е тук —
           там бутон за приемане няма (sdInterstoreConfirmButton).
   waitIds / onwayIds — същите по id на реда. */
var _sdStoreHintCache = null;
function sdStoreHints(){
  if(_sdStoreHintCache) return _sdStoreHintCache;
  var res = { wait: [], onway: [], waitIds: {}, onwayIds: {} };
  if(sdStoreHintsOn()){
    res.wait = sdBulWaitingLines();
    res.wait.forEach(function(l){ res.waitIds[String(l.id)] = 1; });
    var store = currentUser.store_name;
    res.onway = (sdData||[]).filter(function(l){
      if(!l || res.waitIds[String(l.id)]) return false;
      var rp = (diffReports||[]).find(function(x){ return x.id===l.report_id; });
      if(!rp || rp.reviewed || rp.direction!=='interstore' || rp.store_name!==store) return false;
      var w = String(l.warehouse_response||'');
      if(w!=='sent' && w!=='sent_sap') return false;
      if(l.store_response || String(l.status||'')==='received') return false;
      return !sdSwapsForLine(l).some(function(s){ return s.status!=='closed'; });
    });
    res.onway.forEach(function(l){ res.onwayIds[String(l.id)] = 1; });
  }
  _sdStoreHintCache = res;
  return res;
}
/* „X“ или „Y“ от списък етикети, без повторения. */
function sdQuoteLabels(labels){
  var seen = {}, out = [];
  labels.forEach(function(x){ if(x && !seen[x]){ seen[x] = 1; out.push('„'+x+'“'); } });
  return out.join(' или ');
}
/* Банерът на обекта — два отделни реда, всеки само при брой > 0:
   а) колко реда чакат отговор СЕГА — едно правило с Бюлетина, бутонът прави
      същото като „Отвори →" там (bulOpenPending);
   б) колко реда са на път — по-кротко, не влиза в броя на а). */
function sdStoreBannerHtml(){
  if(!sdStoreHintsOn()) return '';
  var hs = sdStoreHints(), h = '';
  var n = hs.wait.length, m = hs.onway.length;
  if(n && typeof autoCompleteActive==='function' && autoCompleteActive('stock-diff')){
    h += '<div id="sd-waiting-note" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:10px 14px;margin-bottom:8px;font-size:12.5px;color:#92400e;">'+
      '<span>📝 <b>'+n+'</b> '+(n===1?'ред чака':'реда чакат')+' вашия отговор. Отговорете с '+
      sdQuoteLabels(hs.wait.reduce(function(a, l){ return a.concat(l.warehouse_response==='send_back' ? [SD_STORE_BTN.sent_back] : [sdStoreBtnLabel(l, null, 'sap_done'), sdStoreBtnLabel(l, null, 'no_stock')]); }, []))+
      '. Задачата в Бюлетина се отмята сама, когато няма такива редове.</span>'+
      '<button id="sd-waiting-show" data-linked="stock-diff" onclick="bulOpenPending(this.dataset.linked)" style="border:1px solid #f59e0b;background:#fff;color:#92400e;border-radius:6px;padding:3px 10px;font-size:12px;font-weight:700;cursor:pointer;">Покажи ги →</button></div>';
  }
  if(m){
    var lbls = hs.onway.map(function(l){ return sdStoreBtnLabel(l, null, l.warehouse_response); });
    h += '<div id="sd-onway-note" style="background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;padding:8px 14px;margin-bottom:8px;font-size:12px;color:#475569;">'+
      '🚚 <b>'+m+'</b> '+(m===1?'ред е':'реда са')+' на път към вас. Когато стоката пристигне, отговорете с '+sdQuoteLabels(lbls)+'.</div>';
  }
  return h ? '<div style="margin-bottom:4px;">'+h+'</div>' : '';
}
/* Чакащите обекта редове (bulDiffStoreWaiting) са САМО в междускладови
   бланки — затова чипът и филтърът живеят само в този подтаб (или когато
   подтабове няма). На „Доставчици" / „Сторна" чипът казваше „(1)", а под
   него „📭 Няма бланки" (Монтана, 24.10.2026). Проверката е тук, а не само
   нулирането в setSDDirTab: подтабът се сменя и по други пътища (местене на
   бланка между посоки). */
function sdOnlyWaitingHere(){
  return !sdDirTabsActive() || sdDirTab === 'interstore';
}
function sdOnlyWaitingOn(){ return sdOnlyWaiting && sdOnlyWaitingHere(); }
/* Чипът над „Бланки за преглед" — САМО за обекта и в междускладовия подтаб
   ВИНАГИ видим (и при 0): изчезващ чип изглежда като счупен екран и не дава
   път обратно. */
function sdOnlyWaitingBarHtml(){
  if(sdWaitingVisible() === null || !sdOnlyWaitingHere()) return '';
  var n = Object.keys(sdBulWaitingReportIds()).length;
  if(sdOnlyWaitingOn()){
    return '<div id="sd-only-waiting" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#fef3c7;border:1px solid #f59e0b;color:#92400e;border-radius:8px;padding:8px 12px;margin-bottom:12px;font-size:12.5px;font-weight:600;">'+
      '📝 Показани са само бланките, които чакат вашия отговор ('+n+')'+
      '<button id="sd-only-waiting-off" onclick="setSDOnlyWaiting(false)" style="border:1px solid #f59e0b;background:#fff;color:#92400e;border-radius:6px;padding:3px 10px;font-size:11.5px;font-weight:700;cursor:pointer;">Покажи всички бланки</button></div>';
  }
  return '<div id="sd-only-waiting" style="margin-bottom:12px;"><button id="sd-only-waiting-on" onclick="setSDOnlyWaiting(true)" style="border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:40px;padding:5px 14px;font-size:12px;font-weight:600;cursor:pointer;">📝 Само чакащите мен ('+n+')</button></div>';
}
function setSDOnlyWaiting(on){ sdOnlyWaiting = !!on; renderStockDiff(); }
/* Колко от ЧАКАЩИТЕ се виждат в текущия подтаб/филтри. null = този чип не е за
   този потребител (склад, офис). */
function sdWaitingVisible(){
  if(!currentUser || sdIsCOViewer() || isGlobal() || isLogisticsWarehouseUser()) return null;
  return sdTableRows({status:'waiting'}).length;
}
function sdTableRows(over){
  over = over || {};
  var typeF   = over.hasOwnProperty('type')   ? over.type   : sdTypeFilter;
  var statusF = over.hasOwnProperty('status') ? over.status : sdFilter;
  var storeOnly = sdStoreRowsView();
  /* Документите на бланката (ВД / ИД) за свободното търсене по редове —
     карта, строена веднъж, не find на всеки ред. */
  var repDocs = null;
  if (sdSearch) {
    repDocs = {};
    diffReports.forEach(function(x){ repDocs[String(x.id)] = [x.document_number||'', x.outbound_doc||''].join(' '); });
  }
  return sdData.filter(function(r) {
    /* Обектът — само редовете за действие (етап 2). Преди всички останали
       филтри: числата по чиповете, превключвателят и Excel минават оттук. */
    /* МО1б (17.12, находка 1): ред „Между обекти“, по който обектът е на ход
       (sdBsMyTurn), също е „за действие“; такъв ред още няма тип. */
    var bsTurn = storeOnly && sdLineDirection(r) === SD_BS && sdBsMyTurn(r, diffReports.find(function(x){ return x.id===r.report_id; }));
    if (storeOnly && !sdStoreSeesRow(r) && !bsTurn) return false;
    /* Ред без тип още не е минал през Цветелина - мястото му е в секцията
       "За преглед". Изключение: междускладов ред, потвърден от отсрещната
       страна (status='received'). Там решение от Цвети няма и никога няма да
       дойде - потокът свършва с потвърждението, а приключеният ред трябва да
       е видим и след като бланката се затвори. */
    if (!r.type && !bsTurn && !((sdLineDirection(r)==='interstore' || sdLineDirection(r)===SD_BS) && r.status==='received')) return false;
    /* Логистичен склад - вижда само собствените си насрещни разлики.
       counterpart живее в differences_reports, не директно в реда - търсим
       през report_id. */
    if (isLogisticsWarehouseUser()) {
      var parentRep = diffReports.find(function(x){return x.id===r.report_id;});
      if (!parentRep || parentRep.counterpart !== currentUser.store_name) return false;
      if (sdWhHidesLine(r, parentRep)) return false;
    } else {
      /* За всички останали - подтабовете "Доставчици"/"Междускладови" разделят
         главната таблица, за по-ясно разграничение (най-вече за Цвети, която
         управлява доставчиковите; междускладовите вече минават през склада). */
      var rp = diffReports.find(function(x){return x.id===r.report_id;});
      var rDir = rp ? rp.direction : 'supplier';
      if (rDir !== sdDirTab) return false;
    }
    if (typeF !== 'all' && r.type !== typeF) return false;
    if (statusF === 'pending') { if (r.status !== 'pending') return false; }
    /* „Взета" при тип „Връщане"/„Липса" изключва приключените; в сборния
       изглед неутралното „Приключени" ги включва. */
    else if (statusF === 'taken') { if (!(sdIsTaken(r) || (!sdTypeHasCompleted(typeF) && sdIsCompleted(r)))) return false; }
    else if (statusF === 'completed') { if (!sdIsCompleted(r)) return false; }
    /* „Чакат моя отговор" — подмножество на видимите редове по правилото, по
       което базата отмята задачата. Не е статус в схемата, затова е отделен
       клон, а не стойност на r.status. */
    else if (statusF === 'waiting') { if (sdWaitingIds()[String(r.id)] !== 1) return false; }
    /* Точен филтър по магазин (чиповете) - ОТДЕЛЕН от свободното търсене
       по-долу, за да не се влияе от текст в коментари, споменаващ друг обект. */
    if (sdStoreFilter && r.store_name !== sdStoreFilter) return false;
    if (sdSearch) {
      var q = sdSearch.toLowerCase();
      var hay = [r.store_name,r.supplier,r.material_name,r.material_code,r.order_number,r.return_order_number,r.comment,r.zstr_number,(repDocs&&repDocs[String(r.report_id)])||''].join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
}

/* Едно и също състояние в схемата (status='pending'/'taken') се казва различно
   според типа на решението: при връщане куриерът ВЗИМА стоката, при
   заприхождаване магазинът я ЗАПРИХОЖДАВА. Базата не се пипа - сменя се само
   думата. */
/* direction (по избор) - при сторна по грешен прием нито "Взета", нито
   "Заприходена" значи нещо: никой не идва да взима стока и нищо не се
   заприхождава наново. Там състоянието е "магазинът изчистил ли е реда".
   Без втори аргумент функцията се държи както преди. */
function sdStatusWords(type, direction){
  if(direction==='wrong_receipt') return {pending:'Неизчистена', taken:'Изчистена', pIcon:'⏳', tIcon:'✅'};
  if(type==='writein') return {pending:'Незаприходена', taken:'Заприходена', pIcon:'⏳', tIcon:'📥'};
  /* "Не са фактурирани" е междинно състояние - редът чака крайно решение
     (заприхождаване или връщане), тоест нито "Невзета", нито "Незаприходена"
     казва истината. 'taken' е недостижимо по нормалния път; думата стои само
     за да не излиза "Взета", ако такъв ред все пак се появи. */
  if(type==='not_invoiced') return {pending:'Чака решение', taken:'Приключена', pIcon:'⏳', tIcon:'🧾'};
  /* „🗑️ Изхвърлете" (30.12.2026) - приключен е с решението, 'pending' не се пише. */
  if(type==='dispose') return {pending:'За изхвърляне', taken:'Изхвърлена', pIcon:'⏳', tIcon:'🗑️'};
  return {pending:'Невзета', taken:'Взета', pIcon:'⏳', tIcon:'✅'};
}
/* За сборните карти и чипове, където изгледът смесва типове ("Всички типове"),
   нито "Взета", нито "Заприходена" е вярно за всички редове - там думите са
   неутрални. При "Липса" думата е тази от реда ("Невзета"/"Взета"): неутралното
   "Приключени" би стояло до третия чип "🏁 Приключени" (21.10.2026). */
function sdCounterWords(typeFilter){
  if(typeFilter==='writein') return sdStatusWords('writein');
  if(typeFilter==='return')  return sdStatusWords('return');
  if(typeFilter==='missing') return sdStatusWords('missing');
  if(typeFilter==='not_invoiced') return sdStatusWords('not_invoiced');
  if(typeFilter==='dispose') return sdStatusWords('dispose');
  return {pending:'Чакащи', taken:'Приключени', pIcon:'⏳', tIcon:'✅'};
}
/* „кой · кога“ под „📬 ПРИЕТА“ в таблицата на Разлики (30.12.2026). Отделно от
   sdRowStatusBadge: нея я чете и Excel (колона „Статус“), и Минуси. Приключен
   от ЦО — същото поле като в sdClosedByHtml. „Между обекти“ си го носи в баджа. */
function sdRowClosedByHtml(r){
  if(r.status!=='received' || !r.completed_by || sdLineDirection(r)===SD_BS) return '';
  return '<div class="sd-st-who" style="margin-top:3px;font-size:10.5px;color:#64748b;white-space:normal;word-break:break-word;">'+esc(r.completed_by)+
    (r.completed_at?' · '+sdFmtDateTime(r.completed_at):'')+'</div>';
}
/* Баджът в реда знае типа на самия ред, затова там думата е точна винаги. */
/* dir (по избор) — посоката, когато diffReports не е зареден (Минуси):
   без нея sdLineDirection пада на 'supplier' и „Изчистена" става „Взета". */
function sdRowStatusBadge(r, dir){
  function badge(bg,fg,txt){
    return '<span style="background:'+bg+';color:'+fg+';padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;">'+txt+'</span>';
  }
  /* МО1б: затворен ред „Между обекти“ — надписът е по посока (как е затворен). */
  if(r.status==='received') return badge('#f0fdfa','#0d9488',(dir || sdLineDirection(r))===SD_BS ? esc(sdBsClosedLabel(r)) : '📬 ПРИЕТА');
  /* МО1в (17.12): отворен ред „Между обекти“ — „Ход: …“, не „⏳ НЕВЗЕТА“. */
  if((dir || sdLineDirection(r))===SD_BS) return badge('#f8fafc','#475569',esc(sdBsOpenLabel(r)));
  /* Същите цветове и икона като в „За връщане" (srStatusBadge). */
  if(sdIsCompleted(r)) return badge('#ede9fe','#5b21b6','🏁 ПРИКЛЮЧЕНА');
  /* Посоката влиза ЕДИНСТВЕНО за да смени думата при сторна по грешен прием
     ("Неизчистена/Изчистена" вместо "Невзета/Взета") - вече го прави и
     печатът. За всяка друга посока sdStatusWords пада на заварените си
     клонове, тоест изходът тук е байт по байт същият. Цветовете не се
     пипат: те следват ТИПА на решението, не посоката. */
  var w = sdStatusWords(r.type, dir || sdLineDirection(r));
  if(sdIsTaken(r)){
    if(r.type==='not_invoiced') return badge('#f1f5f9','#475569', w.tIcon+' '+w.taken.toUpperCase());
    if(r.type==='dispose') return badge('#fff7ed','#9a3412', w.tIcon+' '+w.taken.toUpperCase());
    return r.type==='writein'
      ? badge('#eff6ff','#1e40af', w.tIcon+' '+w.taken.toUpperCase())
      : badge('#f0fdf4','#16a34a', w.tIcon+' '+w.taken.toUpperCase());
  }
  return badge('#fffbeb','#92400e', w.pIcon+' '+w.pending.toUpperCase());
}

/* ── Помощни функции за посока / видимост / снимки ── */
/* Посоката на един ред идва от родителската бланка; ръчно добавените редове
   (без report_id) се третират като доставчикови - там винаги са били. */
function sdLineDirection(line){
  var rp = diffReports.find(function(x){return x.id===line.report_id;});
  return (rp && rp.direction) ? rp.direction : 'supplier';
}
/* Логистичните складове не виждат подтабовете по посока - тяхната видимост
   вече е ограничена до собствените им насрещни (винаги междускладови). */
function sdDirTabsActive(){ return !isLogisticsWarehouseUser(); }
/* Непрегледаните бланки, които ТОЗИ потребител изобщо има право да види -
   без филтрите по посока/магазин/търсене (те са за екрана, не за броячите). */
function sdVisibleUnreviewedReports(){
  var list = diffReports.filter(function(r){ return !r.reviewed; });
  if(isLogisticsWarehouseUser()){
    list = list.filter(function(r){ return r.counterpart === currentUser.store_name && !sdWhHidesReport(r); });
  }
  return list;
}
/* „✅ Решена — чака имейл" (точка 3 от Цвети, 28.09.2026): прегледана бланка,
   по която още не е изпратен имейл и не е натиснато „✓ Без имейл". Остава в
   горната секция заедно с непрегледаните — там е бутонът за имейл. ОТДЕЛНА
   функция, а не разширение на sdVisibleUnreviewedReports: от нея смятат
   броячите и баджовете за „непрегледани", а тези бланки са прегледани. */
function sdVisibleEmailPendingReports(){
  var list = diffReports.filter(function(r){ return !!r.reviewed && r.email_pending === true; });
  if(isLogisticsWarehouseUser()){
    list = list.filter(function(r){ return r.counterpart === currentUser.store_name && !sdWhHidesReport(r); });
  }
  return list;
}
/* Patch-ът, с който бланката става прегледана — ЕДИН израз за четирите места,
   които го пишат. При посока, по която решава Цвети (всичко освен
   междускладова — същото условие като repShowResolve), в СЪЩИЯ patch влиза и
   email_pending=true: бланката остава горе, докато не тръгне имейл или
   „✓ Без имейл". Имейл вече пратен ПРЕДИ последното решение (email_sent_at)
   → без email_pending, бланката слиза направо (решено 28.09.2026).
   Непозната бланка → само reviewed (без догадки). */
function sdReviewedPatch(reportId){
  var rep = diffReports.find(function(r){ return String(r.id) === String(reportId); });
  var p = {reviewed:true};
  /* Сторна по грешен прием не се изпраща на доставчика (решение на Тенчо,
     19-20.10.2026) - бланката слиза направо, без „Решена — чака имейл". */
  if(rep && rep.direction !== 'interstore' && rep.direction !== 'wrong_receipt' && rep.direction !== SD_BS && !rep.email_sent_at) p.email_pending = true;
  return p;
}
/* „✓ Без имейл": бланката е решена, имейл до доставчика нарочно не се праща.
   Слиза долу. Провал на записа → червен toast и бланката остава горе. */
function sdSkipDiffEmail(rid){
  if(!canSendDiffEmail()) return;
  var rep = diffReports.find(function(r){ return String(r.id) === String(rid); });
  if(!rep) return;
  if(!confirm('Бланката е решена — да слезе долу БЕЗ имейл до '+diffDirEmailTo(rep.direction)+'?')) return;
  /* Р3а (17.12.2026): записът и часът — през razliki-api (report_email_skip). */
  return razlikiApi('report_email_skip',{id:rep.id}).then(function(res){
    if(!res.ok){ razlikiFail('Грешка при запис', res); if(res.status===409) loadStockDiff(); return; }
    var sr = res.data.report || {};
    rep.email_pending = false; rep.email_skipped_at = sr.email_skipped_at || rep.email_skipped_at;
    toast('✓ Бланката е решена без имейл');
    loadStockDiff();
  });
}
/* Миниатюри на снимките, качени от МАГАЗИНА към бланката. Показват се и в
   главната таблица, и в модала - независимо дали редът е още непрегледан,
   или Цвети вече го е решила (напр. като "Липса"). */
function diffReportPhotoThumbs(reportId, size){
  if(!reportId) return '<span style="color:#cbd5e1;">—</span>';
  var rep = diffReports.find(function(x){return x.id===reportId;});
  var photos = (rep && Array.isArray(rep.photos)) ? rep.photos : [];
  if(!photos.length) return '<span style="color:#cbd5e1;">—</span>';
  var px = size || 30;
  var h = '<div style="display:flex;flex-wrap:wrap;gap:3px;">';
  photos.forEach(function(p){
    if(!p || !p.url) return;
    /* Не всичко, качено през "Снимай сега/Избери от галерия", реално е снимка -
       служителите понякога прикачват сканирани PDF документи, които <img> не
       може да покаже вградено. */
    var isImg = /\.(jpe?g|png|gif|webp)(\?|$)/i.test(p.url);
    if(isImg){
      h += '<a href="'+esc(p.url)+'" target="_blank" title="'+esc(p.name||'Снимка')+'"><img src="'+esc(p.url)+'" style="width:'+px+'px;height:'+px+'px;object-fit:cover;border-radius:4px;border:1px solid #e2e8f0;"></a>';
    } else {
      h += '<a href="'+esc(p.url)+'" target="_blank" title="'+(diffIsStokova(p)?'Стокова: ':'')+esc(p.name||'Файл')+'" style="display:inline-flex;align-items:center;justify-content:center;width:'+px+'px;height:'+px+'px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;font-size:13px;text-decoration:none;">📄</a>';
    }
  });
  h += '</div>';
  return h;
}

/* ── Чипове за филтриране по магазин (както в таб "За връщане") ── */
/* Списъкът се гради от магазините, реално налични в текущата посока - и от
   непрегледаните бланки, и от вече решените редове, за да не изчезва чипът
   на магазин точно след като бланката му бъде прегледана. */
function sdStoresInCurrentTab(){
  var seen = {}, out = [];
  var add = function(s){ if(s && !seen[s]){ seen[s]=1; out.push(s); } };
  sdVisibleUnreviewedReports().forEach(function(rep){
    if(sdDirTabsActive() && (rep.direction||'supplier') !== sdDirTab) return;
    add(rep.store_name);
  });
  sdData.forEach(function(r){
    if(!r.type) return;
    if(isLogisticsWarehouseUser()){
      var rp = diffReports.find(function(x){return x.id===r.report_id;});
      if(!rp || rp.counterpart !== currentUser.store_name) return;
    } else if(sdLineDirection(r) !== sdDirTab) return;
    add(r.store_name);
  });
  return out.sort();
}
function sdStoreCount(store){
  var n = 0;
  sdVisibleUnreviewedReports().forEach(function(rep){
    if(sdDirTabsActive() && (rep.direction||'supplier') !== sdDirTab) return;
    if(rep.store_name === store) n++;
  });
  sdData.forEach(function(r){
    if(!r.type) return;
    if(isLogisticsWarehouseUser()){
      var rp = diffReports.find(function(x){return x.id===r.report_id;});
      if(!rp || rp.counterpart !== currentUser.store_name) return;
    } else if(sdLineDirection(r) !== sdDirTab) return;
    if(r.store_name === store) n++;
  });
  return n;
}
function sdStoreChipsHtml(){
  var stores = sdStoresInCurrentTab();
  /* Показваме чиповете при ПОНЕ 1 магазин. По-рано се криеха при един-единствен
     магазин ("само заемат място") - но контрол, който ту го има, ту го няма
     според данните, изглежда като счупен филтър. Предсказуемостта е по-важна
     от спестения ред. */
  if(!stores.length) return '';
  var total = stores.reduce(function(m,s){ return m + sdStoreCount(s); }, 0);
  var h = '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">';
  h += '<button data-store="" onclick="setSDStoreFilter(this.dataset.store)" style="border:1px solid '+(!sdStoreFilter?'#2563eb':'#e2e8f0')+';background:'+(!sdStoreFilter?'#eff6ff':'#fff')+';color:'+(!sdStoreFilter?'#2563eb':'#64748b')+';border-radius:20px;padding:5px 12px;font-size:11.5px;font-weight:600;cursor:pointer;">🏪 Всички ('+total+')</button>';
  stores.forEach(function(s){
    var a = sdStoreFilter===s;
    h += '<button data-store="'+esc(s)+'" onclick="setSDStoreFilter(this.dataset.store)" style="border:1px solid '+(a?'#2563eb':'#e2e8f0')+';background:'+(a?'#eff6ff':'#fff')+';color:'+(a?'#2563eb':'#64748b')+';border-radius:20px;padding:5px 12px;font-size:11.5px;font-weight:600;cursor:pointer;">'+esc(s)+' ('+sdStoreCount(s)+')</button>';
  });
  h += '</div>';
  return h;
}

/* ── Бутони за решение по ред (само canReviewDiff) ── */
function diffLineResolveButtons(l){
  var TYPE_LABELS={writein:'📥 Заприх.',return:'↩️ Връщане',missing:'❓ Липса',not_invoiced:'🧾 Не са фактурирани',storno:'🧾 Сторнирано',dispose:'🗑️ ИЗХВЪРЛЕНА'};
  /* Логистичните складове НИКОГА не виждат/пипат решението на Цвети - то е
     само за разлики с доставчици, независимо каква роля има складовият
     профил технически (напр. 'logistics'). */
  if(isLogisticsWarehouseUser()){
    if(l.type) return '<span style="color:#94a3b8;">— (за доставчици, не за вас)</span>';
    return '<span style="color:#cbd5e1;">—</span>';
  }
  if(!canReviewDiff()){
    if(l.type) return '<span style="color:#16a34a;font-weight:600;">✓ '+(TYPE_LABELS[l.type]||l.type)+'</span>';
    /* Междускладов ред: Цвети не решава изобщо - "чака преглед" караше
       магазина да чака решение, което никога няма да дойде. */
    if(sdLineDirection(l)==='interstore') return '<span style="color:#cbd5e1;">—</span>';
    return '<span style="color:#94a3b8;">чака преглед</span>';
  }
  var TYPE_COLORS={writein:'#2563eb',return:'#7c3aed',missing:'#dc2626',not_invoiced:'#64748b',storno:'#0f766e',dispose:'#9a3412'};
  /* Вече решен ред - трите бутона се свиват до един спокоен чип с избора.
     Така нерешените редове изпъкват от само себе си при преглед на дълга
     бланка, вместо навсякъде да стоят по три еднакво тежки бутона. */
  if(l.type && !sdExpandedResolve[l.id]){
    var c=TYPE_COLORS[l.type]||'#16a34a';
    return '<div style="display:flex;align-items:center;gap:5px;white-space:nowrap;">'+
      '<span style="background:'+c+'1a;color:'+c+';border-radius:5px;padding:3px 8px;font-size:10.5px;font-weight:700;">✓ '+(TYPE_LABELS[l.type]||l.type)+'</span>'+
      '<button data-id="'+l.id+'" onclick="sdToggleResolveEdit(this.dataset.id)" title="Смени решението" style="border:none;background:none;color:#94a3b8;font-size:10.5px;cursor:pointer;text-decoration:underline;padding:0;">смени</button>'+
    '</div>';
  }
  /* Бутоните остават кликаеми и СЛЕД избор - текущият избор е открояван,
     но може да се коригира директно с 1 клик, ако е избран грешен тип. */
  var mk=function(type,label,color){
    var active=l.type===type;
    return '<button data-id="'+l.id+'" onclick="resolveDiffLine(this.dataset.id,\''+type+'\')" title="'+(active?'Текущ избор — кликни друг бутон, за да коригираш':'Кликни, за да избереш')+'" style="border:none;background:'+(active?color:color+'1a')+';color:'+(active?'#fff':color)+';border-radius:5px;padding:3px 7px;font-size:10.5px;font-weight:600;cursor:pointer;">'+(active?'✓ ':'')+label+'</button>';
  };
  /* Сторна по грешен прием (решение на Тенчо, 19-20.10.2026): нито
     заприхождаване, нито връщане, нито липса пасва - стоката е сторнирана.
     Един бутон, без имейл до доставчика (виж sdReviewedPatch). */
  if(sdLineDirection(l)==='wrong_receipt'){
    return '<div style="display:flex;gap:3px;flex-wrap:wrap;align-items:center;">'+
      mk('storno','🧾 Сторнирано','#0f766e')+
      (l.type?'<button data-id="'+l.id+'" onclick="sdToggleResolveEdit(this.dataset.id)" title="Затвори" style="border:none;background:none;color:#94a3b8;font-size:12px;cursor:pointer;padding:0 2px;">✕</button>':'')+
    '</div>';
  }
  return '<div style="display:flex;gap:3px;flex-wrap:wrap;align-items:center;">'+
    mk('writein','📥 Заприх.','#2563eb')+
    mk('return','↩️ Връщане','#7c3aed')+
    mk('missing','❓ Липса','#dc2626')+
    /* "Не са фактурирани" има смисъл само срещу доставчик: артикул в стоковата,
       който нито е доставен, нито фактуриран. Между складове и при сторна по
       грешен прием фактура няма, затова и бутон няма. */
    (sdLineDirection(l)==='supplier' ? mk('not_invoiced','🧾 Не са фактурирани','#64748b') : '')+
    /* „Изхвърлете" (Цвети, 30.12.2026) - при всяка категория; редът се приключва
       с решението, обектът няма ход (rzResolvePatch). */
    (sdLineDirection(l)==='supplier' ? mk('dispose','🗑️ Изхвърлете','#9a3412') : '')+
    (l.type?'<button data-id="'+l.id+'" onclick="sdToggleResolveEdit(this.dataset.id)" title="Затвори" style="border:none;background:none;color:#94a3b8;font-size:12px;cursor:pointer;padding:0 2px;">✕</button>':'')+
  '</div>';
}
/* Разгъва/свива трите бутона за вече решен ред (виж diffLineResolveButtons) */
function sdToggleResolveEdit(lineId){
  var line=sdData.find(function(x){return String(x.id)===String(lineId);});
  sdKeepScroll(line?line.report_id:null);
  if(sdExpandedResolve[lineId]) delete sdExpandedResolve[lineId];
  else sdExpandedResolve[lineId]=true;
  renderStockDiff();
}
/* Решение на ЛОГИСТИЧНИЯ СКЛАД (отделно от решението на Цветелина) - само за
   междускладови разлики, при които складът е насрещна страна (counterpart).
   Складът: Изпратено/Ще се изпрати/Обратно движение + коментар. Цвети/admin
   виждат резултата само за оглед, не могат да го сменят. */
function diffWarehouseResolveButtons(l, rep){
  /* Магазинът е закрил липсата сам ("Получено междувременно") - вместо
     отговора/бутоните на склада всички виждат кой и кога го е получил. */
  if(sdIsLateReceive(l)) return sdStoreResponseLabel(l);
  var isMyWarehouse = isLogisticsWarehouseUser() && rep && rep.counterpart===currentUser.store_name;
  /* Приключен ред (received) не се пипа - трите бутона на склада изчезват и
     остава само текстът на отговора (клона "само за оглед" по-долу). */
  /* Етап 6б: ред с „Ход: ЦО“ (return + no_stock) — складът няма ход, бутоните
     изчезват и остава само надписът (клона „само за оглед“ по-долу). */
  var coTurn = sdInterstoreTurn(l, rep);
  if(isMyWarehouse && l.status!=='received' && !(coTurn && coTurn.who === 'co')){
    var mk=function(val,label,color){
      var active=l.warehouse_response===val;
      return '<button data-lid="'+l.id+'" data-val="'+val+'" onclick="openWarehouseResponseModal(this.dataset.lid,this.dataset.val)" style="border:none;background:'+(active?color:color+'1a')+';color:'+(active?'#fff':color)+';border-radius:5px;padding:3px 7px;font-size:10.5px;font-weight:600;cursor:pointer;">'+(active?'✓ ':'')+label+'</button>';
    };
    var WH_COL = { sent: '#16a34a', sent_sap: '#0d9488', will_send: '#d97706', 'return': '#7c3aed', send_back: '#0369a1' };
    var cat = sdRespCat(l, rep), btns = '';
    if(cat){
      /* Липса / излишък — само позволените бутони; заварен отговор извън
         списъка остава видим като активен надпис, не като бутон. */
      var allowed = SD_WH_BY_CAT[cat], w = l.warehouse_response;
      if(w && !allowed[w]) btns += '<span class="sd-wh-legacy" style="background:'+(WH_COL[w]||'#64748b')+';color:#fff;border-radius:5px;padding:3px 7px;font-size:10.5px;font-weight:600;">✓ '+sdWhResponseLabel(l, rep)+'</span>';
      Object.keys(allowed).forEach(function(v){ btns += mk(v, allowed[v], WH_COL[v]); });
    } else {
      btns = mk('sent','📤 Изпратено','#16a34a')+
        mk('sent_sap','📄 Изпратено по система','#0d9488')+
        mk('will_send','⏳ Ще изпрати','#d97706')+
        mk('return','↩️ Обратно','#7c3aed');
    }
    var h='<div style="display:flex;gap:3px;flex-wrap:wrap;">'+btns+'</div>';
    if(l.warehouse_comment) h+='<div style="font-size:10px;color:#64748b;margin-top:2px;">💬 '+esc(l.warehouse_comment)+'</div>';
    return h;
  }
  /* Цвети/admin/обикновени потребители - само за оглед, не могат да пипат */
  if(l.warehouse_response){
    var h2='<span style="color:#16a34a;font-weight:600;">'+sdWhResponseLabel(l, rep)+'</span>';
    /* Коментарът на склада е за магазина - на 10px в сиво не го четеше никой.
       white-space:normal, защото клетката е nowrap и дълъг текст излизаше навън. */
    if(l.warehouse_comment) h2+='<div style="margin-top:3px;font-size:11px;color:#1e293b;border:1px solid #cbd5e1;background:#f8fafc;border-radius:5px;padding:3px 6px;white-space:normal;">💬 '+esc(l.warehouse_comment)+'</div>';
    return h2;
  }
  /* Приключен от ЦО без отговор на склада — „чака склада" би излъгал. */
  if(sdClosedByCO(l)) return '';
  /* Ред, отворен отново след частична размяна (02.12.2026): отговорът е
     нулиран, но бележката „🔁 … остават K" е за всички, не само за склада. */
  if(l.warehouse_comment && sdSwapsForLine(l).length){
    return '<span style="color:#94a3b8;">чака склада</span><div style="margin-top:3px;font-size:11px;color:#1e293b;border:1px solid #cbd5e1;background:#f8fafc;border-radius:5px;padding:3px 6px;white-space:normal;">💬 '+esc(l.warehouse_comment)+'</div>';
  }
  return '<span style="color:#94a3b8;">чака склада</span>';
}
/* Кой потвърждава получаването по междускладов ред - стои ПОД отговора на
   склада в същата колона, защото е следващата стъпка по същия ред.
   Правилото е "потвърждава този, при когото стоката отива":
     - "📤 Изпратено"        -> магазинът получател (rep.store_name);
     - "↩️ Обратно движение" -> складът, който я приема обратно (rep.counterpart).
   При "⏳ Ще се изпрати" още няма какво да се потвърждава - бутон не се
   рендира, за да не се потвърди стока, която не е тръгнала. */
function sdInterstoreConfirmButton(l, rep){
  if(!rep || rep.direction!=='interstore') return '';
  /* Вече потвърден ред - и двете страни виждат едно и също: кой и кога. */
  if(l.status==='received'){
    /* "Получено междувременно" вече е показано от diffWarehouseResolveButtons
       със същите кой/кога - втори ред "✅ Приключено" би го дублирал. */
    if(sdIsLateReceive(l)) return '';
    /* Приключен от ЦО (етап 6а) — кой, кога и коментарът, не „Получено". */
    if(sdClosedByCO(l)) return sdClosedByHtml(l);
    return '<div style="margin-top:3px;font-size:10.5px;color:#0d9488;font-weight:600;">✅ Приключено'+
      (l.completed_by?' · '+esc(l.completed_by):'')+
      (l.completed_at?' · '+sdFmtDateTime(l.completed_at):'')+'</div>';
  }
  /* Отворена размяна замества пътя "приет / пуснато в SAP / прието обратно" -
     стоката отива в друг магазин, а размяната се води в sdSwapPanel. */
  if(sdSwapsForLine(l).some(function(s){ return s.status!=='closed'; })) return '';
  /* Предаден на Контролинг — нито обектът, нито складът имат бутон по него;
     отговорът на обекта (ако има) остава като надпис. */
  if(sdLineToCO(l)) return l.store_response ? sdStoreResponseLabel(l, rep) : '';
  if(l.warehouse_response==='will_send'){
    return '<div style="margin-top:3px;font-size:10.5px;color:#94a3b8;">чака изпращане</div>';
  }
  /* as: 'store' = ПРИЕТО от магазина (записва и store_response), 'warehouse' =
     "Прието обратно" от склада (store_response не се пипа - той е на магазина). */
  var mk = function(label,color,as){
    return '<div style="margin-top:3px;"><button data-lid="'+l.id+'" data-as="'+as+'" onclick="sdConfirmInterstore(this.dataset.lid,this.dataset.as)" style="border:none;background:'+color+';color:#fff;border-radius:5px;padding:3px 8px;font-size:10.5px;font-weight:600;cursor:pointer;">'+label+'</button></div>';
  };
  var isStoreSide = sdIsInterstoreStoreSide(l, rep);
  if(l.warehouse_response==='sent'){
    return isStoreSide ? mk(SD_STORE_BTN.sent,'#0d9488','store') : sdStoreResponseLabel(l);
  }
  /* Складът пуска движението по система - магазинът само го потвърждава в SAP. */
  if(l.warehouse_response==='sent_sap'){
    return isStoreSide ? mk(SD_STORE_BTN.sent_sap,'#7c3aed','store_sap') : sdStoreResponseLabel(l);
  }
  /* Обратно движение: магазинът първо пуска движението в SAP (или казва, че
     не може - няма наличност в логистика), и чак тогава складът приема
     стоката обратно. Двата бутона на магазина остават кликаеми и след избор -
     "няма наличност" става "пуснато", когато складът оправи наличността. */
  if(l.warehouse_response==='return'){
    if(isStoreSide){
      var sb = function(val,label,color,onclick){
        var active = l.store_response===val;
        return '<button data-lid="'+l.id+'" onclick="'+onclick+'" style="border:none;background:'+(active?color:color+'1a')+';color:'+(active?'#fff':color)+';border-radius:5px;padding:3px 7px;font-size:10.5px;font-weight:600;cursor:pointer;">'+(active?'✓ ':'')+label+'</button>';
      };
      var hs = '<div style="margin-top:3px;display:flex;gap:3px;flex-wrap:wrap;">'+
        sb('sap_done',sdStoreBtnLabel(l,rep,'sap_done'),'#7c3aed',sdNeedsZstr(l,rep)?'openStoreZstrModal(this.dataset.lid)':"sdSetStoreResponse(this.dataset.lid,'sap_done')")+
        sb('no_stock',sdStoreBtnLabel(l,rep,'no_stock'),'#dc2626','openStoreNoStockModal(this.dataset.lid)')+
        '</div>';
      if(l.store_response==='no_stock' && l.store_response_comment){
        hs += '<div style="margin-top:3px;font-size:11px;color:#1e293b;white-space:normal;">💬 '+esc(l.store_response_comment)+'</div>';
      }
      if(l.store_response==='sap_done' && sdZstrText(l)){
        hs += '<div class="sd-zstr" style="margin-top:3px;font-size:11px;color:#7c3aed;font-weight:600;">'+esc(sdZstrText(l))+'</div>';
      }
      return hs;
    }
    var isMyWh = isLogisticsWarehouseUser() && rep.counterpart===currentUser.store_name;
    var lbl = sdStoreResponseLabel(l);
    return ((isMyWh && l.store_response==='sap_done') ? lbl+mk('📬 Прието обратно','#7c3aed','warehouse') : lbl)+sdStockFixedBtnHtml(l, rep)+sdSendBackBtnHtml(l, rep);
  }
  /* „↩️ Върнете към склада по документ“ (02.12.2026): обектът изписва с номер
     на документа, складът — „📬 Прието обратно“. Бутонът на обекта остава
     кликаем и след записа — за поправка на номера. */
  if(l.warehouse_response==='send_back'){
    if(isStoreSide){
      var sbActive = l.store_response==='sent_back';
      var sbh = '<div style="margin-top:3px;"><button class="sd-sent-back" data-lid="'+l.id+'" onclick="openStoreSentBackModal(this.dataset.lid)" style="border:none;background:'+(sbActive?'#0369a1':'#0369a11a')+';color:'+(sbActive?'#fff':'#0369a1')+';border-radius:5px;padding:3px 7px;font-size:10.5px;font-weight:600;cursor:pointer;">'+(sbActive?'✓ ':'')+SD_STORE_BTN.sent_back+'</button></div>';
      if(sbActive && sdSentBackDocText(l)) sbh += '<div class="sd-sent-back-doc" style="margin-top:3px;font-size:11px;color:#0369a1;font-weight:600;">'+esc(sdSentBackDocText(l))+'</div>';
      if(sbActive && String(l.store_response_comment||'').trim()) sbh += '<div style="margin-top:3px;font-size:11px;color:#1e293b;white-space:normal;">💬 '+esc(l.store_response_comment)+'</div>';
      return sbh;
    }
    var isMyWh2 = isLogisticsWarehouseUser() && rep.counterpart===currentUser.store_name;
    var lbl2 = sdStoreResponseLabel(l, rep);
    return (isMyWh2 && l.store_response==='sent_back') ? lbl2+mk('📬 Прието обратно','#7c3aed','warehouse') : lbl2;
  }
  return '';
}
/* ══ „↩️ Върнете към склада по документ“ — склад и обект ══ */
function sdSentBackDocText(l){
  var n = l ? String(l.return_order_number || '').trim() : '';
  return n ? '· документ № ' + n : '';
}
/* Ред return + „Няма наличност“ при излишък: до „✅ Наличността е оправена“
   складът може да поиска и връщане по документ. Същите изключения като там. */
function sdCanSendBackFromNoStock(l, rep){
  return sdCanStockFixed(l, rep) && sdRespCat(l, rep) === 'excess';
}
function sdSendBackBtnHtml(l, rep){
  if(!sdCanSendBackFromNoStock(l, rep)) return '';
  return '<div style="margin-top:3px;"><button class="sd-send-back" data-lid="'+l.id+'" data-val="send_back" onclick="openWarehouseResponseModal(this.dataset.lid,this.dataset.val)" style="border:none;background:#0369a1;color:#fff;border-radius:5px;padding:3px 8px;font-size:10.5px;font-weight:600;cursor:pointer;white-space:normal;text-align:left;">'+SD_SEND_BACK_LBL+'</button></div>';
}
/* Историята при смяна от „Няма наличност“ — по образеца на sdStockFixedComment. */
function sdSendBackComment(l, by, at, comment){
  var line = '↩️ Върнете към склада по документ '+sdFmtDayMonth(at)+' ('+by+') — обектът беше отговорил „Няма наличност“'+
    (l.store_response_at ? ' '+sdFmtDayMonth(l.store_response_at) : '')+
    (String(l.store_response_comment||'').trim() ? ': '+String(l.store_response_comment).trim() : '')+
    (comment ? ' · '+comment : '');
  var prev = String(l.warehouse_comment||'').trim();
  return prev ? prev+'\n'+line : line;
}
/* Обектът може да изпише към склада: междускладов ред, отговор send_back,
   неприключен, не е предаден на ЦО, обектът е страната на бланката. */
function sdCanSentBack(l, rep){
  if(!currentUser || !l || !rep || rep.direction !== 'interstore' || l.status === 'received' || sdIsLateReceive(l)) return false;
  if(l.warehouse_response !== 'send_back' || sdLineToCO(l) || sdLineHasOpenSwap(l)) return false;
  return sdIsInterstoreStoreSide(l, rep);
}
function openStoreSentBackModal(lineId){
  var l = sdData.find(function(x){ return String(x.id) === String(lineId); });
  var rep = l ? diffReports.find(function(x){ return x.id === l.report_id; }) : null;
  if(!l || !sdCanSentBack(l, rep)) return;
  var old = document.getElementById('sdsentback-ov'); if(old) old.remove();
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdsentback-ov"><div class="bmod" style="width:380px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">'+SD_STORE_BTN.sent_back+'</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:14px;">'+esc(l.material_code||'')+' · '+esc(l.material_name||'')+' · '+esc(rep.counterpart||'')+'</div>'+
    '<label class="fl">Номер на документа *</label>'+
    '<input class="fi" id="sdsentback-number" value="'+escVal(l.store_response==='sent_back'?l.return_order_number:'')+'" placeholder="номерът на документа от SAP">'+
    '<label class="fl">Коментар към склада (по избор)</label>'+
    '<textarea class="fi" id="sdsentback-comment" rows="2">'+esc(l.store_response==='sent_back'?(l.store_response_comment||''):'')+'</textarea>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'sdsentback-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button id="sdsentback-save" data-lid="'+l.id+'" onclick="submitStoreSentBack(this.dataset.lid)" style="border:none;background:#0369a1;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
function submitStoreSentBack(lineId){
  var line = sdData.find(function(x){ return String(x.id) === String(lineId); });
  var rep = line ? diffReports.find(function(x){ return x.id === line.report_id; }) : null;
  if(!line || !sdCanSentBack(line, rep)) return Promise.resolve(false);
  var nEl = document.getElementById('sdsentback-number'), cEl = document.getElementById('sdsentback-comment');
  var num = nEl ? String(nEl.value || '').trim() : '';
  if(!num){ toast('Впиши номера на документа','#dc2626'); if(nEl) nEl.focus(); return Promise.resolve(false); }
  var comment = cEl ? String(cEl.value || '').trim() : '';
  sdKeepScroll(line.report_id);
  return razlikiApi('line_sent_back', { id: line.id, number: num, comment: comment }).then(function(res){
    if(!res.ok){ razlikiFail('Грешка при запис', res); return false; }
    var ov = document.getElementById('sdsentback-ov'); if(ov) ov.remove();
    Object.assign(line, res.data.row || {});
    toast('✅ Записано — складът ще потвърди „📬 Прието обратно“');
    sdMarkDiffTask(line.store_name || rep.store_name);
    sdNotifyInterstore(rep.counterpart, '↩️ Разлика: изписано към склада в '+(rep.store_name||'')+' · документ № '+num,
      (line.material_code ? line.material_code+' ' : '')+(line.material_name||''));
    loadStockDiff();
    return true;
  });
}
/* ══ Етап 6б, бутон „✅ Наличността е оправена“ (19.11.2026; решения т.4 от
   срещата 12.11; писмо на Миглена 20.10 — задънена улица) ══
   return + обектът „⛔ Няма наличност“ = „Ход: ЦО“ и складът нямаше бутон.
   Складът на бланката оправя наличността и връща хода на обекта: store_response*
   се нулират, warehouse_response остава 'return', историята се дописва в
   warehouse_comment. ЕДНО правило — за бутона и за защитата в обработчика. */
function sdCanStockFixed(l, rep){
  if(!currentUser || !l || !rep || rep.direction !== 'interstore' || l.status === 'received' || sdIsLateReceive(l)) return false;
  if(sdLineRoutedHere(l, rep) || sdLineHasOpenSwap(l)) return false;
  if(l.warehouse_response !== 'return' || l.store_response !== 'no_stock') return false;
  return isLogisticsWarehouseUser() && rep.counterpart === currentUser.store_name;
}
var SD_STOCK_FIXED_LBL = '✅ Наличността е оправена — пуснете заявката пак';
function sdStockFixedBtnHtml(l, rep){
  if(!sdCanStockFixed(l, rep)) return '';
  return '<div style="margin-top:3px;"><button class="sd-stock-fixed" data-lid="'+l.id+'" onclick="openSDStockFixedModal(this.dataset.lid)" style="border:none;background:#16a34a;color:#fff;border-radius:5px;padding:3px 8px;font-size:10.5px;font-weight:600;cursor:pointer;white-space:normal;text-align:left;">'+SD_STOCK_FIXED_LBL+'</button></div>';
}
function openSDStockFixedModal(lineId){
  var l = sdData.find(function(x){ return String(x.id) === String(lineId); });
  var rep = l ? diffReports.find(function(x){ return x.id === l.report_id; }) : null;
  if(!l || !sdCanStockFixed(l, rep)) return;
  var old = document.getElementById('sdfix-ov'); if(old) old.remove();
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdfix-ov"><div class="bmod" style="width:400px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">'+SD_STOCK_FIXED_LBL+'</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">'+esc(rep.store_name||'')+' · '+esc(l.material_code||'')+' · '+esc(l.material_name||'')+'</div>'+
    '<div style="font-size:12px;color:#1e293b;margin-bottom:12px;">Обектът отново ще види „ЗАЯВКАТА Е ПУСНАТА“ / „НЯМА НАЛИЧНОСТ В ЛОГИСТИКА“ и ще отговори наново.</div>'+
    '<label class="fl">Коментар към обекта (по избор)</label>'+
    '<textarea class="fi" id="sdfix-comment" rows="2"></textarea>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'sdfix-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button id="sdfix-save" data-lid="'+l.id+'" onclick="submitSDStockFixed(this.dataset.lid)" style="border:none;background:#16a34a;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">✅ Потвърди</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
/* Новият ред в warehouse_comment — досегашният коментар (ако има) остава отгоре. */
function sdStockFixedComment(l, by, at, comment){
  var line = '✅ Наличността е оправена '+sdFmtDayMonth(at)+' ('+by+') — обектът беше отговорил „Няма наличност“'+
    (l.store_response_at ? ' '+sdFmtDayMonth(l.store_response_at) : '')+
    (String(l.store_response_comment||'').trim() ? ': '+String(l.store_response_comment).trim() : '')+
    (comment ? ' · '+comment : '');
  var prev = String(l.warehouse_comment||'').trim();
  return prev ? prev+'\n'+line : line;
}
function submitSDStockFixed(lineId){
  var line = sdData.find(function(x){ return String(x.id) === String(lineId); });
  var rep = line ? diffReports.find(function(x){ return x.id === line.report_id; }) : null;
  if(!line || !sdCanStockFixed(line, rep)) return Promise.resolve(false);
  var el = document.getElementById('sdfix-comment');
  var comment = el ? String(el.value || '').trim() : '';
  sdKeepScroll(line.report_id);
  /* Историята в warehouse_comment (sdStockFixedComment) я пише сървърът. */
  return razlikiApi('line_stock_fixed', { id: line.id, comment: comment }).then(function(res){
    if(!res.ok){ razlikiFail('Грешка при запис', res); return false; }
    var ov = document.getElementById('sdfix-ov'); if(ov) ov.remove();
    Object.assign(line, res.data.row || {});
    toast('✅ Записано — ходът е при обекта');
    var msg = 'Наличността е оправена — пуснете заявката пак: '+(line.material_code||'')+' '+(line.material_name||'');
    var p;
    try{ p = typeof pushInterstoreDiff === 'function' ? pushInterstoreDiff(rep.store_name, '✅ Разлика: наличността е оправена', msg) : null; }catch(e){ p = null; }
    loadStockDiff();
    return Promise.resolve(p).then(function(r){ return !!(r && r.ok); }, function(){ return false; }).then(function(ok){
      if(!ok) toast('⚠️ Записано, но известието до обекта не тръгна','#d97706');
      return true;
    });
  });
}
/* Push до отсрещната страна по междускладов ред. Fire-and-forget: вика се
   след успешен запис и след toast-а на действието, не се чака, грешка в него
   не стига до записа. push.js се зарежда СЛЕД този файл - затова typeof. */
function sdNotifyInterstore(target, title, msg){
  if(typeof pushInterstoreDiff!=='function') return;
  try{ pushInterstoreDiff(target, title, msg).catch(function(){}); }catch(e){}
}
/* ══ Насочване по категория (етап 5а, 17.11.2026; среща 12.11 — С2, С3;
   писма на Миглена Павлова 16.10 и 20.10) ══
   Междускладов ред от определени категории не е работа на логистичния склад:
     wrong_barcode               → ЦО, група 'razliki_barcode'
     pack_mismatch, similar_item → ЦО, група 'razliki_co'
     damaged                     → регионалният на обекта (is_regional, активен,
                                   обектът в assigned_stores; всички такива)
     всичко друго                → складът, както досега.
   При доставчик и сторна — без промяна ('warehouse' = обичайният път).
   Без колона: извежда се от категорията при четене. ЕДНО правило за картата,
   баджа и пулса на склада, подредбата, бутона „Приключи“, известието и
   подсказката във формата. report.js / send-scheduled-report /
   diffLineWaitsStore / stock_diff_store_done НЕ го ползват — етап 5б. */
var SD_ROUTE_GROUP = { co_barcode: 'razliki_barcode', co: 'razliki_co' };
var SD_ROUTE_GROUP_LABEL = { razliki_barcode: 'Разлики — грешен баркод', razliki_co: 'Разлики — към ЦО' };
function sdLineRoute(line, rep){
  if(!line) return 'warehouse';
  var dir = rep ? rep.direction : sdLineDirection(line);
  if(dir !== 'interstore') return 'warehouse';
  var c = String(line.difference_category || '');
  if(c === 'wrong_barcode') return 'co_barcode';
  if(c === 'pack_mismatch' || c === 'similar_item') return 'co';
  if(c === 'damaged') return 'regional';
  return 'warehouse';
}
/* Насочен ред, който върви по НОВИЯ път. Заварен ред от тези категории, по
   който складът или обектът вече са отговорили по стария път (към 17.11.2026
   — 23 приключени), си остава в стария изглед: там „✅ Приключено от …“ би
   казало неистина. Трите отворени (2 damaged, 1 pack_mismatch) са без отговор
   и минават по новия път сами. */
function sdLineRoutedHere(line, rep){
  return sdLineRoute(line, rep) !== 'warehouse' && !line.warehouse_response && !line.store_response;
}
/* Логистичният склад НЕ вижда насочените редове (решение на Тенчо 22.11.2026,
   писмо на Миглена 20.11): редът не се рисува, а бланка, на която ВСИЧКИ
   редове са насочени, не се показва на склада изобщо — нито в бланките, нито
   в „Приети редове“, броячите, търсенето, Excel, печата и „Действия на
   магазините“. Само за изгледа: sdData не се реже — затварянето на бланката
   по „всички редове приключени“ трябва да вижда и насочените. Обектът, офисът
   и ЦО — без промяна. */
function sdWhHidesLine(l, rep){
  return !!l && !!rep && isLogisticsWarehouseUser() && sdLineRoutedHere(l, rep);
}
function sdWhHidesReport(rep){
  if(!rep || !isLogisticsWarehouseUser()) return false;
  var lines = (sdData||[]).filter(function(x){ return x.report_id === rep.id; });
  return lines.length > 0 && lines.every(function(l){ return sdLineRoutedHere(l, rep); });
}
/* Редовете на бланката, които ТОЗИ потребител вижда. */
function sdReportLinesShown(rep){
  return (sdData||[]).filter(function(x){ return x.report_id === rep.id && !sdWhHidesLine(x, rep); });
}
function sdRouteToText(route){
  if(route === 'regional') return 'регионалния на обекта';
  return 'ЦО (група „' + SD_ROUTE_GROUP_LABEL[SD_ROUTE_GROUP[route]] + '“)';
}
function sdRouteLabel(route){
  return route === 'regional' ? '➡️ При регионалния — увредена стока' : '➡️ Към ЦО — не касае склада';
}
/* Групите и регионалността на ТЕКУЩИЯ потребител — auth-login не връща
   notify_groups, а is_regional идва с отделна заявка (rolesLoadRegional), която
   може да не е приключила. Чете се при зареждане на модула. */
var sdMe = { groups: [], is_regional: false, stores: [] };
function sdParseArr(v){
  if(Array.isArray(v)) return v;
  if(typeof v === 'string' && v.length > 2) return v.replace(/^{|}$/g,'').split(',').map(function(s){ return s.trim().replace(/^"|"$/g,''); }).filter(Boolean);
  return [];
}
function sdLoadMe(){
  if(!currentUser || !currentUser.id) return Promise.resolve();
  return sbGetOk('users', 'id=eq.' + encodeURIComponent(currentUser.id) + '&select=id,notify_groups,is_regional,assigned_stores').then(function(res){
    var r = res.ok ? res.rows.filter(function(x){ return x && String(x.id) === String(currentUser.id); })[0] : null;
    sdMe = r ? { groups: sdParseArr(r.notify_groups), is_regional: r.is_regional === true, stores: sdParseArr(r.assigned_stores) }
             : { groups: [], is_regional: currentUser.is_regional === true, stores: sdParseArr(currentUser.assigned_stores) };
  });
}
/* „✅ Приключи (от свое име)“ на насочен ред (решение на Тенчо 17.11, етап 6а
   — ЕДНО правило с обикновените редове): групата 'razliki_co' — винаги;
   damaged — и регионалният на обекта; грешен баркод — и групата
   'razliki_barcode'. Ролята admin САМА ПО СЕБЕ СИ не дава бутона (admin са 11
   души, вкл. Цвети, която не работи с междускладовите). Складът, обектът и
   друг регионален — не. */
function sdCanCloseRouted(l, rep){
  if(!currentUser || !l || !rep || l.status === 'received' || !sdLineRoutedHere(l, rep)) return false;
  if(sdIsCOCloser()) return true;
  if(isLogisticsWarehouseUser()) return false;
  var route = sdLineRoute(l, rep);
  if(route === 'regional') return sdMe.is_regional === true && sdMe.stores.indexOf(rep.store_name) >= 0;
  if(route === 'co_barcode') return sdMe.groups.indexOf('razliki_barcode') >= 0;
  return false;
}
/* ══ Етап 6а (17.11.2026; среща 12.11 — С5; писма на Миглена 27–28.10,
   10.11, 13.11 и Цвети 13.11 — „всеки чака другия") ══
   ЦО може да приключи ВСЕКИ отворен междускладов ред, не само насочения:
   САМО групата 'razliki_co' (решение на Тенчо 17.11 — ролята admin сама по
   себе си не дава бутона и чипа). Насоченият по 5а — sdCanCloseRouted (там и
   регионалният за damaged, и 'razliki_barcode' за грешен баркод). Ред с
   отворена размяна — не: тя се води в sdSwapPanel. Складът, обектът, admin и
   accounting без групата — не. */
function sdLineHasOpenSwap(l){
  return sdSwapsForLine(l).some(function(s){ return s.status!=='closed'; });
}
function sdIsCOCloser(){
  if(!currentUser || isLogisticsWarehouseUser()) return false;
  return sdMe.groups.indexOf('razliki_co') >= 0;
}
function sdCanCloseInterstore(l, rep){
  if(!currentUser || !l || !rep || rep.direction !== 'interstore' || l.status === 'received') return false;
  if(sdLineRoutedHere(l, rep)) return sdCanCloseRouted(l, rep);
  if(sdLineHasOpenSwap(l)) return false;
  return sdIsCOCloser();
}
/* Ред, приключен през „✅ Приключи (от свое име)" — единственият междускладов
   'received' с resolution_comment (към 17.11.2026 в базата: 0 от 1453
   приключени имат такъв; „Получено междувременно" пише store_response_comment). */
function sdClosedByCO(l){
  return !!l && l.status === 'received' && !!String(l.resolution_comment||'').trim() && !sdIsLateReceive(l);
}
function sdClosedByHtml(l){
  return '<div class="sd-route-done" style="font-size:11px;color:#047857;font-weight:600;white-space:normal;">✅ Приключено от '+esc(l.completed_by||'—')+
    (l.completed_at ? ' · '+sdFmtDayMonth(l.completed_at) : '')+
    (l.resolution_comment ? ' — <span style="font-weight:400;color:#1e293b;">'+esc(l.resolution_comment)+'</span>' : '')+'</div>';
}
function sdCloseBtnHtml(l, rep){
  if(!sdCanCloseInterstore(l, rep)) return '';
  return '<div style="margin-top:3px;"><button class="sd-route-close" data-lid="'+l.id+'" onclick="openSDRouteCloseModal(this.dataset.lid)" style="border:none;background:#047857;color:#fff;border-radius:5px;padding:3px 8px;font-size:10.5px;font-weight:600;cursor:pointer;">✅ Приключи (от свое име)</button></div>';
}
/* „Ход:" — чий е следващият ход по отворен междускладов ред. ЕДНО правило за
   реда в картата и за чипа „🏢 Ход: ЦО". who: 'warehouse' | 'store' | 'co' |
   'regional' | 'swap'. text: null = без ред „Ход:" (насоченият по 5а вече има
   свой надпис). null изцяло = приключен ред или комбинация извън таблицата
   (към 17.11.2026 в базата такава няма). Старите етикети (WH_RESPONSE_LABELS,
   SD_STORE_BTN) не се сменят — този ред стои под тях. */
function sdInterstoreTurn(l, rep){
  if(!l || !rep || rep.direction !== 'interstore' || l.status === 'received' || sdIsLateReceive(l)) return null;
  if(sdLineRoutedHere(l, rep)) return { who: sdLineRoute(l, rep) === 'regional' ? 'regional' : 'co', text: null };
  /* „➡️ Към Контролинг“ (25.11.2026, razliki-dovarshvane): складът е предал
     реда на ЦО — оттук чипът „🏢 Ход: ЦО“, „✅ Приключи (от свое име)“,
     sdWhChipKind и баджът на склада следват сами. */
  if(l.to_co_at) return { who: 'co', text: 'ЦО — предаден от склада ' + sdFmtDayMonth(l.to_co_at) };
  if(sdLineHasOpenSwap(l)) return { who: 'swap', text: 'по размяната' };
  var w = String(l.warehouse_response || ''), s = String(l.store_response || '');
  if(!w){
    /* Остатък след приключена частична размяна (02.12.2026) — sdCloseSwap
       нулира отговора, тоест ходът и чипът „📝 Без отговор" идват оттук. */
    var sw = sdSwapsForLine(l), rr = sw.length ? sdSwapRemainder(l, sw) : null;
    if(rr && rr.left > 0) return { who: 'warehouse', text: 'склада — да отговори за остатъка ('+rr.left+' бр.)' };
    return { who: 'warehouse', text: 'склада — да отговори' };
  }
  if(w === 'will_send' && !s) return { who: 'warehouse', text: 'склада — да изпрати стоката' };
  if(w === 'sent' && !s) return { who: 'store', text: 'обекта — да потвърди ПРИЕТО, когато стоката пристигне' };
  if(w === 'sent_sap' && !s) return { who: 'store', text: 'обекта — да потвърди в SAP' };
  if(w === 'return'){
    if(!s){
      /* Етап 6б — по категория, като бутоните на обекта (sdStoreBtnLabel). */
      var rc = sdRespCat(l, rep);
      if(rc === 'undelivered') return { who: 'store', text: 'обекта — да изпише в SAP или да отбележи, че не може' };
      if(rc === 'excess') return { who: 'store', text: 'обекта — да пусне заявка ZSTR тип 4 или да отбележи, че няма наличност в логистика' };
      return { who: 'store', text: 'обекта — да пусне движението в SAP или да отбележи, че няма наличност' };
    }
    if(s === 'sap_done') return { who: 'warehouse', text: 'склада — „📬 Прието обратно“' };
    if(s === 'no_stock') return { who: 'co', text: 'ЦО — или складът, ако оправи наличността' };
  }
  /* „↩️ Върнете към склада по документ“ (02.12.2026). */
  if(w === 'send_back'){
    if(!s) return { who: 'store', text: 'обекта — да изпише количеството към склада по документ' };
    if(s === 'sent_back') return { who: 'warehouse', text: 'склада — „📬 Прието обратно“' };
  }
  return null;
}
function sdInterstoreTurnHtml(l, rep){
  var t = sdInterstoreTurn(l, rep);
  if(!t || !t.text) return '';
  var col = t.who === 'co' ? '#b45309' : '#334155';
  return '<div class="sd-turn" data-who="'+t.who+'" style="margin-top:4px;font-size:11px;font-weight:600;color:'+col+';white-space:normal;">Ход: '+t.text+'</div>';
}
/* Чип „🏢 Ход: ЦО (N)" — за тези, които виждат бутона от 6а (sdIsCOCloser),
   само в междускладовия подтаб, ВИНАГИ видим (и при 0, правило 11). N =
   РЕДОВЕТЕ с ход на ЦО (вкл. насочените към ЦО по 5а) във видимите бланки;
   кликът оставя само бланките с поне един такъв ред. */
var sdOnlyCOTurn = false;
function sdCOTurnChipHere(){ return sdIsCOCloser() && sdOnlyWaitingHere(); }
function sdCOTurnOn(){ return sdOnlyCOTurn && sdCOTurnChipHere(); }
function sdCOTurnLines(reports){
  var ids = {};
  (reports||[]).forEach(function(r){ if(r && r.direction === 'interstore') ids[String(r.id)] = r; });
  return (sdData||[]).filter(function(l){
    var rp = l ? ids[String(l.report_id)] : null;
    var t = rp ? sdInterstoreTurn(l, rp) : null;
    return !!t && t.who === 'co';
  });
}
function sdCOTurnReportIds(reports){
  var m = {};
  sdCOTurnLines(reports).forEach(function(l){ m[String(l.report_id)] = 1; });
  return m;
}
function sdCOTurnChipHtml(){
  if(!sdCOTurnChipHere()) return '';
  var n = sdCOTurnLines(sdVisibleUnreviewedReports().concat(sdVisibleEmailPendingReports())).length;
  var a = sdCOTurnOn();
  return '<div id="sd-co-turn" style="margin-bottom:12px;"><button id="sd-co-turn-chip" onclick="setSDOnlyCOTurn(!sdOnlyCOTurn)" style="border:1px solid '+(a?'#b45309':'#e2e8f0')+';background:'+(a?'#b45309':'#fff')+';color:'+(a?'#fff':'#64748b')+';border-radius:40px;padding:5px 14px;font-size:12px;font-weight:600;cursor:pointer;">🏢 Ход: ЦО ('+n+')</button></div>';
}
function setSDOnlyCOTurn(on){ sdOnlyCOTurn = !!on; renderStockDiff(); }
/* ══ Чипове за логистичния склад (етап 6в-1, 18.11.2026; решения т.4 —
   „за склада по обем“) ══
   ЕДНО правило за броя и за филтъра — sdWhChipKind(l, rep):
     'noanswer'  — без отговор на склада;
     'willsend7' — „⏳ Ще се изпрати“ без отговор на обекта, редът е подаден
                   преди 7 или повече денонощия (created_at на РЕДА; точно 7×24 ч
                   ВЛИЗА — надписът е „7+ дни“; без created_at — не влиза);
     'takeback'  — return + обектът „пуснато в SAP“ = „Ход: склада —
                   „📬 Прието обратно““ от sdInterstoreTurn;
     null        — всичко друго: не е междускладов, приключен / късно получен,
                   насочен по 5а, отворена размяна, „Ход: ЦО“.
   Само за isLogisticsWarehouseUser; бланките — както при чипа на ЦО
   (непрегледани + чакащи имейл, само на моя склад — sdVisible*Reports).
   N = брой РЕДОВЕ; кликът оставя бланките с поне един такъв ред; един активен
   чип наведнъж, втори клик го маха; смяна на подтаб / местене на бланка го
   нулира. Видими и при 0. */
var SD_WH_CHIP_DAYS = 7;
var SD_WH_CHIPS = [
  ['noanswer', '📝 Без отговор'],
  ['willsend7', '⏳ Ще се изпрати, подадени преди 7+ дни'],
  ['takeback', '📬 За „Прието обратно“']
];
var sdWhChip = '';
function sdWhChipKind(l, rep){
  /* Изключенията (не е междускладов, приключен, късно получен, насочен по 5а,
     отворена размяна, „Ход: ЦО“) са от ЕДНОТО правило на 6а — ходът трябва
     да е на склада. Не се дублират тук. */
  var t = sdInterstoreTurn(l, rep);
  if(!t || t.who !== 'warehouse') return null;
  var w = String(l.warehouse_response || ''), s = String(l.store_response || '');
  if(!w) return 'noanswer';
  if(w === 'will_send' && !s){
    var at = l.created_at ? new Date(l.created_at).getTime() : NaN;
    return (!isNaN(at) && Date.now() - at >= SD_WH_CHIP_DAYS * 86400000) ? 'willsend7' : null;
  }
  if(w === 'return' && s === 'sap_done') return 'takeback';
  if(w === 'send_back' && s === 'sent_back') return 'takeback';
  return null;
}
function sdWhChipsHere(){ return isLogisticsWarehouseUser() && sdOnlyWaitingHere(); }
function sdWhChipOn(){ return sdWhChipsHere() && sdWhChip ? sdWhChip : ''; }
/* {noanswer: [редове], willsend7: [...], takeback: [...]} за дадените бланки. */
function sdWhChipLines(reports){
  var byId = {}, res = { noanswer: [], willsend7: [], takeback: [] };
  (reports||[]).forEach(function(r){ if(r) byId[String(r.id)] = r; });
  (sdData||[]).forEach(function(l){
    var rp = l ? byId[String(l.report_id)] : null;
    var k = rp ? sdWhChipKind(l, rp) : null;
    if(k) res[k].push(l);
  });
  return res;
}
function sdWhChipReportIds(reports, kind){
  var m = {};
  (sdWhChipLines(reports)[kind] || []).forEach(function(l){ m[String(l.report_id)] = 1; });
  return m;
}
function sdWhChipsHtml(){
  if(!sdWhChipsHere()) return '';
  var by = sdWhChipLines(sdVisibleUnreviewedReports().concat(sdVisibleEmailPendingReports()));
  var on = sdWhChipOn();
  var h = '<div id="sd-wh-chips" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">';
  SD_WH_CHIPS.forEach(function(c){
    var a = on === c[0];
    h += '<button id="sd-wh-chip-'+c[0]+'" data-kind="'+c[0]+'" onclick="setSDWhChip(this.dataset.kind)" style="border:1px solid '+(a?'#2563eb':'#e2e8f0')+';background:'+(a?'#2563eb':'#fff')+';color:'+(a?'#fff':'#64748b')+';border-radius:40px;padding:5px 14px;font-size:12px;font-weight:600;cursor:pointer;">'+c[1]+' ('+by[c[0]].length+')</button>';
  });
  return h + '</div>';
}
function setSDWhChip(kind){ sdWhChip = (sdWhChip === kind) ? '' : String(kind || ''); renderStockDiff(); }
function sdFmtDayMonth(val){
  var d = new Date(val);
  if(!val || isNaN(d.getTime())) return '';
  function p(n){ return (n<10?'0':'')+n; }
  return p(d.getDate()) + '.' + p(d.getMonth()+1);
}
/* Клетката „Отговор на склада“ за насочен ред — за ВСИЧКИ роли: надпис, без
   бутоните на склада и на обекта; приключеният — кой, кога и коментарът. */
function sdRoutedCellHtml(l, rep){
  if(l.status === 'received') return sdClosedByHtml(l);
  return '<div class="sd-route-label" style="font-size:11px;color:#1d4ed8;font-weight:600;">'+sdRouteLabel(sdLineRoute(l, rep))+'</div>'+
    sdCloseBtnHtml(l, rep);
}
/* ══ „➡️ Към Контролинг“ (25.11.2026, razliki-dovarshvane; решение на Тенчо) ══
   Складът НА БЛАНКАТА предава междускладов ред на ЦО, когато ходът е негов
   (sdInterstoreTurn → who 'warehouse': без отговор, „ще се изпрати“ без
   отговор на обекта, return + sap_done). Не: приключен, насочен по 5а,
   отворена размяна, вече предаден, чужд склад, обект, офис. ЕДНО правило за
   бутона и за записа. Записът — САМО to_co_at / to_co_by / to_co_comment;
   warehouse_response и store_response не се пипат. Оттам ходът е на ЦО
   („🏢 Ход: ЦО“, „✅ Приключи (от свое име)“ на 'razliki_co'); връщане към
   склада от ЦО няма. Складът и обектът виждат реда само за четене. */
function sdLineToCO(l){
  return !!l && !!l.to_co_at && l.status !== 'received' && !sdIsLateReceive(l);
}
function sdCanToCO(l, rep){
  if(!currentUser || !l || !rep || rep.direction !== 'interstore' || l.to_co_at) return false;
  if(!isLogisticsWarehouseUser() || rep.counterpart !== currentUser.store_name) return false;
  var t = sdInterstoreTurn(l, rep);
  return !!t && t.who === 'warehouse';
}
/* „➡️ Към Контролинг дд.мм (кой): <коментар>“ — за всички роли. */
function sdToCOText(l){
  if(!l || !l.to_co_at) return '';
  var c = String(l.to_co_comment || '').trim();
  return '➡️ Към Контролинг ' + sdFmtDayMonth(l.to_co_at) + (l.to_co_by ? ' (' + l.to_co_by + ')' : '') + (c ? ': ' + c : '');
}
function sdToCOHtml(l){
  if(!l || !l.to_co_at) return '';
  return '<div class="sd-toco" style="margin-top:4px;font-size:11px;color:#b45309;font-weight:600;white-space:normal;">' + esc(sdToCOText(l)) + '</div>';
}
function sdToCOBtnHtml(l, rep){
  if(!sdCanToCO(l, rep)) return '';
  return '<div style="margin-top:3px;"><button class="sd-toco-btn" data-lid="'+l.id+'" onclick="openSDToCOModal(this.dataset.lid)" style="border:1px solid #b45309;background:#fff;color:#b45309;border-radius:5px;padding:2px 8px;font-size:10.5px;font-weight:600;cursor:pointer;">➡️ Към Контролинг</button></div>';
}
function openSDToCOModal(lineId){
  var l = sdData.find(function(x){ return String(x.id) === String(lineId); });
  var rep = l ? diffReports.find(function(x){ return x.id === l.report_id; }) : null;
  if(!l || !sdCanToCO(l, rep)) return;
  var old = document.getElementById('sdtoco-ov'); if(old) old.remove();
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdtoco-ov"><div class="bmod" style="width:400px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">➡️ Към Контролинг</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">'+esc(rep.store_name||'')+' · '+esc(l.material_code||'')+' · '+esc(l.material_name||'')+'</div>'+
    '<div style="font-size:12px;color:#1e293b;margin-bottom:12px;">Редът отива при ЦО (група „Разлики — към ЦО“). Вие и обектът го виждате само за четене.</div>'+
    '<label class="fl">Коментар *</label>'+
    '<textarea class="fi" id="sdtoco-comment" rows="3" placeholder="Защо го предавате на Контролинг"></textarea>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'sdtoco-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button id="sdtoco-save" data-lid="'+l.id+'" onclick="submitSDToCO(this.dataset.lid)" style="border:none;background:#b45309;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">➡️ Предай</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
function submitSDToCO(lineId){
  var line = sdData.find(function(x){ return String(x.id) === String(lineId); });
  var rep = line ? diffReports.find(function(x){ return x.id === line.report_id; }) : null;
  if(!line || !sdCanToCO(line, rep)) return Promise.resolve(false);
  var el = document.getElementById('sdtoco-comment');
  var comment = el ? String(el.value || '').trim() : '';
  if(!comment){ toast('Впиши коментар — защо го предавате','#dc2626'); if(el) el.focus(); return Promise.resolve(false); }
  sdKeepScroll(line.report_id);
  return razlikiApi('line_to_co', { id: line.id, comment: comment }).then(function(res){
    if(!res.ok){ razlikiFail('Грешка при запис', res); return false; }
    var ov = document.getElementById('sdtoco-ov'); if(ov) ov.remove();
    Object.assign(line, res.data.row || {});
    toast('✅ Предаден на Контролинг');
    loadStockDiff();
    return sdToCONotify(line, rep, comment).then(function(){ return true; });
  });
}
/* push + имейл до група 'razliki_co' по модела на sdRouteNotify. Провал или
   празна група → жълт toast; записът остава. */
function sdToCONotify(line, rep, comment){
  var who = 'група „' + SD_ROUTE_GROUP_LABEL.razliki_co + '"';
  var fail = function(why){ toast('⚠️ Предаден, но известието до ЦО не тръгна: ' + who + ' — ' + why, '#d97706'); return false; };
  var text = 'Разлики · ' + (rep.store_name || '') + ' · към Контролинг от ' + (rep.counterpart || 'склада');
  var item = sdRouteItemText(line);
  return sbGetOk('users', SD_ROUTE_USERS_Q).then(function(res){
    if(!res.ok) return fail('получателите не се прочетоха');
    var rec = sdRouteRecipients(res.rows, 'co', rep.store_name);
    if(!rec.length) return fail('няма получатели');
    var names = rec.map(function(u){ return u.display_name; }).filter(Boolean);
    var emails = rec.map(function(u){ return u.email; }).filter(Boolean);
    var html = '<p>' + esc(text) + '</p><p>Обект: ' + esc(rep.store_name || '—') + '<br>Склад: ' + esc(rep.counterpart || '—') +
      '<br>Предаде: ' + esc(line.to_co_by || '') + '</p><ul><li>' + esc(item) + '</li></ul>' +
      '<p>Коментар на склада: ' + esc(comment) + '</p><p>' + esc(sdNotifyWhereText('co')) + '</p>';
    return Promise.all([
      names.length && typeof pushToPeople === 'function' ? pushToPeople(names, 'Разлики', text + ' · ' + item + ' · ' + comment + ' · ' + sdNotifyWhereText('co')) : Promise.resolve({ ok: false }),
      emails.length && typeof sendEmail === 'function' ? sendEmail(emails, text, html) : Promise.resolve({ ok: false })
    ]).then(function(r){
      var bad = [];
      if(!r[0] || !r[0].ok) bad.push('push');
      if(!r[1] || !r[1].ok) bad.push('имейл');
      return bad.length ? fail(bad.join(', ')) : true;
    });
  }).catch(function(e){ return fail((e && e.message) || String(e)); });
}
function openSDRouteCloseModal(lineId){
  var l = sdData.find(function(x){ return String(x.id) === String(lineId); });
  var rep = l ? diffReports.find(function(x){ return x.id === l.report_id; }) : null;
  if(!l || !sdCanCloseInterstore(l, rep)) return;
  var old = document.getElementById('sdroute-ov'); if(old) old.remove();
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdroute-ov"><div class="bmod" style="width:400px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">✅ Приключи (от свое име)</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">'+esc(rep.store_name||'')+' · '+esc(l.material_code||'')+' · '+esc(l.material_name||'')+' · '+diffCategoryLabel(l.difference_category)+'</div>'+
    '<label class="fl">Коментар *</label>'+
    '<textarea class="fi" id="sdroute-comment" rows="3" placeholder="Какво е направено"></textarea>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'sdroute-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button id="sdroute-save" data-lid="'+l.id+'" onclick="submitSDRouteClose(this.dataset.lid)" style="border:none;background:#047857;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">✅ Приключи</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
/* Същият краен статус като приключен междускладов ред ('received' +
   completed_by / completed_at), коментарът — в resolution_comment. Последен
   отворен ред → бланката се затваря, както в sdConfirmInterstore. */
function submitSDRouteClose(lineId){
  var line = sdData.find(function(x){ return String(x.id) === String(lineId); });
  var rep = line ? diffReports.find(function(x){ return x.id === line.report_id; }) : null;
  if(!line || !sdCanCloseInterstore(line, rep)) return Promise.resolve(false);
  var el = document.getElementById('sdroute-comment');
  var comment = el ? String(el.value || '').trim() : '';
  if(!comment){ toast('Впиши коментар — какво е направено','#dc2626'); if(el) el.focus(); return Promise.resolve(false); }
  sdKeepScroll(line.report_id);
  return sdRouteCloseApply(line, rep, comment).then(function(r){
    /* Причината от сървъра (403 / 409 / 401) — в тоста; модалът остава попълнен. */
    if(!r){ razlikiFail('Грешка при запис', sdRouteCloseLastRes); return false; }
    var ov = document.getElementById('sdroute-ov'); if(ov) ov.remove();
    toast(r === 'report' ? '✅ Приключено — бланката е затворена' : '✅ Приключено'); loadStockDiff(); return true;
  });
}
/* Самият запис на „✅ Приключи (от свое име)“ — ЕДИН път за бутона на реда и
   за отметката в „🏷️ Проблемни артикули“ (27.11.2026, razliki-registar-edno-
   mqsto): PATCH на реда, известията към обекта и склада, затваряне на
   бланката при последен отворен ред. Без toast и без презареждане — те са на
   извикващия. → false (отказ / провал — отговорът е в sdRouteCloseLastRes) |
   true | 'report' (бланката е затворена).
   Р3а (17.12.2026): записът — през razliki-api (route_close): редът и (при
   последен отворен ред) бланката — в ЕДНА транзакция на сървъра (rpc
   razliki_line_route_close), кой / кога — от сървъра. */
var sdRouteCloseLastRes = null;
function sdRouteCloseApply(line, rep, comment){
  var who = sdLineRoutedHere(line, rep) && sdLineRoute(line, rep) === 'regional' ? 'Регионалният' : 'ЦО';
  sdRouteCloseLastRes = null;
  return razlikiApi('route_close', {id: line.id, comment: comment}).then(function(res){
    if(!res || !res.ok){ sdRouteCloseLastRes = res; return false; }
    Object.assign(line, res.data.row || {});
    /* Етап 6а: обектът и складът на бланката научават — fire-and-forget. */
    var pmsg = who+' приключи ред '+(line.material_code||'')+' · '+(rep.store_name||'')+': '+comment;
    sdNotifyInterstore(rep.store_name, '✅ Разлика: приключен ред', pmsg);
    sdNotifyInterstore(rep.counterpart, '✅ Разлика: приключен ред', pmsg);
    return res.data.report_closed ? 'report' : true;
  }, function(){ return false; });
}
/* "Магазинът" по междускладов ред - същата проверка, която стоеше само при
   "Получено". Счетоводителят по обекти има store_name "Централен офис", а
   обектите му са в assigned_stores - затова двете проверки, не само store_name. */
function sdIsInterstoreStoreSide(l, rep){
  var mine = assignedStores() || [];
  return canEditSD(l) && !isLogisticsWarehouseUser() &&
    (currentUser.store_name===rep.store_name || mine.indexOf(rep.store_name)>=0);
}
/* Отговорът на магазина като текст - за склада и за всички, които не са
   магазинът (Цвети/admin). Без бутони. */
function sdStoreResponseLabel(l, rep){
  if(l.store_response==='no_stock'){
    return '<div style="margin-top:3px;font-size:10.5px;color:#dc2626;font-weight:700;">'+sdStoreResponseLabelFor(l, rep)+'</div>'+
      (l.store_response_comment?'<div style="margin-top:2px;font-size:11px;color:#1e293b;white-space:normal;">💬 '+esc(l.store_response_comment)+'</div>':'');
  }
  /* "Получено от магазина", не "Прието": стоката не е дошла по отговора на
     склада, магазинът е закрил липсата сам. Датата е ИЗБРАНАТА дата на
     получаване (completed_at), не моментът на записа. */
  if(sdIsLateReceive(l)){
    return '<div style="margin-top:3px;font-size:10.5px;color:#0d9488;font-weight:600;">📦 Получено от магазина'+
      (l.completed_at?' · '+sdFmtDateTime(l.completed_at):'')+
      (l.store_response_by?' · '+esc(l.store_response_by):'')+'</div>'+
      '<div style="margin-top:2px;font-size:11px;color:#1e293b;white-space:normal;">💬 '+esc(l.store_response_comment)+'</div>';
  }
  if(l.store_response==='sap_done' || l.store_response==='accepted' || l.store_response==='sap_accepted'){
    return '<div style="margin-top:3px;font-size:10.5px;color:#7c3aed;font-weight:600;">'+
      sdStoreResponseLabelFor(l, rep)+
      (l.store_response==='sap_done' && sdZstrText(l) ? ' '+esc(sdZstrText(l)) : '')+
      (l.store_response_by?' · '+esc(l.store_response_by):'')+
      (l.store_response_at?' · '+sdFmtDateTime(l.store_response_at):'')+'</div>';
  }
  /* „📄 Изписано към склада · документ № …“ (02.12.2026) — номерът е тук, не
     в „Поръчка за връщане“; оттук го взимат и Excel, и печатът. */
  if(l.store_response==='sent_back'){
    return '<div class="sd-sent-back-lbl" style="margin-top:3px;font-size:10.5px;color:#0369a1;font-weight:600;">'+
      sdStoreResponseLabelFor(l, rep)+
      (sdSentBackDocText(l) ? ' '+esc(sdSentBackDocText(l)) : '')+
      (l.store_response_by?' · '+esc(l.store_response_by):'')+
      (l.store_response_at?' · '+sdFmtDateTime(l.store_response_at):'')+'</div>'+
      (String(l.store_response_comment||'').trim()?'<div style="margin-top:2px;font-size:11px;color:#1e293b;white-space:normal;">💬 '+esc(l.store_response_comment)+'</div>':'');
  }
  return '<div style="margin-top:3px;font-size:10.5px;color:#94a3b8;">чака магазина</div>';
}
/* ══ "Получено междувременно" — магазинът закрива липсата сам ══
   Липсващата стока е пристигнала по друг път (следваща доставка, друг
   документ), преди складът да отговори или независимо от отговора му. Без
   схемна промяна: status='received' + store_response='accepted', а това, че е
   "междувременно", личи САМО от началото на store_response_comment. Префиксът
   по-долу е единственото място, което го разпознава - не го превеждай и не
   го променяй, без да мигрираш заварените редове. */
var SD_LATE_PREFIX = 'Получено междувременно на ';
function sdIsLateReceive(l){
  return !!l && l.store_response==='accepted' &&
    String(l.store_response_comment||'').indexOf(SD_LATE_PREFIX)===0;
}
/* Кога магазинът има бутона: междускладов ред с ЛИПСА, още не приключен, без
   отворена размяна (тя е друг път за същата липса), и потребителят е
   магазинът. warehouse_response НЕ участва - и при null, и при
   sent/will_send/return. */
function sdLateReceiveAllowed(l, rep){
  if(!l || !rep || rep.direction!=='interstore') return false;
  if(l.difference_category!=='undelivered' || l.status==='received' || l.to_co_at) return false;
  if(sdSwapsForLine(l).some(function(s){ return s.status!=='closed'; })) return false;
  return sdIsInterstoreStoreSide(l, rep);
}
/* Отделен ред под магазинските бутони, с outline стил - да не се бърка с
   плътните ПРИЕТО / ПУСНАТО В SAP. */
function sdLateReceiveButton(l, rep){
  if(!sdLateReceiveAllowed(l, rep)) return '';
  return '<div style="margin-top:4px;"><button data-lid="'+l.id+'" onclick="openStoreLateReceiveModal(this.dataset.lid)" '+
    'title="Липсващата стока е пристигнала по друг път - закрий реда като получен" '+
    'style="border:1px solid #0d9488;background:#fff;color:#0d9488;border-radius:5px;padding:2px 8px;font-size:10.5px;font-weight:600;cursor:pointer;">📦 Получено междувременно</button></div>';
}
/* Долната граница на датата на получаване - датата на документа по бланката.
   Стоката не може да е дошла преди документа, по който е липсвала. Бланка без
   doc_date (или с невалидна) -> '' = без долна граница. Едно място за min на
   полето И за проверката при запис. */
function sdLateReceiveMinDate(rep){
  var s = String((rep && rep.doc_date) || '').slice(0,10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
function openStoreLateReceiveModal(lineId){
  var l = sdData.find(function(x){return String(x.id)===String(lineId);});
  if(!l) return;
  var existing = document.getElementById('sdlate-ov'); if(existing) existing.remove();
  var d = today();
  var minD = sdLateReceiveMinDate(diffReports.find(function(x){return x.id===l.report_id;}));
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdlate-ov"><div class="bmod" style="width:380px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">📦 Получено междувременно</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:14px;">'+esc(l.material_code||'')+' · '+esc(l.material_name||'')+'</div>'+
    '<label class="fl">Дата на получаване</label>'+
    '<input class="fi" id="sdlate-date" type="date" value="'+d+'" max="'+d+'"'+(minD?' min="'+minD+'"':'')+'>'+
    '<label class="fl">Номер на документ (по избор)</label>'+
    '<input class="fi" id="sdlate-doc" value="">'+
    '<label class="fl">Бележка (по избор)</label>'+
    '<input class="fi" id="sdlate-note" value="">'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'sdlate-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button data-lid="'+l.id+'" onclick="submitStoreLateReceive(this.dataset.lid)" style="border:none;background:#0d9488;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
/* Един PATCH; после като sdConfirmInterstore - локално обновяване, затваряне
   на бланката при последен отворен ред, известие до склада. completed_at е
   ОБЯД по избраната дата (както sent_at при размяната): датата е ден, не
   момент, и обядът не се измества при часови пояс. */
function submitStoreLateReceive(lineId){
  var line = sdData.find(function(x){return String(x.id)===String(lineId);});
  if(!line) return;
  var rep = diffReports.find(function(x){return x.id===line.report_id;});
  if(!sdLateReceiveAllowed(line, rep)) return;
  var dEl = document.getElementById('sdlate-date');
  var d = String(dEl ? dEl.value : '').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d)){ toast('Изберете дата на получаване','#dc2626'); return; }
  if(d > today()){ toast('Датата на получаване не може да е в бъдещето','#dc2626'); return; }
  var minD = sdLateReceiveMinDate(rep);
  if(minD && d < minD){ toast('Датата не може да е преди документа ('+fmtDate(minD)+')','#dc2626'); return; }
  var when = new Date(d+'T12:00:00');
  if(isNaN(when.getTime())){ toast('Невалидна дата на получаване','#dc2626'); return; }
  var docEl = document.getElementById('sdlate-doc'), noteEl = document.getElementById('sdlate-note');
  var doc = String(docEl ? docEl.value : '').trim(), note = String(noteEl ? noteEl.value : '').trim();
  sdKeepScroll(line.report_id);
  /* Редът и (при последен отворен ред) бланката — в една транзакция на
     сървъра (rpc razliki_line_receive); коментарът и обядът на датата — там. */
  return razlikiApi('line_late_receive', {id: line.id, date: d, doc: doc, note: note}).then(function(res){
    if(!res.ok){ razlikiFail('Грешка при запис', res); return; }
    Object.assign(line, res.data.row || {});
    var ov = document.getElementById('sdlate-ov'); if(ov) ov.remove();
    sdMarkDiffTask(line.store_name||rep.store_name);
    sdNotifyInterstore(rep.counterpart, '📦 Разлика закрита от '+(rep.store_name||''),
      (line.material_name||'')+' — получено на '+fmtDate(d));
    toast(res.data.report_closed ? '✅ Бланката е приключена' : '✅ Записано');
    loadStockDiff();
  });
}
function openStoreNoStockModal(lineId){
  var l = sdData.find(function(x){return String(x.id)===String(lineId);});
  if(!l)return;
  var existing = document.getElementById('sdnostock-ov'); if(existing) existing.remove();
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdnostock-ov"><div class="bmod" style="width:380px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">'+sdStoreResponseLabelFor(l, null, 'no_stock')+'</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:14px;">'+esc(l.material_name||'')+'</div>'+
    '<label class="fl">Коментар към склада (по избор)</label>'+
    '<input class="fi" id="sdnostock-comment" value="'+escVal(l.store_response_comment)+'" placeholder="напр. SAP отказва движението - наличност 0">'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'sdnostock-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button data-lid="'+lineId+'" onclick="sdSetStoreResponse(this.dataset.lid,\'no_stock\',document.getElementById(\'sdnostock-comment\').value)" style="border:none;background:#dc2626;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
/* Записва отговора на магазина. status НЕ се пипа - редът остава 'new', докато
   складът не приеме стоката обратно. Коментарът е на "няма наличност": при
   "пуснато в SAP" не се трие (остава за история), просто не се показва. */
/* ══ Номер на заявката ZSTR (25.11.2026, razliki-dovarshvane) ══
   Излишък + return: обектът отговаря „📝 ЗАЯВКАТА Е ПУСНАТА“ (sap_done) САМО
   с номер на заявката → zstr_number в същия PATCH. Липса („📄 ИЗПИСАНО В
   SAP“), без/друга категория и „няма наличност“ — без поле. Всяко друго
   записване на отговора на обекта, „✅ Наличността е оправена“ и смяна на
   отговора на склада, която нулира отговора на обекта → zstr_number = null.
   Заварените sap_done без номер — просто без номер. НЕ е return_order_number
   (поръчката за връщане към доставчик). */
function sdNeedsZstr(l, rep){
  return sdRespCat(l, rep) === 'excess';
}
function sdZstrText(l){
  var n = l ? String(l.zstr_number || '').trim() : '';
  return n ? '· заявка № ' + n : '';
}
function openStoreZstrModal(lineId){
  var l = sdData.find(function(x){return String(x.id)===String(lineId);});
  if(!l || sdLineToCO(l)) return;
  var existing = document.getElementById('sdzstr-ov'); if(existing) existing.remove();
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdzstr-ov"><div class="bmod" style="width:380px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">'+sdStoreBtnLabel(l, null, 'sap_done')+'</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:14px;">'+esc(l.material_code||'')+' · '+esc(l.material_name||'')+'</div>'+
    '<label class="fl">Номер на заявката *</label>'+
    '<input class="fi" id="sdzstr-number" value="'+escVal(l.zstr_number)+'" placeholder="номерът на ZSTR тип 4 от SAP">'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'sdzstr-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button id="sdzstr-save" data-lid="'+l.id+'" onclick="sdSetStoreResponse(this.dataset.lid,\'sap_done\',null,document.getElementById(\'sdzstr-number\').value)" style="border:none;background:#7c3aed;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
function sdSetStoreResponse(lineId,val,comment,zstr){
  var line = sdData.find(function(x){return String(x.id)===String(lineId);});
  if(!line || sdLineToCO(line)) return;
  var zRep = diffReports.find(function(x){return x.id===line.report_id;}) || null;
  var zNum = null;
  if(val==='sap_done' && sdNeedsZstr(line, zRep)){
    zNum = String(zstr==null?'':zstr).trim();
    if(!zNum){
      toast('Впиши номера на заявката','#dc2626');
      var zEl = document.getElementById('sdzstr-number'); if(zEl) zEl.focus();
      return;
    }
  }
  sdKeepScroll(line.report_id);
  return razlikiApi('line_store_response',{id:line.id, value:val, comment:val==='no_stock'?String(comment||''):undefined, zstr:zNum||undefined}).then(function(res){
    if(!res.ok){razlikiFail('Грешка при запис', res);return;}
    Object.assign(line, res.data.row || {});
    var ov=document.getElementById('sdnostock-ov'); if(ov) ov.remove();
    var zov=document.getElementById('sdzstr-ov'); if(zov) zov.remove();
    toast('✅ Записано');
    var rep = diffReports.find(function(x){return x.id===line.report_id;}) || {};
    sdMarkDiffTask(line.store_name||rep.store_name);
    var art = line.material_name||'';
    /* Липса / излишък (етап 6б) — заглавието е надписът на отговора по
       категория; без/друга категория — старите заглавия. */
    var srCat = sdRespCat(line, rep.id!=null?rep:null);
    var srTitle = srCat ? sdStoreResponseLabelFor(line, rep, val).replace(/^(\S+)\s+/, '$1 Разлика: ') : null;
    if(val==='sap_done') sdNotifyInterstore(rep.counterpart, srTitle || '📄 Разлика: пуснато в SAP', (rep.store_name||'')+': '+art+(sdZstrText(line)?' '+sdZstrText(line):'')+' — приемете обратно');
    else if(val==='no_stock') sdNotifyInterstore(rep.counterpart, srTitle || '⛔ Разлика: няма наличност в логистика', (rep.store_name||'')+': '+art);
    loadStockDiff();
  });
}
function openWarehouseResponseModal(lineId,val){
  var l = sdData.find(function(x){return String(x.id)===String(lineId);});
  if(!l)return;
  /* От „Няма наличност“ (02.12.2026): полето е празно — досегашният коментар
     остава отгоре, а историята се дописва при запис (sdSendBackComment). */
  var fromNs = val==='send_back' && sdCanSendBackFromNoStock(l, diffReports.find(function(x){ return x.id===l.report_id; }) || null);
  var existing = document.getElementById('whr-ov'); if(existing) existing.remove();
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="whr-ov"><div class="bmod" style="width:380px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">'+sdWhResponseLabel(l, null, val)+'</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:14px;">'+esc(l.material_name||'')+'</div>'+
    (val==='send_back'?'<div style="font-size:12px;color:#1e293b;margin-bottom:12px;">Обектът изписва количеството към склада по документ (без физическо връщане) и вписва номера му.</div>':'')+
    '<label class="fl">Коментар към магазина (по избор)</label>'+
    '<input class="fi" id="whr-comment" value="'+(fromNs?'':escVal(l.warehouse_comment))+'" placeholder="напр. Ще стигне до вторник с редовния курс">'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'whr-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button data-lid="'+lineId+'" data-val="'+val+'" onclick="submitWarehouseResponse(this.dataset.lid,this.dataset.val)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
/* Кой отговор на магазина върви с кой отговор на склада. will_send няма
   съвместим отговор - още нищо не е тръгнало. */
function sdStoreResponseCompatible(wr, sr){
  if(wr==='sent') return sr==='accepted';
  if(wr==='return') return sr==='sap_done' || sr==='no_stock';
  if(wr==='sent_sap') return sr==='sap_accepted';
  if(wr==='send_back') return sr==='sent_back';
  return false;
}
function submitWarehouseResponse(lineId,val){
  var commentEl = document.getElementById('whr-comment');
  var whLine = sdData.find(function(x){return String(x.id)===String(lineId);});
  if(whLine && sdLineToCO(whLine)) return;
  var whRep0 = whLine ? (diffReports.find(function(x){return x.id===whLine.report_id;}) || null) : null;
  /* „↩️ Върнете към склада“ — само при излишък (02.12.2026). */
  if(val==='send_back' && (!whLine || sdRespCat(whLine, whRep0)!=='excess')) return;
  sdKeepScroll(whLine?whLine.report_id:null);
  /* Записът — на сървъра (rzWhResponsePatch, копие 1:1 на досегашния): историята
     при „от Няма наличност“ (sdSendBackComment), нулирането на несъвместимия
     отговор на магазина (sdStoreResponseCompatible) и на номера на документа
     „изписано към склада“. Приключени и „получено междувременно“ не се пипат. */
  return razlikiApi('line_wh_response',{id:lineId, value:val, comment:commentEl?commentEl.value:''}).then(function(res){
    if(!res.ok){razlikiFail('Грешка при запис', res);return;}
    if(whLine) Object.assign(whLine, res.data.row || {});
    var el=document.getElementById('whr-ov'); if(el)el.remove();
    toast('✅ Отговорът е запазен!');
    /* И "Ще се изпрати" е отговор - магазинът научава и за него. */
    var whRep = (whLine && diffReports.find(function(x){return x.id===whLine.report_id;})) || {};
    sdNotifyInterstore(whRep.store_name, '📦 Разлика: отговор от склада',
      (whRep.counterpart||'')+': '+sdWhResponseLabel(whLine, whRep.id!=null?whRep:null, val)+' · '+((whLine&&whLine.material_name)||''));
    loadStockDiff();
  });
}
/* Автоматично създава запис в "За връщане" (source='diff'), когато разлика бъде
   решена като "Връщане" - проверява за вече съществуващ, за да не дублира
   при евентуална повторна корекция (напр. Връщане -> Липса -> пак Връщане). */
/* ══ Смяна на решението от "Връщане" -> синхрон със "За връщане" ══
   autoCreateReturnFromDiff създава ред в stock_returns (source='diff',
   diff_line_id) при "Връщане". Смени ли се решението, редът оставаше да виси и
   магазинът виждаше "Взета" с товарителница за стока, която е заприходил.

   Два хода, защото отказът трябва да е ПРЕДИ записа, а изтриването - СЛЕД него:
     sdSyncReturnOnTypeChange - преди PATCH-а: чете връщанията по реда. Ако
       редът ДОСЕГА е бил "Връщане" и има взето/приключено връщане -> отказ
       (стоката реално е върната, смяната е грешка). Иначе връща id-тата на
       невзетите за изтриване.
     sdDropPendingReturns - след успешния PATCH: трие ги. Провал -> типът
       остава сменен, редът получава ⚠ (sdReturnSyncFail), а съобщението се
       връща на извикващия, за да излезе ПОСЛЕДНО (toast() е един елемент).
   Отказът е само при смяна ОТ "Връщане": ред, който вече не е бил такъв, но
   има заварено взето връщане, не бива да блокира всяка следваща редакция. */
var sdReturnSyncFail = {};
function sdSyncReturnOnTypeChange(line, newType, cb){
  if(!line || !line.id || newType==='return'){ cb({blocked:false, ids:[]}); return; }
  sbGet('stock_returns','select=id,status&diff_line_id=eq.'+line.id+'&source=eq.diff').then(function(rows){
    rows = Array.isArray(rows) ? rows : [];
    var done = rows.filter(function(r){ return r.status==='taken' || r.status==='completed'; });
    if(done.length && line.type==='return'){
      toast('Връщането вече е изпълнено — решението не може да се смени','#dc2626');
      cb({blocked:true, ids:[]});
      return;
    }
    cb({blocked:false, ids: rows.filter(function(r){ return done.indexOf(r)<0; }).map(function(r){ return r.id; })});
  });
}
/* cb(null) при успех или нищо за триене; cb(съобщение) при провал. Филтърът
   по статус се повтаря в самата заявка: връщане, взето между проверката и
   изтриването, не се трие. */
function sdDropPendingReturns(line, ids, cb){
  if(!ids || !ids.length){ delete sdReturnSyncFail[line.id]; cb(null); return; }
  sbDelete('stock_returns','id=in.('+ids.join(',')+')&source=eq.diff&status=not.in.(taken,completed)').then(function(res){
    if(!res.ok){
      sdReturnSyncFail[line.id] = true;
      cb('Решението е сменено, но записът в „За връщане" НЕ е изтрит: '+sbErrMsg(res));
      return;
    }
    delete sdReturnSyncFail[line.id];
    cb(null);
  });
}
function sdReturnSyncMark(l){
  if(!l || !sdReturnSyncFail[l.id]) return '';
  return ' <span data-return-sync-fail="1" title="Решението е сменено, но записът в „За връщане" не е изтрит — запиши решението отново" '+
    'style="background:#fef2f2;color:#dc2626;border:1px solid #fecaca;border-radius:10px;padding:1px 6px;font-size:10px;font-weight:700;white-space:nowrap;">⚠ „За връщане" не е изтрито</span>';
}
/* Провал НЕ се поглъща (02.10.2026; CLAUDE.md т.13): Цвети спира ръчния файл
   „По разлики" и разчита само на този път. Провал (вкл. отказ на сървъра) ->
   червен toast с причината и cb(съобщение); редът получава „⚠️ Няма в За
   връщане" (sdReturnMissingMark) с бутон за нов опит. Успех или вече
   съществуващ запис -> cb(null).
   Р3а (17.12.2026, razliki-r3): записът — през razliki-api (line_return_add).
   Сървърът чете реда от базата и сам сглобява реда в „За връщане“ (rzReturnRow
   = досегашното тяло, вкл. следата на обекта по srConfirmedActor); оттук
   отива само id-то. Пътищата: „↩️ Добави в За връщане“ и записът на ред тип
   „Връщане“ от модала (submitSD). Решението по ред (resolveDiffLine) вече не
   минава оттук — там редът в „За връщане“ е в същата транзакция. */
var SD_RETURN_CREATE_FAIL = 'Редът е решен като Връщане, но НЕ е добавен в „За връщане" — опитай пак';
function autoCreateReturnFromDiff(line,cb){
  return razlikiApi('line_return_add',{id:line.id}).then(function(res){
    if(res && res.busy){ cb(null); return; }
    if(!res || !res.ok){
      if(sdReturnLinked) delete sdReturnLinked[line.id];
      var m = res && res.data && res.data.message;
      try{ console.error('autoCreateReturnFromDiff '+line.id+': '+(m||'грешка')); }catch(e){}
      var msg = SD_RETURN_CREATE_FAIL+(m ? ': '+m : '');
      toast(msg,'#dc2626');
      cb(msg);
      return;
    }
    if(sdReturnLinked) sdReturnLinked[line.id]=true;
    cb(null);
  });
}
/* Кои редове тип „Връщане" ИМАТ запис в „За връщане" - по ДАННИТЕ, не по флаг
   в паметта: така маркерът хваща и редовете отпреди тази промяна (към
   02.10.2026 - 4 реда от Раднево, 05-19.08.2026). null = не е известно
   (заявката е паднала) - тогава маркер не се показва, за да не лъже. */
var sdReturnLinked = null;
var SD_RETURN_LINK_BATCH = 100;
function sdLoadReturnLinks(){
  var ids = sdData.filter(function(l){ return l.type==='return'; }).map(function(l){ return l.id; });
  if(!ids.length){ sdReturnLinked = {}; return Promise.resolve(); }
  var parts=[];
  for(var i=0;i<ids.length;i+=SD_RETURN_LINK_BATCH) parts.push(ids.slice(i,i+SD_RETURN_LINK_BATCH));
  return Promise.all(parts.map(function(p){
    return sbGetOk('stock_returns','select=diff_line_id&diff_line_id=in.('+p.join(',')+')');
  })).then(function(res){
    var bad = res.filter(function(x){ return !x.ok; })[0];
    if(bad){ sdReturnLinked = null; try{ console.error('sdLoadReturnLinks: '+bad.error); }catch(e){} return; }
    var m = {};
    res.forEach(function(x){ x.rows.forEach(function(r){ if(r.diff_line_id) m[r.diff_line_id]=true; }); });
    sdReturnLinked = m;
  });
}
/* ВРЪЩАНЕТО СЕ ОТБЕЛЯЗВА НА ЕДНО МЯСТО (решение на Тенчо 26.11.2026 по
   предложение на склад Раднево): обектът отмята „✅ Взета" в „За връщане →
   По разлики", а тригерът razliki_return_sync в базата отбелязва реда тук.
   Само за ОБЕКТА (sdStoreHintsOn) и само при ПРОЧЕТЕНА връзка: ред без запис
   в „За връщане" пази „✅ Върната" (иначе няма как да се приключи), а при
   паднала заявка (sdReturnLinked null) старият бутон остава — контрол не се
   крие заради грешка; грешката вече е в console.error от sdLoadReturnLinks.
   Офисът — без промяна. */
function sdReturnMarkElsewhere(l){
  return !!l && l.type==='return' && sdStoreHintsOn() && !!sdReturnLinked && !!sdReturnLinked[l.id];
}
/* Бутонът-връзка: „За връщане", под-таб „По разлики", търсене по SAP кода.
   Филтрите се чистят, за да е редът видим в какъвто и статус да е. И двата
   таба четат данните наново при showModule — след „✅ Взета" там Разлики
   показват новия статус при следващото отваряне. */
function sdOpenReturnFor(id){
  var l = sdData.find(function(x){ return String(x.id)===String(id); });
  if(!l) return;
  srTab = 'diff'; srEditId = null; srStoreFilter = ''; srSupplierFilter = ''; srFilter = 'all';
  srSearch = String(l.material_code == null ? '' : l.material_code).trim();
  if(typeof showModule === 'function') showModule('stock-returns');
}
/* Отбелязан от синхрона: completed_by започва с „За връщане" (тригерът пише
   'За връщане', изравняването — 'За връщане (изравняване 26.11)'). */
function sdReturnSyncedHtml(r){
  if(!r || r.type!=='return' || !sdIsTaken(r)) return '';
  if(String(r.completed_by||'').indexOf('За връщане')!==0) return '';
  return '<div data-return-synced="1" style="margin-top:3px;font-size:10.5px;color:#16a34a;font-weight:600;white-space:nowrap;">✓ Върната'+
    (r.completed_at ? ' '+sdFmtDayMonth(r.completed_at) : '')+' · от „За връщане“</div>';
}
function sdReturnMissing(l){
  return !!l && l.type==='return' && !!sdReturnLinked && !sdReturnLinked[l.id];
}
function sdReturnMissingMark(l){
  if(!sdReturnMissing(l)) return '';
  return ' <span data-return-missing="1" title="Редът е решен като Връщане, но в „За връщане" няма запис" '+
    'style="background:#fef2f2;color:#dc2626;border:1px solid #fecaca;border-radius:10px;padding:1px 6px;font-size:10px;font-weight:700;white-space:nowrap;">⚠️ Няма в За връщане</span>'+
    (canReviewDiff()
      ? ' <button data-id="'+l.id+'" onclick="sdAddMissingReturn(this.dataset.id)" style="border:1px solid #ddd6fe;background:#f5f3ff;color:#7c3aed;border-radius:5px;padding:1px 7px;font-size:10.5px;font-weight:600;cursor:pointer;white-space:nowrap;">↩️ Добави в За връщане</button>'
      : '');
}
/* Бутонът „↩️ Добави в За връщане". Двоен клик не дублира: докато първият
   опит тече, вторият се игнорира; после самата функция проверява diff_line_id. */
var sdReturnAdding = {};
function sdAddMissingReturn(id){
  if(!canReviewDiff()){ toast('Само Контролингът/admin добавят в „За връщане"','#dc2626'); return; }
  var line = sdData.find(function(x){ return String(x.id)===String(id); });
  if(!line || line.type!=='return' || sdReturnAdding[line.id]) return;
  sdReturnAdding[line.id] = true;
  autoCreateReturnFromDiff(line, function(err){
    delete sdReturnAdding[line.id];
    if(!err) toast('✅ Добавено в „За връщане"');
    renderStockDiff();
  });
}
/* Празно ли е количествено поле - null, undefined или само интервали.
   PostgREST връща числата като низове, а модалът пише '' за изчистено поле. */
function sdBlankQty(v){ return v===null||v===undefined||String(v).trim()===''; }
/* Реалното количество при решение "Липса"/"Връщане".
   База е quantity_supplier_doc (количеството по документа на доставчика), а при
   празна база се пада на quantity - при част от старите редове доставчиковото
   количество изобщо не е попълвано, а само общото. Липса = документ - получено;
   Връщане = получено - документ. PostgREST връща числата като низове, затова
   parseFloat. Резултат 0 или отрицателен значи, че редът не е това, за което е
   решен (или е грешно попълнен) - тогава връщаме null и количеството не се пипа.
   Закръгляме до 3 знака, колкото е step-ът на полетата: 0.3-0.1 в двоична
   плаваща запетая дава 0.19999999999999998 и точно това би отишло в базата. */
function diffResolvedQty(line,type){
  if(!line) return null;
  if(type!=='missing'&&type!=='return') return null;
  var baseRaw = sdBlankQty(line.quantity_supplier_doc) ? line.quantity : line.quantity_supplier_doc;
  if(sdBlankQty(baseRaw)||sdBlankQty(line.quantity_received)) return null;
  var base=parseFloat(baseRaw), rec=parseFloat(line.quantity_received);
  if(isNaN(base)||isNaN(rec)) return null;
  var q = (type==='missing') ? (base-rec) : (rec-base);
  q = Math.round(q*1000)/1000;
  return q>0 ? q : null;
}
/* Р3а (17.12.2026, razliki-r3): записът — през razliki-api (line_resolve).
   Сървърът проверява правото (canReviewDiff + типа по посоката), смята
   количеството (diffResolvedQty) и кой / кога, и в ЕДНА транзакция (rpc
   razliki_line_resolve) пише реда, „За връщане“ (при „Връщане“ — нов ред, ако
   няма; при смяна от „Връщане“ — трие чакащите, а при изпълнено връщане
   отказва 409) и бланката (всички редове с тип → прегледана). Решение 1 на
   Тенчо 17.12 / правило 13: провал → НИЩО не е записано и червен тост с
   причината, вместо „решено, но не е в За връщане“. */
function resolveDiffLine(id,type){
  if(!canReviewDiff()){toast('Нямаш права за това действие','#dc2626');return;}
  var line=sdData.find(function(x){return String(x.id)===String(id);});
  if(!line)return;
  /* Номер на документ в количеството: решение върху такъв ред пише глупост -
     Липса = 180486328 - получено отива в stock_differences, а при Връщане и в
     „За връщане". Нищо не се записва, докато количеството не се поправи
     (същата проверка и на сървъра — rzResolvePatch). */
  if(diffQtyLooksLikeDocNum(line.quantity)||diffQtyLooksLikeDocNum(line.quantity_received)){
    toast('Количеството прилича на номер на документ — коригирай го през ✏️ преди решение','#dc2626');
    return;
  }
  /* Котва към бланката, по която се работи - след пре-рендирането оставаме на
     нея, вместо да ни връща най-отгоре на списъка. */
  sdKeepScroll(line.report_id);
  /* Липса/Връщане без автоматично количество — само предупреждението за
     човека; самото количество смята сървърът (същата формула). Двата случая
     изглеждат еднакво в кода, но за човека са различни: единият е
     непопълнена бланка, другият — бланка, по която просто няма разлика. */
  var qtyWarn='';
  if((type==='missing'||type==='return') && diffResolvedQty(line,type)===null){
    /* „Връщане“ при получено < документа (вкл. „Дошло 0“, 17.12): излишък няма —
       не е „няма разлика“. Базата е същата като в diffResolvedQty. */
    var wBase = sdBlankQty(line.quantity_supplier_doc) ? line.quantity : line.quantity_supplier_doc;
    var wLess = type==='return' && !sdBlankQty(line.quantity_received) && !sdBlankQty(wBase) &&
      parseFloat(line.quantity_received) < parseFloat(wBase);
    qtyWarn = sdBlankQty(line.quantity_received)
      ? '⚠️ Реално получено не е попълнено — количеството остава по документ'
      : wLess
        ? '⚠️ Получено е по-малко от документа — няма излишък за връщане; количеството остава по документ.'
        : '⚠️ По данни няма разлика (получено = по документ) — количеството остава по документ';
  }
  return razlikiApi('line_resolve',{id:line.id, type:type}).then(function(res){
    if(!res.ok){ razlikiFail('Грешка при запис', res); if(res.status===409||res.status===404) loadStockDiff(); return; }
    Object.assign(line, res.data.row || {});
    if(type==='return' && sdReturnLinked) sdReturnLinked[line.id]=true;
    /* Едно съобщение, не две: toast() презаписва един и същ елемент. */
    var msg = res.data.report_closed ? '✅ Решено — бланката е напълно прегледана!' : '✅ Записано!';
    toast(qtyWarn ? msg+' '+qtyWarn : msg, qtyWarn ? '#d97706' : null);
    loadStockDiff();
  });
}

function setSDFilter(f) { sdFilter=f; renderStockDiff(); }
/* Чипът „Приключени" съществува само при тип „Връщане"/„Липса" - при смяна на
   типа оставен филтър 'completed' би скрил всичко без видим чип, който да го махне. */
function setSDTypeFilter(f) { sdTypeFilter=f; if(!sdTypeHasCompleted(f) && sdFilter==='completed') sdFilter='all'; renderStockDiff(); }
/* Смяната на посока нулира филтъра по магазин - магазините в двата таба са
   различни набори и запазен чип от другия таб би дал празен екран. */
function setSDDirTab(t) { sdDirTab=t; sdStoreFilter=''; sdOnlyWaiting=false; sdOnlyCOTurn=false; sdWhChip=''; renderStockDiff(); }
function setSDStoreFilter(s) { sdStoreFilter=s||''; renderStockDiff(); }
function sdClearFilters(){ sdStoreFilter=''; sdSearch=''; renderStockDiff(); }
/* Пре-рендира при търсене, но запазва фокуса/позицията на курсора в полето -
   иначе всяко натискане на клавиш би "изритвало" потребителя от полето. */
function setSDSearch(val){
  sdSearch=val;
  var hadFocus = document.activeElement && document.activeElement.id==='sd-search-input';
  var cursorPos = hadFocus ? document.activeElement.selectionStart : null;
  renderStockDiff();
  if(hadFocus){
    var el=document.getElementById('sd-search-input');
    if(el){ el.focus(); if(cursorPos!=null) el.setSelectionRange(cursorPos,cursorPos); }
  }
}

/* Превключва статус "Издадено кредитно известие" - релевантно само за тип "Липса" */
function sdToggleCreditNote(id){
  if(isLogisticsWarehouseUser()){ toast('Нямаш права за това действие','#dc2626'); return; }
  var line=sdData.find(function(x){return String(x.id)===String(id);});
  if(!line)return;
  if(sdStoreLockedMissing(line)){ toast('Липсите се изписват от Контролинга','#dc2626'); return; }
  var newVal=!line.credit_note_issued;
  /* Р3а (17.12.2026): през razliki-api (line_credit_note) с ТОЧНАТА стойност,
     която човекът е видял — двоен клик не превключва два пъти. */
  return razlikiApi('line_credit_note',{id:line.id, value:newVal}).then(function(res){
    if(!res.ok){razlikiFail('Грешка при запис', res);return;}
    line.credit_note_issued=newVal;
    toast(newVal?'✅ Маркирано като издадено':'Маркирано като неиздадено');
    renderStockDiff();
  });
}
/* Бутонът за отметка в таблицата и въпросът в sdMarkTaken — от ЕДНО място,
   за да не пита „ВЗЕТА?“ след клик на „📥 Заприходена“ (03.12.2026). */
var SD_MARK_TAKEN_WORDS = {
  'return':       ['✅', 'Върната'],
  'missing':      ['✅', 'Изписана'],
  'writein':      ['📥', 'Заприходена'],
  'not_invoiced': ['🧾', 'Приключена']
};
function sdMarkTakenWord(type){ return SD_MARK_TAKEN_WORDS[type] || ['✅', 'Приета']; }
function sdMarkTakenLabel(type){ var w = sdMarkTakenWord(type); return w[0] + ' ' + w[1]; }
function sdMarkTakenQuestion(type){ return 'Маркирай стоката като ' + sdMarkTakenWord(type)[1].toLowerCase() + '?'; }
/* Бутонът в „Решени редове“ — ЕДНО правило за рендера и за сървъра
   (rzCanMarkTaken в razliki-api, там и обхватът и „ред с тип“). */
/* „Между обекти“ — без него (МО1в, 17.12): там редът се затваря през bs_*
   (sdBsCellHtml), а line_mark_taken сървърът отказва (ред без тип, 403). */
function sdCanMarkTaken(r){
  return !!r && canEditSD(r) && sdRowAwaitsMark(r) && !sdStoreLockedMissing(r) && !sdReturnMarkElsewhere(r) && sdLineDirection(r) !== SD_BS;
}
function sdMarkTaken(id) {
  var line=sdData.find(function(x){return String(x.id)===String(id);});
  if (sdStoreLockedMissing(line)) { toast('Липсите се изписват от Контролинга','#dc2626'); return; }
  if (sdReturnMarkElsewhere(line)) { toast('Отбележете връщането във „За връщане → По разлики“ — редът тук се обновява сам','#d97706'); return; }
  if (!confirm(sdMarkTakenQuestion(line && line.type))) return;
  return razlikiApi('line_mark_taken',{id:id}).then(function(r){
    if(!r.ok){razlikiFail('Грешка', r);return;}
    toast('✅ Маркирана като '+sdMarkTakenWord(line && line.type)[1].toLowerCase()+'!'); loadStockDiff();
  });
}

/* ── Край на междускладовия поток: потвърждение от отсрещната страна ──
   Доставковата разлика свършва с решение на Цвети (resolveDiffLine), която
   пише reviewed=true на бланката. За междускладов трансфер такова решение
   няма - затова досега всичките 24 бланки стояха reviewed=false завинаги,
   макар складът да беше отговорил по 16 от тях. Тук потвърждава страната,
   която РЕАЛНО е получила стоката: магазинът при "Изпратено", складът при
   "Обратно движение". Схемата не се пипа - ползват се status='received',
   completed_by и completed_at, същите колони като при sdMarkTaken. */
function sdConfirmInterstore(lineId, as){
  var line = sdData.find(function(x){return String(x.id)===String(lineId);});
  if(!line || sdLineToCO(line)) return;
  if(!confirm('Потвърди, че стоката е получена и заприходена?')) return;
  /* Котва към бланката - иначе пре-рендирането връща потребителя най-отгоре. */
  sdKeepScroll(line.report_id);
  /* ✅ ПРИЕТО на магазина е и неговият отговор по реда (store_response);
     "Прието обратно" на склада НЕ пише store_response - там отговорът вече е
     sap_done. Редът и (при последен отворен ред) бланката — в една
     транзакция на сървъра (rpc razliki_line_receive). */
  var asStore = (as==='store' || as==='store_sap');
  return razlikiApi('line_confirm',{id:line.id, as:as}).then(function(res){
    if(!res.ok){razlikiFail('Грешка при запис', res);return;}
    Object.assign(line, res.data.row || {});
    var cRep = diffReports.find(function(x){return x.id===line.report_id;}) || {};
    if(asStore) sdMarkDiffTask(line.store_name||cRep.store_name);
    if(as==='store') sdNotifyInterstore(cRep.counterpart, '✅ Разлика: прието в '+(cRep.store_name||''), line.material_name||'');
    else if(as==='store_sap') sdNotifyInterstore(cRep.counterpart, '📄 Разлика: прието в SAP в '+(cRep.store_name||''), line.material_name||'');
    else if(as==='warehouse') sdNotifyInterstore(cRep.store_name, '📬 Разлика: прието обратно в '+(cRep.counterpart||''), line.material_name||'');
    toast(res.data.report_closed ? '✅ Бланката е приключена' : '✅ Записано');
    loadStockDiff();
  });
}

/* D22 ✕ на ред (офисът). Р3б (18.12.2026, razliki-r3b): записът — през
   razliki-api (line_delete, rpc razliki_line_delete): правото (canReviewDiff),
   отказът при размяна / взето връщане (409) и чакащото връщане на реда — в
   ЕДНА транзакция там. Файловете на реда се трият от Storage СЛЕД успеха —
   само адресите, които сървърът върне (не стоят другаде). */
function sdDelete(id) {
  if (!canReviewDiff()) { toast('Нямаш права за това действие','#dc2626'); return; }
  if (!confirm('Изтрий записа?')) return;
  return razlikiApi('line_delete', {id: id}).then(function(res){
    if(!res.ok){
      if(res.busy) return;
      if(res.status===404){ toast('Нямаше какво да се изтрие — списъкът е опреснен','#64748b'); loadStockDiff(); return; }
      razlikiFail('⚠️ Записът НЕ беше изтрит', res);
      loadStockDiff(); return;
    }
    return sdDeleteStorageFiles(res.data.files || []).then(function(failedFiles){
      var tail = failedFiles
        ? ' — '+(failedFiles===1 ? '1 файл не беше изтрит' : failedFiles+' файла не бяха изтрити')
        : '';
      toast('✓ Изтрит'+(res.data.report_closed ? ' — бланката е приключена' : '')+tail, failedFiles ? '#d97706' : '#16a34a');
      loadStockDiff();
    });
  });
}

/* ── ОБЕКТЪТ ТРИЕ СВОЙ РЕД ОТ НОВОПОДАДЕНА БЛАНКА ── (среща 12.11.2026)
   Същото условие като ✏️ (canEditSD, без тип, собствен обект) и допълнително:
   никой още не е пипнал реда — без отговор на склада и на обекта, статус
   'new', без размяна. При доставчик с вече тръгнало писмо (email_sent_at)
   редът НЕ се трие: доставчикът го има в писмото. Снимките на бланката
   (differences_reports.photos) не се пипат. */
/* Действал ли е някой друг по реда — офисът (Цвети / счетоводител / ЦО) или
   складът. Полетата са всичко, което тези роли пишат по реда, без
   type/status (проверяват се отделно) (Пирдоп, 16.11.2026: ред с коментар на
   контролера имаше 🗑):
     resolution_comment  — коментар на контролера (submitSD, 💬)
     resolved_by/_at     — решение по реда (resolveDiffLine, submitSD); остава
                           и когато типът е върнат на празно
     credit_note_issued  — кредитно (sdToggleCreditNote)
     return_order_number — поръчка за връщане (submitSD, само canReviewDiff)
     warehouse_comment   — коментар на склада (submitWarehouseResponse)
     swap_id             — размяна (освен sdSwapsForLine — и по самия ред) */
function sdLineTouchedByOthers(l){
  if(!l) return false;
  if(String(l.resolution_comment||'').trim()) return true;
  if(l.resolved_by || l.resolved_at) return true;
  if(l.credit_note_issued) return true;
  if(String(l.return_order_number||'').trim()) return true;
  if(String(l.warehouse_comment||'').trim()) return true;
  if(l.swap_id) return true;
  return false;
}
/* Подателите от ОБЕКТА (решение на Тенчо 22.11.2026, писмо на Миглена 20.11 —
   Управител Петрич виждаше 🗑 на бланка, подадена от ЦО): обектът трие само
   бланка / ред, подадени от потребител на същия обект. submitted_by /
   created_by е display_name (или имейл, ако няма име) — sdActor. Списъкът
   се чете веднъж при зареждане, само за потребител на обект, по store_name
   (вкл. неактивните — подател, който вече го няма, пак е от обекта).
   Непрочетен списък → без бутон. */
var sdStoreSubmitters = { store: null, names: null };
/* Потребител на ОБЕКТ — този, за когото се чете списъкът с подателите. */
function sdIsStoreViewer(){
  return !!(currentUser && currentUser.store_name) && !isGlobal() && !isLogisticsWarehouseUser() && !isCentralOfficeUser() && !sdIsCOViewer();
}
function sdLoadStoreSubmitters(){
  var st = currentUser && currentUser.store_name;
  if(!sdIsStoreViewer()){
    sdStoreSubmitters = { store: null, names: null };
    return Promise.resolve();
  }
  return sbGetOk('users', 'select=display_name,email,store_name&store_name=eq.' + encodeURIComponent(st)).then(function(res){
    if(!res.ok){ sdStoreSubmitters = { store: st, names: null }; return; }
    var names = {};
    res.rows.forEach(function(u){
      if(!u || u.store_name !== st) return;
      if(u.display_name) names[String(u.display_name)] = 1;
      if(u.email) names[String(u.email)] = 1;
    });
    sdStoreSubmitters = { store: st, names: names };
  }).catch(function(){ sdStoreSubmitters = { store: st, names: null }; });
}
function sdIsStoreSubmitter(name, store){
  var s = sdStoreSubmitters;
  if(!s || !s.names || !store || s.store !== store) return false;
  var n = String(name == null ? '' : name).trim();
  return !!n && s.names[n] === 1;
}
/* ✏️ „Коригирай количество/SAP код“ (решение на Тенчо 23.11.2026, проверка
   на живо: Управител Петрич виждаше ✏️ на бланката на Миглена) — същото
   правило като 🗑: обектът коригира само ред на бланка, подадена от
   потребител на същия обект (sdIsStoreSubmitter по rep.submitted_by).
   Офисът, складът и ЦО — без промяна. */
function sdStoreMayCorrect(rep){
  if(!sdIsStoreViewer()) return true;
  return !!rep && sdIsStoreSubmitter(rep.submitted_by, rep.store_name);
}
function sdCanStoreDeleteLine(l, rep){
  if(!l || !rep || !currentUser) return false;
  if(!(canEditSD(l) && !l.type && currentUser.store_name===rep.store_name)) return false;
  if(!sdIsStoreSubmitter(l.created_by, rep.store_name)) return false;
  if(l.warehouse_response || l.store_response || l.status!=='new') return false;
  if(sdLineTouchedByOthers(l)) return false;
  if(sdSwapsForLine(l).length) return false;
  if((rep.direction||'supplier')==='supplier' && rep.email_sent_at) return false;
  /* МО1б: изпращачът вече е отговорил (= rzCanStoreDeleteLine). */
  if(sdBsStoreLocked(l, rep)) return false;
  /* Единственият ред на бланката — без 🗑 (решение А): бланка без редове би
     висяла за преглед. Проверката в sdStoreDeleteLine остава като предпазител. */
  if((sdData||[]).filter(function(x){ return x.report_id===l.report_id; }).length<=1) return false;
  return true;
}
function sdStoreDeleteLine(lineId){
  var l = sdData.find(function(x){ return String(x.id)===String(lineId); });
  var rep = l ? diffReports.find(function(x){ return x.id===l.report_id; }) : null;
  /* Последният ред не се трие оттук (решение А, Тенчо 16.11.2026): бланка без
     редове би висяла за преглед. Цялата бланка я трие само admin. 🗑 на такъв
     ред не се рисува (sdCanStoreDeleteLine); тук е предпазител — ПРЕДИ общата
     проверка, за да излезе точното съобщение. */
  if(l && sdData.filter(function(x){ return x.report_id===l.report_id; }).length<=1){ toast('Това е последният ред на бланката — за да махнете бланката, обадете се на офиса','#dc2626'); return; }
  if(!sdCanStoreDeleteLine(l, rep)){ toast('Този ред вече не може да се изтрие — списъкът е опреснен','#dc2626'); loadStockDiff(); return; }
  if(!confirm('Изтрий реда „'+(l.material_name||'')+'“ от бланката?')) return;
  sdKeepScroll(rep.id);
  return razlikiApi('line_delete_own',{id:l.id}).then(function(res){
    if(!res.ok){
      razlikiFail('⚠️ Редът НЕ беше изтрит', res);
      loadStockDiff(); return;
    }
    /* Р3б2 (18.12.2026): останалите редове са всички „Приети“ → сървърът
       затваря бланката в същата транзакция (Троян, e78b28fd…, 16.12). */
    toast(res.data.report_closed ? '✓ Редът е изтрит — бланката е приключена' : '✓ Редът е изтрит'); loadStockDiff();
  });
}

/* ── ТРИЕНЕ НА ЦЯЛА БЛАНКА ──
   Отделно право от sdDelete() на един ред: там isAdmin означава
   admin+accounting+logistics (те решават разлики), тук е САМО роля 'admin'.
   Бланката носи и файловете, и всичките си редове — това е необратимо. */
function sdCanDeleteReport(){ return !!currentUser && currentUser.role === 'admin'; }

/* Пътят вътре в bucket-а, извлечен от публичния URL. Връща '' при URL, който
   не сочи към нашия bucket — тогава файлът се брои за неизтрит, вместо да
   пратим DELETE към сглобен наслуки път. */
function sdStoragePathFromUrl(url){
  if(!url) return '';
  var marker = '/storage/v1/object/public/' + DIFF_BKT + '/';
  var s = String(url);
  var i = s.indexOf(marker);
  if(i < 0) return '';
  return s.slice(i + marker.length).split('?')[0];
}

/* Всички файлове на бланката: снимките, качени от магазина към САМАТА бланка
   (differences_reports.photos) + прикачените към отделните ѝ РЕДОВЕ
   (stock_differences.attachments). Един и същи URL може да стои и на двете
   места — затова се дедуплицира, иначе второто триене връща 404 и се брои
   като провал. */
function sdReportFileUrls(rep, lines){
  var urls = [], seen = {};
  function add(u){ if(u && !seen[u]){ seen[u] = true; urls.push(u); } }
  (Array.isArray(rep && rep.photos) ? rep.photos : []).forEach(function(p){ if(p) add(p.url); });
  (lines||[]).forEach(function(l){
    normSDAttachments(l.attachments).forEach(function(a){ if(a) add(a.url); });
  });
  return urls;
}

function sdDeleteReport(reportId){
  if(!sdCanDeleteReport()){ toast('⛔ Само администратор може да трие цяла бланка','#dc2626'); return; }
  var rep = diffReports.find(function(x){ return String(x.id)===String(reportId); });
  if(!rep){ toast('Бланката вече я няма — списъкът е опреснен','#64748b'); loadStockDiff(); return; }
  var lines = sdData.filter(function(x){ return String(x.report_id)===String(reportId); });
  var urls  = sdReportFileUrls(rep, lines);

  /* Първото потвърждение показва РЕАЛНИТЕ числа — иначе „изтрий бланката" е
     сляпо действие и никой не знае колко реда и файла отиват с нея. */
  if(!confirm('ИЗТРИВАНЕ НА ЦЯЛА БЛАНКА\n\n'+
    'Обект: '+(rep.store_name||'—')+'\n'+
    'Доставчик/насрещна страна: '+(rep.counterpart||'—')+'\n'+
    'Документ №: '+(rep.document_number||'—')+'\n'+
    (rep.direction==='interstore'&&rep.outbound_doc?'ИД №: '+rep.outbound_doc+'\n':'')+
    'Дата: '+fmtDate(rep.doc_date)+'\n'+
    'Редове: '+lines.length+'\n'+
    'Файлове: '+urls.length)) return;
  if(!confirm('Действието е НЕОБРАТИМО. Файловете също се изтриват.')) return;

  /* Р3б (18.12.2026, razliki-r3b): през razliki-api (report_delete, rpc
     razliki_report_delete_admin) — в ЕДНА транзакция: съобщението от
     счетоводството, вързано за бланката, се връща в „Отворено" (иначе остава
     „🧾 Пуснато за сторно" със счупен линк — Цветелина, 23.10.2026), чакащите
     връщания на редовете, редовете и бланката. Размяна / взето връщане → 409,
     нищо не е пипнато. Файловете — от Storage СЛЕД успеха (досега ПРЕДИ
     редовете), само адресите, които сървърът върне (не стоят другаде). */
  return razlikiApi('report_delete', {id: reportId}).then(function(res){
    if(!res.ok){
      if(res.busy) return;
      razlikiFail('⚠️ Бланката НЕ е изтрита', res);
      loadStockDiff();
      return;
    }
    sdNotes.forEach(function(n){ if(String(n.report_id) === String(reportId)){ n.status = 'open'; n.report_id = null; } });
    Object.keys(sdStornoNoteFail).forEach(function(k){ if(String(sdStornoNoteFail[k]) === String(reportId)) delete sdStornoNoteFail[k]; });
    return sdDeleteStorageFiles(res.data.files || []).then(function(failedFiles){
      var tail = failedFiles
        ? ' — '+(failedFiles===1 ? '1 файл не беше изтрит' : failedFiles+' файла не бяха изтрити')
        : '';
      toast('✓ Бланката е изтрита'+tail, failedFiles ? '#d97706' : '#16a34a');
      loadStockDiff();
    });
  });
}
/* Триене на файловете от Storage с публичния ключ (решение 9 — отделна
   точка). Провал по един файл НЕ спира нищо — файл-сирак в Storage е
   безобиден. → Promise<брой неизтрити>. Общо за D22 (sdDelete), D24 на admin
   (sdDeleteReport) и на обекта (submitSDStoreDeleteReport) — винаги СЛЕД
   успешния запис, по адресите от сървъра. */
function sdDeleteStorageFiles(urls){
  var failedFiles = 0;
  var fileJobs = (urls||[]).map(function(u){
    var p = sdStoragePathFromUrl(u);
    if(!p){
      failedFiles++;
      try{ console.error('sdDeleteReport: непознат URL, файлът НЕ беше изтрит: '+u); }catch(e){}
      return Promise.resolve();
    }
    return fetch(DIFF_SB+'/storage/v1/object/'+DIFF_BKT+'/'+p, {
      method:'DELETE',
      headers:{'Authorization':'Bearer '+DIFF_KEY}
    }).then(function(r){
      if(!r.ok){
        failedFiles++;
        try{ console.error('sdDeleteReport: файлът НЕ беше изтрит: '+p+' → HTTP '+r.status); }catch(e){}
      }
    }).catch(function(e){
      failedFiles++;
      try{ console.error('sdDeleteReport: файлът НЕ беше изтрит: '+p+' → '+((e&&e.message)||e)); }catch(e2){}
    });
  });
  return Promise.all(fileJobs).then(function(){ return failedFiles; });
}

/* ── ОБЕКТЪТ ТРИЕ ЦЯЛАТА СИ БЛАНКА ── (решение А на Тенчо, 19.11.2026;
   Кърджали, 13.11: подадена бланка, после намерена входящата). Позволено,
   докато НИКОЙ не е действал по нея. Без схема — бланката се изтрива, не се
   маркира. Без известие: по нея никой не е действал. ЕДНО правило за бутона
   и за свежата проверка точно преди триенето (sdStoreReportDeletable).
     rep    — бланката; lines — всичките ѝ редове; swaps — размените (масив,
     филтрират се по редовете); notes — storno_notes с report_id = rep.id. */
var SD_STORE_DEL_REPORT_MS = 72*3600*1000;
function sdLineUntouchedForStoreReport(l, swaps){
  if(!l) return false;
  if(l.status!=='new' || l.type) return false;
  if(l.warehouse_response || l.store_response) return false;
  /* completed_by/_at вървят със status≠'new'; тук — предпазител. */
  if(l.completed_by || l.completed_at) return false;
  if(sdLineTouchedByOthers(l)) return false;
  var id = String(l.id);
  if((swaps||[]).some(function(s){ return String(s.from_line_id)===id || String(s.to_line_id)===id; })) return false;
  return true;
}
/* forFile (25.11.2026, razliki-dovarshvane) — „✕“ на грешно качен файл:
   същото правило БЕЗ срока от 72 ч и БЕЗ условието за подател (всеки
   потребител на обекта маха файл на своя обект). */
function sdStoreReportDeletable(rep, lines, swaps, notes, forFile){
  if(!rep || !currentUser) return false;
  if(currentUser.role==='admin') return false; /* admin си има своя бутон */
  if(!canEditSD() || sdIsCOViewer()) return false;
  if(isCentralOfficeUser() || isLogisticsWarehouseUser()) return false;
  if(currentUser.store_name!==rep.store_name) return false;
  if(!forFile){
    /* Подадена от потребител на същия обект (sdIsStoreSubmitter, 22.11.2026) —
       бланка от ЦО / офис / склад обектът не трие. */
    if(!sdIsStoreSubmitter(rep.submitted_by, rep.store_name)) return false;
    /* Най-много 3 денонощия от подаването (решение на Тенчо 19.11.2026: без
       срок бутонът излизаше и на стари бланки, които само чакат склада).
       Точно 72 ч — позволено. Без created_at / невалидна дата — без бутон. */
    var subMs = rep.created_at ? Date.parse(rep.created_at) : NaN;
    if(isNaN(subMs) || Date.now() - subMs > SD_STORE_DEL_REPORT_MS) return false;
  }
  /* Сторното е само за четене за обекта (isWrongReceiptReadOnly). */
  if(rep.direction==='wrong_receipt') return false;
  if(rep.reviewed || rep.email_skipped_at) return false;
  if((rep.direction||'supplier')==='supplier' && rep.email_sent_at) return false;
  /* Съобщение от счетоводството, свързано с бланката — офисът е действал. */
  if((notes||[]).some(function(n){ return String(n.report_id)===String(rep.id); })) return false;
  /* МО1б: ред „Между обекти“, по който изпращачът е отговорил (= rzStoreReportDeletable). */
  if((lines||[]).some(function(l){ return sdBsStoreLocked(l, rep); })) return false;
  /* Бланка без редове (Троян, 16.09) — позволено. */
  return (lines||[]).every(function(l){ return canEditSD(l) && sdLineUntouchedForStoreReport(l, swaps); });
}
function sdCanStoreDeleteReport(rep){
  if(!rep) return false;
  var lines = (sdData||[]).filter(function(x){ return String(x.report_id)===String(rep.id); });
  return sdStoreReportDeletable(rep, lines, sdSwaps, sdNotes);
}
function sdStoreDeleteReport(reportId){
  var rep = diffReports.find(function(x){ return String(x.id)===String(reportId); });
  if(!rep){ toast('Бланката вече я няма — списъкът е опреснен','#64748b'); loadStockDiff(); return; }
  if(!sdCanStoreDeleteReport(rep)){ toast('Някой вече е действал по бланката — не може да се изтрие','#dc2626'); loadStockDiff(); return; }
  closeSDStoreDelModal();
  var h = '<div class="bov open" id="sdsd-ov"><div class="bmod" style="width:460px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">🗑 Изтриване на бланката</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">'+esc(rep.store_name||'')+' · '+esc(rep.counterpart||'')+
      diffDocLabelParts(rep, false).map(function(x){ return ' · '+x; }).join('')+' · '+fmtDate(rep.doc_date)+'</div>'+
    '<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:9px 12px;font-size:12.5px;color:#991b1b;">Бланката и снимките ѝ ще бъдат изтрити окончателно. Ползвайте само ако е подадена по грешка.</div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">'+
    '<button onclick="closeSDStoreDelModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button id="sdsd-go" data-rid="'+rep.id+'" onclick="submitSDStoreDeleteReport(this.dataset.rid)" style="border:none;background:#dc2626;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">🗑 Изтрий</button>'+
    '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', h);
}
function closeSDStoreDelModal(){ var el=document.getElementById('sdsd-ov'); if(el) el.remove(); }
/* Свежата проверка (sdStoreReportDeletable срещу базата точно преди
   триенето) и самото триене — редовете и бланката в ЕДНА транзакция — са на
   сървъра (razliki-api report_delete_own, Р2 16.12.2026). Файловете се трият
   от Storage СЛЕД успешния запис (сървърът връща адресите им): отказ от
   сървъра не оставя бланка без снимки. */
function submitSDStoreDeleteReport(reportId){
  var btn = document.getElementById('sdsd-go');
  if(btn){ if(btn.disabled) return; btn.disabled = true; }
  return razlikiApi('report_delete_own', {id: reportId}).then(function(res){
    closeSDStoreDelModal();
    if(!res.ok){
      razlikiFail('⚠️ Бланката НЕ е изтрита', res);
      loadStockDiff();
      return;
    }
    return sdDeleteStorageFiles(res.data.files || []).then(function(failedFiles){
      var tail = failedFiles
        ? ' — '+(failedFiles===1 ? '1 файл не беше изтрит' : failedFiles+' файла не бяха изтрити')
        : '';
      toast('✓ Бланката е изтрита'+tail, failedFiles ? '#d97706' : '#16a34a');
      loadStockDiff();
    });
  });
}

/* ── ОБЕКТЪТ МАХА ГРЕШНО КАЧЕН ФАЙЛ ── (25.11.2026, razliki-dovarshvane;
   решение на Тенчо). Снимка или стокова на бланката (differences_reports.
   photos) и файл на реда (stock_differences.attachments). „✕“ на миниатюрата
   — само докато никой не е действал по бланката: sdStoreReportDeletable с
   forFile (без 72 ч и без подател). Свежа проверка в базата точно преди
   записа. Офисът — без промяна (днешното му право).
   Задължителните файлове пазят бланката (както при подаване): последната
   стокова при доставчик без „Без документ“ и при сторно; последната снимка
   при категория със задължителни снимки (без „Без документ“) или баркод
   вместо SAP код (доставчик / сторно). Файловете на реда не са задължителни. */
var SD_FILE_KEEP_MSG = 'Първо качете верния файл, после махнете грешния';
function sdCanStoreRemoveFile(rep){
  if(!rep) return false;
  var lines = (sdData||[]).filter(function(x){ return String(x.report_id)===String(rep.id); });
  return sdStoreReportDeletable(rep, lines, sdSwaps, sdNotes, true);
}
/* true = файлът p е последният задължителен и не се маха. */
function sdReportFileRequired(rep, lines, p){
  if(!rep || !p) return false;
  var all = Array.isArray(rep.photos) ? rep.photos : [];
  var dir = rep.direction || 'supplier';
  var noDoc = dir === 'supplier' && !!rep.no_document;
  if(diffIsStokova(p)){
    var stk = all.filter(diffIsStokova).length;
    return stk <= 1 && ((dir === 'supplier' && !noDoc) || dir === 'wrong_receipt');
  }
  var pics = all.filter(function(x){ return x && !diffIsStokova(x); }).length;
  if(pics > 1) return false;
  var catNeeds = (lines||[]).some(function(l){ var m = l.difference_category ? diffCatMeta(l.difference_category) : null; return !!(m && m[3]); });
  if(catNeeds && !noDoc) return true;
  var barcode = (dir === 'supplier' || dir === 'wrong_receipt') &&
    (lines||[]).some(function(l){ return /^\d{8,}$/.test(String(l.material_code||'').trim()); });
  return barcode;
}
function sdFileXBtnHtml(kind, ownerId, url){
  return '<button type="button" class="sd-file-x" data-kind="'+kind+'" data-owner="'+esc(String(ownerId))+'" data-url="'+esc(url)+'" '+
    'onclick="openSDFileRemoveModal(this.dataset.kind,this.dataset.owner,this.dataset.url)" title="Махни грешно качения файл" '+
    'style="position:absolute;top:-6px;right:-6px;width:18px;height:18px;border:none;background:#dc2626;color:#fff;border-radius:50%;font-size:10px;line-height:18px;padding:0;cursor:pointer;">✕</button>';
}
/* Обвивка с „✕“ около миниатюра — само ако обектът може да маха. */
function sdFileWrapHtml(inner, kind, ownerId, url, can){
  if(!can || !url) return inner;
  return '<span class="sd-file-wrap" style="position:relative;display:inline-block;">'+inner+sdFileXBtnHtml(kind, ownerId, url)+'</span>';
}
/* kind: 'report' (ownerId = id на бланката) | 'line' (ownerId = id на реда). */
function sdFileFind(kind, ownerId, url){
  if(kind === 'line'){
    var l = (sdData||[]).find(function(x){ return String(x.id)===String(ownerId); });
    var rp = l ? diffReports.find(function(x){ return x.id===l.report_id; }) : null;
    var a = l ? normSDAttachments(l.attachments).find(function(x){ return x && x.url===url; }) : null;
    return { rep: rp, line: l, file: a || null };
  }
  var rep = diffReports.find(function(x){ return String(x.id)===String(ownerId); });
  var p = rep && Array.isArray(rep.photos) ? rep.photos.find(function(x){ return x && x.url===url; }) : null;
  return { rep: rep, line: null, file: p || null };
}
function closeSDFileRemoveModal(){ var el=document.getElementById('sdfx-ov'); if(el) el.remove(); }
function openSDFileRemoveModal(kind, ownerId, url){
  var f = sdFileFind(kind, ownerId, url);
  if(!f.rep || !f.file || !sdCanStoreRemoveFile(f.rep)) return;
  if(kind === 'report'){
    var lines = (sdData||[]).filter(function(x){ return String(x.report_id)===String(f.rep.id); });
    if(sdReportFileRequired(f.rep, lines, f.file)){ toast(SD_FILE_KEEP_MSG,'#dc2626'); return; }
  }
  closeSDFileRemoveModal();
  var what = kind === 'line' ? 'файла на реда' : (diffIsStokova(f.file) ? 'стоковата' : 'файла');
  var name = kind === 'line' ? (f.file.filename || 'файл') : (f.file.name || 'файл');
  var h = '<div class="bov open" id="sdfx-ov"><div class="bmod" style="width:420px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">✕ Махни '+what+'</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">'+esc(f.rep.store_name||'')+(f.line?' · '+esc(f.line.material_name||''):'')+' · '+esc(name)+'</div>'+
    '<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:9px 12px;font-size:12.5px;color:#991b1b;">Файлът ще бъде изтрит окончателно. Ползвайте само ако е качен по грешка.</div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">'+
    '<button onclick="closeSDFileRemoveModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button id="sdfx-go" data-kind="'+kind+'" data-owner="'+esc(String(ownerId))+'" data-url="'+esc(url)+'" onclick="submitSDFileRemove(this.dataset.kind,this.dataset.owner,this.dataset.url)" style="border:none;background:#dc2626;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">✕ Махни</button>'+
    '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', h);
}
/* Свежа проверка (бланката, редовете, размените, съобщенията) → PATCH на
   масива без елемента → триене на файла от Storage. Паднало триене на файла
   → жълт toast, записът в базата остава. */
function submitSDFileRemove(kind, ownerId, url){
  var btn = document.getElementById('sdfx-go');
  if(btn){ if(btn.disabled) return Promise.resolve(false); btn.disabled = true; }
  var f0 = sdFileFind(kind, ownerId, url);
  if(!f0.rep){ closeSDFileRemoveModal(); return Promise.resolve(false); }
  var rid = encodeURIComponent(f0.rep.id);
  var fresh = {};
  var stop = function(msg, col){ closeSDFileRemoveModal(); if(msg) toast(msg, col||'#dc2626'); loadStockDiff(); return false; };
  return Promise.all([
    sbGetOk('differences_reports', 'id=eq.'+rid),
    sbGetOk('stock_differences', 'report_id=eq.'+rid)
  ]).then(function(res){
    if(!res[0].ok || !res[1].ok) return { err: (!res[0].ok ? res[0] : res[1]) };
    fresh.rep = res[0].rows[0] || null;
    fresh.lines = res[1].rows;
    if(!fresh.rep) return { gone: true };
    var ids = fresh.lines.map(function(l){ return l.id; }).join(',');
    return Promise.all([
      ids ? sbGetOk('stock_diff_swaps', 'or=(from_line_id.in.('+ids+'),to_line_id.in.('+ids+'))') : Promise.resolve({ ok:true, rows:[] }),
      sbGetOk('storno_notes', 'select=id,report_id&report_id=eq.'+rid)
    ]).then(function(r2){
      if(!r2[0].ok || !r2[1].ok) return { err: (!r2[0].ok ? r2[0] : r2[1]) };
      fresh.swaps = r2[0].rows; fresh.notes = r2[1].rows;
      return {};
    });
  }).then(function(st){
    if(st.err) return stop('⚠️ Файлът НЕ е махнат — проверката не се зареди: '+sbErrMsg(st.err));
    if(st.gone) return stop('Бланката вече я няма — списъкът е опреснен','#64748b');
    if(!sdStoreReportDeletable(fresh.rep, fresh.lines, fresh.swaps, fresh.notes, true)) return stop('Някой вече е действал по бланката — файлът не може да се махне');
    var action, ownerKey, target;
    if(kind === 'line'){
      var fl = fresh.lines.find(function(x){ return String(x.id)===String(ownerId); });
      var atts = fl ? normSDAttachments(fl.attachments) : [];
      target = atts.find(function(x){ return x && x.url===url; });
      if(!target) return stop('Файлът вече го няма — списъкът е опреснен','#64748b');
      action = 'line_attachments_set'; ownerKey = fl.id;
    } else {
      var ph = Array.isArray(fresh.rep.photos) ? fresh.rep.photos : [];
      target = ph.find(function(x){ return x && x.url===url; });
      if(!target) return stop('Файлът вече го няма — списъкът е опреснен','#64748b');
      if(sdReportFileRequired(fresh.rep, fresh.lines, target)) return stop(SD_FILE_KEEP_MSG);
      action = 'report_photos_set'; ownerKey = fresh.rep.id;
    }
    /* Р1: махането от колоната — през razliki-api; сървърът препрочита и
       проверява същото правило още веднъж. */
    return razlikiApi(action, {id:ownerKey, op:'remove', url:url}).then(function(res){
      if(res.busy) return false;
      if(!res.ok){ if(btn) btn.disabled = false; razlikiFail('Грешка при запис',res); return false; }
      closeSDFileRemoveModal();
      sdKeepScroll(fresh.rep.id);
      var path = sdStoragePathFromUrl(url);
      var del = path
        ? fetch(DIFF_SB+'/storage/v1/object/'+DIFF_BKT+'/'+path, { method:'DELETE', headers:{'Authorization':'Bearer '+DIFF_KEY} })
            .then(function(r){ return !!(r && r.ok); }, function(){ return false; })
        : Promise.resolve(false);
      return del.then(function(fileOk){
        toast(fileOk ? '✓ Файлът е махнат' : '⚠️ Файлът е махнат от бланката, но не е изтрит от хранилището', fileOk ? '#16a34a' : '#d97706');
        loadStockDiff();
        return true;
      });
    });
  });
}

/* ── МОДАЛ ── */
function sdModalHtml() {
  var r = sdEditId ? (sdData.find(function(x){return x.id===sdEditId;})||{}) : {};
  var isEdit = !!sdEditId;
  var canReview = canReviewDiff();
  /* "Решено" = Цвети/admin/logistics вече е задала Тип на решение. От този
     момент нататък магазинът вече не може да пипа количество/тип - само
     статус (Невзета/Взета/Заприходена). */
  var isResolved = isEdit && !!r.type;
  /* Сторната по грешен прием е заключена за магазина ОТ САМОТО НАЧАЛО, не чак
     след решение - количествата по нея пораждат глоба и не се коригират от
     обекта, а само се проследяват. */
  var storeLocked = (isResolved || (isEdit && isWrongReceiptReadOnly(r))) && !canReview;
  var storeOpts = '<option value="">-- Избери магазин --</option>';
  var stores = assignedStores();
  if (stores) {
    stores.forEach(function(s){ storeOpts += '<option'+(r.store_name===s?' selected':'')+'>'+esc(s)+'</option>'; });
  }

  /* Помощна функция - поле, което става само за четене (не input), ако
     магазинът вече не може да го пипа. */
  function coreField(label, id, val, placeholder, type){
    /* 0 е валидна стойност за количество - val||'' (както и escVal(0)) би я
       превърнало в празно поле и после в null при запис. */
    var sv = (val===null||val===undefined)?'':String(val);
    if(storeLocked){
      return '<div><label class="fl">'+label+'</label><div class="fi" style="background:#f8fafc;color:#64748b;">'+esc(sv||'—')+'</div><input type="hidden" id="'+id+'" value="'+escVal(sv)+'"></div>';
    }
    return '<div><label class="fl">'+label+'</label><input'+(type?' type="'+type+'"':'')+(type==='number'?' step="0.01"':'')+' class="fi" id="'+id+'" value="'+escVal(sv)+'" placeholder="'+(placeholder||'')+'"></div>';
  }

  var h = '<div class="bov" id="sd-ov"><div class="bmod" style="width:540px;max-height:88vh;overflow-y:auto;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">'+
    '<div style="font-size:15px;font-weight:600;">'+(isEdit?'✏️ Редактирай':'+ Добави стока за изтегляне')+'</div>'+
    '<button onclick="closeSDModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>';

  if(storeLocked){
    h += '<div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:8px 12px;margin-bottom:12px;font-size:11.5px;color:#1e40af;">'+
      'ℹ️ Контролингът вече е взел решение по този запис — детайлите вече не могат да се променят. Можеш само да обновиш статуса по-долу.</div>';
  } else {
    h += '<div style="background:#fff3cd;border:1px solid #ffc107;border-radius:6px;padding:8px 12px;margin-bottom:12px;font-size:11px;font-weight:600;color:#856404;">'+
      '⚠️ ЗАПРИХОЖДАВАТЕ САМО АКО СТОКАТА Е ПРИ ВАС И Е В ДОБЪР ТЪРГОВСКИ ВИД!</div>';
  }

  h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">'+
    '<div><label class="fl">Магазин *</label>'+(function(){
    var myS=assignedStores();
    if(myS&&myS.length===1)return '<div class="fi" style="background:#f8fafc;font-weight:500;border:1px solid #e2e8f0;">🏪 '+esc(myS[0])+'</div><input type="hidden" id="sd-store" value="'+esc(myS[0])+'">';
    if(myS&&myS.length>1)return '<select class="fi" id="sd-store"><option value="">-- Избери --</option>'+myS.map(function(s){return '<option>'+esc(s)+'</option>';}).join('')+'</select>';
    return '<select class="fi" id="sd-store"><option value="">-- Зарежда се... --</option></select>';
  })()+'</div>'+
    coreField('Доставчик','sd-supplier',r.supplier,'напр. ТАГЕМАЛ')+
    coreField('Код на материал (SAP)','sd-mat',r.material_code,'напр. 34989')+
    coreField('Количество','sd-qty',r.quantity,'',storeLocked?'':'number')+
    '</div>'+
    /* Корекция на количествата по бланката от ЦО (Цвети, 20-21.10.2026) -
       и след решение, защото имейлът до доставчика тръгва след него. Само ред
       от ДОСТАВЧИКОВА бланка: картата, имейлът и печатът четат двете колони
       по бланка, а ред без бланка („+ Добави ръчно") няма къде да ги покаже.
       Магазинът след решение не ги вижда като полета (storeLocked). */
    ((isEdit && r.report_id && !storeLocked && sdLineDirection(r)==='supplier')
      ? (function(){ var ql=diffQtyLabels('supplier'); return '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">'+
          coreField(ql.formReal,'sd-qty-real',r.quantity_received,'','number')+
          coreField(ql.formSupDoc,'sd-qty-sup',r.quantity_supplier_doc,'','number')+
        '</div>'; })()
      : '')+

    '<label class="fl">Наименование *</label>'+
    (storeLocked
      ? '<div class="fi" style="background:#f8fafc;color:#64748b;">'+esc(r.material_name||'—')+'</div><input type="hidden" id="sd-name" value="'+escVal(r.material_name)+'">'
      : '<input class="fi" id="sd-name" value="'+escVal(r.material_name)+'" placeholder="напр. ЩУЦЕР ЗА МАРКУЧ МЕТАЛЕН С РЕЗБА 1&quot; ПРАВ">')+

    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">'+
    coreField('Поръчка','sd-order',r.order_number,'напр. 4100135756')+
    coreField('Дата потвърдена актуализация','sd-cdate',r.confirmed_date,'','date')+
    '</div>';

  /* Тип на решение - само Цвети/admin/logistics могат да го задават/сменят;
     за магазина е само визуален показател. */
  if(canReview){
    h += '<label class="fl">Тип на решение</label>'+
      '<select class="fi" id="sd-type">'+
      '<option value=""'+(isEdit&&!r.type?' selected':'')+'>— Още не е решено —</option>'+
      '<option value="writein"'+((r.type==='writein'||!isEdit)?' selected':'')+'>📥 Заприхождаване</option>'+
      '<option value="return"'+(r.type==='return'?' selected':'')+'>↩️ Връщане</option>'+
      '<option value="missing"'+(r.type==='missing'?' selected':'')+'>❓ Липса</option>'+
      '<option value="not_invoiced"'+(r.type==='not_invoiced'?' selected':'')+'>🧾 Не са фактурирани</option>'+
      /* „Изхвърлете“ - само за доставчик (сървърът отказва другите посоки). */
      ((r.type==='dispose'||!isEdit||sdLineDirection(r)==='supplier')?'<option value="dispose"'+(r.type==='dispose'?' selected':'')+'>🗑️ Изхвърлете</option>':'')+
      /* Без тази опция ред „Сторнирано" отваря селекта на първата опция и
         „Запази" тихо изтрива типа. Само за сторното - другите посоки не я виждат. */
      ((r.type==='storno'||(isEdit&&sdLineDirection(r)==='wrong_receipt'))?'<option value="storno"'+(r.type==='storno'?' selected':'')+'>🧾 Сторнирано</option>':'')+
      '</select>';
  } else {
    var typeLabels={writein:'📥 Заприхождаване',return:'↩️ Връщане',missing:'❓ Липса',not_invoiced:'🧾 Не са фактурирани',storno:'🧾 Сторнирано',dispose:'🗑️ Изхвърлена'};
    h += '<label class="fl">Тип на решение</label>'+
      '<div class="fi" style="background:#f8fafc;color:#64748b;">'+(r.type?typeLabels[r.type]||r.type:'⏳ Още не е решено от Контролинга')+'</div>'+
      '<input type="hidden" id="sd-type" value="'+escVal(r.type)+'">';
  }

  /* Статус - думата зависи от типа на решението, за да не се бърка магазинът:
     при "Заприхождаване" завършващото състояние е "Заприходена", при "Връщане"
     е "Взета" (куриерът взима стоката). "Приета" е за отделния поток на
     междускладовите (логистичен склад) — само на междускладов ред или на ред,
     който вече е „Приета“ (03.12.2026).
     "ВЗЕТА" и "ЗАПРИХОДЕНА" са ЕДНО И СЪЩО състояние в схемата - status='taken';
     разликата е само в думата според типа. Преди тук се записваше отделна
     стойност 'capitalized', която броячите и чиповете не филтрират, така че
     редът изчезваше от всички изгледи. Стар ред с 'capitalized' се показва
     избран тук и се нормализира до 'taken' при първия запис. */
  /* 'new' е статусът, с който редът пристига от подадена бланка, но досега го
     нямаше сред опциите. Браузърът тогава избираше първата ('pending') и
     всяко отваряне на модала - включително само за да се добави коментар през
     бутона 💬 - тихо преобръщаше реда на "чакащ". Затова 'new' се показва като
     истинска опция, а докато няма тип на решение, селектът е заключен:
     статусът се движи чак след като Цвети реши какво става с реда. */
  /* При сторното думата е „Изчистена", както в баджа и в печата. */
  var sw = sdStatusWords(r.type, r.type==='storno' ? 'wrong_receipt' : undefined);
  var sdStatusIsNew = r.status === 'new';
  var sdNoTypeYet = isEdit && !r.type;
  /* „Приключена" - само за тип „Връщане"/„Липса" и само за canCompleteSR(),
     както в „За връщане". Приключен ред при друг потребител: селектът е
     заключен и статусът изобщо не се праща при запис (виж submitSD). */
  var sdCanComplete = canCompleteSR();
  var sdCompletedLocked = isEdit && sdIsCompleted(r) && !sdCanComplete;
  var sdShowCompleted = (sdTypeHasCompleted(r.type) && sdCanComplete) || sdIsCompleted(r);
  var sdMissingLocked = isEdit && sdStoreLockedMissing(r);
  /* „Връщане" със запис в „За връщане" — обектът отбелязва там и в двете
     посоки (26.11.2026); ✏️ не бива да е заобиколен път. */
  var sdReturnLocked = isEdit && sdReturnMarkElsewhere(r);
  /* Коментарът по реда: след решение магазинът само го чете (Цвети,
     30.09.2026). При подаване на бланката той се пише от магазина - този път
     е submitDiffReport и не минава оттук. */
  var sdCommentLocked = isResolved && !canReview;
  h += '<label class="fl">Статус</label>'+
    '<select class="fi" id="sd-status"'+((sdNoTypeYet||sdCompletedLocked||sdMissingLocked||sdReturnLocked||(isEdit&&r.type==='dispose'))?' disabled':'')+'>'+
    (sdNoTypeYet||sdStatusIsNew
      ? '<option value="new"'+(sdStatusIsNew?' selected':'')+'>'+SD_STATUS_NEW_LABEL+'</option>'
      : '')+
    '<option value="pending"'+(r.status==='pending'||!r.status?' selected':'')+'>'+sw.pIcon+' '+sw.pending.toUpperCase()+'</option>'+
    '<option value="taken"'+(r.status==='taken'||r.status==='capitalized'?' selected':'')+'>'+sw.tIcon+' '+sw.taken.toUpperCase()+'</option>'+
    /* „📬 ПРИЕТА“ е краят на междускладовия поток — само там; ред, който вече
       е с него, я пази, иначе запазването би сменило статуса тихо (03.12.2026). */
    ((r.status==='received' || (isEdit && sdLineDirection(r)==='interstore'))
      ? '<option value="received"'+(r.status==='received'?' selected':'')+'>📬 ПРИЕТА</option>' : '')+
    (sdShowCompleted ? '<option value="completed"'+(sdIsCompleted(r)?' selected':'')+'>🏁 ПРИКЛЮЧЕНА</option>' : '')+
    '</select>'+
    (sdCompletedLocked
      ? '<div style="font-size:11px;color:#94a3b8;margin-top:-6px;margin-bottom:8px;">Приключен ред — статусът се сменя само от Контролинга/admin.</div>'
      : '')+
    /* „Изхвърлете“ приключва реда само — сървърът не приема друг статус (rzLineSave). */
    (isEdit && r.type==='dispose'
      ? '<div data-dispose-locked="1" style="font-size:11px;color:#94a3b8;margin-top:-6px;margin-bottom:8px;">Приключен с решението „Изхвърлете“. Смените ли типа, редът се отваря наново и чака.</div>'
      : '')+
    (sdNoTypeYet
      ? '<div style="font-size:11px;color:#94a3b8;margin-top:-6px;margin-bottom:8px;">Статусът се отключва, след като бъде зададен тип на решение.</div>'
      : '')+
    (sdReturnLocked && !sdCompletedLocked
      ? '<div data-return-locked="1" style="font-size:11px;color:#94a3b8;margin-top:-6px;margin-bottom:8px;">Връщането се отбелязва във „За връщане → По разлики“ — статусът тук се обновява сам.</div>'
      : '')+
    (sdMissingLocked && !sdCompletedLocked
      ? '<div style="font-size:11px;color:#94a3b8;margin-top:-6px;margin-bottom:8px;">Липсите се изписват от Контролинга.</div>'
      : '')+

    '<label class="fl">Коментар</label>'+
    (sdCommentLocked
      ? '<div class="fi" style="background:#f8fafc;color:#64748b;">'+esc(r.comment||'—')+'</div><input type="hidden" id="sd-comment" value="'+escVal(r.comment)+'">'
      : '<input class="fi" id="sd-comment" value="'+escVal(r.comment)+'" placeholder="напр. ЗАПРИХОДЕТЕ С РЕВИЗИЯ / ЧАКАМЕ">');

  /* Снимките, качени от магазина към бланката - само за преглед. Показваме ги
     и тук, за да не се налага Цвети да търси бланката отделно, докато пише
     решението/коментара си. */
  if(isEdit && r.report_id){
    var repPhotos = (function(){
      var rep = diffReports.find(function(x){return x.id===r.report_id;});
      return (rep && Array.isArray(rep.photos)) ? rep.photos : [];
    })();
    if(repPhotos.length){
      h += '<label class="fl">Снимки от магазина ('+repPhotos.length+')</label>'+
        '<div style="margin-bottom:8px;">'+diffReportPhotoThumbs(r.report_id,56)+'</div>';
    }
  }

  /* Коментар Контролер + прикачване на документ - само за Цвети/admin/logistics */
  if(canReview){
    h += '<label class="fl">Коментар на Контролинга</label>'+
      '<input class="fi" id="sd-ctrl-comment" value="'+escVal(r.resolution_comment)+'" placeholder="напр. Изчаква се кредитно от доставчика">';
    h += '<label class="fl">Прикачени документи</label>';
    var atts = normSDAttachments(r.attachments);
    if(atts.length){
      h += '<div id="sd-att-list" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;">';
      atts.forEach(function(a,i){
        h += '<div style="position:relative;">';
        if(a.type==='image'){
          h += '<a href="'+a.url+'" target="_blank" style="display:block;"><img src="'+a.url+'" style="width:52px;height:52px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0;"></a>';
        } else {
          h += '<a href="'+a.url+'" target="_blank" style="display:flex;align-items:center;gap:4px;padding:4px 8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:11px;color:#2563eb;text-decoration:none;max-width:110px;">📎 <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+esc(a.filename||'Файл')+'</span></a>';
        }
        h += '<button type="button" data-idx="'+i+'" onclick="sdRemoveAttachment(this.dataset.idx)" style="position:absolute;top:-5px;right:-5px;width:16px;height:16px;border:none;background:#dc2626;color:#fff;border-radius:50%;font-size:9px;cursor:pointer;">✕</button></div>';
      });
      h += '</div>';
    } else {
      h += '<div id="sd-att-list"></div>';
    }
    h += '<label style="display:inline-flex;align-items:center;gap:4px;border:1px dashed #cbd5e1;border-radius:5px;padding:3px 10px;font-size:11px;color:#94a3b8;cursor:pointer;">'+
      '📎 + Прикачи документ<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx" style="display:none;" onchange="sdUploadAttachment(this)"></label>';
  } else {
    h += '<input type="hidden" id="sd-ctrl-comment" value="'+escVal(r.resolution_comment)+'">';
  }

  /* „Поръчка за връщане" (42…) - отделно от „Поръчка" (order_number, 41… от
     доставчика). Пише я само ЦО (canReviewDiff); за магазина се вижда, ако
     е попълнена, и не се праща при запис (виж submitSD). */
  /* Междускладов ред (02.12.2026): return_order_number там е номерът на
     документа от „📄 ИЗПИСАНО КЪМ СКЛАДА“ — пише го само обектът; полето го
     няма и submitSD не го праща (retOrderEl липсва). */
  var roIs = isEdit && sdLineDirection(r)==='interstore';
  if(roIs){
    /* нищо */
  } else if(canReview){
    h += '<label class="fl">Поръчка за връщане</label>'+
      '<input class="fi" id="sd-return-order" value="'+escVal(r.return_order_number)+'" placeholder="напр. 4200017097">';
  } else if(r.return_order_number){
    h += '<label class="fl">Поръчка за връщане</label>'+
      '<div class="fi" id="sd-return-order-ro" style="background:#f8fafc;color:#64748b;">'+esc(r.return_order_number)+'</div>';
  }

  h += '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="closeSDModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button onclick="submitSD()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">'+(isEdit?'Запази':'Добави')+'</button>'+
    '</div></div></div>';
  return h;
}
function normSDAttachments(atts){
  if(typeof atts==='string'){try{atts=JSON.parse(atts);}catch(e){atts=[];}}
  return Array.isArray(atts)?atts:[];
}
/* Компактни миниатюри/линкове за прикачените от Цвети документи, показвани
   директно в реда на таблицата (не само вътре в модала). */
function diffAttachmentThumbs(l){
  var atts = normSDAttachments(l.attachments);
  if(!atts.length) return '';
  /* „✕“ за обекта (25.11.2026) — само ако обектът може да качва по реда и
     никой не е действал по бланката. */
  var lRep = canAttachSDLine(l) ? (diffReports||[]).find(function(x){ return x.id===l.report_id; }) : null;
  var canX = !!lRep && sdCanStoreRemoveFile(lRep);
  var h='<div style="display:flex;flex-wrap:wrap;gap:3px;margin-top:3px;">';
  atts.forEach(function(a){
    if(a.type==='image'){
      h+=sdFileWrapHtml('<a href="'+esc(a.url)+'" target="_blank"><img src="'+esc(a.url)+'" style="width:28px;height:28px;object-fit:cover;border-radius:4px;border:1px solid #e2e8f0;"></a>', 'line', l.id, a.url, canX);
    } else {
      h+=sdFileWrapHtml('<a href="'+esc(a.url)+'" target="_blank" title="'+esc(a.filename||'Файл')+'" style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;font-size:12px;text-decoration:none;">📎</a>', 'line', l.id, a.url, canX);
    }
  });
  h+='</div>';
  return h;
}
/* Прикачените към САМИЯ РЕД файлове + бутон за качване, ако този потребител
   има право. Ползва се и в главната таблица (колона "Снимки"), и в списъка с
   непрегледани бланки - за да няма две различни места за едно и също нещо. */
function sdLineAttachCell(l){
  var thumbs = diffAttachmentThumbs(l);
  if(!canAttachSDLine(l)) return thumbs;
  return thumbs +
    '<label title="Прикачи снимка или документ към този ред" style="display:inline-flex;align-items:center;gap:3px;margin-top:3px;border:1px dashed #cbd5e1;border-radius:5px;padding:1px 7px;font-size:10.5px;color:#94a3b8;cursor:pointer;">'+
      '📎 +<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx" style="display:none;" data-lid="'+l.id+'" onchange="sdUploadLineAttachment(this,this.dataset.lid)">'+
    '</label>';
}
/* Прикачване към конкретен ред, независимо от отворен модал. Пътят следва
   sdUploadAttachment (същият bucket, същият шаблон на името), но с префикс по
   посока и с компресия на изображенията - тези снимки идват от телефон в
   магазина, не от сканер в офиса. Не-изображенията (сканирани PDF-и) минават
   непроменени и се разпознават от DIFF_IMG_RE при показване, както досега. */
function sdUploadLineAttachment(input,lineId){
  var file=input.files[0]; if(!file)return;
  input.value='';
  var record=sdData.find(function(x){return String(x.id)===String(lineId);});
  if(!record){toast('Редът не е намерен','#dc2626');return;}
  if(!canAttachSDLine(record)){toast('Нямаш права да прикачваш към този ред','#dc2626');return;}
  var isImg=!!file.type && file.type.indexOf('image/')===0;
  var prefix=sdLineDirection(record)==='wrong_receipt' ? 'wrong-receipt/' : 'stock-differences/';
  toast('⏳ Качване...','#2563eb');
  diffCompressImage(file,1600,0.75).then(function(blob){
    var ext=isImg?'jpg':((file.name.split('.').pop()||'bin').toLowerCase());
    var ctype=isImg?'image/jpeg':(file.type||'application/octet-stream');
    var path=prefix+'sd_'+record.id+'_'+Date.now()+'.'+ext;
    var reader=new FileReader();
    reader.onload=function(e){
      fetch(DIFF_SB+'/storage/v1/object/'+DIFF_BKT+'/'+path,{
        method:'POST',
        headers:{'Authorization':'Bearer '+DIFF_KEY,'Content-Type':ctype,'x-upsert':'true'},
        body:e.target.result
      }).then(function(r){return r.ok;}).then(function(ok){
        if(!ok){toast('Грешка при качване','#dc2626');return;}
        var pub=DIFF_SB+'/storage/v1/object/public/'+DIFF_BKT+'/'+path;
        /* Р1: сървърът добавя към масива В БАЗАТА (не към локалното копие). */
        razlikiApi('line_attachments_set',{id:record.id, op:'add', file:{type:isImg?'image':'file',url:pub,filename:file.name}}).then(function(res){
          if(res.busy) return;
          if(!res.ok){razlikiFail('Грешка при запис',res);return;}
          record.attachments=res.data.attachments;
          toast('✅ Прикачено!');
          sdMarkDiffTask(record.store_name);
          sdKeepScroll(record.report_id);
          renderStockDiff();
        });
      }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');});
    };
    reader.readAsArrayBuffer(blob);
  });
}
/* Добавяне на пропусната снимка към ВЕЧЕ подадена бланка. Пътят е същият като
   при diffUploadPhoto ('differences/' + време + случаен суфикс), за да стоят
   всички снимки на бланки на едно място в bucket-а, а форматът на записа е
   {url,name} - точно както submitDiffReport записва photos. НЕ е форматът
   {type,url,filename} на attachments по ред: двете колони са различни. */
/* kind (по избор): 'stokova' - от „📄 Добави стокова" (етап 3); записва се
   като {url,name,kind:'stokova'}. Без kind - снимка, както досега. */
function sdUploadReportPhoto(input,reportId,kind){
  var file=input.files[0]; if(!file)return;
  input.value='';
  var rep=diffReports.find(function(x){return String(x.id)===String(reportId);});
  if(!rep){toast('Бланката не е намерена','#dc2626');return;}
  if(!canAttachDiffReport(rep)){toast('Нямаш права да прикачваш към тази бланка','#dc2626');return;}
  var isImg=!!file.type && file.type.indexOf('image/')===0;
  toast('⏳ Качване...','#2563eb');
  diffCompressImage(file,1600,0.75).then(function(blob){
    var ext=isImg?'jpg':((file.name.split('.').pop()||'bin').toLowerCase());
    var ctype=isImg?'image/jpeg':(file.type||'application/octet-stream');
    var path='differences/'+Date.now()+'_'+Math.random().toString(36).slice(2,8)+'.'+ext;
    var reader=new FileReader();
    reader.onload=function(e){
      fetch(DIFF_SB+'/storage/v1/object/'+DIFF_BKT+'/'+path,{
        method:'POST',
        headers:{'Authorization':'Bearer '+DIFF_KEY,'Content-Type':ctype,'x-upsert':'true'},
        body:e.target.result
      }).then(function(r){return r.ok;}).then(function(ok){
        if(!ok){toast('Грешка при качване','#dc2626');return;}
        var pub=DIFF_SB+'/storage/v1/object/public/'+DIFF_BKT+'/'+path;
        /* Р1: сървърът добавя новия елемент към масива В БАЗАТА — снимките
           от подаването не се губят. */
        razlikiApi('report_photos_set',{id:rep.id, op:'add', file:(kind==='stokova'?{url:pub,name:file.name,kind:'stokova'}:{url:pub,name:file.name})}).then(function(res){
          if(res.busy) return;
          if(!res.ok){razlikiFail('Грешка при запис',res);return;}
          rep.photos=res.data.photos;
          toast('✅ Прикачено!');
          sdMarkDiffTask(rep.store_name);
          sdKeepScroll(rep.id);
          renderStockDiff();
        });
      }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');});
    };
    reader.readAsArrayBuffer(blob);
  });
}
function sdUploadAttachment(input){
  var file=input.files[0]; if(!file)return;
  if(!sdEditId){toast('Запази записа първо, после прикачи документ','#dc2626');return;}
  var record = sdData.find(function(x){return x.id===sdEditId;});
  if(!record)return;
  var isImg=/\.(jpe?g|png|gif|webp)$/i.test(file.name);
  var ext=(file.name.split('.').pop()||'bin').toLowerCase();
  var fname='sd_'+sdEditId+'_'+Date.now()+'.'+ext;
  var path='stock-differences/'+fname;
  toast('⏳ Качване...','#2563eb');
  var reader=new FileReader();
  reader.onload=function(e){
    fetch(DIFF_SB+'/storage/v1/object/'+DIFF_BKT+'/'+path,{
      method:'POST',
      headers:{'Authorization':'Bearer '+DIFF_KEY,'Content-Type':file.type||'application/octet-stream','x-upsert':'true'},
      body:e.target.result
    }).then(function(r){return r.ok;}).then(function(ok){
      if(!ok){toast('Грешка при качване','#dc2626');return;}
      var pub=DIFF_SB+'/storage/v1/object/public/'+DIFF_BKT+'/'+path;
      razlikiApi('line_attachments_set',{id:record.id, op:'add', file:{type:isImg?'image':'file',url:pub,filename:file.name}}).then(function(res){
        if(res.busy) return;
        if(!res.ok){razlikiFail('Грешка при запис',res);return;}
        record.attachments=res.data.attachments;
        openSDModal(sdEditId);
        toast('✅ Прикачено!');
      });
    }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');});
  };
  reader.readAsArrayBuffer(file);
}
function sdRemoveAttachment(idx){
  if(!sdEditId)return;
  var record = sdData.find(function(x){return x.id===sdEditId;});
  if(!record)return;
  var target=normSDAttachments(record.attachments)[parseInt(idx)];
  if(!target||!target.url)return;
  /* Р1: махането е по адреса на файла, на сървъра (razliki-api). */
  razlikiApi('line_attachments_set',{id:record.id, op:'remove', url:target.url}).then(function(res){
    if(res.busy) return;
    if(!res.ok){razlikiFail('Грешка',res);return;}
    record.attachments=res.data.attachments;
    openSDModal(sdEditId);
  });
}

function openSDModal(id) {
  /* Складът няма модала на Контролинга - нито нов ред, нито ✏️ (28.11.2026). */
  if (isLogisticsWarehouseUser()) { toast('Нямаш права за това действие','#dc2626'); return; }
  sdEditId = id;
  renderStockDiff();
  var ov = document.getElementById('sd-ov');
  if (!ov) return;
  /* Магазин: автоматично или dropdown */
  var myStores = assignedStores();
  var storeEl = document.getElementById('sd-store');
  if (storeEl) {
    if (myStores && myStores.length === 1) {
      storeEl.outerHTML = '<div class="fi" style="background:#f8fafc;font-weight:500;">🏪 '+esc(myStores[0])+'</div><input type="hidden" id="sd-store" value="'+esc(myStores[0])+'">';
    } else if (myStores && myStores.length > 1) {
      storeEl.innerHTML = '<option value="">-- Избери --</option>'+myStores.map(function(s){return '<option>'+esc(s)+'</option>';}).join('');
    } else {
      /* Избери текущия магазин при редактиране - и когато е извън списъка. */
      var cur = sdEditId ? (sdData.find(function(x){return x.id===sdEditId;}))||{} : {};
      sdFillReportableStores('sd-store', cur.store_name);
    }
  }
    ov.classList.add('open');
}
function closeSDModal() {
  var ov=document.getElementById('sd-ov'); if(ov)ov.classList.remove('open');
  sdEditId=null;
}

/* esc() връща '—' за празна стойност (shared.js) - тирето е САМО за показване.
   Ако попадне в payload-а, PostgREST връща 400:
   invalid input syntax for type date: "—". Затова непосредствено преди
   изпращане датите и количествата се нормализират: празно или '—' -> null. */
var SD_NULLABLE = ['confirmed_date','withdrawal_date','quantity','quantity_received','quantity_supplier_doc'];
function sdIsBlank(val){
  return val===null||val===undefined||String(val).trim()===''||String(val).trim()==='—';
}
function sdCleanPayload(data){
  SD_NULLABLE.forEach(function(k){
    if(!data.hasOwnProperty(k))return;
    if(sdIsBlank(data[k])){data[k]=null;return;}
    if(k.indexOf('quantity')===0){
      var n=parseFloat(data[k]);
      data[k]=isNaN(n)?null:n;
    }
  });
  return data;
}

function submitSD(sync) {
  if (isLogisticsWarehouseUser()) { toast('Нямаш права за това действие','#dc2626'); return; }
  var store=(document.getElementById('sd-store').value||'').trim();
  var name=(document.getElementById('sd-name').value||'').trim();
  if(!store){toast('Избери магазин','#dc2626');return;}
  if(!name){toast('Въведи наименование','#dc2626');return;}
  var origRecord = sdEditId ? sdData.find(function(x){return x.id===sdEditId;}) : null;
  /* Втора ключалка след скритите бутони: дори модалът да бъде отворен по друг
     път, магазинът не може да запише промяна по ред от "Сторна по грешен прием". */
  if(isWrongReceiptReadOnly(origRecord)){
    toast('Редовете от „Сторна по грешен прием" се променят само от централния офис','#dc2626');
    return;
  }
  /* Модалът на Цвети е пътят, по който се поправят старите редове с номер на
     документ в количеството - затова съобщението казва какво да се напише.
     Проверява се само РЕДАКТИРУЕМО поле: на заключен ред магазинът вижда
     количеството като текст (hidden input), няма как да го поправи, а
     записът му пази стойността непроменена. */
  var sdQtyEl=document.getElementById('sd-qty');
  if(sdQtyEl && sdQtyEl.type!=='hidden' && diffQtyLooksLikeDocNum(sdQtyEl.value)){
    var qtyMsg=diffQtyDocNumMsg(sdQtyEl.value);
    toast(qtyMsg.charAt(0).toUpperCase()+qtyMsg.slice(1)+' в „Количество"','#dc2626');
    sdQtyEl.focus();
    return;
  }
  /* Реално получено / По стокова - само ако модалът ги е показал (ред от
     доставчикова бланка, без storeLocked). Същата проверка за номер на документ. */
  var sdQtyRealEl=document.getElementById('sd-qty-real'), sdQtySupEl=document.getElementById('sd-qty-sup');
  var sdQtyBad=[[sdQtyRealEl,'Реално получено'],[sdQtySupEl,'По стокова на доставчика']].filter(function(p){ return p[0] && diffQtyLooksLikeDocNum(p[0].value); })[0];
  if(sdQtyBad){
    var qtyMsg2=diffQtyDocNumMsg(sdQtyBad[0].value);
    toast(qtyMsg2.charAt(0).toUpperCase()+qtyMsg2.slice(1)+' в „'+sdQtyBad[1]+'"','#dc2626');
    sdQtyBad[0].focus();
    return;
  }
  var data={
    store_name:     store,
    supplier:       document.getElementById('sd-supplier').value,
    material_code:  document.getElementById('sd-mat').value,
    material_name:  name,
    quantity:       document.getElementById('sd-qty').value,
    order_number:   document.getElementById('sd-order').value,
    confirmed_date: document.getElementById('sd-cdate').value,
    type:           document.getElementById('sd-type').value||null,
    status:         document.getElementById('sd-status').value,
    comment:        document.getElementById('sd-comment').value,
    resolution_comment: document.getElementById('sd-ctrl-comment').value
  };
  /* created_by — САМО при нов ред (решение на Тенчо, 23.10.2026; същото като
     submitSR в stock-returns.js). Дотогава се пращаше и при редакция и който
     редактира ред, ставаше „създател": на 23.10 290 от 1721 реда имаха
     created_by, различен от автора на бланката (284 — „Цветелина Тенева").
     Заварените редове не се поправят. */
  if(!sdEditId) data.created_by = currentUser.display_name||currentUser.email;
  if(sdQtyRealEl) data.quantity_received = sdQtyRealEl.value;
  if(sdQtySupEl)  data.quantity_supplier_doc = sdQtySupEl.value;
  /* Само ЦО пише „Поръчка за връщане". Магазинът не праща ключа изобщо -
     иначе запис от него би изтрил номера, който Цвети е въвела. */
  var retOrderEl=document.getElementById('sd-return-order');
  if(canReviewDiff() && retOrderEl) data.return_order_number=(retOrderEl.value||'').trim()||null;
  /* Ако МАГАЗИНЪТ (не Цвети/admin/logistics) коригира запис, който Цвети
     ОЩЕ НЕ Е решила (type беше празно преди тази редакция) - маркираме
     момента на корекция, за да изскочи най-отгоре в списъка. */
  if(sdEditId && !canReviewDiff() && origRecord && !origRecord.type){
    data.store_corrected_at = new Date().toISOString();
  }
  /* Кой определи типа на решението. Записва се при нов запис с непразен тип и
     при РЕАЛНА смяна на типа - редакция, която не пипа типа (напр. само
     коментар), запазва първоначалния автор и час. */
  if(data.type && (!origRecord || data.type !== origRecord.type)){
    data.resolved_by = sdActor();
    data.resolved_at = new Date().toISOString();
  }
  /* Кой изпълни - пише се само при пресичане на границата приключен/неприключен,
     в двете посоки. Вътре в едно и също състояние не се пипа, за да не се
     презаписва изпълнителят при редакция на коментар.
     'capitalized' е заварена стойност за СЪЩОТО състояние като 'taken', затова
     старото състояние минава през sdIsTaken, не през сравнение на низа. */
  /* „Приключена" (completed): само тип „Връщане"/„Липса" и само canCompleteSR().
     Заключен приключен ред (друг потребител) - статусът не се праща изобщо,
     както lockStatus в submitSR. */
  /* Магазин + решен ред: коментарът е само за четене, значи не се праща -
     иначе записът би върнал стария текст върху по-нов. При „Липса" не се
     праща и статусът (кредитното изобщо не минава през този модал). */
  if(origRecord && origRecord.type && !canReviewDiff()){
    delete data.comment;
  }
  if(sdStoreLockedMissing(origRecord) || sdReturnMarkElsewhere(origRecord)){
    delete data.status;
  } else if(origRecord && sdIsCompleted(origRecord) && !canCompleteSR()){
    delete data.status;
  } else if(data.status==='completed'){
    if(!canCompleteSR()){ toast('„Приключена" се задава само от Контролинга/admin','#dc2626'); return; }
    if(!sdTypeHasCompleted(data.type)){ toast('„Приключена" е само за тип „Връщане" и „Липса"','#dc2626'); return; }
  }
  /* Неизпратен статус = състоянието не се мени, тоест изпълнителят остава.
     Иначе запис на „Липса", ВЗЕТА от Цвети, би изтрил completed_by/at. */
  var wasCompleted = !!origRecord && (sdIsTaken(origRecord) || sdIsCompleted(origRecord));
  var isNowCompleted = data.status==='taken' || data.status==='capitalized' || data.status==='completed' ||
                       (data.status===undefined && wasCompleted);
  if(isNowCompleted && !wasCompleted){
    data.completed_by = sdActor();
    data.completed_at = new Date().toISOString();
  } else if(!isNowCompleted && wasCompleted){
    data.completed_by = null;
    data.completed_at = null;
  }
  sdCleanPayload(data);
  /* Редакция с решение, различно от "Връщане": първо "За връщане" (виж
     sdSyncReturnOnTypeChange). При отказ модалът остава отворен, нищо не се
     записва. Нов запис няма връщания - проверка няма. */
  if(sdEditId && data.type!=='return' && !sync){
    sdSyncReturnOnTypeChange(origRecord || {id:sdEditId}, data.type, function(s){ if(!s.blocked) submitSD(s); });
    return;
  }
  /* Тип "Връщане" трябва да породи запис в "За връщане" и когато решението е
     взето през модала, а не само през бутоните на реда (resolveDiffLine).
     Условието е САМО за крайния тип, БЕЗ сравнение с предишния: така всяка
     редакция на осиротял ред (маркиран за връщане, но без създадено връщане)
     го самолекува. Дублиране няма - autoCreateReturnFromDiff проверява по
     diff_line_id преди да пише. Нов ред минава през sbPostReturn, защото
     sbPost не връща id, а то е нужно за връзката. */
  var needsReturn = data.type==='return';
  /* Р1 (14.12.2026): записът — през razliki-api (line_save). Пращат се само
     полетата от модала; кой / кога и заключванията по роля смята сървърът
     (rules.js, rzLineSave — същите правила като горе). Отговорът носи реда
     (id на новия — за autoCreateReturnFromDiff). */
  razlikiApi('line_save',{id:sdEditId||undefined, fields:sdPickKeys(data, SD_SAVE_KEYS)}).then(function(res){
    if(res.busy) return;
    if(!res.ok){razlikiFail('Грешка',res);return;}
    var returnSyncFailed = false;
    var returnDropErr = null;
    var returnCreateErr = null;
    var finish=function(){
      /* Потвърждението се чете ПРЕДИ затварянето: closeSDModal() нулира
         sdEditId, тоест на реда след него тернарният оператор винаги хващаше
         "Добавено!" - и редакцията се потвърждаваше с думата за нов запис. */
      toast('✅ '+(sdEditId?'Записано!':'Добавено!'));
      closeSDModal();
      /* Червеното е ПОСЛЕДНО нарочно: toast() пише в един и същ елемент, значи
         по-ранно предупреждение би било изядено от потвърждението за запис. */
      if(returnSyncFailed) toast('Връщането не е обновено с номера на поръчката','#dc2626');
      if(returnDropErr) toast(returnDropErr,'#dc2626');
      if(returnCreateErr) toast(returnCreateErr,'#dc2626');
      loadStockDiff();
    };
    /* Номерът на поръчката се въвежда в модала СЛЕД като връщането вече е
       създадено: магазинската бланка (submitDiffReport) не пише order_number,
       а autoCreateReturnFromDiff излиза веднага при вече съществуващ ред по
       същия diff_line_id. Без този PATCH номерът никога не стига до "За
       връщане" при обичайния ред на работа (първо "↩️ Връщане" с бутона,
       после номерът в модала). Винаги презаписва - за редовете ОТ разлика
       колоната се пълни само оттук: модалът в „За връщане" държи полето
       readonly и не праща order_number, когато редът има diff_line_id. Ръчен
       номер има само на редове БЕЗ diff_line_id, а филтърът по-долу не ги стига.
       Няма ли още връщане, заявката засяга 0 реда и
       autoCreateReturnFromDiff по-долу го създава направо с номера. */
    var syncReturnOrder=function(next){
      if(!(sdEditId && data.type==='return')){ next(); return; }
      var srPatch={order_number:data.order_number||null};
      /* Поръчката за връщане (42…) → ПВ-ЕВР в „За връщане". Пише се САМО ако
         има стойност или току-що е изчистена от предишна. Празно→празно не се
         праща: иначе ПВ-ЕВР, въведено ръчно в „За връщане" (или заварен 42…),
         би се изтрило от запис, който изобщо не пипа това поле. Без ключа
         (запис от магазина) — не се праща никога. */
      if(data.hasOwnProperty('return_order_number')){
        var oldRet=(origRecord&&origRecord.return_order_number)||null;
        if(data.return_order_number || oldRet) srPatch.purchase_order=data.return_order_number;
      }
      sbPatch('stock_returns','diff_line_id=eq.'+sdEditId+'&source=eq.diff',
              srPatch).then(function(r){
        /* Провалът не отменя записа на самата разлика, но и не се поглъща
           тихо - иначе номерът просто липсва в другия модул без обяснение. */
        if(!r.ok) returnSyncFailed = true;
        next();
      });
    };
    var lineId = sdEditId || (res.data.row && res.data.row.id);
    if(needsReturn && lineId){
      /* Провалът на autoCreateReturnFromDiff стига тук като съобщение и излиза
         ПОСЛЕДЕН във finish - същото като в resolveDiffLine. */
      syncReturnOrder(function(){
        autoCreateReturnFromDiff({
          id:            lineId,
          store_name:    data.store_name,
          supplier:      data.supplier,
          material_name: data.material_name,
          material_code: data.material_code,
          quantity:      data.quantity,
          order_number:  data.order_number,
          return_order_number: data.return_order_number
        },function(err){ returnCreateErr = err; finish(); });
      });
      return;
    }
    if(sync){
      sdDropPendingReturns({id:sdEditId}, sync.ids, function(err){ returnDropErr = err; finish(); });
      return;
    }
    finish();
  });
}

/* ══════════════════════════════════════════
   ПОДАВАНЕ НА БЛАНКА ЗА РАЗЛИКИ (магазинска страна)
══════════════════════════════════════════ */

var DIFF_CATEGORIES = [
  /* [key, label, посоки[], снимки задължителни?, към кого отива известието
      (група, НЕ имейл — 01.12.2026, преглед на писмата на Миглена),
      кратко име за надписа под "Снимки"] */
  ['undelivered','📦 Недоставен артикул (липса)', ['supplier','interstore','between_stores'], false, null, 'липса'],
  ['excess','📈 Излишък (получен в повече)', ['supplier','interstore','between_stores'], false, null, 'излишък'],
  ['wrong_item','❌ Грешен артикул (не е поръчван)', ['supplier','between_stores'], false, null, 'грешен артикул'],
  ['pack_mismatch','📦 Разлика от фабрична опаковка', ['interstore'], true, 'ЦО (група „Разлики — към ЦО“)', 'разлика от опаковка'],
  ['damaged','💔 Увредена стока / липсват части', ['supplier','interstore','between_stores'], true, null, 'увредена стока'],
  ['wrong_barcode','🏷️ Грешен баркод / етикет / описание', ['supplier','interstore'], true, 'ЦО (група „Разлики — грешен баркод“)', 'грешен баркод'],
  ['similar_item','🎨 Сходен артикул (различен цвят/размер)', ['interstore'], false, 'ЦО (група „Разлики — към ЦО“, за ZPACK корекция)', 'сходен артикул'],
  /* Входяща за палет (решение Д1 от 12.11.2026 + Тенчо 26.11.2026): само към
     доставчик. Редът е обикновен — material_code / material_name от
     настройката app_settings 'diff_pallet_suppliers', quantity 0,
     quantity_received = брой палети. Формата: sdPallet* по-долу. */
  ['pallet_inbound','🟫 Входяща за палет', ['supplier'], false, null, 'входяща за палет'],
  /* Сторна по грешен прием - разликата е между ФАКТУРАТА и реално заприходеното
     по нея, не между поръчка и доставка. Затова двете стойности са отделни от
     undelivered/excess, макар да звучат близко: там мярката е входящата
     доставка. Съществуващите седем не се пипат - filter по посока ги пази. */
  ['unbilled_received','📥 Приета нефактурирана стока', ['wrong_receipt'], false, null, 'приета нефактурирана'],
  ['billed_not_received','🧾 Фактурирана неприета стока', ['wrong_receipt'], false, null, 'фактурирана неприета']
];
/* Надписът под "Снимки" във формата за подаване. Смята се ОТ САМИТЕ категории
   на текущата посока, а не се преписва на ръка - иначе обещава едно, а
   submitDiffReport() проверява друго. Заварената редакция изброяваше и
   "липса", която никога не е изисквала снимки (undelivered е с false).
   При посока без нито една задължителна категория надписът казва какво
   реално помага, вместо да изброява чужди случаи. */
function diffPhotoHintText(direction){
  var req = DIFF_CATEGORIES.filter(function(c){
    return c[2].indexOf(direction) >= 0 && c[3];
  }).map(function(c){ return c[5]; });
  if(!req.length) return '(по избор — прикачете фактурата или снимка на приетото)';
  return '(задължителни при: '+req.join(', ')+')';
}
function diffCatMeta(key){
  return DIFF_CATEGORIES.find(function(c){return c[0]===key;}) || null;
}
/* Опции за <select>, филтрирани по посока - доставчик и междускладов трансфер
   имат различни, невзаимозаменяеми списъци категории (по реалните бланки) */
function diffCategoryOptionsForDirection(direction,selected,exclude){
  var list=DIFF_CATEGORIES.filter(function(c){return c[2].indexOf(direction)>=0 && !(exclude && exclude.indexOf(c[0])>=0);});
  return '<option value="">-- категория --</option>'+list.map(function(c){
    return '<option value="'+c[0]+'"'+(selected===c[0]?' selected':'')+'>'+c[1]+'</option>';
  }).join('');
}
function diffCategoryLabel(v){
  var f=DIFF_CATEGORIES.find(function(c){return c[0]===v;});
  return f?f[1]:(v||'—');
}

/* ══ Сигнал за възможна размяна на артикул при експедиция ══
   Складът иска да види, когато ЕДИН И СЪЩ артикул е в междускладови бланки
   от ДВА РАЗНИ магазина към него: най-вероятно пратките са разменени и
   липсата на единия обект е излишъкът на другия. Смята се изцяло в браузъра
   от вече заредените sdData и diffReports - нова колона няма, заявка няма.

   Кодовете се сравняват НОРМАЛИЗИРАНО: в бланките един и същ SAP се пише и
   като "000123", и като "123" (Excel яде водещите нули при импорт, хората ги
   пишат както дойде). Сравнение "както е въведено" би пропуснало точно
   двойката, заради която целият сигнал съществува. */
/* Кандидатите за размяна на ЕДИН ред. Празен масив, ако редът няма код,
   не е междускладов или вече е потвърден - потвърденият ред е приключен и
   няма какво да се разменя по него. */
function sdSwapCandidates(line){
  /* Локална нарочно: и двете ѝ употреби са тук, а глобално име повече в
     ES5 global scope означава още един кандидат за тиха колизия. */
  var norm = function(code){
    return String(code==null?'':code).trim().replace(/^0+/,'');
  };
  if(!line || line.status==='received') return [];
  if(sdLineDirection(line)!=='interstore') return [];
  /* С остатъка (02.12.2026): ред, изцяло покрит от размени, няма какво да
     разменя повече — нито като свой сигнал, нито като кандидат на друг. */
  var spent = function(l){
    var sw = sdSwapsForLine(l);
    if(!sw.length) return false;
    /* Отворена размяна, чиято липса не носи swap_id (вторият ход на
       свързването е паднал) — бутонът „Свържи" е повторният опит
       (sdSwapLinkState 'retry') и не бива да изчезва. */
    var unmarked = sw.some(function(s){
      if(s.status==='closed') return false;
      var t = sdData.find(function(x){ return String(x.id)===String(s.to_line_id); });
      return !!t && String(t.swap_id||'')!==String(s.id);
    });
    if(unmarked) return false;
    var r = sdSwapRemainder(l, sw);
    return r.left!==null && !(r.left > 0);
  };
  if(spent(line)) return [];
  var code = norm(line.material_code);
  if(!code) return [];
  var myRep = diffReports.find(function(x){return x.id===line.report_id;});
  var myCp = myRep ? myRep.counterpart : null;
  if(!myCp) return [];
  /* Без прозорец по дати (02.12.2026, решение на Тенчо): 14-дневният скриваше
     реални двойки (93334/93335/93338/93341, Карлово 17.11 ↔ Враца 01.12) и
     водеше до повторно подаване. Датите остават само в текста на сигнала. */
  var out = [];
  sdData.forEach(function(other){
    if(String(other.id)===String(line.id)) return;
    if(other.store_name===line.store_name) return; /* същият обект - не е размяна */
    if(other.status==='received') return;
    if(norm(other.material_code)!==code) return;
    if(sdLineDirection(other)!=='interstore') return;
    var oRep = diffReports.find(function(x){return x.id===other.report_id;});
    if(!oRep || oRep.counterpart!==myCp) return;
    if(spent(other)) return;
    /* Плитко копие - флагът не бива да сяда върху самия ред в sdData. */
    var c = {};
    for(var k in other){ if(Object.prototype.hasOwnProperty.call(other,k)) c[k]=other[k]; }
    /* "Обратната" двойка е същинският сигнал: липса срещу излишък. Две липси
       по същия код са просто съвпадение и получават сивата бележка. */
    c.opposite = other.difference_category !== line.difference_category &&
      ['undelivered','excess'].indexOf(other.difference_category) >= 0 &&
      ['undelivered','excess'].indexOf(line.difference_category) >= 0;
    out.push(c);
  });
  return out;
}
/* Баджът под името на артикула. Вижда го САМО логистичният склад - това е
   негов инструмент при експедиция, а не поредното червено на екрана на
   магазина, който няма как да провери чуждата бланка. */
function sdSwapBadge(line){
  if(!isLogisticsWarehouseUser()) return '';
  var cands = sdSwapCandidates(line);
  if(!cands.length) return '';
  var opp = cands.filter(function(c){return c.opposite;});
  /* created_at е timestamptz - fmtDate() го реже наслуки и дава
     "01T09:00:00.000Z.09.2026". Затова минава през sdFmtDateTime(), който
     отрязва часа и чак тогава форматира (виж коментара при самата функция). */
  var box = function(kind,bg,bd,fg,txt){
    return '<div class="sd-swap" data-swap="'+kind+'" title="Същият артикул е и в бланка на друг обект към този склад. Проверете дали пратките не са разменени." '+
      'style="margin-top:3px;display:inline-block;background:'+bg+';border:1px solid '+bd+';color:'+fg+';border-radius:6px;padding:2px 6px;font-size:10px;font-weight:600;line-height:1.35;white-space:normal;">'+txt+'</div>';
  };
  if(opp.length){
    var parts = opp.map(function(c){
      var qty = (c.quantity!=null) ? c.quantity : (c.quantity_received!=null ? c.quantity_received : '—');
      /* Частично разменен кандидат — остатъкът, не количеството по документ. */
      var cSw = sdSwapsForLine(c);
      if(cSw.length){
        var cr = sdSwapRemainder(c, cSw);
        if(cr.left!==null) qty = 'остават '+cr.left;
      }
      return esc(c.store_name||'')+' ('+esc(diffCategoryLabel(c.difference_category))+', '+esc(String(qty))+' бр., '+esc(sdFmtDateTime(c.created_at))+')';
    }).join(' · ');
    /* Бутоните стоят ИЗВЪН кутията на сигнала - тя е текст за оглед, а
       бутонът е действие по конкретна двойка. */
    var linkBtns = opp.map(function(c){
      var ex = line.difference_category==='excess' ? line : c;
      var sh = ex===line ? c : line;
      if(!sdSwapLinkState(ex, sh)) return '';
      return '<button data-ex="'+esc(String(ex.id))+'" data-sh="'+esc(String(sh.id))+'" onclick="openSwapLinkModal(this.dataset.ex,this.dataset.sh)" '+
        'style="margin:3px 4px 0 0;border:1px solid #fcd34d;background:#fffbeb;color:#92400e;border-radius:6px;padding:2px 8px;font-size:10.5px;font-weight:600;cursor:pointer;">🔗 Свържи с '+esc(c.store_name||'')+'</button>';
    }).join('');
    return box('opposite','#fffbeb','#fde68a','#92400e','⚠️ Възможна размяна: '+parts)+
      (linkBtns ? '<div>'+linkBtns+'</div>' : '');
  }
  var same = cands.map(function(c){
    return esc(c.store_name||'')+' ('+esc(sdFmtDateTime(c.created_at))+')';
  }).join(' · ');
  return box('same','#f8fafc','#e2e8f0','#64748b','ℹ️ Същият артикул и в: '+same);
}

/* ══ Размяна между магазини (stock_diff_swaps) ══
   from = редът с ИЗЛИШЪК (магазинът изпраща), to = редът с ЛИПСА (получава).
   Една липса се покрива от една отворена размяна (partial unique по
   to_line_id); един излишък може да захрани няколко. stock_differences.swap_id
   се пише САМО на реда с липсата. Стъпка 2: складът свързва/развързва/
   приключва; магазинските действия (sent/received) са стъпка 3. */

/* Излишък и липса по реда - ЕДИН източник за модала, панела и стъпка 3.
   И двете количества зададени: излишък = реално - по док., липса = по док. -
   реално (отрицателното става 0). Само едното зададено: и двете са то.
   Нищо: null. suspect = количество над 100000 - на 16.09.2026 в базата стоеше
   номер на документ (80464309) в полето за количество. */
function sdLineDelta(line){
  var num = function(v){
    if(v===null || v===undefined || v==='') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  };
  var doc = num(line && line.quantity), real = num(line && line.quantity_received);
  var suspect = (doc!==null && doc>100000) || (real!==null && real>100000);
  if(doc!==null && real!==null){
    return {excess:Math.max(0, real-doc), shortage:Math.max(0, doc-real), suspect:suspect};
  }
  var one = doc!==null ? doc : real;
  return {excess:one, shortage:one, suspect:suspect};
}
/* Горна граница за размените. Таблицата е малка по същество (ред на размяна,
   не на артикул): към 27.09.2026 е 0 реда. Достигне ли се таванът, тихо
   отрязан списък би скрил размени - затова се вика console.error. */
var SD_SWAPS_LIMIT = 5000;
/* ЦЯЛАТА таблица с една заявка, филтрирането е в sdSwapsForLine().
   Преди тук се изброяваха id-тата на всички междускладови редове, ДВА пъти
   (from_line_id.in.(…),to_line_id.in.(…)): при 540 такива реда URL-ът ставаше
   ~45 000 знака и гейтуеят го отсичаше с 400, а sbGet връщаше [] — размените
   изчезваха от екрана без нито един признак. Заявката вече не расте с броя на
   редовете. (Същата засада и същата причина като storno_id=in.(…) в kasa.js.) */
function sdLoadSwaps(){
  /* sbGetOk (shared.js), не sbGet: то връща [] и при грешка, тоест точно тази
     400-ка мълчеше. */
  return sbGetOk('stock_diff_swaps', 'order=created_at.asc&limit='+SD_SWAPS_LIMIT).then(function(res){
    if(!res.ok){
      sdSwaps = [];
      try{ console.error('sdLoadSwaps: '+res.url+' → '+(res.status||'мрежов срив')+': '+res.error); }catch(e){}
      toast('Размените не се заредиха','#dc2626');
      return;
    }
    sdSwaps = res.rows;
    if(sdSwaps.length >= SD_SWAPS_LIMIT){
      try{ console.error('sdLoadSwaps: достигнат е таванът от '+SD_SWAPS_LIMIT+' размени — списъкът е отрязан'); }catch(e){}
    }
  });
}
/* Всички размени, в които редът е from или to - отворени и затворени. */
function sdSwapsForLine(line){
  if(!line) return [];
  var id = String(line.id);
  return sdSwaps.filter(function(s){ return String(s.from_line_id)===id || String(s.to_line_id)===id; });
}
/* ══ Остатък по реда след размените (решение на Тенчо 02.12.2026) ══
   Частична размяна НЕ затваря реда. Остатък = разликата на реда (излишък при
   excess, липса иначе — sdLineDelta) минус сумата на ВСИЧКИ размени по реда
   (linked / sent / received / closed). Отменената („✖ Развържи") се трие от
   stock_diff_swaps, затова в sdSwaps я няма и не се брои. Без колона в
   базата — смята се всеки път оттук: картата, главната таблица, Excel,
   „🏁 Приключи", модалът „🔗 Свържи" и сигналът „⚠️ Възможна размяна".
   swaps — по избор (иначе sdSwapsForLine). left === null — разликата е
   непозната (няма количества); на такъв ред не се гадае. */
function sdLineSwapQty(line){
  if(!line) return null;
  var d = sdLineDelta(line);
  var isEx = line.difference_category==='excess';
  if(!isEx && line.difference_category!=='undelivered'){
    var id = String(line.id);
    isEx = sdSwapsForLine(line).some(function(s){ return String(s.from_line_id)===id; });
  }
  return isEx ? d.excess : d.shortage;
}
function sdSwapRemainder(line, swaps){
  var list = swaps || sdSwapsForLine(line);
  /* Закръгляне до 0.001 — дробни мерни единици (кг, м) иначе дават 0.30000000000000004. */
  var r3 = function(n){ return Math.round(n*1000)/1000; };
  var swapped = r3(list.reduce(function(sum, s){ return sum + (Number(s.qty)||0); }, 0));
  var diff = sdLineSwapQty(line);
  return { diff: diff, swapped: swapped, left: diff===null ? null : Math.max(0, r3(diff - swapped)),
           open: list.some(function(s){ return s.status!=='closed'; }) };
}
/* „🔗 разменени N · остават M" — неприключен ред с размени и остатък > 0.
   Общ за панела на картата и за главната таблица (оттам — и за Excel). */
function sdSwapRemainderHtml(line){
  if(!line || line.status==='received') return '';
  var list = sdSwapsForLine(line);
  if(!list.length) return '';
  var r = sdSwapRemainder(line, list);
  if(r.left===null || !(r.left > 0)) return '';
  return '<div class="sd-swap-left" data-left="'+esc(String(r.left))+'" style="margin-top:3px;font-size:10.5px;color:#b45309;font-weight:700;white-space:normal;">🔗 разменени '+esc(String(r.swapped))+' · остават '+esc(String(r.left))+'</div>';
}
/* Може ли складът да свърже двойката излишък -> липса:
     'new'   - няма отворена размяна по липсата, двата реда не са приключени;
     'retry' - двойката ВЕЧЕ е записана, но липсата не е маркирана (swap_id) -
               кликът прави само PATCH-а, без нов INSERT;
     null    - бутон няма. */
function sdSwapLinkState(ex, sh){
  if(!ex || !sh || ex.status==='received' || sh.status==='received') return null;
  var open = sdSwaps.filter(function(s){ return s.status!=='closed' && String(s.to_line_id)===String(sh.id); });
  if(!open.length) return 'new';
  var pair = open.filter(function(s){ return String(s.from_line_id)===String(ex.id); })[0];
  if(pair && String(sh.swap_id||'')!==String(pair.id)) return 'retry';
  return null;
}
/* Числата за модала и за проверката при запис - едно място, за да не се
   разминат показаното и валидираното. */
function sdSwapLinkInfo(ex, sh){
  var dEx = sdLineDelta(ex), dSh = sdLineDelta(sh);
  /* От 02.12.2026 — с остатъка, не с цялата разлика: броят се и приключените
     размени (sdSwapRemainder), иначе частично разменен ред би предложил пак
     цялото количество. shortage = остатъкът на липсата (по него е и
     проверката при запис), shortageFull — цялата. */
  var rEx = sdSwapRemainder(ex), rSh = sdSwapRemainder(sh);
  var available = rEx.left===null ? 0 : rEx.left;
  return {excess:dEx.excess, shortage:rSh.left, shortageFull:dSh.shortage,
          swapped:rEx.swapped, shSwapped:rSh.swapped, available:available,
          suspect:dEx.suspect || dSh.suspect};
}
/* Вид на размяната. doc = само по документи (трансфер магазин→магазин в SAP,
   стоката НЕ пътува) — най-честият случай и затова подразбиращият се;
   physical = стоката пътува с бус или камион. При doc transport_mode остава
   null: няма превоз, който да се опише.
   Етикетите стоят на ЕДНО място — модалът и заглавният ред четат оттук. */
var SD_SWAP_KIND = {doc:'📄 документална', physical:'🚚 физическа'};

function openSwapLinkModal(excessLineId, shortageLineId){
  if(!isLogisticsWarehouseUser()) return;
  var find = function(id){ return sdData.find(function(x){ return String(x.id)===String(id); }); };
  var ex = find(excessLineId), sh = find(shortageLineId);
  if(!ex || !sh) return;
  var state = sdSwapLinkState(ex, sh);
  if(!state) return;
  if(state==='retry'){
    var pair = sdSwaps.filter(function(s){
      return s.status!=='closed' && String(s.from_line_id)===String(ex.id) && String(s.to_line_id)===String(sh.id);
    })[0];
    sdMarkSwapLine(pair, sh);
    return;
  }
  var info = sdSwapLinkInfo(ex, sh);
  var fmtN = function(v){ return v===null ? '—' : String(v); };
  var side = function(l, title){
    var rp = diffReports.find(function(x){ return x.id===l.report_id; }) || {};
    var q = diffQtyLabels(rp.direction);
    return '<div style="flex:1 1 160px;border:1px solid #e2e8f0;border-radius:8px;padding:8px;font-size:12px;">'+
      '<div style="font-weight:700;margin-bottom:4px;">'+title+'</div>'+
      '<div>🏪 '+esc(l.store_name||'')+'</div>'+
      '<div>'+esc(diffCategoryLabel(l.difference_category))+'</div>'+
      '<div>'+esc(q.docShort)+': '+fmtN(l.quantity)+' · '+esc(q.realShort)+': '+fmtN(l.quantity_received)+'</div>'+
      (l.comment ? '<div style="color:#64748b;white-space:normal;">💬 '+esc(l.comment)+'</div>' : '')+
    '</div>';
  };
  var canLink = info.available > 0;
  var defQty = (!info.suspect && canLink && info.shortage!==null && info.shortage>0) ? Math.min(info.available, info.shortage) : '';
  var existing = document.getElementById('sdswap-ov'); if(existing) existing.remove();
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdswap-ov"><div class="bmod" style="width:460px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">🔗 Размяна между магазини</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">'+esc(ex.material_code||'')+' · '+esc(ex.material_name||sh.material_name||'')+'</div>'+
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">'+side(ex,'Излишък (изпраща)')+side(sh,'Липса (получава)')+'</div>'+
    '<div style="font-size:12px;margin-bottom:6px;">Посока: <b>'+esc(ex.store_name||'')+'</b> → <b>'+esc(sh.store_name||'')+'</b></div>'+
    '<div id="sdswap-nums" style="font-size:12px;margin-bottom:8px;">Излишък: '+fmtN(info.excess)+' · Липса: '+fmtN(info.shortageFull)+
      (info.shSwapped>0 ? ' (разменени '+info.shSwapped+', остават '+fmtN(info.shortage)+')' : '')+
      ' · Вече разменени от излишъка: '+info.swapped+' · <b>Налично за размяна: '+info.available+'</b></div>'+
    (info.suspect ? '<div id="sdswap-suspect" style="color:#dc2626;font-weight:700;font-size:12px;margin-bottom:8px;">Проверете количеството по документ</div>' : '')+
    (!canLink ? '<div id="sdswap-why" style="color:#dc2626;font-size:12px;margin-bottom:8px;">Няма налично за размяна: излишък '+fmtN(info.excess)+', вече разменени '+info.swapped+'.</div>' : '')+
    '<label class="fl">Вид размяна</label>'+
    '<div id="sdswap-kind" style="display:flex;gap:16px;margin-bottom:4px;font-size:12.5px;">'+
      '<label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="radio" name="sdswap-kind" value="doc" checked> 📄 Документална</label>'+
      '<label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="radio" name="sdswap-kind" value="physical"> 🚚 Физическа</label>'+
    '</div>'+
    '<div style="font-size:11px;color:#64748b;margin-bottom:8px;">Документална = трансфер в SAP, стоката не пътува. Физическа = стоката тръгва с бус или камион.</div>'+
    '<label class="fl">Количество</label>'+
    '<input class="fi" id="sdswap-qty" type="number" min="0" step="any" value="'+defQty+'">'+
    '<label class="fl">Бележка (по избор)</label>'+
    '<input class="fi" id="sdswap-note" value="">'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'sdswap-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button data-ex="'+esc(String(ex.id))+'" data-sh="'+esc(String(sh.id))+'" onclick="submitSwapLink(this.dataset.ex,this.dataset.sh)"'+(canLink?'':' disabled')+
      ' style="border:none;background:'+(canLink?'#2563eb':'#94a3b8')+';color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:'+(canLink?'pointer':'not-allowed')+';">🔗 Свържи</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
/* Р4 (18.12.2026, сесия razliki-r4): размяната и swap_id на липсата — в ЕДНА
   транзакция през razliki-api (swap_link, rpc razliki_swap_link); досега бяха
   два хода и вторият можеше да падне. Проверките отгоре остават (същият текст
   преди заявката) — сървърът ги повтаря по свежите данни, плюс „моят склад“.
   Провал → червен тост с причината и модалът остава попълнен (401 — повторен
   вход и същата заявка); 409 / 404 → модалът се затваря и списъкът се опреснява. */
function submitSwapLink(excessLineId, shortageLineId){
  var find = function(id){ return sdData.find(function(x){ return String(x.id)===String(id); }); };
  var ex = find(excessLineId), sh = find(shortageLineId);
  if(!ex || !sh || sdSwapLinkState(ex, sh)!=='new') return;
  var info = sdSwapLinkInfo(ex, sh);
  var qEl = document.getElementById('sdswap-qty'), nEl = document.getElementById('sdswap-note');
  var qty = Number(String(qEl ? qEl.value : '').replace(',', '.'));
  if(!(qty > 0)){ toast('Въведете количество, по-голямо от 0','#dc2626'); return; }
  if(qty > info.available){ toast('Количеството е над наличното за размяна ('+info.available+')','#dc2626'); return; }
  if(info.shortage!==null && qty > info.shortage){ toast('Количеството е над липсата ('+info.shortage+')','#dc2626'); return; }
  /* Търси се ВЪТРЕ в наслагването (#sdswap-ov), не по цялата страница: name
     е глобално за документа и чужд radio със същото име би отговорил вместо
     нашия. Липсва ли отметнат — 'doc', както е и default-ът на колоната;
     така никога не тръгва стойност извън check-а. */
  var kEl = document.querySelector('#sdswap-ov input[name="sdswap-kind"]:checked');
  var kind = (kEl && kEl.value==='physical') ? 'physical' : 'doc';
  sdKeepScroll(sh.report_id);
  razlikiApi('swap_link', {id: sh.id, from: ex.id, qty: qty, kind: kind, note: (nEl && nEl.value.trim()) || null}).then(function(res){
    if(!res.ok){
      razlikiFail('Размяната НЕ е записана', res);
      if(res.status===409 || res.status===404){ var ov0 = document.getElementById('sdswap-ov'); if(ov0) ov0.remove(); loadStockDiff(); }
      return;
    }
    var ov = document.getElementById('sdswap-ov'); if(ov) ov.remove();
    var sw = (res.data && res.data.swap) || null;
    if(!sw || !sw.id){
      toast('Размяната е записана, но отговорът е без id — презаредете','#dc2626');
      loadStockDiff();
      return;
    }
    sdSwaps.push(sw);
    sh.swap_id = sw.id;
    /* Известието — СЛЕД успешния запис (размяната и swap_id вече са в базата).
       Fire-and-forget — падне ли push-ът, записът си остава и тостът не се сменя. */
    sdNotifySwapLinked(sw);
    toast('🔗 Размяната е свързана');
    loadStockDiff();
  });
}
/* ══ Известия по размяната (стъпка 4) ══
   Всички минават през sdNotifyInterstore, тоест са fire-and-forget: викат се
   СЛЕД успешния запис, не блокират нищо и провалът им не сменя toast-а.
   Празен получател се отсява от pushInterstoreDiff ("Няма получател").

   Кой какво получава е по едно правило: известява се СРЕЩУПОЛОЖНАТА страна
   плюс складът, когато действието е на магазин; при действие на склада —
   двата магазина. Никой не получава собственото си действие обратно. */
function sdSwapNote(s){
  return String(s && s.material_name || '');
}
function sdNotifySwapLinked(s){
  if(!s) return;
  var title = '🔗 Разлика: размяна '+(s.from_store||'')+' → '+(s.to_store||'');
  var msg = String(s.qty)+' бр. '+sdSwapNote(s)+' · '+(SD_SWAP_KIND[s.kind]||SD_SWAP_KIND.doc);
  sdNotifyInterstore(s.from_store, title, msg);
  sdNotifyInterstore(s.to_store, title, msg);
}
function sdNotifySwapSent(s){
  if(!s) return;
  var isPhys = s.kind==='physical';
  var TR = {van:'бус', truck:'камион'};
  var title = isPhys ? '🚚 Размяна: изпратено от '+(s.from_store||'')
                     : '📄 Размяна: пуснато в SAP от '+(s.from_store||'');
  var msg = isPhys ? sdSwapNote(s)+' · '+(TR[s.transport_mode]||s.transport_mode||'')
                   : sdSwapNote(s)+' · док. '+(s.sap_doc_num||'');
  sdNotifyInterstore(s.to_store, title, msg);
  sdNotifyInterstore(s.warehouse, title, msg);
}
function sdNotifySwapReceived(s){
  if(!s) return;
  var title = '📬 Размяна: прието в '+(s.to_store||'');
  sdNotifyInterstore(s.from_store, title, sdSwapNote(s));
  sdNotifyInterstore(s.warehouse, title, sdSwapNote(s));
}
function sdNotifySwapClosed(s){
  if(!s) return;
  var title = '🏁 Размяна приключена: '+(s.from_store||'')+' → '+(s.to_store||'');
  sdNotifyInterstore(s.from_store, title, sdSwapNote(s));
  sdNotifyInterstore(s.to_store, title, sdSwapNote(s));
}
function sdNotifySwapUnlinked(s){
  if(!s) return;
  var title = '✖ Размяна отменена: '+(s.from_store||'')+' → '+(s.to_store||'');
  sdNotifyInterstore(s.from_store, title, sdSwapNote(s));
  sdNotifyInterstore(s.to_store, title, sdSwapNote(s));
}

/* Повторният опит за размяна отпреди Р4, чиято липса не носи swap_id (вторият
   ход тогава е паднал). Р4: пак swap_link — сървърът вижда записаната двойка и
   пише само swap_id (rpc razliki_swap_link с retry_id). */
function sdMarkSwapLine(swap, sh){
  if(!swap || !sh) return;
  sdKeepScroll(sh.report_id);
  razlikiApi('swap_link', {id: sh.id, from: swap.from_line_id}).then(function(res){
    if(!res.ok){
      razlikiFail('Размяната е записана, но редът не е маркиран — натиснете отново', res);
      /* 409 / 404 — състоянието е друго, списъкът се опреснява; иначе
         renderStockDiff — презареждането не бива да губи локалната размяна. */
      if(res.status===409 || res.status===404) loadStockDiff(); else renderStockDiff();
      return;
    }
    sh.swap_id = swap.id;
    toast('🔗 Размяната е свързана');
    loadStockDiff();
  });
}
/* Р4 (18.12.2026): swap_id = null и DELETE на размяната — в ЕДНА транзакция
   през razliki-api (swap_unlink, rpc razliki_swap_unlink); само складът на
   размяната („моят“ — както бутонът в sdSwapPanel), и на сървъра. */
function sdUnlinkSwap(swapId){
  var s = sdSwaps.find(function(x){ return String(x.id)===String(swapId); });
  if(!s || s.status!=='linked' || !isLogisticsWarehouseUser() || s.warehouse!==currentUser.store_name) return;
  if(!confirm('Развържи размяната '+s.from_store+' → '+s.to_store+'?')) return;
  var sh = sdData.find(function(x){ return String(x.id)===String(s.to_line_id); });
  sdKeepScroll(sh ? sh.report_id : null);
  razlikiApi('swap_unlink', {id: s.id}).then(function(res){
    if(!res.ok){ razlikiFail('Развързването НЕ мина', res); if(res.status===409 || res.status===404) loadStockDiff(); return; }
    if(sh && String(sh.swap_id||'')===String(s.id)) sh.swap_id = null;
    sdSwaps = sdSwaps.filter(function(x){ return x.id!==s.id; });
    toast('✖ Размяната е развързана');
    sdNotifySwapUnlinked(s);
    loadStockDiff();
  });
}
/* Приключване от склада, само при received: размяната -> closed, после
   всеки ред по sdCloseSwapLineFate — покритият -> received (като „Прието
   обратно"; store_response не се пипа), непокритият остава 'new' с остатък
   (02.12.2026), покритият с друга отворена размяна чака нея.
   От Р4 (18.12.2026) записите са на сървъра в една транзакция (swap_close);
   тук sdCloseSwapLineFate служи само за текста на потвърждението. Бланка,
   чиито редове са вече всички received, се затваря там
   (razliki_report_close_if_done). */
/* Какво става с ЕДИН ред при приключване на размяна s (02.12.2026):
     'close' — разликата е покрита от сумата на всички размени по реда и
               друга отворена размяна по него няма → received;
     'open'  — непокрит (остатък > 0) → остава 'new', ходът е на склада;
     'wait'  — покрит, но има и друга отворена размяна → остава, докато и
               тя не се приключи (тогава тя го затваря);
     'gone'  — редът не е зареден → старото поведение (received), защото
               остатъкът е непроверим, а складът е потвърдил размяната.
   left — остатъкът при 'open'. */
function sdCloseSwapLineFate(s, l, id){
  /* Другата отворена размяна се търси в целия sdSwaps по id — и за незареден
     ред (старата защита за излишък, който захранва и друга размяна). */
  var mine = function(x){ return String(x.id)!==String(s.id) && x.status!=='closed'; };
  if(!l){
    var gid = String(id), gOpen = sdSwaps.some(function(x){ return mine(x) && (String(x.from_line_id)===gid || String(x.to_line_id)===gid); });
    return { fate: gOpen ? 'wait' : 'gone', left: null };
  }
  var list = sdSwapsForLine(l);
  var otherOpen = list.some(mine);
  var r = sdSwapRemainder(l, list);
  if(r.left!==null && r.left > 0) return { fate: 'open', left: r.left, swapped: r.swapped, diff: r.diff };
  return { fate: otherOpen ? 'wait' : 'close', left: 0 };
}
function sdCloseSwap(swapId){
  var s = sdSwaps.find(function(x){ return String(x.id)===String(swapId); });
  if(!s || s.status!=='received' || !isLogisticsWarehouseUser() || s.warehouse!==currentUser.store_name) return;
  var find = function(id){ return sdData.find(function(x){ return String(x.id)===String(id); }); };
  var fromL = find(s.from_line_id), toL = find(s.to_line_id);
  var fFrom = sdCloseSwapLineFate(s, fromL, s.from_line_id), fTo = sdCloseSwapLineFate(s, toL, s.to_line_id);
  /* Потвърждението казва какво ще стане с всеки ред — не „и двата". */
  var says = function(f, store){
    if(f.fate==='open') return 'Редът на '+store+' остава отворен — остават '+f.left+' бр.';
    if(f.fate==='wait') return 'Редът на '+store+' остава отворен до приключване на другата му размяна.';
    return 'Редът на '+store+' става приключен.';
  };
  var msg = (fFrom.fate!=='open' && fFrom.fate!=='wait' && fTo.fate!=='open' && fTo.fate!=='wait')
    ? 'И двата реда стават приключени.'
    : says(fFrom, s.from_store)+'\n'+says(fTo, s.to_store);
  if(!confirm('Приключи размяната '+s.from_store+' → '+s.to_store+'?\n'+msg)) return;
  sdKeepScroll(toL ? toL.report_id : null);
  /* Р4 (18.12.2026, сесия razliki-r4): размяната, двата реда и бланките — в
     ЕДНА транзакция през razliki-api (swap_close, rpc razliki_swap_close);
     досега бяха 4 заявки и можеше да остане размяна 'closed' с неприключен
     ред. Съдбата на всеки ред (покрит → received; с остатък → отговорът на
     склада пада и се дописва в warehouse_comment, решение 02.12.2026; чака
     друга размяна → нищо) се смята на сървъра от прочетени наново редове и
     размени — rzCloseSwapLineFate / rzCloseSwapLinePatch (= sdCloseSwapLineFate
     и някогашния reopenLine), без „gone“ за незареден ред. Бланките — по общото
     правило razliki_report_close_if_done. Известието — само след успеха. */
  razlikiApi('swap_close', {id: s.id}).then(function(res){
    if(!res.ok){
      razlikiFail('Размяната НЕ е приключена', res);
      if(res.status===409 || res.status===404) loadStockDiff(); else renderStockDiff();
      return;
    }
    var d = res.data || {}, sw = d.swap || {};
    s.status = 'closed'; s.closed_by = sw.closed_by || null; s.closed_at = sw.closed_at || null;
    sdNotifySwapClosed(s);
    var f = d.fates || {};
    var left = [[f.from, s.from_store], [f.to, s.to_store]].filter(function(x){ return x[0] && x[0].fate==='open'; })
      .map(function(x){ return 'остават '+x[0].left+' при '+x[1]; });
    toast('🏁 Размяната е приключена'+(left.length ? ' · '+left.join(' · ') : ''));
    loadStockDiff();
  });
}
/* "🔗 Размяна: A → B · qty бр. · статус" - един ред, общ за панела, главната
   таблица и стъпка 3. */
function sdSwapHeadline(s){
  var TR = {van:'бус', truck:'камион'};
  var st = s.status==='linked' ? 'чака изпращане от '+s.from_store :
           s.status==='sent' ? 'изпратено'+(s.transport_mode ? ' ('+(TR[s.transport_mode]||s.transport_mode)+')' : '') :
           s.status==='received' ? 'прието в '+s.to_store :
           s.status==='closed' ? 'приключена' : String(s.status||'');
  /* Видът стои ПРЕДИ статуса: „чака изпращане" значи съвсем различно нещо при
     документална размяна (чака се трансферът в SAP) и при физическа (чака се
     бусът). Колоната е NOT NULL DEFAULT 'doc', тоест празно тук значи стар
     обект в паметта, не ред без вид — затова fallback-ът е 'doc'. */
  var kd = SD_SWAP_KIND[s.kind] || SD_SWAP_KIND.doc;
  return '🔗 Размяна: '+esc(s.from_store||'')+' → '+esc(s.to_store||'')+' · '+esc(String(s.qty))+' бр. · '+esc(kd)+' · '+esc(st);
}
/* Страната на МАГАЗИНА по размяна — огледало на sdIsInterstoreStoreSide(), но
   спрямо from_store / to_store на самата размяна, а не спрямо бланката: при
   размяна двата магазина са от РАЗНИ бланки и редът, по който се рендира
   панелът, може да е чуждият.
   canSubmitDiff() носи същия списък роли като canEditSD() — тук няма ред, на
   който да се подаде, а проверката за „сторна по грешен прием" (единствената
   разлика между двете) не важи за междускладова размяна.
   Цвети/admin отпада сама: store_name е „Централен офис", а assignedStores()
   за глобален потребител връща null. */
function sdIsSwapStoreSide(s, side){
  if(!s || !currentUser) return false;
  if(isLogisticsWarehouseUser() || !canSubmitDiff()) return false;
  var store = side==='from' ? s.from_store : s.to_store;
  if(!store) return false;
  var mine = assignedStores() || [];
  return currentUser.store_name===store || mine.indexOf(store)>=0;
}

/* Закъсняла размяна: изпратена е, но никой не я е приел от повече от
   SD_SWAP_LATE_DAYS дни. Важи за ДВАТА вида — документалната също засяда,
   само че в SAP, а не на рампата.
   Границата е СТРОГА: точно 5 дни още не е закъснение, 5 дни и час е. */
var SD_SWAP_LATE_DAYS = 5;
function sdSwapLateDays(s){
  if(!s || !s.sent_at) return null;
  var t = new Date(s.sent_at);
  if(isNaN(t.getTime())) return null;
  return Math.floor((Date.now() - t.getTime()) / 86400000);
}
function sdSwapIsLate(s){
  if(!s || s.status!=='sent') return false;
  var d = sdSwapLateDays(s);
  return d !== null && d > SD_SWAP_LATE_DAYS;
}

/* Един модал за двата вида — полетата за превоз и дата се рендират САМО при
   physical. Два модала биха значели две места, на които се пише едно и също
   тяло на PATCH-а, и разминаването е въпрос на време. */
var SD_SWAP_TRANSPORT = {van:'🚐 бус', truck:'🚚 камион'};
function openSwapSentModal(swapId){
  var s = sdSwaps.find(function(x){ return String(x.id)===String(swapId); });
  if(!s || s.status!=='linked' || !sdIsSwapStoreSide(s,'from')) return;
  var isPhys = s.kind==='physical';
  var existing = document.getElementById('sdsent-ov'); if(existing) existing.remove();
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdsent-ov"><div class="bmod" style="width:400px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">'+(isPhys?'🚚 Изпращане към '+esc(s.to_store||''):'📄 Пускане в SAP')+'</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">'+esc(s.material_code||'')+' · '+esc(s.material_name||'')+' · '+esc(String(s.qty))+' бр.</div>'+
    (isPhys
      ? '<label class="fl">Превоз</label>'+
        '<div id="sdsent-mode-wrap" style="display:flex;gap:16px;margin-bottom:8px;font-size:12.5px;">'+
          '<label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="radio" name="sdsent-mode" value="van"> 🚐 Бус</label>'+
          '<label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="radio" name="sdsent-mode" value="truck"> 🚚 Камион</label>'+
        '</div>'+
        '<label class="fl">Дата на изпращане</label>'+
        '<input class="fi" id="sdsent-date" type="date" value="'+esc(today())+'">'
      : '<div style="font-size:11.5px;color:#64748b;margin-bottom:8px;">Стоката не пътува — само трансферът в SAP.</div>')+
    '<label class="fl">'+(isPhys?'SAP номер на документа':'SAP номер на трансфера')+'</label>'+
    '<input class="fi" id="sdsent-sap" value="">'+
    '<label class="fl">Бележка (по избор)</label>'+
    '<input class="fi" id="sdsent-note" value="">'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'sdsent-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button data-sid="'+esc(String(s.id))+'" onclick="submitSwapSent(this.dataset.sid)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">'+(isPhys?'🚚 Изпратено':'📄 Пуснато в SAP')+'</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
/* PATCH-ът е ЕДИН, но тялото се различава: при doc transport_mode изобщо НЕ
   влиза в обекта (не се праща null) — стоката не пътува и няма превоз, който
   да се опише. Проверката е закована в теста с „ключът липсва", не със
   „стойността е null".
   sent_at при physical е ОБЯД по избраната дата, не полунощ: изпращането е
   дата, не момент, а обяд оцелява и при часови пояс, и при смяна на лятно
   време, без да се измести денят при обратното четене.
   Р4 (18.12.2026): тялото (кой / кога, обяда по София, дописаната бележка)
   смята сървърът — razliki-api swap_sent (rzSwapSentPatch), условен запис
   само при 'linked' и само от обекта-изпращач. Тук — същите проверки преди
   заявката; провал → модалът остава попълнен. */
function submitSwapSent(swapId){
  var s = sdSwaps.find(function(x){ return String(x.id)===String(swapId); });
  if(!s || s.status!=='linked' || !sdIsSwapStoreSide(s,'from')) return;
  var isPhys = s.kind==='physical';
  var sapEl = document.getElementById('sdsent-sap');
  var sap = String(sapEl ? sapEl.value : '').trim();
  var mode = null;
  if(isPhys){
    var mEl = document.querySelector('#sdsent-ov input[name="sdsent-mode"]:checked');
    mode = mEl ? mEl.value : null;
    if(!mode){ toast('Изберете превоз — бус или камион','#dc2626'); return; }
  }
  if(!sap){ toast('Въведете SAP номер на документа','#dc2626'); return; }
  var date = null;
  if(isPhys){
    var dEl = document.getElementById('sdsent-date');
    date = String(dEl ? dEl.value : '').trim() || today();
  }
  /* Бележката се ДОПИСВА към тази от свързването (на сървъра) — складът е
     писал защо е свързал двойката, магазинът добавя как е изпратил. Празно
     поле не пипа колоната изобщо. */
  var nEl = document.getElementById('sdsent-note');
  var txt = String(nEl ? nEl.value : '').trim();
  var toL = sdData.find(function(x){ return String(x.id)===String(s.to_line_id); });
  var fromL = sdData.find(function(x){ return String(x.id)===String(s.from_line_id); });
  sdKeepScroll(fromL ? fromL.report_id : (toL ? toL.report_id : null));
  razlikiApi('swap_sent', {id: s.id, sap: sap, mode: isPhys ? mode : null, date: date, note: txt || null}).then(function(res){
    if(!res.ok){
      razlikiFail('Изпращането НЕ е записано', res);
      if(res.status===409 || res.status===404){ var ov0 = document.getElementById('sdsent-ov'); if(ov0) ov0.remove(); loadStockDiff(); }
      return;
    }
    var ov = document.getElementById('sdsent-ov'); if(ov) ov.remove();
    toast(isPhys ? '🚚 Изпратено към '+s.to_store : '📄 Пуснато в SAP');
    /* Локалното копие носи стойностите от сървъра — известието трябва да
       каже с какво е изпратено и с кой документ. */
    var sw = (res.data && res.data.swap) || {};
    s.status = 'sent'; s.sap_doc_num = sw.sap_doc_num || sap; s.sent_by = sw.sent_by || null; s.sent_at = sw.sent_at || null;
    if(sw.note !== undefined) s.note = sw.note;
    if(isPhys) s.transport_mode = sw.transport_mode || mode;
    sdMarkDiffTask(s.from_store);
    sdNotifySwapSent(s);
    loadStockDiff();
  });
}
/* Приемането е едно и също действие за двата вида — различава се само
   етикетът на бутона. Р4 (18.12.2026): през razliki-api swap_receive —
   условен запис само при 'sent' и само от обекта-получател; кой / кога —
   от сървъра. */
function sdReceiveSwap(swapId){
  var s = sdSwaps.find(function(x){ return String(x.id)===String(swapId); });
  if(!s || s.status!=='sent' || !sdIsSwapStoreSide(s,'to')) return;
  var q = s.kind==='physical'
    ? 'Потвърди, че стоката от '+s.from_store+' е получена?'
    : 'Потвърди, че трансферът от '+s.from_store+' е приет в SAP?';
  if(!confirm(q)) return;
  var toL = sdData.find(function(x){ return String(x.id)===String(s.to_line_id); });
  sdKeepScroll(toL ? toL.report_id : null);
  razlikiApi('swap_receive', {id: s.id}).then(function(res){
    if(!res.ok){ razlikiFail('Приемането НЕ е записано', res); if(res.status===409 || res.status===404) loadStockDiff(); return; }
    toast('📬 Прието в '+s.to_store);
    var sw = (res.data && res.data.swap) || {};
    s.status = 'received'; s.received_by = sw.received_by || null; s.received_at = sw.received_at || null;
    sdMarkDiffTask(s.to_store);
    sdNotifySwapReceived(s);
    loadStockDiff();
  });
}
/* Панелът на реда в колона "Отговор на склада".
   Магазините действат по СВОЯТА страна и според вида на размяната:
     linked, изпращачът  → „📄 ПУСНАТО В SAP" / „🚚 ИЗПРАТЕНО КЪМ X";
     sent, получателят   → „📄 ПРИЕТО В SAP" / „📬 ПРИЕТО ОТ X";
     sent, изпращачът    → текст „чака X";
     received, и двамата → „чака приключване от склада".
   Складът (своята размяна): „✖ Развържи" при linked, „🏁 Приключи" при
   received — както досега. Цвети/admin — само четене.
   Закъснялата размяна изнася целия панел в червено, за ВСИЧКИ роли: това е
   сигнал, не бутон, и трябва да го вижда и този, който не може да го оправи. */
function sdSwapPanel(line){
  var list = sdSwapsForLine(line);
  if(!list.length) return '';
  return list.map(function(s){
    var late = sdSwapIsLate(s);
    var h = '<div data-sdswap="'+esc(String(s.id))+'"'+(late?' data-sdswap-late="1"':'')+
      ' style="margin-top:4px;border:1px solid '+(late?'#fca5a5':'#fde68a')+';background:'+(late?'#fef2f2':'#fffbeb')+
      ';border-radius:6px;padding:4px 6px;font-size:10.5px;color:'+(late?'#991b1b':'#92400e')+';white-space:normal;">'+
      '<div style="font-weight:700;">'+sdSwapHeadline(s)+'</div>';
    if(late){
      h += '<div style="color:#dc2626;font-weight:700;">⚠ изпратено преди '+sdSwapLateDays(s)+' дни, не е прието</div>';
    }
    /* Ред 2: подробностите по изпращането. При doc няма превоз, който да се
       покаже — остават документът и датата. */
    if(s.status==='sent' || s.status==='received'){
      var when = s.status==='sent' ? s.sent_at : s.received_at;
      var bits = [];
      if(s.kind==='physical' && s.transport_mode) bits.push(SD_SWAP_TRANSPORT[s.transport_mode]||esc(s.transport_mode));
      if(s.kind==='physical'){
        if(when) bits.push(sdFmtDateTime(when));
        if(s.sap_doc_num) bits.push('док. '+esc(s.sap_doc_num));
      } else {
        if(s.sap_doc_num) bits.push('док. '+esc(s.sap_doc_num));
        if(when) bits.push(sdFmtDateTime(when));
      }
      if(bits.length) h += '<div>'+bits.join(' · ')+'</div>';
      if(s.note) h += '<div style="color:#1e293b;">💬 '+esc(s.note)+'</div>';
    }
    /* ⚠: размяната е записана, но редът с липсата не носи swap_id (вторият
       ход на свързването е паднал). Виждат го само тези, при които редът с
       липсата е зареден. */
    var toL = sdData.find(function(x){ return String(x.id)===String(s.to_line_id); });
    if(s.status!=='closed' && toL && String(toL.swap_id||'')!==String(s.id)){
      h += '<div data-sdswap-warn="1" style="color:#dc2626;font-weight:700;">⚠ Редът с липсата не е маркиран</div>';
    }
    var isPhys = s.kind==='physical';
    var isFrom = sdIsSwapStoreSide(s,'from');
    var isTo   = sdIsSwapStoreSide(s,'to');
    var mkBtn = function(label,color,onclick){
      return '<div style="margin-top:3px;"><button data-sid="'+esc(String(s.id))+'" onclick="'+onclick+
        '" style="border:none;background:'+color+';color:#fff;border-radius:5px;padding:3px 8px;font-size:10.5px;font-weight:600;cursor:pointer;">'+label+'</button></div>';
    };
    var note = function(txt){ return '<div style="margin-top:3px;color:#94a3b8;">'+txt+'</div>'; };
    if(s.status==='linked' && isFrom){
      h += isPhys
        ? mkBtn('🚚 ИЗПРАТЕНО КЪМ '+esc(String(s.to_store||'').toUpperCase()),'#2563eb','openSwapSentModal(this.dataset.sid)')
        : mkBtn('📄 ПУСНАТО В SAP','#7c3aed','openSwapSentModal(this.dataset.sid)');
    }
    if(s.status==='sent' && isTo){
      h += isPhys
        ? mkBtn('📬 ПРИЕТО ОТ '+esc(String(s.from_store||'').toUpperCase()),'#0d9488','sdReceiveSwap(this.dataset.sid)')
        : mkBtn('📄 ПРИЕТО В SAP','#7c3aed','sdReceiveSwap(this.dataset.sid)');
    }
    /* Само КОГО чака. Превозът, датата и документът стоят на ред 2 малко
       по-горе — изписани и тук, даваха три реда за едно и също. */
    if(s.status==='sent' && isFrom){
      h += note('чака '+esc(s.to_store||''));
    }
    if(s.status==='received' && (isFrom || isTo)){
      h += note('прието в '+esc(s.to_store||'')+' · чака приключване от склада');
    }
    var mine = isLogisticsWarehouseUser() && s.warehouse===currentUser.store_name;
    if(mine && s.status==='linked'){
      h += '<button data-sid="'+esc(String(s.id))+'" onclick="sdUnlinkSwap(this.dataset.sid)" style="margin-top:3px;border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:5px;padding:2px 8px;font-size:10.5px;font-weight:600;cursor:pointer;">✖ Развържи</button>';
    }
    if(mine && s.status==='received'){
      h += '<button data-sid="'+esc(String(s.id))+'" onclick="sdCloseSwap(this.dataset.sid)" style="margin-top:3px;border:none;background:#16a34a;color:#fff;border-radius:5px;padding:2px 8px;font-size:10.5px;font-weight:600;cursor:pointer;">🏁 Приключи размяната</button>';
    }
    return h + '</div>';
  }).join('') + sdSwapRemainderHtml(line);
}
/* Главната таблица: само текстов ред за всяка размяна, без бутони; накрая —
   остатъкът (оттук и в Excel, през sdHtmlText). */
function sdSwapSummary(line){
  return sdSwapsForLine(line).map(function(s){
    return '<div style="margin-top:3px;font-size:10.5px;color:#92400e;font-weight:600;white-space:normal;">'+sdSwapHeadline(s)+'</div>';
  }).join('') + sdSwapRemainderHtml(line);
}

/* ══ „Действия на магазините" — работен изглед САМО за логистичния склад ══

   Складът досега трябваше да обходи всяка бланка, за да види какво се е
   случило по нея. Тази карта събира събитията от ВЕЧЕ ЗАРЕДЕНИТЕ данни
   (sdData / diffReports / sdSwaps) и ги подрежда по време, най-новото отгоре.
   НУЛА нови заявки — това е пренареждане на наличното, не нов източник.

   ОГРАНИЧЕНИЕТО, което идва оттам: показва се само каквото е заредено за
   ТЕКУЩИЯ sdFilter. Бланка, паднала в „приключени" при филтър „чакащи", няма
   да даде събитие. Прието е съзнателно — алтернативата е отделна заявка на
   всеки рендер за изглед, който се отваря рядко.

   Не влиза нито в главната таблица, нито в печата: това е работен изглед за
   един човек, не документ.

   Периодът е чип (правило 11: чиповете се рендират ВИНАГИ, включително при
   нула събития — иначе от „няма нищо" не може да се излезе към по-широк
   прозорец). */
var SD_ACTIONS_DAYS = [[1,'Днес'],[3,'3 дни'],[7,'7 дни']];
var sdActionsDays = 3;
var sdActionsOpen = true;
function sdSetActionsDays(n){
  sdActionsDays = parseInt(n,10) || 3;
  sdKeepScroll();
  renderStockDiff();
}
function sdToggleActions(){
  sdActionsOpen = !sdActionsOpen;
  sdKeepScroll();
  renderStockDiff();
}
/* Скок до бланката — през СЪЩЕСТВУВАЩАТА котва (sdKeepScroll + sdRestoreScroll
   в края на renderStockDiff), а не нов механизъм за скрол. */
function sdActionsGoto(repId){
  if(!repId) return;
  sdOpenReportsView(); /* бланката е в изгледа „Бланки“ */
  sdKeepScroll(repId);
  renderStockDiff();
}
/* Събитията към МОЯ склад, подредени по време низходящо. Всяко носи
   { at, repId, who, what, red }. */
function sdCollectActions(){
  if(!isLogisticsWarehouseUser()) return [];
  var me = currentUser.store_name;
  var cut = Date.now() - sdActionsDays*86400000;
  var out = [];
  var repOf = function(id){ return diffReports.find(function(x){ return x.id===id; }); };
  var mineRep = function(rp){ return rp && rp.direction==='interstore' && rp.counterpart===me; };
  var add = function(at, repId, who, what, red){
    if(!at) return;
    var t = new Date(at);
    if(isNaN(t.getTime()) || t.getTime() < cut) return;
    out.push({at:at, ms:t.getTime(), repId:repId, who:who, what:what, red:!!red});
  };
  var SR = {accepted:'✅ ПРИЕТО', sap_accepted:'📄 Прието в SAP', sap_done:'📄 Пуснато в SAP', no_stock:'⛔ Няма наличност в логистика', sent_back:'📄 Изписано към склада'};
  sdData.forEach(function(l){
    var rp = repOf(l.report_id);
    if(!mineRep(rp) || sdWhHidesLine(l, rp)) return;
    var art = l.material_name || l.material_code || '';
    if(l.store_response && l.store_response_at){
      add(l.store_response_at, l.report_id, rp.store_name,
          (sdIsLateReceive(l) ? '📦 получено междувременно' : (SR[l.store_response]||l.store_response))+(l.store_response==='sent_back'&&sdSentBackDocText(l)?' '+sdSentBackDocText(l):'')+' · '+art+(l.store_response_by?' · '+l.store_response_by:''),
          l.store_response==='no_stock');
    }
    /* „Приел е МАГАЗИНЪТ" — не складът. Разпознава се по данните, които има:
       приемането от магазина пише store_response='accepted' (и то вече е
       събитие по-горе), а „Прието обратно" от склада оставя store_response
       ='sap_done'. Остава третият случай — ред, приключен БЕЗ store_response:
       или стар запис отпреди колоната, или затваряне на размяна от самия
       склад. Второто се отсява по наличието на размяна по реда. */
    if(l.status==='received' && l.completed_at && !l.store_response && !sdSwapsForLine(l).length){
      add(l.completed_at, l.report_id, rp.store_name, '✅ ПРИЕТО · '+art, false);
    }
    if(l.store_corrected_at){
      add(l.store_corrected_at, l.report_id, rp.store_name, '✏️ коригира количество/код · '+art, false);
    }
  });
  var TR = {van:'бус', truck:'камион'};
  sdSwaps.forEach(function(sw){
    if(sw.warehouse !== me) return;
    var art = sw.material_name || sw.material_code || '';
    var fromL = sdData.find(function(x){ return String(x.id)===String(sw.from_line_id); });
    var toL   = sdData.find(function(x){ return String(x.id)===String(sw.to_line_id); });
    if(sw.sent_at){
      var how = sw.kind==='physical'
        ? 'изпратено'+(sw.transport_mode?' ('+(TR[sw.transport_mode]||sw.transport_mode)+')':'')
        : 'пуснато в SAP';
      add(sw.sent_at, fromL?fromL.report_id:(toL?toL.report_id:null), sw.from_store,
          '🔗 '+how+' → '+sw.to_store+' · '+art, false);
    }
    if(sw.received_at){
      add(sw.received_at, toL?toL.report_id:(fromL?fromL.report_id:null), sw.to_store,
          '🔗 прието от '+sw.from_store+' · '+art, false);
    }
  });
  out.sort(function(a,b){ return b.ms - a.ms; });
  return out;
}
/* ИД № на бланката в реда на „Действия на магазините" (складът търси по него). */
function sdActionsIdHtml(repId){
  var rp = repId!=null ? diffReports.find(function(x){ return String(x.id)===String(repId); }) : null;
  return rp && rp.outbound_doc ? ' · <span class="sd-act-id">ИД '+esc(rp.outbound_doc)+'</span>' : '';
}
function sdActionsCard(){
  if(!isLogisticsWarehouseUser()) return '';
  var items = sdCollectActions();
  var chips = SD_ACTIONS_DAYS.map(function(d){
    var a = sdActionsDays===d[0];
    return '<button data-d="'+d[0]+'" onclick="sdSetActionsDays(this.dataset.d)" style="border:1px solid '+(a?'#2563eb':'#e2e8f0')+';background:'+(a?'#eff6ff':'#fff')+';color:'+(a?'#2563eb':'#64748b')+';border-radius:20px;padding:3px 11px;font-size:11px;font-weight:600;cursor:pointer;">'+d[1]+'</button>';
  }).join('');
  var h = '<div id="sd-actions-card" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin-bottom:14px;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">'+
      '<div style="font-size:14px;font-weight:700;color:#334155;">📋 Действия на магазините ('+items.length+')</div>'+
      '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">'+chips+
        '<button onclick="sdToggleActions()" style="border:1px solid #e2e8f0;background:#fff;color:#475569;border-radius:5px;padding:3px 10px;font-size:11px;font-weight:600;cursor:pointer;">'+(sdActionsOpen?'скрий':'покажи')+'</button>'+
      '</div>'+
    '</div>';
  if(!sdActionsOpen) return h+'</div>';
  if(!items.length){
    return h+'<div style="margin-top:8px;font-size:12px;color:#94a3b8;">Няма действия за периода</div></div>';
  }
  h += '<div style="margin-top:8px;display:flex;flex-direction:column;gap:3px;">';
  items.forEach(function(it){
    h += '<button data-rid="'+esc(String(it.repId||''))+'" onclick="sdActionsGoto(this.dataset.rid)" style="text-align:left;border:1px solid #e2e8f0;background:#fff;border-radius:6px;padding:5px 8px;font-size:11.5px;cursor:pointer;color:'+(it.red?'#dc2626':'#334155')+';'+(it.red?'font-weight:600;':'')+'">'+
      '<b>'+esc(it.who||'')+'</b>'+sdActionsIdHtml(it.repId)+' · '+esc(it.what||'')+
      ' <span style="color:#94a3b8;font-weight:400;">· '+sdFmtDateTime(it.at)+'</span></button>';
  });
  return h+'</div></div>';
}

/* Бланките, които се виждат при текущите филтри (посока, магазин, търсене). ЕДНО място за
   броенето: заглавието на секцията и превключвателят „Бланки …“ показват едно и също число. */
function sdFilteredReports(){
  var allVisible = sdVisibleUnreviewedReports().concat(sdVisibleEmailPendingReports());
  var unreviewed = allVisible.slice();
  /* Подтаб по посока - Доставчик / Междускладов трансфер (искане на Цвети:
     двата потока да не се смесват в един списък). */
  if(sdDirTabsActive()){
    unreviewed = unreviewed.filter(function(r){ return (r.direction||'supplier') === sdDirTab; });
  }
  /* „Само чакащите мен" (sdOnlyWaitingBarHtml) — бланките с ред, който Бюлетинът брои. */
  if(sdOnlyWaitingOn()){
    var waitIds = sdBulWaitingReportIds();
    unreviewed = unreviewed.filter(function(r){ return waitIds[String(r.id)] === 1; });
  }
  /* „🏢 Ход: ЦО" (етап 6а) — бланките с ред, по който ходът е на ЦО. */
  if(sdCOTurnOn()){
    var coIds = sdCOTurnReportIds(unreviewed);
    unreviewed = unreviewed.filter(function(r){ return coIds[String(r.id)] === 1; });
  }
  /* Чиповете на склада (етап 6в-1) — бланките с поне един ред от избрания вид. */
  if(sdWhChipOn()){
    var whIds = sdWhChipReportIds(unreviewed, sdWhChipOn());
    unreviewed = unreviewed.filter(function(r){ return whIds[String(r.id)] === 1; });
  }
  /* Чип по магазин + свободно търсене - същите контроли като за таблицата
     по-долу, за да не се търси на две различни места. */
  if(sdStoreFilter){
    unreviewed = unreviewed.filter(function(r){ return r.store_name === sdStoreFilter; });
  }
  if(sdSearch){
    var qRep = sdSearch.toLowerCase();
    unreviewed = unreviewed.filter(function(r){
      var lines = sdReportLinesShown(r);
      var hay = [r.store_name,r.counterpart,r.document_number,r.outbound_doc,r.general_comment,r.submitted_by]
        .concat(lines.map(function(l){ return [l.material_code,l.material_name,l.comment,l.resolution_comment,l.zstr_number].join(' '); }))
        .join(' ').toLowerCase();
      return hay.indexOf(qRep) !== -1;
    });
  }
  return { all: allVisible, list: unreviewed };
}
function sdReportsCount(){ return sdFilteredReports().list.length; }

/* ── Секция с подадени бланки (чакат преглед) ── */
/* Заглавието (25.11.2026, razliki-dovarshvane — решение на Тенчо): складът не
   „преглежда" бланки, той им отговаря. Офисът и обектът — както досега.
   Броячът в скобите е общ. */
function sdReportsSectionTitle(){
  return isLogisticsWarehouseUser() ? '📥 Бланки към склада — чакат отговор' : '🆕 Нови подадени бланки — чакат преглед';
}
function renderDiffReportsSection(){
  /* Горе стоят непрегледаните И решените, които чакат имейл (email_pending).
     Броячите за „непрегледани" НЕ ги виждат — те ползват само
     sdVisibleUnreviewedReports. */
  var fr = sdFilteredReports();
  var allVisible = fr.all, unreviewed = fr.list;
  if(!unreviewed.length){
    /* Има непрегледани бланки, но текущите филтри ги крият - казваме го явно,
       вместо секцията просто да изчезне и да изглежда, че няма нищо за преглед. */
    if(allVisible.length && (sdStoreFilter || sdSearch)){
      return '<div style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;padding:10px 14px;margin-bottom:14px;font-size:12px;color:#5b21b6;">'+
        (isLogisticsWarehouseUser()
          ? '📥 Има '+allVisible.length+' '+(allVisible.length===1?'бланка':'бланки')+' към склада, но нито една не отговаря на текущия филтър. '
          : '🆕 Има '+allVisible.length+' непрегледан'+(allVisible.length===1?'а бланка':'и бланки')+', но нито една не отговаря на текущия филтър. ')+
        '<button onclick="sdClearFilters()" style="border:none;background:#7c3aed;color:#fff;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:600;cursor:pointer;margin-left:6px;">Изчисти филтъра</button></div>';
    }
    return '';
  }
  /* Подредба по дата на подаване, НАЙ-СТАРИТЕ ОТГОРЕ (решение на Тенчо,
     21.10.2026, по отговора на Цвети): преглежда се по реда на подаване.
     Коригираната от магазина бланка вече НЕ изскача отгоре - тя си остава
     отличена с жълтата рамка и „✏️ КОРИГИРАНА" на мястото си. */
  /* Бланка, на която складът вече е отговорил напълно (всички редове имат
     warehouse_response), слиза надолу - вече не е спешна за преглед, чака
     магазина да потвърди получаването. */
  function warehouseFullyResponded(repId){
    var lines = sdData.filter(function(x){return x.report_id===repId;});
    var rp = diffReports.find(function(x){return x.id===repId;});
    /* Насочен ред (етап 5а) не чака склада — броим го за „отговорен“. */
    return lines.length>0 && lines.every(function(l){return !!l.warehouse_response || sdLineRoutedHere(l, rp);});
  }
  unreviewed = unreviewed.slice().sort(function(a,b){
    /* Решените, които чакат само имейл, са след още непрегледаните. */
    if(!!a.reviewed !== !!b.reviewed) return a.reviewed ? 1 : -1;
    var aResponded = warehouseFullyResponded(a.id);
    var bResponded = warehouseFullyResponded(b.id);
    if(aResponded&&!bResponded)return 1;
    if(bResponded&&!aResponded)return -1;
    /* created_at възходящо; при равни - id, за стабилен ред (заявката идва
       created_at.desc, тоест „return 0" би оставил най-новите отгоре). */
    var ac=String(a.created_at||''), bc=String(b.created_at||'');
    if(ac!==bc) return ac<bc ? -1 : 1;
    var ai=Number(a.id), bi=Number(b.id);
    if(!isNaN(ai) && !isNaN(bi) && ai!==bi) return ai-bi;
    return String(a.id)<String(b.id) ? -1 : (String(a.id)>String(b.id) ? 1 : 0);
  });
  var h='<div style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;padding:14px;margin-bottom:14px;">';
  h+='<div style="font-size:14px;font-weight:700;color:#5b21b6;margin-bottom:10px;">'+sdReportsSectionTitle()+' ('+unreviewed.length+(unreviewed.length!==allVisible.length?' от '+allVisible.length:'')+')'+
     (sdDirTabsActive()?' <span style="font-weight:500;color:#7c3aed;">· '+diffDirShortLabel(sdDirTab)+'</span>':'')+'</div>';
  unreviewed.forEach(function(rep){
    var lines = sdReportLinesShown(rep);
    var wasCorrected = lines.some(function(l){return !!l.store_corrected_at;});
    /* Прогрес по бланката - колко реда вече са решени от Цвети. Без това
       трябваше да се изчете всеки ред, за да се разбере докъде е стигнала. */
    /* При междускладов трансфер решение от Цвети няма изобщо - прогресът там
       е "колко реда е потвърдила отсрещната страна" (status='received').
       Иначе картата вечно пишеше "⬜ 0/N — недокосната" за поток, който
       върви и по който складът вече е отговорил. */
    var repIsInterstore = (rep.direction==='interstore');
    /* МО1б: „Между обекти“ — като междускладовата, прогресът е затворените редове. */
    var repIsBs = sdIsBsRep(rep);
    var doneCount = (repIsInterstore || repIsBs)
      ? lines.filter(function(l){return l.status==='received';}).length
      : lines.filter(function(l){return !!l.type;}).length;
    var totalCount = lines.length;
    /* „✅ Приключена“ (30.12.2026) — и без отворен ред, който складът не вижда
       (насочен към ЦО / регионалния, sdWhHidesLine): бланката още не е приключена. */
    var repAllClosed = repIsInterstore && totalCount > 0 && doneCount === totalCount &&
      !sdData.some(function(x){ return x.report_id === rep.id && x.status !== 'received'; });
    var inProgress = doneCount > 0 && doneCount < totalCount;
    var pct = totalCount ? Math.round(doneCount*100/totalCount) : 0;
    /* id-то е котвата, към която се връщаме след пре-рендиране (виж sdKeepScroll) */
    h+='<div id="diff-rep-'+rep.id+'" style="background:#fff;border:1px solid '+(wasCorrected?'#fbbf24':(inProgress?'#a7f3d0':'#e9d5ff'))+';border-left:4px solid '+(wasCorrected?'#f59e0b':(inProgress?'#10b981':'#c4b5fd'))+';border-radius:8px;padding:12px;margin-bottom:8px;'+(wasCorrected?'box-shadow:0 0 0 1px #fde68a;':'')+'">';
    h+='<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;">';
    h+='<div><span style="font-weight:700;">🏪 '+esc(rep.store_name||'')+'</span>'+
       (wasCorrected?' <span style="background:#fffbeb;color:#92400e;padding:2px 8px;border-radius:20px;font-size:10.5px;font-weight:700;">✏️ КОРИГИРАНА</span>':'')+
       (totalCount?' <span title="'+(repAllClosed?'Всички редове от бланката са приключени':repIsInterstore?'Потвърдени редове от тази бланка':'Решени редове от тази бланка')+'" style="background:'+(inProgress?'#ecfdf5':'#f5f3ff')+';color:'+(inProgress?'#047857':'#6d28d9')+';padding:2px 8px;border-radius:20px;font-size:10.5px;font-weight:700;">'+(repIsBs?'📬 '+doneCount+'/'+totalCount+' затворени':repAllClosed?'✅ Приключена':repIsInterstore?'📬 '+doneCount+'/'+totalCount+' потвърдени':(doneCount?'⏳ '+doneCount+'/'+totalCount+' решени':'⬜ 0/'+totalCount+' — недокосната'))+'</span>':'')+
       '<span style="color:#94a3b8;font-size:12px;margin-left:8px;">'+diffDirShortLabel(rep.direction)+' — '+(repIsBs?'изпращач ':'')+esc(rep.counterpart||'')+'</span>'+
       sdDocFlagBadgesHtml(rep)+
       '</div>'+
       '<div style="display:flex;align-items:center;gap:8px;">'+
       '<span style="font-size:11px;color:#94a3b8;">'+fmtDate(rep.doc_date)+
         /* Кога е подадена бланката - за всички роли (етап 3, 16.11.2026). */
         (rep.created_at?'<span class="sd-rep-submitted"> · подадена '+sdFmtDateTimeFull(rep.created_at)+'</span>':'')+
         /* ИД / ВД (razliki-id-nomer): междускладов с ИД → двата номера,
            при склада ИД първи; иначе „Док. …“ както преди. */
         diffDocLabelParts(rep, isLogisticsWarehouseUser()).map(function(x){ return ' · <span class="sd-rep-doc">'+x+'</span>'; }).join('')+
         /* „Поръчка" - от редовете, само ако е ЕДНА И СЪЩА за всички. */
         (function(){
           var ords=lines.map(function(l){ return String(l.order_number||'').trim(); });
           return (ords.length && ords[0] && ords.every(function(o){ return o===ords[0]; })) ? ' · Поръчка '+esc(ords[0]) : '';
         })()+'</span>'+
       (rep.reviewed&&rep.email_pending?'<span style="background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;padding:2px 8px;border-radius:20px;font-size:10.5px;font-weight:700;">✅ Решена — чака имейл</span>':'')+
       (rep.email_sent_at?'<span style="font-size:10.5px;color:#16a34a;font-weight:600;">✉️ Изпратен '+sdFmtDateTime(rep.email_sent_at)+'</span>':'')+
       '<button data-rid="'+rep.id+'" onclick="loadDiffPrint(this.dataset.rid)" title="Печат на бланката" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer;">🖨 Печат</button>'+
       (sdCanMoveReport(rep)?'<button data-rid="'+rep.id+'" onclick="openSDMoveModal(this.dataset.rid)" title="Смени посоката на бланката" style="border:1px solid #c4b5fd;background:#f5f3ff;color:#6d28d9;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer;">'+(sdMoveTarget(rep)==='wrong_receipt'?'🧾 Премести в Сторна':'📦 Върни в Доставчици')+'</button>':'')+
       /* Сторното не се изпраща на доставчика (решение 21.10.2026). */
       (canSendDiffEmail()&&rep.direction!=='wrong_receipt'&&!repIsBs?'<button data-rid="'+rep.id+'" onclick="openDiffEmailModal(this.dataset.rid)" style="border:none;background:#0ea5e9;color:#fff;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer;">✉️ Изпрати имейл</button>':'')+
       (canSendDiffEmail()&&rep.reviewed&&rep.email_pending?'<button data-rid="'+rep.id+'" onclick="sdSkipDiffEmail(this.dataset.rid)" title="Бланката е решена — слиза долу без имейл" style="border:1px solid #a7f3d0;background:#ecfdf5;color:#047857;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer;">✓ Без имейл</button>':'')+
       (sdCanDeleteReport()?'<button data-rid="'+rep.id+'" onclick="sdDeleteReport(this.dataset.rid)" title="Изтрий ЦЯЛАТА бланка — редове и файлове, необратимо" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer;">🗑 Изтрий бланката</button>':'')+
       (sdCanStoreDeleteReport(rep)?'<button class="sd-store-del-rep" data-rid="'+rep.id+'" onclick="sdStoreDeleteReport(this.dataset.rid)" title="Изтрий бланката — само ако е подадена по грешка" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer;">🗑 Изтрий бланката</button>':'')+
       '</div>';
    h+='</div>';
    /* Лента на прогреса - показва се само докато бланката е започната, но
       незавършена (при 0 решени няма какво да покаже, при 100% бланката вече
       е маркирана като прегледана и изчезва от тази секция). */
    if(inProgress){
      h+='<div title="'+doneCount+' от '+totalCount+' реда са решени" style="height:4px;background:#e2e8f0;border-radius:4px;overflow:hidden;margin:-2px 0 8px;">'+
         '<div style="width:'+pct+'%;height:100%;background:#10b981;"></div></div>';
    }
    if(lines.length){
      var repIsSupplier=rep.direction==='supplier';
      var repQty=diffQtyLabels(rep.direction);
      /* Цвети НЕ решава междускладови разлики — те се разбират директно между
         магазина и логистичния склад. Досега двете ѝ колони („Коментар" и
         „Решение") стояха празни през цялата бланка и само стесняваха
         останалите; при canReviewDiff дори показваха трите бутона
         Заприх./Връщане/Липса, които по този поток не бива да се натискат.
         Скриват се по същия начин, по който „По стокова" се показва само за
         доставчикова бланка. */
      var repShowResolve=rep.direction!=='interstore' && !repIsBs;
      var repShowWh=sdWhColumnInCard(rep, lines);
      h+='<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:6px;">';
      var headRow='<tr style="color:#94a3b8;text-align:left;"><th style="padding:3px 6px;">SAP</th><th style="padding:3px 6px;">Артикул</th><th style="padding:3px 6px;">Категория</th><th style="padding:3px 6px;text-align:right;">'+repQty.docShort+'</th>'+
        (repIsSupplier?'<th style="padding:3px 6px;text-align:right;">По стокова</th>':'')+
        '<th style="padding:3px 6px;text-align:right;">'+repQty.realShort+'</th><th style="padding:3px 6px;">Коментар (магазин)</th><th style="padding:3px 6px;">Снимки</th>'+
        (repShowResolve?'<th style="padding:3px 6px;">Коментар (Контролинг)</th><th style="padding:3px 6px;">Решение (Контролинг)</th>':'')+
        (repShowWh?'<th style="padding:3px 6px;">Отговор на склада</th>':'')+
        (repIsBs?'<th style="padding:3px 6px;">Изпращач / получател</th>':'')+'</tr>';
      h+=headRow;
      /* Приключените редове се свиват, за да изпъкне това, по което още се
         работи. ДВЕ условия, и второто е по-важното: бланка, в която ВСИЧКО е
         приключено, се показва ЦЯЛА — иначе картата би излязла празна и
         човекът не би имал какво да отвори.
         Превключвателят се рендира при К≥1 ВИНАГИ, включително разгънато
         (правило 11) — иначе разгъването е еднопосочно.
         colspan се БРОИ от самия заглавен ред: посоката „доставчик" има
         колона повече и заковано число би се разминало тихо при следваща
         колона. */
      var doneLines=lines.filter(function(l){return l.status==='received';});
      var openLines=lines.filter(function(l){return l.status!=='received';});
      var canCollapse=doneLines.length>0 && openLines.length>0;
      var shown=(canCollapse && !sdShowDone[rep.id]) ? openLines : lines;
      if(canCollapse){
        var thCount=headRow.split('<th').length-1;
        h+='<tr class="sd-done-toggle"><td colspan="'+thCount+'" style="padding:3px 6px;color:#94a3b8;font-size:11px;">'+
          '✓ '+doneLines.length+' приключени реда — '+
          '<button data-rid="'+rep.id+'" onclick="sdToggleDone(this.dataset.rid)" style="border:1px solid #e2e8f0;background:#fff;color:#475569;border-radius:5px;padding:1px 8px;font-size:10.5px;font-weight:600;cursor:pointer;">'+
          (sdShowDone[rep.id]?'скрий':'покажи')+'</button></td></tr>';
      }
      shown.forEach(function(l){
        /* Решените редове затихват в зелено, за да изпъкват НЕрешените -
           корекцията от магазина (жълто) има приоритет, тя е по-спешна.
           Над двете стои червеното: магазинът не може да пусне обратното
           движение (няма наличност в логистика) - ходът е на склада. При
           status='received' редът е приключен и червеното отпада. */
        var rowBg = (l.store_response==='no_stock' && l.status!=='received') ? 'background:#fef2f2;' :
          (l.store_corrected_at ? 'background:#fffbeb;' : (l.type ? 'background:#f0fdf4;color:#64748b;' : ''));
        /* Само за обекта (sdStoreHints е празно за офис и склад): редът, който
           чака него, е жълт с „📝 чака вас"; тръгналият — само надпис. */
        var hint = sdStoreHints(), rowCls = '', markHtml = '';
        if(hint.waitIds[String(l.id)]){
          rowBg = 'background:#fef3c7;'; rowCls = ' class="sd-row-wait"';
          markHtml = '<div class="sd-mark-wait" style="margin-top:3px;font-size:11px;font-weight:700;color:#92400e;">📝 чака вас</div>';
        } else if(hint.onwayIds[String(l.id)]){
          rowCls = ' class="sd-row-onway"';
          markHtml = '<div class="sd-mark-onway" style="margin-top:3px;font-size:11px;font-weight:600;color:#475569;">🚚 на път — отговорете, когато пристигне</div>';
        }
        /* Бутонът за корекция е на МАГАЗИНА, не на Цвети — само че досега
           живееше в нейната клетка. Скрие ли се колоната, той се мести при
           артикула, чието количество и SAP код коригира. Без това
           междускладовата бланка оставаше без никакъв път за поправка. */
        var correctBtn = (canEditSD(l)&&!l.type&&currentUser.store_name===rep.store_name&&sdStoreMayCorrect(rep)&&!sdBsStoreLocked(l,rep))
          ? ' <button data-lid="'+l.id+'" onclick="openSDCorrectModal(this.dataset.lid)" title="Коригирай количество/SAP код" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;">✏️</button>'
          : '';
        if(sdCanStoreDeleteLine(l, rep)) correctBtn += ' <button class="sd-line-del" data-lid="'+l.id+'" onclick="sdStoreDeleteLine(this.dataset.lid)" title="Изтрий реда" style="border:1px solid #fecaca;background:#fff;color:#dc2626;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;">🗑</button>';
        h+='<tr'+rowCls+' style="border-top:1px solid #f1f5f9;'+rowBg+'">'+
          '<td style="padding:3px 6px;font-family:DM Mono,monospace;">'+esc(l.material_code||'')+'</td>'+
          /* Сигналът за размяна стои под ИМЕТО на артикула, а не в колоната на
             склада - там вече е отговорът плюс потвърждението, а въпросът
             "този ли е артикулът" е за самия артикул. Вижда го само складът. */
          '<td style="padding:3px 6px;">'+esc(l.material_name||'')+(l.store_corrected_at?' <span title="Коригирано от магазина">✏️</span>':'')+sdReturnSyncMark(l)+sdReturnMissingMark(l)+sdSwapBadge(l)+(repShowResolve?'':correctBtn)+(repShowWh?'':markHtml)+'</td>'+
          '<td style="padding:3px 6px;">'+diffCategoryLabel(l.difference_category)+sdReadsAsHtml(l)+sdPaLineHtml(l)+'</td>'+
          '<td style="padding:3px 6px;text-align:right;">'+sdQtyCell(l.quantity,(l.quantity!=null?l.quantity:'—'))+'</td>'+
          (repIsSupplier?'<td style="padding:3px 6px;text-align:right;">'+(l.quantity_supplier_doc!=null?l.quantity_supplier_doc:'—')+'</td>':'')+
          '<td style="padding:3px 6px;text-align:right;">'+sdQtyCell(l.quantity_received,(l.quantity_received!=null?l.quantity_received:'—'))+'</td>'+
          '<td style="padding:3px 6px;color:#64748b;">'+esc(l.comment||'')+'</td>'+
          /* Снимките по РЕДА - тук магазинът доказва какво е заприходил, без да
             може да пипне количествата. Колоната е отделна от коментара на
             Цвети, защото качва и едната, и другата страна. */
          '<td style="padding:3px 6px;">'+sdLineAttachCell(l)+'</td>'+
          (repShowResolve?
          '<td style="padding:3px 6px;color:#7c3aed;">'+esc(l.resolution_comment||'')+'</td>'+
          '<td style="padding:3px 6px;white-space:nowrap;">'+diffLineResolveButtons(l)+
          (canReviewDiff()&&!isLogisticsWarehouseUser()?' <button data-lid="'+l.id+'" onclick="openSDModal(this.dataset.lid)" title="Добави коментар/прикачи документ" style="border:1px solid #ddd6fe;background:#f5f3ff;color:#5b21b6;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;">💬</button>':'')+
          correctBtn+
          '</td>':'')+
          (repShowWh?'<td style="padding:3px 6px;white-space:nowrap;">'+(sdLineRoutedHere(l,rep)
            ? sdRoutedCellHtml(l,rep)
            : diffWarehouseResolveButtons(l,rep)+sdInterstoreConfirmButton(l,rep)+sdToCOHtml(l)+markHtml+sdLateReceiveButton(l,rep)+sdSwapPanel(l)+
              sdInterstoreTurnHtml(l,rep)+sdToCOBtnHtml(l,rep)+sdCloseBtnHtml(l,rep))+'</td>':'')+
          (repIsBs?'<td class="sd-bs-cell" style="padding:3px 6px;">'+sdBsCellHtml(l,rep)+'</td>':'')+
        '</tr>';
      });
      h+='</table></div>';
    }
    if(rep.general_comment) h+='<div style="font-size:12px;color:#374151;background:#f8fafc;border-radius:6px;padding:6px 8px;margin-bottom:6px;">💬 '+esc(rep.general_comment)+'</div>';
    var photosAll = Array.isArray(rep.photos)?rep.photos:[];
    /* Стоковата (kind 'stokova') - отделно, с надпис „📄 Стокова"; снимките
       (без kind, вкл. всички заварени бланки) - както досега. */
    var photos = photosAll.filter(function(p){ return !diffIsStokova(p); });
    var stkFiles = photosAll.filter(diffIsStokova);
    /* Контейнерът се рендира и при НУЛА снимки, стига този потребител да може
       да прикачва - бланка, подадена без снимка, също трябва да може да получи
       такава. Преди целият блок беше под if(photos.length) и точно тези бланки
       оставаха без изход. */
    var canAddPhoto = canAttachDiffReport(rep);
    /* „✕“ на миниатюрата — обектът, докато никой не е действал (25.11.2026). */
    var canXFile = sdCanStoreRemoveFile(rep);
    if(stkFiles.length){
      h+='<div class="sd-rep-stokova" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:6px;">'+
        '<span style="font-size:11.5px;font-weight:700;color:#0f766e;">📄 Стокова</span>';
      stkFiles.forEach(function(p){
        if(!p || !p.url) return;
        var isImgS = /\.(jpe?g|png|gif|webp)(\?|$)/i.test(p.url);
        h+= sdFileWrapHtml(isImgS
          ? '<a href="'+esc(p.url)+'" target="_blank" title="Стокова: '+esc(p.name||'')+'"><img src="'+esc(p.url)+'" style="width:56px;height:56px;object-fit:cover;border-radius:6px;border:1px solid #99f6e4;"></a>'
          : '<a href="'+esc(p.url)+'" target="_blank" title="Стокова: '+esc(p.name||'Файл')+'" style="display:flex;align-items:center;justify-content:center;width:56px;height:56px;background:#f0fdfa;border:1px solid #99f6e4;border-radius:6px;text-decoration:none;font-size:20px;">📄</a>',
          'report', rep.id, p.url, canXFile);
      });
      h+='</div>';
    }
    if(photos.length || canAddPhoto){
      h+='<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">';
      photos.forEach(function(p){
        /* Не всичко, качено през "Снимай сега/Избери от галерия", реално е
           снимка - служителите понякога прикачват сканирани PDF документи.
           <img> не може да покаже PDF вградено (затова изглеждаше "счупено"
           на екрана, макар линкът да работеше коректно при директно отваряне). */
        var isImg = /\.(jpe?g|png|gif|webp)(\?|$)/i.test(p.url);
        if(isImg){
          h+=sdFileWrapHtml('<a href="'+esc(p.url)+'" target="_blank"><img src="'+esc(p.url)+'" style="width:56px;height:56px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0;"></a>', 'report', rep.id, p.url, canXFile);
        } else {
          h+=sdFileWrapHtml('<a href="'+esc(p.url)+'" target="_blank" title="'+esc(p.name||'Файл')+'" style="display:flex;flex-direction:column;align-items:center;justify-content:center;width:56px;height:56px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;text-decoration:none;font-size:20px;">📄</a>', 'report', rep.id, p.url, canXFile);
        }
      });
      /* Плътен бутон, не пунктираното квадратче с 📎 от sdLineAttachCell -
         магазините не разпознаваха пунктира като бутон и не го натискаха. */
      if(canAddPhoto){
        h+='<label title="Добави пропусната снимка към бланката" data-add-photo-rid="'+rep.id+'" style="display:inline-flex;align-items:center;gap:5px;border:1px solid #c4b5fd;background:#f5f3ff;color:#5b21b6;border-radius:6px;padding:5px 10px;font-size:11.5px;font-weight:600;cursor:pointer;">'+
          '📷 Добави снимка<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx" style="display:none;" data-rid="'+rep.id+'" onchange="sdUploadReportPhoto(this,this.dataset.rid)">'+
        '</label>';
        /* „📄 Добави стокова" - същите права; стара или непълна бланка се
           допълва. При междускладов стокова няма. */
        if(rep.direction!=='interstore' && !repIsBs){
          h+='<label title="Добави стоковата разписка на доставчика към бланката" data-add-stokova-rid="'+rep.id+'" style="display:inline-flex;align-items:center;gap:5px;border:1px solid #99f6e4;background:#f0fdfa;color:#0f766e;border-radius:6px;padding:5px 10px;font-size:11.5px;font-weight:600;cursor:pointer;">'+
            '📄 Добави стокова<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.pdf" style="display:none;" data-rid="'+rep.id+'" onchange="sdUploadReportPhoto(this,this.dataset.rid,\'stokova\')">'+
          '</label>';
        }
      }
      h+='</div>';
    }
    h+='</div>';
  });
  h+='</div>';
  return h;
}

/* ── Корекция на ред от магазина, докато още не е решен от Цвети ── */
var sdCorrectLineId = null;
function openSDCorrectModal(lineId){
  sdCorrectLineId = lineId;
  var l = sdData.find(function(x){return String(x.id)===String(lineId);});
  if(!l)return;
  /* Явен изход: количествата по сторна за грешен прием не се коригират от
     обекта - те са основата на глобата. Магазинът вижда реда и го проследява. */
  if(isWrongReceiptReadOnly(l)){
    toast('Редът е от „Сторна по грешен прием" — количествата се коригират само от централния офис','#d97706');
    return;
  }
  /* Същото правило като на бутона (sdStoreMayCorrect) — и при отварянето. */
  var cRep = diffReports.find(function(x){ return x.id===l.report_id; });
  if(sdBsStoreLocked(l, cRep)){ toast(SD_BS_LOCKED_MSG,'#dc2626'); return; }
  if(!sdStoreMayCorrect(cRep)){
    toast('Бланката е подадена от друг потребител — обектът коригира само свои бланки','#dc2626');
    return;
  }
  var existing = document.getElementById('sdc-ov'); if(existing) existing.remove();
  var sdcQty = diffQtyLabels(sdLineDirection(l));
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdc-ov"><div class="bmod" style="width:420px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">✏️ Коригирай подадената разлика</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:14px;">Ако сте открили стоката или сте сгрешили бройка/код при подаването.</div>'+
    '<div style="display:grid;grid-template-columns:1fr 2fr;gap:8px;">'+
    '<div><label class="fl">SAP код</label><input class="fi" id="sdc-sap" value="'+escVal(l.material_code)+'"></div>'+
    '<div><label class="fl">Наименование</label><input class="fi" id="sdc-name" value="'+escVal(l.material_name)+'"></div>'+
    '</div>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">'+
    '<div><label class="fl">'+sdcQty.doc+'</label><input type="number" step="0.001" class="fi" id="sdc-qty" value="'+(l.quantity!=null?l.quantity:'')+'"></div>'+
    '<div><label class="fl">'+sdcQty.real+'</label><input type="number" step="0.001" class="fi" id="sdc-qty-real" value="'+(l.quantity_received!=null?l.quantity_received:'')+'"></div>'+
    '</div>'+
    /* „По стокова на доставчика" - само при доставчик (Цвети, 20-21.10.2026:
       обектите понякога трябва да я коригират, а досега не можеха). */
    (sdLineDirection(l)==='supplier'
      ? '<label class="fl">'+sdcQty.formSupDoc+'</label><input type="number" step="0.001" class="fi" id="sdc-qty-sup" value="'+(l.quantity_supplier_doc!=null?l.quantity_supplier_doc:'')+'">'
      : '')+
    '<label class="fl">Коментар (по избор)</label>'+
    '<input class="fi" id="sdc-comment" value="'+escVal(l.comment)+'" placeholder="напр. Намерена в склада при ревизия">'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="document.getElementById(\'sdc-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button onclick="submitSDCorrection()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази корекцията</button>'+
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
/* ── Смяна на посоката Доставчик ↔ Сторна по грешен прием (Цвети, 30.09.2026) ──
   Посоката е на БЛАНКАТА (differences_reports.direction) - sdLineDirection я
   чете оттам. От сторната излиза удръжка за обекта (report.js гледа
   direction), затова решението е само на canReviewDiff().
   Само НЕДОКОСНАТА бланка: нито ред с тип, нито запис в „За връщане". Решен
   ред би сменил думите на статуса („Взета" → „Изчистена"), би станал само за
   четене за магазина и би останал с връщане, което не е на мястото си.
   Р3б (18.12.2026, razliki-r3b): записът — през razliki-api (report_move,
   rpc razliki_report_move): категориите + номерът на редовете + посоката +
   audit_log (diff_report_moved) — в ЕДНА транзакция на сървъра, с
   проверката за тип и „За връщане" вътре (досега — sbGet, N PATCH-а и
   отделен PATCH на посоката). Push-ът до магазина остава тук, след успеха;
   падне ли — преместването остава, жълт toast го казва.
   created_at не се мени: седмичният отчет и чек листът броят по нея, тоест
   бланката остава в седмицата, в която е подадена. */
function sdMoveTarget(rep){
  var d = (rep && rep.direction) || 'supplier';
  return d==='supplier' ? 'wrong_receipt' : (d==='wrong_receipt' ? 'supplier' : null);
}
function sdCanMoveReport(rep){
  if(!canReviewDiff() || !rep || !sdMoveTarget(rep)) return false;
  return !sdData.some(function(l){ return l.report_id===rep.id && !!l.type; });
}
/* Предложение за категория в новата посока - „излишък" и „недоставен" имат
   пряк аналог; останалите се избират на ръка. */
var SD_MOVE_CAT = {
  wrong_receipt: {excess:'unbilled_received', undelivered:'billed_not_received'},
  supplier:      {unbilled_received:'excess', billed_not_received:'undelivered'}
};
function openSDMoveModal(rid){
  var rep = diffReports.find(function(x){ return String(x.id)===String(rid); });
  if(!canReviewDiff()){ toast('Посоката на бланка се сменя само от Контролинга/admin','#dc2626'); return; }
  if(!sdCanMoveReport(rep)){ toast('Бланката има решен ред — първо върни типа, после смени посоката','#dc2626'); return; }
  var target = sdMoveTarget(rep);
  var lines = sdData.filter(function(l){ return l.report_id===rep.id; });
  /* „Входяща за палет" не се избира тук: кодът, името и 0-та идват от формата
     за подаване (sdPallet*), а този модал сменя само категорията. */
  var cats = DIFF_CATEGORIES.filter(function(c){ return c[2].indexOf(target)>=0 && c[0]!=='pallet_inbound'; });
  var ords = lines.map(function(l){ return String(l.order_number||'').trim(); });
  var ord0 = (ords.length && diffOrderNumValid(ords[0]) && ords.every(function(o){ return o===ords[0]; })) ? ords[0] : '';
  var wk = (typeof getWeekNumber==='function' && rep.created_at) ? getWeekNumber(rep.created_at) : null;
  var toWr = target==='wrong_receipt';
  var h = '<div class="bov open" id="sdm-ov"><div class="bmod" style="width:560px;max-height:88vh;overflow-y:auto;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">'+(toWr?'🧾 Премести в „Сторна по грешен прием"':'📦 Върни в „Разлики от доставчици"')+'</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">'+esc(rep.store_name||'')+' · '+esc(rep.counterpart||'')+
      diffDocLabelParts(rep, false).map(function(x){ return ' · '+x; }).join('')+' · подадена '+sdFmtDateLocal(rep.created_at)+'</div>';
  if(rep.email_sent_at) h += '<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:7px 10px;margin-bottom:8px;font-size:11.5px;color:#9a3412;">⚠️ Имейл до доставчика вече е изпратен на '+sdFmtDateTime(rep.email_sent_at)+'.</div>';
  if(rep.reviewed) h += '<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:7px 10px;margin-bottom:8px;font-size:11.5px;color:#9a3412;">⚠️ Бланката вече е прегледана.</div>';
  h += '<div style="font-size:11.5px;color:#475569;margin-bottom:10px;">📅 Остава в седмицата на подаването'+(wk?' (седмица '+wk+')':'')+' — отчетът и чек листът броят по нея.</div>';
  h += '<label class="fl">Категория на всеки ред *</label>';
  if(!lines.length) h += '<div style="font-size:12px;color:#94a3b8;margin-bottom:8px;">Бланката няма редове.</div>';
  lines.forEach(function(l, i){
    var cur = l.difference_category;
    var pick = cats.some(function(c){ return c[0]===cur; }) ? cur : ((SD_MOVE_CAT[target]||{})[cur]||'');
    h += '<div style="display:grid;grid-template-columns:1fr 230px;gap:6px;align-items:center;margin-bottom:6px;">'+
      '<div style="font-size:12px;">'+(i+1)+'. '+esc(l.material_name||'')+' <span style="color:#94a3b8;">('+esc(diffCategoryLabel(cur))+')</span></div>'+
      '<select class="fi sdm-cat" data-id="'+l.id+'" style="margin:0;">'+diffCategoryOptionsForDirection(target, pick, ['pallet_inbound'])+'</select></div>';
  });
  h += '<label class="fl">Поръчка № * <span style="color:#94a3b8;font-weight:400;">(41… или 43…, не входяща доставка)</span></label>'+
    '<input class="fi" id="sdm-order" inputmode="numeric" placeholder="напр. 4100135756" value="'+escVal(ord0)+'" style="max-width:220px;">'+
    '<div style="background:'+(toWr?'#fef2f2':'#eff6ff')+';border:1px solid '+(toWr?'#fecaca':'#bfdbfe')+';border-radius:6px;padding:8px 12px;margin:10px 0;font-size:12px;color:'+(toWr?'#991b1b':'#1e40af')+';">'+
      (toWr ? 'От сторната излиза удръжка за <b>'+esc(rep.store_name||'')+'</b>. Магазинът ще получи известие и бланката става само за четене за него.'
            : 'Бланката излиза от сторната — удръжка за <b>'+esc(rep.store_name||'')+'</b> по нея няма да се смята. Магазинът ще получи известие.')+'</div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">'+
    '<button onclick="closeSDMoveModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button data-rid="'+rep.id+'" onclick="submitSDMove(this.dataset.rid)" style="border:none;background:#6d28d9;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">'+(toWr?'🧾 Премести':'📦 Върни')+'</button>'+
    '</div></div></div>';
  closeSDMoveModal();
  document.body.insertAdjacentHTML('beforeend', h);
}
function closeSDMoveModal(){ var el=document.getElementById('sdm-ov'); if(el) el.remove(); }
function submitSDMove(rid){
  var rep = diffReports.find(function(x){ return String(x.id)===String(rid); });
  /* Втора ключалка - модалът може да е отворен преди някой да реши ред. */
  if(!canReviewDiff()){ toast('Посоката на бланка се сменя само от Контролинга/admin','#dc2626'); return; }
  if(!sdCanMoveReport(rep)){ toast('Бланката има решен ред — първо върни типа, после смени посоката','#dc2626'); return; }
  var target = sdMoveTarget(rep);
  var lines = sdData.filter(function(l){ return l.report_id===rep.id; });
  var picks = {}, missing = [];
  lines.forEach(function(l, i){
    var sel = document.querySelector('#sdm-ov .sdm-cat[data-id="'+l.id+'"]');
    var v = sel ? sel.value : '';
    var ok = v!=='pallet_inbound' && DIFF_CATEGORIES.some(function(c){ return c[0]===v && c[2].indexOf(target)>=0; });
    if(!ok) missing.push(i+1); else picks[l.id] = v;
  });
  if(missing.length){ toast((missing.length===1?'Ред ':'Редове ')+missing.join(', ')+': избери категория','#dc2626'); return; }
  var ordEl = document.getElementById('sdm-order');
  var ord = ordEl ? String(ordEl.value||'').trim() : '';
  if(!diffOrderNumValid(ord)){ toast('Поръчка №: впиши номер на поръчка 41… или 43…, не входяща доставка','#dc2626'); if(ordEl) ordEl.focus(); return; }
  /* Проверките за тип и „За връщане", трите записа и audit_log — на сървъра
     (report_move), в една транзакция. Отказ → червен тост, нищо не е сменено. */
  return razlikiApi('report_move', {id: rep.id, picks: picks, order: ord}).then(function(res){
    if(!res.ok){
      if(res.busy) return;
      razlikiFail('⚠️ Посоката НЕ е сменена', res);
      loadStockDiff();
      return;
    }
    lines.forEach(function(l){ l.difference_category = picks[l.id]; l.order_number = ord; });
    rep.direction = target;
    var toWr = target==='wrong_receipt';
    var when = sdFmtDateLocal(rep.created_at), who = rep.counterpart || '';
    var push = (typeof pushInterstoreDiff==='function')
      ? Promise.resolve().then(function(){
          return pushInterstoreDiff(rep.store_name,
            toWr ? '🧾 Бланка прехвърлена в Сторна' : '📦 Бланка върната в Разлики',
            'Бланката от '+when+(who?' ('+who+')':'')+(toWr?' е прехвърлена в „Сторна по грешен прием".':' е върната в „Разлики от доставчици".'));
        }).then(function(x){ return !!(x && x.ok); }, function(){ return false; })
      : Promise.resolve(false);
    return push.then(function(pushed){
      closeSDMoveModal();
      if(sdDirTabsActive()){ sdDirTab = target; sdOnlyWaiting = false; sdOnlyCOTurn = false; }
      sdWhChip = '';
      renderStockDiff();
      /* Жълтото е ПОСЛЕДНО - toast() пише в един и същ елемент. */
      if(!pushed) toast('⚠️ Посоката е сменена, но известието до магазина не е записано','#d97706');
      else toast(toWr?'✅ Бланката е в „Сторна по грешен прием"':'✅ Бланката е върната в „Разлики от доставчици"');
    });
  });
}
function submitSDCorrection(){
  var current = sdData.find(function(x){return String(x.id)===String(sdCorrectLineId);});
  /* Същата ключалка и на записа, не само на отварянето. */
  if(isWrongReceiptReadOnly(current)){
    toast('Редът е от „Сторна по грешен прием" — количествата се коригират само от централния офис','#d97706');
    var elWr=document.getElementById('sdc-ov'); if(elWr)elWr.remove();
    return;
  }
  if(current && current.type){
    toast('⚠️ Контролингът вече е дал решение по този запис - корекция вече не е възможна.','#d97706');
    var elLocked=document.getElementById('sdc-ov'); if(elLocked)elLocked.remove();
    loadStockDiff();
    return;
  }
  var sapEl=document.getElementById('sdc-sap'), nameEl=document.getElementById('sdc-name'),
      qtyEl=document.getElementById('sdc-qty'), qtyRealEl=document.getElementById('sdc-qty-real'),
      commentEl=document.getElementById('sdc-comment'),
      qtySupEl=document.getElementById('sdc-qty-sup'); /* само при доставчик */
  var name=(nameEl.value||'').trim();
  if(!name){toast('Наименованието не може да е празно','#dc2626');return;}
  var qtyBad=[qtyEl,qtyRealEl,qtySupEl].filter(function(el){ return el && diffQtyLooksLikeDocNum(el.value); })[0];
  if(qtyBad){
    toast('Корекция: '+diffQtyDocNumMsg(qtyBad.value),'#dc2626');
    qtyBad.focus();
    return;
  }
  var data={
    material_code: sapEl.value,
    material_name: name,
    quantity: qtyEl.value,
    quantity_received: qtyRealEl.value,
    comment: commentEl.value,
    store_corrected_at: new Date().toISOString()
  };
  if(qtySupEl) data.quantity_supplier_doc = qtySupEl.value;
  sdCleanPayload(data);
  /* Р1: часът на корекцията — от сървъра; правилото на ✏️ (обект, подател,
     без решение) се проверява там (razliki-api, line_correct). */
  delete data.store_corrected_at;
  sdKeepScroll(current?current.report_id:null);
  razlikiApi('line_correct',{id:sdCorrectLineId, fields:data}).then(function(res){
    if(res.busy) return;
    if(!res.ok){razlikiFail('Грешка при запис',res);return;}
    var el=document.getElementById('sdc-ov'); if(el)el.remove();
    toast('✅ Корекцията е запазена!');
    sdMarkDiffTask(current && current.store_name);
    loadStockDiff();
  });
}

/* ── Динамични редове с артикули за формата за подаване ── */
/* lookupCatalogBySap() вече живее в shared.js - споделена с client-orders.js/transport.js */

function diffItemRowHtml(item,direction){
  item=item||{};
  direction=direction||'interstore';
  var catOpts=diffCategoryOptionsForDirection(direction,item.category);
  var meta=item.category?diffCatMeta(item.category):null;
  return '<div class="diff-item-row" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px;margin-bottom:8px;">'+
    '<div style="display:grid;grid-template-columns:1fr 2fr;gap:6px;margin-bottom:6px;">'+
      '<input class="fi di-sap" placeholder="SAP №" value="'+escVal(item.sap)+'" oninput="sdPaWarnRow(this)" onblur="lookupCatalogBySap(this);sdPaWarnRow(this)">'+
      '<input class="fi di-name" placeholder="Наименование на артикула *" value="'+escVal(item.name)+'">'+
    '</div>'+
    /* Бележка от търсенето в каталога - пълни се от lookupCatalogBySap() */
    '<div class="di-lookup-hint"></div>'+
    /* Етап 7а: „⚠️ Проблемен артикул“ — от регистъра, по въведения SAP код. */
    '<div class="di-pa-warn">'+sdPaWarnHtml(item.sap)+'</div>'+
    /* Колоните са същите (quantity / quantity_received), сменя се само думата:
       при сторната сравнението е фактура ↔ заприходено. Надписът е НАД полето
       и е постоянен (diffQtyLabels().form*); в полето - само „бр.", за да не се
       реже. Надписът може да е на два-три реда; полетата се подравняват долу,
       min-width:0 пази колоната да не избута реда извън тесен екран. */
    (function(){
      var q=diffQtyLabels(direction);
      var fld=function(lbl, ctl){
        return '<div class="di-fld" style="display:flex;flex-direction:column;justify-content:flex-end;min-width:0;">'+
          '<div class="di-lbl" style="font-size:10.5px;line-height:1.25;color:#64748b;margin-bottom:2px;overflow-wrap:anywhere;">'+esc(lbl)+'</div>'+ctl+'</div>';
      };
      return '<div style="display:grid;grid-template-columns:'+(direction==='supplier'?'repeat(4,minmax(0,1fr))':'repeat(3,minmax(0,1fr))')+';gap:6px;margin-bottom:6px;">'+
        fld(q.formDoc,'<input type="number" step="0.001" class="fi di-qty" placeholder="бр." value="'+(item.qty!=null?item.qty:'')+'">')+
        (direction==='supplier'?fld(q.formSupDoc,'<input type="number" step="0.001" class="fi di-qty-supdoc" placeholder="бр." value="'+(item.qtySupplierDoc!=null?item.qtySupplierDoc:'')+'">'):'')+
        fld(q.formReal,'<input type="number" step="0.001" class="fi di-qty-real" placeholder="бр." value="'+(item.qtyReal!=null?item.qtyReal:'')+'">')+
        fld(q.unit,'<select class="fi di-unit">'+unitOptionsHtml(item.unit)+'</select>')+
      '</div>';
    })()+
    '<div style="margin-bottom:6px;"><select class="fi di-cat" style="width:100%;" onchange="updateDiffItemHint(this)">'+catOpts+'</select></div>'+
    /* „Палет на *" — само при „🟫 Входяща за палет" (sdPalletRowOn). */
    '<div class="di-pallet-wrap"></div>'+
    '<div class="di-reads-wrap">'+sdReadsAsFieldHtml(item.category, item.readsAs)+'</div>'+
    '<div class="di-hint"></div>'+
    '<div style="display:flex;gap:6px;">'+
      '<input class="fi di-comment" placeholder="Коментар (незадължително)" style="flex:1;" value="'+escVal(item.comment)+'">'+
      '<button type="button" onclick="removeDiffItemRow(this)" style="border:none;background:#fee2e2;color:#991b1b;border-radius:5px;padding:0 10px;cursor:pointer;">✕</button>'+
    '</div>'+
  '</div>';
}
/* Показва инлайн подсказка под артикула, когато категорията е избрана -
   задължителни снимки и/или кой допълнително трябва да получи имейл */
/* „Чете се като (код)“ — само при „грешен баркод“ (решение на Тенчо
   22–23.11.2026). При друга категория полето го няма; смяна на категорията
   от wrong_barcode към друга го изчиства (рендерира се наново, празно). */
function sdReadsAsFieldHtml(cat, val){
  if(String(cat || '') !== 'wrong_barcode') return '';
  return '<div style="margin-bottom:6px;"><input class="fi di-reads" placeholder="Чете се като (код) — по избор: на какъв код се чете баркодът" value="'+escVal(val)+'" style="width:100%;"></div>';
}
function sdReadsAsFieldSync(row, cat){
  var wrap = row ? row.querySelector('.di-reads-wrap') : null;
  if(!wrap) return;
  var has = !!wrap.querySelector('.di-reads');
  if(String(cat || '') === 'wrong_barcode'){ if(!has) wrap.innerHTML = sdReadsAsFieldHtml(cat, ''); }
  else wrap.innerHTML = '';
}
/* Стойността за записа: само при wrong_barcode; trim; празно → null. */
function sdReadsAsFromRow(row, cat){
  if(String(cat || '') !== 'wrong_barcode') return null;
  var el = row.querySelector('.di-reads');
  var v = el ? String(el.value || '').trim() : '';
  return v || null;
}
/* ══ „🟫 Входяща за палет" (pallet_inbound) ══
   Решение Д1 от срещата на 12.11.2026 + решение на Тенчо 26.11.2026. Списъкът
   с палети е НАСТРОЙКА — app_settings 'diff_pallet_suppliers' (JSON масив
   {label, code, name, supplier}, razliki-pallet-suppliers-data.sql; supplier —
   името в „Доставчик“, по избор, виж sdPalletSupplierSync): нов доставчик се
   добавя там, без промяна в кода. Чете се при всяко отваряне на формата.
   Изборът на палет попълва SAP кода и наименованието (само за четене);
   „По входяща доставка" = 0 (само за четене); „Реално получено" става
   „Брой палети *" (цяло число > 0). В базата — обикновен ред. */
var sdPalletList = null;    /* null = не е прочетен / паднал; [] = празен */
var sdPalletLoading = null; /* обещанието, докато се чете */
var SD_PALLET_FAIL_MSG = 'Списъкът с палети не се зареди — опитайте пак';
function sdParsePalletList(v){
  var arr;
  try{ arr = JSON.parse(String(v==null?'':v)); }catch(e){ return []; }
  if(!Array.isArray(arr)) return [];
  return arr.filter(function(p){
    return p && String(p.label||'').trim() && String(p.code||'').trim() && String(p.name||'').trim();
  }).map(function(p){
    return { label:String(p.label).trim(), code:String(p.code).trim(), name:String(p.name).trim(), supplier:String(p.supplier||'').trim() };
  });
}
function sdLoadPalletList(){
  var p = sbGetOk('app_settings','key=eq.diff_pallet_suppliers&select=key,value').then(function(r){
    if(sdPalletLoading === p) sdPalletLoading = null;
    if(!r || !r.ok){ sdPalletList = null; return null; }
    var row = (r.rows||[]).filter(function(x){ return x && x.key === 'diff_pallet_suppliers'; })[0];
    sdPalletList = row ? sdParsePalletList(row.value) : [];
    return sdPalletList;
  });
  sdPalletLoading = p;
  return p;
}
function sdPalletFind(code){
  code = String(code==null?'':code);
  return (sdPalletList||[]).filter(function(p){ return p.code === code; })[0] || null;
}
function sdPalletFieldHtml(code){
  return '<div style="margin-bottom:6px;">'+
    '<div class="di-lbl" style="font-size:10.5px;line-height:1.25;color:#64748b;margin-bottom:2px;">Палет на *</div>'+
    '<select class="fi di-pallet" style="width:100%;" onchange="sdPalletPick(this)"><option value="">-- избери доставчик на палета --</option>'+
    (sdPalletList||[]).map(function(p){
      return '<option value="'+escVal(p.code)+'"'+(p.code===code?' selected':'')+'>'+esc(p.label)+' — '+esc(p.code)+'</option>';
    }).join('')+
    '</select></div>';
}
/* Надписът над „Реално получено" на реда (diffItemRowHtml → fld). */
function sdPalletRealLbl(row){
  var real = row.querySelector('.di-qty-real');
  var fld = real ? real.closest('.di-fld') : null;
  return fld ? fld.querySelector('.di-lbl') : null;
}
function sdPalletRowOn(row, code){
  var sap=row.querySelector('.di-sap'), name=row.querySelector('.di-name'),
      qty=row.querySelector('.di-qty'), real=row.querySelector('.di-qty-real'),
      unit=row.querySelector('.di-unit'), wrap=row.querySelector('.di-pallet-wrap');
  row.setAttribute('data-pallet','1');
  sap.readOnly = true; name.readOnly = true;
  var p = sdPalletFind(code);
  sap.value = p ? p.code : ''; name.value = p ? p.name : '';
  qty.value = '0'; qty.readOnly = true;
  real.step = '1'; real.min = '1';
  unit.value = 'бр.'; unit.disabled = true;
  var lbl = sdPalletRealLbl(row);
  if(lbl){
    if(!lbl.hasAttribute('data-orig')) lbl.setAttribute('data-orig', lbl.textContent);
    lbl.textContent = 'Брой палети *';
  }
  var hint = row.querySelector('.di-lookup-hint'); if(hint) hint.innerHTML = '';
  var pa = row.querySelector('.di-pa-warn'); if(pa) pa.innerHTML = '';
  if(wrap) wrap.innerHTML = sdPalletFieldHtml(p ? p.code : '');
}
/* Обратно към обикновен ред: отключва и чисти попълненото от палета (код,
   име, 0-та). Броят палети остава — човекът го е писал сам. */
function sdPalletRowOff(row){
  if(!row || row.getAttribute('data-pallet') !== '1') return;
  var sap=row.querySelector('.di-sap'), name=row.querySelector('.di-name'),
      qty=row.querySelector('.di-qty'), real=row.querySelector('.di-qty-real'),
      unit=row.querySelector('.di-unit'), wrap=row.querySelector('.di-pallet-wrap');
  row.removeAttribute('data-pallet');
  sap.readOnly = false; name.readOnly = false; sap.value = ''; name.value = '';
  qty.readOnly = false; qty.value = '';
  real.step = '0.001'; real.removeAttribute('min');
  unit.disabled = false;
  var lbl = sdPalletRealLbl(row);
  if(lbl && lbl.hasAttribute('data-orig')){ lbl.textContent = lbl.getAttribute('data-orig'); lbl.removeAttribute('data-orig'); }
  if(wrap) wrap.innerHTML = '';
}
function sdPalletPick(sel){
  var row = sel.closest('.diff-item-row'); if(!row) return;
  var p = sdPalletFind(sel.value);
  row.querySelector('.di-sap').value = p ? p.code : '';
  row.querySelector('.di-name').value = p ? p.name : '';
  sdPalletSupplierSync();
}
/* Само за форма, отворена от „🟫 Палет“ (data-pallet-btn): доставчикът в
   заглавката следва „Палет на“ (поле supplier в настройката; първият ред с
   избран палет). Ръчно избран доставчик не се презаписва. Без supplier или с
   име извън списъка — не попълва, а свое предишно попълване изчиства, за да не
   останат палет и доставчик разминати. Вика се и когато списъкът с доставчици
   дойде след избора на палета. */
function sdPalletSupplierSync(){
  var ov = document.getElementById('diff-submit-ov');
  if(!ov || ov.getAttribute('data-pallet-btn') !== '1') return;
  var dirEl = document.getElementById('diff-direction');
  var cp = document.getElementById('diff-counterpart');
  if(!dirEl || dirEl.value !== 'supplier' || !cp) return;
  if(cp.value && cp.getAttribute('data-manual') === '1') return;
  var sels = ov.querySelectorAll('#diff-items .di-pallet');
  if(!sels.length) return;
  var p = null;
  for(var i=0;i<sels.length && !p;i++) p = sdPalletFind(sels[i].value);
  var want = p ? p.supplier : '';
  var known = Array.prototype.some.call(cp.options, function(o){ return o.value === want; });
  cp.value = known ? want : '';
}
/* „🟫 Палет“: първият ред става „🟫 Входяща за палет“ през същия път като
   ръчния избор — sdPalletCatChange изчаква списъка (паднал / празен →
   SD_PALLET_FAIL_MSG). Фокусът — върху „Палет на“, освен ако човекът вече
   пише в друго поле на формата. */
function sdPalletPrefill(){
  var ov = document.getElementById('diff-submit-ov');
  var row = ov ? ov.querySelector('#diff-items .diff-item-row') : null;
  if(!row) return;
  ov.setAttribute('data-pallet-btn','1');
  var cp = document.getElementById('diff-counterpart');
  if(cp) cp.setAttribute('onchange',"this.setAttribute('data-manual','1')");
  var cat = row.querySelector('.di-cat');
  cat.value = 'pallet_inbound';
  updateDiffItemHint(cat);
  var focus = function(){
    var sel = row.querySelector('.di-pallet');
    if(sel && document.body.contains(sel) && !ov.contains(document.activeElement)) sel.focus();
  };
  if(sdPalletLoading) sdPalletLoading.then(focus); else focus();
}
/* Смяна на категорията на реда. Списъкът не е прочетен / празен → червен
   toast, категорията се връща на „-- категория --" и се пробва ново четене
   за следващия опит. Докато се чете — изчаква четенето. */
function sdPalletCatChange(selectEl){
  var row = selectEl.closest('.diff-item-row'); if(!row) return;
  if(selectEl.value !== 'pallet_inbound'){ sdPalletRowOff(row); sdPalletSupplierSync(); return; }
  if(row.getAttribute('data-pallet') === '1') return;
  var go = function(){
    if(selectEl.value !== 'pallet_inbound' || row.getAttribute('data-pallet') === '1') return;
    if(!sdPalletList || !sdPalletList.length){
      toast(SD_PALLET_FAIL_MSG,'#dc2626');
      selectEl.value = '';
      var h = row.querySelector('.di-hint'); if(h) h.innerHTML = '';
      if(!sdPalletLoading) sdLoadPalletList();
      return;
    }
    sdPalletRowOn(row, '');
  };
  if(sdPalletLoading) sdPalletLoading.then(go); else go();
}
/* Първият проблем по редовете „входяща за палет" при подаване, или null. */
function diffPalletRowsProblem(){
  var rows = document.querySelectorAll('#diff-items .diff-item-row');
  for(var i=0;i<rows.length;i++){
    var row = rows[i];
    if(row.querySelector('.di-cat').value !== 'pallet_inbound') continue;
    if(!sdPalletList || !sdPalletList.length) return { msg: SD_PALLET_FAIL_MSG };
    var sel = row.querySelector('.di-pallet');
    if(!sdPalletFind(sel ? sel.value : '')) return { msg: 'Ред '+(i+1)+': избери „Палет на"', el: sel };
    var real = row.querySelector('.di-qty-real');
    var v = String(real.value||'').trim();
    if(!/^\d+$/.test(v) || parseInt(v,10) <= 0) return { msg: 'Ред '+(i+1)+': брой палети — цяло число над 0', el: real };
  }
  return null;
}

function updateDiffItemHint(selectEl){
  var row=selectEl.closest('.diff-item-row');
  sdPalletCatChange(selectEl);
  sdReadsAsFieldSync(row, selectEl.value);
  var hintEl=row?row.querySelector('.di-hint'):null;
  if(!hintEl)return;
  var meta=diffCatMeta(selectEl.value);
  if(!meta){hintEl.innerHTML='';return;}
  var photosReq=meta[3], notifyHint=meta[4];
  /* Етап 5а: междускладов ред с насочена категория отива сам — вместо
     „✉️ Нужен доп. имейл до …“ казваме към кого. Доставчик с грешен баркод
     (01.12.2026): известието до ЦО отива само (sdRouteNotify), редът остава
     при Контролинга. Без имейли в текста — само групата. */
  var dirEl=document.getElementById('diff-direction');
  var dirV=dirEl?dirEl.value:'interstore';
  var route=sdLineRoute({difference_category:selectEl.value},{direction:dirV});
  var routeTo=route==='warehouse'?'':sdRouteToText(route);
  var supBc=dirV==='supplier'&&sdSupplierNotifyRoute({difference_category:selectEl.value})!=='warehouse';
  /* МО1б: „Друг артикул“ между обекти = два реда (решение 1). */
  var bsWrong=dirV===SD_BS&&selectEl.value==='wrong_item';
  if(!photosReq&&!notifyHint&&!routeTo&&!supBc&&!bsWrong){hintEl.innerHTML='';return;}
  var parts=[];
  if(bsWrong)parts.push('↔️ '+esc(sdBsLineCheck('wrong_item').msg));
  if(photosReq)parts.push('📸 <b>Задължителни снимки</b> за тази категория');
  if(routeTo)parts.push('➡️ Отива автоматично към <b>'+esc(routeTo)+'</b>');
  else if(supBc)parts.push('➡️ Известие отива автоматично до <b>'+esc(sdRouteToText('co_barcode'))+'</b>; решението по реда е на Контролинга');
  else if(notifyHint)parts.push('ℹ️ Известие до: <b>'+esc(notifyHint)+'</b>');
  hintEl.innerHTML='<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:5px;padding:5px 8px;font-size:11px;color:#92400e;margin:-2px 0 6px;">'+parts.join(' &nbsp;·&nbsp; ')+'</div>';
}
function renderDiffItemRows(items){
  var el=document.getElementById('diff-items'); if(!el)return;
  if(!items||!items.length)items=[{}];
  var dirEl=document.getElementById('diff-direction');
  var direction=dirEl?dirEl.value:'interstore';
  /* „Входяща за палет" е само към доставчик: при друга посока редът губи
     категорията и попълненото от палета (код, име, 0-та). */
  items=items.map(function(it){
    if(!it || it.category!=='pallet_inbound' || direction==='supplier') return it;
    var c={}; for(var k in it){ if(Object.prototype.hasOwnProperty.call(it,k)) c[k]=it[k]; }
    c.sap=''; c.name=''; c.qty=null; c.category=null; c.palletCode='';
    return c;
  });
  el.innerHTML=items.map(function(it){return diffItemRowHtml(it,direction);}).join('');
  /* Редовете с палет се връщат в режима си след пре-рендиране (смяна на
     посоката). Списъкът липсва → редът остава без категория. */
  var rowEls=el.querySelectorAll('.diff-item-row');
  items.forEach(function(it,i){
    if(!it || it.category!=='pallet_inbound' || !rowEls[i]) return;
    if(sdPalletList && sdPalletList.length) sdPalletRowOn(rowEls[i], it.palletCode);
    else rowEls[i].querySelector('.di-cat').value='';
  });
}
function addDiffItemRow(){
  var el=document.getElementById('diff-items'); if(!el)return;
  var dirEl=document.getElementById('diff-direction');
  var direction=dirEl?dirEl.value:'interstore';
  el.insertAdjacentHTML('beforeend',diffItemRowHtml({},direction));
}
function removeDiffItemRow(btn){
  var row=btn.closest('.diff-item-row'); if(!row)return;
  var container=row.parentNode;
  if(container.querySelectorAll('.diff-item-row').length<=1){toast('Трябва поне 1 артикул','#dc2626');return;}
  container.removeChild(row);
  sdPalletSupplierSync();
}
/* Като collectDiffItems(), но пази ВСИЧКИ редове (дори без въведено име) -
   ползва се само за запазване на въведените данни при смяна на посоката,
   когато layout-ът на редовете трябва да се пре-рендира (полето "По стокова
   на доставчика" се появява/скрива според избраната посока). */
function collectDiffItemsForRedraw(){
  var rows=document.querySelectorAll('#diff-items .diff-item-row');
  var items=[];
  rows.forEach(function(row){
    var supDocEl=row.querySelector('.di-qty-supdoc');
    items.push({
      sap:row.querySelector('.di-sap').value,
      name:row.querySelector('.di-name').value,
      qty:parseFloat(row.querySelector('.di-qty').value)||null,
      qtySupplierDoc:supDocEl?(parseFloat(supDocEl.value)||null):null,
      qtyReal:sdQtyOrNull(row.querySelector('.di-qty-real').value),
      unit:row.querySelector('.di-unit').value||'бр.',
      category:row.querySelector('.di-cat').value||null,
      readsAs:(row.querySelector('.di-reads')||{}).value||'',
      palletCode:(row.querySelector('.di-pallet')||{}).value||'',
      comment:row.querySelector('.di-comment').value
    });
  });
  return items.length?items:[{}];
}
/* Редове, в които потребителят е въвел нещо, но е пропуснал наименованието.
   Номерата са 1-базирани, както ги брои потребителят на екрана.
   Нужни са, защото collectDiffItems() изхвърля такъв ред тихо - при една
   бланка с един ред това даваше "Добави поне един артикул", докато на екрана
   стои попълнен ред. */
function diffRowsMissingName(){
  var rows=document.querySelectorAll('#diff-items .diff-item-row');
  var out=[];
  rows.forEach(function(row,i){
    if((row.querySelector('.di-name').value||'').trim())return;
    var supDocEl=row.querySelector('.di-qty-supdoc');
    var filled=[
      row.querySelector('.di-sap').value,
      row.querySelector('.di-qty').value,
      supDocEl?supDocEl.value:'',
      row.querySelector('.di-qty-real').value,
      row.querySelector('.di-cat').value,
      row.querySelector('.di-comment').value
    ];
    for(var k=0;k<filled.length;k++){
      if((filled[k]||'').trim()){ out.push(i+1); return; }
    }
  });
  return out;
}
/* Редове с наименование, но без категория (1-базирани, както на екрана) —
   при междускладов категорията е задължителна. Ред без име не се брои: него
   го хваща diffRowsMissingName или collectDiffItems го изхвърля. */
function diffRowsMissingCategory(){
  var rows=document.querySelectorAll('#diff-items .diff-item-row');
  var out=[];
  rows.forEach(function(row,i){
    if(!(row.querySelector('.di-name').value||'').trim())return;
    if(!(row.querySelector('.di-cat').value||'').trim()) out.push(i+1);
  });
  return out;
}
/* Фокус в полето за наименование на посочения (1-базиран) ред. */
function diffFocusRowName(idx){
  var rows=document.querySelectorAll('#diff-items .diff-item-row');
  var row=rows[idx-1]; if(!row)return;
  var el=row.querySelector('.di-name'); if(el)el.focus();
}
/* Количество над 99999 не е бройка, а номер на документ, вписан в грешното
   поле: вх. доставките са 9 цифри (180486328), документите - 10 (4600179694).
   Към 13.09.2026 най-голямото истинско количество в базата е 600, а между
   1000 и 99999 няма нито един ред. parseFloat - PostgREST връща числата като
   низове, а полетата на формата са низове по природа. */
var DIFF_QTY_MAX = 99999;
function diffQtyLooksLikeDocNum(v){
  if(sdBlankQty(v)) return false;
  var n=parseFloat(v);
  return !isNaN(n) && n>DIFF_QTY_MAX;
}
function diffQtyDocNumMsg(value){ return 'количеството прилича на номер на документ ('+String(value).trim()+'), напиши брой'; }
/* Първият ред на формата с такова количество: {row (1-базиран, както на
   екрана), value, el}. „По стокова на доставчика" НЕ се проверява - то е
   полето на централния офис. */
/* Поръчка от доставчика: точно 10 цифри, започва с 41 (напр. 4100135756) или с
   43 - внос (Билка, Левиор; Цвети, 21.10.2026).
   Входяща доставка (180…), документ (46…), 44… и поръчка за връщане (42…) - не. */
function diffOrderNumValid(v){
  return /^4[13]\d{8}$/.test(String(v==null?'':v).trim());
}
/* ИД № — изходящата доставка на склада (80…), отделно от ВД № на обекта
   (180…, document_number). Само при междускладов; задължителна за нови
   бланки (решение на Тенчо 28.11.2026, razliki-id-nomer). Интервали отпред и
   отзад се режат; вътре — не (тогава не е „само цифри“). Не започва ли с 80 —
   жълто предупреждение, не спиране. */
function diffOutboundNorm(v){ return String(v==null?'':v).trim(); }
function diffOutboundValid(v){ return /^\d+$/.test(diffOutboundNorm(v)); }
function diffOutboundOdd(v){ v=diffOutboundNorm(v); return diffOutboundValid(v) && v.indexOf('80')!==0; }
function diffOutboundWarn(el){
  var w=document.getElementById('diff-outbound-warn');
  if(!w || !el) return;
  w.textContent = diffOutboundOdd(el.value) ? '⚠️ Изходящата доставка на склада обикновено започва с 80 — провери номера' : '';
}
/* Документите на бланката за показване (вече escape-нати):
   междускладов с ИД → „ИД 80478143“ и „ВД 180514303“ (whFirst — складът: ИД
   първи; иначе ВД първи); без ИД → „Док. …“ както преди. Празните се
   пропускат. outbound_doc се гледа само при междускладов. */
function diffDocLabelParts(rep, whFirst){
  if(!rep) return [];
  var id = rep.direction==='interstore' && rep.outbound_doc ? 'ИД '+esc(rep.outbound_doc) : '';
  if(!id) return rep.document_number ? ['Док. '+esc(rep.document_number)] : [];
  var vd = rep.document_number ? 'ВД '+esc(rep.document_number) : '';
  var parts = whFirst ? [id, vd] : [vd, id];
  return parts.filter(Boolean);
}
function diffRowQtyLikeDocNum(){
  var rows=document.querySelectorAll('#diff-items .diff-item-row');
  for(var i=0;i<rows.length;i++){
    var els=[rows[i].querySelector('.di-qty'),rows[i].querySelector('.di-qty-real')];
    for(var j=0;j<els.length;j++){
      if(els[j]&&diffQtyLooksLikeDocNum(els[j].value)) return {row:i+1,value:els[j].value,el:els[j]};
    }
  }
  return null;
}
/* Клетка с количество в изгледа на Цвети. Старите редове в базата НЕ се
   пипат - вместо 180486328 бройки клетката казва какво вероятно е това, а
   пълната стойност стои в title. fallback е досегашното съдържание. */
function sdQtyCell(v,fallback){
  if(!diffQtyLooksLikeDocNum(v)) return fallback;
  return '<span title="'+escVal(String(v))+'" style="color:#d97706;font-weight:600;white-space:nowrap;">⚠️ номер на документ?</span>';
}
/* Количество от полето: празно → null, 0 → 0 (17.12, находка 3 — „Дошло 0“
   ставаше NULL от parseFloat(...)||null). */
function sdQtyOrNull(v){
  if(sdBlankQty(v)) return null;
  var n=parseFloat(v);
  return isNaN(n)?null:n;
}
function collectDiffItems(){
  var rows=document.querySelectorAll('#diff-items .diff-item-row');
  var items=[];
  rows.forEach(function(row){
    var name=row.querySelector('.di-name').value.trim();
    if(!name)return;
    var supDocEl=row.querySelector('.di-qty-supdoc');
    /* „Входяща за палет": код и име от настройката (не от полетата),
       quantity 0, брой палети - цяло число. Проверката е в submitDiffReport
       (diffPalletRowsProblem). */
    if(row.querySelector('.di-cat').value==='pallet_inbound'){
      var pal=sdPalletFind((row.querySelector('.di-pallet')||{}).value);
      items.push({
        sap:pal?pal.code:'',
        name:pal?pal.name:name,
        qty:0,
        qtySupplierDoc:supDocEl?(parseFloat(supDocEl.value)||null):null,
        qtyReal:parseInt(row.querySelector('.di-qty-real').value,10)||null,
        unit:'бр.',
        category:'pallet_inbound',
        readsAs:null,
        comment:row.querySelector('.di-comment').value.trim()
      });
      return;
    }
    items.push({
      sap:row.querySelector('.di-sap').value.trim(),
      name:name,
      qty:parseFloat(row.querySelector('.di-qty').value)||null,
      qtySupplierDoc:supDocEl?(parseFloat(supDocEl.value)||null):null,
      qtyReal:sdQtyOrNull(row.querySelector('.di-qty-real').value),
      unit:row.querySelector('.di-unit').value||'бр.',
      category:row.querySelector('.di-cat').value||null,
      readsAs:sdReadsAsFromRow(row,row.querySelector('.di-cat').value),
      comment:row.querySelector('.di-comment').value.trim()
    });
  });
  return items;
}

/* ── Снимки - качване към Storage, събрани преди submit ── */
/* Компресира снимка чрез canvas - смалява до maxDim по дългата страна и преизкодира като JPEG.
   Ако файлът не е снимка (напр. видео), се връща непроменен. */
function diffCompressImage(file,maxDim,quality){
  return new Promise(function(resolve){
    if(!file.type||file.type.indexOf('image/')!==0){ resolve(file); return; }
    try{
      var url=URL.createObjectURL(file);
      var img=new Image();
      img.onload=function(){
        URL.revokeObjectURL(url);
        try{
          var w=img.width,h=img.height;
          var scale=Math.min(1,maxDim/Math.max(w,h));
          var cw=Math.max(1,Math.round(w*scale)), ch=Math.max(1,Math.round(h*scale));
          var canvas=document.createElement('canvas');
          canvas.width=cw; canvas.height=ch;
          var ctx=canvas.getContext('2d');
          if(!ctx){resolve(file);return;}
          ctx.drawImage(img,0,0,cw,ch);
          canvas.toBlob(function(blob){ resolve(blob||file); },'image/jpeg',quality);
        }catch(err){ resolve(file); }
      };
      img.onerror=function(){ try{URL.revokeObjectURL(url);}catch(e){} resolve(file); };
      img.src=url;
    }catch(err){ resolve(file); }
  });
}
/* Премахва грешно качена снимка/документ от бланката за подаване на разлика,
   преди тя изобщо да бъде подадена (само локално в diffPendingPhotos - самата
   снимка остава в storage-а, но вече не се прикача към бланката). */
function diffRemovePendingPhoto(url){
  diffPendingPhotos = diffPendingPhotos.filter(function(p){return p.url!==url;});
  /* Снимките и стоковата разписка са в отделни контейнери - търси и в двата. */
  ['diff-photos-wrap','diff-stokova-wrap'].forEach(function(id){
    var wrap=document.getElementById(id);
    if(!wrap)return;
    var btn=wrap.querySelector('button[data-url="'+url.replace(/"/g,'\\"')+'"]');
    if(btn && btn.parentElement) btn.parentElement.remove();
  });
}
/* kind (по избор): 'stokova' - файлът е стоковата разписка (етап 3) и отива в
   diff-stokova-wrap; без kind - снимка, както досега. */
function diffUploadPhoto(input,kind){
  var files=Array.from(input.files||[]);
  if(!files.length)return;
  var isStk=kind==='stokova';
  var wrap=document.getElementById(isStk?'diff-stokova-wrap':'diff-photos-wrap');
  files.forEach(function(file){
    var placeholderId='ph-'+Math.random().toString(36).slice(2,10);
    if(wrap) wrap.insertAdjacentHTML('beforeend','<div id="'+placeholderId+'" style="width:56px;height:56px;border-radius:6px;background:#f1f5f9;display:flex;align-items:center;justify-content:center;font-size:10px;color:#94a3b8;">⏳</div>');
    diffCompressImage(file,1600,0.75).then(function(compressed){
      var isImg=file.type&&file.type.indexOf('image/')===0;
      var ext=isImg?'jpg':((file.name.split('.').pop()||'bin').toLowerCase());
      var ctype=isImg?'image/jpeg':(file.type||'application/octet-stream');
      var path='differences/'+Date.now()+'_'+Math.random().toString(36).slice(2,8)+'.'+ext;
      var reader=new FileReader();
      reader.onload=function(e){
        fetch(DIFF_SB+'/storage/v1/object/'+DIFF_BKT+'/'+path,{
          method:'POST',
          headers:{'Authorization':'Bearer '+DIFF_KEY,'Content-Type':ctype,'x-upsert':'true'},
          body:e.target.result
        }).then(function(r){return r.ok;}).then(function(ok){
          var ph=document.getElementById(placeholderId);
          if(!ok){ if(ph) ph.outerHTML='<div style="width:56px;height:56px;border-radius:6px;background:#fee2e2;display:flex;align-items:center;justify-content:center;font-size:16px;">⚠️</div>'; return; }
          var pub=DIFF_SB+'/storage/v1/object/public/'+DIFF_BKT+'/'+path;
          diffPendingPhotos.push(isStk?{url:pub,name:file.name,kind:'stokova'}:{url:pub,name:file.name});
          var removeBtn='<button type="button" data-url="'+esc(pub)+'" onclick="diffRemovePendingPhoto(this.dataset.url)" style="position:absolute;top:-5px;right:-5px;width:16px;height:16px;border:none;background:#dc2626;color:#fff;border-radius:50%;font-size:9px;cursor:pointer;line-height:1;display:flex;align-items:center;justify-content:center;">✕</button>';
          if(ph){
            if(isImg){
              ph.outerHTML='<div style="position:relative;display:inline-block;"><a href="'+esc(pub)+'" target="_blank"><img src="'+esc(pub)+'" style="width:56px;height:56px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0;"></a>'+removeBtn+'</div>';
            } else {
              ph.outerHTML='<div style="position:relative;display:inline-block;"><a href="'+esc(pub)+'" target="_blank" title="'+esc(file.name)+'" style="display:flex;align-items:center;justify-content:center;width:56px;height:56px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;text-decoration:none;font-size:20px;">📄</a>'+removeBtn+'</div>';
            }
          }
        }).catch(function(){
          var ph2=document.getElementById(placeholderId);
          if(ph2) ph2.outerHTML='<div style="width:56px;height:56px;border-radius:6px;background:#fee2e2;display:flex;align-items:center;justify-content:center;font-size:16px;">⚠️</div>';
        });
      };
      reader.readAsArrayBuffer(compressed);
    });
  });
  input.value='';
}

/* ── „📄 Стокова разписка" във формата (етап 3, 16.11.2026, Цвети) ──
   Само при доставчик и сторна. Блокът НЕ стои в diffSubmitModalHtml(): там
   модалът е закован байт по байт (tests/loading-diff-prefill.test.js) при
   посока по подразбиране „Междускладов", където полето го няма. Вмъква се
   над „Снимки" от updateDiffCounterpartLabel() и оцелява при смяна
   Доставчик ↔ Сторна (качените файлове не се губят). При Междускладов се
   маха - заедно с качените стокови от diffPendingPhotos, иначе невидими
   файлове биха влезли в бланката. */
function diffStokovaRequiredNow(dir){
  if(dir==='wrong_receipt') return true;
  if(dir!=='supplier') return false;
  var nd=document.getElementById('diff-no-doc');
  return !(nd && nd.checked);
}
/* „📄 Без документ" и „📭 Няма входяща" (етап 4, 17.11.2026) се изключват
   взаимно: отметка на едната маха другата. Надписите под „Снимки" и
   „Стокова" следват само „без документ". */
function diffDocFlagChange(el){
  if(!el) return;
  var other=document.getElementById(el.id==='diff-no-doc'?'diff-no-inbound':'diff-no-doc');
  if(el.checked && other) other.checked=false;
  var nd=document.getElementById('diff-no-doc');
  var h=document.getElementById('diff-photo-hint');
  if(h) h.textContent=(nd && nd.checked)?'(без документ — по избор)':diffPhotoHintText('supplier');
  diffStokovaHintRefresh();
}
function diffStokovaHintRefresh(){
  var h=document.getElementById('diff-stokova-hint');
  var dirEl=document.getElementById('diff-direction');
  if(!h||!dirEl) return;
  h.textContent=diffStokovaRequiredNow(dirEl.value)?'(задължителна — снимка или PDF, може няколко страници)':'(без документ — по избор)';
}
function diffStokovaBlockSync(dir){
  var block=document.getElementById('diff-stokova-block');
  if(dir!=='supplier' && dir!=='wrong_receipt'){
    if(block) block.remove();
    diffPendingPhotos=diffPendingPhotos.filter(function(p){ return !diffIsStokova(p); });
    return;
  }
  if(!block){
    var hintEl=document.getElementById('diff-photo-hint');
    var anchor=hintEl?hintEl.parentElement:null;
    if(!anchor) return;
    anchor.insertAdjacentHTML('beforebegin',
      '<div id="diff-stokova-block" style="margin-bottom:12px;">'+
        '<label class="fl">📄 Стокова разписка <span id="diff-stokova-hint" style="color:#94a3b8;font-weight:400;"></span></label>'+
        '<div style="display:flex;gap:8px;margin-bottom:6px;flex-wrap:wrap;">'+
          '<label style="border:1px solid #0f766e;background:#f0fdfa;color:#0f766e;border-radius:6px;padding:7px 14px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">'+
            '📷 Снимай стоковата<input type="file" id="diff-stokova-cam" accept="image/*" capture="environment" onchange="diffUploadPhoto(this,\'stokova\')" style="display:none;">'+
          '</label>'+
          '<label style="border:1px solid #e2e8f0;background:#f8fafc;color:#475569;border-radius:6px;padding:7px 14px;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">'+
            '📁 Избери файл (снимка или PDF)<input type="file" id="diff-stokova-file" accept="image/*,application/pdf,.pdf" multiple onchange="diffUploadPhoto(this,\'stokova\')" style="display:none;">'+
          '</label>'+
        '</div>'+
        '<div id="diff-stokova-wrap" style="display:flex;gap:6px;flex-wrap:wrap;"></div>'+
      '</div>');
  }
  diffStokovaHintRefresh();
}
/* Редове (1-базирани, както на екрана) с код, който е само цифри и е 8+
   цифри - баркод вместо SAP код. Само редове с наименование (празните не
   влизат в бланката, започнатите без име спират по-рано). */
function diffRowsBarcodeLike(){
  var out=[];
  document.querySelectorAll('#diff-items .diff-item-row').forEach(function(row,i){
    if(!(row.querySelector('.di-name').value||'').trim()) return;
    var code=String(row.querySelector('.di-sap').value||'').trim();
    if(/^\d{8,}$/.test(code)) out.push(i+1);
  });
  return out;
}

/* ── Модал за подаване ── */
function diffSubmitModalHtml(){
  var myS=assignedStores();
  var storeField;
  if(myS&&myS.length===1) storeField='<div class="fi" style="background:#f8fafc;font-weight:500;border:1px solid #e2e8f0;">🏪 '+esc(myS[0])+'</div><input type="hidden" id="diff-store" value="'+esc(myS[0])+'">';
  else if(myS&&myS.length>1) storeField='<select class="fi" id="diff-store"><option value="">-- Избери --</option>'+myS.map(function(s){return '<option>'+esc(s)+'</option>';}).join('')+'</select>';
  else storeField='<select class="fi" id="diff-store"><option value="">-- Зарежда се... --</option></select>';

  return '<div class="bov" id="diff-submit-ov" data-dirty-track="1"><div class="bmod" style="width:640px;max-height:88vh;overflow-y:auto;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">'+
    '<div style="font-size:16px;font-weight:700;">📝 Подай бланка за разлики</div>'+
    '<button onclick="closeDiffSubmitModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+

    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">'+
    /* "Сторна по грешен прием" - за ЦО и за магазина (за своя обект). Ролите
       без това право не виждат опцията изобщо. Записът пак се проверява отделно
       в submitDiffReport(), скритата опция сама по себе си не е защита. */
    '<div><label class="fl">Посока *</label><select class="fi" id="diff-direction" onchange="updateDiffCounterpartLabel()">'+
      '<option value="interstore">🔄 Междускладов трансфер</option>'+
      '<option value="supplier">📦 Доставчик</option>'+
      ((canSubmitWrongReceipt()||canStoreSubmitWrongReceipt())?'<option value="wrong_receipt">🧾 Сторна по грешен прием</option>':'')+
      /* МО1б: само ако обектът (или обхватът) е в between_stores_stores. */
      (sdBsCanSubmitAny()?'<option value="between_stores">↔️ Между обекти</option>':'')+
    '</select></div>'+
    '<div><label class="fl">Магазин *</label>'+storeField+'</div>'+
    '</div>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">'+
    '<div><label class="fl" id="diff-counterpart-label">Обект изпращач</label><select class="fi" id="diff-counterpart"></select></div>'+
    '<div><label class="fl" id="diff-docnum-label">ВД № <span style="color:#94a3b8;font-weight:400;">(вашата входяща, по избор)</span></label><input class="fi" id="diff-docnum" placeholder="180486328"></div>'+
    '</div>'+
    /* ИД № (изходящата на склада) — рисува се от updateDiffCounterpartLabel()
       само при междускладов; при другите посоки полето го няма в DOM-а. */
    '<div id="diff-outbound-wrap"></div>'+
    /* Отметката "без документ" се рисува тук от updateDiffCounterpartLabel() -
       само при посока доставчик. Празен контейнер значи, че при останалите
       посоки <input> изобщо не съществува, а не просто е скрит. */
    '<div id="diff-no-doc-wrap"></div>'+
    '<div style="margin-bottom:12px;"><label class="fl">Дата на получаване/доставка</label><input type="date" class="fi" id="diff-docdate" value="'+today()+'" style="max-width:200px;"></div>'+

    '<label class="fl">Артикули с разлика *</label>'+
    '<div id="diff-items"></div>'+
    '<button type="button" onclick="addDiffItemRow()" style="border:1px dashed #94a3b8;background:#f8fafc;color:#475569;border-radius:6px;padding:6px 12px;font-size:12px;cursor:pointer;margin-bottom:12px;">+ Добави артикул</button>'+

    /* Посоката по подразбиране в селекта по-горе е "interstore" - надписът
       тръгва от нея и се пренастройва от updateDiffCounterpartLabel(). */
    '<label class="fl">Снимки <span id="diff-photo-hint" style="color:#94a3b8;font-weight:400;">'+diffPhotoHintText('interstore')+'</span></label>'+
    '<div style="display:flex;gap:8px;margin-bottom:6px;flex-wrap:wrap;">'+
      '<label style="border:1px solid #7c3aed;background:#f5f3ff;color:#7c3aed;border-radius:6px;padding:7px 14px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">'+
        '📷 Снимай сега<input type="file" accept="image/*" capture="environment" onchange="diffUploadPhoto(this)" style="display:none;">'+
      '</label>'+
      '<label style="border:1px solid #e2e8f0;background:#f8fafc;color:#475569;border-radius:6px;padding:7px 14px;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">'+
        '🖼️ Избери от галерия<input type="file" accept="image/*" multiple onchange="diffUploadPhoto(this)" style="display:none;">'+
      '</label>'+
    '</div>'+
    '<div id="diff-photos-wrap" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;"></div>'+

    '<label class="fl">Общ коментар</label>'+
    '<textarea class="fi" id="diff-comment" rows="2" placeholder="Допълнителна информация за случая..."></textarea>'+

    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="closeDiffSubmitModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:8px 18px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button onclick="submitDiffReport()" style="border:none;background:#7c3aed;color:#fff;border-radius:8px;padding:8px 20px;font-size:13px;font-weight:600;cursor:pointer;">✅ Подай бланка</button>'+
    '</div></div></div>';
}
function updateDiffCounterpartLabel(){
  var dir=document.getElementById('diff-direction').value;
  var lbl=document.getElementById('diff-counterpart-label');
  var sel=document.getElementById('diff-counterpart');
  lbl.textContent=diffDirCounterpartLabel(dir);
  /* Надписът под "Снимки" също следва посоката - категориите се сменят
     заедно с нея, значи и обещанието кои от тях искат снимка. */
  var hintEl=document.getElementById('diff-photo-hint');
  if(hintEl) hintEl.textContent=diffPhotoHintText(dir);
  /* МО1в: редът „От Трансфери“ важи само при „Между обекти“. */
  var bsTrEl=document.getElementById('diff-bs-transfer');
  if(bsTrEl) bsTrEl.style.display = dir===SD_BS ? '' : 'none';
  /* Стоката понякога идва без документ - тогава няма какво да се снима.
     Отметката отменя САМО задължителните снимки; наименованието остава
     задължително. Има смисъл само срещу доставчик: при междускладов трансфер
     и при сторна по грешен прием документ винаги има. При смяна на посоката
     контейнерът се пренарисува, тоест отметката тръгва изключена, а надписът
     под "Снимки" вече е върнат от реда отгоре. */
  /* „Поръчка №" (41…, поръчката ОТ доставчика) живее в същия контейнер: има
     смисъл при посока доставчик и при сторна по грешен прием (Цвети,
     30.09.2026 - и тя тръгва от фактура на доставчик), при междускладов
     полето изобщо го няма. Задължителна е, освен при „без документ" - а тази
     отметка е само при доставчик (виж submitDiffReport). Отива в
     stock_differences.order_number на всеки ред.
     Въведеният номер се пази в data-order-num на контейнера: при смяна на
     посоката той се пренарисува, а Доставчик ↔ Сторна ↔ Междускладов не бива
     да губи вече написаното. Контейнерът е нов при всяко отваряне на модала,
     значи и паметта. */
  var noDocWrap=document.getElementById('diff-no-doc-wrap');
  if(noDocWrap){
    var oldOrderEl=document.getElementById('diff-order-num');
    if(oldOrderEl) noDocWrap.setAttribute('data-order-num',oldOrderEl.value);
    var withOrder = dir==='supplier' || dir==='wrong_receipt';
    noDocWrap.innerHTML = (withOrder
      ? '<div style="margin-bottom:8px;"><label class="fl">Поръчка № * <span style="color:#94a3b8;font-weight:400;">(41… или 43…, не входяща доставка)</span></label>'+
          '<input class="fi" id="diff-order-num" inputmode="numeric" placeholder="напр. 4100135756" style="max-width:220px;"></div>'
      : '')+
      (dir==='supplier'
      ? '<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:#475569;margin:-2px 0 10px;cursor:pointer;">'+
          '<input type="checkbox" id="diff-no-doc" onchange="diffDocFlagChange(this)">'+
          ' 📄 Стоката е без документ (стоковата и снимките по категория не са задължителни; при баркод снимка на артикула е нужна)</label>'+
        /* Етап 4 (17.11.2026): само при доставчик, изключва се взаимно с
           „без документ". Поръчката и стоковата остават задължителни. */
        '<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:#475569;margin:-6px 0 10px;cursor:pointer;">'+
          '<input type="checkbox" id="diff-no-inbound" onchange="diffDocFlagChange(this)">'+
          ' 📭 Няма входяща доставка в системата (поръчката и стоковата остават задължителни)</label>'
      : '');
    var newOrderEl=document.getElementById('diff-order-num');
    if(newOrderEl) newOrderEl.value=noDocWrap.getAttribute('data-order-num')||'';
  }
  /* ИД № / ВД № (razliki-id-nomer, 28.11.2026): при междускладов две полета —
     ВД (вашата входяща, document_number, по избор) и ИД (изходящата на склада,
     outbound_doc, задължителна). Доставчик и сторна — едно „Документ №“ както
     преди. Въведеният ИД се пази в data-outbound при смяна на посоката. */
  var docLbl=document.getElementById('diff-docnum-label');
  var docEl=document.getElementById('diff-docnum');
  if(docLbl) docLbl.innerHTML = dir==='interstore'
    ? 'ВД № <span style="color:#94a3b8;font-weight:400;">(вашата входяща, по избор)</span>'
    : (dir===SD_BS ? 'Документ № <span style="color:#94a3b8;font-weight:400;">(стоковата на изпращача)</span>' : 'Документ №');
  if(docEl) docEl.setAttribute('placeholder', dir==='interstore' ? '180486328' : 'вх. доставка 180486328 или документ 4600179694');
  var obWrap=document.getElementById('diff-outbound-wrap');
  if(obWrap){
    var oldOb=document.getElementById('diff-outbound');
    if(oldOb) obWrap.setAttribute('data-outbound',oldOb.value);
    obWrap.innerHTML = dir==='interstore'
      ? '<div style="margin-bottom:8px;"><label class="fl">ИД № * <span style="color:#94a3b8;font-weight:400;">(изходящата доставка на склада, 80…)</span></label>'+
          '<input class="fi" id="diff-outbound" inputmode="numeric" placeholder="напр. 80478143" style="max-width:220px;" oninput="diffOutboundWarn(this)">'+
          '<div id="diff-outbound-warn" style="font-size:11.5px;color:#b45309;margin-top:3px;"></div></div>'
      : '';
    var newOb=document.getElementById('diff-outbound');
    if(newOb){ newOb.value=obWrap.getAttribute('data-outbound')||''; diffOutboundWarn(newOb); }
  }
  diffStokovaBlockSync(dir);
  /* Сторната по грешен прием също тръгва от фактура на ДОСТАВЧИК - списъкът е
     същият като при посока "Доставчик", не списъкът с обекти. */
  if(dir==='supplier'||dir==='wrong_receipt'){
    loadAllSuppliers().then(function(list){
      sel.innerHTML='<option value="">-- Избери доставчик --</option>'+list.map(function(n){return '<option>'+esc(n)+'</option>';}).join('');
      /* Предварително избран доставчик (prefill.counterpart, напр. от
         „Направи сторно") - списъкът идва асинхронно, затова се прилага тук.
         Доставчик извън Контакти се добавя като опция, за да не се изгуби. */
      var want=sel.getAttribute('data-want');
      if(want){
        if(list.indexOf(want)<0) sel.insertAdjacentHTML('beforeend','<option>'+esc(want)+'</option>');
        sel.value=want;
      }
      sdPalletSupplierSync(); /* само при „🟫 Палет“ */
    });
  } else if(dir===SD_BS){
    /* МО1б: изпращачът е обект от stores — не склад, не ЦО, не получателят. */
    sel.innerHTML='<option value="">-- Избери обект --</option>';
    sdBsFillSenders(sel);
  } else {
    /* Междускладов трансфер: изпращачът може да бъде САМО логистичен склад.
       Пълният списък с обекти (fillStoreSelect от allStoresCache - 23 записа)
       позволяваше да се избере "Търговище" вместо "Логистичен склад
       Търговище". Складът вижда бланките си по counterpart === store_name,
       тоест такава бланка не стига до никого - реален случай: 2 бланки от
       Петрич от 30.08.2026. Списъкът е константа (LOGISTICS_WAREHOUSES в
       shared.js), затова тук няма заявка. */
    sel.innerHTML='<option value="">-- Избери склад --</option>'+
      LOGISTICS_WAREHOUSES.map(function(n){return '<option>'+esc(n)+'</option>';}).join('');
  }
  /* Пре-рендираме редовете с layout-а на новата посока (полето "По стокова на
     доставчика" се появява само за посока "Доставчик") - пазим вече въведените данни */
  var preserved=collectDiffItemsForRedraw();
  renderDiffItemRows(preserved);
  preserved.forEach(function(it,i){
    if(!it.category)return;
    var rows=document.querySelectorAll('#diff-items .diff-item-row');
    var catSel=rows[i]?rows[i].querySelector('.di-cat'):null;
    if(catSel)updateDiffItemHint(catSel);
  });
}

/* prefill (по избор) — предварително попълнена бланка, подадена отвън:
     {direction, counterpart, document_number, outbound_doc, doc_date, comment,
      items:[{sap,name,qty}], pallet:true}
   pallet = бутонът „🟫 Палет“: един ред „🟫 Входяща за палет“ (sdPalletPrefill).
   outbound_doc = ИД № (изходящата на склада) — само при междускладов.
   Днес единственият ѝ ползвател е бутонът „⚠️ Разлика" по неполучен палет в
   Товарни листи (llOpenDiffForItem в loading.js): магазинът вече е описал
   веднъж какво е получил и няма смисъл да преписва склада, документа и
   артикулите на ръка.
   БЕЗ аргумент функцията се държи точно както преди — това е заковано със
   снимка на HTML-а на модала в tests/loading-diff-prefill.test.js.
   Категорията на редовете НАРОЧНО остава празна: тя е преценка на магазина
   (липса, излишък, увредена стока), а не нещо, което подателят може да знае.
   Полето „Магазин" също не се пипа — то идва от самия потребител. */
function openDiffSubmitModal(prefill){
  if(isLogisticsWarehouseUser()){ toast('Нямаш права за това действие','#dc2626'); return; }
  diffPendingPhotos=[];
  sdStornoNoteFor=null; /* „Направи сторно" го задава СЛЕД отварянето */
  /* МО1в: товарът от Трансфери — само при „Между обекти“. */
  var tr=prefill && prefill.direction===SD_BS && prefill.transfer;
  sdBsTransferLink = tr && tr.transfer_cargo_id ? { transfer_id:tr.transfer_id, transfer_cargo_id:tr.transfer_cargo_id, label:tr.label||'' } : null;
  var old=document.getElementById('diff-submit-ov'); if(old)old.remove();
  document.body.insertAdjacentHTML('beforeend',diffSubmitModalHtml());
  if(sdBsTransferLink){
    var bmod=document.querySelector('#diff-submit-ov .bmod');
    if(bmod && bmod.firstElementChild) bmod.firstElementChild.insertAdjacentHTML('afterend',
      '<div id="diff-bs-transfer" style="font-size:12.5px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:6px 10px;margin-bottom:10px;">'+
      '🔁 От Трансфери: <b>'+esc(sdBsTransferLink.label)+'</b> <span style="color:#94a3b8;">(превозът и товарът не се сменят)</span></div>');
  }
  sdLoadPalletList(); /* „🟫 Входяща за палет" — свеж прочит при всяко отваряне */
  renderDiffItemRows([{}]);
  var ov=document.getElementById('diff-submit-ov');
  ov.classList.add('open');
  updateDiffCounterpartLabel(); /* зарежда магазини (посоката по подразбиране е "Междускладов")*/

  if(prefill){
    var setVal=function(id,val){
      var el=document.getElementById(id);
      if(el && val!==undefined && val!==null && val!=='') el.value=val;
    };
    var dirEl=document.getElementById('diff-direction');
    if(dirEl && prefill.direction && dirEl.value!==prefill.direction){
      dirEl.value=prefill.direction;
      /* Списъкът с насрещни страни зависи от посоката — при смяна се строи
         наново, иначе counterpart-ът по-долу не намира опцията си. */
      updateDiffCounterpartLabel();
    }
    /* Списъкът с доставчици е асинхронен - желаната стойност се пази в
       data-want и updateDiffCounterpartLabel я прилага, щом списъкът дойде. */
    var cpEl=document.getElementById('diff-counterpart');
    if(cpEl && prefill.counterpart) cpEl.setAttribute('data-want',prefill.counterpart);
    setVal('diff-counterpart',prefill.counterpart);
    setVal('diff-docnum',prefill.document_number);
    /* ИД № — полето съществува само при междускладов. */
    setVal('diff-outbound',prefill.outbound_doc);
    var obPre=document.getElementById('diff-outbound'); if(obPre) diffOutboundWarn(obPre);
    /* Обектът - само ако е сред опциите (собственият обект е скрито поле). */
    setVal('diff-store',prefill.store_name);
    /* Полето съществува само при доставчик и сторна - при междускладов setVal
       не намира елемента и не прави нищо. */
    setVal('diff-order-num',prefill.order_number);
    setVal('diff-docdate',prefill.doc_date);
    setVal('diff-comment',prefill.comment);
    /* Редовете се рендират ПОСЛЕДНИ: updateDiffCounterpartLabel() по-горе сам
       ги пре-рендира според посоката и би изтрил подадените. */
    if(Array.isArray(prefill.items) && prefill.items.length) renderDiffItemRows(prefill.items);
    if(prefill.pallet) sdPalletPrefill();
  }

  var myStores=assignedStores();
  if(!(myStores&&myStores.length)){
    sdFillReportableStores('diff-store', prefill && prefill.store_name);
  }
}
/* Общият списък „Магазин" (глобален профил без разпределени обекти) за
   „📝 Подай бланка" и „+ Добави ръчно": loadReportableStores() = обектите с
   акаунт минус app_settings.report_excluded_stores (ЦО, двата склада,
   Пазарджик, Сервиз Троян) - решение на Тенчо, 23.10.2026 (А). Профил със
   собствен / разпределени обекти не минава оттук. Текущата стойност (редакция,
   prefill) извън списъка се добавя като опция - не се губи при „Запази". */
function sdFillReportableStores(selId, current){
  loadReportableStores().then(function(list){
    var el = document.getElementById(selId);
    if(!el || !Array.isArray(list)) return;
    var opts = list.slice();
    if(current && opts.indexOf(current) < 0) opts.push(current);
    el.innerHTML = '<option value="">-- Избери --</option>'+opts.map(function(s){ return '<option>'+esc(s)+'</option>'; }).join('');
    if(current) el.value = current;
  });
}
function closeDiffSubmitModal(){
  var ov=document.getElementById('diff-submit-ov'); if(ov)ov.remove();
  diffPendingPhotos=[];
  sdStornoNoteFor=null;
  sdBsTransferLink=null;
}
/* МО1в: {transfer_id, transfer_cargo_id, label} — бланка, отворена от товар в
   Трансфери (tfOpenDiff). Отива в report_submit само при „Между обекти“. */
var sdBsTransferLink = null;

/* ══════════════════════════════════════════
   СЪОБЩЕНИЯ ОТ СЧЕТОВОДСТВОТО (подтаб „Сторна по грешен прием"), етап 1
   Цветелина, 23.10.2026: оперативният счетоводител пише на обекта свободен
   текст + документ, обектът отговаря; ако е реално сторно - „🧾 Направи
   сторно" отваря обичайната бланка за грешен прием. Без категории
   „фактурирано/нефактурирано". Без „Днес", Бюлетин, report.js и Excel. Чек
   листът брои сторната както досега - през бланките.
   Етап 2 (24.10.2026): push + имейл при „Запиши" / „Изпрати" (бутон, не
   зареждане - правило 14), виж sdNoteNotify. notify_error / notified_at на
   записа; паднало → червен знак и „🔁 Прати пак".
   Таблици: storno_notes, storno_note_replies (storno-notes-schema.sql,
   storno-notes-notify-schema.sql).
══════════════════════════════════════════ */
var sdNotes = [];            /* storno_notes, видими за потребителя */
var sdNoteReplies = [];      /* storno_note_replies към тях */
var sdNotesLoadErr = '';     /* провал при четене - показва се, не се мълчи */
var sdNotesShowClosed = false;
var sdNoteFiles = {};        /* качени, още неизпратени файлове: ключ 'new' или id на съобщението */
var sdStornoNoteFor = null;  /* съобщението, от което е отворена бланката за сторно */
var sdStornoNoteFail = {};   /* note_id -> report_id: бланката е подадена, PATCH-ът на съобщението - не */
var SD_NOTE_STATUS = {
  open:   ['Отворено','#fffbeb','#92400e'],
  storno: ['🧾 Пуснато за сторно','#f0fdfa','#0f766e'],
  closed: ['✓ Затворено','#f1f5f9','#475569']
};
var SD_NOTE_SIDE = { store:'обект', accounting:'счетоводител', co:'ЦО' };

function sdIsCveti(){ return !!currentUser && (currentUser.email||'').toLowerCase()==='c.teneva@temax.bg'; }
/* Пише ново съобщение: оперативните счетоводители (accounting), admin и Цвети. */
function sdNoteCanCreate(){
  return !!currentUser && !sdIsCOViewer() && !isLogisticsWarehouseUser() &&
    (currentUser.role==='accounting' || currentUser.role==='admin' || sdIsCveti());
}
/* Вижда: ЦО само за преглед - всички; логистичните складове - нищо; всички
   останали - по assignedStores(), както бланките (празен списък на глобален
   профил = всички обекти). */
function sdNoteVisible(n){
  if(!currentUser || !n || isLogisticsWarehouseUser()) return false;
  if(sdIsCOViewer()) return true;
  var mine = assignedStores();
  return !mine || mine.indexOf(n.store_name) >= 0;
}
/* Отговаря / прави сторно / затваря: обектът по своите, accounting по своите
   обекти, Цвети/admin по всички. ЦО само за преглед и логистика (ЦО) - не. */
function sdNoteCanAct(n){
  if(!sdNoteVisible(n) || sdIsCOViewer()) return false;
  if(currentUser.role==='admin' || currentUser.role==='accounting' || sdIsCveti()) return true;
  return !isGlobal() && canSubmitDiff();
}
function sdNoteSide(){
  if(currentUser.role==='admin' || sdIsCveti()) return 'co';
  if(currentUser.role==='accounting') return 'accounting';
  return 'store';
}

/* Четене при отваряне на модула. Провалът не спира Разлики - бланките са
   важното - но се показва в секцията (правило 13), не се мълчи. */
function sdLoadStornoNotes(sq){
  sdNotesLoadErr = '';
  if(!currentUser || isLogisticsWarehouseUser()){ sdNotes = []; sdNoteReplies = []; return Promise.resolve(); }
  return sbGetOk('storno_notes', 'order=created_at.desc,id.desc' + (sq||'')).then(function(res){
    if(!res.ok){ sdNotes = []; sdNoteReplies = []; sdNotesLoadErr = res.error; return; }
    sdNotes = res.rows;
    if(!sdNotes.length){ sdNoteReplies = []; return; }
    var ids = sdNotes.map(function(n){ return n.id; });
    return sbGetOk('storno_note_replies', 'note_id=in.(' + ids.join(',') + ')&order=created_at.asc,id.asc').then(function(r2){
      if(!r2.ok){ sdNoteReplies = []; sdNotesLoadErr = r2.error; return; }
      sdNoteReplies = r2.rows;
    });
  });
}

function sdNoteFilesHtml(files){
  files = Array.isArray(files) ? files : [];
  if(!files.length) return '';
  return '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">'+files.map(function(f){
    return '<a href="'+escAttr(f.url)+'" target="_blank" style="font-size:11.5px;color:#0f766e;background:#f0fdfa;border:1px solid #99f6e4;border-radius:6px;padding:2px 8px;text-decoration:none;">📎 '+esc(f.name||'файл')+'</a>';
  }).join('')+'</div>';
}
function sdNotePendingHtml(key){
  var files = sdNoteFiles[key] || [];
  return files.map(function(f, i){
    return '<span style="font-size:11px;background:#f1f5f9;border-radius:6px;padding:2px 6px;margin-right:4px;">📎 '+esc(f.name)+
      ' <button type="button" data-k="'+escAttr(key)+'" data-i="'+i+'" onclick="sdNoteRemoveFile(this.dataset.k,this.dataset.i)" style="border:none;background:none;color:#dc2626;cursor:pointer;font-size:11px;">✕</button></span>';
  }).join('');
}
function sdNoteRefreshPending(key){
  var el = document.getElementById('sd-note-files-'+key);
  if(el) el.innerHTML = sdNotePendingHtml(key);
}
function sdNoteRemoveFile(key, i){
  var arr = sdNoteFiles[key] || [];
  arr.splice(parseInt(i,10), 1);
  sdNoteRefreshPending(key);
}
/* Качване в същия bucket като снимките на бланките, префикс storno-notes/.
   Формат {url,name} - като differences_reports.photos. Само обновява списъка
   с качените файлове, не целия модул: иначе написаният текст би се изгубил. */
function sdNoteUploadFile(input, key){
  var files = Array.from(input.files||[]);
  input.value = '';
  if(!files.length) return;
  if(!sdNoteFiles[key]) sdNoteFiles[key] = [];
  toast('⏳ Качване...','#2563eb');
  files.forEach(function(file){
    diffCompressImage(file,1600,0.75).then(function(blob){
      var isImg = !!file.type && file.type.indexOf('image/')===0;
      var ext = isImg ? 'jpg' : ((file.name.split('.').pop()||'bin').toLowerCase());
      var ctype = isImg ? 'image/jpeg' : (file.type||'application/octet-stream');
      var path = 'storno-notes/'+Date.now()+'_'+Math.random().toString(36).slice(2,8)+'.'+ext;
      var reader = new FileReader();
      reader.onload = function(e){
        fetch(DIFF_SB+'/storage/v1/object/'+DIFF_BKT+'/'+path,{
          method:'POST',
          headers:{'Authorization':'Bearer '+DIFF_KEY,'Content-Type':ctype,'x-upsert':'true'},
          body:e.target.result
        }).then(function(r){ return r.ok; }).then(function(ok){
          if(!ok){ toast('Грешка при качване на „'+file.name+'"','#dc2626'); return; }
          sdNoteFiles[key].push({url:DIFF_SB+'/storage/v1/object/public/'+DIFF_BKT+'/'+path, name:file.name});
          sdNoteRefreshPending(key);
          toast('✅ Прикачено');
        }).catch(function(err){ toast('Грешка: '+(err.message||err),'#dc2626'); });
      };
      reader.readAsArrayBuffer(blob);
    });
  });
}

function sdNoteCardHtml(n){
  var st = SD_NOTE_STATUS[n.status] || SD_NOTE_STATUS.open;
  var act = sdNoteCanAct(n);
  var isOpen = n.status === 'open';
  var reps = sdNoteReplies.filter(function(r){ return String(r.note_id) === String(n.id); });
  var meta = [esc(n.store_name)];
  if(n.supplier) meta.push(esc(n.supplier));
  if(n.document_number) meta.push('док. '+esc(n.document_number));
  var h = '<div class="sd-note-card" id="sd-note-'+escAttr(n.id)+'" data-note-id="'+escAttr(n.id)+'" data-status="'+escAttr(n.status)+'" style="background:#fff;border:1px solid #e2e8f0;border-left:4px solid '+st[2]+';border-radius:8px;padding:10px 12px;margin-bottom:8px;">';
  h += '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">'+
    '<div style="font-size:13px;font-weight:600;">'+meta.join(' · ')+'</div>'+
    '<span style="display:flex;gap:6px;align-items:center;">'+
      '<span class="sd-note-status" style="background:'+st[1]+';color:'+st[2]+';padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;">'+st[0]+'</span>'+
      (sdNoteCanDelete() ? '<button class="sd-note-del" data-nid="'+escAttr(n.id)+'" onclick="sdNoteDelete(this.dataset.nid)" title="Изтрий съобщението и отговорите му — необратимо" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:600;cursor:pointer;">🗑 Изтрий</button>' : '')+
    '</span></div>';
  h += '<div style="font-size:11px;color:#94a3b8;margin-top:2px;">✍️ '+esc(n.created_by)+' · '+sdFmtDateTime(n.created_at)+'</div>';
  h += '<div class="sd-note-body" style="font-size:13px;margin-top:6px;white-space:pre-wrap;">'+esc(n.body)+'</div>';
  h += sdNoteFilesHtml(n.files);
  if(n.status === 'storno' && n.report_id){
    h += '<div style="margin-top:6px;font-size:12px;"><a href="#diff-rep-'+escAttr(n.report_id)+'" class="sd-note-report-link" data-rid="'+escAttr(n.report_id)+'" onclick="sdNoteGoReport(this.dataset.rid);return false;" style="color:#0f766e;font-weight:600;">→ Бланката за сторно</a></div>';
  }
  if(n.status === 'closed' && n.closed_by){
    h += '<div style="font-size:11px;color:#64748b;margin-top:4px;">Затворено: '+esc(n.closed_by)+' · '+sdFmtDateTime(n.closed_at)+'</div>';
  }
  h += sdNoteNotifyFlagHtml('note', n);
  if(sdStornoNoteFail[n.id]){
    h += '<div class="sd-note-fail" style="margin-top:6px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:6px;padding:6px 10px;font-size:12px;">⚠ Бланката за сторно е подадена, но съобщението не е отбелязано.'+
      (act ? ' <button data-nid="'+escAttr(n.id)+'" onclick="sdNoteRetryStorno(this.dataset.nid)" style="border:1px solid #dc2626;background:#fff;color:#dc2626;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:600;cursor:pointer;">Опитай пак</button>' : '')+
      '</div>';
  }
  if(reps.length){
    h += '<div style="margin-top:8px;border-top:1px dashed #e2e8f0;padding-top:6px;">'+reps.map(function(r){
      return '<div class="sd-note-reply" data-side="'+escAttr(r.side)+'" style="margin-bottom:6px;padding-left:8px;border-left:2px solid '+(r.side==='store'?'#93c5fd':'#5eead4')+';">'+
        '<div style="font-size:11px;color:#64748b;">'+esc(r.created_by)+' ('+esc(SD_NOTE_SIDE[r.side]||r.side)+') · '+sdFmtDateTime(r.created_at)+'</div>'+
        '<div style="font-size:12.5px;white-space:pre-wrap;">'+esc(r.body)+'</div>'+sdNoteFilesHtml(r.files)+sdNoteNotifyFlagHtml('reply', r)+'</div>';
    }).join('')+'</div>';
  }
  /* Отговор, прикачване и действия - само на ОТВОРЕНО съобщение (23.10.2026);
     при пуснато за сторно и затворено старите отговори само се четат. */
  if(act && isOpen){
    var k = String(n.id);
    h += '<div style="margin-top:8px;">'+
      '<textarea class="fi" id="sd-note-reply-'+escAttr(k)+'" rows="2" placeholder="Отговори..." style="margin-bottom:4px;"></textarea>'+
      '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">'+
        '<label style="font-size:11.5px;color:#475569;cursor:pointer;border:1px solid #e2e8f0;border-radius:6px;padding:3px 8px;">📎 Прикачи<input type="file" multiple style="display:none;" data-k="'+escAttr(k)+'" onchange="sdNoteUploadFile(this,this.dataset.k)"></label>'+
        '<span id="sd-note-files-'+escAttr(k)+'">'+sdNotePendingHtml(k)+'</span>'+
        '<button data-nid="'+escAttr(k)+'" onclick="sdNoteSendReply(this.dataset.nid)" style="border:none;background:#0f766e;color:#fff;border-radius:6px;padding:4px 12px;font-size:12px;font-weight:600;cursor:pointer;">Изпрати</button>'+
        '<button data-nid="'+escAttr(k)+'" onclick="sdNoteMakeStorno(this.dataset.nid)" style="border:1px solid #7c3aed;background:#f5f3ff;color:#7c3aed;border-radius:6px;padding:4px 12px;font-size:12px;font-weight:600;cursor:pointer;">🧾 Направи сторно</button>'+
        '<button data-nid="'+escAttr(k)+'" onclick="sdNoteClose(this.dataset.nid)" style="border:1px solid #cbd5e1;background:#f8fafc;color:#475569;border-radius:6px;padding:4px 12px;font-size:12px;font-weight:600;cursor:pointer;">✓ Затвори</button>'+
      '</div></div>';
  }
  return h + '</div>';
}

/* Секцията над бланките в подтаба „Сторна по грешен прием". Отворените са
   отгоре; пуснатите за сторно и затворените - зад чип „Затворени (N)", не
   скрити без контрол. Чиповете по магазин важат и тук. */
function sdNotesSectionHtml(){
  if(sdDirTab !== 'wrong_receipt' || !currentUser || isLogisticsWarehouseUser()) return '';
  var list = sdNotes.filter(function(n){
    return sdNoteVisible(n) && (!sdStoreFilter || n.store_name === sdStoreFilter);
  });
  if(!list.length && !sdNotesLoadErr && !sdNoteCanCreate()) return '';
  var open = list.filter(function(n){ return n.status === 'open'; });
  var done = list.filter(function(n){ return n.status !== 'open'; });
  var h = '<div id="sd-notes" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin-bottom:14px;">';
  h += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">'+
    '<div style="font-size:14px;font-weight:700;">✍️ Съобщения от счетоводството ('+open.length+')</div>'+
    (done.length ? '<button id="sd-notes-closed-chip" onclick="sdNotesToggleClosed()" style="border:1px solid '+(sdNotesShowClosed?'#0f172a':'#e2e8f0')+';background:'+(sdNotesShowClosed?'#0f172a':'#fff')+';color:'+(sdNotesShowClosed?'#fff':'#64748b')+';border-radius:40px;padding:4px 12px;font-size:11.5px;font-weight:600;cursor:pointer;">Затворени ('+done.length+')</button>' : '')+
    '</div>';
  if(sdNotesLoadErr) h += '<div id="sd-notes-err" style="color:#dc2626;font-size:12px;margin-bottom:6px;">⚠ Съобщенията не се заредиха: '+esc(sdNotesLoadErr)+'</div>';
  if(!open.length && !sdNotesLoadErr) h += '<div style="font-size:12px;color:#94a3b8;">Няма отворени съобщения.</div>';
  h += '<div id="sd-notes-open">'+open.map(sdNoteCardHtml).join('')+'</div>';
  if(sdNotesShowClosed && done.length) h += '<div id="sd-notes-done" style="margin-top:6px;">'+done.map(sdNoteCardHtml).join('')+'</div>';
  return h + '</div>';
}
function sdNotesToggleClosed(){ sdNotesShowClosed = !sdNotesShowClosed; renderStockDiff(); }
function sdNoteGoReport(rid){
  var el = document.getElementById('diff-rep-'+rid);
  if(el && el.scrollIntoView) el.scrollIntoView({block:'center'});
  else toast('Бланката не е в текущия изглед - виж „Бланки за преглед" или „Решени редове"','#d97706');
}
function sdNoteFind(id){ return sdNotes.find(function(n){ return String(n.id) === String(id); }); }

/* ── Ново съобщение ── */
function openSDNoteModal(){
  if(!sdNoteCanCreate()){ toast('Нямаш право да пишеш съобщения','#dc2626'); return; }
  sdNoteFiles['new'] = [];
  var old = document.getElementById('sd-note-ov'); if(old) old.remove();
  var myS = assignedStores();
  var storeField = (myS && myS.length === 1)
    ? '<select class="fi" id="sd-note-store"><option>'+esc(myS[0])+'</option></select>'
    : '<select class="fi" id="sd-note-store"><option value="">'+(myS ? '-- Избери --' : '-- Зарежда се... --')+'</option>'+
        (myS ? myS.map(function(s){ return '<option>'+esc(s)+'</option>'; }).join('') : '')+'</select>';
  document.body.insertAdjacentHTML('beforeend',
    '<div class="bov open" id="sd-note-ov"><div class="bmod" style="width:540px;max-height:88vh;overflow-y:auto;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">'+
      '<div style="font-size:16px;font-weight:700;">✍️ Съобщение до обекта</div>'+
      '<button onclick="closeSDNoteModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    '<label class="fl">Обект *</label>'+storeField+
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">'+
      '<div><label class="fl">Доставчик</label><input class="fi" id="sd-note-supplier" list="sd-note-suppliers" placeholder="по избор"><datalist id="sd-note-suppliers"></datalist></div>'+
      '<div><label class="fl">Документ №</label><input class="fi" id="sd-note-doc" placeholder="по избор"></div>'+
    '</div>'+
    '<label class="fl">Текст *</label><textarea class="fi" id="sd-note-body" rows="4" placeholder="Какво трябва да провери обектът..."></textarea>'+
    '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">'+
      '<label style="font-size:12px;color:#475569;cursor:pointer;border:1px solid #e2e8f0;border-radius:6px;padding:4px 10px;">📎 Прикачи документ<input type="file" multiple style="display:none;" onchange="sdNoteUploadFile(this,\'new\')"></label>'+
      '<span id="sd-note-files-new"></span></div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;">'+
      '<button onclick="closeSDNoteModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:8px 18px;font-size:13px;cursor:pointer;">Откажи</button>'+
      '<button onclick="sdNoteSubmit()" style="border:none;background:#0f766e;color:#fff;border-radius:8px;padding:8px 20px;font-size:13px;font-weight:600;cursor:pointer;">Запиши</button>'+
    '</div></div></div>');
  /* Подсказките за доставчик - същият списък като във формата за подаване. */
  loadAllSuppliers().then(function(list){
    var dl = document.getElementById('sd-note-suppliers');
    if(dl) dl.innerHTML = list.map(function(n){ return '<option value="'+escAttr(n)+'">'; }).join('');
  });
  /* Празен списък на глобален профил = всички ТЪРГОВСКИ обекти: loadReportableStores()
     = обектите с акаунт минус app_settings.report_excluded_stores (ЦО, двата
     склада, Пазарджик, Сервиз Троян - признакът в базата, не името). От
     23.10.2026 „Сервиз Троян" има акаунт и излизаше в списъка. */
  if(!myS){
    loadReportableStores().then(function(list){
      var el = document.getElementById('sd-note-store');
      if(!Array.isArray(list) || !el) return;
      el.innerHTML = '<option value="">-- Избери --</option>'+list.map(function(s){ return '<option>'+esc(s)+'</option>'; }).join('');
    });
  }
}
function closeSDNoteModal(){
  var ov = document.getElementById('sd-note-ov'); if(ov) ov.remove();
  sdNoteFiles['new'] = [];
}
function sdNoteSubmit(){
  if(!sdNoteCanCreate()){ toast('Нямаш право да пишеш съобщения','#dc2626'); return; }
  var store = (document.getElementById('sd-note-store').value||'').trim();
  var body = (document.getElementById('sd-note-body').value||'').trim();
  if(!store){ toast('Избери обект','#dc2626'); return; }
  var mine = assignedStores();
  if(mine && mine.indexOf(store) < 0){ toast('Обектът не е от твоите','#dc2626'); return; }
  if(!body){ toast('Напиши текст','#dc2626'); return; }
  var data = {
    store_name: store,
    supplier: (document.getElementById('sd-note-supplier').value||'').trim() || null,
    document_number: (document.getElementById('sd-note-doc').value||'').trim() || null,
    body: body,
    files: (sdNoteFiles['new']||[]).slice(),
    status: 'open',
    created_by: sdActor()
  };
  return sbPostReturn('storno_notes', data).then(function(res){
    if(!res.ok){ toast('Съобщението не е записано: '+sbErrMsg(res),'#dc2626'); return; }
    var n = Object.assign({}, data, res.row || {});
    sdNotes.unshift(n);
    closeSDNoteModal();
    /* Секцията е само в изгледа „Бланки за преглед" - записано от „Решени
       редове", съобщението иначе не се вижда никъде (на живо, 23.10.2026). */
    if(sdView !== 'reports'){ sdView = 'reports'; sdViewSave('reports'); }
    renderStockDiff();
    var sec = document.getElementById('sd-notes');
    if(sec && sec.scrollIntoView) sec.scrollIntoView({block:'start'});
    /* Записът е важното и вече е направен; известието е отделно и падането
       му не го връща назад (sdNoteNotify). */
    return sdNoteNotify('note', n);
  });
}

/* ── Отговор ── */
function sdNoteSendReply(id){
  var n = sdNoteFind(id);
  if(!n || !sdNoteCanAct(n)){ toast('Нямаш право да отговаряш тук','#dc2626'); return; }
  /* Двойна защита: полето го няма на затворено/пуснато, но извикване отвън - също не. */
  if(n.status !== 'open'){ toast('Съобщението е приключено — отговор не се приема','#dc2626'); return; }
  var ta = document.getElementById('sd-note-reply-'+id);
  var body = ((ta && ta.value)||'').trim();
  if(!body){ toast('Напиши отговор','#dc2626'); return; }
  var k = String(id);
  var data = { note_id: n.id, body: body, files: (sdNoteFiles[k]||[]).slice(), side: sdNoteSide(), created_by: sdActor() };
  return sbPostReturn('storno_note_replies', data).then(function(res){
    if(!res.ok){ toast('Отговорът не е записан: '+sbErrMsg(res),'#dc2626'); return; }
    var r = Object.assign({}, data, res.row || {});
    sdNoteReplies.push(r);
    sdNoteFiles[k] = [];
    renderStockDiff();
    return sdNoteNotify('reply', r);
  });
}

/* ── Затваряне без сторно ── */
function sdNoteClose(id){
  var n = sdNoteFind(id);
  if(!n || !sdNoteCanAct(n) || n.status !== 'open') return;
  if(!confirm('Затвори съобщението без сторно?')) return;
  var patch = { status: 'closed', closed_by: sdActor(), closed_at: new Date().toISOString() };
  sbPatch('storno_notes', 'id=eq.'+n.id, patch).then(function(res){
    if(!res.ok){ toast('Съобщението не е затворено: '+sbErrMsg(res),'#dc2626'); return; }
    Object.assign(n, patch);
    toast('✅ Затворено');
    renderStockDiff();
  });
}

/* ── Изтриване (24.10.2026, решение на Тенчо): само Цвети и admin -
   canSendDiffEmail(), същото „Цвети или admin" като имейла до доставчик.
   Отговорите отиват с FK on delete cascade (cascade не минава през RLS -
   проверено 24.10.2026; delete политика е нужна само на storno_notes, виж
   storno-notes-delete-schema.sql). count 0 = нищо не е изтрито (липсва
   политиката или вече го няма) - казва се, не се отчита като успех. ── */
function sdNoteCanDelete(){ return canSendDiffEmail(); }
function sdNoteDelete(id){
  var n = sdNoteFind(id);
  if(!n || !sdNoteCanDelete()) return Promise.resolve(false);
  var nr = sdNoteReplies.filter(function(r){ return String(r.note_id) === String(n.id); }).length;
  if(!confirm('Изтрий съобщението до '+n.store_name+(n.supplier ? ' ('+n.supplier+')' : '')+
    (nr ? ' и '+nr+(nr === 1 ? ' отговор' : ' отговора') : '')+'?\n\nДействието е НЕОБРАТИМО.')) return Promise.resolve(false);
  return sbDelete('storno_notes', 'id=eq.'+encodeURIComponent(n.id)).then(function(res){
    if(!res.ok){ toast('Съобщението НЕ е изтрито: '+sbErrMsg(res),'#dc2626'); return false; }
    if(res.count === 0){ toast('Съобщението НЕ е изтрито (0 реда — няма право за изтриване или вече го няма)','#dc2626'); return false; }
    sdNotes = sdNotes.filter(function(x){ return x !== n; });
    sdNoteReplies = sdNoteReplies.filter(function(r){ return String(r.note_id) !== String(n.id); });
    delete sdStornoNoteFail[n.id];
    toast('✅ Съобщението е изтрито');
    renderStockDiff();
    return true;
  });
}

/* ── „🧾 Направи сторно": обичайната бланка за грешен прием, попълнена от
   съобщението. Отбелязването става в submitDiffReport, СЛЕД успешното
   подаване (sdNoteMarkStorno). ── */
function sdNoteMakeStorno(id){
  var n = sdNoteFind(id);
  if(!n || !sdNoteCanAct(n) || n.status !== 'open') return;
  if(!canSubmitWrongReceipt() && !canStoreSubmitWrongReceipt()){ toast('Нямаш право да подаваш бланка „Сторна по грешен прием"','#dc2626'); return; }
  openDiffSubmitModal({ direction:'wrong_receipt', store_name:n.store_name, counterpart:n.supplier, document_number:n.document_number });
  sdStornoNoteFor = n.id;
}
/* Провал тук НЕ трие бланката: тя е подадена и е важното. Остава червен
   маркер на картата с „Опитай пак" (правило 13). */
/* warn (по избор) - бланката е записана частично (без артикулите): при
   успешен PATCH вместо „✅" излиза това червено съобщение. */
function sdNoteMarkStorno(noteId, reportId, warn){
  sbPatch('storno_notes', 'id=eq.'+noteId, { status:'storno', report_id:reportId }).then(function(res){
    var n = sdNoteFind(noteId);
    if(!res.ok){
      sdStornoNoteFail[noteId] = reportId;
      toast((warn ? warn+'; ' : '')+'Бланката е подадена, но съобщението НЕ е отбелязано като сторно: '+sbErrMsg(res)+' — „Опитай пак" на картата','#dc2626');
    } else {
      delete sdStornoNoteFail[noteId];
      if(n){ n.status = 'storno'; n.report_id = reportId; }
      if(warn) toast(warn+' (съобщението е свързано с бланката)','#dc2626');
      else toast('✅ Бланката е подадена, съобщението е пуснато за сторно');
    }
    loadStockDiff();
  });
}
function sdNoteRetryStorno(id){
  var rid = sdStornoNoteFail[id];
  if(!rid) return;
  var n = sdNoteFind(id);
  if(!n || !sdNoteCanAct(n)) return;
  sdNoteMarkStorno(n.id, rid);
}

/* ── Известия, етап 2 (24.10.2026, решение на Тенчо 23.10: push И имейл) ──
   Тръгват САМО след натиснат бутон („Запиши" / „Изпрати" / „🔁 Прати пак"),
   никога при зареждане (правило 14).
   Кой получава:
   · ново съобщение и отговор от счетоводител/ЦО → активните акаунти на обекта
     с роля manager или sklad (касата - не);
   · отговор от обекта → авторът на съобщението (users.display_name =
     storno_notes.created_by). Не е намерен → грешка, не мълчание.
   Отговорилият не получава за собствения си отговор.
   Push: pushToPeople() по тага display_name - pushToStores() би стигнал и до
   касата (тагът store_name е на всички акаунти на обекта). display_name е
   уникален сред активните (проверено 24.10.2026).
   Записът (POST) остава при всякакъв провал тук; провалът → notify_error +
   червен знак „🔁 Прати пак" (правило 13, образец - Пикинг 2Б). */
var SD_NOTE_STORE_ROLES = ['manager','sklad'];
function sdNotePortalUrl(){ return typeof OS_PORTAL === 'string' ? OS_PORTAL : 'https://tenchotenev13-afk.github.io/Tmax-store-portal/'; }
function sdNoteResMsg(r){ return (r && r.data && r.data.message) || ('HTTP ' + ((r && r.status) || '—')); }
function sdNoteRecFind(kind, id){
  var arr = kind === 'reply' ? sdNoteReplies : sdNotes;
  return arr.find(function(x){ return String(x.id) === String(id); });
}
/* → {ok:true, rows:[{email, tag}], self:bool} | {ok:false, error}. sbGetOk, не
   sbGet: паднала заявка не бива да изглежда като „няма получател". */
function sdNoteRecipients(kind, rec, n){
  var toStore = kind === 'note' || rec.side !== 'store';
  var actor = rec.created_by;
  var q = toStore
    ? 'active=eq.true&select=email,display_name,role,store_name&store_name=eq.'+encodeURIComponent(n.store_name)+'&role=in.('+SD_NOTE_STORE_ROLES.join(',')+')'
    : 'active=eq.true&select=email,display_name,role,store_name&display_name=eq.'+encodeURIComponent(n.created_by||'');
  if(!toStore && (!n.created_by || n.created_by === actor)) return Promise.resolve({ ok:true, rows:[], self:true });
  return sbGetOk('users', q).then(function(r){
    if(!r.ok) return { ok:false, error:'получатели: '+r.error };
    var out = [], seen = {};
    r.rows.forEach(function(u){
      if(toStore && (u.store_name !== n.store_name || SD_NOTE_STORE_ROLES.indexOf(u.role) < 0)) return;
      if(!toStore && u.display_name !== n.created_by) return;
      var tag = u.display_name || u.email;
      if(!tag || tag === actor || seen[tag]) return;
      seen[tag] = 1;
      out.push({ email: String(u.email||'').trim(), tag: tag });
    });
    if(!out.length){
      if(toStore) return { ok:false, error:'няма активен акаунт (управител/склад) на '+n.store_name };
      return { ok:false, error:'авторът „'+n.created_by+'" не е намерен сред активните потребители' };
    }
    return { ok:true, rows: out };
  });
}
function sdNoteMailSubject(n){ return 'Сторно — '+n.store_name+' · '+(n.supplier || 'без доставчик'); }
function sdNoteMailHtml(kind, rec, n){
  var row = function(k, v){
    return '<tr><td style="padding:2px 10px 2px 0;font-size:12px;color:#64748b;">'+k+'</td>'+
           '<td style="padding:2px 0;font-size:12px;font-weight:600;">'+v+'</td></tr>';
  };
  var who = esc(rec.created_by||'—') + (kind === 'reply' ? ' ('+esc(SD_NOTE_SIDE[rec.side]||rec.side)+')' : '');
  var url = sdNotePortalUrl();
  var body = '<div style="font-size:15px;font-weight:700;margin-bottom:8px;">'+(kind === 'reply' ? '💬 Отговор по съобщение за сторно' : '✍️ Ново съобщение от счетоводството')+'</div>'+
    '<table style="border-collapse:collapse;margin-bottom:12px;">'+
      row('Обект:', esc(n.store_name))+
      row('Доставчик:', esc(n.supplier || 'без доставчик'))+
      row('Документ:', esc(n.document_number || '—'))+
      row('Пише:', who)+
    '</table>'+
    '<div style="font-size:13px;white-space:pre-wrap;border-left:3px solid #0f766e;padding:6px 10px;background:#f0fdfa;">'+esc(rec.body)+'</div>'+
    (kind === 'reply' ? '<div style="font-size:11.5px;color:#64748b;margin-top:8px;">По съобщението на '+esc(n.created_by||'—')+':</div><div style="font-size:12px;white-space:pre-wrap;color:#475569;">'+esc(n.body)+'</div>' : '')+
    '<p style="font-size:12px;margin-top:12px;">Отговор: портала → Разлики → 🧾 Сторна по грешен прием. <a href="'+url+'">'+url+'</a></p>';
  return emailWrap(body, 'Разлики · ТеМАХ Вътрешна платформа');
}
/* Праща и записва резултата в реда (notify_error / notified_at). → true при успех. */
function sdNoteNotify(kind, rec, isRetry){
  var n = kind === 'reply' ? sdNoteFind(rec.note_id) : rec;
  var saved = kind === 'reply' ? 'Отговорът е записан' : 'Съобщението е записано';
  if(!n) return Promise.resolve(false);
  var fail = function(e){ return { ok:false, status:0, data:{ message:String((e && e.message) || e) } }; };
  var safe = function(fn){ try { return Promise.resolve(edgeOwnRetry(fn)).catch(fail); } catch(e){ return Promise.resolve(fail(e)); } };
  var subject = sdNoteMailSubject(n);
  var text = String(rec.body||'');
  var msg = (rec.created_by||'') + ': ' + (text.length > 140 ? text.slice(0,140)+'…' : text);
  var fromName = rec.created_by ? rec.created_by+' · ТеМАХ' : undefined;
  toast('⏳ '+(isRetry ? 'Изпращам известието…' : saved+', изпращам известието…'),'#2563eb');
  return sdNoteRecipients(kind, rec, n).then(function(rc){
    if(!rc.ok) return { errs:[rc.error] };
    if(rc.self) return { self:true, errs:[] };
    var emails = rc.rows.map(function(x){ return x.email; }).filter(Boolean);
    return Promise.all([
      safe(function(){
        if(typeof pushToPeople !== 'function') return { ok:false, status:0, data:{ message:'push.js не е зареден' } };
        return pushToPeople(rc.rows.map(function(x){ return x.tag; }), subject, msg);
      }),
      safe(function(){
        if(!emails.length) return { ok:false, status:0, data:{ message:'няма имейл' } };
        if(typeof sendEmail !== 'function' || typeof emailWrap !== 'function') return { ok:false, status:0, data:{ message:'email.js не е зареден' } };
        return sendEmail(emails, subject, sdNoteMailHtml(kind, rec, n), { from_name: fromName });
      })
    ]).then(function(rs){
      var errs = [];
      if(!rs[0] || !rs[0].ok) errs.push('push: '+sdNoteResMsg(rs[0]));
      if(!rs[1] || !rs[1].ok) errs.push('имейл: '+sdNoteResMsg(rs[1]));
      return { errs: errs, names: rc.rows.map(function(x){ return x.tag; }) };
    });
  }).then(function(r){
    if(r.self){ toast('✅ '+saved); return true; }
    var errs = r.errs;
    var body = errs.length ? { notify_error: errs.join('; ') } : { notify_error: null, notified_at: new Date().toISOString() };
    var table = kind === 'reply' ? 'storno_note_replies' : 'storno_notes';
    return sbPatch(table, 'id=eq.'+encodeURIComponent(rec.id), body).then(function(res){
      /* Провалът се показва и при паднал PATCH - на картата до презареждане. */
      if(res.ok || errs.length) Object.assign(rec, body);
      renderStockDiff();
      if(errs.length){
        toast((isRetry ? 'Известието пак НЕ тръгна' : saved+', но известието НЕ тръгна')+' ('+errs.join('; ')+') — „🔁 Прати пак" на картата','#dc2626');
        return false;
      }
      if(!res.ok) toast('Известието е изпратено, но не е отбелязано: '+sbErrMsg(res),'#d97706');
      else toast('✅ '+(isRetry ? 'Известието е изпратено' : (kind === 'reply' ? 'Отговорът е изпратен' : 'Съобщението е изпратено'))+' · '+r.names.join(', '));
      return true;
    });
  });
}
/* „🔁 Прати пак" - авторът на записа, Цвети и admin. */
function sdNoteCanRenotify(rec){
  if(!currentUser || !rec) return false;
  return currentUser.role === 'admin' || sdIsCveti() || (!!rec.created_by && rec.created_by === sdActor());
}
function sdNoteNotifyFlagHtml(kind, rec){
  if(!rec || !rec.notify_error) return '';
  return '<div class="sd-note-notify-err" data-kind="'+escAttr(kind)+'" data-id="'+escAttr(rec.id)+'" style="margin-top:6px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:6px;padding:6px 10px;font-size:12px;">⚠️ Известието не тръгна: '+esc(rec.notify_error)+
    (sdNoteCanRenotify(rec) ? ' <button class="sd-note-renotify" data-kind="'+escAttr(kind)+'" data-id="'+escAttr(rec.id)+'" onclick="sdNoteRenotify(this.dataset.kind,this.dataset.id)" style="border:1px solid #dc2626;background:#fff;color:#dc2626;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:600;cursor:pointer;">🔁 Прати пак</button>' : '')+
    '</div>';
}
function sdNoteRenotify(kind, id){
  var rec = sdNoteRecFind(kind, id);
  if(!rec || !sdNoteCanRenotify(rec)) return Promise.resolve(false);
  return sdNoteNotify(kind, rec, true);
}

/* ── Известие до групата „Разлики" (етап 4, 17.11.2026) ──
   Бланка към доставчик с „📄 Без документ" или „📭 Няма входяща" → push +
   имейл до потребителите с 'razliki' в users.notify_groups (Администрация →
   Групи). От 25.11.2026 групата е Снабдяването, не Цвети (данни, писмо на
   Цвети 24.11); текстът „стока или доставка без документ" — решение на
   Тенчо 25.11. По модела на rvNotify / rvNoticeResult (revaluation.js). Вика се
   СЛЕД успешния запис и не го отменя: провал → жълт toast. sendEmail стои
   тук, за да го брои „Кой какво получава" (admin.js, WHO_BROWSER_MAILS). */
var SD_RAZLIKI_USERS_Q = 'active=eq.true&select=email,display_name,notify_groups,active';
function sdRazlikiGroupUsers(users){
  var out = [], seen = {};
  (users || []).forEach(function(u){
    if(!u || u.active === false) return;
    var g = typeof notifyGroupsOf === 'function' ? notifyGroupsOf(u) : (Array.isArray(u.notify_groups) ? u.notify_groups : []);
    if(g.indexOf('razliki') < 0) return;
    var key = u.email || u.display_name;
    if(key && !seen[key]){ seen[key] = 1; out.push(u); }
  });
  return out;
}
function sdRazlikiNotifyText(info){
  return 'Разлики · ' + info.store + ' · ' + info.counterpart + ': ' +
    (info.no_inbound ? 'няма входяща доставка в системата' : 'стока или доставка без документ');
}
function sdRazlikiNotify(info){
  var text = sdRazlikiNotifyText(info);
  var warn = function(msg){ toast('Подадено, но известието до Снабдяването ' + msg, '#d97706'); return false; };
  return sbGetOk('users', SD_RAZLIKI_USERS_Q).then(function(res){
    if(!res.ok) return warn('не тръгна (получателите не се прочетоха)');
    var rec = sdRazlikiGroupUsers(res.rows);
    if(!rec.length) return warn('няма получатели (група „Разлики" е празна)');
    var names = rec.map(function(u){ return u.display_name; }).filter(Boolean);
    var emails = rec.map(function(u){ return u.email; }).filter(Boolean);
    var by = currentUser.display_name || currentUser.email;
    var html = '<p>' + esc(text) + '</p>' +
      '<p>Подаде: ' + esc(by) + '<br>Поръчка №: ' + esc(info.order || '—') + '<br>Брой редове: ' + info.lines + '</p>' +
      '<p>Отворете в портала: Разлики → Бланки за преглед.</p>';
    var pushText = text + ' · подаде ' + by + ' · поръчка № ' + (info.order || '—') + ' · ' + info.lines + ' ред' + (info.lines === 1 ? '' : 'а');
    return Promise.all([
      names.length && typeof pushToPeople === 'function' ? pushToPeople(names, 'Разлики', pushText) : Promise.resolve({ ok: false }),
      emails.length && typeof sendEmail === 'function' ? sendEmail(emails, text, html) : Promise.resolve({ ok: false })
    ]).then(function(r){
      var bad = [];
      if(!r[0] || !r[0].ok) bad.push('push');
      if(!r[1] || !r[1].ok) bad.push('имейл');
      if(bad.length) return warn('не тръгна (' + bad.join(', ') + ')');
      return true;
    });
  }).catch(function(e){ return warn('не тръгна (' + ((e && e.message) || e) + ')'); });
}

/* ── Известие за насочените междускладови редове (етап 5а, 17.11.2026) ──
   По ЕДНО известие на получател група: wrong_barcode → 'razliki_barcode';
   pack_mismatch / similar_item → 'razliki_co'; damaged → регионалните на
   обекта. push + имейл, по модела на sdRazlikiNotify (етап 4). След
   успешния запис; провал или празна група → ЕДИН жълт toast, който казва кое
   не е тръгнало. sendEmail стои тук заради „Кой какво получава"
   (admin.js, WHO_BROWSER_MAILS). */
var SD_ROUTE_USERS_Q = 'active=eq.true&select=email,display_name,notify_groups,is_regional,assigned_stores,active';
function sdRouteRecipients(users, route, store){
  var out = [], seen = {};
  (users || []).forEach(function(u){
    if(!u || u.active === false) return;
    var ok = route === 'regional'
      ? (u.is_regional === true && sdParseArr(u.assigned_stores).indexOf(store) >= 0)
      : (sdParseArr(u.notify_groups).indexOf(SD_ROUTE_GROUP[route]) >= 0);
    var key = u.email || u.display_name;
    if(ok && key && !seen[key]){ seen[key] = 1; out.push(u); }
  });
  return out;
}
function sdRouteWho(route, store){
  return route === 'regional' ? 'регионалния на ' + store : 'група „' + SD_ROUTE_GROUP_LABEL[SD_ROUTE_GROUP[route]] + '"';
}
/* Ред в имейла и в push-а при насочване. Без количество (null / празно) —
   без частта „ — N мярка“: иначе излизаше „— — бр.“ (писмо на Миглена
   20.11.2026, решение на Тенчо 22.11). */
function sdRouteItemText(l){
  var q = (l.quantity == null) ? '' : String(l.quantity).trim();
  return (l.material_code ? l.material_code + ' ' : '') + (l.material_name || '') +
    (q ? ' — ' + q + (l.unit ? ' ' + l.unit : '') : '') +
    (sdReadsAsCode(l) ? ' · чете се като ' + sdReadsAsCode(l) : '');
}
/* Къде в портала е редът — последният ред на имейла и на push-а (01.12.2026,
   писмо на Миглена 23.11: „получавам мейла, но в портала не виждам“ — табът
   е бил на „Доставчици“). Имената на подтабовете — от DIFF_DIRECTIONS, за да
   не се разминат с лентата. Чипът „🏢 Ход: ЦО“ се вижда само от 'razliki_co'
   (sdIsCOCloser), затова се споменава само там (решение на Тенчо 02.12):
   'razliki_barcode' и регионалният получават подтаба + надписа на реда. */
function sdNotifyWhereText(route){
  var tab = function(dir){ var d = DIFF_DIRECTIONS.filter(function(x){ return x[0] === dir; })[0]; return d ? d[1] : dir; };
  var base = 'Отворете: Разлики → ';
  if(route === 'supplier') return base + tab('supplier');
  if(route === 'co') return base + tab('interstore') + ' → бърз филтър „🏢 Ход: ЦО“';
  if(route === 'co_barcode' || route === 'regional') return base + tab('interstore') + ' (редът е с надпис „' + sdRouteLabel(route) + '“)';
  return base + tab('interstore');
}
/* Бланка към ДОСТАВЧИК (01.12.2026, въпрос 5 на Миглена 20.11): ред с
   грешен баркод вдига СЪЩОТО известие до 'razliki_barcode' като при
   междускладов, но НЕ се насочва — sdLineRoute за доставчик остава
   'warehouse', редът е при Контролинга за решение (Заприх. / Връщане / …). */
function sdSupplierNotifyRoute(l){
  return (l && String(l.difference_category || '') === 'wrong_barcode') ? 'co_barcode' : 'warehouse';
}
/* Съобщението след подаване — към кого отива бланката (решение на Тенчо
   22.11.2026). Доставчик и сторна — Цветелина. Междускладова — по редовете,
   по ЕДНОТО правило sdLineRoute: складът (counterpart) / Централен офис
   (co и co_barcode) / регионалният мениджър; смесени — изредени в едно
   изречение в този ред. Без редове → като към склада. */
function sdSubmitToastText(direction, counterpart, lines){
  var base = '✅ Бланката е подадена! ';
  if(direction === 'between_stores') return base + (counterpart || 'Изпращачът') + ' ще отговори (срок ' + SD_BS_DEADLINE_DAYS + ' работни дни).';
  if(direction !== 'interstore') return base + 'Контролингът ще я прегледа.';
  var has = { warehouse: false, co: false, regional: false };
  (lines || []).forEach(function(l){
    var rt = sdLineRoute(l, { direction: 'interstore' });
    has[(rt === 'co' || rt === 'co_barcode') ? 'co' : (rt === 'regional' ? 'regional' : 'warehouse')] = true;
  });
  var parts = [];
  if(has.warehouse) parts.push('склада');
  if(has.co) parts.push('Централен офис');
  if(has.regional) parts.push('регионалния мениджър');
  if(!parts.length || (parts.length === 1 && has.warehouse)) return base + (counterpart || 'Складът') + ' ще отговори.';
  if(parts.length === 1) return base + 'Отива към ' + parts[0] + '.';
  var last = parts.pop();
  return base + 'Отива към ' + parts.join(', към ') + ' и към ' + last + '.';
}
function sdRouteNotify(info){
  var byRoute = {}, order = [];
  var sup = info.direction === 'supplier';
  (info.lines || []).forEach(function(l){
    var rt = sup ? sdSupplierNotifyRoute(l) : sdLineRoute(l, { direction: 'interstore' });
    if(rt === 'warehouse') return;
    if(rt === 'co_barcode' || rt === 'co' || rt === 'regional'){
      if(!byRoute[rt]){ byRoute[rt] = []; order.push(rt); }
      byRoute[rt].push(l);
    }
  });
  var by = currentUser.display_name || currentUser.email;
  var fails = [];
  return sbGetOk('users', SD_ROUTE_USERS_Q).then(function(res){
    if(!res.ok){ order.forEach(function(rt){ fails.push(sdRouteWho(rt, info.store) + ' — получателите не се прочетоха'); }); return; }
    return Promise.all(order.map(function(rt){
      var rec = sdRouteRecipients(res.rows, rt, info.store);
      if(!rec.length){ fails.push(sdRouteWho(rt, info.store) + ' — няма получатели'); return null; }
      var cats = [];
      byRoute[rt].forEach(function(l){ var c = diffCategoryLabel(l.difference_category); if(cats.indexOf(c) < 0) cats.push(c); });
      var text = 'Разлики · ' + info.store + ' · ' + cats.join(', ') + ' (' + byRoute[rt].length + ' арт.)';
      var items = byRoute[rt].map(function(l){
        return sdRouteItemText(l);
      });
      var where = sdNotifyWhereText(sup ? 'supplier' : rt);
      var html = '<p>' + esc(text) + '</p><p>' + (sup ? 'Доставчик: ' : 'Склад: ') + esc(info.counterpart || '—') + '<br>Подаде: ' + esc(by) + '</p>' +
        '<ul>' + items.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>' +
        (sup ? '<p>Редът остава при Контролинга за решение.</p>' : '') +
        '<p>' + esc(where) + '</p>';
      var names = rec.map(function(u){ return u.display_name; }).filter(Boolean);
      var emails = rec.map(function(u){ return u.email; }).filter(Boolean);
      return Promise.all([
        names.length && typeof pushToPeople === 'function' ? pushToPeople(names, 'Разлики', text + ' · ' + items.join('; ') + ' · ' + where) : Promise.resolve({ ok: false }),
        emails.length && typeof sendEmail === 'function' ? sendEmail(emails, text, html) : Promise.resolve({ ok: false })
      ]).then(function(r){
        var bad = [];
        if(!r[0] || !r[0].ok) bad.push('push');
        if(!r[1] || !r[1].ok) bad.push('имейл');
        if(bad.length) fails.push(sdRouteWho(rt, info.store) + ' — ' + bad.join(', '));
      }).catch(function(e){ fails.push(sdRouteWho(rt, info.store) + ' — ' + ((e && e.message) || e)); });
    }));
  }).catch(function(e){ fails.push('известието — ' + ((e && e.message) || e)); }).then(function(){
    if(fails.length){ toast('Подадено, но известието не тръгна: ' + fails.join('; '), '#d97706'); return false; }
    return true;
  });
}

function submitDiffReport(){
  if(isLogisticsWarehouseUser()){ toast('Нямаш права за това действие','#dc2626'); return; }
  var store=(document.getElementById('diff-store').value||'').trim();
  var direction=document.getElementById('diff-direction').value||'interstore';
  var counterpart=document.getElementById('diff-counterpart').value.trim();
  var items=collectDiffItems();
  if(!store){toast('Избери магазин','#dc2626');return;}
  /* Твърдият гейт за посоката е ТУК, не само в скритата опция на селекта -
     подаването ражда глоба и не бива да зависи от това какво е рендирано. */
  if(direction==='wrong_receipt'&&!canSubmitWrongReceipt()){
    if(!canStoreSubmitWrongReceipt()){
      toast('Нямаш право да подаваш бланка „Сторна по грешен прием"','#dc2626');
      return;
    }
    /* Магазинът - само за своя обект. Полето е заключено в модала, но
       скрито поле не е защита. */
    var ownStores=assignedStores()||[];
    if(ownStores.indexOf(store)<0){
      toast('„Сторна по грешен прием" се подава само за твоя обект','#dc2626');
      return;
    }
  }
  /* Празната насрещна страна минаваше тихо. Бланка без изпращач/доставчик не
     стига до никого - и двата списъка тръгват от празна опция, значи "не съм
     избрал" е стойност по подразбиране, не изключение. */
  if(!counterpart){
    toast(direction==='interstore'?'Избери склад изпращач':(direction===SD_BS?'Избери обект изпращач':'Избери доставчик'),'#dc2626');
    return;
  }
  /* ИД № (изходящата на склада) — задължителна при междускладов, само цифри
     (razliki-id-nomer, 28.11.2026). При другите посоки полето го няма. */
  var obEl=document.getElementById('diff-outbound');
  var outboundDoc=direction==='interstore' && obEl ? diffOutboundNorm(obEl.value) : '';
  if(direction==='interstore' && !diffOutboundValid(outboundDoc)){
    toast(outboundDoc?'ИД №: само цифри (изходящата доставка на склада, 80…)':'Впиши ИД № — изходящата доставка на склада (80…)','#dc2626');
    if(obEl) obEl.focus();
    return;
  }
  /* „🟫 Входяща за палет": избран палет, брой палети цяло > 0, списъкът
     прочетен - иначе нищо не се записва. Преди проверката за наименование:
     ред без избран палет е с празно име и иначе би казал „впиши наименование". */
  var palletBad=diffPalletRowsProblem();
  if(palletBad){
    toast(palletBad.msg,'#dc2626');
    if(palletBad.el) palletBad.el.focus();
    return;
  }
  /* Започнат ред без наименование спира подаването и се посочва поименно -
     иначе се губеше тихо (collectDiffItems го изхвърля). */
  var missingName=diffRowsMissingName();
  if(missingName.length){
    toast((missingName.length===1?'Ред ':'Редове ')+missingName.join(', ')+': впиши наименование на артикула','#dc2626');
    diffFocusRowName(missingName[0]);
    return;
  }
  if(!items.length){toast('Добави поне един артикул с наименование','#dc2626');return;}
  /* Междускладов: категорията е задължителна на всеки ред (среща 12.11.2026).
     Доставчик и сторна — без промяна. Номерата са на екрана, 1-базирани. */
  /* МО1б: получателят в ключа, изпращачът — друг обект (= rzBsSubmitCheck). */
  if(direction===SD_BS){
    var bsAll=sdBsAllStores.length ? sdBsAllStores : (Array.isArray(allStoresCache) ? allStoresCache : []);
    if(!bsAll.length){ toast('Списъкът с обекти още се зарежда — опитай пак','#d97706'); return; }
    var bsDeny=sdBsSubmitCheck(store, counterpart, sdBsKeyStores, bsAll);
    if(bsDeny){ toast(bsDeny.msg,'#dc2626'); return; }
  }
  if(direction==='interstore' || direction===SD_BS){
    var missingCat=diffRowsMissingCategory();
    if(missingCat.length){
      toast((missingCat.length===1?'Ред ':'Редове ')+missingCat.join(', ')+': избери категория','#dc2626');
      return;
    }
  }
  if(direction===SD_BS){
    for(var bi=0; bi<items.length; bi++){
      var catDeny=sdBsLineCheck(items[bi].category);
      if(catDeny){ toast('Ред '+(bi+1)+': '+catDeny.msg,'#dc2626'); return; }
    }
  }
  /* Номер на документ в количеството спира подаването ПРЕДИ качването на
     снимките и POST-а - иначе стига до базата като 180486328 бройки. */
  var qtyDocNum=diffRowQtyLikeDocNum();
  if(qtyDocNum){
    toast('Ред '+qtyDocNum.row+': '+diffQtyDocNumMsg(qtyDocNum.value),'#dc2626');
    qtyDocNum.el.focus();
    return;
  }
  /* „Поръчка №" (41… или 43…): задължителна при посока доставчик без „без документ"
     и винаги при сторна по грешен прием (там отметка няма - сторната тръгва
     от фактура); попълнена ли е — и навсякъде другаде трябва да е валидна.
     Спира ПРЕДИ снимките и POST-а, както проверката за количеството по-горе:
     входящата доставка (180…) иначе стига до базата като поръчка. При
     междускладов полето го няма в DOM-а, тоест orderNum е ''. */
  var orderEl=document.getElementById('diff-order-num');
  var orderNum=orderEl?String(orderEl.value||'').trim():'';
  var noDocEarly=document.getElementById('diff-no-doc');
  var orderRequired=(direction==='supplier' && !(noDocEarly && noDocEarly.checked)) || direction==='wrong_receipt';
  if((orderNum||orderRequired) && !diffOrderNumValid(orderNum)){
    toast('Поръчка №: впиши номер на поръчка 41… или 43…, не входяща доставка','#dc2626');
    if(orderEl) orderEl.focus();
    return;
  }

  /* Етап 3 (16.11.2026, Цвети): стоковата разписка е отделно задължително
     поле при доставчик без „Без документ" и при сторна (вкл. „🧾 Направи
     сторно" от счетоводителя - същата форма). Спира ПРЕДИ POST-а. Снимките
     (файлове без kind) и стоковата се броят поотделно. */
  var stokovaFiles=diffPendingPhotos.filter(diffIsStokova);
  var itemPhotos=diffPendingPhotos.filter(function(p){ return !diffIsStokova(p); });
  var noDocStk=direction==='supplier' && !!(noDocEarly && noDocEarly.checked);
  if(((direction==='supplier' && !noDocStk) || direction==='wrong_receipt') && !stokovaFiles.length){
    toast('Прикачете стоковата разписка на доставчика','#dc2626');
    return;
  }
  /* Баркод (само цифри, 8+) вместо SAP код → поне една СНИМКА на артикула.
     „Без документ" НЕ отменя това - снимката е на артикула, не на документа;
     стоковата не се брои за снимка. */
  if(direction==='supplier' || direction==='wrong_receipt'){
    var bcRows=diffRowsBarcodeLike();
    if(bcRows.length && !itemPhotos.length){
      toast((bcRows.length===1?'Ред ':'Редове ')+bcRows.join(', ')+': кодът изглежда като баркод — прикачете снимка на артикула','#dc2626');
      return;
    }
  }

  /* Реална проверка за задължителни снимки (не само текстова подсказка) -
     ако поне 1 артикул е с категория, изискваща снимки, а няма качена нито 1 */
  var needsPhotos=items.some(function(it){
    var meta=it.category?diffCatMeta(it.category):null;
    return meta&&meta[3];
  });
  /* "Без документ" важи само при посока доставчик - при другите посоки
     отметката не се рисува, но проверката е и тук, за да не зависи от DOM-а. */
  var noDocEl=document.getElementById('diff-no-doc');
  var noDocument = direction==='supplier' && !!(noDocEl && noDocEl.checked);
  if(needsPhotos&&!noDocument&&!itemPhotos.length){
    var catsNeeding=items.filter(function(it){var m=it.category?diffCatMeta(it.category):null;return m&&m[3];})
      .map(function(it){return diffCategoryLabel(it.category);})
      .filter(function(v,i,arr){return arr.indexOf(v)===i;});
    toast('📸 Снимки са задължителни за: '+catsNeeding.join(', '),'#dc2626');
    return;
  }
  /* „📭 Няма входяща" (етап 4) - само при доставчик и никога заедно с „без
     документ" (отметките се изключват и в DOM-а, тук е твърдата защита).
     Поръчката и стоковата вече са проверени по-горе като при обикновена
     бланка - тази отметка не отменя нищо. */
  var noInbEl=document.getElementById('diff-no-inbound');
  var noInbound = direction==='supplier' && !noDocument && !!(noInbEl && noInbEl.checked);

  var reportData={
    direction:direction,
    store_name:store,
    counterpart:counterpart,
    document_number:document.getElementById('diff-docnum').value.trim(),
    /* ИД № — само при междускладов; иначе null. */
    outbound_doc:direction==='interstore' ? outboundDoc : null,
    doc_date:document.getElementById('diff-docdate').value||null,
    general_comment:document.getElementById('diff-comment').value.trim(),
    photos:diffPendingPhotos,
    /* Винаги булев - false, а не липсващ ключ, когато отметката е изключена. */
    no_document:noDocument,
    no_inbound:noInbound
  };
  /* МО1в: превозът и товарът от Трансфери (razliki-api сверява изпращача). */
  if(direction===SD_BS && sdBsTransferLink){
    reportData.transfer_id=sdBsTransferLink.transfer_id;
    reportData.transfer_cargo_id=sdBsTransferLink.transfer_cargo_id;
  }
  /* Редовете — без report_id / обект / доставчик / статус / кой: тях ги
     слага сървърът (razliki-api → rpc razliki_report_submit). */
  var lineItems=items.map(function(it){
    return {
      material_code:it.sap,
      material_name:it.name,
      quantity:it.qty,
      quantity_supplier_doc:it.qtySupplierDoc,
      quantity_received:it.qtyReal,
      difference_category:it.category,
      reads_as_code:it.category==='wrong_barcode'?(it.readsAs||null):null,
      unit:it.unit,
      comment:it.comment,
      /* „Поръчка №" от формата - на ВСЕКИ ред (41…); празно → null. */
      order_number:orderNum||null
    };
  });

  /* Р1 (14.12.2026): бланката и редовете — в ЕДНА транзакция на сървъра.
     Провал → нищо не е записано и формата остава отворена и попълнена
     (вкл. снимките); 401 → повторен вход и същата заявка. Дотогава бяха две
     заявки и можеше да остане бланка без редове. */
  razlikiApi('report_submit',{report:reportData, lines:lineItems}).then(function(res){
    if(res.busy) return;
    if(!res.ok){razlikiFail('Грешка при запис на бланката',res);return;}
    var report=res.data.report||{};
    var lines=lineItems.map(function(it){
      return Object.assign({report_id:report.id, store_name:store, supplier:counterpart, status:'new'}, it);
    });
        /* Бланка от „🧾 Направи сторно": съобщението се отбелязва СЛЕД успешното
           подаване. Идентификаторът се чете преди closeDiffSubmitModal (тя го нулира). */
        var stornoNoteId=sdStornoNoteFor;
        closeDiffSubmitModal();
        if(stornoNoteId){ sdNoteMarkStorno(stornoNoteId, report.id); return; }
        toast(sdSubmitToastText(direction, counterpart, lines));
        loadStockDiff();
        /* Етап 4: известие до групата „Разлики" - след успешния запис,
           fire-and-forget (провалът дава жълт toast, бланката остава). */
        if(direction==='supplier' && (noDocument || noInbound)){
          sdRazlikiNotify({ store:store, counterpart:counterpart, no_document:noDocument,
            no_inbound:noInbound, order:orderNum, lines:lines.length });
        }
        /* Етап 5а: насочените редове (ЦО / регионалният) — известие след
           успешния запис, само за ТАЗИ бланка (без задна дата). */
        /* МО1б: известие до изпращача (manager + sklad) — push + имейл. */
        /* МО1в: знакът „📝 Има разлика“ на товара в Трансфери — веднага. */
        if(direction===SD_BS && reportData.transfer_cargo_id && typeof tfAfterDiffSubmit==='function'){
          tfAfterDiffSubmit(reportData.transfer_cargo_id, report);
        }
        if(direction===SD_BS){
          sdBsNotify('submit', { rep: Object.assign({ direction:SD_BS, store_name:store, counterpart:counterpart, created_at:new Date().toISOString() }, report), lines: lines });
        }
        if(direction==='interstore'){
          var routed=lines.filter(function(x){ return sdLineRoute(x,{direction:'interstore'})!=='warehouse'; });
          if(routed.length) sdRouteNotify({ store:store, counterpart:counterpart, lines:routed });
        }
        /* 01.12.2026: доставчик + грешен баркод — известие до 'razliki_barcode',
           редът НЕ се насочва (sdSupplierNotifyRoute). */
        if(direction==='supplier'){
          var supBc=lines.filter(function(x){ return sdSupplierNotifyRoute(x)!=='warehouse'; });
          if(supBc.length) sdRouteNotify({ direction:'supplier', store:store, counterpart:counterpart, lines:supBc });
        }
  });
}

/* ══════════════════════════════════════════
   ИМЕЙЛ ДО ДОСТАВЧИК/ИЗПРАЩАЧ (само Цветелина Тенева)
══════════════════════════════════════════ */

/* ── ПОЛУЧАТЕЛИ И ДОПЪЛНИТЕЛНИ ФАЙЛОВЕ ЗА ПИСМОТО ДО ДОСТАВЧИКА ──
   Полето "До" приемаше един низ и го подаваше непокътнат: "a@x.bg, b@y.bg"
   стигаше до SMTP като ЕДИН адрес със запетая вътре и писмото не тръгваше
   доникъде. sendEmail() (email.js) от самото начало приема масив - грешката
   беше само в извикващия, затова email.js не се пипа. */
var DIFF_MAIL_MAX_BYTES = 15 * 1024 * 1024; /* общо за ВСИЧКИ прикачени */

/* Разделя по запетая И точка-запетая (Outlook лепи с точка-запетая), trim-ва,
   изхвърля празните и дедуплицира БЕЗ разлика в регистъра - "A@x.bg" и
   "a@X.BG" са един и същи адрес и вторият само би дублирал писмото. */
function sdSplitEmails(str){
  var seen = {}, out = [];
  String(str||'').split(/[,;]/).forEach(function(part){
    var e = part.trim();
    if(!e) return;
    var k = e.toLowerCase();
    if(seen[k]) return;
    seen[k] = true;
    out.push(e);
  });
  return out;
}

/* Груба проверка, НЕ RFC валидатор: има ли @, има ли точка след него с поне
   един знак между двете, и не свършва ли на точка. Смисълът е да се хване
   очевидната грешка ПРЕДИ изпращане - SMTP отказва ЦЯЛОТО писмо заради един
   сгрешен адрес и не казва кой е, тоест Цвети вижда само "не се изпрати". */
function sdInvalidEmails(arr){
  return (arr||[]).filter(function(e){
    var at = e.indexOf('@');
    if(at < 1) return true;
    if(/\s/.test(e)) return true;
    var dot = e.indexOf('.', at);
    if(dot < at + 2) return true;
    return e.charAt(e.length-1) === '.';
  });
}

/* Размерът, който РЕАЛНО тръгва по мрежата: дължината на base64 низовете,
   както стоят в JSON payload-а. НЕ суровите байтове на файловете -
   кодирането раздува с около 33% и проверка върху суровия размер пуска
   комплект от 14 MB, който заминава като ~18.7 MB. SMTP го отрязва, след
   като потребителят вече е видял зелено - тоест по-лошо, отколкото изобщо
   да няма проверка. */
function sdAttachPayloadBytes(atts){
  return (atts||[]).reduce(function(sum,a){ return sum + String((a&&a.content)||'').length; }, 0);
}
function sdFmtSize(bytes){
  var b = Number(bytes)||0;
  if(b < 1024) return b + ' B';
  if(b < 1024*1024) return (b/1024).toFixed(0) + ' KB';
  return (b/1024/1024).toFixed(1) + ' MB';
}

/* Файловете, добавени РЪЧНО в текущо отвореното писмо. Държат се тук, а не в
   DOM-а, защото минават през компресия и base64 четене, тоест не са готови в
   момента на избора.
   ИЗЧИСТВА СЕ и при отваряне, и при затваряне на модала. Без това файловете
   от предишното писмо заминават със следващото - тихо и към ДРУГ доставчик. */
var diffEmailExtraFiles = [];

function diffEmailResetExtras(){
  diffEmailExtraFiles = [];
  var box = document.getElementById('de-extra-list');
  if(box) box.innerHTML = '';
  diffEmailUpdateCounts();
}

/* Броячът отразява ДВАТА източника - снимките от бланката и ръчно добавените.
   Броят на снимките стои в data-photos на самия ред, за да не зависи функцията
   от глобално състояние (и за да работи при пряко рендиране на модала). */
function diffEmailUpdateCounts(){
  var note = document.getElementById('de-photos-note');
  if(!note) return;
  var n = parseInt(note.getAttribute('data-photos')||'0',10) || 0;
  var m = diffEmailExtraFiles.length;
  note.textContent = '📎 Ще бъдат прикачени ' + n + ' снимк' + (n===1?'а':'и') + ' от бланката' +
    (m ? ' и ' + m + ' допълнител' + (m===1?'ен файл':'ни файла') : '') + '.';
}

function diffEmailRenderExtras(){
  var box = document.getElementById('de-extra-list');
  if(box){
    box.innerHTML = diffEmailExtraFiles.map(function(f){
      return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 0;font-size:12px;">'+
        '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+(f.pending?'⏳ ':'📄 ')+esc(f.name)+
        ' <span style="color:#94a3b8;">'+sdFmtSize(f.size)+'</span></span>'+
        '<button data-fid="'+esc(f.id)+'" onclick="diffEmailRemoveExtra(this.dataset.fid)" title="Махни файла" '+
        'style="border:1px solid #e2e8f0;background:#f8fafc;color:#94a3b8;border-radius:5px;padding:1px 7px;font-size:11px;cursor:pointer;flex-shrink:0;">✕</button>'+
      '</div>';
    }).join('');
  }
  diffEmailUpdateCounts();
}

function diffEmailRemoveExtra(id){
  diffEmailExtraFiles = diffEmailExtraFiles.filter(function(f){ return f.id !== id; });
  diffEmailRenderExtras();
}

/* Изображенията минават през същата компресия като снимките към бланката
   (diffUploadPhoto), останалите файлове се четат както са. */
function diffEmailAddFiles(input){
  var files = Array.prototype.slice.call((input && input.files) || []);
  if(!files.length) return;
  /* Нулира се, за да може СЪЩИЯТ файл да бъде избран пак, ако е бил махнат
     с ✕ - иначе change не се вдига втори път. */
  try{ input.value = ''; }catch(e){}
  files.forEach(function(file){
    var id = 'ef-' + Math.random().toString(36).slice(2,10);
    var isImg = !!(file.type && file.type.indexOf('image/') === 0);
    diffEmailExtraFiles.push({ id:id, name:file.name||'файл', size:file.size||0, content:'', pending:true });
    diffEmailRenderExtras();
    diffCompressImage(file, 1600, 0.75).then(function(blob){
      return diffBlobToBase64(blob).then(function(b64){
        var rec = diffEmailExtraFiles.find(function(x){ return x.id === id; });
        if(!rec) return; /* махнат е с ✕, докато се е четял */
        rec.content = b64;
        rec.size = (blob && blob.size) || rec.size;
        /* Разширението става .jpg САМО ако компресията наистина е върнала
           jpeg - при неуспех diffCompressImage връща оригинала. */
        if(isImg && blob && blob.type === 'image/jpeg') rec.name = diffEmailJpgName(file.name);
        rec.pending = false;
        diffEmailRenderExtras();
      });
    }).catch(function(){
      diffEmailExtraFiles = diffEmailExtraFiles.filter(function(x){ return x.id !== id; });
      toast('⚠️ Файлът не можа да се прочете: ' + (file.name||''), '#dc2626');
      diffEmailRenderExtras();
    });
  });
}

function diffEmailJpgName(name){
  return String(name||'снимка').replace(/\.[^.]+$/,'') + '.jpg';
}

/* Телефонът на Цветелина Тенева под подписа на ВСЕКИ имейл до доставчик,
   който и да го праща — отговорите на доставчиците отиват при нея (решение
   21.10.2026). Само при посока доставчик. */
var DIFF_EMAIL_PHONE = '+359 884733836';
/* Поръчката на бланката за писмото до доставчик (Цвети, 20-21.10.2026):
   доставчиците не познават входящата доставка (180…), а само поръчката, и
   всяка бланка е по една поръчка. Връща order_number, ако всички непразни
   по редовете са еднакви и валидни (diffOrderNumValid); иначе '' — тогава
   темата и текстът остават с входящата. Едно място за темата и за текста. */
function diffReportOrderNum(rep,lines){
  if(!rep || rep.direction!=='supplier') return '';
  var ords=(lines||[]).map(function(l){ return String(l.order_number||'').trim(); }).filter(Boolean);
  if(!ords.length || !diffOrderNumValid(ords[0])) return '';
  return ords.every(function(o){ return o===ords[0]; }) ? ords[0] : '';
}
function diffEmailBodyHtml(rep,lines,note){
  var ord=diffReportOrderNum(rep,lines);
  var h='<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937;">';
  h+='<p>Здравейте,</p>';
  h+='<p>Установени са разлики при '+diffDirEmailPhrase(rep.direction)+' — '+esc(rep.counterpart||'')+
     /* „Без документ" + поръчка → и двете: доставчикът познава само поръчката. */
     (rep.no_document?', документ: няма (стока без документ)'+(ord?', поръчка №'+esc(ord):''):(ord?', поръчка №'+esc(ord):
       /* Междускладов с ИД (razliki-id-nomer): складът търси по своята
          изходяща — тя е първа, ВД на обекта след нея. */
       (rep.direction==='interstore'&&rep.outbound_doc?', изходяща доставка (ИД) №'+esc(rep.outbound_doc)+(rep.document_number?', входяща (ВД) №'+esc(rep.document_number):''):
       (rep.document_number?', документ №'+esc(rep.document_number):''))))+
     (rep.doc_date?', дата '+fmtDate(rep.doc_date):'')+'.</p>';
  var isSupplier=rep.direction==='supplier';
  h+='<table style="width:100%;border-collapse:collapse;font-size:13px;margin:14px 0;">';
  var emQty=diffQtyLabels(rep.direction);
  h+='<tr style="background:#f3f4f6;"><th style="border:1px solid #ccc;padding:6px;text-align:left;">SAP №</th><th style="border:1px solid #ccc;padding:6px;text-align:left;">Артикул</th><th style="border:1px solid #ccc;padding:6px;text-align:left;">Категория</th><th style="border:1px solid #ccc;padding:6px;text-align:right;">'+emQty.doc+'</th>'+
    (isSupplier?'<th style="border:1px solid #ccc;padding:6px;text-align:right;">По стокова на дост.</th>':'')+
    '<th style="border:1px solid #ccc;padding:6px;text-align:right;">'+emQty.realShort+'</th><th style="border:1px solid #ccc;padding:6px;text-align:left;">Коментар</th></tr>';
  lines.forEach(function(l){
    h+='<tr><td style="border:1px solid #ccc;padding:6px;">'+esc(l.material_code||'')+'</td>'+
       '<td style="border:1px solid #ccc;padding:6px;">'+esc(l.material_name||'')+'</td>'+
       '<td style="border:1px solid #ccc;padding:6px;">'+diffCategoryLabel(l.difference_category)+'</td>'+
       '<td style="border:1px solid #ccc;padding:6px;text-align:right;">'+(l.quantity!=null?l.quantity:'—')+'</td>'+
       (isSupplier?'<td style="border:1px solid #ccc;padding:6px;text-align:right;">'+(l.quantity_supplier_doc!=null?l.quantity_supplier_doc:'—')+'</td>':'')+
       '<td style="border:1px solid #ccc;padding:6px;text-align:right;">'+(l.quantity_received!=null?l.quantity_received:'—')+'</td>'+
       '<td style="border:1px solid #ccc;padding:6px;">'+esc(l.comment||'')+'</td></tr>';
  });
  h+='</table>';
  if(rep.general_comment) h+='<p><strong>Допълнителна информация:</strong> '+esc(rep.general_comment)+'</p>';
  var photos=Array.isArray(rep.photos)?rep.photos:[];
  /* Стоковата тръгва с писмото като всеки файл от photos; в текста се казва
     отделно. Бланка без стокова - старият ред без промяна. */
  var stkN=photos.filter(diffIsStokova).length, picN=photos.length-stkN;
  if(stkN) h+='<p>📎 Към този имейл са прикачени стоковата разписка ('+stkN+' файл'+(stkN===1?'':'а')+')'+(picN?' и '+picN+' снимк'+(picN===1?'а':'и'):'')+'.</p>';
  else if(photos.length) h+='<p>📎 Прикачени са '+photos.length+' снимк'+(photos.length===1?'а':'и')+' към този имейл.</p>';
  if(note) h+='<p>'+esc(note).replace(/\n/g,'<br>')+'</p>';
  /* resolution_comment НЕ влиза в писмото. Той е вътрешният коментар на
     счетоводството към МАГАЗИНА - реално изпратено писмо е носило „Няма
     качена стокова на доставчика! 1 бр е изписан- 4200017186", което няма
     работа при доставчика. Остава видим вътре в портала: таблицата в таба
     (ред 370), картата на бланката (1499) и свободното търсене (1404).
     В печатната бланка го няма и досега - там колоната „Коментар" е
     l.comment, същото поле като в имейла.
     Към доставчика тръгва само това, което е за него: l.comment в колоната
     „Коментар" (пише го магазинът), rep.general_comment и свободният текст
     от полето „Съдържание".
     Не връщай блока и не го прави условен - функцията храни И
     предварителния преглед, И самото изпращане, тоест преглед, различен от
     изпратеното, е по-лошо от изтичането. Заковано в
     tests/diff-email-internal-comment.test.js. */
  h+='<p>Поздрави,<br>'+esc(currentUser.display_name||currentUser.email)+'<br>ТеМАХ'+
     (rep.direction==='supplier'?'<br>Тел: '+esc(DIFF_EMAIL_PHONE):'')+'</p>';
  h+='</div>';
  return h;
}

function diffEmailModalHtml(rep,lines){
  /* Поръчката вместо входящата при доставчик — същата функция като текста. */
  /* Междускладов с ИД — темата е по ИД (складът търси по него). */
  var subjNum=diffReportOrderNum(rep,lines)||(rep.direction==='interstore'&&rep.outbound_doc)||rep.document_number;
  var subject=(subjNum?subjNum+' - ':'')+'РАЗЛИКИ ('+esc(rep.store_name||'')+')';
  return '<div class="bov" id="diff-email-ov"><div class="bmod" style="width:680px;max-height:90vh;overflow-y:auto;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">'+
    '<div style="font-size:16px;font-weight:700;">✉️ Изпрати имейл до '+diffDirEmailTo(rep.direction)+'</div>'+
    '<button onclick="closeDiffEmailModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+

    '<label class="fl">До (имейл на '+diffDirEmailOf(rep.direction)+') *</label>'+
    '<input class="fi" id="de-to" list="de-supplier-list" placeholder="name@supplier.bg">'+
    '<datalist id="de-supplier-list"></datalist>'+
    '<div style="font-size:11.5px;color:#94a3b8;margin-top:3px;" id="de-to-hint">Няколко адреса се разделят със запетая.</div>'+

    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">'+
    '<div><label class="fl">Копие до (CC)</label><input class="fi" id="de-cc" value="'+esc(currentUser.email||'')+'"></div>'+
    '<div><label class="fl">Отговори на (Reply-To)</label><input class="fi" id="de-reply" value="'+esc(currentUser.email||'')+'"></div>'+
    '</div>'+

    '<label class="fl" style="margin-top:8px;">Тема</label>'+
    '<input class="fi" id="de-subject" value="'+esc(subject)+'">'+

    '<label class="fl" style="margin-top:8px;">Съдържание</label>'+
    '<textarea class="fi" id="de-body-note" rows="2" placeholder="(незадължително) допълнителен текст под таблицата и прикачените файлове..."></textarea>'+

    '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;margin-top:8px;max-height:220px;overflow-y:auto;font-size:12px;">'+
    diffEmailBodyHtml(rep,lines)+
    '</div>'+

    '<div style="font-size:12px;color:#64748b;margin-top:8px;" id="de-photos-note" data-photos="'+((rep.photos||[]).length)+'">📎 Ще бъдат прикачени '+((rep.photos||[]).length)+' снимк'+((rep.photos||[]).length===1?'а':'и')+' от бланката.</div>'+
    /* Ръчно добавени файлове - отделни от снимките на бланката. Списъкът се
       пълни от diffEmailAddFiles() и се ИЗЧИСТВА при всяко отваряне и
       затваряне на модала. */
    '<label class="fl" style="margin-top:8px;">Допълнителни файлове</label>'+
    '<input type="file" id="de-extra-files" multiple onchange="diffEmailAddFiles(this)" style="font-size:12px;">'+
    '<div id="de-extra-list" style="margin-top:4px;"></div>'+
    /* Явно казано, защото тихата липса подвежда точно колкото тихото
       изпращане: без този ред Цвети пише вътрешния коментар и предполага,
       че доставчикът го чете. */
    '<div style="font-size:11.5px;color:#94a3b8;margin-top:4px;" id="de-internal-note">🔒 Вътрешните коментари по редовете не се изпращат на доставчика.</div>'+

    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
    '<button onclick="closeDiffEmailModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:8px 18px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button id="de-send-btn" data-rid="'+rep.id+'" onclick="sendDiffEmail(this.dataset.rid)" style="border:none;background:#0ea5e9;color:#fff;border-radius:8px;padding:8px 20px;font-size:13px;font-weight:600;cursor:pointer;">✉️ Изпрати</button>'+
    '</div></div></div>';
}

function openDiffEmailModal(reportId){
  if(!canSendDiffEmail()){toast('Само Контролингът/admin може да изпраща имейли до доставчици','#dc2626');return;}
  var rep=diffReports.find(function(r){return String(r.id)===String(reportId);});
  if(!rep){toast('Бланката не е намерена','#dc2626');return;}
  var lines=sdData.filter(function(x){return x.report_id===rep.id;});
  var old=document.getElementById('diff-email-ov'); if(old)old.remove();
  document.body.insertAdjacentHTML('beforeend',diffEmailModalHtml(rep,lines));
  document.getElementById('diff-email-ov').classList.add('open');
  /* И при отваряне, и при затваряне: остатък от предишното писмо би заминал
     към ДРУГ доставчик, без някой да го е избирал. */
  diffEmailResetExtras();
  if(rep.counterpart) document.getElementById('de-to').value=''; /* оставяме празно - Цветелина избира от списъка или пише ръчно */

  /* Автоматично предлагане на имейл на доставчика от Контакти */
  sbGet('contacts','type=eq.supplier&order=name').then(function(rows){
    if(!Array.isArray(rows))return;
    var dl=document.getElementById('de-supplier-list');
    if(!dl)return;
    dl.innerHTML=rows.filter(function(c){return c.email;}).map(function(c){
      return '<option value="'+esc(c.email)+'">'+esc(c.name||'')+'</option>';
    }).join('');
    /* ако името на доставчика/изпращача съвпада приблизително с контакт - предлагаме директно */
    if(rep.counterpart){
      var match=rows.find(function(c){return c.email && c.name && c.name.toLowerCase().indexOf(rep.counterpart.toLowerCase())>=0;});
      var toEl=document.getElementById('de-to');
      if(match && toEl) toEl.value=match.email;
    }
  });
}
function closeDiffEmailModal(){
  var ov=document.getElementById('diff-email-ov'); if(ov)ov.remove();
  diffEmailExtraFiles = [];
}

/* Blob/File -> base64 без префикса data:*;base64,. Изваден от
   diffUrlToBase64, защото ръчно добавените файлове тръгват от File, не от
   URL - двата пътя трябва да четат по един и същи начин. */
function diffBlobToBase64(blob){
  return new Promise(function(resolve,reject){
    var reader=new FileReader();
    reader.onloadend=function(){ resolve(String(reader.result).split(',')[1]||''); };
    reader.onerror=reject;
    reader.readAsDataURL(blob);
  });
}
function diffUrlToBase64(url){
  return fetch(url).then(function(r){return r.blob();}).then(diffBlobToBase64);
}

function sendDiffEmail(reportId){
  if(!canSendDiffEmail()){toast('Нямаш права за това действие','#dc2626');return;}
  var rep=diffReports.find(function(r){return String(r.id)===String(reportId);});
  if(!rep){toast('Бланката не е намерена','#dc2626');return;}
  /* Низ само от запетаи и интервали минаваше за валиден получател при
     старата проверка if(!to) - затова критерият е БРОЯТ адреси. */
  var toArr=sdSplitEmails(document.getElementById('de-to').value);
  if(!toArr.length){toast('Въведи имейл на получателя','#dc2626');return;}
  var ccArr=sdSplitEmails(document.getElementById('de-cc').value);
  /* Един сгрешен адрес проваля ЦЯЛОТО писмо на ниво SMTP, без да се разбере
     кой е. Затова се казва изрично и не се изпраща нищо. */
  var bad=sdInvalidEmails(toArr.concat(ccArr));
  if(bad.length){toast('⚠️ Невалиден адрес: '+bad.join(', '),'#dc2626');return;}
  var replyTo=(document.getElementById('de-reply').value||'').trim();
  var subject=(document.getElementById('de-subject').value||'').trim()||'РАЗЛИКИ';
  var note=(document.getElementById('de-body-note').value||'').trim();
  var lines=sdData.filter(function(x){return x.report_id===rep.id;});

  var bodyHtml=diffEmailBodyHtml(rep,lines,note);

  var btn=document.getElementById('de-send-btn');
  if(btn){btn.disabled=true;btn.textContent='⏳ Подготвям снимките...';}

  var photos=Array.isArray(rep.photos)?rep.photos:[];
  Promise.all(photos.map(function(p){
    return diffUrlToBase64(p.url).then(function(b64){ return {filename:p.name||'снимка.jpg',content:b64}; }).catch(function(){ return null; });
  })).then(function(atts){
    var attachments=atts.filter(Boolean).concat(
      diffEmailExtraFiles.filter(function(x){return x.content;})
        .map(function(x){ return {filename:x.name,content:x.content}; })
    );
    /* Два независими източника на файлове - без общ лимит писмото пада на
       ниво SMTP мълчаливо или с неясна грешка. Казваме реалния размер. */
    var total=sdAttachPayloadBytes(attachments);
    if(total>DIFF_MAIL_MAX_BYTES){
      /* Изрично „след кодиране": числото е с ~33% над сбора на файловете в
         списъка и иначе изглежда сгрешено. */
      toast('⚠️ Прикачените файлове са '+sdFmtSize(total)+' след кодиране — лимитът е '+sdFmtSize(DIFF_MAIL_MAX_BYTES)+'. Махни някой файл.','#dc2626');
      if(btn){btn.disabled=false;btn.textContent='✉️ Изпрати';}
      return null;
    }
    if(btn) btn.textContent='⏳ Изпращане...';
    /* „От: Цветелина Тенева · ТеМАХ <portal@temax.bg>" — доставчикът вижда
       кой пише (решение 19.10.2026). Адресът остава portal@ от едж функцията. */
    var fromName=(currentUser&&(currentUser.display_name||currentUser.email))||'';
    /* Формата остава отворена с „Изпрати“ и отбелязва бланката — без общата лента. */
    return edgeOwnRetry(function(){ return sendEmail(toArr,subject,bodyHtml,{cc:ccArr.length?ccArr:undefined,reply_to:replyTo||undefined,attachments:attachments,from_name:fromName?fromName+' · ТеМАХ':undefined}); });
  }).then(function(res){
    if(res===null) return; /* спряно заради лимита - вече е казано */
    if(!res.ok){
      toast('Грешка при изпращане: '+(res.data&&res.data.message?res.data.message:'—'),'#dc2626');
      if(btn){btn.disabled=false;btn.textContent='✉️ Изпрати';}
      return;
    }
    toast('✅ Имейлът е изпратен!');
    /* email_pending=false в СЪЩИЯ patch: „Решена — чака имейл" слиза долу.
       email_skipped_at=null: писмо, пратено след „✓ Без имейл", отменя отказа. */
    /* Р3а (17.12.2026): отбелязването и часът — през razliki-api (report_email_mark). */
    return razlikiApi('report_email_mark',{id:rep.id}).then(function(res){
      /* Имейлът е тръгнал, но бланката не е отбелязана — казва се и тя
         остава горе, вместо тихо да изглежда, че всичко е наред. */
      if(res && !res.ok) razlikiFail('Имейлът е изпратен, но бланката НЕ е отбелязана', res);
      closeDiffEmailModal();
      loadStockDiff();
    });
  }).catch(function(err){
    toast('Грешка: '+(err.message||err),'#dc2626');
    if(btn){btn.disabled=false;btn.textContent='✉️ Изпрати';}
  });
}

/* ══════════════════════════════════════════
   БРОЯЧ-НОТИФИКАЦИЯ ВЪРХУ ТАБ "РАЗЛИКИ"
   Червено балонче с брой върху самия таб, за да се види нова подадена
   разлика, без табът да е отворен. Броят е РАЗЛИЧЕН според ролята:
     · Цвети / ЦО (admin, accounting, logistics) - всички непрегледани бланки
     · логистичен склад - само бланките, при които той е насрещна страна
       и още не е отговорил по всички редове
     · магазин - собствените му непрегледани бланки
   Елементът се създава динамично - index.html не се пипа.
══════════════════════════════════════════ */

/* ══════════════════════════════════════════
   ПЕЧАТ НА БЛАНКА ЗА РАЗЛИКИ
   По образеца на renderTransportPrint() в transport.js - същият in-page модел
   (пише в #mod-print и вика showModule('print')), без window.open и без
   библиотека. "Запази като PDF" е диалогът на самия браузър.
══════════════════════════════════════════ */

/* Логото е копие на низа от transport.js. Дублирано нарочно: вграденото
   base64 не зависи от мрежата, а външен <img src> към Pages може да не се
   дозареди преди диалога за печат и бланката излиза без лого. */
var DIFF_PRINT_LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMcAAABgCAMAAACewpaiAAAAYFBMVEUAAADYISjZIijZISnZIinYIinZISnYIinaJCf/AADUHCu/QEDMMzPjHBzYHyfmGjMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABZ7mXMAAAAIHRSTlMA/i6vz2+PTxEBEwQFCSEKAAAAAAAAAAAAAAAAAAAAAK2APd0AAAZsSURBVHja7VvrlusqCE5AQNPLvP/b7rTTaaICamefM81ew6+uprF+yB2cpv+BaJ6DTIenFcZKCAeHEecH0eXQOGR+Ep0PjIM3HKuapMPiwHnOkBwVR5hzOqrClzhWJPHfwDHPHP8NHKvpOhySWafDma55NpH8GziOZbpk9uggCp8kzA06QNQVqYniRm+u8JHmTgpvrCYLzwP0rgoPQyjeVeEB5xfozZKTDhN1AL+4+CYqIIbw/gq/OCYqsMCngT0Dm1jeIaR3lDsQ9KoQf7yrcgeGod//pJqIzV8YRs7pPWoJO3H3Yw4LyY9pCeog2tuB8FaiBZk+BGQS6HU3ilH4OaMlJAIAyzIu2pFdy3Yg2oSLj13MToLhZp7T9Eu/9Eu/1KBThDt90wGl7zqweFU2sSw9fw2UZQM3X/wSnCi8Riev23+4v3/fQlz2Gzj7IU48O9XwNemJL0VY8je6bzeHWPVJyUjd1ifJrb7iSISwzO6/DePYHeyHu/QtA0W/ijwQsSWu+Ti90GTfVU+mqtAdzaZ2C8eKJI2VSBQcy/X0Ag6uG0FkvhabODoUN6t/osqxeyAfhxIqrpMbNMUZLD1Xz9eAka2AnuBbNUMtKUZlhWgtLnZGam/MFYhgTmXcn350J7eo/INY6RvVdqKiOGZofJjSVowaB1jKl3aaI83uxBiOQqfPobEYtOXg9PwyGSzg4txVixWHSgzgcluafkOT56Avfs2MQrOqHKaR9rh4x1HjiD16yapgpZDhaHeNppF2LLlNzgrH9oOiAoTaj4Jx1Lxz+38Jh8UyAwdu76GJYzu0q65Y5DWGw50QuW/aTbPT0jIacWcW2V4n1Kcd62VVyaL0QgWuOL1TaOGg3QbJxkH1t9npXe3iJE0v4oieaxDDSNyMotjyCdXq+dJpS2JWAhrx423Ric1oDfZcA0fPytXBjTlIxTiIgz3XALrzCCcfxyZFn1tegis71Ap0F7yp/pr4Jlt20PPU+aKnbCOLg2Pj1m2KI6EfOnFDQURp3NdMf1QFEjaDNdkfRyGGbNg1qXmHbohRPU2k/Q9bukxtV8QZyzwcez9THTS5IUYZjhT8FbODg3upYifEicUpeZvbRCHGZkQeHN6VYnKxpw9hg0EeDilY7+E4bw+CF0HUCwWjkMD5ywqONVuCr+weHUnGXKEm19Nwf+Z9cnDw9hJmL+tTC89fB5t1sQTn7u7an7A6iiYblyB/2Z3hKR+TtiZ04TATcGiEGKI84YcL2nKri58SRycsweLcYzmJQj2JI7Zc8644/BGe330K/LWqIxqlFrB5d8qxRaBGAke9dSlq5WP8+Ajt9PpRwpPZ4s3zEREzhg5Wp9BZlrLcOWzYqWSB6iY2TpHpBqE9pUVtTcfUqhiA8v19W/mM1ANHNHaBmqAI9k2aSTOT12sgqMvmJjpYv/qQjtqaoOJd2Lc8RqA2aSGuV7QNfnn1E9+i2YZQ6ckDrioonTiCXX31a89++0EfxJEv5qtlLN3sSh8OfhFG1Hkh7mDUEwd07Bgcw+PG+CMwMntAqhVTmiGk1sFIN/kXv6RrjlxecKShATov2H2XnvvecZn04C40i4i6QT0NwciyvQ5rXOLYDp+MRIBbNfYd5Esr1KWeRoaYSYlegJKda9tNEydrWG8ZaVbQYKOM9WWw6uIuywJfXTLarxnXEEPORtCCyqK4VitvRDcKOrOlJ+8QdcPckcCIgsMLPHP/qR2uzseq7io1kAvPKg7ouBeU4VjaLTeoTXxh/kiLw0obvVp+Kte8dYs1RQhqh9/DEZstHq2dQBZqtLh4rzbteirrGCDc5RE1dy4dmfGXRySvs7D7/YeyZLRwGEHR1/Ai+D7TqqPE4OiYOB2raFrJ4FdlRRGS/fAieyofzToKOKbCwyFWPBMbFZFY4ijGsssalKi7bSXudfQVGmquO51k4ShbnPUwbETbp4lzfzd/r8oVg6vmdbKDqkNm7Roe6o3vD/Q7xHzpGADZSwnYvZKHN8ezrv86uvJaJFu+iaxZD7bS3ee8293rSj4svNg4wLoDYWAP2q4AvPk7pkUNS8an8pKNg6yrHKRPBHxnCi3HgdNrt5nRjNfYqmfUqUycvzPduB+jeukqYrCG4JIpp7pRlM6htem/usES9Bb1qgV4skYZtbkflJ+8CAlystLLcLHcfDjSxYJoiWmEZfolnf4AoBYvF53HcuYAAAAASUVORK5CYII=';
/* Същият израз като в diffReportPhotoThumbs - не всичко, качено през "Снимай
   сега", е изображение; служителите прикачват и сканирани PDF-и. */
var DIFF_IMG_RE = /\.(jpe?g|png|gif|webp)(\?|$)/i;

function loadDiffPrint(reportId){
  var rep = diffReports.find(function(x){return String(x.id)===String(reportId);});
  if(!rep){ toast('Бланката не е намерена','#dc2626'); return; }
  /* „← Обратно" (showModule('stock-diff') → loadStockDiff → renderStockDiff
     → sdRestoreScroll) връща при същата бланка: картата горе по котвата
     diff-rep-<id>, а от „Решени редове" (там карти няма) — на позицията
     отпреди печата (Цвети, 20.10.2026). */
  sdKeepScroll(rep.id);
  renderDiffPrint(rep);
  showModule('print');
}

function renderDiffPrint(rep){
  var wrap = document.getElementById('mod-print');
  if(!wrap) return;
  var lines = sdReportLinesShown(rep);
  var si = getStoreInfo(rep.store_name) || {};
  var pQty = diffQtyLabels(rep.direction);
  /* Количеството по стоковата разписка на доставчика има смисъл САМО при
     посока 'доставчик'. При трансфер и при сторна по грешен прием колоната
     изобщо не се рендира - празна колона на хартия се чете като липсващи
     данни, не като неприложима. Същото условие като repIsSupplier в картата
     и isSupplier в имейла. */
  var printSupplierDoc = (rep.direction||'supplier') === 'supplier';
  var photosAll = Array.isArray(rep.photos) ? rep.photos : [];
  /* Стоковата (kind 'stokova') - в своя секция „📄 Стокова"; снимките и
     прикачените документи без kind - както досега (етап 3). */
  var photos = photosAll.filter(function(p){ return !diffIsStokova(p); });
  var stkAll = photosAll.filter(function(p){ return diffIsStokova(p) && p.url; });
  var imgs  = photos.filter(function(p){ return p && p.url && DIFF_IMG_RE.test(p.url); });
  var files = photos.filter(function(p){ return p && p.url && !DIFF_IMG_RE.test(p.url); });
  /* general_comment е празен НИЗ, не NULL, във всичките заварени бланки -
     затова проверката е по trim(), не по истинност. */
  var genComment = (rep.general_comment||'').trim();

  var TYPE_LABELS = { writein:'📥 Заприхождаване', 'return':'↩️ Връщане', missing:'❓ Липса', not_invoiced:'🧾 Не са фактурирани', storno:'🧾 Сторнирано', dispose:'🗑️ Изхвърляне' };
  /* Същата логика като sdRowStatusBadge, но без цветната таблетка - на хартия
     остава само думата. */
  var statusText = function(r){
    /* МО1в (17.12): „Между обекти“ — надписът от екрана (затворен / „Ход: …“). */
    if(rep.direction===SD_BS) return esc(r.status==='received' ? sdBsClosedLabel(r) : sdBsOpenLabel(r, rep));
    if(r.status==='received') return '📬 ПРИЕТА';
    if(sdIsCompleted(r)) return '🏁 ПРИКЛЮЧЕНА';
    var w = sdStatusWords(r.type, rep.direction);
    return sdIsTaken(r) ? (w.tIcon+' '+w.taken.toUpperCase()) : (w.pIcon+' '+w.pending.toUpperCase());
  };
  /* "Кой + кога" в една клетка: името горе, датата отдолу с дребен шрифт. */
  var whoWhen = function(who,when){
    if(!who) return '—';
    return esc(who)+(when?'<div class="p-sub">'+sdFmtDateTime(when)+'</div>':'');
  };

  var PRINT_CSS =
    '@media print{'+
      '@page{size:A4 portrait;margin:10mm;}'+
      '.no-print{display:none!important;}'+
      'body{margin:0;padding:0;}'+
      '.dp-row{page-break-inside:avoid;}'+
    '}'+
    '.dp-wrap{font-family:Arial,Helvetica,sans-serif;font-size:9pt;color:#111;width:190mm;max-width:190mm;margin:0 auto;}'+
    '.dp-head{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:3mm;}'+
    '.dp-store-name{font-size:12pt;font-weight:700;margin-bottom:1mm;}'+
    '.dp-store-addr{font-size:8.5pt;color:#444;}'+
    '.dp-logo{height:24pt;width:auto;flex-shrink:0;margin-left:8mm;}'+
    '.dp-title{font-size:13pt;font-weight:700;text-align:center;letter-spacing:.04em;margin:2mm 0 1mm;}'+
    '.dp-sub{font-size:9pt;text-align:center;color:#444;margin-bottom:4mm;}'+
    '.dp-meta{width:100%;border-collapse:collapse;margin-bottom:3.5mm;}'+
    '.dp-meta td{padding:.6mm 0;font-size:9pt;vertical-align:top;line-height:1.35;}'+
    '.dp-meta td:first-child{width:42mm;font-weight:600;}'+
    '.dp-note{border:1px solid #bbb;border-radius:1.5mm;padding:2mm 2.5mm;font-size:8.5pt;margin-bottom:3.5mm;}'+
    '.dp-tbl{width:100%;border-collapse:collapse;margin-bottom:4mm;table-layout:fixed;}'+
    /* overflow-wrap:break-word чупи ПО ДУМИ и слиза до буквите само когато една
       дума сама по себе си не се побира. word-break:break-all би нарязал всяко
       наименование по средата на думата.
       box-sizing:border-box е задължително при table-layout:fixed - без него
       padding-ът се ДОБАВЯ върху зададената ширина и колоните излизат извън
       листа, тоест последната се отрязва. (Заварената грешка беше при
       страничен padding 1.6mm: 10 × 3.2mm = 32mm надхвърляне. Сега padding-ът
       е 0.8mm, значи 1.6mm на колона - числото се е сменило, изводът не.) */
    /* white-space:normal бие глобалното th{white-space:nowrap} от index.html
       (ред 67). Печатът се рендира В страницата, тоест наследява целия ѝ CSS -
       без това заглавия като "Тип на решение" отказват да се пречупят и
       изпъпват извън клетките си. Глобалното правило не се пипа: то обслужва
       всички останали таблици в портала. */
    /* Страничният padding е 0.8mm, не 1.6mm. При box-sizing:border-box той се
       ВАДИ от зададената ширина: 13mm колона оставаше с 9.8mm полезни, а
       „Стокова" при 7.5pt иска ~9.5mm - overflow-wrap:break-word тогава реже
       по средата на думата („Стоков|а", „Получ|ено", „Изпълн|ил"). 0.8mm
       връща по 1.6mm на всяка колона, без да мести нито една ширина.
       Вертикалният 1.2mm не се пипа - той не участва в тази сметка.
       Потвърдено на реален print preview, не изчислено на теория. */
    '.dp-tbl th{box-sizing:border-box;border:1px solid #999;padding:1.2mm 0.8mm;font-size:7.5pt;text-align:left;background:#eee;font-weight:700;white-space:normal;word-break:normal;overflow-wrap:break-word;}'+
    '.dp-tbl td{box-sizing:border-box;border:1px solid #bbb;padding:1.2mm 0.8mm;font-size:8pt;vertical-align:top;word-break:normal;overflow-wrap:break-word;}'+
    /* Възстановява долната граница на последния ред. index.html:69 има
       tr:last-child td{border-bottom:none}, което бие ".dp-tbl td" по
       специфичност (0,1,2 срещу 0,1,1) и оставя рамката на таблицата отворена
       отдолу. Тук специфичността е изравнена, а правилото идва по-късно. */
    '.dp-tbl tr:last-child td{border-bottom:1px solid #bbb;}'+
    '.dp-num{text-align:right;}'+
    /* Датата под името е ЕДНА стойност - „28.08.2026 14:32", счупена като
       „28.08.202|6", не значи нищо. nowrap я оставя цяла или я реже накрая,
       което поне се чете. Само този клас: .dp-sub (подзаглавието на цялата
       бланка) е друго нещо и нарочно се пречупва. */
    '.p-sub{font-size:7pt;color:#555;white-space:nowrap;}'+
    /* Имената в „Решил"/„Изпълн." са на 7pt, не на 8pt като останалите
       клетки: при 8pt „Цветелина" иска повече от наличните 13.4mm и се
       чупеше като „Цветелин|а". Датата отдолу вече е 7pt (.p-sub), тоест
       двата реда сега са с един размер. */
    '.dp-who{font-size:7pt;}'+
    '.dp-extra{font-size:7pt;color:#333;white-space:normal;margin-top:0.8mm;}'+
    '.dp-sec{font-size:9.5pt;font-weight:700;margin:0 0 2mm;}'+
    '.dp-photos{display:flex;flex-wrap:wrap;gap:3mm;margin-bottom:4mm;}'+
    '.dp-photos img{width:40mm;height:auto;border:1px solid #ccc;}'+
    '.dp-files{font-size:8.5pt;margin-bottom:4mm;}'+
    '.dp-sign{display:flex;flex-wrap:wrap;gap:6mm;border-top:1px dotted #999;padding-top:3mm;margin-top:2mm;}'+
    '.dp-sign-item{flex:1 1 40mm;font-size:8.5pt;}'+
    '.dp-dots{border-bottom:1px dotted #555;height:6mm;margin-bottom:1mm;}';

  var rowsHtml = lines.map(function(l,i){
    var att = normSDAttachments(l.attachments).length;
    return '<tr class="dp-row">'+
      '<td class="dp-num">'+(i+1)+'</td>'+
      '<td>'+esc(l.material_code||'')+'</td>'+
      '<td>'+esc(l.material_name||'')+(sdReadsAsText(l)?'<div class="p-sub dp-reads">'+esc(sdReadsAsText(l))+'</div>':'')+'</td>'+
      '<td class="dp-num">'+(l.quantity!=null?l.quantity:'—')+'</td>'+
      /* !=null, не истинност: 0 е валидно количество и трябва да се отпечата
         като 0, а не да падне в тирето. */
      (printSupplierDoc?'<td class="dp-num">'+(l.quantity_supplier_doc!=null?l.quantity_supplier_doc:'—')+'</td>':'')+
      '<td class="dp-num">'+(l.quantity_received!=null?l.quantity_received:'—')+'</td>'+
      '<td>'+(l.type?(TYPE_LABELS[l.type]||l.type):'—')+'</td>'+
      '<td>'+statusText(l)+'</td>'+
      '<td class="dp-who">'+whoWhen(l.resolved_by,l.resolved_at)+'</td>'+
      '<td class="dp-who">'+whoWhen(l.completed_by,l.completed_at)+'</td>'+
      /* Печатът няма колона за отговорите на склада и обекта — номерът на
         заявката ZSTR и „Към Контролинг“ стоят под коментара (25.11.2026). */
      '<td>'+esc(l.comment||'')+(att?' 📎'+att:'')+
        (l.store_response==='sap_done' && sdZstrText(l)?'<div class="dp-extra dp-zstr">'+esc(sdStoreResponseLabelFor(l, rep)+' '+sdZstrText(l))+'</div>':'')+
        (l.store_response==='sent_back'?'<div class="dp-extra dp-sentback">'+esc(sdStoreResponseLabelFor(l, rep)+(sdSentBackDocText(l)?' '+sdSentBackDocText(l):''))+'</div>':'')+
        (l.to_co_at?'<div class="dp-extra dp-toco">'+esc(sdToCOText(l))+'</div>':'')+'</td>'+
    '</tr>';
  }).join('');

  wrap.innerHTML =
    '<style>'+PRINT_CSS+'</style>'+
    '<div style="max-width:820px;margin:0 auto;padding:16px 16px 40px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;" class="no-print">'+
        '<div style="font-size:18px;font-weight:600;">🖨 Бланка за разлики</div>'+
        '<div style="display:flex;gap:8px;align-items:center;">'+
          '<span id="dp-imgwait" style="font-size:12px;color:#d97706;">⏳ Снимките още се зареждат</span>'+
          '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / Запази PDF</button>'+
          '<button onclick="showModule(\'stock-diff\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Обратно</button>'+
        '</div>'+
      '</div>'+
      '<div class="dp-wrap">'+
        '<div class="dp-head">'+
          '<div>'+
            '<div class="dp-store-name">'+esc(rep.store_name||'')+'</div>'+
            (si.addr?'<div class="dp-store-addr">'+esc(si.addr)+(si.phone?' &nbsp;&nbsp; '+esc(si.phone):'')+'</div>':'')+
          '</div>'+
          '<img src="'+DIFF_PRINT_LOGO+'" class="dp-logo" alt="TeMAX">'+
        '</div>'+
        '<div class="dp-title">БЛАНКА ЗА РАЗЛИКИ</div>'+
        '<div class="dp-sub">'+diffDirPrintSub(rep.direction)+'</div>'+
        '<table class="dp-meta">'+
          '<tr><td>'+diffDirCounterpartLabel(rep.direction)+':</td><td>'+esc(rep.counterpart||'—')+'</td></tr>'+
          (rep.direction==='interstore'&&rep.outbound_doc
            ? '<tr class="dp-id"><td>ИД №:</td><td>'+esc(rep.outbound_doc)+'</td></tr>'+
              '<tr><td>ВД №:</td><td>'+esc(rep.document_number||'—')+'</td></tr>'
            : '<tr><td>Документ №:</td><td>'+(rep.no_document?'няма (стока без документ)':esc(rep.document_number||'—'))+'</td></tr>')+
          (rep.no_inbound?'<tr class="dp-noinb"><td>Входяща доставка:</td><td>📭 няма в системата</td></tr>':'')+
          '<tr><td>Дата на документа:</td><td>'+fmtDate(rep.doc_date)+'</td></tr>'+
          '<tr><td>Подал:</td><td>'+esc(rep.submitted_by||'—')+'</td></tr>'+
          '<tr><td>Дата на подаване:</td><td>'+sdFmtDateTime(rep.created_at)+'</td></tr>'+
        '</table>'+
        (genComment?'<div class="dp-note"><b>Общ коментар:</b> '+esc(genComment)+'</div>':'')+
        '<table class="dp-tbl">'+
          /* Фиксирани ширини, сума точно 190mm (= полезната ширина на A4 при
             10mm полета). С table-layout:fixed браузърът ги спазва дословно,
             вместо да преразпределя колоните според съдържанието - но само
             защото клетките са с box-sizing:border-box (виж PRINT_CSS).
             Без него сумата тук е подвеждаща: реалната ширина беше 222mm.
             ДВА набора, според printSupplierDoc - и двата сумират 190mm:
               10 колони:  8+18+44+11   +13+22+20+15+15+24 = 190
               11 колони:  8+18+36+11+13+13+20+19+15+15+22 = 190
             Загубените 13mm за новата колона са взети от Наименование (-8),
             Тип на решение (-2), Статус (-1) и Коментар (-2), а не от една
             колона - иначе тя става неизползваемо тясна. Надхвърляне на
             190mm НЕ изглежда като грешка: последната колона просто се
             отрязва тихо. Сумите са заковани в
             tests/diff-print-supplier-col.test.js. */
          '<thead><tr>'+
            '<th style="width:8mm;">№</th>'+
            '<th style="width:18mm;">SAP</th>'+
            '<th style="width:'+(printSupplierDoc?'36':'44')+'mm;">Наименование</th>'+
            /* Думата се сменя според посоката (Кол./Фактура). th е с
               white-space:normal, така че по-дългият етикет се пречупва
               вътре в клетката си, вместо да изпъпва навън. */
            '<th style="width:11mm;">'+pQty.printDoc+'</th>'+
            (printSupplierDoc?'<th style="width:13mm;">Стокова</th>':'')+
            '<th style="width:13mm;">'+pQty.printReal+'</th>'+
            '<th style="width:'+(printSupplierDoc?'20':'22')+'mm;">Тип на решение</th>'+
            '<th style="width:'+(printSupplierDoc?'19':'20')+'mm;">Статус</th>'+
            '<th style="width:15mm;">Решил</th>'+
            /* Съкратено САМО тук. Таблицата на екрана, имейлът и подписният
               блок долу остават с пълната дума - там място има. */
            '<th style="width:15mm;">Изпълн.</th>'+
            '<th style="width:'+(printSupplierDoc?'22':'24')+'mm;">Коментар</th>'+
          '</tr></thead>'+
          '<tbody>'+(rowsHtml||'<tr><td colspan="'+(printSupplierDoc?11:10)+'" style="text-align:center;color:#666;">Няма редове по тази бланка.</td></tr>')+'</tbody>'+
        '</table>'+
        (stkAll.length?'<div class="dp-sec">📄 Стокова ('+stkAll.length+')</div>'+
          '<div class="dp-photos" id="dp-stokova">'+stkAll.map(function(p,i){
            return DIFF_IMG_RE.test(p.url)
              ? '<img src="'+esc(p.url)+'" alt="'+esc(p.name||'стокова')+'">'
              : '<div class="dp-files">'+(i+1)+'. '+esc(p.name||p.url)+'</div>';
          }).join('')+'</div>':'')+
        (imgs.length?'<div class="dp-sec">Снимки към бланката ('+imgs.length+')</div>'+
          '<div class="dp-photos" id="dp-photos">'+imgs.map(function(p){
            return '<img src="'+esc(p.url)+'" alt="'+esc(p.name||'снимка')+'">';
          }).join('')+'</div>':'')+
        (files.length?'<div class="dp-sec">Прикачени документи ('+files.length+')</div>'+
          '<div class="dp-files">'+files.map(function(p,i){
            return (i+1)+'. '+esc(p.name||p.url);
          }).join('<br>')+'</div>':'')+
        /* Пунктирът е за подпис на ръка - имената от базата вече са в
           таблицата, тук не се дублират. */
        '<div class="dp-sign">'+
          ['Подал','Решил','Изпълнил','Приел'].map(function(role){
            return '<div class="dp-sign-item"><div class="dp-dots"></div>'+role+': ......................<br>Дата: ....................</div>';
          }).join('')+
        '</div>'+
      '</div>'+
    '</div>';

  /* Индикаторът изчезва чак когато и последната снимка е дошла (или е паднала -
     иначе един счупен URL го оставя да виси завинаги). Ако снимки няма, се
     маха веднага. */
  var note = document.getElementById('dp-imgwait');
  if(!note) return;
  var imgEls = wrap.querySelectorAll('#dp-photos img, #dp-stokova img');
  var pending = imgEls.length;
  if(!pending){ note.style.display='none'; return; }
  var done = function(){ pending--; if(pending<=0) note.style.display='none'; };
  Array.prototype.forEach.call(imgEls, function(im){
    if(im.complete){ done(); return; }
    im.onload = done; im.onerror = done;
  });
}

var SD_BADGE_POLL_MS = 60000;
var _sdBadgePoll = null;
var _sdVisBound = false;
var _sdPulseCount = null; /* броят от последния пулс; null = още няма пулс след логин (виж sdBadgePulse) */

function sdTabBadgeEl(){
  var tab = document.getElementById('tab-stock-diff');
  if(!tab) return null;
  var b = document.getElementById('badge-stock-diff');
  if(!b){
    if(!tab.style.position) tab.style.position = 'relative';
    b = document.createElement('span');
    b.id = 'badge-stock-diff';
    /* „бланки", не „редове": баджът брои БЛАНКИ, а чипът в таба и надписът в
       Бюлетина броят РЕДОВЕ. Без този надпис двете числа изглеждат като бъг. */
    b.title = 'Бланки, чакащи вашата реакция';
    b.style.cssText = 'position:absolute;top:2px;right:4px;min-width:16px;height:16px;padding:0 4px;'+
      'background:#dc2626;color:#fff;border-radius:20px;font-size:10px;font-weight:700;line-height:16px;'+
      'text-align:center;display:none;pointer-events:none;box-shadow:0 0 0 2px #0f172a;';
    tab.appendChild(b);
  }
  return b;
}
function sdSetTabBadge(n){
  var b = sdTabBadgeEl();
  if(!b) return;
  if(n > 0){ b.textContent = n > 99 ? '99+' : String(n); b.style.display = 'block'; }
  else { b.style.display = 'none'; }
}
/* Брои от вече заредените в паметта данни - използва се след всеки рендер,
   за да не изостава балончето спрямо това, което потребителят вижда. */
/* swaps е ТРЕТИ аргумент, а не глобалният sdSwaps, нарочно: пулсът на баджа
   тече на 60 секунди и чете САМО status=sent за своя склад, при това с три
   колони. Запишеше ли този срез в глобалния sdSwaps, следващият рендер на
   модула би останал с осакатени размени — без id, без status, без чуждите.
   Подаден null/undefined значи „ползвай sdSwaps", което е верният източник по
   пътя на рендера (sdUpdateTabBadgeFromData). */
/* Редовете на ОБЕКТА, чакащи неговото действие — за статус-филтъра
   „📝 Чакат моя отговор". Само МЕЖДУСКЛАДОВИ и само по НЕПРЕГЛЕДАНИ бланки,
   точно като правилото в базата. Размените също местят хода, затова влизат.
   Редът — по diffLineWaitsStore() от shared.js, същото като баджа, Бюлетина и
   чипа „Само чакащите мен" (решение на Тенчо 04.11.2026; отменя решението от
   14–15.10, по което тук се брояха и 'sent'/'sent_sap'). Старата
   sdLineWaitsStore е махната — нямаше друг потребител. */
function sdMyWaitingLines(){
  if(!currentUser || isGlobal() || isLogisticsWarehouseUser()) return [];
  var mine = assignedStores();
  var myStore = function(name){
    return name===currentUser.store_name || (mine && mine.indexOf(name)>=0);
  };
  var myMove = {};
  (sdSwaps||[]).forEach(function(x){
    if(!x) return;
    if(x.status==='linked' && myStore(x.from_store)) myMove[String(x.from_line_id)] = true;
    if(x.status==='sent'   && myStore(x.to_store))   myMove[String(x.to_line_id)]   = true;
  });
  return (sdData||[]).filter(function(l){
    if(!l || !myStore(l.store_name)) return false;
    var rp = (diffReports||[]).find(function(x){ return x.id===l.report_id; });
    if(!rp || rp.reviewed || rp.direction!=='interstore') return false;
    return !!myMove[String(l.id)] || diffLineWaitsStore(l);
  });
}
function sdUnreviewedCountFor(reports, lines, swaps){
  if(!currentUser || sdIsCOViewer()) return 0;
  var sw = swaps || sdSwaps || [];
  var unrev = (reports||[]).filter(function(r){ return !r.reviewed; });
  if(isLogisticsWarehouseUser()){
    /* Закъсняла размяна по ред от бланката чака склада дори когато всички
       редове са отговорени: някой трябва да се обади на двата магазина. */
    var lateTo = {};
    sw.forEach(function(s){ if(sdSwapIsLate(s)) lateTo[String(s.to_line_id)] = true; });
    return unrev.filter(function(r){
      if(r.counterpart !== currentUser.store_name) return false;
      /* Бланката чака склада, ако има ред без отговор от него ИЛИ ред, по
         който магазинът вече е отговорил на обратното движение (пуснато в SAP
         -> складът да приеме; няма наличност -> складът да оправи
         наличността) и редът още не е приключен. */
      var repLines = (lines||[]).filter(function(x){ return x.report_id===r.id; });
      if(!repLines.length) return true;
      if(repLines.some(function(l){ return lateTo[String(l.id)]; })) return true;
      return repLines.some(function(l){
        /* Предаден на Контролинг (25.11.2026) — ходът е на ЦО, не на склада. */
        if(sdLineToCO(l)) return false;
        /* Насочен ред (етап 5а — към ЦО / регионалния) не чака склада. */
        if(!l.warehouse_response) return !sdLineRoutedHere(l, r);
        return (l.store_response==='sap_done' || l.store_response==='no_stock' || l.store_response==='sent_back') && l.status!=='received';
      });
    }).length;
  }
  if(canReviewDiff()) return unrev.length;
  /* Магазин - "чака МОЕТО действие", не "всички мои неприключени" (това беше
     постоянен шум). Бланка се брои, ако има ред, по който складът е отговорил
     с изпратено/обратно движение, а магазинът още не (store_response null) и
     редът не е приключен. no_stock не се брои - там магазинът чака склада;
     will_send също - стоката още не е тръгнала. Доставчиковите бланки чакат
     Цвети. Само своите обекти: сървърната заявка е по store_name, но при
     няколко назначени обекта филтрираме и тук. */
  var mine = assignedStores();
  /* ПЛЮС размените: ходът е мой, ако съм ИЗПРАЩАЧ по още неизпратена (linked)
     или ПОЛУЧАТЕЛ по изпратена (sent). Обратното НЕ се брои — изпращачът по
     вече изпратена размяна чака отсрещния магазин, не себе си.
     Ключът е по РЕД (from_line_id / to_line_id), защото бланката се разпознава
     по своите редове. */
  var myStore = function(name){
    return name===currentUser.store_name || (mine && mine.indexOf(name)>=0);
  };
  var myMove = {};
  sw.forEach(function(x){
    if(x.status==='linked' && myStore(x.from_store)) myMove[String(x.from_line_id)] = true;
    if(x.status==='sent' && myStore(x.to_store)) myMove[String(x.to_line_id)] = true;
  });
  /* От 04.11.2026 (решение на Тенчо) баджът на обекта брои САМО реалния ход
     на обекта — същото правило като Бюлетина и чипа „Само чакащите мен"
     (bulDiffStoreWaiting): МЕЖДУСКЛАДОВА бланка, ход по размяна или ред по
     diffLineWaitsStore() от shared.js (огледало на stock_diff_store_done).
     'sent' / 'sent_sap' без отговор — стока на път — НЕ се броят: казусът
     Шумен (бадж 1 при „Само чакащите мен (0)"). Банерът „на път към вас" си
     ги показва отделно. */
  return unrev.filter(function(r){
    if(mine && mine.indexOf(r.store_name) < 0) return false;
    if(r.direction !== 'interstore') return false;
    var repLines = (lines||[]).filter(function(l){ return l.report_id===r.id; });
    if(repLines.some(function(l){ return myMove[String(l.id)]; })) return true;
    return repLines.some(function(l){ return diffLineWaitsStore(l); });
  }).length;
}
function sdUpdateTabBadgeFromData(){
  sdSetTabBadge(sdUnreviewedCountFor(diffReports, sdData));
}
/* Пулсът задава балончето и известява, ако броят е ПОРАСНАЛ спрямо предишния
   пулс. Първият пулс след логин (_sdPulseCount===null) само запомня - иначе
   всяко влизане би звъняло за вече известните бланки. Спад или равен брой -
   тихо. Паметта е само в тази сесия, нарочно не в localStorage.
   Рендерът (sdUpdateTabBadgeFromData) не пипа паметта - сравнението е пулс
   срещу пулс, за да не звъни от собствения клик на потребителя.
   ИЗВЕСТЕН КОМПРОМИС (решение 15.09.2026): sbGet() връща [] и при грешка, тоест
   провалено четене не се различава от празен резултат. Паднал пулс запомня
   0, а следващият успешен изглежда като ръст и звъни веднъж излишно. Това
   идва веднага след видимия toast "Грешка при зареждане" от самия sbGet.
   sbGet НЕ се пипа заради това - споделена е в ~20 файла и рискът от промяна
   там е по-голям от една излишна нотификация. */
function sdBadgePulse(n){
  sdSetTabBadge(n);
  var prev = _sdPulseCount;
  _sdPulseCount = n;
  if(prev===null || n<=prev) return;
  if(typeof coNotifyToast==='function'){
    coNotifyToast('🔔 Разлики: '+n+(n===1?' бланка чака':' бланки чакат')+' вашата реакция', '', 'Отвори Разлики',
      function(){ sdOpenReportsView(); if(typeof showModule==='function') showModule('stock-diff'); }); /* известието е за бланки */
  }
  if(typeof playSound==='function') playSound();
}
/* Самостоятелна лека заявка - работи и когато табът "Разлики" изобщо не е
   отварян тази сесия (тогава diffReports/sdData са празни). */
function sdRefreshTabBadge(){
  if(!currentUser || roleOnlyGrafik()) return; /* роля ТРЗ — без таба, без звук */
  /* Скрит таб (друг раздел или минимизиран прозорец) - не питаме сървъра.
     Пулсът е на 60 сек и тече във всяка отворена сесия, така че фоновите
     раздели дават основната част от трафика към differences_reports.
     Слушателят в startSDBadgePolling() опреснява веднага щом табът стане
     видим, затова балончето не изостава. */
  if(document.hidden) return;
  /* ЦО само за преглед: нищо не чака тяхно действие — без заявка, без звук. */
  if(sdIsCOViewer()){ sdBadgePulse(0); return; }
  /* Редовете идват ВЛОЖЕНИ в бланките (PostgREST embedding през
     stock_differences_report_id_fkey), не с втора заявка
     report_id=in.(<всички непрегледани>): онзи списък растеше с броя на
     непрегледаните бланки (192 към 27.09.2026) и повтаряше засадата от
     sdLoadSwaps и от storno_id=in.(…) в kasa.js. Страничен ефект в добрата
     посока: пулсът е ЕДНА заявка вместо две.
     Цвети/admin не получават децата - те броят бланки, не редове. */
  var needLines = isLogisticsWarehouseUser() || !canReviewDiff();
  /* Обектът (04.11.2026): direction — броят се само междускладовите;
     difference_category — diffLineWaitsStore изключва wrong_barcode /
     similar_item; id на реда — ходът по размяна е ключиран по ред.
     Складът (04.11.2026, sd-waiting-filter-align): само id на реда — без него
     закъсняла размяна (lateTo[String(l.id)]) се засичаше при рендер, но не и
     в пулса. Цвети/admin — заявката им е непроменена. */
  var storeBadge = !isLogisticsWarehouseUser() && !canReviewDiff();
  /* Складът (етап 5а): difference_category + direction — насочените редове
     (sdLineRoutedHere) не се броят като чакащи склада. */
  /* Складът (25.11.2026): to_co_at — предаденият на Контролинг ред не чака склада. */
  var lineCols = storeBadge ? 'id,difference_category,' : (isLogisticsWarehouseUser() ? 'id,difference_category,to_co_at,' : '');
  var q = 'select=id,store_name,counterpart,reviewed'+((storeBadge || isLogisticsWarehouseUser()) ? ',direction' : '')+
    (needLines ? ',stock_differences('+lineCols+'report_id,warehouse_response,store_response,status)' : '')+
    '&reviewed=eq.false';
  if(isLogisticsWarehouseUser()){
    q += '&counterpart=eq.' + encodeURIComponent(currentUser.store_name);
  } else if(!canReviewDiff()){
    q += storeQ();
  }
  sbGet('differences_reports', q).then(function(reports){
    if(!Array.isArray(reports)){ return; }
    /* Цвети/admin броят бланки - редовете не им трябват. */
    if(canReviewDiff() && !isLogisticsWarehouseUser()){
      sdBadgePulse(sdUnreviewedCountFor(reports, []));
      return;
    }
    /* Складът и магазинът броят "чака моето действие" - трябват и редовете. */
    if(!reports.length){ sdBadgePulse(0); return; }
    var lines = [];
    reports.forEach(function(r){
      if(Array.isArray(r.stock_differences)) lines = lines.concat(r.stock_differences);
    });
    /* Размените се четат с ОТДЕЛНА лека заявка и се подават като ТРЕТИ
       аргумент. Глобалният sdSwaps НЕ се пипа: този срез е тесен (малко
       колони, само моите) и записан в него би осакатил следващия рендер.
       Двата среза са различни, защото двете роли чакат различни неща:
       складът — закъснелите, магазинът — своя ход.
       Заявката е по статус и по обект, не по списък с id - не расте. */
    var me = encodeURIComponent(currentUser.store_name);
    var q2 = isLogisticsWarehouseUser()
      ? 'status=eq.sent&warehouse=eq.'+me+'&select=to_line_id,sent_at'
      : 'status=in.(linked,sent)&or=(from_store.eq.'+me+',to_store.eq.'+me+')&select=from_line_id,to_line_id,from_store,to_store,status';
    sbGet('stock_diff_swaps', q2)
      .then(function(sw){
        sw = Array.isArray(sw)?sw:[];
        sdBadgePulse(sdUnreviewedCountFor(reports, lines,
          isLogisticsWarehouseUser()
            ? sw.map(function(x){ return {status:'sent', to_line_id:x.to_line_id, sent_at:x.sent_at}; })
            : sw));
      }).catch(function(){ sdBadgePulse(sdUnreviewedCountFor(reports, lines, [])); });
  }).catch(function(){});
}
function startSDBadgePolling(){
  if(_sdBadgePoll) clearInterval(_sdBadgePoll);
  /* Нов логин (и без презареждане) - първият пулс пак само запомня. */
  _sdPulseCount = null;
  sdRefreshTabBadge();
  _sdBadgePoll = setInterval(sdRefreshTabBadge, SD_BADGE_POLL_MS);
  /* Закача се само веднъж. startSDBadgePolling() може да се извика повторно
     (нов логин без презареждане на страницата), а втори слушател би значел по
     две заявки при всяко връщане към таба - точно обратното на целта. */
  if(!_sdVisBound){
    _sdVisBound = true;
    document.addEventListener('visibilitychange', function(){
      if(!document.hidden) sdRefreshTabBadge();
    });
  }
}
/* Закачаме се за startApp (както прави notifications.js) - стартира се след
   логин, за всяка роля. Този файл се зарежда ПРЕДИ notifications.js, така че
   веригата от обвивки остава коректна. */
if(typeof startApp === 'function'){
  var _sdOrigStartApp = startApp;
  startApp = function(){
    _sdOrigStartApp();
    setTimeout(startSDBadgePolling, 2500);
  };
}

/* ══ Проблемни артикули (етап 7а, 19.11.2026; решения на Миглена 14.10 и 22.10,
   Тенчо 22.10 — отделен под-таб в Разлики, Минуси само чете оттам) ══
   Регистър problem_articles: артикул, чийто баркод се чете като друг (за
   преналепяне). Изгледът sdView 'problems' — третият бутон в превключвателя
   „Бланки / Решени редове“, видим за всички роли, които виждат Разлики.
   · Четене — веднъж при отваряне на модула (sdLoadProblemArticles; повторно
     след собствен запис и при всяко отваряне на под-таба — setSDView). Паднало четене → console.error, празен
     регистър, червен ред само в под-таба; във формата — без кутийка и без
     грешка към обекта.
   · Писане — само групите 'razliki_co' / 'razliki_barcode' (sdMe, етап 5а)
     и от 03.12.2026 'controlling' (sdPaCanWrite);
     ролята admin сама — не; складът и обектът — само четене. Не се трие:
     „✅ Затвори“ → status 'closed' + closed_by / closed_at.
   · Един активен запис на код — проверка тук (червен toast, без POST) и
     уникален частичен индекс в базата (грешката не се поглъща).
   · Предупреждение във формата за подаване (sdPaWarnRow): SAP кодът е
     material_code или reads_as_code на АКТИВЕН запис → жълта кутийка под
     реда; не спира подаването. */
var sdPa = [];
var sdPaLoaded = false;
var sdPaFailed = false;
var sdPaSearch = '';
var sdPaShowClosed = false;
/* Бюлетин (сесия bulletin-problem-articles, 23.11.2026): отметките
   „Направено“ по обект (problem_article_done) — за колоната „Бюлетин“ и
   модала по обекти. Паднало четене → console.error и „⚠️“ в колоната, не 0/Y.
   Целевите обекти при bulletin_stores = NULL — reportableStoresCache (същият
   списък като знаменателя в Бюлетина), затова се зарежда тук. */
var sdPaDone = [];
var sdPaDoneFailed = false;
function sdLoadProblemArticleDone(){
  var st = (typeof loadReportableStores === 'function') ? loadReportableStores() : null;
  var rd = sbGetOk('problem_article_done', 'select=*&order=done_at.asc,id.asc').then(function(res){
    if(!res.ok){
      sdPaDone = []; sdPaDoneFailed = true;
      try{ console.error('problem_article_done: ' + res.error); }catch(e){}
      return;
    }
    sdPaDone = res.rows || []; sdPaDoneFailed = false;
  });
  return Promise.all([st, rd]);
}
function sdLoadProblemArticles(force){
  if(sdPaLoaded && !force) return Promise.resolve();
  var done = sdLoadProblemArticleDone();
  return Promise.all([done, sbGetOk('problem_articles', 'select=*&order=material_code.asc,id.asc').then(function(res){
    sdPaLoaded = true;
    if(!res.ok){
      sdPa = []; sdPaFailed = true;
      try{ console.error('problem_articles: ' + res.error); }catch(e){}
      return;
    }
    /* По код с числова подредба — текстовата в базата слага 104894 преди 34924. */
    sdPa = (res.rows || []).slice().sort(function(x, y){ return sdPaCode(x.material_code).localeCompare(sdPaCode(y.material_code), 'bg', { numeric: true }) || String(x.id).localeCompare(String(y.id)); });
    sdPaFailed = false;
    return sdPaLoadSrcLines();
  })]);
}
/* „📄 Бланката“ (27.11.2026): изходните редове на записите (source_line_id) —
   съществуват ли и в коя бланка са. Паднало четене → sdPaSrcFailed; бутонът
   остава активен и проверява при клик. */
var sdPaSrc = {}, sdPaSrcFailed = false;
function sdPaLoadSrcLines(){
  var ids = [];
  sdPa.forEach(function(p){ if(p && p.source_line_id != null && ids.indexOf(String(p.source_line_id)) < 0) ids.push(String(p.source_line_id)); });
  if(!ids.length){ sdPaSrc = {}; sdPaSrcFailed = false; return Promise.resolve(); }
  return sdPaFetchLines(ids).then(function(m){
    if(!m){ sdPaSrc = {}; sdPaSrcFailed = true; return; }
    sdPaSrc = m; sdPaSrcFailed = false;
  });
}
var SD_PA_SRC_SEL = 'select=id,report_id,store_name,material_code,status,type,difference_category,differences_reports(id,direction,reviewed,email_pending)';
function sdPaFetchLines(ids){
  return sbGetOk('stock_differences', SD_PA_SRC_SEL + '&id=in.(' + ids.map(encodeURIComponent).join(',') + ')').then(function(res){
    if(!res || !res.ok){ try{ console.error('problem_articles → stock_differences: ' + (res && res.error)); }catch(e){} return null; }
    var m = {};
    (res.rows || []).forEach(function(l){ if(l && ids.indexOf(String(l.id)) >= 0 && l.differences_reports) m[String(l.id)] = l; });
    return m;
  }, function(){ return null; });
}
/* Потребител, който НЕ вижда всички обекти (sdData е по storeQ — обект или
   назначени обекти), стига само до редовете в своя sdData. Ред извън него е
   „на друг обект“, не „изтрит“: от неговото място двете не се различават, а
   скокът (sdJumpToLine) би отворил празен изглед (03.12.2026). Офисът
   (sdIsCOViewer / без списък обекти) — по четенето от базата, както досега. */
function sdPaSeesAllStores(){
  return sdIsCOViewer() || (typeof assignedStores === 'function' && assignedStores() === null);
}
function sdPaSrcState(lid){
  lid = String(lid);
  if(!sdPaSeesAllStores()){
    return sdData.some(function(x){ return x && String(x.id) === lid; }) ? 'ok' : 'other';
  }
  return (!sdPaSrcFailed && !sdPaSrc[lid]) ? 'gone' : 'ok';
}
var SD_PA_SRC_OFF_TXT = { gone: 'Бланката е изтрита', other: 'Бланката е на друг обект' };
function sdPaSrcBtnHtml(p){
  if(!p || p.source_line_id == null) return '';
  var lid = String(p.source_line_id);
  var st = sdPaSrcState(lid);
  var gone = st !== 'ok';
  return '<div style="margin-top:4px;"><button class="sd-pa-src" data-lid="' + escVal(lid) + '"' + (gone ? ' data-off="' + st + '"' : '') +
    (gone ? ' disabled title="' + SD_PA_SRC_OFF_TXT[st] + '" style="border:1px solid #e2e8f0;background:#f1f5f9;color:#94a3b8;border-radius:5px;padding:2px 7px;font-size:11px;cursor:not-allowed;"'
          : ' onclick="sdPaOpenSource(this.dataset.lid)" title="Отвори бланката на този ред в Разлики" style="border:1px solid #2563eb;background:#eff6ff;color:#1d4ed8;border-radius:5px;padding:2px 7px;font-size:11px;font-weight:600;cursor:pointer;"') +
    '>📄 Бланката</button></div>';
}
/* Скокът — по пътя на Минуси (sdJumpToLine); правата по бланката не се пипат. */
function sdPaOpenSource(lid){
  if(sdPaSrcState(lid) === 'other'){ toast(SD_PA_SRC_OFF_TXT.other, '#64748b'); return Promise.resolve(false); }
  var have = sdPaSrc[String(lid)];
  var get = have ? Promise.resolve(have) : sdPaFetchLines([String(lid)]).then(function(m){ return m ? (m[String(lid)] || false) : null; });
  return get.then(function(l){
    if(l === null){ toast('Бланката не можа да се зареди — опитай пак', '#dc2626'); return false; }
    if(!l){ toast('Бланката е изтрита', '#64748b'); return false; }
    return sdJumpToLine(l);
  });
}
/* Целевите обекти на записа в Бюлетина: масивът от bulletin_stores или, при
   NULL, всички обекти от reportableStoresCache. */
function sdPaTargets(p){
  if(p && Array.isArray(p.bulletin_stores)) return p.bulletin_stores.slice();
  return (typeof reportableStoresCache !== 'undefined' && Array.isArray(reportableStoresCache)) ? reportableStoresCache.slice() : [];
}
function sdPaDoneFor(p){
  return sdPaDone.filter(function(d){ return d && String(d.article_id) === String(p.id); });
}
function sdPaBulCell(p){
  if(!p || p.bulletin_on !== true) return '<span style="color:#94a3b8;">—</span>';
  if(sdPaDoneFailed) return '<span title="Отметките не можаха да се заредят" style="color:#C0392B;font-weight:700;">⚠️</span>';
  var tg = sdPaTargets(p);
  var x = sdPaDoneFor(p).filter(function(d){ return tg.indexOf(d.store_name) >= 0; }).length;
  return '<button class="sd-pa-bul" data-id="' + escVal(String(p.id)) + '" onclick="openSDPaDoneModal(this.dataset.id)" title="Кой е направил — по обекти" style="border:1px solid #bbf7d0;background:#f0fdf4;color:#047857;border-radius:5px;padding:2px 7px;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;">✓ ' + x + '/' + tg.length + ' обекта</button>';
}
function sdPaFmtWhen(val){
  var d = new Date(val);
  if(!val || isNaN(d.getTime())) return '';
  function q(n){ return (n<10?'0':'')+n; }
  return sdFmtDayMonth(val) + ' ' + q(d.getHours()) + ':' + q(d.getMinutes());
}
function sdPaThumbs(photos){
  var arr = Array.isArray(photos) ? photos : [];
  return arr.filter(function(f){ return f && f.url; }).map(function(f){
    return '<a href="' + escVal(f.url) + '" target="_blank" rel="noopener" title="' + escVal(f.name || 'Снимка') + '" style="display:inline-block;margin:3px 4px 0 0;">' +
      '<img src="' + escVal(f.url) + '" alt="" style="width:56px;height:56px;object-fit:cover;border:1px solid #e2e8f0;border-radius:5px;"></a>';
  }).join('');
}
/* Модалът по обекти (Миглена): кой и кога е направил + снимките; „Още не са“. */
function openSDPaDoneModal(id){
  var p = sdPa.filter(function(x){ return String(x.id) === String(id); })[0];
  if(!p) return;
  var tg = sdPaTargets(p), done = sdPaDoneFor(p);
  var doneStores = done.map(function(d){ return d.store_name; });
  var notYet = tg.filter(function(s){ return doneStores.indexOf(s) < 0; });
  var ex = document.getElementById('sdpa-done-ov'); if(ex) ex.remove();
  var h = '<div class="bov open" id="sdpa-done-ov"><div class="bmod" style="width:520px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">📰 ' + esc(sdPaCode(p.material_code)) + ' ' + esc(p.material_name || '') + '</div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">Направили: ' + done.filter(function(d){ return tg.indexOf(d.store_name) >= 0; }).length + ' от ' + tg.length + (Array.isArray(p.bulletin_stores) ? ' избрани обекта' : ' обекта (всички)') + (p.photo_required ? ' · снимката е задължителна' : '') + '</div>';
  h += '<div style="font-size:12.5px;font-weight:700;margin-bottom:4px;">✓ Направили</div>';
  h += done.length ? done.map(function(d){
    return '<div class="sdpa-done-row" data-store="' + escVal(d.store_name) + '" style="padding:6px 0;border-bottom:1px solid #f1f5f9;font-size:12.5px;">' +
      '<b>' + esc(d.store_name) + '</b> · ' + esc(d.done_by || '—') + ' · ' + esc(sdPaFmtWhen(d.done_at)) +
      (tg.indexOf(d.store_name) < 0 ? ' <span style="color:#94a3b8;">(извън списъка)</span>' : '') +
      '<div>' + sdPaThumbs(d.photos) + '</div></div>';
  }).join('') : '<div style="font-size:12px;color:#94a3b8;padding:4px 0;">Още никой</div>';
  h += '<div style="font-size:12.5px;font-weight:700;margin:10px 0 4px;">⏳ Още не са (' + notYet.length + ')</div>';
  h += '<div id="sdpa-notyet" style="font-size:12px;color:#475569;">' + (notYet.length ? notYet.map(esc).join(', ') : '—') + '</div>';
  h += '<div style="display:flex;justify-content:flex-end;margin-top:12px;"><button onclick="document.getElementById(\'sdpa-done-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Затвори</button></div>';
  h += '</div></div>';
  var div = document.createElement('div'); div.innerHTML = h;
  document.body.appendChild(div.firstChild);
}
function sdPaCanWrite(){
  if(!currentUser || isLogisticsWarehouseUser()) return false;
  var g = (typeof sdMe === 'object' && sdMe && sdMe.groups) || [];
  /* 'controlling' — решение на Тенчо 03.12.2026 (Цвети: ред „грешен баркод“
     от бланка към доставчик → регистъра). */
  return g.indexOf('razliki_co') >= 0 || g.indexOf('razliki_barcode') >= 0 || g.indexOf('controlling') >= 0;
}
function sdPaActive(){ return sdPa.filter(function(p){ return p && p.status === 'active'; }); }
function sdPaClosed(){ return sdPa.filter(function(p){ return p && p.status === 'closed'; }); }
function sdPaCode(v){ return String(v == null ? '' : v).trim(); }
/* Активният запис с този код като material_code (exceptId — без него, за
   редакцията). */
function sdPaActiveByCode(code, exceptId){
  var c = sdPaCode(code);
  if(!c) return null;
  return sdPaActive().filter(function(p){ return sdPaCode(p.material_code) === c && String(p.id) !== String(exceptId || ''); })[0] || null;
}
/* Кодовете в полето „чете се като“ (06.12.2026, писмо на Миглена Павлова за
   Минуси Козлодуй / 65479): полето е свободен текст и може да носи няколко
   кода („69784-… или 65479-…“, „налепен е с етикет на 102211“). Уникалните
   числа от 5 до 7 цифри, които не са част от по-дълго число — „500МЛ“, „-60“,
   „1Л“ и 13-цифрен баркод не се хващат. Празно/null → []. */
function sdPaReadsCodes(text){
  var s = String(text == null ? '' : text), out = [], m;
  var re = /(^|\D)(\d{5,7})(?!\d)/g;
  while((m = re.exec(s))){ if(out.indexOf(m[2]) < 0) out.push(m[2]); }
  return out;
}
/* Предупреждението за въведен SAP код: {own, readers} или null.
   own     — активният запис с този код като material_code (най-много един —
             уникалният индекс);
   readers — ВСИЧКИ активни записи с този код като reads_as_code (19.11.2026,
             проверката на живо: 53597 е „чете се като“ и за 62081, и за
             53598; 54229 — за трите оградки 54489, 54490, 54492). */
function sdPaMatch(code){
  var c = sdPaCode(code);
  if(!c) return null;
  var act = sdPaActive();
  var own = act.filter(function(p){ return sdPaCode(p.material_code) === c; })[0] || null;
  /* Всеки код от полето се брои (06.12.2026, решение на Тенчо — без схема и
     без пипане на данните). */
  var readers = act.filter(function(p){ return sdPaReadsCodes(p.reads_as_code).indexOf(c) >= 0 && p !== own; });
  return (own || readers.length) ? { own: own, readers: readers } : null;
}
/* Текстът на предупреждението БЕЗ „⚠️ Проблемен артикул: “ и без кутията —
   ЕДНА логика за формата (sdPaWarnHtml) и за значката в Минуси (mnPaHtml,
   етап 7б). '' — кодът не е в активен запис. */
function sdPaWarnText(code){
  var m = sdPaMatch(code);
  if(!m) return '';
  var who = function(c, n){ return esc(sdPaCode(c)) + (n ? ' ' + esc(n) : ''); };
  var list = function(arr){ return arr.map(function(p){ return '<b>' + who(p.material_code, p.material_name) + '</b>'; }).join(', '); };
  var uniq = function(arr){ var out = []; arr.forEach(function(x){ if(x && out.indexOf(x) < 0) out.push(x); }); return out; };
  var txt, involved = (m.own ? [m.own] : []).concat(m.readers);
  if(m.own){
    var p = m.own;
    txt = '<b>' + who(p.material_code, p.material_name) + '</b> — ' +
      (p.reads_as_code ? 'баркодът чете като <b>' + who(p.reads_as_code, p.reads_as_name) + '</b>.' : 'баркодът не се чете правилно.');
    /* Кодът е и „чете се като“ на други записи — в същата кутийка. */
    if(m.readers.length) txt += ' Този баркод се чете и за ' + list(m.readers) + '.';
  } else {
    var r0 = m.readers[0];
    /* Търсеният код, не целият текст на полето (то може да носи няколко кода). */
    txt = '<b>' + who(code, r0.reads_as_name) + '</b> — този баркод се чете и за ' + list(m.readers) + '.';
  }
  var acts = uniq(involved.map(function(p){ return String(p.store_action || '').trim(); }));
  var notes = uniq(involved.map(function(p){ return String(p.note || '').trim(); }));
  txt += ' В обектите: <b>' + esc(acts.join(' / ')) + '</b>.' + (notes.length ? ' <span style="font-weight:400;">(' + esc(notes.join('; ')) + ')</span>' : '');
  return txt;
}
function sdPaWarnHtml(code){
  var t = sdPaWarnText(code);
  if(!t) return '';
  /* До 3 миниатюри от замесените записи (27.11.2026); клик — пълен размер. */
  var m = sdPaMatch(code), ph = [];
  ((m.own ? [m.own] : []).concat(m.readers)).forEach(function(p){ (Array.isArray(p.photos) ? p.photos : []).forEach(function(f){ if(f && f.url && ph.length < 3) ph.push(f); }); });
  return '<div class="sd-pa-warn" style="background:#fef9c3;border:1px solid #facc15;border-radius:5px;padding:5px 8px;font-size:11.5px;color:#713f12;margin:0 0 6px;">⚠️ Проблемен артикул: ' + t +
    (ph.length ? '<div class="sd-pa-warn-ph">' + sdPaThumbs(ph) + '</div>' : '') + '</div>';
}
/* ── Етап 7б (19.11.2026): ред „грешен баркод“ → регистърът ──
   На всеки ред с категория wrong_barcode (междускладов и доставчик, отворен
   или приключен): има активен запис за кода → надпис „🏷️ В регистъра“ за
   всички роли (кликът отваря под-таба с търсене по кода); няма и потребителят
   може да пише (sdPaCanWrite, 7а) → бутон „➕ В регистъра“ (модалът от 7а,
   попълнен от реда, source 'diff', source_line_id = id на реда); иначе нищо. */
function sdPaLineHtml(l){
  if(!l || String(l.difference_category || '') !== 'wrong_barcode') return '';
  var code = sdPaCode(l.material_code);
  if(!code) return '';
  if(sdPaActiveByCode(code)){
    return '<div style="margin-top:3px;"><span class="sd-pa-in" role="link" data-code="' + escVal(code) + '" onclick="sdPaOpenFor(this.dataset.code)" title="Отвори в „🏷️ Проблемни артикули“" style="display:inline-block;background:#fef9c3;border:1px solid #facc15;color:#713f12;border-radius:4px;padding:0 5px;font-size:10.5px;font-weight:700;cursor:pointer;">🏷️ В регистъра</span></div>';
  }
  if(!sdPaCanWrite()) return '';
  return '<div style="margin-top:3px;"><button class="sd-pa-add" data-lid="' + escVal(String(l.id)) + '" onclick="openSDPaFromLine(this.dataset.lid)" style="border:1px solid #7c3aed;background:#f5f3ff;color:#7c3aed;border-radius:5px;padding:2px 7px;font-size:10.5px;font-weight:600;cursor:pointer;">➕ В регистъра</button></div>';
}
/* ── „Чете се като“ на реда (23.11.2026, сесия razliki-chete-se-kato) ──
   stock_differences.reads_as_code — само при „грешен баркод“; при друга
   категория не се показва. Името е от product_catalog (по sap_code), четено
   веднъж при зареждане само за кодовете от редовете; няма го → само кодът. */
var sdReadsAsNames = {};
function sdReadsAsCode(l){
  if(!l || String(l.difference_category || '') !== 'wrong_barcode') return '';
  return String(l.reads_as_code == null ? '' : l.reads_as_code).trim();
}
function sdLoadReadsAsNames(){
  var codes = [];
  (sdData || []).forEach(function(l){ var c = sdReadsAsCode(l); if(c && codes.indexOf(c) < 0) codes.push(c); });
  if(!codes.length){ sdReadsAsNames = {}; return Promise.resolve(); }
  var q = 'select=sap_code,product_name&sap_code=in.(' + codes.map(function(c){ return encodeURIComponent('"' + c.replace(/"/g, '') + '"'); }).join(',') + ')';
  return sbGetOk('product_catalog', q).then(function(res){
    var m = {};
    if(res && res.ok) res.rows.forEach(function(p){ if(p && p.sap_code && p.product_name) m[String(p.sap_code)] = String(p.product_name); });
    sdReadsAsNames = m;
  }).catch(function(){ sdReadsAsNames = {}; });
}
function sdReadsAsText(l){
  var c = sdReadsAsCode(l);
  if(!c) return '';
  var n = sdReadsAsNames[c] || '';
  return 'чете се като ' + c + (n ? ' ' + n : '');
}
function sdReadsAsHtml(l){
  var c = sdReadsAsCode(l);
  if(!c) return '';
  var n = sdReadsAsNames[c] || '';
  return '<div class="sd-reads-as" style="margin-top:2px;font-size:11px;color:#713f12;">🔎 чете се като <b>' + esc(c) + '</b>' + (n ? ' ' + esc(n) : '') + '</div>';
}
function sdPaOpenFor(code){
  sdPaSearch = String(code || '');
  sdPaShowClosed = false;
  setSDView('problems');
}
function openSDPaFromLine(lineId){
  if(!sdPaCanWrite()) return;
  var l = (sdData || []).filter(function(x){ return String(x.id) === String(lineId); })[0];
  if(!l) return;
  openSDPaModal(null, { material_code: sdPaCode(l.material_code), material_name: l.material_name || '',
    reads_as_code: sdReadsAsCode(l), reads_as_name: sdReadsAsNames[sdReadsAsCode(l)] || '',
    note: l.comment || '', source: 'diff', source_line_id: l.id });
}
/* Обновява кутийката под реда от въведения SAP код. */
function sdPaWarnRow(inputEl){
  var row = inputEl && inputEl.closest ? inputEl.closest('.diff-item-row') : null;
  var box = row ? row.querySelector('.di-pa-warn') : null;
  if(!box) return;
  box.innerHTML = sdPaWarnHtml(inputEl.value);
}
function setSDPaSearch(v){
  sdPaSearch = String(v || '');
  var el = document.getElementById('sd-pa-body');
  if(el){ el.innerHTML = sdPaRowsHtml(); return; }
  renderStockDiff();
}
function setSDPaShowClosed(on){ sdPaShowClosed = !!on; renderStockDiff(); }
function sdPaVisible(){
  var q = sdPaSearch.trim().toLowerCase();
  return (sdPaShowClosed ? sdPaClosed() : sdPaActive()).filter(function(p){
    if(!q) return true;
    return [p.material_code, p.material_name, p.reads_as_code, p.reads_as_name].join(' ').toLowerCase().indexOf(q) >= 0;
  });
}
function sdPaRowsHtml(){
  var list = sdPaVisible(), w = sdPaCanWrite();
  if(!list.length){
    return '<tr><td colspan="' + (w ? 9 : 8) + '" id="sd-pa-empty" style="padding:24px;text-align:center;color:#94a3b8;">' +
      (sdPaShowClosed ? 'Няма затворени записи' : 'Няма активни записи') + (sdPaSearch.trim() ? ' по това търсене' : '') + '</td></tr>';
  }
  var TD = 'padding:6px 8px;font-size:12px;border-bottom:1px solid #eef1f6;vertical-align:top;';
  return list.map(function(p){
    var closed = p.status === 'closed';
    return '<tr class="sd-pa-row" data-id="' + esc(String(p.id)) + '">' +
      '<td style="' + TD + 'font-weight:700;white-space:nowrap;">' + esc(sdPaCode(p.material_code)) + '</td>' +
      '<td style="' + TD + '">' + esc(p.material_name || '') + '</td>' +
      '<td style="' + TD + '">' + (p.reads_as_code ? '<b>' + esc(sdPaCode(p.reads_as_code)) + '</b> ' + esc(p.reads_as_name || '') : (p.reads_as_name ? esc(p.reads_as_name) : '<span style="color:#94a3b8;">—</span>')) + '</td>' +
      '<td style="' + TD + '">' + esc(p.store_action || '') + '</td>' +
      '<td class="sd-pa-notecell" style="' + TD + 'color:#475569;">' + esc(p.note || '') + (sdPaThumbs(p.photos) ? '<div class="sd-pa-photos">' + sdPaThumbs(p.photos) + '</div>' : '') + '</td>' +
      '<td style="' + TD + 'white-space:nowrap;">' + esc(fmtDate(p.valid_from)) + '</td>' +
      '<td style="' + TD + 'white-space:nowrap;">' + (closed
        ? '<span style="color:#64748b;">Затворен' + (p.closed_at ? ' · ' + esc(sdFmtDayMonth(p.closed_at)) : '') + (p.closed_by ? ' · ' + esc(p.closed_by) : '') + '</span>'
        : '<span style="color:#047857;font-weight:600;">Активен</span>') + sdPaSrcBtnHtml(p) + '</td>' +
      '<td class="sd-pa-bulcell" style="' + TD + 'white-space:nowrap;">' + sdPaBulCell(p) + '</td>' +
      (w ? '<td style="' + TD + 'white-space:nowrap;">' + (closed ? '' :
        '<button class="sd-pa-edit" data-id="' + esc(String(p.id)) + '" onclick="openSDPaModal(this.dataset.id)" title="Редакция" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;">✏️</button> ' +
        '<button class="sd-pa-close" data-id="' + esc(String(p.id)) + '" onclick="closeSDPa(this.dataset.id)" style="border:none;background:#047857;color:#fff;border-radius:5px;padding:3px 8px;font-size:11px;font-weight:600;cursor:pointer;">✅ Затвори</button>') + '</td>' : '') +
      '</tr>';
  }).join('');
}
function sdPaHtml(){
  var w = sdPaCanWrite(), nClosed = sdPaClosed().length;
  var h = '<div id="sd-pa" style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;">';
  h += '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">' +
    '<div style="font-size:15px;font-weight:700;">🏷️ Проблемни артикули</div>' +
    '<div style="font-size:12px;color:#64748b;flex:1 1 200px;">Артикули, чийто баркод се чете като друг. Във формата за подаване на разлика излиза предупреждение.</div>' +
    (w ? '<button id="sd-pa-new" onclick="openSDPaModal(null)" style="border:none;background:#7c3aed;color:#fff;border-radius:8px;padding:6px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">➕ Нов запис</button>' : '') +
    '</div>';
  if(sdPaFailed) h += '<div id="sd-pa-failed" style="margin-bottom:10px;padding:8px 10px;background:#FDECEA;border:1px solid #C0392B;border-radius:6px;font-size:12px;font-weight:700;color:#C0392B;">⚠️ Регистърът не можа да се зареди</div>';
  h += '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">' +
    '<input id="sd-pa-search" value="' + escVal(sdPaSearch) + '" oninput="setSDPaSearch(this.value)" placeholder="🔍 Код или име (и „чете се като“)" style="flex:1 1 260px;max-width:420px;border:1px solid #e2e8f0;border-radius:8px;padding:6px 10px;font-size:12.5px;font-family:inherit;">' +
    '<button id="sd-pa-closed-chip" onclick="setSDPaShowClosed(!sdPaShowClosed)" style="border:1px solid ' + (sdPaShowClosed ? '#334155' : '#e2e8f0') + ';background:' + (sdPaShowClosed ? '#334155' : '#fff') + ';color:' + (sdPaShowClosed ? '#fff' : '#64748b') + ';border-radius:40px;padding:5px 14px;font-size:12px;font-weight:600;cursor:pointer;">Затворени (' + nClosed + ')</button>' +
    '</div>';
  var TH = 'padding:6px 8px;font-size:10.5px;font-weight:700;color:#6B7280;text-align:left;background:#F9FAFC;border-bottom:1px solid #e2e8f0;';
  h += '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;"><thead><tr>' +
    '<th style="' + TH + '">Код</th><th style="' + TH + '">Име</th><th style="' + TH + '">Чете се като</th>' +
    '<th style="' + TH + '">Какво прави обектът</th><th style="' + TH + '">Бележка</th><th style="' + TH + '">От кога</th><th style="' + TH + '">Статус</th><th style="' + TH + '">Бюлетин</th>' +
    (w ? '<th style="' + TH + '"></th>' : '') + '</tr></thead><tbody id="sd-pa-body">' + sdPaRowsHtml() + '</tbody></table></div>';
  return h + '</div>';
}
/* Полетата за Бюлетина в модала (23.11.2026): „📰 Покажи в Бюлетина“ (нов —
   отметнат, съществуващ — от базата), обекти „Всички“ (→ NULL) или избрани
   (чекбоксове от reportableStoresCache — списъкът на Бюлетина; избран обект
   извън него също се показва, за да не се загуби при запис) и „📸 Снимката е
   задължителна“. */
function sdPaBulFieldsHtml(on, stores, photo){
  var sel = Array.isArray(stores) ? stores : null;
  var list = (typeof reportableStoresCache !== 'undefined' && Array.isArray(reportableStoresCache)) ? reportableStoresCache.slice() : [];
  (sel || []).forEach(function(s){ if(list.indexOf(s) < 0) list.push(s); });
  var chk = function(idAttr, c, lbl){ return '<label style="display:flex;align-items:center;gap:6px;font-size:12.5px;margin:4px 0;cursor:pointer;"><input type="checkbox" id="' + idAttr + '"' + (c ? ' checked' : '') + '> ' + lbl + '</label>'; };
  var rad = function(idAttr, c, lbl){ return '<label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;margin-right:14px;cursor:pointer;"><input type="radio" name="sdpa-st-mode" id="' + idAttr + '"' + (c ? ' checked' : '') + ' onchange="sdPaStModeChanged()"> ' + lbl + '</label>'; };
  return '<div id="sdpa-bul-box" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin:4px 0 8px;background:#f8fafc;">' +
    chk('sdpa-bul', on, '📰 Покажи в Бюлетина') +
    '<div style="margin:4px 0 2px;">' + rad('sdpa-st-all', !sel, 'Всички обекти') + rad('sdpa-st-sel', !!sel, 'Избрани обекти') + '</div>' +
    '<div id="sdpa-stores" style="display:' + (sel ? 'grid' : 'none') + ';grid-template-columns:repeat(2,minmax(0,1fr));gap:0 10px;max-height:160px;overflow-y:auto;margin:4px 0;">' +
      (list.length ? list.map(function(s){
        return '<label style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer;"><input type="checkbox" class="sdpa-st" value="' + escVal(s) + '"' + (sel && sel.indexOf(s) >= 0 ? ' checked' : '') + '> ' + esc(s) + '</label>';
      }).join('') : '<div style="font-size:12px;color:#94a3b8;">Списъкът с обекти не е зареден</div>') +
    '</div>' +
    chk('sdpa-photo', photo, '📸 Снимката е задължителна') +
    '</div>';
}
function sdPaStModeChanged(){
  var box = document.getElementById('sdpa-stores'), s = document.getElementById('sdpa-st-sel');
  if(box) box.style.display = (s && s.checked) ? 'grid' : 'none';
}
function sdPaReadBulFields(){
  var g = function(x){ var el = document.getElementById(x); return !!(el && el.checked); };
  var on = g('sdpa-bul'), photo = g('sdpa-photo'), stores = null;
  if(g('sdpa-st-sel')){
    stores = Array.prototype.slice.call(document.querySelectorAll('#sdpa-stores .sdpa-st')).filter(function(c){ return c.checked; }).map(function(c){ return c.value; });
    if(!stores.length) return { err: 'Избери поне един обект или „Всички обекти“' };
  }
  return { on: on, stores: stores, photo: photo };
}
/* pre — попълване за нов запис (етап 7б, от ред „грешен баркод“): полетата +
   source / source_line_id, които отиват в POST-а през бутона „Запази“. */
function openSDPaModal(id, pre){
  if(!sdPaCanWrite()) return;
  var p = id ? sdPa.filter(function(x){ return String(x.id) === String(id); })[0] : null;
  if(id && !p) return;
  p = p || Object.assign({ store_action: 'за преналепяне', valid_from: today() }, pre || {});
  var ex = document.getElementById('sdpa-ov'); if(ex) ex.remove();
  /* Снимките в модала (27.11.2026): запазените на записа, новите (качват се
     при „Запази“) и махнатите с „✕“ (трият се след успешния запис). */
  sdPaPhotos = (Array.isArray(p.photos) ? p.photos : []).filter(function(f){ return f && f.url; }).slice();
  sdPaPending = []; sdPaRemoved = [];
  /* Запис от ред (source 'diff') — редът и бланката му, за „Снимки от
     бланката“ и „✅ Приключи реда“. */
  var srcLine = null, srcRep = null;
  if(!id && p.source === 'diff' && p.source_line_id != null){
    srcLine = (sdData || []).filter(function(x){ return String(x.id) === String(p.source_line_id); })[0] || null;
    srcRep = srcLine ? ((typeof diffReports !== 'undefined' && diffReports) || []).filter(function(r){ return String(r.id) === String(srcLine.report_id); })[0] || null : null;
  }
  var fld = function(lbl, idAttr, val, type){
    return '<label class="fl">' + lbl + '</label><input class="fi" id="' + idAttr + '"' + (type ? ' type="' + type + '"' : '') + ' value="' + escVal(val) + '" style="margin-bottom:8px;">';
  };
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="sdpa-ov"><div class="bmod" style="width:460px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:10px;">' + (id ? '✏️ Проблемен артикул' : '➕ Нов проблемен артикул') + '</div>' +
    fld('Код по система *', 'sdpa-code', p.material_code) +
    fld('Име', 'sdpa-name', p.material_name) +
    fld('Баркодът чете като — код(ове)', 'sdpa-rcode', p.reads_as_code) +
    fld('Баркодът чете като — име', 'sdpa-rname', p.reads_as_name) +
    fld('Какво прави обектът *', 'sdpa-action', p.store_action) +
    fld('Бележка', 'sdpa-note', p.note) +
    fld('От кога', 'sdpa-from', p.valid_from, 'date') +
    sdPaBulFieldsHtml(id ? p.bulletin_on === true : true, id ? p.bulletin_stores : null, id ? p.photo_required === true : false) +
    sdPaPhotoFieldsHtml(id ? null : srcLine, id ? null : srcRep) +
    sdPaCloseBoxHtml(id ? null : srcLine, id ? null : srcRep) +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">' +
    '<button onclick="document.getElementById(\'sdpa-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button id="sdpa-save" data-id="' + escVal(id || '') + '"' + (!id && p.source ? ' data-src="' + escVal(p.source) + '"' : '') + (!id && p.source_line_id != null ? ' data-line="' + escVal(String(p.source_line_id)) + '"' : '') + ' onclick="submitSDPa(this.dataset.id)" style="border:none;background:#7c3aed;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази</button>' +
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
function submitSDPa(id){
  if(!sdPaCanWrite()) return;
  var v = function(x){ var el = document.getElementById(x); return el ? String(el.value || '').trim() : ''; };
  var code = v('sdpa-code'), action = v('sdpa-action');
  if(!code || !action){ toast('Код по система и „Какво прави обектът“ са задължителни', '#dc2626'); return; }
  var dup = sdPaActiveByCode(code, id);
  if(dup){ toast('Вече има активен запис за код ' + code, '#dc2626'); return; }
  var bul = sdPaReadBulFields();
  if(bul.err){ toast(bul.err, '#dc2626'); return; }
  var body = {
    material_code: code, material_name: v('sdpa-name') || null,
    reads_as_code: v('sdpa-rcode') || null, reads_as_name: v('sdpa-rname') || null,
    store_action: action, note: v('sdpa-note') || null, valid_from: v('sdpa-from') || today(),
    bulletin_on: bul.on, bulletin_stores: bul.stores, photo_required: bul.photo
  };
  var at = new Date().toISOString(), by = sdActor();
  var sv = document.getElementById('sdpa-save');
  if(sv && sv.disabled) return;
  /* Отметките се четат ПРЕДИ записа — модалът се затваря след него. */
  var srcFiles = id ? [] : sdPaCheckedSrcFiles();
  var closeIds = id ? [] : Array.prototype.slice.call(document.querySelectorAll('#sdpa-close-box .sdpa-close-ln')).filter(function(c){ return c.checked; }).map(function(c){ return c.getAttribute('data-lid'); });
  var closeComment = action + (v('sdpa-note') ? ' · ' + v('sdpa-note') : '');
  var removed = sdPaRemoved.slice();
  if(sv) sv.disabled = true;
  var unlock = function(){ if(sv) sv.disabled = false; };
  /* Снимките първо: новите се качват, тези от бланката се КОПИРАТ на нов път
     (изтриване на бланката от обекта или от admin трие файловете ѝ —
     sdDeleteStorageFiles; „✕“ на обекта — също). Паднало качване или копие →
     червен toast, записът НЕ тръгва; качените дотук се трият. */
  var jobs = sdPaPending.map(function(f){ return sdPaUploadFile(f.file); })
    .concat(srcFiles.map(function(f){ return sdPaCopyFile(f); }));
  return Promise.all(jobs).then(function(up){
    if(up.some(function(x){ return !x; })){
      up.forEach(function(x){ if(x) sdPaDeleteFile(x.url); });
      toast('Грешка при качване на снимка — записът НЕ е направен', '#dc2626');
      unlock();
      return;
    }
    body.photos = sdPaPhotos.concat(up);
    var req;
    if(id){
      body.updated_by = by; body.updated_at = at;
      req = sbPatch('problem_articles', 'id=eq.' + encodeURIComponent(id), body);
    } else {
      var src = sv && sv.getAttribute('data-src'), line = sv && sv.getAttribute('data-line');
      body.status = 'active'; body.source = src || 'office'; body.created_by = by;
      if(line) body.source_line_id = line;
      req = sbPost('problem_articles', body);
    }
    return req.then(function(res){
      if(!res || !res.ok){
        var msg = (typeof sbErrMsg === 'function') ? sbErrMsg(res) : 'грешка';
        /* 23505 — уникалният индекс в базата (паралелен запис от друг човек). */
        var isDup = !!(res && res.error && (res.error.code === '23505' || /duplicate|unique/i.test(String(res.error.message || ''))));
        toast(isDup ? 'Вече има активен запис за код ' + code + ' (базата отказа)' : 'Грешка при запис (' + code + '): ' + msg, '#dc2626');
        up.forEach(function(x){ if(x) sdPaDeleteFile(x.url); });
        unlock();
        return;
      }
      var ov = document.getElementById('sdpa-ov'); if(ov) ov.remove();
      toast('✅ Записано');
      /* Махнатите с „✕“ — трият се след записа; паднало → жълт toast. */
      var dels = Promise.all(removed.map(function(f){ return sdPaDeleteFile(f.url); })).then(function(r){
        if(r.some(function(x){ return !x; })) toast('⚠️ Снимката е махната от записа, но не е изтрита от хранилището', '#d97706');
      });
      return dels.then(function(){ return sdPaCloseLines(closeIds, closeComment); }).then(function(closed){
        if(closed) loadStockDiff();
        return sdLoadProblemArticles(true).then(function(){ renderStockDiff(); });
      });
    });
  });
}
/* ── Снимки в записа (27.11.2026, razliki-registar-edno-mqsto) ──
   Bucket-ът на Разлики, префикс problem-articles/register/, компресията
   diffCompressImage. Формат {url,name} — като в Бюлетина (bulPaThumbs). */
var sdPaPhotos = [], sdPaPending = [], sdPaRemoved = [];
var SD_PA_PREFIX = 'problem-articles/register/';
function sdPaNewPath(){ return SD_PA_PREFIX + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.jpg'; }
function sdPaPutBlob(blob, name, ctype){
  var path = sdPaNewPath();
  return fetch(DIFF_SB + '/storage/v1/object/' + DIFF_BKT + '/' + path, {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + DIFF_KEY, 'Content-Type': ctype || 'image/jpeg', 'x-upsert': 'true' },
    body: blob
  }).then(function(r){
    if(!r || !r.ok) return null;
    return { url: DIFF_SB + '/storage/v1/object/public/' + DIFF_BKT + '/' + path, name: name || 'Снимка' };
  });
}
function sdPaUploadFile(file){
  return diffCompressImage(file, 1600, 0.75).then(function(blob){
    return sdPaPutBlob(blob, file.name, 'image/jpeg');
  }).catch(function(){ return null; });
}
/* Копие на файл от бланката: download → upload на нов път. */
function sdPaCopyFile(f){
  return fetch(f.url).then(function(r){
    if(!r || !r.ok || typeof r.blob !== 'function') return null;
    return r.blob().then(function(b){ return sdPaPutBlob(b, f.name, (b && b.type) || 'image/jpeg'); });
  }).catch(function(){ return null; });
}
/* Трие САМО файлове под problem-articles/register/ — чужд файл (бланка,
   Бюлетин) не се пипа. → true / false. */
function sdPaDeleteFile(url){
  var p = sdStoragePathFromUrl(url);
  if(!p || p.indexOf(SD_PA_PREFIX) !== 0) return Promise.resolve(true);
  return fetch(DIFF_SB + '/storage/v1/object/' + DIFF_BKT + '/' + p, { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + DIFF_KEY } })
    .then(function(r){ return !!(r && r.ok); }, function(){ return false; });
}
function sdPaIsImg(f){ return !!f && !!f.url && (f.type === 'image' || DIFF_IMG_RE.test(String(f.url))); }
/* Снимките на бланката (без стоковата) и на реда — само изображения. */
function sdPaSrcFilesFor(line, rep){
  var out = [], seen = {};
  var add = function(url, name){ if(url && !seen[url]){ seen[url] = 1; out.push({ url: url, name: name || 'Снимка' }); } };
  (rep && Array.isArray(rep.photos) ? rep.photos : []).forEach(function(ph){
    if(ph && ph.kind !== 'stokova' && sdPaIsImg(ph)) add(ph.url, ph.name);
  });
  normSDAttachments(line && line.attachments).forEach(function(a){ if(sdPaIsImg(a)) add(a.url, a.filename); });
  return out;
}
var sdPaSrcOffer = [];
function sdPaCheckedSrcFiles(){
  return Array.prototype.slice.call(document.querySelectorAll('#sdpa-src-box .sdpa-src-ph')).filter(function(c){ return c.checked; })
    .map(function(c){ return sdPaSrcOffer[+c.getAttribute('data-i')]; }).filter(Boolean);
}
var SD_PA_TH = 'width:56px;height:56px;object-fit:cover;border:1px solid #e2e8f0;border-radius:5px;';
function sdPaPhotoListHtml(){
  var h = sdPaPhotos.map(function(f, i){
    return '<span class="sdpa-ph" data-kind="saved" style="position:relative;display:inline-block;margin:3px 6px 0 0;">' +
      '<a href="' + escVal(f.url) + '" target="_blank" rel="noopener"><img src="' + escVal(f.url) + '" alt="" style="' + SD_PA_TH + '"></a>' +
      '<button type="button" class="sdpa-ph-x" data-kind="saved" data-i="' + i + '" onclick="sdPaRmPhoto(this.dataset.kind,+this.dataset.i)" title="Махни" style="position:absolute;top:-6px;right:-6px;border:none;background:#dc2626;color:#fff;border-radius:50%;width:18px;height:18px;font-size:11px;line-height:18px;padding:0;cursor:pointer;">✕</button></span>';
  }).concat(sdPaPending.map(function(f, i){
    return '<span class="sdpa-ph" data-kind="new" style="position:relative;display:inline-block;margin:3px 6px 0 0;">' +
      (f.preview ? '<img src="' + escVal(f.preview) + '" alt="" style="' + SD_PA_TH + '">' : '<span style="display:inline-flex;align-items:center;justify-content:center;' + SD_PA_TH + 'font-size:10px;color:#64748b;overflow:hidden;">' + esc(f.name) + '</span>') +
      '<button type="button" class="sdpa-ph-x" data-kind="new" data-i="' + i + '" onclick="sdPaRmPhoto(this.dataset.kind,+this.dataset.i)" title="Махни" style="position:absolute;top:-6px;right:-6px;border:none;background:#dc2626;color:#fff;border-radius:50%;width:18px;height:18px;font-size:11px;line-height:18px;padding:0;cursor:pointer;">✕</button></span>';
  })).join('');
  return h || '<span style="font-size:12px;color:#94a3b8;">Няма снимки</span>';
}
function sdPaPhotoRefresh(){ var el = document.getElementById('sdpa-ph-list'); if(el) el.innerHTML = sdPaPhotoListHtml(); }
function sdPaPhotoFieldsHtml(line, rep){
  sdPaSrcOffer = line ? sdPaSrcFilesFor(line, rep) : [];
  var h = '<div id="sdpa-ph-box" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin:4px 0 8px;">' +
    '<div style="display:flex;align-items:center;gap:8px;"><b style="font-size:12.5px;">📷 Снимки и етикети</b>' +
    '<label style="margin-left:auto;border:1px solid #7c3aed;background:#f5f3ff;color:#7c3aed;border-radius:6px;padding:3px 9px;font-size:12px;font-weight:600;cursor:pointer;">📷 Добави снимка' +
    '<input type="file" id="sdpa-ph-input" accept="image/*" multiple style="display:none;" onchange="sdPaAddPhotos(this)"></label></div>' +
    '<div id="sdpa-ph-list" style="margin-top:4px;">' + sdPaPhotoListHtml() + '</div>';
  if(sdPaSrcOffer.length){
    h += '<div id="sdpa-src-box" style="margin-top:8px;"><div style="font-size:12px;font-weight:700;color:#475569;">Снимки от бланката</div>' +
      sdPaSrcOffer.map(function(f, i){
        return '<label style="display:inline-flex;flex-direction:column;align-items:center;margin:3px 6px 0 0;cursor:pointer;">' +
          '<img src="' + escVal(f.url) + '" alt="" style="' + SD_PA_TH + '"><input type="checkbox" class="sdpa-src-ph" data-i="' + i + '" checked></label>';
      }).join('') + '</div>';
  }
  return h + '</div>';
}
function sdPaAddPhotos(input){
  var files = Array.prototype.slice.call((input && input.files) || []);
  if(input) input.value = '';
  files.forEach(function(file){
    var item = { file: file, name: file.name, preview: '' };
    sdPaPending.push(item);
    try{
      var rd = new FileReader();
      rd.onload = function(e){ item.preview = e.target.result; sdPaPhotoRefresh(); };
      rd.readAsDataURL(file);
    }catch(e){}
  });
  sdPaPhotoRefresh();
}
function sdPaRmPhoto(kind, i){
  if(kind === 'saved'){ var f = sdPaPhotos.splice(i, 1)[0]; if(f) sdPaRemoved.push(f); }
  else sdPaPending.splice(i, 1);
  sdPaPhotoRefresh();
}
/* ── „✅ Приключи реда с това указание“ (27.11.2026) ──
   Само при запис от ред и само ако потребителят има правото на бутона
   „✅ Приключи (от свое име)“ (sdCanCloseInterstore); иначе блокът го няма.
   Другите отворени редове „грешен баркод“ със СЪЩИЯ код в същата бланка —
   всеки със своя отметка. */
function sdPaCloseCandidates(line, rep){
  if(!line || !rep || !sdCanCloseInterstore(line, rep)) return [];
  var code = sdPaCode(line.material_code);
  return [line].concat((sdData || []).filter(function(x){
    return x && x !== line && String(x.report_id) === String(line.report_id) && String(x.id) !== String(line.id) &&
      String(x.difference_category || '') === 'wrong_barcode' && sdPaCode(x.material_code) === code && sdCanCloseInterstore(x, rep);
  }));
}
function sdPaCloseBoxHtml(line, rep){
  var c = sdPaCloseCandidates(line, rep);
  if(!c.length) return '';
  return '<div id="sdpa-close-box" style="border:1px solid #bbf7d0;background:#f0fdf4;border-radius:8px;padding:8px 10px;margin:4px 0 8px;">' +
    c.map(function(l, i){
      return '<label style="display:flex;align-items:center;gap:6px;font-size:12.5px;margin:3px 0;cursor:pointer;' + (i ? 'padding-left:18px;' : 'font-weight:600;') + '">' +
        '<input type="checkbox" class="sdpa-close-ln" data-lid="' + escVal(String(l.id)) + '" checked> ' +
        (i ? 'Приключи и другия ред със същия код' + (l.quantity != null ? ' · ' + esc(String(l.quantity)) + ' бр.' : '') + (l.comment ? ' · ' + esc(l.comment) : '')
           : '✅ Приключи реда с това указание') + '</label>';
    }).join('') + '</div>';
}
/* Приключва редовете един по един по пътя на бутона (sdRouteCloseApply). →
   брой приключени; паднал → червен toast, редът остава отворен. */
function sdPaCloseLines(ids, comment){
  if(!ids || !ids.length) return Promise.resolve(0);
  var okN = 0, bad = 0, why = '';
  return ids.reduce(function(pr, lid){
    return pr.then(function(){
      var line = (sdData || []).filter(function(x){ return String(x.id) === String(lid); })[0];
      var rep = line ? (diffReports || []).filter(function(r){ return String(r.id) === String(line.report_id); })[0] : null;
      if(!line || !rep || !sdCanCloseInterstore(line, rep)){ bad++; return; }
      return sdRouteCloseApply(line, rep, comment).then(function(r){
        if(r){ okN++; return; }
        bad++;
        var m = sdRouteCloseLastRes && sdRouteCloseLastRes.data && sdRouteCloseLastRes.data.message;
        if(m && !why) why = m;
      });
    });
  }, Promise.resolve()).then(function(){
    /* Р3а: причината от сървъра (напр. 403 / изтекла сесия) — в същия тост. */
    if(bad) toast('Записът е в регистъра, но редът не е приключен — приключете го ръчно'+(why ? ': '+why : ''), '#dc2626');
    else if(okN) toast('✅ Записано и приключено');
    return okN;
  });
}
function closeSDPa(id){
  if(!sdPaCanWrite()) return;
  var p = sdPa.filter(function(x){ return String(x.id) === String(id); })[0];
  if(!p || p.status !== 'active') return;
  if(!confirm('Затваряш записа за ' + sdPaCode(p.material_code) + '? Остава в „Затворени“, не се трие.')) return;
  var body = { status: 'closed', closed_by: sdActor(), closed_at: new Date().toISOString() };
  return sbPatch('problem_articles', 'id=eq.' + encodeURIComponent(id), body).then(function(res){
    if(!res || !res.ok){ toast('Грешка при затваряне (' + sdPaCode(p.material_code) + '): ' + ((typeof sbErrMsg === 'function') ? sbErrMsg(res) : 'грешка'), '#dc2626'); return; }
    toast('✅ Затворен');
    return sdLoadProblemArticles(true).then(function(){ renderStockDiff(); });
  });
}
