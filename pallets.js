/* pallets.js — Транспорт > Палети
   Всеки магазин попълва (обичайно всеки петък) наличните празни палети по типове.
   Admin/accounting/logistics виждат обобщена матрица по всички обекти, за да преценят
   дали да заявят транспорт за прибиране/размяна на палети. */

var palletsData = [];      /* за store изглед: история на записите на текущия магазин */
var palletsEditId = null;
/* За admin изгледа — за експорта: всички редове от прозореца (90 дни) на
   обектите от матрицата, и самите обекти. Матрицата показва само последния. */
var palletsAdminRows = [];
var palletsAdminStores = [];

var PALLET_TYPES = [
  { key:'euro_pallets',        label:'Европалет 120*80' },
  { key:'small_pallets',       label:'Малък палет 60*80' },
  { key:'nonstandard_pallets', label:'Нестандартен палет' },
  { key:'grate_pallets',       label:'Скара' },
  { key:'bilka_pallets',       label:'Палет Билка' }
];
/* Снабдяване гледа палетите по всички обекти (то заявява транспорт за
   прибиране), но НЕ е глобална роля никъде другаде — затова локален чек,
   а не разширяване на isGlobal() в shared.js. */
function palletsIsGlobal(){ return isGlobal() || (currentUser && currentUser.role==='supply'); }

function palletsStaleness(dateStr){
  if(!dateStr) return { label:'Няма данни', color:'#dc2626', bg:'#fef2f2', days:null };
  var days=Math.floor((new Date(today())-new Date(dateStr))/86400000);
  if(days<=7)  return { label:fmtDate(dateStr), color:'#16a34a', bg:null,      days:days };
  if(days<=14) return { label:fmtDate(dateStr)+' ('+days+' дни)', color:'#d97706', bg:'#fffbeb', days:days };
  return          { label:fmtDate(dateStr)+' ('+days+' дни)', color:'#dc2626', bg:'#fef2f2', days:days };
}

/* ─── LOAD ──────────────────────────────────────────────────── */
function loadPallets(){
  var wrap=document.getElementById('mod-pallets');if(!wrap)return;
  wrap.innerHTML='<div class="page"><div style="text-align:center;padding:30px;color:#94a3b8;">⏳ Зареждане...</div></div>';

  var lookback=new Date();lookback.setDate(lookback.getDate()-90);
  var lookbackStr=localDateISO(lookback);

  if(palletsIsGlobal()){
    Promise.all([
      sbGet('transport_pallets','report_date=gte.'+lookbackStr+'&order=report_date.desc'),
      /* Обектите идват от users, не от stores — същият източник и същият
         филтър (isReportableStore) като в отчетите и таб „Днес". stores
         държи и ЦО, складовете и обекти без потребители, затова матрицата
         показваше редове, които никога не подават палети. */
      sbGet('users','select=store_name&order=store_name')
    ]).then(function(res){
      var rows=Array.isArray(res[0])?res[0]:[];
      var seenS={};
      var storeNames=(Array.isArray(res[1])?res[1]:[]).filter(function(u){
        if(!isReportableStore(u.store_name)||seenS[u.store_name])return false;
        seenS[u.store_name]=1;return true;
      }).map(function(u){return u.store_name;});
      var latestByStore={};
      rows.forEach(function(r){ if(!latestByStore[r.store_name]) latestByStore[r.store_name]=r; });
      palletsAdminStores=storeNames;
      palletsAdminRows=rows.filter(function(r){return storeNames.indexOf(r.store_name)>=0;});
      ppkLatest=latestByStore;
      renderPalletsAdmin(storeNames,latestByStore);
      ppkLoadAll();
    }).catch(function(){palletsAdminStores=[];palletsAdminRows=[];ppkLatest={};renderPalletsAdmin([],{});ppkLoadAll();});
  } else {
    sbGet('transport_pallets','store_name=eq.'+encodeURIComponent(currentUser.store_name)+'&report_date=gte.'+lookbackStr+'&order=report_date.desc').then(function(rows){
      palletsData=Array.isArray(rows)?rows:[];
      renderPalletsStore();
      ppkLoadStore();
    }).catch(function(){palletsData=[];renderPalletsStore();ppkLoadStore();});
  }
}

/* ═══════════════════════════════════════════════════════════════
   ADMIN ИЗГЛЕД — матрица по всички обекти
══════════════════════════════════════════════════════════════ */
function renderPalletsAdmin(storeNames,latestByStore){
  var wrap=document.getElementById('mod-pallets');if(!wrap)return;
  var missing=storeNames.filter(function(s){return !latestByStore[s];}).length;
  var stale=storeNames.filter(function(s){
    var r=latestByStore[s];if(!r)return false;
    var st=palletsStaleness(r.report_date);return st.days!==null&&st.days>7;
  }).length;

  /* Сборът е САМО по обектите в storeNames. Запис за обект извън списъка
     (склад, ЦО, закрит обект) не влиза, а обект без запис добавя 0 — не се
     пропуска мълчаливо, иначе „ОБЩО" щеше да изглежда като пълен сбор. */
  var withData=storeNames.filter(function(s){return !!latestByStore[s];}).length;
  /* Горната граница стои на всяка клетка, а не на <tr> — при border-collapse
     браузърът пропуска рамка, зададена на самия ред. */
  var footBrd='border-top:2px solid #cbd5e1;';
  var totals={};
  PALLET_TYPES.forEach(function(t){
    totals[t.key]=storeNames.reduce(function(sum,name){
      var r=latestByStore[name];
      return sum+(r?(parseInt(r[t.key])||0):0);
    },0);
  });

  var html='<div class="page">'+
    '<div class="pg-title">📦 Налични палети за извозване</div>'+
    '<div class="pg-sub">Наличности на празни палети по обекти — обичайно се попълва всеки петък. '+
    'Показва се ПОСЛЕДНАТА подадена наличност за всеки обект, а не сбор от седмиците.</div>'+
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;">'+
      '<div style="font-size:13px;color:var(--muted);">Общо обекти: <b>'+storeNames.length+'</b>'+
      (missing?' &nbsp;|&nbsp; <b style="color:#dc2626;">⚠️ '+missing+'</b> без данни':'')+
      (stale?' &nbsp;|&nbsp; <b style="color:#d97706;">🕓 '+stale+'</b> с остарели данни (>7 дни)':'')+
      '</div>'+
      '<button id="pallets-export-btn" onclick="exportPalletsExcel()" style="margin-left:auto;'+PALLETS_EXPORT_BTN_CSS+'">📊 Експорт Excel</button>'+
    '</div>'+
    '<div id="ppk-wrap" style="margin-bottom:16px;"></div>'+
    '<div class="card"><div class="tbl-wrap tbl-compact tbl-auto"><table>'+
    '<thead><tr><th>Магазин</th>'+
      PALLET_TYPES.map(function(t){return '<th style="text-align:center;">'+t.label+'</th>';}).join('')+
      '<th>Изпратени с камион</th><th>Последно въведено</th>'+
    '</tr></thead><tbody>'+
    storeNames.slice().sort(function(a,b){return a.localeCompare(b,'bg');}).map(function(name){
      var r=latestByStore[name];
      var st=palletsStaleness(r?r.report_date:null);
      return '<tr'+(st.bg?' style="background:'+st.bg+';"':'')+'>'+
        '<td style="font-weight:600;">'+esc(name)+'</td>'+
        PALLET_TYPES.map(function(t){
          return '<td style="text-align:center;font-family:DM Mono,monospace;">'+(r?(parseInt(r[t.key])||0):'—')+'</td>';
        }).join('')+
        '<td style="font-size:12px;">'+esc(r&&r.sent_note||'')+'</td>'+
        '<td style="font-weight:600;color:'+st.color+';font-size:12px;white-space:nowrap;">'+st.label+'</td>'+
      '</tr>';
    }).join('')+
    '</tbody>'+
    '<tfoot><tr>'+
      '<td style="'+footBrd+'font-weight:700;">ОБЩО'+
        '<div style="font-size:11px;font-weight:400;color:var(--muted);">по данни от '+
          withData+' от '+storeNames.length+' обекта</div></td>'+
      PALLET_TYPES.map(function(t){
        return '<td style="'+footBrd+'text-align:center;font-family:DM Mono,monospace;font-weight:700;">'+totals[t.key]+'</td>';
      }).join('')+
      '<td style="'+footBrd+'"></td>'+
      '<td style="'+footBrd+'"></td>'+
    '</tr></tfoot>'+
    '</table></div></div>'+
  '</div>';

  wrap.innerHTML=html;
}

/* ═══════════════════════════════════════════════════════════════
   МАГАЗИНСКИ ИЗГЛЕД — форма за въвеждане + история
══════════════════════════════════════════════════════════════ */
/* Подаването е затворено от петък 17:00 до неделя 23:59 по часовника на
   устройството — отчетът тръгва в петък 18:00 и сравнява с предходното
   подаване, затова числата не бива да се менят след него. */
var PALLETS_LOCKED_MSG='Подаването за седмицата е затворено в петък 17:00. Отваря се отново в понеделник.';
function palletsIsLocked(now){
  var d=now||new Date();
  var wd=d.getDay();
  return wd===6||wd===0||(wd===5&&d.getHours()>=17);
}

function renderPalletsStore(){
  var wrap=document.getElementById('mod-pallets');if(!wrap)return;
  var latest=palletsData.length?palletsData[0]:null;
  var todays=palletsData.find(function(r){return r.report_date===today();})||null;
  var r=todays||{};
  var locked=palletsIsLocked(new Date());

  function numField(id,val){
    return '<input type="number" min="0" class="fi" id="'+id+'" value="'+(val||0)+'" style="text-align:center;">';
  }

  var html='<div class="page">'+
    '<div class="pg-title">📦 Налични палети за извозване</div>'+
    '<div class="pg-sub">'+esc(currentUser.store_name)+' — наличности на празни палети (попълва се до петък 17:00)</div>'+
    '<div style="margin-bottom:12px;"><button id="pallets-export-btn" onclick="exportPalletsExcel()" style="'+PALLETS_EXPORT_BTN_CSS+'">📊 Експорт Excel</button></div>'+
    '<div id="ppk-store"></div>'+

    '<div class="card" style="margin-bottom:14px;">'+
      '<div class="card-title">Въведи наличности</div>'+
      /* Датата е винаги днешната — без поле, за да не се пренаписва минала седмица. */
      '<div style="font-size:13px;color:var(--muted);margin-bottom:10px;">Дата: <b id="pf-date-text">'+fmtDate(today())+'</b></div>'+
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,110px),1fr));gap:10px;margin-bottom:12px;">'+
        PALLET_TYPES.map(function(t){
          return '<div><label class="fl">'+t.label+'</label>'+numField('pf-'+t.key,r[t.key])+'</div>';
        }).join('')+
      '</div>'+
      '<label class="fl">Изпратени с камион (ако вече има изпратени палети)</label>'+
      '<input class="fi" id="pf-sent_note" value="'+escVal(r.sent_note)+'" placeholder="напр. 20 европалета изпратени на 05.08 към ЦО">'+
      (locked
        ?'<div id="pf-locked" style="margin-top:14px;padding:10px 12px;border-radius:8px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:13px;font-weight:600;">🔒 '+PALLETS_LOCKED_MSG+'</div>'
        :'<div style="margin-top:14px;"><button class="btn btn-green" onclick="submitPalletsForm()">💾 Запази</button></div>')+
    '</div>'+

    (latest?
      '<div class="card" style="margin-bottom:14px;background:#f8fafc;">'+
        '<div class="card-title">📊 Текущи наличности ('+fmtDate(latest.report_date)+')</div>'+
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,110px),1fr));gap:10px;">'+
          PALLET_TYPES.map(function(t){
            return '<div style="text-align:center;padding:10px;background:#fff;border-radius:8px;border:1px solid #e2e8f0;">'+
              '<div style="font-size:11px;color:#64748b;">'+t.label+'</div>'+
              '<div style="font-size:18px;font-weight:700;font-family:DM Mono,monospace;">'+(parseInt(latest[t.key])||0)+'</div>'+
            '</div>';
          }).join('')+
        '</div>'+
      '</div>'
    :'')+

    (palletsData.length?
      '<div class="card"><div class="card-title">История (последните 90 дни)</div>'+
      '<div class="tbl-wrap tbl-compact tbl-auto"><table><thead><tr><th>Дата</th>'+
        PALLET_TYPES.map(function(t){return '<th style="text-align:center;">'+t.label+'</th>';}).join('')+
        '<th>Изпратени с камион</th></tr></thead><tbody>'+
        palletsData.map(function(row){
          return '<tr><td>'+fmtDate(row.report_date)+'</td>'+
            PALLET_TYPES.map(function(t){return '<td style="text-align:center;font-family:DM Mono,monospace;">'+(parseInt(row[t.key])||0)+'</td>';}).join('')+
            '<td style="font-size:12px;">'+esc(row.sent_note||'')+'</td></tr>';
        }).join('')+
      '</tbody></table></div></div>'
    :'<div class="card" style="text-align:center;padding:24px;color:#94a3b8;">Няма въведени наличности досега.</div>')+
  '</div>';

  wrap.innerHTML=html;
}

/* ─── SUBMIT ────────────────────────────────────────────────── */
function submitPalletsForm(){
  /* Таб, отворен преди 17:00, още показва бутона — проверката е и тук. */
  if(palletsIsLocked(new Date())){toast(PALLETS_LOCKED_MSG,'#dc2626');return;}
  var date=today();
  var p={
    store_name:currentUser.store_name,
    report_date:date,
    sent_note:((document.getElementById('pf-sent_note')||{}).value||'').trim(),
    updated_by:currentUser.display_name||currentUser.email,
    updated_at:new Date().toISOString()
  };
  PALLET_TYPES.forEach(function(t){
    p[t.key]=parseInt((document.getElementById('pf-'+t.key)||{}).value)||0;
  });

  var enc=encodeURIComponent(currentUser.store_name);
  sbGet('transport_pallets','store_name=eq.'+enc+'&report_date=eq.'+date).then(function(existing){
    var match=(Array.isArray(existing)&&existing.length)?existing[0]:null;
    if(!match) p.created_by=currentUser.display_name||currentUser.email;
    var req=match?sbPatch('transport_pallets','id=eq.'+match.id,p):sbPost('transport_pallets',p);
    req.then(function(res){
      if(!res.ok){toast('Грешка при запис','#dc2626');return;}
      toast('💾 Наличностите на палети са запазени!');
      loadPallets();
    });
  }).catch(function(){toast('Грешка при запис','#dc2626');});
}

/* ═══════════════════════════════════════════════════════════════
   ЕКСПОРТ EXCEL — каквото вижда потребителят: admin/accounting/logistics
   (isGlobal) — всички обекти от матрицата; магазин — само своя. Прозорецът е
   този на таба (90 дни), затова и старите подавания над него не влизат.
   Лист „Палети" — всеки ред, по обект и дата низходящо; след всеки тип „Δ
   <тип>", накрая „Предходно (общо)" и „Δ" — спрямо предходното подаване на
   СЪЩИЯ обект (празно при първо). „Проверка" = „⚠ спад" за тип с Δ <= −праг;
   прагът е app_settings 'pallets_drop_threshold', същото правило като в
   collectPalletsReportData (report.js): липсва/невалиден → 10.
   Лист „Обобщение" — последното по обект; без данни и остарели (>7 дни,
   palletsStaleness) отгоре; под тях ред с броя им и ред ОБЩО.
   Датите са истински Excel дати (Date + cellDates → тип 'd', dd.mm.yyyy).
   Удебеляване няма: безплатната SheetJS не записва стилове.
══════════════════════════════════════════════════════════════ */
var PALLETS_EXPORT_BTN_CSS='border:1px solid #7c3aed;background:#f5f3ff;color:#7c3aed;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;';
var PALLETS_XLSX_SRC='https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
var palletsXlsxLoading=false;

function palletsRowTotal(r){
  return PALLET_TYPES.reduce(function(s,t){return s+(parseInt(r[t.key])||0);},0);
}
/* Редовете и обектите, които потребителят има право да види. */
function palletsExportSource(){
  if(palletsIsGlobal()) return { rows:palletsAdminRows.slice(), stores:palletsAdminStores.slice() };
  var mine=currentUser.store_name;
  return { rows:palletsData.filter(function(r){return r.store_name===mine;}), stores:[mine] };
}
/* 'YYYY-MM-DD' → Date в МЕСТНА полунощ: SheetJS смята серийния номер по
   местния часовник, тоест полунощ дава цял ден, без изместване. */
function palletsXlsDate(iso){
  var p=String(iso||'').split('-');
  return p.length===3?new Date(+p[0],+p[1]-1,+p[2]):'';
}
/* Прагът — същото правило като storno_small_threshold / report.js. */
function palletsParseThreshold(rows){
  var row=(Array.isArray(rows)?rows:[]).find(function(x){return x&&x.key==='pallets_drop_threshold';});
  var raw=row&&row.value!=null?String(row.value).trim().replace(',','.'):'';
  var n=raw?Number(raw):NaN;
  return Number.isFinite(n)&&n>0?n:10;
}
/* Точките са екранирани: SheetJS 0.18.5 отказва неекранирана точка („bad second format: .“). */
var PALLETS_XLS_OPTS={cellDates:true,dateNF:'dd"."mm"."yyyy'};
/* Чиста — строи workbook-а с подадения XLSX и праг. Тестът я вика с фалшив. */
function palletsBuildWorkbook(X,thr){
  if(!(thr>0))thr=10;
  var src=palletsExportSource();
  var rows=src.rows.slice().sort(function(a,b){
    return String(a.store_name).localeCompare(String(b.store_name),'bg') ||
      (a.report_date<b.report_date?1:a.report_date>b.report_date?-1:0);
  });
  var head=['Обект','Дата на подаване','Подал'];
  PALLET_TYPES.forEach(function(t){head.push(t.label,'Δ '+t.label);});
  head=head.concat(['Общо','Предходно (общо)','Δ','Проверка','Изпратени с камион / коментар']);
  var aoa=[head];
  rows.forEach(function(r,i){
    var prev=rows[i+1]&&rows[i+1].store_name===r.store_name?rows[i+1]:null;
    var tot=palletsRowTotal(r), prevTot=prev?palletsRowTotal(prev):null;
    var line=[r.store_name||'',palletsXlsDate(r.report_date),r.updated_by||r.created_by||''];
    var drops=[];
    PALLET_TYPES.forEach(function(t){
      var v=parseInt(r[t.key])||0;
      var d=prev?v-(parseInt(prev[t.key])||0):'';
      if(prev&&d<=-thr)drops.push(t.label+' '+d);
      line.push(v,d);
    });
    aoa.push(line.concat([tot,prevTot===null?'':prevTot,prevTot===null?'':tot-prevTot,
      drops.length?'⚠ спад: '+drops.join(', '):'',r.sent_note||'']));
  });
  var wb=X.utils.book_new();
  var ws=X.utils.aoa_to_sheet(aoa,PALLETS_XLS_OPTS);
  ws['!cols']=[{wch:22},{wch:14},{wch:20}];
  PALLET_TYPES.forEach(function(){ws['!cols'].push({wch:12},{wch:8});});
  ws['!cols']=ws['!cols'].concat([{wch:8},{wch:10},{wch:6},{wch:28},{wch:36}]);
  X.utils.book_append_sheet(wb,ws,'Палети');

  /* Обобщение: първо без данни, после остарели, после актуални; по име. */
  var latest={};
  rows.forEach(function(r){ if(!latest[r.store_name]) latest[r.store_name]=r; });
  var rank=function(s){var r=latest[s];if(!r)return 0;var st=palletsStaleness(r.report_date);return st.days!==null&&st.days>7?1:2;};
  var stores=src.stores.slice().sort(function(a,b){return rank(a)-rank(b)||String(a).localeCompare(String(b),'bg');});
  var sum=[['Обект','Състояние','Последно подаване','Дни']
    .concat(PALLET_TYPES.map(function(t){return t.label;})).concat(['Общо','Изпратени с камион / коментар'])];
  /* ОБЩО — по последното подаване на всеки обект с данни (и остарелите),
     както редът ОБЩО в матрицата на таба. */
  var totals={}, grand=0, nMissing=0, nStale=0;
  PALLET_TYPES.forEach(function(t){totals[t.key]=0;});
  stores.forEach(function(s){
    var r=latest[s];
    if(!r){ nMissing++; sum.push([s,'Няма данни','','' ].concat(PALLET_TYPES.map(function(){return '';})).concat(['',''])); return; }
    var st=palletsStaleness(r.report_date);
    if(st.days>7)nStale++;
    PALLET_TYPES.forEach(function(t){totals[t.key]+=parseInt(r[t.key])||0;});
    grand+=palletsRowTotal(r);
    sum.push([s,st.days>7?'Остаряло (>7 дни)':'Актуално',palletsXlsDate(r.report_date),st.days]
      .concat(PALLET_TYPES.map(function(t){return parseInt(r[t.key])||0;})).concat([palletsRowTotal(r),r.sent_note||'']));
  });
  sum.push(['Без данни: '+nMissing+' · Остарели (>7 дни): '+nStale+' · Общо обекти: '+stores.length]);
  sum.push(['ОБЩО','по '+(stores.length-nMissing)+' от '+stores.length+' обекта','','']
    .concat(PALLET_TYPES.map(function(t){return totals[t.key];})).concat([grand,'']));
  var ws2=X.utils.aoa_to_sheet(sum,PALLETS_XLS_OPTS);
  ws2['!cols']=[{wch:22},{wch:18},{wch:16},{wch:6}].concat(PALLET_TYPES.map(function(){return {wch:12};}))
    .concat([{wch:8},{wch:36}]);
  X.utils.book_append_sheet(wb,ws2,'Обобщение');
  return { wb:wb, rows:rows.length, stores:stores.length };
}
function exportPalletsExcel(){
  if(!window.XLSX){
    /* Второ натискане, докато се зарежда — не добавя втори <script>. */
    if(palletsXlsxLoading){toast('⏳ Зарежда се SheetJS...');return;}
    palletsXlsxLoading=true;
    var s=document.createElement('script');
    s.src=PALLETS_XLSX_SRC;
    s.onload=function(){palletsXlsxLoading=false;exportPalletsExcel();};
    s.onerror=function(){palletsXlsxLoading=false;toast('Грешка при зареждане на SheetJS','#dc2626');};
    document.head.appendChild(s);return;
  }
  /* Прагът за „⚠ спад" — при провал на заявката 10, експортът не спира. */
  var write=function(thr){
    var out=palletsBuildWorkbook(window.XLSX,thr);
    window.XLSX.writeFile(out.wb,'ТеМАХ_Палети_'+today()+'.xlsx',{cellDates:true});
    toast('✅ Excel изтеглен! ('+out.rows+' подавания, '+out.stores+' обекта)');
  };
  /* silent: без червен toast — прагът има резерва, експортът не е провален.
     sbGet при грешка връща []; вторият аргумент на then е защита, ако
     някога започне да отхвърля. */
  sbGet('app_settings','key=eq.pallets_drop_threshold&select=key,value&limit=1',true)
    .then(palletsParseThreshold,function(){return 10;})
    .then(write);
}

/* ═══════════════════════════════════════════════════════════════
   ТЕГЛЕНЕ НА ПАЛЕТИ — етап 1 (сесия pallets-pickup-1, 09.12.2026)
   Решения на Тенчо 09.12: създават supply и admin; теглене = накъде
   (доставчик — свободен текст с подсказки | логистичен склад — избор от
   LOGISTICS_WAREHOUSES), дата, транспорт, редове по обекти с бройки по
   PALLET_TYPES. Статус reserved → done (всички редове „✅ Предадени“) |
   cancelled (отмяна, не триене). Редакция — докато нищо не е предадено.
   НЕ е запис в „Трансфери“. Етап 2 (писмото от петък приспада предадените)
   — не сега: тегленията НЕ влизат в Excel, „Днес“, писмото от петък и
   седмичния отчет.
   Таблици: pallet_pickups, pallet_pickup_lines (pallet-pickups-schema.sql);
   ролята се проверява само тук, в браузъра — компромисът е в schema файла.
   Известие при създаване / промяна / отмяна: push (osSend → portal-push, таг
   store_name) + имейл (sendEmail → resend-email) до активните акаунти на
   обекта — същият механизъм като „🚚 Тръгна“ в Пикинг. Паднало известие →
   червен toast + маркер notify_error в тегленето и „🔁 Прати пак“.
══════════════════════════════════════════════════════════════ */
var ppkList = [];          /* тегленията (admin изглед), всяко с ._lines */
var ppkStoreItems = [];    /* обектът: [{p: теглене, l: ред}] на резервирани */
var ppkLatest = {};        /* последното подаване по обект — подсказка във формата */
var ppkFilter = { status:'reserved', store:'', dest:'' };
var ppkEditId = null;      /* null — няма форма; 'new' — ново; id — редакция */
var ppkLoadErr = '';
var PPK_STATUS = {
  reserved:  { label:'Резервирано', color:'#2563eb', bg:'#eff6ff' },
  done:      { label:'Приключено',  color:'#16a34a', bg:'#f0fdf4' },
  cancelled: { label:'Отменено',    color:'#64748b', bg:'#f1f5f9' }
};
var PPK_KIND = { supplier:'Доставчик', warehouse:'Логистичен склад' };

function palletsCanPickup(){ return !!currentUser && (currentUser.role==='supply'||currentUser.role==='admin'); }
function ppkWho(){ return (currentUser && (currentUser.display_name||currentUser.email)) || ''; }
function ppkById(id){ for(var i=0;i<ppkList.length;i++){ if(ppkList[i].id===id) return ppkList[i]; } return null; }
function ppkAnyHanded(p){ return (p._lines||[]).some(function(l){ return !!l.handed_over; }); }
/* Създателят или admin — докато тегленето е резервирано. */
function ppkCanManage(p){
  if(!p || p.status!=='reserved' || !palletsCanPickup()) return false;
  return currentUser.role==='admin' || p.created_by===ppkWho();
}
function ppkCanEdit(p){ return ppkCanManage(p) && !ppkAnyHanded(p); }
function ppkCountsText(l){
  var parts=PALLET_TYPES.filter(function(t){ return (parseInt(l[t.key])||0)>0; })
    .map(function(t){ return t.label+': '+(parseInt(l[t.key])||0); });
  return parts.length?parts.join(' · '):'—';
}
function ppkFmtTs(ts){
  if(!ts) return '';
  var d=new Date(ts); if(isNaN(d)) return '';
  var pad=function(n){ return (n<10?'0':'')+n; };
  return fmtDate(localDateISO(d))+' '+pad(d.getHours())+':'+pad(d.getMinutes());
}
function ppkDestText(p){ return (PPK_KIND[p.kind]||'')+': '+(p.destination||''); }

/* ─── Зареждане: офис (всички) ─────────────────────────────── */
function ppkLoadAll(){
  return sbGetOk('pallet_pickups','order=pickup_date.desc,created_at.desc&limit=300').then(function(r){
    if(!r.ok){ ppkLoadErr=r.error; ppkList=[]; return; }
    var list=r.rows;
    if(!list.length){ ppkLoadErr=''; ppkList=[]; return; }
    var ids=list.map(function(p){ return p.id; });
    return sbGetOk('pallet_pickup_lines','pickup_id=in.('+ids.join(',')+')&order=store_name').then(function(r2){
      if(!r2.ok){ ppkLoadErr=r2.error; ppkList=[]; return; }
      ppkLoadErr='';
      list.forEach(function(p){ p._lines=r2.rows.filter(function(l){ return l.pickup_id===p.id; }); });
      ppkList=list;
    });
  }).then(function(){ ppkRenderAdmin(); });
}

/* ─── Офис: списък + филтри ────────────────────────────────── */
function ppkFiltered(){
  return ppkList.filter(function(p){
    if(ppkFilter.status && p.status!==ppkFilter.status) return false;
    if(ppkFilter.dest && p.destination!==ppkFilter.dest) return false;
    if(ppkFilter.store && !(p._lines||[]).some(function(l){ return l.store_name===ppkFilter.store; })) return false;
    return true;
  });
}
function ppkSetFilter(k,v){ ppkFilter[k]=v||''; ppkRenderAdmin(); }
function ppkRenderAdmin(){
  var wrap=document.getElementById('ppk-wrap'); if(!wrap) return;
  if(ppkEditId){ wrap.innerHTML=ppkFormHtml(); return; }
  var cnt={reserved:0,done:0,cancelled:0};
  ppkList.forEach(function(p){ if(cnt[p.status]!==undefined) cnt[p.status]++; });
  /* Филтрите стоят и при празен списък (правило 11): опциите — от всички
     обекти в матрицата + срещнатите в тегленията. */
  var stores=palletsAdminStores.slice(), dests=[];
  ppkList.forEach(function(p){
    if(dests.indexOf(p.destination)<0) dests.push(p.destination);
    (p._lines||[]).forEach(function(l){ if(stores.indexOf(l.store_name)<0) stores.push(l.store_name); });
  });
  stores.sort(function(a,b){ return a.localeCompare(b,'bg'); });
  dests.sort(function(a,b){ return String(a).localeCompare(String(b),'bg'); });
  /* escAttrVal, не escAttr: escAttr('') дава „—“ и „Всички“ пращаше value="—"
     във ppkSetFilter → празен списък (проверка на живо 09.12.2026). */
  var opt=function(v,lbl,cur){ return '<option value="'+escAttrVal(v)+'"'+(v===cur?' selected':'')+'>'+esc(lbl)+'</option>'; };
  var rows=ppkFiltered();
  wrap.innerHTML='<div class="card">'+
    '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">'+
      '<div class="card-title" style="margin:0;">🚚 Теглене на палети</div>'+
      (palletsCanPickup()?'<button id="ppk-new-btn" class="btn btn-green" style="margin-left:auto;" onclick="ppkOpenForm()">➕ Теглене на палети</button>':'')+
    '</div>'+
    '<div id="ppk-filters" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">'+
      '<select class="fi" id="ppk-f-status" style="width:auto;" onchange="ppkSetFilter(\'status\',this.value)">'+
        opt('reserved','Резервирани ('+cnt.reserved+')',ppkFilter.status)+
        opt('done','Приключени ('+cnt.done+')',ppkFilter.status)+
        opt('cancelled','Отменени ('+cnt.cancelled+')',ppkFilter.status)+
        opt('','Всички ('+ppkList.length+')',ppkFilter.status)+
      '</select>'+
      '<select class="fi" id="ppk-f-store" style="width:auto;" onchange="ppkSetFilter(\'store\',this.value)">'+
        opt('','Всички обекти',ppkFilter.store)+stores.map(function(s){ return opt(s,s,ppkFilter.store); }).join('')+
      '</select>'+
      '<select class="fi" id="ppk-f-dest" style="width:auto;" onchange="ppkSetFilter(\'dest\',this.value)">'+
        opt('','Накъде — всички',ppkFilter.dest)+dests.map(function(s){ return opt(s,s,ppkFilter.dest); }).join('')+
      '</select>'+
    '</div>'+
    (ppkLoadErr?'<div id="ppk-load-err" style="color:#dc2626;font-size:13px;margin-bottom:8px;">⚠ Тегленията не се заредиха: '+esc(ppkLoadErr)+'</div>':'')+
    (rows.length
      ?rows.map(ppkCardHtml).join('')
      :'<div id="ppk-empty" style="color:#94a3b8;font-size:13px;padding:8px 0;">Няма тегления по тези филтри.</div>')+
  '</div>';
}
function ppkCardHtml(p){
  var st=PPK_STATUS[p.status]||PPK_STATUS.reserved;
  var lines=p._lines||[];
  var done=lines.filter(function(l){ return l.handed_over; }).length;
  var sid=escAttr(p.id);
  return '<div class="ppk-card" data-ppk="'+sid+'" style="border:1px solid #e2e8f0;border-left:4px solid '+st.color+';border-radius:8px;padding:10px 12px;margin-bottom:8px;background:'+st.bg+';">'+
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">'+
      '<b>'+fmtDate(p.pickup_date)+'</b> · <b>'+esc(ppkDestText(p))+'</b>'+
      '<span class="ppk-status" style="font-size:12px;font-weight:700;color:'+st.color+';">'+st.label+'</span>'+
      '<span style="font-size:12px;color:#64748b;">предадени '+done+' от '+lines.length+'</span>'+
      '<span style="margin-left:auto;display:flex;gap:6px;">'+
        (ppkCanEdit(p)?'<button class="btn btn-sm" onclick="ppkOpenForm(\''+sid+'\')">✏️ Редактирай</button>':'')+
        (ppkCanManage(p)?'<button class="btn btn-sm" style="color:#dc2626;" onclick="ppkCancel(\''+sid+'\')">✖ Отмени</button>':'')+
      '</span>'+
    '</div>'+
    (p.transport_note?'<div style="font-size:12px;margin-top:4px;">🚛 '+esc(p.transport_note)+'</div>':'')+
    (p.note?'<div style="font-size:12px;color:#475569;margin-top:2px;">📝 '+esc(p.note)+'</div>':'')+
    '<table style="margin-top:6px;font-size:12px;"><tbody>'+
      lines.map(function(l){
        return '<tr><td style="font-weight:600;">'+esc(l.store_name)+'</td><td>'+esc(ppkCountsText(l))+'</td>'+
          '<td>'+(l.handed_over?'✅ '+esc(l.handed_by||'')+' '+ppkFmtTs(l.handed_at):'⏳ чака')+'</td></tr>';
      }).join('')+
    '</tbody></table>'+
    '<div style="font-size:11px;color:#94a3b8;margin-top:4px;">Създал: '+esc(p.created_by||'')+(p.created_at?' · '+ppkFmtTs(p.created_at):'')+'</div>'+
    (p.notify_error
      ?'<div class="ppk-notify-err" style="margin-top:6px;border-left:4px solid #dc2626;padding:6px 10px;background:#fef2f2;font-size:12px;">⚠ Известието не е пратено: '+esc(p.notify_error)+
        (palletsCanPickup()?' <button class="btn btn-sm" onclick="ppkRenotify(\''+sid+'\')">🔁 Прати пак</button>':'')+'</div>'
      :'')+
  '</div>';
}

/* ─── Форма (нова / редакция) ──────────────────────────────── */
function ppkOpenForm(id){
  if(!palletsCanPickup()) return;
  if(id && !ppkCanEdit(ppkById(id))){ toast('Тегленето не може да се редактира','#dc2626'); return; }
  ppkEditId=id||'new';
  ppkRenderAdmin();
}
function ppkCloseForm(){ ppkEditId=null; ppkRenderAdmin(); }
function ppkFormStores(){
  var s=palletsAdminStores.slice();
  var p=ppkEditId&&ppkEditId!=='new'?ppkById(ppkEditId):null;
  if(p) (p._lines||[]).forEach(function(l){ if(s.indexOf(l.store_name)<0) s.push(l.store_name); });
  return s.sort(function(a,b){ return a.localeCompare(b,'bg'); });
}
function ppkDestFieldHtml(kind,val){
  if(kind==='warehouse'){
    return '<select class="fi" id="ppk-dest"><option value="">— избери склад —</option>'+
      LOGISTICS_WAREHOUSES.map(function(w){ return '<option value="'+escAttr(w)+'"'+(w===val?' selected':'')+'>'+esc(w)+'</option>'; }).join('')+
    '</select>';
  }
  var seen={}, sugg=[];
  ppkList.forEach(function(p){ if(p.kind==='supplier'&&p.destination&&!seen[p.destination]){ seen[p.destination]=1; sugg.push(p.destination); } });
  sugg.sort(function(a,b){ return a.localeCompare(b,'bg'); });
  return '<input class="fi" id="ppk-dest" list="ppk-dest-list" value="'+escAttrVal(val)+'" placeholder="име на доставчика">'+
    '<datalist id="ppk-dest-list">'+sugg.map(function(s){ return '<option value="'+escAttr(s)+'">'; }).join('')+'</datalist>';
}
function ppkKindChange(){
  var k=(document.getElementById('ppk-kind')||{}).value||'supplier';
  var box=document.getElementById('ppk-dest-box'); if(box) box.innerHTML=ppkDestFieldHtml(k,'');
}
function ppkHint(store){
  var r=ppkLatest[store];
  if(!r) return 'няма подаване';
  return 'последно '+fmtDate(r.report_date)+': '+PALLET_TYPES.map(function(t){ return parseInt(r[t.key])||0; }).join(' / ');
}
function ppkFormHtml(){
  var p=ppkEditId!=='new'?ppkById(ppkEditId):null;
  var f=p||{ kind:'supplier', destination:'', pickup_date:today(), transport_note:'', note:'' };
  var byStore={};
  if(p) (p._lines||[]).forEach(function(l){ byStore[l.store_name]=l; });
  return '<div class="card" id="ppk-form">'+
    '<div class="card-title">'+(p?'✏️ Редакция на теглене':'➕ Теглене на палети')+'</div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:10px;margin-bottom:10px;">'+
      '<div><label class="fl">Накъде — вид</label><select class="fi" id="ppk-kind" onchange="ppkKindChange()">'+
        '<option value="supplier"'+(f.kind==='supplier'?' selected':'')+'>Доставчик</option>'+
        '<option value="warehouse"'+(f.kind==='warehouse'?' selected':'')+'>Логистичен склад</option>'+
      '</select></div>'+
      '<div><label class="fl">Накъде</label><div id="ppk-dest-box">'+ppkDestFieldHtml(f.kind,f.destination)+'</div></div>'+
      '<div><label class="fl">Дата на взимане</label><input type="date" class="fi" id="ppk-date" value="'+escAttrVal(f.pickup_date)+'"></div>'+
    '</div>'+
    '<label class="fl">Транспорт (превозвач / шофьор / номер / бележка)</label>'+
    '<input class="fi" id="ppk-transport" value="'+escAttrVal(f.transport_note)+'" style="margin-bottom:8px;">'+
    '<label class="fl">Бележка</label>'+
    '<input class="fi" id="ppk-note" value="'+escAttrVal(f.note)+'" style="margin-bottom:10px;">'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:6px;">Отбележи обектите и бройките по видове. Подсказка — последното подаване на обекта ('+
      PALLET_TYPES.map(function(t){ return t.label; }).join(' / ')+').'+
      (p?' Обект от тегленето не се маха при редакция — за това отмени тегленето и създай ново.':'')+'</div>'+
    '<div class="tbl-wrap tbl-compact tbl-auto"><table id="ppk-form-tbl"><thead><tr><th></th><th>Обект</th>'+
      PALLET_TYPES.map(function(t){ return '<th style="text-align:center;">'+t.label+'</th>'; }).join('')+
      '<th>Подсказка</th></tr></thead><tbody>'+
      ppkFormStores().map(function(s,i){
        var l=byStore[s];
        return '<tr data-ppk-store="'+escAttr(s)+'">'+
          '<td><input type="checkbox" id="ppk-st-'+i+'"'+(l?' checked disabled':'')+'></td>'+
          '<td style="font-weight:600;">'+esc(s)+'</td>'+
          PALLET_TYPES.map(function(t){
            return '<td><input type="number" min="0" class="fi" id="ppk-q-'+i+'-'+t.key+'" value="'+(l?(parseInt(l[t.key])||0):0)+'" style="width:70px;text-align:center;" oninput="ppkAutoCheck('+i+')"></td>';
          }).join('')+
          '<td style="font-size:11px;color:#64748b;white-space:nowrap;">'+esc(ppkHint(s))+'</td>'+
        '</tr>';
      }).join('')+
    '</tbody></table></div>'+
    '<div style="margin-top:12px;display:flex;gap:8px;">'+
      '<button class="btn btn-green" id="ppk-save" onclick="ppkSave()">💾 Запази</button>'+
      '<button class="btn" onclick="ppkCloseForm()">Откажи</button>'+
    '</div>'+
  '</div>';
}
/* Число > 0 в реда отмята обекта сам — по-малко пропуснати отметки. */
function ppkAutoCheck(i){
  var cb=document.getElementById('ppk-st-'+i); if(!cb||cb.disabled) return;
  var any=PALLET_TYPES.some(function(t){ return (parseInt((document.getElementById('ppk-q-'+i+'-'+t.key)||{}).value)||0)>0; });
  if(any) cb.checked=true;
}
/* Чете формата → {err} | {head, lines:[{store_name, …5}]} */
function ppkReadForm(){
  var val=function(id){ return String((document.getElementById(id)||{}).value||'').trim(); };
  var kind=val('ppk-kind')==='warehouse'?'warehouse':'supplier';
  var dest=val('ppk-dest'), date=val('ppk-date');
  if(!dest) return { err:kind==='warehouse'?'Избери логистичен склад':'Попълни името на доставчика' };
  if(kind==='warehouse'&&LOGISTICS_WAREHOUSES.indexOf(dest)<0) return { err:'Непознат логистичен склад' };
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { err:'Избери дата на взимане' };
  var lines=[], bad=[], neg=[];
  ppkFormStores().forEach(function(s,i){
    var cb=document.getElementById('ppk-st-'+i);
    if(!cb||!cb.checked) return;
    var l={ store_name:s };
    PALLET_TYPES.forEach(function(t){
      var n=parseInt((document.getElementById('ppk-q-'+i+'-'+t.key)||{}).value)||0;
      if(n<0) neg.push(s);
      l[t.key]=n;
    });
    if(!palletsRowTotal(l)) bad.push(s);
    lines.push(l);
  });
  if(neg.length) return { err:'Отрицателна бройка: '+neg.join(', ') };
  if(!lines.length) return { err:'Отбележи поне един обект' };
  if(bad.length) return { err:'Няма бройки за: '+bad.join(', ') };
  return { head:{ kind:kind, destination:dest, pickup_date:date, transport_note:val('ppk-transport')||null, note:val('ppk-note')||null }, lines:lines };
}
function ppkSave(){
  if(!palletsCanPickup()) return Promise.resolve(false);
  var f=ppkReadForm();
  if(f.err){ toast(f.err,'#dc2626'); return Promise.resolve(false); }
  var now=new Date().toISOString(), who=ppkWho();
  var btnEl=document.getElementById('ppk-save'); if(btnEl) btnEl.disabled=true;
  var again=function(){ if(btnEl) btnEl.disabled=false; return false; };
  if(ppkEditId==='new'){
    var head=Object.assign({ status:'reserved', created_by:who, updated_by:who, updated_at:now }, f.head);
    return sbPostReturn('pallet_pickups',head).then(function(res){
      if(!res.ok||!res.row||!res.row.id){ toast('Тегленето не е записано: '+sbErrMsg(res),'#dc2626'); return again(); }
      var np=res.row;
      var lines=f.lines.map(function(l){ return Object.assign({ pickup_id:np.id }, l); });
      return sbPost('pallet_pickup_lines',lines).then(function(r2){
        if(!r2.ok){
          /* Без редове тегленето е празно — отменя се веднага, не остава „резервирано“. */
          return sbPatch('pallet_pickups','id=eq.'+encodeURIComponent(np.id),{ status:'cancelled', note:'автоматично отменено: редовете не се записаха', updated_by:who, updated_at:new Date().toISOString() }).then(function(){
            toast('Редовете по обекти не са записани ('+sbErrMsg(r2)+') — тегленето е отменено, опитай пак','#dc2626');
            return again();
          });
        }
        np._lines=lines;
        ppkList.unshift(np);
        ppkEditId=null; ppkFilter.status='reserved';
        ppkRenderAdmin();
        return ppkNotify(np,'create');
      });
    });
  }
  var p=ppkById(ppkEditId);
  if(!ppkCanEdit(p)){ toast('Тегленето вече не може да се редактира','#dc2626'); return Promise.resolve(again()); }
  var body=Object.assign({ updated_by:who, updated_at:now }, f.head);
  /* status=eq.reserved — отменено междувременно не се връща към живот. */
  return sbPatch('pallet_pickups','id=eq.'+encodeURIComponent(p.id)+'&status=eq.reserved',body).then(function(res){
    if(!res.ok){ toast('Не е записано: '+sbErrMsg(res),'#dc2626'); return again(); }
    var old={}; (p._lines||[]).forEach(function(l){ old[l.store_name]=l; });
    var reqs=f.lines.map(function(l){
      var o=old[l.store_name];
      if(o){
        var b={}; PALLET_TYPES.forEach(function(t){ b[t.key]=l[t.key]; });
        return sbPatch('pallet_pickup_lines','id=eq.'+encodeURIComponent(o.id)+'&handed_over=eq.false',b).then(function(r){ if(r.ok) Object.assign(o,b); return r; });
      }
      var nl=Object.assign({ pickup_id:p.id }, l);
      return sbPostReturn('pallet_pickup_lines',nl).then(function(r){ if(r.ok) p._lines.push(r.row||nl); return r; });
    });
    Object.assign(p,f.head,{ updated_by:who, updated_at:now });
    return Promise.all(reqs).then(function(rs){
      var bad=rs.filter(function(r){ return !r.ok; });
      ppkEditId=null; ppkRenderAdmin();
      if(bad.length) toast('Част от редовете не са записани ('+sbErrMsg(bad[0])+') — провери и опитай пак','#dc2626');
      return ppkNotify(p,'edit');
    });
  });
}
function ppkCancel(id){
  var p=ppkById(id);
  if(!ppkCanManage(p)) return Promise.resolve(false);
  if(!confirm('Отмени тегленето '+fmtDate(p.pickup_date)+' → '+p.destination+'? Обектите ще получат известие.')) return Promise.resolve(false);
  var body={ status:'cancelled', updated_by:ppkWho(), updated_at:new Date().toISOString() };
  return sbPatch('pallet_pickups','id=eq.'+encodeURIComponent(p.id)+'&status=eq.reserved',body).then(function(res){
    if(!res.ok){ toast('Не е отменено: '+sbErrMsg(res),'#dc2626'); return false; }
    Object.assign(p,body); ppkRenderAdmin();
    return ppkNotify(p,'cancel');
  });
}
function ppkRenotify(id){
  var p=ppkById(id); if(!p||!palletsCanPickup()) return Promise.resolve(false);
  return ppkNotify(p,p.status==='cancelled'?'cancel':'create');
}

/* ─── Известие до обектите ─────────────────────────────────── */
var PPK_NOTE_HEAD = { create:'Предстои теглене на палети', edit:'Промяна в теглене на палети', cancel:'Отменено теглене на палети' };
function ppkResMsg(r){ return (r && r.data && r.data.message) || ('HTTP ' + ((r && r.status) || '—')); }
function ppkMailHtml(p,l,what){
  var TD='padding:4px 10px 4px 0;font-size:13px;';
  var row=function(k,v){ return '<tr><td style="'+TD+'color:#64748b;">'+k+'</td><td style="'+TD+'"><b>'+v+'</b></td></tr>'; };
  var body='<div style="font-size:16px;font-weight:700;margin-bottom:8px;">'+(what==='cancel'?'❌ ':'🚚 ')+esc(PPK_NOTE_HEAD[what])+' — '+esc(l.store_name)+'</div>'+
    (what==='cancel'?'<p style="font-size:13px;color:#dc2626;font-weight:700;">Тегленето е ОТМЕНЕНО — палетите не се предават.</p>':'')+
    '<table style="border-collapse:collapse;margin-bottom:10px;">'+
      row('Накъде',esc(ppkDestText(p)))+
      row('Дата на взимане',fmtDate(p.pickup_date))+
      row('Транспорт',esc(p.transport_note||'—'))+
      (p.note?row('Бележка',esc(p.note)):'')+
      PALLET_TYPES.map(function(t){ return row(esc(t.label),String(parseInt(l[t.key])||0)); }).join('')+
    '</table>'+
    (what==='cancel'?'':'<p style="font-size:12px;">При предаване: портала → Транспорт → Палети → „🚚 Предстои теглене“ → „✅ Предадени“.</p>');
  return emailWrap(body,'Палети · ТеМАХ Вътрешна платформа');
}
/* Получателите: активните акаунти на обектите. sbGetOk — паднала заявка се
   различава от „няма получател“. → {ok, byStore:{store:[email]}} | {ok:false,error} */
function ppkRecipients(stores){
  var q=stores.map(function(s){ return '"'+String(s).replace(/"/g,'')+'"'; }).join(',');
  return sbGetOk('users','active=eq.true&select=email,store_name&store_name=in.('+encodeURIComponent(q)+')').then(function(r){
    if(!r.ok) return { ok:false, error:r.error };
    var by={};
    r.rows.forEach(function(u){
      var em=String(u.email||'').trim(); if(!em||stores.indexOf(u.store_name)<0) return;
      by[u.store_name]=by[u.store_name]||[];
      if(by[u.store_name].indexOf(em)<0) by[u.store_name].push(em);
    });
    return { ok:true, byStore:by };
  });
}
function ppkNotify(p,what){
  var lines=(p._lines||[]).filter(function(l){ return what==='cancel'||!l.handed_over; });
  var fail=function(e){ return { ok:false, status:0, data:{ message:String((e&&e.message)||e) } }; };
  var safe=function(fn){ try { return Promise.resolve(edgeOwnRetry(fn)).catch(fail); } catch(e){ return Promise.resolve(fail(e)); } };
  var step=!lines.length ? Promise.resolve({ errs:[] }) : ppkRecipients(lines.map(function(l){ return l.store_name; })).then(function(rec){
    if(!rec.ok) return { errs:['получатели: '+rec.error] };
    return Promise.all(lines.map(function(l){
      var s=l.store_name, to=rec.byStore[s]||[];
      var title=PPK_NOTE_HEAD[what]+' — '+fmtDate(p.pickup_date);
      var msg=s+' → '+p.destination+': '+ppkCountsText(l);
      var subject='Палети — '+PPK_NOTE_HEAD[what].toLowerCase()+' '+fmtDate(p.pickup_date)+' → '+p.destination+' ('+s+')';
      return Promise.all([
        safe(function(){
          if(typeof osSend!=='function') return fail('push.js не е зареден');
          return osSend({ filters:[{ field:'tag', key:'store_name', relation:'=', value:s }], headings:{ bg:title, en:title }, contents:{ bg:msg, en:msg } });
        }),
        safe(function(){
          if(!to.length) return fail('няма активен акаунт с имейл');
          if(typeof sendEmail!=='function'||typeof emailWrap!=='function') return fail('email.js не е зареден');
          return sendEmail(to,subject,ppkMailHtml(p,l,what));
        })
      ]).then(function(rs){
        var e=[];
        if(!rs[0]||!rs[0].ok) e.push(s+' push: '+ppkResMsg(rs[0]));
        if(!rs[1]||!rs[1].ok) e.push(s+' имейл: '+ppkResMsg(rs[1]));
        return e;
      });
    })).then(function(all){ return { errs:[].concat.apply([],all) }; });
  });
  return step.then(function(r){
    var errs=r.errs;
    var body=errs.length?{ notify_error:errs.join('; ') }:{ notify_error:null, notified_at:new Date().toISOString() };
    return sbPatch('pallet_pickups','id=eq.'+encodeURIComponent(p.id),body).then(function(res){
      /* Маркерът се показва и когато самият запис на маркера падне. */
      if(res.ok||errs.length) Object.assign(p,body);
      ppkRenderAdmin();
      if(errs.length) toast('Записано, но известието НЕ е пратено ('+errs.join('; ')+') — „🔁 Прати пак“','#dc2626');
      else toast(what==='cancel'?'✖ Тегленето е отменено · обектите са известени':'✅ Тегленето е записано · обектите са известени');
      return !errs.length;
    });
  });
}

/* ─── Обектът: „🚚 Предстои теглене“ ───────────────────────── */
function ppkLoadStore(){
  if(!currentUser||!currentUser.store_name) return Promise.resolve();
  return sbGetOk('pallet_pickup_lines','store_name=eq.'+encodeURIComponent(currentUser.store_name)+'&order=id').then(function(r){
    if(!r.ok){ ppkLoadErr=r.error; ppkStoreItems=[]; return; }
    if(!r.rows.length){ ppkLoadErr=''; ppkStoreItems=[]; return; }
    var ids=r.rows.map(function(l){ return l.pickup_id; }).filter(function(x,i,a){ return a.indexOf(x)===i; });
    return sbGetOk('pallet_pickups','status=eq.reserved&id=in.('+ids.join(',')+')&order=pickup_date').then(function(r2){
      if(!r2.ok){ ppkLoadErr=r2.error; ppkStoreItems=[]; return; }
      ppkLoadErr='';
      var items=[];
      r2.rows.forEach(function(p){
        r.rows.forEach(function(l){ if(l.pickup_id===p.id) items.push({ p:p, l:l }); });
      });
      ppkStoreItems=items;
    });
  }).then(function(){ ppkRenderStore(); });
}
function ppkRenderStore(){
  var wrap=document.getElementById('ppk-store'); if(!wrap) return;
  if(!ppkStoreItems.length&&!ppkLoadErr){ wrap.innerHTML=''; return; }
  wrap.innerHTML='<div class="card" style="margin-bottom:14px;border:2px solid #2563eb;">'+
    '<div class="card-title">🚚 Предстои теглене</div>'+
    (ppkLoadErr?'<div id="ppk-load-err" style="color:#dc2626;font-size:13px;">⚠ Тегленията не се заредиха: '+esc(ppkLoadErr)+'</div>':'')+
    ppkStoreItems.map(function(it){
      var p=it.p, l=it.l, lid=escAttr(l.id);
      return '<div class="ppk-store-line" data-ppk-line="'+lid+'" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin-bottom:8px;">'+
        '<div><b>'+fmtDate(p.pickup_date)+'</b> → <b>'+esc(ppkDestText(p))+'</b></div>'+
        '<div style="font-size:13px;margin-top:2px;">'+esc(ppkCountsText(l))+'</div>'+
        (p.transport_note?'<div style="font-size:12px;color:#475569;">🚛 '+esc(p.transport_note)+'</div>':'')+
        (p.note?'<div style="font-size:12px;color:#475569;">📝 '+esc(p.note)+'</div>':'')+
        '<div style="margin-top:6px;">'+(l.handed_over
          ?'<span style="color:#16a34a;font-weight:600;font-size:13px;">✅ Предадени — '+esc(l.handed_by||'')+' '+ppkFmtTs(l.handed_at)+'</span>'
          :'<button class="btn btn-green btn-sm" onclick="ppkHandOver(\''+lid+'\')">✅ Предадени</button>')+
        '</div>'+
      '</div>';
    }).join('')+
  '</div>';
}
function ppkHandOver(lineId){
  var it=null;
  ppkStoreItems.forEach(function(x){ if(x.l.id===lineId) it=x; });
  if(!it||it.l.handed_over||it.l.store_name!==currentUser.store_name) return Promise.resolve(false);
  if(!confirm('Потвърди: палетите ('+ppkCountsText(it.l)+') са предадени за '+it.p.destination+'?')) return Promise.resolve(false);
  var body={ handed_over:true, handed_by:ppkWho(), handed_at:new Date().toISOString() };
  return sbPatch('pallet_pickup_lines','id=eq.'+encodeURIComponent(lineId)+'&handed_over=eq.false',body).then(function(res){
    if(!res.ok){ toast('Не е записано: '+sbErrMsg(res),'#dc2626'); return false; }
    Object.assign(it.l,body);
    ppkRenderStore();
    /* Всички редове предадени → тегленето е приключено. Чете се от базата,
       не от екрана: обектът вижда само своя ред. */
    return sbGetOk('pallet_pickup_lines','pickup_id=eq.'+encodeURIComponent(it.p.id)+'&select=id,handed_over').then(function(r){
      if(!r.ok){ toast('✅ Отбелязано (статусът на тегленето не е проверен: '+r.error+')','#d97706'); return true; }
      var all=r.rows.length>0&&r.rows.every(function(x){ return x.handed_over; });
      if(!all){ toast('✅ Отбелязано като предадени'); return true; }
      return sbPatch('pallet_pickups','id=eq.'+encodeURIComponent(it.p.id)+'&status=eq.reserved',{ status:'done', updated_by:ppkWho(), updated_at:new Date().toISOString() }).then(function(r2){
        if(r2.ok){ it.p.status='done'; toast('✅ Отбелязано · тегленето е приключено'); }
        else toast('✅ Отбелязано, но статусът на тегленето не е обновен: '+sbErrMsg(r2),'#d97706');
        return true;
      });
    });
  });
}
