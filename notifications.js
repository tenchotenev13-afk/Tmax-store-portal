/* notifications.js — Банери, брояч, звук, polling
   Зарежда се ПОСЛЕДНО — след всички модули.
   Редактирай САМО тук когато правиш промени по нотификациите. */

var _lastT=0,_lastC=0,_poll=null,_notifShown=false;

/* Нови клиентски заявки за изпълнение, хванати от звънеца през тази сесия и
   още в статус „Изчаква". Картата в банера брои САМО тях — не цялата опашка
   на обекта (Троян има 26 чакащи; „26 нови" би било лъжа). Нулира се в
   startPolling() и при затваряне на картата. */
var _coNewForMe={};
/* Пълните редове на тези заявки — за да може кликът по известието да отвори
   модала дори когато заявката не е в заредения clientOrders. coFindOrder()
   в client-orders.js ги чете през typeof. */
var _coNotifyRows={};

/* Баджът на таба „Клиентски" НЕ съществува в index.html — изтрит е на
   19.06.2026 (a6dbbf0) при редизайна на табовете с иконки, и оттогава
   updateBadges() го търсеше, получаваше null и мълчеше. Затова се създава тук,
   по модела на sdTabBadgeEl() в stock-differences.js. */
function coTabBadgeEl(){
  var tab=document.getElementById('tab-client');
  if(!tab)return null;
  var b=document.getElementById('badge-client');
  if(!b){
    if(!tab.style.position)tab.style.position='relative';
    b=document.createElement('span');
    b.id='badge-client';
    b.style.cssText='position:absolute;top:2px;right:4px;min-width:16px;height:16px;padding:0 4px;'+
      'background:#dc2626;color:#fff;border-radius:20px;font-size:10px;font-weight:700;line-height:16px;'+
      'text-align:center;display:none;pointer-events:none;box-shadow:0 0 0 2px #0f172a;';
    tab.appendChild(b);
  }
  return b;
}

function updateBadges(){
  var tU=transportOrders.filter(function(o){return o._status==='overdue'||o._status==='today';}).length;
  /* Клиентски: просрочени/днешни (както беше) + чакащи, на които съм
     изпълнител. ИЛИ, не сбор — заявка, която е и просрочена, и за мен, се
     брои веднъж. _isFulfiller идва от coIsMineToFulfill() в loadClientOrders.
     Предикатът е coBadgeMatch() (client-orders.js) — ЕДИН с банера над
     таблицата (coWaitBannerHtml), за да не се разминат (09.11.2026). */
  var cU=clientOrders.filter(coBadgeMatch).length;
  /* badge-transport го няма в index.html по същата причина като badge-client;
     транспортът е извън тази промяна и редът стои както е. */
  var bt=document.getElementById('badge-transport');
  var bc=coTabBadgeEl();
  if(bt){if(tU>0){bt.textContent=tU;bt.style.display='inline';}else bt.style.display='none';}
  if(bc){if(cU>0){bc.textContent=cU>99?'99+':String(cU);bc.style.display='block';}else bc.style.display='none';}
  coRenderWaitBanner();
  coRenderNewForMeCard();
}

/* ── Картата „N нови заявки за изпълнение" в банера ──
   Стои, докато човек не я затвори или докато заявките в нея не сменят статуса
   си. Преизчислява се от updateBadges(), тоест след всяко презареждане на
   clientOrders — затова промяната на статус я смалява сама. Заявка, която
   още не е в clientOrders (напр. извън филтъра на регионален профил), се
   пази — не знаем статуса ѝ, а да изчезне без причина е по-лошо. */
function coRenderNewForMeCard(){
  var ids=Object.keys(_coNewForMe);
  if(ids.length&&typeof clientOrders!=='undefined'&&clientOrders){
    ids.forEach(function(id){
      var o=clientOrders.find(function(x){return String(x.id)===String(id);});
      if(o&&o.status!=='pending')delete _coNewForMe[id];
    });
    ids=Object.keys(_coNewForMe);
  }
  var banner=document.getElementById('notif-banner');
  var card=document.getElementById('co-new-card');
  if(!ids.length){if(card)card.remove();return;}
  if(!banner)return;
  var n=ids.length;
  var html='<div class="notif-icon">📥</div><div class="notif-text">'+
    '<div class="notif-title">'+n+(n===1?' нова заявка':' нови заявки')+' за изпълнение</div>'+
    '<div class="notif-sub">Постъпили, докато порталът е отворен — още в „Изчаква".</div></div>'+
    '<button onclick="coShowNewForMe()" style="border:none;background:#2563eb;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;">Виж →</button>'+
    '<span class="notif-close" onclick="coDismissNewForMe()">✕</span>';
  if(card){card.innerHTML=html;}
  else{
    card=document.createElement('div');
    card.className='notif-card info';
    card.id='co-new-card';
    card.innerHTML=html;
    banner.insertBefore(card,banner.firstChild);
  }
  banner.style.display='block';
}
/* „Виж →": таб Клиентски, филтър Изчаква, скрол до първата нова заявка.
   Скролът минава през съществуващия механизъм _coHighlightId на
   renderClientOrders() — не втори. */
function coShowNewForMe(){
  var ids=Object.keys(_coNewForMe);
  if(ids.length)window._coHighlightId=ids[0];
  showModule('client');
  var btns=document.querySelectorAll('#co-filters .filter-btn');
  var pend=null;
  for(var i=0;i<btns.length;i++){if(/filterOrders\('pending'/.test(btns[i].getAttribute('onclick')||'')){pend=btns[i];break;}}
  if(typeof filterOrders==='function')filterOrders('pending',pend);
}
function coDismissNewForMe(){
  _coNewForMe={};
  var card=document.getElementById('co-new-card');if(card)card.remove();
}

/* Кликаемо известие за нова заявка. НЕ е toast() от shared.js: онзи е общ за
   целия портал, само текст и изчезва след 2,5 сек — кликът би се закачил за
   следващото, чуждо съобщение. Този е собствен елемент и стои 8 сек.
   hover и onClick са по избор - без тях поведението е това за клиентските
   заявки ("Отвори заявката" -> openClientOrderDetail). Разлики подава свои:
   друг текст и превключване на таба. onclick се задава наново при всяко
   извикване, тоест следващото известие за заявка си връща стандартния клик. */
function coNotifyToast(text,id,hover,onClick){
  var t=document.getElementById('co-toast');
  if(!t){
    t=document.createElement('div');
    t.id='co-toast';
    t.style.cssText='position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:300;'+
      'background:#2563eb;color:#fff;padding:11px 18px;border-radius:10px;font-size:13px;font-weight:500;'+
      'box-shadow:0 6px 20px rgba(0,0,0,.25);cursor:pointer;max-width:92vw;display:none;';
    document.body.appendChild(t);
  }
  t.textContent=text;
  t.setAttribute('data-id',id||'');
  t.title=hover||'Отвори заявката';
  t.onclick=function(){
    var oid=t.getAttribute('data-id');
    t.style.display='none';
    if(typeof onClick==='function'){onClick();return;}
    if(oid&&typeof openClientOrderDetail==='function')openClientOrderDetail(oid);
  };
  t.style.display='block';
  if(t._hideTimer)clearTimeout(t._hideTimer);
  t._hideTimer=setTimeout(function(){t.style.display='none';},8000);
}

/* Провал на kasa-api в банера: червен toast + карта — мълчанието би
   значило „няма върнат отчет / няма разминаване“, а това не е проверено.
   Двете карти делят една заявка, затова и една грешка — показва се веднъж. */
function notifKasaApiFail(e){
  if(!(e&&e.kasaApi)){ return; }
  if(e.bannerShown) return;
  e.bannerShown=true;
  toast('Касовите известия не се заредиха: '+e.message,'#dc2626');
  var el=document.getElementById('notif-banner');if(!el)return;
  el.innerHTML='<div class="notif-card urgent"><div class="notif-icon">⚠️</div><div class="notif-text">'+
    '<div class="notif-title">Касовите известия не се заредиха</div>'+
    '<div class="notif-sub">'+esc(e.message)+'</div>'+
    '</div><span class="notif-close" onclick="dismissCard(this)">✕</span></div>'+el.innerHTML;
  el.style.display='block';
}
function showLoginBanner(){
  var banner=document.getElementById('notif-banner');if(!banner)return;
  var all=transportOrders.concat(clientOrders);
  /* Три отделни карти, не едно „N просрочени заявки!": до 15.10.2026 едно
     число смесваше клиентски с изтекла дата, транспортни с изтекла дата и
     заявки ≥7 дни без приключване — а чипът „Просрочени" в Клиентски брои
     само първите (Добрич, 29.09: „4 просрочени" при празен чип).
     A — клиентски, isLate(): СЪЩИЯТ предикат като чипа (coChipMatch).
     B — транспортни с _status overdue.
     C — ≥7 дни без приключване, без вече преброените в A и B. */
  var lateCo=clientOrders.filter(function(o){return isLate(o);});
  var lateTr=transportOrders.filter(function(o){return o._status==='overdue';});
  var old7=all.filter(function(o){
    if(lateCo.indexOf(o)>=0||lateTr.indexOf(o)>=0) return false;
    /* Заявка, която ЦО е обработил и която още е в срока на доставчика, не е
       "без отговор" — отговорът е даден, чака се стоката. */
    if(typeof coWaitingSupplier==='function'&&coWaitingSupplier(o)) return false;
    /* СЪЩАТА начална точка като брояча „Изминало" в таблицата — през
       calcElapsed(), не втора аритметика тук. Разминат ли се двете, таблицата
       светва, а банерът мълчи (или обратното) и никой не разбира защо. */
    var days=calcElapsed(o.created_at,o.date);
    return days>=7&&['done','refused','postponed','arrived'].indexOf(o._status)<0&&o._isFulfiller;
  });
  var td=all.filter(function(o){return o._status==='today';});
  var tm=all.filter(function(o){return o._status==='tomorrow';});
  /* Клиентски заявки >5 дни (предупреждение) */
  var oldOrders=clientOrders.filter(function(o){
    if(typeof coWaitingSupplier==='function'&&coWaitingSupplier(o)) return false;
    var days=calcElapsed(o.created_at,o.date);
    return days>=5&&days<7&&['done','refused','postponed','arrived'].indexOf(o._status)<0&&o._isFulfiller;
  });
  var html='';
  if(lateCo.length) html+='<div class="notif-card urgent"><div class="notif-icon">🚨</div><div class="notif-text"><div class="notif-title">'+lateCo.length+' клиентск'+(lateCo.length===1?'а заявка':'и заявки')+' с изтекла дата на доставка</div><div class="notif-sub">Същите като чипа „Просрочени“ в Клиентски.</div></div><span class="notif-close" onclick="dismissCard(this)">✕</span></div>';
  if(lateTr.length) html+='<div class="notif-card urgent"><div class="notif-icon">🚚</div><div class="notif-text"><div class="notif-title">'+lateTr.length+' транспортн'+(lateTr.length===1?'а заявка':'и заявки')+' с изтекла дата</div><div class="notif-sub">Виж таб Транспорт.</div></div><span class="notif-close" onclick="dismissCard(this)">✕</span></div>';
  if(old7.length) html+='<div class="notif-card warning"><div class="notif-icon">⏰</div><div class="notif-text"><div class="notif-title">'+old7.length+' заявк'+(old7.length===1?'а':'и')+' над 7 работни дни без приключване</div><div class="notif-sub">Подадени преди повече от 7 работни дни и още неприключени — вие сте изпълнител.</div></div><span class="notif-close" onclick="dismissCard(this)">✕</span></div>';
  if(td.length) html+='<div class="notif-card info"><div class="notif-icon">🔵</div><div class="notif-text"><div class="notif-title">'+td.length+' доставк'+(td.length===1?'а':'и')+' ДНЕС</div><div class="notif-sub">Заявки с дата на доставка за днес.</div></div><span class="notif-close" onclick="dismissCard(this)">✕</span></div>';
  if(oldOrders&&oldOrders.length) html+='<div class="notif-card warning"><div class="notif-icon">⏳</div><div class="notif-text"><div class="notif-title">'+oldOrders.length+' клиентска заявка за изпълнение над 5 работни дни!</div><div class="notif-sub">Заявките трябва да се изпълнят в рамките на 7-10 работни дни.</div></div><span class="notif-close" onclick="dismissCard(this)">✕</span></div>';
  if(tm.length) html+='<div class="notif-card warning"><div class="notif-icon">🟡</div><div class="notif-text"><div class="notif-title">'+tm.length+' доставк'+(tm.length===1?'а':'и')+' УТРЕ</div><div class="notif-sub">Подготви стоката навреме.</div></div><span class="notif-close" onclick="dismissCard(this)">✕</span></div>';
  /* kasa-api (етап 1б-2): една заявка „banner“ за двете карти долу (R28 + R29).
     От етап 3г (02.12.2026) — само тя, без старите заявки с публичния ключ. */
  var kasaBannerP=null;
  var kasaBanner=function(){ return kasaBannerP||(kasaBannerP=kasaApi('banner',{})); };
  /* Върнати за корекция. Без обект няма „свой“ върнат отчет — функцията
     връща празно, затова заявка не се праща (освен ако не тръгне за сторното). */
  /* Счетоводител без обекти: без двете касови карти и без заявка (roleNoKasaData). */
  var noKasa=roleNoKasaData();
  (currentUser.store_name&&!noKasa
    ? kasaBanner().then(function(d){ return (d&&d.returned_reports)||[]; })
    : Promise.resolve([])
  ).then(function(ret){
    if(Array.isArray(ret)&&ret.length){
      var r=ret[0];
      var el=document.getElementById('notif-banner');
      if(el){
        var card='<div class="notif-card urgent"><div class="notif-icon">↩</div><div class="notif-text">'+
          '<div class="notif-title">Касов отчет е върнат за корекция!</div>'+
          '<div class="notif-sub">Причина: '+esc(r.return_reason||'')+'&nbsp;·&nbsp;Върнат от: '+esc(r.returned_by||'')+'</div>'+
          '</div></div>';
        el.innerHTML=card+el.innerHTML;el.style.display='block';
      }
    }
  }).catch(notifKasaApiFail);

  /* Сторно бележки с разминаване (нова сума < върната) — само за admin/accounting,
     последните 30 дни, за да не се налага да влизат в История, за да разберат.
     {count, by_store, read, partial} се смята в kasa-api със същото
     stornoIndicator (копие + синхронизиращ тест, решение 13). При .partial
     банерът НЕ мълчи — тишината би значила „няма разминаване“. */
  if(['admin','accounting'].indexOf(currentUser.role)>=0&&!noKasa){
    kasaBanner().then(function(d){ return (d&&d.storno_flagged)||null; }).then(function(sf){
      if(!sf) return;
      var partialNote=sf.partial?' &nbsp;·&nbsp; ⚠️ Непълни данни — прочетени '+sf.read+' реда':'';
      var el=document.getElementById('notif-banner');if(!el)return;
      if(!sf.count){
        if(!sf.partial) return;
        el.innerHTML='<div class="notif-card urgent"><div class="notif-icon">⚠️</div><div class="notif-text">'+
          '<div class="notif-title">Сторно бележки: непълни данни</div>'+
          '<div class="notif-sub">Прочетени '+sf.read+' реда, четенето прекъсна — разминаванията за последните 30 дни не са проверени.</div>'+
          '</div><span class="notif-close" onclick="dismissCard(this)">✕</span></div>'+el.innerHTML;
        el.style.display='block';
        return;
      }
      var stores=sf.by_store||{};
      var storeList=Object.keys(stores).map(function(s){return s+' ('+stores[s]+')';}).join(', ');
      var card='<div class="notif-card urgent"><div class="notif-icon">🧾</div><div class="notif-text">'+
        '<div class="notif-title">'+sf.count+' сторно бележк'+(sf.count===1?'а':'и')+' с по-малка сума на новата покупка!</div>'+
        '<div class="notif-sub">'+esc(storeList)+' &nbsp;·&nbsp; последните 30 дни'+partialNote+'</div>'+
        '</div><button onclick="goToStornoHistory()" style="border:none;background:#dc2626;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;">Виж →</button>'+
        '<span class="notif-close" onclick="dismissCard(this)">✕</span></div>';
      el.innerHTML=card+el.innerHTML;el.style.display='block';
    }).catch(notifKasaApiFail);
  }

  if(!lateCo.length&&!lateTr.length&&!old7.length&&!td.length&&!tm.length) html='<div class="notif-card success"><div class="notif-icon">✅</div><div class="notif-text"><div class="notif-title">Всичко е наред!</div><div class="notif-sub">Няма просрочени или спешни заявки.</div></div><span class="notif-close" onclick="dismissCard(this)">✕</span></div>';
  banner.innerHTML=html;banner.style.display='block';

  /* Товарни листи за получаване. Картата е ЗА ОБЕКТА: глобалният профил и
     самият склад отпадат вътре в notifLoadingListsPending(). */
  notifLoadingListsPending(function(lists){
    if(!lists || !lists.length) return;
    var el=document.getElementById('notif-banner'); if(!el) return;
    el.insertAdjacentHTML('afterbegin', notifLoadingCardHtml(lists.length));
    el.style.display='block';
  });

  /* Трансфери: единици за потвърждение (само от тръгнал транспорт) и товари,
     чакащи прехвърляне при обекта. Самостоятелна заявка — табът може да не е
     отварян. Глобалният профил отпада вътре в notifTransfersPending(). */
  notifTransfersPending(function(res){
    if(!res || (!res.confirm && !res.reship)) return;
    notifUpsertTransfersCard(res.confirm, res.reship);
  });

  /* Нови задачи от Бюлетин през последните 3 дни, все още неотметнати от
     този магазин — само за store роли (не и за офиса, който сам ги пише). */
  if(!isGlobal() && currentUser.store_name) checkNewBulletinTasksBanner();
}

/* Показва карта за нови задачи (последните 3 дни) от Бюлетин И постоянни
   задачи, които този магазин още не е отбелязал (нито изпълнени, нито
   отложени). Самостоятелна заявка - не разчита bulTasks/bulComps/
   recurringTasks да са заредени (Бюлетин табът може изобщо да не е
   отварян тази сесия). И двата вида задачи се филтрират по target_stores -
   постоянните също го имат (submitRecurring() го записва), макар че по-стар
   коментар тук твърдеше обратното. */

/* Датите, за които се брои отмятането на постоянна задача - огледално на
   renderRecurringTasks() в bulletin.js (след 17fdc7d ВСЯКА постоянна задача
   е date-scoped):
     - няколко избрани дни (due_weekdays) -> всеки от тези дни от ТАЗИ седмица;
     - един ден (due_weekdays с 1 елемент или старото due_weekday) -> датата
       на този ден от ТАЗИ седмица (затова отметка от понеделник важи цялата
       седмица, а не само в понеделник);
     - "всеки ден" / без избран ден -> днешната дата (нулира се ежедневно).
   Датите са ЛОКАЛНИ (toLocalISO от bulletin.js, зареден ПРЕДИ този файл).
   Писано, когато today() от shared.js беше toISOString() и буташе датата ден
   назад в ранните часове по българско време (UTC+2/+3); от 13.09.2026 today()
   е местна (localDateISO) и дава същото.
   Седмицата е текущата календарна, не curBul - банерът се показва при login,
   когато Бюлетин табът още може изобщо да не е зареждан.
   Понеделникът се смята директно от локалната дата, а НЕ през
   weekDays(weekNum(now), now.getFullYear()) - weekNum() връща ISO седмица
   (напр. 53 от 2026 за 01.01.2027), а getFullYear() дава календарната
   година; двойката се разминава около Нова година и връща дата от съвсем
   друга седмица. */
function notifRecurringDueDates(t){
  var now=new Date();
  var wds=recTaskWeekdays(t);
  if(!wds.length) return [toLocalISO(now)];
  var jsDay=now.getDay();                 /* 0=Нед,1=Пон...6=Съб */
  var idxToday=jsDay===0?6:jsDay-1;       /* 0=Пон..6=Нед - както DNAMES/due_weekdays */
  var mon=new Date(now.getFullYear(),now.getMonth(),now.getDate()-idxToday);
  return wds.map(function(idx){
    return toLocalISO(new Date(mon.getFullYear(),mon.getMonth(),mon.getDate()+idx));
  });
}
/* Важи ли задачата за този магазин - същото условие като bulletin.js
   (recurringForDay ~708-711) и за двата вида задачи тук. ПРАЗНО/липсващо
   target_stores = "за всички магазини", НЕ "за никой". Банерът се показва
   само на store роли (вика се под !isGlobal()), затова офис клаузата
   (isGlobal()||...) от bulletin.js не е нужна. */
function notifTaskForStore(t,store){
  return !t.target_stores || !t.target_stores.length || t.target_stores.indexOf(store)>=0;
}
/* Чакаща е постоянна задача, на която поне един от дните ѝ за тази седмица
   няма отбелязване. Запис БЕЗ completion_date важи винаги и я маха от
   чакащите - такива са старите отметки отпреди date-scoping И всяко
   "⏱ Отложи" (submitPostpone не записва дата). Същото условие като
   report.js:72 и today.js:106. */
function notifRecurringPending(taskId,dueDates,recComps){
  var mine=recComps.filter(function(c){return c.recurring_task_id===taskId;});
  if(mine.some(function(c){return !c.completion_date;})) return false;
  return dueDates.some(function(d){
    return !mine.some(function(c){return c.completion_date===d;});
  });
}
function checkNewBulletinTasksBanner(){
  var store=currentUser.store_name;
  var cutoff=new Date();cutoff.setDate(cutoff.getDate()-3);
  var cutoffISO=cutoff.toISOString();

  var bulTasksPromise=sbGet('bulletins','status=eq.published&order=created_at.desc&limit=1').then(function(bulRes){
    var bul=(Array.isArray(bulRes)&&bulRes.length)?bulRes[0]:null;
    if(!bul)return [];
    return sbGet('bulletin_tasks','bulletin_id=eq.'+bul.id+'&created_at=gte.'+cutoffISO).then(function(tasksRaw){
      /* notice не е задача за вършене — банерът „N нови задачи" не бива да я
         брои, нито да я показва като чакаща. Виж taskIsNotice() в shared.js. */
      /* „В сила от" (starts_on, 27.09.2026): задача, която още не е в сила, я
         няма в НИТО един изглед на Бюлетина за обекта — банерът не бива да е
         единственото място, където тя се показва, и то със заглавието си.
         Обектът щеше да прочете „1 нова задача", да отвори Бюлетина и да не
         намери нищо. Виж taskInForce() в shared.js. */
      var tasks=(Array.isArray(tasksRaw)?tasksRaw:[]).filter(function(t){
        return !taskIsNotice(t) && taskInForce(t, localDateISO(new Date()));
      });
      return tasks.filter(function(t){return notifTaskForStore(t,store);})
                  .map(function(t){return {id:t.id,title:t.title,kind:'regular'};});
    });
  }).catch(function(){return [];});

  /* Изключената за ТЕКУЩАТА седмица за този обект (или за всички) не е
     чакаща — банерът не бива да я предлага. Седмицата е от днешната дата,
     по същия ключ като Бюлетина (recurringSkipWeekOf в shared.js).
     Изключванията се теглят САМО ако има нова постоянна задача за обекта —
     банерът тече при всеки вход, а обикновено няма какво да филтрира. */
  /* Съдържанието за ДНЕШНАТА седмица (recurring_task_versions, 24.09.2026):
     банерът показва заглавието и дните, които важат СЕГА. */
  var recTasksPromise=Promise.all([
    sbGet('recurring_tasks','active=eq.true&created_at=gte.'+cutoffISO),
    loadRecurringVersions().catch(function(){return [];})
  ]).then(function(res){
    var rtRaw=recurringApplyVersions(Array.isArray(res[0])?res[0]:[], res[1], recurringMondayOf(new Date()));
    var rt=(Array.isArray(rtRaw)?rtRaw:[]).filter(function(t){return !taskIsNotice(t)&&notifTaskForStore(t,store);});
    if(!rt.length)return [];
    return loadRecurringSkips(recurringSkipWeekOf(new Date())).then(function(skips){
      return rt.filter(function(t){return !recurringIsSkipped(t.id,store,skips);})
               .map(function(t){return {id:t.id,title:t.title,kind:'recurring',dueDates:notifRecurringDueDates(t)};});
    });
  }).catch(function(){return [];});

  Promise.all([bulTasksPromise,recTasksPromise]).then(function(results){
    var relevant=results[0].concat(results[1]);
    if(!relevant.length)return;
    var regIds=results[0].map(function(t){return t.id;});
    var recIds=results[1].map(function(t){return t.id;});
    Promise.all([
      regIds.length?sbGet('task_completions','task_id=in.('+regIds.join(',')+')&store_name=eq.'+encodeURIComponent(store)):Promise.resolve([]),
      recIds.length?sbGet('task_completions','recurring_task_id=in.('+recIds.join(',')+')&store_name=eq.'+encodeURIComponent(store)):Promise.resolve([])
    ]).then(function(compsResults){
      var regComps=Array.isArray(compsResults[0])?compsResults[0]:[];
      var recComps=Array.isArray(compsResults[1])?compsResults[1]:[];
      var pending=relevant.filter(function(t){
        if(t.kind==='regular')return !regComps.some(function(c){return c.task_id===t.id;});
        return notifRecurringPending(t.id,t.dueDates,recComps);
      });
      if(!pending.length)return;
      var el=document.getElementById('notif-banner');if(!el)return;
      var titles=pending.slice(0,3).map(function(t){return (t.kind==='recurring'?'🔁 ':'')+esc(t.title);}).join(', ')+(pending.length>3?'...':'');
      var card='<div class="notif-card info"><div class="notif-icon">✅</div><div class="notif-text">'+
        '<div class="notif-title">'+pending.length+' нов'+(pending.length===1?'а задача':'и задачи')+' от Бюлетин</div>'+
        '<div class="notif-sub">'+titles+'</div>'+
        '</div><button onclick="showModule(\'bulletin\')" style="border:none;background:#2563eb;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;">Виж →</button>'+
        '<span class="notif-close" onclick="dismissCard(this)">✕</span></div>';
      el.innerHTML=card+el.innerHTML;el.style.display='block';
    }).catch(function(){});
  });
}
function dismissCard(el){
  var card=el.closest('.notif-card');
  if(card){card.style.opacity='0';card.style.transform='translateY(-6px)';card.style.transition='.2s';setTimeout(function(){card.remove();},200);}
}
function playSound(){
  try{
    var ctx=new(window.AudioContext||window.webkitAudioContext)();
    [523,659,784].forEach(function(freq,i){
      var osc=ctx.createOscillator(),gain=ctx.createGain();
      osc.connect(gain);gain.connect(ctx.destination);
      osc.frequency.value=freq;osc.type='sine';
      gain.gain.setValueAtTime(0,ctx.currentTime+i*.12);
      gain.gain.linearRampToValueAtTime(.15,ctx.currentTime+i*.12+.04);
      gain.gain.linearRampToValueAtTime(0,ctx.currentTime+i*.12+.18);
      osc.start(ctx.currentTime+i*.12);osc.stop(ctx.currentTime+i*.12+.2);
    });
  }catch(e){}
}
var _seenIds=null; /* Set от id-та на вече видени заявки — избягва фалшиви звуци при простo презареждане */
/* Воден знак (ISO низ) за товарните листи, НЕ множество от id-та: листите са
   малко и се четат с limit=20, тоест множеството би „забравило" стар лист,
   изпаднал от прозореца, и би го обявил за нов при следващото му появяване.
   Времето не забравя. */
var _llWatermark=null;

/* Кой изобщо получава известия за товарни листи. Отделен предикат, защото и
   помощната функция, и звънецът трябва да го знаят: звънецът пита ПРЕДИ да
   сложи воден знак, за да не заковава баселайн на потребител, който така или
   иначе няма да получи нищо.
   Глобалният профил няма „свой" обект, а логистичният склад е ИЗПРАЩАЧЪТ — на
   него не му трябва известие за собствения му лист. */
function notifWantsLoadingLists(){
  if(!currentUser) return false;
  if(!assignedStores()) return false;
  if(typeof isLogisticsWarehouseUser==='function' && isLogisticsWarehouseUser()) return false;
  return true;
}

/* ── Изпратените товарни листи, по които обектът има НЕПОЛУЧЕН ред ──
   Едно място, защото и звънецът (checkNewLoadingLists), и картата при вход
   (showLoginBanner) питат точно това. Две копия щяха да се разминат при
   първата промяна на филтъра.
   cb(null) значи „нямаме информация" — мрежов срив или празен резултат. Викащият
   НЕ бива да мести водния знак при null, иначе следващият успешен цикъл обявява
   всичко за ново. cb([...]) е реален отговор. */
function notifLoadingListsPending(cb){
  if(!notifWantsLoadingLists()){ cb(null); return; }
  Promise.all([
    sbGet('loading_lists','status=eq.sent&order=sent_at.desc&limit=20&select=id,warehouse,sent_at',true),
    /* „Чакащо" е САМО неотметнатото. Ред, по който обектът вече е заявил
       липса (missing=true), е РЕШЕН въпрос — камионът няма да го донесе и
       картата „N товарни листа за получаване" няма какво да го подкани да
       направи. Без &missing=eq.false банерът щеше да виси, докато складът
       не пипне листа, тоест точно там, където никой не гледа. */
    /* &wrong_store=is.null (17.11.2026): „🔀 За друг обект" също е решен
       въпрос за обекта — същото като llHandled() в loading.js. */
    sbGet('loading_list_items','received=eq.false&missing=eq.false&wrong_store=is.null&select=list_id'+storeQ(),true)
  ]).then(function(r){
    var lists=Array.isArray(r[0])?r[0]:[];
    var items=Array.isArray(r[1])?r[1]:[];
    if(!lists.length || !items.length){ cb(null); return; }
    var need={}; items.forEach(function(i){ if(i.list_id) need[i.list_id]=1; });
    /* Обектът-изпращач не се известява за СВОЯ лист. Проверката е по
       warehouse на листа, не по роля: същият човек е изпращач по едни листи
       и получател по други, и само листът знае кой е кой.
       Глобалният профил няма собствен обект — за него mine е празно. */
    var mine = (currentUser && currentUser.store_name) || '';
    cb(lists.filter(function(l){
      return need[l.id] && (!mine || l.warehouse !== mine);
    }));
  }).catch(function(){ cb(null); });
}
/* Картата „товарни листи за получаване" в банера. ЕДНО определение, ползвано
   и от showLoginBanner() (при вход), и от checkNewLoadingLists() (пулсът
   хвана нов лист насред сесията). Две копия щяха да се разминат при първата
   промяна на текста — и то невидимо: човек вижда едната или другата според
   това дали листът е дошъл преди или след като е влязъл.

   onclick е на ЦЯЛАТА карта, затова ✕ спира разпространението — иначе
   затварянето би отваряло таба. */
function notifLoadingCardTitle(n){
  return n+(n===1?' товарен лист':' товарни листа')+' за получаване';
}
function notifLoadingCardHtml(n){
  return '<div class="notif-card info" data-notif="loading" onclick="showModule(\'loading\')" style="cursor:pointer;">'+
    '<div class="notif-icon">🚛</div><div class="notif-text">'+
    '<div class="notif-title">'+notifLoadingCardTitle(n)+'</div>'+
    '<div class="notif-sub">Отметни палетите в Транспорт → Товарни листи</div>'+
    '</div><span class="notif-close" onclick="event.stopPropagation();dismissCard(this)">✕</span></div>';
}
/* Слага картата, ако я няма; ако я има — само обновява БРОЯ. Второ копие на
   картата значи два реда за едно и също нещо, а изтриването и повторното
   слагане би върнало карта, която човекът току-що е затворил с ✕.
   Заглавието минава през notifLoadingCardTitle(), за да не се разминат
   построяването и обновяването. */
function notifUpsertLoadingCard(n){
  var el=document.getElementById('notif-banner');
  if(!el || !n) return;
  var card=el.querySelector('[data-notif="loading"]');
  if(card){
    var t=card.querySelector('.notif-title');
    if(t) t.textContent=notifLoadingCardTitle(n);
  } else {
    /* insertAdjacentHTML, а не innerHTML=card+innerHTML: второто пре-парсва
       целия банер и би изхвърлило състоянието на вече показаните карти
       (напр. анимацията на току-що затворена). */
    el.insertAdjacentHTML('afterbegin', notifLoadingCardHtml(n));
  }
  el.style.display='block';
}

/* Звънецът за нов товарен лист. Отделен от логиката за заявки нарочно: там
   критерият е множество от id-та, тук е време — вплитането им би значело едно
   от двете да работи наполовина. */
function checkNewLoadingLists(){
  if(!notifWantsLoadingLists()) return;
  notifLoadingListsPending(function(lists){
    /* ПЪРВИЯТ цикъл ВИНАГИ слага воден знак — и при празен отговор, и при
       мрежов срив. Баселайн „сега" е безопасен: стар лист никога не е по-нов
       от него, а лист, изпратен след това, се хваща. Оставането на null би
       значело, че обект без нито един лист не чува ПЪРВИЯ си — при него всеки
       цикъл щеше да е базов. Ако точно първият цикъл е попаднал на срив,
       заварените листи ги показва картата при вход. */
    if(_llWatermark===null){
      var base='';
      if(lists) lists.forEach(function(l){ if(l.sent_at && l.sent_at>base) base=l.sent_at; });
      _llWatermark = base || new Date().toISOString();
      return;
    }
    /* СЛЕД баселайна празният отговор е срив и знакът не мърда — иначе
       следващият успешен цикъл обявява всичко за ново. */
    if(!lists || !lists.length) return;
    var maxTs=lists.reduce(function(m,l){ return (l.sent_at && l.sent_at>m)?l.sent_at:m; },'');
    if(!maxTs) maxTs=_llWatermark; /* листи без sent_at — знакът не се връща назад */
    var fresh=lists.filter(function(l){ return l.sent_at && l.sent_at>_llWatermark; });
    if(fresh.length){
      playSound();
      /* toast() изчезва след 2.5 секунди и не води НИКЪДЕ. Човек на рампата
         гледа стоката, не екрана — дотук известието за нов товарен лист беше
         видимо само ако случайно е гледал портала в точната секунда.
         coNotifyToast() стои 8 секунди И е бутон: същият модел като при
         Разлики (sdBadgePulse в stock-differences.js). */
      if(typeof coNotifyToast==='function'){
        coNotifyToast(fresh.length===1
          ? '🚛 Нов товарен лист от '+(fresh[0].warehouse||'склада')
          : '🚛 '+fresh.length+' нови товарни листа',
          '', 'Отвори Товарни листи',
          function(){ if(typeof showModule==='function') showModule('loading'); });
      }
      /* И ТРАЙНАТА следа: балончето си отива, картата в банера остава, докато
         не бъде затворена или палетите — отметнати. Броят е на ЧАКАЩИТЕ
         листи (lists), не на новите (fresh) — картата казва колко има за
         правене, а не колко са дошли в последната минута. */
      notifUpsertLoadingCard(lists.length);
      /* Отвореният таб се опреснява сам. Няма глобал за текущия модул, затова
         се пита самият контейнер — showModule() крие останалите с display. */
      var mod=document.getElementById('mod-loading');
      if(mod && mod.style.display!=='none' && typeof loadLoadingLists==='function') loadLoadingLists();
    }
    _llWatermark=maxTs;
  });
}

/* ── Трансфери (18.10.2026): карта при вход + звънец „🔁 Тръгна към вас" ──
   По образеца на товарните листи отгоре. Броенето е tfDueForStores() от
   transfers.js (зареден ПРЕДИ този файл) — същите предикати като таба
   „📥 За потвърждение при мен" и „⏳ Чакащи". Данните се теглят тук, не от
   tfTransfers: табът може изобщо да не е отварян. Само банер и звук в
   портала — без push към телефона и без имейл (решение 18.10.2026). */
var _tfWatermark=null;  /* ms — най-новото „тръгна към вас", вече чуто */

/* Кой получава картата и звънеца — ТОЧНО който може да натисне „Получен" /
   „Разтоварен": tfActorStores() (transfers.js). Обектът — своите обекти;
   складът (logistics, „Логистичен склад …") — своя обект (19.10.2026);
   admin / accounting — [] → нищо. */
function notifTransferStores(){
  if(!currentUser || typeof tfActorStores!=='function') return [];
  return tfActorStores().filter(Boolean);
}
function notifWantsTransfers(){
  if(!notifTransferStores().length) return false;
  return typeof tfDueForStores==='function' && typeof tfArrCs==='function';
}
/* cb(null) = нямаме информация (глобален профил, срив, нито един транспорт);
   иначе cb(tfDueForStores(...)). Без филтър по статус: транспорт, чиито
   товари са разтоварени изцяло в точката, е „Завършен", а товарите му още
   чакат прехвърляне — последните 200 по created_at. */
function notifTransfersPending(cb){
  if(!notifWantsTransfers()){ cb(null); return; }
  var stores=notifTransferStores();
  var hq=[], cq=[];
  stores.forEach(function(st){
    var e=encodeURIComponent(st);
    hq.push('end_store.eq.'+e, tfArrCs('stops', st));
    cq.push('recipient_store.eq.'+e, tfArrCs('transfer_points', st));
  });
  var T_SEL='select=id,transfer_num,from_store,mode,stops,end_store,status,created_at,departed_at,depart_date,courier_company';
  Promise.all([
    sbGet('transfers','or=('+hq.join(',')+')&order=created_at.desc&limit=200&'+T_SEL,true),
    /* На страници (sbGetAll): товари и отметки минават 1000 реда (22.12.2026). */
    sbGetAll('transfer_cargo','or=('+cq.join(',')+')&select=transfer_id&order=id.asc')
  ]).then(function(r){
    var list=Array.isArray(r[0])?r[0]:[], have={};
    list.forEach(function(t){ have[t.id]=1; });
    var extra=(Array.isArray(r[1])?r[1]:[]).map(function(c){ return c.transfer_id; })
      .filter(function(id,i,a){ return id && !have[id] && a.indexOf(id)===i; });
    return (extra.length ? sbGet('transfers','id=in.('+extra.join(',')+')&'+T_SEL,true) : Promise.resolve([])).then(function(more){
      return list.concat(Array.isArray(more)?more:[]);
    });
  }).then(function(list){
    if(!list.length){ cb(null); return; }
    var ids=list.map(function(t){ return t.id; }).join(',');
    return Promise.all([
      sbGetAll('transfer_cargo','transfer_id=in.('+ids+')&order=position.asc,id.asc&select=id,transfer_id,position,kind,qty,recipient_store,transfer_points,loaded_at_store,prev_cargo_id'),
      sbGetAll('transfer_cargo_events','transfer_id=in.('+ids+')&order=created_at.asc,id.asc&select=id,cargo_id,transfer_id,store_name,event,unit,resolves_id,created_at')
    ]).then(function(x){
      var cargo=Array.isArray(x[0])?x[0]:[], evs=Array.isArray(x[1])?x[1]:[], byT={};
      cargo.forEach(function(c){ (byT[c.transfer_id]=byT[c.transfer_id]||[]).push(c); });
      /* Наследниците — само за разтоварените при мен (кандидатите за „Чакащи"). */
      var cand=tfDueForStores(stores,list,byT,evs,{}).reshipItems.map(function(it){ return it.c.id; });
      var succP=cand.length ? sbGet('transfer_cargo','prev_cargo_id=in.('+cand.join(',')+')&select=prev_cargo_id',true) : Promise.resolve([]);
      return succP.then(function(rows){
        var succ={}; (Array.isArray(rows)?rows:[]).forEach(function(c){ if(c.prev_cargo_id) succ[c.prev_cargo_id]=1; });
        cb(tfDueForStores(stores,list,byT,evs,succ));
      });
    });
  }).catch(function(){ cb(null); });
}
/* n е в БРОЙКИ (единици), не в товарни редове — филтърът „📥 За
   потвърждение при мен (N)" в таба брои редове; разликата е нарочна. */
function notifTransfersCardTitle(n,m){
  if(n>0) return n+(n===1?' бройка':' бройки')+' за потвърждение в Трансфери'+(m>0?' · '+m+(m===1?' чака':' чакат')+' прехвърляне':'');
  return m+(m===1?' товар чака':' товара чакат')+' прехвърляне в Трансфери';
}
/* Кликът води към филтъра, който има какво да покаже. */
function notifTransfersFilter(n){ return n>0?'mine':'reship'; }
function notifTransfersCardHtml(n,m){
  return '<div class="notif-card info" data-notif="transfers" data-f="'+notifTransfersFilter(n)+'" onclick="notifOpenTransfers(this.getAttribute(\'data-f\'))" style="cursor:pointer;">'+
    '<div class="notif-icon">🔁</div><div class="notif-text">'+
    '<div class="notif-title">'+notifTransfersCardTitle(n,m)+'</div>'+
    '<div class="notif-sub">Отвори Транспорт → Трансфери</div>'+
    '</div><span class="notif-close" onclick="event.stopPropagation();dismissCard(this)">✕</span></div>';
}
/* Като notifUpsertLoadingCard: обновява броя, не пресъздава картата. */
function notifUpsertTransfersCard(n,m){
  var el=document.getElementById('notif-banner');
  if(!el || (!n && !m)) return;
  var card=el.querySelector('[data-notif="transfers"]');
  if(card){
    var t=card.querySelector('.notif-title');
    if(t) t.textContent=notifTransfersCardTitle(n,m);
    card.setAttribute('data-f',notifTransfersFilter(n));
  } else {
    el.insertAdjacentHTML('afterbegin', notifTransfersCardHtml(n,m));
  }
  el.style.display='block';
}
/* showModule('transfers') пуска loadTransfers(), който връща филтъра на
   „Всички" синхронно и рисува след зареждането — затова филтърът се слага
   СЛЕД извикването. */
function notifOpenTransfers(f){
  if(typeof showModule==='function') showModule('transfers');
  if(typeof tfFilter!=='undefined' && f) tfFilter=f;
}
/* Звънецът: транспорт с товар за мен, тръгнал (бус / камион — departed_at;
   куриер — предаден / създаден) след водния знак. Знакът е като при
   листите: първият цикъл само го слага; празен / сринат отговор след него не
   го мърда; не се връща назад. */
function checkNewTransfers(){
  if(!notifWantsTransfers()) return;
  notifTransfersPending(function(res){
    var tsOf=function(d){ var x=Date.parse(d.ts); return isNaN(x)?0:x; };
    if(_tfWatermark===null){
      var base=0;
      if(res) res.departed.forEach(function(d){ if(tsOf(d)>base) base=tsOf(d); });
      _tfWatermark = base || Date.now();
      return;
    }
    if(!res || !res.departed.length) return;
    var fresh=res.departed.filter(function(d){ return tsOf(d)>_tfWatermark; });
    var maxTs=res.departed.reduce(function(m,d){ return Math.max(m,tsOf(d)); },_tfWatermark);
    if(fresh.length){
      playSound();
      var f0=fresh[0];
      if(typeof coNotifyToast==='function'){
        coNotifyToast(fresh.length===1
          ? '🔁 Тръгна '+(f0.transfer_num||'')+' към вас · от '+(f0.from_store||'—')+' · '+f0.n+(f0.n===1?' товар':' товара')
          : '🔁 '+fresh.length+' транспорта тръгнаха към вас',
          '', 'Отвори Трансфери',
          function(){ notifOpenTransfers('mine'); });
      }
      notifUpsertTransfersCard(res.confirm, res.reship);
      var mod=document.getElementById('mod-transfers');
      if(mod && mod.style.display!=='none' && typeof loadTransfers==='function') loadTransfers(true);
    }
    _tfWatermark=maxTs;
  });
}

/* [транспорт, клиентски] като {id} — формата на двете sbGet в checkNewOrders().
   Непитана или паднала част → null: absorb() пази старите id-та. Провал и 401
   → [null,null]: фоновият цикъл не отваря „Сесията изтече“; при изтекъл пропуск
   излиза постоянната лента (bellExpiredBar). Закъснял 401 от пропуск, който
   вече е сменен с нов вход, не я връща. */
function bellApiIds(){
  var sess=currentSession;
  return ordersApiCall('bell',null,true).then(function(res){
    if(edgeNotifyExpired(res)&&currentUser&&currentSession===sess)bellExpiredBar();
    var d=res.ok?res.data:{};
    return [d.t,d.c].map(function(ids){
      return Array.isArray(ids)?ids.map(function(id){return {id:id};}):null;
    });
  });
}
/* Скрит таб = без пулс (11.12.2026). На 11.12 Supabase (Nano) падна два пъти:
   checkNewOrders() теглеше ~8–10 заявки на 30 сек и от табове, които никой не
   гледа. Пропуснатият цикъл НЕ пипа _seenIds / _llWatermark / _tfWatermark —
   каквото е дошло междувременно, се обявява при връщане. Образец:
   sdRefreshTabBadge() в stock-differences.js. */
var _pollLastRun=0; /* ms на последния РЕАЛЕН цикъл (не пропуснат) */
function checkNewOrders(){
  if(document.hidden)return;
  if(!currentUser||roleOnlyGrafik())return; /* и таймерът на предишния вход, преди startPolling() */
  _pollLastRun=Date.now();
  var stores=assignedStores();
  /* Транспортните — както бяха */
  var tq='order=created_at.desc';
  if(stores){
    if(stores.length===1){
      tq+='&store_name=eq.'+encodeURIComponent(stores[0]);
    } else {
      tq+=storeQ();
    }
  }
  /* Клиентските — САМО заявките, които аз трябва да изпълня (coMyFulfillerNames
     в client-orders.js). Досега беше store_name ИЛИ fulfiller, тоест магазинът
     чуваше звън и за заявката, която сам току-що е въвел. Стойностите са в
     кавички: имената на ЦО и складовете съдържат интервали.
     Няма изпълнителска роля → клиентските изобщо не се питат (null, не []). */
  var mine=(typeof coMyFulfillerNames==='function')?coMyFulfillerNames():[];
  var inList=function(arr){
    return 'in.('+arr.map(function(n){return encodeURIComponent('"'+String(n).replace(/"/g,'')+'"');}).join(',')+')';
  };
  /* Откъде идват id-тата (31.12.2026): orders-api, действие bell — едно
     извикване — или двете стари заявки (ключ orders_api_bell). */
  ordersApiOn(ORDERS_API_BELL).then(function(on){
    if(on)return bellApiIds();
    var cReq=mine.length
      ? sbGet('client_orders','order=created_at.desc&fulfiller='+inList(mine)+'&store_name=not.'+inList(mine)+'&select=id',true)
      : Promise.resolve(null);
    return Promise.all([sbGet('transport_orders',tq+'&select=id',true),cReq]);
  }).then(function(r){
    var seen=_seenIds||{};
    var had=function(p){for(var k in seen){if(k.indexOf(p)===0)return true;}return false;};
    var currentSet={};
    var fresh={t:[],c:[]};
    /* Всеки източник ПООТДЕЛНО. sbGet() връща [] и при празен резултат, и при
       мрежов срив — двете са неразличими. Затова:
       · празно (или непитано) от източник, който досега е имал редове = срив:
         пазим предишните му id-та, иначе следващият успешен цикъл обявява
         всичко за ново;
       · първото виждане на източник е тих базов snapshot, без звук.
       Досега проверката беше обща (транспорт + клиентски заедно) и при срив
       само на единия изтриваше неговите id-та от _seenIds.
       Компромис, запазен от преди: изпълнител с НУЛА заявки не чува звук за
       първата си — тя става базата. Съзнателно пред фалшива тревога. */
    var absorb=function(prefix,rows,key){
      if(!Array.isArray(rows)||!rows.length){
        if(had(prefix)){for(var k in seen){if(k.indexOf(prefix)===0)currentSet[k]=1;}}
        return;
      }
      var baseline=!had(prefix);
      rows.forEach(function(o){
        var id=prefix+o.id;
        currentSet[id]=1;
        if(!baseline&&!seen[id])fresh[key].push(String(o.id));
      });
    };
    absorb('t_',r[0],'t');
    absorb('c_',r[1],'c');

    /* Нито един източник не е дал нищо — нищо не знаем, _seenIds не мърда. */
    if(!Object.keys(currentSet).length)return;
    _seenIds=currentSet;

    if(!fresh.t.length&&!fresh.c.length)return;
    playSound();
    /* Транспортът — същото общо съобщение като преди */
    if(fresh.t.length){
      toast('🔔 '+(fresh.t.length===1?'Нова заявка е постъпила!':fresh.t.length+' нови заявки!'),'#2563eb');
    }
    if(fresh.c.length)coAnnounceNewForMe(fresh.c);
    loadAll();
  }).catch(function(){});
  /* Отделно от заявките и НЕ вплетено в тяхната логика. */
  checkNewLoadingLists();
  checkNewTransfers();
}

/* Какво точно е дошло: номер · клиент · от кой обект. Звънецът тегли само id,
   затова новите се дочитат с пълния ред — малка заявка, само когато има ново.
   Редовете остават в _coNotifyRows, за да може кликът да отвори модала и без
   заредения clientOrders. Ако дочитането падне, съобщението пак излиза, само
   без подробностите. ids идват по created_at.desc — първата е най-новата. */
function coAnnounceNewForMe(ids){
  ids.forEach(function(id){_coNewForMe[id]=1;});
  var q='id=in.('+ids.map(encodeURIComponent).join(',')+')&select=*';
  sbGet('client_orders',q,true).then(function(rows){
    var byId={};
    (Array.isArray(rows)?rows:[]).forEach(function(o){byId[String(o.id)]=o;_coNotifyRows[String(o.id)]=o;});
    var first=byId[ids[0]]||null;
    var what=first
      ? (first.in_num||'')+' · '+(first.customer_name||'клиент')+' · от '+(first.store_name||'—')
      : '';
    var text=ids.length===1
      ? '🔔 Нова заявка'+(what?' '+what:'')
      : '🔔 '+ids.length+' нови заявки'+(what?' — първата: '+what:'');
    coNotifyToast(text,ids[0]);
    coRenderNewForMeCard();
  });
}
function startPolling(){
  if(_poll)clearInterval(_poll);
  _poll=null;
  if(roleOnlyGrafik())return; /* роля ТРЗ — без звънеца за заявки, листи и трансфери */
  _seenIds=null; /* нулираме при всеки нов старт, за да хванем правилния базов snapshot */
  _llWatermark=null;
  _tfWatermark=null;
  _coNewForMe={};
  _coNotifyRows={};
  _poll=setInterval(checkNewOrders,30000);
}
/* Връщане към таба → един цикъл веднага, но не по-често от веднъж на 30 сек
   (бързото превключване не прави наплив). Само след startPolling(). */
document.addEventListener('visibilitychange',function(){
  if(document.hidden||!_poll)return;
  if(Date.now()-_pollLastRun<30000)return;
  checkNewOrders();
});

/* Hook into renderMetrics — показва банера след като данните са заредени
   Брои 2 извиквания (транспорт + клиентски), след което е сигурно, че имаме данни */
var _origMetrics=renderMetrics;
var _metricsCount=0;
renderMetrics=function(){
  _origMetrics();
  updateBadges();
  _metricsCount++;
  notifLoginBannerIfReady();
};
/* След 2+ рендера данните са готови — показваме банера. Докато
   rolesLoadRegional() чете co_fulfiller (supply в ЦО), _isFulfiller още не е
   верен — картите „над 7 / над 5 дни“ чакат; coFulfillerKnown() вика
   функцията пак след отговора (02.12.2026). Докато Транспорт още се чете
   (trLoading, 27.12.2026), две клиентски зареждания не стигат. */
function notifLoginBannerIfReady(){
  if(typeof trLoading!=='undefined'&&trLoading)return;
  if(_metricsCount>=2 && !_notifShown && currentUser && !roleOnlyGrafik() && currentUser.co_fulfiller_pending!==true){
    _notifShown=true;
    showLoginBanner();
  }
}

/* Hook into startApp — стартира polling и нулира брояча */
var _origStart=startApp;
startApp=function(){
  _origStart();
  _notifShown=false;
  _metricsCount=0;
  setTimeout(startPolling,3000);
};
