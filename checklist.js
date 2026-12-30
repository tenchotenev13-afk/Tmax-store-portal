/* checklist.js — таб „Чек лист"
   Седмичният контрол на контролинга: ред на обект, колона на показател.
   Огледало на лист „общо" от бланката, която дотук се водеше в Excel.

   ЧЕТЕ И РЕДАКТИРА control_value / control_num / comment. НЯМА попълване на
   portal_value, няма имейл и няма износ — това са отделни задачи.

   ДВЕТЕ СТОЙНОСТИ НА КЛЕТКАТА
   portal_value е това, което казва порталът (пълни се автоматично, но
   ЗАСЕГА никой не го пише — колоната стои празна). control_value е това,
   което отмята контролингът. Показва се control_value, ако е попълнена;
   иначе portal_value, но по-бледо и в курсив. Разликата във вида е
   съществена, не козметика: бледото е ПРЕДПОЛОЖЕНИЕ на портала, не
   потвърдена отметка, и не бива да се чете като свършена работа.

   РЕДАКЦИЯТА НЕ ПИПА portal_value. Тялото на upsert-а нарочно НЕ съдържа
   тази колона: PostgREST при resolution=merge-duplicates обновява само
   подадените полета, тоест липсата ѝ в тялото е самата защита. Добави ли я
   някой „за пълнота", отметката на контролинга ще започне да презаписва
   това, което порталът твърди — и двете стойности стават една.

   ЗАЩО СЛУШАТЕЛИ, А НЕ inline onclick
   Клетките се закачат с addEventListener в checklistWireCells(), не с
   onclick= в низа. Две причини, и втората е по-важната:
     · имената на обектите влизат само в data-si/data-mi (индекси), тоест
       апостроф в име на обект няма как да счупи handler — класическият бъг
       на string-concat HTML в този проект;
     · inline onclick НЕ се изпълнява при element.click() под
       jsdom с runScripts:'outside-only' (проверено), тоест истинският
       клик изобщо не може да се тества. harness.realClick() заобикаля това
       с eval на атрибута, но тогава се тества атрибутът, не кликът.
   Стрелките за седмица си остават с inline onclick — те не са пипани.

   ПРАЗНА КЛЕТКА
   Няма ли ред в weekly_checklist за (седмица, обект, показател), клетката е
   празна. Не се измисля 'не', не се измисля тире. Два отделни пазача:
   ранното `if (!row) return ''` за липсващ ред, и `if (text !== '')` за ред,
   който съществува, но е с нулеви стойности (запис само заради коментар).
   Вторият е важният: esc() в shared.js връща '—' за празен низ, тоест без
   него мрежата се напълва с тирета, които изглеждат като данни. Затова и
   стойностите минават през escVal(), не през esc().

   ЗАЩО ТАБЛИЦАТА НЕ ИЗЧЕЗВА ПРИ ЛИПСА НА ДАННИ
   При седмица без нито един ред се рендира пълната мрежа — 18 обекта × 6
   показателя, всичките клетки празни. НЕ „няма данни". Контрол, който
   изчезва според данните, изглежда като счупен, а и точно празната мрежа
   е информацията: никой нищо не е отметнал. */

/* ── Състояние ───────────────────────────────────────────────────────────── */
var checklistYear = null;      /* ISO година на показаната седмица */
var checklistWeek = null;      /* номер на показаната седмица */
var checklistMetrics = [];     /* weekly_checklist_metrics, активните, по sort_order */
var checklistRows = [];        /* weekly_checklist за показаната седмица */
var checklistStores = [];      /* 18-те отчетни обекта */
var checklistLastSend = null;  /* последният ред от weekly_checklist_sends за седмицата */
var checklistSendBusy = false; /* тече изпращане — бутонът мълчи */
var checklistResponses = [];   /* weekly_checklist_responses за показаната седмица */
/* Затворена ли е показаната седмица (weekly_checklist_freezes, етап 2 от
   26.10.2026). true → стойностите са записаните в weekly_checklist;
   false → portal_value се смята ЖИВО от checklist_portal_values() и стои
   само в паметта; null → още не е заредено. */
var checklistWeekFrozen = null;
/* weekly_checklist_snapshots за показаната седмица (етап Б, 23.11.2026) —
   снимката на колона със срок е направена ли. */
var checklistSnapshots = [];

/* Стойностите се пазят в базата на латиница, за да не зависи схемата от
   изписването. Превеждат се само тук, при показване. */
var CHECKLIST_VALUE_LABELS = { da: 'да', ne: 'не', nyamat: 'нямат' };
/* Фонове на „да"/„не" в екранната таблица: bg — потвърдено от контролинга (по-наситено), bgf — предположение на портала
   (по-светло). Цветът на ТЕКСТА не се пипа: тъмният #0f172a е знакът „потвърдено", сивият #94a3b8 — „предположение на портала". */
var CHECKLIST_TONES = {
  da: { bg: '#bbf7d0', bgf: '#f0fdf4' },
  ne: { bg: '#fecaca', bgf: '#fef2f2' }
};

/* ═══════════════════════════════════════════════════════════════════════════
   ДОСТЪП
   ═══════════════════════════════════════════════════════════════════════════ */

/* notify_groups идва от Postgres като масив, но PostgREST го подава и като
   низ '{co,controlling}' в някои пътища — затова и двете форми.

   ⚠️ admin.js има свой notifyGroupsOf() за същата колона. Двете НЕ са
   слети нарочно: admin.js е за списъка с потребители и се зарежда след
   този файл, а сливането им иска пипане на трети файл. Разминат ли се,
   единственото, което ще се различи, е кой вижда таба. */
function checklistGroupsOf(u) {
  var g = u && u.notify_groups;
  if (Array.isArray(g)) return g;
  if (typeof g === 'string' && g.length > 2) {
    return g.replace(/^{|}$/g, '').split(',')
      .map(function (s) { return s.trim().replace(/^"|"$/g, ''); })
      .filter(Boolean);
  }
  return [];
}

/* Роля admin ИЛИ notify_groups съдържа 'controlling'.

   ⚠️ ВТОРАТА ПОЛОВИНА ДНЕС Е СПЯЩА. Едж функцията auth-login връща
   currentUser без notify_groups (select-ът ѝ е
   id,email,password_hash,store_name,role,display_name,
   assigned_stores,active), тоест полето стига дотук като undefined и
   проверката пада на false. Двамата с 'controlling' в базата към
   01.09.2026 са Цветелина Тенева и Миглена Павлова — и двете с роля
   admin, затова днес разлика не се вижда. Даде ли се 'controlling' на
   не-админ, той няма да види таба, докато notify_groups не влезе в
   select-а на auth-login (и функцията не се преразпредели ръчно).
   Заковано е в tests/checklist-view.test.js. */
function checklistIsControlling() {
  if (!currentUser) return false;
  if (currentUser.role === 'admin') return true;
  /* Роля 'controlling' — без Чек лист (решение 18.10.2026), дори да е в група
     'controlling'. Изрично, а не по това, че notify_groups не е зареден. */
  if (currentUser.role === 'controlling') return false;
  return checklistGroupsOf(currentUser).indexOf('controlling') >= 0;
}

/* РЕЖИМ НА ОБЕКТА (етап 3А, 23.10.2026). Управителят (роля 'manager') на
   отчетен обект вижда САМО своя ред, САМО изпратена от контролинга седмица,
   и пише становище за клетките с „не". Не редактира клетките, не изпраща и
   не пълни portal_value.
   САМО manager (решение на Тенчо, 23.10.2026): писмото на чек листа отива до
   управителя (checklistPickStoreEmail), той е отговорникът и той пише
   становището. sklad, kasa, info и останалите роли на обекта — без таба. */
function checklistStoreMode() {
  if (!currentUser || checklistIsControlling()) return false;
  if (currentUser.role !== 'manager') return false;
  return !isGlobal() && isReportableStore(currentUser.store_name);
}

/* РЕГИОНАЛЕН РЕЖИМ (27.10.2026, решение на Тенчо): accounting с is_regional и
   поне един обект (roleRegionalScope в shared.js). Вижда мрежата само за
   своите обекти, знака 📝 и блока „Становища на обектите" — само четене:
   клетките не се закачат, „Изпрати" няма (canEditChecklist остава само
   контролинг). is_regional идва СЛЕД входа (rolesLoadRegional) — тогава и
   табът се показва. Регионален без обекти → без таб. */
function checklistRegionalMode() {
  if (!currentUser || checklistIsControlling()) return false;
  if (typeof roleRegionalScope !== 'function') return false;
  var scope = roleRegionalScope();
  return Array.isArray(scope) && scope.length > 0;
}

function canSeeChecklist() {
  return checklistIsControlling() || checklistStoreMode() || checklistRegionalMode();
}

/* Кой вижда становищата на обектите като преглед — знака в клетката и блока
   под таблицата: контролингът (и admin) и регионалният. Обектът пише своите в
   отделния блок „Становище" (режим на обекта). */
function checklistCanSeeResponses() {
  return checklistIsControlling() || checklistRegionalMode();
}

/* Редакцията е САМО за контролинга (admin / група controlling), не за
   всички, които виждат таба. Това е „ролята само за четене", заради която
   функцията беше отделена: обектът (checklistStoreMode) вижда мрежата, но
   клетките не се закачат и handler-ът пази втори път. */
function canEditChecklist() {
  return checklistIsControlling();
}

/* ═══════════════════════════════════════════════════════════════════════════
   СЕДМИЦА
   ═══════════════════════════════════════════════════════════════════════════ */

/* ISO годината не е календарната: 1 януари може да падне в седмица 52/53 на
   предходната година. Четвъртъкът на седмицата винаги е в нейната ISO
   година — същото изместване, което ползва и weekNum() в bulletin.js. */
function checklistIsoYear(d) {
  var dt = new Date(d); dt.setHours(0, 0, 0, 0);
  dt.setDate(dt.getDate() + 3 - (dt.getDay() + 6) % 7);
  return dt.getFullYear();
}

/* По подразбиране се показва ПРИКЛЮЧИЛАТА седмица, не текущата: контролингът
   отмята постфактум, а текущата седмица още не е приключила и мрежата ѝ би
   била празна по съвсем законна причина — което изглежда точно като
   „никой нищо не е отметнал". */
function checklistDefaultWeek() {
  var d = new Date(); d.setDate(d.getDate() - 7);
  return { year: checklistIsoYear(d), week: weekNum(d) };
}

/* Навигацията минава през реална дата (понеделника на показаната седмица
   ± 7 дни), а не през week±1. Така прескачането на година е за сметка на
   календара: седмица 1 назад дава 52 или 53 според годината, без тук да се
   пише кое от двете. */
function checklistShiftWeek(delta) {
  var mon = weekDays(checklistWeek, checklistYear)[0];
  mon.setDate(mon.getDate() + delta * 7);
  checklistYear = checklistIsoYear(mon);
  checklistWeek = weekNum(mon);
  loadChecklist();
}

/* ═══ ЛИНК ОТ ПИСМОТО (28.10.2026) ═══════════════════════════════════════
   ?tab=checklist&y=2026&w=43 (checklistDeepLinkUrl, бутонът „Напиши становище
   в портала →") → след входа табът „Чек лист" на тази седмица. Невалиден
   параметър или потребител без таба → нищо, обичайният старт. Регионалният
   accounting вижда таба чак след rolesLoadRegional — затова параметърът чака
   там (checklistDeepLinkAfterRegional), по образеца на ?store= и „Днес".
   Управителят пак вижда само изпратена седмица (неизпратена — с надписа). */
var checklistPendingDeepLink = null;

/* search ('?tab=…') → { year, week } или null. Седмицата трябва да съществува
   в ISO годината (53 само където я има). */
function checklistDeepLinkParams(search) {
  var p;
  try { p = new URLSearchParams(search || ''); } catch (e) { return null; }
  if (p.get('tab') !== 'checklist') return null;
  var ys = String(p.get('y') || ''), ws = String(p.get('w') || '');
  if (!/^\d{4}$/.test(ys) || !/^\d{1,2}$/.test(ws)) return null;
  var y = parseInt(ys, 10), w = parseInt(ws, 10);
  if (y < 2020 || y > 2100 || w < 1 || w > 53) return null;
  var chk = checklistIsoWeekOf(checklistIsoWeekMonday(y, w));
  if (chk.year !== y || chk.week !== w) return null;
  return { year: y, week: w };
}

function checklistDeepLinkOpen(d) {
  checklistYear = d.year;
  checklistWeek = d.week;
  showModule('checklist');
}

/* Вика се от startApp() след обичайния таб. true → отворено. */
function checklistDeepLinkBoot() {
  checklistPendingDeepLink = null;
  var d = checklistDeepLinkParams(window.location.search);
  if (!d || !currentUser) return false;
  if (canSeeChecklist()) { checklistDeepLinkOpen(d); return true; }
  if (currentUser.role === 'accounting') checklistPendingDeepLink = d;
  return false;
}

/* Вика се от rolesLoadRegional(), след като табът е показан или скрит. */
function checklistDeepLinkAfterRegional() {
  var d = checklistPendingDeepLink;
  checklistPendingDeepLink = null;
  if (d && canSeeChecklist()) checklistDeepLinkOpen(d);
}

/* ═══════════════════════════════════════════════════════════════════════════
   ЗАРЕЖДАНЕ
   ═══════════════════════════════════════════════════════════════════════════ */
function loadChecklist() {
  var wrap = document.getElementById('mod-checklist');
  if (!wrap) return;

  if (!canSeeChecklist()) {
    wrap.innerHTML = '<div class="page"><div style="text-align:center;padding:40px;color:#94a3b8;">' +
      'Нямаш достъп до този модул.</div></div>';
    return;
  }

  var storeMode = checklistStoreMode();
  checklistWrDetails = null;   /* от предишната седмица — не се пренася */
  wrap.innerHTML = '<div class="page"><div style="text-align:center;padding:30px;color:#94a3b8;">⏳ Зареждане...</div></div>';

  if (checklistWeek === null) {
    /* Обектът отваря ПОСЛЕДНАТА ИЗПРАТЕНА седмица — другите не ги вижда.
       Нито едно изпращане (както към 23.10.2026) → предходната седмица, като
       при контролинга; мрежата ѝ излиза празна с надпис. */
    if (storeMode) {
      checklistLatestSentWeek().then(function (w) {
        var d = w || checklistDefaultWeek();
        checklistYear = d.year;
        checklistWeek = d.week;
        loadChecklist();
      });
      return;
    }
    var def = checklistDefaultWeek();
    checklistYear = def.year;
    checklistWeek = def.week;
  }

  var weekQ = 'year=eq.' + checklistYear + '&week_number=eq.' + checklistWeek;
  /* В режим на обекта — само неговият ред (assignedStores() дава
     [store_name] за неглобален потребител). */
  var ownStores = storeMode ? (assignedStores() || []).filter(isReportableStore) : null;
  /* Регионалният — само своите обекти (roleRegionalScope), сечени с
     отчетните; заявките за клетките и становищата — със същия in.(…). */
  var regionalMode = !storeMode && checklistRegionalMode();
  var regionScope = regionalMode ? roleRegionalScope() : null;
  var storeFilter = storeMode ? storeQ()
    : regionalMode ? '&store_name=in.(' + regionScope.map(function (s) {
        return '"' + encodeURIComponent(String(s).replace(/"/g, '')) + '"';
      }).join(',') + ')'
    : '';

  Promise.all([
    sbGet('weekly_checklist_metrics', 'active=eq.true&order=sort_order'),
    sbGet('weekly_checklist', weekQ + storeFilter),
    /* Последното изпращане за тази седмица — от него зависи надписът на
       бутона („Изпрати" срещу „Изпрати поправка") и редът „Последно
       изпратено" в прозорчето. Номерът на версията се чете ПАК при самото
       изпращане, не оттук: между отварянето на таба и натискането на бутона
       може да мине половин ден и друг да е пратил. */
    sbGet('weekly_checklist_sends',
      'year=eq.' + checklistYear + '&week_number=eq.' + checklistWeek +
      '&order=version.desc&limit=1'),
    /* Обектите идват от users през общия филтър isReportableStore() — 18.
       НЕ таблицата stores: тя брои и ЦО, двата склада и обекти без нито
       един акаунт (23 реда), тоест мрежата би имала пет реда, които няма
       кой да отметне. Същият източник като отчетите, „Днес" и Палети. */
    storeMode ? Promise.resolve(ownStores)
      : regionalMode ? loadReportableStores().then(function (all) {
          return (Array.isArray(all) ? all : []).filter(function (s) { return regionScope.indexOf(s) >= 0; });
        })
      : loadReportableStores(),
    /* Становищата на обектите за седмицата (етап 3А). Липсваща таблица или
       провал → [] (sbGet), тоест мрежата се рисува и без тях. */
    sbGet('weekly_checklist_responses', weekQ + storeFilter),
    /* Затворена ли е седмицата (checklist-live-calc, етап 2). Провал → []
       → показва се живо — стойностите пак са верни към момента. */
    sbGet('weekly_checklist_freezes', weekQ + '&select=year,week_number', true),
    /* Снимките на колоните със срок (етап Б). Провал → [] → „още рано" се
       решава само по датата. */
    sbGet('weekly_checklist_snapshots', weekQ + '&select=year,week_number,metric_key,taken_by', true)
  ]).then(function (res) {
    checklistSnapshots = Array.isArray(res[6]) ? res[6] : [];
    checklistMetrics = Array.isArray(res[0]) ? res[0] : [];
    checklistRows = Array.isArray(res[1]) ? res[1] : [];
    var sends = Array.isArray(res[2]) ? res[2] : [];
    /* В режим на обекта „изпратена ли е" решава какво изобщо се вижда —
       затова седмицата се сверява и тук, не само в заявката. */
    if (storeMode) sends = sends.filter(function (s) {
      return s && Number(s.year) === checklistYear && Number(s.week_number) === checklistWeek;
    });
    checklistLastSend = sends[0] || null;
    checklistStores = Array.isArray(res[3]) ? res[3] : [];
    checklistResponses = Array.isArray(res[4]) ? res[4] : [];
    checklistWeekFrozen = (Array.isArray(res[5]) ? res[5] : []).some(function (f) {
      return f && Number(f.year) === checklistYear && Number(f.week_number) === checklistWeek;
    });
    /* Неизпратена седмица в режим на обекта излиза празна — стойностите
       там още не са оценка. */
    if (storeMode && !checklistLastSend) {
      checklistRows = []; checklistResponses = [];
      return null;
    }
    /* ЖИВО ИЛИ ЗАМРАЗЕНО (checklist-live-calc, етап 2, решение на Тенчо
       26.10.2026). Затворената седмица се показва от записаното в
       weekly_checklist. Незатворената — от checklist_portal_values() в
       базата, само в паметта: при отваряне НИЩО не се пише. До етап 2 тук
       стоеше checklistFillPortalValues(), която пишеше portal_value при
       всяко отваряне — снимка от момента на отварянето, която после не се
       местеше (Теодор, 26.10). Рендерът е СЛЕД живите стойности — иначе
       мрежата мигва веднъж празна. */
    /* Подробностите за сторната (▾) — паралелно, никога не отхвърлят. */
    var wr = checklistLoadWrDetails();
    if (checklistWeekFrozen) return wr;
    return Promise.all([checklistLoadLiveValues(), wr]);
  }).then(function () {
    renderChecklist();
  }).catch(function () {
    checklistMetrics = []; checklistRows = []; checklistStores = [];
    checklistLastSend = null; checklistResponses = []; checklistWeekFrozen = null;
    checklistWrDetails = null;
    renderChecklist();
  });
}

/* Живите стойности за показаната седмица от checklist_portal_values() —
   ЕДНОТО правило в базата (етап 1, сверено с checklist.js клетка по клетка).
   Слагат се в checklistRows като portal_value САМО В ПАМЕТТА:
     · ред има → portal_value се заменя (и с NULL — живото казва „няма");
     · ред няма и стойност има → нов ред в паметта, без id (в базата го няма);
     · колона, която функцията не връща (ръчна) → не се пипа.
   Само за показаните обекти (в режим на обекта — неговият ред).
   Провал → червен toast и мрежата се рисува с това, което е записано —
   не празна без обяснение. Никога не отхвърля. */
function checklistLoadLiveValues() {
  return sbGetOk('rpc/checklist_portal_values',
    'p_year=' + checklistYear + '&p_week=' + checklistWeek).then(function (res) {
    if (!res || !res.ok) {
      toast('Чек лист: живите стойности не се заредиха (' + ((res && res.error) || 'грешка') +
        ') — показано е записаното', '#dc2626');
      return;
    }
    checklistApplyLiveValues(res.rows);
  });
}

function checklistApplyLiveValues(rows) {
  var idx = checklistIndex();
  var shown = {};
  checklistStores.forEach(function (s) { shown[s] = 1; });
  (Array.isArray(rows) ? rows : []).forEach(function (r) {
    if (!r || !shown[r.store_name] || !r.metric_key) return;
    var v = (r.value === undefined || r.value === '') ? null : r.value;
    var row = idx[r.store_name + ' ' + r.metric_key];
    if (row) { row.portal_value = v; return; }
    if (v === null) return;
    row = {
      year: checklistYear, week_number: checklistWeek,
      store_name: r.store_name, metric_key: r.metric_key,
      portal_value: v, control_value: null, control_num: null, comment: null
    };
    checklistRows.push(row);
    idx[r.store_name + ' ' + r.metric_key] = row;
  });
}

/* Последната седмица с изпращане → {year, week} или null. Максимумът се
   смята и тук, не само в order-а на заявката: един ред повече не струва
   нищо, а грешен ред би отворил чужда седмица. */
function checklistLatestSentWeek() {
  return sbGet('weekly_checklist_sends',
    'select=year,week_number&order=year.desc,week_number.desc&limit=1').then(function (rows) {
    var best = null;
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      var y = Number(r && r.year), w = Number(r && r.week_number);
      if (!y || !w) return;
      if (!best || y > best.year || (y === best.year && w > best.week)) best = { year: y, week: w };
    });
    return best;
  }).catch(function () { return null; });
}

/* ═══════════════════════════════════════════════════════════════════════════
   PORTAL_VALUE — какво казва порталът
   ═══════════════════════════════════════════════════════════════════════════ */

/* КОИ показатели се пълнят автоматично и В КАКЪВ ВИД.
   Ключът е metric.key, а НЕ uuid: uuid-тата се четат от source в
   weekly_checklist_metrics и никъде тук не са заковани.

   Защо режимът стои в кода, а дните — не:
     · ДНИТЕ идват от recurring_tasks.due_weekdays на самата задача. Смени
       ли се срокът в Бюлетина, чек листът го следва — това е желаното.
     · РЕЖИМЪТ (да/не срещу брой) е формат на КОЛОНА от бланката на
       контролинга, не свойство на задачата. Изведеше ли се например от
       due_window, едно отмятане на превключвател в Бюлетина щеше тихо да
       смени „4/5" на „да" в чужд документ.

   'file_none' (28.09.2026, „ПРЕОЦЕНКА-ЗАДЪЛЖИТЕЛНА") е единственият режим,
   който НЕ иска due_weekdays: задачата е file_comment без дни и прозорецът е
   цялата показана седмица (Пн–Нд, по датата на явяването — пренесеното се
   брои по postponed_to). Отмятане с прикачен файл → da; всичко друго → ne.

   ПОРТАЛЪТ НЕ ДАВА „нямат". Бюлетинът ИЗИСКВА файл за file_comment, тоест
   обект без преоценка пак прикачва нещо и отмятането изглежда като подадена
   преоценка. Реален случай, седмица 37: Дупница с коментар „тази седмица
   няма преоценка" и прикачен файл — контролингът отметна „нямат", правило
   „само коментар → нямат" би дало „да". Затова nyamat остава САМО ръчно
   (control_value); разликата между „не" и „нямат" я прави човек, който е
   прочел коментара.

   От 22.10.2026 още три колони идват от постоянни задачи, които Бюлетинът
   вече отмята сам (миграция weekly_checklist_portal_columns):
     · srok_godnost     ← „СПИСЪК СТОКА ЗА ВРЪЩАНЕ" (сряда; отмята се от
       stock_returns source='complaint' при потвърждение от обекта) → da/ne;
     · razliki_dostavka ← „РАЗЛИКИ ЛОГИСТИЧНИ СКЛАДОВЕ" (Пон–Пет) → „3/5" —
       колко дни обектът е бил без необработена разлика;
     · zanulyavane_lm — свързана на 23.10 със „ЗАРЕЖДАНЕ АРТИКУЛИ НА Л.М.",
       ВЪРНАТА НА РЪЧНА на 28.10.2026 (решение на Тенчо: друг вид задача,
       Миглена я отмята ръчно; миграция weekly_checklist_zanulyavane_manual).
   Докато миграцията не е приложена, редовете са с source 'manual' и
   checklistAutoMetrics() ги прескача — записът тук сам не пълни нищо.

   От 24.11.2026 (седмица 48; решение на Тенчо по писмо на Миглена Павлова)
   и stoka_vrashtane ← „СПИСЪК СТОКА ЗА ИЗТЕГЛЯНЕ ПО РАЗЛИКИ" (сряда) → da/ne,
   точно като srok_godnost. Отметката я слага stock_returns_sync_completions()
   по редовете source='diff', потвърдени от обекта, и след срядата се
   замразява. Дотогава колоната беше 'module:returns' — „обработени/всички"
   за ЦЯЛАТА таблица към момента на затварянето, тоест ред от четвъртък или
   петък излизаше като необработен. Седмиците 40–47 са замразени и остават
   с брой (миграция weekly_checklist_stoka_vrashtane_task).

   РЪЧНИ ЗАСЕГА (source 'manual'): razhodi, dogovoreni_returi, zanulyavane_lm. Свързването
   на всяка от тях е смяна на source в weekly_checklist_metrics
   ('recurring:<uuid>' или 'module:<id>') плюс ред ТУК (режим) или в CHECKLIST_MODULE_FILL (модул). Нищо в рендера,
   писмото или седмичния отчет не е заковано към броя или ключовете на
   колоните — нова колона идва само от реда в таблицата.

   ОТ 26.10.2026 (checklist-live-calc, етап 2) ТОВА Е ДОКУМЕНТАЦИЯ И ЕТАЛОН,
   не източник: режимът на колоната е в weekly_checklist_metrics.portal_mode,
   а таба го смята checklist_portal_values() в базата. Правилото долу
   (checklistPortalPlan и сие) остава ЕТАЛОНЪТ, срещу който
   tools/checklist-parity.js сверява функцията, и се тества директно през
   checklistComputePortalValues(). Нова колона → ред в portal_mode И тук. */
var CHECKLIST_PORTAL_MODE = {
  revizia_953:    'any',       /* има ли поне едно отмятане в прозореца → da/ne */
  revizia_grupi:  'any',       /* „РЕВИЗИЯ ГРУПИ", Пон–Сря → da/ne */
  spravka_minusi: 'count',     /* колко РАЗЛИЧНИ дни са отметнати → „4/5" */
  preocenka:      'file_none', /* файл → da, иначе ne; nyamat само ръчно;
                                  задача не-file_comment (пилотът) → отметка → da */
  srok_godnost:     'any',     /* „СПИСЪК СТОКА ЗА ВРЪЩАНЕ", сряда → da/ne */
  stoka_vrashtane:  'any',     /* „СПИСЪК СТОКА ЗА ИЗТЕГЛЯНЕ ПО РАЗЛИКИ", сряда → da/ne (24.11.2026) */
  razliki_dostavka: 'count'    /* „РАЗЛИКИ ЛОГИСТИЧНИ СКЛАДОВЕ", Пон–Пет → „3/5" */
};

/* 'recurring:<uuid>' → '<uuid>'. Всичко друго ('module:kasa', 'manual',
   празно) → null, тоест показателят не се пълни. */
function checklistRecurringId(metric) {
  var src = metric && metric.source;
  if (typeof src !== 'string' || src.indexOf('recurring:') !== 0) return null;
  var id = src.slice(10).trim();
  return id || null;
}

function checklistAutoMetrics() {
  return checklistMetrics.filter(function (m) {
    return !!CHECKLIST_PORTAL_MODE[m.key] && !!checklistRecurringId(m);
  });
}

/* Стойността за ЕДИН обект.
   hits е множеството РАЗЛИЧНИ дати с отмятане — оттам „два записа в един ден
   се броят за един". Denom е броят дни в срока на задачата, не заковано 5,
   и от 12.09.2026 е РАЗЛИЧЕН ЗА РАЗЛИЧНИТЕ ОБЕКТИ — виж checklistPortalPlan().

   ЧАСЪТ НЕ СЕ ПРОВЕРЯВА И НЕ СЕ ПРАВИМ, ЧЕ СЕ ПРОВЕРЯВА. Задачата има час
   (16:00 и 20:00), но task_completions пази completion_date — ДАТА, без
   час. Отмятане в 23:50 е неразличимо от отмятане в 9:00. Ако някой ден
   потрябва „в срок до часа", първо трябва да се пази часът. */
function checklistPortalValueFor(mode, hits, denom) {
  /* При 'file_none' hits е готовата стойност на обекта ('da'),
     не множество дати — виж checklistFileNonePlan(). */
  if (mode === 'file_none') return hits || 'ne';
  var n = hits ? Object.keys(hits).length : 0;
  if (mode === 'count') return n + '/' + denom;
  return n > 0 ? 'da' : 'ne';
}

/* Разбива отмятанията по обект и дата за ЕДИН показател.
   Връща null, когато правилото не е известно (липсва задача или тя няма
   due_weekdays) — тогава показателят не се пълни, вместо да се гадае.

   ═══ ОТЛАГАНЕ С ДАТА (task_completions.postponed_to, 12.09.2026) ═══════
   Явяването се брои там, където РЕАЛНО се очаква — по postponed_to, не по
   completion_date. Същото правило като в седмичния отчет:
     · пренесено в ДРУГА седмица → излиза и от числителя, И от знаменателя
       на старата седмица (работата не е отменена, а преместена) и влиза в
       седмицата на postponed_to;
     · пренесено в рамките на СЪЩАТА седмица → брои се веднъж, по НОВАТА
       дата. Тя може да е извън due_weekdays (петък→събота) — денят на
       задачата вече е събота и отмятането там е в срок;
     · стар ред с postponed_to NULL → както досега, на първоначалния си ден.
   Затова знаменателят е ПО ОБЕКТ: два обекта в една седмица могат да
   дължат различен брой явявания. denomFor(store) го дава; `denom` остава
   базата (дните от срока) за четимост и за съобщения.

   Едно уточнение за ДАТАТА на попадението. Пренесеното в ден, в който
   задачата и без това е дължима (пон→ср при срок Пон–Пет), се записва на
   ПЪРВОНАЧАЛНАТА си дата: слятият ред при отмятане пише done и за двата дни,
   тоест покрити са и двете явявания. По новата дата двете щяха да се слеят в
   едно попадение и обектът щеше да губи ден, който е отработил — 4/5 при
   свършени пет. Пренесеното в НЕдължим ден (петък→събота) се брои по новата
   дата, защото денят на задачата вече е събота; две явявания, пренесени в
   един и същи недължим ден, покриват ЕДИН ден и множеството ги слива
   нарочно. */
function checklistPortalPlan(metric, task, comps, weekISO) {
  var mode = CHECKLIST_PORTAL_MODE[metric.key];
  if (mode === 'file_none') return task ? checklistFileNonePlan(comps, weekISO, task) : null;
  var days = (task && Array.isArray(task.due_weekdays)) ? task.due_weekdays : null;
  if (!mode || !days || !days.length) return null;

  /* Само дните от срока на задачата, преведени в дати от ПОКАЗАНАТА
     седмица. Отмятане в четвъртък по задача „Пон–Сря" не влиза. */
  var allowed = {};
  days.forEach(function (i) { if (weekISO[i]) allowed[weekISO[i]] = 1; });
  var wkLo = weekISO[0], wkHi = weekISO[6];

  var hits = {}, delta = {}, seen = {};
  /* ДНИТЕ БЕЗ ОТМЕТКА (етап А на checklist-store-gaps, 23.11.2026) — за
     блока „Пропуски на <обект>" в писмото. Само се ЗАПИСВАТ тук; стойността
     и знаменателят не зависят от тях. moveDays[store]: {del:{дата}, add:{дата}}
     — очакваните дни се местят по същите пренасяния, по които мърда delta;
     doneDays[store] — дните, покрити от свършено отмятане (по новата дата, а
     при пренесено в дължим ден — и по първоначалната: слятият ред покрива
     и двете). Виж missFor() долу. */
  var moveDays = {}, doneDays = {};
  function mv(store) { return moveDays[store] || (moveDays[store] = { del: {}, add: {} }); }
  comps.forEach(function (c) {
    /* Липсваща completion_date отпада — 19 такива записа стоят в базата
       отпреди полето да се пълни и иначе биха се броили за всяка седмица
       завинаги (същият фантом, който report.js вече изключва). */
    if (!c || !c.completion_date || !c.store_name) return;
    /* Двете заявки (по completion_date и по postponed_to) се ЗАСТЪПВАТ при
       отлагане в рамките на седмицата — един и същи ред идва два пъти. */
    if (c.id) { if (seen[c.id]) return; seen[c.id] = 1; }
    var orig = String(c.completion_date).slice(0, 10);
    var eff = taskDueDateFor(orig, c);
    var effInWeek = eff >= wkLo && eff <= wkHi;
    var origIsDue = !!allowed[orig];
    /* Знаменателят мърда САМО при пренесено явяване и само в двете посоки:
       изнесено от седмицата (−1) и внесено в нея (+1). Пренесено вътре в
       седмицата не мени нищо. */
    if (c.postponed_to) {
      if (origIsDue && !effInWeek) delta[c.store_name] = (delta[c.store_name] || 0) - 1;
      else if (!origIsDue && effInWeek) delta[c.store_name] = (delta[c.store_name] || 0) + 1;
      /* Очакваните дни: изнесено → денят отпада; внесено или преместено в
         недължим ден от седмицата → очаква се на новата дата. */
      if (origIsDue && (!effInWeek || !allowed[eff])) mv(c.store_name).del[orig] = 1;
      if (effInWeek && !allowed[eff]) mv(c.store_name).add[eff] = 1;
    }
    /* Принадлежи ли явяването на ТАЗИ седмица: пренесеното — по новата си
       дата, всичко останало — по дължимия ден. */
    var belongs = c.postponed_to ? effInWeek : origIsDue;
    /* status !== 'done' не се брои: 'postponed' е отложена, не свършена. */
    if (!belongs || c.status !== 'done') return;
    /* Датата на попадението — виж уточнението в коментара на функцията:
       пренесено в ДЪЛЖИМ ден → първоначалната дата (двете явявания остават
       две); пренесено в недължим ден → новата. */
    var key = (c.postponed_to && allowed[eff]) ? orig : eff;
    if (!hits[c.store_name]) hits[c.store_name] = {};
    hits[c.store_name][key] = 1;
    var dd = doneDays[c.store_name] || (doneDays[c.store_name] = {});
    dd[eff] = 1; dd[key] = 1;
  });
  return {
    mode: mode, denom: days.length, hits: hits,
    denomFor: function (store) { return days.length + (delta[store] || 0); },
    /* Дните от показаната седмица, в които обектът дължи отмятане и няма
       свършено — подредени ISO дати. При необичайно пренасяне (две явявания
       в един ден) броят може да не съвпадне с M − N; тогава писмото не
       показва дни (checklistStoreGaps сверява). */
    missFor: function (store) {
      var m = moveDays[store] || { del: {}, add: {} }, dd = doneDays[store] || {}, exp = {};
      Object.keys(allowed).forEach(function (d) { if (!m.del[d]) exp[d] = 1; });
      Object.keys(m.add).forEach(function (d) { exp[d] = 1; });
      return Object.keys(exp).filter(function (d) { return !dd[d]; }).sort();
    }
  };
}

/* Режим 'file_none': задача без дни, прозорецът е цялата показана седмица.
   hits[store] е 'da' (поне едно свършено отмятане с прикачен файл). Обект
   без такова липсва от hits и checklistPortalValueFor го дава като 'ne' —
   включително отмятане само с коментар (защо — виж CHECKLIST_PORTAL_MODE).
   Файлът е в task_completions.files (jsonb масив). Снимките (photos) НЕ са
   файл: задачата иска документ и Бюлетинът за file_comment не качва снимки.

   ФАЙЛ СЕ ИСКА САМО ОТ ЗАДАЧА 'file_comment' (16.11.2026, решение А на
   Тенчо). task е задачата, която важи ЗА ОБЕКТА (checklistTaskForStore), с
   task_type от версията за седмицата. Друг вид — пилотната „ПРЕОЦЕНКА
   ЗАДЪЛЖИТЕЛНА" ('info', отмята се в Бюлетина, без файл) — дава 'da' при
   свършено отмятане НА САМАТА НЕЯ в седмицата. Отметките по другите задачи
   от групата не се броят за нея: иначе отметка без файл по file_comment
   задачата би минала за „да". Правилото е по вида, не по id или списък
   обекти — пилотът се разширява само с target_stores, без промяна тук.
   Липсващ task_type (в базата е NOT NULL, тоест само провалена/непълна
   заявка) → старото правило с файл: несигурното не се пуска като „да".
   Същото в checklist_portal_values() (coalesce към 'file_comment'). */
function checklistFileNonePlan(comps, weekISO, task) {
  var needFile = !task || !task.task_type || task.task_type === 'file_comment';
  var ownId = (task && task.id != null) ? String(task.id) : null;
  var wkLo = weekISO[0], wkHi = weekISO[6];
  var hits = {}, seen = {};
  comps.forEach(function (c) {
    if (!c || !c.completion_date || !c.store_name) return;
    if (c.id) { if (seen[c.id]) return; seen[c.id] = 1; }
    if (c.status !== 'done') return;
    /* Пренесеното се брои по новата си дата — същото като при другите режими. */
    var eff = taskDueDateFor(String(c.completion_date).slice(0, 10), c);
    if (!(eff >= wkLo && eff <= wkHi)) return;
    if (!needFile) {
      if (ownId && String(c.recurring_task_id) === ownId) hits[c.store_name] = 'da';
      return;
    }
    var files = c.files;
    if (typeof files === 'string') { try { files = JSON.parse(files); } catch (e) { files = null; } }
    if (Array.isArray(files) && files.length) hits[c.store_name] = 'da';
  });
  return { mode: 'file_none', denom: 1, hits: hits, denomFor: function () { return 1; } };
}

/* НЕ СЕ ВИКА от 26.10.2026 (етап 2) — само от checklistFillPortalValues, която
   също не се вика. Етап 3 ги маха.
   Записва САМО portal_value. control_value, control_num и comment не влизат
   в тялото — при resolution=merge-duplicates PostgREST обновява единствено
   подадените колони, тоест отсъствието им е защитата на ръчната работа.
   По същата причина тук НЯМА updated_by/updated_at: те описват кой и кога е
   отметнал, а това не е отмятане на човек. */
function checklistWritePortalValues(changes) {
  var body = changes.map(function (ch) {
    return {
      year: checklistYear,
      week_number: checklistWeek,
      store_name: ch.store,
      metric_key: ch.metric_key,
      portal_value: ch.value
    };
  });
  var url = API + '/weekly_checklist?on_conflict=year,week_number,store_name,metric_key';
  return fetch(url, {
    method: 'POST',
    headers: Object.assign({}, H, { 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(body)
  }).then(function (r) {
    if (r.ok) return { ok: true };
    return r.json().catch(function () { return null; }).then(function (d) {
      return { ok: false, error: (d && (d.message || d.hint)) || ('HTTP ' + r.status) };
    });
  }).catch(function (e) {
    return { ok: false, error: (e && e.message) || 'мрежов срив' };
  });
}

/* 'module:<id>' → '<id>'. Другите източници → null. */
function checklistModuleId(metric) {
  var src = metric && metric.source;
  if (typeof src !== 'string' || src.indexOf('module:') !== 0) return null;
  var id = src.slice(7).trim();
  return id || null;
}

/* МОДУЛНИТЕ ИЗТОЧНИЦИ.
   Ключът е идентификаторът от source ('module:<id>'), не metric.key: така
   преименуван показател не изключва мълчаливо пълненето, а нов показател от
   вече познат модул работи без нито ред нов код.

   Всеки запис казва само три неща — коя таблица, кои колони и как се смята
   стойността за ЕДИН обект. Общият обход е един за всички (виж
   checklistModuleChanges) и точно затова тук няма отделен клон за всеки
   модул.

   Запис с load() тегли данните си сам — за източник, който не е „цялата
   таблица": wrong_receipt филтрира по показаната седмица и брои редовете на
   бланките от втора таблица. load() връща масив редове със store_name, или
   не-масив, когато за седмицата нищо не бива да се пише (бъдеща седмица).
   transit минава по стария път (table + query), без промяна.

   'module:kasa' вече не се пълни от нищо: „Сторна по грешни приеми" имаше
   този source, докато нямаше договорено правило. Правилото (28.09.2026) е
   wrong_receipt по-долу — смяната на source е в
   checklist-wrong-receipt-source.sql. Липсващ запис тук значи „не се
   пълни", не грешка.

   'module:returns' (Стока за връщане — „обработени/всички" stock_returns
   source='diff' към момента) е МАХНАТ на 24.11.2026: колоната stoka_vrashtane
   вече идва от постоянната задача „СПИСЪК СТОКА ЗА ИЗТЕГЛЯНЕ ПО РАЗЛИКИ"
   (CHECKLIST_PORTAL_MODE). Друг показател с този source няма. */
var CHECKLIST_MODULE_FILL = {
  transit: {
    table: 'goods_transit',
    query: 'select=store_name,direction,status,reviewed_at,recon_at&archived_at=is.null',
    value: function (rows) { return checklistTransitValue(rows); }
  },
  wrong_receipt: {
    table: 'differences_reports',
    load: function () { return checklistWrongReceiptRows(); },
    value: function (rows) { return checklistWrongReceiptValue(rows); }
  }
};

/* Показаната седмица като полуотворен интервал [понеделник 00:00, следващ
   понеделник 00:00) в МЕСТНО време — същият weekDays(), по който чек листът
   смята седмицата навсякъде (порталът се отваря в България). toISOString()
   после го превежда в UTC за сравнение с timestamptz. */
function checklistWeekBounds() {
  var from = new Date(weekDays(checklistWeek, checklistYear)[0]);
  from.setHours(0, 0, 0, 0);
  var to = new Date(from);
  to.setDate(to.getDate() + 7);
  return { from: from, to: to };
}

/* „Сторна по грешни приеми" (правило от 28.09.2026): бланките с
   direction='wrong_receipt', ПОДАДЕНИ (created_at) в показаната седмица, и
   редовете им в stock_differences. Всички сторна еднакво — от ЦО и от
   магазина. Касата няма нищо общо, въпреки стария source 'module:kasa'.
   Бъдеща седмица → null (нищо не се пише). Редовете се теглят на порции по
   id на бланките, за да не расте URL-ът; двете заявки минават през
   checklistGetAll — провал в която и да е спира показателя изцяло. */
var CHECKLIST_WR_BATCH = 100;
function checklistWrongReceiptRows() {
  var b = checklistWeekBounds();
  if (b.from.getTime() > Date.now()) return Promise.resolve(null);
  return checklistGetAll('differences_reports',
    'direction=eq.wrong_receipt' +
    '&created_at=gte.' + encodeURIComponent(b.from.toISOString()) +
    '&created_at=lt.' + encodeURIComponent(b.to.toISOString()) +
    '&select=id,store_name,created_at'
  ).then(function (reps) {
    if (!reps.length) return [];
    var ids = reps.map(function (r) { return r.id; });
    var batches = [];
    for (var i = 0; i < ids.length; i += CHECKLIST_WR_BATCH) batches.push(ids.slice(i, i + CHECKLIST_WR_BATCH));
    return Promise.all(batches.map(function (part) {
      return checklistGetAll('stock_differences', 'report_id=in.(' + part.join(',') + ')' +
        '&select=id,report_id,order_number,material_code,material_name,quantity');
    })).then(function (parts) {
      /* items — САМО за подробностите в клетката (checklistWrDetailsHtml,
         19.11.2026). Стойността „бланки/редове" брои items.length, както
         преди броеше редовете; новите колони не я пипат. */
      var items = {};
      parts.forEach(function (p) {
        p.forEach(function (l) {
          if (!l || !l.report_id) return;
          (items[l.report_id] = items[l.report_id] || []).push({
            order_number: l.order_number, material_code: l.material_code,
            material_name: l.material_name, quantity: l.quantity
          });
        });
      });
      return reps.map(function (r) {
        var it = items[r.id] || [];
        return { store_name: r.store_name, created_at: r.created_at, lines: it.length, items: it };
      });
    });
  });
}

/* ПОДРОБНОСТИ „какво е сторнирано" (Цветелина, 07.11.2026; решение на
   Тенчо 19.11.2026 — САМО в портала, не в писмото, отчета и „Днес").
   Стойността в клетката остава от checklist_portal_values() (или
   control_num); тук се тегли само списъкът, ВЕДНЪЖ при отваряне на таба,
   със същото правило (checklistWrongReceiptRows) — без заявка при клик.
   checklistWrDetails: { обект: [бланка…] } или null — не е заредено /
   провал / бъдеща седмица. null → никъде няма ▾ (не празен списък). */
var checklistWrDetails = null;
function checklistLoadWrDetails() {
  checklistWrDetails = null;
  var has = checklistMetrics.some(function (m) { return checklistModuleId(m) === 'wrong_receipt'; });
  if (!has) return Promise.resolve();
  return checklistWrongReceiptRows().then(function (rows) {
    if (!Array.isArray(rows)) return;
    var by = {};
    rows.forEach(function (r) {
      if (!r || !r.store_name) return;
      (by[r.store_name] = by[r.store_name] || []).push(r);
    });
    Object.keys(by).forEach(function (s) {
      by[s].sort(function (a, b) { return String(a.created_at || '').localeCompare(String(b.created_at || '')); });
    });
    checklistWrDetails = by;
  }, function () { checklistWrDetails = null; });
}

/* ▾ до стойността — само за колоната wrong_receipt, само ако за обекта има
   заредени бланки и показаното в клетката не е празно или „0/0". */
function checklistWrToggleHtml(metric, store, row) {
  if (checklistModuleId(metric) !== 'wrong_receipt' || !checklistWrDetails) return '';
  var reps = checklistWrDetails[store];
  if (!reps || !reps.length || !row) return '';
  var shown = (row.control_num !== null && row.control_num !== undefined && row.control_num !== '')
    ? String(row.control_num) : String(row.portal_value || '');
  if (shown === '' || shown === '0/0') return '';
  return '<button type="button" class="cl-wr-btn" title="Какво е сторнирано"' +
    ' style="margin-left:4px;padding:0 4px;font-size:11px;line-height:1.3;border:1px solid #cbd5e1;' +
    'border-radius:4px;background:#fff;color:#334155;cursor:pointer;">▾</button>';
}

/* Списъкът под стойността: по бланка — дата на подаване, поръчка(и), редове. */
function checklistWrDetailsHtml(store) {
  var reps = (checklistWrDetails && checklistWrDetails[store]) || [];
  return '<div class="cl-wr-list" style="margin-top:4px;text-align:left;font-size:11px;color:#334155;' +
    'background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:4px 6px;cursor:default;">' +
    reps.map(function (r) {
      var d = r.created_at ? new Date(r.created_at) : null;
      var day = d && !isNaN(d.getTime()) ? checklistPad2(d.getDate()) + '.' + checklistPad2(d.getMonth() + 1) : '—';
      var orders = [];
      (r.items || []).forEach(function (it) {
        var o = it && it.order_number;
        if (o && orders.indexOf(String(o)) < 0) orders.push(String(o));
      });
      return '<div class="cl-wr-rep" style="margin:2px 0;">' +
        '<div style="font-weight:600;">' + esc(day) + ' · поръчка ' + esc(orders.join(', ')) + '</div>' +
        (r.items || []).map(function (it) {
          var q = (it.quantity === null || it.quantity === undefined) ? '' : String(it.quantity);
          return '<div class="cl-wr-line" style="padding-left:8px;">' + esc(it.material_code) + ' — ' +
            esc(it.material_name) + ' × ' + esc(q) + '</div>';
        }).join('') +
      '</div>';
    }).join('') +
  '</div>';
}

/* Клик по ▾: отваря/затваря списъка в същата клетка. Не стига до клетката —
   иначе контролингът би завъртял стойността / отворил полето за число. */
function checklistWrToggleClick(ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  var btn = this;
  var td = btn.parentNode;
  var ctx = td && checklistCellCtx(td);
  if (!ctx) return;
  var open = td.querySelector('.cl-wr-list');
  if (open) { open.parentNode.removeChild(open); btn.textContent = '▾'; return; }
  td.insertAdjacentHTML('beforeend', checklistWrDetailsHtml(ctx.store));
  var list = td.querySelector('.cl-wr-list');
  if (list) list.addEventListener('click', function (e) { e.stopPropagation(); });
  btn.textContent = '▴';
}

/* „бланки/редове" за един обект: „2/5" = 2 сторнирани поръчки с общо 5
   позиции. Без сторна за седмицата → „0/0": за брояч нулата е информация
   (за разлика от „Стока за връщане", където празното значи „няма какво"). */
function checklistWrongReceiptValue(rows) {
  var lines = 0;
  rows.forEach(function (r) { lines += (r && r.lines) || 0; });
  return rows.length + '/' + lines;
}

/* ГРУПАТА НА КОЛОНАТА (30.10.2026, решение А на Тенчо от 29.10).
   Колоната брои не само задачата от source, а всяка постоянна задача, която
   ЗА ПОКАЗАНАТА СЕДМИЦА има същия linked_module (полето е във версиите —
   recurring_task_versions; в recurring_tasks често е NULL) и важи за нея
   (периоди, а без тях active — както recurringTasksForWeek). Повод: от 26.10
   „СПРАВКА МИНУСИ" е две задачи — 03c44560 (13 обекта) и 5a4e0562 (Гоце
   Делчев, Монтана, Петрич, Троян, Шумен) — и колоната виждаше само първата.
   Задачата от source е винаги първа и винаги в групата; без linked_module
   групата е само тя, тоест старото поведение. Огледално на grp в
   checklist_portal_values() (миграция 20261030120000). */
function checklistTaskGroup(anchorId, taskById, periods, mondayISO) {
  var anchor = taskById[anchorId];
  var lm = anchor && anchor.linked_module;
  var group = [String(anchorId)];
  if (!lm) return group;
  var has = {};
  (Array.isArray(periods) ? periods : []).forEach(function (p) { if (p) has[String(p.recurring_task_id)] = 1; });
  Object.keys(taskById).sort().forEach(function (id) {
    var t = taskById[id];
    if (id === String(anchorId) || !t || t.linked_module !== lm) return;
    var valid = has[id] ? recurringValidForWeek(id, mondayISO, periods) : !!t.active;
    if (valid) group.push(id);
  });
  return group;
}

/* Коя задача от групата важи ЗА ОБЕКТА: тя дава дните, знаменателя,
   периода и изключването. Изрично в target_stores (на версията за седмицата)
   > без списък (за всички) > нито една → задачата от source. При равенство —
   задачата от source, после по id (group е подреден така). */
function checklistTaskForStore(group, taskById, store) {
  var best = group[0], bestRank = -1;
  group.forEach(function (id) {
    var t = taskById[id];
    var ts = t && Array.isArray(t.target_stores) ? t.target_stores : null;
    var rank = (!ts || !ts.length) ? 1 : (ts.indexOf(store) >= 0 ? 2 : 0);
    if (rank > bestRank) { best = id; bestRank = rank; }
  });
  return bestRank > 0 ? best : group[0];
}

/* Промените от постоянните задачи. Връща Promise с масив
   {store, metric_key, value} — само за клетките, чиято стойност се МЕНИ. */
function checklistRecurringChanges(idx) {
  var autos = checklistAutoMetrics();
  if (!autos.length) return Promise.resolve([]);

  var anchorIds = autos.map(checklistRecurringId);
  var weekISO = weekDays(checklistWeek, checklistYear).map(toLocalISO);

  /* Кандидатите за група — всички задачи с linked_module в реда ИЛИ в някоя
     версия. Кой реално влиза, се решава след сливането с версията за
     седмицата (checklistTaskGroup). Провалена заявка → само задачите от
     source, тоест старото поведение. */
  return Promise.all([
    sbGet('recurring_tasks', 'linked_module=not.is.null&select=id').catch(function () { return []; }),
    sbGet('recurring_task_versions', 'linked_module=not.is.null&select=recurring_task_id').catch(function () { return []; })
  ]).then(function (cand) {
    var ids = anchorIds.slice(), seenId = {};
    ids.forEach(function (x) { seenId[x] = 1; });
    (Array.isArray(cand[0]) ? cand[0] : []).concat(Array.isArray(cand[1]) ? cand[1] : []).forEach(function (r) {
      var x = r ? String(r.id || r.recurring_task_id || '') : '';
      if (x && !seenId[x]) { seenId[x] = 1; ids.push(x); }
    });
    return checklistRecurringChangesFor(idx, autos, ids, weekISO);
  });
}

function checklistRecurringChangesFor(idx, autos, ids, weekISO) {
  return Promise.all([
    sbGet('recurring_tasks', 'id=in.(' + ids.join(',') + ')&select=id,due_weekdays,target_stores,linked_module,active,task_type'),
    /* Дните са СЪДЪРЖАНИЕ по седмици (recurring_task_versions, 24.09.2026):
       редакция за показаната седмица мени знаменателя („2 от 3 дни"), но не
       и за другите. Версиите са само за тези задачи. target_stores и
       linked_module — за групата (checklistTaskGroup). */
    sbGet('recurring_task_versions', 'recurring_task_id=in.(' + ids.join(',') + ')&select=recurring_task_id,from_monday,to_monday,due_weekdays,target_stores,linked_module,task_type')
      .catch(function () { return []; }),
    /* Прозорецът е самата показана седмица. Заявката вече изключва
       записите без дата — PostgREST не връща NULL при gte/lte.
       id влиза в select-а заради обединяването с четвъртата заявка: при
       отлагане в рамките на седмицата един и същи ред идва по двата пътя.
       files е за режим 'file_none' (преоценката). */
    sbGet('task_completions',
      'recurring_task_id=in.(' + ids.join(',') + ')' +
      '&completion_date=gte.' + weekISO[0] + '&completion_date=lte.' + weekISO[6] +
      '&select=id,recurring_task_id,store_name,status,completion_date,postponed_to,files'),
    /* Изключванията за ПОКАЗАНАТА седмица — ключът е от понеделника ѝ, по
       същия начин като в Бюлетина (recurringSkipWeekOf в shared.js). */
    loadRecurringSkips(recurringSkipWeekOf(weekDays(checklistWeek, checklistYear)[0])),
    /* Периодите (recurring_task_periods) — важи ли задачата за ПОКАЗАНАТА
       седмица. Спряна след нея или активирана преди нея не бива да променя
       миналия чек лист. */
    sbGet('recurring_task_periods', 'recurring_task_id=in.(' + ids.join(',') + ')&select=recurring_task_id,from_monday,to_monday'),
    /* Пренесените В показаната седмица (task_completions.postponed_to).
       Редът им носи в completion_date ден от ДРУГА седмица и затова не влиза
       в заявката по-горе — по нея явяването просто изчезва и от двете
       седмици. Отделна заявка, същият обхват, но по другата колона. */
    sbGet('task_completions',
      'recurring_task_id=in.(' + ids.join(',') + ')' +
      '&postponed_to=gte.' + weekISO[0] + '&postponed_to=lte.' + weekISO[6] +
      '&select=id,recurring_task_id,store_name,status,completion_date,postponed_to,files')
      .catch(function () { return []; })
  ]).then(function (r) {
    /* Индексите са с +1 след заявката за версиите. */
    var tasks = recurringApplyVersions(Array.isArray(r[0]) ? r[0] : [], Array.isArray(r[1]) ? r[1] : [], weekISO[0]);
    var comps = (Array.isArray(r[2]) ? r[2] : []).concat(Array.isArray(r[5]) ? r[5] : []);
    var skips = Array.isArray(r[3]) ? r[3] : [];
    var periods = Array.isArray(r[4]) ? r[4] : [];
    var taskById = {};
    tasks.forEach(function (t) { if (t) taskById[String(t.id)] = t; });

    var changes = [];
    autos.forEach(function (m) {
      var group = checklistTaskGroup(checklistRecurringId(m), taskById, periods, weekISO[0]);
      var inGroup = {};
      group.forEach(function (x) { inGroup[x] = 1; });
      /* Отметките на обекта по ВСИЧКИ задачи от групата: две отметки в един
         ден по две задачи са едно попадение (hits е множество дати). Затова
         обект, отмятал една седмица по старата задача и после по новата, не
         губи нито един ден. */
      var mine = comps.filter(function (c) { return c && inGroup[String(c.recurring_task_id)]; });
      var plans = {};
      checklistStores.forEach(function (store) {
        var id = checklistTaskForStore(group, taskById, store);
        if (!(id in plans)) plans[id] = checklistPortalPlan(m, taskById[id], mine, weekISO);
        var plan = plans[id];
        if (!plan) return;
        /* Задачата НЕ ВАЖИ за показаната седмица (recurring_task_periods) →
           празна клетка, както при изключване за всички. Само ако задачата
           ИМА периоди: без нито един (периодите не са се заредили) клетката
           не се пипа — провалена заявка не чисти данни. */
        var hasPeriods = periods.some(function (p) { return p && String(p.recurring_task_id) === String(id); });
        var offWeek = hasPeriods && !recurringValidForWeek(id, weekISO[0], periods);
        /* Задачата не се изисква от обекта тази седмица (recurring_task_skips,
           за всички или само за него) → клетката е ПРАЗНА, не „не"/„0/5".
           Иначе контролингът получава провал за работа, която не е искана.
           Празно, а не пропуснато: ако вече е записано „не" отпреди
           изключването, то трябва да изчезне. control_value и коментарът не
           се пипат — те не влизат в тялото на записа изобщо. */
        /* Знаменателят е по ОБЕКТ: пренесъл ли е явявания извън седмицата,
           дължи по-малко; внесъл ли е — повече. Стигне ли до нула, за него
           тази седмица няма какво да се иска и клетката е ПРАЗНА, не „0/0"
           или „не" — същото решение като при изключена задача. */
        var dn = plan.denomFor(store);
        var val = (offWeek || recurringIsSkipped(id, store, skips) || dn <= 0) ? null
          : checklistPortalValueFor(plan.mode, plan.hits[store], dn);
        var row = idx[store + ' ' + m.key];
        /* Нищо ново → нищо не се пише. Инак всяко отваряне на седмица би
           било 36 записа в базата без нито една променена стойност. */
        if (val === null) {
          /* Липсващ ред или вече празна клетка — няма какво да се чисти, а
             нов ред само с празно portal_value е шум в базата. */
          if (!row || row.portal_value === null || row.portal_value === undefined || row.portal_value === '') return;
        } else if (row && row.portal_value === val) return;
        /* miss — дните без отметка (само режим 'count'); чете го само
           checklistLoadGapDays за писмото. */
        changes.push({ store: store, metric_key: m.key, value: val,
          miss: (val !== null && plan.mode === 'count' && plan.missFor) ? plan.missFor(store) : null });
      });
    });
    return changes;
  });
}

/* Дялът актуализирани ВХОДЯЩИ записи за един обект: „52/190".
   Връща null, когато обектът няма нито един входящ запис — тогава клетката
   остава празна. „0/0" би изглеждало като провал, а всъщност няма какво да
   се актуализира.

   ЗАЩО САМО incoming: при входящ запис обектът е ПОЛУЧАТЕЛЯТ и той
   отговаря за актуализацията. При outgoing и transfer отговаря другата
   страна, тоест влезли в знаменателя биха наказвали обекта за чужда
   работа. Към 02.09.2026 това са 53 и 153 записа срещу 2063 входящи.

   NULL статус се брои за НЕактуализиран — същото, което прави и
   `status <> 'pending'` в SQL, където NULL не минава сравнението. */
/* ПРОВЕРЕНО = ОБРАБОТЕНО (решено 14.09.2026). Ред с reviewed_at е изрично
   твърдение на обекта „гледах го, стоката още я няма" — работата по реда е
   свършена. Иначе обект с всичко проверено излиза 0/29 в чек листа, докато
   Стока на път показва „необработени 0", а тригерът transit_store_done вече е
   отметнал задачата в Бюлетина. Правилото е същото като там. */
/* ОТ 23.11.2026 (етап Б, решение на Тенчо): да/не вместо „N/M" — 'da', ако
   ВСИЧКИ входящи са обработени, иначе 'ne'; без входящи → null. В коя седмица
   изобщо има стойност решава срокът (checklistModuleChanges). */
function checklistTransitValue(rows) {
  var incoming = rows.filter(function (t) { return t && t.direction === 'incoming'; });
  if (!incoming.length) return null;
  var done = incoming.filter(function (t) {
    /* „🔍 Чака засечка" (recon_at) е обработен — както reviewed_at (етап 3, 04.11.2026). */
    return (!!t.status && t.status !== 'pending') || !!t.reviewed_at || !!t.recon_at;
  });
  return done.length === incoming.length ? 'da' : 'ne';
}

/* ВСИЧКИ редове на таблица, на страници по CHECKLIST_PAGE_SIZE.
   PostgREST реже всеки отговор на 1000 реда. goods_transit има 2269 (месечен
   импорт) и чек листът смяташе „стока на път" само от първите 1000: Троян
   излизаше 10/20 при реални 130/159, Шумен 31/84, Севлиево 90/149 — С35–С38,
   открито 14.09.2026. order=id прави страниците стабилни.
   НАРОЧНО не минава през sbGet: той връща [] и при провал, тоест пропаднала
   втора страница би изглеждала като „край на данните" и би се записало
   ЧАСТИЧНО преброяване като истина. Тук провалът отхвърля и показателят не
   се пише изобщо. */
var CHECKLIST_PAGE_SIZE = 1000;
function checklistGetAll(table, query) {
  var all = [];
  function page(offset) {
    var url = API + '/' + table + '?' + query + '&order=id.asc&limit=' + CHECKLIST_PAGE_SIZE + '&offset=' + offset;
    return fetch(url, { headers: H }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (!r.ok || !Array.isArray(d)) {
          throw new Error((d && (d.message || d.hint)) || ('HTTP ' + r.status));
        }
        all = all.concat(d);
        return d.length === CHECKLIST_PAGE_SIZE ? page(offset + CHECKLIST_PAGE_SIZE) : all;
      });
    });
  }
  return page(0);
}

/* ЕДИН обход за всички модулни показатели.
   За всеки показател с познат module: източник се тегли неговата таблица и
   се смята стойност за всеки обект. Ако два показателя сочат към един
   модул, таблицата ще се дръпне два пъти — днес такъв случай няма и
   кеширане би било сложност без повод. */
function checklistModuleChanges(idx) {
  var jobs = [];

  checklistMetrics.forEach(function (m) {
    var id = checklistModuleId(m);
    var spec = id ? CHECKLIST_MODULE_FILL[id] : null;
    if (!spec) return;

    /* Колона със срок (етап Б, 23.11.2026): извън седмицата със срока —
       нищо; след снимката — записаното в weekly_checklist; иначе живо.
       Огледално на checklist_portal_values(). Провалена заявка за снимката
       (sbGet → []) → живо. */
    if (checklistDeadlineDay(m)) {
      if (!checklistDeadlineDate(m, checklistYear, checklistWeek)) return;
      var wq = 'year=eq.' + checklistYear + '&week_number=eq.' + checklistWeek + '&metric_key=eq.' + encodeURIComponent(m.key);
      jobs.push(Promise.resolve(sbGet('weekly_checklist_snapshots', wq + '&select=metric_key', true)).then(function (sn) {
        if (!(Array.isArray(sn) && sn.length)) return checklistModuleJob(m, spec, idx);
        return checklistGetAll('weekly_checklist', wq + '&select=id,store_name,portal_value').then(function (rows) {
          var changes = [];
          rows.forEach(function (r) {
            if (!r || checklistStores.indexOf(r.store_name) < 0) return;
            if (r.portal_value === null || r.portal_value === undefined || r.portal_value === '') return;
            var row = idx[r.store_name + ' ' + m.key];
            if (row && row.portal_value === r.portal_value) return;
            changes.push({ store: r.store_name, metric_key: m.key, value: r.portal_value });
          });
          return changes;
        }, function (err) {
          toast('Грешка при зареждане на снимката: ' + ((err && err.message) || err), '#dc2626');
          return [];
        });
      }));
      return;
    }
    jobs.push(checklistModuleJob(m, spec, idx));
  });

  if (!jobs.length) return Promise.resolve([]);
  return Promise.all(jobs).then(function (parts) {
    return parts.reduce(function (a, b) { return a.concat(b); }, []);
  });
}

/* Един модулен показател на живо (тялото на обхода отпреди етап Б). */
function checklistModuleJob(m, spec, idx) {
    var load = spec.load ? spec.load() : checklistGetAll(spec.table, spec.query);
    return load.then(function (rows) {
      /* Не-масив от load() = „тази седмица нищо не се пише" (бъдеща). */
      if (!Array.isArray(rows)) return [];
      var byStore = {};
      rows.forEach(function (x) {
        if (!x || !x.store_name) return;
        if (!byStore[x.store_name]) byStore[x.store_name] = [];
        byStore[x.store_name].push(x);
      });

      var changes = [];
      checklistStores.forEach(function (store) {
        var val = spec.value(byStore[store] || []);
        /* null значи „няма какво да се каже" — не се записва нищо, за да не
           се появи стойност там, където клетката трябва да е празна. */
        if (val === null) return;
        var row = idx[store + ' ' + m.key];
        if (row && row.portal_value === val) return;
        changes.push({ store: store, metric_key: m.key, value: val });
      });
      return changes;
    }, function (err) {
      /* Непълни данни не стават стойност — клетките остават каквито са. */
      toast('Грешка при зареждане на ' + spec.table + ': ' + ((err && err.message) || err), '#dc2626');
      return [];
    });
}

/* ЕТАЛОНЪТ: всички автоматични стойности за показаната седмица по правилото
   на checklist.js — без запис. → Promise с { 'обект|колона': стойност } само за
   НЕпразните (null = „няма стойност" не се включва). Вика го
   tools/checklist-parity.js и тестовете на правилото (checklist-portal-value,
   -transit, -returns, -wrong-receipt, …). Табът НЕ го вика от етап 2 —
   там стойностите идват от checklist_portal_values() в базата. */
function checklistComputePortalValues() {
  return Promise.all([checklistRecurringChanges({}), checklistModuleChanges({})]).then(function (parts) {
    var out = {};
    parts[0].concat(parts[1]).forEach(function (c) {
      if (c && c.value !== null && c.value !== undefined) out[c.store + '|' + c.metric_key] = c.value;
    });
    return out;
  });
}

/* НЕ СЕ ВИКА от 26.10.2026 (checklist-live-calc, етап 2): отварянето на
   таба вече не пише portal_value — незатворената седмица се показва живо от
   checklist_portal_values(), затворената се записва веднъж от
   checklist_freeze_week() в базата. Остава до етап 3, който я маха заедно с
   checklistWritePortalValues — дотогава е под ръка за сравнение.

   Пълни portal_value от всички автоматични източници.
   ЕДИН запис и ЕДИН път за грешка за двата източника: две отделни заявки
   значат две отделни половини успех, тоест таблица, попълнена наполовина,
   без никой да е казал коя половина.
   НИКОГА не отхвърля — извикващият рендира след него във всички случаи. */
function checklistFillPortalValues() {
  if (!checklistStores.length) return Promise.resolve();
  var idx = checklistIndex();

  return Promise.all([
    checklistRecurringChanges(idx),
    checklistModuleChanges(idx)
  ]).then(function (parts) {
    var changes = parts[0].concat(parts[1]);
    if (!changes.length) return;

    return checklistWritePortalValues(changes).then(function (res) {
      if (!res.ok) {
        /* Нищо не се прилага местно: мрежата показва само това, което
           РЕАЛНО е в базата. Полупопълнена таблица, която изглежда
           записана, е по-лоша от празна. */
        toast('Грешка при попълване от портала: ' + res.error, '#dc2626');
        return;
      }
      changes.forEach(function (ch) {
        var row = idx[ch.store + ' ' + ch.metric_key];
        if (row) { row.portal_value = ch.value; return; }
        checklistRows.push({
          year: checklistYear, week_number: checklistWeek,
          store_name: ch.store, metric_key: ch.metric_key,
          portal_value: ch.value, control_value: null, control_num: null, comment: null
        });
      });
    });
  }).catch(function () {
    toast('Грешка при попълване от портала', '#dc2626');
  });
}

/* ═══════════════════════════════════════════════════════════════════════════
   РЕНДЕР
   ═══════════════════════════════════════════════════════════════════════════ */

/* Ключ обект+показател. Индексът се строи веднъж на рендер — иначе 18×6
   клетки значат 108 обхождания на масива. */
function checklistIndex() {
  var idx = {};
  checklistRows.forEach(function (r) {
    idx[r.store_name + ' ' + r.metric_key] = r;
  });
  return idx;
}

function checklistValueLabel(val) {
  if (val === null || val === undefined || val === '') return '';
  /* Непозната стойност се показва както е в базата. Не се превежда наум и
     не се скрива — новата стойност трябва да си личи, а не да изчезне. */
  return CHECKLIST_VALUE_LABELS[val] || String(val);
}

/* ── „ОЩЕ РАНО" ──────────────────────────────────────────────────────────
   Показател със срок в рамките на месеца (weekly_checklist_metrics.
   deadline_day). До този ден ВКЛЮЧИТЕЛНО стойността е междинна, не оценка.

   Прагът НЕ е закован в рендирането: тук няма нито дума „стока на път",
   нито числото 10. Следващият показател със свой срок иска ред в базата,
   не промяна по код. deadline_day = NULL значи „няма такъв срок", тоест
   показателят никога не е „още рано" — така е за петте останали.

   Сравнява се с ДНЕШНИЯ ден от месеца, не с показаната седмица: goods_transit
   е снимка на текущия месец и не пази история, тоест числото описва днешното
   състояние, независимо коя седмица е отворена. */
function checklistDeadlineDay(metric) {
  var d = metric && metric.deadline_day;
  if (d === null || d === undefined || d === '') return null;
  d = parseInt(d, 10);
  return isNaN(d) ? null : d;
}

/* ОТ 23.11.2026 (checklist-store-gaps, етап Б; решение на Тенчо): колона със
   срок има стойност САМО в ISO седмицата, която съдържа деня deadline_day
   (и когато той е събота или неделя — седмицата е пн–нд). Оценката е снимка в
   23:59 Europe/Sofia на деня-срок (weekly_checklist_snapshots, крон
   checklist-transit-snapshot-2359). Огледално на checklist_portal_values().

   Денят-срок в седмицата (year, week) като ISO дата, или null. */
function checklistDeadlineDate(metric, year, week) {
  var d = checklistDeadlineDay(metric);
  if (!d || !year || !week) return null;
  var days = weekDays(week, year);
  for (var i = 0; i < days.length; i++) {
    if (days[i].getDate() === d) return toLocalISO(days[i]);
  }
  return null;
}

/* Има ли снимка на колоната за показаната седмица. */
function checklistHasSnapshot(metricKey) {
  return (checklistSnapshots || []).some(function (s) {
    return s && s.metric_key === metricKey &&
      Number(s.year) === checklistYear && Number(s.week_number) === checklistWeek;
  });
}

/* „Още рано" (бледо, с подсказка) — само в седмицата със срока, преди
   снимката и преди края на деня-срок. В другите седмици клетката е празна и
   „рано" няма какво да значи. */
function checklistIsEarly(metric, now) {
  var dl = checklistDeadlineDate(metric, checklistYear, checklistWeek);
  if (!dl) return false;
  if (checklistHasSnapshot(metric.key)) return false;
  var p = dl.split('-');
  var end = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + 1);   /* следващата полунощ */
  return (now || new Date()).getTime() < end.getTime();
}

/* „10-то", „1-во", „2-ро", „7-мо". Само за текста в подсказката. */
var CHECKLIST_ORD_SUFFIX = { 1: '-во', 2: '-ро', 7: '-мо', 8: '-мо' };
function checklistDeadlineTitle(metric) {
  var d = checklistDeadlineDay(metric);
  if (!d) return '';
  return 'Срокът изтича на ' + d + (CHECKLIST_ORD_SUFFIX[d] || '-то') + ' число';
}

/* Балончето за коментар. ВИНАГИ се рендира — плътно при коментар, бледо без.
   Не се крие при празен коментар: контрол, който изчезва според данните,
   изглежда като счупен, а и няма как да добавиш първия коментар на клетка,
   чието балонче се появява само след като вече има коментар. */
function checklistCommentIconHtml(row) {
  /* Обектът не пише коментари на контролинга — вижда ги само като текст
     под таблицата (checklistStoreCommentsHtml). */
  if (checklistStoreMode()) return '';
  var has = !!(row && row.comment);
  return '<span class="cl-cmt"' +
    ' title="' + (has ? escAttr(row.comment) : 'Добави коментар') + '"' +
    ' style="position:absolute;top:0;right:0;min-width:28px;min-height:28px;' +
    'display:flex;align-items:center;justify-content:center;font-size:11px;line-height:1;' +
    'cursor:pointer;opacity:' + (has ? '1' : '.25') + ';">💬</span>';
}

/* 📝 — обектът е дал становище по клетката. За контролинга и регионалния
   (checklistCanSeeResponses) и само когато има становище.
   ВИДИМ ЗНАК ДО СТОЙНОСТТА (27.10.2026): до тогава беше position:absolute
   в левия горен ъгъл, 11px — на тесен екран попадаше под залепената колона с
   имената на обектите и практически не се виждаше („не виждам такава
   клетка", Тенчо). Сега е в потока след стойността, с размер като текста, а
   клетката получава оцветена рамка (renderChecklist). Отделен span с клас
   cl-resp, НЕ вътре в .cl-val — textContent на стойността остава самата
   стойност (тестовете и писмото разчитат на това). */
function checklistResponseIconHtml(resp) {
  if (!resp || !checklistCanSeeResponses()) return '';
  return '<span class="cl-resp" title="Становище на обекта — отвори"' +
    ' style="display:inline-block;margin-left:4px;padding:0 4px;font-size:12px;line-height:1.4;' +
    'vertical-align:middle;border-radius:6px;background:#fef3c7;border:1px solid #f59e0b;' +
    'cursor:pointer;">📝</span>';
}

/* Становищата за седмицата по ключ „обект показател". */
function checklistResponseIndex() {
  var idx = {};
  checklistResponses.forEach(function (r) {
    if (r && r.store_name && r.metric_key) idx[r.store_name + ' ' + r.metric_key] = r;
  });
  return idx;
}

/* Съдържанието на една клетка. Връща само вътрешността на <td>.
   Празният ред НЕ връща рано: балончето се рендира и когато ред няма. */
/* early/earlyTitle идват отгоре, от renderChecklist: смятат се ВЕДНЪЖ на
   показател, не веднъж на клетка, и така рендирането не знае нищо за срокове
   — то само рисува подадения флаг. */
function checklistCellInner(metric, row, early, earlyTitle, resp) {
  var text = '', faint = false;

  if (!row) return checklistCommentIconHtml(null) + checklistResponseIconHtml(resp);

  if (metric.value_type === 'number') {
    /* При числов показател водещото е control_num. control_value не се
       ползва за този тип и нарочно не се показва вместо числото — иначе
       „да" би минало за брой. */
    if (row.control_num !== null && row.control_num !== undefined && row.control_num !== '') {
      text = String(row.control_num);
    } else if (row.portal_value) {
      text = checklistValueLabel(row.portal_value); faint = true;
    }
  } else {
    if (row.control_value !== null && row.control_value !== undefined && row.control_value !== '') {
      text = checklistValueLabel(row.control_value);
    } else if (row.portal_value !== null && row.portal_value !== undefined && row.portal_value !== '') {
      text = checklistValueLabel(row.portal_value); faint = true;
    }
  }

  var out = '';
  if (text !== '') {
    /* class="cl-val" отделя СТОЙНОСТТА от балончето за коментар в същата
       клетка. Без него textContent на клетката е „да💬" и всяка проверка
       за точна стойност би мерила и иконката.

       „Още рано" важи САМО за стойност от портала (faint). Попълни ли
       контролингът клетката, тя се рендира нормално: правилото „отметнатото
       от контролинга бие портала" няма изключения — човекът е гледал и е
       решил, независимо че срокът още тече. Затова условието е early И
       faint, а не само early.

       Класът е отделен (cl-early), а не просто faint, за да се вижда ЗАЩО
       е бледо: „още не е оценка", а не „порталът предполага". */
    if (early && faint) {
      out += '<span class="cl-val cl-early" title="' + escAttr(earlyTitle) +
        '" style="color:#94a3b8;font-style:italic;border-bottom:1px dotted #cbd5e1;">' +
        escVal(text) + '</span>';
    } else {
      /* „да"/„не" са в цвят (зелено/червено; потвърденото е по-наситено, предположението на портала — по-светло);
         текстът е същият. Числата и „нямат" остават неутрални. */
      var tone = null;
      if (metric.value_type !== 'number') {
        var rawVal = (row.control_value !== null && row.control_value !== undefined && row.control_value !== '') ? row.control_value : row.portal_value;
        tone = CHECKLIST_TONES[rawVal] || null;
      }
      var pill = 'display:inline-block;padding:1px 9px;border-radius:10px;';
      out += faint
        ? '<span class="cl-val" title="Стойност от портала — не е потвърдена от контролинга" style="' +
            'color:#94a3b8;' + (tone ? 'background:' + tone.bgf + ';' + pill : '') + 'font-style:italic;">' + escVal(text) + '</span>'
        : '<span class="cl-val" style="font-weight:600;' +
            'color:#0f172a;' + (tone ? 'background:' + tone.bg + ';' + pill : '') + '">' + escVal(text) + '</span>';
    }
  }
  out += checklistCommentIconHtml(row);
  out += checklistResponseIconHtml(resp);
  return out;
}

function checklistHeaderHtml() {
  var days = weekDays(checklistWeek, checklistYear);
  var range = fmtD(days[0]) + '–' + fmtD(days[6]);
  return '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px;">' +
    '<h2 style="margin:0;font-size:18px;">🗓️ Чек лист</h2>' +
    '<div style="display:flex;align-items:center;gap:6px;">' +
      '<button class="btn-sm" onclick="checklistShiftWeek(-1)" title="Предходна седмица">←</button>' +
      '<span style="font-weight:700;font-size:14px;min-width:150px;text-align:center;">' +
        'Седмица ' + checklistWeek + ' · ' + checklistYear +
        '<span style="display:block;font-weight:400;font-size:11px;color:#64748b;">' + range + '</span>' +
      '</span>' +
      '<button class="btn-sm" onclick="checklistShiftWeek(1)" title="Следваща седмица">→</button>' +
    '</div>' +
    checklistSendButtonHtml() +
  '</div>';
}

/* Бутонът за изпращане. Вижда се при същото условие като редакцията —
   изпращането Е действие на контролинга, не отделно право.
   Надписът зависи от това дали седмицата вече е пращана: „Изпрати поправка"
   казва на човека, че това няма да е първото писмо, ПРЕДИ да натисне. */
function checklistSendButtonHtml() {
  if (!canEditChecklist()) return '';
  var again = !!(checklistLastSend && checklistLastSend.version);
  return '<button id="cl-send-btn" class="btn-sm"' +
    (checklistSendBusy ? ' disabled' : '') +
    ' style="background:#1E2761;color:#fff;font-weight:600;' +
    (checklistSendBusy ? 'opacity:.5;cursor:default;' : '') + '">' +
    (checklistSendBusy ? '⏳ Изпращам…' : (again ? '✉️ Изпрати поправка' : '✉️ Изпрати')) +
    '</button>';
}

/* Легендата ДОСЛОВНО от бланката, в ЕДИН източник за таба и за писмото.
   Дублирана, двете формулировки рано или късно се разминават и контролингът
   чете едно на екрана и друго в пощата. Не се преформулира — разликата
   между „не" и „нямат" е целият смисъл на тези три реда.
   Легендата е САМО за колоната „преоценка" (yes_no_none) — затова от
   28.10.2026 има заглавие над трите реда, а в писмото излиза само ако
   колоната преоценка е сред показаните (Тенчо 28.10: без колоната се четеше
   като обща). */
var CHECKLIST_LEGEND_TITLE = 'Колона „преоценка“:';
var CHECKLIST_LEGEND_LINES = [
  ['ДА', 'има изпратена преоценка.'],
  ['НЕ', 'от магазина не са писали, че няма преоценка.'],
  ['НЯМАТ', 'не са подавали, но магазинът е писал, че няма преоценка.']
];

function checklistLegendHtml() {
  return '<div style="margin-top:14px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:12px;color:#334155;line-height:1.7;">' +
    '<div style="font-weight:700;color:#0f172a;">' + CHECKLIST_LEGEND_TITLE + '</div>' +
    CHECKLIST_LEGEND_LINES.map(function (l) {
      return '<div><b>' + l[0] + '</b> — ' + l[1] + '</div>';
    }).join('') +
  '</div>';
}

function renderChecklist() {
  var wrap = document.getElementById('mod-checklist');
  if (!wrap) return;

  var idx = checklistIndex();
  var cellCss = 'border:1px solid #e2e8f0;padding:6px 8px;text-align:center;font-size:12px;';

  var storeMode = checklistStoreMode();
  var sent = !!checklistLastSend;
  var respIdx = checklistResponseIndex();
  var seeResp = checklistCanSeeResponses();

  var h = '<div class="page">' + checklistHeaderHtml();

  /* Неизпратена седмица: мрежата остава (празна), надписът казва защо. */
  if (storeMode && !sent) {
    h += '<div id="cl-not-sent" style="margin-bottom:10px;padding:10px 14px;background:#fffbeb;' +
      'border:1px solid #fde68a;border-radius:8px;font-size:13px;color:#92400e;">' +
      'Седмица ' + checklistWeek + ' още не е изпратена от контролинга.</div>';
  }

  h += '<div class="tbl-wrap tbl-compact tbl-auto">' +
    '<table id="checklist-table" style="border-collapse:collapse;width:100%;min-width:760px;">';

  /* Шапка на две нива: label отгоре, sublabel отдолу и по-дребно. Двата реда
     са в един <th> с <div>-ове, не два <tr> с rowspan — така колоната на
     обекта не иска rowspan и подравняването не зависи от височината. */
  h += '<thead><tr>' +
    '<th style="' + cellCss + 'background:#f1f5f9;text-align:left;position:sticky;left:0;z-index:3;min-width:150px;">Обект</th>';
  checklistMetrics.forEach(function (m) {
    h += '<th style="' + cellCss + 'background:#f1f5f9;vertical-align:bottom;">' +
      '<div style="font-weight:700;color:#0f172a;">' + escVal(m.label) + '</div>' +
      (m.sublabel ? '<div style="font-weight:400;font-size:10px;color:#64748b;margin-top:2px;">' + escVal(m.sublabel) + '</div>' : '') +
    '</th>';
  });
  h += '</tr></thead><tbody>';

  var editable = canEditChecklist();

  /* Срокът се смята ВЕДНЪЖ на показател — 18 обекта × 6 показателя иначе
     значат 108 еднакви сметки за днешната дата. Един и същи „сега" за целия
     рендер: инак таблица, рисувана в 23:59:59.9, може да смени състоянието
     си по средата. */
  var now = new Date();
  var earlyBy = {}, earlyTitleBy = {};
  checklistMetrics.forEach(function (m) {
    earlyBy[m.key] = checklistIsEarly(m, now);
    earlyTitleBy[m.key] = checklistDeadlineTitle(m);
  });

  checklistStores.forEach(function (store, si) {
    h += '<tr>' +
      '<td style="' + cellCss + 'text-align:left;font-weight:600;background:#fff;position:sticky;left:0;">' + escVal(store) + '</td>';
    checklistMetrics.forEach(function (m, mi) {
      var busy = !!checklistSaving[store + ' ' + m.key];
      var hasResp = seeResp && !!respIdx[store + ' ' + m.key];
      /* Обектът и показателят влизат само като ИНДЕКСИ. Никакво име не се
         вплита в атрибут-handler, тоест апостроф в име на обект е безопасен. */
      h += '<td data-si="' + si + '" data-mi="' + mi + '"' +
        (busy ? ' data-busy="1"' : '') +
        (hasResp ? ' data-resp="1"' : '') +
        ' style="' + cellCss + 'position:relative;' +
        (hasResp ? 'box-shadow:inset 0 0 0 2px #f59e0b;background:#fffbeb;' : '') +
        (editable ? 'cursor:pointer;' : '') +
        (busy ? 'opacity:.45;' : '') + '">' +
        checklistCellInner(m, idx[store + ' ' + m.key], earlyBy[m.key], earlyTitleBy[m.key],
          respIdx[store + ' ' + m.key]) +
        checklistWrToggleHtml(m, store, idx[store + ' ' + m.key]) + '</td>';
    });
    h += '</tr>';
  });

  h += '</tbody></table></div>';
  if (storeMode && sent) {
    h += checklistStoreCommentsHtml(idx);
    h += checklistResponsesBlockHtml(idx, respIdx, now);
  }
  if (seeResp) h += checklistResponsesOverviewHtml(idx, respIdx, sent);
  h += checklistLegendHtml();
  h += '</div>';

  wrap.innerHTML = h;
  checklistWireCells();
  if (storeMode && sent) checklistWireResponses(respIdx);
  /* Бутонът се закача със слушател, не с inline onclick — по същата причина
     като клетките: inline onclick не се изпълнява при element.click() под
     jsdom, тоест истинският клик не може да се тества. */
  var sendBtn = document.getElementById('cl-send-btn');
  if (sendBtn && !checklistSendBusy) sendBtn.addEventListener('click', openChecklistSendModal);
}

/* ═══════════════════════════════════════════════════════════════════════════
   СТАНОВИЩЕ НА ОБЕКТА (етап 3А, 23.10.2026)
   ═══════════════════════════════════════════════════════════════════════════
   Обект с „не" в изпратената седмица пише становище в портала, не по имейл
   (решение на Тенчо — така то влиза в автоматичния отчет, етап 3Б).
   Таблица weekly_checklist_responses, един ред на (седмица, обект,
   показател), upsert. Числовите колони НЕ искат становище в този етап —
   прагът за „Сторна по грешни приеми" чака Теодор.

   СРОКЪТ („до петък ДД.ММ, 18:00" — петъкът на седмицата СЛЕД отчетната) и
   баджът „след срока" са ПРЕДПОЛОЖЕНИЕ на чата, не правило на Теодор. След
   срока пак може да се пише — баджът само казва, че е късно. */

/* Срокът като местна дата: понеделникът на отчетната седмица + 11 дни,
   18:00. */
function checklistResponseDeadline(year, week) {
  var d = new Date(weekDays(week, year)[0]);
  d.setDate(d.getDate() + 11);
  d.setHours(18, 0, 0, 0);
  return d;
}

function checklistPad2(n) { return ('0' + n).slice(-2); }

/* ISO от базата → „ДД.ММ ЧЧ:ММ" в местно време. Невалидно → ''. */
function checklistFmtStamp(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return checklistPad2(d.getDate()) + '.' + checklistPad2(d.getMonth() + 1) + ' ' +
    checklistPad2(d.getHours()) + ':' + checklistPad2(d.getMinutes());
}

/* Клетките на обекта, които искат становище: стойност „не" (същото четене
   като писмото — control бие portal), без числовите колони. */
function checklistResponseItems(idx) {
  var out = [];
  checklistStores.forEach(function (store, si) {
    checklistMetrics.forEach(function (m, mi) {
      if (m.value_type === 'number') return;
      if (checklistEmailCellValue(m, idx[store + ' ' + m.key]) !== 'не') return;
      out.push({ si: si, mi: mi, store: store, metric: m, key: store + ' ' + m.key });
    });
  });
  return out;
}

/* Коментарите на контролинга по клетките на обекта — само като текст. */
function checklistStoreCommentsHtml(idx) {
  var items = [];
  checklistStores.forEach(function (store) {
    checklistMetrics.forEach(function (m) {
      var row = idx[store + ' ' + m.key];
      if (row && row.comment) items.push('<div style="margin-top:4px;"><b>' + escVal(m.label) + ':</b> ' +
        '<span style="white-space:pre-wrap;">' + escVal(row.comment) + '</span></div>');
    });
  });
  if (!items.length) return '';
  return '<div id="cl-store-comments" style="margin-top:14px;padding:12px 14px;background:#f8fafc;' +
    'border:1px solid #e2e8f0;border-radius:8px;font-size:13px;color:#334155;">' +
    '<div style="font-weight:700;">Коментар на контролинга</div>' + items.join('') + '</div>';
}

/* „Становища на обектите — седмица N" (27.10.2026) — за контролинга и
   регионалния, под таблицата. Знакът в клетката е лесен за пропускане; тук
   всичко е изредено:
     · ред на становище: обект · колона · текст · кой · кога · „след срока"
       (запис след петък 18:00 на седмицата след отчетната);
     · изпратена седмица и клетка „не" (без числовите) без становище →
       червено „няма становище" — вижда се кой не е отговорил;
     · неизпратена → сив ред „не е изпратена до обектите — становища не се
       искат" (същото правило като в неделния отчет, етап 3Б);
     · изпратена и нищо за изреждане → сив ред „Няма становища за седмицата".
   Блокът не изчезва (т.11). Само показаните обекти (регионалният — своите). */
function checklistResponsesOverviewHtml(idx, respIdx, sent) {
  var dl = checklistResponseDeadline(checklistYear, checklistWeek);
  var items = [];
  checklistStores.forEach(function (store) {
    checklistMetrics.forEach(function (m) {
      var key = store + ' ' + m.key;
      var resp = respIdx[key];
      if (resp) { items.push({ store: store, metric: m, resp: resp }); return; }
      if (!sent || m.value_type === 'number') return;
      if (checklistEmailCellValue(m, idx[key]) === 'не') items.push({ store: store, metric: m, resp: null });
    });
  });
  var td = 'padding:6px 8px;border-bottom:1px solid #eef1f6;font-size:12px;vertical-align:top;';
  var grey = function (t) { return '<tr><td class="cl-ov-empty" colspan="4" style="' + td + 'color:#94a3b8;">' + t + '</td></tr>'; };
  var rows = items.map(function (it) {
    var r = it.resp;
    var when = r ? (r.updated_at || r.created_at) : null;
    var late = !!when && !isNaN(new Date(when).getTime()) && new Date(when).getTime() > dl.getTime();
    return '<tr class="cl-ov-row' + (r ? '' : ' cl-ov-missing') + '">' +
      '<td style="' + td + 'font-weight:600;white-space:nowrap;">' + escVal(it.store) + '</td>' +
      '<td style="' + td + 'white-space:nowrap;">' + escVal(it.metric.label) + '</td>' +
      '<td style="' + td + '">' + (r
        ? '<span class="cl-ov-text" style="white-space:pre-wrap;">' + escVal(r.text) + '</span>'
        : '<span style="color:#dc2626;font-weight:700;">няма становище</span>') + '</td>' +
      '<td style="' + td + 'white-space:nowrap;color:#64748b;">' + (r
        ? escVal([r.created_by || '', checklistFmtStamp(when)].filter(Boolean).join(' · ')) +
          (late ? ' <span class="cl-ov-late" style="color:#fff;background:#dc2626;border-radius:8px;padding:0 6px;font-size:10px;">след срока</span>' : '')
        : '') + '</td></tr>';
  }).join('');
  if (!sent) rows += grey('Седмица ' + checklistWeek + ' не е изпратена до обектите — становища не се искат.');
  else if (!items.length) rows += grey('Няма становища за седмицата.');
  return '<div id="cl-resp-overview" style="margin-top:14px;padding:12px 14px;background:#fff;border:1px solid #f59e0b;border-radius:8px;">' +
    '<div style="font-weight:700;font-size:14px;margin-bottom:6px;">📝 Становища на обектите — седмица ' + checklistWeek + '</div>' +
    '<div class="tbl-wrap tbl-compact tbl-auto"><table style="border-collapse:collapse;width:100%;">' + rows + '</table></div>' +
    '</div>';
}

function checklistResponsesBlockHtml(idx, respIdx, now) {
  var items = checklistResponseItems(idx);
  if (!items.length) return '';
  var dl = checklistResponseDeadline(checklistYear, checklistWeek);
  var late = (now || new Date()).getTime() > dl.getTime();
  var dlText = 'до петък ' + checklistPad2(dl.getDate()) + '.' + checklistPad2(dl.getMonth() + 1) + ', 18:00';
  var h = '<div id="cl-responses" style="margin-top:14px;padding:12px 14px;background:#fff;' +
    'border:1px solid #fecaca;border-radius:8px;">' +
    '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
      '<span style="font-weight:700;font-size:14px;">Становище</span>' +
      '<span class="cl-resp-deadline" style="font-size:12px;color:#64748b;">' + dlText + '</span>' +
      (late ? '<span class="cl-resp-late" style="font-size:11px;font-weight:700;color:#fff;background:#dc2626;' +
        'padding:1px 8px;border-radius:10px;">след срока</span>' : '') +
    '</div>' +
    '<div style="font-size:12px;color:#64748b;margin:4px 0 8px;">За всяка колона с „не" — защо и какво ще направите.</div>';
  items.forEach(function (it) {
    var resp = respIdx[it.key];
    h += '<div class="cl-resp-row" data-si="' + it.si + '" data-mi="' + it.mi + '" style="margin-top:10px;">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:4px;">' + escVal(it.metric.label) + '</div>' +
      '<textarea class="cl-resp-text" rows="3" style="width:100%;box-sizing:border-box;font-size:13px;' +
        'padding:8px;border:1px solid #cbd5e1;border-radius:6px;resize:vertical;"></textarea>' +
      '<div style="display:flex;align-items:center;gap:8px;margin-top:6px;">' +
        '<button class="btn-sm cl-resp-save" data-si="' + it.si + '" data-mi="' + it.mi + '"' +
          ' style="background:#2563eb;color:#fff;">Запази</button>' +
        '<span class="cl-resp-saved" style="font-size:11px;color:#64748b;">' +
          (resp && resp.updated_at ? 'записано ' + checklistFmtStamp(resp.updated_at) : '') + '</span>' +
      '</div></div>';
  });
  return h + '</div>';
}

/* Текстът влиза като .value, не в HTML-а — кавички и < > нямат как да
   излязат от <textarea>. Бутоните — addEventListener, индексите от data-*. */
function checklistWireResponses(respIdx) {
  var rows = document.querySelectorAll('#cl-responses .cl-resp-row');
  for (var i = 0; i < rows.length; i++) {
    var ctx = checklistCellCtx(rows[i]);
    var ta = rows[i].querySelector('.cl-resp-text');
    var resp = ctx ? respIdx[ctx.key] : null;
    if (ta) ta.value = (resp && resp.text) || '';
    var btn = rows[i].querySelector('.cl-resp-save');
    if (btn) btn.addEventListener('click', checklistResponseSave);
  }
}

var checklistResponseBusy = {};

/* Провал → червен toast и текстът ОСТАВА в полето (нищо не се прерисува).
   Успех → зелен toast, „записано ДД.ММ ЧЧ:ММ" и локалният ред се обновява —
   пак без прерисуване, за да не изчезне незаписан текст в съседно поле. */
function checklistResponseSave() {
  if (!checklistStoreMode()) return;
  var btn = this;
  var ctx = checklistCellCtx(btn);
  if (!ctx || checklistResponseBusy[ctx.key]) return;
  var rowEl = btn.parentNode && btn.parentNode.parentNode;
  var ta = rowEl ? rowEl.querySelector('.cl-resp-text') : null;
  var txt = ta ? String(ta.value || '').trim() : '';
  if (!txt) { toast('Напиши становище преди „Запази"', '#dc2626'); return; }

  var nowIso = new Date().toISOString();
  var body = {
    year: checklistYear,
    week_number: checklistWeek,
    store_name: ctx.store,
    metric_key: ctx.metric.key,
    text: txt,
    created_by: (currentUser && (currentUser.display_name || currentUser.email)) || null,
    /* Без тригер default now() важи само при INSERT — подава се явно. */
    updated_at: nowIso
  };
  checklistResponseBusy[ctx.key] = true;
  btn.disabled = true;
  var url = API + '/weekly_checklist_responses?on_conflict=year,week_number,store_name,metric_key';
  fetch(url, {
    method: 'POST',
    headers: Object.assign({}, H, { 'Prefer': 'resolution=merge-duplicates,return=representation' }),
    body: JSON.stringify([body])
  }).then(function (r) {
    return r.json().catch(function () { return null; }).then(function (d) {
      if (!r.ok) return { ok: false, error: (d && (d.message || d.hint)) || ('HTTP ' + r.status) };
      return { ok: true, row: (Array.isArray(d) ? d[0] : d) || null };
    });
  }).catch(function (e) {
    return { ok: false, error: (e && e.message) || 'мрежов срив' };
  }).then(function (res) {
    checklistResponseBusy[ctx.key] = false;
    btn.disabled = false;
    if (!res.ok) {
      toast('Становището не е записано: ' + res.error, '#dc2626');
      return;
    }
    var saved = res.row || body;
    var kept = checklistResponses.filter(function (x) {
      return !(x && x.store_name === ctx.store && x.metric_key === ctx.metric.key);
    });
    kept.push(saved);
    checklistResponses = kept;
    var lbl = rowEl.querySelector('.cl-resp-saved');
    if (lbl) lbl.textContent = 'записано ' + checklistFmtStamp(saved.updated_at || nowIso);
    toast('Становището е записано');
  });
}

/* ── Контролингът: 📝 → прозорче само за четене ──────────────────────────── */
function checklistResponseIconClick(ev) {
  /* Без това кликът се качва до клетката и завърта стойността. */
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (!checklistCanSeeResponses()) return;
  var ctx = checklistCellCtx(this.parentNode);
  if (!ctx) return;
  var resp = checklistResponseIndex()[ctx.key];
  if (resp) openChecklistResponseModal(ctx, resp);
}

function openChecklistResponseModal(ctx, resp) {
  closeChecklistResponseModal();
  var ov = document.createElement('div');
  ov.id = 'cl-resp-ov';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;' +
    'align-items:center;justify-content:center;z-index:9999;';
  var who = [resp.created_by || '', checklistFmtStamp(resp.updated_at || resp.created_at)]
    .filter(Boolean).join(' · ');
  ov.innerHTML = '<div style="background:#fff;border-radius:10px;padding:18px;width:min(460px,92vw);">' +
    '<div style="font-weight:700;margin-bottom:4px;">📝 Становище на обекта</div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">' +
      escVal(ctx.store) + ' · ' + escVal(ctx.metric.label) + '</div>' +
    '<div id="cl-resp-view" style="white-space:pre-wrap;font-size:13px;padding:10px;background:#f8fafc;' +
      'border:1px solid #e2e8f0;border-radius:6px;">' + escVal(resp.text) + '</div>' +
    '<div style="font-size:11px;color:#64748b;margin-top:6px;">' + escVal(who) + '</div>' +
    '<div style="display:flex;justify-content:flex-end;margin-top:12px;">' +
      '<button id="cl-resp-close" class="btn-sm">Затвори</button>' +
    '</div></div>';
  document.body.appendChild(ov);
  var c = document.getElementById('cl-resp-close');
  if (c) c.addEventListener('click', closeChecklistResponseModal);
}

function closeChecklistResponseModal() {
  var ov = document.getElementById('cl-resp-ov');
  if (ov) ov.remove();
}

/* ═══════════════════════════════════════════════════════════════════════════
   РЕДАКЦИЯ
   ═══════════════════════════════════════════════════════════════════════════ */

/* Кръгът на стойностите. Празното е ЧАСТ от кръга, не изходна точка —
   затова null стои в масива и последният клик се връща на него. */
var CHECKLIST_CYCLES = {
  yes_no:      [null, 'da', 'ne'],
  yes_no_none: [null, 'da', 'ne', 'nyamat']
};

/* Клетки със запис в момента: ключ „обект метрика" -> true. */
var checklistSaving = {};

function checklistNextValue(valueType, cur) {
  var cyc = CHECKLIST_CYCLES[valueType] || CHECKLIST_CYCLES.yes_no;
  if (cur === undefined || cur === '') cur = null;
  var i = cyc.indexOf(cur);
  /* Стойност извън кръга (напр. останала от по-стар набор) се ИЗЧИСТВА при
     следващия клик, вместо да се тълкува наум като някоя от валидните. */
  if (i < 0) return null;
  return cyc[(i + 1) % cyc.length];
}

function checklistWireCells() {
  var tbl = document.getElementById('checklist-table');
  if (!tbl) return;
  var cells = tbl.querySelectorAll('td[data-si]');
  for (var i = 0; i < cells.length; i++) {
    var td = cells[i];
    /* ▾ за сторната — за всеки, който вижда клетката (обект и офис). */
    var wb = td.querySelector('.cl-wr-btn');
    if (wb) wb.addEventListener('click', checklistWrToggleClick);
    /* Балончето се закача ВИНАГИ при право на редакция — и на клетки без
       ред в базата, там се създава нов запис само с коментара. */
    if (canEditChecklist()) {
      td.addEventListener('click', checklistCellClick);
      var ic = td.querySelector('.cl-cmt');
      if (ic) ic.addEventListener('click', checklistCommentIconClick);
    }
    /* Знакът за становище — и за регионалния, който клетките не редактира. */
    if (checklistCanSeeResponses()) {
      var ri = td.querySelector('.cl-resp');
      if (ri) ri.addEventListener('click', checklistResponseIconClick);
    }
  }
}

/* Обект и показател по индексите от data-атрибутите. */
function checklistCellCtx(td) {
  var si = parseInt(td.getAttribute('data-si'), 10);
  var mi = parseInt(td.getAttribute('data-mi'), 10);
  var store = checklistStores[si];
  var metric = checklistMetrics[mi];
  if (!store || !metric) return null;
  return { store: store, metric: metric, key: store + ' ' + metric.key };
}

function checklistCellClick(ev) {
  /* Втора проверка, независима от закачането. Закачането решава при рендер,
     тази — при самия клик; между двете currentUser може да се е сменил. */
  if (!canEditChecklist()) return;
  var td = this;
  var ctx = checklistCellCtx(td);
  if (!ctx) return;
  if (checklistSaving[ctx.key]) return;         /* тече запис — клетката мълчи */
  if (td.querySelector('input')) return;        /* отворено поле за число */

  if (ctx.metric.value_type === 'number') {
    checklistOpenNumberInput(td, ctx);
    return;
  }
  var row = checklistIndex()[ctx.key];
  var next = checklistNextValue(ctx.metric.value_type, row ? row.control_value : null);
  checklistApply(ctx, { control_value: next });
}

/* Числовият показател не се върти в кръг — отваря малко поле.
   Записва се при Enter или при напускане на полето; Escape отказва. */
function checklistOpenNumberInput(td, ctx) {
  var row = checklistIndex()[ctx.key];
  var cur = (row && row.control_num !== null && row.control_num !== undefined) ? row.control_num : '';
  td.innerHTML = '<input type="number" step="1" value="' + escAttr(String(cur)) + '"' +
    ' style="width:56px;text-align:center;font-size:12px;padding:2px;border:1px solid #2563eb;border-radius:4px;">' +
    checklistCommentIconHtml(row);
  var inp = td.querySelector('input');
  if (!inp) return;
  var done = false;
  function commit() {
    if (done) return; done = true;
    var raw = (inp.value || '').trim();
    /* Празно поле значи „изчисти числото", не нула. Нулата е валиден отговор
       (нула сторнирани поръчки) и не бива да се получава от празно поле. */
    var num = raw === '' ? null : Number(raw);
    if (num !== null && isNaN(num)) { renderChecklist(); return; }
    var prev = (row && row.control_num !== null && row.control_num !== undefined) ? row.control_num : null;
    if (num === prev) { renderChecklist(); return; }   /* нищо не се е променило — без заявка */
    checklistApply(ctx, { control_num: num });
  }
  inp.addEventListener('blur', commit);
  inp.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { commit(); }
    else if (e.key === 'Escape') { done = true; renderChecklist(); }
  });
  try { inp.focus(); } catch (e) {}
}

function checklistCommentIconClick(ev) {
  /* Без това кликът се качва до клетката и завърта стойността „в движение",
     докато човекът само е искал да пише коментар. */
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (!canEditChecklist()) return;
  var td = this.parentNode;
  var ctx = checklistCellCtx(td);
  if (!ctx) return;
  if (checklistSaving[ctx.key]) return;
  openChecklistCommentModal(ctx);
}

/* ── Прозорче за коментар ────────────────────────────────────────────────── */
var checklistCommentCtx = null;

function openChecklistCommentModal(ctx) {
  checklistCommentCtx = ctx;
  var row = checklistIndex()[ctx.key];
  var old = document.getElementById('cl-cmt-ov');
  if (old) old.remove();

  var ov = document.createElement('div');
  ov.id = 'cl-cmt-ov';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;' +
    'align-items:center;justify-content:center;z-index:9999;';
  ov.innerHTML = '<div style="background:#fff;border-radius:10px;padding:18px;width:min(420px,92vw);">' +
    '<div style="font-weight:700;margin-bottom:4px;">💬 Коментар</div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">' +
      escVal(ctx.store) + ' · ' + escVal(ctx.metric.label) + '</div>' +
    '<textarea id="cl-cmt-text" rows="4" style="width:100%;box-sizing:border-box;font-size:13px;' +
      'padding:8px;border:1px solid #cbd5e1;border-radius:6px;resize:vertical;"></textarea>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">' +
      '<button id="cl-cmt-cancel" class="btn-sm">Откажи</button>' +
      '<button id="cl-cmt-save" class="btn-sm" style="background:#2563eb;color:#fff;">Запази</button>' +
    '</div></div>';
  document.body.appendChild(ov);

  /* Текстът се задава като .value, а не в HTML-а: така кавички и по-малко/
     по-голямо в коментара нямат как да излязат от <textarea>. */
  var ta = document.getElementById('cl-cmt-text');
  if (ta) ta.value = (row && row.comment) || '';

  var save = document.getElementById('cl-cmt-save');
  if (save) save.addEventListener('click', submitChecklistComment);
  var cancel = document.getElementById('cl-cmt-cancel');
  if (cancel) cancel.addEventListener('click', closeChecklistCommentModal);
}

function closeChecklistCommentModal() {
  var ov = document.getElementById('cl-cmt-ov');
  if (ov) ov.remove();
  checklistCommentCtx = null;
}

function submitChecklistComment() {
  var ctx = checklistCommentCtx;
  if (!ctx) return;
  var ta = document.getElementById('cl-cmt-text');
  var txt = ta ? (ta.value || '').trim() : '';
  closeChecklistCommentModal();
  /* Празен текст изчиства коментара (NULL), не записва празен низ — иначе
     „има ли коментар" става различно от „не е null" на две места. */
  checklistApply(ctx, { comment: txt === '' ? null : txt });
}

/* ═══════════════════════════════════════════════════════════════════════════
   ЗАПИС
   ═══════════════════════════════════════════════════════════════════════════ */

/* upsert по (year, week_number, store_name, metric_key).
   on_conflict сочи УНИКАЛНОТО ОГРАНИЧЕНИЕ, не първичния ключ — без него
   PostgREST търси конфликт по id и втори клик би връщал 409.
   Проверено срещу живия PostgREST на 02.09.2026: първи POST → 201, втори със
   същия ключ → 200, същият id, един ред в таблицата.

   portal_value НЕ влиза в тялото. merge-duplicates обновява само подадените
   колони, тоест отсъствието ѝ е защитата — виж бележката в началото. */
function checklistUpsert(ctx, fields) {
  var body = {
    year: checklistYear,
    week_number: checklistWeek,
    store_name: ctx.store,
    metric_key: ctx.metric.key,
    updated_by: (currentUser && (currentUser.display_name || currentUser.email)) || null,
    /* Таблицата няма тригер: default now() важи само при INSERT, а при
       UPDATE стойността остава старата. Проверено на живо — вторият upsert
       без това поле остави updated_at непроменен. Затова се подава явно. */
    updated_at: new Date().toISOString()
  };
  Object.keys(fields).forEach(function (k) { body[k] = fields[k]; });

  var url = API + '/weekly_checklist?on_conflict=year,week_number,store_name,metric_key';
  return fetch(url, {
    method: 'POST',
    headers: Object.assign({}, H, { 'Prefer': 'resolution=merge-duplicates,return=representation' }),
    body: JSON.stringify([body])
  }).then(function (r) {
    return r.json().catch(function () { return null; }).then(function (d) {
      if (!r.ok) {
        var msg = (d && (d.message || d.hint)) || ('HTTP ' + r.status);
        try { console.error('checklistUpsert ' + url + ' → ' + r.status + ': ' + msg); } catch (e) {}
        return { ok: false, error: msg };
      }
      return { ok: true, row: (Array.isArray(d) ? d[0] : d) || null };
    });
  }).catch(function (e) {
    try { console.error('checklistUpsert ' + url + ' → мрежов срив'); } catch (x) {}
    return { ok: false, error: (e && e.message) || 'мрежов срив' };
  });
}

/* Оптимистична промяна + ВРЪЩАНЕ НАЗАД при провал.
   Поуката е от autoCreateReturnFromDiff(): провалила се заявка, чийто
   резултат остава на екрана, е по-лоша от липсваща функция — човекът вижда
   отметка, базата не я знае и никой не разбира, докато не се сверят двете.
   Затова при грешка редът се възстановява ТОЧНО както е бил (включително
   пълното изчезване на реда, ако е бил създаден от този клик) и излиза
   червен toast. */
function checklistApply(ctx, fields) {
  if (!canEditChecklist()) return;
  if (checklistSaving[ctx.key]) return;
  checklistSaving[ctx.key] = true;

  var existing = checklistIndex()[ctx.key] || null;
  /* Копие, не референция: долу мутираме същия обект, а „старото" трябва да
     оцелее непроменено, за да има какво да се върне. */
  var snapshot = existing ? JSON.parse(JSON.stringify(existing)) : null;

  var row = existing;
  if (!row) {
    row = {
      year: checklistYear, week_number: checklistWeek,
      store_name: ctx.store, metric_key: ctx.metric.key,
      portal_value: null, control_value: null, control_num: null, comment: null
    };
    checklistRows.push(row);
  }
  Object.keys(fields).forEach(function (k) { row[k] = fields[k]; });
  renderChecklist();

  checklistUpsert(ctx, fields).then(function (res) {
    delete checklistSaving[ctx.key];

    if (res.ok) {
      /* Върнатият ред носи id и реалния updated_at — СЛИВА се в местния, не
         го ЗАМЕСТВА. Замяната изглежда по-чиста, но при отговор без тяло
         (Prefer се пренебрегва, прокси реже отговора, стъб в тест) res.row е
         празен обект и замяната би изтрила store_name/metric_key на реда —
         клетката се изпразва след успешен запис. Сливането на празен обект е
         безобидно, а на пълен върши същата работа. */
      if (res.row && typeof res.row === 'object') {
        Object.keys(res.row).forEach(function (k) {
          /* Жива седмица: portal_value в паметта е изчисленото сега, а в
             базата — старо или празно. Отговорът на upsert-а не бива да го
             замени (етап 2, 26.10.2026). */
          if (k === 'portal_value' && checklistWeekFrozen === false) return;
          row[k] = res.row[k];
        });
      }
      renderChecklist();
      return;
    }

    checklistRestore(ctx.key, snapshot);
    renderChecklist();
    toast('Грешка при запис: ' + res.error, '#dc2626');
  });
}

/* Връща реда на предишното му състояние. snapshot === null значи, че ред не
   е имало — тогава новосъздаденият се МАХА, а не се оставя празен: празен
   ред в масива е ред в базата, какъвто там няма. */
function checklistRestore(key, snapshot) {
  var i = -1;
  for (var j = 0; j < checklistRows.length; j++) {
    if (checklistRows[j].store_name + ' ' + checklistRows[j].metric_key === key) { i = j; break; }
  }
  if (snapshot === null) {
    if (i >= 0) checklistRows.splice(i, 1);
    return;
  }
  if (i >= 0) checklistRows[i] = snapshot; else checklistRows.push(snapshot);
}

/* ═══════════════════════════════════════════════════════════════════════════
   ПИСМОТО
   ═══════════════════════════════════════════════════════════════════════════

   САМО СТРОИ. Нищо не праща, няма бутон и няма запис в
   weekly_checklist_sends — това е отделна задача.

   ПОЩЕНСКИТЕ ПРОГРАМИ НЕ РАЗБИРАТ ВЪНШЕН CSS.
   Всичко е inline style="…", лейаутът е <table>, не flex и не grid.
   Нито един class= в изхода: клас без таблица със стилове е просто невидим
   атрибут, а <style> блок Gmail изрязва. Същият подход като reportGridHtml.

   ЕДИН ЛИНК КЪМ ПОРТАЛА (от 28.10.2026). До 23.10 писмото беше без линкове:
   обектите нямаха таб „Чек лист" и линкът водеше до отказан достъп. От 23.10
   управителят на отчетен обект вижда таба (своя ред, изпратените седмици,
   блок „Становище"), а писмото е поканата да напише становище — затова под
   „Изисква становище" стои бутон „Напиши становище в портала →" към
   ?tab=checklist&y=<година>&w=<седмица> (checklistDeepLinkBoot). Само там и
   само ако има „не". reportEmailShell() пак не се ползва: нейният бутон е
   общ „Отвори в портала" в края, а този води на конкретната седмица.

   САМО КОЛОНИТЕ СЪС СТОЙНОСТ (28.10.2026, Тенчо): колона, празна за всички
   обекти в писмото (правилото на checklistEmailCellValue), отпада; нито една →
   сив ред „Няма отметки за седмицата". Табът показва всички колони.

   ОЦВЕТЯВАНЕ (Теодор 26.10, Тенчо 28.10): inline background — „да" зелено,
   „не" червено (цветовете на CHECKLIST_TONES.bg от таба), „не" 3+ поредна
   седмица (checklistNoStreak) — тъмночервено с бял текст; брой и „нямат" —
   без фон. Легенда под таблицата; същото тъмночервено в „Изисква становище". */
var CHECKLIST_PORTAL_URL = 'https://tenchotenev13-afk.github.io/Tmax-store-portal/';
var CHECKLIST_EMAIL_HOT = { bg: '#dc2626', fg: '#fff' };   /* „не" 3+ седмици подред */

/* Стилът на клетката в писмото по текста ѝ и поредицата „не". */
function checklistEmailCellStyle(txt, streak) {
  if (txt === 'да') return 'background:' + CHECKLIST_TONES.da.bg + ';color:#0f172a;';
  if (txt === 'не') {
    return streak >= 3
      ? 'background:' + CHECKLIST_EMAIL_HOT.bg + ';color:' + CHECKLIST_EMAIL_HOT.fg + ';font-weight:700;'
      : 'background:' + CHECKLIST_TONES.ne.bg + ';color:#0f172a;';
  }
  return 'color:#0f172a;';
}

/* Легендата на цветовете — три квадратчета. */
function checklistEmailColorLegendHtml() {
  var sq = function (bg, label) {
    return '<td style="padding:0 14px 0 0;font-size:11px;color:#475569;white-space:nowrap;">' +
      '<span style="display:inline-block;width:11px;height:11px;background:' + bg + ';border:1px solid #cbd5e1;vertical-align:middle;margin-right:5px;"></span>' +
      label + '</td>';
  };
  return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;border-collapse:collapse;"><tr>' +
    sq(CHECKLIST_TONES.da.bg, 'да') +
    sq(CHECKLIST_TONES.ne.bg, 'не') +
    sq(CHECKLIST_EMAIL_HOT.bg, '„не“ 3 или повече седмици подред') +
    '</tr></table>';
}

/* Линкът към таба на седмицата — разчита го checklistDeepLinkBoot(). */
function checklistDeepLinkUrl(year, weekNumber) {
  return CHECKLIST_PORTAL_URL + '?tab=checklist&y=' + encodeURIComponent(year) + '&w=' + encodeURIComponent(weekNumber);
}

/* „17.08 – 23.08.2026" — по образеца на reportWeekRangeLabel. */
function checklistEmailWeekRange(year, weekNumber) {
  var d = weekDays(weekNumber, year);
  return fmtD(d[0]) + ' – ' + fmtD(d[6]) + '.' + d[6].getFullYear();
}

/* Текстът на една клетка за писмото: control бие portal, преводът е същият
   като в таба („da" → „да"), съотношенията остават както са.

   Липсва ли стойност — ПРАЗЕН НИЗ. Не „—", не „undefined", не „null".
   esc() в shared.js връща „—" за празно, затова навсякъде тук е escVal().

   Писмото НЕ различава визуално ръчното от портальното. В таба бледото
   значи „предположение на портала, не потвърдена отметка" и е адресирано до
   контролинга. Тук получателят е обектът: за него значение има само какво
   пише в клетката, а два нюанса сиво биха повдигнали въпрос, на който
   писмото не отговаря. */
function checklistEmailCellValue(metric, row) {
  if (!row) return '';
  if (metric.value_type === 'number') {
    if (row.control_num !== null && row.control_num !== undefined && row.control_num !== '') {
      return String(row.control_num);
    }
    return row.portal_value ? checklistValueLabel(row.portal_value) : '';
  }
  if (row.control_value !== null && row.control_value !== undefined && row.control_value !== '') {
    return checklistValueLabel(row.control_value);
  }
  if (row.portal_value !== null && row.portal_value !== undefined && row.portal_value !== '') {
    return checklistValueLabel(row.portal_value);
  }
  return '';
}

/* Лентата за поправена версия. При version = 1 НЯМА лента: първото
   изпращане не е поправка и надпис „версия 1" само би объркал.
   Датата е ДНЕШНАТА — функцията строи писмото сега и няма подадено sent_at.
   Подаде ли се някога такова, тук е мястото му. */
function checklistEmailVersionBanner(version, note) {
  var v = parseInt(version, 10);
  if (!(v > 1)) return '';
  var today = fmtDate(toLocalISO(new Date()));
  var h = '<div style="margin-bottom:14px;padding:11px 14px;background:#FFF7ED;border:1px solid #FED7AA;border-radius:8px;font-size:13px;color:#9A3412;">' +
    '<b>Поправена версия ' + v + ' от ' + today + '</b>';
  if (note) {
    h += '<div style="margin-top:5px;font-size:12px;color:#7C2D12;">' + escVal(note) + '</div>';
  }
  return h + '</div>';
}

/* Списъкът с коментари. Само клетките с текст; нула коментари → секцията
   отпада изцяло, вместо празна кутия със заглавие. Редът следва таблицата:
   по обект, вътре по показател. */
function checklistEmailCommentsHtml(rows, metrics, stores) {
  var labelOf = {};
  metrics.forEach(function (m) { labelOf[m.key] = m.label; });

  var items = [];
  stores.forEach(function (store) {
    metrics.forEach(function (m) {
      var row = rows.filter(function (r) {
        return r.store_name === store && r.metric_key === m.key;
      })[0];
      if (row && row.comment) {
        items.push({ store: store, metric: labelOf[m.key] || m.key, text: row.comment });
      }
    });
  });
  if (!items.length) return '';

  return '<div style="margin-top:18px;">' +
    '<div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px;">Коментари</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">' +
    items.map(function (it) {
      return '<tr><td style="padding:7px 10px;border-bottom:1px solid #E5E9F0;font-size:12px;color:#334155;">' +
        '<b>' + escVal(it.store) + '</b> · ' + escVal(it.metric) + ': ' + escVal(it.text) +
        '</td></tr>';
    }).join('') +
    '</table></div>';
}

/* ═══ „ПРОПУСКИ НА <ОБЕКТ>" (checklist-store-gaps, етап А, 23.11.2026) ═══
   Решение на Тенчо 23.11.2026 (писмо и разговор с Миглена Павлова): всеки
   обект вижда в СВОЕТО писмо най-горе своите пропуски — кое и кога.
   САМО в писмото до обектите от таба (submitChecklistSend). Неделният отчет
   до Теодор (report.js, send-scheduled-report), „Днес" и самият таб НЕ го
   показват — нарочно, не пропуск.

   Пропуск по ЕФЕКТИВНАТА стойност (checklistEmailCellValue — контролингът
   бие портала, в двете посоки):
     · „не";
     · „N/M" с N < M (брой: справка минуси, разлики от доставка, стока за
       връщане, стока на път …);
     · сторната (module:wrong_receipt, „поръчки/позиции") — първото число > 0.
   НЕ е пропуск: „да", „нямат", празно, N/N, 0/0.
   КОГА — само за колона с portal_mode 'count' и само когато стойността е
   от портала: дните идват от checklistPortalPlan().missFor() (същото
   правило като N/M). Броят им се сверява с M − N; разминат ли се (замразена
   седмица срещу днешните данни, необичайно пренасяне) — без дни. */
var CHECKLIST_WEEKDAY_SHORT = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

/* '2026-11-17' → 'вт 17.11'. */
function checklistGapDayLabel(iso) {
  var p = String(iso || '').split('-');
  if (p.length !== 3) return String(iso || '');
  var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return CHECKLIST_WEEKDAY_SHORT[d.getDay()] + ' ' + p[2] + '.' + p[1];
}

/* Стойността в клетката от портала ли е (няма ръчна корекция)? */
function checklistEmailFromPortal(metric, row) {
  if (!row) return false;
  var c = metric.value_type === 'number' ? row.control_num : row.control_value;
  return c === null || c === undefined || c === '';
}

/* Пропуск в колона С БРОЙ по ефективния текст на клетката — ЕДНОТО правило
   за блока „Пропуски" и за поредицата им (checklistGapStreak):
     · сторната (module:wrong_receipt, „поръчки/позиции") — първото число > 0;
     · иначе „N/M" с N < M.
   „не", „да", „нямат", празно, N/N, 0/0 → не е пропуск в брой. */
function checklistIsCountGap(metric, txt) {
  if (txt === null || txt === undefined || txt === '') return false;
  if (checklistModuleId(metric) === 'wrong_receipt') return parseFloat(String(txt).split('/')[0]) > 0;
  var nm = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(txt);
  return !!nm && Number(nm[1]) < Number(nm[2]);
}

/* Пропуските на ЕДИН обект, в реда на колоните.
   gapDays: { 'обект|колона': [ISO дати] } или null (не са заредени).
   streakCtx (незадължителен, 27.11.2026): { rows, year, week } — редовете на
   седмицата + историята; дава streak на всеки пропуск в брой.
   → [{ metric, text, days: [ISO]|null, daysLost: bool, streak: число }]
   daysLost — колона 'count' с пропуск от портала, за която дни няма или не
   съвпадат с M − N (за предупреждението след изпращане). */
function checklistStoreGaps(store, rows, metrics, gapDays, streakCtx) {
  var idx = {};
  (rows || []).forEach(function (r) { if (r) idx[r.store_name + ' ' + r.metric_key] = r; });
  var streakOf = function (m) {
    return streakCtx ? checklistGapStreak(streakCtx.rows, m, store, streakCtx.year, streakCtx.week) : 0;
  };
  var out = [];
  (metrics || []).forEach(function (m) {
    var row = idx[store + ' ' + m.key];
    var txt = checklistEmailCellValue(m, row);
    if (txt === '') return;
    if (checklistModuleId(m) === 'wrong_receipt') {
      if (!checklistIsCountGap(m, txt)) return;
      var sp = String(txt).split('/');
      out.push({ metric: m, text: 'сторнирани: ' + sp[0].trim() + ' поръчки' +
        (sp.length > 1 ? ' / ' + sp[1].trim() + ' позиции' : ''), days: null, daysLost: false, streak: streakOf(m) });
      return;
    }
    if (txt === 'не') { out.push({ metric: m, text: 'не', days: null, daysLost: false, streak: 0 }); return; }
    if (!checklistIsCountGap(m, txt)) return;
    var nm = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(txt);
    var days = null, lost = false;
    if (m.portal_mode === 'count' && checklistEmailFromPortal(m, row)) {
      var d = gapDays ? gapDays[store + '|' + m.key] : null;
      if (Array.isArray(d) && d.length && d.length === Number(nm[2]) - Number(nm[1])) days = d;
      else lost = true;
    }
    out.push({ metric: m, text: txt, days: days, daysLost: lost, streak: streakOf(m) });
  });
  return out;
}

/* „· 2-ра поредна седмица" … „· 8+ поредни седмици"; 1-ва и 0 → ''. */
function checklistGapStreakLabel(n) {
  if (!(n >= 2)) return '';
  if (n >= CHECKLIST_STREAK_MAX) return CHECKLIST_STREAK_MAX + '+ поредни седмици';
  var suf = n === 2 ? 'ра' : (n === 7 || n === 8) ? 'ма' : 'та';
  return n + '-' + suf + ' поредна седмица';
}

/* Блокът над таблицата. Само inline стилове.
   Пропуск в брой от 2-ра поредна седмица → „· N-та поредна седмица";
   от 3-тата редът е тъмночервен (CHECKLIST_EMAIL_HOT), 27.11.2026. */
function checklistEmailGapsHtml(store, weekNumber, items) {
  if (!items.length) {
    return '<div style="margin-bottom:16px;padding:10px 14px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;font-size:13px;color:#166534;font-weight:600;">' +
      'Няма пропуски за седмицата</div>';
  }
  return '<div style="margin-bottom:16px;padding:12px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">' +
    '<div style="font-size:14px;font-weight:700;color:#991b1b;margin-bottom:6px;">Пропуски на ' + escVal(store) +
      ' за седмица ' + escVal(String(weekNumber)) + '</div>' +
    items.map(function (it) {
      var lbl = checklistGapStreakLabel(it.streak);
      var hot = it.streak >= 3;
      return '<div style="' + (hot
          ? 'padding:3px 6px;margin:2px 0;border-radius:4px;font-size:13px;background:' + CHECKLIST_EMAIL_HOT.bg + ';color:' + CHECKLIST_EMAIL_HOT.fg + ';'
          : 'padding:3px 0;font-size:13px;color:#334155;') + '">' +
        '<b>' + escVal(it.metric.label) + '</b>: ' + escVal(it.text) +
        (it.days ? ' — без отметка: ' + escVal(it.days.map(checklistGapDayLabel).join(', ')) : '') +
        (lbl ? ' · ' + escVal(lbl) : '') +
        '</div>';
    }).join('') +
    '</div>';
}

/* Блоковете „Пропуски" на НЯКОЛКО обекта — за регионалния и общата група
   (26.11.2026). stores е вече в реда на мрежата.
     · 'regional' — всеки обект: червен блок или зелен ред „Няма пропуски на X";
     · 'general'  — само обектите с пропуски; нито един → един зелен ред
       „Няма пропуски за седмицата" (същият като в писмото на обекта). */
function checklistEmailGapsMultiHtml(stores, mode, weekNumber, rows, metrics, gapDays, streakCtx) {
  var out = '';
  (stores || []).forEach(function (store) {
    var items = checklistStoreGaps(store, rows, metrics, gapDays, streakCtx);
    if (items.length) { out += checklistEmailGapsHtml(store, weekNumber, items); return; }
    if (mode === 'regional') {
      out += '<div style="margin-bottom:10px;padding:8px 14px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;font-size:13px;color:#166534;font-weight:600;">' +
        'Няма пропуски на ' + escVal(store) + ' за седмица ' + escVal(String(weekNumber)) + '</div>';
    }
  });
  return out || checklistEmailGapsHtml('', weekNumber, []);
}

/* Дните без отметка за колоните 'count' на показаната седмица — от
   checklistRecurringChanges (правилото на checklistComputePortalValues).
   → Promise { 'обект|колона': [ISO дати] }. Отхвърля при провал — вика се
   с .catch в submitChecklistSend. */
function checklistLoadGapDays() {
  return checklistRecurringChanges({}).then(function (changes) {
    var out = {};
    (changes || []).forEach(function (c) {
      if (c && Array.isArray(c.miss)) out[c.store + '|' + c.metric_key] = c.miss;
    });
    return out;
  });
}

/* ═══ ПОРЕДНИ СЕДМИЦИ С „НЕ" (етап 3Б, 23.10.2026) ═══════════════════════
   ЕДНО правило на три места: checklistNoStreak тук, reportChecklistNoStreak
   в report.js и в send-scheduled-report/index.ts — едно и също тяло, само
   имената на помощниците се различават (заковано в checklist-streak.test.js).
   Поредицата = броят поредни седмици, завършващи с дадената, в които
   клетката (правилото на checklistEmailCellValue) е „не". Назад се върви по
   РЕАЛНИ дати (понеделник − 7 дни, ISO година), не week − 1 — иначе седмица 1
   никога не стига до 52/53 на предходната година. Седмица без ред или с
   друга стойност прекъсва: липсващ ред НЕ е „не" (weekly_checklist пази ред
   само ако някой е отворил седмицата или е отметнал). Най-много 8 → „8+".
   Числовите колони не влизат (прагът за тях е етап 3В). */
var CHECKLIST_STREAK_MAX = 8;

/* Понеделникът на ISO седмица (year, week) — местна полунощ. */
function checklistIsoWeekMonday(year, week) {
  var j4 = new Date(year, 0, 4);
  return new Date(year, 0, 4 - ((j4.getDay() + 6) % 7) + 7 * (week - 1));
}

/* ISO година и седмица на дата — по четвъртъка на седмицата ѝ. */
function checklistIsoWeekOf(d) {
  var th = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - ((d.getDay() + 6) % 7));
  var y = th.getFullYear();
  var doy = Math.round((th.getTime() - new Date(y, 0, 1).getTime()) / 86400000);
  return { year: y, week: Math.floor(doy / 7) + 1 };
}

/* Предходната ISO седмица — през датата на понеделника. */
function checklistPrevIsoWeek(year, week) {
  var mon = checklistIsoWeekMonday(year, week);
  return checklistIsoWeekOf(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - 7));
}

/* Обходът на поредицата — общ за „не" и за пропуските в брой (27.11.2026):
   поредни седмици назад по реални дати, докато isFail(текст на клетката)
   е вярно; липсващ ред дава '' и прекъсва; най-много CHECKLIST_STREAK_MAX.
   Копието в report.js / index.ts държи същия цикъл вграден в
   reportChecklistNoStreak — поведението сверява checklist-streak.test.js. */
function checklistWeekStreak(rows, metric, store, year, week, isFail) {
  var idx = {};
  (rows || []).forEach(function (r) {
    if (r) idx[r.store_name + '|' + r.metric_key + '|' + Number(r.year) + '|' + Number(r.week_number)] = r;
  });
  var n = 0, cur = { year: year, week: week };
  while (n < CHECKLIST_STREAK_MAX) {
    var row = idx[store + '|' + metric.key + '|' + cur.year + '|' + cur.week];
    if (!isFail(checklistEmailCellValue(metric, row))) break;
    n++;
    cur = checklistPrevIsoWeek(cur.year, cur.week);
  }
  return n;
}

function checklistNoStreak(rows, metric, store, year, week) {
  if (!metric || metric.value_type === 'number') return 0;
  return checklistWeekStreak(rows, metric, store, year, week, function (t) { return t === 'не'; });
}

/* Поредни седмици с пропуск в брой (checklistIsCountGap) в същата клетка —
   решение на Тенчо 27.11.2026. Ръчно „да" / „не" или N/N прекъсва. */
function checklistGapStreak(rows, metric, store, year, week) {
  if (!metric) return 0;
  return checklistWeekStreak(rows, metric, store, year, week, function (t) { return checklistIsCountGap(metric, t); });
}

/* „нова" / „2-ра седмица подред" / „3-та …" / „8+ седмици подред". */
function checklistStreakLabel(n) {
  if (n >= CHECKLIST_STREAK_MAX) return CHECKLIST_STREAK_MAX + '+ седмици подред';
  if (n <= 1) return 'нова';
  var suf = n === 2 ? 'ра' : (n === 7 || n === 8) ? 'ма' : 'та';
  return n + '-' + suf + ' седмица подред';
}

/* Седмиците ПРЕДИ (year, week), най-новата първа — за заявката на историята. */
function checklistPrevWeeks(year, week, count) {
  var out = [], cur = { year: year, week: week };
  for (var i = 0; i < count; i++) {
    cur = checklistPrevIsoWeek(cur.year, cur.week);
    out.push(cur);
  }
  return out;
}

/* „Изисква становище" — ред на клетка „не" (без числовите), по обект и
   вътре по показател. Поредица 3+ е оцветена. Ако и предходната седмица е
   „не" и обектът е писал становище за нея — то се цитира. Нула „не" →
   секцията отпада. Само inline стилове, без class и без линкове — като
   останалото писмо. */
function checklistEmailResponsesHtml(year, weekNumber, rows, metrics, stores, extra) {
  var history = (extra && Array.isArray(extra.history)) ? extra.history : [];
  var prevResp = (extra && Array.isArray(extra.prevResponses)) ? extra.prevResponses : [];
  var all = rows.concat(history);
  var idx = {};
  rows.forEach(function (r) { idx[r.store_name + ' ' + r.metric_key] = r; });
  var prev = checklistPrevIsoWeek(year, weekNumber);
  var respIdx = {};
  prevResp.forEach(function (r) {
    if (r && Number(r.year) === prev.year && Number(r.week_number) === prev.week) {
      respIdx[r.store_name + ' ' + r.metric_key] = r;
    }
  });

  var items = [];
  stores.forEach(function (store) {
    metrics.forEach(function (m) {
      if (m.value_type === 'number') return;
      if (checklistEmailCellValue(m, idx[store + ' ' + m.key]) !== 'не') return;
      var n = checklistNoStreak(all, m, store, year, weekNumber);
      var resp = n >= 2 ? respIdx[store + ' ' + m.key] : null;
      items.push({ store: store, metric: m, n: n, resp: resp && resp.text ? resp : null });
    });
  });
  if (!items.length) return '';

  var dl = checklistResponseDeadline(year, weekNumber);
  var dlText = checklistPad2(dl.getDate()) + '.' + checklistPad2(dl.getMonth() + 1);
  return '<div style="margin-top:18px;">' +
    '<div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px;">Изисква становище</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">' +
    items.map(function (it) {
      var hot = it.n >= 3;
      return '<tr><td style="padding:7px 10px;border-bottom:1px solid #E5E9F0;font-size:12px;' +
        (hot ? 'background:' + CHECKLIST_EMAIL_HOT.bg + ';color:' + CHECKLIST_EMAIL_HOT.fg + ';' : 'color:#334155;') + '">' +
        '<b>' + escVal(it.store) + '</b> · ' + escVal(it.metric.label) + ' · ' + escVal(checklistStreakLabel(it.n)) +
        (it.resp ? '<div style="margin-top:3px;font-size:11px;color:' + (hot ? '#fee2e2' : '#475569') + ';">становище за седм. ' + prev.week + ': ' +
          escVal(it.resp.text) + '</div>' : '') +
        '</td></tr>';
    }).join('') +
    '</table>' +
    '<div style="margin-top:6px;font-size:12px;color:#334155;">Обектите с „не" пишат становище в портала, таб „Чек лист", до петък ' +
      dlText + ', 18:00.</div>' +
    /* Бутонът — само тук, само при поне едно „не" (секцията без „не" я няма).
       Регионалният и общата група не пишат становище — при тях същият линк
       е „Отвори Чек листа →" (extra.audience = 'office', 26.11.2026). */
    '<div style="margin-top:12px;"><a href="' + escAttr(checklistDeepLinkUrl(year, weekNumber)) + '" ' +
      'style="display:inline-block;background:#1E2761;color:#fff;text-decoration:none;font-size:13px;font-weight:700;padding:10px 18px;border-radius:7px;">' +
      (extra && extra.audience === 'office' ? 'Отвори Чек листа →' : 'Напиши становище в портала →') + '</a></div>' +
    '</div>';
}

/* „Становища за седмица M" (M = предходната на изпращаната) — САМО в
   писмото до регионалните и общата група (extra.audience 'office'),
   27.11.2026. Блокът е reportChecklistResponsesHtml от report.js — същият
   като в неделния отчет (текст / „няма становище" / „след срока" / сив ред
   за неизпратена M), не копие; синхронът му с едж функцията го пази
   report-edge-sync.test.js. Обхват — extra.gapStores (регионалният —
   своите, общата група — всички). Данните са от checklistLoadEmailExtra;
   провалена заявка (extra.prevOk ≠ true) → без блока, както в отчета. */
function checklistEmailPrevResponsesHtml(year, weekNumber, metrics, extra) {
  if (!extra || extra.audience !== 'office' || extra.prevOk !== true) return '';
  if (typeof reportChecklistResponsesHtml !== 'function') return '';
  var stores = Array.isArray(extra.gapStores) ? extra.gapStores : [];
  var prev = checklistPrevIsoWeek(year, weekNumber);
  var inScope = function (x) { return x && stores.indexOf(x.store_name) >= 0; };
  var inM = function (x) { return Number(x.year) === prev.year && Number(x.week_number) === prev.week; };
  var hist = (Array.isArray(extra.history) ? extra.history : []).filter(inScope);
  return reportChecklistResponsesHtml({ checklist: { metrics: metrics || [], stores: stores, prev: {
    year: prev.year, week: prev.week, sent: extra.prevSent === true,
    rows: hist.filter(inM), history: hist,
    responses: (Array.isArray(extra.prevResponses) ? extra.prevResponses : []).filter(function (x) { return inScope(x) && inM(x); })
  } } });
}

/* Готовото писмо за една седмица.
   extra (етап 3Б, незадължителен): { history, prevResponses } — редовете от
   седмиците преди показаната (за поредиците) и становищата за предходната.
   Липсва ли → секцията „Изисква становище" пак се строи, с поредица само от
   показаната седмица. */
function checklistEmailHtml(year, weekNumber, version, rows, metrics, stores, note, extra) {
  rows = Array.isArray(rows) ? rows : [];
  metrics = Array.isArray(metrics) ? metrics : [];
  stores = Array.isArray(stores) ? stores : [];

  var idx = {};
  rows.forEach(function (r) { idx[r.store_name + ' ' + r.metric_key] = r; });

  var cellCss = 'padding:6px 8px;border:1px solid #E5E9F0;font-size:12px;';
  var body = checklistEmailVersionBanner(version, note);
  /* Поредиците („не" за оцветяването, пропуските в брой) — един източник:
     редовете на седмицата + историята от checklistLoadEmailExtra. */
  var all = rows.concat((extra && Array.isArray(extra.history)) ? extra.history : []);
  var streakCtx = { rows: all, year: year, week: weekNumber };
  /* Писмо ДО ОБЕКТ (extra.gapStore) → неговите пропуски най-горе.
     Писмо до регионален / общата група (extra.gapStores + gapMode, 26.11.2026)
     → блоковете на няколко обекта (checklistEmailGapsMultiHtml). */
  if (extra && Array.isArray(extra.gapStores) && extra.gapMode) {
    body += checklistEmailGapsMultiHtml(extra.gapStores, extra.gapMode, weekNumber,
      rows, metrics, extra.gapDays || null, streakCtx);
  } else if (extra && extra.gapStore) {
    body += checklistEmailGapsHtml(extra.gapStore, weekNumber,
      checklistStoreGaps(extra.gapStore, rows, metrics, extra.gapDays || null, streakCtx));
  }

  var allMetrics = metrics;
  /* Само колоните с поне една непразна клетка за обектите в писмото. */
  metrics = metrics.filter(function (m) {
    return stores.some(function (s) { return checklistEmailCellValue(m, idx[s + ' ' + m.key]) !== ''; });
  });

  if (!metrics.length) {
    body += '<div style="padding:14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;color:#64748b;text-align:center;">Няма отметки за седмицата</div>';
  } else {
  body += '<table role="presentation" cellpadding="0" cellspacing="0" border="0" ' +
    'style="width:100%;border-collapse:collapse;">';

  /* Шапка на две нива в ЕДНА клетка — label отгоре, sublabel по-дребно.
     Не два реда с rowspan: rowspan е сред първите неща, които пощенските
     програми рендират различно. */
  body += '<thead><tr>' +
    '<th align="left" style="' + cellCss + 'background:#F1F5F9;font-weight:700;color:#0f172a;">Обект</th>';
  metrics.forEach(function (m) {
    body += '<th align="center" style="' + cellCss + 'background:#F1F5F9;vertical-align:bottom;">' +
      '<div style="font-weight:700;color:#0f172a;">' + escVal(m.label) + '</div>' +
      (m.sublabel
        ? '<div style="font-weight:400;font-size:10px;color:#64748b;margin-top:2px;">' + escVal(m.sublabel) + '</div>'
        : '') +
    '</th>';
  });
  body += '</tr></thead><tbody>';

  stores.forEach(function (store) {
    body += '<tr><td align="left" style="' + cellCss + 'font-weight:700;color:#1F2937;">' +
      escVal(store) + '</td>';
    metrics.forEach(function (m) {
      var txt = checklistEmailCellValue(m, idx[store + ' ' + m.key]);
      var n = txt === 'не' ? checklistNoStreak(all, m, store, year, weekNumber) : 0;
      body += '<td align="center" style="' + cellCss + checklistEmailCellStyle(txt, n) + '">' + escVal(txt) + '</td>';
    });
    body += '</tr>';
  });
  body += '</tbody></table>';
  body += checklistEmailColorLegendHtml();
  }

  body += checklistEmailResponsesHtml(year, weekNumber, rows, allMetrics, stores, extra);
  body += checklistEmailPrevResponsesHtml(year, weekNumber, allMetrics, extra);
  body += checklistEmailCommentsHtml(rows, allMetrics, stores);
  /* Легендата „ДА / НЕ / НЯМАТ" е за колоната „преоценка" — само ако е сред
     показаните (metrics тук е вече филтрираният списък). */
  if (metrics.some(function (m) { return m.key === 'preocenka'; })) body += checklistLegendHtml();

  return '<!DOCTYPE html><html lang="bg"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:20px;background:#e8ecf3;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;font-family:-apple-system,\'Segoe UI\',Arial,sans-serif;">' +
    '<div style="max-width:760px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 2px 18px rgba(30,39,97,.12);">' +
      '<div style="background:#1E2761;padding:26px 24px;">' +
        '<p style="color:#CADCFC;font-size:12px;letter-spacing:1px;text-transform:uppercase;margin:0 0 6px;">ТеМАХ Портал</p>' +
        '<h1 style="color:#fff;font-size:22px;margin:0 0 4px;font-weight:700;">Чек лист — Седмица ' +
          weekNumber + ' · ' + year + '</h1>' +
        '<p style="color:#9DB3E8;font-size:13px;margin:0;">' +
          checklistEmailWeekRange(year, weekNumber) + '</p>' +
      '</div>' +
      '<div style="padding:20px;">' + body + '</div>' +
      '<div style="padding:0 24px 26px;text-align:center;">' +
        '<div style="font-size:11px;color:#9aa4b2;">Чек лист на контролинга · ТеМАХ</div>' +
      '</div>' +
    '</div></body></html>';
}

/* ═══════════════════════════════════════════════════════════════════════════
   ИЗПРАЩАНЕ
   ═══════════════════════════════════════════════════════════════════════════ */

var checklistSendList = [];   /* [{store, email, checked}] за отвореното прозорче */

/* ЕДИН адрес на обект. Обектите имат по 2–4 акаунта (управител, склад,
   каса, инфо), а чек листът се праща на ОТГОВОРНИКА — управителя.

   Правилото е нарочно детерминирано, за да не зависи от реда, в който
   PostgREST е върнал редовете:
     1. role = 'manager';
     2. при няколко управителя — служебният адрес (@temax.bg) пред личния;
     3. при още равенство — по азбучен ред.
   Кърджали например има ДВА управителски акаунта, единият личен gmail.

   Списъкът и без това се показва с отметки преди изпращане — човекът вижда
   точно кой адрес ще получи писмо и може да го махне. */
function checklistPickStoreEmail(users) {
  var ok = users.filter(function (u) {
    return u && u.email && u.active !== false;
  });
  if (!ok.length) return null;
  var managers = ok.filter(function (u) { return u.role === 'manager'; });
  var pool = managers.length ? managers : ok;
  pool = pool.slice().sort(function (a, b) {
    var at = a.email.indexOf('@temax.bg') >= 0 ? 0 : 1;
    var bt = b.email.indexOf('@temax.bg') >= 0 ? 0 : 1;
    return (at - bt) || a.email.localeCompare(b.email);
  });
  return pool[0].email;
}

/* Обектите с адресите им, в реда на мрежата. Обект без годен адрес НЕ влиза
   в списъка — по-добре да липсва, отколкото да стои с празна отметка. */
/* ПОЛУЧАТЕЛИ ИЗВЪН ОБЕКТИТЕ (решение на Тенчо 26.11.2026). Три вида, всеки
   ред на списъка е ЕДНО писмо:
     · kind 'store'    — управителят на обекта (както досега); gapStores = [обекта];
     · kind 'regional' — users.is_regional, активен, с имейл; gapStores =
       assigned_stores ∩ отчетните, в реда на мрежата; без нито един → не влиза;
     · kind 'general'  — контролингът (notify_groups съдържа 'controlling',
       активен) + адресите от app_settings.checklist_email_extra; gapStores =
       всички отчетни (в писмото излизат само тези с пропуски).
   Един адрес в няколко вида → ЕДНО писмо, по приоритет обща група >
   регионален > обект. Два обекта с един адрес → едно писмо с двата блока.
   Сравнението на адресите е без значение на главни/малки букви. */
var CHECKLIST_EXTRA_KEY = 'checklist_email_extra';

function checklistMailKey(e) { return String(e || '').trim().toLowerCase(); }

/* Редовете от app_settings → масив адреси. Липсващ или повреден ключ →
   [] + console.error: общата група остава само контролингът, писмата
   тръгват. */
function checklistParseExtraEmails(settingsRows) {
  var row = (Array.isArray(settingsRows) ? settingsRows : []).filter(function (r) {
    return r && r.key === CHECKLIST_EXTRA_KEY;
  })[0];
  if (!row) {
    console.error('Чек лист: липсва app_settings.' + CHECKLIST_EXTRA_KEY + ' — общата група е само контролингът');
    return [];
  }
  var arr = null;
  try { arr = JSON.parse(row.value); } catch (e) { arr = null; }
  if (!Array.isArray(arr)) {
    console.error('Чек лист: app_settings.' + CHECKLIST_EXTRA_KEY + ' не е JSON масив — общата група е само контролингът');
    return [];
  }
  return arr.filter(function (x) {
    return typeof x === 'string' && x.indexOf('@') > 0;
  }).map(function (x) { return x.trim(); });
}

function checklistBuildSendList(users, extraEmails) {
  users = Array.isArray(users) ? users : [];
  var byStore = {};
  users.forEach(function (u) {
    if (!u || !u.store_name || !isReportableStore(u.store_name)) return;
    if (!byStore[u.store_name]) byStore[u.store_name] = [];
    byStore[u.store_name].push(u);
  });
  var live = function (u) { return u && u.email && u.active !== false; };

  /* Обща група: контролингът, после допълнителните адреси в реда на ключа. */
  var general = [], taken = {};
  users.forEach(function (u) {
    if (!live(u) || !Array.isArray(u.notify_groups) || u.notify_groups.indexOf('controlling') < 0) return;
    var k = checklistMailKey(u.email);
    if (taken[k]) return;
    taken[k] = 'general';
    general.push({ kind: 'general', name: u.display_name || u.email, email: u.email,
      gapStores: checklistStores.slice(), checked: true });
  });
  (Array.isArray(extraEmails) ? extraEmails : []).forEach(function (e) {
    var k = checklistMailKey(e);
    if (!k || taken[k]) return;
    taken[k] = 'general';
    var u = users.filter(function (x) { return x && checklistMailKey(x.email) === k; })[0];
    general.push({ kind: 'general', name: (u && u.display_name) || e, email: e,
      gapStores: checklistStores.slice(), checked: true });
  });

  /* Регионални: един ред на адрес, обединен обхват. */
  var regional = [], regByKey = {};
  users.forEach(function (u) {
    if (!live(u) || u.is_regional !== true) return;
    var k = checklistMailKey(u.email);
    if (taken[k] === 'general') return;
    if (!regByKey[k]) {
      regByKey[k] = { kind: 'regional', name: u.display_name || u.email, email: u.email, scope: [], checked: true };
      regional.push(regByKey[k]);
    }
    (Array.isArray(u.assigned_stores) ? u.assigned_stores : []).forEach(function (s) {
      if (regByKey[k].scope.indexOf(s) < 0) regByKey[k].scope.push(s);
    });
  });
  regional = regional.filter(function (r) {
    r.gapStores = checklistStores.filter(function (s) { return r.scope.indexOf(s) >= 0; });
    delete r.scope;
    return r.gapStores.length > 0;
  });
  regional.forEach(function (r) { taken[checklistMailKey(r.email)] = 'regional'; });

  /* Обекти — както досега; адрес от горните групи отпада. */
  var stores = [], storeByKey = {};
  checklistStores.forEach(function (store) {
    var email = checklistPickStoreEmail(byStore[store] || []);
    if (!email) return;
    var k = checklistMailKey(email);
    if (taken[k]) return;
    if (storeByKey[k]) { storeByKey[k].gapStores.push(store); storeByKey[k].store += ', ' + store; return; }
    storeByKey[k] = { kind: 'store', store: store, email: email, gapStores: [store], checked: true };
    stores.push(storeByKey[k]);
  });

  return stores.concat(regional, general);
}

function checklistSendSubject(version) {
  return 'Чек лист — Седмица ' + checklistWeek + ' · ' + checklistYear +
    (version > 1 ? ' (поправка ' + version + ')' : '');
}

function openChecklistSendModal() {
  if (!canEditChecklist() || checklistSendBusy) return;

  Promise.all([
    sbGet('users', 'select=store_name,email,role,active,display_name,is_regional,assigned_stores,notify_groups&order=store_name'),
    sbGet('app_settings', 'key=eq.' + CHECKLIST_EXTRA_KEY + '&select=key,value', true)
  ]).then(function (res) {
    checklistSendList = checklistBuildSendList(res[0], checklistParseExtraEmails(res[1]));
    if (!checklistSendList.length) {
      toast('Няма нито един обект с адрес — няма на кого да се прати', '#dc2626');
      return;
    }
    _renderChecklistSendModal();
  });
}

function _renderChecklistSendModal() {
  var old = document.getElementById('cl-send-ov');
  if (old) old.remove();

  var last = checklistLastSend;
  var isFix = !!(last && last.version);

  var h = '<div style="background:#fff;border-radius:10px;padding:18px;width:min(520px,94vw);max-height:88vh;overflow:auto;">' +
    '<div style="font-weight:700;font-size:15px;margin-bottom:2px;">✉️ Изпращане на чек листа</div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">Седмица ' +
      checklistWeek + ' · ' + checklistYear + '</div>';

  /* Редът за предишното изпращане и полето за бележка ги има САМО при
     поправка. При първо изпращане „версия 1" и празно поле „какво е
     поправено" биха питали за нещо, което още не е станало. */
  if (isFix) {
    h += '<div id="cl-send-last" style="margin-bottom:12px;padding:10px 12px;background:#FFF7ED;border:1px solid #FED7AA;border-radius:8px;font-size:12px;color:#9A3412;">' +
      'Последно изпратено: ' + escVal(fmtDate((last.sent_at || '').slice(0, 10))) +
      ', версия ' + escVal(String(last.version)) +
      ', от ' + escVal(last.sent_by || '—') + '</div>';
    h += '<div style="font-size:12px;font-weight:600;margin-bottom:4px;">Какво е поправено</div>' +
      '<textarea id="cl-send-note" rows="2" style="width:100%;box-sizing:border-box;font-size:13px;' +
      'padding:8px;border:1px solid #cbd5e1;border-radius:6px;resize:vertical;margin-bottom:12px;"></textarea>';
  }

  h += '<div style="font-size:12px;font-weight:600;margin-bottom:6px;">Кой ще получи (' +
    checklistSendList.length + ')</div>' +
    '<div style="border:1px solid #e2e8f0;border-radius:8px;max-height:320px;overflow:auto;">';
  /* Три групи с брой в заглавието; празна група не се показва. data-i е
     индексът в общия checklistSendList. */
  [['store', 'Обекти'], ['regional', 'Регионални'], ['general', 'Контролинг и ръководство']].forEach(function (g) {
    var n = checklistSendList.filter(function (r) { return (r.kind || 'store') === g[0]; }).length;
    if (!n) return;
    h += '<div class="cl-send-grp" data-kind="' + g[0] + '" style="padding:6px 10px;background:#f8fafc;border-bottom:1px solid #e2e8f0;' +
      'font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.3px;">' +
      g[1] + ' (' + n + ')</div>';
    checklistSendList.forEach(function (r, i) {
      if ((r.kind || 'store') !== g[0]) return;
      var who = g[0] === 'store' ? r.store : r.name;
      h += '<label style="display:block;padding:7px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;cursor:pointer;">' +
        '<input type="checkbox" class="cl-send-cb" data-i="' + i + '" data-kind="' + g[0] + '"' + (r.checked ? ' checked' : '') +
        ' style="margin-right:8px;vertical-align:middle;">' +
        '<b>' + escVal(who) + '</b> · <span style="color:#64748b;">' + escVal(r.email) + '</span>' +
        (g[0] === 'regional' ? '<div style="margin-left:24px;font-size:11px;color:#94a3b8;">' +
          escVal(r.gapStores.join(', ')) + '</div>' : '') +
        '</label>';
    });
  });
  h += '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">' +
      '<button id="cl-send-cancel" class="btn-sm">Откажи</button>' +
      '<button id="cl-send-go" class="btn-sm" style="background:#1E2761;color:#fff;font-weight:600;">Изпрати</button>' +
    '</div></div>';

  var ov = document.createElement('div');
  ov.id = 'cl-send-ov';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;' +
    'align-items:center;justify-content:center;z-index:9999;';
  ov.innerHTML = h;
  document.body.appendChild(ov);

  var cbs = ov.querySelectorAll('.cl-send-cb');
  for (var i = 0; i < cbs.length; i++) {
    cbs[i].addEventListener('change', function () {
      var idx = parseInt(this.getAttribute('data-i'), 10);
      if (checklistSendList[idx]) checklistSendList[idx].checked = !!this.checked;
    });
  }
  var go = document.getElementById('cl-send-go');
  if (go) go.addEventListener('click', submitChecklistSend);
  var cancel = document.getElementById('cl-send-cancel');
  if (cancel) cancel.addEventListener('click', closeChecklistSendModal);
}

function closeChecklistSendModal() {
  var ov = document.getElementById('cl-send-ov');
  if (ov) ov.remove();
}

/* За секцията „Изисква становище" (етап 3Б): редовете от 8-те седмици преди
   показаната (поредиците) и становищата за предходната. На страници —
   8 седмици × 18 обекта × 12 колони минават 1000 реда. Провал на която и да
   е → [] за нея: писмото тръгва, само поредицата е по-къса или без цитат. */
/* 27.11.2026: 8 седмици (беше 7) — блокът „Становища за седмица M" смята
   поредицата на M от M и 7-те преди нея, колкото и неделният отчет; плюс
   изпратена ли е M (weekly_checklist_sends). prevOk = и трите заявки за M
   минаха — иначе блокът отпада, писмото тръгва. */
var CHECKLIST_HISTORY_WEEKS = 8;
function checklistLoadEmailExtra(year, week) {
  var weeks = checklistPrevWeeks(year, week, CHECKLIST_HISTORY_WEEKS);
  var orQ = 'or=(' + weeks.map(function (w) {
    return 'and(year.eq.' + w.year + ',week_number.eq.' + w.week + ')';
  }).join(',') + ')';
  var prev = weeks[0];
  var histOk = true;
  return Promise.all([
    checklistGetAll('weekly_checklist',
      orQ + '&select=id,year,week_number,store_name,metric_key,portal_value,control_value,control_num')
      .catch(function () { histOk = false; return []; }),
    Promise.resolve(sbGetOk('weekly_checklist_responses',
      'year=eq.' + prev.year + '&week_number=eq.' + prev.week +
      '&select=year,week_number,store_name,metric_key,text,created_at,updated_at'))
      .catch(function () { return null; }),
    Promise.resolve(sbGetOk('weekly_checklist_sends',
      'year=eq.' + prev.year + '&week_number=eq.' + prev.week + '&select=version&limit=1'))
      .catch(function () { return null; })
  ]).then(function (r) {
    var resp = r[1], sends = r[2];
    var respOk = !!(resp && resp.ok && Array.isArray(resp.rows));
    var sendsOk = !!(sends && sends.ok && Array.isArray(sends.rows));
    return { history: Array.isArray(r[0]) ? r[0] : [], prevResponses: respOk ? resp.rows : [],
             prevOk: histOk && respOk && sendsOk, prevSent: sendsOk && sends.rows.length > 0 };
  });
}

/* Номерът на версията се чете ПАК тук, не от заредения при отваряне на таба
   ред: между двете може да е минал половин ден и друг да е пратил. Иначе
   вторият изпращач получава 409 от уникалността (year, week_number, version)
   и не разбира защо. */
function checklistNextVersion() {
  return sbGet('weekly_checklist_sends',
    'year=eq.' + checklistYear + '&week_number=eq.' + checklistWeek +
    '&order=version.desc&limit=1').then(function (rows) {
    var last = (Array.isArray(rows) && rows[0]) ? rows[0] : null;
    return (last && last.version ? last.version : 0) + 1;
  });
}

function submitChecklistSend() {
  if (checklistSendBusy) return;

  var noteEl = document.getElementById('cl-send-note');
  var note = noteEl ? (noteEl.value || '').trim() : '';
  var targets = checklistSendList.filter(function (r) { return r.checked; });

  if (!targets.length) {
    toast('Не е избран нито един получател', '#dc2626');
    return;
  }

  closeChecklistSendModal();
  checklistSendBusy = true;
  renderChecklist();

  /* Дните без отметка за блока „Пропуски" — провал не спира изпращането:
     писмата тръгват без дни, а след тях идва предупреждение. */
  var gapDaysFailed = false;
  var gapDaysP = checklistLoadGapDays().catch(function (e) {
    console.error('Чек лист: дните без отметка не се заредиха', e);
    gapDaysFailed = true;
    return null;
  });

  Promise.all([checklistNextVersion(), checklistLoadEmailExtra(checklistYear, checklistWeek), gapDaysP]).then(function (pre) {
    var version = pre[0];
    var extra = pre[1] || {};
    var gapDays = pre[2];
    var subject = checklistSendSubject(version);
    /* Колони 'count' с пропуск от портала, за които дни не излязоха. */
    var daysLost = 0, seenStores = {};
    targets.forEach(function (r) {
      (r.gapStores || [r.store]).forEach(function (s) {
        if (seenStores[s]) return;
        seenStores[s] = true;
        checklistStoreGaps(s, checklistRows, checklistMetrics, gapDays).forEach(function (g) {
          if (g.daysLost) daysLost++;
        });
      });
    });
    if (daysLost && !gapDaysFailed) {
      console.error('Чек лист: дните без отметка не съвпадат с броя за ' + daysLost + ' клетки — пратено без дни');
    }
    var daysNote = gapDaysFailed ? ' · дните без отметка не се заредиха — писмата са без дни'
      : daysLost ? ' · за ' + daysLost + ' клетки писмата са без дни (не съвпадат с броя)' : '';

    /* ПО ЕДНО ПИСМО НА ПОЛУЧАТЕЛ, не едно с всички адреси в „До".
       Обектите не бива да виждат чуждите адреси — това е и причината да не
       се праща накуп, макар накуп да е една заявка вместо осемнайсет.
       От 23.11.2026 и HTML-ът е по получател: блокът „Пропуски на <обект>"
       най-горе (checklistEmailGapsHtml); таблицата е обща.
       От 26.11.2026 и регионалните / общата група — блоковете на няколко
       обекта (gapMode) и бутон „Отвори Чек листа →" (audience 'office'). */
    return Promise.all(targets.map(function (r) {
      var kind = r.kind || 'store';
      if (typeof sendEmail !== 'function') {
        return Promise.resolve({ email: r.email, kind: kind, ok: false });
      }
      var opt = { history: extra.history, prevResponses: extra.prevResponses, gapDays: gapDays,
                  prevOk: extra.prevOk, prevSent: extra.prevSent };
      if (kind === 'store' && (r.gapStores || [r.store]).length === 1) opt.gapStore = r.store;
      else {
        opt.gapStores = r.gapStores;
        opt.gapMode = kind === 'general' ? 'general' : 'regional';
        if (kind !== 'store') opt.audience = 'office';
      }
      var html = checklistEmailHtml(checklistYear, checklistWeek, version,
        checklistRows, checklistMetrics, checklistStores, note || null, opt);
      return edgeOwnRetry(function () { return sendEmail([r.email], subject, html); }).then(function (res) {
        return { email: r.email, kind: kind, ok: !!(res && res.ok) };
      }).catch(function () {
        return { email: r.email, kind: kind, ok: false };
      });
    })).then(function (results) {
      var sent = results.filter(function (x) { return x.ok; }).map(function (x) { return x.email; });
      var failed = results.length - sent.length;
      var nKind = function (k) { return results.filter(function (x) { return x.ok && x.kind === k; }).length; };
      var okText = nKind('store') + ' обекта' +
        (nKind('regional') ? ' · ' + nKind('regional') + ' регионални' : '') +
        (nKind('general') ? ' · ' + nKind('general') + ' от ръководството' : '');

      /* НУЛА УСПЕЛИ → НЕ СЕ ЗАПИСВА РЕД. Запис на изпращане, което не е
         станало, заема номер на версия и оставя следа за писмо, каквото
         никой не е получил — по-лошо от липсваща следа. */
      if (!sent.length) {
        checklistSendBusy = false;
        renderChecklist();
        toast('Нито едно писмо не тръгна (' + results.length + ' опита)', '#dc2626');
        return;
      }

      /* recipients = САМО успелите. Списъкът е записът кой Е получил, не
         кой е бил избран. */
      return sbPost('weekly_checklist_sends', {
        year: checklistYear,
        week_number: checklistWeek,
        version: version,
        sent_by: (currentUser && (currentUser.display_name || currentUser.email)) || '—',
        recipients: sent,
        note: note || null
      }).then(function (res) {
        checklistSendBusy = false;
        if (res && res.ok) {
          checklistLastSend = {
            version: version, sent_at: new Date().toISOString(),
            sent_by: (currentUser && (currentUser.display_name || currentUser.email)) || '—'
          };
        }
        renderChecklist();

        if (!res || !res.ok) {
          toast('Писмата тръгнаха (' + sent.length + '), но изпращането НЕ се записа: ' +
            sbErrMsg(res) + daysNote, '#dc2626');
          return;
        }
        if (failed) {
          toast('Изпратени ' + sent.length + ', провалени ' + failed +
            ' — записани са само успелите' + daysNote, '#dc2626');
          return;
        }
        toast('✅ Изпратено до ' + okText + ' (версия ' + version + ')' + daysNote,
          daysNote ? '#d97706' : undefined);
      });
    });
  }).catch(function () {
    checklistSendBusy = false;
    renderChecklist();
    toast('Грешка при изпращането', '#dc2626');
  });
}
