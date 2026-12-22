/* bulletin.js v4.1 — 2026-06-02 */
/* bulletin.js — Т-Бюлетин v4 */

/* CONFIG */
var BUL_SB  = 'https://xiwkdiqqplgdcrkewgtv.supabase.co';
var BUL_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhpd2tkaXFxcGxnZGNya2V3Z3R2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1NTA5MjYsImV4cCI6MjA5NTEyNjkyNn0.aOlvvQI6x5wS60iH7rMDD7j_Go9FMP1YkWrLnfeL0CA';
var BUL_BKT = 'bulletin-files';
var BUL_PUB = BUL_SB + '/storage/v1/object/public/' + BUL_BKT + '/';

/* STATE */
var bulActiveDept = 'trade';
var curBul = null; var bulTasks = []; var bulComps = [];
var recurringTasks = []; var recurringComps = []; var subtaskComps = [];
var bulSkips = []; /* recurring_task_skips за седмицата на curBul — виж bulSkipWeek() */
/* Пренесени в показаната седмица: task_completions с postponed_to в нея.
   Отделна заявка, защото такъв ред може да е от ДРУГ бюлетин — по task_id той
   не влиза в bulComps, а по седмица не влиза в нищо. bulCarriedTasks са
   задачите зад тези редове, когато ги няма в bulTasks. */
var bulCarried = []; var bulCarriedTasks = [];
/* Спрените постоянни задачи = БЕЗ отворен период (recurring_task_periods) —
   само за секцията „Спрени (N)" в renderRecurringTasks() (canEdit()).
   Извеждат се в bulSetRecurring() от recurringAll + recurringPeriods, без
   отделна заявка. Нарочно отделно от recurringTasks. */
var recurringStopped = []; var bulStoppedOpen = {}; /* отдел → разгъната ли е секцията */
/* recurringAll — ВСИЧКИ постоянни задачи (без филтър по active);
   recurringPeriods — recurring_task_periods. recurringTasks е изведен от тях:
   валидните за седмицата на curBul (виж bulSetRecurring()). Календарът,
   блокът по отдел, статистиката и печатът четат само recurringTasks. */
var recurringAll = []; var recurringPeriods = [];
/* recurringVersions — recurring_task_versions: СЪДЪРЖАНИЕТО по седмици
   (24.09.2026). Редакция от бюлетина на седмица W вече не пипа реда в
   recurring_tasks, а пише версия; recurringTasks носи слятото съдържание за
   седмицата на curBul. Виж recurring-task-versions-schema.sql. */
var recurringVersions = [];
var bulPromotions = [];
var bulMode = 'view'; var bulSaveT = null; var dragInfo = null;
var bulSelectedId = null; /* избран ръчно бюлетин (превключвател) - null = автоматично поведение (последен) */
var bulListCache = []; /* кратък списък с бюлетини за превключвателя (само admin/accounting) */

/* DEPTS */
var DEPTS = {
  trade:     {label:'Търговска',      icon:'🛒', color:'#14532d', bg:'#f0fdf4', bdr:'#bbf7d0', hdr:'#166534'},
  warehouse: {label:'Склад/Приемане', icon:'📦', color:'#1e3a5f', bg:'#eff6ff', bdr:'#bfdbfe', hdr:'#1e40af'},
  admin:     {label:'Администрация',  icon:'⚙️', color:'#4c1d95', bg:'#f5f3ff', bdr:'#ddd6fe', hdr:'#5b21b6'}
};
var DCOLS  = ['trade','warehouse','admin'];
/* <option>-и за отдел — по същия модел като taskTypeOptsHtml() и
   linkedModuleOptsHtml() по-долу. Списъкът е DCOLS/DEPTS, за да не се
   разминат при бъдеща промяна. Нарочно БЕЗ стойност по подразбиране:
   при празно `selected` браузърът показва първата опция, точно както
   беше в модала за промоция, откъдето този ред е изнесен. */
function deptOptsHtml(selected){
  return DCOLS.map(function(dk){
    return '<option value="'+dk+'"'+(dk===selected?' selected':'')+'>'+DEPTS[dk].label+'</option>';
  }).join('');
}

/* ВИДОВЕ ЗАДАЧА — определят какво трябва магазинът, за да отбележи
   задачата изпълнена, и производен приоритет (само за визуализация,
   не се пази отделно в базата — извежда се от task_type). */
/* needsFile е ТРЕТИ флаг, не разновидност на needsPhoto: документът се иска
   отделно и се показва различно (връзка с име, не миниатюра).
   Комбинация снимка + документ нарочно НЯМА — няма такъв случай, а всяка
   комбинация удължава падащото меню. Ако потрябва, е един ред.
   Старите четири ключа НЕ се преименуват: 55 задачи ги ползват. */
var TASK_TYPES = {
  info:          {label:'Обикновена (без снимка/коментар)', short:'Обикн.', needsPhoto:false, needsFile:false, needsComment:false, priority:'Нисък',     color:'#64748b', bg:'#f1f5f9', bdr:'#e2e8f0'},
  photo:         {label:'Потвърждение със снимка',  short:'📷 Снимка',   needsPhoto:true,  needsFile:false, needsComment:false, priority:'Среден',    color:'#b6841e', bg:'#fffbeb', bdr:'#fde68a'},
  file:          {label:'Потвърждение с документ',  short:'📄 Документ', needsPhoto:false, needsFile:true,  needsComment:false, priority:'Среден',    color:'#b6841e', bg:'#fffbeb', bdr:'#fde68a'},
  comment:       {label:'Потвърждение с коментар',  short:'💬 Коментар', needsPhoto:false, needsFile:false, needsComment:true,  priority:'Висок',     color:'#c2410c', bg:'#fff7ed', bdr:'#fed7aa'},
  photo_comment: {label:'Коментар и снимка',        short:'💬📷 И двете', needsPhoto:true,  needsFile:false, needsComment:true,  priority:'Най-висок', color:'#b91c1c', bg:'#fef2f2', bdr:'#fecaca'},
  file_comment:  {label:'Документ и коментар',      short:'📄💬 Документ+коментар', needsPhoto:false, needsFile:true, needsComment:true, priority:'Най-висок', color:'#b91c1c', bg:'#fef2f2', bdr:'#fecaca'},
  /* notice НЕ Е разновидност на info: info е работа, която обектът отмята без
     доказателство, а notice изобщо не е работа — няма чекбокс и няма
     task_completions. Затова priority е null: приоритет на съобщение няма
     смисъл, а taskTypeOptsHtml по-долу пропуска наставката вместо да изпише
     тире. Пълният обхват на изключването е в taskIsNotice() в shared.js. */
  notice:        {label:'Само за информация',       short:'Инфо',        needsPhoto:false, needsFile:false, needsComment:false, priority:null,        color:'#1e40af', bg:'#eff6ff', bdr:'#bfdbfe'}
};

/* ─── КАКЪВ ФАЙЛ Е ДОПУСТИМ ─────────────────────────────────
   accept="" в <input type=file> е само подсказка към диалога за избор и
   НЕ спира нищо — качва се каквото му подадеш. Затова проверката е тук,
   в JavaScript, преди качването. Иначе .xlsx влиза в photos и после
   излиза като счупена картинка в имейла (три такива записа в базата към
   26.08.2026). */
var TC_PHOTO_EXT = ['jpg','jpeg','png','gif','webp','heic','heif'];
var TC_FILE_EXT  = ['pdf','doc','docx','xls','xlsx','csv','ppt','pptx'];
function tcExtOf(name){
  var p = String(name||'').split('.');
  return p.length>1 ? p.pop().toLowerCase() : '';
}
function tcIsPhotoName(name){ return TC_PHOTO_EXT.indexOf(tcExtOf(name))>=0; }
/* Един прикачен запис -> HTML. Снимка става миниатюра, всичко останало —
   връзка с името на файла.
   Проверката по разширение важи и за СТАРАТА колона photos: в нея лежат три
   .xlsx отпреди отделната колона files и без нея излизат като счупени
   картинки в имейла и в таб „Днес". Това е и защитата, ако някой пак качи
   документ през полето за снимка. */
function tcAttachHtml(a, px){
  if (!a || !a.url) return '';
  var nm = a.filename || a.name || '';
  px = px || 44;
  /* Без име не съдим — всичките 9 заварени записа с photos имат filename на
     ВСЕКИ елемент, тоест липсващото име значи стар или чужд запис и старото
     поведение (миниатюра) е по-безопасното. Разширението НЕ се чете от
     URL-а: там може да има query низ или кавичка и вадене на разширение
     оттам превръща проверката в гадаене. */
  if (!nm || tcIsPhotoName(nm)) {
    return '<a href="'+a.url+'" target="_blank"><img src="'+a.url+'" style="width:'+px+'px;height:'+px+'px;object-fit:cover;border-radius:5px;border:1px solid #e2e8f0;"></a>';
  }
  return '<a href="'+a.url+'" target="_blank" style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#2563eb;text-decoration:none;border:1px solid #e2e8f0;border-radius:5px;padding:3px 8px;background:#fff;">📄 '+esc(nm||'документ')+'</a>';
}
/* Прикаченото към едно отмятане: снимки + документи, в един ред. */
function tcAttachListHtml(c, px){
  return (((c&&c.photos)||[]).concat(((c&&c.files)||[])))
    .map(function(a){ return tcAttachHtml(a, px); }).join('');
}
/* Съобщението казва КАКВО се очаква, не „невалиден файл": магазинът е на
   смяна в 20 ч. и трябва да разбере какво да направи, не че е сгрешил. */
function tcExtReject(name, allowed, what){
  var ext = tcExtOf(name);
  return 'Това е '+(ext?'.'+ext:'файл без разширение')+', а тук се качва '+what+
         ' ('+allowed.map(function(e){return '.'+e;}).join(', ')+')';
}
function taskTypeOptsHtml(selected){
  return Object.keys(TASK_TYPES).map(function(k){
    var tt=TASK_TYPES[k];
    return '<option value="'+k+'"'+(k===(selected||'info')?' selected':'')+'>'+tt.label+(tt.priority?' — приоритет: '+tt.priority:'')+'</option>';
  }).join('');
}
function taskTypeBadgeHtml(taskType,taskId,kind,clickable,completionDate){
  var tt=TASK_TYPES[taskType||'info'];
  if(!tt||taskType==='info')return '';
  /* Заключен ден -> баджът не е пряк път към модала (иначе заобикаля чекбокса) */
  /* notice няма изпълнение, значи баджът му не бива да отваря модала за
     отмятане — иначе остава единствената контрола, през която се стига
     дотам за задача, която не се отмята. */
  /* bulLockReasonFor, не bulDateLockReason: баджът е пряк път към СЪЩИЯ
     модал, значи трябва да е кликаем точно когато модалът би се отворил. С
     голата дата той мълчеше за многоседмичната (срокът е в бъдещето), а за
     автоматичен модул беше кликаем — тоест заобикаляше заключения чекбокс. */
  if(clickable&&taskId&&taskType!=='notice'&&!bulLockReasonFor(kind, taskId, completionDate||null)){
    return '<span data-task-id="'+taskId+'" data-kind="'+(kind||'regular')+'" data-cdate="'+(completionDate||'')+'" onclick="taskTypeBadgeClick(this)" style="cursor:pointer;font-size:9.5px;font-weight:700;padding:1px 8px;border-radius:20px;background:'+tt.bg+';color:'+tt.color+';border:1px solid '+tt.bdr+';white-space:nowrap;">'+tt.short+'</span>';
  }
  return '<span style="font-size:9.5px;font-weight:700;padding:1px 8px;border-radius:20px;background:'+tt.bg+';color:'+tt.color+';border:1px solid '+tt.bdr+';white-space:nowrap;">'+tt.short+'</span>';
}
/* Клик направо върху баджа "💬 Коментар"/"📷 Снимка" - пряк път към модала за
   изпълнение, вместо да се минава задължително през чекбокса. Само за
   store роли, само за незавършени еднодневни задачи (баджът не е кликаем
   за admin/офиса, за вече изпълнени, или за многодневни - там няма единен
   "ден" контекст в главния списък). Подава СЪЩИЯ completion_date, който
   чекбоксът до него използва - иначе клик на бадж vs. чекбокс биха
   създали ДВА различни записа за една и съща задача, разсинхронизирани
   помежду си и с календара. */
function taskTypeBadgeClick(el){
  openTaskCompletionModal(el.dataset.taskId, el.dataset.kind, el.dataset.cdate||null);
}

/* ГРУПИ ЗА ДОКЛАДВАНЕ — до кого отива известие/седмичен репорт за дадена
   задача, избрано при създаването й (multi-select). "regional" няма фиксирани
   хора - извежда се динамично при изпращане на репорт, по assigned_stores
   на потребителите с users.is_regional=true спрямо target_stores на
   задачата. Признакът е отделна колона, а НЕ ролята accounting: тя се носи
   и от счетоводството, което не е регионално, а В. Филев е регионален с
   роля admin. Отбелязва се от Администрация → Потребители. */
/* От 18.09.2026 КОЙ е в групата решава users.notify_groups (Администрация →
   Потребители → „🔔 Групи"), не твърд списък тук — виж reportGroupMembers()
   в report.js и send-routed-report. Тук остават само ключовете и етикетите;
   етикетите са същите като NOTIFY_GROUP_LABELS в admin.js, а имената в
   скобите идват от reportGroupPeopleCache. */
var REPORT_GROUP_KEYS = ['co','controlling','regional','owner'];
var REPORT_GROUP_LABELS = { co:'ЦО', controlling:'Контролинг', regional:'Регионален', owner:'Собственик' };
/* Активните хора с поне една група — за имената в етикета. Същата схема като
   coPeopleCache: при грешка ПРАЗЕН МАСИВ, етикетът остава само с групата. */
var reportGroupPeopleCache=null;
function loadReportGroupPeople(){
  if(reportGroupPeopleCache)return Promise.resolve(reportGroupPeopleCache);
  return sbGet('users','active=eq.true&select=id,email,display_name,notify_groups&order=display_name')
    .then(function(data){
      reportGroupPeopleCache=Array.isArray(data)?data.filter(function(u){return u&&u.email;}):[];
      return reportGroupPeopleCache;
    }).catch(function(){reportGroupPeopleCache=[];return reportGroupPeopleCache;});
}
function reportGroupLabel(k){
  var base=REPORT_GROUP_LABELS[k]||k;
  if(k==='regional')return base+' (по магазин)';
  if(!reportGroupPeopleCache)return base;
  /* Разчита се тук, без reportNotifyGroupsOf() от report.js: той се зарежда
     по-късно и без него етикетите тихо ставаха „няма хора". */
  var names=reportGroupPeopleCache.filter(function(u){
    var g=u&&u.notify_groups;
    if(!Array.isArray(g))g=String(g||'').replace(/^{|}$/g,'').split(',').map(function(s){return s.trim().replace(/^"|"$/g,'');});
    return g.indexOf(k)>=0;
  }).map(function(u){return u.display_name||u.email;});
  return base+' ('+(names.length?names.join(', '):'няма хора')+')';
}
/* ХОРАТА ОТ ЦЕНТРАЛЕН ОФИС (кеширан) — втората половина на „Групи за
   докладване". Бюлетинът го пише един човек, но задачите идват от снабдяване,
   счетоводство, маркетинг, а отчетът за изпълнението можеше да отиде само при
   четирите фиксирани групи — тоест възложителят не научаваше нищо за
   собствената си задача. Нова колона не трябва: `report_groups` е text[] и
   същото поле приема и стойност 'user:<имейл>'. Едно поле отговаря на един
   въпрос: кой получава отчет за тази задача.

   По образеца на reportableStoresCache (shared.js): зарежда веднъж, пази
   резултата, при грешка остава ПРАЗЕН МАСИВ, а не null — тогава отметките за
   хора просто не се рисуват, групите остават както са и формата не гърми.

   Селектът е явен и само с безопасни колони — users никога не се чете със
   `select=*` от клиента. */
var coPeopleCache=null;
function loadCentralOfficePeople(){
  if(coPeopleCache)return Promise.resolve(coPeopleCache);
  return sbGet('users','store_name=eq.'+encodeURIComponent(CENTRAL_OFFICE)+'&active=eq.true&select=email,display_name&order=display_name')
    .then(function(data){
      coPeopleCache=Array.isArray(data)?data.filter(function(u){return u&&u.email;}):[];
      return coPeopleCache;
    }).catch(function(){coPeopleCache=[];return coPeopleCache;});
}
/* Името за един имейл от кеша. Няма ли го (кешът не е зареден, човекът е
   деактивиран или е сменил обект) — връща самия имейл, за да има винаги с
   какво да се адресира писмото. Живее тук, а не в report.js, защото кешът е
   тук; bulletin.js се зарежда преди report.js в index.html. */
function coPersonName(email){
  var list=coPeopleCache||[];
  for(var i=0;i<list.length;i++){ if(list[i].email===email) return list[i].display_name||list[i].email; }
  return email;
}
function reportGroupsCheckboxesHtml(selId, selectedArr){
  selectedArr = selectedArr || [];
  var row=function(val,label,checked){
    return '<label style="display:flex;align-items:center;gap:7px;font-size:12.5px;color:#374151;cursor:pointer;">' +
      '<input type="checkbox" value="'+escAttr(val)+'"'+(checked?' checked':'')+' style="width:14px;height:14px;cursor:pointer;">' + esc(label) +
      '</label>';
  };
  var groups = REPORT_GROUP_KEYS.map(function(k){
    return row(k, reportGroupLabel(k), selectedArr.indexOf(k)>=0);
  }).join('');
  var people = (coPeopleCache||[]).filter(function(u){return u&&u.email;}).map(function(u){
    return { val:'user:'+u.email, label:u.display_name||u.email };
  });
  /* Вече ЗАПИСАНА стойност, която я няма в кеша, НЕ се изхвърля — рисува се
     отделно, отметната, с имейла за етикет. Иначе редакция на стара задача би
     изтрила тихо получател, когото никой не е махал: човекът е деактивиран или
     е сменил обект, а контрол, който изчезва според данните, изглежда като
     счупен. Същата логика като fillStoreSelect() в shared.js. */
  var seen={};
  people.forEach(function(p){ seen[p.val]=1; });
  selectedArr.forEach(function(v){
    v=String(v);
    if(v.indexOf('user:')!==0||seen[v])return;
    seen[v]=1;
    people.push({ val:v, label:v.slice(5) });
  });
  var peopleHtml = people.length ?
    ('<div style="border-top:1px solid #e2e8f0;margin-top:3px;padding-top:6px;font-size:11px;font-weight:600;color:#64748b;">Отделни хора</div>' +
     people.map(function(p){ return row(p.val, p.label, selectedArr.indexOf(p.val)>=0); }).join('')) : '';
  /* max-height: групите са четири и си стоят, а хората в ЦО растат — без
     собствен скрол списъкът избутва бутоните на всичките четири форми. */
  return '<div id="'+selId+'" style="display:flex;flex-direction:column;gap:5px;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;max-height:230px;overflow-y:auto;">' +
    groups + peopleHtml +
    '</div>';
}
function readReportGroupsCheckboxes(selId){
  var wrap = document.getElementById(selId);
  if (!wrap) return [];
  return Array.prototype.slice.call(wrap.querySelectorAll('input[type=checkbox]:checked')).map(function(cb){ return cb.value; });
}

/* СВЪРЗАН ТАБ — динамичен бутон в седмичния календар, водещ директно към
   модула, за който се отнася задачата (напр. "Отчитане на каса" -> Каса). */
var LINKED_MODULES = [
  { value:'', label:'— Няма —' },
  { value:'kasa', label:'🧾 Каса' },
  { value:'transit', label:'🚚 Стока на път' },
  { value:'transport', label:'📦 Транспорт' },
  { value:'client', label:'🛒 Клиентски поръчки' },
  { value:'stock-diff', label:'⚖️ Разлики' },
  /* „За връщане" е ДВЕ задачи с два source (07.10.2026): рекламации
     (stock_returns.source='complaint') и разлики ('diff'). И двете са
     автоматични и водят към таба stock-returns — виж linkedModuleTab().
     Старата стойност 'stock-returns' я НЯМА нарочно: като „чист бутон" тя
     изглеждаше автоматична, а базата вече не я отмята. */
  { value:'stock-returns-complaint', label:'📥 За връщане: рекламации' },
  { value:'stock-returns-diff', label:'📥 За връщане: разлики' },
  { value:'contacts', label:'📇 Контакти' },
  { value:'reference', label:'🛡️ Гаранции' },
  { value:'history', label:'📊 История' },
  { value:'pallets', label:'🟫 Палети' },
  /* Под-таб на „Ревизии и преоценка" от 15.11.2026 (дотогава на Транспорт,
     за всички) — linkedModuleAllowed() го пуска по rsCanSee(), като под-бутона
     rvs-supply. send-routed-report добавя секция „Зареждане" в отчета по
     задача с този linked_module. */
  { value:'supply', label:'🎨 Зареждане' },
  /* Под-табове на „Ревизии и преоценка" (25.10.2026) — пилотни, бутонът е по
     видимостта на под-бутона (linkedModuleAllowed). Без auto_complete (полето
     е само за Стока на път); minusi е автоматичен по друг път — BUL_AUTO_MODULES. */
  { value:'revaluation', label:'🏷️ Преоценка' },
  { value:'minusi', label:'➖ Минуси' },
  /* 22.12.2026: задачата показва групите от графика за седмицата си, а седмиците
     „Няма ревизии" / „Движения" се изключват сами — rsTaskBlockHtml / rsSync*
     в revisions.js. */
  { value:'rev-schedule', label:'📅 График ревизии' },
  /* Не е самостоятелен модул, а подтаб на Каса. showModule() го пренасочва —
     виж клона за 'oborot' там. */
  { value:'oborot', label:'💰 Вечерен оборот' }
];
function linkedModuleOptsHtml(selected){
  return LINKED_MODULES.map(function(m){
    return '<option value="'+m.value+'"'+(m.value===(selected||'')?' selected':'')+'>'+m.label+'</option>';
  }).join('');
}
function linkedModuleLabel(value){
  var m = LINKED_MODULES.find(function(x){ return x.value===value; });
  return m ? m.label : null;
}
/* Табът, който отваря бутонът. Двете стойности на „За връщане" са ключове на
   задача, не имена на модул — showModule('stock-returns-complaint') не прави
   нищо. Всичко останало е собственото си име на таб. */
function linkedModuleTab(value){
  return (value==='stock-returns-complaint'||value==='stock-returns-diff') ? 'stock-returns' : value;
}
/* Бутонът "свързан модул" се показва само ако ролята изобщо вижда този таб.
   Огледало на setupTabsForRole() в shared.js: История = само isGlobal(),
   Каса = kasa/admin/manager, останалите модули са видими за всички
   (Палети е под-таб на Транспорт и не се ограничава). */
function linkedModuleAllowed(value){
  if(!value) return false;
  /* Стойност, която не е в списъка (напр. старата 'stock-returns', останала в
     данните), няма етикет — без бутон, вместо бутон „— →" към таб, който задачата
     вече не води автоматично. */
  if(!linkedModuleLabel(value)) return false;
  if(value==='history') return isGlobal();
  /* 'oborot' е подтаб на Каса и се пуска по същото право като нея. Без този
     ред бутонът в календара би бил път до формата за роли, които през самия
     таб Каса не стигат до нея — kasaTabBar() връща празна лента за тях. */
  if(value==='kasa'||value==='oborot') return ['kasa','admin','manager'].indexOf(currentUser&&currentUser.role)>=0;
  /* Пилотните под-табове — по същото правило като под-бутона им в shared.js.
     revaluation.js и minusi.js се зареждат след този файл — затова typeof. */
  if(value==='revaluation') return typeof rvCanSee==='function'&&rvCanSee();
  if(value==='minusi') return typeof mnTabVisible==='function'&&mnTabVisible();
  /* „🎨 Зареждане" — под-таб на Ревизии от 15.11.2026: по rsCanSee() (revisions.js). */
  if(value==='supply') return typeof rsCanSee==='function'&&rsCanSee();
  /* Роля kasa няма достъп до графика — вижда групите в задачата, без бутон. */
  if(value==='rev-schedule') return typeof rsCanSeeSchedule==='function'&&rsCanSeeSchedule();
  return true;
}
/* Групите от „📅 График ревизии" над описанието на свързаната задача. monday —
   седмицата на задачата; без нея — на показания бюлетин. opts — виж rsTaskBlockHtml. */
function bulRevHtml(t,opts,monday){
  if(!t||t.linked_module!=='rev-schedule'||typeof rsTaskBlockHtml!=='function') return '';
  return rsTaskBlockHtml(monday||bulWeekMonday(),opts);
}
/* Седмицата на ПЪРВОНАЧАЛНИЯ ден на пренесена задача. */
function bulRevMonday(iso){ return iso ? recurringMondayOf(new Date(String(iso).slice(0,10)+'T00:00:00')) : null; }
/* Кои обекти са в пилота, се знае чак след app_settings, който
   setupTabsForRole() чете при входа. Отвори ли се Бюлетинът преди отговора —
   обещание, след което се рисува пак (като кешовете в loadBulletin). */
function bulPilotFlagsWait(){
  var p=[];
  if(typeof rvStoresReady!=='undefined'&&rvStoresReady&&!rvStoresDone)p.push(rvStoresReady);
  if(typeof mnStoresReady!=='undefined'&&mnStoresReady&&!mnStoresDone)p.push(mnStoresReady);
  return p.length?Promise.all(p):null;
}

/* Живи бройки/статус за елемент в седмичния календар.
   isGlobal() -> "X/Y обекта" (обхватът е target_stores на задачата, или
   reportableStoresCache ако е за всички и кешът е зареден).
   Магазин -> малка цветна точка за СОБСТВЕНИЯ му статус (зелено=изпълнена,
   оранжево=отложена, сиво=чака). Постоянните задачи ползват recurringComps
   (recurring_task_id), обикновените — bulComps (task_id). */
/* Ред в СЕДМИЧНИЯ КАЛЕНДАР за задача „Само за информация".
   Текст, без чекбокс и без брояча X/18 отдясно: notice няма
   task_completions, значи няма какво да се брои, а чекбокс, който не води
   доникъде, е по-лош от липсващ (правило 11 важи за контроли, които СЕ
   ползват — тази не съществува, вместо да е скрита).
   Описанието се показва ТУК, за разлика от останалите редове в календара:
   при notice то е самото съдържание, а не пояснение към работа.
   Баджът се вика без taskId, тоест не е кликаем — иначе би отворил модала
   за отмятане на задача, която не се отмята. */
function calNoticeRowHtml(t,kind){
  var isRec = kind==='recurring';
  var h='<div style="display:flex;gap:5px;padding:2px 0;align-items:flex-start;">';
  h+='<span style="font-size:11px;flex-shrink:0;margin-top:1px;" title="'+(isRec?'Постоянна задача — само за информация':'Бюлетин — само за информация')+'">'+(isRec?'🔁':'📰')+'</span>';
  h+='<span style="font-size:13px;font-weight:500;flex:1;line-height:1.35;color:#334155;">'+esc(t.title||'')+' '+taskTypeBadgeHtml('notice')+'</span>';
  h+='</div>';
  h+=bulRevHtml(t);
  if(t.description)h+='<div class="bul-desc" style="margin:0 0 4px 16px;">'+linkify(t.description)+'</div>';
  return h;
}
/* ─── ПОСТОЯННА ЗАДАЧА, ИЗКЛЮЧЕНА ЗА СЕДМИЦАТА ─────────────────
   Седмицата е тази на ПОКАЗАНИЯ бюлетин, не днешната: админ, превключил на
   минала седмица, вижда изключванията на минала седмица. Ключът минава през
   понеделника на curBul, за да е същият, който смятат „Днес", банерът и
   едж функциите от дата (виж recurringSkipWeekOf() в shared.js).
   За обекта изключената задача НЕ се рендира (от 15.10.2026, bulSkipHidden).
   Глобалният изглед я сивее само при глобално изключване; магазинното вади
   обекта от брояча X/18, но задачата си остава. */
function bulSkipWeek(){
  return recurringSkipWeekOf(curBul ? weekDays(curBul.week_number,curBul.year)[0] : new Date());
}
/* Обектът, спрямо който се гледа: null в глобален изглед. */
function bulSkipViewStore(){
  if(bulSeesAll()) return null;
  return (currentUser&&currentUser.store_name)||null;
}
/* Текстът на баджа или ''. store=null е глобалният изглед: при глобално
   изключване „тази седмица", иначе списъкът с изключените обекти. */
/* Скрита ли е постоянната задача от рендера (решение на Тенчо 15.10.2026):
   изключената за седмицата — за обекта или глобално — НЕ се показва на обекта
   никъде в Бюлетина (списък, календар, „План за деня"), включително Инфо.
   Сивият ред с баджа подвеждаше обектите. Глобалните роли (bulSkipViewStore
   е null) не се крият — те я виждат сива с „Върни" / ✕. Проверката стои
   ПРЕДИ taskIsNotice: до 15.10 Инфо задачите изобщо не стигаха до нея. */
function bulSkipHidden(t){
  var vs=bulSkipViewStore();
  return !!(vs&&t&&recurringIsSkipped(t.id,vs,bulSkips));
}
/* Пренесеният (отложен) ред на ИЗКЛЮЧЕНА постоянна задача — също скрит на
   обекта (15.10.2026, skip-hide-carried): задачата е отложена, после
   изключена за седмицата. Обикновените задачи нямат изключване — не се пипат.
   Филтърът е в рендера (план, календар, печат), не в bulCarriedRows(). */
function bulCarriedHidden(r){
  return !!(r&&r.kind==='recurring'&&bulSkipHidden(r.t));
}
function recSkipLabel(taskId,store){
  if(recurringIsSkipped(taskId,store,bulSkips)) return 'Не се изисква тази седмица';
  if(store) return '';
  var ss=recurringSkipStores(taskId,bulSkips);
  return ss.length ? 'Не се изисква: '+ss.join(', ') : '';
}
/* Причината и кой е изключил — в title, за да не удължава реда. Обектът
   вижда само редовете, които го засягат; глобалният изглед — всички. */
function recSkipReasonTitle(taskId,store){
  var id=String(taskId);
  return bulSkips.filter(function(s){
    if(!s||String(s.recurring_task_id)!==id) return false;
    return !store||s.store_name===null||s.store_name===undefined||s.store_name===store;
  }).map(function(s){
    var who=(s.store_name===null||s.store_name===undefined)?'Всички обекти':s.store_name;
    return who+(s.reason?': '+s.reason:'')+(s.created_by?' ('+(s.created_by===SKIP_AUTO_REV?'автоматично от График ревизии':s.created_by)+')':'');
  }).join('\n');
}
function recSkipBadgeHtml(taskId,store){
  var lbl=recSkipLabel(taskId,store);
  if(!lbl) return '';
  return '<span class="rec-skip-badge" title="'+escAttr(recSkipReasonTitle(taskId,store))+'" style="font-size:9.5px;font-weight:700;padding:1px 8px;border-radius:20px;background:#f1f5f9;color:#64748b;border:1px solid #cbd5e1;white-space:nowrap;">⏸ '+esc(lbl)+'</span>';
}
/* Ред в СЕДМИЧНИЯ КАЛЕНДАР за изключена задача — по модела на
   calNoticeRowHtml: без чекбокс и без брояч, защото за този обект (или за
   никого) няма какво да се отмята тази седмица. */
function calSkippedRowHtml(t,store){
  var h='<div class="rec-skip-row" style="display:flex;gap:5px;padding:2px 0;align-items:flex-start;">';
  h+='<span style="font-size:11px;flex-shrink:0;margin-top:1px;" title="Постоянна задача — не се изисква тази седмица">🔁</span>';
  h+='<span style="font-size:13px;font-weight:500;flex:1;line-height:1.35;color:#94a3b8;">'+esc(t.title||'')+' '+recSkipBadgeHtml(t.id,store)+'</span>';
  h+='</div>';
  return h;
}

/* ─── ИЗКЛЮЧВАНЕ / ВРЪЩАНЕ (само canEdit) ──────────────────────
   Баджът за редактора е с КОНТРОЛИ: при магазинно изключване всеки обект
   има ✕, който трие САМО своя ред; при глобално — един „Върни". Двете
   съжителстват, ако някой изключи задачата глобално, след като вече е
   имало магазинни редове — тогава се виждат и двете, нищо не се крие.
   След всеки запис/триене изключванията се ТЕГЛЯТ наново от базата
   (bulReloadSkips), не се кърпят в паметта: иначе отворен отдавна таб или
   втори админ виждат различно от базата — точно механизмът зад дублираните
   отметки от 10.09.2026. */
function recSkipEditBadgeHtml(t){
  var h='';
  var btnCss='border:none;background:none;color:#dc2626;cursor:pointer;font-size:11px;font-weight:700;padding:0 0 0 3px;line-height:1;';
  var pill='font-size:9.5px;font-weight:700;padding:1px 8px;border-radius:20px;background:#f1f5f9;color:#64748b;border:1px solid #cbd5e1;white-space:nowrap;';
  if(recurringIsSkipped(t.id,null,bulSkips)){
    h+='<span class="rec-skip-badge" title="'+escAttr(recSkipReasonTitle(t.id,null))+'" style="'+pill+'">⏸ Не се изисква тази седмица</span>';
    h+='<button class="rec-unskip-all" data-rid="'+escAttr(t.id)+'" onclick="unskipRecurring(this.dataset.rid,null,this)" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:5px;padding:1px 8px;font-size:10px;cursor:pointer;white-space:nowrap;">↩ Върни</button>';
  }
  var ss=recurringSkipStores(t.id,bulSkips);
  if(ss.length){
    h+='<span class="rec-skip-badge rec-skip-stores" title="'+escAttr(recSkipReasonTitle(t.id,null))+'" style="'+pill+'">⏸ Не се изисква: '+ss.map(function(s){
      return '<span class="rec-skip-store">'+esc(s)+'<button class="rec-unskip-store" data-rid="'+escAttr(t.id)+'" data-store="'+escAttr(s)+'" title="Върни за '+escAttr(s)+'" onclick="unskipRecurring(this.dataset.rid,this.dataset.store,this)" style="'+btnCss+'">✕</button></span>';
    }).join(', ')+'</span>';
  }
  return h;
}
/* Презарежда изключванията за показаната седмица и прерисува. */
function bulReloadSkips(){
  return loadRecurringSkips(bulSkipWeek()).then(function(rows){
    bulSkips=Array.isArray(rows)?rows:[];
    renderBulletin();
  });
}
function closeRecurringSkipModal(){ var e=document.getElementById('rsk-modal-ov'); if(e)e.remove(); }
function openRecurringSkipModal(taskId){
  if(!canEdit()||!curBul) return;
  var t=recurringTasks.find(function(x){ return String(x.id)===String(taskId); });
  if(!t) return;
  if(recurringIsSkipped(t.id,null,bulSkips)){ toast('Задачата вече е изключена за всички обекти тази седмица','#d97706'); return; }
  /* Същият източник на обекти като брояча X/18 — reportableStoresCache,
     стеснен до target_stores на задачата, ако тя не е за всички. */
  loadReportableStores().then(function(reach){
    var scope=(t.target_stores&&t.target_stores.length)
      ? t.target_stores.filter(function(s){ return reach.indexOf(s)>=0; })
      : reach.slice();
    var already=recurringSkipStores(t.id,bulSkips);
    var wkDays=weekDays(curBul.week_number,curBul.year);
    var chips=scope.map(function(s){
      var was=already.indexOf(s)>=0;
      return '<button type="button" class="rsk-chip" data-store="'+escAttr(s)+'" data-on="0"'+(was?' disabled title="Вече е изключен за тази седмица"':'')+' onclick="recSkipChipToggle(this)" style="border:1px solid '+(was?'#e2e8f0':'#cbd5e1')+';background:'+(was?'#f1f5f9':'#fff')+';color:'+(was?'#94a3b8':'#475569')+';border-radius:20px;padding:4px 11px;font-size:12px;cursor:'+(was?'default':'pointer')+';">'+(was?'✓ ':'')+esc(s)+'</button>';
    }).join('');
    var existing=document.getElementById('rsk-modal-ov'); if(existing) existing.remove();
    var ov=document.createElement('div');
    ov.className='bov open'; ov.id='rsk-modal-ov';
    ov.innerHTML='<div class="bmod" style="width:460px;">'+
      '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">⏸ Не за тази седмица</div>'+
      '<div style="font-size:12px;color:#64748b;margin-bottom:14px;">'+esc(t.title||'')+' · Седмица '+curBul.week_number+' ('+fmtD(wkDays[0])+'–'+fmtD(wkDays[6])+')</div>'+
      '<label style="display:flex;align-items:center;gap:6px;font-size:13px;margin-bottom:6px;cursor:pointer;"><input type="radio" name="rsk-mode" id="rsk-mode-all" value="all" checked> Всички обекти</label>'+
      '<label style="display:flex;align-items:center;gap:6px;font-size:13px;margin-bottom:8px;cursor:pointer;"><input type="radio" name="rsk-mode" id="rsk-mode-stores" value="stores"> Само избраните обекти</label>'+
      '<div id="rsk-chips" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">'+(chips||'<span style="font-size:12px;color:#94a3b8;">Няма обекти в обхвата на задачата.</span>')+'</div>'+
      '<label class="fl">Причина (по избор)</label>'+
      '<textarea class="fi" id="rsk-reason" rows="2" placeholder="Напр. инвентаризация, ремонт..."></textarea>'+
      '<div style="font-size:11px;color:#94a3b8;margin-top:6px;">Задачата остава активна. Следващата седмица важи отново.</div>'+
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">'+
        '<button onclick="closeRecurringSkipModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
        '<button id="rsk-save" data-rid="'+escAttr(t.id)+'" onclick="submitRecurringSkip(this.dataset.rid)" style="border:none;background:#475569;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запиши</button>'+
      '</div></div>';
    document.body.appendChild(ov);
  });
}
/* Чип за обект. Избор на чип превключва и режима на „Само избраните" —
   иначе човек отбелязва обекти, а записът тръгва за всички. */
function recSkipChipToggle(btn){
  if(btn.disabled) return;
  var on=btn.getAttribute('data-on')!=='1';
  btn.setAttribute('data-on',on?'1':'0');
  btn.style.background=on?'#eff6ff':'#fff';
  btn.style.borderColor=on?'#2563eb':'#cbd5e1';
  btn.style.color=on?'#1e40af':'#475569';
  btn.style.fontWeight=on?'700':'400';
  if(on){ var r=document.getElementById('rsk-mode-stores'); if(r) r.checked=true; }
}
function submitRecurringSkip(taskId){
  var btn=document.getElementById('rsk-save');
  if(!btn||btn.disabled||!curBul) return;
  var allR=document.getElementById('rsk-mode-all');
  var isAll=!!(allR&&allR.checked);
  var picked=Array.prototype.slice.call(document.querySelectorAll('#rsk-chips .rsk-chip[data-on="1"]'))
    .filter(function(c){ return !c.disabled; })
    .map(function(c){ return c.getAttribute('data-store'); });
  if(!isAll&&!picked.length){ toast('Избери поне един обект или „Всички обекти"','#d97706'); return; }
  var reasonEl=document.getElementById('rsk-reason');
  var reason=reasonEl?(reasonEl.value||'').trim():'';
  var wk=bulSkipWeek();
  var wkDays=weekDays(curBul.week_number,curBul.year);
  var lo=toLocalISO(wkDays[0]), hi=toLocalISO(wkDays[6]);
  var label=btn.textContent;
  var unlock=function(){ btn.disabled=false; btn.textContent=label; };
  /* Заключено ПРЕДИ първата заявка — двоен клик иначе праща два POST-а,
     а вторият се връща с 409 и изглежда като грешка. */
  btn.disabled=true; btn.textContent='⏳ Записване...';
  /* Отметките за седмицата — ПРЯСНО от базата, не recurringComps: той е за
     показаната седмица, но може да е остарял (друг таб, друго устройство).
     Отметките НЕ се трият — само се казва, че ще спрат да се броят. */
  sbGet('task_completions','recurring_task_id=eq.'+taskId+'&status=eq.done&completion_date=gte.'+lo+'&completion_date=lte.'+hi+'&select=store_name,completion_date').then(function(rows){
    var hit=(Array.isArray(rows)?rows:[]).filter(function(c){ return isAll||picked.indexOf(c.store_name)>=0; });
    if(hit.length){
      var per={}; hit.forEach(function(c){ per[c.store_name]=(per[c.store_name]||0)+1; });
      var list=Object.keys(per).map(function(s){ return s+(per[s]>1?' ×'+per[s]:''); }).join(', ');
      if(!confirm('Вече има '+hit.length+(hit.length===1?' отметка':' отметки')+' за тази седмица: '+list+'.\n\nОтметките остават в базата, но няма да се броят, докато задачата е изключена. Да продължа ли?')){ unlock(); return; }
    }
    var who=currentUser.display_name||currentUser.email;
    var base={recurring_task_id:taskId, year:wk.year, week_number:wk.week, reason:reason||null, created_by:who};
    var body=isAll ? [Object.assign({store_name:null},base)]
                   : picked.map(function(s){ return Object.assign({store_name:s},base); });
    return sbPost('recurring_task_skips',body).then(function(res){
      if(res&&res.ok){
        closeRecurringSkipModal();
        toast(isAll?'⏸ Изключена за всички обекти тази седмица':'⏸ Изключена за: '+picked.join(', '));
        return bulReloadSkips();
      }
      /* 409 = частичните уникални индекси: някой друг вече е изключил
         (задачата, седмицата[, обекта]). Целият масив се отхвърля заедно,
         затова се презарежда и човек вижда реалното състояние. */
      if(res&&res.status===409){
        closeRecurringSkipModal();
        toast('Вече е изключена от друг — показвам актуалното състояние','#d97706');
        return bulReloadSkips();
      }
      unlock();
      toast('Грешка при изключването: '+sbErrMsg(res),'#dc2626');
    });
  });
}
/* store=null → глобалният ред; иначе САМО редът на този обект. Трие по
   (задача, седмица[, обект]) — не по id, за да не зависи от това колко
   стар е bulSkips в паметта. */
function unskipRecurring(taskId,store,btn){
  if(!canEdit()||!curBul) return;
  if(btn){ if(btn.disabled) return; btn.disabled=true; }
  var wk=bulSkipWeek();
  var q='recurring_task_id=eq.'+taskId+'&year=eq.'+wk.year+'&week_number=eq.'+wk.week+
        (store?'&store_name=eq.'+encodeURIComponent(store):'&store_name=is.null');
  /* Задача към „График ревизии" (22.12.2026): общият ред не се трие, а СЪЩИЯТ ред
     става белег „върната" (една заявка) — иначе следващата промяна или импорт на
     графика би изключила седмицата пак. 409 = белегът вече го има → само триене. */
  var linked=!store&&((recurringTasks||[]).some(function(x){ return String(x.id)===String(taskId)&&x.linked_module==='rev-schedule'; })||
    bulSkips.some(function(s){ return s&&String(s.recurring_task_id)===String(taskId)&&s.created_by===SKIP_AUTO_REV; }));
  var op=linked
    ? sbPatch('recurring_task_skips',q,{store_name:SKIP_RETURNED, reason:'Върната от '+(bulActor()||'—')+' на '+fmtDate(today())})
        .then(function(r){ return r&&r.status===409 ? sbDelete('recurring_task_skips',q) : r; })
    : sbDelete('recurring_task_skips',q);
  return op.then(function(res){
    if(!res||!res.ok){
      if(btn) btn.disabled=false;
      toast('Грешка при връщането: '+sbErrMsg(res),'#dc2626');
      return;
    }
    /* count 0 = вече е върната от друг. Не е грешка — презареждането
       показва истината. count null = броят е неизвестен, не „нищо". */
    toast(res.count===0 ? 'Вече е върната — обновявам' : (store?'↩ Върната за '+store:'↩ Върната за всички обекти'), res.count===0?'#d97706':undefined);
    return bulReloadSkips();
  });
}
function calItemStatusHtml(itemId,kind,targetStores,dateStr,windowDates){
  var compsArr = kind==='recurring' ? recurringComps : bulComps;
  var idField = kind==='recurring' ? 'recurring_task_id' : 'task_id';
  /* Ако извикващият подаде dateStr - completion_date трябва да съвпада с
     ТОЗИ ден (многодневна задача, обикновена или постоянна). Ако не подаде
     dateStr (стара постоянна задача - 1 ден/всеки ден) - без филтър по дата,
     изпълнението остава завинаги, както досега.
     windowDates (задача с прозорец) бие dateStr: отметка на кой да е ден от
     прозореца брои за целия — иначе офисът вижда 3 различни числа за една и
     съща единица работа, по едно на ден от прозореца. */
  var dateMatches = function(c){
    if(windowDates&&windowDates.length) return windowDates.indexOf(c.completion_date||'')>=0;
    return !dateStr || (c.completion_date||null)===dateStr;
  };
  if(bulSeesAll()){
    /* Знаменателят са обектите, които РЕАЛНО могат да отметнат — същият
       източник като седмичния имейл (report.js). Преди тук стоеше
       allStoresCache (таблицата stores, 23 записа): броеше Централен офис,
       двата логистични склада и обекти без нито един акаунт, затова задача,
       изпълнена от всичките 18, показваше 18/23 и никога не позеленяваше.
       target_stores също минава през същия филтър — задача, насочена към
       обект без акаунт, иначе пак би броила недостижим обект. */
    var reach = (typeof reportableStoresCache!=='undefined'&&reportableStoresCache&&reportableStoresCache.length) ? reportableStoresCache : null;
    if(!reach) return '';
    var scope = (targetStores&&targetStores.length)
      ? targetStores.filter(function(s){ return reach.indexOf(s)>=0; })
      : reach;
    /* Обхватът се е изпразнил след филтъра — задачата е насочена само към
       обекти без достъп. Не връщаме празно: изчезнала контрола изглежда като
       счупен рендер (правило 11). Тире с обяснение казва истината. */
    if(!scope.length) return '<span title="Няма обект с достъп до тази задача" style="font-size:11px;font-weight:700;color:#94a3b8;margin-left:4px;white-space:nowrap;cursor:help;">—</span>';
    /* Изключен за седмицата обект не е дължим — излиза от ЗНАМЕНАТЕЛЯ си,
       не остава като вечно „неизпълнил". Отделно от проверката горе, защото
       причината е друга и заслужава друго обяснение, ако не остане никой. */
    if(kind==='recurring'){
      var skipped=recurringSkipStores(itemId,bulSkips);
      if(skipped.length) scope=scope.filter(function(s){ return skipped.indexOf(s)<0; });
      if(!scope.length) return '<span title="Не се изисква от нито един обект тази седмица" style="font-size:11px;font-weight:700;color:#94a3b8;margin-left:4px;white-space:nowrap;cursor:help;">⏸</span>';
    }
    /* Обект, ПРЕНЕСЪЛ явяването си за друг ден (postponed_to), излиза от
       знаменателя на ТОЗИ ден — броенето му е на новия, където се показва със
       собствен ред „⏱ … 🏬 обект". Иначе денят го чака вечно като неизпълнил,
       а новият го брои втори път. Старите отложени редове без дата нямат
       postponed_to и се държат както досега: остават в знаменателя. */
    var movedAway = scope.filter(function(s){
      return compsArr.some(function(c){ return c[idField]===itemId && c.store_name===s && dateMatches(c) && !!c.postponed_to; });
    });
    if(movedAway.length){
      scope = scope.filter(function(s){ return movedAway.indexOf(s)<0; });
      if(!scope.length) return '<span title="Пренесена за друг ден от всички обекти" style="font-size:11px;font-weight:700;color:#7c3aed;margin-left:4px;white-space:nowrap;cursor:help;">⏱</span>';
    }
    /* „Не се отнася за нас" (not_applicable) — обектът ИЗЛИЗА от знаменателя:
       17/17, не 17/18. Нито изпълнил, нито пропуснал, точно както излизат
       изключеният за седмицата и пренесеният другаде ден. Търсенето тук НЕ
       минава през dateMatches: редът носи деня на ЗАЯВЯВАНЕТО, а заявката
       важи за цялата задача (виж bulNaComp). Остане ли празно — казваме го с
       думи, вместо да върнем 0/0. */
    var naStores = scope.filter(function(s){
      return compsArr.some(function(c){ return c[idField]===itemId && c.store_name===s && c.status==='not_applicable'; });
    });
    if(naStores.length){
      scope = scope.filter(function(s){ return naStores.indexOf(s)<0; });
      if(!scope.length) return '<span title="'+escAttr('Не се отнася за нито един обект: '+naStores.join(', '))+'" style="font-size:11px;font-weight:700;color:#64748b;margin-left:4px;white-space:nowrap;cursor:help;">🚫</span>';
    }
    var done = scope.filter(function(s){
      return compsArr.some(function(c){ return c[idField]===itemId && c.store_name===s && dateMatches(c) && (c.status||'done')==='done'; });
    }).length;
    var naTip = naStores.length ? escAttr('🚫 Не се отнася за: '+naStores.join(', ')+' — извадени от броя') : '';
    return '<span'+(naTip?(' title="'+naTip+'" style="cursor:help;'):' style="')+
      'font-size:11px;font-weight:700;color:'+(done===scope.length&&scope.length?'#16a34a':'#94a3b8')+';margin-left:4px;white-space:nowrap;">'+
      done+'/'+scope.length+(naStores.length?' <span style="font-weight:400;color:#64748b;">🚫'+naStores.length+'</span>':'')+'</span>';
  }
  var store = currentUser && currentUser.store_name;
  if(!store) return '';
  var mine = compsArr.find(function(c){ return c[idField]===itemId && c.store_name===store && dateMatches(c); });
  if(!mine) return '<span style="width:6px;height:6px;border-radius:50%;background:#cbd5e1;display:inline-block;margin-left:4px;flex-shrink:0;margin-top:4px;"></span>';
  var color = mine.status==='postponed' ? '#d97706' : '#16a34a';
  return '<span style="width:6px;height:6px;border-radius:50%;background:'+color+';display:inline-block;margin-left:4px;flex-shrink:0;margin-top:4px;"></span>';
}

var DNAMES = ['Понеделник','Вторник','Сряда','Четвъртък','Петък','Събота','Неделя'];
var DKEYS  = ['mon','tue','wed','thu','fri','sat','sun'];

/* ═══ МНОГОДНЕВНИ ЗАДАЧИ — задача може да е дължима на НЯКОЛКО конкретни дни
   (напр. Пон+Вт+Ср), не само 1. Ново поле due_dates (масив) с fallback към
   старото due_date (единично) за обратна съвместимост със съществуващите
   задачи. Всеки ден се отмята ОТДЕЛНО (completion_date на всеки запис). ═══ */
function taskDueDates(t){
  if(t.due_dates && t.due_dates.length) return t.due_dates.map(function(d){return String(d).slice(0,10);});
  if(t.due_date) return [String(t.due_date).slice(0,10)];
  return [];
}
function taskIsDueOnDate(t, dateStr){
  return taskDueDates(t).indexOf(dateStr) >= 0;
}
/* Многодневна = НЯКОЛКО ОТДЕЛНИ задължения. Прозоречната задача не е такава:
   тя има едно състояние и минава по единично-дневния път навсякъде (календар,
   блок по отдел, печат, „План за деня"). Отрязването е ТУК, в предиката, а не
   на шестте места, които го питат — иначе едно от тях неизбежно ще остане с
   брояча „X/4 дни отметнати" за задача, която се отмята веднъж.
   Огледално на recurringIsMultiDay(), където решението е същото. */
function taskIsMultiDay(t){ return !taskIsWindow(t) && taskDueDates(t).length > 1; }
function taskDueLabel(t){
  var dates = taskDueDates(t);
  if(!dates.length) return '';
  var lbl = dates.map(function(d){
    var dt = new Date(d+'T00:00:00');
    return dt.toLocaleDateString('bg-BG',{day:'numeric',month:'numeric'});
  });
  /* Прозорец: „28.9–30.9" — тире, не запетая. Запетаята чете като три отделни
     задължения, а тук денят е един, с разрешено по-рано (същото решение като
     при recurringDueLabel). */
  if(taskIsWindow(t)) return lbl[0]+'–'+lbl[lbl.length-1];
  return lbl.join(', ');
}
/* Multi-select checkbox списък за избор на конкретни дни (Пон-Нед) при
   поставяне/редакция на задача. selectedDates: масив от YYYY-MM-DD низове. */
function dueDatesCheckboxesHtml(selId, days, selectedDates){
  selectedDates = selectedDates || [];
  var h = '<div id="'+selId+'" style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;">';
  DKEYS.forEach(function(key,i){
    var iso = toLocalISO(days[i]);
    var checked = selectedDates.indexOf(iso)>=0;
    h += '<label style="display:flex;align-items:center;gap:5px;font-size:11.5px;color:#374151;cursor:pointer;">' +
      '<input type="checkbox" value="'+iso+'"'+(checked?' checked':'')+' style="width:13px;height:13px;cursor:pointer;">' + DNAMES[i].slice(0,3) +
      '</label>';
  });
  h += '</div>';
  return h;
}
function readDueDatesCheckboxes(selId){
  var wrap = document.getElementById(selId);
  if (!wrap) return [];
  return Array.prototype.slice.call(wrap.querySelectorAll('input[type=checkbox]:checked')).map(function(cb){ return cb.value; });
}

/* ═══ „ПРОЗОРЕЦ ДО ПОСЛЕДНИЯ ДЕН" ВЪВ ФОРМАТА (01.10.2026) ═════════════════
   Същият контрол като при постоянните задачи, за еднократна с няколко дни.
   Показва се САМО при 2..6 избрани дни и изключен „Срок в следваща седмица" —
   извън това е безсмислен и CHECK-ът в базата не би го допуснал.

   При НОВА задача е включен по подразбиране: „изложи до събота" е почти винаги
   едно задължение, а не N. Старите задачи остават с това, което им е записано —
   редакцията НЕ ги превключва сама.

   Редът с последицата се пази ВИДИМ и когато чекбоксът е скрит (1 ден), защото
   точно той казва какво ще стане: „Сега: 1 отметка — само вторник". Изчезнал
   контрол без обяснение изглежда като счупен рендер (правило 11). При „Срок в
   следваща седмица" се крие всичко — там моделът го обяснява самото поле.

   Надписът минава през recWindowNoteText() — СЪЩИЯ, който пише и при
   постоянните. Датите се превеждат до индекси на дни; две формулировки за едно
   и също нещо значат, че утре едната ще остане непоправена. */

/* ЖЕЛАНОТО състояние по форма, отделно от чекбокса. Без него „включен по
   подразбиране" се губи: при отваряне на формата избраните дни са НУЛА, тоест
   прозорецът е неприложим и taskWinSync() коректно размаркира чекбокса — а
   избере ли човек после три дни, няма откъде да се върне включен (sync само
   изключва, никога не включва сам). Затова намерението се помни тук и
   чекбоксът е негова ПРОЕКЦИЯ през „приложимо ли е сега".
   Пише се на три места и само на тях: при рендер на полето (началната
   стойност — нова задача true, редакция = записаното), при щракване по самия
   чекбокс (taskWinChanged) и в openTaskModal() при повторно отваряне на вече
   рендерираната форма. */
var taskWinWant = {};
function taskWinNoteText(dates, checked){
  var idxs=(dates||[]).map(function(d){
    return (new Date(String(d).slice(0,10)+'T00:00:00').getDay()+6)%7;
  }).sort(function(a,b){ return a-b; });
  return recWindowNoteText(idxs, checked);
}
function taskWindowFieldHtml(prefix, selectedDates, checked){
  var dates=selectedDates||[];
  var usable=dates.length>1 && dates.length<7;
  /* Рендерът на полето ОБЯВЯВА и началното намерение — това е мястото, където
     двата викащи казват каква да е стойността (нова задача / записаното). */
  taskWinWant[prefix]=!!checked;
  return '<div id="'+prefix+'-win-box" style="margin-top:6px;">'+
    '<label id="'+prefix+'-win-wrap" style="display:'+(usable?'flex':'none')+';align-items:center;gap:7px;font-size:12.5px;color:#374151;cursor:pointer;">'+
      '<input type="checkbox" id="'+prefix+'-win"'+((checked&&usable)?' checked':'')+
      ' onchange="taskWinChanged(\''+prefix+'\')" style="width:14px;height:14px;cursor:pointer;">'+
      'Прозорец до последния ден (една отметка за целия период)</label>'+
    '<div id="'+prefix+'-win-note" style="font-size:11px;color:#475569;margin:3px 0 0 21px;">'+
      esc(taskWinNoteText(dates, checked&&usable))+'</div></div>';
}
/* Щракване по самия чекбокс — СМЕНЯ намерението, после преизчислява. Отделна
   функция от taskWinSync нарочно: sync трябва да може да се вика от промяна по
   дните, без да чете чекбокса като ново решение на човека. */
function taskWinChanged(prefix){
  var cb=document.getElementById(prefix+'-win');
  taskWinWant[prefix]=!!(cb&&cb.checked);
  taskWinSync(prefix);
}
/* Преизчислява се при всяка промяна по дните, по самия прозорец И по „Срок в
   следваща седмица" — трите влизат в едно и също решение. */
function taskWinSync(prefix){
  var cb=document.getElementById(prefix+'-win');
  var box=document.getElementById(prefix+'-win-box');
  var wrap=document.getElementById(prefix+'-win-wrap');
  if(!cb||!box||!wrap) return;
  var spans=document.getElementById(prefix+'-span-on');
  var spanOn=!!(spans&&spans.checked);
  var dates=readDueDatesCheckboxes(prefix+'-due-dates');
  var usable=!spanOn && dates.length>1 && dates.length<7;
  box.style.display=spanOn?'none':'block';
  wrap.style.display=usable?'flex':'none';
  /* Чекбоксът е проекция на намерението: включен само когато е И желан, И
     приложим. Така изборът на дните не изтрива решението на човека и обратно. */
  cb.checked=usable && !!taskWinWant[prefix];
  var note=document.getElementById(prefix+'-win-note');
  if(note) note.textContent=taskWinNoteText(dates, cb.checked);
}
/* Закача се на контейнера с дните — едно слушане вместо onchange на седем места
   (същото, което прави recWindowBindDays за постоянните). */
function taskWinBindDays(prefix){
  var days=document.getElementById(prefix+'-due-dates');
  /* Пази от двойно закачане: формата за НОВА задача живее в рендера на изгледа
     и openTaskModal() може да се извика няколко пъти без пререндер. Двама
     слушатели не чупят нищо (taskWinSync е идемпотентна), но са от нещата, по
     които после се диагностицира грешно. */
  if(days && !days.dataset.winBound){
    days.dataset.winBound='1';
    days.addEventListener('change', function(){ taskWinSync(prefix); });
  }
  taskWinSync(prefix);
}
/* Стойността за запис. Прочита се от ЖИВОТО състояние, не от подразбирането:
   извън 2..6 дни или при многоседмична връща false, тоест CHECK-ът в базата
   няма как да се задейства от формата. */
function readTaskWindow(prefix){
  var cb=document.getElementById(prefix+'-win');
  if(!cb||!cb.checked) return false;
  var spans=document.getElementById(prefix+'-span-on');
  if(spans&&spans.checked) return false;
  var n=readDueDatesCheckboxes(prefix+'-due-dates').length;
  return n>1 && n<7;
}

/* ═══ СРОК В ПО-КЪСНА СЕДМИЦА — КОНТРОЛЪТ ВЪВ ФОРМАТА ═══════════════════
   Отметката изключва седемте дни и обратно: срокът е ЕДИН ден (така го
   изисква и bulletin_tasks_spans_single_day_chk), а „няколко дни + друга
   седмица" значи няколко отмятания, тоест обратното на „една отчетност".
   Границите: от понеделника на СЛЕДВАЩАТА седмица до spans_from+27, тоест
   най-много четири седмици заедно с текущата. Същите числа са и в базата —
   тук са, за да не стига човекът до 400 от PostgREST. */
function bulSpanMinDate(days){ return toLocalISO(new Date(days[6].getFullYear(),days[6].getMonth(),days[6].getDate()+1)); }
function bulSpanMaxDate(days){ return toLocalISO(new Date(days[0].getFullYear(),days[0].getMonth(),days[0].getDate()+27)); }
function spanFieldHtml(prefix, days, task){
  var due = taskSpanDue(task);
  var on = !!due;
  return '<div style="border:1px solid '+(on?'#a5f3fc':'#e2e8f0')+';border-radius:8px;padding:8px 10px;margin-top:6px;background:'+(on?'#ecfeff':'#fff')+';">'+
    '<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:#0e7490;cursor:pointer;font-weight:600;">'+
      '<input type="checkbox" id="'+prefix+'-span-on"'+(on?' checked':'')+' data-days="'+prefix+'-due-dates" onchange="bulSpanToggle(this)" style="width:14px;height:14px;cursor:pointer;">'+
      '🗓 Срок в следваща седмица'+
    '</label>'+
    '<div id="'+prefix+'-span-wrap" style="display:'+(on?'block':'none')+';margin-top:6px;">'+
      '<input type="date" class="fi" id="'+prefix+'-span-due" value="'+(due||'')+'" min="'+bulSpanMinDate(days)+'" max="'+bulSpanMaxDate(days)+'" style="margin:0;">'+
      '<div style="font-size:10.5px;color:#64748b;margin-top:4px;">Един ден, най-много 4 седмици напред ('+bulDM(bulSpanMinDate(days))+' – '+bulDM(bulSpanMaxDate(days))+'). Задачата се вижда всяка седмица дотогава, отмята се веднъж и се брои в седмицата на срока.</div>'+
      '<label class="fl" style="margin-top:8px;">В сила от (по избор)</label>'+
      '<input type="date" class="fi" id="'+prefix+'-span-start" value="'+((task&&task.starts_on)?String(task.starts_on).slice(0,10):'')+'" min="'+toLocalISO(days[0])+'" max="'+bulSpanMaxDate(days)+'" style="margin:0;">'+
      '<div style="font-size:10.5px;color:#64748b;margin-top:4px;">Празно = от понеделника на тази седмица ('+bulDM(toLocalISO(days[0]))+'). Преди тази дата обектите НЕ виждат задачата и не могат да я отметнат; офисът я вижда с „⏳ в сила от".</div>'+
    '</div></div>';
}
/* Отметката и седемте дни са взаимно изключващи се — иначе остава да се гадае
   кое от двете е „срокът". */
function bulSpanToggle(cb){
  var prefix=String(cb.id).replace('-span-on','');
  var wrap=document.getElementById(prefix+'-span-wrap');
  if(wrap)wrap.style.display=cb.checked?'block':'none';
  var days=document.getElementById(cb.dataset.days);
  if(days){
    Array.prototype.slice.call(days.querySelectorAll('input[type=checkbox]')).forEach(function(x){
      if(cb.checked)x.checked=false;
      x.disabled=cb.checked;
    });
    days.style.opacity=cb.checked?'.45':'1';
  }
  /* Прозорецът зависи и от този превключвател: многоседмичната е ЕДИН ден срок,
     тоест прозорец няма какво да покрива. */
  taskWinSync(prefix);
}
/* Прочита контрола. Връща {spans:false} за обикновена задача, {spans:true,
   due, from} за многоседмична, {error} при невалидна дата. Проверките са
   тук, а не само в min/max: полето се пълни и от клавиатурата. */
function bulSpanRead(prefix, days){
  var cb=document.getElementById(prefix+'-span-on');
  if(!cb||!cb.checked) return {spans:false};
  var v=((document.getElementById(prefix+'-span-due')||{}).value||'').slice(0,10);
  if(!v) return {error:'Избери дата за срока в следващата седмица'};
  var lo=bulSpanMinDate(days), hi=bulSpanMaxDate(days);
  if(v<lo) return {error:'Срокът трябва да е след '+bulDM(days[6])+' — иначе е обикновена задача с ден от тази седмица'};
  if(v>hi) return {error:'Срокът е най-много 4 седмици напред (до '+bulDM(hi)+')'};
  /* „В сила от": между понеделника на седмицата и СРОКА. Горната граница е
     срокът, не +27 дни — задача, влизаща в сила след срока си, е невъзможна
     за изпълнение. Същите две неравенства са и CHECK в базата. */
  var from=toLocalISO(days[0]);
  var st=((document.getElementById(prefix+'-span-start')||{}).value||'').slice(0,10);
  if(st){
    if(st<from) return {error:'„В сила от" не може преди понеделника на седмицата ('+bulDM(from)+')'};
    if(st>v) return {error:'„В сила от" не може след срока ('+bulDM(v)+')'};
  }
  return {spans:true, due:v, from:from, startsOn:st||null};
}
/* Полетата за срока в тялото на заявката — един източник за новата задача и
   за редакцията. Многоседмична: due_date = due_dates[0] = избраният ден,
   spans_from = понеделникът на седмицата на бюлетина. Обикновена: spans_from
   се ЗАНУЛЯВА изрично, за да може многоседмична да стане обикновена. */
function bulSpanBody(span, dueDates){
  if(span.spans) return {due_date:span.due, due_dates:[span.due], spans_from:span.from, starts_on:span.startsOn||null};
  return {due_date:dueDates.length?dueDates[0]:null, due_dates:dueDates.length?dueDates:null, spans_from:null, starts_on:null};
}

/* ═══ МНОГОДНЕВНИ ПОСТОЯННИ ЗАДАЧИ — постоянна задача може да важи за
   НЯКОЛКО дни от седмицата (напр. Пон+Ср+Пет), не само 1/всеки ден. Ново
   поле due_weekdays (масив от 0-6) с fallback към старото due_weekday
   (единично) или "всеки ден" (due_time зададен, без due_weekday).
   За разлика от единичните постоянни задачи (изпълнението им е БЕЗ дата,
   веднъж завинаги), многодневна постоянна задача се отмята ОТДЕЛНО всеки
   ден ВСЯКА седмица - completion_date сочи КОНКРЕТНАТА календарна дата на
   тазседмичното Пон/Ср/Пет, затова нулирането следващата седмица идва
   естествено (нова дата), без нужда от отделна reset логика. */
function recTaskWeekdays(t){
  if(t.due_weekdays && t.due_weekdays.length) return t.due_weekdays.slice();
  if(t.due_weekday!==null && t.due_weekday!==undefined) return [t.due_weekday];
  return []; /* "всеки ден" (due_time) или без срок - без конкретни дни */
}
function recTaskIsMultiDay(t){ return recTaskWeekdays(t).length > 1; }
/* recWeekdaysCheckboxesHtml() / readRecWeekdaysCheckboxes() са дефинирани
   по-долу, до openRecurringModal() - виж там. */

function myDept(){
  var m={manager:'trade',sklad:'warehouse',kasa:'admin',accounting:'admin',logistics:'admin',admin:'admin',info:'trade'};
  return currentUser ? (m[currentUser.role]||'trade') : 'trade';
}
function canEdit(){return currentUser && ['admin','accounting'].indexOf(currentUser.role)>=0;}
/* ═══ СНАБДЯВАНЕТО ВИЖДА ВСИЧКО, САМО ЗА ЧЕТЕНЕ (решение на Тенчо 28.10.2026, А) ═══
   Повод: Миглена, „ЕТИКЕТ НА КАШОН" — задача за 8 обекта, която снабдителите
   не виждаха: supply НЕ е isGlobal() и Бюлетинът я третираше като обект
   „Централен офис". isGlobal() (shared.js) НЕ се пипа — ползва се в много
   модули. Тук, само в Бюлетина:
   · bulSeesAll() — изгледът на офиса: всички задачи, независимо от
     target_stores, броячите X/Y, „🏬 Само за", заявките „не се отнася" на
     обектите, изключените за седмицата — сиви, както при глобалните;
   · bulReadOnly() — supply няма нищо за отмятане: чекбоксът за изпълнение е
     празна клетка, а бутоните на обекта ги няма (те са зад !bulSeesAll()).
   Правата на офиса (canEdit — ✏️, 🗑, ⏸, ↩ Върни, 🔔, отметките „🔒") остават
   само за admin/accounting; правото за таб История — по isGlobal(). */
function bulReadOnly(){ return !!currentUser && currentUser.role==='supply'; }
function bulSeesAll(){ return isGlobal() || bulReadOnly(); }
/* Клетката на чекбокса за supply — подредбата на реда остава същата. */
function bulReadOnlyCellHtml(){
  return '<div class="bul-ro-cell" style="width:16px;flex-shrink:0;" title="Само за преглед"></div>';
}
/* Защита за стар таб / извикване отвън: supply не записва изпълнение. */
function bulReadOnlyBlocked(cb){
  if(!bulReadOnly()) return false;
  if(cb && cb.type==='checkbox') cb.checked = !cb.checked;
  toast('Бюлетинът е само за преглед за снабдяването','#d97706');
  return true;
}
function genId(){return Math.random().toString(36).slice(2,9);}

/* ═══════ ПРОМОЦИИ ══════════════════════════════════════════ */
function promoStatus(p,refDate){
  var t=refDate?new Date(refDate):new Date(); t.setHours(0,0,0,0);
  var s=new Date(p.start_date); s.setHours(0,0,0,0);
  var e=new Date(p.end_date); e.setHours(0,0,0,0);
  if(t>e) return 'expired';
  var daysToEnd=Math.round((e-t)/86400000);
  if(daysToEnd<=5) return 'expiring'; /* краят е близо (≤5 дни) - приоритет пред "стартираща", важи и за еднодневни маркери */
  if(t<s) return 'upcoming';
  return 'active';
}
/* Връща [понеделник, неделя] за дадена седмица/година - за филтриране и оценка на
   промоциите спрямо седмицата на РАЗГЛЕЖДАНИЯ бюлетин, не спрямо реалната дата днес.
   Позволява промоциите да са "автономни" за всяка седмица (стар бюлетин показва
   промоциите, важащи за тогавашната седмица, не текущите). */
function promoWeekRange(wk,yr){
  var days=weekDays(wk,yr); /* [пон..пет] */
  var mon=days[0];
  var sun=new Date(mon); sun.setDate(mon.getDate()+6);
  return {start:toLocalISO(mon), end:toLocalISO(sun), monday:mon};
}
var PROMO_STATUS_META={
  upcoming:{label:'⏳ Предстояща',bg:'#eff6ff',bdr:'#bfdbfe',c:'#1e40af'},
  active:{label:'✅ Активна',bg:'#f0fdf4',bdr:'#bbf7d0',c:'#166534'},
  expiring:{label:'⚠️ Изтича скоро',bg:'#fffbeb',bdr:'#fde68a',c:'#92400e'},
  expired:{label:'🔴 Изтекла',bg:'#fef2f2',bdr:'#fecaca',c:'#991b1b'}
};
function renderPromotionsSection(){
  if(!bulPromotions.length && !canEdit()) return '';
  var wr = (curBul && curBul.week_number && curBul.year) ? promoWeekRange(curBul.week_number, curBul.year) : null;
  var refDate = wr ? wr.monday : null;
  var visible=bulPromotions.filter(function(p){ return canEdit() || promoStatus(p,refDate)!=='expired'; });
  var expiringCount=bulPromotions.filter(function(p){return promoStatus(p,refDate)==='expiring';}).length;
  var h='<div class="bcard" id="sec-promo">';
  h+='<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">';
  h+='<div class="bsec" style="margin-bottom:0;">🎯 Промоции</div>';
  if(canEdit())h+='<button onclick="openPromoModal(null)" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">+ Добави промоция</button>';
  h+='</div>';
  if(canEdit() && expiringCount>0){
    h+='<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:7px;padding:8px 12px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">';
    h+='<span style="font-size:12px;color:#92400e;">⚠️ '+expiringCount+' промоци'+(expiringCount===1?'я изтича':'и изтичат')+' до 5 дни.</span>';
    h+='<button onclick="sendPromoExpiringNotification()" style="border:none;background:#d97706;color:#fff;border-radius:6px;padding:4px 12px;font-size:11px;font-weight:600;cursor:pointer;">🔔 Изпрати нотификация</button>';
    h+='</div>';
  }
  if(!visible.length){
    h+='<div style="text-align:center;padding:20px;color:#94a3b8;font-size:12px;">Няма активни промоции.</div>';
  }else{
    var groups=[
      {key:'upcoming',label:'🆕 Стартиращи скоро'},
      {key:'expiring',label:'⚠️ Изтичащи скоро'},
      {key:'active',label:'✅ Активни'},
      {key:'expired',label:'🔴 Изтекли'}
    ];
    groups.forEach(function(g){
      var inGroup=visible.filter(function(p){return promoStatus(p,refDate)===g.key;});
      if(!inGroup.length)return;
      h+='<div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.04em;margin:14px 0 6px;">'+g.label+' ('+inGroup.length+')</div>';
      h+='<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:4px;">';
      inGroup.forEach(function(p){
        h+=renderPromoCard(p,refDate);
      });
      h+='</div>';
    });
  }
  h+='</div>';
  return h;
}
function renderPromoCard(p,refDate){
  var st=promoStatus(p,refDate);
  var m=PROMO_STATUS_META[st];
  var dLabel=DEPTS[p.department]?DEPTS[p.department].label:'Всички';
  var h='<div style="background:'+m.bg+';border:1px solid '+m.bdr+';border-radius:7px;padding:9px 12px;flex:1;min-width:210px;position:relative;">';
  h+='<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">';
  h+='<div style="font-size:12px;font-weight:600;color:'+m.c+';">'+esc(p.title||'')+'</div>';
  h+='<span style="font-size:9px;font-weight:700;color:'+m.c+';white-space:nowrap;">'+m.label+'</span>';
  h+='</div>';
  if(p.description)h+='<div class="bul-desc" style="color:'+m.c+';opacity:.8;margin-top:2px;">'+linkify(p.description)+'</div>';
  h+='<div style="font-size:10px;color:'+m.c+';opacity:.7;margin-top:4px;">📅 '+fmtDate2(p.start_date)+' → '+fmtDate2(p.end_date)+' &nbsp;·&nbsp; '+dLabel+'</div>';
  if(canEdit()){
    h+='<div style="display:flex;gap:5px;margin-top:7px;">';
    if(st==='expiring'||st==='expired')h+='<button data-id="'+p.id+'" onclick="openExtendPromoModal(this.dataset.id)" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;">↻ Продължи</button>';
    h+='<button data-id="'+p.id+'" data-etitle="'+esc(p.title)+'" onclick="openNotifyScheduleModal(\'promotion\',this.dataset.id,this.dataset.etitle)" style="border:1px solid #fde68a;background:#fffbeb;color:#d97706;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;">🔔</button>';
    h+='<button data-id="'+p.id+'" onclick="openPromoModal(this.dataset.id)" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;">✏️</button>';
    h+='<button data-id="'+p.id+'" onclick="deletePromo(this.dataset.id)" style="border:1px solid #fecaca;background:#fff5f5;color:#dc2626;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;">✕</button>';
    h+='</div>';
  }
  h+='</div>';
  return h;
}
function fmtDate2(d){ if(!d) return '—'; var p=String(d).slice(0,10).split('-'); return p.length===3 ? p[2]+'.'+p[1]+'.'+p[0] : d; }

function openPromoModal(id){
  var p=id ? bulPromotions.find(function(x){return String(x.id)===String(id);}) : null;
  var existing=document.getElementById('promo-modal-ov'); if(existing)existing.remove();
  var ov=document.createElement('div');
  ov.className='bov open'; ov.id='promo-modal-ov';
  ov.innerHTML='<div class="bmod" style="width:440px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:14px;">🎯 '+(p?'Редактирай промоция':'Нова промоция')+'</div>'+
    '<label class="fl">Заглавие *</label><input class="fi" id="pm-title" value="'+escAttrVal(p?p.title:'')+'" placeholder="напр. -20% на градински инструменти">'+
    '<label class="fl">Описание</label><input class="fi" id="pm-desc" value="'+escAttrVal(p?p.description||'':'')+'" placeholder="Допълнителна информация, линк и т.н.">'+
    '<label class="fl">Отдел</label><select class="fi" id="pm-dept">'+
      '<option value="all"'+(!p||p.department==='all'?' selected':'')+'>Всички</option>'+
      deptOptsHtml(p&&p.department)+
    '</select>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">'+
    '<div><label class="fl">Начална дата *</label><input type="date" class="fi" id="pm-start" value="'+(p?String(p.start_date).slice(0,10):today())+'"></div>'+
    '<div><label class="fl">Крайна дата *</label><input type="date" class="fi" id="pm-end" value="'+(p?String(p.end_date).slice(0,10):'')+'"></div>'+
    '</div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">'+
    '<button onclick="var e=document.getElementById(\'promo-modal-ov\');if(e)e.remove();" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button data-id="'+(p?p.id:'')+'" onclick="submitPromo(this.dataset.id)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">'+(p?'💾 Запази':'Добави')+'</button>'+
    '</div></div>';
  document.body.appendChild(ov);
  setTimeout(function(){var el=document.getElementById('pm-title'); if(el)el.focus();},80);
}
/* Заявка към bulletin_promotions, филтрирана спрямо седмицата на curBul (ако е известна) */
function promoQueryForCurBul(){
  if(curBul && curBul.week_number && curBul.year){
    var wr=promoWeekRange(curBul.week_number,curBul.year);
    return 'active=eq.true&start_date=lte.'+wr.end+'&end_date=gte.'+wr.start+'&order=end_date.asc';
  }
  return 'active=eq.true&order=end_date.asc';
}
/* Презарежда bulPromotions спрямо текущо избраната седмица и рендира наново */
function reloadPromotions(){
  return sbGet('bulletin_promotions',promoQueryForCurBul()).then(function(pr){
    bulPromotions=Array.isArray(pr)?pr:[];
    renderBulletin();
  });
}
function submitPromo(id){
  var title=(document.getElementById('pm-title').value||'').trim();
  var start=document.getElementById('pm-start').value;
  var end=document.getElementById('pm-end').value;
  if(!title){toast('Въведи заглавие','#dc2626');return;}
  if(!start||!end){toast('Въведи начална и крайна дата','#dc2626');return;}
  if(end<start){toast('Крайната дата трябва да е след началната','#dc2626');return;}
  var data={
    title:title, description:document.getElementById('pm-desc').value||'',
    department:document.getElementById('pm-dept').value,
    start_date:start, end_date:end
  };
  /* Запис само през spravochnici-api (С1, 09.12.2026); при нова — active и created_by от сървъра. */
  var params={fields:data};
  if(id)params.id=id;
  spravochniciApi('promo_save',params).then(function(res){
    if(res.busy)return;
    if(!res.ok){toast(sprErrText('Грешка при запис',res),'#dc2626');return;}
    var el=document.getElementById('promo-modal-ov'); if(el)el.remove();
    toast(id?'✅ Записано!':'✅ Промоцията е добавена!');
    reloadPromotions();
  });
}
function deletePromo(id){
  if(!confirm('Изтрий промоцията?'))return;
  spravochniciApi('promo_deactivate',{id:id}).then(function(res){
    if(res.busy)return;
    if(!res.ok){toast(sprErrText('Грешка',res),'#dc2626');return;}
    bulPromotions=bulPromotions.filter(function(p){return String(p.id)!==String(id);});
    renderBulletin(); toast('✓ Изтрита');
  });
}
function openExtendPromoModal(id){
  var p=bulPromotions.find(function(x){return String(x.id)===String(id);});
  if(!p)return;
  var existing=document.getElementById('promo-ext-ov'); if(existing)existing.remove();
  var ov=document.createElement('div');
  ov.className='bov open'; ov.id='promo-ext-ov';
  ov.innerHTML='<div class="bmod" style="width:360px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:6px;">↻ Продължи промоцията</div>'+
    '<div style="font-size:13px;color:#64748b;margin-bottom:14px;">'+esc(p.title||'')+'</div>'+
    '<label class="fl">Нова крайна дата *</label><input type="date" class="fi" id="pmx-end" value="'+String(p.end_date).slice(0,10)+'">'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">'+
    '<button onclick="var e=document.getElementById(\'promo-ext-ov\');if(e)e.remove();" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button data-id="'+p.id+'" onclick="submitExtendPromo(this.dataset.id)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">✓ Продължи</button>'+
    '</div></div>';
  document.body.appendChild(ov);
}
function submitExtendPromo(id){
  var newEnd=document.getElementById('pmx-end').value;
  if(!newEnd){toast('Въведи дата','#dc2626');return;}
  var p=bulPromotions.find(function(x){return String(x.id)===String(id);});
  if(p && newEnd<String(p.start_date).slice(0,10)){toast('Датата трябва да е след началото на промоцията','#dc2626');return;}
  spravochniciApi('promo_extend',{id:id,end_date:newEnd}).then(function(res){
    if(res.busy)return;
    if(!res.ok){toast(sprErrText('Грешка',res),'#dc2626');return;}
    if(p)p.end_date=newEnd;
    var el=document.getElementById('promo-ext-ov'); if(el)el.remove();
    renderBulletin(); toast('✅ Промоцията е удължена!');
  });
}
/* Композира заглавие+съобщение за изтичащите промоции. Връща null ако няма такива. */
function composePromoExpiringMessage(){
  var expiring=bulPromotions.filter(function(p){return promoStatus(p)==='expiring';});
  if(!expiring.length)return null;
  var titles=expiring.map(function(p){return p.title;}).join(', ');
  var title='⚠️ Изтичащи промоции';
  var msg=expiring.length===1 ? titles+' изтича до 5 дни.' : expiring.length+' промоции изтичат до 5 дни: '+titles;
  return {title:title,msg:msg,count:expiring.length};
}
function sendPromoExpiringNotification(){
  var m=composePromoExpiringMessage();
  if(!m){toast('Няма изтичащи промоции','#dc2626');return;}
  if(typeof pushToAll!=='function'){toast('Нотификациите не са налични в момента','#dc2626');return;}
  pushToAll(m.title,m.msg).then(function(res){
    if(res && res.ok) toast('🔔 Нотификацията е изпратена!');
    else toast('❌ Грешка при изпращане на нотификация','#dc2626');
  });
}
/* ═══════ ИЗВЕСТИЯТА НЕ ТРЪГВАТ ОТ БРАУЗЪРА (от 27.08.2026) ═══════════
   Тук стояха autoCheckBulletinNotifications / autoCheckPromoNotifications /
   autoCheckDailyDeadlines — пращаха push при ЗАРЕЖДАНЕ на Бюлетина от админ,
   а защитата срещу повторение беше localStorage на неговия браузър. Тоест
   двама админи в един ден = две известия, а нула админи = нула известия.

   На 27.08.2026 в 08:50 това сработи на живо: „📅 3 срока днес — Осчетоводяване
   на минуси (08:30), СПРАВКА МИНУСИ (20:00), Вечерен оборот (20:00)" отиде до
   ВСИЧКИ. Три отделни дефекта в едно съобщение: тръгна според това кой е
   отворил портала; отиде до всички, а не до обекта, чиито са задачите; и
   съобщи вечерни задачи в осем и половина сутринта.

   Заместникът е едж функцията `bulletin-notify`, тема `today_deadlines`: крон,
   два часа преди часа на задачата (най-рано 08:00), само неотметнатото и само
   задачите на съответния обект. Два механизма за едно и също значеха по две
   известия на ден — клиентският отпада.

   Промоциите СЪЗНАТЕЛНО остават без автоматичен заместник: по-добре нищо,
   отколкото известие, което тръгва според това кой е отворил портала. Ръчният
   бутон при изтичащите промоции (sendPromoExpiringNotification) работи както
   досега.

   Ръчният бутон за днешните срокове (sendDailyDeadlinesNotification, менюто
   „🔔 Нотификации") също остава — резерв, докато новата тема се докаже. */



/* WEEK */
function weekNum(d){
  var dt=new Date(d); dt.setHours(0,0,0,0);
  dt.setDate(dt.getDate()+3-(dt.getDay()+6)%7);
  var w1=new Date(dt.getFullYear(),0,4);
  return 1+Math.round(((dt-w1)/86400000-3+(w1.getDay()+6)%7)/7);
}
function weekDays(wk,yr){
  var s=new Date(yr,0,1+7*(wk-1));
  var d=s.getDay(); if(d<=4)s.setDate(s.getDate()-d+1); else s.setDate(s.getDate()+8-d);
  return [0,1,2,3,4,5,6].map(function(i){var x=new Date(s);x.setDate(s.getDate()+i);return x;});
}
function fmtD(d){return d.getDate()+'.'+(d.getMonth()<9?'0':'')+(d.getMonth()+1);}
/* Локален YYYY-MM-DD без UTC конверсия - toISOString() бута датата с 1 ден назад за UTC+2/+3 (България).
   От 13.09.2026 дава същото като localDateISO(d) в shared.js (през нея минава и today()); остава. */
function toLocalISO(d){
  var y=d.getFullYear(), m=String(d.getMonth()+1).padStart(2,'0'), day=String(d.getDate()).padStart(2,'0');
  return y+'-'+m+'-'+day;
}

/* ─── ЗАКЛЮЧВАНЕ НА ОТМЯТАНЕТО ПО ДАТА ──────────────────────
   Отмятане се допуска САМО за днешния ден. Всеки друг ден е заключен.
   Защо не се допуска наваксване в рамките на седмицата (както беше между
   65e75f9 и този комит): отмятането е твърдение КОГА е свършена работата.
   Ако в петък може да се отметне понеделник, отметката значи „твърдя, че съм
   го свършил", а не „свърших го тогава" — проверка, която се попълва със
   задна дата, престава да е проверка.
   Датата е местна. Писано, когато today() от shared.js беше UTC и в ранните
   часове по българско време (UTC+3 лятно) връщаше вчера — магазинът би губил
   първите часове от работния ден. От 13.09.2026 today() също е местна
   (localDateISO) и дава същото; сравнението остава с toLocalISO(), защото
   клетките на календара се строят с него.
   completion_date === null (стари постоянни задачи) НЕ се заключва — тези
   отмятания персистират завинаги по съществуващия дизайн. */
function bulTodayISO(){ return toLocalISO(new Date()); }
/* null = отключено · 'future' = денят още не е настъпил · 'past' = денят е приключил */
function bulDateLockReason(cdate){
  if(!cdate) return null;
  var t=bulTodayISO();
  if(cdate===t) return null;
  return cdate>t ? 'future' : 'past';
}
/* Втора причина за заключване, независима от датата: задача, чието изпълнение
   се доказва от данни, а не от твърдение. Вечерният оборот се отмята сам при
   записа в daily_turnover, затова ръчният чекбокс е затворен и за днешния ден
   — иначе обект може да се отметне, без да е подал оборот, и Бюлетинът ще
   брои друго число от имейла. */
/* ═══ МОДУЛИ С АВТОМАТИЧНО ОТМЯТАНЕ — ЕДИН РЕГИСТЪР (02.10.2026) ═══════════
   Задача, чието изпълнение се ДОКАЗВА ОТ ДАННИ, а не от твърдение: обектът не
   я отмята, не я отлага и не може да каже „не се отнася за нас" — вместо
   квадратче вижда сив надпис какво остава да се направи.

   Дотук списъкът беше два низа в едно условие, а етикетът — тройна тернарна
   проверка на три различни места. Третият модул („За връщане") показа цената:
   три места за пипане и нито едно, което да каже КОИ са модулите. Сега
   добавянето на четвърти е един ред ТУК.

   Ключът е този на bulTaskLinkKey() / linked_module на постоянната задача:
   'transit-auto' е ключът на ВСЯКА задача с linked_module 'transit' (от
   08.11.2026 — винаги автоматична, без auto_complete и за многодневна);
   bulTaskLinkKey го дава, а linked_module в базата си остава 'transit'.

   reason се ПАЗИ дословно ('auto', 'auto-transit'): tests/oborot-bulletin-link
   и tests/transit-auto-complete се закачат за тези низове и за етикетите им.
   Преименуване заради естетика би счупило два теста за нищо. */
var BUL_AUTO_MODULES = {
  'oborot': {
    reason: 'auto',
    label:  'Отмята се автоматично при запис на оборота',
    tab:    'Вечерен оборот',
    cls:    'bul-auto-oborot'
  },
  'transit-auto': {
    reason: 'auto-transit',
    label:  'Отмята се автоматично от Стока на път',
    tab:    'Стока на път',
    cls:    'bul-auto-transit',
    unit:   ['необработен ред', 'необработени реда']
  },
  /* „За връщане" са ДВЕ задачи (07.10.2026) — по една за всеки source на
     stock_returns. Етикетът и класът са общи нарочно: за обекта това е една и съща
     автоматика. Причината е различна (регистърът изисква уникални причини,
     tests/auto-modules-registry), но етикетът е същият. */
  'stock-returns-complaint': {
    reason: 'auto-returns',
    label:  'Отмята се автоматично от „За връщане"',
    tab:    '„За връщане"',
    cls:    'bul-auto-returns',
    unit:   ['запис без актуализация от понеделник', 'записа без актуализация от понеделник']
  },
  'stock-returns-diff': {
    reason: 'auto-returns-diff',
    label:  'Отмята се автоматично от „За връщане"',
    tab:    '„За връщане"',
    cls:    'bul-auto-returns',
    unit:   ['запис без актуализация от понеделник', 'записа без актуализация от понеделник']
  },
  /* „РАЗЛИКИ ЛОГИСТИЧНИ СКЛАДОВЕ" (04.10.2026). Влиза в сила от датата в
     AUTO_COMPLETE_FROM (shared.js) — дотогава задачата си остава ръчна, иначе
     остава ден без нито един начин да бъде отметната. */
  'stock-diff': {
    reason: 'auto-diff',
    label:  'Отмята се автоматично от Разлики',
    tab:    'Разлики',
    cls:    'bul-auto-diff',
    unit:   ['ред чака отговор', 'реда чакат отговор']
  },
  /* „ЗАРЕЖДАНЕ АРТИКУЛИ НА Л.М." (05.10.2026). Отметка от supply_sync_completions
     (тригер върху supply_entries + часов крон), от 12.10.2026. Надписът е
     „попълнено X от Y бланки" — bulAutoPending['supply'] = {done,total}. */
  'supply': {
    reason:   'auto-supply',
    label:    'Отмята се автоматично от Зареждане',
    tab:      'Зареждане',
    cls:      'bul-auto-supply',
    progress: ['бланка', 'бланки']
  },
  /* „СПРАВКА МИНУСИ" (29.10.2026). Отметка от bulletin-notify (runMinusAutoTick,
     крон на 15 мин), completed_by 'auto:minusi' — когато обектът няма незакрит
     непопълнен минус след днешното качване (или, без качване — от due_time на
     задачата, днес 20:00, до края на деня).
     САМО за обектите от app_settings.minus_stores (storeOn): невключеният
     обект отмята ръчно, както досега. Броят — mnLoadSummary от minusi.js,
     същото правило като известието minus_unfilled. */
  'minusi': {
    reason:  'auto-minusi',
    label:   'Отмята се автоматично от Минуси',
    tab:     'Минуси',
    cls:     'bul-auto-minusi',
    unit:    ['непопълнен', 'непопълнени'],
    storeOn: function(){ return typeof mnStoreOn==='function' && !!currentUser && mnStoreOn(currentUser.store_name); }
  },
  /* „СПРАВКА ПРАЗНИ ПАЛЕТИ" (02.11.2026). Отметка от pallets_sync_completions
     (тригер при запис в transport_pallets + часов крон), completed_by
     'auto:pallets', completion_date — денят на срока (петък): справка в
     седмицата, записана до петък 17:00. Не разотмята. Брояч няма — надписът е
     „⏳ отмята се от Палети". От AUTO_COMPLETE_FROM['pallets'] (shared.js). */
  'pallets': {
    reason: 'auto-pallets',
    label:  'Отмята се автоматично от Палети',
    tab:    'Палети',
    cls:    'bul-auto-pallets'
  }
};
function bulAutoModuleOf(linkedModule, todayISO){
  var m = BUL_AUTO_MODULES[linkedModule];
  if(!m) return null;
  /* Модул, автоматичен само за част от обектите (Минуси) — за останалите
     квадратчето си е ръчно. */
  if(m.storeOn && !m.storeOn()) return null;
  /* Модул с дата на влизане в сила не е автоматичен ПРЕДИ нея: квадратчето
     трябва да работи до последния ден преди превключването. Датата е една за
     портала и за базата — AUTO_COMPLETE_FROM в shared.js. */
  if(typeof autoCompleteActive==='function' && !autoCompleteActive(linkedModule, todayISO)) return null;
  return m;
}
function bulAutoLocked(linkedModule){ return !!bulAutoModuleOf(linkedModule); }
/* Ключът за заключване на задача. Задача, свързана със „Стока на път"
   (linked_module 'transit'), е автоматична ВИНАГИ — решение на Тенчо
   08.11.2026 (transit-auto-always-schema.sql): auto_complete НЕ се чете, и
   многодневната се отмята за всеки свой ден. До тогава беше по избор и само
   еднодневна — 379d9f9d… (05–08.11) остана с неотметнати 07–08.11 при
   обработени всички редове. Същият ключ пътува в data-linked до обработчиците. */
function bulTaskLinkKey(t){
  if(!t) return '';
  if(t.linked_module==='transit') return 'transit-auto';
  return t.linked_module||'';
}
/* Броят необработени входящи редове на обекта в Стока на път — САМО за
   надписа до автоматичната задача. Не решава нищо: отметката идва от тригера.
   null = не е зареден (офис, няма такава задача, заявката още тече). */
/* Броячите за надписите, по ключ на автоматичен модул — ЕДИН източник.
   Дотук числото за Стока на път живееше в собствена глобална променлива
   (bulTransitPending); две места за едно число е точно разминаването, което
   после никой не забелязва. null/липсва = не е зареден. */
var bulAutoPending = {};
function bulLoadTransitPending(){
  bulAutoPending['transit-auto']=null;
  if(bulSeesAll()||!currentUser||!currentUser.store_name) return;
  var autoT=bulTasks.filter(function(t){return bulTaskLinkKey(t)==='transit-auto';});
  if(!autoT.length) return;
  /* Прозорец по импорта, ако ВСИЧКИ такива задачи са с „В сила от": критерият
     в базата (transit_store_done_since) брои само редове, внесени от
     starts_on − 7 дни насам, и надписът трябва да казва същото. „Внесен" е
     imported_at (кога импортът последно е видял реда), не created_at — от
     03.11.2026 таблицата не се изчиства и стар ред пази стария created_at. Иначе на
     starts_on обектът чете „⏳ 12 необработени реда" от СТАРАТА партида, а
     тригерът не ги гледа. Има ли и една задача без starts_on, прозорец няма —
     за нея важат всички редове и по-тесният брой би излъгал в другата посока. */
  var winFrom=null;
  autoT.forEach(function(t){
    if(!t.starts_on) return;
    var w=bulShiftISO(String(t.starts_on).slice(0,10),-7);
    if(!winFrom||w<winFrom) winFrom=w;
  });
  var winQ=(winFrom&&autoT.every(function(t){return !!t.starts_on;})) ? '&imported_at=gte.'+winFrom : '';
  sbGet('goods_transit','store_name=eq.'+encodeURIComponent(currentUser.store_name)+winQ+
        /* NULL статус е „необработен" — както coalesce(status,'pending') в
           transit_store_done и броячът в transit.js. */
        '&direction=eq.incoming&or=(status.eq.pending,status.is.null)&reviewed_at=is.null&recon_at=is.null&archived_at=is.null&select=id').then(function(rows){
    if(!Array.isArray(rows)) return;
    bulAutoPending['transit-auto']=rows.length;
    renderBulletin();
  });
}
/* „За връщане": невзетите записи БЕЗ актуализация в прозореца на седмицата —
   същият критерий, по който базата отмята задачата (stock_returns_store_done).
   Прозорецът е понеделник → min(днес, денят на срока); тук горната граница е
   днес, защото надписът казва какво остава ДНЕС. Бъдеща дата не се зачита —
   два реда в базата са 2028/2029 (печатна грешка) и не бива да минават за
   актуализация. */
var BUL_RETURNS_SOURCES = { 'stock-returns-complaint':'complaint', 'stock-returns-diff':'diff' };
function bulLoadReturnsPending(){
  Object.keys(BUL_RETURNS_SOURCES).forEach(function(k){ bulAutoPending[k]=null; });
  if(bulSeesAll()||!currentUser||!currentUser.store_name) return;
  /* Понеделникът на тази седмица се смята НА МЯСТО и съзнателно НЕ се изнася
     в помощник на име bulWeekMondayISO: това име е запазено като капан в
     tests/bulletin-completion-day-lock.test.js — беше махнато заедно с
     „наваксването" (отмятане на минал ден) и връщането му значи, че правилото
     пак се е разхлабило. Тук въпросът е друг (прозорецът на седмицата за
     брояча), затова и нова глобална не се въвежда. */
  var today=bulTodayISO();
  var mon=(function(){
    var d=new Date(today+'T00:00:00');
    d.setDate(d.getDate()-((d.getDay()+6)%7));
    return toLocalISO(d);
  })();
  Object.keys(BUL_RETURNS_SOURCES).forEach(function(key){
    var src=BUL_RETURNS_SOURCES[key];
    var task=(recurringTasks||[]).filter(function(t){ return t && t.linked_module===key && !taskIsNotice(t); })[0];
    if(!task) return;
    /* Денят на срока за тази седмица — за изключението по-долу. Същото като
       due_idx в stock_returns_tasks_for_week: due_weekdays[0], иначе
       due_weekday; 0 = понеделник. Няма ден → няма изключение.
       recurringTasks е слят за ПОКАЗАНАТА седмица, а базата смята за
       ДНЕШНАТА — затова денят се взема от основния запис + версията за mon. */
    var base=(recurringAll||[]).filter(function(t){ return t && String(t.id)===String(task.id); })[0] || task;
    var cur=recurringApplyVersion(base, recurringVersions, mon) || task;
    var dueIdx=(cur.due_weekdays&&cur.due_weekdays.length) ? cur.due_weekdays[0] : cur.due_weekday;
    var due=null;
    if(dueIdx!==null && dueIdx!==undefined && dueIdx!=='' && !isNaN(Number(dueIdx))){
      var dd=new Date(mon+'T00:00:00'); dd.setDate(dd.getDate()+Number(dueIdx)); due=toLocalISO(dd);
    }
    /* source и в заявката, и във филтъра: всяка задача брои САМО записите от
       своя source — същото като p_source в stock_returns_store_done. */
    sbGet('stock_returns','store_name=eq.'+encodeURIComponent(currentUser.store_name)+
          '&status=eq.pending&source=eq.'+src+'&select=id,status,source,store_name,confirmed_date,confirmed_by,created_at').then(function(rows){
      if(!Array.isArray(rows)) return;
      var n=rows.filter(function(r){
        /* СТАТУСЪТ и source-ът и тук, не само в заявката: върне ли тя повече
           редове, чужди записи влизат в броя и надписът лъже обекта. */
        if((r.status||'pending')!=='pending') return false;
        if(r.source!==undefined && r.source!==src) return false;
        /* ВЛЯЗЪЛ В ДЕНЯ НА СРОКА — не се брои за тази седмица (22.10.2026,
           p_due в stock_returns_store_done; srCreatedOnDue в stock-returns.js).
           Местната дата на created_at, не UTC. */
        if(due && r.created_at){
          var cd=new Date(r.created_at);
          if(!isNaN(cd.getTime()) && toLocalISO(cd)===due) return false;
        }
        /* СЪЩОТО правило като в базата (stock_returns_store_done) и в таба „За
           връщане" (srNeedsUpdate): дата, поставена от офиса или от импорт, не
           е актуализация на обекта. Без тази проверка надписът тук би казвал
           „0 остават", а задачата нямаше да се отметне — най-лошото възможно
           разминаване.
           НЕ се вика srNeedsUpdate от stock-returns.js: тя се зарежда СЛЕД
           bulletin.js (index.html, 792 срещу 779) и тестовете вдигат модулите
           поотделно. Двете се сверяват ред по ред в
           tests/sr-needs-update.test.js — разминат ли се, тестът пада. */
        var d=r.confirmed_date?String(r.confirmed_date).slice(0,10):null;
        if(!d || d<mon || d>today) return true;
        return String(r.confirmed_by||'') !== ('store:'+(r.store_name||''));
      }).length;
      bulAutoPending[key]=n;
      renderBulletin();
    });
  });
}
/* „Зареждане": колко от активните бланки, които важат за обекта, са попълнени
   за ТАЗИ седмица — същото правило като supply_store_done() в базата (поне
   един ред с непразна стойност, 0 се брои, ИЛИ ред „Нямам нужда" в
   supply_no_need — от 13.10.2026). САМО за надписа: отметката идва от
   базата. Понеделникът се смята на място — вж. забележката при
   bulLoadReturnsPending за името bulWeekMondayISO. */
function bulLoadSupplyPending(){
  bulAutoPending['supply']=null;
  if(bulSeesAll()||!currentUser||!currentUser.store_name) return;
  var has=(recurringTasks||[]).some(function(t){ return t && t.linked_module==='supply' && !taskIsNotice(t); });
  if(!has) return;
  var store=currentUser.store_name;
  var mon=(function(){
    var d=new Date(bulTodayISO()+'T00:00:00');
    d.setDate(d.getDate()-((d.getDay()+6)%7));
    return toLocalISO(d);
  })();
  Promise.all([
    sbGet('supply_templates','select=id,active,target_stores&active=is.true'),
    sbGet('supply_entries','select=template_id,qty1,qty2&store_name=eq.'+encodeURIComponent(store)+'&week_start=eq.'+mon),
    sbGet('supply_no_need','select=template_id&store_name=eq.'+encodeURIComponent(store)+'&week_start=eq.'+mon)
  ]).then(function(res){
    /* sbGet връща масив и при провал — празен отговор НЕ е „0 от 0". */
    if(!Array.isArray(res[0])||!Array.isArray(res[1])||!Array.isArray(res[2])||!res[0].length) return;
    var mine=res[0].filter(function(t){
      return t.active!==false && (!t.target_stores||!t.target_stores.length||t.target_stores.indexOf(store)>=0);
    });
    var filled={};
    res[1].forEach(function(e){ if((e.qty1!==null&&e.qty1!==undefined) || (e.qty2!==null&&e.qty2!==undefined)) filled[e.template_id]=true; });
    res[2].forEach(function(n){ filled[n.template_id]=true; });
    bulAutoPending['supply']={done:mine.filter(function(t){return filled[t.id];}).length, total:mine.length};
    renderBulletin();
  });
}
/* „Минуси": непопълнените незакрити минуси на обекта — mnLoadSummary от
   minusi.js (същото правило като известието minus_unfilled и автоматичната
   отметка в bulletin-notify). САМО за надписа. minusi.js се зарежда след този
   файл — затова typeof. Чака флага за включените обекти (mnStoresReady). */
var bulMinusSeq = 0;
function bulLoadMinusPending(){
  bulAutoPending['minusi']=null;
  if(bulSeesAll()||!currentUser||!currentUser.store_name) return;
  if(typeof mnLoadSummary!=='function') return;
  var has=(recurringTasks||[]).some(function(t){ return t && t.linked_module==='minusi' && !taskIsNotice(t); });
  if(!has) return;
  var store=currentUser.store_name, seq=++bulMinusSeq;
  Promise.resolve(typeof mnStoresReady!=='undefined'&&mnStoresReady?mnStoresReady:null).then(function(){
    if(seq!==bulMinusSeq||!bulAutoModuleOf('minusi')) return;
    return mnLoadSummary([store]).then(function(res){
      if(seq!==bulMinusSeq) return;
      /* Провал → null, не 0: „0 непопълнени" от паднала заявка е твърдение без основание. */
      var r=res&&res.ok?res.rows.filter(function(x){ return x.store===store; })[0]:null;
      bulAutoPending['minusi']=r?r.unfilled:(res&&res.ok?0:null);
      renderBulletin();
    });
  });
}
/* „Разлики": редовете, чакащи ДЕЙСТВИЕ НА ОБЕКТА — същият критерий, по който
   базата отмята задачата (stock_diff_store_done) и по който модулът брои
   балончето на таба (sdUnreviewedCountFor). Броят е в РЕДОВЕ, не в бланки
   (решение на Тенчо): баджът на таба си остава бланки и го казва в подсказката
   си, а тук числото трябва да съвпада с „остават N реда" в самия таб.
   Правилото НЕ се вика от stock-differences.js: тя се зарежда СЛЕД bulletin.js
   (index.html), а тестовете вдигат модулите поотделно. Двете се сверяват в
   tests/stock-diff-auto-complete.test.js. */
function bulLoadDiffPending(){
  bulAutoPending['stock-diff']=null;
  if(bulSeesAll()||!currentUser||!currentUser.store_name) return;
  /* Складовете не дължат тази задача — тя е работа на магазина. */
  if(typeof isLogisticsWarehouseUser==='function' && isLogisticsWarehouseUser()) return;
  var has=(recurringTasks||[]).some(function(t){ return t && t.linked_module==='stock-diff' && !taskIsNotice(t); });
  if(!has) return;
  var store=currentUser.store_name;
  /* Редовете на НЕПРЕГЛЕДАНИТЕ МЕЖДУСКЛАДОВИ бланки на обекта, с вложената
     бланка (PostgREST embedding), за да не става втора заявка по report_id —
     онзи списък расте с броя бланки (засадата от sdRefreshTabBadge). */
  Promise.all([
    sbGet('stock_differences',
      'select=id,status,warehouse_response,store_response,difference_category,differences_reports!inner(id,store_name,reviewed,direction)'+
      '&differences_reports.store_name=eq.'+encodeURIComponent(store)+
      '&differences_reports.reviewed=eq.false'+
      '&differences_reports.direction=eq.interstore'),
    sbGet('stock_diff_swaps','select=from_line_id,to_line_id,from_store,to_store,status')
  ]).then(function(res){
    var lines=Array.isArray(res[0])?res[0]:[];
    var swaps=Array.isArray(res[1])?res[1]:[];
    bulAutoPending['stock-diff']=bulDiffStoreWaiting(lines, swaps, store).length;
    renderBulletin();
  });
}
/* Чака ли редът отговор ОТ ОБЕКТА. От 14.10.2026 — общото правило
   diffLineWaitsStore() от shared.js (огледало на stock_diff_store_done):
   само 'return' без отговор, без wrong_barcode / similar_item. Затова
   заявката горе тегли и difference_category. */
function bulDiffLineWaitsStore(l){
  return diffLineWaitsStore(l);
}
/* Редовете, които броят „⏳ N реда чакат отговор" — ЕДНО място за правилото
   (огледало на stock_diff_store_done). Изнесено от bulLoadDiffPending на
   24.10.2026, защото „Отвори →" в Разлики (sdBulWaitingReportIds в
   stock-differences.js) трябва да покаже ТОЧНО тези редове: трето копие на
   условието би се разминало мълчаливо. Всеки ред носи вложената си бланка
   (l.differences_reports: id, store_name, reviewed, direction). */
function bulDiffStoreWaiting(lines, swaps, store){
  /* Ходът е мой: 'linked' и аз съм изпращач, или 'sent' и аз съм получател.
     Ключът е по РЕД, защото редът трябва да е в МОЯ бланка. */
  var myMove={};
  (swaps||[]).forEach(function(x){
    if(!x) return;
    if(x.status==='linked' && x.from_store===store) myMove[String(x.from_line_id)]=1;
    if(x.status==='sent'   && x.to_store===store)   myMove[String(x.to_line_id)]=1;
  });
  return (lines||[]).filter(function(l){
    /* ФИЛТРИТЕ СЕ ПРОВЕРЯВАТ И ТУК, не само в заявката: върне ли тя повече
       (друг обект, прегледана бланка, доставчикова посока), броят лъже. */
    var r=l && l.differences_reports;
    if(!r || r.store_name!==store || r.reviewed || r.direction!=='interstore') return false;
    if(myMove[String(l.id)]) return true;
    return bulDiffLineWaitsStore(l);
  });
}
/* ═══════ ПОЛЕТО „ОПИСАНИЕ" ══════════════════════════════════════════════
   От 28.09.2026 е textarea, не input: описанията са по няколко изречения и в
   един ред от 40 знака не се четат. Показването зачита новия ред
   (`white-space:pre-line` в .bul-desc), значи текстът излиза както е въведен. */
/* Полето расте с текста, но не се свива под зададените редове. Вика се и при
   ОТВАРЯНЕ на формата за редакция — иначе дълго описание се отваря сгънато и
   изглежда като отрязано. */
function bulAutoGrow(el){
  if(!el) return;
  el.style.height='auto';
  /* 260px таван: по-високо поле избутва бутоните „Запази/Откажи" под ръба на
     модала и на телефон не се стига до тях. Оттам нататък полето скролира. */
  el.style.height=Math.min(el.scrollHeight,260)+'px';
}
/* Поставяне на линк, копиран от браузър/Word: клипбордът носи и text/html, в
   който линкът е <a href="…">текст</a>. Без това в полето влизаше само
   видимият текст (адресът се губеше) или голият адрес от 120 знака.
   Превръща се в кратката форма [текст](адрес), която linkify() разбира.
   Пипа се САМО когато в HTML-а има линк и текстът му е различен от адреса —
   иначе поставянето си остава каквото беше, включително обикновен текст. */
function bulDescPaste(ev){
  var el=ev&&ev.target; if(!el) return;
  var cb=ev.clipboardData||window.clipboardData; if(!cb) return;
  var html=''; try{html=cb.getData('text/html')||'';}catch(e){return;}
  if(!html) return;
  var plain=''; try{plain=cb.getData('text/plain')||'';}catch(e){plain='';}
  /* И АДРЕСЪТ, и текстът се вземат от ПАРСИРАН HTML, не с регекс върху суровия
     низ. Причината е бъг от 28.09.2026: в клипборда `&` е `&amp;`, тоест
     регексът даваше `?a=1&amp;b=2` и точно това влизаше в описанието. После
     linkify() го ескейпваше пак и в href оставаше `&amp;` — OneDrive и
     SharePoint отговаряха „Този елемент може да не съществува". Засягаше всеки
     адрес с `?` и `&`, тоест практически всички споделени файлове.
     getAttribute('href') връща стойността, РАЗКОДИРАНА от самия парсер — с
     нея се оправят наведнъж &amp;, &#39;, &quot; и всяко друго ентитие, без да
     се пише втори разкодировач.
     НЕ се ползва .href (свойството): то нормализира адреса спрямо страницата —
     добавя схема, маха точки, презаписва празните места — а тук трябва точно
     каквото е копирано.
     Парсва се с DOMParser, а НЕ с innerHTML на div: DOMParser дава инертен
     документ, в който `<img onerror=…>` от подхвърлен клипборд не се изпълнява
     и никакъв ресурс не се тегли. */
  var pdoc=null;
  try{ pdoc=new DOMParser().parseFromString(html,'text/html'); }catch(e){ return; }
  var link=pdoc?pdoc.querySelector('a[href]'):null;
  if(!link) return;
  var href=String(link.getAttribute('href')||'').trim();
  if(!/^(https?:\/\/|mailto:)/i.test(href)) return;
  var label=(link.textContent||'').replace(/\s+/g,' ').trim();
  if(!label||label===href) return;      /* нищо не печелим — остави го както е */
  if(label.length>120) label=label.slice(0,117)+'…';
  if(label.indexOf('[')>=0||label.indexOf(']')>=0) return;  /* би счупило формата */
  var ins='['+label+']('+href+')';
  if(plain&&plain.trim()===ins) return;  /* вече е в тази форма */
  ev.preventDefault();
  var a=el.selectionStart, b=el.selectionEnd, val=el.value||'';
  el.value=val.slice(0,a)+ins+val.slice(b);
  el.selectionStart=el.selectionEnd=a+ins.length;
  bulAutoGrow(el);
}
/* Надписът до автоматичната „Стока на път" за обекта. 0 не се изписва като
   число: sbGet връща [] и при провал, тоест „0 необработени" при неотметната
   задача би било твърдение без основание. */
/* Сивият надпис вместо квадратче — за ВСЕКИ автоматичен модул от регистъра.
   kind: 'regular' (ключът идва от bulTaskLinkKey) или 'recurring' (от
   linked_module). Броят идва от bulAutoPending[ключ] и е САМО за надписа — не
   решава нищо, отметката идва от базата.
   Класът на модула се пази (`bul-auto-transit`), защото tests/transit-auto-
   complete.test.js се закача за него; новият `bul-auto-note` е общият. */
/* „Чака ли нещо обекта" — по СЪЩИЯ брояч, по който се пише текстът отдолу.
   null/липсва (не е зареден, заявката е паднала) → НЕ: 0 от провалена заявка
   не е „нищо не чака", но не е и „чака" — тогава остава старият надпис. */
function bulAutoHasPending(key){
  var am = bulAutoModuleOf(key);
  if(!am) return false;
  var n = bulAutoPending[key];
  if(am.progress) return !!(n&&typeof n==='object'&&n.total>0&&n.done<n.total);
  return !!am.unit && typeof n==='number' && n>0;
}
/* opts.button === false — без „Отвори": календарът и „План за деня" вече
   имат бутон към модула и той поема филтъра (bulLinkedBtnClick). Главният
   списък няма такъв бутон, затова там „Отвори" стои до надписа.
   При чакащо (bulAutoHasPending) надписът е ЗАБЕЛЕЖИМ (22.10.2026: 16 от 19
   хикса на 21.10 са по автоматичните задачи — обектите не са знаели, че нещо
   ги чака). Текстовете са същите, само видът е друг. */
function bulAutoNoteHtml(t, done, kind, opts){
  if(!t||bulSeesAll()) return '';
  var key = kind==='recurring' ? (t.linked_module||'') : bulTaskLinkKey(t);
  var am = bulAutoModuleOf(key);
  if(!am) return '';
  var n = bulAutoPending[key], txt;
  if(done) txt='✓ от '+am.tab;
  else if(am.progress&&n&&typeof n==='object'&&n.total>0) txt='⏳ попълнено '+n.done+' от '+n.total+' '+(n.total===1?am.progress[0]:am.progress[1]);
  else if(typeof n==='number'&&n>0&&am.unit) txt='⏳ '+n+' '+(n===1?am.unit[0]:am.unit[1]);
  else txt='⏳ отмята се от '+am.tab;
  if(!done && bulAutoHasPending(key)){
    var withBtn = !(opts && opts.button===false);
    return '<span class="bul-auto-note '+am.cls+' bul-auto-pending" style="display:inline-block;font-size:12px;font-weight:700;color:#92400e;background:#fef3c7;border:1px solid #f59e0b;border-radius:6px;padding:2px 8px;margin-top:4px;">'+txt+'</span>'+
      (withBtn ? ' <button class="bul-auto-open" data-linked="'+escAttrVal(key)+'" onclick="bulOpenPending(this.dataset.linked)" style="margin-top:4px;border:1px solid #f59e0b;background:#fff;color:#92400e;border-radius:6px;padding:2px 10px;font-size:11.5px;font-weight:700;cursor:pointer;">Отвори →</button>' : '');
  }
  return '<span class="bul-auto-note '+am.cls+'" style="display:block;font-size:10px;font-weight:600;color:'+(done?'#16a34a':'#b45309')+';margin-top:2px;">'+txt+'</span>';
}
/* Запазено име — викачите за ЕДНОКРАТНИ задачи минават през него. */
function bulAutoTransitNoteHtml(t, done, opts){ return bulAutoNoteHtml(t, done, 'regular', opts); }
/* Подсказката за многодневна ЕДНОКРАТНА задача. Задача към Стока на път се
   отмята автоматично (от 08.11.2026 — винаги, и многодневна), затова за нея
   „отмятай в календара" е невярно: обектът няма какво да отмята. Другите
   многодневни — без промяна. Постоянните задачи не минават оттук: при тях
   Стока на път не е автоматична (bulTaskLinkKey е само за bulletin_tasks). */
function bulMultiIsAuto(t){ return bulTaskLinkKey(t)==='transit-auto'; }
function bulMultiHint(t, where){
  return bulMultiIsAuto(t)
    ? 'отмята се автоматично (виж 📅 Седмичен календар'+(where?' '+where:'')+')'
    : 'отмятай в 📅 Седмичен календар'+(where?' '+where:'');
}
function bulMultiIconTitle(t){
  return bulMultiIsAuto(t) ? 'Многодневна — отмята се автоматично (виж Седмичен календар)' : 'Многодневна — отмятай в Седмичен календар';
}
/* Отваря модула на автоматичната задача с филтъра „чака мен", където той
   съществува: Разлики — изгледът „Решени редове" + „📝 Чакат моя отговор";
   „За връщане" — подтабът на source-а + „Без актуализация". За останалите
   (Стока на път, Зареждане) — само модулът: филтър там няма. Глобалните на
   другите модули се пипат само ако модулът е зареден (typeof). */
function bulOpenPending(key){
  if(key==='stock-diff'){
    /* Чакащите редове са по НЕПРЕГЛЕДАНИ МЕЖДУСКЛАДОВИ бланки (правилото
       bulDiffStoreWaiting) и днес всичките са без тип (24.10.2026: 14 от 14),
       тоест в изгледа „Решени редове" (sdTableRows) ги няма — до 24.10 бутонът
       водеше там и показваше „Чакат моя отговор (0)" (Монтана). Картата в
       „Бланки за преглед" показва ВСИЧКИ редове на бланката, с и без тип,
       значи там нито един чакащ ред не остава невидим. Филтърът
       sdOnlyWaiting оставя само тези бланки; чипът над тях го маха.
       Магазин и търсене се изчистват — иначе биха скрили чакащото. */
    if(typeof sdView!=='undefined'){
      if(typeof sdDirTabsActive!=='function' || sdDirTabsActive()) sdDirTab='interstore';
      sdView='reports'; sdOnlyWaiting=true; sdStoreFilter=''; sdSearch='';
    }
  } else if(key==='transit-auto'){
    /* Задачата е за входящите доставки — без скока към „📥 Получавам" + „Чакат мен" (до 03.11.2026 — подтаб „Трансфери"). */
    if(typeof transitOpenFocusSkip!=='undefined') transitOpenFocusSkip=true;
  } else if(key==='stock-returns-diff'||key==='stock-returns-complaint'){
    if(typeof srFilter!=='undefined'){ srTab=(key==='stock-returns-diff')?'diff':'complaint'; srFilter='needs'; }
  } else if(key==='minusi'){
    /* Таб „Дневен" + „само непопълнени", без търсене и без „само с преоценени" — иначе би скрило чакащото. */
    if(typeof mnOnlyUnfilled!=='undefined'){ mnView='daily'; mnOnlyUnfilled=true; mnSearch=''; if(typeof mnOnlyPreoc!=='undefined') mnOnlyPreoc=false; }
  }
  /* 'transit-auto' е ключ на задача (bulTaskLinkKey), не име на таб. */
  showModule(key==='transit-auto' ? 'transit' : linkedModuleTab(key));
}
/* onclick на съществуващия бутон към модула (календар, „План за деня"):
   при чакащо и НЕотметнато — с филтъра, иначе както досега. */
function bulLinkedBtnClick(key, done){
  if(key==='rev-schedule') return 'rsOpenFromTask()'; /* графикът — на тази календарна седмица */
  return (!bulSeesAll() && !done && bulAutoHasPending(key)) ? 'bulOpenPending(this.dataset.linked)' : 'showModule(this.dataset.mod)';
}
/* completed_by на автоматичната отметка е служебен низ, не име на човек. */
function bulCompletedByLabel(v){
  if(v==='auto:transit') return 'автоматично от Стока на път';
  /* Обект без нито един входящ ред в партидата — няма какво да обработва
     (transit_mark_empty_stores в базата). Различава се от 'auto:transit'
     нарочно: „няма работа" и „свърши работата" не са едно и също в отчет. */
  if(v==='auto:transit-empty') return 'автоматично — няма входящи редове';
  /* „За връщане" (02.10.2026): всички невзети записи на обекта са с
     актуализация в прозореца на седмицата. */
  if(v==='auto:stock-returns') return 'автоматично от „За връщане"';
  /* „Разлики" (04.10.2026): обектът няма нито един ред, чакащ негово действие
     по междускладова разлика. */
  if(v==='auto:stock-diff') return 'автоматично от Разлики';
  /* „Зареждане" (05.10.2026): обектът има попълнена бланка във всяка активна
     бланка, която важи за него. */
  if(v==='auto:supply') return 'автоматично от Зареждане';
  /* „Минуси" (29.10.2026): обектът няма незакрит непопълнен минус. */
  if(v==='auto:minusi') return 'автоматично от Минуси';
  /* „Палети" (02.11.2026): справка в седмицата, записана до срока. */
  if(v==='auto:pallets') return 'автоматично от Палети';
  return v||'';
}
/* Бележката „Отмята се автоматично" във формите за задача. От 08.11.2026 НЕ е
   чекбокс: задача към Стока на път е автоматична винаги (bulTaskLinkKey).
   Стои в DOM-а и само се крие, когато свързаният таб не е Стока на път.
   checked — пази се в сигнатурата за викачите, не се ползва.
   prefix: 'tk' (нова) / 'etk' (редакция). */
function bulAutoCompleteFieldHtml(prefix, checked, linked){
  return '<div id="'+prefix+'-auto-wrap" style="display:'+(linked==='transit'?'flex':'none')+';align-items:center;gap:6px;font-size:12px;color:#b45309;margin-top:8px;">'+
    '⏳ Отмята се автоматично от Стока на път — за всеки ден от срока, когато обектът обработи всички входящи редове</div>';
}
function bulAutoCompleteToggle(prefix){
  var sel=document.getElementById(prefix+'-linked-module'), wrap=document.getElementById(prefix+'-auto-wrap');
  if(wrap) wrap.style.display=(sel&&sel.value==='transit')?'flex':'none';
}
/* auto_complete се пише true за всяка задача към Стока на път — само за
   прегледност на данните; базата и порталът не го четат за transit. */
function bulAutoCompleteRead(prefix, linkedModule){
  return linkedModule==='transit';
}
/* Автоматичната задача трябва да има поне един ден срок — базата пише
   отметка за ВСЕКИ ден от due_dates (от 08.11.2026; дотогава — само
   еднодневна). Без срок няма какво да се отметне, а обектът не може да я
   отметне ръчно. */
function bulAutoCompleteValid(auto, dueDates){
  if(!auto) return true;
  if(dueDates.length>=1) return true;
  toast('Задачата към Стока на път трябва да има срок — поне един ден', '#dc2626');
  return false;
}
/* Автоматичното бие датата: за такава задача чекбоксът е заключен винаги,
   независимо кой ден се гледа. */
/* ═══ МНОГОСЕДМИЧНА ЗАДАЧА — СРОК В ПО-КЪСНА СЕДМИЦА ═══════════════════
   Задачата е ЕДНА (един ред, едно отмятане на обект, едно X/18) и се вижда
   от седмицата, в която е поставена, до седмицата на срока. Правилата за
   видимост и броене са в shared.js (taskSpansWeeks / taskCountsInWeek /
   loadSpanningTasks), тук са само екранните последствия.
   spans_from като ISO низ, '' за обикновена задача — за data- атрибутите. */
/* Действителното начало: „В сила от" (starts_on), иначе понеделникът на
   седмицата (spans_from). Оттук тръгва и заключването на чекбокса — задача,
   която още не е в сила, не се отмята. */
function bulSpanOf(t){ return taskSpanStart(t) || ''; }
/* ═══ ЗАКЛЮЧВАНЕТО ПО ДЕН — ЕДНО ПРАВИЛО, НЕ ЧЕТИРИ ═══════════════════════
   Чекбоксът пита bulLockReason(cdate, linked, span) — той знае и за
   автоматичните модули, и за многоседмичните (отключени от starts_on до
   срока). Но входовете към отмятането, които получават само id и вид, питаха
   bulDateLockReason(cdate) — САМО датата. За многоседмична задача
   completion_date е СРОКЪТ (решение D1), тоест 15.10 при днес 05.10 излизаше
   'future' и модалът отказваше с „Денят още не е настъпил", докато чекбоксът
   до него минаваше. Точно това се случи на 05.10.2026 с „Надстройка в буса за
   превоз на PVC плоскости" (spans_from 28.09, starts_on 01.10, срок 15.10).
   Затова решението живее на ЕДНО място и всеки вход минава през него. */
function bulTaskByIdKind(kind, taskId){
  var arr = (kind==='recurring') ? recurringTasks : bulTasks;
  var t = (arr||[]).find(function(x){ return String(x.id)===String(taskId); });
  if(t) return t;
  /* Пренесената задача не е в списъка на седмицата — тя си има свой кеш. */
  return (typeof bulCarriedTaskById==='function') ? bulCarriedTaskById(kind||'regular', taskId) : null;
}
/* Пълната причина (автоматичен модул + многоседмична + дата) за задача, от
   която имаме само id и вид. Непозната задача → пада на самата дата, тоест
   старото поведение, вместо да отвори нещо наслуки. */
function bulLockReasonFor(kind, taskId, cdate){
  var t = bulTaskByIdKind(kind, taskId);
  if(!t) return bulDateLockReason(cdate);
  var lockKey = (kind==='recurring') ? (t.linked_module||'') : bulTaskLinkKey(t);
  return bulLockReason(cdate, lockKey, bulSpanOf(t));
}
/* Денят, в който многоседмичната е била ИЗПЪЛНЕНА — местна дата от
   completed_at. НЕ от completion_date: той при многоседмичната е винаги срокът
   (решение D1), тоест не казва нищо за това кога е свършена работата.
   През toLocalISO, не през slice на ISO низа: completed_at е UTC и между 00:00
   и 03:00 местно време денят се разминава (виж localDateISO в shared.js).
   Без completed_at пада на срока — редът пак се вижда, в деня на срока, вместо
   да изчезне. */
function bulSpanDoneDay(comp){
  if(!comp) return null;
  if(!comp.completed_at) return comp.completion_date ? String(comp.completion_date).slice(0,10) : null;
  var d = new Date(comp.completed_at);
  return isNaN(d.getTime()) ? (comp.completion_date ? String(comp.completion_date).slice(0,10) : null)
                            : toLocalISO(d);
}
/* completion_date за реда в КЛЕТКАТА на календара. За многоседмичната е срокът,
   не денят на клетката: тя се показва всеки ден от прозореца, но отметката ѝ е
   ЕДНА и носи срока — точно както я пише лентата досега и както я четат
   броячите, отчетите, „Днес" и известията. Ден на клетката тук би създал втори
   ред за същата задача и би счупил всичко това мълчаливо. */
function bulCellCdate(t, dateStr){
  return taskSpansWeeks(t) ? (taskSpanDue(t) || dateStr) : dateStr;
}
/* Задача, която още не е в сила, я вижда САМО офисът: той я е написал
   предварително и трябва да я вижда, обектът — не. */
/* „Офисът" тук е canEdit() (admin/accounting), НЕ isGlobal(): логистиката е
   глобална роля, но не вижда чернови, тоест гейтът в самата заявка
   (loadSpanningTasks с canEdit()) вече не ѝ дава задачата. С isGlobal() тук
   рендерът щеше да е готов да покаже нещо, което заявката не връща — две
   различни правила за един и същ въпрос. */
function bulTaskInForce(t){ return canEdit() || taskInForce(t, bulTodayISO()); }
/* Задача от ЧУЖД бюлетин: показва се тук, но се редактира там (решение 5,
   25.09.2026). openEditTaskModal строи дните от ПОКАЗАНАТА седмица, тоест
   запис оттук би преместил срока в нея, мълчаливо. */
function bulTaskIsForeign(t){
  return !!t && !!curBul && !!t.bulletin_id && String(t.bulletin_id)!==String(curBul.id);
}
/* Седмицата на показания бюлетин като 7 ISO дати — ключът за „брои ли се". */
function bulWeekISO(){
  if(!curBul) return [];
  return weekDays(curBul.week_number,curBul.year).map(toLocalISO);
}
/* Многоседмична задача, чийто срок е ИЗВЪН показаната седмица: вижда се,
   но не влиза в никой брояч — „в срок", не „неизпълнена". */
function bulSpanPending(t){
  return taskSpansWeeks(t) && !taskCountsInWeek(t, bulWeekISO());
}
/* Седмицата, в която е поставена задачата — от вградения bulletins при
   заявката за многоседмични, с резерва bulListCache (превключвателят). */
function bulSpanHomeLabel(t){
  var b=(t&&t.bulletins)||null;
  if(!b&&t&&t.bulletin_id) b=bulListCache.find(function(x){return String(x.id)===String(t.bulletin_id);})||null;
  if(b&&b.week_number) return 'С'+b.week_number;
  if(t&&t.week_number) return 'С'+t.week_number;
  return '';
}
/* Седмицата на СРОКА — за значката в по-ранните седмици. */
function bulSpanDueWeekLabel(t){
  var due=taskSpanDue(t);
  if(!due) return '';
  return 'С'+weekNum(new Date(due+'T00:00:00'));
}
/* „⏳ в сила от ДД.ММ" — в свой помощник, защото се ползва от два различни
   въпроса: „в сила ли е ДНЕС" (блокът по отдел) и „в сила ли е в ТОЗИ ДЕН"
   (клетката на календара и хартията). */
function bulSpanNotYetBadgeHtml(t){
  return '<span title="Обектите ще я видят на тази дата; дотогава е само тук" style="font-size:9.5px;font-weight:700;padding:1px 8px;border-radius:20px;background:#fef3c7;color:#92400e;border:1px solid #fde68a;white-space:nowrap;cursor:help;">⏳ в сила от '+bulDM(taskSpanStart(t))+'</span>';
}
function bulSpanBadgeHtml(t){
  if(!taskSpansWeeks(t)) return '';
  var due=taskSpanDue(t);
  if(!due) return '';
  /* Още не е в сила → това е по-важното от срока: офисът гледа задача, която
     обектите изобщо не виждат. */
  if(t.starts_on && !taskInForce(t, bulTodayISO())) return bulSpanNotYetBadgeHtml(t);
  var lbl = bulSpanPending(t)
    ? '🗓 Срок '+bulDM(due)+' · '+bulSpanDueWeekLabel(t)
    : '🗓 ↔ от '+bulSpanHomeLabel(t);
  return '<span title="Задача с срок в по-късна седмица — едно отмятане за целия период" style="font-size:9.5px;font-weight:700;padding:1px 8px;border-radius:20px;background:#ecfeff;color:#0e7490;border:1px solid #a5f3fc;white-space:nowrap;cursor:help;">'+lbl+'</span>';
}
/* Значката на свой ред под заглавието в клетката на календара — същият надпис,
   който носеше лентата „🗓 Със срок в следваща седмица". Отстъпът 16px го
   подравнява под текста, до чекбокса. */
function bulSpanBadgeRowHtml(t, dateISO){
  var b=bulSpanBadgeForDay(t, dateISO);
  return b ? '<div style="margin:0 0 4px 16px;">'+b+'</div>' : '';
}
/* Значката за КЛЕТКА — решава по деня на КЛЕТКАТА, не по днешната дата. Дни
   ПРЕДИ „в сила от" носят „⏳ в сила от ДД.ММ", от нея нататък — срока.
   Защо: bulSpanBadgeHtml() гледа bulTodayISO(), тоест на 01.10 задача „в сила
   от 01.10" показваше „Срок 08.10" и в клетките на 28–30.09 — а там тя още не
   важи и изглеждаше, че обектите я виждат от понеделник. Клетката е твърдение
   за СВОЯ ден, не за днес; блокът по отдел пита другото („в сила ли е ДНЕС") и
   затова продължава да вика bulSpanBadgeHtml() направо. */
function bulSpanBadgeForDay(t, dateISO){
  if(t && t.starts_on && dateISO){
    var from=taskSpanStart(t);
    if(from && String(dateISO).slice(0,10) < from) return bulSpanNotYetBadgeHtml(t);
  }
  return bulSpanBadgeHtml(t);
}
/* ОТКЪДЕ започва прозорецът на клетките. За обекта — от „в сила от"
   (taskSpanStart): преди тази дата задачата не го засяга и не я вижда никъде.
   За офиса — от spans_from, тоест от собствената седмица на задачата: той я е
   написал предварително и дотук я виждаше в лентата над календара, с бадж
   „⏳ в сила от". Лентата е махната на 01.10.2026, значи ако прозорецът започваше
   от starts_on за всички, задача с по-късно „в сила от" щеше да изчезне от
   седмицата, в която е поставена — точно от погледа на човека, който я пише.
   Ролево зависим прозорец, както е ролево зависима и видимостта в
   bulTaskInForce(). */
function bulSpanCellFrom(t){
  if(canEdit() && t && t.spans_from) return String(t.spans_from).slice(0,10);
  return taskSpanStart(t);
}
/* Редът „поставена е другаде" под заглавието, когато задачата идва от чужд
   бюлетин. Бутонът превключва на него — иначе човекът трябва да се сети сам
   в коя седмица да я търси. Само за admin/accounting: за обекта е без
   значение къде е поставена задачата — значката със срока му казва всичко. */
function bulSpanHomeNoteHtml(t){
  if(!bulTaskIsForeign(t)||!canEdit()) return '';
  var lbl=bulSpanHomeLabel(t);
  return '<div style="font-size:10px;color:#0e7490;margin-top:2px;">↔ Поставена в '+esc(lbl||'друга седмица')+
    ' · <button data-bid="'+esc(String(t.bulletin_id))+'" onclick="selectBulletin(this.dataset.bid)" style="border:1px solid #a5f3fc;background:#ecfeff;color:#0e7490;border-radius:5px;padding:1px 7px;font-size:10px;cursor:pointer;">Отвори '+esc(lbl||'седмицата')+'</button> за редакция'+
    '</div>';
}
/* Отмятането на многоседмична задача е отключено от понеделника на
   седмицата ѝ до СРОКА включително (решение 1, 25.09.2026). Преди
   публикуването обектът и без това не вижда бюлетина, затова долната
   граница е понеделникът, не датата на публикуване. След срока — заключено,
   както при всяка друга задача. completion_date остава СРОКЪТ: оттам идват
   „едно X/18" и „една отчетност", и точно това пише и
   transit_sync_completions() за автоматичната „Стока на път". */
/* ═══ КАКВО СЕ ПРАВИ НА ДАТА D ЗА ОБЕКТ S — ЕДИН ИЗТОЧНИК ═════════════════
   Дотук този подбор се строеше ТРИ пъти: в седмичния календар
   (renderBulView), в печата (pCal) и в таб „Днес" (today.js, по свой път за
   днешния ден). Трите вече се различаваха — по notice, по „в сила от" и по
   обхвата на постоянните — и всяко ново място щеше да е четвърто копие.
   „План за деня" е точно такова място, затова подборът излиза тук.

   Връща ЧЕТИРИТЕ групи, не готов HTML: календарът ги подрежда по отдели,
   планът — по час, печатът — по своя начин. Всеки изглед си пази markup-а.

   opts:
     includeNotice  (по подр. true)  — false изхвърля „Само за информация";
                                       печатът е чеклист за вършене, не табло.
     scopeRecurring (по подр. true)  — false НЕ филтрира постоянните по
                                       target_stores. Това е СЪЩЕСТВУВАЩО
                                       поведение на печата (pCal никога не е
                                       филтрирал постоянните по обект) и е
                                       запазено дословно, за да не се променя
                                       хартията мълчаливо. Виж claude/open-tasks.md.

   Изключените за седмицата („не за тази седмица") ОСТАВАТ в списъка, но
   решението „да се покаже ли" е на рендера, не на подбора — иначе изгледът,
   който ги иска, би трябвало да ги дърпа втори път. От 15.10.2026 (решение на
   Тенчо) рендерът ги СКРИВА на обекта навсякъде, вкл. Инфо (bulSkipHidden);
   само глобалните роли ги виждат — сив ред с етикет и „Върни". */
function bulDayItems(dateISO, store, opts){
  opts = opts || {};
  var noNotice = opts.includeNotice === false;
  var idx = (new Date(String(dateISO).slice(0,10)+'T00:00:00').getDay()+6)%7;
  var inScope = function(t){
    return bulSeesAll() || !t.target_stores || !t.target_stores.length ||
           (store && t.target_stores.indexOf(store) >= 0);
  };
  var regular = bulTasks.filter(function(t){
    if(!taskIsDueOnDate(t,dateISO)) return false;
    if(!bulTaskInForce(t)) return false;
    if(noNotice && taskIsNotice(t)) return false;
    return inScope(t);
  });
  /* opts.spanDays — МНОГОСЕДМИЧНАТА задача във всеки ден от прозореца си
     (01.10.2026). Дотук тя имаше клетка САМО в деня на срока и иначе стоеше
     единствено в лентата над календара; магазините гледат колоните по дни и я
     пропускаха, а бутонът към свързания таб го нямаше никъде.
     Правилото е същото като при прозоречните постоянни задачи в „План за деня"
     (решение б, 27.09.2026): всеки ден до отмятането, после само в деня на
     ИЗПЪЛНЕНИЕТО. Денят идва от completed_at, НЕ от completion_date — при
     многоседмичната completion_date е винаги срокът (решение D1, 25.09.2026),
     тоест по него „денят на изпълнението" би бил срокът, какъвто и да е бил
     истинският.
     Опцията е изключена по подразбиране: „План за деня" има своя група
     „🗓 Текущи, срок по-късно", а печатът на хартия е отделно решение. */
  if(opts.spanDays){
    var seen = {};
    regular.forEach(function(t){ seen[String(t.id)] = 1; });
    bulTasks.forEach(function(t){
      if(seen[String(t.id)]) return;              /* вече е тук — денят на срока */
      if(!taskSpansWeeks(t)) return;
      if(!bulTaskInForce(t)) return;
      /* notice НЕ се размножава по прозореца — безусловно, не само при
         includeNotice:false. Лентата също никога не я показваше: задача „само за
         информация" няма отметка и няма какво да се следи ден по ден, а 28
         повторения на един и същ текст в календара са шум. Собственият си ден
         си го запазва през taskIsDueOnDate() по-горе. */
      if(taskIsNotice(t)) return;
      if(!inScope(t)) return;
      var from = bulSpanCellFrom(t), due = taskSpanDue(t);
      if(!from || !due || dateISO < from || dateISO > due) return;
      /* За обекта: отметната ли е, остава само в деня, в който е свършена. */
      if(!bulSeesAll() && store){
        var comp = bulComps.find(function(c){
          return c.task_id===t.id && c.store_name===store && c.status==='done' &&
                 (c.completion_date||null)===due;
        });
        if(comp && bulSpanDoneDay(comp) !== dateISO) return;
      }
      seen[String(t.id)] = 1;
      regular.push(t);
    });
  }
  var recurring = recurringTasks.filter(function(t){
    if(!recurringIsDueOnWeekday(t,idx)) return false;
    if(noNotice && taskIsNotice(t)) return false;
    return opts.scopeRecurring === false ? true : inScope(t);
  });
  /* Ръчните събития от съдържанието на бюлетина — по ден, със своя индекс:
     той е нужен за редакция и изтриване. */
  var cal = (curBul && curBul.content && curBul.content.calendar) || {};
  var manual = (cal[DKEYS[idx]] || []).map(function(e,ei){ return {e:e, idx:ei}; });
  /* Пренесените В този ден. Слетите (merged) не се рисуват отделно за обекта —
     те са значка върху собствения му ред; офисът вижда и тях, защото за него
     това е работа на ЕДИН обект, а не значка върху нещо негово. */
  var carried = bulCarriedRows(dateISO, bulSeesAll()?null:store)
    .filter(function(r){ return bulSeesAll() || !r.merged; });
  return { dateISO:String(dateISO).slice(0,10), weekdayIdx:idx,
           regular:regular, recurring:recurring, manual:manual, carried:carried };
}

/* ═══ „📋 ПЛАН ЗА ДЕНЯ" ═══════════════════════════════════════════════════
   Седмичният календар е за ОБЗОР — седем колони, поглед отгоре. Планът е за
   РАБОТА: един списък за един ден, в реда, в който се върши, без разделяне по
   отдели. За нов колега това е разликата между „някъде има списък" и „ето кое
   след кое".

   Подборът е bulDayItems() — същият, който храни календара и печата. Тук са
   само подредбата и редът:
     1. с краен час (due_time) — по часа, най-ранният горе. Час имат САМО
        постоянните задачи: bulletin_tasks няма колона due_time (записано в
        claude/open-tasks.md като следваща задача);
     2. без час — по отдел (DCOLS), после обикновени преди постоянни, после
        sort_order. Обща подредба между двете таблици няма как да се зададе
        днес — те имат отделни sort_order;
     3. многоседмичните в сила със срок по-НАТАТЪК — отделна малка група;
     4. „Само за информация" — най-отдолу, без отметка.
   Пренесените влизат с часа си (постоянните имат, обикновените — не) и носят
   „⏱ пренесена". Изключените за седмицата НЕ влизат: планът е списък за
   вършене, а тях обектът точно този път не ги дължи.

   Отмятането, заключването, снимката, коментарът и отлагането минават през
   СЪЩИТЕ функции и същите data- атрибути като в календара. Затова отметка в
   плана се вижда веднага и в календара: renderBulletin() пререндира всичко. */
var bulPlanDate = null;    /* ISO; null = днес (или понеделникът, ако днес е извън седмицата) */
var bulPlanStore = null;   /* избраният обект — само за офиса */

/* Отворен за магазина (това е работният му изглед), свит за офиса (той идва за
   седмичния обзор). Помни се per потребител в localStorage — това е удобство на
   екрана, не данни: празен/недостъпен localStorage просто връща подразбирането. */
function bulPlanIsOpen(){
  try{
    var v=localStorage.getItem('bulPlanOpen');
    if(v==='1') return true;
    if(v==='0') return false;
  }catch(e){}
  return !bulSeesAll();
}
function bulPlanToggle(){
  var now=bulPlanIsOpen();
  try{ localStorage.setItem('bulPlanOpen', now?'0':'1'); }catch(e){}
  renderBulletin();
}
/* Денят на плана: винаги В рамките на показаната седмица. Днес, ако попада в
   нея; иначе понеделникът — план за ден от чужда седмица е безсмислен. */
function bulPlanDay(){
  var wk=bulWeekISO();
  if(!wk.length) return bulTodayISO();
  if(bulPlanDate && wk.indexOf(bulPlanDate)>=0) return bulPlanDate;
  var td=bulTodayISO();
  return wk.indexOf(td)>=0 ? td : wk[0];
}
function bulPlanShift(n){
  var wk=bulWeekISO();
  var i=wk.indexOf(bulPlanDay())+Number(n);
  if(i<0||i>=wk.length) return;
  bulPlanDate=wk[i];
  renderBulletin();
}
function bulPlanSetStore(sel){ bulPlanStore=sel.value||null; renderBulletin(); }
/* Обектът, за който се строи планът: своят за магазина, избраният за офиса. */
function bulPlanForStore(){
  return bulSeesAll() ? (bulPlanStore||null) : (currentUser&&currentUser.store_name)||null;
}
function bulPlanTimeLabel(t){
  var tm=t&&t.due_time ? String(t.due_time).slice(0,5) : '';
  return tm || '';
}
/* Един ред от плана. kind: 'regular' | 'recurring'; carried носи реда на
   пренесеното явяване. Датата за отмятане (cdate) е РАЗЛИЧНА по вид и точно
   затова минава през същите помощници като календара, вместо да се смята тук. */
function bulPlanRowHtml(it, store, weekArr){
  var t=it.t, isRec=it.kind==='recurring', d=DEPTS[t.department]||{color:'#64748b',label:t.department||''};
  var lockKey=isRec?(t.linked_module||''):bulTaskLinkKey(t);
  var cdate=it.cdate, done=it.done, comp=it.comp||null;
  var timeTxt=bulPlanTimeLabel(t);
  var h='<div class="bplan-row" data-plan-row="'+esc(String(t.id))+'" style="display:flex;align-items:flex-start;gap:10px;padding:8px 2px;border-bottom:1px solid #f1f5f9;'+(done?'opacity:.6;':'')+'">';
  /* часът е ляв котвен елемент: погледът минава по колоната с часовете */
  h+='<div style="width:52px;flex-shrink:0;font-family:DM Mono,monospace;font-size:12.5px;font-weight:600;color:'+(timeTxt?'#0f172a':'#cbd5e1')+';padding-top:1px;">'+(timeTxt||'—')+'</div>';
  if(it.notice){
    h+='<div style="width:16px;flex-shrink:0;" title="Само за информация — не се отмята"></div>';
  } else if(it.naComp){
    h+=bulNaBoxHtml(it.naComp);
  } else if(bulReadOnly()){
    h+=bulReadOnlyCellHtml();
  } else if(it.carried){
    /* Пренесеният ред се проверява ПРЕДИ вида: пренесена ПОСТОЯННА задача иначе
       минаваше по пътя на постоянните и щеше да създаде нов ред за новия ден,
       вместо да допише първоначалния. data-kind носи истинския вид. */
    h+='<input type="checkbox" '+(done?'checked ':'')+'data-tid="'+t.id+'" data-kind="'+(isRec?'recurring':'regular')+'" data-orig="'+(it.carriedFrom||'')+'" data-cdate="'+(cdate||'')+'" data-linked="'+lockKey+'" onchange="bulCarriedCheckboxChanged(this)"'+bulLockAttr(cdate,lockKey)+' style="margin-top:2px;width:16px;height:16px;cursor:pointer;flex-shrink:0;accent-color:'+d.color+';'+bulLockStyle(cdate,lockKey)+'">';
  } else if(isRec){
    h+='<input type="checkbox" '+(done?'checked ':'')+'data-rtid="'+t.id+'" data-cdate="'+(cdate||'')+'" data-linked="'+(t.linked_module||'')+'" onchange="bulRecurringCheckboxChanged(this)"'+(it.winComp?winDoneAttr(it.winComp,'recurring',t):bulLockAttr(cdate,lockKey))+' style="margin-top:2px;width:16px;height:16px;cursor:pointer;flex-shrink:0;accent-color:'+d.color+';'+(it.winComp?winDoneStyle(it.winComp,'recurring',t):bulLockStyle(cdate,lockKey))+'">';
  } else {
    /* it.winComp го има и при еднократната с прозорец: тогава редът стои само в
       деня на изпълнението и чекбоксът казва в title КОГА е свършена, вместо
       само „друг ден" от заключването по дата. */
    h+='<input type="checkbox" '+(done?'checked ':'')+'data-tid="'+t.id+'" data-cdate="'+(cdate||'')+'" data-span="'+bulSpanOf(t)+'" data-linked="'+lockKey+'" onchange="bulCheckboxChanged(this)"'+(it.winComp?winDoneAttr(it.winComp,'regular',t):bulLockAttr(cdate,lockKey,bulSpanOf(t)))+' style="margin-top:2px;width:16px;height:16px;cursor:pointer;flex-shrink:0;accent-color:'+d.color+';'+(it.winComp?winDoneStyle(it.winComp,'regular',t):bulLockStyle(cdate,lockKey,bulSpanOf(t)))+'">';
  }
  h+='<div style="flex:1;min-width:0;">';
  h+='<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">';
  h+='<span style="font-size:13.5px;font-weight:500;color:'+(done?'#94a3b8':'#0f172a')+';'+(done?'text-decoration:line-through;':'')+'">'+(isRec?'🔁 ':'')+esc(t.title||'')+'</span>';
  h+='<span style="font-size:9.5px;font-weight:700;padding:1px 7px;border-radius:20px;background:'+d.hdr+';color:#fff;white-space:nowrap;">'+esc(d.label||'')+'</span>';
  h+=taskTypeBadgeHtml(t.task_type,t.id,isRec?'recurring':'regular',!bulSeesAll()&&!it.notice&&!done,cdate);
  h+=bulNaBadgeHtml(it.naComp);
  if(it.carried) h+=bulCarriedBadgeHtml({t:t,comp:it.comp,merged:false,from:it.carriedFrom});
  if(!isRec) h+=bulSpanBadgeHtml(t);
  if(it.winDeadline) h+='<span style="font-size:9.5px;color:#7c3aed;font-weight:700;white-space:nowrap;">до '+bulDM(it.winDeadline)+'</span>';
  h+='</div>';
  h+=bulRevHtml(t,null,it.carried?bulRevMonday(it.carriedFrom):null);
  if(t.description) h+='<div class="bul-desc">'+linkify(t.description)+'</div>';
  /* Жокерът по обект е само при постоянните (store_hints няма в bulletin_tasks).
     Планът е „това, което вижда магазинът" — и при глобален изглед с избран
     обект идва текстът на ТОЗИ обект, не списъкът с всички. */
  if(isRec&&store){ var sh=bulStoreHintsOf(t)[store]; if(sh) h+=bulStoreHintBoxHtml('Жокер за '+store, sh, false); }
  if(comp&&(comp.comment||(comp.photos&&comp.photos.length)||(comp.files&&comp.files.length))) h+=renderCompletionExtras(comp);
  /* Колко чака обекта по автоматичната задача — същият надпис като в главния
     списък, без втори бутон: бутонът отдясно поема филтъра (bulLinkedBtnClick). */
  if(!it.carried&&!it.notice&&!it.naComp) h+=bulAutoNoteHtml(t, done, isRec?'recurring':'regular', {button:false});
  h+='</div>';
  /* Бутонът към свързания таб — същият, който е и в календара. */
  if(t.linked_module&&linkedModuleAllowed(t.linked_module)){
    h+='<button data-mod="'+linkedModuleTab(t.linked_module)+'" data-linked="'+escAttrVal(lockKey)+'" onclick="'+bulLinkedBtnClick(lockKey,done)+'" style="flex-shrink:0;border:1px solid #e2e8f0;background:#f8fafc;color:#475569;border-radius:5px;padding:3px 9px;font-size:10.5px;cursor:pointer;white-space:nowrap;">'+esc(linkedModuleLabel(t.linked_module))+' →</button>';
  }
  /* „🚫 Не се отнася" / „↩ Отмени заявката" — пренесеното явяване го няма:
     то вече е преместена работа, а не „не важи за нас". */
  if(!bulSeesAll()&&!done&&!it.notice&&!it.carried){
    h+=bulNaBtnHtml(isRec?'recurring':'regular',t,bulNaDeclareDate(),it.naComp);
  }
  /* „⏱ Отложи" — само за обекта, само за неотметнато и неавтоматично. */
  if(!bulSeesAll()&&!done&&!it.notice&&!it.carried&&!it.naComp&&!bulAutoLocked(lockKey)&&bulRecAllows(isRec?'recurring':'regular',t,'postpone')){
    h+='<button data-task-id="'+t.id+'" data-cdate="'+(cdate||'')+'" onclick="openPostponeModal(this.dataset.taskId,\''+(isRec?'recurring':'regular')+'\',this.dataset.cdate||null)" style="flex-shrink:0;border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:5px;padding:3px 8px;font-size:10px;cursor:pointer;white-space:nowrap;">⏱ Отложи</button>';
  }
  return h+'</div>';
}
/* Сглобява елементите на плана за един ден. Връща четирите групи ГОТОВИ за
   рисуване, за да може тестът да провери подредбата, без да чете HTML. */
function bulPlanGroups(dateISO, store){
  var weekArr=curBul?weekDays(curBul.week_number,curBul.year):[];
  var it=bulDayItems(dateISO, store);
  var timed=[], untimed=[], notices=[], later=[];
  var deptRank=function(dk){ var i=DCOLS.indexOf(dk); return i<0?99:i; };
  /* обикновени (включително „в сила от" вече влезлите) */
  it.regular.forEach(function(t){
    if(taskIsNotice(t)){ notices.push({kind:'regular',t:t,notice:true,cdate:null}); return; }
    /* Прозорец (еднократна с няколко дни): всеки ден до отмятането, после само
       в деня на ИЗПЪЛНЕНИЕТО — същото решение б от 27.09.2026, по което се
       държат прозоречните постоянни задачи няколко реда по-долу. Иначе
       свършената в четвъртък задача стои в плана и в петък, и в събота. */
    var isWin=taskIsWindow(t);
    var winComp=isWin?taskWindowComp(t,store):null;
    if(isWin&&winComp&&(winComp.completion_date||null)!==dateISO) return;
    var cdate=isWin?(winComp?(winComp.completion_date||dateISO):dateISO)
                   :(taskIsMultiDay(t)?dateISO:(taskDueDates(t)[0]||null));
    var comp=winComp||(store?bulComps.find(function(c){return c.task_id===t.id&&c.store_name===store&&(c.completion_date||null)===cdate;}):null);
    untimed.push({kind:'regular',t:t,cdate:cdate,comp:comp||null,winComp:winComp||null,
                  naComp:bulNaComp('regular',t,store,weekArr),
                  done:!!(comp&&comp.status==='done'),
                  winDeadline:(isWin&&!winComp)?(taskWindowDeadline(t)||null):null,
                  rank:[deptRank(t.department),0,t.sort_order||0]});
  });
  /* постоянни: изключените за обекта НЕ влизат; прозоречните — всеки ден до
     отмятането, после само в деня на изпълнението (решение от 27.09.2026) */
  it.recurring.forEach(function(t){
    /* Изключената за обекта — преди Инфо: и Инфо задачата се скрива (15.10.2026). */
    if(bulSkipHidden(t)) return;
    if(taskIsNotice(t)){ notices.push({kind:'recurring',t:t,notice:true,cdate:null}); return; }
    if(recurringIsSkipped(t.id, store, bulSkips)) return;
    var isWin=recurringIsWindow(t);
    var winComp=isWin&&store?recurringWindowComp(t,store,weekArr):null;
    if(isWin&&winComp&&(winComp.completion_date||null)!==dateISO) return;
    var cdate=isWin?(winComp?(winComp.completion_date||dateISO):dateISO):dateISO;
    var comp=winComp||(store?recurringComps.find(function(c){return c.recurring_task_id===t.id&&c.store_name===store&&(c.completion_date||null)===cdate;}):null);
    var row={kind:'recurring',t:t,cdate:cdate,comp:comp||null,winComp:winComp||null,
             naComp:bulNaComp('recurring',t,store,weekArr),
             done:!!(comp&&comp.status==='done'),
             winDeadline:(isWin&&!winComp)?(recurringWindowDatesInWeek(t,weekArr).slice(-1)[0]||null):null,
             rank:[deptRank(t.department),1,t.sort_order||0]};
    (t.due_time?timed:untimed).push(row);
  });
  /* пренесените В този ден — с часа си, ако имат */
  it.carried.forEach(function(r){
    if(bulCarriedHidden(r)) return;
    var row={kind:r.kind,t:r.t,cdate:String(r.comp.postponed_to||'').slice(0,10),comp:r.comp,
             carried:true,carriedFrom:r.from,done:r.comp.status==='done',
             rank:[deptRank(r.t.department),2,r.t.sort_order||0]};
    (r.t.due_time?timed:untimed).push(row);
  });
  /* многоседмичните в сила, чийто срок е ПО-НАТАТЪК — не са за днес, но са
     „текущи": обектът трябва да знае, че висят. */
  bulTasks.forEach(function(t){
    if(taskIsNotice(t)||!bulSpanPending(t)||!bulTaskInForce(t)) return;
    if(!(bulSeesAll()||!t.target_stores||!t.target_stores.length||(store&&t.target_stores.indexOf(store)>=0))) return;
    var due=taskSpanDue(t);
    var comp=store?bulComps.find(function(c){return c.task_id===t.id&&c.store_name===store&&(c.completion_date||null)===due;}):null;
    later.push({kind:'regular',t:t,cdate:due,comp:comp||null,done:!!(comp&&comp.status==='done'),spanLater:true});
  });
  timed.sort(function(a,b){
    var ta=String(a.t.due_time||'').slice(0,5), tb=String(b.t.due_time||'').slice(0,5);
    if(ta!==tb) return ta<tb?-1:1;
    return a.rank[0]-b.rank[0] || a.rank[1]-b.rank[1] || a.rank[2]-b.rank[2];
  });
  untimed.sort(function(a,b){ return a.rank[0]-b.rank[0] || a.rank[1]-b.rank[1] || a.rank[2]-b.rank[2]; });
  return {timed:timed, untimed:untimed, later:later, notices:notices};
}
/* ══ Проблемни артикули в Бюлетина (сесия bulletin-problem-articles,
   23.11.2026; решения на Тенчо 22.11 и 23.11) ══
   Активни записи от problem_articles с bulletin_on, чийто bulletin_stores е
   NULL (всички) или съдържа обекта. Обектът натиска „✅ Направено“ (+ снимка,
   задължителна при photo_required) → problem_article_done (една отметка на
   обект). Без отмяна от обекта; затворен запис изчезва, отметката остава.
   НЕ се показва (решение 23.11): „План за деня“, календар, „Днес“, печат на
   Бюлетина, сутрешно писмо, седмичен отчет, push/известия, баджът „нова
   задача от Бюлетин“. Снимките — bucket-ът и компресията от Разлики
   (DIFF_BKT, diffCompressImage), префикс problem-articles/. */
var bulPa = [];
var bulPaDoneRows = [];
var bulPaBusy = false;
function bulPaLoad(){
  var q = 'select=id,material_code,material_name,reads_as_code,reads_as_name,store_action,note,photos,bulletin_stores,photo_required&status=eq.active&bulletin_on=eq.true&order=material_code.asc,id.asc';
  return Promise.all([sbGetOk('problem_articles', q), sbGetOk('problem_article_done', 'select=*&order=done_at.asc,id.asc')]).then(function(r){
    if(!r[0].ok){ bulPa = []; try{ console.error('problem_articles (Бюлетин): ' + r[0].error); }catch(e){} }
    else bulPa = r[0].rows || [];
    if(!r[1].ok){ bulPaDoneRows = []; try{ console.error('problem_article_done (Бюлетин): ' + r[1].error); }catch(e){} }
    else bulPaDoneRows = r[1].rows || [];
  });
}
function bulPaForStore(store){
  if(!store) return [];
  return bulPa.filter(function(p){
    return p && (p.bulletin_stores == null || (Array.isArray(p.bulletin_stores) && p.bulletin_stores.indexOf(store) >= 0));
  });
}
function bulPaDoneOf(p, store){
  return bulPaDoneRows.filter(function(d){ return d && String(d.article_id) === String(p.id) && d.store_name === store; })[0] || null;
}
function bulPaThumbs(photos){
  return (Array.isArray(photos) ? photos : []).filter(function(f){ return f && f.url; }).map(function(f){
    return '<a href="' + esc(f.url) + '" target="_blank" rel="noopener" style="display:inline-block;margin:3px 4px 0 0;"><img src="' + esc(f.url) + '" alt="" style="width:48px;height:48px;object-fit:cover;border:1px solid #e2e8f0;border-radius:5px;"></a>';
  }).join('');
}
function bulPaFmtDay(val){
  var d = new Date(val);
  if(!val || isNaN(d.getTime())) return '';
  var q = function(n){ return (n<10?'0':'')+n; };
  return q(d.getDate()) + '.' + q(d.getMonth()+1);
}
function bulPaHtml(){
  var store = bulPlanForStore();
  var list = bulPaForStore(store);
  if(!list.length) return '';
  var canDo = !bulSeesAll();
  var h = '<div class="bcard" id="sec-problem-articles">';
  h += '<div style="font-size:14px;font-weight:600;margin-bottom:4px;">🏷️ Проблемни артикули</div>';
  h += '<div style="font-size:11.5px;color:#64748b;margin-bottom:6px;">Баркодът на тези артикули се чете като друг. Направи каквото пише и отбележи „Направено“.</div>';
  list.forEach(function(p){
    var d = bulPaDoneOf(p, store);
    var reads = p.reads_as_code ? '<b>' + esc(String(p.reads_as_code)) + '</b> ' + esc(p.reads_as_name || '') : esc(p.reads_as_name || '—');
    h += '<div class="bul-pa-row" data-id="' + esc(String(p.id)) + '" style="display:flex;align-items:flex-start;gap:10px;padding:8px 2px;border-bottom:1px solid #f1f5f9;flex-wrap:wrap;">';
    h += '<div style="flex:1 1 260px;min-width:0;">' +
      '<div style="font-size:12.5px;"><b>' + esc(String(p.material_code || '')) + '</b> ' + esc(p.material_name || '') + '</div>' +
      '<div style="font-size:11.5px;color:#475569;">Чете се като: ' + reads + '</div>' +
      '<div style="font-size:12px;color:#0f172a;margin-top:2px;">👉 ' + esc(p.store_action || '') + '</div>' +
      (p.note ? '<div style="font-size:11.5px;color:#64748b;">' + esc(p.note) + '</div>' : '') +
      (bulPaThumbs(p.photos) ? '<div>' + bulPaThumbs(p.photos) + '</div>' : '') +
      '</div>';
    h += '<div style="flex-shrink:0;text-align:right;">';
    if(d){
      h += '<div class="bul-pa-done" style="font-size:12px;font-weight:600;color:#047857;">✓ Направено ' + esc(bulPaFmtDay(d.done_at)) + ' от ' + esc(d.done_by || '—') + '</div>' +
        (bulPaThumbs(d.photos) ? '<div>' + bulPaThumbs(d.photos) + '</div>' : '');
    } else if(canDo){
      h += '<button class="bul-pa-btn" data-id="' + esc(String(p.id)) + '" onclick="bulPaOpenDone(this.dataset.id)" style="border:none;background:#047857;color:#fff;border-radius:6px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer;">✅ Направено</button>';
    } else {
      h += '<div style="font-size:12px;color:#94a3b8;">Още не е направено</div>';
    }
    h += '</div></div>';
  });
  return h + '</div>';
}
function bulPaOpenDone(id){
  var p = bulPa.filter(function(x){ return String(x.id) === String(id); })[0];
  var store = bulPlanForStore();
  if(!p || !store || bulSeesAll()) return;
  var ex = document.getElementById('bulpa-ov'); if(ex) ex.remove();
  var div = document.createElement('div');
  div.innerHTML = '<div class="bov open" id="bulpa-ov"><div class="bmod" style="width:420px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:6px;">✅ Направено — ' + esc(String(p.material_code || '')) + '</div>' +
    '<div style="font-size:12.5px;color:#475569;margin-bottom:10px;">' + esc(p.material_name || '') + ' · ' + esc(p.store_action || '') + '</div>' +
    '<label class="fl">📸 Снимка ' + (p.photo_required ? '<b style="color:#dc2626;">(задължителна)</b>' : '(по избор)') + '</label>' +
    '<input type="file" id="bulpa-file" accept="image/*" multiple style="margin-bottom:10px;">' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
    '<button onclick="document.getElementById(\'bulpa-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button id="bulpa-ok" data-id="' + esc(String(p.id)) + '" onclick="bulPaConfirm(this.dataset.id)" style="border:none;background:#047857;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Потвърди</button>' +
    '</div></div></div>';
  document.body.appendChild(div.firstChild);
}
/* Качване на една снимка — bucket-ът и компресията от Разлики. Връща
   {url,name} или null при грешка. */
function bulPaUpload(file, articleId, store){
  var comp = (typeof diffCompressImage === 'function') ? diffCompressImage(file, 1600, 0.75) : Promise.resolve(file);
  return comp.then(function(blob){
    var isImg = !!file.type && file.type.indexOf('image/') === 0;
    var ext = isImg ? 'jpg' : ((file.name.split('.').pop() || 'bin').toLowerCase());
    var path = 'problem-articles/' + articleId + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.' + ext;
    return fetch(DIFF_SB + '/storage/v1/object/' + DIFF_BKT + '/' + path, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + DIFF_KEY, 'Content-Type': isImg ? 'image/jpeg' : (file.type || 'application/octet-stream'), 'x-upsert': 'true' },
      body: blob
    }).then(function(r){
      if(!r || !r.ok) return null;
      return { url: DIFF_SB + '/storage/v1/object/public/' + DIFF_BKT + '/' + path, name: file.name };
    });
  }).catch(function(){ return null; });
}
function bulPaConfirm(id){
  if(bulPaBusy) return;
  var p = bulPa.filter(function(x){ return String(x.id) === String(id); })[0];
  var store = bulPlanForStore();
  if(!p || !store || bulSeesAll()) return;
  var inp = document.getElementById('bulpa-file');
  var files = inp && inp.files ? Array.prototype.slice.call(inp.files) : [];
  if(p.photo_required && !files.length){ toast('Снимката е задължителна за този артикул', '#dc2626'); return; }
  var btnEl = document.getElementById('bulpa-ok');
  var unlock = function(){ bulPaBusy = false; if(btnEl){ btnEl.disabled = false; btnEl.textContent = 'Потвърди'; } };
  bulPaBusy = true;
  if(btnEl){ btnEl.disabled = true; btnEl.textContent = '⏳ …'; }
  var ups = files.map(function(f){ return bulPaUpload(f, p.id, store); });
  return Promise.all(ups).then(function(photos){
    if(photos.some(function(x){ return !x; })){ toast('Грешка при качване на снимката — опитай пак', '#dc2626'); unlock(); return; }
    var body = { article_id: p.id, store_name: store, done_by: (currentUser.display_name || currentUser.email), photos: photos };
    return sbPost('problem_article_done', body).then(function(res){
      if(!res || !res.ok){
        var isDup = !!(res && res.error && (res.error.code === '23505' || /duplicate|unique/i.test(String(res.error.message || res.error || ''))));
        if(isDup){
          /* Друг от обекта вече е отбелязал — опресняваме, не дублираме. */
          toast('Вече е отбелязано от обекта', '#2563eb');
          var ov0 = document.getElementById('bulpa-ov'); if(ov0) ov0.remove();
          bulPaBusy = false;
          return bulPaLoad().then(function(){ if(curBul) renderBulletin(); });
        }
        toast('Грешка при запис (' + String(p.material_code || '') + '): ' + ((typeof sbErrMsg === 'function') ? sbErrMsg(res) : 'грешка'), '#dc2626');
        unlock();
        return;
      }
      var ov = document.getElementById('bulpa-ov'); if(ov) ov.remove();
      bulPaBusy = false;
      toast('✅ Отбелязано');
      return bulPaLoad().then(function(){ if(curBul) renderBulletin(); });
    });
  });
}
function bulDayPlanHtml(){
  var open=bulPlanIsOpen();
  var day=bulPlanDay();
  var wk=bulWeekISO();
  var i=wk.indexOf(day);
  var dt=new Date(day+'T00:00:00');
  var store=bulPlanForStore();
  var h='<div class="bcard" id="sec-dayplan">';
  h+='<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">';
  h+='<div style="display:flex;align-items:center;gap:10px;">';
  h+='<button onclick="bulPlanToggle()" title="'+(open?'Свий':'Разгъни')+'" style="border:1px solid #e2e8f0;background:#fff;border-radius:6px;width:24px;height:24px;font-size:11px;cursor:pointer;color:#64748b;">'+(open?'▾':'▸')+'</button>';
  h+='<div style="font-size:14px;font-weight:600;">📋 План за деня</div>';
  h+='<div style="display:flex;align-items:center;gap:4px;">';
  h+='<button onclick="bulPlanShift(-1)" '+(i<=0?'disabled':'')+' style="border:1px solid #e2e8f0;background:'+(i<=0?'#f8fafc':'#fff')+';border-radius:6px;padding:2px 9px;font-size:12px;cursor:'+(i<=0?'default':'pointer')+';color:'+(i<=0?'#cbd5e1':'#475569')+';">◀</button>';
  h+='<div style="font-size:12.5px;font-weight:600;color:#0f172a;min-width:132px;text-align:center;">'+DNAMES[(dt.getDay()+6)%7]+', '+fmtD(dt)+(day===bulTodayISO()?' · днес':'')+'</div>';
  h+='<button onclick="bulPlanShift(1)" '+(i>=wk.length-1?'disabled':'')+' style="border:1px solid #e2e8f0;background:'+(i>=wk.length-1?'#f8fafc':'#fff')+';border-radius:6px;padding:2px 9px;font-size:12px;cursor:'+(i>=wk.length-1?'default':'pointer')+';color:'+(i>=wk.length-1?'#cbd5e1':'#475569')+';">▶</button>';
  h+='</div></div>';
  if(bulSeesAll()){
    var opts=(reportableStoresCache||[]).map(function(n){
      return '<option value="'+esc(n)+'"'+(n===bulPlanStore?' selected':'')+'>'+esc(n)+'</option>';
    }).join('');
    h+='<select id="plan-store" onchange="bulPlanSetStore(this)" style="border:1px solid #e2e8f0;border-radius:6px;padding:4px 8px;font-size:12px;">'+
       '<option value="">— избери обект —</option>'+opts+'</select>';
  }
  h+='</div>';
  if(!open) return h+'</div>';
  if(bulSeesAll()&&!store){
    h+='<div style="margin-top:10px;font-size:12px;color:#94a3b8;">Избери обект, за да видиш неговия план за деня. Планът е това, което вижда магазинът — редът, по който работи.</div>';
    return h+'</div>';
  }
  var g=bulPlanGroups(day, store);
  var total=g.timed.length+g.untimed.length+g.later.length+g.notices.length;
  if(!total){
    h+='<div style="margin-top:10px;font-size:12.5px;color:#94a3b8;">Няма задачи за този ден.</div>';
    return h+'</div>';
  }
  var weekArr=curBul?weekDays(curBul.week_number,curBul.year):[];
  h+='<div style="margin-top:8px;">';
  if(g.timed.length){
    h+='<div class="bplan-hdr" style="font-size:11px;font-weight:700;color:#0e7490;text-transform:uppercase;letter-spacing:.05em;margin:4px 0;">⏰ С краен час</div>';
    g.timed.forEach(function(it){ h+=bulPlanRowHtml(it,store,weekArr); });
  }
  if(g.untimed.length){
    h+='<div class="bplan-hdr" style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.05em;margin:10px 0 4px;">📌 Без определен час</div>';
    g.untimed.forEach(function(it){ h+=bulPlanRowHtml(it,store,weekArr); });
  }
  if(g.later.length){
    h+='<div class="bplan-hdr" style="font-size:11px;font-weight:700;color:#0e7490;text-transform:uppercase;letter-spacing:.05em;margin:10px 0 4px;">🗓 Текущи, срок по-късно</div>';
    g.later.forEach(function(it){ h+=bulPlanRowHtml(it,store,weekArr); });
  }
  if(g.notices.length){
    h+='<div class="bplan-hdr" style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em;margin:10px 0 4px;border-top:1px dashed #e2e8f0;padding-top:8px;">ℹ️ Само за информация</div>';
    g.notices.forEach(function(it){ h+=bulPlanRowHtml(it,store,weekArr); });
  }
  return h+'</div></div>';
}

/* ЛЕНТАТА ПОД КАЛЕНДАРА — многоседмичните задачи, чийто срок е в по-късна
   седмица. Клетка в решетката те НЯМАТ: в тази седмица нямат ден, а
   слагането им в неделя се чете като срок в неделя. Лентата е един ред на
   задача, с деня на срока и седмицата му. Обектът може да отметне оттук —
   отмятането е едно и също явяване, с completion_date = срока, тоест
   чекбоксът в блока по отдел и в панела показват същото. */
/* Задачите, ДЪЛЖИМИ в показаната седмица. Ползва се от изходящите неща,
   които говорят за „тази седмица" — седмичния дайджест и push-а „бюлетинът е
   публикуван": bulTasks вече съдържа и многоседмичните от по-ранни бюлетини,
   а те се броят в седмицата на срока си. */
function bulWeekTasks(){
  var wk=bulWeekISO();
  /* notice е извън всеки брояч — push-ът „Имате N задачи тази седмица" също. */
  return bulTasks.filter(function(t){ return !taskIsNotice(t) && taskCountsInWeek(t, wk) && taskInForce(t, bulTodayISO()); });
}
/* Бюлетинът, в който задачата е ПОСТАВЕНА. Отмятането от по-късна седмица
   иначе записваше показания бюлетин в task_completions.bulletin_id —
   колоната никъде не се чете, но ред, който твърди чужда седмица, е точно
   от нещата, по които следващият диагностицира грешно. */
function bulTaskBulletinId(taskId){
  var t=bulTasks.find(function(x){ return String(x.id)===String(taskId); });
  if(t&&t.bulletin_id) return t.bulletin_id;
  return curBul ? curBul.id : null;
}
/* ═══ ИЗВЕСТИЕТО ЗА „В СИЛА ОТ" ══════════════════════════════════════════
   Задача с starts_on не праща push при създаване — обектите още не бива да я
   виждат. Вместо това се записва ЕДИН ред в notification_schedules за самата
   дата и го праща dynamic-responder (крон на 15 минути; гейтът там проверява и
   че бюлетинът е публикуван). Нов крон не е нужен.

   Редът се разпознава по entity_type/entity_id/schedule_type И по това, че
   message започва с този префикс. Камбанката („🔔 Нотификации") пише свой
   текст или оставя message празен, тоест ръчно напомняне не може да бъде
   объркано с това и изтрито под ръцете на човека.

   Съгласува се при ВСЯКА редакция, защото иначе:
     · starts_on се мести напред → push-ът тръгва на старата дата, когато
       задачата още не се вижда;
     · starts_on се добавя при редакция → известие няма никога;
     · спанът се маха → редът остава и праща за нищо;
     · заглавието се сменя → писмото казва старото.
   Всички те са реални: записът е с точна дата и текст, а редакцията е
   отделна функция от създаването. */
var NS_STARTS_PREFIX='Нова задача: ';
/* Филтърът за naList (notify-admin, 27.11.2026): префиксът се търси буквално
   във функцията — същото като досегашното message=like.<префикс>*. */
function bulStartsNoticeFilter(taskId){
  return { match:{ entity_type:'task', entity_id:String(taskId), schedule_type:'once' },
           message_prefix:NS_STARTS_PREFIX };
}
/* startsOn в БЪДЕЩЕТО → един ред с тази дата; иначе (празно, днес или минало)
   → редът се маха. „Днес" не се насрочва: прозорецът на dynamic-responder е 15
   минути след 08:00 и по обяд вече е затворен, тоест известието би се загубило
   тихо. Тогава задачата и без това е видима — push-ът тръгва веднага. */
function bulSyncStartsNotice(taskId, startsOn, title, stores){
  if(!taskId) return Promise.resolve(false);
  var fltr=bulStartsNoticeFilter(taskId);
  var future=!!startsOn && String(startsOn)>bulTodayISO();
  return naList('notification_schedules',fltr).then(function(rows){
    var have=(Array.isArray(rows)&&rows.length)?rows[0]:null;
    /* Махат се ВСИЧКИ редове по филтъра (както при досегашния DELETE по него). */
    if(!future) return have ? naDelete('notification_schedules',{ id:rows.map(function(r){ return String(r.id); }), entity_type:'task' }) : {ok:true};
    var body={
      scheduled_date:startsOn, scheduled_time:'08:00',
      message:NS_STARTS_PREFIX+title,
      target_stores:(stores&&stores.length)?stores:null, active:true
    };
    if(have) return naUpdate('notification_schedules',{ id:String(have.id) },body);
    return naInsert('notification_schedules',Object.assign({
      entity_type:'task', entity_id:String(taskId), schedule_type:'once',
      created_by:currentUser.display_name||currentUser.email
    },body));
  }).then(function(r){ return !!(r&&r.ok); }).catch(function(){ return false; });
}
function bulSpanLockReason(cdate,spanFrom){
  var t=bulTodayISO();
  if(!cdate||!spanFrom) return bulDateLockReason(cdate);
  if(t<spanFrom) return 'future';
  if(t>cdate) return 'past';
  return null;
}
function bulLockReason(cdate,linkedModule,spanFrom){
  var am=bulAutoModuleOf(linkedModule);
  if(am) return am.reason;
  if(spanFrom) return bulSpanLockReason(cdate,spanFrom);
  return bulDateLockReason(cdate);
}
function bulLockLabel(reason){
  /* Етикетите на автоматичните модули идват от регистъра — иначе всеки нов
     модул иска ред и тук, а разминаването между списъка и етикетите не гърми,
     просто показва грешен текст. */
  for(var k in BUL_AUTO_MODULES){
    if(Object.prototype.hasOwnProperty.call(BUL_AUTO_MODULES,k) && BUL_AUTO_MODULES[k].reason===reason) return BUL_AUTO_MODULES[k].label;
  }
  return reason==='future' ? 'Денят още не е настъпил' : 'Денят е приключил';
}
/* Заключената контрола НЕ се крие — стои видима, само не се натиска.
   Контрола, която изчезва според данните, изглежда като счупена. */
function bulLockAttr(cdate,linkedModule,spanFrom){
  var r=bulLockReason(cdate,linkedModule,spanFrom);
  /* escAttr, не гол низ: етикетът на „За връщане" съдържа кавичка и без
     escape затваря атрибута по средата — title-ът става половин и останалото
     се чете като markup. Старите два етикета са без кавички, тоест за тях
     escAttr не променя нищо. */
  return r ? ' disabled title="'+escAttr(bulLockLabel(r))+'"' : '';
}
function bulLockStyle(cdate,linkedModule,spanFrom){
  return bulLockReason(cdate,linkedModule,spanFrom) ? 'opacity:.45;cursor:not-allowed;' : '';
}
/* Втора защита в обработчиците: disabled в markup-а не спира извикване от
   конзолата и не предпазва, ако функцията бъде преизползвана отдругаде.
   Връща true, ако кликът е отхвърлен, и връща чекбокса в състоянието му
   отпреди клика (важи и за отмятане, и за разотмятане). */
function bulLockRejected(cb){
  var ds=(cb&&cb.dataset)||{};
  var r=bulLockReason(ds.cdate||null,ds.linked||null,ds.span||null);
  if(!r) return false;
  cb.checked=!cb.checked;
  toast(bulLockLabel(r),'#d97706');
  return true;
}

/* ─── „📅 Срок" НА ЕДНОДНЕВНА ЗАДАЧА ──────────────────────────────────
   Изпълнената задача не е просрочена: сиво, без „Просрочено"/„(Днес!)"/
   „(N дни)". Отметната СЛЕД срока → „✓ със закъснение", пак сиво.
   Денят на отмятането е completed_at (локално), НЕ completion_date — той е
   ключът по деня на срока и при еднодневна задача е равен на него винаги.
   Отложената (status 'postponed') не е изпълнена и се държи както досега.
   overdueTxt: двата изгледа пишат просрочената различно — ' ⚠️' в блока по
   отдел, ' ⚠️ Просрочено' в панела на обекта. */
function bulDoneComp(taskId,store,dateISO){
  return bulComps.find(function(c){return c.task_id===taskId&&c.store_name===store&&c.status==='done'&&(c.completion_date||null)===dateISO;})||null;
}
/* Отметнато СЛЕД деня на срока — по ЛОКАЛНАТА дата на completed_at. Общо за
   задачите (task_completions) и подзадачите (subtask_completions). */
function bulDoneLate(comp,dueISO){
  var at=comp&&comp.completed_at?new Date(comp.completed_at):null;
  return !!at&&!isNaN(at.getTime())&&toLocalISO(at)>dueISO;
}
function bulDueLineHtml(dueISO,doneComp,overdueTxt){
  var due=new Date(dueISO+'T00:00:00');
  var t0=new Date(); t0.setHours(0,0,0,0);
  var diff=Math.round((due-t0)/86400000);
  var suffix, color;
  if(doneComp){
    suffix=bulDoneLate(doneComp,dueISO)?' ✓ със закъснение':'';
    color='#94a3b8';
  } else {
    suffix=diff<0?overdueTxt:diff===0?' (Днес!)':diff<=2?' ('+diff+' дни)':'';
    color=diff<0?'#dc2626':diff<=2?'#d97706':'#94a3b8';
  }
  return '<div style="font-size:10px;color:'+color+';margin-top:2px;">📅 Срок: '+due.toLocaleDateString('bg-BG')+suffix+'</div>';
}

/* ═══ ОТЛАГАНЕ С ТОЧНА ДАТА — ПРЕНЕСЕНИ ЯВЯВАНИЯ (12.09.2026) ═════════════
   Отложената задача вече не изчезва до края на света: редът носи
   postponed_to и задачата се ПОЯВЯВА пак на този ден — в календара, в блока
   по отдел, в панела на обекта и в печата.
   Едно явяване има два края и двата се рисуват:
     · ПЪРВОНАЧАЛНИЯ ден — редът си остава на мястото си, сив, със значка
       „⏱ Отложена → 15.09". Не се брои тук (броенето е на новия ден) и няма
       чекбокс.
     · НОВИЯ ден — „пренесено" явяване със значка „⏱ Пренесена от 11.09" и
       чекбокс, отключен САМО на самия ден (решение 6).
   Отмятането пише в ПЪРВОНАЧАЛНИЯ ред (completion_date не се мени — той е
   ключът на всички отчети), само статусът става 'done'.
   Изключение „слят ред": ако на новия ден задачата и без това е дължима
   (постоянна задача, пренесена в неин ден), не се рисуват два реда, а един,
   с добавена значка. Тогава отмятането пише ДВА реда — своя за новия ден и
   първоначалния — защото това са две отделни явявания (решение 5). */
function bulDM(iso){
  var p=String(iso||'').slice(0,10).split('-');
  return p.length===3 ? p[2]+'.'+p[1] : String(iso||'');
}
function bulShiftISO(iso,days){
  var d=new Date(String(iso).slice(0,10)+'T00:00:00');
  d.setDate(d.getDate()+days);
  return toLocalISO(d);
}
/* Долна граница на избора: УТРЕ. Отлагане за днес е безсмислено, за вчера —
   невъзможно; същото казва и postponed_to_after_chk в базата. */
function bulPostponeMin(){ return bulShiftISO(bulTodayISO(),1); }
/* Горна граница: НЕДЕЛЯТА на СЛЕДВАЩАТА седмица — най-много 13 дни напред
   (решение 3). Бюлетинът за нея може още да не е публикуван; това е ок,
   задачата ще се появи, щом излезе. По-далеч е вече не отлагане, а нова
   задача. */
function bulPostponeMax(){
  var t=bulTodayISO();
  var d=new Date(t+'T00:00:00');
  var toSun=6-((d.getDay()+6)%7); /* 0 = днес е неделя */
  return bulShiftISO(t,toSun+7);
}
/* Редът на явяването, който заслужава значка „⏱ Отложена": или още е отложен
   (status), или е ПРЕНЕСЕН (postponed_to) — второто важи и след отмятане, за
   да остане видимо, че този ден не е бил негов. Заменя четирите почти
   еднакви .some() проверки из рендера. */
function bulPostponedCompOf(kind,taskId,store,dateISO){
  if(!store) return null;
  var arr=kind==='recurring'?recurringComps:bulComps;
  var f=kind==='recurring'?'recurring_task_id':'task_id';
  return arr.find(function(c){
    return String(c[f])===String(taskId)&&c.store_name===store&&
      (c.status==='postponed'||!!c.postponed_to)&&(c.completion_date||null)===dateISO;
  })||null;
}
/* Собствено явяване на задачата в този ден — за обикновена по дните на срока,
   за постоянна по деня от седмицата. Решава дали редът е „слят". */
function bulOwnAppearance(kind,t,dateISO){
  if(!t) return false;
  if(kind==='recurring'){
    var d=new Date(String(dateISO).slice(0,10)+'T00:00:00');
    return recurringIsDueOnWeekday(t,(d.getDay()+6)%7);
  }
  return taskIsDueOnDate(t,dateISO);
}
/* Задачата зад пренесен ред. Обикновената може да е от ДРУГ бюлетин (отложена
   от миналата седмица) — тогава идва от bulCarriedTasks. */
function bulCarriedTaskOf(c){
  var id=c.recurring_task_id||c.task_id;
  var arr=c.recurring_task_id?(recurringAll.length?recurringAll:recurringTasks):bulTasks.concat(bulCarriedTasks);
  var found=arr.find(function(x){return String(x.id)===String(id);})||null;
  /* Пренесената ПОСТОЯННА задача се търси в recurringAll (суровите редове):
     тя може вече да не важи за седмицата и да е филтрирана от периодите.
     Съдържанието обаче е за ПОКАЗАНАТА седмица — иначе редът „⏱ пренесено"
     носи старото заглавие, а собственият ред над него новото, и двата
     описват една и съща задача. */
  if(found&&c.recurring_task_id) found=recurringApplyVersion(found, recurringVersions, bulWeekMonday());
  return found;
}
/* Пренесените В този ден, за този обект. merged=true значи, че задачата и без
   това е дължима на деня — тогава НЕ се рисува отделен ред, а значка на
   собствения. Notice няма отмятане и не се отлага. */
function bulCarriedRows(dateISO,store){
  var out=[];
  bulCarried.forEach(function(c){
    if(store&&c.store_name!==store) return;
    if(String(c.postponed_to||'').slice(0,10)!==dateISO) return;
    var kind=c.recurring_task_id?'recurring':'regular';
    var t=bulCarriedTaskOf(c);
    if(!t||taskIsNotice(t)) return;
    out.push({kind:kind,t:t,comp:c,merged:bulOwnAppearance(kind,t,dateISO),
              from:String(c.completion_date||'').slice(0,10)});
  });
  return out;
}
/* Пренесеното в (задача, ден) — за значката върху собствения ред и за
   data-carried на чекбокса му. */
function bulCarriedInto(kind,taskId,store,dateISO){
  if(!store) return null; /* глобален изглед: пренесеното е на обект, не „на всички" */
  var rows=bulCarriedRows(dateISO,store);
  for(var i=0;i<rows.length;i++){
    if(rows[i].kind===kind&&String(rows[i].t.id)===String(taskId)) return rows[i];
  }
  return null;
}
/* Значката на ПЪРВОНАЧАЛНИЯ ден. Стрелката е същината на промяната от
   12.09.2026: „Отложена" без дата не казваше нищо на никого, а старите три
   реда (postponed_to = NULL) си остават без нея. */
function bulPostponedBadgeHtml(comp){
  if(!comp) return '';
  var arrow = comp.postponed_to ? ' → '+bulDM(comp.postponed_to) : '';
  return '<span title="'+esc(comp.comment||'')+'" style="font-size:9.5px;font-weight:700;padding:1px 8px;border-radius:20px;background:#fff7ed;color:#b45309;border:1px solid #fed7aa;white-space:nowrap;cursor:help;">⏱ Отложена'+arrow+'</span>';
}
/* Пренесените в седмицата задачи, които НЯМАТ собствен ред в блока/панела —
   на практика обикновена задача, отложена от ДРУГ бюлетин. Постоянните имат
   свой блок, а задачите от този бюлетин носят значката върху собствения си
   ред; втори ред за тях щеше да е дубликат. */
function bulCarriedExtraRows(dept,store){
  if(!store) return [];
  var out=[];
  bulCarried.forEach(function(c){
    if(c.store_name!==store||!c.task_id) return;
    if(bulTasks.some(function(t){return String(t.id)===String(c.task_id);})) return;
    var t=bulCarriedTaskOf(c);
    if(!t||taskIsNotice(t)||t.department!==dept) return;
    out.push({kind:'regular',t:t,comp:c,merged:false,from:String(c.completion_date||'').slice(0,10)});
  });
  return out;
}
/* Компактният вариант за седмичния календар — там редът е един ред текст с
   чекбокс, без описание и без бутони. */
function bulCarriedCalRowHtml(row,color){
  var t=row.t, to=String(row.comp.postponed_to||'').slice(0,10), done=row.comp.status==='done';
  var h='<div style="display:flex;gap:5px;padding:2px 0;align-items:flex-start;">';
  h+='<input type="checkbox" '+(done?'checked ':'')+'data-tid="'+t.id+'" data-kind="'+row.kind+'" data-orig="'+(row.from||'')+'" data-cdate="'+to+'" data-linked="'+bulTaskLinkKey(t)+'" onchange="bulCarriedCheckboxChanged(this)"'+bulLockAttr(to,bulTaskLinkKey(t))+' style="margin-top:2px;width:15px;height:15px;cursor:pointer;flex-shrink:0;accent-color:'+color+';'+bulLockStyle(to,bulTaskLinkKey(t))+'">';
  h+='<span style="font-size:13px;font-weight:500;flex:1;line-height:1.35;'+(done?'color:#94a3b8;text-decoration:line-through;':'')+'">'+esc(t.title||'')+bulCarriedMiniHtml(row)+'</span>';
  h+='</div>';
  return h;
}
/* Същият ред за офиса: там няма чекбокс, а обектът трябва да се изпише — за
   него пренесеното е работа на ЕДИН обект, а не на всички. */
function bulCarriedCalGlobalHtml(row){
  var done=row.comp.status==='done';
  return '<div style="display:flex;gap:5px;padding:2px 0;align-items:flex-start;">'+
    '<span style="font-size:11px;flex-shrink:0;margin-top:1px;" title="Пренесена задача">⏱</span>'+
    '<span style="font-size:12.5px;flex:1;line-height:1.35;'+(done?'color:#94a3b8;text-decoration:line-through;':'')+'">'+esc(row.t.title||'')+
      '<span title="'+esc(row.comp.comment||'')+'" style="font-size:9px;color:#7c3aed;font-weight:700;cursor:help;"> 🏬 '+esc(row.comp.store_name||'')+' · от '+bulDM(row.from)+'</span></span>'+
    '<span style="font-size:11px;font-weight:700;color:'+(done?'#16a34a':'#94a3b8')+';margin-left:4px;white-space:nowrap;">'+(done?'1/1':'0/1')+'</span>'+
    '</div>';
}
/* Малката лилава добавка след заглавието — и за самостоятелния пренесен ред,
   и за слетия (там задачата и без това е дължима в този ден). */
function bulCarriedMiniHtml(row){
  return '<span title="'+esc(row.comp.comment||'')+'" style="font-size:9px;color:#7c3aed;font-weight:700;cursor:help;white-space:nowrap;"> ⏱ '+(row.merged?'+ от ':'от ')+bulDM(row.from)+'</span>';
}
/* Ред за ПРЕНЕСЕНО явяване — еднакъв в блока по отдел и в панела на обекта.
   Няма ▲▼ (мястото на задачата е в собствения ѝ ден), няма „⏱ Отложи"
   (второ отлагане не се допуска, решение 7), няма подзадачи и няма админски
   бутони: това е второ ЯВЯВАНЕ на същата задача, не втора задача. */
function bulCarriedRowHtml(row,color){
  var t=row.t, to=String(row.comp.postponed_to||'').slice(0,10);
  var done=row.comp.status==='done';
  var h='<div style="display:flex;align-items:flex-start;gap:10px;padding:7px 0;border-bottom:1px solid #f1f5f9;">';
  h+='<input type="checkbox" '+(done?'checked ':'')+'data-tid="'+t.id+'" data-kind="'+row.kind+'" data-orig="'+(row.from||'')+'" data-cdate="'+to+'" data-linked="'+bulTaskLinkKey(t)+'" onchange="bulCarriedCheckboxChanged(this)"'+bulLockAttr(to,bulTaskLinkKey(t))+' style="margin-top:2px;width:16px;height:16px;cursor:pointer;accent-color:'+color+';flex-shrink:0;'+bulLockStyle(to,bulTaskLinkKey(t))+'">';
  h+='<div style="flex:1;"><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">';
  h+='<div style="font-size:13px;font-weight:500;color:'+(done?'#94a3b8':'#0f172a')+';'+(done?'text-decoration:line-through;':'')+'">'+esc(t.title||'')+'</div>';
  h+=(row.kind==='recurring'?'<span title="Постоянна задача" style="font-size:11px;">🔁</span>':'')+bulCarriedBadgeHtml(row)+'</div>';
  h+=bulRevHtml(t,{btn:true},bulRevMonday(row.from));
  if(t.description)h+='<div class="bul-desc">'+linkify(t.description)+'</div>';
  h+='<div style="font-size:10px;color:#7c3aed;margin-top:2px;">📅 Пренесена за '+fmtDate2(to)+(row.comp.comment?' · '+esc(row.comp.comment):'')+'</div>';
  h+='</div></div>';
  return h;
}
function bulCarriedBadgeHtml(row){
  var lbl=(row.merged?'⏱ + пренесена от ':'⏱ Пренесена от ')+bulDM(row.from);
  return '<span title="'+esc(row.comp.comment||'')+'" style="font-size:9.5px;font-weight:700;padding:1px 8px;border-radius:20px;background:#f5f3ff;color:#7c3aed;border:1px solid #ddd6fe;white-space:nowrap;cursor:help;">'+lbl+'</span>';
}
/* Редовете, пренесени в показаната седмица. Обхватът е по postponed_to, а не
   по бюлетин: отложеното от миналата седмица няма нищо общо с този бюлетин и
   идва само оттук. Магазинът тегли своите, офисът — всички. */
function bulCarriedQuery(){
  var arr=weekDays(curBul.week_number,curBul.year);
  return 'postponed_to=gte.'+toLocalISO(arr[0])+'&postponed_to=lte.'+toLocalISO(arr[6])+
         (bulSeesAll()?'':'&store_name=eq.'+encodeURIComponent(currentUser.store_name));
}
function bulLoadCarried(){
  if(!curBul) return Promise.resolve([]);
  return sbGet('task_completions',bulCarriedQuery()).then(function(rows){
    return Array.isArray(rows)?rows:[];
  }).catch(function(){ return []; });
}
/* Задачите зад пренесените редове, които ги няма в ТОЗИ бюлетин. Тегли се само
   липсващото и само при попадение се пререндира — първият рендер е минал без
   тях. Празен списък значи нула заявки, тоест обичайният случай (отлагане в
   рамките на седмицата) не струва нищо. */
function bulFetchCarriedTasks(){
  var have={}; bulTasks.forEach(function(t){ have[String(t.id)]=1; });
  var need=[];
  bulCarried.forEach(function(c){
    if(!c.task_id) return;
    var id=String(c.task_id);
    if(!have[id]&&need.indexOf(id)<0) need.push(id);
  });
  if(!need.length){ bulCarriedTasks=[]; return; }
  sbGet('bulletin_tasks','id=in.('+need.join(',')+')').then(function(rows){
    bulCarriedTasks=Array.isArray(rows)?rows:[];
    if(bulCarriedTasks.length) renderBulletin();
  }).catch(function(){ bulCarriedTasks=[]; });
}

/* ─── ПРЕВКЛЮЧВАТЕЛ МЕЖДУ БЮЛЕТИНИ (само admin/accounting) ─── */
function loadBulletinList(){
  var q='select=id,week_number,year,status,created_at&order=created_at.desc&limit=20';
  if(!canEdit()) q+='&status=eq.published'; /* обикновените служители виждат само публикувани, не чернови */
  return sbGet('bulletins',q).then(function(rows){
    bulListCache=Array.isArray(rows)?rows:[];
    return bulListCache;
  }).catch(function(){bulListCache=[];return [];});
}
function bulletinSwitcherHtml(){
  if(!bulListCache.length)return '';
  var statusLbl={draft:' (чернова)',published:' (публикуван)'};
  var opts=bulListCache.map(function(b){
    var label='Седмица '+b.week_number+' · '+b.year+(statusLbl[b.status]||'');
    return '<option value="'+b.id+'"'+(curBul&&String(curBul.id)===String(b.id)?' selected':'')+'>'+label+'</option>';
  }).join('');
  return '<select onchange="selectBulletin(this.value)" style="border:1px solid #334155;border-radius:6px;padding:4px 8px;font-size:11px;background:#1e293b;color:#e2e8f0;">'+opts+'</select>';
}

/* Лента за контекст над тялото на бюлетина. Подразбиращият се бюлетин вече е
   този за ДНЕШНАТА седмица (виж loadBulletin), затова следващият трябва да се
   обади сам - в петък по него върви оперативката. Обратно: когато гледаш чужда
   седмица, лентата казва къде са отметките за днес.
   Само обяснява контекста - НЕ заключва и не скрива чекбоксчета.
   Връща '' , когато няма какво да се каже. */
function bulWeekBannerHtml(){
  if(!curBul||!curBul.week_number||!curBul.year)return '';
  var nowWk=weekNum(new Date()), nowYr=new Date().getFullYear();
  var cmp=(curBul.year-nowYr)||(curBul.week_number-nowWk); /* <0 минала, 0 текуща, >0 бъдеща */
  var BLUE=['#eff6ff','#bfdbfe','#1e40af'], AMBER=['#fffbeb','#fde68a','#92400e'];
  /* Диапазонът на седмицата - същите weekDays()/fmtD() като календара. */
  var range=function(wk,yr){ var d=weekDays(wk,yr); return fmtD(d[0])+' – '+fmtD(d[6]); };
  var box=function(cl,txt,btn){
    return '<div style="background:'+cl[0]+';border:1px solid '+cl[1]+';border-radius:8px;padding:9px 13px;margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">'+
      '<span style="font-size:12.5px;color:'+cl[2]+';">'+txt+'</span>'+(btn||'')+'</div>';
  };
  var goBtn=function(id,label,cl){
    return '<button onclick="selectBulletin(\''+id+'\')" style="border:1px solid '+cl[1]+';background:#fff;color:'+cl[2]+';border-radius:6px;padding:3px 11px;font-size:11.5px;font-weight:600;cursor:pointer;white-space:nowrap;">'+label+'</button>';
  };

  if(cmp===0){
    /* А) Гледаш текущата, но вече има публикуван по-нов. Взимаме най-БЛИЗКИЯ
       напред, не най-далечния - петъчната оперативка е по следващата седмица. */
    var newer=bulListCache.filter(function(b){
      return b.status==='published'&&((b.year-nowYr)||(b.week_number-nowWk))>0;
    }).sort(function(a,b){ return (a.year-b.year)||(a.week_number-b.week_number); })[0];
    if(!newer)return '';
    return box(BLUE,'📢 Публикуван е нов бюлетин за С'+newer.week_number+' ('+range(newer.week_number,newer.year)+') — за оперативката.',
      goBtn(newer.id,'Отвори →',BLUE));
  }

  /* Бюлетинът за текущата седмица - целта на "← Към текущата".
     Липсва ли в кеша, лентата остава, но без бутон - няма къде да води. */
  var curWeek=bulListCache.filter(function(b){
    return b.week_number===nowWk&&b.year===nowYr&&(canEdit()||b.status==='published');
  })[0];
  var back=curWeek?goBtn(curWeek.id,'← Към текущата',AMBER):'';

  if(cmp>0){
    /* Б) Бъдеща седмица. */
    return box(AMBER,'📅 Гледаш следваща седмица ('+range(curBul.week_number,curBul.year)+'). Отметките за днес са в С'+nowWk+'.',back);
  }
  /* В) Минала седмица. */
  return box(AMBER,'📅 Гледаш минала седмица ('+range(curBul.week_number,curBul.year)+').',back);
}
function selectBulletin(id){
  bulSelectedId=id;
  loadBulletin();
}

/* LOAD */
function loadBulletin(){
  var wrap=document.getElementById('mod-bulletin'); if(!wrap)return;
  wrap.innerHTML='<div style="display:flex;justify-content:center;align-items:center;height:300px;color:#94a3b8;font-size:15px;">⏳ Зареждане...</div>';
  /* Кешовете трябва да са заредени, преди да се рендира: allStoresCache за
     multi-select-а при избор на магазини, reportableStoresCache за живите
     бройки в календара (calItemStatusHtml). Другите модули ги зареждат при
     отваряне, но Бюлетин може да е първият таб, който потребителят отваря.
     Топъл кеш връща веднага, без нова заявка. */
  if(!allStoresCache)loadAllStores().then(function(){ if(curBul)renderBulletin(); });
  if(!reportableStoresCache)loadReportableStores().then(function(){ if(curBul)renderBulletin(); });
  /* Проблемни артикули — при всяко отваряне (Миглена може да е затворила
     запис междувременно). */
  bulPaLoad().then(function(){ if(curBul)renderBulletin(); });
  /* Бутоните „🏷️ Преоценка →" / „➖ Минуси →" — след флаговете на пилота. */
  var pilotWait=bulPilotFlagsWait();
  if(pilotWait)pilotWait.then(function(){ if(curBul)renderBulletin(); });
  /* Хората от ЦО за отметките „Отделни хора" във формите за задача. Без
     renderBulletin() накрая — тези отметки живеят в модалите, не в тялото на
     бюлетина, тоест се строят едва при отваряне на формата и дотогава кешът
     отдавна е топъл. Празен кеш (мрежов срив) не чупи формата: рисуват се
     само четирите групи. */
  if(!coPeopleCache)loadCentralOfficePeople();
  /* Имената в етикетите на групите — по същата причина, без изчакване. */
  if(!reportGroupPeopleCache)loadReportGroupPeople();
  /* Зареждаме бюлетина ПЪРВО (за да знаем неговата седмица/година), после промоциите
     филтрирани спрямо ТАЗИ седмица - за да са "автономни" за всяка седмица, не спрямо
     реалната дата днес. Рекъринг задачите вървят паралелно, не зависят от седмицата. */
  loadBulletinList().then(function(){
    /* q се сглобява ТУК, не преди loadBulletinList() - bulListCache се пълни
       точно в неговия .then, така че по-рано кешът е празен (първо отваряне)
       или от предишното зареждане. */
    var q;
    if(bulSelectedId){
      q='id=eq.'+bulSelectedId;
    } else {
      /* Подразбиращият се бюлетин е този, който покрива ДНЕШНАТА дата - управителят
         отваря това, по което работи днес, а не последния публикуван. */
      var nowWk=weekNum(new Date()), nowYr=new Date().getFullYear();
      var curWeek=bulListCache.filter(function(b){
        return b.week_number===nowWk&&b.year===nowYr&&(canEdit()||b.status==='published');
      })[0];
      /* Резерва: няма бюлетин за текущата седмица - последният по created_at,
         точно както беше досега. */
      q=curWeek?('id=eq.'+curWeek.id)
        :(canEdit()?'order=created_at.desc&limit=1':'status=eq.published&order=created_at.desc&limit=1');
    }
    return sbGet('bulletins',q);
  }).then(function(data){
    curBul=(Array.isArray(data)&&data.length)?data[0]:null;
    if(!curBul){bulPromotions=[];renderBulEmpty();return null;}
    if(typeof curBul.content==='string'){try{curBul.content=JSON.parse(curBul.content);}catch(e){curBul.content={};}}
    initCols();
    var promoQ=promoQueryForCurBul();
    return Promise.all([
      sbGet('bulletin_promotions',promoQ).catch(function(){return [];}),
      /* ВСИЧКИ, без active=eq.true: стар бюлетин показва и задачи, спрени
         след седмицата му. Кои важат — решават периодите (bulSetRecurring). */
      sbGet('recurring_tasks','order=sort_order.asc').catch(function(){return [];}),
      loadRecurringSkips(bulSkipWeek()).catch(function(){return [];}),
      loadRecurringPeriods().catch(function(){return [];}),
      bulLoadCarried(),
      loadRecurringVersions().catch(function(){return [];})
    ]);
  }).then(function(results){
    if(!results)return; /* curBul беше null - вече показахме renderBulEmpty() по-горе */
    bulPromotions=Array.isArray(results[0])?results[0]:[];
    bulSetRecurring(results[1], results[3], results[5]);
    if(typeof rsTsStale==='function') rsTsStale(); /* графикът се тегли пак при следващия рендер */
    bulSkips=Array.isArray(results[2])?results[2]:[];
    bulCarried=Array.isArray(results[4])?results[4]:[];
    /* Задачите на ТОЗИ бюлетин + многоседмичните от по-ранни бюлетини, чийто
       срок още не е минал (spans_from <= неделя, due_date >= понеделник).
       Вторият източник е по ДАТИ, не по бюлетин — задачата принадлежи на
       чужда седмица, точно както при пренесените (bulCarriedQuery).
       Обектите виждат само многоседмични от ПУБЛИКУВАН бюлетин: чернова W
       значи скрита и в по-късните седмици. */
    var bulSpanWk=weekDays(curBul.week_number,curBul.year);
    Promise.all([
      sbGet('bulletin_tasks','bulletin_id=eq.'+curBul.id+'&order=sort_order.asc,due_date.asc'),
      loadSpanningTasks(toLocalISO(bulSpanWk[0]),toLocalISO(bulSpanWk[6]),canEdit(),bulTodayISO())
    ]).then(function(tt){
      var t=tt[0];
      bulTasks=mergeSpanningTasks(Array.isArray(t)?t:[], tt[1]);
      bulFetchCarriedTasks();
      bulLoadTransitPending();
      /* Броячът за „За връщане" чака recurringTasks да са заредени (той пита
         има ли такава задача), затова се вика и оттук, и след постоянните —
         двете извиквания са идемпотентни. */
      bulLoadReturnsPending();
      bulLoadDiffPending();
      bulLoadSupplyPending();
      bulLoadMinusPending();
      bulLoadTaskReports();
      /* Дата и в самата ЗАЯВКА. Глобалният клон (без store_name) теглеше
         ВСЯКО отмятане на постоянна задача, правено някога - 1595 реда на
         10.09.2026. PostgREST реже на 1000 (Content-Range: 0-999/1595) и
         понеже няма order, отрязаните са точно НАЙ-НОВИТЕ: седмичният
         календар и решетката показваха 0/18 за постоянните задачи.
         Обхватът е седмицата на ТЕКУЩИЯ бюлетин - всичко, което рендерът
         съпоставя, е дата от нея (weekDaysArr, statRecDates,
         statRecWindow, календарният dateStr).
         ЕДНО изключение, затова е `or`, а не прост диапазон: постоянна
         задача БЕЗ ден от седмицата (recTaskWeekdays() дава []) се
         съпоставя с ДНЕШНАТА дата - виж fallback-а toLocalISO(new Date())
         в recurringSectionHtml и в печата. Такива има две активни
         („Осчетоводяване на минуси", „Отчет за ръчни отстъпки"). Гледаш
         ли чужда седмица, днешната дата е ИЗВЪН нея и чекбоксът им би
         излязъл празен. Прост min/max диапазон вместо `or` също не става:
         превключвателят стига 20 бюлетина назад, тоест ~20 седмици по
         ~420 реда - пак над хилядата. */
      var loadRecurringComps=function(){
        var bulWkArr=weekDays(curBul.week_number,curBul.year);
        var bulWkLo=toLocalISO(bulWkArr[0]), bulWkHi=toLocalISO(bulWkArr[6]), bulTd=bulTodayISO();
        var recDateQ=(bulTd>=bulWkLo&&bulTd<=bulWkHi)
          ? '&completion_date=gte.'+bulWkLo+'&completion_date=lte.'+bulWkHi
          : '&or=(and(completion_date.gte.'+bulWkLo+',completion_date.lte.'+bulWkHi+'),completion_date.eq.'+bulTd+')';
        var rq='recurring_task_id=not.is.null'+(bulSeesAll()?'':'&store_name=eq.'+encodeURIComponent(currentUser.store_name))+recDateQ;
        fetch(API+'/task_completions?'+rq,{headers:H}).then(function(r){
          if(!r.ok){
            return r.text().then(function(errText){
              console.error('task_completions (recurring) GET грешка:', errText);
              toast('Грешка при постоянните задачи: '+errText.slice(0,150),'#dc2626');
              recurringComps=[];renderBulletin();
            });
          }
          return r.json().then(function(rc){
            recurringComps=Array.isArray(rc)?rc:[];
            renderBulletin();
          });
        }).catch(function(){recurringComps=[];renderBulletin();});
      };
      /* Бюлетин без обикновени задачи НЕ е бюлетин без постоянни. Ранният
         изход нулираше и recurringComps, без да ги чете: в С38/2026 (0
         обикновени задачи) всяка отметка на постоянна задача изглеждаше
         неотметната при следващото влизане, а повторното отмятане минаваше
         през 409 → PATCH върху същия ред (Карлово, 14.09.2026). Пропускат се
         само заявките по task_id; пренесените (bulCarried) вече са заредени. */
      if(!bulTasks.length){
        bulComps=[];subtaskComps=[];
        loadRecurringComps();return;
      }
      var ids=bulTasks.map(function(x){return x.id;}).join(',');
      var cq='task_id=in.('+ids+')'+(bulSeesAll()?'':'&store_name=eq.'+encodeURIComponent(currentUser.store_name));
      sbGet('task_completions',cq).then(function(c){
        bulComps=Array.isArray(c)?c:[];
        var storeF=bulSeesAll()?'':'&store_name=eq.'+encodeURIComponent(currentUser.store_name);
        sbGet('subtask_completions','select=*'+storeF).then(function(sc){
          subtaskComps=Array.isArray(sc)?sc:[];
          loadRecurringComps();
        }).catch(function(){subtaskComps=[];renderBulletin();});
      }).catch(function(){bulComps=[];subtaskComps=[];recurringComps=[];renderBulletin();});
    }).catch(function(){bulTasks=[];bulComps=[];renderBulletin();});
  }).catch(function(){
    var wrap=document.getElementById('mod-bulletin');
    if(wrap)wrap.innerHTML='<div style="color:#dc2626;padding:40px;text-align:center;">Грешка при зареждане.</div>';
  });
}

function initCols(){
  var c=curBul.content||{};
  if(!c.columns)c.columns={trade:[],warehouse:[],admin:[]};
  DCOLS.forEach(function(k){if(!c.columns[k])c.columns[k]=[];});
  if(!c.calendar)c.calendar={};
  DKEYS.forEach(function(k){if(!c.calendar[k])c.calendar[k]=[];});
  curBul.content=c;
}

/* SAVE */
function schedSave(){clearTimeout(bulSaveT);bulSaveT=setTimeout(doSave,900);}
function doSave(){
  if(!curBul)return;
  sbPatch('bulletins','id=eq.'+curBul.id,{content:curBul.content}).then(function(r){
    if(r.ok)showBulToast('💾 Запазено');
  });
}
function showBulToast(msg){
  var t=document.getElementById('bul-toast');
  if(!t)return; t.textContent=msg; t.style.opacity='1';
  setTimeout(function(){t.style.opacity='0';},2000);
}

/* ROUTER */
function renderBulletin(){
  if(bulMode==='analysis'){renderBulAnalysis();return;}
  try {
    renderBulView();
  } catch(e) {
    console.error('renderBulView error:', e);
    var w = document.getElementById('mod-bulletin');
    if(w) w.innerHTML = '<div style="color:#dc2626;padding:40px;text-align:center;">Грешка: ' + e.message + '</div>';
  }
}
function setBulView(){bulMode='view';renderBulletin();}
function setBulEdit(){bulMode='edit';renderBulletin();}
function setBulAnalysis(){bulMode='analysis';renderBulletin();}

/* CSS */
var BULCSS = '<style>' +
'.bbtn{background:#1e293b;color:#94a3b8;border:1px solid #334155;padding:6px 12px;border-radius:40px;font-size:12px;font-weight:600;cursor:pointer;}' +
'.bcard{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 18px;margin-bottom:14px;}' +
'.bsec{font-size:10px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#64748b;margin-bottom:10px;}' +
'.blk{border:1.5px solid #e2e8f0;border-radius:8px;padding:9px 11px;margin-bottom:6px;background:#fff;position:relative;}' +
'.blk:hover{border-color:#94a3b8;}' +
'.blk[draggable=true]{cursor:grab;}' +
'.blk.drag-hi{border-color:#2563eb;background:#eff6ff;}' +
'.blk-del{position:absolute;right:4px;top:4px;width:20px;height:20px;border:none;background:#fee2e2;color:#dc2626;border-radius:50%;font-size:11px;cursor:pointer;display:none;align-items:center;justify-content:center;font-weight:700;}' +
'.blk:hover .blk-del{display:flex;}' +
'.blk-type{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#94a3b8;margin-bottom:4px;}' +
'.blk-ta{width:100%;border:none;background:none;font-family:DM Sans,sans-serif;font-size:13px;color:#0f172a;resize:none;outline:none;}' +
'.addblk{width:100%;padding:7px;border:1.5px dashed #cbd5e1;border-radius:7px;background:none;color:#94a3b8;font-size:12px;cursor:pointer;font-family:inherit;margin-top:6px;}' +
'.addblk:hover{border-color:#64748b;background:#f8fafc;color:#374151;}' +
'.bov{display:none;position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:300;align-items:center;justify-content:center;}' +
'.bov.open{display:flex;}' +
'.bmod{background:#fff;border-radius:14px;padding:22px;width:480px;max-width:95vw;max-height:90vh;overflow-y:auto;}' +
'</style>';

/* HEADER */
function bulHdr(isDraft){
  var wk=curBul?curBul.week_number:weekNum(new Date());
  var yr=curBul?curBul.year:new Date().getFullYear();
  return '<div id="bul-toast" style="position:fixed;bottom:20px;right:20px;background:#16a34a;color:#fff;padding:7px 16px;border-radius:40px;font-size:12px;font-weight:600;z-index:9999;opacity:0;transition:opacity .3s;pointer-events:none;"></div>' +
  '<div style="background:#0f172a;padding:12px 20px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;position:sticky;top:58px;z-index:99;box-shadow:0 2px 10px rgba(0,0,0,.4);">' +
    '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
      '<div style="font-size:17px;font-weight:600;color:#fff;">Т-Бюлетин <span style="color:#64748b;font-weight:400;">| Седмица '+wk+'</span></div>' +
      '<span style="font-family:DM Mono,monospace;font-size:11px;color:#94a3b8;padding:3px 10px;background:#1e293b;border-radius:40px;border:1px solid #334155;">С'+wk+' · '+yr+'</span>' +
      (isDraft ? '<span style="background:#f59e0b;color:#78350f;font-size:10px;font-weight:700;padding:2px 9px;border-radius:20px;">✏ Чернова</span>' : '') +
      bulletinSwitcherHtml() +
    '</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
      (canEdit() && bulMode!=='edit' ? '<button onclick="setBulEdit()" class="bbtn">✏️ Редактирай</button>' : '') +
      (canEdit() && bulMode==='edit'  ? '<button onclick="setBulView()" class="bbtn">👁 Преглед</button>' : '') +
      (canEdit() ? '<button onclick="setBulAnalysis()" class="bbtn">📊 Анализ</button>' : '') +
      (canEdit()||currentUser.role==='manager' ? '<button onclick="openPrintMenu()" class="bbtn">🖨 Печат</button>' : '') +
      (canEdit() && isDraft ? '<button onclick="publishBul()" style="background:#16a34a;color:#fff;border:none;padding:6px 14px;border-radius:40px;font-size:12px;font-weight:600;cursor:pointer;">📤 Публикувай</button>' : '') +
      (canEdit() ? '<button onclick="openPushMenu()" style="background:#7c3aed;color:#fff;border:none;padding:6px 14px;border-radius:40px;font-size:12px;font-weight:600;cursor:pointer;">🔔 Нотификации</button>' : '') +
      (canEdit() ? '<button onclick="newBulletin()" style="background:#2563eb;color:#fff;border:none;padding:6px 12px;border-radius:40px;font-size:12px;font-weight:600;cursor:pointer;">+ Нов</button>' : '') +
    '</div>' +
  '</div>';
}

/* ════════ VIEW MODE ════════════════════════════════════════ */

function bulSetDept(dk) {
  bulActiveDept = dk;
  renderBulletin();
}

/* Преизползва printSection() (правилната печатна логика с mm-размери за
   снимките), вместо да копира сурово екранното съдържание - старото
   поведение показваше винаги малките 52px екранни миниатюри, независимо
   от избрания размер за печат. */
function bulPrintDept(dk) {
  printSection(dk);
}

function renderBulView(){
  var wrap=document.getElementById('mod-bulletin'); if(!wrap)return;
  var c=curBul.content;
  var wk=curBul.week_number; var yr=curBul.year;
  var days=weekDays(wk,yr);
  var isDraft=curBul.status==='draft';
  var html=bulHdr(isDraft)+BULCSS+'<div style="max-width:1320px;margin:0 auto;padding:16px 16px 60px;" id="bul-body">';
  html+=bulWeekBannerHtml();

  /* Important */
  var imp=[];
  DCOLS.forEach(function(k){(c.columns[k]||[]).forEach(function(b){if(b.type==='important')imp.push(b);});});
  if(imp.length){
    html+='<div class="bcard" id="sec-important"><div class="bsec">⭐ Важно тази седмица</div><div style="display:flex;flex-wrap:wrap;gap:8px;">';
    imp.forEach(function(b){
      var ug=b.urgency||'info';
      var cl=({ok:'#f0fdf4:#bbf7d0:#166534',warn:'#fffbeb:#fde68a:#92400e',urgent:'#fff1f2:#fecaca:#991b1b',info:'#eff6ff:#bfdbfe:#1e40af'}[ug]||'#eff6ff:#bfdbfe:#1e40af').split(':');
      html+='<div style="background:'+cl[0]+';border:1px solid '+cl[1]+';border-radius:7px;padding:9px 12px;flex:1;min-width:180px;">';
      html+='<div style="font-size:12px;font-weight:600;color:'+cl[2]+';">'+esc(b.title||'')+'</div>';
      if(b.sub)html+='<div style="font-size:11px;color:'+cl[2]+';opacity:.75;">'+esc(b.sub)+'</div>';
      html+='</div>';
    });
    html+='</div></div>';
  }

  /* Промоции */
  html+=renderPromotionsSection();

  /* Проблемни артикули (23.11.2026) — точно над „План за деня“, за обекта
     от bulPlanForStore(). Без обект или без записи — нищо. */
  html+=bulPaHtml();

  /* План за деня — НАД календара: той е работният изглед, календарът е
     обзорът. Вътре в bul-body, за да се пререндира при всяко отмятане. */
  html+=bulDayPlanHtml();

  /* Calendar */
  html+='<div class="bcard" id="sec-calendar">';
  html+='<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">';
  html+='<div style="font-size:14px;font-weight:600;">📅 Седмичен календар — С'+wk+' · '+yr+'</div>';
  if(canEdit())html+='<button onclick="openCalModal(null)" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">+ Добави събитие</button>';
  html+='</div><div style="display:grid;grid-template-columns:repeat(7,minmax(155px,1fr));gap:8px;overflow-x:auto;">';
  DKEYS.forEach(function(key,i){
    var isToday=toLocalISO(days[i])===today();
    var dateStr=toLocalISO(days[i]);
    var store=currentUser&&currentUser.store_name;
    /* Обикновени задачи за деня - зачитаме target_stores, точно както в
       главния списък: магазин вижда само своите/общите, офисът вижда всичко. */
    /* „В сила от" се зачита в bulDayItems(): гейтът е bulTaskInForce() за
       самата задача и прозорецът bulSpanCellFrom()..срок за деня. До 01.10.2026
       тук пишеше, че многоседмичната няма клетка в собствената си седмица —
       беше вярно, докато клетката се пълнеше само по taskIsDueOnDate(). Сега
       spanDays я слага във ВСЕКИ ден от прозореца ѝ.
       Подборът е в bulDayItems() — един източник за календара, печата и
       „План за деня". Тук остава само рисуването. */
    var dayIt=bulDayItems(dateStr, store, {spanDays:true});
    var regularForDay=dayIt.regular;
    var recurringForDay=dayIt.recurring;
    var manualAll=dayIt.manual;
    var carriedForDay=dayIt.carried;

    html+='<div style="border:1px solid '+(isToday?'#2563eb':'#e2e8f0')+';border-radius:8px;padding:12px 14px;min-height:100px;background:'+(isToday?'#eff6ff':'#fff')+'">';
    html+='<div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#94a3b8;letter-spacing:.02em;">'+DNAMES[i]+'</div>';
    html+='<div style="font-family:DM Mono,monospace;font-size:23px;font-weight:600;color:'+(isToday?'#2563eb':'#0f172a')+';margin-bottom:8px;">'+fmtD(days[i])+'</div>';

    var hasAnything=false;
    DCOLS.forEach(function(dk){
      var dept=DEPTS[dk];
      var regItems=regularForDay.filter(function(t){return t.department===dk;});
      /* Изключената за обекта не се рендира изобщо, вкл. Инфо (15.10.2026) —
         филтърът е тук, преди брояча на отдела, за да не остане празно заглавие. */
      var recItems=recurringForDay.filter(function(t){return t.department===dk&&!bulSkipHidden(t);});
      var manItems=manualAll.filter(function(mi){return mi.e.dept===dk;});
      /* Пренесените В този ден. Слетите (merged) не се рисуват отделно — те
         са значка върху собствения ред на задачата по-долу. */
      /* Офисът вижда и слетите: за него това е втора единица работа на друг
         обект, а не значка върху собствения му ред (той няма собствен ред). */
      var carItems=carriedForDay.filter(function(r){return r.t.department===dk&&!bulCarriedHidden(r);});
      if(!regItems.length&&!recItems.length&&!manItems.length&&!carItems.length)return;
      hasAnything=true;
      html+='<div style="margin-bottom:8px;">';
      html+='<div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:'+dept.color+';letter-spacing:.03em;margin-bottom:4px;">'+dept.icon+' '+dept.label+'</div>';
      regItems.forEach(function(t){
        /* Календарът е ЕДИНСТВЕНОТО място, където еднократна notice се
           показва (постоянната е и в блока „Постоянни задачи", заради ✏️) — тук
           филтърът е обратен на всички останали: не изхвърляне, а собствен
           ред. Ранният return минава и покрай брояча, и покрай чекбокса. */
        if(taskIsNotice(t)){ html+=calNoticeRowHtml(t,'regular'); return; }
        /* Многоседмичната се показва във всеки ден от прозореца си, но
           отметката ѝ е ЕДНА и носи СРОКА — виж bulCellCdate(). */
        var cdateReg=bulCellCdate(t,dateStr);
        /* Прозорец (еднократна с няколко дни): отметка на КОЙ ДА Е ден от него
           затваря задачата. Клетката на останалите дни не се крие (правило 11)
           — показва се отметната и заключена, с датата на реалното изпълнение.
           Няма ли отметка, дните се държат както досега: отключен е само
           днешният, през bulDateLockReason(). Един в един с прозоречната
           ПОСТОЯННА задача няколко реда по-долу. */
        var regWinComp=taskWindowComp(t,store);
        var regWinDates=taskIsWindow(t)?taskWindowDates(t):null;
        html+='<div style="display:flex;gap:5px;padding:2px 0;align-items:flex-start;">';
        if(bulSeesAll()){
          html+='<span style="font-size:11px;flex-shrink:0;margin-top:1px;" title="Бюлетин">📰</span>';
          html+='<span style="font-size:13px;font-weight:500;flex:1;line-height:1.35;">'+esc(t.title||'')+((taskIsMultiDay(t)||taskIsWindow(t))?'<span style="font-size:9px;color:#94a3b8;font-weight:400;"> ('+taskDueLabel(t)+')</span>':'')+'</span>';
          /* Брояч X/18 по СРОКА, тоест едно и също число във всеки ден от
             прозореца — иначе офисът вижда седем различни числа за една задача.
             При прозорец броячът минава по НАБОРА дати (пети аргумент): отметка
             на кой да е ден от него брои за целия. */
          html+=calItemStatusHtml(t.id,'regular',t.target_stores,cdateReg,regWinDates);
        } else if(bulNaComp('regular',t,store,days)){
          /* „Не се отнася" покрива всички дни на задачата — значи и всяка нейна
             клетка. Чекбокс тук би значел „може да се отметне". */
          html+=bulNaBoxHtml(bulNaComp('regular',t,store,days));
          html+='<span style="font-size:13px;font-weight:500;flex:1;line-height:1.35;color:#94a3b8;">'+esc(t.title||'')+'</span>';
        } else {
          var doneReg=regWinComp?true:(store&&bulComps.some(function(cc){return cc.task_id===t.id&&cc.store_name===store&&cc.status==='done'&&(cc.completion_date||null)===cdateReg;}));
          html+='<input type="checkbox" '+(doneReg?'checked ':'')+'data-tid="'+t.id+'" data-cdate="'+cdateReg+'" data-span="'+bulSpanOf(t)+'" data-linked="'+bulTaskLinkKey(t)+'" onchange="bulCheckboxChanged(this)"'+(regWinComp?winDoneAttr(regWinComp,'regular',t):bulLockAttr(cdateReg,bulTaskLinkKey(t),bulSpanOf(t)))+' style="margin-top:2px;width:15px;height:15px;cursor:pointer;flex-shrink:0;accent-color:'+dept.color+';'+(regWinComp?winDoneStyle(regWinComp,'regular',t):bulLockStyle(cdateReg,bulTaskLinkKey(t),bulSpanOf(t)))+'">';
          var carReg=bulCarriedInto('regular',t.id,store,cdateReg);
          /* Прозорецът се изписва и на обекта: без него задачата изглежда като
             три отделни задължения, а заключеният чекбокс на другите дни — като
             счупен. „(28.9–30.9)" казва точно защо е заключен. */
          html+='<span style="font-size:13px;font-weight:500;flex:1;line-height:1.35;'+(doneReg?'color:#94a3b8;text-decoration:line-through;':'')+'">'+esc(t.title||'')+(taskIsWindow(t)?'<span style="font-size:9px;color:#94a3b8;font-weight:400;"> ('+taskDueLabel(t)+')</span>':'')+(carReg?bulCarriedMiniHtml(carReg):'')+bulAutoTransitNoteHtml(t,doneReg,{button:false})+'</span>';
        }
        html+='</div>';
        /* „🗓 Срок ДД.ММ · С41" — същият надпис, който носеше лентата. Без него
           редът изглежда като задача за ДНЕС, а тя е за по-късно. */
        if(taskSpansWeeks(t)) html+=bulSpanBadgeRowHtml(t,dateStr);
        if(t.linked_module&&linkedModuleAllowed(t.linked_module)){
          var lbl=linkedModuleLabel(t.linked_module);
          if(lbl)html+='<button data-mod="'+linkedModuleTab(t.linked_module)+'" data-linked="'+escAttrVal(bulTaskLinkKey(t))+'" onclick="'+bulLinkedBtnClick(bulTaskLinkKey(t),doneReg)+'" style="margin:2px 0 4px 16px;border:1px solid #e2e8f0;background:#f8fafc;color:#475569;border-radius:4px;padding:2px 8px;font-size:10.5px;cursor:pointer;">'+esc(lbl)+' →</button>';
        }
      });
      recItems.forEach(function(t){
        if(taskIsNotice(t)){ html+=calNoticeRowHtml(t,'recurring'); return; }
        /* Изключена за седмицата — за ТОЗИ обект, а в глобален изглед само
           ако е изключена за всички. Ранният return минава покрай чекбокса
           и брояча, точно както при notice. */
        if(recurringIsSkipped(t.id,bulSkipViewStore(),bulSkips)){ html+=calSkippedRowHtml(t,bulSkipViewStore()); return; }
        var recDateScoped=recurringIsDateScoped(t);
        var recCdate=recDateScoped?dateStr:null;
        /* Прозорец: отметка на КОЙ ДА Е ден от прозореца затваря задачата за
           цялата седмица. Чекбоксът не се крие на останалите дни (правило
           11) — показва се отметнат и заключен, с датата на реалното
           изпълнение. Няма ли отметка, дните се държат както досега:
           отключен е само днешният, през bulDateLockReason(). */
        var recWinComp=recurringWindowComp(t,store,days);
        html+='<div style="display:flex;gap:5px;padding:2px 0;align-items:flex-start;">';
        if(bulSeesAll()){
          html+='<span style="font-size:11px;flex-shrink:0;margin-top:1px;" title="Постоянна задача">🔁</span>';
          html+='<span style="font-size:13px;font-weight:500;flex:1;line-height:1.35;">'+esc(t.title||'')+'</span>';
          html+=calItemStatusHtml(t.id,'recurring',t.target_stores,recCdate,recurringIsWindow(t)?recurringWindowDatesInWeek(t,days):null);
        } else if(bulNaComp('recurring',t,store,days)){
          html+=bulNaBoxHtml(bulNaComp('recurring',t,store,days));
          html+='<span style="font-size:13px;font-weight:500;flex:1;line-height:1.35;color:#94a3b8;">'+esc(t.title||'')+'</span>';
        } else {
          var doneRec=recWinComp?true:(store&&recurringComps.some(function(cc){return cc.recurring_task_id===t.id&&cc.store_name===store&&cc.status==='done'&&(cc.completion_date||null)===recCdate;}));
          html+='<input type="checkbox" '+(doneRec?'checked ':'')+'data-rtid="'+t.id+'" data-cdate="'+(recCdate||'')+'" data-linked="'+(t.linked_module||'')+'" onchange="bulRecurringCheckboxChanged(this)"'+(recWinComp?winDoneAttr(recWinComp,'recurring',t):bulLockAttr(recCdate,t.linked_module))+' style="margin-top:2px;width:15px;height:15px;cursor:pointer;flex-shrink:0;accent-color:'+dept.color+';'+(recWinComp?winDoneStyle(recWinComp,'recurring',t):bulLockStyle(recCdate,t.linked_module))+'">';
          var carRec=bulCarriedInto('recurring',t.id,store,recCdate||dateStr);
          html+='<span style="font-size:13px;font-weight:500;flex:1;line-height:1.35;'+(doneRec?'color:#94a3b8;text-decoration:line-through;':'')+'">'+esc(t.title||'')+(carRec?bulCarriedMiniHtml(carRec):'')+(dateStr===bulTodayISO()?bulAutoNoteHtml(t,doneRec,'recurring',{button:false}):'')+'</span>';
        }
        html+='</div>';
        if(t.linked_module&&linkedModuleAllowed(t.linked_module)){
          var lblRec=linkedModuleLabel(t.linked_module);
          if(lblRec)html+='<button data-mod="'+linkedModuleTab(t.linked_module)+'" data-linked="'+escAttrVal(t.linked_module)+'" onclick="'+bulLinkedBtnClick(t.linked_module,doneRec)+'" style="margin:2px 0 4px 16px;border:1px solid #e2e8f0;background:#f8fafc;color:#475569;border-radius:4px;padding:2px 8px;font-size:10.5px;cursor:pointer;">'+esc(lblRec)+' →</button>';
        }
      });
      carItems.forEach(function(r){ html+=bulSeesAll()?bulCarriedCalGlobalHtml(r):bulCarriedCalRowHtml(r,dept.color); });
      manItems.forEach(function(mi){
        var e=mi.e,ei=mi.idx;
        html+='<div style="padding:3px 0;">';
        html+='<div style="display:flex;gap:5px;align-items:flex-start;">';
        html+='<span style="font-size:11px;flex-shrink:0;margin-top:1px;" title="Друг модул">🚚</span>';
        html+='<span style="font-size:13px;flex:1;line-height:1.35;">'+esc(e.title||'')+'</span>';
        if(canEdit())html+='<button data-key="'+key+'" data-idx="'+ei+'" onclick="bulRmCal(this)" style="border:none;background:none;color:#dc2626;cursor:pointer;font-size:13px;padding:0;line-height:1;">✕</button>';
        html+='</div>';
        html+=calEventDescHtml(e);
        html+=renderCalEntryAttachments(e,key,ei);
        html+='</div>';
      });
      html+='</div>';
    });

    /* Ръчни събития без конкретен отдел ("general") - отделен блок, както досега */
    var generalItems=manualAll.filter(function(mi){return DCOLS.indexOf(mi.e.dept)<0;});
    if(generalItems.length){
      hasAnything=true;
      generalItems.forEach(function(mi){
        var e=mi.e,ei=mi.idx;
        html+='<div style="padding:3px 0;">';
        html+='<div style="display:flex;gap:5px;align-items:flex-start;">';
        html+='<span style="width:7px;height:7px;border-radius:50%;background:#64748b;flex-shrink:0;margin-top:5px;"></span>';
        html+='<span style="font-size:13px;flex:1;line-height:1.35;">'+esc(e.title||'')+'</span>';
        if(canEdit())html+='<button data-key="'+key+'" data-idx="'+ei+'" onclick="bulRmCal(this)" style="border:none;background:none;color:#dc2626;cursor:pointer;font-size:13px;padding:0;line-height:1;">✕</button>';
        html+='</div>';
        html+=calEventDescHtml(e);
        html+=renderCalEntryAttachments(e,key,ei);
        html+='</div>';
      });
    }

    if(!hasAnything)html+='<div style="font-size:12.5px;color:#cbd5e1;font-style:italic;margin-top:4px;">Свободен</div>';
    if(canEdit())html+='<button data-key="'+key+'" onclick="bulOpenCal(this)" style="width:100%;margin-top:6px;padding:4px;border:1px dashed #cbd5e1;border-radius:5px;background:none;color:#94a3b8;font-size:11.5px;cursor:pointer;font-family:inherit;">+ Добави</button>';
    html+='</div>';
  });
  html+='</div>';
  /* Лентата „🗓 Със срок в следваща седмица" СТОЕШЕ ТУК до 01.10.2026. Махната:
     многоседмичната вече е в колоната на всеки ден от прозореца си
     (bulDayItems с spanDays), тоест лентата стана второ място за едни и същи
     данни — и по-лошото място, защото магазините гледат колоните по дни и
     лентата я подминаваха. Бутонът към свързания таб също го нямаше в нея. */
  html+='</div>';


  /* Задачи панел */
  html += renderTasksPanel();

  /* ── ОТДЕЛНИ ТАБОВЕ ПО ОТДЕЛ ── */
  /* Таб навигация */
  html+='<div style="display:flex;align-items:flex-end;gap:4px;margin-bottom:0;border-bottom:2px solid #e2e8f0;">';
  DCOLS.forEach(function(dk){
    var d=DEPTS[dk];
    var isAct=dk===bulActiveDept;
    html+='<button data-dk="'+dk+'" onclick="bulSetDept(this.dataset.dk)" id="dtab-'+dk+'" ondragover="taskTabDragOver(event,this)" ondragleave="taskTabDragLeave(this)" ondrop="taskTabDrop(event,this)" style="'+
      'border:none;background:'+(isAct?d.hdr:'#f8fafc')+';color:'+(isAct?'#fff':d.color)+';'+
      'padding:10px 20px;font-size:13px;font-weight:600;font-family:inherit;cursor:pointer;'+
      'border-radius:8px 8px 0 0;border-bottom:none;transition:all .15s;">'+
      d.icon+' '+d.label+
    '</button>';
  });
  /* Принтирай бутон вдясно */
  html+='<div style="margin-left:auto;padding-bottom:4px;">';
  DCOLS.forEach(function(dk){
    var d=DEPTS[dk];
    var isAct=dk===bulActiveDept;
    if(isAct){
      html+='<button onclick="bulPrintDept(\'' +dk+ '\')" style="border:1px solid '+d.hdr+';background:#fff;color:'+d.color+';border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;">🖨 Принтирай секцията</button>';
    }
  });
  html+='</div>';
  html+='</div>';

  /* Съдържание на активния таб */
  DCOLS.forEach(function(dk){
    var dept=DEPTS[dk];
    var blocks=(c.columns[dk]||[]).filter(function(b){return b.type!=='task'&&b.type!=='important';});
    /* notice („Само за информация") ВЛИЗА в списъка — сив ред без чекбокс,
       но с ✏️ и ✕. До 25.09.2026 беше само в Седмичния календар, където
       calNoticeRowHtml() няма бутони: тоест такава задача не можеше да се
       редактира или изтрие от НИКЪДЕ. За постоянните същото е поправено на
       11.09 (3ec0ce0). Изключването си остава навсякъде, където се БРОИ:
       панелът на обекта, X/18, „Анализ", печатът, „Днес" и отчетите. */
    var dTasks=bulTasks.filter(function(t){return t.department===dk&&!(taskIsNotice(t)&&bulTaskIsForeign(t))&&bulTaskInForce(t);});
    /* Магазин вижда само задачи БЕЗ target_stores (= за всички) или такива,
       в които изрично е посочен; глобалните роли (admin/accounting/logistics)
       виждат винаги всичко, за да могат да управляват. */
    (function(){
      var storeForFilter=currentUser&&currentUser.store_name;
      dTasks=dTasks.filter(function(t){
        return bulSeesAll() || !t.target_stores || !t.target_stores.length || (storeForFilter && t.target_stores.indexOf(storeForFilter)>=0);
      });
    })();
    var isMyDept=!bulSeesAll()&&myDept()===dk;
    var isAct=dk===bulActiveDept;
    html+='<div id="dept-panel-'+dk+'" style="display:'+(isAct?'block':'none')+';">';
    html+='<div style="background:#fff;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 10px 10px;padding:16px 20px;min-height:200px;">';
    /* Задачи */
    if(dTasks.length){
      html+='<div style="margin-bottom:14px;">';
      html+='<div style="font-size:12px;font-weight:700;color:'+dept.color+';text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">✅ Задачи</div>';
      var store=currentUser&&currentUser.store_name;
      dTasks.forEach(function(t){
        /* „Само за информация": няма отмятания, значи няма чекбокс, ред „Срок",
           „Отложи", подзадачи и извлечения от изпълнението. Моделът е същият
           като при постоянната notice в renderRecurringTasks(). */
        var isNotice=taskIsNotice(t);
        var isMulti=!isNotice&&taskIsMultiDay(t);
        /* Прозоречната задача има ЕДНО състояние, затова taskIsMultiDay() я
           изключва и тя минава по единично-дневния път — с истински чекбокс,
           не с „отмятай в календара". Датата ѝ е днешната, ако днес е в
           прозореца (тогава е отключена), иначе срокът: заключването тогава
           казва „още не е настъпил"/„приключил", вместо да отвори отмятане
           извън прозореца. Един в един с renderRecurringTasks(). */
        var isWin=!isNotice&&taskIsWindow(t);
        var winComp=isWin?taskWindowComp(t,store):null;
        /* „Не се отнася за нас": един ред покрива ЦЯЛАТА задача за обекта —
           всички дни, целия прозорец, целия период. Затова се пита веднъж тук
           и после само се чете. */
        var naComp=!isNotice?bulNaComp('regular',t,store,bulWeekArr()):null;
        var singleDate=isMulti?null:(isWin?taskWindowCheckDate(t):(taskDueDates(t)[0]||null));
        var done=!isNotice&&!isMulti&&(winComp?true:!!(store&&bulComps.some(function(cc){return cc.task_id===t.id&&cc.store_name===store&&cc.status==='done'&&(cc.completion_date||null)===singleDate;})));
        var ppComp=(!isNotice&&store&&!isMulti)?bulPostponedCompOf('regular',t.id,store,singleDate):null;
        var postponed=!!ppComp;
        var compObj=!isNotice&&!isMulti&&(winComp||(store&&bulComps.find(function(cc){return cc.task_id===t.id&&cc.store_name===store&&(cc.completion_date||null)===singleDate;})));
        /* Многоседмичната задача от ЧУЖД бюлетин не участва в подредбата:
           sort_order ѝ е от нейната седмица и пренаписването му оттук би
           разместило чужд бюлетин. Затова и ▲▼ ги няма на нейния ред. */
        /* notice участва в подредбата — иначе редът му е закотвен там, където
           е попаднал. Наборът тук и в moveTaskInDept() ТРЯБВА да е един и
           същ: различават ли се, ▲ мести съседа, не задачата. */
        var deptTasksForNav=bulTasks.filter(function(x){return x.department===t.department&&!bulTaskIsForeign(x);});
        var taskIdxInDept=deptTasksForNav.findIndex(function(x){return String(x.id)===String(t.id);});
        var isFirstTask=taskIdxInDept===0, isLastTask=taskIdxInDept===deptTasksForNav.length-1;
        var titleColor=(done||isNotice)?'#94a3b8':postponed?'#b45309':'#0f172a';
        html+='<div style="display:flex;align-items:flex-start;gap:10px;padding:7px 0;border-bottom:1px solid #f1f5f9;"'+((canEdit()&&!bulTaskIsForeign(t))?' draggable="true" data-tid="'+t.id+'" ondragstart="taskDragStart(event,this)" ondragend="taskDragEnd(this)"':'')+'>';
        if(canEdit()&&!bulTaskIsForeign(t)){
          html+='<div style="display:flex;flex-direction:column;gap:1px;flex-shrink:0;margin-top:1px;">'+
            '<button data-task-id="'+t.id+'" onclick="taskMoveUp(this.dataset.taskId)" '+(isFirstTask?'disabled':'')+' style="border:1px solid #e2e8f0;background:'+(isFirstTask?'#f8fafc':'#fff')+';color:'+(isFirstTask?'#cbd5e1':'#64748b')+';border-radius:3px;width:16px;height:14px;font-size:9px;line-height:1;cursor:'+(isFirstTask?'default':'pointer')+';padding:0;">▲</button>'+
            '<button data-task-id="'+t.id+'" onclick="taskMoveDown(this.dataset.taskId)" '+(isLastTask?'disabled':'')+' style="border:1px solid #e2e8f0;background:'+(isLastTask?'#f8fafc':'#fff')+';color:'+(isLastTask?'#cbd5e1':'#64748b')+';border-radius:3px;width:16px;height:14px;font-size:9px;line-height:1;cursor:'+(isLastTask?'default':'pointer')+';padding:0;">▼</button>'+
            '</div>';
        }
        if(isNotice){
          html+='<div style="width:16px;flex-shrink:0;" title="Само за информация — не се отмята"></div>';
        } else if(naComp){
          html+=bulNaBoxHtml(naComp);
        } else if(isMulti){
          html+='<div style="width:16px;flex-shrink:0;margin-top:2px;text-align:center;font-size:12px;" title="'+bulMultiIconTitle(t)+'">📅</div>';
        } else if(bulReadOnly()){
          html+=bulReadOnlyCellHtml();
        } else {
          html+='<input type="checkbox" '+(done?'checked ':'')+' data-tid="'+t.id+'" data-cdate="'+(singleDate||'')+'" data-span="'+bulSpanOf(t)+'" data-linked="'+bulTaskLinkKey(t)+'" onchange="bulCheckboxChanged(this)"'+(winComp?winDoneAttr(winComp,'regular',t):bulLockAttr(singleDate,bulTaskLinkKey(t),bulSpanOf(t)))+' style="margin-top:2px;width:16px;height:16px;cursor:pointer;accent-color:'+dept.color+';flex-shrink:0;'+(winComp?winDoneStyle(winComp,'regular',t):bulLockStyle(singleDate,bulTaskLinkKey(t),bulSpanOf(t)))+'">';
        }
        html+='<div style="flex:1;"><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><div style="font-size:13px;font-weight:500;color:'+titleColor+';'+(done?'text-decoration:line-through;':'')+'">'+esc(t.title||'')+'</div>'+taskTypeBadgeHtml(t.task_type,t.id,'regular',!bulSeesAll()&&!isMulti&&!done&&!naComp,singleDate)+bulPostponedBadgeHtml(ppComp)+bulNaBadgeHtml(naComp)+bulSpanBadgeHtml(t)+'</div>';
        html+=bulRevHtml(t,{btn:true});
        if(t.description)html+='<div class="bul-desc">'+linkify(t.description)+'</div>';
        html+=bulAutoTransitNoteHtml(t,done);
        if(isMulti){
          var multiDates=taskDueDates(t);
          html+='<div style="font-size:10px;color:#7c3aed;margin-top:2px;">📅 Дни: '+taskDueLabel(t)+'</div>';
          if(!bulSeesAll()&&store){
            var doneDaysCount=multiDates.filter(function(d){return bulComps.some(function(cc){return cc.task_id===t.id&&cc.store_name===store&&cc.status==='done'&&(cc.completion_date||null)===d;});}).length;
            html+='<div style="font-size:10px;color:#7c3aed;margin-top:2px;">✅ '+doneDaysCount+'/'+multiDates.length+' дни отметнати — '+bulMultiHint(t,'по-горе')+'</div>';
          } else if(bulSeesAll()){
            html+='<div style="font-size:10px;color:#94a3b8;margin-top:2px;">Живи бройки по дни виж в 📅 Седмичен календар по-горе</div>';
          }
        } else if(isWin){
          html+=taskWindowDueLineHtml(t,winComp);
        } else if(singleDate&&!isNotice){
          html+=bulDueLineHtml(singleDate,done?bulDoneComp(t.id,store,singleDate):null,' ⚠️');
        }
        html+=bulSpanHomeNoteHtml(t);
        if(bulSeesAll()&&t.target_stores&&t.target_stores.length)html+='<div style="font-size:10px;color:#7c3aed;margin-top:2px;">🏬 Само за: '+t.target_stores.map(esc).join(', ')+'</div>';
        if(bulSeesAll()&&t.created_by)html+='<div style="font-size:10px;color:#94a3b8;margin-top:2px;">👤 Поставена от: '+esc(t.created_by)+'</div>';
        html+=bulAllowHtml(t,true);
        html+=bulNaOfficeHtml('regular',t,bulWeekArr());
        if(compObj&&(compObj.comment||(compObj.photos&&compObj.photos.length)))html+=renderCompletionExtras(compObj);
        html+=renderTaskAttachments(t);
        html+=trTaskReportsListHtml(t);
        if(!isNotice)html+=renderSubtasks(t.id, dk, 'dept');
        html+='</div>';
        if(!bulSeesAll()&&!done&&!isNotice){
          html+='<div style="display:flex;flex-direction:column;gap:3px;flex-shrink:0;">';
          /* „🚫 Не се отнася" го има и при МНОГОДНЕВНА задача — затова условието
             по-горе вече не иска !isMulti. Един ред покрива всичките ѝ дни,
             значи няма смисъл обектът да го заявява ден по ден в календара.
             Отлагането остава както беше: по ден, от календара. */
          html+=bulNaBtnHtml('regular',t,bulNaDeclareDate(),naComp);
          if(!naComp&&!isMulti){
            if(postponed)html+='<button data-task-id="'+t.id+'" data-cdate="'+(singleDate||'')+'" onclick="cancelPostpone(this.dataset.taskId,\'regular\',this.dataset.cdate||null)" style="border:1px solid #ddd6fe;background:#f5f3ff;color:#7c3aed;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;white-space:nowrap;">↩ Отмени</button>';
            /* Задача, която се отмята сама (oborot, автоматична Стока на път), не
               се отлага: обектът не може да я отметне, а тригерът пак ще я
               направи done. „↩ Отмени" остава — вече отложеното трябва да може
               да се върне. */
            else if(!bulAutoLocked(bulTaskLinkKey(t))&&bulRecAllows('regular',t,'postpone'))html+='<button data-task-id="'+t.id+'" data-cdate="'+(singleDate||'')+'" onclick="openPostponeModal(this.dataset.taskId,\'regular\',this.dataset.cdate||null)" style="border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;white-space:nowrap;">⏱ Отложи</button>';
          }
          html+='</div>';
        }
        /* Редакция, известие и изтриване САМО от бюлетина, в който задачата
           е поставена (решение 5, 25.09.2026): формата строи дните от
           ПОКАЗАНАТА седмица, тоест запис оттук би преместил срока в нея. */
        if(canEdit()&&!bulTaskIsForeign(t)){html+='<div style="display:flex;gap:4px;flex-shrink:0;">'
          +'<button data-task-id="'+t.id+'" onclick="openEditTaskModal(this.dataset.taskId)" style="border:1px solid #bfdbfe;background:#eff6ff;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;color:#2563eb;">✏️</button>'
          /* 🔔 е НАПОМНЯНЕ (push) до обектите в избран час, не отчет — затова го
             има и при notice: „в четвъртък 9:00 напомни да прочетат бележката"
             е толкова смислено, колкото и при задача. Така е и в блока с
             постоянните задачи от 11.09.2026.
             Скрито остава ДРУГОТО: секцията „Отчет за изпълнението" във формата
             (trSectionHtml) — тя пита колко обекта са изпълнили задачата, а
             notice не се отмята. Двете не бива да се смесват: беше скрито
             грешното от двете между 25 и 27.09.2026. */
          +'<button data-task-id="'+t.id+'" data-etitle="'+esc(t.title)+'" onclick="openNotifyScheduleModal(\'task\',this.dataset.taskId,this.dataset.etitle)" style="border:1px solid #fde68a;background:#fffbeb;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;color:#d97706;">🔔</button>'
          +'<button data-task-id="'+t.id+'" onclick="bulDelTask(this)" style="border:1px solid #fecaca;background:#fff5f5;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;color:#dc2626;">✕</button>'
          +'</div>';}
        html+='</div>';
      });
      html+='</div>';
    }
    /* Пренесени от ДРУГ бюлетин (bulCarriedExtraRows). Отделен блок, защото
       се показват и когато отделът няма свои задачи тази седмица — иначе
       задача, отложена от миналата седмица, няма къде да се появи. */
    (function(){
      var cRows=bulSeesAll()?[]:bulCarriedExtraRows(dk,currentUser&&currentUser.store_name);
      if(!cRows.length) return;
      html+='<div style="margin-bottom:14px;">';
      html+='<div style="font-size:12px;font-weight:700;color:#7c3aed;text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">⏱ Пренесени за тази седмица</div>';
      cRows.forEach(function(r){ html+=bulCarriedRowHtml(r,dept.color); });
      html+='</div>';
    })();
    /* Постоянни задачи в dept panel */
    html += renderRecurringTasks(dk);
    /* Блокове */
    if(!blocks.length&&!dTasks.length){
      html+='<div style="text-align:center;padding:40px;color:#94a3b8;font-size:13px;">Няма информация за тази секция тази седмица.</div>';
    } else {
      blocks.forEach(function(b,i){html+=editBlock(b,dk,i);});
    }
    if(canEdit()){
      html+='<div style="display:flex;gap:8px;margin-top:8px;">';
      html+='<button class="addblk" data-dept="'+dk+'" onclick="bulOpenPicker(this)">+ Добави блок</button>';
      html+='<button onclick="openTaskModalForDept(\'' +dk+ '\')" style="border:1px dashed #2563eb;background:#eff6ff;color:#2563eb;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;">✅ + Добави задача</button>';
      html+='</div>';
    }
    html+='</div></div>';
  });

  html+=blockPickerHtml()+taskModalHtml()+calModalHtml()+pushMenuHtml()+printMenuHtml();
  wrap.innerHTML=html;
}



/* Edit block */
/* linkify() СТОЕШЕ ТУК до 28.09.2026. Премести се в shared.js, защото
   email.js (седмичното писмо) също трябва да го ползва, а той се зарежда СЛЕД
   bulletin.js — дотогава описанието в писмото минаваше през гол esc() и
   „[текст](адрес)" излизаше сурово. shared.js е първи в реда, значи важи за
   всички. */

/* ═══════ ДОПЪЛНИТЕЛНА СНИМКА/ФАЙЛ В ЕДИН БЛОК (заедно с текста му) ══════ */
function renderBlockExtras(b,dk){
  var isEditing=canEdit()&&bulMode==='edit';
  var h='';
  var hasExtra=b.image_url||b.file_url;
  if(hasExtra)h+='<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px;">';
  if(b.image_url){
    h+='<div style="position:relative;">';
    h+='<img src="'+b.image_url+'" style="max-width:140px;max-height:100px;border-radius:6px;border:1px solid #e2e8f0;display:block;" onerror="bulImgErr(this)">';
    if(isEditing)h+='<button data-col="'+dk+'" data-id="'+b.id+'" onclick="bulRemoveBlockImage(this.dataset.col,this.dataset.id)" style="position:absolute;top:-6px;right:-6px;width:18px;height:18px;border:none;background:#dc2626;color:#fff;border-radius:50%;font-size:10px;cursor:pointer;">✕</button>';
    h+='</div>';
  }
  if(b.file_url){
    h+='<div style="position:relative;">';
    h+='<a href="'+b.file_url+'" target="_blank" style="display:flex;align-items:center;gap:5px;padding:6px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:11px;color:#2563eb;text-decoration:none;">📎 '+esc(b.file_name||'Файл')+'</a>';
    if(isEditing)h+='<button data-col="'+dk+'" data-id="'+b.id+'" onclick="bulRemoveBlockFile(this.dataset.col,this.dataset.id)" style="position:absolute;top:-6px;right:-6px;width:18px;height:18px;border:none;background:#dc2626;color:#fff;border-radius:50%;font-size:10px;cursor:pointer;">✕</button>';
    h+='</div>';
  }
  if(hasExtra)h+='</div>';
  if(isEditing){
    h+='<div style="display:flex;gap:6px;margin-top:6px;">';
    if(!b.image_url)h+='<label style="display:inline-flex;align-items:center;gap:3px;border:1px dashed #cbd5e1;border-radius:5px;padding:2px 8px;font-size:10px;color:#94a3b8;cursor:pointer;">📷 + Снимка<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp" style="display:none;" data-col="'+dk+'" data-id="'+b.id+'" onchange="bulUploadBlockImage(this)"></label>';
    if(!b.file_url)h+='<label style="display:inline-flex;align-items:center;gap:3px;border:1px dashed #cbd5e1;border-radius:5px;padding:2px 8px;font-size:10px;color:#94a3b8;cursor:pointer;">📎 + Файл<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" style="display:none;" data-col="'+dk+'" data-id="'+b.id+'" onchange="bulUploadBlockFile(this)"></label>';
    h+='</div>';
  }
  return h;
}
function bulUploadBlockImage(input){
  var file=input.files[0]; if(!file)return;
  var col=input.getAttribute('data-col'), id=input.getAttribute('data-id');
  var ext=(file.name.split('.').pop()||'jpg').toLowerCase();
  var path='bulletin/'+curBul.id+'/'+id+'_extra_'+Date.now()+'.'+ext;
  showBulToast('⏳ Качване на снимка...');
  var reader=new FileReader();
  reader.onload=function(e){
    fetch(BUL_SB+'/storage/v1/object/'+BUL_BKT+'/'+path,{
      method:'POST',headers:{'Authorization':'Bearer '+BUL_KEY,'Content-Type':file.type||'image/jpeg','x-upsert':'true'},body:e.target.result
    }).then(function(r){return r.ok;}).then(function(ok){
      if(!ok){toast('Грешка при качване','#dc2626');return;}
      var pub=BUL_SB+'/storage/v1/object/public/'+BUL_BKT+'/'+path;
      var b=(curBul.content.columns[col]||[]).find(function(x){return x.id===id;});
      if(b){b.image_url=pub; schedSave(); renderBulletin(); toast('✅ Снимката е добавена!');}
    }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');});
  };
  reader.readAsArrayBuffer(file);
}
function bulRemoveBlockImage(col,id){
  var b=(curBul.content.columns[col]||[]).find(function(x){return x.id===id;});
  if(b){b.image_url=''; schedSave(); renderBulletin();}
}
function bulUploadBlockFile(input){
  var file=input.files[0]; if(!file)return;
  var col=input.getAttribute('data-col'), id=input.getAttribute('data-id');
  var ext=(file.name.split('.').pop()||'bin').toLowerCase();
  var path='bulletin/'+curBul.id+'/'+id+'_extrafile_'+Date.now()+'.'+ext;
  showBulToast('⏳ Качване на файл...');
  var reader=new FileReader();
  reader.onload=function(e){
    fetch(BUL_SB+'/storage/v1/object/'+BUL_BKT+'/'+path,{
      method:'POST',headers:{'Authorization':'Bearer '+BUL_KEY,'Content-Type':file.type||'application/octet-stream','x-upsert':'true'},body:e.target.result
    }).then(function(r){return r.ok;}).then(function(ok){
      if(!ok){toast('Грешка при качване','#dc2626');return;}
      var pub=BUL_SB+'/storage/v1/object/public/'+BUL_BKT+'/'+path;
      var b=(curBul.content.columns[col]||[]).find(function(x){return x.id===id;});
      if(b){b.file_url=pub; b.file_name=file.name; schedSave(); renderBulletin(); toast('✅ Файлът е добавен!');}
    }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');});
  };
  reader.readAsArrayBuffer(file);
}
function bulRemoveBlockFile(col,id){
  var b=(curBul.content.columns[col]||[]).find(function(x){return x.id===id;});
  if(b && !confirm('Изтрий файла „'+(b.file_name||'без име')+'“?'))return;
  if(b){b.file_url=''; b.file_name=''; schedSave(); renderBulletin();}
}

function editBlock(b,dk,i){
  var tl={text:'📝 Текст',alert:'🚨 Алерт',list:'📋 Списък',image:'📷 Снимка',file:'📎 Файл',divider:'— Разделител',important:'⭐ Важно'}[b.type]||b.type;
  var isEditing=canEdit()&&bulMode==='edit';
  var h='<div class="blk" id="eb-'+b.id+'" '+(isEditing?'draggable="true" ':'')+'data-col="'+dk+'" data-idx="'+i+'"'+(isEditing?' ondragstart="bulDragStart(this)" ondragover="bulDragOver(this)" ondragleave="bulDragLeave(this)" ondrop="bulDropBlock(this)"':'')+'>';
  if(canEdit())h+='<button class="blk-del" data-col="'+dk+'" data-id="'+b.id+'" onclick="bulDelBlock(this)">✕</button>';
  h+='<div class="blk-type">'+tl+'</div>';

  if(b.type==='text'){
    if(isEditing){
      h+='<textarea class="blk-ta" rows="3" placeholder="Въведи текст... (линковете стават кликаеми в изглед за преглед)" data-col="'+dk+'" data-id="'+b.id+'" data-field="content" oninput="bulSetBlk(this)">'+escAttrVal(b.content||'')+'</textarea>';
    }else{
      h+='<div style="font-size:13px;color:#0f172a;white-space:pre-wrap;line-height:1.5;">'+linkify(b.content||'')+'</div>';
    }
    h+=renderBlockExtras(b,dk);
  }else if(b.type==='divider'){
    h+='<hr style="border:none;border-top:1px solid #e2e8f0;">';
  }else if(b.type==='list'){
    if(isEditing){
      h+='<div style="font-size:11px;color:#64748b;margin-bottom:3px;">Всеки ред = нова точка (линковете стават кликаеми в изглед за преглед)</div>';
      h+='<textarea class="blk-ta" rows="4" placeholder="Ред 1..." data-col="'+dk+'" data-id="'+b.id+'" data-field="content" oninput="bulSetBlk(this)">'+escAttrVal(b.content||'')+'</textarea>';
    }else{
      var items=(b.content||'').split('\n').filter(Boolean);
      h+='<ul style="margin:0;padding-left:18px;">'+items.map(function(it){return '<li style="font-size:13px;color:#0f172a;padding:2px 0;">'+linkify(it)+'</li>';}).join('')+'</ul>';
    }
    h+=renderBlockExtras(b,dk);
  }else if(b.type==='alert'){
    if(isEditing){
      var cOpts=[['red','🔴 Червено'],['amb','🟡 Жълто'],['grn','🟢 Зелено'],['blu','🔵 Синьо'],['pur','🟣 Лилаво']];
      h+='<select data-col="'+dk+'" data-id="'+b.id+'" data-field="color" onchange="bulSetBlk(this)" style="font-size:11px;border:1px solid #e2e8f0;border-radius:5px;padding:3px 6px;margin-bottom:5px;background:#f8fafc;width:100%;">';
      cOpts.forEach(function(o){h+='<option value="'+o[0]+'"'+(b.color===o[0]?' selected':'')+'>'+o[1]+'</option>';});
      h+='</select><br>';
      h+='<input placeholder="Заглавие (по избор)" value="'+escAttrVal(b.label||'')+'" data-col="'+dk+'" data-id="'+b.id+'" data-field="label" oninput="bulSetBlk(this)" style="width:100%;font-size:12px;border:1px solid #e2e8f0;border-radius:5px;padding:4px 7px;margin-bottom:4px;font-family:inherit;box-sizing:border-box;"><br>';
      h+='<textarea class="blk-ta" rows="2" placeholder="Съдържание... (линковете стават кликаеми в изглед за преглед)" data-col="'+dk+'" data-id="'+b.id+'" data-field="content" oninput="bulSetBlk(this)">'+escAttrVal(b.content||'')+'</textarea>';
    }else{
      var aC={red:'#fff1f2:#dc2626:#991b1b',amb:'#fffbeb:#f59e0b:#92400e',grn:'#f0fdf4:#16a34a:#14532d',blu:'#eff6ff:#2563eb:#1e40af',pur:'#f5f3ff:#8b5cf6:#4c1d95'}[b.color||'blu']||'#eff6ff:#2563eb:#1e40af';
      var aC2=aC.split(':');
      h+='<div style="background:'+aC2[0]+';border-left:3px solid '+aC2[1]+';color:'+aC2[2]+';border-radius:0 6px 6px 0;padding:8px 12px;">'+
         (b.label?'<div style="font-size:10px;font-weight:700;text-transform:uppercase;margin-bottom:3px;">'+esc(b.label)+'</div>':'')+
         '<div style="font-size:13px;white-space:pre-wrap;">'+linkify(b.content||'')+'</div></div>';
    }
    h+=renderBlockExtras(b,dk);
  }else if(b.type==='important'){
    if(isEditing){
      var uOpts=[['ok','✅ OK'],['warn','⚠️ Предупреждение'],['urgent','🔴 Спешно'],['info','ℹ️ Инфо']];
      h+='<select data-col="'+dk+'" data-id="'+b.id+'" data-field="urgency" onchange="bulSetBlk(this)" style="font-size:11px;border:1px solid #e2e8f0;border-radius:5px;padding:3px 6px;margin-bottom:5px;background:#f8fafc;width:100%;">';
      uOpts.forEach(function(o){h+='<option value="'+o[0]+'"'+(b.urgency===o[0]?' selected':'')+'>'+o[1]+'</option>';});
      h+='</select><br>';
      h+='<input placeholder="Заглавие *" value="'+escAttrVal(b.title||'')+'" data-col="'+dk+'" data-id="'+b.id+'" data-field="title" oninput="bulSetBlk(this)" style="width:100%;font-size:13px;font-weight:600;border:1px solid #e2e8f0;border-radius:5px;padding:5px 7px;margin-bottom:4px;font-family:inherit;box-sizing:border-box;"><br>';
      h+='<input placeholder="Подзаглавие (по избор)" value="'+escAttrVal(b.sub||'')+'" data-col="'+dk+'" data-id="'+b.id+'" data-field="sub" oninput="bulSetBlk(this)" style="width:100%;font-size:12px;border:1px solid #e2e8f0;border-radius:5px;padding:4px 7px;font-family:inherit;box-sizing:border-box;"><br>';
      h+='<div style="font-size:10px;color:#f59e0b;margin-top:4px;">⭐ → показва се в секция Важно</div>';
    }else{
      var uC={ok:'#f0fdf4:#16a34a:#14532d',warn:'#fffbeb:#f59e0b:#92400e',urgent:'#fff1f2:#dc2626:#991b1b',info:'#eff6ff:#2563eb:#1e40af'}[b.urgency||'info']||'#eff6ff:#2563eb:#1e40af';
      var uC2=uC.split(':');
      h+='<div style="background:'+uC2[0]+';border-left:3px solid '+uC2[1]+';color:'+uC2[2]+';border-radius:0 6px 6px 0;padding:8px 12px;">'+
         '<div style="font-size:13px;font-weight:700;">'+esc(b.title||'')+'</div>'+
         (b.sub?'<div style="font-size:12px;margin-top:2px;">'+esc(b.sub)+'</div>':'')+'</div>';
    }
  }else if(b.type==='image'){
    if(isEditing){
      var sizes=[['33','1/3'],['50','1/2'],['66','2/3'],['100','Пълна']];
      h+='<div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6px;">';
      sizes.forEach(function(s){
        var active=String(b.width||100)===s[0];
        h+='<button data-col="'+dk+'" data-id="'+b.id+'" data-w="'+s[0]+'" onclick="bulSetWidth(this)" style="border:1px solid '+(active?'#2563eb':'#e2e8f0')+';background:'+(active?'#eff6ff':'#fff')+';color:'+(active?'#2563eb':'#64748b')+';border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;">'+s[1]+'</button>';
      });
      h+='</div>';
      if(b.url){
        h+='<img src="'+b.url+'" style="width:'+(b.width||100)+'%;border-radius:7px;display:block;margin-bottom:4px;" onerror="bulImgErr(this)">'; 
        h+='<input placeholder="Подпис (по избор)" value="'+escAttrVal(b.caption||'')+'" data-col="'+dk+'" data-id="'+b.id+'" data-field="caption" oninput="bulSetBlk(this)" style="width:100%;font-size:11px;border:1px solid #e2e8f0;border-radius:5px;padding:3px 7px;font-family:inherit;box-sizing:border-box;"><br>';
        h+='<button data-col="'+dk+'" data-id="'+b.id+'" onclick="bulClearImg(this)" style="margin-top:4px;border:1px solid #fecaca;background:#fff5f5;color:#dc2626;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;">✕ Смени снимката</button>';
      }else{
        h+='<label style="display:flex;flex-direction:column;align-items:center;padding:18px;border:1.5px dashed #cbd5e1;border-radius:7px;cursor:pointer;color:#64748b;font-size:12px;">';
        h+='<span style="font-size:30px;margin-bottom:6px;">📷</span>Избери снимка (JPG / PNG / GIF)';
        h+='<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp" style="display:none;" data-col="'+dk+'" data-id="'+b.id+'" onchange="bulUploadImg(this)">';
        h+='</label>';
      }
    }else{
      if(b.url){
        h+='<img src="'+b.url+'" style="width:'+(b.width||100)+'%;border-radius:7px;display:block;margin-bottom:4px;" onerror="bulImgErr(this)">';
        if(b.caption)h+='<div style="font-size:11px;color:#64748b;">'+esc(b.caption)+'</div>';
      }
    }
  }else if(b.type==='file'){
    if(isEditing){
      if(b.url){
        h+='<div style="display:flex;align-items:center;gap:8px;padding:8px;background:#f8fafc;border-radius:6px;"><span style="font-size:20px;">📎</span><div style="flex:1;"><div style="font-size:12px;font-weight:500;">'+esc(b.filename||'Файл')+'</div><a href="'+b.url+'" target="_blank" style="font-size:11px;color:#2563eb;">Изтегли</a></div>';
        h+='<button data-col="'+dk+'" data-id="'+b.id+'" onclick="bulClearFile(this)" style="border:1px solid #fecaca;background:#fff5f5;color:#dc2626;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;">✕</button></div>';
      }else{
        h+='<label style="display:flex;flex-direction:column;align-items:center;padding:18px;border:1.5px dashed #cbd5e1;border-radius:7px;cursor:pointer;color:#64748b;font-size:12px;">';
        h+='<span style="font-size:30px;margin-bottom:6px;">📎</span>Избери файл (PDF / Word / Excel)';
        h+='<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" style="display:none;" data-col="'+dk+'" data-id="'+b.id+'" onchange="bulUploadFile(this)">';
        h+='</label>';
      }
    }else{
      if(b.url){
        h+='<div style="display:flex;align-items:center;gap:8px;padding:8px;background:#f8fafc;border-radius:6px;"><span style="font-size:20px;">📎</span><div style="flex:1;"><div style="font-size:12px;font-weight:500;">'+esc(b.filename||'Файл')+'</div><a href="'+b.url+'" target="_blank" style="font-size:11px;color:#2563eb;">Изтегли</a></div></div>';
      }
    }
  }
  h+='</div>';
  return h;
}

/* DATA ATTR HANDLERS */
function bulSetBlk(el){
  var col=el.getAttribute('data-col'), id=el.getAttribute('data-id'), field=el.getAttribute('data-field');
  var b=(curBul.content.columns[col]||[]).find(function(x){return x.id===id;});
  if(b){b[field]=el.value; schedSave();}
}
function bulSetWidth(btn){
  var col=btn.getAttribute('data-col'), id=btn.getAttribute('data-id'), w=parseInt(btn.getAttribute('data-w'));
  var b=(curBul.content.columns[col]||[]).find(function(x){return x.id===id;});
  if(b){b.width=w; schedSave(); renderBulletin();}
}
function bulClearImg(btn){
  var col=btn.getAttribute('data-col'), id=btn.getAttribute('data-id');
  var b=(curBul.content.columns[col]||[]).find(function(x){return x.id===id;});
  if(b && !confirm('Изтрий снимката'+(b.filename?' „'+b.filename+'“':'')+'?'))return;
  if(b){b.url=''; schedSave(); renderBulletin();}
}
function bulClearFile(btn){
  var col=btn.getAttribute('data-col'), id=btn.getAttribute('data-id');
  var b=(curBul.content.columns[col]||[]).find(function(x){return x.id===id;});
  if(b && !confirm('Изтрий файла „'+(b.filename||'без име')+'“?'))return;
  if(b){b.url='';b.filename=''; schedSave(); renderBulletin();}
}
function bulDelBlock(btn){
  if(!confirm('Изтрий блока?'))return;
  var col=btn.getAttribute('data-col'), id=btn.getAttribute('data-id');
  curBul.content.columns[col]=curBul.content.columns[col].filter(function(b){return b.id!==id;});
  schedSave(); renderBulletin();
}
function bulDelTask(btn){
  if(!canEdit()){toast('Нямаш права за това действие','#dc2626');return;}
  var id=btn.getAttribute('data-task-id');
  /* Многоседмичната е ЕДИН ред: изтриването я маха от всички седмици, в
     които се вижда, заедно с отмятанията (ON DELETE CASCADE). Затова
     въпросът го казва — иначе изглежда като изтриване „от тази седмица". */
  var delT=bulTasks.find(function(x){ return String(x.id)===String(id); });
  var delDue=taskSpanDue(delT);
  if(!confirm(delDue
    ? 'Изтрий задачата? Тя е със срок '+fmtDate2(delDue)+' и ще изчезне от всички седмици, в които се вижда, заедно с отмятанията.'
    : 'Изтрий задачата?'))return;
  sbDelete('bulletin_tasks','id=eq.'+id).then(function(res){
    if(!res.ok){
      console.error('изтриване на задача: НЕ беше изтрита',id,res.error);
      toast('⚠️ Задачата НЕ беше изтрита: '+sbErrMsg(res),'#dc2626');
      loadBulletin(); return;
    }
    if(res.count===0){ toast('Нямаше какво да се изтрие — списъкът е опреснен','#64748b'); loadBulletin(); return; }
    toast('Изтрита');loadBulletin();
  });
}
function bulRmCal(btn){
  var key=btn.getAttribute('data-key'), idx=parseInt(btn.getAttribute('data-idx'));
  var ev=curBul.content.calendar[key][idx];
  if(!confirm('Изтрий събитието „'+((ev&&ev.title)||'без заглавие')+'“?'))return;
  curBul.content.calendar[key].splice(idx,1); schedSave(); renderBulletin();
}
function bulOpenCal(btn){openCalModal(btn.getAttribute('data-key'));}
function bulOpenPicker(btn){openBlockPicker(btn.getAttribute('data-dept'));}

/* ── Прикачени снимки/файлове към ръчен календарен запис (компактен изглед) ── */
function renderCalEntryAttachments(entry,key,idx){
  var atts=normAttachments(entry.attachments);
  var h='';
  if(atts.length){
    h+='<div style="display:flex;flex-wrap:wrap;gap:3px;margin:2px 0 2px 12px;">';
    atts.forEach(function(a,ai){
      h+='<div style="position:relative;">';
      if(a.type==='image'){
        h+='<a href="'+a.url+'" target="_blank" style="display:block;"><img src="'+a.url+'" style="width:26px;height:26px;object-fit:cover;border-radius:4px;border:1px solid #e2e8f0;"></a>';
      }else{
        h+='<a href="'+a.url+'" target="_blank" title="'+esc(a.filename||'Файл')+'" style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;font-size:12px;text-decoration:none;">📎</a>';
      }
      if(canEdit())h+='<button data-key="'+key+'" data-idx="'+idx+'" data-aidx="'+ai+'" onclick="calRemoveAttachment(this)" style="position:absolute;top:-4px;right:-4px;width:13px;height:13px;border:none;background:#dc2626;color:#fff;border-radius:50%;font-size:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1;">✕</button>';
      h+='</div>';
    });
    h+='</div>';
  }
  if(canEdit()){
    h+='<label style="display:inline-flex;align-items:center;gap:3px;margin:2px 0 2px 12px;border:1px dashed #cbd5e1;border-radius:4px;padding:1px 6px;font-size:9.5px;color:#94a3b8;cursor:pointer;">'+
      '📎 +<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" style="display:none;" data-key="'+key+'" data-idx="'+idx+'" onchange="calUploadAttachment(this)"></label>';
  }
  return h;
}
/* Описанието на ръчно събитие (content.calendar[ден][i].desc). До 04.10.2026 се
   записваше от формата, но никой екран не го четеше. Празно → нищо, без празен
   ред. Свободен текст: linkify() прави esc() вътре, както при задачите. */
function calEventDescHtml(e){
  if(!e||!String(e.desc||'').trim()) return '';
  return '<div class="bul-desc" style="margin:0 0 2px 16px;">'+linkify(e.desc)+'</div>';
}
/* Печатът: на хартия адресът трябва да се чете, затова linkifyPlain
   (етикет + адрес), после esc(). */
function calEventDescPrintHtml(e){
  if(!e||!String(e.desc||'').trim()) return '';
  return '<div style="white-space:pre-line;overflow-wrap:anywhere;word-break:break-all;font-size:10.5pt;color:#475569;margin:0 0 1mm 7pt;">'+esc(linkifyPlain(e.desc))+'</div>';
}
function calUploadAttachment(input){
  var file=input.files[0]; if(!file)return;
  var key=input.getAttribute('data-key'), idx=parseInt(input.getAttribute('data-idx'));
  var entry=curBul.content.calendar[key][idx];
  if(!entry)return;
  var isImg=/\.(jpe?g|png|gif|webp)$/i.test(file.name);
  var ext=(file.name.split('.').pop()||'bin').toLowerCase();
  var fname='cal_'+Date.now()+'_'+Math.random().toString(36).slice(2,8)+'.'+ext;
  var path='bulletin/'+curBul.id+'/'+fname;
  showBulToast('⏳ Качване...');
  var reader=new FileReader();
  reader.onload=function(e){
    fetch(BUL_SB+'/storage/v1/object/'+BUL_BKT+'/'+path,{
      method:'POST',
      headers:{'Authorization':'Bearer '+BUL_KEY,'Content-Type':file.type||'application/octet-stream','x-upsert':'true'},
      body:e.target.result
    }).then(function(r){return r.ok;}).then(function(ok){
      if(!ok){toast('Грешка при качване','#dc2626');return;}
      var pub=BUL_SB+'/storage/v1/object/public/'+BUL_BKT+'/'+path;
      var atts=normAttachments(entry.attachments).slice();
      atts.push({type:isImg?'image':'file',url:pub,filename:file.name});
      entry.attachments=atts;
      schedSave(); renderBulletin(); toast('✅ Прикачено!');
    }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');});
  };
  reader.readAsArrayBuffer(file);
}
function calRemoveAttachment(btn){
  var key=btn.getAttribute('data-key'), idx=parseInt(btn.getAttribute('data-idx')), aidx=parseInt(btn.getAttribute('data-aidx'));
  var entry=curBul.content.calendar[key][idx];
  if(!entry)return;
  var atts=normAttachments(entry.attachments).slice();
  if(!confirm('Изтрий файла „'+bulAttName(atts[aidx])+'“?'))return;
  atts.splice(aidx,1);
  entry.attachments=atts;
  schedSave(); renderBulletin();
}

/* DRAG DROP */

function bulImgErr(img){img.outerHTML='<div style="color:#dc2626;font-size:11px;padding:8px;">Снимката не се зарежда</div>';}
function bulDragOver(el){event.preventDefault();el.classList.add('drag-hi');}
function bulDragLeave(el){el.classList.remove('drag-hi');}
function bulDragStart(el){dragInfo={col:el.getAttribute('data-col'),idx:parseInt(el.getAttribute('data-idx'))};}
function bulDropBlock(el){
  if(!dragInfo)return;
  var tCol=el.getAttribute('data-col'), tIdx=parseInt(el.getAttribute('data-idx'));
  el.classList.remove('drag-hi');
  var c=curBul.content;
  var bl=c.columns[dragInfo.col].splice(dragInfo.idx,1)[0];
  if(!bl){dragInfo=null;return;}
  c.columns[tCol].splice(tIdx,0,bl);
  dragInfo=null; schedSave(); renderBulletin();
}
function bulDropCol(el){
  if(!dragInfo)return;
  var tCol=el.getAttribute('data-col');
  var c=curBul.content;
  var bl=c.columns[dragInfo.col].splice(dragInfo.idx,1)[0];
  if(!bl){dragInfo=null;return;}
  c.columns[tCol].push(bl);
  dragInfo=null; schedSave(); renderBulletin();
}

/* BLOCK PICKER */
var _pkDept=null;
function openBlockPicker(dept){_pkDept=dept; document.getElementById('bp-ov').classList.add('open');}
function closeBlockPicker(){document.getElementById('bp-ov').classList.remove('open');}
function addBlock(type){
  closeBlockPicker();
  if(!_pkDept){console.error('addBlock: _pkDept is null');toast('Грешка: не е избран отдел','#dc2626');return;}
  if(!curBul||!curBul.content||!curBul.content.columns){console.error('addBlock: curBul not ready');return;}
  if(!curBul.content.columns[_pkDept]){curBul.content.columns[_pkDept]=[];}
  var b={id:genId(),type:type,content:''};
  if(type==='alert')b.color='blu';
  if(type==='important')b.urgency='info';
  if(type==='image')b.width=100;
  curBul.content.columns[_pkDept].push(b);
  console.log('addBlock: added',type,'to',_pkDept,'total blocks:',curBul.content.columns[_pkDept].length);
  /* Switch to edit mode so the new block is editable */
  bulMode='edit';
  bulActiveDept=_pkDept;
  schedSave(); renderBulletin();
}
function blockPickerHtml(){
  var types=[
    ['text','📝','Текст','Параграф'],
    ['alert','🚨','Алерт','Цветна кутия'],
    ['important','⭐','Важно','→ секция горе'],
    ['list','📋','Списък','Точки с информация'],
    ['image','📷','Снимка','JPG / PNG'],
    ['file','📎','Файл','PDF / Word / Excel'],
    ['divider','—','Разделител','Хоризонтална линия']
  ];
  var h='<div class="bov" id="bp-ov"><div class="bmod" style="width:520px;">';
  h+='<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">';
  h+='<div style="font-size:15px;font-weight:600;">Избери тип блок</div>';
  h+='<button onclick="closeBlockPicker()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button>';
  h+='</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;">';
  types.forEach(function(t){
    h+='<button type="button" data-btype="'+t[0]+'" onclick="addBlock(this.dataset.btype)" style="border:1px solid #e2e8f0;border-radius:9px;padding:12px 14px;cursor:pointer;background:#fff;text-align:left;font-family:inherit;transition:border-color .15s;">';
    h+='<div style="font-size:20px;margin-bottom:4px;">'+t[1]+'</div>';
    h+='<div style="font-size:13px;font-weight:600;color:#0f172a;">'+t[2]+'</div>';
    h+='<div style="font-size:11px;color:#64748b;">'+t[3]+'</div>';
    h+='</button>';
  });
  h+='</div></div></div>';
  return h;
}


/* FILE UPLOAD */
function bulUploadImg(input){
  var file=input.files[0]; if(!file)return;
  var col=input.getAttribute('data-col'), id=input.getAttribute('data-id');
  var ext=(file.name.split('.').pop()||'jpg').toLowerCase();
  var fname=id+'_'+Date.now()+'.'+ext;
  var path='bulletin/'+curBul.id+'/'+fname;
  showBulToast('⏳ Качване на снимка...');
  var reader=new FileReader();
  reader.onload=function(e){
    fetch(BUL_SB+'/storage/v1/object/'+BUL_BKT+'/'+path,{
      method:'POST',
      headers:{'Authorization':'Bearer '+BUL_KEY,'Content-Type':file.type||'image/jpeg','x-upsert':'true'},
      body:e.target.result
    }).then(function(r){
      return r.text().then(function(txt){return {ok:r.ok,status:r.status,txt:txt};});
    }).then(function(res){
      if(!res.ok){
        var msg='';
        try{msg=JSON.parse(res.txt).message||JSON.parse(res.txt).error||res.txt;}catch(e){msg=res.txt;}
        toast('Грешка '+res.status+': '+msg,'#dc2626');
        console.error('Upload error:',res);
        return;
      }
      var pub=BUL_SB+'/storage/v1/object/public/'+BUL_BKT+'/'+path;
      var b=(curBul.content.columns[col]||[]).find(function(x){return x.id===id;});
      if(b){b.url=pub; schedSave(); renderBulletin(); toast('✅ Снимката е качена!');}
    }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');console.error(err);});
  };
  reader.readAsArrayBuffer(file);
}
function bulUploadFile(input){
  var file=input.files[0]; if(!file)return;
  var col=input.getAttribute('data-col'), id=input.getAttribute('data-id');
  var ext=(file.name.split('.').pop()||'bin').toLowerCase();
  var fname=id+'_file_'+Date.now()+'.'+ext;
  var path='bulletin/'+curBul.id+'/'+fname;
  showBulToast('⏳ Качване на файл...');
  var reader=new FileReader();
  reader.onload=function(e){
    fetch(BUL_SB+'/storage/v1/object/'+BUL_BKT+'/'+path,{
      method:'POST',
      headers:{'Authorization':'Bearer '+BUL_KEY,'Content-Type':file.type||'application/octet-stream','x-upsert':'true'},
      body:e.target.result
    }).then(function(r){
      return r.text().then(function(txt){return {ok:r.ok,status:r.status,txt:txt};});
    }).then(function(res){
      if(!res.ok){
        var msg='';
        try{msg=JSON.parse(res.txt).message||JSON.parse(res.txt).error||res.txt;}catch(e){msg=res.txt;}
        toast('Грешка '+res.status+': '+msg,'#dc2626');
        return;
      }
      var pub=BUL_SB+'/storage/v1/object/public/'+BUL_BKT+'/'+path;
      var b=(curBul.content.columns[col]||[]).find(function(x){return x.id===id;});
      if(b){b.url=pub;b.filename=file.name; schedSave(); renderBulletin(); toast('✅ Файлът е качен!');}
    }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');console.error(err);});
  };
  reader.readAsArrayBuffer(file);
}

/* CALENDAR MODAL */
function calModalHtml(){
  var wk=curBul?curBul.week_number:weekNum(new Date());
  var yr=curBul?curBul.year:new Date().getFullYear();
  var days=weekDays(wk,yr);
  var opts=DKEYS.map(function(k,i){return '<option value="'+k+'">'+DNAMES[i]+' ('+fmtD(days[i])+')</option>';}).join('');
  return '<div class="bov" id="cal-ov"><div class="bmod" style="width:420px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:14px;">📅 Добави събитие в календара</div>' +
    '<label class="fl">Ден</label><select class="fi" id="cal-day">'+opts+'</select>' +
    '<label class="fl">Заглавие</label><input class="fi" id="cal-title" placeholder="напр. Инвентаризация на склада">' +
    '<label class="fl">Описание (по избор)</label><input class="fi" id="cal-desc" placeholder="Допълнителна информация">' +
    '<label class="fl">Отдел</label><select class="fi" id="cal-dept"><option value="general">— Общо</option><option value="trade">🛒 Търговска</option><option value="warehouse">📦 Склад</option><option value="admin">⚙️ Администрация</option></select>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">' +
    '<button onclick="closeCal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 14px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitCal()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 14px;font-size:13px;font-weight:600;cursor:pointer;">Добави</button>' +
    '</div></div></div>';
}
function openCalModal(dayKey){
  document.getElementById('cal-ov').classList.add('open');
  document.getElementById('cal-title').value='';
  document.getElementById('cal-desc').value='';
  if(dayKey){var sel=document.getElementById('cal-day');if(sel)sel.value=dayKey;}
}
function closeCal(){document.getElementById('cal-ov').classList.remove('open');}
function submitCal(){
  var title=(document.getElementById('cal-title').value||'').trim();
  if(!title){toast('Въведи заглавие','#dc2626');return;}
  var key=document.getElementById('cal-day').value;
  curBul.content.calendar[key]=curBul.content.calendar[key]||[];
  curBul.content.calendar[key].push({title:title,desc:document.getElementById('cal-desc').value,dept:document.getElementById('cal-dept').value,attachments:[]});
  closeCal(); schedSave(); renderBulletin(); toast('✅ Добавено!');
}

/* TASK MODAL */
function taskModalHtml(){
  var wk=curBul?curBul.week_number:weekNum(new Date());
  var yr=curBul?curBul.year:new Date().getFullYear();
  var days=weekDays(wk,yr);
  return '<div class="bov" id="tk-ov"><div class="bmod" style="width:460px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:14px;">✅ Нова задача</div>' +
    '<label class="fl">Заглавие *</label><input class="fi" id="tk-title" placeholder="напр. Провери наличностите">' +
    '<label class="fl">Описание</label><textarea class="fi fi-desc" id="tk-desc" rows="3" placeholder="Допълнителна информация. Дълъг адрес се скрива така: [Инструкцията](https://…)" oninput="bulAutoGrow(this)" onpaste="bulDescPaste(event)"></textarea>' +
    '<label class="fl">Отдел</label><select class="fi" id="tk-dept"><option value="trade">🛒 Търговска</option><option value="warehouse">📦 Склад/Приемане</option><option value="admin">⚙️ Администрация</option></select>' +
    '<label class="fl">Вид задача</label><select class="fi" id="tk-type" onchange="bulAllowFieldToggle(\'tk\')">'+taskTypeOptsHtml('info')+'</select>' +
    bulAllowFieldHtml('tk', null) +
    '<label class="fl">Срок — избери един или няколко дни (по избор)</label>' +
    dueDatesCheckboxesHtml('tk-due-dates', days, []) +
    taskWindowFieldHtml('tk', [], true) +
    spanFieldHtml('tk', days, null) +
    '<label class="fl">Магазини — остави без избор за ВСИЧКИ</label>' +
    '<select class="fi" id="tk-stores" multiple size="6" style="height:120px;"></select>' +
    '<label class="fl">Групи за докладване (получават известие/седмичен репорт)</label>' +
    reportGroupsCheckboxesHtml('tk-report-groups', []) +
    '<div id="tk-tr-wrap"></div>' +
    '<label class="fl">Свързан таб (по избор — бутон в календара към него)</label>' +
    '<select class="fi" id="tk-linked-module" onchange="bulAutoCompleteToggle(\'tk\')">'+linkedModuleOptsHtml('')+'</select>' +
    bulAutoCompleteFieldHtml('tk', false, '') +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">' +
    '<button onclick="closeTk()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitTask()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Добави задача</button>' +
    '</div></div></div>';
}
/* Пълни multi-select с всички магазини (кеширани в allStoresCache от shared.js);
   зарежда кеша, ако още не е зареден. selectedArr - вече избраните (за редакция). */
function bulFillStoreMultiSelect(selId, selectedArr){
  selectedArr = selectedArr || [];
  loadAllStores().then(function(names){
    var sel = document.getElementById(selId);
    if (!sel) return;
    sel.innerHTML = names.map(function(name){
      return '<option value="'+esc(name)+'"'+(selectedArr.indexOf(name)>=0?' selected':'')+'>'+esc(name)+'</option>';
    }).join('');
  });
}
function bulReadStoreMultiSelect(selId){
  var sel = document.getElementById(selId);
  if (!sel) return [];
  return Array.prototype.slice.call(sel.selectedOptions||[]).map(function(o){ return o.value; });
}
function openTaskModalForDept(dk){
  openTaskModal();
  var sel=document.getElementById('tk-dept');
  if(sel)sel.value=dk;
}

/* ─── РЕДАКЦИЯ НА ЗАДАЧА ───────────────────────────────────── */
function openEditTaskModal(taskId) {
  if (!canEdit()) { toast('Нямаш права за това действие','#dc2626'); return; }
  var t = bulTasks.find(function(x){ return String(x.id) === String(taskId); });
  if (!t) { toast('Задачата не е намерена','#dc2626'); return; }
  /* Втора защита: бутонът ✏️ го няма на реда на чужда задача, но извикване
     отвън (конзола, друг рендер) не бива да отваря форма, чийто запис би
     преместил срока в показаната седмица. */
  if (bulTaskIsForeign(t)) { toast('Задачата е поставена в '+(bulSpanHomeLabel(t)||'друга седмица')+' — редактирай я там','#d97706'); return; }
  var wk = curBul ? curBul.week_number : weekNum(new Date());
  var yr = curBul ? curBul.year : new Date().getFullYear();
  var days = weekDays(wk, yr);
  var existing = document.getElementById('edit-tk-ov');
  if (existing) existing.remove();
  trEditTaskId = taskId; trDrafts.etk = [];
  if (!reportGroupPeopleCache) loadReportGroupPeople();
  var ov = document.createElement('div');
  ov.className = 'bov open';
  ov.id = 'edit-tk-ov';
  ov.innerHTML =
    '<div class="bmod" style="width:460px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:14px;">✏️ Редактирай задача</div>' +
    '<label class="fl">Заглавие *</label>' +
    '<input class="fi" id="etk-title" value="'+escAttrVal(t.title||'')+'">' +
    '<label class="fl">Описание</label>' +
    '<textarea class="fi fi-desc" id="etk-desc" rows="3" placeholder="Допълнителна информация. Дълъг адрес се скрива така: [Инструкцията](https://…)" oninput="bulAutoGrow(this)" onpaste="bulDescPaste(event)">'+escVal(t.description)+'</textarea>' +
    '<label class="fl">Отдел</label>' +
    '<select class="fi" id="etk-dept">' +
      '<option value="trade"'+(t.department==='trade'?' selected':'')+'>🛒 Търговска</option>' +
      '<option value="warehouse"'+(t.department==='warehouse'?' selected':'')+'>📦 Склад/Приемане</option>' +
      '<option value="admin"'+(t.department==='admin'?' selected':'')+'>⚙️ Администрация</option>' +
    '</select>' +
    '<label class="fl">Вид задача</label><select class="fi" id="etk-type" onchange="bulAllowFieldToggle(\'etk\')">'+taskTypeOptsHtml(t.task_type)+'</select>' +
    bulAllowFieldHtml('etk', t) +
    '<label class="fl">Срок — избери един или няколко дни (по избор)</label>' +
    dueDatesCheckboxesHtml('etk-due-dates', days, taskSpansWeeks(t)?[]:taskDueDates(t)) +
    taskWindowFieldHtml('etk', taskSpansWeeks(t)?[]:taskDueDates(t), !!t.due_window) +
    spanFieldHtml('etk', days, t) +
    '<label class="fl">Магазини — остави без избор за ВСИЧКИ</label>' +
    '<select class="fi" id="etk-stores" multiple size="6" style="height:120px;"></select>' +
    '<label class="fl">Групи за докладване (получават известие/седмичен репорт)</label>' +
    reportGroupsCheckboxesHtml('etk-report-groups', t.report_groups||[]) +
    trSectionHtml('etk', t) +
    '<label class="fl">Свързан таб (по избор — бутон в календара към него)</label>' +
    '<select class="fi" id="etk-linked-module" onchange="bulAutoCompleteToggle(\'etk\')">'+linkedModuleOptsHtml(t.linked_module||'')+'</select>' +
    bulAutoCompleteFieldHtml('etk', !!t.auto_complete, t.linked_module||'') +
    (t.created_by ? '<div style="font-size:11px;color:#94a3b8;margin-top:8px;">Поставена от: '+esc(t.created_by)+'</div>' : '') +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">' +
    '<button onclick="var e=document.getElementById(&#39;edit-tk-ov&#39;);if(e)e.remove();" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button data-task-id="'+taskId+'" onclick="submitEditTask(this.dataset.taskId)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази</button>' +
    '</div></div>';
  document.body.appendChild(ov);
  bulFillStoreMultiSelect('etk-stores', t.target_stores||[]);
  /* Дълго описание трябва да се отвори РАЗГЪНАТО: сгънато изглежда отрязано и
     човек започва да го дописва, вместо да го прочете. */
  bulAutoGrow(document.getElementById('etk-desc'));
  var etkSp=document.getElementById('etk-span-on');
  if(etkSp&&etkSp.checked)bulSpanToggle(etkSp);
  /* След bulSpanToggle: той вече е пресинхронизирал прозореца, ако е бил
     включен — bind-ът закача слушането по дните и изравнява реда. */
  taskWinBindDays('etk');
  setTimeout(function(){ var el=document.getElementById('etk-title'); if(el)el.focus(); }, 80);
}

function submitEditTask(taskId) {
  if (!canEdit()) { toast('Нямаш права за това действие','#dc2626'); return; }
  var title = (document.getElementById('etk-title').value||'').trim();
  if (!title) { toast('Въведи заглавие','#dc2626'); return; }
  var dept = document.getElementById('etk-dept').value;
  var taskType = document.getElementById('etk-type').value||'info';
  var desc = document.getElementById('etk-desc').value||'';
  var dueDates = readDueDatesCheckboxes('etk-due-dates');
  var etkDays = weekDays(curBul?curBul.week_number:weekNum(new Date()), curBul?curBul.year:new Date().getFullYear());
  var etkSpan = bulSpanRead('etk', etkDays);
  if (etkSpan.error) { toast(etkSpan.error,'#dc2626'); return; }
  if (etkSpan.spans && taskType==='notice') { toast('„Само за информация" не се отмята — срок в друга седмица не важи за нея','#dc2626'); return; }
  var etkDue = bulSpanBody(etkSpan, dueDates);
  var stores = bulReadStoreMultiSelect('etk-stores');
  var reportGroups = readReportGroupsCheckboxes('etk-report-groups');
  var linkedModule = (document.getElementById('etk-linked-module')||{}).value||null;
  var autoComplete = bulAutoCompleteRead('etk', linkedModule);
  if (!bulAutoCompleteValid(autoComplete, etkSpan.spans?[etkSpan.due]:dueDates)) return;
  var trc = trCollect('etk');
  if (trc.error) { toast(trc.error,'#dc2626'); return; }
  var body = {title:title,description:desc,department:dept,due_date:etkDue.due_date,due_dates:etkDue.due_dates,due_window:readTaskWindow('etk'),spans_from:etkDue.spans_from,starts_on:etkDue.starts_on,target_stores:stores.length?stores:null,task_type:taskType,report_groups:reportGroups.length?reportGroups:null,linked_module:linkedModule||null,auto_complete:autoComplete};
  bulAllowFieldRead('etk', body);
  /* sort_order влиза САМО при истинска смяна на отдела - иначе всяко
     отваряне и запазване на задачата би я хвърлило най-отдолу. */
  var t = bulTasks.find(function(x){ return String(x.id) === String(taskId); });
  var newOrder = null;
  if (t && t.department !== dept) {
    var maxOrder = bulTasks.filter(function(x){return x.department===dept&&!bulTaskIsForeign(x);}).reduce(function(m,x){return Math.max(m,x.sort_order||0);},0);
    newOrder = maxOrder+1;
    body.sort_order = newOrder;
  }
  sbPatch('bulletin_tasks','id=eq.'+taskId,body).then(function(r){
    if (!r.ok) { toast('Грешка при запис','#dc2626'); return; }
    if (t && newOrder !== null) { t.department = dept; t.sort_order = newOrder; }
    /* Известието за „в сила от" се съгласува с новото състояние. Push сега НЕ
       се праща, дори датата да е минала: редакцията не е ново поставяне, а
       обектът вижда задачата в портала. */
    bulSyncStartsNotice(taskId, etkDue.starts_on, title, stores);
    return trSaveReports(taskId, trc.list).then(function(okRep){
      var el = document.getElementById('edit-tk-ov');
      if (el) el.remove();
      trDrafts.etk = [];
      if (okRep) toast('✅ Задачата е обновена!'+(trc.list.length?' Насрочени отчети: '+trc.list.length:''));
      loadBulletin();
    });
  });
}

/* ─── РЕДАКЦИЯ НА ПОСТОЯННА ЗАДАЧА ───────────────────────── */
function openEditRecurringModal(taskId) {
  var t = recurringTasks.find(function(x){ return String(x.id) === String(taskId); });
  if (!t) { toast('Задачата не е намерена','#dc2626'); return; }
  var existing = document.getElementById('edit-rec-ov');
  if (existing) existing.remove();
  trEditTaskId = taskId; trDrafts.erec = [];
  if (!reportGroupPeopleCache) loadReportGroupPeople();
  var ov = document.createElement('div');
  ov.className = 'bov open';
  ov.id = 'edit-rec-ov';
  /* Дните се смятат ВЕДНЪЖ и се подават и на чекбоксите, и на реда с
     последицата под прозореца. Два пъти един и същ израз значи, че следващата
     промяна в него ще пипне само едното място и редът ще казва друго от
     отметките. (due_weekday е старото единично поле — задачи отпреди
     due_weekdays още го ползват.) */
  var eDays = t.due_weekdays || (t.due_weekday!==null&&t.due_weekday!==undefined ? [t.due_weekday] : []);
  ov.innerHTML =
    '<div class="bmod" style="width:420px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:14px;">✏️ Редактирай постоянна задача</div>' +
    recEditScopeHtml() +
    '<label class="fl">Заглавие *</label>' +
    '<input class="fi" id="erec-title" value="'+escAttrVal(t.title||'')+'">' +
    '<label class="fl">Описание</label>' +
    '<textarea class="fi fi-desc" id="erec-desc" rows="3" placeholder="Допълнителна информация. Дълъг адрес се скрива така: [Инструкцията](https://…)" oninput="bulAutoGrow(this)" onpaste="bulDescPaste(event)">'+escVal(t.description)+'</textarea>' +
    '<label class="fl">Повтарящи се дни (по избор)</label>' +
    recWeekdaysCheckboxesHtml('erec-weekdays', eDays) +
    recWindowToggleHtml('erec-window','erec-weekdays', !!t.due_window, eDays) +
    '<label class="fl">Час (по избор)</label><input type="time" class="fi" id="erec-time" value="'+esc(t.due_time||'')+'">' +
    '<label class="fl">Вид задача</label><select class="fi" id="erec-type">'+taskTypeOptsHtml(t.task_type)+'</select>' +
    /* Отделът се задава при създаване от блока, в който е натиснат бутонът.
       Сгрешеният отдел досега можеше да се поправи само с ръчен SQL — а
       календарът групира по отдел (DCOLS) и стрелките ▲▼ местят само в
       рамките на отдела, тоест задачата не можеше да стигне до мястото си
       по никакъв начин от екрана. */
    '<label class="fl">Отдел</label><select class="fi" id="erec-dept">'+deptOptsHtml(t.department)+'</select>' +
    '<label class="fl">Магазини — остави без избор за ВСИЧКИ</label>' +
    '<select class="fi" id="erec-stores" multiple size="6" style="height:120px;"></select>' +
    '<label class="fl">Групи за докладване</label>' +
    reportGroupsCheckboxesHtml('erec-report-groups', t.report_groups||[]) +
    trSectionHtml('erec', t) +
    '<label class="fl">Свързан таб (по избор)</label>' +
    '<select class="fi" id="erec-linked-module">'+linkedModuleOptsHtml(t.linked_module||'')+'</select>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">' +
    '<button onclick="var e=document.getElementById(&#39;edit-rec-ov&#39;);if(e)e.remove();" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button data-task-id="'+taskId+'" onclick="submitEditRecurring(this.dataset.taskId,this)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази</button>' +
    '</div></div>';
  document.body.appendChild(ov);
  bulFillStoreMultiSelect('erec-stores', t.target_stores||[]);
  bulAutoGrow(document.getElementById('erec-desc'));
  recWindowBindDays('erec-weekdays','erec-window');
  setTimeout(function(){ var el=document.getElementById('erec-title'); if(el)el.focus(); }, 80);
}

function submitEditRecurring(taskId, btn) {
  var title = (document.getElementById('erec-title').value||'').trim();
  if (!title) { toast('Въведи заглавие','#dc2626'); return; }
  /* ✏️ го има само в текущата и бъдещите седмици; тази проверка е за
     извикване отдругаде. */
  if (!bulIsCurrentOrFuture()) { toast('Редакция на постоянна задача — само от текущата и бъдещите седмици','#d97706'); return; }
  var desc = document.getElementById('erec-desc').value||'';
  var weekdays = readRecWeekdaysCheckboxes('erec-weekdays');
  var due_weekday = weekdays.length ? weekdays[0] : null;
  var due_time = document.getElementById('erec-time').value || null;
  var taskType = document.getElementById('erec-type').value||'info';
  var stores = bulReadStoreMultiSelect('erec-stores');
  var reportGroups = readReportGroupsCheckboxes('erec-report-groups');
  var linkedModule = (document.getElementById('erec-linked-module')||{}).value||null;
  var trc = trCollect('erec');
  if (trc.error) { toast(trc.error,'#dc2626'); return; }
  var cur = recurringTasks.find(function(x){ return String(x.id)===String(taskId); });
  var dept = (document.getElementById('erec-dept')||{}).value || (cur&&cur.department) || DCOLS[0];
  var payload = {title:title,description:desc,department:dept,due_weekday:due_weekday,due_weekdays:weekdays.length?weekdays:null,due_window:readRecWindow('erec-window','erec-weekdays'),due_time:due_time,task_type:taskType,target_stores:stores.length?stores:null,report_groups:reportGroups.length?reportGroups:null,linked_module:linkedModule||null};
  /* sort_order НЕ влиза във версия (общ е за всички седмици, решено
     24.09.2026): смяна на отдел само за една седмица не бива да мести
     задачата в подредбата на всички останали. Затова тук няма
     преномериране — в новия отдел задачата застава по глобалния си
     sort_order, а ▲▼ остават за подредбата. */
  var W = bulWeekMonday(), scope = recReadScope();
  /* „График ревизии": преди първия запис — списъкът на седмиците, които ще се
     изключат; отказ → нищо не се записва. Отвързване — автоматичните се махат. */
  var wasRev = bulTaskRevLinked(cur);
  var unlock = function(){ if (btn) btn.disabled = false; };
  if (btn) btn.disabled = true; /* двоен клик = две версии */
  bulRevConfirm(payload.linked_module === 'rev-schedule', {taskId:taskId, payload:payload, monday:W, scope:scope}, function(weeks){
  bulSaveRecurringContent(taskId, payload, W, scope).then(function(r){
    /* И при провал: записът е верига от заявки и част от нея може да е минала. */
    if (wasRev || payload.linked_module === 'rev-schedule') bulRevSync(weeks);
    if (!r || r.ok === false) { toast('Грешка при запис: '+sbErrMsg(r),'#dc2626'); unlock(); return; }
    return trSaveReports(taskId, trc.list).then(function(okRep){
      var el = document.getElementById('edit-rec-ov');
      if (el) el.remove();
      trDrafts.erec = [];
      if (okRep) toast('✅ Задачата е обновена!'+(trc.list.length?' Насрочени отчети: '+trc.list.length:''));
      bulFetchRecurring().then(function(){ renderBulletin(); if (trc.list.length) bulLoadTaskReports(); });
    });
  });
  }, unlock);
}
/* Свързана ли е задачата с „График ревизии" в коя да е своя версия. */
function bulTaskRevLinked(t){
  return !!t && (t.linked_module === 'rev-schedule' ||
    bulTaskVersions(t.id).some(function(v){ return v.linked_module === 'rev-schedule'; }));
}
/* go(weeks) — веднага, ако задачата не е към графика; иначе след прегледа. */
function bulRevConfirm(linked, o, go, cancel){
  if (!linked || typeof rsLinkPreview !== 'function') { go(null); return; }
  rsLinkPreview(o).then(function(res){ if (res && res.ok) go(res.weeks); else if (cancel) cancel(); });
}
function bulRevSync(weeks){
  if (typeof rsSyncRun !== 'function') return Promise.resolve();
  return rsSyncRun({weeks:weeks}).then(function(){ if (curBul) return bulReloadSkips(); });
}

function deleteRecurring(taskId) {
  /* Проверяваме първо дали има история на изпълнение - FK-то към
     task_completions няма CASCADE, затова директно изтриване на задача с
     история гърми 409 Conflict. Питаме изрично, преди да трием и двете. */
  sbGet('task_completions','recurring_task_id=eq.'+taskId+'&select=id').then(function(comps){
    var compCount = Array.isArray(comps) ? comps.length : 0;
    /* ✕ трие задачата изцяло — с периодите (on delete cascade), тоест тя
       изчезва и от СТАРИТЕ бюлетини. За „не от тази седмица нататък" е
       „⏸ Спри". */
    var msg = compCount > 0
      ? 'Тази задача има '+compCount+' запис'+(compCount===1?'':'a')+' за изпълнение от магазините. Изтриването ще я махне и от старите бюлетини и ще изтрие ЗАВИНАГИ и записите (кой, кога, от кой магазин). Продължи?'
      : 'Изтрий постоянната задача завинаги — и от старите бюлетини?';
    if (!confirm(msg)) return;
    var delCompsPromise = compCount > 0 ? sbDelete('task_completions','recurring_task_id=eq.'+taskId) : Promise.resolve({ok:true});
    delCompsPromise.then(function(delCompRes){
      if (compCount > 0 && !delCompRes.ok) { toast('Грешка при изтриване на историята','#dc2626'); return; }
      sbDelete('recurring_tasks','id=eq.'+taskId).then(function(r){
        if (!r.ok) { toast('Грешка при изтриване','#dc2626'); return; }
        toast('🗑 Постоянната задача'+(compCount>0?' и историята ѝ':'')+' са изтрити');
        /* И спрените — ✕ стои и в секцията „Спрени (N)". */
        bulReloadRecurring();
      });
    });
  }).catch(function(){
    toast('Грешка при проверка на историята','#dc2626');
  });
}

/* Публикуван ли е показаният бюлетин. Автоматичният push „нова задача" тръгва
   САМО тогава — в чернова магазините още не виждат задачата, а при
   „Публикувай" ръчният push „📰 Бюлетин публикуван" покрива всичко. Ръчните
   известия, които зависят от бюлетина, остават, но питат при чернова. */
function bulIsPublished(){ return !!curBul && curBul.status==='published'; }
function bulConfirmUnpublished(){ return bulIsPublished() || confirm('Бюлетинът не е публикуван — изпращам?'); }

/* ═══ ОТЧЕТ ЗА ИЗПЪЛНЕНИЕТО В ИЗБРАН ДЕН/ЧАС (18.09.2026) ═══════════════
   Секция във формата за задача (нова и редакция). Всеки насрочен отчет е ред
   в notification_schedules: entity_type='task_report', entity_id=задачата,
   schedule_type='once', scheduled_date + scheduled_time, target_recipients =
   {groups:[...], user_ids:[users.id]}. Една задача може да има няколко.
   Изпраща dynamic-responder → send-routed-report (една картичка) в часа;
   чернова към часа → нищо не тръгва (публикационният гейт там).
   Членовете на групите се решават В МОМЕНТА на изпращането — тук се пазят
   само ключовете. Авторът е отметнат по подразбиране.
   От 19.09.2026 и за ПОСТОЯННА задача (prefix 'erec' — редакцията ѝ):
   entity_id е recurring_tasks.id, без нова колона; send-routed-report (v11)
   различава по таблицата, в която е id-то, и взима за прозорец седмицата на
   избрания ден, не бюлетина. */
var bulTaskReports = [];   /* редовете за задачите на curBul и постоянните (само canEdit) */
var trDrafts = {};         /* 'tk' | 'etk' | 'erec' → [{date,time,groups,user_ids}] още незаписани */

function trPad(n){ return String(n).padStart(2,'0'); }
/* По подразбиране: последният ден от срока в 18:00; без срок — сега + 1 ч,
   закръглено НАГОРЕ до 15 мин (14:07 → 15:15). now — за теста. */
function trDefaultWhen(dueDates, now){
  var ds = (dueDates||[]).map(function(d){ return String(d).slice(0,10); }).filter(Boolean).sort();
  if (ds.length) return { date: ds[ds.length-1], time: '18:00' };
  var d = now ? new Date(now.getTime()) : new Date();
  d.setSeconds(0,0);
  d.setHours(d.getHours()+1);
  var m = d.getMinutes(), up = Math.ceil(m/15)*15;
  d.setMinutes(up);                       /* 60 → следващия час сам */
  return { date: toLocalISO(d), time: trPad(d.getHours())+':'+trPad(d.getMinutes()) };
}
/* users.id на автора: новата задача — текущият потребител; редакция —
   created_by (display_name) през кеша, иначе текущият. */
function trAuthorId(task){
  if (task && task.created_by && reportGroupPeopleCache) {
    var u = reportGroupPeopleCache.filter(function(x){ return x.display_name===task.created_by; })[0];
    if (u && u.id) return String(u.id);
  }
  return (currentUser && currentUser.id) ? String(currentUser.id) : null;
}
function trUserName(id){
  var u = (reportGroupPeopleCache||[]).filter(function(x){ return String(x.id)===String(id); })[0];
  return u ? (u.display_name||u.email) : 'потребител';
}
function trRecipientsLabel(tr){
  tr = tr || {};
  var parts = (tr.groups||[]).map(function(g){ return REPORT_GROUP_LABELS[g]||g; })
    .concat((tr.user_ids||[]).map(trUserName));
  return parts.length ? parts.join(', ') : '— няма получатели —';
}
function trWhenLabel(date, time){
  var p = String(date||'').split('-');
  return (p.length===3 ? p[2]+'.'+p[1] : String(date||'')) + ' ' + String(time||'').slice(0,5);
}
function trRowsForTask(taskId){
  return bulTaskReports.filter(function(r){ return String(r.entity_id)===String(taskId); })
    .sort(function(a,b){ return (a.scheduled_date+a.scheduled_time) < (b.scheduled_date+b.scheduled_time) ? -1 : 1; });
}
/* Зарежда редовете за задачите на показания бюлетин — само за canEdit(),
   обектите не ги виждат. Пренарисува, щом дойдат (както bulLoadTransitPending). */
function bulLoadTaskReports(){
  bulTaskReports = [];
  var all = bulTasks.concat(Array.isArray(recurringTasks) ? recurringTasks : []);
  if (!canEdit() || !all.length) return;
  var ids = all.map(function(t){ return String(t.id); });
  /* notify-admin (shared.js): anon няма права върху notification_schedules. */
  naList('notification_schedules', { match: { entity_type: 'task_report', entity_id: ids, active: true } }).then(function(rows){
    if (!Array.isArray(rows) || !rows.length) return;
    bulTaskReports = rows;
    renderBulletin();
  });
}
/* Под задачата в блока — списък с ✕ (само canEdit). */
function trTaskReportsListHtml(t){
  if (!canEdit()) return '';
  var rows = trRowsForTask(t.id);
  if (!rows.length) return '';
  return '<div class="tr-task-list" data-tr-task="'+t.id+'" style="margin-top:4px;">' + rows.map(function(r){
    var sent = !!r.last_sent_at;
    return '<div class="tr-row" data-tr-id="'+r.id+'" style="display:flex;align-items:center;gap:6px;font-size:10.5px;color:'+(sent?'#94a3b8':'#0369a1')+';margin-top:2px;">' +
      '<span>📨 Отчет '+esc(trWhenLabel(r.scheduled_date, r.scheduled_time))+(sent?' ✓ изпратен':'')+' → '+esc(trRecipientsLabel(r.target_recipients))+'</span>' +
      '<button class="tr-del" data-tr-id="'+r.id+'" onclick="trDeleteReport(this.dataset.trId)" title="Махни насрочения отчет" style="border:none;background:none;color:#dc2626;font-size:10px;cursor:pointer;padding:0;line-height:1;">✕</button>' +
      '</div>';
  }).join('') + '</div>';
}
function trDeleteReport(id){
  if (!canEdit()) return;
  if (!confirm('Да махна насрочения отчет?')) return;
  naDelete('notification_schedules', { id: String(id), entity_type: 'task_report' }).then(function(res){
    if (!res || res.ok === false) { toast('Грешка при изтриване: '+sbErrMsg(res),'#dc2626'); return; }
    bulTaskReports = bulTaskReports.filter(function(r){ return String(r.id)!==String(id); });
    toast('✅ Отчетът е махнат');
    renderBulletin();
    trRefreshSection('etk');
    trRefreshSection('erec');
  });
}
/* Секцията във формата. prefix 'tk' (нова) или 'etk' (редакция). */
function trSectionHtml(prefix, task){
  /* „Само за информация": отчет по нея е насрочен имейл, който по дефиниция
     никога не казва нищо — send-routed-report го отхвърля със skipped. Затова
     формата не го предлага. Важи и за еднократната, и за постоянната notice. */
  if (task && taskIsNotice(task)) {
    return '<div id="'+prefix+'-tr" class="tr-section" style="border:1px dashed #e2e8f0;border-radius:8px;padding:8px 10px;margin-top:10px;background:#f8fafc;font-size:11px;color:#64748b;">📨 Отчет за изпълнението не важи за „Само за информация" — тя не се отмята.</div>';
  }
  var existing = task ? trRowsForTask(task.id) : [];
  return '<div id="'+prefix+'-tr" class="tr-section" style="border:1px dashed #bae6fd;border-radius:8px;padding:8px 10px;margin-top:10px;background:#f8fdff;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;">' +
      '<div style="font-size:12.5px;font-weight:600;color:#0369a1;">📨 Отчет за изпълнението</div>' +
      '<button type="button" class="tr-open" data-prefix="'+prefix+'" onclick="trToggleEditor(this.dataset.prefix)" style="border:1px solid #bae6fd;background:#fff;color:#0369a1;border-radius:5px;padding:2px 9px;font-size:11px;cursor:pointer;">+ Насрочи</button>' +
    '</div>' +
    '<div style="font-size:10.5px;color:#64748b;margin-top:3px;">Картичка с изпълнилите / неизпълнилите, коментарите и файловете — до избраните, в избрания час.' +
      (prefix==='erec'
        ? ' За постоянна задача — седмицата на избрания ден; ако задачата не е дължима тогава, отчет не тръгва.'
        : (bulIsPublished() ? '' : ' <b style="color:#b45309;">Бюлетинът е чернова — отчетът тръгва само ако е публикуван към часа.</b>')) + '</div>' +
    '<div id="'+prefix+'-tr-list">'+trListHtml(prefix, existing)+'</div>' +
    '<div id="'+prefix+'-tr-editor" hidden></div>' +
    '</div>';
}
function trListHtml(prefix, existing){
  var h = '';
  (existing||[]).forEach(function(r){
    h += '<div class="tr-row" data-tr-id="'+r.id+'" style="display:flex;justify-content:space-between;gap:6px;font-size:11.5px;color:#0f172a;padding:3px 0;border-bottom:1px solid #e0f2fe;">' +
      '<span>📨 '+esc(trWhenLabel(r.scheduled_date, r.scheduled_time))+(r.last_sent_at?' ✓':'')+' → '+esc(trRecipientsLabel(r.target_recipients))+'</span>' +
      '<button type="button" class="tr-del" data-tr-id="'+r.id+'" onclick="trDeleteReport(this.dataset.trId)" style="border:none;background:none;color:#dc2626;font-size:11px;cursor:pointer;">✕</button></div>';
  });
  (trDrafts[prefix]||[]).forEach(function(d, i){
    h += '<div class="tr-draft" style="display:flex;justify-content:space-between;gap:6px;font-size:11.5px;color:#0369a1;padding:3px 0;border-bottom:1px solid #e0f2fe;">' +
      '<span>🕒 '+esc(trWhenLabel(d.date, d.time))+' → '+esc(trRecipientsLabel(d))+' <i style="color:#94a3b8;">(записва се със задачата)</i></span>' +
      '<button type="button" class="tr-draft-del" data-prefix="'+prefix+'" data-i="'+i+'" onclick="trRemoveDraft(this.dataset.prefix,+this.dataset.i)" style="border:none;background:none;color:#dc2626;font-size:11px;cursor:pointer;">✕</button></div>';
  });
  return h;
}
function trRefreshSection(prefix){
  var el = document.getElementById(prefix+'-tr-list');
  if (!el) return;
  var tid = (prefix==='etk'||prefix==='erec') ? trEditTaskId : null;
  el.innerHTML = trListHtml(prefix, tid ? trRowsForTask(tid) : []);
}
var trEditTaskId = null;
function trEditorHtml(prefix, task){
  var dueIds = prefix+'-due-dates';
  var when = trDefaultWhen(typeof readDueDatesCheckboxes==='function' && document.getElementById(dueIds) ? readDueDatesCheckboxes(dueIds) : (task ? taskDueDates(task) : []));
  var author = trAuthorId(task);
  var users = (reportGroupPeopleCache||[]).filter(function(u){ return u && u.email && u.id; });
  if (author && !users.some(function(u){ return String(u.id)===author; })) users = [{ id:author, email:'', display_name:(currentUser&&currentUser.display_name)||'Аз' }].concat(users);
  return '<div style="display:flex;gap:8px;margin-top:8px;">' +
      '<div style="flex:1;"><label class="fl">Дата</label><input class="fi" type="date" id="'+prefix+'-tr-date" value="'+when.date+'"></div>' +
      '<div style="width:110px;"><label class="fl">Час</label><input class="fi" type="time" step="900" id="'+prefix+'-tr-time" value="'+when.time+'"></div>' +
    '</div>' +
    '<label class="fl">Групи</label>' +
    '<div id="'+prefix+'-tr-groups" style="display:flex;flex-wrap:wrap;gap:6px;">' +
      REPORT_GROUP_KEYS.map(function(k){
        return '<label style="display:inline-flex;align-items:center;gap:4px;border:1px solid #cbd5e1;border-radius:14px;padding:2px 9px;font-size:11.5px;cursor:pointer;background:#fff;"><input type="checkbox" value="'+k+'" style="width:13px;height:13px;">'+esc(reportGroupLabel(k))+'</label>';
      }).join('') +
    '</div>' +
    '<label class="fl">Конкретни хора (Ctrl/Cmd за няколко)</label>' +
    '<select class="fi" id="'+prefix+'-tr-users" multiple size="5" style="height:96px;">' +
      users.map(function(u){
        return '<option value="'+escAttr(String(u.id))+'"'+(String(u.id)===author?' selected':'')+'>'+esc(u.display_name||u.email)+(String(u.id)===author?' (автор)':'')+'</option>';
      }).join('') +
    '</select>' +
    '<div style="display:flex;justify-content:flex-end;margin-top:6px;"><button type="button" class="tr-add" data-prefix="'+prefix+'" onclick="trAddDraft(this.dataset.prefix)" style="border:1px solid #bae6fd;background:#fff;color:#0369a1;border-radius:5px;padding:3px 10px;font-size:11px;cursor:pointer;">+ Добави още един час</button></div>';
}
function trToggleEditor(prefix){
  var ed = document.getElementById(prefix+'-tr-editor');
  if (!ed) return;
  if (ed.hidden) {
    var task = prefix==='etk' ? bulTasks.find(function(x){ return String(x.id)===String(trEditTaskId); })
      : prefix==='erec' ? recurringTasks.find(function(x){ return String(x.id)===String(trEditTaskId); }) : null;
    ed.innerHTML = trEditorHtml(prefix, task);
    ed.hidden = false;
  } else { ed.hidden = true; ed.innerHTML = ''; }
}
/* Чете отворения редактор. null — затворен; {error} — непълен. */
function trReadEditor(prefix){
  var ed = document.getElementById(prefix+'-tr-editor');
  if (!ed || ed.hidden || !ed.innerHTML) return null;
  var date = (document.getElementById(prefix+'-tr-date')||{}).value||'';
  var time = ((document.getElementById(prefix+'-tr-time')||{}).value||'').slice(0,5);
  var groups = Array.prototype.map.call(document.querySelectorAll('#'+prefix+'-tr-groups input:checked'), function(c){ return c.value; });
  var sel = document.getElementById(prefix+'-tr-users');
  var ids = sel ? Array.prototype.map.call(sel.selectedOptions||[], function(o){ return o.value; }) : [];
  if (!date || !/^\d\d:\d\d$/.test(time)) return { error:'Отчет за изпълнението: избери дата и час' };
  if (!groups.length && !ids.length) return { error:'Отчет за изпълнението: избери поне една група или човек' };
  var at = new Date(date+'T'+time+':00');
  if (!(at.getTime() > Date.now())) return { error:'Отчет за изпълнението: часът '+trWhenLabel(date,time)+' вече е минал' };
  return { date:date, time:time, groups:groups, user_ids:ids };
}
function trAddDraft(prefix){
  var d = trReadEditor(prefix);
  if (!d) return;
  if (d.error) { toast(d.error,'#dc2626'); return; }
  (trDrafts[prefix] = trDrafts[prefix]||[]).push(d);
  trRefreshSection(prefix);
  var ed = document.getElementById(prefix+'-tr-editor');
  if (ed) { ed.hidden = true; ed.innerHTML = ''; }
}
function trRemoveDraft(prefix, i){
  (trDrafts[prefix]||[]).splice(i,1);
  trRefreshSection(prefix);
}
/* Всичко за записване: черновите + отвореният редактор. {error} спира
   записа на задачата ПРЕДИ да е тръгнал. */
function trCollect(prefix){
  var list = (trDrafts[prefix]||[]).slice();
  var cur = trReadEditor(prefix);
  if (cur && cur.error) return { error: cur.error };
  if (cur) list.push(cur);
  return { list: list };
}
/* Записва отчетите за задачата. Провал → червен тост; задачата остава. */
function trSaveReports(taskId, list){
  if (!list || !list.length) return Promise.resolve(true);
  var who = bulActor();
  return Promise.all(list.map(function(d){
    return naInsert('notification_schedules', {
      entity_type:'task_report', entity_id:String(taskId), schedule_type:'once',
      scheduled_date:d.date, scheduled_time:d.time, message:null, active:true,
      created_by:who, target_recipients:{ groups:d.groups, user_ids:d.user_ids }
    });
  })).then(function(res){
    var bad = res.filter(function(r){ return !r || r.ok===false; });
    if (bad.length) { toast('Задачата е записана, но '+bad.length+' от '+list.length+' отчета НЕ са насрочени: '+sbErrMsg(bad[0]),'#dc2626'); return false; }
    return true;
  });
}

function openTaskModal(){trDrafts.tk=[];var trw=document.getElementById('tk-tr-wrap');if(trw)trw.innerHTML=trSectionHtml('tk',null);if(!reportGroupPeopleCache)loadReportGroupPeople();document.getElementById('tk-ov').classList.add('open');document.getElementById('tk-title').value='';document.getElementById('tk-desc').value='';bulFillStoreMultiSelect('tk-stores',[]);var ac=document.getElementById('tk-auto-complete');if(ac)ac.checked=false;bulAutoCompleteToggle('tk');var sp=document.getElementById('tk-span-on');if(sp){sp.checked=false;var spd=document.getElementById('tk-span-due');if(spd)spd.value='';var sps=document.getElementById('tk-span-start');if(sps)sps.value='';bulSpanToggle(sp);}/* Прозорецът е ВКЛЮЧЕН по подразбиране при нова задача: щом човек избере
     няколко дни, почти винаги става дума за едно задължение до последния, не за
     N отделни. taskWinBindDays го синхронизира с реално избраните дни. */
  taskWinWant.tk=true;taskWinBindDays('tk');
  ['tk-allow-pp','tk-allow-na'].forEach(function(id){var c=document.getElementById(id);if(c)c.checked=true;});
  bulAllowFieldToggle('tk');}
function closeTk(){document.getElementById('tk-ov').classList.remove('open');}
function submitTask(){
  var title=(document.getElementById('tk-title').value||'').trim();
  if(!title){toast('Въведи заглавие','#dc2626');return;}
  var dept=document.getElementById('tk-dept').value;
  var taskType=document.getElementById('tk-type').value||'info';
  /* Подредбата е в ТОЗИ бюлетин: sort_order на многоседмична задача от чужд
     бюлетин е от нейната седмица и не бива да мести новата задача. */
  var maxOrder=bulTasks.filter(function(t){return t.department===dept&&!bulTaskIsForeign(t);}).reduce(function(m,t){return Math.max(m,t.sort_order||0);},0);
  var stores=bulReadStoreMultiSelect('tk-stores');
  var reportGroups=readReportGroupsCheckboxes('tk-report-groups');
  var linkedModule=(document.getElementById('tk-linked-module')||{}).value||null;
  var dueDates=readDueDatesCheckboxes('tk-due-dates');
  var tkDays=weekDays(curBul.week_number,curBul.year);
  var tkSpan=bulSpanRead('tk',tkDays);
  if(tkSpan.error){toast(tkSpan.error,'#dc2626');return;}
  /* notice няма отмятане, значи няма и какво да се брои в седмицата на срока —
     spans_from съществува точно за това. Иначе такъв ред би се явявал в
     чужди седмици без нито един бутон (виж филтъра на dTasks). */
  if(tkSpan.spans&&taskType==='notice'){toast('„Само за информация" не се отмята — срок в друга седмица не важи за нея','#dc2626');return;}
  var tkDue=bulSpanBody(tkSpan,dueDates);
  var autoComplete=bulAutoCompleteRead('tk',linkedModule);
  if(!bulAutoCompleteValid(autoComplete,tkSpan.spans?[tkSpan.due]:dueDates))return;
  var trc=trCollect('tk');
  if(trc.error){toast(trc.error,'#dc2626');return;}
  /* sbPostReturn — id-то на задачата трябва за насрочените отчети. */
  var tkBody={bulletin_id:curBul.id,week_number:curBul.week_number,year:curBul.year,department:dept,title:title,description:document.getElementById('tk-desc').value,due_date:tkDue.due_date,due_dates:tkDue.due_dates,due_window:readTaskWindow('tk'),spans_from:tkDue.spans_from,starts_on:tkDue.starts_on,target_stores:stores.length?stores:null,task_type:taskType,report_groups:reportGroups.length?reportGroups:null,linked_module:linkedModule||null,auto_complete:autoComplete,created_by:currentUser.display_name||currentUser.email,sort_order:maxOrder+1};
  bulAllowFieldRead('tk',tkBody);
  sbPostReturn('bulletin_tasks',tkBody).then(function(r){
    if(!r.ok){toast('Грешка','#dc2626');return;}
    var newId=r.row&&r.row.id;
    var repP=trc.list.length
      ? (newId ? trSaveReports(newId,trc.list) : Promise.resolve(false).then(function(){toast('Задачата е добавена, но отчетите НЕ са насрочени: сървърът не върна id','#dc2626');return false;}))
      : Promise.resolve(true);
    repP.then(function(okRep){
      trDrafts.tk=[];
      closeTk(); if(okRep)toast('✅ Задачата е добавена!'+(trc.list.length?' Насрочени отчети: '+trc.list.length:'')); loadBulletin();
    });
    /* Push само ако бюлетинът вече е публикуван - иначе магазините още не
       виждат задачата и известието би било подвеждащо. */
    /* Задача с „В сила от": push-ът НЕ тръгва сега — обектите още не бива да
       я виждат. Записва се ред в notification_schedules за самата дата и го
       праща dynamic-responder (крон на всеки 15 минути, прозорец 15 мин след
       часа). Нов крон не е нужен, а гейтът там проверява и че бюлетинът е
       публикуван. Часът е 08:00 — същият най-ранен час, който ползва и
       bulletin-notify. Редът се вижда в „🔔 Нотификации" на задачата и се
       маха с ✕ като всяко друго напомняне. */
    if(tkSpan.spans && tkSpan.startsOn && String(tkSpan.startsOn)>bulTodayISO()){
      bulSyncStartsNotice(newId, tkSpan.startsOn, title, stores).then(function(ok){
        if(!ok) toast('Задачата е добавена, но известието за '+bulDM(tkSpan.startsOn)+' НЕ е насрочено','#dc2626');
      });
    } else if(bulIsPublished() && typeof pushNewBulletinTask==='function'){
      pushNewBulletinTask(title, stores.length?stores:null);
    }
  });
}

/* ═══════ ПРИКАЧЕНИ ФАЙЛОВЕ КЪМ ПОСТОЯННИ ЗАДАЧИ ══════════════ */
function renderRecurringAttachments(t){
  var atts=normAttachments(t.attachments);
  var h='';
  if(atts.length){
    h+='<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:5px;">';
    atts.forEach(function(a,i){
      h+='<div style="position:relative;">';
      if(a.type==='image'){
        h+='<a href="'+a.url+'" target="_blank" style="display:block;"><img src="'+a.url+'" style="width:52px;height:52px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0;"></a>';
        if(canEdit())h+=attSizePickerHtml('recurring',t.id,i,a.width);
      }else{
        h+='<a href="'+a.url+'" target="_blank" style="display:flex;align-items:center;gap:4px;padding:4px 8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:11px;color:#2563eb;text-decoration:none;max-width:110px;">📎 <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+esc(a.filename||'Файл')+'</span></a>';
      }
      if(canEdit())h+='<button data-rtid="'+t.id+'" data-idx="'+i+'" onclick="recurringRemoveAttachment(this.dataset.rtid,this.dataset.idx)" style="position:absolute;top:-5px;right:-5px;width:16px;height:16px;border:none;background:#dc2626;color:#fff;border-radius:50%;font-size:9px;cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1;">✕</button>';
      h+='</div>';
    });
    h+='</div>';
  }
  if(canEdit()){
    h+='<label style="display:inline-flex;align-items:center;gap:4px;margin-top:5px;border:1px dashed #cbd5e1;border-radius:5px;padding:2px 8px;font-size:10px;color:#94a3b8;cursor:pointer;">'+
      '📎 + Снимка/файл<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" style="display:none;" data-rtid="'+t.id+'" onchange="recurringUploadAttachment(this)"></label>';
  }
  return h;
}
function recurringUploadAttachment(input){
  var file=input.files[0]; if(!file)return;
  var rtid=input.getAttribute('data-rtid');
  var t=recurringTasks.find(function(x){return String(x.id)===String(rtid);});
  if(!t)return;
  var isImg=/\.(jpe?g|png|gif|webp)$/i.test(file.name);
  var ext=(file.name.split('.').pop()||'bin').toLowerCase();
  var fname='rec_'+rtid+'_'+Date.now()+'.'+ext;
  var path='bulletin-tasks/'+fname;
  showBulToast('⏳ Качване...');
  var reader=new FileReader();
  reader.onload=function(e){
    fetch(BUL_SB+'/storage/v1/object/'+BUL_BKT+'/'+path,{
      method:'POST',
      headers:{'Authorization':'Bearer '+BUL_KEY,'Content-Type':file.type||'application/octet-stream','x-upsert':'true'},
      body:e.target.result
    }).then(function(r){return r.ok;}).then(function(ok){
      if(!ok){toast('Грешка при качване','#dc2626');return;}
      var pub=BUL_SB+'/storage/v1/object/public/'+BUL_BKT+'/'+path;
      var atts=normAttachments(t.attachments).slice();
      atts.push({type:isImg?'image':'file',url:pub,filename:file.name});
      sbPatch('recurring_tasks','id=eq.'+rtid,{attachments:atts}).then(function(res){
        if(!res.ok){toast('Грешка при запис','#dc2626');return;}
        t.attachments=atts; bulSyncBaseRow(rtid,{attachments:atts}); renderBulletin(); toast('✅ Прикачено!');
      });
    }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');});
  };
  reader.readAsArrayBuffer(file);
}
function recurringRemoveAttachment(rtid,idx){
  var t=recurringTasks.find(function(x){return String(x.id)===String(rtid);});
  if(!t)return;
  var atts=normAttachments(t.attachments).slice();
  if(!confirm('Изтрий файла „'+bulAttName(atts[idx])+'“?'))return;
  atts.splice(idx,1);
  sbPatch('recurring_tasks','id=eq.'+rtid,{attachments:atts}).then(function(res){
    if(!res.ok){toast('Грешка','#dc2626');return;}
    t.attachments=atts; bulSyncBaseRow(rtid,{attachments:atts}); renderBulletin(); toast('✓ Премахнато');
  });
}

/* ═══════ ЖОКЕР ПО ОБЕКТ (recurring_tasks.store_hints, 11.10.2026) ═══════
   { "<store_name>": "<текст>" } — подсказка ПОД постоянната задача, различна
   за всеки обект (първо: „ЗАРЕЖДАНЕ КОЛОРАНТИ" — кой обект кои артикули
   поръчва). Общ за всички седмици, като прикачените файлове: НЕ е в
   RECURRING_CONTENT_FIELDS и се пише с PATCH върху recurring_tasks, не през
   версиите. Ключът е ТОЧНО users.store_name. */
function bulStoreHintsOf(t){
  var h=t&&t.store_hints;
  if(typeof h==='string'){ try{ h=JSON.parse(h); }catch(e){ h=null; } }
  if(!h||typeof h!=='object'||Array.isArray(h)) return {};
  var out={};
  Object.keys(h).forEach(function(k){ var v=h[k]; if(typeof v==='string'&&v.trim()) out[k]=v; });
  return out;
}
function bulStoreHintBoxHtml(label, text, open){
  return '<details class="bul-hint"'+(open?' open':'')+' style="margin-top:4px;border:1px solid #fde68a;background:#fffbeb;border-radius:6px;padding:3px 8px;">'+
    '<summary style="font-size:11px;font-weight:600;color:#b45309;cursor:pointer;">💡 '+esc(label)+'</summary>'+
    '<div class="bul-desc" style="margin-top:4px;color:#334155;">'+linkify(text)+'</div></details>';
}
/* Редът на обекта: само неговият жокер (обект без ключ не вижда нищо — това
   не е контрол, който изчезва, а текст, който го няма). Глобалният изглед:
   всички обекти сгънати + бутон за редакция при canEdit(). */
function bulStoreHintsHtml(t, store){
  var hints=bulStoreHintsOf(t), keys=Object.keys(hints);
  var h='';
  if(!bulSeesAll()){
    if(store&&hints[store]) h+=bulStoreHintBoxHtml('Жокер за '+store, hints[store], false);
    return h;
  }
  if(keys.length){
    h+='<details class="bul-hint" style="margin-top:4px;">'+
      '<summary style="font-size:10px;font-weight:600;color:#b45309;cursor:pointer;">💡 Жокери по обект: '+keys.length+'</summary>'+
      '<div style="margin-top:2px;">';
    keys.sort(function(a,b){ return a.localeCompare(b,'bg'); }).forEach(function(k){ h+=bulStoreHintBoxHtml(k, hints[k], false); });
    h+='</div></details>';
  }
  if(canEdit()){
    h+='<button data-rtid="'+t.id+'" onclick="openStoreHintsModal(this.dataset.rtid)" style="display:inline-flex;align-items:center;gap:4px;margin-top:5px;border:1px dashed #fcd34d;background:#fff;border-radius:5px;padding:2px 8px;font-size:10px;color:#b45309;cursor:pointer;">💡 '+(keys.length?'Редактирай жокерите':'+ Жокер по обект')+'</button>';
  }
  return h;
}
var bulHintDraft=null;   /* {rtid, hints:{store:text}, store} — докато модалът е отворен */
function openStoreHintsModal(rtid){
  /* Базовият ред (recurringAll): store_hints не се версионира, значи се чете
     оттам, не от слятото копие за седмицата. */
  var t=(recurringAll||[]).find(function(x){return String(x.id)===String(rtid);})||recurringTasks.find(function(x){return String(x.id)===String(rtid);});
  if(!t){ toast('Задачата не е намерена','#dc2626'); return; }
  var ex=document.getElementById('hint-ov'); if(ex)ex.remove();
  loadAllStores().then(function(names){
    var hints=bulStoreHintsOf(t);
    /* Копие: модалът работи върху чернова, базата и редът се пипат чак при 💾. */
    var draft={}; Object.keys(hints).forEach(function(k){ draft[k]=hints[k]; });
    var stores=names.slice();
    /* Обект с жокер, който вече го няма в stores (преименуван), остава видим, за
       да може да се изтрие — иначе би се влачил невидим в колоната. */
    Object.keys(draft).forEach(function(k){ if(stores.indexOf(k)<0) stores.push(k); });
    var first=stores.length?stores[0]:'';
    bulHintDraft={rtid:rtid, hints:draft, store:first};
    var ov=document.createElement('div'); ov.className='bov open'; ov.id='hint-ov';
    ov.innerHTML='<div class="bmod" style="width:460px;">'+
      '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">💡 Жокери по обект</div>'+
      '<div style="font-size:11.5px;color:#64748b;margin-bottom:12px;">'+esc(t.title||'')+' — всеки обект вижда само своя текст под задачата. Празен текст = без жокер за обекта.</div>'+
      '<label class="fl">Обект</label>'+
      '<select class="fi" id="hint-store" onchange="bulHintSwitchStore(this.value)"></select>'+
      '<label class="fl">Текст за обекта</label>'+
      '<textarea class="fi fi-desc" id="hint-text" rows="8" placeholder="Напр. списък с артикули: код — описание" oninput="bulHintTextChanged(this)"></textarea>'+
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">'+
      '<button onclick="bulHintClose()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
      '<button onclick="submitStoreHints()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">💾 Запази</button>'+
      '</div></div>';
    document.body.appendChild(ov);
    bulHintFillSelect(stores);
    bulHintSwitchStore(first);
  });
}
function bulHintFillSelect(stores){
  var sel=document.getElementById('hint-store'); if(!sel||!bulHintDraft)return;
  var cur=bulHintDraft.store;
  sel.innerHTML=stores.map(function(s){
    var has=!!(bulHintDraft.hints[s]&&bulHintDraft.hints[s].trim());
    return '<option value="'+esc(s)+'"'+(s===cur?' selected':'')+'>'+esc(s)+(has?' ✓':'')+'</option>';
  }).join('');
}
function bulHintSwitchStore(store){
  if(!bulHintDraft)return;
  bulHintDraft.store=store;
  var ta=document.getElementById('hint-text'); if(!ta)return;
  ta.value=bulHintDraft.hints[store]||'';
  var sel=document.getElementById('hint-store'); if(sel&&sel.value!==store)sel.value=store;
}
/* Черновата се пише при всяко натискане — смяната на обекта в <select> не
   минава през „запази", тоест без това текстът за предишния обект се губи. */
function bulHintTextChanged(ta){
  if(!bulHintDraft)return;
  var s=bulHintDraft.store, v=ta.value;
  if(v.trim()) bulHintDraft.hints[s]=v; else delete bulHintDraft.hints[s];
  var sel=document.getElementById('hint-store');
  if(sel){ var opt=sel.options[sel.selectedIndex]; if(opt) opt.textContent=s+(v.trim()?' ✓':''); }
}
function bulHintClose(){
  var ov=document.getElementById('hint-ov'); if(ov)ov.remove();
  bulHintDraft=null;
}
function submitStoreHints(){
  if(!bulHintDraft)return;
  var rtid=bulHintDraft.rtid, out={};
  Object.keys(bulHintDraft.hints).forEach(function(k){ var v=bulHintDraft.hints[k]; if(typeof v==='string'&&v.trim()) out[k]=v.replace(/\r\n/g,'\n').trim(); });
  var payload=Object.keys(out).length?out:null;
  sbPatch('recurring_tasks','id=eq.'+rtid,{store_hints:payload}).then(function(res){
    if(!res||!res.ok){ toast('Грешка при запис: '+sbErrMsg(res),'#dc2626'); return; }
    var t=recurringTasks.find(function(x){return String(x.id)===String(rtid);});
    if(t) t.store_hints=payload;
    bulSyncBaseRow(rtid,{store_hints:payload});
    bulHintClose();
    renderBulletin();
    toast('✅ Жокерите са записани ('+Object.keys(out).length+' обекта)');
  });
}

/* ═══════ ПРИКАЧЕНИ ФАЙЛОВЕ КЪМ ЗАДАЧИ ══════════════════════ */
/* Име на прикачен файл за въпроса „Изтрий файла …?“ */
function bulAttName(a){ return (a&&(a.filename||a.name))||'без име'; }
function normAttachments(atts){
  if(typeof atts==='string'){try{atts=JSON.parse(atts);}catch(e){atts=[];}}
  return Array.isArray(atts)?atts:[];
}
/* Малки бутони за избор на размер (33/50/66/100%) под снимка в задача/
   постоянна задача - същия модел като размера на снимки в блоковете,
   но по-компактен. Размерът определя показването при ПЕЧАТ. */
function attSizePickerHtml(kind,entityId,attIdx,currentWidth){
  var sizes=[['33','S'],['50','M'],['66','L'],['100','XL']];
  var h='<div style="display:flex;gap:2px;margin-top:2px;">';
  sizes.forEach(function(s){
    var active=String(currentWidth||100)===s[0];
    h+='<button data-kind="'+kind+'" data-eid="'+entityId+'" data-aidx="'+attIdx+'" data-w="'+s[0]+'" onclick="attSetWidth(this)" title="'+s[0]+'% (за печат)" style="border:1px solid '+(active?'#2563eb':'#e2e8f0')+';background:'+(active?'#eff6ff':'#fff')+';color:'+(active?'#2563eb':'#94a3b8')+';border-radius:3px;padding:0 3px;font-size:8px;line-height:14px;cursor:pointer;">'+s[1]+'</button>';
  });
  h+='</div>';
  return h;
}
/* Записва избрания размер на снимка в задача (kind='task') или постоянна
   задача (kind='recurring') - засяга само печатния изглед, не екрана. */
function attSetWidth(btn){
  var kind=btn.getAttribute('data-kind'), eid=btn.getAttribute('data-eid'),
      aidx=parseInt(btn.getAttribute('data-aidx')), w=parseInt(btn.getAttribute('data-w'));
  var list = kind==='task' ? bulTasks : recurringTasks;
  var table = kind==='task' ? 'bulletin_tasks' : 'recurring_tasks';
  var entity=list.find(function(x){return String(x.id)===String(eid);});
  if(!entity)return;
  var atts=normAttachments(entity.attachments).slice();
  if(!atts[aidx])return;
  atts[aidx]=Object.assign({},atts[aidx],{width:w});
  entity.attachments=atts;
  if(kind==='recurring') bulSyncBaseRow(eid,{attachments:atts});
  sbPatch(table,'id=eq.'+eid,{attachments:atts}).then(function(res){
    if(!res.ok){toast('Грешка при запис','#dc2626');return;}
    renderBulletin();
  });
}
function renderTaskAttachments(t){
  var atts=normAttachments(t.attachments);
  var h='';
  if(atts.length){
    h+='<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:5px;">';
    atts.forEach(function(a,i){
      h+='<div style="position:relative;">';
      if(a.type==='image'){
        h+='<a href="'+a.url+'" target="_blank" style="display:block;"><img src="'+a.url+'" style="width:52px;height:52px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0;"></a>';
        if(canEdit())h+=attSizePickerHtml('task',t.id,i,a.width);
      }else{
        h+='<a href="'+a.url+'" target="_blank" style="display:flex;align-items:center;gap:4px;padding:4px 8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:11px;color:#2563eb;text-decoration:none;max-width:110px;">📎 <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+esc(a.filename||'Файл')+'</span></a>';
      }
      if(canEdit())h+='<button data-tid="'+t.id+'" data-idx="'+i+'" onclick="taskRemoveAttachment(this.dataset.tid,this.dataset.idx)" style="position:absolute;top:-5px;right:-5px;width:16px;height:16px;border:none;background:#dc2626;color:#fff;border-radius:50%;font-size:9px;cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1;">✕</button>';
      h+='</div>';
    });
    h+='</div>';
  }
  if(canEdit()){
    h+='<label style="display:inline-flex;align-items:center;gap:4px;margin-top:5px;border:1px dashed #cbd5e1;border-radius:5px;padding:2px 8px;font-size:10px;color:#94a3b8;cursor:pointer;">'+
      '📎 + Снимка/файл<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" style="display:none;" data-tid="'+t.id+'" onchange="taskUploadAttachment(this)"></label>';
  }
  return h;
}
function taskUploadAttachment(input){
  var file=input.files[0]; if(!file)return;
  var tid=input.getAttribute('data-tid');
  var t=bulTasks.find(function(x){return String(x.id)===String(tid);});
  if(!t)return;
  var isImg=/\.(jpe?g|png|gif|webp)$/i.test(file.name);
  var ext=(file.name.split('.').pop()||'bin').toLowerCase();
  var fname=tid+'_'+Date.now()+'.'+ext;
  var path='bulletin-tasks/'+fname;
  showBulToast('⏳ Качване...');
  var reader=new FileReader();
  reader.onload=function(e){
    fetch(BUL_SB+'/storage/v1/object/'+BUL_BKT+'/'+path,{
      method:'POST',
      headers:{'Authorization':'Bearer '+BUL_KEY,'Content-Type':file.type||'application/octet-stream','x-upsert':'true'},
      body:e.target.result
    }).then(function(r){return r.ok;}).then(function(ok){
      if(!ok){toast('Грешка при качване','#dc2626');return;}
      var pub=BUL_SB+'/storage/v1/object/public/'+BUL_BKT+'/'+path;
      var atts=normAttachments(t.attachments).slice();
      atts.push({type:isImg?'image':'file',url:pub,filename:file.name});
      fetch(BUL_SB+'/rest/v1/bulletin_tasks?id=eq.'+tid,{
        method:'PATCH',
        headers:{'apikey':BUL_KEY,'Authorization':'Bearer '+BUL_KEY,'Content-Type':'application/json','Prefer':'return=minimal'},
        body:JSON.stringify({attachments:atts})
      }).then(function(res){
        if(!res.ok){
          res.text().then(function(errText){
            console.error('bulletin_tasks PATCH грешка:', errText);
            toast('Грешка при запис: '+errText.slice(0,120),'#dc2626');
          });
          return;
        }
        t.attachments=atts; renderBulletin(); toast('✅ Прикачено!');
      });
    }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');});
  };
  reader.readAsArrayBuffer(file);
}
function taskRemoveAttachment(tid,idx){
  var t=bulTasks.find(function(x){return String(x.id)===String(tid);});
  if(!t)return;
  var atts=normAttachments(t.attachments).slice();
  if(!confirm('Изтрий файла „'+bulAttName(atts[idx])+'“?'))return;
  atts.splice(idx,1);
  sbPatch('bulletin_tasks','id=eq.'+tid,{attachments:atts}).then(function(res){
    if(!res.ok){toast('Грешка','#dc2626');return;}
    t.attachments=atts; renderBulletin(); toast('✓ Премахнато');
  });
}

/* ═══════ ПРЕМЕСТВАНЕ НА ЗАДАЧА МЕЖДУ ТАБОВЕ (drag&drop) ══════ */
var _taskDragId = null;
function taskDragStart(e,el){
  _taskDragId=el.getAttribute('data-tid');
  e.dataTransfer.effectAllowed='move';
  try{e.dataTransfer.setData('text/plain',_taskDragId);}catch(err){}
}
function taskDragEnd(el){_taskDragId=null;}
/* Пренарежда задача нагоре/надолу в рамките на СЪЩИЯ отдел - заменя старото
   drag&drop пренареждане в списъка (нестабилно в реални браузъри), докато
   местенето МЕЖДУ отдели през табовете (taskDragStart/taskTabDrop) остава. */
function taskMoveUp(id){ moveTaskInDept(id,-1); }
function taskMoveDown(id){ moveTaskInDept(id,1); }
function moveTaskInDept(id,dir){
  var task=bulTasks.find(function(t){return String(t.id)===String(id);});
  if(!task)return;
  var dept=task.department;
  if(bulTaskIsForeign(task)){toast('Задачата се подрежда в своята седмица','#d97706');return;}
  /* Същият набор като deptTasksForNav в рендера, включително notice. */
  var deptTasks=bulTasks.filter(function(t){return t.department===dept&&!bulTaskIsForeign(t);});
  var idx=deptTasks.findIndex(function(t){return String(t.id)===String(id);});
  var newIdx=idx+dir;
  if(newIdx<0||newIdx>=deptTasks.length)return; /* вече е на края */
  var tmp=deptTasks[idx]; deptTasks[idx]=deptTasks[newIdx]; deptTasks[newIdx]=tmp;
  var patches=deptTasks.map(function(t,i){
    t.sort_order=i+1;
    return sbPatch('bulletin_tasks','id=eq.'+t.id,{sort_order:i+1});
  });
  bulTasks.sort(function(a,b){ return (a.sort_order||0)-(b.sort_order||0); });
  Promise.all(patches).then(function(){ renderBulletin(); });
}
function taskTabDragOver(e,btn){
  if(!_taskDragId)return;
  e.preventDefault();
  e.dataTransfer.dropEffect='move';
  btn.style.outline='2px dashed #2563eb';
  btn.style.outlineOffset='-2px';
}
function taskTabDragLeave(btn){btn.style.outline='';}
function taskTabDrop(e,btn){
  e.preventDefault();
  btn.style.outline='';
  var tid=_taskDragId; _taskDragId=null;
  if(!tid)return;
  var newDept=btn.getAttribute('data-dk');
  var t=bulTasks.find(function(x){return String(x.id)===String(tid);});
  if(!t||t.department===newDept)return;
  if(bulTaskIsForeign(t)){toast('Задачата се премества от своята седмица','#d97706');return;}
  /* Задачата отива най-отдолу в новия отдел. Старият sort_order е от
     подредбата на СТАРИЯ отдел и в новия я хвърля на случайно място. */
  var maxOrder=bulTasks.filter(function(x){return x.department===newDept;}).reduce(function(m,x){return Math.max(m,x.sort_order||0);},0);
  sbPatch('bulletin_tasks','id=eq.'+tid,{department:newDept,sort_order:maxOrder+1}).then(function(res){
    if(!res.ok){toast('Грешка при преместване','#dc2626');return;}
    t.department=newDept; t.sort_order=maxOrder+1; renderBulletin();
    toast('✅ Преместено в '+((DEPTS[newDept]||{}).label||newDept));
  });
}

/* PUBLISH / NEW */
function publishBul(){
  if(!curBul||!confirm('Публикувай бюлетина за всички потребители?'))return;
  sbPatch('bulletins','id=eq.'+curBul.id,{status:'published',published_at:new Date().toISOString(),published_by:currentUser.display_name||currentUser.email}).then(function(r){
    if(!r.ok){toast('Грешка','#dc2626');return;}
    toast('📤 Бюлетинът е публикуван!');
    bulMode='view'; loadBulletin();
  });
}
function newBulletin(){
  sbGet('bulletins','select=week_number,year&order=created_at.desc&limit=20').then(function(rows){
    var existing=Array.isArray(rows)?rows:[];
    function exists(wk,yr){return existing.some(function(b){return b.week_number===wk&&b.year===yr;});}
    var d=new Date(); var wk=weekNum(d); var yr=d.getFullYear();
    var guard=0;
    while(exists(wk,yr)&&guard<12){ d.setDate(d.getDate()+7); wk=weekNum(d); yr=d.getFullYear(); guard++; }
    if(!confirm('Нов бюлетин за Седмица '+wk+' · '+yr+(guard?' (текущата вече има бюлетин - подготвяш предварително)':'')+'?'))return;
    var cal={};DKEYS.forEach(function(k){cal[k]=[];});
    sbPost('bulletins',{week_number:wk,year:yr,title:'Т-Бюлетин С'+wk+' · '+yr,content:{calendar:cal,columns:{trade:[],warehouse:[],admin:[]}},status:'draft'}).then(function(r){
      if(!r.ok){toast('Грешка при създаване','#dc2626');return;}
      toast('✅ Нов бюлетин е създаден — Седмица '+wk+' · '+yr+'!'); bulMode='edit'; bulSelectedId=null; loadBulletin();
    });
  });
}

/* ─── EMAIL MENU ─────────────────────────────────────────── */
function emailMenuHtml(){
  return '<div class="bov" id="em-ov"><div class="bmod" style="width:400px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:14px;">📧 Имейл нотификации</div>'+
    '<div style="display:flex;flex-direction:column;gap:8px;">'+
    '<div style="padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">'+
      '<div style="font-size:13px;font-weight:600;margin-bottom:4px;">📋 Седмичен дайджест</div>'+
      '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">Изпраща задачите за седмицата до всички управители.</div>'+
      '<button onclick="if(bulConfirmUnpublished())sendWeeklyDigest(curBul,bulTasks,function(){closeEmailMenu();loadBulletin();})" style="border:none;background:#2563eb;color:#fff;border-radius:6px;padding:7px 14px;font-size:12px;font-weight:600;cursor:pointer;">📤 Изпрати до всички магазини</button>'+
    '</div>'+
    /* „⚠️ Просрочени задачи" стоеше тук като ВТОРИ бутон за същото — единият
       пращаше само имейл, другият (в push менюто) само push. Едж функцията
       праща по каналите от notification_matrix: контролингът получава и
       двете, останалите имейл. Тоест двата бутона биха правили едно и също,
       затова остана само онзи в „🔔 Нотификации". */
    '<div style="padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">'+
      '<div style="font-size:13px;font-weight:600;margin-bottom:4px;">🔬 Тестов имейл</div>'+
      '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">Изпрати тест до твоя имейл за проверка.</div>'+
      '<div style="display:flex;gap:6px;">'+
      '<input id="test-email-inp" placeholder="твоя@имейл.com" value="'+(currentUser?currentUser.email:'')+'" style="flex:1;font-size:12px;border:1px solid #e2e8f0;border-radius:5px;padding:5px 8px;font-family:inherit;">'+
      '<button onclick="bulSendTest()" style="border:none;background:#16a34a;color:#fff;border-radius:5px;padding:5px 12px;font-size:12px;cursor:pointer;">Изпрати</button>'+
      '</div>'+
    '</div>'+
    '</div>'+
    '<button onclick="closeEmailMenu()" style="width:100%;margin-top:12px;border:1px solid #e2e8f0;background:#fff;border-radius:8px;padding:8px;font-size:13px;cursor:pointer;color:#64748b;">Затвори</button>'+
    '</div></div>';
}
function bulSendTest(){var inp=document.getElementById('test-email-inp');if(inp)sendTestEmail(inp.value);}

function pushMenuHtml(){
  return '<div class="bov" id="pm2-ov"><div class="bmod" style="width:420px;">'+
    '<div style="font-size:15px;font-weight:600;margin-bottom:14px;">🔔 Push нотификации</div>'+
    '<div style="display:flex;flex-direction:column;gap:10px;">'+
    '<div style="padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">'+
      '<div style="font-size:13px;font-weight:600;margin-bottom:3px;">📰 Бюлетин публикуван</div>'+
      '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">До всички потребители на портала.</div>'+
      '<button onclick="if(bulConfirmUnpublished()){pushBulletinPublished(curBul.week_number,curBul.year,bulWeekTasks().length);closePushMenu();}" style="border:none;background:#2563eb;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;">📤 Изпрати до всички</button>'+
    '</div>'+
    '<div style="padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">'+
      '<div style="font-size:13px;font-weight:600;margin-bottom:3px;">⚠️ Просрочени задачи</div>'+
      '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">Пуска темата в bulletin-notify — до контролинг, регионални, ЦО и автора на задачата, по каналите от матрицата.</div>'+
      '<button onclick="runNotifyTopic(\'overdue_tasks\',function(){closePushMenu();loadBulletin();});" style="border:none;background:#dc2626;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;">🔔 Изпрати за просрочени</button>'+
    '</div>'+
    '<div style="padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">'+
      '<div style="font-size:13px;font-weight:600;margin-bottom:3px;">📅 Днешни срокове</div>'+
      '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">Задачи, под-задачи и постоянни задачи със срок днес — до всички.</div>'+
      '<button onclick="sendDailyDeadlinesNotification();closePushMenu();" style="border:none;background:#7c3aed;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;">🔔 Изпрати нотификация</button>'+
    '</div>'+
    '<div style="padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">'+
      '<div style="font-size:13px;font-weight:600;margin-bottom:3px;">🔬 Тест</div>'+
      '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">Изпрати тестова нотификация до себе си.</div>'+
      '<button onclick="bulPushTest()" style="border:none;background:#16a34a;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;">🔔 Тест</button>'+
    '</div>'+
    '</div>'+
    '<button onclick="closePushMenu()" style="width:100%;margin-top:12px;border:1px solid #e2e8f0;background:#fff;border-radius:8px;padding:8px;font-size:13px;cursor:pointer;color:#64748b;">Затвори</button>'+
    '</div></div>';
}
function bulPushTest(){
  closePushMenu();
  showBulToast('⏳ Изпращане...');
  pushToAll('🔔 Тест ТеМАХ Портал','Push нотификациите работят!').then(function(r){
    console.log('Push test result:', JSON.stringify(r));
    var ok = r.ok && r.data && !r.data.errors;
    var msg = ok
      ? '✅ Изпратена! Провери браузъра.'
      : '❌ Грешка: ' + ((r.data&&(r.data.message||r.data.error||(r.data.errors&&r.data.errors[0])))||r.status);
    showBulToast(msg);
    toast(msg, ok ? '#16a34a' : '#dc2626');
    if(!ok) alert('Push грешка: ' + JSON.stringify(r.data));
  }).catch(function(err){
    console.error('Push catch:', err);
    showBulToast('❌ ' + err.message);
    alert('Push грешка: ' + err.message);
  });
}
function openPushMenu(){document.getElementById('pm2-ov').classList.add('open');}
function closePushMenu(){document.getElementById('pm2-ov').classList.remove('open');}

/* Събира заглавията на всички задачи/под-задачи/постоянни задачи със срок ДНЕС.
   cb(items) се вика винаги (items може да е празен масив). */
function collectTodayDeadlineItems(cb){
  var todayStr = today();
  /* notice няма срок за спазване — push за нея е известие за нищо. */
  var mainTasks = bulTasks.filter(function(t){ return !taskIsNotice(t) && taskIsDueOnDate(t, todayStr); });
  /* Валидните за ДНЕШНАТА седмица, не за показания бюлетин (recurringTasks) —
     админ, отворил стар бюлетин, не бива да праща известие за чужд набор. */
  var recTasks = recurringTasksForWeek(recurringAll, recurringPeriods, recurringMondayOf(new Date()), recurringVersions)
    .filter(function(t){ return !taskIsNotice(t) && recurringIsDueToday(t); });
  /* Изключванията за ДНЕШНАТА седмица, не за показания бюлетин (bulSkips) —
     админ може да гледа друга седмица, а известието е за днес. Махат се
     само ГЛОБАЛНИТЕ: известието отива до всички, тоест „не за Кърджали"
     няма как да се изрази в него. */
  Promise.all([
    sbGet('task_subtasks','due_date=eq.'+todayStr),
    loadRecurringSkips(recurringSkipWeekOf(new Date()))
  ]).then(function(res){
    var subs = res[0], todaySkips = Array.isArray(res[1]) ? res[1] : [];
    recTasks = recTasks.filter(function(t){ return !recurringIsSkipped(t.id, null, todaySkips); });
    var subTasks = Array.isArray(subs) ? subs : [];
    /* Всеки елемент носи отдел + час (ако има), вместо голо заглавие -
       за да можем да групираме по отдел и подредим по спешност/час,
       вместо всичко да се лее в едно изречение, разделено със запетаи. */
    var items = [];
    mainTasks.forEach(function(t){ items.push({title:t.title,time:null,department:t.department||null}); });
    subTasks.forEach(function(s){
      var parent=bulTasks.find(function(t){return t.id===s.task_id;});
      items.push({title:s.title,time:null,department:parent?parent.department:null});
    });
    recTasks.forEach(function(t){ items.push({title:t.title,time:t.due_time||null,department:t.department||null}); });
    cb(items);
  }).catch(function(){ cb([]); });
}
/* Групира по отдел (📦 Склад/Приемане, 🛒 Търговска, ⚙️ Администрация), сортира
   по час в рамките на отдела (със зададен час - най-напред, по-ранните преди),
   и разделя редовете с нов ред вместо запетая - много по-лесно за бърз прочит
   в push нотификация, отколкото едно дълго изречение с всичко накуп. */
function formatDeadlinesMessage(items){
  var groups={};
  var order=[]; /* пазим реда на първа поява на отдела */
  items.forEach(function(it){
    var key=it.department||'other';
    if(!groups[key]){groups[key]=[];order.push(key);}
    groups[key].push(it);
  });
  var lines=order.map(function(key){
    var group=groups[key].slice().sort(function(a,b){
      if(a.time&&b.time)return a.time.localeCompare(b.time);
      if(a.time)return -1;
      if(b.time)return 1;
      return 0;
    });
    var info=DEPTS[key];
    var label=info?(info.icon+' '+info.label):'📋 Общи';
    var groupText=group.map(function(it){return it.title+(it.time?' ('+it.time+')':'');}).join(', ');
    return label+': '+groupText;
  });
  return lines.join('\n');
}
function sendDailyDeadlinesNotification(){
  /* Задачите идват от показания бюлетин (bulTasks) — при чернова пита. */
  if(!bulConfirmUnpublished())return;
  collectTodayDeadlineItems(function(items){
    if(!items.length){ showBulToast('Няма задачи със срок днес.'); return; }
    var title = '📅 '+items.length+' срок'+(items.length===1?'':'а')+' днес';
    var msg = formatDeadlinesMessage(items);
    showBulToast('⏳ Изпращане...');
    pushToAll(title,msg).then(function(res){
      if(res && res.ok) showBulToast('🔔 Изпратена!');
      else showBulToast('❌ Грешка при изпращане');
    });
  });
}

/* Тук стоеше sendPushOverdueNow() — клиентското копие на „кой е просрочен":
   зареждаше обектите, сравняваше последната дата от прозореца с днес,
   пресичаше target_stores и подаваше резултата на pushOverdue(). Цялата тази
   логика живее в едж функцията bulletin-notify (тема overdue_tasks) от
   26.08.2026. Бутонът вика runNotifyTopic() в push.js. */

function openEmailMenu(){document.getElementById('em-ov').classList.add('open');}
function closeEmailMenu(){document.getElementById('em-ov').classList.remove('open');}

function renderBulEmpty(){
  var wrap=document.getElementById('mod-bulletin'); if(!wrap)return;
  wrap.innerHTML='<div style="text-align:center;padding:60px;"><div style="font-size:50px;margin-bottom:14px;">📰</div><div style="font-size:18px;font-weight:600;margin-bottom:8px;">Няма бюлетин за тази седмица</div>'+(canEdit()?'<button onclick="newBulletin()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:10px 24px;font-size:14px;font-weight:600;cursor:pointer;">+ Създай бюлетин</button>':'<div style="color:#94a3b8;">Бюлетинът ще бъде публикуван скоро.</div>')+'</div>';
}

/* ════════ PRINT ════════════════════════════════════════════ */
var _printOrientation='portrait';
function printSetOrientation(o){
  _printOrientation=o;
  var pBtn=document.getElementById('po-portrait'), lBtn=document.getElementById('po-landscape');
  if(pBtn)pBtn.style.cssText=o==='portrait'?'border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:6px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer;flex:1;':'border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:6px;padding:6px 10px;font-size:12px;cursor:pointer;flex:1;';
  if(lBtn)lBtn.style.cssText=o==='landscape'?'border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:6px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer;flex:1;':'border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:6px;padding:6px 10px;font-size:12px;cursor:pointer;flex:1;';
}
function printMenuHtml(){
  return '<div class="bov" id="pm-ov"><div class="bmod" style="width:380px;"><div style="font-size:15px;font-weight:600;margin-bottom:14px;">🖨 Избери какво да принтираш</div>' +
    '<div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;margin-bottom:6px;">Ориентация на страницата</div>' +
    '<div style="display:flex;gap:6px;margin-bottom:14px;">' +
    '<button id="po-portrait" onclick="printSetOrientation(\'portrait\')" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:6px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer;flex:1;">📄 Портрет</button>' +
    '<button id="po-landscape" onclick="printSetOrientation(\'landscape\')" style="border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:6px;padding:6px 10px;font-size:12px;cursor:pointer;flex:1;">📃 Пейзаж</button>' +
    '</div>' +
    '<div style="display:flex;flex-direction:column;gap:8px;">' +
    '<button data-what="all" onclick="bulPrint(this)" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:10px 14px;font-size:13px;cursor:pointer;text-align:left;">📄 Целия бюлетин</button>' +
    '<button data-what="cal" onclick="bulPrint(this)" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:10px 14px;font-size:13px;cursor:pointer;text-align:left;">📅 Само Календар + Важно</button>' +
    '<button data-what="trade" onclick="bulPrint(this)" style="border:1px solid #bbf7d0;background:#f0fdf4;border-radius:8px;padding:10px 14px;font-size:13px;cursor:pointer;text-align:left;color:#166534;">🛒 Само Търговска</button>' +
    '<button data-what="warehouse" onclick="bulPrint(this)" style="border:1px solid #bfdbfe;background:#eff6ff;border-radius:8px;padding:10px 14px;font-size:13px;cursor:pointer;text-align:left;color:#1e40af;">📦 Само Склад/Приемане</button>' +
    '<button data-what="admin" onclick="bulPrint(this)" style="border:1px solid #ddd6fe;background:#f5f3ff;border-radius:8px;padding:10px 14px;font-size:13px;cursor:pointer;text-align:left;color:#4c1d95;">⚙️ Само Администрация</button>' +
    '</div><button onclick="closePrintMenu()" style="width:100%;margin-top:12px;border:1px solid #e2e8f0;background:#fff;border-radius:8px;padding:8px;font-size:13px;cursor:pointer;color:#64748b;">Откажи</button></div></div>';
}
function openPrintMenu(){_printOrientation='portrait';document.getElementById('pm-ov').classList.add('open');}
function closePrintMenu(){document.getElementById('pm-ov').classList.remove('open');}
function bulPrint(btn){closePrintMenu();printSection(btn.getAttribute('data-what'));}

function printSection(what){
  var c=curBul.content; var wk=curBul.week_number; var yr=curBul.year;
  var days=weekDays(wk,yr); var isDraft=curBul.status==='draft';
  var imp2=[];
  DCOLS.forEach(function(k){(c.columns[k]||[]).forEach(function(b){if(b.type==='important')imp2.push(b);});});

  var PRINT_CSS = '@page{size:A4 '+(_printOrientation==='landscape'?'landscape':'portrait')+';margin:14mm;}' +
    '*{box-sizing:border-box;margin:0;padding:0;}' +
    'body{font-family:Arial,sans-serif;font-size:14pt;color:#111;background:#fff;line-height:1.55;}' +
    'h1{font-size:20pt;font-weight:700;margin-bottom:3mm;}' +
    'h2{font-size:16pt;font-weight:700;color:#0f172a;border-bottom:2pt solid #e2e8f0;padding-bottom:2mm;margin:5mm 0 3mm;}' +
    'h3{font-size:14pt;font-weight:700;margin:4mm 0 2mm;}' +
    '.hdr{background:#0f172a;color:#fff;padding:8mm 10mm;border-radius:3mm;margin-bottom:5mm;display:flex;justify-content:space-between;align-items:center;}' +
    '.hdr-title{font-size:19pt;font-weight:700;}' +
    '.hdr-sub{font-size:12pt;color:#94a3b8;margin-top:1mm;}' +
    '.draft-badge{background:#f59e0b;color:#78350f;font-size:11pt;font-weight:700;padding:2mm 4mm;border-radius:20mm;}' +
    '.week-badge{background:#1e293b;color:#94a3b8;font-family:monospace;font-size:12pt;padding:2mm 5mm;border-radius:20mm;}' +
    /* Important section */
    '.imp-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:3mm;margin-bottom:5mm;}' +
    '.imp-card{border-radius:2mm;padding:4mm 5mm;}' +
    '.imp-ok{background:#f0fdf4;border-left:3pt solid #16a34a;}' +
    '.imp-warn{background:#fffbeb;border-left:3pt solid #f59e0b;}' +
    '.imp-urgent{background:#fff1f2;border-left:3pt solid #dc2626;}' +
    '.imp-info{background:#eff6ff;border-left:3pt solid #2563eb;}' +
    '.imp-title{font-size:14pt;font-weight:700;margin-bottom:1mm;}' +
    '.imp-sub{font-size:12pt;opacity:.8;}' +
    /* Calendar */
    '.cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:3mm;margin-bottom:5mm;}' +
    '.cal-day{border:1pt solid #e2e8f0;border-radius:2mm;padding:3mm 4mm;min-height:35mm;}' +
    '.cal-day-name{font-size:9.5pt;font-weight:700;text-transform:uppercase;color:#94a3b8;margin-bottom:1mm;}' +
    '.cal-date{font-family:monospace;font-size:19pt;font-weight:700;color:#0f172a;margin-bottom:2mm;}' +
    '.cal-entry{display:flex;gap:2mm;padding:1mm 0;border-bottom:1pt dashed #f1f5f9;align-items:flex-start;font-size:12.5pt;}' +
    '.cal-dot{width:5pt;height:5pt;border-radius:50%;flex-shrink:0;margin-top:2.5pt;}' +
    '.cal-empty{font-size:12pt;color:#cbd5e1;font-style:italic;}' +
    /* Department */
    '.dept-hdr{color:#fff;padding:5mm 7mm;border-radius:2mm 2mm 0 0;font-size:16pt;font-weight:700;}' +
    '.dept-body{border:1pt solid #e2e8f0;border-top:none;border-radius:0 0 2mm 2mm;padding:5mm 7mm;margin-bottom:5mm;}' +
    /* Blocks */
    '.block-text{font-size:14pt;color:#374151;margin-bottom:3mm;line-height:1.6;}' +
    '.block-alert{border-radius:0 2mm 2mm 0;padding:3mm 5mm;margin-bottom:3mm;font-size:14pt;}' +
    '.block-list{margin-bottom:3mm;}' +
    '.block-list li{font-size:14pt;color:#374151;padding:1mm 0;border-bottom:1pt solid #f1f5f9;}' +
    '.block-img{margin-bottom:3mm;}' +
    '.block-img img{border-radius:2mm;display:block;}' +
    '.block-img-cap{font-size:11pt;color:#64748b;font-style:italic;margin-top:1mm;}' +
    /* Tasks */
    '.tasks-hdr{font-size:10.5pt;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#64748b;border-bottom:1.5pt solid #e2e8f0;padding-bottom:2mm;margin:4mm 0 2mm;}' +
    '.task-row{display:flex;gap:3mm;padding:2.5mm 0;border-bottom:1pt solid #f1f5f9;align-items:flex-start;}' +
    '.task-cb{width:15pt;height:15pt;border:1.5pt solid #e2e8f0;border-radius:2pt;flex-shrink:0;margin-top:1pt;}' +
    '.task-title{font-size:14pt;font-weight:600;margin-bottom:0.5mm;}' +
    '.task-desc{font-size:12pt;color:#64748b;overflow-wrap:break-word;}' +
    '.task-due{font-size:11pt;color:#94a3b8;margin-top:0.5mm;}' +
    '.task-attachments{display:flex;flex-wrap:wrap;gap:3mm;margin-top:2mm;}' +
    '.task-att-img{object-fit:contain;border-radius:2mm;border:1pt solid #e2e8f0;background:#f8fafc;}' +
    '.task-att-file{display:inline-block;padding:2mm 4mm;border:1pt solid #e2e8f0;border-radius:2mm;font-size:11pt;color:#64748b;}' +
    '.dept-badge{display:inline-block;padding:1mm 3mm;border-radius:20mm;font-size:11pt;font-weight:600;margin-bottom:2mm;}' +
    '.badge-trade{background:#f0fdf4;color:#14532d;}' +
    '.badge-wh{background:#eff6ff;color:#1e40af;}' +
    '.badge-admin{background:#f5f3ff;color:#4c1d95;}' +
    '@media print{button{display:none!important;}}';

  /* Прикачени снимки към задача в печатния изглед - на екрана са малки (52px,
     за компактност в списъка), но при печат трябва да се виждат ясно на
     хартия, затова са значително по-големи тук. Файлове (не снимки) се
     показват само като текстов етикет - хартията не може да се "кликне". */
  function pTaskAttachments(t){
    var atts=normAttachments(t.attachments);
    if(!atts.length)return '';
    var mmBySize={33:'45mm',50:'70mm',66:'95mm',100:'140mm'};
    var s='<div class="task-attachments">';
    atts.forEach(function(a){
      if(a.type==='image'){
        var mm=mmBySize[a.width]||mmBySize[100];
        s+='<img src="'+a.url+'" class="task-att-img" style="width:'+mm+';max-height:'+mm+';">';
      }else{
        s+='<span class="task-att-file">📎 '+esc(a.filename||'Файл')+'</span>';
      }
    });
    s+='</div>';
    return s;
  }
  function pBlock(b){
    if(!b||!b.type)return '';
    if(b.type==='text')return '<div class="block-text">'+esc(b.content||'').replace(/\n/g,'<br>')+'</div>';
    if(b.type==='divider')return '<hr style="border:none;border-top:1pt solid #e2e8f0;margin:3mm 0;">';
    if(b.type==='list'){
      var it=(b.content||'').split('\n').filter(Boolean);
      return '<ul class="block-list" style="list-style:none;padding:0;">'+(it.map(function(i){return '<li>› '+esc(i)+'</li>';}).join(''))+'</ul>';
    }
    if(b.type==='alert'){
      var aC={red:'#fff1f2:#dc2626:#991b1b',amb:'#fffbeb:#f59e0b:#92400e',grn:'#f0fdf4:#16a34a:#14532d',blu:'#eff6ff:#2563eb:#1e40af',pur:'#f5f3ff:#8b5cf6:#4c1d95'}[b.color||'blu']||'#eff6ff:#2563eb:#1e40af';
      var aC2=aC.split(':');
      return '<div class="block-alert" style="background:'+aC2[0]+';border-left:3pt solid '+aC2[1]+';color:'+aC2[2]+';">'+(b.label?'<div style="font-size:10pt;font-weight:700;text-transform:uppercase;margin-bottom:1mm;">'+esc(b.label)+'</div>':'')+esc(b.content||'')+'</div>';
    }
    if(b.type==='image'&&b.url){
      var w=b.width||100;
      return '<div class="block-img" style="width:'+w+'%;"><img src="'+b.url+'" style="width:100%;border-radius:2mm;">'+(b.caption?'<div class="block-img-cap">'+esc(b.caption)+'</div>':'')+'</div>';
    }
    if(b.type==='file'&&b.url){
      return '<div style="padding:2mm 4mm;border:1pt solid #e2e8f0;border-radius:2mm;font-size:10.5pt;margin-bottom:2mm;">📎 <b>'+esc(b.filename||'Файл')+'</b></div>';
    }
    return '';
  }

  function pImp(){
    if(!imp2.length)return '';
    var cls={ok:'imp-ok',warn:'imp-warn',urgent:'imp-urgent',info:'imp-info'};
    var cols={ok:'#14532d',warn:'#92400e',urgent:'#991b1b',info:'#1e40af'};
    var s='<h2>⭐ Важно тази седмица</h2><div class="imp-grid">';
    imp2.forEach(function(b){
      var ug=b.urgency||'info';
      s+='<div class="imp-card '+(cls[ug]||'imp-info')+'">';
      s+='<div class="imp-title" style="color:'+(cols[ug]||'#1e40af')+'">'+esc(b.title||'')+'</div>';
      if(b.sub)s+='<div class="imp-sub" style="color:'+(cols[ug]||'#1e40af')+'">'+esc(b.sub)+'</div>';
      s+='</div>';
    });
    s+='</div>';
    return s;
  }

  function pCal(){
    var dotC={trade:'#14532d',warehouse:'#1e40af',admin:'#5b21b6',general:'#64748b'};
    var printStore=currentUser&&currentUser.store_name;
    var s='<h2>📅 Седмичен календар — Седмица '+wk+' · '+yr+'</h2>';
    s+='<div class="cal-grid">';
    DKEYS.forEach(function(key,i){
      var ds=toLocalISO(days[i]);
      /* Същият подбор като на екрана (bulDayItems), с двете разлики на
         хартията изрично: без „Само за информация" и БЕЗ филтър по обект за
         постоянните — второто е заварено поведение на pCal, запазено дословно.
         spanDays е ВКЛЮЧЕН от 01.10.2026: хартията е чеклистът, по който
         обектът работи през седмицата, тоест задача, която виси десет дни,
         трябва да е на него всеки ден. Без това екранът и листът казваха
         различно за една и съща задача. */
      var pIt=bulDayItems(ds, printStore, {includeNotice:false, scopeRecurring:false, spanDays:true});
      var dt=pIt.regular;
      var rdt=pIt.recurring;
      var mn=c.calendar[key]||[];
      s+='<div class="cal-day">';
      s+='<div class="cal-day-name">'+DNAMES[i]+'</div>';
      s+='<div class="cal-date">'+fmtD(days[i])+'</div>';
      dt.forEach(function(t){
        var dc=dotC[t.department]||'#64748b';
        /* Срокът на многоседмичната се изписва и на хартия: иначе един и същ
           ред в десет последователни дни чете като десет отделни задачи, а не
           като една, която виси до тази дата. На екрана това е значката
           bulSpanBadgeRowHtml(); тук е само текст, защото печатът няма цветове
           за значки. */
        var spanDue=taskSpansWeeks(t)?taskSpanDue(t):null;
        /* Същото разграничение като на екрана: ден ПРЕДИ „в сила от" казва нея,
           не срока — иначе листът за 28.09 твърди, че задачата важи от
           понеделник. От датата нататък — срока, както досега. */
        var spanFrom=(spanDue&&t.starts_on&&ds<taskSpanStart(t))?taskSpanStart(t):null;
        /* Прозорецът — по същата причина като срока на многоседмичната: един и
           същ ред в три дни иначе чете като три задачи. Тук пише и срока, и
           най-ранния разрешен ден, защото точно те са цялото правило. */
        var winDates=(!spanDue&&taskIsWindow(t))?taskWindowDates(t):null;
        s+='<div class="cal-entry"><span class="cal-dot" style="background:'+dc+'"></span><span style="font-weight:600;">'+esc(t.title||'')+'</span>'+
           (spanFrom?'<span style="font-weight:400;"> (в сила от '+bulDM(spanFrom)+')</span>'
                    :(spanDue?'<span style="font-weight:400;"> (срок '+bulDM(spanDue)+')</span>'
                    :(winDates?'<span style="font-weight:400;"> (срок '+bulDM(winDates[winDates.length-1])+', може от '+bulDM(winDates[0])+')</span>':'')))+'</div>';
      });
      rdt.forEach(function(t){
        var dc=dotC[t.department]||'#64748b';
        /* Изключената остава на хартията (както на екрана), но сива и с
           етикет — печатът е чеклист, по който обектът работи. */
        var pSkip=recurringIsSkipped(t.id,bulSkipViewStore(),bulSkips);
        s+='<div class="cal-entry"><span class="cal-dot" style="background:'+dc+'"></span><span style="font-weight:600;'+(pSkip?'color:#94a3b8;':'')+'">🔁 '+esc(t.title||'')+(pSkip?' <span class="p-skip" style="font-weight:400;font-size:10pt;">(⏸ не се изисква)</span>':'')+'</span></div>';
      });
      mn.forEach(function(e){
        var dc=dotC[e.dept]||'#64748b';
        s+='<div class="cal-entry"><span class="cal-dot" style="background:'+dc+'"></span><span>'+esc(e.title||'')+'</span></div>';
        s+=calEventDescPrintHtml(e);
      });
      /* Пренесените за този ден — печатът е чеклистът, по който обектът
         работи, и точно този ден е новият ѝ срок. Слетите не се дублират. */
      var pCar=pIt.carried.filter(function(r){ return !bulCarriedHidden(r); });
      pCar.forEach(function(r){
        var dc=dotC[r.t.department]||'#64748b';
        s+='<div class="cal-entry"><span class="cal-dot" style="background:'+dc+'"></span><span style="font-weight:600;">⏱ '+esc(r.t.title||'')+' <span style="font-weight:400;font-size:10pt;color:#7c3aed;">(пренесена от '+bulDM(r.from)+(bulSeesAll()?' · '+esc(r.comp.store_name||''):'')+')</span></span></div>';
      });
      if(!dt.length&&!rdt.length&&!mn.length&&!pCar.length)s+='<div class="cal-empty">Свободен</div>';
      s+='</div>';
    });
    s+='</div>';
    return s;
  }

  function pDept(dk){
    var dept=DEPTS[dk];
    var hdrC={trade:'#166534',warehouse:'#1e40af',admin:'#5b21b6'}[dk]||'#1e293b';
    var blocks=(c.columns[dk]||[]).filter(function(b){return b.type!=='task'&&b.type!=='important';});
    var printStore=currentUser&&currentUser.store_name;
    /* Печатаме само задачите, видими за печатащия - същия target_stores
       филтър като навсякъде другаде (офисът вижда всичко). */
    var dt=bulTasks.filter(function(t){
      if(t.department!==dk||taskIsNotice(t))return false;
      if(!bulTaskInForce(t))return false;
      return bulSeesAll()||!t.target_stores||!t.target_stores.length||(printStore&&t.target_stores.indexOf(printStore)>=0);
    });
    var bdg={trade:'badge-trade',warehouse:'badge-wh',admin:'badge-admin'}[dk]||'badge-admin';
    var s='<div class="dept-hdr" style="background:'+hdrC+';">'+dept.icon+' '+dept.label+'</div>';
    s+='<div class="dept-body">';
    blocks.forEach(function(b){s+=pBlock(b);});
    if(dt.length){
      s+='<div class="tasks-hdr">✅ Задачи за изпълнение тази седмица</div>';
      dt.forEach(function(t){
        var isMulti=taskIsMultiDay(t);
        /* Прозорецът на хартията е ЕДНО квадратче: задачата се отмята веднъж.
           taskIsMultiDay() вече я изключва, тоест редът минава по единичния
           път; тук остава само откъде идва отметката — от набора дати, не от
           един ден. */
        var isWin=taskIsWindow(t);
        var winComp=isWin?taskWindowComp(t,printStore):null;
        var singleDate=isMulti?null:(isWin?taskWindowDeadline(t):(taskDueDates(t)[0]||null));
        /* Статус СПРЯМО КОНКРЕТНИЯ печатащ магазин и КОНКРЕТНИЯ ден (за
           многодневна задача status е неопределен без ден - показваме
           обобщение вместо чекмарк). status==='done' изрично - отложена
           задача не бива да излиза с ✓. */
        var comp=winComp||((!isMulti&&printStore)?bulComps.find(function(cc){return cc.task_id===t.id&&cc.store_name===printStore&&cc.status==='done'&&(cc.completion_date||null)===singleDate;}):null);
        var postponedComp=(!isMulti&&printStore)?bulPostponedCompOf('regular',t.id,printStore,singleDate):null;
        var isDone=!!comp;
        s+='<div class="task-row">';
        if(isMulti){
          s+='<div class="task-cb" style="display:flex;align-items:center;justify-content:center;font-size:9pt;">📅</div>';
        } else {
          s+='<div class="task-cb" style="'+(isDone?'background:#16a34a;border-color:#16a34a;':'')+'">'+
            (isDone?'<div style="color:#fff;font-size:9pt;text-align:center;line-height:13pt;">✓</div>':'')+'</div>';
        }
        s+='<div style="flex:1;">';
        s+='<div class="task-title">'+esc(t.title||'')+' '+taskTypeBadgeHtml(t.task_type)+(postponedComp?'<span style="font-size:8pt;font-weight:700;padding:1pt 5pt;border-radius:8pt;background:#fff7ed;color:#b45309;border:0.5pt solid #fed7aa;">⏱ Отложена'+(postponedComp.postponed_to?' → '+bulDM(postponedComp.postponed_to):'')+'</span>':'')+'</div>';
        s+=bulRevHtml(t,{print:true});
        if(t.description)s+='<div class="task-desc">'+linkify(linkifyPlain(t.description))+'</div>';
        if(isMulti)s+='<div class="task-due">📅 Дни: '+taskDueLabel(t)+' (виж бройки по дни в календара по-горе)</div>';
        /* Прозорец: срокът е последният ден, а предходните са разрешени —
           затова на хартията стои и „може от", иначе обектът чете един ден и
           пропуска, че може по-рано. */
        else if(isWin)s+='<div class="task-due">📅 Срок: '+new Date(singleDate+'T00:00:00').toLocaleDateString('bg-BG')+' · ⏳ може от '+bulDM(taskWindowDates(t)[0])+' (една отметка)'+(isDone&&comp?' &nbsp; ✅ '+bulDM(comp.completion_date)+' '+esc(bulCompletedByLabel(comp.completed_by)):'')+'</div>';
        /* Многоседмичната е в списъка и на хартията — обектът работи по нея
           тази седмица — но редът за срока казва в коя седмица се брои.
           Печатният календар по-горе я няма: в тази седмица тя няма ден. */
        else if(singleDate)s+='<div class="task-due">📅 Срок: '+new Date(singleDate+'T00:00:00').toLocaleDateString('bg-BG')+(bulSpanPending(t)?' · брои се в '+bulSpanDueWeekLabel(t):'')+(isDone&&comp?' &nbsp; ✅ '+esc(bulCompletedByLabel(comp.completed_by)):'')+'</div>';
        if(comp&&(comp.comment||(comp.photos&&comp.photos.length)))s+=renderCompletionExtras(comp);
        if(postponedComp&&postponedComp.comment)s+='<div class="task-desc" style="color:#b45309;">⏱ '+esc(postponedComp.comment)+'</div>';
        s+=pTaskAttachments(t);
        s+='</div></div>';
      });
    }
    /* Пренесените от ДРУГ бюлетин — на хартията са част от седмицата, иначе
       обектът работи по чеклист, в който ги няма. */
    var pcar=bulSeesAll()?[]:bulCarriedExtraRows(dk,printStore);
    if(pcar.length){
      s+='<div class="tasks-hdr">⏱ Пренесени за тази седмица</div>';
      pcar.forEach(function(r){
        var rDone=r.comp.status==='done';
        s+='<div class="task-row">';
        s+='<div class="task-cb" style="'+(rDone?'background:#16a34a;border-color:#16a34a;':'')+'">'+(rDone?'<div style="color:#fff;font-size:9pt;text-align:center;line-height:13pt;">✓</div>':'')+'</div>';
        s+='<div style="flex:1;"><div class="task-title">'+esc(r.t.title||'')+'</div>';
        s+='<div class="task-due" style="color:#7c3aed;">⏱ Пренесена от '+fmtDate2(r.from)+' за '+fmtDate2(String(r.comp.postponed_to||'').slice(0,10))+(r.comp.comment?' · '+esc(r.comp.comment):'')+'</div>';
        s+='</div></div>';
      });
    }
    var rdt=recurringTasks.filter(function(t){return t.department===dk&&!taskIsNotice(t);});
    if(rdt.length){
      s+='<div class="tasks-hdr">🔁 Постоянни задачи</div>';
      rdt.forEach(function(t){
        var isMultiRecPrint = recurringIsMultiDay(t);
        var singleRecDatePrint = isMultiRecPrint ? null : (recTaskWeekdays(t).length ? toLocalISO(days[recTaskWeekdays(t)[0]]) : toLocalISO(new Date()));
        var rComp=(!isMultiRecPrint&&printStore)?recurringComps.find(function(cc){return cc.recurring_task_id===t.id&&cc.store_name===printStore&&(cc.completion_date||null)===singleRecDatePrint;}):null;
        var rDone=!!rComp;
        /* Същото правило като на екрана: квадратче за отмятане няма, щом
           задачата не се изисква от печатащия (в глобален печат — от никого).
           Глобалният печат носи и списъка с изключените обекти. */
        var rSkip=recurringIsSkipped(t.id,bulSkipViewStore(),bulSkips);
        var rSkipLbl=recSkipLabel(t.id,bulSkipViewStore());
        s+='<div class="task-row">';
        if(rSkip){
          s+='<div class="task-cb" style="display:flex;align-items:center;justify-content:center;font-size:9pt;border-style:dashed;color:#94a3b8;">⏸</div>';
        } else if(isMultiRecPrint){
          s+='<div class="task-cb" style="display:flex;align-items:center;justify-content:center;font-size:9pt;">📅</div>';
        } else {
          s+='<div class="task-cb" style="'+(rDone?'background:#16a34a;border-color:#16a34a;':'')+'">'+
            (rDone?'<div style="color:#fff;font-size:9pt;text-align:center;line-height:13pt;">✓</div>':'')+'</div>';
        }
        s+='<div style="flex:1;">';
        s+='<div class="task-title"'+(rSkip?' style="color:#94a3b8;"':'')+'>'+esc(t.title||'')+(rSkipLbl?' <span class="p-skip" style="font-size:9pt;font-weight:700;padding:1pt 5pt;border-radius:8pt;background:#f1f5f9;color:#64748b;border:0.5pt solid #cbd5e1;">⏸ '+esc(rSkipLbl)+'</span>':'')+'</div>';
        s+=bulRevHtml(t,{print:true});
        if(t.description)s+='<div class="task-desc">'+linkify(linkifyPlain(t.description))+'</div>';
        var dueLbl=recurringDueLabel(t);
        if(dueLbl)s+='<div class="task-due">🔁 '+esc(dueLbl)+(isMultiRecPrint?' (виж бройки по дни в календара по-горе)':'')+'</div>';
        s+=pTaskAttachments(t);
        s+='</div></div>';
      });
    }
    if(!blocks.length&&!dt.length&&!rdt.length)s+='<div style="color:#94a3b8;text-align:center;padding:5mm;">Няма съдържание.</div>';
    s+='</div>';
    return s;
  }

  var sections='';
  var printTitle='Т-Бюлетин Седмица '+wk+' · '+yr;
  var sectionTitle='';

  if(what==='all'){
    sections=pImp()+pCal()+DCOLS.map(function(dk){return '<div style="margin-bottom:6mm;">'+pDept(dk)+'</div>';}).join('');
    sectionTitle='Пълен';
  } else if(what==='cal'){
    sections=pImp()+pCal();
    sectionTitle='Календар & Важно';
  } else if(DEPTS[what]){
    sections='<div>'+pDept(what)+'</div>';
    sectionTitle=DEPTS[what].label;
  }

  var win=window.open('','_blank','width=900,height=700');
  var fullTitle=printTitle+(sectionTitle?' — '+sectionTitle:'');
  win.document.write('<!DOCTYPE html><html lang="bg"><head><meta charset="UTF-8">'+
    '<title>'+fullTitle+'</title>'+
    '<style>'+PRINT_CSS+'</style></head><body>');
  win.document.write('<div class="hdr">'+
    '<div><div class="hdr-title">'+fullTitle+'</div>'+
    '<div class="hdr-sub">ТеМАХ Вътрешна платформа · '+new Date().toLocaleDateString('bg-BG')+'</div></div>'+
    '<div style="display:flex;gap:4mm;align-items:center;">'+
    '<span class="week-badge">С'+wk+' · '+yr+'</span>'+
    (isDraft?'<span class="draft-badge">✏ Чернова</span>':'')+'</div>'+
  '</div>');
  win.document.write(sections);
  win.document.write('<div style="text-align:center;margin-top:8mm;"><button onclick="window.print()" style="border:none;background:#2563eb;color:#fff;padding:8pt 20pt;border-radius:5mm;font-size:12pt;cursor:pointer;">🖨 Принтирай / Запази PDF</button></div>');
  win.document.write('</body></html>');
  win.document.close();
  setTimeout(function(){win.focus();},300);
}



/* ═══════ ЗАДАЧИ — ПАНЕЛ ═══════════════════════════════ */
function renderTasksPanel() {
  var isAdmin = canEdit();
  var DEPT = DEPTS;

  /* Бюлетин без обикновени задачи (С38/2026) още има постоянни — и панелът на
     обекта, и статистиката на офиса (tasks-stat-wrap) живеят тук. */
  if (!bulTasks.length && !recurringTasks.length) return '';

  var h = '<div style="margin-bottom:20px;">';
  h += '<div style="font-size:15px;font-weight:600;color:#0f172a;margin-bottom:12px;">✅ Задачи за седмицата</div>';

  if (!isAdmin) {
    /* ── ИЗГЛЕД ЗА МАГАЗИНА ── */
    var store = currentUser.store_name;
    var depts = ['trade','warehouse','admin'];

    depts.forEach(function(dk) {
      /* notice се показва САМО в Седмичния календар — иначе би влязло и в
         знаменателя на брояча done/dTasks.length по-долу. */
      var dTasks = bulTasks.filter(function(t){ return t.department===dk && !taskIsNotice(t) && bulTaskInForce(t); });
      /* Същият филтър по target_stores като в основния изглед по-горе —
         тази функция рендира отделен, паралелен "мобилен" панел за същите
         задачи и трябва да остане консистентна с него. */
      dTasks = dTasks.filter(function(t){
        return !t.target_stores || !t.target_stores.length || (store && t.target_stores.indexOf(store)>=0);
      });
      /* Пренесените от друг бюлетин влизат и в БРОЯЧА: тази седмица наистина
         се очакват от обекта. Отложените в рамките на седмицата не се броят
         два пъти — те си имат ред в dTasks и не влизат тук. */
      var cRows = bulCarriedExtraRows(dk, store);
      /* Постоянните се рисуват ПРЕДИ проверката: отдел само с тях (празен
         бюлетин, С38/2026) иначе изчезваше от панела заедно с чекбоксовете. */
      var recHtml = renderRecurringTasks(dk);
      if (!dTasks.length && !cRows.length && !recHtml) return;
      var d = DEPT[dk];
      /* Броячът е за задачите, ДЪЛЖИМИ тази седмица. Многоседмичната със
         срок по-нататък се РИСУВА (обектът трябва да я вижда и да може да я
         отметне по-рано), но не влиза нито в числителя, нито в знаменателя —
         иначе процентът на обекта пада заради работа, която още не се
         изисква. Брои се в седмицата на срока. */
      /* Заявената „не се отнася" излиза от двете страни на дробта — обектът
         вижда 4/4, не 4/5, и точно това е смисълът на фийчъра. */
      var cntTasks = dTasks.filter(function(t){
        return taskCountsInWeek(t, bulWeekISO()) && !bulNaComp('regular', t, store, bulWeekArr());
      });
      var done = cntTasks.filter(function(t){
        return bulComps.some(function(c){return c.task_id===t.id && c.store_name===store && c.status==='done';});
      }).length + cRows.filter(function(r){ return r.comp.status==='done'; }).length;
      var total = cntTasks.length + cRows.length;
      var pct = total ? Math.round(done/total*100) : 0;

      h += '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;margin-bottom:10px;overflow:hidden;">';
      h += '<div style="background:'+d.hdr+';padding:8px 14px;display:flex;justify-content:space-between;align-items:center;">';
      h += '<div style="font-size:13px;font-weight:600;color:#fff;">'+d.icon+' '+d.label+'</div>';
      /* Броячът е за обикновените + пренесените. Отдел само с постоянни няма
         какво да брои тук — без „0/0" и празна лента. */
      if (total) {
        h += '<div style="display:flex;align-items:center;gap:8px;">';
        h += '<div data-dept-count="'+dk+'" style="font-size:11px;color:rgba(255,255,255,.7);">'+done+'/'+total+'</div>';
        h += '<div style="background:rgba(255,255,255,.2);border-radius:20px;width:80px;height:6px;">';
        h += '<div style="background:'+(pct===100?'#4ade80':'#fff')+';width:'+pct+'%;height:6px;border-radius:20px;transition:.3s;"></div>';
        h += '</div></div>';
      }
      h += '</div>';
      h += '<div style="padding:8px 14px;">';

      dTasks.forEach(function(t) {
        var isMulti = taskIsMultiDay(t);
        /* Прозорец — същото, което прави блокът по отдел: един чекбокс, дата
           за отмятане днес (ако е в прозореца) или срока, и отметка, намерена
           по НАБОРА дати. Този панел е паралелният „мобилен" изглед на същите
           задачи и трябва да казва същото, иначе обектът вижда две истини. */
        var isWin = taskIsWindow(t);
        var winComp = isWin ? taskWindowComp(t,store) : null;
        var naComp = bulNaComp('regular', t, store, bulWeekArr());
        var singleDate = isMulti ? null : (isWin ? taskWindowCheckDate(t) : (taskDueDates(t)[0]||null));
        var isDone = !isMulti && (winComp ? true : bulComps.some(function(c){return c.task_id===t.id && c.store_name===store && c.status==='done' && (c.completion_date||null)===singleDate;}));
        var ppComp = isMulti ? null : bulPostponedCompOf('regular',t.id,store,singleDate);
        var isPostponed = !!ppComp;
        var compInfo = !isMulti && (winComp || bulComps.find(function(c){return c.task_id===t.id && c.store_name===store && (c.completion_date||null)===singleDate;}) || null);
        h += '<div style="display:flex;align-items:flex-start;gap:10px;padding:7px 0;border-bottom:1px solid #f1f5f9;">';
        if (naComp) {
          h += bulNaBoxHtml(naComp);
        } else if (isMulti) {
          h += '<div style="width:16px;flex-shrink:0;margin-top:2px;text-align:center;font-size:12px;" title="'+bulMultiIconTitle(t)+'">📅</div>';
        } else if (bulReadOnly()) {
          h += bulReadOnlyCellHtml();
        } else {
          h += '<input type="checkbox" '+(isDone?'checked ':'')+ 'data-tid="'+t.id+'" data-cdate="'+(singleDate||'')+'" data-span="'+bulSpanOf(t)+'" data-linked="'+bulTaskLinkKey(t)+'" onchange="bulCheckboxChanged(this)"'+(winComp?winDoneAttr(winComp,'regular',t):bulLockAttr(singleDate,bulTaskLinkKey(t),bulSpanOf(t)))+' style="margin-top:2px;width:16px;height:16px;cursor:pointer;accent-color:'+d.color+';'+(winComp?winDoneStyle(winComp,'regular',t):bulLockStyle(singleDate,bulTaskLinkKey(t),bulSpanOf(t)))+'">' ;
        }
        h += '<div style="flex:1;">';
        h += '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><div style="font-size:13px;font-weight:500;color:'+(isDone?'#94a3b8':isPostponed?'#b45309':'#0f172a')+';'+(isDone?'text-decoration:line-through;':'')+'">';
        h += esc(t.title||'')+'</div>'+taskTypeBadgeHtml(t.task_type,t.id,'regular',!bulSeesAll()&&!isMulti&&!isDone&&!naComp,singleDate)+bulPostponedBadgeHtml(ppComp)+bulNaBadgeHtml(naComp)+bulSpanBadgeHtml(t)+'</div>';
        h += bulRevHtml(t,{btn:true});
        if (t.description) h += '<div class="bul-desc">'+linkify(t.description)+'</div>';
        h += renderTaskAttachments(t);
        h += bulAllowHtml(t, true);
        h += bulAutoTransitNoteHtml(t, isDone);
        if (isMulti) {
          h += '<div style="font-size:10px;color:#7c3aed;margin-top:2px;">📅 Дни: '+taskDueLabel(t)+' — '+bulMultiHint(t,'')+'</div>';
        } else if (isWin) {
          h += taskWindowDueLineHtml(t, winComp);
        } else if (singleDate) {
          h += bulDueLineHtml(singleDate, isDone ? bulDoneComp(t.id,store,singleDate) : null, ' ⚠️ Просрочено');
        }
        if (isDone && compInfo) {
          h += '<div style="font-size:10px;color:#16a34a;margin-top:2px;">✓ '+esc(bulCompletedByLabel(compInfo.completed_by))+'</div>';
        }
        if (compInfo && (compInfo.comment||(compInfo.photos&&compInfo.photos.length))) h += renderCompletionExtras(compInfo);
        h += renderSubtasks(t.id, dk, 'panel');
        h += '</div>';
        h += '<div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">';
        if (!bulSeesAll() && !isDone) {
          /* Същото като в блока по отдел: заявката важи за цялата задача,
             затова бутонът го има и при многодневна. */
          h += bulNaBtnHtml('regular', t, bulNaDeclareDate(), naComp);
        }
        if (!bulSeesAll() && !isMulti && !isDone && !naComp) {
          if (isPostponed) h += '<button data-task-id="'+t.id+'" data-cdate="'+(singleDate||'')+'" onclick="cancelPostpone(this.dataset.taskId,\'regular\',this.dataset.cdate||null)" style="border:1px solid #ddd6fe;background:#f5f3ff;color:#7c3aed;border-radius:5px;padding:2px 7px;font-size:10px;cursor:pointer;white-space:nowrap;">↩ Отмени</button>';
          else if (!bulAutoLocked(bulTaskLinkKey(t)) && bulRecAllows('regular', t, 'postpone')) h += '<button data-task-id="'+t.id+'" data-cdate="'+(singleDate||'')+'" onclick="openPostponeModal(this.dataset.taskId,\'regular\',this.dataset.cdate||null)" style="border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:5px;padding:2px 7px;font-size:10px;cursor:pointer;white-space:nowrap;">⏱ Отложи</button>';
        }
        if (canEdit()) {
          h += '<button data-task-id="'+t.id+'" onclick="openEditTaskModal(this.dataset.taskId)" style="border:1px solid #bfdbfe;background:#eff6ff;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;color:#2563eb;">✏️</button>';
          h += '<button data-task-id="'+t.id+'" data-etitle="'+esc(t.title)+'" onclick="openNotifyScheduleModal(\'task\',this.dataset.taskId,this.dataset.etitle)" style="border:1px solid #fde68a;background:#fffbeb;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;color:#d97706;">🔔</button>';
          h += '<button data-task-id="'+t.id+'" onclick="bulDelTask(this)" style="border:1px solid #fecaca;background:#fff5f5;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;color:#dc2626;">✕</button>';
        }
        h += '</div>';
        h += '</div>';
      });
      cRows.forEach(function(r){ h += bulCarriedRowHtml(r, d.color); });
      /* Постоянни задачи за отдела */
      h += recHtml;
      h += '</div></div>';
    });

  } else {
    /* ── СТАТИСТИКА ЗА АДМИН ── */
    h += '<div id="tasks-stat-wrap">⏳ Зареждане на статистика...</div>';
    setTimeout(loadTasksStats, 100);
  }

  h += '</div>';
  return h;
}


/* ═══ ЕДНА ОТМЕТКА НА (ЗАДАЧА, ОБЕКТ, ДЕН) ═══════════════════════════════
   Миграция 20260910231103 слага два ЧАСТИЧНИ уникални индекса върху
   task_completions — по (task_id, store_name, completion_date) и по
   (recurring_task_id, store_name, completion_date), и двата само когато
   датата НЕ е NULL.

   Дотук toggleTask()/toggleRecurringTask() избираха PATCH или POST според
   bulComps В ПАМЕТТА. Отворен отдавна таб, друго устройство или втори човек
   на същия обект значи стар bulComps: клиентът не вижда съществуващия ред и
   POST-ва втори. Към 10.09.2026 така се бяха натрупали 34 групи с общо 53
   излишни реда — 19 групи с над ЧАС разлика между двата, 7 от двама
   различни потребители. Тоест не е двойно натискане и не се лекува с
   заключване на бутона.

   Сега: POST, и САМО при 409 (нарушен уникален индекс) → PATCH със същия
   payload. Ред вече има, значи отмятането е успяло — това не е грешка за
   потребителя и не бива да вдига червен toast.

   ЗАЩО POST-пръв, а не PATCH-пръв с fallback към POST:
     · първото отмятане е преобладаващият случай и минава с ЕДНА заявка;
       PATCH-пръв би струвал две при всяко първо натискане, на таблет в
       магазин, по мобилен интернет;
     · sbPatch() не връща брой засегнати редове (само {ok}), тоест
       PATCH-пръв изисква и нов вариант на помощника, който чете
       Content-Range — повече нов код на пътя, по който минава всяка отметка;
     · 409 идва точно и само в положението, което поправяме.

   ЦЕНАТА, записана нарочно: при completion_date = NULL индексите не важат,
   409 няма и този помощник се държи като обикновен POST. Такива са старите
   задачи без срок; техните 16 групи дубликати миграцията също не пипа.
   Затова проверката по bulComps ОСТАВА като първи избор — за NULL датите тя
   е единственото, което ги ограничава, и махането ѝ би било регресия.

   Всяка друга грешка (401, 403, мрежов срив) минава непокътната към
   извикващия и си остава червен toast. */
function tcUpsert(matchQuery, insertBody, patchBody){
  return sbPost('task_completions', insertBody).then(function(r){
    if (r.ok || r.status !== 409) return r;
    /* 409 = редът вече съществува. Дописваме го вместо да се оплакваме. */
    return sbPatch('task_completions', matchQuery, patchBody);
  });
}

/* toggleTask — отбелязване/разотбелязване на задача */
function toggleTask(taskId, checked, extra, completionDate) {
  if(bulReadOnlyBlocked()) return;
  var store = currentUser && currentUser.store_name;
  if (!store) { toast('Грешка: няма магазин','#dc2626'); return; }
  completionDate = completionDate || null; /* null = еднодневна/стара задача, старо поведение */
  if (checked) {
    extra = extra || {};
    /* Съществуващ запис за СЪЩИЯ ден (completion_date) - UPDATE вместо
       INSERT. За многодневна задача всеки ден си има собствен ред, затова
       completion_date участва в проверката, не само task_id+store_name. */
    var existing = bulComps.find(function(c){ return c.task_id===taskId && c.store_name===store && (c.completion_date||null)===completionDate; });
    var completedBy = currentUser.display_name || currentUser.email;
    var basePayload = {
      completed_by: completedBy,
      completed_at: new Date().toISOString(),
      status: 'done',
      comment: extra.comment || null,
      photos: (extra.photos && extra.photos.length) ? extra.photos : null,
      files: (extra.files && extra.files.length) ? extra.files : null,
      completion_date: completionDate
    };
    var matchQuery = 'task_id=eq.'+taskId+'&store_name=eq.'+encodeURIComponent(store)+(completionDate?'&completion_date=eq.'+completionDate:'&completion_date=is.null');
    /* existing идва от bulComps В ПАМЕТТА и може да е остарял — точно оттам
       идваха дубликатите. Затова POST-ът вече не е сляп: tcUpsert() поема
       409 от уникалния индекс и минава в PATCH. */
    var req = existing
      ? sbPatch('task_completions', matchQuery, basePayload)
      : tcUpsert(matchQuery, Object.assign({task_id:taskId, bulletin_id: bulTaskBulletinId(taskId), store_name:store}, basePayload), basePayload);
    req.then(function(r){
      if (!r.ok) { toast('Грешка: '+sbErrMsg(r),'#dc2626'); return; }
      toast('✅ Задачата е отбелязана!');
      bulCarriedAlso('regular', taskId, completionDate, true);
      bulComps = bulComps.filter(function(c){ return !(c.task_id===taskId && c.store_name===store && (c.completion_date||null)===completionDate); });
      bulComps.push(Object.assign({task_id: taskId, store_name: store, completed_by: completedBy, status:'done', completion_date: completionDate}, extra.comment?{comment:extra.comment}:{}, (extra.photos&&extra.photos.length)?{photos:extra.photos}:{}, (extra.files&&extra.files.length)?{files:extra.files}:{}));
      renderBulletin();
    });
  } else {
    var delQuery = 'task_id=eq.'+taskId+'&store_name=eq.'+encodeURIComponent(store)+(completionDate?'&completion_date=eq.'+completionDate:'&completion_date=is.null');
    sbDelete('task_completions', delQuery).then(function(res){
      /* Локалното почистване на bulComps СТАВА САМО при успех — иначе екранът
         показва "неизпълнена", а базата пази отмятането до следващия reload. */
      if(!res.ok){
        console.error('отмяна на изпълнение: НЕ беше изтрито',taskId,store,res.error);
        toast('⚠️ Отмяната НЕ мина: '+sbErrMsg(res),'#dc2626');
        loadBulletin(); return;
      }
      if(res.count===0){ toast('Нямаше какво да се отмени — обновено','#64748b'); loadBulletin(); return; }
      toast('↩ Отбелязана като неизпълнена');
      bulCarriedAlso('regular', taskId, completionDate, false);
      bulComps = bulComps.filter(function(c){return !(c.task_id===taskId && c.store_name===store && (c.completion_date||null)===completionDate);});
      renderBulletin();
    });
  }
}

function bulToggleTask(cb){toggleTask(cb.dataset.tid, cb.checked);}

/* Маршрутизира чекбокса според вида на задачата: 'info' -> директно отбелязване
   (както досега); 'photo'/'comment'/'photo_comment' -> отваря модал, който
   събира изисканото, преди да се запише изпълнението. Разотбелязване (uncheck)
   винаги е директно - не се пита повторно за коментар/снимка. */
function bulCheckboxChanged(cb){
  if(bulReadOnlyBlocked(cb)) return;
  if (cb.dataset.wcdate ? bulWinUntickRejected(cb) : bulLockRejected(cb)) return;
  var taskId = cb.dataset.tid;
  var completionDate = cb.dataset.cdate || null; /* конкретен ден за многодневна задача, ако е зададен */
  /* Отворен прозорец: махането трие ЗАТВАРЯЩИЯ ред (data-wcdate), не днешния. */
  if (!cb.checked) { toggleTask(taskId, false, null, cb.dataset.wcdate || completionDate); return; }
  var t = bulTasks.find(function(x){ return String(x.id)===String(taskId); });
  var tt = TASK_TYPES[(t&&t.task_type)||'info'];
  if (!tt || (!tt.needsPhoto && !tt.needsFile && !tt.needsComment)) { toggleTask(taskId, true, null, completionDate); return; }
  cb.checked = false; /* до потвърждение от модала */
  openTaskCompletionModal(taskId, 'regular', completionDate);
}

function renderCompletionExtras(compInfo){
  var h = '<div style="margin-top:4px;padding:6px 9px;background:#f8fafc;border-radius:6px;border:1px solid #f1f5f9;">';
  if (compInfo.comment) h += '<div style="font-size:11px;color:#475569;">💬 '+esc(compInfo.comment)+'</div>';
  var att = tcAttachListHtml(compInfo, 44);
  if (att) {
    h += '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:'+(compInfo.comment?'5px':'0')+';">'+att+'</div>';
  }
  h += '</div>';
  return h;
}

/* ─── МОДАЛ ЗА ЗАВЪРШВАНЕ (коментар, снимка и/или документ) ─────────── */
var tcPendingPhotos = []; /* качени снимки за текущия отворен модал, преди запис */
var tcPendingFiles  = []; /* качени документи — отделен буфер, отделна колона */
/* carriedOrig != null значи ПРЕНЕСЕН ред: записът отива в ПЪРВОНАЧАЛНИЯ ред
   (completion_date остава първоначалният ден — той е ключът на всички отчети),
   а completionDate е новият ден, по който се заключва отмятането. */
function openTaskCompletionModal(taskId, kind, completionDate, carriedOrig){
  kind = kind || 'regular';
  completionDate = completionDate || null;
  carriedOrig = carriedOrig || null;
  var t = carriedOrig
    ? bulCarriedTaskById(kind, taskId)
    : (kind==='recurring' ? recurringTasks : bulTasks).find(function(x){ return String(x.id)===String(taskId); });
  if (!t) return;
  var tt = TASK_TYPES[t.task_type||'info'];
  /* Трета защита: единственият вход към модала, който не минава през чекбокс,
     е клик върху баджа (taskTypeBadgeClick). Проверката е тук, за да покрие и
     него, и всяко бъдещо извикване отдругаде. */
  /* Беше: ръчна проверка само за 'transit-auto' при еднократните + голата
     дата. Две дупки наведнъж — многоседмичната не можеше да се отметне, а
     ПОСТОЯННА автоматична задача („За връщане", „Разлики") можеше, стигне ли
     се дотук през баджа. bulLockReason покрива и трите случая от регистъра. */
  var lockKey = (kind==='recurring') ? (t.linked_module||'') : bulTaskLinkKey(t);
  var lockReason = bulLockReason(completionDate, lockKey, bulSpanOf(t));
  if (lockReason) { toast(bulLockLabel(lockReason),'#d97706'); return; }
  tcPendingPhotos = [];
  tcPendingFiles = [];
  var existing = document.getElementById('tc-modal-ov');
  if (existing) existing.remove();
  var ov = document.createElement('div');
  ov.className = 'bov open';
  ov.id = 'tc-modal-ov';
  var body = '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">✅ Отбележи като изпълнена</div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:14px;">'+esc(t.title||'')+(completionDate?' — '+new Date(completionDate+'T00:00:00').toLocaleDateString('bg-BG'):'')+'</div>';
  if (tt.needsComment) {
    body += '<label class="fl">Коментар *</label><textarea class="fi" id="tc-comment" rows="3" placeholder="Опиши какво е свършено / защо не е..."></textarea>';
  }
  if (tt.needsPhoto) {
    body += '<label class="fl">Снимка *</label>' +
      '<div id="tc-photos-preview" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;"></div>' +
      '<label style="display:inline-flex;align-items:center;gap:4px;border:1px dashed #cbd5e1;border-radius:5px;padding:5px 10px;font-size:12px;color:#475569;cursor:pointer;">' +
      '📷 + Добави снимка<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.heic,.heif" style="display:none;" onchange="tcUploadPhoto(this)"></label>';
  }
  if (tt.needsFile) {
    body += '<label class="fl">Документ *</label>' +
      '<div id="tc-files-preview" style="display:flex;flex-direction:column;gap:4px;margin-bottom:6px;"></div>' +
      '<label style="display:inline-flex;align-items:center;gap:4px;border:1px dashed #cbd5e1;border-radius:5px;padding:5px 10px;font-size:12px;color:#475569;cursor:pointer;">' +
      '📄 + Добави документ<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx" style="display:none;" onchange="tcUploadFile(this)"></label>';
  }
  /* „🚫 Не се отнася за нас" и ОТТУК: обектът е отворил модала, видял е, че се
     иска снимка, и точно тогава се сеща, че няма какво да снима. Бутонът НЕ
     минава през изискванията на модала — заявката не е изпълнение. Модалът се
     затваря, за да не остане отворен над новия. */
  if (!bulSeesAll() && !carriedOrig && bulRecAllows(kind, t, 'na')) {
    body += '<div style="margin-top:14px;padding-top:12px;border-top:1px dashed #e2e8f0;">' +
      '<button data-task-id="'+taskId+'" data-kind="'+kind+'" data-cdate="'+(completionDate||'')+'" onclick="var e=document.getElementById(&#39;tc-modal-ov&#39;);if(e)e.remove();openNotApplicableModal(this.dataset.taskId,this.dataset.kind,this.dataset.cdate||null);" style="border:1px solid #e2e8f0;background:#f8fafc;color:#64748b;border-radius:7px;padding:6px 12px;font-size:12px;cursor:pointer;">🚫 Не се отнася за нас</button>' +
      '<div style="font-size:10.5px;color:#94a3b8;margin-top:5px;">Обектът няма стелажа/стоката — иска се само причина, без снимка.</div>' +
      '</div>';
  }
  body += '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="var e=document.getElementById(&#39;tc-modal-ov&#39;);if(e)e.remove();" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button data-task-id="'+taskId+'" data-kind="'+kind+'" data-cdate="'+(completionDate||'')+'" data-orig="'+(carriedOrig||'')+'" onclick="submitTaskCompletion(this.dataset.taskId,this.dataset.kind,this.dataset.cdate||null,this.dataset.orig||null)" style="border:none;background:#16a34a;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">✓ Потвърди</button>' +
    '</div>';
  ov.innerHTML = '<div class="bmod" style="width:420px;">'+body+'</div>';
  document.body.appendChild(ov);
}
/* Общото качване. Разширението се проверява ПРЕДИ мрежата — accept не спира
   нищо. buf/prevId/label различават двата вида, останалото е едно и също. */
function tcUpload(input, allowed, what, buf, prevId, renderPrev, okMsg){
  var file = input.files[0]; if (!file) return;
  if (allowed.indexOf(tcExtOf(file.name)) < 0) {
    toast(tcExtReject(file.name, allowed, what), '#dc2626');
    input.value = ''; /* иначе същият файл не може да се избере повторно */
    return;
  }
  var ext = tcExtOf(file.name);
  var fname = 'completion_'+Date.now()+'.'+ext;
  var path = 'task-completions/'+fname;
  showBulToast('⏳ Качване...');
  var reader = new FileReader();
  reader.onload = function(e){
    fetch(BUL_SB+'/storage/v1/object/'+BUL_BKT+'/'+path,{
      method:'POST',
      headers:{'Authorization':'Bearer '+BUL_KEY,'Content-Type':file.type||'application/octet-stream','x-upsert':'true'},
      body:e.target.result
    }).then(function(r){return r.ok;}).then(function(ok){
      if (!ok) { toast('Грешка при качване','#dc2626'); return; }
      buf.push({url:BUL_SB+'/storage/v1/object/public/'+BUL_BKT+'/'+path, filename:file.name});
      var prev = document.getElementById(prevId);
      if (prev) prev.innerHTML = buf.map(renderPrev).join('');
      toast(okMsg);
    }).catch(function(){ toast('Грешка при качване','#dc2626'); });
  };
  reader.readAsArrayBuffer(file);
}
function tcUploadPhoto(input){
  tcUpload(input, TC_PHOTO_EXT, 'снимка', tcPendingPhotos, 'tc-photos-preview',
    function(p){ return '<img src="'+p.url+'" style="width:44px;height:44px;object-fit:cover;border-radius:5px;border:1px solid #e2e8f0;">'; },
    '✅ Снимката е качена');
}
function tcUploadFile(input){
  tcUpload(input, TC_FILE_EXT, 'документ', tcPendingFiles, 'tc-files-preview',
    function(f){ return '<div style="font-size:12px;color:#475569;">📄 '+esc(f.filename)+'</div>'; },
    '✅ Документът е качен');
}
function submitTaskCompletion(taskId, kind, completionDate, carriedOrig){
  kind = kind || 'regular';
  completionDate = completionDate || null;
  carriedOrig = carriedOrig || null;
  var t = carriedOrig
    ? bulCarriedTaskById(kind, taskId)
    : (kind==='recurring' ? recurringTasks : bulTasks).find(function(x){ return String(x.id)===String(taskId); });
  if (!t) return;
  var tt = TASK_TYPES[t.task_type||'info'];
  var comment = tt.needsComment ? (document.getElementById('tc-comment').value||'').trim() : '';
  if (tt.needsComment && !comment) { toast('Въведи коментар','#dc2626'); return; }
  if (tt.needsPhoto && !tcPendingPhotos.length) { toast('Добави поне 1 снимка','#dc2626'); return; }
  if (tt.needsFile && !tcPendingFiles.length) { toast('Добави поне 1 документ','#dc2626'); return; }
  var el = document.getElementById('tc-modal-ov');
  if (el) el.remove();
  var extra = { comment: comment, photos: tcPendingPhotos.slice(), files: tcPendingFiles.slice() };
  if (carriedOrig) {
    /* Пренесеният ред НЕ се създава наново: дописва се първоначалният, точно
       както прави и отмятането без изискване (bulCarriedPatch). Иначе щеше да
       се появи втори ред за новия ден и отчетите да броят две явявания. */
    bulCarriedPatch(kind, taskId, carriedOrig, true, extra).then(function(r){
      if (r && r.ok) toast('✓ Отметната');
      renderBulletin();
    });
  } else if (kind==='recurring') toggleRecurringTask(taskId, true, extra, completionDate);
  else toggleTask(taskId, true, extra, completionDate);
  tcPendingPhotos = [];
  tcPendingFiles = [];
}

/* ─── ОТЛАГАНЕ НА ЗАДАЧА (изисква коментар, вижда се в седмичния репорт) ───
   kind: 'regular' (по подразбиране) или 'recurring' - работи еднакво и за
   двата вида, за да могат постоянните задачи да се отлагат както обикновените. */
/* completionDate = датата на явяването, за което се отлага - СЪЩАТА, която
   compObj съпоставянето очаква (singleDate за обикновена задача ~840,
   singleRecDate за постоянна ~2764). Без нея редът се записваше с null и
   след 17fdc7d (recurringIsDateScoped() винаги true, значи singleRecDate
   никога не е null) вече не съвпадаше с нищо - значката "⏱ Отложена" не се
   появяваше и бутонът оставаше "Отложи". Същото важи и за обикновена задача
   с дата. Носи се през dataset, точно както data-cdate на чекбокса. */
/* Границите на датата: от УТРЕ (или от деня след първоначалния срок, ако той
   е напред — иначе postponed_to_after_chk в базата връща 400) до неделята на
   следващата седмица. Смятат се тук, за да ги носи и самият <input> — иначе
   браузърът пуска всякаква дата и единствената защита остава проверката в
   базата, тоест червен toast вместо спрян бутон. */
function bulPostponeBounds(completionDate){
  var lo=bulPostponeMin();
  if(completionDate&&completionDate>=lo) lo=bulShiftISO(completionDate,1);
  var hi=bulPostponeMax();
  if(hi<lo) hi=lo;
  return {lo:lo,hi:hi};
}
function openPostponeModal(taskId, kind, completionDate){
  kind = kind || 'regular';
  if (bulReadOnlyBlocked()) return;
  if (bulRecBlocked(kind, taskId, 'postpone')) return;
  var t = (kind==='recurring' ? recurringTasks : bulTasks).find(function(x){ return String(x.id)===String(taskId); });
  if (!t) return;
  var existing = document.getElementById('pp-modal-ov');
  if (existing) existing.remove();
  var bnd = bulPostponeBounds(completionDate||null);
  var ov = document.createElement('div');
  ov.className = 'bov open';
  ov.id = 'pp-modal-ov';
  ov.innerHTML = '<div class="bmod" style="width:400px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">⏱ Отложи задачата</div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:14px;">'+esc(t.title||'')+'</div>' +
    '<label class="fl">За кога? *</label>' +
    '<input type="date" class="fi" id="pp-date" value="'+bnd.lo+'" min="'+bnd.lo+'" max="'+bnd.hi+'">' +
    '<div style="font-size:11px;color:#94a3b8;margin:6px 0 12px;">Задачата ще се появи пак на този ден — в календара и в блока. Най-късно до '+bulDM(bnd.hi)+'.</div>' +
    '<label class="fl">Причина за отлагане *</label>' +
    '<textarea class="fi" id="pp-comment" rows="3" placeholder="Защо не може да се изпълни сега..."></textarea>' +
    '<div style="font-size:11px;color:#94a3b8;margin-top:6px;">Ще се вижда в седмичния репорт до офиса.</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="var e=document.getElementById(&#39;pp-modal-ov&#39;);if(e)e.remove();" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button data-task-id="'+taskId+'" data-kind="'+kind+'" data-cdate="'+(completionDate||'')+'" onclick="submitPostpone(this.dataset.taskId,this.dataset.kind,this.dataset.cdate||null)" style="border:none;background:#d97706;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">⏱ Отложи</button>' +
    '</div></div>';
  document.body.appendChild(ov);
  setTimeout(function(){ var el=document.getElementById('pp-comment'); if(el)el.focus(); }, 80);
}
function submitPostpone(taskId, kind, completionDate){
  kind = kind || 'regular';
  if (bulReadOnlyBlocked()) return;
  if (bulRecBlocked(kind, taskId, 'postpone')) return;
  completionDate = completionDate || null;
  var comment = (document.getElementById('pp-comment').value||'').trim();
  if (!comment) { toast('Въведи причина за отлагането','#dc2626'); return; }
  /* Датата е задължителна и се проверява ТУК, не само от <input min/max>:
     полето се пълни и от клавиатурата, а браузърът не спира стойност извън
     границите при програмен submit. Долната граница пази и от 400-ката на
     postponed_to_after_chk. */
  var dEl = document.getElementById('pp-date');
  var toDate = ((dEl&&dEl.value)||'').slice(0,10);
  var bnd = bulPostponeBounds(completionDate);
  if (!toDate) { toast('Избери за кога се отлага','#dc2626'); return; }
  if (toDate < bnd.lo) { toast('Най-рано '+bulDM(bnd.lo),'#dc2626'); return; }
  if (toDate > bnd.hi) { toast('Най-късно '+bulDM(bnd.hi)+' — за по-далеч се поставя нова задача','#dc2626'); return; }
  var store = currentUser && currentUser.store_name;
  if (!store) { toast('Грешка: няма магазин','#dc2626'); return; }
  var idField = kind==='recurring' ? 'recurring_task_id' : 'task_id';
  var payload = {
    store_name: store,
    completed_by: currentUser.display_name || currentUser.email,
    completed_at: new Date().toISOString(),
    status: 'postponed',
    comment: comment,
    completion_date: completionDate,
    postponed_to: toDate
  };
  payload[idField] = taskId;
  if (kind!=='recurring') payload.bulletin_id = bulTaskBulletinId(taskId);
  /* Тази функция POST-ваше БЕЗУСЛОВНО — без дори да поглежда bulComps.
     Отлагане върху вече отметнат ден създаваше втори ред при всяко
     натискане. Сега 409 води до PATCH: статусът става 'postponed', а
     причината заменя стария коментар — един ред на ден, както навсякъде.
     matchQuery повтаря филтъра на toggleTask()/cancelPostpone(): по id на
     задачата, обект и ден, с is.null клона за старите записи без дата. */
  var ppMatch = idField+'=eq.'+taskId+'&store_name=eq.'+encodeURIComponent(store)+
                (completionDate ? '&completion_date=eq.'+completionDate : '&completion_date=is.null');
  var ppPatch = {
    completed_by: payload.completed_by,
    completed_at: payload.completed_at,
    status: 'postponed',
    comment: comment,
    completion_date: completionDate,
    postponed_to: toDate
  };
  tcUpsert(ppMatch, payload, ppPatch).then(function(r){
    if (!r.ok) { toast('Грешка: '+sbErrMsg(r),'#dc2626'); return; }
    var el = document.getElementById('pp-modal-ov');
    if (el) el.remove();
    toast('⏱ Задачата е отложена');
    /* completion_date и в локалния обект - иначе renderBulletin() веднага
       след това пак не намира съвпадение и значката не се появява до reload */
    var pushObj = { store_name: store, completed_by: currentUser.display_name||currentUser.email, status:'postponed', comment: comment, completion_date: completionDate, postponed_to: toDate };
    pushObj[idField] = taskId;
    if (kind==='recurring') recurringComps.push(pushObj); else bulComps.push(pushObj);
    /* И в списъка на пренесените — иначе новият ден остава празен до следващо
       зареждане, а точно той е смисълът на отлагането. Ако е извън показаната
       седмица, редът просто не се съпоставя с никой ден и не пречи. */
    bulCarried.push(pushObj);
    renderBulletin();
  });
}
/* Маха САМО реда за отлагане. Досега филтърът беше само task+store, тоест
   изтриваше ВСИЧКИ completion-и за задачата в този магазин - включително
   легитимни "done" отмятания за други дни. При многодневна задача с отметнат
   вторник отмяната на отлагане отнасяше и вторника.
   submitPostpone() записва status='postponed' И completion_date на явяването,
   затова филтърът е по двете - точно както toggleTask()/toggleRecurringTask()
   скопират своя INSERT/DELETE. Стар ред отпреди датата има completion_date=
   null и се хваща от completion_date=is.null клона. */
/* ═══ „🚫 НЕ СЕ ОТНАСЯ ЗА НАС" — ЗАЯВЯВАНЕ И ОТМЯНА ═══════════════════════
   Модалът е по образеца на отлагането: една задължителна причина и потвърждение.
   РАЗЛИКАТА е, че снимка/документ/коментар по ВИДА на задачата НЕ се изискват —
   обектът заявява, че работата не важи за него, значи няма какво да снима.
   Затова входът е отделен бутон, не чекбоксът: bulCheckboxChanged() при задача
   без изискване вика toggleTask() направо и модал не се отваря никога. */
function openNotApplicableModal(taskId, kind, completionDate){
  kind = kind || 'regular';
  if (bulReadOnlyBlocked()) return;
  if (bulRecBlocked(kind, taskId, 'na')) return;
  completionDate = completionDate || null;
  var t = (kind==='recurring' ? recurringTasks : bulTasks).find(function(x){ return String(x.id)===String(taskId); });
  if (!t) return;
  /* „Само за информация" няма отмятане — значи няма и какво да не се отнася. */
  if (taskIsNotice(t)) { toast('„Само за информация" не се отмята','#64748b'); return; }
  /* Същото заключване по дата като при отмятането: заявка със задна дата е
     твърдение за минал ден. Автоматичната задача също не се заявява — нейното
     състояние идва от данните, не от твърдение. */
  var lockKey = kind==='recurring' ? (t.linked_module||'') : bulTaskLinkKey(t);
  if (bulAutoLocked(lockKey)) { toast('Тази задача се отмята автоматично от данните','#d97706'); return; }
  /* През bulSpanLockReason, не през голата дата: иначе многоседмичната не
     може и да се ЗАЯВИ като неотнасяща се, със същия подвеждащ toast. */
  var lockReason = bulSpanLockReason(completionDate, bulSpanOf(t));
  if (lockReason) { toast(bulLockLabel(lockReason),'#d97706'); return; }
  var existing = document.getElementById('na-modal-ov');
  if (existing) existing.remove();
  var ov = document.createElement('div');
  ov.className = 'bov open';
  ov.id = 'na-modal-ov';
  ov.innerHTML = '<div class="bmod" style="width:400px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">🚫 Не се отнася за нас</div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:14px;">'+esc(t.title||'')+'</div>' +
    '<div style="font-size:11.5px;color:#475569;background:#f8fafc;border:1px solid #f1f5f9;border-radius:6px;padding:8px 10px;margin-bottom:12px;">'+
    'Задачата няма да се брои нито като изпълнена, нито като пропусната — обектът излиза от броя. Причината се вижда в отчетите до офиса.</div>' +
    '<label class="fl">Причина *</label>' +
    '<textarea class="fi" id="na-comment" rows="3" placeholder="Напр.: обектът няма такъв стелаж / няма тази стока..."></textarea>' +
    '<div style="font-size:11px;color:#94a3b8;margin-top:6px;">Поне 5 знака.</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="var e=document.getElementById(&#39;na-modal-ov&#39;);if(e)e.remove();" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button data-task-id="'+taskId+'" data-kind="'+kind+'" data-cdate="'+(completionDate||'')+'" onclick="submitNotApplicable(this.dataset.taskId,this.dataset.kind,this.dataset.cdate||null)" style="border:none;background:#64748b;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">✓ Потвърди</button>' +
    '</div></div>';
  document.body.appendChild(ov);
  setTimeout(function(){ var el=document.getElementById('na-comment'); if(el)el.focus(); }, 80);
}
function submitNotApplicable(taskId, kind, completionDate){
  kind = kind || 'regular';
  if (bulReadOnlyBlocked()) return;
  if (bulRecBlocked(kind, taskId, 'na')) return;
  completionDate = completionDate || null;
  var el = document.getElementById('na-comment');
  var comment = ((el&&el.value)||'').trim();
  /* Долната граница е ТУК и в базата (task_completions_na_needs_reason_chk):
     формата пази човека от 23514, а CHECK-ът пази данните от друг път на запис. */
  if (comment.length < 5) { toast('Напиши причина — поне 5 знака','#dc2626'); return; }
  var store = currentUser && currentUser.store_name;
  if (!store) { toast('Грешка: няма магазин','#dc2626'); return; }
  var idField = kind==='recurring' ? 'recurring_task_id' : 'task_id';
  var who = currentUser.display_name || currentUser.email;
  var at = new Date().toISOString();
  var payload = {
    store_name: store, completed_by: who, completed_at: at,
    status: 'not_applicable', comment: comment,
    completion_date: completionDate, postponed_to: null
  };
  payload[idField] = taskId;
  if (kind!=='recurring') payload.bulletin_id = bulTaskBulletinId(taskId);
  /* Мястото може да е заето (отложен или отметнат ред за същия ден) — двата
     частични уникални индекса не гледат статус. 409 → PATCH, точно както
     прави submitPostpone(). postponed_to се нулира: заявката не е отлагане. */
  var naMatch = idField+'=eq.'+taskId+'&store_name=eq.'+encodeURIComponent(store)+
                (completionDate ? '&completion_date=eq.'+completionDate : '&completion_date=is.null');
  var naPatch = {
    completed_by: who, completed_at: at, status: 'not_applicable',
    comment: comment, completion_date: completionDate, postponed_to: null
  };
  tcUpsert(naMatch, payload, naPatch).then(function(r){
    if (!r.ok) { toast('Грешка: '+sbErrMsg(r),'#dc2626'); return; }
    var ov = document.getElementById('na-modal-ov');
    if (ov) ov.remove();
    toast('🚫 Отбелязано: не се отнася за обекта');
    /* Локално — иначе етикетът се появява чак след презареждане. Пренесеният
       списък НЕ се пипа: заявката не е отлагане и няма нов ден. */
    var pushObj = { store_name: store, completed_by: who, status:'not_applicable',
                    comment: comment, completion_date: completionDate, postponed_to: null };
    pushObj[idField] = taskId;
    if (kind==='recurring') recurringComps.push(pushObj); else bulComps.push(pushObj);
    renderBulletin();
  });
}
/* Отмяна. Обектът — само докато денят е отворен (bulLockReasonFor, същото
   правило като отметката: при многоседмична това е от starts_on до срока, не
   само денят на срока). Заявка със задна дата не бива да се маха със задна
   дата. Офисът минава през bulNaReturn() и там правилото е друго — той може
   винаги. */
function cancelNotApplicable(taskId, kind, completionDate){
  kind = kind || 'regular';
  completionDate = completionDate || null;
  var store = currentUser && currentUser.store_name;
  if (!store) return;
  var lockReason = bulLockReasonFor(kind, taskId, completionDate);
  if (lockReason) { toast(bulLockLabel(lockReason),'#d97706'); return; }
  bulNaDelete(kind, taskId, store, completionDate, '↩ Заявката е отменена');
}
/* Общото изтриване — ползва се и от обекта, и от офиса („↩ Върни"). Филтърът
   е по status=not_applicable, за да не отнесе отметка или отлагане за същия
   ден (същата засада, която cancelPostpone() вече описва). */
function bulNaDelete(kind, taskId, store, completionDate, okMsg){
  var idField = kind==='recurring' ? 'recurring_task_id' : 'task_id';
  var dateQ = completionDate ? '&completion_date=eq.'+completionDate : '&completion_date=is.null';
  return sbDelete('task_completions', idField+'=eq.'+taskId+'&store_name=eq.'+encodeURIComponent(store)+
                  '&status=eq.not_applicable'+dateQ).then(function(res){
    if(!res.ok){
      console.error('отмяна на „не се отнася": НЕ беше изтрито',taskId,store,res.error);
      toast('⚠️ Отмяната НЕ мина: '+sbErrMsg(res),'#dc2626');
      loadBulletin(); return false;
    }
    if(res.count===0){ toast('Нямаше какво да се отмени — обновено','#64748b'); loadBulletin(); return false; }
    toast(okMsg||'↩ Отменено');
    var keep = function(c){
      return !(String(c[idField])===String(taskId) && c.store_name===store &&
               c.status==='not_applicable' && (c.completion_date||null)===completionDate);
    };
    if (kind==='recurring') recurringComps = recurringComps.filter(keep);
    else bulComps = bulComps.filter(keep);
    renderBulletin();
    return true;
  });
}
/* ОФИСЪТ връща задачата като чакаща за обекта. Потвърждение, защото редът на
   обекта се изтрива заедно с причината, която той е написал. */
function bulNaReturn(kind, taskId, store, completionDate){
  if (!canEdit()) return;
  if (!confirm('Да върна задачата като чакаща за „'+store+'"?\n\nЗаявката „не се отнася" и причината към нея се изтриват.')) return;
  bulNaDelete(kind, taskId, store, completionDate||null, '↩ Върната като чакаща за '+store);
}

function cancelPostpone(taskId, kind, completionDate){
  kind = kind || 'regular';
  completionDate = completionDate || null;
  var store = currentUser && currentUser.store_name;
  if (!store) return;
  var idField = kind==='recurring' ? 'recurring_task_id' : 'task_id';
  var dateQ = completionDate ? '&completion_date=eq.'+completionDate : '&completion_date=is.null';
  sbDelete('task_completions', idField+'=eq.'+taskId+'&store_name=eq.'+encodeURIComponent(store)+'&status=eq.postponed'+dateQ).then(function(res){
    if(!res.ok){
      console.error('отмяна на отлагане: НЕ беше изтрито',taskId,store,res.error);
      toast('⚠️ Отмяната НЕ мина: '+sbErrMsg(res),'#dc2626');
      loadBulletin(); return;
    }
    if(res.count===0){ toast('Нямаше отлагане за отмяна — обновено','#64748b'); loadBulletin(); return; }
    toast('↩ Отлагането е отменено');
    /* String()===String() е само защитно. id-тата в схемата са uuid, значи
       и dataset низът, и стойността от PostgREST са низове и обикновеното
       === работи - по-ранен коментар тук твърдеше, че не работи, което беше
       грешка. Оставено за симетрия с recurringTasks.find() по-долу. */
    if (kind==='recurring') recurringComps = recurringComps.filter(function(c){return !(String(c.recurring_task_id)===String(taskId) && c.store_name===store && c.status==='postponed' && (c.completion_date||null)===completionDate);});
    else bulComps = bulComps.filter(function(c){return !(String(c.task_id)===String(taskId) && c.store_name===store && c.status==='postponed' && (c.completion_date||null)===completionDate);});
    /* И от пренесените — иначе редът остава да виси на новия си ден, макар
       отлагането да е изтрито. */
    var cancelField = kind==='recurring' ? 'recurring_task_id' : 'task_id';
    bulCarried = bulCarried.filter(function(c){return !(String(c[cancelField])===String(taskId) && c.store_name===store && (c.completion_date||null)===completionDate);});
    renderBulletin();
  });
}

/* ─── ОТМЯТАНЕ НА ПРЕНЕСЕНО ЯВЯВАНЕ ──────────────────────────────────────
   Пише в ПЪРВОНАЧАЛНИЯ ред: completion_date остава денят на срока, защото по
   него се съпоставя всичко — решетката на отчета, брояча в календара,
   „Днес". Нов ред за новия ден НЕ се създава: денят не е на задачата и не
   бива да я брои в знаменателя си.
   Разотмятането връща 'postponed' — редът пак си е отложен, не изтрит.
   postponed_to не се пипа в нито едната посока: пренесеното си остава
   пренесено и след отмятане (оттам „✓ със закъснение" мери срещу новия ден). */
/* extra (коментар/снимки/документи) идва САМО от модала при вид, който го
   изисква. Празните полета не се пращат като null: това би изтрило вече
   качено доказателство при повторно отмятане. */
function bulCarriedPatch(kind, taskId, origDate, checked, extra){
  var store = currentUser && currentUser.store_name;
  if (!store) return Promise.resolve({ok:false});
  var idField = kind==='recurring' ? 'recurring_task_id' : 'task_id';
  var match = idField+'=eq.'+taskId+'&store_name=eq.'+encodeURIComponent(store)+
              (origDate ? '&completion_date=eq.'+origDate : '&completion_date=is.null');
  var at = new Date().toISOString();
  var body = checked
    ? { status:'done', completed_by: currentUser.display_name||currentUser.email, completed_at: at }
    : { status:'postponed' };
  if (checked && extra) {
    if (extra.comment) body.comment = extra.comment;
    if (extra.photos && extra.photos.length) body.photos = extra.photos;
    if (extra.files && extra.files.length) body.files = extra.files;
  }
  return sbPatch('task_completions', match, body).then(function(r){
    if (!r.ok) { toast('Грешка при пренесената задача: '+sbErrMsg(r),'#dc2626'); loadBulletin(); return r; }
    /* Един и същи ред стои в ДВА локални списъка (bulComps/recurringComps по
       задача и bulCarried по седмица) и това са различни обекти — заявките са
       различни. Обновяват се и двата, иначе значката на единия край се мени, а
       на другия не. */
    var lists = [kind==='recurring' ? recurringComps : bulComps, bulCarried];
    lists.forEach(function(list){
      list.forEach(function(c){
        if (String(c[idField])===String(taskId) && c.store_name===store && (c.completion_date||null)===origDate){
          c.status = body.status;
          if (checked){
            c.completed_at = at; c.completed_by = body.completed_by;
            if (body.comment) c.comment = body.comment;
            if (body.photos) c.photos = body.photos;
            if (body.files) c.files = body.files;
          }
        }
      });
    });
    return r;
  });
}
/* Чекбоксът на самостоятелен пренесен ред. Заключването минава през същия
   bulLockRejected() — data-cdate е денят, на който редът се показва, тоест
   postponed_to. Отключен е само в самия ден (решение 6). */
function bulCarriedCheckboxChanged(cb){
  if (bulLockRejected(cb)) return;
  var kind = cb.dataset.kind || 'regular';
  var orig = cb.dataset.orig || null;
  /* Вид, който изисква снимка, документ или коментар, минава през модала —
     точно като bulCheckboxChanged / bulRecurringCheckboxChanged. Дотук
     пренесеният ред отиваше право в bulCarriedPatch и се затваряше БЕЗ
     доказателство: реален случай на 27.09.2026 — Монтана, „Излагане на палето
     зона" (photo_comment), status='done' с нула снимки, а коментарът в реда е
     от ОТЛАГАНЕТО и казва точно обратното („утре рано, това ще е първата
     задача"). Засяга и „План за деня", който ползва същия обработчик. */
  if (cb.checked) {
    var t = bulCarriedTaskById(kind, cb.dataset.tid);
    var tt = TASK_TYPES[(t&&t.task_type)||'info'];
    if (tt && (tt.needsPhoto || tt.needsFile || tt.needsComment)) {
      cb.checked = false; /* до потвърждение от модала */
      openTaskCompletionModal(cb.dataset.tid, kind, cb.dataset.cdate || null, orig);
      return;
    }
  }
  bulCarriedPatch(kind, cb.dataset.tid, orig, cb.checked).then(function(){
    toast(cb.checked ? '✓ Отметната' : '↩ Върната като отложена');
    renderBulletin();
  });
}
/* Задачата зад пренесен ред по id. Обикновената може да е от ДРУГ бюлетин
   (bulCarriedTasks), постоянната — вече неважаща за седмицата и затова извън
   recurringTasks (recurringAll). Един помощник, защото и обработчикът, и
   модалът трябва да намерят СЪЩАТА задача. */
function bulCarriedTaskById(kind, taskId){
  var pool = kind==='recurring'
    ? (recurringAll.length ? recurringAll : recurringTasks)
    : bulTasks.concat(bulCarriedTasks);
  return pool.find(function(x){ return String(x.id)===String(taskId); }) || null;
}
/* СЛЯТ ред (решение 5): в този ден задачата има и собствено явяване, и
   пренесено. Рисува се един чекбокс, но явяванията са две и всяко има свой
   ред в базата — затова отмятането на собственото повлича и първоначалния ред
   на пренесеното. Извиква се от toggleTask()/toggleRecurringTask(), а не от
   обработчика на чекбокса: пътят през модала за задача със снимка/файл минава
   покрай обработчика и иначе пренесеният край щеше да остане неотметнат. */
function bulCarriedAlso(kind, taskId, completionDate, checked){
  var store = currentUser && currentUser.store_name;
  if (!store || !completionDate) return;
  var row = bulCarriedInto(kind, taskId, store, completionDate);
  if (!row || !row.merged) return;
  bulCarriedPatch(kind, taskId, row.from, checked);
}

function loadTasksStats() {
  var wrap = document.getElementById('tasks-stat-wrap');
  /* notice няма отмятания и не бива да влиза в нито един знаменател тук —
     филтърът е на входа, а не в трите места, където се брои по-долу. */
  /* Многоседмична задача, чийто срок е в по-късна седмица, НЕ влиза в
     таблицата: тя е „в срок", а знаменател тук значи „очаква се тази
     седмица". Брои се в седмицата на срока, веднъж — виж taskCountsInWeek(). */
  var statWeekISO = bulWeekISO();
  /* „В сила от": задача, която обектите още не виждат, не влиза в таблицата —
     иначе редът им свети червено 0/18 за работа, която не им е показана, а
     изпратеният седмичен отчет за същата седмица дори не я споменава (report.js
     я маха). Два екрана за един офис не бива да дават различни числа. */
  var statTasks = bulTasks.filter(function(t){ return !taskIsNotice(t) && taskCountsInWeek(t, statWeekISO) && taskInForce(t, bulTodayISO()); });
  var statRecurring = recurringTasks.filter(function(t){ return !taskIsNotice(t); });
  /* Излиза само ако няма НИТО обикновени, НИТО постоянни задачи — иначе бюлетин
     без обикновени (С38/2026) не броеше постоянните. Самата обвивка идва от
     renderTasksPanel(), която при празен bulTasks също не бива да излиза. */
  /* Празна таблица се ПОЧИСТВА, не се изоставя: бюлетин, чиито единствени
     обикновени задачи са notice (и без постоянни), иначе оставаше с
     „⏳ Зареждане на статистика..." завинаги. */
  if (!wrap) return;
  if (!statTasks.length && !statRecurring.length) { wrap.innerHTML=''; return; }

  /* Филтърът беше преписан тук с твърдо 'Централен офис' и пропускаше двата
     логистични склада — 20 обекта вместо 18. Един източник за всички бройки
     (виж loadReportableStores() в shared.js), не осмо копие на условието. */
  loadReportableStores().then(function(stores){
    if (!stores.length) { wrap.innerHTML=''; return; }

    /* Датите от бюлетинската седмица, в които всяка постоянна задача е
       дължима - същият принцип като report.js:reportRecurringWeekDates() и
       като седмичния календар по-горе (recurringForDay, ~690): всеки дължим
       ден получава СОБСТВЕН чекбокс, тоест е отделна единица работа и влиза
       като ОТДЕЛЕН елемент в знаменателя, а не 1 на задача. Задача "без
       срок" (без ден И без час) дава 0 дати и не участва никъде - точно
       както report.js я изважда от recurringScheduled в noDueCount.
       Двойката (wk,yr) идва от самия бюлетин, за да няма разминаване между
       ISO седмица и календарна година (капанът около Нова година).
       Смята се ВЕДНЪЖ, не наново за всеки магазин × отдел. */
    var statWk = curBul ? curBul.week_number : weekNum(new Date());
    var statYr = curBul ? curBul.year : new Date().getFullYear();
    var statWeekArr = weekDays(statWk, statYr);
    var statWeekDays = statWeekArr.map(function(d){ return toLocalISO(d); });
    var statRecDates = {}, statRecWindow = {};
    statRecurring.forEach(function(t){
      var out = [];
      /* Прозоречната задача е ЕДНА единица работа за седмицата, не N —
         затова тук се явява веднъж, в деня на срока. Отмятането обаче може
         да е на кой да е ден от прозореца, затова съпоставянето по-долу
         минава през целия прозорец. */
      statWeekDays.forEach(function(iso, idx){ if (recurringReportDueOnWeekday(t, idx)) out.push(iso); });
      if (recurringIsWindow(t)) statRecWindow[t.id] = recurringWindowDatesInWeek(t, weekDays(statWk, statYr));
      statRecDates[t.id] = out;
    });

    var depts = ['trade','warehouse','admin'];
    var h = '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:12px;">';
    h += '<thead><tr style="background:#f8fafc;">';
    h += '<th style="text-align:left;padding:8px 12px;border-bottom:1px solid #e2e8f0;">Магазин</th>';
    depts.forEach(function(dk){
      h += '<th style="text-align:center;padding:8px 12px;border-bottom:1px solid #e2e8f0;">'+DEPTS[dk].icon+' '+DEPTS[dk].label+'</th>';
    });
    h += '<th style="text-align:center;padding:8px 12px;border-bottom:1px solid #e2e8f0;">Общо</th>';
    h += '</tr></thead><tbody>';

    stores.forEach(function(store) {
      var totalDone=0, totalAll=0;
      h += '<tr style="border-bottom:1px solid #f1f5f9;">';
      h += '<td style="padding:7px 12px;font-weight:500;">'+esc(store)+'</td>';
      depts.forEach(function(dk){
        /* Само задачите, за които този магазин е в обхват (target_stores
           празно/null = всички, или изрично включен) - иначе магазин без
           достъп до дадена задача пак се брои в знаменателя ѝ, изкуствено
           занижавайки % му. Същият модел като в today.js/report.js. */
        /* Задача, за която ТОЗИ обект е заявил „не се отнася", изобщо не влиза
           в реда му — нито в числителя, нито в знаменателя. Другите обекти не
           се пипат: филтърът е по обект, точно както при изключването за
           седмицата (recurringIsSkipped) по-долу. */
        var naTasks = 0;
        var dTasks = statTasks.filter(function(t){
          if(t.department!==dk)return false;
          if(!(!t.target_stores||!t.target_stores.length||t.target_stores.indexOf(store)>=0))return false;
          if(bulNaComp('regular',t,store,statWeekArr)){ naTasks++; return false; }
          return true;
        });
        var done = dTasks.filter(function(t){
          return bulComps.some(function(c){return c.task_id===t.id&&c.store_name===store&&c.status==='done';});
        }).length;
        /* Постоянните задачи също влизат в таблицата - иначе отдел, в който
           тази седмица има САМО постоянни задачи (напр. Администрация),
           показва "—" за всички магазини, все едно там няма никаква работа.
           Обхватът по target_stores е същият модел като при обикновените
           по-горе и в notifications.js/report.js. */
        var dRec = statRecurring.filter(function(t){
          if(t.department!==dk)return false;
          /* Изключена за седмицата за ТОЗИ обект (или за всички) — не е
             дължима и не влиза в знаменателя му. Останалите обекти не се
             пипат: филтърът е по обект, не по задача. */
          if(recurringIsSkipped(t.id,store,bulSkips))return false;
          /* Същото и за заявката „не се отнася" — за ТАЗИ седмица. */
          if(bulNaComp('recurring',t,store,statWeekArr)){ naTasks++; return false; }
          return !t.target_stores||!t.target_stores.length||t.target_stores.indexOf(store)>=0;
        });
        var recAll=0, recDone=0;
        dRec.forEach(function(t){
          var winDates = statRecWindow[t.id] || null;
          (statRecDates[t.id]||[]).forEach(function(iso){
            recAll++;
            /* Прозорец: брои се отмятане на КОЙ ДА Е ден от прозореца, не само
               в деня на срока — иначе задача, свършена по-рано, излиза
               неизпълнена. */
            if (recurringComps.some(function(c){
              if(c.recurring_task_id!==t.id||c.store_name!==store||c.status!=='done')return false;
              return winDates ? winDates.indexOf(c.completion_date||'')>=0 : (c.completion_date||null)===iso;
            })) recDone++;
          });
        });
        var doneCnt = done + recDone, allCnt = dTasks.length + recAll;
        totalDone+=doneCnt; totalAll+=allCnt;
        var pct = allCnt ? Math.round(doneCnt/allCnt*100) : null;
        var bg = pct===null?'#f8fafc':pct===100?'#f0fdf4':pct>50?'#fffbeb':'#fff5f5';
        var color = pct===null?'#94a3b8':pct===100?'#16a34a':pct>50?'#d97706':'#dc2626';
        h += '<td style="text-align:center;padding:7px 12px;background:'+bg+';">';
        if (pct !== null) h += '<span style="color:'+color+';font-weight:600;">'+doneCnt+'/'+allCnt+'</span>';
        else h += '<span style="color:#cbd5e1;">—</span>';
        /* Колко задачи са ИЗВАДЕНИ от реда на обекта. Без този знак числото
           изглежда просто по-малко и никой не разбира защо — дробта пада от
           4/5 на 4/4 без обяснение. */
        if (naTasks) h += '<span title="'+escAttr(naTasks+' '+(naTasks===1?'задача':'задачи')+' не се отнасят за този обект — извадени от броя')+'" style="font-size:10px;color:#64748b;margin-left:4px;cursor:help;">🚫'+naTasks+'</span>';
        h += '</td>';
      });
      var totalPct = totalAll ? Math.round(totalDone/totalAll*100) : 0;
      var totBg = totalPct===100?'#f0fdf4':totalPct>50?'#fffbeb':'#fff5f5';
      var totColor = totalPct===100?'#16a34a':totalPct>50?'#d97706':'#dc2626';
      h += '<td style="text-align:center;padding:7px 12px;background:'+totBg+';"><b style="color:'+totColor+';">'+totalPct+'%</b></td>';
      h += '</tr>';
    });

    h += '</tbody></table></div>';
    wrap.innerHTML = h;
  });
}

/* ═══ КАКВО БРОИ „📊 Анализ" ════════════════════════════════════════════
   До 04.10.2026 тук бяха изключени САМО редовете 'not_applicable', тоест
   ОТЛОЖЕНАТА задача (status='postponed') се броеше за ИЗПЪЛНЕНА: вдигаше
   процента, влизаше в „✅ Изпълнени", добавяше обекта в „Изпълнили" и махаше
   задачата от „🔴 Просрочени". Нито едно друго място не брои така — сверено
   на 04.10.2026 по пет източника:
     · панелът на обекта (bulStoreCount, X/18) — done е (status||'done')==='done',
       а обект, пренесъл явяването си за друг ден, ИЗЛИЗА от знаменателя му;
     · „Днес" (today.js) — „взимаме само status='done', за да не броим
       отложените като изпълнени", и пренеслият излиза от знаменателя си;
     · печатът / решетката (report.js) — 'postponed' е ОТДЕЛНО състояние (⏳),
       различно от 'done' (✓) и от 'missing' (✖);
     · send-routed-report и send-scheduled-report — „Само status='done' се
       брои за изпълнено; 'postponed' се извежда отделно в postponedList".
   Разликата дали отложеният обект остава в знаменателя е заради ЕДИНИЦАТА:
   панелът и „Днес" броят ЕДИН ДЕН (пренесеното е вече на друг ден, значи
   излиза), а Анализ и седмичните картички броят ЦЯЛА СЕДМИЦА (новата дата
   обикновено е вътре в нея, значи остава). Затова тук обектът ОСТАВА в
   знаменателя и просто не е изпълнил — дословно като седмичната картичка в
   send-routed-report.
   Предикатът е (status||'done')==='done', а не status==='done', за да е
   БУКВАЛНО същият като в bulStoreCount: ако някога се появи ред без статус,
   двете числа не бива да се разминат. (Към 04.10.2026 такива няма — в
   task_completions са само 3510 'done' и 5 'postponed'.) */
function bulAnIsDone(c){ return !!c && (c.status||'done')==='done'; }
/* Просрочена ли е задачата. Следва bulletin-notify (темата overdue_tasks):
   „обикновена задача е просрочена СЛЕД postponed_to, не след срока" — тоест
   отложена напред задача още не е просрочена, а щом новата дата мине без
   изпълнение, е. Без това поправката на броенето щеше да вкара в
   „Просрочени" задачи, за които обектът е договорил нов ден, и Анализ пак
   щеше да казва друго от известието.
   ppTo: task_id → най-късната бъдеща нова дата по тази задача. */
function bulAnPostponedTo(comps){
  var m={};
  (comps||[]).forEach(function(c){
    if(!c || c.status!=='postponed' || !c.postponed_to) return;
    var to=String(c.postponed_to).slice(0,10);
    if(!m[c.task_id] || to>m[c.task_id]) m[c.task_id]=to;
  });
  return m;
}
function bulAnOverdue(t, doneSet, ppTo, todayISO){
  var dts=taskDueDates(t);
  if(!dts.length || !(new Date(dts[dts.length-1])<new Date())) return false;
  if(doneSet[t.id]) return false;
  /* Отложена с дата НАПРЕД — работата не е изгубена, а преместена. Стар
     отложен ред БЕЗ дата (има три такива от С36) не отлага нищо: той не може
     да каже докога, значи задачата е просрочена както всяка друга. */
  var to=ppTo[t.id];
  if(to && to>=(todayISO||today())) return false;
  return true;
}
function renderBulAnalysis(){
  var wrap=document.getElementById('mod-bulletin'); if(!wrap)return;
  var wk=curBul?curBul.week_number:weekNum(new Date());
  var html=bulHdr(curBul&&curBul.status==='draft')+BULCSS+'<div style="max-width:1320px;margin:0 auto;padding:16px 16px 60px;">';
  html+='<div style="font-size:18px;font-weight:600;margin-bottom:16px;">📊 Анализ — Седмица '+wk+'</div>';
  /* notice няма отмятания — влезе ли тук, стои вечно на 0% и надува
     „Просрочени". Един филтър на входа, вместо условие във всяка карта. */
  /* Многоседмичната се брои само в седмицата на срока си (taskCountsInWeek):
     иначе същата задача влиза в „Задачи общо", „Изпълнени" и в таблицата по
     магазини във ВСЯКА седмица от обхвата си, тоест 2 до 4 пъти. */
  var anTasks=bulTasks.filter(function(t){return !taskIsNotice(t) && taskCountsInWeek(t, bulWeekISO()) && taskInForce(t, bulTodayISO());});
  if(!anTasks.length){html+='<div class="bcard" style="text-align:center;padding:30px;color:#94a3b8;">Няма задачи.</div>';wrap.innerHTML=html+'</div>';return;}
  /* Изпълнение е САМО 'done' (виж bulAnIsDone по-горе): „не се отнася" не е
     изпълнение, а отложеното — също. Заявките „не се отнася" се изброяват
     отделно, в колоната „Изпълнили" на таблицата по-долу. */
  var ds={};bulComps.forEach(function(c){if(bulAnIsDone(c))ds[c.task_id]=1;});
  var ppTo=bulAnPostponedTo(bulComps);
  var done=Object.keys(ds).length; var tot=anTasks.length;
  /* Числителят минава през същия филтър като знаменателя (loadReportableStores
     по-долу). Иначе отметка от необект — ЦО, склад, Сервиз Троян — прави
     „🏪 Магазини" 19 и процента над 100%. */
  var ss={};bulComps.forEach(function(c){if(bulAnIsDone(c)&&isReportableStore(c.store_name))ss[c.store_name]=1;});
  var over=anTasks.filter(function(t){return bulAnOverdue(t,ds,ppTo,bulTodayISO());}).length;
  html+='<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px;">';
  [['📋 Задачи',tot,'общо','#2563eb'],['✅ Изпълнени',done,'задачи','#16a34a'],['🔴 Просрочени',over,'без изпълнение','#dc2626'],['🏪 Магазини',Object.keys(ss).length,'са отметнали','#d97706']].forEach(function(card){
    html+='<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;border-top:3px solid '+card[3]+';"><div style="font-size:11px;color:#64748b;margin-bottom:4px;">'+card[0]+'</div><div style="font-size:26px;font-weight:700;color:'+card[3]+';font-family:DM Mono,monospace;">'+card[1]+'</div><div style="font-size:11px;color:#94a3b8;">'+card[2]+'</div></div>';
  });
  html+='</div>';
  html+='<div class="bcard"><div style="font-size:13px;font-weight:600;margin-bottom:12px;">Задачи по магазини</div><div id="an-tbl"><div style="text-align:center;padding:20px;color:#94a3b8;">⏳ Зареждане...</div></div></div></div>';
  wrap.innerHTML=html;
  /* Знаменателят на процента е броят обекти, които реално могат да отметнат
     — същият източник като календара и седмичния имейл. Таблицата stores
     броеше и ЦО, двата склада и обектите без акаунт, тоест всеки процент
     тук беше занижен. */
  loadReportableStores().then(function(all){
    var tbl='<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:12px;"><thead><tr><th style="text-align:left;padding:6px 10px;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Задача</th><th style="text-align:left;padding:6px 10px;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Отдел</th><th style="text-align:left;padding:6px 10px;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Срок</th><th style="text-align:left;padding:6px 10px;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Изпълнили</th><th style="text-align:right;padding:6px 10px;background:#f8fafc;border-bottom:1px solid #e2e8f0;">%</th></tr></thead><tbody>';
    anTasks.forEach(function(task){
      /* „Изпълнили" са редовете, които СА изпълнение. Заявките „не се отнася"
         се изброяват отделно и ИЗЛИЗАТ от знаменателя — иначе обект, който
         физически няма стелажа, тегли процента на задачата надолу завинаги. */
      var naRows=bulNaCompsFor('regular',task,bulWeekArr());
      var naSet={};naRows.forEach(function(c){naSet[c.store_name]=c;});
      var comps=bulComps.filter(function(c){return c.task_id===task.id&&isReportableStore(c.store_name)&&bulAnIsDone(c);});
      /* Отложилите се ПОКАЗВАТ отделно (⏱), не изчезват от реда: иначе
         обектът пропада без обяснение и числото пак изглежда необяснимо —
         точно което породи тази поправка. В знаменателя ОСТАВАТ. */
      var ppRows=bulComps.filter(function(c){return c.task_id===task.id&&isReportableStore(c.store_name)&&c.status==='postponed';});
      var denom=all.filter(function(st){return !naSet[st];}).length;
      var pct=denom?Math.round(comps.length/denom*100):0;
      var isOv=bulAnOverdue(task,ds,ppTo,bulTodayISO());
      var d=DEPTS[task.department]||{label:task.department,color:'#94a3b8',bg:'#f3f4f6',bdr:'#e2e8f0'};
      tbl+='<tr style="border-bottom:1px solid #f1f5f9;'+(isOv?'background:#fff5f5;':'')+'"><td style="padding:7px 10px;font-weight:500;">'+esc(task.title||'')+'</td><td style="padding:7px 10px;"><span style="background:'+d.bg+';color:'+d.color+';border:1px solid '+d.bdr+';padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;">'+d.label+'</span></td><td style="padding:7px 10px;font-family:DM Mono,monospace;font-size:11px;color:'+(isOv?'#dc2626':'#64748b')+';">'+(taskDueLabel(task)||'—')+(isOv?' 🔴':'')+'</td><td style="padding:7px 10px;">'+((comps.length||naRows.length||ppRows.length)?(comps.map(function(c){return '<span style="background:#dcfce7;color:#14532d;font-size:10px;padding:1px 6px;border-radius:20px;margin:1px 2px;display:inline-block;">'+esc(c.store_name)+'</span>';}).join('')+naRows.map(function(c){var why=String(c.comment||'').trim();return '<span title="'+escAttr('Не се отнася'+(why?(' — '+why):''))+'" style="background:#f1f5f9;color:#64748b;border:1px solid #e2e8f0;font-size:10px;padding:1px 6px;border-radius:20px;margin:1px 2px;display:inline-block;cursor:help;">🚫 '+esc(c.store_name)+'</span>'+(canEdit()?('<button data-task-id="'+task.id+'" data-store="'+escAttr(c.store_name)+'" data-cdate="'+String(c.completion_date||'').slice(0,10)+'" onclick="bulNaReturn(\'regular\',this.dataset.taskId,this.dataset.store,this.dataset.cdate||null)" title="Върни като чакаща" style="border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:4px;padding:0 5px;font-size:9.5px;cursor:pointer;margin:1px 4px 1px 0;">↩</button>'):'');}).join('')+ppRows.map(function(c){var to=c.postponed_to?bulDM(c.postponed_to):'';return '<span class="an-pp" title="'+escAttr('Отложена'+(to?(' за '+to):' (без дата)')+(String(c.comment||'').trim()?(' — '+String(c.comment).trim()):''))+'" style="background:#fff7ed;color:#b45309;border:1px solid #fed7aa;font-size:10px;padding:1px 6px;border-radius:20px;margin:1px 2px;display:inline-block;cursor:help;">⏱ '+esc(c.store_name)+(to?(' → '+esc(to)):'')+'</span>';}).join('')):'<span style="color:#94a3b8;font-size:11px;">—</span>')+'</td><td style="padding:7px 10px;text-align:right;font-family:DM Mono,monospace;font-weight:700;color:'+(pct>=80?'#16a34a':pct>=50?'#d97706':'#dc2626')+';">'+pct+'%</td></tr>';
    });
    tbl+='</tbody></table></div>';
    var el=document.getElementById('an-tbl'); if(el)el.innerHTML=tbl;
  });
}

/* ═══════ ПОСТОЯННИ ЗАДАЧИ ════════════════════════════════════ */
function renderRecurringTasks(dk) {
  var store = currentUser && currentUser.store_name;
  /* notice ОСТАВА в блока (11.09.2026): тук е единственият ✏️ / „⏸ Спри" / ✕
     за постоянна задача, а без него notice не можеше да се пипне от екрана.
     Редът ѝ е сив, без чекбокс и без „Отложи" — виж isNotice по-долу. Броенето
     (loadTasksStats, отчетите, „Днес") си филтрира notice само. */
  var dTasksAll = recurringTasks.filter(function(t){return t.department===dk;});
  /* Магазин вижда само постоянни задачи БЕЗ target_stores (= всички) или
     изрично таргетирани към него - огледално на обикновените задачи. */
  var dTasks = dTasksAll.filter(function(t){
    return bulSeesAll()||!t.target_stores||!t.target_stores.length||(store&&t.target_stores.indexOf(store)>=0);
  });
  /* Изключената за седмицата не се показва на обекта, вкл. Инфо (15.10.2026). */
  dTasks = dTasks.filter(function(t){ return !bulSkipHidden(t); });
  if (!dTasks.length && !canEdit()) return '';
  var d = DEPTS[dk];
  /* За многодневни (due_weekdays) постоянни задачи трябва конкретната дата
     ОТ ТАЗИ седмица за всеки избран ден от седмицата, за да работи
     completion_date проверката коректно (същия механизъм като обикновените
     многодневни задачи). */
  var wkNum = curBul ? curBul.week_number : weekNum(new Date());
  var wkYr = curBul ? curBul.year : new Date().getFullYear();
  var weekDaysArr = weekDays(wkNum, wkYr);
  function weekdayIdxToDate(idx){ return toLocalISO(weekDaysArr[idx]); }

  var h = '<div style="background:#fff;border:1px solid ' + d.bdr + ';border-left:4px solid ' + d.hdr + ';border-radius:8px;margin-bottom:12px;overflow:hidden;">';
  h += '<div style="background:' + d.bg + ';padding:8px 14px;display:flex;justify-content:space-between;align-items:center;">';
  h += '<div style="font-size:12px;font-weight:700;color:' + d.color + ';text-transform:uppercase;letter-spacing:.06em;">🔁 Постоянни задачи</div>';
  /* Добави / Активирай — в текущата И в бъдещ бюлетин (периодът тръгва от
     показаната седмица); Спри — само в текущата. Минал бюлетин — нищо: би
     пренаписало историята. */
  var recCanChange = canEdit() && bulIsCurrentWeek();
  var recCanAdd = canEdit() && bulIsCurrentOrFuture();
  if (recCanAdd) {
    h += '<button onclick="openRecurringModal(\'' + dk + '\')" style="border:1px solid ' + d.hdr + ';background:#fff;color:' + d.color + ';border-radius:5px;padding:3px 10px;font-size:11px;cursor:pointer;">+ Добави</button>';
  } else if (canEdit()) {
    h += '<div class="rec-only-current" style="font-size:10.5px;color:#94a3b8;">Промени по постоянните задачи — само от текущата и бъдещите седмици</div>';
  }
  h += '</div>';

  if (dTasks.length) {
    h += '<div style="padding:8px 14px;">';
    dTasks.forEach(function(t,recIdxInDept) {
      /* „Само за информация": няма отмятания — нито чекбокс, нито „Отложи",
         нито „(днес!)". Минава по еднодневния път без дата, за да не стигне
         до многодневния брояч „X/Y дни отметнати". */
      var isNotice = taskIsNotice(t);
      var isMultiRec = !isNotice && recurringIsMultiDay(t);
      /* Прозоречната задача има ЕДНО състояние, затова минава по
         единично-дневния път. Датата ѝ е днешната, ако днес е в прозореца
         (тогава чекбоксът е отключен), иначе срокът — така заключването само
         казва „още не е настъпил"/„приключил". */
      var isWinRec = !isNotice && recurringIsWindow(t);
      var winComp = isWinRec ? recurringWindowComp(t,store,weekDaysArr) : null;
      /* Заявката „не се отнася" за ТАЗИ седмица — покрива всички дни на
         задачата в нея, затова се пита веднъж. */
      var naRecComp = !isNotice ? bulNaComp('recurring',t,store,weekDaysArr) : null;
      var singleRecDate = isMultiRec ? null
        : (isWinRec ? recurringWindowCheckDate(t,weekDaysArr)
          : (recTaskWeekdays(t).length ? weekdayIdxToDate(recTaskWeekdays(t)[0]) : toLocalISO(new Date())));
      var compObj = !isNotice && (winComp || (store && !isMultiRec && recurringComps.find(function(c){return c.recurring_task_id===t.id && c.store_name===store && (c.completion_date||null)===singleRecDate;})));
      var done = !!compObj && compObj.status==='done';
      var ppComp = (!isNotice && !isMultiRec) ? bulPostponedCompOf('recurring',t.id,store,singleRecDate) : null;
      var postponed = !!ppComp;
      var dueToday = !isNotice && recurringIsDueToday(t);
      /* Изключена за седмицата: за обекта — сив ред без чекбокс и без
         „Отложи"; в глобален изглед сивее само глобалното изключване, а
         магазинното е само бадж със списъка. Виж bulSkipWeek(). */
      var skipView = recurringIsSkipped(t.id,bulSkipViewStore(),bulSkips);
      var isFirstRec=recIdxInDept===0, isLastRec=recIdxInDept===dTasks.length-1;
      var titleColor = (done||skipView||isNotice)?'#94a3b8':postponed?'#b45309':'#0f172a';
      h += '<div class="rec-task-row" data-rec-row="'+t.id+'" style="display:flex;align-items:flex-start;gap:10px;padding:7px 0;border-bottom:1px solid #f1f5f9;">';
      if (canEdit()) {
        h += '<div style="display:flex;flex-direction:column;gap:1px;flex-shrink:0;margin-top:1px;">'+
          '<button data-rtid2="'+t.id+'" onclick="recMoveUp(this.dataset.rtid2)" '+(isFirstRec?'disabled':'')+' style="border:1px solid #e2e8f0;background:'+(isFirstRec?'#f8fafc':'#fff')+';color:'+(isFirstRec?'#cbd5e1':'#64748b')+';border-radius:3px;width:16px;height:14px;font-size:9px;line-height:1;cursor:'+(isFirstRec?'default':'pointer')+';padding:0;">▲</button>'+
          '<button data-rtid2="'+t.id+'" onclick="recMoveDown(this.dataset.rtid2)" '+(isLastRec?'disabled':'')+' style="border:1px solid #e2e8f0;background:'+(isLastRec?'#f8fafc':'#fff')+';color:'+(isLastRec?'#cbd5e1':'#64748b')+';border-radius:3px;width:16px;height:14px;font-size:9px;line-height:1;cursor:'+(isLastRec?'default':'pointer')+';padding:0;">▼</button>'+
          '</div>';
      }
      if (skipView) {
        h += '<div style="width:16px;flex-shrink:0;margin-top:2px;text-align:center;font-size:12px;color:#94a3b8;" title="Не се изисква тази седмица">⏸</div>';
      } else if (naRecComp) {
        h += bulNaBoxHtml(naRecComp);
      } else if (isNotice) {
        h += '<div style="width:16px;flex-shrink:0;" title="Само за информация — не се отмята"></div>';
      } else if (isMultiRec) {
        h += '<div style="width:16px;flex-shrink:0;margin-top:2px;text-align:center;font-size:12px;" title="Многодневна — отмятай в Седмичен календар">📅</div>';
      } else if (bulReadOnly()) {
        h += bulReadOnlyCellHtml();
      } else {
        h += '<input type="checkbox" ' + (done?'checked ':'') + 'data-rtid="' + t.id + '" data-cdate="'+(singleRecDate||'')+'" data-linked="'+(t.linked_module||'')+'" onchange="bulRecurringCheckboxChanged(this)"' + (winComp?winDoneAttr(winComp,'recurring',t):bulLockAttr(singleRecDate,t.linked_module)) + ' ' +
          'style="margin-top:2px;width:16px;height:16px;cursor:pointer;accent-color:' + d.color + ';flex-shrink:0;' + (winComp?winDoneStyle(winComp,'recurring',t):bulLockStyle(singleRecDate,t.linked_module)) + '">';
      }
      h += '<div style="flex:1;">';
      h += '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><div style="font-size:13px;font-weight:500;color:' + titleColor + ';' + (done?'text-decoration:line-through;':'') + '">' + esc(t.title||'') + '</div>'+taskTypeBadgeHtml(t.task_type,t.id,'recurring',!bulSeesAll()&&!isMultiRec&&!done&&!skipView&&!naRecComp,singleRecDate)+bulPostponedBadgeHtml(ppComp)+bulNaBadgeHtml(naRecComp)+(canEdit()?recSkipEditBadgeHtml(t):recSkipBadgeHtml(t.id,bulSkipViewStore()))+bulFromBadgeHtml(t)+'</div>';
      h += bulRevHtml(t,{btn:true});
      if (t.description) h += '<div class="bul-desc">' + linkify(t.description) + '</div>';
      /* Жокер по обект (store_hints): обектът вижда своя, глобалният — всички. */
      h += bulStoreHintsHtml(t, store);
      /* Забраната за „⏱ Отложи" / „🚫 Не се отнася" (28.10.2026) — знак и отметки за офиса. */
      h += bulAllowHtml(t);
      /* Автоматичната постоянна задача („За връщане") казва какво остава —
         дотук този надпис го имаше САМО при еднократните.
         Многодневната („РАЗЛИКИ" пон–пет) тук няма `done` — за надписа важи
         ДНЕШНАТА отметка на обекта. От 13.10.2026 тя не пада при нов отговор
         на склада и иначе отметнат обект четеше „⏳ N реда чакат отговор". */
      var noteDone = done || (isMultiRec && !!store && recurringComps.some(function(c){return c.recurring_task_id===t.id&&c.store_name===store&&c.status==='done'&&(c.completion_date||null)===bulTodayISO();}));
      h += bulAutoNoteHtml(t, noteDone, 'recurring');
      var dueLbl = recurringDueLabel(t);
      if (isMultiRec) {
        h += '<div style="font-size:10px;color:#7c3aed;margin-top:2px;">🔁 Дни: '+dueLbl+'</div>';
        if (!bulSeesAll() && store && !skipView) {
          var doneDaysCountRec = t.due_weekdays.filter(function(idx){
            var d2 = weekdayIdxToDate(idx);
            return recurringComps.some(function(c){return c.recurring_task_id===t.id&&c.store_name===store&&c.status==='done'&&(c.completion_date||null)===d2;});
          }).length;
          h += '<div style="font-size:10px;color:#7c3aed;margin-top:2px;">✅ '+doneDaysCountRec+'/'+t.due_weekdays.length+' дни отметнати тази седмица — отмятай в 📅 Седмичен календар по-горе</div>';
        } else if (bulSeesAll()) {
          h += '<div style="font-size:10px;color:#94a3b8;margin-top:2px;">Живи бройки по дни виж в 📅 Седмичен календар по-горе</div>';
        }
      } else if (dueLbl) {
        h += '<div style="font-size:10px;color:'+(dueToday&&!done&&!skipView?'#d97706':'#94a3b8')+';margin-top:2px;">🔁 '+dueLbl+(dueToday&&!done&&!skipView?' (днес!)':'')+'</div>';
      }
      if(bulSeesAll()&&t.target_stores&&t.target_stores.length)h+='<div style="font-size:10px;color:#7c3aed;margin-top:2px;">🏬 Само за: '+t.target_stores.map(esc).join(', ')+'</div>';
      h+=bulNaOfficeHtml('recurring',t,weekDaysArr);
      if(compObj&&(compObj.comment||(compObj.photos&&compObj.photos.length)))h+=renderCompletionExtras(compObj);
      h += renderRecurringAttachments(t);
      h += trTaskReportsListHtml(t);
      h += '</div>';
      var showBtns='';
      /* „🚫 Не се отнася" и при ПОСТОЯННА задача: един ред важи за седмицата
         на реда, симетрично на отметката (решение Б — една логика за всички
         видове). Изключената за седмицата (skipView) не го получава: тя вече
         е извън знаменателя и втори механизъм отгоре е шум. */
      if(!bulSeesAll()&&!done&&!skipView&&!isNotice){
        showBtns+=bulNaBtnHtml('recurring',t,bulNaDeclareDate(),naRecComp);
      }
      if(!bulSeesAll()&&!isMultiRec&&!done&&!skipView&&!isNotice&&!naRecComp){
        if(postponed)showBtns+='<button data-task-id="'+t.id+'" data-cdate="'+(singleRecDate||'')+'" onclick="cancelPostpone(this.dataset.taskId,\'recurring\',this.dataset.cdate||null)" style="border:1px solid #ddd6fe;background:#f5f3ff;color:#7c3aed;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;white-space:nowrap;">↩ Отмени</button>';
        else if(!bulAutoLocked(t.linked_module||'')&&bulRecAllows('recurring',t,'postpone'))showBtns+='<button data-task-id="'+t.id+'" data-cdate="'+(singleRecDate||'')+'" onclick="openPostponeModal(this.dataset.taskId,\'recurring\',this.dataset.cdate||null)" style="border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;white-space:nowrap;">⏱ Отложи</button>';
      }
      if (showBtns) h += '<div style="flex-shrink:0;align-self:flex-start;">'+showBtns+'</div>';
      if (canEdit()) {
        h += '<div style="display:flex;gap:4px;">';
        /* ✏️ го няма в МИНАЛ бюлетин (24.09.2026): редакцията там би
           пренаписала минала седмица. Сивият надпис горе в блока казва
           защо — същото правило като „⏸ Спри" и „+ Добави". */
        if (recCanAdd) h += '<button onclick="openEditRecurringModal(\'' + t.id + '\')" style="border:1px solid #bfdbfe;background:#eff6ff;border-radius:4px;padding:2px 7px;font-size:10px;cursor:pointer;color:#2563eb;">✏️</button>';
        /* Само за ТАЗИ седмица — различно от „⏸ Спри" до него, което
           деактивира задачата изобщо. Скрит е при глобално изключване: там
           няма какво повече да се изключи, а връщането е с „Върни". */
        if (!recurringIsSkipped(t.id,null,bulSkips)) h += '<button class="rec-skip-open" data-rid="'+t.id+'" onclick="openRecurringSkipModal(this.dataset.rid)" title="Задачата не се изисква тази седмица — за всички или за избрани обекти" style="border:1px solid #cbd5e1;background:#f8fafc;border-radius:4px;padding:2px 7px;font-size:10px;cursor:pointer;color:#475569;white-space:nowrap;">Не за тази седмица</button>';
        /* 🔔 остава и при ПОСТОЯННА notice — така е от 11.09.2026 и е заковано
           в tests/recurring-notice-block.test.js. Еднократната notice го няма
           (решение от 25.09.2026), тоест двата блока се разминават; записано е
           в claude/open-tasks.md, вместо да се промени мълчаливо тук. */
        h += '<button data-rid="'+t.id+'" data-etitle="'+esc(t.title)+'" onclick="openNotifyScheduleModal(\'recurring_task\',this.dataset.rid,this.dataset.etitle)" style="border:1px solid #fde68a;background:#fffbeb;border-radius:4px;padding:2px 7px;font-size:10px;cursor:pointer;color:#d97706;">🔔</button>';
        /* Активиране — само от „Спрени (N)"; тук е само спирането. */
        if (recCanChange && bulHasOpenPeriod(t)) h += '<button data-rid="'+t.id+'" onclick="toggleRecurringActive(this.dataset.rid,false,this)" style="border:1px solid #e2e8f0;background:#fff;border-radius:4px;padding:2px 7px;font-size:10px;cursor:pointer;color:#64748b;">⏸ Спри</button>';
        h += '<button onclick="deleteRecurring(\'' + t.id + '\')" style="border:1px solid #fecaca;background:#fff5f5;border-radius:4px;padding:2px 7px;font-size:10px;cursor:pointer;color:#dc2626;">✕</button>';
        h += '</div>';
      }
      h += '</div>';
    });
    h += '</div>';
  } else if (canEdit()) {
    h += '<div style="padding:12px 14px;color:#94a3b8;font-size:12px;font-style:italic;">' + (recCanAdd ? 'Няма постоянни задачи. Добави с бутона горе.' : 'Няма постоянни задачи за тази седмица.') + '</div>';
  }
  /* ── Спрени = БЕЗ отворен период — само за canEdit(), сгънати по
     подразбиране. Без тази секция спряна задача се връщаше само през SQL
     (11.09.2026, „Преоценка-задължителна"). Сиви, без чекбокс, „Отложи",
     „Не за тази седмица" и 🔔 — само „▶ Активирай" и ✕.
     В текущата и в бъдещ бюлетин; не в стар: там задача, спряна по-късно,
     още важи и стои в основния списък — да е и в „Спрени" би я показало два
     пъти и би приканило към промяна на историята. */
  var stopped = recCanAdd ? recurringStopped.filter(function(t){ return t.department===dk; }) : [];
  if (stopped.length) {
    var stOpen = !!bulStoppedOpen[dk];
    h += '<div style="border-top:1px dashed #e2e8f0;padding:6px 14px 8px;">';
    h += '<button class="rec-stopped-toggle" data-dk="'+dk+'" onclick="bulToggleStopped(this)" style="border:none;background:none;padding:2px 0;font-size:11px;font-weight:600;color:#64748b;cursor:pointer;"><span class="rec-stopped-arrow">'+(stOpen?'▾':'▸')+'</span> Спрени ('+stopped.length+')</button>';
    h += '<div id="rec-stopped-'+dk+'"'+(stOpen?'':' hidden')+'>';
    stopped.forEach(function(t){
      var stLbl = recurringDueLabel(t);
      h += '<div class="rec-stopped-row" data-rec-stopped="'+t.id+'" style="display:flex;align-items:flex-start;gap:10px;padding:6px 0;border-bottom:1px solid #f1f5f9;">';
      h += '<div style="flex:1;"><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><div style="font-size:13px;font-weight:500;color:#94a3b8;">'+esc(t.title||'')+'</div>'+taskTypeBadgeHtml(t.task_type)+'</div>';
      if (stLbl) h += '<div style="font-size:10px;color:#94a3b8;margin-top:2px;">🔁 '+stLbl+'</div>';
      h += '</div>';
      h += '<div style="display:flex;gap:4px;">';
      if (recCanAdd) h += '<button data-rid="'+t.id+'" onclick="toggleRecurringActive(this.dataset.rid,true,this)" style="border:1px solid #bbf7d0;background:#f0fdf4;border-radius:4px;padding:2px 7px;font-size:10px;cursor:pointer;color:#15803d;white-space:nowrap;">▶ Активирай</button>';
      h += '<button data-rid="'+t.id+'" onclick="deleteRecurring(this.dataset.rid)" style="border:1px solid #fecaca;background:#fff5f5;border-radius:4px;padding:2px 7px;font-size:10px;cursor:pointer;color:#dc2626;">✕</button>';
      h += '</div></div>';
    });
    h += '</div></div>';
  }
  h += '</div>';
  return h;
}

/* ── ▲/▼ пренареждане на постоянни задачи (в рамките на отдела) - заменя
   нестабилния drag&drop подход. ── */
function recMoveUp(id){ moveRecInDept(id,-1); }
function recMoveDown(id){ moveRecInDept(id,1); }
function moveRecInDept(id,dir){
  var task=recurringTasks.find(function(t){return String(t.id)===String(id);});
  if(!task)return;
  var dept=task.department;
  /* Същият набор като dTasksAll в renderRecurringTasks() — notice вече е в
     блока и има ▲▼. Разминат ли се, стрелката на notice дава idx=-1. */
  var deptTasks=recurringTasks.filter(function(t){return t.department===dept;});
  var idx=deptTasks.findIndex(function(t){return String(t.id)===String(id);});
  var newIdx=idx+dir;
  if(newIdx<0||newIdx>=deptTasks.length)return;
  var tmp=deptTasks[idx]; deptTasks[idx]=deptTasks[newIdx]; deptTasks[newIdx]=tmp;
  var patches=deptTasks.map(function(t,i){
    t.sort_order=i+1;
    bulSyncBaseRow(t.id,{sort_order:i+1});
    return sbPatch('recurring_tasks','id=eq.'+t.id,{sort_order:i+1});
  });
  recurringTasks.sort(function(a,b){ return (a.sort_order||0)-(b.sort_order||0); });
  Promise.all(patches).then(function(){ renderBulletin(); });
}
function toggleRecurringTask(taskId, checked, extra, completionDate) {
  if(bulReadOnlyBlocked()) return;
  var store = currentUser && currentUser.store_name;
  if (!store) { toast('Грешка: няма магазин','#dc2626'); return; }
  completionDate = completionDate || null; /* null = стара постоянна задача (1 ден/всеки ден) - изпълнението остава завинаги, както досега */
  if (checked) {
    extra = extra || {};
    /* Upsert - ако вече има запис за СЪЩИЯ ден, UPDATE вместо INSERT. За
       многодневна (due_weekdays) постоянна задача всеки ден си има
       собствен ред, затова completion_date участва в проверката. */
    var existing = recurringComps.find(function(c){ return c.recurring_task_id===taskId && c.store_name===store && (c.completion_date||null)===completionDate; });
    var completedBy = currentUser.display_name || currentUser.email;
    var basePayload = {
      completed_by: completedBy,
      completed_at: new Date().toISOString(),
      status: 'done',
      comment: extra.comment || null,
      photos: (extra.photos && extra.photos.length) ? extra.photos : null,
      files: (extra.files && extra.files.length) ? extra.files : null,
      completion_date: completionDate
    };
    var matchQuery = 'recurring_task_id=eq.'+taskId+'&store_name=eq.'+encodeURIComponent(store)+(completionDate?'&completion_date=eq.'+completionDate:'&completion_date=is.null');
    /* Същото като в toggleTask() — виж tcUpsert(). */
    var req = existing
      ? sbPatch('task_completions', matchQuery, basePayload)
      : tcUpsert(matchQuery, Object.assign({recurring_task_id:taskId, store_name:store}, basePayload), basePayload);
    req.then(function(r){
      if (!r.ok) { toast('Грешка: '+sbErrMsg(r),'#dc2626'); return; }
      toast('✅ Отбелязана!');
      bulCarriedAlso('recurring', taskId, completionDate, true);
      recurringComps = recurringComps.filter(function(c){ return !(c.recurring_task_id===taskId && c.store_name===store && (c.completion_date||null)===completionDate); });
      recurringComps.push(Object.assign({recurring_task_id: taskId, store_name: store, completed_by: completedBy, status:'done', completion_date: completionDate}, extra.comment?{comment:extra.comment}:{}, (extra.photos&&extra.photos.length)?{photos:extra.photos}:{}, (extra.files&&extra.files.length)?{files:extra.files}:{}));
      renderBulletin();
    });
  } else {
    var delQuery = 'recurring_task_id=eq.'+taskId+'&store_name=eq.'+encodeURIComponent(store)+(completionDate?'&completion_date=eq.'+completionDate:'&completion_date=is.null');
    sbDelete('task_completions', delQuery).then(function(res){
      if(!res.ok){
        console.error('отмяна на изпълнение (постоянна): НЕ беше изтрито',taskId,store,res.error);
        toast('⚠️ Отмяната НЕ мина: '+sbErrMsg(res),'#dc2626');
        loadBulletin(); return;
      }
      if(res.count===0){ toast('Нямаше какво да се отмени — обновено','#64748b'); loadBulletin(); return; }
      toast('↩ Отбелязана като неизпълнена');
      bulCarriedAlso('recurring', taskId, completionDate, false);
      recurringComps = recurringComps.filter(function(c){return !(c.recurring_task_id===taskId && c.store_name===store && (c.completion_date||null)===completionDate);});
      renderBulletin();
    });
  }
}
/* Маршрутизира чекбокса на постоянна задача според вида ѝ - огледално на
   bulCheckboxChanged() за обикновените задачи. */
function bulRecurringCheckboxChanged(cb){
  if(bulReadOnlyBlocked(cb)) return;
  if (cb.dataset.wcdate ? bulWinUntickRejected(cb) : bulLockRejected(cb)) return;
  var taskId = cb.dataset.rtid;
  var completionDate = cb.dataset.cdate || null;
  /* Отворен прозорец: махането трие ЗАТВАРЯЩИЯ ред (data-wcdate), не днешния. */
  if (!cb.checked) { toggleRecurringTask(taskId, false, null, cb.dataset.wcdate || completionDate); return; }
  var t = recurringTasks.find(function(x){ return String(x.id)===String(taskId); });
  var tt = TASK_TYPES[(t&&t.task_type)||'info'];
  if (!tt || (!tt.needsPhoto && !tt.needsFile && !tt.needsComment)) { toggleRecurringTask(taskId, true, null, completionDate); return; }
  cb.checked = false;
  openTaskCompletionModal(taskId, 'recurring', completionDate);
}

/* ─── „⏸ Спри" / „▶ Активирай" ПО СЕДМИЦИ (recurring_task_periods) ───────
   Спри — само от бюлетина на ТЕКУЩАТА седмица W (bulIsCurrentWeek());
   Активирай — от текущата или бъдеща W (bulIsCurrentOrFuture()):
     Спри      → отвореният период получава to_monday = W−7 (W и нататък не
                 се изисква; W−1 и по-старите я имат); започнал ли е в самата
                 W — периодът се трие. После active=false.
     Активирай → нов период from_monday = W; старият затворен остава —
                 празнината се пази. После active = (W <= текущия
                 понеделник): бъдеща W остава false, докато кронът
                 recurring_tasks_refresh_active() не я вдигне в понеделник.
   Две заявки: периодът, после кешът active. Провали ли се ВТОРАТА — червен
   тост и презареждане: периодът вече е записан и екранът не бива да казва
   друго. Бутонът е заключен през цялото време. */
function toggleRecurringActive(id, active, btn) {
  if (active ? !bulIsCurrentOrFuture() : !bulIsCurrentWeek()) {
    toast(active ? 'Активиране — само от текущата и бъдещите седмици' : 'Спиране — само от текущата седмица','#d97706'); return;
  }
  var t = recurringAll.find(function(x){ return String(x.id)===String(id); });
  if (!t) { toast('Задачата не е намерена','#dc2626'); return; }
  if (btn) btn.disabled = true;
  var W = bulWeekMonday();
  (active ? bulOpenPeriodFrom(t, W) : bulClosePeriodBefore(t, W)).then(function(r){
    if (!r || r.ok === false) {
      toast('Грешка при запис на периода: '+sbErrMsg(r)+' — нищо не е променено','#dc2626');
      return bulReloadRecurring();
    }
    return sbPatch('recurring_tasks','id=eq.'+id,{active:active && bulActiveFrom(W)}).then(function(r2){
      if (bulTaskRevLinked(t)) bulRevSync(null); /* периодът вече е записан — и при провал на active */
      if (r2 && r2.ok === false) {
        toast('Грешка при запис на active (периодът Е записан): '+sbErrMsg(r2)+' — обновено','#dc2626');
        return bulReloadRecurring();
      }
      toast(active ? '▶ Активирана' : '⏸ Спряна');
      return bulReloadRecurring();
    });
  });
}
function bulActor() { return (currentUser && (currentUser.display_name || currentUser.email)) || null; }
function bulShiftMonday(iso, days) { var d = new Date(iso+'T00:00:00'); d.setDate(d.getDate()+days); return toLocalISO(d); }
function bulTaskPeriods(taskId) {
  return recurringPeriods.filter(function(p){ return p && String(p.recurring_task_id)===String(taskId); });
}
function bulIsOpen(p) { return p.to_monday === null || p.to_monday === undefined; }
/* Има ли отворен период. Задача БЕЗ нито един период — по кеша active
   (същото правило като recurringTasksForWeek в shared.js). */
function bulHasOpenPeriod(t) {
  var ps = bulTaskPeriods(t.id);
  return ps.length ? ps.some(bulIsOpen) : !!t.active;
}
function bulClosePeriodBefore(t, W) {
  var to = bulShiftMonday(W, -7);
  var ps = bulTaskPeriods(t.id);
  var open = ps.filter(bulIsOpen)[0];
  if (open) {
    /* Започнал в самата W: to_monday < from_monday е невалидно (range_chk). */
    if (to < open.from_monday) return sbDelete('recurring_task_periods','id=eq.'+open.id);
    return sbPatch('recurring_task_periods','id=eq.'+open.id,{to_monday:to});
  }
  if (!ps.length) {
    /* Без нито един период (създадена от кеширан стар клиент) — затворен
       период от седмицата на създаването, иначе би изчезнала от историята. */
    var from = t.created_at ? recurringMondayOf(new Date(t.created_at)) : to;
    if (to < from) return Promise.resolve({ok:true});
    return sbPost('recurring_task_periods',{recurring_task_id:t.id,from_monday:from,to_monday:to,created_by:bulActor()});
  }
  return Promise.resolve({ok:true}); /* отворен няма — остава само кешът */
}
function bulOpenPeriodFrom(t, W) {
  if (bulTaskPeriods(t.id).some(bulIsOpen)) return Promise.resolve({ok:true});
  return sbPost('recurring_task_periods',{recurring_task_id:t.id,from_monday:W,to_monday:null,created_by:bulActor()}).then(function(r){
    /* 409 от rtp_open_uq: друг админ току-що я е активирал — отворен вече има. */
    return (r && r.ok === false && r.status === 409) ? {ok:true} : r;
  });
}
/* Понеделникът ('YYYY-MM-DD') на седмицата на показания бюлетин. */
function bulWeekMonday() {
  return curBul ? toLocalISO(weekDays(curBul.week_number, curBul.year)[0]) : recurringMondayOf(new Date());
}
/* Спри — само от бюлетина на ТЕКУЩАТА седмица; Добави / Активирай — и от
   бъдещ. Стар бюлетин не пренаписва историята. recurring_tasks.active
   остава точно „важи тази седмица" (виж shared.js): период от бъдеща
   седмица се записва с active=false (bulActiveFrom) и кронът
   recurring_tasks_refresh_active() го вдига в понеделник 00:05. */
function bulIsCurrentWeek() {
  return !!curBul && bulWeekMonday() === recurringMondayOf(new Date());
}
function bulIsCurrentOrFuture() {
  return !!curBul && bulWeekMonday() >= recurringMondayOf(new Date());
}
/* active за период от понеделника fromMonday: важи ли ВЕЧЕ. */
function bulActiveFrom(fromMonday) {
  return fromMonday <= recurringMondayOf(new Date());
}
/* Бадж „от 21.09" — периодът, по който задачата важи в показаната седмица,
   още не е започнал (бъдещ бюлетин). В текуща и минала седмица валидният
   период винаги е започнал, затова там баджът го няма. */
function bulFromBadgeHtml(t) {
  var W = bulWeekMonday(), cur = recurringMondayOf(new Date());
  if (W <= cur) return '';
  var p = bulTaskPeriods(t.id).filter(function(x){
    return x.from_monday <= W && (bulIsOpen(x) || x.to_monday >= W);
  })[0];
  if (!p || p.from_monday <= cur) return '';
  var f = String(p.from_monday).split('-');
  return '<span class="rec-from-badge" title="Постоянната задача започва от тази седмица" style="font-size:10px;font-weight:600;color:#0369a1;background:#e0f2fe;border:1px solid #bae6fd;border-radius:4px;padding:0 5px;">от '+f[2]+'.'+f[1]+'</span>';
}
/* Единственото място, което пише recurringTasks от сървърни данни:
   валидните за седмицата на curBul, по recurring_task_periods. Тук се
   извеждат и спрените — задачите без отворен период. */
function bulSetRecurring(all, periods, versions) {
  recurringAll = Array.isArray(all) ? all : [];
  recurringPeriods = Array.isArray(periods) ? periods : [];
  recurringVersions = Array.isArray(versions) ? versions : [];
  /* Съдържанието е за седмицата на curBul: recurringTasksForWeek слива
     версията върху реда. Целият модул (блок, календар, печат, статистика)
     чете оттук, затова това е единственото място, което трябва да знае за
     версиите при РИСУВАНЕТО. */
  recurringTasks = recurringTasksForWeek(recurringAll, recurringPeriods, bulWeekMonday(), recurringVersions);
  /* „Спрени" се показват с базовото съдържание: те не важат за нито една
     седмица, тоест няма коя версия да се приложи. */
  recurringStopped = recurringAll.filter(function(t){ return !bulHasOpenPeriod(t); });
  /* Броячът за надписа на автоматичната задача „За връщане" — чак ТУК, защото
     пита recurringTasks (вече със слятата версия: за стара седмица задачата е
     notice и брояч не ѝ трябва). */
  bulLoadReturnsPending();
  bulLoadDiffPending();
  bulLoadSupplyPending();
  bulLoadMinusPending();
}
/* Всички задачи + периодите, наново от базата (след запис). */
function bulFetchRecurring() {
  return Promise.all([
    sbGet('recurring_tasks','order=sort_order.asc'),
    loadRecurringPeriods(),
    loadRecurringVersions().catch(function(){return [];})
  ]).then(function(res){ bulSetRecurring(res[0], res[1], res[2]); });
}
/* След „⏸ Спри" / „▶ Активирай" / ✕ — задачите и периодите наново;
   спрените се извеждат от тях в bulSetRecurring(). */
function bulReloadRecurring() {
  return bulFetchRecurring().then(renderBulletin);
}
/* Сгъването е само в DOM-а — без renderBulletin(); състоянието се пази по
   отдел, за да оцелее следващото прерисуване. */
function bulToggleStopped(btn) {
  var dk = btn.getAttribute('data-dk');
  bulStoppedOpen[dk] = !bulStoppedOpen[dk];
  var body = document.getElementById('rec-stopped-'+dk);
  if (body) body.hidden = !bulStoppedOpen[dk];
  var ar = btn.querySelector('.rec-stopped-arrow');
  if (ar) ar.textContent = bulStoppedOpen[dk] ? '▾' : '▸';
}

function openRecurringModal(dk) {
  var d = DEPTS[dk];
  var existing = document.getElementById('rec-modal-ov');
  if (existing) existing.remove();
  var ov = document.createElement('div');
  ov.className = 'bov open';
  ov.id = 'rec-modal-ov';
  ov.innerHTML = '<div class="bmod" style="width:420px;">' +
    '<div style="font-size:15px;font-weight:600;margin-bottom:14px;">🔁 Нова постоянна задача — ' + d.label + '</div>' +
    '<label class="fl">Заглавие *</label><input class="fi" id="rec-title" placeholder="напр. Провери наличностите">' +
    '<label class="fl">Описание</label><textarea class="fi fi-desc" id="rec-desc" rows="3" placeholder="Допълнителна информация. Дълъг адрес се скрива така: [Инструкцията](https://…)" oninput="bulAutoGrow(this)" onpaste="bulDescPaste(event)"></textarea>' +
    '<label class="fl">Повтарящи се дни (по избор)</label>' +
    recWeekdaysCheckboxesHtml('rec-weekdays', []) +
    recWindowToggleHtml('rec-window','rec-weekdays', false, []) +
    '<label class="fl">Час (по избор)</label><input type="time" class="fi" id="rec-time">' +
    '<label class="fl">Вид задача</label><select class="fi" id="rec-type">'+taskTypeOptsHtml('info')+'</select>' +
    '<label class="fl">Магазини — остави без избор за ВСИЧКИ</label>' +
    '<select class="fi" id="rec-stores" multiple size="6" style="height:120px;"></select>' +
    '<label class="fl">Групи за докладване</label>' +
    reportGroupsCheckboxesHtml('rec-report-groups', []) +
    '<label class="fl">Свързан таб (по избор)</label>' +
    '<select class="fi" id="rec-linked-module">'+linkedModuleOptsHtml('')+'</select>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">' +
    '<button onclick="var e=document.getElementById(&#39;rec-modal-ov&#39;);if(e)e.remove();" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button data-dk="' + dk + '" onclick="submitRecurring(this.dataset.dk,this)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Добави</button>' +
    '</div></div>';
  document.body.appendChild(ov);
  bulFillStoreMultiSelect('rec-stores', []);
  recWindowBindDays('rec-weekdays','rec-window');
  setTimeout(function(){ var el=document.getElementById('rec-title'); if(el)el.focus(); }, 100);
}
/* Опции за dropdown "повтарящ се ден" — value="" означава "всеки ден" (due_weekday=null) */
/* Multi-select checkbox списък за избор на НЯКОЛКО дни от седмицата (за
   постоянна задача - напр. винаги Пон+Сряд+Пет). selectedIdxs: масив от
   индекси 0=Пон..6=Нед. Празен избор = старото поведение ("Всеки ден", ако
   има час, иначе без конкретен ден) - due_weekdays е ЧИСТО ДОПЪЛНЕНИЕ. */
function recWeekdaysCheckboxesHtml(selId, selectedIdxs){
  selectedIdxs = selectedIdxs || [];
  var h = '<div id="'+selId+'" style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;">';
  DNAMES.forEach(function(name,i){
    var checked = selectedIdxs.indexOf(i)>=0;
    h += '<label style="display:flex;align-items:center;gap:5px;font-size:11.5px;color:#374151;cursor:pointer;">' +
      '<input type="checkbox" value="'+i+'"'+(checked?' checked':'')+' style="width:13px;height:13px;cursor:pointer;">' + name.slice(0,3) +
      '</label>';
  });
  h += '<div style="grid-column:1/-1;font-size:10px;color:#94a3b8;margin-top:2px;">Остави без избор = всеки ден (ако е зададен час)</div>';
  h += '</div>';
  return h;
}
function readRecWeekdaysCheckboxes(selId){
  var wrap = document.getElementById(selId);
  if (!wrap) return [];
  return Array.prototype.slice.call(wrap.querySelectorAll('input[type=checkbox]:checked')).map(function(cb){ return parseInt(cb.value,10); });
}
/* Превключвателят „прозорец" виси на избора на дни: смисъл има само при
   2..6 избрани. Контролата НЕ се крие — стои видима и disabled, с
   обяснение защо (правило 11). */
var REC_DSHORT = ['пон','вто','сря','чет','пет','съб','нед'];
/* КАКВО ЗНАЧИ ТЕКУЩИЯТ ИЗБОР — на думи и с реалните дни (28.09.2026).
   Етикетът на чекбокса описва само ЧЕКНАТОТО състояние; нечекнатото мълчеше, а
   точно то е капанът. РЕВИЗИЯ ГРУПИ отчиташе 2/3 при свършена работа, защото
   беше с три дни и ИЗКЛЮЧЕН прозорец — тоест ТРИ отделни отметки на седмица, а
   не една. През 21–27.09 нито един от 18 обекта не е отметнал и трите дни.
   Редът стои ВИНАГИ — и когато чекбоксът е недостъпен: контрол, който изчезва
   според данните, изглежда като счупен (CLAUDE.md т.11). */
function recWindowNoteText(days, checked){
  var d = (Array.isArray(days)?days:[]).slice().sort(function(a,b){ return a-b; });
  var n = d.length;
  if (n === 0) return 'Сега: без избрани дни — задачата е за ВСЕКИ ден (ако е зададен час). Прозорец не важи.';
  if (n === 1) return 'Сега: 1 отметка — само '+String(DNAMES[d[0]]||'').toLowerCase()+'. Прозорец няма смисъл при един ден.';
  if (n === 7) return 'Сега: 7 отметки — по една за всеки ден. Прозорец не важи при цялата седмица.';
  if (checked) return 'Сега: 1 отметка — срок '+String(DNAMES[d[n-1]]||'').toLowerCase()+', може от '+REC_DSHORT[d[0]]+'.';
  return 'Сега: '+n+' отметки — по една за '+d.map(function(i){ return REC_DSHORT[i]||('?'+i); }).join(', ')+'.';
}
/* dayIdxs е МАСИВЪТ с избраните дни, не броят им: редът долу изписва имената,
   а не само числото. Двата викащи (формата за създаване и за редакция) са в
   този файл и подават масив. */
function recWindowToggleHtml(selId, daysId, checked, dayIdxs){
  var days = Array.isArray(dayIdxs) ? dayIdxs : [];
  var usable = days.length>1 && days.length<7;
  return '<label id="'+selId+'-wrap" style="display:flex;align-items:center;gap:7px;font-size:12.5px;margin-top:6px;'+(usable?'color:#374151;cursor:pointer;':'color:#94a3b8;cursor:not-allowed;opacity:.6;')+'"'+
    (usable?'':' title="Изисква между 2 и 6 избрани дни"')+'>'+
    '<input type="checkbox" id="'+selId+'" data-days="'+daysId+'"'+((checked&&usable)?' checked':'')+(usable?'':' disabled')+
    ' onchange="recWindowToggleChanged(this)" style="width:14px;height:14px;cursor:inherit;">'+
    'Прозорец до последния ден (една отметка за цялата седмица)</label>'+
    '<div id="'+selId+'-note" style="font-size:11px;color:#475569;margin:3px 0 0 21px;">'+
      esc(recWindowNoteText(days, checked&&usable))+'</div>';
}
/* Преоценява достъпността след всяка промяна по дните. Излиза ли изборът от
   2..6, превключвателят се изключва И се размаркира — иначе би останал
   включен с невалидна стойност, която клиентът и без това игнорира. */
function recWindowSyncToggle(selId, daysId){
  var cb = document.getElementById(selId), wrap = document.getElementById(selId+'-wrap');
  if(!cb||!wrap) return;
  var n = readRecWeekdaysCheckboxes(daysId).length;
  var usable = n>1 && n<7;
  cb.disabled = !usable;
  if(!usable) cb.checked = false;
  wrap.style.color = usable ? '#374151' : '#94a3b8';
  wrap.style.cursor = usable ? 'pointer' : 'not-allowed';
  wrap.style.opacity = usable ? '1' : '.6';
  if(usable) wrap.removeAttribute('title'); else wrap.setAttribute('title','Изисква между 2 и 6 избрани дни');
  /* Редът с последицата се преизчислява от ЖИВИТЕ чекбокси — и при промяна по
     дните, и при щракване на самия прозорец. Затова минава оттук, а не от
     onchange на едно от двете места. */
  var note = document.getElementById(selId+'-note');
  if(note) note.textContent = recWindowNoteText(readRecWeekdaysCheckboxes(daysId), cb.checked);
}
function recWindowToggleChanged(cb){ recWindowSyncToggle(cb.id, cb.dataset.days); }
/* Закача се на контейнера с дните, за да не се пише onchange на седем места. */
function recWindowBindDays(daysId, selId){
  var wrap = document.getElementById(daysId);
  if(!wrap) return;
  wrap.addEventListener('change', function(){ recWindowSyncToggle(selId, daysId); });
  recWindowSyncToggle(selId, daysId);
}
/* Стойността за запис. Връща false, ако изборът на дни не позволява прозорец
   — така невалидна комбинация не стига до базата. */
function readRecWindow(selId, daysId){
  var cb = document.getElementById(selId);
  if(!cb||!cb.checked) return false;
  var n = readRecWeekdaysCheckboxes(daysId).length;
  return n>1 && n<7;
}
function recurringDueLabel(t){
  /* Прозорец: „Пон–Сря до 16:00" — тире, не плюс. Плюсът чете като три
     отделни задължения, а тук денят е един, с разрешено по-рано. */
  if(recurringIsWindow(t)){
    var w=recurringWindowIdxs(t);
    return DNAMES[w[0]].slice(0,3)+'–'+DNAMES[w[w.length-1]].slice(0,3)+(t.due_time?(' до '+t.due_time):'');
  }
  if(t.due_weekdays && t.due_weekdays.length){
    var names = t.due_weekdays.slice().sort(function(a,b){return a-b;}).map(function(i){return DNAMES[i].slice(0,3);}).join('+');
    return names + (t.due_time ? (' до '+t.due_time) : '');
  }
  var hasWeekday = t.due_weekday!==null && t.due_weekday!==undefined;
  if(!hasWeekday){
    return t.due_time ? ('Всеки ден до '+t.due_time) : '';
  }
  var dayName = DNAMES[t.due_weekday]||'';
  return dayName + (t.due_time ? (' до '+t.due_time) : '');
}
/* Постоянна задача с НЯКОЛКО избрани дни (due_weekdays) - изпълнението е
   истински обвързано с конкретния ден/седмица (completion_date), огледално
   на многодневните обикновени задачи.
   ВСЯКА постоянна задача е date-scoped, вкл. единично-дневните (старо поле
   due_weekday) и "всеки ден" (без due_weekday/due_weekdays) - иначе
   изпълнението се записва с completion_date=null и задачата остава
   "изпълнена" завинаги, вместо да се нулира на всяко следващо явяване. */
/* ─── ПРОЗОРЕЦ ЗА ИЗПЪЛНЕНИЕ ────────────────────────────────
   due_window превключва смисъла на due_weekdays: последният ден е СРОК,
   предходните са „разрешено по-рано", и ЕДНА отметка където и да е в
   прозореца затваря задачата за цялата седмица — един елемент в
   статистиката, не N. Без него [0,1,2] са три отделни задължения: три
   чекбокса, три отмятания, три пъти в знаменателя. „Справка до сряда",
   свършена в понеделник, е свършена.
   Смисъл има само при 2..6 избрани дни: при 0 или 1 няма какво да е
   „по-рано", а при всичките 7 задачата е „всеки ден" (така е зададен
   „Вечерен оборот"). Извън този диапазон стойността се ИГНОРИРА, вместо
   поведението да се промени мълчаливо. */
/* ═══ ПРОЗОРЕЦ ЗА ИЗПЪЛНЕНИЕ — ОБЩОТО ЗА ДВАТА ВИДА ЗАДАЧИ ═════════════════
   От 01.10.2026 прозорец има и ЕДНОКРАТНАТА задача с няколко дни
   (bulletin_tasks.due_window), не само постоянната. Решението кое е прозорец и
   кое отмятане го затваря е ЕДНО и живее тук; двата вида само подават своите
   дати. Копие на логиката щеше да се разминe — точно както се разминаха
   списъците с изключени обекти и „Регионален". */
/* Прозорец има смисъл само при 2..6 дни: при 0 или 1 няма какво да е „по-рано",
   а при всичките 7 задачата е „всеки ден". Извън диапазона стойността се
   ИГНОРИРА, вместо поведението да се смени мълчаливо — така ред, дошъл от ръчен
   SQL или от огледалото, не мени нищо. */
function winActive(flag, dates){
  if(!flag) return false;
  var n=(dates||[]).length;
  return n>1 && n<7;
}
/* Отмятането, което ЗАТВАРЯ прозореца: първото „done" за този обект, чийто
   completion_date е В набора. Наборът, не един ден — completion_date носи
   реалния ден на щракване и той може да е всеки от прозореца. */
/* ВНИМАНИЕ: тук НАРОЧНО остава само 'done'. Съблазнително е да се добави и
   'not_applicable', та прозорецът да се затваря и от заявката — но стойността
   на тази функция се чете като „изпълнено" (`winComp ? true : …` в шест
   рендера) и заявката веднага би излязла отметната. „Не се отнася" се пита
   ОТДЕЛНО, през bulNaComp(), чийто набор дати е по-широк (целия прозорец,
   целия период, всички дни) и затова затваря същото, без да лъже брояча. */
function winClosingComp(comps, idField, itemId, store, dates){
  if(!store||!dates||!dates.length) return null;
  var found=null;
  (comps||[]).forEach(function(c){
    if(found) return;
    if(c[idField]===itemId && c.store_name===store && c.status==='done' &&
       dates.indexOf(c.completion_date||'')>=0) found=c;
  });
  return found;
}

/* ═══ „🚫 НЕ СЕ ОТНАСЯ ЗА НАС" (task_completions.status='not_applicable') ══
   01.10.2026. Обект, който физически няма стелажа/дисплея/стоката, го заявява
   с причина и ИЗЛИЗА ОТ ЗНАМЕНАТЕЛЯ — нито изпълнил, нито пропуснал.

   ЕДИН РЕД ВАЖИ ЗА ЦЯЛАТА ЗАДАЧА за този обект, не за отделен ден (решение А):
     · еднократна с няколко дни → всички дни;
     · с прозорец              → целият прозорец;
     · многоседмична           → целият период;
     · постоянна               → СЕДМИЦАТА на реда, симетрично на отметката.

   ДАТАТА В РЕДА Е ДЕНЯТ НА ЗАЯВЯВАНЕТО, не ден на задачата. Това не е
   дребност: първият опит даваше на реда ПЪРВИЯ ден от задачата и при
   многодневна bulDateLockReason() го отхвърляше като минал — модалът просто
   не се отваряше. Денят на заявяването има и втора полза: заключването по
   дата работи естествено (днес никога не е заключен), а отмяната „само днес"
   е дословно същото правило като при отметката.

   Следствието е, че търсенето НЕ може да е по набора дати на задачата.
   Затова:
     · еднократна (вкл. многодневна, с прозорец, многоседмична) → кой да е ред
       за (задача, обект). Еднократната задача живее в ЕДИН бюлетин, тоест
       няма втора седмица, в която същият ред да значи друго;
     · постоянна → ред, чиято дата пада В ПОКАЗАНАТА седмица. Тя се явява
       всяка седмица и заявка от минала седмица не бива да важи за тази.

   Защо не нова колона: comment вече се чете и показва навсякъде, а CHECK-ът в
   базата го прави задължителен (мин. 5 знака). Виж
   task-completion-not-applicable-schema.sql. */
function bulNaDeclareDate(){ return bulTodayISO(); }
/* Заявката за (задача, обект) — или null. kind: 'regular' | 'recurring'. */
function bulNaComp(kind, t, store, weekArr){
  if(!t||!store) return null;
  var lo=null, hi=null;
  if(kind==='recurring'){
    if(!weekArr||!weekArr.length) return null;
    lo=toLocalISO(weekArr[0]); hi=toLocalISO(weekArr[weekArr.length-1]);
  }
  var arr = kind==='recurring' ? recurringComps : bulComps;
  var f   = kind==='recurring' ? 'recurring_task_id' : 'task_id';
  var found = null;
  arr.forEach(function(c){
    if(found) return;
    if(String(c[f])!==String(t.id) || c.store_name!==store) return;
    if(c.status!=='not_applicable') return;
    if(lo){
      var cd=String(c.completion_date||'').slice(0,10);
      if(!cd || cd<lo || cd>hi) return;
    }
    found=c;
  });
  return found;
}
/* Седмицата на ПОКАЗАНИЯ бюлетин — удобството за извикващите, които нямат
   weekArr под ръка. Без бюлетин връща празно и bulNaComp мълчи. */
function bulWeekArr(){ return curBul ? weekDays(curBul.week_number, curBul.year) : []; }
/* Сивият етикет. Причината е в title, защото редът в календара е тесен, а
   самата причина е свободен текст — може да е цяло изречение. */
function bulNaBadgeHtml(comp){
  if(!comp) return '';
  var why = String(comp.comment||'').trim();
  return '<span title="'+escAttr(why||'без причина')+'" style="font-size:9.5px;font-weight:700;padding:1px 7px;border-radius:20px;background:#f1f5f9;color:#64748b;border:1px solid #e2e8f0;white-space:nowrap;cursor:help;">🚫 Не се отнася</span>';
}
/* „🚫 Не се отнася: Троян — няма такъв стелаж" за ОФИСА. */
function bulNaLineHtml(comp){
  if(!comp) return '';
  var why = String(comp.comment||'').trim();
  return '<div style="font-size:10px;color:#64748b;margin-top:2px;">🚫 Не се отнася'+
    (why?(' — '+esc(why)):'')+'</div>';
}
/* Бутоните на ОБЕКТА: „🚫 Не се отнася" или „↩ Отмени заявката". Едно място,
   защото четири изгледа ги показват (блок по отдел, панел на обекта, постоянни
   задачи, „План за деня") и пета разлика между тях не е нужна никому.
   cdate е денят, с който се ЗАПИСВА заявката; при отмяна се ползва датата на
   самия ред, защото точно по нея се трие.
   Автоматичната задача не получава бутон: състоянието ѝ идва от данните, а не
   от твърдение — същото правило като при „⏱ Отложи". */
/* ═══ ЗАБРАНА НА „⏱ Отложи" / „🚫 Не се отнася" ПО ПОСТОЯННА ЗАДАЧА ═══════
   Решение на Тенчо 28.10.2026, вариант А (по писмото на Миглена от 21.10 за
   РЕВИЗИЯ ГРУПИ: „всеки може да си отложи както на него му харесва").
   recurring_tasks.allow_postpone / allow_not_applicable — ОБЩИ за всички
   седмици, като store_hints: НЕ са в RECURRING_CONTENT_FIELDS и се пишат с
   PATCH върху recurring_tasks, не през версиите. Липсваща стойност = true.
   Вече отложеното / заявеното НЕ се пипа — забраната спира само нови.
   От 28.10.2026 (bul-allow-postpone-oneoff) същите две колони ги има и в
   bulletin_tasks. Там се пишат от формата на задачата (нова / ✏️), не с
   отметки в реда: еднократната има пълна форма, а постоянната — версии. */
var BUL_ALLOW_OFF_MSG = {
  postpone: 'Отлагането на тази задача е изключено от офиса',
  na: '„Не се отнася" за тази задача е изключено от офиса'
};
function bulRecTaskById(id){
  var f = function(x){ return x && String(x.id)===String(id); };
  return (recurringAll||[]).find(f) || (recurringTasks||[]).find(f) || null;
}
/* Еднократната — от бюлетина на седмицата или от дотеглените пренесени. */
function bulAllowTaskById(kind, id){
  if(kind==='recurring') return bulRecTaskById(id);
  var f = function(x){ return x && String(x.id)===String(id); };
  return (bulTasks||[]).find(f) || (bulCarriedTasks||[]).find(f) || null;
}
function bulRecAllows(kind, t, what){
  if(!t) return true;
  return what==='na' ? t.allow_not_applicable!==false : t.allow_postpone!==false;
}
/* Защитата във функциите — за отворен стар таб, в който бутонът още стои. */
function bulRecBlocked(kind, taskId, what){
  if(bulRecAllows(kind, bulAllowTaskById(kind||'regular', taskId), what)) return false;
  toast(BUL_ALLOW_OFF_MSG[what], '#d97706');
  return true;
}
/* Офисът: знак „🔒" в реда (за всички глобални) + двете отметки (canEdit).
   tagsOnly — за еднократната: отметките ѝ са във формата. */
function bulAllowHtml(t, tagsOnly){
  /* „Само за информация" няма нито отлагане, нито „Не се отнася" — няма и какво да се забрани. */
  if(!bulSeesAll() || !t || taskIsNotice(t)) return '';
  var noPp = t.allow_postpone===false, noNa = t.allow_not_applicable===false;
  var h = '';
  if(noPp || noNa){
    var tag = function(s){ return '<span style="font-size:9.5px;font-weight:700;padding:1px 7px;border-radius:20px;background:#f1f5f9;color:#64748b;border:1px solid #e2e8f0;white-space:nowrap;">'+s+'</span>'; };
    h += '<div class="bul-allow-tags" style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">'+
      (noPp ? tag('🔒 без отлагане') : '') + (noNa ? tag('🔒 без „Не се отнася"') : '') + '</div>';
  }
  if(canEdit() && !tagsOnly){
    var cb = function(field, on, label){
      return '<label style="display:inline-flex;align-items:center;gap:4px;font-size:10px;color:#475569;cursor:pointer;">'+
        '<input type="checkbox" class="bul-allow-cb" data-rtid="'+t.id+'" data-field="'+field+'"'+(on?' checked':'')+' onchange="bulAllowToggle(this)" style="width:12px;height:12px;cursor:pointer;">'+label+'</label>';
    };
    h += '<div class="bul-allow-edit" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px;">'+
      cb('allow_postpone', !noPp, 'Обектът може да отлага') +
      cb('allow_not_applicable', !noNa, 'Обектът може да маркира „Не се отнася"') + '</div>';
  }
  return h;
}
/* Формата на ЕДНОКРАТНАТА задача (нова и ✏️): двете отметки, включени по
   подразбиране; стар запис без полетата = включени. „Само за информация" —
   без отметки (скрити), записват се като true. */
function bulAllowFieldHtml(prefix, t){
  var pp = !(t && t.allow_postpone===false), na = !(t && t.allow_not_applicable===false);
  var hide = !!(t && taskIsNotice(t));
  var cb = function(id, on, label){
    return '<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:#475569;cursor:pointer;margin-top:4px;">'+
      '<input type="checkbox" id="'+id+'"'+(on?' checked':'')+' style="width:14px;height:14px;cursor:pointer;">'+label+'</label>';
  };
  return '<div id="'+prefix+'-allow-wrap" style="margin-top:6px;'+(hide?'display:none;':'')+'">'+
    cb(prefix+'-allow-pp', pp, 'Обектът може да отлага') +
    cb(prefix+'-allow-na', na, 'Обектът може да маркира „Не се отнася"') + '</div>';
}
function bulAllowFieldToggle(prefix){
  var w = document.getElementById(prefix+'-allow-wrap'), s = document.getElementById(prefix+'-type');
  if(w) w.style.display = (s && s.value==='notice') ? 'none' : '';
}
function bulAllowFieldRead(prefix, body){
  var s = document.getElementById(prefix+'-type');
  var notice = !!(s && s.value==='notice');
  var pp = document.getElementById(prefix+'-allow-pp'), na = document.getElementById(prefix+'-allow-na');
  body.allow_postpone = notice || !pp || !!pp.checked;
  body.allow_not_applicable = notice || !na || !!na.checked;
  return body;
}
function bulAllowToggle(cb){
  var rtid = cb.dataset.rtid, field = cb.dataset.field;
  if(field!=='allow_postpone' && field!=='allow_not_applicable') return;
  var val = !!cb.checked;
  if(!canEdit()){ cb.checked = !val; toast('Нямаш права за това действие','#dc2626'); return; }
  var patch = {}; patch[field] = val;
  var fail = function(msg){ cb.checked = !val; toast('Грешка при запис: '+msg,'#dc2626'); };
  sbPatch('recurring_tasks','id=eq.'+rtid, patch).then(function(res){
    if(!res || !res.ok){ fail(sbErrMsg(res)); return; }
    (recurringTasks||[]).forEach(function(x){ if(String(x.id)===String(rtid)) x[field] = val; });
    bulSyncBaseRow(rtid, patch);
    renderBulletin();
    toast(val ? '✅ Разрешено на обектите' : '🔒 Забранено на обектите');
  }).catch(function(e){ fail((e && e.message) || 'мрежова грешка'); });
}
function bulNaBtnHtml(kind, t, cdate, naComp){
  if(bulSeesAll()||!t||taskIsNotice(t)) return '';
  var lockKey = kind==='recurring' ? (t.linked_module||'') : bulTaskLinkKey(t);
  if(bulAutoLocked(lockKey)) return '';
  var k = kind==='recurring' ? 'recurring' : 'regular';
  if(naComp){
    var ncd = String(naComp.completion_date||'').slice(0,10);
    return '<button data-task-id="'+t.id+'" data-cdate="'+ncd+'" onclick="cancelNotApplicable(this.dataset.taskId,\''+k+'\',this.dataset.cdate||null)" style="border:1px solid #e2e8f0;background:#f8fafc;color:#64748b;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;white-space:nowrap;">↩ Отмени заявката</button>';
  }
  /* Забранено от офиса — нова заявка няма. Вече заявената (горе) си остава
     с „↩ Отмени заявката". */
  if(!bulRecAllows(k, t, 'na')) return '';
  return '<button data-task-id="'+t.id+'" data-cdate="'+(cdate||'')+'" onclick="openNotApplicableModal(this.dataset.taskId,\''+k+'\',this.dataset.cdate||null)" style="border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;white-space:nowrap;">🚫 Не се отнася</button>';
}
/* ВСИЧКИ заявки за една задача — за ОФИСА. Той не вижда един обект, а всичките,
   затова му трябва списък, а не бадж: „🚫 Не се отнася (2)" и под него кой и
   защо. Без причината редът е безполезен — тя е цялата стойност на фийчъра.
   Обхватът е същият като на bulNaComp, само че без филтър по обект. */
function bulNaCompsFor(kind, t, weekArr){
  if(!t) return [];
  var lo=null, hi=null;
  if(kind==='recurring'){
    if(!weekArr||!weekArr.length) return [];
    lo=toLocalISO(weekArr[0]); hi=toLocalISO(weekArr[weekArr.length-1]);
  }
  var arr = kind==='recurring' ? recurringComps : bulComps;
  var f   = kind==='recurring' ? 'recurring_task_id' : 'task_id';
  return (arr||[]).filter(function(c){
    if(String(c[f])!==String(t.id)) return false;
    if(c.status!=='not_applicable') return false;
    if(!isReportableStore(c.store_name)) return false;
    if(lo){
      var cd=String(c.completion_date||'').slice(0,10);
      if(!cd || cd<lo || cd>hi) return false;
    }
    return true;
  });
}
/* Блокът за офиса под задачата. „↩ Върни" е само за canEdit() и минава през
   потвърждение — редът на обекта се изтрива заедно с причината, която той е
   написал. */
function bulNaOfficeHtml(kind, t, weekArr){
  if(!bulSeesAll()||!t||taskIsNotice(t)) return '';
  var rows = bulNaCompsFor(kind, t, weekArr);
  if(!rows.length) return '';
  var k = kind==='recurring' ? 'recurring' : 'regular';
  var h = '<div style="font-size:10px;color:#64748b;margin-top:3px;">🚫 Не се отнася ('+rows.length+'):</div>';
  rows.forEach(function(c){
    var why = String(c.comment||'').trim();
    var cd = String(c.completion_date||'').slice(0,10);
    h += '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:10px;color:#64748b;margin-top:2px;padding-left:8px;">'+
      '<span style="font-weight:600;">'+esc(c.store_name)+'</span>'+
      '<span>— '+esc(why||'без причина')+'</span>'+
      (cd?'<span style="color:#94a3b8;">· '+bulDM(cd)+'</span>':'');
    if(canEdit()){
      h += '<button data-task-id="'+t.id+'" data-store="'+escAttr(c.store_name)+'" data-cdate="'+cd+'" '+
        'onclick="bulNaReturn(\''+k+'\',this.dataset.taskId,this.dataset.store,this.dataset.cdate||null)" '+
        'style="border:1px solid #e2e8f0;background:#fff;color:#64748b;border-radius:4px;padding:1px 6px;font-size:9.5px;cursor:pointer;white-space:nowrap;">↩ Върни</button>';
    }
    h += '</div>';
  });
  return h;
}
/* Клетката вместо чекбокс, когато заявката е налице — чекбоксът би значел
   „може да се отметне", а точно това не важи. Правило 11: контролата не
   изчезва безследно, а се заменя с обяснение. */
function bulNaBoxHtml(comp){
  var why = String((comp&&comp.comment)||'').trim();
  return '<div style="width:16px;flex-shrink:0;margin-top:2px;text-align:center;font-size:12px;color:#94a3b8;cursor:help;" title="'+
    escAttr('Не се отнася за обекта'+(why?(' — '+why):''))+'">🚫</div>';
}
/* ═══ ПРОЗОРЕЦ НА ЕДНОКРАТНА ЗАДАЧА ════════════════════════════════════════
   notice няма отметка, тоест прозорец не ѝ значи нищо; многоседмичната има свой
   механизъм (ЕДИН ден срок + spans_from) и CHECK-ът в базата не допуска двете
   заедно. И двете се отрязват ТУК, за да не се пита на всяко място надолу. */
function taskIsWindow(t){
  if(!t||taskIsNotice(t)||taskSpansWeeks(t)) return false;
  return winActive(t.due_window, taskDueDates(t));
}
function taskWindowDates(t){
  return taskIsWindow(t) ? taskDueDates(t).slice().sort() : [];
}
function taskWindowDeadline(t){
  var d=taskWindowDates(t); return d.length ? d[d.length-1] : null;
}
function taskWindowComp(t,store){
  if(!taskIsWindow(t)) return null;
  return winClosingComp(bulComps,'task_id',t.id,store,taskWindowDates(t));
}
/* Датата, с която се отмята от блока по отдел: днес, ако е В прозореца (тогава
   bulDateLockReason я отключва), иначе срокът — така заключването само казва
   „още не е настъпил"/„приключил", вместо да отвори отмятане извън прозореца.
   Огледално на recurringWindowCheckDate(). */
function taskWindowCheckDate(t){
  var d=taskWindowDates(t);
  if(!d.length) return null;
  var td=bulTodayISO();
  return d.indexOf(td)>=0 ? td : d[d.length-1];
}
function recurringIsWindow(t){
  return !!t && winActive(t.due_window, recurringWindowIdxs(t));
}
function recurringWindowIdxs(t){
  return ((t&&t.due_weekdays)||[]).slice().sort(function(a,b){return a-b;});
}
function recurringWindowDeadlineIdx(t){
  var d=recurringWindowIdxs(t); return d.length?d[d.length-1]:null;
}
/* Датите на прозореца в подадената седмица. weekArr е [Пон..Нед]. */
function recurringWindowDatesInWeek(t,weekArr){
  if(!recurringIsWindow(t)||!weekArr) return [];
  return recurringWindowIdxs(t).map(function(i){ return toLocalISO(weekArr[i]); });
}
/* Същото, но за седмицата на КОНКРЕТНА дата. Смята се от понеделника ѝ, не
   през weekNum/година — така няма разминаване между ISO седмица и
   календарна година около Нова година. */
function recurringWindowDatesForDate(t,d){
  if(!recurringIsWindow(t)) return [];
  var mon=new Date(d.getFullYear(),d.getMonth(),d.getDate());
  mon.setDate(mon.getDate()-((mon.getDay()+6)%7));
  return recurringWindowIdxs(t).map(function(i){
    var x=new Date(mon); x.setDate(mon.getDate()+i); return toLocalISO(x);
  });
}
/* Отмятането, което затваря прозореца за тази седмица, или null. */
function recurringWindowComp(t,store,weekArr){
  if(!recurringIsWindow(t)) return null;
  return winClosingComp(recurringComps,'recurring_task_id',t.id,store,
                        recurringWindowDatesInWeek(t,weekArr));
}
/* Датата, с която прозоречна задача се отмята от блока „Постоянни задачи":
   днес, ако е В прозореца (тогава bulDateLockReason я отключва), иначе
   срокът — така самото заключване казва „още не е настъпил"/„приключил",
   вместо да отвори отмятане извън прозореца. */
function recurringWindowCheckDate(t,weekArr){
  var dates=recurringWindowDatesInWeek(t,weekArr);
  if(!dates.length) return null;
  var td=bulTodayISO();
  return dates.indexOf(td)>=0 ? td : dates[dates.length-1];
}
/* Редът „Срок" за прозоречна еднократна задача. Срокът е ПОСЛЕДНИЯТ ден, не
   датата за отмятане (taskWindowCheckDate може да е днес) — иначе редът би
   казвал „Срок: днес (Днес!)" на всеки ден от прозореца. Вторият ред изписва
   самия прозорец: без него задачата чете като еднодневна и целият смисъл на
   фийчъра е невидим за обекта, който я изпълнява. */
function taskWindowDueLineHtml(t, doneComp){
  var dates=taskWindowDates(t);
  if(!dates.length) return '';
  return bulDueLineHtml(dates[dates.length-1], doneComp||null, ' ⚠️')+
    '<div style="font-size:10px;color:#7c3aed;margin-top:2px;">⏳ Прозорец '+taskDueLabel(t)+
    ' — една отметка за целия период'+
    (doneComp?(' · изпълнена на '+bulDM(doneComp.completion_date)):'')+'</div>';
}
/* Атрибути за вече затворен прозорец: отметнат и заключен на ВСЕКИ ден от
   прозореца, с датата на реалното изпълнение в title. */
/* ОТ 10.11.2026 (решение на Тенчо, bul-window-untick): докато прозорецът е
   ОТВОРЕН (днес между първия и последния му ден), ОБЕКТЪТ може сам да махне
   СВОЯТА отметка — грешен файл/коментар — и да отметне наново. Повод:
   Търговище и Враца 09–10.11, трите пъти отметката се триеше с SQL.
   След последния ден — заключена, както досега. Автоматичните модули — винаги
   заключени (състоянието им идва от данните). Офисът — без промяна.
   data-wcdate носи completion_date на ЗАТВАРЯЩИЯ ред: махането трие него, не
   „днешния" (data-cdate е датата за НОВО отмятане — днес или срокът).
   Извикване само с comp (стар път) → заключено. */
function winUntickDates(comp, kind, t){
  if(!comp||!t||!comp.completion_date) return [];
  if(kind==='recurring') return recurringWindowDatesForDate(t, new Date(String(comp.completion_date).slice(0,10)+'T00:00:00'));
  return taskWindowDates(t);
}
function winUntickable(comp, kind, t){
  if(!kind||!t||!comp) return false;
  if(bulSeesAll()||bulReadOnly()) return false;
  var lockKey = kind==='recurring' ? (t.linked_module||'') : bulTaskLinkKey(t);
  if(bulAutoModuleOf(lockKey)) return false;
  var d = winUntickDates(comp, kind, t);
  if(!d.length) return false;
  var td = bulTodayISO();
  return td>=d[0] && td<=d[d.length-1];
}
function winDoneAttr(comp, kind, t){
  if(winUntickable(comp, kind, t)){
    var d = winUntickDates(comp, kind, t);
    var cd = String(comp.completion_date).slice(0,10);
    return ' data-wcdate="'+cd+'" data-wfirst="'+d[0]+'" data-wlast="'+d[d.length-1]+'" title="'+
      escAttr('Изпълнена на '+bulDM(cd)+' — можете да я махнете до '+bulDM(d[d.length-1])+', ако трябва да смените файла')+'"';
  }
  return ' disabled title="Изпълнена на '+esc(fmtDate(comp.completion_date))+'"';
}
function winDoneStyle(comp, kind, t){
  return winUntickable(comp, kind, t) ? '' : 'opacity:.45;cursor:not-allowed;';
}
/* Втората защита за махането (огледално на bulLockRejected): прозорецът от
   атрибутите трябва да е още отворен — стар таб от вторник, отворен в сряда,
   не бива да трие. Кликът тук винаги е махане (чекбоксът е отметнат). */
function bulWinUntickRejected(cb){
  var ds=(cb&&cb.dataset)||{};
  var td=bulTodayISO(), am=bulAutoModuleOf(ds.linked||null), why=null;
  if(am) why=bulLockLabel(am.reason);
  else if(!ds.wfirst||!ds.wlast||td<ds.wfirst||td>ds.wlast) why='Прозорецът е приключил';
  if(!why) return false;
  cb.checked=!cb.checked;
  toast(why,'#d97706');
  return true;
}
/* Постоянна задача с НЯКОЛКО избрани дни, които са ОТДЕЛНИ задължения.
   Прозоречната задача НЕ е такава — тя има едно състояние и минава по
   единично-дневния път навсякъде (календар, блок, печат). */
function recurringIsMultiDay(t){ return !recurringIsWindow(t) && recTaskWeekdays(t).length>1; }
function recurringIsDateScoped(t){ return true; }
function recurringIsDueOnWeekday(t,weekdayIdx){
  if(t.due_weekdays && t.due_weekdays.length) return t.due_weekdays.indexOf(weekdayIdx)>=0;
  if(t.due_weekday===null||t.due_weekday===undefined){
    return !!t.due_time; /* "всеки ден" - важи за всеки делничен ден */
  }
  return t.due_weekday===weekdayIdx;
}
/* За ОТЧЕТИТЕ: прозоречна задача се явява ВЕДНЪЖ — в деня на срока.
   Календарът пази recurringIsDueOnWeekday(), защото там чекбоксът стои на
   всеки ден от прозореца; отчетът брои единици работа, а те са една. */
function recurringReportDueOnWeekday(t,weekdayIdx){
  if(recurringIsWindow(t)) return weekdayIdx===recurringWindowDeadlineIdx(t);
  return recurringIsDueOnWeekday(t,weekdayIdx);
}
function recurringIsDueToday(t){
  var jsDay=new Date().getDay(); /* 0=Нед,1=Пон...6=Съб */
  var idx=jsDay===0?6:jsDay-1; /* превръщаме в 0=Пон..5=Съб,6=Нед */
  return recurringReportDueOnWeekday(t, idx);
}

function submitRecurring(dk, btn) {
  var title = (document.getElementById('rec-title').value||'').trim();
  if (!title) { toast('Въведи заглавие','#dc2626'); return; }
  /* „+ Добави" се показва само в текущата и бъдещ бюлетин; тази проверка е
     за извикване отдругаде. */
  if (!bulIsCurrentOrFuture()) { toast('Промени по постоянните задачи — само от текущата и бъдещите седмици','#d97706'); return; }
  var desc = document.getElementById('rec-desc').value||'';
  var weekdays = readRecWeekdaysCheckboxes('rec-weekdays');
  var due_weekday = weekdays.length ? weekdays[0] : null; /* първия избран - обратна съвместимост */
  var due_time = document.getElementById('rec-time').value || null;
  var taskType = document.getElementById('rec-type').value||'info';
  var stores = bulReadStoreMultiSelect('rec-stores');
  var reportGroups = readReportGroupsCheckboxes('rec-report-groups');
  var linkedModule = (document.getElementById('rec-linked-module')||{}).value||null;
  if (btn) btn.disabled = true;
  /* Периодът — от max(показаната, текущата) седмица. active=true само ако
     вече е започнал; бъдещ → false до понеделника (крон). */
  var cur = recurringMondayOf(new Date()), shown = bulWeekMonday();
  var from = shown > cur ? shown : cur;
  bulRevConfirm(linkedModule === 'rev-schedule', {taskId:null, payload:{linked_module:linkedModule}, monday:from, scope:'forward'}, function(weeks){
  /* sbPostReturn — трябва id-то за периода. */
  sbPostReturn('recurring_tasks',{department:dk,title:title,description:desc,active:bulActiveFrom(from),sort_order:recurringTasks.length,due_weekday:due_weekday,due_weekdays:weekdays.length?weekdays:null,due_window:readRecWindow('rec-window','rec-weekdays'),due_time:due_time,task_type:taskType,target_stores:stores.length?stores:null,report_groups:reportGroups.length?reportGroups:null,linked_module:linkedModule||null}).then(function(r){
    if (!r.ok) { toast('Грешка','#dc2626'); if (btn) btn.disabled = false; return; }
    var el = document.getElementById('rec-modal-ov');
    if (el) el.remove();
    /* Задача без период се води по кеша active и би се появила във ВСЯКА
       стара седмица — затова провалът тук е червен, не тих. */
    var newId = r.row && r.row.id;
    var periodP = newId
      ? sbPost('recurring_task_periods',{recurring_task_id:newId,from_monday:from,to_monday:null,created_by:bulActor()})
      : Promise.resolve({ok:false,error:{message:'сървърът не върна id на задачата'}});
    return periodP.then(function(pr){
      if (!pr || pr.ok === false) toast('Задачата е добавена, но периодът ѝ НЕ е записан: '+sbErrMsg(pr)+' — обновено','#dc2626');
      else toast('✅ Постоянната задача е добавена!');
      finishNewRecurring(weeks);
      if (linkedModule === 'rev-schedule') bulRevSync(weeks);
    });
  });
  }, function(){ if (btn) btn.disabled = false; });
  function finishNewRecurring(offWeeks) {
    /* Push само ако бюлетинът, от който е добавена, е публикуван И периодът
       ѝ вече е започнал. Бъдещ период (from > текущия понеделник) — без push:
       задачата още не важи, а при публикуване на бюлетина ѝ ръчният push
       „📰 Бюлетин публикуван" покрива всичко. */
    /* Тази седмица се изключва по графика → обектите няма да я видят. */
    var wkNow=recurringSkipWeekOf(new Date(from+'T00:00:00'));
    var offNow=(offWeeks||[]).indexOf(wkNow.year+'-'+wkNow.week)>=0;
    if(bulIsPublished() && from<=cur && !offNow && typeof pushNewBulletinTask==='function'){
      pushNewBulletinTask(title, stores.length?stores:null);
    }
    bulFetchRecurring().then(renderBulletin);
  }
}

/* ═══ СЪДЪРЖАНИЕ ПО СЕДМИЦИ — ЗАПИС (recurring_task_versions) ═══════════
   Редакцията на постоянна задача вече НЕ пипа реда в recurring_tasks: той
   остава историята: седмица без версия се чете от него. Пише се версия за
   седмицата на показания бюлетин (W), по два пътя — виж
   recurring-task-versions-schema.sql.

   Заявките вървят ЕДНА СЛЕД ДРУГА, не наведнъж: отвореният период се
   затваря (или трие) ПРЕДИ да се отвори новият, иначе rtv_open_uq връща 409.
   Първата провалена спира веригата и грешката стига до потребителя — тихо
   половин запис е по-лошо от нищо. */
/* recurringTasks може да е КОПИЕ на реда (когато има версия за седмицата) —
   виж recurringApplyVersion() в shared.js. Полетата, които НЕ са седмични
   (sort_order, attachments), се пишат и в recurringAll: оттам ги четат
   „днешната" седмица (collectTodayDeadlineItems) и секцията „Спрени". */
function bulSyncBaseRow(id, patch){
  var base=(recurringAll||[]).find(function(x){ return String(x.id)===String(id); });
  if(base) Object.assign(base, patch);
}
function bulVerTo(v){ return (v && v.to_monday !== null && v.to_monday !== undefined) ? v.to_monday : null; }
function bulTaskVersions(taskId){
  return (recurringVersions||[]).filter(function(v){ return v && String(v.recurring_task_id)===String(taskId); });
}
/* Версията, която покрива W — при няколко печели най-късният from_monday
   (същото правило като recurringVersionForWeek в shared.js). */
function bulVersionCovering(taskId, W){
  var list = bulTaskVersions(taskId).filter(function(v){
    return v.from_monday <= W && (bulVerTo(v)===null || bulVerTo(v) >= W);
  }).sort(function(a,b){ return a.from_monday < b.from_monday ? -1 : 1; });
  return list.length ? list[list.length-1] : null;
}
/* Само полетата на съдържанието — от версия или от базовия ред. */
function bulContentOf(src){
  var out = {};
  RECURRING_CONTENT_FIELDS.forEach(function(f){ out[f] = src ? (src[f]===undefined?null:src[f]) : null; });
  return out;
}
function bulVersionRow(taskId, from, to, content){
  return Object.assign({ recurring_task_id: taskId, from_monday: from, to_monday: to, created_by: bulActor() }, content);
}
function bulRunOps(ops){
  return ops.reduce(function(chain, fn){
    return chain.then(function(prev){
      if (prev && prev.ok === false) return prev;   /* първата грешка спира */
      return fn();
    });
  }, Promise.resolve({ok:true}));
}
/* scope: 'one' (само седмицата W) или 'forward' (от W нататък).
   ДО 28.09.2026 обхватът се извеждаше от сравнението W срещу текущата седмица и
   потребителят не избираше нищо. Следствие: постоянна поправка от ТЕКУЩАТА
   седмица беше невъзможна — записваше се версия само за нея И опашка със
   СТАРОТО съдържание, тоест поправката се самоизтриваше след седем дни, без
   предупреждение. Ударено на живо при РЕВИЗИЯ ГРУПИ. Обратното също липсваше:
   еднократно изключение за БЪДЕЩА седмица.
   Двата клона отдолу и преди бяха написани общо — нищо в тях не зависи от това
   дали W е текущата седмица. Промяната е само в това КОЙ ги избира.
   Липсващ scope пази ДОСЛОВНО старото поведение: така стари викащи и тестове,
   които подават три аргумента, не се чупят. */
function bulSaveRecurringContent(taskId, payload, W, scope){
  var C = recurringMondayOf(new Date());
  if (W < C) return Promise.resolve({ok:false, error:{message:'минала седмица'}});
  if (scope !== 'one' && scope !== 'forward') scope = (W > C) ? 'forward' : 'one';
  var ops = [];
  var cov = bulVersionCovering(taskId, W);
  if (scope === 'forward') {
    /* „От W нататък": по-късните версии се заместват — трият се. Версия,
       която покрива W и е започнала ПРЕДИ нея, се затваря на W−7; така
       предишната редакция остава за седмиците преди W. */
    bulTaskVersions(taskId).forEach(function(v){
      if (v.from_monday >= W) ops.push(function(){ return sbDelete('recurring_task_versions','id=eq.'+v.id); });
    });
    if (cov && cov.from_monday < W) {
      ops.push(function(){ return sbPatch('recurring_task_versions','id=eq.'+cov.id,{to_monday: bulShiftMonday(W,-7)}); });
    }
    ops.push(function(){ return sbPost('recurring_task_versions', bulVersionRow(taskId, W, null, payload)); });
    return bulRunOps(ops);
  }
  /* „Само седмицата W" — за ПРОИЗВОЛНО W >= C, не само за текущата. */
  if (cov && cov.from_monday === W && bulVerTo(cov) === W) {
    /* Вече има версия точно за W — просто се презаписва. */
    return sbPatch('recurring_task_versions','id=eq.'+cov.id, payload);
  }
  var prev = cov ? bulContentOf(cov) : null;   /* какво важи от W+1 нататък */
  var tail = cov ? bulVerTo(cov) : null;
  if (cov) {
    if (cov.from_monday < W) ops.push(function(){ return sbPatch('recurring_task_versions','id=eq.'+cov.id,{to_monday: bulShiftMonday(W,-7)}); });
    else ops.push(function(){ return sbDelete('recurring_task_versions','id=eq.'+cov.id); });
  }
  ops.push(function(){ return sbPost('recurring_task_versions', bulVersionRow(taskId, W, W, payload)); });
  /* Опашката: покривала ли е старата версия и седмици СЛЕД W, те трябва да
     си я получат обратно — иначе „само тази седмица" би изтрило по-ранна
     постоянна редакция. Задача без версия няма опашка: от W+1 се чете
     базовият ред, който не сме пипали. */
  if (cov && (tail === null || tail > W)) {
    ops.push(function(){ return sbPost('recurring_task_versions', bulVersionRow(taskId, bulShiftMonday(W,7), tail, prev)); });
  }
  return bulRunOps(ops);
}
/* ИЗБОР НА ОБХВАТ (28.09.2026). Дотук тук стоеше само НАДПИС: обхватът се
   решаваше от седмицата, която е отворена, и се съобщаваше на човека post
   factum. Сега се избира.
   Подразбира се „нататък", а не „само тази седмица": поправка, която важи
   вечно, се забелязва; поправка, която се самоизтрива след седем дни, не се
   забелязва — точно това се случи с РЕВИЗИЯ ГРУПИ.
   Изречението отдолу носи ДАТИ, не общо описание: „от следващата седмица" не
   казва нищо на човек, който гледа бюлетин отпреди две седмици. */
function recScopeNoteText(scope){
  var W = bulWeekMonday();
  if (scope === 'one') {
    return 'Важи за '+bulDM(W)+' – '+bulDM(bulShiftMonday(W,6))+'; от '+
           bulDM(bulShiftMonday(W,7))+' задачата се връща към предишното си съдържание.';
  }
  return 'Важи от '+bulDM(W)+' нататък. Миналите седмици остават непроменени.';
}
function recReadScope(){
  var el = document.querySelector('input[name="rec-scope"]:checked');
  return (el && el.value === 'one') ? 'one' : 'forward';
}
function recScopeChanged(){
  var el = document.getElementById('rec-scope-note');
  if (el) el.textContent = recScopeNoteText(recReadScope());
}
function recEditScopeHtml(){
  var row = function(val, label, checked){
    return '<label style="display:flex;align-items:center;gap:7px;font-size:12px;cursor:pointer;">'+
      '<input type="radio" name="rec-scope" value="'+val+'"'+(checked?' checked':'')+
      ' onchange="recScopeChanged()" style="width:14px;height:14px;cursor:pointer;">'+label+'</label>';
  };
  return '<div class="rec-edit-scope" style="background:#eff6ff;border:1px solid #bfdbfe;color:#1e3a8a;border-radius:8px;padding:8px 9px;font-size:11.5px;margin-bottom:10px;">'+
    '<div style="display:flex;flex-direction:column;gap:4px;">'+
      row('one','Само за тази седмица',false)+
      row('forward','От тази седмица нататък',true)+
    '</div>'+
    '<div id="rec-scope-note" style="margin-top:6px;font-size:11px;opacity:.9;">'+
      esc(recScopeNoteText('forward'))+'</div></div>';
}

/* ═══════ ПОД-ЗАДАЧИ ══════════════════════════════════════════ */
/* Подзадачите на една задача се рисуват на ДВЕ места: блокът по отдел
   (where='dept') и панелът „Задачи за седмицата" на обекта (where='panel').
   Всеки контейнер има свое id (sub-<задача>-<where>) и общ data-sub-task, а
   попълването минава по ВСИЧКИ контейнери на задачата. До 11.09.2026 id-то
   беше едно (sub-<задача>) и getElementById пълнеше само първия — в панела
   подзадачите не се виждаха изобщо. Извикване без where (след запис) само
   презарежда вече нарисуваните контейнери; върнатият низ се пренебрегва. */
function renderSubtasks(taskId, dept, where) {
  var store = currentUser && currentUser.store_name;
  var d = DEPTS[dept] || DEPTS.trade;
  setTimeout(function(){
    sbGet('task_subtasks','task_id=eq.'+taskId+'&order=sort_order.asc').then(function(subs){
      var boxes = document.querySelectorAll('[data-sub-task="'+taskId+'"]');
      if (!boxes.length) return;
      var h;
      if (!Array.isArray(subs) || !subs.length) {
        /* innerHTML, не appendChild: след изтриване на последната подзадача
           старият списък иначе оставаше под бутона. */
        h = canEdit() ? '<button data-tid="'+taskId+'" data-dept="'+dept+'" onclick="openSubtaskModal(this.dataset.tid,this.dataset.dept)" style="border:1px dashed #cbd5e1;background:none;color:#94a3b8;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;margin-top:4px;">+ Добави под-задача</button>' : '';
        Array.prototype.forEach.call(boxes, function(b){ b.innerHTML = h; });
        return;
      }
      h = '<div style="padding:4px 0 4px 20px;border-left:2px solid '+d.bdr+';margin-top:4px;">';
      subs.forEach(function(s){
        /* subtask_completions няма status — всеки ред е изпълнение. */
        var subComp = store ? (subtaskComps.find(function(c){return c.subtask_id===s.id && c.store_name===store;}) || null) : null;
        var done = !!subComp;
        /* +'T00:00:00' — локална полунощ. new Date('YYYY-MM-DD') е полунощ по
           UTC и в София смяташе вчерашния срок за diff=0: ⚠️ идваше ден късно. */
        var due = s.due_date ? new Date(String(s.due_date).slice(0,10)+'T00:00:00') : null;
        var t0 = new Date(); t0.setHours(0,0,0,0);
        var diff = due ? Math.round((due-t0)/86400000) : null;
        var dueColor = diff===null?'#94a3b8':diff<0?'#dc2626':diff<=1?'#d97706':'#94a3b8';
        h += '<div style="padding:4px 0;">';
        h += '<div style="display:flex;align-items:center;gap:8px;">';
        if (bulReadOnly()) h += bulReadOnlyCellHtml(); else
        h += '<input type="checkbox" '+(done?'checked ':'')+' data-stid="'+s.id+'" data-tid="'+taskId+'" data-dept="'+dept+'" onchange="bulToggleSubtask(this)" style="width:13px;height:13px;cursor:pointer;accent-color:'+d.color+';">';
        h += '<span style="font-size:12px;color:'+(done?'#94a3b8':'#374151')+';'+(done?'text-decoration:line-through;':'')+'">' + esc(s.title) + '</span>';
        /* Изпълнена → сиво, без ⚠️; отметната след срока → „✓ със закъснение".
           Същото правило като bulDueLineHtml() при задачите. */
        if(due&&done) h += '<span style="font-size:10px;color:#94a3b8;">📅 '+fmtDate2(s.due_date)+(bulDoneLate(subComp,String(s.due_date).slice(0,10))?' ✓ със закъснение':'')+'</span>';
        else if(due) h += '<span style="font-size:10px;color:'+dueColor+';">📅 '+fmtDate2(s.due_date)+(diff<0?' ⚠️':'')+'</span>';
        if (canEdit()) h += '<button data-stid="'+s.id+'" data-etitle="'+esc(s.title)+'" onclick="openNotifyScheduleModal(\'subtask\',this.dataset.stid,this.dataset.etitle)" style="border:none;background:none;color:#d97706;font-size:10px;cursor:pointer;padding:0;line-height:1;">🔔</button>';
        if (canEdit()) h += '<button data-stid="'+s.id+'" data-tid="'+taskId+'" data-dept="'+dept+'" onclick="deleteSubtask(this.dataset.stid,this.dataset.tid,this.dataset.dept)" style="border:none;background:none;color:#dc2626;font-size:10px;cursor:pointer;padding:0;line-height:1;">✕</button>';
        h += '</div>';
        if(s.description) h += '<div class="bul-desc" style="margin:2px 0 0 21px;">'+linkify(s.description)+'</div>';
        h += '<div style="margin-left:21px;">'+renderSubtaskAttachments(s)+'</div>';
        h += '</div>';
      });
      if (canEdit()) {
        h += '<button data-tid="'+taskId+'" data-dept="'+dept+'" onclick="openSubtaskModal(this.dataset.tid,this.dataset.dept)" style="border:1px dashed #cbd5e1;background:none;color:#94a3b8;border-radius:5px;padding:2px 8px;font-size:10px;cursor:pointer;margin-top:4px;">+ Добави под-задача</button>';
      }
      h += '</div>';
      Array.prototype.forEach.call(boxes, function(b){ b.innerHTML = h; });
    });
  }, 50);
  return '<div id="sub-' + taskId + '-' + (where || 'dept') + '" data-sub-task="' + taskId + '"></div>';
}

function bulToggleSubtask(cb) {
  if(bulReadOnlyBlocked(cb)) return;
  var stid = cb.dataset.stid;
  var store = currentUser && currentUser.store_name;
  if (!store) return;
  if (cb.checked) {
    var subAt = new Date().toISOString();
    sbPost('subtask_completions',{subtask_id:stid,store_name:store,completed_by:currentUser.display_name||currentUser.email,completed_at:subAt}).then(function(r){
      if (!r.ok) { toast('Грешка','#dc2626'); cb.checked=false; return; }
      /* С completed_at — иначе следващото прерисуване не знае дали е със закъснение. */
      subtaskComps.push({subtask_id:stid,store_name:store,completed_at:subAt});
      toast('✅ Под-задачата е отбелязана!');
      /* Същата подзадача стои и в другия контейнер (отдел/панел). */
      if (cb.dataset.tid) renderSubtasks(cb.dataset.tid, cb.dataset.dept);
    });
  } else {
    sbDelete('subtask_completions','subtask_id=eq.'+stid+'&store_name=eq.'+encodeURIComponent(store)).then(function(res){
      if(!res.ok){
        console.error('отмяна на подзадача: НЕ беше изтрито',stid,store,res.error);
        toast('⚠️ Отмяната НЕ мина: '+sbErrMsg(res),'#dc2626');
        return;
      }
      if(res.count===0){ toast('Нямаше какво да се отмени','#64748b'); return; }
      subtaskComps = subtaskComps.filter(function(c){return !(c.subtask_id===stid&&c.store_name===store);});
      toast('↩ Отбелязана като неизпълнена');
      if (cb.dataset.tid) renderSubtasks(cb.dataset.tid, cb.dataset.dept);
    });
  }
}

function openSubtaskModal(taskId, dept) {
  var existing = document.getElementById('st-modal-ov');
  if (existing) existing.remove();
  var wk = curBul ? curBul.week_number : weekNum(new Date());
  var yr = curBul ? curBul.year : new Date().getFullYear();
  var days = weekDays(wk, yr);
  var dueOpts = '<option value="">— Без срок —</option>' + DKEYS.map(function(k,i){
    return '<option value="'+toLocalISO(days[i])+'">'+DNAMES[i]+' ('+fmtD(days[i])+')</option>';
  }).join('');
  var ov = document.createElement('div');
  ov.className = 'bov open';
  ov.id = 'st-modal-ov';
  ov.innerHTML = '<div class="bmod" style="width:380px;">' +
    '<div style="font-size:14px;font-weight:600;margin-bottom:12px;">+ Нова под-задача</div>' +
    '<label class="fl">Заглавие *</label><input class="fi" id="st-title" placeholder="напр. Провери склад А">' +
    '<label class="fl">Описание</label><textarea class="fi fi-desc" id="st-desc" rows="3" placeholder="Допълнителни детайли. Дълъг адрес се скрива така: [Инструкцията](https://…)" oninput="bulAutoGrow(this)" onpaste="bulDescPaste(event)"></textarea>' +
    '<label class="fl">Срок — ден от седмицата</label><select class="fi" id="st-due">'+dueOpts+'</select>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">' +
    '<button onclick="var e=document.getElementById(&#39;st-modal-ov&#39;);if(e)e.remove();" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:6px 14px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button data-tid="' + taskId + '" data-dept="' + dept + '" onclick="submitSubtask(this.dataset.tid,this.dataset.dept)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:6px 14px;font-size:13px;font-weight:600;cursor:pointer;">Добави</button>' +
    '</div></div>';
  document.body.appendChild(ov);
  setTimeout(function(){var el=document.getElementById('st-title');if(el)el.focus();},100);
}

function submitSubtask(taskId, dept) {
  var title = (document.getElementById('st-title').value||'').trim();
  if (!title) { toast('Въведи заглавие','#dc2626'); return; }
  var desc = (document.getElementById('st-desc')||{}).value||'';
  var due = (document.getElementById('st-due')||{}).value || null;
  sbPost('task_subtasks',{task_id:taskId,title:title,description:desc,sort_order:0,due_date:due}).then(function(r){
    if (!r.ok) { toast('Грешка','#dc2626'); return; }
    var el = document.getElementById('st-modal-ov');
    if (el) el.remove();
    toast('✅ Под-задачата е добавена!');
    sbGet('subtask_completions','store_name=eq.'+encodeURIComponent(currentUser.store_name)).then(function(sc){
      subtaskComps = Array.isArray(sc)?sc:[];
      renderSubtasks(taskId, dept);
    });
  });
}

function deleteSubtask(stId, taskId, dept) {
  if (!confirm('Изтрий под-задачата?')) return;
  sbDelete('task_subtasks','id=eq.'+stId).then(function(res){
    if(!res.ok){
      console.error('deleteSubtask: под-задачата НЕ беше изтрита',stId,res.error);
      toast('⚠️ Под-задачата НЕ беше изтрита: '+sbErrMsg(res),'#dc2626');
      renderSubtasks(taskId, dept); return;
    }
    if(res.count===0){ toast('Нямаше какво да се изтрие — обновено','#64748b'); renderSubtasks(taskId, dept); return; }
    toast('Изтрита');
    renderSubtasks(taskId, dept);
  });
}

function renderSubtaskAttachments(s){
  var atts=normAttachments(s.attachments);
  var h='';
  if(atts.length){
    h+='<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:3px;">';
    atts.forEach(function(a,i){
      h+='<div style="position:relative;">';
      if(a.type==='image'){
        h+='<a href="'+a.url+'" target="_blank" style="display:block;"><img src="'+a.url+'" style="width:40px;height:40px;object-fit:cover;border-radius:5px;border:1px solid #e2e8f0;"></a>';
      }else{
        h+='<a href="'+a.url+'" target="_blank" style="display:flex;align-items:center;gap:3px;padding:3px 6px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:5px;font-size:10px;color:#2563eb;text-decoration:none;max-width:90px;">📎 <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+esc(a.filename||'Файл')+'</span></a>';
      }
      if(canEdit())h+='<button data-stid="'+s.id+'" data-idx="'+i+'" data-tid="'+s.task_id+'" onclick="subtaskRemoveAttachment(this.dataset.stid,this.dataset.idx,this.dataset.tid)" style="position:absolute;top:-5px;right:-5px;width:14px;height:14px;border:none;background:#dc2626;color:#fff;border-radius:50%;font-size:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1;">✕</button>';
      h+='</div>';
    });
    h+='</div>';
  }
  if(canEdit()){
    h+='<label style="display:inline-flex;align-items:center;gap:4px;margin-top:3px;border:1px dashed #cbd5e1;border-radius:5px;padding:1px 7px;font-size:9.5px;color:#94a3b8;cursor:pointer;">'+
      '📎 + Снимка/файл<input type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" style="display:none;" data-stid="'+s.id+'" data-tid="'+s.task_id+'" onchange="subtaskUploadAttachment(this)"></label>';
  }
  return h;
}
function subtaskUploadAttachment(input){
  var file=input.files[0]; if(!file)return;
  var stId=input.getAttribute('data-stid');
  var taskId=input.getAttribute('data-tid');
  var isImg=/\.(jpe?g|png|gif|webp)$/i.test(file.name);
  var ext=(file.name.split('.').pop()||'bin').toLowerCase();
  var fname='sub_'+stId+'_'+Date.now()+'.'+ext;
  var path='bulletin-tasks/'+fname;
  showBulToast('⏳ Качване...');
  var reader=new FileReader();
  reader.onload=function(e){
    fetch(BUL_SB+'/storage/v1/object/'+BUL_BKT+'/'+path,{
      method:'POST',
      headers:{'Authorization':'Bearer '+BUL_KEY,'Content-Type':file.type||'application/octet-stream','x-upsert':'true'},
      body:e.target.result
    }).then(function(r){return r.ok;}).then(function(ok){
      if(!ok){toast('Грешка при качване','#dc2626');return;}
      var pub=BUL_SB+'/storage/v1/object/public/'+BUL_BKT+'/'+path;
      sbGet('task_subtasks','id=eq.'+stId).then(function(rows){
        var cur=Array.isArray(rows)&&rows[0]?rows[0]:{};
        var atts=normAttachments(cur.attachments).slice();
        atts.push({type:isImg?'image':'file',url:pub,filename:file.name});
        sbPatch('task_subtasks','id=eq.'+stId,{attachments:atts}).then(function(res){
          if(!res.ok){toast('Грешка при запис','#dc2626');return;}
          toast('✅ Прикачено!');
          /* намираме dept на задачата за пре-рендиране */
          var t=bulTasks.find(function(x){return String(x.id)===String(taskId);});
          renderSubtasks(taskId, t?t.department:'trade');
        });
      });
    }).catch(function(err){toast('Грешка: '+(err.message||err),'#dc2626');});
  };
  reader.readAsArrayBuffer(file);
}
function subtaskRemoveAttachment(stId,idx,taskId){
  sbGet('task_subtasks','id=eq.'+stId).then(function(rows){
    var cur=Array.isArray(rows)&&rows[0]?rows[0]:{};
    var atts=normAttachments(cur.attachments).slice();
    if(!confirm('Изтрий файла „'+bulAttName(atts[idx])+'“?'))return;
    atts.splice(idx,1);
    sbPatch('task_subtasks','id=eq.'+stId,{attachments:atts}).then(function(res){
      if(!res.ok){toast('Грешка','#dc2626');return;}
      var t=bulTasks.find(function(x){return String(x.id)===String(taskId);});
      renderSubtasks(taskId, t?t.department:'trade');
    });
  });
}

/* ══════════════════════════════════════════
   ГРАФИК ЗА НОТИФИКАЦИИ (ръчно зададени, изпращат се от сървъра)
══════════════════════════════════════════ */
var DOW_LABELS={mon:'Понеделник',tue:'Вторник',wed:'Сряда',thu:'Четвъртък',fri:'Петък',sat:'Събота',sun:'Неделя'};
var NS_ALL_STORES_TEXT='→ до ВСИЧКИ обекти (нищо не е избрано)';
var notifyCurrentEntity=null;
/* Обектите на един насрочен ред. target_stores (text[]) е новата колона —
   камбанката пише в нея. target_store (единичен текст) е старата и се чете
   само за заварените редове. Празни и двете значи „до всички". */
function notifyRowStores(s){
  var a=s&&s.target_stores;
  if(Array.isArray(a)&&a.length)return a.filter(function(x){return !!x;});
  return s&&s.target_store?[s.target_store]:[];
}

function openNotifyScheduleModal(entityType,entityId,entityTitle){
  notifyCurrentEntity={type:entityType,id:entityId,title:entityTitle};
  var old=document.getElementById('notify-modal-ov'); if(old)old.remove();
  var ov=document.createElement('div');
  ov.className='bov open'; ov.id='notify-modal-ov';
  ov.innerHTML='<div class="bmod" style="width:460px;max-height:85vh;overflow-y:auto;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">'+
    '<div style="font-size:15px;font-weight:700;">🔔 Нотификации</div>'+
    '<button onclick="closeNotifyScheduleModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button>'+
    '</div>'+
    '<div style="font-size:12px;color:#94a3b8;margin-bottom:14px;">за: <b style="color:#374151;">'+esc(entityTitle||'')+'</b></div>'+
    '<div id="notify-list-wrap"><div style="text-align:center;padding:12px;color:#94a3b8;font-size:12px;">⏳ Зареждане...</div></div>'+
    '<div style="border-top:1px solid #e2e8f0;margin:16px 0;padding-top:14px;">'+
    '<div style="font-size:12px;font-weight:700;color:#374151;margin-bottom:4px;">+ Ново напомняне (еднократно)</div>'+
    '<div style="font-size:11px;color:#94a3b8;margin-bottom:8px;">Повтарящите се известия се задават от таб Администрация → Известия, не оттук.</div>'+
    '<div style="margin-bottom:8px;"><input type="date" class="fi" id="ns-date" value="'+bulTodayISO()+'"></div>'+
    '<input type="time" class="fi" id="ns-time" value="09:00" style="margin-bottom:8px;">'+
    '<label class="fl">Обекти (задръж Ctrl за няколко)</label>'+
    '<select class="fi" id="ns-stores" multiple size="6" style="height:120px;" onchange="updateNotifyStoresHint()"></select>'+
    '<div id="ns-stores-hint" style="font-size:11.5px;font-weight:600;margin:4px 0 8px;color:#b45309;">'+NS_ALL_STORES_TEXT+'</div>'+
    '<input class="fi" id="ns-message" placeholder="Текст на нотификацията (по избор - иначе автоматично)" style="margin-bottom:8px;">'+
    '<button onclick="submitNotifySchedule()" style="border:none;background:#d97706;color:#fff;border-radius:8px;padding:8px 16px;font-size:13px;font-weight:600;cursor:pointer;width:100%;">+ Насрочи напомняне</button>'+
    '</div>'+
    '</div>';
  document.body.appendChild(ov);
  notifyFillStoreSelect('ns-stores');
  loadNotifySchedules();
}
/* Обектите идват от loadReportableStores() (уникалните store_name от users),
   НЕ от таблицата stores: тя брои и обекти без нито един акаунт, тоест
   известието би било насочено към таг, който никой не носи. */
function notifyFillStoreSelect(selId){
  loadReportableStores().then(function(names){
    var sel=document.getElementById(selId); if(!sel)return;
    sel.innerHTML=(Array.isArray(names)?names:[]).map(function(name){
      return '<option value="'+esc(name)+'">'+esc(name)+'</option>';
    }).join('');
    updateNotifyStoresHint();
  });
}
/* Празният избор значи „до всички" и това ТРЯБВА да се вижда преди натискане
   на бутона. Иначе „не съм избрал" и „избрах всички" изглеждат еднакво, а
   разликата е между напомняне до един магазин и звънене на цялата верига. */
function updateNotifyStoresHint(){
  var hint=document.getElementById('ns-stores-hint'); if(!hint)return;
  var sel=bulReadStoreMultiSelect('ns-stores');
  if(!sel.length){ hint.style.color='#b45309'; hint.textContent=NS_ALL_STORES_TEXT; return; }
  hint.style.color='#0f766e';
  hint.textContent='→ само до '+sel.length+(sel.length===1?' обект: ':' обекта: ')+sel.join(', ');
}
function closeNotifyScheduleModal(){
  var ov=document.getElementById('notify-modal-ov'); if(ov)ov.remove();
  notifyCurrentEntity=null;
}
function loadNotifySchedules(){
  if(!notifyCurrentEntity)return;
  naList('notification_schedules',{ match:{ entity_type:String(notifyCurrentEntity.type), entity_id:String(notifyCurrentEntity.id) } }).then(function(data){
    var list=Array.isArray(data)?data:[];
    var wrap=document.getElementById('notify-list-wrap'); if(!wrap)return;
    if(!list.length){wrap.innerHTML='<div style="text-align:center;padding:10px;color:#94a3b8;font-size:12px;">Няма зададени графици.</div>';return;}
    wrap.innerHTML=list.map(function(s){
      /* Дневно и седмично отпадат от СЪЗДАВАНЕТО, не от показването: шестте
         заварени реда от 10.08.2026 са точно такива и трябва да се виждат с
         истинското си разписание, а не като „еднократно". */
      var typeLabel=s.schedule_type==='once'?('Еднократно · '+fmtDate2(s.scheduled_date))
        :s.schedule_type==='daily'?'Всеки ден'
        :s.schedule_type==='weekly'?('Всяка седмица · '+(DOW_LABELS[s.day_of_week]||s.day_of_week||'без ден'))
        :esc(String(s.schedule_type||'—'));
      var st=notifyRowStores(s);
      var storeLabel=st.length
        ? '<span style="color:#0f766e;">🏪 '+esc(st.join(', '))+'</span>'
        : '<span style="color:#b45309;">🏪 до всички</span>';
      var sentLabel=s.last_sent_at?('<span style="color:#16a34a;">✓ изпратено последно '+fmtDate2(s.last_sent_at)+'</span>'):'<span style="color:#94a3b8;">още не е изпратено</span>';
      return '<div style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin-bottom:6px;font-size:12px;'+(s.active?'':'opacity:.5;')+'">'+
        '<div style="display:flex;justify-content:space-between;align-items:center;">'+
        '<div><b>'+typeLabel+'</b> в '+esc(String(s.scheduled_time||'').slice(0,5))+'ч.</div>'+
        '<div style="display:flex;gap:4px;">'+
        '<button data-id="'+s.id+'" data-active="'+(!s.active)+'" onclick="toggleNotifySchedule(this.dataset.id,this.dataset.active===\'true\')" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:2px 7px;font-size:10px;cursor:pointer;">'+(s.active?'⏸':'▶')+'</button>'+
        '<button data-id="'+s.id+'" onclick="deleteNotifySchedule(this.dataset.id)" style="border:1px solid #fecaca;background:#fff5f5;color:#dc2626;border-radius:5px;padding:2px 7px;font-size:10px;cursor:pointer;">✕</button>'+
        '</div></div>'+
        '<div style="margin-top:3px;">'+storeLabel+'</div>'+
        (s.message?'<div style="color:#64748b;margin-top:3px;">💬 '+esc(s.message)+'</div>':'')+
        '<div style="margin-top:3px;font-size:10.5px;">'+sentLabel+'</div>'+
        '</div>';
    }).join('');
  });
}
/* САМО еднократно. Дневното и седмичното са правила, а правилата се задават
   централно в Администрация → Известия, където се виждат наведнъж — точно
   защото шестте реда от 10.08.2026 стояха тук незабелязани месеци. */
function submitNotifySchedule(){
  if(!notifyCurrentEntity)return;
  var time=document.getElementById('ns-time').value;
  if(!time){toast('Задай час','#dc2626');return;}
  var d=document.getElementById('ns-date').value;
  if(!d){toast('Избери дата','#dc2626');return;}
  /* Задача и под-задача са от показания бюлетин — при чернова пита.
     Постоянна задача и промоция не минават през публикуване. */
  var fromBul=notifyCurrentEntity.type==='task'||notifyCurrentEntity.type==='subtask';
  if(fromBul&&!bulConfirmUnpublished())return;
  var stores=bulReadStoreMultiSelect('ns-stores');
  var data={
    entity_type:notifyCurrentEntity.type,
    entity_id:String(notifyCurrentEntity.id),
    schedule_type:'once',
    scheduled_date:d,
    scheduled_time:time,
    message:document.getElementById('ns-message').value.trim(),
    /* Празно = без филтър в dynamic-responder, тоест до всички. Пише се null,
       не [] — така старата и новата колона се четат по един и същи начин. */
    target_stores:stores.length?stores:null,
    active:true,
    created_by:currentUser.display_name||currentUser.email
  };
  naInsert('notification_schedules',data).then(function(res){
    if(!res.ok){toast('Грешка при запис','#dc2626');return;}
    toast('✅ Напомнянето е насрочено!');
    document.getElementById('ns-message').value='';
    loadNotifySchedules();
  });
}
function toggleNotifySchedule(id,active){
  naUpdate('notification_schedules',{id:String(id)},{active:active}).then(function(res){
    if(!res.ok){toast('Грешка','#dc2626');return;}
    loadNotifySchedules();
  });
}
function deleteNotifySchedule(id){
  if(!confirm('Изтрий този график?'))return;
  naDelete('notification_schedules',{id:String(id)}).then(function(res){
    if(!res.ok){toast('Грешка при изтриване','#dc2626');return;}
    toast('✅ Изтрито!');
    loadNotifySchedules();
  });
}
