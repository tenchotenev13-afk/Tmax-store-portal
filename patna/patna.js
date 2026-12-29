/* ═══ ПЪТНА КНИЖКА — отделна страница (етап 2а, 24.12.2026) ═══════════════
   Самостоятелно приложение: не зарежда нищо от портала и порталът не зарежда
   него. Данните — само през едж функцията patna-api; входът — през auth-login.

   Пропускът е в sessionStorage (patna_session), никога в localStorage; паролата
   живее само в полето и в тялото на заявката. В localStorage са само градовете
   и последният маршрут. Началният град и честите дестинации идват от „my“.

   Разметката тук и patna.css вървят заедно; index.html носи само рамката —
   смени ли се той, обновява се и обвивката patna-shell/.

   401 от patna-api → формата за вход излиза НАД екрана (нищо под нея не се
   прерисува, въведеното остава) и заявката се повтаря след входа. Влезе ли
   друг човек — всичко се нулира и нищо не се повтаря.

   „Справка“ (етап 2б) — само при can_view_all от „my“; само чете. Правото се
   проверява на сървъра (report). Excel — SheetJS от cdnjs, зареден при бутона.
   ?embed=spravka (26.12.2026) — вграден в История на портала: само „Справка“, без
   лента, „Изход“ и форма за вход; пропускът на портала само се чете.
   Тест: tests/patna-page.test.js, tests/patna-embed.test.js. */
var PATNA_URL='https://xiwkdiqqplgdcrkewgtv.supabase.co',PATNA_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhpd2tkaXFxcGxnZGNya2V3Z3R2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1NTA5MjYsImV4cCI6MjA5NTEyNjkyNn0.aOlvvQI6x5wS60iH7rMDD7j_Go9FMP1YkWrLnfeL0CA';
var PATNA_SKEY='patna_session',PATNA_CITIES='patna_cities',PATNA_LAST='patna_last_route';
var PATNA_DEF_CITIES=['Димитровград','Кърджали','Раднево','Хасково','Стара Загора','Пловдив','Трявна','Троян'];
var PATNA_MONTHS=['януари','февруари','март','април','май','юни','юли','август','септември','октомври','ноември','декември'];
var PATNA_WDAYS=['Нд','Пн','Вт','Ср','Чт','Пт','Сб'],PATNA_JUMP=2000,PATNA_BACK=23;   /* „‹“ — до толкова месеца назад */
var PATNA_WRITES={add_vehicle:1,stop_vehicle:1,save_day:1,edit_day:1,delete_day:1,fill_gap:1,submit_month:1};   /* при тях „няма връзка“ не значи „не е записано“ */

var PATNA_EMBED=/[?&]embed=spravka(&|$)/.test(location.search);
var PATNA_PORTAL='tmax_portal_session';   /* PORTAL_SS_KEY в shared.js — {session,user} */
var patnaSession=null;      /* {token,email} */
var patnaEpoch=0;           /* сменя се при изход / друг човек — закъснял отговор се изхвърля */
var patnaRelog=null;        /* {promise,resolve,reject} — един вход за всички чакащи заявки */
var patnaLoginBusy=false;
var patnaCars=[],patnaCarId=null,patnaDayCarId=null,  /* в „Днес“ — само активна; в „Месец“ — и неактивна */
    patnaTab='day';
var patnaShotKm='';   /* числото, което снимката е сложила в полето */
var patnaFrom='',patnaOtherOpen=false;   /* показаният начален град; отворено ли е полето „До“ */
var patnaDayDefault='',patnaRouteTouched=false,patnaSaving=false,patnaOcrBusy=false;
var patnaMonth='',patnaData=null,patnaMonthSeq=0;
var patnaAll=false,patnaRepMonth='',patnaRep=null,patnaRepSeq=0,patnaExcelBusy=false;   /* „Справка“; patnaRep — {month,vehicles} */
var patnaModalOk=null,patnaModalBusy=false;

/* ── Помощни ─────────────────────────────────────────────────────────── */
function patnaEl(id){return document.getElementById(id);}
function patnaEsc(x){
  return x===null||x===undefined?'':String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function patnaVal(id){var e=patnaEl(id);return e?e.value.trim():'';}
/* 'ГГГГ-ММ-ДД' по българско време, независимо от часовника на телефона. */
function patnaSofia(d){
  var p={};
  new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Sofia',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(d||new Date()).forEach(function(x){p[x.type]=x.value;});
  return p.year+'-'+p.month+'-'+p.day;
}
function patnaDM(iso){return iso.slice(8,10)+'.'+iso.slice(5,7);}
function patnaDMY(iso){return patnaDM(iso)+'.'+iso.slice(0,4);}
function patnaWDay(iso){return PATNA_WDAYS[new Date(iso+'T00:00:00Z').getUTCDay()];}
function patnaSame(a,b){return String(a).toLowerCase()===String(b).toLowerCase();}
/* „А - Б - А“ → „Б“; всичко друго — целият текст. Както destination() в patna-api. */
function patnaShortRoute(r){
  var p=String(r||'').trim().split(/\s+[-–—]\s*|\s*[-–—]\s+/);
  return p.length===3&&p[0]&&p[1]&&patnaSame(p[0],p[2])?p[1]:String(r||'');
}
function patnaSvg(d){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';
}
function patnaMonthName(m){return PATNA_MONTHS[Number(m.slice(5,7))-1]+' '+m.slice(0,4);}
/* Цяло число или null. */
function patnaKm(s){s=String(s).replace(/\s/g,'');return /^\d{1,7}$/.test(s)&&Number(s)>0?Number(s):null;}
/* Дните строго между две дати. */
function patnaDaysBetween(a,b){
  var out=[],d=new Date(a+'T00:00:00Z');
  for(;;){
    d.setUTCDate(d.getUTCDate()+1);
    var iso=d.toISOString().slice(0,10);
    if(iso>=b)return out;
    out.push(iso);
  }
}
function patnaMsg(id,kind,text){
  var e=patnaEl(id);if(!e)return;
  e.className=kind==='ok'||kind==='warn'||kind==='info'?'pk-'+kind:'pk-err';
  e.textContent=text||'';
  e.hidden=!text;
}
function patnaStoreGet(key,def){
  try{var x=JSON.parse(localStorage.getItem(key));return x||def;}catch(e){return def;}
}
function patnaStoreSet(key,x){try{localStorage.setItem(key,JSON.stringify(x));}catch(e){}}
function patnaCities(){
  var c=patnaStoreGet(PATNA_CITIES,null);
  return Array.isArray(c)&&c.length?c:PATNA_DEF_CITIES.slice();
}
function patnaAddCities(list){
  var c=patnaCities();
  list.forEach(function(x){
    if(x&&!c.some(function(y){return String(y).toLowerCase()===x.toLowerCase();}))c.push(x);
  });
  patnaStoreSet(PATNA_CITIES,c.slice(-100));
}

/* ── Вход и пропуск ──────────────────────────────────────────────────── */
function patnaSessionSave(){
  if(PATNA_EMBED)return;   /* вграден: нищо не се записва */
  try{
    if(patnaSession)sessionStorage.setItem(PATNA_SKEY,JSON.stringify(patnaSession));
    else sessionStorage.removeItem(PATNA_SKEY);
  }catch(e){}
}
function patnaSessionLoad(){
  try{var x=JSON.parse(sessionStorage.getItem(PATNA_SKEY));return x&&x.token&&x.email?x:null;}catch(e){return null;}
}
/* Вграден: пропускът на портала от същия таб. Чете се наново всеки път. */
function patnaPortalSession(){
  try{
    var x=JSON.parse(sessionStorage.getItem(PATNA_PORTAL));
    return x&&x.session&&x.user&&x.user.email?{token:x.session,email:String(x.user.email).toLowerCase()}:null;
  }catch(e){return null;}
}
/* patna_session на друг човек от същия таб не показва неговата справка в портала. */
function patnaEmbedSession(){
  var own=patnaSessionLoad(),p=patnaPortalSession();
  return own&&(!p||own.email===p.email)?own:p;
}
function patnaEmbedNote(text){
  patnaEl('pk-login').hidden=true;patnaEl('pk-app').hidden=false;
  patnaEl('pk-main').innerHTML='<div class="pk-card" id="pk-embed-note" role="alert">'+text+'</div>';
}
function patnaShowLogin(note){
  if(PATNA_EMBED){patnaEmbedNote('Влезте в портала.');return;}
  patnaEl('pk-login-note').textContent=note||'Влез с акаунта си от портала.';
  patnaMsg('pk-login-err','err','');
  patnaEl('pk-login').hidden=false;
  if(patnaSession)patnaEl('pk-email').value=patnaSession.email;
  patnaEl(patnaEl('pk-email').value?'pk-pass':'pk-email').focus();
}
function patnaPost(fn,body){
  return fetch(PATNA_URL+'/functions/v1/'+fn,{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+PATNA_KEY,'apikey':PATNA_KEY},
    body:JSON.stringify(body)
  }).then(function(r){
    return r.json().catch(function(){return {};}).then(function(d){return {status:r.status,d:d||{}};});
  });
}
function patnaLogin(){
  if(patnaLoginBusy)return;
  var email=patnaVal('pk-email').toLowerCase(),pass=patnaEl('pk-pass').value;
  if(!email||!pass){patnaMsg('pk-login-err','err','Попълни имейл и парола.');return;}
  patnaLoginBusy=true;patnaEl('pk-login-btn').disabled=true;
  patnaMsg('pk-login-err','err','');
  var done=function(err){
    patnaLoginBusy=false;patnaEl('pk-login-btn').disabled=false;
    patnaEl('pk-pass').value='';
    if(err)patnaMsg('pk-login-err','err',err);
  };
  patnaPost('auth-login',{email:email,password:pass}).then(function(r){
    if(!r.d.ok||!r.d.session){
      done(r.d.ok?'Входът не е завършен — опитай пак.':(r.d.message||'Грешка при вход.'));
      return;
    }
    done('');
    var who=String((r.d.user&&r.d.user.email)||email).toLowerCase();
    var wait=patnaRelog,same=!!(wait&&patnaSession&&patnaSession.email===who);
    patnaRelog=null;
    patnaSession={token:r.d.session,email:who};
    patnaSessionSave();
    patnaEl('pk-login').hidden=true;
    if(same){wait.resolve();return;}
    if(wait){patnaEpoch++;wait.reject({stale:true});}
    patnaStart();
  },function(){done('Няма връзка. Опитай пак.');});
}
function patnaLogout(){
  patnaEpoch++;
  if(patnaRelog){patnaRelog.reject({stale:true});patnaRelog=null;}
  patnaSession=null;patnaSessionSave();
  patnaReset();
  patnaEl('pk-app').hidden=true;
  patnaEl('pk-email').value='';
  patnaShowLogin();
}
function patnaReset(){
  patnaCars=[];patnaCarId=null;patnaDayCarId=null;patnaTab='day';patnaData=null;patnaMonth='';patnaMonthSeq++;
  patnaAll=false;patnaRepMonth='';patnaRep=null;patnaRepSeq++;patnaExcelBusy=false;patnaPrintClear();patnaEl('pk-app').className='';
  patnaSaving=false;patnaOcrBusy=false;patnaShotKm='';patnaModalBusy=false;patnaCloseModal();
  patnaEl('pk-main').innerHTML='';
}
function patnaNeedLogin(){
  if(patnaRelog)return patnaRelog.promise;
  var p={};
  p.promise=new Promise(function(res,rej){p.resolve=res;p.reject=rej;});
  patnaRelog=p;
  try{sessionStorage.removeItem(PATNA_SKEY);}catch(e){}
  patnaShowLogin('Сесията изтече. Влез пак — въведеното е запазено.');
  return p.promise;
}
/* Връща отговора или отказва с {message} / {stale:true}. */
function patnaApi(body){
  var epoch=patnaEpoch;
  var go=function(){
    var b={},k,token=patnaSession&&patnaSession.token;
    for(k in body)b[k]=body[k];
    b.session=token;
    return patnaPost('patna-api',b).then(function(r){
      if(epoch!==patnaEpoch)throw {stale:true};
      if(r.status===401){
        /* Друга заявка вече е подновила пропуска — само се повтаря. */
        if(!patnaRelog&&patnaSession&&patnaSession.token!==token)return go();
        if(PATNA_EMBED){
          var p=patnaPortalSession();
          if(p&&p.token!==token){patnaSession=p;return go();}
          patnaEpoch++;patnaReset();patnaShowLogin();
          throw {stale:true};
        }
        return patnaNeedLogin().then(go);
      }
      if(r.status!==200||r.d.ok!==true)throw {message:r.d.error||'Грешка на сървъра — опитай пак.'};
      return r.d;
    },function(){
      if(epoch!==patnaEpoch)throw {stale:true};
      throw {message:PATNA_WRITES[body.action]
        ?'Няма връзка — не е сигурно дали е записано. Провери в „Месец“, преди да опиташ пак.'
        :'Няма връзка. Опитай пак.'};
    });
  };
  return go();
}

/* ── Начало ──────────────────────────────────────────────────────────── */
function patnaStart(){
  patnaReset();
  patnaEl('pk-app').hidden=false;
  patnaEl('pk-main').innerHTML='<p class="pk-muted">Зареждам…</p>';
  patnaApi({action:'my'}).then(function(d){
    patnaCars=d.vehicles||[];patnaAll=d.can_view_all===true;
    var act=patnaTabCars('day');
    patnaCarId=patnaDayCarId=act.length===1?act[0].id:(!act.length&&patnaCars.length===1?patnaCars[0].id:null);
    patnaMonth=patnaSofia().slice(0,7);patnaRepMonth=patnaRepDefault();
    patnaRenderShell();
  }).catch(function(e){
    if(e.stale)return;
    patnaEl('pk-main').innerHTML='<div class="pk-err" role="alert">'+patnaEsc(e.message)+'</div>'+
      '<button type="button" class="pk-b wide" onclick="patnaStart()">Опитай пак</button>';
  });
}
function patnaCar(){
  for(var i=0;i<patnaCars.length;i++)if(patnaCars[i].id===patnaCarId)return patnaCars[i];
  return null;
}
function patnaCarName(c){return patnaPlate(c)+(c.make?' · '+c.make:'')+(c.active===false?' — неактивна':'');}
function patnaTabCars(tab){return tab==='day'?patnaCars.filter(function(c){return c.active!==false;}):patnaCars;}
var PATNA_NOCAR='<div class="pk-card" id="pk-nocar">Нямате кола в Пътна книжка — пишете на администратора.</div>';
var PATNA_NOACT='<div class="pk-card" id="pk-nocar">Нямате активна кола. Добавете я с „+ Друга кола“ или пишете на администратора.</div>';
/* Една кола — само табелата; повече — и падащ списък над нея. */
function patnaRenderCarPick(){
  var list=patnaTabCars(patnaTab);
  patnaEl('pk-carbox').hidden=patnaTab==='report'||!list.length;
  patnaEl('pk-carpick').innerHTML=list.length<2?'':
    '<label class="pk-l" for="pk-car" style="margin-top:0;">Кола</label><select class="pk-i" id="pk-car" onchange="patnaPickCar(this.value)">'+
      '<option value="">— избери кола —</option>'+
      list.map(function(c){return '<option value="'+c.id+'"'+(c.id===patnaCarId?' selected':'')+'>'+patnaEsc(patnaCarName(c))+'</option>';}).join('')+'</select>';
  patnaRenderLast();patnaRenderCarActs();
}
/* Под формата: „+ Друга кола“ и — само за временна — „Приключих с тази кола“. */
function patnaRenderCarActs(){
  var e=patnaEl('pk-car-acts'),c=patnaCar();if(!e)return;
  e.innerHTML=(c&&c.temporary&&c.active!==false?'<button type="button" class="pk-b line wide" id="pk-car-stop" onclick="patnaStopCar()">Приключих с тази кола</button>':'')+
    '<button type="button" class="pk-b line wide" id="pk-car-add" onclick="patnaAddCar()">+ Друга кола</button>';
}
function patnaDayScreen(){
  return (patnaTabCars('day').length?patnaDayHtml():PATNA_NOACT)+'<div id="pk-car-msg" role="status" hidden></div><div id="pk-car-acts"></div>';
}
/* Формата за деня се прерисува само ако се е появила или изчезнала активна кола. */
function patnaDaySync(){
  if(!!patnaEl('pk-km')===!!patnaTabCars('day').length)return;
  patnaShotKm='';patnaEl('pk-day').innerHTML=patnaDayScreen();patnaInitRoute();
}
function patnaCarsChanged(car,id,text){
  var i=0;
  while(i<patnaCars.length&&patnaCars[i].id!==car.id)i++;
  patnaCars[i]=car;
  patnaDaySync();
  patnaPickCar(id);patnaRenderCarPick();
  patnaMsg('pk-car-msg','ok',text);
}
function patnaAddCar(){
  if(patnaSaving||patnaOcrBusy)return;
  patnaModal('Друга кола','<p>Временна кола — докато караш нея вместо своята.</p>'+
    patnaField('pk-c-plate','Номер','','maxlength="20" autocapitalize="characters"')+patnaField('pk-c-make','Марка (по желание)','','maxlength="60"'),
    'Добави','main',function(){
      var plate=patnaVal('pk-c-plate');
      return plate?{action:'add_vehicle',plate:plate,make:patnaVal('pk-c-make')||null}:'Напиши номера на колата.';
    },'',function(d){
      patnaCarsChanged(d.vehicle,d.vehicle.id,'Добавена е '+d.vehicle.plate+'. '+(d.vehicle.open_day
        ?'Последният ѝ ден ('+patnaDM(d.vehicle.open_day)+') е без краен км — впиши го от „Месец“, преди да запишеш нов.'
        :'Въведи километража и запази деня.'));
    });
  patnaEl('pk-c-plate').focus();
}
function patnaStopCar(){
  var car=patnaCar();
  if(!car||patnaSaving||patnaOcrBusy)return;
  patnaModal('Приключване с '+car.plate,'<p>Записите остават. Месеца ѝ подай от „Месец“.</p>'+
    (car.open_day?patnaField('pk-c-end','Краен км за '+patnaDM(car.open_day),'','inputmode="numeric" maxlength="9"')+
      '<p class="pk-muted">Начален км: '+car.last_km+'</p>':''),
    'Приключих','main',function(){
      var req={action:'stop_vehicle',vehicle_id:car.id};
      if(!car.open_day)return req;
      req.end_km=patnaKm(patnaVal('pk-c-end'));
      if(req.end_km===null)return 'Попълни крайния км за '+patnaDM(car.open_day)+'.';
      return req.end_km<car.last_km?'Крайният км е по-малък от началния ('+car.last_km+').':req;
    },'',function(d){
      patnaDayCarId=null;
      var left=patnaCars.filter(function(c){return c.active!==false&&c.id!==car.id;});
      patnaCarsChanged(d.vehicle,left.length===1?left[0].id:!left.length&&patnaCars.length===1?car.id:null,'Приключено с '+car.plate+'. Подай месеца ѝ от „Месец“.');
    });
}
function patnaNavBtn(t,label,svg){
  var on=patnaTab===t;
  return '<button type="button" id="pk-tab-'+t+'"'+(on?' class="on"':'')+' aria-pressed="'+on+'" onclick="patnaShowTab(\''+t+'\')">'+patnaSvg(svg)+label+'</button>';
}
function patnaRenderShell(){
  var rep=!patnaAll?'':'<div id="pk-report" hidden>'+patnaReportHtml()+'</div>';
  var repBtn=!patnaAll?'':patnaNavBtn('report','Справка','<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 17v-3M12 17v-6M15 17v-2"/>');
  if(PATNA_EMBED){
    if(!patnaAll){patnaEmbedNote('Нямате достъп до справката за пътните книжки.');return;}
    patnaEl('pk-main').innerHTML=rep;
    patnaShowTab('report');
    return;
  }
  if(!patnaCars.length){
    /* Без кола: с право за всички — направо „Справка“, иначе — текстът. */
    patnaEl('pk-main').innerHTML=patnaAll?rep+'<div class="pk-nav" role="group" aria-label="Екран">'+repBtn+'</div>':PATNA_NOCAR;
    if(patnaAll)patnaShowTab('report');
    return;
  }
  patnaEl('pk-main').innerHTML=
    '<div class="pk-card" id="pk-carbox"><div id="pk-carpick"></div><div id="pk-carinfo" class="pk-carinfo"></div></div>'+
    '<div id="pk-day">'+patnaDayScreen()+'</div>'+
    '<div id="pk-month" hidden>'+patnaMonthHtml()+'</div>'+rep+
    '<div class="pk-nav'+(patnaAll?' three':'')+'" role="group" aria-label="Екран">'+
      patnaNavBtn('day','Днес','<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')+
      patnaNavBtn('month','Месец','<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>')+repBtn+'</div>';
  patnaRenderCarPick();
  patnaInitRoute();
}
function patnaRenderLast(){
  var c=patnaCar(),e=patnaEl('pk-carinfo');
  if(!e)return;
  e.innerHTML=!c?'':'<div class="pk-carid"><div class="pk-plate"><i>BG</i><b>'+patnaEsc(c.plate)+'</b></div>'+
      '<div class="pk-make">'+patnaEsc([c.make,c.temporary?'временна':'',c.active===false?'неактивна':''].filter(Boolean).join(' · '))+'</div></div>'+
    '<div class="pk-last" id="pk-last">'+(c.last_day?'Последно · '+patnaDM(c.last_day)+' <b>'+c.last_km+' км</b>':'Още няма записи')+'</div>';
  patnaKmHint();
}
function patnaPickCar(id){
  patnaCarId=id?Number(id):null;
  var c=patnaCar(),was=patnaDayCarId;
  if(!c||c.active!==false)patnaDayCarId=patnaCarId;
  /* Число от снимка на едната кола не остава за другата. */
  if(patnaShotKm&&patnaDayCarId!==was){
    if(patnaVal('pk-km')===patnaShotKm)patnaEl('pk-km').value='';
    patnaShotKm='';
  }
  patnaData=null;
  patnaMsg('pk-day-msg','ok','');
  if(!patnaOcrBusy)patnaMsg('pk-photo-msg','ok','');
  patnaMsg('pk-month-msg','ok','');
  patnaMsg('pk-car-msg','ok','');
  patnaRenderLast();patnaRenderCarActs();
  if(patnaTab==='month')patnaLoadMonth();else patnaRenderRoute();
}
function patnaShowTab(t){
  patnaTab=t;patnaPrintClear();patnaMsg('pk-car-msg','ok','');
  patnaEl('pk-app').className=t==='report'?'wide':'';
  /* Неактивна кола, избрана в „Месец“, не се пренася в „Днес“. */
  if(t==='day'){
    /* Една активна кола няма списък — „— избери кола —“ от „Месец“ не бива да я махне. */
    var act=patnaTabCars('day');
    if(!patnaDayCarId&&act.length===1)patnaDayCarId=act[0].id;
    patnaCarId=patnaDayCarId;
  }
  if(patnaEl('pk-carbox'))patnaRenderCarPick();
  ['day','month','report'].forEach(function(x){
    if(!patnaEl('pk-'+x))return;
    patnaEl('pk-'+x).hidden=x!==t;
    if(!patnaEl('pk-tab-'+x))return;   /* вграден: без лента */
    patnaEl('pk-tab-'+x).className=x===t?'on':'';
    patnaEl('pk-tab-'+x).setAttribute('aria-pressed',String(x===t));
  });
  window.scrollTo(0,0);
  if(t==='month'){patnaMsg('pk-month-msg','ok','');patnaLoadMonth();}
  else if(t==='report')patnaLoadReport();
  else patnaRenderRoute();
}
/* Колите наново от сървъра — след промяна в „Месец“ и след провалено добавяне / приключване (отговорът
   може да се е загубил). Въведеното във формата за деня остава. */
function patnaRefreshCars(){
  patnaApi({action:'my'}).then(function(d){
    (d.vehicles||[]).forEach(function(n){
      var c=patnaCars.filter(function(x){return x.id===n.id;})[0],k;
      if(!c)patnaCars.push(n);else for(k in n)c[k]=n[k];
    });
    var act=patnaTabCars('day');
    if(!act.some(function(c){return c.id===patnaDayCarId;}))patnaDayCarId=act.length===1?act[0].id:null;
    if(patnaTab==='day')patnaCarId=patnaDayCarId;
    patnaDaySync();patnaRenderCarPick();patnaRenderRoute();
  }).catch(function(){});
}

/* ── Екран „Днес“ ────────────────────────────────────────────────────── */
function patnaDayHtml(){
  patnaDayDefault=patnaSofia();
  return '<form class="pk-card" novalidate onsubmit="patnaSaveDay();return false;">'+
    '<label class="pk-l" for="pk-km">Километраж сутринта</label>'+
    '<div class="pk-kmrow"><input class="pk-i pk-km" id="pk-km" inputmode="numeric" autocomplete="off" maxlength="9" aria-describedby="pk-km-hint" oninput="patnaKmInput()">'+
    '<button type="button" class="pk-cam" id="pk-photo-btn" aria-label="Снимка на километража" onclick="patnaPhotoOpen()">'+
      patnaSvg('<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>')+'</button></div>'+
    '<input type="file" id="pk-photo" accept="image/*" capture="environment" onchange="patnaPhoto(this)" hidden>'+
    '<div id="pk-km-hint" class="pk-hint" hidden></div>'+
    '<div id="pk-photo-msg" role="status" hidden></div>'+
    '<div class="pk-from">от <button type="button" id="pk-from" onclick="patnaHomeCity()"></button> до</div>'+
    '<div class="pk-chips" id="pk-chips" role="group" aria-label="Дестинация"></div>'+
    '<div id="pk-to-box" hidden><label class="pk-l" for="pk-to">До</label>'+
      '<input class="pk-i" id="pk-to" list="pk-cities" autocomplete="off" maxlength="80" oninput="patnaAutoRoute()"></div>'+
    '<datalist id="pk-cities">'+patnaCityOptions()+'</datalist>'+
    '<label class="pk-l" for="pk-route">Маршрут</label>'+
    '<input class="pk-i" id="pk-route" autocomplete="off" maxlength="500" oninput="patnaRouteTouched=!!this.value.trim()">'+
    '<div class="pk-i pk-date"><span id="pk-date-txt"></span>'+
      '<input id="pk-date" type="date" aria-label="Дата" value="'+patnaDayDefault+'" max="'+patnaDayDefault+'" onchange="patnaDateText()"></div>'+
    '<div id="pk-day-msg" role="status" hidden></div>'+
    '<button class="pk-b main wide" id="pk-save" type="submit">Запази деня</button></form>';
}
function patnaDateText(){
  var e=patnaEl('pk-date');if(!e)return;
  var d=e.value,ok=/^\d{4}-\d{2}-\d{2}$/.test(d);
  patnaEl('pk-date-txt').textContent=!ok?'Избери дата':(d===patnaSofia()?'Днес':patnaWDay(d))+', '+patnaDMY(d);
}
/* „X км от последния запис“ — само показва; проверките при запис са на сървъра. */
function patnaKmHint(){
  var e=patnaEl('pk-km-hint'),c=patnaCar();if(!e)return;
  var km=patnaKm(patnaVal('pk-km')),last=c?c.last_km:null,shot=patnaEl('pk-photo-msg'),kind='',t='';
  if(km!==null&&typeof last==='number'){
    if(km<last){kind='low';t='По-малко от последния записан км';}
    else if(km>last+PATNA_JUMP){kind='high';t='Много над последния км — провери';}
    else{kind='ok';t=(km-last)+' км от последния запис';}
  }
  /* Предупреждението от снимката казва същото — не се повтаря. */
  if(!shot.hidden&&shot.textContent===t)t='';
  e.className='pk-hint '+kind;e.textContent=t;e.hidden=!t;
}
function patnaKmInput(){patnaShotKm='';patnaMsg('pk-photo-msg','ok','');patnaKmHint();}

/* ── Маршрут: „от <начален град> до“ + бутони с честите дестинации ──────── */
function patnaDests(){var c=patnaCar();return (c&&c.top_destinations)||[];}
/* Градът на колата → последното „От“ от този телефон → празно. */
function patnaFromCity(){
  var c=patnaCar();
  return (c&&c.home_city)||patnaStoreGet(PATNA_LAST,{}).from||'';
}
function patnaInitRoute(){
  patnaRouteTouched=false;patnaOtherOpen=false;patnaFrom=patnaFromCity();
  if(!patnaEl('pk-route'))return;
  var last=patnaStoreGet(PATNA_LAST,{});
  patnaEl('pk-to').value=last.to||'';
  if(last.route&&last.from===patnaFrom)patnaEl('pk-route').value=last.route;
  else patnaAutoRoute();
  patnaRenderRoute();patnaDateText();
}
function patnaRenderRoute(){
  if(!patnaEl('pk-route'))return;
  var from=patnaFromCity(),to=patnaVal('pk-to'),list=patnaDests(),hit=false;
  if(from!==patnaFrom){patnaFrom=from;patnaAutoRoute();}
  patnaEl('pk-from').textContent=from||'Избери начален град';
  var h=list.map(function(x,i){
    var on=!patnaOtherOpen&&patnaSame(x,to);if(on)hit=true;
    return '<button type="button"'+(on?' class="on"':'')+' aria-pressed="'+on+'" onclick="patnaDest('+i+')">'+patnaEsc(x)+'</button>';
  }).join('');
  var other=patnaOtherOpen||(!!to&&!hit);
  patnaEl('pk-chips').innerHTML=h+'<button type="button" id="pk-other"'+(other?' class="on"':'')+' aria-pressed="'+other+'" onclick="patnaOther()">+ друг</button>';
  patnaEl('pk-to-box').hidden=!other;
}
/* Бутонът е изричен избор — сменя и маршрут, писан на ръка. */
function patnaDest(i){
  patnaOtherOpen=false;patnaRouteTouched=false;
  patnaEl('pk-to').value=patnaDests()[i];
  patnaAutoRoute();patnaRenderRoute();
}
function patnaOther(){
  if(!patnaOtherOpen&&patnaEl('pk-to-box').hidden){patnaEl('pk-to').value='';patnaAutoRoute();}
  patnaOtherOpen=true;patnaRenderRoute();
  patnaEl('pk-to').focus();
}
function patnaHomeCity(){
  var car=patnaCar();
  if(!car){patnaMsg('pk-day-msg','err','Избери кола.');return;}
  var city='';
  patnaModal('Начален град',patnaField('pk-h-city','Град',patnaFrom,'list="pk-cities" maxlength="80"'),
    'Запази','main',function(){
      city=patnaVal('pk-h-city').replace(/\s+/g,' ');
      return city?{action:'set_home_city',vehicle_id:car.id,city:city}:'Напиши град.';
    },'',function(){
      car.home_city=city;
      patnaAddCities([city]);patnaEl('pk-cities').innerHTML=patnaCityOptions();
      patnaRenderRoute();
    });
  patnaEl('pk-h-city').focus();
}
function patnaCityOptions(){
  return patnaCities().map(function(c){return '<option value="'+patnaEsc(c)+'"></option>';}).join('');
}
/* Смяна на „От“ / „До“ сглобява маршрута наново, освен ако човекът го е писал сам. */
function patnaAutoRoute(){
  if(patnaRouteTouched)return;
  var a=patnaFrom,b=patnaVal('pk-to');
  patnaEl('pk-route').value=a&&b?a+' - '+b+' - '+a:'';
}
/* Страница, останала отворена през нощта: датата по подразбиране става новият ден. */
function patnaFreshDate(){
  var e=patnaEl('pk-date'),t=patnaSofia();
  if(!e||t===patnaDayDefault)return;
  if(e.value===patnaDayDefault)e.value=t;
  e.max=t;patnaDayDefault=t;
  patnaDateText();
}
/* Снимка на километража: смалява се тук, patna-api я разчита, числото влиза в
   полето. Нищо не се записва само — човекът натиска „Запази деня“. Докато се чака,
   полето и бутонът са заключени: иначе се записва старото число. */
function patnaPhotoOpen(){
  if(patnaOcrBusy||patnaSaving)return;
  var car=patnaCar();
  if(!car||car.active===false){patnaMsg('pk-photo-msg','err','Избери кола.');return;}
  patnaEl('pk-photo').click();
}
/* Най-дълга страна 1280 px, JPEG 0,85 → base64 без префикса. */
function patnaShrink(file){
  return new Promise(function(res,rej){
    var url=URL.createObjectURL(file),img=new Image();
    var bad=function(){URL.revokeObjectURL(url);rej({message:'Снимката не може да се отвори — въведи на ръка.'});};
    img.onerror=bad;
    img.onload=function(){
      try{
        var k=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
        c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);
        c.getContext('2d').drawImage(img,0,0,c.width,c.height);
        var b=c.toDataURL('image/jpeg',0.85).split(',')[1];
        if(!b)throw 0;
        URL.revokeObjectURL(url);
        res(b);
      }catch(e){bad();}
    };
    img.src=url;
  });
}
function patnaPhoto(input){
  var file=input.files&&input.files[0],car=patnaCar(),epoch=patnaEpoch;
  if(!file||!car||patnaOcrBusy||patnaSaving)return;
  var btn=patnaEl('pk-photo-btn'),km=patnaEl('pk-km'),save=patnaEl('pk-save');
  var lock=function(on){patnaOcrBusy=on;btn.disabled=save.disabled=km.readOnly=on;btn.className=on?'pk-cam busy':'pk-cam';};
  lock(true);
  patnaMsg('pk-photo-msg','info','Разпознавам…');
  patnaShrink(file).then(function(b){
    if(epoch!==patnaEpoch)throw {stale:true};
    return patnaApi({action:'ocr_km',vehicle_id:car.id,image:b});
  }).then(function(d){
    if(patnaDayCarId!==car.id)throw {message:'Колата е сменена — снимай пак.'};
    if(patnaKm(d.km)===null)throw {message:'Не успях да разчета — въведи на ръка'};
    lock(false);
    km.value=d.km;patnaShotKm=String(d.km);
    patnaMsg('pk-photo-msg',d.warning?'warn':'ok',d.warning||'Разчетено: '+d.km+' км. Провери и натисни „Запази деня“.');
    patnaKmHint();
  }).catch(function(e){
    if(e.stale||epoch!==patnaEpoch)return;
    lock(false);patnaMsg('pk-photo-msg','err',e.message||'Грешка — опитай пак.');patnaKmHint();
  });
  input.value='';   /* същата снимка пак да задейства onchange */
}
function patnaSaveDay(){
  if(patnaSaving||patnaOcrBusy)return;
  var err=function(m){patnaMsg('pk-day-msg','err',m);};
  var car=patnaCar(),km=patnaKm(patnaVal('pk-km')),day=patnaVal('pk-date');
  if(!car||car.active===false){err('Избери кола.');return;}
  if(km===null){err('Километражът трябва да е цяло число.');return;}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)){err('Избери дата.');return;}
  if(day>patnaSofia()){err('Не може да се въвежда бъдещ ден.');return;}
  var from=patnaFrom,to=patnaVal('pk-to'),route=patnaVal('pk-route');
  if(to&&!route){err(from?'Напиши маршрута.':'Избери начален град — маршрутът е празен.');return;}
  var btn=patnaEl('pk-save');
  patnaSaving=true;btn.disabled=true;btn.textContent='Записвам…';
  patnaMsg('pk-day-msg','ok','');
  var done=function(){patnaSaving=false;btn.disabled=false;btn.textContent='Запази деня';};
  patnaApi({action:'save_day',vehicle_id:car.id,day:day,start_km:km,route:route||null}).then(function(d){
    if(!d.entry)throw {message:'Неочакван отговор — провери в „Месец“ дали денят е записан.'};
    done();
    var t='Записано: '+km+' км на '+patnaDM(day)+'.';
    if(d.closed_day)t+=' Затворен е '+patnaDM(d.closed_day)+(typeof d.closed_km==='number'?': '+d.closed_km+' км':'')+'.';
    patnaMsg('pk-day-msg','ok',t);
    patnaEl('pk-km').value='';
    patnaMsg('pk-photo-msg','ok','');
    patnaRouteTouched=false;
    patnaAddCities([from,to]);
    patnaEl('pk-cities').innerHTML=patnaCityOptions();
    patnaStoreSet(PATNA_LAST,{from:from,to:to,route:route});
    if(!car.last_day||day>car.last_day){car.last_day=car.open_day=day;car.last_km=km;}
    patnaMsg('pk-car-msg','ok','');
    patnaRenderLast();
  }).catch(function(e){
    if(e.stale)return;
    done();err(e.message||'Грешка — опитай пак.');
  });
}

/* ── Екран „Месец“ ───────────────────────────────────────────────────── */
/* Заглавието с „‹ ›“ — общо за „Месец“ (pk-) и „Справка“ (pk-r-). */
function patnaMonthNav(p,fn){
  return '<div class="pk-mhead"><button type="button" class="pk-rnd" id="'+p+'prev" aria-label="Предишен месец" onclick="'+fn+'(-1)">‹</button>'+
    '<h2 id="'+p+'mname" aria-live="polite"></h2>'+
    '<button type="button" class="pk-rnd" id="'+p+'next" aria-label="Следващ месец" onclick="'+fn+'(1)">›</button></div>';
}
function patnaMonthHtml(){
  return patnaMonthNav('pk-','patnaStepMonth')+
    '<div id="pk-month-msg" role="status" style="margin:0 0 14px;" hidden></div><div id="pk-month-body"></div>';
}
function patnaAddMonth(m,n){
  var i=Number(m.slice(0,4))*12+Number(m.slice(5,7))-1+n,k=i%12+1;
  return Math.floor(i/12)+'-'+(k<10?'0':'')+k;
}
function patnaMonthHead(p,m){
  var cur=patnaSofia().slice(0,7);
  patnaEl(p+'mname').textContent=patnaMonthName(m);
  patnaEl(p+'next').disabled=m>=cur;
  patnaEl(p+'prev').disabled=m<=patnaAddMonth(cur,-PATNA_BACK);
}
function patnaStepMonth(n){
  patnaMonth=patnaAddMonth(patnaMonth,n);
  patnaMsg('pk-month-msg','ok','');patnaLoadMonth();
}
function patnaLoadMonth(){
  var body=patnaEl('pk-month-body'),seq=++patnaMonthSeq;
  patnaMonthHead('pk-',patnaMonth);
  if(!patnaCarId){body.innerHTML='<div class="pk-card">Избери кола.</div>';return;}
  body.innerHTML='<p class="pk-muted">Зареждам…</p>';
  patnaApi({action:'list',vehicle_id:patnaCarId,month:patnaMonth}).then(function(d){
    if(seq!==patnaMonthSeq)return;
    patnaData=d;patnaRenderMonth();
  }).catch(function(e){
    if(e.stale||seq!==patnaMonthSeq)return;
    patnaData=null;
    body.innerHTML='<div class="pk-err" role="alert">'+patnaEsc(e.message||'Грешка — опитай пак.')+'</div>'+
      '<button type="button" class="pk-b wide" onclick="patnaLoadMonth()">Опитай пак</button>';
  });
}
function patnaTile(id,label,n,cls){return '<div class="pk-tile'+(cls||'')+'"><b id="'+id+'">'+n+'</b>'+label+'</div>';}
function patnaRenderMonth(){
  /* Неактивна кола — само за четене; спряна временна — не, месецът ѝ чака подаване. */
  var car=patnaCar(),idle=!!car&&car.active===false&&!car.temporary;
  var d=patnaData,rows=d.rows||[],warn=d.warnings||[],open=!d.submitted&&!idle,total=0,list='',h='';
  rows.forEach(function(r){
    total+=r.km_driven||0;
    /* Докосване отваря реда: км, целият маршрут и — само ако може — бутоните. */
    list+='<details class="pk-row" name="pk-row"><summary><span class="day">'+patnaWDay(r.day)+' '+patnaDM(r.day)+'</span>'+
      '<span class="what">'+patnaEsc(patnaShortRoute(r.route))+(r.note?'<i>'+(r.route?' · ':'')+patnaEsc(r.note)+'</i>':'')+'</span>'+
      '<span class="km">'+(r.km_driven===null?'—':r.km_driven+' км')+'</span></summary>'+
      '<div class="pk-more"><div>'+r.start_km+' → '+(r.end_km===null?'—':r.end_km)+' км</div>'+(r.route?'<div>'+patnaEsc(r.route)+'</div>':'')+
      (open?'<div class="pk-acts"><button type="button" class="pk-b small" onclick="patnaEdit('+r.id+')">Редактирай</button>'+
        '<button type="button" class="pk-b small" onclick="patnaDelete('+r.id+')">Изтрий</button></div>':'')+'</div></details>';
  });
  if(idle)h+='<div class="pk-card" id="pk-idle">Колата е неактивна — книжката ѝ е само за четене.</div>';
  if(d.submitted)h+='<div class="pk-ok" id="pk-submitted" style="margin:0 0 14px;">'+patnaSentText(patnaSofia(new Date(d.submitted_at)),d.auto_closed)+'</div>';
  h+='<div class="pk-tiles">'+patnaTile('pk-total','Общо км',total)+patnaTile('pk-days','Дни',rows.length)+
    patnaTile('pk-gaps','Дупки',warn.length,warn.length?' gap':'')+'</div>';
  warn.forEach(function(w,i){
    var free=patnaDaysBetween(w.from_day,w.to_day).length;
    h+='<div class="pk-gap"><span>'+w.km+' км между '+patnaDM(w.from_day)+' и '+patnaDM(w.to_day)+
      (open&&!free?'. Няма свободен ден между тях — поправи км с „Редактирай“.':'')+'</span>'+
      (open&&free?'<button type="button" class="pk-b small" onclick="patnaFill('+i+')">Попълни</button>':'')+'</div>';
  });
  h+=rows.length?'<div class="pk-card pk-rows">'+list+'</div>':'<div class="pk-card">Няма записи за '+patnaMonthName(patnaMonth)+'.</div>';
  if(open)h+='<button type="button" class="pk-b line wide" style="margin-top:0;" onclick="patnaSubmit()">Подай месеца</button>';
  patnaEl('pk-month-body').innerHTML=h;
}
function patnaRow(id){
  var r=(patnaData&&patnaData.rows)||[];
  for(var i=0;i<r.length;i++)if(r[i].id===id)return r[i];
  return null;
}

/* ── Екран „Справка“: всички коли, само за четене ────────────────────── */
var PATNA_OPEN='НЕПОДАДЕН — данните може да се променят';
/* До 15-о число се гледа миналият месец — тогава се подават книжките. */
function patnaRepDefault(){
  var t=patnaSofia(),m=t.slice(0,7);
  return Number(t.slice(8))<=15?patnaAddMonth(m,-1):m;
}
function patnaReportHtml(){
  return patnaMonthNav('pk-r-','patnaRepStep')+
    '<div id="pk-r-msg" role="status" style="margin:0 0 14px;" hidden></div><div id="pk-r-body"></div>';
}
function patnaRepStep(n){patnaRepMonth=patnaAddMonth(patnaRepMonth,n);patnaLoadReport();}
function patnaLoadReport(){
  var body=patnaEl('pk-r-body'),seq=++patnaRepSeq,month=patnaRepMonth;
  patnaRep=null;patnaPrintClear();
  patnaMonthHead('pk-r-',month);patnaMsg('pk-r-msg','ok','');
  body.innerHTML='<p class="pk-muted">Зареждам…</p>';
  patnaApi({action:'report',month:month}).then(function(d){
    if(seq!==patnaRepSeq)return;
    patnaRep={month:month,vehicles:d.vehicles||[]};
    patnaRenderReport();
  }).catch(function(e){
    if(e.stale||seq!==patnaRepSeq)return;
    body.innerHTML='<div class="pk-err" role="alert">'+patnaEsc(e.message||'Грешка — опитай пак.')+'</div>'+
      '<button type="button" class="pk-b wide" onclick="patnaLoadReport()">Опитай пак</button>';
  });
}
/* patnaRepSum, patnaSentText, patnaXl* и помощните им са копирани текст в текст в
   supabase/functions/patna-monthly/xlsx-book.js (Excel-ът от писмото на 10-о число):
   промяна тук → и там, в същия комит. Тест: tests/patna-monthly-sync.test.js. */
/* auto — месецът е заключен от писмото на 10-о число, не е подаден от човека. */
function patnaSentText(day,auto){return (auto?'Заключен автоматично на ':'Подаден на ')+patnaDMY(day);}
function patnaPlate(c){return c.plate+(c.temporary?' (временна)':'');}
/* Едни и същи сборове за екрана, Excel и печата. */
function patnaRepSum(v){
  var s={rows:v.rows||[],warn:v.warnings||[],km:0,gap:0,sent:v.submitted?patnaSofia(new Date(v.submitted_at)):'',auto:!!v.auto_closed};
  s.rows.forEach(function(r){s.km+=r.km_driven||0;});
  s.warn.forEach(function(w){s.gap+=w.km;});
  return s;
}
function patnaRepCard(v,i){
  var c=v.vehicle,s=patnaRepSum(v),h='';
  s.warn.forEach(function(w){h+='<div class="pk-gap"><span>'+w.km+' км между '+patnaDM(w.from_day)+' и '+patnaDM(w.to_day)+'</span></div>';});
  s.rows.forEach(function(r){
    h+='<div class="pk-rr"><span class="day">'+patnaWDay(r.day)+' '+patnaDM(r.day)+'</span>'+
      '<span class="what">'+r.start_km+' → '+(r.end_km===null?'—':r.end_km)+'</span>'+
      '<span class="km">'+(r.km_driven===null?'—':r.km_driven+' км')+'</span>'+
      (r.route||r.note?'<div class="txt">'+patnaEsc([r.route,r.note].filter(Boolean).join(' · '))+'</div>':'')+'</div>';
  });
  h+=s.rows.length?'<div class="pk-rr sum"><span class="day">ОБЩО</span><span class="what"></span><span class="km">'+s.km+' км</span></div>'
    :'<p class="pk-muted">Няма записи за '+patnaMonthName(patnaRep.month)+'.</p>';
  return '<details class="pk-card pk-rep" name="pk-rep"><summary><span class="pk-carid"><span class="pk-plate"><i>BG</i><b>'+patnaEsc(c.plate)+'</b></span>'+
      '<span class="pk-make">'+patnaEsc(v.driver_name||'Без шофьор')+(c.temporary?' · временна':'')+(c.active===false?' · неактивна':'')+'</span></span>'+
    '<span class="pk-last"><b>'+s.km+' км</b>'+s.rows.length+(s.rows.length===1?' ден':' дни')+'</span>'+
    '<span class="pk-tags">'+(s.sent?(s.auto?'<span>Заключен автоматично на ':'<span class="ok">Подаден ')+patnaDM(s.sent)+'</span>':'<span>Неподаден</span>')+
      (s.gap?'<span class="gap">Дупки '+s.gap+' км</span>':'')+'</span></summary>'+
    '<div class="pk-repbody">'+h+'<button type="button" class="pk-b line wide" onclick="patnaPrint('+i+')">Печат</button></div></details>';
}
function patnaRenderReport(){
  var list=patnaRep.vehicles,km=0,sent=0,body=patnaEl('pk-r-body');
  if(!list.length){body.innerHTML='<div class="pk-card">Няма коли за '+patnaMonthName(patnaRep.month)+'.</div>';return;}
  list.forEach(function(v){var s=patnaRepSum(v);km+=s.km;if(s.sent&&!s.auto)sent++;});
  body.innerHTML='<div class="pk-tiles">'+patnaTile('pk-r-cars','Коли',list.length)+patnaTile('pk-r-km','Общо км',km)+
      patnaTile('pk-r-sent','Подадени',sent+' от '+list.length)+'</div>'+
    '<div class="pk-repacts"><button type="button" class="pk-b" id="pk-r-xls"'+(patnaExcelBusy?' disabled':'')+' onclick="patnaExcel()">Excel</button>'+
      '<button type="button" class="pk-b" id="pk-r-print" onclick="patnaPrint(-1)">Печат на всички</button></div>'+
    '<div class="pk-reps">'+list.map(patnaRepCard).join('')+'</div>';
}

/* ── „Справка“: Excel ────────────────────────────────────────────────── */
function patnaXlsx(){
  if(window.XLSX)return Promise.resolve(window.XLSX);
  return new Promise(function(res,rej){
    var s=document.createElement('script');
    var bad=function(){s.parentNode.removeChild(s);rej({shown:'Excel не се зареди — провери връзката и опитай пак.'});};
    s.src='https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.integrity='sha512-r22gChDnGvBylk90+2e/ycr3RVrDi8DIOkIGNhJlKfuyQM4tIRAI062MaV8sfjQKYVGjOBaZBOA87z+IhZE9DA==';
    s.crossOrigin='anonymous';
    s.onerror=bad;
    s.onload=function(){if(window.XLSX)res(window.XLSX);else bad();};
    document.head.appendChild(s);
  });
}
/* Истинска дата за Excel: дни от 30.12.1899, без часови пояс. */
function patnaXlDay(iso){return {t:'n',v:Date.parse(iso+'T00:00:00Z')/864e5+25569,z:'dd\\.mm\\.yyyy'};}
/* ОБЩО: формула над редовете from–to; без редове — 0. */
function patnaXlSum(col,from,to,v){return to<from?{t:'n',v:0}:{t:'n',v:v,f:'SUM('+col+from+':'+col+to+')'};}
/* Име на лист: до 31 знака, без \ / ? * [ ] :, без повторение. */
function patnaXlName(plate,used){
  var base=String(plate).replace(/[\\\/?*\[\]:]/g,'-').slice(0,27)||'Кола',n=base,i=2;
  while(used[n.toLowerCase()])n=base+' '+(i++);
  used[n.toLowerCase()]=1;
  return n;
}
function patnaXlBook(X,rep){
  var wb=X.utils.book_new(),used={'обобщение':1},sheets=[],km=0,days=0,gap=0;
  var sum=[['Кола','Марка','Шофьор','Км','Дни','Дупки (км)','Подаден']];
  var add=function(name,rows,cols){
    var ws=X.utils.aoa_to_sheet(rows);
    ws['!cols']=cols.map(function(w){return {wch:w};});
    X.utils.book_append_sheet(wb,ws,name);
  };
  rep.vehicles.forEach(function(v){
    var c=v.vehicle,s=patnaRepSum(v);
    km+=s.km;days+=s.rows.length;gap+=s.gap;
    sum.push([patnaPlate(c),c.make||'',v.driver_name||'',s.km,s.rows.length,s.gap,!s.sent?PATNA_OPEN:s.auto?patnaSentText(s.sent,true):patnaXlDay(s.sent)]);
    var a=[[[patnaPlate(c),c.make,v.driver_name].filter(Boolean).join(' · ')+' — '+patnaMonthName(rep.month)],
      [s.sent?patnaSentText(s.sent,s.auto):PATNA_OPEN],
      ['Дата','Начален км','Краен км','Изминати км','Маршрут','Бележка']];
    s.rows.forEach(function(r){a.push([patnaXlDay(r.day),r.start_km,r.end_km,r.km_driven,r.route||'',r.note||'']);});
    a.push(['ОБЩО',null,null,patnaXlSum('D',4,s.rows.length+3,s.km)]);
    sheets.push([patnaXlName(c.plate,used),a]);
  });
  var n=rep.vehicles.length+1;
  sum.push(['ОБЩО',null,null,patnaXlSum('D',2,n,km),patnaXlSum('E',2,n,days),patnaXlSum('F',2,n,gap)]);
  add('Обобщение',sum,[22,18,22,10,8,12,42]);
  sheets.forEach(function(x){add(x[0],x[1],[12,12,12,13,44,30]);});
  return wb;
}
function patnaExcel(){
  var rep=patnaRep,epoch=patnaEpoch;
  if(!rep||patnaExcelBusy)return;
  var lock=function(on){patnaExcelBusy=on;var b=patnaEl('pk-r-xls');if(b)b.disabled=on;};
  var name='Пътни книжки '+rep.month.slice(5)+'.'+rep.month.slice(0,4)+'.xlsx';
  lock(true);patnaMsg('pk-r-msg','info','Подготвям Excel…');
  patnaXlsx().then(function(X){
    if(epoch!==patnaEpoch)return;
    X.writeFile(patnaXlBook(X,rep),name);
    patnaMsg('pk-r-msg','ok','Готово: „'+name+'“.');
  }).catch(function(e){
    if(epoch!==patnaEpoch)return;
    patnaMsg('pk-r-msg','err',(e&&e.shown)||'Excel не се създаде — опитай пак.');
  }).then(function(){if(epoch===patnaEpoch)lock(false);});
}

/* ── „Справка“: печат ────────────────────────────────────────────────────
   Бланката е в #pk-print — вижда се само при печат. Остава до следващото
   зареждане: на телефон print() се връща, преди прегледът да е готов. */
function patnaPrintClear(){
  var e=patnaEl('pk-print');
  if(e)e.parentNode.removeChild(e);
  document.body.className='';
}
function patnaSheet(v,month){
  var c=v.vehicle,s=patnaRepSum(v);
  return '<section class="pk-sheet"><h1>ПЪТНА КНИЖКА — '+patnaMonthName(month)+'</h1>'+
    (s.sent?'':'<p class="open">'+PATNA_OPEN+'</p>')+
    '<p>Автомобил: <b>'+patnaEsc([c.make,patnaPlate(c)].filter(Boolean).join(' '))+'</b></p><p>Шофьор: <b>'+patnaEsc(v.driver_name||'—')+'</b></p>'+
    '<table><thead><tr><th>№</th><th>Дата</th><th>Начален км</th><th>Краен км</th><th>Изминати км</th><th>Път на движението</th></tr></thead><tbody>'+
    (s.rows.map(function(r,i){
      return '<tr><td>'+(i+1)+'</td><td>'+patnaDMY(r.day)+'</td><td class="n">'+r.start_km+'</td><td class="n">'+(r.end_km===null?'':r.end_km)+'</td>'+
        '<td class="n">'+(r.km_driven===null?'':r.km_driven)+'</td><td>'+patnaEsc(r.route||r.note)+'</td></tr>';
    }).join('')||'<tr><td colspan="6">Няма записи.</td></tr>')+'</tbody></table>'+
    '<p class="sum">ОБЩО ИЗМИНАТИ КМ: <b>'+s.km+'</b></p>'+
    '<div class="sign"><span>Съставил: ____________________</span><span>Подпис: ____________________</span></div></section>';
}
/* i — коя кола; -1 — всички, всяка на нова страница. */
function patnaPrint(i){
  if(!patnaRep)return;
  var month=patnaRep.month,list=i<0?patnaRep.vehicles:[patnaRep.vehicles[i]];
  patnaPrintClear();
  var e=document.createElement('div');
  e.id='pk-print';e.innerHTML=list.map(function(v){return patnaSheet(v,month);}).join('');
  document.body.appendChild(e);
  document.body.className='pk-printing';
  window.print();
}

/* ── Модал: един за редакция, изтриване, попълване и подаване ────────────
   onOk връща заявката за patna-api или текст на грешка. confirm() не се ползва.
   after — какво става след успех; без него се презарежда месецът. */
function patnaModal(title,body,okText,okClass,onOk,doneText,after){
  patnaModalOk={fn:onOk,done:doneText,after:after};
  patnaEl('pk-modal').innerHTML='<div class="pk-box" role="dialog" aria-modal="true" aria-labelledby="pk-m-title"><h2 id="pk-m-title">'+patnaEsc(title)+'</h2>'+
    '<form onsubmit="patnaModalSend();return false;">'+body+'<div id="pk-m-err" role="alert" hidden></div><div class="pk-acts">'+
    '<button type="button" class="pk-b" id="pk-m-cancel" onclick="patnaCloseModal()">Отказ</button>'+
    '<button type="submit" class="pk-b '+okClass+'" id="pk-m-ok">'+okText+'</button></div></form></div>';
  patnaEl('pk-modal').hidden=false;
  patnaEl('pk-m-cancel').focus();
}
function patnaCloseModal(){
  if(patnaModalBusy)return;
  patnaModalOk=null;
  patnaEl('pk-modal').hidden=true;
  patnaEl('pk-modal').innerHTML='';
}
function patnaModalSend(){
  if(patnaModalBusy||!patnaModalOk)return;
  var m=patnaModalOk,req=m.fn();
  if(typeof req==='string'){patnaMsg('pk-m-err','err',req);return;}
  var lock=function(on){patnaModalBusy=on;patnaEl('pk-m-ok').disabled=on;patnaEl('pk-m-cancel').disabled=on;};
  lock(true);patnaMsg('pk-m-err','err','');
  patnaApi(req).then(function(d){
    lock(false);patnaCloseModal();
    if(m.after){m.after(d);return;}
    patnaMsg('pk-month-msg','ok',m.done);
    patnaLoadMonth();patnaRefreshCars();
  }).catch(function(e){
    if(e.stale)return;
    lock(false);patnaMsg('pk-m-err','err',e.message||'Грешка — опитай пак.');
    if(req.action==='add_vehicle'||req.action==='stop_vehicle')patnaRefreshCars();
  });
}
function patnaField(id,label,val,attrs){
  return '<label class="pk-l" for="'+id+'">'+label+'</label><input class="pk-i" id="'+id+'" autocomplete="off" value="'+patnaEsc(val)+'" '+(attrs||'')+'>';
}
function patnaEdit(id){
  var r=patnaRow(id);if(!r)return;
  patnaModal('Редакция на '+patnaDM(r.day),
    patnaField('pk-e-start','Начален км',r.start_km,'inputmode="numeric" maxlength="9"')+
    patnaField('pk-e-end','Краен км',r.end_km,'inputmode="numeric" maxlength="9"')+
    patnaField('pk-e-route','Маршрут',r.route,'maxlength="500"')+
    patnaField('pk-e-note','Бележка',r.note,'maxlength="500"'),
    'Запази','main',function(){
      var s=patnaKm(patnaVal('pk-e-start')),raw=patnaVal('pk-e-end'),e=raw===''?null:patnaKm(raw);
      if(s===null||(raw!==''&&e===null))return 'Километрите трябва да са цели числа.';
      return {action:'edit_day',id:id,start_km:s,end_km:e,route:patnaVal('pk-e-route')||null,note:patnaVal('pk-e-note')||null};
    },'Записано: '+patnaDM(r.day)+'.');
}
function patnaDelete(id){
  var r=patnaRow(id);if(!r)return;
  patnaModal('Изтриване на '+patnaDM(r.day),'<p>Записът за '+patnaDMY(r.day)+' ('+r.start_km+' км) ще бъде изтрит. Не може да се върне.</p>',
    'Изтрий','red',function(){return {action:'delete_day',id:id};},'Изтрит е записът за '+patnaDM(r.day)+'.');
}
function patnaFill(i){
  var w=patnaData&&patnaData.warnings[i];if(!w)return;
  var car=patnaCarId;
  patnaModal('Попълване на '+w.km+' км',
    patnaField('pk-f-start','Начален км',w.start_km,'readonly')+
    patnaField('pk-f-end','Краен км',w.end_km,'readonly')+
    '<label class="pk-l" for="pk-f-day">Дата</label><select class="pk-i" id="pk-f-day">'+
      patnaDaysBetween(w.from_day,w.to_day).map(function(x){return '<option value="'+x+'">'+patnaDMY(x)+'</option>';}).join('')+'</select>'+
    patnaField('pk-f-route','Маршрут','','maxlength="500"'),
    'Запази','main',function(){
      return {action:'fill_gap',vehicle_id:car,day:patnaVal('pk-f-day'),start_km:w.start_km,end_km:w.end_km,route:patnaVal('pk-f-route')||null};
    },'Записано: попълнени са '+w.km+' км.');
}
function patnaSubmit(){
  var car=patnaCarId,month=patnaMonth;
  patnaModal('Подаване на '+patnaMonthName(month),'<p>След подаването не можеш да променяш месеца.</p>',
    'Подай','main',function(){return {action:'submit_month',vehicle_id:car,month:month};},'Месецът е подаден.');
}

/* ── Старт ───────────────────────────────────────────────────────────── */
document.addEventListener('visibilitychange',function(){if(!document.hidden)patnaFreshDate();});
if(PATNA_EMBED)document.querySelector('.pk-top').hidden=true;
patnaSession=PATNA_EMBED?patnaEmbedSession():patnaSessionLoad();
if(patnaSession)patnaStart();else patnaShowLogin();
