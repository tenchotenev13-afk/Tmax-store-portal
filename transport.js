/* transport.js — Транспортни заявки + бланка за шофьора */

/* Адреси на магазините — вградени за бланките */
var STORE_INFO = {
  'Враца': {addr:'бул. \"Васил Кънчов\" - Източна промишлена зона',phone:'092 620 027'},
  'Габрово': {addr:'кв. Войново, Западна Промишлена зона',phone:'0 6680 0002'},
  'Гоце Делчев': {addr:'ул. \"Панаирски ливади\"',phone:'0 7512 9028'},
  'Добрич': {addr:'бул. \"25-ти Септември\" №43',phone:'0 5860 3564'},
  'Дупница': {addr:'Ритейл Парк, ул. \"Отовица\" №1',phone:'0 7015 6077'},
  'Карлово': {addr:'Ритейл Парк, ул. \"Ген. Заимов\" №32',phone:'033 138 225'},
  'Козлодуй': {addr:'Ритейл парк Зита, ул. \"Южна Индустриална Зона\" №2',phone:'0885 306 610'},
  'Кърджали': {addr:'бул. \"България\" №115',phone:'0 3612 2146'},
  'Монтана': {addr:'Местност \"Лъката\" - Южна промишлена зона',phone:'0 9630 0058'},
  'Петрич': {addr:'ул. \"Свобода\" №33',phone:'0 7455 0045'},
  'Пирдоп': {addr:'Ритейл Парк Средногорие',phone:'0 7142 6923'},
  'Раднево': {addr:'ул. \"Заводска\"',phone:'0 4178 2049'},
  'Севлиево': {addr:'ул. \"Велика и Георги Ченчеви\"',phone:'0 675 300 11'},
  'Силистра': {addr:'бул. \"Тутракан\" №27',phone:'0 8682 0198'},
  'Сливен': {addr:'кв. \"Дружба\" 4',phone:'0 4466 7312'},
  'Троян': {addr:'Ритейл Парк, ул. \"Минко Радковски\" №3',phone:'067 092 093'},
  'Търговище': {addr:'бул. \"Цар Освободител\" №44',phone:'0 882 86 46 83'},
  'Шумен': {addr:'бул. \"Ришки проход\" №191',phone:'0 54 830 399'},
};

function getStoreInfo(name){
  return STORE_INFO[name]||window._storeDB&&window._storeDB[name]||null;
}

var TR_BG_MONTHS = ['Януари','Февруари','Март','Април','Май','Юни','Юли','Август','Септември','Октомври','Ноември','Декември'];
function trMonthLabel(ym){
  var p=ym.split('-'); var idx=parseInt(p[1],10)-1;
  return (TR_BG_MONTHS[idx]||ym)+' '+p[0];
}
function trBuildMonthOptions(){
  var sel=document.getElementById('tr-month'); if(!sel) return;
  var cur=sel.value;
  var months={};
  transportOrders.forEach(function(o){ if(o.date) months[o.date.slice(0,7)]=1; });
  var sorted=Object.keys(months).sort().reverse();
  sel.innerHTML='<option value="">Всички месеци</option>'+sorted.map(function(ym){
    return '<option value="'+ym+'"'+(ym===cur?' selected':'')+'>'+trMonthLabel(ym)+'</option>';
  }).join('');
  if (sorted.indexOf(cur)>=0) sel.value=cur;
}

/* Списъкът през orders-api: масив като на sbGetAll (.partial при непълно
   четене). Пълен провал → празен масив с .failed = причината; НЕ минава тихо
   към стария път. */
function trApiList(){
  return ordersApiCall('transport_list').then(function(res){
    var d=res.data||{},rows=Array.isArray(d.rows)?d.rows:null;
    if(res.ok&&rows)return rows;
    try{console.error('orders-api transport_list → '+(res.status||'мрежов срив')+': '+(d.message||''));}catch(e){}
    if(d.partial&&rows&&rows.length){rows.partial=true;return rows;}
    rows=[];rows.failed=d.message||('Грешка '+(res.status||''));
    return rows;
  });
}
var trLoadFailed=false; /* последното зареждане е паднало изцяло — празната таблица не е „няма заявки“ */
/* Закъснял отговор (по-старо зареждане или предишен потребител) не пипа списъка.
   trLoading: банерът при вход чака транспорта (notifLoginBannerIfReady). */
var trLoadSeq=0,trLoading=false;
function loadTransport(){
  var trBody=document.getElementById('tr-body');
  if(trBody)enableDragScroll(trBody.closest('.tbl-wrap'));
  /* sbGetAll + id като tiebreaker: глобалният профил вижда 2598 реда
     (26.10.2026), PostgREST реже на 1000 тихо. При .partial — червен ред и
     тоаст, таблицата показва прочетеното. */
  var q='order=created_at.desc,id.desc'+storeQ();
  var me=currentUser,seq=++trLoadSeq;
  trLoading=true;
  ordersApiOn().then(function(on){
    return on?trApiList():sbGetAll('transport_orders',q);
  }).then(function(data){
    if(seq!==trLoadSeq||currentUser!==me)return;
    trLoading=false;
    transportOrders=Array.isArray(data)?data:[];
    trLoadFailed=!!(data&&data.failed);
    trShowPartial(!!(data&&data.partial),data&&data.failed);
    transportOrders.forEach(function(o){
      var st=calcStatus(o.delivery,o.status);
      /* Транспорт, създаден от клиентска заявка, чиято стока още не е пристигнала:
         срокът се води по клиентската заявка (доставка от склад/друг магазин = по-дълъг
         срок), затова НЕ го показваме като просрочен и не влиза в броячите/банерите. */
      o._status=(o.awaiting_stock&&['done','refused','postponed'].indexOf(o.status)<0)?'awaiting':st;
    });
    trBuildMonthOptions();
    /* Зареди от stores таблица за евентуални допълнителни магазини */
    sbGet('stores','select=name,addr,phone').then(function(sd){
      if(Array.isArray(sd)){
        window._storeDB={};
        sd.forEach(function(s){if(s.name)window._storeDB[s.name]=s;});
      }
    }).catch(function(){});
    renderTransport();renderMetrics();updateBadges();
  }).catch(function(e){if(seq===trLoadSeq)trLoading=false;console.warn('transport:',e);});
}

/* Червеният ред над таблицата при непълно четене или при пълен провал на
   orders-api — failed е причината (виж loadTransport). */
function trShowPartial(partial,failed){
  var body=document.getElementById('tr-body');
  var wrap=body&&body.closest('.tbl-wrap');if(!wrap)return;
  var el=document.getElementById('tr-partial');
  if(!el){
    el=document.createElement('div');el.id='tr-partial';
    el.style.cssText='color:#dc2626;font-weight:600;font-size:13px;margin-bottom:10px;';
    wrap.parentNode.insertBefore(el,wrap);
  }
  el.style.display=(partial||failed)?'':'none';
  if(failed){
    el.textContent='⚠️ Транспортните заявки не са заредени — '+failed.replace(/\.$/,'')+'. Списъкът и броячите не са верни.';
    toast('Транспорт: заявките не са заредени — '+failed,'#dc2626');
    return;
  }
  el.textContent=partial?'⚠️ Непълни данни — транспорт: прочетени '+transportOrders.length+' реда, четенето прекъсна. Списъкът и броячите не са пълни.':'';
  if(partial)toast('Транспорт: заредени са само '+transportOrders.length+' — непълни данни','#dc2626');
}

/* Чипът на лентата „Покажи:" като предикат. 'active' = всичко, което още не е приключило
   (нито изпълнена, нито отказана — по status И по _status); „Чака стока" (awaiting) е активна. */
function trChipMatch(f,o){
  if(f==='all')return true;
  if(f==='active')return o._status!=='done'&&o._status!=='refused'&&o.status!=='done'&&o.status!=='refused';
  /* Същото като в Клиентски заявки: "Просрочени" е признак, не статус —
     виж isLate() в shared.js. */
  if(f==='overdue')return isLate(o);
  return o._status===f||o.status===f;
}
/* „Артикул" без client-orders.js (не би трябвало да се случва): трите стари клетки, слети в една. */
function trItemCellFallback(o){
  return '<td>'+esc(o.product||'')+' — '+esc(String(o.qty||1))+(o.unit?' '+esc(o.unit):'')+
    '<br><small style="color:#94a3b8;">SAP '+esc(o.sap||'—')+(o.color?' · '+esc(o.color):'')+'</small></td>';
}
/* Първата клетка на реда (решение Б, 13.11.2026): денят на ДОСТАВКАТА с часа ѝ
   (o.hour е часът на доставката), под нея в сиво денят на заявката и обектът.
   Без delivery — денят на заявката с часа и „без дата на доставка“ (не се крие).
   Месечният филтър остава по o.date (trBuildMonthOptions / renderTransport). */
function trWhenCell(o){
  var hr=o.hour?' '+esc(o.hour):'';
  var grey='<div style="color:#94a3b8;margin-top:2px;">';
  var head=o.delivery
    ? '<b>'+esc(fmtDate(o.delivery))+'</b>'+hr+grey+'заявена '+esc(fmtDate(o.date))+'</div>'
    : esc(fmtDate(o.date))+hr+grey+'без дата на доставка</div>';
  return '<td style="font-size:11px;">'+head+grey+esc(o.store_name||'')+'</div></td>';
}
function renderTransport(){
  var search=((document.getElementById('tr-search')||{}).value||'').trim().toLowerCase();
  var month=(document.getElementById('tr-month')||{}).value||'';
  var list=transportOrders.slice();
  if (month) list=list.filter(function(o){ return o.date && o.date.slice(0,7)===month; });
  if (search) {
    list=list.filter(function(o){
      if((o.customer_name||'').toLowerCase().indexOf(search)>=0)return true;
      if((o.phone||'').indexOf(search)>=0)return true;
      if((o.bon||'').toLowerCase().indexOf(search)>=0)return true;
      if((o.address||'').toLowerCase().indexOf(search)>=0)return true;
      /* Номерът на свързаната клиентска заявка също е търсим — така транспортът
         се намира по номера на клиентската заявка и обратното. */
      if((o.client_order_num||'').toLowerCase().indexOf(search)>=0)return true;
      /* Проверяваме ВСИЧКИ артикули на заявката (не само първия) — resolveItems()
         връща o.items ако има, иначе fallback към старите единични полета */
      var items=resolveItems(o);
      for(var i=0;i<items.length;i++){
        if((items[i].sap||'').toLowerCase().indexOf(search)>=0)return true;
        if((items[i].product||'').toLowerCase().indexOf(search)>=0)return true;
      }
      return false;
    });
  }
  /* Бройките до чиповете: колко заявки биха се показали с този чип при текущите
     търсене/месец (всички филтри без чипа). */
  document.querySelectorAll('#tr-filters .filter-btn[data-tr-f]').forEach(function(b){
    var n=b.querySelector('.chips-n');if(!n)return;
    var f=b.getAttribute('data-tr-f');
    n.textContent=list.filter(function(o){return trChipMatch(f,o);}).length;
  });
  list=list.filter(function(o){return trChipMatch(transportFilter,o);});
  var body=document.getElementById('tr-body');if(!body)return;
  if(!list.length&&trLoadFailed){body.innerHTML='<tr><td colspan="6" style="text-align:center;padding:30px;color:#dc2626;">⚠️ Заявките не са заредени. Презареди страницата.</td></tr>';return;}
  if(!list.length){body.innerHTML='<tr><td colspan="6" style="text-align:center;padding:30px;color:#94a3b8;">Няма транспортни заявки.</td></tr>';return;}
  body.innerHTML=list.map(function(o){
    var bdrColor={overdue:'#dc2626',today:'#2563eb',tomorrow:'#d97706',awaiting:'#eab308'}[o._status]||'transparent';
    var anim='';
    /* "Чака стока" никога не пулсира — не е просрочен, чака клиентската заявка. */
    if(o._status==='awaiting') anim='';
    else if(o._status==='overdue'||o._status==='today') anim='animation:rowPulseOpaque 1.8s infinite;';
    else if(o._status==='tomorrow') anim='animation:rowPulseSoftOpaque 2.5s infinite;';
    var hl=(window._trHighlightId&&String(window._trHighlightId)===String(o.id))?'background:#fef9c3;':'';
    /* Подсветеният ред не мига — анимацията бие инлайн фона и жълтото иначе
       не се вижда. Мигането се връща при следващия рендер. */
    if(hl)anim='';
    /* Целият ред отваря детайла; клетката с бутоните и баджът на клиентската
       заявка спират bubbling-а, за да вършат само своето. */
    /* „Артикул" — като в Клиентски (до 3 артикула + „+N още“), една клетка. */
    var tdItems=typeof coItemCellCompact==='function'?coItemCellCompact(o):trItemCellFallback(o);
    return '<tr id="tr-row-'+esc(o.id)+'" class="row-click" data-id="'+esc(o.id)+'" onclick="openTransportDetail(this.dataset.id)" title="Отвори заявката" style="border-left:3px solid '+bdrColor+';'+anim+hl+'cursor:pointer;">'+
      trWhenCell(o)+
      '<td><b>'+esc(o.customer_name||'')+'</b><br><small style="color:#94a3b8;">'+esc(o.phone||'')+' · Бон: '+esc(o.bon||'—')+'</small>'+coLinkBadge(o)+'</td>'+
      '<td style="font-size:12px;">'+esc(o.address||'')+'</td>'+
      tdItems+
      '<td>'+statusBadge(o._status)+stockArrivedBadge(o)+lateBadge(o)+'</td>'+
      '<td onclick="event.stopPropagation()" style="cursor:default;">'+actionBtns(o.id,'transport_orders',o._status,o.store_name)+'</td></tr>';
  }).join('');
  /* Подсветка + скрол към реда, отворен от бутона 🚚 в Клиентски заявки */
  if(window._trHighlightId){
    var row=document.getElementById('tr-row-'+window._trHighlightId);
    if(row&&row.scrollIntoView)row.scrollIntoView({block:'center'});
    window._trHighlightId=null;
  }
}

/* Бадж "по клиентска заявка №XXXX" — прави връзката видима и в двата таба,
   за да не се пропусне транспорт, който виси към клиентска заявка. */
function coLinkBadge(o){
  if(!o.client_order_id&&!o.client_order_num)return '';
  var num=o.client_order_num?'№'+esc(o.client_order_num):'';
  return '<div style="margin-top:3px;">'+
    '<span onclick="event.stopPropagation();gotoLinkedClientOrder(\''+esc(o.client_order_id||'')+'\')" title="Отвори свързаната клиентска заявка" '+
    'style="font-size:10px;font-weight:600;padding:2px 7px;border-radius:20px;background:#eff6ff;color:#1d4ed8;cursor:pointer;">📋 Клиентска заявка '+num+'</span></div>';
}
function gotoLinkedClientOrder(coId){
  window._coHighlightId=coId||null;
  /* Нулираме филтъра, за да не се окаже, че редът е скрит и изглежда сякаш нищо не става */
  var b=document.querySelector('#co-filters .filter-btn[data-co-f="all"]');
  if(b&&typeof filterOrders==='function')filterOrders('all',b);
  showModule('client');
}

/* ═══ МОДАЛ „ПЪЛНИ ДАННИ ЗА ТРАНСПОРТА" (само за четене) ═══
   По образец на openClientOrderDetail() — ползва същите coDetailRow /
   coDetailSection от client-orders.js (зарежда се преди този модал да може
   да бъде отворен). Overlay-ят е 'trd-ov', не 'cod-ov', и Escape handler-ът
   е собствен: двата модала не си пречат. */
var trDetailEscHandler=null;
function openTransportDetail(id){
  var o=transportOrders.find(function(x){return String(x.id)===String(id);});
  if(!o){toast('Заявката не е намерена','#dc2626');return;}

  /* Пълният списък артикули — resolveItems() носи fallback-а за стари записи. */
  var its=resolveItems(o);
  var hasItems=!!(o.items&&o.items.length);
  var thS='text-align:left;padding:3px 6px;border-bottom:1px solid #e2e8f0;font-size:11px;color:#94a3b8;font-weight:600;';
  var tdS='padding:3px 6px;border-bottom:1px solid #f1f5f9;';
  var itemsHtml='<table style="width:100%;border-collapse:collapse;font-size:12px;">'+
    '<thead><tr><th style="'+thS+'">SAP</th><th style="'+thS+'">Продукт</th>'+
    '<th style="'+thS+'">Цвят</th><th style="'+thS+'text-align:right;">Кол.</th></tr></thead><tbody>'+
    its.map(function(it){
      return '<tr>'+
        '<td style="'+tdS+'font-family:monospace;font-size:11px;">'+esc(it.sap||'')+'</td>'+
        '<td style="'+tdS+'">'+esc(it.product||'')+'</td>'+
        '<td style="'+tdS+'color:#64748b;">'+esc(it.color||'')+'</td>'+
        '<td style="'+tdS+'text-align:right;white-space:nowrap;">'+esc(String(it.qty||1))+' '+esc(it.unit||'бр.')+'</td>'+
      '</tr>';
    }).join('')+'</tbody></table>'+
    (hasItems?'':'<div style="font-size:11px;color:#b45309;margin-top:4px;">Стар запис без списък с артикули — показани са полетата от самата заявка.</div>');

  var telRaw=String(o.phone||'').replace(/[^\d+]/g,'');
  var phoneHtml=telRaw
    ? '<a href="tel:'+escAttr(telRaw)+'" style="color:#2563eb;text-decoration:none;font-family:monospace;">'+esc(o.phone||'')+'</a>'
    : '—';
  var btnS='border:1px solid #cbd5e1;background:#f8fafc;color:#334155;border-radius:6px;padding:3px 9px;font-size:11.5px;cursor:pointer;';

  var zayavka=coDetailRow('Заявена',esc(fmtDate(o.date)))+
    coDetailRow('Касов бон',esc(o.bon||''));
  if(o.client_order_num||o.client_order_id){
    zayavka+=coDetailRow('По клиентска заявка',
      esc(o.client_order_num?'№'+o.client_order_num:'')+
      (o.client_order_id
        ? (o.client_order_num?' · ':'')+'<button data-co="'+escAttr(o.client_order_id)+'" onclick="closeTransportDetail();openClientOrderDetail(this.dataset.co)" style="'+btnS+'">→ отвори</button>'
        : ''));
  }

  var klient=coDetailRow('Клиент',esc(o.customer_name||''))+
    coDetailRow('Телефон',phoneHtml)+
    coDetailRow('Адрес',esc(o.address||''));

  var st=o._status||calcStatus(o.delivery,o.status);
  /* Часът е на доставката — стои до нейната дата (13.11.2026). */
  var dostavka=coDetailRow('Доставка',(o.delivery?esc(fmtDate(o.delivery)):'—')+(o.hour?' · '+esc(o.hour):''))+
    coDetailRow('Статус',statusBadge(st)+lateBadge(o));
  if(o.awaiting_stock)dostavka+=coDetailRow('Стока','⏳ чака стока по клиентска заявка');
  else if(stockArrivedBadge(o))dostavka+=coDetailRow('Стока','📦 пристигнала в магазина');

  var html='<div class="bov" id="trd-ov"><div class="bmod" style="width:560px;max-width:95vw;">'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:2px;">'+
      '<div><div style="font-size:15px;font-weight:600;">🚚 Транспорт · '+esc(o.customer_name||'—')+'</div>'+
      '<div style="font-size:12px;color:#64748b;margin-top:2px;">'+esc(o.store_name||'')+'</div></div>'+
      '<button onclick="closeTransportDetail()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    coDetailSection('Заявка',zayavka)+
    coDetailSection('Клиент',klient)+
    '<div style="font-size:12px;font-weight:700;color:#334155;margin:13px 0 3px;">Артикули ('+its.length+')</div>'+itemsHtml+
    coDetailSection('Доставка',dostavka)+
    coDetailSection('Забележка',o.notes?coDetailRow('Текст',esc(o.notes)):'')+
    '<div style="display:flex;justify-content:flex-end;margin-top:16px;">'+
      '<button onclick="closeTransportDetail()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Затвори</button>'+
    '</div></div></div>';

  var ex=document.getElementById('trd-ov');if(ex)ex.remove();
  document.body.insertAdjacentHTML('beforeend',html);
  document.getElementById('trd-ov').classList.add('open');
  /* Ако отгоре е отворен модалът на клиентската заявка, Escape е негов. */
  if(trDetailEscHandler)document.removeEventListener('keydown',trDetailEscHandler);
  trDetailEscHandler=function(e){
    if(e.key!=='Escape')return;
    if(document.getElementById('cod-ov'))return;
    closeTransportDetail();
  };
  document.addEventListener('keydown',trDetailEscHandler);
}
function closeTransportDetail(){
  var el=document.getElementById('trd-ov');if(el)el.remove();
  if(trDetailEscHandler){
    document.removeEventListener('keydown',trDetailEscHandler);
    trDetailEscHandler=null;
  }
}

function filterTransport(f,btn){
  transportFilter=f;
  /* Активният чип е по data-tr-f, не по подадения btn. */
  document.querySelectorAll('#tr-filters .filter-btn').forEach(function(b){b.classList.toggle('active',b.getAttribute('data-tr-f')===f);});
  renderTransport();
}

/* Превръща "HH:MM" в минути от полунощ, за сравнение на близост на часове */
function hourToMinutes(h){
  if(!h) return null;
  var p=h.split(':');
  if(p.length<2) return null;
  var hh=parseInt(p[0],10), mm=parseInt(p[1],10);
  if(isNaN(hh)||isNaN(mm)) return null;
  return hh*60+mm;
}

/* Проверява дали вече има друга активна транспортна заявка от СЪЩИЯ ИЗБРАН
   магазин (не непременно магазина на логнатия потребител - важно за admin/
   global потребители, които подават от името на конкретен магазин),
   в рамките на +/-30 минути на същия ден.
   Ден = денят на ДОСТАВКАТА (13.11.2026): при подадено delivery се сравнява
   със заявките с delivery = този ден ИЛИ без delivery и date = този ден
   (същото правило като calTrDay в calendar.js). Без delivery — както преди,
   по date. */
function checkTransportConflict(storeName,date,hour,onResolved,delivery){
  var newMin=hourToMinutes(hour);
  var day=delivery||date;
  if(!day||newMin===null){ onResolved([]); return; }
  var dayQ=delivery
    ? 'or=(delivery.eq.'+encodeURIComponent(day)+',and(delivery.is.null,date.eq.'+encodeURIComponent(day)+'))'
    : 'date=eq.'+encodeURIComponent(day);
  ordersApiOn().then(function(on){
    if(!on)return sbGet('transport_orders','store_name=eq.'+encodeURIComponent(storeName)+'&'+dayQ);
    /* Провал → не-масив, тоест предупреждението долу, не „няма конфликт“. */
    return ordersApiCall('transport_day',{store:storeName,day:day,by:delivery?'delivery':'date'}).then(function(res){
      return res.ok?res.data.rows:res;
    });
  }).then(function(rows){
    if(!Array.isArray(rows)){
      /* Заявката е върнала грешка (не масив) - PostgREST/мрежов проблем.
         НЕ третираме мълчаливо като "няма конфликт" (стар, скрит бъг) -
         предупреждаваме изрично, за да не се пропусне реален конфликт. */
      console.error('checkTransportConflict: неочакван отговор (не масив):', rows);
      toast('⚠️ Проверката за конфликт в графика се провали - провери ръчно преди да продължиш!','#d97706');
      onResolved([]);
      return;
    }
    var conflicts=rows.filter(function(o){
      if(['done','refused','postponed'].indexOf(o.status)>=0) return false;
      var m=hourToMinutes(o.hour);
      if(m===null) return false;
      return Math.abs(m-newMin)<=30; /* +/- 30 минути */
    });
    onResolved(conflicts);
  }).catch(function(err){
    console.error('checkTransportConflict: заявката се провали:', err);
    toast('⚠️ Проверката за конфликт в графика се провали - провери ръчно преди да продължиш!','#d97706');
    onResolved([]);
  });
}

function openTransportModal(){
  ['o-bon','o-name','o-phone','o-addr','o-agent','o-notes'].forEach(function(id){
    var el=document.getElementById(id);if(el)el.value='';
  });
  document.getElementById('o-date').value=today();
  document.getElementById('o-hour').value='10:00';
  document.getElementById('o-delivery').value='';
  document.getElementById('o-delivery').style.borderColor='';
  /* Обикновените служители (точно 1 назначен магазин) не бива да могат да сменят
     магазина - заключваме на техния собствен. Само admin/multi-store потребители
     виждат истински dropdown с всички магазини. */
  var myStores=assignedStores();
  var storeEl=document.getElementById('o-store');
  if(storeEl){
    if(myStores && myStores.length===1){
      storeEl.outerHTML='<div class="fi" style="background:#f8fafc;font-weight:500;border:1px solid #e2e8f0;">🏪 '+esc(myStores[0])+'</div><input type="hidden" id="o-store" value="'+esc(myStores[0])+'">';
    } else {
      /* Гарантираме истински <select>, дори ако предишно отваряне на модала
         (в същата сесия) го е заключило като <input type="hidden"> - иначе
         fillStoreSelect() не би имало върху какво да работи. */
      if(storeEl.tagName!=='SELECT'){
        storeEl.outerHTML='<select class="fi" id="o-store"></select>';
        storeEl=document.getElementById('o-store');
      }
      loadAllStores().then(function(){
        fillStoreSelect(document.getElementById('o-store'),currentUser.store_name);
      });
    }
  }
  renderItemRows('o-items',[{}]);
  document.getElementById('transport-modal').classList.add('open');
}

function submitTransport(){
  var store=v('o-store'),name=v('o-name'),phone=v('o-phone'),addr=v('o-addr');
  var items=collectItems('o-items');
  if(!store){toast('Избери магазин','#dc2626');return;}
  if(!name||!phone||!addr){toast('Попълни задължителните полета *','#dc2626');return;}
  if(!items.length){toast('Добави поне един артикул с продукт','#dc2626');return;}
  /* Датата на доставка е задължителна (23.11.2026): без нея заявката не се
     брои за закъсняла (reportIsLate) и изчезва от отчета и „Днес“.
     Заварените редове без дата не се пипат — колоната остава nullable. */
  var delEl=document.getElementById('o-delivery');
  if(!v('o-delivery')){if(delEl){delEl.style.borderColor='#dc2626';delEl.focus();}toast('Попълни дата на доставка','#dc2626');return;}
  if(delEl)delEl.style.borderColor='';

  var date=v('o-date'), hour=v('o-hour');
  checkTransportConflict(store,date,hour,function(conflicts){
    if(conflicts.length){
      showTransportConflictModal(conflicts);
    } else {
      doSubmitTransport();
    }
  },v('o-delivery'));
}

/* Показва блокиращо предупреждение при засечен конфликт - изисква изрично
   потвърждение от колегата, преди да позволи запис. */
function showTransportConflictModal(conflicts){
  var rows=conflicts.map(function(o){
    return '<div style="padding:8px 10px;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;margin-bottom:6px;font-size:12.5px;">'+
      '<b>'+esc(o.hour||'')+'ч.</b> — '+esc(o.customer_name||'')+'<br>'+
      '<span style="color:#64748b;">'+esc(o.address||'')+'</span>'+
      '</div>';
  }).join('');
  var html='<div class="bov" id="transport-conflict-ov"><div class="bmod" style="width:480px;max-width:95vw;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">'+
    '<div style="font-size:15px;font-weight:600;color:#991b1b;">⚠️ Възможен конфликт в графика</div>'+
    '<button onclick="closeTransportConflictModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    '<div style="font-size:13px;color:#374151;margin-bottom:10px;">Вече '+(conflicts.length===1?'има заявка':'има '+conflicts.length+' заявки')+' в рамките на 30 минути от избрания час, за същия магазин:</div>'+
    rows+
    '<div style="font-size:12px;color:#94a3b8;margin:10px 0 14px;">Провери дали шофьорът реално може да покрие двете направления навреме, преди да продължиш.</div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;">'+
    '<button onclick="closeTransportConflictModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Отказ, ще проверя</button>'+
    '<button onclick="confirmTransportDespiteConflict()" style="border:none;background:#dc2626;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Продължи и запиши</button>'+
    '</div></div></div>';
  var existing=document.getElementById('transport-conflict-ov'); if(existing) existing.remove();
  document.body.insertAdjacentHTML('beforeend',html);
  document.getElementById('transport-conflict-ov').classList.add('open');
}
function closeTransportConflictModal(){
  var el=document.getElementById('transport-conflict-ov'); if(el) el.remove();
}
function confirmTransportDespiteConflict(){
  closeTransportConflictModal();
  doSubmitTransport();
}

function doSubmitTransport(){
  var store=v('o-store');
  var name=v('o-name'),phone=v('o-phone'),addr=v('o-addr');
  var items=collectItems('o-items');
  var first=items[0];
  var delivery=v('o-delivery')||null;
  sbPost('transport_orders',{
    store_name:store,
    date:v('o-date'),hour:v('o-hour'),bon:v('o-bon'),
    customer_name:name,phone:phone,address:addr,
    product:first.product,color:first.color,sap:first.sap,qty:first.qty,unit:first.unit,
    items:items,
    agent:v('o-agent')||currentUser.display_name,
    notes:v('o-notes'),delivery:delivery,status:'pending'
  }).then(function(res){
    if(!res.ok){toast('Грешка при запис','#dc2626');return;}
    closeModal('transport-modal');toast('✓ Заявката е подадена!');loadTransport();
  });
}

/* БЛАНКА ЗА ШОФЬОРА — 1 лист А4, 2 половини */
function loadTransportPrint(id){
  var o=transportOrders.find(function(x){return String(x.id)===String(id);});
  if(!o)return;renderTransportPrint(o);showModule('print');
}

function renderTransportPrint(o){
  var wrap=document.getElementById('mod-print');
  var sn=o.store_name||currentUser.store_name||'';
  var si=getStoreInfo(sn)||{};

  var PRINT_CSS=
    '@media print{'+
      '@page{size:A4 portrait;margin:10mm;}'+
      '.no-print{display:none!important;}'+
      'body{margin:0;padding:0;}'+
      '.tp-wrap{max-width:none!important;padding:0!important;}'+
    '}'+
    '.p-wrap{font-family:Arial,Helvetica,sans-serif;font-size:9.5pt;color:#111;width:190mm;max-width:190mm;margin:0 auto;}'+
    '.p-half{padding:5mm 0 4mm;}'+
    '.p-head{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:3.5mm;}'+
    '.p-head-left{display:flex;align-items:center;gap:5mm;}'+
    '.p-van{width:14mm;height:auto;flex-shrink:0;}'+
    '.p-title{font-size:16pt;font-weight:800;letter-spacing:.15em;text-transform:uppercase;line-height:1;margin:1mm 0 2mm;}'+
    '.p-store-name{font-size:12pt;font-weight:700;margin-bottom:1mm;}'+
    '.p-store-addr{font-size:8.5pt;color:#444;}'+
    '.p-logo{height:24pt;width:auto;flex-shrink:0;margin:0 1mm 0 8mm;}'+
    '.p-table{width:100%;border-collapse:collapse;margin-bottom:3mm;}'+
    '.p-table td{padding:.6mm 0;font-size:9pt;vertical-align:top;line-height:1.35;}'+
    '.p-table td:first-child{width:44mm;font-weight:600;}'+
    '.p-deliv{display:flex;gap:10mm;font-size:9pt;margin-bottom:3.5mm;}'+
    '.p-sign{border-top:1px dotted #999;padding-top:2.5mm;}'+
    '.p-dots{font-size:8.5pt;letter-spacing:1px;margin-bottom:1.5mm;}'+
    '.p-recv{font-size:9pt;margin-bottom:2mm;}'+
    '.p-ok{font-size:9.5pt;font-weight:700;}'+
    '.p-cut{border-top:2px dashed #bbb;text-align:center;font-size:7.5pt;color:#aaa;padding:1mm 0;letter-spacing:.12em;}';

  var half=function(){
    return '<div class="p-half">'+
      '<div class="p-head">'+
        '<div class="p-head-left">'+
          '<svg class="p-van" viewBox="0 0 53 33" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="#111" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="2" y="5" width="30" height="19" rx="1"/><path d="M32 9h10l8 8v7H32"/><circle cx="12" cy="27" r="3.5"/><circle cx="42" cy="27" r="3.5"/></svg>'+
          '<div>'+
            '<div class="p-store-name">'+esc(sn)+'</div>'+
            '<div class="p-title">ТРАНСПОРТ</div>'+
            (si.addr?'<div class="p-store-addr">'+esc(si.addr)+(si.phone?' &nbsp;&nbsp; '+esc(si.phone):'')+'</div>':'')+
          '</div>'+
        '</div>'+
        '<img src="data:image/png;base64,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" class="p-logo" alt="TeMAX">'+
      '</div>'+
      '<table class="p-table">'+
        '<tr><td>Изискване за транспорт от дата:</td><td>'+esc(fmtDate(o.date||today()))+'</td></tr>'+
        (o.client_order_num?'<tr><td>По клиентска заявка №:</td><td>'+esc(o.client_order_num)+'</td></tr>':'')+
        '<tr><td>Касов бон:</td><td>'+esc(o.bon||'—')+'</td></tr>'+
        '<tr><td>Клиент:</td><td>'+esc(o.customer_name||'')+'</td></tr>'+
        '<tr><td>Адрес:</td><td>'+esc(o.address||'')+'</td></tr>'+
        '<tr><td>Телефон за връзка:</td><td>'+esc(o.phone||'')+'</td></tr>'+
        '<tr><td>Продукти:</td><td>'+itemsPrintLine(o)+'</td></tr>'+
        (o.notes?'<tr><td>Забележка:</td><td>'+esc(o.notes)+'</td></tr>':'')+
      '</table>'+
      '<div class="p-deliv">'+
        '<span><b>Дата за доставка:</b> '+fmtDate(o.delivery)+'</span>'+
        '<span><b>Час за доставка:</b> '+esc(o.hour||'—')+'</span>'+
      '</div>'+
      '<div class="p-sign">'+
        '<div class="p-dots">.....................................................................................................</div>'+
        '<div class="p-recv"><b>Проверено</b> (снабдител / началник склад): имена ........................................ подпис ..............................</div>'+
        '<div class="p-recv"><b>Получил:</b> ................................................................</div>'+
        '<div class="p-ok">Получих стоката без забележка!</div>'+
      '</div>'+
    '</div>';
  };

  wrap.innerHTML=
    '<style>'+PRINT_CSS+'</style>'+
    '<div class="tp-wrap" style="max-width:680px;margin:0 auto;padding:16px 16px 40px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;" class="no-print">'+
        '<div style="font-size:18px;font-weight:600;">🖨 Бланка за шофьора</div>'+
        '<div style="display:flex;gap:8px;">'+
          '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай</button>'+
          '<button onclick="showModule(\'transport\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Обратно</button>'+
        '</div>'+
      '</div>'+
      '<div style="font-size:12px;color:#64748b;background:#f8fafc;border-radius:8px;padding:9px 13px;margin-bottom:12px;" class="no-print">'+
        '📄 1 лист А4. Откъсвате по пунктираната линия — едно за шофьора, едно за магазина.</div>'+
      '<div class="p-wrap">'+half()+'<div class="p-cut">— — — — — — — — — ОТКЪСВАТЕ ТУК — — — — — — — — —</div>'+half()+'</div>'+
    '</div>';
}
