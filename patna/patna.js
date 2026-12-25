/* ═══ ПЪТНА КНИЖКА — отделна страница (етап 2а, 24.12.2026) ═══════════════
   Самостоятелно приложение: не зарежда нищо от портала и порталът не зарежда
   него. Данните — само през едж функцията patna-api; входът — през auth-login.

   Пропускът е в sessionStorage (patna_session), никога в localStorage; паролата
   живее само в полето и в тялото на заявката. В localStorage са само градовете
   и последният маршрут.

   401 от patna-api → формата за вход излиза НАД екрана (нищо под нея не се
   прерисува, въведеното остава) и заявката се повтаря след входа. Влезе ли
   друг човек — всичко се нулира и нищо не се повтаря.
   Тест: tests/patna-page.test.js. */
var PATNA_URL='https://xiwkdiqqplgdcrkewgtv.supabase.co',PATNA_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhpd2tkaXFxcGxnZGNya2V3Z3R2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1NTA5MjYsImV4cCI6MjA5NTEyNjkyNn0.aOlvvQI6x5wS60iH7rMDD7j_Go9FMP1YkWrLnfeL0CA';
var PATNA_SKEY='patna_session',PATNA_CITIES='patna_cities',PATNA_LAST='patna_last_route';
var PATNA_DEF_CITIES=['Димитровград','Кърджали','Раднево','Хасково','Стара Загора','Пловдив','Трявна','Троян'];
var PATNA_MONTHS=['януари','февруари','март','април','май','юни','юли','август','септември','октомври','ноември','декември'];
var PATNA_WRITES={save_day:1,edit_day:1,delete_day:1,fill_gap:1,submit_month:1};

var patnaSession=null;      /* {token,email} */
var patnaEpoch=0;           /* сменя се при изход / друг човек — закъснял отговор се изхвърля */
var patnaRelog=null;        /* {promise,resolve,reject} — един вход за всички чакащи заявки */
var patnaLoginBusy=false;
var patnaCars=[],patnaCarId=null,patnaDayCarId=null,  /* в „Днес“ — само активна; в „Месец“ — и неактивна */
    patnaTab='day';
var patnaDayDefault='',patnaRouteTouched=false,patnaSaving=false,patnaOcrBusy=false;
var patnaMonth='',patnaData=null,patnaMonthSeq=0;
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
  e.className=kind==='ok'?'pk-ok':kind==='warn'?'pk-warn':'pk-err';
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
  try{
    if(patnaSession)sessionStorage.setItem(PATNA_SKEY,JSON.stringify(patnaSession));
    else sessionStorage.removeItem(PATNA_SKEY);
  }catch(e){}
}
function patnaSessionLoad(){
  try{var x=JSON.parse(sessionStorage.getItem(PATNA_SKEY));return x&&x.token&&x.email?x:null;}catch(e){return null;}
}
function patnaShowLogin(note){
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
  patnaSaving=false;patnaOcrBusy=false;patnaModalBusy=false;patnaCloseModal();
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
    patnaCars=d.vehicles||[];
    var act=patnaTabCars('day');
    patnaCarId=patnaDayCarId=act.length===1?act[0].id:(!act.length&&patnaCars.length===1?patnaCars[0].id:null);
    patnaMonth=patnaSofia().slice(0,7);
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
function patnaCarName(c){return c.plate+(c.make?' · '+c.make:'')+(c.active===false?' — неактивна':'');}
function patnaTabCars(tab){return tab==='day'?patnaCars.filter(function(c){return c.active!==false;}):patnaCars;}
var PATNA_NOCAR='<div class="pk-card" id="pk-nocar">Нямате кола в Пътна книжка — пишете на администратора.</div>';
function patnaRenderCarPick(){
  var list=patnaTabCars(patnaTab);
  patnaEl('pk-carbox').hidden=!list.length;
  patnaEl('pk-carpick').innerHTML=list.length===1
    ?'<div id="pk-car-one"><b>'+patnaEsc(patnaCarName(list[0]))+'</b></div>'
    :'<label class="pk-l" for="pk-car">Кола</label><select class="pk-i" id="pk-car" onchange="patnaPickCar(this.value)">'+
      '<option value="">— избери кола —</option>'+
      list.map(function(c){return '<option value="'+c.id+'"'+(c.id===patnaCarId?' selected':'')+'>'+patnaEsc(patnaCarName(c))+'</option>';}).join('')+'</select>';
  patnaRenderLast();
}
function patnaRenderShell(){
  if(!patnaCars.length){
    patnaEl('pk-main').innerHTML=PATNA_NOCAR;
    return;
  }
  patnaEl('pk-main').innerHTML=
    '<div class="pk-card" id="pk-carbox"><div id="pk-carpick"></div><div id="pk-last" class="pk-muted" style="margin-top:6px;"></div></div>'+
    '<div class="pk-tabs"><button type="button" id="pk-tab-day" class="on" onclick="patnaShowTab(\'day\')">Днес</button>'+
    '<button type="button" id="pk-tab-month" onclick="patnaShowTab(\'month\')">Месец</button></div>'+
    '<div id="pk-day">'+(patnaTabCars('day').length?patnaDayHtml():PATNA_NOCAR)+'</div>'+
    '<div id="pk-month" hidden>'+patnaMonthHtml()+'</div>';
  patnaRouteTouched=false;
  patnaRenderCarPick();
}
function patnaRenderLast(){
  var c=patnaCar(),e=patnaEl('pk-last');
  if(!e)return;
  e.textContent=!c?'':(c.last_day?'Последно записан: '+c.last_km+' км на '+patnaDMY(c.last_day):'Още няма записи за тази кола.');
}
function patnaPickCar(id){
  patnaCarId=id?Number(id):null;
  var c=patnaCar(),was=patnaDayCarId,shot=patnaEl('pk-photo-msg');
  if(!c||c.active!==false)patnaDayCarId=patnaCarId;
  /* Число от снимка на едната кола не остава за другата. */
  if(shot&&!shot.hidden&&shot.className!=='pk-err'&&patnaDayCarId!==was)patnaEl('pk-km').value='';
  patnaData=null;
  patnaMsg('pk-day-msg','ok','');
  patnaMsg('pk-photo-msg','ok','');
  patnaMsg('pk-month-msg','ok','');
  patnaRenderLast();
  if(patnaTab==='month')patnaLoadMonth();
}
function patnaShowTab(t){
  patnaTab=t;
  /* Неактивна кола, избрана в „Месец“, не се пренася в „Днес“. */
  if(t==='day')patnaCarId=patnaDayCarId;
  patnaRenderCarPick();
  ['day','month'].forEach(function(x){
    patnaEl('pk-'+x).hidden=x!==t;
    patnaEl('pk-tab-'+x).className=x===t?'on':'';
  });
  if(t==='month'){patnaMsg('pk-month-msg','ok','');patnaLoadMonth();}
}
/* Последният км след промяна в „Месец“ — без да се пипа формата за деня. */
function patnaRefreshCars(){
  patnaApi({action:'my'}).then(function(d){
    (d.vehicles||[]).forEach(function(n){
      patnaCars.forEach(function(c){if(c.id===n.id){c.last_km=n.last_km;c.last_day=n.last_day;}});
    });
    patnaRenderLast();
  }).catch(function(){});
}

/* ── Екран „Днес“ ────────────────────────────────────────────────────── */
function patnaDayHtml(){
  var last=patnaStoreGet(PATNA_LAST,{});
  patnaDayDefault=patnaSofia();
  return '<form class="pk-card" novalidate onsubmit="patnaSaveDay();return false;">'+
    '<label class="pk-l" for="pk-km">Километраж</label>'+
    '<div class="pk-kmrow"><input class="pk-i pk-km" id="pk-km" inputmode="numeric" autocomplete="off" maxlength="9" oninput="patnaMsg(\'pk-photo-msg\',\'ok\',\'\')">'+
    '<button type="button" class="pk-b" id="pk-photo-btn" onclick="patnaPhotoOpen()">📷 Снимка</button></div>'+
    '<input type="file" id="pk-photo" accept="image/*" capture="environment" onchange="patnaPhoto(this)" hidden>'+
    '<div id="pk-photo-msg" role="status" hidden></div>'+
    '<label class="pk-l" for="pk-date">Дата</label>'+
    '<input class="pk-i" id="pk-date" type="date" value="'+patnaDayDefault+'" max="'+patnaDayDefault+'">'+
    '<div class="pk-two">'+
      '<div><label class="pk-l" for="pk-from">От</label><input class="pk-i" id="pk-from" list="pk-cities" autocomplete="off" maxlength="80" oninput="patnaAutoRoute()" value="'+patnaEsc(last.from)+'"></div>'+
      '<div><label class="pk-l" for="pk-to">До</label><input class="pk-i" id="pk-to" list="pk-cities" autocomplete="off" maxlength="80" oninput="patnaAutoRoute()" value="'+patnaEsc(last.to)+'"></div>'+
    '</div>'+
    '<datalist id="pk-cities">'+patnaCityOptions()+'</datalist>'+
    '<label class="pk-l" for="pk-route">Пълен маршрут</label>'+
    '<input class="pk-i" id="pk-route" autocomplete="off" maxlength="500" oninput="patnaRouteTouched=!!this.value.trim()" value="'+patnaEsc(last.route)+'">'+
    '<div id="pk-day-msg" role="status" hidden></div>'+
    '<button class="pk-b main wide" id="pk-save" type="submit">Запази</button></form>';
}
function patnaCityOptions(){
  return patnaCities().map(function(c){return '<option value="'+patnaEsc(c)+'"></option>';}).join('');
}
/* Смяна на „От“ / „До“ сглобява маршрута наново, освен ако човекът го е писал сам. */
function patnaAutoRoute(){
  if(patnaRouteTouched)return;
  var a=patnaVal('pk-from'),b=patnaVal('pk-to');
  patnaEl('pk-route').value=a&&b?a+' - '+b+' - '+a:'';
}
/* Страница, останала отворена през нощта: датата по подразбиране става новият ден. */
function patnaFreshDate(){
  var e=patnaEl('pk-date'),t=patnaSofia();
  if(!e||t===patnaDayDefault)return;
  if(e.value===patnaDayDefault)e.value=t;
  e.max=t;patnaDayDefault=t;
}
/* Снимка на километража: смалява се тук, patna-api я разчита, числото влиза в
   полето. Нищо не се записва само — човекът натиска „Запази“. Докато се чака,
   полето и „Запази“ са заключени: иначе се записва старото число. */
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
  var lock=function(on){patnaOcrBusy=on;btn.disabled=save.disabled=km.readOnly=on;btn.textContent=on?'Разпознавам…':'📷 Снимка';};
  lock(true);
  patnaMsg('pk-photo-msg','ok','');
  patnaShrink(file).then(function(b){
    if(epoch!==patnaEpoch)throw {stale:true};
    return patnaApi({action:'ocr_km',vehicle_id:car.id,image:b});
  }).then(function(d){
    if(patnaDayCarId!==car.id)throw {message:'Колата е сменена — снимай пак.'};
    if(patnaKm(d.km)===null)throw {message:'Не успях да разчета — въведи на ръка'};
    lock(false);
    km.value=d.km;
    patnaMsg('pk-photo-msg',d.warning?'warn':'ok',d.warning||'Разчетено: '+d.km+' км. Провери и натисни „Запази“.');
  }).catch(function(e){
    if(e.stale||epoch!==patnaEpoch)return;
    lock(false);patnaMsg('pk-photo-msg','err',e.message||'Грешка — опитай пак.');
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
  var from=patnaVal('pk-from'),to=patnaVal('pk-to'),route=patnaVal('pk-route');
  var btn=patnaEl('pk-save');
  patnaSaving=true;btn.disabled=true;btn.textContent='Записвам…';
  patnaMsg('pk-day-msg','ok','');
  var done=function(){patnaSaving=false;btn.disabled=false;btn.textContent='Запази';};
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
    if(!car.last_day||day>car.last_day){car.last_day=day;car.last_km=km;}
    patnaRenderLast();
  }).catch(function(e){
    if(e.stale)return;
    done();err(e.message||'Грешка — опитай пак.');
  });
}

/* ── Екран „Месец“ ───────────────────────────────────────────────────── */
function patnaMonthHtml(){
  var cur=patnaSofia().slice(0,7),y=Number(cur.slice(0,4)),m=Number(cur.slice(5,7)),o='';
  for(var i=0;i<24;i++){
    var k=y+'-'+(m<10?'0':'')+m;
    o+='<option value="'+k+'"'+(k===patnaMonth?' selected':'')+'>'+patnaMonthName(k)+'</option>';
    m--;if(!m){m=12;y--;}
  }
  return '<div class="pk-card"><label class="pk-l" for="pk-msel">Месец</label>'+
    '<select class="pk-i" id="pk-msel" onchange="patnaPickMonth(this.value)">'+o+'</select>'+
    '<div id="pk-month-msg" role="status" hidden></div></div><div id="pk-month-body"></div>';
}
function patnaPickMonth(m){patnaMonth=m;patnaMsg('pk-month-msg','ok','');patnaLoadMonth();}
function patnaLoadMonth(){
  var body=patnaEl('pk-month-body'),seq=++patnaMonthSeq;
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
function patnaRenderMonth(){
  /* Неактивна кола — само за четене. */
  var car=patnaCar(),idle=!!car&&car.active===false;
  var d=patnaData,rows=d.rows||[],open=!d.submitted&&!idle,total=0,h='';
  if(idle)h+='<div class="pk-card" id="pk-idle">Колата е неактивна — книжката ѝ е само за четене.</div>';
  (d.warnings||[]).forEach(function(w,i){
    var free=patnaDaysBetween(w.from_day,w.to_day).length;
    h+='<div class="pk-gap"><span>⚠️ '+patnaEsc(w.text)+(open&&!free?'. Няма свободен ден между тях — поправи км с „Редактирай“.':'')+'</span>'+
      (open&&free?'<button type="button" class="pk-b small" onclick="patnaFill('+i+')">Попълни</button>':'')+'</div>';
  });
  if(d.submitted)h+='<div class="pk-ok" id="pk-submitted" style="margin:0 0 12px;">Подаден на '+patnaDMY(patnaSofia(new Date(d.submitted_at)))+'</div>';
  h+='<div class="pk-card">';
  if(!rows.length)h+='<p>Няма записи за '+patnaMonthName(patnaMonth)+'.</p>';
  else{
    h+='<table class="pk-t"><thead><tr><th>Дата</th><th class="n">Нач. км</th><th class="n">Кр. км</th><th class="n">Изминати</th><th>Маршрут</th><th>Бележка</th>'+(open?'<th></th>':'')+'</tr></thead><tbody>';
    rows.forEach(function(r){
      total+=r.km_driven||0;
      h+='<tr><td class="day full">'+patnaDM(r.day)+'</td>'+
        '<td class="n" data-l="Нач. км">'+r.start_km+'</td>'+
        '<td class="n" data-l="Кр. км">'+(r.end_km===null?'—':r.end_km)+'</td>'+
        '<td class="n" data-l="Изминати">'+(r.km_driven===null?'—':r.km_driven)+'</td>'+
        '<td class="full'+(r.route?'':' none')+'">'+patnaEsc(r.route)+'</td>'+
        '<td class="full pk-muted'+(r.note?'':' none')+'">'+patnaEsc(r.note)+'</td>'+
        (open?'<td class="act full"><button type="button" class="pk-b small" onclick="patnaEdit('+r.id+')">Редактирай</button> '+
          '<button type="button" class="pk-b small" onclick="patnaDelete('+r.id+')">Изтрий</button></td>':'')+'</tr>';
    });
    h+='</tbody><tfoot><tr><td colspan="3" class="full">ОБЩО</td><td class="n" id="pk-total">'+total+' км</td><td colspan="'+(open?3:2)+'" class="none"></td></tr></tfoot></table>';
  }
  h+='</div>';
  if(open)h+='<button type="button" class="pk-b main wide" style="margin-top:0;" onclick="patnaSubmit()">Подай месеца</button>';
  patnaEl('pk-month-body').innerHTML=h;
}
function patnaRow(id){
  var r=(patnaData&&patnaData.rows)||[];
  for(var i=0;i<r.length;i++)if(r[i].id===id)return r[i];
  return null;
}

/* ── Модал: един за редакция, изтриване, попълване и подаване ────────────
   onOk връща заявката за patna-api или текст на грешка. confirm() не се ползва. */
function patnaModal(title,body,okText,okClass,onOk,doneText){
  patnaModalOk={fn:onOk,done:doneText};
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
  patnaApi(req).then(function(){
    lock(false);patnaCloseModal();
    patnaMsg('pk-month-msg','ok',m.done);
    patnaLoadMonth();patnaRefreshCars();
  }).catch(function(e){
    if(e.stale)return;
    lock(false);patnaMsg('pk-m-err','err',e.message||'Грешка — опитай пак.');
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
patnaSession=patnaSessionLoad();
if(patnaSession)patnaStart();else patnaShowLogin();
