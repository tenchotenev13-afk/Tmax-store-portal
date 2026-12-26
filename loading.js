/* loading.js — Транспорт > Товарни листи (СКЛАДОВА СТРАНА)

   Логистичният склад описва какво товари за кой обект: палет, руло или
   насипна стока, срещу коя покупка и коя стокова разписка изчиства.
   Досега това вървеше на хартия и по телефона — обектът разбираше какво е
   тръгнало към него чак когато камионът дойде.

   Схемата (loading_lists + loading_list_items) е в loading-lists-schema.sql.
   Файлът носи ДВЕТЕ страни: складът пише листа (llCanEdit), обектът отмята
   полученото. Кой изглед се рендира решава llCanEdit() в renderLoadingLists().

   ОТМЯТАНЕТО ЗАТВАРЯ И СТОКОВИЯ ДОКУМЕНТ. Когато всички палети по един
   документ за един обект са получени, редът в „Стока на път" се маркира като
   приет автоматично. Дотук това беше втора ръчна стъпка в друг таб и по
   правило не се правеше — документите стояха pending с месеци.

   Всички глобални имена са с префикс ll* / LL_*.

   ЗАВИСИМОСТИ ОТ ДРУГИ ФАЙЛОВЕ (редът в index.html ги гарантира):
     shared.js            - sbGet/sbPost/sbPostReturn/sbPatch/sbDelete, esc,
                            escVal, toast, fmtDate, LOGISTICS_WAREHOUSES,
                            loadReportableStores, isReportableStore
     bulletin.js          - toLocalISO()
     stock-differences.js - isLogisticsWarehouseUser()
     push.js              - pushToStores()
     email.js             - sendEmail(), emailWrap()
   Петте стоят ПРЕДИ loading.js (позиции 1, 7, 19, 20 и 21 срещу 23). Тестът
   ги зарежда явно по същата причина. */

var llLists = [];          /* заглавията на листите (loading_lists) */
var llItems = [];          /* редовете на ОТВОРЕНИЯ лист (loading_list_items) */
var llView = 'list';       /* 'list' | 'edit' | 'view' */
var llCurrentId = null;    /* отвореният/редактираният лист */
var llStatusFilter = 'open';
var llWarehouse = '';      /* избраният склад — за admin/logistics */
var llDraft = null;        /* {list_date, executed_by, comment, items:[…]} */
var llPendingDocs = [];    /* чакащите стокови документи, вече групирани */
var llStores = [];         /* обектите от users (isReportableStore) */
/* Листи, чието заглавие е записано, но редовете НЕ са. Живее само в тази
   сесия на браузъра — колона за това няма и няма да се добавя заради един
   преходен случай. Смисълът е човекът да ВИДИ, че записът е половинчат, а не
   да го научи, като преброи редовете. */
var llIncompleteSaves = {};

/* ── Магазинска страна ── */
var llStoreLists = [];     /* изпратените/приключените листи с редове за мен */
var llStoreItems = [];     /* МОИТЕ редове от тях (филтърът е в заявката) */
/* Етикетите на двата отговора на обекта по ред — ЕДНО място: бутоните на реда
   и банерът „📦 N реда … чакат отговор" ги четат оттук (08.11.2026). */
var LL_RECV_LABEL = '✅ Получено';
var LL_MISS_LABEL = '⛔ Неполучено';
var llCollapsed = {};      /* {listId:true} — свити карти */
/* Редове, чийто палет Е получен, но стоковият документ НЕ се затвори.
   Живее само в тази сесия: колона за това няма. Смисълът е човекът да ВИДИ
   провала веднага, вместо да го открие след седмица в „Стока на път". */
var llDocFailures = {};

/* ── Артикули по палет (Пакет В1) ── */
/* Редовете идват с артикулите си наведнъж — PostgREST embed по FK-а
   item_id → loading_list_items(id). Втора заявка item_id=in.(…) би растяла
   с броя на редовете на ВСИЧКИ листи на склада и би ударила тавана на URL-а. */
var LL_ITEM_SELECT = '*,loading_list_products(*)';
var llTransitSnapshot = null; /* max(imported_at) на чакащите документи — „снимка към“ (до 03.11.2026 created_at) */
var llAcTimer = null;         /* debounce на автодопълването */
var llAcSeq = 0;              /* срещу разбъркани отговори: печели последната заявка */
var llAcResults = {};         /* {rowIdx: [каталожни редове]} — последните подсказки */
var llScan = null;            /* {row, inst, pending, choices, busy} — отвореният скенер */
var llScanLibPromise = null;  /* зареждането на html5-qrcode — ЕДНО за сесията */
var llViewProdOpen = {};      /* {itemId:true} — разгънати артикули в прегледа на склада */
var llStoreProdOpen = {};     /* {itemId:true} — разгънати артикули при обекта */
var llDocQuery = '';          /* търсене в „Документи от Стока на път" */
var llListQuery = '';         /* търсене в списъка на листите (складът) */
var llStoreQuery = '';        /* търсене в картите на обекта */
var llDocStore = '';          /* чип по обект; '' = всички */
var llTransitError = false;   /* снимката НЕ се зареди — различно от „няма документи" */
/* „📋 Дължими клиентски заявки" в редактора (етап 1, 17.11.2026): само
   показване. llCoDue — заявките с изпълнител активния склад, които още не са
   тръгнали; llCoError — заявката към базата падна (≠ „няма"); llCoWh — за кой
   склад са заредени (празно = още не са). */
var llCoDue = [];
var llCoError = false;
var llCoWh = '';
/* Етап 2 (17.11.2026, сесия ll-co-link): връзка ред ↔ заявка в колоната
   loading_list_items.client_order_id (миграция 20261117125425).
   llCoOther — {id на заявка: {list_id, list_date, status}} в ДРУГ неприключен
   лист на склада (draft / sent / partial); llCoOtherError — тази проверка
   падна (≠ „не е в друг лист"); llCoOtherReady — заредена е.
   llCoSync — {id на лист: {state, pending, unverified}} за червения ред
   „КЗ … не стана „Изпратена"" в изгледа на изпратен лист.
   LL_CO_LINK_SINCE — редовете отпреди колоната; само те се броят по текста. */
var llCoOther = {};
var llCoOtherError = false;
var llCoOtherReady = false;
var llCoSync = {};
/* Нулиране при вход / изход (18.11.2026, ll-nahodki т.9) — вика го shared.js
   (startApp, doLogout). Смяна на акаунт в същия раздел без презареждане
   оставяше в паметта избрания склад и клиентските заявки на предишния вход.
   На екрана на обекта те не излизаха — това е почистване, не пробив.
   Флаговете от app_settings (llProductsOn …) не се пипат: те не са на
   потребителя и се презареждат сами. */
function llResetState(){
  llWarehouse = ''; llView = 'list'; llCurrentId = null; llDraft = null;
  llLists = []; llItems = []; llPendingDocs = []; llStores = [];
  llStoreLists = []; llStoreItems = []; llPhotos = {}; llPhotoBusy = {};
  llCollapsed = {}; llStatusFilter = 'open';
  llListQuery = ''; llStoreQuery = ''; llDocQuery = ''; llDocStore = '';
  llCoDue = []; llCoError = false; llCoWh = '';
  llCoOther = {}; llCoOtherError = false; llCoOtherReady = false; llCoSync = {};
  llDeepLink = null; llHighlight = null; llStoreAdd = null; llWrong = null;
  llCoNumCache = {}; llViewProdOpen = {}; llStoreProdOpen = {};
  llDocFailures = {}; llIncompleteSaves = {};
  llQuick = { store: '', pallet: 1, roll: 0, bulk: 0 };
}
var LL_CO_LINK_SINCE = '2026-11-17T12:54:25';
var LL_CO_AUTO_FROM = ['pending', 'processed', 'approved'];
/* Показва ли се блокът „Документи от Стока на път" в редактора. Ключът е
   app_settings 'loading_transit_docs' и се чете при всяко отваряне на
   редактора (llLoadEditorData). Изключено по подразбиране И в базата, И тук:
   снимката е месечна и складът се обърка от документи отпреди седмици.
   НЯМА бутон за превключване — пуска се от SQL Editor, когато решим. */
var llTransitDocsOn = false;
/* Показва ли се „📷 Сканирай" в блока „Артикули". Ключът е app_settings
   'loading_scan'. Изключено по подразбиране И в базата, И тук: в началото
   складът се обърква от твърде много начини да въведе един артикул, а SAP
   кодът с автодопълване е основният път.
   Регистърът на скритото е HIDDEN-FEATURES.md в корена. */
var llScanOn = false;
/* Показва ли се блокът „Артикули" във ВЪВЕЖДАНЕТО (редакторът на склада и
   формата за извънреден ред на обекта). Ключът е app_settings
   'loading_products'; изключено по подразбиране И в базата, И тук (Теодор,
   01.10.2026: в началото складът да не се обърква, артикулите не са
   задължителни). Изключен, блокът не се рендира — а с него не тръгват нито
   автодопълването от каталога, нито скенерът: и двете се викат само оттам.
   Вече въведените артикули остават видими в прегледа, печата и писмата.
   Регистърът на скритото е HIDDEN-FEATURES.md в корена. */
var llProductsOn = false;
var LL_TRANSIT_PAGE = 1000;   /* PostgREST реже отговора на 1000 реда */

var LL_KINDS = [
  ['pallet', '📦 Палет'],
  ['oversize', '📐 Извънгабаритен'],
  ['roll',   '📏 Рула'],
  ['bulk',   '🧱 Насип']
];
/* Видовете, които се НОМЕРИРАТ („N от M") и получават опис за печат. Всеки
   има СОБСТВЕНА поредица в рамките на обекта: палет 1 и извънгабаритен 1
   съществуват едновременно и не са едно и също нещо. */
var LL_NUMBERED = ['pallet', 'oversize', 'roll'];
function llIsNumbered(kind){ return LL_NUMBERED.indexOf(kind) >= 0; }
/* Кратката дума за етикета — „палет 2 от 5", „извънгабаритен 1 от 3",
   „руло 2 от 4". */
var LL_KIND_WORD = { pallet: 'палет', oversize: 'извънгабаритен', roll: 'руло' };
/* Надписите „целия …" в картата на обекта — по вид, с правилния род
   (18.11.2026, ll-nahodki т.3). „Целият руло" / „Неполучен целия
   извънгабаритен" бяха граматически грешни; извънгабаритният е „товар". */
var LL_UNIT_TEXT = {
  pallet:   { all: 'Целият палет', miss: 'Неполучен целия палет',   of: 'палета', missDone: 'Палетът е отбелязан като неполучен' },
  roll:     { all: 'Цялото руло',  miss: 'Неполучено цялото руло',  of: 'рулото', missDone: 'Рулото е отбелязано като неполучено' },
  oversize: { all: 'Целият товар', miss: 'Неполучен целия товар',   of: 'товара', missDone: 'Товарът е отбелязан като неполучен' }
};
function llUnitText(kind){ return LL_UNIT_TEXT[kind] || LL_UNIT_TEXT.pallet; }
/* За извънгабаритния ред „какъв е товарът" е ЕДИНСТВЕНОТО описание: той няма
   артикули по документ и няма стандартен вид. Затова warehouse_comment му е
   задължителен — изискването живее ТУК, не като CHECK в базата: базата не
   може да различи „складът още пише" от „складът приключи, без да напише". */
function llIsOversize(kind){ return kind === 'oversize'; }
function llOversizeNeedsComment(it){
  return !!it && llIsOversize(it.kind) && !String(it.warehouse_comment || '').trim();
}
/* „Стока в стока" (Теодор 29.10.2026, сесия loading-stoka-v-stoka): кодове,
   опаковани един в друг (коледните кутии 98235/98234/98233). Обектът не отваря
   кашона и подава разлика за вътрешните. nested_codes — по една група на ред,
   кодовете разделени с „/". Палетът с N документа е N реда със същата стойност. */
var LL_NESTED_HINT = 'кодове един в друг, разделени с /, напр. 98235/98234/98233';
/* Текст от полето → { ok, value }: тримване, празните редове махнати, интервали
   около „/" махнати; група — само цифри и „/", поне 2 кода. Празно → null.
   Невалидна група → ok:false и bad (редът, както е написан). */
function llNestedParse(text){
  var groups = [];
  var lines = String(text == null ? '' : text).split(/\r?\n/);
  for(var i = 0; i < lines.length; i++){
    var g = lines[i].trim().replace(/\s*\/\s*/g, '/');
    if(!g) continue;
    if(!/^\d+(\/\d+)+$/.test(g)) return { ok: false, value: null, bad: lines[i].trim() };
    groups.push(g);
  }
  return { ok: true, value: groups.length ? groups.join('\n') : null };
}
/* Записаната стойност → групи (масиви от кодове). Само за показване. */
function llNestedGroups(val){
  return String(val == null ? '' : val).split(/\r?\n/).map(function(g){
    return g.split('/').map(function(c){ return c.trim(); }).filter(Boolean);
  }).filter(function(g){ return g.length > 0; });
}
/* Жълтият бадж за обекта — по един на група. Без групи → ''. */
function llNestedBadgeHtml(val){
  return llNestedGroups(val).map(function(g){
    return '<div class="ll-nested" style="display:inline-block;margin:3px 4px 0 0;background:#fef3c7;border:1px solid #f59e0b;color:#92400e;'+
      'border-radius:6px;padding:2px 8px;font-size:11.5px;font-weight:700;white-space:normal;">📦 Стока в стока: '+
      esc(g.join(' / '))+' — отворете кашона</div>';
  }).join('');
}
/* [ключ, етикет, цвят, фон] — един източник за чиповете, баджовете и
   филтъра. Нов статус се добавя тук, не на четири места. */
var LL_STATUSES = [
  ['draft', '📝 Чернова',   '#92400e', '#fffbeb'],
  ['sent',  '📤 Изпратен',  '#1e40af', '#eff6ff'],
  ['done',  '✅ Приключен', '#16a34a', '#f0fdf4'],
  /* Листът е обработен докрай, но поне един ред е отбелязан „неполучен".
     Отделен статус, а не done с бележка: складът търси точно тези листи,
     а в done те биха се смесили с приетите без забележка. */
  ['partial', '⛔ Частично приключен', '#dc2626', '#fef2f2']
];

/* ─── ПРАВА И КОНТЕКСТ ──────────────────────────────────────── */
/* ИЗПРАЩАЧ Е САМО ЛОГИСТИЧЕН СКЛАД (Теодор, 28.09.2026). Товарният лист е
   инструмент на изпращащия склад; магазинът е само получател — отмята,
   заявява „Липсва", приключва приемането и добавя ред за одобрение.
   От 23.09 до 30.09.2026 магазин можеше да изпраща (раздел „📤 От мен");
   междуобектовото движение вече е в Трансфери (transfers.js).
   Складът пише по СВОИТЕ листи; admin и logistics без склад — по кой да е от
   двата склада, но го избират явно. Всеки друг е само читател. */
function llCanEdit(){
  if(!currentUser) return false;
  return isLogisticsWarehouseUser() ||
    ['admin','logistics'].indexOf(currentUser.role) >= 0;
}
/* Кой изпращач гледаме. За складовия потребител това е собственият му склад
   и НЕ се избира — иначе би могъл да пише в чужд лист. Изборът на admin се
   приема само ако е логистичен склад: стар лист с изпращач магазин не се
   отваря за писане оттук. */
function llActiveWarehouse(){
  if(isLogisticsWarehouseUser()) return currentUser.store_name;
  return LOGISTICS_WAREHOUSES.indexOf(llWarehouse) >= 0 ? llWarehouse : '';
}
function llActor(){ return currentUser ? (currentUser.display_name || currentUser.email) : ''; }
/* Местна дата за новия товарен лист. Писано, когато today() от shared.js беше
   new Date().toISOString().slice(0,10) (UTC) и в ранните часове по българско
   време (UTC+2/+3) листът тръгваше с вчерашна дата. От 13.09.2026 today() е
   местна (localDateISO) и дава същото — llTodayISO() остава. */
function llTodayISO(){ return toLocalISO(new Date()); }

function llKindLabel(it){
  if(llIsNumbered(it.kind)){
    var w = LL_KIND_WORD[it.kind] || it.kind;
    return (it.pallet_no && it.pallet_total)
      ? w + ' ' + it.pallet_no + ' от ' + it.pallet_total
      : w;
  }
  if(it.kind === 'bulk') return 'насип';
  return it.kind || '—';
}
function llStatusMeta(key){
  var f = LL_STATUSES.find(function(s){ return s[0] === key; });
  return f || [key, key, '#64748b', '#f1f5f9'];
}
function llStatusBadge(key){
  var m = llStatusMeta(key);
  return '<span style="background:'+m[3]+';color:'+m[2]+';padding:2px 8px;border-radius:20px;font-size:10.5px;font-weight:700;">'+esc(m[1])+'</span>';
}

/* ─── ГРУПИРАНЕ НА ЧАКАЩИТЕ СТОКОВИ ДОКУМЕНТИ ───────────────
   goods_transit държи по ЕДИН РЕД НА АРТИКУЛ. Един документ с 28 позиции е
   28 реда там, а на товарния лист е ЕДИН избираем документ. Без групиране
   складът щеше да вижда списък от стотици редове и да отмята един и същи
   документ по 28 пъти.

   Ключът е документ + обект, не само документът. На практика един документ
   отива до един обект и разликата не се вижда; попадне ли обаче същият номер
   при два обекта, групиране само по номер би приписало целия документ на
   обекта, чийто ред е дошъл пръв — тихо и без следа. */
/* Ключът на един документ. ЕДНО определение, ползвано и при групирането, и
   при материализирането/махането на редовете: разминат ли се двете, отмятането
   на документ би добавяло редове, които отмятането обратно не намира.
   JSON масив, а не слепени низове с разделител — всеки разделител може да се
   окаже и в самия номер на документа, а сгрешено групиране не гърми: просто
   слива два документа в един ред. */
function llDocKey(d){
  return JSON.stringify([String(d.purchase_doc), String(d.store_name || '')]);
}
/* Количеството, което още чака, е remaining_qty — към 21.09.2026 при 22 от
   270 чакащи реда то е различно от ordered_qty (частично доставени). Копие по
   ordered_qty би обещало на обекта стока, която вече е получил. null значи
   „не е попълнено" — тогава поръчаното. Нула НЕ е null: нищо не остава, и
   копието я пропуска (llDocProductsCopy). */
function llTransitQty(r){
  return (r && r.remaining_qty !== null && r.remaining_qty !== undefined) ? r.remaining_qty : (r ? r.ordered_qty : null);
}
function llGroupTransitDocs(rows){
  var byKey = {}, out = [];
  (Array.isArray(rows) ? rows : []).forEach(function(r){
    if(!r || !r.purchase_doc) return;
    var key = llDocKey(r);
    if(!byKey[key]){
      byKey[key] = {
        purchase_doc: r.purchase_doc,
        store_name: r.store_name || '',
        doc_date: r.doc_date || null,
        items: 0,
        checked: false,
        /* '' = автоматично: следващият свободен № за обекта (llNextPalletNo). */
        pallet_spec: '',
        /* Съдържанието на документа — за да го види складът ПРЕДИ да го
           отметне, и за да се копира в реда при отмятане. */
        products: [],
        _open: false
      };
      out.push(byKey[key]);
    }
    byKey[key].items++;
    if(r.material_code){
      byKey[key].products.push({
        sap_code: String(r.material_code), product_name: r.material_name || '',
        unit: r.unit || '', qty: llTransitQty(r), _pos: parseInt(r.position, 10) || 0
      });
    }
    /* Най-ранната дата на документа — редовете му може да са въведени на
       части, а документът е един. */
    if(r.doc_date && (!byKey[key].doc_date || r.doc_date < byKey[key].doc_date)){
      byKey[key].doc_date = r.doc_date;
    }
  });
  /* position е ТЕКСТ в goods_transit — „10" < „2" лексикографски. */
  out.forEach(function(d){
    d.products.sort(function(a, b){ return a._pos - b._pos; });
    d.products.forEach(function(p){ delete p._pos; });
  });
  /* Най-новите документи отгоре. Заявката вече е подредена по id (нужно за
     страниците), затова редът по дата се прави тук. sort е стабилен —
     документи с една дата остават в реда на въвеждане. */
  out.sort(function(a, b){
    var x = a.doc_date || '', y = b.doc_date || '';
    return x < y ? 1 : (x > y ? -1 : 0);
  });
  return out;
}

/* ══ ПАЛЕТЪТ Е ФИЗИЧЕСКА ЕДИНИЦА, НЕ ДОКУМЕНТ ══
   Проверка в базата на 03.09.2026: 1987 чакащи реда се събират в 563
   документа (обект+документ), от които 324 — 58% — са с ЕДИН артикул.
   Габрово чака 56 документа, Силистра и Дупница по 50. Никой не кара 56
   палета до Габрово: тези документи се консолидират върху три-четири палета.
   Тоест реалната връзка е МНОГО ДОКУМЕНТА → ЕДИН ПАЛЕТ, а не обратното.

   Схемата не се пипа. Един палет е НЯКОЛКО реда в loading_list_items, които
   споделят store_name + pallet_no; всеки ред носи своя стоков документ.
   Обратната посока (голям документ върху няколко палета) е същите редове с
   различни pallet_no. Интерфейсът групира и показва един палет.

   Следствие, което трябва да се знае: „получено" е на ниво документ-в-палет,
   не на физически палет. Така е нарочно — автозатварянето на стоковия
   документ пита точно това, а бутонът „целия палет" отмята групата наведнъж. */
function llPalletKey(it){
  return JSON.stringify([String(it.store_name || ''), String(it.kind), Number(it.pallet_no)]);
}
/* ЕДНА подредба за прегледа, картата на обекта, печата и PDF-а: обект → вид →
   палет № → позиция. Докато всеки екран си имаше собствено сортиране, един и
   същи палет излизаше на различни места (по позиция в прегледа, по номер в
   печата), а „1 от 2" можеше да застане след „2 от 2". Редът без номер (насип,
   или палет без въведен №) отива след номерираните на своя вид. Стабилно:
   равните по всичко си остават в реда по позиция. */
function llKindRank(kind){
  for(var i = 0; i < LL_KINDS.length; i++){ if(LL_KINDS[i][0] === kind) return i; }
  return LL_KINDS.length;
}
function llByStorePallet(a, b){
  var s = String(a.store_name || '').localeCompare(String(b.store_name || ''));
  if(s) return s;
  var k = llKindRank(a.kind) - llKindRank(b.kind);
  if(k) return k;
  var an = a.pallet_no == null ? 9999 : Number(a.pallet_no);
  var bn = b.pallet_no == null ? 9999 : Number(b.pallet_no);
  if(an !== bn) return an - bn;
  return (a.position || 0) - (b.position || 0);
}
/* Следващият свободен № за обект + вид в черновата: max + 1, не 1. Два
   документа на един палет става само когато складът напише същия номер
   изрично. skip е самият ред — собствената му стойност не се брои. */
function llNextPalletNo(items, store, kind, skip){
  var st = String(store || ''), max = 0;
  (items || []).forEach(function(it){
    if(it === skip || it.pallet_no == null) return;
    if(it.kind !== kind || String(it.store_name || '') !== st) return;
    var n = Number(it.pallet_no);
    if(n > max) max = n;
  });
  return max + 1;
}
/* Редовете, събрани в товарни единици. Палетите се групират по (обект, №);
   рулото и насипът са сами за себе си — там номерация няма. */
function llPalletGroups(items){
  var by = {}, order = [];
  (items || []).forEach(function(it, i){
    var key = (llIsNumbered(it.kind) && it.pallet_no != null)
      ? llPalletKey(it)
      : JSON.stringify(['single', it.id || ('#' + i)]);
    if(!by[key]){
      by[key] = { key:key, kind:it.kind, store_name:it.store_name,
                  pallet_no:it.pallet_no, pallet_total:it.pallet_total, rows:[] };
      order.push(key);
    }
    by[key].rows.push(it);
  });
  return order.map(function(k){ return by[k]; });
}
/* Заглавието на ТОВАРНАТА ЕДИНИЦА — едно за прегледа, картата, печата и PDF:
   „Палет 2 от 5 · Габрово · изходящи: 4600186336, 4600186405". Документите са
   под него, всеки на свой ред. */
function llCap(t){ t = String(t == null ? '' : t); return t.charAt(0).toUpperCase() + t.slice(1); }
function llGroupDocs(rows){
  var out = [];
  /* Стоковата на товар от Трансфери, сложен ВЪРХУ единицата, не е изходящ
     № на склада — тя стои в реда „+ Трансфер …" (llTrfTopRows). */
  var tops = llTrfTopRows(rows);
  (rows || []).forEach(function(r){
    if(tops.indexOf(r) >= 0) return;
    var d = String(r.purchase_doc || '').trim();
    if(d && out.indexOf(d) < 0) out.push(d);
  });
  return out;
}
function llIsHeaded(it){ return llIsNumbered(it.kind) && it.pallet_no != null; }
/* Единица БЕЗ номер (насип, или ред без pallet_no): за ПОКАЗВАНЕ получава
   заглавен ред като палетите — „Насип · Монтана · изходящи: 80472771" — а
   редът под него е „↳". llIsHeaded() НЕ се пипа: от него зависят дялът
   „(1/2)" (llDocShare) и етикетите (llLabelUnits), а насипът няма нито
   дял, нито етикет — затова на този заглавен ред няма и бутони. */
function llIsUnnumberedUnit(it){ return !!it && !llIsHeaded(it); }
function llGroupHeading(rows, share){
  var f = rows[0], docs = llGroupDocs(rows);
  return llCap(llKindLabel(f)) + ' · ' + (f.store_name || '—') +
    (docs.length ? ' · изходящи: ' + docs.map(function(d){
      return d + (share ? share(f.store_name || '', d, f.kind, f.pallet_no) : '');
    }).join(', ') : '');
}
/* Един изходящ № на няколко палета на един обект: „(1/2)", „(2/2)" по реда на
   палетите (вид, №). items е ЦЕЛИЯТ набор, в който се търси — прегледът на
   склада му подава всички редове, картата на обекта — неговите. */
function llDocShare(items){
  var groups = llPalletGroups(llLiveRows(items || [])).filter(function(g){ return llIsHeaded(g.rows[0]); });
  return function(store, doc, kind, no){
    var same = groups.filter(function(g){
      return (g.rows[0].store_name || '') === store && llGroupDocs(g.rows).indexOf(doc) >= 0;
    }).sort(function(a, b){
      return (llKindRank(a.kind) - llKindRank(b.kind)) || (Number(a.pallet_no) - Number(b.pallet_no));
    });
    if(same.length < 2) return '';
    for(var i = 0; i < same.length; i++){
      if(same[i].kind === kind && Number(same[i].pallet_no) === Number(no)) return ' (' + (i + 1) + '/' + same.length + ')';
    }
    return '';
  };
}
/* Подчертаният (deep link) палет в картата на обекта. */
function llUnitKeyOf(g){ return llTagKey(g.kind, g.pallet_no, g.store_name); }
function llHlAttrs(listId, g){
  var k = llUnitKeyOf(g);
  return ' data-ll-ukey="' + escAttr(k) + '"' +
    ((llHighlight && String(llHighlight.listId) === String(listId) && llHighlight.key === k) ? ' data-ll-hl="1"' : '');
}
function llHeadBg(listId, g){
  var k = llUnitKeyOf(g);
  return (llHighlight && String(llHighlight.listId) === String(listId) && llHighlight.key === k)
    ? 'background:#fef9c3;outline:2px solid #eab308;' : 'background:#f8fafc;';
}
/* Плътно преномериране 1..K В РАМКИТЕ НА ОБЕКТА, при запис. „Палет 2 от 5" е
   обещание към конкретния обект, не към целия курс. Въвел ли е складът 1, 2
   и 5, палетите са три — иначе обектът чака пети палет, който не съществува. */
function llRenumberPallets(items){
  /* Ключът е ОБЕКТ + ВИД: „палет 2 от 5" и „извънгабаритен 2 от 3" са две
     различни обещания към един и същ обект. Обща поредица би дала „палет 4
     от 8" при четири палета и четири извънгабаритни. */
  var byKey = {};
  var keyOf = function(it){ return JSON.stringify([it.store_name || '', it.kind]); };
  (items || []).forEach(function(it){
    if(!llIsNumbered(it.kind) || it.pallet_no == null) return;
    var k = keyOf(it);
    if(!byKey[k]) byKey[k] = {};
    byKey[k][Number(it.pallet_no)] = true;
  });
  var map = {};
  Object.keys(byKey).forEach(function(k){
    var nums = Object.keys(byKey[k]).map(Number).sort(function(a, b){ return a - b; });
    map[k] = { total: nums.length, at: {} };
    nums.forEach(function(n, i){ map[k].at[n] = i + 1; });
  });
  (items || []).forEach(function(it){
    if(!llIsNumbered(it.kind) || it.pallet_no == null) return;
    var m = map[keyOf(it)];
    if(!m) return;
    it.pallet_no = m.at[Number(it.pallet_no)];
    it.pallet_total = m.total;
  });
  return items;
}

/* ─── ОБОБЩЕНИЯ (СМЯТАТ СЕ ОТ РЕДОВЕТЕ, НЕ СЕ ПАЗЯТ) ────────
   Броят палети/рула/насип НЕ е колона в заглавието нарочно: копие там се
   разминава при първата редакция на ред и не гърми — просто показва грешно
   число, докато някой не го забележи. */
function llCounts(items){
  /* Отхвърленият извънреден ред не се брои никъде (Пакет Г2). Филтърът е ТУК,
     а не в осемте call site-а — едно копие по-малко, което да се разминава. */
  items = llLiveRows(items);
  var c = { pallet:0, oversize:0, roll:0, bulk:0, stores:0, received:0, missing:0, wrong:0, total:0 };
  var seen = {};
  /* Броят се ТОВАРНИТЕ ЕДИНИЦИ, не редовете: четири документа на един палет
     са един палет. Преди консолидацията двете съвпадаха и това число лъжеше. */
  llPalletGroups(items).forEach(function(g){
    if(c.hasOwnProperty(g.kind)) c[g.kind]++;
  });
  (items || []).forEach(function(it){
    c.total++;
    if(it.received) c.received++;
    if(it.missing)  c.missing++;
    if(it.wrong_store) c.wrong++;
    if(it.store_name && !seen[it.store_name]){ seen[it.store_name] = 1; c.stores++; }
  });
  return c;
}
/* Обобщение по ОБЕКТ — това гледа шофьорът, преди да тръгне. */
function llSummaryByStore(items){
  items = llLiveRows(items);   /* същото като в llCounts() */
  var by = {}, order = [];
  var ensure = function(s){
    if(!by[s]){ by[s] = { store:s, pallet:0, oversize:0, roll:0, bulk:0, received:0, missing:0, wrong:0, total:0, products:0, qty:0 }; order.push(s); }
    return by[s];
  };
  /* Товарните единици — по същата причина като в llCounts(). */
  llPalletGroups(items).forEach(function(g){
    var e = ensure(g.store_name || '—');
    if(e.hasOwnProperty(g.kind)) e[g.kind]++;
  });
  /* Отмятането обаче е по РЕД (документ-в-палет), затова знаменателят е такъв. */
  (items || []).forEach(function(it){
    var e = ensure(it.store_name || '—');
    e.total++;
    if(it.received) e.received++;
    if(it.missing)  e.missing++;
    if(it.wrong_store) e.wrong++;
    /* Бройките се сумират НАПРАВО, през мерните единици — така е поискано.
       Смесен палет (бр. + кв.м) дава число, което не е нито едното; колоната
       е за бърз поглед „има ли стока", не за инвентаризация. */
    e.products += (it.products || []).length;
    e.qty = Math.round((e.qty + llProdSum(it.products)) * 1000) / 1000;
  });
  order.sort();
  return order.map(function(s){ return by[s]; });
}

/* ─── ЗАРЕЖДАНЕ ─────────────────────────────────────────────── */
function loadLoadingLists(){
  var wrap = document.getElementById('mod-loading');
  if(!wrap) return;
  if(!wrap.innerHTML.trim()){
    wrap.innerHTML = '<div style="text-align:center;padding:40px;color:#94a3b8;">⏳ Зареждане...</div>';
  }
  if(!llCanEdit()){ llLoadStoreSide(); return; }
  /* Флагът за артикулите трябва и на прегледа, не само на редактора:
     надписът „Няма артикули — ✏️ Редакция" в черновата се показва само при
     включени артикули (Теодор, 01.10.2026). Fire-and-forget, като при
     обекта — списъкът не чака заради него; провалът пада към ИЗКЛЮЧЕНО. */
  llLoadFeatureFlags().then(function(f){
    if(f.products === llProductsOn) return;
    llProductsOn = f.products;
    renderLoadingLists();
  });
  var wh = llActiveWarehouse();
  if(!wh){
    llView = 'list';
    /* Обектите (получателите) се зареждат още тук, за да са готови, когато
       складът бъде избран. */
    loadReportableStores().then(function(rows){
      llStores = Array.isArray(rows) ? rows : [];
      renderLoadingLists();
    });
    return;
  }
  sbGet('loading_lists','warehouse=eq.'+encodeURIComponent(wh)+'&order=list_date.desc,created_at.desc')
    .then(function(rows){
      llLists = Array.isArray(rows) ? rows : [];
      var ids = llLists.map(function(l){ return l.id; });
      if(!ids.length){ llItems = []; renderLoadingLists(); llDeepLinkApply(true); return; }
      /* Редовете на ВСИЧКИ листи наведнъж — броячите в списъка се смятат от
         тях, а втора заявка на всеки клик би била по-бавна от една обща. */
      /* sbGetAll, не sbGet: PostgREST реже на 1000 реда БЕЗ грешка, а при
         order=position.asc отпадат високите позиции на ВСЕКИ лист. Добрич
         мина 1000 реда на 27.10.2026 — прегледът спря на позиция 35 и
         складът въведе ламперията и рулата наново (лист d1002304…).
         id е tiebreaker-ът, без който offset страниците се припокриват. */
      return sbGetAll('loading_list_items','list_id=in.('+ids.join(',')+')&order=position.asc,id.asc&select='+LL_ITEM_SELECT)
        .then(function(items){
          llWarnPartial(items);
          llItems = llNormProducts(Array.isArray(items) ? items : []);
          /* Снимките на всички листи наведнъж — картите ги искат при първото
             рисуване, а заявка на карта би била N+1. */
          /* Снимките и връзките „Общ камион" — паралелно; провал на втората
             не спира листа (llTruckLoad връща празно). */
          return Promise.all([llLoadPhotos(ids), llTruckLoad()]);
        })
        .then(function(){ renderLoadingLists(); llDeepLinkApply(true); });
    });
}
/* Непълен отговор от sbGetAll (паднала страница) не се премълчава: прегледът
   би показал лист без последните му редове, а складът — въвел ги наново. */
function llWarnPartial(rows){
  if(rows && rows.partial) toast('Редовете на товарните листи не се заредиха изцяло — презареди','#dc2626');
}
function llItemsOf(listId){
  return llItems.filter(function(i){ return String(i.list_id) === String(listId); });
}
function llStoreItemsOf(listId){
  return llStoreItems.filter(function(i){ return String(i.list_id) === String(listId); });
}
function llByPosition(a, b){ return (a.position || 0) - (b.position || 0); }
/* PostgREST връща артикулите под ключа loading_list_products. Тук стават
   it.products, подредени по position — embed-ът не гарантира ред, а описът
   на палета се печата в реда, в който складът ги е въвел. Суровият ключ се
   маха, за да няма два източника за едно и също нещо в паметта. */
function llNormProducts(items){
  (items || []).forEach(function(it){
    var raw = it.loading_list_products;
    delete it.loading_list_products;
    if(!Array.isArray(it.products)) it.products = Array.isArray(raw) ? raw.slice().sort(llByPosition) : [];
  });
  return items;
}

/* ─── ЗАРЕЖДАНЕ: МАГАЗИНСКА СТРАНА ──────────────────────────
   Тръгва се от РЕДОВЕТЕ, не от листите: обектът се интересува от своите
   палети, а един лист обслужва няколко обекта. storeQ() дава филтъра —
   един обект, няколко назначени или никакъв за глобален профил. */
function llLoadStoreSide(){
  /* Fire-and-forget: флагът решава само дали се рендира един бутон, а
     картите не бива да чакат заради него. Провалът пада към ИЗКЛЮЧЕНО. */
  llLoadFeatureFlags().then(function(f){
    if(f.scan === llScanOn && f.products === llProductsOn) return;
    llScanOn = f.scan;
    llProductsOn = f.products;
    renderLoadingLists();
  });
  /* sbGetAll: глобалният профил и регионалният виждат редовете на МНОГО
     обекти — над 1000 общо (виж loadLoadingLists). */
  sbGetAll('loading_list_items','order=position.asc,id.asc&select='+LL_ITEM_SELECT+storeQ()).then(function(items){
    llWarnPartial(items);
    var mine = llNormProducts(Array.isArray(items) ? items : []);
    var ids = {}, keys = [];
    mine.forEach(function(i){ if(i.list_id && !ids[i.list_id]){ ids[i.list_id] = 1; keys.push(i.list_id); } });
    if(!keys.length){ llStoreItems = []; llStoreLists = []; renderLoadingLists(); return; }
    /* status=in.(sent,done,partial) е ГЕЙТЪТ: черновата е работен документ на
       склада и обектът няма работа да я вижда — тя още се пренарежда.
       'partial' ВЛИЗА в списъка: приключеният с липси лист е точно този, който
       обектът после търси, за да покаже кога и какво е заявил като липсващо.
       Изпадне ли оттук, собствената му карта изчезва в мига на приключването. */
    return sbGet('loading_lists','id=in.('+keys.join(',')+')&status=in.(sent,done,partial)&order=list_date.desc,created_at.desc')
      .then(function(rows){
        llStoreLists = Array.isArray(rows) ? rows : [];
        var ok = {};
        llStoreLists.forEach(function(l){ ok[l.id] = 1; });
        /* Втори филтър от СЪЩИЯ гейт: редовете дойдоха преди листите, тоест
           сред тях има и такива от чернови. */
        llStoreItems = mine.filter(function(i){ return ok[i.list_id]; });
        /* Приключеният лист е история — свит по подразбиране. Пипне ли го
           веднъж човек, изборът му се пази (llCollapsed вече има ключ).
           „Приключен" е по СТАТУСА на листа, не по редовете на този обект:
           лист, по който всеки ред е обработен, но който още чака „🏁 Приключи
           приемането", има какво да се прави в него — свиването го скрива
           заедно с единствения бутон, който го придвижва. Дотук условието
           беше „всички received" и точно този случай не съществуваше. */
        Promise.all([llLoadPhotos(keys), llTruckLoad()]).then(function(){ renderLoadingLists(); llDeepLinkApply(); });
        llStoreLists.forEach(function(l){
          if(llCollapsed[l.id] !== undefined) return;
          if(l.status !== 'done' && l.status !== 'partial') return;
          var it = llStoreItemsOf(l.id);
          /* Затворен лист с извънреден ред, по който ТОЗИ човек може да реши
             (регионален / admin), остава разгънат — иначе „✅ Одобри" стои
             скрит зад „▼ Разгъни" (13.11.2026: листът вече се затваря с
             чакащ ред). Обектът няма какво да реши — при него се свива,
             значката „⏳ N чака одобрение" е в заглавието. */
          if(it.some(function(x){ return llRowPending(x) && llCanApprove(l, x); })) return;
          if(it.length && it.every(llHandled)) llCollapsed[l.id] = true;
        });
        renderLoadingLists();
      });
  });
}

/* ─── РЕНДЕР: ДИСПЕЧЕР ──────────────────────────────────────── */
function renderLoadingLists(){
  var wrap = document.getElementById('mod-loading');
  if(!wrap) return;
  var h;
  if(!llCanEdit()){
    h = llStoreHtml();
  } else {
    h = llWarehouseSideHtml();
  }
  wrap.innerHTML = h;
  /* Формата за извънреден ред живее ИЗВЪН #mod-loading (на body), затова не
     се обновява от реда горе. Помощниците на артикулите (llAddProduct,
     llRemoveProduct, llToggleProducts) викат renderLoadingLists() — без реда
     долу добавеният артикул не се появява в модала. */
  if(llStoreAdd) llStoreAddRender();
}
/* Складовият изглед — трите му състояния на едно място. */
function llWarehouseSideHtml(){
  if(llView === 'edit') return llEditorHtml();
  if(llView === 'view') return llViewHtml();
  return llListHtml();
}
/* ─── ИЗГЛЕД ЗА ОБЕКТА ──────────────────────────────────────── */
/* При обекта се търси по изходящ № (по неговите редове), по склад и по дата.
   Датата се сверява И в двата вида — 23.09.2026 и 2026-09-23 — защото на
   екрана пише първото, а човек често пише второто. */
function llStoreMatches(l, q){
  var t = String(q == null ? '' : q).trim().toLowerCase();
  if(!t) return true;
  if(String(l.warehouse || '').toLowerCase().indexOf(t) >= 0) return true;
  if(String(l.list_date || '').toLowerCase().indexOf(t) >= 0) return true;
  if(String(fmtDate(l.list_date) || '').toLowerCase().indexOf(t) >= 0) return true;
  return llStoreItemsOf(l.id).some(function(i){
    return String(i.purchase_doc || '').toLowerCase().indexOf(t) >= 0;
  });
}
function llSetStoreQuery(v){
  llStoreQuery = String(v == null ? '' : v);
  renderLoadingLists();
  var el = document.getElementById('ll-store-q');
  if(el){
    if(el.focus) el.focus();
    try { var n = el.value.length; el.setSelectionRange(n, n); } catch(e){}
  }
}
function llStoreHtml(){
  return '<div class="pg-title">🚛 Товарни листи от логистични складове</div>'+
    '<div class="pg-sub">Какво е натоварено към обекта.</div>'+
    llStoreBodyHtml();
}
/* Само тялото — без заглавие. Разделено, защото магазинът-изпращач слага
   своето заглавие веднъж, над чиповете. */
function llStoreBodyHtml(){
  var h = '';
  if(!llStoreLists.length){
    var store = (currentUser && currentUser.store_name) || 'вашия обект';
    return h + '<div style="text-align:center;padding:50px 20px;color:#94a3b8;background:#fff;border:1px solid #e2e8f0;border-radius:10px;">'+
      '<div style="font-size:40px;">🚛</div>'+
      '<div style="margin-top:8px;font-size:14px;">Няма товари за '+esc(store)+'.</div>'+
    '</div>';
  }
  /* Полето се показва ВИНАГИ, щом има поне един лист — включително когато
     търсенето е отсяло всичко (правило 11): иначе няма как да се изчисти. */
  h += '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;align-items:center;">'+
    '<input id="ll-store-q" value="'+llAttr(llStoreQuery)+'" placeholder="Търси: изходящ №, склад, дата" autocomplete="off" '+
      'oninput="llSetStoreQuery(this.value)" style="flex:1 1 240px;min-width:180px;border:1px solid #e2e8f0;border-radius:8px;padding:7px 10px;font-size:13px;">'+
    (llStoreQuery ? '<button onclick="llSetStoreQuery(\'\')" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 12px;font-size:12.5px;cursor:pointer;">✕ Изчисти</button>' : '')+
    '</div>';
  h += llStoreWaitBannerHtml();
  var shown = llStoreLists.filter(function(l){ return llStoreMatches(l, llStoreQuery); });
  if(!shown.length){
    return h + '<div style="text-align:center;padding:40px 20px;color:#94a3b8;background:#fff;border:1px solid #e2e8f0;border-radius:10px;">'+
      'Нищо не отговаря на „'+esc(llStoreQuery)+'".</div>';
  }
  shown.forEach(function(l){ h += llStoreCardHtml(l); });
  return h;
}
/* Банерът „📦 N реда от товарни листи … чакат отговор" (08.11.2026, по модела
   на Стока на път). САМО за обекта: глобален профил (офис, контролинг) няма
   свой обект, складът е в складовия изглед. Брои се същото като в известието
   loading_lists_pending (bulletin-notify) и картата при вход: ред на МОЯ
   обект, в лист със status 'sent', без received и без missing — тоест ред с
   бутоните „✅ Получено" / „⛔ Неполучено". Датата — най-ранният sent_at на
   листите с такъв ред. Последствието е реално: llAutoDoneList приключва листа
   само когато всеки ред на всеки обект е обработен. */
function llStoreWaitRows(){
  var mine = (currentUser && currentUser.store_name) || '';
  if(!mine || isGlobal()) return [];
  var sent = {};
  llStoreLists.forEach(function(l){ if(l.status === 'sent') sent[l.id] = l; });
  return llLiveRows(llStoreItems).filter(function(i){
    return sent[i.list_id] && i.store_name === mine && !llHandled(i);
  });
}
function llStoreWaitBannerHtml(){
  if(llCanEdit()) return '';
  var rows = llStoreWaitRows();
  var n = rows.length;
  if(!n) return '';
  var min = null, minRaw = '';
  llStoreLists.forEach(function(l){
    if(l.status !== 'sent' || !l.sent_at) return;
    if(!rows.some(function(i){ return String(i.list_id) === String(l.id); })) return;
    var t = new Date(l.sent_at).getTime();
    if(!isNaN(t) && (min === null || t < min)){ min = t; minRaw = String(l.sent_at); }
  });
  /* Денят — както llFmtStamp го показва в картата на листа („Изпратен:"),
     тоест датата от низа, за да не се разминат банерът и картата. */
  var oldest = /^\d{4}-\d{2}-\d{2}/.test(minRaw) ? minRaw.slice(8, 10) + '.' + minRaw.slice(5, 7) : '';
  var ans = LL_RECV_LABEL + ' или ' + LL_MISS_LABEL;
  return '<div id="ll-wait-note" style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:9px 14px;margin-bottom:12px;font-size:12.5px;color:#92400e;">'+
    '📦 <b>' + n + '</b> ' + (n === 1
      ? 'ред от товарен лист е изпратен към вас и чака отговор' + (oldest ? ' (от ' + oldest + ')' : '') + '. Отбележете го — '
      : 'реда от товарни листи са изпратени към вас и чакат отговор' + (oldest ? ' (най-старият от ' + oldest + ')' : '') + '. Отбележете всеки — ') +
    esc(ans) + '. Дотогава листът не се приключва.</div>';
}
function llToggleCard(id){
  llCollapsed[id] = !llCollapsed[id];
  renderLoadingLists();
}
/* Отмята обектът получател. Глобалните профили също - те покриват обекти без
   собствен акаунт, а иначе такъв палет не може да бъде отметнат от никого. */
function llCanReceive(it){
  if(!currentUser || !it) return false;
  return currentUser.store_name === it.store_name || isGlobal();
}
/* Редът е „обработен", когато обектът се е произнесъл по него — получено ИЛИ
   неполучено. Неотметнатият ред НЕ е трето състояние: той е чакащ. Две от
   местата долу (броячът и „Приключи приемането") питат точно това. */
/* Трето произнасяне (17.11.2026): „🔀 За друг обект" — стоката на реда
   физически е за ДРУГ обект. Не е получена по листа и не е липса; редът е
   обработен, а случаят чака склада да го уреди (wrong_store_done_at). */
function llHandled(it){ return !!(it && (it.received || it.missing || it.wrong_store)); }
function llWrongStore(it){ return !!(it && it.wrong_store); }
function llWrongOpen(it){ return llWrongStore(it) && !it.wrong_store_done_at; }
/* Може ли обектът още да се произнесе по този ред. Едно определение — иначе
   бутоните на реда и гейтът на „Приключи приемането" се разминават и
   бутонът остава сив при нула видими действия. */
function llOpenForStore(it){ return !llHandled(it) && llCanReceive(it); }

/* ══════════════════════════════════════════════════════════
   ИЗВЪНРЕДЕН РЕД ОТ ПОЛУЧАТЕЛЯ (Пакет Г2)

   На рампата пристига палет, който го няма в листа — или в кашона има стока
   над описаната. Дотук обектът нямаше къде да го запише: отмяташе каквото е
   описано и звънеше по телефона. Сега добавя ред САМ, с коментар защо, а
   редът чака одобрение.

   ФАКТЪТ И РАЗРЕШЕНИЕТО СА РАЗЛИЧНИ НЕЩА. Редът се записва с received=true
   веднага: стоката Е получена, това не подлежи на одобрение. Одобрява се
   дали влиза в ДОКУМЕНТИТЕ на листа — броячи, печат, PDF, писмо.

   ЧАКАЩИЯТ РЕД НЕ СПИРА ПРИЕМАНЕТО (решение на Тенчо 13.11.2026, заменя
   гейта от Г2). Обектът приключва листа си, листът се затваря, а редът
   остава „⏳ чака одобрение" — решението идва и след затварянето, а писмото
   при затваряне го маркира и брои. Изключение: ръчното „✅ Приключи" на
   склада (llDoneList) още иска решение преди затваряне — складът е онзи,
   който може сам да реши реда в същата минута.

   КОЙ РЕШАВА: складът-изпращач (акаунтът на самия склад) ИЛИ регионалният
   на обекта-получател, плюс admin. Първото решение е окончателно — PATCH-ът
   носи филтър approval_status=eq.pending, тоест вторият натиснал получава
   „вече е решено" вместо да презапише чуждото решение.

   НЕ Е НАПРАВЕНО НАРОЧНО: напомняне за pending ред, който стои повече от
   24 часа. Темата loading_lists_pending в bulletin-notify гледа само
   НЕОТМЕТНАТИТЕ редове и не знае нищо за одобренията; това е отделно
   решение, не пропуск. */

/* Състоянието на реда — едно определение за всички места. */
function llRowRejected(it){ return !!it && it.approval_status === 'rejected'; }
function llRowPending(it){ return !!it && it.approval_status === 'pending'; }
/* Отхвърленият ред НЕ СЪЩЕСТВУВА за листа: не се брои, не се печата, не влиза
   в PDF-а и в писмото. Остава видим на екрана, зачертан, за да се знае какво
   е било поискано и отказано — изтриването му би изтрило и обяснението. */
function llRowCounts(it){ return !llRowRejected(it); }
function llLiveRows(items){ return (items || []).filter(llRowCounts); }
/* Имената на обектите за колоната „Обекти" в списъка (искане на Теодор,
   06.11.2026). СЪЩИЯТ набор като llCounts() — llLiveRows — иначе броят в
   отворения лист и имената в списъка се разминават. Ред на първа поява по
   position, всеки обект веднъж. */
function llStoreNames(items){
  var seen = {}, out = [];
  llLiveRows(items).slice().sort(llByPosition).forEach(function(it){
    if(it.store_name && !seen[it.store_name]){ seen[it.store_name] = 1; out.push(it.store_name); }
  });
  return out;
}
/* До 3 имена, над 3 — първите 3 + „ +N"; пълният списък в title. Празна
   чернова → „—". Имената идват от базата — през esc()/escAttr(). */
function llStoreNamesCell(items){
  var n = llStoreNames(items);
  if(!n.length) return '<td class="ll-stores" style="padding:7px 10px;color:#94a3b8;">—</td>';
  var shown = n.slice(0, 3).map(function(s){ return esc(s); }).join(', ');
  if(n.length > 3) shown += ' <span style="color:#64748b;font-weight:600;">+'+(n.length - 3)+'</span>';
  return '<td class="ll-stores" title="'+escAttr(n.join(', '))+'" style="padding:7px 10px;text-align:left;">'+shown+'</td>';
}

/* text[] от PostgREST идва като масив. currentUser обаче минава през
   auth-login и в по-стари сесии е носил Postgres литерала {"А","Б"} като
   низ — затова и двете форми. */
function llParseStores(v){
  if(Array.isArray(v)) return v;
  if(typeof v === 'string' && v.length > 2){
    return v.replace(/^\{|\}$/g, '').split(',').map(function(s){
      return s.trim().replace(/^"|"$/g, '');
    }).filter(function(s){ return !!s; });
  }
  return [];
}
/* Обектите, които ТОЗИ човек покрива като регионален. Чете се ПРАВО от
   currentUser.assigned_stores, не през assignedStores(): онази функция връща
   [собствения обект] за всеки, който не е admin/accounting/logistics. Днес
   всичките шестима регионални са accounting или admin, тоест двете съвпадат —
   но направи ли се регионален с роля manager, assignedStores() мълчаливо би
   му дало собствения обект: щеше да одобрява за обекта, в който седи, и да не
   може за своя регион. */
function llMyRegionStores(){
  if(!currentUser || !currentUser.is_regional) return [];
  return llParseStores(currentUser.assigned_stores);
}
/* Складът-изпращач, регионалният на обекта-получател или admin. Ролята
   „logistics" сама по себе си НЕ одобрява: тя пише листи за кой да е склад,
   а решението е на изпращача или на регионалния. */
function llCanApprove(list, row){
  if(!currentUser || !list || !row) return false;
  if(currentUser.role === 'admin') return true;
  var wh = list.warehouse || '';
  if(wh && currentUser.store_name === wh) return true;
  return llMyRegionStores().indexOf(row.store_name) >= 0;
}
/* Маркерът на реда — един за картата на обекта и за прегледа на склада. */
function llApprovalBadge(it){
  if(!it || !it.added_by_store) return '';
  if(llRowPending(it)){
    return '<span data-ll-appr="pending" title="Добавен от обекта — чака одобрение" style="background:#fffbeb;color:#92400e;border:1px solid #fde68a;border-radius:20px;padding:1px 7px;font-size:10px;font-weight:700;white-space:nowrap;">⏳ чака одобрение</span>';
  }
  if(llRowRejected(it)){
    return '<span data-ll-appr="rejected" title="Отхвърлен — не влиза в документите на листа" style="background:#f1f5f9;color:#64748b;border:1px solid #e2e8f0;border-radius:20px;padding:1px 7px;font-size:10px;font-weight:700;white-space:nowrap;">⛔ отхвърлен</span>';
  }
  return '<span data-ll-appr="approved" title="Добавен от обекта и одобрен" style="background:#f0fdf4;color:#16a34a;border:1px solid #bbf7d0;border-radius:20px;padding:1px 7px;font-size:10px;font-weight:700;white-space:nowrap;">➕ добавен от обекта</span>';
}
/* Решението с кой и кога — под маркера, на едно място. */
function llApprovalNote(it){
  if(!it || !it.added_by_store || llRowPending(it)) return '';
  var who = it.approval_by || '—';
  return '<div style="font-size:10px;color:#64748b;margin-top:2px;">'+
    (llRowRejected(it) ? 'отхвърлил: ' : 'одобрил: ')+esc(who)+
    (it.approval_at ? ' · '+llFmtStamp(it.approval_at) : '')+
    (it.approval_comment ? ' · '+esc(it.approval_comment) : '')+'</div>';
}

/* ─── ДОБАВЯНЕ ОТ ОБЕКТА ─────────────────────────────────────
   Формата за артикули е СЪЩАТА като в редактора на склада (Пакет В1):
   сканиране, автодопълване, проверка на дублирани кодове. За да се ползва без
   копие, новият ред временно живее в llDraft — помощниците там работят върху
   llDraft.units[i]. Предишната чернова се пази и се връща при затваряне. */
var llStoreAdd = null;   /* {listId, store, savedDraft, savedView} */

function llStoreAddOpen(listId){
  var l = llStoreLists.find(function(x){ return String(x.id) === String(listId); });
  if(!l){ toast('Товарният лист не е намерен','#dc2626'); return; }
  if(l.status !== 'sent'){ toast('Листът вече е приключен','#d97706'); return; }
  var mine = llStoreItemsOf(listId);
  var store = (currentUser && currentUser.store_name) || '';
  /* Глобален профил вижда няколко обекта в един лист — тогава обектът се
     взима от редовете на картата, а не от собствения му store_name. При
     повече от един обект в картата не е ясно за кого е редът и не се гадае. */
  var seen = {};
  mine.forEach(function(i){ seen[i.store_name || ''] = 1; });
  var keys = Object.keys(seen);
  if(keys.length === 1) store = keys[0];
  else if(keys.length > 1 && keys.indexOf(store) < 0){
    toast('Картата е за няколко обекта — не е ясно за кой е редът','#dc2626');
    return;
  }
  if(!store){ toast('Не е ясно за кой обект е редът','#dc2626'); return; }

  llStoreAdd = { listId: listId, store: store, savedDraft: llDraft, savedView: llView };
  llDraft = { list_date: l.list_date, executed_by: '', comment: '', _storeAdd: true, units: [
    Object.assign(llBlankUnit(), { store_name: store, store_comment: '', _prodOpen: true })
  ] };
  llStoreAddRender();
}
function llStoreAddClose(){
  if(!llStoreAdd) return;
  llDraft = llStoreAdd.savedDraft;
  llView = llStoreAdd.savedView || llView;
  llStoreAdd = null;
  llScanClose();
  var m = document.getElementById('ll-add-modal');
  if(m && m.parentNode) m.parentNode.removeChild(m);
}
function llStoreAddRender(){
  if(!llStoreAdd || !llDraft || !llDraft.units[0]) return;
  var it = llDraft.units[0];
  var m = document.getElementById('ll-add-modal');
  if(!m){
    m = document.createElement('div');
    m.id = 'll-add-modal';
    m.style.cssText = 'position:fixed;inset:0;z-index:380;background:rgba(15,23,42,.6);display:flex;align-items:flex-start;justify-content:center;padding:14px;overflow-y:auto;';
    document.body.appendChild(m);
  }
  m.innerHTML =
    '<div style="width:100%;max-width:640px;background:#fff;border-radius:12px;padding:14px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">'+
        '<div style="font-size:15px;font-weight:700;">➕ Извънреден ред · '+esc(llStoreAdd.store)+'</div>'+
        '<button onclick="llStoreAddClose()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 13px;font-size:13px;cursor:pointer;">✕</button>'+
      '</div>'+
      '<div style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:8px;padding:8px 10px;font-size:12px;margin-bottom:10px;">'+
        'Редът се записва като ПОЛУЧЕН веднага, но влиза в документите на листа чак след одобрение от склада или от регионалния мениджър.</div>'+
      '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px;">'+
        '<select id="ll-add-kind" onchange="llStoreAddField(\'kind\',this.value)" style="border:1px solid #cbd5e1;border-radius:6px;padding:7px 8px;font-size:13px;">'+
          LL_KINDS.map(function(k){ return '<option value="'+k[0]+'"'+(it.kind===k[0]?' selected':'')+'>'+k[1]+'</option>'; }).join('')+
        '</select>'+
        '<input id="ll-add-doc" value="'+llAttr((it.docs || [])[0])+'" placeholder="Изходящ № (по желание)" '+
          'oninput="llStoreAddField(\'purchase_doc\',this.value)" style="flex:1 1 180px;border:1px solid #cbd5e1;border-radius:6px;padding:7px 8px;font-size:13px;font-family:DM Mono,monospace;">'+
      '</div>'+
      /* esc('') връща „—" — за textarea трябва ПРАЗНО, иначе полето тръгва с тире. */
      '<textarea id="ll-add-comment" placeholder="Какво и защо — задължително (напр. „дойде палет с плочки, който не е описан“)" '+
        'oninput="llStoreAddField(\'store_comment\',this.value)" style="width:100%;box-sizing:border-box;min-height:64px;border:1px solid #cbd5e1;border-radius:6px;padding:8px;font-size:13px;margin-bottom:8px;">'+(it.store_comment ? esc(it.store_comment) : '')+'</textarea>'+
      /* СЪЩИЯТ блок като в редактора на склада — сканиране, автодопълване, проверки. */
      llProductsBlockHtml(it, 0)+
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">'+
        '<button onclick="llStoreAddClose()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:8px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
        '<button id="ll-add-submit" onclick="llStoreAddSubmit()" style="border:none;background:#16a34a;color:#fff;border-radius:8px;padding:8px 18px;font-size:13px;font-weight:600;cursor:pointer;">➕ Добави реда</button>'+
      '</div>'+
    '</div>';
}
function llStoreAddField(field, val){
  if(!llStoreAdd || !llDraft || !llDraft.units[0]) return;
  /* Извънредният ред е с един изходящ № — единицата го държи като docs[0]. */
  if(field === 'purchase_doc'){ llDraft.units[0].docs = String(val || '').trim() ? [String(val).trim()] : []; return; }
  llDraft.units[0][field] = (val === '') ? (field === 'kind' ? 'pallet' : '') : val;
}
function llStoreAddSubmit(){
  if(!llStoreAdd || !llDraft || !llDraft.units[0]) return Promise.resolve(false);
  var it = llDraft.units[0];
  var comment = String(it.store_comment || '').trim();
  if(!comment){
    /* Без обяснение редът е безполезен: одобряващият няма по какво да реши. */
    toast('Опиши какво и защо — коментарът е задължителен','#dc2626');
    var c = document.getElementById('ll-add-comment');
    if(c && c.focus) c.focus();
    return Promise.resolve(false);
  }
  var listId = llStoreAdd.listId, store = llStoreAdd.store;
  var products = (it.products || []).slice();
  var kind = it.kind || 'pallet';
  var doc = String((it.docs || [])[0] || '').trim();
  var at = new Date().toISOString(), by = llActor();
  /* Позицията е след последния ред на ЦЕЛИЯ лист, не на моите: обектът вижда
     само своите редове, а position е уникална в рамките на листа. */
  return sbGet('loading_list_items','list_id=eq.'+listId+'&select=position&order=position.desc&limit=1').then(function(rows){
    var last = (Array.isArray(rows) && rows.length) ? (Number(rows[0].position) || 0) : 0;
    return sbPostReturn('loading_list_items', {
      list_id: listId, position: last + 1,
      kind: kind,
      /* Без номер: „палет 3 от 5" е обещание на СКЛАДА за курса и добавен
         отвън ред не бива да го разваля. */
      pallet_no: null, pallet_total: null,
      purchase_doc: doc || null, clears_doc: null,
      store_name: store, warehouse_comment: null,
      store_comment: comment, partial: false,
      /* Стоката Е получена — това е факт, не искане. */
      received: true, received_by: by, received_at: at,
      missing: false,
      added_by_store: true, approval_status: 'pending'
    });
  }).then(function(res){
    if(!res.ok || !res.row || !res.row.id){
      toast('Редът НЕ беше добавен: '+sbErrMsg(res),'#dc2626');
      return false;
    }
    var newId = res.row.id;
    return llWriteStoreRowProducts(newId, products).then(function(){
      llStoreAddClose();
      toast('➕ Редът е добавен и чака одобрение');
      /* Известието е СЛЕД записа: провалът му не отменя реда. */
      llNotifyRowAdded(listId, store, kind, doc, comment, products);
      loadLoadingLists();
      return true;
    });
  });
}
/* Артикулите на НОВИЯ ред. НЕ през llWriteProducts: той съпоставя редовете на
   листа по position спрямо llDraft.units и с една-единствена чернова би
   закачил артикулите за ПЪРВИЯ ред на листа, не за новия. */
function llWriteStoreRowProducts(itemId, products){
  if(!products || !products.length) return Promise.resolve(true);
  var rows = products.map(function(pr, j){
    return { item_id: itemId, position: j + 1, sap_code: pr.sap_code,
             product_name: pr.product_name, unit: pr.unit || null, qty: pr.qty,
             cartons: (pr.cartons === null || pr.cartons === undefined || pr.cartons === '') ? null : pr.cartons };
  });
  return sbPost('loading_list_products', rows).then(function(res){
    if(!res.ok){
      /* Редът е записан, артикулите не са — казва се на глас, вместо да
         изглежда като палет без съдържание. */
      llDocFailures[itemId] = true;
      console.error('llWriteStoreRowProducts', res.error);
      toast('⚠️ Редът е добавен, но артикулите НЕ бяха записани: '+sbErrMsg(res),'#dc2626');
      return false;
    }
    return true;
  });
}

/* ─── РЕШЕНИЕТО ──────────────────────────────────────────────
   PATCH с филтър approval_status=eq.pending и Prefer: count=exact.
   PostgREST връща броя засегнати редове в Content-Range, тоест нула значи
   „някой вече е решил". Обикновеният sbPatch не върши работа тук: той праща
   return=minimal без count и не може да различи „нула засегнати" от успех —
   вторият натиснал би видял „одобрено" за ред, който е отхвърлен.
   НЕ се ползва return=representation (виж бележката при sbDelete в
   shared.js): то иска SELECT право върху всяка върната колона. */
function llPatchIfPending(itemId, body){
  return llPatchItemWhere(itemId, '&approval_status=eq.pending', body);
}
/* Същото с произволно условие — „🔀 За друг обект" ползва за отмяната
   (само докато складът не е уредил) и за „✅ Уредено" (само веднъж). */
function llPatchItemWhere(itemId, extra, body){
  var url = API + '/loading_list_items?id=eq.' + encodeURIComponent(itemId) + (extra || '');
  return fetch(url, {
    method: 'PATCH',
    headers: Object.assign({}, H, { 'Prefer': 'return=minimal,count=exact' }),
    body: JSON.stringify(body)
  }).then(function(r){
    if(!r.ok) return { ok:false, rows:0, error:'HTTP ' + r.status };
    /* count:null значи „не можах да разбера" (отрязан хедър) — тогава се
       приема, че е минало, вместо да се измисля нула. */
    var n = sbCountFromRange(r);
    return { ok:true, rows: (n === null ? 1 : n) };
  }).catch(function(e){ return { ok:false, rows:0, error:String((e && e.message) || e) }; });
}
function llApproveBtnsHtml(list, row){
  if(!llCanApprove(list, row) || !llRowPending(row)) return '';
  /* Коментарът е ПОЛЕ, не prompt(): prompt блокира страницата, а в jsdom
     изобщо го няма. Същият модел като „Неполучен целия палет" в Пакет А. */
  return '<div data-ll-approve="'+escAttr(row.id)+'" style="margin-top:4px;display:flex;flex-wrap:wrap;gap:5px;align-items:center;">'+
    '<input id="ll-apr-'+escAttr(row.id)+'" placeholder="коментар (задължителен при отхвърляне)" style="flex:1 1 170px;min-width:140px;border:1px solid #e2e8f0;border-radius:5px;padding:3px 7px;font-size:11.5px;">'+
    '<button data-l="'+escAttr(list.id)+'" data-i="'+escAttr(row.id)+'" onclick="llDecideRow(this.dataset.l,this.dataset.i,1)" style="border:1px solid #bbf7d0;background:#f0fdf4;color:#16a34a;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">✅ Одобри</button>'+
    '<button data-l="'+escAttr(list.id)+'" data-i="'+escAttr(row.id)+'" onclick="llDecideRow(this.dataset.l,this.dataset.i,0)" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">⛔ Отхвърли</button>'+
    '</div>';
}
/* ЕДНО място за решението — прегледът на склада и картата на обекта го викат
   еднакво. Две копия щяха да се разминат по това кой какво записва. */
function llDecideRow(listId, itemId, approve){
  var list = llLists.find(function(x){ return String(x.id) === String(listId); }) ||
             llStoreLists.find(function(x){ return String(x.id) === String(listId); });
  var row = llItems.concat(llStoreItems).find(function(x){ return String(x.id) === String(itemId); });
  if(!list || !row) return Promise.resolve(false);
  if(!llCanApprove(list, row)){ toast('Нямаш права да решаваш по този ред','#dc2626'); return Promise.resolve(false); }
  if(!llRowPending(row)){ toast('Редът вече е решен','#d97706'); return Promise.resolve(false); }
  var inp = document.getElementById('ll-apr-' + itemId);
  var comment = inp ? String(inp.value == null ? '' : inp.value).trim() : '';
  if(!approve && !comment){
    /* Отхвърляне без причина е безполезно за обекта — стоката вече е при него
       и той трябва да знае какво да я прави. */
    toast('Отхвърлянето иска коментар','#d97706');
    if(inp && inp.focus) inp.focus();
    return Promise.resolve(false);
  }
  return llPatchIfPending(itemId, {
    approval_status: approve ? 'approved' : 'rejected',
    approval_by: llActor(),
    approval_at: new Date().toISOString(),
    approval_comment: comment || null
  }).then(function(res){
    if(!res.ok){ toast('Решението НЕ беше записано: '+(res.error || ''),'#dc2626'); return false; }
    if(!res.rows){
      toast('Редът вече е решен от някой друг','#d97706');
      loadLoadingLists();
      return false;
    }
    toast(approve ? '✅ Редът е одобрен' : '⛔ Редът е отхвърлен', approve ? undefined : '#dc2626');
    llNotifyRowDecided(list, row, approve, comment);
    /* Чакащият ред вече НЕ пречи на затварянето (13.11.2026) — решението
       обикновено идва по затворен лист и тук не гледаме статуса му. Проверката
       остава: отхвърленият ред излиза от сметката и статусът се преизчислява. */
    return llAutoDoneList(listId).then(function(){
      loadLoadingLists();
      return true;
    });
  });
}

/* ─── ИЗВЕСТИЯ ПО ИЗВЪНРЕДНИЯ РЕД ───────────────────────────
   Push-ът отива САМО до склада: регионалните седят в „Централен офис" и push
   по обект там би отишъл до целия централен офис. До тях — имейл. */
function llRegionalEmails(store){
  if(!store) return Promise.resolve([]);
  return sbGet('users','active=eq.true&is_regional=eq.true&select=email,assigned_stores').then(function(rows){
    var out = [];
    (Array.isArray(rows) ? rows : []).forEach(function(u){
      if(!u.email) return;
      if(llParseStores(u.assigned_stores).indexOf(store) < 0) return;
      if(out.indexOf(u.email) < 0) out.push(u.email);
    });
    return out;
  }).catch(function(){ return []; });
}
function llAddedRowHtmlFor(list, store, kind, doc, comment, products){
  var body = '<h2 style="color:#92400e;margin:0 0 4px;font-size:19px;">➕ Извънреден ред от обекта</h2>'+
    '<p style="color:#64748b;font-size:13px;margin:0 0 16px;"><b>'+esc(store)+
      '</b> е добавил ред към товарния лист и той <b>чака одобрение</b>.</p>'+
    llMailMeta(list);
  body += '<table style="width:100%;border-collapse:collapse;"><tr>'+
    '<th '+LL_MAIL_TH+'>Товарна единица</th><th '+LL_MAIL_TH+'>Изходящ №</th>'+
    '<th '+LL_MAIL_TH+'>Обект</th><th '+LL_MAIL_TH+'>Обяснение на обекта</th></tr>'+
    '<tr>'+
    '<td '+LL_MAIL_TD+'><b>'+esc((LL_KINDS.find(function(k){ return k[0] === kind; }) || [null,kind])[1])+'</b></td>'+
    '<td '+LL_MAIL_TD+'>'+(doc ? esc(doc) : 'без')+'</td>'+
    '<td '+LL_MAIL_TD+'>'+esc(store)+'</td>'+
    '<td '+LL_MAIL_TD+'>'+esc(comment)+'</td></tr>';
  if((products || []).length){
    body += '<tr><td colspan="4" style="padding:3px 7px 7px 18px;font-size:11px;color:#64748b;border:1px solid #e2e8f0;border-top:none;line-height:1.5;">'+
      products.map(function(p){
        return esc(p.sap_code)+' · '+esc(p.product_name)+' — '+llFmtQty(p.qty)+' '+esc(p.unit || '')+
          (p.cartons != null && p.cartons !== '' ? ' ('+esc(String(p.cartons))+' каш.)' : '');
      }).join('<br>')+'</td></tr>';
  }
  body += '</table>'+llMailBtn();
  return emailWrap(body, 'Товарен лист · ТеМАХ Вътрешна платформа');
}
function llNotifyRowAdded(listId, store, kind, doc, comment, products){
  var list = llStoreLists.find(function(x){ return String(x.id) === String(listId); }) ||
             llLists.find(function(x){ return String(x.id) === String(listId); });
  if(!list) return Promise.resolve(null);
  var wh = list.warehouse || '';
  var dateTxt = fmtDate(list.list_date);
  var title = '➕ Извънреден ред от ' + store;
  var msg = 'Товарен лист ' + dateTxt + ' · чака одобрение.';
  var subject = 'Извънреден ред от ' + store + ' · товарен лист ' + dateTxt;
  return Promise.all([llStoreEmails([wh]), llRegionalEmails(store)]).then(function(r){
    var to = (r[0][wh] || []).slice();
    r[1].forEach(function(e){ if(to.indexOf(e) < 0) to.push(e); });
    return Promise.all([
      llPushTo(wh, title, msg),
      llMailTo(to, subject, function(){
        return llAddedRowHtmlFor(list, store, kind, doc, comment, products);
      })
    ]);
  }).then(function(r){
    if(!r[0].ok && !r[1].ok){
      console.error('llNotifyRowAdded: известието не тръгна', wh, store, r);
      toast('⚠️ Редът е добавен, но известието до ' + (wh || 'склада') + ' не тръгна', '#d97706');
    }
    return { push: r[0], mail: r[1] };
  }).catch(function(err){
    console.error('llNotifyRowAdded: грешка', err);
    return null;
  });
}
function llNotifyRowDecided(list, row, approve, comment){
  if(!list || !row) return Promise.resolve(null);
  var store = row.store_name || '';
  var dateTxt = fmtDate(list.list_date);
  var title = approve ? '✅ Извънредният ред е одобрен' : '⛔ Извънредният ред е отхвърлен';
  var msg = 'Товарен лист ' + dateTxt + ' · ' + (list.warehouse || '') +
    (comment ? ' · ' + comment : '');
  var subject = (approve ? 'Одобрен извънреден ред · ' : 'Отхвърлен извънреден ред · ') + dateTxt;
  return llStoreEmails([store]).then(function(byStore){
    return Promise.all([
      llPushTo(store, title, msg),
      llMailTo(byStore[store] || [], subject, function(){
        var body = '<h2 style="color:'+(approve?'#16a34a':'#b91c1c')+';margin:0 0 4px;font-size:19px;">'+
            (approve ? '✅ Извънредният ред е одобрен' : '⛔ Извънредният ред е отхвърлен')+'</h2>'+
          '<p style="color:#64748b;font-size:13px;margin:0 0 16px;">Решил: <b>'+esc(llActor())+'</b>'+
            (comment ? ' · '+esc(comment) : '')+'</p>'+
          llMailMeta(list)+
          '<div style="background:#f8fafc;border-radius:6px;padding:8px 12px;font-size:12.5px;">'+
            esc(llKindLabel(row))+' · '+(row.purchase_doc ? esc(row.purchase_doc) : 'без документ')+
            ' · '+esc(row.store_comment || '—')+'</div>'+
          (approve ? '' : '<p style="color:#b91c1c;font-size:12.5px;">Редът НЕ влиза в документите на листа. Стоката остава при обекта — уточни какво да се прави с нея.</p>')+
          llMailBtn();
        return emailWrap(body, 'Товарен лист · ТеМАХ Вътрешна платформа');
      })
    ]);
  }).then(function(r){
    if(!r[0].ok && !r[1].ok){
      console.error('llNotifyRowDecided: известието не тръгна', store, r);
    }
    return { push: r[0], mail: r[1] };
  }).catch(function(err){
    console.error('llNotifyRowDecided: грешка', err);
    return null;
  });
}

function llStoreCardHtml(l){
  var items = llStoreItemsOf(l.id).slice().sort(llByStorePallet);
  if(!items.length) return '';
  /* Отхвърленият ред се ПОКАЗВА (зачертан), но не се брои и не пречи на
     приключването — за листа той не съществува. */
  var live = llLiveRows(items);
  var got  = live.filter(function(i){ return i.received; }).length;
  var miss = live.filter(function(i){ return i.missing; }).length;
  var open = !llCollapsed[l.id];
  var canAny = live.some(llOpenForStore);
  /* Гейтът на „Приключи приемането": нито един ред без произнасяне. */
  var pending = live.filter(function(i){ return !llHandled(i); }).length;
  /* Ред, който чака одобрение, НЕ спира приемането (решение на Тенчо
     13.11.2026, заменя гейта от Пакет Г2). Той е received:true, тоест вече е
     отметнат; складът / регионалният / admin решават по него и след
     затварянето — значката „⏳ N чака одобрение" остава и на затворен лист.
     Повод: 12 такива реда (13.10–29.10) никой не беше решил, а изцяло
     приетите листове висяха „изпратени" от седмици. */
  var aprPending = items.filter(llRowPending).length;
  var wrongWait = live.filter(llWrongOpen).length;
  var wrongAll = live.filter(llWrongStore).length;
  var allDone = pending === 0;
  var gateTitle = 'Отметни всеки ред като получен, неполучен или за друг обект';
  var canAdd = l.status === 'sent' && items.some(llCanReceive);
  /* Обектът на картата — за печата. При глобален профил в един лист може да
     има няколко обекта; тогава филтър няма и се печата целият лист. */
  var seenS = {}, onlyStore = '';
  items.forEach(function(i){ seenS[i.store_name || ''] = 1; });
  var sKeys = Object.keys(seenS);
  if(sKeys.length === 1) onlyStore = sKeys[0];

  /* Три състояния на картата: чака (синьо), приета изцяло (зелено), приета
     с липси (червено). Липсата не бива да изглежда като приключено наред. */
  var edge = !allDone ? ['#e2e8f0','#2563eb','#eff6ff','#1e40af']
           : (miss    ? ['#fecaca','#dc2626','#fef2f2','#dc2626']
           /* Ред „за друг обект" без липси — не е „приета изцяло" (листът е partial). */
           : (wrongAll ? ['#ddd6fe','#6d28d9','#f5f3ff','#6d28d9']
                      : ['#bbf7d0','#16a34a','#f0fdf4','#16a34a']));
  var h = '<div id="ll-card-'+l.id+'" style="background:#fff;border:1px solid '+edge[0]+';border-left:4px solid '+edge[1]+';border-radius:10px;padding:12px;margin-bottom:10px;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">'+
      '<div style="font-size:13.5px;font-weight:700;">🚛 '+esc(l.warehouse||'')+' · '+fmtDate(l.list_date)+
        ' <span style="background:'+edge[2]+';color:'+edge[3]+';padding:2px 8px;border-radius:20px;font-size:10.5px;">получени '+got+' · неполучени '+miss+(wrongAll?' · за друг обект '+wrongAll:'')+' / '+live.length+'</span> '+
        (aprPending ? ' <span data-ll-apr-wait="'+aprPending+'" style="background:#fffbeb;color:#92400e;border:1px solid #fde68a;padding:2px 8px;border-radius:20px;font-size:10.5px;font-weight:700;">⏳ '+aprPending+' чака одобрение</span> ' : '')+
        llWrongCountBadge(wrongWait)+
        llStatusBadge(l.status)+'</div>'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">'+
        (open && canAny ? '<button data-id="'+l.id+'" onclick="llMarkAllReceived(this.dataset.id)" style="border:none;background:#16a34a;color:#fff;border-radius:8px;padding:6px 13px;font-size:12px;font-weight:600;cursor:pointer;">✅ Всичко получено</button>' : '')+
        /* Основният поток на приемането — НЕ е зад loading_scan. */
        (open && l.status === 'sent'
          ? '<button data-id="'+l.id+'" onclick="llPalletScanOpen(this.dataset.id)" title="Сканирай QR кода на етикета на всеки палет" style="border:none;background:#0f172a;color:#fff;border-radius:8px;padding:6px 13px;font-size:12px;font-weight:600;cursor:pointer;">📷 Сканирай палети</button>'
          : '')+
        /* Приемането се приключва ЯВНО от обекта. Дотук листът се затваряше
           сам, чак когато всеки ред на всеки обект е получен — с липси този
           момент просто не настъпваше и листът висеше „изпратен" завинаги. */
        (open && canAdd ? '<button data-id="'+l.id+'" onclick="llStoreAddOpen(this.dataset.id)" title="Дошло е нещо, което не е в листа" style="border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:8px;padding:6px 13px;font-size:12px;font-weight:600;cursor:pointer;">➕ Добави ред</button>' : '')+
        (open && l.status === 'sent'
          ? '<button data-id="'+l.id+'"'+(allDone?'':' disabled title="'+escAttr(gateTitle)+'"')+
            ' onclick="llFinishReceiving(this.dataset.id)" style="border:none;background:'+(allDone?'#0f172a':'#e2e8f0')+';color:'+(allDone?'#fff':'#94a3b8')+';border-radius:8px;padding:6px 13px;font-size:12px;font-weight:600;cursor:'+(allDone?'pointer':'not-allowed')+';">🏁 Приключи приемането</button>'
          : '')+
        '<button data-id="'+l.id+'" data-s="'+escAttr(onlyStore)+'" onclick="llPrint(this.dataset.id,this.dataset.s)" title="Печат само на моята част от листа" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:8px;padding:6px 13px;font-size:12px;font-weight:600;cursor:pointer;">🖨 Печат</button>'+
        '<button data-id="'+l.id+'" data-s="'+escAttr(onlyStore)+'" onclick="llDownloadPdf(this.dataset.id,this.dataset.s)" title="Сваля моята част като PDF" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:8px;padding:6px 13px;font-size:12px;font-weight:600;cursor:pointer;">⬇ PDF</button>'+
        '<button data-id="'+l.id+'" onclick="llToggleCard(this.dataset.id)" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:6px 13px;font-size:12px;cursor:pointer;">'+(open?'▲ Свий':'▼ Разгъни')+'</button>'+
      '</div>'+
    '</div>';
  h += llTruckBannerHtml(l);
  if(l.comment) h += '<div style="font-size:11.5px;color:#374151;background:#f8fafc;border-radius:6px;padding:5px 8px;margin-top:8px;">💬 '+esc(l.comment)+'</div>';
  if(!open) return h + '</div>';

  var palStatus = llPalletStatusText(l.id);
  if(palStatus) h += '<div data-ll-pal-status="1" style="margin-top:10px;font-size:12.5px;font-weight:600;color:#334155;">'+esc(palStatus)+'</div>';
  h += '<div style="overflow-x:auto;margin-top:10px;"><table class="ll-tbl" style="width:100%;border-collapse:collapse;font-size:12px;min-width:760px;"><thead><tr style="background:#f8fafc;">';
  ['Товарна единица','Стокова №','Коментар склад','Моят коментар','Получено'].forEach(function(c){
    h += '<th'+(c==='Получено'?' class="ll-act"':'')+' style="text-align:left;padding:6px 9px;font-size:10px;font-weight:700;text-transform:uppercase;color:#64748b;border-bottom:1px solid #e2e8f0;white-space:nowrap;">'+c+'</th>';
  });
  h += '</tr></thead><tbody>';
  /* Палетът е една физическа единица с няколко документа — показва се като
     заглавен ред с бутон „целия палет", а документите под него. Иначе човекът
     на рампата вижда четири отделни „палет 2 от 5" и не разбира, че е един. */
  var share = llDocShare(items);
  var trfTops = llTrfTopMap(items);
  llPalletGroups(items).forEach(function(g){
    var multi = g.rows.length > 1;
    /* Заглавен ред при ВСЕКИ номериран палет („палет 2 от 5"), не само при
       няколко документа — така „N от M" се чете на едно място и редът с
       документа под него е само „↳". Копчетата за целия палет остават само
       при няколко документа: при един те са същите като на реда. */
    var headed = llIsNumbered(g.kind) && g.pallet_no != null;
    var unnum = llIsUnnumberedUnit(g.rows[0]);
    /* Единица без номер (насип…): същият заглавен ред, без „N от M", без
       „1 документ" и без копчета — стои само за да е ясно, КОЯ товарна
       единица е редът под него. */
    if(unnum){
      h += '<tr data-pallet-group="1" data-pallet-single="1" data-ll-unit-head="1" data-ll-unnumbered="1" style="background:#f8fafc;border-bottom:1px solid #e2e8f0;">'+
        '<td colspan="5" style="padding:6px 9px;font-weight:700;font-size:11.5px;'+llStoreStripe(g.store_name)+'">'+
          esc(llGroupHeading(g.rows, share))+'</td></tr>';
    }
    if(headed && !multi){
      h += '<tr data-pallet-group="1" data-pallet-single="1" data-ll-unit-head="1"'+llHlAttrs(l.id, g)+' style="'+llHeadBg(l.id, g)+'border-bottom:1px solid #e2e8f0;">'+
        '<td colspan="5" style="padding:6px 9px;font-weight:700;font-size:11.5px;'+llStoreStripe(g.store_name)+'">'+
          esc(llGroupHeading(g.rows, share))+' · 1 документ</td></tr>';
    }
    if(multi){
      var gGot  = g.rows.filter(function(r){ return r.received; }).length;
      var gMiss = g.rows.filter(function(r){ return r.missing; }).length;
      var gWrong = g.rows.filter(llWrongStore).length;
      var gCan  = g.rows.some(llOpenForStore);
      h += '<tr data-pallet-group="1" data-ll-unit-head="1"'+llHlAttrs(l.id, g)+' style="'+llHeadBg(l.id, g)+'border-bottom:1px solid #e2e8f0;">'+
        '<td colspan="4" style="padding:6px 9px;font-weight:700;font-size:11.5px;'+llStoreStripe(g.store_name)+'">'+
          esc(llGroupHeading(g.rows, share))+' · '+llTrfDocCountText(g.rows)+' · получени '+gGot+
          (gMiss?' · неполучени '+gMiss:'')+(gWrong?' · за друг обект '+gWrong:'')+'/'+g.rows.length+
          (g.rows.some(function(r){ return r.partial; })?' '+llPartialBadge():'')+
          /* Коментарът на ЦЕЛИЯ палет. Стои тук, а не в prompt(): обяснението
             какво липсва се пише веднъж и се записва във всеки ред на палета,
             а полето остава на екрана, докато човекът го дописва. */
          (gCan?'<div style="margin-top:5px;font-weight:400;"><input id="ll-pc-'+l.id+'-'+g.kind+'-'+g.pallet_no+'" placeholder="какво липсва — задължително за „'+esc(llUnitText(g.kind).miss)+'“" style="width:100%;max-width:420px;border:1px solid #e2e8f0;border-radius:5px;padding:3px 7px;font-size:11.5px;"></div>':'')+
        '</td>'+
        '<td class="ll-act" style="padding:6px 9px;white-space:nowrap;">'+(gCan
          ? '<button data-id="'+l.id+'" data-p="'+g.pallet_no+'" data-k="'+escAttr(g.kind)+'" onclick="llMarkPalletReceived(this.dataset.id,this.dataset.p,this.dataset.k)" style="border:1px solid #bbf7d0;background:#f0fdf4;color:#16a34a;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">✅ '+esc(llUnitText(g.kind).all)+'</button>'+
            ' <button data-id="'+l.id+'" data-p="'+g.pallet_no+'" data-k="'+escAttr(g.kind)+'" onclick="llMarkPalletMissing(this.dataset.id,this.dataset.p,this.dataset.k)" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">⛔ '+esc(llUnitText(g.kind).miss)+'</button>'
          : '')+
          /* Разлика по ЦЕЛИЯ палет само докато е недокоснат: започне ли да се
             отмята по редове, въпросът вече е за конкретния ред. */
          (gGot===0 && gMiss===0 && gCan ? llDiffBtn(g.rows[0].id) : '')+'</td></tr>';
    }
    g.rows.forEach(function(it){
    var failed = !!llDocFailures[it.id];
    /* Три фона, защото трите състояния трябва да се различават от два метра:
       зелен = получено, червен = обектът е заявил липса, бял = още чака.
       Извънредният ред има свои два: жълт (чака) и сив (отхвърлен) — те бият
       зеленото, защото received=true е вярно и за двата, а въпросът на
       екрана е друг: влиза ли този ред в листа. */
    var bg = llRowPending(it) ? 'background:#fffbeb;'
           : (llRowRejected(it) ? 'background:#f8fafc;color:#94a3b8;'
           : (it.received ? 'background:#f0fdf4;' : (it.missing ? 'background:#fef2f2;' : (llWrongStore(it) ? 'background:#f5f3ff;' : ''))));
    h += '<tr'+(failed?' data-doc-failed="1"':'')+(it.missing?' data-missing="1"':'')+llWrongAttr(it)+
      (it.added_by_store?' data-ll-added="'+escAttr(it.approval_status||'')+'"':'')+
      ' style="border-bottom:1px solid #f1f5f9;'+bg+(llRowRejected(it)?'text-decoration:line-through;':'')+'">'+
      '<td style="padding:6px 9px;font-weight:600;white-space:nowrap;'+((headed||unnum)?'padding-left:22px;color:#94a3b8;':'')+'">'+((headed||unnum)?'↳':esc(llKindLabel(it)))+llTrfTopHtml(trfTops, it)+
        (it.added_by_store?'<div style="margin-top:3px;text-decoration:none;font-weight:400;">'+llApprovalBadge(it)+llApprovalNote(it)+llApproveBtnsHtml(l, it)+'</div>':'')+'</td>'+
      '<td style="padding:6px 9px;font-family:DM Mono,monospace;">'+(it.purchase_doc?esc(it.purchase_doc):'<span style="color:#cbd5e1;">без</span>')+
        (it.partial?' '+llPartialBadge():'')+'</td>'+
      '<td style="padding:6px 9px;color:#64748b;">'+esc(it.warehouse_comment||'—')+llNestedBadgeHtml(it.nested_codes)+'</td>'+
      /* Коментарът на обекта остава редактируем и СЛЕД отмятането: разминаването
         често се вижда чак при подреждане на стоката, не при разтоварването. */
      /* id-то е за llMarkMissing(): бутонът чете ТОЗИ input, а не it.store_comment.
         Кликът по бутона blur-ва полето и onchange се задейства пръв само в
         истински браузър; текстът трябва да се хване и когато не е. */
      '<td style="padding:6px 9px;">'+(llCanReceive(it)
        ? '<input id="ll-sc-'+it.id+'" value="'+llAttr(it.store_comment)+'" data-id="'+it.id+'" onchange="llSaveStoreComment(this.dataset.id,this.value)" placeholder="напр. кашонът е мокър" style="width:100%;min-width:130px;border:1px solid #e2e8f0;border-radius:5px;padding:2px 6px;font-size:12px;">'
        : esc(it.store_comment||'—'))+'</td>'+
      '<td class="ll-act" style="padding:6px 9px;white-space:nowrap;">'+(it.received
        ? '<span style="color:#16a34a;font-weight:600;">✅ '+esc(it.received_by||'')+(it.received_at?' · '+llFmtStamp(it.received_at):'')+'</span>'
        : (it.missing
          ? '<span style="color:#dc2626;font-weight:600;">⛔ '+esc(it.missing_by||'')+(it.missing_at?' · '+llFmtStamp(it.missing_at):'')+'</span>'+
            /* Отмяната е за сгрешен клик и за стока, която е дошла по-късно. */
            (llCanReceive(it)?' <button data-id="'+it.id+'" onclick="llUnmarkMissing(this.dataset.id)" style="border:1px solid #e2e8f0;background:#f8fafc;color:#475569;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">↩ Отмени</button>':'')
          : llWrongStore(it)
          ? llWrongBadgeHtml(it)+
            /* Отмяната — само докато складът не е уредил случая. */
            ((llCanReceive(it) && llWrongOpen(it))?' <button data-id="'+it.id+'" onclick="llWrongUndo(this.dataset.id)" style="border:1px solid #e2e8f0;background:#f8fafc;color:#475569;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">↩ Отмени</button>':'')
          : (llCanReceive(it)
            ? '<button data-id="'+it.id+'" onclick="llMarkReceived(this.dataset.id)" style="border:1px solid #bbf7d0;background:#f0fdf4;color:#16a34a;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">'+LL_RECV_LABEL+'</button>'+
              ' <button data-id="'+it.id+'" onclick="llMarkMissing(this.dataset.id)" title="Редът НЕ е пристигнал — описва се в „Моят коментар“" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">'+LL_MISS_LABEL+'</button>'+
              ' <button data-id="'+it.id+'" onclick="llWrongOpenModal(this.dataset.id)" title="Стоката на реда е за друг обект — складът научава веднага" style="border:1px solid #ddd6fe;background:#f5f3ff;color:#6d28d9;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">'+LL_WRONG_LABEL+'</button>'+llDiffBtn(it.id)
            : '<span style="color:#cbd5e1;">—</span>')))+
      (failed?'<div style="margin-top:3px;font-size:10px;color:#b45309;font-weight:600;">⚠️ документът не е затворен</div>':'')+
      llTrfFailHtml(it)+
      '</td></tr>';
    /* Какво има на палета — само за четене. Отмятането остава по ред/палет
       както в Пакет А; по артикул е следващата стъпка (В2). 6 колони: първата
       остава за отстъпа, артикулите — в останалите пет. */
    if((it.products || []).length){
      var so = !!llStoreProdOpen[it.id];
      h += '<tr data-ll-sprod="'+it.id+'" style="border-bottom:1px solid #f1f5f9;'+(it.received?'background:#f0fdf4;':(it.missing?'background:#fef2f2;':(llWrongStore(it)?'background:#f5f3ff;':'')))+'">'+
        '<td></td><td colspan="4" style="padding:0 9px 6px;">'+
        llProductsToggleHtml(it, so, 'llToggleStoreProducts')+(so ? llProductsTableHtml(it.products) : '')+'</td></tr>';
    }
    });
  });
  h += '</tbody></table></div>';
  /* ДВАТА КРАЯ ЕДИН ДО ДРУГ. Снимката отпреди тръгване, която никой не
     сравнява с пристигането, не доказва нищо — затова са в един блок, а не
     на два екрана. */
  h += llPhotoStripHtml(l, 'sent', l.warehouse || '', {
    title: '📷 От изпращача при натоварване',
    note: 'снима ' + (l.warehouse || '—')
  });
  /* Обектът качва СВОИТЕ. При глобален профил в картата може да има няколко
     обекта — тогава качването няма еднозначен собственик и се скрива; който
     е ЕДИН обект, си качва. */
  if(onlyStore && llCanReceive({ store_name: onlyStore })){
    h += llPhotoStripHtml(l, 'received', onlyStore, {
      title: '📷 Моите снимки при получаване',
      note: 'по избор', canAdd: l.status !== 'done' && l.status !== 'partial'
    });
  }
  h += '</div>';
  return h;
}


/* ══════════════════════════════════════════════════════════
   СНИМКИ КЪМ ТОВАРНИЯ ЛИСТ

   Два края на един курс, за да се хване щета при транспорт, неправилно
   натоварване или стречоване:
     · ПРИ ИЗПРАЩАНЕ — изпращачът снима натоварения камион/палетите. Към
       ЦЕЛИЯ лист, не по ред. ЗАДЪЛЖИТЕЛНИ: „Изпрати" не минава без поне две.
     · ПРИ ПОЛУЧАВАНЕ — всеки обект снима своите палети. По избор, без
       минимум.

   Затова и двете страни се показват ЕДНА ДО ДРУГА: снимка отпреди тръгване,
   която никой не сравнява с пристигането, не доказва нищо.

   store_name е попълнено и при двете: при 'sent' е ИЗПРАЩАЧЪТ (магазин или
   склад), при 'received' — получателят. Разликата я носи stage. Така
   бъдещият архив („📷 Снимки" в История) филтрира по обект с един индекс.

   TODO (отделна задача): diffCompressImage живее в stock-differences.js, а
   srCompressImage в stock-returns.js — един и същи код в две копия, а тук е
   трето извикване на първото. Правилният ход е функцията да се вдигне в
   shared.js и трите модула да я ползват оттам. Не се прави в тази промяна,
   за да не се пипат чужди модули. */

var LL_PHOTO_MIN = 2;          /* минимумът при изпращане */
var llPhotos = {};             /* {listId: [редове от loading_list_photos]} */
var llPhotoBusy = {};          /* {listId: брой качвания в момента} */

/* Снимките на ВСИЧКИ листи наведнъж — по същата причина като редовете:
   картите ги искат при първото рисуване, а заявка на карта би била N+1. */
function llLoadPhotos(listIds){
  var ids = (listIds || []).filter(Boolean);
  llPhotos = {};
  if(!ids.length) return Promise.resolve({});
  /* sbGetAll: снимките на всички листи на склада растат без край (299 общо
     на 30.10.2026) и ще минат 1000 като редовете. */
  return sbGetAll('loading_list_photos','list_id=in.('+ids.join(',')+')&order=uploaded_at.asc,id.asc')
    .then(function(rows){
      if(rows && rows.partial) toast('Снимките на товарните листи не се заредиха изцяло — презареди','#dc2626');
      (Array.isArray(rows) ? rows : []).forEach(function(p){
        if(!llPhotos[p.list_id]) llPhotos[p.list_id] = [];
        llPhotos[p.list_id].push(p);
      });
      return llPhotos;
    })
    .catch(function(){ return llPhotos; });
}
function llPhotosOf(listId, stage, store){
  return (llPhotos[listId] || []).filter(function(p){
    if(stage && p.stage !== stage) return false;
    if(store !== undefined && p.store_name !== store) return false;
    return true;
  });
}
/* Кой може да трие: качилият, докато листът НЕ е приключен; admin винаги.
   След приключване снимката е доказателство по затворен курс — оттам нататък
   се маха само от човек, който отговаря за целия портал. */
/* Снимка от НАТОВАРВАНЕТО (stage 'sent', качена от склада) — от качилия я
   само докато листът е ЧЕРНОВА: изпратен ли е, обектът вече я е видял и тя
   се маха само от admin (решение на Тенчо 18.11.2026, ll-nahodki т.5).
   Снимките на обекта при получаване — без промяна. */
function llCanDeletePhoto(list, p){
  if(!currentUser || !p) return false;
  if(currentUser.role === 'admin') return true;
  if(!list) return false;
  if(p.stage === 'sent'){
    if(list.status !== 'draft') return false;
  } else if(list.status === 'done' || list.status === 'partial') return false;
  return p.uploaded_by === llActor();
}

/* Една миниатюра. Клик отваря оригинала в нов раздел — сравняването на две
   снимки става на цял екран, не в каре от 56 пиксела. */
function llPhotoThumbHtml(list, p, canDel){
  return '<div data-ll-photo="'+escAttr(p.id)+'" style="position:relative;display:inline-block;">'+
    '<a href="'+escAttr(p.path)+'" target="_blank" rel="noopener" title="'+escAttr((p.uploaded_by||'')+' · '+llFmtStamp(p.uploaded_at))+'">'+
      '<img src="'+escAttr(p.path)+'" style="width:64px;height:64px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0;display:block;"></a>'+
    (canDel
      ? '<button data-l="'+escAttr(list.id)+'" data-p="'+escAttr(p.id)+'" onclick="llDeletePhoto(this.dataset.l,this.dataset.p)" title="Махни снимката" style="position:absolute;top:-5px;right:-5px;width:17px;height:17px;border:none;background:#dc2626;color:#fff;border-radius:50%;font-size:9px;cursor:pointer;line-height:1;display:flex;align-items:center;justify-content:center;">✕</button>'
      : '')+
    '</div>';
}
/* Лента със снимки: заглавие, миниатюри и (по избор) бутон за качване.
   stage и store решават КОИ снимки и КЪДЕ отиват новите. */
function llPhotoStripHtml(list, stage, store, opts){
  opts = opts || {};
  var ps = llPhotosOf(list.id, stage, store);
  var busy = llPhotoBusy[list.id] || 0;
  var inputId = 'll-ph-' + stage + '-' + list.id;
  var h = '<div data-ll-strip="'+escAttr(stage)+'" style="margin-top:10px;">'+
    '<div style="font-size:11.5px;font-weight:700;color:#475569;margin-bottom:5px;">'+
      esc(opts.title || '📷 Снимки')+
      ' <span style="font-weight:400;color:#94a3b8;">('+ps.length+')</span>'+
      (opts.note ? ' <span style="font-weight:400;color:#94a3b8;">· '+esc(opts.note)+'</span>' : '')+
    '</div>';
  if(!ps.length && !opts.canAdd){
    h += '<div style="font-size:11.5px;color:#cbd5e1;">няма</div></div>';
    return h;
  }
  h += '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">'+
    ps.map(function(p){ return llPhotoThumbHtml(list, p, llCanDeletePhoto(list, p)); }).join('');
  if(busy){
    for(var b = 0; b < busy; b++){
      h += '<div data-ll-photo-busy="1" style="width:64px;height:64px;border-radius:6px;background:#f1f5f9;display:flex;align-items:center;justify-content:center;font-size:11px;color:#94a3b8;">⏳</div>';
    }
  }
  if(opts.canAdd){
    /* capture="environment" отваря ЗАДНАТА камера направо на телефона —
       складът снима на рампата, не избира от галерия. */
    h += '<label for="'+inputId+'" style="width:64px;height:64px;border:1px dashed #94a3b8;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:20px;color:#475569;cursor:pointer;background:#f8fafc;" title="Добави снимка">＋'+
      '<input type="file" id="'+inputId+'" accept="image/*" capture="environment" multiple '+
        'data-l="'+escAttr(list.id)+'" data-st="'+escAttr(stage)+'" data-s="'+escAttr(store)+'" '+
        'onchange="llUploadPhotos(this)" style="display:none;"></label>';
  }
  h += '</div></div>';
  return h;
}

/* Качване. Свиването минава през diffCompressImage (виж TODO-то отгоре):
   неговите 1600/0.75 свалят снимка от телефон от ~1.1 MB до ~250 KB —
   числата са мерени върху bulletin-files на 25.09.2026. */
function llUploadPhotos(input){
  var files = Array.prototype.slice.call(input.files || []);
  var listId = input.dataset.l, stage = input.dataset.st, store = input.dataset.s;
  input.value = '';
  if(!files.length) return Promise.resolve(0);
  llPhotoBusy[listId] = (llPhotoBusy[listId] || 0) + files.length;
  renderLoadingLists();
  var done = 0, failed = 0;
  return Promise.all(files.map(function(file){
    return llUploadOnePhoto(listId, stage, store, file).then(function(ok){
      if(ok) done++; else failed++;
      llPhotoBusy[listId] = Math.max(0, (llPhotoBusy[listId] || 1) - 1);
    });
  })).then(function(){
    /* Презареждаме от базата, не добавяме наум: id-тата трябват за триенето,
       а sbPost не ги връща. */
    return llLoadPhotos(Object.keys(llPhotos).concat([listId]).filter(function(v, i, a){ return a.indexOf(v) === i; }));
  }).then(function(){
    renderLoadingLists();
    if(failed){
      /* Провалът НЕ се губи тихо: човекът вижда, че е качил три, а са две. */
      toast('⚠️ ' + failed + (failed === 1 ? ' снимка НЕ се качи' : ' снимки НЕ се качиха') +
        ' — опитай пак', '#dc2626');
    } else if(done){
      toast('📷 ' + done + (done === 1 ? ' снимка е добавена' : ' снимки са добавени'));
    }
    return done;
  });
}
function llUploadOnePhoto(listId, stage, store, file){
  var compress = (typeof diffCompressImage === 'function')
    ? diffCompressImage(file, 1600, 0.75)
    : Promise.resolve(file);
  return compress.then(function(blob){
    var path = 'loading-lists/' + listId + '/' + Date.now() + '_' +
      Math.random().toString(36).slice(2, 8) + '.jpg';
    return fetch(DIFF_SB + '/storage/v1/object/' + DIFF_BKT + '/' + path, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + DIFF_KEY, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
      body: blob
    }).then(function(r){
      if(!r.ok) throw new Error('HTTP ' + r.status);
      var pub = DIFF_SB + '/storage/v1/object/public/' + DIFF_BKT + '/' + path;
      /* Редът се пише СЛЕД успешното качване. Обратният ред оставя ред, който
         сочи несъществуващ файл — счупена миниатюра завинаги. */
      return sbPost('loading_list_photos', {
        list_id: listId, store_name: store, stage: stage,
        path: pub, uploaded_by: llActor()
      }).then(function(res){
        if(!res.ok) throw new Error(sbErrMsg(res));
        return true;
      });
    });
  }).catch(function(e){
    console.error('llUploadOnePhoto', e);
    return false;
  });
}
function llDeletePhoto(listId, photoId){
  var list = llLists.find(function(x){ return String(x.id) === String(listId); }) ||
             llStoreLists.find(function(x){ return String(x.id) === String(listId); });
  var p = (llPhotos[listId] || []).find(function(x){ return String(x.id) === String(photoId); });
  if(!list || !p) return Promise.resolve(false);
  if(!llCanDeletePhoto(list, p)){ toast('Нямаш права да махнеш тази снимка','#dc2626'); return Promise.resolve(false); }
  if(!confirm('Махни снимката?')) return Promise.resolve(false);
  /* Трие се РЕДЪТ, не файлът в storage: същото като в Разлики. Файлът остава
     невидим сирак — цената е няколко килобайта срещу риска да изтрием обект,
     към който сочи и друг ред. */
  return sbDelete('loading_list_photos','id=eq.'+encodeURIComponent(photoId)).then(function(res){
    if(!res.ok){ toast('Снимката НЕ беше махната: '+sbErrMsg(res),'#dc2626'); return false; }
    llPhotos[listId] = (llPhotos[listId] || []).filter(function(x){ return String(x.id) !== String(photoId); });
    renderLoadingLists();
    toast('Снимката е махната');
    return true;
  });
}

/* „⚠️ Разлика" по НЕПОЛУЧЕН палет — отваря бланката за разлики, попълнена от
   товарния лист и от стоковия документ. Магазинът вече е описал веднъж какво
   чака; преписването на склада, документа и артикулите на ръка е точно мястото,
   където се греши.
   Бутонът НЕ отмята реда и НЕ пише НИЩО в базата: „получих палета" и „имам
   разлика по него" са две различни твърдения и не бива да се случват с един
   клик. Магазинът подава бланката, после отмята — или обратно. */
/* Едно определение на бутона: стои и на реда, и в заглавния ред на палета. */
function llDiffBtn(itemId){
  return ' <button data-id="'+itemId+'" onclick="llOpenDiffForItem(this.dataset.id)" title="Подай бланка за разлики — попълва се от товарния лист и стоковия документ" style="border:1px solid #fed7aa;background:#fff7ed;color:#c2410c;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">⚠️ Разлика</button>';
}
function llOpenDiffForItem(itemId){
  var it = llStoreItems.find(function(x){ return String(x.id) === String(itemId); });
  if(!it) return;
  /* Разликите живеят в друг файл, който може изобщо да не е зареден. */
  if(typeof openDiffSubmitModal !== 'function'){
    toast('Модулът „Разлики" не е зареден — отвори таба и опитай пак','#dc2626');
    return;
  }
  var l = llStoreLists.find(function(x){ return String(x.id) === String(it.list_id); });
  var doc = llItemDocKey(it);
  var where = (it.kind === 'pallet' && it.pallet_no != null)
    ? 'палет ' + it.pallet_no + (it.pallet_total != null ? ' от ' + it.pallet_total : '')
    : llKindLabel(it);
  var comment = 'Товарен лист ' + ((l && l.warehouse) || '') + ' от ' + fmtDate(l && l.list_date) +
    ', ' + where + ' (позиция ' + (it.position != null ? it.position : '—') + ')' +
    ', стокова № ' + (doc || 'без документ') + '.';
  if(it.warehouse_comment) comment += ' Коментар склад: ' + it.warehouse_comment;
  var nested = llNestedGroups(it.nested_codes);
  if(nested.length) comment += ' Стока в стока: ' + nested.map(function(g){ return g.join('/'); }).join('; ') + '.';

  /* ИД № / ВД № (razliki-id-nomer, 28.11.2026): номерът на реда е изходящата
     на склада (80…, база 28.11: 3609 от 3814 реда) → „ИД №“. Всичко друго —
     свободен текст („без документ“, „Стар …“, 182 реда) или входяща 180… —
     остава в „ВД / Документ №“ както преди, иначе текстът би спрял подаването
     със „само цифри“. */
  var docIsId = /^80\d+$/.test(String(doc || '').trim());
  var open = function(items){
    openDiffSubmitModal({
      direction: 'interstore',
      counterpart: (l && l.warehouse) || '',
      outbound_doc: docIsId ? String(doc).trim() : '',
      document_number: docIsId ? '' : (doc || ''),
      doc_date: (l && l.list_date) || '',
      comment: comment,
      items: items
    });
  };
  /* Редът носи собствените си артикули (Пакет В1) — те са ТОЧНО това, което
     е натоварено, докато „Стока на път" е месечна снимка. Щом ги има, бланката
     се пълни от тях и goods_transit изобщо не се пита. */
  if((it.products || []).length){
    open(it.products.map(function(p){
      return { sap: p.sap_code, name: p.product_name, qty: p.qty, unit: p.unit };
    }));
    return;
  }
  /* Ред без документ няма откъде да вземе артикули — бланката тръгва празна. */
  if(!doc){ open([]); return; }
  sbGet('goods_transit','purchase_doc=eq.' + encodeURIComponent(doc) +
    '&store_name=eq.' + encodeURIComponent(it.store_name || '') +
    '&select=material_code,material_name,ordered_qty,unit&order=position').then(function(rows){
    open((Array.isArray(rows) ? rows : []).map(function(r){
      return { sap: r.material_code, name: r.material_name, qty: r.ordered_qty, unit: r.unit };
    }));
  }).catch(function(){ open([]); });
}

/* ─── ОТМЯТАНЕ ──────────────────────────────────────────────── */
function llSaveStoreComment(itemId, val){
  sbPatch('loading_list_items','id=eq.'+itemId,{store_comment: val || null}).then(function(res){
    if(!res.ok){ toast('Коментарът НЕ беше записан: '+sbErrMsg(res),'#dc2626'); return; }
    var it = llStoreItems.find(function(x){ return String(x.id) === String(itemId); });
    if(it) it.store_comment = val;
    toast('✅ Записано');
  });
}
function llMarkReceived(itemId){
  var it = llStoreItems.find(function(x){ return String(x.id) === String(itemId); });
  if(!it || it.received) return;
  /* „Получено" и „неполучено" са взаимно изключващи се. Базата НЕ го налага
     (виж миграцията loading_missing — check няма заради огледалото), значи
     единственото място, където правилото живее, е тук. */
  if(it.missing){ toast('Редът е отбелязан като неполучен — отмени го първо','#d97706'); return; }
  if(it.wrong_store){ toast('Редът е отбелязан като стока за друг обект — отмени го първо','#d97706'); return; }
  if(!llCanReceive(it)){ toast('Само обектът получател може да отмята','#dc2626'); return; }
  var at = new Date().toISOString(), by = llActor();
  sbPatch('loading_list_items','id=eq.'+itemId,{received:true, received_by:by, received_at:at}).then(function(res){
    if(!res.ok){ toast('Грешка при отмятане: '+sbErrMsg(res),'#dc2626'); return; }
    it.received = true; it.received_by = by; it.received_at = at;
    toast('✅ Отмятено');
    llAfterReceive([it]);
  });
}
/* Един физически палет носи няколко документа — човекът на рампата вижда ЕДИН
   палет и го отмята веднъж. Записът обаче остава по документ, защото точно
   това пита автозатварянето. */
/* kind е по избор заради съвместимост с по-стари извиквания — без него
   действието е за палет, както беше. */
function llMarkPalletReceived(listId, palletNo, kind){
  var n = parseInt(palletNo, 10), k = kind || 'pallet';
  var mine = llStoreItemsOf(listId).filter(function(i){
    return llOpenForStore(i) && i.kind === k && Number(i.pallet_no) === n;
  });
  if(!mine.length){ toast('Няма неполучени редове по тази единица','#64748b'); return; }
  llPatchReceived(mine, llUnitText(k).of);
}
function llMarkAllReceived(listId){
  /* САМО редовете на този обект. Един лист обслужва няколко обекта и бутонът
     стои във всяка от картите им - без филтъра единият би отмятал за другия. */
  var mine = llStoreItemsOf(listId).filter(llOpenForStore);
  if(!mine.length){ toast('Няма неотметнати редове','#64748b'); return; }
  llPatchReceived(mine, 'листа');
}
/* Общото тяло на двата групови бутона („целия палет" и „всичко получено").
   Едно място, защото провалът трябва да се докладва еднакво и на двете:
   мълчаливо погълнат провал тук значи палет, който изглежда отметнат, но не е. */
function llPatchReceived(rows, what, skipConfirm){
  /* Сканирането НЕ пита: камерата вече е казала кой е палетът, а питане на
     всеки палет би направило потока по-бавен от ръчното отмятане. */
  if(!skipConfirm && !confirm('Маркирай '+rows.length+' реда от '+what+' като получени?')) return Promise.resolve({ good: [], bad: [] });
  var at = new Date().toISOString(), by = llActor();
  return Promise.all(rows.map(function(it){
    return sbPatch('loading_list_items','id=eq.'+it.id,{received:true, received_by:by, received_at:at})
      .then(function(res){ return { it:it, res:res }; });
  })).then(function(all){
    var bad = all.filter(function(r){ return !r.res.ok; });
    var good = all.filter(function(r){ return r.res.ok; });
    good.forEach(function(r){ r.it.received = true; r.it.received_by = by; r.it.received_at = at; });
    if(bad.length){
      console.error('llPatchReceived: '+bad.length+' реда не бяха отметнати', bad[0].res.error);
      toast('⚠️ '+bad.length+' реда НЕ бяха отметнати: '+sbErrMsg(bad[0].res),'#dc2626');
    } else {
      toast('✅ Отметнато');
    }
    llAfterReceive(good.map(function(r){ return r.it; }));
    return { good: good, bad: bad };
  });
}


/* ═══ „НЕПОЛУЧЕНО" ═══════════════════════════════════════════
   Досега редът имаше само received true/false и неотметнатият ред значеше
   „още не е дошъл". Обектът нямаше как да каже „това НЕ дойде" — значи и
   нямаше как да приключи приемането си с липси, а листът ставаше done само
   когато ВСИЧКИ редове на ВСИЧКИ обекти са получени. На практика лист с
   липсващ палет висеше „изпратен" завинаги и никой не научаваше нищо.

   Липсата е ТВЪРДЕНИЕ, не отсъствие на отметка, затова иска обяснение:
   „неполучено" без коментар е точно толкова безполезно, колкото и празен ред.
   Оттам и единственото условие долу — непразен store_comment.

   И трите функции НЕ викат llAutoCloseDoc(): документът в „Стока на път"
   остава чакащ. Точно това означава липса. */

/* Полето „Моят коментар" на реда — ТЕКУЩАТА му стойност на екрана, а не
   записаната. Кликът по бутона blur-ва input-а и onchange го записва пръв,
   но това е поведение на истинския браузър; тук не се разчита на него. */
function llStoreCommentInput(itemId){
  return document.getElementById('ll-sc-' + itemId);
}
function llMarkMissing(itemId){
  var it = llStoreItems.find(function(x){ return String(x.id) === String(itemId); });
  if(!it || it.missing) return;
  if(it.received){ toast('Редът вече е отметнат като получен','#d97706'); return; }
  if(it.wrong_store){ toast('Редът е отбелязан като стока за друг обект — отмени го първо','#d97706'); return; }
  if(!llCanReceive(it)){ toast('Само обектът получател може да отмята','#dc2626'); return; }

  var inp = llStoreCommentInput(itemId);
  var txt = inp ? String(inp.value == null ? '' : inp.value).trim()
                : String(it.store_comment == null ? '' : it.store_comment).trim();
  if(!txt){
    toast('Опиши какво липсва в коментара','#dc2626');
    if(inp && inp.focus) inp.focus();
    return;                                  /* НИЩО не се записва */
  }
  var at = new Date().toISOString(), by = llActor();
  /* Коментарът влиза в СЪЩИЯ PATCH, ако още не е записан. Два записа биха
     значели, че липсата може да се запише, а обяснението ѝ — не. */
  var body = { missing:true, missing_by:by, missing_at:at };
  if(txt !== String(it.store_comment == null ? '' : it.store_comment)) body.store_comment = txt;
  return sbPatch('loading_list_items','id=eq.'+itemId, body).then(function(res){
    if(!res.ok){ toast('Грешка при отмятане: '+sbErrMsg(res),'#dc2626'); return; }
    it.missing = true; it.missing_by = by; it.missing_at = at;
    if(body.store_comment !== undefined) it.store_comment = txt;
    toast('⛔ Отбелязано като неполучено','#dc2626');
    renderLoadingLists();
    return llTrfOnStoreMark([it], 'missing', txt);
  });
}
/* Целият палет наведнъж — човекът на рампата вижда ЕДНА липсваща единица,
   не четири документа. Коментарът е ЕДИН и отива във всичките ѝ редове:
   иначе същото изречение се преписва толкова пъти, колкото са документите. */
function llMarkPalletMissing(listId, palletNo, kind){
  var n = parseInt(palletNo, 10), k = kind || 'pallet';
  var mine = llStoreItemsOf(listId).filter(function(i){
    return llOpenForStore(i) && i.kind === k && Number(i.pallet_no) === n;
  });
  if(!mine.length){ toast('Няма неотметнати редове по тази единица','#64748b'); return; }
  var inp = document.getElementById('ll-pc-' + listId + '-' + k + '-' + n);
  var txt = inp ? String(inp.value == null ? '' : inp.value).trim() : '';
  if(!txt){
    toast('Опиши какво липсва в коментара','#dc2626');
    if(inp && inp.focus) inp.focus();
    return;
  }
  if(!confirm('Отбележи '+mine.length+' реда от '+llUnitText(k).of+' като НЕполучени?')) return;
  var at = new Date().toISOString(), by = llActor();
  Promise.all(mine.map(function(it){
    return sbPatch('loading_list_items','id=eq.'+it.id,
      { missing:true, missing_by:by, missing_at:at, store_comment:txt })
      .then(function(res){ return { it:it, res:res }; });
  })).then(function(all){
    var bad = all.filter(function(r){ return !r.res.ok; });
    all.filter(function(r){ return r.res.ok; }).forEach(function(r){
      r.it.missing = true; r.it.missing_by = by; r.it.missing_at = at; r.it.store_comment = txt;
    });
    llTrfOnStoreMark(all.filter(function(r){ return r.res.ok; }).map(function(r){ return r.it; }), 'missing', txt);
    if(bad.length){
      console.error('llMarkPalletMissing: '+bad.length+' реда не бяха отбелязани', bad[0].res.error);
      toast('⚠️ '+bad.length+' реда НЕ бяха отбелязани: '+sbErrMsg(bad[0].res),'#dc2626');
    } else {
      toast('⛔ '+llUnitText(k).missDone,'#dc2626');
    }
    renderLoadingLists();
  });
}
/* Отмяна — сгрешен клик или стока, дошла с по-късен курс. Връща реда в
   изходно състояние, тоест пак „чакащ", а не „получен". */
function llUnmarkMissing(itemId){
  var it = llStoreItems.find(function(x){ return String(x.id) === String(itemId); });
  if(!it || !it.missing) return;
  if(!llCanReceive(it)){ toast('Само обектът получател може да отмята','#dc2626'); return; }
  return sbPatch('loading_list_items','id=eq.'+itemId,
    { missing:false, missing_by:null, missing_at:null }).then(function(res){
    if(!res.ok){ toast('Отмяната НЕ беше записана: '+sbErrMsg(res),'#dc2626'); return; }
    it.missing = false; it.missing_by = null; it.missing_at = null;
    toast('↩ Върнато в изчакване');
    renderLoadingLists();
    return llTrfOnStoreMark([it], 'unmissing');
  });
}
/* ═══ „🔀 ЗА ДРУГ ОБЕКТ" (17.11.2026, сесия ll-wrong-store) ═══════════
   Повод: на 17.11 Габрово получи в листа от 12.11 (Търговище) палет с
   входяща стока за друг обект. Дотук това беше само свободен коментар и
   складът не научаваше нищо.

   ТРЕТО ПРОИЗНАСЯНЕ ПО РЕДА: не е received (стоката не е приета от обекта по
   листа), не е missing (тя Е пристигнала). Редът е обработен (llHandled) —
   „🏁 Приключи приемането" не чака заради него — но листът се затваря като
   partial, а документът в Стока на път остава чакащ (llAutoCloseDoc иска
   received за всички редове на документа).

   wrong_store*        — обектът: за кой обект, кой, кога, коментар;
   wrong_store_done_*  — складът: кой, кога, какво е направил.
   Отмяна — само докато складът не е уредил (PATCH с wrong_store_done_at=is.null).
   „✅ Уредено" работи и на затворен лист — случаят живее отделно от листа. */
var LL_WRONG_LABEL = '🔀 За друг обект';
var llWrong = null;   /* {itemId, stores:[…]} — отвореният прозорец */

function llWrongAttr(it){
  return llWrongStore(it) ? ' data-ll-wrong="'+(llWrongOpen(it) ? 'open' : 'done')+'"' : '';
}
/* Маркерът на реда — ЕДИН за картата на обекта и за прегледа на склада. */
function llWrongBadgeHtml(it){
  if(!llWrongStore(it)) return '';
  var open = llWrongOpen(it);
  var h = '<span data-ll-wrong-badge="'+(open ? 'open' : 'done')+'" style="background:'+(open ? '#f5f3ff' : '#f0fdf4')+';color:'+(open ? '#6d28d9' : '#15803d')+
    ';border:1px solid '+(open ? '#ddd6fe' : '#bbf7d0')+';border-radius:20px;padding:1px 8px;font-size:11px;font-weight:700;white-space:nowrap;">🔀 за '+
    esc(it.wrong_store)+(open ? ' — чака склада' : ' — уредено')+'</span>';
  h += '<div style="font-size:10.5px;color:#64748b;margin-top:2px;white-space:normal;">'+esc(it.wrong_store_by || '—')+
    (it.wrong_store_at ? ' · '+llFmtStamp(it.wrong_store_at) : '')+
    (it.wrong_store_note ? ' · '+esc(it.wrong_store_note) : '')+'</div>';
  if(!open){
    h += '<div data-ll-wrong-done="1" style="font-size:10.5px;color:#15803d;margin-top:2px;white-space:normal;">✅ '+esc(it.wrong_store_done_by || '—')+
      (it.wrong_store_done_at ? ' · '+llFmtStamp(it.wrong_store_done_at) : '')+
      (it.wrong_store_done_note ? ' · '+esc(it.wrong_store_done_note) : '')+'</div>';
  }
  return h;
}
/* Значката в заглавието — броят НЕУРЕДЕНИТЕ. Уреденият случай е история. */
function llWrongCountBadge(n){
  if(!n) return '';
  return ' <span data-ll-wrong-wait="'+n+'" style="background:#f5f3ff;color:#6d28d9;border:1px solid #ddd6fe;padding:2px 8px;border-radius:20px;font-size:10.5px;font-weight:700;">🔀 '+
    n+' за друг обект</span> ';
}

/* ─── ОБЕКТЪТ: МАРКИРАНЕ ─────────────────────────────────── */
function llWrongOpenModal(itemId){
  var it = llStoreItems.find(function(x){ return String(x.id) === String(itemId); });
  if(!it) return Promise.resolve(false);
  if(!llCanReceive(it)){ toast('Само обектът получател може да отмята','#dc2626'); return Promise.resolve(false); }
  if(llHandled(it)){ toast('Редът вече е отметнат','#d97706'); return Promise.resolve(false); }
  return loadReportableStores().then(function(rows){
    var own = it.store_name || '';
    llWrong = { itemId: String(itemId), stores: (Array.isArray(rows) ? rows : []).filter(function(s){ return s && s !== own; }) };
    llWrongRender();
    return true;
  });
}
function llWrongClose(){
  llWrong = null;
  var m = document.getElementById('ll-wrong-modal');
  if(m && m.parentNode) m.parentNode.removeChild(m);
}
function llWrongRender(){
  if(!llWrong) return;
  var it = llStoreItems.find(function(x){ return String(x.id) === llWrong.itemId; });
  if(!it){ llWrongClose(); return; }
  var m = document.getElementById('ll-wrong-modal');
  if(!m){
    m = document.createElement('div');
    m.id = 'll-wrong-modal';
    m.style.cssText = 'position:fixed;inset:0;z-index:380;background:rgba(15,23,42,.6);display:flex;align-items:flex-start;justify-content:center;padding:14px;overflow-y:auto;';
    document.body.appendChild(m);
  }
  m.innerHTML =
    '<div style="width:100%;max-width:480px;background:#fff;border-radius:12px;padding:14px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">'+
        '<div style="font-size:15px;font-weight:700;">'+LL_WRONG_LABEL+'</div>'+
        '<button onclick="llWrongClose()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 13px;font-size:13px;cursor:pointer;">✕</button>'+
      '</div>'+
      '<div style="font-size:12.5px;color:#334155;margin-bottom:8px;"><b>'+esc(llKindLabel(it))+'</b> · '+
        (it.purchase_doc ? esc(it.purchase_doc) : 'без документ')+' · по листа за '+esc(it.store_name || '—')+'</div>'+
      '<div style="background:#f5f3ff;border:1px solid #ddd6fe;color:#5b21b6;border-radius:8px;padding:8px 10px;font-size:12px;margin-bottom:10px;">'+
        'Редът НЕ се отмята като получен. Складът, регионалният мениджър и обектът, за който е стоката, научават веднага.</div>'+
      '<select id="ll-wrong-store" style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:6px;padding:7px 8px;font-size:13px;margin-bottom:8px;">'+
        '<option value="">-- За кой обект е стоката? --</option>'+
        llWrong.stores.map(function(s){ return '<option value="'+escAttr(s)+'">'+esc(s)+'</option>'; }).join('')+
      '</select>'+
      '<textarea id="ll-wrong-note" placeholder="Какво е дошло — задължително (напр. „палет входяща с адрес Шумен“)" style="width:100%;box-sizing:border-box;min-height:64px;border:1px solid #cbd5e1;border-radius:6px;padding:8px;font-size:13px;"></textarea>'+
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">'+
        '<button onclick="llWrongClose()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:8px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
        '<button id="ll-wrong-submit" onclick="llWrongSubmit()" style="border:none;background:#6d28d9;color:#fff;border-radius:8px;padding:8px 18px;font-size:13px;font-weight:600;cursor:pointer;">🔀 Запиши</button>'+
      '</div>'+
    '</div>';
}
function llWrongSubmit(){
  if(!llWrong) return Promise.resolve(false);
  var it = llStoreItems.find(function(x){ return String(x.id) === llWrong.itemId; });
  if(!it){ llWrongClose(); return Promise.resolve(false); }
  var sel = document.getElementById('ll-wrong-store');
  var noteEl = document.getElementById('ll-wrong-note');
  var target = sel ? String(sel.value || '').trim() : '';
  var note = noteEl ? String(noteEl.value == null ? '' : noteEl.value).trim() : '';
  if(!target){ toast('Избери за кой обект е стоката','#dc2626'); return Promise.resolve(false); }
  if(target === (it.store_name || '')){ toast('Това е собственият обект на реда','#dc2626'); return Promise.resolve(false); }
  if(!note){
    toast('Опиши какво е дошло — коментарът е задължителен','#dc2626');
    if(noteEl && noteEl.focus) noteEl.focus();
    return Promise.resolve(false);
  }
  if(llHandled(it)){ toast('Редът вече е отметнат','#d97706'); llWrongClose(); return Promise.resolve(false); }
  var at = new Date().toISOString(), by = llActor();
  var body = { wrong_store: target, wrong_store_by: by, wrong_store_at: at, wrong_store_note: note };
  var btnEl = document.getElementById('ll-wrong-submit');
  if(btnEl) btnEl.disabled = true;
  return sbPatch('loading_list_items','id=eq.'+it.id, body).then(function(res){
    if(!res.ok){
      if(btnEl) btnEl.disabled = false;
      toast('НЕ беше записано: '+sbErrMsg(res),'#dc2626');
      return false;
    }
    Object.keys(body).forEach(function(k){ it[k] = body[k]; });
    llWrongClose();
    toast('🔀 Отбелязано: стоката е за '+target+'. Складът е известен.');
    renderLoadingLists();
    /* Известието е СЛЕД записа: провалът му не отменя маркирането. */
    llNotifyWrongStore(it);
    return true;
  });
}
function llWrongUndo(itemId){
  var it = llStoreItems.find(function(x){ return String(x.id) === String(itemId); });
  if(!it || !llWrongStore(it)) return Promise.resolve(false);
  if(!llCanReceive(it)){ toast('Само обектът получател може да отмята','#dc2626'); return Promise.resolve(false); }
  if(!llWrongOpen(it)){ toast('Складът вече е уредил случая — не може да се отмени','#d97706'); return Promise.resolve(false); }
  var clear = { wrong_store:null, wrong_store_by:null, wrong_store_at:null, wrong_store_note:null };
  return llPatchItemWhere(it.id, '&wrong_store_done_at=is.null', clear).then(function(res){
    if(!res.ok){ toast('Отмяната НЕ беше записана: '+(res.error || ''),'#dc2626'); return false; }
    if(!res.rows){
      toast('Складът вече е уредил случая — не може да се отмени','#d97706');
      loadLoadingLists();
      return false;
    }
    Object.keys(clear).forEach(function(k){ it[k] = null; });
    toast('↩ Върнато в изчакване');
    renderLoadingLists();
    return true;
  });
}

/* ─── СКЛАДЪТ: „✅ УРЕДЕНО" ────────────────────────────────── */
/* Складовият изглед (llCanEdit — склад, logistics, admin) или акаунтът на
   самия склад-изпращач. */
function llCanSettleWrong(list){
  if(!currentUser || !list) return false;
  if(llCanEdit()) return true;
  return !!list.warehouse && currentUser.store_name === list.warehouse;
}
function llWrongSettleHtml(list, it){
  if(!llWrongOpen(it) || !llCanSettleWrong(list)) return '';
  return '<div data-ll-wrong-settle="'+escAttr(it.id)+'" style="margin-top:4px;display:flex;flex-wrap:wrap;gap:5px;align-items:center;white-space:normal;">'+
    '<input id="ll-wsd-'+escAttr(it.id)+'" placeholder="какво е направено — трансфер, връщане… (задължително)" style="flex:1 1 200px;min-width:160px;border:1px solid #e2e8f0;border-radius:5px;padding:3px 7px;font-size:11.5px;">'+
    '<button data-l="'+escAttr(list.id)+'" data-i="'+escAttr(it.id)+'" onclick="llWrongSettle(this.dataset.l,this.dataset.i)" style="border:1px solid #bbf7d0;background:#f0fdf4;color:#16a34a;border-radius:5px;padding:3px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">✅ Уредено</button>'+
    '</div>';
}
function llWrongSettle(listId, itemId){
  var list = llLists.find(function(x){ return String(x.id) === String(listId); }) ||
             llStoreLists.find(function(x){ return String(x.id) === String(listId); });
  var row = llItems.concat(llStoreItems).find(function(x){ return String(x.id) === String(itemId); });
  if(!list || !row) return Promise.resolve(false);
  if(!llCanSettleWrong(list)){ toast('Нямаш права за това действие','#dc2626'); return Promise.resolve(false); }
  if(!llWrongOpen(row)){ toast('Случаят вече е уреден','#d97706'); return Promise.resolve(false); }
  var inp = document.getElementById('ll-wsd-' + itemId);
  var note = inp ? String(inp.value == null ? '' : inp.value).trim() : '';
  if(!note){
    toast('Опиши какво е направено — коментарът е задължителен','#dc2626');
    if(inp && inp.focus) inp.focus();
    return Promise.resolve(false);
  }
  var body = { wrong_store_done_by: llActor(), wrong_store_done_at: new Date().toISOString(), wrong_store_done_note: note };
  return llPatchItemWhere(itemId, '&wrong_store=not.is.null&wrong_store_done_at=is.null', body).then(function(res){
    if(!res.ok){ toast('НЕ беше записано: '+(res.error || ''),'#dc2626'); return false; }
    if(!res.rows){
      toast('Случаят вече е уреден или обектът го е отменил','#d97706');
      loadLoadingLists();
      return false;
    }
    Object.keys(body).forEach(function(k){ row[k] = body[k]; });
    toast('✅ Уредено');
    llNotifyWrongSettled(list, row);
    loadLoadingLists();
    return true;
  });
}

/* ─── ИЗВЕСТИЯТА ─────────────────────────────────────────────
   При маркиране: складът-изпращач (push + имейл), регионалният на обекта
   (имейл — push по „Централен офис" би отишъл до целия офис, виж
   llRegionalEmails) и обектът, за който е стоката (push + имейл).
   При „✅ Уредено": обектът, който е маркирал (push + имейл). */
function llWrongMailHtml(list, it, title, color, intro){
  var body = '<h2 style="color:'+color+';margin:0 0 4px;font-size:19px;">'+title+'</h2>'+
    '<p style="color:#64748b;font-size:13px;margin:0 0 16px;">'+intro+'</p>'+
    llMailMeta(list)+
    '<table style="width:100%;border-collapse:collapse;"><tr>'+
    '<th '+LL_MAIL_TH+'>Товарна единица</th><th '+LL_MAIL_TH+'>Стокова №</th>'+
    '<th '+LL_MAIL_TH+'>По листа за</th><th '+LL_MAIL_TH+'>Стоката е за</th><th '+LL_MAIL_TH+'>Коментар</th></tr><tr>'+
    '<td '+LL_MAIL_TD+'><b>'+esc(llKindLabel(it))+'</b></td>'+
    '<td '+LL_MAIL_TD+'>'+(it.purchase_doc ? esc(it.purchase_doc) : 'без')+'</td>'+
    '<td '+LL_MAIL_TD+'>'+esc(it.store_name || '—')+'</td>'+
    '<td '+LL_MAIL_TD+'><b>'+esc(it.wrong_store || '—')+'</b></td>'+
    '<td '+LL_MAIL_TD+'>'+esc(it.wrong_store_note || '—')+
      '<div style="font-size:10.5px;color:#64748b;">'+esc(it.wrong_store_by || '—')+
      (it.wrong_store_at ? ' · '+llFmtStamp(it.wrong_store_at) : '')+'</div></td></tr>';
  if(it.wrong_store_done_at){
    body += '<tr><td colspan="5" style="padding:6px 7px;font-size:12px;border:1px solid #e2e8f0;background:#f0fdf4;">✅ Уредено: <b>'+
      esc(it.wrong_store_done_note || '—')+'</b> · '+esc(it.wrong_store_done_by || '—')+' · '+llFmtStamp(it.wrong_store_done_at)+'</td></tr>';
  }
  body += '</table>'+llMailBtn();
  return emailWrap(body, 'Товарен лист · ТеМАХ Вътрешна платформа');
}
function llNotifyWrongStore(it){
  var list = llStoreLists.find(function(x){ return String(x.id) === String(it.list_id); }) ||
             llLists.find(function(x){ return String(x.id) === String(it.list_id); });
  if(!list) return Promise.resolve(null);
  var wh = list.warehouse || '', from = it.store_name || '', target = it.wrong_store || '';
  var dateTxt = fmtDate(list.list_date);
  var title = '🔀 Товар за ' + target + ' при ' + from;
  var msg = 'Товарен лист ' + dateTxt + ' от ' + wh + ' · ' + (it.wrong_store_note || '');
  var subject = 'Товар за друг обект: ' + from + ' → ' + target + ' · товарен лист ' + dateTxt;
  return Promise.all([llStoreEmails([wh, target]), llRegionalEmails(from)]).then(function(r){
    var to = [];
    [r[0][wh] || [], r[1], r[0][target] || []].forEach(function(a){
      a.forEach(function(e){ if(to.indexOf(e) < 0) to.push(e); });
    });
    return Promise.all([
      llPushTo(wh, title, msg),
      llPushTo(target, title, msg),
      llMailTo(to, subject, function(){
        return llWrongMailHtml(list, it, '🔀 Товар за друг обект', '#6d28d9',
          '<b>'+esc(from)+'</b> е получил по товарния лист стока, която е за <b>'+esc(target)+'</b>. Складът трябва да я уреди.');
      })
    ]);
  }).then(function(r){
    /* Писмото е основният канал (складът, регионалният и обектът са в него). */
    if(!r[2].ok || (!r[0].ok && !r[1].ok)){
      console.error('llNotifyWrongStore: известието не тръгна изцяло', r);
      toast('⚠️ Отбелязано, но известието до ' + (wh || 'склада') + ' не тръгна' +
        (!r[2].ok ? ' (имейл: ' + ((r[2].data || {}).message || r[2].status || 'грешка') + ')' : ''), '#d97706');
    }
    return { pushWh: r[0], pushTarget: r[1], mail: r[2] };
  }).catch(function(err){
    console.error('llNotifyWrongStore: грешка', err);
    toast('⚠️ Отбелязано, но известието не тръгна', '#d97706');
    return null;
  });
}
function llNotifyWrongSettled(list, it){
  var store = it.store_name || '';
  var dateTxt = fmtDate(list.list_date);
  var title = '✅ Уреден товар за ' + (it.wrong_store || '');
  var msg = 'Товарен лист ' + dateTxt + ' · ' + (it.wrong_store_done_note || '');
  var subject = 'Уреден товар за друг обект · товарен лист ' + dateTxt;
  return llStoreEmails([store]).then(function(by){
    return Promise.all([
      llPushTo(store, title, msg),
      llMailTo(by[store] || [], subject, function(){
        return llWrongMailHtml(list, it, '✅ Товарът за друг обект е уреден', '#16a34a',
          'Складът е уредил стоката за <b>'+esc(it.wrong_store || '')+'</b>, отбелязана от <b>'+esc(store)+'</b>.');
      })
    ]);
  }).then(function(r){
    if(!r[0].ok && !r[1].ok){
      console.error('llNotifyWrongSettled: известието не тръгна', store, r);
      toast('⚠️ Уредено, но известието до ' + store + ' не тръгна', '#d97706');
    }
    return { push: r[0], mail: r[1] };
  }).catch(function(err){
    console.error('llNotifyWrongSettled: грешка', err);
    return null;
  });
}

/* Обектът приключва СВОЕТО приемане. Листът се затваря само ако и другите
   обекти по него са приключили — това решава llAutoDoneList() със заявка,
   не от llStoreItems (чуждите редове са невидими тук). */
function llFinishReceiving(listId){
  var mine = llStoreItemsOf(listId);
  if(!mine.length) return;
  var left = llLiveRows(mine).filter(function(i){ return !llHandled(i); }).length;
  if(left){ toast('Отметни всеки ред като получен, неполучен или за друг обект','#d97706'); return; }
  /* Чакащ одобрение ред НЕ спира приключването (13.11.2026, заменя гейта от
     Пакет Г2): той е received:true и се брои като получен при избора
     done/partial. Решението по него идва и след затварянето. */
  var l = llStoreLists.find(function(x){ return String(x.id) === String(listId); });
  var was = l && l.status;
  llAutoDoneList(listId).then(function(){
    /* Листът обслужва няколко обекта. Приключи ли този пръв, статусът не се
       мести — llAutoDoneList мълчи, защото няма какво да запише. Без реда
       долу човекът натиска бутон и НИЩО не се случва на екрана, тоест
       натиска пак. Съобщението е единственото, което го различава от провал. */
    if(l && l.status === was){
      toast('Готово за този обект. Листът чака и останалите обекти.','#2563eb');
    }
    renderLoadingLists();
  });
}

/* ─── СЛЕД ОТМЯТАНЕ: ДОКУМЕНТЪТ И ЛИСТЪТ ────────────────────
   Документът, който редът изчиства, е clears_doc, ако е зададен - иначе
   собствената му стокова. Точно затова полето съществува: палет по покупка А
   понякога изчиства покупка Б. */
/* Едно определение на маркера: показва се в реда на магазина, в заглавния
   ред на палета и в прегледа на склада. Три копия щяха да се разминат. */
function llPartialBadge(){
  return '<span data-partial="1" title="Само част от документа тръгва с този товар — той остава чакащ в Стока на път" style="background:#fffbeb;color:#92400e;border:1px solid #fde68a;border-radius:20px;padding:1px 7px;font-size:10px;font-weight:700;white-space:nowrap;">частично</span>';
}
function llItemDocKey(it){
  return (it && (it.clears_doc || it.purchase_doc)) || null;
}
function llAfterReceive(items){
  if(!items || !items.length){ renderLoadingLists(); return; }
  /* Ред от Трансфери → „Получен" и там (18.12.2026). Не спира затварянето. */
  llTrfOnStoreMark(items, 'received');
  var listId = items[0].list_id;
  var seen = {}, docs = [];
  items.forEach(function(it){
    var doc = llItemDocKey(it);
    if(!doc) return;                      /* ред без документ - няма какво да се затваря */
    var k = JSON.stringify([doc, it.store_name || '']);
    if(seen[k]) return;
    seen[k] = 1;
    docs.push({ doc:doc, store:it.store_name || '', listId:it.list_id });
  });
  Promise.all(docs.map(llAutoCloseDoc))
    .then(function(){ return llAutoDoneList(listId); })
    .then(function(){ renderLoadingLists(); });
}
function llAutoCloseDoc(d){
  /* Документът се затваря чак когато ВСИЧКИ негови редове по този лист и за
     този обект са получени. Един палет от пет не значи, че доставката е приета. */
  /* Отхвърленият ред не участва: той не е част от доставката. */
  var siblings = llLiveRows(llStoreItemsOf(d.listId)).filter(function(i){
    return (i.store_name || '') === d.store && llItemDocKey(i) === d.doc;
  });
  if(!siblings.length || !siblings.every(function(i){ return i.received; })) return Promise.resolve();
  /* Частична пратка: получен е ПАЛЕТЪТ, не документът. Останалото още пътува,
     затова редът в „Стока на път" стои чакащ. Проверката е по КОЙ ДА Е ред на
     документа — складът отмята частичността на цялата пратка, но ред, дошъл от
     по-ранна редакция, може да е останал без отметка. */
  if(siblings.some(function(i){ return i.partial; })){
    toast('📦 Палетът е приет; документ '+d.doc+' остава чакащ (частична пратка)','#d97706');
    return Promise.resolve();
  }
  var f = 'purchase_doc=eq.'+encodeURIComponent(d.doc)+
          '&store_name=eq.'+encodeURIComponent(d.store)+'&status=eq.pending&archived_at=is.null';
  /* Първо ПИТАМЕ има ли какво да се затваря. sbPatch праща
     Prefer: return=minimal без count=exact, тоест res.count е null и "нула
     засегнати реда" е неразличимо от успех - а документ, който вече не е
     pending, не бива да ражда съобщение. */
  return sbGet('goods_transit', f+'&select=id&limit=1').then(function(rows){
    if(!Array.isArray(rows) || !rows.length) return;   /* вече не е pending - тихо */
    /* Същата конвенция като tSetStatus() в transit.js: status + updated_by +
       updated_at. transit.js НЕ се пипа - само се следва. */
    /* Прието затваря реда, тоест „проверено, не е пристигнало" вече не
       описва нищо — същото правило като tMarkStatus() в transit.js. */
    return sbPatch('goods_transit', f, {
      status: 'received',
      reviewed_at: null,
      reviewed_by: null,
      updated_by: llActor(),
      updated_at: new Date().toISOString()
    }).then(function(res){
      if(!res.ok){
        /* Палетът Е получен - това е факт и не се отменя заради провалил се
           втори запис. Но документът стои отворен и човекът трябва да го ВИДИ. */
        siblings.forEach(function(i){ llDocFailures[i.id] = true; });
        console.error('llAutoCloseDoc: документът НЕ беше затворен', d.doc, res.error);
        toast('⚠️ Документ '+d.doc+' НЕ беше затворен: '+sbErrMsg(res),'#dc2626');
        return;
      }
      siblings.forEach(function(i){ delete llDocFailures[i.id]; });
      toast('📦 Стоков документ '+d.doc+' е приет в Стока на път');
    });
  });
}
/* Листът се затваря, когато ВСЕКИ ред на ВСИЧКИ обекти е ОБРАБОТЕН — получен
   ИЛИ неполучен. Дотук условието беше „всички received" и лист с една липса
   не настъпваше никога.

   Има ли поне една липса, статусът е 'partial', не 'done': складът търси
   точно тези листи, а done би ги скрил сред приетите без забележка.

   Желаният статус се СМЯТА и се сравнява с текущия, вместо да има изход
   „вече е приключен". Иначе „↩ Отмени" върху липса по вече partial лист би
   оставил статуса partial завинаги — редът се получава по-късно, липси вече
   няма, а листът продължава да твърди обратното. */
function llAutoDoneList(listId){
  /* И llLists (18.11.2026, ll-nahodki т.7): решението по извънреден ред идва
     и от изгледа на склада / регионалния / admin, а там листът е в llLists,
     не в llStoreLists — функцията излизаше тихо и листът оставаше „изпратен".
     Проверката по-долу и без това е със заявка за ВСИЧКИ редове на листа. */
  var l = llStoreLists.find(function(x){ return String(x.id) === String(listId); }) ||
          llLists.find(function(x){ return String(x.id) === String(listId); });
  if(!l || l.status === 'draft') return Promise.resolve();
  /* Обектът вижда САМО своите редове, затова проверката е със заявка, не от
     llStoreItems: другите обекти на същия лист са невидими тук и листът би
     се приключвал още на първия готов обект. */
  return sbGet('loading_list_items','list_id=eq.'+listId+'&select=id,received,missing,wrong_store,approval_status').then(function(all){
    if(!Array.isArray(all) || !all.length) return;
    /* Ред, който чака одобрение, НЕ държи листа отворен (решение на Тенчо
       13.11.2026, заменя гейта от Пакет Г2). Той е received:true, тоест се
       брои като получен; писмото при затварянето го маркира „⏳ чака
       одобрение", а решението идва после — llDecideRow не гледа статуса на
       листа. Отхвърли ли се след това, редът излиза от llLiveRows и
       llDecideRow вика пак тази функция — статусът се преизчислява от
       останалите редове (изходът при l.status === want пази от второ писмо). */
    var rows = llLiveRows(all);
    if(!rows.length) return;
    if(!rows.every(llHandled)) return;
    /* „🔀 За друг обект" (17.11.2026) прави листа partial като липсата:
       стоката не е приета от обекта по листа. */
    var want = rows.some(function(r){ return r.missing || r.wrong_store; }) ? 'partial' : 'done';
    if(l.status === want) return;
    return sbPatch('loading_lists','id=eq.'+listId,{status:want, done_at:new Date().toISOString()}).then(function(res){
      if(!res.ok){ toast('⚠️ Листът НЕ беше приключен: '+sbErrMsg(res),'#dc2626'); return; }
      l.status = want;
      toast(want === 'partial'
        ? (rows.some(function(r){ return r.missing; })
          ? '⛔ Товарният лист е приключен с липси'
          : '🔀 Товарният лист е приключен — с товар за друг обект')
        : '✅ Товарният лист е приключен');
      /* Тук смяната Е реална: горе има изход при l.status === want. */
      llNotifyClosed(l);
    });
  });
}

/* ══════════════════════════════════════════════════════════
   PDF НА ТОВАРНИЯ ЛИСТ

   Печатът (llRenderPrint) е HTML в страницата и минава през диалога на
   браузъра. За имейла и за „свали го на телефона" трябва ФАЙЛ, затова тук е
   втори път до същото съдържание — с jsPDF.

   ДВЕ ВЪНШНИ ЗАВИСИМОСТИ, И ДВЕТЕ ЛЕНИВИ:
     · jsPDF от cdnjs — 4.2.1, с integrity (SRI). Зарежда се при ПЪРВОТО
       поискване на PDF, както html5-qrcode при първото сканиране.
     · шрифт с кирилица — fonts/Roboto-Regular.ttf от репото. Вградените в
       jsPDF шрифтове са WinAnsi: без този файл целият документ излиза с
       въпросителни, БЕЗ да гръмне. Точно затова шрифтът е в репото, а не на
       CDN, и точно затова провалът му отменя PDF-а вместо да го пусне
       нечетим.

   ПРОВАЛЪТ НЕ СПИРА ПИСМОТО. Листът е изпратен; липсващото приложение е
   по-малката щета от неизпратено известие (llNotifySent). */
var LL_PDF_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/4.2.1/jspdf.umd.min.js';
var LL_PDF_SRI = 'sha512-plOdviVmws4Y3JAvbnpfKb2hVxKM1lCwsi3vmElYRj+tiDLffZ4FVUj5a8vyKJ9pIgl8JCAHEJ4D1iUKBecswg==';
var LL_PDF_FONT_URL  = 'fonts/Roboto-Regular.ttf';
var LL_PDF_FONT_FILE = 'Roboto-Regular.ttf';
var LL_PDF_FONT_NAME = 'Roboto';
var llPdfLibPromise = null;   /* зареждането на jsPDF — едно за сесията */
var LL_PDF_TIMEOUT = 20000;   /* таван на цялото генериране (мс) */
var llPdfFontPromise = null;  /* шрифтът като base64 — едно за сесията */

/* Обещание със срок. Отменя се с изрична грешка, за да се види в toast-а
   каква е причината, вместо да виси мълчаливо. */
function llPdfTimeout(promise, ms, what){
  return new Promise(function(resolve, reject){
    var done = false;
    var t = setTimeout(function(){
      if(done) return;
      done = true;
      reject(new Error(what + ' не се зареди навреме'));
    }, ms);
    promise.then(function(v){
      if(done) return;
      done = true; clearTimeout(t); resolve(v);
    }, function(e){
      if(done) return;
      done = true; clearTimeout(t); reject(e);
    });
  });
}
function llPdfCtor(){
  return (window.jspdf && window.jspdf.jsPDF) || window.jsPDF || null;
}
function llLoadPdfLib(){
  if(llPdfCtor()) return Promise.resolve(true);
  if(llPdfLibPromise) return llPdfLibPromise;
  llPdfLibPromise = new Promise(function(resolve, reject){
    var s = document.createElement('script');
    s.src = LL_PDF_LIB;
    s.setAttribute('integrity', LL_PDF_SRI);
    s.setAttribute('crossorigin', 'anonymous');
    s.setAttribute('referrerpolicy', 'no-referrer');
    s.onload = function(){ llPdfCtor() ? resolve(true) : reject(new Error('jsPDF не се появи')); };
    /* Провалът НЕ остава кеширан — мрежата на склада идва и си отива. */
    s.onerror = function(){ llPdfLibPromise = null; reject(new Error('jsPDF не се зареди')); };
    document.head.appendChild(s);
  });
  return llPdfLibPromise;
}
/* Шрифтът: fetch → blob → base64. През FileReader, а не btoa(String.fromCharCode…)
   — вторият хвърля „Maximum call stack size exceeded" при 142 KB наведнъж. */
function llPdfFont(){
  if(llPdfFontPromise) return llPdfFontPromise;
  llPdfFontPromise = fetch(LL_PDF_FONT_URL).then(function(r){
    if(!r.ok) throw new Error('шрифтът не се зареди (HTTP ' + r.status + ')');
    return r.blob();
  }).then(function(b){
    return new Promise(function(resolve, reject){
      var fr = new FileReader();
      fr.onload = function(){
        var s = String(fr.result || '');
        var i = s.indexOf('base64,');
        if(i < 0) return reject(new Error('шрифтът не се прочете'));
        resolve(s.slice(i + 7));
      };
      fr.onerror = function(){ reject(new Error('шрифтът не се прочете')); };
      fr.readAsDataURL(b);
    });
  }).catch(function(e){
    llPdfFontPromise = null;   /* и тук провалът не се кешира */
    throw e;
  });
  return llPdfFontPromise;
}

/* Име на файла: ASCII. Кирилицата в име на приложение минава през различни
   кодирания при различните пощи и стига до получателя като „=?UTF-8?…" или
   като въпросителни; латиницата стига навсякъде еднаква. */
var LL_TRANSLIT = {
  а:'a', б:'b', в:'v', г:'g', д:'d', е:'e', ж:'zh', з:'z', и:'i', й:'y',
  к:'k', л:'l', м:'m', н:'n', о:'o', п:'p', р:'r', с:'s', т:'t', у:'u',
  ф:'f', х:'h', ц:'ts', ч:'ch', ш:'sh', щ:'sht', ъ:'a', ь:'y', ю:'yu', я:'ya'
};
function llTranslit(txt){
  var out = '';
  String(txt == null ? '' : txt).toLowerCase().split('').forEach(function(ch){
    if(LL_TRANSLIT[ch]) out += LL_TRANSLIT[ch];
    else if(/[a-z0-9]/.test(ch)) out += ch;
    else out += '-';
  });
  return out.replace(/-+/g, '-').replace(/^-|-$/g, '') || 'list';
}
function llPdfName(list, store){
  return 'tovaren-list-' + String(list.list_date || '').slice(0, 10) + '-' +
    llTranslit(store || list.warehouse || '') + '.pdf';
}

/* Документът. Подредбата е като печата: обект, после палет, после позиция;
   артикулите — под своя ред. */
function llPdfRows(items, storeFilter){
  /* Отхвърленият ред НЕ влиза в бланката (Пакет Г2). */
  return llLiveRows(items).filter(function(i){
    return !storeFilter || i.store_name === storeFilter;
  }).slice().sort(llByStorePallet);
}
function llBuildPdf(list, items, storeFilter){
  return llPdfTimeout(Promise.all([llLoadPdfLib(), llPdfFont()]), LL_PDF_TIMEOUT, 'PDF').then(function(res){
    var Ctor = llPdfCtor();
    if(!Ctor) throw new Error('jsPDF липсва');
    var doc = new Ctor({ unit: 'mm', format: 'a4' });
    doc.addFileToVFS(LL_PDF_FONT_FILE, res[1]);
    doc.addFont(LL_PDF_FONT_FILE, LL_PDF_FONT_NAME, 'normal');
    doc.setFont(LL_PDF_FONT_NAME, 'normal');

    var L = 12, R = 198, y = 16;
    var line = function(txt, size, step){
      doc.setFontSize(size || 10);
      var parts = doc.splitTextToSize(String(txt), R - L);
      for(var k = 0; k < parts.length; k++){
        if(y > 282){ doc.addPage(); doc.setFont(LL_PDF_FONT_NAME, 'normal'); y = 16; }
        doc.text(parts[k], L, y);
        y += (step || 5);
      }
    };
    line('ТОВАРЕН ЛИСТ' + (storeFilter ? ' — ' + storeFilter : ''), 15, 7);
    line('Склад изпращач: ' + (list.warehouse || '—'), 10, 5);
    line('Дата на товарене: ' + fmtDate(list.list_date), 10, 5);
    line('Товарил: ' + (list.executed_by || '—'), 10, 5);
    if(list.comment) line('Коментар: ' + list.comment, 10, 5);
    /* „Общ камион“ (18.12.2026) — същият текст като в печата. */
    if(llTruckPartner(list)) line(llTruckText(llTruckPartner(list).other), 10, 5);
    y += 2;

    var rows = llPdfRows(items, storeFilter);
    var trfTops = llTrfTopMap(rows);
    if(!rows.length) line('Листът няма редове.', 10, 5);
    var n = 0;
    var pdfRow = function(it, lead){
      /* При извънгабаритния коментарът вече е до вида — втори път би бил шум. */
      if(it.warehouse_comment && !llIsOversize(it.kind)) line('    коментар склад: ' + it.warehouse_comment, 9, 4.5);
      llNestedGroups(it.nested_codes).forEach(function(g){ line('    стока в стока: ' + g.join(' / ') + ' — отворете кашона', 9, 4.5); });
      (it.products || []).forEach(function(p){
        line('    · ' + p.sap_code + '  ' + p.product_name +
          '  —  ' + llFmtQty(p.qty) + ' ' + (p.unit || '') +
          (p.cartons != null ? '  (' + p.cartons + ' каш.)' : ''), 9, 4.5);
      });
    };
    llPalletGroups(rows).forEach(function(g){
      var f = g.rows[0];
      /* Единицата има ЕДНО заглавие, документите ѝ — отдолу, по един ред; и
         без номер (насип): „N. Насип · Монтана · изходящи: …". */
      if(llIsHeaded(f) || llIsUnnumberedUnit(f)){
        n++;
        line(n + '. ' + llGroupHeading(g.rows) +
          (llIsOversize(f.kind) && f.warehouse_comment ? ' — ' + f.warehouse_comment : ''), 11, 5.5);
        g.rows.forEach(function(it){
          if(trfTops[String(it.id)]) line('    ' + trfTops[String(it.id)] + (it.purchase_doc ? '  · стокова ' + it.purchase_doc : ''), 10, 5);
          else line('    изходящ № ' + (it.purchase_doc || 'без') + (it.partial ? '  (частично)' : ''), 10, 5);
          pdfRow(it);
        });
        y += 1.5;
        return;
      }
    });
    y += 4;
    /* „Проверено" преди „Товарил" — проверката преди тръгване (12.11.2026).
       В PDF-а е вграден само Roboto normal, затова думата се удебелява с
       контур върху същия текст, на същото място (дебелината по подразбиране,
       0,2 мм — тя не се пипа, за да не се отрази на нищо след това).
       Двата реда (Проверено / Товарил + Приел) се пазят ЗАЕДНО: ако вторият
       не би се побрал на листа, нов лист ПРЕДИ „Проверено" (решение 12.11.2026).
       Прагът е същият като в line(): ред се пише, докато y <= 282. */
    if(y + 5 > 282){ doc.addPage(); doc.setFont(LL_PDF_FONT_NAME, 'normal'); y = 16; }
    line('Проверено (снабдител / началник склад): имена ............................  подпис ............................', 10, 5);
    doc.text('Проверено', L, y - 5, { renderingMode: 'fillThenStroke' });
    line('Товарил: ............................        Приел: ............................', 10, 5);

    /* datauristring е „data:application/pdf;filename=…;base64,AAAA" — взима
       се ПОСЛЕДНОТО „base64,", защото в началото има и filename с точки. */
    var uri = String(doc.output('datauristring') || '');
    var at = uri.lastIndexOf('base64,');
    if(at < 0) throw new Error('PDF-ът не се получи');
    return { filename: llPdfName(list, storeFilter), base64: uri.slice(at + 7) };
  });
}

/* „⬇ PDF" — сваля файла на устройството. Същият генератор като приложението
   в писмото: един източник, за да не се разминат. */
function llDownloadPdf(listId, storeFilter){
  var l = llLists.find(function(x){ return String(x.id) === String(listId); }) ||
          llStoreLists.find(function(x){ return String(x.id) === String(listId); });
  if(!l){ toast('Товарният лист не е намерен','#dc2626'); return Promise.resolve(false); }
  var items = llItemsOf(listId);
  if(!items.length) items = llStoreItemsOf(listId);
  toast('⏳ Готви се PDF…');
  return llBuildPdf(l, items, storeFilter || '').then(function(pdf){
    var a = document.createElement('a');
    a.href = 'data:application/pdf;base64,' + pdf.base64;
    a.download = pdf.filename;
    document.body.appendChild(a);
    a.click();
    if(a.parentNode) a.parentNode.removeChild(a);
    toast('⬇ ' + pdf.filename);
    return true;
  }).catch(function(e){
    console.error('llDownloadPdf', e);
    toast('PDF не се получи: ' + (e && e.message ? e.message : e), '#dc2626');
    return false;
  });
}

/* ══════════════════════════════════════════════════════════
   ИЗВЕСТИЯ ПО ТОВАРНИТЕ ЛИСТИ

   Дотук листът тръгваше мълчаливо: обектът разбираше, че има товар, само ако
   сам отвореше таба, а складът разбираше как е минало приемането — никога.
   Моментите, в които има какво да се каже, са точно два: изпращането и
   приключването.

   ЗАЩО ОТ БРАУЗЪРА, А НЕ ОТ bulletin-notify (CLAUDE.md т.14)
   Правилото там забранява известие, което тръгва „защото някой е отворил
   таб" — такова зависи от това кой е влязъл, отива до всички и не знае колко
   е часът. Тук нито едно от трите не важи: тръгва от ЧОВЕШКО ДЕЙСТВИЕ
   (натиснат бутон или отметнат последен ред), получателят е изведен от самия
   лист, а моментът е самото събитие. Човек, който натиска бутон, е съвсем
   различно нещо от таб, който се отваря.
   Периодичното напомняне — „листът стои неприет 2 работни дни" — НЕ е тук: зад него
   няма човешко действие и живее в bulletin-notify, тема loading_lists_pending.

   ПРОВАЛЪТ НЕ ВРЪЩА СТАТУСА НАЗАД. Листът Е изпратен/приключен — това е факт
   и не се отменя, защото второ, независимо действие не е минало. Жълт toast
   и console.error: човекът трябва да ВИДИ, че известието не е тръгнало, и да
   вдигне телефона. Същото решение като при llAutoCloseDoc() в Пакет А. */

/* Копие на низа от push.js (OS_PORTAL) нарочно: сглобяването на ЛИНК в писмо
   не бива да зависи от това дали push.js е зареден. */
var LL_PORTAL_URL = 'https://tenchotenev13-afk.github.io/Tmax-store-portal/';

/* Редовете, групирани по обект получател. Един лист адресира РАЗНИ обекти и
   всеки получава СВОЯТА част — чужди редове в чуждо писмо са изтичане на
   информация между обекти, не просто шум. */
function llRowsByStore(items){
  var by = {}, order = [];
  (items || []).forEach(function(it){
    var st = it.store_name || '';
    if(!st) return;
    if(!by[st]){ by[st] = { store: st, rows: [] }; order.push(st); }
    by[st].rows.push(it);
  });
  order.sort();
  return order.map(function(k){ return by[k]; });
}

/* Имейлите на активните потребители на изброените обекти, групирани по обект.
   Един обект може да има няколко акаунта (управител + заместник) — всички
   получават. Обект без нито един акаунт връща празен масив и писмо не тръгва. */
function llStoreEmails(stores){
  var list = (stores || []).filter(function(s){ return !!s; });
  if(!list.length) return Promise.resolve({});
  return sbGet('users','active=eq.true&select=email,store_name&store_name=in.('+
      list.map(encodeURIComponent).join(',')+')').then(function(rows){
    var by = {};
    (Array.isArray(rows) ? rows : []).forEach(function(u){
      if(!u.email || !u.store_name) return;
      if(!by[u.store_name]) by[u.store_name] = [];
      if(by[u.store_name].indexOf(u.email) < 0) by[u.store_name].push(u.email);
    });
    return by;
  }).catch(function(){ return {}; });
}

/* ⚠️ pushToStores() при ПРАЗЕН списък пада към pushToAll() — известието би
   отишло до целия портал. Същият капан е описан в push.js при
   pushNewClientOrder/pushInterstoreDiff. Затова празният получател се спира
   ТУК, преди извикването, а не се разчита на pushToStores. */
function llPushTo(store, title, msg){
  var t = String(store || '').trim();
  if(!t) return Promise.resolve({ ok:false, status:0, data:{ message:'Няма получател' } });
  if(typeof pushToStores !== 'function'){
    return Promise.resolve({ ok:false, status:0, data:{ message:'push.js не е зареден' } });
  }
  return pushToStores([t], title, msg);
}
/* „Няма имейл" е ОТДЕЛНО от провал — виж llNotifySent(). Низът се сверява по
   стойност, затова се пипа само заедно с проверката там.

   htmlFn е ФУНКЦИЯ, не готов низ: сглобяването минава през emailWrap() от
   email.js и няма смисъл да се прави, преди да е ясно, че изобщо има кому да
   се прати. Така обект без акаунт не плаща за таблица, която никой няма да
   види, а липсващ email.js връща подреден отговор вместо ReferenceError по
   средата на известието. */
function llMailTo(emails, subject, htmlFn, attachments){
  var to = (emails || []).filter(function(e){ return !!e; });
  if(!to.length) return Promise.resolve({ ok:false, status:0, data:{ message:'Няма имейл' } });
  if(typeof sendEmail !== 'function' || typeof emailWrap !== 'function'){
    return Promise.resolve({ ok:false, status:0, data:{ message:'email.js не е зареден' } });
  }
  /* Празен масив НЕ се подава: sendEmail слага attachments само при дължина,
     но по-малко полета в тялото значи по-малко за грешене. */
  return (attachments && attachments.length)
    ? sendEmail(to, subject, htmlFn(), { attachments: attachments })
    : sendEmail(to, subject, htmlFn());
}

/* ─── HTML на писмата ───────────────────────────────────────
   emailWrap() идва от email.js и дава рамката (заглавка, footer, стилове).
   Таблиците долу са inline-стилизирани: имейл клиентите режат <style> блока
   в <head> при препращане, а бланка без рамки е нечетима. */
var LL_MAIL_TH = 'style="text-align:left;padding:5px 7px;font-size:11px;font-weight:700;color:#475569;background:#f1f5f9;border:1px solid #e2e8f0;"';
var LL_MAIL_TD = 'style="padding:5px 7px;font-size:12px;border:1px solid #e2e8f0;vertical-align:top;"';

function llMailMeta(list){
  var row = function(k, v){
    return '<tr><td style="padding:2px 10px 2px 0;font-size:12px;color:#64748b;">'+k+'</td>'+
           '<td style="padding:2px 0;font-size:12px;font-weight:600;">'+v+'</td></tr>';
  };
  var h = '<table style="border-collapse:collapse;margin-bottom:14px;">'+
    row('Склад:', esc(list.warehouse || '—'))+
    row('Дата на товарене:', fmtDate(list.list_date))+
    row('Товарил:', esc(list.executed_by || '—'))+
    '</table>';
  if(list.comment){
    h += '<div style="background:#f8fafc;border-left:3px solid #2563eb;padding:8px 12px;'+
      'border-radius:0 6px 6px 0;font-size:12.5px;margin-bottom:14px;">&#128172; '+esc(list.comment)+'</div>';
  }
  return h;
}
function llMailBtn(){
  return '<div style="text-align:center;margin-top:18px;">'+
    '<a href="'+LL_PORTAL_URL+'" style="display:inline-block;background:#2563eb;color:#fff;'+
    'padding:10px 20px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;">'+
    'Отвори портала &rarr;</a></div>';
}

/* Писмото ДО ОБЕКТА при изпращане — САМО неговите редове. */
function llSentHtmlFor(list, store, rows, nPhotos){
  var trfTops = llTrfTopMap(rows);
  var body = '<h2 style="color:#0f172a;margin:0 0 4px;font-size:19px;">🚛 Нов товарен лист</h2>'+
    '<p style="color:#64748b;font-size:13px;margin:0 0 16px;">За <b>'+esc(store)+'</b> · '+
      llPalletGroups(rows).length+' товарни единици ('+rows.length+' реда)</p>'+
    llMailMeta(list);
  body += '<table style="width:100%;border-collapse:collapse;"><tr>'+
    '<th '+LL_MAIL_TH+'>Товарна единица</th><th '+LL_MAIL_TH+'>Стокова №</th>'+
    '<th '+LL_MAIL_TH+'>Коментар склад</th></tr>';
  rows.slice().sort(llByPosition).forEach(function(it){
    body += '<tr>'+
      '<td '+LL_MAIL_TD+'><b>'+esc(llKindLabel(it))+'</b>'+llTrfTopHtml(trfTops, it)+
        (llIsOversize(it.kind) && it.warehouse_comment
          ? '<div style="font-size:10.5px;color:#475569;font-weight:600;">'+esc(it.warehouse_comment)+'</div>' : '')+'</td>'+
      '<td '+LL_MAIL_TD+'>'+(it.purchase_doc ? esc(it.purchase_doc) : 'без')+
        (it.partial ? '<div style="font-size:10px;color:#92400e;">частично</div>' : '')+'</td>'+
      '<td '+LL_MAIL_TD+'>'+esc(it.warehouse_comment || '—')+llNestedBadgeHtml(it.nested_codes)+'</td></tr>';
    /* Какво има на палета — компактно и сиво: писмото е „идва товар", не
       опис; описът е на хартия върху самия палет. Отделен ред с colspan,
       за да не разтяга колоните на таблицата с дълги имена. */
    if((it.products || []).length){
      body += '<tr><td colspan="3" style="padding:3px 7px 7px 18px;font-size:11px;color:#64748b;border:1px solid #e2e8f0;border-top:none;line-height:1.5;">'+
        it.products.map(function(p){
          return esc(p.sap_code)+' · '+esc(p.product_name)+' — '+llFmtQty(p.qty)+' '+esc(p.unit || '')+
            (p.cartons != null ? ' ('+p.cartons+' каш.)' : '');
        }).join('<br>')+'</td></tr>';
    }
  });
  body += '</table>';
  if(nPhotos){
    body += '<div style="margin-top:14px;background:#f8fafc;border-left:3px solid #2563eb;padding:8px 12px;'+
      'border-radius:0 6px 6px 0;font-size:12.5px;">&#128247; '+nPhotos+
      (nPhotos === 1 ? ' снимка на натоварването' : ' снимки на натоварването')+
      ' — виж ги в портала и ги сравни с това, което пристига.</div>';
  }
  body += llMailBtn();
  return emailWrap(body, 'Товарен лист · ТеМАХ Вътрешна платформа');
}

/* Писмото ДО СКЛАДА при приключване — ВСИЧКИ редове, по обекти. Складът е
   изпращачът: за него въпросът не е „какво получих", а „как мина курсът". */
function llClosedHtmlFor(list, items){
  items = llLiveRows(items);   /* отхвърленият ред не влиза в писмото (Г2) */
  var trfTops = llTrfTopMap(items);
  var c = llCounts(items);
  var miss = c.missing > 0;
  /* От 13.11.2026 листът се затваря и с извънреден ред, който чака одобрение.
     Писмото е за склада — той (или регионалният) решава по реда, затова
     броят стои до брояча, а редът е маркиран в таблицата. */
  var apr = items.filter(llRowPending).length;
  /* „🔀 За друг обект" (17.11.2026): брои се до брояча, а редът носи и
     дали складът го е уредил. */
  var wrongOpen = items.filter(llWrongOpen).length;
  var body = '<h2 style="color:'+(miss?'#b91c1c':(c.wrong?'#6d28d9':'#16a34a'))+';margin:0 0 4px;font-size:19px;">'+
      (miss ? '⛔ Товарен лист — приключен с липси'
            : (c.wrong ? '🔀 Товарен лист — приключен, с товар за друг обект' : '✅ Товарен лист — приключен'))+'</h2>'+
    '<p style="color:#64748b;font-size:13px;margin:0 0 16px;">получени <b>'+c.received+
      '</b> · неполучени <b style="color:'+(miss?'#b91c1c':'#64748b')+';">'+c.missing+
      '</b>'+(c.wrong ? ' · <b data-ll-mail-wrong="'+c.wrong+'" style="color:#6d28d9;">🔀 '+c.wrong+' за друг обект'+
        (wrongOpen ? ' ('+wrongOpen+' чака склада)' : ' (уредени)')+'</b>' : '')+
      ' от '+c.total+' реда'+
      (apr ? ' · <b data-ll-mail-apr="'+apr+'" style="color:#92400e;">⏳ '+apr+' '+(apr === 1 ? 'ред чака' : 'реда чакат')+' одобрение</b>' : '')+'</p>'+
    (apr ? '<p style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:6px;padding:8px 12px;font-size:12.5px;margin:0 0 14px;">'+
      'Обектът е добавил извънреден ред, по който още никой не е решил. Одобри или отхвърли го в портала — Транспорт → Товарни листи.</p>' : '')+
    llMailMeta(list);
  body += '<table style="width:100%;border-collapse:collapse;"><tr>'+
    '<th '+LL_MAIL_TH+'>Товарна единица</th><th '+LL_MAIL_TH+'>Стокова №</th>'+
    '<th '+LL_MAIL_TH+'>Обект</th><th '+LL_MAIL_TH+'>Резултат</th>'+
    '<th '+LL_MAIL_TH+'>Коментар обект</th></tr>';
  llRowsByStore(items).forEach(function(g){
    g.rows.slice().sort(llByPosition).forEach(function(it){
      /* Червеният ред е СЪДЪРЖАНИЕ, не украса: писмото се чете по диагонал и
         липсата трябва да се хване от първия поглед. */
      var bg = it.missing ? ' style="background:#fef2f2;"'
             : (llRowPending(it) ? ' style="background:#fffbeb;"'
             : (llWrongStore(it) ? ' style="background:#f5f3ff;"' : ''));
      var res = it.received
        ? '<span style="color:#16a34a;font-weight:600;">✅ получено</span>'
        : (it.missing
          ? '<span style="color:#dc2626;font-weight:700;">⛔ НЕПОЛУЧЕНО</span>'
          : (llWrongStore(it)
            ? '<span data-ll-mail-wrong-row="'+(llWrongOpen(it)?'open':'done')+'" style="color:#6d28d9;font-weight:700;">🔀 за '+esc(it.wrong_store)+'</span>'+
              (llWrongOpen(it)
                ? ' <span style="color:#6d28d9;white-space:nowrap;">— чака склада</span>'
                : '<div style="font-size:10.5px;color:#15803d;">✅ уредено: '+esc(it.wrong_store_done_note || '—')+' · '+
                    esc(it.wrong_store_done_by || '—')+(it.wrong_store_done_at ? ' · '+llFmtStamp(it.wrong_store_done_at) : '')+'</div>')
            : '<span style="color:#94a3b8;">не е отметнато</span>'));
      if(llRowPending(it)){
        res += ' <span data-ll-mail-appr="pending" style="color:#92400e;font-weight:700;white-space:nowrap;">⏳ чака одобрение</span>';
      }
      var who = it.received ? it.received_by : (it.missing ? it.missing_by : (it.wrong_store ? it.wrong_store_by : null));
      var when = it.received ? it.received_at : (it.missing ? it.missing_at : (it.wrong_store ? it.wrong_store_at : null));
      if(who || when){
        res += '<div style="font-size:10.5px;color:#64748b;">'+esc(who || '—')+
          (when ? ' · '+llFmtStamp(when) : '')+'</div>';
      }
      body += '<tr'+bg+'>'+
        '<td '+LL_MAIL_TD+'><b>'+esc(llKindLabel(it))+'</b>'+llTrfTopHtml(trfTops, it)+
          (llIsOversize(it.kind) && it.warehouse_comment
            ? '<div style="font-size:10.5px;color:#475569;font-weight:600;">'+esc(it.warehouse_comment)+'</div>' : '')+'</td>'+
        '<td '+LL_MAIL_TD+'>'+(it.purchase_doc ? esc(it.purchase_doc) : 'без')+'</td>'+
        '<td '+LL_MAIL_TD+'>'+esc(it.store_name || '—')+'</td>'+
        '<td '+LL_MAIL_TD+'>'+res+'</td>'+
        '<td '+LL_MAIL_TD+'>'+esc(it.store_comment || '—')+
          (it.wrong_store_note ? '<div style="font-size:11px;color:#6d28d9;">🔀 '+esc(it.wrong_store_note)+'</div>' : '')+'</td></tr>';
    });
  });
  body += '</table>'+llMailBtn();
  return emailWrap(body, 'Товарен лист · ТеМАХ Вътрешна платформа');
}

/* ─── ПРИ ИЗПРАЩАНЕ ────────────────────────────────────────
   Вика се СЛЕД успешния PATCH. Не блокира екрана: бутонът вече е свършил
   работата си, а чакането на push + имейл по обект би замразило интерфейса
   за секунди при лист с десет обекта. */
function llNotifySent(list, items){
  var groups = llRowsByStore(items);
  if(!groups.length) return Promise.resolve([]);
  var dateTxt = fmtDate(list.list_date);
  var wh = list.warehouse || '';
  return llStoreEmails(groups.map(function(g){ return g.store; })).then(function(byStore){
    return Promise.all(groups.map(function(g){
      var units = llPalletGroups(g.rows).length;
      var title = '🚛 Нов товарен лист от ' + wh;
      var msg = units + ' товарни единици · ' + dateTxt +
        '. Отвори Транспорт → Товарни листи.';
      var subject = 'Товарен лист от ' + wh + ' · ' + dateTxt;
      /* Снимките се СПОМЕНАВАТ, не се прикачат: две по 250 KB върху вече
         прикачения PDF правят писмо от около мегабайт към всеки обект, а
         смисълът им е да се сравнят с тези при получаване — което става в
         портала, не в пощата. */
      var nPhotos = llPhotosOf(list.id, 'sent').length;
      /* Бланката като PDF. Провалът ѝ (липсваща библиотека, липсващ шрифт,
         паднала мрежа) НЕ спира писмото — то тръгва без приложение, а
         човекът разбира от жълтия toast долу. */
      var pdf = ((byStore[g.store] || []).length)
        ? llBuildPdf(list, g.rows, g.store).catch(function(e){
            console.error('llNotifySent: PDF', g.store, e);
            return null;
          })
        : Promise.resolve(null);
      return pdf.then(function(file){
        return Promise.all([
          llPushTo(g.store, title, msg),
          llMailTo(byStore[g.store] || [], subject, function(){
            return llSentHtmlFor(list, g.store, g.rows, nPhotos);
          }, file ? [{ filename: file.filename, content: file.base64 }] : null)
        ]).then(function(r){
          return { store: g.store, push: r[0], mail: r[1], pdf: !!file };
        });
      });
    }));
  }).then(function(all){
    /* Обект без нито един активен акаунт НЕ е провал на известието — няма кому
       да се прати. Брои се отделно, за да не вдига тревога за нещо, което се
       оправя в Администрация, а не по телефона. */
    var noMail = function(r){ return (r.mail.data || {}).message === 'Няма имейл'; };
    var bad = all.filter(function(r){ return !r.push.ok && !r.mail.ok && !noMail(r); });
    var missing = all.filter(noMail);
    /* Писмото е стигнало, но без бланката — отделно от провал на известието. */
    var noPdf = all.filter(function(r){ return r.mail.ok && !r.pdf; });
    if(bad.length){
      console.error('llNotifySent: известието не тръгна', bad);
      toast('⚠️ Листът е изпратен, но известието до ' +
        bad.map(function(r){ return r.store; }).join(', ') + ' не тръгна', '#d97706');
    } else if(missing.length){
      toast('⚠️ Листът е изпратен. Без имейл акаунт: ' +
        missing.map(function(r){ return r.store; }).join(', '), '#d97706');
    } else if(noPdf.length){
      toast('⚠️ Писмото тръгна БЕЗ PDF към ' +
        noPdf.map(function(r){ return r.store; }).join(', '), '#d97706');
    }
    return all;
  });
}

/* ─── ПРИ ПРИКЛЮЧВАНЕ ──────────────────────────────────────
   ЕДИН helper за двата пътя — автоматичния (последният ред на последния
   обект) и ръчния бутон на склада. Две копия щяха да се разминат при първата
   промяна на текста, а разминаването тук не гърми: складът просто получава
   различно писмо според това кой е затворил листа.

   Вика се САМО когато статусът РЕАЛНО е сменен. Извикване „за всеки случай"
   би пращало писмо при всяко отмятане по вече приключен лист.

   Редовете се ТЕГЛЯТ, не се подават: от магазинската страна llStoreItems
   съдържа само моите редове, а писмото до склада е за целия курс. */
function llNotifyClosed(list){
  if(!list || !list.id) return Promise.resolve(null);
  var wh = list.warehouse || '';
  var failed = function(){
    toast('⚠️ Листът е приключен, но известието до ' + (wh || 'склада') + ' не тръгна', '#d97706');
  };
  return sbGet('loading_list_items','list_id=eq.'+list.id+'&order=position.asc').then(function(rows){
    var items = Array.isArray(rows) ? rows : [];
    var c = llCounts(items);
    var miss = c.missing > 0;
    var dateTxt = fmtDate(list.list_date);
    var title = miss
      ? '⛔ Товарен лист ' + dateTxt + ' — с липси'
      : (c.wrong ? '🔀 Товарен лист ' + dateTxt + ' — с товар за друг обект'
                 : '✅ Товарен лист ' + dateTxt + ' приключен');
    var apr = llLiveRows(items).filter(llRowPending).length;
    var msg = 'получени ' + c.received + ' · неполучени ' + c.missing +
      (c.wrong ? ' · 🔀 ' + c.wrong + ' за друг обект' : '') + ' от ' + c.total +
      (apr ? ' · ⏳ ' + apr + ' чака одобрение' : '');
    var subject = (miss ? 'Товарен лист с ЛИПСИ · '
      : (c.wrong ? 'Товарен лист с товар за друг обект · ' : 'Товарен лист приключен · ')) + dateTxt;
    return llStoreEmails([wh]).then(function(byStore){
      return Promise.all([
        llPushTo(wh, title, msg),
        llMailTo(byStore[wh] || [], subject, function(){ return llClosedHtmlFor(list, items); })
      ]);
    }).then(function(r){
      if(!r[0].ok && !r[1].ok){
        console.error('llNotifyClosed: известието до склада не тръгна', wh, r);
        failed();
      }
      return { push: r[0], mail: r[1] };
    });
  }).catch(function(err){
    console.error('llNotifyClosed: грешка', err);
    failed();
    return null;
  });
}

/* ─── ИЗБОР НА СКЛАД (само за admin/logistics без склад) ────── */
/* Изпращачът е само логистичен склад (Теодор, 28.09.2026) — изборът е между
   двата. Складовият потребител не избира: llActiveWarehouse() връща неговия. */
function llWarehouseSelectHtml(){
  if(isLogisticsWarehouseUser()) return '';
  var opt = function(w){
    return '<option'+(w===llWarehouse?' selected':'')+'>'+esc(w)+'</option>';
  };
  return '<select id="ll-wh" class="fi" onchange="llSetWarehouse(this.value)" style="max-width:260px;display:inline-block;width:auto;">'+
    '<option value="">-- Избери изпращач --</option>'+
    LOGISTICS_WAREHOUSES.map(opt).join('')+
    '</select>';
}
function llSetWarehouse(v){
  llWarehouse = v || '';
  llLists = []; llItems = [];
  loadLoadingLists();
}

/* Черновата е работен документ на склада — обектите не я виждат изобщо
   (llLoadStoreSide пуска само sent/done/partial). Това не личи отникъде и
   складът пита „защо не го виждат"; надписът отговаря, преди да се попита. */
function llDraftNoticeHtml(){
  return '<div data-ll-draft-notice="1" style="background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;border-radius:8px;padding:9px 12px;margin-bottom:12px;font-size:12.5px;">'+
    '📝 Черновата се вижда само тук. Обектите получават листа след „📤 Изпрати към обектите".</div>';
}

/* ─── СПИСЪК НА ЛИСТИТЕ ─────────────────────────────────────── */
function llSetStatusFilter(f){ llStatusFilter = f; renderLoadingLists(); }
/* Съвпада ли листът с търсенето: изходящ № (съдържа) по редовете му, обект
   по редовете му, склад по самия лист. Празно търсене пуска всичко. */
function llListMatches(l, q){
  var t = String(q == null ? '' : q).trim().toLowerCase();
  if(!t) return true;
  if(String(l.warehouse || '').toLowerCase().indexOf(t) >= 0) return true;
  return llItemsOf(l.id).some(function(i){
    return String(i.purchase_doc || '').toLowerCase().indexOf(t) >= 0 ||
           String(i.store_name || '').toLowerCase().indexOf(t) >= 0;
  });
}
function llSetListQuery(v){
  llListQuery = String(v == null ? '' : v);
  renderLoadingLists();
  var el = document.getElementById('ll-list-q');
  if(el){
    if(el.focus) el.focus();
    try { var n = el.value.length; el.setSelectionRange(n, n); } catch(e){}
  }
}
function llVisibleLists(){
  return llLists.filter(function(l){
    /* Търсенето И статусът се комбинират — чипът не се нулира от писането. */
    if(!llListMatches(l, llListQuery)) return false;
    if(llStatusFilter === 'all') return true;
    /* По подразбиране „Чернови + Изпратени": приключените са история и само
       биха удължавали списъка на човека, който товари днес. */
    if(llStatusFilter === 'open') return l.status === 'draft' || l.status === 'sent';
    /* „Приключени" показва и частично приключените: за склада и двете значат
       „обектът приключи с този лист". Разликата е ВИДИМА (бадж + отделен
       филтър), но не бива да я СКРИВА от общия изглед. */
    if(llStatusFilter === 'done') return l.status === 'done' || l.status === 'partial';
    return l.status === llStatusFilter;
  });
}
function llListHtml(){
  var wh = llActiveWarehouse();
  var h = '<div class="pg-title">🚛 Товарни листи от логистични складове</div>'+
    '<div class="pg-sub">Какво е натоварено от склада към обектите.</div>';

  h += '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">';
  h += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">'+llWarehouseSelectHtml()+
       (wh?'<span style="font-size:13px;font-weight:600;">🏭 '+esc(wh)+'</span>':'')+'</div>';
  if(wh){
    h += '<button onclick="llNewList()" style="border:none;background:#7c3aed;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">➕ Нов товарен лист</button>';
  }
  h += '</div>';

  if(!wh){
    return h + '<div style="text-align:center;padding:50px;color:#94a3b8;background:#fff;border:1px solid #e2e8f0;border-radius:10px;">Избери склад, за да видиш товарните листи.</div>';
  }

  var counts = { open:0, draft:0, sent:0, done:0, partial:0, all:llLists.length };
  llLists.forEach(function(l){
    if(counts.hasOwnProperty(l.status)) counts[l.status]++;
    if(l.status === 'draft' || l.status === 'sent') counts.open++;
  });
  /* Полето е НАД чиповете: първо се стеснява по текст, после по статус.
     Чиповете си остават видими и при търсене (правило 11) — иначе от „нищо
     не се намери" няма как да се излезе обратно към по-широк изглед. */
  h += '<div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap;align-items:center;">'+
    '<input id="ll-list-q" value="'+llAttr(llListQuery)+'" placeholder="Търси: изходящ №, обект, склад" autocomplete="off" '+
      'oninput="llSetListQuery(this.value)" style="flex:1 1 240px;min-width:180px;border:1px solid #e2e8f0;border-radius:8px;padding:7px 10px;font-size:13px;">'+
    (llListQuery ? '<button onclick="llSetListQuery(\'\')" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 12px;font-size:12.5px;cursor:pointer;">✕ Изчисти</button>' : '')+
    '</div>';
  h += '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">';
  [['open','Текущи ('+counts.open+')'],
   ['draft','📝 Чернови ('+counts.draft+')'],
   ['sent','📤 Изпратени ('+counts.sent+')'],
   /* Броячът съвпада с това, което филтърът показва — done + partial. */
   ['done','✅ Приключени ('+(counts.done+counts.partial)+')'],
   ['partial','⛔ Частично ('+counts.partial+')'],
   ['all','Всички ('+counts.all+')']].forEach(function(f){
    var a = llStatusFilter === f[0];
    h += '<button data-f="'+f[0]+'" onclick="llSetStatusFilter(this.dataset.f)" style="border:none;padding:5px 14px;border-radius:40px;font-size:12px;font-weight:600;cursor:pointer;background:'+(a?'#0f172a':'#f1f5f9')+';color:'+(a?'#fff':'#64748b')+';">'+f[1]+'</button>';
  });
  h += '</div>';

  var list = llVisibleLists();
  if(!list.length){
    return h + '<div style="text-align:center;padding:50px;color:#94a3b8;background:#fff;border:1px solid #e2e8f0;border-radius:10px;"><div style="font-size:40px;">🚛</div><div style="margin-top:8px;">'+
      (llListQuery ? 'Нищо не отговаря на „'+esc(llListQuery)+'" в този статус.' : 'Няма товарни листи в този изглед.')+'</div></div>';
  }
  h += '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;overflow-x:auto;">';
  h += '<table class="ll-tbl" style="width:100%;border-collapse:collapse;font-size:12.5px;min-width:760px;"><thead><tr style="background:#f8fafc;">';
  ['Дата','Статус','Обекти','Палети','Извънгаб.','Рула','Насип','Товарил',''].forEach(function(c){
    h += '<th'+(c===''?' class="ll-act"':'')+' style="text-align:left;padding:8px 10px;font-size:10px;font-weight:700;text-transform:uppercase;color:#64748b;border-bottom:1px solid #e2e8f0;white-space:nowrap;">'+c+'</th>';
  });
  h += '</tr></thead><tbody>';
  list.forEach(function(l){
    var c = llCounts(llItemsOf(l.id));
    h += '<tr style="border-bottom:1px solid #f1f5f9;">'+
      '<td style="padding:7px 10px;font-weight:600;white-space:nowrap;">'+fmtDate(l.list_date)+'</td>'+
      '<td style="padding:7px 10px;white-space:nowrap;">'+llStatusBadge(l.status)+
        (llIncompleteSaves[l.id]?' <span title="Заглавието е записано, но редовете НЕ са. Отвори листа и запиши пак." style="background:#fef2f2;color:#dc2626;padding:2px 8px;border-radius:20px;font-size:10.5px;font-weight:700;">⚠️ непълен запис</span>':'')+
        llWrongCountBadge(llLiveRows(llItemsOf(l.id)).filter(llWrongOpen).length)+'</td>'+
      llStoreNamesCell(llItemsOf(l.id))+
      '<td style="padding:7px 10px;text-align:center;">'+c.pallet+'</td>'+
      '<td style="padding:7px 10px;text-align:center;">'+c.oversize+'</td>'+
      '<td style="padding:7px 10px;text-align:center;">'+c.roll+'</td>'+
      '<td style="padding:7px 10px;text-align:center;">'+c.bulk+'</td>'+
      '<td style="padding:7px 10px;color:#64748b;">'+esc(l.executed_by||'—')+'</td>'+
      '<td class="ll-act" style="padding:7px 10px;white-space:nowrap;">'+
        '<button data-id="'+l.id+'" onclick="llOpenView(this.dataset.id)" style="border:1px solid #e2e8f0;background:#fff;color:#475569;border-radius:5px;padding:3px 9px;font-size:11px;cursor:pointer;margin-right:3px;">👁 Преглед</button>'+
        (l.status==='draft'?'<button data-id="'+l.id+'" onclick="llOpenEdit(this.dataset.id)" style="border:1px solid #bfdbfe;background:#eff6ff;color:#2563eb;border-radius:5px;padding:3px 9px;font-size:11px;cursor:pointer;">✏️ Редакция</button>':'')+
      '</td></tr>';
  });
  h += '</tbody></table></div>';
  return h;
}

/* ─── СЪЗДАВАНЕ / РЕДАКЦИЯ ──────────────────────────────────── */
/* Складът пише лист на хартия и го попълва отгоре надолу. Празен редактор го
   кара да натиска „➕ Добави нов ред" десетки пъти, преди да започне работа.
   Незапълнените редове отпадат тихо при запис (виж llBlankRow) — затова 30
   предварителни реда не са „боклук в базата". Над 30 се добавя без
   ограничение („➕ Добави нов ред" и лентата „⚡ Бързо добавяне").
   СЪЩЕСТВУВАЩИТЕ чернови не се допълват: човек, който е оставил три реда, ги
   намира три. */
var LL_NEW_ROWS = 30;
/* Състоянието на лентата „⚡ Бързо добавяне": живее извън DOM-а, защото всяко
   пре-рендиране на редактора би изтрило написаното. Обектът остава избран
   между две добавяния (следващият град е друг, но често — съседен). */
var llQuick = { store: '', pallet: 1, roll: 0, bulk: 0 };
function llQuickReset(keepStore){
  llQuick = { store: keepStore ? llQuick.store : '', pallet: 1, roll: 0, bulk: 0 };
}
/* Редът в редактора е ТОВАРНА ЕДИНИЦА (палет / извънгабаритен / руло / насип),
   не документ: един палет носи няколко изходящи номера. В базата единицата е
   N реда (по един на документ) със същия pallet_no — тук е един запис.
     docs      — изходящите номера на единицата (низове, без дубликати)
     _rowIds   — id-тата на редовете в базата, В РЕДА на docs (префикс: нов
                 документ в края няма id още)
     _spareIds — id-та на редове без съответен чип; при запис се преизползват
                 за нови документи, иначе се трият
     products  — артикулите на ЦЯЛАТА единица; при запис отиват в първия ред
     _docDraft — недовършеният текст в полето за номер (пази се, за да не се
                 губи при пре-рендиране и да влезе в docs при запис) */
function llBlankUnit(){
  return { kind: 'pallet', pallet_no: null, pallet_total: null,
           docs: [], clears_doc: null, store_name: '',
           warehouse_comment: '', nested_codes: '', partial: false, products: [], _rowIds: [], _spareIds: [], _docDraft: '',
           client_order_id: null, trfTop: [], _trfDel: [] };
}
/* Единица, която човекът НЕ е пипал: без обект, без документ и без артикули.
   Коментарът не я прави „попълнена" сама по себе си — без обект единицата
   така или иначе не може да се запише. */
function llBlankRow(it){
  return !!it && !String(it.store_name || '').trim() &&
    !(it.docs && it.docs.length) && !String(it._docDraft || '').trim() &&
    !(it.products && it.products.length);
}
/* Свободно място за „⚡ Бързо добавяне" и „➕" от клиентска заявка: празна
   единица БЕЗ „Коментар склад" и без „Стока в стока". От 18.11.2026 (т.2)
   такъв текст спира записа като започната работа — попълването не бива да
   я присвоява на друг обект (находка от прегледа, ll-nahodki). */
function llFreeSlot(it){
  return llBlankRow(it) && !String(it.warehouse_comment || '').trim() &&
    !String(it.nested_codes || '').trim();
}
/* Номерът на палета е АВТОМАТИЧЕН: нова единица взема следващия свободен за
   обекта и вида (max+1); при размяна на местата номерата на единиците от
   същата група се преразпределят по реда на екрана (llRenumberGroupByOrder). */
function llAssignPalletNo(it){
  if(!llIsNumbered(it.kind)){ it.pallet_no = null; it.pallet_total = null; return; }
  it.pallet_no = llNextPalletNo(llDraft.units, it.store_name, it.kind, it);
  it.pallet_total = null;
}
function llRenumberGroupByOrder(store, kind){
  if(!llIsNumbered(kind)) return;
  var st = String(store || '');
  var grp = llDraft.units.filter(function(u){
    return u.kind === kind && String(u.store_name || '') === st && u.pallet_no != null;
  });
  var nums = grp.map(function(u){ return Number(u.pallet_no); }).sort(function(a, b){ return a - b; });
  grp.forEach(function(u, k){ u.pallet_no = nums[k]; });
}
function llNewList(){
  llCurrentId = null;
  llDocQuery = ''; llDocStore = '';
  llQuickReset(false);
  llDraft = { list_date: llTodayISO(), executed_by: llActor(), comment: '', units: [] };
  for(var bi = 0; bi < LL_NEW_ROWS; bi++) llDraft.units.push(llBlankUnit());
  llPendingDocs = [];
  llView = 'edit';
  renderLoadingLists();
  llLoadEditorData();
}
/* Редовете на листа → единици. Групирането е на llPalletGroups(): ред с общ
   обект + вид + № е една единица, ред без номер (насип, или палет без №) е
   сам за себе си. Заварените чернови (по един ред на документ) се събират
   така без миграция. Артикулите на единицата са сборът от редовете ѝ. */
function llUnitsFromRows(rows){
  var sorted = (rows || []).slice().sort(llByPosition);
  return llPalletGroups(sorted).map(function(g){
    var u = llBlankUnit();
    u.kind = g.kind; u.store_name = g.store_name || '';
    u.pallet_no = g.pallet_no != null ? g.pallet_no : null;
    u.pallet_total = g.pallet_total != null ? g.pallet_total : null;
    u.warehouse_comment = '';
    /* Товарите от Трансфери ВЪРХУ единицата — свои редове със собствен
       коментар и стокова; не са чипове на единицата (18.12.2026). */
    var tops = llTrfTopRows(g.rows);
    g.rows.forEach(function(r){
      if(tops.indexOf(r) >= 0){
        u.trfTop.push({ cid: r.transfer_cargo_id, rowId: r.id || null,
                        doc: r.purchase_doc || null, comment: r.warehouse_comment || '' });
        return;
      }
      /* Редът без документ (или с повторен номер) не е чип, но id-то му не
         се губи: _spareIds се преизползват при запис или се трият. */
      var doc = String(r.purchase_doc || '').trim();
      if(doc && u.docs.indexOf(doc) < 0){ u.docs.push(doc); u._rowIds.push(r.id); }
      else if(r.id){ u._spareIds.push(r.id); }
      if(!u.warehouse_comment && r.warehouse_comment) u.warehouse_comment = r.warehouse_comment;
      /* Връзката със заявка (етап 2) — на всичките редове на единицата е
         една и съща; първият ред с нея я дава. */
      if(!u.client_order_id && r.client_order_id) u.client_order_id = r.client_order_id;
      /* Товар от Трансфери — на ЕДИН ред от единицата (уникален индекс). */
      if(!u.transfer_cargo_id && r.transfer_cargo_id){ u.transfer_cargo_id = r.transfer_cargo_id; u._trfRowId = r.id; }
      /* Ред отпреди колоната (LL_CO_LINK_SINCE) без връзка се брои по
         текста „КЗ <№>" в коментара, както в етап 1. */
      if(r.created_at && String(r.created_at) < LL_CO_LINK_SINCE) u._coLegacy = true;
      if(!u.nested_codes && r.nested_codes) u.nested_codes = r.nested_codes;
      if(r.partial) u.partial = true;
      if(r.clears_doc && !u.clears_doc) u.clears_doc = r.clears_doc;
      (r.products || []).forEach(function(pr){
        u.products.push({ sap_code: pr.sap_code, product_name: pr.product_name, unit: pr.unit || '',
                          qty: pr.qty, cartons: pr.cartons, _inCat: true });
      });
    });
    return u;
  });
}
function llOpenEdit(id){
  var l = llLists.find(function(x){ return String(x.id) === String(id); });
  if(!l) return;
  if(l.status !== 'draft'){ toast('Само чернова се редактира','#d97706'); return; }
  llCurrentId = l.id;
  llDocQuery = ''; llDocStore = '';
  llQuickReset(false);
  llDraft = {
    list_date: l.list_date, executed_by: l.executed_by || '',
    comment: l.comment || '',
    /* _inCat е неизвестно за вече записан артикул — колона за това няма.
       Приема се, че е от каталога: маркерът „не е в каталога“ е за човека,
       който въвежда СЕГА, не история. */
    units: llUnitsFromRows(llItemsOf(l.id))
  };
  llDraft._hadProducts = llDraft.units.some(function(it){ return (it.products || []).length; });
  llPendingDocs = [];
  llView = 'edit';
  renderLoadingLists();
  llLoadEditorData();
}
function llBackToList(){
  llView = 'list'; llCurrentId = null; llDraft = null; llPendingDocs = [];
  loadLoadingLists();
}
/* Двете неща, които редакторът иска от сървъра: чакащите стокови документи
   на ТОЗИ склад и списъкът обекти. Обектите идват от users през
   isReportableStore, НЕ от stores — stores държи и ЦО, самите складове и
   обекти без нито един акаунт. */
/* ВСИЧКИ чакащи редове на склада, на страници. Образецът е supplyGetAll() в
   supply.js — копие, не извикване: товарните листи не бива да зависят от
   модула за зареждане. Нарочно НЕ през sbGet: той връща [] при провал и
   паднала втора страница би изглеждала като „край на данните" — документ би
   изгубил половината си артикули, без да личи. Тук провалът отхвърля.
   order=id.asc е заради страниците: без стабилен ред един ред може да се
   падне на две страници, а друг — на нито една. */
function llTransitGetAll(query){
  var all = [];
  function page(offset){
    var url = API + '/goods_transit?' + query + '&order=id.asc&limit=' + LL_TRANSIT_PAGE + '&offset=' + offset;
    return fetch(url, { headers: H }).then(function(r){
      return r.json().catch(function(){ return null; }).then(function(d){
        if(!r.ok || !Array.isArray(d)) throw new Error((d && (d.message || d.hint)) || ('HTTP ' + r.status));
        all = all.concat(d);
        return d.length === LL_TRANSIT_PAGE ? page(offset + LL_TRANSIT_PAGE) : all;
      });
    });
  }
  return page(0);
}
/* Скритите фийчъри на модула — ЕДНА заявка за всичките ключове. Две заявки
   за два флага удвояват латентността при отваряне на редактора, а те се
   четат в един и същи миг.
   Стойността е ТЕКСТ (app_settings е key/value от text). Само 'on' пуска
   фийчъра: всичко останало — липсващ ключ, празно, боклук, паднала заявка —
   значи изключено. Образецът е reportKasaThreshold в report.js; разликата е,
   че тук безопасната посока е ИЗКЛЮЧЕНО, а не стойност по подразбиране.
   Ключът се сверява и в JS: PostgREST връща само търсените редове, но
   in.(…) с два ключа може да ги върне в кой да е ред. */
var LL_FEATURE_KEYS = ['loading_transit_docs', 'loading_scan', 'loading_products'];
function llLoadFeatureFlags(){
  var off = { transitDocs: false, scan: false, products: false };
  return sbGet('app_settings','key=in.('+LL_FEATURE_KEYS.join(',')+')&select=key,value')
    .then(function(rows){
      var on = function(key){
        var row = (Array.isArray(rows) ? rows : []).find(function(r){ return r && r.key === key; });
        var raw = row && row.value != null ? String(row.value).trim().toLowerCase() : '';
        return raw === 'on';
      };
      return { transitDocs: on('loading_transit_docs'), scan: on('loading_scan'), products: on('loading_products') };
    })
    .catch(function(){ return off; });
}
/* Дължимите клиентски заявки на склада: fulfiller = складът и статус, който
   още не е тръгнал (sent / arrived / done / refused отпадат). През sbGetAll —
   на страници по 1000, без тавана на PostgREST; паднала страница → partial,
   което тук значи грешка, не „по-малко заявки". Само четене: блокът в
   редактора няма отметки и не пише нищо. Без склад (admin без избор) —
   заявка не тръгва. */
function llLoadClientOrders(wh){
  llCoDue = []; llCoError = false; llCoWh = '';
  if(!wh || !llCanEdit()) return Promise.resolve();
  return sbGetAll('client_orders',
    'select=id,in_num,store_name,customer_name,status,created_at,delivery,product,sap,qty,unit,items' +
    '&fulfiller=eq.' + encodeURIComponent(wh) +
    '&status=not.in.(sent,arrived,done,refused)' +
    '&order=store_name.asc,created_at.asc,id.asc').then(function(rows){
    if(!Array.isArray(rows) || rows.partial) throw new Error('заявката не мина');
    llCoDue = rows; llCoWh = wh;
  }).catch(function(e){
    console.error('llLoadClientOrders', e);
    llCoDue = []; llCoError = true; llCoWh = wh;
    toast('Клиентските заявки не се заредиха: ' + (e && e.message ? e.message : e), '#dc2626');
  });
}
/* Етикет на заявката: „<№> · <клиент> · <артикул> · SAP <sap> · <к-во> <мярка>".
   Копие на tfCoLabel() от transfers.js, не извикване: transfers.js се зарежда
   СЛЕД loading.js и може да бъде скрит — листите не зависят от него. */
function llCoLabel(o){
  o = o || {};
  var val = function(x){ var s = x === null || x === undefined ? '' : String(x).trim(); return s === '—' ? '' : s; };
  var items = Array.isArray(o.items) ? o.items.filter(Boolean) : [];
  var it = items.length ? items[0] : o;
  var prod = val(it.product);
  if(prod.length > 60) prod = prod.slice(0, 60) + '…';
  var sap = val(it.sap);
  var qty = val(it.qty);
  var parts = [val(o.in_num) || '—', val(o.customer_name), prod, sap ? 'SAP ' + sap : '',
    qty ? (qty + (val(it.unit) ? ' ' + val(it.unit) : '')) : ''].filter(Boolean);
  return parts.join(' · ') + (items.length > 1 ? ' +' + (items.length - 1) + ' арт.' : '');
}
/* created_at е timestamp — fmtDate() разбира само 'гггг-мм-дд'. Денят е
   местният (вечерна заявка в UTC е вече следващият ден тук). */
function llCoDay(ts){
  if(!ts) return '—';
  var d = new Date(ts);
  return isNaN(d.getTime()) ? String(ts) : fmtDate(toLocalISO(d));
}
/* Коментарът на склада за ред от заявка (17.11.2026, „➕"):
   „КЗ <№> · <артикул> · SAP <код> · <к-во мярка>" (+N арт.). БЕЗ името на
   клиента — коментарът стига до обекта, печата, PDF-а и писмото. Празно
   поле отпада, не става „—" / „undefined". llCoLabel() е за блока и не се
   пипа. */
function llCoComment(o){
  o = o || {};
  var val = function(x){ var s = x === null || x === undefined ? '' : String(x).trim(); return s === '—' ? '' : s; };
  var items = Array.isArray(o.items) ? o.items.filter(Boolean) : [];
  var it = items.length ? items[0] : o;
  var num = val(o.in_num), prod = val(it.product), sap = val(it.sap), qty = val(it.qty), unit = val(it.unit);
  if(prod.length > 60) prod = prod.slice(0, 60) + '…';
  var parts = [num ? 'КЗ ' + num : '', prod, sap ? 'SAP ' + sap : '', qty ? (qty + (unit ? ' ' + unit : '')) : ''].filter(Boolean);
  return parts.join(' · ') + (items.length > 1 ? ' +' + (items.length - 1) + ' арт.' : '');
}
/* В листа ли е заявката (етап 2, 17.11.2026): по колоната client_order_id
   на единица от ТЕКУЩАТА чернова. Текстът в коментара НЕ решава — изтрит или
   написан на ръка „КЗ …" не слага и не маха връзката. Единствено изключение:
   единица от редове отпреди колоната (_coLegacy) без връзка се брои по
   „КЗ <№>" с ТОЧНИЯ номер — след него край, интервал или знак, не буква,
   цифра, „-" или „_" („КЗ Петрич-036" не хваща „КЗ Петрич-0368"). */
function llCoInDraft(o){
  if(!o || !llDraft) return false;
  var id = o.id != null ? String(o.id) : '';
  var units = llDraft.units || [];
  if(id && units.some(function(u){ return u && u.client_order_id && String(u.client_order_id) === id; })) return true;
  var num = o.in_num != null ? String(o.in_num).trim() : '';
  if(!num) return false;
  var needle = 'КЗ ' + num;
  return units.some(function(u){
    if(!u || u.client_order_id || !u._coLegacy) return false;
    var c = String(u.warehouse_comment || '');
    for(var at = c.indexOf(needle); at >= 0; at = c.indexOf(needle, at + 1)){
      var before = at ? c.charAt(at - 1) : '';
      var after = c.charAt(at + needle.length);
      if(!/[0-9A-Za-zА-Яа-яЁё_-]/.test(before) && !/[0-9A-Za-zА-Яа-яЁё_-]/.test(after)) return true;
    }
    return false;
  });
}
/* В друг неприключен лист на склада ли е заявката → {list_id, list_date,
   status} или null. null и когато проверката е паднала — тогава блокът го
   казва (llCoOtherError) и „➕" остава активен. */
function llCoOtherOf(o){
  if(!o || o.id == null) return null;
  return llCoOther[String(o.id)] || null;
}
function llCoOtherText(x){
  if(!x) return '';
  return '✓ в лист от ' + (x.list_date ? String(fmtDate(x.list_date)).slice(0, 5) : '—') +
    ' (' + (x.status === 'draft' ? 'чернова' : 'изпратен') + ')';
}
/* Една заявка за всички свързани редове на ДРУГИТЕ неприключени листи на
   склада — през вграждане на loading_lists (!inner), на страници по 1000
   (sbGetAll). Текущият лист се изключва: неговото състояние е в паметта. */
function llLoadCoOther(wh, curId){
  llCoOther = {}; llCoOtherError = false; llCoOtherReady = false;
  if(!wh || !llCanEdit()) return Promise.resolve();
  return sbGetAll('loading_list_items',
    'select=client_order_id,list_id,loading_lists!inner(list_date,status,warehouse)' +
    '&client_order_id=not.is.null' +
    '&loading_lists.warehouse=eq.' + encodeURIComponent(wh) +
    '&loading_lists.status=in.(draft,sent,partial)' +
    '&order=id.asc').then(function(rows){
    if(!Array.isArray(rows) || rows.partial) throw new Error('заявката не мина');
    var map = {};
    rows.forEach(function(r){
      if(!r || !r.client_order_id) return;
      if(curId && String(r.list_id) === String(curId)) return;
      var l = r.loading_lists || {};
      var key = String(r.client_order_id);
      /* Чернова губи от изпратен: изпратеният лист е по-силното твърдение. */
      if(map[key] && map[key].status !== 'draft') return;
      map[key] = { list_id: r.list_id, list_date: l.list_date, status: l.status };
    });
    llCoOther = map; llCoOtherReady = true;
  }).catch(function(e){
    console.error('llLoadCoOther', e);
    llCoOther = {}; llCoOtherError = true; llCoOtherReady = true;
    toast('Проверката дали заявките са в друг лист не мина: ' + (e && e.message ? e.message : e), '#dc2626');
  });
}
/* № на заявка за чипа: от блока, иначе от кеша (сложен при „➕" / при
   проверките), иначе началото на id-то. */
var llCoNumCache = {};
function llCoNumOf(id){
  var k = String(id || '');
  var o = (llCoDue || []).filter(function(x){ return String(x.id) === k; })[0];
  if(o && o.in_num) return String(o.in_num);
  return llCoNumCache[k] || k.slice(0, 8);
}
/* „➕" до заявката: попълва черновата в паметта — нищо не се пише в базата
   до „💾 Запази черновата". Първата недокосната единица (llBlankRow) с празен
   коментар, иначе нова (както llAddFreeRow). Видът остава този на
   llBlankUnit() — палет; складът го сменя сам. Единицата получава и
   client_order_id — записът го пише на ВСИЧКИТЕ ѝ редове. */
function llCoAdd(id){
  if(!llDraft) return;
  var o = null;
  (llCoDue || []).forEach(function(x){ if(String(x.id) === String(id)) o = x; });
  if(!o) return;
  if(llCoInDraft(o)){ toast('Заявката вече е в листа', '#d97706'); return; }
  var other = llCoOtherOf(o);
  if(other){ toast('Заявката вече е в друг лист — ' + llCoOtherText(other).replace('✓ ', ''), '#d97706'); return; }
  var store = String(o.store_name || '').trim();
  if(!store || (llStores || []).indexOf(store) < 0 || store === llActiveWarehouse()){
    toast('Обектът „' + (store || '—') + '" го няма в списъка на листа — редът не е добавен', '#dc2626');
    return;
  }
  var u = null;
  for(var i = 0; i < llDraft.units.length; i++){
    var c = llDraft.units[i];
    if(llFreeSlot(c)){ u = c; break; }
  }
  if(!u){ u = llBlankUnit(); llDraft.units.push(u); }
  u.store_name = store;
  u.warehouse_comment = llCoComment(o);
  u.client_order_id = o.id;
  if(o.in_num) llCoNumCache[String(o.id)] = String(o.in_num);
  llAssignPalletNo(u);
  renderLoadingLists();
  toast('Добавена: КЗ ' + (o.in_num || '—') + ' → ' + store);
}
/* „✕" на чипа: маха САМО връзката от единицата; коментарът остава. Записът
   праща null (llBuildItemRows). _coLegacy пада — иначе текстът „КЗ …" би
   върнал отметката. */
function llCoUnlink(i){
  if(!llDraft || !llDraft.units[i]) return;
  var u = llDraft.units[i];
  u.client_order_id = null;
  u._coLegacy = false;
  renderLoadingLists();
}
/* Чипът „🧾 КЗ <№>" с „✕" до коментара на единица със заявка (редактор). */
function llCoChipHtml(it, i){
  if(!it || !it.client_order_id) return '';
  return '<div data-ll-co-chip="'+i+'" style="display:inline-flex;align-items:center;gap:4px;margin-top:3px;background:#fef3c7;border:1px solid #fcd34d;color:#92400e;border-radius:12px;padding:1px 4px 1px 8px;font-size:11px;font-weight:700;">'+
    '🧾 КЗ '+esc(llCoNumOf(it.client_order_id))+
    '<button type="button" data-ll-co-unlink="'+i+'" data-i="'+i+'" onclick="llCoUnlink(this.dataset.i)" title="Махни връзката със заявката (коментарът остава)" '+
      'style="border:none;background:transparent;color:#b45309;font-size:12px;font-weight:700;cursor:pointer;padding:0 3px;">✕</button></div>';
}
function llCoRefreshBlock(){
  var el = document.querySelector('#mod-loading [data-ll-co]');
  if(el) el.outerHTML = llCoBlockHtml();
}
/* Блокът в редактора. Само тук — НЕ в изгледа на обекта, в картата на
   изпратен лист, в печата, в имейлите, в История и в „Днес". Без склад
   (admin без избор) не се показва. */
function llCoBlockHtml(){
  if(!llActiveWarehouse()) return '';
  var h = '<div data-ll-co="1" style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px;margin-bottom:12px;">'+
    '<div style="font-size:13px;font-weight:700;color:#92400e;margin-bottom:8px;">📋 Дължими клиентски заявки'+
      (llCoWh && !llCoError ? ' ('+llCoDue.length+')' : '')+'</div>';
  if(llCoError){
    h += '<div data-ll-co-error="1" style="font-size:12px;color:#dc2626;font-weight:600;">⚠️ Клиентските заявки не се заредиха. Листът може да се пише и без тях.</div>';
  } else if(!llCoWh){
    h += '<div style="font-size:12px;color:#92400e;">Зареждане…</div>';
  } else if(!llCoDue.length){
    h += '<div data-ll-co-empty="1" style="font-size:12px;color:#92400e;">Няма дължими клиентски заявки</div>';
  } else {
    if(llCoOtherError){
      h += '<div data-ll-co-other-error="1" style="font-size:12px;color:#dc2626;font-weight:600;margin-bottom:6px;">⚠️ Проверката дали заявките са в друг лист НЕ мина — „➕" не знае дали заявката вече не е тръгнала с друг лист.</div>';
    }
    var groups = [], byStore = {};
    llCoDue.forEach(function(o){
      var s = o.store_name || '—';
      if(!byStore[s]){ byStore[s] = []; groups.push(s); }
      byStore[s].push(o);
    });
    groups.forEach(function(s){
      h += '<div data-ll-co-store="'+llAttr(s)+'" style="font-size:12px;font-weight:700;color:#78350f;margin:6px 0 2px;">'+esc(s)+' ('+byStore[s].length+')</div>';
      byStore[s].forEach(function(o){
        /* „➕" остава в DOM-а и когато заявката вече е в листа — неактивен,
           с „✓ в листа" до него, не скрит. Същото за друг неприключен лист. */
        var inList = llCoInDraft(o);
        var other = inList ? null : llCoOtherOf(o);
        var off = inList || !!other;
        h += '<div data-ll-co-row="'+llAttr(o.id)+'"'+(inList ? ' data-ll-co-in="1"' : '')+(other ? ' data-ll-co-other="'+llAttr(other.list_id)+'"' : '')+' style="font-size:12px;padding:2px 0 2px 12px;border-top:1px solid #fef3c7;">'+
          '<button type="button" data-ll-co-add="'+llAttr(o.id)+'" data-co="'+llAttr(o.id)+'" onclick="llCoAdd(this.dataset.co)" title="Добави в листа"'+
            (off ? ' disabled' : '')+
            ' style="border:1px solid #fcd34d;background:'+(off ? '#f8fafc' : '#fff')+';color:'+(off ? '#cbd5e1' : '#b45309')+';border-radius:5px;padding:0 6px;font-size:11px;font-weight:700;cursor:'+(off ? 'default' : 'pointer')+';margin-right:6px;">➕</button>'+
          esc(llCoLabel(o))+
          ' <span style="color:#a16207;">· заявена '+esc(llCoDay(o.created_at))+
          ' · доставка '+(o.delivery ? esc(fmtDate(o.delivery)) : '—')+'</span>'+
          (inList ? ' <span data-ll-co-check="1" style="color:#15803d;font-weight:700;">✓ в листа</span>' : '')+
          (other ? ' <span data-ll-co-check="other" style="color:#15803d;font-weight:700;">'+esc(llCoOtherText(other))+'</span>' : '')+
          '</div>';
      });
    });
  }
  return h + '</div>';
}
/* ── Изпращане → „Изпратена" (етап 2) ───────────────────────────────────
   Образец: tfCoAutoSent() в transfers.js (05.11.2026) — копие на правилото,
   не извикване (transfers.js се зарежда СЛЕД loading.js и може да е скрит).
   Свеж прочит на свързаните редове и на заявките; „Изпратена" става САМО
   заявка със статус от LL_CO_AUTO_FROM и изпълнител = склада на листа
   (trim + lower). Записът е като ръчния бутон: PATCH status 'sent' +
   syncLinkedTransport (client-orders.js) с прочетения ред. Провал по заявка
   НЕ връща листа в чернова — червен toast с номерата; червеният ред в
   изгледа на листа (llCoSync) го казва и след презареждане. */
var LL_CO_STATUS_BG = { sent: 'Изпратена', arrived: 'Пристигнала', done: 'Изпълнена', refused: 'Отказана', postponed: 'Отложена' };
function llCoNorm(s){ return String(s || '').trim().toLowerCase(); }
/* Свързаните заявки на листа, прочетени свежо: {ids, byId}. Хвърля при
   паднало четене — „не се прочете" не е „няма свързани". */
function llCoReadLinked(listId){
  return sbGetOk('loading_list_items', 'list_id=eq.' + encodeURIComponent(listId) +
    '&client_order_id=not.is.null&select=client_order_id').then(function(res){
    if(!res.ok) throw new Error(res.error || 'редовете не се прочетоха');
    var ids = [];
    res.rows.forEach(function(r){ var k = r && r.client_order_id ? String(r.client_order_id) : ''; if(k && ids.indexOf(k) < 0) ids.push(k); });
    if(!ids.length) return { ids: [], byId: {} };
    return sbGetOk('client_orders', 'select=id,in_num,status,fulfiller,paid_transport,transport_id&id=in.(' + ids.join(',') + ')').then(function(r2){
      if(!r2.ok) throw new Error(r2.error || 'заявките не се прочетоха');
      var byId = {};
      r2.rows.forEach(function(o){ if(o && o.id){ byId[String(o.id)] = o; if(o.in_num) llCoNumCache[String(o.id)] = String(o.in_num); } });
      return { ids: ids, byId: byId };
    });
  });
}
function llCoAutoSent(list, head){
  if(!list || !list.id) return Promise.resolve(null);
  var wh = llCoNorm(list.warehouse);
  var sum = { sent: [], other: [], foreign: [], failed: [], trFailed: [] };
  return llCoReadLinked(list.id).then(function(d){
    if(!d.ids.length) return null;
    var jobs = [];
    d.ids.forEach(function(id){
      var r = d.byId[id];
      /* Не върнат ред (изтрита заявка / права) = непроверена, не „няма какво". */
      if(!r){ sum.failed.push(llCoNumOf(id)); return; }
      var num = r.in_num || llCoNumOf(id);
      if(LL_CO_AUTO_FROM.indexOf(r.status) < 0){ sum.other.push(num + ' (' + (LL_CO_STATUS_BG[r.status] || r.status || '—') + ')'); return; }
      if(!wh || llCoNorm(r.fulfiller) !== wh){ sum.foreign.push(num + (r.fulfiller ? ' (' + r.fulfiller + ')' : '')); return; }
      jobs.push(sbPatch('client_orders', 'id=eq.' + r.id, { status: 'sent' }).then(function(res){
        if(!res || !res.ok){ sum.failed.push(num); return; }
        sum.sent.push(num);
        if(typeof syncLinkedTransport === 'function'){
          return Promise.resolve(syncLinkedTransport(r.id, 'sent', r)).then(function(okT){
            if(okT === false) sum.trFailed.push(num);
          });
        }
      }, function(){ sum.failed.push(num); }));
    });
    return Promise.all(jobs).then(function(){
      var lines = [head || '✅ Записано'];
      if(sum.sent.length) lines.push('✅ ' + sum.sent.length + ' клиентски заявки → Изпратена (' + sum.sent.join(', ') + ')');
      if(sum.other.length) lines.push('Не са пипнати — вече с друг статус: ' + sum.other.join(', '));
      if(sum.foreign.length) lines.push('Не са пипнати — изпълнител е друг: ' + sum.foreign.join(', '));
      if(sum.failed.length) lines.push('⚠️ НЕ са обновени на „Изпратена“: ' + sum.failed.join(', ') + ' — отбележи ги ръчно в Клиентски заявки');
      if(sum.trFailed.length) lines.push('⚠️ Платеният транспорт НЕ е обновен за: ' + sum.trFailed.join(', ') + ' — провери в таб Транспорт');
      var el = document.getElementById('toast');
      if(el) el.style.whiteSpace = 'pre-line';
      toast(lines.join('\n'), sum.failed.length ? '#dc2626' : (sum.other.length || sum.foreign.length || sum.trFailed.length ? '#d97706' : '#16a34a'));
      return sum;
    });
  }).catch(function(e){
    /* Листът вече е изпратен — тук нищо не бива да го „провали". */
    console.error('llCoAutoSent', e);
    toast('⚠️ Свързаните клиентски заявки НЕ са проверени: ' + (e && e.message ? e.message : e) + ' — отбележи ги ръчно в Клиентски заявки', '#dc2626');
    return null;
  });
}
/* Изглед на изпратен / частично приключен лист (склад и admin): свързана
   заявка, която още е pending / processed / approved с изпълнител = склада,
   не е станала „Изпратена" → червен ред с „🔁 Опитай пак". Смята се от
   БАЗАТА при отваряне на листа, тоест се вижда и след презареждане. */
function llCoCheckSync(l){
  var id = String(l.id);
  llCoSync[id] = { state: 'loading', pending: [], unverified: [] };
  var wh = llCoNorm(l.warehouse);
  return llCoReadLinked(l.id).then(function(d){
    var st = { state: 'ok', pending: [], unverified: [] };
    d.ids.forEach(function(k){
      var r = d.byId[k];
      if(!r){ st.unverified.push(llCoNumOf(k)); return; }
      if(LL_CO_AUTO_FROM.indexOf(r.status) >= 0 && wh && llCoNorm(r.fulfiller) === wh) st.pending.push(r.in_num || llCoNumOf(k));
    });
    llCoSync[id] = st;
  }).catch(function(e){
    console.error('llCoCheckSync', e);
    llCoSync[id] = { state: 'error', pending: [], unverified: [], error: (e && e.message) || String(e) };
  }).then(function(){
    if(llView === 'view' && String(llCurrentId) === id) renderLoadingLists();
  });
}
function llCoSyncHtml(l){
  if(!l || (l.status !== 'sent' && l.status !== 'partial') || !llCanEdit()) return '';
  var id = String(l.id);
  var st = llCoSync[id];
  if(!st){ llCoCheckSync(l); return ''; }
  if(st.state === 'error'){
    return '<div data-ll-co-sync-error="1" style="background:#fef2f2;border:1px solid #fecaca;color:#dc2626;border-radius:8px;padding:8px 10px;font-size:12px;font-weight:600;margin-bottom:10px;">'+
      '⚠️ Свързаните клиентски заявки не се провериха ('+esc(st.error || '—')+') — не е ясно дали са станали „Изпратена“.</div>';
  }
  if(st.state !== 'ok' || (!st.pending.length && !st.unverified.length)) return '';
  var h = '<div data-ll-co-sync="1" style="margin-bottom:10px;">';
  st.pending.forEach(function(num){
    h += '<div data-ll-co-pending="'+llAttr(num)+'" style="display:flex;align-items:center;justify-content:space-between;gap:8px;background:#fef2f2;border:1px solid #fecaca;color:#dc2626;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:600;margin-bottom:4px;">'+
      '<span>КЗ '+esc(num)+' не стана „Изпратена“</span>'+
      '<button type="button" data-ll-co-retry="'+llAttr(l.id)+'" data-id="'+llAttr(l.id)+'" onclick="llCoRetry(this.dataset.id)" style="border:1px solid #fca5a5;background:#fff;color:#dc2626;border-radius:6px;padding:3px 10px;font-size:12px;font-weight:600;cursor:pointer;">🔁 Опитай пак</button></div>';
  });
  st.unverified.forEach(function(num){
    h += '<div data-ll-co-unverified="'+llAttr(num)+'" style="background:#fef2f2;border:1px solid #fecaca;color:#dc2626;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:600;margin-bottom:4px;">'+
      'КЗ '+esc(num)+' — заявката не се намира в базата; не е проверена</div>';
  });
  return h + '</div>';
}
function llCoRetry(listId){
  if(!llCanEdit()) return Promise.resolve(null);
  var l = llLists.find(function(x){ return String(x.id) === String(listId); });
  if(!l) return Promise.resolve(null);
  llCoSync[String(l.id)] = { state: 'sending', pending: [], unverified: [] };
  renderLoadingLists();
  return llCoAutoSent(l, '🔁 Клиентски заявки').then(function(){ return llCoCheckSync(l); });
}
function llLoadEditorData(){
  var wh = llActiveWarehouse();
  llTransitError = false;
  /* Клиентските заявки не зависят от флаговете — тръгват веднага. */
  llLoadClientOrders(wh).then(function(){ if(llView === 'edit') renderLoadingLists(); });
  /* Етап 2: в кой ДРУГ неприключен лист на склада е всяка заявка. */
  llLoadCoOther(wh, llCurrentId).then(function(){ if(llView === 'edit') renderLoadingLists(); });
  /* Чакащите от Трансфери в този склад (18.12.2026) — без флаг. */
  llTrfLoad(wh).then(function(){ if(llView === 'edit') renderLoadingLists(); });
  /* Флаговете се четат ПРЕДИ снимката, не успоредно с нея: при изключен блок
     заявката към goods_transit изобщо не бива да тръгва — тя е най-скъпата
     в модула (хиляди реда) и без блок никой няма да види резултата ѝ. */
  return llLoadFeatureFlags().then(function(f){
    llTransitDocsOn = f.transitDocs;
    llScanOn = f.scan;
    llProductsOn = f.products;
    return Promise.all([
      f.transitDocs
        ? llTransitGetAll('supplier=eq.' + encodeURIComponent(wh) + '&status=eq.pending&archived_at=is.null' +
            '&select=purchase_doc,store_name,doc_date,imported_at,material_code,material_name,ordered_qty,remaining_qty,unit,position')
            .catch(function(e){
              /* Снимката не се зареди — казва се, вместо да изглежда като „няма
                 документи". Редакторът продължава: листът се пише и без нея. */
              console.error('llLoadEditorData: goods_transit', e);
              llTransitError = true;
              toast('Стока на път не се зареди: ' + (e && e.message ? e.message : e), '#dc2626');
              return [];
            })
        : Promise.resolve([]),
      loadReportableStores()
    ]);
  }).then(function(res){
    llPendingDocs = llGroupTransitDocs(res[0]);
    /* Кога е наливана снимката. max, не min: при частично доналиване най-
       новото показва, че данните са поне толкова пресни. По imported_at, не по
       created_at: от 03.11.2026 импортът сверява вместо да изчиства и
       created_at остава датата на ПЪРВОТО внасяне на реда. */
    llTransitSnapshot = null;
    (Array.isArray(res[0]) ? res[0] : []).forEach(function(r){
      if(r && r.imported_at && (!llTransitSnapshot || r.imported_at > llTransitSnapshot)) llTransitSnapshot = r.imported_at;
    });
    llStores = Array.isArray(res[1]) ? res[1] : [];
    if(llView === 'edit') renderLoadingLists();
  });
}

/* Отмятането на документ МАТЕРИАЛИЗИРА единица веднага, а не при запис. Така
   подредбата, стрелките и номерата работят върху един и същи списък — иначе
   половината единици биха съществували само като намерение. Отметнатият
   документ отива на НОВА единица за обекта (следващ №); към вече съществуваща
   се добавя с чип „изходящи №" в самия ред. */
function llToggleDoc(idx){
  var d = llPendingDocs[idx];
  if(!d || !llDraft) return;
  d.checked = !d.checked;
  if(d.checked) llMaterializeDoc(d);
  else llDropDocRows(d);
  renderLoadingLists();
}
/* Копие на съдържанието на документа от снимката — за артикулите на реда.
   КОПИЕ: редът после се редактира свободно, а снимката остава каквато е. */
function llDocProductsCopy(d){
  var out = [], skipped = 0;
  (d && d.products || []).forEach(function(p){
    var q = llParseQty(p.qty);
    if(!p.sap_code || q == null){ skipped++; return; }
    out.push({ sap_code: p.sap_code, product_name: p.product_name, unit: p.unit || '',
               qty: q, cartons: null, _inCat: true });
  });
  return { list: out, skipped: skipped };
}
function llMaterializeDoc(d){
  var copy = llDocProductsCopy(d);
  var u = llBlankUnit();
  u.store_name = d.store_name;
  u.docs = [String(d.purchase_doc)];
  u.products = copy.list;
  llAssignPalletNo(u);
  llDraft.units.push(u);
  if(!copy.list.length) return;
  toast('📦 Копирани ' + copy.list.length + ' артикула от ' + d.purchase_doc +
    (copy.skipped ? ' (' + copy.skipped + ' без количество — пропуснати)' : ''));
}
/* Махането на отметката маха ДОКУМЕНТА от единицата, на която е. Единица,
   останала без документи, си отива заедно с артикулите (те са копирани от
   този документ). Редовете ѝ в базата се трият — записаното трябва да следва
   екрана. */
function llDropDocRows(d){
  var doc = String(d.purchase_doc), keep = [];
  llDraft.units.forEach(function(u){
    var k = (u.store_name || '') === (d.store_name || '') ? u.docs.indexOf(doc) : -1;
    if(k < 0){ keep.push(u); return; }
    llUnitDetachDoc(u, k);
    if(u.docs.length){ keep.push(u); return; }
    (u._rowIds || []).concat(u._spareIds || []).forEach(function(id){
      if(id) sbDelete('loading_list_items','id=eq.'+id);
    });
  });
  llDraft.units = keep;
}
/* Чипът е махнат: id-то на реда му НЕ се трие веднага (Откажи трябва да
   връща), а остава „резервно" — преизползва се за нов документ или се трие
   при запис. */
function llUnitDetachDoc(u, k){
  u.docs.splice(k, 1);
  if(k < u._rowIds.length){
    var id = u._rowIds.splice(k, 1)[0];
    if(id) u._spareIds.push(id);
  }
}
/* „+ към палет N": документът от Стока на път се добавя към СЪЩЕСТВУВАЩА
   единица на същия обект (чип в нея), вместо към нова. Артикулите му идват
   със същото копие като при отмятане. Разотмятането го маха от единицата
   (llDropDocRows), но не и копираните артикули — те вече са смесени. */
function llAttachDocToUnit(idx, unitIdx){
  var d = llPendingDocs[idx], u = llDraft && llDraft.units[unitIdx];
  if(!d || !u || d.checked) return;
  if((u.store_name || '') !== (d.store_name || '') || !llIsNumbered(u.kind)){
    toast('Документът е за друг обект','#dc2626');
    return;
  }
  var doc = String(d.purchase_doc);
  if(u.docs.indexOf(doc) < 0) u.docs.push(doc);
  var copy = llDocProductsCopy(d);
  copy.list.forEach(function(p){ u.products.push(p); });
  d.checked = true;
  toast('📦 ' + doc + ' е добавен към ' + (LL_KIND_WORD[u.kind] || 'палет') + ' ' + u.pallet_no +
    (copy.list.length ? ' · ' + copy.list.length + ' артикула' : ''));
  renderLoadingLists();
}
/* Единиците на обекта, към които може да се добави документ. */
function llAttachTargets(d){
  var out = [];
  llDraft.units.forEach(function(u, i){
    if((u.store_name || '') === (d.store_name || '') && llIsNumbered(u.kind) && u.pallet_no != null && u.docs.length) out.push(i);
  });
  return out;
}
/* ─── ⚡ Бързо добавяне ──────────────────────────────────────────
   „Монтана: 5 палета, 1 руло, 2 насипа" е една операция, не осем реда на ръка.
   Единиците са БЕЗ документи (те идват после) и със зададен обект. Първо се
   запълват недокоснатите празни единици (llBlankRow) — иначе празните остават
   отдолу, под попълнените; чак тогава се добавя в края. Вече попълнените
   редове не се пипат, затова лентата може да се ползва втори път за друг
   град. */
var LL_QUICK_MAX = 60;
function llQuickNum(v){
  var n = parseInt(v, 10);
  if(isNaN(n) || n < 0) n = 0;
  return n > LL_QUICK_MAX ? LL_QUICK_MAX : n;
}
function llQuickSet(field, val){
  if(field === 'store') llQuick.store = String(val == null ? '' : val);
  else if(field === 'pallet' || field === 'roll' || field === 'bulk') llQuick[field] = llQuickNum(val);
}
function llQuickAdd(){
  if(!llDraft) return 0;
  var store = String(llQuick.store || '').trim();
  if(!store){ toast('Избери обект','#dc2626'); return 0; }
  var plan = [];
  [['pallet', llQuick.pallet], ['roll', llQuick.roll], ['bulk', llQuick.bulk]].forEach(function(p){
    for(var i = 0; i < llQuickNum(p[1]); i++) plan.push(p[0]);
  });
  if(!plan.length){ toast('Въведи поне един палет, руло или насип','#d97706'); return 0; }
  /* Свободните места — недокоснатите единици, В РЕДА им на екрана. */
  var blanks = [];
  llDraft.units.forEach(function(u){ if(llFreeSlot(u)) blanks.push(u); });
  plan.forEach(function(kind){
    var u = blanks.shift();
    if(!u){ u = llBlankUnit(); llDraft.units.push(u); }
    u.kind = kind;
    u.store_name = store;
    /* Номерът е следващият свободен за обекта и вида — като в llAddFreeRow,
       но вече с обект, затова редовете на един обект се номерират подред. */
    llAssignPalletNo(u);
  });
  toast('Добавени ' + plan.length + (plan.length === 1 ? ' ред' : ' реда') + ' за ' + store);
  llQuickReset(true);
  renderLoadingLists();
  return plan.length;
}
function llQuickBarHtml(){
  var num = function(id, field, val, label){
    return '<label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;color:#475569;">'+label+
      ' <input id="'+id+'" type="number" min="0" max="'+LL_QUICK_MAX+'" value="'+val+'" oninput="llQuickSet(\''+field+'\',this.value)" '+
      'style="width:60px;border:1px solid #cbd5e1;border-radius:6px;padding:5px 6px;font-size:13px;"></label>';
  };
  return '<div data-ll-quick="1" style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;margin-bottom:12px;">'+
    '<div style="font-size:13px;font-weight:700;margin-bottom:8px;">⚡ Бързо добавяне</div>'+
    '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">'+
      '<select id="ll-qa-store" onchange="llQuickSet(\'store\',this.value)" style="border:1px solid #cbd5e1;border-radius:6px;padding:6px 8px;font-size:13px;">'+llStoreOptions(llQuick.store)+'</select>'+
      num('ll-qa-pallet', 'pallet', llQuick.pallet, 'палети')+
      num('ll-qa-roll', 'roll', llQuick.roll, 'рула')+
      num('ll-qa-bulk', 'bulk', llQuick.bulk, 'насип')+
      '<button onclick="llQuickAdd()" style="border:none;background:#16a34a;color:#fff;border-radius:6px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">➕ Добави</button>'+
    '</div></div>';
}
function llAddFreeRow(){
  if(!llDraft) return;
  /* Обектът остава празен: при десет предварителни единици „първият обект по
     азбучен ред" би сложил мълчаливо грешен получател на всяка недокосната. */
  var u = llBlankUnit();
  llAssignPalletNo(u);
  llDraft.units.push(u);
  renderLoadingLists();
}
/* Подсказките на автодопълването са по ИНДЕКС на единицата — преместена или
   махната единица размества индексите и стара подсказка (или заявка, тръгнала
   преди 300 ms) би паднала върху чужда. */
function llAcReset(){
  if(llAcTimer){ clearTimeout(llAcTimer); llAcTimer = null; }
  llAcSeq++;
  llAcResults = {};
}
function llRemoveRow(i){
  if(!llDraft) return;
  var it = llDraft.units[i];
  if(!it) return;
  llAcReset();
  (it._rowIds || []).concat(it._spareIds || [], it._trfDel || [],
    (it.trfTop || []).map(function(t){ return t.rowId; })).forEach(function(id){
    if(id) sbDelete('loading_list_items','id=eq.'+id);
  });
  llDraft.units.splice(i, 1);
  renderLoadingLists();
}
function llMoveRow(i, dir){
  if(!llDraft) return;
  var j = i + dir;
  if(j < 0 || j >= llDraft.units.length) return;
  llAcReset();
  var tmp = llDraft.units[i];
  llDraft.units[i] = llDraft.units[j];
  llDraft.units[j] = tmp;
  /* Номерата са по реда на екрана В РАМКИТЕ на обекта и вида: преместването
     нагоре е „по-ранен палет". Същите номера, само преразпределени. */
  llRenumberGroupByOrder(tmp.store_name, tmp.kind);
  var other = llDraft.units[i];
  if(other.store_name !== tmp.store_name || other.kind !== tmp.kind) llRenumberGroupByOrder(other.store_name, other.kind);
  renderLoadingLists();
}
function llSetRowField(i, field, val){
  if(!llDraft || !llDraft.units[i]) return;
  var it = llDraft.units[i];
  /* Ред от Трансфери: обектът е следващата точка на товара, видът — неговият. */
  if(it.transfer_cargo_id && (field === 'kind' || field === 'store_name')){
    toast('Редът е от Трансфери — обектът и видът не се сменят (махни реда, ако не тръгва)','#d97706');
    renderLoadingLists();
    return;
  }
  /* Товар от Трансфери ВЪРХУ единицата: обектът ѝ е следващата точка на
     товара — заключен; видът се сменя, но не на насип (той не събира редове). */
  if((it.trfTop || []).length && (field === 'store_name' || (field === 'kind' && !llIsNumbered(val)))){
    toast(field === 'store_name'
      ? 'Върху единицата има товар от Трансфери — обектът не се сменя (махни товара първо)'
      : 'Върху единицата има товар от Трансфери — насипът не събира товари (махни товара първо)', '#d97706');
    renderLoadingLists();
    return;
  }
  if(field === 'kind'){
    it.kind = val;
    /* Рулото и насипът нямат номерация — „палет 2 от 5" там не значи нищо. */
    llAssignPalletNo(it);
    /* Насипът носи ЕДИН номер: излишните чипове се освобождават (редовете им
       се преизползват или трият при запис). */
    if(!llIsNumbered(val)) while(it.docs.length > 1) llUnitDetachDoc(it, it.docs.length - 1);
    renderLoadingLists();
    return;
  }
  it[field] = (val === '') ? null : val;
  /* Изтрит / сменен коментар сменя „✓ в листа" — само блокът, без целия
     редактор (полето държи фокуса). */
  if(field === 'warehouse_comment') llCoRefreshBlock();
  if(field === 'store_name'){
    /* Палет № е в рамките на обекта: нов обект → следващият свободен № там. */
    llAssignPalletNo(it);
    renderLoadingLists(); /* сменя списъка „изчиства" */
  }
}
/* ─── Изходящите номера на единицата (чипове) ───────────────── */
function llUnitDocAdd(i, val){
  if(!llDraft || !llDraft.units[i]) return 0;
  var u = llDraft.units[i], added = 0;
  /* Насип: едно поле за ЕДИН номер, не чипове — взема се първият. */
  if(!llIsNumbered(u.kind)){
    var first = String(val == null ? '' : val).split(/[,;\n]/)[0];
    u._docDraft = '';
    if(!first.trim()) return 0;
    llUnitDocSingle(i, first);
    return 1;
  }
  /* Запетая, точка и запетая и нов ред разделят номера — поле, в което се
     поставя „4600186336, 4600186405", не бива да прави ЕДИН чип. */
  String(val == null ? '' : val).split(/[,;\n]/).forEach(function(part){
    var d = part.trim();
    if(d && u.docs.indexOf(d) < 0){ u.docs.push(d); added++; }
  });
  u._docDraft = '';
  return added;
}
/* Насип: единственият номер на единицата (пише се с oninput, без пре-рендиране). */
function llUnitDocSingle(i, val){
  if(!llDraft || !llDraft.units[i]) return;
  var u = llDraft.units[i], d = String(val == null ? '' : val).trim();
  if(!d){ while(u.docs.length) llUnitDetachDoc(u, u.docs.length - 1); if(!u.docs.length) u.partial = false; return; }
  while(u.docs.length > 1) llUnitDetachDoc(u, u.docs.length - 1);
  u.docs[0] = d;
}
/* oninput: само пази текста, БЕЗ пре-рендиране — иначе полето губи фокуса при
   всеки клавиш. */
function llUnitDocInput(i, val){
  if(llDraft && llDraft.units[i]) llDraft.units[i]._docDraft = String(val == null ? '' : val);
}
function llUnitDocKey(i, ev){
  if(!ev) return;
  var k = ev.key;
  if(k !== 'Enter' && k !== ',' && ev.keyCode !== 13) return;
  if(ev.preventDefault) ev.preventDefault();
  var el = ev.target;
  llUnitDocAdd(i, el && el.value);
  renderLoadingLists();
  var next = document.getElementById('ll-doc-in-' + i);
  if(next && next.focus) next.focus();
}
/* onchange (излизане от полето): недовършеният номер НЕ се губи. */
function llUnitDocCommit(i, val){
  if(!llDraft || !llDraft.units[i]) return;
  if(llUnitDocAdd(i, val)) renderLoadingLists();
}
function llUnitDocRemove(i, k){
  if(!llDraft || !llDraft.units[i]) return;
  var u = llDraft.units[i];
  if(k < 0 || k >= u.docs.length) return;
  llUnitDetachDoc(u, k);
  if(!u.docs.length) u.partial = false;
  renderLoadingLists();
}
/* Частичността е свойство на ПРАТКАТА по единицата: или цялата тръгва, или
   част от нея. Записва се на всичките ѝ редове. */
function llSetRowPartial(i, checked){
  if(!llDraft || !llDraft.units[i]) return;
  llDraft.units[i].partial = !!checked;
  renderLoadingLists();
}
function llSetDraftField(field, val){ if(llDraft) llDraft[field] = val; }

/* Цветът на палета в редактора. Редът остава по position (складът подрежда
   сам), затова номерът на палета се вижда само по цвят + етикет: един цвят =
   един палет. Индексът е по ред на първо появяване в черновата, не по номера —
   „палет 1" на Габрово и „палет 1" на Петрич са различни палети. */
var LL_PALLET_COLORS = ['#7c3aed', '#0891b2', '#d97706', '#16a34a', '#db2777', '#2563eb', '#65a30d', '#dc2626'];
function llDraftPalletColors(items){
  var map = {}, n = 0;
  (items || []).forEach(function(it){
    if(!llIsNumbered(it.kind) || it.pallet_no == null || it.pallet_no === '') return;
    var k = llPalletKey(it);
    if(!map.hasOwnProperty(k)) map[k] = LL_PALLET_COLORS[n++ % LL_PALLET_COLORS.length];
  });
  return map;
}
function llStoreOptions(sel){
  /* Изпращачът отпада от получателите: лист от Петрич за Петрич не е товар,
     а грешка, и би стигнал до собствената карта „Към мен" на същия човек.
     Заварена стойност се пази видима — иначе редакция на стар лист би я
     изтрила тихо при първото пре-рендиране. */
  var from = llActiveWarehouse();
  var opts = (llStores || []).filter(function(s){ return s !== from || s === sel; });
  /* „— избери обект —" е реален избор, не украса: редът без обект е празен
     ред, който при запис отпада. Без него селектът показва първия обект и
     човек може да запише лист за когото не трябва. */
  return '<option value=""'+(!sel?' selected':'')+'>— избери обект —</option>'+
    opts.map(function(s){
      return '<option'+(s===sel?' selected':'')+'>'+esc(s)+'</option>';
    }).join('');
}

/* ══════════════════════════════════════════════════════════
   АРТИКУЛИ ПО ПАЛЕТ (Пакет В1)

   „Стока на път" е месечна снимка (пълно зачистване и наливане, последно
   01.09.2026, документи до 25.08) и НЕ е оперативен източник. Товарният лист
   носи собственото си съдържание: всеки ред (палет / руло / насип) има своите
   артикули, защото всеки палет получава печатен опис.

   Артикулът е закачен за РЕДА в loading_list_items, не за документа.
   product_name и unit са КОПИЯ от каталога към момента на добавяне — листът е
   документ за това какво е натоварено ТОГАВА, и преименуван артикул в
   каталога не бива да пренаписва вече изпратен лист.

   Складът работи на телефон/таблет — затова двата пътя за добавяне са
   скенер и автодопълване, а не падащо меню със 106 000 реда. */

/* ─── Общи дребни ───────────────────────────────────────── */
/* Стойност за value="…". escVal() от shared.js НЕ бяга кавичката, а в
   каталога 1542 имена я съдържат (инчове: 1/2", 16") — всяко от тях би
   затворило атрибута и изсипало остатъка като markup. escAttr() бяга
   кавичката, но връща "—" за празно (през esc()), а празно поле трябва да
   е ПРАЗНО. Нулата също е стойност — escVal(0) дава "", което за „0 кашона"
   е грешно. */
function llAttr(v){
  if(v === null || v === undefined || v === "") return "";
  return escAttr(String(v));
}
/* „Коментар склад" — многоредово поле, което расте до 4 реда (18.11.2026,
   ll-nahodki т.11). Началната височина е по дължината на текста (~32 знака
   на ред при тази ширина), за да се вижда целият още при рисуване; при
   писане llGrowTa я досмята по scrollHeight. Над 4 реда — скрол в полето. */
var LL_TA_MAX_ROWS = 4;
var LL_TA_CSS = 'display:block;width:100%;min-width:120px;box-sizing:border-box;border-radius:5px;padding:2px 6px;font-size:12px;font-family:inherit;line-height:1.35;resize:vertical;overflow-y:auto;';
function llTaRows(text){
  var s = String(text == null ? '' : text);
  if(!s) return 1;
  var n = s.split('\n').reduce(function(a, line){ return a + Math.max(1, Math.ceil(line.length / 32)); }, 0);
  return Math.max(1, Math.min(LL_TA_MAX_ROWS, n));
}
function llGrowTa(el){
  if(!el || !el.style) return;
  var lh = 12 * 1.35, max = Math.round(lh * LL_TA_MAX_ROWS + 6);
  el.style.height = 'auto';
  var h = el.scrollHeight || 0;
  if(h > 0) el.style.height = Math.min(h + 2, max) + 'px';
  else el.style.height = '';
}
/* „12,5" → 12.5. Празно, нула, отрицателно и боклук → null: количеството е
   задължително и строго положително, а „0 бройки" на палет е грешка при
   въвеждане, не информация. */
function llParseQty(v){
  var s = String(v == null ? '' : v).replace(',', '.').trim();
  if(!s || !/^\d*\.?\d+$/.test(s)) return null;
  var n = parseFloat(s);
  return (isFinite(n) && n > 0) ? n : null;
}
/* Кашоните са по желание: празно → null (не е попълнено), иначе цяло ≥ 0.
   undefined значи „невалидно" и спира добавянето — различно от „празно". */
function llParseCartons(v){
  var s = String(v == null ? '' : v).trim();
  if(!s) return null;
  if(!/^\d+$/.test(s)) return undefined;
  return parseInt(s, 10);
}
function llFmtQty(n){
  if(n == null || n === '') return '—';
  var x = Number(n);
  if(!isFinite(x)) return esc(String(n));
  return String(Math.round(x * 1000) / 1000).replace('.', ',');
}
function llProdSum(products){
  var s = 0;
  (products || []).forEach(function(p){ var x = Number(p.qty); if(isFinite(x)) s += x; });
  return Math.round(s * 1000) / 1000;
}
/* Празната форма на ред. Пази се в самия ред (it._pf), не в DOM-а: всяко
   пре-рендиране на редактора (стрелка, смяна на обект) би изтрило наполовина
   въведен артикул, ако стойностите живееха само в полетата. */
function llEmptyPf(){
  return { sap_code:'', product_name:'', unit:'', qty:'', cartons:'', _picked:false, _inCat:null };
}
function llPfOf(i){
  var it = llDraft && llDraft.units[i];
  if(!it) return null;
  if(!it._pf) it._pf = llEmptyPf();
  if(!Array.isArray(it.products)) it.products = [];
  return it._pf;
}
/* Термин за PostgREST or=(…): запетая, скоби, звезда и кавички са СИНТАКСИС
   там. Оставени в термина, те разцепват списъка и заявката или гърми, или —
   по-лошо — тихо търси нещо друго. */
function llCatTerm(q){
  return String(q == null ? '' : q).replace(/[,()*"\\]/g, ' ').replace(/\s+/g, ' ').trim();
}
/* Един и същ баркод се чете различно според формата: UPC-A (12 цифри) идва
   като 12 или като EAN-13 с водеща нула. В каталога към 21.09.2026 има и
   двете форми (186 с 12 цифри, 204 с 13 и водеща 0) без нито едно
   припокриване, затова търсенето по двете форми не може да създаде фалшив
   дубликат — само хваща баркода, който иначе би бил „няма такъв". */
function llEanVariants(code){
  var c = String(code == null ? '' : code).replace(/\D/g, '');
  if(!c) return [];
  var out = [c];
  if(c.length === 12) out.push('0' + c);
  if(c.length === 13 && c.charAt(0) === '0') out.push(c.slice(1));
  return out;
}
/* Единицата Е палетът: „два пъти на един палет" значи в същата единица. */
function llSamePalletRows(i){
  var it = llDraft.units[i];
  return it ? [it] : [];
}

/* ─── Разгъване на блока ────────────────────────────────── */
function llToggleProducts(i){
  var it = llDraft && llDraft.units[i];
  if(!it) return;
  /* Спрямо ДЕЙСТВИТЕЛНОТО състояние, не спрямо флага: редът се ражда без
     него, а !undefined е true — тоест първият клик „свиваше" вече отворен
     блок и на екрана не се случваше нищо. */
  it._prodOpen = (it._prodOpen === false);
  renderLoadingLists();
  if(it._prodOpen) llFocusPf(i, 'sap');
}
function llFocusPf(i, f){
  var el = document.getElementById('ll-pf-' + f + '-' + i);
  if(el && el.focus) el.focus();
}

/* ─── Полетата на формата ───────────────────────────────── */
/* Пише в it._pf БЕЗ пре-рендиране: пре-рендиране при всеки клавиш би взело
   фокуса от полето, в което човекът пише. */
function llPfInput(i, field, val){
  var pf = llPfOf(i);
  if(!pf) return;
  pf[field] = val;
  if(field === 'sap_code'){
    /* Промененият код вече не е този, който е избран от каталога. */
    pf._picked = false; pf._inCat = null;
    llAcSchedule(i, val);
  }
  if(field === 'product_name' && !pf._picked) pf._inCat = null;
}
function llPfKey(i, field, ev){
  if(!ev || (ev.key !== 'Enter' && ev.keyCode !== 13)) return;
  if(ev.preventDefault) ev.preventDefault();
  if(field === 'sap_code'){
    /* Една подсказка — Enter я взима. Иначе фокусът отива към бройките и
       кодът ще се провери точно при добавяне. */
    var r = llAcResults[i] || [];
    if(r.length === 1){ llAcPick(i, 0); return; }
    llFocusPf(i, 'qty');
    return;
  }
  if(field === 'qty' || field === 'cartons') llAddProduct(i);
}

/* ─── Автодопълване от каталога ─────────────────────────── */
function llAcSchedule(i, val){
  if(llAcTimer) clearTimeout(llAcTimer);
  var term = llCatTerm(val);
  if(term.length < 3){ llAcResults[i] = []; llAcRender(i); return; }
  llAcTimer = setTimeout(function(){ llAcTimer = null; llAcFetch(i, term); }, 300);
}
function llAcFetch(i, term){
  var seq = ++llAcSeq;
  var t = encodeURIComponent(term);
  return sbGet('product_catalog',
    'or=(sap_code.ilike.' + t + '*,product_name.ilike.*' + t + '*)' +
    '&select=sap_code,product_name,default_unit&order=sap_code.asc&limit=8'
  ).then(function(rows){
    /* По-стар отговор, дошъл след по-нов, не бива да презапише списъка —
       иначе подсказките отговарят на „шуро", когато в полето пише „шуроп". */
    if(seq !== llAcSeq) return;
    llAcResults[i] = Array.isArray(rows) ? rows : [];
    llAcRender(i);
  });
}
function llAcRender(i){
  var box = document.getElementById('ll-pf-ac-' + i);
  if(!box) return;
  var r = llAcResults[i] || [];
  if(!r.length){ box.innerHTML = ''; box.style.display = 'none'; return; }
  box.innerHTML = r.map(function(p, k){
    return '<div data-i="'+i+'" data-k="'+k+'" onmousedown="event.preventDefault()" onclick="llAcPick(+this.dataset.i,+this.dataset.k)" '+
      'style="padding:7px 9px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:12.5px;">'+
      '<b style="font-family:DM Mono,monospace;">'+esc(p.sap_code)+'</b> · '+esc(p.product_name)+
      (p.default_unit ? ' <span style="color:#94a3b8;">('+esc(p.default_unit)+')</span>' : '')+'</div>';
  }).join('');
  box.style.display = 'block';
}
/* Избор на подсказка: попълва и трите полета И паметта, после фокус в
   бройките — там е следващото, което човекът трябва да въведе. */
function llAcPick(i, k){
  var p = (llAcResults[i] || [])[k];
  var pf = llPfOf(i);
  if(!p || !pf) return;
  llPfFromCatalog(i, p);
  llAcResults[i] = [];
  llAcRender(i);
  llFocusPf(i, 'qty');
}
function llPfFromCatalog(i, p){
  var pf = llPfOf(i);
  if(!pf) return;
  pf.sap_code = p.sap_code || '';
  pf.product_name = p.product_name || '';
  pf.unit = p.default_unit || '';
  pf._picked = true; pf._inCat = true;
  [['sap', pf.sap_code], ['name', pf.product_name], ['unit', pf.unit]].forEach(function(x){
    var el = document.getElementById('ll-pf-' + x[0] + '-' + i);
    if(el) el.value = x[1];
  });
}

/* ─── Добавяне ──────────────────────────────────────────── */
/* Кодът, въведен на ръка (без избрана подсказка), се проверява ТОЧНО срещу
   каталога. Намерен — името и мярката идват оттам. Не е намерен — складът НЕ
   се спира: иска се име на ръка и редът се маркира „не е в каталога".
   Проверката е при добавяне, не при писане, за да няма заявка на всеки клавиш. */
function llAddProduct(i){
  var it = llDraft && llDraft.units[i];
  var pf = llPfOf(i);
  if(!it || !pf) return Promise.resolve(false);
  var code = String(pf.sap_code || '').trim();
  if(!code){ toast('Въведи SAP код','#dc2626'); llFocusPf(i, 'sap'); return Promise.resolve(false); }
  var qty = llParseQty(pf.qty);
  if(qty == null){ toast('Бройките трябва да са число по-голямо от 0','#dc2626'); llFocusPf(i, 'qty'); return Promise.resolve(false); }
  var cartons = llParseCartons(pf.cartons);
  if(cartons === undefined){ toast('Кашоните са цяло число','#dc2626'); llFocusPf(i, 'ctn'); return Promise.resolve(false); }

  var ready = pf._picked
    ? Promise.resolve(true)
    : sbGet('product_catalog', 'sap_code=eq.' + encodeURIComponent(code) +
        '&select=sap_code,product_name,default_unit&limit=1').then(function(rows){
        var hit = Array.isArray(rows) && rows.length ? rows[0] : null;
        if(hit){
          pf.product_name = hit.product_name || pf.product_name;
          pf.unit = hit.default_unit || pf.unit;
          pf._inCat = true;
          return true;
        }
        pf._inCat = false;
        return true;
      });

  return ready.then(function(){
    var name = String(pf.product_name || '').trim();
    if(!name){
      toast('Кодът го няма в каталога — въведи име на ръка','#d97706');
      llFocusPf(i, 'name');
      return false;
    }
    /* Един и същ код два пъти на един палет е ПОЗВОЛЕН — различни партиди
       съществуват. Но двойното сканиране по погрешка е много по-често,
       затова се казва на глас. */
    var dup = llSamePalletRows(i).some(function(r){
      return (r.products || []).some(function(p){ return String(p.sap_code) === code; });
    });
    it.products.push({
      sap_code: code, product_name: name, unit: String(pf.unit || '').trim(),
      qty: qty, cartons: cartons, _inCat: pf._inCat !== false
    });
    if(dup) toast('⚠️ ' + code + ' вече е на този палет — добавен отново (друга партида?)','#d97706');
    it._pf = llEmptyPf();
    it._prodOpen = true;
    llAcResults[i] = [];
    renderLoadingLists();
    llFocusPf(i, 'sap');
    return true;
  });
}
function llRemoveProduct(i, j){
  var it = llDraft && llDraft.units[i];
  if(!it || !it.products || !it.products[j]) return;
  it.products.splice(j, 1);
  renderLoadingLists();
}

/* ─── „Вземи артикулите" от Стока на път ─────────────────
   Документът от снимката може да е остарял — затова копирането е с бутон, а
   не автоматично при отмятане на документа: складът решава дали съдържанието
   от 01.09 още е вярно. Документ, разстлан върху няколко палета, НЕ се
   разпределя сам — копира се в този ред и излишното се маха на ръка. */
/* „↺ Отново от Стока на път" — за реда, чиито артикули складът е изтрил или
   объркал и иска отначало. ЗАМЕНЯ, не добавя: добавяне към вече копираните би
   дублирало всичко. Ако на реда има артикули — пита, защото ръчните промени
   се губят. Снимката е вече заредена в llPendingDocs — нова заявка само ако
   документът го няма там (напр. снимката е наливана наново). */
function llTakeTransitProducts(i){
  var it = llDraft && llDraft.units[i];
  if(!it || !(it.docs || []).length) return Promise.resolve(0);
  if((it.products || []).length &&
     !confirm('Замени ' + it.products.length + ' артикула на реда с тези от Стока на път?')) return Promise.resolve(0);
  /* Единицата носи няколко документа — артикулите са сборът от ВСИЧКИТЕ. */
  var chain = Promise.resolve([]);
  it.docs.forEach(function(doc){
    chain = chain.then(function(acc){
      var key = llDocKey({ purchase_doc: doc, store_name: it.store_name });
      var d = llPendingDocs.find(function(x){ return llDocKey(x) === key; });
      if(d) return acc.concat(d.products);
      return sbGet('goods_transit', 'purchase_doc=eq.' + encodeURIComponent(doc) +
        '&store_name=eq.' + encodeURIComponent(it.store_name || '') +
        '&select=material_code,material_name,ordered_qty,remaining_qty,unit,position').then(function(rows){
        var list = (Array.isArray(rows) ? rows : []).slice().sort(function(a, b){
          /* position е ТЕКСТ в goods_transit — „10" < „2" лексикографски. */
          return (parseInt(a.position, 10) || 0) - (parseInt(b.position, 10) || 0);
        }).map(function(r){
          return { sap_code: r.material_code ? String(r.material_code) : '', product_name: r.material_name || '',
                   unit: r.unit || '', qty: llTransitQty(r) };
        });
        return acc.concat(list);
      });
    });
  });
  return chain.then(function(all){ return llApplyTransitProducts(i, all); });
}
function llApplyTransitProducts(i, source){
  var it = llDraft && llDraft.units[i];
  if(!it) return 0;
  var copy = llDocProductsCopy({ products: source });
  if(!copy.list.length){ toast('Документът няма артикули в Стока на път','#d97706'); return 0; }
  it.products = copy.list;
  it._prodOpen = true;
  var n = copy.list.length;
  toast('📦 Взети ' + n + ' артикула от ' + (it.docs.length > 1 ? it.docs.length + ' документа' : 'документ ' + it.docs[0]));
  renderLoadingLists();
  return n;
}

/* ─── Блокът в редактора ────────────────────────────────── */
var LL_PF_IN = 'border:1px solid #cbd5e1;border-radius:6px;padding:7px 8px;font-size:13px;';
/* Блокът се рендира, когато флагът е включен — или когато РЕДЪТ ВЕЧЕ има
   артикули (стара чернова): иначе те биха се записали наново, без човекът да
   ги вижда. */
function llProductsBlockShown(it){
  return llProductsOn || !!(it && it.products && it.products.length);
}
function llProductsBlockHtml(it, i){
  if(!llProductsBlockShown(it)) return '';
  var pr = it.products || [];
  /* РАЗГЪНАТ по подразбиране: артикулите са същината на реда, а зад бутон
     складът просто не ги въвеждаше. Тества се срещу false, не срещу истина —
     редовете се раждат на четири места (празна чернова, „Добави нов ред",
     материализиран документ, извънреден ред от обекта) и нито едно от тях не
     бива да помни да вдига флага. Свиването остава: llToggleProducts пише
     изричното false. */
  var open = it._prodOpen !== false;
  var h = '<div style="padding:4px 0 6px;">'+
    '<button data-i="'+i+'" onclick="llToggleProducts(+this.dataset.i)" style="border:none;background:none;color:#4f46e5;font-size:12px;font-weight:600;cursor:pointer;padding:2px 0;">'+
      (open ? '▾' : '▸')+' Артикули ('+pr.length+')'+
      (pr.length ? ' <span style="color:#94a3b8;font-weight:400;">· '+llFmtQty(llProdSum(pr))+'</span>' : '')+
    '</button>';
  if(!open) return h + '</div>';

  var pf = it._pf || llEmptyPf();
  h += '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:9px;margin-top:4px;">';
  /* Формата — flex-wrap, защото складът е на телефон: на тесен екран полетата
     слизат едно под друго, вместо да изтичат вдясно. */
  h += '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end;">'+
    /* Скенерът е зад app_settings 'loading_scan'. Изключен, бутонът НЕ се
       рендира — а с него не тръгва и зареждането на html5-qrcode (375 KB и
       достъп до камерата), защото llLoadScanLib се вика само оттук. */
    (llScanOn
      ? '<button data-i="'+i+'" onclick="llOpenScanner(+this.dataset.i)" style="border:none;background:#0f172a;color:#fff;border-radius:6px;padding:8px 12px;font-size:13px;font-weight:600;cursor:pointer;">📷 Сканирай</button>'
      : '')+
    '<div style="position:relative;flex:1 1 130px;min-width:120px;">'+
      '<input id="ll-pf-sap-'+i+'" data-i="'+i+'" value="'+llAttr(pf.sap_code)+'" placeholder="SAP код или име" autocomplete="off" '+
        'oninput="llPfInput(+this.dataset.i,\'sap_code\',this.value)" onkeydown="llPfKey(+this.dataset.i,\'sap_code\',event)" '+
        'style="'+LL_PF_IN+'width:100%;box-sizing:border-box;font-family:DM Mono,monospace;">'+
      '<div id="ll-pf-ac-'+i+'" style="display:none;position:absolute;left:0;right:0;top:100%;z-index:20;background:#fff;border:1px solid #cbd5e1;border-radius:6px;box-shadow:0 6px 16px rgba(0,0,0,.12);max-height:260px;overflow-y:auto;"></div>'+
    '</div>'+
    '<input id="ll-pf-name-'+i+'" data-i="'+i+'" value="'+llAttr(pf.product_name)+'" placeholder="Име" '+
      'oninput="llPfInput(+this.dataset.i,\'product_name\',this.value)" style="'+LL_PF_IN+'flex:2 1 180px;min-width:150px;">'+
    '<input id="ll-pf-unit-'+i+'" data-i="'+i+'" value="'+llAttr(pf.unit)+'" placeholder="Мярка" '+
      'oninput="llPfInput(+this.dataset.i,\'unit\',this.value)" style="'+LL_PF_IN+'width:64px;">'+
    '<input id="ll-pf-qty-'+i+'" data-i="'+i+'" value="'+llAttr(pf.qty)+'" placeholder="Бройки *" inputmode="decimal" '+
      'oninput="llPfInput(+this.dataset.i,\'qty\',this.value)" onkeydown="llPfKey(+this.dataset.i,\'qty\',event)" style="'+LL_PF_IN+'width:84px;">'+
    '<input id="ll-pf-ctn-'+i+'" data-i="'+i+'" value="'+llAttr(pf.cartons)+'" placeholder="Кашони" inputmode="numeric" '+
      'oninput="llPfInput(+this.dataset.i,\'cartons\',this.value)" onkeydown="llPfKey(+this.dataset.i,\'cartons\',event)" style="'+LL_PF_IN+'width:74px;">'+
    '<button data-i="'+i+'" onclick="llAddProduct(+this.dataset.i)" style="border:none;background:#16a34a;color:#fff;border-radius:6px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer;">➕ Добави</button>'+
    /* „Отново от Стока на път" върши работа само докато снимката я има. */
    ((it.docs || []).length && llTransitDocsOn
      ? '<button data-i="'+i+'" onclick="llTakeTransitProducts(+this.dataset.i)" title="Заменя артикулите на реда с тези на документа от Стока на път (снимката)" style="border:1px solid #ddd6fe;background:#f5f3ff;color:#6d28d9;border-radius:6px;padding:8px 12px;font-size:12.5px;font-weight:600;cursor:pointer;">↺ Отново от Стока на път</button>'
      : '')+
    '</div>';

  if(pr.length){
    /* Кодовете, които се повтарят на палета — за маркера „×2". */
    var seen = {};
    llSamePalletRows(i).forEach(function(r){
      (r.products || []).forEach(function(p){ seen[p.sap_code] = (seen[p.sap_code] || 0) + 1; });
    });
    h += '<div style="overflow-x:auto;margin-top:8px;"><table data-ll-products="'+i+'" style="width:100%;border-collapse:collapse;font-size:12.5px;">'+
      '<tr style="color:#64748b;text-align:left;"><th style="padding:4px 6px;">SAP код</th><th style="padding:4px 6px;">Име</th>'+
      '<th style="padding:4px 6px;">Мярка</th><th style="padding:4px 6px;text-align:right;">Бройки</th>'+
      '<th style="padding:4px 6px;text-align:right;">Кашони</th><th></th></tr>';
    pr.forEach(function(p, j){
      h += '<tr style="border-top:1px solid #e2e8f0;">'+
        '<td style="padding:4px 6px;font-family:DM Mono,monospace;white-space:nowrap;">'+esc(p.sap_code)+
          (seen[p.sap_code] > 1 ? ' <span title="Същият код е на палета повече от веднъж" style="color:#d97706;font-weight:700;">×'+seen[p.sap_code]+'</span>' : '')+'</td>'+
        '<td style="padding:4px 6px;">'+esc(p.product_name)+
          (p._inCat === false ? ' <span data-not-in-catalog="1" style="background:#fffbeb;color:#92400e;border:1px solid #fde68a;border-radius:20px;padding:0 6px;font-size:10px;font-weight:700;white-space:nowrap;">не е в каталога</span>' : '')+'</td>'+
        '<td style="padding:4px 6px;color:#64748b;">'+esc(p.unit || '—')+'</td>'+
        '<td style="padding:4px 6px;text-align:right;font-weight:600;">'+llFmtQty(p.qty)+'</td>'+
        '<td style="padding:4px 6px;text-align:right;">'+(p.cartons != null ? p.cartons : '—')+'</td>'+
        '<td style="padding:4px 6px;text-align:right;"><button data-i="'+i+'" data-j="'+j+'" onclick="llRemoveProduct(+this.dataset.i,+this.dataset.j)" title="Махни артикула" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:4px;padding:1px 7px;font-size:11px;cursor:pointer;">✕</button></td>'+
        '</tr>';
    });
    h += '</table></div>';
  }
  h += '</div></div>';
  return h;
}

/* ─── Скенер (html5-qrcode) ─────────────────────────────
   Зарежда се САМО при първото „Сканирай" — 375 KB и достъп до камера нямат
   работа в сесия, в която никой не сканира. Образецът е SheetJS в supply.js,
   плюс integrity: скрипт с достъп до камерата се взима само ако е байт в байт
   този, който е проверен (SRI от cdnjs за 2.3.8).

   ГЛОБАЛИ ОТ БИБЛИОТЕКАТА (не от този файл): __Html5QrcodeLibrary__,
   Html5Qrcode, Html5QrcodeScanner, Html5QrcodeSupportedFormats,
   Html5QrcodeScannerState, Html5QrcodeScanType — шест имена, сверени на
   21.09.2026 с 0 колизии в портала. Тукашният код ползва само Html5Qrcode и
   Html5QrcodeSupportedFormats. */
var LL_SCAN_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js';
var LL_SCAN_SRI = 'sha512-r6rDA7W6ZeQhvl8S7yRVQUKVHdexq+GAlNkNNqVC7YyIV+NwqCTJe2hDWCiffTyRNOeGEzRRJ9ifvRm/HCzGYg==';

function llLoadScanLib(){
  if(window.Html5Qrcode) return Promise.resolve(true);
  /* Второ натискане, докато първото още зарежда, чака СЪЩОТО зареждане —
     иначе скриптът се вмъква два пъти. */
  if(llScanLibPromise) return llScanLibPromise;
  llScanLibPromise = new Promise(function(resolve, reject){
    var s = document.createElement('script');
    s.src = LL_SCAN_LIB;
    s.setAttribute('integrity', LL_SCAN_SRI);
    s.setAttribute('crossorigin', 'anonymous');
    s.setAttribute('referrerpolicy', 'no-referrer');
    s.onload = function(){ resolve(true); };
    s.onerror = function(){
      /* Провалът НЕ остава кеширан — следващото натискане опитва наново
         (мрежата на склада идва и си отива). */
      llScanLibPromise = null;
      reject(new Error('scan lib'));
    };
    document.head.appendChild(s);
  });
  return llScanLibPromise;
}

function llOpenScanner(i){
  /* Гейтът е и тук, не само в рендера: бутонът може да бъде извикан от
     конзолата или от вече отворен екран, рендиран преди флагът да се смени.
     Иначе „скрит" значи само „не се вижда". */
  if(!llScanOn) return Promise.resolve(false);
  if(!llDraft || !llDraft.units[i]) return;
  llLoadScanLib().then(function(){
    llScanShowModal(i);
  }, function(){
    toast('Скенерът не се зареди — въведи SAP кода на ръка','#dc2626');
    llFocusPf(i, 'sap');
  });
}
/* ─── Камерата: фокус, резолюция, рамка, фенер ───────────────
   Гланцираното фолио отразява лампата точно върху черните линии и
   автофокусът „ловува" по отблясъка. Първата версия искаше само
   facingMode и декодерът получаваше размазан кадър в ниска резолюция.

   КЪДЕ ОТИВА КАКВО (сверено с html5-qrcode 2.3.8, 21.09.2026):
     · formatsToSupport и experimentalFeatures се четат от КОНСТРУКТОРА
       (new Html5Qrcode(id, config)). Подадени на start(), библиотеката ги
       пренебрегва мълчаливо — затова стоят там.
     · videoConstraints, qrbox, fps — в конфигурацията на start().
     · Фокусът/зумът/фенерът се прилагат СЛЕД старта върху живия трак.

   Всичко е ideal/advanced, нищо не е „задължително": непостижима стойност
   се пропуска, вместо getUserMedia да откаже камерата изобщо. */
function llScanStartConfig(){
  return {
    fps: 15,
    /* 1D кодът е широк и нисък — рамка ~85% ширина × 30% височина от
       визьора. Библиотеката отказва рамка под 50px, затова долна граница. */
    qrbox: function(vw, vh){
      var w = Math.floor((vw || 0) * 0.85), h = Math.floor((vh || 0) * 0.30);
      return { width: Math.max(50, Math.min(w, vw || w)), height: Math.max(50, Math.min(h, vh || h)) };
    },
    videoConstraints: {
      facingMode: 'environment',
      width:  { ideal: 1920 },
      height: { ideal: 1080 },
      advanced: [{ focusMode: 'continuous' }]
    }
  };
}
/* applyVideoConstraints може да ХВЪРЛИ синхронно (невалидни ограничения,
   скенерът вече спрян) или да ОТХВЪРЛИ (телефонът не поддържа). И двете са
   „не стана" — никое не бива да спре сканирането. Връща true/false. */
function llScanApply(inst, c){
  try {
    if(!inst || typeof inst.applyVideoConstraints !== 'function') return Promise.resolve(false);
    var p = inst.applyVideoConstraints(c);
    /* Библиотеката връща обещание; синхронен отговор без хвърляне е успех. */
    if(!p || typeof p.then !== 'function') return Promise.resolve(true);
    return p.then(function(){ return true; }, function(e){
      console.warn('llScan: ограниченията не бяха приети', c, e);
      return false;
    });
  } catch(e){
    console.warn('llScan: ограниченията не бяха приети', c, e);
    return Promise.resolve(false);
  }
}
function llScanAfterStart(inst){
  /* Модалът може да е затворен, докато камерата е тръгвала. */
  if(!llScan || llScan.inst !== inst) return Promise.resolve(false);
  var caps = null;
  try { caps = inst.getRunningTrackCapabilities ? inst.getRunningTrackCapabilities() : null; } catch(e){ caps = null; }
  var adv = [{ focusMode: 'continuous' }];
  /* Зум 2 — по-близо до малкия код, без човекът да доближава телефона
     толкова, че да излезе от фокус. Щом тракът казва обхвата си — не повече
     от максимума; казва ли, че зум няма — не се иска. Не казва ли нищо —
     опитва се, провалът е безвреден. */
  if(caps && caps.zoom && typeof caps.zoom.max === 'number'){
    var z = Math.min(2, caps.zoom.max);
    if(z > (typeof caps.zoom.min === 'number' ? caps.zoom.min : 1)) adv.push({ zoom: z });
  } else if(!caps){
    adv.push({ zoom: 2 });
  }
  var done = llScanApply(inst, { advanced: adv });
  llScan.torchOk = !!(caps && caps.torch);
  var tb = document.getElementById('ll-scan-torch');
  if(tb) tb.style.display = llScan.torchOk ? '' : 'none';
  return done;
}
/* Фенерът помага и при отблясък (равномерна светлина отпред гаси
   петното от лампата на тавана), и на тъмна рампа. */
function llScanToggleTorch(){
  if(!llScan || !llScan.inst || !llScan.torchOk) return Promise.resolve(false);
  var on = !llScan.torch, s = llScan;
  return llScanApply(s.inst, { advanced: [{ torch: on }] }).then(function(ok){
    if(!ok){ toast('Фенерът не се включи на този телефон','#d97706'); return false; }
    s.torch = on;
    var tb = document.getElementById('ll-scan-torch');
    if(tb){
      tb.style.background = on ? '#fde68a' : '#fff';
      tb.textContent = on ? '🔦 Изключи' : '🔦 Фенер';
    }
    return true;
  });
}
/* opts (по избор, 23.11.2026 — Преоценка ползва същия скенер):
     onRead(i, text) → Promise — вместо llHandleScannedEan; title — заглавие.
   Без opts поведението на Товарни листи е непроменено. */
function llScanShowModal(i, opts){
  opts = opts || {};
  llScanClose();
  var m = document.createElement('div');
  m.id = 'll-scan-modal';
  m.style.cssText = 'position:fixed;inset:0;z-index:400;background:rgba(15,23,42,.85);display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding:14px;overflow-y:auto;';
  m.innerHTML =
    '<div style="width:100%;max-width:480px;background:#fff;border-radius:12px;padding:12px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">'+
        '<div style="font-size:15px;font-weight:700;">'+esc(opts.title || '📷 Сканиране — поредно')+'</div>'+
        '<div style="display:flex;gap:6px;">'+
          /* Скрит, докато не се знае дали тракът има фенер — виж llScanAfterStart. */
          '<button id="ll-scan-torch" onclick="llScanToggleTorch()" style="display:none;border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:8px;padding:8px 12px;font-size:14px;font-weight:600;cursor:pointer;">🔦 Фенер</button>'+
          '<button onclick="llScanClose()" style="border:none;background:#16a34a;color:#fff;border-radius:8px;padding:8px 16px;font-size:14px;font-weight:600;cursor:pointer;">Готово</button>'+
        '</div>'+
      '</div>'+
      '<div id="ll-scan-view" style="width:100%;min-height:220px;background:#000;border-radius:8px;overflow:hidden;"></div>'+
      /* Подсказката е ИЗВЪН панела: панелът се пренаписва при всяко
         сканиране и би я изтрил. Ъгълът е реалният трик срещу отблясъка —
         директно отгоре лампата се отразява точно върху черните линии. */
      '<div id="ll-scan-hint" style="margin-top:6px;font-size:12px;color:#64748b;text-align:center;">Дръж кода в рамката, леко под ъгъл при гланц</div>'+
      '<div id="ll-scan-panel" style="margin-top:10px;font-size:13px;color:#475569;">Насочи камерата към баркода.</div>'+
    '</div>';
  document.body.appendChild(m);
  llScan = { row: i, inst: null, pending: null, choices: null, busy: false, last: '', lastAt: 0,
             torchOk: false, torch: false, onRead: opts.onRead || null };

  var fmts;
  try {
    var F = window.Html5QrcodeSupportedFormats;
    /* Само линейните кодове по стоката — по-бързо и без фалшиви попадения от
       QR кодове по опаковките. */
    fmts = F ? [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128] : undefined;
  } catch(e){ fmts = undefined; }
  try {
    var inst = new window.Html5Qrcode('ll-scan-view', {
      formatsToSupport: fmts,
      /* Родният BarcodeDetector (Chrome на Android) чете EAN много по-добре от
         JS декодера; където го няма, библиотеката пада към своя. */
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      verbose: false
    });
    llScan.inst = inst;
    /* Първият аргумент остава: библиотеката го ползва, ако videoConstraints
       бъде отхвърлен. Приеме ли ги, facingMode оттук се пренебрегва — затова
       е и вътре във videoConstraints. */
    inst.start({ facingMode: 'environment' }, llScanStartConfig(),
      function(text){ llScanOnRead(text); }, function(){ /* кадър без код — нормално */ }
    ).then(function(){
      llScanAfterStart(inst);
    }, function(){
      llScanPanel('<span style="color:#dc2626;font-weight:600;">Няма достъп до камерата.</span> Разреши камерата в браузъра или въведи кода на ръка.');
    });
  } catch(e){
    llScanPanel('<span style="color:#dc2626;font-weight:600;">Скенерът не тръгна.</span> Въведи кода на ръка.');
  }
}
function llScanPanel(html){
  var p = document.getElementById('ll-scan-panel');
  if(p) p.innerHTML = html;
}
/* Камерата вижда един и същ баркод в няколко поредни кадъра. Без паузата
   едно физическо сканиране би добавило артикула пет пъти. */
function llScanOnRead(text){
  if(!llScan || llScan.busy || llScan.pending || llScan.choices) return;
  var now = Date.now();
  if(text === llScan.last && now - llScan.lastAt < 1500) return;
  llScan.last = text; llScan.lastAt = now;
  llScan.busy = true;
  try { if(llScan.inst && llScan.inst.pause) llScan.inst.pause(true); } catch(e){}
  (llScan.onRead || llHandleScannedEan)(llScan.row, text).then(function(){ if(llScan) llScan.busy = false; });
}
function llScanResume(){
  if(!llScan) return;
  llScan.pending = null; llScan.choices = null;
  try { if(llScan.inst && llScan.inst.resume) llScan.inst.resume(); } catch(e){}
  llScanPanel('Насочи камерата към следващия баркод.');
}
function llScanClose(){
  var s = llScan;
  llScan = null;
  if(s && s.inst){
    try {
      var st = s.inst.stop();
      if(st && st.then) st.then(function(){ try { s.inst.clear(); } catch(e){} }, function(){});
    } catch(e){}
  }
  var m = document.getElementById('ll-scan-modal');
  if(m && m.parentNode) m.parentNode.removeChild(m);
}

/* ОБРАБОТКАТА НА ПРОЧЕТЕН КОД — единствената част от скенера, която се
   тества: камерата и библиотеката не съществуват в jsdom.
     0 резултата → „Няма такъв баркод", скенерът се затваря и фокусът е в
                   „SAP код": артикулът иска човешко внимание;
     1 резултат  → попълва кода/името/мярката и пита за бройки в модала;
     2+          → малък избор. */
function llHandleScannedEan(i, code){
  var vars = llEanVariants(code);
  if(!vars.length){
    toast('Прочетеният код не е баркод','#d97706');
    llScanResume();
    return Promise.resolve(0);
  }
  var q = vars.length === 1
    ? 'ean_code=eq.' + encodeURIComponent(vars[0])
    : 'ean_code=in.(' + vars.map(encodeURIComponent).join(',') + ')';
  return sbGet('product_catalog', q + '&select=sap_code,product_name,default_unit&limit=2').then(function(rows){
    var r = Array.isArray(rows) ? rows : [];
    if(!r.length){
      toast('Няма такъв баркод в каталога','#d97706');
      llScanClose();
      var pf = llPfOf(i);
      if(pf){ pf._picked = false; pf._inCat = null; }
      llFocusPf(i, 'sap');
      return 0;
    }
    if(r.length === 1){ llScanOffer(i, r[0]); return 1; }
    if(llScan) llScan.choices = r;
    llScanPanel('<div style="font-weight:600;margin-bottom:6px;">Баркодът съвпада с '+r.length+' артикула — избери:</div>'+
      r.map(function(p, k){
        return '<button data-k="'+k+'" onclick="llScanPick(+this.dataset.k)" style="display:block;width:100%;text-align:left;border:1px solid #cbd5e1;background:#fff;border-radius:6px;padding:8px 10px;margin-bottom:5px;font-size:13px;cursor:pointer;">'+
          '<b style="font-family:DM Mono,monospace;">'+esc(p.sap_code)+'</b> · '+esc(p.product_name)+'</button>';
      }).join('')+
      '<button onclick="llScanResume()" style="border:none;background:none;color:#64748b;font-size:12px;cursor:pointer;">Пропусни</button>');
    return r.length;
  });
}
function llScanPick(k){
  if(!llScan || !llScan.choices) return;
  var p = llScan.choices[k];
  llScan.choices = null;
  if(p) llScanOffer(llScan.row, p);
}
/* Намереният артикул влиза във формата на реда (it._pf) — ЕДНО място за
   състоянието, независимо дали кодът е дошъл от камерата или от клавиатурата.
   Модалът само показва бройките и „Добави". */
function llScanOffer(i, p){
  llPfFromCatalog(i, p);
  var pf = llPfOf(i);
  if(llScan) llScan.pending = p;
  var qid = 'll-scan-qty', cid = 'll-scan-ctn';
  llScanPanel(
    '<div style="font-weight:700;color:#0f172a;margin-bottom:6px;"><span style="font-family:DM Mono,monospace;">'+esc(p.sap_code)+'</span> · '+esc(p.product_name)+'</div>'+
    '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">'+
      '<input id="'+qid+'" data-i="'+i+'" value="'+llAttr(pf ? pf.qty : '')+'" placeholder="Бройки *" inputmode="decimal" '+
        'oninput="llPfInput(+this.dataset.i,\'qty\',this.value)" onkeydown="llScanKey(event)" style="'+LL_PF_IN+'width:110px;font-size:16px;">'+
      '<input id="'+cid+'" data-i="'+i+'" value="'+llAttr(pf ? pf.cartons : '')+'" placeholder="Кашони" inputmode="numeric" '+
        'oninput="llPfInput(+this.dataset.i,\'cartons\',this.value)" onkeydown="llScanKey(event)" style="'+LL_PF_IN+'width:90px;font-size:16px;">'+
      '<button onclick="llScanAdd()" style="border:none;background:#16a34a;color:#fff;border-radius:6px;padding:9px 16px;font-size:14px;font-weight:600;cursor:pointer;">➕ Добави</button>'+
      '<button onclick="llScanResume()" style="border:1px solid #e2e8f0;background:#fff;border-radius:6px;padding:9px 12px;font-size:13px;cursor:pointer;">Пропусни</button>'+
    '</div>'+
    '<div style="font-size:11.5px;color:#94a3b8;margin-top:6px;">Мярка: '+esc(p.default_unit || '—')+'</div>');
  var q = document.getElementById(qid);
  if(q && q.focus) q.focus();
}
function llScanKey(ev){
  if(!ev || (ev.key !== 'Enter' && ev.keyCode !== 13)) return;
  if(ev.preventDefault) ev.preventDefault();
  llScanAdd();
}
/* „Добави" в модала е СЪЩИЯТ llAddProduct() — валидацията е една. След успех
   скенерът продължава (режим „поредно"); при провал модалът остава, за да се
   поправят бройките. */
function llScanAdd(){
  if(!llScan) return Promise.resolve(false);
  var i = llScan.row;
  return llAddProduct(i).then(function(okAdd){
    if(!okAdd){
      var q = document.getElementById('ll-scan-qty');
      if(q && q.focus) q.focus();
      return false;
    }
    llScanResume();
    return true;
  });
}

/* ─── Документите от Стока на път: разгъване, търсене, чипове ─── */
/* Какво има в документа — само четене, ПРЕДИ отмятане. */
function llDocItemsHtml(d){
  var pr = d.products || [];
  if(!pr.length) return '<div style="font-size:12px;color:#94a3b8;padding:4px 0;">Документът няма артикули в снимката.</div>';
  var h = '<table data-ll-doc-prod="1" style="width:100%;border-collapse:collapse;font-size:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;">'+
    '<tr style="color:#64748b;text-align:left;"><th style="padding:4px 7px;">Код</th><th style="padding:4px 7px;">Име</th>'+
    '<th style="padding:4px 7px;text-align:right;">Количество</th><th style="padding:4px 7px;">Мярка</th></tr>';
  pr.forEach(function(p){
    h += '<tr style="border-top:1px solid #e2e8f0;">'+
      '<td style="padding:3px 7px;font-family:DM Mono,monospace;white-space:nowrap;">'+esc(p.sap_code)+'</td>'+
      '<td style="padding:3px 7px;">'+esc(p.product_name)+'</td>'+
      '<td style="padding:3px 7px;text-align:right;font-weight:600;">'+llFmtQty(p.qty)+'</td>'+
      '<td style="padding:3px 7px;color:#64748b;">'+esc(p.unit || '—')+'</td></tr>';
  });
  return h + '</table>';
}
function llToggleDocOpen(idx){
  var d = llPendingDocs[idx];
  if(!d) return;
  d._open = !d._open;
  renderLoadingLists();
}
/* Филтърът: текст (номер на документ — съдържа, или име на обект) И чип по
   обект. Двете се комбинират: „Петрич" + „4600" значи документите на Петрич,
   чийто номер съдържа 4600. */
function llDocShown(){
  var q = String(llDocQuery || '').trim().toLowerCase();
  return llPendingDocs.filter(function(d){
    if(llDocStore && d.store_name !== llDocStore) return false;
    if(!q) return true;
    return String(d.purchase_doc || '').toLowerCase().indexOf(q) >= 0 ||
           String(d.store_name || '').toLowerCase().indexOf(q) >= 0;
  });
}
/* Чиповете по обект се рендират ВИНАГИ — и при един обект (правило 11):
   иначе човек, който е избрал чип и после филтърът по текст остави един
   обект, няма откъде да се върне към „Всички". Броят в чипа е по ТЕКСТОВИЯ
   филтър, без чипа — за да казва какво ще види, ако го избере. */
function llDocFilterHtml(){
  var q = String(llDocQuery || '').trim().toLowerCase();
  var byText = llPendingDocs.filter(function(d){
    return !q || String(d.purchase_doc || '').toLowerCase().indexOf(q) >= 0 ||
                 String(d.store_name || '').toLowerCase().indexOf(q) >= 0;
  });
  var stores = [], cnt = {};
  llPendingDocs.forEach(function(d){
    var st = d.store_name || '';
    if(stores.indexOf(st) < 0) stores.push(st);
  });
  stores.sort();
  byText.forEach(function(d){ cnt[d.store_name || ''] = (cnt[d.store_name || ''] || 0) + 1; });
  var chip = function(val, label, n){
    var a = llDocStore === val;
    return '<button data-s="'+escAttr(val)+'" onclick="llSetDocStore(this.dataset.s)" style="border:none;padding:4px 11px;border-radius:40px;font-size:11.5px;font-weight:600;cursor:pointer;'+
      'background:'+(a?'#5b21b6':'#ede9fe')+';color:'+(a?'#fff':'#5b21b6')+';">'+esc(label)+' ('+n+')</button>';
  };
  return '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px;">'+
    '<input id="ll-doc-q" value="'+llAttr(llDocQuery)+'" placeholder="Търси документ / обект" autocomplete="off" '+
      'oninput="llSetDocQuery(this.value)" style="flex:1 1 200px;min-width:160px;border:1px solid #ddd6fe;border-radius:6px;padding:6px 9px;font-size:13px;">'+
    '</div>'+
    '<div data-ll-doc-chips="1" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">'+
      chip('', 'Всички', byText.length)+
      stores.map(function(st){ return chip(st, st || '—', cnt[st] || 0); }).join('')+
    '</div>';
}
/* Търсенето пре-рендира редактора — и връща фокуса и курсора в полето, иначе
   всеки клавиш би изхвърлял човека от него. */
function llSetDocQuery(v){
  llDocQuery = String(v == null ? '' : v);
  renderLoadingLists();
  var el = document.getElementById('ll-doc-q');
  if(el){
    if(el.focus) el.focus();
    try { var n = el.value.length; el.setSelectionRange(n, n); } catch(e){}
  }
}
function llSetDocStore(st){
  /* Повторен клик по избрания чип го маха — същото като „Всички". */
  llDocStore = (llDocStore === st) ? '' : String(st || '');
  renderLoadingLists();
}

function llEditorHtml(){
  if(!llDraft) return '';
  var isNew = !llCurrentId;
  var h = '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;">'+
    '<div class="pg-title" style="margin:0;">'+(isNew?'➕ Нов товарен лист':'✏️ Редакция на товарен лист')+'</div>'+
    '<button onclick="llBackToList()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">← Назад</button>'+
    '</div>';
  h += llDraftNoticeHtml();
  if(llCurrentId && llIncompleteSaves[llCurrentId]){
    h += '<div data-ll-incomplete="1" style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:8px;padding:9px 12px;margin-bottom:12px;font-size:13px;font-weight:600;">'+
      '⚠️ Последният запис не е довършен — артикулите в базата може да не отговарят на екрана. Натисни „💾 Запази черновата" пак.</div>';
  }

  /* а) Заглавие */
  h += '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;margin-bottom:12px;">'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;">'+
    '<div><label class="fl">Дата *</label><input type="date" class="fi" id="ll-date" value="'+esc(llDraft.list_date||'')+'" onchange="llSetDraftField(\'list_date\',this.value)"></div>'+
    '<div><label class="fl">Товарил</label><input class="fi" id="ll-by" value="'+llAttr(llDraft.executed_by)+'" oninput="llSetDraftField(\'executed_by\',this.value)"></div>'+
    '<div><label class="fl">Коментар</label><input class="fi" id="ll-comment" value="'+llAttr(llDraft.comment)+'" oninput="llSetDraftField(\'comment\',this.value)"></div>'+
    '</div></div>';

  /* б) Чакащи стокови документи — само при app_settings loading_transit_docs='on'.
     Изключен, блокът не се рендира ИЗОБЩО (не се крие със CSS): скритият
     блок пак иска снимката и пак лъже, че е налична. */
  if(llTransitDocsOn){
  h += '<div style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;padding:14px;margin-bottom:12px;">'+
    /* „Стока на път" е МЕСЕЧНА снимка, не оперативен източник. Датата стои в
       заглавието, за да не изглежда документ от 25.08 като днешен. */
    '<div style="font-size:13px;font-weight:700;color:#5b21b6;margin-bottom:8px;">📄 Документи от Стока на път ('+
      (llDocShown().length === llPendingDocs.length ? llPendingDocs.length : llDocShown().length+' от '+llPendingDocs.length)+')'+
      (llTransitSnapshot ? ' <span style="font-weight:400;color:#7c3aed;">· снимка към '+llFmtStamp(llTransitSnapshot)+'</span>' : '')+'</div>';
  if(llTransitError){
    h += '<div data-ll-transit-error="1" style="font-size:12px;color:#dc2626;font-weight:600;">⚠️ Стока на път не се зареди — документите не са показани. Листът може да се пише и без тях.</div>';
  } else if(!llPendingDocs.length){
    h += '<div style="font-size:12px;color:#7c3aed;">Няма чакащи документи от този склад.</div>';
  } else {
    h += llDocFilterHtml();
    var shown = llDocShown();
    if(!shown.length){
      h += '<div style="font-size:12px;color:#7c3aed;padding:6px 0;">Нищо не отговаря на търсенето.</div>';
    }
    h += '<table style="width:100%;border-collapse:collapse;font-size:12px;"><tr style="color:#7c3aed;text-align:left;">'+
      '<th style="padding:3px 6px;"></th><th style="padding:3px 6px;">Документ</th><th style="padding:3px 6px;">Обект</th>'+
      '<th style="padding:3px 6px;">Дата</th><th style="padding:3px 6px;text-align:right;">Артикули</th>'+
      '<th style="padding:3px 6px;">Към палет</th></tr>';
    /* data-i е индексът в llPendingDocs, НЕ в показания списък: филтърът
       крие редове, а llToggleDoc търси по пълния списък. */
    llPendingDocs.forEach(function(d, i){
      if(shown.indexOf(d) < 0) return;
      /* Клик по целия ред разгъва; чекбоксът и „Палет №" спират клика —
         иначе отмятането би разгъвало, а писането в полето — свивало. */
      h += '<tr data-ll-doc="'+i+'" data-i="'+i+'" onclick="llToggleDocOpen(this.dataset.i)" style="border-top:1px solid #ede9fe;cursor:pointer;'+(d._open?'background:#ede9fe;':'')+'">'+
        '<td style="padding:3px 6px;white-space:nowrap;" onclick="event.stopPropagation()">'+
          '<input type="checkbox" data-i="'+i+'" onclick="event.stopPropagation()" onchange="llToggleDoc(this.dataset.i)"'+(d.checked?' checked':'')+'></td>'+
        '<td style="padding:3px 6px;font-family:DM Mono,monospace;white-space:nowrap;">'+
          '<span style="color:#7c3aed;display:inline-block;width:12px;">'+(d._open?'▾':'▸')+'</span>'+esc(d.purchase_doc)+'</td>'+
        '<td style="padding:3px 6px;">'+esc(d.store_name)+'</td>'+
        '<td style="padding:3px 6px;">'+fmtDate(d.doc_date)+'</td>'+
        '<td style="padding:3px 6px;text-align:right;">'+d.items+'</td>'+
        '<td style="padding:3px 6px;white-space:nowrap;" onclick="event.stopPropagation()">'+
          (d.checked ? '' : llAttachTargets(d).map(function(ui){
            var u = llDraft.units[ui];
            return '<button data-i="'+i+'" data-u="'+ui+'" onclick="event.stopPropagation();llAttachDocToUnit(+this.dataset.i,+this.dataset.u)" title="Добавя номера към този палет" style="border:1px solid #ddd6fe;background:#fff;color:#6d28d9;border-radius:5px;padding:1px 7px;font-size:11px;font-weight:600;cursor:pointer;margin-right:3px;">+ към '+esc(LL_KIND_WORD[u.kind] || 'палет')+' '+esc(u.pallet_no)+'</button>';
          }).join(''))+'</td>'+
        '</tr>';
      if(d._open) h += '<tr data-ll-doc-items="'+i+'"><td></td><td colspan="5" style="padding:0 6px 8px;">'+llDocItemsHtml(d)+'</td></tr>';
    });
    h += '</table>';
    h += '<div style="font-size:11px;color:#7c3aed;margin-top:6px;">Отметнатият документ отива на НОВ палет за обекта. '+
      'Още документи на същия палет се добавят с номер в колоната „Изходящи №“ на реда.</div>';
  }
  h += '</div>';
  }

  /* 📋 Дължими клиентски заявки — над единиците, винаги (без флаг). */
  h += llCoBlockHtml();

  /* ⏳ Чакат в склада от Трансфери — винаги, и при 0 (18.12.2026). */
  h += llTrfBlockHtml();

  /* ⚡ Бързо добавяне — над „Редове", в карта като заглавието. */
  h += llQuickBarHtml();

  /* в–д) Редовете */
  h += '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;margin-bottom:12px;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">'+
    '<div style="font-size:13px;font-weight:700;">📦 Редове ('+llDraft.units.length+')</div>'+
    '<button onclick="llAddFreeRow()" style="border:1px dashed #94a3b8;background:#f8fafc;color:#475569;border-radius:6px;padding:5px 12px;font-size:12px;cursor:pointer;">➕ Добави нов ред</button>'+
    '</div>';
  if(!llDraft.units.length){
    h += '<div style="color:#94a3b8;font-size:12px;padding:10px 0;">Още няма редове. Отметни документ отгоре или добави нов ред.</div>';
  } else {
    h += '<div style="overflow-x:auto;"><table class="ll-tbl" style="width:100%;border-collapse:collapse;font-size:12px;min-width:900px;">'+
      '<tr style="color:#94a3b8;text-align:left;"><th style="padding:3px 6px;">#</th><th style="padding:3px 6px;">Вид</th>'+
      '<th style="padding:3px 6px;">Обект</th><th style="padding:3px 6px;">Изходящи №</th>'+
      '<th style="padding:3px 6px;">Коментар склад</th>'+
      '<th style="padding:3px 6px;" title="С този палет тръгва само част от документите">Частично</th>'+
      '<th class="ll-act" style="padding:3px 6px;"></th></tr>';
    var pColors = llDraftPalletColors(llDraft.units);
    llDraft.units.forEach(function(it, i){
      var isPallet = llIsNumbered(it.kind);
      var pColor = (isPallet && it.pallet_no != null && it.pallet_no !== '') ? pColors[llPalletKey(it)] : null;
      var hasDocs = (it.docs || []).length > 0;
      h += '<tr data-ll-unit="'+i+'" style="border-top:1px solid #f1f5f9;">'+
        '<td style="padding:3px 6px;color:#94a3b8;'+(pColor?'border-left:4px solid '+pColor+';':'')+'">'+(i+1)+'</td>'+
        '<td style="padding:3px 6px;white-space:nowrap;"><select data-i="'+i+'"'+(it.transfer_cargo_id?' disabled':'')+' onchange="llSetRowField(this.dataset.i,\'kind\',this.value)" style="border:1px solid #e2e8f0;border-radius:5px;padding:2px 4px;font-size:12px;">'+
          LL_KINDS.map(function(k){ return '<option value="'+k[0]+'"'+(it.kind===k[0]?' selected':'')+
            (((it.trfTop || []).length && !llIsNumbered(k[0])) ? ' disabled' : '')+'>'+k[1]+'</option>'; }).join('')+
        '</select>'+
          (pColor ? ' <span data-ll-pbadge="'+i+'" style="display:inline-block;background:'+pColor+';color:#fff;border-radius:10px;padding:1px 8px;font-size:10.5px;font-weight:700;">'+
            esc(LL_KIND_WORD[it.kind] || 'палет')+' '+esc(it.pallet_no)+'</span>' : '')+'</td>'+
        '<td style="padding:3px 6px;"><select id="ll-st-'+i+'" data-i="'+i+'"'+((it.transfer_cargo_id || (it.trfTop || []).length)?' disabled':'')+' onchange="llSetRowField(this.dataset.i,\'store_name\',this.value)" style="border:1px solid #e2e8f0;border-radius:5px;padding:2px 4px;font-size:12px;">'+llStoreOptions(it.store_name)+'</select></td>'+
        /* Изходящите номера са ЧИПОВЕ: Enter или запетая добавя номер, ✕ го
           маха. Единицата е един палет, а документите му — колкото са. */
        '<td style="padding:3px 6px;">'+(isPallet
          ? (it.docs || []).map(function(doc, k){
              return '<span data-ll-doc-chip="'+i+'-'+k+'" style="display:inline-block;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:12px;padding:1px 4px 1px 8px;margin:0 4px 3px 0;font-family:DM Mono,monospace;font-size:11.5px;">'+esc(doc)+
                ' <button data-i="'+i+'" data-k="'+k+'" onclick="llUnitDocRemove(+this.dataset.i,+this.dataset.k)" title="Махни номера" style="border:none;background:none;color:#dc2626;cursor:pointer;font-size:11px;padding:0 3px;">✕</button></span>';
            }).join('')+
            '<input class="ll-doc-in" id="ll-doc-in-'+i+'" data-i="'+i+'" value="'+llAttr(it._docDraft)+'" placeholder="'+(hasDocs ? 'още един номер' : 'един или няколко номера')+'" '+
              'oninput="llUnitDocInput(this.dataset.i,this.value)" onkeydown="llUnitDocKey(+this.dataset.i,event)" onchange="llUnitDocCommit(+this.dataset.i,this.value)" '+
              'style="width:150px;border:1px solid #e2e8f0;border-radius:5px;padding:2px 5px;font-size:12px;font-family:DM Mono,monospace;">'
          /* Насипът няма палет, на който да се събират документи — едно поле за
             един номер, както преди чиповете. */
          : '<input class="ll-doc-in" id="ll-doc-in-'+i+'" data-i="'+i+'" data-single="1" value="'+llAttr((it.docs || [])[0])+'" placeholder="без" '+
              'oninput="llUnitDocSingle(this.dataset.i,this.value)" onchange="renderLoadingLists()" '+
              'style="width:150px;border:1px solid #e2e8f0;border-radius:5px;padding:2px 5px;font-size:12px;font-family:DM Mono,monospace;">')+'</td>'+
        '<td style="padding:3px 6px;">'+
          /* При извънгабаритния полето сменя смисъла си: то вече не е бележка
             встрани, а ОПИСАНИЕТО на товара. Затова получава заглавие и
             червена рамка, докато е празно — иначе складът го подминава като
             всяко друго незадължително поле. */
          llTrfUnitBadge(it)+
          llTrfTopEditHtml(it, i)+
          (llIsOversize(it.kind) ? '<div style="font-size:10px;font-weight:700;color:#92400e;margin-bottom:2px;">Какъв е товарът *</div>' : '')+
          /* Многоредово поле, което расте до 4 реда (18.11.2026, т.11) — дълъг
             коментар се вижда целият. oninput НЕ прерисува редактора. */
          '<textarea id="ll-wc-'+i+'" data-i="'+i+'" rows="'+llTaRows(it.warehouse_comment)+'"'+
          (llIsOversize(it.kind) ? ' placeholder="напр. стелажи, ламперия…"' : '')+
          ' oninput="llSetRowField(this.dataset.i,\'warehouse_comment\',this.value);llGrowTa(this)" style="'+LL_TA_CSS+'border:1px solid '+(llOversizeNeedsComment(it)?'#fca5a5':'#e2e8f0')+';">'+llAttr(it.warehouse_comment)+'</textarea>'+
          llCoChipHtml(it, i)+
          /* „Стока в стока" — по една група на ред; проверката е при запис. */
          '<div style="font-size:10px;font-weight:700;color:#92400e;margin:4px 0 2px;">📦 Стока в стока</div>'+
          '<textarea id="ll-nc-'+i+'" data-i="'+i+'" rows="2" placeholder="'+llAttr(LL_NESTED_HINT)+'" title="'+llAttr(LL_NESTED_HINT)+'"'+
          ' oninput="llSetRowField(this.dataset.i,\'nested_codes\',this.value)" style="width:100%;min-width:120px;box-sizing:border-box;border:1px solid #e2e8f0;border-radius:5px;padding:2px 6px;font-size:12px;font-family:DM Mono,monospace;resize:vertical;">'+llAttr(it.nested_codes)+'</textarea></td>'+
        '<td style="padding:3px 6px;text-align:center;white-space:nowrap;">'+(!hasDocs
          ? '<span style="color:#cbd5e1;" title="Единица без документ — няма какво да остане чакащо">—</span>'
          : '<input type="checkbox" data-i="'+i+'" onchange="llSetRowPartial(this.dataset.i,this.checked)"'+(it.partial?' checked':'')+' title="Само част от документите тръгва с този товар — отмятането няма да ги затвори в Стока на път">')+'</td>'+
        '<td class="ll-act" style="padding:3px 6px;white-space:nowrap;">'+
          '<button data-i="'+i+'" onclick="llMoveRow(+this.dataset.i,-1)" title="Нагоре" style="border:1px solid #e2e8f0;background:#fff;border-radius:4px;padding:1px 6px;font-size:11px;cursor:pointer;">↑</button>'+
          '<button data-i="'+i+'" onclick="llMoveRow(+this.dataset.i,1)" title="Надолу" style="border:1px solid #e2e8f0;background:#fff;border-radius:4px;padding:1px 6px;font-size:11px;cursor:pointer;margin-left:2px;">↓</button>'+
          '<button data-i="'+i+'" onclick="llRemoveRow(+this.dataset.i)" title="Махни реда" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:4px;padding:1px 6px;font-size:11px;cursor:pointer;margin-left:2px;">✕</button>'+
        '</td></tr>'+
        (llProductsBlockShown(it) ? '<tr data-ll-prodrow="'+i+'"><td></td><td colspan="6" style="padding:0 6px 6px;">'+llProductsBlockHtml(it, i)+'</td></tr>' : '');
    });
    h += '</table></div>';
    /* Втори „➕ Добави нов ред" под таблицата — молба на складовете: при дълги
       листи всеки нов ред значеше скрол до горния бутон и обратно. Същата
       функция като горния бутон (llAddFreeRow) — логиката е на едно място.
       Само когато има редове: при празна чернова горният е точно над текста. */
    h += '<div style="text-align:left;margin-top:8px;">'+
      '<button data-ll-add-bottom="1" onclick="llAddFreeRow()" style="border:1px dashed #94a3b8;background:#f8fafc;color:#475569;border-radius:6px;padding:5px 12px;font-size:12px;cursor:pointer;">➕ Добави нов ред</button>'+
      '</div>';
  }
  h += '</div>';

  h += '<div style="display:flex;gap:8px;justify-content:flex-end;">'+
    '<button onclick="llBackToList()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:8px 18px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button onclick="llSaveDraft()" style="border:none;background:#7c3aed;color:#fff;border-radius:8px;padding:8px 20px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази черновата</button>'+
    '</div>';
  return h;
}

/* Редовете за базата — преномерирани 1..N по реда на екрана. position НЕ се
   изчислява от created_at: редовете се записват накуп и таймстампите им
   съвпадат до милисекунда. */
function llBuildItemRows(listId, items){
  return (items || []).map(function(it, i){
    var row = {
      list_id: listId,
      position: i + 1,
      kind: it.kind,
      pallet_no: llIsNumbered(it.kind) ? (it.pallet_no != null ? it.pallet_no : null) : null,
      pallet_total: llIsNumbered(it.kind) ? (it.pallet_total != null ? it.pallet_total : null) : null,
      purchase_doc: it.purchase_doc || null,
      clears_doc: it.clears_doc || null,
      store_name: it.store_name,
      warehouse_comment: it.warehouse_comment || null,
      nested_codes: llNestedParse(it.nested_codes).value,
      partial: !!it.partial,
      /* Винаги изрично — и null: махната с „✕" връзка трябва да падне и в
         базата при PATCH, не да остане старата. */
      client_order_id: it.client_order_id || null
    };
    /* Само когато го има: редът от Трансфери се маха с реда, не с null. */
    if(it.transfer_cargo_id) row.transfer_cargo_id = it.transfer_cargo_id;
    return row;
  });
}
/* Единиците → редове за базата. Единица с N документа е N реда със СЪЩИТЕ
   вид / № / обект / коментар / „частично" (минимум един, дори без документ).
   id-то на всеки ред е на вече записания (по реда на docs), иначе резервно,
   иначе null (нов). Редовете, които нищо не заема, отиват в del. */
function llDraftFlat(){
  var rows = [], del = [];
  llDraft.units.forEach(function(u){
    var spare = (u._spareIds || []).slice();
    var ids = u._rowIds || [];
    var n = Math.max(1, (u.docs || []).length);
    /* Товарът от Трансфери стои на ЕДИН ред (уникален индекс): на реда, който
       вече го носи, иначе на първия. */
    var rowIdsK = [];
    for(var k = 0; k < n; k++){
      var rid = ids[k] || spare.shift() || null;
      rowIdsK.push(rid);
      rows.push({
        id: rid,
        kind: u.kind, pallet_no: u.pallet_no, pallet_total: u.pallet_total,
        purchase_doc: (u.docs || [])[k] || null, clears_doc: u.clears_doc || null,
        store_name: u.store_name, warehouse_comment: u.warehouse_comment, nested_codes: u.nested_codes,
        partial: !!u.partial && (u.docs || []).length > 0,
        client_order_id: u.client_order_id || null,
        _unit: u, _first: k === 0
      });
    }
    if(u.transfer_cargo_id){
      var tk = rowIdsK.indexOf(u._trfRowId || '__none__');
      rows[rows.length - n + (tk < 0 ? 0 : tk)].transfer_cargo_id = u.transfer_cargo_id;
    }
    /* Товарите ВЪРХУ единицата — СЛЕД нейните редове. Вид / № / обект — на
       единицата; коментар и стокова — свои (по коментара llTrfTopRows ги
       различава при зареждане). */
    (u.trfTop || []).forEach(function(t){
      rows.push({
        id: t.rowId || null,
        kind: u.kind, pallet_no: u.pallet_no, pallet_total: u.pallet_total,
        purchase_doc: t.doc || null, clears_doc: null,
        store_name: u.store_name, warehouse_comment: t.comment, nested_codes: null,
        partial: false, client_order_id: null, transfer_cargo_id: t.cid,
        _unit: u, _top: t, _first: false
      });
    });
    (u._trfDel || []).forEach(function(id){ if(id) del.push(id); });
    ids.slice(n).forEach(function(id){ if(id) del.push(id); });
    spare.forEach(function(id){ del.push(id); });
  });
  return { rows: rows, del: del };
}
/* След запис id-тата на редовете се връщат в единиците — иначе следващото
   „Запази" би вмъкнало същите редове втори път. */
function llSyncUnitIds(flatRows){
  llDraft.units.forEach(function(u){ u._rowIds = []; u._spareIds = []; u._trfDel = []; });
  flatRows.forEach(function(r){
    if(r._top){ r._top.rowId = r.id || null; return; }
    if(!r.id) return;
    var u = r._unit;
    if(u.docs.length) u._rowIds.push(r.id); else u._spareIds.push(r.id);
  });
}
function llSaveDraft(){
  if(!llDraft) return;
  if(!llDraft.list_date){ toast('Избери дата','#dc2626'); return; }
  /* Недокоснатите редове от новия лист отпадат ТИХО — те не са грешка, а
     непопълнена бланка. Редът, който човекът Е започнал (сложил е документ
     или артикули) без да избере обект, СИ Е грешка и спира записа.
     Списъкът се смалява на място: при провал по-нататък редакторът остава
     отворен и в него стои точно това, което ще бъде записано. */
  /* Недовършеният текст в полето за номер влиза в единицата — иначе номер,
     написан без Enter, би се загубил при запис. */
  llDraft.units.forEach(function(u, i){ if(String(u._docDraft || '').trim()) llUnitDocAdd(i, u._docDraft); });
  /* Ред без обект и без изходящ №, но с „Коментар склад" или „Стока в стока",
     НЕ отпада тихо (18.11.2026, ll-nahodki т.2): написаното е работа, която
     иначе изчезва без следа. Спира записа и казва кой ред. Напълно празните
     редове продължават да отпадат тихо. */
  var orphan = llDraft.units.findIndex(function(it){
    return llBlankRow(it) && (String(it.warehouse_comment || '').trim() || String(it.nested_codes || '').trim());
  });
  if(orphan >= 0){
    toast('Ред '+(orphan + 1)+': има коментар или „Стока в стока“, но липсва обект получател','#dc2626');
    renderLoadingLists();
    var os = document.getElementById('ll-st-' + orphan);
    if(os && os.focus) os.focus();
    return;
  }
  var kept = llDraft.units.filter(function(it){ return !llBlankRow(it); });
  var dropped = llDraft.units.length - kept.length;
  llDraft.units = kept;
  if(!llDraft.units.length){ toast('Добави поне един ред','#dc2626'); renderLoadingLists(); return; }
  var missing = llDraft.units.filter(function(it){ return !String(it.store_name || '').trim(); }).length;
  if(missing){ toast('Има ред с документ или артикули, но без обект получател','#dc2626'); renderLoadingLists(); return; }
  /* Извънгабаритен ред без описание НЕ се записва. На рампата обектът вижда
     „извънгабаритен 1 от 2" и нищо друго — нито артикули, нито документ му
     казват какво чака. Проверката е СЛЕД отпадането на празните редове:
     недокоснат ред с вид „извънгабаритен" е непопълнена бланка, не грешка. */
  var noDesc = llDraft.units.findIndex(llOversizeNeedsComment);
  if(noDesc >= 0){
    toast('Извънгабаритният ред иска описание — какъв е товарът','#dc2626');
    renderLoadingLists();
    var wc = document.getElementById('ll-wc-' + noDesc);
    if(wc && wc.focus) wc.focus();
    return;
  }
  /* „Стока в стока": невалидна група спира ЦЕЛИЯ запис — нищо не тръгва към
     базата, докато складът не я поправи. */
  for(var ni = 0; ni < llDraft.units.length; ni++){
    var np = llNestedParse(llDraft.units[ni].nested_codes);
    if(!np.ok){
      toast('Стока в стока, ред '+(ni + 1)+': „'+np.bad+'“ — само цифри и /, поне 2 кода в група','#dc2626');
      renderLoadingLists();
      var nc = document.getElementById('ll-nc-' + ni);
      if(nc && nc.focus) nc.focus();
      return;
    }
  }
  if(dropped) renderLoadingLists();
  /* Палетите се преномерират плътно ПРЕДИ записа — иначе „палет 2 от 5"
     обещава на обекта палет, който не съществува. */
  llRenumberPallets(llDraft.units);

  var head = {
    warehouse: llActiveWarehouse(),
    list_date: llDraft.list_date,
    executed_by: llDraft.executed_by || null,
    comment: llDraft.comment || null,
    status: 'draft'
  };
  if(llCurrentId){
    sbPatch('loading_lists','id=eq.'+llCurrentId, head).then(function(res){
      if(!res.ok){ toast('Грешка при запис на листа: '+sbErrMsg(res),'#dc2626'); return; }
      llWriteItems(llCurrentId);
    });
    return;
  }
  head.created_by = llActor();
  sbPostReturn('loading_lists', head).then(function(res){
    if(!res.ok || !res.row){ toast('Грешка при запис на листа: '+sbErrMsg(res),'#dc2626'); return; }
    llCurrentId = res.row.id;
    llWriteItems(res.row.id);
  });
}
/* Съществуващите редове се PATCH-ват поименно, новите се вмъкват накуп.
   Провалът на редовете НЕ се поглъща: заглавието вече е записано, тоест в
   базата стои лист без съдържание — точно това казва маркерът. */
function llWriteItems(listId){
  var flat = llDraftFlat();
  var rows = flat.rows;
  llDraft._flat = rows;
  var existing = rows.filter(function(it){ return !!it.id; });
  var fresh    = rows.filter(function(it){ return !it.id; });
  var pos = {};
  rows.forEach(function(it, i){ if(it.id) pos[it.id] = i + 1; });

  var patches = existing.map(function(it){
    var row = llBuildItemRows(listId, [it])[0];
    row.position = pos[it.id];
    delete row.list_id;
    return sbPatch('loading_list_items','id=eq.'+it.id, row);
  });
  /* Редовете без чип (махнати документи, резервни id-та) се трият СЛЕД
     обновяването: паднала връзка по средата оставя повече, не по-малко. */
  var deletes = flat.del.map(function(id){ return sbDelete('loading_list_items','id=eq.'+id); });
  Promise.all(patches.concat(deletes)).then(function(pres){
    var bad = pres.filter(function(r){ return !r.ok; });
    if(bad.length){
      llIncompleteSaves[listId] = true;
      console.error('llWriteItems: '+bad.length+' реда не бяха обновени', bad[0] && bad[0].error);
      toast('⚠️ '+bad.length+' реда НЕ бяха обновени: '+sbErrMsg(bad[0]),'#dc2626');
      llBackToList();
      return;
    }
    if(!fresh.length){ llWriteProducts(listId); return; }
    /* Позициите на новите се смятат от ЦЕЛИЯ списък, не от подсписъка. */
    var out = [];
    rows.forEach(function(it, i){
      if(it.id) return;
      var r = llBuildItemRows(listId, [it])[0];
      r.position = i + 1;
      /* Масовият INSERT иска ЕДНИ И СЪЩИ ключове във всеки обект (PostgREST
         PGRST102 „All object keys must match“) — затова и null тук. Само при
         INSERT: PATCH-ът нарочно не носи ключа (виж llBuildItemRows). */
      if(!('transfer_cargo_id' in r)) r.transfer_cargo_id = null;
      out.push(r);
    });
    sbPost('loading_list_items', out).then(function(res){
      if(!res.ok){
        llIncompleteSaves[listId] = true;
        console.error('llWriteItems: редовете НЕ бяха записани', res.error);
        toast('⚠️ Листът е записан БЕЗ редовете: '+sbErrMsg(res),'#dc2626');
        llBackToList();
        return;
      }
      llWriteProducts(listId);
    });
  });
}
/* ─── ЗАПИС НА АРТИКУЛИТЕ ──────────────────────────────────
   Вика се СЛЕД като редовете са записани. Два проблема, които определят реда:

   1) Новите редове се вмъкват със sbPost (return=minimal) и id-тата им НЕ се
      връщат, а артикулът иска item_id. Затова редовете на листа се четат
      наново (id, position) и се съпоставят по position: тя е 1..N от екрана
      и е уникална в рамките на листа. Две с една позиция значи, че някъде
      стои ред, който не е на екрана — това спира записа на глас, вместо да
      закачи артикулите за грешния палет.

   2) Първо ВМЪКВАНЕ, после триене на старите — не обратно. Складът е на
      телефон с мрежа, която идва и си отива: „изтрий, после вмъкни" при
      паднала връзка по средата оставя палета БЕЗ опис. Обратният ред в
      най-лошия случай дава дубликат, който се вижда и се оправя със следващ
      запис. Старите се различават от новите по created_at на СЪРВЪРА: всички
      редове от едно INSERT получават едно и също now() (началото на
      транзакцията), а старите са от по-ранна транзакция. Часовникът на
      телефона не участва.

   Провалът НЕ връща към списъка: черновата остава отворена с артикулите в
   паметта, редовете вече имат id, и „Запази" пак довършва записа.

   ЗА В2: всеки запис на черновата ПРЕПИСВА артикулите (нови id-та, стари
   изтрити). Безопасно е само защото received_qty не може да съществува върху
   чернова — обектът не вижда черновите. Щом В2 започне да пише received_qty,
   то трябва да става САМО след status='sent', иначе следващото „Запази" го
   изтрива мълчаливо. */
function llWriteProducts(listId){
  var anyNow = llDraft.units.some(function(it){ return (it.products || []).length; });
  var flatRows = llDraft._flat || llDraftFlat().rows;
  /* Лист, който не ползва артикули нито сега, нито преди — нула заявки. Така
     записът на всички стари листи остава точно какъвто беше. */
  if(!anyNow && !llDraft._hadProducts){ llFinishSave(listId); return Promise.resolve(true); }

  return sbGet('loading_list_items','list_id=eq.'+listId+'&select=id,position').then(function(rows){
    var byPos = {}, dup = false;
    (Array.isArray(rows) ? rows : []).forEach(function(r){
      if(byPos[r.position]) dup = true;
      byPos[r.position] = r.id;
    });
    var noId = 0;
    flatRows.forEach(function(r, i){
      var id = byPos[i + 1];
      if(id) r.id = id; else noId++;
    });
    llSyncUnitIds(flatRows);
    if(dup) return llProductsFailed(listId, 'в листа има два реда с една и съща позиция');
    if(noId) return llProductsFailed(listId, noId + ' реда не бяха намерени след записа');

    var ids = flatRows.map(function(r){ return r.id; });
    var out = [];
    /* Артикулите на единицата отиват в ПЪРВИЯ ѝ ред — както и досега. */
    flatRows.forEach(function(r){
      if(!r._first) return;
      (r._unit.products || []).forEach(function(pr, j){
        out.push({
          item_id: r.id, position: j + 1,
          sap_code: pr.sap_code, product_name: pr.product_name,
          unit: pr.unit || null, qty: pr.qty,
          cartons: (pr.cartons === null || pr.cartons === undefined || pr.cartons === '') ? null : pr.cartons
        });
      });
    });
    var mine = 'item_id=in.(' + ids.join(',') + ')';

    if(!out.length){
      /* Всички артикули са махнати на екрана — махат се и в базата. */
      return sbDelete('loading_list_products', mine).then(function(d){
        if(!d.ok) return llProductsFailed(listId, 'старите артикули НЕ бяха изтрити: ' + sbErrMsg(d));
        llFinishSave(listId);
        return true;
      });
    }
    return sbPostReturn('loading_list_products', out).then(function(res){
      if(!res.ok || !res.row) return llProductsFailed(listId, 'артикулите НЕ бяха записани: ' + sbErrMsg(res));
      var t = res.row.created_at;
      /* Без часа на новите няма как да се различат от старите — триене „на
         сляпо" би изтрило и тях. По-добре дубликат, отколкото празен палет. */
      if(!t) return llProductsFailed(listId, 'сървърът не върна час на записа — старите артикули НЕ са изтрити');
      return sbDelete('loading_list_products', mine + '&created_at=lt.' + encodeURIComponent(t)).then(function(d){
        if(!d.ok) return llProductsFailed(listId, 'старите артикули НЕ бяха изтрити — има дублирани редове: ' + sbErrMsg(d));
        llFinishSave(listId);
        return true;
      });
    });
  });
}
function llProductsFailed(listId, why){
  llIncompleteSaves[listId] = true;
  console.error('llWriteProducts: ' + why);
  toast('⚠️ Редовете са записани, но ' + why + '. Натисни „Запази" пак.', '#dc2626');
  /* Остава в редактора — виж коментара над llWriteProducts. */
  llView = 'edit';
  renderLoadingLists();
  return false;
}
function llFinishSave(listId){
  delete llIncompleteSaves[listId];
  toast('✅ Черновата е записана');
  /* След запис складът иска да ВИДИ какво е записал (и да печата етикети) —
     не да се връща в списъка и да търси листа. Прегледът е на СЪЩИЯ лист.
     Данните се презареждат: нов лист още го няма в llLists, а редовете на
     стар са остарели; loadLoadingLists() рисува при пристигането им. */
  llDraft = null; llPendingDocs = [];
  llCurrentId = listId;
  llView = 'view';
  loadLoadingLists();
}

/* ─── ПРЕХОДИ ───────────────────────────────────────────────── */
function llSendList(id){
  if(!llCanEdit()){ toast('Нямаш права за това действие','#dc2626'); return; }
  /* Редовете се снимат ПРЕДИ PATCH-а: loadLoadingLists() по-долу презарежда
     llItems асинхронно и известието би тръгнало срещу празен масив, ако ги
     четеше след това. */
  var rows = llItemsOf(id).slice();
  var noProd = rows.filter(function(it){ return !(it.products || []).length; }).length;
  /* Питането за описа е ПЪРВО: отговори ли човекът „не" на него, няма смисъл
     да го питаме и второто. Обратният ред би значел два диалога за отказ. */
  /* СНИМКИТЕ СА ЗАДЪЛЖИТЕЛНИ. Проверката е ТУК, вътре в самото изпращане, а
     не само в бутона: llSendList е единственият път до status='sent' и
     единственото място, през което минават и кликът, и извикването наум.
     Гейт само в рендера значи „скрито", не „невъзможно". */
  var nPh = llPhotosOf(id, 'sent').length;
  if(nPh < LL_PHOTO_MIN){
    toast('Трябват поне ' + LL_PHOTO_MIN + ' снимки на натоварването — качени са ' + nPh,'#dc2626');
    return;
  }
  if(noProd && !confirm(noProd + (noProd === 1 ? ' ред е без артикули.' : ' реда са без артикули.') +
     ' Изпращаш ли така?')) return;
  if(!confirm('Изпрати товарния лист към обектите?')) return;
  var sentAt = new Date().toISOString();
  return sbPatch('loading_lists','id=eq.'+id,{status:'sent', sent_at:sentAt}).then(function(res){
    if(!res.ok){ toast('Грешка при изпращане: '+sbErrMsg(res),'#dc2626'); return; }
    toast('📤 Товарният лист е изпратен');
    var l = llLists.find(function(x){ return String(x.id) === String(id); });
    if(l){ l.status = 'sent'; l.sent_at = sentAt; }
    /* Товарите от Трансфери продължават веригата там (18.12.2026). Провалът
       не връща листа в draft — банер и „🔁 Продължи в Трансфери". */
    var trfP = llTrfContinue(l || { id: id, warehouse: llActiveWarehouse(), sent_at: sentAt }, rows);
    /* Fire-and-forget: провалът не връща листа в draft — той ВЕЧЕ е изпратен. */
    if(l) llNotifySent(l, rows);
    /* Етап 2: свързаните клиентски заявки → „Изпратена". Докато върви,
       червеният ред в изгледа не се смята (state 'sending'); после — наново
       от базата. Провалът тук не пипа листа. */
    llCoSync[String(id)] = { state: 'sending', pending: [], unverified: [] };
    llCoAutoSent({ id: id, warehouse: (l && l.warehouse) || llActiveWarehouse() }, '📤 Товарният лист е изпратен').then(function(){
      delete llCoSync[String(id)];
      if(llView === 'view' && String(llCurrentId) === String(id)) renderLoadingLists();
    });
    loadLoadingLists();
    return trfP;
  });
}
/* Редовете, по които обектът още не се е произнесъл. Отхвърленият ред не
   съществува за листа (llLiveRows), затова не се брои. */
function llUnmarkedRows(listId){
  return llLiveRows(llItemsOf(listId)).filter(function(i){ return !llHandled(i); });
}
function llUnmarkedMsg(rows){
  var stores = [];
  rows.forEach(function(r){ if(r.store_name && stores.indexOf(r.store_name) < 0) stores.push(r.store_name); });
  stores.sort(function(a, b){ return a.localeCompare(b, 'bg'); });
  var n = rows.length;
  return n + (n === 1 ? ' ред още не е отметнат' : ' реда още не са отметнати') +
    ' от обекта' + (stores.length ? ' (Обект: ' + stores.join(', ') + ')' : '');
}
/* Ръчното приключване от склада следва СЪЩОТО правило като автоматичното:
   има ли поне един ред, заявен като неполучен, статусът е 'partial'. Иначе
   натискането на бутона би изтрило разликата между „прието наред" и „прието
   с липси" — и то точно от страната, която липсата засяга. */
function llDoneList(id){
  if(!llCanEdit()){ toast('Нямаш права за това действие','#dc2626'); return; }
  /* Гейтът от Пакет Г2, ПРЕДИ confirm-а: складът е точно онзи, който може и
     да одобри, и да затвори — затова решава реда, преди да затвори. От
     13.11.2026 при обекта (картата, llFinishReceiving, llAutoDoneList) този
     гейт го НЯМА — там чакащият ред не спира приемането. Тук остава нарочно. */
  if(llItemsOf(id).some(llRowPending)){
    toast('Има извънреден ред, който чака одобрение','#d97706');
    return;
  }
  /* Неотметнатите от обекта редове (решение на Тенчо 27.10.2026, вариант А):
     складът НЕ затваря лист, по който обектът не се е произнесъл — иначе
     листът е „приключен", а стоката по него никой не е потвърдил (16.10:
     9 такива реда за Сливен и Раднево). Admin може, след предупреждение —
     единственият confirm за него е този, вторият би питал същото. */
  var open = llUnmarkedRows(id);
  if(open.length){
    var msg = llUnmarkedMsg(open);
    if(!currentUser || currentUser.role !== 'admin'){ toast(msg,'#dc2626'); return; }
    if(!confirm(msg + '\nПриключваш ли все пак?')) return;
  } else if(!confirm('Приключи товарния лист?')) return;
  /* Отхвърленият ред не е липса — за листа той не съществува. */
  var miss = llLiveRows(llItemsOf(id)).some(function(i){ return i.missing || i.wrong_store; });
  var want = miss ? 'partial' : 'done';
  var l0 = llLists.find(function(x){ return String(x.id) === String(id); });
  /* Листът вече е в търсения статус — PATCH-ът минава, но НИЩО не се сменя.
     Известие тук би значело второ писмо за едно и също приключване. */
  var changed = !l0 || l0.status !== want;
  sbPatch('loading_lists','id=eq.'+id,{status:want, done_at:new Date().toISOString()}).then(function(res){
    if(!res.ok){ toast('Грешка при приключване: '+sbErrMsg(res),'#dc2626'); return; }
    var realMiss = llLiveRows(llItemsOf(id)).some(function(i){ return i.missing; });
    toast(realMiss ? '⛔ Товарният лист е приключен с липси'
      : (miss ? '🔀 Товарният лист е приключен — с товар за друг обект' : '✅ Товарният лист е приключен'),
      realMiss ? '#dc2626' : undefined);
    var l = llLists.find(function(x){ return String(x.id) === String(id); });
    if(l) l.status = want;
    if(changed) llNotifyClosed(l || { id:id, warehouse:llActiveWarehouse() });
    loadLoadingLists();
  });
}
/* След „Изпратен" редовете са заключени — освен коментара на склада: той е
   каналът, по който складът дописва нещо, след като камионът е тръгнал. */
function llSaveWarehouseComment(itemId, val){
  sbPatch('loading_list_items','id=eq.'+itemId,{warehouse_comment: val || null}).then(function(res){
    if(!res.ok){ toast('Коментарът НЕ беше записан: '+sbErrMsg(res),'#dc2626'); return; }
    var it = llItems.find(function(x){ return String(x.id) === String(itemId); });
    if(it) it.warehouse_comment = val;
    toast('✅ Записано');
  });
}

/* ─── АРТИКУЛИТЕ — САМО ЧЕТЕНЕ ────────────────────────────────
   Един изглед за прегледа на склада и за картата на обекта. Две копия щяха
   да се разминат по колоните — а обектът и складът трябва да гледат ЕДНА
   и съща таблица, когато спорят за един палет. */
function llProductsTableHtml(products){
  var pr = products || [];
  if(!pr.length) return '<div style="font-size:12px;color:#94a3b8;padding:4px 0;">Без артикули.</div>';
  var h = '<table data-ll-prodlist="1" style="width:100%;border-collapse:collapse;font-size:12px;margin-top:4px;">'+
    '<tr style="color:#64748b;text-align:left;"><th style="padding:3px 6px;">SAP код</th><th style="padding:3px 6px;">Име</th>'+
    '<th style="padding:3px 6px;">Мярка</th><th style="padding:3px 6px;text-align:right;">Бройки</th>'+
    '<th style="padding:3px 6px;text-align:right;">Кашони</th></tr>';
  pr.forEach(function(p){
    h += '<tr style="border-top:1px solid #f1f5f9;">'+
      '<td style="padding:3px 6px;font-family:DM Mono,monospace;white-space:nowrap;">'+esc(p.sap_code)+'</td>'+
      '<td style="padding:3px 6px;">'+esc(p.product_name)+'</td>'+
      '<td style="padding:3px 6px;color:#64748b;">'+esc(p.unit || '—')+'</td>'+
      '<td style="padding:3px 6px;text-align:right;font-weight:600;">'+llFmtQty(p.qty)+'</td>'+
      '<td style="padding:3px 6px;text-align:right;">'+(p.cartons != null ? p.cartons : '—')+'</td></tr>';
  });
  return h + '</table>';
}
/* Разгъващият бутон. fn е ИМЕТО на глобалната функция за превключване —
   прегледът на склада и картата на обекта държат отделно състояние. */
function llProductsToggleHtml(it, open, fn){
  var pr = it.products || [];
  return '<button data-id="'+it.id+'" onclick="'+fn+'(this.dataset.id)" style="border:none;background:none;color:#4f46e5;font-size:11.5px;font-weight:600;cursor:pointer;padding:2px 0;">'+
    (open ? '▾' : '▸')+' Артикули ('+pr.length+') <span style="color:#94a3b8;font-weight:400;">· '+llFmtQty(llProdSum(pr))+'</span></button>';
}
function llToggleViewProducts(id){ llViewProdOpen[id] = !llViewProdOpen[id]; renderLoadingLists(); }
function llToggleStoreProducts(id){ llStoreProdOpen[id] = !llStoreProdOpen[id]; renderLoadingLists(); }

/* ─── „🗑 ИЗТРИЙ ЧЕРНОВАТА" (решение на Тенчо 18.11.2026, ll-nahodki т.10) ──
   Само чернова; само складовият акаунт на листа и admin. Базата пуска DELETE
   на loading_lists САМО при status = 'draft' (миграция 20261118095818,
   loading-list-delete-draft-schema.sql) — изпратен лист не се трие и при
   грешка тук. Редовете, артикулите и редовете на снимките падат с каскадата;
   файловете в Storage остават сираци (както при „✕" на снимка). Свързаните
   клиентски заявки не се пипат — връзката е колона в реда на листа. */
function llCanDeleteDraft(l){
  if(!currentUser || !l || l.status !== 'draft') return false;
  if(currentUser.role === 'admin') return true;
  return isLogisticsWarehouseUser() && !!l.warehouse && currentUser.store_name === l.warehouse;
}
function llDeleteDraft(listId){
  var l = llLists.find(function(x){ return String(x.id) === String(listId); });
  if(!l) return Promise.resolve(false);
  if(!llCanDeleteDraft(l)){
    toast(l.status !== 'draft' ? 'Само чернова може да се изтрие' : 'Нямаш права да изтриеш тази чернова','#dc2626');
    return Promise.resolve(false);
  }
  var n = llLiveRows(llItemsOf(l.id)).length;
  if(!confirm('Изтрий черновата от '+fmtDate(l.list_date)+' с '+n+(n === 1 ? ' ред' : ' реда')+'?\n\nРедовете и снимките ѝ изчезват. Това не може да се върне.')) return Promise.resolve(false);
  /* status=eq.draft и в заявката: ако междувременно листът е изпратен от
     друг раздел, нищо не се трие (count 0 → провал, не „изтрито"). */
  return sbDelete('loading_lists','id=eq.'+encodeURIComponent(l.id)+'&status=eq.draft').then(function(res){
    if(!res || !res.ok || res.count === 0){
      toast('Черновата НЕ беше изтрита'+(res && !res.ok ? ': '+sbErrMsg(res) : ' — може би вече е изпратена; презареди'),'#dc2626');
      return false;
    }
    llLists = llLists.filter(function(x){ return String(x.id) !== String(l.id); });
    llItems = llItems.filter(function(i){ return String(i.list_id) !== String(l.id); });
    delete llPhotos[l.id];
    toast('🗑 Черновата от '+fmtDate(l.list_date)+' е изтрита');
    llBackToList();
    return true;
  });
}

/* ─── ОБЩ КАМИОН (18.12.2026, сесия ll-obsht-kamion) ─────────
   Стоката от двата логистични склада понякога пътува в ЕДИН камион.
   Решение на Тенчо 18.12: видима връзка между два товарни листа, БЕЗ да се
   сменя изпращачът. Колоната loading_lists.shared_truck_list_id се пише САМО
   от собственика на листа, който я носи (PATCH на собствения ред).
   Показването е симетрично: A е свързан с B, ако A сочи към B ИЛИ B към A.
   Имейлите (llNotifyClosed, bulletin-notify) и седмичният отчет НЕ показват
   връзката — решение 18.12, записано в handover-а. */
var LL_TRUCK_DAYS = 3;    /* изборът: list_date в ±3 дни от този лист */
var LL_TRUCK_COLS = 'id,warehouse,list_date,status,shared_truck_list_id';
var llTruckRows = {};     /* {id: ред} — листите с връзка и тези, към които сочат */
var llTruckPick = null;   /* {listId, cands:[…], stores:{id:[обекти]}} — отвореният избор */
var llTruckBusy = false;
/* Всички връзки наведнъж — малко редове. Втората заявка дава склада и датата
   на листите, към които се сочи. Провал → празно: банерът не се показва,
   но собствената колона на листа (l.shared_truck_list_id) пак го държи. */
function llTruckLoad(){
  return sbGet('loading_lists','shared_truck_list_id=not.is.null&select='+LL_TRUCK_COLS, true).then(function(rows){
    var map = {}, need = [];
    (Array.isArray(rows) ? rows : []).forEach(function(r){ map[r.id] = r; });
    Object.keys(map).forEach(function(k){
      var t = map[k].shared_truck_list_id;
      if(t && !map[t] && need.indexOf(t) < 0) need.push(t);
    });
    if(!need.length){ llTruckRows = map; return map; }
    return sbGet('loading_lists','id=in.('+need.join(',')+')&select='+LL_TRUCK_COLS, true).then(function(r2){
      (Array.isArray(r2) ? r2 : []).forEach(function(r){ map[r.id] = r; });
      llTruckRows = map;
      return map;
    });
  });
}
/* {other, carrier} — другият лист и този, който носи колоната; null без връзка.
   Собствената колона печели: при двойна връзка (едновременен запис от двата
   склада) се показва тя. */
function llTruckPartner(l){
  if(!l) return null;
  if(l.shared_truck_list_id){
    var t = l.shared_truck_list_id;
    return { other: llTruckRows[t] || { id: t }, carrier: l };
  }
  var keys = Object.keys(llTruckRows);
  for(var i = 0; i < keys.length; i++){
    var r = llTruckRows[keys[i]];
    if(r && String(r.shared_truck_list_id) === String(l.id) && String(r.id) !== String(l.id)) return { other: r, carrier: r };
  }
  return null;
}
/* Лист, който вече участва във връзка (в която и да е посока). */
function llTruckLinked(r){
  if(!r) return false;
  if(r.shared_truck_list_id) return true;
  return Object.keys(llTruckRows).some(function(k){
    return String(llTruckRows[k].shared_truck_list_id) === String(r.id);
  });
}
/* Свързва / развързва само складът-собственик, докато листът е отворен
   (draft / sent; done и partial — не). Същото правило като писането по листа:
   складовият акаунт — своя склад, admin / logistics — избрания. */
function llTruckCanEdit(l){
  if(!l || !llCanEdit()) return false;
  if(l.status === 'done' || l.status === 'partial') return false;
  return LOGISTICS_WAREHOUSES.indexOf(l.warehouse) >= 0 && llActiveWarehouse() === l.warehouse;
}
function llTruckDayDiff(a, b){
  var pa = String(a || '').split('-'), pb = String(b || '').split('-');
  if(pa.length < 3 || pb.length < 3) return NaN;
  return Math.round((Date.UTC(+pa[0], +pa[1] - 1, +pa[2]) - Date.UTC(+pb[0], +pb[1] - 1, +pb[2])) / 86400000);
}
function llTruckShift(iso, d){
  /* UTC и нищо от bulletin.js: чиста дата ± дни, без часова зона. */
  var p = String(iso || '').split('-');
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + d)).toISOString().slice(0, 10);
}
/* Линкът към другия лист: складът / admin — винаги (преглед в модал);
   обектът — само ако има редове и в другия лист (той е в llStoreLists). */
function llTruckCanOpen(o){
  if(!o || !o.id) return false;
  if(llCanEdit()) return true;
  return llStoreLists.some(function(x){ return String(x.id) === String(o.id); });
}
function llTruckText(o){
  return 'Общ камион с '+((o && o.warehouse) || 'друг склад')+(o && o.list_date ? ' · лист от '+fmtDate(o.list_date) : '');
}
function llTruckBannerHtml(l){
  var p = llTruckPartner(l);
  var canEdit = llTruckCanEdit(l);
  if(!p){
    if(!canEdit) return '';
    return '<div style="margin-bottom:10px;"><button data-id="'+l.id+'" data-ll-truck-pick="1" onclick="llTruckPickOpen(this.dataset.id)" title="Стоката пътува в един камион с лист на другия склад" style="border:1px solid #c7d2fe;background:#eef2ff;color:#3730a3;border-radius:8px;padding:6px 13px;font-size:12px;font-weight:600;cursor:pointer;">🚛 Общ камион с…</button></div>';
  }
  var o = p.other, txt = '🚛 '+esc(llTruckText(o));
  var label = llTruckCanOpen(o)
    ? '<button data-id="'+escAttr(String(o.id))+'" data-ll-truck-open="1" onclick="llTruckOpen(this.dataset.id)" style="border:none;background:none;padding:0;color:#3730a3;font-size:12.5px;font-weight:700;text-decoration:underline;cursor:pointer;">'+txt+'</button>'
    : '<span style="font-weight:700;">'+txt+'</span>';
  var unlink = (canEdit && p.carrier === l)
    ? ' <button data-id="'+l.id+'" data-ll-truck-unlink="1" onclick="llTruckUnlink(this.dataset.id)" style="border:1px solid #fecaca;background:#fff;color:#dc2626;border-radius:8px;padding:3px 10px;font-size:11.5px;font-weight:600;cursor:pointer;margin-left:6px;">✕ Махни връзката</button>'
    : '';
  return '<div data-ll-truck-banner="'+escAttr(String(o.id))+'" style="background:#eef2ff;border:1px solid #c7d2fe;color:#3730a3;border-radius:8px;padding:7px 10px;font-size:12.5px;margin:8px 0 10px;">'+label+unlink+'</div>';
}
function llTruckPickOpen(listId){
  var l = llLists.find(function(x){ return String(x.id) === String(listId); });
  if(!l || !llTruckCanEdit(l)){ toast('Само складът на листа може да го свърже, докато е отворен','#dc2626'); return Promise.resolve(false); }
  var others = LOGISTICS_WAREHOUSES.filter(function(w){ return w !== l.warehouse; });
  var from = llTruckShift(l.list_date, -LL_TRUCK_DAYS), to = llTruckShift(l.list_date, LL_TRUCK_DAYS);
  return llTruckLoad().then(function(){
    /* Междувременно другият склад може да е свързал своя лист с този. */
    if(llTruckPartner(l)){ toast('Листът вече е свързан','#d97706'); renderLoadingLists(); return null; }
    return sbGet('loading_lists','warehouse=in.('+others.map(function(w){ return encodeURIComponent('"'+w+'"'); }).join(',')+')'+
      '&status=neq.draft&list_date=gte.'+from+'&list_date=lte.'+to+'&order=list_date.asc,created_at.asc&select='+LL_TRUCK_COLS);
  }).then(function(rows){
    if(rows === null) return false;
    /* Филтърът се прилага и тук — заявката е само стеснение. */
    var cands = (Array.isArray(rows) ? rows : []).filter(function(r){
      var d = llTruckDayDiff(r.list_date, l.list_date);
      return others.indexOf(r.warehouse) >= 0 && r.status !== 'draft' &&
        String(r.id) !== String(l.id) && !isNaN(d) && Math.abs(d) <= LL_TRUCK_DAYS && !llTruckLinked(r);
    });
    var done = function(stores){
      llTruckPick = { listId: String(l.id), cands: cands, stores: stores };
      llTruckRender();
      return true;
    };
    if(!cands.length) return done({});
    return sbGet('loading_list_items','list_id=in.('+cands.map(function(c){ return c.id; }).join(',')+')&select=list_id,store_name,approval_status').then(function(items){
      var stores = {};
      llLiveRows(Array.isArray(items) ? items : []).forEach(function(i){
        var a = stores[i.list_id] || (stores[i.list_id] = []);
        if(i.store_name && a.indexOf(i.store_name) < 0) a.push(i.store_name);
      });
      return done(stores);
    });
  });
}
function llTruckClose(){
  llTruckPick = null;
  var m = document.getElementById('ll-truck-modal');
  if(m && m.parentNode) m.parentNode.removeChild(m);
}
function llTruckModal(inner){
  var m = document.getElementById('ll-truck-modal');
  if(!m){
    m = document.createElement('div');
    m.id = 'll-truck-modal';
    m.style.cssText = 'position:fixed;inset:0;z-index:380;background:rgba(15,23,42,.6);display:flex;align-items:flex-start;justify-content:center;padding:14px;overflow-y:auto;';
    document.body.appendChild(m);
  }
  m.innerHTML = '<div style="width:100%;max-width:560px;background:#fff;border-radius:12px;padding:14px;">'+inner+'</div>';
  return m;
}
function llTruckRender(){
  if(!llTruckPick) return;
  var l = llLists.find(function(x){ return String(x.id) === llTruckPick.listId; });
  if(!l){ llTruckClose(); return; }
  var rows = llTruckPick.cands.map(function(c){
    var st = (llTruckPick.stores[c.id] || []).slice().sort();
    return '<button data-id="'+escAttr(String(c.id))+'" data-ll-truck-cand="1" onclick="llTruckLink(this.dataset.id)" style="display:block;width:100%;text-align:left;border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:8px 10px;font-size:12.5px;margin-bottom:6px;cursor:pointer;">'+
      '<b>'+esc(c.warehouse || '')+'</b> · '+fmtDate(c.list_date)+' · '+(st.length ? esc(st.join(', ')) : '<span style="color:#94a3b8;">без обекти</span>')+'</button>';
  }).join('');
  llTruckModal(
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">'+
      '<div style="font-size:15px;font-weight:700;">🚛 Общ камион с…</div>'+
      '<button onclick="llTruckClose()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 13px;font-size:13px;cursor:pointer;">✕</button>'+
    '</div>'+
    '<div style="font-size:12px;color:#475569;margin-bottom:10px;">Листи на другия склад от '+fmtDate(llTruckShift(l.list_date, -LL_TRUCK_DAYS))+' до '+fmtDate(llTruckShift(l.list_date, LL_TRUCK_DAYS))+' (без чернови и без вече свързани). Изпращачът не се сменя.</div>'+
    (rows || '<div data-ll-truck-none="1" style="text-align:center;padding:16px;color:#94a3b8;">Няма подходящ лист на другия склад.</div>'));
}
function llTruckLink(otherId){
  if(llTruckBusy || !llTruckPick) return Promise.resolve(false);
  var l = llLists.find(function(x){ return String(x.id) === llTruckPick.listId; });
  var cand = llTruckPick.cands.find(function(c){ return String(c.id) === String(otherId); });
  if(!l || !cand || !llTruckCanEdit(l)) return Promise.resolve(false);
  llTruckBusy = true;
  /* PATCH САМО на собствения лист — другият склад не се пипа. */
  return sbPatch('loading_lists','id=eq.'+encodeURIComponent(l.id), { shared_truck_list_id: cand.id }).then(function(res){
    llTruckBusy = false;
    if(!res || !res.ok){
      toast('Връзката НЕ е записана: '+sbErrMsg(res),'#dc2626');
      return false;
    }
    l.shared_truck_list_id = cand.id;
    llTruckRows[l.id] = { id: l.id, warehouse: l.warehouse, list_date: l.list_date, status: l.status, shared_truck_list_id: cand.id };
    llTruckRows[cand.id] = cand;
    llTruckClose();
    toast('🚛 '+llTruckText(cand));
    renderLoadingLists();
    return true;
  });
}
function llTruckUnlink(listId){
  var l = llLists.find(function(x){ return String(x.id) === String(listId); });
  if(!l || !l.shared_truck_list_id || !llTruckCanEdit(l)){ toast('Връзката може да махне само складът на листа, докато е отворен','#dc2626'); return Promise.resolve(false); }
  if(llTruckBusy) return Promise.resolve(false);
  llTruckBusy = true;
  return sbPatch('loading_lists','id=eq.'+encodeURIComponent(l.id), { shared_truck_list_id: null }).then(function(res){
    llTruckBusy = false;
    if(!res || !res.ok){
      toast('Връзката НЕ е махната: '+sbErrMsg(res),'#dc2626');
      return false;
    }
    l.shared_truck_list_id = null;
    delete llTruckRows[l.id];
    toast('Връзката е махната');
    renderLoadingLists();
    return true;
  });
}
/* Обектът — разгъва картата на другия лист (тя е при него). Складът / admin —
   преглед само за четене: другият лист е на чужд склад и не се отваря за писане. */
function llTruckOpen(otherId){
  if(!llCanEdit()){
    var sl = llStoreLists.find(function(x){ return String(x.id) === String(otherId); });
    if(!sl) return Promise.resolve(false);
    llCollapsed[sl.id] = false;
    renderLoadingLists();
    var card = document.getElementById('ll-card-' + sl.id);
    if(card && card.scrollIntoView) card.scrollIntoView({ block: 'start' });
    return Promise.resolve(true);
  }
  return sbGet('loading_lists','id=eq.'+encodeURIComponent(otherId)).then(function(rows){
    var o = Array.isArray(rows) && rows[0];
    if(!o){ toast('Другият лист не е намерен','#d97706'); return false; }
    return sbGetAll('loading_list_items','list_id=eq.'+encodeURIComponent(o.id)+'&order=position.asc,id.asc&select='+LL_ITEM_SELECT).then(function(items){
      llWarnPartial(items);
      var sum = llSummaryByStore(llLiveRows(llNormProducts(Array.isArray(items) ? items.slice() : [])));
      llTruckModal(
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">'+
          '<div data-ll-truck-view="'+escAttr(String(o.id))+'" style="font-size:15px;font-weight:700;">🚛 '+esc(o.warehouse || '')+' · '+fmtDate(o.list_date)+' '+llStatusBadge(o.status)+'</div>'+
          '<button onclick="llTruckClose()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 13px;font-size:13px;cursor:pointer;">✕</button>'+
        '</div>'+
        '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">Само за преглед'+(o.executed_by ? ' · Товарил: '+esc(o.executed_by) : '')+(o.sent_at ? ' · Изпратен: '+llFmtStamp(o.sent_at) : '')+'</div>'+
        (o.comment ? '<div style="font-size:12px;background:#f8fafc;border-radius:6px;padding:6px 8px;margin-bottom:8px;">💬 '+esc(o.comment)+'</div>' : '')+
        '<table style="width:100%;border-collapse:collapse;font-size:12px;"><tr style="color:#94a3b8;text-align:left;"><th style="padding:3px 6px;">Обект</th><th style="padding:3px 6px;text-align:right;">Палети</th><th style="padding:3px 6px;text-align:right;">Извънгаб.</th><th style="padding:3px 6px;text-align:right;">Рула</th><th style="padding:3px 6px;text-align:right;">Насип</th></tr>'+
        (sum.length ? sum.map(function(s){
          return '<tr style="border-top:1px solid #f1f5f9;"><td style="padding:3px 6px;font-weight:600;">'+esc(s.store)+'</td><td style="padding:3px 6px;text-align:right;">'+s.pallet+'</td><td style="padding:3px 6px;text-align:right;">'+s.oversize+'</td><td style="padding:3px 6px;text-align:right;">'+s.roll+'</td><td style="padding:3px 6px;text-align:right;">'+s.bulk+'</td></tr>';
        }).join('') : '<tr><td colspan="5" style="padding:8px;color:#94a3b8;text-align:center;">Листът няма редове.</td></tr>')+
        '</table>');
      return true;
    });
  });
}

/* ─── ПРЕГЛЕД НА ЛИСТ ───────────────────────────────────────── */
function llOpenView(id){
  llCurrentId = id;
  /* Червеният ред „КЗ … не стана „Изпратена"" се смята наново при всяко
     отваряне — от базата, не от паметта. */
  if(id != null && llCoSync[String(id)] && llCoSync[String(id)].state !== 'sending') delete llCoSync[String(id)];
  llView = 'view';
  renderLoadingLists();
}
function llViewHtml(){
  var l = llLists.find(function(x){ return String(x.id) === String(llCurrentId); });
  if(!l) return llListHtml();
  var items = llItemsOf(l.id).slice().sort(llByStorePallet);
  var c = llCounts(items);
  /* Значката стои и на затворен лист (13.11.2026): листът вече се затваря с
     чакащ извънреден ред и складът решава по него след това. */
  var aprWait = items.filter(llRowPending).length;
  var wrongWait = llLiveRows(items).filter(llWrongOpen).length;

  var h = '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;">'+
    '<div class="pg-title" style="margin:0;">🚛 Товарен лист · '+fmtDate(l.list_date)+' '+llStatusBadge(l.status)+
      (aprWait ? ' <span data-ll-apr-wait="'+aprWait+'" style="background:#fffbeb;color:#92400e;border:1px solid #fde68a;padding:2px 8px;border-radius:20px;font-size:10.5px;font-weight:700;">⏳ '+aprWait+' чака одобрение</span>' : '')+
      llWrongCountBadge(wrongWait)+'</div>'+
    '<div style="display:flex;gap:8px;flex-wrap:wrap;">'+
      (l.status==='draft'?'<button data-id="'+l.id+'" onclick="llOpenEdit(this.dataset.id)" style="border:1px solid #bfdbfe;background:#eff6ff;color:#2563eb;border-radius:8px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">✏️ Редакция</button>':'')+
      (llCanDeleteDraft(l)?'<button data-id="'+l.id+'" data-ll-del-draft="1" onclick="llDeleteDraft(this.dataset.id)" title="Изтрива черновата заедно с редовете и снимките ѝ" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:8px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">🗑 Изтрий черновата</button>':'')+
      (l.status==='draft'?'<button data-id="'+l.id+'" onclick="llSendList(this.dataset.id)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">📤 Изпрати към обектите</button>':'')+
      (l.status==='sent'?'<button data-id="'+l.id+'" onclick="llDoneList(this.dataset.id)"'+
        (llUnmarkedRows(l.id).length ? ' title="'+escAttr(llUnmarkedMsg(llUnmarkedRows(l.id)))+'"' : '')+' style="border:none;background:#16a34a;color:#fff;border-radius:8px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">✅ Приключи</button>':'')+
      '<button data-id="'+l.id+'" onclick="llPrint(this.dataset.id)" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:8px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">🖨 Печат</button>'+
      '<button data-id="'+l.id+'" onclick="llDownloadPdf(this.dataset.id)" title="Сваля бланката като PDF" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:8px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">⬇ PDF</button>'+
      /* Етикетите: номерата са окончателни при запис и замразени при изпращане. */
      '<button data-id="'+l.id+'" data-ll-labels-all="1" onclick="llLabels(this.dataset.id)" title="Един етикет с QR на палет, в реда на товарене" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:8px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">🏷 Етикети на листа</button>'+
      '<button data-id="'+l.id+'" onclick="llDownloadLabelsPdf(this.dataset.id)" title="Етикетите на листа като PDF" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:8px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">⬇ PDF етикети</button>'+
      '<button onclick="llBackToList()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 14px;font-size:12.5px;cursor:pointer;">← Назад</button>'+
    '</div></div>';

  if(l.status === 'draft') h += llDraftNoticeHtml();
  h += llTruckBannerHtml(l);
  h += '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">🏭 '+esc(l.warehouse||'')+
    (l.executed_by?' · Товарил: '+esc(l.executed_by):'')+
    (l.sent_at?' · Изпратен: '+llFmtStamp(l.sent_at):'')+
    (l.done_at?' · Приключен: '+llFmtStamp(l.done_at):'')+'</div>';
  if(l.comment) h += '<div style="font-size:12px;color:#374151;background:#f8fafc;border-radius:6px;padding:6px 8px;margin-bottom:10px;">💬 '+esc(l.comment)+'</div>';
  /* Етап 2: свързана заявка, която не стана „Изпратена" (само sent / partial). */
  h += llCoSyncHtml(l);
  /* Товарите от Трансфери, които не са продължени там (18.12.2026). */
  h += llTrfChainHtml(l);

  /* Обобщението по обект — СМЯТА СЕ от редовете, не от заглавието. */
  var sum = llSummaryByStore(items);
  h += '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin-bottom:12px;">'+
    '<div style="font-size:12.5px;font-weight:700;margin-bottom:8px;">📊 По обекти ('+c.stores+' обекта · '+c.pallet+' палета · '+c.oversize+' извънгабаритни · '+c.roll+' рула · '+c.bulk+' насип'+
      (c.missing?' · <span style="color:#dc2626;">'+c.missing+' неполучени</span>':'')+
      (c.wrong?' · <span style="color:#6d28d9;">'+c.wrong+' за друг обект</span>':'')+')</div>'+
    '<table id="ll-summary" style="width:100%;border-collapse:collapse;font-size:12px;">'+
    '<tr style="color:#94a3b8;text-align:left;"><th style="padding:3px 6px;">Обект</th><th style="padding:3px 6px;text-align:right;">Палети</th><th style="padding:3px 6px;text-align:right;">Извънгаб.</th><th style="padding:3px 6px;text-align:right;">Рула</th><th style="padding:3px 6px;text-align:right;">Насип</th><th style="padding:3px 6px;text-align:right;">Получени</th><th style="padding:3px 6px;text-align:right;">Неполучени</th>'+
    '<th style="padding:3px 6px;text-align:right;">Артикули</th><th style="padding:3px 6px;text-align:right;">Бройки</th></tr>';
  sum.forEach(function(s){
    h += '<tr style="border-top:1px solid #f1f5f9;"><td style="padding:3px 6px;font-weight:600;">'+esc(s.store)+'</td>'+
      '<td style="padding:3px 6px;text-align:right;">'+s.pallet+'</td>'+
      '<td style="padding:3px 6px;text-align:right;">'+s.oversize+'</td>'+
      '<td style="padding:3px 6px;text-align:right;">'+s.roll+'</td>'+
      '<td style="padding:3px 6px;text-align:right;">'+s.bulk+'</td>'+
      '<td style="padding:3px 6px;text-align:right;">'+s.received+'/'+s.total+
        (s.wrong?' <span data-ll-sum-wrong="'+s.wrong+'" style="color:#6d28d9;font-weight:600;">· 🔀 '+s.wrong+'</span>':'')+'</td>'+
      /* Нулата остава сива — червено число, което значи „няма липси", е точно
         толкова подвеждащо, колкото липсващата колона. */
      '<td style="padding:3px 6px;text-align:right;'+(s.missing?'color:#dc2626;font-weight:700;':'color:#cbd5e1;')+'">'+s.missing+'</td>'+
      '<td style="padding:3px 6px;text-align:right;'+(s.products?'':'color:#cbd5e1;')+'">'+s.products+'</td>'+
      '<td style="padding:3px 6px;text-align:right;'+(s.qty?'':'color:#cbd5e1;')+'">'+llFmtQty(s.qty)+'</td></tr>';
  });
  h += '</table></div>';

  if(!items.length){
    return h + '<div style="text-align:center;padding:40px;color:#94a3b8;background:#fff;border:1px solid #e2e8f0;border-radius:10px;">Листът няма редове.</div>';
  }
  var locked = l.status !== 'draft';
  h += '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;overflow-x:auto;">'+
    '<table class="ll-tbl" style="width:100%;border-collapse:collapse;font-size:12px;min-width:900px;"><thead><tr style="background:#f8fafc;">';
  ['#','Товарна единица','Изходящ №','Коментар склад','Обект','Коментар обект','Получено'].forEach(function(cc){
    h += '<th style="text-align:left;padding:7px 9px;font-size:10px;font-weight:700;text-transform:uppercase;color:#64748b;border-bottom:1px solid #e2e8f0;white-space:nowrap;">'+cc+'</th>';
  });
  h += '</tr></thead><tbody>';
  /* „🖨 Опис" — на ПЪРВИЯ ред от всеки палет: палетът е една физическа
     единица с един опис, дори да носи няколко документа (няколко реда). */
  var descSeen = {};
  /* Опис без артикули е празен лист (Теодор, 01.10.2026) — бутонът е само
     за единица, на която поне един ред има артикули. */
  var unitRef = function(it){
    return (llIsNumbered(it.kind) && it.pallet_no != null)
      ? (it.kind === 'pallet' ? String(it.pallet_no)
        : (it.kind === 'roll' ? 'rl' + it.pallet_no : 'rc' + it.pallet_no))
      : String(it.id);
  };
  var unitHasProducts = {};
  items.forEach(function(it){
    if(it.products && it.products.length && llRowCounts(it)) unitHasProducts[JSON.stringify([it.store_name || '', unitRef(it)])] = true;
  });
  /* Заглавен ред за всяка единица — и за номерираните, и за тези без номер
     (насип); документите са под него. */
  var share = llDocShare(items);
  var headFirst = llPalletGroups(items).map(function(g){ return g.rows; });
  var trfTops = llTrfTopMap(items);
  items.forEach(function(it){
    var isHeaded = llIsHeaded(it);
    var isUnnum = llIsUnnumberedUnit(it);
    /* „1" = палет 1; „rc1" = извънгабаритен 1; „rl1" = руло 1; иначе id на
       реда (насип). Без вида в препратката палет 1 и руло 1 на един обект се
       смесват в един опис. Представката „rc" е от предишното име на вида
       („рол контейнер") и се пази нарочно: тя не се записва никъде, но стои
       в data-u на бутоните и смяната ѝ би счупила вече отворен печат. */
    var uref = unitRef(it);
    var ukey = JSON.stringify([it.store_name || '', uref]);
    var firstOfUnit = !descSeen[ukey];
    descSeen[ukey] = true;
    var opisBtn = (firstOfUnit && llRowCounts(it) && unitHasProducts[ukey])
      ? ' <button data-l="'+l.id+'" data-s="'+escAttr(it.store_name||'')+'" data-u="'+escAttr(uref)+'" onclick="llPrint(this.dataset.l,this.dataset.s,this.dataset.u)" title="Опис на палета — за залепване" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:5px;padding:1px 7px;font-size:10.5px;font-weight:600;cursor:pointer;margin-left:4px;">🖨 Опис</button>'
      : '';
    var hg = headFirst.filter(function(rs){ return rs[0] === it; })[0];
    if(hg && isUnnum){
      /* Без бутони: насипът няма етикет и няма „Опис" на заглавния ред. */
      h += '<tr data-ll-unit-head="1" data-ll-unnumbered="1" style="background:#f8fafc;border-bottom:1px solid #e2e8f0;"><td colspan="7" style="padding:6px 9px;font-weight:700;font-size:11.5px;'+llStoreStripe(it.store_name)+'">'+
        esc(llGroupHeading(hg, share))+'</td></tr>';
    } else if(hg){
      var hf = hg[0], hk = llTagKey(hf.kind, hf.pallet_no, hf.store_name);
      h += '<tr data-ll-unit-head="1"'+llHlAttrs(l.id, hf)+' style="'+llHeadBg(l.id, hf)+'border-bottom:1px solid #e2e8f0;"><td colspan="7" style="padding:6px 9px;font-weight:700;font-size:11.5px;'+llStoreStripe(hf.store_name)+'">'+
        esc(llGroupHeading(hg, share))+opisBtn+
        ' <button data-l="'+l.id+'" data-lk="'+escAttr(hk)+'" onclick="llLabels(this.dataset.l,this.dataset.lk)" title="Етикет с QR за този палет" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:5px;padding:1px 7px;font-size:10.5px;font-weight:600;cursor:pointer;margin-left:4px;">🏷 Етикет</button>'+
        ' <button data-l="'+l.id+'" data-lk="'+escAttr(hk)+'" onclick="llDownloadLabelsPdf(this.dataset.l,this.dataset.lk)" title="Етикетът като PDF" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:5px;padding:1px 7px;font-size:10.5px;font-weight:600;cursor:pointer;margin-left:2px;">⬇</button></td></tr>';
    }
    h += '<tr'+(it.missing?' data-missing="1"':'')+llWrongAttr(it)+
      (it.added_by_store?' data-ll-added="'+escAttr(it.approval_status||'')+'"':'')+
      ' style="border-bottom:1px solid #f1f5f9;'+
      (llRowPending(it)?'background:#fffbeb;':(llRowRejected(it)?'background:#f8fafc;color:#94a3b8;text-decoration:line-through;':
        (it.received?'background:#f0fdf4;':(it.missing?'background:#fef2f2;':(llWrongStore(it)?'background:#f5f3ff;':'')))))+'">'+
      '<td style="padding:6px 9px;color:#94a3b8;">'+(it.position!=null?it.position:'—')+'</td>'+
      '<td style="padding:6px 9px;font-weight:600;white-space:nowrap;'+((isHeaded||isUnnum)?'padding-left:22px;color:#94a3b8;':'')+'">'+((isHeaded||isUnnum)?'↳':esc(llKindLabel(it)))+llTrfTopHtml(trfTops, it)+
        (it.added_by_store?'<div style="margin-top:3px;text-decoration:none;font-weight:400;white-space:normal;">'+llApprovalBadge(it)+llApprovalNote(it)+llApproveBtnsHtml(l, it)+'</div>':'')+
        (isHeaded ? '' : opisBtn)+'</td>'+
      '<td style="padding:6px 9px;font-family:DM Mono,monospace;">'+(it.purchase_doc?esc(it.purchase_doc):'<span style="color:#cbd5e1;">без</span>')+
        (it.partial?' '+llPartialBadge():'')+'</td>'+
      /* Единственото, което остава редактируемо след изпращане. */
      '<td style="padding:6px 9px;">'+((locked && !trfTops[String(it.id)])
        ? '<textarea id="ll-vwc-'+it.id+'" data-id="'+it.id+'" rows="'+llTaRows(it.warehouse_comment)+'" oninput="llGrowTa(this)" onchange="llSaveWarehouseComment(this.dataset.id,this.value)" style="'+LL_TA_CSS+'border:1px solid #e2e8f0;">'+llAttr(it.warehouse_comment)+'</textarea>'
        : esc(it.warehouse_comment||'—'))+llNestedBadgeHtml(it.nested_codes)+'</td>'+
      '<td style="padding:6px 9px;font-weight:500;">'+esc(it.store_name||'')+'</td>'+
      /* Коментарът на обекта е ОБЯСНЕНИЕТО на липсата — при missing той не е
         бележка встрани, а самото съдържание на реда, затова е откроен. */
      '<td style="padding:6px 9px;'+(it.missing?'color:#b91c1c;font-weight:600;':'color:#64748b;')+'">'+esc(it.store_comment||'—')+'</td>'+
      '<td style="padding:6px 9px;white-space:nowrap;">'+(it.received
        ? '<span style="color:#16a34a;font-weight:600;">✔ '+esc(it.received_by||'')+(it.received_at?' · '+llFmtStamp(it.received_at):'')+'</span>'
        : (it.missing
          ? '<span style="color:#dc2626;font-weight:700;">⛔ Неполучено'+
            (it.missing_by?' · '+esc(it.missing_by):'')+(it.missing_at?' · '+llFmtStamp(it.missing_at):'')+'</span>'
          : (llWrongStore(it)
            /* Работи и на затворен лист — случаят живее отделно от листа. */
            ? '<div style="white-space:normal;min-width:200px;">'+llWrongBadgeHtml(it)+llWrongSettleHtml(l, it)+'</div>'
            : '<span style="color:#cbd5e1;">—</span>')))+'</td>'+
      '</tr>';
    /* Артикулите — разгъваем под-ред, само ако има какво да се разгъне. */
    if((it.products || []).length){
      var vo = !!llViewProdOpen[it.id];
      h += '<tr data-ll-vprod="'+it.id+'" style="border-bottom:1px solid #f1f5f9;"><td></td><td colspan="6" style="padding:0 9px 6px;">'+
        llProductsToggleHtml(it, vo, 'llToggleViewProducts')+(vo ? llProductsTableHtml(it.products) : '')+'</td></tr>';
    } else if(l.status === 'draft' && llProductsOn){
      /* В черновата липсващият опис още може да се поправи и точно затова се
         казва — след изпращането същият надпис би бил само упрек. При
         изключени артикули (loading_products ≠ 'on') надписът го няма: те не
         се изискват, а редакторът и без това не показва блока. */
      h += '<tr data-ll-noprod="'+it.id+'" style="border-bottom:1px solid #f1f5f9;"><td></td><td colspan="6" style="padding:0 9px 6px;">'+
        '<span style="font-size:11.5px;color:#b45309;">Няма артикули</span> '+
        '<button data-id="'+l.id+'" onclick="llOpenEdit(this.dataset.id)" style="border:none;background:none;color:#4f46e5;font-size:11.5px;font-weight:600;cursor:pointer;padding:2px 0;">✏️ Редакция</button></td></tr>';
    }
  });
  h += '</tbody></table></div>';
  /* Тук щетата се сравнява: какво е тръгнало срещу какво е пристигнало при
     ВСЕКИ обект. Затова снимките при получаване са групирани по обект, а не
     смесени в една лента. */
  h += '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin-top:12px;">'+
    llPhotoStripHtml(l, 'sent', l.warehouse || '', {
      title: '📷 При натоварване',
      note: 'поне ' + LL_PHOTO_MIN + ' са задължителни за изпращане',
      canAdd: l.status === 'draft'
    });
  var phStores = {}, phOrder = [];
  llPhotosOf(l.id, 'received').forEach(function(p){
    if(!phStores[p.store_name]){ phStores[p.store_name] = 1; phOrder.push(p.store_name); }
  });
  phOrder.sort();
  phOrder.forEach(function(st){
    h += llPhotoStripHtml(l, 'received', st, { title: '📷 При получаване · ' + st });
  });
  if(!phOrder.length){
    h += '<div style="margin-top:10px;font-size:11.5px;color:#94a3b8;">Няма снимки при получаване.</div>';
  }
  h += '</div>';
  return h;
}
/* timestamptz -> дата. fmtDate() върху суров timestamptz прави split('-') и
   слепва частите наобратно ("01T09:00:00.000Z.09.2026"). Същият капан като
   sdFmtDateTime в stock-differences.js. */
function llFmtStamp(val){
  if(val === null || val === undefined || val === '') return '—';
  var s = String(val), t = s.indexOf('T');
  return fmtDate(t >= 0 ? s.slice(0, t) : s);
}

/* ══════════════════════════════════════════
   ПЕЧАТ НА ТОВАРЕН ЛИСТ („Протокол за товарене")
   По образеца на renderDiffPrint() в stock-differences.js — същият in-page
   модел: пише в #mod-print и вика showModule('print'), без window.open и без
   библиотека. „Запази като PDF" е диалогът на самия браузър.
══════════════════════════════════════════ */

/* Логото е КОПИЕ на низа, не референция към DIFF_PRINT_LOGO. Дублирано
   нарочно на две основания: вграденото base64 не зависи от мрежата (външен
   <img src> може да не се дозареди преди диалога за печат и бланката излиза
   без лого), и печатът тук не бива да зависи от това дали
   stock-differences.js изобщо е зареден. */
var LL_PRINT_LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMcAAABgCAMAAACewpaiAAAAYFBMVEUAAADYISjZIijZISnZIinYIinZISnYIinaJCf/AADUHCu/QEDMMzPjHBzYHyfmGjMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABZ7mXMAAAAIHRSTlMA/i6vz2+PTxEBEwQFCSEKAAAAAAAAAAAAAAAAAAAAAK2APd0AAAZsSURBVHja7VvrlusqCE5AQNPLvP/b7rTTaaICamefM81ew6+uprF+yB2cpv+BaJ6DTIenFcZKCAeHEecH0eXQOGR+Ep0PjIM3HKuapMPiwHnOkBwVR5hzOqrClzhWJPHfwDHPHP8NHKvpOhySWafDma55NpH8GziOZbpk9uggCp8kzA06QNQVqYniRm+u8JHmTgpvrCYLzwP0rgoPQyjeVeEB5xfozZKTDhN1AL+4+CYqIIbw/gq/OCYqsMCngT0Dm1jeIaR3lDsQ9KoQf7yrcgeGod//pJqIzV8YRs7pPWoJO3H3Yw4LyY9pCeog2tuB8FaiBZk+BGQS6HU3ilH4OaMlJAIAyzIu2pFdy3Yg2oSLj13MToLhZp7T9Eu/9Eu/1KBThDt90wGl7zqweFU2sSw9fw2UZQM3X/wSnCi8Riev23+4v3/fQlz2Gzj7IU48O9XwNemJL0VY8je6bzeHWPVJyUjd1ifJrb7iSISwzO6/DePYHeyHu/QtA0W/ijwQsSWu+Ti90GTfVU+mqtAdzaZ2C8eKJI2VSBQcy/X0Ag6uG0FkvhabODoUN6t/osqxeyAfhxIqrpMbNMUZLD1Xz9eAka2AnuBbNUMtKUZlhWgtLnZGam/MFYhgTmXcn350J7eo/INY6RvVdqKiOGZofJjSVowaB1jKl3aaI83uxBiOQqfPobEYtOXg9PwyGSzg4txVixWHSgzgcluafkOT56Avfs2MQrOqHKaR9rh4x1HjiD16yapgpZDhaHeNppF2LLlNzgrH9oOiAoTaj4Jx1Lxz+38Jh8UyAwdu76GJYzu0q65Y5DWGw50QuW/aTbPT0jIacWcW2V4n1Kcd62VVyaL0QgWuOL1TaOGg3QbJxkH1t9npXe3iJE0v4oieaxDDSNyMotjyCdXq+dJpS2JWAhrx423Ric1oDfZcA0fPytXBjTlIxTiIgz3XALrzCCcfxyZFn1tegis71Ap0F7yp/pr4Jlt20PPU+aKnbCOLg2Pj1m2KI6EfOnFDQURp3NdMf1QFEjaDNdkfRyGGbNg1qXmHbohRPU2k/Q9bukxtV8QZyzwcez9THTS5IUYZjhT8FbODg3upYifEicUpeZvbRCHGZkQeHN6VYnKxpw9hg0EeDilY7+E4bw+CF0HUCwWjkMD5ywqONVuCr+weHUnGXKEm19Nwf+Z9cnDw9hJmL+tTC89fB5t1sQTn7u7an7A6iiYblyB/2Z3hKR+TtiZ04TATcGiEGKI84YcL2nKri58SRycsweLcYzmJQj2JI7Zc8644/BGe330K/LWqIxqlFrB5d8qxRaBGAke9dSlq5WP8+Ajt9PpRwpPZ4s3zEREzhg5Wp9BZlrLcOWzYqWSB6iY2TpHpBqE9pUVtTcfUqhiA8v19W/mM1ANHNHaBmqAI9k2aSTOT12sgqMvmJjpYv/qQjtqaoOJd2Lc8RqA2aSGuV7QNfnn1E9+i2YZQ6ckDrioonTiCXX31a89++0EfxJEv5qtlLN3sSh8OfhFG1Hkh7mDUEwd07Bgcw+PG+CMwMntAqhVTmiGk1sFIN/kXv6RrjlxecKShATov2H2XnvvecZn04C40i4i6QT0NwciyvQ5rXOLYDp+MRIBbNfYd5Esr1KWeRoaYSYlegJKda9tNEydrWG8ZaVbQYKOM9WWw6uIuywJfXTLarxnXEEPORtCCyqK4VitvRDcKOrOlJ+8QdcPckcCIgsMLPHP/qR2uzseq7io1kAvPKg7ouBeU4VjaLTeoTXxh/kiLw0obvVp+Kte8dYs1RQhqh9/DEZstHq2dQBZqtLh4rzbteirrGCDc5RE1dy4dmfGXRySvs7D7/YeyZLRwGEHR1/Ai+D7TqqPE4OiYOB2raFrJ4FdlRRGS/fAieyofzToKOKbCwyFWPBMbFZFY4ijGsssalKi7bSXudfQVGmquO51k4ShbnPUwbETbp4lzfzd/r8oVg6vmdbKDqkNm7Roe6o3vD/Q7xHzpGADZSwnYvZKHN8ezrv86uvJaJFu+iaxZD7bS3ee8293rSj4svNg4wLoDYWAP2q4AvPk7pkUNS8an8pKNg6yrHKRPBHxnCi3HgdNrt5nRjNfYqmfUqUycvzPduB+jeukqYrCG4JIpp7pRlM6htem/usES9Bb1qgV4skYZtbkflJ+8CAlystLLcLHcfDjSxYJoiWmEZfolnf4AoBYvF53HcuYAAAAASUVORK5CYII=';

/* ОПИС НА ПАЛЕТ — лепи се на самия палет. Един физически палет може да носи
   няколко документа (няколко реда с един pallet_no); описът е ЕДИН и изброява
   артикулите на всичките, в реда на въвеждане.
   Сумата на бройките НЕ се показва: палетът смесва мерни единици (бр., кв.м,
   л.м) и общото число не би значело нищо. Кашоните са една мярка — те се
   сумират. Колоните: 8+26+88+18+24+26 = 190mm, полезната ширина на A4. */
function llRenderPalletPrint(list, rows){
  var wrap = document.getElementById('mod-print');
  if(!wrap) return;
  var first = rows[0];
  var store = first.store_name || '';
  var unit = (llIsNumbered(first.kind) && first.pallet_no != null)
    ? (LL_KIND_WORD[first.kind] || 'палет').charAt(0).toUpperCase() + (LL_KIND_WORD[first.kind] || 'палет').slice(1) +
      ' ' + first.pallet_no + (first.pallet_total != null ? ' от ' + first.pallet_total : '')
    : llKindLabel(first).charAt(0).toUpperCase() + llKindLabel(first).slice(1);
  /* Товарът от Трансфери отгоре не е изходящ № — реда „+ Трансфер …" (18.12.2026). */
  var docs = llGroupDocs(rows);
  var trfTopTxt = llTrfTopRows(rows).map(function(r){ return llTrfTopText(r.warehouse_comment); });
  var prods = [];
  rows.forEach(function(r){ (r.products || []).forEach(function(p){ prods.push(p); }); });
  var ctn = 0, hasCtn = false;
  prods.forEach(function(p){ if(p.cartons != null && p.cartons !== ''){ ctn += Number(p.cartons) || 0; hasCtn = true; } });

  var body = prods.length
    ? prods.map(function(p, k){
        return '<tr class="lp-row"><td class="lp-num">'+(k + 1)+'</td>'+
          '<td>'+esc(p.sap_code)+'</td>'+
          '<td>'+esc(p.product_name)+'</td>'+
          '<td>'+esc(p.unit || '—')+'</td>'+
          '<td class="lp-num">'+llFmtQty(p.qty)+'</td>'+
          '<td class="lp-num">'+(p.cartons != null ? p.cartons : '')+'</td></tr>';
      }).join('') +
      '<tr class="lp-row lp-sum"><td colspan="4">Общо: '+prods.length+(prods.length === 1 ? ' артикул' : ' артикула')+'</td>'+
        '<td class="lp-num"></td><td class="lp-num">'+(hasCtn ? ctn : '')+'</td></tr>'
    : '<tr class="lp-row"><td colspan="6" style="text-align:center;color:#777;">Няма въведени артикули</td></tr>';

  var now = new Date();
  var pad = function(x){ return (x < 10 ? '0' : '') + x; };
  var stamp = pad(now.getDate())+'.'+pad(now.getMonth()+1)+'.'+now.getFullYear()+' '+
              pad(now.getHours())+':'+pad(now.getMinutes());

  wrap.innerHTML =
    '<style>'+llPrintCss()+'</style>'+
    '<div style="max-width:820px;margin:0 auto;padding:16px 16px 40px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;" class="no-print">'+
        '<div style="font-size:18px;font-weight:600;">🖨 Опис на палет</div>'+
        '<div style="display:flex;gap:8px;align-items:center;">'+
          '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / Запази PDF</button>'+
          '<button onclick="showModule(\'loading\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Назад</button>'+
        '</div>'+
      '</div>'+
      '<div class="lp-wrap" data-ll-pallet-print="1">'+
        '<div class="lp-head">'+
          '<div><div class="lp-wh">'+esc(list.warehouse || '')+'</div></div>'+
          '<img src="'+LL_PRINT_LOGO+'" class="lp-logo" alt="TeMAX">'+
        '</div>'+
        '<div class="lp-title">ОПИС НА ТОВАРНА ЕДИНИЦА</div>'+
        '<div class="lp-unit">'+esc(unit)+'</div>'+
        '<table class="lp-meta">'+
          '<tr><td>Обект получател:</td><td><b>'+esc(store || '—')+'</b></td></tr>'+
          '<tr><td>Склад изпращач:</td><td>'+esc(list.warehouse || '—')+'</td></tr>'+
          '<tr><td>Дата на товарене:</td><td>'+fmtDate(list.list_date)+'</td></tr>'+
          '<tr><td>Изходящ №:</td><td>'+(docs.length ? docs.map(esc).join(', ') : 'без')+'</td></tr>'+
          (trfTopTxt.length ? '<tr data-ll-trf-top="1"><td>Отгоре:</td><td>'+trfTopTxt.map(esc).join('<br>')+'</td></tr>' : '')+
        '</table>'+
        '<table class="lp-tbl">'+
          '<colgroup><col style="width:8mm;"><col style="width:26mm;"><col style="width:88mm;"><col style="width:18mm;"><col style="width:24mm;"><col style="width:26mm;"></colgroup>'+
          '<tr><th>№</th><th>SAP код</th><th>Име</th><th>Мярка</th><th>Бройки</th><th>Кашони</th></tr>'+
          body+
        '</table>'+
        '<div class="lp-sign">'+
          '<div class="lp-sign-item lp-check"><b>Проверено</b> (снабдител / началник склад): имена ........................................ подпис ..............................</div>'+
          '<div class="lp-sign-item"><div class="lp-dots"></div>Товарил: име и подпис</div>'+
          '<div class="lp-sign-item"><div class="lp-dots"></div>Приел: име и подпис</div>'+
        '</div>'+
        '<div class="lp-foot">Отпечатано '+esc(stamp)+' от '+esc(llActor())+'</div>'+
      '</div>'+
    '</div>';
}

/* storeFilter (по избор) — печата САМО частта на този обект. Магазинът
   получава своя лист, не чуждите редове от същия курс. */
/* unitRef (по избор) — „Опис на палет" вместо целия лист. Цифри = номер на
   палет (с storeFilter, защото палет 1 има всеки обект); иначе id на ред —
   рулото и насипът нямат номер и описът е за самия ред. */
function llPrint(listId, storeFilter, unitRef){
  var l = llLists.find(function(x){ return String(x.id) === String(listId); }) ||
          llStoreLists.find(function(x){ return String(x.id) === String(listId); });
  if(!l){ toast('Товарният лист не е намерен','#dc2626'); return; }
  /* Складът държи редовете в llItems, обектът — в llStoreItems. */
  var items = llItemsOf(listId);
  if(!items.length) items = llStoreItemsOf(listId);
  items = llLiveRows(items);   /* отхвърленият ред не се печата (Пакет Г2) */
  if(unitRef !== undefined && unitRef !== null && unitRef !== ''){
    var ref = String(unitRef), m = /^(rc|rl)?(\d+)$/.exec(ref);
    var wantKind = m ? (m[1] === 'rc' ? 'oversize' : (m[1] === 'rl' ? 'roll' : 'pallet')) : null;
    var rows = m
      ? items.filter(function(i){
          return i.kind === wantKind && String(i.pallet_no) === m[2] &&
            (!storeFilter || i.store_name === storeFilter);
        })
      : items.filter(function(i){ return String(i.id) === ref; });
    if(!rows.length){ toast('Товарната единица не е намерена','#dc2626'); return; }
    llRenderPalletPrint(l, rows.slice().sort(llByPosition));
    showModule('print');
    return;
  }
  llRenderPrint(l, items, storeFilter);
  showModule('print');
}

/* CSS-ът на ВСИЧКИ печати от този модул — целия лист и описа на палет.
   ЕДНО копие: трите правила долу (white-space, box-sizing, долната рамка)
   идват от CLAUDE.md т.12 и второ копие, което ги изпуска, не гърми —
   просто излиза с колони извън листа. */
function llPrintCss(){
  return (
    '@media print{'+
      '@page{size:A4 portrait;margin:10mm;}'+
      '.no-print{display:none!important;}'+
      'body{margin:0;padding:0;}'+
      '.lp-row{page-break-inside:avoid;}'+
    '}'+
    '.lp-wrap{font-family:Arial,Helvetica,sans-serif;font-size:9pt;color:#111;width:190mm;max-width:190mm;margin:0 auto;}'+
    '.lp-head{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:3mm;}'+
    '.lp-wh{font-size:12pt;font-weight:700;margin-bottom:1mm;}'+
    '.lp-logo{height:24pt;width:auto;flex-shrink:0;margin-left:8mm;}'+
    '.lp-title{font-size:13pt;font-weight:700;text-align:center;letter-spacing:.04em;margin:2mm 0 1mm;}'+
    '.lp-sub{font-size:9pt;text-align:center;color:#444;margin-bottom:4mm;}'+
    '.lp-meta{width:100%;border-collapse:collapse;margin-bottom:3.5mm;}'+
    '.lp-meta td{padding:.6mm 0;font-size:9pt;vertical-align:top;line-height:1.35;}'+
    '.lp-meta td:first-child{width:42mm;font-weight:600;}'+
    '.lp-note{border:1px solid #bbb;border-radius:1.5mm;padding:2mm 2.5mm;font-size:8.5pt;margin-bottom:3.5mm;}'+
    '.lp-sec{font-size:9.5pt;font-weight:700;margin:0 0 2mm;}'+
    '.lp-tbl{width:100%;border-collapse:collapse;margin-bottom:4mm;table-layout:fixed;}'+
    /* Трите правила долу са заради ГЛОБАЛНИЯ CSS на index.html — печатът се
       рендира В страницата и наследява целия ѝ стил (CLAUDE.md т.12):
       1) white-space:normal бие index.html:67 th{white-space:nowrap}; без него
          заглавия като „Коментар склад" не се пречупват и излизат от клетките;
       2) box-sizing:border-box е задължително при table-layout:fixed — иначе
          padding-ът се ДОБАВЯ върху ширината и последната колона пада извън
          листа;
       3) долната рамка на последния ред се възстановява, защото index.html:69
          tr:last-child td{border-bottom:none} бие „.lp-tbl td" по специфичност
          (0,1,2 срещу 0,1,1) и оставя таблицата отворена отдолу. */
    '.lp-tbl th{box-sizing:border-box;border:1px solid #999;padding:1.2mm 0.8mm;font-size:7.5pt;text-align:left;background:#eee;font-weight:700;white-space:normal;word-break:normal;overflow-wrap:break-word;}'+
    '.lp-tbl td{box-sizing:border-box;border:1px solid #bbb;padding:1.2mm 0.8mm;font-size:8pt;vertical-align:top;word-break:normal;overflow-wrap:break-word;}'+
    '.lp-tbl tr:last-child td{border-bottom:1px solid #bbb;}'+
    '.lp-num{text-align:right;}'+
    '.lp-tbl td.lp-uh{background:#f4f4f4;font-weight:700;font-size:8.5pt;}'+
    '.lp-kind{font-weight:700;}'+
    '.lp-tag{font-size:7pt;color:#92400e;white-space:nowrap;}'+
    '.lp-nest{font-size:7.5pt;color:#92400e;font-weight:700;white-space:normal;}'+
    '.lp-mtag{font-size:7pt;color:#111;white-space:normal;overflow-wrap:break-word;}'+
    /* Черно на сиво, не цветно: бланката се печата и на черно-бял принтер,
       а там светлочервен текст става почти невидим. */
    '.lp-miss{font-size:7.5pt;font-weight:700;color:#000;background:#ddd;border:1px solid #666;padding:0 1mm;white-space:nowrap;}'+
    '.lp-who{font-size:7pt;}'+
    /* Празното каре за ръчна отметка — листът често се разписва на хартия. */
    '.lp-box{display:inline-block;width:4mm;height:4mm;border:1px solid #555;}'+
    '.lp-sign{display:flex;flex-wrap:wrap;gap:6mm;border-top:1px dotted #999;padding-top:3mm;margin-top:2mm;}'+
    '.lp-sign-item{flex:1 1 60mm;font-size:8.5pt;}'+
    /* „Проверено" — цял ред над „Товарил" / „Приел": проверката преди
       тръгване (снабдител / началник склад), решение 12.11.2026. */
    '.lp-check{flex:1 1 100%;}'+
    '.lp-dots{border-bottom:1px dotted #555;height:6mm;margin-bottom:1mm;}'+
    '.lp-foot{font-size:7.5pt;color:#555;margin-top:3mm;}' +
    /* Артикулите под реда в печата на целия лист — малки, но пречупващи се:
       името на артикула е свободен текст и в тясна колона иначе излиза. */
    '.lp-plist{font-size:7.5pt;color:#333;white-space:normal;overflow-wrap:break-word;line-height:1.35;}' +
    /* Описът на палет: едър номер, защото се чете от метър разстояние. */
    '.lp-unit{font-size:16pt;font-weight:700;text-align:center;margin:1mm 0 3mm;}' +
    '.lp-sum td{font-weight:700;background:#f4f4f4;}'
  );
}

function llRenderPrint(list, items, storeFilter){
  var wrap = document.getElementById('mod-print');
  if(!wrap) return;
  /* Отхвърлените редове са отсяти вече в llPrint() — ЕДНО място, а не
     второ копие тук, което да се разминава при следващата промяна. */
  var rows = (items || []).filter(function(i){
    return !storeFilter || i.store_name === storeFilter;
  });
  /* Подредба: обект, вид, палет №, позиция. Групирането по-долу пази
     реда на входа, тоест сортирането ТУК е това, което подрежда листа. */
  rows = rows.slice().sort(llByStorePallet);

  var PRINT_CSS = llPrintCss();

  /* Обобщение по обект — същата сметка като llSummaryByStore() на екрана. */
  var sum = llSummaryByStore(rows);
  var sumHtml = sum.length
    ? sum.map(function(s){
        return '<tr class="lp-row"><td>'+esc(s.store)+'</td>'+
          '<td class="lp-num">'+s.pallet+'</td>'+
          '<td class="lp-num">'+s.oversize+'</td>'+
          '<td class="lp-num">'+s.roll+'</td>'+
          '<td class="lp-num">'+s.bulk+'</td>'+
          '<td class="lp-num">'+s.received+'/'+s.total+
            (s.wrong ? '<div class="lp-tag">'+s.wrong+' за друг обект</div>' : '')+'</td></tr>';
      }).join('')
    : '<tr class="lp-row"><td>—</td><td class="lp-num">0</td><td class="lp-num">0</td><td class="lp-num">0</td><td class="lp-num">0</td><td class="lp-num">0/0</td></tr>';

  /* Таблицата по товарни единици. Документ върху няколко палета дава по един
     ред във ВСЕКИ палет — точно както е в базата. Няколко документа на един
     палет дават редове един под друг, а видът се изписва веднъж с rowspan. */
  var n = 0;
  /* Под-редът с артикулите е ОТДЕЛЕН <tr> — затова rowspan-ът на „Вид"
     брои и тях. Иначе всички колони под него се изместват с една наляво. */
  var withProds = function(it){ return (it.products || []).length > 0; };
  var trfTops = llTrfTopMap(rows);
  var bodyHtml = llPalletGroups(rows).map(function(g){
    var span = g.rows.reduce(function(a, it){ return a + 1 + (withProds(it) ? 1 : 0); }, 0);
    /* Заглавен ред за ВСЯКА единица — и без номер (насип). */
    var uhead = '<tr class="lp-row lp-uhead" data-ll-unit-head="1"><td colspan="7" class="lp-uh">'+esc(llGroupHeading(g.rows))+'</td></tr>';
    return uhead + g.rows.map(function(it, k){
      n++;
      var doc = it.purchase_doc ? esc(it.purchase_doc) : '<span style="color:#777;">без</span>';
      if(it.partial)    doc += '<div class="lp-tag">частично</div>';
      /* Товар от Трансфери върху единицата (18.12.2026). */
      if(trfTops[String(it.id)]) doc = '<div class="lp-trf" data-ll-trf-top="1"><b>'+esc(trfTops[String(it.id)])+'</b></div>' + (it.purchase_doc ? esc(it.purchase_doc) : '');
      return '<tr class="lp-row" data-store="'+llAttr(it.store_name)+'">'+
        '<td class="lp-num">'+n+'</td>'+
        (k === 0 ? '<td class="lp-kind" rowspan="'+span+'">'+esc(llIsHeaded(g.rows[0]) ? (LL_KIND_WORD[g.rows[0].kind] || g.rows[0].kind) : llKindLabel(g.rows[0]))+
          /* Извънгабаритният няма артикули по документ — „какъв е товарът" е
             единственото, което казва какво се вози. Стои до вида, не в
             колоната за коментар: там се чете като бележка встрани. */
          (llIsOversize(g.rows[0].kind) && g.rows[0].warehouse_comment
            ? '<div class="lp-tag">'+esc(g.rows[0].warehouse_comment)+'</div>' : '')+'</td>' : '')+
        '<td>'+doc+'</td>'+
        '<td>'+esc(it.store_name || '—')+'</td>'+
        '<td>'+esc(it.warehouse_comment || '—')+
          llNestedGroups(it.nested_codes).map(function(g){ return '<div class="lp-nest">Стока в стока: '+esc(g.join(' / '))+'</div>'; }).join('')+'</td>'+
        '<td>'+esc(it.store_comment || '—')+'</td>'+
        /* Празното каре значи „още не е разписано". Заявената липса НЕ е
           празно каре — тя е попълнен ред и на хартия трябва да се чете така,
           иначе разпечатката твърди, че палетът просто не е проверен. */
        '<td class="lp-who">'+(it.received
          ? '✔ '+esc(it.received_by || '')+(it.received_at ? '<div class="lp-tag">'+llFmtStamp(it.received_at)+'</div>' : '')
          : (it.missing
            ? '<span class="lp-miss">НЕПОЛУЧЕНО</span>'+
              (it.store_comment ? '<div class="lp-mtag">'+esc(it.store_comment)+'</div>' : '')+
              (it.missing_at ? '<div class="lp-tag">'+llFmtStamp(it.missing_at)+'</div>' : '')
            /* „🔀 За друг обект" — попълнен ред, не празно каре (същото като липсата). */
            : (it.wrong_store
              ? '<span class="lp-miss">ЗА '+esc(String(it.wrong_store).toUpperCase())+'</span>'+
                (it.wrong_store_note ? '<div class="lp-mtag">'+esc(it.wrong_store_note)+'</div>' : '')+
                '<div class="lp-tag">'+(it.wrong_store_done_at ? 'уредено · '+llFmtStamp(it.wrong_store_done_at) : 'чака склада')+'</div>'
              : '<span class="lp-box"></span>')))+'</td>'+
      '</tr>'+
      /* 7 колони: № (празна) + Вид (покрита от rowspan) + 5 за артикулите. */
      (withProds(it)
        ? '<tr class="lp-row lp-prow"><td></td><td colspan="5" class="lp-plist">'+
            it.products.map(function(p){
              return esc(p.sap_code)+' · '+esc(p.product_name)+' — <b>'+llFmtQty(p.qty)+'</b> '+esc(p.unit || '')+
                (p.cartons != null ? ' ('+p.cartons+' каш.)' : '');
            }).join('<br>')+'</td></tr>'
        : '');
    }).join('');
  }).join('');
  if(!bodyHtml){
    bodyHtml = '<tr class="lp-row"><td colspan="7" style="text-align:center;color:#777;">Няма редове</td></tr>';
  }

  var now = new Date();
  var pad = function(x){ return (x < 10 ? '0' : '') + x; };
  var stamp = pad(now.getDate())+'.'+pad(now.getMonth()+1)+'.'+now.getFullYear()+' '+
              pad(now.getHours())+':'+pad(now.getMinutes());

  wrap.innerHTML =
    '<style>'+PRINT_CSS+'</style>'+
    '<div style="max-width:820px;margin:0 auto;padding:16px 16px 40px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;" class="no-print">'+
        '<div style="font-size:18px;font-weight:600;">🖨 Товарен лист</div>'+
        '<div style="display:flex;gap:8px;align-items:center;">'+
          '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / Запази PDF</button>'+
          '<button onclick="showModule(\'loading\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Назад</button>'+
        '</div>'+
      '</div>'+
      '<div class="lp-wrap">'+
        '<div class="lp-head">'+
          '<div><div class="lp-wh">'+esc(list.warehouse || '')+'</div></div>'+
          '<img src="'+LL_PRINT_LOGO+'" class="lp-logo" alt="TeMAX">'+
        '</div>'+
        '<div class="lp-title">ТОВАРЕН ЛИСТ'+(storeFilter ? ' — '+esc(storeFilter) : '')+'</div>'+
        '<div class="lp-sub">Протокол за товарене</div>'+
        (llTruckPartner(list) ? '<div class="lp-truck" data-ll-truck-print="1" style="font-size:10.5pt;font-weight:700;border:0.3mm solid #000;padding:1.2mm 2mm;margin-bottom:2.5mm;">'+esc(llTruckText(llTruckPartner(list).other))+'</div>' : '')+
        '<table class="lp-meta">'+
          '<tr><td>Склад изпращач:</td><td>'+esc(list.warehouse || '—')+'</td></tr>'+
          '<tr><td>Дата на товарене:</td><td>'+fmtDate(list.list_date)+'</td></tr>'+
          '<tr><td>Товарил:</td><td>'+esc(list.executed_by || '—')+'</td></tr>'+
          '<tr><td>Статус:</td><td>'+esc(llStatusMeta(list.status)[1])+'</td></tr>'+
          '<tr><td>Изпратен:</td><td>'+llFmtStamp(list.sent_at)+'</td></tr>'+
          '<tr><td>Приключен:</td><td>'+llFmtStamp(list.done_at)+'</td></tr>'+
        '</table>'+
        (list.comment ? '<div class="lp-note"><b>Коментар:</b> '+esc(list.comment)+'</div>' : '')+
        '<div class="lp-sec">Обобщение по обекти</div>'+
        '<table class="lp-tbl">'+
          /* 60+26+26+26+26+26 = 190 */
          '<colgroup><col style="width:60mm;"><col style="width:26mm;"><col style="width:26mm;"><col style="width:26mm;"><col style="width:26mm;"><col style="width:26mm;"></colgroup>'+
          '<tr><th>Обект</th><th>Палети</th><th>Извънгаб.</th><th>Рула</th><th>Насип</th><th>Получени</th></tr>'+
          sumHtml+
        '</table>'+
        '<div class="lp-sec">Товарни единици</div>'+
        '<table class="lp-tbl">'+
          /* Фиксирани ширини, сума точно 190mm (полезната ширина на A4 при
             10mm полета). Спазват се дословно само защото клетките са с
             box-sizing:border-box — виж PRINT_CSS.
             8+26+34+26+34+30+32 = 190 */
          '<colgroup><col style="width:8mm;"><col style="width:26mm;"><col style="width:34mm;"><col style="width:26mm;"><col style="width:34mm;"><col style="width:30mm;"><col style="width:32mm;"></colgroup>'+
          '<tr><th>№</th><th>Вид</th><th>Стокова №</th><th>Обект</th><th>Коментар склад</th><th>Коментар обект</th><th>Получено</th></tr>'+
          bodyHtml+
        '</table>'+
        '<div class="lp-sign">'+
          '<div class="lp-sign-item lp-check"><b>Проверено</b> (снабдител / началник склад): имена ........................................ подпис ..............................</div>'+
          '<div class="lp-sign-item"><div class="lp-dots"></div>Товарил: име и подпис</div>'+
          '<div class="lp-sign-item"><div class="lp-dots"></div>Приел: име и подпис</div>'+
        '</div>'+
        '<div class="lp-foot">Отпечатано '+esc(stamp)+' от '+esc(llActor())+'</div>'+
      '</div>'+
    '</div>';
}

/* ══════════════════════════════════════════════════════════════════════
   ЕТИКЕТИ НА ПАЛЕТИТЕ (QR) И СКАНИРАНЕ ПРИ ПОЛУЧАВАНЕ

   Всеки палет получава етикет с QR. Кодът е ОБИКНОВЕН URL към портала с хеш
     #tl=<id на листа>&p=<вид>|<№ на палет>|<обект>
   Така и камерата на телефона (без портала) отваря точния палет, а вътрешният
   скенер разпознава същия низ. Обектът е В кода нарочно: обектът-получател
   не вижда чуждите редове на листа и иначе не би могъл да различи „чужд
   палет" от „непознат".

   Две външни зависимости, и двете ЛЕНИВИ (както jsPDF и html5-qrcode):
     · qrcode-generator 1.4.4 от cdnjs, с integrity (SRI) — рисува QR;
     · html5-qrcode (вече е в проекта) — чете QR при получаването.
   ══════════════════════════════════════════════════════════════════════ */
var LL_QR_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
var LL_QR_SRI = 'sha512-ZDSPMa/JM1D+7kdg2x3BsruQ6T/JpJo3jWDWkCZsP+5yVyp1KfESqLI+7RqB5k24F7p2cV7i2YHh/890y6P6Sw==';
var llQrLibPromise = null;   /* зареждането на qrcode-generator — едно за сесията */

function llQrCtor(){
  return (typeof window.qrcode === 'function') ? window.qrcode : null;
}
function llLoadQrLib(){
  if(llQrCtor()) return Promise.resolve(true);
  if(llQrLibPromise) return llQrLibPromise;
  llQrLibPromise = new Promise(function(resolve, reject){
    var s = document.createElement('script');
    s.src = LL_QR_LIB;
    s.setAttribute('integrity', LL_QR_SRI);
    s.setAttribute('crossorigin', 'anonymous');
    s.setAttribute('referrerpolicy', 'no-referrer');
    s.onload = function(){ llQrCtor() ? resolve(true) : reject(new Error('QR библиотеката не се появи')); };
    /* Провалът НЕ остава кеширан — мрежата на склада идва и си отива. */
    s.onerror = function(){ llQrLibPromise = null; reject(new Error('QR библиотеката не се зареди')); };
    document.head.appendChild(s);
  });
  return llQrLibPromise;
}
/* Матрицата на кода. Библиотеката трябва да е заредена (llLoadQrLib).
   Корекция „M" (~15%): етикетът се лепи на стреч фолио и се драска. */
function llQrMatrix(text){
  var ctor = llQrCtor();
  if(!ctor) throw new Error('QR библиотеката не е заредена');
  var q = ctor(0, 'M');
  q.addData(String(text));
  q.make();
  var n = q.getModuleCount(), rows = [], r, c, row;
  for(r = 0; r < n; r++){
    row = [];
    for(c = 0; c < n; c++) row.push(!!q.isDark(r, c));
    rows.push(row);
  }
  return { n: n, rows: rows };
}
/* Векторен SVG от матрицата: не зависи от версията на библиотеката и не
   замъглява при печат (за разлика от растерно изображение). Тихата зона е 2
   модула — повече от нея и кодът излиза по-малък върху същия етикет. */
function llQrSvg(text, mm){
  var m = llQrMatrix(text), n = m.n, quiet = 2, size = n + quiet * 2, d = '', r, c, start;
  for(r = 0; r < n; r++){
    c = 0;
    while(c < n){
      if(!m.rows[r][c]){ c++; continue; }
      start = c;
      while(c < n && m.rows[r][c]) c++;
      d += 'M' + (start + quiet) + ' ' + (r + quiet) + 'h' + (c - start) + 'v1h-' + (c - start) + 'z';
    }
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" ' +
    'shape-rendering="crispEdges" style="width:' + mm + 'mm;height:' + mm + 'mm;display:block;">' +
    '<rect width="' + size + '" height="' + size + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}

/* ─── Съдържанието на кода ─────────────────────────────────── */
function llTagKey(kind, no, store){
  return String(kind) + '|' + String(no) + '|' + String(store == null ? '' : store);
}
function llTagUrl(listId, kind, no, store){
  return LL_PORTAL_URL + '#tl=' + encodeURIComponent(String(listId)) +
    '&p=' + encodeURIComponent(llTagKey(kind, no, store));
}
/* Прочетеният текст → {listId, kind, no, store} или null. Приема целия URL и
   само хеша; всичко друго (баркод, чужд QR) е „непознат код". */
function llParseTag(text){
  var s = String(text == null ? '' : text), i = s.indexOf('#');
  if(i < 0) return null;
  var tl = null, p = null;
  s.slice(i + 1).split('&').forEach(function(part){
    var k = part.indexOf('=');
    if(k < 0) return;
    var name = part.slice(0, k), val = part.slice(k + 1);
    try { val = decodeURIComponent(val); } catch(e){ return; }
    if(name === 'tl') tl = val;
    if(name === 'p') p = val;
  });
  if(!tl || !p) return null;
  var bits = p.split('|');
  if(bits.length < 3) return null;
  var kind = bits[0], no = parseInt(bits[1], 10);
  /* Обектът може да съдържа „|" — взема се останалото след втората черта. */
  var store = bits.slice(2).join('|');
  if(!llIsNumbered(kind) || isNaN(no) || !store) return null;
  return { listId: tl, kind: kind, no: no, store: store };
}

/* ─── Цвят на обекта ───────────────────────────────────────────
   Етикетът и картата на обекта са с ЕДИН цвят — рампата различава обектите
   от метри разстояние. 22 различими цвята (подредени по оттенък) и ИЗРИЧЕН
   override за всеки известен обект: хешът не става за 22 имена в 16 клетки —
   на живо даде 6 сблъсъка. Override-ът е пръснат така, че съседите по азбучен
   ред да са контрастни (стъпка 7 в палитрата).
   Хешът остава само за НОВ обект, който още няма запис тук; когато такъв се
   появи, добави го в override (llStoreColorCollisions() показва сблъсъците). */
var LL_STORE_COLORS = {
  palette: ['#d32f2f', '#ff7043', '#ef6c00', '#f9a825', '#9e9d24', '#7cb342', '#2e7d32', '#00bfa5',
            '#00838f', '#00acc1', '#039be5', '#1565c0', '#283593', '#4527a0', '#8e24aa', '#d81b60',
            '#f06292', '#5d4037', '#880e4f', '#212121', '#607d8b', '#9e9e9e'],
  override: {
    'Враца': '#d32f2f', 'Габрово': '#00bfa5', 'Гоце Делчев': '#8e24aa', 'Добрич': '#9e9e9e',
    'Дупница': '#2e7d32', 'Карлово': '#4527a0', 'Козлодуй': '#607d8b', 'Кърджали': '#7cb342',
    'Логистичен склад Добрич': '#283593', 'Логистичен склад Търговище': '#212121',
    'Монтана': '#9e9d24', 'Петрич': '#1565c0', 'Пирдоп': '#880e4f', 'Раднево': '#f9a825',
    'Севлиево': '#039be5', 'Сервиз Троян': '#5d4037', 'Силистра': '#ef6c00', 'Сливен': '#00acc1',
    'Троян': '#f06292', 'Търговище': '#ff7043', 'Централен офис': '#00838f', 'Шумен': '#d81b60'
  }
};
function llStoreColor(name){
  var s = String(name == null ? '' : name).trim();
  if(LL_STORE_COLORS.override.hasOwnProperty(s)) return LL_STORE_COLORS.override[s];
  var h = 2166136261, i;                       /* FNV-1a, 32 бита */
  for(i = 0; i < s.length; i++){
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return LL_STORE_COLORS.palette[h % LL_STORE_COLORS.palette.length];
}
function llHexRgb(hex){
  var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex));
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0];
}
/* Бял текст върху тъмно, черен върху светло (жълтото в палитрата). */
function llColorText(hex){
  var c = llHexRgb(hex);
  return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) > 150 ? '#000' : '#fff';
}
/* Кои от подадените обекти делят цвят: { '#d32f2f': ['А', 'Б'] } само при ≥2. */
function llStoreColorCollisions(names){
  var by = {}, out = {};
  (names || []).forEach(function(n){
    var c = llStoreColor(n);
    if(!by[c]) by[c] = [];
    if(by[c].indexOf(n) < 0) by[c].push(n);
  });
  Object.keys(by).forEach(function(c){ if(by[c].length > 1) out[c] = by[c]; });
  return out;
}
/* Тънката лява лента на единицата — същият цвят като етикета. */
function llStoreStripe(store){
  return 'border-left:4px solid ' + llStoreColor(store) + ';';
}

/* ─── Единиците за етикетите ───────────────────────────────────
   Редът на етикетите е РЕДЪТ НА ТОВАРЕНЕ — по позиция, не по обект: шофьорът
   товари един курс. Само номерираните единици имат етикет (палет, извънгабарит,
   руло): насипът няма №, значи няма и какво да се кодира. */
function llLabelUnits(items){
  var rows = llLiveRows(items || []).slice().sort(llByPosition);
  var groups = llPalletGroups(rows).filter(function(g){ return llIsHeaded(g.rows[0]); });
  var units = groups.map(function(g, i){
    var f = g.rows[0], products = [];
    g.rows.forEach(function(r){ (r.products || []).forEach(function(p){ products.push(p); }); });
    return { key: llTagKey(f.kind, f.pallet_no, f.store_name), kind: f.kind, no: Number(f.pallet_no),
             total: f.pallet_total != null ? Number(f.pallet_total) : null, store: f.store_name || '',
             rows: g.rows, docs: [], products: products, seq: i + 1, seqTotal: groups.length,
             comment: f.warehouse_comment || '',
             /* Товари от Трансфери върху единицата — ред „+ N от Трансфери“. */
             trf: llTrfTopRows(g.rows).length };
  });
  /* Един изходящ № на няколко палета на един обект: „4600186336 (1/2)" — по
     реда на палетите (вид, №). Чиповете го позволяват и без друго. */
  units.forEach(function(u){
    llGroupDocs(u.rows).forEach(function(doc){
      var same = units.filter(function(x){ return x.store === u.store && llGroupDocs(x.rows).indexOf(doc) >= 0; })
        .sort(function(a, b){ return (llKindRank(a.kind) - llKindRank(b.kind)) || (a.no - b.no); });
      u.docs.push({ doc: doc, k: same.indexOf(u) + 1, n: same.length });
    });
  });
  return units;
}
function llLabelTrfText(u){ return '+ ' + u.trf + ' от Трансфери'; }
function llLabelDocText(d){ return d.doc + (d.n > 1 ? ' (' + d.k + '/' + d.n + ')' : ''); }
function llLabelWord(u){
  return u.kind === 'oversize' ? 'извънгабаритен' : (u.kind === 'roll' ? 'руло' : '');
}
/* „ПАЛЕТ N от M" само за палет; руло → „РУЛО N от M", извънгабаритен →
   „ИЗВЪНГАБАРИТЕН N от M" (18.11.2026, ll-nahodki т.4). Дотогава всеки
   етикет казваше „ПАЛЕТ", а видът стоеше само в по-дребния ред под него. */
function llLabelTitle(u){
  var w = (u.kind === 'roll' || u.kind === 'oversize') ? LL_KIND_WORD[u.kind].toUpperCase() : 'ПАЛЕТ';
  return w + ' ' + u.no + (u.total != null ? ' от ' + u.total : '');
}
/* Размер на шрифта, при който текстът се събира в ширината (mm). Оценката
   (~0,56 em на знак за Roboto/Arial с кирилица) е нарочно прибрана: по-добре
   малко по-дребно, отколкото прекъснато име на обект. */
function llFitPt(text, maxPt, widthMm, minPt, em){
  var len = Math.max(1, String(text).length);
  var pt = Math.floor(widthMm / (len * 0.3528 * (em || 0.56)));
  return Math.max(minPt || 28, Math.min(maxPt, pt));
}
/* Шрифтът на заглавието на етикета. „ИЗВЪНГАБАРИТЕН" е дума от широки главни
   букви: мерено в браузър (Arial bold, 18.11.2026) — 0,60 em на знак, а не
   0,56, и при 40pt „ИЗВЪНГАБАРИТЕН 10 от 12" излизаше 194 mm в кутия от
   190 mm, тоест „12" падаше на втори ред. За него — 0,66 и долна граница
   32pt; палетът и рулото (0,52–0,54 em, мерено) остават както бяха. */
function llLabelTitlePt(u, title){
  return u.kind === 'oversize' ? llFitPt(title, 80, 186, 32, 0.66) : llFitPt(title, 80, 186, 36);
}
function llLabelProdsHtml(u){
  if(!u.products.length){
    return '<div class="lt-none">съдържание по изходящите номера</div>';
  }
  var ctn = 0, hasCtn = false;
  u.products.forEach(function(p){ if(p.cartons != null && p.cartons !== ''){ ctn += Number(p.cartons) || 0; hasCtn = true; } });
  return '<table class="lp-tbl">'+
    '<colgroup><col style="width:8mm;"><col style="width:26mm;"><col style="width:88mm;"><col style="width:18mm;"><col style="width:24mm;"><col style="width:26mm;"></colgroup>'+
    '<tr><th>№</th><th>SAP код</th><th>Име</th><th>Мярка</th><th>Бройки</th><th>Кашони</th></tr>'+
    u.products.map(function(p, k){
      return '<tr class="lp-row"><td class="lp-num">'+(k + 1)+'</td><td>'+esc(p.sap_code)+'</td><td>'+esc(p.product_name)+'</td>'+
        '<td>'+esc(p.unit || '—')+'</td><td class="lp-num">'+llFmtQty(p.qty)+'</td>'+
        '<td class="lp-num">'+(p.cartons != null ? p.cartons : '')+'</td></tr>';
    }).join('')+
    '<tr class="lp-row lp-sum"><td colspan="4">Общо: '+u.products.length+(u.products.length === 1 ? ' артикул' : ' артикула')+'</td>'+
      '<td class="lp-num"></td><td class="lp-num">'+(hasCtn ? ctn : '')+'</td></tr>'+
    '</table>';
}
/* Етикет от ЧЕРНОВА е позволен, но с воден знак: номерата на палетите са
   окончателни чак при запис и замразени при изпращане — залепен етикет с
   номер, който после се мести, е точно грешката, която етикетът трябва да
   пази. Без знак само при sent / done / partial. */
var LL_DRAFT_MARK = 'ЧЕРНОВА — печатай след изпращане';
function llLabelIsDraft(list){ return !list || list.status === 'draft'; }
function llLabelCss(){
  return llPrintCss() +
    '.lt-page{position:relative;}'+
    '.lt-wm{position:absolute;left:0;right:0;top:112mm;text-align:center;transform:rotate(-35deg);font-size:38pt;font-weight:700;color:rgba(220,38,38,.28);white-space:nowrap;pointer-events:none;z-index:5;-webkit-print-color-adjust:exact;print-color-adjust:exact;}'+
    '.lt-page{width:190mm;height:272mm;overflow:hidden;box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;color:#111;page-break-after:always;break-after:page;}'+
    '.lt-page:last-child{page-break-after:auto;break-after:auto;}'+
    '.lt-band{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box;width:190mm;padding:3mm 4mm;text-align:center;border-radius:2mm;}'+
    '.lt-store{font-weight:700;line-height:1.1;overflow-wrap:break-word;white-space:normal;}'+
    '.lt-pal{font-weight:700;line-height:1.1;text-align:center;margin-top:5mm;white-space:normal;}'+
    '.lt-sub{font-size:26pt;text-align:center;font-weight:700;text-transform:uppercase;margin-top:1mm;}'+
    '.lt-mid{display:flex;justify-content:space-between;align-items:flex-start;gap:6mm;margin-top:6mm;}'+
    '.lt-meta{flex:1;font-size:12pt;line-height:1.5;}'+
    '.lt-meta b{font-weight:700;}'+
    '.lt-qr{flex:0 0 60mm;width:60mm;height:60mm;}'+
    '.lt-docs{margin-top:5mm;font-size:13pt;font-weight:700;line-height:1.4;overflow-wrap:break-word;}'+
    '.lt-prods{margin-top:5mm;}'+
    '.lt-none{font-size:12pt;color:#555;border:1px dashed #999;padding:4mm;text-align:center;}';
}
function llLabelHtml(list, u){
  var color = llStoreColor(u.store), txt = llColorText(color);
  var storePt = llFitPt(u.store, 120, 180, 36);
  var title = llLabelTitle(u), titlePt = llLabelTitlePt(u, title);
  var word = llLabelWord(u);
  return '<div class="lt-page" data-ll-label="'+escAttr(u.key)+'">'+
    '<div class="lt-band" style="background:'+color+';color:'+txt+';">'+
      '<div class="lt-store" style="font-size:'+storePt+'pt;">'+esc(u.store)+'</div></div>'+
    '<div class="lt-pal" style="font-size:'+titlePt+'pt;">'+esc(title)+'</div>'+
    /* Видът вече е в заглавието — отдолу остава само описанието на товара. */
    (word && u.comment ? '<div class="lt-sub">'+esc(u.comment)+'</div>' : '')+
    '<div class="lt-mid">'+
      '<div class="lt-meta">'+
        '<div><b>Товарен лист:</b> '+fmtDate(list.list_date)+'</div>'+
        '<div><b>Склад:</b> '+esc(list.warehouse || '—')+'</div>'+
        '<div><b>В курса:</b> единица '+u.seq+'/'+u.seqTotal+'</div>'+
      '</div>'+
      '<div class="lt-qr" data-ll-qr="1">'+llQrSvg(llTagUrl(list.id, u.kind, u.no, u.store), 60)+'</div>'+
    '</div>'+
    '<div class="lt-docs">'+(u.docs.length
      ? 'Изходящи: '+u.docs.map(function(d){ return esc(llLabelDocText(d)); }).join(', ')
      : 'Без изходящ №')+'</div>'+
    (u.trf ? '<div class="lt-docs" data-ll-label-trf="'+u.trf+'">'+esc(llLabelTrfText(u))+'</div>' : '')+
    '<div class="lt-prods">'+llLabelProdsHtml(u)+'</div>'+
    (llLabelIsDraft(list) ? '<div class="lt-wm" data-ll-wm="1">'+esc(LL_DRAFT_MARK)+'</div>' : '')+
  '</div>';
}
function llRenderLabelsPrint(list, units){
  var wrap = document.getElementById('mod-print');
  if(!wrap) return;
  wrap.innerHTML =
    '<style>'+llLabelCss()+'</style>'+
    '<div style="max-width:820px;margin:0 auto;padding:16px 16px 40px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;" class="no-print">'+
        '<div style="font-size:18px;font-weight:600;">🏷 Етикети · '+units.length+(units.length === 1 ? ' единица' : ' единици')+
          (llLabelIsDraft(list) ? ' <span style="font-size:12px;color:#dc2626;font-weight:700;">· ЧЕРНОВА — номерата още могат да се променят</span>' : '')+'</div>'+
        '<div style="display:flex;gap:8px;align-items:center;">'+
          '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / Запази PDF</button>'+
          '<button onclick="showModule(\'loading\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Назад</button>'+
        '</div>'+
      '</div>'+
      '<div data-ll-labels="1">'+units.map(function(u){ return llLabelHtml(list, u); }).join('')+'</div>'+
    '</div>';
}
/* Кои единици: unitKey празен → целият лист; иначе само тази. */
function llPickLabelUnits(listId, unitKey){
  var l = llLists.find(function(x){ return String(x.id) === String(listId); });
  if(!l) return { list: null, units: [] };
  var units = llLabelUnits(llItemsOf(listId));
  if(unitKey) units = units.filter(function(u){ return u.key === unitKey; });
  return { list: l, units: units };
}
/* „🏷 Етикет" / „🏷 Етикети на листа" — печат в страницата. */
function llLabels(listId, unitKey){
  var pick = llPickLabelUnits(listId, unitKey);
  if(!pick.list){ toast('Товарният лист не е намерен','#dc2626'); return Promise.resolve(false); }
  if(!pick.units.length){ toast('Няма номерирани палети за етикети','#d97706'); return Promise.resolve(false); }
  return llLoadQrLib().then(function(){
    llRenderLabelsPrint(pick.list, pick.units);
    showModule('print');
    return true;
  }).catch(function(e){
    console.error('llLabels', e);
    toast('Етикетите не се получиха: ' + (e && e.message ? e.message : e), '#dc2626');
    return false;
  });
}

/* ─── PDF на етикетите ─────────────────────────────────────── */
function llBuildLabelsPdf(list, units){
  return llPdfTimeout(Promise.all([llLoadPdfLib(), llPdfFont(), llLoadQrLib()]), LL_PDF_TIMEOUT, 'PDF').then(function(res){
    var Ctor = llPdfCtor();
    if(!Ctor) throw new Error('jsPDF липсва');
    var doc = new Ctor({ unit: 'mm', format: 'a4' });
    doc.addFileToVFS(LL_PDF_FONT_FILE, res[1]);
    doc.addFont(LL_PDF_FONT_FILE, LL_PDF_FONT_NAME, 'normal');
    doc.setFont(LL_PDF_FONT_NAME, 'normal');
    units.forEach(function(u, idx){
      if(idx > 0) doc.addPage();
      doc.setFont(LL_PDF_FONT_NAME, 'normal');
      var rgb = llHexRgb(llStoreColor(u.store)), txt = llColorText(llStoreColor(u.store)) === '#fff' ? [255, 255, 255] : [0, 0, 0];
      var storePt = llFitPt(u.store, 120, 180, 36);
      var bandH = Math.max(40, Math.round(storePt * 0.3528 * 1.25) + 12);
      doc.setFillColor(rgb[0], rgb[1], rgb[2]);
      doc.rect(10, 10, 190, bandH, 'F');
      doc.setTextColor(txt[0], txt[1], txt[2]);
      doc.setFontSize(storePt);
      doc.text(String(u.store), 105, 10 + bandH / 2 + storePt * 0.3528 * 0.35, { align: 'center' });
      doc.setTextColor(0, 0, 0);
      var y = 10 + bandH + 6;
      var title = llLabelTitle(u), titlePt = llLabelTitlePt(u, title);
      doc.setFontSize(titlePt);
      y += titlePt * 0.3528 * 0.85;
      doc.text(title, 105, y, { align: 'center' });
      var word = llLabelWord(u);
      if(word && u.comment){
        doc.setFontSize(26);
        y += 11;
        doc.text(String(u.comment), 105, y, { align: 'center' });
      }
      y += 8;
      /* Лява колона — реквизити; дясно — QR 60×60. */
      doc.setFontSize(12);
      doc.text('Товарен лист: ' + fmtDate(list.list_date), 12, y + 6);
      doc.text('Склад: ' + (list.warehouse || '—'), 12, y + 13);
      doc.text('В курса: единица ' + u.seq + '/' + u.seqTotal, 12, y + 20);
      var m = llQrMatrix(llTagUrl(list.id, u.kind, u.no, u.store)), quiet = 2, cell = 60 / (m.n + quiet * 2);
      var qx = 140, qy = y, r, c, s;
      doc.setFillColor(255, 255, 255);
      doc.rect(qx, qy, 60, 60, 'F');
      doc.setFillColor(0, 0, 0);
      for(r = 0; r < m.n; r++){
        c = 0;
        while(c < m.n){
          if(!m.rows[r][c]){ c++; continue; }
          s = c;
          while(c < m.n && m.rows[r][c]) c++;
          doc.rect(qx + (s + quiet) * cell, qy + (r + quiet) * cell, (c - s) * cell, cell, 'F');
        }
      }
      /* Воден знак: бледочервен диагонален текст през страницата. */
      if(llLabelIsDraft(list)){
        doc.setTextColor(240, 170, 170);
        doc.setFontSize(34);
        doc.text(LL_DRAFT_MARK, 105, 150, { align: 'center', angle: 35 });
        doc.setTextColor(0, 0, 0);
      }
      y += 66;
      var yy = y, put = function(txt2, size, step){
        doc.setFontSize(size);
        var parts = doc.splitTextToSize(String(txt2), 186);
        for(var k = 0; k < parts.length; k++){
          if(yy > 282){ doc.addPage(); doc.setFont(LL_PDF_FONT_NAME, 'normal'); yy = 16; }
          doc.text(parts[k], 12, yy);
          yy += step;
        }
      };
      put(u.docs.length ? 'Изходящи: ' + u.docs.map(llLabelDocText).join(', ') : 'Без изходящ №', 13, 6);
      if(u.trf) put(llLabelTrfText(u), 13, 6);
      yy += 3;
      if(!u.products.length){
        put('съдържание по изходящите номера', 12, 5.5);
      } else {
        u.products.forEach(function(p){
          put(p.sap_code + '  ' + p.product_name + '  —  ' + llFmtQty(p.qty) + ' ' + (p.unit || '') +
            (p.cartons != null ? '  (' + p.cartons + ' каш.)' : ''), 10, 5);
        });
      }
    });
    var uri = String(doc.output('datauristring') || '');
    var at = uri.lastIndexOf('base64,');
    if(at < 0) throw new Error('PDF-ът не се получи');
    return { filename: 'etiketi-' + String(list.list_date || '').slice(0, 10) + '-' +
      (units.length === 1 ? llTranslit(units[0].store) + '-' + units[0].kind + units[0].no : 'list') + '.pdf',
      base64: uri.slice(at + 7) };
  });
}
function llDownloadLabelsPdf(listId, unitKey){
  var pick = llPickLabelUnits(listId, unitKey);
  if(!pick.list){ toast('Товарният лист не е намерен','#dc2626'); return Promise.resolve(false); }
  if(!pick.units.length){ toast('Няма номерирани палети за етикети','#d97706'); return Promise.resolve(false); }
  toast('⏳ Готви се PDF…');
  return llBuildLabelsPdf(pick.list, pick.units).then(function(pdf){
    var a = document.createElement('a');
    a.href = 'data:application/pdf;base64,' + pdf.base64;
    a.download = pdf.filename;
    document.body.appendChild(a);
    a.click();
    if(a.parentNode) a.parentNode.removeChild(a);
    toast('⬇ ' + pdf.filename);
    return true;
  }).catch(function(e){
    console.error('llDownloadLabelsPdf', e);
    toast('PDF не се получи: ' + (e && e.message ? e.message : e), '#dc2626');
    return false;
  });
}

/* ══════════════════════════════════════════════════════════════════════
   ПОЛУЧАВАНЕ СЪС СКАНИРАНЕ (магазинска страна)
   ══════════════════════════════════════════════════════════════════════ */
/* Състоянието на единицата за обекта: всички редове получени → received;
   всичко обработено, но има липса → missing; иначе чака. */
function llUnitState(rows){
  if(rows.every(function(r){ return r.received; })) return 'received';
  /* „🔀 За друг обект" — обработен, но не получен по листа: брои се с липсите. */
  if(rows.every(llHandled)) return 'missing';
  return 'waiting';
}
function llStoreUnits(listId){
  var items = llLiveRows(llStoreItemsOf(listId)).slice().sort(llByPosition);
  return llPalletGroups(items).map(function(g){
    return { kind: g.kind, no: g.pallet_no, store: g.store_name || '', rows: g.rows, state: llUnitState(g.rows) };
  });
}
/* „Палети: 3 получени · 1 неполучен · 1 чака" — над таблицата в картата. */
function llPalletStatusText(listId){
  var got = 0, miss = 0, wait = 0;
  llStoreUnits(listId).forEach(function(u){
    if(u.state === 'received') got++; else if(u.state === 'missing') miss++; else wait++;
  });
  var parts = [];
  if(got) parts.push(got + (got === 1 ? ' получен' : ' получени'));
  if(miss) parts.push(miss + (miss === 1 ? ' неполучен' : ' неполучени'));
  if(wait) parts.push(wait + (wait === 1 ? ' чака' : ' чакат'));
  return parts.length ? 'Палети: ' + parts.join(' · ') : '';
}
/* Броячът в скенера: само единиците, за които този потребител отмята. */
function llScanTotals(listId){
  var mine = llStoreUnits(listId).filter(function(u){ return llCanReceive({ store_name: u.store }); });
  return { got: mine.filter(function(u){ return u.state === 'received'; }).length, total: mine.length };
}

/* ЕДИНСТВЕНАТА тествана част от скенера: прочетен текст → резултат. Камерата
   и библиотеката не съществуват в jsdom; затова логиката е отделена от нея.
     ok       — палет на ТОЗИ обект, още неотметнат → отмятат се редовете му;
     foreign  — палет за ДРУГ обект → червен екран, остава до „Разбрах";
     done     — вече е получен (или вече е отбелязан като неполучен);
     unknown  — не е код от товарен лист / друг лист / палет, който го няма. */
function llScanResult(type, title, sub, extra){
  var r = { result: type, title: title, sub: sub || '' };
  if(extra) Object.keys(extra).forEach(function(k){ r[k] = extra[k]; });
  return r;
}
function llHandleScannedPallet(listId, text){
  var tag = llParseTag(text);
  if(!tag) return Promise.resolve(llScanResult('unknown', 'Непознат код', 'Не е код от товарен лист'));
  if(String(tag.listId) !== String(listId)){
    return Promise.resolve(llScanResult('unknown', 'Не е от този товарен лист', 'Лист № ' + tag.listId, { tag: tag }));
  }
  if(!llCanReceive({ store_name: tag.store })){
    return Promise.resolve(llScanResult('foreign', 'ЗА ' + String(tag.store).toUpperCase(), 'не е за вас', { tag: tag }));
  }
  var rows = llLiveRows(llStoreItemsOf(listId)).filter(function(i){
    return i.kind === tag.kind && Number(i.pallet_no) === tag.no && (i.store_name || '') === tag.store;
  });
  if(!rows.length) return Promise.resolve(llScanResult('unknown', 'Единицата я няма в този лист', llTagKey(tag.kind, tag.no, tag.store), { tag: tag }));
  var label = llCap(llKindLabel(rows[0]));
  var open = rows.filter(llOpenForStore);
  if(!open.length){
    return Promise.resolve(llScanResult('done', label, rows.every(function(r){ return r.received; })
      ? 'вече е получен'
      : (rows.some(llWrongStore) ? 'вече е отбелязан като стока за друг обект' : 'вече е отбелязан като неполучен'), { tag: tag }));
  }
  return llPatchReceived(open, 'палета', true).then(function(res){
    if(res.bad.length) return llScanResult('unknown', 'Не се отметна', label + ' — грешка при запис', { tag: tag });
    return llScanResult('ok', label + ' ✓', '', { tag: tag });
  });
}

/* ─── Модалът със скенера ──────────────────────────────────── */
var llQrScan = null;   /* {listId, inst, busy, last, lastAt, flashTimer} */
function llQrScanConfig(){
  return {
    fps: 12,
    qrbox: function(vw, vh){
      var s = Math.floor(Math.min(vw || 250, vh || 250) * 0.72);
      return { width: Math.max(50, s), height: Math.max(50, s) };
    },
    videoConstraints: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 },
                        advanced: [{ focusMode: 'continuous' }] }
  };
}
function llPalletScanOpen(listId){
  var l = llStoreLists.find(function(x){ return String(x.id) === String(listId); });
  if(!l){ toast('Товарният лист не е намерен','#dc2626'); return Promise.resolve(false); }
  if(l.status !== 'sent'){ toast('Листът вече не е за приемане','#d97706'); return Promise.resolve(false); }
  /* Основният поток на приемането — НЕ е зад loading_scan. */
  return llLoadScanLib().then(function(){
    llQrScanShow(listId);
    return true;
  }, function(){
    toast('Скенерът не се зареди — отмятай на ръка','#dc2626');
    return false;
  });
}
function llQrScanShow(listId){
  llQrScanClose();
  var m = document.createElement('div');
  m.id = 'll-qr-modal';
  m.style.cssText = 'position:fixed;inset:0;z-index:400;background:rgba(15,23,42,.9);display:flex;flex-direction:column;align-items:center;padding:14px;overflow-y:auto;';
  m.innerHTML =
    '<div style="width:100%;max-width:480px;background:#fff;border-radius:12px;padding:12px;position:relative;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;">'+
        '<div><div style="font-size:15px;font-weight:700;">📷 Сканирай палети</div>'+
        '<div id="ll-qr-count" style="font-size:13px;color:#475569;"></div></div>'+
        '<button onclick="llQrScanClose()" style="border:none;background:#16a34a;color:#fff;border-radius:8px;padding:8px 16px;font-size:14px;font-weight:600;cursor:pointer;">Готово</button>'+
      '</div>'+
      '<div id="ll-qr-view" style="width:100%;min-height:240px;background:#000;border-radius:8px;overflow:hidden;"></div>'+
      '<div style="margin-top:6px;font-size:12px;color:#64748b;text-align:center;">Насочи камерата към QR кода на етикета</div>'+
      '<div id="ll-qr-flash" style="display:none;position:absolute;inset:0;border-radius:12px;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:16px;"></div>'+
    '</div>';
  document.body.appendChild(m);
  llQrScan = { listId: listId, inst: null, busy: false, last: '', lastAt: 0, flashTimer: null };
  llQrScanCount();
  var fmts;
  try { var F = window.Html5QrcodeSupportedFormats; fmts = F ? [F.QR_CODE] : undefined; } catch(e){ fmts = undefined; }
  try {
    var inst = new window.Html5Qrcode('ll-qr-view', { formatsToSupport: fmts, verbose: false });
    llQrScan.inst = inst;
    inst.start({ facingMode: 'environment' }, llQrScanConfig(),
      function(text){ llQrScanRead(text); }, function(){ /* кадър без код — нормално */ }
    ).then(function(){}, function(){
      llQrFlash('unknown', 'Няма достъп до камерата', 'Разреши камерата в браузъра или отмятай на ръка');
    });
  } catch(e){
    llQrFlash('unknown', 'Скенерът не тръгна', 'Отмятай на ръка');
  }
}
function llQrScanCount(){
  if(!llQrScan) return;
  var t = llScanTotals(llQrScan.listId), el = document.getElementById('ll-qr-count');
  if(el) el.textContent = 'получени ' + t.got + ' от ' + t.total;
}
/* Един и същ етикет се вижда в няколко кадъра — паузата пази от двойно четене. */
function llQrScanRead(text){
  if(!llQrScan || llQrScan.busy) return Promise.resolve(null);
  var now = Date.now();
  if(text === llQrScan.last && now - llQrScan.lastAt < 1500) return Promise.resolve(null);
  llQrScan.last = text; llQrScan.lastAt = now; llQrScan.busy = true;
  try { if(llQrScan.inst && llQrScan.inst.pause) llQrScan.inst.pause(true); } catch(e){}
  var s = llQrScan;
  return llHandleScannedPallet(s.listId, text).then(function(r){
    if(llQrScan !== s) return r;
    llQrFlash(r.result, r.title, r.sub);
    llQrScanCount();
    return r;
  });
}
/* Цветният екран на цял модал. Червеният НЕ изчезва сам — иска „Разбрах":
   чужд палет, натоварен на грешното място, е точно моментът, в който никой
   не бива да продължи по инерция. Останалите отминават сами. */
var LL_QR_FLASH = {
  ok:      { bg: '#16a34a', fg: '#fff', ms: 1000 },
  foreign: { bg: '#dc2626', fg: '#fff', ms: 0 },
  done:    { bg: '#94a3b8', fg: '#fff', ms: 1500 },
  unknown: { bg: '#f59e0b', fg: '#111', ms: 2200 }
};
function llQrFlash(type, title, sub){
  var el = document.getElementById('ll-qr-flash');
  if(!el) return;
  var c = LL_QR_FLASH[type] || LL_QR_FLASH.unknown;
  el.setAttribute('data-scan-result', type);
  el.style.cssText = 'display:flex;position:absolute;inset:0;border-radius:12px;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:16px;background:'+c.bg+';color:'+c.fg+';z-index:5;';
  el.innerHTML = '<div style="font-size:30px;font-weight:800;line-height:1.15;">'+esc(title)+'</div>'+
    (sub ? '<div style="font-size:18px;margin-top:8px;font-weight:600;">'+esc(sub)+'</div>' : '')+
    (type === 'foreign' ? '<button onclick="llQrFlashDismiss()" style="margin-top:22px;border:2px solid #fff;background:transparent;color:#fff;border-radius:10px;padding:12px 28px;font-size:18px;font-weight:700;cursor:pointer;">Разбрах</button>' : '');
  if(type === 'ok') llBeep(true);
  if(type === 'foreign'){
    llBeep(false);
    try { if(navigator.vibrate) navigator.vibrate([300, 120, 300, 120, 300]); } catch(e){}
  }
  if(llQrScan){
    if(llQrScan.flashTimer){ clearTimeout(llQrScan.flashTimer); llQrScan.flashTimer = null; }
    if(c.ms) llQrScan.flashTimer = setTimeout(llQrFlashDismiss, c.ms);
  }
}
function llQrFlashDismiss(){
  var el = document.getElementById('ll-qr-flash');
  if(el){ el.style.display = 'none'; el.removeAttribute('data-scan-result'); el.innerHTML = ''; }
  if(!llQrScan) return;
  if(llQrScan.flashTimer){ clearTimeout(llQrScan.flashTimer); llQrScan.flashTimer = null; }
  llQrScan.busy = false;
  try { if(llQrScan.inst && llQrScan.inst.resume) llQrScan.inst.resume(); } catch(e){}
}
function llQrScanClose(){
  var s = llQrScan;
  llQrScan = null;
  if(s && s.flashTimer) clearTimeout(s.flashTimer);
  if(s && s.inst){
    try {
      var st = s.inst.stop();
      if(st && st.then) st.then(function(){ try { s.inst.clear(); } catch(e){} }, function(){});
    } catch(e){}
  }
  var m = document.getElementById('ll-qr-modal');
  if(m && m.parentNode) m.parentNode.removeChild(m);
}
/* Кратък тон: висок при успех, нисък и дълъг при чужд палет. Звукът е
   удобство — липсата му (тих режим, нова политика на браузъра) не бива да
   спира сканирането. */
function llBeep(good){
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return;
    var ac = new AC(), o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = good ? 880 : 220;
    g.gain.value = 0.15;
    o.connect(g); g.connect(ac.destination);
    o.start();
    o.stop(ac.currentTime + (good ? 0.15 : 0.5));
  } catch(e){}
}

/* ─── Deep link: #tl=…&p=… ─────────────────────────────────────
   Обикновената камера на телефона отваря URL-а от етикета. Хендлърът се вика
   от startApp() (shared.js) СЛЕД входа — преди вход няма потребител, който да
   се сверява с обекта на палета. */
var llDeepLink = null;     /* чакащият deep link, докато се заредят листите */
var llHighlight = null;    /* {listId, key} — подчертаният палет в картата */
function llClearUrlHash(){
  try {
    if(window.history && window.history.replaceState){
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  } catch(e){}
}
function llDeepLinkBoot(hash){
  var h = (hash === undefined) ? (window.location.hash || '') : String(hash);
  var tag = llParseTag(h);
  if(!tag) return false;
  llClearUrlHash();
  showModule('loading');
  /* Склад и admin (18.11.2026, ll-nahodki т.8): етикетът е техен — връзката
     отваря прегледа на листа с подчертана единица, без червения екран.
     Дотогава складовият акаунт виждаше „ЗА <ОБЕКТ> — не е за вас". */
  if(llCanEdit()){
    llDeepLink = { listId: tag.listId, kind: tag.kind, no: tag.no, store: tag.store, wh: true };
    llDeepLinkWarehouse();
    return true;
  }
  /* Чужд обект — червеният екран веднага, без да чакаме данните: не е нужно да
     знаем нищо за листа, за да кажем „не е за вас". */
  if(!llCanReceive({ store_name: tag.store })){
    llForeignScreen(tag);
    return true;
  }
  llDeepLink = tag;
  /* Данните може вече да са заредени (showModule ги пуска, но обещанието е
     асинхронно) — llDeepLinkApply се вика и от края на зареждането. */
  llDeepLinkApply();
  return true;
}
function llForeignScreen(tag){
  llQrScanClose();
  var old = document.getElementById('ll-foreign-modal');
  if(old && old.parentNode) old.parentNode.removeChild(old);
  var m = document.createElement('div');
  m.id = 'll-foreign-modal';
  m.setAttribute('data-scan-result', 'foreign');
  m.style.cssText = 'position:fixed;inset:0;z-index:500;background:#dc2626;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;';
  m.innerHTML = '<div style="font-size:34px;font-weight:800;line-height:1.15;">ЗА '+esc(String(tag.store).toUpperCase())+'</div>'+
    '<div style="font-size:20px;margin-top:10px;font-weight:600;">не е за вас</div>'+
    '<button onclick="llForeignDismiss()" style="margin-top:26px;border:2px solid #fff;background:transparent;color:#fff;border-radius:10px;padding:12px 30px;font-size:18px;font-weight:700;cursor:pointer;">Разбрах</button>';
  document.body.appendChild(m);
  llBeep(false);
  try { if(navigator.vibrate) navigator.vibrate([300, 120, 300, 120, 300]); } catch(e){}
}
function llForeignDismiss(){
  var m = document.getElementById('ll-foreign-modal');
  if(m && m.parentNode) m.parentNode.removeChild(m);
}
/* Вика се и от deep link-а, и от края на зареждането на картите: който дойде
   пръв с налични данни, върши работата. */
/* Складът / admin (т.8). Складовият акаунт вижда само своя склад — листите
   му идват от обичайното зареждане. admin / logistics първо научават склада
   на листа (една заявка) и го избират, иначе списъкът е празен. */
function llDeepLinkWarehouse(){
  var tag = llDeepLink;
  if(!tag || !tag.wh) return Promise.resolve(false);
  if(isLogisticsWarehouseUser()){
    tag.whName = currentUser.store_name;
    return Promise.resolve(llDeepLinkApply());
  }
  return sbGet('loading_lists','id=eq.'+encodeURIComponent(tag.listId)+'&select=id,warehouse').then(function(rows){
    if(llDeepLink !== tag) return false;
    var r = Array.isArray(rows) && rows[0];
    if(!r || LOGISTICS_WAREHOUSES.indexOf(r.warehouse) < 0){
      llDeepLink = null;
      toast('Листът от етикета не е намерен','#d97706');
      return false;
    }
    tag.whName = r.warehouse;
    if(llActiveWarehouse() === r.warehouse && llDeepLinkApply()) return true;
    llWarehouse = r.warehouse;
    loadLoadingLists();
    return true;
  });
}
/* final = зареждането на листите на склада е приключило: няма ли го листът и
   тогава, той не е на този склад — казва се, вместо да се чака безкрай. */
function llDeepLinkApply(final){
  if(!llDeepLink) return false;
  var tag = llDeepLink;
  if(tag.wh){
    var wl = llLists.find(function(x){ return String(x.id) === String(tag.listId); });
    if(!wl){
      if(final && tag.whName && llActiveWarehouse() === tag.whName){
        llDeepLink = null;
        toast('Листът от етикета не е на склад '+tag.whName,'#d97706');
      }
      return false;
    }
    llDeepLink = null;
    /* noHl — отваряне от картата в Трансфери: листът, без единица. */
    if(tag.noHl){ llHighlight = null; llOpenView(wl.id); return true; }
    llHighlight = { listId: wl.id, key: llTagKey(tag.kind, tag.no, tag.store) };
    llOpenView(wl.id);
    var wrap = document.getElementById('mod-loading');
    var hl = wrap ? wrap.querySelector('tr[data-ll-hl="1"]') : null;
    if(!hl) toast('Единицата я няма в листа','#d97706');
    else if(hl.scrollIntoView) hl.scrollIntoView({ block: 'center' });
    return true;
  }
  var l = llStoreLists.find(function(x){ return String(x.id) === String(tag.listId); });
  /* От Трансфери (noHl) се вика чак след зареждането — няма ли го листът,
     той не е на този обект. */
  if(!l && tag.noHl){ llDeepLink = null; toast('Товарният лист не е сред листите на обекта','#d97706'); return false; }
  if(!l) return false;   /* данните още не са дошли — ще се опита пак след зареждането */
  llDeepLink = null;
  llCollapsed[l.id] = false;
  if(tag.noHl){
    llHighlight = null;
    renderLoadingLists();
    var cardL = document.getElementById('ll-card-' + l.id);
    if(cardL && cardL.scrollIntoView) cardL.scrollIntoView({ block: 'start' });
    return true;
  }
  llHighlight = { listId: l.id, key: llTagKey(tag.kind, tag.no, tag.store) };
  renderLoadingLists();
  var card = document.getElementById('ll-card-' + l.id);
  var head = card ? card.querySelector('tr[data-ll-hl="1"]') : null;
  if(!head){
    toast('Палетът го няма в листа','#d97706');
    return true;
  }
  /* Бутонът: на заглавния ред (няколко документа), иначе на първия ред под него. */
  var b = head.querySelector('button[data-k]'), tr = head;
  while(!b && tr.nextElementSibling && !tr.nextElementSibling.hasAttribute('data-pallet-group')){
    tr = tr.nextElementSibling;
    b = tr.querySelector('button[onclick^="llMarkReceived"]');
  }
  if(b && b.focus) b.focus();
  if(head.scrollIntoView) head.scrollIntoView({ block: 'center' });
  return true;
}

/* ═══ ЧАКАЩИ ОТ ТРАНСФЕРИ (18.12.2026, сесия ll-chakashti-transferi) ═══════
   Решение на Тенчо 18.12.2026: товарният лист е мястото на склада. Товар от
   Трансфери, разтоварен в логистичния склад и чакащ прехвърляне, се вижда в
   редактора на черновата и се добавя като обикновен ред на листа
   (loading_list_items.transfer_cargo_id; уникален — веднъж в един лист).

   · „Чакащ" е СЪЩИЯТ предикат като „⏳ Чакащи прехвърляне" в Трансфери —
     tfCargoReshipFor() от transfers.js. Той се зарежда СЛЕД този файл, но
     се вика чак при клик / зареждане, тоест винаги е налице; без него
     блокът казва, че не може да провери, вместо да покаже грешен списък.
   · Видът: pallet / roll / bulk 1:1, carton → bulk (loading_list_items.kind
     няма carton).
   · При изпращане на листа: ЕДИН транспорт на лист (transfers.loading_list_id)
     — камион без рег. номер (решение 18.12), тръгнал в sent_at, и по
     товар-наследник за всеки ред (prev_cargo_id, оставащите точки се пазят,
     loading_item_id = редът). Провал → червен toast + банер с
     „🔁 Продължи в Трансфери" в прегледа; повторението е безопасно (пропуска
     вече продължените, преизползва транспорта на листа).
   · Обектът отмята реда → отметка в Трансфери върху наследника („Получен",
     или „Разтоварен", ако обектът е пак точка на прехвърляне); „Неполучено"
     → „Проблем" (Липсва) с текста; отмяна на „Неполучено" → „Решен" (решение
     18.12 — anon няма DELETE върху transfer_cargo_events). Провал → червен
     toast + маркер на реда (llTrfRowFail), не тихо. */
var llTrf = { wh: '', state: 'idle', items: [], error: '' };
var llTrfChain = {};    /* listId -> {state:'sending'|'ok'|'failed'|'missing'|'checking', msg} */
var llTrfRowFail = {};  /* id на ред от листа -> текст на провала към Трансфери */
var LL_TRF_CHUNK = 50;  /* id-та в един in.(…) — дълъг URL дава 400 (виж sbGetOk) */

function llTrfUniq(a){ return (a || []).filter(function(x, i){ return x && a.indexOf(x) === i; }); }
/* sbGetOk на парчета по LL_TRF_CHUNK id-та; паднало парче → {ok:false}. */
function llTrfGetIn(table, col, ids, extra){
  ids = llTrfUniq(ids);
  if(!ids.length) return Promise.resolve({ ok: true, rows: [] });
  var parts = [];
  for(var i = 0; i < ids.length; i += LL_TRF_CHUNK) parts.push(ids.slice(i, i + LL_TRF_CHUNK));
  /* Всяка порция — на страници (sbGetAll): отметките минаха 1000 реда
     (22.12.2026). sbGetAll иска ред с уникален tiebreaker → id, ако
     извикващият не е дал order. Прекъснато четене → {ok:false}. */
  var q0 = extra ? '&' + extra : '';
  if(q0.indexOf('order=') < 0) q0 += '&order=id.asc';
  return Promise.all(parts.map(function(p){
    return sbGetAll(table, col + '=in.(' + p.join(',') + ')' + q0).then(function(rows){
      return rows.partial ? { ok: false, error: 'непълно четене на ' + table } : { ok: true, rows: rows };
    });
  })).then(function(rs){
    var bad = rs.filter(function(r){ return !r || !r.ok; })[0];
    if(bad) return bad;
    return { ok: true, rows: rs.reduce(function(a, r){ return a.concat(r.rows); }, []) };
  });
}
function llTrfKind(k){ return (k === 'pallet' || k === 'roll' || k === 'bulk') ? k : 'bulk'; }
/* Следващият обект: първата ОСТАВАЩА точка (след склада) или получателят. */
function llTrfNextStore(c){
  var p = (c && c.transfer_points) || [];
  return p[1] || (c && c.recipient_store) || '';
}
function llTrfKindWord(k){ return typeof tfKindLabel === 'function' ? tfKindLabel(k) : (k || ''); }
function llTrfComment(t, c){
  return ['Трансфер ' + ((t && t.transfer_num) || '—'),
          llTrfKindWord(c.kind) + ' ×' + (parseInt(c.qty, 10) || 1),
          String(c.note || '').trim()].filter(Boolean).join(' · ');
}
function llTrfInDraft(cid){
  return !!llDraft && (llDraft.units || []).some(function(u){
    return String(u.transfer_cargo_id || '') === String(cid) ||
      (u.trfTop || []).some(function(t){ return String(t.cid) === String(cid); });
  });
}

/* ── Товар ВЪРХУ единица (18.12.2026, сесия ll-trf-varhu-palet) ──
   Сигнал от склада и решение на Тенчо 18.12: кашон / насип от Трансфери се
   слага върху вече създадена номерирана единица (палет / извънгабаритен /
   руло) за същия обект — НОВ РЕД на единицата (нейните вид / № / обект,
   своя стокова и коментар „Трансфер <№> · <вид> ×<брой> · <бележка>",
   transfer_cargo_id на реда). Нов номер не се раздава. Насипът не е цел —
   той не се групира по редове (llPalletGroups), решение 18.12. Палет и руло
   от Трансфери — отделна единица, както досега.
   Различаване при зареждане (схема няма) — по ВИДА НА ТОВАРА в коментара на
   реда, не по позиция и не по сравнение с коментара на единицата: в
   номерирана единица ред с transfer_cargo_id и коментар „Трансфер <№> ·
   Кашон|Насип ×<брой>…" е „върху". Собственият товар на номерирана единица
   от Трансфери е винаги палет или руло (т.1; кашон / насип като отделно
   място стават насип — неномериран, сам за себе си), тоест коментарът му е
   „… · Палет|Руло ×…". Първата версия (първият ред по position е на
   единицата, „върху" = друг коментар) грешеше в два случая (проверка
   18.12): складов коментар, съвпаднал с този на товара, и единица, чийто
   собствен ред е изчезнал — и в двата кашонът тихо ставаше „собствен"
   товар (заключване, коментар). Коментарът на реда отгоре не се редактира
   никъде (редакторът показва само етикета, прегледът — само текста). */
function llTrfTopComment(c){
  var p = String(c || '').split(' · ');
  return /^Трансфер /.test(p[0] || '') && /^(Кашон|Насип|carton|bulk) ×\d+$/.test(p[1] || '');
}
function llTrfTopRows(groupRows){
  var rs = (groupRows || []).slice().sort(llByPosition);
  if(!rs[0] || !llIsHeaded(rs[0])) return [];
  return rs.filter(function(r){ return !!r.transfer_cargo_id && llTrfTopComment(r.warehouse_comment); });
}
/* „+ Трансфер <№> · <вид> ×<брой>" — от коментара на реда (той се пише от
   llTrfComment, бележката е след второто „ · "). */
function llTrfTopText(comment){
  return '+ ' + String(comment || '').split(' · ').slice(0, 2).join(' · ');
}
/* id на ред → текстът „+ Трансфер …" за всички редове върху единици. */
function llTrfTopMap(items){
  var m = {};
  llPalletGroups(items || []).forEach(function(g){
    llTrfTopRows(g.rows).forEach(function(r){ m[String(r.id)] = llTrfTopText(r.warehouse_comment); });
  });
  return m;
}
/* „2 документа · + 1 от Трансфери" — редът отгоре не е документ на палета. */
function llTrfDocCountText(rows){
  var t = llTrfTopRows(rows).length, d = (rows || []).length - t;
  return (d === 0 ? 'без документ' : (d === 1 ? '1 документ' : d + ' документа')) + (t ? ' · + ' + t + ' от Трансфери' : '');
}
function llTrfTopHtml(map, it){
  var t = it && map[String(it.id)];
  return t ? '<div data-ll-trf-top="1" style="font-size:11px;font-weight:700;color:#92400e;white-space:nowrap;">'+esc(t)+'</div>' : '';
}
/* Единиците в черновата, върху които може да легне товар за store. */
function llTrfTargets(store){
  var out = [];
  (llDraft ? llDraft.units : []).forEach(function(u, i){
    if(String(u.store_name || '') === String(store) && llIsNumbered(u.kind) && u.pallet_no != null && u.pallet_no !== '') out.push(i);
  });
  return out;
}
function llTrfTargetLabel(u){
  var m = llNextPalletNo(llDraft.units, u.store_name, u.kind, null) - 1;
  return llCap(LL_KIND_WORD[u.kind] || u.kind) + ' ' + u.pallet_no + ' от ' + Math.max(m, Number(u.pallet_no) || 0) +
    ' · ' + (u.store_name || '—') + ' · ' + ((u.docs || []).length ? u.docs.join(', ') : 'без стокова');
}
var llTrfPick = null;   /* id на товара, за който е отворен изборът „Върху …" */
function llTrfPickHtml(x){
  var store = llTrfNextStore(x.c);
  var tg = llTrfTargets(store);
  var btn = 'border-radius:5px;padding:3px 10px;font-size:11.5px;font-weight:600;cursor:pointer;margin:0 6px 4px 0;';
  var h = '<tr data-ll-trf-pick="'+escAttr(x.c.id)+'"><td colspan="5" style="padding:6px 6px 8px 18px;background:#fef3c7;">'+
    '<div style="font-size:11.5px;font-weight:700;color:#92400e;margin-bottom:5px;">Къде да легне '+esc(llTrfKindWord(x.c.kind))+' ×'+(parseInt(x.c.qty, 10) || 1)+'?</div>';
  if(!tg.length){
    h += '<div data-ll-trf-pick-none="1" style="font-size:11.5px;color:#92400e;margin-bottom:5px;">В черновата няма палет, извънгабаритен или руло за '+esc(store)+
      ' — товарът може да тръгне само на отделно място (насипът не събира товари).</div>';
  }
  tg.forEach(function(i){
    h += '<button data-c="'+escAttr(x.c.id)+'" data-i="'+i+'" data-ll-trf-on="'+i+'" onclick="llTrfPlace(this.dataset.c,+this.dataset.i)" style="border:1px solid #fcd34d;background:#fff;color:#92400e;'+btn+'">⬆ Върху '+esc(llTrfTargetLabel(llDraft.units[i]))+'</button>';
  });
  h += '<button data-c="'+escAttr(x.c.id)+'" data-ll-trf-sep="1" onclick="llTrfPlace(this.dataset.c,-1)" style="border:1px solid #cbd5e1;background:#fff;color:#334155;'+btn+'">📦 Отделно място</button>'+
    '<button onclick="llTrfPickClose()" style="border:none;background:none;color:#64748b;'+btn+'">Откажи</button>';
  return h + '</td></tr>';
}
function llTrfPickClose(){ llTrfPick = null; renderLoadingLists(); }
/* Редактор: товарите върху единицата, всеки с „✕ Махни". */
function llTrfTopEditHtml(u, i){
  return (u.trfTop || []).map(function(t, k){
    return '<div data-ll-trf-top="1" style="display:flex;align-items:center;gap:6px;font-size:11px;font-weight:700;color:#92400e;margin-bottom:2px;">'+
      '<span>'+esc(llTrfTopText(t.comment))+(t.doc ? ' · стокова '+esc(t.doc) : '')+'</span>'+
      '<button data-i="'+i+'" data-k="'+k+'" data-ll-trf-top-rm="1" onclick="llTrfTopRemove(+this.dataset.i,+this.dataset.k)" title="Махни товара от единицата — единицата остава" style="border:1px solid #fecaca;background:#fff;color:#dc2626;border-radius:4px;padding:0 6px;font-size:10.5px;cursor:pointer;">✕ Махни</button></div>';
  }).join('');
}
/* „Махни" — само редът на товара; единицата и номерацията остават. */
function llTrfTopRemove(i, k){
  var u = llDraft && llDraft.units[i];
  if(!u || !(u.trfTop || [])[k]) return;
  var t = u.trfTop.splice(k, 1)[0];
  if(t.rowId){ u._trfDel = u._trfDel || []; u._trfDel.push(t.rowId); }
  renderLoadingLists();
  toast('Махнат от единицата: ' + llTrfTopText(t.comment).replace(/^\+ /, ''));
}

/* Чакащите в склада wh: разтоварени там, без наследник; taken — редът от
   товарен лист, в който вече са (ако има). */
function llTrfLoad(wh){
  llTrf = { wh: wh || '', state: 'loading', items: [], error: '' };
  llTrfPick = null;
  if(!wh){ llTrf.state = 'ok'; return Promise.resolve(); }
  if(typeof tfCargoReshipFor !== 'function'){
    llTrf.state = 'error'; llTrf.error = 'модулът Трансфери не е зареден';
    return Promise.resolve();
  }
  var mine = llTrf;
  var fail = function(r){ throw new Error((r && r.error) || 'грешка при зареждане'); };
  /* Самостоятелен филтър (col=cs.{…}), не tfArrCs — той е за вътрешността на or=(…). */
  var cs = 'transfer_points=cs.' + encodeURIComponent('{"' + String(wh).replace(/"/g, '\\"') + '"}');
  return sbGetAll('transfer_cargo', cs + '&order=created_at.asc,id.asc').then(function(rows){
    var r = rows.partial ? { ok: false, error: 'непълно четене на товарите' } : { ok: true, rows: rows };
    if(!r.ok) fail(r);
    var cargo = r.rows.filter(function(c){ return c && (c.transfer_points || [])[0] === wh; });
    if(!cargo.length) return [];
    var cids = cargo.map(function(c){ return c.id; });
    return Promise.all([
      llTrfGetIn('transfers', 'id', cargo.map(function(c){ return c.transfer_id; }), 'select=id,transfer_num,from_store,mode'),
      llTrfGetIn('transfer_cargo_events', 'cargo_id', cids, 'order=created_at.asc,id.asc'),
      llTrfGetIn('transfer_cargo', 'prev_cargo_id', cids, 'select=id,prev_cargo_id'),
      llTrfGetIn('loading_list_items', 'transfer_cargo_id', cids, 'select=id,list_id,transfer_cargo_id')
    ]).then(function(x){
      x.forEach(function(rr){ if(!rr.ok) fail(rr); });
      var tById = {}, succ = {}, taken = {};
      x[0].rows.forEach(function(t){ tById[t.id] = t; });
      x[2].rows.forEach(function(s){ if(s.prev_cargo_id) succ[s.prev_cargo_id] = 1; });
      x[3].rows.forEach(function(it){ if(it.transfer_cargo_id) taken[it.transfer_cargo_id] = it; });
      var out = [];
      cargo.forEach(function(c){
        var ev = tfCargoReshipFor(c, x[1].rows, [wh], !!succ[c.id]);
        if(ev) out.push({ c: c, t: tById[c.transfer_id] || null, ev: ev, taken: taken[c.id] || null });
      });
      return out;
    });
  }).then(function(items){
    if(llTrf !== mine) return;
    llTrf.items = items || []; llTrf.state = 'ok';
  }).catch(function(e){
    if(llTrf !== mine) return;
    llTrf.state = 'error'; llTrf.error = String((e && e.message) || e);
    console.error('llTrfLoad', e);
  });
}
/* Свободен ли е товарът за ТОЗИ лист: не е в черновата и не е в друг лист. */
function llTrfFree(x){
  if(llTrfInDraft(x.c.id)) return false;
  return !x.taken || String(x.taken.list_id) === String(llCurrentId);
}
function llTrfBlockHtml(){
  if(!llCanEdit() || !llDraft) return '';
  var free = (llTrf.items || []).filter(llTrfFree);
  var other = (llTrf.items || []).filter(function(x){ return !llTrfInDraft(x.c.id) && !llTrfFree(x); });
  var h = '<div id="ll-trf-block" style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px;margin-bottom:12px;">'+
    '<div style="font-size:13px;font-weight:700;color:#92400e;margin-bottom:8px;">⏳ Чакат в склада от Трансфери ('+
      (llTrf.state === 'ok' ? free.length : '…')+')</div>';
  if(llTrf.state === 'loading' || llTrf.state === 'idle'){
    h += '<div style="font-size:12px;color:#92400e;">⏳ Зареждане…</div>';
  } else if(llTrf.state === 'error'){
    h += '<div data-ll-trf-error="1" style="font-size:12px;color:#dc2626;font-weight:600;">⚠️ Чакащите от Трансфери не се заредиха: '+esc(llTrf.error)+'</div>';
  } else if(!free.length && !other.length){
    h += '<div data-ll-trf-empty="1" style="font-size:12px;color:#92400e;">Няма чакащи товари от Трансфери в '+esc(llTrf.wh)+'.</div>';
  } else {
    h += '<table style="width:100%;border-collapse:collapse;font-size:12px;"><tr style="color:#92400e;text-align:left;">'+
      '<th style="padding:3px 6px;">Трансфер</th><th style="padding:3px 6px;">Вид</th><th style="padding:3px 6px;">Следващ обект</th>'+
      '<th style="padding:3px 6px;">Бележка</th><th style="padding:3px 6px;"></th></tr>';
    free.concat(other).forEach(function(x){
      var ok = llTrfFree(x);
      h += '<tr data-ll-trf="'+escAttr(x.c.id)+'" style="border-top:1px solid #fde68a;'+(ok?'':'color:#94a3b8;')+'">'+
        '<td style="padding:3px 6px;white-space:nowrap;font-weight:600;">'+esc((x.t && x.t.transfer_num) || '—')+' #'+esc(x.c.position || '?')+'</td>'+
        '<td style="padding:3px 6px;white-space:nowrap;">'+esc(llTrfKindWord(x.c.kind))+' ×'+(parseInt(x.c.qty, 10) || 1)+'</td>'+
        '<td style="padding:3px 6px;">'+esc(llTrfNextStore(x.c) || '—')+'</td>'+
        '<td style="padding:3px 6px;">'+(x.c.note ? esc(x.c.note) : '<span style="color:#cbd5e1;">—</span>')+'</td>'+
        '<td style="padding:3px 6px;white-space:nowrap;">'+(ok
          ? '<button data-c="'+escAttr(x.c.id)+'" onclick="llTrfAdd(this.dataset.c)" style="border:1px solid #fcd34d;background:#fff;color:#92400e;border-radius:5px;padding:2px 9px;font-size:11.5px;font-weight:600;cursor:pointer;">➕ Добави в листа</button>'
          : '<span data-ll-trf-other="1">вече в друг товарен лист</span>')+'</td></tr>';
      if(ok && llTrfPick != null && String(llTrfPick) === String(x.c.id)) h += llTrfPickHtml(x);
    });
    h += '</table>';
  }
  return h + '</div>';
}
function llTrfAdd(cid){
  if(!llDraft || !llCanEdit()) return;
  var x = (llTrf.items || []).filter(function(it){ return String(it.c.id) === String(cid); })[0];
  if(!x){ toast('Товарът вече не чака в склада — опресни','#dc2626'); return; }
  if(llTrfInDraft(cid)){ toast('Товарът вече е в листа','#d97706'); return; }
  if(!llTrfFree(x)){ toast('Товарът вече е в друг товарен лист','#dc2626'); return; }
  var store = llTrfNextStore(x.c);
  if(!store || store === llActiveWarehouse()){ toast('Товарът няма следващ обект — редът не е добавен','#dc2626'); return; }
  /* Кашон / насип — избор „Върху …" / „Отделно място"; палет и руло —
     отделна единица без избор (решение 18.12). */
  if(x.c.kind === 'carton' || x.c.kind === 'bulk'){
    llTrfPick = x.c.id;
    renderLoadingLists();
    return;
  }
  llTrfAddSeparate(x, store);
}
function llTrfAddSeparate(x, store){
  var u = null;
  for(var i = 0; i < llDraft.units.length; i++){ if(llFreeSlot(llDraft.units[i])){ u = llDraft.units[i]; break; } }
  if(!u){ u = llBlankUnit(); llDraft.units.push(u); }
  u.kind = llTrfKind(x.c.kind);
  u.store_name = store;
  u.docs = x.c.goods_doc ? [String(x.c.goods_doc).trim()] : [];
  u.warehouse_comment = llTrfComment(x.t, x.c);
  u.transfer_cargo_id = x.c.id;
  llAssignPalletNo(u);
  llTrfPick = null;
  renderLoadingLists();
  toast('Добавен: ' + ((x.t && x.t.transfer_num) || 'трансфер') + ' → ' + store);
}
/* Изборът: idx < 0 → „Отделно място"; иначе върху llDraft.units[idx]. */
function llTrfPlace(cid, idx){
  if(!llDraft || !llCanEdit()) return;
  var x = (llTrf.items || []).filter(function(it){ return String(it.c.id) === String(cid); })[0];
  if(!x){ toast('Товарът вече не чака в склада — опресни','#dc2626'); return; }
  if(llTrfInDraft(cid)){ llTrfPick = null; toast('Товарът вече е в листа','#d97706'); renderLoadingLists(); return; }
  if(!llTrfFree(x)){ toast('Товарът вече е в друг товарен лист','#dc2626'); return; }
  var store = llTrfNextStore(x.c);
  if(!store || store === llActiveWarehouse()){ toast('Товарът няма следващ обект — редът не е добавен','#dc2626'); return; }
  if(idx < 0) return llTrfAddSeparate(x, store);
  var u = llDraft.units[idx];
  if(!u || llTrfTargets(store).indexOf(idx) < 0){ toast('Единицата вече не е за ' + store + ' — избери пак','#dc2626'); renderLoadingLists(); return; }
  u.trfTop = u.trfTop || [];
  u.trfTop.push({ cid: x.c.id, rowId: null, doc: x.c.goods_doc ? String(x.c.goods_doc).trim() : null,
                  comment: llTrfComment(x.t, x.c) });
  llTrfPick = null;
  renderLoadingLists();
  toast('Върху ' + llTrfTargetLabel(u).split(' · ')[0] + ' · ' + store + ': ' + ((x.t && x.t.transfer_num) || 'трансфер'));
}
/* Значката в реда на редактора. */
function llTrfUnitBadge(u){
  if(u && u.transfer_cargo_id)
    return '<div data-ll-trf-unit="1" style="font-size:10.5px;font-weight:700;color:#92400e;margin-bottom:2px;">🔁 от Трансфери — обектът и видът са заключени</div>';
  if(u && (u.trfTop || []).length)
    return '<div data-ll-trf-unit-top="1" style="font-size:10.5px;font-weight:700;color:#92400e;margin-bottom:2px;">🔁 товар от Трансфери отгоре — обектът е заключен</div>';
  return '';
}

/* ── Изпращане → продължение на веригата ── */
function llTrfLocalHM(iso){
  var d = new Date(iso);
  if(isNaN(d.getTime())) return null;
  var p = function(n){ return String(n).padStart(2, '0'); };
  return p(d.getHours()) + ':' + p(d.getMinutes());
}
function llTrfSuccRow(c, row, transferId, position){
  return {
    transfer_id: transferId, position: position,
    kind: c.kind, qty: parseInt(c.qty, 10) || 1,
    recipient_store: c.recipient_store,
    transfer_points: (c.transfer_points || []).slice(1),
    note: c.note || null,
    client_order_ids: (c.client_order_ids || []).slice(),
    transport_order_ids: (c.transport_order_ids || []).slice(),
    claim_numbers: (c.claim_numbers || []).slice(),
    goods_doc: c.goods_doc || null,
    loading_item_id: row.id || null,
    prev_cargo_id: c.id
  };
}
/* list: {id, warehouse, list_date, executed_by, sent_at}; rows — редовете на
   листа. Безопасно при повторение. Връща Promise<{ok, n, msg}>. */
function llTrfContinue(list, rows){
  var tr = (rows || []).filter(function(r){ return r && r.transfer_cargo_id; }).sort(llByPosition);
  if(!list || !tr.length) return Promise.resolve({ ok: true, n: 0 });
  var lid = String(list.id);
  llTrfChain[lid] = { state: 'sending' };
  var ids = tr.map(function(r){ return r.transfer_cargo_id; });
  var err = function(r, what){ throw new Error(what + ': ' + ((r && (r.error && (r.error.message || r.error))) || (r && sbErrMsg ? sbErrMsg(r) : 'грешка'))); };
  var tnum = '';
  return Promise.all([
    llTrfGetIn('transfer_cargo', 'id', ids),
    llTrfGetIn('transfer_cargo', 'prev_cargo_id', ids, 'select=id,prev_cargo_id,transfer_id'),
    sbGetOk('transfers', 'loading_list_id=eq.' + encodeURIComponent(list.id)),
    llTrfGetIn('transfer_cargo_events', 'cargo_id', ids, 'event=eq.received&select=id,cargo_id,event,store_name,unit,created_at&order=id.asc')
  ]).then(function(r){
    if(!r[0].ok) err(r[0], 'товарите'); if(!r[1].ok) err(r[1], 'наследниците'); if(!r[2].ok) err(r[2], 'транспортът');
    if(!r[3].ok) err(r[3], 'отметките');
    var prev = {}, succ = {};
    r[0].rows.forEach(function(c){ prev[c.id] = c; });
    r[1].rows.forEach(function(s){ succ[s.prev_cargo_id] = s; });
    /* Товар, прехвърлен в Трансфери по ДРУГ транспорт, докато листът е бил
       чернова (Трансфери не знае за черновите) — казва се на глас. */
    var own = r[2].rows[0] ? r[2].rows[0].id : null;
    var clash = tr.filter(function(row){ var s = succ[row.transfer_cargo_id]; return s && s.transfer_id !== own; });
    if(clash.length) toast('⚠️ ' + clash.length + (clash.length === 1 ? ' ред от листа вече е прехвърлен' : ' реда от листа вече са прехвърлени') +
      ' в Трансфери с друг транспорт — провери ги (обект: ' + llTrfUniq(clash.map(function(x){ return x.store_name; })).join(', ') + ')', '#dc2626');
    /* Получен направо при крайния получател (Трансфери, 22.12.2026), докато
       листът е бил чернова — не се продължава; казва се на глас. */
    var direct = {};
    r[0].rows.forEach(function(c){ if(typeof tfCargoReceivedDirect === 'function' && tfCargoReceivedDirect(c, r[3].rows)) direct[c.id] = 1; });
    var dRows = tr.filter(function(row){ return direct[row.transfer_cargo_id] && !succ[row.transfer_cargo_id]; });
    if(dRows.length) toast('⚠️ ' + dRows.length + (dRows.length === 1 ? ' ред от листа вече е получен' : ' реда от листа вече са получени') +
      ' направо от обекта в Трансфери — не са продължени (обект: ' + llTrfUniq(dRows.map(function(x){ return x.store_name; })).join(', ') + ')', '#dc2626');
    var todo = tr.filter(function(row){ return prev[row.transfer_cargo_id] && !succ[row.transfer_cargo_id] && !direct[row.transfer_cargo_id]; });
    if(!todo.length) return 0;
    var route = llTrfUniq(tr.filter(function(row){ return prev[row.transfer_cargo_id]; })
      .map(function(row){ return llTrfNextStore(prev[row.transfer_cargo_id]); }));
    var by = llActor() || null;
    var sentAt = list.sent_at || new Date().toISOString();
    var listDate = list.list_date || toLocalISO(new Date(sentAt));
    var tP = r[2].rows[0] ? Promise.resolve(r[2].rows[0]) : sbPostReturn('transfers', {
      from_store: list.warehouse, mode: 'truck',
      depart_date: listDate, depart_time: llTrfLocalHM(sentAt),
      driver: list.executed_by || null, plate_no: null,
      stops: route.slice(0, -1), end_store: route[route.length - 1],
      courier_company: null, waybill_no: null,
      status: 'sent', departed_at: sentAt, departed_by: by,
      note: 'По товарен лист ' + fmtDate(listDate),
      created_by: by, loading_list_id: list.id
    }).then(function(res){
      if(!res || !res.ok || !res.row || !res.row.id) err(res, 'транспортът не е създаден');
      return res.row;
    });
    return tP.then(function(t){
      tnum = t.transfer_num || '';
      return sbGetOk('transfer_cargo', 'transfer_id=eq.' + t.id + '&select=position').then(function(pr){
        if(!pr.ok) err(pr, 'позициите');
        var max = pr.rows.reduce(function(m, x){ return Math.max(m, parseInt(x.position, 10) || 0); }, 0);
        var body = todo.map(function(row, i){ return llTrfSuccRow(prev[row.transfer_cargo_id], row, t.id, max + i + 1); });
        return sbPost('transfer_cargo', body).then(function(res){
          if(!res || !res.ok) err(res, 'товарите не са продължени');
          return todo.length;
        });
      });
    });
  }).then(function(n){
    llTrfChain[lid] = { state: 'ok', n: n, num: tnum };
    if(n) toast('🔁 ' + n + (n === 1 ? ' товар продължава' : ' товара продължават') + ' в Трансфери' + (tnum ? ' · ' + tnum : ''));
    if(llView === 'view' && String(llCurrentId) === lid) renderLoadingLists();
    return { ok: true, n: n };
  }).catch(function(e){
    var msg = String((e && e.message) || e);
    llTrfChain[lid] = { state: 'failed', msg: msg };
    console.error('llTrfContinue', e);
    toast('Листът е изпратен, но товарите от Трансфери НЕ са продължени (' + msg + ') — „🔁 Продължи в Трансфери" в прегледа', '#dc2626');
    if(llView === 'view' && String(llCurrentId) === lid) renderLoadingLists();
    return { ok: false, msg: msg };
  });
}
/* Прегледът на изпратен лист проверява веднъж от базата дали веригата е
   продължена — провал отпреди презареждане не остава скрит. */
function llTrfCheck(l){
  var lid = String(l.id);
  var tr = llItemsOf(l.id).filter(function(r){ return r.transfer_cargo_id; });
  if(!tr.length || llTrfChain[lid]) return;
  llTrfChain[lid] = { state: 'checking' };
  llTrfGetIn('transfer_cargo', 'prev_cargo_id', tr.map(function(r){ return r.transfer_cargo_id; }), 'select=id,prev_cargo_id').then(function(r){
    if(!r.ok){ delete llTrfChain[lid]; return; }
    var have = {};
    r.rows.forEach(function(s){ have[s.prev_cargo_id] = 1; });
    var miss = tr.filter(function(x){ return !have[x.transfer_cargo_id]; }).length;
    llTrfChain[lid] = miss ? { state: 'missing', msg: miss + (miss === 1 ? ' товар не е продължен' : ' товара не са продължени') + ' в Трансфери' } : { state: 'ok' };
    if(miss && llView === 'view' && String(llCurrentId) === lid) renderLoadingLists();
  });
}
function llTrfChainHtml(l){
  if(!l || l.status === 'draft') return '';
  if(!llItemsOf(l.id).some(function(r){ return r.transfer_cargo_id; })) return '';
  llTrfCheck(l);
  var s = llTrfChain[String(l.id)];
  if(!s || (s.state !== 'failed' && s.state !== 'missing')) return '';
  return '<div data-ll-trf-chain="'+s.state+'" style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:8px;padding:9px 12px;margin-bottom:12px;font-size:13px;font-weight:600;">'+
    '⚠️ Товарите от Трансфери в този лист не са продължени в Трансфери'+(s.msg ? ' — '+esc(s.msg) : '')+'.'+
    (llCanEdit() ? ' <button data-id="'+escAttr(l.id)+'" onclick="llTrfRetry(this.dataset.id)" style="border:1px solid #fecaca;background:#fff;color:#b91c1c;border-radius:6px;padding:3px 10px;font-size:12px;font-weight:600;cursor:pointer;">🔁 Продължи в Трансфери</button>' : '')+
    '</div>';
}
function llTrfRetry(id){
  if(!llCanEdit()) return;
  var l = llLists.find(function(x){ return String(x.id) === String(id); });
  if(!l || l.status === 'draft') return;
  return llTrfContinue(l, llItemsOf(l.id));
}

/* ── Отметките на обекта → Трансфери ── */
function llTrfFailHtml(it){
  var m = it && llTrfRowFail[it.id];
  return m ? '<div data-ll-trf-fail="1" style="margin-top:3px;font-size:10.5px;color:#dc2626;font-weight:600;">⚠️ Трансфери НЕ е обновен: '+esc(m)+'</div>' : '';
}
/* kind: 'received' | 'missing' | 'unmissing'. Вика се СЛЕД записания ред в
   листа; провалът тук не връща отметката в листа назад. */
function llTrfOnStoreMark(items, kind, text){
  var rows = (items || []).filter(function(it){ return it && it.transfer_cargo_id; });
  if(!rows.length || typeof tfCargoTarget !== 'function') return Promise.resolve();
  return Promise.all(rows.map(function(it){ return llTrfMarkOne(it, kind, text); })).then(function(res){
    var bad = res.filter(function(x){ return x !== true; });
    if(bad.length){
      toast('⚠️ Отметката е в листа, но Трансфери НЕ е обновен: ' + bad[0], '#dc2626');
      renderLoadingLists();
    }
  });
}
function llTrfMarkOne(it, kind, text){
  var by = llActor() || null, store = it.store_name;
  var fail = function(m){ llTrfRowFail[it.id] = m; return m; };
  return sbGetOk('transfer_cargo', 'prev_cargo_id=eq.' + encodeURIComponent(it.transfer_cargo_id)).then(function(r){
    if(!r.ok) return fail('наследникът не се зареди (' + r.error + ')');
    var c = r.rows[0];
    if(!c) return fail('товарът още не е продължен в Трансфери');
    return sbGetOk('transfer_cargo_events', 'transfer_id=eq.' + c.transfer_id + '&order=created_at.asc').then(function(er){
      if(!er.ok) return fail('отметките не се заредиха (' + er.error + ')');
      var evs = er.rows, tg = tfCargoTarget(c), body;
      var base = { cargo_id: c.id, transfer_id: c.transfer_id, store_name: store, problem_kind: null,
                   comment: null, photos: [], waybill_no: null, resolves_id: null, created_by: by, unit: null };
      if(kind === 'received'){
        if(tg.store !== store) return fail('товарът в Трансфери е за ' + tg.store + ', не за ' + store);
        var left = tfUnitsState(c, evs, tg.event, tg.store).left;
        body = left.map(function(u){ return Object.assign({}, base, { event: tg.event, unit: u, comment: 'От товарния лист' }); });
      } else if(kind === 'missing'){
        body = [Object.assign({}, base, { event: 'problem', problem_kind: 'missing', comment: String(text || '').trim() || 'Неполучено по товарния лист' })];
      } else {
        body = tfOpenProblems(c, evs).filter(function(e){ return e.store_name === store; }).map(function(e){
          return Object.assign({}, base, { event: 'resolved', resolves_id: e.id, comment: 'Отменено в товарния лист — липсата е отменена от обекта' });
        });
      }
      if(!body.length){ delete llTrfRowFail[it.id]; return true; }
      return sbPost('transfer_cargo_events', body).then(function(res){
        if(!res || !res.ok) return fail('отметката не е записана (' + sbErrMsg(res) + ')');
        delete llTrfRowFail[it.id];
        return llTrfSyncStatus(c.transfer_id, evs.concat(body)).then(function(ok){
          return ok === true ? true : fail(ok);
        });
      });
    });
  });
}
/* Статусът на транспорта — като tfSyncStatus, но от прочетени от базата данни. */
function llTrfSyncStatus(tid, evs){
  return Promise.all([
    sbGetOk('transfers', 'id=eq.' + tid + '&select=id,status,departed_at'),
    sbGetOk('transfer_cargo', 'transfer_id=eq.' + tid)
  ]).then(function(r){
    if(!r[0].ok || !r[1].ok || !r[0].rows[0]) return 'статусът на транспорта не се провери';
    var t = r[0].rows[0];
    var st = tfComputeStatus(t, r[1].rows, evs).status;
    if(st === t.status) return true;
    return sbPatch('transfers', 'id=eq.' + tid, { status: st }).then(function(res){
      return (res && res.ok) ? true : 'статусът на транспорта не е записан (' + sbErrMsg(res) + ')';
    });
  });
}

/* Отваряне на товарен лист отвън (картата в Трансфери). */
function llOpenListById(listId){
  if(!listId) return;
  llDeepLink = { listId: String(listId), noHl: true, wh: llCanEdit() };
  showModule('loading');
  if(llCanEdit()) llDeepLinkWarehouse();
}
