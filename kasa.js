/* kasa.js — Касов модул
   ПОС отчети + Главна каса
   Всички изчисления съответстват точно на Excel файла */

var kasaReports = [];
var kasaGlavna  = null;
var kasaEditId  = null;
var kasaView    = 'pos'; /* 'pos' | 'glavna' | 'zoborot' | 'storno' | 'oborot' */

/* ─── ДЕНОМИНАЦИИ ───────────────────────────────────────────── */
var BILLS = [500,200,100,50,20,10,5,2,1];
var COINS = [0.5,0.2,0.1,0.05,0.02,0.01];
var ALL_DENOM = BILLS.concat(COINS);

var DENOM_KEY = {};
[500,200,100,50,20,10,5,2,1].forEach(function(v){ DENOM_KEY[v]='bills_'+v; });
DENOM_KEY[0.5]='coins_50'; DENOM_KEY[0.2]='coins_20'; DENOM_KEY[0.1]='coins_10';
DENOM_KEY[0.05]='coins_5'; DENOM_KEY[0.02]='coins_2'; DENOM_KEY[0.01]='coins_1';
/* Колоните с купюри — за select= (Excel износът в history.js) */
var GL_DENOM_COLS = ALL_DENOM.map(function(v){ return DENOM_KEY[v]; }).join(',');

var INKASO_DENOM = [500,200,100,50,20,10,5];
var kasaSelectedDate = null;

function yesterday(){
  var d=new Date(); d.setDate(d.getDate()-1);
  return localDateISO(d); /* местна, не UTC — виж localDateISO в shared.js */
}
function kasaActiveDate(){ return kasaSelectedDate || yesterday(); }
function kasaSetDate(d){ kasaSelectedDate=d||null; }

/* ─── РАБОТЕН ДЕН (ПОС, Главна каса, Равнение, печатът) ──────────
   Една дата за трите подтаба: kasaActiveDate() = избраната или вчера. Изборът НЕ се помни —
   влизането в Каса през навигацията (showModule('kasa') в shared.js) вика kasaResetDay();
   вътрешните презареждания на loadKasa() (след запис, потвърждение, разключване) не го пипат. */
var KASA_WEEKDAYS=['неделя','понеделник','вторник','сряда','четвъртък','петък','събота'];
function kasaResetDay(){ kasaSelectedDate=null; }
function kasaShortDate(iso){ return String(iso).slice(8,10)+'.'+String(iso).slice(5,7); }
function kasaDayAdd(iso,n){
  var p=String(iso).split('-');
  return localDateISO(new Date(parseInt(p[0],10),parseInt(p[1],10)-1,parseInt(p[2],10)+n));
}
function kasaDayRefresh(){ kasaTab(kasaView||'pos'); }
function kasaShiftDay(n){
  var next=kasaDayAdd(kasaActiveDate(),n);
  if(next>today()) return; /* не може след днес */
  kasaSetDate(next);
  kasaDayRefresh();
}
function kasaPickDay(v){
  if(!v) return;
  if(v>today()) v=today();
  kasaSetDate(v);
  kasaDayRefresh();
}
function kasaWorkDayBar(){
  var act=kasaActiveDate(), t=today();
  var p=act.split('-');
  var wd=KASA_WEEKDAYS[new Date(parseInt(p[0],10),parseInt(p[1],10)-1,parseInt(p[2],10)).getDay()];
  var badge=act===t?'днес':act===yesterday()?'вчера':'';
  var atToday=act>=t;
  var btn='border:1px solid #e2e8f0;background:#fff;border-radius:6px;width:30px;height:30px;font-size:16px;line-height:1;cursor:pointer;color:#334155;';
  return '<div id="kasa-workday" style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:8px 12px;margin-bottom:14px;">'+
    '<span style="font-size:11px;font-weight:700;letter-spacing:.05em;color:#64748b;">РАБОТЕН ДЕН</span>'+
    '<button id="kasa-day-prev" onclick="kasaShiftDay(-1)" title="Ден назад" style="'+btn+'">‹</button>'+
    '<b id="kasa-day-label" style="font-size:14px;">'+wd+', '+fmtDate(act)+'</b>'+
    (badge?'<span id="kasa-day-badge" style="background:#eff6ff;color:#1e40af;padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;">'+badge+'</span>':'')+
    '<button id="kasa-day-next" onclick="kasaShiftDay(1)" title="Ден напред"'+(atToday?' disabled':'')+' style="'+btn+(atToday?'opacity:.4;cursor:not-allowed;':'')+'">›</button>'+
    '<label style="font-size:12px;color:#64748b;margin-left:6px;">друга дата</label>'+
    '<input type="date" id="kasa-day-pick" value="'+act+'" max="'+t+'" onchange="kasaPickDay(this.value)" style="border:1.5px solid #e2e8f0;border-radius:6px;padding:4px 8px;font-size:12px;font-family:inherit;">'+
    '<span style="font-size:11px;color:#94a3b8;">Важи за ПОС, Главна каса, Равнение и печата</span>'+
  '</div>';
}

/* ─── HELPERS ───────────────────────────────────────────────── */
function fmtMoney(v){
  var n=parseFloat(v)||0;
  return (n<0?'–':'')+Math.abs(n).toFixed(2)+' EUR';
}
function razCol(v){
  var n=parseFloat(v)||0;
  return n<0?'#dc2626':n>0?'#d97706':'#16a34a';
}
function moneyBadge(v){
  return '<span style="font-weight:700;color:'+razCol(v)+';">'+fmtMoney(v)+'</span>';
}
function calcCounted(r){
  /* Сумира всички купюри: брой × деноминация */
  var s=0;
  ALL_DENOM.forEach(function(v){
    s+=Math.round((parseInt(r[DENOM_KEY[v]])||0)*v*100)/100;
  });
  return Math.round(s*100)/100;
}
function calcInkaso(r){
  /* Инкасо: брой × деноминация */
  var s=0;
  INKASO_DENOM.forEach(function(v){
    s+=(parseInt(r['inkaso_'+v])||0)*v;
  });
  return Math.round(s*100)/100;
}
function calcRazlika(r){
  /* counted_cash - (в_брой - инкасо + сторна) */
  var cash    = parseFloat(r.cash_turnover)||0;
  var inkaso  = calcInkaso(r);
  var storna  = parseFloat(r.storna_total)||0;
  var counted = parseFloat(r.counted_cash)||calcCounted(r);
  return Math.round((counted-(cash-storna-inkaso))*100)/100; /* В брой - Сторна - Инкасо */
}

/* ─── ЗАЩИТА СРЕЩУ ДУБЛИКАТИ ────────────────────────────────── */
/* Четири механизма правеха дублирани редове (проверено в базата на
   20.09.2026, вече почистено):
     1. двойно натискане на „Запази" — два реда в рамките на една минута
        (kasa_zoborot Габрово 20.08, kasa_reports Търговище 11.08);
     2. НОВ ПОС отчет вместо поправка на върнатия (Добрич 15.09) — върнатият
        остава да виси в „Непоправени от по-рано" завинаги;
     3. повторно въвеждане на същия отчет (Сливен 12.08, Раднево 30.07);
     4. празен отчет с нулев оборот, потвърден от счетоводството
        (Севлиево 05.08).

   ВНИМАНИЕ: два ПОС отчета за ЕДИН ПОС в ЕДИН ден са ЛЕГИТИМНИ — смени и по
   два Z-отчета, 35 такива случая в базата. Затова по ПОС+ден няма ЗАБРАНА, а
   ВЪПРОС; блокира се само върнатият отчет, който си има свой път за поправка. */

/* In-flight ключалка. ФЛАГЪТ, не disabled атрибутът, е истинската защита:
   докато заявката пътува, вторият клик не влиза изобщо. disabled е за окото
   на човека — бутонът често и без това изчезва при пре-рендера след отговора,
   затова kasaUnlock() не се сърди на липсващ елемент. */
var kasaInFlight={};
function kasaLock(op,btnId){
  if(kasaInFlight[op])return false;
  kasaInFlight[op]=true;
  var b=btnId?document.getElementById(btnId):null;
  if(b){b.disabled=true;b.style.opacity='0.6';b.style.cursor='progress';}
  return true;
}
function kasaUnlock(op,btnId){
  delete kasaInFlight[op];
  var b=btnId?document.getElementById(btnId):null;
  if(b){b.disabled=false;b.style.opacity='';b.style.cursor='pointer';}
}

/* POST, който поема 409 от уникалния индекс и минава в PATCH — по образеца на
   tcUpsert() в bulletin.js (10.09.2026). kasa_glavna и kasa_zoborot имат
   уникален индекс по (store_name, date): удари ли се POST-ът в него, редът
   ВЕЧЕ съществува и правилното нещо е да се допише, а не да се хвърли грешка
   в лицето на човек, който просто е натиснал два пъти. Ключалката отгоре пази
   от втория клик в СЪЩИЯ браузър; тази тук — от втория таб и от заявка,
   тръгнала преди да се е върнал отговорът на първата. */
function kasaUpsert(table,matchQuery,body){
  return sbPost(table,body).then(function(r){
    if(r.ok||r.status!==409)return r;
    return sbPatch(table,matchQuery,body);
  });
}

/* ─── ЧЕТЕНЕ ПРЕЗ kasa-api (етап 1б-2, 20.11.2026) ─────────────────────
   Всяко касово четене минава през един от двата помощника долу. От етап 3г
   (02.12.2026) резервният път с публичния ключ (oldFn зад kasaApiOn) го няма —
   след миграцията на етап 2 той можеше само да върне 401. Без пропуск
   kasa-api връща 401 → модалът за повторен вход (kasaApi в shared.js).
   Помощникът връща същата форма (масив редове; {ok,rows} при okShape),
   а при грешка — ОТХВЪРЛЯ с червен toast. Никога празен списък на мястото на
   провал: местата, които рисуват списък, показват kasaApiFailPanel(). */
function kasaApiFailToast(e){
  if(e&&e.kasaApi&&!e.toasted){ e.toasted=true; toast('Касовите данни не се заредиха: '+e.message,'#dc2626'); }
  throw e;
}
/* За веригите без собствен екран за грешка: toast-ът вече е показан. */
function kasaApiCatch(e){ if(!(e&&e.kasaApi)) try{console.error(e);}catch(x){} }
/* Видимото съобщение в таба на мястото на списъка. true = грешката е от
   kasa-api и е показана; false = чужда грешка, извикващият продължава по стария начин. */
function kasaApiFailPanel(e){
  if(!(e&&e.kasaApi)) return false;
  var wrap=document.getElementById('mod-kasa');
  if(wrap) wrap.innerHTML='<div class="page">'+kasaTabBar()+
    '<div id="kasa-api-err" style="background:#fee2e2;border:2px solid #dc2626;border-radius:8px;padding:14px;color:#991b1b;">'+
      '<div style="font-weight:700;margin-bottom:4px;">⚠️ Касовите данни не се заредиха</div>'+
      '<div style="font-size:13px;margin-bottom:10px;">'+esc(e.message)+'</div>'+
      '<button onclick="loadKasa()" style="border:none;background:#dc2626;color:#fff;border-radius:6px;padding:6px 14px;font-weight:600;cursor:pointer;">🔄 Опитай пак</button>'+
    '</div></div>';
  return true;
}
/* Една заявка „day“ за обект+ден, споделена от едновременните четения
   (Главна каса: отчети + главна; печатът: три; детайлът: четири). */
var kasaDayInflight={};
function kasaApiDay(store,date){
  var k=store+'|'+date;
  if(kasaDayInflight[k]) return kasaDayInflight[k];
  var p=kasaApi('day',{store:store,date:date});
  kasaDayInflight[k]=p;
  var clr=function(){ if(kasaDayInflight[k]===p) delete kasaDayInflight[k]; };
  p.then(clr,clr);
  return p;
}
var KASA_DAY_PART={kasa_reports:'reports',kasa_glavna:'glavna',kasa_zoborot:'zoborot',kasa_documents:'documents'};
/* Ден + обект: R2–R7, R9, R13, R15, R17. post(rows) — стесняване/подредба
   на клиента (kasa-api връща целия ден на обекта). */
function kasaDayGet(table,store,date,post,okShape){
  return kasaApiDay(store,date).then(function(d){
    var rows=(d&&d[KASA_DAY_PART[table]])||[];
    if(post) rows=post(rows);
    return okShape?{ok:true,rows:rows}:rows;
  },kasaApiFailToast);
}
var kasaRangeInflight={};
function kasaApiRange(params){
  var k=JSON.stringify(params);
  if(kasaRangeInflight[k]) return kasaRangeInflight[k];
  var p=kasaApi('range',params);
  kasaRangeInflight[k]=p;
  var clr=function(){ if(kasaRangeInflight[k]===p) delete kasaRangeInflight[k]; };
  p.then(clr,clr);
  return p;
}
/* Период: R1, R10, R14. params.store — един обект; без него — целият обхват. */
function kasaRangeGet(kind,params,post){
  return kasaApiRange(params).then(function(d){
    var rows=(d&&d.kinds&&d.kinds[kind]&&d.kinds[kind].rows)||[];
    return post?post(rows):rows;
  },kasaApiFailToast);
}
/* R1 — списъкът в Каса. Обект (обхват от един обект): цялата история, както
   стария път. Повече обекти (admin): последните 60 дни + всички върнати
   (решение 6) — горната граница е до тавана на kasa-api от 400 дни. */
function kasaListParams(){
  var sc=kasaApiScopeStores();
  if(sc&&sc.length===1) return {kinds:['reports'],from:'2000-01-01',to:'2099-12-31'};
  var d=new Date();
  d.setDate(d.getDate()-60); var from=localDateISO(d);
  d.setDate(d.getDate()+400); var to=localDateISO(d);
  return {kinds:['reports'],from:from,to:to,include_returned:true};
}

/* Функцията „Виж“ в генерирания прозорец (печат R8, детайл R16) при kasa-api:
   без ключ и без заявки. Празният раздел се отваря ВЕДНАГА при клика — иначе
   блокерът на изскачащи прозорци го спира, защото основната страница няма
   собствен клик — и основната страница го насочва към подписания линк. */
function kasaDocOpenerFn(fn){
  return 'function '+fn+'(id){var w=window.open("","_blank");var o=window.opener;'+
    'if(o&&!o.closed&&typeof o.kasaOpenDocById==="function"){o.kasaOpenDocById(id,w);}'+
    'else{if(w)w.close();alert("Порталът е затворен — отвори документа от портала.");}}';
}
var KASA_PRINT_DOC_SCRIPT='<script>'+kasaDocOpenerFn('openDocFromPrint')+'<\/script>';

/* ─── LOAD ──────────────────────────────────────────────────── */
function loadKasa(){
  kasaRangeGet('reports',kasaListParams()).then(function(data){
    kasaReports=Array.isArray(data)?data:[];
    /* Всеки таб има СВОЙ клон. Докато беше двоично (pos, иначе renderGlavna),
       влизането в модула с активен Равнение/Сторно/Оборот — напр. връщане от
       друг модул, защото showModule('kasa') вика точно тази функция —
       рендираше Главна каса под чуждо подсветен бутон.
       default е renderKasa(), не renderGlavna(): 'pos' е началната стойност
       на kasaView и kasaTabBar() също смята празната стойност за 'pos'. */
    switch(kasaView){
      case 'glavna':  renderGlavna(); break;
      case 'zoborot': loadZoborot();  break;
      case 'storno':  loadStorno();   break;
      case 'oborot':  loadOborot();   break;
      default:        renderKasa();
    }
  }).catch(function(e){if(kasaApiFailPanel(e))return;renderKasa();});
  /* Главна каса за днес */
  kasaDayGet('kasa_glavna',currentUser.store_name,kasaActiveDate()).then(function(data){
    kasaGlavna=(Array.isArray(data)&&data.length)?data[0]:null;
    if(kasaView==='glavna') renderGlavna();
  }).catch(function(){});
}

/* ─── TABS ──────────────────────────────────────────────────── */
function kasaTab(tab){
  kasaView=tab;
  ['pos','glavna','zoborot','storno','oborot'].forEach(function(t){
    var el=document.getElementById('ktab-'+t);
    if(el) el.style.background=t===tab?'#2f2f2f':'#fff',
            el.style.color=t===tab?'#fff':'#64748b';
  });
  if(tab==='pos') renderKasa();
  else if(tab==='glavna'){
    var activeDate=kasaActiveDate();
    var own=currentUser.store_name;
    Promise.all([
      kasaDayGet('kasa_reports',own,activeDate),
      kasaDayGet('kasa_glavna',own,activeDate)
    ]).then(function(res){
      var fresh=Array.isArray(res[0])?res[0]:[];
      var other=kasaReports.filter(function(r){return r.date!==activeDate;});
      kasaReports=other.concat(fresh);
      kasaGlavna=(Array.isArray(res[1])&&res[1].length)?res[1][0]:null;
      renderGlavna();
    }).catch(function(e){if(kasaApiFailPanel(e))return;renderGlavna();});
  }
  else if(tab==='zoborot'){loadZoborot();}
  else if(tab==='storno'){loadStorno();}
  else if(tab==='oborot'){loadOborot();}
}

function kasaTabBar(){
  var canGlavna=['manager','admin','kasa'].indexOf(currentUser.role)>=0;
  if(!canGlavna) return '';
  var active=kasaView||'pos';
  function tabStyle(t){
    return t===active ? 'background:#2f2f2f;color:#fff;' : 'background:#fff;color:#64748b;';
  }
  /* Вечерният оборот стои НАД рамката, точно под надписа „Каса" — не е
     счетоводен документ и под четирите се четеше като последна стъпка от
     тях. Собствена рамка, по съдържание, не flex:1. id-то остава
     ktab-oborot, за да го подсветява kasaTab(). */
  return '<div style="margin:14px 0;">'+
    '<button id="ktab-oborot" onclick="kasaTab(\'oborot\')" style="padding:9px 16px;font-size:13px;font-weight:500;border:1px solid #e2e8f0;border-radius:8px;cursor:pointer;font-family:inherit;'+tabStyle('oborot')+'">&#128176; Вечерен оборот</button>'+
  '</div>'+
  '<div style="display:flex;gap:0;margin-bottom:18px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">'+
    '<button id="ktab-pos" onclick="kasaTab(\'pos\')" style="flex:1;padding:9px;font-size:13px;font-weight:500;border:none;cursor:pointer;font-family:inherit;'+tabStyle('pos')+'">📋 ПОС Отчети</button>'+
    '<button id="ktab-glavna" onclick="kasaTab(\'glavna\')" style="flex:1;padding:9px;font-size:13px;font-weight:500;border:none;cursor:pointer;font-family:inherit;'+tabStyle('glavna')+'">🏦 Главна каса</button>'+
    '<button id="ktab-zoborot" onclick="kasaTab(\'zoborot\')" style="flex:1;padding:9px;font-size:13px;font-weight:500;border:none;cursor:pointer;font-family:inherit;'+tabStyle('zoborot')+'">📊 Равнение</button>'+
    '<button id="ktab-storno" onclick="kasaTab(\'storno\')" style="flex:1;padding:9px;font-size:13px;font-weight:500;border:none;cursor:pointer;font-family:inherit;'+tabStyle('storno')+'">🧾 Сторно бележки</button>'+
  '</div>';
}

/* ═══════════════════════════════════════════════════════════════
   ПОС ОТЧЕТИ
══════════════════════════════════════════════════════════════ */
function renderKasa(){
  var wrap=document.getElementById('mod-kasa');if(!wrap)return;
  var realToday=today();
  var todayStr=kasaActiveDate(); /* работният ден; картата показва него, не днес */
  var sd=kasaShortDate(todayStr);
  var todayRep=kasaReports.filter(function(r){return r.date===todayStr;});
  /* История: всичко, което не е за работния ден — него го показва картата горе */
  var histRep =kasaReports.filter(function(r){return r.date!==todayStr;});
  var realTodayCnt=todayStr!==realToday?kasaReports.filter(function(r){return r.date===realToday;}).length:0;
  /* Картата се показва при ВСЯКА история (histRep), а таблицата получава само
     прозореца (histWin). Ако гейтът беше по histWin, магазин само със стари
     записи не би видял картата изобщо — а с нея изчезва и филтърът по дата,
     тоест единственият път до тези записи. */
  var histWin =histRep.filter(histInWindow);
  var histHidden=histRep.length-histWin.length;
  var canConfirm=['manager','admin','kasa'].indexOf(currentUser.role)>=0;
  var canUnlock=['admin','accounting'].indexOf(currentUser.role)>=0;

  var html='<div class="page">'+
    '<div class="pg-title">💰 Каса</div>'+
    '<div class="pg-sub">'+esc(currentUser.store_name)+'</div>'+
    kasaTabBar()+
    kasaWorkDayBar()+
    '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:16px;">'+
      '<div style="font-size:13px;color:var(--muted);">За '+sd+': <b>'+todayRep.length+'</b> '+(todayRep.length===1?'отчет':'отчета')+'</div>'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">'+
      '<button class="btn btn-green" onclick="openKasaForm(null)">+ Нов ПОС отчет за '+sd+'</button>'+
      '<button onclick="printKasaReport()" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:8px;padding:7px 14px;font-size:13px;font-weight:500;cursor:pointer;">🖨 Разпечатай отчет</button>'+
      '</div>'+
    '</div>';

  /* Подсказка: отчети с днешна дата, докато работният ден е друг */
  if(realTodayCnt){
    html+='<div id="kasa-today-hint" style="background:#fffbeb;border:1px solid #f0c940;color:#92400e;border-radius:8px;padding:8px 12px;font-size:13px;margin-bottom:12px;display:flex;align-items:center;flex-wrap:wrap;gap:10px;">'+
      'Има '+realTodayCnt+' ПОС '+(realTodayCnt===1?'отчет':'отчета')+' с днешна дата ('+kasaShortDate(realToday)+').'+
      '<button data-d="'+realToday+'" onclick="kasaPickDay(this.dataset.d)" style="border:1px solid #d97706;background:#fff;color:#92400e;border-radius:6px;padding:3px 10px;font-size:12px;font-weight:600;cursor:pointer;">Покажи '+kasaShortDate(realToday)+'</button>'+
    '</div>';
  }

  if(todayRep.length){
    var tTurn=0,tCash=0,tCard=0,tCount=0,tRaz=0;
    todayRep.forEach(function(r){
      tTurn +=parseFloat(r.total_turnover)||0;
      tCash +=parseFloat(r.cash_turnover)||0;
      tCard +=parseFloat(r.card_turnover)||0;
      tCount+=parseFloat(r.counted_cash)||0;
      tRaz  +=parseFloat(r.razlika)||0;
    });
    /* Сбор с плаваща запетая: 10.25 + (−10.25) дава −1e-15 и излизаше
       „–0.00“ в ОБЩО. Закръгля се тук, не във fmtMoney (тя е и в history.js). */
    tTurn=Math.round(tTurn*100)/100; tCash=Math.round(tCash*100)/100; tCard=Math.round(tCard*100)/100;
    tCount=Math.round(tCount*100)/100; tRaz=Math.round(tRaz*100)/100;
    /* Върнат ПОС отчет → същата лента като в Главна каса и Равнение.
       Връщането (kasa-docs.js) пише една и съща причина на всички отчети за
       деня, затова първият върнат е достатъчен. */
    var retRep=todayRep.filter(function(r){return r.status==='returned';})[0];
    if(retRep) html+='<div id="kasa-pos-returned">'+kasaReturnedBanner(retRep)+'</div>';
    html+='<div class="card" style="margin-bottom:16px;">'+
      '<div class="card-title">📅 ПОС отчети — '+fmtDate(todayStr)+'</div>'+
      '<div class="tbl-wrap tbl-compact tbl-auto"><table>'+
      '<thead><tr><th>ПОС</th><th>Касиер</th><th>Оборот</th><th>В брой</th><th>Карти</th><th>Инкасо</th><th>Налични</th><th>Разлика</th><th>Статус</th><th></th></tr></thead><tbody>';
    todayRep.forEach(function(r){
      var draft=r.status==='draft';
      /* Трето състояние. Досега върнатият отчет падаше в „не е чернова" и
         излизаше със ЗЕЛЕН бадж „Потвърден" и без „Редактирай" — точно
         обратното на истината. Образецът е renderHistTable(). */
      var returned=r.status==='returned';
      var editable=draft||returned;
      var inkaso=calcInkaso(r);
      html+='<tr>'+
        '<td><b>ПОС '+esc(String(r.pos_number||''))+'</b><br><small style="color:#94a3b8;">Каса '+esc(String(r.kasa_number||''))+'</small></td>'+
        '<td>'+esc(r.cashier_name||'')+'</td>'+
        '<td>'+fmtMoney(r.total_turnover)+'</td>'+
        '<td>'+fmtMoney(r.cash_turnover)+'</td>'+
        '<td>'+fmtMoney(r.card_turnover)+'</td>'+
        '<td>'+fmtMoney(inkaso)+'</td>'+
        '<td>'+fmtMoney(r.counted_cash)+'</td>'+
        '<td>'+moneyBadge(r.razlika)+'</td>'+
        '<td>'+(returned?
          '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;">↩ Върнат</span>':
          draft?
          '<span style="background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;">✏️ Чернова</span>':
          '<span style="background:#dcfce7;color:#14532d;padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;">✅ Потвърден</span>')+'</td>'+
        '<td><div style="display:flex;gap:4px;">'+
          (editable?'<button onclick="editKasaReport(\''+r.id+'\')" style="border:1px solid '+(returned?'#dc2626':'#e2e8f0')+';background:'+(returned?'#fee2e2':'#fff')+';'+(returned?'color:#dc2626;':'')+'border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✏️ Редактирай</button>':'')+
          (draft&&canConfirm?'<button id="k-btn-pos-confirm-'+r.id+'" onclick="confirmKasaReport(\''+r.id+'\')" style="border:1px solid #16a34a;background:#f0fdf4;color:#16a34a;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✅ Потвърди</button>':'')+
          (!editable&&canUnlock?'<button onclick="unlockKasaReport(\''+r.id+'\')" style="border:1px solid #d97706;background:#fffbeb;color:#d97706;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">🔓 Разключи</button>':'')+
        '</div></td></tr>';
    });
    html+='<tr style="background:#f8fafc;font-weight:700;">'+
      '<td colspan="2">ОБЩО</td>'+
      '<td>'+fmtMoney(tTurn)+'</td>'+
      '<td>'+fmtMoney(tCash)+'</td>'+
      '<td>'+fmtMoney(tCard)+'</td>'+
      '<td>—</td>'+
      '<td>'+fmtMoney(tCount)+'</td>'+
      '<td>'+moneyBadge(tRaz)+'</td>'+
      '<td colspan="2"></td></tr>';
    html+='</tbody></table></div></div>';
  } else {
    html+='<div class="card" style="text-align:center;padding:40px;">'+
      '<div style="font-size:40px;margin-bottom:10px;">📋</div>'+
      '<div id="kasa-pos-empty" style="font-size:14px;color:var(--muted);">Няма ПОС отчети за '+fmtDate(todayStr)+'</div>'+
      '<div style="font-size:12px;color:#94a3b8;margin-top:6px;">Натисни „+ Нов ПОС отчет за '+sd+'“ или смени работния ден със стрелките.</div></div>';
  }
  if(histRep.length){
    html+='<div class="card">';
    html+='<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">';
    /* Обхватът стои в заглавието. Скрито ограничение, което не се вижда, е
       неразличимо от счупен екран (CLAUDE.md т.11). */
    html+='<div class="card-title" style="margin:0;">📜 История (последните '+HIST_WINDOW_DAYS+' дни)</div>';
    html+='<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">';
    html+='<input type="date" id="hist-date-filter" style="border:1.5px solid #e2e8f0;border-radius:6px;padding:4px 8px;font-size:12px;font-family:inherit;">';
    html+='<select id="hist-status-filter" style="border:1.5px solid #e2e8f0;border-radius:6px;padding:4px 8px;font-size:12px;font-family:inherit;">';
    html+='<option value="all">— Всички статуси —</option>';
    html+='<option value="draft">✏️ Чернова</option>';
    html+='<option value="confirmed">✅ Потвърден</option>';
    html+='<option value="returned">↩ Върнат</option>';
    html+='</select>';
    html+='<button onclick="filterHistRep()" style="border:none;background:#2563eb;color:#fff;border-radius:6px;padding:5px 14px;font-size:12px;cursor:pointer;">Търси</button>';
    html+='<button onclick="clearHistFilter()" style="border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:6px;padding:5px 12px;font-size:12px;cursor:pointer;">✕</button>';
    html+='</div></div>';
    html+='<div id="hist-table-wrap">'+renderHistTable(histWin)+'</div>';
    /* Изходът към скритото се казва изрично — иначе „няма ги" и „не се
       показват" изглеждат еднакво. */
    if(histHidden>0){
      html+='<div style="font-size:12px;color:#94a3b8;padding:4px 0 0;">Още '+histHidden+
        ' по-стари записа са скрити. Избери дата от филтъра, за да ги видиш.</div>';
    }
    html+='</div>';
  }
  html+='<div id="docs-section-pos"></div>';
  html+='<div id="ready-btn-wrap" style="display:flex;justify-content:flex-end;padding-bottom:20px;"></div>';
  html+='</div>';
  wrap.innerHTML=html;
  if(typeof initKasaDocsView==='function') setTimeout(initKasaDocsView, 50);
}

/* ─── ПОС ФОРМА ─────────────────────────────────────────────── */
/* Незаписана работа (portal-version-refresh, 08.12.2026): формите на Каса
   (ПОС отчет, Главна каса, Z-оборот, Сторно) стоят направо в #mod-kasa, не в
   модал. Външният елемент на формата получава data-dirty-track — въвеждане в
   нея спира автоматичното презареждане при нова версия (лента вместо reload).
   Маркерът е на елемента, който всеки рендер създава наново, тоест
   записът/смяната на изгледа го маха сам. */
function kasaDirtyTrack(wrap){
  var f=wrap&&wrap.firstElementChild;
  if(f) f.setAttribute('data-dirty-track','1');
}
function openKasaForm(report){
  kasaEditId=report?report.id:null;
  var r=report||{};
  kasaSetDate(r.date||kasaActiveDate()); /* синхронизира споделената дата за POS/Главна каса/Равнение, дори при нов отчет */
  var wrap=document.getElementById('mod-kasa');if(!wrap)return;

  /* Ред за купюра (отчетени) */
  function denomRow(val,dbKey){
    var qty=parseInt(r[dbKey])||0;
    var sub=Math.round(qty*val*100)/100;
    return '<tr style="border-bottom:1px solid #f1f5f9;">'+
      '<td style="text-align:right;padding:4px 10px;font-size:13px;font-weight:600;color:#374151;">'+val+'</td>'+
      '<td style="padding:3px 6px;">'+
        '<input type="number" min="0" id="kf-'+dbKey+'" value="'+qty+'" oninput="kasaLiveCalc()"'+
        ' style="width:72px;text-align:center;font-family:DM Mono,monospace;font-size:13px;padding:4px 6px;border:1.5px solid #e2e8f0;border-radius:6px;">'+
      '</td>'+
      '<td style="padding:4px 10px;font-family:DM Mono,monospace;font-size:12px;color:#64748b;min-width:80px;" id="kf-sub-'+dbKey+'">'+sub.toFixed(2)+'</td>'+
    '</tr>';
  }

  /* Ред за инкасо купюра (брой × стойност) */
  function inkRow(val){
    var qty=parseInt(r['inkaso_'+val])||0;
    var sub=qty*val;
    return '<tr style="border-bottom:1px solid #f1f5f9;">'+
      '<td style="text-align:right;padding:4px 10px;font-size:13px;font-weight:600;color:#374151;">'+val+'</td>'+
      '<td style="padding:3px 6px;">'+
        '<input type="number" min="0" id="kf-inkaso_'+val+'" value="'+qty+'" oninput="kasaLiveCalc()"'+
        ' style="width:72px;text-align:center;font-family:DM Mono,monospace;font-size:13px;padding:4px 6px;border:1.5px solid #e2e8f0;border-radius:6px;">'+
      '</td>'+
      '<td style="padding:4px 10px;font-family:DM Mono,monospace;font-size:12px;color:#64748b;min-width:80px;" id="kf-sub-inkaso_'+val+'">'+sub.toFixed(2)+'</td>'+
    '</tr>';
  }

  var html='<div style="max-width:780px;margin:0 auto;padding:20px 16px 60px;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:18px;">'+
      '<div style="font-size:18px;font-weight:600;">'+(kasaEditId?'✏️ Редактирай':'+ Нов')+' ПОС отчет</div>'+
      '<div style="display:flex;gap:8px;">'+
        '<button id="k-btn-pos-save" onclick="submitKasaForm()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази чернова</button>'+
        '<button onclick="kasaView=\'pos\';loadKasa();" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Обратно</button>'+
      '</div>'+
    '</div>'+

    /* Данни */
    '<div class="card" style="margin-bottom:14px;"><div class="card-title">Данни за смяната</div>'+
    '<div class="form-grid">'+
      '<div><label class="fl">Дата</label><input type="date" class="fi" id="kf-date" value="'+(r.date||kasaActiveDate())+'" max="'+today()+'" oninput="kasaSetDate(this.value)"></div>'+
      '<div><label class="fl">ПОС №</label><select class="fi" id="kf-pos">'+
        [1,2,3].map(function(n){return '<option value="'+n+'"'+(r.pos_number==n?' selected':'')+'>ПОС '+n+'</option>';}).join('')+
      '</select></div>'+
      '<div><label class="fl">Касиер (три имена)</label><input class="fi" id="kf-cashier" value="'+escAttrVal(r.cashier_name||'')+'"></div>'+
      '<div><label class="fl">Каса №</label><input type="number" class="fi" id="kf-kasa" value="'+(r.kasa_number||1)+'"></div>'+
    '</div></div>'+

    /* Оборот */
    '<div class="card" style="margin-bottom:14px;"><div class="card-title">Оборот</div>'+
    '<div class="form-grid">'+
      '<div><label class="fl">Общ оборот (EUR)</label><input type="number" step="0.01" class="fi" id="kf-total_turnover" value="'+(r.total_turnover||'')+'" oninput="kasaLiveCalc()" placeholder="0.00"></div>'+
      '<div></div>'+
      '<div><label class="fl">В брой (EUR)</label><input type="number" step="0.01" class="fi" id="kf-cash_turnover" value="'+(r.cash_turnover||'')+'" oninput="kasaLiveCalc()" placeholder="0.00"></div>'+
      '<div><label class="fl">Деб./кредитни (EUR)</label><input type="number" step="0.01" class="fi" id="kf-card_turnover" value="'+(r.card_turnover||'')+'" oninput="kasaLiveCalc()" placeholder="0.00"></div>'+
    '</div></div>'+

    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:14px;margin-bottom:14px;">'+

    /* Отчетени купюри */
    '<div class="card"><div class="card-title">Отчетени купюри</div>'+
    '<div style="overflow-x:auto;"><table style="width:100%;"><thead><tr>'+
      '<th style="text-align:right;padding:4px 10px;font-size:11px;color:#64748b;">Ном.</th>'+
      '<th style="padding:4px 6px;font-size:11px;color:#64748b;text-align:center;">Брой</th>'+
      '<th style="padding:4px 10px;font-size:11px;color:#64748b;">Сума</th>'+
    '</tr></thead><tbody>'+
    BILLS.map(function(v){return denomRow(v,DENOM_KEY[v]);}).join('')+
    COINS.map(function(v){return denomRow(v,DENOM_KEY[v]);}).join('')+
    '<tr style="border-top:2px solid #e2e8f0;"><td colspan="2" style="padding:6px 10px;font-weight:700;">Общо налични:</td>'+
    '<td style="padding:6px 10px;font-family:DM Mono,monospace;font-weight:700;" id="kf-counted-total">0.00</td></tr>'+
    '</tbody></table></div></div>'+

    /* Инкасо + Сторна */
    '<div>'+
    '<div class="card" style="margin-bottom:14px;"><div class="card-title">Изведени за инкасо (брой банкноти)</div>'+
    '<div style="overflow-x:auto;"><table style="width:100%;"><thead><tr>'+
      '<th style="text-align:right;padding:4px 10px;font-size:11px;color:#64748b;">Ном.</th>'+
      '<th style="padding:4px 6px;font-size:11px;color:#64748b;text-align:center;">Брой</th>'+
      '<th style="padding:4px 10px;font-size:11px;color:#64748b;">Сума</th>'+
    '</tr></thead><tbody>'+
    INKASO_DENOM.map(function(v){return inkRow(v);}).join('')+
    '<tr style="border-top:2px solid #e2e8f0;"><td colspan="2" style="padding:6px 10px;font-weight:700;">Общо инкасо:</td>'+
    '<td style="padding:6px 10px;font-family:DM Mono,monospace;font-weight:700;" id="kf-inkaso-total">0.00</td></tr>'+
    '</tbody></table></div></div>'+
    '<div class="card"><div class="card-title">Сторна</div>'+
    '<label class="fl">Сума сторна (EUR)</label>'+
    '<input type="number" step="0.01" class="fi" id="kf-storna" value="'+(r.storna_total||0)+'" oninput="kasaLiveCalc()" placeholder="0.00">'+
    '</div></div></div>'+

    /* Резултат */
    '<div class="card" style="background:#f8fafc;"><div class="card-title">📊 Резултат</div>'+
    '<div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:10px 14px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;">'+
      '<div style="font-size:13px;color:#1e40af;font-weight:600;">💵 Обща парична наличност (налични + инкасо)</div>'+
      '<div id="kf-total-nalichnost" style="font-size:18px;font-weight:700;font-family:DM Mono,monospace;color:#1e40af;">0.00</div>'+
    '</div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,105px),1fr));gap:8px;margin-bottom:12px;">'+
      '<div style="background:#f8fafc;border-radius:8px;padding:10px;text-align:center;"><div style="font-size:11px;color:#64748b;">В брой (ПОС)</div><div style="font-size:16px;font-weight:700;font-family:DM Mono,monospace;" id="kf-r-cash">0.00</div></div>'+
      '<div style="background:#fff5f5;border-radius:8px;padding:10px;text-align:center;"><div style="font-size:11px;color:#64748b;">– Сторна</div><div style="font-size:16px;font-weight:700;font-family:DM Mono,monospace;color:#dc2626;" id="kf-r-storna">0.00</div></div>'+
      '<div style="background:#f0fdf4;border-radius:8px;padding:10px;text-align:center;"><div style="font-size:11px;color:#64748b;">= Нето</div><div style="font-size:16px;font-weight:700;font-family:DM Mono,monospace;color:#16a34a;" id="kf-r-net">0.00</div></div>'+
      '<div style="background:#f8fafc;border-radius:8px;padding:10px;text-align:center;"><div style="font-size:11px;color:#64748b;">– Инкасо</div><div style="font-size:16px;font-weight:700;font-family:DM Mono,monospace;" id="kf-r-inkaso">0.00</div></div>'+
      '<div style="background:#f8fafc;border-radius:8px;padding:10px;text-align:center;"><div style="font-size:11px;color:#64748b;">Налични (броени)</div><div style="font-size:16px;font-weight:700;font-family:DM Mono,monospace;" id="kf-r-counted">0.00</div></div>'+
    '</div>'+
    '<div id="kf-res-box">'+
        '<div style="font-size:10px;color:#64748b;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;">РАЗЛИКА</div>'+
        '<div style="font-size:20px;font-weight:700;font-family:DM Mono,monospace;" id="kf-r-razlika">0.00</div>'+
      '</div>'+
    '</div></div>'+
  '</div>';

  wrap.innerHTML=html; kasaDirtyTrack(wrap);
  kasaLiveCalc();
}

function resBox(label,id,bg,col){
  return '<div style="text-align:center;padding:10px;border-radius:8px;background:'+bg+';">'+
    '<div style="font-size:10px;color:'+col+';text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;">'+label+'</div>'+
    '<div style="font-size:16px;font-weight:700;font-family:DM Mono,monospace;color:'+col+';" id="'+id+'">0.00</div>'+
  '</div>';
}

/* ─── LIVE CALC ─────────────────────────────────────────────── */
function kasaLiveCalc(){
  /* 1. КУПЮРИ — сумира всички банкноти */
  var counted = 0;
  ALL_DENOM.forEach(function(v){
    var key = DENOM_KEY[v];
    var el  = document.getElementById('kf-'+key);
    var qty = el ? (parseInt(el.value) || 0) : 0;
    var sub = Math.round(qty * v * 100) / 100;
    counted = Math.round((counted + sub) * 100) / 100;
    var sEl = document.getElementById('kf-sub-'+key);
    if (sEl) sEl.textContent = sub.toFixed(2);
  });
  var ctEl = document.getElementById('kf-counted-total');
  if (ctEl) ctEl.textContent = counted.toFixed(2);

  /* 2. ИНКАСО — сумира изведените банкноти */
  var inkaso = 0;
  INKASO_DENOM.forEach(function(v){
    var el  = document.getElementById('kf-inkaso_' + v);
    var qty = el ? (parseInt(el.value) || 0) : 0;
    var sub = Math.round(qty * v * 100) / 100;
    inkaso  = Math.round((inkaso + sub) * 100) / 100;
    var sEl = document.getElementById('kf-sub-inkaso_' + v);
    if (sEl) sEl.textContent = sub.toFixed(2);
  });
  var itEl = document.getElementById('kf-inkaso-total');
  if (itEl) itEl.textContent = inkaso.toFixed(2);

  /* 3. СТОРНА и В БРОЙ */
  var storna = parseFloat(document.getElementById('kf-storna')      ? document.getElementById('kf-storna').value      : 0) || 0;
  var cash   = parseFloat(document.getElementById('kf-cash_turnover') ? document.getElementById('kf-cash_turnover').value : 0) || 0;

  /* 4. ИЗЧИСЛЕНИЯ */
  var net     = Math.round((cash - storna) * 100) / 100;          /* В брой нето = ПОС - Сторна */
  var result  = Math.round((net - inkaso) * 100) / 100;           /* Очаквани налични */
  var razlika = Math.round((counted - result) * 100) / 100;       /* Разлика */
  var total   = Math.round((counted + inkaso) * 100) / 100;       /* Обща налична */

  /* 5. ПОКАЖИ РЕЗУЛТАТИТЕ */
  function show(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = (isNaN(val) ? 0 : val).toFixed(2);
  }
  show('kf-r-cash',    cash);
  show('kf-r-storna',  storna);
  show('kf-r-net',     net);
  show('kf-r-inkaso',  inkaso);
  show('kf-r-counted', counted);

  var tcEl = document.getElementById('kf-total-nalichnost');
  if (tcEl) tcEl.textContent = (isNaN(total) ? 0 : total).toFixed(2);

  /* 6. РАЗЛИКА с цвят */
  var rEl = document.getElementById('kf-r-razlika');
  if (rEl) {
    var col = razlika === 0 ? '#16a34a' : razlika < 0 ? '#dc2626' : '#d97706';
    var bg  = razlika < 0 ? '#fff5f5' : razlika > 0 ? '#fffbeb' : '#f0fdf4';
    rEl.textContent = (razlika < 0 ? '– ' : '') + Math.abs(razlika).toFixed(2) + ' EUR';
    rEl.style.color = col;
    var box = document.getElementById('kf-res-box');
    if (box) { box.style.borderColor = col; box.style.background = bg; }
  }
}


/* ─── SUBMIT ────────────────────────────────────────────────── */
function submitKasaForm(){
  var cashier=(document.getElementById('kf-cashier')||{}).value||'';
  cashier=cashier.trim();
  if(!cashier){toast('Въведи името на касиера','#dc2626');return;}
  /* Бъдеща дата не се приема (max на полето спира само избора от календара,
     не и ръчно написаната дата). Сравнение на ISO низове; today() е местна. */
  var kfDate=(document.getElementById('kf-date')||{}).value||'';
  if(kfDate&&kfDate>today()){toast('Датата '+fmtDate(kfDate)+' е в бъдещето — ПОС отчет може да е най-късно за днес ('+fmtDate(today())+').','#dc2626');return;}

  /* Пресметни counted */
  var counted=0;
  ALL_DENOM.forEach(function(v){
    var key=DENOM_KEY[v];
    var el=document.getElementById('kf-'+key);
    var qty=el?parseInt(el.value)||0:0;
    counted+=Math.round(qty*v*100)/100;
  });
  counted=Math.round(counted*100)/100;

  /* Инкасо */
  var inkaso=0;
  INKASO_DENOM.forEach(function(v){
    var el=document.getElementById('kf-inkaso_'+v);
    inkaso+=(el?parseInt(el.value)||0:0)*v;
  });
  inkaso=Math.round(inkaso*100)/100;

  var cash=parseFloat((document.getElementById('kf-cash_turnover')||{}).value)||0;
  var storna=parseFloat((document.getElementById('kf-storna')||{}).value)||0;
  var razlika=Math.round((counted-(cash-storna-inkaso))*100)/100; /* В брой - Сторна - Инкасо */

  var p={
    date:(document.getElementById('kf-date')||{}).value||today(),
    pos_number:parseInt((document.getElementById('kf-pos')||{}).value)||1,
    cashier_name:cashier,
    kasa_number:parseInt((document.getElementById('kf-kasa')||{}).value)||1,
    total_turnover:parseFloat((document.getElementById('kf-total_turnover')||{}).value)||0,
    cash_turnover:cash,
    card_turnover:parseFloat((document.getElementById('kf-card_turnover')||{}).value)||0,
    storna_total:storna,
    counted_cash:counted,
    razlika:razlika,
    status:'draft'
  };
  ALL_DENOM.forEach(function(v){ var key=DENOM_KEY[v]; var el=document.getElementById('kf-'+key); p[key]=el?parseInt(el.value)||0:0; });
  INKASO_DENOM.forEach(function(v){ var el=document.getElementById('kf-inkaso_'+v); p['inkaso_'+v]=el?parseInt(el.value)||0:0; });

  /* store_name се праща САМО при нов запис. При PATCH колоната се пропуска и
     PostgREST я оставя непроменена — иначе отваряне на чужд отчет от История
     (ЦО отваря върнат отчет на Дупница) и натискане на „Запази" присвоява
     записа на обекта на редактиращия. Случаят е възпроизведен и записът е
     изтрит; поправката е тук, защото това е единственото място, което знае
     дали е POST или PATCH. */
  var LOCK='pos-save', BTN='k-btn-pos-save';
  /* Вторият клик пада ТУК и не стига до мрежата. Ключалката се взима СЛЕД
     валидацията на касиера — иначе празното поле би я заключило завинаги. */
  if(!kasaLock(LOCK,BTN))return;
  var stop=function(msg){ kasaUnlock(LOCK,BTN); if(msg)toast(msg,'#dc2626'); };

  var send=function(){
    var req;
    if(kasaEditId){
      req=sbPatch('kasa_reports','id=eq.'+kasaEditId,p);
    }else{
      p.store_name=currentUser.store_name;
      req=sbPost('kasa_reports',p);
    }
    req.then(function(res){
      kasaUnlock(LOCK,BTN);
      if(!res.ok){toast('Грешка при запис','#dc2626');return;}
      kasaSetDate(p.date); /* гарантира, че Главна каса/Равнение показват СЪЩАТА дата, за която е отчетът */
      toast('💾 Черновата е запазена!');
      kasaEditId=null;kasaView='pos';loadKasa();
    });
  };

  /* РЕДАКЦИЯТА минава направо. Проверките долу са само за НОВ запис — иначе
     поправката на върнат отчет би се спъвала в самата себе си. */
  if(kasaEditId){send();return;}

  /* Проверката чете ОТ БАЗАТА, не от kasaReports: масивът изостава между
     табовете (kasaTab('glavna') подменя само среза за активната дата) и точно
     на него се крепеше илюзията, че такъв отчет няма.
     Отказът да се запише заради мрежов проблем е по-лош от дубликат. */
  /* kasa-api: денят идва цял — ПОС-ът се отсява тук. Провал на kasa-api →
     toast и записът минава (проверката се пропуска, както досега). */
  kasaDayGet('kasa_reports',currentUser.store_name,p.date,function(rs){
    return rs.filter(function(x){return String(x.pos_number)===String(p.pos_number);});
  }).catch(function(e){if(e&&e.kasaApi)return [];throw e;}).then(function(rows){
    rows=Array.isArray(rows)?rows:[];
    /* Върнатият отчет си има свой път — „✏️ Редактирай". Нов ред на негово
       място оставя върнатия да виси в „Непоправени от по-рано" завинаги
       (Добрич 15.09.2026). Това е ЕДИНСТВЕНАТА забрана тук. */
    var ret=rows.filter(function(x){return x.status==='returned';});
    if(ret.length){
      stop('Има върнат отчет за ПОС '+p.pos_number+' — поправи него (✏️ Редактирай)');
      return;
    }
    /* Същият касиер на същия ПОС за същия ден — ВЪПРОС, не забрана: две смени
       на един касиер са възможни. Сравнението е нормализирано, защото името се
       пише на ръка и „Мария Иванова" ≠ „мария иванова " само за машината. */
    var norm=function(x){return String(x||'').trim().toLowerCase();};
    var same=rows.filter(function(x){return norm(x.cashier_name)===norm(p.cashier_name);});
    if(same.length&&!confirm('Вече има отчет на '+p.cashier_name+' за ПОС '+p.pos_number+
        ' на тази дата.\n\nНов отчет (втора смяна) или грешка?')){
      stop(null);
      return;
    }
    send();
  });
}

function editKasaReport(id){
  var r=kasaReports.find(function(x){return x.id===id;});
  if(!r)return;
  if(r.status==='confirmed'){toast('Потвърденият отчет не може да се редактира','#dc2626');return;}
  /* Само предупреждение, без забрана — admin има законни поводи да отвори
     чужд отчет. Целта е да не се случи по невнимание от История. */
  if(r.store_name&&r.store_name!==currentUser.store_name){
    if(!confirm('Внимание: този отчет е на обект „'+r.store_name+'", а ти си в „'+currentUser.store_name+'".\n\nДа го отворя ли за редакция?'))return;
  }
  kasaEditId=id;
  openKasaForm(r);
}
function confirmKasaReport(id){
  var rep=kasaReports.filter(function(x){return x.id===id;})[0];
  /* Празният отчет не се потвърждава. Севлиево 05.08.2026: нулев оборот,
     потвърден от счетоводството и заключен така — после само „Разключи" го
     отваря. Трите числа идват от kasaReports, защото това са ЧИСЛАТА НА
     ЕКРАНА, които човекът гледа в мига на клика; липсващ ред ПРОПУСКА
     проверката, вместо да блокира — фалшива забрана тук е по-скъпа от
     пропуснат нулев отчет. */
  if(rep&&!parseFloat(rep.total_turnover)&&!parseFloat(rep.counted_cash)&&!parseFloat(rep.cash_turnover)){
    toast('Празен отчет не може да се потвърди','#dc2626');return;
  }
  if(!confirm('Потвърди отчета? След потвърждението не може да се редактира.'))return;
  var LOCK='pos-confirm:'+id, BTN='k-btn-pos-confirm-'+id;
  if(!kasaLock(LOCK,BTN))return;
  var by=currentUser.display_name||currentUser.email;
  var at=new Date().toISOString();
  sbPatch('kasa_reports','id=eq.'+id,{
    status:'confirmed',
    confirmed_at:at,
    confirmed_by:by
  }).then(function(res){
    kasaUnlock(LOCK,BTN);
    if(!res.ok){toast('Грешка','#dc2626');return;}
    toast('✅ Отчетът е потвърден и заключен!');
    kasaCloseReturnedDay(rep?rep.store_name:currentUser.store_name,
                         rep?rep.date:kasaActiveDate(), by, at,
                         function(){loadKasa();});
  });
}

/* Преподаден върнат ден: Равнение и Главна каса се затварят САМИ.

   returnKasaForRevision() (kasa-docs.js) маркира и ТРИТЕ документа със
   status='returned', но магазинът поправя и потвърждава наново САМО ПОС
   отчетите — Равнението и Главна каса никой не пипа и остават 'returned'
   завинаги. Дневният отчет ги показваше всеки ден под „Непоправени от
   по-рано"; на 20.09.2026 39 такива реда бяха затворени на ръка
   (backup: kasa_cleanup_bak_20260920).

   Денят е преподаден, когато ВСИЧКИ ПОС отчети за обект+дата са
   'confirmed' И потвърждението е СЛЕД връщането (confirmed_at >
   returned_at). Без второто условие отчет, върнат СЛЕД като е бил
   потвърден и още непипнат, минава за поправен: статусът му е 'returned',
   но при частично връщане другите редове са си 'confirmed' от по-рано.

   Гейтът „никой ред няма returned_at" пести двата PATCH-а при обикновено
   потвърждаване — не е ли връщан денят, няма какво да се затваря. Затова и
   returned_at НЕ се нулира при връщането: той е следата, по която този код
   разпознава преподадения ден.

   Статусите се четат ОТ БАЗАТА, не от kasaReports: масивът се пълни от
   различни табове (kasaTab('glavna') залепя свеж срез за активната дата) и
   спокойно може да е с един PATCH назад.

   ВНИМАНИЕ: kasa_zoborot НЯМА колона confirmed_at (само confirmed_by) —
   подаването ѝ връща 400 от PostgREST. Същата засада като в
   returnKasaForRevision(). */
function kasaCloseReturnedDay(storeName,date,by,at,done){
  var fin=function(){if(typeof done==='function')done();};
  if(!storeName||!date){fin();return;}
  var f='store_name=eq.'+encodeURIComponent(storeName)+'&date=eq.'+date;
  kasaDayGet('kasa_reports',storeName,date).then(function(rows){
    if(!Array.isArray(rows)||!rows.length){fin();return;}
    var everReturned=false,allOk=true;
    rows.forEach(function(r){
      if(r.returned_at)everReturned=true;
      if(r.status!=='confirmed'){allOk=false;return;}
      if(r.returned_at&&!(r.confirmed_at&&new Date(r.confirmed_at)>new Date(r.returned_at)))allOk=false;
    });
    if(!everReturned||!allOk){fin();return;}
    /* Филтърът status=eq.returned прави PATCH-а безобиден, ако документът
       вече е потвърден или е чернова — не презаписва чужд статус. */
    var jobs=[
      {what:'Главна каса',p:sbPatch('kasa_glavna',f+'&status=eq.returned',
        {status:'confirmed',confirmed_by:by,confirmed_at:at})},
      {what:'Равнение',p:sbPatch('kasa_zoborot',f+'&status=eq.returned',
        {status:'confirmed',confirmed_by:by})}
    ];
    /* Тих провал тук е най-лошият изход: денят изглежда затворен, а двата
       документа остават да висят в дневния отчет. Червен toast. */
    Promise.all(jobs.map(function(j){return j.p;})).then(function(res){
      var bad=[];
      res.forEach(function(r,i){if(!r||!r.ok)bad.push(jobs[i].what+' ('+sbErrMsg(r)+')');});
      if(bad.length)toast('⚠️ Равнение/Главна каса НЕ се затвориха: '+bad.join('; '),'#dc2626');
      fin();
    });
  }).catch(function(){fin();});
}

/* Банер „върнат за корекция" над картите на Главна каса и Равнение.
   Условието е СТАТУСЪТ, не наличието на return_reason: saveGlavna() и
   saveZoborot() записват status:'draft', но оставят return_reason попълнено,
   тоест по причината банерът би висял завинаги след първия запис. */
function kasaReturnedBanner(o){
  if(!o||o.status!=='returned')return '';
  return '<div style="background:#fee2e2;border:2px solid #dc2626;border-radius:8px;padding:12px 14px;margin-bottom:14px;">'+
    '<div style="font-size:13px;font-weight:700;color:#991b1b;margin-bottom:4px;">↩ Върнат за корекция</div>'+
    '<div style="font-size:12px;color:#9a3412;"><b>Причина:</b> '+esc(o.return_reason||'')+
      ' &nbsp;·&nbsp; върнато от '+esc(o.returned_by||'')+
      (o.returned_at?' на '+fmtDate(String(o.returned_at).slice(0,10)):'')+'</div>'+
    '</div>';
}

/* ═══════════════════════════════════════════════════════════════
   ГЛАВНА КАСА
═══════════════════════════════════════════════════════════════ */
function renderGlavna(){
  var wrap=document.getElementById('mod-kasa');if(!wrap)return;
  var todayStr=kasaActiveDate();
  var todayRep=kasaReports.filter(function(r){return r.date===todayStr;});
  var g=kasaGlavna||{};
  /* 'returned' е редактируем също като 'draft' — иначе връщането за корекция
     ЗАКЛЮЧВА документа вместо да го отключва и магазинът остава без изход:
     „Разключи" е само за admin/accounting. */
  var isDraft=!g.id||(g.status==='draft')||(g.status==='returned');
  var canEdit=['kasa','manager','admin','accounting'].indexOf(currentUser.role)>=0;
  /* Manager/kasa/admin могат да пишат САМО докато Главна каса е чернова (незаключена) */
  var canInput=['kasa','manager','admin'].indexOf(currentUser.role)>=0 && isDraft;
  var canConfirmGlavna=['kasa','manager','admin'].indexOf(currentUser.role)>=0;
  var canUnlockGlavna=['admin','accounting'].indexOf(currentUser.role)>=0;

  /* Сборна таблица по деноминации: ПОС1 + ПОС2 + ПОС3 + Главна */
  function sumDenom(v){
    var posSum=0;
    todayRep.forEach(function(r){posSum+=parseInt(r[DENOM_KEY[v]])||0;});
    var gl=parseInt(g[DENOM_KEY[v]])||0;
    var total=posSum+gl;
    return {pos:posSum,gl:gl,total:total,sum:Math.round(total*v*100)/100};
  }

  /* Изчисли общо налични (всички ПОС + Главна) */
  var totalCounted=0;
  ALL_DENOM.forEach(function(v){
    var d=sumDenom(v);totalCounted+=d.sum;
  });
  totalCounted=Math.round(totalCounted*100)/100;
  var slujebno=parseFloat(g.slujebno)||0;
  var sapBalance=parseFloat(g.sap_balance)||0;
  var razlika=Math.round((totalCounted+slujebno-sapBalance)*100)/100;

  /* Инкасо от ПОС отчети */
  var totalInkaso=0;
  todayRep.forEach(function(r){totalInkaso+=calcInkaso(r);});

  /* Сборна таблица инкасо */
  function inkSum(v){
    var s=0;todayRep.forEach(function(r){s+=parseInt(r['inkaso_'+v])||0;});
    return s;
  }

  var html='<div class="page">'+
    '<div class="pg-title">💰 Каса</div>'+
    '<div class="pg-sub">'+esc(currentUser.store_name)+' — Главна каса</div>'+
    kasaTabBar()+
    kasaWorkDayBar()+
    kasaReturnedBanner(g)+

    /* Сборна таблица деноминации */
    '<div class="card" style="margin-bottom:14px;">'+
    '<div class="card-title">📊 Обобщение по купюри — '+fmtDate(todayStr)+'</div>'+
    '<div class="tbl-wrap tbl-compact tbl-auto"><table style="font-size:12px;">'+
    '<thead><tr>'+
      '<th>Ном.</th>'+
      todayRep.map(function(r){return '<th style="text-align:center;">ПОС '+r.pos_number+'</th>';}).join('')+
      '<th style="text-align:center;background:#fef9c3;">Главна</th>'+
      '<th style="text-align:center;">Общо бр.</th>'+
      '<th style="text-align:right;">Сума</th>'+
    '</tr></thead><tbody>'+
    ALL_DENOM.map(function(v){
      var d=sumDenom(v);
      var glInput=canInput?
        '<input type="number" min="0" id="gl-'+DENOM_KEY[v]+'" value="'+(parseInt(g[DENOM_KEY[v]])||0)+'" oninput="glavnaLiveCalc()" style="width:55px;text-align:center;border:1.5px solid #e2e8f0;border-radius:4px;font-family:DM Mono,monospace;font-size:12px;padding:2px 4px;background:#fffbeb;">':
        '<span style="font-family:DM Mono,monospace;">'+(parseInt(g[DENOM_KEY[v]])||0)+'</span>';
      return '<tr style="border-bottom:1px solid #f1f5f9;">'+
        '<td style="font-weight:600;text-align:right;padding:4px 10px;">'+v+'</td>'+
        todayRep.map(function(r){return '<td style="text-align:center;font-family:DM Mono,monospace;padding:4px 8px;">'+(parseInt(r[DENOM_KEY[v]])||0)+'</td>';}).join('')+
        '<td style="text-align:center;background:#fffbeb;padding:4px 6px;">'+glInput+'</td>'+
        '<td style="text-align:center;font-family:DM Mono,monospace;font-weight:600;padding:4px 8px;" id="gl-total-'+DENOM_KEY[v]+'">'+d.total+'</td>'+
        '<td style="text-align:right;font-family:DM Mono,monospace;padding:4px 10px;" id="gl-sum-'+DENOM_KEY[v]+'">'+d.sum.toFixed(2)+'</td>'+
      '</tr>';
    }).join('')+
    '<tr style="border-top:2px solid #e2e8f0;font-weight:700;background:#f8fafc;">'+
      '<td colspan="'+(1+todayRep.length)+'">ОБЩО НАЛИЧНИ</td>'+
      '<td></td><td></td>'+
      '<td style="text-align:right;font-family:DM Mono,monospace;font-size:14px;" id="gl-total-counted">'+totalCounted.toFixed(2)+' EUR</td>'+
    '</tr>'+
    '</tbody></table></div></div>'+

    /* Инкасо summary — деноминации като ориентир */
    '<div class="card" style="margin-bottom:14px;border-top:3px solid #d97706;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">'+
      '<div class="card-title" style="margin:0;">📤 Изведени за инкасо — по деноминации</div>'+
      '<div style="font-size:11px;color:#d97706;font-weight:600;">Ориентир за инкасиране</div>'+
    '</div>'+
    '<div class="tbl-wrap tbl-compact tbl-auto"><table style="font-size:12px;">'+
    '<thead><tr>'+
      '<th style="text-align:right;">Ном.</th>'+
      todayRep.map(function(r){return '<th style="text-align:center;">ПОС '+r.pos_number+'</th>';}).join('')+
      '<th style="text-align:center;">Общо бр.</th>'+
      '<th style="text-align:right;background:#fef3c7;">Сума EUR</th>'+
    '</tr></thead><tbody>'+
    (function(){
      var rows='';var tot=0;
      INKASO_DENOM.forEach(function(v){
        var qtys=todayRep.map(function(r){return parseInt(r['inkaso_'+v])||0;});
        var total=qtys.reduce(function(a,b){return a+b;},0);
        var sum=Math.round(total*v*100)/100; tot+=sum;
        rows+='<tr style="border-bottom:1px solid #f1f5f9;">'+
          '<td style="text-align:right;padding:5px 10px;font-weight:700;">'+v+' EUR</td>'+
          qtys.map(function(q){return '<td style="text-align:center;padding:5px 8px;font-family:DM Mono,monospace;">'+(q||'—')+'</td>';}).join('')+
          '<td style="text-align:center;font-family:DM Mono,monospace;font-weight:600;">'+total+'</td>'+
          '<td style="text-align:right;padding:5px 10px;font-family:DM Mono,monospace;background:#fffbeb;font-weight:'+(total>0?'700':'400')+';color:'+(total>0?'#92400e':'#94a3b8')+';font-size:'+(total>0?'13':'12')+'px;">'+sum.toFixed(2)+'</td>'+
        '</tr>';
      });
      tot=Math.round(tot*100)/100;
      rows+='<tr style="border-top:2px solid #d97706;background:#fef3c7;font-weight:700;">'+
        '<td colspan="'+(1+todayRep.length)+'" style="padding:6px 10px;">ОБЩО ЗА ИНКАСО</td>'+
        '<td></td>'+
        '<td style="text-align:right;padding:6px 10px;font-family:DM Mono,monospace;font-size:14px;">'+tot.toFixed(2)+' EUR</td>'+
      '</tr>';
      return rows;
    })()+
    '</tbody></table></div></div>'+

    /* Жълти полета — ръчно въвеждане */
    '<div class="card" style="margin-bottom:14px;background:#fffbeb;border-color:#f0c940;">'+
    '<div class="card-title" style="color:#92400e;">⭐ Ръчно въвеждане (жълти полета)</div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px;">'+
      '<div><label class="fl">Служебно въведени (EUR)</label>'+
        (canInput?
          '<input type="number" step="0.01" class="fi" id="gl-slujebno" value="'+(g.slujebno||0)+'" oninput="glavnaLiveCalc()" style="background:#fffbeb;">':
          '<div class="fi" style="background:#f9f8f6;">'+(g.slujebno||0)+'</div>')+
      '</div>'+
      '<div><label class="fl">Наличност SAP (EUR)</label>'+
        (canInput?
          '<input type="number" step="0.01" class="fi" id="gl-sap" value="'+(g.sap_balance||0)+'" oninput="glavnaLiveCalc()" style="background:#fffbeb;">':
          '<div class="fi" style="background:#f9f8f6;">'+(g.sap_balance||0)+'</div>')+
      '</div>'+
      '<div style="display:flex;flex-direction:column;justify-content:flex-end;gap:6px;">'+
        (canInput?
          '<div style="display:flex;gap:6px;">'+
            '<button id="k-btn-glavna-save" onclick="saveGlavna()" class="btn btn-green" style="margin-top:20px;">💾 Запази</button>'+
            (g.id&&canConfirmGlavna?'<button id="k-btn-glavna-confirm" onclick="confirmGlavna()" style="margin-top:20px;border:1px solid #16a34a;background:#f0fdf4;color:#16a34a;border-radius:6px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer;">✅ Потвърди</button>':'')+
          '</div>':
          '<div style="display:flex;align-items:center;gap:8px;margin-top:20px;">'+
            '<span style="font-size:12px;color:#16a34a;font-weight:600;">✅ Потвърдена — заключена</span>'+
            (canUnlockGlavna?'<button onclick="unlockGlavna()" style="border:1px solid #d97706;background:#fffbeb;color:#d97706;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer;">🔓 Разключи</button>':'')+
          '</div>')+
      '</div>'+
    '</div></div>'+

    /* Финален резултат */
    '<div class="card" style="background:#f8fafc;">'+
    '<div class="card-title">📊 Краен резултат</div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:10px;">'+
      '<div style="text-align:center;padding:12px;border-radius:8px;background:#f0fdf4;">'+
        '<div style="font-size:10px;color:#166534;text-transform:uppercase;margin-bottom:4px;">Общо налични</div>'+
        '<div style="font-size:15px;font-weight:700;font-family:DM Mono,monospace;color:#166534;" id="gl-r-counted">'+totalCounted.toFixed(2)+' EUR</div>'+
      '</div>'+
      '<div style="text-align:center;padding:12px;border-radius:8px;background:#fef9c3;">'+
        '<div style="font-size:10px;color:#92400e;text-transform:uppercase;margin-bottom:4px;">Служебно въведени</div>'+
        '<div style="font-size:15px;font-weight:700;font-family:DM Mono,monospace;color:#92400e;" id="gl-r-slujebno">'+slujebno.toFixed(2)+' EUR</div>'+
      '</div>'+
      '<div style="text-align:center;padding:12px;border-radius:8px;background:#eff6ff;">'+
        '<div style="font-size:10px;color:#1e40af;text-transform:uppercase;margin-bottom:4px;">Наличност SAP</div>'+
        '<div style="font-size:15px;font-weight:700;font-family:DM Mono,monospace;color:#1e40af;" id="gl-r-sap">'+sapBalance.toFixed(2)+' EUR</div>'+
      '</div>'+
      '<div style="text-align:center;padding:12px;border-radius:8px;border:2px solid '+razCol(razlika)+';background:'+(razlika<0?'#fff5f5':razlika>0?'#fffbeb':'#f0fdf4')+';">'+
        '<div style="font-size:10px;text-transform:uppercase;margin-bottom:4px;color:'+razCol(razlika)+';">РАЗЛИКА</div>'+
        '<div style="font-size:20px;font-weight:700;font-family:DM Mono,monospace;color:'+razCol(razlika)+';" id="gl-r-razlika">'+(razlika<0?'– ':'')+Math.abs(razlika).toFixed(2)+' EUR</div>'+
      '</div>'+
    '</div></div>'+
  '</div>';

  wrap.innerHTML=html; kasaDirtyTrack(wrap);
}

/* ─── ГЛАВНА КАСА LIVE CALC ──────────────────────────────────── */
function glavnaLiveCalc(){
  var todayStr=kasaActiveDate();
  var todayRep=kasaReports.filter(function(r){return r.date===todayStr;});
  var g={};
  ALL_DENOM.forEach(function(v){
    var el=document.getElementById('gl-'+DENOM_KEY[v]);
    g[DENOM_KEY[v]]=el?parseInt(el.value)||0:0;
  });

  var total=0;
  ALL_DENOM.forEach(function(v){
    var posQty=0;
    todayRep.forEach(function(r){posQty+=parseInt(r[DENOM_KEY[v]])||0;});
    var glQty=g[DENOM_KEY[v]]||0;
    var combined=posQty+glQty;
    var sum=Math.round(combined*v*100)/100;
    total+=sum;
    var te=document.getElementById('gl-total-'+DENOM_KEY[v]);
    var se=document.getElementById('gl-sum-'+DENOM_KEY[v]);
    if(te)te.textContent=combined;
    if(se)se.textContent=sum.toFixed(2);
  });
  total=Math.round(total*100)/100;

  var slujebno=parseFloat((document.getElementById('gl-slujebno')||{}).value)||0;
  var sap=parseFloat((document.getElementById('gl-sap')||{}).value)||0;
  var razlika=Math.round((total+slujebno-sap)*100)/100;

  var set=function(id,v,sfx){ var el=document.getElementById(id); if(el)el.textContent=(v<0?'– ':'')+Math.abs(v).toFixed(2)+(sfx||''); };
  set('gl-total-counted',total,' EUR');
  set('gl-r-counted',total,' EUR');
  set('gl-r-slujebno',slujebno,' EUR');
  set('gl-r-sap',sap,' EUR');
  var rEl=document.getElementById('gl-r-razlika');
  if(rEl){rEl.textContent=(razlika<0?'– ':'')+Math.abs(razlika).toFixed(2)+' EUR';rEl.style.color=razCol(razlika);}
}

/* Общо налични за Главна каса: купюрите на ВСИЧКИ ПОС отчети за работния
   ден + колона „Главна“ (g). Същата сметка като sumDenom() в renderGlavna()
   и glavnaLiveCalc() — закръгляне по номинал, после сбор. */
function glavnaAllCounted(g){
  var d=kasaActiveDate();
  return glavnaCountedFrom(g,kasaReports.filter(function(r){return r.date===d;}));
}
/* Същото за произволни ПОС отчети (reps = отчетите за обекта и датата на g).
   Ползва го и Excel износът в history.js — една формула, не две. */
function glavnaCountedFrom(g,reps){
  var total=0;
  ALL_DENOM.forEach(function(v){
    var q=parseInt(g[DENOM_KEY[v]])||0;
    reps.forEach(function(r){q+=parseInt(r[DENOM_KEY[v]])||0;});
    total+=Math.round(q*v*100)/100;
  });
  return Math.round(total*100)/100;
}
/* РАЗЛИКА на Главна каса като на екрана: общо налични + служебно − SAP. */
function glavnaRazlikaFrom(g,reps){
  return Math.round((glavnaCountedFrom(g,reps)+(parseFloat(g.slujebno)||0)-(parseFloat(g.sap_balance)||0))*100)/100;
}

/* ─── SAVE ГЛАВНА КАСА ───────────────────────────────────────── */
function saveGlavna(){
  if(kasaGlavna&&kasaGlavna.status==='confirmed'){toast('Потвърдената Главна каса не може да се редактира — първо я разключи','#dc2626');return;}
  var p={store_name:currentUser.store_name,date:kasaActiveDate(),status:'draft'};
  ALL_DENOM.forEach(function(v){
    var el=document.getElementById('gl-'+DENOM_KEY[v]);
    p[DENOM_KEY[v]]=el?parseInt(el.value)||0:0;
    p.counted_cash=(parseFloat(p.counted_cash)||0)+Math.round((p[DENOM_KEY[v]]||0)*v*100)/100;
  });
  p.counted_cash=Math.round((p.counted_cash||0)*100)/100;
  var sEl=document.getElementById('gl-slujebno');
  var sapEl=document.getElementById('gl-sap');
  p.slujebno=sEl?parseFloat(sEl.value)||0:0;
  p.sap_balance=sapEl?parseFloat(sapEl.value)||0:0;
  /* counted_cash остава САМО колона „Главна“ — така го четат печатът
     („Главна налични“) и дневният преглед в kasa-docs.js. Разликата обаче е
     тази от екрана: всички ПОС отчети за деня + Главна (renderGlavna /
     glavnaLiveCalc). До 06.11.2026 се записваше само от Главна и в базата
     стоеше напр. −3836,05 при 0,10 на екрана (Карлово, 05.11.2026). */
  p.razlika=Math.round((glavnaAllCounted(p)+p.slujebno-p.sap_balance)*100)/100;

  var LOCK='glavna-save', BTN='k-btn-glavna-save';
  if(!kasaLock(LOCK,BTN))return;
  var gq='store_name=eq.'+encodeURIComponent(p.store_name)+'&date=eq.'+p.date;
  /* kasaUpsert, не sbPost: уникалният индекс (store_name, date) връща 409 при
     втори запис и без него човекът вижда „Грешка при запис" върху съвсем
     редовно действие. */
  var req=kasaGlavna?
    sbPatch('kasa_glavna','id=eq.'+kasaGlavna.id,p):
    kasaUpsert('kasa_glavna',gq,p);
  req.then(function(res){
    kasaUnlock(LOCK,BTN);
    if(!res.ok){toast('Грешка при запис','#dc2626');return;}
    toast('💾 Главна каса е запазена!');
    /* Reload */
    kasaDayGet('kasa_glavna',p.store_name,p.date).then(function(data){
      kasaGlavna=(Array.isArray(data)&&data.length)?data[0]:null;
      renderGlavna();
    }).catch(kasaApiCatch);
  });
}

function confirmGlavna(){
  if(!kasaGlavna||!kasaGlavna.id){toast('Първо запази Главна каса','#dc2626');return;}
  if(kasaGlavna.status==='confirmed'){toast('Вече е потвърдена','#d97706');return;}
  if(!confirm('Потвърди Главна каса? След потвърждението не може да се редактира.'))return;
  var LOCK='glavna-confirm', BTN='k-btn-glavna-confirm';
  if(!kasaLock(LOCK,BTN))return;
  sbPatch('kasa_glavna','id=eq.'+kasaGlavna.id,{
    status:'confirmed',
    confirmed_at:new Date().toISOString(),
    confirmed_by:currentUser.display_name||currentUser.email
  }).then(function(res){
    kasaUnlock(LOCK,BTN);
    if(!res.ok){toast('Грешка при потвърждаване','#dc2626');return;}
    toast('✅ Главна каса е потвърдена и заключена!');
    kasaDayGet('kasa_glavna',currentUser.store_name,kasaActiveDate()).then(function(data){
      kasaGlavna=(Array.isArray(data)&&data.length)?data[0]:null;
      renderGlavna();
    }).catch(kasaApiCatch);
  });
}

function unlockGlavna(){
  if(!kasaGlavna||!kasaGlavna.id)return;
  if(!confirm('Разключи Главна каса за редакция? Статусът ще се върне на Чернова.'))return;
  sbPatch('kasa_glavna','id=eq.'+kasaGlavna.id,{status:'draft',confirmed_at:null,confirmed_by:null}).then(function(res){
    if(!res.ok){toast('Грешка','#dc2626');return;}
    toast('🔓 Главна каса е разключена за редакция.');
    kasaDayGet('kasa_glavna',currentUser.store_name,kasaActiveDate()).then(function(data){
      kasaGlavna=(Array.isArray(data)&&data.length)?data[0]:null;
      renderGlavna();
    }).catch(kasaApiCatch);
  });
}


/* ═══════════════════════════════════════════════════════════════
   РАЗПЕЧАТВАНЕ НА ПЪЛЕН ОТЧЕТ
═══════════════════════════════════════════════════════════════ */
function printKasaReport(){
  var todayStr=kasaActiveDate();
  var reps=kasaReports.filter(function(r){return r.date===todayStr;});

  if(!reps.length){toast('Няма отчети за тази дата','#dc2626');return;}

  /* Зареждаме zoborot, glavna и документи директно от базата */
  var own=currentUser.store_name;
  Promise.all([
    kasaDayGet('kasa_zoborot',own,todayStr),
    kasaDayGet('kasa_glavna',own,todayStr),
    kasaDayGet('kasa_documents',own,todayStr)
  ]).then(function(res){
    zoborotData=(Array.isArray(res[0])&&res[0].length)?res[0][0]:null;
    var gl=(Array.isArray(res[1])&&res[1].length)?res[1][0]:null;
    var g=gl||{};
    var docs=Array.isArray(res[2])?res[2]:[];
    _doPrintKasaReport(todayStr,reps,gl,g,docs);
  }).catch(function(e){
    /* kasa-api: без главна, равнение и документи печатът би излъгал — не се прави. */
    if(e&&e.kasaApi)return;
    console.error('Print load error:',e);
    _doPrintKasaReport(todayStr,reps,null,{},[]);
  });
}

function _doPrintKasaReport(todayStr,reps,gl,g,docs){

  var BILLS=[500,200,100,50,20,10,5,2,1];
  var COINS=[0.5,0.2,0.1,0.05,0.02,0.01];
  var INKASO_D=[500,200,100,50,20,10,5];
  var DK={'500':'bills_500','200':'bills_200','100':'bills_100','50':'bills_50',
          '20':'bills_20','10':'bills_10','5':'bills_5','2':'bills_2','1':'bills_1',
          '0.5':'coins_50','0.2':'coins_20','0.1':'coins_10',
          '0.05':'coins_5','0.02':'coins_2','0.01':'coins_1'};

  function fm(v){var n=parseFloat(v)||0;return(n<0?'– ':'')+Math.abs(n).toFixed(2)+' EUR';}
  function rc(v){var n=parseFloat(v)||0;return n===0?'razlika-pos':n<0?'razlika-neg':'razlika-warn';}
  function statusTag(s){
    if(s==='confirmed')return '<span class="tag tag-confirmed">✅ Потвърден</span>';
    if(s==='returned') return '<span class="tag tag-returned">↩ Върнат за корекция</span>';
    return '<span class="tag tag-draft">✏️ Чернова</span>';
  }
  function calcCounted2(r){
    var s=0; BILLS.concat(COINS).forEach(function(v){s+=Math.round((parseInt(r[DK[String(v)]])||0)*v*100)/100;});
    return Math.round(s*100)/100;
  }
  function calcInk2(r){
    var s=0; INKASO_D.forEach(function(v){s+=(parseInt(r['inkaso_'+v])||0)*v;});
    return Math.round(s*100)/100;
  }

  var tTurn=0,tCash=0,tCard=0,tRaz=0,tInkaso=0;
  reps.forEach(function(r){
    tTurn+=parseFloat(r.total_turnover)||0; tCash+=parseFloat(r.cash_turnover)||0;
    tCard+=parseFloat(r.card_turnover)||0;
    tRaz+=parseFloat(r.razlika)||0; tInkaso+=calcInk2(r);
  });

  /* ПОС детайл */
  var posHTML=reps.map(function(r){
    var ink=calcInk2(r); var counted=calcCounted2(r); var raz=parseFloat(r.razlika)||0;
    return '<div class="card">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">'+
        '<h3>ПОС '+esc(String(r.pos_number||''))+' — Каса '+esc(String(r.kasa_number||''))+' — '+esc(r.cashier_name||'')+'</h3>'+
        statusTag(r.status)+
      '</div>'+
      '<div class="grid3" style="margin-bottom:10px;">'+
        '<div class="metric"><div class="metric-lbl">Общ оборот</div><div class="metric-val">'+fm(r.total_turnover)+'</div></div>'+
        '<div class="metric"><div class="metric-lbl">В брой</div><div class="metric-val">'+fm(r.cash_turnover)+'</div></div>'+
        '<div class="metric"><div class="metric-lbl">Карта</div><div class="metric-val">'+fm(r.card_turnover)+'</div></div>'+
      '</div>'+
      '<div class="grid2">'+
        '<div><h3>Отчетени купюри</h3><table><thead><tr><th>Ном.</th><th>Брой</th><th>Сума</th></tr></thead><tbody>'+
        BILLS.concat(COINS).map(function(v){
          var k=DK[String(v)]; var qty=parseInt(r[k])||0; if(!qty)return '';
          return '<tr><td>'+v+' EUR</td><td style="text-align:center;font-family:monospace;">'+qty+'</td>'+
            '<td style="text-align:right;font-family:monospace;">'+(Math.round(qty*v*100)/100).toFixed(2)+'</td></tr>';
        }).join('')+
        '<tr style="font-weight:700;background:#f0fdf4;"><td colspan="2">Общо налични</td>'+
          '<td style="text-align:right;font-family:monospace;">'+counted.toFixed(2)+'</td></tr>'+
        '</tbody></table></div>'+
        '<div><h3>Инкасо & Резултат</h3>'+
        '<table><thead><tr><th>Ном.</th><th>Брой</th><th>Сума</th></tr></thead><tbody>'+
        INKASO_D.map(function(v){
          var qty=parseInt(r['inkaso_'+v])||0; if(!qty)return '';
          return '<tr><td>'+v+' EUR</td><td style="text-align:center;">'+qty+'</td>'+
            '<td style="text-align:right;font-family:monospace;">'+(qty*v).toFixed(2)+'</td></tr>';
        }).join('')+
        '<tr style="font-weight:700;"><td colspan="2">Общо инкасо</td>'+
          '<td style="text-align:right;font-family:monospace;">'+ink.toFixed(2)+'</td></tr>'+
        '</tbody></table>'+
        '<table style="margin-top:8px;"><tbody>'+
        '<tr><td>Сторна</td><td style="text-align:right;font-family:monospace;">'+fm(r.storna_total)+'</td></tr>'+
        '<tr><td>В брой (отчет)</td><td style="text-align:right;font-family:monospace;">'+fm(r.cash_turnover)+'</td></tr>'+
        '<tr><td>Налични (броени)</td><td style="text-align:right;font-family:monospace;">'+fm(r.counted_cash)+'</td></tr>'+
        '<tr style="font-weight:700;border-top:2px solid #e2e8f0;"><td>РАЗЛИКА</td>'+
          '<td style="text-align:right;font-family:monospace;" class="'+rc(raz)+'">'+fm(raz)+'</td></tr>'+
        '</tbody></table></div>'+
      '</div></div>';
  }).join('');

  /* Главна каса */
  /* allCounted = купюри от всички ПОС + Главна каса */
  var allCounted=0;
  BILLS.concat(COINS).forEach(function(v){
    var k=DK[String(v)];
    var posQty=0;reps.forEach(function(r){posQty+=parseInt(r[k])||0;});
    var glQty=gl?(parseInt(g[k])||0):0;
    allCounted=Math.round((allCounted+(posQty+glQty)*v)*100)/100;
  });
  var glRazlika=Math.round((allCounted+(parseFloat(g.slujebno)||0)-(parseFloat(g.sap_balance)||0))*100)/100;
  var glHTML=gl?'<div class="card">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">'+
      '<h3 style="margin:0;">Главна каса</h3>'+statusTag(g.status||'draft')+
    '</div>'+
    '<div class="grid2">'+
      '<div><table><thead><tr><th>Ном.</th><th>Брой</th><th>Сума</th></tr></thead><tbody>'+
      BILLS.concat(COINS).map(function(v){
        var k=DK[String(v)]; var qty=parseInt(g[k])||0; if(!qty)return '';
        return '<tr><td>'+v+' EUR</td><td style="text-align:center;">'+qty+'</td>'+
          '<td style="text-align:right;font-family:monospace;">'+(Math.round(qty*v*100)/100).toFixed(2)+'</td></tr>';
      }).join('')+
      '<tr style="font-weight:700;background:#f0fdf4;"><td colspan="2">Главна налични</td>'+
        '<td style="text-align:right;font-family:monospace;">'+fm(g.counted_cash)+'</td></tr>'+
      '</tbody></table></div>'+
      '<div><table><tbody>'+
      '<tr><td>Общо налични (ПОС + Главна)</td><td style="text-align:right;font-family:monospace;">'+fm(allCounted)+'</td></tr>'+
      '<tr><td>Служебно въведени</td><td style="text-align:right;font-family:monospace;">'+fm(g.slujebno)+'</td></tr>'+
      '<tr><td>Наличност SAP</td><td style="text-align:right;font-family:monospace;">'+fm(g.sap_balance)+'</td></tr>'+
      '<tr style="font-weight:700;border-top:2px solid #e2e8f0;"><td>РАЗЛИКА</td>'+
        '<td style="text-align:right;font-family:monospace;" class="'+rc(glRazlika)+'">'+fm(glRazlika)+'</td></tr>'+
      '</tbody></table></div>'+
    '</div></div>':
    '<div class="card" style="color:#94a3b8;text-align:center;padding:20px;">Главна каса — не е попълнена</div>';

  /* Купюрен опис обобщен */
  var ALL_D2=BILLS.concat(COINS);
  var grandTotalDenom=0;
  var denomSummaryHTML='<div class="card"><h2>💵 Отчетени купюри по ПОС + Главна каса</h2>'+
    '<table><thead><tr>'+
    '<th>Ном.</th>'+
    reps.map(function(r){return '<th style="text-align:center;">ПОС '+esc(String(r.pos_number||''))+
      '<br><span style="font-weight:400;font-size:8pt;">'+esc(r.cashier_name||'')+'</span></th>';}).join('')+
    (gl?'<th style="text-align:center;background:#92400e;color:#fff;">Главна</th>':'')+
    '<th style="text-align:center;">Общо бр.</th>'+
    '<th style="text-align:right;">Сума</th>'+
    '</tr></thead><tbody>';
  ALL_D2.forEach(function(v){
    var k=DK[String(v)];
    var posQtys=reps.map(function(r){return parseInt(r[k])||0;});
    var posTotal=posQtys.reduce(function(a,b){return a+b;},0);
    var glQ=gl?(parseInt(g[k])||0):0;
    var total=posTotal+glQ; var sum=Math.round(total*v*100)/100;
    grandTotalDenom=Math.round((grandTotalDenom+sum)*100)/100;
    if(total===0)return;
    denomSummaryHTML+='<tr>'+
      '<td style="text-align:right;font-weight:600;font-family:monospace;">'+v+'</td>'+
      posQtys.map(function(q){return '<td style="text-align:center;font-family:monospace;">'+(q||'—')+'</td>';}).join('')+
      (gl?'<td style="text-align:center;font-family:monospace;color:#92400e;">'+(glQ||'—')+'</td>':'')+
      '<td style="text-align:center;font-weight:700;font-family:monospace;">'+total+'</td>'+
      '<td style="text-align:right;font-family:monospace;">'+sum.toFixed(2)+' EUR</td>'+
    '</tr>';
  });
  denomSummaryHTML+=
    '<tr style="border-top:2px solid #0f172a;background:#f0fdf4;font-weight:700;">'+
      '<td style="padding:6px 8px;">ОБЩА КАСОВА НАЛИЧНОСТ</td>'+
      reps.map(function(){return '<td></td>';}).join('')+
      (gl?'<td></td>':'')+
      '<td></td>'+
      '<td style="text-align:right;font-family:monospace;font-size:12pt;color:#0f172a;">'+grandTotalDenom.toFixed(2)+' EUR</td>'+
    '</tr>'+
  '</tbody></table></div>';

  /* Равнение */
  var zob=zoborotData||null;
  var zobHTML=zob?'<div class="card">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">'+
      '<h3 style="margin:0;">Равнение на оборота (POS Zoborot)</h3>'+statusTag(zob.status||'draft')+
    '</div>'+
    '<div class="grid2">'+
      '<div><h3>POS данни</h3><table><tbody>'+
      '<tr><td>В брой EUR (BGN)</td><td style="text-align:right;font-family:monospace;">'+fm(zob.cash_bgn)+'</td></tr>'+
      '<tr><td>В брой EUR</td><td style="text-align:right;font-family:monospace;">'+fm(zob.cash_eur)+'</td></tr>'+
      '<tr><td>Карта EUR</td><td style="text-align:right;font-family:monospace;">'+fm(zob.card_eur)+'</td></tr>'+
      '<tr><td>Банков път EUR</td><td style="text-align:right;font-family:monospace;">'+fm(zob.bank_eur)+'</td></tr>'+
      '<tr><td>Ваучери EUR</td><td style="text-align:right;font-family:monospace;">'+fm(zob.voucheri)+'</td></tr>'+
      '<tr style="font-weight:700;"><td>POS оборот (без банков)</td><td style="text-align:right;font-family:monospace;">'+fm(zob.pos_no_bank)+'</td></tr>'+
      '</tbody></table></div>'+
      '<div><h3>Фискални устройства</h3>'+
      '<table><thead><tr><th>ФУ</th><th>Общ</th><th>Сторно</th><th>Чист</th></tr></thead><tbody>'+
      [1,2,3].map(function(n){
        return '<tr><td><b>ФУ '+n+'</b></td>'+
          '<td style="font-family:monospace;">'+fm(zob['fu'+n+'_gross'])+'</td>'+
          '<td style="font-family:monospace;">'+fm(zob['fu'+n+'_discount'])+'</td>'+
          '<td style="font-family:monospace;font-weight:700;">'+fm(zob['fu'+n+'_net'])+'</td></tr>';
      }).join('')+
      '<tr style="font-weight:700;border-top:2px solid #e2e8f0;"><td colspan="3">Общо ФУ нетен</td>'+
        '<td style="font-family:monospace;">'+fm(zob.fu_total_net)+'</td></tr>'+
      '</tbody></table>'+
      '<div style="margin-top:10px;padding:10px;border-radius:6px;border:2px solid '+(parseFloat(zob.razlika)===0?'#16a34a':'#dc2626')+';text-align:center;">'+
        '<div style="font-size:8.5pt;text-transform:uppercase;color:#6b7280;">РАЗЛИКА</div>'+
        '<div style="font-size:16pt;font-weight:700;font-family:monospace;" class="'+rc(zob.razlika)+'">'+fm(zob.razlika)+'</div>'+
      '</div>'+
    '</div></div>':
    '<div class="card" style="color:#94a3b8;text-align:center;padding:20px;">Равнение — не е попълнено</div>';

  /* Документи. kasa-api (R8): бутонът носи id на реда, а прозорецът на печата
     НЕ чете сам — праща id-то на основната страница (kasaOpenDocById,
     kasa-docs.js), която подписва през kasa-api. Без anon ключ в HTML-а. */
  var docsHTML = '';
  if(docs && docs.length){
    docsHTML = '<h2>📎 Документи</h2><div class="card">';
    docs.forEach(function(d){
      var isPdf=/\.pdf$/i.test(d.file_name||'');
      docsHTML+='<div class="doc-item">';
      docsHTML+='<span style="font-size:18px;">'+(isPdf?'📄':'🖼️')+'</span>';
      docsHTML+='<div style="flex:1;"><div style="font-size:10pt;font-weight:500;">'+esc(d.file_name||'')+'</div>';
      docsHTML+='<div style="font-size:8.5pt;color:#6b7280;">'+esc(d.doc_type||'')+' · '+esc(d.uploaded_by||'')+'</div></div>';
      docsHTML+='<button onclick="openDocFromPrint(\''+esc(d.id)+'\')" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:4px;padding:3px 10px;font-size:9pt;cursor:pointer;">Виж</button>';
      docsHTML+='</div>';
    });
    docsHTML += '</div>';
  }

  var win=window.open('','_blank','width=1100,height=800');
  win.document.write('<html><head><meta charset="UTF-8">'+
    '<title>Касов отчет — '+esc(currentUser.store_name)+' — '+fmtDate(todayStr)+'</title>'+
    '<style>'+
    '@page{size:A4;margin:12mm;}'+
    '*{box-sizing:border-box;margin:0;padding:0;}'+
    'body{font-family:Arial,sans-serif;font-size:10pt;color:#111;background:#f8fafc;}'+
    '.wrap{max-width:1050px;margin:0 auto;padding:16px;}'+
    '.header{background:#2f2f2f;color:#fff;padding:14px 20px;border-radius:8px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;}'+
    'h2{font-size:13pt;margin:14px 0 6px;color:#2f2f2f;border-bottom:2px solid #e2e8f0;padding-bottom:4px;}'+
    'h3{font-size:11pt;margin:10px 0 4px;color:#374151;}'+
    'table{width:100%;border-collapse:collapse;margin-bottom:10px;font-size:9.5pt;}'+
    'th{background:#2f2f2f;color:#fff;padding:4px 8px;text-align:left;font-size:9pt;}'+
    'td{padding:3px 8px;border-bottom:1px solid #e5e7eb;vertical-align:top;}'+
    'tr:nth-child(even) td{background:#f9fafb;}'+
    '.card{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:14px;margin-bottom:12px;}'+
    '.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px;}'+
    '.grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;}'+
    '.metric{border:1px solid #e2e8f0;border-radius:6px;padding:10px;text-align:center;}'+
    '.metric-val{font-size:16pt;font-weight:700;font-family:monospace;}'+
    '.metric-lbl{font-size:8pt;color:#6b7280;margin-bottom:4px;}'+
    '.tag{display:inline-block;padding:2px 8px;border-radius:20px;font-size:9pt;font-weight:600;}'+
    '.tag-draft{background:#fef3c7;color:#92400e;}'+
    '.tag-confirmed{background:#dcfce7;color:#14532d;}'+
    '.tag-returned{background:#fee2e2;color:#991b1b;}'+
    '.razlika-pos{color:#16a34a;}.razlika-neg{color:#dc2626;}.razlika-warn{color:#d97706;}'+
    '.doc-item{display:flex;align-items:center;gap:8px;padding:6px 8px;background:#f8fafc;border-radius:5px;margin-bottom:4px;border:1px solid #e2e8f0;}'+
    '@media print{.no-print{display:none!important;}button{display:none!important;}}'+
    '</style></head><body><div class="wrap">'+
    '<div class="header">'+
      '<div>'+
        '<div style="font-size:14pt;font-weight:700;">📋 Касов отчет — '+esc(currentUser.store_name)+'</div>'+
        '<div style="font-size:10pt;color:#9ca3af;margin-top:2px;">'+
          fmtDate(todayStr)+' · '+reps.length+' ПОС отчета · Изготвен: '+
          new Date().toLocaleString('bg-BG')+' от '+esc(currentUser.display_name||currentUser.email)+
        '</div>'+
      '</div>'+
      '<div class="no-print">'+
        '<button onclick="window.print()" style="border:none;background:#2563eb;color:#fff;border-radius:6px;padding:7px 14px;font-size:10pt;cursor:pointer;">🖨 Принтирай / PDF</button>'+
      '</div>'+
    '</div>'+
    '<div class="grid3" style="margin-bottom:14px;">'+
      '<div class="metric"><div class="metric-lbl">Общ оборот</div><div class="metric-val">'+fm(tTurn)+'</div></div>'+
      '<div class="metric"><div class="metric-lbl">Обща разлика ПОС</div><div class="metric-val '+rc(tRaz)+'">'+fm(tRaz)+'</div></div>'+
      '<div class="metric"><div class="metric-lbl">Общо инкасо</div><div class="metric-val">'+fm(tInkaso)+'</div></div>'+
    '</div>'+
    '<h2>ПОС Отчети</h2>'+posHTML+
    '<h2>Главна каса</h2>'+glHTML+
    denomSummaryHTML+
    '<h2>Равнение на оборота</h2>'+zobHTML+
    docsHTML+
    '</div>'+
    KASA_PRINT_DOC_SCRIPT+
    '</body></html>');
  win.document.close();
  setTimeout(function(){win.focus();},300);
}

/* ─── РАЗКЛЮЧВАНЕ (admin / accounting) ─────────────────────── */
function unlockKasaReport(id){
  if(!confirm('Разключи отчета за редакция? Статусът ще се върне на Чернова.'))return;
  sbPatch('kasa_reports','id=eq.'+id,{status:'draft',confirmed_at:null,confirmed_by:null}).then(function(res){
    if(!res.ok){toast('Грешка','#dc2626');return;}
    toast('🔓 Отчетът е разключен — може да се редактира');
    loadKasa();
  });
}



/* ─── ИСТОРИЯ ФИЛТРИ ────────────────────────────────────────── */
/* Ранг по статус, същият подход като stornoSortPriority() по-долу:
   върнатото отива най-отгоре, защото точно по него се работи. */
function histSortPriority(r){
  return r.status==='returned'?0:1;
}

/* Прозорец на История. Кърджали държи 118 записа и расте; магазинът работи
   по вчерашния ден, счетоводството връща в рамките на ден-два, останалото е
   шум, който се прескача всеки път.
   Смята се от местна дата, самостоятелно. Писано, когато today() от shared.js
   беше UTC и рано сутрин българско време (UTC+2/+3) връщаше ВЧЕРАШНА дата,
   тоест прозорецът тихо би се изместил с ден. От 13.09.2026 today() е местна
   (localDateISO) и histWindowStart() дава същото като днес минус 7 през нея —
   остава, за да не се пипа работещ код. */
var HIST_WINDOW_DAYS = 7;
function histWindowStart(){
  var d = new Date();
  d.setDate(d.getDate() - HIST_WINDOW_DAYS);
  /* Ред по ред същото като toLocalISO в bulletin.js, но нарочно НЕ се вика
     оттам: kasa.js досега не зависи от bulletin.js по никакъв повод и не бива
     да започне — двата файла ги държи заедно само редът в index.html, а това
     е обща помощна функция, кацнала в чужд модул. Първият опит със заемането
     ѝ счупи kasa-return-status.test.js, който зарежда kasa.js без bulletin.js:
     зависимостта е реална, не теоретична. */
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+
         String(d.getDate()).padStart(2,'0');
}
/* Върнатият отчет се показва ВИНАГИ, независимо от възрастта си: точно той е
   предметът на работата, а изчезне ли от екрана, магазинът няма никакъв
   признак, че съществува. Случаят с Дупница щеше да е точно такъв след
   седмица. */
function histInWindow(r){
  if(!r) return false;
  if(r.status==='returned') return true;
  return (r.date||'') >= histWindowStart();
}
function renderHistTable(rows) {
  if (!rows.length) return '<div style="text-align:center;padding:20px;color:#94a3b8;">Няма записи.</div>';
  var canConfirm = ['manager','admin','kasa'].indexOf(currentUser.role) >= 0;
  /* Сортирането е ТУК, а не в filterHistRep() или loadKasa(), за да важи и за
     филтрирания, и за нефилтрирания изглед, независимо в какъв ред идва
     масивът. kasaTab('glavna') прави kasaReports=other.concat(fresh) и залепя
     отчетите за активната дата НАКРАЯ; при 118 записа двата върнати отчета на
     Кърджали паднаха на позиции 117–118 и изчезнаха зад slice(0,60) — за
     магазина изглеждаше, че отчетите му са изтрити (жив тест 26.08.2026).
     Върху копие, защото rows идва от kasaReports и рендер не бива да
     пренарежда чужд масив. */
  var sorted = rows.slice().sort(function(a,b){
    var pr = histSortPriority(a)-histSortPriority(b);
    if (pr) return pr;
    var da = a.date||'', db = b.date||'';
    if (da !== db) return da < db ? 1 : -1;              /* дата низходящо */
    return (parseInt(a.pos_number)||0)-(parseInt(b.pos_number)||0); /* ПОС възходящо */
  });
  var h = '<div class="tbl-wrap tbl-compact tbl-auto"><table>'+
    '<thead><tr><th>Дата</th><th>ПОС</th><th>Касиер</th><th>В брой</th><th>Инкасо</th><th>Налични</th><th>Разлика</th><th>Статус</th><th></th></tr></thead><tbody>';
  sorted.slice(0,60).forEach(function(r){
    var canEdit = r.status==='draft' || r.status==='returned';
    var statusLabel = r.status==='confirmed'
      ? '<span style="background:#dcfce7;color:#14532d;padding:2px 7px;border-radius:20px;font-size:10px;font-weight:600;">✅ Потвърден</span>'
      : r.status==='returned'
      ? '<span class="kasa-hist-returned" title="'+escAttr('Причина: '+(r.return_reason||'—')+' · върнато от '+(r.returned_by||'—')+(r.returned_at?' на '+fmtDate(String(r.returned_at).slice(0,10)):''))+'" style="background:#fee2e2;color:#991b1b;padding:2px 7px;border-radius:20px;font-size:10px;font-weight:600;cursor:help;">↩ Върнат</span>'
      : '<span style="background:#fef3c7;color:#92400e;padding:2px 7px;border-radius:20px;font-size:10px;font-weight:600;">✏️ Чернова</span>';
    h += '<tr>'+
      '<td>'+fmtDate(r.date)+'</td>'+
      '<td>ПОС '+esc(String(r.pos_number||''))+'</td>'+
      '<td>'+esc(r.cashier_name||'')+'</td>'+
      '<td>'+fmtMoney(r.cash_turnover)+'</td>'+
      '<td>'+fmtMoney(calcInkaso(r))+'</td>'+
      '<td>'+fmtMoney(r.counted_cash)+'</td>'+
      '<td>'+moneyBadge(r.razlika)+'</td>'+
      '<td>'+statusLabel+'</td>'+
      '<td><div style="display:flex;gap:4px;">'+
        (canEdit?'<button onclick="editKasaReport(\''+r.id+'\')" style="border:1px solid #dc2626;background:#fee2e2;color:#dc2626;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✏️ Редактирай</button>':'')+
        (r.status==='draft'&&canConfirm?'<button id="k-btn-pos-confirm-'+r.id+'" onclick="confirmKasaReport(\''+r.id+'\')" style="border:1px solid #16a34a;background:#f0fdf4;color:#16a34a;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✅ Потвърди</button>':'')+
      '</div></td>'+
    '</tr>';
  });
  h += '</tbody></table></div>';
  if (rows.length > 60) h += '<div style="font-size:12px;color:#94a3b8;padding:8px 0;">Показани 60 от '+rows.length+' записа.</div>';
  return h;
}

function filterHistRep() {
  var dateVal = (document.getElementById('hist-date-filter')||{}).value || '';
  var statusVal = (document.getElementById('hist-status-filter')||{}).value || 'all';
  /* Без избрана дата — като таблицата горе: без отчетите на работния ден (те са в картата). С избрана дата
     търсенето обхваща ВСИЧКО: ако датата е равна на работния ден, резултатът се показва, не се крие. */
  var all = dateVal ? kasaReports.slice() : kasaReports.filter(function(r){ return r.date !== kasaActiveDate(); });
  var filtered = all.filter(function(r){
    if (dateVal && r.date !== dateVal) return false;
    if (statusVal !== 'all' && r.status !== statusVal) return false;
    /* Избраната дата НАДДЕЛЯВА над прозореца. Без това избор на стара дата
       връща празно и изглежда като липсващи данни, а не като действащо
       ограничение. */
    if (!dateVal && !histInWindow(r)) return false;
    return true;
  });
  var wrap = document.getElementById('hist-table-wrap');
  if (wrap) wrap.innerHTML = renderHistTable(filtered);
}

function clearHistFilter() {
  var df = document.getElementById('hist-date-filter');
  var sf = document.getElementById('hist-status-filter');
  if (df) df.value = '';
  if (sf) sf.value = 'all';
  filterHistRep();
}

/* ═══════════════════════════════════════════════════════════════
   РАВНЕНИЕ НА ОБОРОТА (Zoborot)
   ПОС данни от системата vs Фискални устройства (ФУ)
═══════════════════════════════════════════════════════════════ */
var zoborotData = null;

function loadZoborot(){
  var activeDate=kasaActiveDate();
  /* ПОС отчетите за деня — за подсказката под разликата (zoborotHint).
     Сливат се като в kasaTab('glavna'): другите дати остават, за деня — свежите.
     Двете идват от една заявка kasa-api day; грешка → червеният панел
     (kasaApiFailPanel), не „няма отчети“. */
  Promise.all([
    kasaDayGet('kasa_zoborot',currentUser.store_name,activeDate),
    kasaDayGet('kasa_reports',currentUser.store_name,activeDate,null,true)
  ]).then(function(res){
    var data=res[0];
    zoborotData=(Array.isArray(data)&&data.length)?data[0]:null;
    zoborotReportsOk=!!(res[1]&&res[1].ok);
    if(zoborotReportsOk){
      var other=kasaReports.filter(function(r){return r.date!==activeDate;});
      kasaReports=other.concat(res[1].rows);
    }
    renderZoborot();
  }).catch(function(e){if(kasaApiFailPanel(e))return;zoborotReportsOk=false;renderZoborot();});
}

/* Подсказка откъде идва разликата в Равнение: сравнява въведените ФУ с ПОС
   отчетите (kasa_reports) за деня. Само на екрана — не влиза в печат,
   История и имейли. '' = няма подсказка. zoborotReportsOk е false до
   успешно зареждане на отчетите — без тях подсказката мълчи. */
var zoborotReportsOk=false;
function zoborotHint(vals,reports){
  var EPS=0.005;
  function num(x){return parseFloat(x)||0;}
  function eq(a,b){return Math.abs(num(a)-num(b))<EPS;}
  function f(x){return num(x).toFixed(2).replace('.',',');}
  function kasaLbl(r,extra){
    var k=r.kasa_number!=null?r.kasa_number:r.pos_number;
    var parts=[];
    if(r.cashier_name) parts.push(r.cashier_name);
    if(extra) parts.push(extra);
    return 'каса '+k+(parts.length?' ('+parts.join(', ')+')':'');
  }
  reports=Array.isArray(reports)?reports:[];
  if(!reports.length) return 'Няма ПОС отчети за деня — няма с какво да се сравни.';
  var fu=(vals&&vals.fu)||[];
  var used=reports.map(function(){return false;});
  /* Първо маркираме отчетите, които вече съвпадат с някое ФУ. */
  fu.forEach(function(x){
    var g=num(x&&x.gross); if(g<=0) return;
    for(var i=0;i<reports.length;i++){
      if(!used[i]&&eq(g,reports[i].total_turnover)){used[i]=true;return;}
    }
  });
  for(var n=0;n<fu.length;n++){
    var g=num(fu[n]&&fu[n].gross); if(g<=0) continue;
    var ok=reports.some(function(r){return eq(g,r.total_turnover);});
    if(ok) continue;
    var cand=null,i;
    for(i=0;i<reports.length;i++){
      if(eq(reports[i].storna_total,fu[n].discount)){cand=reports[i];break;}
    }
    if(!cand) for(i=0;i<reports.length;i++){ if(!used[i]){cand=reports[i];break;} }
    if(cand) return 'ФУ '+(n+1)+': въведен общ оборот '+f(g)+', а ПОС отчетът на '+kasaLbl(cand)+
      ' е с общ оборот '+f(cand.total_turnover)+' (в брой '+f(cand.cash_turnover)+
      ' + карти '+f(cand.card_turnover)+', сторно '+f(cand.storna_total)+').';
  }
  for(var j=0;j<reports.length;j++){
    var r=reports[j];
    var hit=fu.some(function(x){return num(x&&x.gross)>0&&eq(x.gross,r.total_turnover);});
    if(!hit) return 'ПОС отчетът на '+kasaLbl(r,'общ оборот '+f(r.total_turnover))+' не е въведен в нито едно ФУ.';
  }
  /* cash_turnover в отчета е ПРЕДИ сторното, „Плащане в брой" в Равнението —
     СЛЕД него (Кърджали 13.10: 10127,92 − 100,20 = 10027,72).
     Картите — total_turnover − cash_turnover, не card_turnover: на каса 1
     в Кърджали 13.10 card_turnover е с 0,07 по-малко (705,88 при
     2610,60 − 1904,65 = 705,95), а въведените карти са 1757,86. */
  var cash=0,card=0;
  reports.forEach(function(r){cash+=num(r.cash_turnover)-num(r.storna_total);card+=num(r.total_turnover)-num(r.cash_turnover);});
  var v=vals||{};
  if(!eq(cash,num(v.cashEur)+num(v.cashBgn))||!eq(card,v.card))
    return 'ФУ съвпадат с отчетите; разликата е в ПОС данните: по отчети в брой '+f(cash)+' (след сторно), карти '+f(card)+'.';
  return '';
}
function zoborotDayReports(){
  if(!zoborotReportsOk) return null;
  var d=kasaActiveDate(), s=currentUser.store_name;
  return kasaReports.filter(function(r){return r.date===d&&(!r.store_name||r.store_name===s);});
}

function renderZoborot(){
  var wrap=document.getElementById('mod-kasa');if(!wrap)return;
  var z=zoborotData||{};
  /* Както при Главна каса: върнатото се редактира, иначе връщането заключва. */
  var isDraft=!z.id||(z.status==='draft')||(z.status==='returned');
  var canConfirm=['manager','admin','accounting','kasa'].indexOf(currentUser.role)>=0;
  var canUnlockZoborot=['admin','accounting'].indexOf(currentUser.role)>=0;

  /* Live изчисления */
  function posNoBank(){ return Math.round(((parseFloat(z.cash_bgn)||0)+(parseFloat(z.cash_eur)||0)+(parseFloat(z.card_eur)||0)+(parseFloat(z.voucheri)||0))*100)/100; }
  function fuNet(n){ return Math.round(((parseFloat(z['fu'+n+'_gross'])||0)-(parseFloat(z['fu'+n+'_discount'])||0))*100)/100; }
  function fuTotalNet(){ return Math.round((fuNet(1)+fuNet(2)+fuNet(3))*100)/100; }
  function calcRaz(){ return Math.round((posNoBank()-fuTotalNet())*100)/100; }

  var pnb=parseFloat(z.pos_no_bank)||posNoBank();
  var ftn=parseFloat(z.fu_total_net)||fuTotalNet();
  var raz=parseFloat(z.razlika)||calcRaz();
  var razCol=raz===0?'#16a34a':raz<0?'#dc2626':'#d97706';
  var razBg =raz===0?'#f0fdf4':raz<0?'#fff5f5':'#fffbeb';
  var dayReps=zoborotDayReports();
  var hint=(raz!==0&&dayReps)?zoborotHint({
    fu:[1,2,3].map(function(n){return {gross:z['fu'+n+'_gross'],discount:z['fu'+n+'_discount']};}),
    cashEur:z.cash_eur,cashBgn:z.cash_bgn,card:z.card_eur,voucheri:z.voucheri
  },dayReps):'';

  function inp(id,val,placeholder){
    if(!isDraft) return '<span style="font-family:DM Mono,monospace;">'+(parseFloat(val)||0).toFixed(2)+'</span>';
    return '<input type="number" step="0.01" id="zf-'+id+'" value="'+(parseFloat(val)||0)+'" '+
      'oninput="zoborotLiveCalc()" placeholder="'+(placeholder||'0.00')+'" '+
      'style="width:110px;font-family:DM Mono,monospace;font-size:13px;text-align:right;'+
      'padding:4px 8px;border:1.5px solid #e2e8f0;border-radius:6px;">';
  }

  var html='<div class="page">'+
    '<div class="pg-title">💰 Каса</div>'+
    '<div class="pg-sub">'+esc(currentUser.store_name)+' — Равнение на оборота</div>'+
    kasaTabBar()+
    kasaWorkDayBar()+
    kasaReturnedBanner(z)+
    '<div style="display:flex;justify-content:flex-end;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:16px;">'+
      '<div style="display:flex;gap:8px;">'+
        (isDraft&&canConfirm?'<button id="k-btn-zoborot-save" onclick="saveZoborot()" class="btn btn-green">💾 Запази</button>':'')+
        (isDraft&&canConfirm&&z.id?'<button id="k-btn-zoborot-confirm" onclick="confirmZoborot()" class="btn" style="background:#2563eb;color:#fff;">✅ Потвърди</button>':'')+
        (!isDraft&&canUnlockZoborot?'<button onclick="unlockZoborot()" class="btn" style="background:#fffbeb;color:#d97706;border:1px solid #d97706;">🔓 Разключи</button>':'')+
        '<button onclick="printZoborot()" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:8px;padding:7px 14px;font-size:13px;cursor:pointer;">🖨 Разпечатай</button>'+
      '</div>'+
    '</div>'+

    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:14px;margin-bottom:14px;">'+

    /* ПОС данни */
    '<div class="card">'+
      '<div class="card-title">📊 Данни от POS Zoborot</div>'+
      '<div style="overflow-x:auto;"><table style="width:100%;font-size:13px;">'+
        '<tr style="border-bottom:1px solid #f1f5f9;"><td style="padding:6px 4px;color:#64748b;">Плащане в брой EUR (BGN)</td>'+
          '<td style="text-align:right;padding:6px 4px;">'+inp('cash_bgn',z.cash_bgn)+'</td></tr>'+
        '<tr style="border-bottom:1px solid #f1f5f9;"><td style="padding:6px 4px;color:#64748b;">Плащане в брой EUR</td>'+
          '<td style="text-align:right;padding:6px 4px;">'+inp('cash_eur',z.cash_eur)+'</td></tr>'+
        '<tr style="border-bottom:1px solid #f1f5f9;"><td style="padding:6px 4px;color:#64748b;">Плащане с карта EUR</td>'+
          '<td style="text-align:right;padding:6px 4px;">'+inp('card_eur',z.card_eur)+'</td></tr>'+
        '<tr style="border-bottom:1px solid #f1f5f9;"><td style="padding:6px 4px;color:#64748b;">Плащане по банков път EUR</td>'+
          '<td style="text-align:right;padding:6px 4px;">'+inp('bank_eur',z.bank_eur)+'</td></tr>'+
        '<tr style="border-bottom:1px solid #f1f5f9;"><td style="padding:6px 4px;color:#64748b;">Ваучери EUR</td>'+
          '<td style="text-align:right;padding:6px 4px;">'+inp('voucheri',z.voucheri)+'</td></tr>'+
        '<tr style="border-top:2px solid #e2e8f0;"><td style="padding:8px 4px;font-weight:700;">Обща сума в ПОС EUR</td>'+
          '<td style="text-align:right;padding:8px 4px;" id="zf-pos-total">'+
            '<span style="font-family:DM Mono,monospace;font-weight:700;font-size:14px;">'+pnb.toFixed(2)+' EUR</span>'+
          '</td></tr>'+
      '</table></div>'+
    '</div>'+

    /* ФУ данни */
    '<div class="card">'+
      '<div class="card-title">🖨 Фискални устройства (ФУ)</div>'+
      '<div style="overflow-x:auto;"><table style="width:100%;font-size:12px;">'+
        '<thead><tr>'+
          '<th style="padding:5px 6px;text-align:left;background:#2f2f2f;color:#fff;font-size:11px;">ФУ</th>'+
          '<th style="padding:5px 6px;text-align:right;background:#2f2f2f;color:#fff;font-size:11px;">Общ оборот</th>'+
          '<th style="padding:5px 6px;text-align:right;background:#2f2f2f;color:#fff;font-size:11px;">Сторно/Отст.</th>'+
          '<th style="padding:5px 6px;text-align:right;background:#2f2f2f;color:#fff;font-size:11px;">Чист оборот</th>'+
        '</tr></thead>'+
        '<tbody>'+
        [1,2,3].map(function(n){
          var gross=parseFloat(z['fu'+n+'_gross'])||0;
          var disc=parseFloat(z['fu'+n+'_discount'])||0;
          var net=Math.round((gross-disc)*100)/100;
          return '<tr style="border-bottom:1px solid #f1f5f9;">'+
            '<td style="padding:6px;font-weight:700;">ФУ '+n+'</td>'+
            '<td style="text-align:right;padding:5px 4px;">'+inp('fu'+n+'_gross',z['fu'+n+'_gross'])+'</td>'+
            '<td style="text-align:right;padding:5px 4px;">'+inp('fu'+n+'_discount',z['fu'+n+'_discount'])+'</td>'+
            '<td style="text-align:right;padding:6px;font-family:DM Mono,monospace;font-size:12px;" id="zf-fu'+n+'-net">'+net.toFixed(2)+'</td>'+
          '</tr>';
        }).join('')+
        '<tr style="border-top:2px solid #e2e8f0;font-weight:700;">'+
          '<td colspan="3" style="padding:8px 6px;">Общо ФУ нетен оборот</td>'+
          '<td style="text-align:right;padding:8px 6px;font-family:DM Mono,monospace;font-size:14px;" id="zf-fu-total">'+ftn.toFixed(2)+'</td>'+
        '</tr>'+
        '</tbody>'+
      '</table></div>'+
    '</div></div>'+

    /* Резултат */
    '<div class="card" style="background:#f8fafc;">'+
      '<div class="card-title">📊 Равнение</div>'+
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px;">'+
        '<div style="text-align:center;padding:14px;border-radius:8px;background:#eff6ff;">'+
          '<div style="font-size:10px;color:#1e40af;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;">POS оборот (без банков път)</div>'+
          '<div style="font-size:18px;font-weight:700;font-family:DM Mono,monospace;color:#1e40af;" id="zf-r-pos">'+pnb.toFixed(2)+' EUR</div>'+
        '</div>'+
        '<div style="text-align:center;padding:14px;border-radius:8px;background:#f0fdf4;">'+
          '<div style="font-size:10px;color:#166534;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;">Оборот по фискални устройства</div>'+
          '<div style="font-size:18px;font-weight:700;font-family:DM Mono,monospace;color:#166534;" id="zf-r-fu">'+ftn.toFixed(2)+' EUR</div>'+
        '</div>'+
        '<div style="text-align:center;padding:14px;border-radius:8px;border:2px solid '+razCol+';background:'+razBg+';">'+
          '<div style="font-size:10px;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;color:'+razCol+';">'+
            (raz===0?'✅ РАЗЛИКА':'⚠️ РАЗЛИКА')+
          '</div>'+
          '<div style="font-size:22px;font-weight:700;font-family:DM Mono,monospace;color:'+razCol+';" id="zf-r-raz">'+
            (raz<0?'– ':'')+Math.abs(raz).toFixed(2)+' EUR'+
          '</div>'+
          (raz!==0&&hint?'<div id="zf-r-hint" style="font-size:11px;margin-top:6px;color:#92400e;">'+esc(hint)+'</div>':'')+
          (raz===0?'<div style="font-size:11px;color:#16a34a;margin-top:4px;">Без разлика ✓</div>':'')+ 
        '</div>'+
      '</div>'+
    '</div>'+

    (z.id?'<div style="font-size:12px;color:#94a3b8;margin-top:8px;text-align:right;">'+
      'Статус: '+(z.status==='confirmed'?'✅ Потвърден':z.status==='returned'?'↩ Върнат':'✏️ Чернова')+
      (z.status==='confirmed'?' · Потвърден от '+esc(z.confirmed_by||''):'')+'</div>':'')+
  '</div>';

  wrap.innerHTML=html; kasaDirtyTrack(wrap);
}

/* ─── LIVE CALC ─────────────────────────────────────────────── */
function zoborotLiveCalc(){
  var g=function(id){return parseFloat((document.getElementById('zf-'+id)||{}).value)||0;};
  var cashBgn=g('cash_bgn'),cashEur=g('cash_eur'),card=g('card_eur'),bank=g('bank_eur'),vouch=g('voucheri');
  var posNoBank=Math.round((cashBgn+cashEur+card+vouch)*100)/100;
  var fuNets=[1,2,3].map(function(n){
    var gr=g('fu'+n+'_gross'),disc=g('fu'+n+'_discount');
    var net=Math.round((gr-disc)*100)/100;
    var el=document.getElementById('zf-fu'+n+'-net');if(el)el.textContent=net.toFixed(2);
    return net;
  });
  var fuTotal=Math.round((fuNets[0]+fuNets[1]+fuNets[2])*100)/100;
  var raz=Math.round((posNoBank-fuTotal)*100)/100;
  var razCol=raz===0?'#16a34a':raz<0?'#dc2626':'#d97706';
  var razBg =raz===0?'#f0fdf4':raz<0?'#fff5f5':'#fffbeb';

  var set=function(id,val,sfx){var el=document.getElementById(id);if(el)el.textContent=val.toFixed(2)+(sfx||'');};
  set('zf-pos-total',posNoBank,' EUR');
  var pt=document.getElementById('zf-pos-total');
  if(pt)pt.innerHTML='<span style="font-family:DM Mono,monospace;font-weight:700;font-size:14px;">'+posNoBank.toFixed(2)+' EUR</span>';
  set('zf-fu-total',fuTotal);
  set('zf-r-pos',posNoBank,' EUR');
  set('zf-r-fu',fuTotal,' EUR');
  var rEl=document.getElementById('zf-r-raz');
  if(rEl){rEl.textContent=(raz<0?'– ':'')+Math.abs(raz).toFixed(2)+' EUR';rEl.style.color=razCol;}
  var box=rEl?rEl.parentElement:null;
  if(box){box.style.borderColor=razCol;box.style.background=razBg;}

  var dayReps=zoborotDayReports();
  var hint=(raz!==0&&dayReps)?zoborotHint({
    fu:[1,2,3].map(function(n){return {gross:g('fu'+n+'_gross'),discount:g('fu'+n+'_discount')};}),
    cashEur:cashEur,cashBgn:cashBgn,card:card,voucheri:vouch
  },dayReps):'';
  var hEl=document.getElementById('zf-r-hint');
  if(!hint){ if(hEl) hEl.parentNode.removeChild(hEl); }
  else if(rEl){
    if(!hEl){
      hEl=document.createElement('div');hEl.id='zf-r-hint';
      hEl.style.cssText='font-size:11px;margin-top:6px;color:#92400e;';
      rEl.parentNode.insertBefore(hEl,rEl.nextSibling);
    }
    hEl.textContent=hint;
  }
}

/* ─── SAVE / CONFIRM / UNLOCK ───────────────────────────────── */
function saveZoborot(){
  if(zoborotData&&zoborotData.status==='confirmed'){toast('Потвърденото равнение не може да се редактира — първо го разключи','#dc2626');return;}
  var p=zoborotFormValues();
  var LOCK='zoborot-save', BTN='k-btn-zoborot-save';
  if(!kasaLock(LOCK,BTN))return;
  /* kasa_zoborot вече има уникален индекс (store_name, date) — както
     kasa_glavna. Габрово 20.08.2026 имаше два реда в една минута точно преди
     той да влезе; оттук нататък вторият POST се връща като 409 и става PATCH. */
  var zq='store_name=eq.'+encodeURIComponent(p.store_name)+'&date=eq.'+p.date;
  var req=zoborotData?sbPatch('kasa_zoborot','id=eq.'+zoborotData.id,p):kasaUpsert('kasa_zoborot',zq,p);
  req.then(function(res){
    kasaUnlock(LOCK,BTN);
    if(!res.ok){toast('Грешка при запис','#dc2626');return;}
    toast('💾 Равнението е запазено!');
    loadZoborot();
  });
}
/* Стойностите от полетата на Равнение — същото тяло, което saveZoborot()
   записва. Ползва го и печатът (printZoborot), без да записва. */
function zoborotFormValues(){
  var g=function(id){return parseFloat((document.getElementById('zf-'+id)||{}).value)||0;};
  var cashBgn=g('cash_bgn'),cashEur=g('cash_eur'),card=g('card_eur'),bank=g('bank_eur'),vouch=g('voucheri');
  var fu1g=g('fu1_gross'),fu1d=g('fu1_discount');
  var fu2g=g('fu2_gross'),fu2d=g('fu2_discount');
  var fu3g=g('fu3_gross'),fu3d=g('fu3_discount');
  var fu1n=Math.round((fu1g-fu1d)*100)/100;
  var fu2n=Math.round((fu2g-fu2d)*100)/100;
  var fu3n=Math.round((fu3g-fu3d)*100)/100;
  var posNoBank=Math.round((cashBgn+cashEur+card+vouch)*100)/100;
  var fuTotal=Math.round((fu1n+fu2n+fu3n)*100)/100;
  var raz=Math.round((posNoBank-fuTotal)*100)/100;

  var p={
    store_name:currentUser.store_name,date:kasaActiveDate(),
    cash_bgn:cashBgn,cash_eur:cashEur,card_eur:card,bank_eur:bank,
    pos_total_eur:Math.round((cashBgn+cashEur+card+bank+vouch)*100)/100,
    fu1_gross:fu1g,fu1_discount:fu1d,fu1_net:fu1n,
    fu2_gross:fu2g,fu2_discount:fu2d,fu2_net:fu2n,
    fu3_gross:fu3g,fu3_discount:fu3d,fu3_net:fu3n,
    pos_no_bank:posNoBank,fu_total_net:fuTotal,
    razlika:raz,voucheri:vouch,status:'draft'
  };
  return p;
}
function confirmZoborot(){
  if(!confirm('Потвърди равнението? След потвърждение не може да се редактира.'))return;
  if(!zoborotData){saveZoborot();return;}
  var LOCK='zoborot-confirm', BTN='k-btn-zoborot-confirm';
  if(!kasaLock(LOCK,BTN))return;
  fetch(API+'/kasa_zoborot?id=eq.'+zoborotData.id,{
    method:'PATCH',
    headers:Object.assign({},H,{'Prefer':'return=minimal'}),
    body:JSON.stringify({status:'confirmed',confirmed_by:currentUser.display_name||currentUser.email})
  }).then(function(res){
    kasaUnlock(LOCK,BTN);
    if(!res.ok){
      res.text().then(function(errText){
        console.error('kasa_zoborot PATCH грешка:', errText);
        toast('Грешка: '+errText.slice(0,150),'#dc2626');
      });
      return;
    }
    toast('✅ Равнението е потвърдено!');loadZoborot();
  }).catch(function(){ kasaUnlock(LOCK,BTN); });
}
function unlockZoborot(){
  if(!zoborotData)return;
  if(['admin','accounting'].indexOf(currentUser.role)<0){toast('Нямаш права за това действие','#dc2626');return;}
  if(!confirm('Разключи за редакция?'))return;
  sbPatch('kasa_zoborot','id=eq.'+zoborotData.id,{status:'draft',confirmed_by:null}).then(function(res){
    if(!res.ok){toast('Грешка','#dc2626');return;}
    toast('🔓 Разключено!');loadZoborot();
  });
}

/* ─── PRINT ZOBOROT ─────────────────────────────────────────── */
function printZoborot(){
  /* Печатът НЕ записва (до 09.11.2026 викаше saveZoborot() и печаташе след
     400 ms — при потвърдено излизаше червена грешка). Отпечатва се това, което
     е на екрана: за чернова/върнато — полетата, за потвърдено — записаното. */
  var z0=zoborotData||{};
  var z=(z0.status!=='confirmed'&&document.getElementById('zf-cash_bgn'))?
    Object.assign(zoborotFormValues(),{status:z0.status||'draft'}):z0;
  var pnb=parseFloat(z.pos_no_bank)||0;
  var ftn=parseFloat(z.fu_total_net)||0;
  var raz=parseFloat(z.razlika)||0;
  var razCol=raz===0?'#16a34a':raz<0?'#dc2626':'#d97706';

  var win=window.open('','_blank','width=800,height:600');
  win.document.write('<!DOCTYPE html><html lang="bg"><head><meta charset="UTF-8">'+
    '<title>Равнение — '+esc(currentUser.store_name)+' — '+fmtDate(kasaActiveDate())+'</title>'+
    '<style>@page{size:A4;margin:15mm;}*{box-sizing:border-box;margin:0;padding:0;}'+
    'body{font-family:Arial,sans-serif;font-size:11pt;color:#111;}'+
    'h1{font-size:15pt;margin-bottom:2mm;}h2{font-size:12pt;margin:5mm 0 3mm;border-bottom:1px solid #ccc;padding-bottom:1mm;}'+
    'table{width:100%;border-collapse:collapse;margin-bottom:6mm;font-size:10.5pt;}'+
    'th{background:#2f2f2f;color:#fff;padding:4px 8px;text-align:left;}'+
    'td{padding:4px 8px;border-bottom:1px solid #e5e7eb;}'+
    '.summary{display:grid;grid-template-columns:1fr 1fr 1fr;gap:5mm;margin:5mm 0;}'+
    '.box{border:1.5px solid #ccc;border-radius:5px;padding:4mm;text-align:center;}'+
    '.bval{font-size:18pt;font-weight:700;font-family:monospace;}'+
    '.blbl{font-size:8pt;color:#666;margin-bottom:2mm;}'+
    '@media print{button{display:none;}}'+
    '</style></head><body>'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5mm;">'+
      '<div><h1>ТЕМАКС — Равнение на оборота</h1>'+
      '<div style="font-size:11pt;color:#444;">'+esc(currentUser.store_name)+' &nbsp;|&nbsp; '+fmtDate(kasaActiveDate())+'</div>'+
      '<div style="font-size:8pt;color:#888;margin-top:1mm;">Статус: '+(z.status==='confirmed'?'✅ Потвърден':z.status==='returned'?'↩ Върнат':'✏️ Чернова')+'</div></div>'+
    '</div>'+
    '<h2>Данни от POS Zoborot</h2>'+
    '<table><tbody>'+
      '<tr><td>Плащане в брой EUR (BGN)</td><td style="text-align:right;font-family:monospace;">'+((parseFloat(z.cash_bgn)||0).toFixed(2))+'</td></tr>'+
      '<tr><td>Плащане в брой EUR</td><td style="text-align:right;font-family:monospace;">'+((parseFloat(z.cash_eur)||0).toFixed(2))+'</td></tr>'+
      '<tr><td>Плащане с карта EUR</td><td style="text-align:right;font-family:monospace;">'+((parseFloat(z.card_eur)||0).toFixed(2))+'</td></tr>'+
      '<tr><td>Плащане по банков път EUR</td><td style="text-align:right;font-family:monospace;">'+((parseFloat(z.bank_eur)||0).toFixed(2))+'</td></tr>'+
      '<tr><td>Ваучери EUR</td><td style="text-align:right;font-family:monospace;">'+((parseFloat(z.voucheri)||0).toFixed(2))+'</td></tr>'+
      '<tr style="font-weight:700;"><td>POS оборот (без банков път)</td><td style="text-align:right;font-family:monospace;font-size:13pt;">'+pnb.toFixed(2)+' EUR</td></tr>'+
    '</tbody></table>'+
    '<h2>Фискални устройства (ФУ)</h2>'+
    '<table><thead><tr><th>ФУ</th><th style="text-align:right;">Общ оборот</th><th style="text-align:right;">Сторно/Отст.</th><th style="text-align:right;">Чист оборот</th></tr></thead><tbody>'+
    [1,2,3].map(function(n){
      var gr=parseFloat(z['fu'+n+'_gross'])||0;
      var dc=parseFloat(z['fu'+n+'_discount'])||0;
      var net=Math.round((gr-dc)*100)/100;
      return '<tr><td><b>ФУ '+n+'</b></td>'+
        '<td style="text-align:right;font-family:monospace;">'+gr.toFixed(2)+'</td>'+
        '<td style="text-align:right;font-family:monospace;">'+dc.toFixed(2)+'</td>'+
        '<td style="text-align:right;font-family:monospace;font-weight:700;">'+net.toFixed(2)+' EUR</td></tr>';
    }).join('')+
    '<tr style="font-weight:700;"><td colspan="3">Общо ФУ нетен оборот</td><td style="text-align:right;font-family:monospace;font-size:13pt;">'+ftn.toFixed(2)+' EUR</td></tr>'+
    '</tbody></table>'+
    '<h2>Равнение</h2>'+
    '<div class="summary">'+
      '<div class="box"><div class="blbl">POS оборот (без банков път)</div><div class="bval" style="color:#1e40af;">'+pnb.toFixed(2)+' EUR</div></div>'+
      '<div class="box"><div class="blbl">Оборот по фискални устройства</div><div class="bval" style="color:#166534;">'+ftn.toFixed(2)+' EUR</div></div>'+
      '<div class="box" style="border-color:'+razCol+'"><div class="blbl">'+(raz===0?'✅':'⚠️')+' РАЗЛИКА</div>'+
        '<div class="bval" style="color:'+razCol+';">'+(raz<0?'– ':'')+Math.abs(raz).toFixed(2)+' EUR</div></div>'+
    '</div>'+
    '<div style="margin-top:10mm;display:grid;grid-template-columns:1fr 1fr;gap:10mm;">'+
      '<div style="border-top:1px solid #333;padding-top:2mm;font-size:9pt;color:#555;">Изготвил: '+esc(currentUser.display_name||currentUser.email)+'</div>'+
      '<div style="border-top:1px solid #333;padding-top:2mm;font-size:9pt;color:#555;">Управител: ____________________________</div>'+
    '</div>'+
    '<div style="text-align:center;margin-top:6mm;"><button onclick="window.print()" style="border:none;background:#2563eb;color:#fff;padding:8px 24px;border-radius:6px;font-size:11pt;cursor:pointer;">🖨 Принтирай / PDF</button></div>'+
  '</body></html>');
  win.document.close();
  setTimeout(function(){win.focus();},300);
}


/* ═══════════════════════════════════════════════════════════════
   СТОРНО БЕЛЕЖКИ
══════════════════════════════════════════════════════════════ */
var kasaStorno = [];
var kasaStornoEditId = null;

/* Кодове, при които сравнението "сума на нов ≥ сума на върнат" няма смисъл —
   Капаро и Ваучер са финансови транзакции без реален заменящ артикул. */
var STORNO_EXEMPT_CODES = ['900001','900009'];

function stornoIsExempt(articlesStr){
  if(!articlesStr) return false;
  var codes=String(articlesStr).split('/').map(function(s){return s.trim();});
  return codes.some(function(c){return STORNO_EXEMPT_CODES.indexOf(c)>=0;});
}

function stornoIndicator(returnedSum, newSum, articlesStr) {
  if(stornoIsExempt(articlesStr)){
    return { flagged:false, exempt:true, label:'➖ Капаро/Ваучер', color:'#64748b', bg:null, diff:0 };
  }
  var ret = parseFloat(returnedSum) || 0;
  var nw  = parseFloat(newSum) || 0;
  var diff = Math.round((nw - ret) * 100) / 100;
  if (diff < 0) return { flagged: true,  label: '⚠️ ПО-МАЛКО', color: '#dc2626', bg: '#fef2f2', diff: diff };
  if (diff > 0) return { flagged: false, label: '✅ ПОВЕЧЕ',    color: '#16a34a', bg: '#f0fdf4', diff: diff };
  return          { flagged: false, label: '✅ РАВНО',      color: '#16a34a', bg: '#f0fdf4', diff: diff };
}

/* ─── Споделени помощници за артикулите по редове (kasa_storno_items) ───
   Ползват се от renderStorno() тук И от history.js за админ изгледа. */
var stornoItemsById = {}; /* { [storno_id]: { returned:[{sap_code,article_name}], replacement:[...] } } */

/* Редовете идват ВЛОЖЕНИ в родителския запис (PostgREST embedding), не с втора
   заявка. Старият вариант събираше id-тата и питаше kasa_storno_items със
   storno_id=in.(...): при 763 бележки в История URL-ът ставаше ~30 KB и
   гейтуеят го отхвърляше с 400, преди заявката изобщо да стигне до Postgres.
   Същият select със същите филтри и къс списък връщаше 200 - тоест схемата
   винаги е била наред, проблемът беше дължината на адреса.
   Вложеното сортиране е отделен параметър - вътре в скобите PostgREST приема
   само имена на колони. */
var STORNO_SELECT = 'select=*,kasa_storno_items(kind,sap_code,article_name,line_no)' +
                   '&kasa_storno_items.order=kind.asc,line_no.asc';

/* Строи индекса от вече заредените родителски записи - без мрежа.
   Бележка без редове НЕ получава запис в картата, за да остане в сила
   fallback-ът към старите текстови полета в stornoItemsListHtml(). */
function stornoIndexItems(rows){
  var map={};
  (Array.isArray(rows)?rows:[]).forEach(function(r){
    if(!r || !r.id) return;
    var items = Array.isArray(r.kasa_storno_items) ? r.kasa_storno_items : [];
    if(!items.length) return;
    var rec={returned:[],replacement:[]};
    items.forEach(function(it){ if(rec[it.kind]) rec[it.kind].push(it); });
    map[r.id]=rec;
  });
  stornoItemsById=map;
}

/* Компактен номериран списък "SAP код — име" за клетка в таблица, вместо
   едно огромно опънато /-разделено поле. Пада обратно към старите текстови
   полета (за записи отпреди миграцията, ако по някаква причина липсват items). */
function stornoItemsListHtml(r, kind){
  var rec=stornoItemsById[r.id];
  var items = rec ? rec[kind] : null;
  if(items && items.length){
    return '<ol style="margin:0;padding-left:15px;font-size:11px;">'+
      items.map(function(it){
        return '<li style="margin-bottom:2px;"><span style="font-family:DM Mono,monospace;">'+esc(it.sap_code||'')+'</span>'+
          (it.article_name?' — '+esc(it.article_name):'')+'</li>';
      }).join('')+
    '</ol>';
  }
  var codes = kind==='returned' ? r.articles : r.replacement_articles;
  var name  = kind==='returned' ? r.article_name : r.replacement_article_name;
  if(!codes) return '<span style="color:#94a3b8;">—</span>';
  return '<span style="font-family:DM Mono,monospace;font-size:11px;">'+esc(codes)+'</span>'+(name?'<br>'+esc(name):'');
}

/* Директен скок към Каса > Сторно бележки — ползва се от банера при вход,
   когато сторно бележка е върната за коментар на самия магазин. */
function goToStornoTab(){
  showModule('kasa');
  kasaTab('storno');
}

/* Приоритет за сортиране: върнатите за коментар излизат най-отгоре,
   после изпратените отново, после всичко останало по дата. */
function stornoSortPriority(r){
  return r.status==='returned'?0:(r.status==='resubmitted'?1:2);
}

function loadStorno(){
  /* kasa-api: същият select с вложените редове и същата подредба; цялата история на обекта, както стария път. */
  kasaRangeGet('storno',{kinds:['storno'],store:currentUser.store_name,from:'2000-01-01',to:'2099-12-31'}).then(function(data){
    kasaStorno=Array.isArray(data)?data:[];
    kasaStorno.sort(function(a,b){return stornoSortPriority(a)-stornoSortPriority(b);});
    stornoIndexItems(kasaStorno);
    renderStorno();
  }).catch(function(e){if(kasaApiFailPanel(e))return;kasaStorno=[];stornoItemsById={};renderStorno();});
}

function renderStorno(){
  var wrap=document.getElementById('mod-kasa');if(!wrap)return;
  var canEdit=['manager','admin','kasa'].indexOf(currentUser.role)>=0;
  var canReturn=['admin','accounting'].indexOf(currentUser.role)>=0;
  var flaggedCount=kasaStorno.filter(function(r){return stornoIndicator(r.returned_sum,r.new_sum,r.articles).flagged;}).length;
  var returnedCount=kasaStorno.filter(function(r){return r.status==='returned';}).length;

  var html='<div class="page">'+
    '<div class="pg-title">💰 Каса</div>'+
    '<div class="pg-sub">'+esc(currentUser.store_name)+' — Сторно бележки</div>'+
    kasaTabBar()+
    '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:16px;">'+
      '<div style="font-size:13px;color:var(--muted);">Общо: <b>'+kasaStorno.length+'</b> бележки'+
        (flaggedCount?' &nbsp;|&nbsp; <b style="color:#dc2626;">⚠️ '+flaggedCount+'</b> с по-малка сума на новата покупка':'')+
        (returnedCount?' &nbsp;|&nbsp; <b style="color:#d97706;">↩ '+returnedCount+'</b> върнати за коментар':'')+
      '</div>'+
      (canEdit?'<button class="btn btn-green" onclick="openStornoForm(null)">+ Нова сторно бележка</button>':'')+
    '</div>';

  if(!kasaStorno.length){
    html+='<div class="card" style="text-align:center;padding:30px;color:#94a3b8;">Няма въведени сторно бележки.</div></div>';
    wrap.innerHTML=html;
    return;
  }

  html+='<div class="card"><div class="tbl-wrap tbl-compact tbl-auto"><table>'+
    '<thead><tr>'+
      '<th style="width:8%;white-space:nowrap;">Дата сторно</th><th style="width:8%;white-space:nowrap;">Дата бон</th>'+
      '<th style="width:16%;">Артикул/и</th>'+
      '<th style="width:8%;white-space:nowrap;">Сума върнат</th><th style="width:14%;">Причина</th>'+
      '<th style="width:16%;">Реална замяна</th><th style="width:8%;white-space:nowrap;">Сума нов</th>'+
      '<th style="width:9%;white-space:nowrap;">Индикация</th><th style="width:9%;white-space:nowrap;">Статус</th>'+(canEdit||canReturn?'<th></th>':'')+
    '</tr></thead><tbody>'+
    kasaStorno.map(function(r){
      var ind=stornoIndicator(r.returned_sum,r.new_sum,r.articles);
      var rowBg=ind.flagged?ind.bg:(r.status==='returned'?'#fffbeb':(r.status==='resubmitted'?'#eff6ff':null));
      var statusBadge=
        r.status==='returned'   ? '<span style="background:#fed7aa;color:#9a3412;padding:2px 7px;border-radius:20px;font-size:10px;font-weight:600;white-space:nowrap;">↩ Върнат</span>' :
        r.status==='resubmitted'? '<span style="background:#dbeafe;color:#1e40af;padding:2px 7px;border-radius:20px;font-size:10px;font-weight:600;white-space:nowrap;">🔄 Изпратен отново</span>' :
        '';
      var row='<tr'+(rowBg?' style="background:'+rowBg+';"':'')+'>'+
        '<td style="white-space:nowrap;">'+fmtDate(r.storno_date)+'</td>'+
        '<td style="white-space:nowrap;">'+fmtDate(r.original_receipt_date)+'</td>'+
        '<td>'+stornoItemsListHtml(r,'returned')+'</td>'+
        '<td style="font-family:DM Mono,monospace;white-space:nowrap;">'+fmtMoney(r.returned_sum)+'</td>'+
        '<td style="font-size:12px;">'+stornoReasonCellHtml(r)+'</td>'+
        '<td>'+stornoItemsListHtml(r,'replacement')+'</td>'+
        '<td style="font-family:DM Mono,monospace;white-space:nowrap;">'+fmtMoney(r.new_sum)+'</td>'+
        '<td style="white-space:nowrap;"><span style="font-weight:700;color:'+ind.color+';font-size:12px;">'+ind.label+'</span></td>'+
        '<td>'+statusBadge+'</td>'+
        (canEdit||canReturn?'<td style="white-space:nowrap;">'+
          (canEdit?'<button onclick="openStornoForm(\''+r.id+'\')" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;margin-right:4px;">✏️</button>'+
          '<button onclick="deleteStornoEntry(\''+r.id+'\')" style="border:1px solid #dc2626;background:#fef2f2;color:#dc2626;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;margin-right:4px;">🗑</button>':'')+
          (canReturn?'<button onclick="returnStornoForComment(\''+r.id+'\')" style="border:1px solid #d97706;background:#fffbeb;color:#d97706;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">↩ Върни за коментар</button>':'')+
        '</td>':'')+
      '</tr>';

      /* Разширен ред — причина за връщане + поле за коментар от магазина (само когато е върнат) */
      if(r.status==='returned'){
        row+='<tr'+(rowBg?' style="background:'+rowBg+';"':'')+'>'+
          '<td colspan="'+(canEdit||canReturn?10:9)+'" style="padding:10px 14px;border-top:none;">'+
            '<div style="font-size:12px;color:#9a3412;margin-bottom:6px;"><b>Причина за връщане:</b> '+esc(r.return_reason||'')+
              ' &nbsp;·&nbsp; върнато от '+esc(r.returned_by||'')+(r.returned_at?' на '+fmtDate(r.returned_at.slice(0,10)):'')+'</div>'+
            (canEdit?
              '<textarea id="sc-'+r.id+'" placeholder="Напиши пояснение защо е така, преди да потвърдиш..." style="width:100%;min-height:60px;border:1px solid #fdba74;border-radius:6px;padding:8px;font-size:12px;font-family:inherit;resize:vertical;">'+escVal(r.store_comment)+'</textarea>'+
              '<div style="margin-top:6px;"><button onclick="resubmitStorno(\''+r.id+'\')" style="border:none;background:#16a34a;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;">✅ Потвърди с коментар</button></div>'
            :'')+
          '</td></tr>';
      } else if(r.status==='resubmitted'&&r.store_comment){
        row+='<tr'+(rowBg?' style="background:'+rowBg+';"':'')+'>'+
          '<td colspan="'+(canEdit||canReturn?10:9)+'" style="padding:10px 14px;border-top:none;">'+
            '<div style="font-size:12px;color:#1e40af;"><b>Пояснение от магазина:</b> '+esc(r.store_comment)+
              ' &nbsp;·&nbsp; от '+esc(r.resubmitted_by||'')+(r.resubmitted_at?' на '+fmtDate(r.resubmitted_at.slice(0,10)):'')+'</div>'+
          '</td></tr>';
      }
      return row;
    }).join('')+
    '</tbody></table></div></div></div>';

  wrap.innerHTML=html;
}

/* ─── ВЪРНИ ЗА КОМЕНТАР (само admin/accounting — контролинг) ──── */
function returnStornoForComment(id){
  var reason=prompt('Причина за връщане на сторно бележката за коментар:');
  if(!reason) return;
  /* Етап 3б-1а: през kasa-api „storno_return“ (admin, accounting в обхвата;
     кой и кога — от сървъра). Без резервен път през REST. */
  kasaApi('storno_return',{id:id,reason:reason}).then(function(){
    toast('↩ Сторно бележката е върната за коментар','#d97706');
    if(typeof kasaView!=='undefined'&&kasaView==='storno') loadStorno();
    if(typeof loadHistory==='function'&&document.getElementById('mod-history')&&document.getElementById('mod-history').style.display!=='none') loadHistory();
  },function(e){
    toast('Грешка при връщане: '+((e&&e.message)||'няма отговор'),'#dc2626');
  });
}

/* ─── МАГАЗИНЪТ ПОТВЪРЖДАВА С ПОЯСНЕНИЕ ────────────────────── */
function resubmitStorno(id){
  var ta=document.getElementById('sc-'+id);
  var comment=(ta&&ta.value||'').trim();
  if(!comment){toast('Напиши пояснение преди да потвърдиш','#dc2626');return;}
  /* Етап 3б-1а: през kasa-api „storno_resubmit“ (само върната бележка в
     обхвата). При грешка пояснението остава в полето. */
  kasaApi('storno_resubmit',{id:id,comment:comment}).then(function(){
    toast('✅ Изпратено отново за преглед');
    var rec=kasaStorno.find(function(x){return x.id===id;});
    if(typeof pushToRole==='function'){
      var title='🔄 Сторно бележка — пояснение получено';
      var msg=(rec?rec.store_name+': ':'')+comment.slice(0,120);
      pushToRole('admin',title,msg);
      pushToRole('accounting',title,msg);
    }
    loadStorno();
  },function(e){
    toast('Пояснението НЕ е изпратено: '+((e&&e.message)||'няма отговор'),'#dc2626');
  });
}

var stornoFormReturned = [];      /* [{sap_code, article_name}] — линии върнати артикули в текущата форма */
var stornoFormReplacement = [];   /* същото за заменящите артикули */

function openStornoForm(id){
  kasaStornoEditId=id||null;
  var r=id?(kasaStorno.find(function(x){return x.id===id;})||{}):{};

  if(id){
    /* kasa-api (R11): редовете — само ако сторното е в обхвата (проверката е в
       функцията). Провал НЕ отваря формата с празни редове: записът би изтрил
       истинските (storno_save заменя артикулите изцяло). */
    var itemsP=kasaApi('storno_items',{storno_id:id}).then(function(d){return (d&&d.items)||[];},kasaApiFailToast);
    itemsP.then(function(data){
      var items=Array.isArray(data)?data:[];
      stornoFormReturned=items.filter(function(x){return x.kind==='returned';})
        .map(function(x){return {sap_code:x.sap_code||'',article_name:x.article_name||''};});
      stornoFormReplacement=items.filter(function(x){return x.kind==='replacement';})
        .map(function(x){return {sap_code:x.sap_code||'',article_name:x.article_name||''};});
      if(!stornoFormReturned.length) stornoFormReturned=[{sap_code:'',article_name:''}];
      renderStornoForm(r);
    }).catch(function(e){
      if(e&&e.kasaApi){kasaStornoEditId=null;return;}
      stornoFormReturned=[{sap_code:'',article_name:''}];
      stornoFormReplacement=[];
      renderStornoForm(r);
    });
  } else {
    stornoFormReturned=[{sap_code:'',article_name:''}];
    stornoFormReplacement=[];
    renderStornoForm(r);
  }
}

function renderStornoForm(r){
  var wrap=document.getElementById('mod-kasa');if(!wrap)return;

  var html='<div style="max-width:640px;margin:0 auto;padding:20px 16px 60px;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:18px;">'+
      '<div style="font-size:18px;font-weight:600;">'+(kasaStornoEditId?'✏️ Редактирай':'+ Нова')+' сторно бележка</div>'+
      '<div style="display:flex;gap:8px;">'+
        '<button onclick="submitStornoForm()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази</button>'+
        '<button onclick="kasaView=\'storno\';loadStorno();" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Обратно</button>'+
      '</div>'+
    '</div>'+

    '<div class="card" style="margin-bottom:14px;"><div class="card-title">Дати</div>'+
    '<div class="form-grid">'+
      '<div><label class="fl">Дата на сторно</label><input type="date" class="fi" id="sf-storno_date" value="'+(r.storno_date||today())+'"></div>'+
      '<div><label class="fl">Дата на оригинален касов бон *</label><input type="date" class="fi" id="sf-original_receipt_date" value="'+(r.original_receipt_date||'')+'"></div>'+
    '</div>'+
    '</div>'+

    '<div class="card" style="margin-bottom:14px;"><div class="card-title">Върнати артикули</div>'+
      '<div id="sf-items-returned"></div>'+
      '<button type="button" onclick="stornoAddItemRow(\'returned\')" style="border:1px dashed #94a3b8;background:#f8fafc;color:#475569;border-radius:6px;padding:6px 12px;font-size:12px;cursor:pointer;margin-bottom:12px;">+ Добави артикул</button>'+
      '<div class="form-grid">'+
        '<div><label class="fl">Обща сума на върнати артикули (EUR)</label><input type="number" step="0.01" class="fi" id="sf-returned_sum" value="'+(r.returned_sum||'')+'" oninput="stornoLiveCalc()" placeholder="0.00"></div>'+
        '<div><label class="fl">Причина</label><input class="fi" id="sf-reason" value="'+escVal(r.reason)+'"></div>'+
      '</div></div>'+

    stornoReasonCardHtml(r)+

    '<div class="card" style="margin-bottom:14px;"><div class="card-title">Нови/заменящи артикули</div>'+
      '<div id="sf-items-replacement"></div>'+
      '<button type="button" onclick="stornoAddItemRow(\'replacement\')" style="border:1px dashed #94a3b8;background:#f8fafc;color:#475569;border-radius:6px;padding:6px 12px;font-size:12px;cursor:pointer;margin-bottom:12px;">+ Добави заменящ артикул</button>'+
      '<div class="form-grid">'+
        '<div><label class="fl">Обща сума на нови артикули (EUR)</label><input type="number" step="0.01" class="fi" id="sf-new_sum" value="'+(r.new_sum||'')+'" oninput="stornoLiveCalc()" placeholder="0.00"></div>'+
      '</div></div>'+

    '<div class="card" id="sf-indicator-box" style="background:#f8fafc;text-align:center;padding:16px;">'+
      '<div style="font-size:10px;color:#64748b;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;">Индикация</div>'+
      '<div id="sf-indicator" style="font-size:18px;font-weight:700;">—</div>'+
      '<div style="font-size:11px;color:#94a3b8;margin-top:4px;">Сумата на новата покупка трябва да е равна или по-голяма от сумата на върнатия артикул. Изключение: артикули 900001 (Капаро) и 900009 (Ваучер) не се проверяват.</div>'+
    '</div>'+
  '</div>';

  wrap.innerHTML=html; kasaDirtyTrack(wrap);
  renderStornoItemRows('returned');
  renderStornoItemRows('replacement');
  stornoLiveCalc();
  stornoReasonKindChange();
}

/* ─── 3б-1б (03.12.2026): вид на причината, клиентска заявка, № рекламация ───
   Решения на Тенчо 03.12 (claude/open/03-12-kasa-3b1b-storno-reason.md):
   Р1 — 6 вида (същите като CHECK-а на kasa_storno.reason_kind), свободната
   причина остава; видът е задължителен за нова бележка и при ✏️ (старите
   редове без вид не се валидират при показване). Р2 — клиентската заявка се
   избира от портала (само обекта на сторното, последните 120 дни, всеки
   статус; търсене по № / клиент / телефон / артикул) или се пише ръчно с
   квадратчето „заявката не е в портала“ (поне една цифра). № рекламация —
   поне една цифра. Същите проверки — и в kasa-api (storno_save), която при
   избрана заявка сверява обекта и сама записва номера (in_num). */
var STORNO_REASON_KINDS=[
  ['wrong_buy','Грешна покупка'],['exchange','Замяна'],['client_order','Клиентска поръчка'],
  ['complaint','Рекламация'],['deposit','Капаро'],['other','Друго']
];
var STORNO_CO_DAYS=120;
var stornoCoState={store:null,orders:null,failed:false,pickedId:null,pickedNum:''};

function stornoReasonKindLabel(k){
  for(var i=0;i<STORNO_REASON_KINDS.length;i++) if(STORNO_REASON_KINDS[i][0]===k) return STORNO_REASON_KINDS[i][1];
  return '';
}
/* Клетка „Причина“ в списъка Сторно: вид (ако има) + свободният текст + номерата. */
function stornoReasonCellHtml(r){
  var lbl=stornoReasonKindLabel(r.reason_kind);
  var h=lbl?'<span style="display:inline-block;background:#eef2ff;color:#3730a3;padding:1px 7px;border-radius:20px;font-size:10px;font-weight:600;white-space:nowrap;margin-bottom:2px;">'+esc(lbl)+'</span>':'';
  if(r.reason) h+=(h?'<br>':'')+esc(r.reason);
  if(r.client_order_num) h+='<br><span style="font-size:11px;color:#475569;">Кл. заявка: <b>'+esc(r.client_order_num)+'</b></span>';
  if(r.complaint_no) h+='<br><span style="font-size:11px;color:#475569;">Рекламация №: <b>'+esc(r.complaint_no)+'</b></span>';
  return h;
}
function stornoHasDigit(s){ return /[0-9]/.test(String(s||'')); }

function stornoReasonCardHtml(r){
  /* Обектът на сторното: при редакция — на реда; при нова — на потребителя. */
  var store=kasaStornoEditId?(r.store_name||currentUser.store_name):currentUser.store_name;
  stornoCoState={store:store,orders:null,failed:false,
    pickedId:r.client_order_id||null,pickedNum:r.client_order_id?(r.client_order_num||''):''};
  var manual=!r.client_order_id&&!!r.client_order_num;
  var opts='<option value="">— избери —</option>'+STORNO_REASON_KINDS.map(function(k){
    return '<option value="'+k[0]+'"'+(r.reason_kind===k[0]?' selected':'')+'>'+esc(k[1])+'</option>';
  }).join('');
  return '<div class="card" style="margin-bottom:14px;"><div class="card-title">Вид на причината *</div>'+
    '<select class="fi" id="sf-reason_kind" onchange="stornoReasonKindChange()">'+opts+'</select>'+
    '<div id="sf-co-box" style="display:none;margin-top:12px;">'+
      '<label class="fl">Клиентска заявка * <span style="font-weight:400;color:#94a3b8;">(обект '+esc(store||'')+', последните '+STORNO_CO_DAYS+' дни)</span></label>'+
      '<div id="sf-co-picked" style="font-size:13px;margin-bottom:6px;"></div>'+
      '<div id="sf-co-search-box">'+
        '<input class="fi" id="sf-co-search" placeholder="Търси по № / клиент / телефон / артикул" oninput="stornoCoRenderList()">'+
        '<div id="sf-co-list" style="max-height:220px;overflow:auto;border:1px solid #e2e8f0;border-radius:6px;margin-top:6px;"></div>'+
      '</div>'+
      '<label style="display:flex;gap:6px;align-items:center;font-size:12px;margin-top:8px;cursor:pointer;">'+
        '<input type="checkbox" id="sf-co-manual" onchange="stornoReasonKindChange()"'+(manual?' checked':'')+'> Заявката не е в портала</label>'+
      '<div id="sf-co-num-box" style="display:none;margin-top:6px;"><label class="fl">№ на клиентската заявка *</label>'+
        '<input class="fi" id="sf-co-num" value="'+escVal(manual?r.client_order_num:'')+'" placeholder="поне една цифра"></div>'+
    '</div>'+
    '<div id="sf-cmp-box" style="display:none;margin-top:12px;"><label class="fl">№ рекламация *</label>'+
      '<input class="fi" id="sf-complaint_no" value="'+escVal(r.complaint_no)+'" placeholder="№ от протокола, поне една цифра"></div>'+
  '</div>';
}

/* Показва / скрива полетата според вида; при „клиентска поръчка“ без
   квадратчето — зарежда заявките на обекта (веднъж на форма). */
function stornoReasonKindChange(){
  var kEl=document.getElementById('sf-reason_kind'); if(!kEl) return;
  var k=kEl.value;
  var coBox=document.getElementById('sf-co-box'), cmpBox=document.getElementById('sf-cmp-box');
  var manual=!!(document.getElementById('sf-co-manual')||{}).checked;
  if(coBox) coBox.style.display=k==='client_order'?'':'none';
  if(cmpBox) cmpBox.style.display=k==='complaint'?'':'none';
  var numBox=document.getElementById('sf-co-num-box'), searchBox=document.getElementById('sf-co-search-box'), picked=document.getElementById('sf-co-picked');
  if(numBox) numBox.style.display=manual?'':'none';
  if(searchBox) searchBox.style.display=manual?'none':'';
  if(picked) picked.style.display=manual?'none':'';
  if(k==='client_order'&&!manual) stornoCoLoad();
  stornoCoRenderPicked();
}

function stornoCoLoad(){
  var st=stornoCoState;
  if(st.orders||st.loading||!st.store) { stornoCoRenderList(); return; }
  st.loading=true;
  var from=new Date(Date.now()-STORNO_CO_DAYS*86400000).toISOString();
  var store=st.store;
  sbGetOk('client_orders','store_name=eq.'+encodeURIComponent(store)+'&created_at=gte.'+encodeURIComponent(from)+
    '&select=id,in_num,customer_name,phone,product,items,status,date,created_at&order=created_at.desc,id.desc').then(function(res){
    if(stornoCoState!==st) return;   /* формата е отворена наново междувременно */
    st.loading=false;
    if(!res.ok){ st.failed=true; st.orders=[]; }
    else st.orders=res.rows;
    stornoCoRenderList();
  });
}

function stornoCoHay(o){
  var parts=[o.in_num,o.customer_name,o.phone,String(o.phone||'').replace(/\D/g,''),o.product];
  if(Array.isArray(o.items)) o.items.forEach(function(it){ if(it){ parts.push(it.product); parts.push(it.sap); } });
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function stornoCoRenderList(){
  var el=document.getElementById('sf-co-list'); if(!el) return;
  var st=stornoCoState;
  if(!st.orders){ el.innerHTML='<div style="padding:8px;font-size:12px;color:#94a3b8;">Зареждане…</div>'; return; }
  if(st.failed){ el.innerHTML='<div style="padding:8px;font-size:12px;color:#dc2626;">Заявките не се заредиха — отметни „Заявката не е в портала“ и впиши номера.</div>'; return; }
  var q=String((document.getElementById('sf-co-search')||{}).value||'').trim().toLowerCase();
  var list=st.orders.filter(function(o){ return !q||stornoCoHay(o).indexOf(q)>=0; });
  var shown=list.slice(0,30);
  el.innerHTML=shown.length?shown.map(function(o){
    var sel=o.id===st.pickedId;
    return '<div class="sf-co-opt" data-id="'+esc(o.id)+'" onclick="stornoCoPick(\''+esc(o.id)+'\')" style="padding:6px 8px;font-size:12px;cursor:pointer;border-bottom:1px solid #f1f5f9;'+(sel?'background:#dcfce7;':'')+'">'+
      '<b>'+esc(o.in_num||'—')+'</b> · '+esc(o.customer_name||'')+(o.phone?' · '+esc(o.phone):'')+
      '<br><span style="color:#64748b;">'+esc(o.product||'')+(o.date?' · '+fmtDate(o.date):'')+'</span></div>';
  }).join('')+(list.length>shown.length?'<div style="padding:6px 8px;font-size:11px;color:#94a3b8;">… още '+(list.length-shown.length)+' — уточни търсенето</div>':'')
    :'<div style="padding:8px;font-size:12px;color:#94a3b8;">Няма заявка по това търсене.</div>';
}

function stornoCoPick(id){
  var st=stornoCoState;
  var o=(st.orders||[]).find(function(x){return x.id===id;});
  if(!o) return;
  st.pickedId=o.id; st.pickedNum=o.in_num||'';
  stornoCoRenderPicked();
  stornoCoRenderList();
}

function stornoCoRenderPicked(){
  var el=document.getElementById('sf-co-picked'); if(!el) return;
  var st=stornoCoState;
  el.innerHTML=st.pickedId
    ? 'Избрана: <b>'+esc(st.pickedNum||'—')+'</b> <button type="button" onclick="stornoCoState.pickedId=null;stornoCoState.pickedNum=\'\';stornoCoRenderPicked();stornoCoRenderList();" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:1px 7px;font-size:11px;cursor:pointer;">✕</button>'
    : '<span style="color:#94a3b8;">Няма избрана заявка.</span>';
}

/* Четири полета за storno_save + грешка (текст) или null. */
function stornoReasonFields(){
  var k=String((document.getElementById('sf-reason_kind')||{}).value||'');
  if(!stornoReasonKindLabel(k)) return {error:'Избери вид на причината'};
  var f={reason_kind:k,client_order_id:null,client_order_num:null,complaint_no:null};
  if(k==='client_order'){
    if((document.getElementById('sf-co-manual')||{}).checked){
      var num=String((document.getElementById('sf-co-num')||{}).value||'').trim();
      if(!stornoHasDigit(num)) return {error:'Впиши № на клиентската заявка (поне една цифра)'};
      f.client_order_num=num;
    } else {
      if(!stornoCoState.pickedId) return {error:'Избери клиентската заявка или отметни „Заявката не е в портала“'};
      f.client_order_id=stornoCoState.pickedId; f.client_order_num=stornoCoState.pickedNum||null;
    }
  }
  if(k==='complaint'){
    var c=String((document.getElementById('sf-complaint_no')||{}).value||'').trim();
    if(!stornoHasDigit(c)) return {error:'Впиши № на рекламацията (поне една цифра)'};
    f.complaint_no=c;
  }
  return {fields:f};
}

/* ─── Динамични редове за артикули (върнати / заменящи) ──── */
function stornoItemRowHtml(kind, idx, item){
  var prefix = kind==='returned' ? 'ret' : 'rep';
  return '<div style="display:flex;gap:8px;align-items:flex-end;margin-bottom:8px;">'+
    '<div style="flex:0 0 120px;"><label class="fl">SAP код</label><input class="fi" id="sf-'+prefix+'-code-'+idx+'" value="'+escVal(item.sap_code)+'" onblur="stornoLookupItem(\''+kind+'\','+idx+')" placeholder="напр. 12345"></div>'+
    '<div style="flex:1;"><label class="fl">Име</label><input class="fi" id="sf-'+prefix+'-name-'+idx+'" value="'+escVal(item.article_name)+'"></div>'+
    '<button type="button" onclick="stornoRemoveItemRow(\''+kind+'\','+idx+')" title="Премахни" style="border:1px solid #dc2626;background:#fef2f2;color:#dc2626;border-radius:6px;padding:8px 10px;font-size:12px;cursor:pointer;height:38px;">✕</button>'+
  '</div>';
}

function renderStornoItemRows(kind){
  var arr = kind==='returned' ? stornoFormReturned : stornoFormReplacement;
  var el = document.getElementById(kind==='returned'?'sf-items-returned':'sf-items-replacement');
  if(!el) return;
  el.innerHTML = arr.length
    ? arr.map(function(item,idx){return stornoItemRowHtml(kind,idx,item);}).join('')
    : '<div style="font-size:12px;color:#94a3b8;margin-bottom:8px;">Няма добавени артикули.</div>';
}

/* Прехвърля текущите стойности от DOM обратно в масивите преди add/remove/submit,
   за да не се губи вече въведеното при пренареждане на редовете. */
function stornoSyncItemsFromDOM(){
  [['returned','ret',stornoFormReturned],['replacement','rep',stornoFormReplacement]].forEach(function(cfg){
    var prefix=cfg[1], arr=cfg[2];
    arr.forEach(function(item,idx){
      var codeEl=document.getElementById('sf-'+prefix+'-code-'+idx);
      var nameEl=document.getElementById('sf-'+prefix+'-name-'+idx);
      if(codeEl) item.sap_code=codeEl.value;
      if(nameEl) item.article_name=nameEl.value;
    });
  });
}

function stornoAddItemRow(kind){
  stornoSyncItemsFromDOM();
  var arr = kind==='returned' ? stornoFormReturned : stornoFormReplacement;
  arr.push({sap_code:'',article_name:''});
  renderStornoItemRows(kind);
}

function stornoRemoveItemRow(kind, idx){
  stornoSyncItemsFromDOM();
  var arr = kind==='returned' ? stornoFormReturned : stornoFormReplacement;
  arr.splice(idx,1);
  renderStornoItemRows(kind);
  stornoLiveCalc();
}

/* Автоматично търсене на име по SAP код за конкретен ред — не презаписва ръчно въведено име. */
function stornoLookupItem(kind, idx){
  stornoSyncItemsFromDOM();
  var arr = kind==='returned' ? stornoFormReturned : stornoFormReplacement;
  var item = arr[idx];
  if(!item) return;
  var code=(item.sap_code||'').trim();
  if(!code || (item.article_name||'').trim()) return;
  sbGet('product_catalog','sap_code=eq.'+encodeURIComponent(code)+'&select=product_name').then(function(data){
    if(Array.isArray(data)&&data.length&&data[0].product_name){
      item.article_name=data[0].product_name;
      var prefix=kind==='returned'?'ret':'rep';
      var nameEl=document.getElementById('sf-'+prefix+'-name-'+idx);
      if(nameEl) nameEl.value=item.article_name;
    }
  }).catch(function(){});
}

/* Търсене на наименование по SAP код/ове в product_catalog — поддържа няколко кода,
   разделени с "/" (напр. "93357/88304"), и ги обединява в едно показвано име.
   ЗАБЕЛЕЖКА: остава непроменена за съвместимост, но вече не се извиква от формата —
   заменена е от stornoLookupItem() (търсене на ниво отделен ред). */
function stornoLookupCatalog(kind){
  var srcId  = kind==='replacement' ? 'sf-replacement_articles' : 'sf-articles';
  var destId = kind==='replacement' ? 'sf-replacement_article_name' : 'sf-article_name';
  var srcEl  = document.getElementById(srcId);
  var destEl = document.getElementById(destId);
  if(!srcEl || !destEl) return;
  if(destEl.value.trim()) return; /* не презаписвай ръчно въведено име */

  var codes=srcEl.value.split('/').map(function(s){return s.trim();}).filter(Boolean);
  if(!codes.length) return;

  var q='sap_code=in.('+codes.map(encodeURIComponent).join(',')+')&select=sap_code,product_name';
  sbGet('product_catalog',q).then(function(data){
    if(!Array.isArray(data)||!data.length) return;
    var byCode={};
    data.forEach(function(item){byCode[item.sap_code]=item.product_name;});
    var names=codes.map(function(c){return byCode[c]||null;}).filter(Boolean);
    if(names.length) destEl.value=names.join(' / ');
  }).catch(function(){});
}



function stornoLiveCalc(){
  var ret=parseFloat((document.getElementById('sf-returned_sum')||{}).value)||0;
  var nw =parseFloat((document.getElementById('sf-new_sum')||{}).value)||0;
  var codes=stornoFormReturned.map(function(x){return (x.sap_code||'').trim();}).filter(Boolean).join('/');
  var ind=stornoIndicator(ret,nw,codes);
  var el=document.getElementById('sf-indicator');
  var box=document.getElementById('sf-indicator-box');
  if(el){
    el.textContent=ind.label+(ind.diff?'  ('+(ind.diff>0?'+':'')+ind.diff.toFixed(2)+' EUR)':'');
    el.style.color=ind.color;
  }
  if(box) box.style.background=ind.bg;
}

/* Прост UUIDv4 генератор (ES5, без зависимости) — ползва се, за да знаем id-то на
   новата сторно бележка ПРЕДИ да я запишем, и да можем веднага след това да
   запишем свързаните редове в kasa_storno_items със същия storno_id. */
function genUUID(){
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){
    var r=Math.random()*16|0, v=c==='x'?r:(r&0x3|0x8);
    return v.toString(16);
  });
}

function submitStornoForm(){
  stornoSyncItemsFromDOM();
  var returnedItems=stornoFormReturned.filter(function(x){return (x.sap_code||'').trim();});
  var replacementItems=stornoFormReplacement.filter(function(x){return (x.sap_code||'').trim();});
  var returnedSum=parseFloat((document.getElementById('sf-returned_sum')||{}).value)||0;
  var stornoDate=(document.getElementById('sf-storno_date')||{}).value||today();
  var origReceiptDate=(document.getElementById('sf-original_receipt_date')||{}).value||'';
  if(!returnedItems.length){toast('Добави поне 1 върнат артикул','#dc2626');return;}
  if(!returnedSum){toast('Въведи сума на върнатия артикул','#dc2626');return;}
  if(!origReceiptDate){toast('Въведи дата на оригинален касов бон','#dc2626');return;}
  /* 3б-1б: видът (и номерът според вида) — задължителен и при ✏️ на стар ред. */
  var rk=stornoReasonFields();
  if(rk.error){toast(rk.error,'#dc2626');return;}
  /* Кодовете на върнатите артикули се сглобяват веднъж тук и отиват в полето
     articles по-долу — не се сглобяват втори път. */
  var articlesStr=returnedItems.map(function(x){return x.sap_code.trim();}).join('/');

  /* Старите текстови полета (articles/article_name/replacement_articles/replacement_article_name)
     продължават да се пълнят автоматично от новите редове — за обратна съвместимост,
     докато Excel износът (следваща стъпка) не бъде обновен да чете от kasa_storno_items. */
  var articleNameStr=returnedItems.map(function(x){return (x.article_name||'').trim();}).filter(Boolean).join(' / ');
  var replArticlesStr=replacementItems.map(function(x){return x.sap_code.trim();}).join('/');
  var replNameStr=replacementItems.map(function(x){return (x.article_name||'').trim();}).filter(Boolean).join(' / ');

  var stornoId=kasaStornoEditId||genUUID();

  /* Етап 3б-1а (03.12.2026): бележката + артикулите — ЕДНА заявка kasa-api
     „storno_save“ (една транзакция в базата). store_name, created_by и статусът
     НЕ се пращат: при нова бележка обектът е на потребителя, при редакция —
     на записания ред (решава сървърът; поправката от
     claude/open/02-12-storno-store-name.md). БЕЗ резервен път през REST. */
  var fields={
    storno_date:stornoDate,
    original_receipt_date:origReceiptDate,
    articles:articlesStr,
    article_name:articleNameStr,
    returned_sum:returnedSum,
    reason:((document.getElementById('sf-reason')||{}).value||'').trim(),
    replacement_articles:replArticlesStr,
    replacement_article_name:replNameStr,
    new_sum:parseFloat((document.getElementById('sf-new_sum')||{}).value)||0,
    reason_kind:rk.fields.reason_kind,
    client_order_id:rk.fields.client_order_id,
    client_order_num:rk.fields.client_order_num,
    complaint_no:rk.fields.complaint_no
  };
  if(stornoSubmitting) return;
  stornoSubmitting=true;
  kasaApi('storno_save',{mode:kasaStornoEditId?'update':'insert',id:stornoId,fields:fields,
      items:stornoItemsPayload(returnedItems,replacementItems)}).then(function(d){
    stornoSubmitting=false;
    toast('💾 Сторно бележката е запазена!');
    /* Обектът в известието — от отговора (обектът на реда), не от потребителя. */
    var p=Object.assign({store_name:(d&&d.store)||currentUser.store_name},fields);
    if(stornoIndicator(p.returned_sum,p.new_sum,p.articles).flagged) notifyStornoDiscrepancy(p);
    kasaStornoEditId=null;kasaView='storno';loadStorno();
  },function(e){
    /* Формата остава отворена с въведеното — човекът опитва пак. */
    stornoSubmitting=false;
    toast('Сторно бележката НЕ е запазена: '+((e&&e.message)||'няма отговор'),'#dc2626');
  });
}
var stornoSubmitting=false;

/* Артикулите за storno_save: по вид, пореден номер от 1, SAP кодът — trim,
   празно име → null. Сървърът слага storno_id. */
function stornoItemsPayload(returnedItems, replacementItems){
  var items=[];
  returnedItems.forEach(function(x,i){
    items.push({kind:'returned',sap_code:x.sap_code.trim(),article_name:(x.article_name||'').trim()||null,line_no:i+1});
  });
  replacementItems.forEach(function(x,i){
    items.push({kind:'replacement',sap_code:x.sap_code.trim(),article_name:(x.article_name||'').trim()||null,line_no:i+1});
  });
  return items;
}

/* Push нотификация до admin+accounting при разминаване (нова сума < върната) —
   изпраща се веднага при запис/редакция, независимо дали получателят е в портала. */
function notifyStornoDiscrepancy(p){
  if(typeof pushToRole!=='function') return;
  var diff=Math.round(((parseFloat(p.new_sum)||0)-(parseFloat(p.returned_sum)||0))*100)/100;
  var title='⚠️ Сторно с разминаване — '+p.store_name;
  var msg=(p.article_name||p.articles||'артикул')+': върнато '+(parseFloat(p.returned_sum)||0).toFixed(2)+
    ' EUR, ново '+(parseFloat(p.new_sum)||0).toFixed(2)+' EUR (разлика '+diff.toFixed(2)+' EUR)';
  pushToRole('admin',title,msg);
  pushToRole('accounting',title,msg);
}

/* Етап 2 на Каса (26.11.2026): през kasa-api „storno_delete“ — само сторно в
   обхвата (свой обект; admin — всички), артикулите се трият каскадно в базата.
   Без резервен път през sbDelete — DELETE за браузъра е отнет. */
function deleteStornoEntry(id){
  if(!confirm('Изтрий сторно бележката?'))return;
  kasaApi('storno_delete',{id:id}).then(function(){
    toast('🗑 Изтрито');
    loadStorno();
  },function(e){
    toast('Грешка при изтриване: '+((e&&e.message)||'няма отговор'),'#dc2626');
  });
}
