/* report.js — Дневен/седмичен имейл репорт (за собственика + admin/logistics)
   ФАЗА 1 (текущата): ръчен тестов тригер от таб "Днес" — изпраща до подаден
   имейл, за да се провери съдържанието/визията преди да минем към истинска
   автоматика (pg_cron + Edge Function), която ще замести ръчния бутон.

   Използва sendEmail() от email.js за реалното изпращане (resend-email Edge
   Function). Използва DEPTS, toLocalISO, recurringIsDueToday от bulletin.js.
   Зарежда се СЛЕД bulletin.js и email.js в index.html.

   Важна особеност на данните: completion-ите на постоянните задачи вече
   НОСЯТ дата (completion_date) — след 17fdc7d всяка постоянна задача е
   date-scoped и се нулира на всяко следващо явяване. Стари записи отпреди
   това (и всяко "Отложи", което не пише дата) имат completion_date=null и
   се третират отделно на всяко място, където се четат. */

/* Базов адрес на живия портал — за deep-link редовете на магазините
   (?store=Име) и бутона "Отвори в портала". today.js/shared.js четат
   същия ?store= параметър и разгъват точно този магазин при отваряне. */
var PORTAL_URL = 'https://tenchotenev13-afk.github.io/Tmax-store-portal/';

/* ═══════ ДНЕВЕН РЕПОРТ ═══════════════════════════════════ */

/* Денят, който дневният отчет ОПИСВА - самият ден на now (полунощ локално).
   От 13.09.2026 кронът пуска отчета в 21:00 българско, когато денят вече е
   приключил; дотогава беше 08:00 и тук стоеше -1 (вчерашният ден).
   Един ден за ВСИЧКО: дължими задачи, прозорец на отмятанията, ключ на
   snapshot-а и датата в шапката. Разминат ли се, писмото пак ще лъже, само
   по-тихо.
   now се подава като аргумент, за да е тестваемо без пипане на часовника. */
function reportDailyTargetDate(now){
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}
/* JS getDay() (0=Нед) -> индекса на портала (0=Пон..6=Нед). Същото
   преобразуване като в recurringIsDueToday(), но за ПРОИЗВОЛНА дата -
   дневният отчет пита за делника на отчетния ден. */
function reportWeekdayIdx(d){
  var js = d.getDay();
  return js === 0 ? 6 : js - 1;
}

/* Събира данните за дневния репорт — идентична логика на today.js, за да
   съвпадат числата между живото табло и имейла. cb(data|null) */
/* scope: масив с имена на обекти или null/празно = ЦЯЛАТА верига.
   Обхватът се подава ОТВЪН, вместо да се извежда тук, защото един и същи
   отчетен ден се строи по няколко пъти — веднъж за report_recipients (всички
   обекти) и по веднъж за всеки регионален (неговите). Изведеше ли се вътре,
   двата случая нямаше как да съществуват едновременно. */
function collectDailyReportData(cb, scope, kasaThreshold){
  var reportDay = reportDailyTargetDate(new Date());
  var dayISO = toLocalISO(reportDay);
  var dayIdx = reportWeekdayIdx(reportDay);
  /* Бюлетинът на СЕДМИЦАТА НА ОТЧЕТНИЯ ДЕН, не последният публикуван.
     Бюлетините се публикуват предварително: в понеделник 24.08 най-новият
     е за седмица 35 (24-30.08), а отчетът описва 23.08 - ден от седмица 34.
     Оттам задачите на грешната седмица влизаха в дневния набор, а тези на
     вярната липсваха. Същият избор като в седмичния (списък + точно
     съвпадение, иначе най-новият, който НЕ е след отчетната седмица). */
  var dayTarget = reportWeekOfMonday(reportMondayOfWeek(reportDay));
  Promise.all([
    sbGet('bulletins','status=eq.published&order=year.desc,week_number.desc&limit=20'),
    /* ВСИЧКИ задачи, без active=eq.true: отчетът за минал ден описва
       седмицата на ТОЗИ ден, а active е „важи тази седмица". Кои са важали
       решават периодите (recurring_task_periods) — иначе задача, спряна
       днес, изчезва от вчерашния отчет, а новата се появява в стар ден. */
    sbGet('recurring_tasks','order=sort_order.asc'),
    /* Изключванията (recurring_task_skips) за седмицата на ОТЧЕТНИЯ ден —
       dayTarget е ISO двойката от понеделника му, същият ключ, който
       Бюлетинът записва. */
    dayTarget ? sbGet('recurring_task_skips','year=eq.'+dayTarget.year+'&week_number=eq.'+dayTarget.week+'&select=recurring_task_id,store_name') : Promise.resolve([]),
    sbGet('recurring_task_periods','select=recurring_task_id,from_monday,to_monday'),
    /* Пренесените ЗА ОТЧЕТНИЯ ДЕН (task_completions.postponed_to). Отделна
       заявка, защото редът носи в completion_date ДРУГ ден — често от друга
       седмица — и не влиза в нито една от заявките за отмятания по-долу.
       Без филтър по задача: пренесеното може да е от бюлетин, който този
       отчет не зарежда. */
    sbGet('task_completions','postponed_to=eq.'+dayISO),
    /* Съдържанието за седмицата на ОТЧЕТНИЯ ДЕН (recurring_task_versions,
       24.09.2026). НАКРАЯ на списъка, за да не мести индексите. */
    loadRecurringVersions()
  ]).then(function(results){
    var bul = reportPickWeeklyBulletin(results[0], dayTarget);
    var recSkips = Array.isArray(results[2]) ? results[2] : [];
    var carriedRaw = (Array.isArray(results[4]) ? results[4] : []).filter(function(c){ return !!c.postponed_to; });
    /* Понеделникът на седмицата на отчетния ден — ключът за периодите. */
    var dayMonday = toLocalISO(reportMondayOfWeek(reportDay));
    /* Задачите „Само за информация" отпадат ТУК, на входа: те нямат
       task_completions и влизат и в числителя, и в знаменателя като вечно
       неизпълнени. Един филтър вместо условие във всяко броене надолу —
       виж taskIsNotice(). Същото за изключените за седмицата ЗА ВСИЧКИ;
       изключените за отделен обект минават като skip_stores на елемента и
       излизат само от неговия знаменател (reportBuildSummary). */
    var recVersions = Array.isArray(results[5]) ? results[5] : [];
    var allRecurring = recurringTasksForWeek(results[1], results[3], dayMonday, recVersions).filter(function(t){ return !taskIsNotice(t) && !recurringIsSkipped(t.id, null, recSkips); });
    /* Прозоречната задача се явява ВЕДНЪЖ — в деня на срока. Иначе обект,
       свършил я в понеделник, излиза неизпълнил във вторник и в сряда, и се
       брои три пъти. */
    var recurringToday = allRecurring.filter(function(t){ return recurringReportDueOnWeekday(t, dayIdx); });
    /* Прозорците за отчетния ден — отмятане от кой да е техен ден затваря
       задачата. Смятат се от самата дата, не през weekNum/година. */
    var recWinDates = {};
    recurringToday.forEach(function(t){ if(recurringIsWindow(t)) recWinDates[t.id]=recurringWindowDatesForDate(t, reportDay); });
    var recurringNoDue = allRecurring.filter(function(t){
      return (t.due_weekday===null || t.due_weekday===undefined) && !t.due_time;
    });

    /* Задачите на бюлетина + многоседмичните (spans_from) от ПО-РАННИ
       бюлетини, чийто срок пада в седмицата на отчетния ден. Дневният брои
       по taskIsDueOnDate(), тоест те влизат единствено в ДЕНЯ на срока си —
       по-рано задачата е „в срок“ и я няма в този отчет. Без тази заявка
       денят на срока изобщо не я вижда: бюлетинът ѝ е друг. */
    var bulTasksPromise = Promise.all([
      bul ? sbGet('bulletin_tasks','bulletin_id=eq.'+bul.id) : Promise.resolve([]),
      loadSpanningTasks(dayMonday, spanWeekSunday(dayMonday), false, toLocalISO(new Date()))
    ]).then(function(tt){ return mergeSpanningTasks(Array.isArray(tt[0])?tt[0]:[], tt[1]); });

    bulTasksPromise.then(function(tasksRaw){
      var allBulTasks = (Array.isArray(tasksRaw) ? tasksRaw : []).filter(function(t){ return !taskIsNotice(t); });
      /* Прозоречната еднократна задача (due_window) влиза в набора САМО в деня
         на СРОКА — точно както recurringReportDueOnWeekday() прави за
         постоянната с прозорец. Иначе задача „изложи палето зоната до
         четвъртък" стои в дневния отчет четири дни подред: обект, свършил я в
         понеделник, излиза неизпълнил във вторник, сряда и четвъртък, и се
         брои четири пъти. Точно това показа С39 (15 от 18 обекта под норма). */
      var regWinDates = {};
      allBulTasks.forEach(function(t){ if (taskIsWindow(t)) regWinDates[t.id] = taskWindowDates(t); });
      var regularToday = allBulTasks.filter(function(t){
        var w = regWinDates[t.id];
        if (w) return w[w.length-1] === dayISO;
        return taskIsDueOnDate(t, dayISO);
      });

      /* Датата влиза в САМОТО явяване. Досега дневният я носеше само в JS
         филтъра на comps по-долу, а явяванията бяха без .date — тоест
         reportItemMatchesComp() приемаше кое да е отмятане на задачата. За
         пренесените това вече не върши работа: редът на пренесеното явяване
         трябва да съвпада с НОВИЯ си ден и да НЕ съвпада със стария.
         Прозоречната задача получава ДИАПАЗОНА на прозореца си — отмятане от
         кой да е негов ден я затваря, точно както решаваше recWinDates. */
      var items = [];
      regularToday.forEach(function(t){
        var it = { id:t.id, kind:'regular', title:t.title, module:t.linked_module||null, target_stores:t.target_stores||null };
        /* Прозорецът дава ДИАПАЗОН вместо дата — reportItemMatchesComp() брои
           отмятане вътре в dateFrom..dateTo, тоест свършена в понеделник е
           свършена и в отчета за деня на срока. Същият механизъм като при
           постоянната с прозорец няколко реда по-долу. */
        var w = regWinDates[t.id];
        if (w) { it.dateFrom = w[0]; it.dateTo = w[w.length-1]; }
        else it.date = dayISO;
        items.push(it);
      });
      recurringToday.forEach(function(t){
        var it = { id:t.id, kind:'recurring', title:t.title, module:t.linked_module||null, target_stores:t.target_stores||null, skip_stores:recurringSkipStores(t.id, recSkips) };
        var win = (recWinDates[t.id]||[]).slice().sort();
        if (win.length) { it.dateFrom = win[0]; it.dateTo = win[win.length-1]; }
        else it.date = dayISO;
        items.push(it);
      });
      /* Задачите зад пренесените редове, които ги няма в заредените набори:
         обикновена от по-стар бюлетин, постоянна, спряна междувременно.
         Без тях пренесеното явяване остава без заглавие и се пропуска. */
      var carryNeedReg = [], carryNeedRec = [];
      carriedRaw.forEach(function(c){
        if (c.task_id && !allBulTasks.some(function(t){ return String(t.id)===String(c.task_id); })
            && carryNeedReg.indexOf(c.task_id)<0) carryNeedReg.push(c.task_id);
        if (c.recurring_task_id && !allRecurring.some(function(t){ return String(t.id)===String(c.recurring_task_id); })
            && carryNeedRec.indexOf(c.recurring_task_id)<0) carryNeedRec.push(c.recurring_task_id);
      });

      var regIds = regularToday.map(function(t){ return t.id; });
      var recIds = recurringToday.map(function(t){ return t.id; });

      /* Прозорец и на самата ЗАЯВКА, не само в JS - същият шаблон като в
         седмичния (collectWeeklyReportData). Без него за постоянните задачи
         се теглеше ВСЯКО отмятане, правено някога: на 09.09.2026 това бяха
         1345 реда, PostgREST върна първите 1000 (Content-Range 0-999, без
         общ брой, защото заявката не иска count), а
         понеже заявката няма order, отрязаните бяха точно НАЙ-НОВИТЕ.
         Дневният отчет за 09.09 показа 0/18 за всичките осем постоянни
         задачи, при реални 18/18 в базата. Прагът е прекрачен между
         08.09 (86%) и 09.09 (30%) - дотогава същата заявка се събираше
         под хилядата и дефектът не личеше.
         Обикновените се затварят в самия ден (JS филтърът долу е eq.dayISO).
         Постоянните - в ОБХВАТА на прозорците: прозоречна задача може да е
         отметната в друг ден от прозореца си, а тесният JS филтър долу
         остава непроменен и пресява точното съответствие. */
      var recLo = dayISO, recHi = dayISO;
      recIds.forEach(function(id){
        (recWinDates[id]||[]).forEach(function(d){ if(d<recLo)recLo=d; if(d>recHi)recHi=d; });
      });
      /* Същото и за ОБИКНОВЕНИТЕ, откакто и те могат да имат прозорец: тесният
         eq.dayISO не би върнал отмятането от по-ранен ден и задачата би
         излязла неизпълнена въпреки диапазона в самото явяване. Без прозорци
         долната граница остава dayISO, тоест заявката е същата като досега. */
      var regLo = dayISO;
      regIds.forEach(function(id){
        (regWinDates[id]||[]).forEach(function(d){ if(d<regLo)regLo=d; });
      });
      var regDateQ = regLo===dayISO ? ('&completion_date=eq.'+dayISO)
        : ('&completion_date=gte.'+regLo+'&completion_date=lte.'+dayISO);
      var recDateQ = '&completion_date=gte.'+recLo+'&completion_date=lte.'+recHi;

      /* „Не се отнася за нас" се тегли ОТДЕЛНО и за СЕДМИЦАТА на отчета, не
         за деня: редът носи деня на ЗАЯВЯВАНЕТО, който почти никога не е
         отчетният ден. Без тази заявка дневният отчет изобщо няма да види
         заявката и обектът пак ще излиза пропуснал. Прозорецът е седмицата —
         същият, в който се брои и самата задача. */
      var naDateQ = '&status=eq.not_applicable&completion_date=gte.'+dayMonday+
                    '&completion_date=lte.'+spanWeekSunday(dayMonday);
      Promise.all([
        regIds.length ? sbGet('task_completions','task_id=in.('+regIds.join(',')+')'+regDateQ) : Promise.resolve([]),
        recIds.length ? sbGet('task_completions','recurring_task_id=in.('+recIds.join(',')+')'+recDateQ) : Promise.resolve([]),
        sbGet('users','select=store_name&order=store_name'),
        carryNeedReg.length ? sbGet('bulletin_tasks','id=in.('+carryNeedReg.join(',')+')') : Promise.resolve([]),
        carryNeedRec.length ? sbGet('recurring_tasks','id=in.('+carryNeedRec.join(',')+')') : Promise.resolve([]),
        regIds.length ? sbGet('task_completions','task_id=in.('+regIds.join(',')+')'+naDateQ) : Promise.resolve([]),
        recIds.length ? sbGet('task_completions','recurring_task_id=in.('+recIds.join(',')+')'+naDateQ) : Promise.resolve([])
      ]).then(function(r2){
        var regComps = Array.isArray(r2[0]) ? r2[0] : [];
        var recComps = Array.isArray(r2[1]) ? r2[1] : [];
        var naReg = Array.isArray(r2[5]) ? r2[5] : [];
        var naRec = Array.isArray(r2[6]) ? r2[6] : [];
        var users = Array.isArray(r2[2]) ? r2[2] : [];
        var carryPool = allBulTasks.concat(Array.isArray(r2[3]) ? r2[3] : []);
        /* Пренесените се теглят по id — и те минават през версията за
           седмицата на отчета, иначе носят старото заглавие. */
        var carryRecPool = allRecurring.concat(recurringApplyVersions(Array.isArray(r2[4]) ? r2[4] : [], recVersions, dayMonday));
        var seen = {};
        var stores = users.filter(function(u){
          if (!isReportableStore(u.store_name) || seen[u.store_name]) return false;
          seen[u.store_name] = 1; return true;
        }).map(function(u){ return u.store_name; });
        /* Обхватът СРЯЗВА изведения списък, а не го замества. Така
           assigned_stores, което съдържа склад или несъществуващ обект, не
           може да вкара ред, какъвто пълният отчет никога не показва —
           isReportableStore и дедупликацията важат и за регионалния. */
        if (scope && scope.length) {
          stores = stores.filter(function(s){ return scope.indexOf(s) >= 0; });
        }

        var comps = [];
        /* Само completion-и от ОТЧЕТНИЯ ден за обикновени задачи - многодневна
           задача (Пон+Ср) не бива изпълнението от Понеделник да се показва
           като "изпълнено" (или "отложено") и в сряда. */
        /* completion_date и postponed_to минават нататък: първото е ключът на
           явяването, второто решава пренесено ли е и накъде. */
        /* Прозоречната задача се затваря от отмятане на КОЙ ДА Е свой ден —
           дословно същият предикат като при постоянната няколко реда по-долу.
           Без прозорец условието остава точното съответствие с отчетния ден. */
        regComps.forEach(function(c){
          var rwin = regWinDates[c.task_id];
          var rhit = rwin ? (!!c.completion_date && rwin.indexOf(String(c.completion_date).slice(0,10))>=0)
                          : ((c.completion_date||null)===dayISO);
          if(rhit) comps.push({ item_id:c.task_id, kind:'regular', store_name:c.store_name, status:c.status, comment:c.comment, photos:c.photos, files:c.files, completion_date:c.completion_date||null, postponed_to:c.postponed_to||null });
        });
        /* Заявките „не се отнася" влизат в общия набор с истинския си статус —
           reportBuildSummary ги познава по него и ги вади от дробта. Дублиране
           няма: тесните заявки по-горе връщат само днешния ден/прозореца, а
           CHECK-ът в базата допуска един ред на (задача, обект, дата). */
        /* СТАТУСЪТ се проверява и ТУК, не само в заявката: върне ли тя повече
           редове, същият ред влиза ВТОРИ път в набора и списъците го изброяват
           двойно (реален случай — „Отложени" с два еднакви реда). */
        naReg.forEach(function(c){ if(c.status!=='not_applicable') return; comps.push({ item_id:c.task_id, kind:'regular', store_name:c.store_name, status:c.status, comment:c.comment, photos:c.photos, files:c.files, completion_date:c.completion_date||null, postponed_to:c.postponed_to||null }); });
        naRec.forEach(function(c){ if(c.status!=='not_applicable') return; comps.push({ item_id:c.recurring_task_id, kind:'recurring', store_name:c.store_name, status:c.status, comment:c.comment, photos:c.photos, files:c.files, completion_date:c.completion_date||null, postponed_to:c.postponed_to||null }); });
        /* Постоянна задача: отмятането трябва да носи ОТЧЕТНИЯ ден.
           Дотук `!c.completion_date ||` пускаше и старите записи без дата -
           184 такива в базата, всичките отпреди полето да се пълни. Те се
           броят за изпълнени всеки ден завинаги: за неделя 23.08 от 21
           „изпълнени" в писмото 15 бяха реални и 6 фантоми, тоест 39%
           вместо верните 28%. Седмичният ги изключва нарочно още от v3
           („не могат да бъдат отнесени към коя да е седмица") - тук важи
           същото, само че за ден.
           Прозоречната задача и без това изисква реална дата. */
        recComps.forEach(function(c){
          var win = recWinDates[c.recurring_task_id];
          var hit = win ? (!!c.completion_date && win.indexOf(c.completion_date)>=0)
                        : (c.completion_date === dayISO);
          if(hit) comps.push({ item_id:c.recurring_task_id, kind:'recurring', store_name:c.store_name, status:c.status, comment:c.comment, photos:c.photos, files:c.files, completion_date:c.completion_date||null, postponed_to:c.postponed_to||null });
        });
        /* ПРЕНЕСЕНИТЕ В ОТЧЕТНИЯ ДЕН: собствено явяване за обекта, който е
           отложил, плюс самия ред (той не минава JS филтрите горе — датата му
           е друга). Задачата и без това дължима днес → няма втора колона
           (решение 5); тогава редът пак влиза в comps, за да затвори
           собственото явяване. */
        carriedRaw.forEach(function(c){
          var kind = c.recurring_task_id ? 'recurring' : 'regular';
          comps.push({ item_id: c.recurring_task_id || c.task_id, kind: kind, store_name: c.store_name,
                       status: c.status, comment: c.comment, photos: c.photos, files: c.files,
                       completion_date: c.completion_date||null, postponed_to: c.postponed_to||null });
        });
        items = items.concat(reportCarriedItems(
          carriedRaw.map(function(c){
            return { item_id: c.recurring_task_id || c.task_id, kind: c.recurring_task_id ? 'recurring' : 'regular',
                     store_name: c.store_name, completion_date: c.completion_date||null, postponed_to: c.postponed_to||null };
          }), items,
          function(kind, id){
            var pool = kind==='recurring' ? carryRecPool : carryPool;
            return pool.find(function(t){ return String(t.id)===String(id); }) || null;
          }));

        var summary = reportBuildSummary(items, comps, stores, recurringNoDue.length);
        summary.reportDate = dayISO;
        summary.scoped = !!(scope && scope.length);
        /* Каса: събира се ТУК, вътре в колектора, а не в обработчика на
           крона — така секцията стига и до ръчното изпращане от таб „Днес",
           което минава през същия колектор. Две места значи разминаване,
           въпрос само на време. */
        var finish = function(){
          collectDailyKasaSection(function(kasa){
            summary.kasa = kasa;
            cb(summary);
          }, dayISO, scope, kasaThreshold);
        };
        /* СНИМКАТА Е САМО ЗА ПЪЛНАТА ВЕРИГА.
           report_snapshots има един ред за (daily, дата) и захранва
           тенденцията „спрямо предходния ден". Запишеше ли я и срязаният
           отчет, процентът на трима регионални обекта щеше да стане
           „вчерашният" за цялата верига — и то според това кой е бил
           последен в цикъла на изпращане. По същата причина срязаният отчет
           не ЧЕТЕ тенденция: сравнение на 3 обекта срещу вчерашните 18 е
           число без смисъл. reportTrendHtml връща празно при null. */
        if (summary.scoped) {
          summary.trendYesterday = null;
          finish();
          return;
        }
        /* Тенденцията сравнява с ВЧЕРАШНИЯ snapshot - изрично -1, защото
           reportDailyTargetDate(reportDay) вече връща същия ден. */
        var prevISO = toLocalISO(new Date(reportDay.getFullYear(), reportDay.getMonth(), reportDay.getDate() - 1));
        reportSaveSnapshot('daily', dayISO, summary.overallPct, summary.totalDone, summary.totalAll);
        reportFetchSnapshot('daily', prevISO, function(snap){
          summary.trendYesterday = snap;
          finish();
        });
      }).catch(function(){ cb(null); });
    }).catch(function(){ cb(null); });
  }).catch(function(){ cb(null); });
}

/* „Закъсняла" е ПРИЗНАК, не статус — копие на isLate() от shared.js, но с
   ОПОРНА ДАТА като аргумент вместо глобалното TODAY. Едж функцията няма
   достъп до shared.js, а report.js не бива да вика два различни кода за
   едно и също правило: затова копието влиза и в двата файла под едно име и
   тестът сверява, че reportIsLate дава СЪЩИЯ отговор като isLate върху
   набор гранични случаи (tests/report-late-section.test.js).

   Правилото, дума по дума както в оригинала:
   · няма delivery → не закъснява;
   · приключените и отложените нямат срок, който да тече;
   · клиентска заявка, обработена от ЦО, чийто доставчик още е в срок
     (status='processed' и co_eta >= опорния ден) — виж coWaitingSupplier();
   · транспорт, чакащ стока по клиентска заявка (awaiting_stock): срокът се
     води по клиентската заявка, не по транспорта;
   · иначе закъснява, ако delivery е ПРЕДИ опорния ден.

   coWaitingSupplier() е вградена тук, а не пренесена като отделна функция:
   тя е три реда и единственият ѝ повикващ е този. */
function reportIsLate(o, refD){
  if (!o || !o.delivery) return false;
  if (['done','refused','postponed','arrived'].indexOf(o.status) >= 0) return false;
  if (o.status === 'processed' && o.co_eta) {
    var eta = new Date(o.co_eta); eta.setHours(0,0,0,0);
    if (eta >= refD) return false;
  }
  if (o.awaiting_stock) return false;
  var dl = new Date(o.delivery); dl.setHours(0,0,0,0);
  return dl < refD;
}
/* РАБОТНИ дни между две полунощни дати — реализацията е workdaysBetween() в
   shared.js (едно копие за клиента от 18.10.2026: ползват я и lateBadge(),
   и calcElapsed()). Името остава заради извикванията тук и заради копието
   в send-scheduled-report, което носи цялото тяло под това име —
   tests/report-edge-sync.test.js го сверява с workdaysBetween. */
function reportWorkdaysBetween(fromD, refD){ return workdaysBetween(fromD, refD); }
/* С колко дни — РАБОТНИ от 15.10.2026 (reportWorkdaysBetween; писмо на
   Теодор от 14.10: „системата брои събота и неделя"). От 18.10.2026 и
   lateBadge() в shared.js, и calcElapsed() в client-orders.js броят по
   същото правило — модулът и писмата дават едно число.
   Изтекъл срок е ПОНЕ 1: срок петък, опорен ден събота/неделя (дневният и
   складовият отчет текат и в почивни дни) дава 0 работни дни, а навсякъде
   „просрочена" се познава по lateDays > 0 — без пода заявката тихо изчезва
   от броя на просрочените и губи „+N просрочие". Срокът не е изтекъл → 0. */
function reportLateDays(o, refD){
  var dl = new Date(o.delivery); dl.setHours(0,0,0,0);
  if (!(dl < refD)) return 0;
  return Math.max(1, reportWorkdaysBetween(dl, refD));
}
/* Колко дни ЧАКА заявката — от ПО-РАННАТА от created_at и date, същата
   начална точка като calcElapsed() в client-orders.js. Изнесена от
   кросмодулния колектор, за да я ползва и отчетът на складовете — две копия
   на „чака" се разминават като всичко останало преписано. */
function reportWaitDays(o, refD){
  if (!o || !o.created_at) return 0;
  var d = new Date(o.created_at);
  if (isNaN(d.getTime())) return 0;
  d.setHours(0,0,0,0);
  if (o.date) {
    var od = new Date(o.date);
    if (!isNaN(od.getTime())) {
      od.setHours(0,0,0,0);
      if (od < d) d = od;
    }
  }
  return reportWorkdaysBetween(d, refD);
}

/* Прагът за „разминаване" — app_settings, ключ 'kasa_diff_threshold'.
   Стойността е ТЕКСТ (таблицата е key/value от text), затова минава през
   Number(); запетаята се приема за десетичен знак, защото е това, което
   човек пише. Липсващ ключ, празна или нечислова стойност → 10.

   ВНИМАНИЕ: 10 лв е ВРЕМЕННО и НЕ е потвърдено от Теодор. Стои като
   fallback, за да работи секцията от първия ден; истинската стойност се
   записва в базата и оттам нататък кодът не се пипа. */
function reportKasaThreshold(cb){
  sbGet('app_settings','key=eq.kasa_diff_threshold&select=value&limit=1').then(function(rows){
    var row = Array.isArray(rows) && rows.length ? rows[0] : null;
    var raw = row && row.value != null ? String(row.value).trim().replace(',', '.') : '';
    var n = raw ? Number(raw) : NaN;
    cb(isFinite(n) && n > 0 ? n : 10);
  }).catch(function(){ cb(10); });
}

/* Каса в дневния отчет: „грешна каса / върната каса" са ДВЕ различни неща
   в една секция и се четат по различен начин.

   1. ВЪРНАТИТЕ ОТ СЧЕТОВОДСТВОТО: подробно (returned) влизат САМО върнатите
      ПРЕЗ отчетния ден — toLocalISO(returned_at) === dayISO. Всички по-стари,
      още непоправени, отиват в returnedBacklog: по един ред на обект
      { store, count, oldestDate }, където oldestDate е най-старата date на
      самия отчет. Без това всеки дневен носеше целия исторически дълг
      (13.09.2026: 10 от 03.07–10.08 и 18 от 26.08–10.09) и Теодор го четеше
      като „стари отчети в дневния". Заявките остават без филтър по дата —
      дългът се смята тук. returned_at СЛЕД отчетния ден (ръчно изпращане за
      минал ден) не влиза никъде; липсващ returned_at отива в дълга.
   2. РАЗМИНАВАНИЯТА са събитие ОТ ОТЧЕТНИЯ ДЕН и се режат по праг. Без
      праг секцията е нечитаема: 90% от потвърдените ПОС отчети имат
      ненулева razlika (средно 4.49 лв), тоест почти всеки ред влиза.
      Върнатите се изключват оттук — те вече са в списък 1 и иначе биха се
      броили два пъти.

   Филтрите по status и по дата стоят И В ЗАЯВКАТА, И В JS. Заявката пести
   трафик; JS-ът е този, който наистина решава — и е това, което тестът
   може да мери. Махне ли се вторият, D-1 влиза в разминаванията.

   scope реже по обект както навсякъде другаде. threshold се подава отвън,
   за да го чете кронът ВЕДНЪЖ за всички получатели; подаден null/undefined
   значи „прочети го сам" — това е пътят на ръчното изпращане от таб „Днес",
   където извикването е едно. */
function collectDailyKasaSection(cb, dayISO, scope, threshold){
  var hasScope = !!(scope && scope.length);
  var inScope = function(s){ return !hasScope || scope.indexOf(s) >= 0; };
  var posLabel = function(x){ return 'ПОС № ' + (x.pos_number == null ? '?' : x.pos_number); };

  var go = function(thr){
    var kq = reportKasaReader('daily_kasa', { day: dayISO }, scope);
    /* ЗАЩИТНА МРЕЖА за стари данни (20.09.2026).

       returnKasaForRevision() връща и трите документа наведнъж, но до тази
       дата само ПОС отчетите се потвърждаваха наново — Равнението оставаше
       'returned' завинаги и всеки дневен отчет го носеше под „Непоправени
       от по-рано" (39 такива реда бяха затворени на ръка). От днес
       kasaCloseReturnedDay() в kasa.js го затваря при потвърждаване на
       последния ПОС отчет; това тук е мрежата за редовете отпреди и за
       всеки случай, в който PATCH-ът от браузъра не е минал.

       Правилото е същото: денят е преподаден, когато ВСИЧКИ kasa_reports за
       обект+дата са 'confirmed'. Нула отчета НЕ е „всички потвърдени".

       Заявката е по ДАТИТЕ на върнатите Равнения, не по цялата таблица:
       kasa_reports е десетки хиляди реда. Резултатът излиза като
       { rows, fixed } на мястото на втория елемент, за да не се разцепва
       Promise.all-ът на две стъпки.

       Мрежата важи САМО за двата списъка с върнати. В разминаванията по
       праг върнатият ред и без това не влиза (pushOver го реже по status) и
       това нарочно не се променя. */
    var zoReturned = kq(sbGet, 'kasa_zoborot','status=eq.returned&select=store_name,date,razlika,status,return_reason,returned_at').then(function(rows){
      var list = Array.isArray(rows) ? rows : [];
      var dates = [];
      list.forEach(function(x){ if (x.date && dates.indexOf(x.date) < 0) dates.push(x.date); });
      if (!dates.length) return { rows: list, fixed: {} };
      return kq(sbGet, 'kasa_reports','date=in.('+dates.join(',')+')&select=store_name,date,status').then(function(reps){
        var by = {};
        (Array.isArray(reps) ? reps : []).forEach(function(x){
          var k = x.store_name + '|' + x.date;
          if (!by[k]) by[k] = { all: 0, ok: 0 };
          by[k].all++;
          if (x.status === 'confirmed') by[k].ok++;
        });
        var fixed = {};
        Object.keys(by).forEach(function(k){ if (by[k].all && by[k].all === by[k].ok) fixed[k] = true; });
        return { rows: list, fixed: fixed };
      }).catch(function(){ return { rows: list, fixed: {} }; });
    }).catch(function(){ return { rows: [], fixed: {} }; });

    Promise.all([
      kq(sbGet, 'kasa_reports','status=eq.returned&select=store_name,date,pos_number,razlika,status,return_reason,returned_at'),
      zoReturned,
      kq(sbGet, 'kasa_reports','date=eq.'+dayISO+'&select=store_name,date,pos_number,razlika,status'),
      kq(sbGet, 'kasa_zoborot','date=eq.'+dayISO+'&select=store_name,date,razlika,status')
    ]).then(function(r){
      var dayD = new Date(dayISO+'T00:00:00');

      var returned = [];
      var backlogBy = {};
      var pushReturned = function(x, type){
        if (x.status !== 'returned' || !inScope(x.store_name)) return;
        var at = x.returned_at ? new Date(x.returned_at) : null;
        var atISO = (at && !isNaN(at.getTime())) ? toLocalISO(at) : null;
        if (atISO && atISO > dayISO) return;
        if (atISO !== dayISO) {
          var b = backlogBy[x.store_name] ||
            (backlogBy[x.store_name] = { store: x.store_name, count: 0, oldestDate: null });
          b.count++;
          if (x.date && (!b.oldestDate || x.date < b.oldestDate)) b.oldestDate = x.date;
          return;
        }
        var days = (at && !isNaN(at.getTime()))
          ? Math.max(0, Math.round((dayD - new Date(toLocalISO(at)+'T00:00:00')) / 86400000))
          : null;
        returned.push({ store: x.store_name, type: type, date: x.date || null,
                        razlika: Number(x.razlika) || 0,
                        return_reason: x.return_reason || '', days: days });
      };
      (Array.isArray(r[0]) ? r[0] : []).forEach(function(x){ pushReturned(x, posLabel(x)); });
      var zoFixed = (r[1] && r[1].fixed) || {};
      ((r[1] && Array.isArray(r[1].rows)) ? r[1].rows : []).forEach(function(x){
        if (zoFixed[x.store_name + '|' + x.date]) return;
        pushReturned(x, 'Равнение');
      });
      /* Най-старото върнато отгоре — то е и най-спешното. При равни дни по
         обект, за да е стабилен редът между две изпращания. */
      returned.sort(function(a,b){
        return (b.days || 0) - (a.days || 0) || String(a.store).localeCompare(String(b.store));
      });
      var backlog = Object.keys(backlogBy).map(function(k){ return backlogBy[k]; });
      backlog.sort(function(a,b){
        return b.count - a.count || String(a.store).localeCompare(String(b.store));
      });

      var over = [];
      var pushOver = function(x, type){
        if (x.status === 'returned' || !inScope(x.store_name)) return;
        if ((x.date || null) !== dayISO) return;
        var v = Number(x.razlika) || 0;
        if (Math.abs(v) < thr) return;
        over.push({ store: x.store_name, type: type, razlika: v });
      };
      (Array.isArray(r[2]) ? r[2] : []).forEach(function(x){ pushOver(x, posLabel(x)); });
      (Array.isArray(r[3]) ? r[3] : []).forEach(function(x){ pushOver(x, 'Равнение'); });
      over.sort(function(a,b){
        return Math.abs(b.razlika) - Math.abs(a.razlika) || String(a.store).localeCompare(String(b.store));
      });

      cb({ returned: returned, returnedBacklog: backlog, overThreshold: over, threshold: thr });
    }).catch(function(){ cb({ returned: [], returnedBacklog: [], overThreshold: [], threshold: thr }); });
  };

  if (threshold === null || threshold === undefined) reportKasaThreshold(go);
  else go(threshold);
}

/* Записва тих snapshot (upsert по period_type+period_key) - захранва
   тенденцията на следващия ден/седмица. Не блокира и не гърми грешки -
   ако не мине, просто няма да има тенденция следващия път, не е критично. */
function reportSaveSnapshot(periodType, periodKey, overallPct, totalDone, totalAll){
  sbGet('report_snapshots','period_type=eq.'+periodType+'&period_key=eq.'+periodKey).then(function(rows){
    var existing = Array.isArray(rows) && rows.length ? rows[0] : null;
    var payload = { overall_pct: overallPct, total_done: totalDone, total_all: totalAll };
    if (existing) sbPatch('report_snapshots','id=eq.'+existing.id, payload);
    else {
      payload.period_type = periodType; payload.period_key = periodKey;
      sbPost('report_snapshots', payload);
    }
  }).catch(function(){});
}
function reportFetchSnapshot(periodType, periodKey, cb){
  sbGet('report_snapshots','period_type=eq.'+periodType+'&period_key=eq.'+periodKey).then(function(rows){
    cb(Array.isArray(rows) && rows.length ? rows[0] : null);
  }).catch(function(){ cb(null); });
}
function reportTrendHtml(currentPct, snapshot, label){
  if (!snapshot) return '';
  var diff = currentPct - snapshot.overall_pct;
  var arrow = diff > 0 ? '↑' : diff < 0 ? '↓' : '→';
  var color = diff > 0 ? '#2F9E5C' : diff < 0 ? '#C0392B' : '#94a3b8';
  var sign = diff > 0 ? '+' : '';
  return '<div style="text-align:center;font-size:12px;color:'+color+';font-weight:700;margin:6px 0 0;">'+arrow+' '+sign+diff+'% '+label+'</div>';
}

/* items:[{id,kind,title,date?}] comps:[{item_id,kind,store_name,status,comment,completion_date?}] →
   обобщена статистика, споделена между дневния и седмичния builder.
   Само status='done' се брои за изпълнено; 'postponed' се извежда отделно
   в postponedList (за секцията "Отложени" в репорта), не участва в %.
   Ако елемент носи .date (многодневна задача, разгъната на под-елементи по
   ден), сравнението изисква и completion_date да съвпада с точно този ден. */
/* ═══ ПРЕНЕСЕНИ ЯВЯВАНИЯ (task_completions.postponed_to, 12.09.2026) ═════
   Денят на едно отмятане е РЕАЛНИЯТ ден на задачата: за пренесен ред това е
   postponed_to, а не completion_date (той остава първоначалния срок, защото
   е ключът на записа). Затова съпоставянето по-долу минава през
   taskDueDateFor() — дословно копие от shared.js в двете едж функции.
   Следствията са две и двете са нарочни:
     · пренесеното явяване се съпоставя с НОВИЯ си ден, тоест там е дължимо;
     · първоначалният ден остава БЕЗ съвпадение и получава собствено
       състояние 'moved' (стрелка в решетката) — виж reportCompMovedOff(). */
function reportDM(iso){
  var p = String(iso||'').slice(0,10).split('-');
  return p.length===3 ? p[2]+'.'+p[1] : String(iso||'');
}
/* Пренесено ли е явяването НЯКЪДЕ другаде: редът е на ТОВА явяване по
   първоначалния си ден, но реалният му ден вече не е в него. Пренесеното
   ВЪТРЕ в диапазона на седмично явяване не е пренесено — за него денят е без
   значение. Самото пренесено явяване (carried_to) никога не е „изнесено". */
function reportCompMovedOff(it, c){
  if (!taskIsMovedAway(c) || it.carried_to) return false;
  if (it.id!==c.item_id || it.kind!==c.kind) return false;
  var d = c.completion_date || null;
  var onThis = it.date ? (d===it.date)
             : (it.dateFrom ? (!!d && d>=it.dateFrom && d<=it.dateTo) : true);
  if (!onThis) return false;
  return !reportItemMatchesComp(it, c);
}
/* Явяванията, ПРЕНЕСЕНИ в отчетния прозорец — по едно на обект, защото
   отлагането е негово (target_stores с един елемент). Датата е НОВАТА.
   Има ли задачата собствено явяване на този ден, което важи за обекта,
   втора колона НЕ се добавя: слятото явяване е ЕДНО (решение 5).
   lookup(kind,id) връща задачата за заглавието; липсва ли — редът се
   пропуска, вместо да се изпише „(неизвестна задача)". */
function reportCarriedItems(carried, items, lookup){
  var out = [];
  (carried||[]).forEach(function(c){
    var to = c.postponed_to ? String(c.postponed_to).slice(0,10) : null;
    if (!to) return;
    var own = items.some(function(it){
      if (it.id!==c.item_id || it.kind!==c.kind || it.carried_to) return false;
      if (it.target_stores && it.target_stores.length && it.target_stores.indexOf(c.store_name)<0) return false;
      if (it.skip_stores && it.skip_stores.indexOf(c.store_name)>=0) return false;
      return it.date ? it.date===to : (it.dateFrom ? (to>=it.dateFrom && to<=it.dateTo) : false);
    });
    if (own) return;
    var t = lookup(c.kind, c.item_id);
    if (!t || taskIsNotice(t)) return;
    var from = c.completion_date ? String(c.completion_date).slice(0,10) : null;
    out.push({ id:c.item_id, kind:c.kind,
               title:(t.title||'')+' (⏱ пренесена от '+reportDM(from)+')',
               baseTitle:t.title||'', module:t.linked_module||null, target_stores:[c.store_name],
               date:to, carried_to:to, carried_from:from });
  });
  return out;
}
function reportItemMatchesComp(it, c){
  if (it.id!==c.item_id || it.kind!==c.kind) return false;
  /* Реалният ден на задачата, не ключът на записа — виж коментара горе. */
  var cd = taskDueDateFor(c.completion_date, c);
  if (it.date) return cd===it.date;
  /* Явяване за цяла седмица (задача от бюлетина без собствен срок) - брои се
     отмятане ВЪТРЕ в диапазона, не кое да е. Отмятане без дата не може да се
     отнесе към седмица, затова не съвпада. */
  if (it.dateFrom) {
    return !!cd && cd >= it.dateFrom && cd <= it.dateTo;
  }
  /* Нито дата, нито диапазон - дневният репорт, чиито явявания нямат дата,
     защото самият той вече е стеснил comps до днешния ден в JS. */
  return true;
}
/* Датите от една седмица, в които постоянна задача е дължима - огледално на
   recurringForDay в седмичния календар (bulletin.js ~708), където всеки такъв
   ден получава собствен чекбокс с data-cdate, тоест е отделна единица работа:
     - няколко избрани дни (due_weekdays) -> точно тези дни
     - един ден (due_weekdays с 1 елемент или старото due_weekday) -> само той
     - "всеки ден" (due_time без избран ден) -> и седемте дни от седмицата
   Двойката (wk, yr) идва от самия бюлетин, затова тук няма разминаване между
   ISO седмица и календарна година (капанът около Нова година). */
function reportRecurringWeekDates(t, wk, yr){
  var out = [];
  weekDays(wk, yr).forEach(function(d, idx){
    if (recurringIsDueOnWeekday(t, idx)) out.push(toLocalISO(d));
  });
  return out;
}
function reportBuildSummary(items, comps, stores, noDueCount){
  var totalDone=0, totalAll=0, laggards=0;
  var doneComps = comps.filter(function(c){ return c.status==='done'; });
  var postponedComps = comps.filter(function(c){ return c.status==='postponed'; });
  /* „🚫 Не се отнася за нас" (not_applicable, 01.10.2026) — обектът физически
     няма стелажа/дисплея/стоката. ИЗЛИЗА от двете страни на дробта, точно
     като 'na' (извън обхвата) и 'moved' (пренесено за друг ден), но се вижда
     ОТДЕЛНО, с причината: разликата между „не важи за него" и „не му е
     възложено" е интересна на офиса, а за процента е една и съща.
     Съпоставя се по ЗАДАЧАТА, не по датата: редът носи деня на ЗАЯВЯВАНЕТО,
     не ден на задачата (виж bulNaComp в bulletin.js). Прозорецът на седмицата
     вече е стеснен от самата заявка към базата. */
  var naComps = comps.filter(function(c){ return c.status==='not_applicable'; });
  /* Пренесените — по дата, не по статус: отметнатото пренесено явяване е
     'done', но първоначалният му ден пак не го дължи. */
  var movedComps = comps.filter(function(c){ return taskIsMovedAway(c); });
  var rows = stores.map(function(s){
    /* По една клетка за всяко явяване, в реда на items. Решетката в дневния
       имейл чете точно този масив по редове, а срезът „по задачи" - по
       колони, тоест двата изгледа не могат да се разминат.

       Състоянията са ЧЕТИРИ, защото „не важи за този обект" не е същото
       като „неизпълнена": задача с target_stores извън обхвата не влиза
       нито в числителя, нито в знаменателя на ТОЗИ обект. Само задачите в
       обхват се броят - същото правило като преди, само че вече се вижда
       и клетка по клетка, не само в сбора. */
    var cells = items.map(function(it){
      var inScope = !it.target_stores || !it.target_stores.length || it.target_stores.indexOf(s)>=0;
      if (!inScope) return 'na';
      /* Изключена за седмицата за ТОЗИ обект (recurring_task_skips) — също
         „не важи": извън числителя и знаменателя му, без да пипа другите
         обекти. Отметка отпреди изключването не я прави изпълнена. */
      if (it.skip_stores && it.skip_stores.indexOf(s)>=0) return 'na';
      /* ПРЕНЕСЕНО другаде (postponed_to) — независимо от статуса. Работата не
         е отменена, а преместена: този ден не я дължи (извън числителя И
         знаменателя), а новият я брои. Проверката е ПРЕДИ done/postponed,
         защото отметнатото пренесено явяване пази status='done' върху
         първоначалния си ред и иначе би зачело стария ден за изпълнен. */
      if (movedComps.some(function(c){ return c.store_name===s && reportCompMovedOff(it,c); })) return 'moved';
      /* ПРЕДИ done/postponed: ако обектът е заявил, че задачата не важи за
         него, нищо друго по нея не го описва. Проверката е по задачата, не по
         датата — виж коментара при naComps. */
      if (naComps.some(function(c){ return c.store_name===s && c.item_id===it.id && c.kind===it.kind; })) return 'notapp';
      if (doneComps.some(function(c){ return c.store_name===s && reportItemMatchesComp(it,c); })) return 'done';
      if (postponedComps.some(function(c){ return c.store_name===s && reportItemMatchesComp(it,c); })) return 'postponed';
      return 'missing';
    });
    /* Отложената задача НЕ се брои за изпълнена, но остава в знаменателя -
       точно както досега (в процента влизаше само status='done').
       'moved' е другото: явяването е в друга дата/седмица и излиза и от
       двете страни на дробта, точно като 'na'. 'notapp' е третото от същия
       вид: задачата не важи за този обект. */
    var total = 0, done = 0;
    cells.forEach(function(st){
      if (st === 'na' || st === 'moved' || st === 'notapp') return;
      total++;
      if (st === 'done') done++;
    });
    var pct = total ? Math.round(done/total*100) : 0;
    totalDone += done; totalAll += total;
    if (pct < 50) laggards++;
    return { name:s, done:done, total:total, pct:pct, cells:cells };
  });
  rows.sort(function(a,b){ return a.pct - b.pct; }); /* изоставащите най-отгоре */
  var overallPct = totalAll ? Math.round(totalDone/totalAll*100) : 0;
  var byPct = rows.slice().sort(function(a,b){ return b.pct - a.pct; });
  /* Прозорецът на СПИСЪЦИТЕ е същият като на процента.
     Досега двата списъка нямаха никакъв филтър по дата: процентът минаваше
     през reportItemMatchesComp (точно съвпадение на completion_date с датата
     на явяването), а списъците взимаха всяко отмятане, което заявката е
     върнала - тоест цялата история. Оттам идваше противоречието: „0 от 27"
     по обекти и 213 изброени коментара в едно и също писмо за една седмица.
     Един и същи предикат за трите места, за да не се разминат отново. */
  /* Изключеният за седмицата обект е 'na' в решетката — тогава и списъците
     под нея не бива да го изреждат като „отложил" или „коментирал" същата
     задача (отметка или отлагане отпреди изключването). */
  var inWindow = function(c){
    return items.some(function(it){
      if (it.skip_stores && it.skip_stores.indexOf(c.store_name)>=0) return false;
      /* Пренесеният ред остава в списъците и в СТАРИЯ прозорец — той обяснява
         стрелката в решетката. Затова признава се и първоначалният ден, не
         само новият. */
      return reportItemMatchesComp(it, c) || reportCompMovedOff(it, c);
    });
  };
  /* След филтъра find() винаги намира явяването, тоест „(неизвестна задача)"
     става недостижимо - точно записите, които го показваха, бяха тези извън
     прозореца. Пазим го като предпазител, не като очакван изход. */
  var titleOf = function(c){
    var it = items.find(function(x){ return reportItemMatchesComp(x,c); }) || items.find(function(x){ return x.id===c.item_id && x.kind===c.kind; });
    return it ? it.title : '(неизвестна задача)';
  };
  /* „Отложени" носи и ЗА КОГА (postponed_to) — точно това липсваше досега и
     заради него списъкът беше единствената следа от отлагането, без да казва
     нищо. Стар ред без дата остава както си е бил. */
  var postponedList = postponedComps.filter(inWindow).map(function(c){
    return { title: titleOf(c), store: c.store_name, comment: c.comment || '',
             to: c.postponed_to ? String(c.postponed_to).slice(0,10) : null };
  });
  /* Изпълнени задачи С коментар/снимка - иначе съдържанието е невидимо в
     репорта, освен ако не отвориш конкретната задача в Бюлетин. */
  var commentedList = doneComps.filter(inWindow).filter(function(c){
    return c.comment || (c.photos && c.photos.length) || (c.files && c.files.length);
  }).map(function(c){
    return { title: titleOf(c), store: c.store_name, comment: c.comment || '', photos: c.photos || [], files: c.files || [] };
  });
  /* „🚫 Не се отнася" — отделен списък с ПРИЧИНАТА. Той е цялата стойност на
     фийчъра за офиса: дробта пада от 17/18 на 17/17 и този списък казва защо.
     Филтърът inWindow НЕ важи тук: той сверява completion_date с датата на
     явяването, а редът на заявката носи деня на ЗАЯВЯВАНЕТО. Прозорецът идва
     от самата заявка към базата (седмицата на отчета).
     Броят ПОРЕДНИ СЕДМИЦИ (naStreaks) се попълва от извикващия, ако го е
     смятал — тук няма достъп до минали седмици. */
  var notApplicableList = naComps.filter(function(c){
    return items.some(function(it){ return it.id===c.item_id && it.kind===c.kind; });
  }).map(function(c){
    return { title: titleOf(c), store: c.store_name, comment: c.comment || '',
             kind: c.kind, item_id: c.item_id,
             on: c.completion_date ? String(c.completion_date).slice(0,10) : null };
  });
  return {
    overallPct: overallPct, totalDone: totalDone, totalAll: totalAll,
    laggards: laggards, storeCount: stores.length, rows: rows,
    notApplicableList: notApplicableList,
    /* Легендата на решетката и заглавията в среза „по задачи" - в СЪЩИЯ
       ред, в който са клетките на всеки ред. Номерът на колоната е просто
       индексът тук + 1. */
    items: items,
    top3: byPct.slice(0,3), bottom3: byPct.slice(-3).reverse(),
    noDueCount: noDueCount || 0, postponedList: postponedList, commentedList: commentedList
  };
}

function reportDotColor(p){ return p===100 ? '#2F9E5C' : p>=50 ? '#E0A425' : '#D4483A'; }
function reportPctColor(p){ return p===100 ? '#2F9E5C' : p>=50 ? '#B6841E' : '#C0392B'; }

function reportStatCell(num,label,color){
  return '<td style="width:25%;padding:4px;">' +
    '<div style="background:#F4F6FB;border-radius:8px;padding:14px 6px;text-align:center;">' +
    '<div style="font-size:20px;font-weight:800;color:'+color+';line-height:1.1;">'+num+'</div>' +
    '<div style="font-size:10px;color:#6B7280;margin-top:4px;">'+label+'</div></div></td>';
}
function reportStoreRow(r){
  var dc = reportDotColor(r.pct), pc = reportPctColor(r.pct);
  var href = PORTAL_URL + '?store=' + encodeURIComponent(r.name);
  return '<a href="'+href+'" style="display:table;width:100%;background:#F9FAFC;border-radius:8px;margin-bottom:8px;padding:12px 14px;box-sizing:border-box;text-decoration:none;color:inherit;">' +
    '<div style="display:table-cell;vertical-align:middle;width:20px;"><span style="width:11px;height:11px;border-radius:50%;display:inline-block;background:'+dc+';"></span></div>' +
    '<div style="display:table-cell;vertical-align:middle;"><div style="font-size:14px;font-weight:700;color:#1F2937;">'+esc(r.name)+'</div><div style="font-size:11px;color:#6B7280;margin-top:2px;">'+r.done+' от '+r.total+' задачи</div></div>' +
    '<div style="display:table-cell;vertical-align:middle;text-align:right;width:80px;"><span style="font-size:15px;font-weight:800;color:'+pc+';">'+r.pct+'%</span><span style="font-size:10px;color:#9CA3AF;margin-left:4px;">→</span></div>' +
    '</a>';
}
/* Класация има смисъл само когато има какво да се класира. При еднакъв
   процент за ВСИЧКИ обекти двете кутии показват едни и същи числа под
   заглавия „🏆 ТОП 3" и „⚠️ ИЗИСКВАТ ВНИМАНИЕ" - три случайни обекта се
   оказват похвалени, други три посочени, без нищо да ги отличава. Точно
   това се случваше всеки понеделник, докато седмичният прозорец беше
   сбъркан и всички излизаха на 0%.

   top3 е подредено по низходящ процент, bottom3 - по възходящ (виж
   reportBuildSummary), тоест top3[0] е най-добрият, а bottom3[0] -
   най-слабият. Равни ли са тези двама, равни са всички. Празен списък
   обекти също не е класация. */
/* storeCount: колко обекта има В ОБХВАТА. При по-малко от 4 класация не се
   показва изобщо — при трима „ТОП 3" и „ИЗИСКВАТ ВНИМАНИЕ" изброяват ЕДНИТЕ
   И СЪЩИ обекти в двете кутии, само в обратен ред. Регионален с три обекта
   получаваше и похвала, и забележка за един и същ обект в едно писмо.
   Празен/липсващ storeCount пази старото поведение — правилото се прилага
   само когато обхватът е известен. */
function reportRankingIsMeaningful(top3, bottom3, storeCount){
  if (!top3 || !bottom3 || !top3.length || !bottom3.length) return false;
  if (typeof storeCount === 'number' && storeCount < 4) return false;
  return top3[0].pct !== bottom3[0].pct;
}
function reportTopBottomTable(top3, bottom3, storeCount){
  if (!reportRankingIsMeaningful(top3, bottom3, storeCount)) return '';
  var goodRows = top3.map(function(s,i){ return '<div style="font-size:13px;color:#1f2937;margin-bottom:4px;">'+(i+1)+'. '+esc(s.name)+' — '+s.pct+'%</div>'; }).join('');
  var badRows = bottom3.map(function(s,i){ return '<div style="font-size:13px;color:#1f2937;margin-bottom:4px;">'+(i+1)+'. '+esc(s.name)+' — '+s.pct+'%</div>'; }).join('');
  return '<table role="presentation" style="width:100%;border-collapse:separate;border-spacing:8px 0;margin-top:6px;"><tr>' +
    '<td style="width:50%;background:#E9F5EF;border-radius:8px;padding:12px 14px;vertical-align:top;"><div style="font-size:11px;font-weight:800;color:#2F7D5C;margin-bottom:8px;">🏆 ТОП 3</div>'+goodRows+'</td>' +
    '<td style="width:50%;background:#FDEEEA;border-radius:8px;padding:12px 14px;vertical-align:top;"><div style="font-size:11px;font-weight:800;color:#B4442E;margin-bottom:8px;">⚠️ ИЗИСКВАТ ВНИМАНИЕ</div>'+badRows+'</td>' +
    '</tr></table>';
}

/* Бележката за постоянните задачи без срок. Числото управлява прилагателното,
   съществителното, глагола И местоимението наведнъж - „1 постоянни задачи
   без конкретен срок чакат преглед ... виж ги" беше сгрешено на четири места
   в едно изречение. Затова двата варианта се пишат цели, а не със слепени
   окончания. weekly сменя само втората половина на изречението. */
function reportNoDueNoticeHtml(n, weekly){
  if (!n || n < 1) return '';
  var txt = weekly
    ? (n === 1
        ? '1 постоянна задача без конкретен срок не участва в тази статистика.'
        : n + ' постоянни задачи без конкретен срок не участват в тази статистика.')
    : (n === 1
        ? '1 постоянна задача без конкретен срок чака преглед (не участва в % по-горе) — виж я в таб „Днес".'
        : n + ' постоянни задачи без конкретен срок чакат преглед (не участват в % по-горе) — виж ги в таб „Днес".');
  return '<div style="margin-top:14px;padding:10px 14px;background:#FDF3E3;border-radius:8px;font-size:12px;color:#8A5A12;">📋 '+txt+'</div>';
}

/* ═══ „В СРОК" — МНОГОСЕДМИЧНИТЕ ЗАДАЧИ ПРЕДИ СРОКА СИ ══════════════════
   Задача със spans_from се вижда всяка седмица от поставянето до срока, но
   се БРОИ само в седмицата на срока (taskCountsInWeek в shared.js). Дотогава
   не бива да е нито в числителя, нито в знаменателя: обектът би излизал
   неизпълнил нещо, което още не се изисква. Мълчаливото ѝ изпускане обаче е
   другата крайност — затова отделен списък с напредъка дотук (X/18), за да
   се вижда кой вече я е свършил, без да влиза в процента.
   Копие в send-scheduled-report (седмичният имейл). */
function reportSpanDueWeekLabel(due){
  if (!due) return '';
  var w = reportWeekOfMonday(reportMondayOfWeek(new Date(String(due).slice(0,10)+'T00:00:00')));
  return w ? ('С' + w.week) : '';
}
function reportSpanPendingHtml(list){
  if (!Array.isArray(list) || !list.length) return '';
  var h = '<div style="margin-top:14px;padding:10px 14px;background:#ECFEFF;border-radius:8px;font-size:12px;color:#0E7490;">';
  h += '<div style="font-weight:700;margin-bottom:4px;">🗓 В срок (краен срок по-късно) — не участват в процента</div>';
  list.forEach(function(it){
    h += '<div style="margin-top:3px;">• ' + esc(it.title||'') + ' — срок ' +
         fmtDate2(it.due) + (it.dueWeek ? ' (' + it.dueWeek + ')' : '') +
         ' · вече изпълнена от <b>' + it.done + '/' + it.total + '</b> обекта</div>';
  });
  return h + '</div>';
}

/* Какъв период покрива дневният отчет — казано вътре в самия отчет.
   Дневният излиза в 21:00 и брои САМО задачите със срок за отчетния ден; писмото за
   просрочени в 08:15 гледа целия бюлетин назад. Двете пристигат едно след
   друго и си противоречат наглед: на 28.08.2026 дневният за 27.08 показа
   Севлиево в зеления списък със 100%, а четвърт час по-късно другото писмо
   каза, че Севлиево не е изпълнило „Зануляване" със срок 26.08. И двете са
   верни — просто броят различни неща. Затова отчетът си казва обхвата сам,
   вместо получателят да го извежда.
   Датата идва от ДАННИТЕ (reportDate), не от часовника — писмото се пише на
   следващия ден. Липсва ли или е счупена, редът пропуска датата, вместо да
   покаже „NaN.NaN" — същият избор като в reportDailySubject(). */
function reportScopeNoticeHtml(reportDate){
  var d = reportDate ? new Date(reportDate+'T00:00:00') : null;
  var scope = (d && !isNaN(d.getTime())) ? 'със срок ' + reportDayMonth(d) : 'със срок за деня';
  return '<div style="margin-top:14px;padding:10px 14px;background:#FDF3E3;border-radius:8px;font-size:12px;color:#8A5A12;">ℹ️ Този отчет покрива само задачите '+scope+'. Задачите с изтекъл срок от предишни дни идват в отделно писмо всеки делник в 08:15.</div>';
}

function reportEmailShell(headerTitle, headerSub, bodyHtml, footerText){
  return '<!DOCTYPE html><html lang="bg"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:20px;background:#e8ecf3;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;font-family:-apple-system,\'Segoe UI\',Arial,sans-serif;">' +
    '<div style="max-width:600px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 2px 18px rgba(30,39,97,.12);">' +
      '<div style="background:#1E2761;padding:26px 24px;">' +
        '<p style="color:#CADCFC;font-size:12px;letter-spacing:1px;text-transform:uppercase;margin:0 0 6px;">ТеМАХ Портал</p>' +
        '<h1 style="color:#fff;font-size:22px;margin:0 0 4px;font-weight:700;">'+headerTitle+'</h1>' +
        '<p style="color:#9DB3E8;font-size:13px;margin:0;">'+headerSub+'</p>' +
      '</div>' +
      '<div style="padding:20px;">' + bodyHtml + '</div>' +
      '<div style="padding:20px 24px 26px;text-align:center;">' +
        '<a href="'+PORTAL_URL+'" style="display:inline-block;background:#1E2761;color:#fff;text-decoration:none;font-size:13px;font-weight:700;padding:11px 26px;border-radius:7px;">Отвори в портала →</a>' +
        '<div style="font-size:11px;color:#9aa4b2;margin-top:14px;">'+footerText+'</div>' +
      '</div>' +
    '</div></body></html>';
}

function reportPostponedSectionHtml(postponedList){
  if (!postponedList || !postponedList.length) return '';
  var rows = postponedList.map(function(p){
    return '<div style="padding:8px 10px;border-bottom:1px solid #FDE68A;">' +
      '<div style="font-size:13px;font-weight:700;color:#78350f;">'+esc(p.title)+' <span style="font-weight:500;color:#92400e;">— '+esc(p.store)+'</span>'+
        (p.to ? '<span style="font-weight:700;color:#7C3AED;"> → '+esc(reportDM(p.to))+'</span>' : '')+'</div>' +
      (p.comment ? '<div style="font-size:12px;color:#92400e;margin-top:2px;">💬 '+esc(p.comment)+'</div>' : '') +
      '</div>';
  }).join('');
  return '<div style="margin-top:14px;">' +
    '<div style="font-size:11px;font-weight:700;color:#b45309;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px;">⏱ Отложени задачи ('+postponedList.length+')</div>' +
    '<div style="background:#FFFBEB;border:1px solid #FDE68A;border-radius:8px;overflow:hidden;">'+rows+'</div>' +
    '</div>';
}

/* „🚫 Не се отнася" в писмото. Отделна секция, защото тези обекти ги НЯМА в
   дробта: без този списък офисът вижда 17/17 и няма как да разбере, че един
   обект е извън броя — и защо.

   naStreaks е карта „обект|вид|id → брой ПОРЕДНИ седмици" и се подава от
   извикващия (той има достъп до миналите седмици). При 3 и повече до реда
   застава маркер: три седмици подред „не се отнася" значи, че обектът
   най-вероятно не бива да е в обхвата на задачата изобщо. САМО показване —
   нищо не се маха автоматично, решението е на човек. */
function reportNotApplicableSectionHtml(list, naStreaks){
  if (!list || !list.length) return '';
  var rows = list.map(function(p){
    var key = p.store+'|'+(p.kind||'regular')+'|'+p.item_id;
    var n = (naStreaks && naStreaks[key]) || 0;
    return '<div style="padding:8px 10px;border-bottom:1px solid #E5E7EB;">' +
      '<div style="font-size:13px;font-weight:700;color:#374151;">'+esc(p.title)+' <span style="font-weight:500;color:#6B7280;">— '+esc(p.store)+'</span></div>' +
      '<div style="font-size:12px;color:#6B7280;margin-top:2px;">💬 '+esc(p.comment||'без причина')+
        (p.on ? '<span style="color:#9CA3AF;"> · '+esc(reportDM(p.on))+'</span>' : '')+'</div>' +
      (n >= 3 ? '<div style="font-size:11.5px;font-weight:700;color:#B45309;margin-top:3px;">🚫 '+n+' поредни седмици — помислете за премахване от Магазини</div>' : '') +
      '</div>';
  }).join('');
  return '<div style="margin-top:14px;">' +
    '<div style="font-size:11px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px;">🚫 Не се отнася ('+list.length+')</div>' +
    '<div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:8px;overflow:hidden;">'+rows+'</div>' +
    '<div style="font-size:10.5px;color:#9CA3AF;margin-top:5px;font-style:italic;">Тези обекти НЕ влизат в процента по съответната задача — нито като изпълнили, нито като пропуснали.</div>' +
    '</div>';
}

/* ═══════ РЕШЕТКА „ОБЕКТ × ЗАДАЧА" (дневен) ═══════════════════════════
   Досега дневният имейл казваше КОЛКО, но не и КАКВО: ред „Добрич — 0 от 6
   задачи" не показва кои са тези шест, тоест писмото носеше тревога без
   материал и всеки път трябваше да се отваря порталът.

   Ширини при 600px обвивка: reportEmailShell слага padding:20px около
   тялото, значи полезното е 560px. 110px за името на обекта (най-дългото
   отчетно име е „Гоце Делчев" - складовете и ЦО падат в isReportableStore)
   + 44px за „X/N" оставят 406px за колоните. При 12 колони това е ~34px на
   клетка, което стига за номер и икона. */
var REPORT_GRID_MAX_COLS = 12;

/* Заглавията на задачите са дълги и в колона не се събират, затова в
   решетката стоят само номера, а пълните имена - в легендата над нея. */
function reportGridLegendHtml(items){
  var rows = items.map(function(it, i){
    return '<div style="font-size:11px;color:#4B5563;margin-bottom:3px;">' +
      '<b style="color:#1F2937;">'+(i+1)+'.</b> '+esc(it.title)+'</div>';
  }).join('');
  return '<div style="background:#F4F6FB;border-radius:8px;padding:10px 12px;margin-bottom:10px;">'+rows+'</div>';
}

/* Четирите състояния на клетката. Сивата точка значи „задачата не важи за
   този обект" - показва се нарочно, защото иначе различният знаменател
   („4/5" до „5/5") се чете като бъг в отчета. */
function reportGridCellHtml(state){
  var glyph = state==='done' ? '✓' : state==='missing' ? '✖' : state==='postponed' ? '⏳' : state==='moved' ? '→' : '·';
  var color = state==='done' ? '#2F9E5C' : state==='missing' ? '#C0392B' : state==='postponed' ? '#B6841E' : state==='moved' ? '#7C3AED' : '#C7CDD6';
  return '<td align="center" style="padding:7px 2px;border-bottom:1px solid #EEF1F6;font-size:13px;color:'+color+';">'+glyph+'</td>';
}

/* Линк към обекта. ?store= е ЕДИНСТВЕНИЯТ параметър, който порталът
   разбира (shared.js/today.js) - затова имената остават кликаеми и в
   решетката, и в зеления ред. */
function reportStoreLinkHtml(name, color){
  return '<a href="'+escAttr(PORTAL_URL + '?store=' + encodeURIComponent(name))+'" ' +
    'style="color:'+color+';text-decoration:none;font-weight:700;">'+esc(name)+'</a>';
}

function reportGridHtml(data){
  var items = data.items || [];
  var rows = data.rows || [];
  if (!items.length || !rows.length) return '';
  /* Резервният вариант се проверява на ВСЯКО пускане, не еднократно: броят
     дължими задачи се мени от ден на ден. Над прага решетката отпада и
     остава само срезът „по задачи". */
  if (items.length > REPORT_GRID_MAX_COLS) return '';

  var behind = rows.filter(function(r){ return r.pct < 100; });
  var perfect = rows.filter(function(r){ return r.pct === 100; })
    .map(function(r){ return r.name; }).sort();

  var h = '';
  if (behind.length) {
    h += '<div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;margin:14px 0 8px;">По обекти и задачи — изоставащите най-отгоре</div>';
    h += reportGridLegendHtml(items);
    h += '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">';
    h += '<tr><td width="110" style="padding:4px 6px;font-size:10px;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;">Обект</td>';
    items.forEach(function(it, i){
      h += '<td align="center" style="padding:4px 2px;font-size:11px;font-weight:700;color:#94a3b8;">'+(i+1)+'</td>';
    });
    h += '<td width="44" align="right" style="padding:4px 6px;font-size:10px;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;">Общо</td></tr>';
    behind.forEach(function(r){
      h += '<tr><td width="110" style="padding:7px 6px;border-bottom:1px solid #EEF1F6;font-size:12px;">' +
        reportStoreLinkHtml(r.name, '#1F2937') + '</td>';
      (r.cells || []).forEach(function(st){ h += reportGridCellHtml(st); });
      h += '<td width="44" align="right" style="padding:7px 6px;border-bottom:1px solid #EEF1F6;font-size:12px;font-weight:800;color:'+reportPctColor(r.pct)+';">' +
        r.done+'/'+r.total+'</td></tr>';
    });
    h += '</table>';
  }
  if (perfect.length) {
    /* Стопроцентовите се свиват в един ред, но имената им остават линкове -
       иначе добре работещите обекти щяха да са единствените, до които не се
       стига с клик от писмото. */
    var names = perfect.map(function(n){ return reportStoreLinkHtml(n, '#14532d'); }).join(', ');
    h += '<div style="margin-top:10px;padding:10px 14px;background:#E9F5EF;border-radius:8px;font-size:12px;color:#14532d;">' +
      '✅ 100%: '+names+'</div>';
  }
  return h;
}

/* ═══════ „ПО ЗАДАЧИ" - обратният срез ═══════════════════════════════
   Решетката отговаря „кой изостава". Тази секция отговаря „коя задача
   изостава" - случаят, в който цяла задача е пропусната навсякъде и
   проблемът е в самата задача или в срока ѝ, не в обектите.
   weekly сменя мярката: в дневния мери пропуски, в седмичния - процент
   изпълнение през цялата седмица. */
function reportByTaskHtml(data, weekly){
  var items = data.items || [];
  var rows = data.rows || [];
  if (!items.length || !rows.length) return '';
  /* В седмичния една задача е разгъната на по едно явяване за всеки ден, в
     който е дължима („Каса (17.8)", „Каса (18.8)" …) - 31 явявания за 12
     задачи. Тук те се СЪБИРАТ обратно по задача, защото въпросът на
     секцията е „коя задача системно не се изпълнява", а не „кой ден".
     Дневният няма какво да събира: там всяка задача е точно едно явяване,
     тоест групирането по id+kind е тъждествено. */
  var groups = [], byKey = {};
  items.forEach(function(it, i){
    var key = it.kind + '|' + it.id;
    if (!byKey[key]) {
      byKey[key] = { title: it.baseTitle || it.title, scope: 0, done: 0 };
      groups.push(byKey[key]);
    }
    var g = byKey[key];
    rows.forEach(function(r){
      var st = (r.cells || [])[i];
      if (!st || st === 'na' || st === 'moved') return;   /* извън обхват или пренесено - не влиза в знаменателя */
      g.scope++;
      if (st === 'done') g.done++;
    });
  });
  var stats = groups.map(function(g){
    return { title: g.title, scope: g.scope, done: g.done,
             missing: g.scope - g.done,
             pct: g.scope ? Math.round(g.done/g.scope*100) : 0 };
  }).filter(function(s){
    /* Дневният показва само задачите с поне един пропуск - пълните редове
       вече ги има в решетката. Седмичният показва всички, защото там
       въпросът е коя задача системно куца, не коя куца днес. */
    return s.scope > 0 && (weekly || s.missing > 0);
  });
  if (!stats.length) return '';
  stats.sort(function(a,b){ return weekly ? (a.pct - b.pct) : (b.missing - a.missing); });

  var body = stats.map(function(s){
    var right = weekly
      ? '<span style="font-weight:800;color:'+reportPctColor(s.pct)+';">'+s.pct+'%</span>' +
        '<span style="color:#9CA3AF;margin-left:5px;">'+s.done+'/'+s.scope+'</span>'
      : '<span style="font-weight:700;color:#C0392B;">липсва при '+s.missing+' от '+s.scope+' обекта</span>';
    return '<tr><td style="padding:7px 10px;border-bottom:1px solid #EEF1F6;font-size:12px;color:#1F2937;">' +
      esc(s.title) + '</td>' +
      '<td align="right" style="padding:7px 10px;border-bottom:1px solid #EEF1F6;font-size:12px;white-space:nowrap;">' +
      right + '</td></tr>';
  }).join('');

  return '<div style="margin-top:14px;">' +
    '<div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px;">' +
    (weekly ? 'По задачи за седмицата — най-слабата най-отгоре' : 'По задачи — най-пропусканата най-отгоре') + '</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">' +
    body + '</table></div>';
}

/* Прикачените към едно отмятане: снимка -> миниатюра, документ -> връзка с
   името. Проверката по разширение важи и за СТАРАТА колона photos: в нея
   лежат три .xlsx отпреди отделната колона files и досега излизаха в
   писмото като счупени картинки.

   Живее отделно, защото се ползва на ДВЕ места - коментарите по обекти в
   общия отчет и личните картички по задачи. Остане ли вградена в едното,
   другото се разминава при следващата промяна, без никой да забележи. */
function reportAttachmentsHtml(photos, files){
  var att = (photos||[]).concat(files||[]);
  if (!att.length) return '';
  var h = '<div style="margin-top:5px;">';
  att.forEach(function(ph){
    var nm = ph.filename || ph.name || '';
    var ext = nm.indexOf('.')>=0 ? nm.split('.').pop().toLowerCase() : '';
    /* Без име не съдим — виж tcAttachHtml() в bulletin.js.
       Миниатюрата е ВРЪЗКА към същия URL: 44x44 в пощата е квадратче, по
       което се вижда, че има снимка, но не се вижда самата снимка. Размерът
       остава — по-голяма миниатюра разваля подредбата на писмото. */
    if (!nm || ['jpg','jpeg','png','gif','webp','heic','heif'].indexOf(ext) >= 0) {
      h += '<a href="'+escAttr(ph.url)+'" target="_blank"><img src="'+escAttr(ph.url)+'" style="width:44px;height:44px;object-fit:cover;border-radius:5px;border:1px solid #D8DEE9;margin-right:5px;"></a>';
    } else {
      h += '<a href="'+escAttr(ph.url)+'" style="display:inline-block;font-size:12px;color:#1E2761;text-decoration:none;border:1px solid #D8DEE9;border-radius:5px;padding:3px 8px;margin:0 5px 5px 0;">📄 '+esc(nm||'документ')+'</a>';
    }
  });
  return h + '</div>';
}

/* ═══════ КОМЕНТАРИ ПО ОБЕКТИ ═══════════════════════════════════════
   Заварено: редовете бяха „Заглавие на задачата — Магазин", тоест три
   коментара от Добрич по три задачи излизаха на три различни места и
   обектът никога не се събираше на едно.

   Отложените влизат в СЪЩИЯ блок, отбелязани като отложени - те са
   съобщение от обекта точно както коментарът, само с друг статус. */
function reportCommentsByStoreHtml(data){
  var entries = [];
  (data.commentedList || []).forEach(function(c){
    entries.push({ store:c.store, title:c.title, comment:c.comment||'', photos:c.photos||[], files:c.files||[], postponed:false });
  });
  (data.postponedList || []).forEach(function(p){
    entries.push({ store:p.store, title:p.title, comment:p.comment||'', photos:[], files:[], postponed:true, to:p.to||null });
  });
  if (!entries.length) return '';

  /* Редът: изоставащите както в решетката, после стопроцентовите по азбучен
     ред. Правилото е нужно, защото решетката НЕ показва стопроцентовите -
     а точно те имат всичките си задачи изпълнени, тоест най-много редове
     тук (commentedList се строи от изпълнените отмятания). */
  var rows = data.rows || [];
  var order = rows.filter(function(r){ return r.pct < 100; }).map(function(r){ return r.name; })
    .concat(rows.filter(function(r){ return r.pct === 100; }).map(function(r){ return r.name; }).sort());
  var rank = {};
  order.forEach(function(n, i){ rank[n] = i; });

  var byStore = {}, seen = [];
  entries.forEach(function(e){
    if (!byStore[e.store]) { byStore[e.store] = []; seen.push(e.store); }
    byStore[e.store].push(e);
  });
  /* Обект извън rows (не бива да се случва) отива най-отзад, вместо
     съдържанието му да изчезне. */
  seen.sort(function(a,b){
    var ra = rank[a]===undefined ? 9999 : rank[a];
    var rb = rank[b]===undefined ? 9999 : rank[b];
    return ra - rb;
  });

  var blocks = seen.map(function(store){
    var lines = byStore[store].map(function(e){
      var h = '<div style="padding:6px 0 0;">' +
        '<div style="font-size:12px;color:#374151;">' +
        (e.postponed ? '<span style="color:#B45309;font-weight:700;">⏳ отложена'+(e.to ? ' → '+esc(reportDM(e.to)) : '')+' · </span>' : '') +
        '<b>'+esc(e.title)+'</b></div>';
      if (e.comment) h += '<div style="font-size:12px;color:#4B5563;margin-top:2px;">💬 '+esc(e.comment)+'</div>';
      h += reportAttachmentsHtml(e.photos, e.files);
      return h + '</div>';
    }).join('');
    return '<div style="padding:10px 12px;border-bottom:1px solid #E5E9F0;">' +
      '<div style="font-size:13px;">'+reportStoreLinkHtml(store, '#1E2761')+'</div>' + lines + '</div>';
  }).join('');

  return '<div style="margin-top:14px;">' +
    '<div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px;">💬 Коментари по обекти ('+entries.length+')</div>' +
    '<div style="background:#F9FAFC;border:1px solid #E5E9F0;border-radius:8px;overflow:hidden;">'+blocks+'</div>' +
    '</div>';
}

/* Седмичният не изброява коментарите - 187 реда за седмица 34 са
   неизползваеми в имейл. Остава числото и пътят до тях. */
function reportCommentsCountHtml(commentedList){
  var n = (commentedList || []).length;
  if (!n) return '';
  var txt = n === 1
    ? '1 отмятане с коментар или снимка през седмицата — виж го в портала.'
    : n + ' отмятания с коментар или снимка през седмицата — виж ги в портала.';
  return '<div style="margin-top:14px;padding:10px 14px;background:#F4F6FB;border-radius:8px;font-size:12px;color:#4B5563;">💬 '+txt+'</div>';
}

/* Двете подсекции на „Каса". Празни ли са и двете — връща празен низ и
   секцията изчезва изцяло от писмото, вместо да стои като празна кутия.
   Примитивите са същите като на останалите секции (reportStoreLinkHtml,
   esc), за да не се появи трети стил в едно и също писмо. */
function reportKasaSectionHtml(kasa){
  if (!kasa) return '';
  var ret = kasa.returned || [];
  var backlog = kasa.returnedBacklog || [];
  var over = kasa.overThreshold || [];
  if (!ret.length && !backlog.length && !over.length) return '';

  var money = function(v){ return (v > 0 ? '+' : '') + v.toFixed(2) + ' €'; };
  var ageLabel = function(d){
    if (d === null || d === undefined) return '';
    if (d <= 0) return 'днес';
    if (d === 1) return 'от вчера';
    return 'от ' + d + ' дни';
  };
  var out = '';

  if (ret.length) {
    var rows = ret.map(function(x){
      var age = ageLabel(x.days);
      return '<div style="padding:8px 10px;border-bottom:1px solid #FDE68A;">' +
        '<div style="font-size:13px;font-weight:700;color:#78350f;">' +
        reportStoreLinkHtml(x.store, '#78350f') +
        '<span style="font-weight:500;color:#92400e;"> — '+esc(x.type)+(x.date ? ' · '+esc(x.date) : '')+'</span>' +
        (age ? '<span style="font-weight:500;color:#b45309;"> ('+esc(age)+')</span>' : '') +
        '</div>' +
        (x.return_reason ? '<div style="font-size:12px;color:#92400e;margin-top:2px;">💬 '+esc(x.return_reason)+'</div>' : '') +
        '</div>';
    }).join('');
    out += '<div style="margin-top:14px;">' +
      '<div style="font-size:11px;font-weight:700;color:#b45309;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px;">🧾 Върнати от счетоводството ('+ret.length+')</div>' +
      '<div style="background:#FFFBEB;border:1px solid #FDE68A;border-radius:8px;overflow:hidden;">'+rows+'</div>' +
      '</div>';
  }

  /* Старият дълг — компактно, по ред на обект, без razlika и причина. */
  if (backlog.length) {
    /* Без върнати през деня блокът нямаше над себе си никакво заглавие и се
       четеше като продължение на задачите — тогава картата носи „🧾 Каса". */
    if (!ret.length) {
      out += '<div style="margin-top:14px;font-size:11px;font-weight:700;color:#b45309;text-transform:uppercase;letter-spacing:.4px;">🧾 Каса</div>';
    }
    var rows3 = backlog.map(function(x){
      return '<div style="padding:5px 10px;border-bottom:1px solid #E5E7EB;font-size:12px;color:#4B5563;">' +
        reportStoreLinkHtml(x.store, '#374151') +
        ' — '+esc(String(x.count))+(x.oldestDate ? ', най-старият от '+esc(reportDM(x.oldestDate)) : '') +
        '</div>';
    }).join('');
    out += '<div style="margin-top:10px;">' +
      '<div style="font-size:11px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.4px;margin-bottom:2px;">Непоправени от по-рано</div>' +
      '<div style="font-size:11px;color:#94a3b8;margin-bottom:6px;">Касови отчети, върнати от счетоводството за корекция и още неподадени отново от обекта</div>' +
      '<div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:8px;overflow:hidden;">'+rows3+'</div>' +
      '</div>';
  }

  if (over.length) {
    var rows2 = over.map(function(x){
      return '<div style="padding:8px 10px;border-bottom:1px solid #FECACA;">' +
        '<div style="font-size:13px;font-weight:700;color:#7f1d1d;">' +
        reportStoreLinkHtml(x.store, '#7f1d1d') +
        '<span style="font-weight:500;color:#b91c1c;"> — '+esc(x.type)+'</span>' +
        '<span style="float:right;font-weight:700;color:#C0392B;">'+esc(money(x.razlika))+'</span>' +
        '</div>' +
        '</div>';
    }).join('');
    out += '<div style="margin-top:14px;">' +
      '<div style="font-size:11px;font-weight:700;color:#b91c1c;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px;">⚠️ Разминаване над '+esc(String(kasa.threshold))+' € ('+over.length+')</div>' +
      '<div style="background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;overflow:hidden;">'+rows2+'</div>' +
      '</div>';
  }

  return out;
}

function buildDailyReportHtml(data){
  var body = '<table role="presentation" style="width:100%;border-collapse:separate;border-spacing:6px;margin-bottom:6px;"><tr>' +
    reportStatCell(data.overallPct+'%','изпълнение за деня', data.overallPct===100?'#2F9E5C':data.overallPct>=50?'#1E2761':'#C0392B') +
    reportStatCell(data.totalDone+'/'+data.totalAll,'изпълнени задачи','#1E2761') +
    reportStatCell(String(data.laggards),'обекта под 50%', data.laggards>0?'#C0392B':'#2F9E5C') +
    reportStatCell(String(data.storeCount),'обекта общо','#1E2761') +
    '</tr></table>';
  body += reportTrendHtml(data.overallPct, data.trendYesterday, 'спрямо предходния ден');
  body += reportScopeNoticeHtml(data.reportDate);
  /* Решетката поглъща стария списък от 18 реда „X от Y задачи" - той
     повтаряше числата, без да казва кои задачи липсват. Отпадат и кутиите
     ТОП 3 / ИЗИСКВАТ ВНИМАНИЕ: те преповтаряха краищата на списък, който и
     без това беше подреден изоставащите отгоре. През един ден класация
     няма самостоятелна стойност - остава само в седмичния.
     Отложените задачи вече са вътре в „Коментари по обекти", отбелязани
     като отложени, вместо в собствена секция. */
  body += reportGridHtml(data);
  body += reportByTaskHtml(data, false);
  body += reportKasaSectionHtml(data.kasa);
  body += reportCommentsByStoreHtml(data);
  body += reportNotApplicableSectionHtml(data.notApplicableList, data.naStreaks);
  body += reportNoDueNoticeHtml(data.noDueCount, false);
  /* Датата идва от ДАННИТЕ, не от часовника: писмото се пише в 8:00 на
     следващия ден и трябва да носи датата на деня, който описва. Fallback-ът
     към часовника пази само ръчно повикване със стар обект без reportDate. */
  var reportD = data.reportDate ? new Date(data.reportDate+'T00:00:00') : new Date();
  var dateStr = reportD.toLocaleDateString('bg-BG', { weekday:'long', year:'numeric', month:'long', day:'numeric' });
  return reportEmailShell('📋 Дневен репорт — Задачи', dateStr, body,
    'Автоматичен репорт · ТеМАХ Портал');
}

/* done (по избор) се вика на ВСЕКИ изход — по него „Тест до мен" в
   Администрация → Известия отключва бутона (adminReportTestClick в admin.js).
   Същото и в останалите три send*ReportTest. */
function sendDailyReportTest(toEmail, done){
  var fin = typeof done === 'function' ? done : function(){};
  if (!toEmail) { toast('Въведи имейл','#dc2626'); fin(); return; }
  toast('⏳ Подготвям дневния репорт...');
  collectDailyReportData(function(data){
    if (!data) { toast('Грешка при събиране на данните','#dc2626'); fin(); return; }
    try {
      var html = buildDailyReportHtml(data);
      sendEmail(toEmail, reportDailySubject(data.reportDate) + ' (тест)', html).then(function(res){
        if (res.ok) toast('✅ Дневен репорт изпратен на ' + toEmail);
        else toast('❌ ' + res.status + ': ' + ((res.data && (res.data.message||res.data.error)) || 'грешка'), '#dc2626');
        fin();
      });
    } catch (e) { fin(); throw e; }
  });
}

/* ═══════ СЕДМИЧЕН РЕПОРТ ═══════════════════════════════════ */

/* ── Коя седмица обобщава седмичният отчет ──
   ПРИКЛЮЧИЛАТА, не текущата. Преди тук се взимаше просто последният
   публикуван бюлетин (order=created_at.desc&limit=1), а той се публикува
   ПРЕДВАРИТЕЛНО за идващата седмица. Следствие: всяко явяване имаше дата в
   бъдещето, reportItemMatchesComp не намираше нито едно съвпадение и всеки
   понеделнишки отчет излизаше 9-11% - не защото обектите не работят, а
   защото седмицата тъкмо започва. При пускане в петък същият дефект дава
   чисто 0%.
   От 13.09.2026 отчетът излиза в неделя 21:00 и обобщава ТЕКУЩАТА седмица,
   която тогава вече е приключила: в неделя 13.09 покрива 07-13.09. */

/* Понеделникът на СОБСТВЕНАТА седмица на подадената дата.
   Дневният отчет пита точно това: „от коя седмица е денят, който описвам" -
   за да вземе бюлетина на ТАЗИ седмица, а не последния публикуван. */
function reportMondayOfWeek(d){
  var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - reportWeekdayIdx(x));
  return x;
}
/* Понеделникът на ПРЕДХОДНАТА седмица спрямо подадената дата. Ползва я само
   личният седмичен (collectWeeklyRoutingData) - send-routed-report още
   излиза в понеделник сутрин и обобщава приключилата седмица. */
function reportPrevWeekMonday(now){
  var d = reportMondayOfWeek(now);
  d.setDate(d.getDate() - 7);
  return d;
}
/* Понеделникът на седмицата, която обобщава общият седмичен отчет - тази, в
   която е now. Кронът го пуска в неделя 21:00, когато седмицата е приключила. */
function reportTargetWeekMonday(now){
  return reportMondayOfWeek(now);
}
/* Номерът на седмицата за даден понеделник. Търси се през СЪЩАТА weekDays(),
   която после разгъва бюлетина на дати - иначе двете броения могат да се
   разминат в началото на годината.
   Редът на годините НЕ е произволен: по-късната се пробва ПЪРВА. Един и същи
   понеделник може да съвпадне с два номера - 29.12.2025 е и „седмица 53 на
   2025" (преливане на формулата), и седмица 1 на 2026. Бюлетините се номерират
   по второто, затова печели по-късната година. */
function reportWeekOfMonday(monday){
  var target = toLocalISO(monday);
  var yr = monday.getFullYear();
  var years = [yr + 1, yr, yr - 1];
  for (var i = 0; i < years.length; i++) {
    for (var w = 1; w <= 53; w++) {
      if (toLocalISO(weekDays(w, years[i])[0]) === target) return { week: w, year: years[i] };
    }
  }
  return null;
}
/* Бюлетинът за отчетната седмица. Точно съвпадение, ако го има; иначе
   най-новият публикуван, който НЕ е след нея - никога бюлетин за бъдеща
   седмица, защото точно това чупеше отчета. */
function reportPickWeeklyBulletin(list, target){
  if (!target || !Array.isArray(list)) return null;
  var exact = list.find(function(b){
    return b.year === target.year && b.week_number === target.week;
  });
  if (exact) return exact;
  return list.find(function(b){
    return b.year < target.year || (b.year === target.year && b.week_number <= target.week);
  }) || null;
}

/* За разлика от дневния, седмичният взима ВСИЧКИ задачи на бюлетина за
   приключилата седмица (не само днешните) + всички постоянни задачи, които
   имат ден ИЛИ час зададен (т.е. не са от "без срок" групата). */
function collectWeeklyReportData(cb, scope){
  var target = reportWeekOfMonday(reportTargetWeekMonday(new Date()));
  Promise.all([
    /* Списък, не limit=1 - изборът на правилната седмица става по-долу. */
    sbGet('bulletins','status=eq.published&order=year.desc,week_number.desc&limit=20'),
    /* ВСИЧКИ задачи + периодите: отчетът е за ПРИКЛЮЧИЛАТА седмица, а active
       описва текущата. Виж recurringTasksForWeek() в shared.js. */
    sbGet('recurring_tasks','order=sort_order.asc'),
    sbGet('recurring_task_periods','select=recurring_task_id,from_monday,to_monday'),
    /* Съдържанието за седмицата на отчета (recurring_task_versions). */
    loadRecurringVersions()
  ]).then(function(results){
    var bul = reportPickWeeklyBulletin(results[0], target);
    var wkMonday = bul ? toLocalISO(weekDays(bul.week_number, bul.year)[0]) : null;
    /* Задачите „Само за информация" отпадат ТУК, на входа: те нямат
       task_completions и влизат и в числителя, и в знаменателя като вечно
       неизпълнени. Един филтър вместо условие във всяко броене надолу —
       виж taskIsNotice(). */
    var recVersions = Array.isArray(results[3]) ? results[3] : [];
    var allRecurring = recurringTasksForWeek(results[1], results[2], wkMonday, recVersions).filter(function(t){ return !taskIsNotice(t); });
    var recurringScheduled = allRecurring.filter(function(t){
      return (t.due_weekday!==null && t.due_weekday!==undefined) || !!t.due_time;
    });
    var noDueCount = allRecurring.length - recurringScheduled.length;

    /* Задачите на бюлетина + многоседмичните, видими в отчетната седмица.
       Тези със срок В нея се броят нормално; тези със срок по-нататък
       излизат в отделния списък „в срок“ (reportSpanPendingHtml). */
    var wkSpanRange = bul ? weekDays(bul.week_number, bul.year).map(toLocalISO) : null;
    var bulTasksPromise = Promise.all([
      bul ? sbGet('bulletin_tasks','bulletin_id=eq.'+bul.id) : Promise.resolve([]),
      wkSpanRange ? loadSpanningTasks(wkSpanRange[0], wkSpanRange[6], false, toLocalISO(new Date())) : Promise.resolve([])
    ]).then(function(tt){ return mergeSpanningTasks(Array.isArray(tt[0])?tt[0]:[], tt[1]); });
    /* Изключванията за СЕДМИЦАТА НА БЮЛЕТИНА — от нея се строят и датите
       на явяванията долу, тоест ключът е същата седмица, която се брои. */
    var skipsPromise = bul ? sbGet('recurring_task_skips','year=eq.'+bul.year+'&week_number=eq.'+bul.week_number+'&select=recurring_task_id,store_name') : Promise.resolve([]);
    /* Пренесените В ОТЧЕТНАТА СЕДМИЦА (task_completions.postponed_to).
       Отделна заявка по другата колона: редът им носи в completion_date ден
       от ДРУГА седмица и заявките по-долу (по completion_date) не го виждат
       — тоест явяването изчезва и от двете седмици. Обхватът е седмицата на
       бюлетина, същият, който строи явяванията. */
    var wkRange = bul ? weekDays(bul.week_number, bul.year).map(toLocalISO) : null;
    var carriedPromise = wkRange
      ? sbGet('task_completions','postponed_to=gte.'+wkRange[0]+'&postponed_to=lte.'+wkRange[6])
      : Promise.resolve([]);

    Promise.all([bulTasksPromise, skipsPromise, carriedPromise]).then(function(pre){
      var tasksRaw = pre[0];
      var recSkips = Array.isArray(pre[1]) ? pre[1] : [];
      var carriedRaw = (Array.isArray(pre[2]) ? pre[2] : []).filter(function(c){ return !!c.postponed_to; });
      /* „Без срок" също без изключените за всички — иначе дневният (който ги
         маха на входа) и седмичният дават различно число за същата седмица. */
      noDueCount = allRecurring.filter(function(t){ return recurringScheduled.indexOf(t) < 0 && !recurringIsSkipped(t.id, null, recSkips); }).length;
      var allBulTasks = (Array.isArray(tasksRaw) ? tasksRaw : []).filter(function(t){ return !taskIsNotice(t); });

      /* Датите на отчетната седмица - нужни са и при СТРОЕНЕТО на явяванията
         (по-долу), не само за прозореца на заявката. */
      var wkDates = bul ? weekDays(bul.week_number, bul.year).map(toLocalISO) : null;

      /* Многоседмичните, чийто срок е СЛЕД отчетната седмица, излизат от
         явяванията: те са „в срок“, не неизпълнени. Броят се в седмицата на
         срока, веднъж — виж taskCountsInWeek() в shared.js. */
      /* Задача, която още не е в сила („В сила от" в бъдещето), не влиза нито в
         явяванията, нито в списъка „в срок": обектите не я виждат, значи
         офисът не бива да чете „0/18 изпълнили" за нея. В седмицата на
         ПОСТАВЯНЕ тя идва по bulletin_id, където гейтът на
         loadSpanningTasks() не важи — затова се маха тук. */
      var spanToday = toLocalISO(new Date());
      allBulTasks = allBulTasks.filter(function(t){ return taskInForce(t, spanToday); });
      var spanPending = allBulTasks.filter(function(t){ return !taskCountsInWeek(t, wkDates||[]); });
      allBulTasks = allBulTasks.filter(function(t){ return taskCountsInWeek(t, wkDates||[]); });

      var items = [];
      /* Многодневна задача (Пон+Ср) се разгъва на ОТДЕЛЕН елемент за всеки
         ден - реално отразява обема работа (2 отделни отмятания = 2 единици
         в седмичната статистика, не 1). За еднодневна задача .date просто
         съвпада с единствения ѝ due_date - работи еднакво с новата
         completion_date логика навсякъде другаде. */
      allBulTasks.forEach(function(t){
        var dates = taskDueDates(t);
        /* ПРОЗОРЕЦ: ЕДИН елемент за седмицата с ДИАПАЗОН вместо дата — точно
           както прозоречната постоянна задача по-долу. Разгъването по дни тук
           беше причината С39 „Излагане палето зони" да излезе 1/4: четири
           елемента в знаменателя, а свършената веднъж работа затваря само
           своя ден. Сега задачата е една единица и отмятане от кой да е ден
           от прозореца я затваря (reportItemMatchesComp). */
        if (taskIsWindow(t)) {
          var win = taskWindowDates(t);
          items.push({ id:t.id, kind:'regular', title:t.title, target_stores:t.target_stores||null,
                       dateFrom: win[0], dateTo: win[win.length-1] });
          return;
        }
        if (dates.length > 1) {
          dates.forEach(function(d){
            var dLabel = new Date(d+'T00:00:00').toLocaleDateString('bg-BG',{day:'numeric',month:'numeric'});
            items.push({ id:t.id, kind:'regular', title:t.title+' ('+dLabel+')', baseTitle:t.title, target_stores:t.target_stores||null, date:d });
          });
        } else {
          /* 30 от 43 задачи в бюлетините НЯМАТ собствен срок - те важат за
             седмицата като цяло, не за конкретен ден. Такова явяване получава
             ДИАПАЗОН вместо дата: изпълнено е, ако има отмятане някъде в
             седмицата. Преди тук оставаше само date:null и
             reportItemMatchesComp приемаше кое да е отмятане на задачата,
             включително от други седмици. */
          var d0 = dates[0] || null;
          var reg = { id:t.id, kind:'regular', title:t.title, target_stores:t.target_stores||null, date: d0 };
          if (!d0 && wkDates) { reg.dateFrom = wkDates[0]; reg.dateTo = wkDates[6]; }
          items.push(reg);
        }
      });
      /* Постоянна задача се разгъва на ОТДЕЛЕН елемент за всяко свое явяване
         през седмицата, с конкретна дата - точно както многодневните
         обикновени задачи по-горе и както седмичният календар в bulletin.js
         (recurringForDay, ~708), където всеки дължим ден получава СОБСТВЕН
         чекбокс с data-cdate. Затова .date се попълва и при едно явяване:
         иначе reportItemMatchesComp() приема кой да е completion и задача,
         отметната някога, се брои за изпълнена завинаги - и следващата
         седмица. Без публикуван бюлетин няма от коя седмица да смятаме дати,
         затова тогава елементът остава без .date (старото поведение), за да
         не изчезне от репорта. */
      var recWithOcc = [];
      recurringScheduled.forEach(function(t){
        var occDates = bul ? reportRecurringWeekDates(t, bul.week_number, bul.year) : [];
        /* НЯМА явяване тази седмица - задачата изобщо не влиза в набора.
           Преди тук се добавяше елемент с date:null, който едновременно
           надуваше знаменателя (задача, която не е дължима) и през
           reportItemMatchesComp приемаше кое да е отмятане на същата задача.
           Оттам идваха „изпълнените" в стария snapshot. */
        if (!occDates.length) return;
        /* Изключена за седмицата ЗА ВСИЧКИ — не е дължима, не влиза в
           набора. За отделни обекти — skip_stores на всеки елемент. */
        if (recurringIsSkipped(t.id, null, recSkips)) return;
        var skipSt = recurringSkipStores(t.id, recSkips);
        recWithOcc.push(t.id);
        /* Прозорец: ЕДИН елемент за седмицата, с ДИАПАЗОН вместо дата.
           reportItemMatchesComp() вече брои отмятане вътре в dateFrom..dateTo
           (същият механизъм като задачите от бюлетина без собствен срок),
           затова тук НЕ се разгъва на под-елементи по ден: иначе задача
           "до сряда" влиза три пъти в знаменателя, а свършена в понеделник
           излиза изпълнена само за понеделник. */
        if (recurringIsWindow(t)) {
          items.push({ id:t.id, kind:'recurring', title:t.title, target_stores:t.target_stores||null,
                       dateFrom: occDates[0], dateTo: occDates[occDates.length-1], skip_stores:skipSt });
          return;
        }
        if (occDates.length > 1) {
          occDates.forEach(function(d){
            var dLabel = new Date(d+'T00:00:00').toLocaleDateString('bg-BG',{day:'numeric',month:'numeric'});
            items.push({ id:t.id, kind:'recurring', title:t.title+' ('+dLabel+')', baseTitle:t.title, target_stores:t.target_stores||null, date:d, skip_stores:skipSt });
          });
        } else {
          items.push({ id:t.id, kind:'recurring', title:t.title, target_stores:t.target_stores||null, date: occDates[0], skip_stores:skipSt });
        }
      });

      /* Задачите зад пренесените редове, които ги няма в набора на тази
         седмица — обикновена от по-стар бюлетин, постоянна, спряна оттогава.
         Без тях пренесеното явяване остава без заглавие и се пропуска. */
      var carryNeedReg = [], carryNeedRec = [];
      carriedRaw.forEach(function(c){
        if (c.task_id && !allBulTasks.some(function(t){ return String(t.id)===String(c.task_id); })
            && carryNeedReg.indexOf(c.task_id)<0) carryNeedReg.push(c.task_id);
        if (c.recurring_task_id && !allRecurring.some(function(t){ return String(t.id)===String(c.recurring_task_id); })
            && carryNeedRec.indexOf(c.recurring_task_id)<0) carryNeedRec.push(c.recurring_task_id);
      });

      var regIds = allBulTasks.map(function(t){ return t.id; });
      /* Само задачите, които РЕАЛНО имат явяване тази седмица - няма смисъл
         да се теглят отмятания за задачи, които не са в набора. */
      var recIds = recWithOcc;

      /* Прозорец и на самата ЗАЯВКА, не само в JS. Без него за 10-те
         постоянни задачи се теглеше всяко отмятане, правено някога - и като
         трафик, и като материал за списъците, които после ги изброяваха
         всичките под заглавие за една седмица.
         Отмятанията с completion_date=NULL отпадат нарочно: те не могат да
         бъдат отнесени към коя да е седмица (184 такива в базата, всичките
         отпреди полето да се пълни).
         wkDates е сметнато по-горе - ползва се и при строенето на явяванията. */
      var dateQ = wkDates
        ? '&completion_date=gte.' + wkDates[0] + '&completion_date=lte.' + wkDates[6]
        : '';
      /* Три седмици назад от понеделника на отчета — за маркера „N поредни
         седмици" при постоянните задачи. Нарочно БЕЗ нова споделена функция:
         всяка такава трябва да се копира и в едж файла и да влезе в гейта, а
         за едно изваждане на дни не си струва. */
      var naHistFrom = (function(){
        var d = new Date(String(wkMonday).slice(0,10)+'T00:00:00');
        d.setDate(d.getDate()-21);
        return toLocalISO(d);
      })();

      Promise.all([
        regIds.length ? sbGet('task_completions','task_id=in.('+regIds.join(',')+')'+dateQ) : Promise.resolve([]),
        recIds.length ? sbGet('task_completions','recurring_task_id=in.('+recIds.join(',')+')'+dateQ) : Promise.resolve([]),
        sbGet('users','select=store_name&order=store_name'),
        carryNeedReg.length ? sbGet('bulletin_tasks','id=in.('+carryNeedReg.join(',')+')') : Promise.resolve([]),
        carryNeedRec.length ? sbGet('recurring_tasks','id=in.('+carryNeedRec.join(',')+')') : Promise.resolve([]),
        /* Отмятанията на „в срок“ задачите — completion_date им е СРОКЪТ,
           тоест извън dateQ на отчетната седмица и горните заявки не ги
           виждат. НАКРАЯ на списъка, за да не мести индексите. */
        spanPending.length ? sbGet('task_completions','task_id=in.('+spanPending.map(function(t){return t.id;}).join(',')+')&status=eq.done') : Promise.resolve([]),
        /* „Не се отнася" за ПОСТОЯННИТЕ задачи през последните четири седмици
           — само за маркера „N поредни седмици". Еднократната задача не се
           повтаря, тоест поредни седмици при нея няма смисъл. Прозорецът е
           четири седмици, защото маркерът пали на три: повече история не
           променя нищо, а всяка допълнителна седмица е излишни редове. */
        recIds.length ? sbGet('task_completions','recurring_task_id=in.('+recIds.join(',')+')&status=eq.not_applicable&completion_date=gte.'+naHistFrom+'&completion_date=lte.'+wkDates[6]).catch(function(){return [];}) : Promise.resolve([])
      ]).then(function(r2){
        var regComps = Array.isArray(r2[0]) ? r2[0] : [];
        var recComps = Array.isArray(r2[1]) ? r2[1] : [];
        var users = Array.isArray(r2[2]) ? r2[2] : [];
        var spanComps = Array.isArray(r2[5]) ? r2[5] : [];
        var naHistory = Array.isArray(r2[6]) ? r2[6] : [];
        var carryPool = allBulTasks.concat(Array.isArray(r2[3]) ? r2[3] : []);
        /* Пренесените — със съдържанието за седмицата на отчета. */
        var carryRecPool = allRecurring.concat(recurringApplyVersions(Array.isArray(r2[4]) ? r2[4] : [], recVersions, wkMonday));
        var seen = {};
        var stores = users.filter(function(u){
          if (!isReportableStore(u.store_name) || seen[u.store_name]) return false;
          seen[u.store_name] = 1; return true;
        }).map(function(u){ return u.store_name; });

        /* Обхватът СРЯЗВА изведения списък, а не го замества — иначе склад
           или несъществуващ обект в assigned_stores би вкарал ред, какъвто
           пълният отчет никога не показва. Същото както в дневния. */
        if (scope && scope.length) {
          stores = stores.filter(function(s){ return scope.indexOf(s) >= 0; });
        }

        /* completion_date ЗАДЪЛЖИТЕЛНО минава нататък - reportItemMatchesComp()
           сравнява точно него срещу .date на елемента. Без него всеки елемент
           с дата (а тук вече всички имат) не намираше нито един completion и
           се броеше за неизпълнен, колкото и отмятания да има. */
        var comps = [];
        var compSeen = {};
        var pushComp = function(c, kind, id){
          /* Двете групи заявки (по completion_date и по postponed_to) се
             ЗАСТЪПВАТ при отлагане вътре в седмицата — един и същи ред идва
             по двата пътя и без обединяване по id би се броил двойно в
             списъците „Отложени"/„Коментари". */
          if (c.id) { if (compSeen[c.id]) return; compSeen[c.id] = 1; }
          comps.push({ item_id:id, kind:kind, store_name:c.store_name, status:c.status,
                       comment:c.comment, photos:c.photos, files:c.files,
                       completion_date:c.completion_date||null, postponed_to:c.postponed_to||null });
        };
        regComps.forEach(function(c){ pushComp(c, 'regular', c.task_id); });
        recComps.forEach(function(c){ pushComp(c, 'recurring', c.recurring_task_id); });
        /* ПРЕНЕСЕНИТЕ В СЕДМИЦАТА: редът + собствено явяване за обекта, който
           е отложил. Задачата и без това дължима на новия ден → няма втора
           колона (решение 5), но редът пак влиза, за да затвори собственото
           явяване. */
        carriedRaw.forEach(function(c){
          pushComp(c, c.recurring_task_id ? 'recurring' : 'regular', c.recurring_task_id || c.task_id);
        });
        items = items.concat(reportCarriedItems(
          carriedRaw.map(function(c){
            return { item_id: c.recurring_task_id || c.task_id, kind: c.recurring_task_id ? 'recurring' : 'regular',
                     store_name: c.store_name, completion_date: c.completion_date||null, postponed_to: c.postponed_to||null };
          }), items,
          function(kind, id){
            var pool = kind==='recurring' ? carryRecPool : carryPool;
            return pool.find(function(t){ return String(t.id)===String(id); }) || null;
          }));

        var summary = reportBuildSummary(items, comps, stores, noDueCount);
        /* Напредъкът по „в срок“ задачите: знаменателят е само обектите В
           ОБХВАТ (target_stores), същото правило като в решетката. */
        summary.spanPending = spanPending.map(function(t){
          var due = taskSpanDue(t);
          var inScope = stores.filter(function(st){ return !t.target_stores || !t.target_stores.length || t.target_stores.indexOf(st) >= 0; });
          return {
            title: t.title, due: due, dueWeek: reportSpanDueWeekLabel(due),
            done: inScope.filter(function(st){
              return spanComps.some(function(c){ return String(c.task_id)===String(t.id) && c.store_name===st && (c.completion_date||null)===due; });
            }).length,
            total: inScope.length
          };
        });
        /* „N поредни седмици" — само за ПОСТОЯННИТЕ задачи: еднократната не
           се повтаря и поредни седмици при нея няма смисъл. Броят се НАЗАД от
           отчетната седмица и ПРЕКЪСВА при първата седмица без заявка: три
           заявки в седмици 37, 39 и 40 не са „три поредни".
           Ключът е обект|вид|id — същият, който чете
           reportNotApplicableSectionHtml. */
        summary.naStreaks = (function(){
          var mondayOf = function(iso){
            var d = new Date(String(iso).slice(0,10)+'T00:00:00');
            d.setDate(d.getDate() - ((d.getDay()+6)%7));
            return toLocalISO(d);
          };
          var byKey = {};
          naHistory.forEach(function(c){
            /* Пак статусът ИЗРИЧНО: иначе всяко отмятане на задачата би минало
               за „заявка в тази седмица" и маркерът „N поредни" би лъгал. */
            if(c.status!=='not_applicable') return;
            if(!c.completion_date) return;
            var k = c.store_name+'|recurring|'+c.recurring_task_id;
            (byKey[k] = byKey[k] || {})[mondayOf(c.completion_date)] = 1;
          });
          var out = {};
          Object.keys(byKey).forEach(function(k){
            var weeks = byKey[k], n = 0, cur = wkMonday;
            while(weeks[cur]){
              n++;
              var d = new Date(cur+'T00:00:00'); d.setDate(d.getDate()-7); cur = toLocalISO(d);
            }
            if(n) out[k] = n;
          });
          return out;
        })();
        summary.weekLabel = bul ? ('Седмица ' + bul.week_number + ' · ' + bul.year) : 'Няма публикуван бюлетин';
        summary.scoped = !!(scope && scope.length);
        summary.weekDates = wkDates; /* същите дати, които стесняват задачите - в шапката */
        var finish = function(){
          /* ЕДИН прозорец за целия имейл: същите wkDates, които стесняват
             задачите и заявките за task_completions по-горе, стесняват и
             кросмодулните броячи. Без бюлетин wkDates е null и секцията
             пада обратно на подвижни 7 дни - тогава и шапката пише
             "Няма публикуван бюлетин", тоест няма с какво да се разминат. */
          collectCrossModuleWeeklySummary(function(cross){
            summary.cross = cross; /* null при грешка - секцията просто не се показва, не гърми */
            /* Чек лист (контролинг) за ПРЕДХОДНАТА на отчетната седмица (M =
               clPrev, от v59 / 26.10.2026) — нея контролингът вече е прегледал и
               изпратил в понеделник, и за нея е и блокът със становищата. До v58
               таблицата беше за отчетната седмица — снимка от средата ѝ, само
               portal_value (Теодор, 26.10). Само тук, в
               седмичния колектор. Таб „Днес" вика кросмодулния колектор направо и
               секцията не се смята. Грешка → без секция, писмото тръгва. */
            if (!cross || !target) { cb(summary); return; }
            /* Етап 3Б: становищата и поредиците са за ПРЕДХОДНАТА на отчетната
               седмица (M) — нейният срок (петък 18:00) изтича в отчетната.
               История: M и 7-те преди нея, на страници (над 1000 реда).
               Провал на някоя от двете → без блока, писмото тръгва. */
            var clPrev = reportChecklistPrevIsoWeek(target.year, target.week);
            var clWeeks = [clPrev], clW = clPrev;
            for (var cli = 0; cli < 7; cli++) { clW = reportChecklistPrevIsoWeek(clW.year, clW.week); clWeeks.push(clW); }
            var clOr = 'or=(' + clWeeks.map(function(w){ return 'and(year.eq.' + w.year + ',week_number.eq.' + w.week + ')'; }).join(',') + ')';
            Promise.all([
              sbGet('weekly_checklist_metrics','active=eq.true&order=sort_order&select=key,label,value_type,sort_order,active'),
              sbGet('weekly_checklist','year=eq.'+clPrev.year+'&week_number=eq.'+clPrev.week+'&select=year,week_number,store_name,metric_key,portal_value,control_value,control_num,comment,updated_at'),
              reportGetAll('weekly_checklist', clOr + '&select=id,year,week_number,store_name,metric_key,portal_value,control_value,control_num&order=id'),
              sbGetOk('weekly_checklist_responses','year=eq.'+clPrev.year+'&week_number=eq.'+clPrev.week+'&select=year,week_number,store_name,metric_key,text,created_at,updated_at'),
              /* v58: изпратена ли е M до обектите — без изпращане обектът не
                 вижда „Становище" (етап 3А), тоест становища не се искат. */
              sbGetOk('weekly_checklist_sends','year=eq.'+clPrev.year+'&week_number=eq.'+clPrev.week+'&select=version&limit=1')
            ]).then(function(cl){
              var clMetrics = (Array.isArray(cl[0]) ? cl[0] : []).filter(function(m){ return m && m.active === true; });
              clMetrics.sort(function(a,b){ return (a.sort_order || 0) - (b.sort_order || 0); });
              var clRows = (Array.isArray(cl[1]) ? cl[1] : []).filter(function(x){
                return x && Number(x.year) === clPrev.year && Number(x.week_number) === clPrev.week &&
                       stores.indexOf(x.store_name) >= 0;
              });
              var clLast = null;
              clRows.forEach(function(x){
                var t = x.updated_at ? new Date(x.updated_at).getTime() : NaN;
                if (!isNaN(t) && (clLast === null || t > clLast)) clLast = t;
              });
              cross.checklist = { year: clPrev.year, week: clPrev.week, metrics: clMetrics,
                                  stores: stores.slice(), rows: clRows,
                                  updatedAt: clLast === null ? null : new Date(clLast).toISOString() };
              var clHist = cl[2], clResp = cl[3], clSent = cl[4];
              if (Array.isArray(clHist) && !clHist.partial && clResp && clResp.ok && clSent && clSent.ok) {
                var clKeys = {};
                clWeeks.forEach(function(w){ clKeys[w.year + '|' + w.week] = 1; });
                var clIn = function(x, w){ return Number(x.year) === w.year && Number(x.week_number) === w.week; };
                var hist = clHist.filter(function(x){
                  return x && clKeys[Number(x.year) + '|' + Number(x.week_number)] && stores.indexOf(x.store_name) >= 0;
                });
                cross.checklist.prev = { year: clPrev.year, week: clPrev.week,
                  sent: (clSent.rows || []).length > 0,
                  rows: hist.filter(function(x){ return clIn(x, clPrev); }),
                  history: hist,
                  responses: (clResp.rows || []).filter(function(x){ return x && clIn(x, clPrev) && stores.indexOf(x.store_name) >= 0; }) };
              }
              cb(summary);
            }).catch(function(){ cb(summary); });
          }, wkDates ? { from: wkDates[0], to: wkDates[6] } : null, scope);
        };
        /* Срязаният отчет НИТО пише, НИТО чете тенденция — същото решение
           като при дневния: report_snapshots има ЕДИН ред за (weekly,
           седмица) и личното писмо би презаписало тенденцията на цялата
           верига с числата на четири обекта. */
        if (summary.scoped) {
          summary.trendPrevWeek = null;
          finish();
        } else if (bul) {
          var thisKey = bul.year + '-W' + String(bul.week_number).padStart(2,'0');
          /* Опростено "предходна седмица" - не пресича година в edge-case
             седмица 1 (там просто няма да намери snapshot, деградира тихо
             до "без тенденция", не гърми). */
          var prevKey = bul.year + '-W' + String(bul.week_number-1).padStart(2,'0');
          reportSaveSnapshot('weekly', thisKey, summary.overallPct, summary.totalDone, summary.totalAll);
          reportFetchSnapshot('weekly', prevKey, function(snap){
            summary.trendPrevWeek = snap;
            finish();
          });
        } else {
          finish();
        }
      }).catch(function(){ cb(null); });
    }).catch(function(){ cb(null); });
  }).catch(function(){ cb(null); });
}

/* ═══════ КРОСМОДУЛНО ОБОБЩЕНИЕ ЗА СЕДМИЦАТА ═══════════════════
   Добавя към седмичния репорт "какво е свършено/не е" в останалите
   табове извън Бюлетин. Обхват (потвърден с потребителя):
   - Разлики: САМО ниво доклад (differences_reports.reviewed) - не и
     отделните артикули в stock_differences.
   - За връщане: текущо отворени (pending/taken) vs приключени (completed) -
     моментна снимка, не "тази седмица", защото приключването не носи
     собствена дата в схемата.
   - Каса Сторно: нови тази седмица + разбивка по статус.
   - Каса Равнение: колко обекта НЕ са потвърдили равнение тази седмица
     (draft) от общо подадените.
   - Стока на път: САМО "застояли" pending по-стари от 7 дни (изрично
     предпочетено пред "промяна тази седмица").
   - Палети: "без данни" + "остарели >7 дни" - огледално на
     palletsStaleness()/renderPalletsAdmin() логиката в pallets.js (7-дневен
     праг вече е установена конвенция в проекта, не нов избор).
   - Гаранции/Рекламации: НЕ участва - reference.js е статичен справочник,
     няма работен процес "свършено/несвършено" в схемата.
   cb(data|null) - при грешка cb(null), buildWeeklyReportHtml пропуска
   секцията мълчаливо (сравнено с "data.cross &&" преди рендиране). */

/* ── Прозорецът на кросмодулната секция ──
   Два различни повикващи, два законни прозореца:

   win = {from,to} (локални ISO дати, понеделник и неделя) - СЕДМИЧНИЯТ
     отчет. Той носи шапка "Седмица 34 · 2026" и всеки ред пише "нови за
     периода", затова числата под шапката трябва да са за СЪЩАТА календарна
     седмица. Досега тук минаваха подвижни 7 дни назад от момента на
     пускането: в едно и също писмо за седмица 33 процентът по обекти
     покриваше 17-23.08, а кросмодулните броячи - 14-21.08. Ръчно пуснат
     отчет в сряда мереше съвсем трети интервал.

   win = null - таб ДНЕС и дневният отчет. Там подвижните 7 дни са ВЕРНИЯТ
     прозорец: няма шапка с номер на седмица, а въпросът е "какво се е
     случило напоследък". Не се пипат.

   Горната граница е ИЗКЛЮЧВАЩА (< понеделник 00:00 на следващата седмица),
   за да влезе цялата неделя - `lte.` върху дата на timestamptz отрязва
   всичко след неделя 00:00:00. */
function reportCrossWindow(win){
  if (win && win.from && win.to) {
    var end = new Date(win.to + 'T00:00:00');
    end.setDate(end.getDate() + 1);
    return {
      fromISO: win.from, toISO: win.to,
      fromStamp: new Date(win.from + 'T00:00:00').toISOString(),
      toStamp: end.toISOString()
    };
  }
  var weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
  return {
    fromISO: toLocalISO(weekAgo), toISO: null,
    fromStamp: weekAgo.toISOString(), toStamp: null
  };
}

/* Всички редове на страници по 1000, в стабилен ред (поръчката е в query-то).
   PostgREST реже отговора на 1000 реда без грешка: stock_differences мина 1000
   на 08.10.2026 (1011), а отворените goods_transit са 1650 — част от редовете
   падаха тихо и числата в отчета излизаха по-малки. Копие в report.js и в
   send-scheduled-report — кодът им е заковат от report-edge-sync.
   Провалена страница (включително първата) НЕ се премълчава: връща се вече
   събраното, а масивът носи .partial = true. Колекторът го прехвърля в
   cross.partial и секцията показва червен ред „Непълни данни“. sbGetOk, не
   sbGet: sbGet връща [] и при грешка и не се различава от края на данните. */
function reportGetAll(t, q){
  var all = [];
  var page = function(off){
    return sbGetOk(t, q + '&limit=1000&offset=' + off).then(function(res){
      if(!res.ok){
        console.error('reportGetAll ' + t + ': страница ' + off + ' — ' + res.error);
        all.partial = true;
        return all;
      }
      all = all.concat(res.rows);
      return res.rows.length === 1000 ? page(off + 1000) : all;
    });
  };
  return page(0);
}

/* ─── Каса през kasa-api в отчетите (етап 1б-3, 23.11.2026) ─────────────
   R26 (collectDailyKasaSection) и R27 (collectCrossModuleWeeklySummary)
   четат касовите таблици през kq(старата функция, таблица, заявка). Двете
   функции са копие в send-scheduled-report (там kq няма — сървърът чете
   със service ключа); разликата е описана в ACCEPTED_DRIFT на
   tests/report-edge-sync.test.js и е САМО замяната sbGet(… → kq(sbGet, …
   плюс реда с reportKasaReader.

   ЕДНА заявка report_rows за целия колектор, а всяка заявка от колектора
   взима своята част. Старата функция (sbGet / reportGetAll) НЕ се вика — от
   етап 3г (02.12.2026) няма резервен път с публичния ключ; тя казва само дали
   празният масив при грешка да носи .partial. Грешка на kasa-api → червен
   toast и празен масив; на мястото на reportGetAll — с .partial, за да излезе
   червеният ред „Непълни данни“ в отчета, както при прекъснато четене.

   report_rows е за admin, accounting и controlling (решение 4); обхватът —
   admin / controlling: всички; accounting: assigned_stores или всички.
   Колекторът реже и по scope в JS, както досега. Друга роля → 403 от
   функцията → червен toast. */
/* Коя част от отговора на report_rows отговаря на старата заявка. Непозната
   заявка → грешка: нова заявка в колектора без съответствие тук трябва да
   се види в теста, не да мине тихо с празни данни. */
function reportKasaPart(kind, table, q){
  if (kind === 'daily_kasa') {
    if (table === 'kasa_zoborot' && /^status=eq\.returned&/.test(q)) return 'returned_zoborot';
    if (table === 'kasa_reports' && /^status=eq\.returned&/.test(q)) return 'returned_reports';
    if (table === 'kasa_reports' && /^date=in\./.test(q)) return 'fix_reports';
    if (table === 'kasa_reports' && /^date=eq\./.test(q)) return 'day_reports';
    if (table === 'kasa_zoborot' && /^date=eq\./.test(q)) return 'day_zoborot';
  }
  if (kind === 'cross_kasa') {
    if (table === 'kasa_storno' && /^created_at=gte\./.test(q)) return 'storno';
    if (table === 'kasa_zoborot' && /^date=gte\./.test(q)) return 'zoborot';
    if (table === 'kasa_storno' && /^storno_date=gte\./.test(q)) return 'storno_week';
  }
  return null;
}
function reportKasaReader(kind, params, scope){
  var p = null;
  return function(oldFn, table, q){
    return Promise.resolve().then(function(){
      var part = reportKasaPart(kind, table, q);
      if (!part) throw new Error('reportKasaReader: непозната заявка ' + table + '?' + q);
      if (!p) {
        var body = { kind: kind };
        for (var k in params) if (Object.prototype.hasOwnProperty.call(params, k)) body[k] = params[k];
        p = kasaApi('report_rows', body);
      }
      return p.then(function(d){
        return (d && Array.isArray(d[part])) ? d[part].slice() : [];
      }, function(e){
        if (!(e && e.kasaApi)) throw e;
        if (!e.toasted) { e.toasted = true; toast('Касовите данни за отчета не се заредиха: ' + e.message, '#dc2626'); }
        var empty = [];
        if (oldFn === reportGetAll) empty.partial = true;
        return empty;
      });
    });
  };
}

/* scope: масив с имена на обекти или null/празно = цялата верига.
   Дневният отчет НЕ рендира тази секция (buildCrossModuleSectionHtml се вика
   само от buildWeeklyReportHtml) — параметърът е тук, за да може срязаният
   отчет да я получи, когато потрябва, без числата да се смятат втори път на
   друго място. При липсващ обхват изходът е байт в байт същият като преди.

   store_name влезе в четирите select-а, които дотук взимаха само status/id:
   без него срязване по обект е физически невъзможно. Всичките шест таблици
   имат колоната (проверено в information_schema на 02.09.2026). */
function collectCrossModuleWeeklySummary(cb, win, scope){
  var W = reportCrossWindow(win);
  var hasScope = !!(scope && scope.length);
  var inScope = function(s){ return !hasScope || scope.indexOf(s) >= 0; };
  var upStamp = W.toStamp ? '&created_at=lt.' + W.toStamp : '';
  var upDate = W.toISO ? '&date=lte.' + W.toISO : '';
  var kq = reportKasaReader('cross_kasa', { from_stamp: W.fromStamp, to_stamp: W.toStamp, from_iso: W.fromISO, to_iso: W.toISO }, scope);

  /* "Застояли" и "остарели" НЕ следват прозореца - те са моментна снимка
     спрямо ДНЕС ("отворено от повече от 7 дни"), а не "случило се през
     седмицата". Затова се смятат отделно и остават подвижни и в двата
     режима. Същото важи за stock_returns и transport_pallets, които изобщо
     нямат филтър по дата.
     Прагът за стоката на път вече се прилага в JS върху doc_date, а не в
     заявката върху created_at - затова тук няма отметка на времето. */

  Promise.all([
    /* store_name и direction са нужни, за да се отдели сторната по грешен
       прием от другите две посоки и да се разбие по обект. Само reviewed
       не стигаше - разбивка по магазин беше физически невъзможна. */
    sbGet('differences_reports','created_at=gte.'+W.fromStamp+upStamp+'&select=store_name,direction,reviewed'),
    reportGetAll('stock_returns','select=store_name,status,supplier,created_at&order=id.asc'),
    kq(reportGetAll, 'kasa_storno','created_at=gte.'+W.fromStamp+upStamp+'&select=store_name,status&order=id.asc'),
    kq(sbGet, 'kasa_zoborot','date=gte.'+W.fromISO+upDate+'&select=store_name,status'),
    /* Отворените позиции, БЕЗ филтър по created_at - той е датата на SAP
       импорта, не възрастта на позицията (виж пресмятането по-долу). */
    reportGetAll('goods_transit','status=in.(pending,sent)&archived_at=is.null&select=store_name,supplier,doc_date,status,direction,remaining_qty,unit,material_name,reviewed_at,recon_at&order=id.asc'),
    sbGet('transport_pallets','order=report_date.desc&select=store_name,report_date'),
    sbGet('users','select=store_name&order=store_name'),
    /* Прагът за „застояла" — една заявка вътре в колектора. Функцията се
       вика по веднъж на получател, тоест прагът се чете по веднъж на
       писмо; за нещо, което тече веднъж седмично, това е по-евтино от
       трети аргумент, който трябва да мине през два файла и три
       извикващи. */
    sbGet('app_settings','key=eq.returns_stale_days&select=key,value&limit=1'),
    /* Закъсненията са текущо СЪСТОЯНИЕ, не събитие от седмицата: срокът е
       изтекъл и тече, докато заявката не се затвори. Затова нито една от
       двете няма прозорец по дата — само отсяване на статусите, които
       нямат срок. Филтърът се повтаря и в JS през reportIsLate(), защото
       той е този, който наистина решава. */
    sbGet('client_orders','status=not.in.(done,refused,postponed)&select=id,in_num,store_name,customer_name,fulfiller,delivery,status,co_eta,created_at,date'),
    sbGet('transport_orders','status=not.in.(done,refused,postponed)&select=id,store_name,from_store,customer_name,delivery,status,awaiting_stock'),
    /* Слот r[10] беше прагът storno_small_threshold за „Сторна под N €".
       Секцията вече не го чете (30.09.2026); слотът остава празен, за да не
       се местят индексите след него. Ключът в app_settings НЕ е изтрит. */
    Promise.resolve([]),
    /* „Сторна с по-малка нова сума" — ОТДЕЛНА заявка по storno_date за
       седмицата, не по created_at: бележка, въведена седмици по-късно, пак
       принадлежи на седмицата на сторното. Подвижен прозорец (таб „Днес")
       няма седмица. */
    W.toISO
      ? kq(reportGetAll, 'kasa_storno','storno_date=gte.'+W.fromISO+'&storno_date=lte.'+W.toISO+'&select=store_name,storno_date,returned_sum,new_sum,articles,reason,store_comment,status,reason_kind,client_order_num,complaint_no&order=id.asc')
      : Promise.resolve([]),
    /* ⏳ „Необработени разлики над N дни" — МОМЕНТНА СНИМКА, не срез от
       седмицата. Затова и трите заявки нямат прозорец по дата: въпросът е
       „какво стои неразчистено В ТОЗИ МИГ", а бланка отпреди месец тежи
       повече от вчерашната, не по-малко.
       Докладите се теглят ВТОРИ път (r[0] ги взима със window филтър и без
       created_at): същата таблица, друг въпрос. Сливането им в една заявка
       би развалило „нови за периода" горе. */
    reportGetAll('differences_reports','select=id,store_name,direction,reviewed,created_at&order=id.asc'),
    /* Редовете нямат филтър по дата — възрастта им е възрастта на ДОКЛАДА.
       Сверено на 23.09.2026: 552 реда, нула без доклад и нула, чийто
       store_name се разминава с този на доклада. Затова обектът долу се
       взима от доклада — един котва за трите колони. */
    reportGetAll('stock_differences','select=report_id,store_name,status,warehouse_response,store_response,difference_category,to_co_at&order=id.asc'),
    sbGet('app_settings','key=eq.diff_stale_days&select=key,value&limit=1'),
    /* 🕒 „Трансфери — застояли над N дни" (етап 4, 30.09.2026) — моментна
       снимка, само в седмичния отчет (таб „Днес" няма седмица и не показва
       трансфери). Без филтър по дата: застоял товар от преди месец тежи
       повече, не по-малко. r[15]–r[18].
       На страници (reportGetAll): отметките минаха 1000 реда (1537 на
       22.12.2026) и sbGet губеше най-новите — получен товар оставаше „в път“
       и се броеше за застоял. */
    W.toISO ? reportGetAll('transfers','select=id,transfer_num,from_store,mode,depart_date,departed_at,created_at&order=id.asc') : Promise.resolve([]),
    W.toISO ? reportGetAll('transfer_cargo','select=id,transfer_id,position,kind,qty,recipient_store,transfer_points,prev_cargo_id&order=id.asc') : Promise.resolve([]),
    W.toISO ? reportGetAll('transfer_cargo_events','select=id,cargo_id,transfer_id,store_name,event,unit,resolves_id,created_at&order=created_at.asc,id.asc') : Promise.resolve([]),
    W.toISO ? sbGet('app_settings','key=eq.transfer_stale_days&select=key,value&limit=1') : Promise.resolve([]),
    /* 📦 „Товарни листи — стока без документ" (03.12.2026, Теодор) — само в
       седмичния отчет (W.toISO): листовете с list_date в отчетната седмица,
       без черновите, заедно с редовете им. Правилото е reportLlNoDoc(). r[19]. */
    W.toISO ? reportGetAll('loading_lists','list_date=gte.'+W.fromISO+'&list_date=lte.'+W.toISO+'&status=neq.draft&select=id,warehouse,list_date,status,loading_list_items(store_name,kind,purchase_doc,clears_doc,added_by_store,approval_status,transfer_cargo_id)&order=id.asc') : Promise.resolve([])
  ]).then(function(r){
    /* Всеки набор минава през ЕДИН предикат. Отделни филтри на отделни места
       се разминават — точно това правеше сторната по грешен прием да се брои
       два пъти, преди да излезе в собствен ред. */
    /* Непълно четене на страница (reportGetAll) — не се премълчава. */
    var partial = [], rowsRead = {};
    [['goods_transit', r[4]], ['differences_reports', r[12]], ['stock_differences', r[13]],
     ['stock_returns', r[1]], ['kasa_storno', r[2]], ['kasa_storno_week', r[11]],
     ['loading_lists', r[19]], ['transfers', r[15]], ['transfer_cargo', r[16]],
     ['transfer_cargo_events', r[17]]].forEach(function(p){
      rowsRead[p[0]] = Array.isArray(p[1]) ? p[1].length : 0;
      if (Array.isArray(p[1]) && p[1].partial) partial.push({ table: p[0], rows: p[1].length });
    });
    var diffReports = (Array.isArray(r[0]) ? r[0] : []).filter(function(x){ return inScope(x.store_name); });
    var returns = (Array.isArray(r[1]) ? r[1] : []).filter(function(x){ return inScope(x.store_name); });
    var storno = (Array.isArray(r[2]) ? r[2] : []).filter(function(x){ return inScope(x.store_name); });
    var zoborot = (Array.isArray(r[3]) ? r[3] : []).filter(function(x){ return inScope(x.store_name); });
    var transitOpen = (Array.isArray(r[4]) ? r[4] : []).filter(function(x){ return inScope(x.store_name); });
    var palletsRows = (Array.isArray(r[5]) ? r[5] : []).filter(function(x){ return inScope(x.store_name); });
    var allUsers = Array.isArray(r[6]) ? r[6] : [];

    var seenS = {};
    var storeNames = allUsers.filter(function(u){
      if (!isReportableStore(u.store_name) || seenS[u.store_name]) return false;
      seenS[u.store_name] = 1; return true;
    }).map(function(u){ return u.store_name; });
    if (hasScope) {
      storeNames = storeNames.filter(function(s){ return inScope(s); });
    }

    /* Сторната по грешен прием ИЗЛИЗА от числата за другите две посоки -
       иначе всяка бланка се брои по два пъти: веднъж в "Разлики" и втори
       път в собствения си ред. Липсваща посока пада на 'supplier', както
       навсякъде другаде (виж sdLineDirection в stock-differences.js). */
    var wrReports = diffReports.filter(function(x){ return x.direction==='wrong_receipt'; });
    var otherReports = diffReports.filter(function(x){ return x.direction!=='wrong_receipt'; });

    var diffs = {
      total: otherReports.length,
      reviewed: otherReports.filter(function(x){ return x.reviewed===true; }).length,
      unreviewed: otherReports.filter(function(x){ return x.reviewed!==true; }).length
    };
    /* Разбивка по обект - само обектите с поне една бланка, подредени по
       брой (най-натоварените отгоре), при равен брой по азбучен ред. */
    var wrByStore = {};
    wrReports.forEach(function(x){
      var s = x.store_name || '—';
      wrByStore[s] = (wrByStore[s] || 0) + 1;
    });
    var wrongReceipt = {
      total: wrReports.length,
      unreviewed: wrReports.filter(function(x){ return x.reviewed!==true; }).length,
      byStore: Object.keys(wrByStore).map(function(s){
        return { store: s, count: wrByStore[s] };
      }).sort(function(a,b){
        return b.count - a.count || a.store.localeCompare(b.store);
      })
    };
    var ret = {
      open: returns.filter(function(x){ return x.status!=='completed'; }).length,
      completed: returns.filter(function(x){ return x.status==='completed'; }).length
    };

    /* НЕВЗЕТАТА СТОКА, групирана по обект+доставчик. Картите отгоре са
       бройката; тук е кой обект колко време държи чия стока.
       Невзета = status 'pending'. Филтърът е в JS, не в заявката: същият
       набор захранва и двете карти отгоре и не бива да се реже два пъти
       по различен начин.
       Възрастта се мери в ЦЕЛИ ДНИ между две локални полунощи, не между
       два часа — иначе едно и също връщане излиза ту с 6, ту със 7 дни
       според това в колко часа е тръгнал кронът.
       doc_date НАРОЧНО не се ползва: колоната е null във всичките 435
       записа (проверено 08.09.2026), тоест изглежда като дата, а не е. */
    var refD = new Date(toLocalISO(new Date())+'T00:00:00');
    var rlMap = {};
    var returnsList = [];
    returns.forEach(function(x){
      if (x.status !== 'pending') return;
      var when = x.created_at ? new Date(x.created_at) : null;
      if (!when || isNaN(when.getTime())) return;
      var age = Math.max(0, Math.floor((refD - new Date(toLocalISO(when)+'T00:00:00')) / 86400000));
      var sup = x.supplier || '—';
      var key = x.store_name + '||' + sup;
      var g = rlMap[key];
      if (!g) {
        g = { store: x.store_name, supplier: sup, count: 0, oldestDays: age, newestDays: age };
        rlMap[key] = g; returnsList.push(g);
      }
      g.count++;
      if (age > g.oldestDays) g.oldestDays = age;
      if (age < g.newestDays) g.newestDays = age;
    });
    /* Най-дълго стоялото отгоре; при равни дни по обект, за да е стабилен
       редът между две изпращания. */
    returnsList.sort(function(a,b){
      return b.oldestDays - a.oldestDays ||
             String(a.store).localeCompare(String(b.store)) ||
             String(a.supplier).localeCompare(String(b.supplier));
    });

    /* Ключът се сверява и в JS: PostgREST връща само търсения ред, но
       един ден в app_settings ще има повече ключове и 'първият ред' спира
       да значи каквото и да е. */
    var returnsStaleDays = 7;
    (Array.isArray(r[7]) ? r[7] : []).forEach(function(s){
      if (!s || s.key !== 'returns_stale_days') return;
      var v = Number(String(s.value == null ? '' : s.value).trim().replace(',', '.'));
      if (isFinite(v) && v > 0) returnsStaleDays = v;
    });

    /* ЗАКЪСНЕНИЯТА. Опорната дата е refD (днес), същата като на невзетата
       стока — и двете са текущо състояние, не срез от седмицата.
       reportIsLate() носи правилото дума по дума от isLate() в shared.js;
       статусите се отсяват пак тук, а не само в заявката, защото заявката
       пести трафик, а решава JS-ът. */
    var byDaysDesc = function(a,b){
      return b.days - a.days || String(a.store).localeCompare(String(b.store));
    };
    var lateOrders = [];
    (Array.isArray(r[8]) ? r[8] : []).forEach(function(o){
      if (!inScope(o.store_name) || !reportIsLate(o, refD)) return;
      lateOrders.push({
        store: o.store_name, in_num: o.in_num || '', customer: o.customer_name || '',
        fulfiller: o.fulfiller || '', days: reportLateDays(o, refD)
      });
    });
    lateOrders.sort(byDaysDesc);

    var lateTransport = [];
    (Array.isArray(r[9]) ? r[9] : []).forEach(function(o){
      if (!inScope(o.store_name) || !reportIsLate(o, refD)) return;
      lateTransport.push({
        store: o.store_name, from: o.from_store || '', to: o.store_name,
        customer: o.customer_name || '', days: reportLateDays(o, refD)
      });
    });
    lateTransport.sort(byDaysDesc);

    /* Разбивка по обект за ПЪЛНИЯ отчет: 92 закъснели заявки в 10 обекта
       (08.09.2026) не се четат ред по ред. Най-натоварените отгоре; при
       равен брой — този с най-старата заявка. */
    var loMap = {};
    var lateOrdersByStore = [];
    lateOrders.forEach(function(x){
      var g = loMap[x.store];
      if (!g) { g = { store: x.store, count: 0, maxDays: 0 }; loMap[x.store] = g; lateOrdersByStore.push(g); }
      g.count++;
      if (x.days > g.maxDays) g.maxDays = x.days;
    });
    lateOrdersByStore.sort(function(a,b){
      return b.count - a.count || b.maxDays - a.maxDays ||
             String(a.store).localeCompare(String(b.store));
    });

    /* СТОКА НА ПЪТ. Възрастта е дни от doc_date до деня на отчета, НЕ от
       created_at: created_at е датата на SAP импорта, тоест към 08.09.2026
       всичките 835 отворени позиции носят 01.09 и „по-стари от 7 дни" беше
       или всички, или никой. Точно това чупеше стария брояч — заявката
       филтрираше created_at<-7d и връщаше целия набор.
       Отворена позиция = pending или sent; received/rejected са приключени. */
    var TRANSIT_STALE_DAYS = 7;
    var transitAge = function(row){
      if (!row.doc_date) return 0;
      var d = new Date(String(row.doc_date).slice(0,10)+'T00:00:00');
      if (isNaN(d.getTime())) return 0;
      return Math.round((refD - d) / 86400000);
    };
    /* Застоялите се делят на три по ОТГОВОРА на получателя (решение на Тенчо
       20.11.2026, езикът на модула — transitRecvStatus / transitAwaitsAnswer в
       transit.js): reviewed_at или стар status 'rejected' → „недоставена";
       иначе recon_at → „чака засечка"; иначе → „без отговор". Всеки ред е в
       ТОЧНО една група (двете отметки → недоставена), тоест сборът на трите е
       transitStale — то остава същото число като преди. sender_status не се
       гледа. */
    var transitAnswer = function(row){
      if (row.status === 'rejected' || row.reviewed_at) return 'undelivered';
      if (row.recon_at) return 'recon';
      return 'noAnswer';
    };
    var transitStale = 0;
    var transitSplit = { noAnswer: 0, undelivered: 0, recon: 0 };
    var trMap = {};
    var transitByStore = [];
    transitOpen.forEach(function(x){
      var s = x.store_name || '—';
      var age = transitAge(x);
      var g = trMap[s];
      if (!g) { g = { store: s, open: 0, stale: 0, oldestDays: 0, noAnswer: 0, undelivered: 0, recon: 0 }; trMap[s] = g; transitByStore.push(g); }
      g.open++;
      if (age > TRANSIT_STALE_DAYS) {
        g.stale++; transitStale++;
        var k = transitAnswer(x);
        if (k === 'undelivered') { g.undelivered++; transitSplit.undelivered++; }
        else if (k === 'recon') { g.recon++; transitSplit.recon++; }
        else { g.noAnswer++; transitSplit.noAnswer++; }
      }
      if (age > g.oldestDays) g.oldestDays = age;
    });
    /* Обектите с застояли без отговор — най-отгоре; после както досега. */
    transitByStore.sort(function(a,b){
      return (b.noAnswer > 0 ? 1 : 0) - (a.noAnswer > 0 ? 1 : 0) ||
             b.stale - a.stale || b.oldestDays - a.oldestDays ||
             String(a.store).localeCompare(String(b.store));
    });

    /* НЕОБРАБОТЕНИ ОТ ЛОГИСТИЧЕН СКЛАД. Същият набор client_orders като
       закъсненията - втора заявка за същите редове би струвала още едно
       обикаляне и би могла да върне различна снимка.
       „Чака" се мери от ПО-РАННАТА от created_at и date - същата начална
       точка като calcElapsed() в client-orders.js. Само created_at значеше, че
       заявка, въведена със задна дата, чака 0 дни (09.09.2026, Петрич: заявка
       от 06.09). Просрочието пък се мери от delivery през reportLateDays,
       тоест двете числа отговарят на два различни въпроса и не се смесват. */
    var warehousePending = [];
    (Array.isArray(r[8]) ? r[8] : []).forEach(function(o){
      if (o.status !== 'pending') return;
      if (LOGISTICS_WAREHOUSES.indexOf(o.fulfiller || '') < 0) return;
      if (!inScope(o.store_name)) return;
      warehousePending.push({
        store: o.store_name, in_num: o.in_num || '',
        customer: o.customer_name || '', warehouse: o.fulfiller || '',
        waitDays: reportWaitDays(o, refD),
        lateDays: reportIsLate(o, refD) ? reportLateDays(o, refD) : 0
      });
    });
    warehousePending.sort(function(a,b){
      return b.lateDays - a.lateDays || b.waitDays - a.waitDays ||
             String(a.store).localeCompare(String(b.store));
    });
    var whMap = {};
    var warehousePendingByStore = [];
    warehousePending.forEach(function(x){
      var g = whMap[x.store];
      if (!g) { g = { store: x.store, count: 0, late: 0, oldestWait: 0 }; whMap[x.store] = g; warehousePendingByStore.push(g); }
      g.count++;
      if (x.lateDays > 0) g.late++;
      if (x.waitDays > g.oldestWait) g.oldestWait = x.waitDays;
    });
    warehousePendingByStore.sort(function(a,b){
      return b.count - a.count || b.late - a.late || b.oldestWait - a.oldestWait ||
             String(a.store).localeCompare(String(b.store));
    });

    var stornoSummary = {
      total: storno.length,
      draft: storno.filter(function(x){ return x.status==='draft'; }).length,
      returned: storno.filter(function(x){ return x.status==='returned'; }).length,
      resubmitted: storno.filter(function(x){ return x.status==='resubmitted'; }).length,
      confirmed: storno.filter(function(x){ return x.status==='confirmed'; }).length
    };

    /* „Сторна с по-малка нова сума" за СЕДМИЦАТА (Тенчо, 30.09.2026): сторно
       НЕ отговаря на изискванията, когато новата бележка е по-малка от
       върнатата — kasa_storno.new_sum < returned_sum. Замества „Сторна под
       N €" (праг по returned_sum). Само при затворен прозорец (седмичният
       отчет); редовете са от отделната заявка по storno_date (r[11]). Без
       филтър по reason и по status — статусът се показва, не отсява.
       От 12.11.2026 (решение на Тенчо) — СЪЩОТО правило като портала:
       stornoIndicator (kasa.js; в едж функцията — копие, заковано в
       report-edge-sync): капаро/ваучер (900001/900009) не влизат, разликата
       е закръглена до цент, липсваща сума се брои като 0. */
    var stornoShort = null;
    if (W.toISO) {
      var shRound = function(n){ return Math.round(n * 100) / 100; };
      var shMap = {}, shByStore = [], shTotal = 0, shDiff = 0;
      (Array.isArray(r[11]) ? r[11] : []).filter(function(x){ return inScope(x.store_name); }).forEach(function(x){
        if (!stornoIndicator(x.returned_sum, x.new_sum, x.articles).flagged) return;
        var ret = parseFloat(x.returned_sum) || 0, nw = parseFloat(x.new_sum) || 0;
        var d = shRound(ret - nw);
        var g = shMap[x.store_name];
        if (!g) { g = { store: x.store_name, count: 0, diff: 0, items: [] }; shMap[x.store_name] = g; shByStore.push(g); }
        g.items.push({ date: x.storno_date, returned: ret, newSum: nw, diff: d,
                       reason: x.reason || '', comment: x.store_comment || '', status: x.status || '' });
        g.count++; g.diff += d; shTotal++; shDiff += d;
      });
      shByStore.forEach(function(g){
        g.diff = shRound(g.diff);
        g.items.sort(function(a,b){ return String(a.date).localeCompare(String(b.date)); });
      });
      shByStore.sort(function(a,b){ return b.count - a.count || String(a.store).localeCompare(String(b.store)); });
      stornoShort = { total: shTotal, diff: shRound(shDiff), byStore: shByStore };
    }
    /* „Сторна по клиентска поръчка и рекламация“ (Р3, Тенчо 03.12.2026) —
       ВСИЧКИ такива сторна за седмицата, с номерата, независимо от сумата
       (капарото не влиза в „по-малка нова сума“, а тук трябва). Видът е от
       kasa_storno.reason_kind (3б-1б); стари редове без вид не влизат. Само
       при затворен прозорец — същите редове като stornoShort (r[11]). */
    var stornoTagged = null;
    if (W.toISO) {
      var tgMap = {}, tgByStore = [], tgCo = 0, tgCmp = 0;
      (Array.isArray(r[11]) ? r[11] : []).filter(function(x){ return inScope(x.store_name); }).forEach(function(x){
        if (x.reason_kind !== 'client_order' && x.reason_kind !== 'complaint') return;
        var g = tgMap[x.store_name];
        if (!g) { g = { store: x.store_name, items: [] }; tgMap[x.store_name] = g; tgByStore.push(g); }
        g.items.push({ date: x.storno_date, kind: x.reason_kind,
                       num: (x.reason_kind === 'client_order' ? x.client_order_num : x.complaint_no) || '',
                       returned: parseFloat(x.returned_sum) || 0, newSum: parseFloat(x.new_sum) || 0,
                       reason: x.reason || '', status: x.status || '' });
        if (x.reason_kind === 'client_order') tgCo++; else tgCmp++;
      });
      tgByStore.forEach(function(g){
        g.items.sort(function(a,b){ return String(a.date).localeCompare(String(b.date)) || String(a.kind).localeCompare(String(b.kind)); });
      });
      tgByStore.sort(function(a,b){ return b.items.length - a.items.length || String(a.store).localeCompare(String(b.store)); });
      stornoTagged = { total: tgCo + tgCmp, clientOrder: tgCo, complaint: tgCmp, byStore: tgByStore };
    }
    var zoborotSummary = {
      total: zoborot.length,
      draft: zoborot.filter(function(x){ return x.status==='draft'; }).length,
      /* Трета кофа, по образеца на stornoSummary точно отгоре. От момента, в
         който връщането за корекция маркира kasa_zoborot с 'returned' вместо
         'draft', върнатите изпадаха и от двете кофи и тихо не се брояха
         никъде: draft+confirmed вече не даваше total. */
      returned: zoborot.filter(function(x){ return x.status==='returned'; }).length,
      confirmed: zoborot.filter(function(x){ return x.status==='confirmed'; }).length
    };

    /* Палети: последен report_date на всеки обект спрямо днес (>7 дни =
       остарели; изобщо няма запис = без данни) - огледално на pallets.js. */
    var latestByStore = {};
    palletsRows.forEach(function(p){
      if (!latestByStore[p.store_name]) latestByStore[p.store_name] = p.report_date;
    });
    var todayD = new Date();
    var palletsMissing = 0, palletsStale = 0;
    storeNames.forEach(function(s){
      var d = latestByStore[s];
      if (!d) { palletsMissing++; return; }
      var diffDays = Math.floor((todayD - new Date(d+'T00:00:00')) / 86400000);
      if (diffDays > 7) palletsStale++;
    });


    /* ⏳ НЕОБРАБОТЕНИ РАЗЛИКИ НАД N ДНИ
       Кой чака кого, към момента на изпращането. Четири колони —
       състоянията се групират по СТРАНА, не по буквата на отговора:
         чака склада  = няма отговор | „ще изпратя" | „върни" + обектът вече
                        е направил SAP-а (стоката пътува назад към склада)
                        | „няма наличност" (ходът е на склада — същото като
                        в stock_diff_store_done; от 14.10.2026)
         чака обекта  = diffLineWaitsStore() от shared.js (от 14.10.2026):
                        „върни", обектът мълчи, без wrong_barcode /
                        similar_item
         на път       = „изпратено" / „изпратено SAP", обектът още не е
                        приел (от 14.10.2026, решение Б на Тенчо: имейлът
                        гони застояли разлики, не оценява обекта — редът не
                        бива да изчезва, само да не е „на обекта")
       Прагът е app_settings 'diff_stale_days' (образецът е returns_stale_days
       точно отгоре); липсващ, празен или нечислов → 3. Ключът се сверява и в
       JS, защото 'първият ред' спира да значи нещо, щом ключовете станат
       повече. */
    var diffStaleDays = 3;
    (Array.isArray(r[14]) ? r[14] : []).forEach(function(s){
      if (!s || s.key !== 'diff_stale_days') return;
      var v = Number(String(s.value == null ? '' : s.value).trim().replace(',', '.'));
      if (isFinite(v) && v > 0) diffStaleDays = v;
    });
    /* Възрастта е в ЦЕЛИ ДНИ между две локални полунощи — същото правило
       като при невзетата стока. Между два часа един и същи доклад излиза ту
       с 3, ту с 4 дни според това в колко часа е тръгнал кронът. */
    var dsAge = function(ts){
      var when = ts ? new Date(ts) : null;
      if (!when || isNaN(when.getTime())) return null;
      return Math.max(0, Math.floor((refD - new Date(toLocalISO(when)+'T00:00:00')) / 86400000));
    };
    var dsRepById = {}, dsStaleReports = [];
    (Array.isArray(r[12]) ? r[12] : []).forEach(function(x){
      if (!inScope(x.store_name)) return;
      var age = dsAge(x.created_at);
      /* Строго ПО-ГОЛЯМО от прага: „над 3 дни" не включва третия ден. */
      if (age === null || age <= diffStaleDays) return;
      dsRepById[x.id] = { store: x.store_name || '—', dir: x.direction, age: age };
      dsStaleReports.push(x);
    });
    var dsMap = {}, dsList = [];
    var dsBucket = function(store, age){
      var g = dsMap[store];
      if (!g) { g = { store: store, control: 0, warehouse: 0, coSide: 0, storeSide: 0, transit: 0, oldest: 0 }; dsMap[store] = g; dsList.push(g); }
      if (age > g.oldest) g.oldest = age;
      return g;
    };
    /* (а) Доставчик и сторна по грешен прием: брои се ДОКЛАДЪТ, не редовете
       му — както в „Разлики от доставчици" горе. Една бланка с 20 позиции е
       едно нещо за разчистване, не двайсет. */
    dsStaleReports.forEach(function(x){
      var m = dsRepById[x.id];
      if (!m || (m.dir !== 'supplier' && m.dir !== 'wrong_receipt')) return;
      if (x.reviewed === true) return;
      dsBucket(m.store, m.age).control++;
    });
    /* (б) Междускладови: брои се РЕДЪТ. Тук една бланка може да носи пет
       артикула в пет различни състояния и „докладът" не казва нищо. */
    (Array.isArray(r[13]) ? r[13] : []).forEach(function(d){
      var m = dsRepById[d.report_id];
      if (!m || m.dir !== 'interstore') return;
      if (d.status === 'received') return;
      var wr = d.warehouse_response, sr = d.store_response;
      var noWr = (wr === null || wr === undefined || wr === '');
      /* Етап 6в-3 (19.11.2026): ход на ЦО / регионалния — насочените по 5а и
         return + „няма наличност“ (до 6в-3 — „чака склада“). Нищо не изчезва:
         редът минава в друга колона, сборът е същият. */
      if (reportDiffCOTurn(d)) {
        dsBucket(m.store, m.age).coSide++;
      } else if (noWr || wr === 'will_send' || (wr === 'return' && sr === 'sap_done') || (wr === 'send_back' && sr === 'sent_back') || sr === 'no_stock') {
        dsBucket(m.store, m.age).warehouse++;
      } else if (diffLineWaitsStore(d)) {
        dsBucket(m.store, m.age).storeSide++;
      } else if ((wr === 'sent' || wr === 'sent_sap') && !sr) {
        dsBucket(m.store, m.age).transit++;
      }
      /* Всичко друго (напр. обектът е приел) е разчистено и не се брои.
         Единственото чакащо без колона: „върни" + wrong_barcode / similar_item
         без отговор на обекта (отговор на склада по стария път) — на
         19.11.2026 отворени насочени редове с отговор на склада: 0. */
    });
    /* Обект без нито едно чакане изобщо няма кофа — dsBucket се вика само от
       броящите клонове, тоест филтър „махни празните" не е нужен. */
    dsList.sort(function(a,b){
      return b.oldest - a.oldest || String(a.store).localeCompare(String(b.store));
    });
    var dsTotal = { control: 0, warehouse: 0, coSide: 0, storeSide: 0, transit: 0, oldest: 0 };
    dsList.forEach(function(g){
      dsTotal.control += g.control;
      dsTotal.warehouse += g.warehouse;
      dsTotal.coSide += g.coSide;
      dsTotal.storeSide += g.storeSide;
      dsTotal.transit += g.transit;
      if (g.oldest > dsTotal.oldest) dsTotal.oldest = g.oldest;
    });
    var diffStale = { days: diffStaleDays, byStore: dsList, total: dsTotal };

    /* 🕒 ТРАНСФЕРИ — ЗАСТОЯЛИ. Правилото е reportTransferStale() — същото
       като в портала (tfIsStale в transfers.js). Мери се по последното звено
       (товар без наследник); обектът е там, където е товарът сега. */
    var transfersStale = null;
    if (W.toISO) {
      var tsDays = reportTransferStaleDays(r[18]);
      var tsT = {}, tsSucc = {}, tsEv = {};
      (Array.isArray(r[15]) ? r[15] : []).forEach(function(t){ if (t && t.id) tsT[t.id] = t; });
      var tsCargo = Array.isArray(r[16]) ? r[16] : [];
      tsCargo.forEach(function(c){ if (c && c.prev_cargo_id) tsSucc[c.prev_cargo_id] = 1; });
      (Array.isArray(r[17]) ? r[17] : []).forEach(function(e){
        if (e && e.cargo_id) (tsEv[e.cargo_id] = tsEv[e.cargo_id] || []).push(e);
      });
      var tsMap = {}, tsList = [], tsTotal = 0;
      tsCargo.forEach(function(c){
        var t = c && tsT[c.transfer_id];
        var st = reportTransferStale(t, c, tsEv[c.id], !!tsSucc[c.id], tsDays, refD);
        if (!st || !inScope(st.store)) return;
        var g = tsMap[st.store];
        if (!g) { g = { store: st.store, oldest: 0, items: [] }; tsMap[st.store] = g; tsList.push(g); }
        g.items.push({ num: t.transfer_num || '—', position: c.position, kind: c.kind, qty: c.qty,
                       recipient: c.recipient_store, reason: st.reason, age: st.age });
        if (st.age > g.oldest) g.oldest = st.age;
        tsTotal++;
      });
      tsList.forEach(function(g){ g.items.sort(function(a,b){ return b.age - a.age || String(a.num).localeCompare(String(b.num)); }); });
      tsList.sort(function(a,b){ return b.oldest - a.oldest || String(a.store).localeCompare(String(b.store)); });
      transfersStale = { days: tsDays, byStore: tsList, total: tsTotal };
    }

    /* 📦 Товарни листи — стока без документ: само при седмица (W.toISO). */
    var llNoDoc = W.toISO ? reportLlNoDoc(r[19], W.fromISO, W.toISO, inScope) : null;

    cb({
      diffs: diffs, wrongReceipt: wrongReceipt,
      returns: ret, storno: stornoSummary, stornoShort: stornoShort, stornoTagged: stornoTagged, zoborot: zoborotSummary,
      returnsList: returnsList, returnsStaleDays: returnsStaleDays,
      diffStale: diffStale,
      partial: partial, rowsRead: rowsRead,
      transfersStale: transfersStale,
      llNoDoc: llNoDoc,
      lateOrders: lateOrders, lateOrdersByStore: lateOrdersByStore,
      lateTransport: lateTransport,
      transitStale: transitStale, transitByStore: transitByStore,
      transitNoAnswer: transitSplit.noAnswer, transitUndelivered: transitSplit.undelivered,
      transitRecon: transitSplit.recon,
      warehousePending: warehousePending,
      warehousePendingByStore: warehousePendingByStore,
      pallets: { missing: palletsMissing, stale: palletsStale, total: storeNames.length },
      /* Прозорецът пътува заедно с числата, за да го изпише заглавието -
         иначе читателят няма как да разбере кой интервал са мерили. */
      window: { from: W.fromISO, to: W.toISO }
    });
  }).catch(function(){ cb(null); });
}

/* Компактна карта за 1 метрика в кросмодулната секция - число + етикет,
   опционален "изисква внимание" акцент (червено outline) ако warn=true. */
function crossMetricCard(num, label, warn){
  return '<div style="flex:1;min-width:110px;background:'+(warn?'#FDEEEA':'#F9FAFC')+';border:1px solid '+(warn?'#F3C6BA':'#eef1f6')+';border-radius:8px;padding:10px 12px;text-align:center;">' +
    '<div style="font-size:18px;font-weight:800;color:'+(warn?'#C0392B':'#1E2761')+';">'+num+'</div>' +
    '<div style="font-size:10px;color:#6B7280;margin-top:2px;line-height:1.3;">'+label+'</div></div>';
}
function crossModuleRow(icon, title, cardsHtml){
  return '<div style="margin-top:12px;">' +
    '<div style="font-size:12px;font-weight:700;color:#374151;margin-bottom:6px;">'+icon+' '+title+'</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;">'+cardsHtml+'</div>' +
    '</div>';
}
/* Ред "Сторна по грешен прием" - единственият с разбивка ПО МАГАЗИН.
   От тези бланки излизат глоби (удръжки от гъвкавата част на обекта),
   затова е важно кой обект колко има, не само общото число.
   Показват се САМО обектите с поне една бланка - празните редове само
   биха разредили таблото.
   Ползва същите примитиви (crossModuleRow/crossMetricCard) като другите
   редове, защото същият HTML отива и в седмичния имейл, където сложен
   лейаут не се рендира надеждно.
   Старо cross без това поле (напр. кеширано от предишен зареден таб) не
   бива да чупи секцията - тогава редът просто отпада. */
function buildWrongReceiptRowHtml(wr){
  if (!wr) return '';
  if (!wr.total) {
    return crossModuleRow('🧾','Сторна по грешен прием (нови за периода)',
      crossMetricCard(0,'няма нови'));
  }
  var cards = crossMetricCard(wr.total,'общо нови') +
              crossMetricCard(wr.unreviewed,'непрегледани', wr.unreviewed>0);
  cards += wr.byStore.map(function(s){
    return crossMetricCard(s.count, esc(s.store), true);
  }).join('');
  return crossModuleRow('🧾','Сторна по грешен прием (нови за периода)', cards);
}
/* "17.08 – 23.08" за затворен прозорец; "последните 7 дни" за подвижния.
   Датите се изписват, защото един и същ HTML отива на две места с два
   различни прозореца - без тях "за периода" в редовете не значи нищо. */
function reportCrossWindowLabel(win){
  if (!win || !win.to) return 'последните 7 дни';
  var f = function(d){
    return new Date(d + 'T00:00:00').toLocaleDateString('bg-BG', { day:'numeric', month:'numeric' });
  };
  return f(win.from) + ' – ' + f(win.to);
}
/* Списъкът „невзета стока по доставчик" под картите на реда „За връщане".
   Картите остават — те са бройката; списъкът казва КЪДЕ стои и ОТКОГА.

   РЕД = ОБЕКТ, не двойка обект+доставчик. Дотук всяка двойка имаше свой
   ред и на живо това бяха десетки почти еднакви „X — Доставчик — 1 поз. ·
   най-старата от 11 дни": формално вярно, но не е справка — окото няма за
   какво да се хване. Сега обектът е един ред с два текстови реда: числата
   отгоре, доставчиците отдолу с по-дребен сив шрифт. Обектите са 18 по
   природа, тоест списъкът е ограничен сам по себе си и няма нужда от лимит.

   ДАННИТЕ НЕ СЕ ПИПАТ: cross.returnsList си остават групи обект+доставчик
   както ги връща колекторът. Тук се сменя само подредбата им в писмото.

   Двата режима са различни НАРОЧНО:
   · scoped (регионален, управител) — ВСИЧКИ обекти в обхвата и ВСИЧКИ
     доставчици. Обхватът му е няколко обекта и списъкът е негов работен
     списък, не сводка; застоялите се открояват, но нищо не се крие.
   · пълен (цялата верига) — само обектите с ПОНЕ ЕДИН доставчик над прага,
     и в долния ред само тези доставчици. Към 08.09.2026 pending групите са
     248, от които 145 над 7 дни: без прага писмото не се чете. Следствие:
     броят позиции в горния ред е сборът на ПОКАЗАНИТЕ доставчици, не на
     всички — иначе числото отгоре не отговаря на списъка отдолу.

   Прагът влиза и в заглавието на пълния режим — иначе читателят няма как
   да знае защо едни редове ги има, а други не. */
function reportReturnsListHtml(cross, scoped){
  if (!cross) return '';
  var all = cross.returnsList || [];
  var thr = (cross.returnsStaleDays === null || cross.returnsStaleDays === undefined)
    ? 7 : cross.returnsStaleDays;
  if (!all.length) return '';

  var byStore = {};
  var stores = [];
  all.forEach(function(g){
    if (!scoped && g.oldestDays < thr) return;
    var s = byStore[g.store];
    if (!s) {
      s = { store: g.store, count: 0, oldestDays: 0, sup: [] };
      byStore[g.store] = s; stores.push(s);
    }
    s.count += g.count;
    if (g.oldestDays > s.oldestDays) s.oldestDays = g.oldestDays;
    s.sup.push(g);
  });
  if (!stores.length) return '';
  /* Най-дълго чакащият обект отгоре; при равни дни по име, за да е стабилен
     редът между две изпращания. */
  stores.sort(function(a,b){
    return b.oldestDays - a.oldestDays || String(a.store).localeCompare(String(b.store));
  });

  var body = stores.map(function(s){
    var warn = s.oldestDays >= thr;
    /* Доставчиците по азбучен ред — четат се като списък, не като класация.
       Броят се изписва само когато е повече от една позиция; застоялите се
       удебеляват, за да личат вътре в реда. */
    var supText = s.sup.slice().sort(function(a,b){
      return String(a.supplier).localeCompare(String(b.supplier));
    }).map(function(g){
      var name = esc(g.supplier) + (g.count > 1 ? ' ('+g.count+')' : '');
      return g.oldestDays >= thr ? '<b>'+name+'</b>' : name;
    }).join(', ');

    return '<div style="padding:7px 10px;border-bottom:1px solid '+(warn?'#FECACA':'#eef1f6')+';">' +
      '<div style="font-size:12px;">' +
        reportStoreLinkHtml(s.store, warn ? '#7f1d1d' : '#374151') +
        '<span style="color:'+(warn?'#b91c1c':'#6B7280')+';"> — '+s.count+' поз. при '+
        s.sup.length+(s.sup.length === 1 ? ' доставчик' : ' доставчика')+'</span>' +
        '<span style="float:right;color:'+(warn?'#C0392B':'#6B7280')+';font-weight:'+(warn?'700':'500')+';">' +
        'най-старата от '+s.oldestDays+' дни</span>' +
      '</div>' +
      '<div style="font-size:11px;color:#9CA3AF;margin-top:2px;">'+supText+'</div>' +
      '</div>';
  }).join('');

  var title = scoped
    ? '⏳ Невзета стока по доставчик'
    : '⏳ Невзета стока по доставчик (над '+esc(String(thr))+' дни)';

  return '<div style="margin-top:8px;">' +
    '<div style="font-size:11px;font-weight:700;color:#6B7280;margin-bottom:6px;">'+title+'</div>' +
    '<div style="background:#FFFFFF;border:1px solid #eef1f6;border-radius:8px;overflow:hidden;">'+body+'</div>' +
    '</div>';
}

/* Секция „Закъснения" — два списъка под едно заглавие, защото са едно и
   също питане („кой срок е изтекъл") към два различни таба.

   Клиентските заявки се държат като списъка с невзетата стока:
   · scoped (регионален, управител) — ред по ред, с номер, клиент и кой
     изпълнява; това е работен списък и има кого да подсети;
   · пълен (цялата верига) — по ОБЕКТ. Към 08.09.2026 закъснелите са 92 в
     10 обекта: ред по ред значи писмо, което никой не отваря, а разбивката
     по обект казва същото с 10 реда.
   Транспортът е ред по ред и в двата режима — той е пет записа общо, не
   деветдесет, и обобщение по обект не би спестило нищо.

   from_store НА ТРАНСПОРТА е празен във ВСИЧКИТЕ 1529 записа (проверено
   08.09.2026): колоната съществува, но нищо не я пълни — transport.js дори
   не я споменава, тя се ползва само в клиентските заявки. Затова стрелката
   „от → до" се рисува САМО ако наистина има от какво; иначе редът пада на
   клиента, който е попълнен навсякъде. Полето остава в данните — почне ли
   да се пълни, редът се оправя сам, без промяна тук. */
function reportLateSectionHtml(cross, scoped){
  if (!cross) return '';
  var orders = cross.lateOrders || [];
  var byStore = cross.lateOrdersByStore || [];
  var transport = cross.lateTransport || [];

  var dayWord = function(d){ return d === 1 ? ' работен ден' : ' работни дни'; };
  var box = function(inner){
    return '<div style="background:#FFFFFF;border:1px solid #FECACA;border-radius:8px;overflow:hidden;">'+inner+'</div>';
  };
  var head = function(t){
    return '<div style="font-size:11px;font-weight:700;color:#b91c1c;margin-bottom:6px;">'+t+'</div>';
  };
  var age = function(d){
    return '<span style="float:right;font-weight:700;color:#C0392B;">+'+d+dayWord(d)+'</span>';
  };
  var row = function(inner){
    return '<div style="padding:7px 10px;border-bottom:1px solid #FECACA;font-size:12px;">'+inner+'</div>';
  };

  var out = '';

  if (orders.length) {
    var body;
    if (scoped) {
      body = orders.map(function(o){
        return row(reportStoreLinkHtml(o.store, '#7f1d1d') +
          '<span style="color:#b91c1c;"> — '+
          (o.in_num ? '№ '+esc(o.in_num)+' · ' : '')+esc(o.customer || '—')+
          (o.fulfiller ? ' — изпълнява '+esc(o.fulfiller) : '')+'</span>' + age(o.days));
      }).join('');
    } else {
      body = byStore.map(function(g){
        return row(reportStoreLinkHtml(g.store, '#7f1d1d') +
          '<span style="color:#b91c1c;"> — '+g.count+(g.count === 1 ? ' заявка' : ' заявки')+'</span>' +
          '<span style="float:right;font-weight:700;color:#C0392B;">най-старата +'+g.maxDays+dayWord(g.maxDays)+'</span>');
      }).join('');
    }
    out += '<div style="margin-top:12px;">' +
      head('🔴 Закъснели клиентски заявки ('+orders.length+')') + box(body) + '</div>';
  }

  /* Транспортът се показва ВИНАГИ (24.11.2026, обещано на Теодор): празна
     секция изглежда като счупен отчет. При 0 — сиво заглавие без 🔴 и един
     сив ред „няма“. Заявките остават само при > 0. */
  if (transport.length) {
    var trBody = transport.map(function(t){
      var where = t.from ? esc(t.from)+' → '+esc(t.store) : esc(t.customer || '—');
      return row(reportStoreLinkHtml(t.store, '#7f1d1d') +
        '<span style="color:#b91c1c;"> — '+where+'</span>' + age(t.days));
    }).join('');
    out += '<div style="margin-top:12px;">' +
      head('🔴 Закъснял транспорт ('+transport.length+')') + box(trBody) + '</div>';
  } else {
    out += '<div style="margin-top:12px;">' +
      '<div style="font-size:11px;font-weight:700;color:#6b7280;margin-bottom:6px;">Закъснял транспорт (0)</div>' +
      '<div style="background:#FFFFFF;border:1px solid #E5E7EB;border-radius:8px;overflow:hidden;">' +
      '<div style="padding:7px 10px;font-size:12px;color:#6b7280;">няма</div></div></div>';
  }

  return out;
}

/* Списък „Стока на път" по ОБЕКТ, не по позиция: към 08.09.2026 отворените
   позиции (pending+sent) са около 900 и ред по ред е нечетимо в писмо.
   Затова и двата режима групират — разликата е кои обекти влизат.
   Пълният отчет показва само обектите СЪС застояли: иначе списъкът е цялата
   верига и не насочва вниманието никъде. Срязаният показва всеки обект от
   обхвата с отворени позиции, защото там обектите са един-два и „нула
   застояли" също е отговор, който управителят иска да види. */
function reportTransitListHtml(cross, scoped){
  if (!cross) return '';
  var rows = cross.transitByStore || [];
  var list = rows.filter(function(g){ return scoped ? g.open > 0 : g.stale > 0; });
  if (!list.length) return '';
  var dayWord = function(d){ return d === 1 ? ' ден' : ' дни'; };
  var openWord = function(n){ return n === 1 ? ' отворена' : ' отворени'; };
  /* X / Y / Z са застоялите (над прага), разделени по отговора — сборът им е
     g.stale. Червено само „без отговор" (20.11.2026). */
  var body = list.map(function(g){
    var na = g.noAnswer || 0, un = g.undelivered || 0, rc = g.recon || 0;
    return '<div style="padding:7px 10px;border-bottom:1px solid #e5e7eb;font-size:12px;">' +
      reportStoreLinkHtml(g.store, '#374151') +
      '<span style="color:#4b5563;"> — '+g.open+openWord(g.open)+' · '+
      '<b style="color:'+(na>0?'#C0392B':'#4b5563')+';">'+na+' без отговор</b> · '+
      un+' недоставени · '+rc+' засечка · '+
      'най-старата от '+g.oldestDays+dayWord(g.oldestDays)+'</span></div>';
  }).join('');
  return '<div style="margin-top:8px;background:#FFFFFF;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">'+body+'</div>';
}

/* Клиентски заявки, които чакат ЛОГИСТИЧЕН СКЛАД да ги обработи.
   Нарочно СЕ ПРИПОКРИВА със „Закъснели клиентски заявки" отгоре: там
   въпросът е „кой срок е изтекъл", тук е „кой чака склада". Една и съща
   заявка може да е и двете и това не е дублиране — вадене на едната от
   другата би скрило точно най-важните редове.
   Просрочието се показва само когато го има: заявка отпреди два дни със
   срок утре чака склада, но не е закъсняла. */
function reportWarehousePendingHtml(cross, scoped){
  if (!cross) return '';
  var items = cross.warehousePending || [];
  if (!items.length) return '';
  var byStore = cross.warehousePendingByStore || [];
  var dayWord = function(d){ return d === 1 ? ' работен ден' : ' работни дни'; };
  var row = function(inner){
    return '<div style="padding:7px 10px;border-bottom:1px solid #FDE68A;font-size:12px;">'+inner+'</div>';
  };
  var body;
  if (scoped) {
    body = items.map(function(o){
      return row(reportStoreLinkHtml(o.store, '#78350f') +
        '<span style="color:#92400e;"> — '+
        (o.in_num ? '№ '+esc(o.in_num)+' · ' : '')+esc(o.customer || '—')+
        ' — '+esc(o.warehouse)+
        ' — чака '+o.waitDays+dayWord(o.waitDays)+
        (o.lateDays > 0 ? ' · <b style="color:#C0392B;">+'+o.lateDays+' просрочие</b>' : '')+
        '</span>');
    }).join('');
  } else {
    body = byStore.map(function(g){
      return row(reportStoreLinkHtml(g.store, '#78350f') +
        '<span style="color:#92400e;"> — '+g.count+(g.count === 1 ? ' заявка' : ' заявки')+
        (g.late ? ' · <b style="color:#C0392B;">'+g.late+' просрочени</b>' : '')+
        ' · най-дълго чака '+g.oldestWait+dayWord(g.oldestWait)+'</span>');
    }).join('');
  }
  return '<div style="margin-top:12px;">' +
    '<div style="font-size:11px;font-weight:700;color:#92400e;margin-bottom:6px;">📦 Необработени от логистичен склад ('+items.length+')</div>' +
    '<div style="background:#FFFFFF;border:1px solid #FDE68A;border-radius:8px;overflow:hidden;">'+body+'</div>' +
    '</div>';
}

/* „Сторна с по-малка нова сума" за седмицата — таблица по обект (брой +
   обща разлика), под нея списъкът по обект: дата, върната, нова, разлика,
   причина, коментар на обекта, статус. При подвижен прозорец (таб „Днес")
   stornoShort е null и нищо не се рендира. */
var REPORT_STORNO_STATUS = { draft: 'въведено', returned: 'върнато за коментар',
  resubmitted: 'поправено от обекта', confirmed: 'потвърдено' };
function reportStornoShortHtml(cross){
  var sh = cross && cross.stornoShort;
  if (!sh) return '';
  if (!sh.total) {
    return '<div style="margin-top:10px;font-size:12px;color:#94a3b8;">Няма сторна с по-малка нова сума тази седмица</div>';
  }
  var money = function(v){ return (Number(v) || 0).toFixed(2) + ' €'; };
  var TH = 'padding:6px 8px;font-size:10px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.3px;background:#F9FAFC;border-bottom:1px solid #e2e8f0;';
  var TD = 'padding:6px 8px;font-size:12px;border-bottom:1px solid #eef1f6;vertical-align:top;';
  var TDs = 'padding:5px 6px;font-size:11px;border-bottom:1px solid #eef1f6;vertical-align:top;';
  var sum = '<table role="presentation" style="width:100%;border-collapse:collapse;">' +
    '<tr><th style="' + TH + 'text-align:left;">Обект</th><th style="' + TH + 'text-align:right;">брой</th><th style="' + TH + 'text-align:right;">обща разлика</th></tr>' +
    sh.byStore.map(function(g){
      return '<tr><td style="' + TD + '">' + reportStoreLinkHtml(g.store, '#1E2761') + '</td>' +
        '<td style="' + TD + 'text-align:right;font-weight:700;color:#1E2761;">' + g.count + '</td>' +
        '<td style="' + TD + 'text-align:right;font-weight:700;color:#C0392B;">' + money(g.diff) + '</td></tr>';
    }).join('') + '</table>';
  var lists = sh.byStore.map(function(g){
    var rows = g.items.map(function(it){
      var d = it.date ? new Date(it.date + 'T00:00:00') : null;
      var dl = d && !isNaN(d.getTime()) ? reportDayMonth(d) : esc(String(it.date || ''));
      return '<tr><td style="' + TDs + 'white-space:nowrap;">' + dl + '</td>' +
        '<td style="' + TDs + 'text-align:right;white-space:nowrap;">' + money(it.returned) + '</td>' +
        '<td style="' + TDs + 'text-align:right;white-space:nowrap;">' + money(it.newSum) + '</td>' +
        '<td style="' + TDs + 'text-align:right;white-space:nowrap;color:#C0392B;">' + money(it.diff) + '</td>' +
        '<td style="' + TDs + '">' + esc(it.reason) + '</td>' +
        '<td style="' + TDs + '">' + (it.comment ? esc(it.comment) : '<span style="color:#CBD5E1;">—</span>') + '</td>' +
        '<td style="' + TDs + 'white-space:nowrap;">' + esc(REPORT_STORNO_STATUS[it.status] || it.status) + '</td></tr>';
    }).join('');
    return '<div style="margin-top:8px;font-size:12px;font-weight:700;">' + reportStoreLinkHtml(g.store, '#1E2761') + '</div>' +
      '<table role="presentation" style="width:100%;border-collapse:collapse;background:#FFFFFF;border:1px solid #e2e8f0;">' +
      '<tr><th style="' + TH + 'text-align:left;">дата</th><th style="' + TH + 'text-align:right;">върната</th><th style="' + TH + 'text-align:right;">нова</th>' +
      '<th style="' + TH + 'text-align:right;">разлика</th><th style="' + TH + 'text-align:left;">причина</th><th style="' + TH + 'text-align:left;">коментар на обекта</th>' +
      '<th style="' + TH + 'text-align:left;">статус</th></tr>' + rows + '</table>';
  }).join('');
  return '<div style="margin-top:12px;">' +
    '<div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:2px;">Сторна с по-малка нова сума (' + sh.total + ' бр., разлика ' + money(sh.diff) + ')</div>' +
    '<div style="font-size:11px;color:#64748b;margin-bottom:6px;">Новата бележка е по-малка от върнатата. Проверете дали има обяснение.</div>' +
    '<div style="background:#FFFFFF;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">' + sum + '</div>' +
    lists + '</div>';
}

/* „Сторна по клиентска поръчка и рекламация“ за седмицата (Р3, 03.12.2026) —
   по обект: дата, вид, № (клиентска заявка / рекламация), върната, нова,
   причина, статус. Всички такива, независимо от сумата. При подвижен
   прозорец (таб „Днес“) stornoTagged е null и нищо не се рендира. */
var REPORT_STORNO_KIND = { client_order: 'клиентска поръчка', complaint: 'рекламация' };
function reportStornoTaggedHtml(cross){
  var tg = cross && cross.stornoTagged;
  if (!tg) return '';
  if (!tg.total) {
    return '<div style="margin-top:10px;font-size:12px;color:#94a3b8;">Няма сторна по клиентска поръчка или рекламация тази седмица</div>';
  }
  var money = function(v){ return (Number(v) || 0).toFixed(2) + ' €'; };
  var TH = 'padding:6px 8px;font-size:10px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.3px;background:#F9FAFC;border-bottom:1px solid #e2e8f0;';
  var TDs = 'padding:5px 6px;font-size:11px;border-bottom:1px solid #eef1f6;vertical-align:top;';
  var lists = tg.byStore.map(function(g){
    var rows = g.items.map(function(it){
      var d = it.date ? new Date(it.date + 'T00:00:00') : null;
      var dl = d && !isNaN(d.getTime()) ? reportDayMonth(d) : esc(String(it.date || ''));
      return '<tr><td style="' + TDs + 'white-space:nowrap;">' + dl + '</td>' +
        '<td style="' + TDs + '">' + esc(REPORT_STORNO_KIND[it.kind] || it.kind) + '</td>' +
        '<td style="' + TDs + 'font-weight:700;">' + (it.num ? esc(it.num) : '<span style="color:#CBD5E1;">—</span>') + '</td>' +
        '<td style="' + TDs + 'text-align:right;white-space:nowrap;">' + money(it.returned) + '</td>' +
        '<td style="' + TDs + 'text-align:right;white-space:nowrap;">' + money(it.newSum) + '</td>' +
        '<td style="' + TDs + '">' + esc(it.reason) + '</td>' +
        '<td style="' + TDs + 'white-space:nowrap;">' + esc(REPORT_STORNO_STATUS[it.status] || it.status) + '</td></tr>';
    }).join('');
    return '<div style="margin-top:8px;font-size:12px;font-weight:700;">' + reportStoreLinkHtml(g.store, '#1E2761') +
      ' <span style="font-weight:400;color:#64748b;">(' + g.items.length + ')</span></div>' +
      '<table role="presentation" style="width:100%;border-collapse:collapse;background:#FFFFFF;border:1px solid #e2e8f0;">' +
      '<tr><th style="' + TH + 'text-align:left;">дата</th><th style="' + TH + 'text-align:left;">вид</th><th style="' + TH + 'text-align:left;">№</th>' +
      '<th style="' + TH + 'text-align:right;">върната</th><th style="' + TH + 'text-align:right;">нова</th>' +
      '<th style="' + TH + 'text-align:left;">причина</th><th style="' + TH + 'text-align:left;">статус</th></tr>' + rows + '</table>';
  }).join('');
  return '<div style="margin-top:12px;">' +
    '<div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:2px;">Сторна по клиентска поръчка и рекламация (' + tg.total + ' бр.: ' +
      tg.clientOrder + ' по клиентска поръчка, ' + tg.complaint + ' по рекламация)</div>' +
    '<div style="font-size:11px;color:#64748b;margin-bottom:6px;">Всички такива сторна за седмицата, независимо от сумата.</div>' +
    lists + '</div>';
}

/* ⏳ „Необработени разлики над N дни" — моментна снимка към изпращането.
   Отделна е от „Разлики (нови за периода)" точно защото мери друго: онази
   казва колко са подадени, тази — колко още стоят и У КОГО е топката.
   Обект без нищо не се показва: нула на всеки ред прави таблицата дълга и
   нечетима, а въпросът ѝ е „къде има проблем".
   Червено при над 14 дни — две седмици е моментът, в който разликата вече не
   се помни от никого и разчистването ѝ става археология. */
/* Червен ред, когато четенето на таблица е прекъснало след/на някоя страница
   (виж reportGetAll). Без него секцията би показала по-малки числа като
   истински. tables — кои таблици касаят секцията, която я вика. */
function reportPartialHtml(cross, tables){
  var list = ((cross && cross.partial) || []).filter(function(p){ return tables.indexOf(p.table) >= 0; });
  if (!list.length) return '';
  return list.map(function(p){
    return '<div style="margin-top:12px;padding:8px 10px;background:#FDECEA;border:1px solid #C0392B;border-radius:6px;font-size:12px;font-weight:700;color:#C0392B;">' +
      '⚠️ Непълни данни — прочетени ' + p.rows + ' реда, четенето прекъсна (' + esc(p.table) + ')</div>';
  }).join('');
}
function reportDiffStaleHtml(cross){
  var ds = cross && cross.diffStale;
  if (!ds) return '';
  var thr = esc(String(ds.days));
  if (!ds.byStore || !ds.byStore.length) {
    return '<div style="margin-top:12px;font-size:12px;color:#94a3b8;">Няма необработени разлики над ' + thr + ' дни</div>';
  }
  var RED_DAYS = 14;
  var TH = 'padding:6px 8px;font-size:10px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.3px;background:#F9FAFC;border-bottom:1px solid #e2e8f0;';
  var TD = 'padding:6px 8px;font-size:12px;border-bottom:1px solid #eef1f6;';
  /* Нулата е сива: черна нула се чете като число, а тя значи „тук няма нищо". */
  var num = function(v){
    return v ? '<span style="font-weight:700;color:#1E2761;">' + v + '</span>'
             : '<span style="color:#CBD5E1;">0</span>';
  };
  var head = '<tr>' +
    '<th style="' + TH + 'text-align:left;">Обект</th>' +
    '<th style="' + TH + 'text-align:right;">чака контролинг</th>' +
    '<th style="' + TH + 'text-align:right;">чака склада</th>' +
    '<th style="' + TH + 'text-align:right;">чака ЦО / регионалния</th>' +
    '<th style="' + TH + 'text-align:right;">чака обекта</th>' +
    '<th style="' + TH + 'text-align:right;">на път</th>' +
    '<th style="' + TH + 'text-align:right;">най-стар (дни)</th></tr>';
  var body = ds.byStore.map(function(g){
    var warn = g.oldest > RED_DAYS;
    return '<tr' + (warn ? ' style="background:#FDEEEA;"' : '') + '>' +
      '<td style="' + TD + '">' + reportStoreLinkHtml(g.store, warn ? '#7f1d1d' : '#374151') + '</td>' +
      '<td style="' + TD + 'text-align:right;">' + num(g.control) + '</td>' +
      '<td style="' + TD + 'text-align:right;">' + num(g.warehouse) + '</td>' +
      '<td style="' + TD + 'text-align:right;">' + num(g.coSide || 0) + '</td>' +
      '<td style="' + TD + 'text-align:right;">' + num(g.storeSide) + '</td>' +
      '<td style="' + TD + 'text-align:right;">' + num(g.transit) + '</td>' +
      '<td style="' + TD + 'text-align:right;font-weight:' + (warn ? '800' : '600') + ';color:' + (warn ? '#C0392B' : '#6B7280') + ';">' + g.oldest + '</td>' +
      '</tr>';
  }).join('');
  var t = ds.total || { control: 0, warehouse: 0, coSide: 0, storeSide: 0, transit: 0, oldest: 0 };
  var TDT = 'padding:6px 8px;font-size:12px;font-weight:800;color:#1E2761;border-top:2px solid #e2e8f0;';
  var foot = '<tr><td style="' + TDT + '">Общо</td>' +
    '<td style="' + TDT + 'text-align:right;">' + t.control + '</td>' +
    '<td style="' + TDT + 'text-align:right;">' + t.warehouse + '</td>' +
    '<td style="' + TDT + 'text-align:right;">' + (t.coSide || 0) + '</td>' +
    '<td style="' + TDT + 'text-align:right;">' + t.storeSide + '</td>' +
    '<td style="' + TDT + 'text-align:right;">' + t.transit + '</td>' +
    '<td style="' + TDT + 'text-align:right;color:' + (t.oldest > RED_DAYS ? '#C0392B' : '#1E2761') + ';">' + t.oldest + '</td></tr>';
  return '<div style="margin-top:14px;">' +
    '<div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:6px;">⏳ Необработени разлики над ' + thr + ' дни</div>' +
    '<div style="overflow-x:auto;background:#FFFFFF;border:1px solid #e2e8f0;border-radius:8px;">' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;">' + head + body + foot + '</table></div>' +
    '<div style="margin-top:4px;font-size:11px;color:#94a3b8;">Праг: ' + thr + ' дни (app_settings.diff_stale_days)</div>' +
    '</div>';
}

/* Текстът на една клетка от чек листа — СЪЩОТО правило като
   checklistEmailCellValue() в checklist.js: control бие portal; при number
   control_num бие portal_value; da/ne/nyamat → да/не/нямат, всичко друго
   (напр. „13/20") както е в базата; липсващ ред или стойност → ''. */
function reportChecklistCellValue(metric, row){
  var labels = { da: 'да', ne: 'не', nyamat: 'нямат' };
  var label = function(v){
    if (v === null || v === undefined || v === '') return '';
    return labels[v] || String(v);
  };
  var filled = function(v){ return v !== null && v !== undefined && v !== ''; };
  if (!row) return '';
  if (metric && metric.value_type === 'number') {
    if (filled(row.control_num)) return String(row.control_num);
    return row.portal_value ? label(row.portal_value) : '';
  }
  if (filled(row.control_value)) return label(row.control_value);
  if (filled(row.portal_value)) return label(row.portal_value);
  return '';
}

/* „Чек лист (контролинг) — седмица N": обект × показатели за обектите на
   получателя, по ред на всеки обект дори без записи. Клетка от control_* е
   потвърдена (нормален текст); само от portal_value — сив курсив, както в
   модула. Коментарите не се изписват — само 💬. Празна клетка остава празна:
   esc('') дава „—", затова празното не минава през esc. Часът под таблицата
   е в Europe/Sofia изрично — едж функцията тече в UTC. */
function reportChecklistSectionHtml(cross){
  var cl = cross && cross.checklist;
  if (!cl) return '';
  var metrics = cl.metrics || [], stores = cl.stores || [];
  var filled = function(v){ return v !== null && v !== undefined && v !== ''; };
  var idx = {};
  (cl.rows || []).forEach(function(x){ idx[x.store_name + ' | ' + x.metric_key] = x; });
  var thStyle = 'padding:5px 6px;font-size:10px;font-weight:700;color:#475569;border-bottom:2px solid #e2e8f0;';
  var tdStyle = 'padding:5px 6px;font-size:11px;border-bottom:1px solid #eef1f6;';

  var head = '<tr><th style="' + thStyle + 'text-align:left;">Обект</th>' +
    metrics.map(function(m){ return '<th style="' + thStyle + 'text-align:center;">' + esc(m.label) + '</th>'; }).join('') +
    '</tr>';
  var body = stores.map(function(s){
    return '<tr><td style="' + tdStyle + 'text-align:left;">' + reportStoreLinkHtml(s, '#1E2761') + '</td>' +
      metrics.map(function(m){
        var row = idx[s + ' | ' + m.key] || null;
        var val = reportChecklistCellValue(m, row);
        var confirmed = !!row && (m.value_type === 'number' ? filled(row.control_num) : filled(row.control_value));
        var txt = !val ? '' : (confirmed
          ? '<span style="color:#1f2937;">' + esc(val) + '</span>'
          : '<span style="color:#94a3b8;font-style:italic;">' + esc(val) + '</span>');
        return '<td style="' + tdStyle + 'text-align:center;">' + txt + (row && row.comment ? ' 💬' : '') + '</td>';
      }).join('') + '</tr>';
  }).join('');

  var stamp = '';
  var d = cl.updatedAt ? new Date(cl.updatedAt) : null;
  if (d && !isNaN(d.getTime())) {
    var p = {};
    new Intl.DateTimeFormat('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).forEach(function(x){ p[x.type] = x.value; });
    stamp = p.day + '.' + p.month + ' ' + p.hour + ':' + p.minute;
  }

  return '<div style="margin-top:12px;">' +
    '<div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:2px;">Чек лист (контролинг) — седмица ' + esc(String(cl.week)) + '</div>' +
    '<div style="font-size:10px;color:#64748b;margin-bottom:6px;">нормален = отметка на контролинга · сив курсив = по данни на портала</div>' +
    '<div style="overflow-x:auto;background:#FFFFFF;border:1px solid #e2e8f0;border-radius:8px;">' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;">' + head + body + '</table></div>' +
    '<div style="margin-top:4px;font-size:11px;color:#94a3b8;">' +
    (stamp ? 'Данни на контролинга към ' + stamp : 'няма записи за седмицата') + '</div>' +
    '</div>';
}

/* ═══ ЧЕК ЛИСТ — ПОРЕДНИ СЕДМИЦИ С „НЕ" И СТАНОВИЩА (етап 3Б, 23.10.2026) ══
   reportChecklistNoStreak е ЕДНО правило с checklistNoStreak в checklist.js
   (същото тяло; заковано в checklist-streak.test.js): броят поредни седмици,
   завършващи с дадената, в които клетката (reportChecklistCellValue) е „не".
   Назад по РЕАЛНИ дати (понеделник − 7 дни, ISO година), не week − 1.
   Липсващ ред прекъсва — не е „не". Най-много 8 → „8+". Числовите колони
   не влизат (етап 3В). */
function reportChecklistIsoWeekMonday(year, week){
  var j4 = new Date(year, 0, 4);
  return new Date(year, 0, 4 - ((j4.getDay() + 6) % 7) + 7 * (week - 1));
}
function reportChecklistIsoWeekOf(d){
  var th = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - ((d.getDay() + 6) % 7));
  var y = th.getFullYear();
  var doy = Math.round((th.getTime() - new Date(y, 0, 1).getTime()) / 86400000);
  return { year: y, week: Math.floor(doy / 7) + 1 };
}
function reportChecklistPrevIsoWeek(year, week){
  var mon = reportChecklistIsoWeekMonday(year, week);
  return reportChecklistIsoWeekOf(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - 7));
}
function reportChecklistNoStreak(rows, metric, store, year, week){
  if (!metric || metric.value_type === 'number') return 0;
  var idx = {};
  (rows || []).forEach(function(r){
    if (r) idx[r.store_name + '|' + r.metric_key + '|' + Number(r.year) + '|' + Number(r.week_number)] = r;
  });
  var n = 0, cur = { year: year, week: week };
  while (n < 8) {
    var row = idx[store + '|' + metric.key + '|' + cur.year + '|' + cur.week];
    if (reportChecklistCellValue(metric, row) !== 'не') break;
    n++;
    cur = reportChecklistPrevIsoWeek(cur.year, cur.week);
  }
  return n;
}
function reportChecklistStreakLabel(n){
  if (n >= 8) return '8+ седмици подред';
  if (n <= 1) return 'нова';
  var suf = n === 2 ? 'ра' : (n === 7 || n === 8) ? 'ма' : 'та';
  return n + '-' + suf + ' седмица подред';
}

/* „Чек лист — становища за седмица M": клетките „не" от ПРЕДХОДНАТА на
   отчетната седмица (M), за обектите на получателя. Срокът за M е петък
   18:00 (Europe/Sofia) на отчетната седмица — в неделя вечер вече е
   изтекъл. Ред: обект · показател · поредица · становище или „няма
   становище" (червено) · „след срока" при updated_at след петък 18:00.
   Първо по поредица низходящо, после по обект. Нула „не" → сив ред, НЕ
   изчезва. Без cross.checklist.prev (таб „Днес", провалена заявка) → ''. */
function reportChecklistResponsesHtml(cross){
  var cl = cross && cross.checklist;
  var p = cl && cl.prev;
  if (!p) return '';
  /* v58: седмица M, неизпратена до обектите — обектът не е виждал
     „Становище" (етап 3А), тоест липсата не е пропуск. Секцията остава. */
  var sent = p.sent === true;
  var metrics = (cl.metrics || []).filter(function(m){ return m && m.value_type !== 'number'; });
  var stores = cl.stores || [];
  var idx = {}, respIdx = {};
  (p.rows || []).forEach(function(x){ idx[x.store_name + ' | ' + x.metric_key] = x; });
  (p.responses || []).forEach(function(x){ if (x) respIdx[x.store_name + ' | ' + x.metric_key] = x; });
  var pad = function(n){ return (n < 10 ? '0' : '') + n; };
  var mon = reportChecklistIsoWeekMonday(p.year, p.week);
  var fri = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 11);
  var dlKey = fri.getFullYear() + '-' + pad(fri.getMonth() + 1) + '-' + pad(fri.getDate()) + ' 18:00';
  var dlText = pad(fri.getDate()) + '.' + pad(fri.getMonth() + 1);
  var sofiaKey = function(iso){
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    var q = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).forEach(function(x){ q[x.type] = x.value; });
    return q.year + '-' + q.month + '-' + q.day + ' ' + q.hour + ':' + q.minute;
  };

  var items = [];
  stores.forEach(function(s){
    metrics.forEach(function(m){
      if (reportChecklistCellValue(m, idx[s + ' | ' + m.key] || null) !== 'не') return;
      var resp = respIdx[s + ' | ' + m.key] || null;
      var at = resp ? sofiaKey(resp.updated_at || resp.created_at) : '';
      items.push({ store: s, metric: m, n: reportChecklistNoStreak(p.history || [], m, s, p.year, p.week),
                   resp: resp && resp.text ? resp : null, late: !!at && at > dlKey });
    });
  });
  items.sort(function(a, b){ return (b.n - a.n) || String(a.store).localeCompare(String(b.store), 'bg'); });

  var tdStyle = 'padding:5px 6px;font-size:11px;border-bottom:1px solid #eef1f6;vertical-align:top;';
  var body = !sent
    ? '<tr><td style="' + tdStyle + 'color:#94a3b8;">Седмица ' + esc(String(p.week)) + ' не е изпратена до обектите — становища не се искат.</td></tr>'
    : items.length ? items.map(function(it){
    var hot = it.n >= 3;
    return '<tr' + (hot ? ' style="background:#FEF2F2;"' : '') + '>' +
      '<td style="' + tdStyle + 'text-align:left;">' + reportStoreLinkHtml(it.store, '#1E2761') + '</td>' +
      '<td style="' + tdStyle + '">' + esc(it.metric.label) + '</td>' +
      '<td style="' + tdStyle + 'white-space:nowrap;' + (hot ? 'color:#991B1B;font-weight:700;' : 'color:#475569;') + '">' +
        esc(reportChecklistStreakLabel(it.n)) + '</td>' +
      '<td style="' + tdStyle + '">' + (it.resp
        ? '<span style="color:#1f2937;">' + esc(it.resp.text) + '</span>'
        : '<span style="color:#C0392B;font-weight:700;">няма становище</span>') +
        (it.late ? ' <span style="color:#fff;background:#C0392B;border-radius:8px;padding:0 6px;font-size:10px;">след срока</span>' : '') +
      '</td></tr>';
  }).join('') : '<tr><td style="' + tdStyle + 'color:#94a3b8;">няма „не" за седмица ' + esc(String(p.week)) + '</td></tr>';

  return '<div style="margin-top:12px;">' +
    '<div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:6px;">Чек лист — становища за седмица ' +
      esc(String(p.week)) + ' (срокът изтече петък ' + dlText + ')</div>' +
    '<div style="overflow-x:auto;background:#FFFFFF;border:1px solid #e2e8f0;border-radius:8px;">' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;">' + body + '</table></div>' +
    '</div>';
}

/* scoped казва ЧИЙ е отчетът: срязан (регионален, управител) или за
   цялата верига. Само списъкът с невзетата стока го ползва — виж
   reportReturnsListHtml. Липсващ аргумент значи пълен отчет, тоест
   таб „Днес" и старите извиквания не се променят. */
/* ═══ ТРАНСФЕРИ — ЗАСТОЯЛ ТОВАР (етап 4, 30.09.2026) ═══════════════════
   ЕДНО правило за портала (transfers.js → tfIsStale) и за седмичния отчет.
   Мери се по ПОСЛЕДНОТО звено на веригата — товар без наследник
   (prev_cargo_id); при наследник старият ред не се пита.
     проблем          — отворен „Проблем" (без „Решен"), от най-стария;
     чака прехвърляне — „Разтоварен" в първата точка, без наследник;
     в път            — без крайна отметка; начало = „Предаден на куриер",
                        иначе „🚚 Тръгна" (departed_at, от 18.10.2026),
                        иначе depart_date, иначе created_at на транспорта.
   Приключен (получен) товар не е застоял, дори с отворен проблем.
   Дни — цели, между локални полунощи (като diffStale); застоял = СТРОГО
   над прага. При няколко състояния печели първото в горния ред.
   По ЕДИНИЦА (15.10.2026): крайната отметка важи, когато ВСИЧКИ единици
   1..qty са отбелязани (reportTransferUnits); „чака прехвърляне" се мери от
   НАЙ-НОВАТА единица. Частично получен / разтоварен товар е още „в път". */
/* Единиците на товара c с отметка от вида ev в обекта store:
   {qty, done:[n], left:[n], last:отметка|null}. Отметка без unit (стара,
   преди 15.10.2026) покрива целия товар. last = най-новата от вида. */
function reportTransferUnits(c, evs, ev, store){
  var qty = Math.max(1, parseInt(c && c.qty, 10) || 1);
  var seen = {}, all = false, last = null, done = [], left = [], n;
  (evs || []).forEach(function(e){
    if (!e || !c || e.cargo_id !== c.id || e.event !== ev) return;
    if (store != null && e.store_name !== store) return;
    if (!last || String(e.created_at || '') >= String(last.created_at || '')) last = e;
    var u = parseInt(e.unit, 10);
    if (e.unit == null || isNaN(u)) all = true;
    else if (u >= 1 && u <= qty) seen[u] = 1;
  });
  for (n = 1; n <= qty; n++) (all || seen[n] ? done : left).push(n);
  return { qty: qty, done: done, left: left, last: last };
}
function reportTransferAge(ts, refD){
  if (!ts) return null;
  var s = String(ts);
  var d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00') : new Date(s);
  if (isNaN(d.getTime())) return null;
  var mid = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.max(0, Math.round((refD - mid) / 86400000));
}
/* Отворените състояния на товара, без праг: [{reason, since, store, age}]. */
function reportTransferOpenStates(t, c, evs, hasSucc, refD){
  if (!t || !c || hasSucc) return [];
  var mine = (evs || []).filter(function(e){ return e && e.cargo_id === c.id; });
  var pts = c.transfer_points || [];
  var tgStore = pts.length ? pts[0] : c.recipient_store;
  var tgEv = pts.length ? 'unloaded' : 'received';
  /* Получен направо при крайния получател (22.12.2026, transfers.js
     tfDirectUnits): товар с точка, всички единици „Получен" в recipient_store. */
  if (pts.length && !reportTransferUnits(c, mine, 'received', c.recipient_store).left.length) return [];
  var un = reportTransferUnits(c, mine, tgEv, tgStore);
  var fin = un.left.length ? null : un.last;
  if (fin && tgEv === 'received') return [];
  var out = [], closed = {};
  mine.forEach(function(e){ if (e.event === 'resolved' && e.resolves_id) closed[e.resolves_id] = 1; });
  var probs = mine.filter(function(e){ return e.event === 'problem' && !closed[e.id]; })
    .sort(function(a,b){ return String(a.created_at).localeCompare(String(b.created_at)); });
  if (probs.length) out.push({ reason: 'problem', since: probs[0].created_at, store: probs[0].store_name });
  if (fin) {
    out.push({ reason: 'reship', since: fin.created_at, store: fin.store_name });
  } else {
    var handed = null;
    mine.forEach(function(e){ if (e.event === 'handed_to_courier') handed = e; });
    out.push({ reason: 'transit', since: handed ? handed.created_at : (t.departed_at || t.depart_date || t.created_at), store: tgStore });
  }
  out.forEach(function(x){ x.age = reportTransferAge(x.since, refD); });
  return out;
}
/* Застоял ли е: първото отворено състояние СТРОГО над прага, иначе null. */
function reportTransferStale(t, c, evs, hasSucc, days, refD){
  var st = reportTransferOpenStates(t, c, evs, hasSucc, refD);
  for (var i = 0; i < st.length; i++) if (st[i].age !== null && st[i].age > days) return st[i];
  return null;
}
/* Прагът — app_settings 'transfer_stale_days'; липсва / невалиден → 7. */
function reportTransferStaleDays(rows){
  var v = 7;
  (Array.isArray(rows) ? rows : []).forEach(function(s){
    if (!s || s.key !== 'transfer_stale_days') return;
    var n = Number(String(s.value == null ? '' : s.value).trim().replace(',', '.'));
    if (isFinite(n) && n > 0) v = n;
  });
  return v;
}
function reportTransfersStaleHtml(cross){
  var ts = cross && cross.transfersStale;
  if (!ts) return '';
  var thr = esc(String(ts.days));
  var title = '🕒 Трансфери — застояли над ' + thr + ' дни';
  if (!ts.total) {
    return '<div style="margin-top:12px;font-size:12px;color:#94a3b8;">' + title + ' · Няма застояли товари</div>';
  }
  var KIND = { pallet: 'Палет', roll: 'Руло', bulk: 'Насип', carton: 'Кашон' };
  var WHY = { transit: 'в път', reship: 'чака прехвърляне', problem: 'проблем' };
  var TH = 'padding:6px 8px;font-size:10px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.3px;background:#F9FAFC;border-bottom:1px solid #e2e8f0;';
  var TD = 'padding:6px 8px;font-size:12px;border-bottom:1px solid #eef1f6;vertical-align:top;';
  var rows = ts.byStore.map(function(g){
    return g.items.map(function(it, k){
      return '<tr>' +
        (k === 0 ? '<td rowspan="' + g.items.length + '" style="' + TD + '">' + reportStoreLinkHtml(g.store, '#1E2761') + '</td>' : '') +
        '<td style="' + TD + 'white-space:nowrap;">' + esc(it.num + ' #' + (it.position || '?')) + '</td>' +
        '<td style="' + TD + '">' + esc((KIND[it.kind] || it.kind || '') + (it.qty > 1 ? ' ×' + it.qty : '')) + '</td>' +
        '<td style="' + TD + '">' + esc(it.recipient) + '</td>' +
        '<td style="' + TD + '">' + esc(WHY[it.reason] || it.reason) + '</td>' +
        '<td style="' + TD + 'text-align:right;font-weight:700;color:#C0392B;">' + it.age + '</td></tr>';
    }).join('');
  }).join('');
  return '<div style="margin-top:12px;">' +
    '<div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:6px;">' + title + ' (' + ts.total + ')</div>' +
    '<div style="background:#FFFFFF;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;">' +
    '<tr><th style="' + TH + 'text-align:left;">Обект</th><th style="' + TH + 'text-align:left;">Транспорт</th><th style="' + TH + 'text-align:left;">Товар</th>' +
    '<th style="' + TH + 'text-align:left;">Получател</th><th style="' + TH + 'text-align:left;">Причина</th><th style="' + TH + 'text-align:right;">Дни</th></tr>' +
    rows + '</table></div>' +
    '<div style="margin-top:4px;font-size:11px;color:#94a3b8;">Праг: ' + thr + ' дни (app_settings.transfer_stale_days). Обектът е там, където е товарът сега; „в път" — следващият по пътя му.</div>' +
    '</div>';
}

/* ── 📦 ТОВАРНИ ЛИСТИ — СТОКА БЕЗ ДОКУМЕНТ (03.12.2026, Теодор, писма 02.12 и
   03.12) — само в седмичния отчет до ръководството (не в дневния, не в
   неделния складов, не в „Днес", не в Бюлетина). Изпращачът е логистичният
   склад (loading_lists.warehouse); стока без документ = ред с празна
   стокова (purchase_doc, trim) и без clears_doc. Седмицата е по list_date
   (сверено 03.12.2026: за последните 4 седмици sent_at дава същите числа).
   Вън остават: листовете чернова, редовете, добавени от обекта
   (added_by_store), и отхвърлените (approval_status 'rejected'). */
/* [вид, единствено, множествено] — видовете и редът им са от LL_KINDS /
   LL_KIND_WORD в loading.js (едж функцията не може да го зареди). */
var REPORT_LL_KINDS = [
  ['pallet', 'палет', 'палета'],
  ['oversize', 'извънгабаритен', 'извънгабаритни'],
  ['roll', 'руло', 'рула'],
  ['bulk', 'насип', 'насипа']
];
function reportLlRowNoDoc(it){
  if (!it || it.added_by_store || it.approval_status === 'rejected') return false;
  /* Товар от Трансфери (transfer_cargo_id, 18.12.2026) не е „стока без
     документ": документът му е транспортът в Трансфери, стокова обикновено
     няма (22 от 24 чакащи в Търговище към 18.12.2026). */
  if (it.transfer_cargo_id) return false;
  var doc = String(it.purchase_doc == null ? '' : it.purchase_doc).trim();
  var clr = String(it.clears_doc == null ? '' : it.clears_doc).trim();
  return !doc && !clr;
}
function reportLlNoDoc(lists, fromISO, toISO, inScope){
  var whMap = {}, whList = [], total = 0;
  (Array.isArray(lists) ? lists : []).forEach(function(l){
    if (!l || l.status === 'draft' || !l.list_date) return;
    var d = String(l.list_date).slice(0, 10);
    if (d < fromISO || d > toISO) return;
    (Array.isArray(l.loading_list_items) ? l.loading_list_items : []).forEach(function(it){
      if (!reportLlRowNoDoc(it)) return;
      if (inScope && !inScope(it.store_name)) return;
      var wn = l.warehouse || '—', sn = it.store_name || '—';
      var w = whMap[wn];
      if (!w) { w = { warehouse: wn, total: 0, stores: [], byStore: {} }; whMap[wn] = w; whList.push(w); }
      var s = w.byStore[sn];
      if (!s) { s = { store: sn, total: 0, kinds: {}, dates: [] }; w.byStore[sn] = s; w.stores.push(s); }
      s.kinds[it.kind] = (s.kinds[it.kind] || 0) + 1;
      if (s.dates.indexOf(d) < 0) s.dates.push(d);
      s.total++; w.total++; total++;
    });
  });
  whList.forEach(function(w){
    w.stores.forEach(function(s){ s.dates.sort(); });
    w.stores.sort(function(a, b){ return b.total - a.total || String(a.store).localeCompare(String(b.store)); });
  });
  whList.sort(function(a, b){ return String(a.warehouse).localeCompare(String(b.warehouse)); });
  return { byWarehouse: whList, total: total };
}
/* „3 палета, 1 руло" — в реда на LL_KINDS; непознат вид — накрая с ключа си. */
function reportLlKindsText(kinds){
  var out = [], known = {};
  REPORT_LL_KINDS.forEach(function(k){
    known[k[0]] = 1;
    var n = kinds && kinds[k[0]];
    if (n) out.push(n + ' ' + (n === 1 ? k[1] : k[2]));
  });
  Object.keys(kinds || {}).sort().forEach(function(k){
    if (!known[k] && kinds[k]) out.push(kinds[k] + ' ' + k);
  });
  return out.join(', ');
}
function reportLlNoDocHtml(cross){
  var nd = cross && cross.llNoDoc;
  if (!nd) return '';
  var title = '📦 Товарни листи — стока без документ';
  if (!nd.total) {
    return '<div style="margin-top:12px;font-size:12px;color:#94a3b8;">' + title + ' · Няма стока без документ</div>';
  }
  var TH = 'padding:6px 8px;font-size:10px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.3px;background:#F9FAFC;border-bottom:1px solid #e2e8f0;';
  var TD = 'padding:6px 8px;font-size:12px;border-bottom:1px solid #eef1f6;vertical-align:top;overflow-wrap:anywhere;word-break:break-word;';
  var dm = function(d){ return d.slice(8, 10) + '.' + d.slice(5, 7); };
  var rows = nd.byWarehouse.map(function(w){
    return w.stores.map(function(s, k){
      return '<tr>' +
        (k === 0 ? '<td rowspan="' + w.stores.length + '" style="' + TD + 'font-weight:700;color:#1E2761;">' + esc(w.warehouse) + ' (' + w.total + ')</td>' : '') +
        '<td style="' + TD + '">' + reportStoreLinkHtml(s.store, '#1E2761') + '</td>' +
        '<td style="' + TD + '">' + esc(reportLlKindsText(s.kinds)) + '</td>' +
        '<td style="' + TD + '">' + esc(s.dates.map(dm).join(', ')) + '</td></tr>';
    }).join('');
  }).join('');
  return '<div style="margin-top:12px;">' +
    '<div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:6px;">' + title + ' (' + nd.total + ')</div>' +
    '<div style="background:#FFFFFF;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;">' +
    '<tr><th style="' + TH + 'text-align:left;">Склад</th><th style="' + TH + 'text-align:left;">Обект</th>' +
    '<th style="' + TH + 'text-align:left;">Брой</th><th style="' + TH + 'text-align:left;">Лист (дата)</th></tr>' +
    rows + '</table></div>' +
    '<div style="margin-top:4px;font-size:11px;color:#94a3b8;">Редове в изпратените товарни листи на седмицата без стокова (и без „изчиства документ“); без добавените от обекта.</div>' +
    '</div>';
}

function buildCrossModuleSectionHtml(cross, scoped){
  if (!cross) return '';
  var h = '<div style="margin-top:18px;padding-top:14px;border-top:2px solid #eef1f6;">';
  h += '<div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px;">🗂 Друго от периода ('+reportCrossWindowLabel(cross.window)+') — по табове</div>';

  /* Числата тук са БЕЗ сторната по грешен прием - тя има собствен ред
     по-долу и иначе би се броила два пъти. */
  h += crossModuleRow('📋','Разлики от доставчици и междускладови (нови за периода)',
    crossMetricCard(cross.diffs.total,'нови доклада') +
    crossMetricCard(cross.diffs.reviewed,'прегледани',false) +
    crossMetricCard(cross.diffs.unreviewed,'непрегледани', cross.diffs.unreviewed>0));

  h += buildWrongReceiptRowHtml(cross.wrongReceipt);
  /* СЛЕД двойката „Разлики" — те са за периода, тази е моментна снимка.
     Стои до тях, защото отговаря на следващия въпрос по същата тема:
     колко от подаденото още не е разчистено. */
  h += reportPartialHtml(cross, ['differences_reports', 'stock_differences']);
  h += reportDiffStaleHtml(cross);

  h += crossModuleRow('📥','За връщане (текущо състояние)',
    crossMetricCard(cross.returns.open,'отворени (чакат/взети)', cross.returns.open>0) +
    crossMetricCard(cross.returns.completed,'приключени'));
  h += reportPartialHtml(cross, ['stock_returns']);
  h += reportReturnsListHtml(cross, scoped);

  h += reportLateSectionHtml(cross, scoped);
  h += reportWarehousePendingHtml(cross, scoped);

  /* Счетоводството не приключва сторна (0 confirmed от август 2026), тоест
     червеното „чакат счетоводство" беше вечна фалшива тревога. draft и
     confirmed остават в stornoSummary — само не се показват. */
  h += crossModuleRow('💳','Каса — Сторно бележки (нови за периода)',
    crossMetricCard(cross.storno.total,'въведени') +
    crossMetricCard(cross.storno.returned,'върнати за коментар', cross.storno.returned>0) +
    crossMetricCard(cross.storno.resubmitted,'поправени от обекта'));
  h += reportPartialHtml(cross, ['kasa_storno', 'kasa_storno_week']);
  h += reportStornoShortHtml(cross);
  h += reportStornoTaggedHtml(cross);
  h += reportChecklistSectionHtml(cross);
  h += reportChecklistResponsesHtml(cross);

  h += crossModuleRow('🧾','Каса — Равнение (за периода)',
    crossMetricCard(cross.zoborot.total,'общо записа') +
    crossMetricCard(cross.zoborot.draft,'непотвърдени от обект', cross.zoborot.draft>0) +
    crossMetricCard(cross.zoborot.returned,'върнати за корекция', cross.zoborot.returned>0) +
    crossMetricCard(cross.zoborot.confirmed,'потвърдени'));

  /* Без застояли — същата една карта като преди. Иначе три карти по отговора
     на получателя; прагът е в заглавието веднъж. Червена — само „без отговор"
     (20.11.2026). */
  h += cross.transitStale > 0
    ? crossModuleRow('🚚','Стока на път — застояли над 7 дни по документ',
        crossMetricCard(cross.transitNoAnswer || 0,'без отговор от обекта', (cross.transitNoAnswer || 0) > 0) +
        crossMetricCard(cross.transitUndelivered || 0,'отбелязани недоставени') +
        crossMetricCard(cross.transitRecon || 0,'чака засечка'))
    : crossModuleRow('🚚','Стока на път',
        crossMetricCard(cross.transitStale,'застояли (>7 дни по документ)', cross.transitStale>0));
  h += reportPartialHtml(cross, ['goods_transit']);
  h += reportTransitListHtml(cross, scoped);
  h += reportTransfersStaleHtml(cross);
  h += reportPartialHtml(cross, ['loading_lists']);
  h += reportLlNoDocHtml(cross);

  h += crossModuleRow('📦','Палети',
    crossMetricCard(cross.pallets.missing,'обекта без данни', cross.pallets.missing>0) +
    crossMetricCard(cross.pallets.stale,'остарели (>7 дни)', cross.pallets.stale>0) +
    crossMetricCard(cross.pallets.total,'обекта общо'));

  h += '</div>';
  return h;
}

/* Подзаглавието на седмичния отчет - „Обобщение за 17.08 – 23.08.2026".
   Само „Обобщение за седмицата" не казваше КОЯ седмица. Номерът стои в
   заглавието, но отчетите не се четат по номер на седмица, а по дати.
   Без бюлетин wkDates е null и се пада обратно на общия текст - тогава
   заглавието и без това пише „Няма публикуван бюлетин". */
function reportWeekRangeLabel(wkDates){
  if (!wkDates || wkDates.length < 7) return 'Обобщение за седмицата';
  var a = new Date(wkDates[0]+'T00:00:00'), b = new Date(wkDates[6]+'T00:00:00');
  return 'Обобщение за ' + reportDayMonth(a) + ' – ' + reportDayMonth(b) + '.' + b.getFullYear();
}

/* „23.08" — един формат на едно място. Ползва се и от подзаглавието, и от
   темите на писмата; разминат ли се, същата седмица излиза записана по два
   различни начина в едно и също писмо. */
function reportDayMonth(d){
  return String(d.getDate()).padStart(2,'0')+'.'+String(d.getMonth()+1).padStart(2,'0');
}

/* ═══════ ТЕМИТЕ НА ПИСМАТА ═══════════════════════════════════════════
   Досега всяко дневно писмо носеше една и съща тема и в пощата се
   превръщаха в неразличима поредица — не можеш да отвориш „онзи от
   вторник", нито да видиш дали днешният изобщо е дошъл.

   След като отчетът описва ПРИКЛЮЧИЛИЯ ден, темата без дата е и
   подвеждаща: писмото идва сутринта на 24-ти, а е за 23-ти.

   Датата идва от ДАННИТЕ (същия reportDate/weekDates, които пълнят
   шапката), не от часовника на изпращането — иначе темата и шапката ще
   се разминават при всяко забавено изпращане.

   Липсват или са счупени данните — темата пада на старата. По-добре без
   дата, отколкото „NaN.NaN" в темата на писмо до управители.

   Бележка: resend-email прекарва темата през transliterate() и тя излиза
   на латиница. Цифрите оцеляват — точно те носят смисъла тук. */
function reportDailySubject(reportDate){
  var d = reportDate ? new Date(reportDate+'T00:00:00') : null;
  if (!d || isNaN(d.getTime())) return '📋 ТеМАХ — Дневен репорт';
  return '📋 ТеМАХ — Дневен репорт ' + reportDayMonth(d) + '.' + d.getFullYear();
}
function reportWeeklySubject(wkDates){
  if (!wkDates || wkDates.length < 7) return '📊 ТеМАХ — Седмичен репорт';
  var a = new Date(wkDates[0]+'T00:00:00'), b = new Date(wkDates[6]+'T00:00:00');
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return '📊 ТеМАХ — Седмичен репорт';
  return '📊 ТеМАХ — Седмичен репорт ' + reportDayMonth(a) + ' – ' + reportDayMonth(b) + '.' + b.getFullYear();
}

function buildWeeklyReportHtml(data){
  var body = '<table role="presentation" style="width:100%;border-collapse:separate;border-spacing:6px;margin-bottom:6px;"><tr>' +
    reportStatCell(data.overallPct+'%','изпълнение за седмицата', data.overallPct===100?'#2F9E5C':data.overallPct>=50?'#1E2761':'#C0392B') +
    reportStatCell(data.totalDone+'/'+data.totalAll,'изпълнени задачи','#1E2761') +
    reportStatCell(String(data.laggards),'обекта под 50%', data.laggards>0?'#C0392B':'#2F9E5C') +
    reportStatCell(String(data.storeCount),'обекта общо','#1E2761') +
    '</tr></table>';
  body += reportTrendHtml(data.overallPct, data.trendPrevWeek, 'спрямо предходната седмица');
  body += '<div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;margin:14px 0 8px;">По обекти за седмицата — изоставащите най-отгоре</div>';
  body += data.rows.map(reportStoreRow).join('');
  /* Решетка не става за седмица - 31 явявания са твърде широки за 600px.
     Затова двата среза стоят поотделно: по обекти (горе) и по задачи
     (тук). Вторият липсваше изцяло, тоест не се виждаше коя задача
     системно не се изпълнява. */
  body += reportByTaskHtml(data, true);
  body += reportTopBottomTable(data.top3, data.bottom3, data.storeCount);
  body += reportPostponedSectionHtml(data.postponedList);
  body += reportNotApplicableSectionHtml(data.notApplicableList, data.naStreaks);
  body += reportCommentsCountHtml(data.commentedList);
  body += reportSpanPendingHtml(data.spanPending);
  body += reportNoDueNoticeHtml(data.noDueCount, true);
  body += '<div style="margin-top:10px;font-size:11px;color:#94a3b8;font-style:italic;">Забележка: постоянните задачи участват с по едно явяване за всеки ден, в който са дължими през седмицата (задача „всеки ден" = 7 явявания) — точно както се отмятат в Седмичния календар. Отметка от предишна седмица не се брои за текущата.</div>';
  body += buildCrossModuleSectionHtml(data.cross, data.scoped);
  return reportEmailShell('📊 Седмичен репорт — ' + (data.weekLabel||''), reportWeekRangeLabel(data.weekDates), body,
    'Автоматичен репорт · ТеМАХ Портал');
}

function sendWeeklyReportTest(toEmail, done){
  var fin = typeof done === 'function' ? done : function(){};
  if (!toEmail) { toast('Въведи имейл','#dc2626'); fin(); return; }
  toast('⏳ Подготвям седмичния репорт...');
  collectWeeklyReportData(function(data){
    if (!data) { toast('Грешка при събиране на данните','#dc2626'); fin(); return; }
    try {
      var html = buildWeeklyReportHtml(data);
      sendEmail(toEmail, reportWeeklySubject(data.weekDates) + ' (тест)', html).then(function(res){
        if (res.ok) toast('✅ Седмичен репорт изпратен на ' + toEmail);
        else toast('❌ ' + res.status + ': ' + ((res.data && (res.data.message||res.data.error)) || 'грешка'), '#dc2626');
        fin();
      });
    } catch (e) { fin(); throw e; }
  });
}

/* ═══════ ПАЛЕТИ ЗА ПРИБИРАНЕ ═══════════════════════════════
   Петъчен отчет по обект: колко празни палети чакат, за да се организира
   транспортът към складовете. Кронът го пуска в петък 18:00 с body
   {"type":"pallets"}; обектите попълват transport_pallets по един ред за
   петъка (pallets.js), а формата се затваря в петък 17:00.

   Отчетен ден = reportDailyTargetDate(new Date()). „Попълнил" = най-новият
   ред на обекта с report_date от понеделника на същата седмица до отчетния
   ден (обект, попълнил в четвъртък, е попълнил). Непопълнил обект се
   показва със сивия си последен ред отпреди понеделника (ако има).
   Редът „Общо" събира САМО попълнените за седмицата: старите числа са за
   ориентир, не за транспорта. Без snapshot.

   Сравнение: за всеки попълнил prev = най-новият му ред отпреди
   понеделника (същият lastRows, от който идват сивите редове) и delta по
   тип и общо; без prev — без делти. drops = всеки тип с delta <= −праг
   (app_settings 'pallets_drop_threshold', липсва/невалиден → 10), най-големият
   спад най-отгоре. sent_note НЕ се парсва — само се показва до спада.

   По-старите редове се теглят само за 56 дни преди понеделника и с
   order=report_date.desc: таванът на PostgREST (1000) реже НАЙ-СТАРИТЕ, а
   за всеки обект трябва най-новият. Обект без ред в тези 8 седмици остава
   само в „не са попълнили", без сив ред.

   Етап 2 на „Теглене на палети" (09.12.2026, сесия pallets-pickup-2):
   · ПРЕДАДЕНИТЕ палети (pallet_pickup_lines.handed_over = true) с
     handed_at между предходното и последното подаване на обекта се
     приспадат ПО ВИД: спадът = cur − (prev − предадени), тоест
     delta + предадени. Под прага → не е в „⚠️ Спад за проверка". Статусът на
     тегленето НЕ е филтър — предаден ред от отменено теглене също се брои.
   · Границите са по дата в Europe/Sofia: prevDate ≤ ден на предаване ≤
     curDate. В ДЕНЯ на подаване решава часът спрямо updated_at на реда в
     transport_pallets: в деня на предходното — само предадено СЛЕД него
     (преди него вече е в prev); в деня на последното — само предадено ДО
     него (след него още не е в cur). Така всеки предаден ред се приспада
     точно веднъж за две поредни подавания. Без updated_at: денят на
     предходното не се брои, денят на последното — брои се.
   · Обект без prev — без делти, без приспадане.
   · reserved: тегленията със status = 'reserved' с всичките им редове
     (при обхват — само редовете на обектите в него).
   · Паднала заявка за тегленията → handedOk:false / reserved:null и червен
     ред в писмото; спадът тогава е без приспадане, както преди етап 2. */
function collectPalletsReportData(scope, cb){
  var reportDay = reportDailyTargetDate(new Date());
  var dayISO = toLocalISO(reportDay);
  var monISO = toLocalISO(reportMondayOfWeek(reportDay));
  var cols = ['euro_pallets','small_pallets','nonstandard_pallets','grate_pallets','bilka_pallets'];
  var sel = 'select=store_name,report_date,' + cols.join(',') + ',sent_note,updated_at';
  var oldFrom = reportMondayOfWeek(reportDay);
  oldFrom.setDate(oldFrom.getDate() - 56);
  var oldISO = toLocalISO(oldFrom);
  var hFrom = new Date(oldFrom.getFullYear(), oldFrom.getMonth(), oldFrom.getDate() - 1);
  var lineCols = 'store_name,' + cols.join(',') + ',handed_over,handed_at';
  Promise.all([
    sbGet('users','select=store_name&order=store_name'),
    sbGet('transport_pallets', sel + '&report_date=gte.' + monISO + '&report_date=lte.' + dayISO + '&order=report_date.desc'),
    sbGet('transport_pallets', sel + '&report_date=gte.' + oldISO + '&report_date=lt.' + monISO + '&order=report_date.desc'),
    sbGet('app_settings','key=eq.pallets_drop_threshold&select=key,value&limit=1'),
    sbGetOk('pallet_pickup_lines', 'select=' + lineCols + ',pickup_id,pallet_pickups(kind,destination,pickup_date,status)' +
      '&handed_over=is.true&handed_at=gte.' + toLocalISO(hFrom) + '&order=handed_at'),
    sbGetOk('pallet_pickups', 'select=id,kind,destination,pickup_date,transport_note,status,created_at,pallet_pickup_lines(' + lineCols + ')' +
      '&status=eq.reserved&order=pickup_date,created_at')
  ]).then(function(r){
    var users = Array.isArray(r[0]) ? r[0] : [];
    var seen = {};
    var stores = users.filter(function(u){
      if (!isReportableStore(u.store_name) || seen[u.store_name]) return false;
      seen[u.store_name] = 1; return true;
    }).map(function(u){ return u.store_name; });
    if (scope && scope.length) {
      stores = stores.filter(function(s){ return scope.indexOf(s) >= 0; });
    }

    /* Датите се проверяват и тук, не само в заявката — JS решава. */
    var weekRows = {}, lastRows = {};
    var keepNewest = function(map, x){
      var cur = map[x.store_name];
      if (!cur || x.report_date > cur.report_date) map[x.store_name] = x;
    };
    (Array.isArray(r[1]) ? r[1] : []).forEach(function(x){
      if (x && x.report_date && x.report_date >= monISO && x.report_date <= dayISO) keepNewest(weekRows, x);
    });
    (Array.isArray(r[2]) ? r[2] : []).forEach(function(x){
      if (x && x.report_date && x.report_date >= oldISO && x.report_date < monISO) keepNewest(lastRows, x);
    });

    /* Прагът — същият път като storno_small_threshold. */
    var thRow = (Array.isArray(r[3]) ? r[3] : []).find(function(x){ return x && x.key === 'pallets_drop_threshold'; });
    var thRaw = thRow && thRow.value != null ? String(thRow.value).trim().replace(',', '.') : '';
    var thNum = thRaw ? Number(thRaw) : NaN;
    var threshold = Number.isFinite(thNum) && thNum > 0 ? thNum : 10;

    var rowOf = function(store, x){
      var out = { store: store, reportDate: x.report_date, updatedAt: x.updated_at || null, note: x.sent_note || '', total: 0 };
      cols.forEach(function(c){ var v = Number(x[c]) || 0; out[c] = v; out.total += v; });
      return out;
    };

    /* Тегленията. Денят по Europe/Sofia изрично — едж функцията тече в UTC. */
    var sofiaDay = function(ts){
      var d = ts ? new Date(ts) : null;
      if (!d || isNaN(d.getTime())) return '';
      var q = {};
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(d).forEach(function(x){ q[x.type] = x.value; });
      return q.year + '-' + q.month + '-' + q.day;
    };
    var tsNum = function(ts){ var n = ts ? Date.parse(ts) : NaN; return isNaN(n) ? null : n; };
    var pickupsError = [];
    var hRes = r[4] || { ok: false, error: 'няма отговор' };
    var rRes = r[5] || { ok: false, error: 'няма отговор' };
    if (!hRes.ok) pickupsError.push('предадени: ' + (hRes.error || 'грешка'));
    if (!rRes.ok) pickupsError.push('резервирани: ' + (rRes.error || 'грешка'));
    var handedOk = !!hRes.ok;
    var handedBy = {};
    (handedOk ? (hRes.rows || []) : []).forEach(function(l){
      if (!l || l.handed_over !== true || !l.store_name || !l.handed_at) return;
      (handedBy[l.store_name] = handedBy[l.store_name] || []).push(l);
    });
    var inPeriod = function(l, prev, cur){
      var d = sofiaDay(l.handed_at);
      if (!d || d < prev.reportDate || d > cur.reportDate) return false;
      var t = tsNum(l.handed_at);
      if (d === prev.reportDate) {
        var pu = tsNum(prev.updatedAt);
        if (pu == null || t == null || t <= pu) return false;
      }
      if (d === cur.reportDate) {
        var cu = tsNum(cur.updatedAt);
        if (cu != null && t != null && t > cu) return false;
      }
      return true;
    };

    var filled = [], missing = [], drops = [];
    var totals = { total: 0 };
    cols.forEach(function(c){ totals[c] = 0; });
    stores.forEach(function(s){
      if (weekRows[s]) {
        var row = rowOf(s, weekRows[s]);
        row.prev = lastRows[s] ? rowOf(s, lastRows[s]) : null;
        row.delta = null;
        row.adjDelta = null;
        row.handed = null;
        row.pickups = [];
        if (row.prev) {
          var h = { total: 0 };
          cols.forEach(function(c){ h[c] = 0; });
          (handedBy[s] || []).forEach(function(l){
            if (!inPeriod(l, row.prev, row)) return;
            var lt = 0;
            cols.forEach(function(c){ var v = Number(l[c]) || 0; h[c] += v; lt += v; });
            h.total += lt;
            var pk = l.pallet_pickups || {};
            row.pickups.push({ total: lt, kind: pk.kind || '', destination: pk.destination || '',
                               date: sofiaDay(l.handed_at), status: pk.status || '' });
          });
          if (row.pickups.length) row.handed = h;
          row.delta = { total: row.total - row.prev.total };
          row.adjDelta = { total: row.delta.total + h.total };
          cols.forEach(function(c){
            row.delta[c] = row[c] - row.prev[c];
            row.adjDelta[c] = row.delta[c] + h[c];
            if (row.adjDelta[c] <= -threshold) {
              drops.push({ store: s, type: c, prev: row.prev[c], cur: row[c], delta: row.adjDelta[c],
                           raw: row.delta[c], handed: h[c], prevDate: row.prev.reportDate, note: row.note });
            }
          });
        }
        filled.push(row);
        cols.forEach(function(c){ totals[c] += row[c]; });
        totals.total += row.total;
      } else {
        missing.push({ store: s, last: lastRows[s] ? rowOf(s, lastRows[s]) : null });
      }
    });
    filled.sort(function(a,b){
      return b.total - a.total || String(a.store).localeCompare(String(b.store));
    });
    missing.sort(function(a,b){ return String(a.store).localeCompare(String(b.store)); });
    drops.sort(function(a,b){
      return a.delta - b.delta || String(a.store).localeCompare(String(b.store)) ||
        cols.indexOf(a.type) - cols.indexOf(b.type);
    });

    var scoped = !!(scope && scope.length);
    var reserved = null;
    if (rRes.ok) {
      reserved = [];
      (rRes.rows || []).forEach(function(p){
        if (!p || p.status !== 'reserved') return;
        var lines = (Array.isArray(p.pallet_pickup_lines) ? p.pallet_pickup_lines : []).filter(function(l){
          return l && l.store_name && (!scoped || stores.indexOf(l.store_name) >= 0);
        }).map(function(l){
          var o = { store: l.store_name, total: 0, handed: l.handed_over === true,
                    handedDate: l.handed_over === true ? sofiaDay(l.handed_at) : '' };
          cols.forEach(function(c){ var v = Number(l[c]) || 0; o[c] = v; o.total += v; });
          return o;
        }).sort(function(a,b){ return String(a.store).localeCompare(String(b.store)); });
        if (scoped && !lines.length) return;
        reserved.push({ date: p.pickup_date || '', kind: p.kind || '', destination: p.destination || '',
                        transport: p.transport_note || '', lines: lines,
                        handedCount: lines.filter(function(l){ return l.handed; }).length });
      });
      reserved.sort(function(a,b){ return String(a.date).localeCompare(String(b.date)); });
    }

    cb({ reportDate: dayISO, storeCount: stores.length, filled: filled, missing: missing,
         totals: totals, threshold: threshold, drops: drops, scoped: scoped,
         handedOk: handedOk, reserved: reserved, pickupsError: pickupsError });
  }).catch(function(){ cb(null); });
}

function reportPalletsSubject(reportDate){
  var d = reportDate ? new Date(reportDate+'T00:00:00') : null;
  if (!d || isNaN(d.getTime())) return 'Палети за прибиране';
  return 'Палети за прибиране — ' + reportDayMonth(d) + '.' + d.getFullYear();
}

function reportPalletsHtml(data){
  var cols = ['euro_pallets','small_pallets','nonstandard_pallets','grate_pallets','bilka_pallets'];
  var filled = (data && data.filled) || [];
  var missing = (data && data.missing) || [];
  var drops = (data && data.drops) || [];
  var thr = (data && data.threshold) || 10;
  var tot = (data && data.totals) || {};
  var colName = { euro_pallets:'Евро', small_pallets:'Малки', nonstandard_pallets:'Нестанд.',
                  grate_pallets:'Скари', bilka_pallets:'Билка' };
  var signed = function(n){ return (n > 0 ? '+' : '−') + Math.abs(n); };
  /* Малкият ред под числото: спад >= прага — червено и удебелено, друга
     промяна — сиво, 0 или без prev — нищо. Числото е суровата промяна;
     червено решава спадът СЛЕД приспадане на предадените (adj, етап 2). */
  var deltaLine = function(n, adj){
    if (n == null || n === 0) return '';
    var red = (adj == null ? n : adj) <= -thr;
    return '<div style="font-size:10px;line-height:1.2;color:' + (red ? '#dc2626' : '#94a3b8') + ';' +
      (red ? 'font-weight:700;' : 'font-weight:400;') + '">' + signed(n) + '</div>';
  };
  var th = function(t, right){
    return '<th style="padding:6px;font-size:11px;font-weight:700;color:#475569;text-align:'+(right?'right':'left')+';border-bottom:2px solid #e2e8f0;">'+t+'</th>';
  };
  var td = function(html, color, right, bold){
    return '<td style="padding:6px;font-size:12px;color:'+color+';text-align:'+(right?'right':'left')+';border-bottom:1px solid #eef1f6;'+(bold?'font-weight:700;':'')+'">'+html+'</td>';
  };

  var body = '<div style="font-size:13px;font-weight:700;color:#1E2761;margin-bottom:6px;">Попълнили ' +
    filled.length + ' от ' + ((data && data.storeCount) || 0) + ' обекта</div>';
  if (missing.length) {
    body += '<div style="font-size:12px;font-weight:600;color:#c2410c;margin-bottom:10px;">Не са попълнили: ' +
      esc(missing.map(function(m){ return m.store; }).join(', ')) + '</div>';
  }

  if (drops.length) {
    body += '<div style="margin:0 0 12px;padding:8px 10px;border:1px solid #fecaca;background:#fef2f2;border-radius:6px;">' +
      '<div style="font-size:13px;font-weight:700;color:#b91c1c;margin-bottom:4px;">⚠️ Спад за проверка (' + drops.length + ')</div>' +
      drops.map(function(x){
        return '<div style="font-size:12px;color:#1f2937;padding:2px 0;">' + esc(x.store) + ' · ' +
          esc(colName[x.type] || x.type) + ' · ' + x.prev + ' → ' + x.cur +
          (x.handed > 0 ? ' · изтеглени ' + x.handed : '') +
          ' <b style="color:#dc2626;">(' + signed(x.delta) + ')</b> · спрямо ' + esc(reportDM(x.prevDate)) + ' · ' +
          (x.note ? '<span style="color:#475569;">' + esc(x.note) + '</span>'
                  : '<span style="color:#dc2626;font-weight:600;">без бележка</span>') + '</div>';
      }).join('') + '</div>';
  }

  if (data && data.pickupsError && data.pickupsError.length) {
    body += '<div style="font-size:12px;font-weight:600;color:#dc2626;margin-bottom:10px;">Непълни данни (тегления на палети): ' +
      esc(data.pickupsError.join('; ')) + (data.handedOk === false ? ' — спадът е без приспадане на изтеглените.' : '') + '</div>';
  }

  var kindName = { supplier:'доставчик', warehouse:'склад' };
  /* „изтеглени: N (към <накъде>, дд.мм)" — по един ред за всяко предаване в периода. */
  var pickupNote = function(x){
    return (x.pickups || []).map(function(p){
      return '<div style="font-size:11px;color:#0369a1;">изтеглени: ' + p.total + ' (към ' + esc(p.destination || '—') +
        (p.date ? ', ' + esc(reportDM(p.date)) : '') + ')' + (p.status === 'cancelled' ? ' · отменено теглене' : '') + '</div>';
    }).join('');
  };
  var dayShort = ['пн','вт','ср','чт','пт','сб','нд'];
  var rows = filled.map(function(x){
    /* Датата — само ако редът е от друг ден на седмицата, не от отчетния. */
    var when = (x.reportDate && x.reportDate !== (data && data.reportDate))
      ? ' <span style="font-weight:400;font-size:11px;color:#64748b;">(' +
        dayShort[reportWeekdayIdx(new Date(x.reportDate+'T00:00:00'))] + ' ' + esc(reportDM(x.reportDate)) + ')</span>'
      : '';
    return '<tr>' + td(reportStoreLinkHtml(x.store, '#1E2761') + when, '#1E2761') +
      cols.map(function(c){ return td(String(x[c]) + deltaLine(x.delta && x.delta[c], x.adjDelta && x.adjDelta[c]), '#1f2937', true); }).join('') +
      td(String(x.total) + deltaLine(x.delta && x.delta.total, x.adjDelta && x.adjDelta.total), '#1E2761', true, true) +
      td(esc(x.note) + pickupNote(x), '#475569') + '</tr>';
  }).join('');
  /* Сивите — последният ред на непопълнилите, с датата му. */
  rows += missing.filter(function(m){ return !!m.last; }).map(function(m){
    var g = '#94a3b8';
    return '<tr>' + td(esc(m.store) + ' <span style="font-size:11px;">(последно ' + esc(reportDM(m.last.reportDate)) + ')</span>', g) +
      cols.map(function(c){ return td(String(m.last[c]), g, true); }).join('') +
      td(String(m.last.total), g, true) + td(esc(m.last.note), g) + '</tr>';
  }).join('');

  if (rows) {
    body += '<div style="overflow-x:auto;"><table role="presentation" style="width:100%;border-collapse:collapse;">' +
      '<tr>' + th('Обект') + th('Евро', true) + th('Малки', true) + th('Нестанд.', true) +
      th('Скари', true) + th('Билка', true) + th('Общо', true) + th('Бележка') + '</tr>' +
      rows +
      '<tr style="background:#f8fafc;">' + td('Общо', '#1E2761', false, true) +
      cols.map(function(c){ return td(String(tot[c] || 0), '#1E2761', true, true); }).join('') +
      td(String(tot.total || 0), '#1E2761', true, true) + td('', '#1E2761') + '</tr>' +
      '</table></div>' +
      '<div style="font-size:11px;color:#94a3b8;margin-top:6px;">Сравнението е спрямо предходното подаване на обекта. ' +
      'Червено = спад от ' + thr + ' или повече палета от един тип. ' +
      'Предадените при теглене между двете подавания се приспадат от спада.</div>';
  } else {
    body += '<div style="font-size:12px;color:#94a3b8;">Няма данни за палети.</div>';
  }

  /* „🚚 Резервирани тегления (непредадени)" — status = 'reserved'. null =
     заявката е паднала (червеният ред горе), [] = сив ред. */
  var reserved = data ? data.reserved : null;
  if (Array.isArray(reserved)) {
    body += '<div style="margin-top:14px;">' +
      '<div style="font-size:13px;font-weight:700;color:#1E2761;margin-bottom:4px;">🚚 Резервирани тегления (непредадени)' +
      (reserved.length ? ' (' + reserved.length + ')' : '') + '</div>';
    if (!reserved.length) {
      body += '<div style="font-size:12px;color:#94a3b8;">Няма резервирани тегления</div>';
    } else {
      body += reserved.map(function(p){
        return '<div style="margin:0 0 8px;padding:6px 8px;border:1px solid #e2e8f0;border-radius:6px;">' +
          '<div style="font-size:12px;color:#1E2761;font-weight:700;">' + esc(reportDM(p.date)) + ' · към ' + esc(p.destination || '—') +
          (kindName[p.kind] ? ' (' + kindName[p.kind] + ')' : '') +
          ' · транспорт: ' + (p.transport ? esc(p.transport) : '—') +
          ' · предадени ' + p.handedCount + ' от ' + p.lines.length + '</div>' +
          p.lines.map(function(l){
            var parts = cols.filter(function(c){ return l[c] > 0; }).map(function(c){ return colName[c] + ' ' + l[c]; });
            return '<div style="font-size:12px;color:#1f2937;padding:1px 0;">' + esc(l.store) + ' — ' +
              (parts.length ? parts.join(' · ') : '0') + ' · общо ' + l.total + ' · ' +
              (l.handed ? '<span style="color:#16a34a;">✅ предадени' + (l.handedDate ? ' ' + esc(reportDM(l.handedDate)) : '') + '</span>'
                        : '<span style="color:#c2410c;">⏳ чака</span>') + '</div>';
          }).join('') + '</div>';
      }).join('');
    }
    body += '</div>';
  }

  var d = data && data.reportDate ? new Date(data.reportDate+'T00:00:00') : new Date();
  var dateStr = d.toLocaleDateString('bg-BG', { weekday:'long', year:'numeric', month:'long', day:'numeric' });
  return reportEmailShell('🚚 Палети за прибиране', dateStr, body, 'Автоматичен репорт · ТеМАХ Портал');
}

/* Кой получава „Палети" — чиста функция, за да се тества и в jsdom.
   · регионалните (is_regional, active) → личен отчет за assigned_stores;
   · report_recipients (active, pallets=true — собствен флаг от 18.09.2026,
     дотогава weekly): празен scope_stores → общото писмо (all); непразен →
     личен отчет само за тези обекти;
   · управителите НЕ получават този отчет.
   Личните се дедуплицират по имейл с малки букви и обединяват обхвата —
   същото правило като reportDailyWeeklyRecipients() при дневния/седмичния, в същия ред. */
function reportPalletsRecipients(recipientRows, userRows){
  var all = [], allSeen = {}, personal = [], seen = {};
  var addPersonal = function(email, name, stores){
    var key = String(email || '').trim().toLowerCase();
    if (!key) return;
    var list = (Array.isArray(stores) ? stores : []).filter(Boolean);
    var cur = seen[key];
    if (cur) {
      list.forEach(function(s){ if (cur.stores.indexOf(s) < 0) cur.stores.push(s); });
      if (!cur.name && name) cur.name = name;
      return;
    }
    cur = { email: email, name: name || '', stores: list };
    seen[key] = cur;
    personal.push(cur);
  };
  (Array.isArray(userRows) ? userRows : []).forEach(function(u){
    if (!u || u.is_regional !== true || u.active === false || !u.email) return;
    addPersonal(u.email, u.display_name, u.assigned_stores);
  });
  (Array.isArray(recipientRows) ? recipientRows : []).forEach(function(r){
    if (!r || r.active === false || r.pallets !== true || !r.email) return;
    var sc = (Array.isArray(r.scope_stores) ? r.scope_stores : []).filter(Boolean);
    if (sc.length) { addPersonal(r.email, r.name, sc); return; }
    var key = String(r.email).trim().toLowerCase();
    if (!allSeen[key]) { allSeen[key] = 1; all.push(r.email); }
  });
  return { all: all, personal: personal };
}

function sendPalletsReportTest(toEmail, done){
  var fin = typeof done === 'function' ? done : function(){};
  if (!toEmail) { toast('Въведи имейл','#dc2626'); fin(); return; }
  toast('⏳ Подготвям отчета за палетите...');
  collectPalletsReportData(null, function(data){
    if (!data) { toast('Грешка при събиране на данните','#dc2626'); fin(); return; }
    try {
      sendEmail(toEmail, reportPalletsSubject(data.reportDate) + ' (тест)', reportPalletsHtml(data)).then(function(res){
        if (res.ok) toast('✅ Отчетът за палетите е изпратен на ' + toEmail);
        else toast('❌ ' + res.status + ': ' + ((res.data && (res.data.message||res.data.error)) || 'грешка'), '#dc2626');
        fin();
      });
    } catch (e) { fin(); throw e; }
  });
}

/* ═══════ РАЗЛИКИ — ЧИЙ Е ХОДЪТ (етап 6в-3, 19.11.2026) ═══════════════
   Огледало на правилото на браузъра (stock-differences.js), само частта, която
   трябва на отчетите. Сверява се с него в tests/razliki-etap6v3.test.js, а
   копието в send-scheduled-report — с report-edge-sync.
   · reportDiffIsRouted — sdLineRoutedHere: междускладов ред от категория
     wrong_barcode / pack_mismatch / similar_item / damaged, без отговор на
     склада и на обекта — ходът е на ЦО или на регионалния (етап 5а);
   · reportDiffCOTurn — колоната „чака ЦО / регионалния“ в „Необработени
     разлики над N дни“: насочен ред или return + „няма наличност“ („Ход: ЦО“
     от sdInterstoreTurn, етап 6а);
   · reportWhDiffKind — sdWhChipKind (етап 6в-1): 'noanswer' | 'willsend7' |
     'takeback' | null. Точно 7×24 ч влиза. openSwap — отворена размяна по реда. */
function reportDiffIsRouted(d){
  if (!d) return false;
  var c = String(d.difference_category || '');
  if (c !== 'wrong_barcode' && c !== 'pack_mismatch' && c !== 'similar_item' && c !== 'damaged') return false;
  return !d.warehouse_response && !d.store_response;
}
function reportDiffCOTurn(d){
  if (!d) return false;
  /* „➡️ Към Контролинг“ (25.11.2026, razliki-dovarshvane): складът е предал
     реда на ЦО — „чака ЦО / регионалния“, не „чака склада“. */
  return reportDiffIsRouted(d) || !!d.to_co_at || (d.warehouse_response === 'return' && d.store_response === 'no_stock');
}
function reportWhDiffKind(l, rep, openSwap, nowMs){
  if (!l || !rep || rep.direction !== 'interstore') return null;
  if (l.status === 'received') return null;
  if (l.store_response === 'accepted' && String(l.store_response_comment || '').indexOf('Получено междувременно на ') === 0) return null;
  if (openSwap || reportDiffIsRouted(l)) return null;
  if (l.to_co_at) return null;
  var w = String(l.warehouse_response || ''), s = String(l.store_response || '');
  if (!w) return 'noanswer';
  if (w === 'will_send' && !s) {
    var at = l.created_at ? new Date(l.created_at).getTime() : NaN;
    var now = (typeof nowMs === 'number') ? nowMs : Date.now();
    return (!isNaN(at) && now - at >= 7 * 86400000) ? 'willsend7' : null;
  }
  if (w === 'return' && s === 'sap_done') return 'takeback';
  if (w === 'send_back' && s === 'sent_back') return 'takeback';
  return null;
}
/* Трите броя и най-старата дата на подаване (created_at на реда, местна
   дата) за склада. reps — непрегледаните + чакащите имейл междускладови бланки
   на склада; swaps — редовете от stock_diff_swaps. */
function reportWhDiffSummary(warehouse, reps, lines, swaps, nowMs){
  var res = { noanswer: { n: 0, oldest: null }, willsend7: { n: 0, oldest: null }, takeback: { n: 0, oldest: null } };
  var byId = {}, open = {};
  (Array.isArray(reps) ? reps : []).forEach(function(r){
    if (!r || r.direction !== 'interstore' || r.counterpart !== warehouse) return;
    if (r.reviewed && r.email_pending !== true) return;
    byId[String(r.id)] = r;
  });
  (Array.isArray(swaps) ? swaps : []).forEach(function(s){
    if (!s || s.status === 'closed') return;
    if (s.from_line_id != null) open[String(s.from_line_id)] = 1;
    if (s.to_line_id != null) open[String(s.to_line_id)] = 1;
  });
  (Array.isArray(lines) ? lines : []).forEach(function(l){
    var rp = l ? byId[String(l.report_id)] : null;
    var k = rp ? reportWhDiffKind(l, rp, !!open[String(l.id)], nowMs) : null;
    if (!k) return;
    var g = res[k];
    g.n++;
    var day = l.created_at ? toLocalISO(new Date(l.created_at)) : null;
    if (day && (!g.oldest || day < g.oldest)) g.oldest = day;
  });
  return res;
}
/* Секцията „Разлики — чакат склада“ в неделното писмо до склада. null =
   четенето е паднало (червен ред, не „няма“). */
function reportWarehouseDiffHtml(diffs){
  var title = '<div style="font-size:13px;font-weight:700;color:#1E2761;margin:18px 0 6px;">Разлики — чакат склада</div>';
  if (!diffs) {
    return title + '<div style="font-size:12px;font-weight:700;color:#C0392B;">⚠️ Разликите не можаха да се прочетат</div>';
  }
  var part = diffs.partial ? '<div style="margin-top:6px;font-size:12px;font-weight:700;color:#C0392B;">⚠️ Непълни данни — четенето на разликите прекъсна</div>' : '';
  var rows = [['noanswer', '📝 Без отговор'], ['willsend7', '⏳ „Ще се изпрати“, подадени преди 7+ дни'], ['takeback', '📬 За „Прието обратно“']];
  var any = rows.some(function(x){ return diffs[x[0]] && diffs[x[0]].n > 0; });
  /* Непълно четене при нула — „няма“ би излъгал; остава само червеният ред. */
  if (!any) return title + (diffs.partial ? part : '<div style="font-size:12px;color:#94a3b8;">Няма разлики, които чакат склада.</div>');
  var body = rows.map(function(x){
    var g = diffs[x[0]] || { n: 0, oldest: null };
    return '<div style="padding:6px 10px;border-bottom:1px solid #eef1f6;font-size:12px;color:' + (g.n ? '#334155' : '#94a3b8') + ';">' +
      x[1] + ': <b>' + g.n + '</b>' +
      (g.n && g.oldest ? ' · най-стар от ' + esc(reportDM(g.oldest)) + '.' + esc(String(g.oldest).slice(0, 4)) : '') +
      '</div>';
  }).join('');
  return title + '<div style="background:#FFFFFF;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">' + body + '</div>' + part;
}
/* Чете бланките, редовете и размените за склада и връща reportWhDiffSummary
   (+ partial) — или null, ако четенето падне. */
function collectWarehouseDiffs(warehouse){
  var enc = encodeURIComponent(warehouse);
  return Promise.all([
    reportGetAll('differences_reports', 'direction=eq.interstore&counterpart=eq.' + enc +
      '&select=id,direction,counterpart,reviewed,email_pending&order=id.asc'),
    reportGetAll('stock_diff_swaps', 'select=id,from_line_id,to_line_id,status&order=id.asc')
  ]).then(function(a){
    var reps = (Array.isArray(a[0]) ? a[0] : []).filter(function(r){ return !!r && (!r.reviewed || r.email_pending === true); });
    var partial = !!(a[0] && a[0].partial) || !!(a[1] && a[1].partial);
    if (!reps.length) {
      var empty = reportWhDiffSummary(warehouse, [], [], [], Date.now());
      empty.partial = partial;
      return empty;
    }
    var ids = reps.map(function(r){ return r.id; });
    return reportGetAll('stock_differences', 'report_id=in.(' + ids.join(',') + ')' +
      '&select=id,report_id,status,warehouse_response,store_response,store_response_comment,difference_category,created_at,to_co_at&order=id.asc').then(function(lines){
      var res = reportWhDiffSummary(warehouse, reps, lines, a[1], Date.now());
      res.partial = partial || !!(lines && lines.partial);
      return res;
    });
  }).catch(function(){ return null; });
}

/* ═══════ ЛОГИСТИЧЕН СКЛАД — НЕОБРАБОТЕНИ ЗАЯВКИ ═══════════════
   Неделя 21:00, body {"type":"warehouse"}: всеки склад (users.role =
   'logistics') получава писмо САМО за client_orders със status='pending' и
   fulfiller = неговия store_name. Същият критерий като секцията
   „Необработени от логистичен склад" в седмичния, но за самия склад, по
   заявка. Просрочието — reportIsLate/reportLateDays; „чака" —
   reportWaitDays. Писмото се праща и при 0: складът трябва да знае, че е чист.
   Сравнението по fulfiller е ТОЧНО — стойности като „логистичен Добрич" не
   влизат (както и в седмичния). */
function collectWarehouseReportData(fulfiller, cb){
  var refD = reportDailyTargetDate(new Date());
  /* Етап 6в-3: разликите, които чакат склада — успоредно със заявките;
     паднало четене → diffs null (червен ред в писмото), заявките не спират. */
  var diffsP = collectWarehouseDiffs(fulfiller);
  sbGet('client_orders','status=eq.pending&fulfiller=eq.' + encodeURIComponent(fulfiller) +
    '&select=id,in_num,store_name,customer_name,fulfiller,delivery,status,co_eta,created_at,date,awaiting_stock').then(function(rows){
    var items = (Array.isArray(rows) ? rows : []).filter(function(o){
      return !!o && o.status === 'pending' && (o.fulfiller || '') === fulfiller;
    }).map(function(o){
      return { store: o.store_name || '—', in_num: o.in_num || '', customer: o.customer_name || '',
               date: o.date || (o.created_at ? toLocalISO(new Date(o.created_at)) : null),
               waitDays: reportWaitDays(o, refD),
               lateDays: reportIsLate(o, refD) ? reportLateDays(o, refD) : 0 };
    });
    var map = {}, groups = [];
    items.forEach(function(x){
      var g = map[x.store];
      if (!g) { g = { store: x.store, count: 0, late: 0, items: [] }; map[x.store] = g; groups.push(g); }
      g.count++;
      if (x.lateDays > 0) g.late++;
      g.items.push(x);
    });
    groups.forEach(function(g){
      g.items.sort(function(a,b){ return b.waitDays - a.waitDays || String(a.in_num).localeCompare(String(b.in_num)); });
    });
    groups.sort(function(a,b){
      return b.late - a.late || b.count - a.count || String(a.store).localeCompare(String(b.store));
    });
    return diffsP.then(function(diffs){
      cb({ warehouse: fulfiller, reportDate: toLocalISO(refD), total: items.length, stores: groups.length,
           late: items.filter(function(x){ return x.lateDays > 0; }).length,
           oldestWait: items.reduce(function(m, x){ return Math.max(m, x.waitDays); }, 0),
           groups: groups, diffs: diffs });
    });
  }).catch(function(){ cb(null); });
}

function reportWarehouseSubject(data){
  var base = 'Необработени заявки — ' + ((data && data.warehouse) || 'Логистичен склад');
  var d = data && data.reportDate ? new Date(data.reportDate+'T00:00:00') : null;
  if (!d || isNaN(d.getTime())) return base;
  return base + ' — ' + reportDayMonth(d) + '.' + d.getFullYear();
}

function reportWarehouseHtml(data){
  var dayWord = function(n){ return n === 1 ? ' работен ден' : ' работни дни'; };
  var total = (data && data.total) || 0;
  var body;
  if (!total) {
    body = '<div style="font-size:13px;color:#94a3b8;">Няма необработени заявки</div>';
  } else {
    body = '<div style="font-size:13px;font-weight:700;color:#1E2761;margin-bottom:4px;">' +
      total + (total === 1 ? ' необработена заявка' : ' необработени заявки') +
      ' от ' + data.stores + (data.stores === 1 ? ' обект' : ' обекта') +
      ' · ' + data.late + (data.late === 1 ? ' просрочена' : ' просрочени') +
      ' · най-старата чака ' + data.oldestWait + dayWord(data.oldestWait) + '</div>';
    body += (data.groups || []).map(function(g){
      var rows = g.items.map(function(x){
        return '<div style="padding:6px 10px;border-bottom:1px solid #eef1f6;font-size:12px;color:#334155;">' +
          (x.in_num ? '№ ' + esc(x.in_num) + ' · ' : '') + (x.customer ? esc(x.customer) : 'без клиент') +
          (x.date ? ' · ' + esc(reportDM(x.date)) + '.' + esc(String(x.date).slice(0, 4)) : '') +
          ' · чака ' + x.waitDays + dayWord(x.waitDays) +
          (x.lateDays > 0 ? ' · <b style="color:#C0392B;">+' + x.lateDays + ' просрочие</b>' : '') +
          '</div>';
      }).join('');
      return '<div style="margin-top:12px;">' +
        '<div style="font-size:12px;font-weight:700;color:#1E2761;margin-bottom:6px;">' +
        reportStoreLinkHtml(g.store, '#1E2761') +
        '<span style="font-weight:500;color:#64748b;"> — ' + g.count + (g.count === 1 ? ' заявка' : ' заявки') +
        (g.late ? ' · <b style="color:#C0392B;">' + g.late + (g.late === 1 ? ' просрочена' : ' просрочени') + '</b>' : '') +
        '</span></div>' +
        '<div style="background:#FFFFFF;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">' + rows + '</div>' +
        '</div>';
    }).join('');
  }
  /* Етап 6в-3: „Разлики — чакат склада“ — само ако колекторът ги е чел
     (ключ diffs); стар повикващ без ключа не вижда секцията. */
  if (data && data.hasOwnProperty('diffs')) body += reportWarehouseDiffHtml(data.diffs);
  var d = data && data.reportDate ? new Date(data.reportDate+'T00:00:00') : new Date();
  var dateStr = d.toLocaleDateString('bg-BG', { weekday:'long', year:'numeric', month:'long', day:'numeric' });
  return reportEmailShell('📦 ' + esc((data && data.warehouse) || 'Логистичен склад') + ' — необработени заявки',
    dateStr, body, 'Автоматичен репорт · ТеМАХ Портал');
}

/* Кой получава — чиста функция, за да се тества в jsdom. Един запис =
   едно писмо за ЕДИН склад:
   · всеки активен потребител с role='logistics', имейл и store_name — за
     СВОЯ склад;
   · всеки активен ред от report_recipients с warehouse=true (от 18.09.2026)
     — за ВСЕКИ склад, т.е. по едно писмо на склад. Складовете са
     store_name на активните logistics потребители — друг списък няма.
   Регионалните НЕ получават (виждат го в седмичния). Дедупликация по имейл
   (малки букви) + склад. */
function reportWarehouseRecipients(users, recipientRows){
  var out = [], seen = {}, warehouses = [];
  var add = function(email, name, wh){
    var key = String(email).trim().toLowerCase() + ' | ' + wh;
    if (seen[key]) return;
    seen[key] = 1;
    out.push({ email: email, name: name || '', warehouse: wh });
  };
  (Array.isArray(users) ? users : []).forEach(function(u){
    if (!u || u.role !== 'logistics' || u.active === false || !u.store_name) return;
    if (warehouses.indexOf(u.store_name) < 0) warehouses.push(u.store_name);
    if (u.email) add(u.email, u.display_name, u.store_name);
  });
  (Array.isArray(recipientRows) ? recipientRows : []).forEach(function(r){
    if (!r || r.active === false || r.warehouse !== true || !r.email) return;
    warehouses.forEach(function(wh){ add(r.email, r.name, wh); });
  });
  return out;
}

function sendWarehouseReportTest(toEmail, done){
  var fin = typeof done === 'function' ? done : function(){};
  if (!toEmail) { toast('Въведи имейл','#dc2626'); fin(); return; }
  var wh = 'Логистичен склад Търговище';
  toast('⏳ Подготвям отчета за ' + wh + '...');
  collectWarehouseReportData(wh, function(data){
    if (!data) { toast('Грешка при събиране на данните','#dc2626'); fin(); return; }
    try {
      sendEmail(toEmail, reportWarehouseSubject(data) + ' (тест)', reportWarehouseHtml(data)).then(function(res){
        if (res.ok) toast('✅ Отчетът за склада е изпратен на ' + toEmail);
        else toast('❌ ' + res.status + ': ' + ((res.data && (res.data.message||res.data.error)) || 'грешка'), '#dc2626');
        fin();
      });
    } catch (e) { fin(); throw e; }
  });
}

/* ═══════ МАРШРУТИЗАЦИЯ ПО ГРУПИ ЗА ДОКЛАДВАНЕ ═══════════════
   За разлика от sendWeeklyReportTest (общ репорт за целия бизнес), тук всеки
   човек получава ЛИЧЕН репорт само със задачите, за които е избран в
   report_groups при създаването им ('co'/'controlling'/'regional'/'owner',
   а от 26.08.2026 и 'user:<имейл>' — отделен човек от Централен офис).

   ФАЗА НА ТЕСТВАНЕ: reportGroups сочат към РЕАЛНИ хора (членовете на
   групите в users.notify_groups) — затова тук НИКОГА не изпращаме на истинските
   имейли. Всичко отива на подадения тестов адрес, ясно надписано за кого е
   било предназначено. Истинско изпращане до тях е отделна, изрично
   потвърдена стъпка по-късно. */

/* Прозорецът на ЕДНА маршрутизирана задача.

   Общият отчет разгъва всяка задача на по едно ЯВЯВАНЕ на ден (постоянна
   задача „всеки ден" = 7 явявания). Личният имейл показва по една картичка
   на ЗАДАЧА, не на явяване, затова тук прозорецът се свива до едно поле:
     · един срок в седмицата   → точна дата
     · няколко или никакъв     → диапазонът на седмицата
     · няма бюлетин            → wildcard (старото поведение, за да не
                                 остане имейлът празен без публикуван бюлетин)
   И трите се разбират от reportItemMatchesComp - същата функция, която мери
   процента в общия отчет.

   null = задачата изобщо не влиза. Постоянна задача без нито едно явяване
   тази седмица иначе получава картичка, в която ВСИЧКИ обекти са изброени
   като „не изпълнили" за седмица, в която тя не е била дължима. */
function reportRoutedTaskWindow(t, wkDates, bul){
  if (!wkDates || !bul) return { date:null };
  var dates = (t.kind === 'recurring')
    ? reportRecurringWeekDates(t, bul.week_number, bul.year)
    : taskDueDates(t);
  if (t.kind === 'recurring' && !dates.length) return null;
  if (dates.length === 1) return { date:dates[0], dateFrom:null, dateTo:null };
  /* Прозоречната еднократна задача носи СВОЯ диапазон, не цялата седмица:
     така отмятане извън прозореца (възможно е от по-стар запис или ръчно) не
     я затваря. Многодневната БЕЗ прозорец пази заварения широк диапазон —
     нейните дни са отделни задължения и тук тя и без това се брои като едно
     явяване, а стесняването би променило кой е „изпълнил" за писмата. */
  if (t.kind !== 'recurring' && taskIsWindow(t)) {
    var win = taskWindowDates(t);
    return { date:null, dateFrom:win[0], dateTo:win[win.length-1] };
  }
  return { date:null, dateFrom:wkDates[0], dateTo:wkDates[6] };
}

/* Събира само задачите с зададени report_groups от бюлетина на ПРИКЛЮЧИЛАТА
   седмица + отмятанията им от СЪЩАТА седмица + accounting потребителите
   (за 'regional').

   Прозорецът минава през същите функции като общия седмичен отчет -
   reportPrevWeekMonday / reportWeekOfMonday / reportPickWeeklyBulletin за
   избора на бюлетин, reportRecurringWeekDates за явяванията на постоянните
   задачи, reportItemMatchesComp за съвпадението. Дотук личните имейли носеха
   и трите дефекта, които общият отчет вече няма:

     · взимаше се последният публикуван бюлетин (created_at.desc&limit=1), а
       той се публикува ПРЕДВАРИТЕЛНО за идващата седмица - всяка картичка
       описваше седмица, която още не е започнала, тоест нулеви резултати;
     · task_completions се теглеха без филтър по дата - всяко отмятане,
       правено някога, влизаше в набора;
     · разбивката по обекти съвпадаше само по item_id+kind+store_name, без
       никаква дата - обект, отметнал задачата преди месец, излизаше като
       „изпълнил я" тази седмица.

   Двата дефекта се компенсираха взаимно и точно затова имейлът изглеждаше
   правдоподобен: грешната седмица дърпаше числата надолу, липсващият
   прозорец ги дърпаше нагоре. */
function collectWeeklyRoutingData(cb){
  var target = reportWeekOfMonday(reportPrevWeekMonday(new Date()));
  Promise.all([
    /* Списък, не limit=1 - изборът на правилната седмица е по-долу. */
    sbGet('bulletins','status=eq.published&order=year.desc,week_number.desc&limit=20'),
    /* ВСИЧКИ задачи + периодите — отчетът е за приключилата седмица. */
    sbGet('recurring_tasks'),
    sbGet('recurring_task_periods','select=recurring_task_id,from_monday,to_monday'),
    /* Съдържанието за седмицата на отчета (recurring_task_versions) —
       заглавието и report_groups в личната картичка са на тази седмица. */
    loadRecurringVersions()
  ]).then(function(results){
    var bul = reportPickWeeklyBulletin(results[0], target);
    var wkDates = bul ? weekDays(bul.week_number, bul.year).map(toLocalISO) : null;
    /* Задачите „Само за информация" отпадат ТУК, на входа: те нямат
       task_completions и влизат и в числителя, и в знаменателя като вечно
       неизпълнени. Един филтър вместо условие във всяко броене надолу —
       виж taskIsNotice(). */
    var allRecurring = recurringTasksForWeek(results[1], results[2], wkDates ? wkDates[0] : null, Array.isArray(results[3]) ? results[3] : []).filter(function(t){ return !taskIsNotice(t); });
    var routedRecurring = allRecurring.filter(function(t){ return t.report_groups && t.report_groups.length; });
    var weekLabel = bul ? ('Седмица ' + bul.week_number + ' · ' + bul.year) : 'Няма публикуван бюлетин';

    /* Задачите на бюлетина + многоседмичните, видими в отчетната седмица.
       Картичка получава само задача, която тази седмица СЕ БРОИ (срокът е в
       нея) — виж филтъра по taskCountsInWeek() по-долу. Така многоседмичната
       влиза в личния отчет за седмицата на СРОКА си, и то веднъж. */
    var rtSpanWk = bul ? weekDays(bul.week_number, bul.year).map(toLocalISO) : null;
    var bulTasksPromise = Promise.all([
      bul ? sbGet('bulletin_tasks','bulletin_id=eq.'+bul.id) : Promise.resolve([]),
      rtSpanWk ? loadSpanningTasks(rtSpanWk[0], rtSpanWk[6], false, toLocalISO(new Date())) : Promise.resolve([])
    ]).then(function(tt){ return mergeSpanningTasks(Array.isArray(tt[0])?tt[0]:[], tt[1]); });
    /* Изключванията за седмицата на бюлетина — същият ключ и същата
       заявка като в общия седмичен отчет (collectWeeklyReportData). */
    var skipsPromise = bul ? sbGet('recurring_task_skips','year=eq.'+bul.year+'&week_number=eq.'+bul.week_number+'&select=recurring_task_id,store_name') : Promise.resolve([]);
    Promise.all([bulTasksPromise, skipsPromise]).then(function(pre){
      var tasksRaw = pre[0];
      var recSkips = Array.isArray(pre[1]) ? pre[1] : [];
      /* Многоседмичната със срок СЛЕД тази седмица не влиза: картичката ѝ
         би казала „0/18" за работа, която още не се изисква. Тя идва в
         отчета за седмицата на срока си. */
      /* Същият пост-филтър като в collectWeeklyReportData: задача, която още не
         е в сила, не влиза никъде. Днес е недостижимо (taskCountsInWeek стеснява
         до седмицата на срока, а там задачата идва само през гейтнатия
         loadSpanningTasks), но трите колектора трябва да прилагат ЕДНО правило —
         разминаването между тях е точно начинът да се появи отново. */
      var rtToday = toLocalISO(new Date());
      var allTasks = (Array.isArray(tasksRaw) ? tasksRaw : []).filter(function(t){ return !taskIsNotice(t) && taskInForce(t, rtToday) && taskCountsInWeek(t, wkDates||[]); });
      var routedRegular = allTasks.filter(function(t){ return t.report_groups && t.report_groups.length; });

      /* Прозорецът се закача на самата задача - taskStoreBreakdown после го
         подава на reportItemMatchesComp. */
      var routedTasks = [];
      var addRouted = function(t, kind){
        t.kind = kind;
        /* Постоянна задача, изключена за седмицата ЗА ВСИЧКИ — картичка
           няма. За отделни обекти — skip_stores, който taskStoreBreakdown
           вади от обхвата, за да не ги изброи като „не са изпълнили". */
        if (kind === 'recurring') {
          if (recurringIsSkipped(t.id, null, recSkips)) return;
          t.skip_stores = recurringSkipStores(t.id, recSkips);
          /* Насочена задача, чиито обекти са изключени до един — картичка
             „0 от 0" не казва нищо; същото като при изключване за всички. */
          if (t.target_stores && t.target_stores.length &&
              t.target_stores.every(function(s){ return t.skip_stores.indexOf(s) >= 0; })) return;
        }
        var win = reportRoutedTaskWindow(t, wkDates, bul);
        if (!win) return;
        t.date = win.date; t.dateFrom = win.dateFrom; t.dateTo = win.dateTo;
        /* Самата СЕДМИЦА, отделно от прозореца на явяването: по нея
           taskStoreBreakdown решава дали пренесеното е още тук, или е за
           друга седмица. */
        t.weekFrom = wkDates ? wkDates[0] : null; t.weekTo = wkDates ? wkDates[6] : null;
        routedTasks.push(t);
      };
      routedRegular.forEach(function(t){ addRouted(t, 'regular'); });
      routedRecurring.forEach(function(t){ addRouted(t, 'recurring'); });

      if (!routedTasks.length) { cb({ bul:bul, weekLabel:weekLabel, tasks:[], comps:[], stores:[], groupUsers:[], creatorMap:{} }); return; }

      /* ID-тата идват от ФИЛТРИРАНИЯ набор, не от суровия - няма смисъл да
         се теглят отмятания за задача, която не е дължима тази седмица. */
      var regIds = [], recIds = [];
      routedTasks.forEach(function(t){
        if (t.kind === 'recurring') recIds.push(t.id); else regIds.push(t.id);
      });

      /* Прозорец и на самата ЗАЯВКА, не само при съвпадението. Отмятанията
         с completion_date=NULL отпадат нарочно - те не могат да бъдат
         отнесени към коя да е седмица. */
      var dateQ = wkDates
        ? '&completion_date=gte.' + wkDates[0] + '&completion_date=lte.' + wkDates[6]
        : '';

      /* Пренесените В отчетната седмица за СЪЩИТЕ задачи: редът им носи в
         completion_date ден от друга седмица и заявките по-горе не го виждат,
         тоест обектът излизаше „не изпълнил" в новата седмица. Обхватът е по
         postponed_to; задачата вече е в набора, затова филтърът е по id. */
      var carryQ = wkDates
        ? '&postponed_to=gte.' + wkDates[0] + '&postponed_to=lte.' + wkDates[6]
        : '';
      Promise.all([
        regIds.length ? sbGet('task_completions','task_id=in.('+regIds.join(',')+')'+dateQ) : Promise.resolve([]),
        recIds.length ? sbGet('task_completions','recurring_task_id=in.('+recIds.join(',')+')'+dateQ) : Promise.resolve([]),
        sbGet('users','select=store_name&order=store_name'),
        /* Членовете на групите (reportGroupMembers) — активни, с имейл. */
        sbGet('users','active=eq.true&email=not.is.null&select=email,display_name,assigned_stores,is_regional,notify_groups&order=display_name'),
        sbGet('users','select=display_name,email'), /* за резолвиране на created_by (display_name) -> email на създателя */
        (carryQ && regIds.length) ? sbGet('task_completions','task_id=in.('+regIds.join(',')+')'+carryQ) : Promise.resolve([]),
        (carryQ && recIds.length) ? sbGet('task_completions','recurring_task_id=in.('+recIds.join(',')+')'+carryQ) : Promise.resolve([])
      ]).then(function(r2){
        var regCompsRaw = Array.isArray(r2[0]) ? r2[0] : [];
        var recCompsRaw = Array.isArray(r2[1]) ? r2[1] : [];
        var users = Array.isArray(r2[2]) ? r2[2] : [];
        var groupUsers = Array.isArray(r2[3]) ? r2[3] : [];
        var allUsers = Array.isArray(r2[4]) ? r2[4] : [];
        var seen = {};
        var stores = users.filter(function(u){
          if (!isReportableStore(u.store_name) || seen[u.store_name]) return false;
          seen[u.store_name] = 1; return true;
        }).map(function(u){ return u.store_name; });
        /* completion_date ЗАДЪЛЖИТЕЛНО минава нататък - reportItemMatchesComp
           сравнява точно него срещу прозореца на задачата. */
        /* photos/files минават нататък - личната картичка ги показва.
           Дотук се изхвърляха точно тук, тоест задачите от тип photo/file
           стигаха до получателя само като число. */
        /* postponed_to минава нататък: по него taskStoreBreakdown решава
           пренесено ли е явяването извън прозореца (обектът излиза от
           обхвата) и накъде сочи стрелката в списъка „Отложени".
           Обединяването по id е нужно, защото отлагане ВЪТРЕ в седмицата
           връща един и същи ред по двата пътя. */
        var carrySeen = {};
        var mapComp = function(c, kind, id){
          return { item_id:id, kind:kind, store_name:c.store_name, status:c.status, comment:c.comment,
                   photos:c.photos, files:c.files, completion_date:c.completion_date||null,
                   postponed_to:c.postponed_to||null };
        };
        regCompsRaw = regCompsRaw.concat(Array.isArray(r2[5]) ? r2[5] : []).filter(function(c){
          if (!c.id) return true; if (carrySeen['r'+c.id]) return false; carrySeen['r'+c.id]=1; return true;
        });
        recCompsRaw = recCompsRaw.concat(Array.isArray(r2[6]) ? r2[6] : []).filter(function(c){
          if (!c.id) return true; if (carrySeen['c'+c.id]) return false; carrySeen['c'+c.id]=1; return true;
        });
        var comps = regCompsRaw.map(function(c){ return mapComp(c, 'regular', c.task_id); })
          .concat(recCompsRaw.map(function(c){ return mapComp(c, 'recurring', c.recurring_task_id); }));
        var creatorMap = {};
        allUsers.forEach(function(u){ if (u.display_name && u.email) creatorMap[u.display_name] = u.email; });
        cb({ bul:bul, weekLabel:weekLabel, tasks:routedTasks, comps:comps, stores:stores, groupUsers:groupUsers, creatorMap:creatorMap });
      }).catch(function(){ cb(null); });
    }).catch(function(){ cb(null); });
  }).catch(function(){ cb(null); });
}

/* КОЙ Е В ГРУПАТА — от users, не от кода (18.09.2026).
   Дотук co / controlling / owner бяха твърд списък с имена в кода
   (REPORT_GROUPS) и смяна на човек искаше деплой. Сега член на група е
   активен потребител с имейл и notify_groups, съдържащ групата — същото поле,
   което управлява матрицата на известията и таба „Чек лист" (Администрация →
   Потребители → „🔔 Групи"). 'regional' остава по users.is_regional.
   PostgREST връща масива като масив; низовият вид '{a,b}' се разчита за
   всеки случай — същото като notifyGroupsOf() в admin.js. */
function reportNotifyGroupsOf(u){
  var g = u && u.notify_groups;
  if (Array.isArray(g)) return g;
  if (typeof g === 'string' && g.length > 2) {
    return g.replace(/^{|}$/g,'').split(',').map(function(s){ return s.trim().replace(/^"|"$/g,''); }).filter(Boolean);
  }
  return [];
}
function reportGroupMembers(g, groupUsers){
  return (Array.isArray(groupUsers) ? groupUsers : []).filter(function(u){
    if (!u || !u.email || u.active === false) return false;
    return g === 'regional' ? !!u.is_regional : reportNotifyGroupsOf(u).indexOf(g) >= 0;
  });
}

/* За една задача връща кой получава известие за нея — 'co'/'controlling'/
   'owner' са хората с тази група в users.notify_groups (reportGroupMembers);
   'regional' се извежда динамично от
   потребителите с users.is_regional=true, чиито assigned_stores пресичат
   target_stores на задачата (ако задачата е за ВСИЧКИ магазини — включва
   всички регионални с назначени обекти).

   Група БЕЗ нито един член не спира картичката — тя отива до останалите
   получатели на задачата (другите групи, отметнатите поименно, автора).
   Празната група отива в warnings (ако е подаден масив), за да я види
   обработчикът: тих пропуск тук значи човек, който чака отчет и не получава
   нищо, без никъде да личи защо.

   Признакът е ОТДЕЛНА колона, не роля: дотук списъкът идваше от
   role=eq.accounting и грешеше в двете посоки — 9 счетоводителки получаваха
   задачите, без да са регионални, а В. Филев е регионален, но е admin и
   никога не ги получаваше. Ролята не може да се смени, тя е ключ за достъп
   на 43 места. is_regional е независим и от oborot_report: онова поле значи
   „какъв вечерен оборот получава", не „каква длъжност заема".

   Освен избраните report_groups, СЪЗДАТЕЛЯТ на задачата (created_by,
   само за обикновени bulletin_tasks - recurring_tasks нямат това поле)
   винаги се добавя автоматично като получател, ако имейлът му може да бъде
   резолвнат през creatorMap (display_name -> email от users). */
function resolveRecipientsForTask(task, groupUsers, creatorMap, warnings){
  var out = [], byEmail = {};
  /* Дедупликацията е ПО ИМЕЙЛ. Дотук я вършеше само buildRecipientMap надолу;
     тук е, защото след 'user:<имейл>' застъпването е нормален случай, а не
     рядкост — човек може да е и в група, и отметнат поименно, и трябва да
     получи ЕДНО писмо. Първото име печели, точно както в buildRecipientMap,
     за да не зависи резултатът от реда на групите. */
  var add = function(name, email){
    if (!email || byEmail[email]) return;
    byEmail[email] = 1;
    out.push({ name:name||email, email:email });
  };
  (task.report_groups||[]).forEach(function(g){
    /* 'user:<имейл>' — отделен човек от Централен офис, отметнат поименно във
       формата (reportGroupsCheckboxesHtml в bulletin.js). Клонът стои ПРЕДИ
       проверката за REPORT_GROUP_KEYS, защото тя пропуска мълчаливо всичко, което
       не е един от четирите ключа: без него седмичната маршрутизация би
       подминала новите получатели без грешка и без следа.
       Името идва от кеша с хората от ЦО, ако е зареден; иначе имейлът. */
    if (typeof g==='string' && g.indexOf('user:')===0) {
      var em = g.slice(5);
      add(coPersonName(em), em);
      return;
    }
    /* Непозната стойност (не е от четирите ключа) се пропуска, както досега. */
    if (REPORT_GROUP_KEYS.indexOf(g) < 0) return;
    var members = reportGroupMembers(g, groupUsers);
    if (!members.length) {
      if (Array.isArray(warnings)) warnings.push({ group:g, task_id:task.id, title:task.title||'' });
      return;
    }
    if (g==='regional') {
      var scope = task.target_stores;
      members.forEach(function(u){
        if (!u.email) return;
        var as = Array.isArray(u.assigned_stores) ? u.assigned_stores : [];
        if (!as.length) return;
        var matches = (!scope || !scope.length) ? true : as.some(function(s){ return scope.indexOf(s)>=0; });
        if (matches) add(u.display_name||u.email, u.email);
      });
    } else {
      members.forEach(function(u){ add(u.display_name||u.email, u.email); });
    }
  });
  if (task.created_by && creatorMap && creatorMap[task.created_by]) {
    add(task.created_by, creatorMap[task.created_by]);
  }
  return out;
}

/* Обединява всички задачи по получател (email) - дедуплицирано по email,
   натрупва списък със задачи, за които точно този човек е адресат.
   Сравнява id+kind заедно, за да не се бъркат обикновена и постоянна задача
   с case теоретично съвпадащ id. */
function buildRecipientMap(tasks, groupUsers, creatorMap, warnings){
  var map = {};
  tasks.forEach(function(t){
    resolveRecipientsForTask(t, groupUsers, creatorMap, warnings).forEach(function(r){
      if (!map[r.email]) map[r.email] = { name:r.name, tasks:[] };
      var already = map[r.email].tasks.some(function(x){ return x.id===t.id && x.kind===t.kind; });
      if (!already) map[r.email].tasks.push(t);
    });
  });
  return map;
}

/* За една задача - кои обекти (от нейния target_stores, или всички обекти
   ако е за всички) са изпълнили/отложили/все още чакат. Сравнява item_id+kind
   заедно - обикновена и постоянна задача пазят completion-ите си в една и
   съща таблица с различни ID колони, но теоретично биха могли да съвпаднат. */
function taskStoreBreakdown(task, comps, allStores){
  var scope = (task.target_stores && task.target_stores.length) ? task.target_stores : allStores;
  /* Изключените за седмицата обекти не са в обхвата — нито „изпълнили",
     нито „не са изпълнили". Същото правило като 'na' в reportBuildSummary. */
  if (task.skip_stores && task.skip_stores.length) {
    scope = scope.filter(function(s){ return task.skip_stores.indexOf(s) < 0; });
  }
  var done=[], postponed=[], pending=[], movedAway=[], notApplicable=[];
  var taskKind = task.kind||'regular';
  /* Същият предикат като процента в общия отчет. Дотук съвпадението беше
     само item_id+kind+store_name - обект, отметнал задачата преди месец,
     излизаше като „изпълнил я" тази седмица. Прозорецът се закача на
     задачата в collectWeeklyRoutingData; ако липсва (стар повикващ), полетата
     са null и reportItemMatchesComp се държи както преди. */
  var matcher = { id:task.id, kind:taskKind, date:task.date||null,
                  dateFrom:task.dateFrom||null, dateTo:task.dateTo||null };
  /* „🚫 Не се отнася за нас" — обектът ИЗЛИЗА от обхвата, както изключеният
     за седмицата, но се изброява ОТДЕЛНО, с причината. Съпоставянето е по
     задачата, не по датата: редът носи деня на ЗАЯВЯВАНЕТО (виж bulNaComp в
     bulletin.js), а прозорецът идва от заявката към базата. */
  (comps||[]).forEach(function(x){
    if (x.status!=='not_applicable') return;
    if (x.item_id!==task.id || (x.kind||'regular')!==taskKind) return;
    if (scope.indexOf(x.store_name) < 0) return;
    if (notApplicable.some(function(n){ return n.store===x.store_name; })) return;
    notApplicable.push({ store:x.store_name, comment:x.comment||'',
                         on:x.completion_date?String(x.completion_date).slice(0,10):null });
  });
  if (notApplicable.length) {
    scope = scope.filter(function(s){
      return !notApplicable.some(function(n){ return n.store===s; });
    });
  }
  scope.forEach(function(s){
    /* В диапазон един обект може да има повече от едно отмятане (отложил
       във вторник, изпълнил в четвъртък). „Изпълнено" печели - същото,
       което прави reportBuildSummary, като брои doneComps отделно. Без
       този избор резултатът зависи от реда, в който PostgREST е върнал
       редовете. */
    /* ПРЕНЕСЕНО явяване. Картичката е за цяла СЕДМИЦА, затова решава новата
       дата спрямо нея, а не спрямо срока на задачата:
         · извън седмицата → обектът излиза от обхвата, както при изключване
           (броенето му е в другата седмица);
         · вътре в седмицата → остава тук, отметнат или отложен, със стрелка
           накъде е преместен.
       Проверката е ПРЕДИ съвпадението, защото пренесеният ред не съвпада с
       прозореца на собственото си явяване (денят му вече е друг). */
    var movedRow = comps.filter(function(x){ return x.store_name===s && reportCompMovedOff(matcher, x); })[0];
    if (movedRow) {
      var movedTo = String(movedRow.postponed_to).slice(0,10);
      var stillHere = !!task.weekFrom && !!task.weekTo && movedTo>=task.weekFrom && movedTo<=task.weekTo;
      if (!stillHere) { movedAway.push(s); return; }
      if (movedRow.status==='done') done.push({ store:s, comment:movedRow.comment||'', photos:movedRow.photos||[], files:movedRow.files||[] });
      else postponed.push({ store:s, comment:movedRow.comment||'', to:movedTo });
      return;
    }
    var mine = comps.filter(function(x){ return x.store_name===s && reportItemMatchesComp(matcher, x); });
    var c = mine.find(function(x){ return x.status==='done'; }) ||
            mine.find(function(x){ return x.status==='postponed'; }) || mine[0];
    if (c && c.status==='done') done.push({ store:s, comment:c.comment||'', photos:c.photos||[], files:c.files||[] });
    else if (c && c.status==='postponed') postponed.push({ store:s, comment:c.comment||'', to:(c.postponed_to?String(c.postponed_to).slice(0,10):null) });
    else pending.push(s);
  });
  if (movedAway.length) scope = scope.filter(function(s){ return movedAway.indexOf(s) < 0; });
  return { done:done, postponed:postponed, pending:pending, scope:scope, movedAway:movedAway,
           notApplicable:notApplicable };
}

function personalizedTaskCardHtml(task, comps, allStores){
  var bd = taskStoreBreakdown(task, comps, allStores);
  var srcIcon = (task.kind==='recurring') ? '🔁 ' : '';
  var h = '<div style="background:#F9FAFC;border-radius:8px;padding:12px 14px;margin-bottom:8px;">';
  h += '<div style="font-size:13px;font-weight:700;color:#1F2937;">'+srcIcon+esc(task.title)+'</div>';
  h += '<div style="font-size:11px;color:#6B7280;margin-top:2px;">'+bd.done.length+' от '+bd.scope.length+' обекта изпълнили</div>';
  /* Кой НЕ е изпълнил - точно това получателят търси първо, а дотук
     картичката казваше само числото. Имената са обикновен текст, без
     reportStoreLinkHtml: редът е изброяване, не покана да се отвори всеки
     обект поотделно. */
  if (bd.pending.length) {
    h += '<div style="font-size:11px;color:#B91C1C;margin-top:4px;">Не са изпълнили: '+
      bd.pending.map(function(s){ return esc(s); }).join(', ')+'</div>';
  }
  if (bd.postponed.length) {
    h += '<div style="margin-top:6px;">';
    bd.postponed.forEach(function(p){
      h += '<div style="font-size:11px;color:#92400e;">⏱ '+esc(p.store)+(p.to?' → '+esc(reportDM(p.to)):'')+(p.comment?': '+esc(p.comment):'')+'</div>';
    });
    h += '</div>';
  }
  /* „Не се отнася" — тези обекти ги НЯМА в „X от Y" горе, затова редът е
     задължителен: без него числото просто е по-малко и необяснимо. */
  if (bd.notApplicable && bd.notApplicable.length) {
    h += '<div style="margin-top:6px;">';
    bd.notApplicable.forEach(function(n){
      h += '<div style="font-size:11px;color:#6B7280;">🚫 Не се отнася: '+esc(n.store)+
        ' — '+esc(n.comment||'без причина')+'</div>';
    });
    h += '</div>';
  }
  /* Какво са казали и качили изпълнилите - смисълът на задачите от тип
     photo/file. Без този блок писмото свежда снимката до единица в „X от Y".
     Обект без коментар и без прикачени не заема ред. */
  var withContent = bd.done.filter(function(d){
    return d.comment || (d.photos && d.photos.length) || (d.files && d.files.length);
  });
  if (withContent.length) {
    h += '<div style="margin-top:8px;">';
    withContent.forEach(function(d){
      h += '<div style="padding:6px 0 0;margin-top:6px;border-top:1px solid #E5E9F0;">' +
        '<div style="font-size:12px;font-weight:600;color:#1F2937;">'+esc(d.store)+'</div>';
      if (d.comment) h += '<div style="font-size:12px;color:#4B5563;margin-top:2px;">💬 '+esc(d.comment)+'</div>';
      h += reportAttachmentsHtml(d.photos, d.files);
      h += '</div>';
    });
    h += '</div>';
  }
  h += '</div>';
  return h;
}
function personalizedSectionHtml(tasks, comps, allStores){
  if (!tasks.length) return '<div style="font-size:13px;color:#94a3b8;">Няма задачи, адресирани лично към теб тази седмица.</div>';
  var h = '<div>';
  tasks.forEach(function(t){ h += personalizedTaskCardHtml(t, comps, allStores); });
  h += '</div>';
  return h;
}

/* НЕ СЕ ВИКА ОТ ИНТЕРФЕЙСА. Бутонът „📬 Маршрутизация (тест)" в таб Днес
   беше махнат на 02.09.2026 (виж бележката при ADMIN_REPORTS в admin.js) —
   истинското изпращане го върши едж функцията send-routed-report по крон.

   Функцията остава нарочно, като ИЗТОЧНИК: send-routed-report носи копие
   на веригата под нея (collectWeeklyRoutingData → buildRecipientMap →
   taskStoreBreakdown → personalizedTaskCardHtml → reportAttachmentsHtml) и
   tests/report-edge-sync.test.js сверява копието срещу този файл. Изтрие ли
   се оригиналът, тестът не пада с „разминаване" — той губи с какво да
   сравнява, и едж функцията остава без огледало.

   Тестов режим — изчислява реалната маршрутизация, но ВСИЧКИ имейли отиват
   на testEmail (по един за всеки резолвнат получател), с надпис за кого е
   било предназначено. */
function sendWeeklyReportRouted(testEmail){
  if (!testEmail) { toast('Въведи имейл','#dc2626'); return; }
  toast('⏳ Изчислявам маршрутизацията...');
  collectWeeklyRoutingData(function(data){
    if (!data) { toast('Грешка при зареждане','#dc2626'); return; }
    if (!data.tasks.length) { toast('Няма задачи с зададени групи за докладване тази седмица'); return; }
    var map = buildRecipientMap(data.tasks, data.groupUsers, data.creatorMap);
    var emails = Object.keys(map);
    if (!emails.length) { toast('Няма разрешени получатели — провери групите на задачите','#dc2626'); return; }
    var sent = 0, total = emails.length;
    emails.forEach(function(email){
      var rec = map[email];
      var body = personalizedSectionHtml(rec.tasks, data.comps, data.stores);
      /* Седмицата се изписва в шапката - иначе получателят няма как да
         разбере кой период описват картичките, а точно това беше сбъркано. */
      var html = reportEmailShell('📬 Твоите задачи — '+(data.weekLabel||'')+' (ТЕСТ)', 'Предназначено за: '+rec.name+' ('+email+')', body,
        'Тестов режим — реално изпратено до '+testEmail+', не до истинския получател');
      sendEmail(testEmail, '📬 [ТЕСТ за '+rec.name+'] Седмичен репорт по задачи', html).then(function(res){
        sent++;
        if (!res.ok) { toast('❌ Грешка за '+rec.name,'#dc2626'); }
        if (sent===total) toast('✅ '+total+' тестови репорта изпратени на '+testEmail);
      });
    });
  });
}

/* ═══════ МИНУСИ — ПОВТАРЯЩИ СЕ АРТИКУЛИ (minus_multi) ═══════════════
   Понеделник 11:00 по София (до 30.10.2026 — 08:00, преди качването на петък–неделя),
   body {"type":"minus_multi"}: писмо на получател (от v62) до
   report_recipients с active=true и minus_multi=true и до регионалните по
   assigned_stores ∩ minus_stores (от 06.11.2026, reportMinusMultiPlan) (Теодор 27.10.2026,
   решения на Тенчо 27.10). Обхват — последните D дни към неделята ПРЕДИ
   деня на пращането (опорният ден идва отвън: refISO), само обектите от
   app_settings.minus_stores. Артикул влиза, ако за обект + материал има C
   или повече реда 955 с posting_date в [ref − (D − 1); ref] — правилото
   „многократен минус" от minusi.js (minus_multi_count / minus_multi_days,
   липсва / невалидно → 3 и 30) — И поне един от тях е в седмицата на
   отчета [ref − 6; ref] (пн–нд; от 09.12.2026, решение на Тенчо по писмото
   на Миглена от 07.12: артикул, по който обектът вече е взел мерки, не
   излиза седмици наред). Броят и датите — за целия прозорец от D дни;
   жокерът „×N за 30 дни" в minusi.js — без промяна. По обект → артикул: код, описание, брой,
   датите, становището (последното непразно action в прозореца) или червено
   „няма становище". Нула артикули → един ред „Няма артикул с минус през
   седмицата дд.мм–дд.мм и C+ минуса за D дни" — писмото тръгва, за да се вижда, че е минало. Непълни движения →
   cb(null): по-добре без писмо, отколкото с грешен списък. Без суми.
   Функциите от REPORT_MINUS_MULTI_COUNT до reportMinusMultiShouldSend са
   еднакви в report.js и send-scheduled-report (tests/report-edge-sync.test.js). */
var REPORT_MINUS_MULTI_COUNT = 3;
var REPORT_MINUS_MULTI_DAYS = 30;
function reportMinusMultiPosInt(v, def){
  var s = String(v == null ? '' : v).trim();
  if (!/^\d+$/.test(s)) return def;
  var n = parseInt(s, 10);
  return n >= 1 ? n : def;
}
/* 'yyyy-mm-dd' ± n дни, без часова зона (UTC аритметика). */
function reportMinusMultiAddDays(iso, n){
  var p = String(iso).split('-');
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}
/* Неделята ПРЕДИ todayISO (в понеделник — вчера; в неделя — предишната). */
function reportMinusMultiRefSunday(todayISO){
  var p = String(todayISO).split('-');
  var dow = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
  return reportMinusMultiAddDays(todayISO, -(dow === 0 ? 7 : dow));
}
function reportMinusMultiDM(iso){ var s = String(iso || ''); return s.slice(8, 10) + '.' + s.slice(5, 7); }
/* „Клиентска поръчка" (Теодор 09–11.11.2026, Тенчо 11.11): минус с причина, чийто
   minus_reasons.requires_note е true — по флага, не по id / етикет. Без причина —
   НЕ е клиентска поръчка. → { id: true } */
function reportMinusMultiCoIds(reasons){
  var out = {};
  (Array.isArray(reasons) ? reasons : []).forEach(function(r){ if (r && r.id != null && r.requires_note === true) out[String(r.id)] = true; });
  return out;
}
function reportMinusMultiIsCo(m, coIds){
  return !!m && m.reason_id !== null && m.reason_id !== undefined && m.reason_id !== '' && !!coIds[String(m.reason_id)];
}
/* „Повтарящи се по клиентски поръчки" — отделна секция: само минусите с клиентска
   поръчка, C+ за D дни по обект + материал (същият прозорец и праг); вместо
   становище — бележките им (номер / дата), без „без становище". Артикул с двата
   вида минуси може да е и тук, и в основната секция, всяка със свой брой.
   От 09.12.2026 — същото правило като основната: поне един клиентски 955 в
   седмицата на отчета [ref − 6; ref]; броят и датите — за целия прозорец. */
function reportMinusMultiCoGroup(rows, stores, count, days, refISO, reasons){
  var coIds = reportMinusMultiCoIds(reasons);
  var fromISO = reportMinusMultiAddDays(refISO, -(days - 1));
  var weekISO = reportMinusMultiAddDays(refISO, -6);
  var groups = {}, order = [];
  (Array.isArray(rows) ? rows : []).slice().sort(function(a, b){
    return String(a.posting_date).localeCompare(String(b.posting_date)) ||
      String(a.mat_doc).localeCompare(String(b.mat_doc), undefined, { numeric: true }) ||
      String(a.doc_item).localeCompare(String(b.doc_item), undefined, { numeric: true });
  }).forEach(function(m){
    if (!m || String(m.mvt_type) !== '955' || !reportMinusMultiIsCo(m, coIds)) return;
    var dt = String(m.posting_date || '').slice(0, 10);
    if (dt < fromISO || dt > refISO || stores.indexOf(m.store_name) < 0) return;
    var k = m.store_name + '\u0001' + m.material;
    if (!groups[k]) { groups[k] = { store: m.store_name, material: String(m.material), desc: '', dates: [], notes: [] }; order.push(k); }
    var g = groups[k];
    if (m.material_desc) g.desc = m.material_desc;
    g.dates.push(dt);
    var n = String(m.note || '').trim();
    if (n && g.notes.indexOf(n) < 0) g.notes.push(n);
  });
  var out = { stores: [], total: 0 };
  stores.forEach(function(s){
    var items = order.map(function(k){ return groups[k]; }).filter(function(g){ return g.store === s && g.dates.length >= count && g.dates.some(function(dt){ return dt >= weekISO; }); });
    if (!items.length) return;
    items.sort(function(a, b){ return b.dates.length - a.dates.length || a.material.localeCompare(b.material, undefined, { numeric: true }); });
    out.stores.push({ store: s, items: items });
    out.total += items.length;
  });
  return out;
}
function reportMinusMultiCoHtml(c){
  if (!c) return '';
  var th = function(t){ return '<th style="padding:6px;font-size:11px;font-weight:700;color:#475569;text-align:left;border-bottom:2px solid #e2e8f0;">' + t + '</th>'; };
  var td = function(h, extra){ return '<td style="padding:6px;font-size:12px;color:#1e293b;vertical-align:top;border-bottom:1px solid #eef1f6;overflow-wrap:anywhere;word-break:break-word;' + (extra || '') + '">' + h + '</td>'; };
  var h = '<div class="mm-co" style="font-size:13px;font-weight:700;color:#1E2761;margin:22px 0 4px;padding-top:12px;border-top:2px solid #e2e8f0;">Повтарящи се по клиентски поръчки</div>';
  if (!c.total) return h + '<div class="mm-co-empty" style="font-size:12px;color:#64748b;">Няма артикул с повтарящи се минуси по клиентски поръчки.</div>';
  h += '<div style="font-size:12px;color:#475569;margin-bottom:6px;">Артикули: <b>' + c.total + '</b></div>';
  c.stores.forEach(function(s){
    h += '<div class="mm-co-store" style="font-size:13px;font-weight:700;color:#1E2761;margin:12px 0 4px;">' + esc(s.store) + ' (' + s.items.length + ')</div>';
    h += '<table style="width:100%;border-collapse:collapse;"><tr>' + th('Код') + th('Описание') + th('Брой') + th('Дати') + th('Поръчки') + '</tr>';
    s.items.forEach(function(g){
      h += '<tr class="mm-co-item">' + td(esc(g.material), 'white-space:nowrap;') + td(esc(g.desc)) +
        td(String(g.dates.length), 'text-align:center;font-weight:700;') + td(g.dates.map(reportMinusMultiDM).join(', ')) +
        td(g.notes.length ? esc(g.notes.join('; ')) : '<span style="color:#94a3b8;">—</span>') + '</tr>';
    });
    h += '</table>';
  });
  return h;
}
/* Чисто групиране, без заявки. rows — 955 в прозореца (всякакъв ред). reasons
   (по желание) — minus_reasons с requires_note: минусите с клиентска поръчка НЕ
   влизат тук (11.11.2026) — те са в reportMinusMultiCoGroup. */
function reportMinusMultiGroup(rows, stores, count, days, refISO, reasons){
  var coIds = reportMinusMultiCoIds(reasons);
  var fromISO = reportMinusMultiAddDays(refISO, -(days - 1));
  /* Седмицата на отчета пн–нд (09.12.2026): артикулът влиза само с 955 в нея. */
  var weekISO = reportMinusMultiAddDays(refISO, -6);
  var cmp = function(a, b){
    return String(a.posting_date).localeCompare(String(b.posting_date)) ||
      String(a.mat_doc).localeCompare(String(b.mat_doc), undefined, { numeric: true }) ||
      String(a.doc_item).localeCompare(String(b.doc_item), undefined, { numeric: true });
  };
  var groups = {}, order = [];
  (Array.isArray(rows) ? rows : []).slice().sort(cmp).forEach(function(m){
    if (!m || String(m.mvt_type) !== '955' || reportMinusMultiIsCo(m, coIds)) return;
    var dt = String(m.posting_date || '').slice(0, 10);
    if (dt < fromISO || dt > refISO || stores.indexOf(m.store_name) < 0) return;
    var k = m.store_name + '\u0001' + m.material;
    if (!groups[k]) { groups[k] = { store: m.store_name, material: String(m.material), desc: '', dates: [], action: '' }; order.push(k); }
    var g = groups[k];
    if (m.material_desc) g.desc = m.material_desc;
    g.dates.push(dt);
    if (String(m.action || '').trim()) g.action = String(m.action).trim();
  });
  var out = { from: fromISO, weekFrom: weekISO, ref: refISO, count: count, days: days, allStores: stores.slice(), stores: [], total: 0, noStatement: 0 };
  stores.forEach(function(s){
    var items = order.map(function(k){ return groups[k]; }).filter(function(g){
      return g.store === s && g.dates.length >= count && g.dates.some(function(dt){ return dt >= weekISO; });
    });
    if (!items.length) return;
    items.sort(function(a, b){ return b.dates.length - a.dates.length || a.material.localeCompare(b.material, undefined, { numeric: true }); });
    out.stores.push({ store: s, items: items });
    out.total += items.length;
    items.forEach(function(g){ if (!g.action) out.noStatement++; });
  });
  return out;
}
/* „Минуси за седмицата" (Теодор 29.10.2026, сесия minusi-weekly-count): брой 955
   по обект за седмицата пн–нд, завършваща в refISO, и за предходната. 956 не се
   брои. lastDate — max(posting_date) на обекта от подадените редове (всякакъв вид
   движение). Промяна в % — (сегашна − предходна) / предходна, цяло, със знак;
   предходна 0 → „—". Чисто, без заявки. */
function reportMinusMultiPct(cur, prev){
  if (!(prev > 0)) return '—';
  var p = Math.round((cur - prev) / prev * 100);
  return p > 0 ? '+' + p + '%' : p < 0 ? '\u2212' + (-p) + '%' : '0%';
}
function reportMinusMultiWeekTotal(rows){
  var cur = 0, prev = 0, last = '';
  rows.forEach(function(r){ cur += r.cur; prev += r.prev; if (r.lastDate && r.lastDate > last) last = r.lastDate; });
  return { cur: cur, prev: prev, pct: reportMinusMultiPct(cur, prev), lastDate: last || null };
}
function reportMinusMultiWeek(rows, stores, refISO){
  var from = reportMinusMultiAddDays(refISO, -6), prevFrom = reportMinusMultiAddDays(refISO, -13), prevTo = reportMinusMultiAddDays(refISO, -7);
  var by = {};
  stores.forEach(function(s){ by[s] = { store: s, cur: 0, prev: 0, pct: '—', lastDate: null }; });
  (Array.isArray(rows) ? rows : []).forEach(function(m){
    if (!m || !by[m.store_name]) return;
    var r = by[m.store_name], dt = String(m.posting_date || '').slice(0, 10);
    if (!dt) return;
    if (!r.lastDate || dt > r.lastDate) r.lastDate = dt;
    if (String(m.mvt_type) !== '955') return;
    if (dt >= from && dt <= refISO) r.cur++;
    else if (dt >= prevFrom && dt <= prevTo) r.prev++;
  });
  var list = stores.map(function(s){ var r = by[s]; r.pct = reportMinusMultiPct(r.cur, r.prev); return r; });
  return { from: from, to: refISO, prevFrom: prevFrom, prevTo: prevTo, rows: list, total: reportMinusMultiWeekTotal(list) };
}
function reportMinusMultiWeekHtml(w){
  if (!w || !w.rows || !w.rows.length) return '';
  var th = function(t, a){ return '<th style="padding:6px;font-size:11px;font-weight:700;color:#475569;text-align:' + (a || 'left') + ';border-bottom:2px solid #e2e8f0;">' + t + '</th>'; };
  var td = function(h, extra){ return '<td style="padding:6px;font-size:12px;color:#1e293b;border-bottom:1px solid #eef1f6;' + (extra || '') + '">' + h + '</td>'; };
  var c = 'text-align:center;';
  var h = '<div class="mm-week-title" style="font-size:13px;font-weight:700;color:#1E2761;margin:0 0 4px;">Минуси за седмицата ' +
    reportMinusMultiDM(w.from) + '–' + reportMinusMultiDM(w.to) + '</div>';
  h += '<table class="mm-week" style="width:100%;border-collapse:collapse;"><tr>' + th('Обект') +
    th('Седмица ' + reportMinusMultiDM(w.from) + '–' + reportMinusMultiDM(w.to), 'center') +
    th('Предходна ' + reportMinusMultiDM(w.prevFrom) + '–' + reportMinusMultiDM(w.prevTo), 'center') + th('Промяна', 'center') + '</tr>';
  w.rows.forEach(function(r){
    h += '<tr class="mm-week-row">' + td(esc(r.store)) + td(String(r.cur), c + 'font-weight:700;') + td(String(r.prev), c) + td(r.pct, c) + '</tr>';
  });
  var t = w.total || reportMinusMultiWeekTotal(w.rows);
  h += '<tr class="mm-week-total">' + td('Общо', 'font-weight:700;') + td(String(t.cur), c + 'font-weight:700;') + td(String(t.prev), c + 'font-weight:700;') + td(t.pct, c + 'font-weight:700;') + '</tr></table>';
  h += '<div class="mm-week-data" style="font-size:11px;color:#94a3b8;margin:4px 0 16px;">Данни до ' +
    (t.lastDate ? reportMinusMultiDM(t.lastDate) : '—') + ' (последна дата на движение в портала)</div>';
  return h;
}
/* „Общи проблеми в няколко обекта" (Теодор 29.10.2026, сесия minusi-common-problems):
   същият прозорец като повтарящите се, само 955 и само обектите от minus_stores.
   items — материал с минус в 2+ обекта (брой обекти, брой минуси, обектите в реда на
   minus_stores); reasons — попълнена причина (reason_id) в 2+ обекта. Подредба: брой
   обекти ↓, после брой минуси / редове ↓. reasons (аргументът) — [{ id, label }] от
   minus_reasons. Чисто, без заявки. Само за получател без обхват
   (reportMinusMultiForStores). Без суми. */
function reportMinusMultiCommon(rows, stores, days, refISO, reasons){
  var fromISO = reportMinusMultiAddDays(refISO, -(days - 1));
  var lbl = {}, mats = {}, rsn = {};
  /* Минусите с клиентска поръчка не се броят нито в артикулите, нито в причините
     (Теодор 09.11.2026). */
  var coIds = reportMinusMultiCoIds(reasons);
  (Array.isArray(reasons) ? reasons : []).forEach(function(r){ if (r && r.id != null) lbl[String(r.id)] = String(r.label || ''); });
  (Array.isArray(rows) ? rows : []).forEach(function(m){
    if (!m || String(m.mvt_type) !== '955' || reportMinusMultiIsCo(m, coIds)) return;
    var dt = String(m.posting_date || '').slice(0, 10);
    if (dt < fromISO || dt > refISO || stores.indexOf(m.store_name) < 0) return;
    var mk = String(m.material);
    var g = mats[mk] || (mats[mk] = { material: mk, desc: '', n: 0, seen: {} });
    g.n++; g.seen[m.store_name] = 1;
    if (m.material_desc) g.desc = m.material_desc;
    if (m.reason_id === null || m.reason_id === undefined || m.reason_id === '') return;
    var rk = String(m.reason_id);
    var r = rsn[rk] || (rsn[rk] = { id: rk, label: lbl[rk] || ('причина #' + rk), n: 0, seen: {} });
    r.n++; r.seen[m.store_name] = 1;
  });
  var multi = function(map){
    return Object.keys(map).map(function(k){
      var g = map[k];
      g.stores = stores.filter(function(s){ return g.seen[s]; });
      delete g.seen;
      return g;
    }).filter(function(g){ return g.stores.length >= 2; });
  };
  var items = multi(mats).sort(function(a, b){ return b.stores.length - a.stores.length || b.n - a.n || a.material.localeCompare(b.material, undefined, { numeric: true }); });
  var rs = multi(rsn).sort(function(a, b){ return b.stores.length - a.stores.length || b.n - a.n || a.label.localeCompare(b.label); });
  return { from: fromISO, ref: refISO, days: days, items: items, reasons: rs };
}
function reportMinusMultiCommonHtml(c){
  if (!c) return '';
  var th = function(t, a){ return '<th style="padding:6px;font-size:11px;font-weight:700;color:#475569;text-align:' + (a || 'left') + ';border-bottom:2px solid #e2e8f0;">' + t + '</th>'; };
  var td = function(h, extra){ return '<td style="padding:6px;font-size:12px;color:#1e293b;vertical-align:top;border-bottom:1px solid #eef1f6;overflow-wrap:anywhere;word-break:break-word;' + (extra || '') + '">' + h + '</td>'; };
  var empty = function(n, t){ return '<tr class="mm-common-empty"><td colspan="' + n + '" style="padding:6px;font-size:12px;color:#94a3b8;border-bottom:1px solid #eef1f6;">' + t + '</td></tr>'; };
  var sub = function(t){ return '<div style="font-size:12px;font-weight:700;color:#475569;margin:10px 0 4px;">' + t + '</div>'; };
  var c2 = 'text-align:center;';
  var h = '<div class="mm-common" style="font-size:13px;font-weight:700;color:#1E2761;margin:22px 0 4px;padding-top:12px;border-top:2px solid #e2e8f0;">Общи проблеми в няколко обекта (за ' +
    c.days + ' дни, до нд ' + reportMinusMultiDM(c.ref) + ')</div>';
  h += sub('Артикули с минус в 2+ обекта');
  h += '<table class="mm-common-items" style="width:100%;border-collapse:collapse;"><tr>' + th('Материал') + th('Описание') + th('Обекти', 'center') + th('Минуси', 'center') + th('Обектите') + '</tr>';
  if (!c.items.length) h += empty(5, 'Няма артикул с минус в повече от един обект.');
  c.items.forEach(function(g){
    h += '<tr class="mm-common-item">' + td(esc(g.material), 'white-space:nowrap;') + td(esc(g.desc)) + td(String(g.stores.length), c2 + 'font-weight:700;') +
      td(String(g.n), c2) + td(esc(g.stores.join(', '))) + '</tr>';
  });
  h += '</table>' + sub('Причини в 2+ обекта');
  h += '<table class="mm-common-reasons" style="width:100%;border-collapse:collapse;"><tr>' + th('Причина') + th('Редове', 'center') + th('Обекти', 'center') + th('Обектите') + '</tr>';
  if (!c.reasons.length) h += empty(4, 'Няма причина, повторена в повече от един обект.');
  c.reasons.forEach(function(r){
    h += '<tr class="mm-common-reason">' + td(esc(r.label)) + td(String(r.n), c2) + td(String(r.stores.length), c2 + 'font-weight:700;') + td(esc(r.stores.join(', '))) + '</tr>';
  });
  return h + '</table>';
}
/* ═══════ МИНУСИ С ОТВОРЕНА РАЗЛИКА (minusi-open-diff-weekly, 19.11.2026) ═══
   Стъпка 3 от 3 по искането на Теодор (18–19.11): в понеделничното писмо —
   по обект, ред на код (уникален код с поне един ред 955 на обекта, закрит
   или не — както знакът в таб Минуси): код · описание · минус от (най-ранният
   955 по кода) · и за всяка НЕприключена разлика по кода (sdIsClosed): дата на
   бланката · вид · статус с надписа от Разлики · ход · коментарите от реда.
   Влизат ВСИЧКИ неприключени разлики, не само с ход на обекта.
   Ход: 'store' = А ∪ Б (sdStoreMustAct ИЛИ bulDiffStoreWaiting — правилото на
   известието bulletin-notify v27); иначе за междускладов ред — правилото на
   sdInterstoreTurn (stock-differences.js): насочен (reportDiffIsRouted) → ЦО
   или регионалния (damaged), отворена размяна → „по размяната", без отговор
   на склада / „Ще се изпрати" / return + „пуснато в SAP" → склад, sent /
   sent_sap без отговор → „на път" (стоката е тръгнала; не е ход на обекта по
   решението от 04.11), return + „няма наличност" → ЦО; всичко останало
   (доставчик, грешен прием, непознато) → офис. sdIsClosed, sdStoreMustAct,
   sdStatusWords, bulDiffStoreWaiting и SD_STATUS_NEW_LABEL са в портала
   глобални (stock-differences.js / bulletin.js), а в send-scheduled-report —
   копия (tests/report-edge-sync.test.js, tests/minusi-open-diff-weekly.test.js).
   Коментарите — полетата, които Разлики показва по реда: comment (обектът при
   подаване), store_response_comment (обектът при отговор), resolution_comment
   („Коментар контролер" — офисът), warehouse_comment (складът).
   Грешка при четене → { error: true }: червен ред в писмото, писмото тръгва. */
var REPORT_MINUS_OD_DIR = { interstore: 'междускладова', supplier: 'доставчик', wrong_receipt: 'грешен прием' };
var REPORT_MINUS_OD_TURN = { store: 'обект', warehouse: 'склад', co: 'офис', regional: 'регионален', swap: 'по размяната', transit: 'на път' };
function reportMinusOdTurn(l, swaps, store){
  if (!l) return 'co';
  if (sdStoreMustAct(l) || bulDiffStoreWaiting([l], swaps, store).length > 0) return 'store';
  var rep = l.differences_reports || {};
  if (rep.direction !== 'interstore') return 'co';
  if (reportDiffIsRouted(l)) return String(l.difference_category || '') === 'damaged' ? 'regional' : 'co';
  if (l.to_co_at) return 'co';
  var open = (Array.isArray(swaps) ? swaps : []).some(function(s){
    return s && s.status !== 'closed' && (String(s.from_line_id) === String(l.id) || String(s.to_line_id) === String(l.id));
  });
  if (open) return 'swap';
  var w = String(l.warehouse_response || ''), s = String(l.store_response || '');
  if (!w) return 'warehouse';
  if (w === 'will_send' && !s) return 'warehouse';
  if ((w === 'sent' || w === 'sent_sap') && !s) return 'transit';
  if (w === 'return' && s === 'sap_done') return 'warehouse';
  if (w === 'send_back' && s === 'sent_back') return 'warehouse';
  return 'co';
}
/* Надписът на статуса — като баджа на реда в Разлики (sdRowStatusBadge), без цвят. */
function reportMinusOdStatus(l, dir){
  if (!l) return '';
  if (l.status === 'new') return SD_STATUS_NEW_LABEL;
  if (l.status === 'received') return '📬 ПРИЕТА';
  if (sdIsCompleted(l)) return '🏁 ПРИКЛЮЧЕНА';
  var w = sdStatusWords(l.type, dir);
  return sdIsTaken(l) ? w.tIcon + ' ' + w.taken.toUpperCase() : w.pIcon + ' ' + w.pending.toUpperCase();
}
function reportMinusOdComments(l){
  var out = [];
  var add = function(who, v){ var t = String(v == null ? '' : v).trim(); if (t) out.push(who + ': ' + t); };
  if (!l) return out;
  add('Обект', l.comment);
  add('Обект (отговор)', l.store_response_comment);
  add('Офис', l.resolution_comment);
  add('Склад', l.warehouse_comment);
  return out;
}
/* Чисто: minusRows — 955 на обектите (всички дати), lines — редове от Разлики с
   вградената бланка, swaps — stock_diff_swaps. → { stores: [{ store, items }], total } */
function reportMinusOdGroup(minusRows, lines, swaps, stores){
  var ms = Array.isArray(stores) ? stores : [];
  var codes = {};
  (Array.isArray(minusRows) ? minusRows : []).forEach(function(m){
    if (!m || String(m.mvt_type) !== '955' || ms.indexOf(m.store_name) < 0) return;
    var c = String(m.material == null ? '' : m.material).trim();
    if (!c) return;
    var by = codes[m.store_name] || (codes[m.store_name] = {});
    var g = by[c] || (by[c] = { code: c, desc: '', minusFrom: null, diffs: [] });
    var dt = String(m.posting_date || '').slice(0, 10);
    if (dt && (!g.minusFrom || dt < g.minusFrom)) g.minusFrom = dt;
    if (m.material_desc && !g.desc) g.desc = m.material_desc;
  });
  (Array.isArray(lines) ? lines : []).forEach(function(l){
    if (!l || sdIsClosed(l)) return;
    var g = (codes[l.store_name] || {})[String(l.material_code == null ? '' : l.material_code).trim()];
    if (!g) return;
    var rep = l.differences_reports || {};
    var dir = rep.direction || 'supplier';
    if (!g.desc && l.material_name) g.desc = l.material_name;
    g.diffs.push({ id: l.id, date: rep.doc_date ? String(rep.doc_date).slice(0, 10) : (l.created_at ? String(l.created_at).slice(0, 10) : null),
      dir: dir, status: reportMinusOdStatus(l, dir), turn: reportMinusOdTurn(l, swaps, l.store_name), comments: reportMinusOdComments(l) });
  });
  var out = { stores: [], total: 0 };
  ms.forEach(function(s){
    var by = codes[s] || {};
    var items = Object.keys(by).map(function(k){ return by[k]; }).filter(function(g){ return g.diffs.length > 0; });
    if (!items.length) return;
    items.forEach(function(g){ g.diffs.sort(function(a, b){ return String(a.date || '').localeCompare(String(b.date || '')) || String(a.id).localeCompare(String(b.id)); }); });
    items.sort(function(a, b){ return String(a.minusFrom || '').localeCompare(String(b.minusFrom || '')) || a.code.localeCompare(b.code, undefined, { numeric: true }); });
    out.stores.push({ store: s, items: items });
    out.total += items.length;
  });
  return out;
}
function reportMinusOdHtml(od){
  if (!od) return '';
  var title = '<div class="mm-od" style="font-size:13px;font-weight:700;color:#1E2761;margin:22px 0 4px;padding-top:12px;border-top:2px solid #e2e8f0;">Минуси с отворена разлика</div>';
  if (od.error) return title + '<div class="mm-od-err" style="font-size:12px;font-weight:700;color:#C0392B;">⚠️ Разликите не се заредиха</div>';
  if (!od.total) return '';
  var th = function(t){ return '<th style="padding:6px;font-size:11px;font-weight:700;color:#475569;text-align:left;border-bottom:2px solid #e2e8f0;">' + t + '</th>'; };
  var td = function(h, extra){ return '<td style="padding:6px;font-size:12px;color:#1e293b;vertical-align:top;border-bottom:1px solid #eef1f6;overflow-wrap:anywhere;word-break:break-word;' + (extra || '') + '">' + h + '</td>'; };
  var lines = function(g, f){ return g.diffs.map(f).join('<br>'); };
  var h = title + '<div style="font-size:12px;color:#475569;margin-bottom:6px;">Артикули с минус и неприключена разлика: <b>' + od.total + '</b></div>';
  od.stores.forEach(function(s){
    h += '<div class="mm-od-store" style="font-size:13px;font-weight:700;color:#1E2761;margin:12px 0 4px;">' + esc(s.store) + ' (' + s.items.length + ')</div>';
    h += '<table style="width:100%;border-collapse:collapse;"><tr>' + th('Код') + th('Описание') + th('Минус от') + th('Разлика от') + th('Вид') + th('Статус') + th('Ход') + th('Коментар') + '</tr>';
    s.items.forEach(function(g){
      h += '<tr class="mm-od-item">' + td(esc(g.code), 'white-space:nowrap;') + td(esc(g.desc)) +
        td(g.minusFrom ? reportMinusMultiDM(g.minusFrom) + '.' + g.minusFrom.slice(0, 4) : '—', 'white-space:nowrap;') +
        td(lines(g, function(d){ return d.date ? reportMinusMultiDM(d.date) + '.' + d.date.slice(0, 4) : '—'; }), 'white-space:nowrap;') +
        td(lines(g, function(d){ return esc(REPORT_MINUS_OD_DIR[d.dir] || d.dir); })) +
        td(lines(g, function(d){ return esc(d.status); })) +
        td(lines(g, function(d){ return '<span class="mm-od-turn" style="' + (d.turn === 'store' ? 'color:#dc2626;font-weight:700;' : '') + '">' + esc(REPORT_MINUS_OD_TURN[d.turn] || d.turn) + '</span>'; })) +
        td(lines(g, function(d){ return d.comments.length ? esc(d.comments.join(' · ')) : '<span style="color:#94a3b8;">—</span>'; })) + '</tr>';
    });
    h += '</table>';
  });
  return h;
}
/* Трите четения на секцията — грешка или непълно → { error: true }, не null:
   писмото тръгва с червен ред. */
function collectMinusOdData(stores, cb){
  if (!stores || !stores.length) { cb({ stores: [], total: 0 }); return; }
  var inStores = '&store_name=in.(' + stores.map(function(s){ return encodeURIComponent('"' + s + '"'); }).join(',') + ')';
  var fail = function(){ cb({ error: true }); };
  reportGetAll('minus_movements', 'select=id,store_name,material,material_desc,mvt_type,posting_date&mvt_type=eq.955' + inStores + '&order=id.asc').then(function(mv){
    if (mv.partial) { fail(); return; }
    return reportGetAll('stock_differences', 'select=id,store_name,material_code,material_name,type,status,warehouse_response,store_response,difference_category,comment,store_response_comment,resolution_comment,warehouse_comment,created_at,to_co_at,differences_reports(store_name,reviewed,direction,doc_date)' +
      inStores + '&status=not.in.(' + SD_CLOSED_STATUSES.join(',') + ')&order=id.asc').then(function(ln){
      if (ln.partial) { fail(); return; }
      return reportGetAll('stock_diff_swaps', 'select=id,from_line_id,to_line_id,from_store,to_store,status&order=created_at.asc').then(function(sw){
        if (sw.partial) { fail(); return; }
        try { cb(reportMinusOdGroup(mv, ln, sw, stores)); } catch (e) { fail(); }
      });
    });
  }).catch(fail);
}
/* ═══════ ЦЕНОВИ РАЗЛИКИ (минус ↔ заметнат) (minusi-weekly-prices-stores, 23.11.2026) ═══
   Теодор 23.11, решение А на Тенчо: в писмото към офиса (и на регионалния — само
   своите обекти) — минусите 955 за седмицата на писмото [ref − 6; ref] с попълнен
   заметнат код, без клиентската поръчка (reportMinusMultiIsCo). Стойностите и
   разликата — с ФУНКЦИЯТА НА ОФИСА от таб Минуси (mnValRow: количество × цена;
   заметнат — само ако е ЕДИН код, mnRevRealCodes; разликата — от закръглените до
   2 знака), не второ правило, но по ЦЯЛОТО количество на минуса 955 (qty), не
   по незакрития остатък (решение на Тенчо 23.11: загубата от маркирането е при
   продажбата, независимо дали минусът после е закрит с 956). mnValRow чете
   r._rest — подава се копие на реда с _rest = qty; таб Минуси не се пипа (там
   остава остатъкът). Цени от product_catalog (VKP2, текущите, без история и без
   промо — цената към деня на продажба е етап 2).
   В браузъра това са оригиналите от minusi.js; в send-scheduled-report — копия
   (tests/report-edge-sync.test.js). mnValRow чете глобалния mnPrices — тук се
   подменя само за синхронното смятане и се връща (try/finally).
   Сумите — като реда „Общо“ в таба: всяка колона сбира редовете, в които я има.
   Без цена / няколко кода → в реда „няма цена“ / „няколко кода“ и не влизат
   в разликата; броят им стои над таблиците.
   ПРЕОЦЕНЕН код (Миглена 23.11: цената във VKP2 не е реалната — Петрич 8080018
   „ПРЕОЦ. СВЕЩНИК…“ 103,28 € срещу 1,99 € на каса) — минусът ИЛИ някой от
   заметнатите: редът е „няма цена (преоценен)“, не влиза нито в разликата,
   нито в сумите, брои се отделно („N реда с преоценен код — без цена“).
   Разпознаването — mnRevIsPreoc от темплейта за ревизия (описание „ПРЕОЦ“,
   category 'Преоценка', product_name „ПРЕОЦ“); глобалният mnRevCat се подменя
   за смятането като mnPrices. Таб Минуси НЕ е пипан.
   Грешка при четене → { error: true }: червен ред, писмото тръгва. */
var REPORT_MINUS_PRICE_BATCH = 150;
function reportMinusPriceSum(){ return { minus: 0, nMinus: 0, real: 0, nReal: 0, diff: 0, nDiff: 0, rows: 0, noPrice: 0, multi: 0, preoc: 0 }; }
function reportMinusPriceAdd(t, it){
  t.rows++;
  if (it.preoc) { t.preoc++; return; }
  if (it.minus != null) { t.minus += it.minus; t.nMinus++; }
  if (it.realVal != null) { t.real += it.realVal; t.nReal++; }
  if (it.diff != null) { t.diff += it.diff; t.nDiff++; }
  if (it.multi) t.multi++;
  else if (it.noMinus || it.noReal) t.noPrice++;
}
/* Чисто: movs — 955 на обектите (qty, uom, real_code, reason_id; 956 се пропускат);
   cat — { prices: { код: { price, unit } }, names: { код: име }, rev: { код: { name, cat } } (форматът на mnRevCat), at }. */
function reportMinusPriceGroup(movs, cat, stores, refISO, reasons){
  var ms = Array.isArray(stores) ? stores : [];
  var c = cat || {};
  var coIds = reportMinusMultiCoIds(reasons);
  var fromISO = reportMinusMultiAddDays(refISO, -6);
  var by = {};
  var keep = mnPrices, keepCat = mnRevCat;
  mnPrices = c.prices || {};
  mnRevCat = c.rev || {};
  try {
    (Array.isArray(movs) ? movs : []).forEach(function(r){
      if (!r || String(r.mvt_type) !== '955' || ms.indexOf(r.store_name) < 0) return;
      var d = String(r.posting_date || '').slice(0, 10);
      if (d < fromISO || d > refISO || !mnCoKey(r.real_code) || reportMinusMultiIsCo(r, coIds)) return;
      var qty = Number(r.qty) || 0;
      var v = mnValRow(Object.assign({}, r, { _rest: qty })), one = mnRealOne(r), mat = mnCoKey(r.material);
      var preoc = mnRevIsPreoc({ code: mat, desc: r.material_desc || '' }) ||
        mnRevRealCodes(mnCoKey(r.real_code)).some(function(x){ return mnRevIsPreoc({ code: x, desc: '' }); });
      (by[r.store_name] || (by[r.store_name] = [])).push({ id: r.id, date: d, material: mat, desc: r.material_desc || (c.names || {})[mat] || '',
        real: mnCoKey(r.real_code), realOne: one, realDesc: one ? ((c.names || {})[one] || '') : '', qty: qty, uom: r.uom || '',
        minus: preoc ? null : v.minus, realVal: preoc ? null : v.real, diff: preoc ? null : v.diff,
        minusWarn: preoc ? null : v.minusWarn || null, realWarn: preoc ? null : v.realWarn || null,
        noMinus: !preoc && !!v.noMinus, noReal: !preoc && !!v.noReal, multi: !preoc && !!v.realMulti, preoc: preoc });
    });
  } finally { mnPrices = keep; mnRevCat = keepCat; }
  var out = { from: fromISO, to: refISO, at: c.at || null, stores: [], total: reportMinusPriceSum() };
  ms.forEach(function(s){
    var items = by[s];
    if (!items || !items.length) return;
    items.sort(function(a, b){ return a.date.localeCompare(b.date) || a.material.localeCompare(b.material, undefined, { numeric: true }) || String(a.id).localeCompare(String(b.id)); });
    var sum = reportMinusPriceSum();
    items.forEach(function(it){ reportMinusPriceAdd(sum, it); reportMinusPriceAdd(out.total, it); });
    out.stores.push({ store: s, items: items, sum: sum });
  });
  return out;
}
/* Срязване по обекти (регионалният) — сборовете наново. */
function reportMinusPriceForStores(pr, stores){
  if (!pr || pr.error) return pr || null;
  var ss = (pr.stores || []).filter(function(s){ return stores.indexOf(s.store) >= 0; });
  var total = reportMinusPriceSum();
  ss.forEach(function(s){ s.items.forEach(function(it){ reportMinusPriceAdd(total, it); }); });
  return Object.assign({}, pr, { stores: ss, total: total });
}
function reportMinusPriceHtml(pr){
  if (!pr) return '';
  var title = '<div class="mm-pr" style="font-size:13px;font-weight:700;color:#1E2761;margin:22px 0 4px;padding-top:12px;border-top:2px solid #e2e8f0;">Ценови разлики (минус ↔ заметнат)</div>';
  if (pr.error) return title + '<div class="mm-pr-err" style="font-size:12px;font-weight:700;color:#C0392B;">⚠️ Цените не се заредиха</div>';
  var at = pr.at ? String(pr.at).slice(0, 10) : '';
  var h = title + '<div class="mm-pr-src" style="font-size:12px;color:#475569;margin-bottom:4px;">Цени от VKP2 към ' + (at ? reportMinusMultiDM(at) + '.' + at.slice(0, 4) : '—') +
    ', без промоции. Стойност = количеството на минуса (955) × продажната цена, закръглено както в таб Минуси. Седмица ' +
    reportMinusMultiDM(pr.from) + '–' + reportMinusMultiDM(pr.to) + '.</div>';
  var t = pr.total || reportMinusPriceSum();
  if (!t.rows) return h + '<div class="mm-pr-empty" style="font-size:12px;color:#94a3b8;">Няма минус със заметнат код за седмицата.</div>';
  h += '<div class="mm-pr-count" style="font-size:12px;color:#475569;margin-bottom:6px;">Редове: <b>' + t.rows + '</b>' +
    (t.noPrice ? ' · без цена: <b class="mm-pr-noprice-n">' + t.noPrice + '</b>' : '') +
    (t.multi ? ' · с няколко заметнати кода: <b class="mm-pr-multi-n">' + t.multi + '</b>' : '') +
    (t.noPrice || t.multi ? ' (не влизат в разликата)' : '') + '</div>' +
    (t.preoc ? '<div class="mm-pr-preoc-n" style="font-size:12px;color:#b45309;margin-bottom:6px;"><b>' + t.preoc + '</b> ' + (t.preoc === 1 ? 'ред' : 'реда') +
      ' с преоценен код — без цена (цената във VKP2 не е реалната; не влизат в разликата и сумите)</div>' : '');
  var th = function(x, a){ return '<th style="padding:6px;font-size:11px;font-weight:700;color:#475569;text-align:' + (a || 'left') + ';border-bottom:2px solid #e2e8f0;">' + x + '</th>'; };
  var td = function(x, extra){ return '<td style="padding:6px;font-size:12px;color:#1e293b;vertical-align:top;border-bottom:1px solid #eef1f6;overflow-wrap:anywhere;word-break:break-word;' + (extra || '') + '">' + x + '</td>'; };
  var gray = function(x, cls){ return '<span class="' + cls + '" style="color:#94a3b8;font-size:11px;">' + x + '</span>'; };
  var eur = function(n, warn, none){
    if (n == null) return td(none || '—', 'text-align:right;');
    return td(esc(mnFmtEur(n)) + (warn ? '<div class="mm-pr-uom" title="' + escAttr(warn) + '" style="color:#b45309;font-size:11px;">⚠ мярка</div>' : ''), 'text-align:right;white-space:nowrap;');
  };
  var money = function(n, cnt){ return cnt ? esc(mnFmtEur(n)) : '—'; };
  var cellS = 'padding:6px;font-size:12px;font-weight:700;color:#1e293b;border-bottom:1px solid #eef1f6;';
  var tot = function(label, s){
    var cell = function(n, cnt){ return '<td style="' + cellS + 'text-align:right;white-space:nowrap;">' + money(n, cnt) + '</td>'; };
    return '<tr class="mm-pr-sum" style="background:#fff7ed;"><td colspan="3" style="' + cellS + 'text-align:right;">' + label + '</td>' +
      cell(s.minus, s.nMinus) + '<td colspan="2" style="' + cellS + '"></td>' + cell(s.real, s.nReal) + cell(s.diff, s.nDiff) + '</tr>';
  };
  pr.stores.forEach(function(s){
    h += '<div class="mm-pr-store" style="font-size:13px;font-weight:700;color:#1E2761;margin:12px 0 4px;">' + esc(s.store) + ' (' + s.items.length + ')</div>';
    h += '<table style="width:100%;border-collapse:collapse;"><tr>' + th('Код минус') + th('Описание') + th('К-во', 'right') + th('Стойност минус', 'right') +
      th('Заметнат код') + th('Описание') + th('Стойност заметнат', 'right') + th('Разлика (€)', 'right') + '</tr>';
    s.items.forEach(function(it){
      h += '<tr class="mm-pr-item">' + td(esc(it.material), 'white-space:nowrap;') + td(esc(it.desc)) +
        td(esc(mnFmtQty(it.qty) + (it.uom ? ' ' + it.uom : '')), 'text-align:right;white-space:nowrap;') +
        eur(it.minus, it.minusWarn, it.preoc ? gray('няма цена (преоценен)', 'mm-pr-preoc') : it.noMinus ? gray('няма цена', 'mm-pr-noprice') : '') +
        td(esc(it.real)) + td(esc(it.multi ? '' : it.realDesc)) +
        eur(it.realVal, it.realWarn, it.preoc ? gray('няма цена (преоценен)', 'mm-pr-preoc') : it.multi ? gray('няколко кода', 'mm-pr-multi') : (it.noReal ? gray('няма цена', 'mm-pr-noprice') : '')) +
        eur(it.diff, null, '') + '</tr>';
    });
    h += tot('Общо ' + esc(s.store), s.sum) + '</table>';
  });
  return h + '<div class="mm-pr-total" style="font-size:13px;font-weight:700;color:#1E2761;margin:12px 0 4px;padding:6px;background:#fff7ed;">Общо за седмицата: стойност минус ' +
    money(t.minus, t.nMinus) + ' · стойност заметнат ' + money(t.real, t.nReal) + ' · разлика <span class="mm-pr-total-diff">' + money(t.diff, t.nDiff) + '</span></div>';
}
/* Четенията на секцията: 955 на обектите за седмицата, после цените и имената на
   кодовете на седмицата, на порции, и датата на последното качване на VKP2. */
function collectMinusPriceData(stores, refISO, reasons, cb){
  if (!stores || !stores.length) { cb(reportMinusPriceGroup([], {}, [], refISO, reasons)); return; }
  var inStores = '&store_name=in.(' + stores.map(function(s){ return encodeURIComponent('"' + s + '"'); }).join(',') + ')';
  var fail = function(){ cb({ error: true }); };
  var fromISO = reportMinusMultiAddDays(refISO, -6);
  reportGetAll('minus_movements', 'select=id,store_name,material,material_desc,mvt_type,qty,uom,posting_date,real_code,reason_id' + inStores +
    '&mvt_type=eq.955&posting_date=gte.' + fromISO + '&posting_date=lte.' + refISO + '&order=id.asc').then(function(mv){
    if (mv.partial) { fail(); return; }
    var seen = {}, codes = [];
    var add = function(x){ x = mnCoKey(x); if (x && !seen[x]) { seen[x] = 1; codes.push(x); } };
    mv.forEach(function(m){
      var d = String(m.posting_date || '').slice(0, 10);
      if (String(m.mvt_type) !== '955' || d < fromISO || d > refISO || !mnCoKey(m.real_code)) return;
      add(m.material);
      mnRevRealCodes(mnCoKey(m.real_code)).forEach(add);
    });
    var parts = [];
    for (var i = 0; i < codes.length; i += REPORT_MINUS_PRICE_BATCH) parts.push(codes.slice(i, i + REPORT_MINUS_PRICE_BATCH));
    return Promise.all(parts.map(function(p){
      return reportGetAll('product_catalog', 'select=sap_code,product_name,category,sale_price,sale_price_unit&sap_code=in.(' +
        p.map(function(x){ return '"' + encodeURIComponent(x) + '"'; }).join(',') + ')&order=sap_code.asc');
    })).then(function(rs){
      if (rs.some(function(r){ return !r || r.partial; })) { fail(); return; }
      return sbGet('product_catalog', 'select=sale_price_uploaded_at&sale_price_uploaded_at=not.is.null&order=sale_price_uploaded_at.desc&limit=1').then(function(up){
        if (!Array.isArray(up)) { fail(); return; }
        var cat = { prices: {}, names: {}, rev: {}, at: up[0] ? up[0].sale_price_uploaded_at : null };
        rs.forEach(function(r){ r.forEach(function(x){
          if (!x) return;
          var k = mnCoKey(x.sap_code);
          if (x.product_name) cat.names[k] = x.product_name;
          cat.rev[k] = { name: x.product_name ? String(x.product_name) : '', cat: x.category ? String(x.category) : '' };
          if (x.sale_price != null && isFinite(Number(x.sale_price))) cat.prices[k] = { price: Number(x.sale_price), unit: x.sale_price_unit || '' };
        }); });
        try { cb(reportMinusPriceGroup(mv, cat, stores, refISO, reasons)); } catch (e) { fail(); }
      });
    });
  }).catch(fail);
}
/* ═══════ ПИСМО ДО ОБЕКТА — „Минуси с отворена разлика“ (23.11.2026) ═══
   Теодор 23.11, решение Б на Тенчо: всеки обект от minus_stores получава само
   своите редове от „Минуси с отворена разлика“ (същата секция, вкл. „Ход“),
   БЕЗ цени. Получатели — активните потребители на обекта с роля manager и
   имейл (по един път на имейл), САМО адреси на @temax.bg (решение на Тенчо
   23.11, без значение от главни/малки); друг адрес → в skipped, не получава. Обект без имейл → пропуснат (reason no_email);
   без редове → без писмо (no_rows); секцията с грешка → никому (od_error).
   Пращат се от същия крон, след писмата към офиса. */
function reportMinusStorePlan(users, minusStores){
  var ms = Array.isArray(minusStores) ? minusStores : [];
  return ms.map(function(s){
    var emails = [], skipped = [], seen = {};
    (Array.isArray(users) ? users : []).forEach(function(u){
      if (!u || u.role !== 'manager' || u.active === false || u.store_name !== s) return;
      var e = String(u.email || '').trim();
      if (!e || seen[e.toLowerCase()]) return;
      seen[e.toLowerCase()] = 1;
      if (/@temax\.bg$/i.test(e)) emails.push(e); else skipped.push(e);
    });
    return { store: s, emails: emails, skipped: skipped };
  });
}
function reportMinusStoreJobs(plan, od){
  return (Array.isArray(plan) ? plan : []).map(function(p){
    var s = od && !od.error ? (od.stores || []).filter(function(x){ return x.store === p.store; })[0] : null;
    var sub = s ? { stores: [s], total: s.items.length } : { stores: [], total: 0 };
    var reason = !od || od.error ? 'od_error' : !p.emails.length ? 'no_email' : !sub.total ? 'no_rows' : null;
    return { store: p.store, emails: p.emails, skipped: p.skipped || [], od: sub, send: !reason, reason: reason };
  });
}
function reportMinusStoreSubject(store, ref){
  var r = String(ref || '');
  return 'Минуси с отворена разлика — ' + store + (r ? ' — до ' + reportMinusMultiDM(r) + '.' + r.slice(0, 4) : '');
}
function reportMinusStoreHtml(store, od, ref){
  var r = String(ref || '');
  var body = '<div class="mm-store-intro" style="font-size:13px;color:#1e293b;margin-bottom:6px;">Минусите по-долу имат неприключена разлика — приключете тези, при които ходът е ваш, в Разлики.</div>' +
    reportMinusOdHtml(od);
  return reportEmailShell('➖ Минуси с отворена разлика — ' + esc(store), r ? 'Към ' + reportMinusMultiDM(r) + '.' + r.slice(0, 4) : '', body, 'Автоматичен репорт · ТеМАХ Портал');
}
function collectMinusMultiReportData(refISO, cb){
  sbGet('app_settings', 'key=in.(minus_stores,minus_multi_count,minus_multi_days)&select=key,value').then(function(set){
    if (!Array.isArray(set)) { cb(null); return; }
    var val = function(k){ var r = set.filter(function(x){ return x && x.key === k; })[0]; return r ? r.value : null; };
    var stores = String(val('minus_stores') || '').split(',').map(function(x){ return x.trim(); }).filter(Boolean);
    var count = reportMinusMultiPosInt(val('minus_multi_count'), REPORT_MINUS_MULTI_COUNT);
    var days = reportMinusMultiPosInt(val('minus_multi_days'), REPORT_MINUS_MULTI_DAYS);
    if (!stores.length) { cb(Object.assign(reportMinusMultiGroup([], [], count, days, refISO), { week: reportMinusMultiWeek([], [], refISO), common: reportMinusMultiCommon([], [], days, refISO, []), co: reportMinusMultiCoGroup([], [], count, days, refISO, []), od: { stores: [], total: 0 }, pr: reportMinusPriceGroup([], {}, [], refISO, []) })); return; }
    var fromISO = reportMinusMultiAddDays(refISO, -(days - 1));
    var inStores = '&store_name=in.(' + stores.map(function(s){ return encodeURIComponent('"' + s + '"'); }).join(',') + ')';
    return reportGetAll('minus_movements', 'select=id,store_name,material,material_desc,mvt_type,posting_date,mat_doc,doc_item,action,reason_id,note' +
      '&mvt_type=eq.955' + inStores +
      '&posting_date=gte.' + fromISO + '&posting_date=lte.' + refISO + '&order=id.asc').then(function(rows){
      if (rows.partial) { cb(null); return; }
      /* Седмицата и предходната (955 в JS) и „Данни до" — всякакъв вид, без горна граница. */
      return reportGetAll('minus_movements', 'select=id,store_name,mvt_type,posting_date' + inStores +
        '&posting_date=gte.' + reportMinusMultiAddDays(refISO, -13) + '&order=id.asc').then(function(wk){
        if (wk.partial) { cb(null); return; }
        /* „Общи проблеми" — имената на причините; requires_note — коя е клиентска
           поръчка (отделна секция, 11.11.2026); непълно → без писмо. */
        return reportGetAll('minus_reasons', 'select=id,label,requires_note&order=id.asc').then(function(rs){
          if (rs.partial) { cb(null); return; }
          /* „Минуси с отворена разлика" (19.11.2026) — грешка там НЕ спира писмото. */
          collectMinusOdData(stores, function(od){
            /* „Ценови разлики" (23.11.2026) — грешка там също НЕ спира писмото. */
            collectMinusPriceData(stores, refISO, rs, function(pr){
              cb(Object.assign(reportMinusMultiGroup(rows, stores, count, days, refISO, rs), { week: reportMinusMultiWeek(wk, stores, refISO),
                common: reportMinusMultiCommon(rows, stores, days, refISO, rs), co: reportMinusMultiCoGroup(rows, stores, count, days, refISO, rs), od: od, pr: pr }));
            });
          });
        });
      });
    });
  }).catch(function(){ cb(null); });
}
function reportMinusMultiSubject(data){
  var ref = data && data.ref ? String(data.ref) : '';
  return 'Минуси — повтарящи се артикули' + (ref ? ' — до ' + reportMinusMultiDM(ref) + '.' + ref.slice(0, 4) : '');
}
function reportMinusMultiHtml(data){
  var d = data || { stores: [], total: 0, noStatement: 0, count: REPORT_MINUS_MULTI_COUNT, days: REPORT_MINUS_MULTI_DAYS };
  var th = function(t){ return '<th style="padding:6px;font-size:11px;font-weight:700;color:#475569;text-align:left;border-bottom:2px solid #e2e8f0;">' + t + '</th>'; };
  var td = function(h, extra){ return '<td style="padding:6px;font-size:12px;color:#1e293b;vertical-align:top;border-bottom:1px solid #eef1f6;overflow-wrap:anywhere;word-break:break-word;' + (extra || '') + '">' + h + '</td>'; };
  var body = '';
  /* Правилото от 09.12.2026 — минус през седмицата на отчета И C+ за D дни. */
  var wf = d.weekFrom || (d.ref ? reportMinusMultiAddDays(d.ref, -6) : '');
  var wk = wf && d.ref ? ' минус през седмицата ' + reportMinusMultiDM(wf) + '–' + reportMinusMultiDM(d.ref) + ' и' : '';
  if (!d.total) {
    body = '<div class="mm-empty" style="font-size:13px;color:#64748b;">Няма артикул с' + wk + ' ' + d.count + '+ минуса за ' + d.days + ' дни</div>';
  } else {
    body += '<div style="font-size:12px;color:#475569;margin-bottom:10px;">Артикули с' + wk + ' ' + d.count + ' или повече минуса (955) за ' + d.days + ' дни: <b>' + d.total + '</b>' +
      (d.noStatement ? ' · без становище: <b style="color:#dc2626;">' + d.noStatement + '</b>' : '') + '</div>';
    d.stores.forEach(function(s){
      body += '<div class="mm-store" style="font-size:13px;font-weight:700;color:#1E2761;margin:14px 0 4px;">' + esc(s.store) + ' (' + s.items.length + ')</div>';
      body += '<table style="width:100%;border-collapse:collapse;"><tr>' + th('Код') + th('Описание') + th('Брой') + th('Дати') + th('Становище') + '</tr>';
      s.items.forEach(function(g){
        body += '<tr class="mm-item">' + td(esc(g.material), 'white-space:nowrap;') + td(esc(g.desc)) +
          td(String(g.dates.length), 'text-align:center;font-weight:700;') +
          td(g.dates.map(reportMinusMultiDM).join(', ')) +
          (g.action ? td(esc(g.action)) : td('<span class="mm-none" style="color:#dc2626;font-weight:700;">няма становище</span>')) + '</tr>';
      });
      body += '</table>';
    });
  }
  body = reportMinusMultiWeekHtml(d.week) + body + reportMinusOdHtml(d.od) + reportMinusPriceHtml(d.pr) + reportMinusMultiCoHtml(d.co) + reportMinusMultiCommonHtml(d.common);
  var sub = d.from && d.ref ? 'Артикули с' + wk + ' ' + d.count + ' или повече минуса за ' + d.days + ' дни · последните ' + d.days + ' дни: ' + reportMinusMultiDM(d.from) + ' – ' + reportMinusMultiDM(d.ref) + '.' + String(d.ref).slice(0, 4) : '';
  return reportEmailShell('➖ Минуси — повтарящи се артикули', sub, body, 'Автоматичен репорт · ТеМАХ Портал');
}
/* Само РЪЧНИЯТ списък: активните редове с minus_multi=true, по един път на имейл.
   НЕ е „кой получава писмото“ — регионалните ги няма; за това е reportMinusMultiPlan. */
function reportMinusMultiRecipients(rows){
  var out = [], seen = {};
  (Array.isArray(rows) ? rows : []).forEach(function(r){
    if (!r || r.active === false || r.minus_multi !== true || !r.email) return;
    var k = String(r.email).trim().toLowerCase();
    if (seen[k]) return;
    seen[k] = 1; out.push(r.email);
  });
  return out;
}
/* Обхват на получателя (minus-multi-scope, 29.10.2026). report_recipients.scope_stores:
   NULL → всички обекти от minus_stores (както досега); масив → само сечението с
   minus_stores — и празният масив е „никакви обекти“, не „всички“ (за разлика от
   дневния, където празното е пълният отчет). */
function reportMinusMultiScopeOf(r){
  if (!r || r.scope_stores === null || r.scope_stores === undefined) return null;
  return (Array.isArray(r.scope_stores) ? r.scope_stores : []).map(function(s){ return String(s == null ? '' : s).trim(); }).filter(Boolean);
}
/* Получател → обекти: [{ email, name, scoped, stores, regional }]. Активните с
   minus_multi=true, по един път на имейл (първият ред печели). stores е в реда на
   minus_stores.
   Регионалните (minusi-multi-regional, 06.11.2026, решение на Тенчо): всеки
   users.is_regional, активен, с имейл, чийто assigned_stores ∩ minus_stores не е
   празно, е получател сам — включването на обект в minus_stores стига. Обхват =
   сечението. Същият имейл в ръчния списък → един получател: без обхват остава без
   обхват; с обхват — обединение. regional: true, ако регионалният е допринесъл. */
function reportMinusMultiPlan(rows, minusStores, userRows){
  var out = [], seen = {};
  var ms = Array.isArray(minusStores) ? minusStores : [];
  (Array.isArray(rows) ? rows : []).forEach(function(r){
    if (!r || r.active === false || r.minus_multi !== true || !r.email) return;
    var k = String(r.email).trim().toLowerCase();
    if (seen[k]) return;
    var sc = reportMinusMultiScopeOf(r);
    seen[k] = { email: r.email, name: r.name || '', scoped: sc !== null, regional: false,
      stores: ms.filter(function(s){ return sc === null || sc.indexOf(s) >= 0; }) };
    out.push(seen[k]);
  });
  (Array.isArray(userRows) ? userRows : []).forEach(function(u){
    if (!u || u.is_regional !== true || u.active === false || !u.email || !String(u.email).trim()) return;
    var as = (Array.isArray(u.assigned_stores) ? u.assigned_stores : []).map(function(s){ return String(s == null ? '' : s).trim(); });
    var mine = ms.filter(function(s){ return as.indexOf(s) >= 0; });
    if (!mine.length) return;
    var k = String(u.email).trim().toLowerCase();
    var cur = seen[k];
    if (!cur) {
      seen[k] = { email: u.email, name: u.display_name || '', scoped: true, regional: true, stores: mine };
      out.push(seen[k]);
      return;
    }
    cur.regional = true;
    if (!cur.scoped) return;
    cur.stores = ms.filter(function(s){ return cur.stores.indexOf(s) >= 0 || mine.indexOf(s) >= 0; });
    if (!cur.name && u.display_name) cur.name = u.display_name;
  });
  return out;
}
/* Данните на писмото, срязани до обектите на получателя (total / noStatement — наново).
   „Общи проблеми" (common) остават САМО при scoped === false (получател без обхват). */
function reportMinusMultiForStores(data, stores, scoped){
  var out = Object.assign({}, data, { stores: [], total: 0, noStatement: 0 });
  out.common = scoped === false && data && data.common ? data.common : null;
  ((data && data.stores) || []).forEach(function(s){
    if (stores.indexOf(s.store) < 0) return;
    out.stores.push(s);
    out.total += s.items.length;
    s.items.forEach(function(g){ if (!g.action) out.noStatement++; });
  });
  if (data && data.week) {
    var wr = (data.week.rows || []).filter(function(r){ return stores.indexOf(r.store) >= 0; });
    out.week = Object.assign({}, data.week, { rows: wr, total: reportMinusMultiWeekTotal(wr) });
  }
  /* „Повтарящи се по клиентски поръчки" — същото срязване по обект (11.11.2026). */
  if (data && data.co) {
    var cs = (data.co.stores || []).filter(function(s){ return stores.indexOf(s.store) >= 0; });
    out.co = { stores: cs, total: cs.reduce(function(a, s){ return a + s.items.length; }, 0) };
  }
  /* „Минуси с отворена разлика" — същото срязване; грешката остава грешка. */
  if (data && data.od) {
    if (data.od.error) out.od = data.od;
    else {
      var os = (data.od.stores || []).filter(function(s){ return stores.indexOf(s.store) >= 0; });
      out.od = { stores: os, total: os.reduce(function(a, s){ return a + s.items.length; }, 0) };
    }
  }
  /* „Ценови разлики" (23.11.2026) — същото срязване, сумите наново. */
  if (data && data.pr) out.pr = reportMinusPriceForStores(data.pr, stores);
  return out;
}
/* Праща ли се на този получател: без обхват — винаги, и при 0 артикула (ред „Няма
   артикул…“ — непроменено от v61); с обхват — само при непразно сечение И поне един
   повтарящ се артикул ИЛИ поне един минус (955) за седмицата в неговите обекти
   (minusi-weekly-count, 30.10.2026). */
function reportMinusMultiShouldSend(plan, sub){
  if (!plan || !plan.scoped) return true;
  var wk = sub && sub.week && sub.week.total ? sub.week.total.cur : 0;
  return plan.stores.length > 0 && !!sub && (sub.total > 0 || wk > 0);
}
/* „Тест до мен" — данните към последната неделя, само до натисналия. */
function sendMinusMultiReportTest(toEmail, done){
  var fin = typeof done === 'function' ? done : function(){};
  if (!toEmail) { toast('Въведи имейл','#dc2626'); fin(); return; }
  toast('⏳ Подготвям отчета за минусите...');
  collectMinusMultiReportData(reportMinusMultiRefSunday(today()), function(data){
    if (!data) { toast('Грешка при събиране на данните','#dc2626'); fin(); return; }
    try {
      sendEmail(toEmail, reportMinusMultiSubject(data) + ' (тест)', reportMinusMultiHtml(data)).then(function(res){
        if (res.ok) toast('✅ Отчетът за минусите е изпратен на ' + toEmail);
        else toast('❌ ' + res.status + ': ' + ((res.data && (res.data.message||res.data.error)) || 'грешка'), '#dc2626');
        fin();
      });
    } catch (e) { fin(); throw e; }
  });
}
/* „📤 Изпрати сега" — вика самата едж функция (същият път като крона), за
   да не се смятат получателите и писмото втори път. */
function sendMinusMultiReportNow(done){
  var fin = typeof done === 'function' ? done : function(){};
  toast('⏳ Изпращане...');
  fetch(SB_URL + '/functions/v1/send-scheduled-report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SB_KEY, 'apikey': SB_KEY },
    body: JSON.stringify({ type: 'minus_multi' })
  }).then(function(r){
    return r.text().then(function(txt){
      var d; try { d = JSON.parse(txt); } catch (e) { d = { message: txt }; }
      return { ok: r.ok, status: r.status, data: d };
    });
  }).then(function(res){
    var d = res.data || {};
    if (!res.ok || d.ok === false || d.sent !== true) toast('❌ Отчетът НЕ тръгна: ' + String(d.error || d.reason || d.message || ('HTTP ' + res.status)).slice(0, 150), '#dc2626');
    else toast('✅ Изпратен до ' + d.recipients + ' получатели' + (d.skipped ? ' · пропуснати ' + d.skipped + ' (без минуси в обектите им)' : ''));
    fin();
  }).catch(function(e){ toast('❌ ' + String((e && e.message) || e).slice(0, 150), '#dc2626'); fin(); });
}

/* ═══════ ПОЛУЧАТЕЛИ НА ОБЩИЯ РЕПОРТ (report_recipients) ═══════════
   Редактируем списък (name/email + флагове daily/weekly/pallets/warehouse) - управлява се от
   Администрация → Известия → „📧 Общи отчети" (loadReportsAdmin в admin.js;
   до 15.09.2026 беше в таб "Днес"). send-scheduled-report го чете по крон;
   „📤 Изпрати сега" (sendDailyReportNow / sendWeeklyReportNow) вика пак нея. */
function loadReportRecipients(cb){
  /* Само през notify-admin (shared.js) — anon няма права върху таблицата;
     редът (created_at asc) е във функцията. */
  naList('report_recipients', { match: { active: true } }).then(function(rows){
    cb(Array.isArray(rows) ? rows : []);
  }).catch(function(){ cb([]); });
}
/* flags: { daily, weekly, pallets, warehouse, minus_multi } — всеки флаг е отделен отчет. */
var REPORT_RECIPIENT_FLAGS = ['daily', 'weekly', 'pallets', 'warehouse', 'minus_multi'];
function addReportRecipient(name, email, flags, cb){
  if (!email) { cb(false); return; }
  var row = { name: name||null, email: email };
  REPORT_RECIPIENT_FLAGS.forEach(function(f){ row[f] = !!(flags && flags[f]); });
  naInsert('report_recipients', row).then(function(res){
    cb(!!res.ok);
  }).catch(function(){ cb(false); });
}
/* Превключва ЕДИН флаг на съществуващ ред — PATCH само с него. */
function setReportRecipientFlag(id, flag, value, cb){
  if (!id || REPORT_RECIPIENT_FLAGS.indexOf(flag) < 0) { cb(false); return; }
  var patch = {}; patch[flag] = !!value;
  naUpdate('report_recipients', { id: String(id) }, patch).then(function(res){
    cb(!!(res && res.ok));
  }).catch(function(){ cb(false); });
}
/* Обхватът на получателя (scope_stores) — PATCH само с него. null = без
   ограничение; иначе НЕПРАЗЕН масив имена. Празен масив не се записва:
   за „Минуси — повтарящи се“ {} значи „никакви обекти“, а за дневния —
   „пълен отчет“ (admin-recipient-scope, 29.10.2026). */
function setReportRecipientScope(id, stores, cb){
  var ok = stores === null || (Array.isArray(stores) && stores.length > 0 &&
    stores.every(function(s){ return typeof s === 'string' && s.trim(); }));
  if (!id || !ok) { cb(false); return; }
  naUpdate('report_recipients', { id: String(id) }, { scope_stores: stores }).then(function(res){
    cb(!!(res && res.ok));
  }).catch(function(){ cb(false); });
}
function deleteReportRecipient(id, cb){
  naDelete('report_recipients', { id: String(id) }).then(function(res){ cb(!!res.ok); }).catch(function(){ cb(false); });
}

/* Кой получава дневния / седмичния (otcheti-recipients-only, 12.11.2026) — ЕДИН
   избор за крона (send-scheduled-report), за recipients_only и за „📤 Изпрати
   сега“ (през едж функцията). Изнесено от Deno.serve без промяна на правилата:
   · general — report_recipients (active, флаг daily/weekly) без обхват; едно
     общо писмо. При седмичния scope_stores се пренебрегва → всички са тук;
   · personal — лични писма, по ЕДИН адрес, внесени в този ред:
       1. регионалните (is_regional, active !== false, имейл) — assigned_stores;
       2. само дневният — получателите с непразен scope_stores;
       3. управителите (role 'manager') — store_name, само при
          settings['daily_report_managers' | 'weekly_report_managers'] = 'on'.
   Същият имейл (малки букви) → едно писмо, обединен обхват, source на първия.
   Празен обхват остава в списъка — пращането го пропуска (no_assigned_stores). */
function reportDailyWeeklyRecipients(type, recipientRows, userRows, settings){
  var weekly = type === 'weekly';
  var flag = weekly ? 'weekly' : 'daily';
  var scopeOf = function(r){
    if (weekly) return [];
    return (Array.isArray(r.scope_stores) ? r.scope_stores : []).filter(Boolean);
  };
  var recips = (Array.isArray(recipientRows) ? recipientRows : []).filter(function(r){
    return !!r && r.active !== false && r[flag] === true;
  });
  var general = recips.filter(function(r){ return !scopeOf(r).length; })
                      .map(function(r){ return r.email; }).filter(Boolean);
  var personal = [], seen = {};
  var add = function(email, name, stores, source){
    var key = String(email || '').trim().toLowerCase();
    if (!key) return;
    var list = (Array.isArray(stores) ? stores : []).filter(Boolean);
    var cur = seen[key];
    if (cur) {
      list.forEach(function(s){ if (cur.stores.indexOf(s) < 0) cur.stores.push(s); });
      if (!cur.name && name) cur.name = name;
      return;
    }
    cur = { email: email, name: name || '', stores: list, source: source };
    seen[key] = cur;
    personal.push(cur);
  };
  var users = Array.isArray(userRows) ? userRows : [];
  users.forEach(function(u){
    if (!u || u.is_regional !== true || u.active === false || !u.email) return;
    add(u.email, u.display_name, u.assigned_stores, 'regional');
  });
  recips.forEach(function(r){
    var sc = scopeOf(r);
    if (sc.length) add(r.email, r.name, sc, 'recipient');
  });
  var mgrKey = weekly ? 'weekly_report_managers' : 'daily_report_managers';
  var mv = settings ? settings[mgrKey] : null;
  var managersOn = String(mv == null ? '' : mv).trim().toLowerCase() === 'on';
  if (managersOn) {
    users.forEach(function(u){
      if (!u || u.role !== 'manager' || u.active === false || !u.email) return;
      add(u.email, u.display_name, u.store_name ? [u.store_name] : [], 'manager');
    });
  }
  return { general: general, personal: personal, managers_on: managersOn };
}

/* „📤 Изпрати сега" за дневния и седмичния (otcheti-recipients-only, 12.11.2026) —
   вика самата едж функция, като при минусите: същите получатели като крона
   (общото писмо + регионалните + обхватите + управителите при 'on'), без второ
   копие на правилата в браузъра. До 12.11 тук имаше sendDailyReportToRecipients /
   sendWeeklyReportToRecipients — едно общо писмо до report_recipients, без
   обхват, регионални и управители, тоест различно от крона. */
function reportEdgeCall(payload){
  return fetch(SB_URL + '/functions/v1/send-scheduled-report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SB_KEY, 'apikey': SB_KEY },
    body: JSON.stringify(payload)
  }).then(function(r){
    return r.text().then(function(txt){
      var d; try { d = JSON.parse(txt); } catch (e) { d = { message: txt }; }
      return { ok: r.ok, status: r.status, data: d };
    });
  });
}
/* Кой би получил — {"type":…,"recipients_only":true}; нищо не се праща.
   cb(data) при успех, cb(null, текст) при грешка. */
function reportFetchRecipientsOnly(type, cb){
  reportEdgeCall({ type: type, recipients_only: true }).then(function(res){
    var d = res.data || {};
    if (!res.ok || d.ok === false || !Array.isArray(d.general) || !Array.isArray(d.personal)) {
      cb(null, String(d.error || d.message || ('HTTP ' + res.status)).slice(0, 150));
      return;
    }
    cb(d);
  }).catch(function(e){ cb(null, String((e && e.message) || e).slice(0, 150)); });
}
/* Колко писма тръгват: едно общо (ако има адреси) + по едно лично с обхват.
   Лично без обекти не тръгва (no_assigned_stores); „до" — защото и лично с
   обекти, които не влизат в отчета, се пропуска (no_reportable_stores). */
function reportRecipientsLetters(ro){
  var gen = (ro && Array.isArray(ro.general)) ? ro.general.length : 0;
  var by = { regional: 0, recipient: 0, manager: 0 };
  var personal = 0;
  ((ro && ro.personal) || []).forEach(function(p){
    if (!p || !Array.isArray(p.stores) || !p.stores.length) return;
    personal++;
    if (by[p.source] !== undefined) by[p.source]++;
  });
  return { letters: (gen ? 1 : 0) + personal, general: gen, personal: personal, by: by };
}
function reportSendNowResultToast(label, res){
  var d = res.data || {};
  if (!res.ok || d.ok === false) {
    toast('❌ ' + label + ' НЕ тръгна: ' + String(d.error || d.reason || d.message || ('HTTP ' + res.status)).slice(0, 150), '#dc2626');
    return;
  }
  if (d.sent === false && d.reason === 'no_recipients') { toast('Няма получатели за ' + label.toLowerCase(), '#dc2626'); return; }
  var pers = Array.isArray(d.personal) ? d.personal : [];
  var pOk = pers.filter(function(p){ return p && p.sent === true; }).length;
  var pBad = pers.filter(function(p){ return p && p.sent === false && p.reason !== 'no_assigned_stores' && p.reason !== 'no_reportable_stores'; }).length;
  var genBad = d.recipients > 0 && d.sent !== true;
  var msg = label + ': общо писмо ' + (d.recipients > 0 ? (genBad ? 'НЕ тръгна' : 'до ' + d.recipients + ' адреса') : '—') +
            ' · лични ' + pOk + (pBad ? ' · неуспешни ' + pBad : '');
  if (genBad || pBad) toast('❌ ' + msg, '#dc2626');
  else toast('✅ ' + msg);
}
function reportSendNow(type, label, done){
  var fin = typeof done === 'function' ? done : function(){};
  toast('⏳ Изпращане...');
  reportEdgeCall({ type: type }).then(function(res){
    reportSendNowResultToast(label, res);
    fin();
  }).catch(function(e){ toast('❌ ' + String((e && e.message) || e).slice(0, 150), '#dc2626'); fin(); });
}
function sendDailyReportNow(done){ reportSendNow('daily', 'Дневен репорт', done); }
function sendWeeklyReportNow(done){ reportSendNow('weekly', 'Седмичен репорт', done); }
