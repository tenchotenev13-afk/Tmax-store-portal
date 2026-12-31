/* today.js — Живо табло "Днес"
   Показва изпълнението по обекти за днешните задачи — както от текущия
   публикуван Бюлетин (bulletin_tasks, due_date=днес), така и постоянните
   задачи (recurring_tasks), които важат за днешния ден от седмицата.
   Постоянните задачи БЕЗ ден/час (напр. "ВАЖНО сесии САП!") се показват
   отделно в раздел "Текущи/без срок" и НЕ участват в дневния %.
   Само за преглед — НЕ пише в task_completions (само тихите снимки:
   report_snapshots и today_store_snapshots); отбелязването
   на задачи си остава през таб Бюлетин, както досега.

   Зависимости: DEPTS, toLocalISO, recurringIsDueToday са дефинирани в
   bulletin.js — today.js трябва да се зарежда СЛЕД bulletin.js в index.html. */

var todayCache = null;        /* {items, noDueItems, comps, stores} — за филтриране без нова заявка */
var todayFilterStore = 'all'; /* избран магазин от филтъра, 'all' = всички */
var todayExpandedStore = null; /* кой магазин е разгънат в момента (accordion) - null = никой */
var todayYesterdaySnapshot = null; /* вчерашният snapshot, за тенденцията */
var todayTrendFetched = false;     /* пазим само 1 fetch на тенденцията на зареждане, не при всеки re-render */
var todayPhotosExpanded = false;   /* дали е разгъната секцията "Снимки за преглед" */
var todayPhotosCache = null;       /* заредените снимки - lazy, само при първо разгъване */
var todayCrossCache = null;        /* кросмодулно обобщение (Разлики/Каса/Стока на път/Палети) - lazy */
var todayCrossFetched = false;
var todayMnCache = null;           /* „➖ Минуси" по обект (mnLoadSummary от minusi.js) - lazy */
var todayMnFetched = false;
var todayStoreSnapDone = false;    /* снимката по обект — един запис на зареждане на таба */

/* Бюлетинът на ТЕКУЩАТА седмица, не последният създаден: следващата седмица се
   публикува в петък, а до неделя „Днес“ трябва да показва още текущата. Изборът
   е на report.js (reportPickWeeklyBulletin: точната седмица, иначе най-новият,
   който не е след нея). report.js се зарежда след today.js, но тези функции
   се викат при рендер — без него остава старото поведение. */
function todayHasWeeklyPick(){
  return typeof reportPickWeeklyBulletin==='function' && typeof reportWeekOfMonday==='function' && typeof reportMondayOfWeek==='function';
}
function todayBulletinQuery(){
  return todayHasWeeklyPick()
    ? 'status=eq.published&order=year.desc,week_number.desc&limit=20'
    : 'status=eq.published&order=created_at.desc&limit=1';
}
function todayPickBulletin(list){
  if(!Array.isArray(list)||!list.length)return null;
  if(!todayHasWeeklyPick())return list[0];
  return reportPickWeeklyBulletin(list, reportWeekOfMonday(reportMondayOfWeek(new Date())));
}

function loadTodayDashboard(){
  var root = document.getElementById('mod-today');
  if (!root) return;
  root.innerHTML = todayShellHtml();
  var wrap = todayDayWrap();
  todayAn = null;
  todayAnSeq++;
  wrap.innerHTML = '<div style="display:flex;justify-content:center;align-items:center;height:300px;color:#94a3b8;font-size:15px;">⏳ Зареждане...</div>';
  todayCache = null;
  todayFilterStore = 'all';
  todayTrendFetched = false;
  todayYesterdaySnapshot = null;
  todayPhotosExpanded = false;
  todayPhotosCache = null;
  todayCrossCache = null;
  todayCrossFetched = false;
  todayMnCache = null;
  todayMnFetched = false;
  todayPendCache = {};
  todayPendFetched = false;
  todayPendOpenDocs = {};
  todayStoreSnapDone = false;
  var failsBefore = todayTaskReadFails();
  /* Deep-link от имейл: ?store=Име%20магазин -> автоматично разгъва точно
     този магазин, за да не се налага търсене след клик от репорта. */
  try {
    var qsStore = new URLSearchParams(window.location.search).get('store');
    todayExpandedStore = qsStore ? decodeURIComponent(qsStore) : null;
  } catch(e) { todayExpandedStore = null; }

  Promise.all([
    sbGet('bulletins',todayBulletinQuery()),
    sbGet('recurring_tasks','active=eq.true&order=sort_order.asc'),
    loadRecurringSkips(recurringSkipWeekOf(new Date())),
    /* Пренесените ЗА ДНЕС (postponed_to = днес). Отделна заявка, защото редът
       носи в completion_date ПЪРВОНАЧАЛНИЯ срок — по дата не влиза в нито
       една от двете заявки за отмятания по-долу, а по задача може да е от
       съвсем друг бюлетин. */
    sbGet('task_completions','postponed_to=eq.'+toLocalISO(new Date())).catch(function(){ return []; }),
    /* Съдържанието за ДНЕШНАТА седмица (recurring_task_versions, 24.09.2026):
       редакция „само за тази седмица" важи и тук, иначе таблото показва
       старото заглавие и дни, а Бюлетинът — новите. НАКРАЯ на списъка, за да
       не мести индексите на заварените заявки. */
    loadRecurringVersions().catch(function(){ return []; })
  ]).then(function(results){
    var bul = todayPickBulletin(results[0]);
    var todayVersions = Array.isArray(results[4]) ? results[4] : [];
    var todayMonday = recurringMondayOf(new Date());
    /* Изключванията за ТЕКУЩАТА седмица (recurring_task_skips). Глобалното
       маха задачата още на входа — както notice долу. Магазинното минава
       нататък като skip_stores на елемента и изважда САМО този обект от
       знаменателя му (todayItemInScope). */
    var todaySkips = Array.isArray(results[2]) ? results[2] : [];
    /* Пренесените за днес. Знаменателят се мести на ДВЕ места наведнъж:
       обектът излиза от днешния ден на ПЪРВОНАЧАЛНАТА задача (moved_stores) и
       влиза като собствен елемент на новия ден (carried_from по-долу). */
    var carriedRaw = (Array.isArray(results[3]) ? results[3] : []).filter(function(c){ return !!c.postponed_to; });
    /* Задачите „Само за информация" отпадат ТУК, на входа — таблото ги брои
       и в числителя, и в знаменателя, а те нямат отмятания и нямат как да се
       изпълнят. Виж taskIsNotice() в shared.js за пълния обхват. */
    var allRecurring = recurringApplyVersions(Array.isArray(results[1]) ? results[1] : [], todayVersions, todayMonday)
      .filter(function(t){ return !taskIsNotice(t) && !recurringIsSkipped(t.id, null, todaySkips); });
    var recurringToday = allRecurring.filter(function(t){ return recurringIsDueToday(t); });
    /* "Текущи/без срок" — нямат нито ден, нито час; recurringIsDueToday() ги връща false,
       затова наборите са естествено разделени, без припокриване */
    var recurringNoDue = allRecurring.filter(function(t){
      return (t.due_weekday===null || t.due_weekday===undefined) && !t.due_time;
    });

    var todayISO = toLocalISO(new Date());
    /* Задачите на бюлетина + многоседмичните (spans_from), чийто срок пада
       ДНЕС, но които са поставени в по-ранна седмица — техният бюлетин не е
       този и първата заявка не ги вижда. Обхватът е седмицата на днес;
       чернова не минава (само публикуван бюлетин), както навсякъде в „Днес".
       Виж loadSpanningTasks() в shared.js. */
    var todayWkMon = recurringMondayOf(new Date());
    var todayWkSun = spanWeekSunday(todayWkMon);
    var bulTasksPromise = Promise.all([
      bul ? sbGet('bulletin_tasks','bulletin_id=eq.'+bul.id) : Promise.resolve([]),
      loadSpanningTasks(todayWkMon, todayWkSun, false, toLocalISO(new Date()))
    ]).then(function(tt){ return mergeSpanningTasks(Array.isArray(tt[0])?tt[0]:[], tt[1]); });

    bulTasksPromise.then(function(tasksRaw){
      var allBulTasks = (Array.isArray(tasksRaw) ? tasksRaw : []).filter(function(t){ return !taskIsNotice(t); });
      /* Прозоречната еднократна задача влиза в набора САМО в деня на срока —
         същото, което recurringIsDueToday() прави за постоянната с прозорец.
         Иначе „Днес" я показва неизпълнена на всеки ден от прозореца, въпреки
         че работата е свършена, и я брои толкова пъти в знаменателя. */
      var regWinDates = {};
      allBulTasks.forEach(function(t){ if (taskIsWindow(t)) regWinDates[t.id] = taskWindowDates(t); });
      var regularToday = allBulTasks.filter(function(t){
        var w = regWinDates[t.id];
        if (w) return w[w.length-1] === todayISO;
        return taskIsDueOnDate(t, todayISO);
      });

      /* обединяваме двата типа задачи в общ формат за таблото - пазим
         target_stores, за да не броим задача в знаменателя на магазин, за
         който изобщо не важи (recurring нямат target_stores - важат за всички) */
      var items = [];
      regularToday.forEach(function(t){ items.push({ id:t.id, title:t.title, department:t.department, kind:'regular', module:t.linked_module||null, target_stores:t.target_stores||null }); });
      recurringToday.forEach(function(t){ items.push({ id:t.id, title:t.title, department:t.department, kind:'recurring', module:t.linked_module||null, target_stores:t.target_stores||null, skip_stores:recurringSkipStores(t.id, todaySkips) }); });

      var noDueItems = recurringNoDue.map(function(t){ return { id:t.id, title:t.title, department:t.department, kind:'recurring', skip_stores:recurringSkipStores(t.id, todaySkips) }; });

      if (!items.length && !noDueItems.length && !carriedRaw.length) { wrap.innerHTML = todayEmptyHtml('Няма задачи (нито от Бюлетин, нито постоянни).'); return; }

      var regIds = regularToday.map(function(t){ return t.id; });
      var recIds = recurringToday.map(function(t){ return t.id; });
      var noDueIds = recurringNoDue.map(function(t){ return t.id; });
      var allRecIds = recIds.concat(noDueIds); /* completion-и за двата recurring набора взимаме заедно */

      /* ПРОЗОРЕЧНИТЕ ЗАДАЧИ (due_window) — същият модел като в report.js.
         В НАБОРА задачата влиза само в деня на срока и това вече работи:
         recurringIsDueToday() минава през recurringReportDueOnWeekday(),
         която за прозоречна връща true единствено за последния ден. Тук се
         поправя ВТОРАТА половина — съпоставянето на отметката.
         Дотук и заявката, и филтърът долу искаха completion_date=ДНЕС, тоест
         обект, свършил „Ревизии 953" в понеделник, излизаше неизпълнил в
         сряда и висеше в знаменателя си. Прозорецът се смята веднъж и се
         ползва и от заявката, и от филтъра — разминат ли се двете, редът
         просто не се вижда и никой не разбира защо. */
      var recWinDates = {};
      recurringToday.forEach(function(t){
        if (recurringIsWindow(t)) recWinDates[t.id] = recurringWindowDatesForDate(t, new Date());
      });

      /* Дата и в самите ЗАЯВКИ, не само в JS филтъра долу. Без нея за
         постоянните задачи се теглеше ВСЯКО отмятане, правено някога -
         1595 реда на 10.09.2026. PostgREST реже на 1000 (Content-Range:
         0-999/1595) и понеже няма order, отрязаните са точно НАЙ-НОВИТЕ,
         тоест днешните. Същият дефект удари и дневния отчет (report.js) -
         09.09 излезе 0/18 за всичките осем постоянни задачи.
         Обикновените се затварят в самия ден. Постоянните - в обхвата на
         прозорците: всички дни от прозореца са <= днес, защото задачата
         влиза в набора само в деня на срока, тоест горната граница остава
         днешната дата. */
      var recLo = todayISO;
      allRecIds.forEach(function(id){
        (recWinDates[id]||[]).forEach(function(d){ if (d < recLo) recLo = d; });
      });
      /* Същото и за обикновените с прозорец: отмятането може да е от по-ранен
         ден и тесният eq.ДНЕС не би го върнал. Без прозорци заявката остава
         дословно същата като досега. */
      var regLo = todayISO;
      regIds.forEach(function(id){
        (regWinDates[id]||[]).forEach(function(d){ if (d < regLo) regLo = d; });
      });
      var regDateQ = regLo===todayISO ? ('&completion_date=eq.'+todayISO)
        : ('&completion_date=gte.'+regLo+'&completion_date=lte.'+todayISO);
      /* „🚫 Не се отнася за нас" се тегли ОТДЕЛНО и за СЕДМИЦАТА: редът носи
         деня на ЗАЯВЯВАНЕТО, който почти никога не е днешният, тоест тесните
         заявки горе изобщо не го виждат. Без това таблото пак брои обект,
         който е заявил, че задачата не важи за него. */
      var naDateQ = '&status=eq.not_applicable&completion_date=gte.'+todayWkMon+
                    '&completion_date=lte.'+todayWkSun;
      var recDateQ = '&completion_date=gte.'+recLo+'&completion_date=lte.'+todayISO;

      /* Задачите зад пренесените редове, които ги няма в заредените набори:
         обикновена от по-стар бюлетин, постоянна, спряна междувременно.
         Празен списък = нула заявки, тоест обичайният ден не струва нищо. */
      var carryNeedReg = todayMissingIds(carriedRaw,'task_id',allBulTasks);
      var carryNeedRec = todayMissingIds(carriedRaw,'recurring_task_id',allRecurring);
      Promise.all([
        regIds.length ? sbGet('task_completions','task_id=in.('+regIds.join(',')+')'+regDateQ) : Promise.resolve([]),
        allRecIds.length ? sbGet('task_completions','recurring_task_id=in.('+allRecIds.join(',')+')'+recDateQ) : Promise.resolve([]),
        sbGet('users','select=store_name&order=store_name'),
        carryNeedReg.length ? sbGet('bulletin_tasks','id=in.('+carryNeedReg.join(',')+')').catch(function(){return [];}) : Promise.resolve([]),
        /* Пренесените задачи се теглят по id — и те минават през версията за
           днешната седмица (заглавие и отдел). */
        carryNeedRec.length ? sbGet('recurring_tasks','id=in.('+carryNeedRec.join(',')+')').catch(function(){return [];}) : Promise.resolve([]),
        regIds.length ? sbGet('task_completions','task_id=in.('+regIds.join(',')+')'+naDateQ).catch(function(){return [];}) : Promise.resolve([]),
        allRecIds.length ? sbGet('task_completions','recurring_task_id=in.('+allRecIds.join(',')+')'+naDateQ).catch(function(){return [];}) : Promise.resolve([])
      ]).then(function(r2){
        var regComps = Array.isArray(r2[0]) ? r2[0] : [];
        var recComps = Array.isArray(r2[1]) ? r2[1] : [];
        var naReg = Array.isArray(r2[5]) ? r2[5] : [];
        var naRec = Array.isArray(r2[6]) ? r2[6] : [];
        var users = Array.isArray(r2[2]) ? r2[2] : [];
        var carryExtraReg = Array.isArray(r2[3]) ? r2[3] : [];
        var carryExtraRec = recurringApplyVersions(Array.isArray(r2[4]) ? r2[4] : [], todayVersions, todayMonday);
        var seen = {};
        var stores = users.filter(function(u){
          if (!isReportableStore(u.store_name) || seen[u.store_name]) return false;
          seen[u.store_name] = 1; return true;
        }).map(function(u){ return u.store_name; });
        /* Регионален accounting — само зачислените обекти (18.10.2026). */
        var scope = todayScope();
        if (scope) stores = stores.filter(function(s){ return scope.indexOf(s) >= 0; });

        if (!stores.length) { wrap.innerHTML = todayEmptyHtml('Няма намерени обекти.'); return; }

        /* нормализираме completion-ите в общ формат: {item_id, kind, store_name}
           - взимаме само status='done', за да не броим отложените (postponed)
           задачи като изпълнени в процента; пазим comment/photos, за да
           могат да се преглеждат директно тук, без да се отваря Бюлетин.
           За обикновени задачи филтрираме и по completion_date===днес -
           многодневна задача (Пон+Ср) не бива изпълнението от Понеделник
           да се показва като "изпълнено" и в сряда. */
        var comps = [];
        /* Прозоречната се затваря от отмятане на кой да е свой ден — същият
           предикат като при постоянната няколко реда по-долу. */
        regComps.forEach(function(c){
          var rwin = regWinDates[c.task_id];
          var rhit = rwin ? (!!c.completion_date && rwin.indexOf(String(c.completion_date).slice(0,10))>=0)
                          : ((c.completion_date||null)===todayISO);
          if(c.status==='done' && rhit) comps.push({ item_id:c.task_id, kind:'regular', store_name:c.store_name, comment:c.comment, photos:c.photos, files:c.files });
        });
        /* Постоянна задача: отмятането трябва да носи ДНЕШНАТА дата, а при
           прозоречна - кой да е ден от нейния прозорец (свършена в
           понеделник е свършена, макар срокът да е сряда). Дословно същият
           предикат като в report.js:collectDailyReportData.
           Дотук `!c.completion_date ||` пускаше и старите записи без дата -
           90 такива в базата, всичките отпреди полето да се пълни. Те се
           броят за изпълнени всеки ден завинаги: на 10.09.2026 даваха 15
           фантома (Осчетоводяване на минуси - 8 обекта, СПРАВКА МИНУСИ - 7)
           и таблото показваше 18/90 при реални 5.
           report.js изключва NULL нарочно още отпреди (виж коментара
           „184 фантома" в collectDailyReportData); таб „Днес" трябва да
           казва същото като писмото, което го огледалва. Прозоречната и без
           това изисква реална дата - NULL не е в нито един прозорец. */
        recComps.forEach(function(c){
          if (c.status !== 'done') return;
          var win = recWinDates[c.recurring_task_id];
          var hit = win ? (!!c.completion_date && win.indexOf(c.completion_date) >= 0)
                        : (c.completion_date === todayISO);
          if (hit) comps.push({ item_id:c.recurring_task_id, kind:'recurring', store_name:c.store_name, comment:c.comment, photos:c.photos, files:c.files });
        });

        /* ═══ ОТЛОЖЕНИТЕ С ДАТА (postponed_to) ═══════════════════════════
           Днешното явяване на обект, който го е пренесъл за друг ден, излиза
           от знаменателя МУ (не на всички) — работата не е отменена, а
           преместена. Редовете вече са изтеглени: те са със completion_date =
           днес и status 'postponed', тоест стоят в regComps/recComps. */
        items.forEach(function(it){
          var src = it.kind==='recurring' ? recComps : regComps;
          var f = it.kind==='recurring' ? 'recurring_task_id' : 'task_id';
          it.moved_stores = src.filter(function(c){
            return String(c[f])===String(it.id) && !!c.postponed_to && (c.completion_date||null)===todayISO;
          }).map(function(c){ return c.store_name; });
          /* „🚫 Не се отнася за нас" — обектът излиза от знаменателя си, точно
             като пренесения другаде ден и изключения за седмицата. Датата не
             участва: редът носи деня на заявяването (виж bulNaComp). */
          var naSrc = it.kind==='recurring' ? naRec : naReg;
          it.na_stores = naSrc.filter(function(c){
            /* Статусът се проверява и ТУК, не само в заявката. Заявката е
               отделна и филтрирана, но предикатът не бива да зависи от това:
               върне ли тя повече редове (стар клиент, кеш, друг повикващ),
               мълчаливо биха излезли от знаменателя обекти, които само са
               отметнали задачата. */
            return c.status==='not_applicable' && String(c[f])===String(it.id);
          }).map(function(c){ return c.store_name; });
        });
        /* Обратната посока: пренесените В днес стават собствени елементи, по
           един на обект (target_stores), защото задачата се очаква точно от
           него. Отметката им е в ПЪРВОНАЧАЛНИЯ ред, затова comps се пълни от
           самия пренесен ред, а не от заявките по днешна дата. */
        carriedRaw.forEach(function(c){
          var kind = c.recurring_task_id ? 'recurring' : 'regular';
          var id = c.recurring_task_id || c.task_id;
          var t = todayCarriedTask(kind, id, allBulTasks, allRecurring, carryExtraReg, carryExtraRec);
          if (!t || taskIsNotice(t)) return;
          /* Пренесен ред на постоянна задача, изключена за седмицата за този
             обект (или глобално) — обектът не я дължи (15.10.2026). */
          if (kind === 'recurring' && recurringIsSkipped(id, c.store_name, todaySkips)) return;
          items.push({ id:id, title:t.title, department:t.department, kind:kind, module:t.linked_module||null,
                       target_stores:[c.store_name], carried_from:(c.completion_date||null) });
          if (c.status === 'done') comps.push({ item_id:id, kind:kind, store_name:c.store_name, comment:c.comment, photos:c.photos, files:c.files });
        });
        todayCache = { items:items, noDueItems:noDueItems, comps:comps, stores:stores,
                       day:todayISO, tasksOk:todayTaskReadFails() === failsBefore };
        renderTodayDashboard(wrap, items, noDueItems, comps, stores);
      }).catch(function(){
        wrap.innerHTML = '<div style="color:#dc2626;padding:40px;text-align:center;">Грешка при зареждане на статистиката.</div>';
      });
    }).catch(function(){
      wrap.innerHTML = '<div style="color:#dc2626;padding:40px;text-align:center;">Грешка при зареждане на задачите.</div>';
    });
  }).catch(function(){
    wrap.innerHTML = '<div style="color:#dc2626;padding:40px;text-align:center;">Грешка при зареждане.</div>';
  });
}

/* Смяна на филтъра по магазин — рендира наново от кеша, без нова заявка */
/* Обектите на регионалния accounting (roleRegionalScope в shared.js) или null. */
function todayScope(){ return typeof roleRegionalScope === 'function' ? roleRegionalScope() : null; }
function todayFilterChange(sel){
  var scope = todayScope();
  if (scope && scope.indexOf(sel.value) < 0) return; /* без „всички" и без чужд обект */
  todayFilterStore = sel.value;
  /* при филтриране към конкретен магазин - разгъваме го автоматично, за да
     не се налага двоен клик (избери от dropdown + после пак кликни картата) */
  todayExpandedStore = sel.value==='all' ? null : sel.value;
  var wrap = todayDayWrap();
  if (!wrap || !todayCache) return;
  renderTodayDashboard(wrap, todayCache.items, todayCache.noDueItems, todayCache.comps, todayCache.stores);
}

/* Смяна на разгънатия магазин (accordion) - рендира наново от кеша */
function todayToggleStore(el){
  var storeName = el.dataset.store;
  todayExpandedStore = (todayExpandedStore===storeName) ? null : storeName;
  var wrap = todayDayWrap();
  if (!wrap || !todayCache) return;
  renderTodayDashboard(wrap, todayCache.items, todayCache.noDueItems, todayCache.comps, todayCache.stores);
}

function todayEmptyHtml(msg){
  return '<div style="padding:60px 20px;text-align:center;color:#94a3b8;">' +
    '<div style="font-size:34px;margin-bottom:10px;">📭</div>' +
    '<div style="font-size:14px;">' + esc(msg) + '</div></div>';
}

/* items: [{id, title, department, kind:'regular'|'recurring'}]
   comps: [{item_id, kind, store_name}] */
/* items: [{id, title, department, kind:'regular'|'recurring', target_stores}]
   comps: [{item_id, kind, store_name}]
   Само задачите, за които store е в обхват (target_stores празно/null = всички,
   или store е изрично включен), влизат в знаменателя на конкретния магазин. */
/* ─── ПРЕНЕСЕНИ ЗАДАЧИ (task_completions.postponed_to) ──────────────────
   Кои id-та от пренесените редове ги няма в заредения набор. */
function todayMissingIds(carried, field, pool){
  var out = [];
  (carried||[]).forEach(function(c){
    if (!c[field]) return;
    var id = String(c[field]);
    if ((pool||[]).some(function(x){ return String(x.id)===id; })) return;
    if (out.indexOf(id) < 0) out.push(id);
  });
  return out;
}
/* Задачата зад пренесен ред: първо от заредените (днешният бюлетин, активните
   постоянни), после от доизтеглените по id. */
function todayCarriedTask(kind, id, bulArr, recArr, extraReg, extraRec){
  var pools = kind==='recurring' ? [recArr, extraRec] : [bulArr, extraReg];
  for (var i=0;i<pools.length;i++){
    var hit = (pools[i]||[]).find(function(x){ return String(x.id)===String(id); });
    if (hit) return hit;
  }
  return null;
}
/* Важи ли елементът за обекта днес: в обхвата на target_stores И не е
   изключен за седмицата за него (skip_stores — само постоянни задачи).
   Едно условие за процента и за разгънатия списък, за да не се разминат. */
function todayItemInScope(it, store){
  if (it.skip_stores && it.skip_stores.indexOf(store) >= 0) return false;
  /* Обект, ПРЕНЕСЪЛ задачата за друг ден (task_completions.postponed_to) —
     днес не я дължи и излиза от знаменателя си. Броенето му е на новия ден,
     където същата задача влиза като отделен елемент само за него. */
  if (it.moved_stores && it.moved_stores.indexOf(store) >= 0) return false;
  /* Заявил „не се отнася за нас" — задачата изобщо не е негова. */
  if (it.na_stores && it.na_stores.indexOf(store) >= 0) return false;
  return !it.target_stores || !it.target_stores.length || it.target_stores.indexOf(store)>=0;
}
function todayStoreStats(store, items, comps){
  var scoped = items.filter(function(it){ return todayItemInScope(it, store); });
  var total = scoped.length;
  var done = scoped.filter(function(it){
    return comps.some(function(c){ return c.item_id===it.id && c.kind===it.kind && c.store_name===store; });
  }).length;
  var pct = total ? Math.round(done/total*100) : 0;
  return { done:done, total:total, pct:pct };
}
function todayDotColor(p){ return p===100 ? '#16a34a' : p>=50 ? '#e0a425' : '#dc2626'; }
function todayPctColor(p){ return p===100 ? '#16a34a' : p>=50 ? '#b6841e' : '#dc2626'; }

function todayStatCard(num, label, color, extraHtml){
  return '<div style="background:#fff;border:1px solid #eef1f6;border-radius:10px;padding:16px;text-align:center;">' +
    '<div style="font-size:26px;font-weight:800;color:' + color + ';">' + num + '</div>' +
    '<div style="font-size:11.5px;color:#64748b;margin-top:4px;">' + label + '</div>' +
    (extraHtml || '') + '</div>';
}

/* Тенденция спрямо вчера — стрелка + delta в проценти */
function todayTrendHtml(currentPct, snapshot){
  if (!snapshot) return '';
  var diff = currentPct - snapshot.overall_pct;
  var arrow = diff > 0 ? '↑' : diff < 0 ? '↓' : '→';
  var color = diff > 0 ? '#16a34a' : diff < 0 ? '#dc2626' : '#94a3b8';
  var sign = diff > 0 ? '+' : '';
  return '<div style="font-size:10px;color:' + color + ';margin-top:4px;font-weight:600;">' + arrow + ' ' + sign + diff + '% спрямо вчера</div>';
}

/* Записва тих snapshot на днешните числа (upsert по period_type+period_key) -
   захранва утрешната тенденция. Не блокира и не показва грешки на потребителя
   - ако не мине, просто няма да има тенденция утре, не е критично.
   Записал ли е вечерният отчет вече (или не се разбере дали е) → не пише:
   неговото число е окончателното, както при снимката по обект. */
function todaySaveSnapshot(overallPct, totalDone, totalAll){
  var todayKey = toLocalISO(new Date());
  todayFinalStores(todayKey).then(function(finals){
    if (!finals || Object.keys(finals).length) return null;
    return sbGet('report_snapshots','period_type=eq.daily&period_key=eq.'+todayKey);
  }).then(function(rows){
    if (!rows) return;
    var existing = Array.isArray(rows) && rows.length ? rows[0] : null;
    var payload = { overall_pct: overallPct, total_done: totalDone, total_all: totalAll };
    if (existing) sbPatch('report_snapshots','id=eq.'+existing.id, payload);
    else {
      payload.period_type = 'daily'; payload.period_key = todayKey;
      sbPost('report_snapshots', payload);
    }
  }).catch(function(){});
}
/* ═══ СНИМКА ПО ОБЕКТ (етап 2а, 30.12.2026) — today_store_snapshots ═══
   Показва се само в раздел „Анализ“ (етап 2б-1, долу).
   Ред = ден × обект; UPSERT — последното отваряне печели, но САМО за
   зареденото: колона на незареден източник не се праща, за да не изтрие
   по-ранната стойност за деня (няма ли такава, в базата остава null).
   Регионалният пише само своите обекти, със същите числа.
   pct_source (31.12.2026): 'dnes' оттук, 'report' от вечерния отчет
   (send-scheduled-report). След него процентът е окончателен — оттук се
   пращат само чакащите. */
var TODAY_SNAP_EXTRA = LOGISTICS_WAREHOUSES.concat(['Сервиз Троян']);   /* без ред в списъка, но задържат товари */

/* Провалените четения на таблиците, от които се смята процентът. */
function todayTaskReadFails(){
  return ['bulletins','bulletin_tasks','recurring_tasks','recurring_task_skips','recurring_task_versions','task_completions']
    .reduce(function(n, t){ return n + (sbGetFails[t] || 0); }, 0);
}
/* Чиста функция. cache = todayCache; groups = todayPendGroups() (null = разделът
   го няма); pendOk = {transfers, loading, orders} → зареден ли е докрай.
   Обектите извън списъка имат само чакащи, без pct / done / total / missed.
   finals = {обект: true} за редовете с pct_source 'report'; null = не се е
   прочело → процент не се праща за никого.
   TODAY_SNAP_EXTRA влизат и с 0 чакащи — иначе сутрешното число на склад,
   отметнал всичко до вечерта, би останало за деня. */
function todayStoreSnapshotRows(cache, groups, pendOk, scope, nowISO, finals){
  var extra = TODAY_SNAP_EXTRA.concat((groups || []).map(function(g){ return g.store; }))
    .filter(function(s, i, a){ return cache.stores.indexOf(s) < 0 && a.indexOf(s) === i; });
  var allOk = !!groups && TODAY_PEND_SRC.every(function(s){ return pendOk[s.key]; });
  return cache.stores.concat(extra).filter(function(s){ return !scope || scope.indexOf(s) >= 0; }).map(function(store){
    var row = { day:cache.day, store_name:store, updated_at:nowISO };
    var g = (groups || []).filter(function(x){ return x.store === store; })[0];
    TODAY_PEND_SRC.forEach(function(s){
      if (groups && pendOk[s.key]) row['pend_' + s.key] = g ? g.by[s.key] : 0;
    });
    /* Най-старото е от трите заедно — само когато и трите са заредени. */
    if (allOk) row.oldest_pending = g ? g.oldestAge : null;
    if (cache.tasksOk && finals && !finals[store] && extra.indexOf(store) < 0) {
      var st = todayStoreStats(store, cache.items, cache.comps);
      row.pct = st.total ? st.pct : null;   /* нищо дължимо днес — „0%“ би изглеждало като провал */
      row.done = st.done;
      row.total = st.total;
      row.pct_source = 'dnes';
      row.missed = cache.items.filter(function(it){
        return todayItemInScope(it, store) && !cache.comps.some(function(c){ return c.item_id===it.id && c.kind===it.kind && c.store_name===store; });
      }).map(function(it){
        return { id:it.id, kind:it.kind==='recurring' ? 'recurring' : 'bulletin', title:it.title, module:it.module || null };
      });
    }
    return row;
  });
}
/* Обектите с окончателен процент за деня (pct_source 'report') → {обект: true};
   null = не се е прочело. */
function todayFinalStores(day){
  return sbGetOk('today_store_snapshots', 'day=eq.' + day + '&select=store_name,pct_source').then(function(res){
    if (!res.ok) { console.error('todayFinalStores: pct_source не се прочете, без запис на процент — ' + res.error); return null; }
    var finals = {};
    res.rows.forEach(function(r){ if (r.pct_source === 'report') finals[r.store_name] = true; });
    return finals;
  });
}
/* Вика се след всеки рендер, пише веднъж на зареждане — когато и трите
   източника са отговорили (или са паднали). Провалът е тих за потребителя
   (решение 30.12.2026: фонов запис, без toast), но се брои и се логва.
   Един POST на набор колони: PostgREST иска еднакви ключове (PGRST102). */
function todaySaveStoreSnapshots(groups){
  if (todayStoreSnapDone || !todayCache || !todayCache.day) return;
  if (todayPendAvailable() && TODAY_PEND_SRC.some(function(s){ return !todayPendCache[s.key]; })) return;
  todayStoreSnapDone = true;
  var cache = todayCache, pend = todayPendCache;   /* табът може да се презареди, докато се чете */
  todayFinalStores(cache.day).then(function(finals){ todaySendStoreSnapshots(cache, pend, groups, finals); });
}
function todaySendStoreSnapshots(cache, pend, groups, finals){
  try {
    var ok = {}, sets = {};
    TODAY_PEND_SRC.forEach(function(s){ ok[s.key] = !!(pend[s.key] && pend[s.key].ok); });
    todayStoreSnapshotRows(cache, groups, ok, todayScope(), new Date().toISOString(), finals).forEach(function(r){
      var k = Object.keys(r).join();
      (sets[k] = sets[k] || []).push(r);
    });
    var url = API + '/today_store_snapshots?on_conflict=day,store_name';
    Promise.all(Object.keys(sets).map(function(k){
      return fetch(url, {
        method:'POST',
        headers:Object.assign({}, H, { 'Prefer':'resolution=merge-duplicates,return=minimal' }),
        body:JSON.stringify(sets[k])
      }).then(function(r){ return sbWriteResult('todaySaveStoreSnapshots', url, r); }) /* console.error е вътре */
        .catch(sbNetFail('todaySaveStoreSnapshots', url));
    })).then(function(res){ if (res.some(function(x){ return !x.ok; })) todayStoreSnapFailed(); });
  } catch(e) {
    console.error('todaySaveStoreSnapshots: ' + ((e && e.message) || e));
    todayStoreSnapFailed();
  }
}
function todayStoreSnapFailed(){
  try { sessionStorage.setItem('today_store_snap_fails', String((parseInt(sessionStorage.getItem('today_store_snap_fails'), 10) || 0) + 1)); } catch(e) {}
}
/* Взима вчерашния snapshot, за да изчислим тенденцията днес. */
function todayFetchYesterdaySnapshot(cb){
  var y = new Date(); y.setDate(y.getDate()-1);
  var yKey = toLocalISO(y);
  sbGet('report_snapshots','period_type=eq.daily&period_key=eq.'+yKey).then(function(rows){
    cb(Array.isArray(rows) && rows.length ? rows[0] : null);
  }).catch(function(){ cb(null); });
}

function todayStoreFilterHtml(stores, selected){
  var h = '<select onchange="todayFilterChange(this)" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 12px;font-size:13px;background:#fff;color:#0f172a;cursor:pointer;">';
  /* Регионалният accounting няма „всички" — само своите обекти. */
  if (!todayScope()) h += '<option value="all"' + (selected==='all' ? ' selected' : '') + '>Всички обекти</option>';
  stores.forEach(function(s){
    h += '<option value="' + esc(s) + '"' + (selected===s ? ' selected' : '') + '>' + esc(s) + '</option>';
  });
  h += '</select>';
  return h;
}

/* Зарежда кросмодулното обобщение (Разлики/За връщане/Каса/Стока на път/
   Палети) - същата функция, която захранва и седмичния имейл репорт
   (report.js), само че тук се показва живо в самия таб, не само веднъж
   седмично по имейл. */
function todayLoadCross(){
  if (typeof collectCrossModuleWeeklySummary !== 'function') return; /* report.js не е зареден */
  collectCrossModuleWeeklySummary(function(cross){
    todayCrossCache = cross;
    var wrap = todayDayWrap();
    if (wrap && todayCache) renderTodayDashboard(wrap, todayCache.items, todayCache.noDueItems, todayCache.comps, todayCache.stores);
  });
}

/* Обвивка около buildCrossModuleSectionHtml (report.js) с бяла картова
   рамка, съгласувана с останалите секции в "Днес" - само admin/accounting
   (canEdit), защото включва счетоводни данни (Сторно/Равнение), и само в
   общия изглед (без филтър по 1 обект), защото е компания-wide обобщение. */
function todayCrossModuleWrapperHtml(){
  if (typeof canEdit !== 'function' || !canEdit()) return '';
  if (typeof collectCrossModuleWeeklySummary !== 'function' || typeof buildCrossModuleSectionHtml !== 'function') return '';
  if (todayFilterStore !== 'all') return '';
  if (!todayCrossFetched) { todayCrossFetched = true; todayLoadCross(); }

  if (todayCrossCache === null) {
    return '<div style="background:#fff;border:1px solid #eef1f6;border-radius:12px;padding:16px 18px;margin-top:14px;font-size:12px;color:#94a3b8;">⏳ Зареждане на обобщението от другите табове...</div>';
  }
  var inner = buildCrossModuleSectionHtml(todayCrossCache);
  if (!inner) return '';
  return '<div style="background:#fff;border:1px solid #eef1f6;border-radius:12px;padding:16px 18px 4px;margin-top:14px;">' + inner + '</div>';
}

/* „➖ Минуси" (23.10.2026): ред по включен обект — незакрити · непопълнени ·
   свръхсторно. Същото изчисление като брояча на обекта и известието
   minus_unfilled (mnLoadSummary в minusi.js). Регионалният accounting вижда
   само своите обекти; филтърът по обект стеснява до него. Без включени
   обекти — картата я няма. Грешка → червен ред „Непълни данни", не празна
   карта. */
function todayMinusiHtml(){
  if (typeof mnLoadSummary !== 'function') return '';
  if (!todayMnFetched) {
    todayMnFetched = true;
    mnLoadSummary(null).then(function(res){
      todayMnCache = res || { ok: false, error: 'няма отговор' };
      var wrap = todayDayWrap();
      if (wrap && todayCache) renderTodayDashboard(wrap, todayCache.items, todayCache.noDueItems, todayCache.comps, todayCache.stores);
    });
  }
  if (todayMnCache === null) return '';
  var box = function(inner){ return '<div id="td-minusi" style="background:#fff;border:1px solid #eef1f6;border-radius:12px;padding:16px 18px;margin-top:14px;">' +
    '<div style="font-size:13px;font-weight:800;color:#1f2937;margin-bottom:8px;">➖ Минуси</div>' + inner + '</div>'; };
  if (!todayMnCache.ok) return box('<div id="td-minusi-err" style="color:#b91c1c;font-weight:600;font-size:12.5px;">⚠️ Непълни данни — ' + esc(todayMnCache.error || '') + '</div>');
  var scope = todayScope();
  var rows = todayMnCache.rows.filter(function(r){
    if (scope && scope.indexOf(r.store) < 0) return false;
    return todayFilterStore === 'all' || r.store === todayFilterStore;
  });
  if (!rows.length) return '';
  var h = '<table style="width:100%;font-size:12.5px;border-collapse:collapse;"><tr style="color:#64748b;text-align:left;">' +
    '<th>Обект</th><th style="text-align:right;">Незакрити</th><th style="text-align:right;">Непопълнени</th><th style="text-align:right;">Свръхсторно</th></tr>';
  rows.forEach(function(r){
    h += '<tr class="td-mn-row" data-store="' + escAttr(r.store) + '"><td>' + esc(r.store) + '</td>' +
      '<td style="text-align:right;">' + r.open + '</td>' +
      '<td style="text-align:right;' + (r.unfilled ? 'color:#b91c1c;font-weight:700;' : '') + '">' + r.unfilled + '</td>' +
      '<td style="text-align:right;' + (r.over ? 'color:#b91c1c;font-weight:700;' : '') + '">' + r.over + '</td></tr>';
  });
  return box(h + '</table>');
}

/* Рендира задачите без срок за конкретен обект — визуално отделени, не участват в % */
/* Показва коментар/снимки на вече изпълнена задача - за да не се налага
   отваряне на Бюлетин, за да се прегледа съдържанието на "вид задача с
   коментар/снимка". */
function todayCompletionExtras(compObj){
  var h = '<div style="margin:6px 0 0 32px;padding:8px 10px;background:#f8fafc;border-radius:7px;border:1px solid #f1f5f9;">';
  if (compObj.comment) h += '<div style="font-size:12px;color:#475569;">💬 ' + esc(compObj.comment) + '</div>';
  /* tcAttachHtml() (bulletin.js) решава по разширението: снимка -> миниатюра,
     документ -> връзка с име. Важи и за старите .xlsx в photos. */
  var att = tcAttachListHtml(compObj, 52);
  if (att) {
    h += '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:' + (compObj.comment ? '6px' : '0') + ';">' + att + '</div>';
  }
  h += '</div>';
  return h;
}

/* ═══ СНИМКИ ЗА ПРЕГЛЕД — bulk изглед на всички отмятания със снимка или
   документ по задачите от ТЕКУЩИЯ БЮЛЕТИН, БЕЗ филтър по дата, за да не се
   налага отваряне на всяка задача поотделно. Lazy-loaded - само при първо
   разгъване на секцията, не при всяко зареждане на "Днес".
   Дотук тук пишеше „снимки тази седмица", а заявките долу нямат никакво
   ограничение по дата — описание, което не отговаря на кода, е по-лошо от
   липсващо: следващият го чете и не проверява. Обхватът е по ЗАДАЧИ
   (задачите на бюлетина + всички активни постоянни), не по период. ═══ */
function todayLoadPhotoQueue(cb){
  sbGet('bulletins',todayBulletinQuery()).then(function(bulRes){
    var bul = todayPickBulletin(bulRes);
    /* Многоседмичните също: обект, качил снимка към задача, чийто бюлетин е
       по-ранна седмица, иначе изобщо не се появява в опашката за преглед. */
    var photoWkMon = recurringMondayOf(new Date());
    var bulTasksPromise = Promise.all([
      bul ? sbGet('bulletin_tasks','bulletin_id=eq.'+bul.id) : Promise.resolve([]),
      loadSpanningTasks(photoWkMon, spanWeekSunday(photoWkMon), false, toLocalISO(new Date()))
    ]).then(function(tt){ return mergeSpanningTasks(Array.isArray(tt[0])?tt[0]:[], tt[1]); });
    Promise.all([bulTasksPromise, sbGet('recurring_tasks','active=eq.true'),
      loadRecurringVersions().catch(function(){ return []; })]).then(function(r2){
      var regTasks = Array.isArray(r2[0]) ? r2[0] : [];
      /* Заглавието в опашката със снимки — за днешната седмица. */
      var recTasks = recurringApplyVersions(Array.isArray(r2[1]) ? r2[1] : [],
        Array.isArray(r2[2]) ? r2[2] : [], recurringMondayOf(new Date()));
      var titleMap = {};
      regTasks.forEach(function(t){ titleMap['regular:'+t.id] = t.title; });
      recTasks.forEach(function(t){ titleMap['recurring:'+t.id] = t.title; });
      var regIds = regTasks.map(function(t){ return t.id; });
      var recIds = recTasks.map(function(t){ return t.id; });
      Promise.all([
        /* or(...) вместо photos=not.is.null: отмятане само с документ няма
           photos и иначе не влиза в опашката за преглед изобщо. */
        regIds.length ? sbGet('task_completions','task_id=in.('+regIds.join(',')+')&or=(photos.not.is.null,files.not.is.null)') : Promise.resolve([]),
        recIds.length ? sbGet('task_completions','recurring_task_id=in.('+recIds.join(',')+')&or=(photos.not.is.null,files.not.is.null)') : Promise.resolve([])
      ]).then(function(r3){
        var regComps = Array.isArray(r3[0]) ? r3[0] : [];
        var recComps = Array.isArray(r3[1]) ? r3[1] : [];
        var entries = [];
        regComps.forEach(function(c){
          if ((c.photos && c.photos.length) || (c.files && c.files.length)) entries.push({ title: titleMap['regular:'+c.task_id]||'(неизвестна задача)', store:c.store_name, comment:c.comment, photos:c.photos||[], files:c.files||[], completedAt:c.completed_at });
        });
        recComps.forEach(function(c){
          if ((c.photos && c.photos.length) || (c.files && c.files.length)) entries.push({ title: titleMap['recurring:'+c.recurring_task_id]||'(неизвестна задача)', store:c.store_name, comment:c.comment, photos:c.photos||[], files:c.files||[], completedAt:c.completed_at });
        });
        entries.sort(function(a,b){ return new Date(b.completedAt) - new Date(a.completedAt); }); /* най-новите отгоре */
        cb(entries);
      }).catch(function(){ cb([]); });
    }).catch(function(){ cb([]); });
  }).catch(function(){ cb([]); });
}
function todayPhotoQueueHtml(entries){
  if (!entries.length) return '<div style="padding:20px;color:#94a3b8;font-size:12.5px;text-align:center;">Няма качени файлове тази седмица.</div>';
  var h = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;padding:6px 18px 16px;">';
  entries.forEach(function(e){
    /* Документите вървят заедно със снимките: и двете са „качено за
       преглед". Плочката им обаче е иконка, не <img> — .xlsx като картинка
       е точно счупеният вид, който се поправя тук. */
    (e.photos||[]).concat(e.files||[]).forEach(function(p){
      var isPhoto = tcIsPhotoName(p.filename||p.name||'');
      h += '<a href="' + p.url + '" target="_blank" style="display:block;text-decoration:none;color:inherit;">';
      h += '<div style="border:1px solid #eef1f6;border-radius:8px;overflow:hidden;background:#fff;">';
      h += isPhoto
        ? '<img src="' + p.url + '" style="width:100%;height:100px;object-fit:cover;display:block;">'
        : '<div style="height:100px;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#f8fafc;gap:4px;">' +
          '<div style="font-size:26px;">📄</div>' +
          '<div style="font-size:10px;color:#64748b;padding:0 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;">' + esc(p.filename||p.name||'документ') + '</div></div>';
      h += '<div style="padding:6px 8px;">';
      h += '<div style="font-size:11px;font-weight:600;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(e.title) + '</div>';
      h += '<div style="font-size:10px;color:#94a3b8;">' + esc(e.store) + '</div>';
      h += '</div></div></a>';
    });
  });
  h += '</div>';
  return h;
}
/* Разгъва/свива секцията; при първо разгъване извиква зареждането веднъж
   (todayPhotosCache===null означава "още не е зареждано"). */
function todayTogglePhotoQueue(){
  todayPhotosExpanded = !todayPhotosExpanded;
  var wrap = todayDayWrap();
  if (todayPhotosExpanded && todayPhotosCache===null) {
    todayLoadPhotoQueue(function(entries){
      var scope = todayScope();
      todayPhotosCache = scope ? entries.filter(function(e){ return scope.indexOf(e.store) >= 0; }) : entries;
      if (wrap && todayCache) renderTodayDashboard(wrap, todayCache.items, todayCache.noDueItems, todayCache.comps, todayCache.stores);
    });
  }
  if (wrap && todayCache) renderTodayDashboard(wrap, todayCache.items, todayCache.noDueItems, todayCache.comps, todayCache.stores);
}
function todayPhotoQueueSectionHtml(){
  var photoCount = todayPhotosCache ? todayPhotosCache.reduce(function(s,e){ return s + (e.photos||[]).length + (e.files||[]).length; }, 0) : null;
  var h = '<div style="background:#fff;border:1px solid #eef1f6;border-radius:12px;margin-top:12px;overflow:hidden;">';
  h += '<div onclick="todayTogglePhotoQueue()" style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;cursor:pointer;">';
  h += '<div style="font-size:14px;font-weight:700;">📷 Качени за преглед' + (photoCount!==null ? ' (' + photoCount + ')' : '') + '</div>';
  h += '<span style="font-size:12px;color:#94a3b8;transform:rotate(' + (todayPhotosExpanded?'180deg':'0deg') + ');transition:transform .15s;">▾</span>';
  h += '</div>';
  if (todayPhotosExpanded) {
    h += todayPhotosCache===null
      ? '<div style="padding:24px;text-align:center;color:#94a3b8;">⏳ Зареждане...</div>'
      : todayPhotoQueueHtml(todayPhotosCache);
  }
  h += '</div>';
  return h;
}

function todayNoDueRowsHtml(noDueItems, comps, storeName){
  /* Изключената за седмицата за ТОЗИ обект не е „текуща" за него. */
  noDueItems = noDueItems.filter(function(it){ return !(it.skip_stores && it.skip_stores.indexOf(storeName) >= 0); });
  if (!noDueItems.length) return '';
  var h = '<div style="border-top:1px solid #f1f5f9;padding:10px 18px 12px;background:#fafbfc;">';
  h += '<div style="font-size:10.5px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px;">📋 Текущи / без срок — не участват в %</div>';
  noDueItems.forEach(function(it){
    var isDone = comps.some(function(c){ return c.item_id===it.id && c.kind===it.kind && c.store_name===storeName; });
    var d = DEPTS[it.department] || DEPTS.trade;
    h += '<div style="display:flex;align-items:center;gap:12px;padding:6px 0;">';
    h += '<div style="width:18px;height:18px;border-radius:5px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:10px;' + (isDone ? 'background:#dcfce7;color:#16a34a;' : 'background:#eef1f6;color:transparent;border:1.5px dashed #cbd5e1;') + '">' + (isDone ? '✓' : '') + '</div>';
    h += '<div style="flex:1;min-width:0;"><div style="font-size:12.5px;font-weight:500;color:' + (isDone ? '#94a3b8;text-decoration:line-through;' : '#475569;') + '">🔁 ' + esc(it.title) + '</div></div>';
    h += '<span style="font-size:9.5px;font-weight:700;padding:1px 7px;border-radius:20px;background:' + d.bg + ';color:' + d.hdr + ';white-space:nowrap;">' + d.icon + ' ' + d.label + '</span>';
    h += '</div>';
  });
  h += '</div>';
  return h;
}

/* ═══ „ИЗИСКВА НАМЕСА“ — какво чака обекта (решения 30.12.2026) ═══
   Три източника: трансфери, товарни листи, клиентски заявки. Всички дни са
   РАБОТНИ — workdaysBetween() от shared.js, без събота, неделя и празници.
   Показва се САМО в таб „Днес“. НЕ влиза в Бюлетина, в дневния и седмичния
   имейл и в „План за деня“. Седмичният отчет има своя секция „застояли“ с
   друг праг (app_settings.transfer_stale_days, 7) и в КАЛЕНДАРНИ дни — двете
   числа се различават нарочно, затова праговете тук са константи.
   Правилата не се преписват, викат се функциите на модулите:
   reportTransferOpenStates (report.js), llLiveRows / llHandled (loading.js —
   същото като llStoreWaitRows), isLate / coWaitingSupplier (shared.js) и
   calcElapsed (client-orders.js) — същото като банера при вход. */
var TODAY_PEND_DAYS = 2;           /* „в път“ / „чака прехвърляне“ / ред от лист — СТРОГО над 2 раб. дни */
var TODAY_PEND_NOT_DEPARTED = 1;   /* неизпратен трансфер — поне 1 раб. ден след depart_date */
var TODAY_PEND_ORDER_DAYS = 7;     /* заявка — поне 7 раб. дни, като old7 в showLoginBanner */
var TODAY_PEND_ORDER_CLOSED = ['done','refused','postponed','arrived'];
var TODAY_PEND_KIND = { pallet:'Палет', roll:'Руло', bulk:'Насип', carton:'Кашон' };
var TODAY_PEND_WHY = { transit:'в път', reship:'чака прехвърляне', problem:'проблем', not_departed:'не е тръгнал',
  unanswered:'чака отговор', late:'изтекла дата', old:'7+ раб. дни' };
var TODAY_PEND_SRC = [
  { key:'transfers', title:'Трансфери', card:'Трансфери', err:'Трансферите не се заредиха' },
  { key:'loading', title:'Товарни листи', card:'Товарни листи', err:'Товарните листи не се заредиха' },
  { key:'orders', title:'Клиентски заявки', card:'Заявки', err:'Клиентските заявки не се заредиха' }
];
var todayPendCache = {};      /* по източник: няма ключ = зарежда се; {ok:false} = непълно четене; {ok:true, data} */
var todayPendFetched = false;
var todayPendSeq = {};        /* по източник: закъснял отговор не презаписва новия */

/* Работните дни от дата / timestamp до refDate; без валидна дата → null. */
function todayPendAge(ts, refDate){
  if (!ts) return null;
  var s = String(ts);
  var d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T00:00:00' : s);
  return isNaN(d.getTime()) ? null : workdaysBetween(d, refDate);
}
/* Товарът се брои ВЕДНЪЖ: печели първото му чакащо състояние, в реда на
   reportTransferOpenStates (проблемът е пръв) — както в седмичния отчет.
   Неизпратен бус / камион идва оттам като 'transit', мерен от depart_date;
   тук става 'not_departed' при изпращача, за да не се брои два пъти. */
function todayPendTransfers(src, refDate, add){
  var tMap = {}, succ = {}, evMap = {};
  (src.transfers || []).forEach(function(t){ if (t && t.id) tMap[t.id] = t; });
  (src.cargo || []).forEach(function(c){ if (c && c.prev_cargo_id) succ[c.prev_cargo_id] = 1; });
  (src.evs || []).forEach(function(e){ if (e && e.cargo_id) (evMap[e.cargo_id] = evMap[e.cargo_id] || []).push(e); });
  (src.cargo || []).forEach(function(c){
    var t = c && tMap[c.transfer_id];
    if (!t) return;
    var hit = null;
    reportTransferOpenStates(t, c, evMap[c.id], !!succ[c.id], refDate).forEach(function(s){
      if (hit) return;
      if (s.reason === 'transit' && t.mode !== 'courier' && !t.departed_at && t.depart_date) {
        var late = todayPendAge(t.depart_date, refDate);
        if (late !== null && late >= TODAY_PEND_NOT_DEPARTED) hit = { reason:'not_departed', store:t.from_store, age:late };
        return;
      }
      var age = todayPendAge(s.since, refDate);
      if (s.reason === 'problem' || (age !== null && age > TODAY_PEND_DAYS)) hit = { reason:s.reason, store:s.store, age:age || 0 };
    });
    if (hit) add(hit.store, { src:'transfers', doc:t.id, docLabel:t.transfer_num || '—', cargo:c.id, qty:c.qty, label:(t.transfer_num || '—') + ' #' + (c.position || '?'),
      detail:(TODAY_PEND_KIND[c.kind] || c.kind || '') + (c.qty > 1 ? ' ×' + c.qty : ''), reason:hit.reason, age:hit.age });
  });
}
/* Листът няма номер — познава се по склада и датата, както в картата на обекта.
   Ред „За друг обект“ е обработен (llHandled): чака склада, не обекта. */
function todayPendLoading(lists, refDate, add){
  (lists || []).forEach(function(l){
    if (!l || l.status !== 'sent') return;
    var age = todayPendAge(l.sent_at, refDate);
    if (age === null || age <= TODAY_PEND_DAYS) return;
    var live = llLiveRows(l.loading_list_items), total = {}, label = (l.warehouse || '—') + ' · ' + fmtDate(l.list_date);
    live.forEach(function(it){ total[it.store_name] = (total[it.store_name] || 0) + 1; });
    live.forEach(function(it){
      if (llHandled(it)) return;
      add(it.store_name, { src:'loading', doc:l.id, docLabel:label, docTotal:total[it.store_name], label:label,
        detail:llKindLabel(it) + (it.purchase_doc ? ' · ' + it.purchase_doc : ''), reason:'unanswered', age:age });
    });
  });
}
/* Заявката чака ИЗПЪЛНИТЕЛЯ си; Централен офис не се брои, складовете — да.
   isLate / calcElapsed смятат спрямо TODAY (shared.js), не спрямо refDate —
   todayPendGroups подава същия ден. Дните при „изтекла дата“ са закъснението,
   както в lateBadge (поне 1); при „7+“ — изминалите от подаването. */
function todayPendOrders(orders, refDate, add){
  (orders || []).forEach(function(o){
    if (!o || TODAY_PEND_ORDER_CLOSED.indexOf(o.status) >= 0 || coWaitingSupplier(o)) return;
    var store = o.fulfiller || o.store_name;
    if (isCentralOffice(store)) return;
    var late = isLate(o), days = calcElapsed(o.created_at, o.date);
    if (!late && days < TODAY_PEND_ORDER_DAYS) return;
    add(store, { src:'orders', label:o.in_num || '—',
      detail:(o.store_name && o.store_name !== store ? 'за ' + o.store_name + ' · ' : '') + 'срок ' + fmtDate(o.delivery),
      reason:late ? 'late' : 'old', age:late ? Math.max(1, todayPendAge(o.delivery, refDate) || 0) : days });
  });
}
/* Чиста функция, без DOM. sources = {transfers:{transfers,cargo,evs}, loading:[листи
   с loading_list_items], orders:[…]}; незареден източник го няма и в by стои null,
   не 0. scope = списък обекти или null (всички).
   → [{store, count, oldestAge, by, items:[{src,label,detail,reason,age}]}],
   най-старото отгоре. Редовете на трансфер и лист носят и документа си
   (doc, docLabel, docTotal) — за todayPendDocs. */
function todayPendingByStore(sources, refDate, scope){
  var map = {}, list = [], src = sources || {};
  var add = function(store, item){
    if (!store || (scope && scope.indexOf(store) < 0)) return;
    var g = map[store];
    if (!g) {
      g = map[store] = { store:store, count:0, oldestAge:0, by:{}, items:[] };
      TODAY_PEND_SRC.forEach(function(s){ g.by[s.key] = src[s.key] ? 0 : null; });
      list.push(g);
    }
    g.count++;
    g.by[item.src]++;
    if (item.age > g.oldestAge) g.oldestAge = item.age;
    g.items.push(item);
  };
  if (src.transfers) todayPendTransfers(src.transfers, refDate, add);
  if (src.loading) todayPendLoading(src.loading, refDate, add);
  if (src.orders) todayPendOrders(src.orders, refDate, add);
  list.forEach(function(g){
    g.items.sort(function(a,b){
      return b.age - a.age || String(a.label).localeCompare(String(b.label), 'bg', { numeric:true }) ||
        String(a.detail).localeCompare(String(b.detail), 'bg', { numeric:true });
    });
  });
  list.sort(function(a,b){ return b.oldestAge - a.oldestAge || b.count - a.count || String(a.store).localeCompare(String(b.store)); });
  return list;
}
/* Без report.js разделът го няма — същата защита като при todayLoadCross. */
function todayPendAvailable(){
  return typeof reportGetAll === 'function' && typeof reportTransferOpenStates === 'function';
}
/* Източник, чийто модул не е зареден, е „не се зареди“, а не „0“. */
function todayPendSrcReady(key){
  if (key === 'loading') return typeof llLiveRows === 'function' && typeof llHandled === 'function' && typeof llKindLabel === 'function';
  if (key === 'orders') return typeof calcElapsed === 'function';
  return true;
}
function todayPendRerender(){
  var wrap = todayDayWrap();
  if (wrap && todayCache) renderTodayDashboard(wrap, todayCache.items, todayCache.noDueItems, todayCache.comps, todayCache.stores);
}
/* На страници (reportGetAll) — отметките по трансфери са над 1500. */
function todayPendFetch(key){
  if (key === 'transfers') return Promise.all([
    reportGetAll('transfers','select=id,transfer_num,from_store,mode,depart_date,departed_at,created_at&order=id.asc'),
    reportGetAll('transfer_cargo','select=id,transfer_id,position,kind,qty,recipient_store,transfer_points,prev_cargo_id&order=id.asc'),
    reportGetAll('transfer_cargo_events','select=id,cargo_id,transfer_id,store_name,event,unit,resolves_id,created_at&order=created_at.asc,id.asc')
  ]);
  if (key === 'loading') return Promise.all([
    reportGetAll('loading_lists','status=eq.sent&select=id,warehouse,list_date,status,sent_at,loading_list_items(id,store_name,kind,pallet_no,pallet_total,purchase_doc,received,missing,wrong_store,approval_status)&order=id.asc')
  ]);
  return Promise.all([
    reportGetAll('client_orders','status=not.in.(' + TODAY_PEND_ORDER_CLOSED.join(',') + ')&select=id,in_num,store_name,fulfiller,delivery,status,co_eta,created_at,date&order=id.asc')
  ]);
}
/* Всеки източник е сам за себе си: провал или непълно четене → {ok:false} и
   ред „… не се заредиха“, а другите се показват. Никога „0“. */
function todayLoadPendSrc(key){
  var seq = todayPendSeq[key] = (todayPendSeq[key] || 0) + 1;
  delete todayPendCache[key];
  var p = todayPendSrcReady(key) ? todayPendFetch(key) : Promise.reject(new Error('модулът не е зареден'));
  p.then(function(r){
    if (r.some(function(x){ return !Array.isArray(x) || x.partial; })) return { ok:false };
    return { ok:true, data:key === 'transfers' ? { transfers:r[0], cargo:r[1], evs:r[2] } : r[0] };
  }).catch(function(){ return { ok:false }; }).then(function(res){
    if (seq !== todayPendSeq[key]) return;
    todayPendCache[key] = res;
    if (!res.ok) toast(TODAY_PEND_SRC.filter(function(s){ return s.key === key; })[0].err, '#dc2626');
    todayPendRerender();
  });
}
function todayLoadPending(){
  todayPendFetched = true;
  TODAY_PEND_SRC.forEach(function(s){ todayLoadPendSrc(s.key); });
}
function todayPendRetry(el){ todayLoadPendSrc(el.dataset.src); todayPendRerender(); }
/* Групите за екрана — от заредените дотук източници. null = разделът го няма. */
function todayPendGroups(){
  if (!todayPendAvailable()) return null;
  if (!todayPendFetched) todayLoadPending();
  refreshToday(); /* табът може да е отворен от вчера: TODAY и ref са един и същ ден */
  var src = {};
  TODAY_PEND_SRC.forEach(function(s){ var c = todayPendCache[s.key]; if (c && c.ok) src[s.key] = c.data; });
  return todayPendingByStore(src, new Date(TODAY.getTime()), todayScope());
}
/* Разгънатият обект е групиран по ДОКУМЕНТ (решение 30.12.2026): ред на
   транспорт / товарен лист, палетите са под него след клик. Заявките остават
   една на ред. Числото на картата и „чакат N“ не се променят от групирането. */
var TODAY_PEND_WEIGHT = ['problem','not_departed','reship','transit'];   /* най-тежката причина е първа */
var todayPendOpenDocs = {};   /* „обект|източник|документ“ → разгънат */

/* Документите на обекта от един източник → [{id, label, total, items, reason,
   n, more, age}], най-старият отгоре. reason = най-тежката, n = чакащите с нея,
   more = има и с друга причина; age = най-старият ред. */
function todayPendDocs(g, src){
  var map = {}, list = [];
  g.items.forEach(function(it){
    if (it.src !== src) return;
    var d = map[it.doc];
    if (!d) { d = map[it.doc] = { id:it.doc, label:it.docLabel, total:it.docTotal, items:[], age:0 }; list.push(d); }
    d.items.push(it);
    if (it.age > d.age) d.age = it.age;
  });
  list.forEach(function(d){
    d.items.forEach(function(it){
      if (!d.reason || TODAY_PEND_WEIGHT.indexOf(it.reason) < TODAY_PEND_WEIGHT.indexOf(d.reason)) d.reason = it.reason;
    });
    d.n = d.items.filter(function(it){ return it.reason === d.reason; }).length;
    d.more = d.n < d.items.length;
  });
  return list.sort(function(a,b){ return b.age - a.age || String(a.label).localeCompare(String(b.label), 'bg', { numeric:true }); });
}
function todayPendDocText(src, d){
  if (src === 'loading') return d.items.length + ' от ' + d.total + (d.total === 1 ? ' палет' : ' палета') + ' без отговор';
  return d.n + (d.n === 1 ? ' товар ' : ' товара ') + TODAY_PEND_WHY[d.reason] + (d.more ? ' (+ още)' : '');
}
/* „Отвори →“ ползва готовите връзки. Модулите показват само обектите от
   assignedStores() — на когото документът няма да се отвори (контролинг), няма бутон. */
function todayPendCanOpen(src, store){
  var mine = assignedStores();
  if (mine && mine.indexOf(store) < 0) return false;
  return src === 'loading' ? typeof llOpenListById === 'function' : typeof tfDeepLinkBoot === 'function' && typeof tfTagUrl === 'function';
}
/* Транспортът се отваря през линка от етикета, на най-тежкия товар. Единицата е
   qty + 1 нарочно: тя не избира квадратче и не дава „вече е разтоварен“. */
function todayPendOpenDoc(ev, el){
  ev.stopPropagation();
  if (el.dataset.src === 'loading') llOpenListById(el.dataset.doc);
  else tfDeepLinkBoot(tfTagUrl(el.dataset.doc, el.dataset.cargo, (parseInt(el.dataset.qty, 10) || 1) + 1));
}
function todayPendToggleDoc(el){
  var k = el.dataset.key;
  todayPendOpenDocs[k] = !todayPendOpenDocs[k];
  todayPendRerender();
}
function todayPendDocHtml(g, src, d){
  var key = g.store + '|' + src + '|' + d.id, open = !!todayPendOpenDocs[key];
  var top = d.items.filter(function(it){ return it.reason === d.reason; })[0];
  var h = '<div class="td-pend-doc" data-src="' + src + '" data-key="' + escAttr(key) + '" onclick="todayPendToggleDoc(this)" style="display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;padding:8px 6px;font-size:12.5px;border-bottom:1px solid #f1f5f9;cursor:pointer;">' +
    '<span style="font-size:11px;color:#94a3b8;">' + (open ? '▾' : '▸') + '</span>' +
    '<span style="font-weight:700;">' + esc(d.label) + '</span>' +
    '<span style="' + (d.reason === 'problem' ? 'color:#b91c1c;font-weight:700;' : 'color:#475569;') + '">' + esc(todayPendDocText(src, d)) + '</span>' +
    '<span style="margin-left:auto;display:inline-flex;align-items:center;gap:10px;white-space:nowrap;"><b>' + todayPendDays(d.age) + '</b>' +
    (todayPendCanOpen(src, g.store) ? '<button class="td-pend-open" data-src="' + src + '" data-doc="' + escAttr(d.id) + '"' +
      (src === 'transfers' ? ' data-cargo="' + escAttr(top.cargo) + '" data-qty="' + escAttr(top.qty || 1) + '"' : '') +
      ' onclick="todayPendOpenDoc(event,this)" style="border:1px solid #bfdbfe;background:#fff;color:#1d4ed8;border-radius:8px;padding:5px 10px;font-size:12px;font-weight:700;cursor:pointer;">Отвори →</button>' : '') +
    '</span></div>';
  return open ? h + '<div style="padding-left:18px;">' + todayPendRowsHtml(d.items) + '</div>' : h;
}
/* Един ред на товар / палет / заявка. Складът и датата на листа са в реда на
   документа отгоре и не се повтарят на всеки палет. */
function todayPendRowsHtml(items){
  var td = 'padding:5px 6px;font-size:12px;border-bottom:1px solid #f1f5f9;';
  return '<table style="width:100%;border-collapse:collapse;margin-bottom:8px;">' + items.map(function(it){
    return '<tr class="td-pend-item" data-src="' + it.src + '">' + (it.src === 'loading' ? '' : '<td style="' + td + 'font-weight:600;">' + esc(it.label) + '</td>') +
      '<td style="' + td + '">' + esc(it.detail) + '</td>' +
      '<td style="' + td + (it.reason === 'problem' || it.reason === 'late' ? 'color:#b91c1c;font-weight:700;' : '') + '">' + esc(TODAY_PEND_WHY[it.reason]) + '</td>' +
      '<td style="' + td + 'text-align:right;font-weight:700;white-space:nowrap;">' + todayPendDays(it.age) + '</td></tr>';
  }).join('') + '</table>';
}
function todayPendItemsHtml(g){
  var h = '<div class="td-pend-items" data-store="' + escAttr(g.store) + '" style="border-top:1px solid #f1f5f9;padding:10px 18px 12px;background:#fffafa;overflow-x:auto;">';
  TODAY_PEND_SRC.forEach(function(s){
    if (!g.by[s.key]) return;
    h += '<div class="td-pend-group" data-src="' + s.key + '" style="font-size:10.5px;font-weight:800;color:#b91c1c;text-transform:uppercase;letter-spacing:.4px;margin:4px 0 6px;">' + s.title + ' (' + g.by[s.key] + ')</div>';
    if (s.key === 'orders') h += todayPendRowsHtml(g.items.filter(function(it){ return it.src === 'orders'; }));
    else h += '<div style="margin-bottom:8px;">' + todayPendDocs(g, s.key).map(function(d){ return todayPendDocHtml(g, s.key, d); }).join('') + '</div>';
  });
  return h + '</div>';
}
/* 0 не е „днес“: отбелязано в събота, гледано в неделя, също е 0 работни дни. */
function todayPendDays(n){ return n + (n === 1 ? ' раб. ден' : ' раб. дни'); }
/* „Трансфери 6 · Товарни листи 2 · Заявки 1“ — само ненулевите. */
function todayPendBreakdown(g){
  var prob = g.items.filter(function(it){ return it.reason === 'problem'; }).length;
  return TODAY_PEND_SRC.filter(function(s){ return g.by[s.key]; }).map(function(s){
    return s.card + ' ' + g.by[s.key] + (s.key === 'transfers' && prob ? ' (проблем ' + prob + ')' : '');
  }).join(' · ');
}
/* Картата разгъва реда на обекта (todayToggleStore) и го показва — той може да
   е под видимата част. Регионалният вижда карти и на неизбраните си обекти:
   там кликът сменя филтъра (todayFilterChange пази обхвата и сам разгъва). */
function todayPendCardClick(el){
  var store = el.dataset.store;
  if (todayScope() && store !== todayFilterStore && todayCache && todayCache.stores.indexOf(store) >= 0) todayFilterChange({ value:store });
  else todayToggleStore(el);
  if (todayExpandedStore !== store) return;
  Array.prototype.some.call(document.querySelectorAll('#mod-today .td-pend-items'), function(n){
    if (n.dataset.store !== store) return false;
    if (n.scrollIntoView) n.scrollIntoView({ block:'center' });
    return true;
  });
}
/* stores = обектите с ред в списъка. Складовете и обектите извън отчетите
   (REPORT_EXCLUDED_STORES) нямат ред, а задържат товари — техните се
   разгъват тук, под картите. */
function todayPendSectionHtml(groups, stores){
  if (!todayPendAvailable()) return '';
  var h = '<div id="td-pending" style="margin-bottom:18px;">' +
    '<div style="font-size:14px;font-weight:800;color:#0f172a;margin-bottom:8px;">Изисква намеса</div>';
  var line = function(inner){ return '<div style="background:#fff;border:1px solid #eef1f6;border-radius:12px;padding:14px 18px;margin-bottom:10px;font-size:12.5px;">' + inner + '</div>'; };
  var waiting = TODAY_PEND_SRC.filter(function(s){ return !todayPendCache[s.key]; });
  var failed = TODAY_PEND_SRC.filter(function(s){ return todayPendCache[s.key] && !todayPendCache[s.key].ok; });
  failed.forEach(function(s){
    h += line('<span class="td-pend-err" data-src="' + s.key + '" style="color:#b91c1c;font-weight:600;">' + s.err + '</span> ' +
      '<button class="td-pend-retry" data-src="' + s.key + '" onclick="todayPendRetry(this)" style="margin-left:10px;border:1px solid #fecaca;background:#fff;color:#b91c1c;border-radius:8px;padding:5px 12px;font-size:12px;font-weight:700;cursor:pointer;">Опитай пак</button>');
  });
  if (waiting.length) h += line('<span id="td-pend-load" style="color:#94a3b8;">⏳ Зареждане: ' + waiting.map(function(s){ return s.title; }).join(', ') + '...</span>');
  /* Регионалният няма „всички“ в менюто — тук вижда всичките си обекти наведнъж
     (groups вече са отрязани до обхвата). За останалите важи филтърът. */
  var vis = groups.filter(function(g){ return !!todayScope() || todayFilterStore === 'all' || g.store === todayFilterStore; });
  /* „Няма чакащи“ — само когато и трите са прочетени докрай. */
  if (!vis.length) return h + (waiting.length || failed.length ? '' : line('<span id="td-pend-none" style="color:#64748b;">Няма чакащи отметки</span>')) + '</div>';
  h += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;">';
  vis.forEach(function(g){
    var on = todayExpandedStore === g.store;
    h += '<div class="td-pend-card" onclick="todayPendCardClick(this)" data-store="' + escAttr(g.store) + '" style="background:#fff;border:1px solid ' + (on ? '#dc2626' : '#fecaca') + ';border-radius:12px;padding:12px 14px;cursor:pointer;">' +
      '<div style="font-size:11px;color:#b91c1c;font-weight:600;">най-старото от ' + todayPendDays(g.oldestAge) + '</div>' +
      '<div style="font-size:13.5px;font-weight:700;margin-top:2px;">' + esc(g.store) + '</div>' +
      '<div class="td-pend-count" style="font-size:28px;font-weight:800;color:#dc2626;line-height:1.2;">' + g.count + '</div>' +
      '<div style="font-size:11.5px;color:#64748b;">' + todayPendBreakdown(g) + '</div></div>';
  });
  h += '</div>';
  vis.forEach(function(g){
    if (todayExpandedStore === g.store && stores.indexOf(g.store) < 0)
      h += '<div style="background:#fff;border:1px solid #fecaca;border-radius:12px;margin-top:10px;overflow:hidden;"><div style="padding:10px 18px;font-size:13.5px;font-weight:700;">' + esc(g.store) + '</div>' + todayPendItemsHtml(g) + '</div>';
  });
  return h + '</div>';
}

function renderTodayDashboard(wrap, items, noDueItems, comps, stores){
  /* Регионален accounting: без „всички" — по подразбиране първият му обект. */
  if (todayScope() && (todayFilterStore === 'all' || stores.indexOf(todayFilterStore) < 0)) todayFilterStore = stores[0] || 'all';
  noDueItems = noDueItems || [];
  var totalDone=0, totalAll=0, laggards=0;
  var storeStatsArr = stores.map(function(s){
    var st = todayStoreStats(s, items, comps);
    totalDone += st.done; totalAll += st.total;
    if (st.pct < 50) laggards++;
    return { name:s, st:st };
  });
  storeStatsArr.sort(function(a,b){ return a.st.pct - b.st.pct; }); /* изоставащите най-отгоре */
  var overallPct = totalAll ? Math.round(totalDone/totalAll*100) : 0;

  /* Тих snapshot + fetch на тенденцията - само веднъж на зареждане, не при
     всеки re-render (filter/expand toggle). */
  /* Регионалният accounting вижда само част от обектите — неговият процент НЕ
     се записва като общия дневен snapshot (иначе презаписва тенденцията на
     компанията) и тенденция спрямо общия вчерашен няма. */
  if (!todayTrendFetched && !todayScope()) {
    todayTrendFetched = true;
    /* Незаредени задачи или отметки → фалшиво нисък процент; не се пише. */
    if (todayCache && todayCache.tasksOk) todaySaveSnapshot(overallPct, totalDone, totalAll);
    todayFetchYesterdaySnapshot(function(snap){
      todayYesterdaySnapshot = snap;
      renderTodayDashboard(todayDayWrap() || wrap,   /* при повторно зареждане контейнерът е нов */
        items, noDueItems, comps, stores);
    });
  }

  var visibleRows = todayFilterStore==='all' ? storeStatsArr : storeStatsArr.filter(function(r){ return r.name===todayFilterStore; });

  var h = '<div style="padding:20px;max-width:980px;margin:0 auto;">';
  h += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">';
  h += '<div><div class="pg-title">📊 Днес</div>';
  h += '<div class="pg-sub">Изпълнение по обекти за днешните задачи — Бюлетин + постоянни задачи · само за преглед</div></div>';
  h += todayStoreFilterHtml(stores, todayFilterStore);
  h += '</div>';

  /* Тук стояха лентата „✉️ Тест на автоматичния репорт" и панелът „📧
     Получатели на общия репорт". От 15.09.2026 са в Администрация → Известия
     → „📧 Общи отчети" (admin.js). Днес е само за преглед — не ги връщай. */

  /* STAT CARDS — винаги за всички обекти, за контекст, независимо от филтъра */
  h += '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:16px 0 22px;">';
  h += todayStatCard(overallPct + '%', 'изпълнение за деня', overallPct===100?'#16a34a':overallPct>=50?'#0f172a':'#dc2626', todayTrendHtml(overallPct, todayYesterdaySnapshot));
  h += todayStatCard(totalDone + '/' + totalAll, 'изпълнени задачи', '#0f172a');
  h += todayStatCard(String(laggards), 'обекта под 50%', laggards>0?'#dc2626':'#16a34a');
  h += todayStatCard(String(stores.length), 'обекта общо', '#0f172a');
  h += '</div>';

  var pendGroups = todayPendGroups();
  h += todayPendSectionHtml(pendGroups, stores);

  if (!visibleRows.length) {
    h += todayEmptyHtml('Няма данни за избрания обект.');
  }

  /* STORE CARDS — accordion: хедърът е кликаем, детайлите се показват само
     за разгънатия магазин (todayExpandedStore). Deep-link от имейл (?store=)
     предварително задава кой да е разгънат при първо зареждане. */
  visibleRows.forEach(function(row){
    var dc = todayDotColor(row.st.pct), pc = todayPctColor(row.st.pct);
    var isExpanded = todayExpandedStore===row.name;
    var pend = (pendGroups || []).filter(function(g){ return g.store === row.name; })[0];
    h += '<div style="background:#fff;border:1px solid #eef1f6;border-radius:12px;margin-bottom:10px;overflow:hidden;">';
    h += '<div onclick="todayToggleStore(this)" data-store="' + esc(row.name) + '" style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;flex-wrap:wrap;gap:10px;cursor:pointer;">';
    h += '<div style="display:flex;align-items:center;gap:12px;">';
    h += '<span style="width:11px;height:11px;border-radius:50%;background:' + dc + ';flex-shrink:0;"></span>';
    h += '<div><div style="font-size:14.5px;font-weight:700;">' + esc(row.name) + '</div><div style="font-size:11px;color:#94a3b8;">' + row.st.done + ' от ' + row.st.total + ' задачи</div></div>';
    if (pend) h += '<span class="td-pend-badge" style="font-size:11.5px;font-weight:700;color:#dc2626;white-space:nowrap;">чакат ' + pend.count + '</span>';
    h += '</div>';
    h += '<div style="display:flex;align-items:center;gap:14px;">';
    h += '<div style="width:110px;height:7px;background:#e5e9f1;border-radius:4px;overflow:hidden;"><div style="height:7px;border-radius:4px;width:' + row.st.pct + '%;background:' + dc + ';"></div></div>';
    h += '<div style="font-size:15px;font-weight:800;min-width:38px;text-align:right;color:' + pc + ';">' + row.st.pct + '%</div>';
    h += '<span style="font-size:11px;color:#94a3b8;transform:rotate(' + (isExpanded?'180deg':'0deg') + ');transition:transform .15s;">▾</span>';
    h += '</div></div>';

    if (isExpanded) {
      if (pend) h += todayPendItemsHtml(pend);
      h += '<div style="border-top:1px solid #f1f5f9;padding:6px 18px 14px;">';
      var scopedItems = items.filter(function(it){ return todayItemInScope(it, row.name); });
      scopedItems.forEach(function(it){
        var compObj = comps.find(function(c){ return c.item_id===it.id && c.kind===it.kind && c.store_name===row.name; });
        var isDone = !!compObj;
        var d = DEPTS[it.department] || DEPTS.trade;
        var srcIcon = it.kind==='recurring' ? '🔁 ' : '';
        h += '<div style="padding:8px 0;border-bottom:1px solid #f8fafc;">';
        h += '<div style="display:flex;align-items:center;gap:12px;">';
        h += '<div style="width:20px;height:20px;border-radius:6px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:11px;' + (isDone ? 'background:#dcfce7;color:#16a34a;' : 'background:#f1f5f9;color:transparent;border:1.5px dashed #cbd5e1;') + '">' + (isDone ? '✓' : '') + '</div>';
        /* Пренесената задача се вижда като такава — иначе обектът я чете като
           нова и не разбира защо днес му се иска нещо от миналата седмица. */
        var carLbl = it.carried_from ? '<span style="font-size:9.5px;font-weight:700;color:#7c3aed;white-space:nowrap;"> ⏱ пренесена от ' + esc(fmtDate2(it.carried_from)) + '</span>' : '';
        h += '<div style="flex:1;min-width:0;"><div style="font-size:13px;font-weight:600;' + (isDone ? 'color:#94a3b8;text-decoration:line-through;' : '') + '">' + srcIcon + esc(it.title) + carLbl + '</div></div>';
        h += '<span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:20px;background:' + d.bg + ';color:' + d.hdr + ';white-space:nowrap;">' + d.icon + ' ' + d.label + '</span>';
        h += '</div>';
        if (compObj && (compObj.comment || (compObj.photos && compObj.photos.length) || (compObj.files && compObj.files.length))) h += todayCompletionExtras(compObj);
        h += '</div>';
      });
      h += '</div>';
      h += todayNoDueRowsHtml(noDueItems, comps, row.name);
    }
    h += '</div>';
  });

  /* TOP / BOTTOM — само в общия изглед, без смисъл при филтър по 1 обект */
  if (todayFilterStore==='all') {
    var byPct = storeStatsArr.slice().sort(function(a,b){ return b.st.pct - a.st.pct; });
    var top3 = byPct.slice(0,3), bottom3 = byPct.slice(-3).reverse();
    h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:8px;">';
    h += '<div style="background:#f0fdf4;border-radius:10px;padding:14px 16px;">';
    h += '<div style="font-size:11px;font-weight:800;color:#166534;margin-bottom:8px;">🏆 ТОП 3</div>';
    top3.forEach(function(s,i){ h += '<div style="font-size:12.5px;color:#1f2937;margin-bottom:4px;">' + (i+1) + '. ' + esc(s.name) + ' — ' + s.st.pct + '%</div>'; });
    h += '</div>';
    h += '<div style="background:#fef2f2;border-radius:10px;padding:14px 16px;">';
    h += '<div style="font-size:11px;font-weight:800;color:#b91c1c;margin-bottom:8px;">⚠️ ИЗИСКВАТ ВНИМАНИЕ</div>';
    bottom3.forEach(function(s,i){ h += '<div style="font-size:12.5px;color:#1f2937;margin-bottom:4px;">' + (i+1) + '. ' + esc(s.name) + ' — ' + s.st.pct + '%</div>'; });
    h += '</div></div>';
  }

  h += todayPhotoQueueSectionHtml();
  h += todayCrossModuleWrapperHtml();
  h += todayMinusiHtml();

  h += '</div>';
  wrap.innerHTML = h;
  todaySaveStoreSnapshots(pendGroups);
}

/* ═══ „АНАЛИЗ“ (етап 2б-1, 31.12.2026) ═════════════════════════════════
   Изпълнението по дни и таблица по обект за период. Само чете:
   report_snapshots (daily) — веригата; today_store_snapshots — по обект.
   Процент на група = Σdone / Σtotal, не средно на процентите. pct null и ден
   без ред = „няма данни“, никога 0. Чете се едва при отваряне на раздела. */
var TODAY_AN_MIN = '2026-08-14';         /* първата дневна снимка на веригата */
var TODAY_AN_STORES_FROM = '2026-12-31'; /* първата снимка по обект */
var TODAY_AN_LOW = 80;
var TODAY_AN_COLOR = '#1d4ed8', TODAY_AN_GREY = '#94a3b8';
var TODAY_AN_PEND = ['pend_transfers', 'pend_loading', 'pend_orders'];
var TODAY_AN_COLS = [
  { key:'store',  label:'Обект', asc:true },
  { key:'pct',    label:'Средно %', asc:true },
  { key:'days',   label:'Дни с данни' },
  { key:'low',    label:'Дни под ' + TODAY_AN_LOW + '%' },
  { key:'pend',   label:'Средно чакащи' },
  { key:'oldest', label:'Най-старо чакащо (раб. дни)' }
];
var todayAn = null;       /* {days, from, to, sel, sortKey, sortAsc, status, chain, rows, regs} */
var todayAnSeq = 0;       /* закъснял отговор за стар период не презаписва новия */
var todayAnPts = [];      /* точките на последната графика — за подсказката */
var todayAnXlsxLoading = false;

/* „Днес“ и „Анализ“ са в отделни контейнери: таблото се рендира наново при
   всеки отговор и не бива да заличава отворения анализ. */
function todayDayWrap(){ return document.getElementById('today-day'); }
function todayShellHtml(){
  return '<div style="padding:14px 20px 0;max-width:980px;margin:0 auto;display:flex;gap:8px;">' +
    [['day', 'Днес'], ['an', 'Анализ']].map(function(b){
      return '<button type="button" class="td-view" data-view="' + b[0] + '" onclick="todayShowView(this)" aria-pressed="' + (b[0] === 'day') + '" style="' + todayAnBtnCss(b[0] === 'day') + '">' + b[1] + '</button>';
    }).join('') + '</div><div id="today-day"></div><div id="today-an" style="display:none;"></div>';
}
function todayAnBtnCss(on){
  return 'border:1px solid ' + (on ? '#0f172a' : '#e2e8f0') + ';border-radius:8px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer;' +
    (on ? 'background:#0f172a;color:#fff;' : 'background:#fff;color:#0f172a;');
}
function todayShowView(el){
  var an = el.dataset.view === 'an';
  document.getElementById('today-day').style.display = an ? 'none' : '';
  document.getElementById('today-an').style.display = an ? '' : 'none';
  Array.prototype.forEach.call(document.querySelectorAll('#mod-today .td-view'), function(b){
    b.setAttribute('aria-pressed', String(b === el));
    b.style.cssText = todayAnBtnCss(b === el);
  });
  if (an) todayAnLoad();
}

function todayAnShift(iso, n){
  var p = iso.split('-');
  return toLocalISO(new Date(+p[0], +p[1] - 1, +p[2] + n));
}
function todayAnLoad(){
  var scope = todayScope();
  var a = todayAn = todayAn || { days:30, sel:scope ? 'mine' : 'chain', sortKey:'pct', sortAsc:true, chain:[], rows:[], regs:[] };
  if (a.days) { a.to = today(); a.from = todayAnShift(a.to, 1 - a.days); }
  var seq = ++todayAnSeq;
  a.status = 'loading';
  todayAnRender();
  var mine = scope ? '&store_name=in.(' + scope.map(function(s){ return encodeURIComponent('"' + s + '"'); }).join(',') + ')' : '';
  Promise.all([
    reportGetAll('report_snapshots', 'period_type=eq.daily&period_key=gte.' + a.from + '&period_key=lte.' + a.to +
      '&select=period_key,overall_pct,total_done,total_all&order=period_key.asc'),
    reportGetAll('today_store_snapshots', 'day=gte.' + a.from + '&day=lte.' + a.to + mine +
      '&select=day,store_name,pct,done,total,' + TODAY_AN_PEND.join(',') + ',oldest_pending&order=day.asc,store_name.asc'),
    scope ? [] : reportGetAll('users', 'is_regional=eq.true&active=eq.true&select=id,display_name,assigned_stores&order=display_name.asc,id.asc')
  ]).then(function(r){
    if (seq !== todayAnSeq) return;
    if (r.some(function(x){ return x.partial; })) return todayAnFail();
    a.chain = r[0]; a.rows = r[1]; a.regs = r[2];
    a.status = 'ok';
    todayAnRender();
  }).catch(function(e){
    console.error('todayAnLoad: ' + ((e && e.message) || e));
    if (seq === todayAnSeq) todayAnFail();
  });
}
function todayAnFail(){
  todayAn.status = 'fail';
  toast('Анализът не се зареди', '#dc2626');
  todayAnRender();
}

function todayAnPeriod(el){ todayAn.days = parseInt(el.dataset.days, 10); todayAnLoad(); }
function todayAnRange(){
  var from = document.getElementById('td-an-from').value, to = document.getElementById('td-an-to').value;
  if (!from || !to) { toast('Избери и двете дати', '#dc2626'); return; }
  if (from > to) { toast('„От“ е след „до“', '#dc2626'); return; }
  if (to > today()) to = today();
  if (from < TODAY_AN_MIN) { from = TODAY_AN_MIN; toast('Данни има от ' + fmtDate(TODAY_AN_MIN), '#b45309'); }
  if (from > to) from = to;
  todayAn.days = 0; todayAn.from = from; todayAn.to = to;
  todayAnLoad();
}
function todayAnSelect(sel){ todayAn.sel = sel.value; todayAnRender(); }
function todayAnSort(el){
  var a = todayAn, k = el.dataset.key;
  if (a.sortKey === k) a.sortAsc = !a.sortAsc;
  else { a.sortKey = k; a.sortAsc = !!TODAY_AN_COLS.filter(function(c){ return c.key === k; })[0].asc; }
  document.getElementById('td-an-table').innerHTML = todayAnTableHtml(todayAnStats());
}

/* Изборите: {v, label, group, stores}; stores null = веригата. */
function todayAnOptions(){
  var a = todayAn, scope = todayScope(), names;
  var out = scope ? [{ v:'mine', label:'Моите обекти', stores:scope }] : [{ v:'chain', label:'Веригата', stores:null }];
  if (scope) names = scope.slice();
  else {
    a.regs.forEach(function(u){
      out.push({ v:'r:' + u.id, label:u.display_name || 'Регионален', group:'Регионални', stores:Array.isArray(u.assigned_stores) ? u.assigned_stores : [] });
    });
    names = ((todayCache && todayCache.stores) || []).concat(a.rows.map(function(r){ return r.store_name; }));
    if (a.sel.indexOf('s:') === 0) names.push(a.sel.slice(2));   /* избраният остава и в период без негови данни */
  }
  names.filter(function(s, i){ return names.indexOf(s) === i; }).sort(function(x, y){ return x.localeCompare(y, 'bg'); })
    .forEach(function(s){ out.push({ v:'s:' + s, label:s, group:'Обекти', stores:[s] }); });
  return out;
}
function todayAnPicked(){
  var o = todayAnOptions();
  return o.filter(function(x){ return x.v === todayAn.sel; })[0] || o[0];
}
function todayAnRows(){
  var st = todayAnPicked().stores;
  return todayAn.rows.filter(function(r){ return !st || st.indexOf(r.store_name) >= 0; });
}
function todayAnHasPct(r){ return r.pct !== null && r.pct !== undefined && r.total > 0; }
/* {ден: %} за графиката; ден без данни липсва. */
function todayAnChainByDay(){
  var m = {};
  todayAn.chain.forEach(function(r){ if (r.total_all > 0) m[r.period_key] = r.overall_pct; });
  return m;
}
function todayAnGroupByDay(rows){
  var s = {}, m = {};
  rows.filter(todayAnHasPct).forEach(function(r){
    var d = s[r.day] = s[r.day] || { done:0, total:0 };
    d.done += r.done; d.total += r.total;
  });
  Object.keys(s).forEach(function(d){ m[d] = s[d].done / s[d].total * 100; });
  return m;
}
/* Редовете на таблицата, подредени. null = „—“ и винаги е най-долу. */
function todayAnStats(){
  var by = {}, a = todayAn;
  todayAnRows().forEach(function(r){
    var s = by[r.store_name] = by[r.store_name] || { store:r.store_name, done:0, total:0, days:0, low:0, pendSum:0, pendDays:0, oldest:null };
    if (todayAnHasPct(r)) {
      s.done += r.done; s.total += r.total; s.days++;
      if (todayAnRound(r.done / r.total * 100) < TODAY_AN_LOW) s.low++;   /* r.pct е закръглен: 39/49 е 79,6%, не 80 */
    }
    /* Незареден източник (null) → сборът за деня е непълен, денят не се брои. */
    if (TODAY_AN_PEND.every(function(k){ return typeof r[k] === 'number'; })) {
      s.pendDays++;
      TODAY_AN_PEND.forEach(function(k){ s.pendSum += r[k]; });
    }
    if (typeof r.oldest_pending === 'number') s.oldest = Math.max(s.oldest || 0, r.oldest_pending);
  });
  return Object.keys(by).map(function(k){
    var s = by[k], noTasks = TODAY_SNAP_EXTRA.indexOf(k) >= 0;
    return { store:k, pct:s.total ? s.done / s.total * 100 : null, days:noTasks ? null : s.days, low:noTasks ? null : s.low,
             pend:s.pendDays ? s.pendSum / s.pendDays : null, oldest:s.oldest };
  }).sort(function(x, y){
    var p = x[a.sortKey], q = y[a.sortKey], tie = x.store.localeCompare(y.store, 'bg');
    if (p === null || q === null) return (p === null) - (q === null) || tie;
    var d = a.sortKey === 'store' ? tie : p - q;
    return (a.sortAsc ? d : -d) || tie;
  });
}
function todayAnRound(n){ return n === null || n === undefined ? null : Math.round(n * 10) / 10; }
function todayAnNum(n, suffix){ return n === null || n === undefined ? '—' : String(todayAnRound(n)).replace('.', ',') + (suffix || ''); }

function todayAnControlsHtml(){
  var a = todayAn, group = null, picked = todayAnPicked();
  var css = 'border:1px solid #e2e8f0;border-radius:8px;padding:7px 10px;font-size:13px;background:#fff;color:#0f172a;max-width:100%;';
  var h = '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0;">';
  h += [7, 30, 90].map(function(d){
    return '<button type="button" class="td-an-days" data-days="' + d + '" onclick="todayAnPeriod(this)" aria-pressed="' + (a.days === d) + '" style="' + todayAnBtnCss(a.days === d) + '">' + d + ' дни</button>';
  }).join('');
  h += '<label style="font-size:12.5px;color:#64748b;">от <input type="date" id="td-an-from" min="' + TODAY_AN_MIN + '" max="' + today() + '" value="' + a.from + '" style="' + css + '"></label>';
  h += '<label style="font-size:12.5px;color:#64748b;">до <input type="date" id="td-an-to" min="' + TODAY_AN_MIN + '" max="' + today() + '" value="' + a.to + '" style="' + css + '"></label>';
  h += '<button type="button" onclick="todayAnRange()" style="' + todayAnBtnCss(false) + '">Покажи</button>';
  h += '<select id="td-an-sel" aria-label="Избор" onchange="todayAnSelect(this)" style="' + css + 'cursor:pointer;">';
  todayAnOptions().forEach(function(o){
    if ((o.group || null) !== group) { h += (group ? '</optgroup>' : '') + '<optgroup label="' + o.group + '">'; group = o.group; }
    h += '<option value="' + escAttrVal(o.v) + '"' + (o.v === picked.v ? ' selected' : '') + '>' + esc(o.label) + '</option>';
  });
  h += (group ? '</optgroup>' : '') + '</select>';
  if (a.status === 'ok') h += '<button type="button" id="td-an-xlsx" onclick="todayAnExcel()" style="' + todayAnBtnCss(false) + 'margin-left:auto;">📥 Excel</button>';
  return h + '</div>';
}

function todayAnRender(){
  var box = document.getElementById('today-an');
  if (!box) return;
  var a = todayAn, picked = todayAnPicked();
  var h = '<div style="padding:0 20px 20px;max-width:980px;margin:0 auto;">' + todayAnControlsHtml();
  if (a.status === 'loading') h += '<div style="padding:60px 20px;text-align:center;color:#94a3b8;">⏳ Зареждане...</div>';
  else if (a.status === 'fail') {
    h += '<div id="td-an-fail" style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:18px;color:#b91c1c;font-size:13.5px;">Анализът не се зареди. ' +
      '<button type="button" onclick="todayAnLoad()" style="' + todayAnBtnCss(false) + '">Опитай пак</button></div>';
  } else {
    var chain = todayAnChainByDay(), own = picked.stores ? todayAnGroupByDay(todayAnRows()) : chain, stats = todayAnStats();
    if (!Object.keys(own).length && !stats.length) h += todayEmptyHtml('Няма данни за избрания период');
    else {
      h += '<div style="background:#fff;border:1px solid #eef1f6;border-radius:12px;padding:14px;">' + todayAnLegendHtml(picked) +
        '<div id="td-an-chart" style="position:relative;"></div></div>';
      h += todayAnNoteHtml();
      h += '<div id="td-an-table" style="background:#fff;border:1px solid #eef1f6;border-radius:12px;margin-top:14px;overflow-x:auto;">' + todayAnTableHtml(stats) + '</div>';
    }
  }
  box.innerHTML = h + '</div>';
  var ch = document.getElementById('td-an-chart');
  if (ch) ch.innerHTML = todayAnChartHtml(own, picked.stores ? chain : null, ch.clientWidth || 900);
}
function todayAnNoteHtml(){
  return '<div id="td-an-note" style="font-size:12px;color:#64748b;margin-top:8px;">' +
    (todayAn.from < TODAY_AN_STORES_FROM ? 'По обект данни има от ' + fmtDate(TODAY_AN_STORES_FROM) + '. ' : '') +
    'Процентът е от последното отваряне на „Днес“ за деня, а след вечерния отчет — от него.</div>';
}
function todayAnLegendHtml(picked){
  var item = function(color, label){
    return '<span style="display:inline-flex;align-items:center;gap:6px;"><span style="width:16px;height:3px;border-radius:2px;background:' + color + ';"></span>' + esc(label) + '</span>';
  };
  return '<div style="display:flex;flex-wrap:wrap;gap:14px;font-size:12.5px;color:#334155;margin-bottom:8px;">' +
    item(TODAY_AN_COLOR, picked.label) + (picked.stores ? item(TODAY_AN_GREY, 'Веригата') : '') + '</div>';
}

/* own / chain = {ден: %}; chain null = избрана е веригата, опорна няма. */
function todayAnChartHtml(own, chain, w){
  var days = [], d = todayAn.from, H0 = 240, L = 38, R = 12, T = 10, B = 24;
  while (d <= todayAn.to) { days.push(d); d = todayAnShift(d, 1); }
  var n = days.length, step = n > 1 ? (w - L - R) / (n - 1) : 0;
  var X = function(i){ return Math.round((n > 1 ? L + i * step : (L + w - R) / 2) * 10) / 10; };
  var Y = function(p){ return Math.round((T + (100 - p) / 100 * (H0 - T - B)) * 10) / 10; };
  var val = function(m, day){ return m && m[day] !== undefined ? m[day] : null; };
  todayAnPts = days.map(function(day, i){ return { day:day, left:X(i) / w * 100, own:val(own, day), chain:val(chain, day) }; });
  var h = '<svg viewBox="0 0 ' + w + ' ' + H0 + '" role="img" aria-label="Изпълнение по дни, проценти" style="width:100%;display:block;" onmouseleave="todayAnTipHide()">';
  [0, 25, 50, 75, 100].forEach(function(p){
    h += '<line x1="' + L + '" x2="' + (w - R) + '" y1="' + Y(p) + '" y2="' + Y(p) + '" stroke="#e5e9f1"/>' +
      '<text x="' + (L - 6) + '" y="' + (Y(p) + 4) + '" text-anchor="end" font-size="11" fill="#64748b">' + p + '%</text>';
  });
  var every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - L - R) / 56))));
  days.forEach(function(day, i){
    if ((n - 1 - i) % every) return;
    h += '<text x="' + X(i) + '" y="' + (H0 - 6) + '" text-anchor="' + (i === n - 1 && n > 1 ? 'end' : 'middle') + '" font-size="11" fill="#64748b">' + day.slice(8) + '.' + day.slice(5, 7) + '</text>';
  });
  h += '<line id="td-an-guide" y1="' + T + '" y2="' + (H0 - B) + '" stroke="#cbd5e1" style="display:none;"/>';
  [['chain', TODAY_AN_GREY, chain], ['own', TODAY_AN_COLOR, own]].forEach(function(s){
    if (!s[2]) return;
    var path = '', dots = '', open = false;
    days.forEach(function(day, i){
      var p = val(s[2], day);
      if (p === null) { open = false; return; }   /* прекъсване, не 0 */
      path += (open ? 'L' : 'M') + X(i) + ' ' + Y(p);
      open = true;
      /* Точка без съседи няма линия — без по-голям кръг не се вижда при 90 дни. */
      var alone = val(s[2], days[i - 1]) === null && val(s[2], days[i + 1]) === null;
      dots += '<circle class="td-an-pt" data-s="' + s[0] + '" data-day="' + day + '" cx="' + X(i) + '" cy="' + Y(p) + '" r="' + (alone ? 4.5 : n > 31 ? 2 : 3.5) + '" fill="' + s[1] + '"/>';
    });
    h += '<path class="td-an-line" data-s="' + s[0] + '" d="' + path + '" fill="none" stroke="' + s[1] + '" stroke-width="2" stroke-linejoin="round"/>' + dots;
  });
  days.forEach(function(day, i){
    var bw = n > 1 ? step : w - L - R;
    h += '<rect class="td-an-hit" data-i="' + i + '" x="' + (X(i) - bw / 2) + '" y="0" width="' + bw + '" height="' + H0 + '" fill="transparent" onmouseover="todayAnTip(this)" onclick="todayAnTip(this)"/>';
  });
  return h + '</svg><div id="td-an-tip" style="display:none;position:absolute;top:6px;background:#0f172a;color:#fff;border-radius:8px;padding:7px 10px;font-size:12px;line-height:1.5;white-space:nowrap;pointer-events:none;"></div>';
}
function todayAnTip(el){
  var i = +el.dataset.i, p = todayAnPts[i], tip = document.getElementById('td-an-tip'), g = document.getElementById('td-an-guide');
  if (!p || !tip) return;
  var picked = todayAnPicked(), line = function(label, v){ return '<div>' + esc(label) + ': <b>' + (v === null ? 'няма данни' : todayAnNum(v, '%')) + '</b></div>'; };
  tip.innerHTML = '<div style="color:#cbd5e1;">' + fmtDate(p.day) + '</div>' + line(picked.label, p.own) + (picked.stores ? line('Веригата', p.chain) : '');
  tip.style.display = '';
  tip.style.left = p.left + '%';
  tip.style.transform = p.left > 50 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)';
  var x = +el.getAttribute('x') + el.getAttribute('width') / 2;
  g.setAttribute('x1', x); g.setAttribute('x2', x); g.style.display = '';
}
function todayAnTipHide(){
  ['td-an-tip', 'td-an-guide'].forEach(function(id){ var e = document.getElementById(id); if (e) e.style.display = 'none'; });
}

function todayAnTableHtml(stats){
  var a = todayAn;
  if (!stats.length) return '<div style="padding:18px;color:#64748b;font-size:13px;">По обект няма данни за периода.</div>';
  var h = '<table style="width:100%;border-collapse:collapse;font-size:13px;"><thead><tr>';
  TODAY_AN_COLS.forEach(function(c, i){
    var on = a.sortKey === c.key;
    h += '<th' + (on ? ' aria-sort="' + (a.sortAsc ? 'ascending' : 'descending') + '"' : '') + ' style="padding:0;text-align:' + (i ? 'right' : 'left') + ';border-bottom:1px solid #e5e9f1;">' +
      '<button type="button" class="td-an-sort" data-key="' + c.key + '" onclick="todayAnSort(this)" style="border:0;background:none;padding:10px 12px;font-size:12px;font-weight:700;color:#475569;cursor:pointer;text-align:inherit;">' +
      c.label + (on ? (a.sortAsc ? ' ▲' : ' ▼') : '') + '</button></th>';
  });
  h += '</tr></thead><tbody>';
  stats.forEach(function(s){
    h += '<tr class="td-an-row" data-store="' + escAttrVal(s.store) + '">';
    [esc(s.store), todayAnNum(s.pct, '%'), todayAnNum(s.days), todayAnNum(s.low), todayAnNum(s.pend), todayAnNum(s.oldest)].forEach(function(t, i){
      h += '<td style="padding:9px 12px;border-bottom:1px solid #f1f5f9;text-align:' + (i ? 'right' : 'left') + ';' + (i ? 'font-variant-numeric:tabular-nums;' : 'font-weight:600;') + '">' + t + '</td>';
    });
    h += '</tr>';
  });
  return h + '</tbody></table>';
}

/* Два листа. При „Веригата“ в „По дни“ влизат и нейните редове — иначе дните
   преди първата снимка по обект ги няма във файла. */
function todayAnWorkbook(X){
  var chain = todayAnPicked().stores ? [] : todayAn.chain;
  var s1 = [TODAY_AN_COLS.map(function(c){ return c.label; })].concat(todayAnStats().map(function(s){
    return [s.store, todayAnRound(s.pct), s.days, s.low, todayAnRound(s.pend), s.oldest];
  }));
  var s2 = [['Дата', 'Обект', '%', 'Изпълнени', 'Дължими', 'Чакащи трансфери', 'Чакащи товарни листи', 'Чакащи заявки', 'Най-старо чакащо (раб. дни)']]
    .concat(chain.map(function(r){ return [palletsXlsDate(r.period_key), 'Веригата', r.total_all > 0 ? r.overall_pct : null, r.total_done, r.total_all, null, null, null, null]; }))
    .concat(todayAnRows().map(function(r){
      return [palletsXlsDate(r.day), r.store_name, r.pct, r.done, r.total, r.pend_transfers, r.pend_loading, r.pend_orders, r.oldest_pending];
    }));
  var wb = X.utils.book_new();
  [['По обект', s1, [26, 10, 12, 12, 14, 28]], ['По дни', s2, [12, 26, 6, 11, 10, 18, 21, 15, 28]]].forEach(function(s){
    var ws = X.utils.aoa_to_sheet(s[1], PALLETS_XLS_OPTS);
    ws['!cols'] = s[2].map(function(n){ return { wch:n }; });
    X.utils.book_append_sheet(wb, ws, s[0]);
  });
  return wb;
}
function todayAnExcel(){
  if (!todayAn || todayAn.status !== 'ok') return;
  if (!window.XLSX) {
    if (todayAnXlsxLoading) { toast('⏳ Зарежда се SheetJS...'); return; }
    todayAnXlsxLoading = true;
    var s = document.createElement('script');
    s.src = PALLETS_XLSX_SRC;
    s.onload = function(){ todayAnXlsxLoading = false; todayAnExcel(); };
    s.onerror = function(){ todayAnXlsxLoading = false; toast('Грешка при зареждане на SheetJS', '#dc2626'); };
    document.head.appendChild(s);
    return;
  }
  window.XLSX.writeFile(todayAnWorkbook(window.XLSX), 'ТеМАХ_Анализ_' + todayAn.from + '_' + todayAn.to + '.xlsx', { cellDates:true });
  toast('✅ Excel изтеглен!');
}
