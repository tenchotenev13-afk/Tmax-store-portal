/* shared.js — конфигурация, state, utils, auth
   Зарежда се ПЪРВО. Не пипай освен ако не знаеш какво правиш. */

var SB_URL='https://xiwkdiqqplgdcrkewgtv.supabase.co',SB_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhpd2tkaXFxcGxnZGNya2V3Z3R2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1NTA5MjYsImV4cCI6MjA5NTEyNjkyNn0.aOlvvQI6x5wS60iH7rMDD7j_Go9FMP1YkWrLnfeL0CA',API=SB_URL+'/rest/v1';
var H={'apikey':SB_KEY,'Authorization':'Bearer '+SB_KEY,'Content-Type':'application/json','Prefer':'return=minimal'};

/* sbGet резолвва ВИНАГИ с масив — никога не хвърля и никога не връща обект.
   Преди: `.then(r.json())` хвърляше при 401 с празно тяло (промисът се
   отхвърляше, а 103 от 166 извиквания нямат .catch → нищо не се показваше
   никъде), а при грешка с тяло връщаше обекта на грешката, който 162-те
   `Array.isArray(x)?x:[]` проверки третираха като празен списък — тихо
   празен екран без съобщение.
   Сега всяка грешка е видима (toast) и проследима (console.error с URL-а),
   а извикващите получават това, което вече очакват — масив. */
/* Провалените (и непълните) четения по таблица. sbGet връща [] и при грешка —
   който трябва да различи „няма редове“ от „не се зареди“, сравнява броя преди
   и след (todayTaskReadFails в today.js). Само расте, нищо не показва. */
var sbGetFails={};
function sbGet(t,q,silent){
  var url=API+'/'+t+(q?'?'+q:'');
  function fail(status,d){
    sbGetFails[t]=(sbGetFails[t]||0)+1;
    var msg=(d&&(d.message||d.hint))||('HTTP '+(status||'—'));
    try{console.error('sbGet '+url+' → '+(status||'мрежов срив')+': '+msg);}catch(e){}
    /* toast пипа DOM — ако #toast липсва, това не бива да върне грешката
       обратно във веригата, която току-що обезопасихме. */
    if(!silent){ try{toast('Грешка при зареждане: '+msg,'#dc2626');}catch(e){} }
    return [];
  }
  return fetch(url,{headers:H}).then(function(r){
    /* .catch около json() — празното тяло при 401 хвърля SyntaxError.
       Същият шаблон като в sbPostReturn по-долу. */
    return r.json().catch(function(){return null;}).then(function(d){
      /* GET към PostgREST връща масив при успех и обект при грешка;
         обект (или нищо) значи, че заявката не е минала. */
      if(Array.isArray(d)){
        if(!sbNeedsPaging(t,q,d))return d;
        /* Точно 1000 реда без limit= → PostgREST е отрязал. Виж sbFetchRest. */
        return sbFetchRest(t,q,d).then(function(res){
          if(res.ok)return res.rows;
          sbGetFails[t]=(sbGetFails[t]||0)+1;
          try{console.error('sbGet '+res.url+' → '+(res.status||'мрежов срив')+': '+res.error+' (заредени '+res.rows.length+' реда, непълно)');}catch(e){}
          if(!silent){ try{toast('Заредени са само първите '+res.rows.length+' реда: '+res.error,'#dc2626');}catch(e){} }
          return res.rows;
        });
      }
      return fail(r.status,d);
    });
  }).catch(function(e){
    /* Мрежов срив: fetch отхвърля, преди изобщо да има отговор. Без този
       клон 103-те вериги без .catch пак биха мълчали при офлайн. */
    return fail(0,{message:String((e&&e.message)||e)});
  });
}
/* ── Автоматично странициране (22.12.2026, сесия sbget-autopage) ──────────
   PostgREST реже ВСЕКИ GET на 1000 реда (max-rows) БЕЗ грешка. Втори инцидент
   от този тип: Трансфери, 14.12 — transfer_cargo_events минаха 1000, събитията
   „получен“ отпаднаха, 6 единици на Сливен-0008 стояха „в път“, а отчетът брои
   71 застояли (първият беше Каса, 11.10 → sbGetAll). Затова sbGet и sbGetOk
   страницират САМИ:
   - заявка С изричен limit= не се пипа (извикващият е поискал точно толкова;
     sbGetAll / reportGetAll / ръчните страници минават оттук);
   - отговор без limit= с точно 1000 реда → продължава на страници по 1000;
   - страниците са с детерминиран ред: без order= → order=<ключ>.asc, с order=
     без ключа → ключът добавен като tiebreaker. Ключът е id, освен таблиците
     от SB_PAGE_KEYS (без колона id — първичният ключ, сверено с базата
     22.12.2026). Първата страница е взета БЕЗ този ред, затова при променен
     ред се тегли пак от offset=0; ако order= вече съдържа ключа — от 1000;
   - rpc/ не се страницира (резултатът не е таблица с ключ);
   - провал на страница → {ok:false, rows: събраното}; sbGet показва toast и
     връща масива с .partial = true, sbGetOk връща ok:false. Нищо не мълчи.
   Вложените масиви (select=…,дете(…)) също се режат на 1000 — това тук НЕ ги
   поправя (проверено 22.12.2026: най-много 79 реда на родител в кода). */
var SB_PAGE_SIZE=1000;
var SB_PAGE_MAX=200;  /* предпазител: 200 000 реда; отвъд → непълно, не безкраен цикъл */
var SB_PAGE_KEYS={
  app_settings:'key', client_order_counters:'store_name', minus_plants:'plant',
  minus_uom_thresholds:'uom', notification_matrix:'topic_key,group_key',
  notification_topics:'key', product_catalog:'sap_code', revaluation_codes:'new_sap_code',
  revaluation_unit_counters:'store_name', today_store_snapshots:'day,store_name', transfer_counters:'store_name',
  weekly_checklist_freezes:'year,week_number', weekly_checklist_metrics:'key',
  weekly_checklist_snapshots:'year,week_number,metric_key'
};
function sbPageKeys(t){ return (SB_PAGE_KEYS[t]||'id').split(','); }
function sbNeedsPaging(t,q,rows){
  return rows.length===SB_PAGE_SIZE && !/(^|&)limit=/.test(q||'') && String(t).indexOf('rpc/')!==0;
}
/* q с детерминиран ред по ключа на таблицата. */
function sbOrderedQuery(t,q){
  q=q||'';
  var keys=sbPageKeys(t);
  var m=q.match(/(^|&)order=([^&]*)/);
  if(!m)return (q?q+'&':'')+'order='+keys.map(function(k){return k+'.asc';}).join(',');
  var cols=m[2].split(',').map(function(s){return s.split('.')[0];});
  var add=keys.filter(function(k){return cols.indexOf(k)<0;});
  if(!add.length)return q;
  return q.replace(m[0],m[0]+','+add.map(function(k){return k+'.asc';}).join(','));
}
/* Един GET → {ok,rows} или {ok:false,status,error,url}. Ядрото на sbGetOk. */
function sbFetchArr(url){
  return fetch(url,{headers:H}).then(function(r){
    return r.json().catch(function(){return null;}).then(function(d){
      if(r.ok&&Array.isArray(d))return {ok:true,rows:d};
      return {ok:false,status:r.status,error:(d&&(d.message||d.hint))||('HTTP '+r.status),url:url};
    });
  }).catch(function(e){
    return {ok:false,status:0,error:String((e&&e.message)||e),url:url};
  });
}
/* Останалите страници след first (1000 реда от q). Резултат: {ok:true,rows}
   или {ok:false,status,error,url,rows} — rows е събраното, с .partial = true. */
function sbFetchRest(t,q,first){
  var keys=sbPageKeys(t);
  var oq=sbOrderedQuery(t,q);
  var all=(oq===(q||''))?first.slice():[];
  var off=all.length;
  var pages=0;
  var step=function(){
    if(++pages>SB_PAGE_MAX){
      return Promise.resolve({ok:false,status:0,error:'над '+(SB_PAGE_MAX*SB_PAGE_SIZE)+' реда',url:API+'/'+t+'?'+oq});
    }
    return sbFetchArr(API+'/'+t+'?'+oq+'&limit='+SB_PAGE_SIZE+'&offset='+off).then(function(res){
      if(!res.ok)return res;
      all=all.concat(res.rows);
      off+=SB_PAGE_SIZE;
      return res.rows.length===SB_PAGE_SIZE?step():{ok:true};
    });
  };
  return step().then(function(res){
    /* Ред, вмъкнат между две страници, измества следващите с един — същият
       ред идва два пъти. Дублиран ключ се маха (първото срещане остава). */
    var seen={},rows=[];
    all.forEach(function(row){
      var k=null;
      if(row&&typeof row==='object'){
        var parts=[];
        for(var i=0;i<keys.length;i++){ if(row[keys[i]]==null){parts=null;break;} parts.push(String(row[keys[i]])); }
        if(parts)k=parts.join('\u0001');
      }
      if(k!==null){ if(seen[k])return; seen[k]=1; }
      rows.push(row);
    });
    if(res.ok)return {ok:true,rows:rows};
    /* Провал още на повторната първа страница → по-добре първите 1000, отколкото нищо. */
    if(rows.length<first.length)rows=first.slice();
    rows.partial=true;
    res.rows=rows;
    return res;
  });
}
/* Четене, което КАЗВА дали е паднало: {ok:true,rows:[…]} или
   {ok:false,status,error,url}. sbGet() по-горе връща [] И при грешка - удобно
   за екран, който просто показва списък, но фатално, когато празният резултат
   значи нещо ("няма размени" срещу "заявката гръмна"). Точно това скри 400-ката
   от предълъг URL в Разлики (c8d0cd0, 27.09.2026): sbGet поглъщаше отговора,
   екранът мълчеше. Без toast тук - извикващият решава какво да каже. */
function sbGetOk(t,q){
  var url=API+'/'+t+(q?'?'+q:'');
  return sbFetchArr(url).then(function(res){
    /* Странициране — виж sbFetchRest. При провал на страница: ok:false,
       а res.rows носи събраното (.partial = true). */
    if(res.ok&&sbNeedsPaging(t,q,res.rows))return sbFetchRest(t,q,res.rows);
    return res;
  });
}
/* Всички редове на страници по 1000. PostgREST реже отговора на 1000 реда
   БЕЗ грешка: kasa_storno за 30 дни са 2287 (11.10.2026), а банерът за
   разминаване и История виждаха само първите 1000. Образец: reportGetAll в
   report.js (той остава там — report-edge-sync го заковава).
   query ТРЯБВА да носи order с уникален tiebreaker (напр. id) — без
   детерминиран ред offset-страниците се припокриват и губят редове.
   Провалена страница (и първата) не се премълчава: връща се събраното, а
   масивът носи .partial = true. Извикващият решава какво да покаже. */
function sbGetAll(t,q){
  var all=[];
  var page=function(off){
    return sbGetOk(t,(q?q+'&':'')+'limit=1000&offset='+off).then(function(res){
      if(!res.ok){
        try{console.error('sbGetAll '+t+': страница '+off+' — '+res.error);}catch(e){}
        all.partial=true;
        return all;
      }
      all=all.concat(res.rows);
      return res.rows.length===1000?page(off+1000):all;
    });
  };
  return page(0);
}
function sbPost(t,b){
  var url=API+'/'+t;
  return fetch(url,{method:'POST',headers:H,body:JSON.stringify(b)})
    .then(function(r){return sbWriteResult('sbPost',url,r);})
    .catch(sbNetFail('sbPost',url));
}
/* Като sbPost, но връща и създадения ред. Нужно е, когато базата попълва поле
   при записа (номерът на клиентската заявка се раздава от тригер по обект) и
   клиентът няма как да го знае предварително. */
function sbPostReturn(t,b){
  var url=API+'/'+t;
  return fetch(url,{
    method:'POST',
    headers:Object.assign({},H,{'Prefer':'return=representation'}),
    body:JSON.stringify(b)
  }).then(function(r){
    return r.json().catch(function(){return null;}).then(function(d){
      if(!r.ok)return sbWriteFail('sbPostReturn',url,r.status,d);
      return {ok:true,row:(Array.isArray(d)?d[0]:d)||null};
    });
  }).catch(sbNetFail('sbPostReturn',url));
}
/* Общ провал за пишещите заявки. Три неща наведнъж:
   - причината от PostgREST стига до извикващия в .error (преди се губеше и
     call site-овете можеха да покажат само думата "Грешка" без съдържание);
   - редът в конзолата е същият като на sbGet — URL, статус, причина;
   - връща се ОБЕКТ, не отхвърляне, за да не мълчат веригите без .catch.
   Тук нарочно НЯМА toast: за разлика от четенето, при запис всеки call site
   вече показва свое съобщение и второ би било двойно. */
function sbWriteFail(fn,url,status,d){
  var msg=(d&&(d.message||d.hint))||('HTTP '+(status||'—'));
  try{console.error(fn+' '+url+' → '+(status||'мрежов срив')+': '+msg);}catch(e){}
  return {ok:false,status:status||0,error:(d||{message:msg})};
}
/* .json() може да хвърли (празно тяло при 401) — затова се минава през
   .catch, преди тялото да стигне до sbWriteFail. */
function sbWriteResult(fn,url,r){
  if(r.ok)return {ok:true};
  return r.json().catch(function(){return null;}).then(function(d){
    return sbWriteFail(fn,url,r.status,d);
  });
}
function sbNetFail(fn,url){
  return function(e){ return sbWriteFail(fn,url,0,{message:String((e&&e.message)||e)}); };
}
function sbPatch(t,f,b){
  var url=API+'/'+t+'?'+f;
  return fetch(url,{method:'PATCH',headers:Object.assign({},H,{'Prefer':'return=minimal'}),body:JSON.stringify(b)})
    .then(function(r){return sbWriteResult('sbPatch',url,r);})
    .catch(sbNetFail('sbPatch',url));
}
/* Готово съобщение за потребителя от провалила се пишеща заявка. Причината
   от PostgREST, ако я има; иначе поне статусът. */
function sbErrMsg(res){
  var e = res && res.error;
  return (e && (e.message || e.hint)) || ('HTTP ' + ((res && res.status) || '—'));
}
/* PostgREST връща броя засегнати редове в Content-Range — низ, който завършва
   с наклонена черта и числото (при нула изтрити последните два символа са
   "/0") — САМО при Prefer: count=exact. Хедърът е в
   access-control-expose-headers, тоест браузърът има право да го чете.
   Връща null, ако броят не може да се определи — тогава извикващият НЕ бива
   да твърди "нищо не съвпадна". */
function sbCountFromRange(r){
  var cr = null;
  try { cr = r && r.headers && r.headers.get ? r.headers.get('Content-Range') : null; } catch(e){}
  if(!cr) return null;
  var m = /\/(\d+)\s*$/.exec(cr);
  return m ? parseInt(m[1],10) : null;
}
/* DELETE има ТРИ различими изхода, не два:
     {ok:false, …}          — отказано (401/403/409, мрежов срив)
     {ok:true, count:0}     — минало е, но НИЩО не е съвпаднало
     {ok:true, count:>0}    — реално изтрито
   Без count=exact вторият и третият са неразличими: PostgREST връща 204 и
   когато не е изтрил нищо, тоест RLS отказ или вече изтрит ред изглеждат
   като успех. count:null значи "не можах да разбера" (напр. хедърът е
   отрязан от прокси) — тогава се приема успех, не се измисля нула.
   НЕ се ползва return=representation: то иска SELECT право върху всяка
   върната колона и би гръмнало с 403 при колонни права. */
function sbDelete(t,f){
  var url=API+'/'+t+'?'+f;
  return fetch(url,{method:'DELETE',headers:Object.assign({},H,{'Prefer':'count=exact'})})
    .then(function(r){
      if(!r.ok) return sbWriteResult('sbDelete',url,r);
      return {ok:true, count:sbCountFromRange(r)};
    })
    .catch(sbNetFail('sbDelete',url));
}

/* ОДИТ ЛОГ — тих запис (никога не блокира и не чупи основния поток при грешка) */
function logAudit(event,extra){
  extra=extra||{};
  var payload={
    event:event,
    user_email:extra.email||(currentUser&&currentUser.email)||null,
    user_role:(currentUser&&currentUser.role)||null,
    store_name:(currentUser&&currentUser.store_name)||null,
    success:extra.success!==false,
    details:extra.details||null
  };
  sbPost('audit_log',payload).catch(function(){/* тих fail — одитът не трябва да чупи логин/логаут */});
}

/* STATE */
var currentUser=null; /* {email,display_name,store_name,role} */
var currentSession=null; /* подписан пропуск от auth-login ("payload.подпис"); в паметта + sessionStorage на таба (portalSessionSave, 08.12.2026), никога localStorage */
var transportOrders=[],clientOrders=[],docs=[];
var transportFilter='active',orderFilter='active',docFilter='all';
var statusTargetId=null,statusTargetTable=null;
var correctionTargetId=null,correctionTargetTable=null;
var orderRestrictions=[]; /* активни ограничения на заявки към складове/ЦО за определен период */

function isGlobal(){
  if(!currentUser)return false;
  return ['admin','accounting','logistics'].indexOf(currentUser.role)>=0;
}

/* Нормализиран телефон — само цифри, +359/359 се свежда до 0.
   В базата един и същ номер е въвеждан по няколко начина ("0888 12 34 56",
   "+359888123456"), затова сравненията между заявки минават оттук. */
function normPhone(p){
  var d=String(p||'').replace(/\D/g,'');
  if(d.indexOf('359')===0&&d.length>9) d='0'+d.slice(3);
  return d;
}

/* Централен офис — обработва заявките, които магазините пускат към доставчици.
   Сравнява се без регистър и без интервали, защото в базата има стари записи
   с различно изписване ("ЦЕНТРАЛЕН ОФИС", " Централен офис"). */
var CENTRAL_OFFICE='Централен офис';
function isCentralOffice(name){
  if(!name)return false;
  return String(name).trim().toLowerCase()===CENTRAL_OFFICE.toLowerCase();
}
/* Текущият потребител работи в ЦО (независимо от ролята: supply, accounting, admin...) */
function isCentralOfficeUser(){
  return !!currentUser&&isCentralOffice(currentUser.store_name);
}

/* Логистични складове — отделни физически обекти (не роля), чиито служители
   влизат с обичайните си профили, но с store_name = точно името на склада.
   Списъкът живее ТУК, а не в модул, защото го ползват две различни неща:
   Разлики (isLogisticsWarehouseUser) и отчетите (isReportableStore). */
var LOGISTICS_WAREHOUSES=['Логистичен склад Добрич','Логистичен склад Търговище'];

/* Обекти, които НЕ участват в статистиките по магазини (дневен/седмичен
   репорт, таб „Днес"). Складовете не влизат в седмичния бюлетин — нямат
   нито едно отмятане в task_completions — и стояха на 0% завинаги, теглейки
   надолу „обекта под 50%". Централният офис никога не е бил обект.
   ЕДНА проверка на едно място: преди условието `store_name!=='Централен офис'`
   стоеше преписано на 8 места и всяко можеше да се размине с другите. */
/* Обекти без оборот за подаване. Пазарджик и Сервиз Троян днес и без това не
   се появяват в отчетите, защото имат по НУЛА акаунта (проверено в базата на
   25.08.2026) и всички списъци се строят от users. Тук са изрично, защото
   отсъствието им е случайност, а не правило: получи ли Сервиз Троян акаунт за
   гаранциите, утре щеше да изникне в „не са подали оборот".
   ВНИМАНИЕ: send-scheduled-report/index.ts държи СВОЕ копие на този списък
   (ред ~217) и НЕ се обновява оттук — виж „sbGet има ДВА договора" в
   docs/PATTERNS.md за същия шаблон. Днес разминаване няма (и двете страни
   четат users), но появи ли се акаунт, седмичният имейл ще брои обект,
   който порталът не брои.

   ОТ 28.09.2026 ИСТИНСКИЯТ ИЗТОЧНИК Е app_settings.report_excluded_stores —
   същият ключ чете и transit_mark_empty_stores() в базата, която отмята
   обектите БЕЗ входящи редове в „Стока на път". Два списъка там значеха, че
   кронът отмята обект, който отчетът не брои (или обратното).
   Масивът отдолу е НАЧАЛНА стойност и резерва при нечетим ключ, не втори
   източник: при успешно зареждане се ПРЕЗАПИСВА. Стойностите днес съвпадат
   точно, тоест смяната не мени нито едно число.
   Защо има резерва изобщо: празен списък би вкарал Централния офис и двата
   склада в статистиките по магазини, а нечетим ключ е мрежов срив, не
   решение на човек. Кронът в базата постъпва ОБРАТНО — при липсващ ключ не
   прави нищо; там мълчаливото падане към твърд списък би върнало точно
   копието, което този ключ премахва. */
var REPORT_EXCLUDED_DEFAULT=[CENTRAL_OFFICE].concat(LOGISTICS_WAREHOUSES).concat(['Пазарджик','Сервиз Троян']);
var REPORT_EXCLUDED_STORES=REPORT_EXCLUDED_DEFAULT.slice();
var reportExcludedLoaded=null;   /* Promise — зарежда се веднъж на сесия */
/* ═══════ ЛИНКОВЕ В СВОБОДЕН ТЕКСТ ═══════════════════════════════════════
   Ползва се за описанието на задача/подзадача/промоция и за блоковете в
   Бюлетина — на екран, на хартия и в седмичното писмо. Две форми:
     · гол адрес            → http://example.com/x
     · кратък текст (28.09.2026) → [Инструкцията](https://example.com/x)
   Второто съществува, защото управителите слагаха в описанието адреси по 120
   знака и редът ставаше нечетим.

   СИГУРНОСТ: адресът се пуска САМО ако започва с http://, https:// или
   mailto:. Иначе цялото „[текст](адрес)" се показва като текст, вместо да се
   превърне в линк. Без тази проверка `[виж](javascript:…)` става кликаем XSS —
   описанието го пише човек, но го ЧЕТЕ цял магазин.
   Нищо не се преглъща мълчаливо: невалиден адрес се вижда какъвто е написан. */
var MD_LINK_RE=/\[([^\]\n]{1,120})\]\(([^)\s]{1,500})\)/g;
function linkSafeHref(url){
  /* esc() е минал преди това, значи & е &amp; — за проверката на схемата се
     гледа началото, което esc() не пипа. */
  return /^(https?:\/\/|mailto:)/i.test(url) ? url : null;
}
function linkAnchorHtml(href,label){
  /* Кавичката СЕ маха от href-а: адресът влиза в стойност на атрибут, а
     регексите по-долу не пускат празно място — тоест
     `https://a.bg/"onmouseover=…` минава като един „адрес" и затваря атрибута.
     Браузърите приемат нов атрибут веднага след затварящата кавичка, без
     разделител, значи това е истински XSS, не теоретичен. Дупката е стара
     (голите адреси я имаха и преди 28.09.2026); кратката форма само я прави
     по-лесна за скриване, защото грозният адрес не се вижда.
     НЕ се ползва escAttr(): esc() вече е минал върху целия текст и второ
     пускане би превърнало &amp; в &amp;amp;. */
  return '<a href="'+String(href).replace(/"/g,'&quot;')+'" target="_blank" rel="noopener" style="color:#2563eb;text-decoration:underline;word-break:break-all;">'+label+'</a>';
}
/* Голите адреси. Изнесено, за да е един и същ разделът „къде свършва адресът"
   и при HTML, и при текстовия вариант. */
function linkifyBareUrls(escaped,wrap){
  return escaped.replace(/(https?:\/\/[^\s<]+)/g,function(url){
    var trail='';
    var m=url.match(/[.,;:!?)]+$/);
    if(m){trail=m[0]; url=url.slice(0,url.length-trail.length);}
    return wrap(url)+trail;
  });
}
/* HTML: за екран и за писма. Входът е СУРОВ текст — esc() става тук. */
function linkify(text){
  /* NUL се маха ПРЕДИ обработката: долу той служи за пазач на готовите <a>
     тагове и NUL в самия текст би объркал възстановяването. */
  var escaped=esc(String(text||'').replace(/\u0000/g,''));
  /* Първо кратките: иначе адресът вътре в скобите щеше да стане <a> и втората
     обработка вече не би разпознала „[текст](…)". */
  var parts=[];
  escaped=escaped.replace(MD_LINK_RE,function(whole,label,url){
    var href=linkSafeHref(url);
    if(!href) return whole;
    parts.push(linkAnchorHtml(href,label));
    /* Готовият <a> се вади от текста за времето на втората обработка: иначе
       регексът за голи адреси щеше да влезе В href-а и да го скъса. */
    return '\u0000'+(parts.length-1)+'\u0000';
  });
  escaped=linkifyBareUrls(escaped,function(url){return linkAnchorHtml(url,url);});
  return escaped.replace(/\u0000(\d+)\u0000/g,function(m,i){return parts[+i];});
}
/* ТЕКСТ без тагове — за хартия и за push. Тук адресът НЕ бива да се губи:
   „[Инструкцията](https://…)" на лист хартия без адреса е безполезен. */
function linkifyPlain(text){
  return String(text||'').replace(MD_LINK_RE,function(whole,label,url){
    return linkSafeHref(url) ? label+' ('+url+')' : whole;
  });
}
function isReportableStore(name){
  return !!name && REPORT_EXCLUDED_STORES.indexOf(name)<0;
}
/* Зарежда списъка от app_settings и го ПРЕЗАПИСВА върху REPORT_EXCLUDED_STORES.
   Идемпотентна: второ извикване връща същия Promise, а не нова заявка.
   Три изхода, нарочно различни: валиден ключ → презаписва; ЛИПСВАЩ ключ →
   началната стойност, БЕЗ съобщение (виж защо долу); повредена стойност или
   паднала заявка → началната стойност + console.error. */
function loadReportExcludedStores(){
  if(reportExcludedLoaded) return reportExcludedLoaded;
  reportExcludedLoaded=sbGet('app_settings','key=eq.report_excluded_stores&select=key,value').then(function(rows){
    /* Търси се ИМЕННО този ключ, а не rows[0]: заявката иска един ред, но
       отговорът се проверява, вместо да се вярва на позицията — същото, което
       „sbGet има ДВА договора" в docs/PATTERNS.md казва за всяка заявка тук.
       Иначе чужд ред (напр. loading_scan със стойност „on") минава за повредена
       стойност на този ключ и вдига фалшива тревога. */
    var row=null,i;
    if(Array.isArray(rows)) for(i=0;i<rows.length;i++){
      if(rows[i]&&rows[i].key==='report_excluded_stores'){ row=rows[i]; break; }
    }
    var v=row?row.value:null;
    /* ЛИПСВАЩ ключ не е грешка и не се съобщава: значи „няма презаписване", както
       при флаговете в app_settings. Вграденият списък е документираното
       подразбиране и днес съвпада с ключа знак по знак, а кронът в базата е
       фаил-клоуз — липсата пак не минава незабелязано, само не оттук. Обратното
       (console.error при всяко зареждане без ключ) би бил постоянен шум, който
       заглушава истинските съобщения. */
    if(v===null||v===undefined||v===''){
      REPORT_EXCLUDED_STORES=REPORT_EXCLUDED_DEFAULT.slice();
      return REPORT_EXCLUDED_STORES;
    }
    var arr=JSON.parse(v);
    if(!Array.isArray(arr)||!arr.length) throw new Error('ключът не е непразен JSON масив: '+v);
    REPORT_EXCLUDED_STORES=arr.map(String);
    return REPORT_EXCLUDED_STORES;
  }).catch(function(e){
    try{console.error('report_excluded_stores: ползвам вградения списък — '+(e&&e.message||e));}catch(x){}
    REPORT_EXCLUDED_STORES=REPORT_EXCLUDED_DEFAULT.slice();
    return REPORT_EXCLUDED_STORES;
  });
  return reportExcludedLoaded;
}

/* ЗАДАЧА „САМО ЗА ИНФОРМАЦИЯ" (task_type='notice')
   ─────────────────────────────────────────────────
   Показва се като ТЕКСТ в Седмичния календар на Бюлетина и НИКЪДЕ другаде:
   няма чекбокс, няма task_completions, не влиза в брояча X/18, в таб „Днес",
   в дневния/седмичния отчет, в личните писма по задачи, в „Незавършени
   задачи", в Анализ, в седмичния дайджест и в push известията.

   Затова един-единствен предикат, а не по едно 'notice' в петнайсет файла:
   пропусне ли се едно място, задачата тихо влиза в нечий знаменател и
   обектът излиза неизпълнил нещо, което няма как да изпълни.

   Ползва се като филтър НА ВХОДА на всеки колектор и рендер:
     tasks.filter(function(t){ return !taskIsNotice(t); })

   Изключение по конструкция е самият календар — той е мястото, където
   notice ТРЯБВА да се вижда, затова там филтърът е обратен (отделен ред без
   чекбокс), а не изхвърляне. Второ изключение (11.09.2026): блокът
   „Постоянни задачи" в bulletin.js показва постоянната notice като сив ред
   без чекбокс — там са ✏️ / „⏸ Спри" / ✕, без които тя не може да се
   редактира от екрана. Броене там няма; loadTasksStats филтрира сам.

   Трите едж функции (send-scheduled-report, send-routed-report,
   bulletin-notify) държат СВОЕ копие — Deno не може да import-не браузърен
   файл. tests/report-edge-sync.test.js заковава, че копията съвпадат с това
   тук за първите две. */
function taskIsNotice(t){ return !!t && t.task_type === 'notice'; }

/* ═══ ОБИКНОВЕНА ЗАДАЧА СЪС СРОК В ПО-КЪСНА СЕДМИЦА (spans_from) ═════════
   Задачата е ЕДНА: едно отмятане на обект, едно X/18, една отчетност.
   spans_from е понеделникът на седмицата, в която е поставена; NULL значи
   обикновена задача, която живее само в своя бюлетин, точно както досега.

   Двете правила, и двете чисто по дати (виж bulletin-task-span-schema.sql):
     ВИЖДА СЕ в седмица V ⟺ bulletin_id = бюлетина на V
                            ИЛИ spans_from <= V.неделя И due_date >= V.понеделник
     БРОИ СЕ  в седмица V ⟺ due_date е в V
   Второто важи и за обикновените задачи (срокът им е в тяхната седмица),
   затова taskCountsInWeek() не ги пипа. За многоседмичната значи: показва
   се от W до седмицата на срока, но в числител и знаменател влиза само в
   седмицата на срока — дотогава е „в срок", не „неизпълнена".

   Трите едж функции държат СВОЕ копие (Deno не чете браузърен файл);
   tests/report-edge-sync.test.js заковава, че копията съвпадат с това тук. */
function taskSpansWeeks(t){ return !!t && !!t.spans_from; }
/* Крайният срок като ISO низ — за многоседмичната е ЕДИН ден по CHECK
   ограничението bulletin_tasks_spans_single_day_chk. */
function taskSpanDue(t){
  if(!taskSpansWeeks(t)) return null;
  if(Array.isArray(t.due_dates)&&t.due_dates.length) return String(t.due_dates[0]).slice(0,10);
  return t.due_date ? String(t.due_date).slice(0,10) : null;
}
/* ═══ „В СИЛА ОТ" (starts_on, 27.09.2026) ══════════════════════════════
   Многоседмичната задача може да влиза в сила по-късно от понеделника на
   седмицата, в която е поставена: поставена 28.09, в сила от 01.10, срок
   08.10. Действителното начало е coalesce(starts_on, spans_from) — оттам
   идват И отключването на чекбокса, И видимостта за обектите.
   СРОКЪТ не се пипа: броенето и отчетите пак се задействат в седмицата на
   due_date, а due_date >= starts_on е гарантирано от базата. */
function taskSpanStart(t){
  if(!taskSpansWeeks(t)) return null;
  if(t.starts_on) return String(t.starts_on).slice(0,10);
  return String(t.spans_from).slice(0,10);
}
/* Влязла ли е в сила към тази дата. Обикновената задача и многоседмичната без
   starts_on — винаги (те важат от седмицата си, а видимостта им се решава от
   бюлетина). Празна дата значи „не знам", тоест НЕ в сила: по-добре офисът да
   пита защо я няма, отколкото обект да получи задача преди датата ѝ. */
function taskInForce(t, todayISO){
  if(!t||!t.starts_on) return true;
  if(!todayISO) return false;
  return String(t.starts_on).slice(0,10) <= String(todayISO).slice(0,10);
}
/* Брои ли се задачата в тази седмица. weekISO е масивът от 7 ISO дати (или
   само [понеделник, ..., неделя] — ползват се само краищата).
   Обикновена задача: винаги. Многоседмична: само ако срокът е в седмицата.
   Липсва ли седмицата (колектор без бюлетин), не се брои нищо, което не е
   обикновено — иначе задача без известен обхват тихо влиза в знаменател. */
function taskCountsInWeek(t, weekISO){
  if(!taskSpansWeeks(t)) return true;
  if(!Array.isArray(weekISO)||!weekISO.length) return false;
  var due=taskSpanDue(t);
  if(!due) return false;
  return due>=weekISO[0] && due<=weekISO[weekISO.length-1];
}
/* Многоседмичните задачи, видими в седмицата [monISO..sunISO], които идват
   от ДРУГ бюлетин. Огледало на bulCarriedQuery() в bulletin.js: обхватът е
   по дати, не по бюлетин, защото задачата принадлежи на чужда седмица.
   canSeeDrafts=false добавя гейт по статуса на бюлетина, в който задачата е
   ПОСТАВЕНА — не на показания: чернова W значи скрита и в по-късните
   седмици. Вгражда се bulletins!inner, за да не трябва втора заявка. */
/* Неделята на седмицата, започваща в този понеделник. През setDate, а не
   с +6*86400000: добавянето на милисекунди през смяната на часовото време
   дава събота 23:00 и седмицата излиза с ден по-къса.
   Датата се сглобява НА МЯСТО, вместо през localDateISO() — колекторите в
   send-scheduled-report/send-routed-report са копия ред по ред и там същият
   низ се прави от toLocalISO(). Извикване на localDateISO() тук би значело
   или трето копие на същите три реда в Deno, или разминаване в тяло, което
   tests/report-edge-sync.test.js сверява байт по байт. */
function spanWeekSunday(mondayISO){
  var d=new Date(String(mondayISO).slice(0,10)+'T00:00:00');
  d.setDate(d.getDate()+6);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function loadSpanningTasks(monISO, sunISO, canSeeDrafts, todayISO){
  if(!monISO||!sunISO) return Promise.resolve([]);
  var q='select=*,bulletins!inner(id,status,week_number,year)'+
        '&spans_from=not.is.null&spans_from=lte.'+sunISO+'&due_date=gte.'+monISO;
  if(!canSeeDrafts) q+='&bulletins.status=eq.published';
  /* „В сила от": който не вижда чернови, не вижда и задача, която още не е в
     сила. Датата се ПОДАВА, а не се смята тук — Deno копията нямат today() и
     така телата остават байт по байт същите (report-edge-sync). */
  if(!canSeeDrafts&&todayISO) q+='&or=(starts_on.is.null,starts_on.lte.'+todayISO+')';
  /* ВТОРО, кодово прецеждане на същите четири условия. Не е излишно: филтър
     върху вграден ресурс, който мълчаливо не е приложен, тук значи изтекла
     чернова, а ред без spans_from — задача от чужда седмица, вкарана в
     броенето на тази. Заявката е първата защита, тази е втората. */
  return sbGet('bulletin_tasks',q).then(function(rows){
    return (Array.isArray(rows)?rows:[]).filter(function(t){
      /* Първото условие е излишно по конструкция — taskSpanDue() връща null за
         ред без spans_from и долният ред го изхвърля. Остава изрично, защото
         пази и от t === null, и защото прочитането на филтъра не бива да
         изисква да помниш какво прави taskSpanDue(). */
      if(!t||!t.spans_from) return false;
      var from=String(t.spans_from).slice(0,10), due=taskSpanDue(t);
      if(!due||from>sunISO||due<monISO) return false;
      if(!canSeeDrafts&&todayISO&&!taskInForce(t,todayISO)) return false;
      return canSeeDrafts ? true : !!(t.bulletins && t.bulletins.status==='published');
    });
  }).catch(function(){ return []; });
}
/* Задачите от втория източник, които ги няма в първия — по id. Пази от
   двоен ред в седмицата на срока, където задачата идва и по bulletin_id. */
function mergeSpanningTasks(own, spanning){
  var out=Array.isArray(own)?own.slice():[];
  var have={};
  out.forEach(function(t){ have[String(t.id)]=1; });
  (Array.isArray(spanning)?spanning:[]).forEach(function(t){
    if(!t||have[String(t.id)]) return;
    have[String(t.id)]=1; out.push(t);
  });
  return out;
}

/* ПОСТОЯННА ЗАДАЧА, ИЗКЛЮЧЕНА ЗА СЕДМИЦА (recurring_task_skips)
   ─────────────────────────────────────────────────────────────
   Ред в таблицата значи „тази седмица задачата не се изисква" — за всички
   обекти (store_name NULL) или само за посочения. Задачата остава активна.
   Изключеният обект излиза от СОБСТВЕНИЯ си знаменател и от известията;
   останалите обекти не се пипат.

   КЛЮЧЪТ ЗА СЕДМИЦА се смята от ДАТА, по един и същ начин навсякъде: ISO
   седмица, а годината е тази на ЧЕТВЪРТЪКА от седмицата. Не
   new Date().getFullYear() — около Нова година двете се разминават:
   01.01.2027 е седмица 53 на 2026, а 29.12.2025 е седмица 1 на 2026.
   Бюлетинът подава понеделника на curBul и за всеки валиден бюлетин
   получава точно (curBul.year, curBul.week_number) — weekDays() в
   bulletin.js е ISO.
   Формулата е тази на weekNum() от bulletin.js, с тази разлика, че връща и
   годината, спрямо която е смятана седмицата. */
function recurringSkipWeekOf(d){
  var x=new Date(d.getFullYear(),d.getMonth(),d.getDate());
  x.setDate(x.getDate()+3-((x.getDay()+6)%7)); /* четвъртъкът на седмицата */
  var y=x.getFullYear(), w1=new Date(y,0,4);
  return {year:y, week:1+Math.round(((x-w1)/86400000-3+((w1.getDay()+6)%7))/7)};
}
/* skips е масивът за ЕДНА седмица, зареден от викащия. store=null (или
   празно) пита само за глобално изключване — така глобалният изглед на
   календара крие задачата единствено когато тя не важи за никого. */
function recurringIsSkipped(taskId, store, skips){
  if(!Array.isArray(skips)||!skips.length) return false;
  var id=String(taskId);
  return skips.some(function(s){
    if(!s||String(s.recurring_task_id)!==id) return false;
    return s.store_name===null||s.store_name===undefined||(!!store&&s.store_name===store);
  });
}
/* Обектите с МАГАЗИННО изключване на задачата — за баджа „Не се изисква:
   Кърджали, Раднево" и за изваждането им от знаменателите. Глобалният ред не
   е обект и не влиза тук; за него е recurringIsSkipped(id, null, skips). */
function recurringSkipStores(taskId, skips){
  if(!Array.isArray(skips)) return [];
  var id=String(taskId);
  return skips.filter(function(s){
    return !!s&&String(s.recurring_task_id)===id&&s.store_name!==null&&s.store_name!==undefined;
  }).map(function(s){ return s.store_name; });
}
/* Изключванията за ЕДНА седмица — wk е резултатът от recurringSkipWeekOf().
   Една заявка, за да не се разминат четирите файла, които я ползват.
   Провал на заявката: sbGet показва червен toast и връща [], тоест всичко
   се брои като преди изключванията — губи се функционалност, не данни. */
function loadRecurringSkips(wk){
  return sbGet('recurring_task_skips','year=eq.'+wk.year+'&week_number=eq.'+wk.week+'&select=id,recurring_task_id,store_name,reason,created_by').then(function(rows){
    /* Белегът „върната ръчно" не е обект — не стига до списъците и баджовете. */
    if(!Array.isArray(rows)||!rows.some(function(s){ return s&&s.store_name===SKIP_RETURNED; })) return rows;
    return rows.filter(function(s){ return !(s&&s.store_name===SKIP_RETURNED); });
  });
}
/* АВТОМАТИЧНИ ИЗКЛЮЧВАНИЯ ОТ „ГРАФИК РЕВИЗИИ" (22.12.2026, revisions.js — rsSync*).
   SKIP_AUTO_REV в created_by  = редът е писан от портала по графика; само такъв се маха сам.
   SKIP_RETURNED в store_name  = седмицата е върната ръчно и не се изключва пак. Редът
     не е изключване: общо е само store_name NULL, а този низ не е име на обект, затова
     портала, едж функциите и checklist_portal_values го подминават. */
var SKIP_AUTO_REV = 'auto:revision-schedule';
var SKIP_RETURNED = '(върната)';

/* ПОСТОЯННА ЗАДАЧА ПО СЕДМИЦИ (recurring_task_periods)
   ─────────────────────────────────────────────────────────────
   Миграция 20260911204550. Задачата важи за седмица W, ако има период
     from_monday <= W.monday  и  (to_monday null  или  to_monday >= W.monday).
   Границите са ПОНЕДЕЛНИЦИ ('YYYY-MM-DD'), включително — затова сравнението
   е низово и не зависи от часова зона.

   recurring_tasks.active е кеш „има отворен период". Консуматорите на
   ТЕКУЩАТА седмица (today.js, notifications.js, daily-turnover.js) ползват
   него; тези на КОНКРЕТНА седмица (Бюлетинът, чек листът, отчетите) —
   периодите. Спиране/активиране пипат само бъдещето; старите бюлетини не
   се променят. recurring_task_skips е независимо: изключване за седмица, в
   която задачата не важи, е безобидно. */
function recurringMondayOf(d){
  var x=new Date(d.getFullYear(),d.getMonth(),d.getDate());
  x.setDate(x.getDate()-((x.getDay()+6)%7));
  return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');
}
function recurringValidForWeek(taskId, mondayISO, periods){
  if(!Array.isArray(periods)||!mondayISO) return false;
  var id=String(taskId);
  return periods.some(function(p){
    return !!p&&String(p.recurring_task_id)===id&&p.from_monday<=mondayISO&&
      (p.to_monday===null||p.to_monday===undefined||p.to_monday>=mondayISO);
  });
}
/* Задачите, валидни за седмицата, в реда на tasks. Задача БЕЗ нито един
   период се води по кеша active: така я е създал кеширан стар клиент, или
   периодите не са се заредили (sbGet при грешка връща []) — провалена
   заявка не бива да изпразни бюлетина. Спряна в първата си седмица задача
   няма период и е active=false → не важи никъде, както трябва.
   Без mondayISO (отчет без публикуван бюлетин — няма седмица, към която да
   се отнесе) решава пак кешът active, тоест поведението отпреди периодите. */
function recurringTasksForWeek(tasks, periods, mondayISO, versions){
  if(!mondayISO) return (Array.isArray(tasks)?tasks:[]).filter(function(t){ return !!t&&!!t.active; });
  var has={};
  (Array.isArray(periods)?periods:[]).forEach(function(p){ if(p) has[String(p.recurring_task_id)]=1; });
  var out=(Array.isArray(tasks)?tasks:[]).filter(function(t){
    if(!t) return false;
    return has[String(t.id)] ? recurringValidForWeek(t.id, mondayISO, periods) : !!t.active;
  });
  /* Съдържанието за СЪЩАТА седмица (recurring_task_versions, 24.09.2026).
     Без версии или без седмица — наборът минава непроменен, тоест старият
     извикващ с три аргумента работи както преди. */
  return recurringApplyVersions(out, versions, mondayISO);
}
/* ═══ СЪДЪРЖАНИЕТО ПО СЕДМИЦИ (recurring_task_versions, 24.09.2026) ══════
   Периодите решават ДАЛИ задачата важи за седмицата; версиите — КАКВО пише
   в нея. Редакция от бюлетина на седмица W вече не пипа реда в
   recurring_tasks: той остава историята и се чете за всяка седмица БЕЗ
   версия. Границите са същите като при периодите (понеделници, включително),
   а при застъпване печели най-късният from_monday — така „само тази
   седмица" (W..W) бие по-ранната отворена версия, без да я трие.
   Виж recurring-task-versions-schema.sql за двата пътя при запис. */
var RECURRING_CONTENT_FIELDS = ['title','description','due_weekday','due_weekdays','due_window','due_time','task_type','department','target_stores','report_groups','linked_module'];
function recurringVersionForWeek(taskId, mondayISO, versions){
  if(!Array.isArray(versions)||!mondayISO) return null;
  var id=String(taskId), best=null;
  versions.forEach(function(v){
    if(!v||String(v.recurring_task_id)!==id) return;
    if(v.from_monday>mondayISO) return;
    if(v.to_monday!==null&&v.to_monday!==undefined&&v.to_monday<mondayISO) return;
    if(!best||v.from_monday>best.from_monday) best=v;
  });
  return best;
}
/* Копие на задачата със слятото съдържание. Оригиналът НЕ се мутира: същият
   набор се ползва и за друга седмица (напр. „Днес" при отворен стар бюлетин).
   id, sort_order, active, attachments и created_at идват от реда. */
function recurringApplyVersion(task, versions, mondayISO){
  var v=task?recurringVersionForWeek(task.id, mondayISO, versions):null;
  if(!v) return task;
  var out={};
  for(var k in task){ if(Object.prototype.hasOwnProperty.call(task,k)) out[k]=task[k]; }
  RECURRING_CONTENT_FIELDS.forEach(function(f){ if(f in v) out[f]=v[f]; });
  return out;
}
function recurringApplyVersions(tasks, versions, mondayISO){
  if(!Array.isArray(tasks)) return [];
  if(!Array.isArray(versions)||!versions.length||!mondayISO) return tasks;
  return tasks.map(function(t){ return recurringApplyVersion(t, versions, mondayISO); });
}
/* Всички версии — таблицата е малка (по една-две на задача) и се ползва и
   за показаната седмица, и за днешната, както периодите. */
function loadRecurringVersions(){
  return sbGet('recurring_task_versions','select=id,recurring_task_id,from_monday,to_monday,'+RECURRING_CONTENT_FIELDS.join(',')+'&order=from_monday.asc');
}

/* ═══ АВТОМАТИЧНО ОТМЯТАНЕ НА СВЪРЗАНА ПОСТОЯННА ЗАДАЧА ═════════════════
   Модул, в който обектът е свършил работата (Вечерен оборот, Разлики),
   отмята вместо него постоянната задача с този linked_module. Логиката е
   ЕДНА за всички модули (24.09.2026): разминат ли се две копия, единият
   модул почва да отмята за друг ден или да не уважава версиите.

   Какво прави, по ред:
     · тегли активните постоянни задачи и версиите, слива съдържанието за
       ДНЕШНАТА седмица и чак тогава филтрира по linked_module — полето е
       седмично (recurring_task_versions), затова филтър в заявката би
       пропуснал задача, вързана към модула само за тази седмица;
     · „Само за информация" се пропуска: тя няма отмятания и никой не ги
       брои, а провалът би вдигал тревога за несъществуващо разминаване;
     · решава ДАТАТА (виж linkedTaskCompletionDate) и се отказва, ако днес
       няма какво да се отмята;
     · не пише втори ред за същия обект и ден (Бюлетинът брои редове);
     · 409 значи, че някой е изпреварил — задачата Е отметната, тоест
       мълчим.
   Връща {status}: 'done' | 'already' | 'no-task' | 'not-due' | 'no-store' |
   'failed' (+ message). Никога не хвърля към извикващия — решението какво
   да каже на потребителя е негово, защото само той знае какво е записал. */
var linkedTaskMarked = {};   /* модул|обект|ден → вече отметнато в тази сесия */
function markLinkedRecurringTask(linkedModule, opts){
  opts = opts || {};
  var store = opts.store || (currentUser && currentUser.store_name);
  if(!store) return Promise.resolve({status:'no-store'});
  /* Качването на пет снимки е пет извиквания на едно и също нещо. Веднъж
     отметнато за (модул, обект, ден) — не се пита отново: 3 заявки на файл
     са видима цена за нищо. Провалът НЕ се помни, за да има втори опит. */
  var memo = linkedModule+'|'+store+'|'+today();
  if(linkedTaskMarked[memo]) return Promise.resolve({status:'already', cached:true});
  return Promise.all([
    sbGet('recurring_tasks','select=id,task_type,linked_module,due_weekday,due_weekdays,due_time,due_window,target_stores&active=is.true'),
    loadRecurringVersions().catch(function(){ return []; }),
    loadRecurringSkips(recurringSkipWeekOf(new Date())).catch(function(){ return []; })
  ]).then(function(res){
    var skips = Array.isArray(res[2]) ? res[2] : [];
    var list = recurringApplyVersions(Array.isArray(res[0])?res[0]:[], res[1], recurringMondayOf(new Date()))
      .filter(function(t){ return t && t.linked_module===linkedModule && !taskIsNotice(t); })
      /* Насочена задача: обект извън target_stores не я дължи, тоест ред за
         него е сирак — отчетите и „Днес" го подминават като 'na'. */
      .filter(function(t){ return !t.target_stores || !t.target_stores.length || t.target_stores.indexOf(store)>=0; })
      /* „Не за тази седмица" (recurring_task_skips) — за всички или за този
         обект. Същото правило като в Бюлетина, „Днес" и чек листа. */
      .filter(function(t){ return !recurringIsSkipped(t.id, store, skips); });
    if(!list.length) return {status:'no-task'};
    var t = list[0];
    var day = linkedTaskCompletionDate(t, opts.date);
    if(!day) return {status:'not-due', task_id:t.id};
    var who = (currentUser && (currentUser.display_name || currentUser.email)) || null;
    var at = new Date().toISOString();
    var match='recurring_task_id=eq.'+encodeURIComponent(t.id)+
              '&store_name=eq.'+encodeURIComponent(store)+
              '&completion_date=eq.'+day;
    return sbGet('task_completions','select=id,status&'+match).then(function(rows){
      var cur = (Array.isArray(rows)&&rows.length) ? rows[0] : null;
      /* Вече отметнато днес — втори ред би дал дубликат в броенето. */
      /* „Не се отнася за нас" (not_applicable, 01.10.2026) се третира КАТО
         отметнато и се пропуска. Обектът изрично е заявил, че задачата не важи
         за него, и е написал защо; PATCH на 'done' отдолу би изтрил причината
         мълчаливо и би записал като свършена работа, за която обектът е казал
         обратното. Двете SQL функции, които пишат тук (transit_sync_completions
         и transit_mark_empty_stores), вече са чисти — проверено в базата. */
      if(cur && (cur.status==='done' || cur.status==='not_applicable')){ linkedTaskMarked[memo]=1; return {status:'already', task_id:t.id}; }
      /* Има ред, но НЕ е 'done' — почти винаги отложен (postponed_to). Двата
         частични уникални индекса от миграция 20260910231103 не гледат
         status, тоест мястото е заето: нов ред би дал 409, а пропускането би
         оставило свършената работа неотметната завинаги. Затова се дописва,
         точно както прави tcUpsert() при ръчното отмятане. */
      if(cur){
        return sbPatch('task_completions','id=eq.'+cur.id,{status:'done', completed_by:who, completed_at:at})
          .then(function(r){
            if(r&&r.ok){ linkedTaskMarked[memo]=1; return {status:'done', task_id:t.id, completion_date:day, patched:true}; }
            return {status:'failed', task_id:t.id, message:linkedTaskErr(r)};
          });
      }
      return sbPost('task_completions',{
        recurring_task_id:t.id,
        task_id:null,
        store_name:store,
        completed_by:who,
        completed_at:at,
        completion_date:day,
        status:'done'
      }).then(function(r){
        if(r&&r.ok){ linkedTaskMarked[memo]=1; return {status:'done', task_id:t.id, completion_date:day}; }
        /* 409 = някой е изпреварил между SELECT-а и INSERT-а. Редът е чужд
           само по време, не по смисъл — дописва се като при ръчното. */
        if(r&&r.status===409){
          return sbPatch('task_completions',match,{status:'done', completed_by:who, completed_at:at})
            .then(function(r2){
              if(r2&&r2.ok){ linkedTaskMarked[memo]=1; return {status:'done', task_id:t.id, completion_date:day, patched:true}; }
              return {status:'failed', task_id:t.id, message:linkedTaskErr(r2)};
            });
        }
        return {status:'failed', task_id:t.id, message:linkedTaskErr(r)};
      });
    });
  });
}
function linkedTaskErr(r){
  return (r&&r.error&&(r.error.message||r.error.hint))||('HTTP '+((r&&r.status)||'—'));
}
/* Датата, с която се отмята — СЪЩАТА, която чекбоксът в Бюлетина съпоставя.
   Сбърка ли се, редът увисва: базата го пази, но нито блокът, нито отчетите
   го намират за явяване.
     opts.date==='today' → днес, безусловно. Ползва го Вечерен оборот: там
       задачата е за всеки ден и проверката по-долу само би добавила начин да
       се счупи (а тестовете ѝ подават задача без дни и час).
     по подразбиране   → днес САМО ако задачата се пада днес; прозоречната —
       само ако днес е В прозореца (recurringWindowComp приема коя да е дата
       от него). Иначе null: днес няма какво да се отмята.
   Помощниците за дните живеят в bulletin.js, който се зарежда преди всички
   модули; липсват ли (изолиран тест), не се гадае — връща се null. */
function linkedTaskCompletionDate(t, mode){
  var day = today();
  if(mode==='today') return day;
  if(typeof recurringIsWindow==='function' && recurringIsWindow(t)){
    if(typeof recurringWindowDatesForDate!=='function') return null;
    return (recurringWindowDatesForDate(t, new Date())||[]).indexOf(day)>=0 ? day : null;
  }
  if(typeof recurringIsDueToday!=='function') return null;
  return recurringIsDueToday(t) ? day : null;
}

/* Всички периоди — таблицата е малка (по един-два на задача), а Бюлетинът
   ги ползва и за показаната седмица, и за днешната. */
function loadRecurringPeriods(){
  return sbGet('recurring_task_periods','select=id,recurring_task_id,from_monday,to_monday&order=from_monday.asc');
}

/* ═══ ОТЛАГАНЕ С ТОЧНА ДАТА (task_completions.postponed_to, 12.09.2026) ═══
   Отложеният ред носи ТРИ дати наведнъж и трите значат различно:
     · completion_date — ПЪРВОНАЧАЛНОТО явяване; ключът, по който всяко
       отмятане се съпоставя. НЕ се мени при отлагане.
     · postponed_to    — денят, за който е уговорена задачата.
     · completed_at    — кога е натиснато (за „✓ със закъснение").
   taskDueDateFor() дава деня, на който задачата РЕАЛНО се очаква: това е
   единственото място, което решава „кой ден е този на задачата", и затова
   е ДОСЛОВНО копирано в send-scheduled-report и send-routed-report
   (заковано в tests/report-edge-sync).
   comp може да е null (няма отлагане), ред 'postponed' без дата (старите три
   реда от преди 12.09.2026 — държат се както досега, на първоначалния ден)
   или ред с postponed_to (включително вече отметнат: денят на задачата си
   остава новият, за да се мери закъснението срещу него). */
function taskDueDateFor(dueISO, comp){
  var orig = dueISO ? String(dueISO).slice(0,10) : null;
  if (!comp || !comp.postponed_to) return orig;
  return String(comp.postponed_to).slice(0,10);
}
/* Пренесено ли е явяването (задача, обект, ден) НЯКЪДЕ другаде. Оригиналният
   ден показва значка със стрелка и НЕ влиза в знаменателя — броенето му е на
   новия ден. Важи и след отмятане: редът става 'done', но си остава пренесен. */
function taskIsMovedAway(comp){
  return !!(comp && comp.postponed_to);
}

/* Списък магазини за потребителя: null = всички, [] = само своя, [...] = назначени */
function assignedStores(){
  if(!currentUser)return null;
  if(!isGlobal())return [currentUser.store_name];
  var arr=currentUser.assigned_stores;
  if(Array.isArray(arr)&&arr.length>0)return arr;
  if(typeof arr==='string'&&arr.length>2){
    try{return arr.replace(/^{|}$/g,'').split(',').map(function(s){return s.trim().replace(/^"|"$/g,'');});}catch(e){}
  }
  return null;
}

/* Supabase query string за филтриране по магазин */
function storeQ(col){
  col=col||'store_name';
  var stores=assignedStores();
  if(!stores)return '';
  if(stores.length===1)return '&'+col+'=eq.'+encodeURIComponent(stores[0]);
  return '&'+col+'=in.('+stores.map(encodeURIComponent).join(',')+')';
}

/* ─── Каса през kasa-api (етап 1б-2, 20.11.2026; етап 3г 02.12.2026) ───────
   Проектът: claude/kasa-api-dizajn.md (т.3.4, решения 11 и 12 в т.7). Всяко
   касово ЧЕТЕНЕ минава само през kasa-api; записите (W1–W23) — етап 3.

   Превключвателят app_settings.kasa_api_stores и резервният път с публичния
   ключ (kasaApiOn / kasaApiReady) са махнати в етап 3г: след миграцията на
   етап 2 (26.11) старият път можеше само да върне 401. Без пропуск kasa-api
   връща 401 session_expired → модалът за повторен вход (kasaReauth). */
/* Обхватът, както го смята kasa-api (handler.ts resolveScope): null = всички. */
function kasaApiScopeStores(){
  if(!currentUser) return [];
  if(currentUser.role==='admin') return null;
  if(currentUser.role==='accounting'){ var a=assignedStores(); return a&&a.length?a:null; }
  return currentUser.store_name?[currentUser.store_name]:[];
}

/* Една заявка към kasa-api: {ok, status, data}. Тялото се строи при всяко
   извикване — повторението след нов вход носи НОВИЯ пропуск. */
function kasaApiCall(action,params){
  var body={action:action,session:currentSession};
  for(var k in (params||{})) if(Object.prototype.hasOwnProperty.call(params,k)) body[k]=params[k];
  return fetch(SB_URL+'/functions/v1/kasa-api',{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
    body:JSON.stringify(body)
  }).then(function(r){
    return r.json().catch(function(){return null;}).then(function(d){
      return {ok:r.ok&&!!d&&d.ok===true,status:r.status,data:d||{}};
    });
  }).catch(function(){
    return {ok:false,status:0,data:{reason:'network',message:'Няма връзка със сървъра.'}};
  });
}
/* Заявка към едж функция с пропуск: 401 session_expired → модалът за повторен
   вход и същата заявка още веднъж; отказан вход → първият отговор. `send`
   строи тялото при всяко извикване — повторението носи НОВИЯ пропуск.
   Ползват я sendEmail (email.js) и osSend (push.js) — през edgeNotify по-долу —
   и whoEdgeCall (admin.js). */
function edgeWithReauth(send){
  return send().then(function(res){
    if(res.status===401&&res.data&&res.data.reason==='session_expired'&&currentUser){
      return kasaReauth().then(send,function(){ return res; });
    }
    return res;
  });
}
/* ─── Известие, което не е тръгнало (30.12.2026) ──────────────────────────
   sendEmail и osSend минават през edgeNotify. „Отказ“ на „Сесията изтече“ →
   червена лента, която не изчезва сама, с „Изпрати пак“ — същото извикване,
   след вход. Записът (заявка, сторно, разлика, задача) вече е в базата.
   Лентата остава и през „Изход“; влезе ли друг човек — маха се (startApp).
   key = съдържанието: тръгне ли същото известие от обикновения си бутон, то
   отпада от лентата, за да не иде втори път.
   edgeOwnRetry(fn): за местата със свое „Прати пак“ и запис на резултата
   (Палети, Пикинг, бележки към сторно, писмо до доставчик, Чек лист) — без
   лентата, иначе известието тръгва два пъти. */
var edgeNotifyLost=[], edgeNotifyBusy=false, edgeNotifyOwn=false;
function edgeOwnRetry(fn){
  var was=edgeNotifyOwn; edgeNotifyOwn=true;
  try{ return fn(); } finally{ edgeNotifyOwn=was; }
}
function edgeNotifyExpired(res){ return !!res&&res.status===401&&!!res.data&&res.data.reason==='session_expired'; }
function edgeNotifyDrop(key){
  if(!edgeNotifyLost.length) return;
  edgeNotifyLost=edgeNotifyLost.filter(function(x){ return x.key!==key; });
  if(!edgeNotifyLost.length) edgeNotifyBarRemove();
}
function edgeNotify(send,key){
  var own=edgeNotifyOwn, who=edgeNotifyWho();
  return edgeWithReauth(send).then(function(res){
    if(res.ok) edgeNotifyDrop(key);
    else if(!own&&edgeNotifyExpired(res)){
      edgeNotifyDrop(key);
      edgeNotifyLost.push({send:send,who:who,key:key});
      edgeNotifyBar('влез отново');
    }
    return res;
  });
}
function edgeNotifyWho(){ return String((currentUser&&currentUser.email)||'').toLowerCase(); }
/* При вход: чуждите известия не се пращат с пропуска на новия човек. */
function edgeNotifyForUser(){
  edgeNotifyLost=edgeNotifyLost.filter(function(x){ return x.who===edgeNotifyWho(); });
  if(!edgeNotifyLost.length) edgeNotifyBarRemove();
}
function edgeNotifyBar(why){
  edgeNotifyBarRemove();
  var box=document.createElement('div');
  box.id='edge-notify-lost'; box.className='no-print';
  box.style.cssText='position:fixed;right:20px;bottom:64px;z-index:99999;background:#dc2626;color:#fff;border-radius:10px;padding:10px 14px;font-size:13px;font-weight:600;max-width:340px;box-shadow:0 6px 20px rgba(0,0,0,.3);';
  box.innerHTML='<div>Известието НЕ е изпратено — '+esc(why)+'</div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">'+
    (edgeNotifyLost.length?'<button id="edge-notify-retry" onclick="edgeNotifyRetry()" style="border:none;background:#fff;color:#dc2626;border-radius:7px;padding:5px 12px;font-weight:700;cursor:pointer;">Изпрати пак</button>':'')+
    '<button id="edge-notify-close" title="Затвори" onclick="edgeNotifyClear()" style="border:1px solid #fff;background:none;color:#fff;border-radius:7px;padding:5px 10px;cursor:pointer;">✕</button></div>';
  document.body.appendChild(box);
}
function edgeNotifyBarRemove(){ var b=document.getElementById('edge-notify-lost'); if(b&&b.parentNode) b.parentNode.removeChild(b); }
function edgeNotifyClear(){ edgeNotifyLost=[]; edgeNotifyBarRemove(); }
function edgeNotifyRetry(){
  if(edgeNotifyBusy||!edgeNotifyLost.length) return Promise.resolve(false);
  if(!currentUser){ toast('Първо влез в портала','#dc2626'); return Promise.resolve(false); }
  var list=edgeNotifyLost.slice(), btn=document.getElementById('edge-notify-retry');
  edgeNotifyBusy=true;
  if(btn){ btn.disabled=true; btn.textContent='⏳ Изпращане...'; }
  return Promise.all(list.map(function(x){
    return edgeWithReauth(x.send).catch(function(e){ return {ok:false,status:0,data:{message:String((e&&e.message)||e)}}; });
  })).then(function(rs){
    edgeNotifyBusy=false;
    var bad=rs.filter(function(r){ return !r||!r.ok; });
    edgeNotifyLost=edgeNotifyLost.filter(function(x){ var i=list.indexOf(x); return i<0||!rs[i]||!rs[i].ok; });
    if(!bad.length&&!edgeNotifyLost.length){ edgeNotifyBarRemove(); toast('✅ Известието е изпратено'); return true; }
    var other=bad.filter(function(r){ return !edgeNotifyExpired(r); })[0];
    edgeNotifyBar(other?String((other.data&&other.data.message)||('грешка '+(other.status||''))).slice(0,150):'влез отново');
    return false;
  });
}
/* ─── Звънецът и изтеклата сесия (31.12.2026) ────────────────────────────
   Фоновият звънец не отваря „Сесията изтече“ сам. При 401 session_expired
   (bellApiIds в notifications.js) излиза ЕДНА постоянна лента с „Влез“; маха се
   само след успешен вход — от нея или от друго място (kasaReauthSubmit) — и при
   изход. z-index е под модалите, за да не покрива бутоните им. */
function bellExpiredBar(){
  if(document.getElementById('bell-expired')) return;
  var box=document.createElement('div');
  box.id='bell-expired'; box.className='no-print';
  box.style.cssText='position:fixed;left:20px;bottom:20px;z-index:250;background:#dc2626;color:#fff;border-radius:10px;padding:10px 14px;font-size:13px;font-weight:600;max-width:340px;box-shadow:0 6px 20px rgba(0,0,0,.3);';
  box.innerHTML='<div>🔕 Сесията е изтекла — влез отново, за да получаваш известия за нови заявки</div>'+
    '<div style="text-align:right;margin-top:8px;"><button id="bell-expired-login" onclick="bellExpiredLogin()" style="border:none;background:#fff;color:#dc2626;border-radius:7px;padding:5px 12px;font-weight:700;cursor:pointer;">Влез →</button></div>';
  document.body.appendChild(box);
}
function bellExpiredBarRemove(){ var b=document.getElementById('bell-expired'); if(b&&b.parentNode) b.parentNode.removeChild(b); }
/* „Отказ“ → лентата остава. */
function bellExpiredLogin(){ if(currentUser) kasaReauth().catch(function(){}); }
/* ─── orders-api: четенето на Транспорт (Д1, етап 1а, 27.12.2026) ───────────
   transport_list (loadTransport) и transport_day (checkTransportConflict) през
   едж функцията orders-api с пропуска; обхватът се смята там — огледало на
   assignedStores(). Връща {ok, status, data}; 401 → повторен вход и пак.
   quiet=true → 401 се връща както е, БЕЗ модала — за фоновия звънец
   (checkNewOrders, 31.12.2026). */
function ordersApiCall(action,params,quiet){
  var send=function(){
    var body={action:action,session:currentSession};
    for(var k in (params||{})) if(Object.prototype.hasOwnProperty.call(params,k)) body[k]=params[k];
    return fetch(SB_URL+'/functions/v1/orders-api',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
      body:JSON.stringify(body)
    }).then(function(r){
      return r.json().catch(function(){return null;}).then(function(d){
        return {ok:r.ok&&!!d&&d.ok===true,status:r.status,data:d||{}};
      });
    }).catch(function(){
      return {ok:false,status:0,data:{reason:'network',message:'Няма връзка със сървъра.'}};
    });
  };
  return quiet?send():edgeWithReauth(send);
}
/* Редовете от orders-api: масив (.partial при непълно четене). Пълен провал →
   празен масив с .failed = причината; извикващият я показва и НЕ минава тихо
   към стария път. Календар, История и формата за трансфер (29.12.2026). */
function ordersApiRows(action,params){
  return ordersApiCall(action,params).then(function(res){
    var d=res.data||{},rows=Array.isArray(d.rows)?d.rows:null;
    if(res.ok&&rows)return rows;
    try{console.error('orders-api '+action+' → '+(res.status||'мрежов срив')+': '+(d.message||''));}catch(e){}
    if(d.partial&&rows&&rows.length){rows.partial=true;return rows;}
    rows=[];rows.failed=String(d.message||('Грешка '+(res.status||''))).replace(/\.$/,'');
    return rows;
  });
}
/* Обещание true/false: чете ли този потребител през orders-api. Ключът в
   app_settings: orders_api_transport (без аргумент — таб Транспорт),
   ORDERS_API_VIEWS (Календар, История, формата за трансфер — 29.12.2026) или
   ORDERS_API_BELL (звънецът — 31.12.2026).
   'on' → всички; имена на обекти със запетая → само неглобалните потребители
   на тези обекти; 'off', липсващ ключ или провалено четене → старият път.
   Стойността се пази до презареждане на страницата (провалът — не), а
   потребителят се гледа при всяко извикване. */
var ORDERS_API_VIEWS='orders_api_transport_views';
var ORDERS_API_BELL='orders_api_bell';
var ordersApiSettings={};
function ordersApiOn(key){
  key=key||'orders_api_transport';
  if(!ordersApiSettings[key]){
    ordersApiSettings[key]=sbGetOk('app_settings','key=eq.'+key+'&select=key,value').then(function(res){
      if(!res.ok){ ordersApiSettings[key]=null; return ''; }
      var row=res.rows.filter(function(r){return r&&r.key===key;})[0];
      return String((row&&row.value)||'').trim();
    });
  }
  return ordersApiSettings[key].then(function(val){
    if(!currentUser||!val||val==='off') return false;
    if(val==='on') return true;
    return !isGlobal()&&val.split(',').map(function(s){return s.trim();}).indexOf(currentUser.store_name)>=0;
  });
}
/* ─── notify-admin: таблиците „кой какво получава“ (27.11.2026) ─────────────
   report_recipients, notification_topics / matrix / overrides / schedules —
   публичният ключ НЯМА права върху тях. Четене и запис минават само през
   едж функцията notify-admin с пропуска (currentSession); ролята се проверява
   там (admin; schedules — и accounting). Не добавяй sbGet/sbPost към тях.
   Резултатите са с формата на sbGet / sbPost / sbPatch / sbDelete, за да
   работят sbErrMsg и извикващите както досега. 401 session_expired →
   модалът за повторен вход (kasaReauth) и една повторна заявка. */
function notifyAdminCall(body){
  var send=function(){
    var b={session:currentSession};
    for(var k in body) if(Object.prototype.hasOwnProperty.call(body,k)) b[k]=body[k];
    return fetch(SB_URL+'/functions/v1/notify-admin',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
      body:JSON.stringify(b)
    }).then(function(r){
      return r.json().catch(function(){return null;}).then(function(d){
        return {ok:r.ok&&!!d&&d.ok===true,status:r.status,data:d||{}};
      });
    }).catch(function(e){
      return {ok:false,status:0,data:{reason:'network',message:String((e&&e.message)||e)}};
    });
  };
  return send().then(function(res){
    if(res.status===401&&res.data&&res.data.reason==='session_expired'&&typeof kasaReauth==='function'){
      return kasaReauth().then(send,function(e){
        return {ok:false,status:401,data:{reason:'reauth_cancelled',message:(e&&e.message)||'Сесията е изтекла.'}};
      });
    }
    return res;
  });
}
function notifyAdminFail(fn,body,res){
  return sbWriteFail(fn,'notify-admin '+body.table+' ('+body.action+')',res.status,res.data);
}
/* Като sbGet: масив; провал → [] и червен тост (освен при silent).
   opts: {match:{кол:стойност|[...]}, message_prefix:'…'} */
function naList(table,opts,silent){
  var body={table:table,action:'list'};
  if(opts&&opts.match) body.match=opts.match;
  if(opts&&opts.message_prefix) body.message_prefix=opts.message_prefix;
  return notifyAdminCall(body).then(function(res){
    if(res.ok&&Array.isArray(res.data.rows)) return res.data.rows;
    var msg=(res.data&&res.data.message)||('HTTP '+(res.status||'—'));
    try{console.error('naList '+table+' → '+(res.status||'мрежов срив')+': '+msg);}catch(e){}
    if(!silent){ try{toast('Грешка при зареждане: '+msg,'#dc2626');}catch(e){} }
    return [];
  });
}
/* Като sbPost: {ok:true, rows} или {ok:false,status,error}. */
function naInsert(table,fields){
  var body={table:table,action:'insert',fields:fields};
  return notifyAdminCall(body).then(function(res){
    return res.ok?{ok:true,status:res.status,rows:res.data.rows||[]}:notifyAdminFail('naInsert',body,res);
  });
}
/* Като sbPatch / sbDelete: {ok:true, count} — count е броят засегнати редове. */
function naUpdate(table,match,fields){
  var body={table:table,action:'update',match:match,fields:fields};
  return notifyAdminCall(body).then(function(res){
    return res.ok?{ok:true,status:res.status,count:res.data.count}:notifyAdminFail('naUpdate',body,res);
  });
}
function naDelete(table,match){
  var body={table:table,action:'delete',match:match};
  return notifyAdminCall(body).then(function(res){
    return res.ok?{ok:true,status:res.status,count:res.data.count}:notifyAdminFail('naDelete',body,res);
  });
}
/* ─── spravochnici-api: записите в справочниците (етап С1, 09.12.2026) ──────
   order_restrictions, bulletin_promotions и петте warranty_* се ПИШАТ само
   през едж функцията spravochnici-api с пропуска (currentSession); ролята
   се проверява там. Четенето остава с публичния ключ (sbGet). Не добавяй
   sbPost/sbPatch/sbDelete към тези 7 таблици — заковано в
   tests/spravochnici-s1.test.js.
   Връща {ok, status, data}. 401 session_expired → модалът за повторен вход
   (kasaReauth) и една повторна заявка. Двоен клик: докато заявка със същия
   ключ (действие + id) тече, второто извикване връща {busy:true} без заявка. */
var sprApiPending={};
function spravochniciApi(action,params){
  params=params||{};
  var key=action+'|'+(params.id!=null?params.id:(params.kind||''))+'|'+(params.brand_id!=null?params.brand_id:'');
  if(sprApiPending[key]) return Promise.resolve({ok:false,busy:true,status:0,data:{}});
  sprApiPending[key]=true;
  var send=function(){
    var b={action:action,session:currentSession};
    for(var k in params) if(Object.prototype.hasOwnProperty.call(params,k)) b[k]=params[k];
    return fetch(SB_URL+'/functions/v1/spravochnici-api',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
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
    delete sprApiPending[key];
    if(!res.ok){ try{console.error('spravochnici-api '+action+' → '+(res.status||'мрежов срив')+': '+((res.data&&res.data.message)||''));}catch(e){} }
    return res;
  });
}
/* Текстът към човека при провал: досегашният текст на екрана + причината от
   сървъра (отказ на права, изтекла сесия, мрежа), ако я има и е различна. */
function sprErrText(base,res){
  var m=res&&res.data&&res.data.message;
  return m&&m!==base?base+': '+m:base;
}
function kasaApiError(status,reason,message){
  var e=new Error(message||('Грешка '+(status||'')));
  e.kasaApi=true; e.status=status||0; e.reason=reason||'';
  return e;
}
/* Обещание с данните (тялото на отговора) или ГРЕШКА — никога празен резултат
   на мястото на провал. 401 session_expired → модалът за повторен вход;
   успех → същата заявка още веднъж (само веднъж); отказ → грешка. */
function kasaApi(action,params){
  return kasaApiCall(action,params).then(function(res){
    if(res.status===401&&res.data&&res.data.reason==='session_expired'){
      return kasaReauth().then(function(){ return kasaApiCall(action,params); });
    }
    return res;
  }).then(function(res){
    if(res.ok) return res.data;
    var d=res.data||{};
    throw kasaApiError(res.status,d.reason,d.message);
  });
}

/* ─── Повторен вход в модал (решение 11) ────────────────────────────────
   Сменя САМО currentSession: без startApp() и без пререндер, затова
   въведеното в отворена форма остава. Имейлът е на текущия потребител и не
   се сменя; върне ли auth-login друг потребител — пълен изход. Няколко
   едновременни 401 чакат ЕДИН модал. */
var kasaReauthPending=null, kasaReauthDone=null;
function kasaReauth(){
  if(kasaReauthPending) return kasaReauthPending;
  kasaReauthPending=new Promise(function(resolve,reject){ kasaReauthDone={resolve:resolve,reject:reject}; });
  var box=document.createElement('div');
  box.id='kasa-reauth';
  box.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(15,23,42,.55);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;';
  box.innerHTML='<div style="background:#fff;border-radius:10px;padding:20px;max-width:360px;width:100%;box-shadow:0 10px 30px rgba(0,0,0,.25);">'+
    '<div style="font-size:15px;font-weight:700;margin-bottom:6px;">🔒 Сесията изтече</div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">Въведи паролата си, за да продължиш. Отвореното на екрана остава.</div>'+
    '<input id="kasa-reauth-email" type="email" readonly value="'+escAttr((currentUser&&currentUser.email)||'')+'" style="width:100%;box-sizing:border-box;border:1.5px solid #e2e8f0;border-radius:7px;padding:8px;margin-bottom:8px;background:#f1f5f9;color:#475569;font-family:inherit;">'+
    '<input id="kasa-reauth-pass" type="password" autocomplete="current-password" placeholder="Парола" onkeydown="if(event.key===\'Enter\')kasaReauthSubmit()" style="width:100%;box-sizing:border-box;border:1.5px solid #e2e8f0;border-radius:7px;padding:8px;margin-bottom:8px;font-family:inherit;">'+
    '<div id="kasa-reauth-err" style="display:none;color:#dc2626;font-size:12px;margin-bottom:8px;"></div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;">'+
      '<button id="kasa-reauth-cancel" onclick="kasaReauthCancel()" style="border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:7px;padding:7px 14px;cursor:pointer;">Отказ</button>'+
      '<button id="kasa-reauth-ok" onclick="kasaReauthSubmit()" style="border:none;background:#2563eb;color:#fff;border-radius:7px;padding:7px 14px;font-weight:600;cursor:pointer;">Влез →</button>'+
    '</div></div>';
  document.body.appendChild(box);
  try{ document.getElementById('kasa-reauth-pass').focus(); }catch(e){}
  return kasaReauthPending;
}
function kasaReauthFinish(err){
  /* Паролата живее само в полето и в тялото към auth-login — нулира се изрично
     и при успех, и при отказ, преди модалът да се махне. */
  var passEl=document.getElementById('kasa-reauth-pass');
  if(passEl) passEl.value='';
  var box=document.getElementById('kasa-reauth');
  if(box&&box.parentNode) box.parentNode.removeChild(box);
  var d=kasaReauthDone;
  kasaReauthPending=null; kasaReauthDone=null;
  if(!d) return;
  if(err) d.reject(err); else d.resolve();
}
function kasaReauthCancel(){
  kasaReauthFinish(kasaApiError(401,'reauth_cancelled','Сесията е изтекла и входът е отказан — данните не са заредени.'));
}
function kasaReauthSubmit(){
  var passEl=document.getElementById('kasa-reauth-pass');
  var errEl=document.getElementById('kasa-reauth-err');
  var okBtn=document.getElementById('kasa-reauth-ok');
  if(!passEl||!currentUser) return;
  var showErr=function(m){ if(errEl){ errEl.textContent=m; errEl.style.display='block'; } if(okBtn) okBtn.disabled=false; };
  var pass=passEl.value;
  if(!pass){ showErr('Въведи паролата.'); return; }
  if(okBtn) okBtn.disabled=true;
  var email=String(currentUser.email||'').toLowerCase();
  fetch(SB_URL+'/functions/v1/auth-login',{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
    body:JSON.stringify({email:email,password:pass})
  }).then(function(r){
    return r.json().catch(function(){return{};});
  }).then(function(d){
    d=d||{};
    if(!d.ok||!d.session){
      logAudit('login_failed',{email:email,success:false,details:{reason:d.reason||'unknown',reauth:'kasa-api'}});
      showErr(d.message||'Грешка при вход.');
      passEl.value='';
      return;
    }
    var u=d.user||{};
    if(String(u.email||'').toLowerCase()!==email||(currentUser.id&&u.id&&u.id!==currentUser.id)){
      /* Друг потребител → не се смесват данни на двама: пълен изход. */
      kasaReauthFinish(kasaApiError(401,'reauth_other_user','Входът е с друг потребител — излизане.'));
      doLogout();
      return;
    }
    currentSession=d.session;
    bellExpiredBarRemove();
    portalSessionSave();
    logAudit('login_success',{details:{reauth:'kasa-api',portal_version:portalVersionLoaded}});
    kasaReauthFinish(null);
  }).catch(function(){
    showErr('Грешка при връзка. Опитай отново.');
  });
}

/* UTILS */
function esc(s){return s?String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'):'—';}
/* esc() покрива & < > — достатъчно за ТЕКСТ между тагове, но НЕ за стойност
   на атрибут: кавичка вътре в src="…" затваря атрибута и всичко след нея
   се чете като markup. За стойности, които влизат в кавички (URL-и, имена
   на файлове), се ползва това. */
function escAttr(s){return esc(s).replace(/"/g,'&quot;');}
/* За value="" на input/textarea полета - празно поле трябва да е ИСТИНСКИ празно, не тире (esc() връща тире за показване на данни, тук е грешно) */
function escVal(s){return s?esc(s):'';}
/* За value="…" и съдържание на <textarea> в поле за РЕДАКЦИЯ. esc() връща „—"
   за празно, тоест esc() / escAttr() в такова поле го предпопълваха с тире —
   човекът пишеше след него и тирето влизаше в базата (1160 касиери „—Име"
   към 15.10.2026). escVal() по-горе пък дава '' и за числото 0 и не ескейпва
   кавички. Тук: null / undefined / '' → '', иначе escAttr(String(x)) — 0 остава
   „0", кавичките са &quot;. escVal() остава непроменен (155 извиквания). */
function escAttrVal(x){return x===null||x===undefined||x===''?'':escAttr(String(x));}
/* Местна календарна дата 'YYYY-MM-DD' — без параметър = сега.
   НЕ toISOString(): той връща UTC, а България е UTC+2/+3, тоест между 00:00 и
   03:00 местно време (зимно до 02:00) UTC още е вчера. Порталът мисли в местни
   дни — касови отчети, палети, заявки, ограничения, срокове — затова всички
   дати „за днес/вчера" минават оттук. Изключение е сравнение с поле, което
   САМО е UTC срез (email.js срещу reminder_sent_at): там UTC е вярното. */
function localDateISO(d){
  d=d||new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
/* До 13.09.2026 беше new Date().toISOString().slice(0,10), тоест UTC — рано
   сутрин българско време връщаше вчерашна дата. Заковано в tests/local-date.test.js. */
function today(){return localDateISO();}
/* ═══ РАБОТНИ ДНИ В БЪЛГАРИЯ ═══════════════════════════════════════════════
   Срокът по подразбиране на клиентските заявки е 10 РАБОТНИ дни. Почивните
   дни се смятат алгоритмично (без списък по години): фиксираните празници +
   православният Великден (Разпети петък до Великден понеделник).
   Чл.154 ал.2 КТ: фиксиран празник в събота/неделя пренася почивния ден на
   следващия работен ден (за 24–26.12 — толкова дни, колкото падат в уикенд).
   Великденските дни не се пренасят. Извънредни почивни дни, обявени от МС, НЕ
   се покриват. Местни дати (new Date(y,m,d)), не UTC — като localDateISO(). */
var CO_DEFAULT_WORKDAYS=10;
var _bgHolidayCache={};
function bgOrthodoxEaster(year){
  /* Meeus Julian алгоритъм + 13 дни към григориански (валидно 1900–2099) */
  var a=year%4,b=year%7,c=year%19,d=(19*c+15)%30,e=(2*a+4*b-d+34)%7;
  var m=Math.floor((d+e+114)/31),day=((d+e+114)%31)+1;
  return new Date(year,m-1,day+13);
}
function bgHolidaysForYear(year){
  if(_bgHolidayCache[year])return _bgHolidayCache[year];
  var set={};
  var isWeekend=function(dt){var w=dt.getDay();return w===0||w===6;};
  var fixed=[[0,1],[2,3],[4,1],[4,6],[4,24],[8,6],[8,22],[11,24],[11,25],[11,26]];
  var e=bgOrthodoxEaster(year);
  [-2,-1,0,1].forEach(function(off){set[localDateISO(new Date(year,e.getMonth(),e.getDate()+off))]=true;});
  fixed.forEach(function(f){set[localDateISO(new Date(year,f[0],f[1]))]=true;});
  fixed.forEach(function(f){
    if(!isWeekend(new Date(year,f[0],f[1])))return;
    var n=new Date(year,f[0],f[1]+1);
    while(isWeekend(n)||set[localDateISO(n)])n=new Date(n.getFullYear(),n.getMonth(),n.getDate()+1);
    set[localDateISO(n)]=true;
  });
  _bgHolidayCache[year]=set;
  return set;
}
function isBgWorkday(iso){
  var dt=new Date(iso+'T00:00:00');
  var w=dt.getDay();
  if(w===0||w===6)return false;
  return !bgHolidaysForYear(dt.getFullYear())[iso];
}
function addBgWorkdays(iso,n){
  var dt=new Date(iso+'T00:00:00');
  while(n>0){
    dt=new Date(dt.getFullYear(),dt.getMonth(),dt.getDate()+1);
    if(isBgWorkday(localDateISO(dt)))n--;
  }
  return localDateISO(dt);
}
/* РАБОТНИ дни между две полунощни дати: броят дни d с from < d <= refD, за
   които isBgWorkday() — без събота, неделя и официалните празници
   (bgHolidaysForYear). Отрицателен или нулев интервал → 0. Итерира по
   календарни дати (new Date(y,m,d+1)), не по 86400000 мс, затова смяната на
   часовото време не мести броя. Примери: срок петък → понеделник = 1 (само
   понеделникът); срок вчера (работен) = 1; срок днес = 0; срок събота,
   опорен ден понеделник = 1.
   ЕДНО копие за клиента (18.10.2026): lateBadge(), calcElapsed() в
   client-orders.js и отчетите в report.js (reportWorkdaysBetween я вика).
   send-scheduled-report носи свое копие под името reportWorkdaysBetween —
   tests/report-edge-sync.test.js ги сверява. */
function workdaysBetween(fromD, refD){
  var n = 0;
  var d = new Date(fromD.getFullYear(), fromD.getMonth(), fromD.getDate());
  while (true) {
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    if (d > refD) break;
    if (isBgWorkday(localDateISO(d))) n++;
  }
  return n;
}
/* ═══ ОТКОГА ВАЖИ АВТОМАТИЧНОТО ОТМЯТАНЕ ═══════════════════════════════════
   Задача, която минава от РЪЧНА на автоматична отметка, не може да го направи
   в мига на деплоя: порталът заключва квадратчето, а функцията в базата има
   свой гейт по дата. Разминат ли се двете, остава ден, в който задачата не е
   нито ръчна, нито автоматична — никой не може да я отметне.
   Затова датата живее ТУК, в ЕДИН източник, и през нея минават и регистърът в
   Бюлетина (bulAutoModuleOf), и старият път в модула (sdMarkDiffTask).
   Същата дата стои в stock_diff_sync_completions (v_start) и се сверява от
   tests/stock-diff-auto-complete.test.js — разминат ли се, тестът пада.
   Алтернативата (деплой на портала точно в петък вечер) зависи от човек на
   машина в точен час и не е проверима предварително. Тази е.
   Модул, който го няма тук, е автоматичен ОТ ВИНАГИ — такива са оборотът,
   „Стока на път" и „За връщане" (тя си носи своя гейт в SR_AUTO_START, защото
   там въпросът е от коя СЕДМИЦА, не от кой ден). */
var AUTO_COMPLETE_FROM = {
  'stock-diff': '2026-10-12',  /* понеделник; решение на Тенчо, 04.10.2026 */
  /* „Зареждане": същата дата като v_start в supply_sync_completions (05.10.2026).
     05.10 вече има ръчни отметки; първият чист ден е 12.10. */
  'supply':     '2026-10-12',
  /* „Палети": същата дата като v_start в pallets_sync_completions
     (pallets-auto-schema.sql, 02.11.2026). */
  'pallets':    '2026-11-02'
};
function autoCompleteActive(linkedModule, todayISO){
  var from = AUTO_COMPLETE_FROM[linkedModule];
  if(!from) return true;
  return (todayISO || today()) >= from;
}
/* Чака ли РЕДЪТ от междускладова разлика действие на ОБЕКТА — правилото, по
   което се ОЦЕНЯВА обектът. Огледало на SQL stock_diff_store_done, клон 1
   (миграция 20261014111456, 14.10.2026): само „връщане" без отговор на
   обекта, неприключен ред, категорията не е wrong_barcode / similar_item.
   'sent' / 'sent_sap' не са ход на обекта — стоката е на път; двете
   категории чакат ЦО (ZPACK/баркод). Сменя ли се едното, сменя се и другото.
   Бланката (непрегледана, interstore) и размените се проверяват от
   извикващия — тук е само редът.
   Ползват я: надписът „⏳ N реда чакат отговор" в Бюлетина и колоната
   „чака обекта" в „Необработени разлики над N дни" (report.js + копие в
   send-scheduled-report); от 04.11.2026 и балончето на таба Разлики за
   ОБЕКТ (sdUnreviewedCountFor — решение на Тенчо: стока на път не е ход),
   и статус-филтърът „📝 Чакат моя отговор" (sdMyWaitingLines). Решението от
   14–15.10 („там 'sent' остава", sdLineWaitsStore) е ОТМЕНЕНО от Тенчо на
   04.11.2026, а sdLineWaitsStore е махната. Стоката на път се показва само
   като подсказка: банерът „🚚 … на път към вас" и маркировката в картата
   (sdStoreHints().onway), не като чакащ ред. */
function diffLineWaitsStore(l){
  if(!l) return false;
  if(String(l.status||'')==='received') return false;
  if(l.store_response) return false;
  /* 'send_back' (02.12.2026) — обектът изписва към склада по документ. */
  var w=String(l.warehouse_response||'');
  if(w!=='return' && w!=='send_back') return false;
  var c=String(l.difference_category||'');
  return c!=='wrong_barcode' && c!=='similar_item';
}
function fmtDate(d){if(!d||d==='—')return'—';var p=String(d).split('-');return p.length===3?p[2]+'.'+p[1]+'.'+p[0]:d;}
function v(id){var el=document.getElementById(id);return el?(el.value||'').trim():'';}
function closeModal(id){var el=document.getElementById(id);if(el){el.classList.remove('open');el.removeAttribute('data-portal-dirty');}}
/* UUID v4 — нужен е, за да свържем клиентска заявка и транспортна заявка ЕДНА С ДРУГА
   в момента на записа. sbPost() не връща създадения ред (Prefer: return=minimal),
   затова генерираме id-то от клиента и го подаваме и на двата INSERT-а. */
function uuid4(){
  if(window.crypto&&crypto.randomUUID)return crypto.randomUUID();
  if(window.crypto&&crypto.getRandomValues){
    var b=new Uint8Array(16);crypto.getRandomValues(b);
    b[6]=(b[6]&0x0f)|0x40;b[8]=(b[8]&0x3f)|0x80;
    var h=[];for(var i=0;i<16;i++)h.push(('0'+b[i].toString(16)).slice(-2));
    return h.slice(0,4).join('')+'-'+h.slice(4,6).join('')+'-'+h.slice(6,8).join('')+'-'+h.slice(8,10).join('')+'-'+h.slice(10,16).join('');
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){
    var r=Math.random()*16|0,vv=c==='x'?r:(r&0x3|0x8);return vv.toString(16);
  });
}
function toast(msg,col){var t=document.getElementById('toast');t.textContent=msg;t.style.background=col||'#16a34a';t.classList.add('show');setTimeout(function(){t.classList.remove('show');},2500);}

var TODAY=new Date();TODAY.setHours(0,0,0,0);
/* TODAY се задаваше само веднъж при зареждане на страницата — ако табът остане отворен
   през полунощ, статусите (Просрочена/Днес/Утре) и "Изминало" броячите изоставаха с 1 ден.
   Опресняваме периодично + при връщане на фокус в таба. */
function refreshToday(){ TODAY=new Date(); TODAY.setHours(0,0,0,0); }
setInterval(refreshToday, 5*60*1000); /* на всеки 5 минути */
document.addEventListener('visibilitychange', function(){ if(!document.hidden) refreshToday(); });
function calcStatus(delivery,status){
  if(['done','refused','postponed','approved','arrived','sent','processed'].indexOf(status)>=0)return status;
  if(!delivery)return'pending';
  var d=new Date(delivery);d.setHours(0,0,0,0);
  var diff=Math.round((d-TODAY)/86400000);
  if(diff<0)return'overdue';if(diff===0)return'today';if(diff===1)return'tomorrow';return'pending';
}
function statusBadge(s){
  var m={overdue:{l:'🔴 Просрочена',bg:'#fee2e2',c:'#991b1b'},today:{l:'🔵 Днес',bg:'#dbeafe',c:'#1e3a5f'},
    tomorrow:{l:'🟡 Утре',bg:'#fef3c7',c:'#92400e'},pending:{l:'⏳ Изчаква',bg:'#f3f4f6',c:'#374151'},
    approved:{l:'✓ Одобрена',bg:'#dbeafe',c:'#1e3a5f'},
    /* Централен офис е обработил заявката и я е пуснал към доставчика.
       НЕ е същото като "Изпратена" — там стоката вече пътува към магазина. */
    processed:{l:'✅ Обработена от ЦО',bg:'#ecfdf5',c:'#047857'},
    sent:{l:'📤 Изпратена',bg:'#ede9fe',c:'#5b21b6'},
    arrived:{l:'📦 Пристигнала в магазина',bg:'#e0f2fe',c:'#0369a1'},
    /* Транспорт, създаден от клиентска заявка, чиято стока още не е пристигнала —
       НЕ трябва да се брои за просрочен, защото срокът се води по клиентската заявка. */
    awaiting:{l:'⏳ Чака стока',bg:'#fef9c3',c:'#854d0e'},
    done:{l:'✅ Изпълнена',bg:'#dcfce7',c:'#14532d'},refused:{l:'✕ Отказана',bg:'#fee2e2',c:'#991b1b'},
    postponed:{l:'⏱ Отложена',bg:'#f3e8ff',c:'#4c1d95'}};
  var x=m[s]||m.pending;
  return '<span style="font-size:11px;font-weight:600;padding:2px 9px;border-radius:20px;display:inline-flex;align-items:center;background:'+x.bg+';color:'+x.c+'">'+x.l+'</span>';
}
/* Само текстът на статуса, без стилове — за печат и износ, където досега
   излизаше суровата английска стойност ("pending", "processed"). */
function statusLabel(s){
  var m={overdue:'Просрочена',today:'Доставка днес',tomorrow:'Доставка утре',pending:'Изчаква',
    approved:'Одобрена',processed:'Обработена от ЦО',sent:'Изпратена',
    arrived:'Пристигнала в магазина',awaiting:'Чака стока',
    done:'Изпълнена',refused:'Отказана',postponed:'Отложена'};
  return m[s]||s||'';
}
/* Заявка, която Централен офис вече е обработил и която чака доставчика:
   докато очакваната дата не е минала, тя НЕ бива да ескалира като закъсняла —
   срокът се води по доставчика, не по датата на подаване. Щом очакваната дата
   мине, ескалацията се връща (тогава закъснението е реално). */
function coWaitingSupplier(o){
  if(!o||o.status!=='processed')return false;
  if(!o.co_eta)return false;
  var d=new Date(o.co_eta);d.setHours(0,0,0,0);
  return d>=TODAY;
}
/* "Закъсняла" е ПРИЗНАК на заявката, не статус — и затова стои отделно от
   calcStatus(). calcStatus() връща статуса непроменен за
   ['done','refused','postponed','approved','arrived','sent','processed'],
   тоест щом заявката веднъж тръгне, тя вече НИКОГА не може да стане
   'overdue'. Срокът към клиента обаче продължава да тече. Следствието се
   виждаше в интерфейса: чипът "Просрочени" връщаше празна таблица дори
   когато имаше заявки с изтекла дата на доставка.
   isLate() гледа само датата и изключенията; статусът остава какъвто е. */
function isLate(o){
  if(!o||!o.delivery)return false;
  /* Приключените и отложените нямат срок, който да тече. */
  if(['done','refused','postponed','arrived'].indexOf(o.status)>=0)return false;
  /* ЦО е обработил и доставчикът още е в срок — виж coWaitingSupplier(). */
  if(coWaitingSupplier(o))return false;
  /* Транспорт, чакащ стока по клиентска заявка: срокът се води по клиентската
     заявка, не по транспорта (същото правило като '_status===awaiting' в
     transport.js). Проверката за done/refused/postponed вече мина отгоре,
     затова тук е достатъчно голото условие. */
  if(o.awaiting_stock)return false;
  var dl=new Date(o.delivery);dl.setHours(0,0,0,0);
  return dl<TODAY;
}
/* Малък чип до статусния бадж. Не замества statusBadge() — двата стоят
   един до друг, защото носят различна информация: докъде е стигнала
   заявката и с колко е закъсняла.
   В РАБОТНИ дни от 18.10.2026 — като отчетите (reportLateDays): същото число
   в модула, в „Днес" и в писмото. Изтекъл срок е ПОНЕ 1 — срок петък,
   погледнат в събота, дава 0 работни дни и чипът иначе би изчезнал. */
function lateBadge(o){
  if(!isLate(o))return '';
  var dl=new Date(o.delivery);dl.setHours(0,0,0,0);
  var days=Math.max(1, workdaysBetween(dl, TODAY));
  return '<span style="font-size:11px;font-weight:600;padding:2px 9px;border-radius:20px;display:inline-flex;align-items:center;background:#fee2e2;color:#991b1b;margin-left:4px;">🔴 +'+days+(days===1?' раб. ден':' раб. дни')+'</span>';
}
/* Транспорт по клиентска заявка, чиято стока вече е пристигнала: статусът
   остава по дата (syncLinkedTransport() в client-orders.js нулира
   awaiting_stock), а този чип показва отстрани, че стоката е в магазина.
   client_order_id е задължителен: транспорт без клиентска заявка ВСЪЩНОСТ
   има awaiting_stock=false (15.10.2026: 63 активни такива). Строго ===false
   — липсваща колона (undefined) или null не значи „пристигнала“. */
function stockArrivedBadge(o){
  if(!o||!o.client_order_id||o.awaiting_stock!==false)return '';
  if(['done','refused','postponed'].indexOf(o.status)>=0)return '';
  return '<span style="font-size:10px;font-weight:600;padding:2px 8px;border-radius:20px;display:inline-flex;align-items:center;background:#dcfce7;color:#14532d;margin-left:4px;">📦 Стоката е в магазина</span>';
}
/* ===== МНОЖЕСТВО АРТИКУЛИ (items[]) - споделено между клиентски и транспортни заявки ===== */
function unitOptionsHtml(sel){
  /* ккт … m3 (06.11.2026) — стойностите от product_catalog.default_unit;
     без тях попълването от каталога (lookupCatalogBySap) оставяше „Бр.". */
  var opts=[['бр.','Бр.'],['кашон','Кашон'],['кв.м','Кв.м'],['л.м','Л.м'],['компл.','Компл.'],['пакет','Пакет'],['чифт','Чифт'],
    ['ккт','Ккт'],['бли','Бли'],['кг','Кг'],['кут','Кут'],['топ','Топ'],['рол','Рол'],['тон','Тон'],['m3','M3']];
  sel=sel||'бр.';
  var h='';
  for(var i=0;i<opts.length;i++)h+='<option value="'+opts[i][0]+'"'+(opts[i][0]===sel?' selected':'')+'>'+opts[i][1]+'</option>';
  return h;
}
function itemRowHtml(item){
  item=item||{};
  return '<div class="item-row" style="display:grid;grid-template-columns:100px 2fr 1fr 70px 90px 26px;gap:5px;margin-bottom:6px;align-items:center;">'+
    '<input class="fi item-sap" placeholder="SAP код" value="'+escVal(item.sap)+'" onblur="lookupCatalogBySap(this)">'+
    '<input class="fi item-product" placeholder="Продукт *" value="'+escVal(item.product)+'">'+
    '<input class="fi item-color" placeholder="Цвят/Модел" value="'+escVal(item.color)+'">'+
    '<input type="text" inputmode="decimal" class="fi item-qty" placeholder="Кол." value="'+esc(item.qty!=null?String(item.qty).replace('.',','):'1')+'">'+
    '<select class="fi item-unit">'+unitOptionsHtml(item.unit)+'</select>'+
    '<button type="button" onclick="removeItemRow(this)" title="Премахни артикула" style="border:none;background:#fee2e2;color:#991b1b;border-radius:5px;height:30px;cursor:pointer;font-size:13px;">✕</button>'+
  '</div>';
}
function renderItemRows(containerId,items){
  var el=document.getElementById(containerId);if(!el)return;
  if(!items||!items.length)items=[{}];
  var h='';for(var i=0;i<items.length;i++)h+=itemRowHtml(items[i]);
  el.innerHTML=h;
}
function addItemRow(containerId){
  var el=document.getElementById(containerId);if(!el)return;
  el.insertAdjacentHTML('beforeend',itemRowHtml({}));
}
function removeItemRow(btn){
  var row=btn.closest('.item-row');if(!row)return;
  var container=row.parentNode;
  if(container.querySelectorAll('.item-row').length<=1){toast('Трябва поне 1 артикул','#dc2626');return;}
  row.parentNode.removeChild(row);
}
function collectItems(containerId){
  var el=document.getElementById(containerId);if(!el)return[];
  var rows=el.querySelectorAll('.item-row');
  var items=[];
  rows.forEach(function(row){
    var product=row.querySelector('.item-product').value.trim();
    if(!product)return;
    items.push({
      product:product,
      color:row.querySelector('.item-color').value.trim(),
      sap:row.querySelector('.item-sap').value.trim(),
      qty:parseFloat(row.querySelector('.item-qty').value.replace(',','.'))||1,
      unit:row.querySelector('.item-unit').value||'бр.'
    });
  });
  return items;
}
/* За стари записи без items[] (преди миграцията) - fallback към единичните колони */
function resolveItems(o){
  if(o.items&&o.items.length)return o.items;
  return [{product:o.product,color:o.color,sap:o.sap,qty:o.qty,unit:o.unit}];
}
/* Артикулите за клетка в списък: първите max (по подразбиране 3) + колко
   остават за „+N още". Пълният списък е в детайла на заявката. */
function itemsForCell(o,max){
  var all=resolveItems(o);max=max||3;
  return {list:all.slice(0,max),more:all.length>max?all.length-max:0,total:all.length};
}
function itemsPrintLine(o){
  return resolveItems(o).map(function(it){
    return (it.sap?'<b style="font-family:monospace;font-size:11pt;">'+esc(it.sap)+'</b> - ':'')+esc(it.product||'')+(it.color?' ('+esc(it.color)+')':'')+' — '+esc(String(it.qty||1))+' '+esc(it.unit||'бр.');
  }).join('<br>');
}
function itemsPrintBlock(o){
  var items=resolveItems(o);
  var rows=items.map(function(it,i){
    return '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 9px;'+(i<items.length-1?'border-bottom:1px solid #eee;':'')+'">'+
      '<div><div style="font-size:12px;font-weight:700;">'+esc(it.product||'')+'</div>'+
      (it.color?'<div style="font-size:10px;color:#888;">'+esc(it.color)+'</div>':'')+
      (it.sap?'<div style="font-size:12px;font-weight:700;font-family:monospace;color:#111;">SAP: '+esc(it.sap)+'</div>':'')+'</div>'+
      '<div style="font-size:12px;font-weight:700;white-space:nowrap;">'+esc(String(it.qty||1))+' '+esc(it.unit||'бр.')+'</div>'+
    '</div>';
  }).join('');
  return '<div style="grid-column:1/-1;background:#f9f8f6;border-radius:5px;overflow:hidden;">'+
    '<div style="font-size:8px;font-weight:700;color:#bbb;text-transform:uppercase;letter-spacing:.5px;padding:7px 9px 0;">Артикули</div>'+rows+'</div>';
}

/* Право на корекция: за client_orders - само магазина-заявител (store_name) или admin/accounting;
   за transport_orders - само собствения магазин или глобална роля (admin/accounting/logistics). */
/* ── Списък на всички магазини/складове (кеширан) - за dropdown полета вместо свободен текст ── */
var allStoresCache=null;
/* Нулира ДВАТА кеша с обекти - извиква се от Администрация при промяна на
   магазин (добавяне/изтриване) И на потребител (създаване/редакция/изтриване),
   за да се вижда веднага навсякъде, без презареждане на страницата.
   Потребителите също са в списъка нарочно: reportableStoresCache се строи от
   users, затова първият акаунт за обект без такъв мени знаменателя на
   бройките в Бюлетина. Затова и името е "StoreCaches", не "StoresCache" —
   вторият кеш не идва от таблицата stores. */
function invalidateStoreCaches(){ allStoresCache=null; reportableStoresCache=null; }
function loadAllStores(){
  if(allStoresCache)return Promise.resolve(allStoresCache);
  return sbGet('stores','select=name&order=name').then(function(data){
    allStoresCache=Array.isArray(data)?data.map(function(s){return s.name;}):[];
    return allStoresCache;
  }).catch(function(){allStoresCache=[];return allStoresCache;});
}

/* ── Обектите, които РЕАЛНО могат да отметнат/подадат нещо (кеширан) ──
   Уникалните store_name от users, минус REPORT_EXCLUDED_STORES.
   НЕ таблицата stores: тя брои и обекти без нито един акаунт (Пазарджик,
   Сервиз Троян), тоест физически няма кой да отметне, и знаменателят никога
   не се затваря — задача, изпълнена от всичките 18 обекта, показваше 18/23.
   Този кеш НЕ замества allStoresCache и не го пипа: там пълните записи са
   правилни (падащите менюта за избор на магазин). Двата живеят паралелно.
   Същият списък се строеше inline на 6 места (report.js ×4, today.js,
   pallets.js) — тук е, за да не стане седмо. */
var reportableStoresCache=null;
function loadReportableStores(){
  if(reportableStoresCache)return Promise.resolve(reportableStoresCache);
  /* Първо ключът, после обектите: иначе първото зареждане филтрира с началната
     стойност и кешът остава с нея до края на сесията. */
  return loadReportExcludedStores().then(function(){
    return sbGet('users','select=store_name&order=store_name');
  }).then(function(data){
    var seen={};
    reportableStoresCache=Array.isArray(data)?data.filter(function(u){
      if(!isReportableStore(u.store_name)||seen[u.store_name])return false;
      seen[u.store_name]=1;return true;
    }).map(function(u){return u.store_name;}):[];
    return reportableStoresCache;
  }).catch(function(){reportableStoresCache=[];return reportableStoresCache;});
}
function fillStoreSelect(selectEl,selectedValue){
  if(!selectEl||!allStoresCache)return;
  var opts=allStoresCache.slice();
  if(selectedValue&&opts.indexOf(selectedValue)<0)opts.push(selectedValue); /* пази стара/невалидна стойност видима, не я трие тихо */
  selectEl.innerHTML=opts.map(function(name){
    return '<option'+(name===selectedValue?' selected':'')+'>'+esc(name)+'</option>';
  }).join('');
}

/* ── Списък на доставчици (от Контакти, категория "supplier") - за dropdown при посока "Доставчик" в разликите ── */
var allSuppliersCache=null;
/* Нулира кеша с доставчици - извиква се от Контакти при добавяне/редакция/
   изтриване на доставчик, за да се вижда веднага навсякъде, без презареждане
   на страницата (следващото отваряне на кой да е таб с падащо меню за
   доставчик ще дръпне свеж списък). */
function invalidateSuppliersCache(){ allSuppliersCache=null; }
function loadAllSuppliers(){
  if(allSuppliersCache)return Promise.resolve(allSuppliersCache);
  return fetch(API+'/contacts?type=eq.supplier&select=name&order=name',{headers:H}).then(function(res){
    if(!res.ok){
      return res.text().then(function(errText){
        console.error('contacts (supplier) GET грешка:',errText);
        allSuppliersCache=[];
        return allSuppliersCache;
      });
    }
    return res.json().then(function(data){
      allSuppliersCache=Array.isArray(data)?data.map(function(s){return s.name;}):[];
      if(!allSuppliersCache.length)console.log('Заявката към Контакти е успешна, но няма нито един контакт с категория "supplier".');
      return allSuppliersCache;
    });
  }).catch(function(err){console.error('contacts заявка неуспешна:',err);allSuppliersCache=[];return allSuppliersCache;});
}

/* ── Автоматично зареждане на наименование/мярка по SAP код от каталога (product_catalog) ──
   Работи и с редовете от Клиентски/Транспорт (.item-row) и с тези от Разлики (.diff-item-row) */
/* Бележка към реда за артикул. Елементът .di-lookup-hint го има само формата за
   разлики; в клиентски заявки/транспорт няма такъв и функцията мълчи, за да не
   им се променя видът. */
function setCatalogHint(row,kind,html){
  var el=row.querySelector('.di-lookup-hint');
  if(!el)return;
  if(!html){el.innerHTML='';return;}
  var c=kind==='warn'
    ? {bg:'#fffbeb',br:'#fde68a',fg:'#92400e'}
    : {bg:'#eff6ff',br:'#bfdbfe',fg:'#1e40af'};
  el.innerHTML='<div style="background:'+c.bg+';border:1px solid '+c.br+';border-radius:5px;padding:5px 8px;font-size:11px;color:'+c.fg+';margin:-2px 0 6px;">'+html+'</div>';
}

/* Търси артикул в каталога по въведеното в полето SAP.
   Работи и с редовете от Клиентски/Транспорт (.item-row), и с тези от Разлики
   (.diff-item-row).

   При нов артикул магазините често пишат БАРКОДА в полето SAP, затова при
   несполука по sap_code се пробва и ean_code. Ако артикулът се намери по
   баркод, полето се заменя с истинския sap_code - иначе в material_code влиза
   баркод за артикул, който има валиден SAP.

   ean_code НЕ е уникален (около 105 дублирани стойности при 89 588 попълнени),
   затова при повече от един РАЗЛИЧЕН sap_code не се гадае: полето остава както
   е въведено и потребителят получава бележка с намерените кодове. Мълчаливо
   попълване с грешен артикул е по-скъпо от едно ръчно въвеждане. */
function lookupCatalogBySap(inputEl){
  var code=inputEl.value.trim();
  if(!code)return;
  var row=inputEl.closest('.item-row')||inputEl.closest('.diff-item-row');
  if(!row)return;
  var nameEl=row.querySelector('.item-product')||row.querySelector('.di-name');
  var unitEl=row.querySelector('.item-unit')||row.querySelector('.di-unit');

  /* Никога не презаписва вече въведено от потребителя име. */
  function fill(item){
    if(nameEl && !nameEl.value.trim() && item.product_name) nameEl.value=item.product_name;
    if(unitEl && item.default_unit){
      var opts=[].map.call(unitEl.options,function(o){return o.value;});
      if(opts.indexOf(item.default_unit)>=0) unitEl.value=item.default_unit;
    }
  }
  function askManual(msg){
    setCatalogHint(row,'warn',msg);
    if(nameEl && !nameEl.value.trim() && row.querySelector('.di-lookup-hint')) nameEl.focus();
  }
  /* null = заявката се провали (вече логната); масив = резултат */
  function catalogGet(q){
    return fetch(API+'/product_catalog?'+q,{headers:H}).then(function(res){
      if(!res.ok){
        return res.text().then(function(t){
          console.error('product_catalog GET грешка ('+q+'):',t);
          return null;
        });
      }
      return res.json().then(function(d){return Array.isArray(d)?d:[];});
    });
  }

  return catalogGet('sap_code=eq.'+encodeURIComponent(code)+'&limit=1').then(function(bySap){
    if(bySap===null)return;
    if(bySap.length){ setCatalogHint(row,'',''); fill(bySap[0]); return; }
    /* Не е SAP код - пробваме баркод. limit=5 стига, за да различим
       "един артикул, дублиран ред" от "две различни стоки с един баркод". */
    return catalogGet('ean_code=eq.'+encodeURIComponent(code)+'&limit=5').then(function(byEan){
      if(byEan===null)return;
      if(!byEan.length){
        askManual('❗ Артикулът не е в каталога - нито по SAP, нито по баркод. Впиши наименованието ръчно; кодът остава както си го въвел.');
        return;
      }
      var codes=[],i;
      for(i=0;i<byEan.length;i++){
        if(byEan[i].sap_code && codes.indexOf(byEan[i].sap_code)<0) codes.push(byEan[i].sap_code);
      }
      if(codes.length>1){
        askManual('⚠️ Баркод '+esc(code)+' сочи към '+codes.length+' различни артикула (SAP '+esc(codes.join(', '))+'). Въведи верния SAP код и наименованието ръчно.');
        return;
      }
      fill(byEan[0]);
      if(codes.length===1){
        inputEl.value=codes[0];
        setCatalogHint(row,'info','ℹ️ Разпознат по баркод '+esc(code)+' - SAP кодът е попълнен автоматично: <b>'+esc(codes[0])+'</b>');
      } else {
        /* намерен по баркод, но без sap_code в каталога - кодът остава баркод */
        askManual('ℹ️ Артикулът е намерен по баркод, но няма SAP код в каталога. Провери кода, преди да подадеш.');
      }
    });
  }).catch(function(err){console.error('product_catalog заявка неуспешна:',err);});
}

/* ── Ограничение на клиентски заявки към складове/ЦО за определен период (Администрация) ── */
function loadOrderRestrictions(){
  return sbGet('order_restrictions','active=eq.true').then(function(data){
    orderRestrictions=Array.isArray(data)?data:[];
  }).catch(function(){orderRestrictions=[];});
}
/* Връща обекта на ограничението, ако fulfillerName е забранен ДНЕС, иначе null */
function checkFulfillerRestriction(fulfillerName){
  if(!fulfillerName||!orderRestrictions.length)return null;
  var todayStr=today();
  var hit=orderRestrictions.find(function(r){
    var stores=Array.isArray(r.restricted_stores)?r.restricted_stores:[];
    if(stores.indexOf(fulfillerName)<0)return false;
    if(r.start_date&&todayStr<r.start_date)return false;
    if(r.end_date&&todayStr>r.end_date)return false;
    return true;
  });
  return hit||null;
}

function canCorrectRecord(rec,table){
  if(!rec||!currentUser)return false;
  if(table==='client_orders'){
    var isAdmin=['admin','accounting'].indexOf(currentUser.role)>=0;
    return isAdmin||rec.store_name===currentUser.store_name;
  }
  if(table==='transport_orders')return isGlobal()||rec.store_name===currentUser.store_name;
  return false;
}
function actionBtns(id,table,status,storeName){
  var done=status==='done'||status==='refused';
  var h='<div style="display:flex;gap:4px;flex-wrap:wrap;">';
  if(!done)h+='<button onclick="openStatus(\''+id+'\',\''+table+'\')" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">Статус</button>';
  else h+='<button onclick="revertStatus(\''+id+'\',\''+table+'\')" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">↩ Върни</button>';
  if(done&&canCorrectRecord({store_name:storeName},table))h+='<button onclick="openCorrection(\''+id+'\',\''+table+'\')" style="border:1px solid #d97706;background:#fffbeb;color:#d97706;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✏️ Корекция</button>';
  if(table==='client_orders')h+='<button onclick="loadPrint(\''+id+'\')" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">🖨 Бланка</button>';
  if(table==='transport_orders')h+='<button onclick="loadTransportPrint(\''+id+'\')" style="border:1px solid #16a34a;background:#f0fdf4;color:#16a34a;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">🖨 Бланка</button>';
  return h+'</div>';
}
/* Влачене с мишка за хоризонтален скрол на таблица (Транспорт, Клиентски).
   САМО мишка — на телефон пръстът си скролира сам и не бива да се пипа.
   Движение до 5px е клик (детайлът на реда се отваря); над 5px е влачене и
   click-ът след него се спира в capture фазата, преди да стигне onclick-а
   на реда. Натиснат button/a/input/select не влачи, но движението пак се
   следи: пуснеш ли мишката върху друга клетка от реда, Chrome праща click
   на общия родител — реда — и детайлът би се отворил (измерено на живо).
   Затова и тогава click-ът се спира — освен ако е пуснат върху СЪЩИЯ
   контрол (ръката е трепнала при нормален клик по бутона).
   Закача се веднъж на елемент (el._dragScroll). */
function enableDragScroll(el){
  if(!el||el._dragScroll)return;
  el._dragScroll=true;
  var st=null,suppress=null;
  el.addEventListener('pointerdown',function(e){
    if(e.pointerType!=='mouse'||e.button!==0)return;
    var t=e.target;
    var ctl=(t&&t.closest)?t.closest('button,a,input,select,textarea,label'):null;
    st={x:e.clientX,left:el.scrollLeft,id:e.pointerId,moved:false,ctl:ctl};
  });
  el.addEventListener('pointermove',function(e){
    if(!st||e.pointerId!==st.id)return;
    var dx=e.clientX-st.x;
    if(!st.moved){
      if(Math.abs(dx)<=5)return;
      st.moved=true;
      if(!st.ctl){
        el.classList.add('dragging');
        try{el.setPointerCapture(e.pointerId);}catch(x){}
      }
    }
    if(st.ctl)return;
    el.scrollLeft=st.left-dx;
    e.preventDefault();
  });
  var end=function(){
    if(!st)return;
    if(st.moved){
      el.classList.remove('dragging');
      /* click-ът идва веднага след pointerup; ако не дойде, флагът пада
         в следващия таск, за да не изяде по-късен истински клик. */
      var mine=suppress={ctl:st.ctl};
      setTimeout(function(){if(suppress===mine)suppress=null;},0);
    }
    st=null;
  };
  el.addEventListener('pointerup',end);
  el.addEventListener('pointercancel',end);
  el.addEventListener('click',function(e){
    if(!suppress)return;
    var s=suppress;suppress=null;
    if(s.ctl&&s.ctl.contains(e.target))return;
    e.stopPropagation();
    e.preventDefault();
  },true);
}
function openStatus(id,table){
  statusTargetId=id;statusTargetTable=table;
  var list=table==='transport_orders'?transportOrders:clientOrders;
  var rec=list.find(function(o){return String(o.id)===String(id);});
  document.getElementById('status-info').textContent=rec?(rec.customer_name||rec.name||''):'';
  var corrBtn=document.getElementById('status-correct-btn');
  if(corrBtn)corrBtn.style.display=canCorrectRecord(rec,table)?'':'none';
  /* "Пристигнала в магазина" е специфичен за клиентски заявки - складът маркира
     физическото пристигане на стоката, преди тя да бъде предадена на клиента. */
  var sentBtn=document.getElementById('status-btn-sent');
  if(sentBtn)sentBtn.style.display=(table==='client_orders')?'':'none';
  var arrivedBtn=document.getElementById('status-btn-arrived');
  if(arrivedBtn)arrivedBtn.style.display=(table==='client_orders')?'':'none';
  /* "Обработена от ЦО" е стъпка на Централен офис — показва се само на хора от ЦО
     и само за заявки, които реално са насочени към ЦО. */
  var coBtn=document.getElementById('status-btn-processed');
  if(coBtn)coBtn.style.display=(table==='client_orders'&&rec&&isCentralOffice(rec.fulfiller)&&isCentralOfficeUser())?'':'none';
  document.getElementById('status-modal').classList.add('open');
}
function setStatus(status){
  if(!statusTargetId)return;
  var id=statusTargetId,table=statusTargetTable;
  var apply=function(){
    sbPatch(table,'id=eq.'+id,{status:status}).then(function(res){
      if(!res.ok){toast('Грешка','#dc2626');return;}
      if(table==='client_orders'&&typeof syncLinkedTransport==='function')syncLinkedTransport(id,status);
      closeModal('status-modal');toast('✓ Статусът е обновен');loadAll();
    });
  };
  /* Същата проверка като от бутона на реда: не затваряме една заявка от обща
     поръчка, без да предупредим за останалите. */
  if(status==='done'&&table==='client_orders'&&typeof coConfirmGroupDone==='function'){
    closeModal('status-modal');
    coConfirmGroupDone(id,apply);
    return;
  }
  apply();
}
function revertStatus(id,table){
  var list=table==='transport_orders'?transportOrders:clientOrders;
  var rec=list.find(function(o){return String(o.id)===String(id);});
  if(!rec)return;
  var target='pending';
  if(table==='client_orders'){
    /* "Обработена от ЦО" се връща директно в "Изчаква" — стъпката не е задължителна
       за всички заявки (само за тези към ЦО), затова "Изпратена" не се връща в нея. */
    var prevMap={done:'arrived',arrived:'sent',sent:'pending',processed:'pending'};
    target=prevMap[rec.status]||'pending';
  }
  var patch={status:target};
  /* При връщане от "Обработена от ЦО" изчистваме и данните от ЦО — иначе на
     заявка със статус "Изчаква" остава да виси стара очаквана дата и подвежда. */
  if(table==='client_orders'&&rec.status==='processed'){patch.co_eta=null;patch.co_note=null;}
  sbPatch(table,'id=eq.'+id,patch).then(function(){
    if(table==='client_orders'&&typeof syncLinkedTransport==='function')syncLinkedTransport(id,target);
    toast('↩ Върнато');loadAll();
  });
}

/* КОРЕКЦИЯ на съществуваща заявка (клиентска или транспортна).
   id/table по избор - ако липсват, ползва statusTargetId/statusTargetTable (извикано от status-modal). */
function openCorrection(id,table){
  id=id||statusTargetId;table=table||statusTargetTable;
  if(!id||!table)return;
  var list=table==='transport_orders'?transportOrders:clientOrders;
  var rec=list.find(function(o){return String(o.id)===String(id);});
  if(!rec){toast('Записът не е намерен','#dc2626');return;}
  if(!canCorrectRecord(rec,table)){toast('Нямаш права за корекция на тази заявка','#dc2626');return;}
  correctionTargetId=id;correctionTargetTable=table;
  document.getElementById('edt-date').value=rec.date||'';
  var edtDateEl=document.getElementById('edt-date');
  if(table==='client_orders')edtDateEl.max=corMaxDate(rec);else edtDateEl.removeAttribute('max');
  document.getElementById('edt-hour').value=rec.hour||'10:00';
  document.getElementById('edt-name').value=rec.customer_name||'';
  document.getElementById('edt-phone').value=rec.phone||'';
  renderItemRows('edt-items',resolveItems(rec));
  document.getElementById('edt-bon').value=rec.bon||'';
  document.getElementById('edt-delivery').value=rec.delivery||'';
  document.getElementById('edt-delivery').style.borderColor='';
  document.getElementById('edt-delivery-reason').value=table==='client_orders'?(rec.delivery_reason||''):'';
  document.getElementById('edt-agent').value=rec.agent||'';
  var isClient=table==='client_orders';
  document.getElementById('edt-note').value=(isClient?rec.note:rec.notes)||'';
  document.getElementById('edt-addr-wrap').style.display=isClient?'none':'';
  document.getElementById('edt-fromstore-wrap').style.display=isClient?'':'none';
  document.getElementById('edt-fulfiller-wrap').style.display=isClient?'':'none';
  if(isClient){
    loadAllStores().then(function(){
      fillStoreSelect(document.getElementById('edt-from-store'),rec.from_store||'');
      fillStoreSelect(document.getElementById('edt-fulfiller'),rec.fulfiller||'');
    });
  } else {
    document.getElementById('edt-addr').value=rec.address||'';
  }
  closeModal('status-modal');
  document.getElementById('correction-modal').classList.add('open');
  corDeliveryChanged();
}
/* Срок при корекция на КЛИЕНТСКА заявка: същото правило като при създаване —
   не по-рано от CO_DEFAULT_WORKDAYS работни дни от датата на заявката; промяна
   спрямо записаното изисква причина. transport_orders не се пипат. */
function corRec(){
  if(correctionTargetTable!=='client_orders')return null;
  return clientOrders.find(function(o){return String(o.id)===String(correctionTargetId);})||null;
}
/* Най-късната допустима дата на клиентска заявка при корекция: местната дата на
   създаването, не днес — иначе късна корекция би позволила преместване напред
   и скрито удължаване на автоматичния срок. Липсващ created_at → today(). */
function corMaxDate(rec){
  var c=rec&&rec.created_at?new Date(rec.created_at):null;
  return c&&!isNaN(c.getTime())?localDateISO(c):today();
}
function corAutoDelivery(){
  var d=v('edt-date');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d)){var r=corRec();d=r&&r.date?r.date:today();}
  return addBgWorkdays(d,CO_DEFAULT_WORKDAYS);
}
function corDeliveryChanged(){
  var el=document.getElementById('edt-delivery'),wrap=document.getElementById('edt-delivery-reason-wrap');
  if(!el||!wrap)return;
  var rec=corRec();
  if(!rec){wrap.style.display='none';el.removeAttribute('min');return;}
  el.min=corAutoDelivery();
  wrap.style.display=el.value!==(rec.delivery||'')?'':'none';
}
function submitCorrection(){
  if(!correctionTargetId||!correctionTargetTable)return;
  var name=v('edt-name'),phone=v('edt-phone');
  var items=collectItems('edt-items');
  if(!name||!phone){toast('Попълни задължителните полета *','#dc2626');return;}
  if(!items.length){toast('Добави поне един артикул с продукт','#dc2626');return;}
  var first=items[0];
  var patch={
    date:v('edt-date'),hour:v('edt-hour'),customer_name:name,phone:phone,
    product:first.product,color:first.color,sap:first.sap,qty:first.qty,unit:first.unit,
    items:items,
    bon:v('edt-bon'),
    agent:v('edt-agent'),delivery:v('edt-delivery')||null
  };
  if(correctionTargetTable==='client_orders'){
    var fulfillerVal=v('edt-fulfiller');
    var restriction=checkFulfillerRestriction(fulfillerVal);
    if(restriction){
      toast('🚫 '+fulfillerVal+' не приема заявки от '+fmtDate(restriction.start_date)+' до '+fmtDate(restriction.end_date)+(restriction.note?' — '+restriction.note:''),'#dc2626');
      return;
    }
    var rec=corRec();
    /* Дата след създаването — отказ. Непроменена дата се пропуска, за да не се
       блокира корекция на стар запис, който вече я има след създаването. */
    var corDateVal=v('edt-date'),corMax=corMaxDate(rec);
    /* Невалидна дата (година 72026, 2026-02-30, извън 2020–2100, празно) — отказ,
       същото правило като при нова заявка (coIsValidDate в client-orders.js,
       03.12.2026). Само за ПРОМЕНЕНА дата. Без него проверката долу се прескача,
       защото стои зад регекса. */
    if(rec&&corDateVal!==(rec.date||'')&&!coIsValidDate(corDateVal)){toast('Невалидна дата на заявката','#dc2626');return;}
    if(rec&&/^\d{4}-\d{2}-\d{2}$/.test(corDateVal)&&corDateVal>corMax&&corDateVal!==(rec.date||'')){toast('Датата на заявката не може да е след '+fmtDate(corMax)+' (датата на създаване)','#dc2626');return;}
    /* Сменена дата на заявката при непроменен срок: срокът трябва да отговаря на новия минимум.
       Нито датата, нито срокът сменени → минава както досега (стари заявки с кратък срок). */
    if(rec&&v('edt-delivery')===(rec.delivery||'')&&v('edt-date')!==(rec.date||'')&&v('edt-delivery')){
      var minDel=corAutoDelivery();
      if(v('edt-delivery')<minDel){toast('Срокът не може да е по-кратък от '+CO_DEFAULT_WORKDAYS+' работни дни ('+fmtDate(minDel)+')','#dc2626');return;}
    }
    if(rec&&v('edt-delivery')!==(rec.delivery||'')){
      var newDel=v('edt-delivery'),autoDel=corAutoDelivery(),reason=v('edt-delivery-reason');
      if(!newDel){toast('Срокът на доставка не може да е празен','#dc2626');return;}
      if(newDel<autoDel){toast('Срокът не може да е по-кратък от '+CO_DEFAULT_WORKDAYS+' работни дни ('+fmtDate(autoDel)+')','#dc2626');return;}
      if(newDel>autoDel&&!reason){toast('Попълни причина за промяна на срока','#dc2626');return;}
      patch.delivery=newDel;
      patch.delivery_reason=newDel===autoDel?null:reason;
    }
    patch.from_store=v('edt-from-store');
    /* store_name следва „Поръчан от магазин" и при корекция. Дотук патчът
       пишеше само from_store, а видимостта и статистиките вървят по
       store_name — тоест поправеният обект се виждаше в реда, но заявката
       оставаше на стария и магазинът ѝ пак не я виждаше. Същото разминаване,
       което 1c614ca оправи при НОВ запис.
       in_num НАРОЧНО не се пипа: номерът вече е изписан на бланката у
       клиента, затова стара заявка може да се озове с номер по стария обект
       и store_name по новия. Хартията бие подредбата. */
    if(patch.from_store)patch.store_name=patch.from_store;
    patch.fulfiller=fulfillerVal;
    patch.note=v('edt-note');
  } else {
    /* Транспорт: датата на доставка не може да се изчисти, а заварен ред без
       нея трябва да я получи при корекцията (23.11.2026). */
    var edtDelEl=document.getElementById('edt-delivery');
    if(!v('edt-delivery')){if(edtDelEl){edtDelEl.style.borderColor='#dc2626';edtDelEl.focus();}toast('Попълни дата на доставка','#dc2626');return;}
    if(edtDelEl)edtDelEl.style.borderColor='';
    patch.address=v('edt-addr');
    patch.notes=v('edt-note');
  }
  sbPatch(correctionTargetTable,'id=eq.'+correctionTargetId,patch).then(function(res){
    if(!res.ok){toast('Грешка при запис','#dc2626');return;}
    closeModal('correction-modal');toast('✓ Заявката е коригирана!');loadAll();
  });
}
function renderMetrics(){
  var all=transportOrders.concat(clientOrders);
  var mc=document.getElementById('tr-metrics');
  if(!mc)return;
  mc.innerHTML=['overdue','today','tomorrow','done'].map(function(s,i){
    var labels=['Просрочени','Доставки днес','За утре','Изпълнени'];
    var colors=['#dc2626','#2563eb','#d97706','#16a34a'];
    var cnt=all.filter(function(o){return o._status===s;}).length;
    return '<div class="metric"><div class="metric-val" style="color:'+colors[i]+';">'+cnt+'</div><div class="metric-lbl">'+labels[i]+'</div></div>';
  }).join('');
}
function loadAll(){
  /* Роля ТРЗ: само „📆 График“ — „↻“ обновява него, без заявки към другите модули. */
  if(roleOnlyGrafik()){ if(typeof loadGrafik==='function') loadGrafik(); return; }
  loadTransport();loadClientOrders();loadDocs();
}

/* ─── Входът оцелява при презареждане на същия таб (08.12.2026) ─────────────
   portal-version-refresh. При истински вход пропускът и потребителят се пазят
   в sessionStorage — само за този таб, изчезват при затварянето му. Парола —
   никога. При зареждане: запазен пропуск с exp в бъдещето → admin-users
   „session_check“ (подпис, активен, същата роля; връща потребителя наново)
   → влиза без екран за вход и БЕЗ одит (одитът е само за истински вход).
   Невалиден / изтекъл (401) → чисти и показва входа. Мрежов срив → показва
   входа, но пази записа (следващото презареждане опитва пак). Срокът на
   пропуска (12 ч, _shared/session.ts) не се променя. */
var PORTAL_SS_KEY='tmax_portal_session';
function portalSessionSave(){
  try{
    if(currentSession&&currentUser) sessionStorage.setItem(PORTAL_SS_KEY,JSON.stringify({session:currentSession,user:currentUser}));
    else sessionStorage.removeItem(PORTAL_SS_KEY);
  }catch(e){}
}
function portalSessionClear(){ try{ sessionStorage.removeItem(PORTAL_SS_KEY); }catch(e){} }
/* exp (секунди) от payload-а на пропуска; 0 при всякаква грешка. Само за да
   не се пита сървърът за очевидно изтекъл пропуск — истинската проверка е там. */
function portalSessionExp(tok){
  try{
    var p=String(tok).split('.')[0].replace(/-/g,'+').replace(/_/g,'/');
    while(p.length%4) p+='=';
    var j=JSON.parse(atob(p));
    return typeof j.exp==='number'?j.exp:0;
  }catch(e){ return 0; }
}
function portalSessionRestore(){
  var raw=null, st=null;
  try{ raw=sessionStorage.getItem(PORTAL_SS_KEY); }catch(e){}
  if(!raw) return Promise.resolve(false);
  try{ st=JSON.parse(raw); }catch(e){}
  if(!st||typeof st.session!=='string'||!st.user||portalSessionExp(st.session)*1000<=Date.now()){
    portalSessionClear();
    return Promise.resolve(false);
  }
  var btn=document.getElementById('l-btn'), btnText=btn?btn.textContent:'';
  if(btn){ btn.disabled=true; btn.textContent='Проверка на входа...'; }
  var done=function(){ if(btn&&!currentUser){ btn.disabled=false; btn.textContent=btnText||'Влез →'; } };
  return fetch(SB_URL+'/functions/v1/admin-users',{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
    body:JSON.stringify({action:'session_check',session:st.session})
  }).then(function(r){
    return r.json().catch(function(){return null;}).then(function(d){ return {status:r.status,data:d}; });
  },function(){ return {status:0,data:null}; }).then(function(res){
    var d=res.data;
    if(currentUser){ return false; } /* междувременно истински вход — той печели */
    if(!d||d.ok!==true||!d.user){
      if(res.status===401||res.status===403) portalSessionClear();
      done();
      return false;
    }
    currentUser=d.user;
    currentSession=st.session;
    portalSessionSave();
    if(btn){ btn.disabled=false; btn.textContent=btnText||'Влез →'; }
    startApp();
    /* Картата „при вход“ (notifications.js) — само при истински вход, не при
       F5 / „Обнови всички“ (обвивката на startApp я нулира синхронно). */
    if(typeof _notifShown!=='undefined') _notifShown=true;
    return true;
  });
}

/* ─── Нова версия на портала (08.12.2026) ──────────────────────────────────
   app_settings.portal_version (публично четим, не е тайна; пише се само през
   admin-users „portal_version_bump“ — бутонът „🔄 Обнови всички“ — или от
   сесията след push, CLAUDE.md т.5). Стойността при зареждане се помни; на
   всеки 5 мин и при връщане към таба (видим) се сравнява. Разлика →
   без незаписана работа: location.reload() (входът оцелява, виж горе);
   с незаписана работа: лента „Има нова версия…“ с бутон, без принудително
   презареждане — следващата проверка без незаписана работа презарежда сама. */
var portalVersionLoaded=null, portalVersionTimer=null, portalVersionLastCheck=0;
var PORTAL_VERSION_EVERY_MS=5*60*1000;
/* Тихо четене (не sbGet): фонова проверка на 5 мин не бива да пише в
   конзолата и да вади тостове при всеки мрежов срив. Провал → null. */
function portalVersionFetch(){
  return fetch(API+'/app_settings?key=eq.portal_version&select=value',{headers:H}).then(function(r){
    return r.json().catch(function(){return null;});
  }).then(function(rows){
    return Array.isArray(rows)&&rows[0]&&rows[0].value?String(rows[0].value):null;
  },function(){ return null; });
}
function portalVersionShowLoaded(){
  var el=document.getElementById('portal-version-loaded');
  if(el) el.textContent=portalVersionLoaded||'—';
}
function portalReload(){ try{ window.location.reload(); }catch(e){} }
function portalVersionBanner(){
  if(document.getElementById('portal-version-banner')) return;
  var b=document.createElement('div');
  b.id='portal-version-banner';
  b.className='no-print';
  b.style.cssText='position:fixed;top:0;left:0;right:0;z-index:99999;background:#1e3a8a;color:#fff;padding:8px 12px;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap;font-size:13px;box-shadow:0 2px 8px rgba(0,0,0,.3);';
  b.innerHTML='<span>🔄 Има нова версия на портала — запиши и натисни „Презареди“.</span>'+
    '<button id="portal-version-reload-btn" onclick="portalReload()" style="border:none;background:#fff;color:#1e3a8a;border-radius:6px;padding:5px 12px;font-weight:700;cursor:pointer;">Презареди</button>';
  document.body.appendChild(b);
}
/* 'none' (няма стойност / грешка) | 'init' | 'same' | 'banner' | 'reload' */
function portalVersionCheck(){
  portalVersionLastCheck=Date.now();
  return portalVersionFetch().then(function(v){
    if(!v) return 'none';
    if(portalVersionLoaded===null){ portalVersionLoaded=v; portalVersionShowLoaded(); return 'init'; }
    if(v===portalVersionLoaded) return 'same';
    if(portalHasUnsaved()){ portalVersionBanner(); return 'banner'; }
    portalReload();
    return 'reload';
  });
}
function portalVersionStart(){
  portalVersionCheck();
  if(!portalVersionTimer) portalVersionTimer=setInterval(portalVersionCheck,PORTAL_VERSION_EVERY_MS);
  document.addEventListener('visibilitychange',function(){
    if(document.visibilityState==='visible'&&Date.now()-portalVersionLastCheck>30000) portalVersionCheck();
  });
}

/* ─── „Незаписана работа“ (общ механизъм, 08.12.2026) ─────────────────────
   input / change вътре в модал маркира модала с data-portal-dirty. Модал =
   най-близкият .modal-bg или [data-dirty-track]; иначе най-външният предок
   с position:fixed (динамичните overlays — .rv-form-bg, kasa-reauth и др.).
   closeModal(id) чисти маркера; премахнат от DOM модал отпада сам; затворен
   .modal-bg (без .open) не се брои и маркерът му се маха. Отворен модал за
   повторен вход (#kasa-reauth) и попълнена парола на екрана за вход също
   се броят. Формите направо в таба се включват с data-dirty-track на
   елемент, който рендерът създава наново (08.12.2026: Каса — ПОС отчет,
   Главна каса, Z-оборот, Сторно — kasaDirtyTrack; Онлайн магазин #oor-form;
   бланката в Разлики #diff-submit-ov). НЕ хваща: други форми в таба без
   data-dirty-track, качване на файл в ход, печат в #mod-print. */
function portalDirtyContainer(el){
  if(!el||el.nodeType!==1||!el.closest) return null;
  var c=el.closest('.modal-bg,[data-dirty-track]');
  if(c) return c;
  var top=null;
  for(var n=el; n&&n!==document.body&&n!==document.documentElement; n=n.parentElement){
    try{ if(window.getComputedStyle(n).position==='fixed') top=n; }catch(e){}
  }
  return top;
}
/* Модали, които се отварят/затварят с клас .open (а не със style.display). */
function portalDirtyOpenByClass(el){ return el.classList.contains('modal-bg')||el.classList.contains('bov'); }
function portalDirtyMark(e){
  var c=portalDirtyContainer(e&&e.target);
  if(c&&c.id!=='portal-version-banner') c.setAttribute('data-portal-dirty','1');
}
function portalHasUnsaved(){
  if(document.getElementById('kasa-reauth')) return true;
  if(edgeNotifyLost.length) return true; /* чака „Изпрати пак“ */
  if(typeof grUnsaved==='function'&&grUnsaved()) return true;   // 23.12.2026: График — незаписан ред (вкл. сменен от колега)
  var login=document.getElementById('s-login'), pass=document.getElementById('l-pass');
  if(login&&login.style.display!=='none'&&pass&&pass.value) return true;
  var els=document.querySelectorAll('[data-portal-dirty]'), found=false;
  Array.prototype.forEach.call(els,function(el){
    if(portalDirtyOpenByClass(el)&&!el.classList.contains('open')){ el.removeAttribute('data-portal-dirty'); return; }
    var hidden=false;
    try{ hidden=el.style.display==='none'||window.getComputedStyle(el).display==='none'; }catch(e){}
    if(!hidden) found=true;
  });
  return found;
}
document.addEventListener('input',portalDirtyMark,true);
document.addEventListener('change',portalDirtyMark,true);
/* Модал, скрит по друг път освен closeModal (клик по фона, classList.remove
   ('open'), style.display='none' в модулите) — маркерът пада веднага, за да
   не се брои като незаписан при следващото отваряне с празна форма. */
function portalDirtyUnmarkHidden(muts){
  muts.forEach(function(m){
    var el=m.target;
    if(!el||el.nodeType!==1||!el.hasAttribute('data-portal-dirty')) return;
    var hidden=portalDirtyOpenByClass(el)?!el.classList.contains('open'):el.style.display==='none';
    if(hidden) el.removeAttribute('data-portal-dirty');
  });
}
try{
  if(typeof MutationObserver!=='undefined')
    new MutationObserver(portalDirtyUnmarkHidden).observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['class','style']});
}catch(e){}

/* AUTH — при зареждане: възстановяване от sessionStorage (виж горе).
   Само веднъж — втори initApp() би пуснал втори session_check и втори таймер. */
var portalInitDone=false;
function initApp(){
  if(portalInitDone) return;
  portalInitDone=true;
  portalVersionStart();
  portalSessionRestore();
}
function doLogin(){
  var email=v('l-email').toLowerCase();
  var pass=v('l-pass');
  var errEl=document.getElementById('l-err');
  if(!email||!pass){errEl.textContent='Въведи имейл и парола.';errEl.style.display='block';return;}
  errEl.style.display='none';
  document.getElementById('l-btn').disabled=true;
  document.getElementById('l-btn').textContent='Влизане...';
  fetch(SB_URL+'/functions/v1/auth-login',{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
    body:JSON.stringify({email:email,password:pass})
  }).then(function(r){
    return r.json().catch(function(){return{};}).then(function(d){return{status:r.status,data:d};});
  }).then(function(res){
    document.getElementById('l-btn').disabled=false;
    document.getElementById('l-btn').textContent='Влез →';
    var d=res.data||{};
    if(!d.ok){
      errEl.textContent=d.message||'Грешка при вход.';errEl.style.display='block';
      logAudit('login_failed',{email:email,success:false,details:{reason:d.reason||'unknown'}});
      return;
    }
    currentUser=d.user;
    currentSession=d.session||null;
    portalSessionSave();
    logAudit('login_success',{details:{portal_version:portalVersionLoaded}});
    startApp();
  }).catch(function(){
    document.getElementById('l-btn').disabled=false;
    document.getElementById('l-btn').textContent='Влез →';
    errEl.textContent='Грешка при връзка. Опитай отново.';errEl.style.display='block';
  });
}
function doLogout(){
  logAudit('logout');
  currentUser=null;
  currentSession=null;
  bellExpiredBarRemove();
  portalSessionClear();
  transportOrders=[];clientOrders=[];docs=[];
  if(typeof llResetState==='function') llResetState(); /* Товарни листи: склад и КЗ от предишния вход */
  document.getElementById('s-app').style.display='none';
  document.getElementById('s-login').style.display='flex';
  document.getElementById('l-pass').value='';
  document.getElementById('l-err').style.display='none';
}
/* Роля 'controlling' („Контролинг", от 18.10.2026) — общите табове +
   „Ревизии и преоценка" (двата под-таба; в Преоценка работи като ЦО, графикът
   е само за гледане) + „Днес". Без Каса, История, Чек лист, Администрация.
   НЕ е глобална (isGlobal() не я включва — той решава данни в Транспорт и др.). */
function isControllingRole(){ return !!currentUser && currentUser.role === 'controlling'; }
/* Роля 'trz' („ТРЗ“, решение на Тенчо 22.12.2026) — вижда САМО „📆 График“; какво
   може в него решава grafik_access (grafik-api), не тази роля. Без банера при
   вход, звънеца и баджовете. assigned_stores = обектите, за които отговаря
   (известието след одобрение от регионалния). trz@temax.bg остава accounting. */
function roleOnlyGrafik(){ return !!currentUser && currentUser.role === 'trz'; }
/* Общите табове нямат своя проверка в setupTabsForRole — връщат се тук, защото
   същата страница може да смени потребителя без презареждане. */
function roleApplyOnlyGrafik(){
  var only=roleOnlyGrafik();
  ['tab-transport','tab-client','tab-bulletin','tab-docs','tab-handbook','sep-bul','sep-wh','sep-misc'].forEach(function(id){
    var el=document.getElementById(id);if(el)el.style.display=only?'none':'';
  });
  if(!only) return;
  document.querySelectorAll('.nav-tab').forEach(function(t){ if(t.id!=='tab-grafik') t.style.display='none'; });
  var b=document.getElementById('notif-banner');
  if(b){ b.innerHTML='';b.style.display='none'; }
}
/* Видимост по роли (решение на Тенчо, 18.10.2026). Само за табовете — isGlobal()
   не се пипа. „Днес" за accounting иска is_regional, който auth-login НЕ връща:
   чете се след входа (rolesLoadRegional), дотогава табът е скрит. */
function roleCanSeeHistory(){ return !!currentUser && ['admin','accounting'].indexOf(currentUser.role)>=0; }
/* Счетоводител БЕЗ обекти (роля accounting, празен assigned_stores) не вижда
   касови данни: касови отчети, сторно бележки, касови документи (решение на
   Тенчо 26.12.2026). Празният списък навсякъде другаде значи „всички обекти“
   (assignedStores → null), затова правилото е отделно. Тук само се крие и не се
   праща заявка — границата е в kasa-api (resolveScope → noKasa → 403).
   Транспорт, клиентски и другите табове не го ползват. */
function roleNoKasaData(){
  if(!currentUser || currentUser.role!=='accounting') return false;
  var a=assignedStores();
  return !(a||[]).some(function(s){ return !!String(s==null?'':s).trim(); });
}
function roleCanSeeToday(){
  if(!currentUser) return false;
  if(currentUser.role==='admin' || currentUser.role==='controlling') return true;
  return currentUser.role==='accounting' && currentUser.is_regional===true;
}
function roleCanSeeAdmin(){ return !!currentUser && currentUser.role==='admin'; }
/* Обектите на регионалния accounting — „Днес" и Преоценка го ограничават до тях.
   null = без ограничение (admin, controlling, нерегионален и т.н.). admin с
   is_regional (В. Филев) НЕ се ограничава — admin е admin. */
function roleRegionalScope(){
  if(!currentUser || currentUser.role!=='accounting' || currentUser.is_regional!==true) return null;
  var a=currentUser.assigned_stores;
  if(Array.isArray(a)) return a.slice();
  if(typeof a==='string' && a.length>2) return a.replace(/^{|}$/g,'').split(',').map(function(s){return s.trim().replace(/^"|"$/g,'');}).filter(Boolean);
  return [];
}
/* is_regional / assigned_stores след входа — auth-login не връща is_regional.
   Тиха заявка; при отговор се сливат в currentUser и „Днес" се преизчислява.
   loading.js (llMyRegionStores) чете currentUser.is_regional — оттук го получава. */
var rolesRegionalSeq=0;
var rolesPendingTodayDeepLink=false;
function rolesLoadRegional(){
  if(!currentUser || !currentUser.id || roleOnlyGrafik()) return Promise.resolve(false);
  var seq=++rolesRegionalSeq, me=currentUser;
  /* co_fulfiller (02.12.2026) — Отдел внос (supply в ЦО) не изпълнява заявките
     към ЦО. Докато отговорът не е дошъл, ЦО никому не е изпълнител
     (coMyFulfillerNames) — иначе първият звън / бадж би хванал и тях.
     Само за supply — другите не зависят от колоната и не чакат. */
  if(me.role==='supply') me.co_fulfiller_pending=true;
  return sbGet('users','id=eq.'+encodeURIComponent(currentUser.id)+'&select=is_regional,assigned_stores,co_fulfiller',true).then(function(rows){
    if(seq!==rolesRegionalSeq || currentUser!==me) return false;
    var r=Array.isArray(rows)&&rows[0];
    /* Паднало четене → null = изпълнител, както преди колоната. */
    me.co_fulfiller=(r&&(r.co_fulfiller===true||r.co_fulfiller===false))?r.co_fulfiller:null;
    me.co_fulfiller_pending=false;
    try{ if(typeof coFulfillerKnown==='function') coFulfillerKnown(); }catch(e){ try{console.error('coFulfillerKnown:',e);}catch(_){} }
    if(!r) return false;
    currentUser.is_regional=r.is_regional===true;
    if(r.assigned_stores!==undefined) currentUser.assigned_stores=r.assigned_stores;
    var t=document.getElementById('tab-today');
    if(t) t.style.display=roleCanSeeToday()?'flex':'none';
    /* Чек лист — регионалният accounting го вижда за своите обекти
       (checklistRegionalMode, 27.10.2026), а това се знае едва тук. */
    var clt=document.getElementById('tab-checklist');
    if(clt) clt.style.display=(typeof canSeeChecklist==='function'&&canSeeChecklist())?'flex':'none';
    if(rolesPendingTodayDeepLink && roleCanSeeToday()){ rolesPendingTodayDeepLink=false; showModule('today'); }
    /* ?tab=checklist от писмото — за регионалния accounting табът е видим едва тук. */
    if(typeof checklistDeepLinkAfterRegional==='function') checklistDeepLinkAfterRegional();
    return true;
  });
}
function startApp(){
  edgeNotifyForUser();
  if(typeof llResetState==='function') llResetState(); /* вход без изход отпреди (същият раздел) */
  if(typeof initPush==='function') initPush(currentUser);
  document.getElementById('s-login').style.display='none';
  document.getElementById('s-app').style.display='flex';
  document.getElementById('nav-name').textContent=currentUser.display_name||currentUser.email;
  document.getElementById('nav-store').textContent=isGlobal()?'Всички магазини':currentUser.store_name;
  setupTabsForRole();
  rolesPendingTodayDeepLink=false;
  rolesLoadRegional();
  if(typeof initTabDrag==='function')setTimeout(initTabDrag,200);
  /* Роля ТРЗ: направо в графика — без зареждане на другите модули и без deep link. */
  if(roleOnlyGrafik()){ showModule('grafik'); return; }
  loadAll();
  /* Покажи подходящ таб според роля */
  var startTab=currentUser.role==='kasa'?'kasa':currentUser.role==='info'?'client':isControllingRole()?'revaluation':'transport';
  /* Deep-link от имейл репорт (?store=Име) - отвежда директно на "Днес",
     ако ролята има достъп до този таб (roleCanSeeToday). За accounting това
     се знае чак след rolesLoadRegional — тогава отваря „Днес" оттам. today.js
     сам чете същия параметър, за да разгъне точно този магазин. */
  try {
    if (new URLSearchParams(window.location.search).get('store')) {
      if (roleCanSeeToday()) startTab='today';
      else if (currentUser.role==='accounting') rolesPendingTodayDeepLink=true;
    }
  } catch(e){}
  showModule(startTab);
  /* Deep link от етикет — след входа. Палет (#tl=…&p=…) чете loading.js;
     само ако не е негов, товар от трансфер (#tf=…&c=…&u=…) — transfers.js;
     после единица от пикинга (#pk=<id>) — picking.js. */
  /* Първо ?tab=checklist&y=…&w=… от писмото на чек листа (checklist.js). */
  var dl = (typeof checklistDeepLinkBoot==='function') && checklistDeepLinkBoot();
  if(!dl && typeof llDeepLinkBoot==='function') dl = llDeepLinkBoot();
  if(!dl && typeof tfDeepLinkBoot==='function') dl = tfDeepLinkBoot();
  if(!dl && typeof pkDeepLinkBoot==='function') dl = pkDeepLinkBoot();
  /* Известието за Минуси (bulletin-notify, minus_unfilled) отваря #mn. */
  if(!dl && typeof mnDeepLinkBoot==='function') dl = mnDeepLinkBoot();
  /* Бутонът в писмата на графика: ?gr=<обект>&gm=ГГГГ-ММ (grafik.js). При роля ТРЗ го чете самият loadGrafik. */
  if(!dl && typeof grDeepLinkBoot==='function') grDeepLinkBoot();
}
function setupTabsForRole(){
  /* Таб Каса — само за kasa, manager, admin, accounting */
  var kasaRoles=['kasa','admin','manager']; /* kasa, управители и администратори */
  var kasaTab=document.getElementById('tab-kasa');
  if(kasaTab)kasaTab.style.display=kasaRoles.indexOf(currentUser.role)>=0?'flex':'none';
  /* Таб История — admin и accounting (logistics навън от 18.10.2026: виждаше
     касовата и сторно историята без нужда). */
  var histTab=document.getElementById('tab-history');
  if(histTab)histTab.style.display=roleCanSeeHistory()?'flex':'none';
  /* Таб Днес — admin, controlling и accounting САМО при is_regional (тогава
     само своите обекти — roleRegionalScope в today.js). is_regional идва след
     входа (rolesLoadRegional); дотогава табът за accounting е скрит. */
  var todayTab=document.getElementById('tab-today');
  if(todayTab)todayTab.style.display=roleCanSeeToday()?'flex':'none';
  /* Таб Чек лист — седмичният контрол на контролинга. Правилото кой го вижда
     (admin, notify_groups съдържа 'controlling', а от 23.10.2026 и потребител
     на отчетен обект — само за четене и становище) живее в checklist.js
     (canSeeChecklist), защото там е и парсването на notify_groups. Този файл се зарежда пръв,
     затова проверката е с typeof — същият похват като initPush/initTabDrag
     в startApp(). Към момента на извикването (след логин) всички файлове
     са заредени. */
  var clTab=document.getElementById('tab-checklist');
  if(clTab)clTab.style.display=(typeof canSeeChecklist==='function'&&canSeeChecklist())?'flex':'none';
  /* Табове Контакти и Стока на път — за всички */
  var contactsTab=document.getElementById('tab-contacts');
  if(contactsTab)contactsTab.style.display='';
  var referenceTab=document.getElementById('tab-reference');
  if(referenceTab)referenceTab.style.display='';
  var transitTab=document.getElementById('tab-transit');
  if(transitTab)transitTab.style.display='';
  /* „🚐 Календар“ — от 13.11.2026 под-бутон в лентата на Транспорт (дотогава
     горен таб tab-calendar); видимостта е същата — за всички. */
  var calTab=document.getElementById('tps-calendar');
  if(calTab)calTab.style.display='';
  var srTab=document.getElementById('tab-stock-returns');
  if(srTab)srTab.style.display='';
  /* Таб „Ревизии и преоценка“ (id tab-revaluation от преди) — admin, accounting,
     supply, manager, sklad: rsCanSee() в revisions.js. Под-бутонът „🏷️ Преоценка“
     — по rvCanSee() от revaluation.js: admin/accounting/controlling винаги
     (supply — не, от 16.11.2026), обектите
     само ако app_settings.revaluation_stores = 'on' или обектът е в списъка
     (пилот, 25.10.2026). Ключът се чете при всеки
     логин; до отговора под-бутонът на обекта е скрит, после се преизчислява.
     И двата файла се зареждат след този — затова typeof. */
  var rvTab=document.getElementById('tab-revaluation');
  if(rvTab)rvTab.style.display=(typeof rsCanSee==='function'&&rsCanSee())?'':'none';
  /* Контролинг: главният таб отваря директно Преоценка (графикът е до него в
     под-лентата). Атрибутът се връща при всеки вход — същата страница може да
     смени потребителя без презареждане. */
  /* Снабдяване (supply): в таба вижда само „🎨 Зареждане“ (16.11.2026) —
     главният таб отваря него, графикът и преоценката са скрити. */
  var rvSupplyOnly=!!currentUser&&currentUser.role==='supply';
  if(rvTab)rvTab.setAttribute('onclick',isControllingRole()?"showModule('revaluation')":(rvSupplyOnly?"showModule('supply')":"showModule('rev-schedule')"));
  var rsSubBtn=document.getElementById('rvs-schedule');
  if(rsSubBtn)rsSubBtn.style.display=(typeof rsCanSeeSchedule==='function'&&rsCanSeeSchedule())?'':'none';
  /* Под-бутон „🎨 Зареждане“ (supply.js) — от 15.11.2026 в „Ревизии и
     преоценка“ (дотогава tps-supply в Транспорт, за всички роли). Видим за
     всички, които виждат таба — rsCanSee(), без отделен ключ. */
  var supSubBtn=document.getElementById('rvs-supply');
  if(supSubBtn)supSubBtn.style.display=(typeof rsCanSee==='function'&&rsCanSee())?'':'none';
  var rvSubBtn=document.getElementById('rvs-revaluation');
  if(rvSubBtn){
    rvSubBtn.style.display=(typeof rvCanSee==='function'&&rvCanSee())?'':'none';
    if(typeof rvLoadStoresFlag==='function') rvLoadStoresFlag().then(function(){
      rvSubBtn.style.display=rvCanSee()?'':'none';
    });
  }
  /* Под-бутон „➖ Минуси“ (minusi.js) — по mnTabVisible(): контролинг
     (admin/accounting/controlling) винаги, обект (manager/sklad) само ако е в
     app_settings.minus_stores (пилот, 25.10.2026; дотогава — всички обекти).
     Ключът се чете при всеки логин; до отговора бутонът на обекта е скрит. */
  var mnSubBtn=document.getElementById('rvs-minusi');
  if(mnSubBtn){
    mnSubBtn.style.display=(typeof mnTabVisible==='function'&&mnTabVisible())?'':'none';
    if(typeof mnLoadStoresFlag==='function') mnLoadStoresFlag().then(function(){
      mnSubBtn.style.display=mnTabVisible()?'':'none';
    });
  }
  /* Броячът „(N)" е на предишния потребител — същата страница може да смени
     потребителя без презареждане. Брои се пак при отваряне на таба. */
  if(mnSubBtn)mnSubBtn.textContent='➖ Минуси';
  /* Под-бутон „📦 Пикинг“ в Транспорт (picking.js) — пилот: само имейлите от
     app_settings.picking_users. Скрит до отговора; pkLoadUsers() го показва. */
  var pkSubBtn=document.getElementById('tps-picking');
  if(pkSubBtn){
    pkSubBtn.style.display='none';
    if(typeof pkLoadUsers==='function') pkLoadUsers();
  }
  /* Таб „📆 График“ (grafik.js, Работен график) — в разработка: само списъкът beta
     (grafik_access, от 04.11.2026). Скрит до отговора; grLoadUsers() пита grafik-api „me“.
     Данните са само през grafik-api — скритият бутон не е защитата. */
  var grTab=document.getElementById('tab-grafik');
  if(grTab){
    grTab.style.display='none';
    if(typeof grLoadUsers==='function') grLoadUsers();
  }
  /* Таб „🛒 Онлайн магазин“ (online-oborot.js, 03.12.2026) — активен admin или група
     'online_oborot' в notify_groups; решава online-oborot-api „me“ (списъкът е в
     кода на функцията). Скрит до отговора; данните са само през функцията. */
  var oorTab=document.getElementById('tab-online-oborot');
  if(oorTab){
    oorTab.style.display='none';
    if(roleOnlyGrafik()){ if(typeof oorMeSeq!=='undefined'){ oorMeSeq++; oorOk=false; } } /* закъснял отговор за предишния вход не показва таба */
    else if(typeof oorLoadAccess==='function') oorLoadAccess();
  }
  var sdTab=document.getElementById('tab-stock-diff');
  if(sdTab)sdTab.style.display='';
  /* Таб Администрация — САМО admin (от 18.10.2026; дотогава и accounting с
     картата „Известия"). notifCanSee() в admin.js върви с таба. */
  var adminTab=document.getElementById('tab-admin');
  if(adminTab)adminTab.style.display=roleCanSeeAdmin()?'':'none';
  var sepAdmin=document.getElementById('sep-admin');
  if(sepAdmin)sepAdmin.style.display=roleCanSeeAdmin()?'':'none';

  /* Покажи .adm елементи (напр. бутон + Добави в Инструкции) за admin */
  var admRoles=['admin','accounting'];
  document.querySelectorAll('.adm').forEach(function(el){
    if(el.id==='tab-admin') return; /* вече е обработен */
    el.style.display=admRoles.indexOf(currentUser.role)>=0?'inline-flex':'none';
  });
  roleApplyOnlyGrafik(); /* последно — роля ТРЗ вижда само „📆 График“ */
}
function showModule(mod){
  /* Роля ТРЗ: всеки друг модул (бутон, известие, линк) води в графика; 'print' е печатът му. */
  if(roleOnlyGrafik()&&mod!=='grafik'&&mod!=='print') mod='grafik';
  /* 'oborot' НЕ е самостоятелен модул — няма контейнер mod-oborot и затова
     не влиза в списъка по-долу. Той е подтаб на Каса, така че показваме
     Каса и подсказваме кой подтаб да отвори. loadKasa() има switch по
     kasaView с клон за 'oborot', тоест зареждането не се дублира. */
  if(mod==='oborot'){
    if(typeof kasaView!=='undefined') kasaView='oborot';
    showModule('kasa');
    return;
  }
  ['transport','client','bulletin','docs','handbook','kasa','history','admin','print','contacts','reference','transit','calendar','stock-returns','stock-diff','pallets','supply','loading','transfers','today','checklist','revaluation','rev-schedule','minusi','picking','grafik','online-oborot'].forEach(function(m){
    var el=document.getElementById('mod-'+m);if(el)el.style.display=m===mod?'block':'none';
  });
  document.querySelectorAll('.nav-tab').forEach(function(t){t.classList.remove('active');});
  var tab=document.getElementById('tab-'+mod);if(tab)tab.classList.add('active');
  /* Броячите (транспорт + клиентски) — само в самите Транспорт и Клиентски, не над всеки таб. */
  var trMetrics=document.getElementById('tr-metrics');
  if(trMetrics)trMetrics.style.display=(isGlobal()&&(mod==='transport'||mod==='client'))?'grid':'none';
  /* "Наръчник" и "Инструкции" са обединени в 1 таб с 2 под-таба — поддържаме визуално коректно състояние */
  var dhSub=document.getElementById('docs-handbook-subnav');
  if(dhSub){
    dhSub.style.display=(mod==='docs'||mod==='handbook')?'block':'none';
    var btnH=document.getElementById('dhs-handbook'),btnD=document.getElementById('dhs-documents');
    if(btnH)btnH.classList.toggle('active',mod==='handbook');
    if(btnD)btnD.classList.toggle('active',mod==='docs');
  }
  if(mod==='handbook'){var docsTab=document.getElementById('tab-docs');if(docsTab)docsTab.classList.add('active');}
  /* "Транспорт" и "Палети" — под-таб в Транспорт (наличности на празни палети по обекти) */
  var tpSub=document.getElementById('transport-pallets-subnav');
  if(tpSub){
    tpSub.style.display=(mod==='transport'||mod==='calendar'||mod==='pallets'||mod==='loading'||mod==='transfers'||mod==='picking')?'block':'none';
    var btnT=document.getElementById('tps-transport'),btnP=document.getElementById('tps-pallets'),btnL=document.getElementById('tps-loading');
    if(btnT)btnT.classList.toggle('active',mod==='transport');
    if(btnP)btnP.classList.toggle('active',mod==='pallets');
    if(btnL)btnL.classList.toggle('active',mod==='loading');
    var btnX=document.getElementById('tps-transfers');
    if(btnX)btnX.classList.toggle('active',mod==='transfers');
    var btnPk=document.getElementById('tps-picking');
    if(btnPk)btnPk.classList.toggle('active',mod==='picking');
    var btnCal=document.getElementById('tps-calendar');
    if(btnCal)btnCal.classList.toggle('active',mod==='calendar');
  }
  /* Подтабовете на Транспорт държат главния таб активен - иначе навигацията
     показва Транспорт като незает, докато си вътре в негов подтаб. */
  if(mod==='calendar'||mod==='pallets'||mod==='loading'||mod==='transfers'||mod==='picking'){var trTab=document.getElementById('tab-transport');if(trTab)trTab.classList.add('active');}
  /* „Ревизии и преоценка“ — под-лента като при Транспорт; главният таб е
     tab-revaluation за всички под-табове. „🎨 Зареждане“ ('supply') е тук от
     15.11.2026 (дотогава в Транспорт). */
  var rvSubnav=document.getElementById('rev-subnav');
  if(rvSubnav){
    rvSubnav.style.display=(mod==='rev-schedule'||mod==='supply'||mod==='revaluation'||mod==='minusi')?'block':'none';
    var btnRs=document.getElementById('rvs-schedule'),btnRv=document.getElementById('rvs-revaluation');
    if(btnRs)btnRs.classList.toggle('active',mod==='rev-schedule');
    var btnSup=document.getElementById('rvs-supply');
    if(btnSup)btnSup.classList.toggle('active',mod==='supply');
    if(btnRv)btnRv.classList.toggle('active',mod==='revaluation');
    var btnMn=document.getElementById('rvs-minusi');
    if(btnMn)btnMn.classList.toggle('active',mod==='minusi');
  }
  if(mod==='rev-schedule'||mod==='supply'||mod==='minusi'){var rvMainTab=document.getElementById('tab-revaluation');if(rvMainTab)rvMainTab.classList.add('active');}
  if(mod==='admin')loadAdmin();
  if(mod==='transport')loadTransport();
  if(mod==='client')loadClientOrders();
  if(mod==='bulletin')loadBulletin();
  if(mod==='docs')loadDocs();
  if(mod==='kasa'){ if(typeof kasaResetDay==='function') kasaResetDay(); loadKasa(); } /* влизане през навигацията → работният ден е пак вчера; вътрешните презареждания не го пипат */
  if(mod==='history')loadHistory();
  if(mod==='today')loadTodayDashboard();
  if(mod==='checklist')loadChecklist();
  if(mod==='contacts')loadContacts();
  if(mod==='transit'){ if(typeof transitOpenFocus==='function') transitOpenFocus(); loadTransit(); } /* влизане → трансферите за приемане отпред (transit.js) */
  if(mod==='calendar')loadCalendar();
  if(mod==='stock-returns')loadStockReturns();
  if(mod==='revaluation'&&typeof loadRevaluation==='function')loadRevaluation();
  if(mod==='rev-schedule'&&typeof loadRevSchedule==='function')loadRevSchedule();
  if(mod==='minusi'&&typeof loadMinusi==='function')loadMinusi();
  /* Брояч „➖ Минуси (N)" за обекта — при отваряне на „Ревизии и преоценка".
     В самия модул го обновява mnRender. */
  if((mod==='rev-schedule'||mod==='revaluation')&&typeof mnLoadBadge==='function')mnLoadBadge();
  if(mod==='stock-diff')loadStockDiff();
  if(mod==='pallets')loadPallets();
  if(mod==='supply')loadSupply();
  if(mod==='loading')loadLoadingLists();
  if(mod==='transfers')loadTransfers();
  if(mod==='picking'&&typeof loadPicking==='function')loadPicking();
  if(mod==='grafik'&&typeof loadGrafik==='function')loadGrafik();
  if(mod==='online-oborot'&&typeof loadOnlineOborot==='function')loadOnlineOborot();
  if(mod==='reference')loadReference();
  if(mod==='handbook')loadHandbook();
}
/* Затваря модал САМО ако mousedown И mouseup са върху тъмния фон
   (предотвратява случайно затваряне при плъзгане на мишката) */
var _mouseDownOnBg = false;

/* СМЯНА НА ПАРОЛА */
function openChangePassword(){
  document.getElementById('cp-old').value='';
  document.getElementById('cp-new').value='';
  document.getElementById('cp-confirm').value='';
  document.getElementById('cp-err').style.display='none';
  document.getElementById('change-pass-modal').classList.add('open');
}
function submitChangePassword(){
  var oldPass=v('cp-old'), newPass=v('cp-new'), confirm=v('cp-confirm');
  var errEl=document.getElementById('cp-err');
  if(!oldPass||!newPass||!confirm){errEl.textContent='Попълни всички полета.';errEl.style.display='block';return;}
  if(newPass.length<6){errEl.textContent='Новата парола трябва да е поне 6 символа.';errEl.style.display='block';return;}
  if(newPass!==confirm){errEl.textContent='Паролите не съвпадат.';errEl.style.display='block';return;}
  fetch(SB_URL+'/functions/v1/auth-set-password',{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
    body:JSON.stringify({user_id:currentUser.id,old_password:oldPass,new_password:newPass})
  }).then(function(r){return r.json().catch(function(){return{};});}).then(function(d){
    if(!d.ok){errEl.textContent=d.message||'Грешка при запис.';errEl.style.display='block';return;}
    logAudit('password_changed');
    closeModal('change-pass-modal');
    toast('✓ Паролата е сменена успешно!');
  }).catch(function(){
    errEl.textContent='Грешка при връзка. Опитай отново.';errEl.style.display='block';
  });
}

document.addEventListener('mousedown', function(e){
  _mouseDownOnBg = e.target.classList.contains('modal-bg') || e.target.classList.contains('pin-overlay');
});
document.addEventListener('click', function(e){
  if(!_mouseDownOnBg) return;
  if(e.target.classList.contains('modal-bg') || e.target.classList.contains('pin-overlay'))
    e.target.classList.remove('open');
  _mouseDownOnBg = false;
});
document.addEventListener('DOMContentLoaded',initApp);
