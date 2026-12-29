/* history.js — История & Търсене
   Видим за: accounting, admin, logistics
   Редактирай САМО тук при промени по модула. */

var histData   = { transport:[], client:[], kasa:[], storno:[] };
/* Филтър „Само с по-малка сума" в картата Сторно бележки — само в паметта,
   нулира се при всяко ново „Търси →" (runHistorySearch). 12.11.2026. */
var histStornoOnlyFlagged = false;
var histFilter = { from:'', to:'', store:'', type:'all' };
var histStores = [];
/* Закъснял отговор (друг период или потребител) не презаписва резултатите. */
var histSearchSeq = 0;
/* Подтабове: 'daily' = „Дневен преглед“ (по подразбиране), 'search' = „Търсене по период“.
   Изборът се помни в localStorage (ключ temax_hist_subtab); достъпът е в try/catch —
   блокиран или хвърлящ localStorage не бива да чупи екрана. */
var HIST_SUBTAB_KEY = 'temax_hist_subtab';
function histSubtabGet(){
  if(roleNoKasaData()) return 'search'; /* „Дневен преглед“ е само касов — няма го */
  try{ var v=localStorage.getItem(HIST_SUBTAB_KEY); if(v==='search'||v==='daily') return v; }catch(e){}
  return 'daily';
}
function setHistSubtab(t){
  var noKasa=roleNoKasaData();
  t=(t==='search'||noKasa)?'search':'daily';
  if(!noKasa) try{ localStorage.setItem(HIST_SUBTAB_KEY,t); }catch(e){}
  var d=document.getElementById('h-sub-daily'), s=document.getElementById('h-sub-search');
  if(d) d.style.display=(t==='daily')?'':'none';
  if(s) s.style.display=(t==='search')?'':'none';
  [['daily','h-st-daily'],['search','h-st-search']].forEach(function(p){
    var b=document.getElementById(p[1]); if(!b) return;
    var a=(t===p[0]);
    b.style.background=a?'#2f2f2f':'#fff';
    b.style.color=a?'#fff':'#64748b';
  });
}

/* ─── ПЪТНИ КНИЖКИ (26.12.2026) ─────────────────────────────────
   Бутонът се вижда само при can_view_all от patna-api (само списъкът
   там) — ролята не стига, дори admin. Панелът е patna/?embed=spravka: същият таб, затова
   вграденият екран сам чете пропуска на портала. */
var histPatnaSeq = 0;
function histPatnaCheck(){
  var seq=++histPatnaSeq, tok=currentSession;
  var no=function(why){ console.warn('Пътни книжки: бутонът не се показва — '+why); };
  if(!tok){ no('няма пропуск'); return; }
  fetch(SB_URL+'/functions/v1/patna-api',{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
    body:JSON.stringify({action:'my',session:tok})
  }).then(function(r){
    return r.json().catch(function(){return null;}).then(function(d){
      if(seq!==histPatnaSeq||tok!==currentSession) return; /* друг вход или ново отваряне */
      if(!r.ok||!d||d.ok!==true){ no('patna-api '+r.status+' '+((d&&d.error)||'')); return; }
      var b=document.getElementById('h-patna-btn');
      if(b&&d.can_view_all===true) b.style.display='';
    });
  }).catch(function(e){ no((e&&e.message)||'няма връзка'); });
}
function histPatnaOpen(){
  var p=document.getElementById('h-patna'), m=document.getElementById('h-main');
  if(!p||!m) return;
  m.style.display='none';
  p.style.display='';
  p.innerHTML='<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">'+
      '<div class="pg-title" style="flex:1;margin:0;">🚗 Пътни книжки</div>'+
      '<button type="button" class="btn btn-ghost" id="h-patna-close" onclick="histPatnaClose()">✕ Затвори</button>'+
    '</div>'+
    '<iframe src="patna/?embed=spravka" title="Пътни книжки — справка" style="display:block;width:100%;height:80vh;border:1px solid #e2e8f0;border-radius:8px;"></iframe>';
}
function histPatnaClose(){
  var p=document.getElementById('h-patna'), m=document.getElementById('h-main');
  if(p){ p.innerHTML=''; p.style.display='none'; }
  if(m) m.style.display='';
}

/* ─── LOAD ──────────────────────────────────────────────────── */
function loadHistory(){
  renderHistoryShell(); /* тя вика и loadHistoryStores() — второ викане тук дублираше обектите */
  histPatnaCheck();
  setTimeout(function(){
    var dw=document.getElementById('daily-overview');
    if(dw&&typeof loadDailyOverview==='function'){
      dw.innerHTML='<div style="padding:10px;color:#94a3b8;">⏳ Зареждане дневен преглед...</div>';
      loadDailyOverview();
    }
  },200);
}

/* Директен скок към История, филтрирана за Сторно бележки — ползва се от банера
   при вход (notifications.js), за да не се налага админ/счетоводство да търсят ръчно. */
function goToStornoHistory(){
  if(roleNoKasaData()) return;
  showModule('history');
  setHistSubtab('search'); /* резултатите са в подтаба „Търсене по период“ */
  var now=new Date();
  var from=new Date(now); from.setDate(from.getDate()-30);
  var fEl=document.getElementById('h-from'), tEl=document.getElementById('h-to'), typeEl=document.getElementById('h-type');
  if(fEl) fEl.value=localDateISO(from);
  if(tEl) tEl.value=localDateISO(now);
  if(typeEl) typeEl.value='storno';
  runHistorySearch();
}

function loadHistoryStores(){
  sbGet('stores','select=name&order=name'+storeQ('name')).then(function(data){
    histStores=Array.isArray(data)?data.map(function(s){return s.name;}):[]; 
    /* Попълни dropdown */
    var sel=document.getElementById('h-store');
    if(sel){
      /* Нулира до „— Всички —“ — повторно викане не бива да дублира
         обектите (12.10.2026 всеки излизаше по два пъти). Избраното се пази. */
      var keep=sel.value;
      sel.length=1;
      histStores.forEach(function(name){
        var o=document.createElement('option');o.value=name;o.textContent=name;sel.appendChild(o);
      });
      if(keep&&histStores.indexOf(keep)>=0) sel.value=keep;
    }
  }).catch(function(){});
}

function runHistorySearch(){
  var from=document.getElementById('h-from').value;
  var to  =document.getElementById('h-to').value;
  var store=document.getElementById('h-store').value;
  var type =document.getElementById('h-type').value;
  histFilter={from:from,to:to,store:store,type:type};
  histStornoOnlyFlagged=false;
  if(!from||!to){toast('Избери период от — до','#dc2626');return;}

  document.getElementById('h-results').innerHTML=
    '<div style="text-align:center;padding:30px;color:#94a3b8;">⏳ Зареждане...</div>';

  var promises=[];
  var me=currentUser,seq=++histSearchSeq;
  var live=function(){return seq===histSearchSeq&&currentUser===me;};

  /* Ако е избран конкретен магазин от dropdown - използваме него,
     иначе ограничаваме до назначените магазини на потребителя */
  var sFilter = store
    ? '&store_name=eq.'+encodeURIComponent(store)
    : storeQ();

  if(type==='all'||type==='transport'){
    /* sbGetAll + id като tiebreaker: два месеца транспорт по всички обекти са
       над 1000 (август 763, септември 752 — 26.10.2026). */
    var q='order=created_at.desc,id.desc&date=gte.'+from+'&date=lte.'+to+sFilter;
    /* При включен ключ — orders-api: обхватът се смята там, обектът от
       менюто се праща само ако е избран. */
    var hT={from:from,to:to}; if(store) hT.store=store;
    promises.push(ordersApiOn(ORDERS_API_VIEWS).then(function(on){
      return on?ordersApiRows('transport_history',hT):sbGetAll('transport_orders',q);
    }).then(function(d){if(live())histData.transport=Array.isArray(d)?d:[];}));
  } else { histData.transport=[]; }

  if(type==='all'||type==='client'){
    /* sbGetAll + id като tiebreaker: самият август са 1017 клиентски
       (26.10.2026) — един месец вече минава лимита от 1000. */
    var q2='order=created_at.desc,id.desc&date=gte.'+from+'&date=lte.'+to+sFilter;
    promises.push(sbGetAll('client_orders',q2).then(function(d){if(live())histData.client=Array.isArray(d)?d:[];}));
  } else { histData.client=[]; }

  /* kasa-api (R18, R19 — етап 1б-3): една заявка „range“ за двата вида
     (kasaRangeGet в kasa.js я споделя), редът — като в старите заявки. */
  /* Счетоводител без обекти: никаква заявка към kasa-api (roleNoKasaData). */
  var noKasa=roleNoKasaData();
  var wantKasa=!noKasa&&(type==='all'||type==='kasa');
  var wantStorno=!noKasa&&(type==='all'||type==='storno');
  var hKinds=[];
  if(wantKasa) hKinds.push('reports');
  if(wantStorno) hKinds.push('storno');
  var hP=histKasaParams(hKinds,from,to,store);

  if(wantKasa){
    /* kasa-api чете на страници по 1000 (PostgREST реже тихо): 01.09–31.10 по
       всички обекти са 1309 реда (11.10.2026). */
    promises.push(kasaRangeGet('reports',hP,histKasaSorter(['date.desc','id.desc']))
      .then(function(d){if(live())histData.kasa=Array.isArray(d)?d:[];}));
  } else { histData.kasa=[]; }

  if(wantStorno){
    /* kasa-api чете на страници: 30 дни сторна по всички обекти са над
       1000 реда (2287 на 11.10.2026). */
    promises.push(kasaRangeGet('storno',hP,histKasaSorter(['storno_date.desc','id.desc']))
      .then(function(d){if(live())histData.storno=Array.isArray(d)?d:[];}));
  } else { histData.storno=[]; }

  Promise.all(promises).then(function(){
    if(!live()) return;
    stornoIndexItems(histData.storno);
    renderHistoryResults();
    if(histData.transport.failed) toast('История: транспортните заявки не са заредени — '+histData.transport.failed,'#dc2626');
    else if(histData.storno.partial) toast('⚠️ Непълни данни — сторно: прочетени '+histData.storno.length+' реда, четенето прекъсна','#dc2626');
    else if(histData.client.partial) toast('⚠️ Непълни данни — клиентски: прочетени '+histData.client.length+' реда, четенето прекъсна','#dc2626');
    else if(histData.transport.partial) toast('⚠️ Непълни данни — транспорт: прочетени '+histData.transport.length+' реда, четенето прекъсна','#dc2626');
    else if(histData.kasa.partial) toast('⚠️ Непълни данни — каса: прочетени '+histData.kasa.length+' реда, четенето прекъсна','#dc2626');
  }).catch(function(e){
    if(!live()) return;
    /* kasa-api: съобщението на функцията (напр. „Периодът е над 400 дни“) —
       вместо празна таблица, която би изглеждала като „няма данни“. */
    document.getElementById('h-results').innerHTML=
      '<div style="text-align:center;padding:30px;color:#dc2626;">Грешка при зареждане.'+(e&&e.kasaApi?' '+esc(e.message):'')+'</div>';
  });
}

/* ─── Каса през kasa-api (етап 1б-3, 23.11.2026) ───────────────────────
   R18–R21 минават през kasaRangeGet (kasa.js) — само kasa-api от етап 3г
   (02.12.2026), без резервна заявка с публичния ключ. Редовете се подреждат
   като в някогашните заявки (kasa-api има свой ред), за да са екранът и
   Excel-ът същите. */
function histKasaParams(kinds,from,to,store){
  var p={kinds:kinds,from:from,to:to};
  if(store) p.store=store;
  return p;
}
/* Ред като order=… в PostgREST: стабилен; NULL — последен при asc, пръв при desc. */
function histKasaSorter(spec){
  var keys=spec.map(function(s){ var p=s.split('.'); return {col:p[0],desc:p[1]==='desc'}; });
  return function(rows){
    return rows.map(function(r,i){return [r,i];}).sort(function(a,b){
      for(var k=0;k<keys.length;k++){
        var c=keys[k].col, va=a[0][c], vb=b[0][c];
        var na=va==null, nb=vb==null;
        if(na||nb){ if(na&&nb) continue; return (na?1:-1)*(keys[k].desc?-1:1); }
        va=String(va); vb=String(vb);
        if(va!==vb) return (va<vb?-1:1)*(keys[k].desc?-1:1);
      }
      return a[1]-b[1];
    }).map(function(x){return x[0];});
  };
}

/* ─── RENDER SHELL ──────────────────────────────────────────── */
function renderHistoryShell(){
  var wrap=document.getElementById('mod-history');if(!wrap)return;
  /* Счетоводител без обекти (roleNoKasaData): без „Дневен преглед“ (само касов;
     с един подтаб лента не трябва) и без касовите типове в търсенето. */
  var noKasa=roleNoKasaData();
  /* Default period: current month */
  var now=new Date();
  /* localDateISO, НЕ toISOString(): new Date(г,м,д) е МЕСТНА полунощ, а в UTC
     това е предният ден — периодът излизаше 31.08–29.09 вместо 01.09–30.09,
     и то по цял ден, не само нощем. */
  var firstDay=localDateISO(new Date(now.getFullYear(),now.getMonth(),1));
  var lastDay =localDateISO(new Date(now.getFullYear(),now.getMonth()+1,0));

  wrap.innerHTML='<div class="page"><div id="h-patna" style="display:none;"></div><div id="h-main">'+
    '<div class="pg-title">📊 История & Търсене</div>'+
    '<div class="pg-sub">Преглед на всички записи по период, магазин и тип</div>'+

    '<button type="button" class="btn btn-ghost" id="h-patna-btn" onclick="histPatnaOpen()" style="display:none;margin-bottom:14px;">🚗 Пътни книжки</button>'+
    /* Подтабове — същият вид като в Стока на път / За връщане */
    (noKasa?'':
    '<div style="display:flex;gap:0;margin-bottom:14px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;max-width:520px;">'+
      '<button id="h-st-daily" onclick="setHistSubtab(\'daily\')" style="flex:1;padding:9px;font-size:13px;font-weight:500;border:none;cursor:pointer;font-family:inherit;background:#fff;color:#64748b;">📅 Дневен преглед</button>'+
      '<button id="h-st-search" onclick="setHistSubtab(\'search\')" style="flex:1;padding:9px;font-size:13px;font-weight:500;border:none;cursor:pointer;font-family:inherit;background:#fff;color:#64748b;">🔍 Търсене по период</button>'+
    '</div>'+

    '<div id="h-sub-daily"><div id="daily-overview" style="margin-bottom:16px;"></div></div>')+
    '<div id="h-sub-search" style="display:none;">'+
    '<div class="card" style="margin-bottom:16px;">'+
      '<div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;">'+
        '<div style="flex:1 1 160px;min-width:160px;"><label class="fl">От дата</label>'+
          '<input type="date" class="fi" id="h-from" value="'+firstDay+'"></div>'+
        '<div style="flex:1 1 160px;min-width:160px;"><label class="fl">До дата</label>'+
          '<input type="date" class="fi" id="h-to" value="'+lastDay+'"></div>'+
        '<div style="flex:1 1 160px;min-width:160px;"><label class="fl">Магазин</label>'+
          '<select class="fi" id="h-store"><option value="">— Всички —</option></select></div>'+
        '<div style="flex:1 1 160px;min-width:160px;"><label class="fl">Тип</label>'+
          '<select class="fi" id="h-type">'+
            '<option value="all">Всички</option>'+
            '<option value="transport">Транспортни заявки</option>'+
            '<option value="client">Клиентски заявки</option>'+
            (noKasa?'':'<option value="kasa">Касови отчети</option>'+
            '<option value="storno">Сторно бележки</option>')+
          '</select></div>'+
        '<div style="flex:0 0 auto;"><label class="fl">&nbsp;</label>'+
          '<button onclick="runHistorySearch()" class="btn btn-green" style="width:100%;margin-top:0;">Търси →</button></div>'+
      '</div>'+
    '</div>'+

    '<div id="h-results">'+
      '<div style="text-align:center;padding:40px;color:#94a3b8;">'+
        '<div style="font-size:32px;margin-bottom:8px;">🔍</div>'+
        'Избери период и натисни Търси'+
      '</div>'+
    '</div>'+
    '</div>'+ /* край на #h-sub-search */
  '</div></div>';

  setHistSubtab(histSubtabGet());
  loadHistoryStores();
}

/* ─── RENDER RESULTS ────────────────────────────────────────── */
function renderHistoryResults(){
  var wrap=document.getElementById('h-results');if(!wrap)return;
  var from=histFilter.from,to=histFilter.to,store=histFilter.store;
  var totalT=histData.transport.length;
  var totalC=histData.client.length;
  var totalK=histData.kasa.length;
  var totalS=histData.storno.length;
  var totalAll=totalT+totalC+totalK+totalS;
  /* Тоастът изчезва след 2.5 сек — редът остава, докато резултатите са на екрана. */
  var partialRow=function(what,n){
    return '<div style="color:#dc2626;font-weight:600;font-size:13px;margin-bottom:10px;">⚠️ Непълни данни — '+what+': прочетени '+n+' реда, четенето прекъсна. Броят и списъкът по-долу не са пълни.</div>';
  };
  var trFailed=histData.transport.failed;
  var partialHtml=(trFailed?'<div id="h-tr-failed" style="color:#dc2626;font-weight:600;font-size:13px;margin-bottom:10px;">⚠️ Транспортните заявки не са заредени — '+esc(trFailed)+'. Резултатите са без тях.</div>':'')+
                  (histData.transport.partial?partialRow('транспорт',totalT):'')+
                  (histData.client.partial?partialRow('клиентски',totalC):'')+
                  (histData.kasa.partial?partialRow('каса',totalK):'')+
                  (histData.storno.partial?partialRow('сторно',totalS):'');

  if(!totalAll&&trFailed){ wrap.innerHTML=partialHtml; return; } /* провалът не е „няма записи“ */
  if(!totalAll){
    wrap.innerHTML=partialHtml+'<div class="card" style="text-align:center;padding:30px;color:#94a3b8;">'+
      '<div style="font-size:32px;margin-bottom:8px;">📭</div>'+
      'Няма записи за избрания период и филтри.</div>';
    return;
  }

  var html=partialHtml+'<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:14px;">'+
    '<div style="font-size:13px;color:var(--muted);">'+
      'Период: <b>'+fmtDate(from)+' — '+fmtDate(to)+'</b>'+
      (store?' &nbsp;|&nbsp; Магазин: <b>'+esc(store)+'</b>':'')+
      ' &nbsp;|&nbsp; Общо: <b>'+totalAll+'</b> записа'+
    '</div>'+
    '<div style="display:flex;gap:8px;">'+
    '<button onclick="printHistoryReport()" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:8px;padding:7px 14px;font-size:13px;font-weight:500;cursor:pointer;">🖨 Разпечатай отчета</button>'+
    /* Excel-ът е само от касови листове — без касови данни няма какво да изнесе. */
    (roleNoKasaData()?'':'<button onclick="exportKasaToExcel()" style="border:1px solid #16a34a;background:#f0fdf4;color:#16a34a;border-radius:8px;padding:7px 14px;font-size:13px;font-weight:600;cursor:pointer;">📊 Експорт Excel</button>')+
    '</div>'+
  '</div>';

  /* Статистически карти */
  html+='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin-bottom:16px;">';
  if(histData.transport.length){
    html+=metricCard('🚚 Транспортни заявки',histData.transport.length,'записа','#2563eb');
  }
  if(histData.client.length){
    var doneC=histData.client.filter(function(o){return o.status==='done';}).length;
    html+=metricCard('📋 Клиентски заявки',histData.client.length,'общо / '+doneC+' изпълнени','#16a34a');
  }
  if(histData.kasa.length){
    var totalRaz=histData.kasa.reduce(function(s,r){return s+(parseFloat(r.razlika)||0);},0);
    var razStr=(totalRaz<0?'–':'')+Math.abs(totalRaz).toFixed(2)+' EUR разлика';
    html+=metricCard('💰 Касови отчети',histData.kasa.length,'ПОС отчета / '+razStr,'#d97706');
  }
  if(histData.storno.length){
    var flaggedS=histData.storno.filter(function(r){return stornoIndicator(r.returned_sum,r.new_sum,r.articles).flagged;}).length;
    var stornoCard=metricCard('🧾 Сторно бележки',histData.storno.length,flaggedS?'⚠️ '+flaggedS+' с по-малка сума':'без разминавания',flaggedS?'#dc2626':'#16a34a');
    html+=flaggedS?'<div id="h-storno-metric" onclick="histStornoShowFlagged()" style="cursor:pointer;" title="Покажи само бележките с по-малка сума">'+stornoCard+'</div>':stornoCard;
  }
  html+='</div>';

  /* Транспортни заявки */
  if(histData.transport.length){
    html+='<div class="card" style="margin-bottom:14px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">'+
        '<div class="card-title" style="margin:0;">🚚 Транспортни заявки ('+histData.transport.length+')</div>'+
      '</div>'+
      '<div class="tbl-wrap tbl-compact tbl-auto"><table>'+
      '<thead><tr><th>Заявена</th><th>Магазин</th><th>Клиент</th><th>Продукт</th><th>Адрес</th><th>Доставка</th><th>Статус</th></tr></thead>'+
      '<tbody>'+
      histData.transport.map(function(o){
        /* „Заявена“ — денят на заявката, без час. o.hour е часът на ДОСТАВКАТА и
           стои в „Доставка“ (както в таб Транспорт, 956df16); без delivery — „—“
           и под него часът в сиво. Филтърът и подредбата остават по date. */
        return '<tr>'+
          '<td>'+esc(fmtDate(o.date))+'</td>'+
          '<td>'+esc(o.store_name||'')+'</td>'+
          '<td><b>'+esc(o.customer_name||'')+'</b><br><small style="color:#94a3b8;">'+esc(o.phone||'')+'</small>'+
            (o.client_order_num?'<br><small style="color:#1d4ed8;">📋 Клиентска заявка №'+esc(o.client_order_num)+'</small>':'')+'</td>'+
          '<td>'+esc(o.product||'')+'<br><small style="color:#94a3b8;">'+(o.sap?'SAP: '+esc(o.sap):'')+'</small></td>'+
          '<td style="font-size:11px;">'+esc(o.address||'')+'</td>'+
          '<td>'+(o.delivery
            ? '<b>'+esc(fmtDate(o.delivery))+'</b>'+(o.hour?' '+esc(o.hour):'')
            : '—'+(o.hour?'<br><small style="color:#94a3b8;">'+esc(o.hour)+'</small>':''))+'</td>'+
          /* Същото правило като в таб Транспорт — чакащ стока транспорт не е просрочен */
          '<td>'+statusBadge((o.awaiting_stock&&['done','refused','postponed'].indexOf(o.status)<0)?'awaiting':calcStatus(o.delivery,o.status))+stockArrivedBadge(o)+lateBadge(o)+'</td>'+
        '</tr>';
      }).join('')+
      '</tbody></table></div></div>';
  }

  /* Клиентски заявки */
  if(histData.client.length){
    html+='<div class="card" style="margin-bottom:14px;">'+
      '<div class="card-title">📋 Клиентски заявки ('+histData.client.length+')</div>'+
      '<div class="tbl-wrap tbl-compact tbl-auto"><table>'+
      '<thead><tr><th>№</th><th>Дата</th><th>Магазин</th><th>Клиент</th><th>Продукт</th><th>Доставка</th><th>Статус</th></tr></thead>'+
      '<tbody>'+
      histData.client.map(function(o){
        return '<tr>'+
          '<td style="font-family:monospace;font-size:11px;">'+esc(o.in_num||'—')+'</td>'+
          /* Същият модал като в живия таб — openClientOrderDetail() търси реда
             и в histData.client, затова тук няма копие на логиката. */
          '<td data-id="'+o.id+'" onclick="openClientOrderDetail(this.dataset.id)" title="Отвори заявката" style="cursor:pointer;">'+esc(o.date||'')+'<br><small style="color:#94a3b8;">'+esc(o.hour||'')+'</small></td>'+
          '<td>'+esc(o.store_name||'')+'</td>'+
          '<td><b>'+esc(o.customer_name||'')+'</b>'+histGroupBadge(o)+'<br><small style="color:#94a3b8;">'+esc(o.phone||'')+'</small></td>'+
          '<td data-id="'+o.id+'" onclick="openClientOrderDetail(this.dataset.id)" title="Отвори заявката" style="cursor:pointer;">'+histCoItemsCell(o)+'</td>'+
          /* Ориентировъчната дата от ЦО се търси и в История, не само в живия таб */
          '<td><b>'+fmtDate(o.delivery)+'</b>'+
            (o.delivery_reason?'<br><small style="color:#64748b;">'+esc(o.delivery_reason)+'</small>':'')+
            (o.co_eta?'<br><small style="color:#047857;">🏭 ЦО: '+fmtDate(o.co_eta)+'</small>':'')+
            (o.co_note?'<br><small style="color:#94a3b8;">'+esc(o.co_note)+'</small>':'')+'</td>'+
          '<td>'+statusBadge(calcStatus(o.delivery,o.status))+lateBadge(o)+'</td>'+
        '</tr>';
      }).join('')+
      '</tbody></table></div></div>';
  }

  /* Касови отчети */
  if(histData.kasa.length){
    /* Групирай по дата */
    var byDate={};
    histData.kasa.forEach(function(r){
      var d=r.date||'';
      if(!byDate[d])byDate[d]={date:d,store:r.store_name,reports:[],tCash:0,tCount:0,tRaz:0,tInkaso:0};
      byDate[d].reports.push(r);
      byDate[d].tCash  +=parseFloat(r.cash_turnover)||0;
      byDate[d].tCount +=parseFloat(r.counted_cash)||0;
      byDate[d].tRaz   +=parseFloat(r.razlika)||0;
      byDate[d].tInkaso+=r._inkaso||0;
    });
    var dates=Object.keys(byDate).sort().reverse();
    var kasaDetailShown={};
    var allRaz=histData.kasa.reduce(function(s,r){return s+(parseFloat(r.razlika)||0);},0);
    var razCol=allRaz<0?'#dc2626':allRaz>0?'#d97706':'#16a34a';

    html+='<div class="card">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">'+
        '<div class="card-title" style="margin:0;">💰 Касови отчети ('+histData.kasa.length+' ПОС отчета)</div>'+
        '<div style="font-size:13px;font-weight:700;color:'+razCol+';">Обща разлика: '+(allRaz<0?'–':'')+Math.abs(allRaz).toFixed(2)+' EUR</div>'+
      '</div>'+
      '<div class="tbl-wrap tbl-compact tbl-auto"><table>'+
      '<thead><tr><th>Дата</th><th>Магазин</th><th>ПОС</th><th>Касиер</th><th>В брой</th><th>Инкасо</th><th>Налични</th><th>Разлика</th><th>Статус</th><th>Детайли</th></tr></thead>'+
      '<tbody>'+
      histData.kasa.map(function(r){
        /* „Детайли →“ отваря целия ден на магазина (openKasaDetail(магазин, дата)) — достатъчно е
           веднъж на магазин+ден, на останалите ПОС редове клетката е празна. */
        var detKey=(r.store_name||'')+'|'+(r.date||'');
        var firstOfDay=!kasaDetailShown[detKey]; kasaDetailShown[detKey]=true;
        var inkaso=calcInkaso(r);
        var raz=parseFloat(r.razlika)||0;
        var razC=raz<0?'#dc2626':raz>0?'#d97706':'#16a34a';
        return '<tr>'+
          '<td>'+fmtDate(r.date)+'</td>'+
          '<td>'+esc(r.store_name||'')+'</td>'+
          '<td style="text-align:center;font-weight:600;">'+esc(String(r.pos_number||''))+'</td>'+
          '<td>'+esc(r.cashier_name||'')+'</td>'+
          '<td style="font-family:monospace;">'+fmtMoney(r.cash_turnover)+'</td>'+
          '<td style="font-family:monospace;">'+fmtMoney(inkaso)+'</td>'+
          '<td style="font-family:monospace;">'+fmtMoney(r.counted_cash)+'</td>'+
          '<td style="font-family:monospace;font-weight:700;color:'+razC+';">'+(raz<0?'–':'')+Math.abs(raz).toFixed(2)+' EUR</td>'+
          '<td>'+(r.status==='confirmed'?'✅':r.status==='returned'?'↩':'✏️')+'</td>'+
        '<td>'+(firstOfDay?'<button onclick="openKasaDetail(\''+r.store_name+'\',' + '\''+r.date+'\')" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:5px;padding:2px 9px;font-size:11px;cursor:pointer;">Детайли →</button>':'')+'</td>'+
        '</tr>';
      }).join('')+
      '</tbody></table></div></div>';
  }

  /* Сторно бележки */
  if(histData.storno.length){
    var canReturnStorno=['admin','accounting'].indexOf(currentUser.role)>=0;
    var flaggedTotal=histData.storno.filter(function(r){return stornoIndicator(r.returned_sum,r.new_sum,r.articles).flagged;}).length;
    /* Правилото е САМО stornoIndicator (kasa.js) — тук няма второ сравнение на сумите. */
    var histStornoFilterOn=histStornoOnlyFlagged&&flaggedTotal>0;
    var stornoShown=histStornoFilterOn
      ? histData.storno.filter(function(r){return stornoIndicator(r.returned_sum,r.new_sum,r.articles).flagged;})
      : histData.storno;
    html+='<div class="card" id="h-storno-card" style="margin-top:14px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">'+
        '<div class="card-title" style="margin:0;">🧾 Сторно бележки ('+(histStornoFilterOn?stornoShown.length+' от '+histData.storno.length:histData.storno.length)+')</div>'+
        (flaggedTotal?'<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">'+
          '<div style="font-size:13px;font-weight:700;color:#dc2626;">⚠️ '+flaggedTotal+' с по-малка сума на новата покупка</div>'+
          '<button id="h-storno-only-flagged" onclick="histStornoToggleFlagged()" aria-pressed="'+(histStornoFilterOn?'true':'false')+'" style="border:1px solid #dc2626;background:'+(histStornoFilterOn?'#dc2626':'#fef2f2')+';color:'+(histStornoFilterOn?'#fff':'#dc2626')+';border-radius:20px;padding:4px 12px;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;">'+(histStornoFilterOn?'✓ ':'')+'Само с по-малка сума</button>'+
        '</div>':'')+
      '</div>'+
      '<div class="tbl-wrap tbl-compact tbl-auto"><table>'+
      '<thead><tr>'+
        /* Сборът на ширините е 100% заедно с „Действие“ (22.12.2026) — над 100 таблицата излизаше от картата. */
        '<th style="width:6%;white-space:nowrap;">Дата сторно</th>'+
        '<th style="width:6%;white-space:nowrap;">Дата бон</th>'+
        '<th style="width:8%;white-space:nowrap;">Магазин</th>'+
        '<th style="width:17%;">Артикул/и</th>'+
        '<th style="width:7%;white-space:nowrap;">Сума върнат</th>'+
        '<th style="width:16%;">Причина</th>'+
        '<th style="width:15%;">Реална замяна</th>'+
        '<th style="width:6%;white-space:nowrap;">Сума нов</th>'+
        '<th style="width:7%;white-space:nowrap;">Индикация</th>'+
        '<th style="width:6%;white-space:nowrap;">Статус</th>'+(canReturnStorno?'<th style="width:6%;">Действие</th>':'')+'</tr></thead>'+
      '<tbody>'+
      stornoShown.slice().sort(function(a,b){return stornoSortPriority(a)-stornoSortPriority(b);}).map(function(r){
        var ind=stornoIndicator(r.returned_sum,r.new_sum,r.articles);
        var rowBg=ind.flagged?ind.bg:(r.status==='returned'?'#fffbeb':(r.status==='resubmitted'?'#eff6ff':null));
        var statusBadge=
          r.status==='returned'   ? '<span style="background:#fed7aa;color:#9a3412;padding:2px 7px;border-radius:20px;font-size:10px;font-weight:600;white-space:nowrap;">↩ Върнат</span>' :
          r.status==='resubmitted'? '<span style="background:#dbeafe;color:#1e40af;padding:2px 7px;border-radius:20px;font-size:10px;font-weight:600;white-space:nowrap;">🔄 Изпратен отново</span>' :
          '';
        var colspan=canReturnStorno?11:10;
        var row='<tr'+(rowBg?' style="background:'+rowBg+';"':'')+'>'+
          '<td style="white-space:nowrap;">'+fmtDate(r.storno_date)+'</td>'+
          '<td style="white-space:nowrap;">'+fmtDate(r.original_receipt_date)+'</td>'+
          '<td style="white-space:nowrap;">'+esc(r.store_name||'')+'</td>'+
          '<td style="overflow-wrap:anywhere;">'+stornoItemsListHtml(r,'returned')+'</td>'+
          '<td style="font-family:DM Mono,monospace;white-space:nowrap;">'+fmtMoney(r.returned_sum)+'</td>'+
          /* Видът и номерата (кл. заявка / рекламация) са в същата клетка — stornoReasonCellHtml (kasa.js), като в Каса → Сторно. */
          '<td style="font-size:12px;overflow-wrap:anywhere;" class="h-storno-reason">'+(stornoReasonCellHtml(r)||'—')+'</td>'+
          '<td style="overflow-wrap:anywhere;">'+stornoItemsListHtml(r,'replacement')+'</td>'+
          '<td style="font-family:DM Mono,monospace;white-space:nowrap;">'+fmtMoney(r.new_sum)+'</td>'+
          '<td style="white-space:nowrap;"><span style="font-weight:700;color:'+ind.color+';font-size:12px;">'+ind.label+'</span></td>'+
          '<td>'+statusBadge+'</td>'+
          (canReturnStorno?'<td>'+(r.status!=='returned'?'<button onclick="returnStornoForComment(\''+r.id+'\')" style="border:1px solid #d97706;background:#fffbeb;color:#d97706;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;white-space:normal;">↩ Върни за коментар</button>':'')+'</td>':'')+
        '</tr>';
        /* Видим ред с причината за връщане / пояснението от магазина — не само tooltip */
        if(r.status==='returned'){
          row+='<tr'+(rowBg?' style="background:'+rowBg+';"':'')+'>'+
            '<td colspan="'+colspan+'" style="padding:8px 14px;font-size:12px;color:#9a3412;">'+
              '<b>Причина за връщане:</b> '+esc(r.return_reason||'')+' &nbsp;·&nbsp; върнато от '+esc(r.returned_by||'')+
            '</td></tr>';
        } else if(r.status==='resubmitted'&&r.store_comment){
          row+='<tr'+(rowBg?' style="background:'+rowBg+';"':'')+'>'+
            '<td colspan="'+colspan+'" style="padding:8px 14px;font-size:12px;color:#1e40af;">'+
              '<b>Пояснение от магазина:</b> '+esc(r.store_comment)+' &nbsp;·&nbsp; от '+esc(r.resubmitted_by||'')+
            '</td></tr>';
        }
        return row;
      }).join('')+
      '</tbody></table></div></div>';
  }

  /* Секция Документи за периода */
  if(histData.kasa.length){
    /* 01.09–31.10 са 1427 документа (11.10.2026) — kasa-api чете на страници.
       Същата заявка като в Excel. */
    /* kasa-api (R20): редът на „documents“ в kasa-api е същият като тук. */
    kasaRangeGet('documents',histKasaParams(['documents'],histFilter.from,histFilter.to,histFilter.store)).then(function(docs){
      if(!Array.isArray(docs)||(!docs.length&&!docs.partial)) return;
      var docTypes={pos:'ПОС',glavna:'Главна каса',zoborot:'Равнение',other:'Друго'};
      var docHtml=(docs.partial?partialRow('документи',docs.length):'')+
        '<div class="card" style="margin-top:14px;">'+
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">'+
          '<div class="card-title" style="margin:0;">📎 Прикачени документи ('+docs.length+')</div>'+
          '<div style="font-size:11px;color:#64748b;">Преглед в портала · Изтегляне от Supabase Storage</div>'+
        '</div>'+
        '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;">';
      docs.forEach(function(d){
        var isPdf = /\.pdf$/i.test(d.file_name||'');
        var icon = isPdf ? '📄' : '🖼️';
        var bg = isPdf ? '#eff6ff' : '#f0fdf4';
        var border = isPdf ? '#bfdbfe' : '#bbf7d0';
        docHtml+='<div style="border:1px solid '+border+';background:'+bg+';border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:6px;">'+
          '<div style="font-size:22px;text-align:center;">'+icon+'</div>'+
          '<div style="font-size:11px;font-weight:600;color:#0f172a;text-align:center;word-break:break-all;">'+esc(d.file_name||'')+'</div>'+
          '<div style="font-size:10px;color:#64748b;text-align:center;">'+esc(d.store_name||'')+' · '+fmtDate(d.date)+'</div>'+
          '<div style="font-size:10px;color:#64748b;text-align:center;">'+(docTypes[d.report_type]||d.report_type||'')+'</div>'+
          /* kasa-api (R22): линкът по id на реда (doc_url, 300 сек), без anon ключ. */
          '<button data-id="'+esc(d.id)+'" onclick="histPreviewDocById(this.dataset.id)"'+
            ' style="border:1px solid #2563eb;background:#fff;color:#2563eb;border-radius:6px;padding:4px 8px;font-size:11px;cursor:pointer;font-weight:600;">👁 Преглед</button>'+
        '</div>';
      });
      docHtml+='</div></div>';
      var existing=document.getElementById('h-results');
      if(existing) existing.innerHTML+=docHtml;
    }).catch(function(e){
      /* kasa-api: провалът се вижда — липсваща секция би изглеждала като „няма документи“. */
      if(!(e&&e.kasaApi)) return;
      var existing=document.getElementById('h-results');
      if(existing) existing.innerHTML+='<div id="h-docs-err" class="card" style="margin-top:14px;color:#991b1b;background:#fee2e2;border:1px solid #dc2626;">⚠️ Документите не се заредиха: '+esc(e.message)+'</div>';
    });
  }

  wrap.innerHTML=html;
}

/* "👥 2 от 3" и в История — групата се брои в рамките на заредения период.
   Ако част от общата поръчка е извън избрания диапазон, броят е по-малък;
   затова показваме и подсказка при задържане на мишката. */
function histGroupBadge(o){
  if(!o||!o.group_id)return '';
  var m=(histData.client||[]).filter(function(x){return x.group_id===o.group_id;})
    .sort(function(a,b){return String(a.in_num||'').localeCompare(String(b.in_num||''));});
  if(m.length<2)return '<span title="Част от обща поръчка — останалите заявки са извън избрания период" style="margin-left:5px;font-size:10px;font-weight:600;padding:2px 6px;border-radius:20px;background:#f1f5f9;color:#64748b;">👥 обща поръчка</span>';
  var pos=1;
  for(var i=0;i<m.length;i++) if(String(m[i].id)===String(o.id)) pos=i+1;
  return '<span title="Част от обща поръчка на този клиент" style="margin-left:5px;font-size:10px;font-weight:700;padding:2px 6px;border-radius:20px;background:#e0e7ff;color:#3730a3;">👥 '+pos+' от '+m.length+'</span>';
}

/* Чипът „Само с по-малка сума" в картата Сторно бележки. */
function histStornoToggleFlagged(){
  histStornoOnlyFlagged=!histStornoOnlyFlagged;
  renderHistoryResults();
}

/* Клик по метричната карта „⚠️ N с по-малка сума" — включва филтъра и скролва до таблицата. */
function histStornoShowFlagged(){
  histStornoOnlyFlagged=true;
  renderHistoryResults();
  var card=document.getElementById('h-storno-card');
  if(card&&card.scrollIntoView) card.scrollIntoView({behavior:'smooth',block:'start'});
}

function metricCard(label,val,sub,col){
  return '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;border-top:3px solid '+col+';">'+
    '<div style="font-size:11px;color:#64748b;margin-bottom:4px;">'+label+'</div>'+
    '<div style="font-size:24px;font-weight:700;color:'+col+';font-family:DM Mono,monospace;">'+val+'</div>'+
    '<div style="font-size:11px;color:#94a3b8;">'+sub+'</div>'+
  '</div>';
}

function fmtMoney(v){
  var n=parseFloat(v)||0;
  return (n<0?'–':'')+Math.abs(n).toFixed(2)+'EUR';
}

/* Текстов вариант на списъка с артикули (за Excel клетка) — "код — име; код — име".
   Пада обратно към старите /-разделени текстови полета за записи без items. */
function stornoItemsExcelText(r, kind){
  var rec = stornoItemsById[r.id];
  var items = rec ? rec[kind] : null;
  if(items && items.length){
    return items.map(function(it){
      return (it.sap_code||'')+(it.article_name?' — '+it.article_name:'');
    }).join('; ');
  }
  var codes = kind==='returned' ? r.articles : r.replacement_articles;
  var name  = kind==='returned' ? r.article_name : r.replacement_article_name;
  return codes ? (codes+(name?' — '+name:'')) : '';
}

/* ─── PRINT HISTORY REPORT ──────────────────────────────────── */
function printHistoryReport(){
  var from=histFilter.from,to=histFilter.to,store=histFilter.store;
  var totalT=histData.transport.length;
  var totalC=histData.client.length;
  var totalK=histData.kasa.length;

  var tCash=histData.kasa.reduce(function(s,r){return s+(parseFloat(r.cash_turnover)||0);},0);
  var tRaz =histData.kasa.reduce(function(s,r){return s+(parseFloat(r.razlika)||0);},0);
  var tDone=histData.client.filter(function(o){return o.status==='done';}).length;
  var razC =tRaz<0?'#dc2626':tRaz>0?'#d97706':'#16a34a';

  var kasaRows=histData.kasa.map(function(r){
    var ink=calcInkaso(r);
    var raz=parseFloat(r.razlika)||0;
    var rc=raz<0?'color:#dc2626':raz>0?'color:#d97706':'color:#16a34a';
    return '<tr>'+
      '<td>'+fmtDate(r.date)+'</td>'+
      '<td>'+esc(r.store_name||'')+'</td>'+
      '<td style="text-align:center;">'+esc(String(r.pos_number||''))+'</td>'+
      '<td>'+esc(r.cashier_name||'')+'</td>'+
      '<td style="text-align:right;font-family:monospace;">'+fmtMoney(r.cash_turnover)+'</td>'+
      '<td style="text-align:right;font-family:monospace;">'+fmtMoney(ink)+'</td>'+
      '<td style="text-align:right;font-family:monospace;">'+fmtMoney(r.counted_cash)+'</td>'+
      '<td style="text-align:right;font-family:monospace;font-weight:700;'+rc+'">'+(raz<0?'–':'')+Math.abs(raz).toFixed(2)+' EUR</td>'+
      '<td style="text-align:center;">'+(r.status==='confirmed'?'✅':r.status==='returned'?'↩':'✏️')+'</td>'+
    '</tr>';
  }).join('');

  var transportRows=histData.transport.map(function(o){
    return '<tr>'+
      '<td>'+esc(o.date||'')+'</td>'+
      '<td>'+esc(o.store_name||'')+'</td>'+
      '<td>'+esc(o.customer_name||'')+'</td>'+
      '<td>'+esc(o.phone||'')+'</td>'+
      '<td>'+(o.sap?esc(o.sap)+' — ':'')+esc(o.product||'')+'</td>'+
      '<td>'+esc(o.address||'')+'</td>'+
      '<td>'+fmtDate(o.delivery)+'</td>'+
      '<td>'+esc(o.status||'')+'</td>'+
    '</tr>';
  }).join('');

  var clientRows=histData.client.map(function(o){
    return '<tr>'+
      '<td>'+esc(o.in_num||'—')+'</td>'+
      '<td>'+esc(o.date||'')+'</td>'+
      '<td>'+esc(o.store_name||'')+'</td>'+
      '<td>'+esc(o.customer_name||'')+'</td>'+
      '<td>'+esc(o.phone||'')+'</td>'+
      /* Всички артикули, не само първия — справката е за хартия, детайл няма */
      '<td>'+histCoItemsPrint(o)+'</td>'+
      '<td>'+fmtDate(o.delivery)+(o.delivery_reason?'<br>'+esc(o.delivery_reason):'')+(o.co_eta?'<br>ЦО: '+fmtDate(o.co_eta):'')+'</td>'+
      /* Досега тук излизаше суровата стойност ("pending", "done") — в печатна
         справка за ръководството това няма как да е на английски. */
      '<td>'+esc(statusLabel(o.status))+'</td>'+
    '</tr>';
  }).join('');

  var win=window.open('','_blank','width=1000,height=700');
  win.document.write('<!DOCTYPE html><html lang="bg"><head><meta charset="UTF-8">'+
    '<title>История — '+fmtDate(from)+' до '+fmtDate(to)+'</title>'+
    '<style>'+
    '@page{size:A4 landscape;margin:10mm;}'+
    '*{box-sizing:border-box;margin:0;padding:0;}'+
    'body{font-family:Arial,sans-serif;font-size:9pt;color:#111;}'+
    'h1{font-size:14pt;margin-bottom:1mm;}'+
    'h2{font-size:11pt;margin:5mm 0 2mm;color:#2f2f2f;border-bottom:1px solid #ccc;padding-bottom:1mm;}'+
    'table{width:100%;border-collapse:collapse;margin-bottom:5mm;font-size:8.5pt;}'+
    'th{background:#2f2f2f;color:#fff;padding:3px 6px;text-align:left;font-size:8pt;}'+
    'td{padding:2px 6px;border-bottom:1px solid #e5e7eb;}'+
    'tr:nth-child(even) td{background:#f8fafc;}'+
    '.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:4mm;margin:3mm 0 5mm;}'+
    '.metric{border:1px solid #ccc;border-radius:4px;padding:3mm;text-align:center;}'+
    '.metric-val{font-size:16pt;font-weight:700;font-family:monospace;}'+
    '.metric-lbl{font-size:7.5pt;color:#666;}'+
    '@media print{button{display:none;}}'+
    '</style></head><body>'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4mm;">'+
      '<div>'+
        '<h1>ТЕМАКС — Исторически отчет</h1>'+
        '<div style="font-size:10pt;color:#444;">Период: '+fmtDate(from)+' — '+fmtDate(to)+(store?' &nbsp;|&nbsp; Магазин: '+esc(store):'&nbsp;|&nbsp; Всички магазини')+'</div>'+
        '<div style="font-size:8pt;color:#888;margin-top:1mm;">Изготвен: '+new Date().toLocaleString('bg-BG')+' от '+esc(currentUser.display_name||currentUser.email)+'</div>'+
      '</div>'+
      '<div style="text-align:right;font-size:9pt;color:#666;">'+
        'TeMAX Вътрешна платформа'+
      '</div>'+
    '</div>'+
    (histData.transport.failed||histData.transport.partial?
      '<div style="color:#dc2626;font-weight:700;">⚠️ '+(histData.transport.failed?'Транспортните заявки не са заредени — справката е без тях.':'Транспортните заявки са непълни — четенето прекъсна.')+'</div>':'')+
    '<div class="summary">'+
      '<div class="metric"><div class="metric-lbl">Транспортни заявки</div><div class="metric-val" style="color:#2563eb;">'+(histData.transport.failed?'—':totalT)+'</div></div>'+
      '<div class="metric"><div class="metric-lbl">Клиентски заявки</div><div class="metric-val" style="color:#16a34a;">'+totalC+'</div><div class="metric-lbl">'+tDone+' изпълнени</div></div>'+
      (roleNoKasaData()?'':'<div class="metric"><div class="metric-lbl">ПОС отчети</div><div class="metric-val" style="color:#d97706;">'+totalK+'</div></div>'+
      '<div class="metric" style="border-color:'+razC+'"><div class="metric-lbl">Обща касова разлика</div><div class="metric-val" style="color:'+razC+';">'+(tRaz<0?'–':'')+Math.abs(tRaz).toFixed(2)+'</div><div class="metric-lbl">EUR</div></div>')+
    '</div>'+
    (totalK?
      '<h2>💰 Касови отчети ('+totalK+')</h2>'+
      '<table><thead><tr><th>Дата</th><th>Магазин</th><th>ПОС</th><th>Касиер</th><th style="text-align:right;">В брой</th><th style="text-align:right;">Инкасо</th><th style="text-align:right;">Налични</th><th style="text-align:right;">Разлика</th><th>Статус</th></tr></thead>'+
      '<tbody>'+kasaRows+'</tbody></table>':'')+
    (totalT?
      '<h2>🚚 Транспортни заявки ('+totalT+')</h2>'+
      '<table><thead><tr><th>Дата</th><th>Магазин</th><th>Клиент</th><th>Телефон</th><th>Продукт</th><th>Адрес</th><th>Доставка</th><th>Статус</th></tr></thead>'+
      '<tbody>'+transportRows+'</tbody></table>':'')+
    (totalC?
      '<h2>📋 Клиентски заявки ('+totalC+')</h2>'+
      '<table><thead><tr><th>№</th><th>Дата</th><th>Магазин</th><th>Клиент</th><th>Телефон</th><th>Продукт</th><th>Доставка</th><th>Статус</th></tr></thead>'+
      '<tbody>'+clientRows+'</tbody></table>':'')+
    '<div style="text-align:center;margin-top:5mm;">'+
      '<button onclick="window.print()" style="border:none;background:#2563eb;color:#fff;padding:7px 20px;border-radius:5px;font-size:10pt;cursor:pointer;">🖨 Принтирай / Запази PDF</button>'+
    '</div>'+
  '</body></html>');
  win.document.close();
  setTimeout(function(){win.focus();},300);
}

/* ═══════════════════════════════════════════════════════════════
   EXCEL ЕКСПОРТ НА КАСОВИ ОТЧЕТИ
   Използва SheetJS (CDN) — зарежда се при първо извикване
══════════════════════════════════════════════════════════════ */

function exportKasaToExcel(){
  if(roleNoKasaData()) return;
  var from  = histFilter.from;
  var to    = histFilter.to;
  var store = histFilter.store;

  if(!from||!to){toast('Първо избери период и натисни Търси','#dc2626');return;}
  toast('⏳ Подготвя се Excel файлът...');

  function doExport(){
    var XLSX = window.XLSX;
    if(!XLSX){toast('Грешка при зареждане на SheetJS','#dc2626');return;}


    /* Сторно бележките идват заедно с редовете си (STORNO_SELECT), затова тук
       няма втора заявка за kasa_storno_items - останалите данни се теглят
       паралелно веднага след това. */
    /* sbGetAll + id като tiebreaker — над 1000 реда PostgREST реже тихо.
       При .partial файл НЕ се прави: лист „Сторно“ с ОБЩО от непълни редове
       изглежда като пълен отчет и така тръгва нататък. */
    /* kasa-api (R21): същите четения през „range“ — сторното, после трите
       вида в една заявка и купюрите отделно (cols:'denoms' важи само за
       reports). Редът — като в старите заявки. */
    var xP=histKasaParams(['zoborot','glavna','documents'],from,to,store);
    var xD=histKasaParams(['reports'],from,to,store); xD.cols='denoms';
    kasaRangeGet('storno',histKasaParams(['storno'],from,to,store),
      histKasaSorter(['storno_date.desc','store_name.asc','id.desc'])).then(function(stornoRes){
      var stornoAll = Array.isArray(stornoRes) ? stornoRes : [];
      if(stornoAll.partial){
        toast('⚠️ Непълни данни — сторно: прочетени '+stornoAll.length+' реда, четенето прекъсна. Excel не е създаден, опитай пак.','#dc2626');
        return;
      }
      stornoIndexItems(stornoAll);

      /* sbGetAll + id като tiebreaker и за трите. Лист „Документи“ излезе
         с точно 1000 реда за 01.09–31.10 (1427 в базата, 11.10.2026).
         histData.kasa (ПОС отчетите в листовете по магазини) идва от
         търсенето на екрана — и неговото .partial спира файла. */
      return Promise.all([
        kasaRangeGet('zoborot',xP,histKasaSorter(['date.desc','id.desc'])),
        kasaRangeGet('glavna',xP,histKasaSorter(['date.desc','id.desc'])),
        kasaRangeGet('documents',xP),
        /* Купюрите на ПОС отчетите — за „Разлика“ на Главна каса, смятана като
           на екрана. Отделна заявка, не histData.kasa: то е празно, ако
           търсенето е било за друг тип. */
        kasaRangeGet('reports',xD,histKasaSorter(['date.desc','id.desc']))
      ]).then(function(res){
      var zobAll   = Array.isArray(res[0]) ? res[0] : [];
      var glAll    = Array.isArray(res[1]) ? res[1] : [];
      var docsAll  = Array.isArray(res[2]) ? res[2] : [];
      var glReps   = Array.isArray(res[3]) ? res[3] : [];
      var cut = [['каса', histData.kasa], ['равнение на оборота', zobAll], ['главна каса', glAll], ['документи', docsAll], ['ПОС за главна каса', glReps]]
        .filter(function(p){ return p[1].partial; });
      if(cut.length){
        toast('⚠️ Непълни данни — '+cut.map(function(p){ return p[0]+': прочетени '+p[1].length+' реда'; }).join(', ')+
              '. Excel не е създаден, опитай пак.','#dc2626');
        return;
      }

      var wb = XLSX.utils.book_new();

      /* ════════════════════════════════════════════════
         ЛИСТА ПО МАГАЗИНИ
      ════════════════════════════════════════════════ */
      /* Намираме всички уникални магазини */
      var storeNames = [];
      histData.kasa.forEach(function(r){
        if(r.store_name && storeNames.indexOf(r.store_name) < 0) storeNames.push(r.store_name);
      });
      zobAll.forEach(function(z){
        if(z.store_name && storeNames.indexOf(z.store_name) < 0) storeNames.push(z.store_name);
      });
      glAll.forEach(function(g){
        if(g.store_name && storeNames.indexOf(g.store_name) < 0) storeNames.push(g.store_name);
      });
      storeNames.sort(function(a,b){return a.localeCompare(b,'bg');});

      storeNames.forEach(function(storeName){
        var storeReps = histData.kasa.filter(function(r){return r.store_name===storeName;});
        var storeZobs = zobAll.filter(function(z){return z.store_name===storeName;});
        var storeGls  = glAll.filter(function(g){return g.store_name===storeName;});

        var wsData = [];

        /* ── ЗАГЛАВЕН РЕД ── */
        wsData.push(['ТеМАХ — Касов отчет по магазин']);
        wsData.push(['Магазин:', storeName]);
        wsData.push(['Период:', from + ' — ' + to]);
        wsData.push([]);

        /* ════════ ПОС ОТЧЕТИ ════════ */
        wsData.push(['ПОС ОТЧЕТИ']);
        wsData.push([
          'Дата','ПОС №','Каса №','Касиер',
          'Общ оборот','В брой','Карта','Сторна','Нето в брой',
          /* Купюри */
          'Банк. 500','Банк. 200','Банк. 100','Банк. 50','Банк. 20','Банк. 10','Банк. 5','Банк. 2','Банк. 1',
          'Мон. 0.50','Мон. 0.20','Мон. 0.10','Мон. 0.05','Мон. 0.02','Мон. 0.01',
          'Общо налични',
          /* Инкасо */
          'Инк. 500','Инк. 200','Инк. 100','Инк. 50','Инк. 20','Инк. 10','Инк. 5',
          'Сума инкасо',
          /* Резултат */
          'Разлика','Статус','Върнат от','Причина'
        ]);

        storeReps.forEach(function(r){
          var inkaso_vals = [500,200,100,50,20,10,5].map(function(v){ return parseInt(r['inkaso_'+v])||0; });
          var inkasoTotal = inkaso_vals.reduce(function(s,q,i){ return s + q*[500,200,100,50,20,10,5][i]; }, 0);
          var cash = parseFloat(r.cash_turnover)||0;
          var storna = parseFloat(r.storna_total)||0;
          var statusStr = r.status==='confirmed'?'Потвърден':r.status==='returned'?'Върнат':'Чернова';
          wsData.push([
            r.date||'',
            r.pos_number||'',
            r.kasa_number||'',
            r.cashier_name||'',
            parseFloat(r.total_turnover)||0,
            cash,
            parseFloat(r.card_turnover)||0,
            storna,
            Math.round((cash - storna)*100)/100,
            /* Купюри */
            parseInt(r.bills_500)||0, parseInt(r.bills_200)||0, parseInt(r.bills_100)||0,
            parseInt(r.bills_50)||0,  parseInt(r.bills_20)||0,  parseInt(r.bills_10)||0,
            parseInt(r.bills_5)||0,   parseInt(r.bills_2)||0,   parseInt(r.bills_1)||0,
            parseInt(r.coins_50)||0,  parseInt(r.coins_20)||0,  parseInt(r.coins_10)||0,
            parseInt(r.coins_5)||0,   parseInt(r.coins_2)||0,   parseInt(r.coins_1)||0,
            parseFloat(r.counted_cash)||0,
            /* Инкасо */
            inkaso_vals[0], inkaso_vals[1], inkaso_vals[2], inkaso_vals[3],
            inkaso_vals[4], inkaso_vals[5], inkaso_vals[6],
            Math.round(inkasoTotal*100)/100,
            /* Резултат */
            parseFloat(r.razlika)||0,
            statusStr,
            r.returned_by||'',
            r.return_reason||''
          ]);
        });

        /* Сборен ред за ПОС */
        if(storeReps.length){
          var totTurn = storeReps.reduce(function(s,r){return s+(parseFloat(r.total_turnover)||0);},0);
          var totCash = storeReps.reduce(function(s,r){return s+(parseFloat(r.cash_turnover)||0);},0);
          var totCard = storeReps.reduce(function(s,r){return s+(parseFloat(r.card_turnover)||0);},0);
          var totCount= storeReps.reduce(function(s,r){return s+(parseFloat(r.counted_cash)||0);},0);
          var totRaz  = storeReps.reduce(function(s,r){return s+(parseFloat(r.razlika)||0);},0);
          var totInk  = storeReps.reduce(function(s,r){
            return s + [500,200,100,50,20,10,5].reduce(function(ss,v){return ss+(parseInt(r['inkaso_'+v])||0)*v;},0);
          },0);
          wsData.push([
            'ОБЩО','','','',
            Math.round(totTurn*100)/100, Math.round(totCash*100)/100,
            Math.round(totCard*100)/100, '','',
            '','','','','','','','','',
            '','','','','','',
            Math.round(totCount*100)/100,
            '','','','','','','',
            Math.round(totInk*100)/100,
            Math.round(totRaz*100)/100,
            '','',''
          ]);
        }

        wsData.push([]);

        /* ════════ ГЛАВНА КАСА ════════ */
        wsData.push(['ГЛАВНА КАСА']);
        wsData.push([
          'Дата',
          'Банк. 500','Банк. 200','Банк. 100','Банк. 50','Банк. 20','Банк. 10','Банк. 5','Банк. 2','Банк. 1',
          'Мон. 0.50','Мон. 0.20','Мон. 0.10','Мон. 0.05','Мон. 0.02','Мон. 0.01',
          /* counted_cash на Главна каса е САМО колона „Главна“, а Разлика е
             с всички ПОС отчети за деня (kasa.js glavnaAllCounted). */
          'Главна налични','Служебно въведени','Наличност SAP','Разлика','Статус'
        ]);
        storeGls.forEach(function(g){
          /* Трети клон, както е за ПОС отчетите по-горе. Без него върнатата
             Главна каса излизаше в Excel като „Чернова". */
          var statusStr = g.status==='confirmed'?'Потвърдена':g.status==='returned'?'Върната':'Чернова';
          wsData.push([
            g.date||'',
            parseInt(g.bills_500)||0, parseInt(g.bills_200)||0, parseInt(g.bills_100)||0,
            parseInt(g.bills_50)||0,  parseInt(g.bills_20)||0,  parseInt(g.bills_10)||0,
            parseInt(g.bills_5)||0,   parseInt(g.bills_2)||0,   parseInt(g.bills_1)||0,
            parseInt(g.coins_50)||0,  parseInt(g.coins_20)||0,  parseInt(g.coins_10)||0,
            parseInt(g.coins_5)||0,   parseInt(g.coins_2)||0,   parseInt(g.coins_1)||0,
            parseFloat(g.counted_cash)||0,
            parseFloat(g.slujebno)||0,
            parseFloat(g.sap_balance)||0,
            /* Смятана като на екрана, не записаната: записаната остарява, ако
               ПОС отчет се поправи след записа на Главна каса. */
            glavnaRazlikaFrom(g, glReps.filter(function(r){ return r.store_name===g.store_name && r.date===g.date; })),
            statusStr
          ]);
        });
        if(!storeGls.length) wsData.push(['Няма данни']);

        wsData.push([]);

        /* ════════ РАВНЕНИЕ ════════ */
        wsData.push(['РАВНЕНИЕ НА ОБОРОТА']);
        wsData.push([
          'Дата',
          'В брой BGN','В брой EUR','Карта EUR','Банков път EUR','Ваучери EUR',
          'POS оборот (без банков)',
          'ФУ1 Общ','ФУ1 Сторно','ФУ1 Нето',
          'ФУ2 Общ','ФУ2 Сторно','ФУ2 Нето',
          'ФУ3 Общ','ФУ3 Сторно','ФУ3 Нето',
          'Общо ФУ Нето','Разлика','Статус'
        ]);
        storeZobs.forEach(function(z){
          /* Среден род: „Равнението е върнато", за разлика от Главна каса. */
          var statusStr = z.status==='confirmed'?'Потвърдено':z.status==='returned'?'Върнато':'Чернова';
          wsData.push([
            z.date||'',
            parseFloat(z.cash_bgn)||0, parseFloat(z.cash_eur)||0,
            parseFloat(z.card_eur)||0, parseFloat(z.bank_eur)||0, parseFloat(z.voucheri)||0,
            parseFloat(z.pos_no_bank)||0,
            parseFloat(z.fu1_gross)||0, parseFloat(z.fu1_discount)||0, parseFloat(z.fu1_net)||0,
            parseFloat(z.fu2_gross)||0, parseFloat(z.fu2_discount)||0, parseFloat(z.fu2_net)||0,
            parseFloat(z.fu3_gross)||0, parseFloat(z.fu3_discount)||0, parseFloat(z.fu3_net)||0,
            parseFloat(z.fu_total_net)||0,
            parseFloat(z.razlika)||0,
            statusStr
          ]);
        });
        if(!storeZobs.length) wsData.push(['Няма данни']);

        /* Добавяме листа — ограничаваме името до 31 символа (Excel лимит) */
        var sheetName = storeName.length > 28 ? storeName.slice(0,28) : storeName;
        var ws = XLSX.utils.aoa_to_sheet(wsData);
        ws['!cols'] = [
          {wch:12},{wch:7},{wch:7},{wch:20},
          {wch:12},{wch:12},{wch:12},{wch:12},{wch:12},
          {wch:8},{wch:8},{wch:8},{wch:8},{wch:8},{wch:8},{wch:8},{wch:8},{wch:8},
          {wch:8},{wch:8},{wch:8},{wch:8},{wch:8},{wch:8},
          {wch:13},{wch:8},{wch:8},{wch:8},{wch:8},{wch:8},{wch:8},{wch:8},{wch:13},
          {wch:13},{wch:12},{wch:16},{wch:28}
        ];
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
      });

      /* ════════════════════════════════════════════════
         ЛИСТ ОБОБЩЕНИЕ (всички магазини)
      ════════════════════════════════════════════════ */
      var summary = {};
      histData.kasa.forEach(function(r){
        var s = r.store_name||'Неизвестен';
        if(!summary[s]) summary[s] = {store:s,posCount:0,turnover:0,cash:0,card:0,inkaso:0,counted:0,razlika:0,confirmed:0,returned:0,draft:0};
        summary[s].posCount++;
        summary[s].turnover += parseFloat(r.total_turnover)||0;
        summary[s].cash     += parseFloat(r.cash_turnover)||0;
        summary[s].card     += parseFloat(r.card_turnover)||0;
        summary[s].inkaso   += [500,200,100,50,20,10,5].reduce(function(ss,v){return ss+(parseInt(r['inkaso_'+v])||0)*v;},0);
        summary[s].counted  += parseFloat(r.counted_cash)||0;
        summary[s].razlika  += parseFloat(r.razlika)||0;
        if(r.status==='confirmed') summary[s].confirmed++;
        else if(r.status==='returned') summary[s].returned++;
        else summary[s].draft++;
      });

      var sumRows = [
        ['ТеМАХ — Обобщение по магазини'],
        ['Период:', from + ' — ' + to],
        [],
        ['Магазин','ПОС Отчети','Общ оборот (EUR)','В брой (EUR)',
         'Карта (EUR)','Инкасо (EUR)','Налични (EUR)','Разлика (EUR)',
         'Потвърдени','Върнати','Чернови']
      ];
      var totTurnSum=0, totRazSum=0;
      Object.values(summary).sort(function(a,b){return a.store.localeCompare(b.store,'bg');}).forEach(function(s){
        totTurnSum += s.turnover;
        totRazSum  += s.razlika;
        sumRows.push([
          s.store, s.posCount,
          Math.round(s.turnover*100)/100, Math.round(s.cash*100)/100,
          Math.round(s.card*100)/100,     Math.round(s.inkaso*100)/100,
          Math.round(s.counted*100)/100,  Math.round(s.razlika*100)/100,
          s.confirmed, s.returned, s.draft
        ]);
      });
      sumRows.push([
        'ОБЩО', Object.values(summary).reduce(function(s,r){return s+r.posCount;},0),
        Math.round(totTurnSum*100)/100, '','','','',
        Math.round(totRazSum*100)/100, '','',''
      ]);

      var wsSum = XLSX.utils.aoa_to_sheet(sumRows);
      wsSum['!cols'] = [{wch:20},{wch:12},{wch:16},{wch:14},{wch:12},{wch:12},{wch:14},{wch:14},{wch:12},{wch:10},{wch:10}];
      XLSX.utils.book_append_sheet(wb, wsSum, 'Обобщение');

      /* ════════════════════════════════════════════════
         ЛИСТ СТОРНО БЕЛЕЖКИ
      ════════════════════════════════════════════════ */
      if(stornoAll.length){
        var stornoRows = [
          ['Дата сторно','Дата бон','Магазин','Артикул/и','Сума върнат (EUR)',
           'Причина','Вид на причината','Клиентска заявка','№ рекламация','Заменени артикули','Сума нов (EUR)','Разлика (EUR)','Индикация','Статус','Причина за връщане','Пояснение от магазина']
        ];
        stornoAll.forEach(function(r){
          var ind=stornoIndicator(r.returned_sum,r.new_sum,r.articles);
          var statusLbl=r.status==='returned'?'↩ Върнат за коментар':(r.status==='resubmitted'?'🔄 Изпратен отново':'');
          stornoRows.push([
            r.storno_date||'',
            r.original_receipt_date||'',
            r.store_name||'',
            stornoItemsExcelText(r,'returned'),
            parseFloat(r.returned_sum)||0,
            r.reason||'',
            stornoReasonKindLabel(r.reason_kind),
            r.client_order_num||'',
            r.complaint_no||'',
            stornoItemsExcelText(r,'replacement'),
            parseFloat(r.new_sum)||0,
            ind.diff,
            ind.exempt?'➖ Капаро/Ваучер':(ind.flagged?'⚠️ ПО-МАЛКО':(ind.diff>0?'✅ ПОВЕЧЕ':'✅ РАВНО')),
            statusLbl,
            r.return_reason||'',
            r.store_comment||''
          ]);
        });
        var flaggedXl=stornoAll.filter(function(r){return stornoIndicator(r.returned_sum,r.new_sum,r.articles).flagged;}).length;
        stornoRows.push([]);
        stornoRows.push(['ОБЩО',stornoAll.length+' бележки','','','','','','','','','','⚠️ '+flaggedXl+' с по-малка сума','','','','']);
        var wsStorno = XLSX.utils.aoa_to_sheet(stornoRows);
        wsStorno['!cols'] = [{wch:12},{wch:12},{wch:18},{wch:34},{wch:14},{wch:22},{wch:18},{wch:18},{wch:14},{wch:34},{wch:14},{wch:12},{wch:14},{wch:16},{wch:24},{wch:24}];
        XLSX.utils.book_append_sheet(wb, wsStorno, 'Сторно бележки');
      }

      /* ════════════════════════════════════════════════
         ЛИСТ ДОКУМЕНТИ
      ════════════════════════════════════════════════ */
      if(docsAll.length){
        var docRows = [
          ['Дата','Магазин','Тип отчет','Тип документ','Файл','Качен от','Дата качване','Забележка']
        ];
        var docTypes = {pos:'ПОС Отчет', glavna:'Главна каса', zoborot:'Равнение', other:'Друго'};
        docsAll.forEach(function(d){
          docRows.push([
            d.date||'',
            d.store_name||'',
            docTypes[d.report_type]||d.report_type||'',
            docTypes[d.doc_type]||d.doc_type||'',
            d.file_name||'',
            d.uploaded_by||'',
            d.created_at ? d.created_at.slice(0,16).replace('T',' ') : '',
            'Преглед само в портала'
          ]);
        });
        var wsDoc = XLSX.utils.aoa_to_sheet(docRows);
        wsDoc['!cols'] = [{wch:12},{wch:18},{wch:14},{wch:14},{wch:30},{wch:20},{wch:18},{wch:24}];
        XLSX.utils.book_append_sheet(wb, wsDoc, 'Документи');
      }

      /* Генерираме файла */
      var fname = 'ТеМАХ_Каса_' + (store||'Всички_магазини') + '_' + from + '_' + to + '.xlsx';
      XLSX.writeFile(wb, fname);
      toast('✅ Excel изтеглен! ' + storeNames.length + ' магазина, ' + histData.kasa.length + ' отчета'+(stornoAll.length?', '+stornoAll.length+' сторно бележки':'')+'.');

      });
    }).catch(function(e){
      /* kasa-api: причината + че файл няма (заменя toast-а от kasaApiFailToast). */
      if(e&&e.kasaApi){ toast('Касовите данни не се заредиха: '+e.message+' Excel не е създаден.','#dc2626'); return; }
      console.error('Excel export error:', e);
      toast('Грешка при генериране на Excel','#dc2626');
    });
  }

  /* Зареждаме SheetJS ако не е наличен */
  if(window.XLSX){
    doExport();
  } else {
    var script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    script.onload = doExport;
    script.onerror = function(){ toast('Грешка при зареждане на SheetJS','#dc2626'); };
    document.head.appendChild(script);
  }
}




/* ── ПРЕГЛЕД НА ДОКУМЕНТ ── */
/* kasa-api (R22): по id на реда — kasaOpenDocById (kasa-docs.js) подписва
   през функцията и отваря нов раздел. Подписването с публичния ключ
   (previewKasaDoc) е махнато в етап 3г (02.12.2026). */
function histPreviewDocById(id){
  if(!id){toast('Липсва документ','#dc2626');return;}
  toast('⏳ Зареждане...');
  kasaOpenDocById(id);
}

/* Клетка „Продукт" за клиентска заявка в История — всички артикули през
   resolveItems() (o.product носи само items[0]). До 3 + „+N още", както в
   живия таб; пълният списък е в детайла. */
function histCoItemsCell(o){
  var c=itemsForCell(o,3);
  return c.list.map(function(it){
    return esc(it.product||'')+(c.total>1?' × '+esc(String(it.qty||1)):'')+
      '<br><small style="color:#94a3b8;">'+(it.sap?'SAP: '+esc(it.sap):'')+'</small>';
  }).join('<div style="border-top:1px dashed #e2e8f0;margin:3px 0;"></div>')+
    (c.more?'<div style="margin-top:3px;font-size:11px;font-weight:600;color:#2563eb;">+'+c.more+' още</div>':'');
}
/* Същото за печатната справка — там ВСИЧКИ артикули, детайл на хартия няма */
function histCoItemsPrint(o){
  var all=resolveItems(o);
  return all.map(function(it){
    return (it.sap?esc(it.sap)+' — ':'')+esc(it.product||'')+(all.length>1?' × '+esc(String(it.qty||1)):'');
  }).join('<br>');
}
